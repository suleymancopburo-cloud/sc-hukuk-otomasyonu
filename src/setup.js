api.onSetupLog((t) => {
  const el = document.querySelector('#stLog');
  if (!el) return;
  el.classList.remove('hidden');
  el.textContent += t;
  el.scrollTop = el.scrollHeight;
});

async function runFirstSetup(force = false) {
  if (!force && localStorage.getItem('sc_setup_done')) return;
  const status = await api.setupStatus();
  const tools = [
    { key: 'git', label: 'Git', desc: 'Kaynak koddan güncelleme için (geliştiriciler)' },
    { key: 'node', label: 'Node.js LTS', desc: 'Geliştirme ortamı için (isteğe bağlı)' },
  ].filter((t) => !status[t.key]);

  openModal(`
    <h3>Kurulum Sihirbazı</h3>
    <p class="muted">Programın normal kullanımı için ek bir kurulum gerekmez. Aşağıdakiler isteğe bağlıdır.</p>
    <label class="row-check"><input type="checkbox" id="stNotify" checked />
      <span><b>Bildirimleri aç</b><small class="muted"> Gelen mesaj, dosya ve ödeme uyarıları</small></span></label>
    ${tools.length
      ? tools.map((t) => `
        <label class="row-check"><input type="checkbox" class="stTool" value="${t.key}" />
          <span><b>${t.label}</b><small class="muted"> ${t.desc}</small></span></label>`).join('')
      : '<p class="ok small">İsteğe bağlı bileşenlerin tümü zaten kurulu.</p>'}
    ${status.winget ? '' : '<p class="warn small">winget bulunamadı. Bileşen kurulumu yapılamaz.</p>'}
    <pre id="stLog" class="log hidden"></pre>
    <div class="actions">
      <button class="btn ghost" id="stSkip">Atla</button>
      <button class="btn gold" id="stRun">Kur ve Başlat</button>
    </div>`);

  const finish = () => {
    localStorage.setItem('sc_setup_done', '1');
    closeModal(1);
  };
  document.querySelector('#stSkip').onclick = finish;

  document.querySelector('#stRun').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Kuruluyor...';
    if (document.querySelector('#stNotify').checked) {
      S.config.notifications = await api.requestNotifications();
    }
    const keys = [...document.querySelectorAll('.stTool:checked')].map((c) => c.value);
    if (keys.length && status.winget) await api.setupInstall(keys);
    toast('Kurulum tamamlandı.');
    finish();
  };
}
