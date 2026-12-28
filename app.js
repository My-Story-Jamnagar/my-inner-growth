const APP_VERSION = '0.3.0';
const $ = id => document.getElementById(id);
let idToken = '', db, currentId, syncing = false;

const deviceId = localStorage.getItem('deviceId') || crypto.randomUUID();
localStorage.setItem('deviceId', deviceId);

function done(req) {
  return new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
}
function openDb() {
  const req = indexedDB.open('inner-growth', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('notes', { keyPath: 'recordId' });
  return done(req);
}
const allNotes = () => done(db.transaction('notes').objectStore('notes').getAll());

// વાંચવું અને લખવું એક જ transaction માં, જેથી ફેરફાર ગુમાય નહીં
function change(id, fn) {
  return new Promise((ok, fail) => {
    const tx = db.transaction('notes', 'readwrite');
    const store = tx.objectStore('notes');
    store.get(id).onsuccess = e => { const next = fn(e.target.result); if (next) store.put(next); };
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

async function saveDraft() {
  const text = $('note').value;
  if (!currentId) {
    if (!text) return;
    currentId = crypto.randomUUID();
  }
  const now = new Date().toISOString();
  try {
    await change(currentId, old => ({
      ...(old || { recordId: currentId, revision: 0, createdAt: now, entryDate: new Date().toLocaleDateString('en-CA') }),
      freeNotes: text, updatedAt: now, dirty: true
    }));
    $('status').textContent = 'આ ફોનમાં સચવાયું. Sync બાકી છે.';
    render();
  } catch (e) { $('status').textContent = 'ફોનમાં સાચવી ન શકાયું! લખાણ copy કરી લો.'; }
}

const dayId = () => 'course-day-' + String($('day').value).padStart(2, '0');

async function saveDay(toggle) {
  const id = dayId(), text = $('answer').value, now = new Date().toISOString();
  try {
    await change(id, old => {
      const n = old || { recordId: id, revision: 0, createdAt: now, entryDate: new Date().toLocaleDateString('en-CA') };
      const done = toggle ? !n.done : !!n.done;
      return { ...n, freeNotes: text, done, completedAt: done ? n.completedAt || now : '', updatedAt: now, dirty: true };
    });
    $('status').textContent = 'આ ફોનમાં સચવાયું. Sync બાકી છે.';
    render();
  } catch (e) { $('status').textContent = 'ફોનમાં સાચવી ન શકાયું! લખાણ copy કરી લો.'; }
}

async function showDay() {
  const i = $('day').value - 1;
  const n = (await allNotes()).find(x => x.recordId === dayId());
  $('lesson').textContent = LESSONS[i] ? LESSONS[i][0] : 'આ દિવસનો પાઠ હવે પછી ઉમેરાશે.';
  $('task').textContent = LESSONS[i] ? LESSONS[i][1] : 'તમારી નોંધ';
  $('answer').value = n ? n.freeNotes : '';
  $('complete').textContent = n && n.done ? 'પૂર્ણ થયું (બદલવા દબાવો)' : 'આ દિવસ પૂર્ણ કરો';
}

async function sync() {
  if (syncing) return;
  if (!navigator.onLine) return void ($('status').textContent = 'ઇન્ટરનેટ નથી. લખાણ ફોનમાં સુરક્ષિત છે.');
  if (!idToken) { $('login').hidden = false; return void ($('status').textContent = 'Sync માટે sign in કરો.'); }
  syncing = true;
  $('status').textContent = 'Sync ચાલુ છે…';
  try {
    const sent = (await allNotes()).filter(n => n.dirty && !n.conflict);
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'sync', idToken,
        payload: { deviceId, changes: sent.map(n => ({ ...n, baseRevision: n.revision })) } })
    });
    const out = await res.json();
    if (!out.ok) {
      if (out.code === 'AUTH') { idToken = ''; $('login').hidden = false; }
      throw new Error(out.error);
    }
    const data = out.data;
    for (const a of data.accepted) {
      const s = sent.find(n => n.recordId === a.recordId);
      await change(a.recordId, n => n && { ...n, revision: a.revision, dirty: n.updatedAt !== s.updatedAt });
    }
    for (const c of data.conflicts) await change(c.recordId, n => n && { ...n, conflict: c });
    for (const r of data.records) {
      await change(r.recordId, n => (!n || (!n.dirty && r.revision > n.revision)) ? r : null);
    }
    const left = (await allNotes()).filter(n => n.dirty).length;
    $('status').textContent = left ? `${left} નોંધનું sync બાકી છે.` : 'બધું sync થઈ ગયું.';
    $('version').textContent = `App ${APP_VERSION}, Schema ${data.schemaVersion}`;
  } catch (e) {
    $('status').textContent = 'Sync ન થયું, લખાણ ફોનમાં છે: ' + e.message;
  } finally {
    syncing = false;
    render();
  }
}

