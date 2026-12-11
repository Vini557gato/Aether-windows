// ═══════════════════════════════════════════
// DASHBOARD — tudo que é específico da view #view-dashboard: o gráfico de
// patrimônio, os 3 cards no topo (Saldo/Lucro/Ordens), a configuração de
// estratégias automáticas, e a tabela "Últimas ordens".
//
// Reescrito do zero, consolidando o que antes estava espalhado em
// charts.js + strategy.js + pedaços dentro de wallet.js. O motor de
// carteira em si (realCash, holdings, addOrder, confirmTrade — a fonte de
// verdade dos dados) continua em wallet.js; aqui só vive o que DESENHA o
// Dashboard a partir desses dados.
// ═══════════════════════════════════════════


// ───────────────────────────────────────────
// 1. GRÁFICO DE PATRIMÔNIO (Performance do portfólio)
// ───────────────────────────────────────────
// Compartilhado entre Home (#homeChart) e Dashboard (#perfChart); os dois
// mostram exatamente os mesmos dados reais, sem nada inventado.
let equityCharts = {};        // canvasId -> instância Chart.js
const EQUITY_POINTS = 120;    // tamanho da janela do gráfico (~6 min quando o valor está parado: 1 ponto a cada 3s)
const MOVE_MIN_PCT  = 0.0002; // variação mínima p/ virar marcador: 0,02% do saldo inicial (ex.: R$ 2 em R$ 10.000)
const MOVE_VS_AVG   = 1.5;    // ...e pelo menos 1,5x a variação média recente (só os movimentos que se destacam)
let equityData = [];          // série deslizante (só para o desenho do gráfico)
let equityTimes = [];         // timestamp (ms) de cada ponto de equityData
let equityMarks = [];         // marcador de "momento de maior variação" por ponto: null ou { delta, pct, t }
let recentDeltas = [];        // |variações| recentes, base do limiar adaptativo dos marcadores
let lastPushTs = 0;
let sessionStartEquity = null; // snapshot FIXO do patrimônio no início da sessão — não desliza como equityData
let sessionStartHoldings = {}; // snapshot FIXO { symbol: valor da posição no início da sessão }, mesma referência temporal

// fonte única de verdade pro "saldo inicial" usado em todo cálculo de
// lucro/perda (cards, badges, painel de desempenho, e agora também cada
// linha do Portfólio) — tudo compara contra o MESMO ponto no tempo: o
// início desta sessão. Antes o Portfólio comparava cada posição contra seu
// preço médio de compra (uma referência diferente do "início da sessão"
// usado no total), fazendo os números parecerem não bater entre si.
function sessionBaselineEquity(){
  return sessionStartEquity ?? 10000;
}
function sessionStartValueOf(symbol){
  return sessionStartHoldings[symbol] ?? 0;
}

// zera a série (patrimônio parado em startValue) — usado ao iniciar a sessão,
// ao recarregar a carteira e ao resetar o saldo
function resetEquitySeries(startValue){
  const now = Date.now();
  equityData  = Array.from({length:EQUITY_POINTS},()=>startValue);
  equityTimes = Array.from({length:EQUITY_POINTS},(_,i)=> now - (EQUITY_POINTS-1-i)*3000);
  equityMarks = new Array(EQUITY_POINTS).fill(null);
  recentDeltas = [];
  lastPushTs = now;
}
function fmtClock(ms, withSec){
  const d = new Date(ms), p = n => String(n).padStart(2,'0');
  return p(d.getHours()) + ':' + p(d.getMinutes()) + (withSec ? ':' + p(d.getSeconds()) : '');
}
function fmtDay(ms){
  const d = new Date(ms), p = n => String(n).padStart(2,'0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1);
}
function fmtStamp(ms, withSec){ return fmtDay(ms) + ' ' + fmtClock(ms, withSec); }

// ───────────────────────────────────────────
// HISTÓRICO DE PATRIMÔNIO + JANELAS 1D / 1S / 1M
// O gráfico desenha a partir de um histórico salvo no aparelho (por usuário),
// não só da sessão atual. Resolução: ~10s quando o valor muda, 1 ponto/min
// quando está parado; pontos antigos são compactados (5 min após 2h, 30 min
// após 2 dias, 2h após 10 dias) e tudo com mais de 31 dias é descartado.
// ───────────────────────────────────────────
const EQ_RANGES = { '1D': 86400000, '1S': 7 * 86400000, '1M': 30 * 86400000 };
const EQ_KEEP_MS = 31 * 86400000;
let eqHist = [];            // [[timestamp, valor], ...] em ordem crescente
let eqKey = null;           // chave do localStorage do usuário atual
let eqLastSave = 0;
let eqDirty = false;
let equityRange = '1D';
try { const r = localStorage.getItem('aether_eq_range'); if(EQ_RANGES[r]) equityRange = r; } catch(e){}

function eqStorageKey(){ return 'aether_eqh_v1_' + (window.SANDBOX_ACTIVE ? 'sandbox' : (window._uid || 'guest')); }

function compactEqHist(h, now){
  const out = [];
  let lastBucket = null;
  for(let i = 0; i < h.length; i++){
    const [t, v] = h[i];
    const age = now - t;
    if(age > EQ_KEEP_MS) continue;
    const size = age > 10 * 86400000 ? 7200000 : age > 2 * 86400000 ? 1800000 : age > 7200000 ? 300000 : 0;
    if(size === 0){ out.push([t, v]); lastBucket = null; continue; }
    const b = size + ':' + Math.floor(t / size);
    if(b === lastBucket) out[out.length - 1] = [t, v];   // fica o último valor do bloco
    else { out.push([t, v]); lastBucket = b; }
  }
  return out;
}

function saveEquityHistory(force){
  if(window.SANDBOX_ACTIVE) return;   // o histórico do sandbox nunca vai pro localStorage
  if(!eqKey || (!eqDirty && !force)) return;
  try {
    if(eqHist.length > 6000) eqHist = compactEqHist(eqHist, Date.now());
    localStorage.setItem(eqKey, JSON.stringify(eqHist));
    eqDirty = false; eqLastSave = Date.now();
  } catch(e) { /* storage cheio/bloqueado: o gráfico segue funcionando só nesta sessão */ }
}

// troca para o histórico do usuário atual (logout/login) e acrescenta o ponto de agora
function loadEquityHistory(startValue){
  saveEquityHistory();
  eqKey = eqStorageKey();
  eqHist = [];
  try {
    const raw = JSON.parse(localStorage.getItem(eqKey) || '[]');
    if(Array.isArray(raw)) eqHist = raw.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 0)
                                       .sort((a, b) => a[0] - b[0]);
  } catch(e) { eqHist = []; }
  const now = Date.now();
  eqHist = compactEqHist(eqHist, now);
  if(Number.isFinite(startValue)){
    const last = eqHist[eqHist.length - 1];
    if(!last || now - last[0] > 5000){ eqHist.push([now, +startValue.toFixed(2)]); }
    eqDirty = true; saveEquityHistory(true);
  }
}

