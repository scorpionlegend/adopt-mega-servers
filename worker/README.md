# Push server

Cloudflare Worker that sends Web Push notifications so alerts arrive while the PWA
is closed. GitHub Pages is static and cannot do this; the Worker is the smallest
free host that can hold a secret, run on a schedule, and store subscriptions.

## What it does

| Route | Purpose |
|---|---|
| `GET /vapid-public-key` | Public key the browser needs to subscribe |
| `POST /subscribe` | Store a subscription in KV |
| `POST /unsubscribe` | Remove one by endpoint |
| `GET /status` | Current server list, proxied from the live API |
| `POST /test-push` | Send a test push to every subscriber |
| `GET /health` | Liveness check |
| cron `*/5 * * * *` | Poll the API, push on any status change |

Subscriptions live in KV under `sub:<sha256(endpoint)>`. The last known statuses
live under `state:statuses`. A push is sent only when a status actually changes,
and a `404`/`410` from the push service prunes that subscription.

## Deploy

Requires a Cloudflare account (free tier is enough) and `wrangler` login.

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create SUBS
```

Paste the returned namespace id into `wrangler.jsonc`, then set the secrets:

```bash
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put VAPID_PUBLIC_KEY
```

`VAPID_PUBLIC_KEY` also belongs in `wrangler.jsonc` under `vars` so the browser can
read it. Set `VAPID_SUBJECT` to a real `mailto:` address — push services use it to
contact you about abuse.

Deploy:

```bash
npx wrangler deploy
```

Then point the app at it. In `adopt-mega-app/index.html`, before the `app.js` tag:

```html
<script>window.AMS_PUSH_SERVER = "https://adopt-mega-push.<your-subdomain>.workers.dev";</script>
```

## Deploy from GitHub Actions

`.github/workflows/deploy-worker.yml` deploys on every push to `main` that touches
`worker/**`, and can be run manually from the Actions tab.

Add these repository secrets under **Settings → Secrets and variables → Actions**:

| Secret | Where it comes from |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → "Edit Cloudflare Workers" template |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard URL, or Workers overview sidebar |
| `VAPID_PRIVATE_KEY` | The private half from `npx web-push generate-vapid-keys` |

The workflow fails early with an explicit message if a secret is missing, or if
`wrangler.jsonc` still contains `REPLACE_WITH_KV_NAMESPACE_ID` or
`REPLACE_WITH_VAPID_PUBLIC_KEY`. It runs `npm test` before deploying and curls
`/health` afterwards.

The KV namespace must be created once by hand — `wrangler kv namespace create SUBS`
— because a deploy cannot invent one.

## Generating a VAPID keypair

```bash
node -e "
const c=require('crypto');
const e=c.createECDH('prime256v1'); e.generateKeys();
console.log('PUBLIC='+e.getPublicKey().toString('base64url'));
console.log('PRIVATE='+e.getPrivateKey().toString('base64url'));
"
```

The public key is 65 bytes (87 base64url chars), the private key 32 bytes (43 chars).
Keep the private key out of git — it goes in `wrangler secret` only.

## Local development

```bash
cd worker
npx wrangler dev --port 8787
```

Secrets come from `worker/.dev.vars` (gitignored):

```
VAPID_PRIVATE_KEY=...
VAPID_PUBLIC_KEY=...
```

## Tests

```bash
node worker/test/push.test.mjs       # encryption and VAPID headers
node worker/test/scheduled.test.mjs  # change detection, pruning, state
```

`push.test.mjs` encrypts a payload with the Worker's code and decrypts it with the
subscriber's private key, which is the same check a browser performs. It does not
need a push service.

## Limits worth knowing

- **Cron minimum is 1 minute**; this is set to 5, so a change can take up to 5
  minutes to notify. Lower it in `wrangler.jsonc` if you want faster.
- **KV is eventually consistent.** Fine for subscriptions; do not use it as a ledger.
- **iOS Safari** only delivers Web Push to a PWA that has been added to the Home
  Screen, on iOS 16.4 or later.
- **The free tier** allows 100,000 reads and 1,000 writes per day. A 5-minute cron is
  288 runs a day, well inside that.


