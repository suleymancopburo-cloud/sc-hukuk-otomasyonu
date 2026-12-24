const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const dgram = require('dgram');
const crypto = require('crypto');
const { registerSetup } = require('./src/setup-main');

const DISCOVERY_PORT = 41234; // UDP: cihaz bulma
const MESSAGE_PORT = 41235;   // TCP: mesaj ve dosya
const MAX_FILE_MB = 25;

let win = null;
let config = null;
let debtors = [];
let vekaletler = [];
let messages = [];
const peers = new Map();
let udp = null;

app.setAppUserModelId('com.sc.hukuk'); // Windows bildirimleri için

// ---------- Veri yardımcıları ----------
const dataPath = (name) => path.join(app.getPath('userData'), name);
const readJSON = (name, fallback) => {
  try { return JSON.parse(fs.readFileSync(dataPath(name), 'utf8')); } catch { return fallback; }
};
const writeJSON = (name, data) => fs.writeFileSync(dataPath(name), JSON.stringify(data, null, 2));
const saveConfig = () => writeJSON('config.json', config);
const saveMessage = (msg) => { messages.push(msg); writeJSON('mesajlar.json', messages); return msg; };

function loadAll() {
  for (const d of ['vekaletler', 'gelen']) fs.mkdirSync(dataPath(d), { recursive: true });
  config = readJSON('config.json', null) || {
    id: crypto.randomUUID(),
    deviceName: os.hostname(),
    networkKey: 'SC-DEGISTIRIN-2026', // Tüm bilgisayarlarda aynı olmalı
    notifications: false,
    savedDevices: [],
  };
  debtors = readJSON('borclular.json', []);
  vekaletler = readJSON('vekaletler.json', []);
  messages = readJSON('mesajlar.json', []);
  saveConfig();
}

// ---------- Güvenlik: HMAC imzası ----------
const sign = (payload) =>
  crypto.createHmac('sha256', config.networkKey).update(JSON.stringify(payload)).digest('hex');

function verify(payload, sig) {
  try {
    const a = Buffer.from(sign(payload), 'hex');
    const b = Buffer.from(String(sig), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}

// ---------- Cihaz bulma (UDP yayını) ----------
function startDiscovery() {
  udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });

  udp.on('message', (msg, rinfo) => {
    try {
      const env = JSON.parse(msg.toString('utf8'));
      const p = env.payload;
      if (!p || p.id === config.id || !verify(p, env.sig)) return;
      peers.set(p.id, { id: p.id, name: p.name, port: p.port, address: rinfo.address, seen: Date.now() });
    } catch {}
  });

  udp.bind(DISCOVERY_PORT, () => udp.setBroadcast(true));

  setInterval(() => {
    const payload = { id: config.id, name: config.deviceName, port: MESSAGE_PORT };
    const buf = Buffer.from(JSON.stringify({ payload, sig: sign(payload) }));
    udp.send(buf, 0, buf.length, DISCOVERY_PORT, '255.255.255.255', () => {});
  }, 3000);

  setInterval(() => {
    for (const [id, p] of peers) if (Date.now() - p.seen > 12000) peers.delete(id);
  }, 4000);
}

// ---------- Mesaj sunucusu (TCP) ----------
function startServer() {
  const LIMIT = MAX_FILE_MB * 1024 * 1024 * 1.4 + 1024 * 1024;

  net.createServer((socket) => {
    let chunks = Buffer.alloc(0);
    socket.on('data', (c) => {
      chunks = Buffer.concat([chunks, c]);
      let i;
      while ((i = chunks.indexOf(10)) !== -1) {
        const line = chunks.subarray(0, i).toString('utf8');
        chunks = chunks.subarray(i + 1);
        handleEnvelope(line);
      }
      if (chunks.length > LIMIT) socket.destroy();
    });
    socket.on('error', () => {});
  }).listen(MESSAGE_PORT, '0.0.0.0');
}

function handleEnvelope(line) {
  let env;
  try { env = JSON.parse(line); } catch { return; }
  const p = env.payload;
  if (!p || !p.from || !verify(p, env.sig)) return;

  let fileName = null;
  let filePath = null;
  if (p.file) {
    fileName = path.basename(p.file.name).replace(/[^A-Za-z0-9._\- ğüşıöçĞÜŞİÖÇ]/g, '_');
    filePath = path.join(dataPath('gelen'), `${Date.now()}_${fileName}`);
    fs.writeFileSync(filePath, Buffer.from(p.file.data, 'base64'));
  }

  const msg = saveMessage({
    id: crypto.randomUUID(),
    peerId: p.from.id,
    peerName: p.from.name,
    dir: 'in',
    kind: p.kind || 'chat',
    text: p.text || '',
    fileName,
    filePath,
    time: new Date().toISOString(),
  });

  win?.webContents.send('message:received', msg);
  notifyOS(`${p.from.name} mesaj gönderdi`, fileName ? `Dosya: ${fileName}` : msg.text);
}

