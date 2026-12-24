const S = {
  view: 'messages',
  config: null,
  debtors: [],
  vekaletler: [],
  messages: [],
  peers: [],
  activePeer: null,
  selectedDebtor: null,
  vQuery: '',
  tmpSchedule: null,
};

const TITLES = {
  messages: 'Mesajlaşma & Ağ',
  vekalet: 'Vekaletler (PDF)',
  debtors: 'Borçlular & Ödeme',
  settings: 'Bildirimler & Ayarlar',
};

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// ---------- Yardımcılar ----------
const $ = (s) => document.querySelector(s);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => iso(new Date());
const money = (n) => Number(n || 0).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const fileUrl = (p) => 'file://' + encodeURI((p.startsWith('/') ? '' : '/') + p.replace(/\\/g, '/'));
const cleanErr = (e) => (e.message || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const trDate = (s) => { const [y, m, d] = s.split('-'); return `${+d} ${MONTHS[m - 1]} ${y}`; };
const debtorPaid = (d) => d.odemeler.reduce((s, x) => s + Number(x.tutar), 0);

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function openModal(html, layer = 1) {
  const el = $(layer === 1 ? '#modal' : '#modal2');
  el.innerHTML = `<div class="modal-card">${html}</div>`;
  el.classList.remove('hidden');
}

function closeModal(layer = 1) {
  const el = $(layer === 1 ? '#modal' : '#modal2');
  el.classList.add('hidden');
  el.innerHTML = '';
}

function go(view) {
  S.view = view;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#title').textContent = TITLES[view];
  ({ messages: renderMessages, vekalet: renderVekalet, debtors: renderDebtors, settings: renderSettings })[view]();
}

// ---------- Mesajlaşma ve Ağ ----------
function renderMessages() {
  $('#view').innerHTML = `
    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h3>Yerel Ağdaki Cihazlar</h3><button class="btn small ghost" data-act="refresh">Yenile</button></div>
        <div id="peerList" class="list"></div>
        <p class="muted small">Aynı ağda SC programı açık olan bilgisayarlar burada görünür.</p>
      </section>
      <section class="card chat">
        <div class="card-head"><h3 id="chatTitle"></h3><span id="chatState"></span></div>
        <div id="chatBody" class="chat-body"></div>
        <div class="chat-input">
          <button class="icon-btn" data-act="attach" title="Dosya ekle">📎</button>
          <input id="msgInput" placeholder="Mesaj yazın..." />
          <button class="btn gold" data-act="send">Gönder</button>
        </div>
      </section>
    </div>`;
  renderPeers();
  renderChat();
}

function renderPeers() {
  const el = $('#peerList');
  if (!el) return;
  if (!S.peers.length) {
    el.innerHTML = '<div class="empty">Henüz cihaz bulunamadı. Diğer bilgisayarda programın açık olduğundan emin olun.</div>';
    return;
  }
  el.innerHTML = S.peers.map((p) => `
    <div class="row ${S.activePeer?.id === p.id ? 'selected' : ''}">
      <div class="avatar">${esc((p.name[0] || '?').toUpperCase())}</div>
      <div class="grow"><b>${esc(p.name)}</b><small>${esc(p.address)}</small></div>
      <button class="btn small gold" data-act="connect" data-id="${p.id}">Bağlan</button>
    </div>`).join('');
}

function renderChat() {
  const body = $('#chatBody');
  if (!body) return;
  const p = S.activePeer;
  const online = p && S.peers.some((x) => x.id === p.id);
  $('#chatTitle').textContent = p ? `Katip Masası • ${p.name}` : 'Bağlı cihaz seçilmedi';
  $('#chatState').innerHTML = p
    ? (online ? '<span class="online">● Bağlı</span>' : '<span class="offline">● Çevrimdışı</span>')
    : '';

  const list = S.messages.filter((m) => p && m.peerId === p.id);
  body.innerHTML = list.map((m) => `
    <div class="bubble ${m.dir === 'out' ? 'out' : 'in'}">
      ${m.kind === 'vekalet' ? '<div class="tag">Vekalet</div>' : ''}
      ${m.text ? `<div>${esc(m.text)}</div>` : ''}
      ${m.fileName ? `<div class="file" data-act="fopen" data-path="${esc(m.filePath)}">📄 ${esc(m.fileName)}</div>` : ''}
      <small>${new Date(m.time).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</small>
    </div>`).join('') || '<div class="empty">Henüz mesaj yok.</div>';
  body.scrollTop = body.scrollHeight;
}

async function refreshPeers() {
  S.peers = await api.peers();
  if (S.view === 'messages') { renderPeers(); renderChat(); }
}

async function connect(id) {
  const p = S.peers.find((x) => x.id === id);
  if (!p) return;
  S.activePeer = p;
  S.config = await api.saveDevice({ id: p.id, name: p.name });
  renderPeers();
  renderChat();
  toast(`${p.name} ile bağlantı kuruldu.`);
}

async function sendMessage(filePath = null) {
  if (!S.activePeer) return toast('Önce bir cihaza bağlanın.');
  const input = $('#msgInput');
  const text = input ? input.value.trim() : '';
  if (!text && !filePath) return;
  try {
    const m = await api.sendChat({ peerId: S.activePeer.id, text, filePath, kind: 'chat' });
    S.messages.push(m);
    if (input) input.value = '';
    renderChat();
  } catch (e) {
    toast(cleanErr(e));
  }
}

// ---------- Vekaletler ----------
function renderVekalet() {
  $('#view').innerHTML = `
    <section class="card full tall">
      <div class="card-head">
        <input id="vSearch" class="search" placeholder="Vekalet ara..." value="${esc(S.vQuery)}" />
        <button class="btn gold" data-act="vimport">+ PDF Yükle (Toplu)</button>
      </div>
      <div id="vList" class="list"></div>
    </section>`;
  drawVekaletList();
}

function drawVekaletList() {
  const el = $('#vList');
  if (!el) return;
  const q = S.vQuery.toLocaleLowerCase('tr');
  const items = S.vekaletler
    .filter((v) => v.name.toLocaleLowerCase('tr').includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr', { sensitivity: 'base', numeric: true }));
  el.innerHTML = items.length ? items.map((v) => `
    <div class="row">
      <div class="pdf-icon">PDF</div>
      <div class="grow link" data-act="vopen" data-id="${v.id}">
        <b>${esc(v.name)}</b><small>${new Date(v.addedAt).toLocaleDateString('tr-TR')}</small>
      </div>
      <button class="btn small ghost" data-act="vopen" data-id="${v.id}">Aç</button>
      <button class="btn small danger" data-act="vdel" data-id="${v.id}">Sil</button>
    </div>`).join('')
    : '<div class="empty">Henüz vekalet yok. "PDF Yükle" ile birden fazla dosya ekleyebilirsiniz.</div>';
}

async function importVekalet() {
  S.vekaletler = await api.importPdfs();
  drawVekaletList();
  toast('Vekaletler eklendi.');
}

function openViewer(id) {
  const v = S.vekaletler.find((x) => x.id === id);
  if (!v) return;
  const ov = document.createElement('div');
  ov.className = 'viewer';
  ov.innerHTML = `
    <div class="viewer-bar">
      <b>${esc(v.name)}</b>
      <button class="btn ghost" data-vact="print">🖨 Yazdır</button>
      <button class="btn gold" data-vact="send">📤 Gönder</button>
      <button class="btn ghost" data-vact="close">✕ Kapat</button>
    </div>
    <webview class="viewer-frame" src="${fileUrl(v.path)}" plugins></webview>`;
  document.body.appendChild(ov);
  const wv = ov.querySelector('webview');
  ov.addEventListener('click', (e) => {
    const act = e.target.closest('[data-vact]')?.dataset.vact;
    if (act === 'close') ov.remove();
    if (act === 'print') wv.print();
    if (act === 'send') openPeerPicker(v);
  });
}

function openPeerPicker(v) {
  if (!S.peers.length) return toast('Ağda bağlı cihaz yok.');
  openModal(`
    <h3>Vekaleti hangi cihaza gönderelim?</h3>
    <div class="list">${S.peers.map((p) => `
      <div class="row">
        <div class="grow"><b>${esc(p.name)}</b><small>${esc(p.address)}</small></div>
        <button class="btn small gold" data-act="sendv" data-id="${p.id}" data-path="${esc(v.path)}">Gönder</button>
      </div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-act="close-modal">Kapat</button></div>`);
}

async function sendVekalet(peerId, path) {
  try {
    const m = await api.sendChat({ peerId, text: 'Vekalet gönderildi.', filePath: path, kind: 'vekalet' });
    S.messages.push(m);
    closeModal(1);
    toast('Vekalet gönderildi.');
  } catch (e) {
    toast(cleanErr(e));
  }
}

// ---------- Borçlular ----------
function renderDebtors() {
  $('#view').innerHTML = `
    <div class="grid-2 debtors">
      <section class="card">
        <div class="card-head"><h3>Borçlular</h3><button class="btn gold" data-act="dadd">+ Borçlu Ekle</button></div>
        <div id="dList" class="list"></div>
      </section>
      <section class="card" id="dDetail"></section>
    </div>`;
  drawDebtorList();
  drawDebtorDetail();
}

function drawDebtorList() {
  const el = $('#dList');
  if (!el) return;
  el.innerHTML = S.debtors.length ? S.debtors.map((d) => {
    const kalan = d.borc - debtorPaid(d);
    return `
      <div class="row ${S.selectedDebtor === d.id ? 'selected' : ''}" data-act="dsel" data-id="${d.id}">
        <div class="avatar">${esc((d.ad[0] || '?').toUpperCase())}</div>
        <div class="grow"><b>${esc(d.ad)} ${esc(d.soyad)}</b><small>${esc(d.tur)}</small></div>
        <div class="amount ${kalan <= 0 ? 'ok' : 'warn'}">${kalan <= 0 ? 'Ödendi' : money(kalan)}</div>
      </div>`;
  }).join('') : '<div class="empty">Henüz borçlu eklenmedi.</div>';
}

function drawDebtorDetail() {
  const el = $('#dDetail');
  if (!el) return;
  const d = S.debtors.find((x) => x.id === S.selectedDebtor);
  if (!d) {
    el.innerHTML = '<div class="empty">Detay için listeden bir borçlu seçin.</div>';
    return;
  }
  const paid = debtorPaid(d);
  const kalan = d.borc - paid;
  el.innerHTML = `
    <div class="card-head">
      <h3>${esc(d.ad)} ${esc(d.soyad)}</h3>
      <button class="btn small danger" data-act="ddel" data-id="${d.id}">Kaldır</button>
    </div>
    <div class="stats">
      <div><small>Toplam Borç</small><b>${money(d.borc)}</b></div>
      <div><small>Ödenen</small><b class="ok">${money(paid)}</b></div>
      <div><small>Kalan</small><b class="warn">${money(kalan)}</b></div>
    </div>
    <p class="muted">Tür: ${esc(d.tur)} · Ödeme tarihleri:</p>
    <div class="chips">${(d.schedule?.dates || []).map((x) => `<span>${trDate(x)}</span>`).join('')}</div>
    <h4 style="margin:6px 0 0">Ödeme Listesi</h4>
    <div class="list">${d.odemeler.map((o) => `
      <div class="row"><span class="grow">${trDate(o.tarih)}</span><b>${money(o.tutar)}</b></div>`).join('') || '<div class="empty">Henüz ödeme yok.</div>'}
    </div>
    <div class="pay-form">
      <input id="payAmount" type="number" min="0" step="0.01" placeholder="Tutar (₺)" />
      <input id="payDate" type="date" value="${todayISO()}" />
      <button class="btn gold" data-act="pay" data-id="${d.id}">Ödeme Ekle</button>
    </div>`;
}

function openDebtorForm() {
  S.tmpSchedule = null;
  openModal(`
    <h3>Borçlu Ekle</h3>
    <div class="form-grid">
      <label>Ad<input id="fAd" /></label>
      <label>Soyad<input id="fSoyad" /></label>
      <label>Borç miktarı (₺)<input id="fBorc" type="number" min="0" step="0.01" /></label>
      <label>Tür
        <select id="fTur">
          <option>Kira</option><option>Senet</option><option>Çek</option><option>Alacak</option><option>Diğer</option>
        </select>
      </label>
      <label class="full">Ödeme tarihi
        <div class="date-field" data-act="dateopen" id="fDateView">Tarih seçmek için tıklayın</div>
      </label>
    </div>
    <div class="actions">
      <button class="btn ghost" data-act="close-modal">İptal</button>
      <button class="btn gold" data-act="dsave">Kaydet</button>
    </div>`);
}

function openDateChooser() {
  openModal(`
    <h3>Ödeme tarihi türü</h3>
    <div class="choice">
      <button class="choice-btn" data-act="dmode" data-mode="single">1. Belirli tarih
        <small>Gün, ay ve yıl seçin</small></button>
      <button class="choice-btn" data-act="dmode" data-mode="recurring">2. Tekrarlayan
        <small>Ayın belirli günü, aylar seçilir ve bitiş tarihine kadar sürer</small></button>
    </div>
    <div id="dmodeBody"></div>
    <div class="actions"><button class="btn ghost" data-act="close2">Kapat</button></div>`, 2);
}

function dmode(mode) {
  const body = $('#dmodeBody');
  if (mode === 'single') {
    body.innerHTML = `
      <label>Tarih<input type="date" id="sDate" value="${todayISO()}" /></label>
      <div class="actions"><button class="btn gold" data-act="dconfirm" data-mode="single">Tamam</button></div>`;
  } else {
    body.innerHTML = `
      <div class="form-grid">
        <label>Ayın günü
          <select id="rDay">${Array.from({ length: 31 }, (_, i) => `<option ${i === 14 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>
        </label>
        <label>Bitiş tarihine kadar<input type="date" id="rUntil" value="2027-01-15" /></label>
      </div>
      <label>Hangi aylarda?</label>
      <div class="months">${MONTHS.map((m, i) => `<label><input class="mo" type="checkbox" value="${i}" checked />${m}</label>`).join('')}</div>
      <p class="muted small">Örnek: 15 seçili, bitiş 15 Ocak 2027 → her ayın 15'i, Ocak 2027'ye kadar.</p>
      <div class="actions"><button class="btn gold" data-act="dconfirm" data-mode="recurring">Tamam</button></div>`;
  }
}

function buildRecurring(day, until, months) {
  const out = [];
  const end = new Date(until + 'T00:00');
  const t0 = new Date();
  t0.setHours(0, 0, 0, 0);
  let d = new Date(t0.getFullYear(), t0.getMonth(), 1);
  for (let i = 0; i < 240 && d <= end; i++) {
    const t = new Date(d.getFullYear(), d.getMonth(), day);
    if (t.getDate() === day && t >= t0 && t <= end && months.includes(t.getMonth())) out.push(iso(t));
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  return out;
}

function scheduleText(s) {
  if (!s) return '—';
  if (s.mode === 'single') return trDate(s.dates[0]);
  const months = s.months.length === 12 ? 'tüm aylar' : s.months.map((i) => MONTHS[i]).join(', ');
  return `Her ayın ${s.day}. günü (${months}) · ${trDate(s.until)}'a kadar · ${s.dates.length} ödeme`;
}

function confirmDate(mode) {
  if (mode === 'single') {
    const v = $('#sDate').value;
    if (!v) return toast('Tarih seçin.');
    S.tmpSchedule = { mode, dates: [v] };
  } else {
    const until = $('#rUntil').value;
    if (!until) return toast('Bitiş tarihi seçin.');
    const day = +$('#rDay').value;
    const months = [...document.querySelectorAll('.mo:checked')].map((c) => +c.value);
    if (!months.length) return toast('En az bir ay seçin.');
    const dates = buildRecurring(day, until, months);
    if (!dates.length) return toast('Seçimle eşleşen ödeme tarihi yok.');
    S.tmpSchedule = { mode, day, until, months, dates };
  }
  $('#fDateView').textContent = scheduleText(S.tmpSchedule);
  closeModal(2);
}

async function saveDebtor() {
  const ad = $('#fAd').value.trim();
  const soyad = $('#fSoyad').value.trim();
  const borc = +$('#fBorc').value;
  if (!ad) return toast('Ad girin.');
  if (!(borc > 0)) return toast('Borç miktarını girin.');
  if (!S.tmpSchedule) return toast('Ödeme tarihini seçin.');
  const d = {
    id: uid(), ad, soyad, borc,
    tur: $('#fTur').value,
    schedule: S.tmpSchedule,
    odemeler: [],
    createdAt: Date.now(),
  };
  S.debtors.push(d);
  S.tmpSchedule = null;
  S.selectedDebtor = d.id;
  await api.saveDebtors(S.debtors);
  closeModal(1);
  renderDebtors();
}

async function addPayment(id) {
  const d = S.debtors.find((x) => x.id === id);
  const tutar = +$('#payAmount').value;
  const tarih = $('#payDate').value;
  if (!(tutar > 0)) return toast('Tutar girin.');
  d.odemeler.push({ id: uid(), tarih, tutar });
  await api.saveDebtors(S.debtors);
  const kalan = d.borc - debtorPaid(d);
  api.notify('Ödeme alındı', `${d.ad} ${d.soyad}: ${money(tutar)} · ${kalan > 0 ? `Kalan ${money(kalan)}` : 'Borç kapandı'}`);
  renderDebtors();
}

async function deleteDebtor(id) {
  if (!confirm('Bu borçlu kaldırılsın mı?')) return;
  S.debtors = S.debtors.filter((d) => d.id !== id);
  S.selectedDebtor = null;
  await api.saveDebtors(S.debtors);
  renderDebtors();
}

// Ödeme tarihi gelince bir kez bildirim (aynı gün tekrar etmez)
function checkReminders() {
  const KEY = 'sc_reminders';
  const sent = new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));
  const today = todayISO();
  let changed = false;
  S.debtors.forEach((d) => {
    (d.schedule?.dates || []).forEach((dt) => {
      const k = d.id + dt;
      if (dt === today && !sent.has(k)) {
        sent.add(k);
        changed = true;
        api.notify('Bugün ödeme tarihi', `${d.ad} ${d.soyad} · Kalan ${money(d.borc - debtorPaid(d))}`);
      }
    });
  });
  if (changed) localStorage.setItem(KEY, JSON.stringify([...sent]));
}

// ---------- Ayarlar ----------
function renderSettings() {
  const c = S.config;
  $('#view').innerHTML = `
    <div class="grid-2" style="grid-template-columns: 1fr 1fr">
      <section class="card">
        <h3>Bu Bilgisayarın Profili</h3>
        <label>Cihaz / profil adı<input id="sName" value="${esc(c.deviceName)}" /></label>
        <label>Ağ anahtarı (aynı ağdaki tüm bilgisayarlarda aynı olmalı)
          <input id="sKey" type="password" value="${esc(c.networkKey)}" />
        </label>
        <div class="actions"><button class="btn gold" data-act="saveSettings">Kaydet</button></div>
      </section>
      <section class="card">
        <h3>Bildirimler</h3>
        <p class="muted">Gelen mesaj, dosya, ödeme ve ödeme tarihi bildirimleri.</p>
        <div class="actions" style="justify-content:flex-start">
          <span class="${c.notifications ? 'ok' : 'warn'}">${c.notifications ? '● Açık' : '● Kapalı'}</span>
          <button class="btn ghost" data-act="notifOn">${c.notifications ? 'Test bildirimi' : 'Bildirimleri aç'}</button>
        </div>
        <h3>Kayıtlı Cihazlar</h3>
        <div class="list">${(c.savedDevices || []).map((d) => `
          <div class="row"><div class="grow"><b>${esc(d.name)}</b></div>
          <button class="btn small danger" data-act="rmDevice" data-id="${d.id}">Kaldır</button></div>`).join('')
          || '<div class="empty">Henüz kayıtlı cihaz yok.</div>'}
        </div>
      </section>
    </div>`;
}

async function saveSettings() {
  S.config = await api.saveConfig({
    deviceName: $('#sName').value.trim() || S.config.deviceName,
    networkKey: $('#sKey').value || S.config.networkKey,
  });
  $('#profileName').textContent = S.config.deviceName;
  toast('Ayarlar kaydedildi.');
}

// ---------- Olay yönetimi (tek merkez) ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const { act, id } = el.dataset;
  switch (act) {
    case 'refresh': return refreshPeers();
    case 'connect': return connect(id);
    case 'send': return sendMessage();
    case 'attach': {
      const p = await api.pickFile();
      if (p) sendMessage(p);
      return;
    }
    case 'fopen': return api.openFile(el.dataset.path);
    case 'vimport': return importVekalet();
    case 'vopen': return openViewer(id);
    case 'vdel':
      if (confirm('Bu vekalet silinsin mi?')) {
        S.vekaletler = await api.deleteVekalet(id);
        drawVekaletList();
      }
      return;
    case 'sendv': return sendVekalet(id, el.dataset.path);
    case 'dadd': return openDebtorForm();
    case 'dateopen': return openDateChooser();
    case 'dmode': return dmode(el.dataset.mode);
    case 'dconfirm': return confirmDate(el.dataset.mode);
    case 'close2': return closeModal(2);
    case 'dsave': return saveDebtor();
    case 'dsel':
      S.selectedDebtor = id;
      drawDebtorList();
      drawDebtorDetail();
      return;
    case 'ddel': return deleteDebtor(id);
    case 'pay': return addPayment(id);
    case 'close-modal': return closeModal(1);
    case 'saveSettings': return saveSettings();
    case 'notifOn': {
      const ok = await api.requestNotifications();
      S.config.notifications = ok;
      closeModal(1);
      if (S.view === 'settings') renderSettings();
      toast(ok ? 'Bildirimler açıldı.' : 'Bildirimler bu sistemde desteklenmiyor.');
      return;
    }
    case 'rmDevice':
      S.config = await api.removeDevice(id);
      return renderSettings();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.target.id === 'msgInput' && e.key === 'Enter') sendMessage();
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'vSearch') {
    S.vQuery = e.target.value;
    drawVekaletList();
  }
});

// ---------- Başlangıç ----------
async function init() {
  const st = await api.getState();
  S.config = st.config;
  S.debtors = st.debtors;
  S.vekaletler = st.vekaletler;
  S.messages = st.messages;
  $('#profileName').textContent = S.config.deviceName;

  api.onMessage((m) => {
    S.messages.push(m);
    if (S.view === 'messages') renderChat();
    toast(`${m.peerName}: ${m.text || m.fileName || 'Yeni mesaj'}`);
  });

  document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  go('messages');

  refreshPeers();
  setInterval(refreshPeers, 4000);
  checkReminders();
  setInterval(checkReminders, 60000);

  runFirstSetup();
}

init();
