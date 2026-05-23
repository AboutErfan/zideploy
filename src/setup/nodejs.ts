import ora from 'ora';
import { SSHClient } from '../ssh/client';
import { ServerCredentials } from '../types';
import { configureNpmMirror } from './mirrors';

const NODE_VERSION = '20';

export async function installNodejs(ssh: SSHClient, creds: ServerCredentials): Promise<void> {
  const alreadyInstalled = await ssh.commandExists('node');
  if (alreadyInstalled) {
    console.log('  Node.js already installed, skipping.');
    if (creds.location === 'ir') {
      await configureNpmMirror(ssh);
    }
    return;
  }

  const spinner = ora(`Installing Node.js ${NODE_VERSION}...`).start();
  try {
    await ssh.sudo(`curl -fsSL https://deb.nodesource.com/setup_${NODE_VERSION}.x | bash -`);
    await ssh.sudo('apt-get install -y nodejs');

    if (creds.location === 'ir') {
      spinner.text = 'Configuring npm mirror for IR...';
      await configureNpmMirror(ssh);
    }

    spinner.succeed(`Node.js ${NODE_VERSION} installed`);
  } catch (err) {
    spinner.fail('Failed to install Node.js');
    throw err;
  }
}

export async function installPm2(ssh: SSHClient): Promise<void> {
  const alreadyInstalled = await ssh.commandExists('pm2');
  if (alreadyInstalled) return;

  const spinner = ora('Installing PM2...').start();
  try {
    await ssh.exec('npm install -g pm2');
    await ssh.sudo('pm2 startup systemd -u root --hp /root');
    spinner.succeed('PM2 installed');
  } catch (err) {
    spinner.fail('Failed to install PM2');
    throw err;
  }
}

export async function installPhp(ssh: SSHClient): Promise<void> {
  const alreadyInstalled = await ssh.commandExists('php');
  if (alreadyInstalled) {
    console.log('  PHP already installed, skipping.');
    return;
  }

  const spinner = ora('Installing PHP + PHP-FPM...').start();
  try {
    await ssh.sudo('apt-get install -y php php-fpm php-cli php-mbstring php-xml php-curl php-zip php-mysql php-pgsql');
    await ssh.sudo('systemctl enable php*-fpm');
    await ssh.sudo('systemctl start php*-fpm');
    spinner.succeed('PHP installed');
  } catch (err) {
    spinner.fail('Failed to install PHP');
    throw err;
  }
}
