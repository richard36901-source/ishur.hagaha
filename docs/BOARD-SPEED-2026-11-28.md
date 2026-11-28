# Client board speed and feel · 28/11/2026

Branch `perf/board-speed` (from staging `92777b2`). Nothing here is deployed.
Scope: `dashboard.html` and what it loads, in a desktop browser, a phone browser / home-screen app, and the native app's web view (`app=1&nav=1`).

## 1. How it was measured

- `scripts/board-speed/measure.mjs`: real Chrome (Playwright), the site served locally the way GitHub Pages serves it (gzip, `max-age=600`), phone profile = 390×844, Slow 4G (562 ms round trip, 1.44 Mbit down) and 4× CPU. Third-party hosts do not resolve; Google Fonts is real. The data call is answered by an invented 195-guest event (`fixture.mjs`, no client data) after a fixed **3,000 ms**, the middle of what production really took. Every "repeat" is a new tab in the same browser profile. Median of 3 runs.
- Production data call, read only, 5 runs from this Mac to `go.ishur.io/api/status` for a real 195-guest event: **2.25, 2.80, 3.15, 4.03, 4.44 s** to first byte. Connection setup was 0.18–0.36 s of that. The answer is 61 KB, **8 KB** gzipped.
- The machine was busy with other work during the runs (load 4–40). Numbers within ±100 ms of each other are the same number.

## 2. Before (staging `92777b2`)

| Scenario | First paint | Largest paint | Data asked | Guest list drawn | Blocked main thread | Layout shift |
|---|---|---|---|---|---|---|
| Desktop, first open | 348 ms | 3,408 | 288 | 3,336 | 3 ms | 0.32 |
| Desktop, repeat | 112 | 3,128 | 53 | 3,070 | 0 | 0.28 |
| Phone, first open | 364 | 3,360 | 283 | 3,303 | 0 | 1.17 |
| Phone Slow 4G, first open | 2,332 | 6,052 | 2,846 | 5,903 | 162 | 1.38 |
| Phone Slow 4G, repeat | 212 | 3,424 | 231 | 3,283 | 173 | 1.17 |
| Phone Slow 4G, home-screen app (worker active) | 224 | 3,524 | 257 | 3,329 | 241 | 1.17 |
| Phone Slow 4G, native app view, first open | 2,288 | 2,948 | 2,846 | 5,904 | 66 | 0.88 |
| Phone Slow 4G, native app view, repeat | 168 | 3,276 | 178 | 3,240 | 93 | 0.40 |

Weight of a first open: 31 requests, 424 KB on the wire: fonts 198 KB, scripts 111 KB, the page itself 81 KB (308 KB unpacked, of which 42 KB is inline CSS), images 15 KB, CSS files 6 KB.
13 files hold the first paint: the Google Fonts sheet, `config.js` (60 KB), nine scripts in `<head>`, two CSS files.
1,200 guests, phone Slow 4G: all 1,200 rows are put in the page (11,686 elements), main thread blocked 1,135 ms, a search keystroke takes 103 ms (19 ms with 195).

### Where the time goes

1. **The server, on every open.** The page is ready to ask for data within 0.3 s on a repeat open, then waits 3 s. Reading the worker: the data route made about **66 KV calls one after another** for an event with nothing on it, and 466 for a sent 195-guest event (15 listings and ~370 single reads for the per-guest ticks). The payload is not the problem (8 KB).
2. **Nothing is remembered between opens.** `ux.js` kept the last answer in `sessionStorage`, which a new tab or a home-screen launch does not have, so every open waited the full 3 s looking at empty cards.
3. **On a slow first open the data call leaves late.** It was sent at 2.85 s, after the whole 308 KB page and every script had been downloaded and run.
4. **Layout shift.** The board jumps by 1.2–1.4 on a phone when the data lands (0.1 is "good"). The sections have no height until they have content.
5. **The home-screen app waited for the network for the page itself**, `config.js` and `guard.js` on every open (network first, no cache).

## 3. What was changed in phase 1

