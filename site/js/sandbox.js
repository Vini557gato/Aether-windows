// ═══════════════════════════════════════════════════════════════════════
//  AETHER SANDBOX  (recurso Premium)
//
//  Uma conta de testes ISOLADA, com mercado manipulável: o usuário define
//  saldo e preços, aplica cenários (crash, rali…) e "avança o tempo" com
//  volatilidade configurável — sem gastar nada e sem tocar na conta real.
//
//  COMO O ISOLAMENTO FUNCIONA
//  O app guarda tudo em variáveis globais (realCash, holdings, marketData,
//  série do gráfico…). Ao entrar, tiramos um SNAPSHOT dessas variáveis e
//  trocamos por um estado novo de sandbox; ao sair, restauramos o snapshot.
//  Enquanto window.SANDBOX_ACTIVE for true:
//    • wallet.js / dashboard.js NÃO gravam nada no Supabase nem no localStorage;
//    • quotes.js NÃO busca cotações reais (os preços são os do sandbox);
//    • engagement.js (ranking, metas, pontos) ignora tudo e enxerga só o
//      valor REAL congelado em window.SANDBOX_REAL.
//  Resultado: nada feito aqui afeta saldo real, ranking, pontos ou metas.
// ═══════════════════════════════════════════════════════════════════════
const Sandbox = (function(){
  const START_CASH = 10000;
  const FALLBACK_PRICE = { PETR4: 38, VALE3: 62, ITUB4: 34, MGLU3: 9, BTC: 350000, ETH: 18000, BNB: 3200, SOL: 900 };
  const TREND = { alta: 0.0025, neutra: 0, queda: -0.0025 };          // deriva diária
  const VOL   = { baixa: 0.008, media: 0.018, alta: 0.035 };            // desvio diário (cripto = x1,8)
  const MAX_STEPS = 90;

  let on = false, snap = null, base = {}, simDay = 0;
  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  const round = n => n >= 100 ? +n.toFixed(2) : +n.toFixed(4);
  const catOf = s => (ASSET_CATALOG.find(a => a.symbol === s) || {}).cat;

  const ICON_FLASK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6"/><path d="M10 3v6L4.5 19a1.6 1.6 0 0 0 1.4 2.4h12.2a1.6 1.6 0 0 0 1.4-2.4L14 9V3"/><path d="M7.5 15h9"/></svg>';

  function isActive(){ return on; }

  // ── entrada / saída ───────────────────────────────────────────────────
  function toggle(){ if(on) openPanel(); else enter(); }

  function enter(){
    if(on) return;
    if(!window.Premium || !Premium.require('sandbox')) return;
    if(!window._loggedIn){ if(typeof openAuth === 'function') openAuth('login'); return; }

    saveEquityHistory(true);                              // garante o histórico REAL gravado antes de bloquear a persistência
    const realEquity = +(realCash + portfolioValue()).toFixed(2);

    snap = {
      realCash, totalOrders, conservativeMode,
      holdings: clone(holdings), orderHistory: clone(orderHistory), manualQty: clone(manualQty),
      strategyConfig: clone(strategyConfig), marketData: clone(marketData), priceTicks: clone(priceTicks),
      equityData: equityData.slice(), equityTimes: equityTimes.slice(), equityMarks: equityMarks.slice(), recentDeltas: recentDeltas.slice(),
      lastEquityValue, flatStreak, lastPushTs, sessionStartEquity, sessionStartHoldings: clone(sessionStartHoldings),
      eqHist: eqHist.slice(), eqKey, eqLastRec, eqDirty,
      ordersBuf: ordersBuf.slice(), ordersHtml: ($('orders-body') || {}).innerHTML,
      realEquity,
    };
    window.SANDBOX_REAL = { equity: realEquity, orders: totalOrders };
    window.SANDBOX_ACTIVE = true; on = true; simDay = 0;

    // estado novo de sandbox
    realCash = START_CASH; holdings = {}; orderHistory = []; totalOrders = 0; manualQty = {};
    strategyConfig = defaultStrategyConfig();
    marketData = clone(snap.marketData);
    base = {};
    ASSET_CATALOG.forEach(a => {
      const d = marketData[a.symbol] = marketData[a.symbol] || { ...a };
      if(!Number.isFinite(d.price) || d.price <= 0) d.price = FALLBACK_PRICE[a.symbol] || 10;
      d.error = false; d.changePct = 0;
      base[a.symbol] = d.price;
    });
    priceTicks = {};
    ASSET_CATALOG.forEach(a => { recordPriceTick(a.symbol, base[a.symbol]); recordPriceTick(a.symbol, base[a.symbol]); recordPriceTick(a.symbol, base[a.symbol]); });
    ordersBuf.length = 0; resetOrdersTable();
    rebase();

    document.body.classList.add('sandbox-on');
    syncUI(); renderAll();
    openPanel();
  }

  function exit(silent){
    if(!on) return;
    if(!silent && !window.confirm('Sair do sandbox? Tudo que você fez aqui será descartado. Sua conta real não foi alterada.')) return;
    closePanel();
    window.SANDBOX_ACTIVE = false; on = false; delete window.SANDBOX_REAL;

    ({ realCash, totalOrders, conservativeMode } = snap);
    holdings = snap.holdings; orderHistory = snap.orderHistory; manualQty = snap.manualQty;
    strategyConfig = snap.strategyConfig; marketData = snap.marketData; priceTicks = snap.priceTicks;
    equityData = snap.equityData; equityTimes = snap.equityTimes; equityMarks = snap.equityMarks; recentDeltas = snap.recentDeltas;
    lastEquityValue = snap.lastEquityValue; flatStreak = snap.flatStreak; lastPushTs = snap.lastPushTs;
    sessionStartEquity = snap.sessionStartEquity; sessionStartHoldings = snap.sessionStartHoldings;
    eqHist = snap.eqHist; eqKey = snap.eqKey; eqLastRec = snap.eqLastRec; eqDirty = snap.eqDirty;
    ordersBuf.length = 0; snap.ordersBuf.forEach(o => ordersBuf.push(o));
    const tb = $('orders-body'); if(tb && snap.ordersHtml != null) tb.innerHTML = snap.ordersHtml;
    snap = null; base = {};

    document.body.classList.remove('sandbox-on');
    syncUI(); renderAll();
    if(typeof loadMarketData === 'function' && typeof marketLoadedOnce !== 'undefined' && marketLoadedOnce) loadMarketData();   // preços reais de volta
  }

  // ── helpers de estado ─────────────────────────────────────────────────
  function resetOrdersTable(){
    const tb = $('orders-body');
    if(tb) tb.innerHTML = '<tr><td colspan="6" style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">Aguardando primeiras ordens…</td></tr>';
  }

  // recomeça a linha de base (lucro/perda e gráfico partem do valor de agora)
  function rebase(){
    const start = +(realCash + portfolioValue()).toFixed(2);
    resetEquitySeries(start);
    sessionStartEquity = start;
    sessionStartHoldings = {};
    Object.entries(holdings).forEach(([s, h]) => { if(h.qty > 0) sessionStartHoldings[s] = (marketData[s]?.price ?? h.avgPrice) * h.qty; });
    lastEquityValue = start; flatStreak = 0;
    eqKey = eqStorageKey(); eqHist = [[Date.now(), start]]; eqLastRec = Date.now(); eqDirty = false;
    redrawCharts();
  }

  function redrawCharts(){
    Object.values(equityCharts).forEach(c => { if(!c) return; syncChartSeries(c); c.update('none'); });
  }

  function renderAll(){
    refreshWalletUI(); renderPortfolio(); renderHistory(); renderStrategyList();
    renderMarketList(); renderHomeMovers(); refreshOpenAssetChart(); redrawCharts();
    if(typeof updateCards === 'function') updateCards();
    renderPanel();
  }

  function afterPriceChange(){
    refreshWalletUI(); renderMarketList(); renderHomeMovers();
    if(typeof currentView !== 'undefined' && currentView === 'portfolio') renderPortfolio();
    pushEquityChart(); refreshOpenAssetChart(); renderPanel();
  }

  // ── manipulação do mercado ────────────────────────────────────────────
  function setPrice(symbol, value, silent){
    const v = parseFloat(String(value).replace(',', '.'));
    const d = marketData[symbol];
    if(!on || !d || !Number.isFinite(v) || v <= 0) return false;
    d.price = round(v);
    d.changePct = (d.price / base[symbol] - 1) * 100;
    recordPriceTick(symbol, d.price);
    if(!silent) afterPriceChange();
    return true;
  }

  function inScope(symbol, scope){ return scope === 'all' || catOf(symbol) === scope; }

  function shock(pct, scope){
    if(!on) return;
    ASSET_CATALOG.forEach(a => { if(inScope(a.symbol, scope)) setPrice(a.symbol, marketData[a.symbol].price * (1 + pct / 100), true); });
    afterPriceChange();
  }

  const gauss = () => { let u = 0, v = 0; while(!u) u = Math.random(); v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

  // avança N dias com movimento browniano geométrico (deriva + volatilidade)
  function advance(days, trend, vol, scope){
    if(!on) return;
    const mu = TREND[trend] ?? 0, sig = VOL[vol] ?? VOL.media;
    const steps = Math.min(MAX_STEPS, Math.max(1, Math.round(days)));
    const perStep = days / steps;
    for(let i = 0; i < steps; i++){
      ASSET_CATALOG.forEach(a => {
        if(!inScope(a.symbol, scope || 'all')) return;
        const s = sig * (a.cat === 'cripto' ? 1.8 : 1);
        const f = Math.exp((mu - s * s / 2) * perStep + s * Math.sqrt(perStep) * gauss());
        setPrice(a.symbol, marketData[a.symbol].price * f, true);
      });
      pushEquityChart();
    }
    simDay += days;
    syncUI(); afterPriceChange();
  }

  function setCash(value){
    const v = parseFloat(String(value).replace(/\./g, '').replace(',', '.'));
    if(!on || !Number.isFinite(v) || v < 0) return;
    realCash = +v.toFixed(2);
    rebase(); renderAll();
  }

  function resetPortfolio(){
    if(!on) return;
    realCash = START_CASH; holdings = {}; orderHistory = []; totalOrders = 0; manualQty = {};
    strategyConfig = defaultStrategyConfig(); ordersBuf.length = 0; resetOrdersTable();
    ASSET_CATALOG.forEach(a => { marketData[a.symbol].price = base[a.symbol]; marketData[a.symbol].changePct = 0; });
    simDay = 0; rebase(); syncUI(); renderAll();
  }

  // ── interface ─────────────────────────────────────────────────────────
  function syncUI(){
    const banner = $('sbx-banner'); if(banner) banner.style.display = on ? '' : 'none';
    const day = $('sbx-day'); if(day) day.textContent = simDay > 0 ? ` · Dia ${simDay}` : '';
    const lbl = $('sbx-menu-label'); if(lbl) lbl.textContent = on ? 'Painel do sandbox' : 'Sandbox';
  }

  function openPanel(){ if(!on) return; renderPanel(true); $('sbx-overlay')?.classList.add('open'); document.addEventListener('keydown', onKey); }
  function closePanel(){ $('sbx-overlay')?.classList.remove('open'); document.removeEventListener('keydown', onKey); }
  function bgClose(e){ if(e.target === $('sbx-overlay')) closePanel(); }
  function onKey(e){ if(e.key === 'Escape') closePanel(); }

  function fmtPrice(n){ return n >= 100 ? fmt(n) : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }); }

  function renderPanel(full){
    const box = $('sbx-prices'); if(!box || !on) return;
    const focused = document.activeElement;
    if(full || !box.children.length){
      box.innerHTML = ASSET_CATALOG.map(a => `
        <div class="sbx-row" data-sym="${a.symbol}">
          <div class="sbx-sym"><span class="sbx-dot" style="background:${assetColor(a.symbol)}"></span>${a.symbol}<small>${a.cat === 'cripto' ? 'cripto' : 'ação'}</small></div>
          <button type="button" class="sbx-step" onclick="Sandbox.nudge('${a.symbol}',-10)">−10%</button>
          <input class="sbx-input" inputmode="decimal" value="" onkeydown="if(event.key==='Enter')this.blur()" onchange="Sandbox.setPrice('${a.symbol}',this.value)">
          <button type="button" class="sbx-step" onclick="Sandbox.nudge('${a.symbol}',10)">+10%</button>
          <span class="sbx-chg"></span>
        </div>`).join('');
    }
    box.querySelectorAll('.sbx-row').forEach(row => {
      const s = row.dataset.sym, d = marketData[s]; if(!d) return;
      const inp = row.querySelector('.sbx-input'); if(inp !== focused) inp.value = fmtPrice(d.price);
      const c = row.querySelector('.sbx-chg'), p = d.changePct || 0;
      c.textContent = (p >= 0 ? '+' : '') + p.toFixed(1) + '%'; c.className = 'sbx-chg ' + (p > 0.05 ? 'up' : p < -0.05 ? 'down' : '');
    });
    const cash = $('sbx-cash'); if(cash && cash !== focused) cash.value = fmtPrice(realCash);
    const eq = $('sbx-equity'); if(eq) eq.textContent = 'R$ ' + fmt(realCash + portfolioValue());
  }

  function nudge(symbol, pct){ if(on && marketData[symbol]) setPrice(symbol, marketData[symbol].price * (1 + pct / 100)); }

  function runAdvance(){
    advance(parseInt($('sbx-days').value) || 1, $('sbx-trend').value, $('sbx-vol').value, $('sbx-scope').value);
  }
  function runShock(pct){ shock(pct, $('sbx-scope').value); }

  // bolhas de cenário (cada uma = choque imediato + opcional)
  const SCENARIOS = [
    { label: 'Crash −30%',      fn: () => runShock(-30) },
    { label: 'Correção −10%',   fn: () => runShock(-10) },
    { label: 'Alta +10%',       fn: () => runShock(10) },
    { label: 'Euforia +30%',    fn: () => runShock(30) },
    { label: 'Bolha e estouro', fn: () => { advance(30, 'alta', 'media', $('sbx-scope').value); advance(5, 'queda', 'alta', $('sbx-scope').value); } },
    { label: 'Mercado lateral', fn: () => advance(30, 'neutra', 'baixa', $('sbx-scope').value) },
  ];
  function runScenario(i){ SCENARIOS[i]?.fn(); }

  return { isActive, toggle, enter, exit, openPanel, closePanel, bgClose, setPrice, nudge, setCash, resetPortfolio, runAdvance, runScenario, SCENARIOS, ICON_FLASK };
})();
window.Sandbox = Sandbox;

// monta os botões de cenário (uma vez)
document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('sbx-scenarios');
  if(box && !box.children.length) box.innerHTML = Sandbox.SCENARIOS.map((s, i) => `<button type="button" class="sbx-chip" onclick="Sandbox.runScenario(${i})">${s.label}</button>`).join('');
});
