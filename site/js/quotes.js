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
// Pregão regular de ações: abre às 10h (Brasília), seg–sex, exceto feriados da bolsa. O fechamento
// acompanha o horário de verão dos EUA: 17h enquanto ele está valendo (2º domingo de março até o
// 1º domingo de novembro) e 18h fora dele — regra anunciada pela B3 em 2026; confira no site da B3.
// Feriados: fixos + móveis calculados pela Páscoa (Carnaval seg/ter, Sexta-feira
// Santa, Corpus Christi), mais 24/12 e 31/12 (a B3 não opera). O Brasil não tem
// horário de verão desde 2019, então Brasília = UTC−3 o ano todo.
// ═══════════════════════════════════════════
const B3_OPEN_MIN = 10 * 60;
function usDstActive(y, mo, d){              // horário de verão dos EUA vigente nesta data?
  const nthSunday = (year, month, n) => { const first = new Date(Date.UTC(year, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (n - 1); };
  const start = nthSunday(y, 2, 2), end = nthSunday(y, 10, 1);   // março (2º dom) e novembro (1º dom)
  const k = mo * 100 + d;
  return k >= 300 + start && k < 1000 + 100 + end;
}
function b3CloseMin(y, mo, d){ return (usDstActive(y, mo, d) ? 17 : 18) * 60; }
const B3_FIXED_HOLIDAYS = {
  '01-01': 'Confraternização Universal', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho',
  '09-07': 'Independência', '10-12': 'N. Sra. Aparecida', '11-02': 'Finados',
  '11-20': 'Consciência Negra', '12-24': 'Véspera de Natal', '12-25': 'Natal', '12-31': 'Réveillon'
};
const _b3HolCache = {};
function easterSunday(y){            // algoritmo de Gauss/Meeus (calendário gregoriano)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, mo - 1, da);
}
function b3Holidays(y){
  if(_b3HolCache[y]) return _b3HolCache[y];
  const map = {}, p = n => String(n).padStart(2, '0');
  Object.entries(B3_FIXED_HOLIDAYS).forEach(([k, v]) => { map[y + '-' + k] = v; });
  const e = easterSunday(y), DAY = 86400000;
  const add = (off, name) => { const d = new Date(e + off * DAY); map[d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate())] = name; };
  add(-48, 'Carnaval'); add(-47, 'Carnaval'); add(-2, 'Sexta-feira Santa'); add(60, 'Corpus Christi');
  return (_b3HolCache[y] = map);
}
// data/hora "de parede" em Brasília para um instante qualquer
function spParts(date){
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false
  }).formatToParts(date);
  const m = {}; parts.forEach(x => m[x.type] = x.value);
  return { y: +m.year, mo: +m.month, d: +m.day, wd: m.weekday, min: (+m.hour % 24) * 60 + (+m.minute) };
}
function b3DayInfo(y, mo, d){        // { trading, reason } para um dia de calendário
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  if(wd === 0 || wd === 6) return { trading: false, reason: 'fim de semana' };
  const key = y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const hol = b3Holidays(y)[key];
  return hol ? { trading: false, reason: 'feriado: ' + hol } : { trading: true, reason: '' };
}
// { open, reason, nextOpen: Date|null }
function b3Status(now){
  now = now || new Date();
  const sp = spParts(now);
  const today = b3DayInfo(sp.y, sp.mo, sp.d);
  const closeMin = b3CloseMin(sp.y, sp.mo, sp.d);
  if(today.trading && sp.min >= B3_OPEN_MIN && sp.min < closeMin) return { open: true, reason: '', nextOpen: null };
  let reason = today.trading ? (sp.min < B3_OPEN_MIN ? 'antes da abertura (10h)' : 'após o fechamento (' + (closeMin / 60) + 'h)') : today.reason;
  let dayOffset = (today.trading && sp.min < B3_OPEN_MIN) ? 0 : 1;
  for(let i = 0; i < 15; i++, dayOffset++){
    const t = new Date(Date.UTC(sp.y, sp.mo - 1, sp.d + dayOffset));
    const info = b3DayInfo(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
    if(info.trading){
      // 10:00 em Brasília = 13:00 UTC
      return { open: false, reason, nextOpen: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 13, 0)) };
    }
  }
  return { open: false, reason, nextOpen: null };
}
function isB3Open(){ return b3Status().open; }