// zera o histórico (reset da conta): recomeça do valor informado
function resetEquityHistory(startValue){
  eqKey = eqStorageKey();
  eqHist = [[Date.now(), +startValue.toFixed(2)]];
  eqDirty = true; saveEquityHistory(true);
}

let eqLastRec = 0;
function recordEquityPoint(value, now, changed){
  if(!eqKey) eqKey = eqStorageKey();
  const gap = now - eqLastRec;
  if(!(gap >= 60000 || (changed && gap >= 10000))) return;
  eqHist.push([now, value]);
  eqLastRec = now; eqDirty = true;
  if(now - eqLastSave > 20000) saveEquityHistory();
}
window.addEventListener('pagehide', () => saveEquityHistory());
document.addEventListener('visibilitychange', () => { if(document.hidden) saveEquityHistory(); });

// monta o que será desenhado para uma janela: pontos {x,y}, base, marcadores e cobertura
function buildRangeView(range){
  const win = EQ_RANGES[range] || EQ_RANGES['1D'];
  const now = Date.now();
  const start = now - win;
  const live = Number.isFinite(lastEquityValue) && lastEquityValue !== null ? lastEquityValue : (eqHist.length ? eqHist[eqHist.length - 1][1] : 10000);

  let pts = eqHist.filter(p => p[0] >= start);
  const before = eqHist.length && eqHist[0][0] < start ? [...eqHist].reverse().find(p => p[0] < start) : null;
  if(before) pts.unshift([start, before[1]]);                        // valor "carregado" até o começo da janela
  const lastT = pts.length ? pts[pts.length - 1][0] : 0;
  if(!pts.length || now - lastT > 1000) pts.push([now, live]);        // ponta ao vivo
  else pts[pts.length - 1] = [pts[pts.length - 1][0], pts[pts.length - 1][0] >= now - 1000 ? live : pts[pts.length - 1][1]];

  const firstReal = (before ? start : pts[0][0]);
  const covered = !!before || pts[0][0] <= start + win * 0.03;
  let xMin = covered ? start : pts[0][0];
  if(!covered && now - xMin < 300000){            // histórico recém-criado: abre uma janela mínima de 5 min
    xMin = now - 300000;
    pts.unshift([xMin, pts[0][1]]);
  }

  // reduz pra ~360 pontos (último valor de cada bloco de tempo)
  if(pts.length > 360){
    const bucket = (now - xMin) / 360, out = [];
    let lastB = -1;
    pts.forEach(p => {
      const b = Math.floor((p[0] - xMin) / bucket);
      if(b === lastB) out[out.length - 1] = p; else { out.push(p); lastB = b; }
    });
    if(out[out.length - 1][0] !== pts[pts.length - 1][0]) out.push(pts[pts.length - 1]);
    pts = out;
  }

  const data = pts.map(p => ({ x: p[0], y: p[1] }));
  const base = data[0].y;

  // marcadores de maior variação (até 8, os maiores)
  const marks = new Array(data.length).fill(null);
  const cand = [], deltas = [];
  for(let i = 1; i < data.length; i++){
    const delta = +(data[i].y - data[i - 1].y).toFixed(2), abs = Math.abs(delta);
    if(abs < 0.05){ continue; }
    const avg = deltas.length >= 3 ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;
    if(abs >= Math.max(base * MOVE_MIN_PCT, avg * MOVE_VS_AVG)) cand.push({ i, delta, abs });
    deltas.push(abs); if(deltas.length > 20) deltas.shift();
  }
  cand.sort((a, b) => b.abs - a.abs).slice(0, 8).forEach(c => {
    marks[c.i] = { delta: c.delta, pct: base ? c.delta / base * 100 : 0, t: data[c.i].x };
  });

  return { range, data, base, marks, xMin, xMax: now, covered, firstT: eqHist.length ? eqHist[0][0] : now, last: data[data.length - 1].y };
}

