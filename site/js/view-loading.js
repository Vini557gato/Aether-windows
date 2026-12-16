// ═══════════════════════════════════════════════════════════════════════
// LOADING AO TROCAR DE ABA — AUTOMÁTICO (só aparece se a aba demorar)
//
// Trocar de aba (Início/Mercado/Dashboard/Portfólio/Histórico) é instantâneo: o
// conteúdo aparece na hora e NENHUM loading é mostrado. A tela de carregamento
// (gif "Carregando…" + cursor ocupado) só entra se a aba ainda estiver
// carregando depois de VIEW_LOADING_DELAY_MS — por exemplo a primeira busca de
// cotações do Mercado numa conexão lenta.
//
// Quando ela chega a aparecer, fica pelo menos VIEW_LOADING_MIN_SHOWN_MS na tela
// (pra não piscar). Teto de segurança: VIEW_LOADING_MAX_MS.
//
// De propósito, isso NÃO passa pelo switchView e não cobre:
//   - o menu flutuante da conta (toggleProfileMenu) — é local e instantâneo
//   - os painéis que abrem a partir dele (Minha conta / Configurações /
//     Meu desempenho) e o "Sobre" — mesma lógica, nada ali depende de rede
//   - a entrada no app (openDashboard) — o esqueleto do Início (boot-skeleton.css)
//     cuida da espera ali
// ═══════════════════════════════════════════════════════════════════════

const VIEW_LOADING_DELAY_MS     = 400;   // só mostra o loading se a aba demorar mais que isso
const VIEW_LOADING_MIN_SHOWN_MS = 300;   // depois de aparecer, não some antes disso (evita piscar)
const VIEW_LOADING_MAX_MS       = 8000;  // teto: depois disso o loading some mesmo sem os dados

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

function showViewLoading(){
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

// Roda `task` (síncrona ou async) sem mostrar nada. O loading só aparece se `task`
// ainda estiver rodando depois de VIEW_LOADING_DELAY_MS — e mesmo assim só se
// `isStale()` (opcional) disser que a pessoa não saiu dessa aba nesse meio tempo.
async function runViewLoading(task, isStale){
  let shownAt = 0;
  const timer = setTimeout(() => {
    if(isStale && isStale()) return;           // já foi pra outra aba: não cobre a tela à toa
    shownAt = Date.now();
    showViewLoading();
  }, VIEW_LOADING_DELAY_MS);

  try {
    await task();
  } finally {
    clearTimeout(timer);
    if(shownAt){
      const remaining = VIEW_LOADING_MIN_SHOWN_MS - (Date.now() - shownAt);
      if(remaining > 0) await new Promise(r => setTimeout(r, remaining));
      hideViewLoading();
    }
  }
}

window.runViewLoading = runViewLoading;
