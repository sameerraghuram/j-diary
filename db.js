const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'journal.db');
const db = new Database(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS config (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS entries (
    id         TEXT    PRIMARY KEY,
    iv         TEXT    NOT NULL,
    ciphertext TEXT    NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const stmts = {
  getConfig:    db.prepare('SELECT value FROM config WHERE key = ?'),
  setConfig:    db.prepare('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)'),
  getEntries:   db.prepare('SELECT * FROM entries ORDER BY updated_at DESC'),
  getEntry:     db.prepare('SELECT * FROM entries WHERE id = ?'),
  insertEntry:  db.prepare('INSERT INTO entries (id, iv, ciphertext, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'),
  updateEntry:  db.prepare('UPDATE entries SET iv = ?, ciphertext = ?, updated_at = ? WHERE id = ?'),
  deleteEntry:  db.prepare('DELETE FROM entries WHERE id = ?'),
};

function getConfig(key) {
  const row = stmts.getConfig.get(key);
  return row ? row.value : null;
}

function setConfig(key, value) {
  stmts.setConfig.run(key, value);
}

function getEntries() {
  return stmts.getEntries.all();
}

function createEntry(id, iv, ciphertext) {
  const now = Date.now();
  stmts.insertEntry.run(id, iv, ciphertext, now, now);
  return stmts.getEntry.get(id);
}

function updateEntry(id, iv, ciphertext) {
  const now = Date.now();
  const result = stmts.updateEntry.run(iv, ciphertext, now, id);
  if (result.changes === 0) return null;
  return stmts.getEntry.get(id);
}

function deleteEntry(id) {
  return stmts.deleteEntry.run(id).changes > 0;
}

module.exports = { getConfig, setConfig, getEntries, createEntry, updateEntry, deleteEntry };
