// Gamepad + keyboard → actions. One handler gets: up/down/left/right, ok, back, x, y, lb, rb, menu, view.
// Also spatial navigation between .focusable elements, so every screen works with a D-pad.

const PAD = { 0: 'ok', 1: 'back', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 8: 'view', 9: 'menu', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'ok', ' ': 'ok', Escape: 'back', Backspace: 'back',
  x: 'x', X: 'x', y: 'y', Y: 'y', q: 'lb', Q: 'lb', e: 'rb', E: 'rb', Tab: 'rb', m: 'menu', M: 'menu', h: 'view', H: 'view', PageUp: 'lt', PageDown: 'rt'
};
const REPEAT_FIRST = 380, REPEAT_NEXT = 110;

export function createInput(onAction, onAny, { gamepad = true } = {}) {
  const held = {};
  let raf = 0;

  function fire(action, e) {
    if (onAny) onAny();
    onAction(action, e);
  }

  window.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing = t && t.tagName === 'INPUT';
    if (typing && !['Escape', 'Enter', 'ArrowUp', 'ArrowDown'].includes(e.key)) { if (onAny) onAny(); return; }
    const a = KEYS[e.key];
    if (!a) { if (onAny) onAny(); return; }
    e.preventDefault();
    fire(a, e);
  });
  window.addEventListener('pointermove', () => onAny && onAny(), { passive: true });
  window.addEventListener('wheel', () => onAny && onAny(), { passive: true });

  function poll(now) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pressed = new Set();
    for (const p of pads) {
      if (!p) continue;
      for (const [i, name] of Object.entries(PAD)) if (p.buttons[i] && p.buttons[i].pressed) pressed.add(name);
      const [x, y] = [p.axes[0] || 0, p.axes[1] || 0];
      if (y < -0.55) pressed.add('up');
      if (y > 0.55) pressed.add('down');
      if (x < -0.55) pressed.add('left');
      if (x > 0.55) pressed.add('right');
    }
    for (const name of pressed) {
      const h = held[name];
      if (!h) { held[name] = { next: now + REPEAT_FIRST }; fire(name); }
      else if (['up', 'down', 'left', 'right'].includes(name) && now >= h.next) { h.next = now + REPEAT_NEXT; fire(name); }
    }
    for (const name of Object.keys(held)) if (!pressed.has(name)) delete held[name];
    raf = requestAnimationFrame(poll);
  }

  function start() { if (!raf) raf = requestAnimationFrame(poll); }
  function stop() { cancelAnimationFrame(raf); raf = 0; for (const k of Object.keys(held)) delete held[k]; }
  if (gamepad) {
    window.addEventListener('gamepadconnected', start);
    start();
  }
  return { start, stop };
}

// Move focus to the best .focusable in a direction inside `scope`, the way consoles do it:
// prefer elements that overlap us on the other axis (a full-width slider right below a button
// counts as "below" even though its center is far away), then the nearest edge, then centers.
export function moveFocus(dir, scope = document) {
  const cur = document.activeElement && document.activeElement.classList.contains('focusable') ? document.activeElement : null;
  const all = [...scope.querySelectorAll('.focusable')].filter((el) => el.offsetParent !== null && !el.disabled && !el.closest('[inert]') && !el.closest('[hidden]'));
  if (!all.length) return null;
  if (!cur || !all.includes(cur)) { all[0].focus({ preventScroll: true }); return all[0]; }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const vertical = dir === 'up' || dir === 'down';
  let best = null, bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    let edge;
    if (dir === 'down') { if (!(by > cy + 4 && b.top > r.top + 4)) continue; edge = b.top - r.bottom; }
    else if (dir === 'up') { if (!(by < cy - 4 && b.bottom < r.bottom - 4)) continue; edge = r.top - b.bottom; }
    else if (dir === 'right') { if (!(bx > cx + 4 && b.left > r.left + 4)) continue; edge = b.left - r.right; }
    else { if (!(bx < cx - 4 && b.right < r.right - 4)) continue; edge = r.left - b.right; }
    const gap = vertical
      ? Math.max(0, b.left - r.right, r.left - b.right)
      : Math.max(0, b.top - r.bottom, r.top - b.bottom);
    const centerOff = vertical ? Math.abs(bx - cx) : Math.abs(by - cy);
    const score = Math.max(0, edge) + gap * 3 + centerOff * 0.15;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) best.focus({ preventScroll: true });
  return best;
}
