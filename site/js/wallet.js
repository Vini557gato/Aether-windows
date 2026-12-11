// ── posições / carteira (auto e manual) ──
// NOTA: o gráfico de patrimônio, os cards do topo, a config de estratégias
// e a tabela "Últimas ordens" agora vivem em dashboard.js — aqui só fica o
// motor de carteira em si (fonte única de verdade dos dados reais).

// manualQty[symbol] = teto de unidades que o robô pode acumular naquele
// ativo — cresce só quando VOCÊ compra manualmente no Mercado, some quando
// você vende manualmente. O robô nunca compra além desse teto; ele pode
// vender e recomprar dentro dele, mas pra crescer a posição precisa de
// compra manual de novo.
let manualQty = {};

async function addOrder(){
  // antes sorteava 1 ativo entre TODOS os habilitados e desistia da rodada
  // inteira se aquele em particular ainda não tivesse cotação (null) — na
  // prática isso fazia ativos com cotação menos confiável (ex: cripto,
  // sujeita a rate limit do CoinGecko) parecerem "travados" sem nenhuma
  // ordem, mesmo com outros ativos habilitados operando normalmente.
  // Agora só sorteia entre os habilitados que JÁ têm preço carregado.
  const tradable = activeStrategyAssets().filter(symbol => marketData[symbol]?.price != null);
  if(tradable.length === 0) return;

  const asset = tradable[Math.floor(Math.random() * tradable.length)];
  const price = marketData[asset].price;

  const baseQty = strategyConfig[asset]?.qty ?? 10;
  let qty = Math.max(1, Math.round(baseQty * (0.7 + Math.random() * 0.6)));

  const owned = holdings[asset]?.qty || 0;
  const cap = manualQty[asset] || 0;
  let isBuy = owned >= qty ? Math.random() > .45 : true;

  // sem "espaço" de compra manual liberado nesse ativo: o robô não cresce
  // a posição sozinho — só vende o que já tem, ou pula a rodada se já
  // estiver zerado
  if(isBuy && owned >= cap){
    if(owned > 0) isBuy = false;
    else return;
  }

  // modo conservador: nunca deixa o caixa ficar negativo, reduzindo a
  // quantidade pra caber no saldo disponível (pula a ordem se nem 1 unidade
  // couber). Fora do modo conservador (padrão), o caixa pode ficar
  // negativo — como uma conta em margem — mas com um limite sensato: no
  // máximo o equivalente ao patrimônio inicial da sessão (~2x de
  // alavancagem total), não uma dívida sem fim. Sem esse teto, o robô
  // continuava comprando de um saldo já bem negativo, cavando um buraco
  // cada vez maior (chegou a -R$359 mil numa conta de R$13 mil).
  if(isBuy){
    const maxLeverageDebt = sessionBaselineEquity();
    const roomLeft = Math.max(0, cap - owned); // teto da compra manual
    if(roomLeft < 1) return;
    if(conservativeMode){
      const maxAffordable = Math.floor(realCash / price);
      if(maxAffordable < 1) return;
      qty = Math.min(qty, maxAffordable, roomLeft);
    } else {
      const maxAffordableWithMargin = Math.floor((realCash + maxLeverageDebt) / price);
      if(maxAffordableWithMargin < 1) return;
      qty = Math.min(qty, maxAffordableWithMargin, roomLeft);
    }
  }

  const total = +(qty * price).toFixed(2);

  if(isBuy){
    realCash = +(realCash - total).toFixed(2);
    let h = holdings[asset];
    if(!h || h.qty <= 0 || !Number.isFinite(h.avgPrice)) h = { qty: 0, avgPrice: price };
    const newQty = h.qty + qty;
    h.avgPrice = +(((h.avgPrice * h.qty) + total) / newQty).toFixed(2);
    h.qty = newQty;
    holdings[asset] = h;
  } else {
    const h = holdings[asset];
    if(!h || h.qty < qty) return; // não vende o que não tem
    realCash = +(realCash + total).toFixed(2);
    h.qty -= qty;
    holdings[asset] = h;
    await disableStrategyIfSoldOut(asset);
  }

  totalOrders++;
  const order = { symbol: asset, side: isBuy ? 'buy' : 'sell', qty, price, total, source: 'auto', time: new Date().toISOString() };
  orderHistory.unshift(order);
  pushRecentOrder({ asset, isBuy, qty, price });

  refreshWalletUI();
  renderPortfolio();
  renderHistory();
  renderStrategyList();
  pushEquityChart();

  // nota: strategyConfig só é persistido quando o usuário salva no modal
  // (saveStrategyConfig), não a cada ordem automática — evita upserts
  // desnecessários no Supabase a cada 2.5s.
  await Promise.all([ persistWalletCash(), persistHolding(asset), persistOrder(order) ]);
}