// "hoje 10:00" / "amanhã 10:00" / "seg 10:00" — no fuso do aparelho do usuário
function fmtReopen(next){
  if(!next) return '';
  const dayKey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const now = new Date(), tom = new Date(now.getTime() + 86400000);
  const hm = next.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if(dayKey(next) === dayKey(now)) return 'hoje ' + hm;
  if(dayKey(next) === dayKey(tom)) return 'amanhã ' + hm;
  const wd = next.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return wd + ' ' + hm;
}

function updateMarketStatusPill(){
  const st = b3Status();
  const reopen = st.open ? '' : fmtReopen(st.nextOpen);
  const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').replace('_', ' ');
  const tip = st.open ? '' :
    'Ações (B3) fechadas — ' + st.reason + '. ' +
    (reopen ? 'Reabre ' + reopen + ' no seu horário' + (tz ? ' (' + tz + ')' : '') + ' — pregão das 10h às ' + (b3CloseMin(spParts(new Date()).y, spParts(new Date()).mo, spParts(new Date()).d) / 60) + 'h de Brasília. ' : '') +
    'Os preços de ações mostram o último fechamento. Criptomoedas operam 24h, todos os dias.';
  document.querySelectorAll('.market-status-pill').forEach(el => {
    el.classList.toggle('show', !st.open);
    if(st.open) return;
    el.title = tip;
    const label = reopen ? 'Ações fechadas · abre ' + reopen : 'Ações fechadas';
    if(el.dataset.label !== label){
      el.dataset.label = label;
      el.innerHTML = '<span class="dot"></span><span class="mk-txt"></span><span class="mk-crypto">Cripto 24h</span>';
      el.querySelector('.mk-txt').textContent = label;
    }
  });
}
// checa na carga inicial e depois a cada minuto — cobre o momento exato
// em que o pregão abre/fecha sem precisar recarregar a página
updateMarketStatusPill();
setInterval(updateMarketStatusPill, 60000);


// ═══════════════════════════════════════════
// CONTROLE DE LIMITE DE REQUISIÇÕES (rate limit)
// Os 3 provedores são planos gratuitos com limite baixo (Twelve Data: 8
// créditos/min e 1 crédito POR símbolo; brapi e CoinGecko também têm teto).
// Por isso: (1) refresh a cada MARKET_POLL_MS, (2) nunca duas cargas ao
// mesmo tempo, (3) provedor que devolveu 429 fica em "geladeira" e NÃO é
// chamado de novo até o cooldown acabar, (4) ações só são buscadas com o
// pregão aberto (fora do horário o preço não muda), (5) cache curto no
// localStorage pra recarregar a página várias vezes não gastar cota.
// ═══════════════════════════════════════════
const MARKET_POLL_MS = 60000;               // intervalo do refresh automático
const MARKET_CACHE_MS = 45000;              // cache local: recarregar a página dentro disso não chama API
const MARKET_CACHE_KEY = 'aether_quotes_v1';
const PROVIDER_COOLDOWN_MS = 5 * 60 * 1000; // pausa padrão após um 429
const PROVIDER_COOLDOWN_MAX_MS = 60 * 60 * 1000; // teto da pausa: 1h
const PROVIDER_BLOCK_KEY = 'aether_provider_block_v1';
const providerBlockedUntil = { twelvedata: 0, brapi: 0, coingecko: 0 };
const providerFailStreak = { twelvedata: 0, brapi: 0, coingecko: 0 }; // 429s seguidos
// a pausa sobrevive ao F5 (senão cada recarga tentaria de novo e geraria outro 429)
try {
  const saved = JSON.parse(localStorage.getItem(PROVIDER_BLOCK_KEY) || 'null');
  if(saved){
    Object.keys(providerBlockedUntil).forEach(k => {
      if(saved.until && saved.until[k] > Date.now()) providerBlockedUntil[k] = saved.until[k];
      if(saved.streak && saved.streak[k]) providerFailStreak[k] = saved.streak[k];
    });
  }
} catch(e){}
function saveProviderBlock(){
  try { localStorage.setItem(PROVIDER_BLOCK_KEY, JSON.stringify({ until: providerBlockedUntil, streak: providerFailStreak })); } catch(e){}
}
const tdUnsupported = new Set();            // símbolos que a Twelve Data recusou por plano/símbolo (não insiste na sessão)
let marketLoadInFlight = null;
let marketLastLoadAt = 0;

