// Backups: a complete, consistent copy of the database, taken while the site keeps running.
const fs = require('fs');
const path = require('path');

const KEEP = 14; // how many backups to keep

function pad(n) { return String(n).padStart(2, '0'); }

function backup(db, dataDir, { now = new Date(), keep = KEEP } = {}) {
  const folder = path.join(dataDir, 'backups');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const file = path.join(folder, `whistle-${stamp}.db`);
  // VACUUM INTO writes a clean copy that is safe even while the site is using the database.
  db.prepare('VACUUM INTO ?').run(file);
  fs.chmodSync(file, 0o600);
  // Delete the oldest copies beyond the number to keep.
  const all = fs.readdirSync(folder).filter((name) => /^whistle-\d{8}-\d{6}\.db$/.test(name)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.unlinkSync(path.join(folder, old));
  return file;
}

module.exports = { backup, KEEP };
