// Debug view (lazy chunk, loaded only with `?formguard-debug` in the page URL or data-debug /
// `debug: true`). Outlines every input with the type FormGuard gave it and a short reason, lists
// skipped forms and broken selector mappings, so a site owner can see what to map. Built with
// textContent only (no page text is parsed as HTML); nothing here is sent anywhere.
import type { Config, FieldType } from '../types';

export interface DebugInfo {
  explain(el: Element): [FieldType | null, string];
  formSkipReason(form: HTMLFormElement | null): string;
  cfg: Config;
  lang: string;
  /** The last refused check request ("403 origin_not_allowed"), '' if none. */
  refused?: () => string;
}

const ID = 'formguard-debug';
const CSS = `
[data-fg-debug]{outline:2px solid #12b76a!important;outline-offset:1px}
[data-fg-debug=off]{outline:2px dashed #98a2b3!important}
#${ID}{position:absolute;top:0;left:0;z-index:2147483647;font:12px/1.35 system-ui,sans-serif}
#${ID} .fg-b{position:absolute;padding:1px 5px;border-radius:3px;background:#12b76a;color:#fff;white-space:nowrap;pointer-events:none}
#${ID} .fg-b.off{background:#667085}
#${ID} .fg-p{position:fixed;right:8px;bottom:8px;width:340px;max-width:calc(100vw - 16px);max-height:45vh;overflow:auto;box-sizing:border-box;padding:8px 10px;background:#fff;color:#101828;border:1px solid #98a2b3;border-radius:6px;box-shadow:0 2px 10px rgba(0,0,0,.2)}
#${ID} .fg-p b{display:block;margin:6px 0 2px}
#${ID} .fg-p .fg-e{margin:4px 0;color:#b42318}
#${ID} .fg-p ul{margin:0;padding-left:16px}
#${ID} .fg-p button{float:right;border:0;background:none;font-size:16px;cursor:pointer}
`;

// Input types that are not form fields worth showing (buttons, toggles, …).
const SKIP = /^(hidden|submit|button|image|reset|checkbox|radio|file|range|color)$/;

let closed = false;
let resizeOn = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A short, readable name for a form or field: #id, [name], or the tag. */
export function label(e: Element): string {
  if (e.id) return '#' + e.id;
  const n = e.getAttribute('name');
  if (n) return e.tagName.toLowerCase() + '[name=' + n + ']';
  const a = e.getAttribute('action');
  return e.tagName.toLowerCase() + (a ? '[action=' + a + ']' : '');
}

function visible(e: HTMLElement): boolean {
  return e.getClientRects().length > 0 && !e.closest('[aria-hidden="true"],[hidden],[inert]');
}

function list(parent: HTMLElement, title: string, items: string[]): void {
  if (!items.length) return;
  parent.append(el('b', '', title));
  const ul = el('ul');
  for (const t of items) ul.append(el('li', '', t));
  parent.append(ul);
}

/**
 * Why the API answered no check. Visitors never see this: the widget fails open and
 * shows nothing; the debug view tells the developer why nothing happens.
 */
export function refusedText(r: string): string {
  if (/origin_not_allowed/.test(r)) {
    return 'API refused this page (' + r + '): the check API only answers pages on a public host name. ' +
      'On localhost, an IP address or .test/.local hosts every check is refused and the script stays silent. ' +
      'Test on a deployed or tunnelled URL.';
  }
  return 'API refused the last check (' + r + '): no messages and no token for it (fail open).' +
    (/^429/.test(r) ? ' Rate limited: slow down and try again.' : '');
}

/** Draw (or redraw) the debug view. Called after every scan. */
export function render(info: DebugInfo): void {
  const { cfg } = info;
  if (!document.getElementById(ID + '-css')) {
    const s = el('style');
    s.id = ID + '-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  let box = document.getElementById(ID);
  if (!box) {
    box = el('div');
    box.id = ID;
    document.body.appendChild(box);
  }
  if (!resizeOn) {
    resizeOn = true;
    addEventListener('resize', () => render(info));
  }
  const parts: Node[] = [];
  const fields: string[] = [];
  const outside: string[] = [];
  for (const input of Array.from(document.querySelectorAll('input'))) {
    if (SKIP.test((input.getAttribute('type') || 'text').toLowerCase()) || !visible(input)) {
      input.removeAttribute('data-fg-debug');
      continue;
    }
    const [type, why] = info.explain(input);
    input.setAttribute('data-fg-debug', type || 'off');
    const text = (type ? type + ' · ' : 'not checked · ') + why + (type && !input.form ? ' · outside a form' : '');
    const r = input.getBoundingClientRect();
    const b = el('span', 'fg-b' + (type ? '' : ' off'), text);
    b.style.left = r.left + scrollX + 'px';
    b.style.top = Math.max(0, r.top + scrollY - 17) + 'px';
    parts.push(b);
    if (type) (input.form ? fields : outside).push(label(input) + ': ' + type + ' (' + why + ')');
  }
  if (!closed) {
    const p = el('div', 'fg-p');
    const x = el('button', '', '×');
    x.type = 'button';
    x.title = 'Close';
    x.addEventListener('click', () => {
      closed = true;
      p.remove();
    });
    p.append(x, el('strong', '', 'FormGuard debug'));
    p.append(el('div', '', 'API: ' + (cfg.api || 'off') + (cfg.siteKey ? ' · site key set' : ' · no key (site = this domain)')));
    p.append(el('div', '', 'Language: ' + info.lang + ' · mode: ' + cfg.mode));
    const refused = info.refused ? info.refused() : '';
    if (refused) p.append(el('div', 'fg-e', refusedText(refused)));
    list(p, 'Checked fields', fields);
    list(p, 'Checked outside a form (API, no token)', outside);
    const skipped: string[] = [];
    for (const f of Array.from(document.forms)) {
      const why = info.formSkipReason(f);
      if (why) skipped.push(label(f) + ': ' + why);
    }
    list(p, 'Skipped forms', skipped);
    const bad: string[] = [];
    for (const map of [cfg.fields, cfg.forms]) {
      for (const sel in map) {
        try {
          if (!document.querySelector(sel)) bad.push(sel + ': matches nothing');
        } catch {
          bad.push(sel + ': invalid selector');
        }
      }
    }
    list(p, 'Mapping problems', bad);
    p.append(el('div', '', 'Map a field: data-fields="#id=email" on the script tag, or data-formguard="email" on the field.'));
    parts.push(p);
  }
  box.replaceChildren(...parts);
}
