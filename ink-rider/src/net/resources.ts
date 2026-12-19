// Game resources: read and list data files in files/resources/ink-rider/ (the
// maps, for one) through the /games/ink-rider page that frames the game. The
// game runs in an opaque-origin sandbox, so the page does the requests for it.
// A TypeScript copy of games/_lib/resources.js (same messages):
//
//   game → page  { type: 'luebke-resource', id, path }        read one file
//   page → game  { type: 'luebke-resource-result', ok, status, contentType, body, error? }
//   game → page  { type: 'luebke-resource-list', id, folder }  list one folder
//   page → game  { type: 'luebke-resource-list-result', ok, folder, folders, files, truncated, error? }
//
// Each request carries its own MessageChannel port and the page answers on it,
// so an answer can only reach the request that asked.
//
// Paths and folders are relative to the game's resources folder ('maps/races'
// lists files/resources/ink-rider/maps/races). Names are letters, digits, '.',
// '_' and '-'; only data files (json, png, ...) load or list.
//
// Outside a host page (`pnpm dev`, `pnpm preview`) the same requests go to
// /__resources/ on our own server, which dev/resources.ts answers. The build
// has no such server, so a game opened on its own gets a clear error.

export interface ResourceFile {
  name: string;
  /** Relative to the game's resources folder, ready for loadResource. */
  path: string;
  size: number;
  /** ms since the epoch. */
  modified: number;
}

export interface ResourceList {
  folder: string;
  folders: string[];
  files: ResourceFile[];
  /** The folder held more than one listing returns (1000). */
  truncated: boolean;
}

/** The dev server's stand-in for the host page (dev/resources.ts). */
const DEV_BASE = '/__resources';

const framed = (): boolean => window.parent !== window;

interface HostReply {
  ok?: boolean;
  status?: number;
  error?: string;
  [field: string]: unknown;
}

/** Send one request to the /games page; resolve with its answer (ok checked). */
function ask(message: Record<string, unknown>, timeout: number): Promise<HostReply> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => { port1.close(); reject(new Error('no answer from the host page')); }, timeout);
    port1.onmessage = (e: MessageEvent<HostReply | null>) => {
      clearTimeout(timer);
      port1.close();
      const msg = e.data;
      if (!msg || !msg.ok) reject(new Error(msg?.error || `HTTP ${msg?.status}`));
      else resolve(msg);
    };
    // The page checks the message came from its own game frame; '*' because
    // its origin differs from ours (we are sandboxed) and is not secret.
    window.parent.postMessage({ ...message, id: 0 }, '*', [port2]);
  });
}

/** Read files/resources/ink-rider/<path>, as bytes. Rejects with a short reason. */
export async function loadResource(path: string, timeout = 30_000): Promise<{ body: ArrayBuffer; contentType: string }> {
  if (!framed()) {
    const res = await fetch(`${DEV_BASE}/file/${path.replace(/^\/+/, '')}`);
    if (!res.ok) throw new Error(res.status === 404 ? 'not found' : `HTTP ${res.status}`);
    return { body: await res.arrayBuffer(), contentType: res.headers.get('Content-Type') || '' };
  }
  const msg = await ask({ type: 'luebke-resource', path }, timeout);
  if (!(msg.body instanceof ArrayBuffer)) throw new Error('empty answer');
  return { body: msg.body, contentType: typeof msg.contentType === 'string' ? msg.contentType : '' };
}

/** List one folder of files/resources/ink-rider/ ('' for the top). */
export async function listResources(folder = '', timeout = 15_000): Promise<ResourceList> {
  let msg: HostReply;
  if (!framed()) {
    const res = await fetch(`${DEV_BASE}/list?folder=${encodeURIComponent(folder)}`);
    // Opened on its own, outside pnpm dev: nobody to ask.
    if (res.status === 404) throw new Error('no host page: open the game at /games/ink-rider');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    msg = (await res.json()) as HostReply;
  } else {
    msg = await ask({ type: 'luebke-resource-list', folder }, timeout);
  }
  const files = Array.isArray(msg.files) ? msg.files.filter((f): f is ResourceFile =>
    !!f && typeof f === 'object' && typeof (f as ResourceFile).name === 'string' && typeof (f as ResourceFile).path === 'string') : [];
  return {
    folder: typeof msg.folder === 'string' ? msg.folder : folder,
    folders: Array.isArray(msg.folders) ? msg.folders.filter((f): f is string => typeof f === 'string') : [],
    files,
    truncated: msg.truncated === true,
  };
}

export const resourceText = async (path: string): Promise<string> => new TextDecoder().decode((await loadResource(path)).body);
