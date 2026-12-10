import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const TOOLS = [
  'bulk-organic-utm-generator',
  'og-image-generator',
  'qr-code-generator',
  'screenshot-beautifier',
];
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

for (const slug of TOOLS) {
  console.log(`\n==> Testing ${slug}...`);
  execFileSync(npmCmd, ['test'], {
    cwd: path.join(rootDir, slug),
    stdio: 'inherit',
  });
}
