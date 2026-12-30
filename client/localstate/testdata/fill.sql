INSERT INTO meta(key, value) VALUES ('created', '1796083200000'), ('seeded', '1');
INSERT INTO spaces(id, path, name, inbox, personal, position, created, sync, remote, pinned_at, visited_at, account)
VALUES ('0A0A0A0A0A', '', '我的笔记', '收集箱', 1, 1, 1796083200000, 'local', '{}', 1796083300000, 1796083400000, ''),
       ('0B0B0B0B0B', '', 'Garden', 'Inbox', 0, 2, 1796083200000, 'server', '{}', NULL, NULL, 'acc1');
INSERT INTO drafts(space_id, page_id, user_id, base_rev, version, created, updated, held, due, applying, meta, body)
VALUES ('0A0A0A0A0A', '0C0C0C0C0C', 'local', 'rev1', 'v1', 1796083500000, 1796083600000, 0, 1796083700000, 0, '{"title":"河边"}', '写了一半，还没有保存。
Half written, and nowhere else.
'),
       ('0B0B0B0B0B', '0D0D0D0D0D', 'local', 'rev2', 'v2', 1796083500000, 1796083600000, 1, 1796083700000, 0, '{}', 'held back');
INSERT INTO favorites(user_id, space_id, kind, target, position, created) VALUES ('local', '0A0A0A0A0A', 'page', '0C0C0C0C0C', 1, 1796083500000);
INSERT INTO folder_moves(space_id, from_path, to_path, created) VALUES ('0A0A0A0A0A', 'Wood', 'Forest', 1796083500000);
INSERT INTO notifications(id, user_id, tenant_id, kind, ref, payload, created, read_at) VALUES ('n1', 'local', '', 'page', '', '{}', 1796083500000, NULL);
INSERT INTO notification_seen(user_id, key, sig, seen) VALUES ('local', 'page', 's1', 1796083500000);
INSERT INTO accounts(id, origin, person, name, personal_done, created) VALUES ('acc1', 'https://notes.example.com', 'bo', 'Bo', 1, 1796083200000);
INSERT INTO account_credentials(account, id, kind, state, ended_copies, pending, created) VALUES ('acc1', 'app', 'app', 'ok', '', 0, 1796083200000);
INSERT INTO copies(id, account, space, credential, name, personal, role, branch, assets, max_file, state, reason, shared, looked, unsent, held, move, removing, confirm, synced, created, gone_seen, gone_for, gone_lost, aside)
VALUES ('0B0B0B0B0B', 'acc1', 'SRV1', 'app', 'Garden', 0, 'editor', 'main', '', 10485760, 'ready', '', 'c0ffee', 'c0ffee', 2, '[]', '', '', 0, 1796083600000, 1796083200000, NULL, 0, 0, '{}');
INSERT INTO copy_sends(copy, change_id, base, cut, files, accepted, created) VALUES ('0B0B0B0B0B', 'ch1', 'c0ffee', 'cut1', '[{"path":"Alder.md","blob":"b1"}]', '', 1796083600000);
INSERT INTO copy_confirms(account, space, created) VALUES ('acc1', 'SRV2', 1796083600000);
INSERT INTO copy_assets(account, space, path, blob, size, used) VALUES ('acc1', 'SRV1', '0D0D0D0D0D/lake.png', 'b2', 22, 1796083600000);
