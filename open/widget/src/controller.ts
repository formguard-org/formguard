// Orchestration: listens for blur/input/submit, sends the detected fields to the API, renders
// the API's verdicts as messages and keeps the verdict token in sync with the field values.
// The one local check is value syntax (open/spec/README.md §2.1, syntax.ts): a malformed value
// is `invalid`/`syntax` with or without the API, and the allow-list cannot override it. Every
// other reason comes from the API (§7); when it gives no answer the other checks fail open.
import { postCheck, apiRefused, pageUrl, signals, MAX_FIELDS, VERSION, type ApiField, type ApiResult, type ApiResponse } from './api';
import { classify, cut, explain, formCountry, formSkipReason, isVisible, pageHints, phoneCountry, setLabels, setMappings, shapedLike, wantsLabels } from './detect';
import { messageKey, needsChunk, pickLang, resolveMessages } from './i18n';
import type { ChunkLoader, ChunkName, Chunks, LangMod } from './loader';
import { canonicalEmail, pyTrim, sendableValue, sha256Hex, valueHash } from './spec';
import type { BlockDetail, Config, FieldType, Messages, ResultDetail, Verdict } from './types';
import { clear, live, show, shown } from './ui';
import { makeVerdict, blockingReasons, primaryReason } from './verdict';

export const TOKEN_NAME = 'formguard_token';
const DEBOUNCE_MS = 300;
/** Longest wait for the lazy `hints` chunk before a request goes without the site hints. */
const HINTS_WAIT_MS = 300;
/** The debug view's container; DOM changes inside it do not trigger a re-scan. */
export const DEBUG_ID = 'formguard-debug';

/**
 * API requests are grouped per form; fields outside any <form> share the document's group
 * (they reach the API too, but have no token input and no submit to block).
 */
type Group = HTMLFormElement | Document;

interface FieldState {
  type: FieldType;
  /** The trimmed value (and phone country) the state below refers to. */
  value: string;
  ctx: string;
  /** Spec binding hash: email_hash for email, value_hash otherwise (null: not hashable). */
  bind: string | null;
  api: ApiField | null;
  pending: Promise<void> | null;
  /** The API's verdict for this value, or null (not answered yet, not sendable, API down). */
  verdict: Verdict | null;
  /**
   * The site's allow-list could not be asked for this value (error, non-200, timeout): the
   * field shows nothing and does not block in the browser (the site's server still decides).
   * Not cached: cleared on the next submit attempt, which asks again.
   */
  allowUnknown?: boolean;
  /** Email: the visitor chose "use my address anyway" for this value (spec §5.1). */
  confirmed?: boolean;
  /** Spec §2.1: the value's syntax failure (`syntax`, `unsupported_scheme`), null when it passes. */
  local?: string | null;
  /** The API gave no answer for this value (down, timeout, 429): the §2.1 fallback applies. */
  down?: boolean;
}

/** Longest value sent per type, in code points (longer ones fail §2.1 and are not sent). */
const MAX_LEN: Record<FieldType, number> = { email: 254, phone: 64, url: 2048 };
/** API limit for a field name (the check API: 1–128 characters, no control characters). */
const MAX_NAME = 128;

/** The country hints a phone verdict depends on (part of cache keys and the token signature). */
function ctxKey(f: ApiField | null | undefined): string {
  return f ? (f.country || '') + '|' + (f.form_country || '') + (f.confirmed ? '|c' : '') : '';
}

/**
 * The field name as the API accepts it: control characters removed, at most 128 characters
 * (code points, as the API counts them). One odd name must not make the whole request a 400.
 */
export function apiName(raw: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = cut(raw.replace(/[\x00-\x1f\x7f]/g, ''), MAX_NAME);
  return clean || fallback;
}

interface FormState {
  sig: string;
  token: string;
  exp: number;
  /** Signature for which the API failed (fail open: do not wait for it again). */
  failedSig: string;
  inflight: Promise<void> | null;
  inflightSig: string;
  timer: ReturnType<typeof setTimeout> | undefined;
  holding: boolean;
}

export class Controller {
  cfg: Config;
  private msgs: Messages;
  private fields = new WeakMap<HTMLInputElement, FieldState>();
  private forms = new WeakMap<Group, FormState>();
  /** Debug view refresh (loaded with ?formguard-debug / data-debug). */
  private dbg: (() => void) | null = null;
  /** API results by binding hash: a value seen before shows its result immediately. */
  private cache = new Map<string, ApiResult>();
  private chunks = new Map<ChunkName, Promise<unknown>>();
  private releasing = new WeakSet<HTMLFormElement>();
  /** Answers of `allow.url` per binding hash. */
  private asked = new Map<string, boolean>();
  private asking = new Map<string, Promise<boolean | null>>();
  /** Tokens already reported (config `report`). */
  private reported = new Set<string>();
  private observer: MutationObserver | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners: [EventTarget, string, EventListener][] = [];
  /** Submit/click events already handled: the same event reaches several of our listeners. */
  private seen = new WeakSet<Event>();
  private guarded = new WeakSet<HTMLFormElement>();
  private labelsAsked = false;
  /** The `syntax` chunk once loaded (render needs its fallback synchronously). */
  private syn: Chunks['syntax'] | null = null;
  /**
   * While a pointer is down, message changes are queued: a message appearing under a field the
   * visitor just left would push the submit button away between mousedown and click.
   */
  private pointerDown = false;
  private queued = new Map<HTMLInputElement, () => void>();

