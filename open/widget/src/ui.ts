// Inline, accessible field feedback. One message element per field, placed after the field
// (or after a wrapper such as intl-tel-input's .iti), linked with aria-describedby.

const CSS = `
.fg-msg{display:block;margin-block-start:var(--fg-gap,.25em);font-size:var(--fg-font-size,.875em);line-height:1.35;color:var(--fg-error,#b42318);text-align:start}
.fg-msg[data-fg-level=hint]{color:var(--fg-hint,#475467)}
.fg-msg button{all:unset;cursor:pointer;color:var(--fg-link,#175cd3);text-decoration:underline;font-weight:600}
.fg-msg button:focus-visible{outline:2px solid var(--fg-link,#175cd3);outline-offset:2px}
.fg-msg:empty{display:none}
@media (prefers-reduced-motion:no-preference){.fg-msg:not(:empty){animation:fg-in .15s ease-out}}
@keyframes fg-in{from{opacity:0}to{opacity:1}}
[aria-invalid=true].fg-field{border-color:var(--fg-error,#b42318)}
`;

let styled = false;
let seq = 0;

function injectCss(): void {
  if (styled || document.getElementById('formguard-css')) return;
  styled = true;
  const s = document.createElement('style');
  s.id = 'formguard-css';
  const nonce = document.querySelector('script[nonce]') as HTMLScriptElement | null;
  if (nonce && nonce.nonce) s.nonce = nonce.nonce;
  s.textContent = CSS;
  document.head.appendChild(s);
}

const msgs = new WeakMap<HTMLElement, HTMLElement>();

function anchor(el: HTMLElement): HTMLElement {
  const iti = el.closest('.iti, .intl-tel-input');
  return (iti as HTMLElement) || el;
}

function msgFor(el: HTMLElement): HTMLElement {
  let m = msgs.get(el);
  if (m && m.isConnected) return m;
  injectCss();
  m = document.createElement('span');
  m.className = 'fg-msg';
  m.id = 'fg-msg-' + ++seq;
  m.setAttribute('aria-live', 'polite');
  anchor(el).insertAdjacentElement('afterend', m);
  msgs.set(el, m);
  return m;
}

function describe(el: HTMLElement, id: string, on: boolean): void {
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id);
  if (on) ids.push(id);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

export interface Shown {
  text: string;
  /** "error" sets aria-invalid; "hint" (typo suggestion that does not block) does not. */
  level: 'error' | 'hint';
  /** Replace "{suggestion}" in text with a button; clicking it calls onAccept. */
  suggestion?: { label: string; onAccept: () => void };
}

export function show(el: HTMLInputElement, s: Shown): void {
  const m = msgFor(el);
  m.textContent = '';
  m.setAttribute('data-fg-level', s.level);
  const [before, after] = s.text.split('{suggestion}');
  m.append(before);
  if (s.suggestion && after !== undefined) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s.suggestion.label;
    b.addEventListener('click', s.suggestion.onAccept);
    m.append(b, after);
  }
  describe(el, m.id, true);
  el.classList.add('fg-field');
  if (s.level === 'error') el.setAttribute('aria-invalid', 'true');
  else el.removeAttribute('aria-invalid');
}

export function clear(el: HTMLInputElement): void {
  const m = msgs.get(el);
  if (m) {
    m.textContent = '';
    describe(el, m.id, false);
  }
  if (el.classList.contains('fg-field')) el.removeAttribute('aria-invalid');
}
