import { NodeSSH, SSHExecCommandOptions } from 'node-ssh';
import { ServerCredentials, CommandResult } from '../types';

function shellEscape(str: string): string {
  return str.replace(/'/g, "'\\''");
}

export class SSHClient {
  private ssh: NodeSSH;
  private creds: ServerCredentials;
  private isRoot: boolean = false;

  constructor(credentials: ServerCredentials) {
    this.ssh = new NodeSSH();
    this.creds = credentials;
  }

  async connect(): Promise<void> {
    await this.ssh.connect({
      host: this.creds.host,
      port: this.creds.port,
      username: this.creds.username,
      password: this.creds.password,
      readyTimeout: 20000,
    });
    this.isRoot = this.creds.username === 'root';
  }

  async exec(command: string, opts?: SSHExecCommandOptions): Promise<CommandResult> {
    const result = await this.ssh.execCommand(command, opts);
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      code: result.code,
    };
  }

  async sudo(command: string, opts?: SSHExecCommandOptions): Promise<CommandResult> {
    if (this.isRoot) {
      return this.exec(command, opts);
    }
    const escaped = shellEscape(this.creds.password);
    return this.exec(`echo '${escaped}' | sudo -S bash -c '${shellEscape(command)}'`, opts);
  }

  async writeFile(remotePath: string, content: string): Promise<void> {
    const escaped = content.replace(/'/g, "'\\''");
    await this.sudo(`tee ${remotePath} > /dev/null << 'ZIDEPLOY_EOF'\n${content}\nZIDEPLOY_EOF`);
  }

  async putDirectory(localPath: string, remotePath: string): Promise<void> {
    await this.ssh.putDirectory(localPath, remotePath, {
      recursive: true,
      concurrency: 5,
      validate: (itemPath) => {
        const base = itemPath.split('/').pop() || '';
        return base !== 'node_modules' && base !== '.git' && base !== 'dist';
      },
    });
  }

  async fileExists(remotePath: string): Promise<boolean> {
    const result = await this.exec(`test -f ${remotePath} && echo yes || echo no`);
    return result.stdout.trim() === 'yes';
  }

  async directoryExists(remotePath: string): Promise<boolean> {
    const result = await this.exec(`test -d ${remotePath} && echo yes || echo no`);
    return result.stdout.trim() === 'yes';
  }

  async commandExists(cmd: string): Promise<boolean> {
    const result = await this.exec(`command -v ${cmd} && echo yes || echo no`);
    return result.stdout.trim() === 'yes';
  }

  disconnect(): void {
    this.ssh.dispose();
  }
}