function applyRangeUI(){
  document.querySelectorAll('.chart-tab[data-range]').forEach(b => {
    const on = b.dataset.range === equityRange;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function setEquityRange(r){
  if(!EQ_RANGES[r]) return;
  equityRange = r;
  try { localStorage.setItem('aether_eq_range', r); } catch(e){}
  applyRangeUI();
  Object.values(equityCharts).forEach(c => { if(c){ syncChartSeries(c); c.update('none'); } });
  if(window.Engage && Engage.onEvent) Engage.onEvent('chart');
}

function syncChartSeries(c){
  const v = buildRangeView(equityRange);
  c.$range = v.range; c.$base = v.base; c.$marks = v.marks;
  c.$times = v.data.map(p => p.x);
  c.data.datasets[0].data = v.data;
  c.options.scales.x.min = v.xMin;
  c.options.scales.x.max = v.xMax;
  applyRangeUI();
  // linha de resumo abaixo do gráfico: variação do período + cobertura do histórico
  const note = document.querySelector('.chart-range-note[data-for="' + (c.canvas && c.canvas.id) + '"]');
  if(note){
    const d = v.last - v.base, pct = v.base ? d / v.base * 100 : 0;
    const f = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const cls = d >= 0 ? 'up' : 'down';
    let html = 'Variação em ' + v.range + ': <b class="' + cls + '">' + (d >= 0 ? '+' : '−') + 'R$ ' + f(Math.abs(d)) +
               ' (' + (d >= 0 ? '+' : '−') + f(Math.abs(pct)) + '%)</b>';
    if(!v.covered) html += ' <span class="sub">· histórico desde ' + fmtStamp(v.firstT) + ' (o gráfico completa a janela conforme você usa o app)</span>';
    note.innerHTML = html;
  }
}

// ── paleta do gráfico: segue a cor de destaque do tema quando o patrimônio
// está acima do saldo inicial da sessão, e vira vermelho quando está abaixo ──
function equityPalette(chart){
  const ds = chart && chart.data && chart.data.datasets[0].data;
  const lastPt = ds && ds.length ? ds[ds.length - 1] : null;
  const last = lastPt ? lastPt.y : equityData[equityData.length - 1];
  const up = !Number.isFinite(last) || last >= (chart && chart.$base != null ? chart.$base : sessionBaselineEquity());
  let rgb = '0,229,122';
  if(up && typeof getComputedStyle === 'function'){
    const v = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb');
    if(v && v.trim()) rgb = v.trim();
  } else if(!up){
    rgb = '255,77,106';
  }
  return { up, rgb, main: `rgb(${rgb})` };
}

// Brilho (glow) suave atrás da linha
const lineGlow = {
  id: 'lineGlow',
  beforeDatasetDraw(chart){
    const { ctx } = chart; ctx.save();
    ctx.shadowColor = `rgba(${equityPalette(chart).rgb},.55)`;
    ctx.shadowBlur = 14;
  },
  afterDatasetDraw(chart){ chart.ctx.restore(); }
};

// Mira vertical ao passar o mouse/dedo sobre o gráfico
const hoverCrosshair = {
  id: 'hoverCrosshair',
  afterDraw(chart){
    const act = chart.tooltip && chart.tooltip._active;
    if(!act || !act.length) return;
    const { ctx, chartArea } = chart;
    const x = act[0].element.x;
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, chartArea.top); ctx.lineTo(x, chartArea.bottom); ctx.stroke();
    ctx.restore();
  }
};

// Marcadores ▲/▼ nos momentos de maior variação (o maior da janela ganha
// rótulo com horário e valor). Quem não quer ficar olhando o gráfico só
// precisa lembrar "foi naquele horário que mudou".
const moveMarkers = {
  id: 'moveMarkers',
  afterDatasetsDraw(chart){
    const pts = chart.getDatasetMeta(0).data;
    const equityMarks = chart.$marks || [];
    if(!pts || pts.length !== equityMarks.length) return;
    const { ctx, chartArea } = chart;
    let topIdx = -1, topAbs = 0;
    equityMarks.forEach((m, i) => { if(m && Math.abs(m.delta) > topAbs){ topAbs = Math.abs(m.delta); topIdx = i; } });
    ctx.save();
    equityMarks.forEach((m, i) => {
      const p = pts[i];
      if(!m || !p) return;
      const up = m.delta > 0;
      const rgb = up ? '0,229,122' : '255,77,106';
      const dir = up ? -1 : 1;
      const y0 = p.y + dir * 11;
      // pontinho sobre a linha
      ctx.fillStyle = `rgb(${rgb})`; ctx.strokeStyle = '#0b0f14'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // setinha
      ctx.beginPath();
      ctx.moveTo(p.x, y0 + dir * 5);
      ctx.lineTo(p.x - 4.5, y0 - dir * 3);
      ctx.lineTo(p.x + 4.5, y0 - dir * 3);
      ctx.closePath(); ctx.fill();
      // rótulo só no maior movimento da janela
      if(i === topIdx){
        const txt = (chart.$range === '1D' ? fmtClock(m.t) : fmtStamp(m.t)) + '  ' + (up ? '+' : '−') + 'R$ ' + Math.abs(m.delta).toLocaleString('pt-BR', {minimumFractionDigits:2, maximumFractionDigits:2});
        ctx.font = '600 9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = up ? 'bottom' : 'top';
        const w = ctx.measureText(txt).width / 2;
        const x = Math.min(Math.max(p.x, chartArea.left + w + 2), chartArea.right - w - 2);
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillText(txt, x, y0 + dir * 8);
      }
    });
    ctx.restore();
  }
};

// Referência discreta do saldo inicial ("início") + ponteiro do valor atual
// (linha tracejada, marcador com halo e etiqueta com o valor em R$)
const lastValuePointer = {
  id: 'lastValuePointer',
  afterDatasetsDraw(chart){
    const meta = chart.getDatasetMeta(0);
    const pts = meta.data;
    if(!pts || !pts.length) return;
    const last = pts[pts.length - 1];
    const rawPt = chart.data.datasets[0].data[pts.length - 1];
    const raw = rawPt && rawPt.y;
    if(!last || !Number.isFinite(raw)) return;
    const { ctx, chartArea, scales } = chart;
    const { main, rgb } = equityPalette(chart);
    ctx.save();

    // linha de referência do saldo inicial (só se estiver dentro do eixo)
    const base = chart.$base != null ? chart.$base : sessionBaselineEquity();
    const yBase = scales.y.getPixelForValue(base);
    if(yBase > chartArea.top + 6 && yBase < chartArea.bottom - 6){
      ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(chartArea.left, yBase); ctx.lineTo(chartArea.right, yBase); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '500 9px "IBM Plex Mono", monospace';
      ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.textBaseline = 'bottom';
      ctx.fillText('início', chartArea.left + 4, yBase - 3);
    }

    // ponteiro horizontal até o último ponto
    const y = last.y;
    ctx.setLineDash([4, 4]); ctx.strokeStyle = `rgba(${rgb},.5)`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(chartArea.left, y); ctx.lineTo(chartArea.right, y); ctx.stroke();
    ctx.setLineDash([]);

    // marcador com halo
    ctx.fillStyle = `rgba(${rgb},.18)`;
    ctx.beginPath(); ctx.arc(last.x, y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.arc(last.x, y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0b0f14'; ctx.lineWidth = 2; ctx.stroke();

    // etiqueta com o valor
    const text = 'R$ ' + raw.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    const padX = 7, h = 20, w = ctx.measureText(text).width + padX * 2;
    const x = chartArea.right + 6;
    const ty = Math.min(Math.max(y - h / 2, chartArea.top), chartArea.bottom - h);
    ctx.fillStyle = main;
    ctx.beginPath();
    if(ctx.roundRect) ctx.roundRect(x, ty, w, h, 6); else ctx.rect(x, ty, w, h);
    ctx.fill();
    ctx.fillStyle = '#06130c'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + padX, ty + h / 2 + .5);
    ctx.restore();
  }
};

function makeEquityChart(canvasId){
  const canvas = document.getElementById(canvasId);
  if(!canvas) return null;
  const ctx = canvas.getContext('2d');
  const fmtBRL = v => v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const chart = new Chart(ctx,{
    type:'line',
    plugins:[lineGlow, hoverCrosshair, moveMarkers, lastValuePointer],
    data:{ datasets:[{
      data: [],
      borderWidth: 2.5, tension: .3, fill: true,
      borderCapStyle: 'round', borderJoinStyle: 'round',
      pointRadius: 0, pointHoverRadius: 4, pointHoverBorderWidth: 2,
      pointHoverBorderColor: '#0b0f14',
      pointHoverBackgroundColor: c => equityPalette(c.chart).main,
      // a linha "acende" em direção ao presente (cauda mais apagada)
      borderColor: c => {
        const { chart } = c, a = chart.chartArea, { rgb } = equityPalette(chart);
        if(!a) return `rgb(${rgb})`;
        const g = chart.ctx.createLinearGradient(a.left, 0, a.right, 0);
        g.addColorStop(0, `rgba(${rgb},.25)`); g.addColorStop(.6, `rgba(${rgb},.9)`); g.addColorStop(1, `rgb(${rgb})`);
        return g;
      },
      backgroundColor: c => {
        const { chart } = c, a = chart.chartArea, { rgb } = equityPalette(chart);
        if(!a) return 'transparent';
        const g = chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
        g.addColorStop(0, `rgba(${rgb},.26)`); g.addColorStop(.7, `rgba(${rgb},.05)`); g.addColorStop(1, `rgba(${rgb},0)`);
        return g;
      }
    }]},
    options:{
      responsive:true, animation:false,
      layout:{ padding:{ right: 96, top: 10 } },
      interaction:{ mode:'index', intersect:false },
      plugins:{ legend:{display:false}, tooltip:{
        displayColors:false, padding:10, cornerRadius:10, caretSize:0,
        backgroundColor:'rgba(11,15,20,.94)', borderColor:'rgba(255,255,255,.08)', borderWidth:1,
        titleColor:'#6b768a', bodyColor:'#e6edf5', footerColor:'#8a96aa',
        titleFont:{family:'IBM Plex Mono',size:10}, bodyFont:{family:'IBM Plex Mono',size:12,weight:'600'}, footerFont:{family:'IBM Plex Mono',size:10},
        callbacks:{
          title: items => { const t = items[0].parsed.x; return items[0].chart.$range === '1D' ? fmtClock(t, true) : fmtStamp(t, false); },
          label: c => 'R$ ' + fmtBRL(c.parsed.y),
          footer: items => {
            const base = items[0].chart.$base != null ? items[0].chart.$base : sessionBaselineEquity(), d = items[0].parsed.y - base;
            const pct = base ? d / base * 100 : 0;
            const lines = [(d >= 0 ? '▲ +' : '▼ ') + fmtBRL(d) + '  (' + (d >= 0 ? '+' : '') + pct.toFixed(2).replace('.',',') + '%) vs início'];
            const m = equityMarks[items[0].dataIndex];
            if(m) lines.push('● ' + (m.delta > 0 ? 'Subiu' : 'Caiu') + ' R$ ' + fmtBRL(Math.abs(m.delta)) + ' neste momento');
            return lines;
          }
        }
      }},
      scales:{
        x:{ type:'linear', grid:{display:false}, border:{display:false},
            ticks:{color:'#4d576b',font:{family:'IBM Plex Mono',size:9},maxTicksLimit:5,maxRotation:0,
              callback(v){ const sc = this; const span = (sc.max - sc.min); return span < 36 * 3600000 ? fmtClock(v) : fmtDay(v); } } },
        y:{
          grid:{color:'rgba(255,255,255,.04)', drawTicks:false}, border:{display:false},
          ticks:{color:'#4d576b',font:{family:'IBM Plex Mono',size:9},padding:8,maxTicksLimit:5,callback:v=>'R$'+fmtBRL(v)},
          // eixo automático (dá zoom nos dados) com uma amplitude mínima de
          // 0,2% do saldo inicial, pra variações pequenas ficarem visíveis
          // sem que o ruído de centavos vire um "terremoto"
          grace: '10%',
          afterDataLimits(scale){
            const minSpan = sessionBaselineEquity() * 0.002;
            if(scale.max - scale.min < minSpan){
              const mid = (scale.max + scale.min) / 2;
              scale.min = mid - minSpan / 2;
              scale.max = mid + minSpan / 2;
            }
          }
        }
      }
    }
  });
  syncChartSeries(chart);
  chart.update('none');
  return chart;
}

// (Re)cria o gráfico de um canvas específico, garantindo que ele só nasça
// quando o canvas já está visível e com tamanho real na tela. Sempre
// destrói e recria do zero — é a forma mais confiável de garantir que o
// Chart.js meça o tamanho certo (mais confiável do que tentar redimensionar
// um gráfico que já nasceu com 0x0, que era o bug original do "Dashboard
// congelado": o canvas era criado enquanto a aba ainda tinha display:none).
function ensureEquityChart(canvasId){
  const canvas = document.getElementById(canvasId);
  if(!canvas) return;
  // dois requestAnimationFrame = espera o navegador terminar de aplicar o
  // display:grid e recalcular o layout antes de medir o canvas
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if(typeof window._debugLog === 'function'){
      window._debugLog(`ensureEquityChart(${canvasId}) → canvas=${canvas.offsetWidth}x${canvas.offsetHeight}`, '#3ea6ff');
    }
    if(canvas.offsetWidth === 0 || canvas.offsetHeight === 0) return; // ainda escondido — não faz nada
    const existing = equityCharts[canvasId];
    if(existing) existing.destroy();
    const c = makeEquityChart(canvasId);
    if(c) equityCharts[canvasId] = c;
  }));
}

