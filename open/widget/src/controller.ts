// Orchestration: listens for blur/input/submit, runs local checks, talks to the API,
// renders messages and keeps the verdict token in sync with the field values.
import { postCheck, pageUrl, signals, MAX_FIELDS, VERSION, type ApiField, type ApiResult, type ApiResponse } from './api';
import { checkEmailLocal, type EmailLists } from './checks/email';
import { checkNameLocal } from './checks/name';
import { checkPhoneBasic } from './checks/phone';
import { checkUrlLocal } from './checks/url';
import { classify, isVisible, phoneCountry } from './detect';
import { messageKey, needsChunk, pickLang, resolveMessages } from './i18n';
import type { ChunkLoader, ChunkName, Chunks, LangMod } from './loader';
import { pyTrim, sha256Hex, valueHash } from './spec';
import type { BlockDetail, Config, FieldType, Messages, ResultDetail, Verdict } from './types';
import { clear, show } from './ui';
import { makeVerdict, blockingReasons, primaryReason } from './verdict';

export const TOKEN_NAME = 'formguard_token';
const DEBOUNCE_MS = 300;

interface FieldState {
  type: FieldType;
  /** The trimmed value (and phone country) the state below refers to. */
  value: string;
  ctx: string;
  local: string[] | null;
  suggestion: string | null;
  details?: Record<string, unknown>;
  /** Spec binding hash: email_hash for email, value_hash otherwise (null: not hashable). */
  bind: string | null;
  api: ApiField | null;
  pending: Promise<void> | null;
  verdict: Verdict | null;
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
  private forms = new WeakMap<HTMLFormElement, FormState>();
  /** API results by binding hash: a value seen before shows its result immediately. */
  private cache = new Map<string, ApiResult>();
  private chunks = new Map<ChunkName, Promise<unknown>>();
  private releasing = new WeakSet<HTMLFormElement>();
  private observer: MutationObserver | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners: [EventTarget, string, EventListener][] = [];
  /**
   * While a pointer is down, message changes are queued: a message appearing under a field the
   * visitor just left would push the submit button away between mousedown and click.
   */
  private pointerDown = false;
  private queued = new Map<HTMLInputElement, () => void>();

  constructor(cfg: Config, private loader: ChunkLoader) {
    this.cfg = cfg;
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
    return !!(this.cfg.siteKey && this.cfg.api);
  }

  // ---------------------------------------------------------------- lifecycle

