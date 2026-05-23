import ora from 'ora';
import * as path from 'path';
import { SSHClient } from '../ssh/client';
import { DeployConfig } from '../types';

const DEPLOY_BASE = '/var/www/zisites';

export async function deployWithDocker(ssh: SSHClient, config: DeployConfig): Promise<void> {
  const projectDir = `${DEPLOY_BASE}/${config.projectName}`;

  let spinner = ora(`Uploading project files to ${projectDir}...`).start();
  try {
    await ssh.sudo(`mkdir -p ${projectDir}`);
    if (config.server.username !== 'root') {
      await ssh.sudo(`chown ${config.server.username}:${config.server.username} ${projectDir}`);
    }
    await ssh.putDirectory(config.localProjectPath, projectDir);
    spinner.succeed('Files uploaded');
  } catch (err) {
    spinner.fail('File upload failed');
    throw err;
  }

  spinner = ora('Building Docker image...').start();
  try {
    const imageName = `zisites_${config.projectName}`;
    await ssh.sudo(`docker build -t ${imageName} ${projectDir}`);
    spinner.succeed(`Docker image built: ${imageName}`);

    spinner = ora('Starting Docker container...').start();
    await ssh.sudo(`docker rm -f ${config.projectName} 2>/dev/null || true`);
    await ssh.sudo(
      `docker run -d --name ${config.projectName} --restart unless-stopped -p ${config.appPort}:${config.appPort} ${imageName}`
    );
    spinner.succeed(`Container running on port ${config.appPort}`);
  } catch (err) {
    spinner.fail('Docker deployment failed');
    throw err;
  }
}

export async function deployWithDockerCompose(ssh: SSHClient, config: DeployConfig): Promise<void> {
  const projectDir = `${DEPLOY_BASE}/${config.projectName}`;

  let spinner = ora(`Uploading project files to ${projectDir}...`).start();
  try {
    await ssh.sudo(`mkdir -p ${projectDir}`);
    await ssh.putDirectory(config.localProjectPath, projectDir);
    spinner.succeed('Files uploaded');
  } catch (err) {
    spinner.fail('File upload failed');
    throw err;
  }

  spinner = ora('Starting Docker Compose services...').start();
  try {
    await ssh.sudo(`docker compose -f ${projectDir}/docker-compose.yml down 2>/dev/null || true`);
    await ssh.sudo(`docker compose -f ${projectDir}/docker-compose.yml up -d --build`);
    spinner.succeed('Docker Compose services started');
  } catch (err) {
    spinner.fail('Docker Compose deployment failed');
    throw err;
  }
}
