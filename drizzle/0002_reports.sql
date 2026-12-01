CREATE TABLE reports (
 id TEXT PRIMARY KEY,
 uid TEXT NOT NULL,
 question_id INTEGER NOT NULL,
 reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 created_at INTEGER NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 reviewed_by TEXT,
 reviewed_at INTEGER,
 UNIQUE(uid, question_id)
);
