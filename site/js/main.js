// ═══════════════════════════════════════════
// VIEW SWITCHER (Início / Mercado / Dashboard / Portfólio / Histórico)
// ═══════════════════════════════════════════
const VALID_VIEWS = ['home', 'market', 'dashboard', 'portfolio', 'history', 'ranking'];
const VIEW_TITLES = {
  home: 'Início',
  market: 'Mercado',
  dashboard: 'Dashboard',
  portfolio: 'Portfólio',
  history: 'Histórico',
  ranking: 'Ranking'
};

// resolve a view a partir do hash da URL (ex: "#dashboard" -> "dashboard").
// Usa hash em vez de pathname real (era "/dashboard", "/portfolio"...) porque
// isso precisava de rewrite no servidor pra funcionar ao dar F5 fora da
// raiz — funcionava no Vercel (que tem esse rewrite configurado), mas
// quebrava com 404 em servidores locais mais simples (ex: o servidor que
// alguns apps de gerenciador de arquivo criam pra abrir HTML no Chrome, que
// não sabe servir index.html pra qualquer caminho). Hash nunca é enviado
// ao servidor, então nenhum servidor — por mais simples que seja — quebra.
function viewFromHash(hash){
  let seg = (hash || '').replace(/^#\/?/, '').replace(/\/+$/, '');
  try { seg = decodeURIComponent(seg); } catch(e) {}
  seg = seg.toLowerCase();
  // "wallet" was used by older links for the manual portfolio view.
  if(seg === 'wallet') return 'portfolio';
  return VALID_VIEWS.includes(seg) ? seg : 'home';
}

// view solicitada no carregamento da página (link direto tipo #dashboard),
// usada depois do login para abrir já na aba certa
let currentView = 'home';
window._initialView = viewFromHash(window.location.hash);

// showLoading fica true por padrão porque isso cobre a troca "de verdade"
// entre abas (clique no nav, bottom-nav, voltar/avançar do navegador) — mas o
// loading é automático: só aparece se a aba demorar (ver view-loading.js). O
// único chamador que passa false é a entrada no app em landing.js
// (openDashboard), onde quem cuida da espera é o esqueleto do Início.
async function switchView(view, updateUrl = true, showLoading = true){
  const prevView = currentView;
  currentView = view;
  document.querySelectorAll('.view').forEach(v => v.style.display = 'none');
  const target = document.getElementById('view-' + view);
  if(target) target.style.display = 'grid';

  // transição entre abas: a nova aba desliza vindo do lado da direção do menu (Início → Mercado = vem da direita).
  // Fica de fora a entrada no app (showLoading=false) e o clique na aba em que já está.
  // botão "Animações" desligado nas configurações: troca seca, sem transição
  const animOn = document.getElementById('cfg-animations')?.checked !== false;
  if(target && showLoading && prevView !== view && animOn){
    const dir = VALID_VIEWS.indexOf(view) >= VALID_VIEWS.indexOf(prevView) ? 'view-in-fwd' : 'view-in-back';
    target.classList.remove('view-in-fwd', 'view-in-back');
    void target.offsetWidth; // reinicia a animação mesmo em trocas rápidas
    target.classList.add(dir);
    target.addEventListener('animationend', () => target.classList.remove(dir), { once: true });
  }

  document.querySelectorAll('.nav-link').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  document.querySelectorAll('.bnav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });

  // título da aba e URL
  document.title = `AetherTrade | ${VIEW_TITLES[view] || view}`;
  if(updateUrl){
    const hash = view === 'home' ? '' : '#' + view;
    if((window.location.hash || '') !== hash){
      window._suppressHashHandler = true; // evita disparar o handler de hashchange abaixo pra essa mesma troca
      window.location.hash = hash;
    }
  }

  if(window.Engage) Engage.onView(view);
  if(typeof initAdsense === 'function') initAdsense(view);

  const loadView = async () => {
    if(view === 'market'){
      if(!marketLoadedOnce){ await loadMarketData(); marketLoadedOnce = true; }
      else renderMarketList();
    }
    if(view === 'portfolio') renderPortfolio();
    if(view === 'history') renderHistory();
    if(view === 'home'){ if(window.renderHomeSummary) renderHomeSummary(); renderHomeMovers(); ensureEquityChart('homeChart'); }
    if(view === 'dashboard'){ renderStrategyList(); ensureEquityChart('perfChart'); }
  };

  // sem loading entre abas: o conteúdo já está na tela. O loading só entra sozinho se loadView
  // demorar (ver view-loading.js) e se a pessoa ainda estiver nesta aba.
  if(showLoading && window.runViewLoading) await runViewLoading(loadView, () => currentView !== view);
  else await loadView();
}

// botão voltar/avançar do navegador (e edição manual do hash na barra de endereço)
window.addEventListener('hashchange', () => {
  if(window._suppressHashHandler){ window._suppressHashHandler = false; return; }
  if(!window._loggedIn && !window._demo) return; // sem login (e fora da demonstração) não há o que trocar
  switchView(viewFromHash(window.location.hash), false);
});

// trata o retorno do redirect de login via Google/GitHub. O Supabase manda
// a sessão de volta ou como "#access_token=...&refresh_token=..." (fluxo
// implícito) ou como "?code=..." (fluxo PKCE), dependendo da config — cobrimos
// os dois. Como o roteador do app já usa "#" pras views (#dashboard etc), o
// client tem detectSessionInUrl:false pra evitar que o Supabase capture esse
// hash sozinho e brigue com o roteador; por isso o parsing é manual aqui,
// e o hash de tokens é limpo da URL antes do roteador rodar.
async function handleOAuthRedirect(){
  const hash = window.location.hash;
  if(hash && hash.includes('access_token=')){
    const params = new URLSearchParams(hash.slice(1));
    const access_token  = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    if(access_token && refresh_token){
      try { await _supabase.auth.setSession({ access_token, refresh_token }); } catch(e){}
    }
    window._suppressHashHandler = true;
    window.location.hash = '';
    return;
  }
  const url  = new URL(window.location.href);
  const code = url.searchParams.get('code');
  if(code){
    try { await _supabase.auth.exchangeCodeForSession(code); } catch(e){}
    url.searchParams.delete('code');
    history.replaceState({}, document.title, url.pathname + (url.search || '') + (url.hash || ''));
  }
}

(async function(){
  try {
    await handleOAuthRedirect();

    // volta pra view que o usuário estava vendo antes de sair pro provedor
    let returnHash = '';
    try { returnHash = sessionStorage.getItem('aether_oauth_return_hash') || ''; sessionStorage.removeItem('aether_oauth_return_hash'); } catch(e){}
    if(returnHash && !window.location.hash){
      window._suppressHashHandler = true;
      window.location.hash = returnHash;
      window._initialView = viewFromHash(returnHash);
    }

    const { data: { session } } = await _supabase.auth.getSession();
    if(!session){ if(window.HomeSkeleton) HomeSkeleton.bootAbort(); return; }   // sessão salva não valeu: volta a landing
    const uid   = session.user.id;
    const email = session.user.email;
    const meta  = session.user.user_metadata || {};
    const oauthName      = meta.full_name || meta.name || null;
    const oauthAvatarUrl = meta.avatar_url || meta.picture || null;
    const { data: profile } = await _supabase.from('profiles').select('name, avatar_url, settings').eq('id', uid).maybeSingle();
    await finishLogin({
      uid, email,
      name: profile?.name || oauthName || email.split('@')[0],
      avatarUrl: oauthAvatarUrl,
    });
  } catch(e) {
    if(!window._loggedIn && window.HomeSkeleton) HomeSkeleton.bootAbort();       // falhou antes de entrar: não deixa o app "fantasma" na tela
  }
})();

// nota: registro de Service Worker (pwabuilder-sw.js) removido — esse
// arquivo nunca existiu no projeto, então a chamada só gerava um 404 e um
// erro no console a cada carregamento, sem nenhum benefício real.

// ── PWA: registra o service worker (página offline) ──
if('serviceWorker' in navigator){
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/pwabuilder-sw.js').catch(() => {});
  });
}
