import ora from 'ora';
import { SSHClient } from '../ssh/client';
import { ServerCredentials } from '../types';
import { getUbuntuSourcesList, NPM_MIRROR, DOCKER_MIRROR } from '../config/mirrors';

export async function configureUbuntuMirrors(ssh: SSHClient, creds: ServerCredentials): Promise<void> {
  if (creds.location !== 'ir' || !creds.ubuntuVersion) return;

  const spinner = ora('Configuring Ubuntu mirrors for IR server...').start();
  try {
    const mirrorContent = getUbuntuSourcesList(creds.ubuntuVersion);
    await ssh.sudo(`cp /etc/apt/sources.list /etc/apt/sources.list.bak`);
    await ssh.sudo(`bash -c "echo '${mirrorContent.replace(/'/g, "'\\''")}' > /etc/apt/sources.list"`);
    await ssh.sudo('apt-get update -y');
    spinner.succeed('Ubuntu apt mirrors configured (Chabokan)');
  } catch (err) {
    spinner.fail('Failed to configure Ubuntu mirrors');
    throw err;
  }
}

export async function configureDockerMirrors(ssh: SSHClient): Promise<void> {
  const spinner = ora('Configuring Docker registry mirrors for IR server...').start();
  try {
    const daemonJson = JSON.stringify(DOCKER_MIRROR, null, 2);
    await ssh.sudo(`mkdir -p /etc/docker`);
    await ssh.sudo(`bash -c "echo '${daemonJson.replace(/'/g, "'\\''")}' > /etc/docker/daemon.json"`);
    await ssh.sudo('systemctl restart docker');
    spinner.succeed('Docker mirrors configured (Chabokan)');
  } catch (err) {
    spinner.fail('Failed to configure Docker mirrors');
    throw err;
  }
}

export async function configureNpmMirror(ssh: SSHClient): Promise<void> {
  const spinner = ora('Configuring npm registry mirror for IR server...').start();
  try {
    await ssh.exec(`npm config set registry ${NPM_MIRROR.registry}`);
    spinner.succeed(`npm registry set to ${NPM_MIRROR.registry}`);
  } catch (err) {
    spinner.fail('Failed to configure npm mirror');
    throw err;
  }
}