function providerAvailable(name){ return Date.now() >= providerBlockedUntil[name]; }
// cada 429 seguido dobra a pausa (5min → 10 → 20 → 40 → 1h); um sucesso zera
function blockProvider(name, retryAfterSec){
  providerFailStreak[name]++;
  const backoff = Math.min(PROVIDER_COOLDOWN_MS * Math.pow(2, providerFailStreak[name] - 1), PROVIDER_COOLDOWN_MAX_MS);
  const ms = retryAfterSec > 0 ? Math.max(retryAfterSec * 1000, backoff) : backoff;
  const wasAvailable = providerAvailable(name);
  providerBlockedUntil[name] = Date.now() + ms;
  saveProviderBlock();
  if(wasAvailable) console.warn(`[${name}] limite de requisições atingido — pausando este provedor por ${Math.round(ms/60000)} min`);
}
function providerOk(name){
  if(providerFailStreak[name] !== 0){ providerFailStreak[name] = 0; providerBlockedUntil[name] = 0; saveProviderBlock(); }
}

function readMarketCache(){
  try {
    const c = JSON.parse(localStorage.getItem(MARKET_CACHE_KEY) || 'null');
    if(c && c.t && Date.now() - c.t < MARKET_CACHE_MS && c.data) return c;
  } catch(e){}
  return null;
}
function writeMarketCache(){
  try {
    const data = {};
    ASSET_CATALOG.forEach(a => { const d = marketData[a.symbol]; if(d && d.price != null) data[a.symbol] = { price: d.price, changePct: d.changePct }; });
    localStorage.setItem(MARKET_CACHE_KEY, JSON.stringify({ t: Date.now(), data }));
  } catch(e){}
}

// ações só precisam de rede com o pregão aberto (ou se ainda não há preço nenhum);
// cripto opera 24/7
function assetNeedsFetch(asset){
  if(asset.kind === 'crypto') return true;
  const have = marketData[asset.symbol]?.price != null;
  return !have || isB3Open();
}

