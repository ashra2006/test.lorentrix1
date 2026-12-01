CREATE TABLE sessions (token TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE attempts (uid TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'active', answers TEXT NOT NULL DEFAULT '{}', warnings INTEGER NOT NULL DEFAULT 0, started INTEGER NOT NULL, finished INTEGER);
--> statement-breakpoint
CREATE TABLE events (id TEXT PRIMARY KEY, uid TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE throttles (id TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);
