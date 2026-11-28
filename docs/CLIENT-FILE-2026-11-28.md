# תיק לקוח (client file) · 28/11/2026

One time-ordered record of one client: every message on Noa's line and the answer they got, files they sent, calls,
every action on their board with WHO did it, payments, invoices, the terms acceptance, team notes, lead history.
Code: `worker/client-file.js`, page `next/client-file.html` + `assets/client-file.js`, tests `worker/test/client-file.test.mjs`,
browser check `scripts/client-file-ui-check.mjs`.

## Link contract (for clients.html, leads.html, the inbox, the board's team bar)

| Link | Opens |
|---|---|
| `/next/client-file.html?t=<event token>` | the file of that event's client |
| `/next/client-file.html?p=<phone>` | the same by phone (`05…` or `9725…`); the newest event of that phone |
| `…&d=YYYY-MM-DD` | at that day |
| `…#e=<entry id>` | at one entry, marked (entry ids are in every API answer and in every proof document) |

The page takes nothing else from the URL. The API never takes a token or phone in a URL: `POST /api/client-file`
`{admin_key, token | phone, op?: timeline | export | media | archive, …}` (the file head lists every field).

## Who may open it

A signed-in team member with role `admin` or `client_comms` (roles.js), or the bare admin key from a script. Every
opening, every export and every attachment link is one line in the audit stream (area `תיק לקוח`: who, which client,
what), and those lines show inside the file itself. A refused attempt is logged too. There is no public URL: attachment
links are signed and live 30 minutes. A proof document is download-only; nothing here sends anything to a client.

## What is kept, and for how long

The chat with a client on Noa's line (`log:<phone>:…`) has no expiry, but the files inside it (photos, videos, voice
notes, documents) are held by Meta for a few weeks only, and until this feature nothing kept a copy. The audit stream
(board actions, journal lines, payments, calls, lead changes; it begins on 22/10/2026) lives 400 days, the per-event
action chain 400 days, the payment and invoice records 400 days, the team's action log 180 days; call recordings and
their transcripts (R2), rep calls, CRM notes and the terms-acceptance records do not expire. The terms promise seven
years, so from the first run of the daily job `clientFileArchive` (04:00 UTC, two days per run until it has caught up)
every finished day is copied to R2, written once and never rewritten: `clientfile/<event token>/<YYYY-MM>/<DD>.json`
(that client's audit records of the day, with a SHA-256 of the list), `clientfile/p<phone>/…` (records that carry the
client's phone and no event: payment, lead history, chat lines), `clientfile/_day/…` (per-event counts of the sends and
calls to guests, team actions that name an event, app sessions) and `clientfile/media/<id>` (the bytes of every
attachment on Noa's line). Proof documents that were issued are listed under `clientfile/exports/<token>/<doc id>.json`
with their SHA-256. Messages and calls to the GUESTS are counted per day, not copied into the client's archive.
Deleting from R2 is a manual act; nothing in the code removes an archive object.

## What can not be recovered (already lost, or never recorded)

- Anything before 22/10/2026 other than the chat itself and the payment record: the audit stream did not exist.
- WHO acted on a client's board before 25/11/2026: a team member working on the client's board was recorded as the
  client. Those rows are shown as "הלקוח · לא מאומת" and say so in a proof document.
- The old value of a changed setting: the system records the new request, not the previous value. Where a journal line
  carries "old → new" (guest edit, postponing) it is shown as recorded; otherwise "before" is taken from the previous
  change of the same thing and marked as derived.
- Attachments older than Meta's retention at the time the archive first runs.
- The uploaded guest-list file itself and (until consent.js is live) its fingerprint: only the time of the upload.
- An inbound call's caller: the audit row of an inbound call carries our own number; such calls are in the calls log,
  not in the file.

## Reading cost

A day the archive has sealed is read from R2 (one object per client per day). An open day is read from KV by list()
metadata: only this client's records are fetched. Every operation is counted against the request's budget (default
1,200, at most 4,000); when it runs out the answer is `partial` with a `cursor`. Days before 02/11/2026 carry no list
metadata and are not read record by record: they are named in `incomplete_days` until the archive pass has sealed them.
