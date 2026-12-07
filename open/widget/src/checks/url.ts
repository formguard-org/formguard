// Local URL syntax check (spec §7). Bare domains ("example.org/about") are accepted by
// assuming https://. Special-use / internal-only names (localhost, .local, .internal, .lan,
// .home.arpa, .localdomain) are private_address, as in the server SDKs and the API; private IP
// literals, reachability and parking are left to the API.
import { pyTrim } from '../spec';
import { toAsciiDomain } from '../idna';

const KNOWN_SCHEMES = /^(javascript|data|vbscript|file|mailto|tel|ftp|ftps|sftp|ssh|ws|wss|blob|about|chrome|intent|sms|skype|whatsapp):/i;

export function checkUrlLocal(raw: string): string[] {
  const s = pyTrim(raw);
  if (!s) return [];
  if (/\s/.test(s)) return ['syntax'];
  let withScheme = s;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (!/^https?:\/\//i.test(s)) return ['unsupported_scheme'];
  } else if (KNOWN_SCHEMES.test(s)) {
    return ['unsupported_scheme'];
  } else {
    withScheme = 'https://' + s.replace(/^\/\//, '');
  }
  let host: string;
  try {
    host = new URL(withScheme).hostname;
  } catch {
    return ['syntax'];
  }
  if (/^\[.*\]$/.test(host) || /^\d+(\.\d+){3}$/.test(host)) return []; // IP literal: API decides
  const ascii = toAsciiDomain(host.replace(/\.$/, ''));
  if (!ascii) return ['syntax'];
  if (/^localhost$|\.(?:localhost|local|internal|lan|home\.arpa|localdomain)$/.test(ascii)) return ['private_address'];
  const labels = ascii.split('.');
  const tld = labels[labels.length - 1];
  if (labels.length < 2 || !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) return ['syntax'];
  return [];
}