// ═══════════════════════════════════════════
// CARTEIRA DA CONTA — saldo único, compartilhado entre compras manuais
// (Mercado/Portfólio) e ordens automáticas (Dashboard/Estratégias).
// Persistida no Supabase nas tabelas: real_wallet, real_holdings, real_orders
// ═══════════════════════════════════════════
let realCash = 10000;
let holdings = {};      // symbol -> { qty, avgPrice }
let orderHistory = [];  // { symbol, side, qty, price, total, time, source }
let totalOrders = 0;    // contador único de ordens executadas (manuais + automáticas)
let tradeSide = 'buy';

async function loadWallet(){
  if(!window._uid){ realCash = 10000; holdings = {}; orderHistory = []; totalOrders = 0; manualQty = {}; return; }
  try {
    let { data: wallet } = await _supabase.from('real_wallet').select('cash').eq('id', window._uid).single();
    if(!wallet){
      // linha ainda não existia pra esse usuário (ex: confirmação de e-mail
      // impediu a criação no cadastro) — cria agora com o padrão de R$ 10.000
      const { data: created } = await _supabase.from('real_wallet')
        .upsert({ id: window._uid, cash: 10000, updated_at: new Date().toISOString() })
        .select('cash').single();
      wallet = created;
    }
    realCash = wallet?.cash ?? 10000;

    const { data: hRows } = await _supabase.from('real_holdings').select('symbol, qty, avg_price').eq('user_id', window._uid);
    holdings = {};
    (hRows || []).forEach(h => {
      const avg = Number(h.avg_price);
      holdings[h.symbol] = { qty: h.qty, avgPrice: Number.isFinite(avg) ? avg : 0 };
    });

    const { data: oRows } = await _supabase.from('real_orders').select('symbol, side, qty, price, total, source, created_at')
      .eq('user_id', window._uid).order('created_at', { ascending: false }).limit(100);
    orderHistory = (oRows || []).map(o => ({ symbol: o.symbol, side: o.side, qty: o.qty, price: o.price, total: o.total, source: o.source || 'manual', time: o.created_at }));
    totalOrders = orderHistory.length;

    // teto de compra manual por ativo: soma de TODAS as ordens manuais
    // (sem o limite de 100 acima, que é só pra exibição do histórico)
    const { data: mRows } = await _supabase.from('real_orders').select('symbol, side, qty')
      .eq('user_id', window._uid).eq('source', 'manual');
    manualQty = {};
    (mRows || []).forEach(o => {
      manualQty[o.symbol] = (manualQty[o.symbol] || 0) + (o.side === 'buy' ? o.qty : -o.qty);
    });
    Object.keys(manualQty).forEach(s => { if(manualQty[s] < 0) manualQty[s] = 0; });
  } catch(e){ /* tabelas podem não existir ainda — segue com defaults locais */ }

  refreshWalletUI();
}

async function persistWalletCash(){
  if(!window._uid || window.SANDBOX_ACTIVE) return;   // sandbox: nada é gravado na conta real
  try {
    await _supabase.from('real_wallet').upsert({ id: window._uid, cash: realCash, updated_at: new Date().toISOString() });
  } catch(e) {}
}

async function persistHolding(symbol){
  if(!window._uid || window.SANDBOX_ACTIVE) return;
  const h = holdings[symbol];
  try {
    if(!h || h.qty <= 0){
      await _supabase.from('real_holdings').delete().eq('user_id', window._uid).eq('symbol', symbol);
    } else {
      await _supabase.from('real_holdings').upsert({ user_id: window._uid, symbol, qty: h.qty, avg_price: h.avgPrice });
    }
  } catch(e) {}
}

async function persistOrder(order){
  if(!window._uid || window.SANDBOX_ACTIVE) return;
  try {
    await _supabase.from('real_orders').insert({
      user_id: window._uid, symbol: order.symbol, side: order.side,
      qty: order.qty, price: order.price, total: order.total, source: order.source || 'manual',
    });
  } catch(e) {}
}

