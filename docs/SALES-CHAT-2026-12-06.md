# Sales chat on Noa (4499) · 06/12/2026 · wording for Richard's approval

The lead flow as a conversation: one prepared question in each message, then the explainer video, then the same offer.
NOT AI. Every text below is written in advance. Code: `worker/salesflow.js` (`MSG_CHAT`, one object, edit the wording there). Tests: `worker/test/saleschat.test.mjs`.
The old flow and its rules: `docs/SALES-FLOW-2026-11-03.md`. Status: built on the staging worktree, NOT deployed, switch OFF.

## How to switch it on (nothing is on now)

| what | where | value |
|---|---|---|
| the flow itself | cfg `sales_flow` | `on` (the chat needs it) |
| the conversation | cfg `sales_chat` (new, default off) | `on`. Edit through `POST /api/ops/edit {id:"sales_chat", value:"on", confirm:"sales_chat"}`. It has no row in the ops-center drawer yet (its node id is `sales_chat`, because a test pins the `sales_flow` drawer to two rows). |
| the video | KV key `cfg:sales_video` | an `https://` link to the mp4 (recommended), or a Meta media id (digits). Empty or anything else = no video, the offer goes out without it. |
| reminders | cfg `sales_followups` | unchanged, still off: with it on, one reminder for each question |

