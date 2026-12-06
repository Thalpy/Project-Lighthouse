-- Closed-trial admission, idle reclamation, separate participant and keeper quotas,
-- notice acknowledgements and credential revocation. Apply after 0001.
ALTER TABLE workspaces ADD COLUMN idle_expires_at TEXT NOT NULL DEFAULT '';
ALTER TABLE workspaces ADD COLUMN notice_version TEXT NOT NULL DEFAULT '';
ALTER TABLE workspaces ADD COLUMN notice_ack_at TEXT;
ALTER TABLE workspaces ADD COLUMN revoked_at TEXT;
ALTER TABLE workspaces ADD COLUMN invitation_hash TEXT;
UPDATE workspaces SET idle_expires_at=min(expires_at,strftime('%Y-%m-%dT%H:%M:%fZ',created_at,'+14 days'));
CREATE INDEX workspaces_idle ON workspaces(idle_expires_at);
CREATE INDEX posts_author_workspace ON posts(author,workspace_id);
CREATE TABLE invitations(token_hash TEXT PRIMARY KEY,created_at TEXT NOT NULL,expires_at TEXT NOT NULL);
CREATE INDEX invitations_expiry ON invitations(expires_at);
CREATE TRIGGER invitation_capacity BEFORE INSERT ON invitations BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM invitations)>=20 THEN RAISE(ABORT,'LH_CAPACITY') END;
END;
ALTER TABLE daily_usage ADD COLUMN participant_posts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE daily_usage ADD COLUMN keeper_posts INTEGER NOT NULL DEFAULT 0;
-- Conservative accounting on the migration day for any previously created posts.
UPDATE daily_usage SET participant_posts=created_posts,keeper_posts=created_posts;
DROP TRIGGER workspace_capacity;
CREATE TRIGGER workspace_capacity BEFORE INSERT ON workspaces BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM invitations WHERE token_hash=NEW.invitation_hash AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) THEN RAISE(ABORT,'LH_INVITATION') END;
 SELECT CASE WHEN (SELECT count(*) FROM workspaces)>=100 THEN RAISE(ABORT,'LH_CAPACITY') END;
 INSERT OR IGNORE INTO daily_usage(day) VALUES(substr(NEW.created_at,1,10));
 UPDATE daily_usage SET created_workspaces=created_workspaces+1 WHERE day=substr(NEW.created_at,1,10) AND created_workspaces<20;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'LH_CAPACITY') END;
 DELETE FROM invitations WHERE token_hash=NEW.invitation_hash;
END;
CREATE TRIGGER forget_invitation AFTER INSERT ON workspaces BEGIN
 UPDATE workspaces SET invitation_hash=NULL WHERE id=NEW.id;
END;
DROP TRIGGER post_capacity;
CREATE TRIGGER post_capacity BEFORE INSERT ON posts BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM posts WHERE author=NEW.author)>=CASE NEW.author WHEN 'participant' THEN 1500 ELSE 500 END THEN RAISE(ABORT,'LH_CAPACITY') END;
 SELECT CASE WHEN (SELECT count(*) FROM posts WHERE workspace_id=NEW.workspace_id AND author=NEW.author)>=CASE NEW.author WHEN 'participant' THEN 40 ELSE 10 END THEN RAISE(ABORT,'LH_CAPACITY') END;
 INSERT OR IGNORE INTO daily_usage(day) VALUES(substr(NEW.created_at,1,10));
 UPDATE daily_usage SET created_posts=created_posts+1,participant_posts=participant_posts+(NEW.author='participant'),keeper_posts=keeper_posts+(NEW.author='keeper')
 WHERE day=substr(NEW.created_at,1,10) AND ((NEW.author='participant' AND participant_posts<150) OR (NEW.author='keeper' AND keeper_posts<50));
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'LH_CAPACITY') END;
END;
-- Only successful participant posts renew the idle lifetime, never polling or rejected writes.
CREATE TRIGGER renew_idle AFTER INSERT ON posts WHEN NEW.author='participant' BEGIN
 UPDATE workspaces SET idle_expires_at=max(idle_expires_at,min(expires_at,strftime('%Y-%m-%dT%H:%M:%fZ',NEW.created_at,'+14 days'))) WHERE id=NEW.workspace_id;
END;
