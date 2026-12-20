let authMode = 'login';

// ── aceite de Termos e Privacidade ──
const termsOkOnDevice = () => { try { return localStorage.getItem('aether_terms_v') === TERMS_VERSION; } catch(e){ return false; } };
const termsNeeded = () => authMode === 'register' || !termsOkOnDevice();   // no login, só pede se este aparelho ainda não aceitou
function refreshTermsBox(){
  const wrap = document.getElementById('auth-terms-wrap');
  if(wrap) wrap.style.display = termsNeeded() ? '' : 'none';
}
function requireTerms(){            // true = pode seguir; false = bloqueia e mostra o aviso
  if(!termsNeeded()) return true;
  const ok = document.getElementById('auth-terms').checked;
  if(!ok){ setFieldError('terms-error', 'Para continuar, aceite os Termos de uso e a Política de privacidade.'); shakeAuth(); }
  return ok;
}
function markTermsPending(){ try { sessionStorage.setItem('aether_terms_pending', TERMS_VERSION); } catch(e){} }
function clearTermsPending(){ try { sessionStorage.removeItem('aether_terms_pending'); } catch(e){} }

// Depois do login: garante que a CONTA tem o aceite da versão atual registrado. Se não tiver e o usuário
// acabou de marcar a caixa, registra; senão, mostra a tela de aceite (quem recusa é desconectado).
async function ensureTermsAccepted(uid){
  let pending = false;
  try { pending = sessionStorage.getItem('aether_terms_pending') === TERMS_VERSION; } catch(e){}
  clearTermsPending();
  let meta = {};
  try { const { data } = await _supabase.auth.getSession(); meta = (data && data.session && data.session.user.user_metadata) || {}; } catch(e){}
  let local = false;
  try { local = localStorage.getItem('aether_terms_' + uid) === TERMS_VERSION; } catch(e){}
  if(meta.terms_version === TERMS_VERSION || local){ rememberTerms(uid); return true; }
  if(pending){ await recordTerms(uid); return true; }
  const ok = await new Promise(resolve => {
    window._termsGateResolve = resolve;
    document.getElementById('gate-terms').checked = false;
    setFieldError('gate-error', '');
    document.getElementById('terms-gate').classList.add('open');
  });
  document.getElementById('terms-gate').classList.remove('open');
  if(ok) await recordTerms(uid);
  return ok;
}
function termsGateAnswer(accept){
  if(accept && !document.getElementById('gate-terms').checked){
    setFieldError('gate-error', 'Marque a caixa para aceitar e continuar.'); return;
  }
  if(window._termsGateResolve){ window._termsGateResolve(!!accept); window._termsGateResolve = null; }
}
function rememberTerms(uid){ try { localStorage.setItem('aether_terms_v', TERMS_VERSION); if(uid) localStorage.setItem('aether_terms_' + uid, TERMS_VERSION); } catch(e){} }
async function recordTerms(uid){
  rememberTerms(uid);
  try { await _supabase.auth.updateUser({ data: { terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString() } }); }
  catch(e){ console.warn('Não foi possível registrar o aceite na conta:', e); }
}

function openAuth(mode = 'login'){
  setAuthMode(mode);
  document.getElementById('auth-overlay').classList.add('open');
  document.addEventListener('keydown', authKey);
  setTimeout(()=> document.getElementById('auth-email').focus(), 350);
}

function closeAuth(){
  clearTermsPending();
  setFieldError('terms-error', '');
  document.getElementById('auth-overlay').classList.remove('open');
  document.getElementById('auth-overlay').classList.remove('register');
  document.removeEventListener('keydown', authKey);
  ['email-error','pass-error','pass2-error'].forEach(id => {
    const el = document.getElementById(id); if(el) el.textContent = '';
  });
  const str = document.getElementById('pass-strength');
  if(str) str.style.display = 'none';
}

function authBgClose(e){
  if(e.target === document.getElementById('auth-overlay')) closeAuth();
}

