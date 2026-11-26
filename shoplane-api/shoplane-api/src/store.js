// A small JSON-file database. Fine for a portfolio project or prototype;
// swap for PostgreSQL/SQLite when you need concurrency or large data.
const fs = require('fs');
const path = require('path');
const { buildSeed } = require('./seed');

const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json');
let db = null;

function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function load() {
  if (db) return db;
  if (fs.existsSync(DATA_FILE)) {
    db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } else {
    db = buildSeed();
    save();
  }
  return db;
}

function reset() {
  db = buildSeed();
  save();
  return db;
}

function collection(name) {
  const data = load();
  if (!Array.isArray(data[name])) data[name] = [];
  return data[name];
}

module.exports = { load, save, reset, collection, DATA_FILE };
