-- ishur.io · D1 gate 2 (dual-write), 31/12/2026. Additive only: new columns, new tables, new indexes.
-- docs/D1-PLAN.md "Gate 2 as built". Written by worker/d1write.js behind KV cfg:d1_dual.
--
-- Every KV marker that gate 2 copies keeps three facts: its value (NULL = the key is not there), the time of the
-- last put/delete seen (*_ms, epoch ms; a late or repeated write never replaces a newer one), and when the KV key
-- expires (*_exp, epoch seconds; NULL = no TTL). A reader in gate 3 treats an expired value as absent, as KV does.

-- ── sends: one row per (token, wave, phone); one column set per KV marker ──
ALTER TABLE sends ADD COLUMN sent TEXT;          -- wsent:<token>:<wave>:<phone>
ALTER TABLE sends ADD COLUMN sent_ms INTEGER;
ALTER TABLE sends ADD COLUMN sent_exp INTEGER;
ALTER TABLE sends ADD COLUMN fail TEXT;          -- wfail: (strike count)
ALTER TABLE sends ADD COLUMN fail_ms INTEGER;
ALTER TABLE sends ADD COLUMN fail_exp INTEGER;
ALTER TABLE sends ADD COLUMN err TEXT;           -- wferr: (last Meta code)
ALTER TABLE sends ADD COLUMN err_ms INTEGER;
ALTER TABLE sends ADD COLUMN err_exp INTEGER;
ALTER TABLE sends ADD COLUMN dead TEXT;          -- wdead: (give-up code)
ALTER TABLE sends ADD COLUMN dead_ms INTEGER;
ALTER TABLE sends ADD COLUMN dead_exp INTEGER;
ALTER TABLE sends ADD COLUMN dlv TEXT;           -- wst: delivery status sent | delivered | read | failed
ALTER TABLE sends ADD COLUMN dlv_ms INTEGER;
ALTER TABLE sends ADD COLUMN dlv_exp INTEGER;
ALTER TABLE sends ADD COLUMN wa_ms INTEGER;      -- op time of wa_id (from wamid:<id>)

-- ── marks: KV markers that are a state, not a history: shirtry:<guest>:<day>, rsvpfinal:<guest> ──
CREATE TABLE IF NOT EXISTS marks (
  fam TEXT NOT NULL,                   -- shirtry | rsvpfinal
  k TEXT NOT NULL,                     -- the KV key after "<fam>:"
  guest_id TEXT,
  day TEXT,                            -- shirtry: the Israel day in the key
  value TEXT,                          -- NULL = the key was deleted
  at_ms INTEGER NOT NULL,
  exp INTEGER,
  PRIMARY KEY (fam, k)
);
CREATE INDEX IF NOT EXISTS marks_fam_day ON marks(fam, day);

-- ── messages: the log:<phone>:<ts> record ──
ALTER TABLE messages ADD COLUMN wa_id TEXT;      -- Meta wamid (the row id is always <phone>:<ts>, the KV key)
ALTER TABLE messages ADD COLUMN who TEXT;
ALTER TABLE messages ADD COLUMN tmpl TEXT;
ALTER TABLE messages ADD COLUMN extra TEXT;      -- the rest of the KV record (media, buttons, error…), JSON
ALTER TABLE messages ADD COLUMN at_ms INTEGER;
ALTER TABLE messages ADD COLUMN deleted_at TEXT;

-- ── answers_history: one row per answer write; dedupe makes a retry a no-op ──
ALTER TABLE answers_history ADD COLUMN dedupe TEXT;
ALTER TABLE answers_history ADD COLUMN answer TEXT;      -- the label written to the sheet (column W)
ALTER TABLE answers_history ADD COLUMN call_status TEXT;
ALTER TABLE answers_history ADD COLUMN confirmed INTEGER; -- 1 = the sheet writer confirmed the row; 0 = it answered "Accepted" only
CREATE UNIQUE INDEX IF NOT EXISTS answers_dedupe ON answers_history(dedupe);

-- ── team_items ──
ALTER TABLE team_items ADD COLUMN at_ms INTEGER;
ALTER TABLE team_items ADD COLUMN exp INTEGER;
ALTER TABLE team_items ADD COLUMN deleted_at TEXT;

-- ── per-day counters of the dual-write, per family ──
CREATE TABLE IF NOT EXISTS dual_stats (
  day TEXT NOT NULL,                   -- YYYY-MM-DD Israel
  fam TEXT NOT NULL,                   -- sends | calls | messages | answers | team
  written INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  dropped INTEGER NOT NULL DEFAULT 0,  -- never tried: queue full or the breaker was open
  PRIMARY KEY (day, fam)
);
