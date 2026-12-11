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
