import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { discoverTools } from './tool-discovery.mjs';

const tools = discoverTools();
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (tools.length === 0) {
  console.log('No tools discovered.');
  process.exit(0);
}

for (const tool of tools) {
  if (!tool.hasTest) {
    console.log(`\n==> Skipping tests for ${tool.slug} (no "test" script in package.json)`);
    continue;
  }

  const nodeModulesDir = path.join(tool.dir, 'node_modules');
  if (!fs.existsSync(nodeModulesDir)) {
    const hasLock = fs.existsSync(path.join(tool.dir, 'package-lock.json'));
    console.log(`\n==> Installing dependencies for ${tool.slug}...`);
    execFileSync(npmCmd, [hasLock ? 'ci' : 'install'], { cwd: tool.dir, stdio: 'inherit' });
  }

  console.log(`\n==> Testing ${tool.slug}...`);
  execFileSync(npmCmd, ['test'], {
    cwd: tool.dir,
    stdio: 'inherit',
  });
}
