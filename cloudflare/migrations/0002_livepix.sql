CREATE TABLE IF NOT EXISTS livepix_triggers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  min_amount_cents INTEGER NOT NULL,
  kind TEXT NOT NULL,
  effect TEXT,
  package_id TEXT,
  animation_id TEXT,
  label TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS livepix_events (
  id TEXT PRIMARY KEY,
  type TEXT,
  amount_cents INTEGER,
  donor TEXT,
  effect_sent TEXT,
  created_at TEXT NOT NULL
);
INSERT INTO livepix_triggers (min_amount_cents, kind, effect, label, created_at) VALUES
  (500, 'native', 'confete', 'R$ 5 · Chuva de confetes', '2026-12-08T00:00:00.000Z'),
  (1000, 'native', 'neon', 'R$ 10 · Anel neon', '2026-12-08T00:00:00.000Z'),
  (2000, 'native', 'explosao', 'R$ 20 · Explosão dourada', '2026-12-08T00:00:00.000Z');
INSERT INTO livepix_triggers (min_amount_cents, kind, package_id, animation_id, label, created_at) VALUES
  (5000, 'library', 'arena-live', 'leao', 'R$ 50 · Leão', '2026-12-08T00:00:00.000Z'),
  (10000, 'library', 'arena-live', 'trofeu', 'R$ 100 · Taça do campeão', '2026-12-08T00:00:00.000Z');