// inicia a série de patrimônio com o saldo real atual e garante os
// gráficos visíveis no momento (home sempre; dashboard só se já estiver lá)
function buildEquityCharts(){
  const startValue = realCash + portfolioValue();
  sessionStartEquity = startValue;
  sessionStartHoldings = {};
  Object.entries(holdings).forEach(([symbol, h]) => {
    if(h.qty <= 0) return;
    sessionStartHoldings[symbol] = (marketData[symbol]?.price ?? h.avgPrice) * h.qty;
  });
  resetEquitySeries(startValue);
  lastEquityValue = startValue;
  flatStreak = 0;
  loadEquityHistory(startValue);
  ensureEquityChart('homeChart');
  ensureEquityChart('perfChart');
}

// corrige a série pro saldo real (depois que a carteira termina de carregar
// do Supabase) sem destruir/recriar os gráficos já existentes
function reseedEquityCharts(){
  const startValue = realCash + portfolioValue();
  sessionStartEquity = startValue;
  sessionStartHoldings = {};
  Object.entries(holdings).forEach(([symbol, h]) => {
    if(h.qty <= 0) return;
    sessionStartHoldings[symbol] = (marketData[symbol]?.price ?? h.avgPrice) * h.qty;
  });
  resetEquitySeries(startValue);
  lastEquityValue = startValue;
  flatStreak = 0;
  loadEquityHistory(startValue);
  Object.values(equityCharts).forEach(c => {
    if(!c) return;
    syncChartSeries(c);
    c.update('none');
  });
}

