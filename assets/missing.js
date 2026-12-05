/* 05/12/2026 "מה חסר היום" (next/today.html): one list from two answers the server already computes, red first.
     plan  = GET /api/ops/plan?period=today  → status.problems[]  (worker/ops-plan.js todayStatus: Telnyx, Make, 131042, pause, cap…)
     brain = GET /api/ops/brain              → findings.open[]    (worker/brain.js CHECKS: templates, day_plan_gap, stuck rounds…)
   Nothing is computed again here: this only orders, and drops a brain finding the plan already says in plainer words.
   IshurMissing.merge(plan, brain) → [{red, title, text, href, label, src}] */
(function (root) {
  /* brain check → the plan problem that says the same thing */
  var SAME = { make_down: 'make', snapshot_fail: 'make', noa_billing: '131042', 'balances_low:telnyx': 'telnyx_balance' };
  var SEV = { P0: 0, P1: 1, P2: 2, P3: 3 };
  function merge(plan, brain) {
    var out = [], have = {};
    var probs = (plan && plan.status && plan.status.problems) || [];
    probs.forEach(function (p) {
      if (!p || !p.title_he) return;
      have[String(p.code || '')] = 1;
      out.push({ red: !!p.needs_you, rank: p.needs_you ? 0 : 5, title: String(p.title_he), text: [p.cause_he, p.fix_he].filter(Boolean).join(' · '),
        href: p.fix_url || p.deep_link || '/ops.html', label: p.fix_label_he || 'לסקירה', src: 'plan' });
    });
    var open = (brain && brain.findings && brain.findings.open) || [];
    open.forEach(function (f) {
      if (!f || !f.title_he || (f.status !== 'fail' && f.status !== 'warn')) return;
      var id = String(f.id || ''), base = id.split(':')[0];
      if (have[SAME[id]] || have[SAME[base]]) return;
      var sev = SEV[f.severity] == null ? 3 : SEV[f.severity];
      var red = f.status === 'fail' && (sev <= 1 || base === 'template_watch');   /* a template Meta refused stops a send: red whatever its grade */
      out.push({ red: red, rank: (red ? 1 : 6) + sev / 10, title: String(f.title_he), text: String(f.detail || ''), href: 'brain.html', label: 'למוח', src: 'brain' });
    });
    out.sort(function (a, b) { return a.rank - b.rank; });
    return out.map(function (x) { return { red: x.red, title: x.title, text: x.text, href: x.href, label: x.label, src: x.src }; });
  }
  var api = { merge: merge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.IshurMissing = api;
})(typeof window !== 'undefined' ? window : globalThis);
