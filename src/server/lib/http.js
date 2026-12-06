// HTTP plumbing: ApiError, declarative router, body reading, cookies, JSON responses.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { validate } from './validate.js';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = undefined; // extra response headers (Retry-After, Allow)
  }
  withHeaders(h) { this.headers = h; return this; }
}
export const E = {
  badRequest: (m = 'Bad request.', d) => new ApiError(400, 'bad_request', m, d),
  unauth: (m = 'Sign in first.') => new ApiError(401, 'unauthenticated', m),
  forbidden: (m = 'You are not allowed to do that.', code = 'forbidden') => new ApiError(403, code, m),
  notFound: (m = 'Not found.') => new ApiError(404, 'not_found', m),
  conflict: (m, code = 'conflict') => new ApiError(409, code, m),
  big: () => new ApiError(413, 'payload_too_large', 'That request is too large.'),
  notAvailable: (m) => new ApiError(501, 'not_available', m),
};

export function sendJson(res, status, obj, extra = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(body);
}

// Big read-only lists (official items, races, the builder reference...). Sent with an ETag made from the body, so a page that asks
// again gets a tiny "304 unchanged" instead of the whole list, and compressed when the browser accepts gzip. "private, no-cache"
// means the browser must ask every time, so a changed list can never be shown stale, and a shared cache never keeps it.
const gzipped = new Map(); // etag -> compressed body, newest 16
export const etagList = (h) => String(h || '').split(',').map((x) => x.trim().replace(/^W\//, '')).filter(Boolean);
export function sendJsonRevalidated(req, res, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  const hash = crypto.createHash('sha1').update(body).digest('base64url');
  const gz = body.length >= 1024 && /(^|[\s,])gzip(\s*;|\s*,|\s*$)/i.test(String(req.headers['accept-encoding'] || ''));
  const etag = `"${hash}${gz ? '-gzip' : ''}"`;
  const base = { ETag: etag, 'Cache-Control': 'private, no-cache', Vary: 'Accept-Encoding, Cookie' };
  const inm = etagList(req.headers['if-none-match']);
  if (inm.includes('*') || inm.includes(etag)) { res.writeHead(304, base); return res.end(); }
  let data = body;
  if (gz) {
    data = gzipped.get(etag);
    if (!data) { data = zlib.gzipSync(body, { level: 6 }); gzipped.set(etag, data); if (gzipped.size > 16) gzipped.delete(gzipped.keys().next().value); }
  }
  res.writeHead(200, { ...base, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  res.end(data);
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) { req.resume(); return reject(E.big()); }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(E.big()); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ---------- router ----------
const AUTH_LEVELS = new Set(['guest', 'user', 'staff', 'mod', 'editor', 'admin']);

export class Router {
  constructor() { this.routes = []; }

  // route(method, '/api/games/:id', { auth, schema?, limit?, raw?, sse? }, handler)
  add(method, path, opts, handler) {
    if (!opts || !AUTH_LEVELS.has(opts.auth)) throw new Error(`route ${method} ${path} must declare auth`);
    const keys = [];
    const rx = new RegExp('^' + path.replace(/:[a-zA-Z]+/g, (m) => { keys.push(m.slice(1)); return '([^/]+)'; }) + '/?$');
    this.routes.push({ method, path, rx, keys, opts, handler });
  }
  get(p, o, h) { this.add('GET', p, o, h); }
  post(p, o, h) { this.add('POST', p, o, h); }
  put(p, o, h) { this.add('PUT', p, o, h); }
  patch(p, o, h) { this.add('PATCH', p, o, h); }
  del(p, o, h) { this.add('DELETE', p, o, h); }

  match(method, pathname) {
    let pathHit = false;
    for (const r of this.routes) {
      const m = r.rx.exec(pathname);
      if (!m) continue;
      pathHit = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => { try { params[k] = decodeURIComponent(m[i + 1]); } catch { params[k] = m[i + 1]; } });
      return { route: r, params };
    }
    return { route: null, pathHit };
  }
  allowed(pathname) { return [...new Set(this.routes.filter((r) => r.rx.test(pathname)).map((r) => r.method))]; }
}

export const DEFAULT_LIMIT = 256 * 1024;

// Parse the request body per route options and validate it. Returns the cleaned body.
export async function parseBody(req, opts) {
  const method = req.method;
  if (method === 'GET' || method === 'HEAD' || method === 'DELETE') {
    // DELETE may carry a small JSON body in a few endpoints (confirm flags); tolerate empty.
    if (!(req.headers['content-length'] > 0)) return opts.schema ? validate(opts.schema, {}) : {};
  }
  const limit = opts.limit || DEFAULT_LIMIT;
  const buf = await readBody(req, limit);
  const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (opts.raw && (ct.startsWith('image/') || ct.startsWith('video/') || ct.startsWith('audio/'))) return { __raw: buf, contentType: ct, filename: String(req.headers['x-filename'] || '').slice(0, 120) };
  if (buf.length === 0) return opts.schema ? validate(opts.schema, {}) : {};
  if (ct !== 'application/json') throw new ApiError(415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json.');
  let json;
  try { json = JSON.parse(buf.toString('utf8')); } catch { throw E.badRequest('The request body is not valid JSON.'); }
  if (opts.schema) return validate(opts.schema, json);
  return json;
}

export function validateQuery(schema, q) {
  return validate(schema, q);
}