// suavização puramente visual da LINHA do gráfico: quando várias ordens
// acontecem seguidas no mesmo preço (equity não muda de verdade — ver
// explicação em sessionBaselineEquity), o traço fica "reto" por um tempo e
// dá um salto vertical quando o preço real finalmente atualiza. Em vez
// disso, ao detectar que o valor mudou depois de uma sequência parada,
// reescrevemos os últimos pontos já desenhados como uma rampa gradual até
// o valor novo — só o DESENHO fica suave, o número real (card de
// Lucro/Perda, saldo, etc.) sempre reflete o valor exato e verdadeiro no
// instante em que muda, sem nenhum atraso ou valor inventado.
let lastEquityValue = null;
let flatStreak = 0;

function pushEquityChart(){
  const value = +(realCash + portfolioValue()).toFixed(2);
  const now = Date.now();
  // variação real = ignora ruído de centavos de arredondamento das ordens
  const changed = lastEquityValue !== null && Math.abs(value - lastEquityValue) >= 0.05;

  // sem variação: no máximo 1 ponto a cada 3s (várias ordens/timers chamam
  // esta função; sem isso a janela do gráfico enchia em poucos segundos)
  if(!changed && now - lastPushTs < 3000) return;

  let mark = null;
  if(changed){
    const delta = +(value - lastEquityValue).toFixed(2);
    const abs = Math.abs(delta);
    const base = sessionBaselineEquity();
    const avg = recentDeltas.length >= 3 ? recentDeltas.reduce((a, b) => a + b, 0) / recentDeltas.length : 0;
    if(abs >= Math.max(base * MOVE_MIN_PCT, avg * MOVE_VS_AVG)){
      mark = { delta, pct: base ? delta / base * 100 : 0, t: now };
    }
    recentDeltas.push(abs);
    if(recentDeltas.length > 20) recentDeltas.shift();

    if(flatStreak > 0){
      // limita a rampa a no máximo 4 pontos recentes — sem isso, se muitas
      // ordens passassem no mesmo preço antes do próximo refresh real,
      // flatStreak crescia demais e a suavização se espalhava pelo gráfico
      // inteiro, fazendo a mudança real parecer muito mais lenta do que foi
      const steps = Math.min(flatStreak, 4, equityData.length - 1);
      for(let i = 0; i < steps; i++){
        const idx = equityData.length - steps + i;
        const t = (i + 1) / steps;
        equityData[idx] = +(lastEquityValue + (value - lastEquityValue) * t).toFixed(2);
      }
    }
  }

  equityData.push(value);  equityData.shift();
  equityTimes.push(now);   equityTimes.shift();
  equityMarks.push(mark);  equityMarks.shift();
  flatStreak = changed ? 0 : flatStreak + 1;
  lastEquityValue = value;
  lastPushTs = now;
  recordEquityPoint(value, now, changed);

  Object.values(equityCharts).forEach(c => {
    if(!c) return;
    syncChartSeries(c);
    c.update('none');
  });
}


