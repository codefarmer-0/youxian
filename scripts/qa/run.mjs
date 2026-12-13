import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'xy-games-'));
console.log(`QA evidence: ${out}`);

// Snapshot both builds so concurrent rebuilds cannot change a running suite.
for (const name of ['shared', 'server']) {
  for (const file of ['package.json', 'dist']) {
    cpSync(join(root, 'packages', name, file), join(out, 'node_modules/@youxian', name, file), { recursive: true });
  }
}
const require = createRequire(join(root, 'packages/server/package.json'));
cpSync(dirname(require.resolve('ws/package.json')), join(out, 'node_modules/ws'), { recursive: true });
for (const file of ['checks.mjs', 'offline.mjs', 'online.mjs', 'gold.mjs', 'reconnect.mjs']) {
  cpSync(new URL(file, import.meta.url), join(out, file));
}
await build({
  absWorkingDir: root,
  stdin: {
    contents: `export * from './offlinePractice'; export * from './offlineStorage';
      export { parseRoomInvite } from './roomInvite';
      export { buildTableStateVM, matchHistoryToVM, replayRecordToMatchRecordVM } from './adapters';`,
    resolveDir: join(root, 'packages/client/src/services'),
  },
  bundle: true, platform: 'node', format: 'esm', external: ['@youxian/shared'],
  define: { 'import.meta.env.DEV': 'false', 'process.env.NODE_ENV': '"production"' },
  outfile: join(out, 'client.mjs'),
});

await build({
  absWorkingDir: root,
  stdin: {
    contents: `export * from './api'; export * from './wsClient';`,
    resolveDir: join(root, 'packages/client/src/services'),
  },
  bundle: true, platform: 'node', format: 'esm',
  define: { 'import.meta.env': '{}' },
  outfile: join(out, 'connection.mjs'),
});

function suite(name) {
  const cwd = join(out, name);
  mkdirSync(cwd);
  return new Promise((resolve, reject) => {
    const script = name === 'gold' ? 'online' : name;
    const child = spawn(process.execPath, [join(out, `${script}.mjs`), name], {
      cwd, stdio: 'inherit', env: { NODE_ENV: 'test' },
    });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${name} exited ${code}`)));
  });
}

const names = ['offline', 'online', 'reconnect', 'gold'];
const results = await Promise.allSettled(names.map(suite));
const summary = {};
for (const [index, name] of names.entries()) {
  const result = results[index];
  if (result.status === 'rejected') {
    summary[name] = { error: result.reason.message };
    process.exitCode = 1;
  } else {
    summary[name] = JSON.parse(readFileSync(join(out, name, 'stats.json')));
    const expected = { offline: 900, online: 900, gold: 12 };
    if (name in expected && summary[name].rounds !== expected[name]) process.exitCode = 1;
  }
}
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(summary, out);
