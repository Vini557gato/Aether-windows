// ── histórico de preços "ao vivo" (só desta sessão) ──
// Guarda cada cotação recebida do polling (a cada ~20s) e agrupa em velas
// (candles) pra montar um candlestick + média móvel só com o que já foi
// observado nesta sessão — sem buscar histórico de nenhuma API, então não
// soma nenhuma chamada nova (zero risco extra de rate limit). Some ao
// recarregar a página, já que é tudo em memória.

let priceTicks = {};             // symbol -> [{ t: timestamp, price }]
const TICKS_PER_CANDLE = 3;      // agrupa ~3 cotações (~1min, no refresh de 20s) por vela
const SMA_PERIOD = 5;
let assetChartInstance = null;
let assetChartSymbol = null;

function recordPriceTick(symbol, price){
  if(price == null || !Number.isFinite(price)) return;
  if(!priceTicks[symbol]) priceTicks[symbol] = [];
  const arr = priceTicks[symbol];
  arr.push({ t: Date.now(), price });
  if(arr.length > 300) arr.shift(); // limite de memória — não precisa de mais que isso numa sessão
}

function buildCandles(symbol){
  const ticks = priceTicks[symbol] || [];
  const candles = [];
  for(let i = 0; i < ticks.length; i += TICKS_PER_CANDLE){
    const chunk = ticks.slice(i, i + TICKS_PER_CANDLE);
    if(chunk.length === 0) continue;
    const prices = chunk.map(t => t.price);
    candles.push({
      t: chunk[0].t,
      o: prices[0],
      h: Math.max(...prices),
      l: Math.min(...prices),
      c: prices[prices.length - 1],
    });
  }
  return candles;
}

function simpleMovingAverage(candles, period){
  return candles.map((_, i) => {
    if(i < period - 1) return null;
    const slice = candles.slice(i - period + 1, i + 1);
    return slice.reduce((s, c) => s + c.c, 0) / period;
  });
}

function fmtCandleTime(ts){
  return new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function openAssetChart(symbol){
  if(window.Engage) Engage.onEvent('chart');
  assetChartSymbol = symbol;
  const asset = ASSET_CATALOG.find(a => a.symbol === symbol);
  document.getElementById('asset-chart-title').textContent = `${symbol} · ${asset?.name || ''}`;
  document.getElementById('asset-chart-overlay').classList.add('open');
  renderAssetChart();
}

function closeAssetChart(){
  document.getElementById('asset-chart-overlay').classList.remove('open');
  if(assetChartInstance){ assetChartInstance.destroy(); assetChartInstance = null; }
  assetChartSymbol = null;
}

function assetChartBgClose(e){
  if(e.target === document.getElementById('asset-chart-overlay')) closeAssetChart();
}

// chamado a cada refresh de cotações (loadMarketData) — se o modal do
// ativo estiver aberto, atualiza o candlestick com a vela nova em tempo real
function refreshOpenAssetChart(){
  if(assetChartSymbol) renderAssetChart();
}

function renderAssetChart(){
  const symbol = assetChartSymbol;
  const canvas = document.getElementById('asset-chart-canvas');
  const note = document.getElementById('asset-chart-note');
  if(!canvas) return;

  const candles = buildCandles(symbol);

  if(candles.length < 2){
    note.style.display = '';
    note.textContent = 'Ainda coletando preços desta sessão — o gráfico aparece assim que houver velas suficientes (a cada atualização de cotação, ~20s).';
    if(assetChartInstance){ assetChartInstance.destroy(); assetChartInstance = null; }
    return;
  }
  note.style.display = 'none';

  const labels = candles.map(c => fmtCandleTime(c.t));
  const sma = simpleMovingAverage(candles, Math.min(SMA_PERIOD, candles.length));

  const data = {
    labels,
    datasets: [
      {
        label: symbol,
        type: 'candlestick',
        data: candles.map((c, i) => ({ x: labels[i], o: c.o, h: c.h, l: c.l, c: c.c })),
        color: { up: '#3ee0a1', down: '#ff6b81', unchanged: '#7f86a8' },
        borderColor: { up: '#3ee0a1', down: '#ff6b81', unchanged: '#7f86a8' },
      },
      {
        label: `Média móvel (${Math.min(SMA_PERIOD, candles.length)})`,
        type: 'line',
        data: sma,
        borderColor: '#ffd60a',
        borderWidth: 1.5,
        pointRadius: 0,
        tension: .25,
        spanGaps: true,
      },
    ],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      x: { type: 'category', ticks: { color: '#7f86a8', maxRotation: 0, autoSkip: true, font: { size: 9 } }, grid: { color: 'rgba(255,255,255,.04)' } },
      y: { ticks: { color: '#7f86a8', font: { size: 9 } }, grid: { color: 'rgba(255,255,255,.04)' } },
    },
    plugins: {
      legend: { labels: { color: '#8891a3', font: { size: 10 } } },
    },
  };

  if(assetChartInstance){
    assetChartInstance.data = data;
    assetChartInstance.update('none');
  } else {
    assetChartInstance = new Chart(canvas.getContext('2d'), { data, options });
  }
}
