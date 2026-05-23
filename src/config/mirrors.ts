import { UbuntuVersion } from '../types';

export const CHABOKAN_MIRROR_BASE = 'https://mirror2.chabokan.net';

export const NPM_MIRROR = {
  registry: `${CHABOKAN_MIRROR_BASE}/npm/`,
  original: 'https://registry.npmjs.org/',
};

export const DOCKER_MIRROR = {
  registryMirrors: [CHABOKAN_MIRROR_BASE],
};

export const UBUNTU_MIRROR_BASE = `${CHABOKAN_MIRROR_BASE}/ubuntu`;

export function getUbuntuMirrorLines(version: UbuntuVersion): string {
  return [
    `deb [trusted=yes] ${UBUNTU_MIRROR_BASE} ${version} main universe`,
    `deb [trusted=yes] ${UBUNTU_MIRROR_BASE} ${version}-updates main universe`,
    `deb [trusted=yes] ${UBUNTU_MIRROR_BASE} ${version}-security main universe`,
  ].join('\n');
}

export function getUbuntuSourcesList(version: UbuntuVersion): string {
  return getUbuntuMirrorLines(version);
}
