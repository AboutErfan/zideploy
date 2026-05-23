import inquirer from 'inquirer';
import { ServerCredentials, DeployConfig, UbuntuVersion, UBUNTU_VERSION_NAMES, DomainType } from '../types';

export async function promptServerCredentials(defaults?: Partial<ServerCredentials>): Promise<ServerCredentials> {
  const answers = await inquirer.prompt([
    {
      type: 'input',
      name: 'host',
      message: 'Server IP address:',
      default: defaults?.host,
      validate: (v: string) => /^[\d.]+$/.test(v) || 'Enter a valid IP address',
    },
    {
      type: 'number',
      name: 'port',
      message: 'SSH port:',
      default: defaults?.port ?? 22,
    },
    {
      type: 'input',
      name: 'username',
      message: 'SSH username:',
      default: defaults?.username ?? 'root',
    },
    {
      type: 'password',
      name: 'password',
      message: 'SSH password:',
      mask: '*',
    },
    {
      type: 'list',
      name: 'location',
      message: 'Server location:',
      choices: [
        { name: 'Iran (IR) — will configure local mirrors', value: 'ir' },
        { name: 'Global — use default registries', value: 'global' },
      ],
      default: defaults?.location ?? 'global',
    },
    {
      type: 'list',
      name: 'ubuntuVersion',
      message: 'Ubuntu version:',
      choices: (Object.entries(UBUNTU_VERSION_NAMES) as [UbuntuVersion, string][]).map(
        ([value, name]) => ({ name, value })
      ),
      when: (ans: Record<string, unknown>) => ans['location'] === 'ir',
    },
  ]);

  return answers as unknown as ServerCredentials;
}

export async function promptDeployConfig(server: ServerCredentials): Promise<DeployConfig> {
  const { projectName } = await inquirer.prompt([
    {
      type: 'input',
      name: 'projectName',
      message: 'Project name (e.g. parwindoor → parwindoor.zisites.app):',
      validate: (v: string) => /^[a-z0-9-]+$/.test(v) || 'Use lowercase letters, numbers, and hyphens only',
    },
  ]);

  const { domainType } = await inquirer.prompt([
    {
      type: 'list',
      name: 'domainType',
      message: 'What domain do you want for this project?',
      choices: [
        {
          name: `Subdomain on your platform domain — e.g. ${projectName}.mysite.com (ready instantly)`,
          value: 'subdomain',
        },
        {
          name: 'A completely separate domain — e.g. myclientsite.com',
          value: 'custom',
        },
      ],
    },
  ]) as { domainType: DomainType };

  let clientDomain = '';
  if (domainType === 'custom') {
    const ans = await inquirer.prompt([
      {
        type: 'input',
        name: 'clientDomain',
        message: 'Your domain (e.g. example.com):',
        validate: (v: string) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(v.trim()) || 'Enter a valid domain name',
        filter: (v: string) => v.trim().toLowerCase().replace(/^www\./, ''),
      },
    ]);
    clientDomain = ans.clientDomain;
  }

  const { localProjectPath, appPort } = await inquirer.prompt([
    {
      type: 'input',
      name: 'localProjectPath',
      message: 'Local path to your project folder:',
      validate: (v: string) => v.length > 0 || 'Path is required',
    },
    {
      type: 'number',
      name: 'appPort',
      message: 'Which port does your app run on?',
      default: 3000,
    },
  ]);

  return { server, projectName, clientDomain, localProjectPath, appPort, domainType } as DeployConfig;
}
