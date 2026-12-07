// The open lists (open/lists/): disposable domains, free providers, role prefixes, domain typo
// map, top domains. Files are read lazily; a missing file is an empty list.
//
// Ported from open/server-sdk/php/src/Check/Lists.php (all methods).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE } from './here.js';

/** Used for edit-distance typo suggestions when top_domains.txt is missing. */
const FALLBACK_TOP = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com',
  'aol.com', 'live.com', 'msn.com', 'gmx.de', 'web.de', 'yandex.ru', 'mail.ru', 'qq.com',
  '163.com', 'protonmail.com', 'proton.me', 'hotmail.co.uk', 'yahoo.co.uk', 'orange.fr', 'free.fr'];

/**
 * Directory of the lists bundled with this package (copied from open/lists/ at build time).
 * In a repository checkout without a build, falls back to open/lists/ itself.
 */
export function bundledListsDir(): string | null {
  for (const d of [join(HERE, '..', 'lists'), join(HERE, '..', '..', '..', '..', 'lists')]) {
    if (existsSync(join(d, 'free_providers.txt'))) return d;
  }
  return null;
}

let bundled: Lists | null = null;

export class Lists {
  private sets = new Map<string, Set<string>>();
  private typos: Map<string, string> | null = null;
  private top: string[] | null = null;

  private constructor(private readonly dir: string | null) {}

  static fromDirectory(dir: string): Lists {
    return new Lists(dir.replace(/[/\\]+$/, ''));
  }

  /** The lists shipped with the package (shared instance). Empty when none are found. */
  static bundled(): Lists {
    if (!bundled) bundled = new Lists(bundledListsDir());
    return bundled;
  }

  /** In-memory lists (tests, or callers with their own storage). */
  static fromArrays(disposable: string[], free: string[], rolePrefixes: string[],
    typos: Record<string, string> = {}, top: string[] | null = null): Lists {
    const l = new Lists(null);
    l.sets.set('disposable_domains', toSet(disposable));
    l.sets.set('free_providers', toSet(free));
    l.sets.set('role_prefixes', toSet(rolePrefixes));
    l.typos = new Map(Object.entries(typos).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
    l.top = top;
    return l;
  }

  /** True for the domain itself or any parent domain on the list (sub.mailinator.com). */
  isDisposable(domain: string): boolean {
    const set = this.set('disposable_domains');
    let d = domain.toLowerCase();
    for (;;) {
      if (set.has(d)) return true;
      const dot = d.indexOf('.');
      if (dot < 0) return false;
      d = d.slice(dot + 1);
      if (!d.includes('.')) return false; // never match a bare TLD
    }
  }

  isFreeProvider(domain: string): boolean {
    return this.set('free_providers').has(domain.toLowerCase());
  }

  /** Local part (without +tag) equals a role prefix, also ignoring . _ - (no-reply = noreply). */
  isRole(local: string): boolean {
    const set = this.set('role_prefixes');
    let l = local.toLowerCase();
    const plus = l.indexOf('+');
    if (plus > 0) l = l.slice(0, plus);
    if (set.has(l)) return true;
    const squashed = l.replace(/[._-]/g, '');
    return squashed !== l && set.has(squashed);
  }

  /** Intended domain from the typo map, or null. */
  typoMapLookup(domain: string): string | null {
    if (this.typos === null) {
      this.typos = new Map();
      const json = this.read('domain_typos.json');
      try {
        const data: unknown = json === null ? null : JSON.parse(json);
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          for (const [k, v] of Object.entries(data)) {
            if (typeof v === 'string') this.typos.set(k.toLowerCase(), v.toLowerCase());
          }
        }
      } catch {
        /* invalid JSON = empty map */
      }
    }
    return this.typos.get(domain.toLowerCase()) ?? null;
  }

  topDomains(): string[] {
    if (this.top === null) {
      const lines = this.lines('top_domains.txt');
      this.top = lines.length ? lines : FALLBACK_TOP;
    }
    return this.top;
  }

  private set(name: string): Set<string> {
    let s = this.sets.get(name);
    if (!s) {
      s = toSet(this.lines(name + '.txt'));
      this.sets.set(name, s);
    }
    return s;
  }

  private lines(file: string): string[] {
    const raw = this.read(file);
    if (raw === null) return [];
    const out: string[] = [];
    for (let line of raw.split(/\r\n|\n|\r/)) {
      line = line.trim();
      if (line !== '' && line[0] !== '#') out.push(line);
    }
    return out;
  }

  private read(file: string): string | null {
    if (this.dir === null) return null;
    try {
      return readFileSync(join(this.dir, file), 'utf8');
    } catch {
      return null;
    }
  }
}

function toSet(items: string[]): Set<string> {
  const s = new Set<string>();
  for (const i of items) {
    const v = String(i).trim().toLowerCase();
    if (v !== '') s.add(v);
  }
  return s;
}
