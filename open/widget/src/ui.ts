// Inline, accessible field feedback. One message element per field, placed after the field
// (or after a wrapper such as intl-tel-input's .iti, or after a one-row flex bar), linked with
// aria-describedby. Screen readers hear it through one empty live region per form.
//
// The message is a custom element (<fg-msg class="fg-msg">): no site rule for span/div/label
// reaches it (real-world survey 2026-12, problem 7: `.inputs span{height:0}` hid it). The font size
// has a floor: sportus.nl sets font-size:0 on the field's container (inline-block gap trick), and
// floats its fields: clear:both puts the message under the floated field, not beside it.

const CSS = `
.fg-msg{display:block!important;clear:both;height:auto;min-height:1.35em;flex-basis:100%;grid-column:1/-1;margin-block-start:var(--fg-gap,.25em);font-size:var(--fg-font-size,max(.875em,12px));line-height:1.35;color:var(--fg-error,#b42318);text-align:start}
.fg-msg[data-fg-level=hint]{color:var(--fg-hint,#475467)}
.fg-msg[data-fg-bg]{background:var(--fg-bg,#fff);padding:.1em .35em;border-radius:.2em}
.fg-msg button{all:unset;cursor:pointer;color:var(--fg-link,#175cd3);text-decoration:underline;font-weight:600}
.fg-msg button~button{margin-inline-start:.6em}
.fg-msg button:focus-visible{outline:2px solid var(--fg-link,#175cd3);outline-offset:2px}
.fg-msg:empty{display:none!important}
.fg-sr{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip-path:inset(50%)!important;white-space:nowrap}
.fg-msg:not(:empty)~.mailcheck-error{display:none!important}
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
const lives = new WeakMap<Node, HTMLElement>();
let watch: MutationObserver | null = null;

/**
 * Where the message goes: after the field, after an intl-tel-input wrapper, and out of any
 * row-direction flex container (a one-row newsletter bar, Wix's field box): there the message
 * would become a flex item squeezed beside the field (survey problem 2). At most 4 levels,
 * never above the form. Grid parents and wrapping flex rows with nothing beside the field need
 * no climb: the CSS gives the message a whole row (grid-column 1/-1, flex-basis 100%).
 */
function anchor(el: HTMLInputElement): HTMLElement {
  let a = (el.closest('.iti, .intl-tel-input') as HTMLElement) || el;
  for (let i = 0; i < 4 && a !== el.form; i++) {
    const p = a.parentElement;
    if (!p || p === document.body) break;
    const cs = getComputedStyle(p);
    if (!/flex/.test(cs.display) || /column/.test(cs.flexDirection)) break;
    // A wrapping row (Bootstrap's .input-group) only when something sits beside the field.
    const n = a.nextElementSibling;
    if (cs.flexWrap === 'wrap' && !(n && n.getBoundingClientRect().top < a.getBoundingClientRect().bottom)) break;
    a = p;
  }
  return a;
}

/** Brightness (0-255) of a computed colour, or -1 for a (mostly) transparent one. */
function bright(c: string): number {
  const v = (c.match(/[\d.]+/g) || []).map(Number);
  return v.length < 3 || v[3] < 0.5 ? -1 : (v[0] * 299 + v[1] * 587 + v[2] * 114) / 1000;
}

/**
 * Text colour vs. the first opaque background behind the message, by the W3C colour-brightness
 * rule (difference below 125: unreadable, https://www.w3.org/TR/AERT/#color-contrast): then the
 * message gets its own background (--fg-bg, white). Red on a dark or coloured newsletter bar
 * (survey problem 7).
 */
function unreadable(m: HTMLElement): boolean {
  const t = bright(getComputedStyle(m).color);
  for (let e = m.parentElement; e && t >= 0; e = e.parentElement) {
    const b = bright(getComputedStyle(e).backgroundColor);
    if (b >= 0) return Math.abs(b - t) < 125;
  }
  return false;
}

function msgFor(el: HTMLInputElement): HTMLElement {
  let m = msgs.get(el);
  if (m && m.isConnected) return m;
  injectCss();
  m = document.createElement('fg-msg');
  m.className = 'fg-msg';
  m.id = 'fg-msg-' + ++seq;
  anchor(el).insertAdjacentElement('afterend', m);
  msgs.set(el, m);
  return m;
}

/**
 * The form's live region (one per form; fields outside a form share one in <body>). Created
 * empty, before anything is announced: a region created already filled is often not read
 * (seen with several screen readers). Visually hidden.
 */
export function live(form: HTMLFormElement | null): HTMLElement {
  const host = form || document.body;
  let r = lives.get(host);
  if (!r || !r.isConnected) {
    injectCss();
    r = document.createElement('fg-msg');
    r.className = 'fg-sr';
    r.setAttribute('aria-live', 'polite');
    host.appendChild(r);
    lives.set(host, r);
  }
  return r;
}

function describe(el: HTMLElement, id: string, on: boolean): void {
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id);
  if (on) ids.push(id);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

/**
 * Put the field's ARIA link back when a form builder removes it (Contact Form 7 resets
 * aria-describedby / aria-invalid while its own validation runs; survey problem 4).
 */
function assert(el: HTMLInputElement): void {
  const m = msgs.get(el);
  if (!m || !m.textContent) return;
  if (!(el.getAttribute('aria-describedby') || '').split(/\s+/).includes(m.id)) describe(el, m.id, true);
  if (m.getAttribute('data-fg-level') === 'error' && el.getAttribute('aria-invalid') !== 'true') el.setAttribute('aria-invalid', 'true');
}

export interface Shown {
  text: string;
  /** "error" sets aria-invalid; "hint" (typo suggestion that does not block) does not. */
  level: 'error' | 'hint';
  /** Replace "{suggestion}" in text with a button; clicking it calls onAccept. */
  suggestion?: { label: string; onAccept: () => void };
  /** A second button after the text ("Use my address anyway", spec §5.1). */
  keep?: { label: string; onKeep: () => void };
}

const button = (label: string, fn: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = fn; // a property, not addEventListener: script delayers (WP Rocket) hold those back
  return b;
};

export function show(el: HTMLInputElement, s: Shown): void {
  const m = msgFor(el) as HTMLElement & { k?: string };
  const before = m.textContent;
  // The same message again (a re-render on blur): leave it as it is. Rebuilding it would destroy
  // a "Did you mean" button the visitor just tabbed to, and keyboard focus with it.
  const k = [s.level, s.text, s.suggestion && s.suggestion.label, s.keep && s.keep.label] + '';
  let said = '';
  if (!before || m.k !== k) {
    m.k = k;
    m.textContent = '';
    m.setAttribute('data-fg-level', s.level);
    const [pre, post] = s.text.split('{suggestion}');
    m.append(pre);
    if (s.suggestion && post !== undefined) m.append(button(s.suggestion.label, s.suggestion.onAccept), post);
    said = m.textContent || '';
    if (s.keep) m.append(button(s.keep.label, s.keep.onKeep));
    m.toggleAttribute('data-fg-bg', unreadable(m));
  }
  describe(el, m.id, true);
  el.classList.add('fg-field');
  if (s.level === 'error') el.setAttribute('aria-invalid', 'true');
  else el.removeAttribute('aria-invalid');
  if (!watch && typeof MutationObserver === 'function') watch = new MutationObserver((rs) => rs.forEach((r) => assert(r.target as HTMLInputElement)));
  if (watch) watch.observe(el, { attributes: true, attributeFilter: ['aria-describedby', 'aria-invalid'] });
  if (m.textContent !== before) {
    // Announce through the form's live region, on the next frame (the region exists already).
    const r = live(el.form);
    r.textContent = '';
    requestAnimationFrame(() => {
      if (m.textContent) r.textContent = said;
    });
  }
}

/** Whether the field shows a message right now. */
export function shown(el: HTMLInputElement): boolean {
  const m = msgs.get(el);
  return !!m && !!m.textContent && m.isConnected;
}

export function clear(el: HTMLInputElement): void {
  const m = msgs.get(el);
  if (m) {
    m.textContent = '';
    describe(el, m.id, false);
  }
  if (el.classList.contains('fg-field')) el.removeAttribute('aria-invalid');
}
