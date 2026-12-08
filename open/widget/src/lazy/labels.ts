// Lazy chunk `labels`: field-label words in 47 languages, for text inputs that have no type or
// autocomplete hint and whose label the core's own stems (detect.ts) do not cover. Loaded only
// when such a field exists on a page that is not declared English or has a non-ASCII label
// (detect.ts wantsLabels()). The core stays under its size gate; this file is the global part.
//
// Languages: the W3Techs content-language ranking (w3techs.com/technologies/overview/content_language,
// read 2026-12-08: the top 39 with >= 0.1% of sites) plus the largest by speakers that rank
// lower there (hi, ur, ta, sw, tl/fil, ms) and the co-official Spanish ones (ca, gl, eu).
//
// Source per language: unless a row says otherwise, the words are from the English
// Wiktionary translation tables of "telephone", "mobile phone", "telephone number", "email",
// "website", "surname", "name", "fax", "username" and "company" (en.wiktionary.org/wiki/<entry>,
// read 2026-12-08, CC BY-SA 4.0), normalised the way labels are written on forms: vowel marks
// (Arabic harakat, Hebrew niqqud, stress marks) dropped, spaces as `-` (the descriptor's
// separator), and a stem where the language inflects (telefon -> telefonu, telefonszám, ...).
// Words marked "(+form)" in a row's comment are common form-label variants added by us, not from
// Wiktionary. Every row has a test in test/labels.test.ts.
//
// A bare "site" is not a stem in any row: `site-search` (a search box, iedbarcelona.es in the
// survey rerun) is not a website field.
// Columns: [language, phone, email, url (website), name (a name field: never checked), not
// (fax, company, user name: a phone or name stem next to one of these is not that field)].
// `|` separates stems. A stem matches at the start of a word and may be followed by more letters
// (inflection, compounds), except a stem ending in `$`, which must be a whole word. Rows whose
// language is written without spaces between words (zh, ja, th) or with attached articles and
// prefixes (ar, fa, ur, he) match anywhere in the label.
import type { FieldType } from '../types';

type Row = [string, string, string, string, string, string];

/*! FormGuard label table (formguard.labels): field-label words from the English Wiktionary
 * translation tables (https://en.wiktionary.org, CC BY-SA 4.0,
 * https://creativecommons.org/licenses/by-sa/4.0/), normalised and stemmed by FormGuard. This
 * table is shared under CC BY-SA 4.0 too; the rest of FormGuard is MIT. */