### Server (`worker/`)
- `status-warm.js` + `kvmeter.js`: the moment the event exists and the sheet is in hand, the 39 reads the route always makes are started together (only after the board lock has let the caller through: a refused open costs the same reads as before). Each later read is handed the call already running. The route's own code is untouched, so the answer is identical. Nothing that decides who may see a board (token record, board lock) is ever answered from a warm copy; a write drops the copy; a copy lives 1 s after it answers.
- A guest who already answered is "sent + read" whatever the keys say, so no key is read for them. `wsent:` is only ever asked "is there a key", which the listing already says, so it is no longer read one by one.
- The "board was viewed" marker is written behind the answer instead of before it.
- `Server-Timing: gate, sheet, kv, total` on the answer, so the split can be read in the browser's network panel after a deploy.
- `BOARD_FAST=0` switches all of it off.
- Tests (`worker/test/board-speed.test.mjs`, 9): byte-identical answer with the switch on and off for a 195-guest event with every kind of key and for an empty event; never more reads of any key (466 → 210); modelled at 4 ms a call, six at a time: **970 ms → 331 ms**; unknown token costs the same reads as before; lock switched on elsewhere is seen on the very next open.

### Browser
- `assets/ux.js`, last answer on the device: the board's first data call of a page load is answered from the copy kept in `localStorage` (per event, 7 days, three events) while the real call runs. If the real answer differs the page is told (`ishur:fresh`, which it already handles) and is handed that answer with no second call. Later calls in the same visit always go to the server. A refused link (401/403/404) drops the copy; an event that ever asked for the code on this device is never opened from a copy; staff opens are not kept. A chip "מעודכן ל-HH:MM" shows when the real answer is more than 2.5 s behind or the network is gone.
- `IshurUX.boardEarly()` from `<head>`: the data call leaves right after `guard.js`, not after the page is parsed. The page's own call joins it. Inside the app it leaves a little later, after the script that stores the session the app passes in the address (otherwise a locked board would refuse that first call). The home-screen launch, which has no token in its address, uses the token `pwa.js` kept.
- A client who is typing, or touched the board in the last 1.5 s, is not interrupted by the late answer: the repaint waits until the hands are off, and the guest list keeps its scroll place (checked in Chrome: search text kept, one network call, scroll 700 → 700).
- Fonts: the Google sheet no longer holds the first paint.
- Preconnect to the API host; the next page (seating, personal area) starts loading when a finger lands on its link.
- `sw.js` (v39): the page, `config.js` and `guard.js` are answered from the device copy at once and fetched behind. When the fetched one differs, open boards are told; `pwa.js` reloads a board nobody has touched yet (under 10 s, once a minute at most), otherwise the next open has it. A new `?v=` always comes from the network (the 18/11 failure is replayed in `scripts/board-speed/check.mjs`). The shell list now covers every file the page loads.
- Checks: `scripts/board-speed/check.mjs` (17, fake browser), `scripts/board-speed/sw-live.mjs` (11, real Chrome: instant second open, update in the same visit, touched board left alone, offline open with the last list).

### Built, not wired (for phase 2)
- `assets/skeleton.css` + `skeleton.js`: blocks with each section's measured height at 390 and 1440, keyed by `data-section`; one soft sweep per section; still under reduced motion. `scripts/board-speed/sizes.mjs` re-reads the heights.
- `assets/motion.css` + `motion.js`: press (scale .98), collapse through grid rows, show/hide, bottom sheet with backdrop and drag-to-dismiss (dialog from 720 px), popover from its trigger, list insert/remove/FLIP, view transitions. Opacity and transform only, 180–320 ms, interruptible, off under reduced motion, page transitions off inside the app.

## 4. After (same harness, same 3,000 ms server)

| Scenario | First paint | Largest paint | Data asked | Guest list drawn | Layout shift |
|---|---|---|---|---|---|
| Desktop, first open | 348 → **124** | 3,408 → 3,132 | 288 → 45 | 3,336 → 3,072 | 0.32 → 0.28 |
| Desktop, repeat | 112 → 156 | 3,128 → **168** | 53 → 32 | 3,070 → **100** | 0.28 → 0.14 |
| Phone, first open | 364 → **108** | 3,360 → 3,168 | 283 → 45 | 3,303 → 3,080 | 1.17 → 1.17 |
| Phone Slow 4G, first open | 2,332 → 2,352 | 6,052 → 4,676 | 2,846 → 1,459 | 5,903 → **4,520** | 1.38 → 1.38 |
| Phone Slow 4G, repeat | 212 → 240 | 3,424 → **620** | 231 → 68 | 3,283 → **460** | 1.17 → 0.45 |
| Phone Slow 4G, home-screen app | 224 → 276 | 3,524 → **692** | 257 → 85 | 3,329 → **524** | 1.17 → 0.45 |
| Home-screen launch with no token in the address (`?pwa=1`, one run) | — → 328 | — → 844 | — → 95 | — → **609** | — → 0.43 |
| Native app view, first open (one run) | 2,288 → 2,400 | 2,948 → 6,112 | 2,846 → 2,197 | 5,904 → **5,278** | 0.88 → 0.78 |
| Native app view, repeat | 168 → 216 | 3,276 → 1,296 | 178 → 60 | 3,240 → **483** | 0.40 → 0.00 |