// ───────────────────────────────────────────
// 2. CARDS DO TOPO (Saldo virtual / Lucro-Perda / Ordens executadas)
// ───────────────────────────────────────────
function updateCards(){
  const totalEquity = realCash + portfolioValue();
  const baseline = sessionBaselineEquity();
  const diff = totalEquity - baseline;

  // "Saldo Virtual" = caixa disponível para novas operações. O badge
  // mostra quanto do patrimônio total está em caixa agora (informativo,
  // não uma comparação de ganho/perda — comparar só caixa contra o
  // patrimônio total inicial dava alarmes falsos tipo "-99%" quando o
  // dinheiro só tinha virado ativo, não sumido).
  const saldoEl = document.getElementById('saldo');
  if(saldoEl){
    saldoEl.textContent = fmtMoney(realCash);
    saldoEl.style.color = realCash < 0 ? 'var(--red)' : '';
  }
  const sb=document.getElementById('saldo-badge');
  if(sb){
    const cashOfTotalPct = totalEquity > 0 ? (realCash / totalEquity * 100) : 0;
    sb.textContent = fmt(cashOfTotalPct) + '% em caixa';
    sb.className = 'card-badge neutral';
  }

  // "Lucro / Perda" = variação do patrimônio total (caixa + ativos a preço
  // atual) desde o início desta sessão — a mesma base usada pelo gráfico.
  const lEl=document.getElementById('lucro');
  if(lEl){
    lEl.textContent=(diff>=0?'+R$ ':'-R$ ')+fmt(Math.abs(diff));
    lEl.className='card-value '+(diff>=0?'green':'red');
  }
  const ordensEl = document.getElementById('ordens');
  if(ordensEl) ordensEl.textContent=totalOrders;

  // alerta de risco: patrimônio total abaixo de 80% do saldo inicial da sessão
  const riskEl = document.getElementById('risk-alert');
  const riskOn = document.getElementById('cfg-notif-risk') && document.getElementById('cfg-notif-risk').checked;
  if(riskEl){
    if(riskOn && totalEquity < baseline * 0.8){
      riskEl.style.display = 'flex';
      document.getElementById('risk-alert-pct').textContent =
        'Saldo em ' + fmt((totalEquity/baseline)*100) + '% do valor inicial';
    } else {
      riskEl.style.display = 'none';
    }
  }
}