function refreshWalletUI(){
  const totalEquity = realCash + portfolioValue();
  const baseline = sessionBaselineEquity();
  const diff = totalEquity - baseline;

  // home
  const homeSaldo = document.getElementById('home-saldo');
  if(homeSaldo) homeSaldo.textContent = 'R$ ' + fmt(totalEquity);
  const homeSaldoInline = document.getElementById('home-saldo-inline');
  if(homeSaldoInline) homeSaldoInline.textContent = fmtMoney(realCash);
  const homeAtivos = document.getElementById('home-ativos');
  if(homeAtivos) homeAtivos.textContent = Object.keys(holdings).filter(s => holdings[s].qty > 0).length;
  const homeBadge = document.getElementById('home-saldo-badge');
  if(homeBadge){
    homeBadge.textContent = (diff >= 0 ? '▲ +' : '▼ ') + fmt(Math.abs(diff/baseline*100)) + '%';
    homeBadge.className = 'card-badge ' + (diff >= 0 ? 'up' : 'down');
  }
  const homeLucro = document.getElementById('home-lucro');
  if(homeLucro){
    homeLucro.textContent = (diff >= 0 ? '+R$ ' : '-R$ ') + fmt(Math.abs(diff));
    homeLucro.className = 'card-value ' + (diff >= 0 ? 'green' : 'red');
  }

  // portfolio
  const portCash = document.getElementById('port-cash');
  if(portCash) portCash.textContent = fmtMoney(realCash);
  const portCount = document.getElementById('port-count');
  if(portCount) portCount.textContent = Object.keys(holdings).filter(s => holdings[s].qty > 0).length;
  const portTotal = document.getElementById('port-total-value');
  if(portTotal) portTotal.textContent = 'R$ ' + fmt(totalEquity);
  const portTotalBadge = document.getElementById('port-total-badge');
  if(portTotalBadge){
    portTotalBadge.textContent = (diff >= 0 ? '▲ +' : '▼ ') + fmt(Math.abs(diff/baseline*100)) + '%';
    portTotalBadge.className = 'card-badge ' + (diff >= 0 ? 'up' : 'down');
  }

  const tradeCash = document.getElementById('trade-cash-available');
  if(tradeCash) tradeCash.textContent = fmtMoney(realCash);

  // dashboard (mesma fonte de verdade — saldo único da conta)
  updateCards();
  if(window.renderHomeSummary) renderHomeSummary();
}

function portfolioValue(){
  return Object.entries(holdings).reduce((sum, [symbol, h]) => {
    if(h.qty <= 0) return sum;
    const raw = marketData[symbol]?.price ?? h.avgPrice;
    const price = Number.isFinite(raw) ? raw : 0;
    return sum + price * h.qty;
  }, 0);
}

