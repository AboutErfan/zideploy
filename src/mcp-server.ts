#!/usr/bin/env node

// Redirect console.log/info to stderr so stdout stays clean for MCP JSON-RPC
console.log = (...args: unknown[]) => process.stderr.write(args.map(String).join(' ') + '\n');
console.info = (...args: unknown[]) => process.stderr.write(args.map(String).join(' ') + '\n');
console.warn = (...args: unknown[]) => process.stderr.write(args.map(String).join(' ') + '\n');

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as fs from 'fs';
import { SSHClient } from './ssh/client';
import { ServerCredentials, DeployConfig } from './types';
import { configureUbuntuMirrors } from './setup/mirrors';
import { installDocker, installDockerCompose } from './setup/docker';
import { installNginx, createSubdomain } from './setup/nginx';
import { installNodejs, installPm2, installPhp } from './setup/nodejs';
import { installBind9, setupPlatformZone, addCustomDomainZone, readPlatformDomain, getNs1, getNs2 } from './setup/dns';
import { detectProjectType } from './deploy/detector';
import { deployWithDocker, deployWithDockerCompose } from './deploy/docker-deploy';
import { deployNode, deployPhp, deployStatic } from './deploy/direct-deploy';

const server = new McpServer({
  name: 'zideploy',
  version: '1.2.0',
});

const credFields = {
  host: z.string().describe('Server IP address'),
  port: z.number().optional().describe('SSH port (default: 22)'),
  username: z.string().describe('SSH username'),
  password: z.string().describe('SSH password'),
  location: z.enum(['ir', 'global']).optional().describe('Server location: ir (Iran) or global (default: global)'),
  ubuntu_version: z.enum(['bionic', 'focal', 'jammy', 'noble']).optional().describe('Ubuntu version'),
};

function buildCreds(params: {
  host: string;
  port?: number;
  username: string;
  password: string;
  location?: 'ir' | 'global';
  ubuntu_version?: 'bionic' | 'focal' | 'jammy' | 'noble';
}): ServerCredentials {
  return {
    host: params.host,
    port: params.port ?? 22,
    username: params.username,
    password: params.password,
    location: params.location ?? 'global',
    ubuntuVersion: params.ubuntu_version,
  };
}

// ─── Tool: init_server ───────────────────────────────────────────────────────

