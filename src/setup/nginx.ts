import ora from 'ora';
import { SSHClient } from '../ssh/client';
import { NginxSubdomainConfig, PLATFORM_DOMAIN } from '../types';

export async function installNginx(ssh: SSHClient): Promise<void> {
  const alreadyInstalled = await ssh.commandExists('nginx');
  if (alreadyInstalled) {
    console.log('  Nginx already installed, skipping.');
    return;
  }

  const spinner = ora('Installing Nginx...').start();
  try {
    await ssh.sudo('apt-get install -y nginx');
    await ssh.sudo('systemctl enable nginx');
    await ssh.sudo('systemctl start nginx');
    spinner.succeed('Nginx installed');
  } catch (err) {
    spinner.fail('Failed to install Nginx');
    throw err;
  }
}

function buildNginxConfig(config: NginxSubdomainConfig): string {
  const subdomain = `${config.projectName}.${PLATFORM_DOMAIN}`;
  const serverNames = config.clientDomain
    ? `${subdomain} ${config.clientDomain} www.${config.clientDomain}`
    : subdomain;

  return `server {
    listen 80;
    server_name ${serverNames};

    access_log /var/log/nginx/${config.projectName}.access.log;
    error_log  /var/log/nginx/${config.projectName}.error.log;

    location / {
        proxy_pass         http://127.0.0.1:${config.appPort};
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_cache_bypass $http_upgrade;
    }
}
`;
}

export async function createSubdomain(ssh: SSHClient, config: NginxSubdomainConfig): Promise<void> {
  const spinner = ora(`Setting up ${config.projectName}.${PLATFORM_DOMAIN}...`).start();
  try {
    const nginxConf = buildNginxConfig(config);
    const confPath = `/etc/nginx/sites-available/${config.projectName}`;
    const enabledPath = `/etc/nginx/sites-enabled/${config.projectName}`;

    await ssh.sudo(`bash -c "cat > ${confPath} << 'NGINX_EOF'\n${nginxConf}\nNGINX_EOF"`);
    await ssh.sudo(`ln -sf ${confPath} ${enabledPath}`);
    await ssh.sudo('nginx -t');
    await ssh.sudo('systemctl reload nginx');

    spinner.succeed(`Subdomain configured: ${config.projectName}.${PLATFORM_DOMAIN}`);
    if (config.clientDomain) {
      console.log(`  Also serving: ${config.clientDomain}`);
    }
  } catch (err) {
    spinner.fail('Failed to configure Nginx subdomain');
    throw err;
  }
}

export async function removeSubdomain(ssh: SSHClient, projectName: string): Promise<void> {
  const spinner = ora(`Removing subdomain for ${projectName}...`).start();
  try {
    await ssh.sudo(`rm -f /etc/nginx/sites-enabled/${projectName}`);
    await ssh.sudo(`rm -f /etc/nginx/sites-available/${projectName}`);
    await ssh.sudo('systemctl reload nginx');
    spinner.succeed(`Subdomain removed: ${projectName}.${PLATFORM_DOMAIN}`);
  } catch (err) {
    spinner.fail('Failed to remove Nginx subdomain');
    throw err;
  }
}
