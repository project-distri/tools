import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { discoverTools } from './tool-discovery.mjs';

const tools = discoverTools();
const requestedSlug = process.argv[2]?.trim();

if (!requestedSlug) {
  console.log('Usage: npm run dev -- <tool-slug>\n\nAvailable tools:');
  for (const tool of tools) {
    console.log(`  - ${tool.slug}  (${tool.title})`);
  }
  console.log('\nTo test all tools inside the simulated DistriDash embed shell:\n  npm run preview');
  process.exit(0);
}

const match = tools.find((t) => t.slug === requestedSlug);
if (!match) {
  console.error(`Unknown tool "${requestedSlug}". Available: ${tools.map((t) => t.slug).join(', ')}`);
  process.exit(1);
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const nodeModulesDir = path.join(match.dir, 'node_modules');

if (!fs.existsSync(nodeModulesDir)) {
  console.log(`Installing dependencies for ${match.slug}...`);
  const installer = spawn(npmCmd, ['install'], { cwd: match.dir, stdio: 'inherit' });
  await new Promise((resolve, reject) => {
    installer.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`npm install exited ${code}`))));
  });
}

console.log(`Starting Vite dev server for ${match.slug}...`);
const child = spawn(npmCmd, ['run', 'dev'], { cwd: match.dir, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
