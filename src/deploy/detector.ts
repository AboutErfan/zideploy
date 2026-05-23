import * as fs from 'fs';
import * as path from 'path';
import { ProjectType } from '../types';

export function detectProjectType(projectPath: string): ProjectType {
  const files = fs.readdirSync(projectPath);

  if (files.includes('Dockerfile') || files.includes('docker-compose.yml') || files.includes('docker-compose.yaml')) {
    return 'docker';
  }
  if (files.includes('go.mod')) {
    return 'go';
  }
  if (files.includes('package.json')) {
    return 'node';
  }
  if (files.includes('composer.json') || files.some(f => f.endsWith('.php'))) {
    return 'php';
  }
  if (files.some(f => f.endsWith('.html') || f.endsWith('.htm'))) {
    return 'static';
  }
  return 'unknown';
}

export function getAppEntryPoint(projectPath: string): string | null {
  const pkg = path.join(projectPath, 'package.json');
  if (fs.existsSync(pkg)) {
    const json = JSON.parse(fs.readFileSync(pkg, 'utf-8'));
    return json.main || json.scripts?.start?.replace('node ', '') || 'index.js';
  }
  return null;
}
