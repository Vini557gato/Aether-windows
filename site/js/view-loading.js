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

let _viewLoadingEl    = null;
let _viewLoadingDepth = 0; // troca de aba rápida demais não fecha a tela cedo

function ensureViewLoadingEl(){
  if(_viewLoadingEl) return _viewLoadingEl;
  const el = document.createElement('div');
  el.id = 'view-loading-overlay';
  el.className = 'view-loading-overlay';
  el.innerHTML =
  '<div class="view-loading-box">' +
    '<img src="loading.gif" class="view-loading-gif" alt="Carregando">' +
  '</div>';
  document.body.appendChild(el);
  _viewLoadingEl = el;
  return el;
}

async function showViewLoading(){
  _viewLoadingDepth++;
  const el = ensureViewLoadingEl();
  el.classList.add('open');

  if(window.setBusyCursor) setBusyCursor(true);
}

function hideViewLoading(){
  _viewLoadingDepth = Math.max(0, _viewLoadingDepth - 1);
  if(_viewLoadingDepth > 0) return; // ainda tem outra troca "empilhada" rolando

  if(_viewLoadingEl) _viewLoadingEl.classList.remove('open');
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

