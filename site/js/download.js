// ── popup de download do app (plataformas: Windows já disponível,
//    Android em breve) ──

function openDownloadModal(){
  document.getElementById('download-overlay')?.classList.add('open');
  document.addEventListener('keydown', downloadModalKey);
}

function closeDownloadModal(){
  document.getElementById('download-overlay')?.classList.remove('open');
  document.removeEventListener('keydown', downloadModalKey);
}

function downloadBgClose(e){
  if(e.target === document.getElementById('download-overlay')) closeDownloadModal();
}

function downloadModalKey(e){ if(e.key === 'Escape') closeDownloadModal(); }

async function downloadWindowsInstaller(event){
  event.preventDefault();
  const link = event.currentTarget;
  if(link.dataset.preparing === '1') return;
  link.dataset.preparing = '1';
  const desc = link.querySelector('.dl-desc');
  const original = desc?.textContent || 'Instalador .exe · Windows 10/11';
  try {
    if(desc) desc.textContent = 'Preparando instalador: lendo a versão…';
    const response = await fetch('/downloads/latest.json', { cache: 'no-store' });
    if(!response.ok) throw new Error('Não foi possível ler a versão publicada.');
    const manifest = await response.json();
    let parts = manifest.installer_parts || [];
    if(!parts.length && manifest.installer) parts = [{ url: manifest.installer, size: 0 }];
    if(!parts.length) throw new Error('O instalador não está publicado.');

    const files = [];
    let done = 0;
    const total = Number(manifest.installer_size || parts.reduce((n, p) => n + Number(p.size || 0), 0));
    for(let i = 0; i < parts.length; i++){
      const item = typeof parts[i] === 'string' ? { url: parts[i] } : parts[i];
      const partResponse = await fetch(item.url, { cache: 'no-store' });
      if(!partResponse.ok) throw new Error(`Falha ao baixar a parte ${i + 1}.`);
      const blob = await partResponse.blob();
      if(item.size && blob.size !== Number(item.size)) throw new Error(`A parte ${i + 1} veio incompleta.`);
      files.push(blob);
      done += blob.size;
      if(desc) desc.textContent = `Preparando instalador: ${Math.min(100, Math.round(done * 100 / (total || done)))}%`;
    }
    if(total && done !== total) throw new Error('O instalador baixado está incompleto.');
    const installer = new Blob(files, { type: 'application/vnd.microsoft.portable-executable' });
    const url = URL.createObjectURL(installer);
    const save = document.createElement('a');
    save.href = url;
    save.download = 'AetherTrade-Setup.exe';
    document.body.appendChild(save);
    save.click();
    save.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    closeDownloadModal();
  } catch(error) {
    if(desc) desc.textContent = error.message || 'Falha no download. Clique para tentar novamente.';
    delete link.dataset.preparing;
    return;
  }
  delete link.dataset.preparing;
  if(desc) desc.textContent = original;
}

// ── aviso automático pós-login ──
// Mostra o popup sozinho, UMA VEZ, pra quem já tinha login antes dessa
// feature de download existir (marca em localStorage depois de mostrar).
// Chamado a partir de finishLogin() em js/auth.js.
const DOWNLOAD_ANNOUNCE_LS_KEY = 'aether-download-announced-seen';

// Deixe true quando o AetherTrade-Setup.exe estiver de volta no site
const DOWNLOAD_ENABLED = false;

function maybeAnnounceDownload(){
  if(!DOWNLOAD_ENABLED) return;
  let alreadySeen;
  try { alreadySeen = localStorage.getItem(DOWNLOAD_ANNOUNCE_LS_KEY) === '1'; }
  catch(e){ return; } // sem localStorage (modo privado etc.) — não insiste

  if(alreadySeen) return;

  // espera não ter nenhum outro modal/overlay aberto (ex: prompt de perfil
  // de risco, que também pode abrir sozinho logo após o login) antes de
  // mostrar este, pra não empilhar popup em cima de popup
  const tryShow = () => {
    const busy = document.querySelector('.modal-overlay.open, .auth-overlay.open');
    if(busy){ setTimeout(tryShow, 800); return; }
    openDownloadModal();
    try { localStorage.setItem(DOWNLOAD_ANNOUNCE_LS_KEY, '1'); } catch(e){}
  };
  setTimeout(tryShow, 2000);
}
