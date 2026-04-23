import { generateSalt, deriveKey, createVerifier, verifyKey, encrypt, decrypt } from './crypto.js';
import { api } from './api.js';

// ── State ─────────────────────────────────────────────────────────────────────

let cryptoKey     = null;  // CryptoKey — lives only in memory, never persisted
let entries       = [];    // [{id, title, content, createdAt, updatedAt}]
let activeId      = null;
let saveTimer     = null;
let saving        = false;

// ── DOM ───────────────────────────────────────────────────────────────────────

const el = id => document.getElementById(id);
const loading      = el('loading');
const screenSetup  = el('screen-setup');
const screenUnlock = el('screen-unlock');
const appEl        = el('app');
const entryList    = el('entry-list');
const viewEmpty    = el('view-empty');
const viewEdit     = el('view-edit');
const viewEntry    = el('view-entry');

// ── Screen helpers ────────────────────────────────────────────────────────────

const showLoading = () => loading.classList.remove('hidden');
const hideLoading = () => loading.classList.add('hidden');

function showScreen(name) {
  [screenSetup, screenUnlock, appEl].forEach(s => s.classList.add('hidden'));
  if (name === 'setup')   { screenSetup.classList.remove('hidden');  el('setup-password').focus(); }
  if (name === 'unlock')  { screenUnlock.classList.remove('hidden'); el('unlock-password').focus(); }
  if (name === 'journal')   appEl.classList.remove('hidden');
}

function showPanel(name) {
  [viewEmpty, viewEdit, viewEntry].forEach(v => v.classList.add('hidden'));
  if (name === 'empty') viewEmpty.classList.remove('hidden');
  if (name === 'edit')  viewEdit.classList.remove('hidden');
  if (name === 'entry') viewEntry.classList.remove('hidden');
}

// ── Formatting ────────────────────────────────────────────────────────────────

