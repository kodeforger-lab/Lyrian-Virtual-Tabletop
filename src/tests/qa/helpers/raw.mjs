// Raw HTTP/1.1 over a TCP socket so tests control the exact bytes (no URL normalisation, odd headers, chunked bodies).
import { connect } from 'node:net';

export function rawRequest(port, bytes, { timeoutMs = 5000, readAll = true } = {}) {
  return new Promise((resolve) => {
    const s = connect(port, '127.0.0.1');
    const chunks = [];
    let done = false;
    const finish = (extra = {}) => {
      if (done) return; done = true; clearTimeout(t); s.destroy();
      const buf = Buffer.concat(chunks);
      const text = buf.toString('utf8');
      const m = text.match(/^HTTP\/1\.[01] (\d{3})/);
      const sep = text.indexOf('\r\n\r\n');
      const head = sep >= 0 ? text.slice(0, sep) : text;
      const headers = {};
      head.split('\r\n').slice(1).forEach((l) => { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); });
      resolve({ status: m ? +m[1] : 0, headers, body: sep >= 0 ? text.slice(sep + 4) : '', text, closed: true, ...extra });
    };
    const t = setTimeout(() => finish({ timedOut: true }), timeoutMs);
    s.on('data', (d) => { chunks.push(d); if (!readAll && Buffer.concat(chunks).toString().includes('\r\n\r\n')) finish(); });
    s.on('end', () => finish());
    s.on('error', (e) => finish({ error: e.code || e.message }));
    s.on('close', () => finish());
    s.on('connect', () => s.write(bytes));
  });
}
export const getRaw = (port, path, headers = {}) =>
  rawRequest(port, `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
