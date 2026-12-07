/* 07/12/26: who wrote a lead update we created in monday (the token is Richard's, so monday names him). No imports: leads-sync.js,
   lead-quick.js and leads-monday.js all use it without an import cycle. Read back in leads-monday.js shapeUpdates. */
export const AUTHOR_KEY = id => 'updauthor:' + String(id || '');
export const BOT_NAMES = ['צוות', 'מערכת', 'נועה', 'שיר'];
export async function rememberAuthor(env, updId, { name = '', email = '' } = {}) {
  if (!env || !env.RATE || !updId) return;
  try { await env.RATE.put(AUTHOR_KEY(updId), JSON.stringify({ name: String(name || '').slice(0, 40), email: String(email || '').toLowerCase().slice(0, 120) }), { expirationTtl: 400 * 86400 }); } catch {}
}