server.tool(
  'init_server',
  'Initialize a Linux server: install Docker, Nginx, Node.js + PM2, and/or PHP. Configures Iranian package mirrors automatically when location=ir.',
  {
    ...credFields,
    components: z
      .array(z.enum(['docker', 'nginx', 'nodejs', 'php']))
      .optional()
      .describe('Components to install (default: docker, nginx, nodejs)'),
  },
  async (params) => {
    const creds = buildCreds(params);
    const components = params.components ?? ['docker', 'nginx', 'nodejs'];
    const log: string[] = [];

    const ssh = new SSHClient(creds);
    try {
      await ssh.connect();
      log.push(`Connected to ${creds.host}:${creds.port}`);

      await ssh.sudo('apt-get update -y');
      log.push('Package lists updated');

      if (creds.location === 'ir') {
        await configureUbuntuMirrors(ssh, creds);
        log.push('Iranian Ubuntu mirrors configured');
      }

      if (components.includes('docker')) {
        await installDocker(ssh, creds);
        await installDockerCompose(ssh);
        log.push('Docker + Docker Compose installed');
      }
      if (components.includes('nginx')) {
        await installNginx(ssh);
        log.push('Nginx installed');
      }
      if (components.includes('nodejs')) {
        await installNodejs(ssh, creds);
        await installPm2(ssh);
        log.push('Node.js + PM2 installed');
      }
      if (components.includes('php')) {
        await installPhp(ssh);
        log.push('PHP + PHP-FPM installed');
      }

      log.push(`\nServer ${creds.host} is ready for deployments.`);
      return { content: [{ type: 'text' as const, text: log.join('\n') }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text' as const, text: `Error: ${msg}` }], isError: true };
    } finally {
      ssh.disconnect();
    }
  }
);

// ─── Tool: deploy_project ─────────────────────────────────────────────────────

server.tool(
  'deploy_project',
  'Deploy a local project to a server and configure an Nginx subdomain on zisites.app. Automatically detects project type (Node.js, PHP, Docker, static).',
  {
    ...credFields,
    project: z.string().describe('Project name — becomes the subdomain: <project>.<platform_domain>'),
    domain_type: z.enum(['subdomain', 'custom']).describe('subdomain = projectname.yourplatformdomain.com  |  custom = a completely separate client domain'),
    platform_domain: z.string().optional().describe('Your platform domain (e.g. mysite.com). Auto-read from server if setup-dns was already run.'),
    domain: z.string().optional().describe("Client's own domain — only needed when domain_type is custom (e.g. clientsite.com)"),
    path: z.string().describe('Absolute local path to the project folder'),
    app_port: z.number().optional().describe('Port the app listens on (default: 3000)'),
  },
  async (params) => {
    const creds = buildCreds(params);
    const localPath = params.path;
    const appPort = params.app_port ?? 3000;
    const log: string[] = [];

    if (!fs.existsSync(localPath)) {
      return {
        content: [{ type: 'text' as const, text: `Error: project path does not exist: ${localPath}` }],
        isError: true,
      };
    }

    const projectType = detectProjectType(localPath);
    log.push(`Detected project type: ${projectType}`);

    const config: DeployConfig = {
      server: creds,
      projectName: params.project,
      clientDomain: params.domain ?? '',
      localProjectPath: localPath,
      appPort,
      projectType,
      platformDomain: params.platform_domain,
    };

    const ssh = new SSHClient(creds);
    try {
      await ssh.connect();
      log.push(`Connected to ${creds.host}:${creds.port}`);

      // Resolve platform domain from server config if not explicitly passed
      const platformDomain =
        params.platform_domain ?? (await readPlatformDomain(ssh)) ?? creds.host;

      switch (projectType) {
        case 'docker': {
          await installDocker(ssh, creds);
          const hasCompose =
            fs.existsSync(`${localPath}/docker-compose.yml`) ||
            fs.existsSync(`${localPath}/docker-compose.yaml`);
          if (hasCompose) {
            await deployWithDockerCompose(ssh, config);
          } else {
            await deployWithDocker(ssh, config);
          }
          log.push('Docker deployment complete');
          break;
        }
        case 'node': {
          await installNodejs(ssh, creds);
          await installPm2(ssh);
          await deployNode(ssh, config);
          log.push('Node.js deployment complete');
          break;
        }
        case 'php': {
          await installPhp(ssh);
          await deployPhp(ssh, config);
          log.push('PHP deployment complete');
          break;
        }
        case 'static': {
          await deployStatic(ssh, config);
          log.push('Static site deployment complete');
          break;
        }
        default: {
          await installNodejs(ssh, creds);
          await installPm2(ssh);
          await deployNode(ssh, config);
          log.push('Node.js deployment complete (fallback)');
        }
      }

      const subdomainUrl = `${params.project}.${platformDomain}`;
      await createSubdomain(ssh, {
        projectName: params.project,
        appPort,
        clientDomain: params.domain_type === 'custom' ? params.domain : undefined,
      });

      if (params.domain_type === 'custom' && params.domain) {
        await installBind9(ssh);
        await addCustomDomainZone(ssh, params.domain, creds.host, platformDomain);
      }

      log.push(`\nDeployment complete!`);
      if (params.domain_type === 'subdomain') {
        log.push(`Your URL: http://${subdomainUrl}`);
        log.push(`Nameservers: ${getNs1(platformDomain)} / ${getNs2(platformDomain)}`);
      } else {
        log.push(`Subdomain: http://${subdomainUrl}`);
        log.push(`Custom domain: http://${params.domain}`);
        log.push(`\nACTION REQUIRED — go to your domain registrar and set:`);
        log.push(`  Nameserver 1: ${getNs1(platformDomain)}`);
        log.push(`  Nameserver 2: ${getNs2(platformDomain)}`);
        log.push(`\nDNS changes can take up to 48 hours to propagate.`);
      }

      return { content: [{ type: 'text' as const, text: log.join('\n') }] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text' as const, text: `Error: ${msg}` }], isError: true };
    } finally {
      ssh.disconnect();
    }
  }
);

// ─── Tool: add_subdomain ──────────────────────────────────────────────────────

server.tool(
  'add_subdomain',
  'Add or update an Nginx subdomain for an already-running service on the server.',
  {
    host: z.string().describe('Server IP address'),
    port: z.number().optional().describe('SSH port (default: 22)'),
    username: z.string().describe('SSH username'),
    password: z.string().describe('SSH password'),
    project: z.string().describe('Project name — becomes the subdomain: <project>.zisites.app'),
    app_port: z.number().describe('Port the app is listening on'),
    domain: z.string().optional().describe("Client's custom domain (optional)"),
  },
  async (params) => {
    const creds: ServerCredentials = {
      host: params.host,
      port: params.port ?? 22,
      username: params.username,
      password: params.password,
      location: 'global',
    };

    const ssh = new SSHClient(creds);
    try {
      await ssh.connect();
      await createSubdomain(ssh, {
        projectName: params.project,
        appPort: params.app_port,
        clientDomain: params.domain,
      });
      return {
        content: [
          {
            type: 'text' as const,
            text: `Subdomain configured: http://${params.project}.<your-platform-domain>`,
          },
        ],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text' as const, text: `Error: ${msg}` }], isError: true };
    } finally {
      ssh.disconnect();
    }
  }
);

// ─── Tool: setup_nameserver ──────────────────────────────────────────────────

server.tool(
  'setup_nameserver',
  'Install the DNS server on the VPS and register the platform domain. Run once per server. After this, every project deployed as a subdomain gets projectname.<platform_domain> automatically.',
  {
    host: z.string().describe('Server IP address'),
    port: z.number().optional().describe('SSH port (default: 22)'),
    username: z.string().describe('SSH username'),
    password: z.string().describe('SSH password'),
    platform_domain: z.string().describe('Your domain that will host all subdomains (e.g. mysite.com → subdomains become name.mysite.com, nameservers become ns1.mysite.com / ns2.mysite.com)'),
  },
  async (params) => {
    const creds: ServerCredentials = {
      host: params.host,
      port: params.port ?? 22,
      username: params.username,
      password: params.password,
      location: 'global',
    };
    const ns1 = getNs1(params.platform_domain);
    const ns2 = getNs2(params.platform_domain);
    const ssh = new SSHClient(creds);
    try {
      await ssh.connect();
      await installBind9(ssh);
      await setupPlatformZone(ssh, params.host, params.platform_domain);
      return {
        content: [
          {
            type: 'text' as const,
            text: [
              `DNS server is ready for ${params.platform_domain}!`,
              '',
              `Your nameservers:`,
              `  Nameserver 1: ${ns1}`,
              `  Nameserver 2: ${ns2}`,
              '',
              'ACTION REQUIRED at your domain registrar:',
              `  1. Add glue record: ${ns1} → ${params.host}`,
              `  2. Add glue record: ${ns2} → ${params.host}`,
              `  3. Set nameservers for ${params.platform_domain} to ${ns1} and ${ns2}`,
              '',
              `After DNS propagates, every new project will get a subdomain like parwindoor.${params.platform_domain} automatically.`,
            ].join('\n'),
          },
        ],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text' as const, text: `Error: ${msg}` }], isError: true };
    } finally {
      ssh.disconnect();
    }
  }
);

// ─── Tool: add_dns_zone ───────────────────────────────────────────────────────

server.tool(
  'add_dns_zone',
  "Add a DNS zone for a client's own custom domain on the server. The client then sets their domain nameservers to ns1.<platform_domain> and ns2.<platform_domain> at their registrar.",
  {
    host: z.string().describe('Server IP address'),
    port: z.number().optional().describe('SSH port (default: 22)'),
    username: z.string().describe('SSH username'),
    password: z.string().describe('SSH password'),
    domain: z.string().describe("Client's own domain name (e.g. clientsite.com)"),
    platform_domain: z.string().optional().describe('Your platform domain (e.g. mysite.com) — auto-read from server if setup_nameserver was already run'),
  },
  async (params) => {
    const creds: ServerCredentials = {
      host: params.host,
      port: params.port ?? 22,
      username: params.username,
      password: params.password,
      location: 'global',
    };
    const ssh = new SSHClient(creds);
    try {
      await ssh.connect();
      const platformDomain = params.platform_domain ?? (await readPlatformDomain(ssh));
      if (!platformDomain) {
        return {
          content: [{ type: 'text' as const, text: 'Error: platform domain not set. Run setup_nameserver first, or pass platform_domain explicitly.' }],
          isError: true,
        };
      }
      await addCustomDomainZone(ssh, params.domain, params.host, platformDomain);
      return {
        content: [
          {
            type: 'text' as const,
            text: [
              `DNS zone created for ${params.domain}`,
              '',
              'Tell your client to go to their domain registrar and set:',
              `  Nameserver 1: ${getNs1(platformDomain)}`,
              `  Nameserver 2: ${getNs2(platformDomain)}`,
              '',
              'DNS changes take up to 48 hours to propagate worldwide.',
            ].join('\n'),
          },
        ],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text' as const, text: `Error: ${msg}` }], isError: true };
    } finally {
      ssh.disconnect();
    }
  }
);

// ─── Start ───────────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('ZiDeploy MCP server running\n');
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err}\n`);
  process.exit(1);
});
