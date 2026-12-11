import { resolve4 } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

export function isPublicIPv4(address) {
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && [0, 168].includes(b))
    || (a === 100 && b >= 64 && b <= 127) || (a === 198 && [18, 19, 51].includes(b)) || (a === 203 && b === 0));
}

// Pin each connection to a validated public address. Redirects are independently
// validated, preventing URLs supplied by scraped content from reaching the LAN.
export async function publicFetch(input, { headers = {}, redirects = 3, maxBytes = 1048576 } = {}) {
  const url = new URL(input);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || (url.port && !['80', '443'].includes(url.port))) throw new Error('Only public HTTP(S) pages on standard ports are supported.');
  let dnsTimer;
  const addresses = isIP(url.hostname) ? [url.hostname] : await Promise.race([
    resolve4(url.hostname), new Promise((_, reject) => { dnsTimer = setTimeout(() => reject(new Error('DNS lookup timed out.')), 5000); }),
  ]).finally(() => clearTimeout(dnsTimer));
  if (!addresses.length || !addresses.every(isPublicIPv4)) throw new Error('Private or unsupported network address blocked.');
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      headers: { 'User-Agent': 'LegionLeadResearch/1.0', Accept: 'text/html,text/plain;q=0.9', ...headers },
      autoSelectFamily: false, lookup: (_host, _options, callback) => callback(null, addresses[0], 4),
    }, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        if (!redirects) return reject(new Error('Too many redirects.'));
        publicFetch(new URL(response.headers.location, url), { headers, redirects: redirects - 1, maxBytes }).then(resolve, reject);
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > maxBytes) { response.destroy(new Error('Page exceeded the download limit.')); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text: Buffer.concat(chunks).toString('utf8'), url: url.href }));
      response.on('error', reject);
    });
    const timer = setTimeout(() => request.destroy(new Error('Public page fetch timed out.')), 15000);
    request.on('close', () => clearTimeout(timer));
    request.on('error', reject);
  });
}