async function fetchTwelveDataQuotes(assets){
  assets = assets.filter(a => !tdUnsupported.has(a.symbol));
  if(!TWELVEDATA_TOKEN || assets.length === 0 || !providerAvailable('twelvedata')) return {};
  const symbols = assets.map(a => a.td).join(',');
  const url = `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbols)}&apikey=${TWELVEDATA_TOKEN}`;
  const res = await fetch(url);
  if(res.status === 429){ blockProvider('twelvedata', parseInt(res.headers.get('Retry-After'))); throw new Error('twelvedata http 429'); }
  if(!res.ok) throw new Error('twelvedata http ' + res.status);
  providerOk('twelvedata');
  const json = await res.json();
  // a Twelve Data também pode devolver o 429 dentro do corpo (HTTP 200)
  if(json && json.code === 429){ blockProvider('twelvedata'); throw new Error('twelvedata 429 (corpo)'); }

  const out = {};
  // resposta única (1 símbolo) vem como objeto plano; múltiplos símbolos vêm
  // como um objeto com uma chave por símbolo solicitado
  const isSingle = assets.length === 1;
  assets.forEach(asset => {
    const r = isSingle ? json : json[asset.td];
    if(!r || r.status === 'error' || r.code){
      if(r && r.code === 429){ blockProvider('twelvedata'); return; }
      // 400/403/404 = símbolo/mercado fora do plano gratuito: não adianta tentar de novo
      if(r && (r.code === 400 || r.code === 403 || r.code === 404)) tdUnsupported.add(asset.symbol);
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
  if(symbols.length === 0 || !providerAvailable('brapi')) return {};
  const url = `https://brapi.dev/api/quote/${symbols.join(',')}` + (BRAPI_TOKEN ? `?token=${BRAPI_TOKEN}` : '');
  const res = await fetch(url);
  if(res.status === 429){ blockProvider('brapi', parseInt(res.headers.get('Retry-After'))); throw new Error('brapi http 429'); }
  if(!res.ok) throw new Error('brapi http ' + res.status);
  providerOk('brapi');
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
// chamadas/minuto (compartilhado por IP).
async function fetchCryptoQuotes(symbols){
  const ids = { BTC: 'bitcoin', ETH: 'ethereum', BNB: 'binancecoin', SOL: 'solana' };
  const idList = symbols.map(s => ids[s]).filter(Boolean);
  if(idList.length === 0 || !providerAvailable('coingecko')) return {};
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${idList.join(',')}&vs_currencies=brl&include_24hr_change=true`;
  const res = await fetch(url);
  if(res.status === 429){ blockProvider('coingecko', parseInt(res.headers.get('Retry-After'))); throw new Error('coingecko http 429'); }
  if(!res.ok) throw new Error('coingecko http ' + res.status);
  providerOk('coingecko');
  const json = await res.json();
  const out = {};
  symbols.forEach(symbol => {
    const r = json[ids[symbol]];
    if(r) out[symbol] = { price: r.brl, changePct: r.brl_24h_change };
  });
  return out;
}

// ponto de entrada: nunca roda duas cargas ao mesmo tempo (o polling de 60s,
// o clique em atualizar e a abertura da aba Mercado dividiam a mesma cota)
function loadMarketData(forceSpin){
  if(window.SANDBOX_ACTIVE) return Promise.resolve();   // sandbox: preços são manipulados, não vêm das APIs
  if(marketLoadInFlight) return marketLoadInFlight;
  // clique manual repetido: no máx. 1 chamada real a cada 10s
  if(forceSpin && Date.now() - marketLastLoadAt < 10000) return Promise.resolve();
  marketLoadInFlight = _loadMarketDataImpl(forceSpin).finally(() => { marketLoadInFlight = null; marketLastLoadAt = Date.now(); });
  return marketLoadInFlight;
}

async function _loadMarketDataImpl(forceSpin){
  const note = document.getElementById('market-note');
  const refreshBtn = document.getElementById('market-refresh-btn');
  if(refreshBtn) refreshBtn.classList.add('spinning');
  // cursor de "carregando" só no refresh manual (clique do usuário) — no
  // polling silencioso de fundo isso ficaria piscando o cursor sem motivo
  if(forceSpin) setBusyCursor(true);
  let anyError = false;

  // cache fresco (ex.: F5 logo depois): usa e não chama nenhuma API
  const cached = !forceSpin ? readMarketCache() : null;
  let targets;
  if(cached){
    targets = [];
    ASSET_CATALOG.forEach(a => {
      const c = cached.data[a.symbol];
      if(c){ marketData[a.symbol] = { ...a, price: c.price, changePct: c.changePct, error: false }; recordPriceTick(a.symbol, c.price); }
      else targets.push(a);
    });
  } else {
    targets = ASSET_CATALOG.filter(assetNeedsFetch);
  }

  // 1ª tentativa: Twelve Data (1 chamada, só os símbolos que precisam)
  let tdResults = {};
  try { tdResults = await fetchTwelveDataQuotes(targets); }
  catch(e) { console.warn('[TwelveData] falha na chamada em lote, usando fallback:', e.message); }

  // fallback: SÓ para o que a Twelve Data não devolveu, e em lote
  const missing = targets.filter(a => !tdResults[a.symbol]);
  const missingStockSymbols = missing.filter(a => a.kind !== 'crypto').map(a => a.symbol);
  const missingCryptoSymbols = missing.filter(a => a.kind === 'crypto').map(a => a.symbol);

  let brapiResults = {}, cryptoResults = {};
  try { brapiResults = await fetchBrapiQuotes(missingStockSymbols); }
  catch(e){ console.warn('[brapi] falha na chamada em lote:', e.message); }
  try { cryptoResults = await fetchCryptoQuotes(missingCryptoSymbols); }
  catch(e){ console.warn('[CoinGecko] falha na chamada em lote:', e.message); }

  targets.forEach(asset => {
    if(tdResults[asset.symbol]){
      marketData[asset.symbol] = { ...asset, ...tdResults[asset.symbol], error: false };
      recordPriceTick(asset.symbol, marketData[asset.symbol].price);
      return;
    }
    const fb = asset.kind === 'crypto' ? cryptoResults[asset.symbol] : brapiResults[asset.symbol];
    if(fb){
      marketData[asset.symbol] = { ...asset, price: fb.price, changePct: fb.changePct, error: false };
      recordPriceTick(asset.symbol, marketData[asset.symbol].price);
    } else {
      // falhou agora, mas mantém o último preço conhecido (só marca erro se não houver nenhum)
      const prev = marketData[asset.symbol];
      if(prev?.price == null) anyError = true;
      marketData[asset.symbol] = { ...asset, price: prev?.price ?? null, changePct: prev?.changePct ?? null, error: prev?.price == null };
    }
  });
  if(!cached) writeMarketCache();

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
  refreshOpenAssetChart();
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
    const price = d && d.price != null ? 'R$ ' + fmt(d.price) : (d?.error ? 'Indisponível' : 'Carregando…');
    const chg = d && d.changePct != null ? d.changePct : null;
    const chgStr = chg == null ? (d?.error ? 'sem dado' : '…') : (chg >= 0 ? '▲ +' : '▼ ') + fmt(Math.abs(chg)) + '%';
    const chgColor = chg == null ? 'var(--sub)' : (chg >= 0 ? 'var(--up)' : 'var(--red)');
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
        <td style="font-family:'Geist Mono',monospace">${price}</td>
        <td style="font-family:'Geist Mono',monospace;color:${chgColor}">${chgStr}</td>
        <td><span class="market-cat-pill ${a.cat}">${a.cat === 'acao' ? 'Ação' : 'Cripto'}</span><span class="risk-pill ${a.risk}">${RISK_LABELS[a.risk] || ''}</span></td>
        <td style="text-align:right;white-space:nowrap">
          <button class="market-buy-btn" ${d?.price == null ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''} onclick="openTrade('${a.symbol}')">Investir</button>
          <button class="market-chart-btn" onclick="openAssetChart('${a.symbol}')" title="Gráfico ao vivo">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="20" x2="4" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="20" y1="20" x2="20" y2="14"/></svg>
          </button>
        </td>
      </tr>`;
  }).join('');

  if(cardsWrap){
    cardsWrap.innerHTML = list.map(a => {
      const d = marketData[a.symbol];
      const color = assetColor(a.symbol);
      const price = d && d.price != null ? 'R$ ' + fmt(d.price) : (d?.error ? 'Indisponível' : 'Carregando…');
      const chg = d && d.changePct != null ? d.changePct : null;
      const chgStr = chg == null ? (d?.error ? 'sem dado' : '…') : (chg >= 0 ? '▲ +' : '▼ ') + fmt(Math.abs(chg)) + '%';
      const chgColor = chg == null ? 'var(--sub)' : (chg >= 0 ? 'var(--up)' : 'var(--red)');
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
            <button class="market-chart-btn" onclick="openAssetChart('${a.symbol}')" title="Gráfico ao vivo">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="20" x2="4" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="20" y1="20" x2="20" y2="14"/></svg>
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
    const color = chg >= 0 ? 'var(--up)' : 'var(--red)';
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

