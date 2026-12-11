import http from 'node:http';
import https from 'node:https';
import { HttpError } from './util.js';

/**
 * HTTP client for a Sellbird dashboard (integrations/sellbird).
 *
 * Sellbird answers only to a loopback Host header and a bearer token. Locally
 * SELLBIRD_URL is http://127.0.0.1:5565 and the Host is that. From another
 * container (production), point SELLBIRD_URL at the service and set
 * SELLBIRD_HOST_HEADER=127.0.0.1:5555: node:http lets us send it, fetch does not.
 */

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;

export function sellbirdConfig(env = process.env) {
  const url = new URL(String(env.SELLBIRD_URL || 'http://127.0.0.1:5565').trim());
  const hostHeader = String(env.SELLBIRD_HOST_HEADER || '').trim()
    || (LOOPBACK.test(url.hostname) ? url.host : '127.0.0.1:5555');
  return {
    url,
    hostHeader,
    token: String(env.SELLBIRD_TOKEN || '').trim(),
    dashboardUrl: String(env.SELLBIRD_DASHBOARD_URL || url.origin).trim(),
  };
}

export function sellbirdConfigured(env = process.env) {
  return Boolean(String(env.SELLBIRD_TOKEN || '').trim());
}

const NOT_RUNNING = 'Sellbird is not reachable. Start it with: docker compose -f integrations/sellbird/compose.yml up -d';

function messageFrom(body, status) {
  if (body && typeof body === 'object') {
    return String(body.message || body.error || body.detail || '').slice(0, 300) || `Sellbird answered ${status}.`;
  }
  return `Sellbird answered ${status}.`;
}

export function sellbirdRequest(method, path, { body, timeoutMs = 20000, env = process.env } = {}) {
  const cfg = sellbirdConfig(env);
  if (!cfg.token) {
    return Promise.reject(new HttpError(503, 'Sellbird is not connected. Set SELLBIRD_TOKEN (see integrations/sellbird/README.md).'));
  }
  const payload = body === undefined ? null : JSON.stringify(body);
  const lib = cfg.url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const req = lib.request({
      protocol: cfg.url.protocol,
      hostname: cfg.url.hostname,
      port: cfg.url.port || (cfg.url.protocol === 'https:' ? 443 : 80),
      method,
      path,
      timeout: timeoutMs,
      headers: {
        Host: cfg.hostHeader,
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = null; }
        const status = res.statusCode || 0;
        if (status === 401 || status === 403) {
          return reject(new HttpError(502, 'Sellbird refused the token. Copy data/dashboard-token from the Sellbird volume into SELLBIRD_TOKEN.'));
        }
        if (status >= 400) {
          return reject(new HttpError(status >= 500 ? 502 : status, messageFrom(parsed, status)));
        }
        if (parsed === null) return reject(new HttpError(502, 'Sellbird sent something that is not JSON. Is SELLBIRD_URL pointing at Sellbird?'));
        resolve(parsed);
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (err) => reject(new HttpError(503, err.code === 'ETIMEDOUT' ? 'Sellbird took too long to answer.' : NOT_RUNNING)));
    if (payload) req.write(payload);
    req.end();
  });
}

export const sellbird = {
  get: (path, opts) => sellbirdRequest('GET', path, opts),
  post: (path, body, opts = {}) => sellbirdRequest('POST', path, { ...opts, body: body ?? {} }),
};
