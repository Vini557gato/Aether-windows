// ── menu "Sobre" ──
// Mostra a versão atual do site (lida direto de APP_VERSION/APP_VERSION_DATE
// em config.js — NÃO duplique esses valores aqui) e os dados do criador.

// atualiza o badge fixo assim que este script carrega (config.js já rodou antes)
(function(){
  const badgeText = document.getElementById('version-badge-text');
  if(badgeText) badgeText.textContent = 'v' + APP_VERSION;

  // versão da build no console
  console.log(
    '%c🚀 AetherTrade %c' + APP_VERSION + ' (' + APP_VERSION_LABEL + ') %c· build de ' + APP_VERSION_DATE,
    'font-weight:bold;font-size:13px', 'color:#00e57a;font-weight:bold', 'color:#8891a3'
  );
})();

let _creatorInfoLoaded = false;

async function openAbout(){
  closeProfileMenu();

  const verEl = document.getElementById('about-version');
  if(verEl) verEl.textContent = `v${APP_VERSION}`;
  const verLabelEl = document.getElementById('about-version-label');
  if(verLabelEl) verLabelEl.textContent = APP_VERSION_LABEL;
  const verDateEl = document.getElementById('about-version-date');
  if(verDateEl) verDateEl.textContent = 'build de ' + APP_VERSION_DATE;

  document.getElementById('about-overlay').classList.add('open');
  document.addEventListener('keydown', aboutKey);

  if(!_creatorInfoLoaded){
    await loadCreatorInfo();
    _creatorInfoLoaded = true;
  }
}

function closeAbout(){
  document.getElementById('about-overlay').classList.remove('open');
  document.removeEventListener('keydown', aboutKey);
}

function aboutBgClose(e){
  if(e.target === document.getElementById('about-overlay')) closeAbout();
}
function aboutKey(e){ if(e.key === 'Escape') closeAbout(); }

async function loadCreatorInfo(){
  const nameEl   = document.getElementById('about-creator-name');
  const avatarEl = document.getElementById('about-creator-avatar');

  let creator = null;

  if(CREATOR_ID){
    try {
      const { data, error } = await _supabase
        .from('profiles')
        .select('name, avatar_url')
        .eq('id', CREATOR_ID)
        .maybeSingle();
      if(!error && data) creator = data;
    } catch(e){ /* segue pro fallback */ }
  }

  if(!creator) creator = CREATOR_FALLBACK;

  if(nameEl) nameEl.textContent = creator.name || CREATOR_FALLBACK.name;

  if(avatarEl){
    if(creator.avatar_url){
      avatarEl.innerHTML = `<img src="${creator.avatar_url}" alt="${creator.name || 'Criador'}"/>`;
    } else {
      const initials = (creator.name || CREATOR_FALLBACK.name || '?').slice(0,2).toUpperCase();
      avatarEl.textContent = initials;
    }
  }
}

