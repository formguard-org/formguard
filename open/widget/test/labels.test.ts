// @vitest-environment happy-dom
// The lazy field-label table (src/lazy/labels.ts): every stem of every language, real labels as
// forms write them, and the false positives the table must not produce (survey problem 5).
import { describe, it, expect, beforeEach } from 'vitest';
import { ROWS, match } from '../src/lazy/labels';
import { classify, explain, setLabels, wantsLabels } from '../src/detect';

const COLS: [number, string][] = [[1, 'phone'], [2, 'email'], [3, 'url'], [4, 'name']];

describe('label table: every stem of every language matches its own column', () => {
  for (const row of ROWS) {
    it(row[0], () => {
      for (const [col, type] of COLS) {
        for (const stem of row[col].split('|')) {
          const word = stem.replace(/\$$/, '');
          // a label as the descriptor writes it: lower case, separators as '-'
          expect([stem, match(word)]).toEqual([stem, type]);
          expect([stem, match('field-' + word + '-1')]).toEqual([stem, type]);
        }
      }
    });
  }
  it('47 languages, every one with all five columns filled', () => {
    expect(ROWS.length).toBe(47);
    for (const r of ROWS) for (let c = 1; c < 6; c++) expect([r[0], c, r[c].length > 0]).toEqual([r[0], c, true]);
    expect(new Set(ROWS.map((r) => r[0])).size).toBe(ROWS.length);
  });
});

describe('label table: real labels', () => {
  const cases: [string, string | null][] = [
    // phone
    ['telefonnummer', 'phone'], ['numéro-de-téléphone', 'phone'], ['número-de-teléfono', 'phone'], ['numero-di-cellulare', 'phone'],
    ['telefone', 'phone'], ['numer-telefonu', 'phone'], ['telefonní-číslo', 'phone'], ['telefonszám', 'phone'],
    ['номер-телефона', 'phone'], ['телефон', 'phone'], ['τηλέφωνο', 'phone'], ['puhelinnumero', 'phone'],
    ['telefonnummer*', 'phone'], ['nomor-telepon', 'phone'], ['số-điện-thoại', 'phone'], ['رقم-الهاتف', 'phone'],
    ['شماره-تلفن', 'phone'], ['מספר-טלפון', 'phone'], ['फ़ोन-नंबर', 'phone'], ['电话号码', 'phone'], ['電話番号', 'phone'],
    ['携帯電話', 'phone'], ['전화번호', 'phone'], ['เบอร์โทรศัพท์', 'phone'], ['cep-telefonu', 'phone'],
    // email
    ['adresse-e-mail', 'email'], ['correo-electrónico', 'email'], ['adres-e-mail', 'email'], ['электронная-почта', 'email'],
    ['البريد-الإلكتروني', 'email'], ['电子邮件', 'email'], ['メールアドレス', 'email'], ['이메일', 'email'], ['sähköposti', 'email'],
    ['e-posta', 'email'], ['ηλεκτρονικό-ταχυδρομείο', 'email'],
    // website
    ['site-web', 'url'], ['sitio-web', 'url'], ['strona-internetowa', 'url'], ['веб-сайт', 'url'], ['网站', 'url'], ['ウェブサイト', 'url'],
    ['웹사이트', 'url'], ['webseite', 'url'], ['verkkosivusto', 'url'],
    // names: recognised, then never checked
    ['vorname', 'name'], ['achternaam', 'name'], ['prénom', 'name'], ['apellidos', 'name'], ['имя', 'name'], ['фамилия', 'name'],
    ['姓名', 'name'], ['氏名', 'name'], ['이름', 'name'], ['nazwisko', 'name'],
    // false positives (survey problem 5): fax is not a phone; company / user names are not names
    ['fax', null], ['faxnummer', null], ['numéro-de-fax', null], ['telefax', null], ['факс', null], ['传真', null], ['ファックス', null], ['팩스', null],
    ['company-name', null], ['bedrijfsnaam', null], ['firmenname', null], ['nom-de-la-société', null], ['nombre-de-la-empresa', null],
    ['username', null], ['user-name', null], ['benutzername', null], ['gebruikersnaam', null], ['nom-d-utilisateur', null],
    ['nombre-de-usuario', null], ['имя-пользователя', null], ['用户名', null], ['ユーザー名', null], ['회사명', null],
    ['tx-powermail-pi1-field-hp powermail-hp-66 diese-feld-nicht-ausfüllen!', null], // TYPO3 honeypot
    ['nomor-hp', 'phone'],
    ['s site-search buscar…', null], // a search box (iedbarcelona.es)
    ['position', null], ['hotel', null], ['message', null], ['subject', null], ['nachricht', null], ['bericht', null],
  ];
  for (const [d, want] of cases) it(`${d} -> ${want}`, () => expect(match(d)).toBe(want));
});

describe('detect.ts with the table loaded', () => {
  const field = (html: string): HTMLInputElement => {
    document.body.innerHTML = `<form>${html}</form>`;
    return document.querySelector('[data-t]') as HTMLInputElement;
  };
  beforeEach(() => {
    document.documentElement.lang = '';
    setLabels(null as never);
  });

  it('asks for the table only for an unrecognised visible text field on a non-English page or with a non-ASCII label', () => {
    document.documentElement.lang = 'ja';
    expect(wantsLabels(field('<label for="f">電話番号</label><input data-t id="f" name="field_3">'))).toBe(true);
    document.documentElement.lang = 'en';
    expect(wantsLabels(field('<label for="f">Comments</label><input data-t id="f" name="field_3">'))).toBe(false);
    expect(wantsLabels(field('<label for="f">Τηλέφωνο</label><input data-t id="f" name="field_3">'))).toBe(true);
    expect(wantsLabels(field('<input data-t type="email" name="x">'))).toBe(false); // already known
  });

  it('a phone label in Japanese becomes a phone field (with the 6-20 digit shape check); a name label is never checked', () => {
    setLabels(match);
    expect(classify(field('<label for="f">電話番号</label><input data-t id="f" name="field_3">'))).toBe('phone');
    expect(explain(field('<label for="f">電話番号</label><input data-t id="f" name="field_3">'))[1]).toBe('label table');
    expect(classify(field('<label for="f">氏名</label><input data-t id="f" name="field_4">'))).toBe(null);
    expect(classify(field('<label for="f">Електронна пошта</label><input data-t id="f" name="field_5">'))).toBe('email');
    expect(classify(field('<label for="f">Факс</label><input data-t id="f" name="field_6">'))).toBe(null);
  });
});
