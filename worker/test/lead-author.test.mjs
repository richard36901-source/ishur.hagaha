// node --test worker/test/lead-author.test.mjs — 07/12/26: the real author of a lead note, not the owner of the monday token
import test from 'node:test'; import assert from 'node:assert/strict';
import { handleLeadsMonday, shapeUpdates, authorOf, AUTHOR_KEY, rememberAuthor } from '../leads-monday.js';
import { quickOutcome } from '../lead-quick.js';
const kv = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; };
const D = gql => ({ deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), okJson: o => new Response(JSON.stringify(o)), isAdmin: (env, k) => k === 'k', gql });

test('our "<name> · " prefix names the author and leaves the text; a monday person and an unknown prefix keep their name and full text', () => {
  const known = ['ריצארד', 'שלו', 'דנה'];
  assert.deepEqual(authorOf('שלו · לא עונה', 'Richard Tomskiy', { known }), { who: 'שלו', email: '', text: 'לא עונה' });
  assert.deepEqual(authorOf('צוות · ממתינה', 'Richard Tomskiy', { known }), { who: 'צוות', email: '', text: 'ממתינה' });
  assert.deepEqual(authorOf('דיברנו, חוזרת מחר', 'Richard Tomskiy', { known }), { who: 'Richard Tomskiy', email: '', text: 'דיברנו, חוזרת מחר' });
  assert.deepEqual(authorOf('מחיר · 2,400 ₪ לחבילה', 'Yossi Monday', { known }), { who: 'Yossi Monday', email: '', text: 'מחיר · 2,400 ₪ לחבילה' }, 'not one of our names: untouched');
  assert.deepEqual(authorOf('שלו · לא עונה', 'Richard Tomskiy', { author: { name: 'שלו', email: 'shalevdrix3@gmail.com' }, known: [] }), { who: 'שלו', email: 'shalevdrix3@gmail.com', text: 'לא עונה' }, 'the KV record wins and the prefix goes');
  assert.deepEqual(authorOf('שלו · לא עונה', 'Richard Tomskiy', { author: { name: 'שלו החדשה', email: 's@x.co' }, known: ['שלו'] }).text, 'לא עונה', 'a renamed user: the old prefix still goes');
  const rows = shapeUpdates([{ updates: [{ id: 7, text_body: 'שלו · לא עונה', created_at: 'T', creator: { name: 'Richard Tomskiy' } }, { id: 8, text_body: 'ראיתי, אחזור', created_at: 'T', creator: { name: 'Dana M' } }] }], { known });
  assert.deepEqual(rows, [{ id: '7', at: 'T', who: 'שלו', text: 'לא עונה' }, { id: '8', at: 'T', who: 'Dana M', text: 'ראיתי, אחזור' }]);
});

test('the route reads the author record of each update and the names of our users', async () => {
  const env = { MONDAY_API_TOKEN: 't', RATE: kv({ 'user:dana@x.co': JSON.stringify({ email: 'dana@x.co', name: 'דנה', role: 'staff' }) }) };
  await rememberAuthor(env, '41', { name: 'שלו', email: 'ShalevDrix3@gmail.com' });
  const gql = async () => ({ items: [{ updates: [{ id: 41, text_body: 'שלו · לא עונה', created_at: 'T1', creator: { name: 'Richard Tomskiy' } }, { id: 42, text_body: 'דנה · חזרה אליי', created_at: 'T2', creator: { name: 'Richard Tomskiy' } }, { id: 43, text_body: 'כתבתי במאנדיי', created_at: 'T3', creator: { name: 'Richard Tomskiy' } }] }] });
  const r = await (await handleLeadsMonday(new Request('https://x', { method: 'POST', body: JSON.stringify({ admin_key: 'k', updates_of: 'm5' }) }), env, '', D(gql))).json();
  assert.deepEqual(r.updates.map(u => [u.who, u.text, u.email || '']), [['שלו', 'לא עונה', 'shalevdrix3@gmail.com'], ['דנה', 'חזרה אליי', ''], ['Richard Tomskiy', 'כתבתי במאנדיי', '']]);
});

test('a quick outcome keeps who wrote it under the new update id', async () => {
  const env = { RATE: kv() };
  const gql = async (e, q) => (/create_update/.test(q) ? { create_update: { id: '991' } } : {});
  const r = await quickOutcome(env, 'm123', { outcome: 'לא ענה' }, { gql, who: 'שלו', email: 'shalevdrix3@gmail.com', now: 1 });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(env.RATE.m.get(AUTHOR_KEY('991'))), { name: 'שלו', email: 'shalevdrix3@gmail.com' });
});
