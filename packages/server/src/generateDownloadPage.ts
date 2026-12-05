import fs from 'node:fs';
import path from 'node:path';
import { renderStaticApkDownloadHtml } from './services/downloadService.js';

function readMetaIfPresent(dir: string):
  | {
      version?: string;
      versionCode?: number;
      releaseNotes?: string[];
      fileName?: string;
      sha256?: string;
    }
  | undefined {
  const manifestPath = path.join(dir, 'latest.json');
  if (!fs.existsSync(manifestPath)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      version?: string;
      versionCode?: number;
      releaseNotes?: string[];
      fileName?: string;
      sha256?: string;
    };
  } catch {
    return undefined;
  }
}

function main() {
  const targets = process.argv.slice(2);
  if (targets.length === 0) {
    console.error('Usage: node dist/generateDownloadPage.js <outputPath> [outputPath2 ...]');
    process.exit(1);
  }
  for (const target of targets) {
    const abs = path.resolve(target);
    const dir = path.dirname(abs);
    fs.mkdirSync(dir, { recursive: true });
    const meta = readMetaIfPresent(dir);
    const html = renderStaticApkDownloadHtml(meta);
    fs.writeFileSync(abs, html, { encoding: 'utf8', mode: 0o644 });
    fs.chmodSync(abs, 0o644);
    console.log(
      `[generateDownloadPage] wrote ${abs} (${Buffer.byteLength(html)} bytes, v=${meta?.sha256?.slice(0, 12) ?? meta?.version ?? 'latest'})`
    );
  }
}

main();
