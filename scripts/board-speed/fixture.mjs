/* board-speed: an invented /api/status answer in the real shape (28/11/2026). No real client data: names, phones and
   ids are generated. statusFixture(195) is the size of a typical board, statusFixture(1200) the stress case. */
const FIRST = ['נועה', 'יוסי', 'דנה', 'אבי', 'מיכל', 'רון', 'שירה', 'עומר', 'תמר', 'איתי', 'הילה', 'גיל'];
const LAST = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'דהן', 'אברהם', 'פרידמן', 'אזולאי', 'שפירא'];
export const TOKEN = '00000000-1111-4222-8333-444444444444';
export function statusFixture(n = 195) {
  const guests = []; const t = { invitations: n, confirmed: 0, confirmed_seats: 0, declined: 0, undecided: 0, pending: 0, awaiting_call: 0 };
  for (let i = 0; i < n; i++) {
    const m = i % 20; const status = m < 5 ? 'confirmed' : m < 11 ? 'declined' : m < 12 ? 'undecided' : m < 16 ? 'pending' : 'awaiting_call';
    const seats = status === 'confirmed' ? 1 + (i % 3) : 1; t[status]++; if (status === 'confirmed') t.confirmed_seats += seats;
    const sent = i % 49 === 48 ? 'failed' : i % 65 === 64 ? 'retrying' : 'sent';
    guests.push({ id: 'G-00000000-' + (i + 1), name: FIRST[i % FIRST.length] + ' ' + LAST[(i * 7) % LAST.length] + (i >= 120 ? ' ' + (i + 1) : ''), phone: '05' + String(10000000 + i * 37).slice(0, 8),
      status, seats, table: status === 'confirmed' && i % 2 ? String(1 + (i % 18)) : '', self: false, tries: status === 'awaiting_call' ? 2 : 0,
      call_ans: status === 'confirmed' || status === 'declined' ? 'ענה בוואטסאפ' : '', at: status === 'pending' ? '' : '2026-11-19', at_ts: status === 'pending' ? '' : '2026-11-19T11:47:46',
      sent, sent_code: sent === 'failed' ? '131026' : '', delivery: sent !== 'sent' ? '' : i % 4 ? 'read' : 'delivered', arrived: 0 });
  }
  const send = (key, label, date, status, extra = {}) => ({ key, label, date, status, editable: false, ...extra });
  return { ok: true, stop: null, pick_date: [],
    event: { name1: 'נועה', name2: 'יוסי', occasion: 'חתונה', occasion_label: 'חתונה', event_date: '2026-12-20', reception_time: '19:30', venue_name: 'אולם הדוגמה', venue_city: 'תל אביב', plan: 'פרמיום', guests_tier: String(Math.ceil(n / 100) * 100), cancelled: false, image_url: '', paid_sum: 279 },
    totals: t, guests,
    sends: [
      send('invite', 'ההזמנה ואישור ההגעה', '2026-11-12', 'sent', { sent_n: n - 2, stats: { answered: 54, confirmed: 24, declined: 30, undecided: 0 }, sent_at: '2026-11-12 13:42', state_he: 'נשלח ב-12/11 13:42 · ' + (n - 2) + ' נשלחו' }),
      send('reminder', 'תזכורת למתלבטים', '2026-11-22', 'sent', { sent_n: 135, stats: { answered: 21, confirmed: 4, declined: 17, undecided: 0 }, sent_at: '2026-11-22 09:42', state_he: 'נשלח ב-22/11 09:42 · 135 נשלחו' }),
      send('calls', 'שיחה טלפונית למתלבטים', '2026-11-23', 'sent', { auto: true, queued: 0, stats: { answered: 12, confirmed: 4, declined: 7, undecided: 1, dialed: 110, no_answer: 75, waiting: 0, later: 23, later_confirmed: 4, later_declined: 11, later_undecided: 8, moved: 0 }, state_he: 'בוצע ב-23/11 · חויגו 110 · ענו 12' }),
      send('event_day', 'תזכורת עם הכתובת', '2026-12-20', 'scheduled', { auto: true, state_he: 'מתוזמן ל-20/12' }),
      send('day_after', 'הודעת תודה לאורחים', '2026-12-21', 'scheduled', { auto: true, state_he: 'מתוזמן ל-21/12' }),
    ],
    tier: { key: 'bronze', name: 'ארד', events: 1, referrals: 0 }, referral_code: '00000000', pub: '99999999-1111-4222-8333-444444444444', viewer: null,
    venue: { commit: 80, recommended: 122, ready: true, ok: false, diff: -42 }, next_attempt: '2026-11-29',
    changes: { cancel_paid: false, postpone_paid: false, cancel_notice_sent: false, invited_for: '2026-12-20' },
    media: { image_url: '', video_url: '', first_send: '2026-11-12', editable: false }, gifts: { bit: '', paybox: '', on: false },
    checkin: { enabled: false, hostess: false, event_day: false, arrived_total: 0, arrived_people: 0 }, subevents: [], custom_template: null,
    invoice: null, invoices: [], referral: { code: '00000000', count: 0, credit: 0 } };
}
