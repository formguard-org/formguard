#!/usr/bin/env node
// Generates every client's copy of the visitor messages from open/spec/messages.json:
//   open/widget/src/generated/messages[.<lang>].ts         widget data (i18n.ts adds the logic)
//   open/server-sdk/node/src/messages.ts                  Node SDK module
//   open/server-sdk/python/src/formguard_verify/messages.py  Python SDK module
//   open/wordpress/formguard/includes/Messages.php        WordPress plugin (English in __() calls)
//   open/wordpress/formguard/languages/formguard-<locale>.po/.mo  plugin translations
//     (the visitor messages, plus the plugin's welcome/connect admin strings from
//     open/wordpress/i18n/admin.json, which are checked against their PHP source)
// (The PHP SDK has no visitor-message layer; the plugin is its message front end.)
//
//   node open/spec/gen_messages.mjs           write the files
//   node open/spec/gen_messages.mjs --check   exit 1 if any generated file is out of date
//
// Node >= 18, no dependencies. Output is deterministic (no dates), so --check can compare bytes.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OPEN = join(HERE, '..');
const REPO = join(OPEN, '..');
const SRC = join(HERE, 'messages.json');
const HEADER = 'GENERATED — edit open/spec/messages.json, then run `node open/spec/gen_messages.mjs`.';

// WordPress locale for each language file (the plugin maps other variants, e.g. de_AT, to these).
const WP_LOCALES = {
  nl: 'nl_NL', de: 'de_DE', fr: 'fr_FR', es: 'es_ES', it: 'it_IT', pt: 'pt_PT',
  pl: 'pl_PL', sv: 'sv_SE', da: 'da_DK', nb: 'nb_NO', fi: 'fi', cs: 'cs_CZ',
};
const TWO = 'nplurals=2; plural=(n != 1);';
const PLURALS = {
  nl: TWO, de: TWO, fr: 'nplurals=2; plural=(n > 1);', es: TWO, it: TWO, pt: TWO, sv: TWO, da: TWO, nb: TWO, fi: TWO,
  pl: 'nplurals=3; plural=(n==1 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);',
  cs: 'nplurals=3; plural=(n==1) ? 0 : (n>=2 && n<=4) ? 1 : 2;',
};

// ------------------------------------------------------------------ load + validate

const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('$')));

export function load(path = SRC) {
  const j = JSON.parse(readFileSync(path, 'utf8'));
  const langs = j.languages;
  const keys = Object.keys(j.messages);
  const errors = [];
  const ph = (s) => (s.match(/\{[a-z_]+\}/g) || []).sort().join(',');
  for (const k of keys) {
    const m = j.messages[k];
    for (const l of langs) {
      if (typeof m[l] !== 'string' || !m[l].trim()) errors.push(`${k}: missing ${l}`);
      else if (ph(m[l]) !== ph(m.en)) errors.push(`${k}.${l}: placeholders ${ph(m[l]) || '(none)'} differ from en ${ph(m.en) || '(none)'}`);
    }
    if (ph(m.en) && !m.translators) errors.push(`${k}: has a placeholder but no "translators" note`);
  }
  const reasons = Object.fromEntries(Object.entries(strip(j.reasons)).map(([t, map]) => [t, strip(map)]));
  for (const [t, map] of Object.entries(reasons)) {
    for (const [code, key] of Object.entries(map)) if (!keys.includes(key)) errors.push(`reasons.${t}.${code}: unknown key ${key}`);
  }
  if (!keys.includes(j.fallback)) errors.push(`fallback: unknown key ${j.fallback}`);
  const without = strip(j.without_suggestion);
  for (const [a, b] of Object.entries(without)) if (!keys.includes(a) || !keys.includes(b)) errors.push(`without_suggestion: ${a} -> ${b}`);
  const aliases = strip(j.aliases);
  for (const [a, b] of Object.entries(aliases)) if (keys.includes(a) || !keys.includes(b)) errors.push(`aliases: ${a} -> ${b}`);
  const priority = j.priority.order;
  if (new Set(priority).size !== priority.length) errors.push('priority: duplicate code');
  // Every reason code of protocol §5 must have a message and a rank.
  const readme = readFileSync(join(HERE, 'README.md'), 'utf8');
  const sec = readme.slice(readme.indexOf('## 5.'), readme.indexOf('## 6.'));
  for (const row of sec.matchAll(/^\| (email|phone|url)[^|]*\| (.+) \|$/gm)) {
    for (const code of row[2].matchAll(/`([a-z_]+)`/g)) {
      if (!reasons[row[1]]?.[code[1]]) errors.push(`reasons.${row[1]}: spec code ${code[1]} has no message`);
      if (!priority.includes(code[1])) errors.push(`priority: spec code ${code[1]} missing`);
    }
  }
  for (const t of Object.values(reasons)) for (const code of Object.keys(t)) if (!priority.includes(code)) errors.push(`priority: ${code} missing`);
  if (errors.length) throw new Error('open/spec/messages.json:\n  ' + errors.join('\n  '));
  return { langs, keys, messages: j.messages, reasons, fallback: j.fallback, without, priority, aliases, admin: loadAdmin(langs) };
}

