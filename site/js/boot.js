// ═══════════════════════════════════════════════════════════════════════
// BOOT RÁPIDO — abre o app direto no Início quando a pessoa já está logada
//
// Roda de forma SÍNCRONA no <head>, antes do primeiro desenho da página.
// Se existe uma sessão salva do Supabase no aparelho, marca o <html> com:
//   .boot-session   → esconde a landing e mostra o app já de cara (sem a animação
//                     de "sair da tela de antes do login")
//   .home-skel-on   → mostra o esqueleto do Início enquanto carteira/perfil carregam
//
// A confirmação de verdade continua sendo feita em main.js (getSession) + finishLogin
// (auth.js): se a sessão estiver inválida/expirada, bootAbort() devolve a landing.
//
// Tudo é tolerante a falha: sem localStorage, JSON quebrado etc. cai no fluxo antigo.
// ═══════════════════════════════════════════════════════════════════════
(function(){
  var root = document.documentElement;
  var SUPABASE_REF = 'aajyzlminztiizzxxxss';          // mesmo projeto do js/config.js
  var SKEL_FAILSAFE_MS = 10000;                       // o esqueleto nunca fica preso na tela
  var skelTimer = null;

  function armFailsafe(){
    clearTimeout(skelTimer);
    skelTimer = setTimeout(function(){ HomeSkeleton.hide(); }, SKEL_FAILSAFE_MS);
  }

  var HomeSkeleton = {
    // mostra o esqueleto do Início (só faz sentido enquanto os dados da conta ainda não chegaram)
    show: function(){ root.classList.add('home-skel-on'); armFailsafe(); },
    // some o esqueleto: a partir daqui o Início já tem os dados reais
    hide: function(){
      clearTimeout(skelTimer);
      root.classList.remove('home-skel-on');
      window._homeReady = true;
    },
    // a sessão salva não valeu: volta pro fluxo normal (landing + login)
    bootAbort: function(){
      clearTimeout(skelTimer);
      root.classList.remove('boot-session', 'home-skel-on');
    }
  };
  window.HomeSkeleton = HomeSkeleton;
  window._homeReady = false;

  try {
    if(/[?&]demo=1\b/.test(location.search)) return;                 // modo demonstração tem fluxo próprio
    if(location.hash.indexOf('access_token=') !== -1 || /[?&]code=/.test(location.search)) return; // volta do login Google/GitHub: main.js trata
    var raw = localStorage.getItem('sb-' + SUPABASE_REF + '-auth-token');
    if(!raw) return;
    var saved = JSON.parse(raw);
    if(saved && saved.refresh_token){
      root.classList.add('boot-session', 'home-skel-on');
      armFailsafe();
      // se a confirmação da sessão travar (rede), a landing volta em vez de deixar o app "fantasma"
      setTimeout(function(){ if(!window._loggedIn) HomeSkeleton.bootAbort(); }, 15000);
    }
  } catch(e){}
})();
