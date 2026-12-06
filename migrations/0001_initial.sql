CREATE TABLE workspaces (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL,
 name TEXT NOT NULL,
 model TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL
);
CREATE INDEX workspaces_expiry ON workspaces(expires_at);
CREATE TABLE posts (
 id TEXT PRIMARY KEY,
 workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('message','scratchpad')),
 author TEXT NOT NULL CHECK(author IN ('participant','keeper')),
 content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 4000),
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL
);
CREATE INDEX posts_workspace ON posts(workspace_id,created_at,id);
CREATE INDEX posts_expiry ON posts(expires_at);
CREATE TABLE daily_usage (day TEXT PRIMARY KEY, created_workspaces INTEGER NOT NULL DEFAULT 0, created_posts INTEGER NOT NULL DEFAULT 0);
-- Each trigger and insert runs as a single SQLite statement. Deletion does not replenish daily creation quotas.
CREATE TRIGGER workspace_capacity BEFORE INSERT ON workspaces BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM workspaces)>=100 THEN RAISE(ABORT,'LH_CAPACITY') END;
 INSERT OR IGNORE INTO daily_usage(day) VALUES(substr(NEW.created_at,1,10));
 UPDATE daily_usage SET created_workspaces=created_workspaces+1 WHERE day=substr(NEW.created_at,1,10) AND created_workspaces<20;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'LH_CAPACITY') END;
END;
CREATE TRIGGER post_capacity BEFORE INSERT ON posts BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM posts)>=2000 THEN RAISE(ABORT,'LH_CAPACITY') END;
 SELECT CASE WHEN (SELECT count(*) FROM posts WHERE workspace_id=NEW.workspace_id)>=50 THEN RAISE(ABORT,'LH_CAPACITY') END;
 INSERT OR IGNORE INTO daily_usage(day) VALUES(substr(NEW.created_at,1,10));
 UPDATE daily_usage SET created_posts=created_posts+1 WHERE day=substr(NEW.created_at,1,10) AND created_posts<200;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'LH_CAPACITY') END;
END;