  constructor(cfg: Config, private loader: ChunkLoader) {
    this.cfg = cfg;
    setMappings(cfg.fields, cfg.forms);
    const lang = pickLang(cfg.lang);
    this.msgs = resolveMessages(lang, cfg.messages);
    // Non-English texts are a small chunk, loaded at once (English until it arrives or if it
    // fails). Skipped when the page already passes every text (the WordPress plugin does).
    if (needsChunk(lang, cfg.messages)) {
      this.chunk(('lang-' + lang) as ChunkName)
        .then((m) => {
          this.msgs = resolveMessages(lang, cfg.messages, (m as LangMod).messages);
          // A message shown before the chunk arrived is repainted in the page's language.
          for (const el of Array.from(document.querySelectorAll('input'))) {
            const st = this.fields.get(el);
            if (st && st.verdict) this.paint(el, st.type, st.verdict);
          }
        })
        .catch(() => undefined);
    }
  }

  private get apiOn(): boolean {
    return !!this.cfg.api; // no key needed: the API identifies the site by Origin
  }

  // ---------------------------------------------------------------- lifecycle

  private on(t: EventTarget, type: string, fn: (e: Event) => void): void {
    // isRocket: WP Rocket's "delay JavaScript" replaces addEventListener and holds back click
    // and other user-event listeners added before its delayed scripts ran, unless the options
    // carry isRocket (its own flag; browsers ignore unknown options). Seen on biomed.fi in the
    // real-world survey (problem 3): the submit click never reached the widget.
    t.addEventListener(type, fn as EventListener, { capture: true, isRocket: true } as AddEventListenerOptions);
    this.listeners.push([t, type, fn as EventListener]);
  }

  /**
   * Submit and click, capture phase. On window first (before form-builder handlers on the form
   * or button), and as a backup on document and on each checked form (scan): page code that
   * swallows or wraps window listeners (script delayers, some builders) cannot cut the widget
   * out (real-world survey 2026-12, problem 3). Each event is handled once.
   */
  private guard(t: EventTarget): void {
    this.on(t, 'submit', (e) => this.onAttempt(e, (e as SubmitEvent).target as HTMLFormElement, (e as SubmitEvent).submitter));
    this.on(t, 'click', (e) => this.onClick(e as MouseEvent));
  }

  start(): void {
    const on = this.on.bind(this);
    this.guard(window);
    this.guard(document);
    on(document, 'focusout', (e) => this.onLeave(e.target));
    on(document, 'change', (e) => this.onLeave(e.target));
    on(document, 'input', (e) => this.onInput(e.target));
    on(document, 'reset', (e) => {
      // Form plugins reset the form after an AJAX submit: drop messages and the old token.
      const form = e.target;
      if (form instanceof HTMLFormElement) {
        setTimeout(() => {
          for (const el of Array.from(form.elements)) if (el instanceof HTMLInputElement) clear(el);
          this.syncToken(form);
        }, 0);
      }
    });
    on(document, 'pointerdown', () => {
      this.pointerDown = true;
    });
    const up = () => setTimeout(() => {
      // After the click (if any) has been dispatched.
      this.pointerDown = false;
      const q = [...this.queued.values()];
      this.queued.clear();
      q.forEach((f) => f());
    }, 0);
    on(document, 'pointerup', up);
    on(document, 'pointercancel', up);
    if (typeof MutationObserver === 'function' && document.documentElement) {
      this.observer = new MutationObserver((recs) => {
        if (!recs.every((r) => (r.target as Element).closest?.('#' + DEBUG_ID))) this.scheduleScan();
      });
      this.observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    this.scan();
    if (this.cfg.debug || /[?&]formguard-debug(?:[=&]|$)/.test(location.search)) {
      this.chunk('debug')
        .then((m) => {
          this.dbg = () => m.render({ explain, formSkipReason, cfg: this.cfg, lang: pickLang(this.cfg.lang), refused: apiRefused });
          this.dbg();
        })
        .catch(() => undefined);
    }
  }

  stop(): void {
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn, true);
    this.listeners = [];
    if (this.observer) this.observer.disconnect();
    clearTimeout(this.scanTimer);
  }

