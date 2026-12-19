// For `pnpm dev` and `pnpm preview` only (never part of the build): answer
// /maps/<file>.json, where the race maps sit next to the game on the site, by
// fetching them from the site's resources folder. The site doesn't let other
// origins fetch from there, so the browser can't do it itself from localhost.
// Each file is fetched once and kept in memory.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const SOURCE = 'https://tj.luebke.app/files/resources/ink-rider/maps/';

const cache = new Map<string, Promise<Buffer | null>>();

function get(file: string): Promise<Buffer | null> {
  let p = cache.get(file);
  if (!p) {
    p = fetch(SOURCE + file).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null), () => null);
    p.then((b) => { if (!b) cache.delete(file); });
    cache.set(file, p);
  }
  return p;
}

function handle(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const m = /^\/maps\/([a-z0-9-]+\.json)$/.exec((req.url || '').split('?')[0]);
  if (!m) { next(); return; }
  get(m[1]).then((body) => {
    if (!body) { res.statusCode = 404; res.end('not found'); return; }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(body);
  });
}

export function raceMaps(): Plugin {
  return {
    name: 'ink-rider-race-maps',
    configureServer(server) { server.middlewares.use(handle); },
    configurePreviewServer(server) { server.middlewares.use(handle); },
  };
}
