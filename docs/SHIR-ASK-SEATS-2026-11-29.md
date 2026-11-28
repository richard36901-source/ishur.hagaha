# Shir on the phone: "כמה תהיו?" off, the shuttle fields, the own question's answers (29/11/2026)

**State: prepared, not applied.** Nothing was sent to Retell. The Worker side is in the code (not deployed).

## What already works without touching Retell (once the Worker is deployed)

| | |
|---|---|
| Variables on every call (`shir.js` `FOLLOWUP_KEYS`, always present, empty when off) | `ask_seats` (`כן` / empty), `ask_shuttle`, `shuttle_details` (from + to + time + note, up to 260 chars), `ask_food`, `food_options`, `custom_question`, `custom_options` (the answers the client offers), `followup_questions` (all of it as one line) |
| A phone "yes" with no number, event with the question off | the Worker writes the number on the guest's record, at least 1 (`index.js` `guardCallParty`). A number Shir did hear is kept. |
| Count reminders | a reminder armed before the switch was turned off is dropped, not sent (`drainPartyNudges`) |
| The board | a call row of "לוח השליחות" shows Shir's real opening and what she is told to ask (`send-preview.js` `callPreview`) |

Until the prompt is changed Shir still asks "כמה תהיו?" on every call (her prompt does not read `ask_seats`), and the
number she hears is recorded. So an event that turned the question off is asked on the phone until the step below is done.

## The prompt change

The repo has no current copy of Shir's live prompt (`worker/setup-shir.mjs` and `.sdlc/voice-agent/shir-prompt.md` are
older: no `{{opening}}`, no follow-up variables). So the change is **one block appended at the end**, which states that it
overrides the earlier "כמה תהיו?" step. It does not depend on the wording above it. The exact text is `BLOCK` in
`worker/scripts/shir-ask-seats.mjs` (one source; the test checks that every `{{variable}}` in it is one the dialer sends):

```diff
  …the live prompt, unchanged…
+
+ ## אחרי "כן" — מה שואלים [ishur:after-yes-v1]
+ הסעיף הזה גובר על כל הוראה קודמת בפרומפט לגבי "כמה תהיו?" ולגבי שאלות אחרי אישור הגעה.
+
+ כמה מגיעים:
+ - אם {{ask_seats}} הוא "כן": שאלי "מעולה! כמה תהיו?" כרגיל, ושלחי את המספר ב-party_size.
+ - אם {{ask_seats}} ריק: אל תשאלי כמה מגיעים ואל תזכירי מספר. קראי לכלי עם outcome="מגיע" בלי party_size
+   (הכמות נלקחת מהרשימה של בעלי השמחה). רק אם האורח אומר מספר מיוזמתו, שלחי אותו ב-party_size.
+
+ שאלות המשך, רק אחרי "כן", כל אחת פעם אחת ובקצרה, ורק אם המשתנה שלה לא ריק:
+ - הסעה, אם {{ask_shuttle}} הוא "כן": "יש הסעה לאירוע. תרצו להצטרף?" אם יש פרטים, אמרי אותם לפני השאלה:
+   {{shuttle_details}}. את התשובה שלחי ב-shuttle: "כן" או "לא".
+ - אוכל, אם {{ask_food}} הוא "כן": "יש לכם העדפה באוכל?" האפשרויות: {{food_options}}. שלחי ב-food אחת
+   מהאפשרויות בדיוק כפי שהיא כתובה.
+ - שאלה של בעלי השמחה, אם {{custom_question}} לא ריק: שאלי אותה במילים האלה: {{custom_question}}.
+   אם {{custom_options}} לא ריק, אלה התשובות האפשריות: {{custom_options}} — הציעי אותן בקצרה ושלחי
+   ב-custom_answer אחת מהן בדיוק. אחרת שלחי ב-custom_answer את התשובה כפי שנאמרה, בקצרה.
+ אם האורח לא רוצה לענות על שאלת המשך, עברי הלאה בלי ללחוץ ואל תשלחי את השדה שלה.
+ אל תקראי בקול סוגריים מסולסלים או שם של משתנה. משתנה ריק = לא שואלים.
```

The tool `record_rsvp_outcome` also gets three **optional** parameters, the names the Worker already reads
(`event-settings.js` `followupsFromRetell`): `shuttle` (`כן` / `לא`), `food`, `custom_answer`. Nothing becomes required.

## How to apply it later

1. Deploy the Worker first (the variables must be on the calls before the prompt reads them).
2. Dry run — reads the live agent, prints what would change, writes nothing:
   ```
   RETELL_KEY=key_xxx SHIR_AGENT_ID=agent_xxx node worker/scripts/shir-ask-seats.mjs
   ```
   `SHIR_AGENT_ID` = the outbound agent of Shir's number in the Retell dashboard (the id is not kept in the repo).
3. Apply — one PATCH to that agent's Retell LLM, then it reads the prompt back and says whether the block is there:
   ```
   RETELL_KEY=key_xxx SHIR_AGENT_ID=agent_xxx node worker/scripts/shir-ask-seats.mjs --apply
   ```
   A second run changes nothing (the marker `[ishur:after-yes-v1]`).
   The script warns if `party_size` is a required parameter of the tool (the block tells her to leave it out): make it
   optional first.
4. Tell the board the prompt is live (until this is set, a call row on the board says "בשיחות שיר עדיין שואלת כמה
   יגיעו" for an event that turned the question off — which is the truth until then):
   ```
   cd worker && npx wrangler kv key put --binding RATE cfg:shir_after_yes 1 --remote
   ```
   (the binding name as in `worker/wrangler.toml`; not run here.)
5. Two rehearsal calls to the team (not to guests), then read the transcripts:
   - an event with the question ON: she asks "כמה תהיו?" and the number is recorded;
   - an event with it OFF and a shuttle + own question with answers: she does **not** ask how many, asks the shuttle
     and the own question once each, and the board shows the answers; the guest is confirmed with the record's number.
6. To take it back: delete the block (from `## אחרי "כן"` to the end) in the Retell dashboard. Delete the KV key `cfg:shir_after_yes` too. The Worker needs no change.

## What is not verified

- The script was never run against Retell (no key was used, by instruction). Its change is unit-tested on a sample LLM
  object (`worker/test/board-r4-flows.test.mjs`); the endpoint names (`get-agent`, `get-retell-llm`, `update-retell-llm`)
  are Retell's v2 API as used elsewhere in this repo's setup scripts, and were not called here.
- If the agent is pinned to a published version, Retell may need a new version to be published after the PATCH; the
  script prints a warning when the prompt it reads back does not carry the block.
- How Shir actually speaks the new lines is only known after the rehearsal calls in step 5.
