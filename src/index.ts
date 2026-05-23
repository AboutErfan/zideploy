#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import { runInit } from './commands/init';
import { runDeploy } from './commands/deploy';
import { getNs1, getNs2 } from './setup/dns';

const program = new Command();

program
  .name('zideploy')
  .description('ZiSales Deploy Plugin — Deploy projects to PaaS servers')
  .version('1.2.0');

program
  .command('init')
  .description('Initialize a server: install Docker, Nginx, Node.js, configure IR mirrors if needed')
  .option('--host <ip>', 'Server IP address')
  .option('--port <number>', 'SSH port', '22')
  .option('--user <username>', 'SSH username')
  .option('--password <password>', 'SSH password')
  .option('--location <ir|global>', 'Server location: ir or global', 'global')
  .option('--ubuntu-version <version>', 'Ubuntu version: bionic|focal|jammy|noble')
  .action(async (opts) => {
    try {
      await runInit({
        ...opts,
        port: opts.port ? parseInt(opts.port) : undefined,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`\nError: ${msg}`));
      process.exit(1);
    }
  });

program
  .command('deploy')
  .description('Deploy a project to a server with automatic subdomain or custom domain setup')
  .option('--host <ip>', 'Server IP address')
  .option('--port <number>', 'SSH port', '22')
  .option('--user <username>', 'SSH username')
  .option('--password <password>', 'SSH password')
  .option('--location <ir|global>', 'Server location: ir or global', 'global')
  .option('--ubuntu-version <version>', 'Ubuntu version: bionic|focal|jammy|noble')
  .option('--project <name>', 'Project name (e.g. parwindoor → parwindoor.mysite.com)')
  .option('--platform-domain <domain>', 'Your platform domain (e.g. mysite.com) — auto-read from server if set up')
  .option('--domain <domain>', "Custom domain to attach to this project (e.g. clientsite.com)")
  .option('--domain-type <subdomain|custom>', 'subdomain = yourproject.platformdomain.com  |  custom = clientdomain.com')
  .option('--path <localPath>', 'Local path to project folder')
  .option('--app-port <number>', 'Port the app runs on', '3000')
  .action(async (opts) => {
    try {
      await runDeploy({
        ...opts,
        port: opts.port ? parseInt(opts.port) : undefined,
        appPort: opts.appPort ? parseInt(opts.appPort) : undefined,
        domainType: opts.domainType as 'subdomain' | 'custom' | undefined,
        platformDomain: opts.platformDomain,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`\nError: ${msg}`));
      process.exit(1);
    }
  });

program
  .command('subdomain')
  .description('Add or update an Nginx subdomain for an existing service')
  .requiredOption('--host <ip>', 'Server IP address')
  .requiredOption('--port <number>', 'SSH port', '22')
  .requiredOption('--user <username>', 'SSH username')
  .requiredOption('--password <password>', 'SSH password')
  .requiredOption('--project <name>', 'Project name')
  .requiredOption('--app-port <number>', 'Port the app runs on')
  .option('--domain <domain>', "Client's custom domain")
  .action(async (opts) => {
    const { SSHClient } = await import('./ssh/client');
    const { createSubdomain } = await import('./setup/nginx');
    const ssh = new SSHClient({
      host: opts.host,
      port: parseInt(opts.port),
      username: opts.user,
      password: opts.password,
      location: 'global',
    });
    try {
      await ssh.connect();
      await createSubdomain(ssh, {
        projectName: opts.project,
        appPort: parseInt(opts.appPort),
        clientDomain: opts.domain,
      });
      console.log(chalk.green('✓ Subdomain configured'));
    } finally {
      ssh.disconnect();
    }
  });

