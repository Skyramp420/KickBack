// Small on-screen keyboard for controller typing (used by the overlay's music search).
// Every key is a .focusable button, so the normal focus movement and the focus ring just work.
const ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

export function createKeyboard({ placeholder = '', onInput, onDone, onKey } = {}) {
  let value = '';
  const el = document.createElement('div');
  el.className = 'kb';
  el.innerHTML = `<div class="kb-field"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span class="kb-value"></span><span class="kb-caret"></span><em class="kb-count"></em></div><div class="kb-keys"></div>`;
  const keys = el.querySelector('.kb-keys');
  const field = el.querySelector('.kb-value');

  const paint = () => {
    field.textContent = value || placeholder;
    field.classList.toggle('ph', !value);
  };
  const set = (v) => { value = v; paint(); if (onInput) onInput(value); };
  const key = (label, act, cls = '') => {
    const b = document.createElement('button');
    b.className = `kb-key focusable ${cls}`.trim();
    b.textContent = label;
    b.addEventListener('click', () => {
      b.classList.remove('tap'); void b.offsetWidth; b.classList.add('tap');
      if (onKey) onKey();
      if (act === 'space') set(value + ' ');
      else if (act === 'back') set(value.slice(0, -1));
      else if (act === 'clear') set('');
      else if (act === 'done') { if (onDone) onDone(value); }
      else set(value + act);
    });
    return b;
  };
  ROWS.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'kb-row';
    for (const ch of r) row.appendChild(key(ch, ch));
    keys.appendChild(row);
  });
  const last = document.createElement('div');
  last.className = 'kb-row';
  last.append(key('Zmazať všetko', 'clear', 'wide'), key('Medzera', 'space', 'space'), key('⌫', 'back', 'wide'), key('Hotovo', 'done', 'wide primary'));
  keys.appendChild(last);
  paint();

  return {
    el,
    get value() { return value; },
    set,
    backspace: () => set(value.slice(0, -1)),
    space: () => set(value + ' '),
    setCount: (t) => { el.querySelector('.kb-count').textContent = t || ''; },
    focus: () => keys.querySelector('.kb-row:nth-child(2) .kb-key').focus({ preventScroll: true })
  };
}
