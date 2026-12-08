// @vitest-environment happy-dom
// v2 setup without code changes to the form: selector mappings (fields / forms, data-fields /
// data-forms), their precedence, and the automatic language (widget README).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { classify, explain, formSkipReason, setMappings } from '../src/detect';
import { configFromAttributes, mergeConfig, parseMap } from '../src/config';
import { pickLang } from '../src/i18n';

function page(html: string): void {
  document.body.innerHTML = html;
}
const $ = (sel: string) => document.querySelector(sel) as HTMLInputElement;

beforeEach(() => setMappings({}, {}));
afterEach(() => {
  setMappings({}, {});
  document.body.innerHTML = '';
});

describe('config: data-fields / data-forms / data-debug', () => {
  it('parses "selector=type; …" (selectors may contain =)', () => {
    expect(parseMap('input[name=e]=email; #tel=phone; .no-check=off;; =x; bad')).toEqual({
      'input[name=e]': 'email', '#tel': 'phone', '.no-check': 'off',
    });
    expect(parseMap('input[name="a=b"]=URL')).toEqual({ 'input[name="a=b"]': 'url' });
  });
  it('reads the script tag; window.formguard mappings are merged on top', () => {
    const s = document.createElement('script');
    s.setAttribute('data-fields', 'input[name=e]=email; #tel=phone');
    s.setAttribute('data-forms', '#login=off');
    s.setAttribute('data-debug', '');
    const attrs = configFromAttributes(s);
    expect(attrs).toMatchObject({ fields: { 'input[name=e]': 'email', '#tel': 'phone' }, forms: { '#login': 'off' }, debug: true });
    const cfg = mergeConfig(attrs, { fields: { '#tel': 'off', '#site': 'url' } });
    expect(cfg.fields).toEqual({ 'input[name=e]': 'email', '#tel': 'off', '#site': 'url' });
    expect(cfg.forms).toEqual({ '#login': 'off' });
    s.setAttribute('data-debug', 'false');
    expect(configFromAttributes(s).debug).toBe(false);
  });
  it('defaults: keyless, api.formguard.org, language auto, no mappings, no debug', () => {
    const cfg = mergeConfig();
    expect(cfg).toMatchObject({ siteKey: '', api: 'https://api.formguard.org', lang: 'auto', fields: {}, forms: {}, debug: false });
  });
});

describe('selector mapping', () => {
  it('maps fields auto-detection would miss, and turns detected ones off', () => {
    page(`<form><input name="field_1" id="a"><input type="email" name="newsletter" class="no-check" id="b"><input name="x" id="c"></form>`);
    expect(classify($('#a'))).toBe(null);
    setMappings({ '#a': 'email', '.no-check': 'off', '#c': 'bogus' }, {});
    expect(explain($('#a'))).toEqual(['email', 'mapping']);
    expect(explain($('#b'))).toEqual([null, 'mapping off']);
    expect(classify($('#c'))).toBe(null); // unknown type: auto-detection decides
  });
  it('data-formguard on the element wins over the mapping', () => {
    page(`<form><input name="f" id="a" data-formguard="phone"><input type="email" id="b" data-formguard="email"></form>`);
    setMappings({ '#a': 'email', '#b': 'off' }, {});
    expect(explain($('#a'))).toEqual(['phone', 'data-formguard']);
    expect(classify($('#b'))).toBe('email');
  });
  it('later selectors win; invalid selectors are ignored', () => {
    page(`<form><input name="f" id="a" class="k"></form>`);
    setMappings({ '#a': 'email', '.k': 'url', '[[bad': 'phone' }, {});
    expect(classify($('#a'))).toBe('url');
  });
  it('never reads password or payment fields, even when mapped', () => {
    page(`<form><input type="password" id="p"><input name="card_number" id="c"></form>`);
    setMappings({ '#p': 'email', '#c': 'phone' }, {});
    expect(classify($('#p'))).toBe(null);
    expect(classify($('#c'))).toBe(null);
  });
  it('forms: off skips a form, on checks a login-like form; data-formguard on the form wins', () => {
    page(`<form id="contact"><input type="email" id="a"></form>
      <form id="login"><input type="email" id="b"><input type="password"></form>
      <form id="third" data-formguard="on"><input type="email" id="c"></form>`);
    expect(formSkipReason($('#login') as unknown as HTMLFormElement)).toBe('login form');
    setMappings({}, { '#contact': 'off', '#login': 'on', '#third': 'off' });
    expect(explain($('#a'))).toEqual([null, 'form off']);
    expect(classify($('#b'))).toBe('email');
    expect(classify($('#c'))).toBe('email');
    expect(formSkipReason($('#contact') as unknown as HTMLFormElement)).toBe('mapping off');
  });
  it('a form mapped off wins over a field mapping (as with data-formguard)', () => {
    page(`<form id="f"><input name="x" id="a"></form>`);
    setMappings({ '#a': 'email' }, { '#f': 'off' });
    expect(classify($('#a'))).toBe(null);
  });
  it('fields outside a <form> are detected and mapped too', () => {
    page(`<div><input type="email" id="a"><input name="whatever" id="b"></div>`);
    setMappings({ '#b': 'phone' }, {});
    expect(explain($('#a'))).toEqual(['email', 'type=email']);
    expect(classify($('#b'))).toBe('phone');
  });
});

describe('language', () => {
  it('language auto: <html lang>, then navigator.languages, then English', () => {
    const nav = (langs: string[]) => Object.defineProperty(navigator, 'languages', { value: langs, configurable: true });
    const lang0 = navigator.language;
    Object.defineProperty(navigator, 'language', { value: 'ja', configurable: true });
    try {
      document.documentElement.lang = 'pl-PL';
      nav(['de-DE']);
      expect(pickLang('auto')).toBe('pl');
      expect(pickLang('')).toBe('pl');
      expect(pickLang('fr')).toBe('fr'); // forced
      document.documentElement.lang = 'ja'; // not built in: the visitor's languages are next
      nav(['ko', 'sv-SE', 'de']);
      expect(pickLang('auto')).toBe('sv');
      document.documentElement.lang = '';
      nav(['no']);
      expect(pickLang('auto')).toBe('nb');
      nav(['zh-CN']);
      expect(pickLang('auto')).toBe('en');
    } finally {
      document.documentElement.lang = '';
      nav(['en-US']);
      Object.defineProperty(navigator, 'language', { value: lang0, configurable: true });
    }
  });
});