  private scheduleScan(): void {
    clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(() => this.scan(), 50);
  }

  /** Find checkable fields, add the token input to their forms and preload the chunks they need. */
  scan(root: ParentNode = document): void {
    for (const el of Array.from(root.querySelectorAll('input'))) {
      const f = el.form;
      const type = this.apiOn && classify(el);
      if (type) {
        // A phone field's request carries the site's phone hints: fetch their chunk early. Every
        // field's value gets the §2.1 check from the `syntax` chunk.
        if (type === 'phone') this.chunk('hints').catch(() => undefined);
        this.chunk('syntax').then((m) => (this.syn = m), () => undefined);
        if (f) {
          this.tokenInput(f);
          if (!this.guarded.has(f)) {
            this.guarded.add(f);
            this.guard(f);
          }
        }
        live(f); // the empty live region exists before anything is announced
      } else if (!this.labelsAsked && wantsLabels(el)) {
        // A label in another language or script: load the label table, then look again.
        this.labelsAsked = true;
        this.chunk('labels')
          .then((m) => {
            setLabels(m.match);
            this.scan();
          })
          .catch(() => (this.labelsAsked = false));
      }
    }
    if (this.dbg) this.dbg();
  }

  private chunk<K extends ChunkName>(name: K): Promise<Chunks[K]> {
    let p = this.chunks.get(name) as Promise<Chunks[K]> | undefined;
    if (!p) {
      p = this.loader(name, this.cfg.chunkBase);
      // Allow a retry later if loading failed (offline, blocked by an extension).
      p.catch(() => this.chunks.delete(name));
      this.chunks.set(name, p);
    }
    return p;
  }

  // ---------------------------------------------------------------- field checks

  private fieldOf(t: EventTarget | null): { el: HTMLInputElement; type: FieldType } | null {
    if (!(t instanceof HTMLInputElement)) return null;
    const type = classify(t);
    return type ? { el: t, type } : null;
  }

  private onLeave(t: EventTarget | null): void {
    const f = this.fieldOf(t);
    if (!f || !isVisible(f.el)) return;
    // Leaving a field whose value was already checked (tabbing on to its "Did you mean" button)
    // asks the API again only when the form has no current token (no duplicate request).
    const was = this.fields.get(f.el);
    const g = f.el.form || document;
    this.checkField(f.el, f.type).then(() => {
      if (this.apiOn && (this.fields.get(f.el) !== was || !this.tokenCurrent(g))) this.scheduleApi(g);
    });
  }

  private onInput(t: EventTarget | null): void {
    const f = this.fieldOf(t);
    if (!f) return;
    const st = this.fields.get(f.el);
    if (st && st.value !== pyTrim(f.el.value)) {
      // The shown verdict and any token no longer describe this value.
      clear(f.el);
      if (f.el.form) this.syncToken(f.el.form);
    }
  }

  /** Prepare (or reuse) a field's API payload and render its verdict, if the API gave one. */
  checkField(el: HTMLInputElement, type: FieldType): Promise<void> {
    const value = pyTrim(el.value);
    // Phone verdicts also depend on the default country (intl-tel-input dropdowns change it)
    // and on the form's country field.
    const ctx = type === 'phone' ? (phoneCountry(el) || this.cfg.rules.phone.defaultCountry) + '\n' + formCountry(el) : '';
    let st = this.fields.get(el);
    if (st && st.value === value && st.type === type && st.ctx === ctx) {
      if (st.pending) return st.pending;
      this.render(el, st);
      return Promise.resolve();
    }
    st = { type, value, ctx, bind: null, api: null, pending: null, verdict: null };
    this.fields.set(el, st);
    if (!value) {
      clear(el);
      return Promise.resolve();
    }
    const s = st;
    s.pending = this.prepare(el, s)
      .catch(() => undefined)
      .then(() => {
        s.pending = null;
        if (this.fields.get(el) === s) this.render(el, s);
      });
    return s.pending;
  }

