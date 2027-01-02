PRAGMA user_version = 1;
CREATE TABLE todos ( id TEXT PRIMARY KEY, space_id TEXT, page_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', page_title TEXT NOT NULL DEFAULT '', remind_at INTEGER, sort_key INTEGER NOT NULL, tz TEXT NOT NULL DEFAULT '', rrule TEXT NOT NULL DEFAULT '', channels INTEGER NOT NULL DEFAULT 1, done_at INTEGER, fired_at INTEGER, lost_at INTEGER, late INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL, CHECK ((space_id IS NULL AND page_id = '') OR (space_id IS NOT NULL AND page_id <> '')) );
CREATE INDEX todos_done ON todos(done_at DESC, id) WHERE done_at IS NOT NULL;
CREATE INDEX todos_open ON todos(sort_key, id) WHERE done_at IS NULL;
CREATE UNIQUE INDEX todos_page ON todos(space_id, page_id);
