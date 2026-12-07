#!/usr/bin/env node
// Offline check of template.tpl — a stand-in for the GTM Template Editor, which
// needs a Google login. It does NOT replace the owner's round-trip through the editor.
//
//   node open/gtm-template/tests/check.mjs [path/to/template.tpl]
//
// 1. parses every section (INFO / TEMPLATE_PARAMETERS / WEB_PERMISSIONS as JSON, TESTS as the
//    editor's YAML shape) and checks the gallery rules we can check offline: categories (1-3,
//    from the documented enum), containerContexts, brand thumbnail;
// 2. lints the sandboxed JS for constructs the GTM sandbox rejects (arrow functions, regex
//    literals, `new`, `this`, template literals, direct window/document access);
// 3. runs the sandboxed code with permission-enforcing fakes of every required API, so an API
//    used without a declared permission (or a URL/key outside it) fails;
// 4. runs every ___TESTS___ scenario with mock / assertApi / assertThat / runCode semantics as
//    documented (mocks reset per test; permission checks skipped on mocked APIs);
// 5. checks the REGEX parameter validators against good and bad sample values.
// Node >= 18, no dependencies. Exit 1 on any failure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const file = process.argv[2] || fileURLToPath(new URL('../template.tpl', import.meta.url));
const text = readFileSync(file, 'utf8');
let failures = 0;
const ok = (m) => console.log('ok   ' + m);
const bad = (m) => { console.log('FAIL ' + m); failures++; };
const check = (cond, m) => (cond ? ok(m) : bad(m));

// ---------------------------------------------------------------- sections
const sections = {};
const re = /^___([A-Z_]+)___\s*$/gm;
let m, last = null;
while ((m = re.exec(text))) {
  if (last) sections[last.name] = text.slice(last.end, m.index).trim();
  last = { name: m[1], end: re.lastIndex };
}
if (last) sections[last.name] = text.slice(last.end).trim();
for (const s of ['INFO', 'TEMPLATE_PARAMETERS', 'SANDBOXED_JS_FOR_WEB_TEMPLATE', 'WEB_PERMISSIONS', 'TESTS'])
  check(s in sections, `section ___${s}___ present`);

const info = JSON.parse(sections.INFO);
const params = JSON.parse(sections.TEMPLATE_PARAMETERS);
const perms = JSON.parse(sections.WEB_PERMISSIONS);
const code = sections.SANDBOXED_JS_FOR_WEB_TEMPLATE;

// ---------------------------------------------------------------- gallery rules (offline part)
const CATEGORIES = ['ADVERTISING', 'AFFILIATE_MARKETING', 'ANALYTICS', 'ATTRIBUTION', 'CHAT', 'CONVERSIONS',
  'DATA_WAREHOUSING', 'EMAIL_MARKETING', 'EXPERIMENTATION', 'HEAT_MAP', 'LEAD_GENERATION', 'MARKETING',
  'PERSONALIZATION', 'REMARKETING', 'SALES', 'SESSION_RECORDING', 'SOCIAL', 'SURVEY', 'TAG_MANAGEMENT', 'UTILITY'];
check(info.type === 'TAG', 'INFO.type is TAG');
check(Array.isArray(info.categories) && info.categories.length >= 1 && info.categories.length <= 3 &&
  info.categories.every((c) => CATEGORIES.includes(c)), `INFO.categories 1-3 documented values: ${info.categories}`);
check(JSON.stringify(info.containerContexts) === '["WEB"]', 'INFO.containerContexts is ["WEB"]');
check(/^data:image\/png;base64,/.test(info.brand?.thumbnail || ''), 'INFO.brand.thumbnail is a PNG data URI');
check(info.description && info.description.length <= 400, `INFO.description present (${info.description.length} chars)`);

// ---------------------------------------------------------------- permissions
const declared = {};
for (const p of perms) {
  const id = p.instance.key.publicId;
  const param = Object.fromEntries((p.instance.param || []).map((x) => [x.key, x.value]));
  declared[id] = param;
}
check(JSON.stringify(Object.keys(declared).sort()) === '["access_globals","inject_script"]',
  `permissions are exactly inject_script + access_globals (got ${Object.keys(declared)})`);