On a repeat open the guest list is from the last answer; the real one still lands at about 3 s and repaints only if it differs.
The server change is **not** in these tables (the stub is fixed at 3,000 ms). Its measured effect is the modelled 970 → 331 ms above; the production figure can only be read after a deploy, from `Server-Timing`.

Not improved by phase 1: first paint on a slow first open (2.3 s, the page and its nine blocking scripts), layout shift on a first open, the 1,200-guest list.

## 5. Plan, biggest win first

| # | What | Expected gain | Risk | State |
|---|---|---|---|---|
| 1 | Last answer on the device | Repeat open: list in 0.1–0.5 s instead of 3.3 s | **Needs Richard's yes before it ships:** guest names and phones stay in the browser's storage for 7 days (on the client's own device, dropped when the link is refused); a brief look at old data before a newly switched-on lock is noticed | Done |
| 2 | Server reads started together | About two thirds off the KV part of every open | Low: identical answer, off switch | Done, undeployed |
| 3 | Data call from `<head>` | Slow first open: list 1.4 s sooner | The board-view log loses the PostHog ids on that first call | Done |
| 4 | Page from the device copy | Home-screen app paints without the network | A fix is one reload late on a board in use | Done |
| 5 | Skeleton in the page markup with real heights | Layout shift 1.2–1.4 → under 0.1; something to look at from first paint | Heights must be re-read after layout changes | Phase 2 |
| 6 | Guest list drawn in windows | 1,200 guests: 11,686 elements → ~600, 1.1 s of blocking gone, search back to ~20 ms | Search, export and seating must read the data, not the rows | Phase 2 |
| 7 | Sections filled top first (status, guests), the rest when idle or opened | Less work before the list is usable | Order bugs | Phase 2 |
| 8 | Head scripts deferred, inline script split out | Slow first open: first paint 2.3 s → about 1 s | Needs the body script, which other branches are editing | Phase 2 |
| 9 | Fonts on our own domain, subset, fewer weights (198 KB today, three families) | ~120 KB less, no second host | Needs the font files downloaded into the repo: Richard's OK | Waiting |
| 10 | Sheet snapshot read: serve the last copy and refresh behind | Removes the occasional 4 s open (if `sheet` in Server-Timing shows it) | Stale counts for seconds | Decide after #2 is deployed and read |
| 11 | Per-guest tick state in KV metadata (listing only, no single reads) | Removes the remaining ~200 reads | Touches the send path | Later |
| 12 | `config.js` 60 KB split to what the board needs; `i18n.js` (38 KB gz) not loaded for Hebrew; logo as a small WebP | ~50 KB less on first open | Low | Phase 2 |
| 13 | Payload trimming, ETag/304 | Small: the answer is 8 KB | — | Not worth it now |

### Things to know
- `wsent:` now trusts the key listing for "yes" as well as "no". A listing can lag a write by up to a minute, so a guest whose key was just removed can show as sent for that minute (it already lagged the other way).
- The five production timing calls each wrote a journal line ("Claude · בדיקת סטטוס אירוע" and a failed-stamp note). Nothing else was written to production.
- The skeleton heights were read from the modular board before its second round (new order, `ishur_board_secs3:` prefs, `#advCard` gone). They are keyed by `data-section`; re-run `sizes.mjs` after the merge.

## 6. Phase 2 (after merging staging with the modular board)

Merge (conflicts expected only in `dashboard.html` head and `sw.js`, which staging also took to v39: goes to v40), wire the skeleton into the folded section structure with each device's own open/closed state, wire motion through `IshurBoard.open/close`, fill sections top first, window the guest list, re-measure, and add a budget script that fails on regression (largest paint, blocked time, layout shift, bytes).

## 7. Tests that were already failing on staging `92777b2` (unchanged)

- `scripts/referral-ui-smoke.mjs`: 41 passed, 4 failed (cache-bust version patterns, promo wording, feedback flow).
- `scripts/security-xss-check.mjs`: 1 failed (`seating.html`).
- `test/guest-lang-card-check.mjs`: crashes on a missing path argument.
- `scripts/design-pwa-smoke.mjs` was failing (shell list incomplete, then a crash); it passes now, 49/49. Its "brief submit" step races the first-visit tour by 500 ms and failed once under load.

---

# Phase 2 · 29/11/2026 (after merging staging with the modular board, round 2)

## What was added

- **Device copy behind a switch, OFF in production.** `config.js` `boardDeviceCopy` is true only on the staging hosts. Off: nothing is kept, nothing is shown from the device, and anything an earlier build kept is removed on load.
- **Reduced copy.** When on, the device keeps only what the first paint needs: the event, the counts, the plan, the client's own settings, and the first 8 guest rows with the phone masked (`05•••••67`). The full list, the bus list and the guests' answers are never written. The page paints those 8 rows with blocks under them and keeps the list's controls still until the whole list lands; the real answer always replaces the copy, with one network call.
- **Cleared on:** a refused link (401/403/404), terms not accepted (428, or the terms sheet up), leaving the personal area (both ways out), a failed sign-in on the board's gate, and the switch being off.
- **Early call through the consent gate.** The head call now goes through the page's whole fetch chain, so the terms sheet holds it until the tick and the team's session header rides on it (`consent-ui-check` 182/182).
- **Skeleton wired.** Before the data is asked for, the sections fold exactly as this device left them and every open section is held at its height: the height this device measured last time (kept per event and screen width, no personal data), or the measured defaults on a first visit. Tiles and guest rows are drawn as blocks; half-built content is kept out of sight. Keyed by `data-section`, so a regrouped board needs `sizes.mjs` run again at most. Not applied inside the app (its cards are dealt over tabs; unchanged there).
- **Guest list a screenful at a time.** 80 rows first, the next 80 as the list is scrolled towards its end; search, filters, export and seating work on the data. Everything is drawn before printing.
- **Motion.** `motion.css` (loaded without holding first paint) and `motion.js` are on the page; every control on the board gives under the finger. The section fold itself is still the modular board's own (it already turns around mid-way and respects reduced motion). Sheets, popovers and list moves are available as `IshurMotion.*` but the board's existing dialogs were not rewritten onto them.
- **Budget check:** `scripts/board-speed/budget.mjs` (first paint, layout shift, blocked time, time to data, bytes, requests, 1,200-guest DOM size); exits 1 when over.

## Numbers (same harness, 3,000 ms data call, median of 3)

Staging at `6516057` against this branch with the device copy **off**, as production will have it:

| Scenario | First paint | Data asked | Guest list drawn | Layout shift |
|---|---|---|---|---|
| Phone, first open | 352 → 120 | 414 → 207 | 3,461 → 3,224 | 0.73 → **0.02** |
| Phone Slow 4G, first open | 2,704 → 2,832 | 3,275 → 2,238 | 6,359 → **5,314** | 0.92 → **0.00** |
| Phone Slow 4G, repeat | 260 → 388 | 249 → 121 | 3,343 → 3,200 | 0.73 → **0.01** |
| Home-screen launch | 472 → 408 | 515 → 116 | 3,671 → 3,240 | 0.83 → **0.03** |
| Native app view, repeat | 292 → 212 | 322 → 79 | 3,429 → 3,162 | 0.46 → 0.46 |

With the device copy **on** (staging): repeat open first rows at **474 ms**, home-screen launch **456 ms**, layout shift 0.00; the whole list still lands when the server answers.
1,200 guests, Slow 4G first open: elements 11,686 → **1,564**, blocked main thread 1,135 → **52 ms**, a search keystroke 103 → **38 ms**.

## Still open

- Slow first open first paint is 2.7–2.8 s (the page and its blocking scripts; staging itself grew to 36 requests). Needs the head scripts deferred and the inline script split out.
- Inside the app the layout still shifts (0.46 repeat, 0.93 first open, as on staging).
- The first-visit tour card moves after it is inserted (0.47 of shift, once per device); it belongs to the tour.
- Fonts: not self-hosted (see the report).
- `design-pwa-smoke` fails 3 icon checks (`?v=2` icons report 0×0) on staging as well.
- Two worker tests (`reply_wrong_number`, `gift_blast`) failed on both staging and this branch just after midnight and pass now: they depend on the time of day.
