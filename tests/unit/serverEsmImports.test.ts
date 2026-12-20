import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
// Code that runs as native Node ESM inside Vercel Functions ("type": "module").
const SERVER_RUNTIME_DIRS = ['api', 'server', 'shared'];
const RELATIVE_IMPORT = /(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]*)['"]/g;

function listTsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listTsFiles(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [full] : [];
  });
}

describe('server runtime ESM imports', () => {
  it('uses explicit .js extensions on every relative import so Vercel Functions load under native Node ESM', () => {
    const offenders: string[] = [];
    for (const dir of SERVER_RUNTIME_DIRS) {
      for (const file of listTsFiles(path.join(ROOT, dir))) {
        const source = fs.readFileSync(file, 'utf8');
        for (const match of source.matchAll(RELATIVE_IMPORT)) {
          if (!/\.(js|json)$/.test(match[1])) {
            offenders.push(`${path.relative(ROOT, file)} → ${match[1]}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
