-- Optional semantic indexes. Never return content from a vector alone.
CREATE TABLE IF NOT EXISTS sources(
 owner TEXT NOT NULL, thread TEXT NOT NULL, id TEXT NOT NULL, vector TEXT NOT NULL UNIQUE,
 PRIMARY KEY(owner,thread,id)
);
CREATE TRIGGER IF NOT EXISTS purge_source AFTER DELETE ON turns
BEGIN
 INSERT OR IGNORE INTO trash SELECT vector,'vector' FROM sources WHERE owner=old.owner AND thread=old.thread AND id=old.id;
 DELETE FROM sources WHERE owner=old.owner AND thread=old.thread AND id=old.id;
END;
CREATE INDEX IF NOT EXISTS fact_vectors ON facts(owner,vector) WHERE vector IS NOT NULL;
