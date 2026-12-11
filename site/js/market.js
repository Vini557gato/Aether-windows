// ═══════════════════════════════════════════
// CATÁLOGO DE ATIVOS — preços reais via Twelve Data (fonte primária),
// com fallback automático para brapi.dev (ações) e CoinGecko (cripto)
// caso a Twelve Data falhe ou o limite gratuito seja atingido.
// ═══════════════════════════════════════════

let marketData = {};      // symbol -> { price, changePct, name, cat }
let marketLoadedOnce = false;
let marketFilter = 'all';

// ═══════════════════════════════════════════
// STATUS DO PREGÃO (B3) — só afeta ações; cripto opera 24/7.
// Aproximação por horário/dia (não considera feriados da bolsa), suficiente
// pra explicar ao usuário por que o preço das ações não está mudando.
// ═══════════════════════════════════════════
function isB3Open(){
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false
  }).formatToParts(new Date());
  const map = {};
  parts.forEach(p => map[p.type] = p.value);
  if(map.weekday === 'Sat' || map.weekday === 'Sun') return false;
  const minutes = parseInt(map.hour, 10) * 60 + parseInt(map.minute, 10);
  return minutes >= 10 * 60 && minutes < 18 * 60; // pregão regular: 10h–18h
}

function updateMarketStatusPill(){
  const closed = !isB3Open();
  document.querySelectorAll('.market-status-pill').forEach(el => el.classList.toggle('show', closed));
}
// checa na carga inicial e depois a cada minuto — cobre o momento exato
// em que o pregão abre/fecha sem precisar recarregar a página
updateMarketStatusPill();
setInterval(updateMarketStatusPill, 60000);


async function fetchTwelveDataQuotes(assets){
  if(!TWELVEDATA_TOKEN || assets.length === 0) return {};
  const symbols = assets.map(a => a.td).join(',');
  const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbols)}&apikey=${TWELVEDATA_TOKEN}`;
  const res = await fetch(url);
  if(!res.ok) throw new Error('twelvedata http ' + res.status);
  const json = await res.json();

  const out = {};
  // resposta única (1 símbolo) vem como objeto plano; múltiplos símbolos vêm
  // como um objeto com uma chave por símbolo solicitado
  const isSingle = assets.length === 1;
  assets.forEach(asset => {
    const r = isSingle ? json : json[asset.td];
    if(!r || r.status === 'error' || r.code){
      console.warn('[TwelveData] sem dados para', asset.symbol, '(' + asset.td + ') —', r?.message || 'resposta vazia, caindo no fallback');
      return;
    }
    const price = parseFloat(r.close);
    const changePct = parseFloat(r.percent_change);
    if(!isNaN(price)) out[asset.symbol] = { price, changePct: isNaN(changePct) ? null : changePct };
  });
  return out;
}

// idem pro brapi: uma chamada só com todos os tickers separados por vírgula,
// em vez de uma chamada por ação (a API já suporta isso nativamente)
async function fetchBrapiQuotes(symbols){
  if(symbols.length === 0) return {};
  const url = `https://brapi.dev/api/quote/${symbols.join(',')}` + (BRAPI_TOKEN ? `?token=${BRAPI_TOKEN}` : '');
  const res = await fetch(url);
  if(!res.ok) throw new Error('brapi http ' + res.status);
  const json = await res.json();
  const out = {};
  (json?.results || []).forEach(r => {
    if(r?.symbol && r.regularMarketPrice != null){
      out[r.symbol] = { price: r.regularMarketPrice, changePct: r.regularMarketChangePercent };
    }
  });
  return out;
}

