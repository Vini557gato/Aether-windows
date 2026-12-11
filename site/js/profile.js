// ── menu de perfil ──
function toggleProfileMenu(){
  if(!window._loggedIn){ openAuth('login'); return; }
  const menu = document.getElementById('profile-menu');
  if(window.Ads) Ads.syncMenu();      // item "Anúncios (teste)": só na conta do criador
  menu.classList.toggle('open');
}

function closeProfileMenu(){
  document.getElementById('profile-menu').classList.remove('open');
}

document.addEventListener('click', e => {
  const wrap = document.getElementById('profile-wrap');
  if(wrap && !wrap.contains(e.target)) closeProfileMenu();
});

// ── panels ──
function openPanel(type){
  ['account','settings','performance'].forEach(p=>{
    document.getElementById('panel-'+p).style.display = p===type ? '' : 'none';
  });

  if(type === 'account'){
    document.getElementById('acc-name').value  = window._currentName  || '';
    document.getElementById('acc-email').value = window._currentEmail || '';
    const preview = document.getElementById('acc-avatar-preview');
    const iniEl   = document.getElementById('acc-avatar-initials');
    if(window._avatarUrl){
      let img = preview.querySelector('img');
      if(!img){ img = document.createElement('img'); preview.appendChild(img); }
      img.src = window._avatarUrl;
      if(iniEl) iniEl.style.display = 'none';
    } else {
      const existing = preview.querySelector('img');
      if(existing) existing.remove();
      if(iniEl){ iniEl.style.display = ''; iniEl.textContent = (window._currentName || '').slice(0,2).toUpperCase(); }
    }
    // sync theme selector
    const themeBtn = document.querySelector(`.theme-btn[data-theme="${currentTheme}"]`);
    if(themeBtn){ document.querySelectorAll('.theme-btn').forEach(b=>b.classList.remove('active')); themeBtn.classList.add('active'); }

    // limpa os campos de senha e mensagens de erro toda vez que o painel abre
    ['acc-pass-current','acc-pass-new','acc-pass-confirm'].forEach(id=>{
      const el = document.getElementById(id); if(el) el.value = '';
    });
    ['acc-pass-current-error','acc-pass-new-error','acc-pass-confirm-error'].forEach(id=>{
      const el = document.getElementById(id); if(el) el.textContent = '';
    });
    const strengthBar = document.getElementById('acc-pass-strength');
    if(strengthBar) strengthBar.style.display = 'none';
  }

  if(type === 'performance') updatePerfPanel();
  document.getElementById('panel-overlay').classList.add('open');
  document.addEventListener('keydown', panelKey);
}

function closePanel(){
  document.getElementById('panel-overlay').classList.remove('open');
  document.removeEventListener('keydown', panelKey);
}

function panelBgClose(e){
  if(e.target === document.getElementById('panel-overlay')) closePanel();
}
function panelKey(e){ if(e.key === 'Escape') closePanel(); }

function validateAccPassMatch(){
  const newPass = document.getElementById('acc-pass-new').value;
  const confirm = document.getElementById('acc-pass-confirm').value;
  const errEl   = document.getElementById('acc-pass-confirm-error');
  if(!confirm){ errEl.textContent = ''; return; }
  errEl.textContent = (newPass !== confirm) ? 'As senhas não coincidem.' : '';
}