// ------------------------------------------------------------------ WordPress admin strings

const ADMIN_SRC = join(OPEN, 'wordpress', 'i18n', 'admin.json');

/** Translated admin strings of the WordPress plugin; each English text must still be in its PHP file. */
export function loadAdmin(langs, path = ADMIN_SRC) {
  if (!existsSync(path)) return [];
  const list = JSON.parse(readFileSync(path, 'utf8')).strings || [];
  const errors = [];
  const ph = (s) => (s.match(/%(\d+\$)?[sd]/g) || []).sort().join(',');
  const seen = new Set();
  for (const a of list) {
    if (seen.has(a.en)) errors.push(`duplicate: ${a.en}`);
    seen.add(a.en);
    const file = join(OPEN, 'wordpress', 'formguard', a.ref || '');
    const src = existsSync(file) ? readFileSync(file, 'utf8').replace(/\\'/g, "'") : '';
    if (!src.includes(a.en)) errors.push(`${a.ref}: text not found (stale translation?): ${a.en}`);
    for (const l of langs.filter((x) => WP_LOCALES[x])) {
      if (typeof a[l] !== 'string' || !a[l].trim()) errors.push(`${a.en}: missing ${l}`);
      else if (ph(a[l]) !== ph(a.en)) errors.push(`${a.en} (${l}): placeholders differ`);
    }
    if (ph(a.en) && !a.translators) errors.push(`${a.en}: has a placeholder but no "translators" note`);
  }
  if (errors.length) throw new Error('open/wordpress/i18n/admin.json:\n  ' + errors.join('\n  '));
  return list;
}

// ------------------------------------------------------------------ JS / TS / Python literals

const q = (s) => JSON.stringify(s); // a JSON string is also a valid Python string literal
/** TS string literal: single quotes unless the text contains one. */
const t = (s) => (s.includes("'") ? q(s) : "'" + q(s).slice(1, -1).replace(/\\"/g, '"') + "'");
const tsObj = (o, ind = '  ') => '{\n' + Object.entries(o).map(([k, v]) => `${ind}${/^[a-z_][a-z0-9_]*$/i.test(k) ? k : t(k)}: ${t(v)},`).join('\n') + '\n' + ind.slice(2) + '}';
const tsNested = (o) => '{\n' + Object.entries(o).map(([k, v]) => `  ${k}: ${tsObj(v, '    ')},`).join('\n') + '\n}';
const wrap = (items, width, indent) => {
  const lines = [];
  let cur = '';
  for (const s of items) {
    if (cur && (cur + ' ' + s + ',').length > width) {
      lines.push(cur);
      cur = '';
    }
    cur += (cur ? ' ' : '') + s + ',';
  }
  if (cur) lines.push(cur);
  return '[\n' + lines.map((l) => indent + l).join('\n') + '\n]';
};
const tsList = (a) => wrap(a.map(t), 100, '  ');
const tsInline = (a) => '[' + a.map(t).join(', ') + ']';

const setOf = (d, l) => Object.fromEntries(d.keys.map((k) => [k, d.messages[k][l]]));

/** Widget core data: English plus the maps. Other languages are lazy chunks (widgetLangTs). */
export function widgetTs(d) {
  const out = [`// ${HEADER}`, '// English visitor messages plus the shared reason -> key map and priority order; used by', '// open/widget/src/i18n.ts and verdict.ts. Other languages: ./messages.<lang>.ts (lazy chunks).', ''];
  out.push('export type MessageSet = Record<string, string>;', '');
  out.push(`export const en: MessageSet = ${tsObj(setOf(d, 'en'))};`, '');
  out.push(`/** Built-in languages; all but English load as a chunk (formguard.lang-<code>.min.js). */`);
  out.push(`export const LANGUAGES = ${tsInline(d.langs)};`, '');
  out.push(`/** reason code -> message key, per field type (\`any\`: every type). */`);
  out.push(`export const REASONS: Record<string, Record<string, string>> = ${tsNested(d.reasons)};`, '');
  out.push(`export const FALLBACK = '${d.fallback}';`, '');
  out.push(`/** Key used instead when the message's placeholder value (the suggestion) is missing. */`);
  out.push(`export const WITHOUT_SUGGESTION: Record<string, string> = ${tsObj(d.without)};`, '');
  out.push(`/** Order in which a blocking reason is chosen for the message (see open/spec/messages.json). */`);
  out.push(`export const PRIORITY: string[] = ${tsList(d.priority)};`, '');
  out.push(`/** Old override keys still accepted: old -> current. */`);
  out.push(`export const ALIASES: Record<string, string> = ${tsObj(d.aliases)};`, '');
  return out.join('\n');
}

export function widgetLangTs(d, l) {
  return `// ${HEADER}\n// Visitor messages, ${l} (lazy chunk of the widget).\n\nexport const messages: Record<string, string> = ${tsObj(setOf(d, l))};\n`;
}

export function nodeTs(d) {
  const tr = '{\n' + d.langs.map((l) => `  ${l}: ${tsObj(Object.fromEntries(d.keys.map((k) => [k, d.messages[k][l]]))).replace(/\n/g, '\n  ')},`).join('\n') + '\n}';
  return `// ${HEADER}
// Visitor messages per (type, reason) in ${d.langs.join(', ')}; the same texts, keys and priority
// as the widget and the WordPress plugin.

/** Visitor messages by language, then by message key. */
export const TRANSLATIONS: Record<string, Record<string, string>> = ${tr};

/** English messages by key (the default). */
export const MESSAGES: Record<string, string> = TRANSLATIONS.en;

export const LANGUAGES: string[] = ${tsInline(d.langs)};

const REASONS: Record<string, Record<string, string>> = ${tsNested(d.reasons)};

const FALLBACK = '${d.fallback}';

const WITHOUT_SUGGESTION: Record<string, string> = ${tsObj(d.without)};

/** Old override keys still accepted: old -> current. */
const ALIASES: Record<string, string> = ${tsObj(d.aliases)};

/** Order in which a blocking reason is chosen for the visitor message. */
export const PRIORITY: string[] = ${tsList(d.priority)};

/**
 * Message key for a blocking reason. Without a suggestion, a typo maps to a plain
 * "please double-check" message (its text needs the corrected address).
 */
export function messageKey(type: string, reason: string, hasSuggestion = true): string {
  const key = REASONS[type]?.[reason] ?? REASONS.any[reason] ?? FALLBACK;
  return !hasSuggestion && WITHOUT_SUGGESTION[key] ? WITHOUT_SUGGESTION[key] : key;
}

/**
 * Blocking reasons in message order (stable): typo_suspected first when there is a suggestion,
 * last when there is none; codes not in PRIORITY after the listed ones.
 */
export function orderReasons(reasons: string[], hasSuggestion: boolean): string[] {
  const rank = (r: string): number => {
    if (r === 'typo_suspected' && !hasSuggestion) return PRIORITY.length + 1;
    const i = PRIORITY.indexOf(r);
    return i < 0 ? PRIORITY.length : i;
  };
  return reasons.map((r, i) => [r, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

/** Language base code (\`nl-BE\` -> \`nl\`), \`en\` when there is no translation. */
export function pickLanguage(lang: string | null | undefined): string {
  const base = String(lang || 'en').toLowerCase().split(/[-_]/)[0];
  return TRANSLATIONS[base] ? base : 'en';
}

/**
 * Visitor message for a blocking reason. \`suggestion\` is the full corrected value
 * (e.g. john@gmail.com); \`messages\` overrides texts by key; \`lang\` picks a built-in language.
 */
export function messageFor(type: string, reason: string, suggestion: string | null = null,
  messages: Record<string, string> = {}, lang = 'en'): string {
  const key = messageKey(type, reason, !!suggestion);
  const custom: Record<string, string> = {};
  for (const [k, v] of Object.entries(messages || {})) {
    if (typeof v !== 'string' || !v) continue;
    if (ALIASES[k]) custom[ALIASES[k]] ??= v;
    else custom[k] = v;
  }
  const own = TRANSLATIONS[pickLanguage(lang)];
  const text = custom[key] || own[key] || MESSAGES[key] || MESSAGES[FALLBACK];
  return suggestion ? text.split('{suggestion}').join(suggestion) : text;
}
`;
}

const pyDict = (o, ind) => '{\n' + Object.entries(o).map(([k, v]) => `${ind}${q(k)}: ${typeof v === 'string' ? q(v) : pyDict(v, ind + '    ')},`).join('\n') + '\n' + ind.slice(4) + '}';
const pyList = (a) => wrap(a.map(q), 96, '    ');

export function python(d) {
  const tr = Object.fromEntries(d.langs.map((l) => [l, Object.fromEntries(d.keys.map((k) => [k, d.messages[k][l]]))]));
  return `"""Visitor messages per (type, reason) in ${d.langs.join(', ')}.

${HEADER}
The same texts, keys and priority as the widget and the WordPress plugin.
"""
from __future__ import annotations

from typing import Dict, Iterable, List, Mapping, Optional

#: Visitor messages by language, then by message key.
TRANSLATIONS: Dict[str, Dict[str, str]] = ${pyDict(tr, '    ')}

#: English messages by key (the default).
MESSAGES: Dict[str, str] = TRANSLATIONS["en"]

LANGUAGES: List[str] = ${JSON.stringify(d.langs).replace(/,/g, ', ')}

_REASONS: Dict[str, Dict[str, str]] = ${pyDict(d.reasons, '    ')}

_FALLBACK = ${q(d.fallback)}

_WITHOUT_SUGGESTION: Dict[str, str] = ${pyDict(d.without, '    ')}

#: Old override keys still accepted: old -> current.
_ALIASES: Dict[str, str] = ${pyDict(d.aliases, '    ')}

#: Order in which a blocking reason is chosen for the visitor message.
PRIORITY: List[str] = ${pyList(d.priority)}


def message_key(field_type: str, reason: str, has_suggestion: bool = True) -> str:
    """Message key for a blocking reason. Without a suggestion, a typo maps to a plain
    "please double-check" message (its text needs the corrected address)."""
    key = _REASONS.get(field_type, {}).get(reason) or _REASONS["any"].get(reason) or _FALLBACK
    if not has_suggestion and key in _WITHOUT_SUGGESTION:
        return _WITHOUT_SUGGESTION[key]
    return key


def order_reasons(reasons: Iterable[str], has_suggestion: bool) -> List[str]:
    """Blocking reasons in message order (stable): typo_suspected first when there is a
    suggestion, last when there is none; codes not in PRIORITY after the listed ones."""
    def rank(r: str) -> int:
        if r == "typo_suspected" and not has_suggestion:
            return len(PRIORITY) + 1
        return PRIORITY.index(r) if r in PRIORITY else len(PRIORITY)
    return sorted(reasons, key=rank)  # sorted() is stable


def pick_language(lang: Optional[str]) -> str:
    """Language base code (\`\`nl-BE\`\` -> \`\`nl\`\`), \`\`en\`\` when there is no translation."""
    base = (lang or "en").lower().replace("_", "-").split("-")[0]
    return base if base in TRANSLATIONS else "en"


def message_for(field_type: str, reason: str, suggestion: Optional[str] = None,
                messages: Optional[Mapping[str, str]] = None, lang: Optional[str] = "en") -> str:
    """Visitor message; \`\`suggestion\`\` is the full corrected value (e.g. john@gmail.com),
    \`\`messages\`\` overrides texts by key, \`\`lang\`\` picks a built-in language."""
    key = message_key(field_type, reason, bool(suggestion))
    custom: Dict[str, str] = {}
    for k, v in (messages or {}).items():
        if not isinstance(v, str) or not v:
            continue
        if k in _ALIASES:
            custom.setdefault(_ALIASES[k], v)
        else:
            custom[k] = v
    own = TRANSLATIONS[pick_language(lang)]
    text = custom.get(key) or own.get(key) or MESSAGES.get(key) or MESSAGES[_FALLBACK]
    return text.replace("{suggestion}", suggestion) if suggestion else text
`;
}

// ------------------------------------------------------------------ PHP (WordPress coding standards)

const phpStr = (s) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
/** Multi-line PHP array with aligned arrows (WordPress.Arrays.MultipleStatementAlignment). */
function phpArray(o, ind) {
  if (Array.isArray(o)) return 'array(\n' + o.map((v) => `${ind}\t${phpStr(v)},`).join('\n') + `\n${ind})`;
  const w = Math.max(...Object.keys(o).map((k) => phpStr(k).length));
  return 'array(\n' + Object.entries(o).map(([k, v]) => `${ind}\t${phpStr(k).padEnd(w)} => ${typeof v === 'string' ? phpStr(v) : phpArray(v, ind + '\t')},`).join('\n') + `\n${ind})`;
}

export function wordpressPhp(d) {
  const w = Math.max(...d.keys.map((k) => phpStr(k).length));
  const defaults = d.keys.map((k) => {
    const m = d.messages[k];
    const c = m.translators ? `\t\t\t/* translators: ${m.translators} */\n` : '';
    return `${c}\t\t\t${phpStr(k).padEnd(w)} => __( ${phpStr(m.en)}, 'formguard' ),`;
  }).join('\n');
  return `<?php
/**
 * Visitor-facing messages for reason codes.
 *
 * ${HEADER}
 * Admin labels and log explanations live in Admin/MessageLabels.php.
 *
 * @package FormGuard
 */

namespace FormGuard\\WP;

defined( 'ABSPATH' ) || exit;

/**
 * Visitor messages (translatable). Each can be overridden in the settings.
 */
class Messages {

	/**
	 * Message keys, in settings order.
	 */
	const KEYS = ${phpArray(d.keys, '\t')};

	/**
	 * Reason code => message key, per field type ('any': every type).
	 */
	const REASONS = ${phpArray(d.reasons, '\t')};

	/**
	 * Key for a reason without its own message.
	 */
	const FALLBACK = ${phpStr(d.fallback)};

	/**
	 * Key used instead when the message's placeholder value (the suggestion) is missing.
	 */
	const WITHOUT_SUGGESTION = ${phpArray(d.without, '\t')};

	/**
	 * Old custom-message keys still honoured: old => current.
	 */
	const ALIASES = ${phpArray(d.aliases, '\t')};

	/**
	 * Order in which a blocking reason is chosen for the visitor message.
	 */
	const PRIORITY = ${phpArray(d.priority, '\t')};

	/**
	 * Default visitor messages by message key.
	 *
	 * @return array
	 */
	public static function defaults() {
		return array(
${defaults}
		);
	}

	/**
	 * Message key for a field type + reason code.
	 *
	 * @param string $type           email|phone|url.
	 * @param string $reason         Reason code.
	 * @param bool   $has_suggestion Whether a suggested value exists (typo).
	 * @return string
	 */
	public static function key_for( $type, $reason, $has_suggestion = true ) {
		$key = self::REASONS[ $type ][ $reason ] ?? self::REASONS['any'][ $reason ] ?? self::FALLBACK;
		if ( ! $has_suggestion && isset( self::WITHOUT_SUGGESTION[ $key ] ) ) {
			return self::WITHOUT_SUGGESTION[ $key ];
		}
		return $key;
	}

	/**
	 * Blocking reasons in message order (stable): typo_suspected first when there is a
	 * suggestion, last when there is none; unknown codes after the listed ones.
	 *
	 * @param string[] $reasons        Reason codes.
	 * @param bool     $has_suggestion Whether a suggested value exists.
	 * @return string[]
	 */
	public static function order( array $reasons, $has_suggestion ) {
		$ranked = array();
		foreach ( array_values( $reasons ) as $i => $reason ) {
			$rank = array_search( $reason, self::PRIORITY, true );
			if ( 'typo_suspected' === $reason && ! $has_suggestion ) {
				$rank = count( self::PRIORITY ) + 1;
			} elseif ( false === $rank ) {
				$rank = count( self::PRIORITY );
			}
			$ranked[] = array( $rank, $i, $reason );
		}
		sort( $ranked );
		return array_column( $ranked, 2 );
	}

	/**
	 * The admin's custom texts by message key (old keys mapped to current ones).
	 *
	 * @return array
	 */
	public static function custom() {
		$out = array();
		foreach ( (array) Options::get( 'messages' ) as $key => $text ) {
			if ( ! is_string( $text ) || '' === $text ) {
				continue;
			}
			if ( isset( self::ALIASES[ $key ] ) ) {
				$out += array( self::ALIASES[ $key ] => $text );
			} else {
				$out[ $key ] = $text;
			}
		}
		return $out;
	}

	/**
	 * Visitor message for a blocking reason, custom text first.
	 *
	 * @param string      $type       Field type.
	 * @param string      $reason     Reason code.
	 * @param string|null $suggestion Suggested full value (typo), or null.
	 * @return string
	 */
	public static function visitor( $type, $reason, $suggestion = null ) {
		$has      = null !== $suggestion && '' !== $suggestion;
		$key      = self::key_for( $type, $reason, $has );
		$custom   = self::custom();
		$defaults = self::defaults();
		$text     = $custom[ $key ] ?? $defaults[ $key ] ?? $defaults[ self::FALLBACK ];
		if ( $has ) {
			$text = str_replace( '{suggestion}', $suggestion, $text );
		}
		/**
		 * Filters the message shown to the visitor for a blocked field.
		 *
		 * @param string      $text       Message.
		 * @param string      $type       email|phone|url.
		 * @param string      $reason     Reason code.
		 * @param string|null $suggestion Suggested value.
		 */
		return (string) apply_filters( 'formguard_visitor_message', $text, $type, $reason, $suggestion );
	}

	/**
	 * All visitor messages (effective), for the browser script config.
	 *
	 * @return array
	 */
	public static function all_visitor() {
		return array_merge( self::defaults(), array_intersect_key( self::custom(), array_flip( self::KEYS ) ) );
	}
}
`;
}

// ------------------------------------------------------------------ gettext .po / .mo

const poStr = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';

function poHeader(lang) {
  return [
    'Project-Id-Version: FormGuard',
    'Last-Translator: FormGuard <https://formguard.org>',
    'Language-Team: FormGuard <https://formguard.org>',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    `Language: ${WP_LOCALES[lang]}`,
    `Plural-Forms: ${PLURALS[lang]}`,
    'X-Domain: formguard',
  ].map((l) => l + '\n').join('');
}

export function po(d, lang) {
  const out = [
    `# ${HEADER}`,
    '# Admin strings: edit open/wordpress/i18n/admin.json, then run the same command.',
    `# FormGuard, ${WP_LOCALES[lang]}: the visitor messages and the welcome/connect admin strings;`,
    '# other admin screens stay English until a full translation lands.',
    'msgid ""',
    'msgstr ""',
    ...poHeader(lang).split('\n').filter(Boolean).map((l) => poStr(l + '\n')),
  ];
  for (const k of d.keys) {
    const m = d.messages[k];
    out.push('');
    if (m.translators) out.push(`#. translators: ${m.translators}`);
    out.push(`#: includes/Messages.php (${k})`, `msgid ${poStr(m.en)}`, `msgstr ${poStr(m[lang])}`);
  }
  for (const a of d.admin || []) {
    out.push('');
    if (a.translators) out.push(`#. translators: ${a.translators}`);
    out.push(`#: ${a.ref}`, `msgid ${poStr(a.en)}`, `msgstr ${poStr(a[lang])}`);
  }
  return out.join('\n') + '\n';
}

/** GNU .mo (little endian, no hash table): what WordPress' MO / WP_Translation_File_MO read. */
export function mo(d, lang) {
  const entries = [['', poHeader(lang)], ...d.keys.map((k) => [d.messages[k].en, d.messages[k][lang]]), ...(d.admin || []).map((a) => [a.en, a[lang]])]
    .map(([a, b]) => [Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')])
    .sort((x, y) => Buffer.compare(x[0], y[0]));
  const n = entries.length;
  const origTab = 28, transTab = origTab + 8 * n, dataStart = transTab + 8 * n;
  const head = Buffer.alloc(dataStart);
  head.writeUInt32LE(0x950412de, 0);
  head.writeUInt32LE(0, 4);
  head.writeUInt32LE(n, 8);
  head.writeUInt32LE(origTab, 12);
  head.writeUInt32LE(transTab, 16);
  head.writeUInt32LE(0, 20);
  head.writeUInt32LE(dataStart, 24);
  const data = [];
  let off = dataStart;
  const put = (buf, tab, i) => {
    head.writeUInt32LE(buf.length, tab + 8 * i);
    head.writeUInt32LE(off, tab + 8 * i + 4);
    data.push(buf, Buffer.from([0]));
    off += buf.length + 1;
  };
  entries.forEach(([o], i) => put(o, origTab, i));
  entries.forEach(([, t], i) => put(t, transTab, i));
  return Buffer.concat([head, ...data]);
}

// ------------------------------------------------------------------ main

export function outputs(d) {
  const files = {
    'open/widget/src/generated/messages.ts': widgetTs(d),
    ...Object.fromEntries(d.langs.filter((l) => l !== 'en').map((l) => [`open/widget/src/generated/messages.${l}.ts`, widgetLangTs(d, l)])),
    'open/server-sdk/node/src/messages.ts': nodeTs(d),
    'open/server-sdk/python/src/formguard_verify/messages.py': python(d),
    'open/wordpress/formguard/includes/Messages.php': wordpressPhp(d),
  };
  for (const l of d.langs) {
    if (!WP_LOCALES[l]) continue;
    files[`open/wordpress/formguard/languages/formguard-${WP_LOCALES[l]}.po`] = po(d, l);
    files[`open/wordpress/formguard/languages/formguard-${WP_LOCALES[l]}.mo`] = mo(d, l);
  }
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  let d;
  try {
    d = load();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const stale = [];
  for (const [rel, content] of Object.entries(outputs(d))) {
    const path = join(REPO, rel);
    const want = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const have = existsSync(path) ? readFileSync(path) : null;
    if (have && Buffer.compare(have, want) === 0) continue;
    if (check) stale.push(rel);
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, want);
      console.log('wrote ' + relative(process.cwd(), path));
    }
  }
  if (check && stale.length) {
    console.error('Generated message files are out of date (run `node open/spec/gen_messages.mjs`):\n  ' + stale.join('\n  '));
    process.exit(1);
  }
  if (check) console.log('messages: all generated files are up to date');
}