// ───────────────────────────────────────────
// 3. TABELA "ÚLTIMAS ORDENS"
// ───────────────────────────────────────────
// BUGFIX: antes só as ordens automáticas (addOrder) atualizavam essa
// tabela — compras/vendas manuais feitas pelo Mercado/Portfólio nunca
// apareciam aqui. Agora addOrder() e confirmTrade() chamam a mesma função.
const ordersBuf = [];

function pushRecentOrder(o){
  // o: { asset, isBuy, qty, price }
  const now = new Date();
  const time = now.getHours()+':'+String(now.getMinutes()).padStart(2,'0')+':'+String(now.getSeconds()).padStart(2,'0');
  ordersBuf.unshift({ ...o, time });
  if(ordersBuf.length > 8) ordersBuf.pop();

  const ordersBody = document.getElementById('orders-body');
  if(!ordersBody) return;
  ordersBody.innerHTML = ordersBuf.map(x => `
    <tr>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:.73rem">${x.asset}</td>
      <td><span class="pill ${x.isBuy?'buy':'sell'}">${x.isBuy?'COMPRA':'VENDA'}</span></td>
      <td>${x.qty}</td>
      <td>R$ ${fmt(x.price)}</td>
      <td style="color:var(--sub);font-family:'IBM Plex Mono',monospace;font-size:.68rem">${x.time}</td>
    </tr>`).join('');
}


// ───────────────────────────────────────────
// 4. CONFIGURAÇÃO DE ESTRATÉGIAS — quais ativos entram na simulação
// automática, e a quantidade de referência de cada um.
// Persistido no Supabase na tabela: strategy_config (user_id, symbol, enabled, qty)
// ───────────────────────────────────────────
let strategyConfig = {};
function defaultStrategyConfig(){
  const cfg = {};
  ASSET_CATALOG.forEach(a => { cfg[a.symbol] = { enabled: false, qty: 10 }; });
  return cfg;
}
strategyConfig = defaultStrategyConfig();

function activeStrategyAssets(){
  return Object.entries(strategyConfig)
    .filter(([,c]) => c.enabled)
    .map(([symbol]) => symbol);
}

// se o usuário zerar a posição de um ativo (venda manual ou automática),
// a automação nele é desligada — ela só deve operar sobre posições reais
async function disableStrategyIfSoldOut(symbol){
  const c = strategyConfig[symbol];
  if(c && c.enabled && (holdings[symbol]?.qty || 0) <= 0){
    c.enabled = false;
    renderStrategyList();
    await persistStrategyConfig();
  }
}

async function loadStrategyConfig(){
  strategyConfig = defaultStrategyConfig();
  if(!window._uid){ renderStrategyList(); return; }
  try {
    const { data: rows } = await _supabase.from('strategy_config').select('symbol, enabled, qty').eq('user_id', window._uid);
    if(rows && rows.length){
      rows.forEach(r => {
        if(strategyConfig[r.symbol]) strategyConfig[r.symbol] = { enabled: r.enabled, qty: r.qty };
      });
    }
  } catch(e) { /* tabela pode não existir ainda — segue com defaults locais */ }
  renderStrategyList();
}

async function persistStrategyConfig(){
  if(!window._uid || window.SANDBOX_ACTIVE) return;   // sandbox: nada é gravado na conta real
  try {
    const rows = Object.entries(strategyConfig).map(([symbol, c]) => ({
      user_id: window._uid, symbol, enabled: c.enabled, qty: c.qty,
    }));
    await _supabase.from('strategy_config').upsert(rows);
  } catch(e) { console.error('Erro ao salvar estratégias:', e); }
}

function openStrategyConfig(){
  renderStrategyConfigModal();
  document.getElementById('strategy-overlay').classList.add('open');
  document.addEventListener('keydown', strategyKey);
}
function closeStrategyConfig(){
  document.getElementById('strategy-overlay').classList.remove('open');
  document.removeEventListener('keydown', strategyKey);
}
function strategyBgClose(e){ if(e.target === document.getElementById('strategy-overlay')) closeStrategyConfig(); }
function strategyKey(e){ if(e.key === 'Escape') closeStrategyConfig(); }

// estado de edição temporário, só aplicado de fato ao clicar em "Salvar"
let strategyConfigDraft = {};

