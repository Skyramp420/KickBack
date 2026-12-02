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

// Move focus to the nearest .focusable in a direction inside `scope`.
export function moveFocus(dir, scope = document) {
  const cur = document.activeElement && document.activeElement.classList.contains('focusable') ? document.activeElement : null;
  const all = [...scope.querySelectorAll('.focusable')].filter((el) => el.offsetParent !== null && !el.disabled && !el.closest('[inert]'));
  if (!all.length) return null;
  if (!cur || !all.includes(cur)) { all[0].focus({ preventScroll: true }); return all[0]; }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const dx = x - cx, dy = y - cy;
    let main, cross;
    if (dir === 'right') { if (b.left < r.right - 4 && dx <= 4) continue; main = dx; cross = dy; }
    else if (dir === 'left') { if (b.right > r.left + 4 && dx >= -4) continue; main = -dx; cross = dy; }
    else if (dir === 'down') { if (b.top < r.bottom - 4 && dy <= 4) continue; main = dy; cross = dx; }
    else { if (b.bottom > r.top + 4 && dy >= -4) continue; main = -dy; cross = dx; }
    if (main <= 0) continue;
    const score = main + Math.abs(cross) * 2.2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) best.focus({ preventScroll: true });
  return best;
}
