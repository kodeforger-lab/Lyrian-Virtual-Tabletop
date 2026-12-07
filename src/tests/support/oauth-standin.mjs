// A stand-in for Google or Discord on this computer, for tests. It answers the token and user-info calls the server makes; the test
// plays the browser, following each redirect by hand so it can read the cookies and addresses.
import http from 'node:http';

export function standIn() {
  const seen = []; let user = { sub: 'g-1001', name: 'Greta <b>Gold</b> ✨' }; let tokenOk = true;
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
      seen.push({ url: req.url, method: req.method, body, auth: req.headers.authorization });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/token') { if (!tokenOk) { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); } return res.end(JSON.stringify({ access_token: 'tok-abc', token_type: 'Bearer' })); }
      if (req.url === '/user') return res.end(JSON.stringify(user));
      res.statusCode = 404; res.end('{}');
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => { const base = `http://127.0.0.1:${srv.address().port}`;
    resolve({ seen, base, close: () => new Promise((r) => srv.close(r)), setUser: (u) => { user = u; }, setTokenOk: (v) => { tokenOk = v; }, opts: (id = 'client-1') => ({ id, secret: 'shh-secret', authUrl: `${base}/authorize`, tokenUrl: `${base}/token`, userUrl: `${base}/user` }) }); }));
}
export const hop = (base, p, cookie) => fetch(base + p, { redirect: 'manual', headers: cookie ? { cookie } : {} });
export const cookieOf = (res, name) => (res.headers.getSetCookie().find((c) => c.startsWith(name + '=')) || '').split(';')[0];

