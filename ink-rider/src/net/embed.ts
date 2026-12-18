// Talking to the page around us. On the site the game runs in a sandboxed
// iframe under /games/<game>, which keeps ?room= in its own URL for sharing
// and reloads.
import { GAME } from '../config';
import { room } from '../state';

/** Tell the parent page (or our own address bar) which room we are in. */
export function announceRoom(): void {
  if (!room.code) return;
  // The sandbox cannot touch the parent, so it asks politely.
  if (window.parent !== window) window.parent.postMessage({ type: 'luebke-room', game: GAME, code: room.code }, '*');
  // Opened on its own: put ?room= in our own address bar.
  else try {
    const u = new URL(location.href);
    if (u.searchParams.get('room') !== room.code) { u.searchParams.set('room', room.code); history.replaceState(null, '', u); }
  } catch {
    /* an opaque-origin page may not be allowed to; the copy button still has the link */
  }
}

export function initEmbed(): void {
  addEventListener('message', (e) => {
    if (e.source === window.parent && e.data?.type === 'luebke-ask-room') announceRoom();
  });
}
