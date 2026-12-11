// ═══════════════════════════════════════════
// INÍCIO ESTILO CARTEIRA — resumo do patrimônio, alocação e posições.
// Só lê o estado (realCash, holdings, marketData); quem escreve continua sendo wallet.js.
// ═══════════════════════════════════════════
(function(){
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function positions(){
  const out = [];
  Object.entries(holdings || {}).forEach(([symbol, h]) => {
    if(!h || h.qty <= 0) return;
    const raw = marketData[symbol]?.price ?? h.avgPrice;
    const price = Number.isFinite(raw) ? raw : 0;
    const value = price * h.qty;
    // resultado da posição = preço atual contra o preço médio pago
    const avg = Number.isFinite(h.avgPrice) ? h.avgPrice : 0;
    const diff = avg > 0 ? (price - avg) * h.qty : 0;
    const pct = avg > 0 ? (price - avg) / avg * 100 : 0;
    const asset = ASSET_CATALOG.find(a => a.symbol === symbol);
    out.push({ symbol, name: asset?.name || symbol, qty: h.qty, price, value, diff, pct });
  });
  return out.sort((a, b) => b.value - a.value);
}

function renderAlloc(pos, cash){
  const el = $('home-alloc'); if(!el) return;
  const invested = pos.reduce((s, p) => s + p.value, 0);
  const total = Math.max(0, cash) + invested;
  if(total <= 0){ el.innerHTML = ''; return; }
  const parts = [{ label: 'Caixa', value: Math.max(0, cash), color: 'rgba(var(--accent-rgb),.35)' },
    ...pos.map(p => ({ label: p.symbol, value: p.value, color: assetColor(p.symbol) }))].filter(p => p.value > 0);
  el.innerHTML = `
    <div class="pay-alloc-bar" role="img" aria-label="Alocação do patrimônio">${parts.map(p => `<i style="width:${(p.value / total * 100).toFixed(2)}%;background:${p.color}" title="${esc(p.label)} ${(p.value / total * 100).toFixed(1)}%"></i>`).join('')}</div>
    <div class="pay-alloc-leg">${parts.slice(0, 5).map(p => `<span><i style="background:${p.color}"></i>${esc(p.label)} <b>${(p.value / total * 100).toFixed(0)}%</b></span>`).join('')}${parts.length > 5 ? `<span>+${parts.length - 5}</span>` : ''}</div>`;
}

function renderPositions(pos){
  const el = $('home-pos-list'); if(!el) return;
  if(!pos.length){
    el.innerHTML = `<div class="pay-empty"><p>Você ainda não tem investimentos. Escolha um ativo no Mercado para começar com o seu saldo simulado.</p><button class="btn-main" onclick="switchView('market')">Fazer o primeiro investimento</button></div>`;
    return;
  }
  el.innerHTML = pos.slice(0, 6).map(p => {
    const up = p.diff >= 0;
    return `<button type="button" class="pay-pos" onclick="openTrade('${esc(p.symbol)}')">
      <span class="market-asset-icon" style="background:${assetColor(p.symbol)}">${esc(p.symbol.slice(0, 2))}</span>
      <span class="pay-pos-id"><b>${esc(p.symbol)}</b><small>${p.qty} un · R$ ${fmt(p.price)}</small></span>
      <span class="pay-pos-val"><b>R$ ${fmt(p.value)}</b><small class="${up ? 'pos' : 'neg'}">${up ? '+' : '−'}R$ ${fmt(Math.abs(p.diff))} (${up ? '+' : '−'}${fmt(Math.abs(p.pct))}%)</small></span>
    </button>`;
  }).join('') + (pos.length > 6 ? `<a href="#" class="pay-link pay-more" onclick="switchView('portfolio');return false">+${pos.length - 6} ativos</a>` : '');
}

window.renderHomeSummary = function(){
  if(typeof holdings === 'undefined' || typeof marketData === 'undefined' || !$('home-pos-list')) return;
  const pos = positions();
  const invested = pos.reduce((s, p) => s + p.value, 0);
  const inv = $('home-invested'); if(inv) inv.textContent = 'R$ ' + fmt(invested);
  renderAlloc(pos, realCash);
  renderPositions(pos);
  const lucro = $('home-lucro');
  if(lucro) lucro.classList.toggle('red', lucro.textContent.startsWith('-'));
};

// preços mudam sem passar pelo refreshWalletUI: atualiza enquanto a Início está aberta
setInterval(() => {
  if(window._loggedIn && typeof currentView !== 'undefined' && currentView === 'home' && !document.hidden) window.renderHomeSummary();
}, 4000);
})();