function authKey(e){
  if(e.key === 'Escape') closeAuth();
  if(e.key === 'Enter')  submitAuth();
}

async function forgotPassword(){
  const email = document.getElementById('auth-email').value.trim();
  const forgotBtn = document.getElementById('auth-forgot');

  setFieldError('email-error', '');

  if(!email){
    setFieldError('email-error', 'Digite seu e-mail acima para recuperar a senha.');
    shakeAuth();
    return;
  }
  const emailErr = validateEmail(email);
  if(emailErr){ setFieldError('email-error', emailErr); shakeAuth(); return; }

  const originalText = forgotBtn.textContent;
  forgotBtn.disabled = true;
  forgotBtn.textContent = 'Enviando...';

  try {
    const { error } = await _supabase.auth.resetPasswordForEmail(email);
    if(error) throw error;
    setFieldError('email-error', '');
    forgotBtn.textContent = 'E-mail enviado! Confira sua caixa de entrada.';
    setTimeout(()=>{ forgotBtn.textContent = originalText; forgotBtn.disabled = false; }, 4000);
  } catch(e){
    setFieldError('email-error', 'Não foi possível enviar o e-mail de recuperação. Tente novamente.');
    forgotBtn.textContent = originalText;
    forgotBtn.disabled = false;
  }
}

// olho de "mostrar senha": só no login (no cadastro fica oculto e a senha volta a ser escondida)
function togglePassVisible(force){
  const inp = document.getElementById('auth-pass'), btn = document.getElementById('pw-eye');
  if(!inp || !btn) return;
  const show = typeof force === 'boolean' ? force : inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.classList.toggle('on', show);
  btn.setAttribute('aria-pressed', String(show));
  btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
  btn.title = show ? 'Ocultar senha' : 'Mostrar senha';
}

function setAuthMode(mode){
  authMode = mode;
  togglePassVisible(false);
  const overlay = document.getElementById('auth-overlay');
  const isReg   = mode === 'register';
  overlay.classList.toggle('register', isReg);
  document.getElementById('auth-title').textContent = isReg ? 'Criar conta' : 'Entrar na conta';
  document.getElementById('auth-sub').textContent   = isReg
    ? 'Comece a investir de forma inteligente'
    : 'Acesse seu simulador de investimentos';
  document.getElementById('auth-btn').textContent   = isReg ? 'Criar conta' : 'Entrar';
  document.getElementById('auth-btn').disabled = false;   // reabrir o modal (ex.: depois de sair da conta) nunca deixa o botão travado
  document.getElementById('auth-forgot').style.display = isReg ? 'none' : '';
  document.getElementById('auth-switch').innerHTML  = isReg
    ? 'Já possui uma conta? <button onclick="setAuthMode(\'login\')">Entrar</button>'
    : 'Não possui uma conta? <button onclick="setAuthMode(\'register\')">Criar conta</button>';
  // clear errors on mode switch
  ['email-error','pass-error','pass2-error'].forEach(id => {
    const el = document.getElementById(id); if(el) el.textContent = '';
  });
  document.getElementById('pass-strength').style.display = 'none';
  setFieldError('terms-error', '');
  refreshTermsBox();
}

function validateEmail(email){
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if(!re.test(email)) return 'Digite um e-mail válido.';
  const local = email.split('@')[0];
  if(local.length < 6) return 'O nome do e-mail deve ter no mínimo 6 caracteres.';
  return null;
}

function validatePass(pass){
  if(pass.length < 8) return 'Mínimo de 8 caracteres.';
  if(!/[A-Za-z]/.test(pass)) return 'Inclua pelo menos uma letra.';
  if(!/[0-9]/.test(pass)) return 'Inclua pelo menos um número.';
  return null;
}

function checkStrength(pass){
  checkStrengthFor(pass, 'pass-strength', 'pass-strength-fill', 'pass-strength-label');
}

