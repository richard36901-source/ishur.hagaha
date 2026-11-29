/* ============================================================================
   ishur.io · Shir's prompt: "כמה תהיו?" only when the event asks it + the shuttle / own-question fields (29/11/2026)
   ----------------------------------------------------------------------------
   PREPARED, NOT APPLIED. Nothing here runs by itself and the Worker never calls it.

     dry run (default; reads the live agent, prints what would change, writes nothing):
       RETELL_KEY=key_xxx SHIR_AGENT_ID=agent_xxx node worker/scripts/shir-ask-seats.mjs
     apply (one PATCH to the agent's Retell LLM):
       RETELL_KEY=key_xxx SHIR_AGENT_ID=agent_xxx node worker/scripts/shir-ask-seats.mjs --apply

   What it changes on the Retell LLM of that agent (and nothing else):
     1. general_prompt  += BLOCK below, once (the marker makes a second run a no-op). The block is appended at the
        end and says it overrides the earlier "כמה תהיו?" step, so it does not depend on the wording of the live
        prompt (the repo has no current copy of it: setup-shir.mjs and .sdlc/voice-agent/shir-prompt.md are older).
     2. the tool record_rsvp_outcome gets three OPTIONAL parameters — shuttle, food, custom_answer — the names the
        Worker already reads (event-settings.js followupsFromRetell). Existing parameters are left as they are.
   The variables the block reads are sent with every call by the Worker (shir.js FOLLOWUP_KEYS), always present and
   empty when off: ask_seats, ask_shuttle, shuttle_details, ask_food, food_options, custom_question, custom_options.
   Details and the test call to make afterwards: docs/SHIR-ASK-SEATS-2026-11-29.md
   ========================================================================== */
export const MARK = '[ishur:after-yes-v1]';
export const BLOCK = `

## אחרי "כן" — מה שואלים ${MARK}
הסעיף הזה גובר על כל הוראה קודמת בפרומפט לגבי "כמה תהיו?" ולגבי שאלות אחרי אישור הגעה.

כמה מגיעים:
- אם {{ask_seats}} הוא "כן": שאלי "מעולה! כמה תהיו?" כרגיל, ושלחי את המספר ב-party_size.
- אם {{ask_seats}} ריק: אל תשאלי כמה מגיעים ואל תזכירי מספר. קראי לכלי עם outcome="מגיע" בלי party_size (הכמות נלקחת מהרשימה של בעלי השמחה). רק אם האורח אומר מספר מיוזמתו, שלחי אותו ב-party_size.

שאלות המשך, רק אחרי "כן", כל אחת פעם אחת ובקצרה, ורק אם המשתנה שלה לא ריק:
- הסעה, אם {{ask_shuttle}} הוא "כן": "יש הסעה לאירוע. תרצו להצטרף?" אם יש פרטים, אמרי אותם לפני השאלה: {{shuttle_details}}. את התשובה שלחי ב-shuttle: "כן" או "לא".
- אוכל, אם {{ask_food}} הוא "כן": "יש לכם העדפה באוכל?" האפשרויות: {{food_options}}. שלחי ב-food אחת מהאפשרויות בדיוק כפי שהיא כתובה.
- שאלה של בעלי השמחה, אם {{custom_question}} לא ריק: שאלי אותה במילים האלה: {{custom_question}}. אם {{custom_options}} לא ריק, אלה התשובות האפשריות: {{custom_options}} — הציעי אותן בקצרה ושלחי ב-custom_answer אחת מהן בדיוק. אחרת שלחי ב-custom_answer את התשובה כפי שנאמרה, בקצרה.
אם האורח לא רוצה לענות על שאלת המשך, עברי הלאה בלי ללחוץ ואל תשלחי את השדה שלה.
אל תקראי בקול סוגריים מסולסלים או שם של משתנה. משתנה ריק = לא שואלים.`;

export const TOOL = 'record_rsvp_outcome';
export const TOOL_PARAMS = {
  shuttle: { type: 'string', enum: ['כן', 'לא'], description: 'רק אם נשאלה שאלת ההסעה: האם מצטרפים להסעה' },
  food: { type: 'string', description: 'רק אם נשאלה שאלת האוכל: אחת מהאפשרויות שב-food_options, בדיוק כפי שהיא כתובה' },
  custom_answer: { type: 'string', description: 'רק אם נשאלה השאלה של בעלי השמחה: התשובה (אחת מ-custom_options אם יש כאלה)' },
};

