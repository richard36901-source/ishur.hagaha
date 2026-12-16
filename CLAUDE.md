# ishur.io — instructions for Claude sessions (local and cloud)

This file is in a public repository. It holds working rules only: no secrets, no customer data, no prices.

## Owner
- Richard (Hebrew: ריצארד). Partner: Shalev (שלו, female). Write to him in Hebrew, very short, result first.
- A request is approval: build it. Do not ask "should I continue".
- Verification rule: state a machine-checkable pass condition before building, run it, report the real output,
  the number of attempts, and what the check does not prove. Max 5 attempts; stop on the same error twice.
  Never edit, skip, mock or weaken a test to make it pass. If you could not run a check, say "לא בדקתי".

## Layout
- `worker/` Cloudflare Worker (plain JS modules, KV binding `RATE`). Tests: `cd worker && node --test 'test/*.test.mjs'`.
  `test/board-speed.test.mjs` §3 is a wall-clock test and can fail on a loaded machine; re-run it alone.
- `next/` back office pages. `assets/` shared scripts and styles. Root `*.html` = public site and client pages.
- `scripts/` checks and deploy scripts. `docs/` plans and runbooks. `app/` (branch `client-app`) the mobile app.

## Branches and shipping
- `staging` is the working branch. `main` is production (GitHub Pages serves ishur.io from `main`).
- Every production change goes: commit on `staging` → `python3 scripts/stamp-assets.py` (after HTML/asset edits) →
  `sh scripts/deploy-staging.sh` → `sh scripts/promote.sh "<note>"` → `curl https://go.ishur.io/api/health`.
- Feature work: a branch from `staging`, merged back into `staging`. Client-app work stays on `client-app`.
- Commit messages end with the `Co-Authored-By` line of the model that wrote them.

## What a cloud session can and cannot do
- Can, with no setup: read the code, write code, run the Worker tests, push a branch, open a pull request.
- Deploy and promote need Cloudflare credentials (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) in the cloud
  environment. Without them: stop after the tests pass and the branch is pushed, and say that the deploy is waiting.
- Production data (admin routes at go.ishur.io) needs the admin key. Without it: say "לא בדקתי", do not guess.
- Browser checks use Playwright (`PLAYWRIGHT_PATH`); if it is not installed, say which checks did not run.
- The owner's long-term memory lives on his Mac and in Notion ("RT · HQ"), not in this repository.
  When a task depends on a business decision you cannot see, ask him one short question.

## Iron rules
- Never send a message to a client, lead or guest without his explicit "שלח". Approval of a text is not approval to send.
- No initiated sends on Shabbat or Motzei Shabbat. Quiet hours 21:00–09:00. Calls Sunday–Thursday only.
- Leads and clients talk only with Noa's line; guests only with the guests' lines. Never mix.
- The lead bot and Noa's AI replies stay OFF.
- Never change the look of the public marketing site (ishur.io home and city pages).
- Meta: never touch campaigns, ad sets or budgets from code. Shalev's campaign is read-only.
- Never print or commit a key, token or secret, and never list Make data-store records.
- Money (refunds, invoices, payments, new vendor accounts) and deleting data need his word.
- Customer-facing pages never show error wording: degrade quietly and offer WhatsApp. Failures go to the alerts.
- Test data uses fake names only. UI: radius ≤ 8px, touch targets ≥ 44px, our brand, light + dark, not AI-looking.
- System alerts go to Slack or to `/api/tech-alerts`, never to his WhatsApp.
- Nothing critical may depend on a Claude session running.