function add(parent, tag, text) {
  const el = parent.appendChild(document.createElement(tag));
  el.textContent = text;
  return el;
}

async function resolve(n, choice) {
  const server = n.conflict;
  if (choice === 'both') {
    const copy = { ...n, recordId: crypto.randomUUID(), revision: 0, dirty: true };
    delete copy.conflict;
    delete copy.done;
    await change(copy.recordId, () => copy);
  }
  await change(n.recordId, old => {
    if (choice !== 'phone') return { ...server, dirty: false };
    const next = { ...old, revision: server.revision, dirty: true };
    delete next.conflict;
    return next;
  });
  render();
  sync();
}

async function render() {
  const notes = (await allNotes()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const current = notes.find(n => n.recordId === currentId);
  if (current && !current.dirty && $('note').value !== current.freeNotes) $('note').value = current.freeNotes;
  $('list').textContent = '';
  const byId = Object.fromEntries(notes.map(n => [n.recordId, n]));
  [...$('days').children].forEach((dot, i) => dot.classList.toggle('done', !!byId['course-day-' + String(i + 1).padStart(2, '0')]?.done));
  const day = byId[dayId()];
  if (day && !day.dirty && $('answer').value !== day.freeNotes) $('answer').value = day.freeNotes;
  $('complete').textContent = day?.done ? 'પૂર્ણ થયું (બદલવા દબાવો)' : 'આ દિવસ પૂર્ણ કરો';
  for (const n of notes.filter(x => x.conflict || !x.recordId.startsWith('course-'))) {
    const box = add($('list'), 'div', '');
    box.className = 'note';
    add(box, 'small', (n.recordId.startsWith('course-') ? 'દિવસ ' + Number(n.recordId.slice(-2)) + ' · ' : '') + n.entryDate + (n.conflict ? ' · બે અલગ ફેરફાર છે' : n.dirty ? ' · sync બાકી' : ' · sync થયું'));
    add(box, 'div', n.freeNotes);
    if (n.conflict) {
      add(box, 'small', 'Cloud ની નકલ:');
      add(box, 'div', n.conflict.freeNotes);
      [['phone', 'આ ફોનની રાખો'], ['cloud', 'Cloud ની રાખો'], ['both', 'બંને રાખો']].forEach(([key, label]) => {
        add(box, 'button', label).onclick = () => resolve(n, key);
      });
    } else {
      const edit = add(box, 'button', 'ખોલો અને સુધારો');
      edit.className = 'plain';
      edit.onclick = () => { currentId = n.recordId; $('note').value = n.freeNotes; $('note').focus(); };
    }
  }
}

function loadLogin() {
  if (window.google || !navigator.onLine) return;
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.onload = () => {
    google.accounts.id.initialize({
      client_id: CONFIG.CLIENT_ID,
      auto_select: true,
      callback: r => { idToken = r.credential; $('login').hidden = true; sync(); }
    });
    google.accounts.id.renderButton($('google-button'), { size: 'large' });
    google.accounts.id.prompt();
  };
  document.head.appendChild(s);
}

function showNet() {
  $('net').textContent = navigator.onLine ? '' : 'ઇન્ટરનેટ નથી. લખતા રહો, ફોનમાં સચવાશે.';
}
addEventListener('online', () => { showNet(); loadLogin(); sync(); });
addEventListener('offline', showNet);

for (let i = 0; i < 28; i++) $('days').appendChild(document.createElement('span'));
$('version').textContent = 'App ' + APP_VERSION;
TITLES.forEach((t, i) => $('day').add(new Option(`દિવસ ${i + 1}: ${t}`, i + 1)));
$('day').onchange = () => { localStorage.setItem('day', $('day').value); showDay(); };
$('day').value = localStorage.getItem('day') || 1;
$('answer').oninput = () => saveDay(false);
$('complete').onclick = () => saveDay(true);
$('note').oninput = saveDraft;
$('sync').onclick = sync;
$('new').onclick = () => { currentId = undefined; $('note').value = ''; $('note').focus(); };

openDb().then(d => { db = d; showDay(); render(); showNet(); loadLogin(); navigator.storage?.persist?.(); })
  .catch(() => { $('note').disabled = $('answer').disabled = true; $('status').textContent = 'આ browser માં સાચવી શકાતું નથી. Incognito બંધ કરો.'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
