CREATE TABLE IF NOT EXISTS packages (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, version TEXT NOT NULL,
  runtime_entry TEXT NOT NULL, message_type TEXT NOT NULL,
  animation_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS animations (
  package_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
  duration REAL NOT NULL, trigger_id TEXT NOT NULL, source_html TEXT, preview TEXT,
  PRIMARY KEY(package_id,id), FOREIGN KEY(package_id) REFERENCES packages(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_animations_category ON animations(category);
CREATE TABLE IF NOT EXISTS login_attempts (
  ip_hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, package_id TEXT, created_at TEXT NOT NULL
);
