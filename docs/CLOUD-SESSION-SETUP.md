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

## As built 21/12/2026 (this replaces the "Default" plan above)
- Environment name: **ishur** (claude.ai/code → folder picker → Environments). Repo: richard36901-source/ishur.hagaha.
- Network access: Limited + package managers + `api.cloudflare.com`, `*.workers.dev`, `ishur.io`, `*.ishur.io`.
- Cloudflare token: a **network secret** on host `api.cloudflare.com` (header Authorization, prefix Bearer). The session never sees it. Token name in Cloudflare: `claude-cloud-ishur` (Edit Cloudflare Workers template, zone ishur.io).
- Environment variables (not secret): `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN` = a placeholder word, only so wrangler runs without a login.
- Checked 21/12 in a cloud session: `wrangler whoami` shows the account; `sh scripts/deploy-staging.sh worker` → "staging deployed (worker)".
- A session starts on a `claude/...` branch: run `git checkout staging` first (deploy-staging.sh refuses any other branch).
- Do NOT run `npm ci` in worker/: `worker/node_modules` is a tracked symlink and npm ci replaces it (git shows it deleted). Use what is there, or `git checkout -- worker/node_modules` afterwards.
- Not checked yet: `git push origin staging` and a full promote from the cloud. Not set yet: the admin key (planned as a network secret on go.ishur.io, header x-admin-key).

## Second check, 22/12/2026 (push and promote from a cloud session)

- `git fetch` and `git checkout staging`: work. Packages: run `npm ci` in the folder the tracked symlink `worker/node_modules` points to, so `git status` stays clean.
- `git push origin staging`: REFUSED (403, "Claude doesn't have GitHub access to richard36901-source/ishur.hagaha"). A cloud session may push only its own `claude/*` branch. Until the owner gives the Claude GitHub App write access to the repository (claude.ai → connect GitHub), a cloud session cannot push `staging` or `main`, so it cannot run a real promote. What works without it: `sh scripts/deploy-staging.sh worker` (wrangler through the Cloudflare network secret).
- `PROMOTE_DRY=1 sh scripts/promote.sh`: steps 1–3 pass. Step 2 prints an empty summary line there (node prints `#` lines, the script greps `ℹ`); the gate itself works. Step 4 stopped: no `worker/.staging.secrets` in the cloud.
- Fix for step 4 (commit c912e993): `/api/staging-probe` (staging only) also takes the key as the `x-admin-key` header, and `scripts/smoke.sh` sends the probe without a key in the body when `SMOKE_KEY_VIA_PROXY=1`. To use it, the environment needs: a network secret on host `go-staging.ishur.io`, header `x-admin-key`, no prefix, value = the staging admin key (the owner pastes it); and the environment variable `SMOKE_KEY_VIA_PROXY=1`. Checked from the Mac: header only → `staging-blocked` (pass); no key → 403.
- Not checked from the cloud yet: the smoke with the network secret, steps 5–9 of the promote, a real promote.
