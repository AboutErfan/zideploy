import * as fs from 'fs';
import chalk from 'chalk';
import { SSHClient } from '../ssh/client';
import { ServerCredentials, DeployConfig } from '../types';
import { promptServerCredentials, promptDeployConfig } from '../prompts/credentials';
import { detectProjectType } from '../deploy/detector';
import { deployWithDocker, deployWithDockerCompose } from '../deploy/docker-deploy';
import { deployNode, deployPhp, deployStatic } from '../deploy/direct-deploy';
import { createSubdomain } from '../setup/nginx';
import { installNodejs, installPm2, installPhp } from '../setup/nodejs';
import { installDocker } from '../setup/docker';
import {
  installBind9,
  addCustomDomainZone,
  readPlatformDomain,
  getNs1,
  getNs2,
} from '../setup/dns';

export interface DeployOptions {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  location?: string;
  ubuntuVersion?: string;
  project?: string;
  domain?: string;
  domainType?: 'subdomain' | 'custom';
  path?: string;
  appPort?: number;
  platformDomain?: string;
}

export async function runDeploy(opts: DeployOptions): Promise<void> {
  console.log(chalk.cyan('\n=== ZiDeploy — Deploy Project ===\n'));

  let serverCreds: ServerCredentials;
  let config: DeployConfig;

  if (opts.host && opts.user && opts.password && opts.project && opts.path) {
    serverCreds = {
      host: opts.host,
      port: opts.port ?? 22,
      username: opts.user,
      password: opts.password,
      location: (opts.location as 'ir' | 'global') ?? 'global',
      ubuntuVersion: opts.ubuntuVersion as ServerCredentials['ubuntuVersion'],
    };
    config = {
      server: serverCreds,
      projectName: opts.project,
      clientDomain: opts.domain ?? '',
      localProjectPath: opts.path,
      appPort: opts.appPort ?? 3000,
      domainType: opts.domainType ?? (opts.domain ? 'custom' : 'subdomain'),
      platformDomain: opts.platformDomain,
    };
  } else {
    serverCreds = await promptServerCredentials({
      host: opts.host,
      port: opts.port,
      username: opts.user,
      location: opts.location as 'ir' | 'global',
    });
    config = await promptDeployConfig(serverCreds);
  }

  if (!fs.existsSync(config.localProjectPath)) {
    console.error(chalk.red(`Error: project path does not exist: ${config.localProjectPath}`));
    process.exit(1);
  }

  const projectType = detectProjectType(config.localProjectPath);
  config.projectType = projectType;

  console.log(chalk.yellow(`\nDetected project type: ${chalk.bold(projectType)}`));
  console.log(chalk.yellow(`Connecting to ${serverCreds.host}:${serverCreds.port}...\n`));

  const ssh = new SSHClient(serverCreds);
  try {
    await ssh.connect();
    console.log(chalk.green(`Connected to ${serverCreds.host}\n`));

    // Resolve platform domain (from server config if not explicitly provided)
    const platformDomain =
      config.platformDomain ?? (await readPlatformDomain(ssh)) ?? serverCreds.host;

    // ── Deploy app ──────────────────────────────────────────────
    switch (projectType) {
      case 'docker': {
        await installDocker(ssh, serverCreds);
        const hasCompose =
          fs.existsSync(`${config.localProjectPath}/docker-compose.yml`) ||
          fs.existsSync(`${config.localProjectPath}/docker-compose.yaml`);
        if (hasCompose) {
          await deployWithDockerCompose(ssh, config);
        } else {
          await deployWithDocker(ssh, config);
        }
        break;
      }
      case 'node': {
        await installNodejs(ssh, serverCreds);
        await installPm2(ssh);
        await deployNode(ssh, config);
        break;
      }
      case 'php': {
        await installPhp(ssh);
        await deployPhp(ssh, config);
        break;
      }
      case 'static': {
        await deployStatic(ssh, config);
        break;
      }
      default:
        console.log(chalk.yellow('Could not detect project type. Treating as Node.js.'));
        await installNodejs(ssh, serverCreds);
        await installPm2(ssh);
        await deployNode(ssh, config);
    }

    // ── Nginx routing ───────────────────────────────────────────
    const subdomainUrl = `${config.projectName}.${platformDomain}`;
    await createSubdomain(ssh, {
      projectName: config.projectName,
      appPort: config.appPort,
      clientDomain: config.domainType === 'custom' ? config.clientDomain : undefined,
    });

    // ── DNS for custom domain ───────────────────────────────────
    if (config.domainType === 'custom' && config.clientDomain) {
      await installBind9(ssh);
      await addCustomDomainZone(ssh, config.clientDomain, serverCreds.host, platformDomain);
    }

    // ── Result ──────────────────────────────────────────────────
    console.log(chalk.green('\n✓ Your project is live!\n'));

    if (config.domainType === 'subdomain') {
      console.log(`  ${chalk.bold('Your URL:')}  ${chalk.cyan(`http://${subdomainUrl}`)}`);
      console.log();
      console.log(chalk.dim(`  Nameservers: ${getNs1(platformDomain)}  /  ${getNs2(platformDomain)}`));
    } else {
      console.log(`  ${chalk.bold('Subdomain:')}    ${chalk.cyan(`http://${subdomainUrl}`)}`);
      console.log(`  ${chalk.bold('Custom domain:')} ${chalk.cyan(`http://${config.clientDomain}`)}`);
      console.log();
      console.log(chalk.yellow('  Action required — go to your domain registrar and set:'));
      console.log(`    Nameserver 1: ${chalk.white(getNs1(platformDomain))}`);
      console.log(`    Nameserver 2: ${chalk.white(getNs2(platformDomain))}`);
      console.log();
      console.log(chalk.dim('  DNS changes can take up to 48 hours to propagate worldwide.'));
    }

    console.log();
  } finally {
    ssh.disconnect();
  }
}
