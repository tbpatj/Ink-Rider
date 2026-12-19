// For `pnpm dev` and `pnpm preview` only (never part of the build): stand in
// for the /games/ink-rider page's resource requests (src/net/resources.ts), so
// the game can list and load its maps when opened on its own.
//
//   GET /__resources/list?folder=maps/races   like the site's /api/resources/ink-rider?folder=
//   GET /__resources/file/maps/races/x.json   like the site's files/resources/ink-rider/...
//
// Files come from dev/resources/ (gitignored) when that folder exists, so maps
// can be tried before they are uploaded; otherwise from the site itself.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const LOCAL = join(dirname(fileURLToPath(import.meta.url)), 'resources');
const SITE = 'https://tj.luebke.app';
const GAME = 'ink-rider';

/** As the site serves them (server/internal/server/resources.go). */
const TYPES: Record<string, string> = {
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.bin': 'application/octet-stream',
};

/** One name, as the site allows: no dots first, no separators, no spaces. */
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;
const cleanPath = (p: string): string[] | null => {
  const parts = p.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  return parts.every((s) => SEGMENT.test(s)) ? parts : null;
};

function send(res: ServerResponse, status: number, type: string, body: string | Buffer): void {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-cache');
  res.end(body);
}
const json = (res: ServerResponse, status: number, data: unknown): void => send(res, status, 'application/json', JSON.stringify(data));

function listLocal(parts: string[]): unknown {
  const folder = parts.join('/'), dir = join(LOCAL, ...parts);
  const out = { game: GAME, folder, folders: [] as string[], files: [] as unknown[], truncated: false };
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (!SEGMENT.test(name)) continue;
    const st = statSync(join(dir, name));
    if (st.isDirectory()) out.folders.push(name);
    else if (st.isFile() && TYPES[extname(name).toLowerCase()]) {
      out.files.push({ name, path: folder ? `${folder}/${name}` : name, size: st.size, modified: Math.round(st.mtimeMs) });
    }
  }
  return out;
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url || '/', 'http://x');
  const local = existsSync(LOCAL);
  if (url.pathname === '/__resources/list') {
    const parts = cleanPath(url.searchParams.get('folder') || '');
    if (!parts) return json(res, 400, { error: 'folder is invalid' });
    if (local) return json(res, 200, listLocal(parts));
    const q = parts.length ? `?folder=${encodeURIComponent(parts.join('/'))}` : '';
    const r = await fetch(`${SITE}/api/resources/${GAME}${q}`).catch(() => null);
    if (!r) return json(res, 502, { error: 'no answer from the site' });
    return send(res, r.status, 'application/json', Buffer.from(await r.arrayBuffer()));
  }
  const parts = cleanPath(decodeURIComponent(url.pathname.slice('/__resources/file/'.length)));
  const type = parts && TYPES[extname(parts[parts.length - 1] || '').toLowerCase()];
  if (!parts || !parts.length || !type) return json(res, 404, { error: 'not found' });
  if (local) {
    const file = join(LOCAL, ...parts);
    if (!existsSync(file) || !statSync(file).isFile()) return json(res, 404, { error: 'not found' });
    return send(res, 200, type, readFileSync(file));
  }
  const r = await fetch(`${SITE}/files/resources/${GAME}/${parts.map(encodeURIComponent).join('/')}`).catch(() => null);
  if (!r) return json(res, 502, { error: 'no answer from the site' });
  send(res, r.status, r.ok ? type : 'text/plain', Buffer.from(await r.arrayBuffer()));
}

function middleware(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  if (!(req.url || '').startsWith('/__resources/')) { next(); return; }
  handle(req, res).catch((err: Error) => json(res, 500, { error: err.message }));
}

export function resources(): Plugin {
  return {
    name: 'ink-rider-resources',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
