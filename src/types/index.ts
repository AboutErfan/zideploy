export type UbuntuVersion = 'bionic' | 'focal' | 'jammy' | 'noble';
export type ServerLocation = 'ir' | 'global';
export type ProjectType = 'node' | 'php' | 'docker' | 'go' | 'static' | 'unknown';
export type DomainType = 'subdomain' | 'custom';

export interface ServerCredentials {
  host: string;
  port: number;
  username: string;
  password: string;
  location: ServerLocation;
  ubuntuVersion?: UbuntuVersion;
}

export interface DeployConfig {
  server: ServerCredentials;
  projectName: string;
  clientDomain: string;
  localProjectPath: string;
  appPort: number;
  projectType?: ProjectType;
  domainType?: DomainType;
  platformDomain?: string;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

export interface NginxSubdomainConfig {
  projectName: string;
  appPort: number;
  clientDomain?: string;
}

export const UBUNTU_VERSION_NAMES: Record<UbuntuVersion, string> = {
  bionic: '18.04 (Bionic)',
  focal: '20.04 (Focal)',
  jammy: '22.04 (Jammy)',
  noble: '24.04 (Noble)',
};

export const PLATFORM_DOMAIN = 'zisites.app';
