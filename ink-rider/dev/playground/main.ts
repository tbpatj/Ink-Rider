// The runner's test ground: `pnpm dev`, then open /?playground (any station:
// /?playground=walls). The real game in a private free-draw room, with every
// station of the course on it and a panel to jump between them, slow time
// down, watch the runner's state and turn its numbers. Dev only.
import { TUNE } from '../../src/character/tuning';
import { game, restart, setVehicle, spawn, togglePlay } from '../../src/game/ride';
import { DT } from '../../src/physics/constants';
import { pace } from '../../src/loop';
import { chooseFreeDraw, menu } from '../../src/mode/menu';
import { cam } from '../../src/render/camera';
import { room } from '../../src/state';
import { flags } from '../../src/track/flags';
import { addObj, type Obj } from '../../src/track/objects';
import { addSeg } from '../../src/track/track';
import { $ } from '../../src/dom';
import { params } from '../../src/config';
import { course, type Station } from './course';

const stations = course();
const CSS = `
#pg { position:fixed; right:10px; top:10px; width:236px; max-height:calc(100vh - 20px); overflow:auto; z-index:50; background:rgba(255,255,255,.95);
  border:1px solid #d8dbe2; border-radius:12px; padding:10px; font:12px/1.4 system-ui,sans-serif; box-shadow:0 4px 18px rgba(0,0,0,.08); }
#pg h3 { margin:0 0 6px; font-size:13px; } #pg .grid { display:grid; grid-template-columns:1fr 1fr; gap:4px; }
#pg button { font:12px system-ui; padding:4px 6px; border-radius:7px; min-height:0; height:auto; } #pg button.on { background:#111827; color:#fff; }
#pg p { margin:8px 0; color:#4b5563; } #pg pre { margin:6px 0; font:11px/1.45 ui-monospace,monospace; background:#f5f6f8; border-radius:8px; padding:6px; white-space:pre-wrap; }
#pg label { display:grid; grid-template-columns:88px 1fr 40px; gap:6px; align-items:center; } #pg input { width:100%; } #pg details { margin-top:6px; }
body.pg #status, body.pg #picker, body.pg #hud { display:none !important; }
`;

let here: Station = stations[0];

/** To a station's start, riding. */
export function goTo(id: string, dx = 0, dy = 0): void {
  here = stations.find((s) => s.id === id) ?? stations[0];
  flags.start = { x: here.x + dx, y: here.y + dy };
  game.saved = null;
  if (game.vehicle !== 'runner') setVehicle('runner');
  spawn('runner', false);
  cam.x = here.x + dx; cam.y = here.y + dy - 40;
  for (const b of document.querySelectorAll<HTMLElement>('#pg [data-st]')) b.classList.toggle('on', b.dataset.st === here.id);
  $('pgHint').textContent = here.hint;
}

function panel(): void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  document.body.classList.add('pg');
  const el = document.createElement('div');
  el.id = 'pg';
  el.innerHTML = `<h3>Runner playground</h3><div class="grid">${stations.map((s) => `<button data-st="${s.id}">${s.name}</button>`).join('')}</div>
    <p id="pgHint"></p>
    <div class="grid" style="grid-template-columns:repeat(4,1fr)">${[1, 0.5, 0.25, 0.1].map((k) => `<button data-sp="${k}" class="${k === 1 ? 'on' : ''}">${k}×</button>`).join('')}</div>
    <pre id="pgState"></pre>
    <details><summary>Numbers</summary><div id="pgTune"></div><button id="pgCopy">Copy changes</button></details>`;
  document.body.append(el);
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.dataset.st) goTo(t.dataset.st);
    if (t.dataset.sp) { pace.speed = Number(t.dataset.sp); for (const b of el.querySelectorAll<HTMLElement>('[data-sp]')) b.classList.toggle('on', b === t); }
  });
  const was = { ...TUNE }, box = $('pgTune');
  for (const k of Object.keys(TUNE) as (keyof typeof TUNE)[]) {
    const v = TUNE[k], row = document.createElement('label'), i = document.createElement('input'), out = document.createElement('span');
    i.type = 'range'; i.min = '0'; i.max = String(v * 3); i.step = String(v / 50); i.value = String(v);
    out.textContent = String(v);
    i.oninput = () => { TUNE[k] = Number(i.value); out.textContent = String(+Number(i.value).toFixed(3)); };
    row.append(k, i, out);
    box.append(row);
  }
  $('pgCopy').onclick = () => { void navigator.clipboard.writeText(JSON.stringify(Object.fromEntries(Object.entries(TUNE).filter(([k, v]) => was[k as keyof typeof TUNE] !== v)), null, 2)); };
  setInterval(() => {
    const s = game.ride?.run, b = game.ride;
    if (!s || !b) return;
    const flags = [s.skid && 'skid', s.slide && 'slide', s.roll && 'roll', s.crouch && !s.slide && 'crouch', s.sliding && 'wall slide', s.lofted && 'lofted', s.jumping && 'jumping'].filter(Boolean).join(', ');
    $('pgState').textContent = `${b.crashed ? 'crashed' : s.mode}${flags ? ': ' + flags : ''}\nspeed ${Math.round(Math.hypot(s.vx, s.vy))}  along ${Math.round(s.gs)}\nslope ${Math.round((Math.atan2(s.nx * s.ey - s.ny * s.ex, s.nx * s.ex + s.ny * s.ey) * 180) / Math.PI)}°\nlast ${s.ev || '-'} ${s.ev ? (b.t - s.evT).toFixed(1) + ' s ago' : ''}`;
  }, 80);
}

