// Motion toolkit: a morphing focus ring driven by real spring physics, jelly presses,
// and FLIP "morph from" / "morph into" for panels that grow out of the thing you picked.

const reduced = () => document.body.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- spring focus ring
// One ring glides between focused elements (position, size and corner radius each on a spring,
// slightly under-damped, so it overshoots a touch and settles: the "jelly" feel). It keeps
// tracking the target while it animates (tiles growing, rows scrolling, cards lifting).
export function focusRing({ pad = 5, targetOf } = {}) {
  const ring = document.createElement('div');
  ring.className = 'fring';
  ring.innerHTML = '<i></i>';
  document.body.appendChild(ring);

  const keys = ['x', 'y', 'w', 'h', 'r'];
  const cur = { x: 0, y: 0, w: 0, h: 0, r: 0 };
  const vel = { x: 0, y: 0, w: 0, h: 0, r: 0 };
  let goal = null, target = null, raf = 0, last = 0, followFrames = 0, visible = false;

  const pick = targetOf || ((el) => el.querySelector(':scope > .face, :scope > .tile > .face, :scope > .pl-cover') || el);

  function measure() {
    if (!target || !target.isConnected) return null;
    const r = target.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    // "50%" (round buttons) means half the size, not 50 px
    const raw = getComputedStyle(target).borderTopLeftRadius;
    const radius = raw.endsWith('%') ? Math.min(r.width, r.height) * parseFloat(raw) / 100 : Math.min(parseFloat(raw) || 0, Math.min(r.width, r.height) / 2);
    return { x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2, r: radius + pad };
  }

  function paint() {
    // squash & stretch from velocity: wider while moving sideways, taller while moving up/down
    const sx = 1 + Math.min(0.08, Math.abs(vel.x) / 9000) - Math.min(0.04, Math.abs(vel.y) / 14000);
    const sy = 1 + Math.min(0.08, Math.abs(vel.y) / 9000) - Math.min(0.04, Math.abs(vel.x) / 14000);
    ring.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
    ring.style.width = cur.w + 'px';
    ring.style.height = cur.h + 'px';
    ring.style.borderRadius = cur.r + 'px';
    ring.firstChild.style.transform = `scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  }

  function step(now) {
    raf = 0;
    // real elapsed time (so it moves at the same speed at 30 or 144 fps), integrated in small
    // sub-steps so the spring stays stable even after a slow frame
    let dt = Math.min(0.1, (now - (last || now)) / 1000) || 0.016;
    last = now;
    // Keep re-measuring while the target is still moving (tile growing, row scrolling,
    // panel morphing), counted in frames so it works at any frame rate.
    if (followFrames > 0) {
      followFrames--;
      const m = measure();
      if (m) {
        if (goal && keys.some((k) => Math.abs(m[k] - goal[k]) > 0.15)) followFrames = Math.max(followFrames, 12);
        goal = m;
      }
    }
    if (!goal) return;
    const k = 340, c = 25; // stiffness, damping (a bit under critical: ~4 % overshoot)
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      for (const key of keys) {
        vel[key] += ((goal[key] - cur[key]) * k - vel[key] * c) * h;
        cur[key] += vel[key] * h;
      }
      dt -= h;
    }
    let moving = false;
    for (const key of keys) if (Math.abs(goal[key] - cur[key]) > 0.25 || Math.abs(vel[key]) > 0.25) moving = true;
    paint();
    if (moving || followFrames > 0) raf = requestAnimationFrame(step);
    else last = 0;
  }

  function kick(frames = 30) {
    followFrames = Math.max(followFrames, frames);
    if (!raf) { last = 0; raf = requestAnimationFrame(step); }
  }

  function show(el, { snap = false } = {}) {
    target = pick(el);
    const m = measure();
    if (!m) return;
    if (!visible || snap || reduced()) {
      Object.assign(cur, m);
      for (const k of keys) vel[k] = 0;
      goal = m;
      paint();
    }
    visible = true;
    ring.classList.add('on');
    kick();
  }

  function hide() { visible = false; ring.classList.remove('on'); target = null; }

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el || !el.classList || !el.classList.contains('focusable')) { hide(); return; }
    show(el);
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || !a.classList || !a.classList.contains('focusable')) hide();
    }, 0);
  });
  document.addEventListener('scroll', () => kick(20), true);
  window.addEventListener('kb-relayout', () => kick(20)); // a morph finished: snap to the final spot
  // A tile that grows with a springy (overshooting) CSS transition settles in sub-pixel steps at the
  // end; re-measure whenever any transition/animation finishes so the ring hugs the final edges.
  const settle = () => { if (visible) kick(10); };
  document.addEventListener('transitionend', settle, true);
  document.addEventListener('animationend', settle, true);
  window.addEventListener('resize', () => kick(10));

  return { show, hide, kick, el: ring };
}

// ---------------------------------------------------------------- jelly press
export function jelly(el) {
  if (!el || reduced()) return;
  const t = el.querySelector(':scope > .face, :scope > .tile > .face') || el;
  t.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(.9, .88)', offset: 0.22 },
    { transform: 'scale(1.06, 1.07)', offset: 0.55 },
    { transform: 'scale(.985)', offset: 0.8 },
    { transform: 'scale(1)' }
  ], { duration: 520, easing: 'ease-out', composite: 'add' });
}

// ---------------------------------------------------------------- morph (FLIP)
function flip(fromRect, toRect) {
  return {
    dx: fromRect.left - toRect.left,
    dy: fromRect.top - toRect.top,
    sx: Math.max(0.02, fromRect.width / toRect.width),
    sy: Math.max(0.02, fromRect.height / toRect.height)
  };
}

// Grow `el` (already in its final place) out of `fromEl`/rect: position, size and corners morph.
export function morphFrom(el, from, { duration = 620, radius = '1.4rem' } = {}) {
  if (!el || !from || reduced()) return null;
  const fr = from.getBoundingClientRect ? from.getBoundingClientRect() : from;
  const tr = el.getBoundingClientRect();
  if (!fr.width || !tr.width) return null;
  const { dx, dy, sx, sy } = flip(fr, tr);
  const finalRadius = getComputedStyle(el).borderTopLeftRadius;
  el.style.transformOrigin = '0 0';
  const a = el.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: radius, opacity: 0.2 },
    { opacity: 1, offset: 0.3 },
    { transform: 'translate(0, 0) scale(1, 1)', borderRadius: finalRadius, opacity: 1 }
  ], { duration, easing: 'cubic-bezier(.28, 1.22, .42, 1)' });
  // content fades in once the shape has mostly grown, so it is not seen squashed
  for (const child of el.children) child.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: duration * 0.85, easing: 'ease-out' });
  a.onfinish = () => { el.style.transformOrigin = ''; window.dispatchEvent(new Event('kb-relayout')); };
  return a;
}

// Shrink `el` back into `toEl`, then resolve (caller hides it).
export function morphInto(el, to, { duration = 340, radius = '1.4rem' } = {}) {
  if (!el || !to || reduced()) return Promise.resolve();
  const tr = to.getBoundingClientRect ? to.getBoundingClientRect() : to;
  const fr = el.getBoundingClientRect();
  if (!tr.width || !fr.width) return Promise.resolve();
  const { dx, dy, sx, sy } = flip(tr, fr);
  el.style.transformOrigin = '0 0';
  for (const child of el.children) child.animate([{ opacity: 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }], { duration, fill: 'forwards' });
  const a = el.animate([
    { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: radius, opacity: 0 }
  ], { duration, easing: 'cubic-bezier(.5, 0, .75, .4)', fill: 'forwards' });
  return a.finished.then(() => {
    el.style.transformOrigin = '';
    a.cancel();
    for (const child of el.children) child.getAnimations().forEach((x) => x.cancel());
    window.dispatchEvent(new Event('kb-relayout'));
  }).catch(() => {});
}

// Stretchy pill indicator (tabs): grows over both old and new spot, then snaps to the new one.
export function stretchTo(ind, left, width, prev) {
  if (reduced() || !prev || prev.width === 0) {
    ind.style.transform = `translateX(${left}px)`;
    ind.style.width = width + 'px';
    return;
  }
  const l = Math.min(prev.left, left);
  const r = Math.max(prev.left + prev.width, left + width);
  ind.animate([
    { transform: `translateX(${prev.left}px)`, width: prev.width + 'px' },
    { transform: `translateX(${l}px)`, width: (r - l) + 'px', offset: 0.4 },
    { transform: `translateX(${left}px)`, width: width + 'px' }
  ], { duration: 520, easing: 'cubic-bezier(.3, 1.3, .5, 1)' });
  ind.style.transform = `translateX(${left}px)`;
  ind.style.width = width + 'px';
}
