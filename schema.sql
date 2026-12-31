-- The app’s own database (D1). The small Workers keep theirs in Durable Objects and make their tables themselves.
CREATE TABLE oauth_kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  exp INTEGER NOT NULL
);

CREATE TABLE program (
  version INTEGER PRIMARY KEY,
  status TEXT NOT NULL,
  body TEXT NOT NULL,
  proposed_by TEXT NOT NULL,
  rationale TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  updated_at TEXT NOT NULL,
  server_seq INTEGER NOT NULL
);

CREATE TABLE lift (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  equipment TEXT NOT NULL,
  setup_note TEXT,
  updated_at TEXT NOT NULL,
  server_seq INTEGER NOT NULL
);

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  program_version INTEGER NOT NULL,
  status TEXT NOT NULL,
  planned_start TEXT,
  calendar_event_id TEXT,
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  day_id TEXT
);

CREATE TABLE lift_result (
  session_id TEXT NOT NULL,
  lift_id TEXT NOT NULL,
  planned_lift_id TEXT NOT NULL,
  effort TEXT,
  updated_at TEXT NOT NULL,
  server_seq INTEGER NOT NULL,
  PRIMARY KEY (session_id, lift_id)
);

CREATE TABLE set_log (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  lift_id TEXT NOT NULL,
  set_index INTEGER NOT NULL,
  weight_lb REAL NOT NULL,
  target_reps INTEGER NOT NULL,
  reps INTEGER NOT NULL,
  logged_at TEXT NOT NULL,
  deleted_at TEXT,
  updated_at TEXT NOT NULL,
  server_seq INTEGER NOT NULL
);

CREATE TABLE server_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE entry (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  date TEXT,
  data TEXT NOT NULL,
  deleted_at TEXT,
  updated_at TEXT NOT NULL,
  server_seq INTEGER NOT NULL
);

CREATE TABLE use_log (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  what TEXT NOT NULL,
  screen TEXT,
  detail TEXT,
  lift TEXT,
  set_no INTEGER,
  session TEXT,
  n INTEGER,
  times INTEGER NOT NULL,
  app INTEGER
) WITHOUT ROWID;

CREATE TABLE chat (
  id TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  last INTEGER NOT NULL,
  n INTEGER NOT NULL,
  rev TEXT NOT NULL,
  plan INTEGER,
  show TEXT NOT NULL,
  msgs TEXT NOT NULL
);

CREATE TABLE chat_use (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  month TEXT NOT NULL,
  model TEXT NOT NULL,
  held INTEGER NOT NULL,
  cost INTEGER,
  calls INTEGER,
  fresh INTEGER,
  written INTEGER,
  cached INTEGER,
  out INTEGER
);

CREATE TABLE cal_event (
  event_id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  start TEXT,
  summary TEXT
);

INSERT INTO server_state VALUES ('seq', '1');