  start(): void {
    const on = (t: EventTarget, type: string, fn: (e: Event) => void) => {
      t.addEventListener(type, fn as EventListener, true);
      this.listeners.push([t, type, fn as EventListener]);
    };
    // Capture phase on window: runs before form-builder handlers on the form or button.
    on(window, 'submit', (e) => this.onAttempt(e, (e as SubmitEvent).target as HTMLFormElement, (e as SubmitEvent).submitter));
    on(window, 'click', (e) => this.onClick(e as MouseEvent));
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
      this.observer = new MutationObserver(() => this.scheduleScan());
      this.observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    this.scan();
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
    const types = new Set<FieldType>();
    for (const el of Array.from(root.querySelectorAll('input'))) {
      const t = classify(el);
      if (!t) continue;
      types.add(t);
      if (el.form && this.apiOn && t !== 'name') this.tokenInput(el.form);
    }
    if (types.has('email')) this.chunk('email').catch(() => undefined);
    if (types.has('phone')) this.chunk('phone').catch(() => undefined);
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
    this.checkField(f.el, f.type).then(() => {
      if (f.el.form && this.apiOn) this.scheduleApi(f.el.form);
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

  /** Run (or reuse) the local checks for a field and render the result. */
  checkField(el: HTMLInputElement, type: FieldType): Promise<void> {
    const value = pyTrim(el.value);
    // Phone verdicts also depend on the default country (intl-tel-input dropdowns change it).
    const ctx = type === 'phone' ? phoneCountry(el) || '' : '';
    let st = this.fields.get(el);
    if (st && st.value === value && st.type === type && st.ctx === ctx) {
      if (st.pending) return st.pending;
      this.render(el, st);
      return Promise.resolve();
    }
    st = { type, value, ctx, local: null, suggestion: null, bind: null, api: null, pending: null, verdict: null };
    this.fields.set(el, st);
    if (!value) {
      clear(el);
      return Promise.resolve();
    }
    const s = st;
    s.pending = this.runLocal(el, s)
      .catch(() => undefined)
      .then(() => {
        s.pending = null;
        if (this.fields.get(el) === s) this.render(el, s);
      });
    return s.pending;
  }

  private async runLocal(el: HTMLInputElement, st: FieldState): Promise<void> {
    const name = el.name || el.id;
    if (st.type === 'email') {
      let lists: EmailLists | null = null;
      try {
        lists = await this.chunk('email');
      } catch {
        /* chunk unavailable: syntax + gibberish only; the API still checks the rest */
      }
      const r = checkEmailLocal(st.value, lists);
      st.local = r.reasons;
      st.suggestion = r.suggestion;
      if (!r.canon) return; // syntax error or not hashable: nothing is sent (spec §2, §7)
      const domain = r.canon.domain.replace(/\.$/, '');
      st.bind = await sha256Hex(r.canon.canonical);
      if (st.bind && name) {
        st.api = {
          name, type: 'email', domain, hash: st.bind,
          flags: { role: r.reasons.includes('role_account'), gibberish: r.reasons.includes('gibberish') },
        };
      }
    } else if (st.type === 'phone') {
      const basic = checkPhoneBasic(st.value);
      st.local = basic.reasons;
      const country = st.ctx || null;
      if (!basic.reasons.length) {
        try {
          const p = await this.chunk('phone');
          const r = p.checkPhone(st.value, country, this.cfg.rules.phone.allowedCountries);
          st.local = r.reasons;
          st.details = r.e164 ? { e164: r.e164, region: r.region } : undefined;
        } catch {
          /* chunk unavailable: basic check only */
        }
      }
      if (st.local.some((x) => x === 'unparseable')) return;
      st.bind = await valueHash(st.value);
      if (name) st.api = { name, type: 'phone', value: st.value, ...(country ? { country } : {}) };
    } else if (st.type === 'url') {
      st.local = checkUrlLocal(st.value);
      if (st.local.length) return;
      st.bind = await valueHash(st.value);
      if (name) st.api = { name, type: 'url', value: st.value };
    } else {
      st.local = checkNameLocal(st.value); // names are local only, never sent
    }
  }

  private apiResultFor(st: FieldState): ApiResult | null {
    return st.bind ? this.cache.get(st.type + ':' + st.bind + ':' + (st.api?.country || '')) || null : null;
  }

  private render(el: HTMLInputElement, st: FieldState): void {
    if (!st.local) return;
    const v = makeVerdict(st.type, st.local, st.suggestion, this.apiResultFor(st), this.cfg, st.details);
    const prev = st.verdict;
    st.verdict = v;
    this.paint(el, st.type, v);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(v)) {
      const detail: ResultDetail = { field: el, form: el.form, type: st.type, verdict: v };
      el.dispatchEvent(new CustomEvent('formguard:result', { bubbles: true, detail }));
      this.safe(() => this.cfg.on.result && this.cfg.on.result(detail));
    }
  }

  private paint(el: HTMLInputElement, type: FieldType, v: Verdict, now = false): void {
    if (this.cfg.mode === 'monitor') return clear(el); // monitor mode never changes the page
    if (this.pointerDown && !now) {
      this.queued.set(el, () => this.paint(el, type, v));
      return;
    }
    this.queued.delete(el);
    const blocking = blockingReasons(v, type, this.cfg, v.source === 'api' ? v.status : undefined);
    const suggest = v.suggestion && v.reasons.includes('typo_suspected') ? v.suggestion : null;
    const local = pyTrim(el.value).slice(0, pyTrim(el.value).lastIndexOf('@'));
    const sugg = suggest
      ? { label: local + '@' + suggest, onAccept: () => this.acceptSuggestion(el, local + '@' + suggest) }
      : undefined;
    if (v.blocking && blocking.length) {
      // A suggested fix is shown whenever there is one (gmial.com: typo + disposable + no MX),
      // also when the site does not block on typos alone.
      const r = primaryReason(sugg ? [...blocking, 'typo_suspected'] : blocking, !!sugg);
      show(el, { text: this.msgs[messageKey(type, r, !!sugg)], level: 'error', suggestion: r === 'typo_suspected' ? sugg : undefined });
    } else if (sugg) {
      show(el, { text: this.msgs.email_typo, level: 'hint', suggestion: sugg });
    } else {
      clear(el);
    }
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
    if (type) this.checkField(el, type).then(() => el.form && this.apiOn && this.scheduleApi(el.form));
  }

  // ---------------------------------------------------------------- API + token

  private formState(form: HTMLFormElement): FormState {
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

  /** Checked fields of a form that are visible and filled in. */
  private formFields(form: HTMLFormElement): { el: HTMLInputElement; type: FieldType }[] {
    // classify() applies the form-level rules (login/search/off) and per-field overrides.
    const out: { el: HTMLInputElement; type: FieldType }[] = [];
    for (const el of Array.from(form.elements)) {
      if (!(el instanceof HTMLInputElement)) continue;
      const type = classify(el);
      if (type && pyTrim(el.value) && isVisible(el)) out.push({ el, type });
    }
    return out;
  }

  /**
   * API payload fields + their signature for the current values. Returns null if a field's
   * check is missing or still running, except for `skip` (the field the visitor is typing in).
   */
  private apiFields(form: HTMLFormElement, skip?: Element | null): { fields: ApiField[]; sig: string } | null {
    const fields: ApiField[] = [];
    const sigParts: string[] = [];
    for (const { el, type } of this.formFields(form)) {
      if (type === 'name') continue;
      const st = this.fields.get(el);
      if (!st || st.value !== pyTrim(el.value) || st.pending) {
        if (el === skip) continue;
        return null;
      }
      if (!st.api || !st.bind) continue;
      if (fields.length >= MAX_FIELDS) break;
      fields.push(st.api);
      sigParts.push(st.api.name + '|' + type + '|' + st.bind + '|' + (st.api.country || ''));
    }
    return { fields, sig: sigParts.sort().join('\n') };
  }

  private scheduleApi(form: HTMLFormElement): void {
    const fs = this.formState(form);
    clearTimeout(fs.timer);
    fs.timer = setTimeout(() => {
      this.ensureToken(form).catch(() => undefined);
    }, DEBOUNCE_MS);
  }

  /** Keep the hidden token input consistent with the current values (clear it when stale). */
  private syncToken(form: HTMLFormElement): void {
    if (!this.apiOn) return;
    const fs = this.formState(form);
    const cur = this.apiFields(form);
    const valid = !!cur && cur.sig === fs.sig && !!fs.token && Date.now() < fs.exp;
    this.tokenInput(form).value = valid ? fs.token : '';
  }

  private tokenCurrent(form: HTMLFormElement): boolean {
    if (!this.apiOn) return true;
    const cur = this.apiFields(form);
    if (!cur) return false;
    if (!cur.fields.length) return true;
    const fs = this.formState(form);
    if (cur.sig === fs.failedSig) return true; // API failed for exactly these values: fail open
    return cur.sig === fs.sig && !!fs.token && Date.now() < fs.exp - 5000;
  }

  /** Make sure the form carries a token for its current values (one request for all fields). */
  async ensureToken(form: HTMLFormElement): Promise<void> {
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
    const body = {
      site_key: this.cfg.siteKey,
      page: pageUrl(),
      fields: cur.fields,
      client: { v: VERSION, ...(this.cfg.mode === 'monitor' ? { mode: 'monitor' } : {}), ...(this.cfg.signals ? { fp: signals() } : {}) },
    };
    const sig = cur.sig;
    fs.inflightSig = sig;
    fs.inflight = postCheck(this.cfg.api, body, this.cfg.timeout).then((res) => {
      if (fs.inflightSig === sig) fs.inflight = null;
      this.applyResponse(form, sig, cur.fields, res);
    });
    return fs.inflight;
  }

  private applyResponse(form: HTMLFormElement, sig: string, sent: ApiField[], res: ApiResponse | null): void {
    const fs = this.formState(form);
    if (!res) {
      fs.failedSig = sig; // fail open: local verdicts only, no token
    } else {
      for (const r of res.results) {
        const f = sent.find((x) => x.name === r.name);
        const st = f && this.stateByApi(form, f);
        if (st && st.bind) {
          this.cache.set(st.type + ':' + st.bind + ':' + (f!.country || ''), {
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

  private stateByApi(form: HTMLFormElement, f: ApiField): FieldState | undefined {
    for (const { el } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (st && st.api === f) return st;
    }
    return undefined;
  }

  // ---------------------------------------------------------------- submit

  private onClick(e: MouseEvent): void {
    const t = e.target as Element | null;
    const btn = t && t.closest ? (t.closest('button, input[type="submit"], input[type="image"]') as HTMLButtonElement | HTMLInputElement | null) : null;
    if (!btn || !btn.form || btn.type !== 'submit' && btn.type !== 'image') return;
    this.onAttempt(e, btn.form, btn);
  }

  /** Verdicts for the form's fields, if every field has a settled verdict for its current value. */
  private settled(form: HTMLFormElement): ResultDetail[] | null {
    const out: ResultDetail[] = [];
    for (const { el, type } of this.formFields(form)) {
      const st = this.fields.get(el);
      if (!st || st.value !== pyTrim(el.value) || st.pending || !st.verdict) return null;
      out.push({ field: el, form, type, verdict: st.verdict });
    }
    return out;
  }

  private onAttempt(e: Event, form: HTMLFormElement | null, submitter: HTMLElement | null | undefined): void {
    if (!(form instanceof HTMLFormElement)) return;
    if (this.releasing.has(form)) return; // our own re-dispatch after a hold
    const fs = this.formState(form);
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (fs.holding) return stop();
    // An API failure is retried on every submit attempt: the API may be back by now (a
    // fail-closed site asks the visitor to submit again, which must then carry a token).
    fs.failedSig = '';
    const results = this.settled(form);
    if (results && this.tokenCurrent(form)) {
      this.syncToken(form);
      if (this.decide(form, results)) stop();
      return;
    }
    // Something is not settled (value changed since blur, chunk or API still loading): hold the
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
    const bad = results.filter((r) => (monitor ? r.verdict.status === 'invalid' : r.verdict.blocking));
    if (!bad.length) return false;
    const detail: BlockDetail = { form, fields: bad, monitor };
    form.dispatchEvent(new CustomEvent('formguard:block', { bubbles: true, detail }));
    this.safe(() => this.cfg.on.block && this.cfg.on.block(detail));
    if (monitor) return false;
    for (const r of bad) this.paint(r.field, r.type, r.verdict, true);
    bad[0].field.focus();
    return true;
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

  /** Check a form or a single field now (local checks + API). */
  async check(target: HTMLFormElement | HTMLInputElement): Promise<ResultDetail[]> {
    const form = target instanceof HTMLFormElement ? target : null;
    const fields = form
      ? this.formFields(form)
      : (() => {
        const t = classify(target);
        return t && pyTrim(target.value) ? [{ el: target as HTMLInputElement, type: t }] : [];
      })();
    await Promise.all(fields.map(({ el, type }) => this.checkField(el, type)));
    const f = form || (target as HTMLInputElement).form;
    if (f && this.apiOn) await this.ensureToken(f);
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
