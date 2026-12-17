const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { open, MIGRATIONS } = require('../src/db');
const { backup } = require('../src/backup');
const admin = require('../src/admin');

test('a backup is a complete, readable copy, and only the newest ones are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-backup-'));
  const db = open(path.join(dir, 'whistle.db'));
  const leagueId = admin.createLeague(db, 'Backup League');
  admin.createUser(db, { leagueId, email: 'a@example.com', name: 'A', role: 'assignor', password: 'a long password' });

  const files = [];
  for (let i = 0; i < 4; i++) files.push(backup(db, dir, { now: new Date(2026, 11, 1, 3, 0, i), keep: 3 }));
  assert.ok(!fs.existsSync(files[0]), 'the oldest copy is removed');
  assert.ok(files.slice(1).every((f) => fs.existsSync(f)));
  assert.equal(fs.statSync(files[3]).mode & 0o077, 0, 'only the owner can read a backup');

  const copy = new DatabaseSync(files[3], { readOnly: true });
  assert.equal(copy.prepare('SELECT name FROM leagues').get().name, 'Backup League');
  assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  copy.close();
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test('the database file is private to its owner and the shape is versioned', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-db-'));
  const file = path.join(dir, 'whistle.db');
  const db = open(file);
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  assert.equal(db.prepare('SELECT MAX(version) AS v FROM schema_version').get().v, MIGRATIONS.length);
  db.close();
  const again = open(file); // opening twice must not repeat the setup
  assert.equal(again.prepare('SELECT COUNT(*) AS n FROM schema_version').get().n, MIGRATIONS.length);
  again.close();
  fs.rmSync(dir, { recursive: true });
});