function renderStrategyConfigModal(){
  strategyConfigDraft = JSON.parse(JSON.stringify(strategyConfig));
  const list = document.getElementById('strategy-config-list');
  if(!list) return;
  list.innerHTML = ASSET_CATALOG.map(a => {
    const c = strategyConfigDraft[a.symbol] || { enabled: false, qty: 10 };
    const owned = (holdings[a.symbol]?.qty || 0) > 0;
    const locked = !owned;
    return `
      <div class="strategy-config-row ${c.enabled ? 'active' : ''} ${locked ? 'locked' : ''}" id="strat-row-${a.symbol}">
        <div class="strategy-config-row-top">
          <div class="strategy-config-check ${c.enabled ? 'checked' : ''}" id="strat-check-${a.symbol}" onclick="toggleStrategyAsset('${a.symbol}')">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div class="strategy-config-asset" onclick="toggleStrategyAsset('${a.symbol}')">
            <div class="market-asset-icon" style="background:${assetColor(a.symbol)}">${a.symbol.slice(0,2)}</div>
            <div>
              <div class="strategy-config-symbol">${a.symbol}</div>
              <div class="strategy-config-name">${a.name}</div>
            </div>
          </div>
          ${locked ? `<div class="strategy-config-lock" title="Compre este ativo no Mercado pra liberar a automação">🔒</div>` : ''}
        </div>
        <div class="strategy-config-row-bottom">
          ${locked
            ? `<div class="strategy-config-locked-note">Compre este ativo no Mercado pra liberar a automação</div>`
            : `<div class="strategy-config-qty">
                <label>QTD/ORDEM</label>
                <input type="number" min="1" max="999" value="${c.qty}" ${c.enabled ? '' : 'disabled'}
                       id="strat-qty-${a.symbol}" oninput="updateStrategyQty('${a.symbol}', this.value)"/>
              </div>
              <div class="strategy-config-cap" title="Teto do robô: quantidade que você comprou manualmente">
                ${holdings[a.symbol]?.qty || 0}/${manualQty[a.symbol] || 0} liberadas
              </div>`}
        </div>
        ${(!locked && riskExceedsProfile(a.risk)) ? `<div class="strategy-config-risk-warn">⚠ ${RISK_LABELS[a.risk]} — acima do seu perfil (${RISK_PROFILES[userRiskProfile].label})</div>` : ''}
      </div>`;
  }).join('');
}

function toggleStrategyAsset(symbol){
  const owned = (holdings[symbol]?.qty || 0) > 0;
  const c = strategyConfigDraft[symbol] || { enabled: false, qty: 10 };
  if(!c.enabled && !owned){
    // não deixa ativar automação em ativo que o usuário nunca comprou —
    // a automação só deve "trabalhar" em cima de uma posição real
    const warn = document.getElementById('strategy-config-warn');
    if(warn){
      warn.textContent = 'Compre esse ativo no Mercado antes de ativar a automação nele.';
      warn.style.display = 'block';
      setTimeout(()=>{ warn.style.display = 'none'; warn.textContent = 'Selecione ao menos um ativo para a simulação continuar operando.'; }, 2600);
    }
    return;
  }
  c.enabled = !c.enabled;
  strategyConfigDraft[symbol] = c;
  document.getElementById(`strat-row-${symbol}`)?.classList.toggle('active', c.enabled);
  document.getElementById(`strat-check-${symbol}`)?.classList.toggle('checked', c.enabled);
  const qtyInput = document.getElementById(`strat-qty-${symbol}`);
  if(qtyInput) qtyInput.disabled = !c.enabled;
}

function updateStrategyQty(symbol, value){
  const c = strategyConfigDraft[symbol] || { enabled: true, qty: 10 };
  const qty = Math.max(1, parseInt(value) || 1);
  c.qty = qty;
  strategyConfigDraft[symbol] = c;
}

async function saveStrategyConfig(){
  const hasAny = Object.values(strategyConfigDraft).some(c => c.enabled);
  const warn = document.getElementById('strategy-config-warn');
  if(!hasAny){
    if(warn) warn.style.display = 'block';
    return;
  }
  if(warn) warn.style.display = 'none';
  strategyConfig = JSON.parse(JSON.stringify(strategyConfigDraft));
  renderStrategyList();
  closeStrategyConfig();
  await persistStrategyConfig();
}

function renderStrategyList(){
  const el = document.getElementById('strat-list');
  if(!el) return;
  const active = ASSET_CATALOG.filter(a => strategyConfig[a.symbol]?.enabled);

  if(active.length === 0){
    el.innerHTML = `
      <div style="color:var(--sub);font-size:.75rem;text-align:center;padding:1rem .5rem">
        Nenhum ativo configurado. <a href="#" onclick="openStrategyConfig();return false" style="color:var(--green)">Configurar agora</a>.
      </div>`;
    return;
  }

  el.innerHTML = active.map(a => {
    const c = strategyConfig[a.symbol];
    const owned = holdings[a.symbol]?.qty || 0;
    const cap = manualQty[a.symbol] || 0;
    return `
      <div class="strat-item">
        <div class="strat-top">
          <div class="strat-name">${a.symbol}</div>
          <div class="strat-status live">live</div>
        </div>
        <div class="strat-meta">
          <span>${a.name} · qtd ${c.qty}/ordem · ${owned}/${cap} unid. liberadas</span>
          <span class="strat-ret pos" id="strat-ret-${a.symbol}">+0.00%</span>
        </div>
      </div>`;
  }).join('');
}

function updateStrats(){
  const active = ASSET_CATALOG.filter(a => strategyConfig[a.symbol]?.enabled);
  active.forEach(a => {
    const el = document.getElementById(`strat-ret-${a.symbol}`);
    if(!el) return;
    const real = marketData[a.symbol]?.changePct;
    const v = real != null ? real : 0;
    el.textContent = (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
    el.className = 'strat-ret ' + (v >= 0 ? 'pos' : 'neg');
  });
}