function renderPortfolio(){
  const body = document.getElementById('portfolio-body');
  const cardsWrap = document.getElementById('portfolio-cards');
  const autoBody = document.getElementById('portfolio-auto-body');
  const autoCardsWrap = document.getElementById('portfolio-auto-cards');
  if(!body) return;

  const allEntries = Object.entries(holdings).filter(([,h]) => h.qty > 0);
  // separa por "produto": ativo com automação ligada é tratado como carteira
  // automatizada (o robô é quem está tocando aquela posição no momento),
  // o resto é a sua carteira manual — igual às plataformas reais, que nunca
  // misturam o extrato do robô com o que você mesmo escolheu
  const manualEntries = allEntries.filter(([symbol]) => !strategyConfig[symbol]?.enabled);
  const autoEntries = allEntries.filter(([symbol]) => strategyConfig[symbol]?.enabled);

  const rowHtml = ([symbol, h]) => {
    const asset = ASSET_CATALOG.find(a => a.symbol === symbol);
    const rawPrice = marketData[symbol]?.price ?? h.avgPrice;
    const price = Number.isFinite(rawPrice) ? rawPrice : 0;
    const avgPrice = Number.isFinite(h.avgPrice) ? h.avgPrice : 0;
    const currentValue = price * h.qty;
    // BUGFIX: antes comparava contra o preço médio de compra (h.avgPrice) —
    // uma referência de tempo diferente da usada no total da conta, o que
    // fazia os números parecerem não bater. Agora compara contra o valor
    // que a posição tinha no INÍCIO DESTA SESSÃO — mesma referência do
    // "Lucro/Perda hoje" do Dashboard, então os dois sempre conferem.
    const startValue = sessionStartValueOf(symbol);
    const diff = currentValue - startValue;
    const pct = startValue > 0 ? (diff / startValue) * 100 : (currentValue > 0 ? 100 : 0);
    const color = diff >= 0 ? 'var(--green)' : 'var(--red)';
    return `
      <tr>
        <td>
          <div class="market-asset-cell">
            <div class="market-asset-icon" style="background:${assetColor(symbol)}">${symbol.slice(0,2)}</div>
            <div>
              <div class="market-asset-symbol">${symbol}</div>
              <div class="market-asset-fullname">${asset?.name || ''}</div>
            </div>
          </div>
        </td>
        <td style="font-family:'IBM Plex Mono',monospace">${h.qty}</td>
        <td style="font-family:'IBM Plex Mono',monospace">R$ ${fmt(avgPrice)}</td>
        <td style="font-family:'IBM Plex Mono',monospace">R$ ${fmt(price)}</td>
        <td style="font-family:'IBM Plex Mono',monospace;color:${color}">${diff >= 0 ? '+' : ''}R$ ${fmt(Math.abs(diff))} (${pct >= 0 ? '+' : ''}${fmt(pct)}%)</td>
        <td style="text-align:right">
          <button class="market-buy-btn" onclick="openTrade('${symbol}')">Negociar</button>
        </td>
      </tr>`;
  };

  const cardHtml = ([symbol, h]) => {
    const asset = ASSET_CATALOG.find(a => a.symbol === symbol);
    const rawPrice = marketData[symbol]?.price ?? h.avgPrice;
    const price = Number.isFinite(rawPrice) ? rawPrice : 0;
    const avgPrice = Number.isFinite(h.avgPrice) ? h.avgPrice : 0;
    const diff = (price - avgPrice) * h.qty;
    const pct = avgPrice > 0 ? ((price - avgPrice) / avgPrice) * 100 : 0;
    const color = diff >= 0 ? 'var(--green)' : 'var(--red)';
    return `
      <div class="market-card">
        <div class="market-card-top">
          <div class="market-card-asset">
            <div class="market-asset-icon" style="background:${assetColor(symbol)}">${symbol.slice(0,2)}</div>
            <div class="market-card-asset-info">
              <div class="market-card-symbol">${symbol}</div>
              <div class="market-card-name">${h.qty} un · méd. R$ ${fmt(h.avgPrice)}</div>
            </div>
          </div>
          <div class="market-card-price-block">
            <div class="market-card-price">R$ ${fmt(price)}</div>
            <div class="market-card-change" style="color:${color}">${diff >= 0 ? '+' : ''}R$ ${fmt(Math.abs(diff))} (${pct >= 0 ? '+' : ''}${fmt(pct)}%)</div>
          </div>
        </div>
        <div class="market-card-bottom">
          <button class="market-buy-btn" onclick="openTrade('${symbol}')" style="flex:1">Negociar</button>
        </div>
      </div>`;
  };

  const valueOf = entries => entries.reduce((sum, [symbol, h]) => {
    const raw = marketData[symbol]?.price ?? h.avgPrice;
    return sum + (Number.isFinite(raw) ? raw : 0) * h.qty;
  }, 0);

  // ── minha carteira (manual) ──
  if(manualEntries.length === 0){
    const emptyMsg = 'Você ainda não tem posições. Visite o <a href="#" onclick="switchView(\'market\');return false" style="color:var(--green)">Mercado</a> para investir.';
    body.innerHTML = `<tr><td colspan="6" style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">${emptyMsg}</td></tr>`;
    if(cardsWrap) cardsWrap.innerHTML = `<div style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">${emptyMsg}</div>`;
  } else {
    body.innerHTML = manualEntries.map(rowHtml).join('');
    if(cardsWrap) cardsWrap.innerHTML = manualEntries.map(cardHtml).join('');
  }
  const manualValueEl = document.getElementById('port-manual-value');
  if(manualValueEl) manualValueEl.textContent = 'R$ ' + fmt(valueOf(manualEntries));
  const manualCountEl = document.getElementById('port-manual-count');
  if(manualCountEl) manualCountEl.textContent = manualEntries.length + (manualEntries.length === 1 ? ' posição' : ' posições');

  // ── carteira automatizada (robô) ──
  if(autoBody){
    if(autoEntries.length === 0){
      const emptyMsg = 'Nenhum ativo em automação ainda. Ative estratégias em <a href="#" onclick="switchView(\'dashboard\');return false" style="color:var(--green)">Dashboard</a>.';
      autoBody.innerHTML = `<tr><td colspan="6" style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">${emptyMsg}</td></tr>`;
      if(autoCardsWrap) autoCardsWrap.innerHTML = `<div style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">${emptyMsg}</div>`;
    } else {
      autoBody.innerHTML = autoEntries.map(rowHtml).join('');
      if(autoCardsWrap) autoCardsWrap.innerHTML = autoEntries.map(cardHtml).join('');
    }
    const autoValueEl = document.getElementById('port-auto-value');
    if(autoValueEl) autoValueEl.textContent = 'R$ ' + fmt(valueOf(autoEntries));
    const autoCountEl = document.getElementById('port-auto-count');
    if(autoCountEl) autoCountEl.textContent = autoEntries.length + (autoEntries.length === 1 ? ' posição' : ' posições');
  }
}

