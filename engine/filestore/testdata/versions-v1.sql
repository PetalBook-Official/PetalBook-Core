PRAGMA user_version = 1;
CREATE TABLE change (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, at INTEGER NOT NULL);
CREATE TABLE text (blob TEXT PRIMARY KEY, size INTEGER NOT NULL, packed INTEGER NOT NULL, data BLOB NOT NULL);
CREATE TABLE version ( change INTEGER NOT NULL, n INTEGER NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL, was TEXT NOT NULL, page TEXT NOT NULL, mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL, old TEXT NOT NULL, PRIMARY KEY (change, n) ) WITHOUT ROWID;
CREATE INDEX version_page ON version(page, change, n) WHERE kind = 'removed';
CREATE INDEX version_path ON version(path, change, n);
CREATE INDEX version_was ON version(was, change) WHERE was <> '';
