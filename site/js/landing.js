const phrases = ['cotações reais de ações da B3','criptomoedas, 24 horas por dia','estratégias que operam sozinhas','metas diárias e ranking'];
const typedEl = document.getElementById('typed');
const ctaEl   = document.getElementById('cta');
const statsEl = document.getElementById('stats');
let pi = 0;

function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }
// Pausa o terminal enquanto a landing está escondida (usuário dentro do app) ou a aba está em segundo plano.
// Sem isso ele continuava mexendo no DOM ~15x por segundo debaixo do app, o tempo todo.
const landingEl = document.getElementById('landing');
async function whileVisible(){
  while((landingEl && landingEl.classList.contains('exit')) || document.hidden) await sleep(400);
}
async function type(s){ for(const c of s){ await whileVisible(); typedEl.textContent+=c; await sleep(38+Math.random()*20); } }
async function erase(){ while(typedEl.textContent.length){ await whileVisible(); typedEl.textContent=typedEl.textContent.slice(0,-1); await sleep(18); } }
async function landingLoop(){
  ctaEl.classList.add('show');
  await sleep(250); statsEl.classList.add('show');
  await sleep(350); await type(phrases[0]);
  await sleep(1800); pi=1;
  while(true){ await erase(); await sleep(300); await type(phrases[pi%phrases.length]); pi++; await sleep(2400); }
}
landingLoop();

// ── badge de versão: mostra só um instante, logo depois do login ──
let versionBadgeShown = false;
function showVersionBadgeOnce(){
  if(versionBadgeShown) return;
  versionBadgeShown = true;
  const badge = document.querySelector('.version-badge');
  if(!badge) return;
  badge.classList.add('show');
  setTimeout(()=> badge.classList.remove('show'), 4000);
}

// ── transition ──
let simStarted = false;
// opts.instant: pessoa já logada abrindo o app (html.boot-session, ver js/boot.js) — sem animação de
// saída da landing e sem o atraso de 300ms: o app já está na tela, direto na aba pedida (Início por padrão).
function openDashboard(view, opts){
  const landing   = document.getElementById('landing');
  const dashboard = document.getElementById('dashboard');
  const targetView = view || 'home';
  const instant = !!(opts && opts.instant);
  // conta logada cujos dados ainda não chegaram: esqueleto no Início até a carteira carregar (finishLogin esconde)
  if(window._loggedIn && !window._homeReady && window.HomeSkeleton) HomeSkeleton.show();
  if(landing)   landing.classList.add('exit');
  if(dashboard){
    const enterApp = () => {
      dashboard.classList.add('enter');
      if(!simStarted){ simStarted = true; startSim(); }
      switchView(targetView, false, false); // false, false: não mexe na URL e não mostra o mini loading (é a entrada, não uma troca de aba)
      // Views use the hash router in main.js. Keep legacy deep-link paths
      // such as /dashboard, while replacing only the fragment with the
      // canonical view so refresh/back navigation resolve consistently.
      const hash = targetView === 'home' ? '' : '#' + targetView;
      history.replaceState({ view: targetView }, '', window.location.pathname + window.location.search + hash);
      renderStrategyList();
      if(!marketLoadedOnce){ loadMarketData(); marketLoadedOnce = true; }
      document.getElementById('bottom-nav')?.classList.add('show');
      document.body.classList.add('has-bottom-nav');
      showVersionBadgeOnce();
    };
    if(instant){
      enterApp();
      // landing já está com .exit e o app com .enter: o "modo boot" não é mais necessário
      document.documentElement.classList.remove('boot-session');
    } else {
      // small delay so CSS transition plays, but not too long
      setTimeout(enterApp, 300);
    }
  }
}

function goHome(){
  document.documentElement.classList.remove('boot-session');
  document.getElementById('dashboard').classList.remove('enter');
  document.getElementById('landing').classList.remove('exit');
  // openDashboard() liga a barra inferior (mobile) e a classe no body — precisa
  // desligar os dois aqui, senão a barra fica grudada na tela ao voltar pro início
  document.getElementById('bottom-nav')?.classList.remove('show');
  document.body.classList.remove('has-bottom-nav');
}

// clique em "Começar agora": se já tem sessão ativa, volta direto pro app
// (sem pedir login de novo); só abre o login se ninguém estiver logado
// Modo demonstração (visitante): abre o app sem conta, para qualquer pessoa explorar antes de cadastrar.
// Nada é salvo no servidor; comprar/vender e o perfil pedem login. Vale para todos os visitantes igualmente.
function enterDemo(){
  if(window._loggedIn){ openDashboard(currentView); return; }
  window._demo = true;
  document.body.classList.add('is-demo');
  const b = document.getElementById('demo-banner'); if(b) b.style.display = 'flex';
  openDashboard(window._initialView || 'home');
}
function leaveDemoBanner(){
  window._demo = false;
  document.body.classList.remove('is-demo');
  const b = document.getElementById('demo-banner'); if(b) b.style.display = 'none';
}
if(/[?&]demo=1\b/.test(window.location.search)) setTimeout(enterDemo, 300);

function startOrLogin(){
  if(window._loggedIn){ openDashboard(currentView); }
  else { openAuth('login'); }
}