async function saveAccount(){
  const name  = document.getElementById('acc-name').value.trim();
  const email = document.getElementById('acc-email').value.trim();

  const curPassEl  = document.getElementById('acc-pass-current');
  const newPassEl  = document.getElementById('acc-pass-new');
  const confPassEl = document.getElementById('acc-pass-confirm');
  const curErrEl   = document.getElementById('acc-pass-current-error');
  const newErrEl   = document.getElementById('acc-pass-new-error');
  const confErrEl  = document.getElementById('acc-pass-confirm-error');
  [curErrEl, newErrEl, confErrEl].forEach(el => { if(el) el.textContent = ''; });

  const curPass  = curPassEl?.value  || '';
  const newPass  = newPassEl?.value  || '';
  const confPass = confPassEl?.value || '';
  const wantsPasswordChange = curPass || newPass || confPass;

  if(wantsPasswordChange){
    if(!curPass){ curErrEl.textContent = 'Digite sua senha atual.'; shakePanelSave(); return; }

    const passErr = validatePass(newPass);
    if(passErr){ newErrEl.textContent = passErr; shakePanelSave(); return; }

    if(newPass !== confPass){ confErrEl.textContent = 'As senhas não coincidem.'; shakePanelSave(); return; }

    // confirma que "senha atual" está certa reautenticando com ela
    const { error: signInErr } = await _supabase.auth.signInWithPassword({
      email: window._currentEmail, password: curPass
    });
    if(signInErr){ curErrEl.textContent = 'Senha atual incorreta.'; shakePanelSave(); return; }

    const { error: updateErr } = await _supabase.auth.updateUser({ password: newPass });
    if(updateErr){ newErrEl.textContent = 'Não foi possível alterar a senha. Tente novamente.'; console.error('Erro ao trocar senha:', updateErr); return; }

    [curPassEl, newPassEl, confPassEl].forEach(el => { if(el) el.value = ''; });
    const strengthBar = document.getElementById('acc-pass-strength');
    if(strengthBar) strengthBar.style.display = 'none';
  }

  if(name)  window._currentName  = name;
  if(email) window._currentEmail = email;
  // update UI
  const initials = (name || email || '--').slice(0,2).toUpperCase();
  const avatar  = document.getElementById('nav-avatar');
  const menuAv  = document.getElementById('menu-avatar-lg');
  const menuName= document.getElementById('menu-name');
  const menuEmail=document.getElementById('menu-email');
  if(avatar && !avatar.style.backgroundImage){ avatar.textContent = initials; }
  if(menuAv && !menuAv.style.backgroundImage){ menuAv.textContent = initials; }
  if(menuName)  menuName.textContent  = name  || window._currentName;
  if(menuEmail) menuEmail.textContent = email || window._currentEmail;
  // persist name to Supabase
  if(window._uid && name){
    const { error } = await _supabase.from('profiles').upsert({ id: window._uid, name });
    if(error) console.error('Erro ao salvar perfil:', error);
  }
  closePanel();
}

function shakePanelSave(){
  const btn = document.querySelector('#panel-account .panel-save');
  if(!btn) return;
  btn.style.animation = 'none';
  void btn.offsetWidth; // força reflow pra reiniciar a animação
  btn.style.animation = 'shake .35s ease';
}


async function handleAvatar(e){
  const file = e.target.files[0];
  if(!file || !window._uid) return;

  try {
    const ext      = file.name.split('.').pop();
    const fileName = `${window._uid}.${ext}`; // path fixo, sem timestamp

    const { error: uploadError } = await _supabase.storage
      .from('avatars')
      .upload(fileName, file, { upsert: true }); // sobrescreve o mesmo arquivo
    if(uploadError) throw uploadError;

    const { data } = _supabase.storage.from('avatars').getPublicUrl(fileName);
    const avatarUrl = `${data.publicUrl}?t=${Date.now()}`; // cache-buster só na URL exibida

    const { error: profileError } = await _supabase.from('profiles').upsert({ id: window._uid, avatar_url: avatarUrl });
    if(profileError) throw profileError;

    window._avatarUrl = avatarUrl;

    // update preview
    const preview = document.getElementById('acc-avatar-preview');
    let img = preview.querySelector('img');
    if(!img){ img = document.createElement('img'); preview.appendChild(img); }
    img.src = avatarUrl + '?t=' + Date.now();
    document.getElementById('acc-avatar-initials').style.display = 'none';

    // update navbar + menu
    const ts = '?t=' + Date.now();
    [document.getElementById('nav-avatar'), document.getElementById('menu-avatar-lg')].forEach(el => {
      if(!el) return;
      el.textContent = '';
      el.style.backgroundImage    = `url(${avatarUrl + ts})`;
      el.style.backgroundSize     = 'cover';
      el.style.backgroundPosition = 'center';
    });

  } catch(err) {
    console.error('Avatar upload error:', err);
  }
}

// ── painel "Meu desempenho" ──
// BUGFIX: esta função era chamada em openPanel('performance') mas nunca
// tinha sido definida em lugar nenhum, o que travava a abertura do painel
// inteiro com um ReferenceError (o clique em "Meu desempenho" não fazia nada).
function updatePerfPanel(){
  const totalEquity = realCash + portfolioValue();
  const baseline = sessionBaselineEquity();
  const diff = totalEquity - baseline;
  const pct  = diff / baseline * 100;

  const saldoEl = document.getElementById('perf-saldo');
  if(saldoEl) saldoEl.textContent = 'R$ ' + fmt(totalEquity);

  const lucroEl = document.getElementById('perf-lucro');
  if(lucroEl){
    lucroEl.textContent = (diff >= 0 ? '+R$ ' : '-R$ ') + fmt(Math.abs(diff));
    lucroEl.className = 'perf-card-value ' + (diff >= 0 ? 'green' : 'red');
  }

  const pctEl = document.getElementById('perf-pct');
  if(pctEl) pctEl.textContent = (pct >= 0 ? '+' : '') + fmt(pct) + '% na sessão';

  const ordensEl = document.getElementById('perf-ordens');
  if(ordensEl) ordensEl.textContent = totalOrders;
}