const T: Row[] = [
  // en: Wiktionary entries above
  ['en', 'phone|telephone|mobile|cellphone|cell$|tel$', 'e-mail|email|mail$', 'website|web-site|homepage|url$|web$', 'name$|names$|first-name|last-name|full-name|surname|given-name|family-name|forename', 'fax|company|organi|business|user|login|account|nick|file|domain|product|bank|card|holder|brand|shop|store|event|project|street|city|place|school|pet|ship|reference|contact-person'],
  // nl
  ['nl', 'telefoon|mobiel|gsm$', 'e-mail|email|mail$', 'website|webstek', 'naam$|voornaam|achternaam|familienaam|tussenvoegsel', 'fax|bedrijf|organisatie|gebruiker|maatschappij|straat|plaats|school'],
  // de
  ['de', 'telefon|handy|mobil|natel|rufnummer', 'e-mail|email|mail$', 'website|webseite|homepage|internetseite|internetauftritt', 'name$|vorname|nachname|familienname', 'fax|firma|unternehmen|benutzer|stra|ort$|schule|organisation'],
  // fr
  ['fr', 'téléphone|telephone|portable|mobile|cellulaire|gsm$|natel', 'courriel|e-mail|email|mail$|courrier-électronique', 'site-web|site-internet', 'nom$|prénom|prenom|nom-de-famille|patronyme', 'fax|télécopie|société|societe|entreprise|utilisateur|identifiant|rue|ville|établissement'],
  // es
  ['es', 'teléfono|telefono|móvil|movil|celular', 'correo|e-mail|email', 'sitio|página-web|pagina-web|web$', 'nombre$|nombres$|apellido', 'fax|empresa|compañía|firma|usuario|calle|ciudad|razón-social'],
  // it
  ['it', 'telefono|cellulare|telefonino|natel', 'posta-elettronica|e-mail|email|mail$', 'sito$|sito-web|sito-internet', 'nome$|cognome|nominativo', 'fax|telefax|azienda|società|ditta|utente|via$|città'],
  // pt
  ['pt', 'telefone|celular|telemóvel|telemovel|móvel', 'correio-eletrónico|correio-eletrônico|e-mail|email', 'sítio|sitio|saite|website', 'nome$|apelido|sobrenome|último-nome', 'fax|empresa|companhia|usuário|utilizador|rua$|cidade'],
  // ca
  ['ca', 'telèfon|telefon|mòbil', 'correu|e-mail|email', 'lloc-web|pàgina-web|web$', 'nom$|cognom|llinatge', 'fax|companyia|empresa|usuari|carrer'],
  // gl
  ['gl', 'teléfono|telefono|móbil|mobil', 'correo|e-mail|email', 'sitio-web|web$', 'nome$|apelido', 'fax|empresa|usuario|rúa'],
  // eu: Wiktionary has no "email" entry; "posta elektronikoa" (+form)
  ['eu', 'telefono|mugikor', 'posta-elektroniko|helbide-elektroniko|e-mail|email', 'webgune|web-orri', 'izen$|izena$|abizen', 'fax|enpresa|erabiltzaile'],
  // pl
  ['pl', 'telefon|komórk|komork', 'e-mail|email|mail$|mejl', 'witryn|strona-www|strona-internetow|www$', 'imię$|imie$|nazwisko', 'fax|faks|firm|spółk|użytkownik|login|ulica|miasto'],
  // cs
  ['cs', 'telefon|mobil', 'e-mail|email', 'web$|webov|website', 'jméno$|jmeno$|příjmení|prijmeni', 'fax|firm|společnost|uživatel|ulice|město'],
  // sk
  ['sk', 'telefón|telefon|mobil', 'e-mail|email', 'web$|webov|websídlo|weblokalit', 'meno$|priezvisko', 'fax|firm|spoločnosť|používateľ|ulica|mesto'],
  // hu
  ['hu', 'telefon|mobil|távbeszélő', 'e-mail|email|ímél', 'honlap|webhely|weboldal|weblap', 'név$|neve$|vezetéknév|keresztnév|családnév', 'fax|cég|társaság|felhasználó|utca|város'],
  // ro
  ['ro', 'telefon|mobil|celular', 'e-mail|email', 'site-web|site-internet', 'nume$|prenume|nume-de-familie', 'fax|firm|companie|societate|utilizator|strad'],
  // hr: Serbo-Croatian entries (Latin)
  ['hr', 'telefon|mobitel|mobiln|mobilan', 'e-pošt|e-mail|email', 'web-lokacij|web-mjest|web-stranic|web-sajt', 'ime$|prezime', 'fax|faks|tvrtk|poduzeć|korisnič|ulica|grad$'],
  // sr: Serbo-Croatian entries, Cyrillic and Latin
  ['sr', 'телефон|мобил|telefon|mobiln|mobilan', 'е-пошт|e-pošt|e-mail|email|имејл', 'веб-сајт|веб-страниц|веб-локациј|web-sajt|web-stranic|sajt$', 'име$|презиме|ime$|prezime', 'факс|fax|faks|фирм|предузећ|кориснич|firm|preduzeć|korisnič'],
  // sl
  ['sl', 'telefon|mobiln|prenosni-telefon', 'elektronsk|e-pošt|e-mail|email', 'spletn|spletšč', 'ime$|priimek', 'fax|faks|podjetj|uporabniš|ulica'],
  // bg
  ['bg', 'телефон|мобил|мобифон|gsm$', 'имейл|електронна-пощ|e-mail|email', 'уебсайт|уеб-сайт|сайт', 'име$|имена$|фамили|фамилно', 'факс|фирм|компани|потребител'],
  // ru
  ['ru', 'телефон|мобил|сотов', 'имейл|мейл|электронн|почт|e-mail|email', 'веб-сайт|сайт|веб-страниц', 'имя|имени|фамили|отчеств|фио$', 'факс|компани|фирм|организац|пользовател|логин|учётн|улиц|город'],
  // uk: "пошта" (+form)
  ['uk', 'телефон|мобіл|стільник', 'імейл|мейл|електронн|пошт|e-mail|email', 'веб-сайт|сайт|веб-сторінк', 'ім\'я|ім’я|імені|прізвищ', 'факс|компані|фірм|користувач|логін|вулиц'],
  // el
  ['el', 'τηλέφων|τηλεφών|τηλεφων|κινητ', 'ηλεκτρονικ|e-mail|email', 'ιστότοπ|ιστοχώρ|ιστοσελίδ', 'όνομα|ονομα|επώνυμ|επωνυμ|επίθετ', 'φαξ|εταιρ|χρήστ|χρηστ'],
  // lt: "el. paštas" (+form)
  ['lt', 'telefon|mobil', 'elektronin|el-pašt|e-pašt|e-mail|email', 'svetain|tinklalap', 'vardas$|pavard', 'fax|faks|įmon|vartotoj|gatv'],
  // lv
  ['lv', 'telefon|tālruņ|mobil', 'e-past|e-mail|email', 'vietne|tīmekļa-vietn|mājaslap', 'vārds$|uzvārd', 'fakss|fax|uzņēmum|lietotāj|iela'],
  // et
  ['et', 'telefon|mobiil', 'e-post|e-kiri|meil|e-mail|email', 'veebisait|veebileh|koduleh', 'nimi$|eesnimi|perekonnanimi', 'faks|fax|ettevõt|kasutaj|tänav'],
  // fi
  ['fi', 'puhelin|matkapuhelin|kännykä', 'sähköposti|s-posti|sposti|meili|e-mail|email', 'verkkosivu|sivusto|kotisivu|nettisivu|www-sivu', 'nimi$|etunimi|sukunimi|nimesi$', 'faksi|fax|yritys|yhtiö|käyttäjä|katu'],
  // sv
  ['sv', 'telefon|mobil', 'e-post|mejl|mail$|e-mail|email', 'webbplats|hemsida|webbsajt|sajt$', 'namn$|förnamn|efternamn|familjenamn', 'fax|företag|firma|användar|gata'],
  // nb (also no, nn)
  ['nb', 'telefon|mobil', 'e-post|e-mail|email', 'nettside|hjemmeside|heimeside|nettsted', 'navn$|fornavn|etternavn|familienavn', 'faks|fax|firma|bedrift|brukernavn|bruker|gate'],
  // da
  ['da', 'telefon|mobil', 'e-mail|email|e-post', 'websted|hjemmeside|website', 'navn$|fornavn|efternavn|familienavn', 'fax|telefax|firma|virksomhed|brugernavn|bruger|vej$|gade'],
  // tr: "ad", "adınız" (+form)
  ['tr', 'telefon|cep$|gsm$', 'e-posta|eposta|elektronik-posta|e-mail|email', 'web-site|websitesi|internet-site', 'ad$|adı$|adınız|soyad|isim$|isminiz', 'faks|fax|firma|şirket|kurum|kullanıcı|sokak|cadde'],
  // id: "nama depan / belakang", "no. HP" (+form); a bare "hp" is not a stem: it is the honeypot
  // name of TYPO3 powermail (`field][__hp]`, survey rerun 2026-12-08)
  ['id', 'telepon|telefon|ponsel|no-hp|nomor-hp|nomor-wa', 'surel|posel|surat-elektronik|e-mail|email', 'situs|laman|website', 'nama$|nama-lengkap|nama-depan|nama-belakang|marga', 'faks|fax|perusahaan|pengguna|jalan'],
  // ms
  ['ms', 'telefon|bimbit', 'e-mel|emel|e-mail|email', 'laman|tapak-web|tapak-sesawang|sesawang', 'nama$|nama-penuh|nama-keluarga', 'faks|fax|syarikat|pengguna|jalan'],
  // tl / fil
  ['tl', 'telepono|selepono|selpon|cellphone', 'e-mail|email', 'websayt|website', 'pangalan|apelyido', 'fax|kumpanya|bansag'],
  // sw: "barua pepe" (+form)
  ['sw', 'simu$|rununu', 'barua-pepe|e-mail|email', 'tovuti', 'jina$|jina-la-ukoo|jina-kamili', 'faksi|fax|kampuni|jina-la-mtumiaji'],
  // vi
  ['vi', 'điện-thoại|di-động|số-điện', 'thư-điện-tử|e-mail|email', 'trang-web|trang-mạng|website', 'tên$|họ$|họ-tên|họ-và-tên', 'fax|công-ty|tên-đăng-nhập|người-dùng|đường'],
  // ar (matches anywhere: attached article ال)
  ['ar', 'هاتف|تلفون|جوال|موبايل', 'بريد|ايميل|إيميل', 'موقع-ويب|الموقع-الإلكتروني', 'اسم|اللقب|العائلة', 'فاكس|شركة|مستخدم'],
  // fa
  ['fa', 'تلفن|تیلفون|موبایل|همراه|گوشی', 'ایمیل|پست-الکترونیک', 'وبگاه|تارنما|وبسایت|وب‌سایت|سایت', 'نام|فامیل', 'فاکس|دورنگار|شرکت|کاربر|ثبت'],
  // he
  ['he', 'טלפון|נייד|סלולר', 'דואר-אלקטרוני|דוא"ל|דוא״ל|אימייל', 'אתר', 'שם', 'פקס|חברה|משתמש'],
  // ur
  ['ur', 'فون|ہاتف|موبائل|موبائیل', 'ای-میل|ایمیل|برقی-ڈاک', 'ویب-سائٹ|ویبسائٹ|ویب-گاہ', 'نام', 'فیکس|کمپنی|صارف'],
  // hi (both nukta spellings)
  ['hi', 'फ़ोन|फ़ोन|फोन|दूरभाष|मोबाइल', 'ईमेल|ई-मेल|ई-पत्र', 'वेबसाइट|जालस्थल', 'नाम', 'फ़ैक्स|फैक्स|कंपनी|उपयोगकर्ता'],
  // bn
  ['bn', 'ফোন|মোবাইল|দূরভাষ', 'ইমেইল|ই-মেইল', 'ওয়েবসাইট', 'নাম', 'ফ্যাক্স|কোম্পানি'],
  // ta
  ['ta', 'தொலைபேசி|கைப்பேசி|அலைப்பேசி|மொபைல்|ஃபோன்', 'மின்னஞ்சல்', 'வலைத்தளம்|இணையதளம்', 'பெயர்', 'நிறுவன'],
  // th
  ['th', 'โทรศัพท์|มือถือ|เบอร์โทร', 'อีเมล|ไปรษณีย์อิเล็กทรอนิกส์', 'เว็บไซต์', 'ชื่อ|นามสกุล', 'แฟกซ์|แฟ็กซ์|โทรสาร|บริษัท|ผู้ใช้'],
  // zh-Hans: "邮箱" (+form), "公司" (+form)
  ['zh-Hans', '电话|手机', '电子邮件|电邮|邮箱', '网站|网址', '姓名|名字|姓氏', '传真|公司|企业|用户'],
  // zh-Hant
  ['zh-Hant', '電話|手機', '電子郵件|電郵|郵箱|信箱', '網站|網址', '姓名|名字|姓氏', '傳真|公司|企業|用戶|使用者'],
  // ja: "ホームページ" (+form)
  ['ja', '電話|携帯|モバイル', 'メール|電子メール', 'ウェブサイト|ホームページ|サイト', '名前|氏名|姓$|名字|苗字|フリガナ', 'ファックス|ファクシミリ|会社|企業|ユーザー|ログイン'],
  // ko: "홈페이지" (+form)
  ['ko', '전화|휴대폰|핸드폰|모바일|셀폰', '이메일|전자우편|전자메일|메일', '웹사이트|홈페이지|사이트', '이름|성명|성함', '팩스|회사|기업|사용자|로그인'],
];

