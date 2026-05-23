import ora from 'ora';
import * as path from 'path';
import * as fs from 'fs';
import { SSHClient } from '../ssh/client';
import { DeployConfig, ProjectType } from '../types';
import { getAppEntryPoint } from './detector';

const DEPLOY_BASE = '/var/www/zisites';

async function uploadFiles(ssh: SSHClient, config: DeployConfig): Promise<string> {
  const projectDir = `${DEPLOY_BASE}/${config.projectName}`;
  const spinner = ora(`Uploading files to ${projectDir}...`).start();
  try {
    await ssh.sudo(`mkdir -p ${projectDir}`);
    await ssh.putDirectory(config.localProjectPath, projectDir);
    spinner.succeed('Files uploaded');
    return projectDir;
  } catch (err) {
    spinner.fail('File upload failed');
    throw err;
  }
}

export async function deployNode(ssh: SSHClient, config: DeployConfig): Promise<void> {
  const projectDir = await uploadFiles(ssh, config);

  let spinner = ora('Installing npm dependencies...').start();
  try {
    await ssh.exec(`cd ${projectDir} && npm install --production`);
    spinner.succeed('npm install done');
  } catch (err) {
    spinner.fail('npm install failed');
    throw err;
  }

  const entryPoint = getAppEntryPoint(config.localProjectPath) || 'index.js';

  spinner = ora('Starting app with PM2...').start();
  try {
    await ssh.exec(`pm2 delete ${config.projectName} 2>/dev/null || true`);
    await ssh.exec(
      `cd ${projectDir} && PORT=${config.appPort} pm2 start ${entryPoint} --name ${config.projectName} --update-env`
    );
    await ssh.exec('pm2 save');
    spinner.succeed(`App started with PM2 (port ${config.appPort})`);
  } catch (err) {
    spinner.fail('PM2 start failed');
    throw err;
  }
}

export async function deployPhp(ssh: SSHClient, config: DeployConfig): Promise<void> {
  const projectDir = await uploadFiles(ssh, config);

  const spinner = ora('Configuring PHP-FPM pool...').start();
  try {
    const phpVersion = (await ssh.exec('php -r "echo PHP_MAJOR_VERSION.\".\".PHP_MINOR_VERSION;"')).stdout.trim();
    const poolConf = `[${config.projectName}]
user = www-data
group = www-data
listen = 127.0.0.1:${config.appPort}
listen.owner = www-data
listen.group = www-data
pm = dynamic
pm.max_children = 5
pm.start_servers = 2
pm.min_spare_servers = 1
pm.max_spare_servers = 3
chdir = ${projectDir}
`;
    await ssh.sudo(
      `bash -c "cat > /etc/php/${phpVersion}/fpm/pool.d/${config.projectName}.conf << 'POOL_EOF'\n${poolConf}\nPOOL_EOF"`
    );
    await ssh.sudo(`systemctl restart php${phpVersion}-fpm`);
    spinner.succeed(`PHP-FPM pool configured on port ${config.appPort}`);
  } catch (err) {
    spinner.fail('PHP-FPM configuration failed');
    throw err;
  }
}

export async function deployStatic(ssh: SSHClient, config: DeployConfig): Promise<void> {
  const projectDir = await uploadFiles(ssh, config);

  const spinner = ora('Configuring Nginx for static files...').start();
  try {
    const staticConf = `server {
    listen ${config.appPort};
    root ${projectDir};
    index index.html index.htm;
    location / {
        try_files $uri $uri/ /index.html;
    }
}
`;
    await ssh.sudo(
      `bash -c "cat > /etc/nginx/sites-available/${config.projectName}-static << 'STATIC_EOF'\n${staticConf}\nSTATIC_EOF"`
    );
    await ssh.sudo(`ln -sf /etc/nginx/sites-available/${config.projectName}-static /etc/nginx/sites-enabled/`);
    await ssh.sudo('nginx -t && systemctl reload nginx');
    spinner.succeed(`Static site served on port ${config.appPort}`);
  } catch (err) {
    spinner.fail('Static deployment failed');
    throw err;
  }
}
