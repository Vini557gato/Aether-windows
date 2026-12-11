// ═══════════════════════════════════════════════════════════════════════
// MINI LOADING AO TROCAR DE ABA
//
// Toda troca de aba (Início/Mercado/Dashboard/Portfólio/Histórico) mostra
// uma tela de carregamento curta por cima do conteúdo (texto "Carregando…"),
// enquanto o cursor do mouse fica com a animação de "carregando" (cursor.js)
// durante o mesmo intervalo.
//
// Duração: no mínimo VIEW_LOADING_MIN_MS (pra não piscar rápido demais
// quando a aba já tem tudo pronto em memória). Sem teto máximo — se o
// carregamento de verdade da aba (ex: primeira busca de cotações do
// Mercado) demorar mais que isso, a tela só some quando os dados chegarem.
//
// De propósito, isso NÃO passa pelo switchView e não cobre:
//   - o menu flutuante da conta (toggleProfileMenu) — é local e instantâneo
//   - os painéis que abrem a partir dele (Minha conta / Configurações /
//     Meu desempenho) e o "Sobre" — mesma lógica, nada ali depende de rede
//   - a transição inicial landing → app (openDashboard) — já tem a própria
//     animação de entrada, dobrar loading ali só ia atrapalhar
// ═══════════════════════════════════════════════════════════════════════

const VIEW_LOADING_MIN_MS = 0500; // "de 2 a ∞", conforme o sistema

const VIEW_LOADING_MAX_MS = 8000; // teto: depois disso o loading some mesmo sem os dados
let _viewLoadingMaxTimer = null;
let _viewLoadingEl    = null;
let _viewLoadingDepth = 0; // troca de aba rápida demais não fecha a tela cedo

function ensureViewLoadingEl(){
  if(_viewLoadingEl) return _viewLoadingEl;
  const el = document.createElement('div');
  el.id = 'view-loading-overlay';
  el.className = 'view-loading-overlay';
  // estilos essenciais INLINE: se view-loading.css falhar/atrasar/vier do cache antigo, o loading
  // não vira um anel gigante solto no fim da página (e nunca fica visível sem o JS mandar)
  el.style.cssText = 'position:fixed;inset:0;z-index:58;display:flex;align-items:center;justify-content:center;' +
    'background:rgba(8,10,18,.78);opacity:0;visibility:hidden;pointer-events:none;transition:opacity .15s ease,visibility 0s linear .15s;';
  el.innerHTML =
  '<div class="view-loading-box">' +
    '<img src="loading.gif" class="view-loading-gif" alt="Carregando" width="88" height="88" style="display:block;width:88px;height:88px;object-fit:contain">' +
  '</div>';
  document.body.appendChild(el);
  _viewLoadingEl = el;
  return el;
}

async function showViewLoading(){
  _viewLoadingDepth++;
  const el = ensureViewLoadingEl();
  el.classList.add('open');
  el.style.opacity = '1'; el.style.visibility = 'visible'; el.style.pointerEvents = 'all'; el.style.transition = 'opacity .15s ease';
  // teto de segurança: se a aba nunca terminar de carregar, o loading não trava a tela para sempre
  clearTimeout(_viewLoadingMaxTimer);
  _viewLoadingMaxTimer = setTimeout(() => { _viewLoadingDepth = 1; hideViewLoading(); }, VIEW_LOADING_MAX_MS);

  if(window.setBusyCursor) setBusyCursor(true);
}

function hideViewLoading(){
  _viewLoadingDepth = Math.max(0, _viewLoadingDepth - 1);
  if(_viewLoadingDepth > 0) return; // ainda tem outra troca "empilhada" rolando

  clearTimeout(_viewLoadingMaxTimer);
  if(_viewLoadingEl){
    _viewLoadingEl.classList.remove('open');
    _viewLoadingEl.style.opacity = '0'; _viewLoadingEl.style.pointerEvents = 'none';
    _viewLoadingEl.style.transition = 'opacity .15s ease, visibility 0s linear .15s'; _viewLoadingEl.style.visibility = 'hidden';
  }
  if(window.setBusyCursor) setBusyCursor(false);
}

// Roda `task` (síncrona ou async) exibindo o mini loading por, no mínimo,
// VIEW_LOADING_MIN_MS — e por mais tempo que isso se `task` demorar mais
// que o mínimo (ex: primeiro carregamento do Mercado).
async function runViewLoading(task){
  const start = Date.now();
  await showViewLoading();
  try {
    await task();
  } finally {
    const elapsed   = Date.now() - start;
    const remaining = VIEW_LOADING_MIN_MS - elapsed;
    if(remaining > 0) await new Promise(r => setTimeout(r, remaining));
    hideViewLoading();
  }
}

window.runViewLoading = runViewLoading;