/** Languages whose rows match anywhere in a label (no word boundaries to rely on). */
const ANYWHERE = /^(zh|ja|th|ar|fa|ur|he|hi|bn|ta)/;

/** Exposed for tests: the rows (language, phone, email, url, name, not). */
export const ROWS = T;

const B = '[^\\p{L}\\p{M}\\p{N}]';
// fax words in the `not` column: the only words that stop a phone match
const FAXY = /fa[xk]|\u0444\u0430\u043a\u0441|\u03c6\u03b1\u03be|\u0641\u0627[\u06a9\u0643]\u0633|\u0641\u06cc\u06a9\u0633|\u05e4\u05e7\u05e1|\u0948\u0915\u094d\u0938|\u09cd\u09af\u09be\u0995|\u0e41\u0e1f|\u0e42\u0e17\u0e23\u0e2a\u0e32\u0e23|\u4f20\u771f|\u50b3\u771f|\u30d5\u30a1|\ud329\uc2a4|\u062f\u0648\u0631\u0646\u06af\u0627\u0631|t\u00e9l\u00e9copie/;
function re(col: number, only?: RegExp): RegExp {
  const parts: string[] = [];
  for (const row of T) {
    for (const stem of row[col].split('|')) {
      if (only && !only.test(stem)) continue;
      const s = stem.replace(/\$$/, '');
      parts.push(ANYWHERE.test(row[0]) ? s : '(?:^|' + B + ')' + s + (stem.endsWith('$') ? '(?=' + B + '|$)' : ''));
    }
  }
  return new RegExp(parts.join('|'), 'u');
}

const [PHONE, EMAIL, URL_, NAME, NOT] = [1, 2, 3, 4, 5].map((c) => re(c));
const FAX = re(5, FAXY);

/**
 * A normalised descriptor (detect.ts descriptor()) -> field type, 'name', or null. A fax word
 * stops a phone match; a company / user-name / other word stops a name match ("company name",
 * "username").
 */
export function match(d: string): FieldType | 'name' | null {
  if (EMAIL.test(d)) return 'email';
  if (PHONE.test(d)) return FAX.test(d) ? null : 'phone';
  if (URL_.test(d)) return 'url';
  return NAME.test(d) && !NOT.test(d) ? 'name' : null;
}