// busca TODAS as criptos de uma vez só (1 chamada), em vez de uma chamada
// por moeda — o plano gratuito sem chave do CoinGecko permite só 5–15
// chamadas/minuto (compartilhado por IP); 4 chamadas em paralelo a cada
// ciclo de atualização estourava esse limite quase sempre.
async function fetchCryptoQuotes(symbols){
  const ids = { BTC: 'bitcoin', ETH: 'ethereum', BNB: 'binancecoin', SOL: 'solana' };
  const idList = symbols.map(s => ids[s]).filter(Boolean);
  if(idList.length === 0) return {};
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${idList.join(',')}&vs_currencies=brl&include_24hr_change=true`;
  const res = await fetch(url);
  if(!res.ok) throw new Error('coingecko http ' + res.status);
  const json = await res.json();
  const out = {};
  symbols.forEach(symbol => {
    const r = json[ids[symbol]];
    if(r) out[symbol] = { price: r.brl, changePct: r.brl_24h_change };
  });
  return out;
}

async function loadMarketData(forceSpin){
  const note = document.getElementById('market-note');
  const refreshBtn = document.getElementById('market-refresh-btn');
  if(refreshBtn) refreshBtn.classList.add('spinning');
  // cursor de "carregando" só no refresh manual (clique do usuário) — no
  // polling silencioso de fundo a cada 20s isso ficaria piscando o cursor
  // sem motivo aparente pra quem tá usando o site
  if(forceSpin) setBusyCursor(true);
  let anyError = false;

  // 1ª tentativa: Twelve Data para todos os ativos de uma vez (1 chamada, todos os símbolos)
  let tdResults = {};
  try {
    tdResults = await fetchTwelveDataQuotes(ASSET_CATALOG);
  } catch(e) { console.warn('[TwelveData] falha na chamada em lote, usando fallback:', e.message); }

  // fallback: SÓ para o que a Twelve Data não devolveu, e em lote (1 chamada
  // pro brapi com todas as ações faltantes + 1 chamada pro CoinGecko com
  // todas as criptos faltantes) — antes eram N chamadas paralelas (uma por
  // ativo), o que estourava o limite de requisições/minuto de cada provedor
  // gratuito quase toda vez que a Twelve Data também falhava
  const missing = ASSET_CATALOG.filter(a => !tdResults[a.symbol]);
  const missingStockSymbols = missing.filter(a => a.kind !== 'crypto').map(a => a.symbol);
  const missingCryptoSymbols = missing.filter(a => a.kind === 'crypto').map(a => a.symbol);

  let brapiResults = {}, cryptoResults = {};
  try { brapiResults = await fetchBrapiQuotes(missingStockSymbols); }
  catch(e){ console.warn('[brapi] falha na chamada em lote:', e.message); }
  try { cryptoResults = await fetchCryptoQuotes(missingCryptoSymbols); }
  catch(e){ console.warn('[CoinGecko] falha na chamada em lote:', e.message); }

  ASSET_CATALOG.forEach(asset => {
    if(tdResults[asset.symbol]){
      marketData[asset.symbol] = { ...asset, ...tdResults[asset.symbol], error: false };
      return;
    }
    const fb = asset.kind === 'crypto' ? cryptoResults[asset.symbol] : brapiResults[asset.symbol];
    if(fb){
      marketData[asset.symbol] = { ...asset, price: fb.price, changePct: fb.changePct, error: false };
    } else {
      anyError = true;
      marketData[asset.symbol] = { ...asset, price: marketData[asset.symbol]?.price ?? null, changePct: marketData[asset.symbol]?.changePct ?? null, error: true };
    }
  });

  if(refreshBtn) refreshBtn.classList.remove('spinning');
  if(forceSpin) setBusyCursor(false);

  if(note){
    if(anyError){
      note.className = 'market-note show';
      note.innerHTML = 'Algumas cotações não puderam ser atualizadas agora. Tente novamente em alguns instantes.';
    } else {
      note.className = 'market-note';
      note.innerHTML = '';
    }
  }

  renderMarketList();
  renderHomeMovers();
  refreshWalletUI();
  pushEquityChart();
  if(currentView === 'portfolio') renderPortfolio();
}

function setMarketFilter(cat){
  marketFilter = cat;
  document.querySelectorAll('.market-filter').forEach(b => b.classList.toggle('active', b.dataset.cat === cat));
  renderMarketList();
}

function renderMarketList(){
  const body = document.getElementById('market-body');
  const cardsWrap = document.getElementById('market-cards');
  if(!body) return;
  const search = (document.getElementById('market-search-input')?.value || '').toLowerCase().trim();

  let list = ASSET_CATALOG.filter(a => {
    if(marketFilter !== 'all' && a.cat !== marketFilter) return false;
    if(search && !a.symbol.toLowerCase().includes(search) && !a.name.toLowerCase().includes(search)) return false;
    return true;
  });

  if(list.length === 0){
    body.innerHTML = '<tr><td colspan="5" style="color:var(--sub);font-size:.75rem;text-align:center;padding:1.4rem 0">Nenhum ativo encontrado.</td></tr>';
    if(cardsWrap) cardsWrap.innerHTML = '<div style="color:var(--sub);font-size:.75rem;text-align:center;padding:1.4rem 0">Nenhum ativo encontrado.</div>';
    return;
  }

  body.innerHTML = list.map(a => {
    const d = marketData[a.symbol];
    const color = assetColor(a.symbol);
    const price = d && d.price != null ? 'R$ ' + fmt(d.price) : (d?.error ? '—' : '...');
    const chg = d && d.changePct != null ? d.changePct : null;
    const chgStr = chg == null ? '—' : (chg >= 0 ? '▲ +' : '▼ ') + fmt(Math.abs(chg)) + '%';
    const chgColor = chg == null ? 'var(--sub)' : (chg >= 0 ? 'var(--green)' : 'var(--red)');
    return `
      <tr>
        <td>
          <div class="market-asset-cell">
            <div class="market-asset-icon" style="background:${color}">${a.symbol.slice(0,2)}</div>
            <div>
              <div class="market-asset-symbol">${a.symbol}</div>
              <div class="market-asset-fullname">${a.name}</div>
            </div>
          </div>
        </td>
        <td style="font-family:'IBM Plex Mono',monospace">${price}</td>
        <td style="font-family:'IBM Plex Mono',monospace;color:${chgColor}">${chgStr}</td>
        <td><span class="market-cat-pill ${a.cat}">${a.cat === 'acao' ? 'Ação' : 'Cripto'}</span><span class="risk-pill ${a.risk}">${RISK_LABELS[a.risk] || ''}</span></td>
        <td style="text-align:right;white-space:nowrap">
          <button class="market-buy-btn" ${d?.price == null ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''} onclick="openTrade('${a.symbol}')">Investir</button>
          <button class="market-chat-btn" onclick="openChatFor('${a.symbol}')" title="Conversar com ${a.name}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
          </button>
        </td>
      </tr>`;
  }).join('');

  if(cardsWrap){
    cardsWrap.innerHTML = list.map(a => {
      const d = marketData[a.symbol];
      const color = assetColor(a.symbol);
      const price = d && d.price != null ? 'R$ ' + fmt(d.price) : (d?.error ? '—' : '...');
      const chg = d && d.changePct != null ? d.changePct : null;
      const chgStr = chg == null ? '—' : (chg >= 0 ? '▲ +' : '▼ ') + fmt(Math.abs(chg)) + '%';
      const chgColor = chg == null ? 'var(--sub)' : (chg >= 0 ? 'var(--green)' : 'var(--red)');
      return `
        <div class="market-card">
          <div class="market-card-top">
            <div class="market-card-asset">
              <div class="market-asset-icon" style="background:${color}">${a.symbol.slice(0,2)}</div>
              <div class="market-card-asset-info">
                <div class="market-card-symbol">${a.symbol}</div>
                <div class="market-card-name">${a.name}</div>
              </div>
            </div>
            <div class="market-card-price-block">
              <div class="market-card-price">${price}</div>
              <div class="market-card-change" style="color:${chgColor}">${chgStr}</div>
            </div>
          </div>
          <div class="market-card-bottom">
            <span class="market-cat-pill ${a.cat}">${a.cat === 'acao' ? 'Ação' : 'Cripto'}</span><span class="risk-pill ${a.risk}">${RISK_LABELS[a.risk] || ''}</span>
            <button class="market-buy-btn" ${d?.price == null ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''} onclick="openTrade('${a.symbol}')">Investir</button>
            <button class="market-chat-btn" onclick="openChatFor('${a.symbol}')" title="Conversar com ${a.name}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            </button>
          </div>
        </div>`;
    }).join('');
  }
}

function renderHomeMovers(){
  const el = document.getElementById('home-movers');
  if(!el) return;
  const list = ASSET_CATALOG
    .map(a => ({ ...a, d: marketData[a.symbol] }))
    .filter(a => a.d && a.d.price != null)
    .sort((a,b) => (b.d.changePct ?? -999) - (a.d.changePct ?? -999))
    .slice(0,5);

  if(list.length === 0){
    el.innerHTML = '<div class="market-skel"></div><div class="market-skel"></div><div class="market-skel"></div>';
    return;
  }

  el.innerHTML = list.map(a => {
    const chg = a.d.changePct ?? 0;
    const color = chg >= 0 ? 'var(--green)' : 'var(--red)';
    return `
      <div class="mover-row" onclick="switchView('market')">
        <div class="mover-left">
          <div class="market-asset-icon" style="width:26px;height:26px;font-size:.58rem;background:${assetColor(a.symbol)}">${a.symbol.slice(0,2)}</div>
          <div>
            <div class="mover-symbol mover-name">${a.symbol}</div>
            <div class="mover-cat">${a.cat === 'acao' ? 'Ação' : 'Cripto'}</div>
          </div>
        </div>
        <div class="mover-right">
          <div class="mover-price">R$ ${fmt(a.d.price)}</div>
          <div class="mover-change" style="color:${color}">${chg >= 0 ? '▲ +' : '▼ '}${fmt(Math.abs(chg))}%</div>
        </div>
      </div>`;
  }).join('');
}

// ═══════════════════════════════════════════
// ANÚNCIOS DE EMPRESAS (feed + slot patrocinado)
// ═══════════════════════════════════════════

function renderFeedAds(){
  const el = document.getElementById('feed-ads');
  if(!el) return;
  el.innerHTML = SPONSORED_ADS.map(ad => {
    const color = assetColor(ad.name);
    return `
      <div class="feed-ad-card">
        <div class="feed-ad-top">
          <div class="feed-ad-logo" style="background:${color}">${ad.name.slice(0,2).toUpperCase()}</div>
          <div class="feed-ad-name">${ad.name}</div>
        </div>
        <div class="feed-ad-tagline">${ad.tagline}</div>
        <button class="feed-ad-cta" onclick="alert('Este é um anúncio fictício de demonstração — nenhum link externo está configurado.')">${ad.cta}</button>
      </div>`;
  }).join('');
}
