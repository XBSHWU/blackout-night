// Starts Blender in the background to build the models. Set BLENDER to use another installation.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import school from '../src/data/school.js';

const out = new URL('./out/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('layout.json', out), JSON.stringify(school, null, 1));

const blender = process.env.BLENDER
  ?? 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Blender\\blender.exe';
const script = fileURLToPath(new URL('./build_all.py', import.meta.url));
const result = spawnSync(
  blender,
  ['--background', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
if (result.error) console.error(`Could not start Blender at ${blender}: ${result.error.message}`);
process.exit(result.status ?? 1);
