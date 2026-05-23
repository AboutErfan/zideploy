import chalk from 'chalk';
import inquirer from 'inquirer';
import { SSHClient } from '../ssh/client';
import { ServerCredentials } from '../types';
import { promptServerCredentials } from '../prompts/credentials';
import { configureUbuntuMirrors } from '../setup/mirrors';
import { installDocker, installDockerCompose } from '../setup/docker';
import { installNginx } from '../setup/nginx';
import { installNodejs, installPm2, installPhp } from '../setup/nodejs';

export interface InitOptions {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  location?: string;
  ubuntuVersion?: string;
}

export async function runInit(opts: InitOptions): Promise<void> {
  console.log(chalk.cyan('\n=== ZiDeploy Server Initialization ===\n'));

  let creds: ServerCredentials;

  if (opts.host && opts.user && opts.password) {
    creds = {
      host: opts.host,
      port: opts.port ?? 22,
      username: opts.user,
      password: opts.password,
      location: (opts.location as 'ir' | 'global') ?? 'global',
      ubuntuVersion: opts.ubuntuVersion as ServerCredentials['ubuntuVersion'],
    };
  } else {
    creds = await promptServerCredentials({
      host: opts.host,
      port: opts.port,
      username: opts.user,
      location: opts.location as 'ir' | 'global',
    });
  }

  const { components } = await inquirer.prompt([
    {
      type: 'checkbox',
      name: 'components',
      message: 'What do you want to install?',
      choices: [
        { name: 'Docker', value: 'docker', checked: true },
        { name: 'Nginx (for subdomain routing)', value: 'nginx', checked: true },
        { name: 'Node.js + PM2', value: 'nodejs', checked: true },
        { name: 'PHP + PHP-FPM', value: 'php', checked: false },
      ],
    },
  ]);

  console.log(chalk.yellow(`\nConnecting to ${creds.host}:${creds.port}...`));
  const ssh = new SSHClient(creds);
  try {
    await ssh.connect();
    console.log(chalk.green(`Connected to ${creds.host}\n`));

    await ssh.sudo('apt-get update -y');

    if (creds.location === 'ir') {
      await configureUbuntuMirrors(ssh, creds);
    }

    if (components.includes('docker')) {
      await installDocker(ssh, creds);
      await installDockerCompose(ssh);
    }
    if (components.includes('nginx')) {
      await installNginx(ssh);
    }
    if (components.includes('nodejs')) {
      await installNodejs(ssh, creds);
      await installPm2(ssh);
    }
    if (components.includes('php')) {
      await installPhp(ssh);
    }

    console.log(chalk.green('\n✓ Server initialization complete!'));
    console.log(chalk.gray(`  Server ${creds.host} is ready for deployments.\n`));
  } finally {
    ssh.disconnect();
  }
}