const scriptUrls = (declared.inject_script?.urls?.listItem || []).map((x) => x.string);
check(JSON.stringify(scriptUrls) === '["https://formguard.org/v1/formguard.min.js"]', `inject_script urls: ${scriptUrls}`);
const globals = (declared.access_globals?.keys?.listItem || []).map((it) => {
  const o = {};
  it.mapKey.forEach((k, i) => { const v = it.mapValue[i]; o[k.string] = v.type === 8 ? v.boolean : v.string; });
  return o;
});
check(JSON.stringify(globals) === '[{"key":"formguard","read":false,"write":true,"execute":false}]',
  `access_globals: ${JSON.stringify(globals)}`);

// ---------------------------------------------------------------- sandbox lint
const stripped = code.replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\]|\\.)*'/g, "''");
const lint = [[/=>/, 'arrow function'], [/`/, 'template literal'], [/\bnew\s/, '`new`'], [/\bthis\b/, '`this`'],
  [/\b(window|document|globalThis)\b/, 'direct global access'], [/[=(,:]\s*\/[^/*]/, 'regex literal'],
  [/\bclass\s/, 'class'], [/\.prototype\b/, 'prototype']];
for (const [r, what] of lint) check(!r.test(stripped), `sandboxed JS has no ${what}`);
const required = [...code.matchAll(/require\('([^']+)'\)/g)].map((x) => x[1]);
check(JSON.stringify(required.sort()) === '["injectScript","makeString","setInWindow"]', `APIs required: ${required}`);

// ---------------------------------------------------------------- API fakes
function makeEnv() {
  const calls = {};
  const mocks = {};
  const fakeWindow = {};
  const record = (name, args) => (calls[name] = calls[name] || []).push(args);
  const real = {
    makeString: (v) => String(v),
    setInWindow(key, value, overrideExisting) {
      const g = globals.find((x) => x.key === key);
      if (!g || !g.write) throw new Error(`permission: access_globals write '${key}' not declared`);
      if (key in fakeWindow && !overrideExisting) return false;
      fakeWindow[key] = JSON.parse(JSON.stringify(value)); // values cross the sandbox as copies
      return true;
    },
    injectScript(url, onSuccess, onFailure, cacheToken) {
      if (!scriptUrls.includes(url)) throw new Error(`permission: inject_script '${url}' not declared`);
      onSuccess();
    },
  };
  const api = (name) => (...args) => {
    record(name, args);
    if (name in mocks) return typeof mocks[name] === 'function' ? mocks[name](...args) : mocks[name];
    if (!(name in real)) throw new Error(`API ${name} not available in this harness`);
    return real[name](...args);
  };
  const runCode = (data) => {
    const d = { ...data, gtmOnSuccess: (...a) => record('gtmOnSuccess', a), gtmOnFailure: (...a) => record('gtmOnFailure', a) };
    vm.runInNewContext(`(function(){${code}\n})()`, { require: api, data: d }, { filename: 'template.js' });
  };
  const subject = (actual) => ({
    isEqualTo: (e) => assert.deepStrictEqual(JSON.parse(JSON.stringify(actual ?? null)), JSON.parse(JSON.stringify(e ?? null))),
    isNotEqualTo: (e) => assert.notDeepStrictEqual(actual, e),
    isTrue: () => assert.equal(actual, true),
    isFalse: () => assert.equal(actual, false),
    isUndefined: () => assert.equal(actual, undefined),
    isDefined: () => assert.notEqual(actual, undefined),
    contains: (...xs) => xs.forEach((x) => assert.ok(actual.includes(x), `${JSON.stringify(actual)} contains ${x}`)),
  });
  const assertApi = (name) => ({
    wasCalled: () => assert.ok(calls[name]?.length, `${name} was called`),
    wasNotCalled: () => assert.ok(!calls[name]?.length, `${name} was not called`),
    wasCalledWith: (...e) => assert.ok((calls[name] || []).some((a) => { try { assert.deepStrictEqual(a, e); return true; } catch { return false; } }), `${name} called with ${JSON.stringify(e)}`),
  });
  const ctx = { mock: (n, v) => (mocks[n] = v), assertApi, assertThat: subject, runCode, fail: (msg) => assert.fail(msg || 'fail()') };
  return { ctx, calls, fakeWindow };
}

// ---------------------------------------------------------------- 3. real run with permission checks
{
  const { ctx, calls, fakeWindow } = makeEnv();
  try {
    ctx.runCode({ siteKey: 'fg_pub_ABCDEFGHIJKLMNOP', mode: 'active', lang: 'de', signals: true,
      blockDisposable: true, blockRole: false, blockFree: true, allowedCountries: 'nl,be' });
    ok('template code runs with permission-enforcing APIs');
    check(fakeWindow.formguard?.siteKey === 'fg_pub_ABCDEFGHIJKLMNOP' && fakeWindow.formguard.lang === 'de',
      'window.formguard set: ' + JSON.stringify(fakeWindow.formguard));
    check(calls.gtmOnSuccess?.length === 1, 'gtmOnSuccess called once');
    fakeWindow.formguard = { siteKey: 'page-config' };
    ctx.runCode({ siteKey: 'fg_pub_ABCDEFGHIJKLMNOP' });
    check(fakeWindow.formguard.siteKey === 'page-config', 'an existing window.formguard is not overwritten');
  } catch (e) {
    bad('template code: ' + e.message);
  }
}

// ---------------------------------------------------------------- 4. ___TESTS___
// The editor writes: scenarios: (- name: X / code: |- block) and setup: |- block.
function parseTests(src) {
  const lines = src.split('\n');
  const out = { scenarios: [], setup: '' };
  let cur = null, target = null;
  const block = [];
  const flush = () => {
    if (!target) return;
    const ind = Math.min(...block.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
    const body = block.map((l) => l.slice(ind)).join('\n').replace(/\s+$/, '');
    if (target === 'setup') out.setup = body; else cur.code = body;
    block.length = 0; target = null;
  };
  for (const l of lines) {
    let mm;
    if ((mm = l.match(/^- name: (.*)$/))) { flush(); cur = { name: mm[1].replace(/^'(.*)'$/, '$1') }; out.scenarios.push(cur); }
    else if (/^  code: \|-?\s*$/.test(l)) { flush(); target = 'code'; }
    else if (/^setup: \|-?\s*$/.test(l)) { flush(); target = 'setup'; }
    else if (/^scenarios:\s*$/.test(l)) { /* header */ }
    else if (target) block.push(l);
    else if (l.trim()) throw new Error('unexpected line in ___TESTS___: ' + l);
  }
  flush();
  return out;
}
const tests = parseTests(sections.TESTS);
check(tests.scenarios.length >= 3, `${tests.scenarios.length} test scenarios`);
for (const s of tests.scenarios) {
  const { ctx } = makeEnv();
  try {
    vm.runInNewContext(`(function(){${tests.setup}\n${s.code}\n})()`, ctx, { filename: s.name });
    ok('test: ' + s.name);
  } catch (e) {
    bad('test: ' + s.name + ' — ' + e.message.split('\n')[0]);
  }
}

// ---------------------------------------------------------------- 5. validators
const flat = [];
const walk = (ps) => ps.forEach((p) => { flat.push(p); if (p.subParams) walk(p.subParams); });
walk(params);
const samples = {
  siteKey: { good: ['fg_pub_ABCDEFGHIJKLMNOP', 'fg_pub_' + 'a'.repeat(64), 'fg_pub_AbC-12_xyzxyzxyzx'], bad: ['', 'fg_pub_short', 'fg_sec_ABCDEFGHIJKLMNOP', 'fg_pub_ABCDEFGHIJKLMNOP<script>'] },
  allowedCountries: { good: ['', 'NL', 'nl, be', 'NL BE DE', ' nl ,be '], bad: ['NLD', 'N', 'nl;be', 'nl,'] },
};
for (const p of flat) {
  for (const v of p.valueValidators || []) {
    if (v.type !== 'REGEX') continue;
    const r = new RegExp(v.args[0]);
    const s = samples[p.name];
    if (!s) { bad(`no samples for validator on ${p.name}`); continue; }
    check(s.good.every((x) => r.test(x)) && s.bad.every((x) => !r.test(x)), `REGEX validator on ${p.name}`);
  }
}
const names = flat.map((p) => p.name);
for (const n of ['siteKey', 'mode', 'lang', 'signals', 'blockDisposable', 'blockRole', 'blockFree'])
  check(names.includes(n), `parameter ${n}`);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
