// ═══════════════════════════════════════════════════════════════════════
//  AETHER — RELATÓRIO AVANÇADO  (recurso Premium)
//
//  Analisa TODO o histórico de ordens (não só as 100 que a tela carrega) e
//  mostra: resultado realizado e não realizado, taxa de acerto, melhor/pior
//  venda, volume, alocação e detalhe por ativo. Exporta CSV (ordens e
//  posições) pronto pra abrir no Excel/Planilhas (separador ";", decimal ",").
//
//  Método de cálculo: CUSTO MÉDIO por ativo, em ordem cronológica.
//    compra → recalcula o preço médio;  venda → realiza (preço − médio) × qtd.
//  "Taxa de acerto" = % das vendas com resultado realizado positivo.
//
//  No sandbox o relatório usa só os dados do sandbox (nada é buscado no
//  Supabase). Fora do sandbox, busca até REPORT_MAX_ORDERS ordens.
// ═══════════════════════════════════════════════════════════════════════
const Report = (function(){
  const REPORT_MAX_ORDERS = 5000;
  const START_EQUITY = 10000;                       // saldo virtual inicial da conta
  const PERIODS = { all: { label: 'Tudo', ms: 0 }, '30d': { label: '30 dias', ms: 30 * 864e5 }, '7d': { label: '7 dias', ms: 7 * 864e5 } };

  let period = 'all', cache = null, loading = false;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

  // ── dados ─────────────────────────────────────────────────────────────
  // devolve ordens em ordem CRONOLÓGICA crescente: { symbol, side, qty, price, total, source, time(ms) }
  async function loadOrders(){
    const norm = o => ({ symbol: o.symbol, side: o.side, qty: +o.qty, price: +o.price, total: +o.total, source: o.source || 'manual', time: new Date(o.time || o.created_at).getTime() });
    if(window.SANDBOX_ACTIVE || !window._uid){
      return orderHistory.map(norm).sort((a, b) => a.time - b.time);
    }
    try {
      const rows = []; const PAGE = 1000;
      for(let from = 0; from < REPORT_MAX_ORDERS; from += PAGE){
        const { data, error } = await _supabase.from('real_orders')
          .select('symbol, side, qty, price, total, source, created_at')
          .eq('user_id', window._uid).order('created_at', { ascending: true }).range(from, from + PAGE - 1);
        if(error) throw error;
        rows.push(...(data || []));
        if(!data || data.length < PAGE) break;
      }
      return rows.map(norm);
    } catch(e){
      return orderHistory.map(norm).sort((a, b) => a.time - b.time);   // sem rede/tabela: usa o que está na tela
    }
  }

  // ── cálculo (puro: recebe ordens + estado, devolve o relatório) ───────
  function compute(orders, state, periodKey){
    const since = PERIODS[periodKey].ms ? Date.now() - PERIODS[periodKey].ms : 0;
    const pos = {};                                  // symbol -> { qty, avg }
    const per = {};                                  // symbol -> { realized, orders }
    const sells = [];                                // { symbol, pnl, time }
    let volume = 0, buys = 0, sellCount = 0, manual = 0, auto = 0, count = 0;

    orders.forEach(o => {
      if(!(o.qty > 0) || !Number.isFinite(o.price)) return;
      const p = pos[o.symbol] = pos[o.symbol] || { qty: 0, avg: 0 };
      const r = per[o.symbol] = per[o.symbol] || { realized: 0, orders: 0 };
      const inPeriod = o.time >= since;
      if(o.side === 'buy'){
        const nq = p.qty + o.qty;
        p.avg = nq > 0 ? (p.avg * p.qty + o.price * o.qty) / nq : 0;
        p.qty = nq;
      } else {
        const q = Math.min(o.qty, p.qty);            // não vende mais do que tinha (dados inconsistentes)
        const pnl = (o.price - p.avg) * q;
        p.qty -= q;
        if(inPeriod){ r.realized += pnl; sells.push({ symbol: o.symbol, pnl, time: o.time }); }
      }
      if(inPeriod){
        r.orders++; count++; volume += o.qty * o.price;
        if(o.side === 'buy') buys++; else sellCount++;
        if(o.source === 'auto') auto++; else manual++;
      }
    });

    // posições atuais (do estado vivo da carteira — fonte da verdade)
    const rows = [];
    let invested = 0, unrealized = 0;
    Object.entries(state.holdings).forEach(([symbol, h]) => {
      if(!(h.qty > 0)) return;
      const price = Number.isFinite(state.price(symbol)) ? state.price(symbol) : h.avgPrice;
      const value = price * h.qty, cost = h.avgPrice * h.qty;
      invested += value; unrealized += value - cost;
      rows.push({ symbol, qty: h.qty, avg: h.avgPrice, price, value, unreal: value - cost, unrealPct: cost ? (value - cost) / cost * 100 : 0 });
    });
    Object.keys(per).forEach(s => { if(!rows.find(r => r.symbol === s)) rows.push({ symbol: s, qty: 0, avg: 0, price: state.price(s), value: 0, unreal: 0, unrealPct: 0 }); });
    rows.forEach(r => { r.realized = (per[r.symbol] || {}).realized || 0; r.orders = (per[r.symbol] || {}).orders || 0; });
    rows.sort((a, b) => b.value - a.value || a.symbol.localeCompare(b.symbol));

    const realized = sells.reduce((a, s) => a + s.pnl, 0);
    const wins = sells.filter(s => s.pnl > 0).length;
    const best = sells.length ? sells.reduce((a, s) => s.pnl > a.pnl ? s : a) : null;
    const worst = sells.length ? sells.reduce((a, s) => s.pnl < a.pnl ? s : a) : null;
    const equity = state.cash + invested;

    return {
      period: periodKey, count, buys, sells: sellCount, manual, auto, volume,
      realized, unrealized, winRate: sells.length ? wins / sells.length * 100 : null, wins, best, worst,
      cash: state.cash, invested, equity, totalReturn: equity - START_EQUITY, totalReturnPct: (equity - START_EQUITY) / START_EQUITY * 100,
      rows,
    };
  }

  function liveState(){
    return { cash: realCash, holdings, price: s => marketData[s]?.price };
  }

  // ── interface ─────────────────────────────────────────────────────────
  const money = v => (v < 0 ? '−R$ ' : 'R$ ') + fmt(Math.abs(v));
  const signed = v => (v >= 0 ? '+' : '−') + 'R$ ' + fmt(Math.abs(v));
  const cls = v => v > 0.005 ? 'up' : v < -0.005 ? 'down' : '';

  async function open(){
    if(!Premium.require('report')) return;
    $('rep-overlay')?.classList.add('open');
    document.addEventListener('keydown', onKey);
    await refresh(true);
  }
  function close(){ $('rep-overlay')?.classList.remove('open'); document.removeEventListener('keydown', onKey); }
  function bgClose(e){ if(e.target === $('rep-overlay')) close(); }
  function onKey(e){ if(e.key === 'Escape') close(); }

  async function refresh(reload){
    const body = $('rep-body'); if(!body) return;
    if(reload || !cache){
      if(loading) return; loading = true;
      body.innerHTML = '<div class="rep-loading">Carregando histórico completo…</div>';
      try { cache = { orders: await loadOrders(), sandbox: !!window.SANDBOX_ACTIVE }; } finally { loading = false; }
    }
    render();
  }

  function setPeriod(k){ if(PERIODS[k]){ period = k; render(); } }

  function render(){
    const body = $('rep-body'); if(!body || !cache) return;
    const R = compute(cache.orders, liveState(), period);
    R.sandbox = cache.sandbox;

    const card = (label, value, sub, c) => `<div class="rep-card"><div class="rep-card-label">${label}</div><div class="rep-card-value ${c || ''}">${value}</div>${sub ? `<div class="rep-card-sub">${sub}</div>` : ''}</div>`;
    const cards = [
      card('Patrimônio', money(R.equity), `${R.totalReturn >= 0 ? '+' : '−'}${fmt(Math.abs(R.totalReturnPct))}% desde o início`, cls(R.totalReturn)),
      card('Resultado realizado', signed(R.realized), `${R.sells} venda(s) no período`, cls(R.realized)),
      card('Não realizado', signed(R.unrealized), 'posições em aberto', cls(R.unrealized)),
      card('Taxa de acerto', R.winRate == null ? '—' : fmt(R.winRate) + '%', R.winRate == null ? 'sem vendas ainda' : `${R.wins} de ${R.sells} vendas com lucro`),
      card('Melhor venda', R.best ? signed(R.best.pnl) : '—', R.best ? esc(R.best.symbol) : '', R.best ? cls(R.best.pnl) : ''),
      card('Pior venda', R.worst ? signed(R.worst.pnl) : '—', R.worst ? esc(R.worst.symbol) : '', R.worst ? cls(R.worst.pnl) : ''),
      card('Operações', String(R.count), `${R.buys} compras · ${R.sells} vendas`),
      card('Volume negociado', money(R.volume), `${R.manual} manuais · ${R.auto} do robô`),
    ].join('');

    // alocação: caixa + ativos, em % do patrimônio
    const parts = [{ name: 'Caixa', v: Math.max(0, R.cash), color: 'var(--sub)' }]
      .concat(R.rows.filter(r => r.value > 0).map(r => ({ name: r.symbol, v: r.value, color: assetColor(r.symbol) })));
    const tot = parts.reduce((a, p) => a + p.v, 0) || 1;
    const alloc = `
      <div class="rep-alloc-bar">${parts.map(p => `<span style="width:${p.v / tot * 100}%;background:${p.color}" title="${esc(p.name)} ${fmt(p.v / tot * 100)}%"></span>`).join('')}</div>
      <div class="rep-alloc-legend">${parts.map(p => `<span><i style="background:${p.color}"></i>${esc(p.name)} <b>${fmt(p.v / tot * 100)}%</b></span>`).join('')}</div>`;

    const table = R.rows.length ? `
      <div class="rep-table-wrap"><table class="rep-table">
        <thead><tr><th>Ativo</th><th>Qtd</th><th>Preço médio</th><th>Preço atual</th><th>Não realizado</th><th>Realizado</th><th>Ordens</th></tr></thead>
        <tbody>${R.rows.map(r => `<tr>
          <td><b>${esc(r.symbol)}</b></td><td>${r.qty}</td>
          <td>${r.qty ? 'R$ ' + fmt(r.avg) : '—'}</td><td>${Number.isFinite(r.price) ? 'R$ ' + fmt(r.price) : '—'}</td>
          <td class="${cls(r.unreal)}">${r.qty ? signed(r.unreal) + ` <small>(${r.unrealPct >= 0 ? '+' : '−'}${fmt(Math.abs(r.unrealPct))}%)</small>` : '—'}</td>
          <td class="${cls(r.realized)}">${r.orders ? signed(r.realized) : '—'}</td><td>${r.orders}</td></tr>`).join('')}</tbody>
      </table></div>` : '<div class="rep-empty">Nenhuma operação ainda. Faça sua primeira compra no Mercado.</div>';

    body.innerHTML = `
      ${R.sandbox ? '<div class="rep-sbx">Relatório do <b>Sandbox</b> — não inclui sua conta real.</div>' : ''}
      <div class="rep-periods">${Object.entries(PERIODS).map(([k, p]) => `<button type="button" class="rep-chip${k === period ? ' on' : ''}" onclick="Report.setPeriod('${k}')">${p.label}</button>`).join('')}
        <span class="rep-note">${cache.orders.length} ordem(ns) no histórico</span></div>
      <div class="rep-cards">${cards}</div>
      <div class="rep-h">Alocação</div>${alloc}
      <div class="rep-h">Por ativo</div>${table}
      <p class="rep-foot">Cálculo por custo médio. O período filtra vendas e operações; posições e patrimônio são sempre os de agora. Valores simulados, sem dinheiro real.</p>
      <div class="rep-actions">
        <button class="rep-btn" onclick="Report.exportOrders()">Exportar ordens (CSV)</button>
        <button class="rep-btn" onclick="Report.exportPositions()">Exportar posições (CSV)</button>
      </div>`;
  }

  // ── exportação CSV (Excel pt-BR: BOM + ";" + decimal ",") ─────────────
  const num = (n, d = 2) => Number.isFinite(n) ? n.toFixed(d).replace('.', ',') : '';
  const cell = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCsv = (head, rows) => '﻿' + [head].concat(rows).map(r => r.map(cell).join(';')).join('\r\n');

  function download(name, csv){
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10) + (window.SANDBOX_ACTIVE ? '-sandbox' : '');

  function ordersCsv(orders){
    return toCsv(['Data/hora', 'Ativo', 'Tipo', 'Quantidade', 'Preço (R$)', 'Total (R$)', 'Origem'],
      orders.map(o => [new Date(o.time).toLocaleString('pt-BR'), o.symbol, o.side === 'buy' ? 'Compra' : 'Venda', o.qty, num(o.price), num(o.total), o.source === 'auto' ? 'Robô' : 'Manual']));
  }
  function positionsCsv(R){
    return toCsv(['Ativo', 'Quantidade', 'Preço médio (R$)', 'Preço atual (R$)', 'Valor (R$)', 'Não realizado (R$)', 'Não realizado (%)', 'Realizado (R$)', 'Ordens'],
      R.rows.map(r => [r.symbol, r.qty, num(r.avg), num(r.price), num(r.value), num(r.unreal), num(r.unrealPct), num(r.realized), r.orders]));
  }

  function exportOrders(){ if(!cache) return; download(`aether-ordens-${stamp()}.csv`, ordersCsv(cache.orders)); }
  function exportPositions(){ if(!cache) return; download(`aether-posicoes-${stamp()}.csv`, positionsCsv(compute(cache.orders, liveState(), period))); }

  return { open, close, bgClose, setPeriod, exportOrders, exportPositions, _compute: compute, _ordersCsv: ordersCsv };
})();
window.Report = Report;