  /**
   * The value's syntax (spec §2.1), then its API payload and binding hash (spec §2/§3). The
   * syntax check runs before anything below can return early: a value that is too long, not
   * sendable or not hashable still gets its local verdict.
   */
  private async prepare(el: HTMLInputElement, st: FieldState): Promise<void> {
    const name = apiName(el.name || el.id || '', st.type); // unnamed fields (SPAs) are still sent
    const { type, value } = st;
    const why = explain(el)[1];
    const labelOnly = /^label/.test(why);
    // type=email/tel/url, autocomplete, data-formguard and mappings: always checked. A field
    // recognised only by its label may hold free text; it is checked only when meant as the type.
    // The rules are the lazy `syntax` chunk (preloaded by scan); if it cannot load, no check.
    const syn = (this.syn = await this.chunk('syntax').catch(() => this.syn));
    st.local = syn && syn.check(type, value, labelOnly);
    if (Array.from(value).length > MAX_LEN[type]) return;
    // A label-only text field ("Phone model", "Web designer") is sent only when its value is
    // shaped like the type. A type=tel / autocomplete=tel field skips only the quantity / age
    // shape (digits only, fewer than 6: a stepper's "1", an age "61"; real-world survey problem
    // 1): anything else, junk such as "asdf" or "n/a" too, is sent and gets the API's answer.
    // data-formguard / a mapping always sends. A value failing §2.1 is still sent when it can be
    // (the API records every check); its local verdict decides.
    if (type === 'phone' && /^(type|autocomplete)=/.test(why) ? /^\p{Nd}{1,5}$/u.test(value) : labelOnly && !shapedLike(type, value)) return;
    if (type === 'email') {
      // Only the domain and the hash leave the browser; an address that is not hashable
      // (no @, no domain, IDNA failure) is not sent. When it passes §2.1 (an IDN domain that
      // the browser's IDNA subset cannot convert, idna.ts) it gets no verdict: never blocked.
      const c = canonicalEmail(value);
      if (!c) return;
      st.bind = await sha256Hex(c.canonical);
      st.api = { name, type, domain: c.domain, hash: st.bind, ...(st.confirmed ? { confirmed: true } : {}) };
    } else {
      // Never send an email address in a phone or URL field (spec §1): a value with an `@`
      // is not sent. It fails §2.1 (an address, userinfo `user@host`, `mailto:`) except an `@`
      // in a URL's path or query (`youtube.com/@name`), which passes and gets no verdict.
      if (!sendableValue(value)) return;
      st.bind = await valueHash(value);
      // The country hint must be two letters (API limit); anything else is left out.
      const [c, fc] = st.ctx.split('\n');
      const country = type === 'phone' && /^[A-Za-z]{2}$/.test(c) ? c : '';
      const allowed = type === 'phone' ? this.cfg.rules.phone.allowedCountries : [];
      st.api = { name, type, value, ...(country ? { country } : {}), ...(fc ? { form_country: fc } : {}), ...(allowed.length ? { allowed_countries: allowed } : {}) };
    }
  }

  /** On the site's allow-list (`allow`): the value's binding hash, or its email domain or a parent. */
  private allowed(st: FieldState): boolean {
    const { domains, hashes } = this.cfg.allow;
    if (st.bind && hashes.includes(st.bind)) return true;
    let d = st.type === 'email' && st.api && st.api.domain ? st.api.domain : '';
    while (d) {
      if (domains.includes(d)) return true;
      const i = d.indexOf('.');
      d = i < 0 ? '' : d.slice(i + 1);
    }
    return false;
  }

  /**
   * Ask `allow.url` whether a binding hash is allowed. Resolves true/false for a clear answer
   * (cached per hash), or null when there is none: network error, non-200 (rate limit, a
   * security plugin guarding the REST API), malformed body or timeout. Null is not cached.
   */
  private askAllowed(hash: string): Promise<boolean | null> {
    let p = this.asking.get(hash);
    if (!p) {
      // The request itself is in a small lazy chunk (only sites with an allow-list URL need it).
      p = this.chunk('site').then((m) => m.fetchAllowed(this.cfg.allow.url, hash, this.cfg.timeout), () => null).then((ans) => {
        this.asking.delete(hash);
        if (ans !== null) this.asked.set(hash, ans);
        return ans;
      });
      this.asking.set(hash, p);
    }
    return p;
  }

  private apiResultFor(st: FieldState): ApiResult | null {
    return st.bind ? this.cache.get(st.type + ':' + st.bind + ':' + ctxKey(st.api)) || null : null;
  }

