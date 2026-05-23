import ora from 'ora';
import { SSHClient } from '../ssh/client';

const ZONES_DIR = '/etc/bind/zones';
const ZIDEPLOY_CONF = '/etc/zideploy/platform_domain';

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getNs1(platformDomain: string): string {
  return `ns1.${platformDomain}`;
}

export function getNs2(platformDomain: string): string {
  return `ns2.${platformDomain}`;
}

function serial(): string {
  const d = new Date();
  return (
    `${d.getFullYear()}` +
    `${String(d.getMonth() + 1).padStart(2, '0')}` +
    `${String(d.getDate()).padStart(2, '0')}01`
  );
}

// ─── Zone file builders ───────────────────────────────────────────────────────

function buildPlatformZone(platformDomain: string, serverIp: string): string {
  const ns1 = getNs1(platformDomain);
  const ns2 = getNs2(platformDomain);
  return [
    `$TTL 3600`,
    `@   IN  SOA ${ns1}. admin.${platformDomain}. (`,
    `        ${serial()} ; Serial`,
    `        3600        ; Refresh`,
    `        1800        ; Retry`,
    `        604800      ; Expire`,
    `        3600 )      ; Minimum TTL`,
    ``,
    `; Nameservers`,
    `@   IN  NS  ${ns1}.`,
    `@   IN  NS  ${ns2}.`,
    ``,
    `; Glue records — ns1 and ns2 both live on this server`,
    `ns1 IN  A   ${serverIp}`,
    `ns2 IN  A   ${serverIp}`,
    ``,
    `; Platform domain and every subdomain resolve here`,
    `@   IN  A   ${serverIp}`,
    `*   IN  A   ${serverIp}`,
  ].join('\n') + '\n';
}

function buildCustomDomainZone(
  domain: string,
  serverIp: string,
  platformDomain: string
): string {
  const ns1 = getNs1(platformDomain);
  const ns2 = getNs2(platformDomain);
  return [
    `$TTL 3600`,
    `@   IN  SOA ${ns1}. admin.${platformDomain}. (`,
    `        ${serial()} ; Serial`,
    `        3600        ; Refresh`,
    `        1800        ; Retry`,
    `        604800      ; Expire`,
    `        3600 )      ; Minimum TTL`,
    ``,
    `; Nameservers (same server as platform)`,
    `@   IN  NS  ${ns1}.`,
    `@   IN  NS  ${ns2}.`,
    ``,
    `; Domain and www both point here`,
    `@   IN  A   ${serverIp}`,
    `www IN  A   ${serverIp}`,
  ].join('\n') + '\n';
}

// ─── Server config persistence ────────────────────────────────────────────────

export async function savePlatformDomain(ssh: SSHClient, domain: string): Promise<void> {
  await ssh.sudo('mkdir -p /etc/zideploy');
  await ssh.writeFile(ZIDEPLOY_CONF, domain + '\n');
}

export async function readPlatformDomain(ssh: SSHClient): Promise<string | null> {
  const result = await ssh.exec(`cat ${ZIDEPLOY_CONF} 2>/dev/null || echo ""`);
  const domain = result.stdout.trim();
  return domain || null;
}

// ─── BIND9 install ────────────────────────────────────────────────────────────

export async function installBind9(ssh: SSHClient): Promise<void> {
  const installed = await ssh.commandExists('named');
  if (installed) {
    console.log('  DNS server already installed, skipping.');
    return;
  }
  const spinner = ora('Installing DNS server...').start();
  try {
    await ssh.sudo('DEBIAN_FRONTEND=noninteractive apt-get install -y bind9 bind9utils dnsutils');
    await ssh.sudo('systemctl enable named');
    await ssh.sudo('systemctl start named');
    spinner.succeed('DNS server installed');
  } catch (err) {
    spinner.fail('Failed to install DNS server');
    throw err;
  }
}

// ─── Platform zone (run once per server) ─────────────────────────────────────

export async function setupPlatformZone(
  ssh: SSHClient,
  serverIp: string,
  platformDomain: string
): Promise<void> {
  const spinner = ora(`Setting up DNS for ${platformDomain}...`).start();
  try {
    await ssh.sudo(`mkdir -p ${ZONES_DIR}`);
    await ssh.writeFile(`${ZONES_DIR}/${platformDomain}.zone`, buildPlatformZone(platformDomain, serverIp));
    await ensureZoneInConf(ssh, platformDomain);
    await ssh.sudo('named-checkconf && systemctl reload named');
    await savePlatformDomain(ssh, platformDomain);
    spinner.succeed(`DNS ready — *.${platformDomain} all resolve to this server`);
  } catch (err) {
    spinner.fail('Failed to set up platform DNS zone');
    throw err;
  }
}

// ─── Per-site custom domain zone ──────────────────────────────────────────────

export async function addCustomDomainZone(
  ssh: SSHClient,
  domain: string,
  serverIp: string,
  platformDomain: string
): Promise<void> {
  const spinner = ora(`Adding DNS zone for ${domain}...`).start();
  try {
    await ssh.sudo(`mkdir -p ${ZONES_DIR}`);
    await ssh.writeFile(
      `${ZONES_DIR}/${domain}.zone`,
      buildCustomDomainZone(domain, serverIp, platformDomain)
    );
    await ensureZoneInConf(ssh, domain);
    await ssh.sudo('named-checkconf && systemctl reload named');
    spinner.succeed(`DNS zone ready for ${domain}`);
  } catch (err) {
    spinner.fail(`Failed to add DNS zone for ${domain}`);
    throw err;
  }
}

// ─── Internal ────────────────────────────────────────────────────────────────

async function ensureZoneInConf(ssh: SSHClient, domain: string): Promise<void> {
  const check = await ssh.exec(
    `grep -q 'zone "${domain}"' /etc/bind/named.conf.local 2>/dev/null && echo EXISTS || echo NEW`
  );
  if (check.stdout.trim() === 'EXISTS') return;

  const entry =
    `\nzone "${domain}" {\n` +
    `    type master;\n` +
    `    file "${ZONES_DIR}/${domain}.zone";\n` +
    `};\n`;

  await ssh.writeFile('/tmp/_zideploy_zone.tmp', entry);
  await ssh.sudo('cat /tmp/_zideploy_zone.tmp >> /etc/bind/named.conf.local');
  await ssh.sudo('rm -f /tmp/_zideploy_zone.tmp');
}