/* the change, pure: → { patch (what to PATCH, {} = nothing to do), notes[] } */
export function planChange(llm) {
  const notes = [], patch = {};
  const prompt = String((llm && llm.general_prompt) || '');
  if (!prompt) notes.push('general_prompt is empty or missing: check this is the right LLM before applying');
  if (prompt.includes(MARK)) notes.push('prompt: the block is already there, left as it is');
  else { patch.general_prompt = prompt.replace(/\s+$/, '') + BLOCK + '\n'; notes.push('prompt: the block is appended at the end (' + BLOCK.length + ' characters)'); }
  for (const v of ['ask_seats', 'ask_shuttle', 'custom_options']) if (!prompt.includes('{{' + v + '}}') && !BLOCK.includes('{{' + v + '}}')) notes.push('variable not read anywhere: ' + v);
  const tools = Array.isArray(llm && llm.general_tools) ? llm.general_tools : [];
  const i = tools.findIndex(t => t && t.name === TOOL);
  if (i < 0) notes.push('tool ' + TOOL + ' not found in general_tools: the three answer fields were NOT added (add them by hand, or the answers will only come from the post-call analysis)');
  else {
    const t = tools[i], params = (t.parameters && typeof t.parameters === 'object') ? t.parameters : { type: 'object', properties: {} };
    if ((params.required || []).includes('party_size')) notes.push('WARNING: party_size is REQUIRED on the tool, and the block tells Shir to leave it out when the event does not ask: make it optional in the Retell dashboard before applying');
    const props = { ...(params.properties || {}) }; const added = [];
    for (const [k, def] of Object.entries(TOOL_PARAMS)) if (!props[k]) { props[k] = def; added.push(k); }
    if (added.length) { const next = tools.slice(); next[i] = { ...t, parameters: { ...params, properties: props } }; patch.general_tools = next; notes.push('tool: optional parameters added: ' + added.join(', ') + ' (required stays ' + JSON.stringify(params.required || []) + ')'); }
    else notes.push('tool: the three optional parameters are already there');
  }
  return { patch, notes };
}

const isMain = (() => { try { return import.meta.url === new URL('file://' + process.argv[1]).href; } catch { return false; } })();
if (isMain) {
  const KEY = process.env.RETELL_KEY, AGENT = process.env.SHIR_AGENT_ID, apply = process.argv.includes('--apply');
  if (!KEY || !AGENT) { console.error('RETELL_KEY and SHIR_AGENT_ID are needed. Dry run: RETELL_KEY=… SHIR_AGENT_ID=… node worker/scripts/shir-ask-seats.mjs'); process.exit(1); }
  const api = async (method, path, body) => {
    const r = await fetch('https://api.retellai.com' + path, { method, headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error(method + ' ' + path + ' → ' + r.status + ' ' + JSON.stringify(j).slice(0, 400)); process.exit(1); }
    return j;
  };
  const agent = await api('GET', '/get-agent/' + AGENT);
  const llmId = agent.response_engine && agent.response_engine.llm_id;
  if (!llmId) { console.error('this agent has no Retell LLM (response_engine: ' + JSON.stringify(agent.response_engine) + '): nothing to change here'); process.exit(1); }
  const llm = await api('GET', '/get-retell-llm/' + llmId);
  const { patch, notes } = planChange(llm);
  console.log('agent ' + AGENT + ' (' + (agent.agent_name || '') + ') · llm ' + llmId + ' · prompt ' + String(llm.general_prompt || '').length + ' characters');
  for (const n of notes) console.log(' - ' + n);
  if (!Object.keys(patch).length) { console.log('nothing to change.'); process.exit(0); }
  if (!apply) { console.log('\nDRY RUN: nothing was written. The block that would be appended:\n' + BLOCK + '\n\nAdd --apply to write it.'); process.exit(0); }
  await api('PATCH', '/update-retell-llm/' + llmId, patch);
  const after = await api('GET', '/get-retell-llm/' + llmId);
  console.log(String(after.general_prompt || '').includes(MARK) ? 'applied: the live prompt carries the block. Make the test calls in docs/SHIR-ASK-SEATS-2026-11-29.md before the next dial.' : 'PATCH returned OK but the block is NOT in the prompt that came back: check the agent in the Retell dashboard (a published version may need a new version).');
}
