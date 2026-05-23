import ora from 'ora';
import { SSHClient } from '../ssh/client';
import { ServerCredentials } from '../types';
import { configureDockerMirrors } from './mirrors';

export async function installDocker(ssh: SSHClient, creds: ServerCredentials): Promise<void> {
  const alreadyInstalled = await ssh.commandExists('docker');
  if (alreadyInstalled) {
    console.log('  Docker already installed, skipping.');
    if (creds.location === 'ir') {
      await configureDockerMirrors(ssh);
    }
    return;
  }

  const spinner = ora('Installing Docker...').start();
  try {
    await ssh.sudo('apt-get install -y ca-certificates curl gnupg lsb-release');
    await ssh.sudo('install -m 0755 -d /etc/apt/keyrings');
    await ssh.sudo('curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc');
    await ssh.sudo('chmod a+r /etc/apt/keyrings/docker.asc');
    await ssh.sudo(
      `bash -c 'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list'`
    );
    await ssh.sudo('apt-get update -y');
    await ssh.sudo('apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin');
    await ssh.sudo('systemctl enable docker');
    await ssh.sudo('systemctl start docker');
    spinner.succeed('Docker installed');

    if (creds.location === 'ir') {
      await configureDockerMirrors(ssh);
    }
  } catch (err) {
    spinner.fail('Failed to install Docker');
    throw err;
  }
}

export async function installDockerCompose(ssh: SSHClient): Promise<void> {
  const alreadyInstalled = await ssh.commandExists('docker-compose');
  if (alreadyInstalled) return;

  const spinner = ora('Installing Docker Compose...').start();
  try {
    await ssh.sudo(
      'curl -SL "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose'
    );
    await ssh.sudo('chmod +x /usr/local/bin/docker-compose');
    spinner.succeed('Docker Compose installed');
  } catch (err) {
    spinner.fail('Failed to install Docker Compose');
    throw err;
  }
}
