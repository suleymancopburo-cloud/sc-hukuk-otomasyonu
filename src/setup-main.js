const { ipcMain } = require('electron');
const { spawn, execFile } = require('child_process');

const TOOLS = {
  git: { id: 'Git.Git', name: 'Git', cmd: 'git' },
  node: { id: 'OpenJS.NodeJS.LTS', name: 'Node.js LTS', cmd: 'node' },
};

function hasCommand(cmd) {
  return new Promise((resolve) => {
    execFile('where.exe', [cmd], { windowsHide: true }, (err) => resolve(!err));
  });
}

function wingetInstall(id, send) {
  return new Promise((resolve, reject) => {
    const p = spawn('winget', [
      'install', '--id', id, '-e', '--silent',
      '--accept-package-agreements', '--accept-source-agreements',
    ], { windowsHide: true });
    p.stdout.on('data', (d) => send(d.toString()));
    p.stderr.on('data', (d) => send(d.toString()));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Çıkış kodu ${code}`))));
  });
}

function registerSetup(getWin) {
  ipcMain.handle('setup:status', async () => {
    const status = { winget: await hasCommand('winget') };
    for (const [key, t] of Object.entries(TOOLS)) status[key] = await hasCommand(t.cmd);
    return status;
  });

  ipcMain.handle('setup:install', async (_e, keys) => {
    const send = (text) => getWin()?.webContents.send('setup:log', text);
    const results = {};
    for (const key of keys) {
      const t = TOOLS[key];
      if (!t) continue;
      send(`\n${t.name} kuruluyor...\n`);
      try {
        await wingetInstall(t.id, send);
        results[key] = 'ok';
        send(`${t.name} kuruldu.\n`);
      } catch (err) {
        results[key] = err.message;
        send(`${t.name} kurulamadı: ${err.message}\n`);
      }
    }
    send('\nİşlem bitti.\n');
    return results;
  });
}

module.exports = { registerSetup };