program
  .command('setup-dns')
  .description("Install DNS server and register your platform domain (e.g. mysite.com) — run once per server")
  .requiredOption('--host <ip>', 'Server IP address')
  .requiredOption('--user <username>', 'SSH username')
  .requiredOption('--password <password>', 'SSH password')
  .requiredOption('--platform-domain <domain>', 'Your domain (e.g. mysite.com) — subdomains will be name.mysite.com')
  .option('--port <number>', 'SSH port', '22')
  .action(async (opts) => {
    const { SSHClient } = await import('./ssh/client');
    const { installBind9, setupPlatformZone } = await import('./setup/dns');
    const ns1 = getNs1(opts.platformDomain);
    const ns2 = getNs2(opts.platformDomain);
    const ssh = new SSHClient({
      host: opts.host,
      port: parseInt(opts.port),
      username: opts.user,
      password: opts.password,
      location: 'global',
    });
    try {
      console.log(chalk.cyan('\n=== ZiDeploy — DNS Server Setup ===\n'));
      await ssh.connect();
      await installBind9(ssh);
      await setupPlatformZone(ssh, opts.host, opts.platformDomain);
      console.log(chalk.green('\n✓ DNS server is ready!\n'));
      console.log(`  Your nameservers:`);
      console.log(`    Nameserver 1: ${chalk.white(ns1)}`);
      console.log(`    Nameserver 2: ${chalk.white(ns2)}`);
      console.log();
      console.log(chalk.yellow('  Action required at your domain registrar:'));
      console.log(`  1. Add a glue record for ${chalk.white(ns1)} → ${chalk.white(opts.host)}`);
      console.log(`  2. Add a glue record for ${chalk.white(ns2)} → ${chalk.white(opts.host)}`);
      console.log(`  3. Set nameservers for ${chalk.white(opts.platformDomain)} to ${chalk.white(ns1)} and ${chalk.white(ns2)}`);
      console.log();
      console.log(chalk.dim('  After this, every project you deploy gets a subdomain like'));
      console.log(chalk.dim(`  parwindoor.${opts.platformDomain} automatically.`));
      console.log();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(chalk.red(`\nError: ${msg}`));
      process.exit(1);
    } finally {
      ssh.disconnect();
    }
  });

