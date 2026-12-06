// A stand-in for Angel's Sword's open data feed, for the browser tests only. Loopback, never the real servers.
// Serves the pack that ships with the app as version 0.13.4 with one ability reworded and one new item (tests/api/feed-stub.js).
//   node stubfeed.mjs PORT          env STUB_DELAY_MS slows every answer so a roll-in is visible while it runs
//   GET /__stub/stats               what the app asked for
//   GET /__stub/set?delay=MS&fail=1 change the delay, or make every answer except version/latest a 404
import http from 'node:http';
import { makeFeed, bump } from '../api/feed-stub.js';

const port = Number(process.argv[2]);
const cfg = { delay: Number(process.env.STUB_DELAY_MS || 0), fail: 0 };
const feed = makeFeed({ version: '0.13.4', edit: bump });
const json = (res, o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${port}`);
  if (u.pathname === '/__stub/stats') return json(res, { asked: feed.asked.length, latest: feed.asked.filter((x) => x.endsWith('/version/latest')).length, maxInflight: feed.maxInflight, userAgents: [...feed.userAgents] });
  if (u.pathname === '/__stub/set') { if (u.searchParams.has('delay')) cfg.delay = Number(u.searchParams.get('delay')); if (u.searchParams.has('fail')) cfg.fail = Number(u.searchParams.get('fail')); return json(res, cfg); }
  if (cfg.delay) await new Promise((r) => setTimeout(r, cfg.delay));
  if (cfg.fail && !u.pathname.endsWith('/version/latest')) { feed.asked.push(u.href); res.writeHead(404); return res.end('nope'); }
  const r = await feed.fetch(u.href, { headers: { 'User-Agent': req.headers['user-agent'] } });
  const buf = Buffer.from(await r.arrayBuffer());
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/octet-stream' }); res.end(buf);
}).listen(port, '127.0.0.1', () => console.log('READY'));
