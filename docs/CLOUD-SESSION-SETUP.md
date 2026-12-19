# Claude Code cloud session for ishur.io (19/12/2026)

Purpose: work on ishur.io from Claude on the web or the phone when the Mac is off.

## What to set in the cloud environment "Default"
Names only. The Worker's own secrets (Meta, Grow, Telnyx, WhatsApp...) stay in Cloudflare and are NOT copied here.

| Name | Why |
|---|---|
| CLOUDFLARE_API_TOKEN | deploy to staging / promote (wrangler) |
| CLOUDFLARE_ACCOUNT_ID | same |
| ADMIN_KEY (staging value) | only the check scripts that call go-staging.ishur.io |
| GitHub access to richard36901-source/ishur.hagaha | the repo itself (public today, so read works without it; push needs it) |

Network: allow npm registry, api.cloudflare.com, *.workers.dev, go-staging.ishur.io, go.ishur.io.

## Steps
1. claude.ai/code → environment Default → add the names above with their values.
2. Start a session on repo ishur.hagaha, branch staging.
3. Check it works:
   - `cd worker && npm ci && node --test test/*.test.mjs` → expect "fail 0".
   - `sh scripts/deploy-staging.sh worker` → expect "staging deployed".
   - Production only through `sh scripts/promote.sh "<note>"` (smoke runs inside).