program
  .command('help')
  .description('Show detailed usage information and examples')
  .action(() => {
    const b = chalk.bold;
    const c = chalk.cyan;
    const g = chalk.green;
    const y = chalk.yellow;
    const dim = chalk.dim;
    const w = chalk.white;

    console.log();
    console.log(chalk.cyan.bold('  ╔══════════════════════════════════╗'));
    console.log(chalk.cyan.bold('  ║') + chalk.white.bold('        ZiDeploy  v1.2.0          ') + chalk.cyan.bold('║'));
    console.log(chalk.cyan.bold('  ║') + chalk.dim('  Deploy projects to your servers  ') + chalk.cyan.bold('║'));
    console.log(chalk.cyan.bold('  ╚══════════════════════════════════╝'));
    console.log();

    // ── Claude Code ──────────────────────────────────────────
    console.log(b('  CLAUDE CODE INTEGRATION'));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  Add to ${c('~/.claude/claude.json')} and restart Claude Code:`);
    console.log();
    console.log(dim('  {'));
    console.log(dim('    "mcpServers": {'));
    console.log(dim('      "zideploy": {'));
    console.log(dim('        "command": ') + g('"zideploy-mcp"'));
    console.log(dim('      }'));
    console.log(dim('    }'));
    console.log(dim('  }'));
    console.log();
    console.log(`  Then just tell Claude what to do:`);
    console.log(dim(`  "Initialize my server at 1.2.3.4 with Docker and Nginx"`));
    console.log(dim(`  "Deploy /Users/me/myapp to 1.2.3.4 as project mysite"`));
    console.log();

    // ── Commands ─────────────────────────────────────────────
    console.log(b('  COMMANDS'));
    console.log(dim('  ─────────────────────────────────────────────────'));

    console.log(`  ${g('init')}          Initialize a server`);
    console.log(`  ${g('deploy')}        Deploy a project`);
    console.log(`  ${g('setup-dns')}     Install DNS server & register platform zone`);
    console.log(`  ${g('subdomain')}     Add / update an Nginx subdomain`);
    console.log(`  ${g('help')}          Show this screen`);
    console.log();

    // ── init ─────────────────────────────────────────────────
    console.log(b(`  ${c('zideploy init')}  —  Server setup`));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  ${y('--host')}           ${w('Server IP address')}`);
    console.log(`  ${y('--user')}           ${w('SSH username')}`);
    console.log(`  ${y('--password')}       ${w('SSH password')}`);
    console.log(`  ${dim('--port')}           SSH port ${dim('(default: 22)')}`);
    console.log(`  ${dim('--location')}       ${dim('ir')} or ${dim('global')} ${dim('(default: global)')}`);
    console.log(`  ${dim('--ubuntu-version')} ${dim('bionic | focal | jammy | noble')}`);
    console.log();
    console.log(`  ${dim('Example:')}`);
    console.log(`  ${dim('$')} zideploy init ${dim('--host')} 1.2.3.4 ${dim('--user')} root ${dim('--password')} secret`);
    console.log(`  ${dim('$')} zideploy init ${dim('--host')} 1.2.3.4 ${dim('--user')} root ${dim('--password')} secret ${dim('--location')} ir`);
    console.log();
    console.log(`  ${dim('Run without flags for an interactive prompt.')}`);
    console.log();

    // ── deploy ────────────────────────────────────────────────
    console.log(b(`  ${c('zideploy deploy')}  —  Deploy a project`));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  ${y('--host')}           ${w('Server IP address')}`);
    console.log(`  ${y('--user')}           ${w('SSH username')}`);
    console.log(`  ${y('--password')}       ${w('SSH password')}`);
    console.log(`  ${y('--project')}        ${w('Project name  →  name.zisites.app')}`);
    console.log(`  ${y('--domain')}         ${w("Client's custom domain (e.g. example.com)")}`);
    console.log(`  ${y('--path')}           ${w('Local path to the project folder')}`);
    console.log(`  ${dim('--app-port')}       Port the app listens on ${dim('(default: 3000)')}`);
    console.log(`  ${dim('--port')}           SSH port ${dim('(default: 22)')}`);
    console.log(`  ${dim('--location')}       ${dim('ir')} or ${dim('global')}`);
    console.log();
    console.log(`  ${dim('Auto-detected project types:')}`);
    console.log(`  ${g('docker')}   Dockerfile or docker-compose.yml present`);
    console.log(`  ${g('node')}     package.json present`);
    console.log(`  ${g('php')}      composer.json or .php files present`);
    console.log(`  ${g('static')}   .html / .htm files present`);
    console.log();
    console.log(`  ${dim('Example:')}`);
    console.log(`  ${dim('$')} zideploy deploy \\`);
    console.log(`      ${dim('--host')} 1.2.3.4 ${dim('--user')} root ${dim('--password')} secret \\`);
    console.log(`      ${dim('--project')} mysite ${dim('--domain')} example.com \\`);
    console.log(`      ${dim('--path')} /Users/me/myapp ${dim('--app-port')} 3000`);
    console.log();

    // ── subdomain ─────────────────────────────────────────────
    console.log(b(`  ${c('zideploy subdomain')}  —  Configure Nginx subdomain`));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  ${y('--host')}       ${w('Server IP address')}`);
    console.log(`  ${y('--user')}       ${w('SSH username')}`);
    console.log(`  ${y('--password')}   ${w('SSH password')}`);
    console.log(`  ${y('--project')}    ${w('Project name  →  name.zisites.app')}`);
    console.log(`  ${y('--app-port')}   ${w('Port the app is listening on')}`);
    console.log(`  ${dim('--domain')}     Client's custom domain (optional)`);
    console.log(`  ${dim('--port')}       SSH port ${dim('(default: 22)')}`);
    console.log();
    console.log(`  ${dim('Example:')}`);
    console.log(`  ${dim('$')} zideploy subdomain \\`);
    console.log(`      ${dim('--host')} 1.2.3.4 ${dim('--user')} root ${dim('--password')} secret \\`);
    console.log(`      ${dim('--project')} myapi ${dim('--app-port')} 4000`);
    console.log();

    // ── setup-dns ─────────────────────────────────────────────
    console.log(b(`  ${c('zideploy setup-dns')}  —  Install DNS server`));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  Run this ${y('once')} per server. Installs a DNS server and registers`);
    console.log(`  your platform domain so all subdomains resolve automatically.`);
    console.log();
    console.log(`  ${dim('Example (your domain is mysite.com):')}`);
    console.log(`  ${dim('$')} zideploy setup-dns ${dim('--host')} 1.2.3.4 ${dim('--user')} root ${dim('--password')} secret ${dim('--platform-domain')} mysite.com`);
    console.log();
    console.log(`  After setup, your nameservers will be:`);
    console.log(`    ${g('ns1.mysite.com')}  →  points to 1.2.3.4`);
    console.log(`    ${g('ns2.mysite.com')}  →  points to 1.2.3.4`);
    console.log();
    console.log(`  Then every deploy creates ${w('projectname.mysite.com')} automatically.`);
    console.log();

    // ── Domain options in deploy ───────────────────────────────
    console.log(b('  DOMAIN OPTIONS (during deploy)'));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  When you run ${c('zideploy deploy')}, you will be asked:`);
    console.log();
    console.log(`  ${y('Subdomain')}     →  ${w('parwindoor.mysite.com')}`);
    console.log(`    Handled automatically. No action needed.`);
    console.log();
    console.log(`  ${y('Custom domain')} →  ${w('clientsite.com')}`);
    console.log(`    ZiDeploy creates the DNS zone. Client sets nameservers to:`);
    console.log(`      ${g('ns1.mysite.com')}  /  ${g('ns2.mysite.com')}`);
    console.log();

    // ── Iran ──────────────────────────────────────────────────
    console.log(b('  IRAN SERVER SUPPORT'));
    console.log(dim('  ─────────────────────────────────────────────────'));
    console.log(`  Use ${y('--location ir')} to automatically switch all package`);
    console.log(`  sources to Chabokan mirrors (apt, Docker, npm).`);
    console.log();

    // ── footer ────────────────────────────────────────────────
    console.log(dim('  Docs & source: https://github.com/zisales/zideploy'));
    console.log();
  });

program.parse(process.argv);
