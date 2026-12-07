# Cloudflare Tunnel

LyrianVTT stays on `127.0.0.1:8787`. Cloudflare terminates HTTPS and forwards to that port. Do not set `LYRIANVTT_HOST`. The process exits if it is asked to listen on any other address.

Do not invite testers until issue #3 is on `main` and QA has passed. Until then a normal start still has sample admins and a sign-in that accepts any typed name.

Replace `vtt.example.com` everywhere below with a hostname on a domain that is already in your Cloudflare account.

## 1. Start the app

On the machine that will keep running:

```bash
cd src
NODE_ENV=production \
LYRIANVTT_DEV_AUTH=0 \
LYRIANVTT_SECURE_COOKIE=1 \
LYRIANVTT_ALLOWED_HOSTS=vtt.example.com \
DATA_DIR=./data-live \
PORT=8787 \
npm start
```

`DATA_DIR=./data-live` is a new database. Do not point the tunnel at a folder that already has the sample accounts.

Check it locally before the tunnel:

```bash
curl -sS -H 'Host: vtt.example.com' http://127.0.0.1:8787/api/health
```

That must return `"ok":true`. A request with `Host: evil.example` must return 421.

## 2. Create the tunnel

Install `cloudflared` from Cloudflare's install page, then:

```bash
cloudflared tunnel login
cloudflared tunnel create lyrianvtt
```

Login writes a certificate into `~/.cloudflared/`. Create writes a credentials JSON next to it. Neither file goes in this repo.

Copy `config.yml.example` to `~/.cloudflared/config.yml`. Put the tunnel id from the create command into `tunnel:` and `credentials-file:`. Change the hostname.

```bash
cloudflared tunnel route dns lyrianvtt vtt.example.com
cloudflared tunnel run lyrianvtt
```

`route dns` creates the CNAME to `<tunnel-id>.cfargotunnel.com`. Leave that record proxied.

If you create the tunnel in the dashboard instead (Networking, Tunnels, Create), the page shows one command that starts with `cloudflared tunnel run --token`. Run that command on this machine. Do not paste the token into the repo or into chat. In the route, the public hostname is `vtt.example.com` and the service is `http://127.0.0.1:8787`.

## 3. Prove the public path

```bash
curl -sS https://vtt.example.com/api/health
```

Then open `https://vtt.example.com/` in a browser. The session cookie is `Secure` only when `LYRIANVTT_SECURE_COOKIE=1`, which is required because the browser is on HTTPS.

The table keeps a live event stream open at `/api/games/<id>/table/events`. Do not turn on Cloudflare caching for this hostname. The app already sends `Cache-Control: no-cache, no-transform`.

## Still a closed test

Rate limits see the tunnel as one address. The CSRF token is still optional. Password accounts from issue #3 are the sign-in testers use. Google and Discord stay off until you give those keys to the person who runs this process. The keys do not go in the repo.