function checkStrengthFor(pass, barId, fillId, labelId){
  const bar   = document.getElementById(barId);
  const fill  = document.getElementById(fillId);
  const label = document.getElementById(labelId);
  if(!bar || !fill || !label) return;
  if(!pass){ bar.style.display = 'none'; return; }
  bar.style.display = 'flex';

  let score = 0;
  if(pass.length >= 8)  score++;
  if(pass.length >= 12) score++;
  if(/[A-Z]/.test(pass)) score++;
  if(/[0-9]/.test(pass)) score++;
  if(/[^A-Za-z0-9]/.test(pass)) score++;

  const levels = [
    { w:'20%', color:'#ff6b81', text:'Fraca' },
    { w:'40%', color:'#ff914d', text:'Razoável' },
    { w:'60%', color:'#e3b341', text:'Média' },
    { w:'80%', color:'#58c97a', text:'Boa' },
    { w:'100%',color:'#3ee0a1', text:'Forte' },
  ];
  const lvl = levels[Math.min(score, 4)];
  fill.style.width      = lvl.w;
  fill.style.background = lvl.color;
  label.style.color     = lvl.color;
  label.textContent     = lvl.text;
}

function setFieldError(id, msg){
  const el = document.getElementById(id);
  if(el) el.textContent = msg || '';
}

function submitAuth(){
  const btn   = document.getElementById('auth-btn');
  const email = document.getElementById('auth-email').value.trim();
  const pass  = document.getElementById('auth-pass').value;
  const isReg = authMode === 'register';

  setFieldError('email-error', '');
  setFieldError('pass-error', '');
  setFieldError('pass2-error', '');

  const emailErr = validateEmail(email);
  if(emailErr){ setFieldError('email-error', emailErr); shakeAuth(); return; }

  const passErr = validatePass(pass);
  if(passErr){ setFieldError('pass-error', passErr); shakeAuth(); return; }

  if(isReg){
    const pass2 = document.getElementById('auth-pass2').value;
    if(pass !== pass2){ setFieldError('pass2-error', 'As senhas não coincidem.'); shakeAuth(); return; }
  }

  if(!requireTerms()) return;      // sem aceitar os termos, não cria conta nem faz login
  if(termsNeeded()) markTermsPending();

  btn.innerHTML = '<span class="auth-spinner"></span>';
  btn.disabled  = true;
  setBusyCursor(true);

  if(isReg){
    _supabase.auth.signUp({ email, password: pass, options: { data: { terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString() } } }).then(async ({ data, error }) => {
      if(error){ clearTermsPending(); setFieldError('email-error', error.message); btn.textContent = 'Criar conta'; btn.disabled = false; setBusyCursor(false); return; }
      const uid  = data.user.id;
      const name = (document.getElementById('auth-name') && document.getElementById('auth-name').value.trim()) || email.split('@')[0];
      const { error: profileErr } = await _supabase.from('profiles').upsert({ id: uid, name, email });
      if(profileErr) console.error('Erro ao criar perfil no cadastro:', profileErr);
      const { error: walletErr } = await _supabase.from('real_wallet').upsert({ id: uid, cash: 10000, updated_at: new Date().toISOString() });
      if(walletErr) console.error('Erro ao criar carteira no cadastro:', walletErr);
      const now     = new Date();
      const dateStr = now.toLocaleDateString('pt-BR', { day:'2-digit', month:'long', year:'numeric' });
      const timeStr = now.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' });
      emailjs.send('service_42j53a6', 'template_z4eu9l8', {
        to_email: email, to_name: name, date: dateStr, time: timeStr, balance: 'R$ 10.000,00',
        subject: 'Bem-vindo ao AetherTrade — sua conta foi criada',
        message: `Olá, ${name}!

Sua conta no AetherTrade foi criada em ${dateStr} às ${timeStr}.

Você tem R$ 10.000,00 virtuais para simular investimentos.

— Equipe AetherTrade`,
      }).catch(()=>{});
      finishLogin({ uid, email, name });
    });
  } else {
    _supabase.auth.signInWithPassword({ email, password: pass }).then(async ({ data, error }) => {
      if(error){
        const msg = error.message.includes('Invalid') ? 'E-mail ou senha incorretos.' : error.message;
        clearTermsPending(); setFieldError('pass-error', msg); btn.textContent = 'Entrar'; btn.disabled = false; setBusyCursor(false); shakeAuth(); return;
      }
      const uid = data.user.id;
      finishLogin({ uid, email, name: email.split('@')[0] });
    });
  }
}