function sendEnvelope(peer, payload) {
  const full = { ...payload, from: { id: config.id, name: config.deviceName } };
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: peer.address, port: peer.port }, () => {
      sock.end(JSON.stringify({ payload: full, sig: sign(full) }) + '\n', resolve);
    });
    sock.on('error', reject);
    sock.setTimeout(15000, () => sock.destroy(new Error('Bağlantı zaman aşımına uğradı.')));
  });
}

async function sendChat(peerId, text = '', filePath = null, kind = 'chat') {
  const peer = peers.get(peerId);
  if (!peer) throw new Error('Cihaz ağda bulunamadı (çevrimdışı olabilir).');

  const payload = { kind, text };
  let fileName = null;
  if (filePath) {
    if (fs.statSync(filePath).size > MAX_FILE_MB * 1024 * 1024)
      throw new Error(`Dosya en fazla ${MAX_FILE_MB} MB olabilir.`);
    fileName = path.basename(filePath);
    payload.file = { name: fileName, data: fs.readFileSync(filePath).toString('base64') };
  }

  await sendEnvelope(peer, payload);
  return saveMessage({
    id: crypto.randomUUID(), peerId, peerName: peer.name, dir: 'out', kind,
    text, fileName, filePath, time: new Date().toISOString(),
  });
}

// ---------- Bildirim ----------
function notifyOS(title, body) {
  if (config.notifications && Notification.isSupported()) {
    new Notification({ title, body }).show();
  }
}

// ---------- Pencere ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1100,
    minHeight: 700,
    title: 'SC Hukuk Otomasyonu',
    backgroundColor: '#0d1520',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('state:get', () => ({ config, debtors, vekaletler, messages }));

  ipcMain.handle('debtors:save', (_e, list) => {
    debtors = list;
    writeJSON('borclular.json', debtors);
    return true;
  });

  ipcMain.handle('config:set', (_e, patch) => {
    config = { ...config, ...patch };
    saveConfig();
    return config;
  });

  ipcMain.handle('device:save', (_e, { id, name }) => {
    config.savedDevices = [...config.savedDevices.filter((d) => d.id !== id), { id, name }];
    saveConfig();
    return config;
  });

  ipcMain.handle('device:remove', (_e, id) => {
    config.savedDevices = config.savedDevices.filter((d) => d.id !== id);
    saveConfig();
    return config;
  });

  ipcMain.handle('peers:list', () =>
    [...peers.values()].map(({ id, name, address, port }) => ({ id, name, address, port })));

  ipcMain.handle('chat:send', (_e, args) =>
    sendChat(args.peerId, args.text, args.filePath, args.kind));

  ipcMain.handle('file:pick', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });

  ipcMain.handle('file:open', (_e, p) => shell.openPath(p));

  ipcMain.handle('vekalet:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!r.canceled) {
      for (const src of r.filePaths) {
        const name = path.basename(src).replace(/\.pdf$/i, '');
        const dest = dataPath(path.join('vekaletler', `${Date.now()}_${Math.random().toString(36).slice(2, 7)}.pdf`));
        fs.copyFileSync(src, dest);
        vekaletler.push({ id: crypto.randomUUID(), name, path: dest, addedAt: Date.now() });
      }
      writeJSON('vekaletler.json', vekaletler);
    }
    return vekaletler;
  });

  ipcMain.handle('vekalet:delete', (_e, id) => {
    const v = vekaletler.find((x) => x.id === id);
    if (v) {
      try { fs.unlinkSync(v.path); } catch {}
      vekaletler = vekaletler.filter((x) => x.id !== id);
      writeJSON('vekaletler.json', vekaletler);
    }
    return vekaletler;
  });

  ipcMain.handle('notify', (_e, { title, body }) => notifyOS(title, body));

  ipcMain.handle('notify:permission', () => {
    config.notifications = Notification.isSupported();
    saveConfig();
    if (config.notifications) {
      new Notification({ title: 'SC Hukuk Otomasyonu', body: 'Bildirimler açıldı.' }).show();
    }
    return config.notifications;
  });
}

// ---------- Uygulama yaşam döngüsü ----------
app.whenReady().then(() => {
  loadAll();
  registerIpc();
  registerSetup(() => win);
  startDiscovery();
  startServer();
  createWindow();
});

app.on('window-all-closed', () => app.quit());