The video file: `ishur-explainer-v10.mp4`, 58.8 s, 1080×1920, H.264 + AAC, 11.7 MB (ffprobe, 06/12). WhatsApp accepts mp4 H.264/AAC up to 16 MB.
It must be hosted on a public https address that returns the file directly (Content-Type video/mp4). A link is better than a media id: a media id belongs to the number that uploaded it and Meta deletes it after a time (to check in Meta's documentation before choosing an id).

## Behaviour

- Order: number of guests (only if unknown) → when and where → calls → hostess → design → video → offer.
- Each message of the lead is read for all subjects. What is already known is not asked. Example: "חתונה 700 באוגוסט בלי שיחות" → opening line + the hostess question.
- A question is sent once. If the answer is not understood, the flow continues with the default (no calls / no hostess / no design). No guest number at the end → a person (existing rule).
- A real question ("?") that the flow cannot read, or "נציג" / "ריצארד" / "תתקשרו אליי" → stop, Slack "ליד מבקש אדם", one reply (existing rule).
- "לא מעוניינים" / "לא רלוונטי" directly after the calls, hostess or design question = the answer "no". "הסר" still stops the flow.
- A price question from the lead: the existing one-number answer, then the open question in its short form. The prepared chat texts contain no price.
- Timing: no reply in the same second. Each reply waits 30–90 s (fixed for each phone) and leaves at the next pacer beat. The beat is each 5 minutes while the switch is on, so the real wait is between 30 s and about 6 minutes. 18:00–21:00: the existing 3–8 minute delay. Outside 10:00–21:00 and on Shabbat: waits for the next opening.
- The variant is chosen from the phone number (fixed, not random): the same lead always gets the same wording, two leads usually get different wording.
- No video when the answers end with a person and not an offer (more than 900 guests, no guest number, hostess with no matching bundle).
- The video goes out once for each lead, with the lead-in as its caption. The offer follows at the next beat. If the video send fails, the offer goes out without it.
- Leads only, 24h window, human-note stop, steering-attempt reply, Slack lines: as in the old flow.

## The texts

### 1 · Opening line (first reply, before the first question, same message)
Sent once. "מזל טוב!" appears for חתונה, חינה, בר/בת מצווה, ברית, יום הולדת, חלאקה. Not for a business event or an unknown event.

300 guests or more (example: חתונה 700):
1. היי, מזל טוב! חתונה של 700 מוזמנים, זה הרבה אישורי הגעה לאסוף. בדיוק בזה אנחנו עוזרים.
2. היי 🙂 מזל טוב! חתונה של 700 מוזמנים, יש אחרי מי לעקוב. נשמח לעשות את זה בשבילכם.
3. היי, מזל טוב! חתונה של 700 מוזמנים זה אירוע גדול. נשמח להוריד מכם את אישורי ההגעה.

Fewer than 300 guests (example: ברית 80):
1. היי, מזל טוב! ברית של 80 מוזמנים, נשמח לעזור לכם עם אישורי ההגעה.
2. היי 🙂 מזל טוב! ברית של 80 מוזמנים, איזה יופי. נשמח לעזור.
3. היי, מזל טוב! רשמתי: ברית, 80 מוזמנים. נשמח לקחת מכם את אישורי ההגעה.

Event known, number unknown (example: חתונה):
1. היי, מזל טוב! נשמח לעזור לכם עם אישורי ההגעה לחתונה.
2. היי 🙂 מזל טוב! חתונה, איזה יופי. נשמח לעזור.
3. היי, מזל טוב! נשמח ללוות אתכם עד החתונה.

Nothing known (a Meta-form lead who wrote "היי"):
1. היי, נשמח לעזור לכם עם אישורי ההגעה לאירוע.
2. היי 🙂 תודה שכתבתם. נשמח לעזור.
3. היי, טוב שכתבתם. נשמח לעזור עם האירוע.

### 2 · Number of guests
Sent: only when the number is unknown. First question.
1. כמה מוזמנים יהיו בערך?
2. על כמה מוזמנים מדובר, בערך?
3. כמה אורחים אתם מזמינים, פחות או יותר?

### 3 · When and where
Sent: when no date, month or city is known.
1. מתי האירוע, ואיפה הוא יהיה?
2. מתי זה יוצא, ובאיזו עיר?
3. יש כבר תאריך ומקום?

In sections 4–6 the words in [ ] connect the question to the conversation. They are left out when the question is the first one, directly after the opening line.

### 4 · Calls
Sent: when the lead did not say yes or no to calls.
1. [תודה!] חוץ מההזמנות והתזכורות בוואטסאפ, יש לנו גם שיחות טלפון: נציגה שלנו מתקשרת למי שלא ענה להודעה ושואלת אם הוא מגיע. תרצו שנוסיף את זה?
2. [מעולה.] שאלה לגבי שיחות טלפון: למי שלא עונה בוואטסאפ, נציגה שלנו יכולה להתקשר ולשאול אם הוא מגיע. תרצו גם את זה?
3. [אוקיי.] תמיד יש אורחים שלא עונים להודעות. נציגה שלנו יכולה להתקשר אליהם ולסגור איתם הגעה בטלפון. להוסיף לכם שיחות?

### 5 · Hostess
Sent: when the lead did not say yes or no to a hostess.
1. [ולגבי יום האירוע עצמו:] תרצו דיילת שלנו בקבלת הפנים, שתקבל את האורחים ותכוון אותם לשולחנות?
2. [עוד דבר:] יש לנו דיילות שמגיעות לאירוע, מקבלות את האורחים בכניסה ומושיבות אותם. תרצו דיילת?
3. לגבי קבלת הפנים באירוע: אפשר להוסיף דיילת שלנו, שתעזור לאורחים למצוא את השולחן שלהם. תרצו?

### 6 · Design
Sent: last question.
1. [ודבר אחרון:] יש לכם כבר הזמנה מעוצבת, או שתרצו שנעצב לכם אחת?
2. [כמעט סיימנו.] ההזמנה עצמה כבר מוכנה אצלכם, או שתרצו שנעצב לכם?
3. [שאלה אחרונה:] יש לכם הזמנה מוכנה לשליחה, או שנעצב לכם אחת?

### 7 · Video caption
Sent: with the video, after the last answer, only when cfg:sales_video is set.
1. תודה! מכינה לכם את ההצעה. בינתיים, קצת עלינו בסרטון של פחות מדקה.
2. מעולה, יש לי את כל מה שצריך. לפני ההצעה, קצת עלינו: סרטון של פחות מדקה.
3. תודה 🙂 שולחת לכם קצת עלינו, סרטון של פחות מדקה, וההצעה מגיעה מיד אחריו.

### 8 · Offer
Unchanged: the existing offer text and prices (`OFFER_COPY`, `sendOffer`).

### 9 · Reminder
Sent: only with sales_followups on: once for each question, 60–150 minutes after it.
1. היי, רק מוודאת שההודעה הקודמת שלי הגיעה 🙂
2. עדיין כאן אם נוח לכם להמשיך. חסר לי רק הפרט הזה כדי לשלוח לכם הצעה.

### 10 · After a price answer (short form of the open question)
Sent: on the line after the price number that the lead asked for.
- guests: וכמה מוזמנים יהיו בערך?
- when: ומתי ואיפה האירוע?
- calls: אז מה אומרים, להוסיף שיחות למי שלא עונה בוואטסאפ?
- hostess: ומה לגבי דיילת בקבלת הפנים?
- design: ויש לכם הזמנה מוכנה, או שנעצב לכם אחת?

### Existing texts that the chat also uses (not changed)
- person: ריצארד יחזור אליכם בהקדם 🙂
- steering attempt: לא בטוחה שהבנתי 🙂 תרצו שריצארד יחזור אליכם?
- price asked in the first message: המחיר תלוי בחבילה שמתאימה לכם, אז נתאים לכם הצעה אחת מדויקת 🙂

## Example (phone 050-1234567, video set)

```
ליד:  חתונה 700
נועה: היי, מזל טוב! חתונה של 700 מוזמנים זה אירוע גדול. נשמח להוריד מכם את אישורי ההגעה.
      יש כבר תאריך ומקום?
ליד:  15.3.27 בחיפה
נועה: תודה! חוץ מההזמנות והתזכורות בוואטסאפ, יש לנו גם שיחות טלפון: נציגה שלנו מתקשרת למי שלא ענה להודעה ושואלת אם הוא מגיע. תרצו שנוסיף את זה?
ליד:  כן
נועה: עוד דבר: יש לנו דיילות שמגיעות לאירוע, מקבלות את האורחים בכניסה ומושיבות אותם. תרצו דיילת?
ליד:  לא
נועה: שאלה אחרונה: יש לכם הזמנה מוכנה לשליחה, או שנעצב לכם אחת?
ליד:  יש לנו הזמנה
נועה: [סרטון] תודה! מכינה לכם את ההצעה. בינתיים, קצת עלינו בסרטון של פחות מדקה.
נועה: [ההצעה הקיימת: פרמיום ל-700 רשומות + קישור]
```

## Open points for Richard

1. WHO ENTERS (not changed, same as the old flow): the flow starts only on the FIRST message from an unknown number, when that message has an event word or a number ("חתונה 700"), or on a Meta-form lead's message. If the lead first writes "היי" and only the second message is "חתונה 700", the number is already a known lead and the flow does not start. The Worker has no automatic first message that asks for the event and the number of guests; if that message comes from WhatsApp Business or from the ad, tell me and the entry rule must change.
2. "נציגה שלנו מתקשרת": the same words as the old approved text. Confirm that this is the wording you want for the calls.
3. NEW RULE for your decision: "לא מעוניינים" / "לא רלוונטי" directly after the calls, hostess or design question is now read as the answer "no" (before: it stopped the flow as an opt-out). Only in the chat.
4. If sales_chat is switched off in the middle of a conversation, the waiting message is dropped and the conversation stops, with no Slack line.
5. "לא להתקשר" / "אל תתקשרו" as an answer to the calls question is taken by the general "do not call" handler before the flow sees it (it answers "סגור, לא נתקשר יותר" and the chat does not continue). Not changed here; it needs a decision.
6. The steering-attempt reply still leaves immediately (existing behaviour).