async function finishLogin({ uid, email, name, avatarUrl: oauthAvatarUrl }){
  setBusyCursor(false);
  if(!(await ensureTermsAccepted(uid))){       // recusou os termos: encerra a sessão e não entra
    try { await _supabase.auth.signOut(); } catch(e){}
    const b = document.getElementById('auth-btn'); if(b){ b.disabled = false; b.textContent = authMode === 'register' ? 'Criar conta' : 'Entrar'; }
    if(window.HomeSkeleton) HomeSkeleton.bootAbort();   // não entrou: devolve a landing
    openAuth('login');
    return;
  }
  window._uid     = uid;
  window._loggedIn = true;
  if(typeof leaveDemoBanner === 'function') leaveDemoBanner();

  // close auth modal if open
  const authOverlay = document.getElementById('auth-overlay');
  if(authOverlay && authOverlay.classList.contains('open')) closeAuth();

  // load name + avatar + settings + perfil de investidor from Supabase
  let { data: profile } = await _supabase.from('profiles').select('name, avatar_url, settings, risk_profile, risk_score').eq('id', uid).maybeSingle();
  if(!profile){
    // primeiro login via Google/GitHub (ou qualquer caso onde a linha ainda
    // não existe) — cria o perfil agora usando os dados do provedor
    const { data: created } = await _supabase.from('profiles')
      .upsert({ id: uid, name, email, avatar_url: oauthAvatarUrl || null })
      .select('name, avatar_url, settings, risk_profile, risk_score').maybeSingle();
    profile = created;
  }
  // plano Premium — consulta SEPARADA de propósito: se a migration (supabase/premium.sql)
  // ainda não foi aplicada, só esta consulta falha e o login segue normal como plano grátis.
  let premiumRow = null;
  try {
    const { data: pr, error: prErr } = await _supabase.from('profiles').select('premium_until, premium_plan').eq('id', uid).maybeSingle();
    if(!prErr) premiumRow = pr;
  } catch(e){}
  if(window.Premium) Premium.setFromProfile(premiumRow);   // remove anúncios, libera extras
  const displayName = profile?.name || name;
  const avatarUrl   = profile?.avatar_url || oauthAvatarUrl || null;
  userRiskProfile   = profile?.risk_profile || null;
  userRiskScore     = profile?.risk_score ?? null;

  window._currentName  = displayName;
  window._currentEmail = email;
  window._avatarUrl    = avatarUrl;

  // update UI
  const initials  = displayName.slice(0,2).toUpperCase();
  const avatar    = document.getElementById('nav-avatar');
  const menuAv    = document.getElementById('menu-avatar-lg');
  const menuName  = document.getElementById('menu-name');
  const menuEmail = document.getElementById('menu-email');

  if(avatarUrl){
    [avatar, menuAv].forEach(el => {
      if(!el) return;
      el.textContent = '';
      el.style.backgroundImage    = `url(${avatarUrl})`;
      el.style.backgroundSize     = 'cover';
      el.style.backgroundPosition = 'center';
    });
  } else {
    if(avatar){ avatar.textContent = initials; avatar.style.backgroundImage = ''; }
    if(menuAv){ menuAv.textContent = initials; menuAv.style.backgroundImage = ''; }
  }

  if(avatar){ avatar.classList.add('logged'); avatar.title = 'Meu perfil'; }
  if(menuName)  menuName.textContent  = displayName;
  if(menuEmail) menuEmail.textContent = email;

  const homeGreet = document.getElementById('home-greet-name');
  if(homeGreet) homeGreet.textContent = displayName.split(' ')[0];

  // app já estava na tela (html.boot-session, js/boot.js)? então entra direto, sem a animação da landing
  const instant = document.documentElement.classList.contains('boot-session');
  openDashboard(window._initialView, { instant });
  try {
    await loadWallet();
    await loadStrategyConfig();
    reseedEquityCharts();
  } finally {
    // carteira carregada (ou falhou): o Início mostra os dados reais no lugar do esqueleto
    if(window.renderHomeSummary) try { renderHomeSummary(); } catch(e){}
    if(window.HomeSkeleton) HomeSkeleton.hide();
  }
  if(window.Engage) Engage.init({ uid });
  updateRiskBadge();
  maybePromptRiskProfile();
  maybeAnnounceDownload();

  // apply saved settings after sim starts
  if(profile?.settings){
    setTimeout(()=>{ applySettingsObj(profile.settings); if(window.Premium) Premium.setFromProfile(premiumRow); }, 400);
  }
}

