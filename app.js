const APP_VERSION = '0.1.0';
const $ = id => document.getElementById(id);
let idToken = '';

for (let i = 0; i < 28; i++) $('days').appendChild(document.createElement('span'));
$('version').textContent = 'App ' + APP_VERSION;

function showOnline() {
  $('offline').hidden = navigator.onLine;
  $('save').disabled = $('read').disabled = !navigator.onLine;
}
addEventListener('online', showOnline);
addEventListener('offline', showOnline);
showOnline();

function startLogin() {
  google.accounts.id.initialize({
    client_id: CONFIG.CLIENT_ID,
    auto_select: true,
    callback: async response => {
      idToken = response.credential;
      try {
        const data = await api('read');
        $('login').hidden = true;
        $('test').hidden = false;
        show(data);
      } catch (e) { $('status').textContent = e.message; }
    }
  });
  google.accounts.id.renderButton($('google-button'), { size: 'large' });
  google.accounts.id.prompt();
}

async function api(action, payload) {
  const res = await fetch(CONFIG.API_URL, {
    method: 'POST',
    // text/plain રાખવાથી Apps Script સાથે CORS preflight થતો નથી
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload, idToken })
  });
  const out = await res.json();
  if (!out.ok) {
    if (out.code === 'AUTH') { $('login').hidden = false; }
    throw new Error(out.error);
  }
  return out.data;
}

function show(data) {
  $('result').textContent = data.record
    ? 'Sheet માં છે: ' + data.record.value + '\n' + new Date(data.record.updatedAt).toLocaleString('gu-IN')
    : 'Sheet માં હજુ કોઈ test નોંધ નથી.';
  $('version').textContent = `App ${APP_VERSION}, Schema ${data.schemaVersion}`;
}

async function run(action, payload, done) {
  $('status').textContent = 'રાહ જુઓ…';
  try {
    show(await api(action, payload));
    $('status').textContent = done;
  } catch (e) {
    $('status').textContent = 'કામ પૂરું ન થયું: ' + e.message;
  }
}
$('save').onclick = () => run('save', { value: $('note').value }, 'Google Sheet માં સાચવ્યું.');
$('read').onclick = () => run('read', null, 'Sheet માંથી વાંચ્યું.');
