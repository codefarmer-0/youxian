import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'youxian-client-test-'));
const replayOutfile = join(dir, 'replayStats.test.mjs');
const seenOutfile = join(dir, 'seenTiles.test.mjs');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try {
  await build({
    entryPoints: [resolve(root, 'packages/client/src/utils/replayStats.test.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: replayOutfile,
    sourcemap: false,
  });
  await build({
    entryPoints: [resolve(root, 'packages/client/src/utils/seenTiles.test.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: seenOutfile,
    sourcemap: false,
  });
  const child = spawn(process.execPath, ['--test', replayOutfile, seenOutfile], { stdio: 'inherit' });
  const code = await new Promise((resolve) => child.on('exit', (value) => resolve(value ?? 1)));
  if (code !== 0) process.exitCode = code;
} finally {
  await rm(dir, { recursive: true, force: true });
}