function fmtDate(ts) {
  const d   = new Date(ts);
  const now = new Date();
  const day = Math.floor((now - d) / 86_400_000);
  const t   = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (day === 0) return `Today at ${t}`;
  if (day === 1) return `Yesterday at ${t}`;
  if (day < 7)  return d.toLocaleDateString('en-US', { weekday: 'long' }) + ` at ${t}`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtDateShort(ts) {
  const d   = new Date(ts);
  const now = new Date();
  const day = Math.floor((now - d) / 86_400_000);
  if (day === 0) return 'Today';
  if (day === 1) return 'Yesterday';
  if (day < 7)  return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function stripMd(text) {
  return text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/#{1,6} /g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[-*+\d.] /gm, '')
    .replace(/\n+/g, ' ')
    .trim();
}

// ── Markdown renderer ─────────────────────────────────────────────────────────

function renderMd(md) {
  if (!md) return '';

  const inl = s => s
    .replace(/`([^`]+)`/g, (_, c) => `<code>${esc(c)}</code>`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/_([^_\n]+)_/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  const lines = md.split('\n');
  let html = '';
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.startsWith('```')) {
      i++;
      let code = '';
      while (i < lines.length && !lines[i].startsWith('```')) {
        code += (code ? '\n' : '') + lines[i++];
      }
      html += `<pre><code>${esc(code)}</code></pre>`;
      i++;
      continue;
    }

    // Heading
    const hm = line.match(/^(#{1,6}) (.+)/);
    if (hm) {
      html += `<h${hm[1].length}>${inl(hm[2])}</h${hm[1].length}>`;
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      html += `<blockquote><p>${inl(line.slice(2))}</p></blockquote>`;
      i++;
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1\1+$/.test(line.trim())) {
      html += '<hr>';
      i++;
      continue;
    }

    // Unordered list
    if (/^[*\-+] /.test(line)) {
      html += '<ul>';
      while (i < lines.length && /^[*\-+] /.test(lines[i])) {
        html += `<li>${inl(lines[i++].replace(/^[*\-+] /, ''))}</li>`;
      }
      html += '</ul>';
      continue;
    }

    // Ordered list
    if (/^\d+\. /.test(line)) {
      html += '<ol>';
      while (i < lines.length && /^\d+\. /.test(lines[i])) {
        html += `<li>${inl(lines[i++].replace(/^\d+\. /, ''))}</li>`;
      }
      html += '</ol>';
      continue;
    }

    // Empty line
    if (line.trim() === '') { i++; continue; }

    // Paragraph — collect consecutive plain lines
    let para = '';
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,6} |```|> |[*\-+] |\d+\. |([-*_])\2\2+$)/.test(lines[i])
    ) {
      para += (para ? '\n' : '') + lines[i++];
    }
    if (para) html += `<p>${inl(para).replace(/\n/g, '<br>')}</p>`;
  }

  return html;
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

function renderSidebar() {
  if (entries.length === 0) {
    entryList.innerHTML = '<div class="sidebar-empty">No entries yet.<br>Click + to start writing.</div>';
    return;
  }
  entryList.innerHTML = entries.map(e => `
    <div class="entry-item${e.id === activeId ? ' active' : ''}" data-id="${e.id}">
      <div class="entry-title">${esc(e.title || 'Untitled')}</div>
      <div class="entry-meta">
        <span class="entry-date">${fmtDateShort(e.updatedAt)}</span>
        ${e.content ? `<span class="entry-preview">${esc(stripMd(e.content).slice(0, 80))}</span>` : ''}
      </div>
    </div>
  `).join('');

  entryList.querySelectorAll('.entry-item').forEach(div => {
    div.addEventListener('click', () => openEntry(div.dataset.id));
  });
}

// ── Load entries ──────────────────────────────────────────────────────────────

async function loadEntries() {
  const encrypted = await api.getEntries();
  const results = await Promise.allSettled(
    encrypted.map(async e => {
      const json = await decrypt(cryptoKey, e.iv, e.ciphertext);
      return { id: e.id, ...JSON.parse(json) };
    })
  );
  entries = results
    .filter(r => r.status === 'fulfilled')
    .map(r => r.value)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  renderSidebar();
}

// ── Open / Edit entry ─────────────────────────────────────────────────────────

function openEntry(id) {
  const entry = entries.find(e => e.id === id);
  if (!entry) return;
  activeId = id;
  renderSidebar();

  el('view-title').textContent   = entry.title || 'Untitled';
  el('view-date').textContent    = fmtDate(entry.updatedAt);
  el('view-content').innerHTML   = renderMd(entry.content || '');
  showPanel('entry');
}

function editEntry(id) {
  const entry = entries.find(e => e.id === id);
  if (!entry) return;
  activeId = id;
  renderSidebar();

  el('edit-title').value   = entry.title || '';
  el('edit-content').value = entry.content || '';
  el('save-status').textContent = '';
  showPanel('edit');
  autoResize(el('edit-content'));

  // Focus title if new, content if existing
  entry.title ? el('edit-content').focus() : el('edit-title').focus();
}

function autoResize(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.max(400, ta.scrollHeight) + 'px';
}

// ── Save ──────────────────────────────────────────────────────────────────────

async function saveEntry() {
  if (!activeId || saving) return;
  saving = true;
  el('save-status').textContent = 'Saving…';

  try {
    const title   = el('edit-title').value.trim() || 'Untitled';
    const content = el('edit-content').value;
    const entry   = entries.find(e => e.id === activeId);
    if (!entry) return;

    entry.title     = title;
    entry.content   = content;
    entry.updatedAt = Date.now();

    const json = JSON.stringify({
      title:     entry.title,
      content:   entry.content,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    });
    const { iv, ciphertext } = await encrypt(cryptoKey, json);
    await api.updateEntry(activeId, iv, ciphertext);

    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    renderSidebar();
    el('save-status').textContent = 'Saved';
    setTimeout(() => {
      if (el('save-status').textContent === 'Saved') el('save-status').textContent = '';
    }, 2000);
  } catch (err) {
    el('save-status').textContent = 'Save failed';
    console.error(err);
  } finally {
    saving = false;
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  el('save-status').textContent = '';
  saveTimer = setTimeout(saveEntry, 1500);
}

// ── Create / Delete ───────────────────────────────────────────────────────────

async function createEntry() {
  const id  = crypto.randomUUID();
  const now = Date.now();
  const data = { title: '', content: '', createdAt: now, updatedAt: now };

  const { iv, ciphertext } = await encrypt(cryptoKey, JSON.stringify(data));
  await api.createEntry(id, iv, ciphertext);

  entries.unshift({ id, ...data });
  renderSidebar();
  editEntry(id);
}

async function deleteEntry(id) {
  if (!confirm('Delete this entry? This cannot be undone.')) return;
  await api.deleteEntry(id);
  entries = entries.filter(e => e.id !== id);
  if (activeId === id) { activeId = null; showPanel('empty'); }
  renderSidebar();
}

// ── Lock ──────────────────────────────────────────────────────────────────────

function lock() {
  clearTimeout(saveTimer);
  cryptoKey = null;
  entries   = [];
  activeId  = null;
  showScreen('unlock');
  el('unlock-password').value = '';
  el('unlock-error').classList.add('hidden');
}

// ── Password visibility toggle ────────────────────────────────────────────────

document.querySelectorAll('.toggle-pw').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    input.type = input.type === 'password' ? 'text' : 'password';
    btn.querySelector('.eye-icon').classList.toggle('hidden');
    btn.querySelector('.eye-off-icon').classList.toggle('hidden');
  });
});

// ── Setup form ────────────────────────────────────────────────────────────────

el('setup-form').addEventListener('submit', async e => {
  e.preventDefault();
  const pw      = el('setup-password').value;
  const confirm = el('setup-confirm').value;
  const errEl   = el('setup-error');
  const btn     = el('setup-btn');

  errEl.classList.add('hidden');

  if (pw.length < 8) {
    errEl.textContent = 'Password must be at least 8 characters.';
    return errEl.classList.remove('hidden');
  }
  if (pw !== confirm) {
    errEl.textContent = 'Passwords do not match.';
    return errEl.classList.remove('hidden');
  }

  btn.disabled = true;
  btn.textContent = 'Creating journal…';
  showLoading();

  try {
    const salt            = generateSalt();
    const key             = await deriveKey(pw, salt);
    const { iv, ciphertext } = await createVerifier(key);
    await api.setupConfig(salt, ciphertext, iv);
    cryptoKey = key;
    await loadEntries();
    hideLoading();
    showScreen('journal');
    showPanel('empty');
  } catch (err) {
    hideLoading();
    errEl.textContent = 'Setup failed — ' + err.message;
    errEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'Create Journal';
  }
});

// ── Unlock form ───────────────────────────────────────────────────────────────

el('unlock-form').addEventListener('submit', async e => {
  e.preventDefault();
  const pw    = el('unlock-password').value;
  const errEl = el('unlock-error');
  const btn   = el('unlock-btn');

  errEl.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Unlocking…';
  showLoading();

  try {
    const cfg = await api.getConfig();
    const key = await deriveKey(pw, cfg.salt);
    const ok  = await verifyKey(key, cfg.verifierIv, cfg.verifier);
    if (!ok) throw new Error('Incorrect password');
    cryptoKey = key;
    await loadEntries();
    hideLoading();
    showScreen('journal');
    showPanel('empty');
  } catch (err) {
    hideLoading();
    errEl.textContent = err.message === 'Incorrect password'
      ? 'Incorrect password.'
      : 'Failed to unlock. Please try again.';
    errEl.classList.remove('hidden');
    btn.disabled = false;
    btn.textContent = 'Unlock Journal';
    el('unlock-password').select();
  }
});

// ── Toolbar buttons ───────────────────────────────────────────────────────────

el('btn-new').addEventListener('click', createEntry);
el('btn-lock').addEventListener('click', lock);

el('btn-edit').addEventListener('click', () => activeId && editEntry(activeId));

el('btn-preview').addEventListener('click', async () => {
  clearTimeout(saveTimer);
  await saveEntry();
  if (activeId) openEntry(activeId);
});

el('btn-delete-edit').addEventListener('click', () => activeId && deleteEntry(activeId));
el('btn-delete-view').addEventListener('click', () => activeId && deleteEntry(activeId));

// ── Edit inputs ───────────────────────────────────────────────────────────────

el('edit-title').addEventListener('input', scheduleSave);
el('edit-content').addEventListener('input', () => {
  autoResize(el('edit-content'));
  scheduleSave();
});

// ── Init ──────────────────────────────────────────────────────────────────────

(async () => {
  showLoading();
  try {
    const cfg = await api.getConfig();
    hideLoading();
    showScreen(cfg.salt ? 'unlock' : 'setup');
  } catch {
    hideLoading();
  }
})();
