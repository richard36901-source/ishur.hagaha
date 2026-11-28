# "ניסינו להשיג" with callback windows — page contract (28/11/2026)

Code: `worker/tried-reach.js` · tests: `worker/test/tried-reach.test.mjs`, `worker/test/tried-reach-slots.test.mjs`.
The Worker is done; `next/leads.html` still has no button (another change owns that file). This is what the page needs.

## 1. The press

`POST /api/crm/leads/<id>/tried-reach` — `<id>` = `m<monday item id>` or `L<phone>`; admin key / session like every `/api/crm/*` route; empty body.

Always HTTP 200 unless noted. Show `he` as it is.

| what happened | body |
|---|---|
| sent now | `{ok:true, state:"sent", via:"buttons"\|"template", he:"נשלח"}` (`buttons` = inside the lead's 24h window, `template` = `noa_tried_reach_slots`) |
| outside 10:00–20:00 | `{ok:true, state:"queued", reason:"hours", due:"<ISO>", he:"יישלח ב-…"}` → goes out at the next 10:00 |
| Friday 14:00 → Sunday 06:00 | `{ok:true, state:"queued", reason:"shabbat", due:"<ISO, Sunday 10:00>", he:"יישלח ב-…"}` |
| pressed again within 10 minutes (cooldown) | `{ok:true, state:"repeat", prior:"sent"\|"queued", due?, he:"כבר נשלח לפני כמה דקות" \| "כבר ממתין לשליחה ב-…"}` |
| not sent | `{ok:false, state:"failed", error:"send-failed", why:"<Meta's reason, for the log only>", he:"לא נשלח — נסו שוב מאוחר יותר"}` |
| switched off / sending paused | `{ok:false, state:"failed", error:"off"\|"send-failed", he:"לא נשלח — נסו שוב מאוחר יותר"}` |
| the lead asked not to get messages | `{ok:false, state:"failed", error:"optout", he:"הליד ביקש לא לקבל הודעות"}` |
| no phone on the lead | HTTP 400 `{ok:false, error:"no-phone", he:"אין לליד מספר טלפון"}` |
| unknown id | HTTP 404 `{ok:false, error:"not-found", he:"הליד לא נמצא"}` |

`next/assets/leads-crm.js` `reachLabel(j)` already turns this into the button's label (`sent` / `queued` / `repeat` / failures).

## 2. What the lead asked for

`GET /api/crm/leads/board`, `GET /api/crm/leads/changes?since=` and `GET /api/crm/leads/m<id>` — every lead that answered carries `callback`:

```json
"callback": { "date": "2026-11-29", "from": "13:00", "to": "17:00", "slot": "tr:2",
              "start": "2026-11-29T11:00:00.000Z", "end": "2026-11-29T15:00:00.000Z",
              "state": "upcoming", "day_he": "מחר", "at": "2026-11-28T…Z",
              "he": "ביקש/ה שנחזור: מחר 13:00–17:00" }
```

- `state`: `upcoming` | `now` (inside the window) | `past` (hide it or grey it).
- `he` is ready to print; `day_he` is היום / מחר / `dd.mm`, worked out at read time.
- typed words instead of a button ("אחרי 6"): `"callback": { "text": "אחרי 6", "needs_time": true, "at": "…", "he": "כתב/ה מתי לחזור: אחרי 6" }` — a person sets the time.
- no answer → no `callback` field.

The same tap also sets on monday סטטוס = "שיחה חוזרת" and "מתי לחייג" = the window's start, so the lead's `status` and `next` change through the usual sync; `next_text` reads "שיחה חוזרת 13:00–17:00 (ביקש/ה בוואטסאפ)". The lead's timeline gets `kind:"reach"` rows with `meta.state` = `callback` / `callback_text`.

## 3. Rules the page can rely on

- Windows: 10:00–13:00 · 13:00–17:00 · 17:00–20:00. Today if at least 15 minutes of the window are left, else the next calling day. Friday only 10:00–13:00. Never Shabbat.
- Slack: "📞 {name} ביקש/ה שנחזור בין X ל-Y (היום/מחר)" at the tap, "⏰" about ten minutes before the window. In-app: rule `lead_callback`.
- Off switch: `TRIED_REACH=off` (env) or KV `cfg:tried_reach = off`.

## 4. monday

- Button column "ניסינו להשיג" exists on board 18432553641: `button_mm9hewj3` (`MONDAY_REACH_COLUMN` in `wrangler.toml`).
- After deploy, once: `POST https://go.ishur.io/api/leads-monday {admin_key, webhook:"reach-register"}` — registers monday's webhook for that column with the Worker's own secret (`reach-status` shows it, `reach-remove` deletes it).
- Not proven yet: that monday fires a column-change webhook for a Button click. Test with one click on a test lead after registering. If nothing reaches `/webhooks/monday-tried-reach`, use the status-column fallback described at the top of `tried-reach.js` (`MONDAY_REACH_LABEL`).
