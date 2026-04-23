const express = require('express');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Config (salt + password verifier) ────────────────────────────────────────

app.get('/api/config', (req, res) => {
  res.json({
    salt:        db.getConfig('salt'),
    verifier:    db.getConfig('verifier'),
    verifierIv:  db.getConfig('verifier_iv'),
  });
});

app.post('/api/config', (req, res) => {
  if (db.getConfig('salt')) {
    return res.status(409).json({ error: 'Journal already initialised' });
  }
  const { salt, verifier, verifierIv } = req.body;
  if (!salt || !verifier || !verifierIv) {
    return res.status(400).json({ error: 'Missing fields' });
  }
  db.setConfig('salt', salt);
  db.setConfig('verifier', verifier);
  db.setConfig('verifier_iv', verifierIv);
  res.json({ ok: true });
});

// ── Entries ───────────────────────────────────────────────────────────────────

app.get('/api/entries', (req, res) => {
  res.json(db.getEntries());
});

app.post('/api/entries', (req, res) => {
  const { id, iv, ciphertext } = req.body;
  if (!id || !iv || !ciphertext) {
    return res.status(400).json({ error: 'Missing fields' });
  }
  const entry = db.createEntry(id, iv, ciphertext);
  res.status(201).json(entry);
});

app.put('/api/entries/:id', (req, res) => {
  const { iv, ciphertext } = req.body;
  if (!iv || !ciphertext) {
    return res.status(400).json({ error: 'Missing fields' });
  }
  const entry = db.updateEntry(req.params.id, iv, ciphertext);
  if (!entry) return res.status(404).json({ error: 'Not found' });
  res.json(entry);
});

app.delete('/api/entries/:id', (req, res) => {
  if (!db.deleteEntry(req.params.id)) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.json({ ok: true });
});

// ── Start ─────────────────────────────────────────────────────────────────────

app.listen(PORT, HOST, () => {
  console.log(`j-diary → http://${HOST}:${PORT}`);
});