async function logOut(){
  if(window.Sandbox && window.SANDBOX_ACTIVE) Sandbox.exit(true);   // restaura a conta real antes de sair
  if(window.Engage) Engage.reset();
  if(window.Premium) Premium.reset();
  try { await _supabase.auth.signOut(); } catch(e) {}
  window._loggedIn = false;
  window._homeReady = false;   // próximo login volta a mostrar o esqueleto do Início enquanto carrega
  window._uid      = null;
  window._currentName  = '';
  window._currentEmail = '';
  realCash = 10000;
  holdings = {};
  orderHistory = [];
  totalOrders = 0;
  document.getElementById('bottom-nav')?.classList.remove('show');
  document.body.classList.remove('has-bottom-nav');
  closeProfileMenu();
  const avatar = document.getElementById('nav-avatar');
  if(avatar){ avatar.textContent = '--'; avatar.classList.remove('logged'); avatar.title = 'Entrar'; }
  const menuName = document.getElementById('menu-name');
  const menuEmail = document.getElementById('menu-email');
  const menuAv = document.getElementById('menu-avatar-lg');
  if(menuName)  menuName.textContent  = 'Convidado';
  if(menuEmail) menuEmail.textContent = 'Entre para salvar seu progresso';
  if(menuAv)    menuAv.textContent    = '--';
  document.getElementById('auth-email').value = '';
  document.getElementById('auth-pass').value  = '';
  goHome();
  openAuth('login');
}

async function signInWithProvider(provider){
  if(!requireTerms()) return;      // Google/GitHub também exigem o aceite
  if(termsNeeded()) markTermsPending();
  const btn = document.getElementById(provider === 'google' ? 'oauth-google-btn' : 'oauth-github-btn');
  const original = btn ? btn.innerHTML : null;
  if(btn){ btn.disabled = true; btn.innerHTML = '<span class="auth-spinner"></span>'; }
  setBusyCursor(true);

  // guarda a view atual pra reabrir no mesmo lugar depois do redirect de volta
  try { sessionStorage.setItem('aether_oauth_return_hash', window.location.hash || ''); } catch(e){}

  // No shell Windows a página roda localmente (file://), então OAuth retorna
  // por uma rota privada do WebView. O site publicado continua voltando à web.
  const redirectTo = window.location.protocol === 'file:'
    ? 'aethertrade://oauth/callback'
    : window.location.origin + window.location.pathname;
  const { error } = await _supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo }
  });

  if(error){
    setBusyCursor(false);
    if(btn){ btn.disabled = false; btn.innerHTML = original; }
    setFieldError('email-error', `Não foi possível conectar com ${provider === 'google' ? 'Google' : 'GitHub'}. Tente novamente.`);
    shakeAuth();
  }
  // sem erro: o navegador é redirecionado pro provedor, nada mais a fazer aqui
}

function shakeAuth(){
  const box = document.querySelector('.auth-box');
  box.style.animation = 'none';
  void box.offsetWidth;
  box.style.animation = 'shake .35s ease';
}