// só desenha as ordens mais recentes — o histórico completo continua em
// orderHistory; renderizar tudo ficava mais pesado a cada ordem nova
const HISTORY_RENDER_LIMIT = 50;

function renderHistory(){
  const body = document.getElementById('history-body');
  const cardsWrap = document.getElementById('history-cards');
  if(!body) return;
  if(orderHistory.length === 0){
    const emptyMsg = 'Nenhuma ordem registrada ainda.';
    body.innerHTML = `<tr><td colspan="7" style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">${emptyMsg}</td></tr>`;
    if(cardsWrap) cardsWrap.innerHTML = `<div style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem 0">${emptyMsg}</div>`;
    return;
  }
  body.innerHTML = orderHistory.slice(0, HISTORY_RENDER_LIMIT).map(o => {
    const date = new Date(o.time);
    const dateStr = isNaN(date) ? '—' : date.toLocaleString('pt-BR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
    return `
      <tr>
        <td style="font-family:'IBM Plex Mono',monospace">${o.symbol}</td>
        <td><span class="pill ${o.side === 'buy' ? 'buy' : 'sell'}">${o.side === 'buy' ? 'COMPRA' : 'VENDA'}</span></td>
        <td>${o.qty}</td>
        <td style="font-family:'IBM Plex Mono',monospace">R$ ${fmt(o.price)}</td>
        <td style="font-family:'IBM Plex Mono',monospace">R$ ${fmt(o.total)}</td>
        <td style="color:var(--sub)">—</td>
        <td style="color:var(--sub);font-family:'IBM Plex Mono',monospace;font-size:.68rem">${dateStr}</td>
      </tr>`;
  }).join('');

  if(cardsWrap){
    cardsWrap.innerHTML = orderHistory.slice(0, HISTORY_RENDER_LIMIT).map(o => {
      const date = new Date(o.time);
      const dateStr = isNaN(date) ? '—' : date.toLocaleString('pt-BR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
      return `
        <div class="market-card">
          <div class="market-card-top">
            <div class="market-card-asset">
              <div class="market-asset-icon" style="background:${assetColor(o.symbol)}">${o.symbol.slice(0,2)}</div>
              <div class="market-card-asset-info">
                <div class="market-card-symbol">${o.symbol}</div>
                <div class="market-card-name">${dateStr}</div>
              </div>
            </div>
            <div class="market-card-price-block">
              <div class="market-card-price">R$ ${fmt(o.total)}</div>
              <div class="market-card-change" style="color:var(--sub)">${o.qty} un · R$ ${fmt(o.price)}</div>
            </div>
          </div>
          <div class="market-card-bottom">
            <span class="pill ${o.side === 'buy' ? 'buy' : 'sell'}">${o.side === 'buy' ? 'COMPRA' : 'VENDA'}</span>
          </div>
        </div>`;
    }).join('');
  }
}

// ── trade modal ──
function openTrade(symbol){
  if(!window._loggedIn){ openAuth('login'); return; }
  tradeSymbol = symbol;
  tradeSide = 'buy';
  const asset = ASSET_CATALOG.find(a => a.symbol === symbol);
  const d = marketData[symbol];
  document.getElementById('trade-asset-icon').textContent = symbol.slice(0,2);
  document.getElementById('trade-asset-icon').style.background = assetColor(symbol);
  document.getElementById('trade-asset-name').textContent = asset?.name || symbol;
  document.getElementById('trade-asset-sub').textContent = symbol + ' · R$ ' + fmt(d?.price ?? 0);
  document.getElementById('trade-qty').value = 1;
  setTradeSide('buy');
  document.getElementById('trade-overlay').classList.add('open');
  document.addEventListener('keydown', tradeKey);
}

function closeTrade(){
  document.getElementById('trade-overlay').classList.remove('open');
  document.removeEventListener('keydown', tradeKey);
}
function tradeBgClose(e){ if(e.target === document.getElementById('trade-overlay')) closeTrade(); }
function tradeKey(e){ if(e.key === 'Escape') closeTrade(); }

function setTradeSide(side){
  tradeSide = side;
  document.getElementById('trade-tab-buy').classList.toggle('active', side === 'buy');
  document.getElementById('trade-tab-sell').classList.toggle('active', side === 'sell');
  document.getElementById('trade-confirm-btn').textContent = side === 'buy' ? 'Confirmar compra' : 'Confirmar venda';
  document.getElementById('trade-confirm-btn').style.background = side === 'buy' ? 'var(--green)' : 'var(--red)';
  document.getElementById('trade-confirm-btn').style.color = side === 'buy' ? '#060a0e' : '#fff';
  document.getElementById('trade-total-label').textContent = side === 'buy' ? 'Total a pagar' : 'Total a receber';
  updateTradeSummary();
}

function stepTradeQty(delta){
  const input = document.getElementById('trade-qty');
  const v = Math.max(1, (parseInt(input.value) || 1) + delta);
  input.value = v;
  updateTradeSummary();
}

function updateTradeSummary(){
  const qty = Math.max(1, parseInt(document.getElementById('trade-qty').value) || 1);
  const price = marketData[tradeSymbol]?.price ?? 0;
  const total = qty * price;
  document.getElementById('trade-unit-price').textContent = 'R$ ' + fmt(price);
  document.getElementById('trade-summary-qty').textContent = qty;
  document.getElementById('trade-total').textContent = 'R$ ' + fmt(total);

  const errEl = document.getElementById('trade-error');
  errEl.classList.remove('show');
  if(tradeSide === 'buy' && total > realCash){
    errEl.textContent = 'Saldo insuficiente para esta compra.';
    errEl.classList.add('show');
  }
  if(tradeSide === 'sell'){
    const owned = holdings[tradeSymbol]?.qty || 0;
    if(qty > owned){
      errEl.textContent = `Você só possui ${owned} unidade(s) de ${tradeSymbol}.`;
      errEl.classList.add('show');
    }
  }
}

async function confirmTrade(){
  const qty = Math.max(1, parseInt(document.getElementById('trade-qty').value) || 1);
  const price = marketData[tradeSymbol]?.price ?? 0;
  const total = +(qty * price).toFixed(2);
  if(price <= 0){ return; }
  const hBefore = holdings[tradeSymbol];
  const wasHeld = (hBefore?.qty || 0) > 0, avgBefore = hBefore?.avgPrice || 0;

  if(tradeSide === 'buy'){
    const maxLeverageDebt = sessionBaselineEquity();
    if(conservativeMode && total > realCash) return; // modo conservador: nunca deixa negativar
    if(!conservativeMode && total > realCash + maxLeverageDebt) return; // limite de alavancagem (~2x)
    realCash = +(realCash - total).toFixed(2);
    let h = holdings[tradeSymbol];
    if(!h || h.qty <= 0 || !Number.isFinite(h.avgPrice)) h = { qty: 0, avgPrice: price };
    const newQty = h.qty + qty;
    h.avgPrice = +(((h.avgPrice * h.qty) + total) / newQty).toFixed(2);
    h.qty = newQty;
    holdings[tradeSymbol] = h;
    manualQty[tradeSymbol] = (manualQty[tradeSymbol] || 0) + qty;
  } else {
    const h = holdings[tradeSymbol];
    if(!h || qty > h.qty) return;
    realCash = +(realCash + total).toFixed(2);
    h.qty -= qty;
    holdings[tradeSymbol] = h;
    manualQty[tradeSymbol] = Math.max(0, (manualQty[tradeSymbol] || 0) - qty);
    await disableStrategyIfSoldOut(tradeSymbol);
  }

  const order = { symbol: tradeSymbol, side: tradeSide, qty, price, total, source: 'manual', time: new Date().toISOString() };
  orderHistory.unshift(order);
  totalOrders++;
  pushRecentOrder({ asset: tradeSymbol, isBuy: tradeSide === 'buy', qty, price });

  refreshWalletUI();
  renderPortfolio();
  renderHistory();
  pushEquityChart();
  closeTrade();
  if(window.Engage) Engage.onTrade({ symbol: tradeSymbol, side: tradeSide, qty, price, wasHeld, avgBefore });

  await Promise.all([ persistWalletCash(), persistHolding(tradeSymbol), persistOrder(order) ]);
}
