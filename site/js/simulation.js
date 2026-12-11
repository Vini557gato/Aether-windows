// ── simulation state ──
let orderInterval = null;
let chartInterval = null;
let stratInterval = null;
let marketRefreshInterval = null;
let conservativeMode = false;
let winBias = 0.45; // realista: mercado levemente negativo para iniciantes

function startSim(){
  buildEquityCharts(); updateCards();
  clearInterval(orderInterval); clearInterval(chartInterval); clearInterval(stratInterval); clearInterval(marketRefreshInterval);
  orderInterval = setInterval(()=>{ addOrder(); }, 2500);
  // redesenha o gráfico de patrimônio com o valor real atual (não inventa variação)
  chartInterval = setInterval(pushEquityChart, 3000);
  stratInterval = setInterval(updateStrats, 4000);
  // refresh das cotações reais a cada 20s. Antes era 12s — com as chamadas
  // já em lote (1 pro brapi + 1 pro CoinGecko) isso dá ~3/min pra cada
  // provedor, com folga confortável sob o limite mais baixo divulgado pelo
  // CoinGecko sem chave (5-15/min) — 12s ficava bem em cima desse piso.
  // Isso NÃO deixa as ordens automáticas mais lentas (continuam a cada
  // 2,5s) — elas só usam o último preço já em cache entre um refresh e outro.
  marketRefreshInterval = setInterval(()=>{
    if(marketLoadedOnce) loadMarketData();
  }, 20000);
}

// ── pausa tudo quando a aba fica oculta (economiza CPU/bateria/API) ──
let _simPausedByHidden = false;
document.addEventListener('visibilitychange', () => {
  if(typeof simStarted === 'undefined' || !simStarted) return;
  if(document.hidden){
    if(orderInterval === null) return; // já estava parado (ordens automáticas desligadas)
    clearInterval(orderInterval); orderInterval = null;
    clearInterval(chartInterval); chartInterval = null;
    clearInterval(stratInterval); stratInterval = null;
    clearInterval(marketRefreshInterval); marketRefreshInterval = null;
    _simPausedByHidden = true;
  } else if(_simPausedByHidden){
    _simPausedByHidden = false;
    const speed = parseInt(document.getElementById('cfg-speed')?.value) || 2500;
    orderInterval = setInterval(()=>{ addOrder(); }, speed);
    chartInterval = setInterval(pushEquityChart, speed * 1.2);
    stratInterval = setInterval(updateStrats, speed * 1.6);
    marketRefreshInterval = setInterval(()=>{ if(marketLoadedOnce) loadMarketData(); }, Math.max(15000, speed * 5));
    if(marketLoadedOnce) loadMarketData(); // atualiza as cotações logo ao voltar
  }
});
