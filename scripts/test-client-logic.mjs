import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'youxian-client-test-'));
const replayOutfile = join(dir, 'replayStats.test.mjs');
const seenOutfile = join(dir, 'seenTiles.test.mjs');
const swUpdateOutfile = join(dir, 'swUpdate.test.mjs');
const nativeBackOutfile = join(dir, 'nativeBack.test.mjs');
const audioLifecycleOutfile = join(dir, 'audioLifecycle.test.mjs');
const swRoutingOutfile = join(dir, 'swRouting.test.mjs');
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
  await build({
    entryPoints: [resolve(root, 'packages/client/src/utils/swUpdate.test.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: swUpdateOutfile,
    sourcemap: false,
  });
  await build({
    entryPoints: [resolve(root, 'packages/client/src/utils/nativeBack.test.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: nativeBackOutfile,
    sourcemap: false,
  });
  await build({
    entryPoints: [resolve(root, 'packages/client/src/utils/audioLifecycle.test.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: audioLifecycleOutfile,
    sourcemap: false,
  });
  await build({
    entryPoints: [resolve(root, 'packages/client/src/utils/swRouting.test.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: swRoutingOutfile,
    sourcemap: false,
  });
  const child = spawn(process.execPath, ['--test', replayOutfile, seenOutfile, swUpdateOutfile, nativeBackOutfile, audioLifecycleOutfile, swRoutingOutfile], {
    stdio: 'inherit',
    env: { ...process.env, YXPH_SW_SOURCE: resolve(root, 'packages/client/public/sw.js') },
  });
  const code = await new Promise((resolve) => child.on('exit', (value) => resolve(value ?? 1)));
  if (code !== 0) process.exitCode = code;
} finally {
  await rm(dir, { recursive: true, force: true });
}
