// Headless tests: `pnpm test [name...]`. Loads the game's own TypeScript
// through Vite (no browser), with just enough of a page for the modules that
// read `location` when they load, and runs every dev/test/*.test.ts.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
globalThis.location ??= { href: 'http://localhost/files/games/ink-rider/', pathname: '/files/games/ink-rider/', search: '', origin: 'http://localhost' };

const vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
let failed = 0, passed = 0;
try {
  const want = process.argv.slice(2);
  for (const f of readdirSync(here).filter((n) => n.endsWith('.test.ts')).sort()) {
    const { tests } = await vite.ssrLoadModule(`/dev/test/${f}`);
    for (const [name, fn] of Object.entries(tests)) {
      if (want.length && !want.some((w) => name.includes(w) || f.includes(w))) continue;
      try { const note = await fn(); passed++; console.log(`  ok    ${name}${note ? `  (${note})` : ''}`); }
      catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e?.message ?? e}`); if (!String(e?.message).startsWith('expected')) console.log(e?.stack); }
    }
  }
} finally { await vite.close(); }
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