const CODES: Record<string, string> = { l: 'ArrowLeft', r: 'ArrowRight', d: 'ArrowDown', j: 'Space' };

/**
 * Plays keys as a person would: "r 1, rj 0.3, . 0.5" (l r d j, seconds of
 * game time), then pauses, so the onion skins show what it did.
 */
async function play(script: string, pause = true): Promise<void> {
  const held = new Set<string>();
  const set = (keys: string): void => {
    for (const k of Object.keys(CODES)) if (held.has(k) !== keys.includes(k)) {
      dispatchEvent(new KeyboardEvent(keys.includes(k) ? 'keydown' : 'keyup', { code: CODES[k], cancelable: true }));
      if (keys.includes(k)) held.add(k); else held.delete(k);
    }
  };
  for (const part of script.split(',')) {
    const [keys, t] = part.trim().split(/\s+/), b = game.ride, until = (b?.t ?? 0) + Number(t);
    set(keys);
    while (game.ride === b && b && b.t < until && !b.crashed && !b.lost) await new Promise((r) => requestAnimationFrame(r));
  }
  set('');
  if (pause && game.ride && !game.ride.paused && !game.ride.crashed) togglePlay();
}

/** goTo and play, and what it did, a line every 0.15 s: for checking from the console. */
async function log(id: string, dx: number, script: string, dy = 0): Promise<string> {
  goTo(id, dx, dy);
  const out: string[] = [], b = game.ride!;
  let last = 0, over = false;
  const tick = (): void => {
    if (over) return;
    const s = b.run;
    if (s && b.t - last >= 0.15) {
      last = b.t;
      out.push(`${b.t.toFixed(2)}${b.crashed ? 'X' : s.mode[0]}${s.onMover ? 'm' : ''} ${Math.round((b.pts[0].x + b.pts[1].x) / 2)},${Math.round((b.pts[0].y + b.pts[1].y) / 2 - here.y)} v${Math.round(s.vx)},${Math.round(s.vy)}${s.ev && b.t - s.evT < 0.16 ? ' ' + s.ev : ''}`);
    }
    requestAnimationFrame(tick);
  };
  tick();
  await play(script, false);
  over = true;
  return out.join(' | ') + (b.crashed ? ' CRASHED' : '');
}

export function startPlayground(): void {
  if (params.get('playground') === 'gallery') { void import('./gallery').then((m) => m.startGallery()); return; }
  $<HTMLInputElement>('name').value = 'Tester';
  $<HTMLInputElement>('public').checked = false;
  $('create').click();
  const wait = setInterval(() => {
    if (!room.code || !menu.screen.startsWith('main-menu')) return;
    clearInterval(wait);
    chooseFreeDraw();
    let n = 0;
    // As the map's, not ours: too many for one player's share.
    for (const st of stations) {
      for (const s of st.segs) addSeg({ id: `pg${n++}`, by: 'map', ...s });
      for (const o of st.objs) addObj({ id: `pgo${n++}`, by: 'map', ...o } as Obj, false);
    }
    panel();
    setVehicle('runner');
    goTo(params.get('playground') || 'run');
    // For tests from the console: pg.goTo('walls'), pg.game, pg.pace.
    (window as unknown as Record<string, unknown>).pg = { goTo, play, log, game, pace, cam, TUNE, restart, togglePlay, DT, stations };
  }, 50);
}