  private render(el: HTMLInputElement, st: FieldState): void {
    const api = this.apiResultFor(st);
    let v = api ? makeVerdict(st.type, api, this.cfg) : null;
    // Spec §2.1: a syntax failure decides, whatever the API said; without an API answer (down,
    // timeout, 429) the fallback adds the phone digit bounds. The site's allow-list is neither
    // asked nor applied: a malformed value is not acceptable on any list.
    const syn = this.syn;
    const local = st.local || (!api && st.down && syn ? syn.fallbackError(st.type, st.value) : null);
    if (local) v = syn!.localVerdict(local, v, this.cfg.mode === 'active');
    const listed = !local && !!v && this.allowed(st);
    if (!local && v && v.blocking && !listed && st.bind && this.cfg.allow.url && !this.asked.has(st.bind) && !st.allowUnknown) {
      // About to block: ask the site's allow-list first, so no message flickers. The field stays
      // pending (a submit waits for it, at most `timeout`). No clear answer (error, non-200,
      // timeout) = unknown: fail open in the browser (no message, no block); the site's server
      // still applies its allow-list and rules to the submission.
      const s = st;
      s.pending = this.askAllowed(st.bind).then((ans) => {
        if (ans === null) s.allowUnknown = true;
        s.pending = null;
        if (this.fields.get(el) === s) this.render(el, s);
      });
      return;
    }
    if (!local && v && (listed || (st.bind && this.asked.get(st.bind)))) {
      v.allowed = true;
      v.blocking = false;
    } else if (!local && v && v.blocking && st.allowUnknown && st.bind && !this.asked.has(st.bind)) {
      v = null;
    }
    const prev = st.verdict;
    st.verdict = v;
    if (!v) return clear(el);
    this.paint(el, st.type, v);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(v)) {
      const detail: ResultDetail = { field: el, form: el.form, type: st.type, verdict: v };
      el.dispatchEvent(new CustomEvent('formguard:result', { bubbles: true, detail }));
      this.safe(() => this.cfg.on.result && this.cfg.on.result(detail));
    }
  }

  private paint(el: HTMLInputElement, type: FieldType, v: Verdict, now = false): void {
    if (this.cfg.mode === 'monitor' || v.allowed) return clear(el); // monitor mode never changes the page
    if (this.pointerDown && !now) {
      this.queued.set(el, () => this.paint(el, type, v));
      return;
    }
    this.queued.delete(el);
    const blocking = blockingReasons(v, type, this.cfg);
    const suggest = v.suggestion && v.reasons.includes('typo_suspected') ? v.suggestion : null;
    const local = pyTrim(el.value).slice(0, pyTrim(el.value).lastIndexOf('@'));
    const sugg = suggest
      ? { label: local + '@' + suggest, onAccept: () => this.acceptSuggestion(el, local + '@' + suggest) }
      : undefined;
    if (v.blocking && blocking.length) {
      // A suggested fix is shown whenever there is one (gmial.com: typo + disposable + no MX),
      // also when the site does not block on typos alone.
      const r = primaryReason(sugg ? [...blocking, 'typo_suspected'] : blocking, !!sugg);
      // "Use my address anyway" (spec §5.1): only while the typo is all that blocks (`risky`).
      const keep = r === 'typo_suspected' && sugg && v.status === 'risky' && blocking.length === 1
        ? { label: this.msgs.email_keep, onKeep: () => this.keepValue(el) }
        : undefined;
      show(el, { text: this.msgs[messageKey(type, r, !!sugg)], level: 'error', suggestion: r === 'typo_suspected' ? sugg : undefined, keep });
    } else if (sugg) {
      show(el, { text: this.msgs.email_typo, level: 'hint', suggestion: sugg });
    } else {
      clear(el);
    }
  }

  /**
   * "Use my address anyway": re-check exactly this value with `confirmed` (spec §5.1). The API
   * answers `typo_confirmed`, which never blocks; the token records the choice. Any edit makes a
   * new field state, which drops the confirmation. Focus stays on the field.
   */
  private keepValue(el: HTMLInputElement): void {
    const st = this.fields.get(el);
    if (!st || st.type !== 'email' || st.value !== pyTrim(el.value) || !st.api) return;
    st.confirmed = true;
    st.api = { ...st.api, confirmed: true };
    clear(el);
    el.focus();
    if (this.apiOn) this.ensureToken(el.form || document).catch(() => undefined);
  }

  private acceptSuggestion(el: HTMLInputElement, value: string): void {
    // Use the native setter so frameworks that track the value (React) see the change.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.focus();
    const type = classify(el);
    if (type) this.checkField(el, type).then(() => this.apiOn && this.scheduleApi(el.form || document));
  }

  // ---------------------------------------------------------------- API + token

  private formState(form: Group): FormState {
    let s = this.forms.get(form);
    if (!s) {
      s = { sig: '', token: '', exp: 0, failedSig: '', inflight: null, inflightSig: '', timer: undefined, holding: false };
      this.forms.set(form, s);
    }
    return s;
  }

  private tokenInput(form: HTMLFormElement): HTMLInputElement {
    let i = form.querySelector(`input[name="${TOKEN_NAME}"]`) as HTMLInputElement | null;
    if (!i) {
      i = document.createElement('input');
      i.type = 'hidden';
      i.name = TOKEN_NAME;
      i.value = '';
      form.appendChild(i);
    }
    return i;
  }

  /** Checked fields of a form (or outside any form) that are visible and filled in. */
  private formFields(form: Group): { el: HTMLInputElement; type: FieldType }[] {
    // classify() applies the form-level rules (login/search/off) and per-field overrides.
    const out: { el: HTMLInputElement; type: FieldType }[] = [];
    const els = form instanceof HTMLFormElement ? form.elements : form.querySelectorAll('input');
    for (const el of Array.from(els)) {
      if (!(el instanceof HTMLInputElement) || (form === document && el.form)) continue;
      const type = classify(el);
      if (type && pyTrim(el.value) && isVisible(el)) out.push({ el, type });
    }
    return out;
  }

  /**
   * API payload fields + their signature for the current values. Returns null if a field's
   * check is missing or still running, except for `skip` (the field the visitor is typing in).
   */
  private apiFields(form: Group, skip?: Element | null): { fields: ApiField[]; sig: string } | null {
    const fields: ApiField[] = [];
    const sigParts: string[] = [];
    const names = new Set<string>();
    for (const { el, type } of this.formFields(form)) {
      const st = this.fields.get(el);
      // A state prepared for another type (a data-formguard attribute or mapping changed) is
      // stale too: the API signs the type it was sent (token `t`), and the site's verifier
      // requires it to be the type of the field (spec §6), so only the current type is sent.
      if (!st || st.value !== pyTrim(el.value) || st.type !== type || st.pending) {
        if (el === skip) continue;
        return null;
      }
      if (!st.api || !st.bind) continue;
      // Beyond the API's limit a field is not sent (its §2.1 verdict still applies).
      if (fields.length >= MAX_FIELDS) break;
      // Names are unique per request (spec §5): a second field with the same name (two unnamed
      // email inputs both fall back to `email`) is sent as `email_2`, `email_3`, …
      let n = st.api.name;
      for (let i = 2; names.has(n); i++) n = cut(st.api.name, MAX_NAME - String(i).length - 1) + '_' + i;
      if (n !== st.api.name) st.api = { ...st.api, name: n };
      names.add(st.api.name);
      fields.push(st.api);
      sigParts.push(st.api.name + '|' + type + '|' + st.bind + '|' + ctxKey(st.api));
    }
    return { fields, sig: sigParts.sort().join('\n') };
  }

  private scheduleApi(form: Group): void {
    const fs = this.formState(form);
    clearTimeout(fs.timer);
    fs.timer = setTimeout(() => {
      this.ensureToken(form).catch(() => undefined);
    }, DEBOUNCE_MS);
  }

  /** Keep the hidden token input consistent with the current values (clear it when stale). */
  private syncToken(form: Group): void {
    if (!this.apiOn || !(form instanceof HTMLFormElement)) return;
    const fs = this.formState(form);
    const cur = this.apiFields(form);
    const valid = !!cur && cur.sig === fs.sig && !!fs.token && Date.now() < fs.exp;
    this.tokenInput(form).value = valid ? fs.token : '';
  }

  private tokenCurrent(form: Group): boolean {
    if (!this.apiOn) return true;
    const cur = this.apiFields(form);
    if (!cur) return false;
    if (!cur.fields.length) return true;
    const fs = this.formState(form);
    if (cur.sig === fs.failedSig) return true; // API failed for exactly these values: fail open
    return cur.sig === fs.sig && !!fs.token && Date.now() < fs.exp - 5000;
  }

  /** Make sure the form carries a token for its current values (one request for all fields). */
  async ensureToken(form: Group): Promise<void> {
    if (!this.apiOn) return;
    const fs = this.formState(form);
    clearTimeout(fs.timer);
    // Check filled-in fields the visitor is not typing in (autofill never blurs them), and
    // wait for running checks: the payload depends on them.
    const focused = document.activeElement;
    await Promise.all(this.formFields(form).filter(({ el }) => el !== focused).map(({ el, type }) => this.checkField(el, type)));
    const cur = this.apiFields(form, focused);
    if (!cur) return;
    if (!cur.fields.length || this.tokenCurrent(form)) return this.syncToken(form);
    if (fs.inflight && fs.inflightSig === cur.sig) return fs.inflight;
    // No site_key unless one is configured: the API identifies the site by the Origin header.
    const page = pageUrl();
    const sig = cur.sig;
    fs.inflightSig = sig;
    // With a phone field: the site's own phone markup hints from the lazy `hints` chunk (preloaded
    // by scan). None when it cannot be loaded or is not there within HINTS_WAIT_MS: a stalled
    // chunk never holds the check back.
    fs.inflight = (cur.fields.some((f) => f.type === 'phone')
      ? Promise.race([this.chunk('hints').then((m) => m.siteHints(), () => null), new Promise<null>((r) => setTimeout(() => r(null), HINTS_WAIT_MS))])
      : Promise.resolve(null)).then((site) => {
      const hints = pageHints(form instanceof HTMLFormElement ? form : null, site);
      return postCheck(this.cfg.api, {
        ...(this.cfg.siteKey ? { site_key: this.cfg.siteKey } : {}),
        ...(page ? { page } : {}),
        fields: cur.fields,
        ...(Object.keys(hints).length ? { hints } : {}),
        client: { v: VERSION, ...(this.cfg.mode === 'monitor' ? { mode: 'monitor' } : {}), ...(this.cfg.signals ? { fp: signals() } : {}) },
      }, this.cfg.timeout);
    }).then((res) => {
      if (fs.inflightSig === sig) fs.inflight = null;
      this.applyResponse(form, sig, cur.fields, res);
    });
    return fs.inflight;
  }

  private applyResponse(form: Group, sig: string, sent: ApiField[], res: ApiResponse | null): void {
    const fs = this.formState(form);
    if (!res) {
      fs.failedSig = sig; // fail open: local verdicts only (§2.1 and its fallback), no token
      for (const f of sent) {
        const st = this.stateByApi(form, f);
        if (st) st.down = true;
      }
      if (this.dbg) this.dbg(); // the debug view shows why (apiRefused)
    } else {
      for (const r of res.results) {
        const f = sent.find((x) => x.name === r.name);
        const st = f && this.stateByApi(form, f);
        if (st && st.bind) {
          this.cache.set(st.type + ':' + st.bind + ':' + ctxKey(f!), {
            ...r,
            reasons: Array.isArray(r.reasons) ? r.reasons : [],
            suggestion: r.suggestion || null,
          });
        }
      }
      if (res.token) {
        fs.sig = sig;
        fs.token = res.token;
        fs.exp = Date.now() + (res.expires_in || 1800) * 1000;
      }
    }
    this.syncToken(form);
    for (const { el } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (st && st.value === pyTrim(el.value) && !st.pending) this.render(el, st);
    }
  }

  private stateByApi(form: Group, f: ApiField): FieldState | undefined {
    for (const { el } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (st && st.api === f) return st;
    }
    return undefined;
  }

  // ---------------------------------------------------------------- submit

  private onClick(e: MouseEvent): void {
    if (this.seen.has(e)) return;
    const t = e.target as Element | null;
    const btn = t && t.closest ? (t.closest('button, input[type="submit"], input[type="image"]') as HTMLButtonElement | HTMLInputElement | null) : null;
    if (!btn || !btn.form || btn.type !== 'submit' && btn.type !== 'image') return;
    this.onAttempt(e, btn.form, btn);
  }

  /**
   * The API's verdicts for the form's fields, if every field is prepared for its current value
   * (whether the API answered for them is tokenCurrent's question). Fields without a verdict are
   * left out: they never block.
   */
  private settled(form: HTMLFormElement): ResultDetail[] | null {
    const out: ResultDetail[] = [];
    for (const { el, type } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (!st || st.value !== pyTrim(el.value) || st.pending) return null;
      if (st.verdict) out.push({ field: el, form, type, verdict: st.verdict });
    }
    return out;
  }

  private onAttempt(e: Event, form: HTMLFormElement | null, submitter: HTMLElement | null | undefined): void {
    if (!(form instanceof HTMLFormElement) || this.seen.has(e)) return;
    this.seen.add(e);
    if (this.releasing.has(form)) return; // our own re-dispatch after a hold
    const fs = this.formState(form);
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (fs.holding) return stop();
    // A field still showing its blocking message whose value now reads empty (page code
    // replaced or cleared it without an input event; survey problem 3, camping-ecologique.fr):
    // hold the submit with that message rather than let it through. Typing clears the message.
    const stale = this.staleBlocking(form);
    if (stale.length && this.decide(form, stale)) return stop();
    // An API failure is retried on every submit attempt: the API may be back by now (a
    // fail-closed site asks the visitor to submit again, which must then carry a token).
    fs.failedSig = '';
    // So is an allow-list question that got no clear answer (not cached): ask again now.
    for (const { el } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (st && st.allowUnknown && !st.pending) {
        st.allowUnknown = false;
        if (st.value === pyTrim(el.value)) this.render(el, st);
      }
    }
    const results = this.settled(form);
    if (results && this.tokenCurrent(form)) {
      this.syncToken(form);
      if (this.decide(form, results)) stop();
      return;
    }
    // Something is not settled (value changed since blur, API still answering): hold the
    // submit for at most the API timeout, then decide with what we have (fail open).
    stop();
    fs.holding = true;
    const deadline = new Promise((r) => setTimeout(r, this.cfg.timeout + 100));
    const work = this.check(form).then(() => undefined);
    Promise.race([work, deadline]).then(() => {
      fs.holding = false;
      const now = this.settled(form) || this.collectPartial(form);
      this.syncToken(form);
      if (!this.decide(form, now)) this.release(form, e, submitter);
    });
  }

  private staleBlocking(form: HTMLFormElement): ResultDetail[] {
    const out: ResultDetail[] = [];
    for (const el of Array.from(form.elements)) {
      const st = el instanceof HTMLInputElement ? this.fields.get(el) : undefined;
      if (st && st.value && st.verdict && st.verdict.blocking && !pyTrim((el as HTMLInputElement).value) && shown(el as HTMLInputElement)) {
        // A field hidden since (a collapsed section, a step of a multi-step form) no longer
        // holds the submit: its blocking state is dropped, so it cannot trap the visitor. A field removed from the
        // form is not in form.elements at all.
        if (isVisible(el as HTMLInputElement)) out.push({ field: el as HTMLInputElement, form, type: st.type, verdict: st.verdict });
        else {
          this.fields.delete(el as HTMLInputElement);
          clear(el as HTMLInputElement);
        }
      }
    }
    return out;
  }

  /** Fallback when a check did not finish in time: whatever verdicts exist (fail open). */
  private collectPartial(form: HTMLFormElement): ResultDetail[] {
    const out: ResultDetail[] = [];
    for (const { el, type } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (st && st.verdict && st.value === pyTrim(el.value)) out.push({ field: el, form, type, verdict: st.verdict });
    }
    return out;
  }

  /** Returns true when the submit must be blocked. */
  private decide(form: HTMLFormElement, results: ResultDetail[]): boolean {
    // Monitor mode reports what active mode would have blocked, and never blocks.
    const monitor = this.cfg.mode === 'monitor';
    const bad = results.filter((r) => !r.verdict.allowed && (monitor ? blockingReasons(r.verdict, r.type, this.cfg).length > 0 : r.verdict.blocking));
    if (!bad.length) return false;
    const detail: BlockDetail = { form, fields: bad, monitor };
    form.dispatchEvent(new CustomEvent('formguard:block', { bubbles: true, detail }));
    this.safe(() => this.cfg.on.block && this.cfg.on.block(detail));
    if (monitor) return false;
    this.report(form, bad);
    for (const r of bad) this.paint(r.field, r.type, r.verdict, true);
    bad[0].field.focus();
    return true;
  }

  /**
   * Tell the site about a submit stopped here (config `report`, a same-origin URL): such a
   * submit never reaches the site's server, so its log would not show it. Sends only the
   * verdict token the form already carries, the form's id and the blocked field names; the site
   * verifies the token itself. Fire-and-forget, once per token; never delays the visitor.
   */
  private report(form: HTMLFormElement, bad: ResultDetail[]): void {
    const token = this.tokenInput(form).value;
    if (!this.cfg.report || !token || this.reported.has(token)) return;
    this.reported.add(token);
    const fields = bad.map((r) => this.fields.get(r.field)?.api?.name).filter(Boolean);
    const body = JSON.stringify({ token, form: form.id || form.getAttribute('name') || '', fields });
    const url = this.cfg.report;
    this.chunk('site').then((m) => m.sendReport(url, body), () => undefined);
  }

  /** Re-dispatch a held submit so other scripts (AJAX form plugins) see a normal attempt. */
  private release(form: HTMLFormElement, e: Event, submitter: HTMLElement | null | undefined): void {
    if (!form.isConnected) return;
    this.releasing.add(form);
    try {
      if (e.type === 'click' && submitter && submitter.isConnected) {
        submitter.click();
      } else if (typeof form.requestSubmit === 'function') {
        const s = submitter && (submitter as HTMLButtonElement).form === form ? submitter : undefined;
        form.requestSubmit(s as HTMLElement | undefined);
      } else {
        const ev = new Event('submit', { bubbles: true, cancelable: true });
        if (form.dispatchEvent(ev)) form.submit();
      }
    } finally {
      this.releasing.delete(form);
    }
  }

  // ---------------------------------------------------------------- public

  /** Check a form or a single field now (through the API). */
  async check(target: HTMLFormElement | HTMLInputElement): Promise<ResultDetail[]> {
    const form = target instanceof HTMLFormElement ? target : null;
    const fields = form
      ? this.formFields(form)
      : (() => {
        const t = classify(target);
        return t && pyTrim(target.value) ? [{ el: target as HTMLInputElement, type: t }] : [];
      })();
    await Promise.all(fields.map(({ el, type }) => this.checkField(el, type)));
    if (this.apiOn) await this.ensureToken(form || (target as HTMLInputElement).form || document);
    // A field about to block may still be asking the site's allow-list (allow.url).
    await Promise.all(fields.map(({ el, type }) => this.checkField(el, type)));
    const out: ResultDetail[] = [];
    for (const { el, type } of fields) {
      const st = this.fields.get(el);
      if (st && st.verdict) out.push({ field: el, form: el.form, type, verdict: st.verdict });
    }
    return out;
  }

  private safe(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      setTimeout(() => {
        throw err;
      });
    }
  }
}
