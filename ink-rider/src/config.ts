/** Author of a built-in map's lines (maps/index.ts); nobody can erase them in versus, though anyone can retype them. */
export const MAP_OWNER = 'map';
/** The game's id: the folder it is served from, /files/games/<game>/. */
export const GAME = location.pathname.split('/')[3] || 'ink-rider';

/** location.origin would be "null" in the sandboxed iframe. */
export const ORIGIN = new URL(location.href).origin;

export const params = new URLSearchParams(location.search);

/** Most segments a track may hold. */
export const MAX_SEGS = 40000;

/** Where vehicles spawn (2 m, 1 m in the old version) and the flag stands. */
export const START = { x: 100, y: 50 } as const;
