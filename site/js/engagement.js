// ═══════════════════════════════════════════════════════════════════════
// DESEMPENHO E CONSTÂNCIA — metas diárias, pontuação, nível e ranking.
//
//  • Pontos e nível ......... pontuação por hábitos de análise e operação
//  • Constância ............. dias consecutivos de acesso (tolerância de 1 dia a cada 7)
//  • Metas do dia ........... 3 metas por dia, iguais para todos (mesma data = mesmas metas)
//  • Configuração inicial ... checklist guiada para quem acabou de chegar
//  • Conquistas ............. selos por marcos reais (diversificação, constância, volume...)
//  • Ranking ................ rentabilidade, pontos da semana e constância
//
// Com o banco (engagement-v2.sql), data, constância e pontos são validados NO SERVIDOR.
// Funciona sem banco: o estado fica no localStorage. Se as tabelas `player_state` e
// `player_stats` existirem no Supabase (ver engagement.sql), sincroniza entre aparelhos
// e alimenta o ranking. Sem elas o app segue normal (ranking mostra só você).
//
// Ganchos usados pelo resto do app (todos protegidos por `window.Engage &&`):
//   Engage.init() · Engage.reset() · Engage.onView(view) · Engage.onTrade({...}) · Engage.onEvent('chart')
// ═══════════════════════════════════════════════════════════════════════
(function(){
'use strict';

const START_EQUITY   = 10000;  // patrimônio inicial (mesmo valor do resetSaldo)
const FREE_PTS_CAP   = 60;     // teto diário de pontos vindos de operações (metas não entram)
const MIN_ORDERS_RET = 3;      // operações mínimas para entrar no ranking de rentabilidade
const LS_PREFIX      = 'aether_eng_v2_';
const CLOUD_RETRY_MS = 5 * 60 * 1000;

// ── ícones (SVG de traço, herdam a cor do texto) ──
const IC = {
  chart:   '<path d="M4 20V10M10 20V4M16 20v-7M22 20V8"/>',
  trophy:  '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  search:  '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  clock:   '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  repeat:  '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  plus:    '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  down:    '<path d="M7 7l10 10M17 8v9H8"/>',
  layers:  '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  wallet:  '<path d="M20 7H5a2 2 0 0 1 0-4h13v4z"/><path d="M3 5v14a2 2 0 0 0 2 2h15V7"/><circle cx="16.5" cy="14" r="1.2"/>',
  cpu:     '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z"/>',
  check:   '<path d="M5 12.5l4.5 4.5L19 7"/>',
  book:    '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5v-17z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  activity:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  shield:  '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/>',
  award:   '<circle cx="12" cy="9" r="6"/><path d="M8.5 14L7 22l5-3 5 3-1.5-8"/>',
  lock:    '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  arrow:   '<path d="M5 12h14M13 6l6 6-6 6"/>',
  star:    '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z"/>',
};
const ic = (name, size = 16) => `<svg class="eng-ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[name] || ''}</svg>`;

// ── utilidades ──
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Relógio: com o servidor disponível, o "dia" é o de Brasília segundo o SERVIDOR (mudar a data
// do aparelho não adianta nada). Sem servidor, cai para o relógio local, como antes.
let srv = null, srvBase = 0, perfBase = 0, lastCheckin = 0;
const nowMs = () => srv ? srvBase + (performance.now() - perfBase) : Date.now();
const ymd = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const spKey = ms => ymd(new Date(ms - 3 * 3600000));                 // Brasília = UTC−3 o ano todo
const dayKey = () => spKey(nowMs());
const parseDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 3)); }; // 00:00 em Brasília
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
function weekKey(k = dayKey()){
  const [y, m, d] = k.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));        // segunda-feira
  return ymd(dt);
}
const weekEnd = () => new Date(parseDay(weekKey()).getTime() + 7 * 86400000);
function hash(str){ let h = 2166136261; for(const c of String(str)){ h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
const fmtInt = n => Math.round(n).toLocaleString('pt-BR');
const fmtPct = p => (p >= 0 ? '+' : '−') + Math.abs(p).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
function untilText(date){
  const ms = Math.max(0, date - nowMs());
  const d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}min` : `${m}min`;
}
const endOfToday = () => new Date(parseDay(dayKey()).getTime() + 86400000);

// ── nível ──
const needFor = L => 100 + 40 * (L - 1);
const cumFor  = L => 100 * (L - 1) + 20 * (L - 1) * (L - 2);
function levelInfo(xp){
  let L = 1; while(xp >= cumFor(L + 1)) L++;
  const into = xp - cumFor(L), need = needFor(L);
  return { level: L, into, need, pct: clamp(into / need * 100, 0, 100), name: levelName(L) };
}
const levelName = L => L >= 18 ? 'Gestor' : L >= 12 ? 'Estrategista' : L >= 8 ? 'Analista Sênior'
  : L >= 5 ? 'Analista Pleno' : L >= 3 ? 'Analista' : L >= 2 ? 'Analista Jr.' : 'Observador';

// ── metas do dia ──
const GOAL_POOL = {
  easy: [
    { id:'visit_market', icon:'chart',  title:'Consultar o Mercado', desc:'Abra a aba Mercado e revise as cotações do dia.', target:1, pts:15, go:'market', ev:'view:market' },
    { id:'open_ranking', icon:'trophy', title:'Consultar o ranking', desc:'Veja sua posição na semana e a distância para o próximo.', target:1, pts:15, go:'ranking', ev:'view:ranking' },
    { id:'view_chart',   icon:'search', title:'Analisar o gráfico de um ativo', desc:'No Mercado, use o ícone de gráfico ao lado de um ativo.', target:1, pts:15, go:'market', ev:'chart' },
    { id:'stay_5',       icon:'clock',  title:'Acompanhar o mercado por 5 minutos', desc:'Mantenha o app aberto durante a sessão.', target:300, pts:15, go:null, state:true, unit:'time' },
  ],
  action: [
    { id:'trade_2',  icon:'repeat', title:'Executar 2 operações', desc:'Realize 2 compras ou vendas no Mercado.', target:2, pts:30, go:'market', ev:'trade' },
    { id:'buy_new',  icon:'plus',   title:'Abrir posição em um ativo novo', desc:'Compre um ativo que ainda não está na sua carteira.', target:1, pts:30, go:'market', ev:'buynew' },
    { id:'try_sell', icon:'down',   title:'Reduzir uma posição', desc:'Venda ao menos 1 unidade de um ativo da carteira.', target:1, pts:30, go:'portfolio', ev:'sell' },
  ],
  goal: [
    { id:'diversify_3', icon:'layers', title:'Diversificar: 3 ativos em carteira', desc:'Mantenha 3 ativos diferentes ao mesmo tempo.', target:3, pts:35, go:'market', state:true, unit:'assets' },
    { id:'invest_2000', icon:'wallet', title:'Capital alocado de R$ 2.000', desc:'Tenha ao menos R$ 2.000 aplicados em ativos.', target:2000, pts:35, go:'market', state:true, unit:'money' },
    { id:'automate',    icon:'cpu',    title:'Ativar uma estratégia automatizada', desc:'No Dashboard, coloque um ativo sob gestão do robô.', target:1, pts:35, go:'dashboard', state:true, unit:'bool' },
  ],
};
const ALL_GOALS_PTS = 40;
const ACCESS_PTS = streak => 10 + 2 * Math.min(Math.max(streak, 1), 7);

const FIRST_STEPS = [
  { id:'market', icon:'chart',   title:'Conhecer o Mercado',            desc:'Abra a aba Mercado e revise as cotações.', go:'market' },
  { id:'risk',   icon:'compass', title:'Definir o perfil de investidor', desc:'Questionário de 1 minuto; orienta os alertas de risco.', go:'risk' },
  { id:'buy',    icon:'plus',    title:'Executar a primeira compra',     desc:'Escolha um ativo e confirme a compra (valores simulados).', go:'market' },
  { id:'chart',  icon:'search',  title:'Analisar o gráfico de um ativo', desc:'Use o ícone de gráfico ao lado do ativo.', go:'market' },
  { id:'auto',   icon:'cpu',     title:'Ativar uma estratégia',          desc:'No Dashboard, ponha um ativo sob gestão do robô.', go:'dashboard' },
];
const FIRST_STEP_PTS = 20, FIRST_ALL_PTS = 100;

const NOTES = [
  'Diversificar reduz o risco específico de um ativo: ativos diferentes reagem de formas diferentes aos mesmos eventos.',
  'Criptoativos costumam apresentar volatilidade bem superior à de ações de grandes empresas. Maior variação significa maior risco, para os dois lados.',
  'Preço médio é a média dos preços pagos, ponderada pela quantidade de cada compra.',
  'Compare resultados em percentual, não em reais: R$ 100 de lucro sobre R$ 1.000 é 10%; sobre R$ 10.000, 1%.',
  'Decisões por impulso a cada oscilação tendem a piorar o resultado. Um plano definido antes ajuda.',
  'A B3 abre às 10h em dias úteis e fecha às 17h ou 18h, conforme o horário de verão dos EUA. Criptoativos negociam 24 horas.',
  'Uma queda de 50% exige alta de 100% para recuperar o valor inicial. Preservar capital importa.',
  'Aqui o dinheiro é simulado: use o app para testar hipóteses que você não testaria com capital real.',
  'Em investimentos reais, a reserva de emergência vem antes de qualquer ativo de risco.',
  'Liquidez é a facilidade de converter um ativo em caixa sem perda relevante de preço.',
  'Volatilidade mede a amplitude das oscilações de preço. Não é boa nem ruim: depende do seu perfil.',
  'Dividendos são a parcela do lucro que algumas empresas distribuem aos acionistas.',
  'Registre a tese de cada compra. Quando o preço oscilar, você consegue avaliar se a tese mudou.',
  'Desempenho passado não garante desempenho futuro: um ativo que subiu muito pode corrigir.',
  'Compare sua rentabilidade com um índice de referência, como o Ibovespa, para saber se houve ganho real.',
  'Ordens automatizadas ajudam a executar um plano sem emoção, mas dependem de boas premissas.',
  'Um candle resume abertura, máxima, mínima e fechamento de um período.',
  'Retorno esperado alto vem acompanhado de risco alto. Desconfie de promessas sem risco.',
  'Custos e tributos reduzem o retorno no longo prazo. Em conta real, considere sempre o custo total.',
  'Revisar a carteira com frequência regular tende a funcionar melhor do que sessões longas e esporádicas.',
];

// ── conquistas ──
const BADGES = [
  { id:'first',    icon:'compass', name:'Configuração inicial',      how:'Concluir os 5 passos de configuração inicial' },
  { id:'streak7',  icon:'calendar',name:'Constância de 7 dias',      how:'Acessar 7 dias consecutivos' },
  { id:'streak30', icon:'calendar',name:'Constância de 30 dias',     how:'Acessar 30 dias consecutivos' },
  { id:'diver5',   icon:'layers',  name:'Carteira diversificada',    how:'Manter 5 ativos ao mesmo tempo' },
  { id:'auto',     icon:'cpu',     name:'Primeira estratégia',       how:'Ativar uma estratégia automatizada' },
  { id:'orders50', icon:'repeat',  name:'50 operações',              how:'Executar 50 operações' },
  { id:'positive', icon:'activity',name:'Resultado positivo',        how:'Patrimônio acima de R$ 10.000 com 10+ operações' },
  { id:'lv5',      icon:'award',   name:'Analista Pleno',            how:'Chegar ao nível 5' },
  { id:'lv10',     icon:'star',    name:'Nível 10',                  how:'Chegar ao nível 10' },
];

// ── estado ──
let S = null, uid = null;
let cloudDownUntil = 0, saveTimer = null, cloudTimer = null, sigPrev = '', tickTimer = null, lastTick = 0;
let goalsCache = { key: null, list: [] };
let boardKind = 'return';
const boardCache = {};

const newDay = key => ({ key, m:{}, claimed:{}, access:false, bonus:false, secs:0, free:0, note:false });
function defaults(){
  return { v:2, updatedAt:0, xp:0, streak:0, best:0, lastDay:null, tolerance:0, weekKey:weekKey(), weekXp:0,
    day:newDay(dayKey()), badges:[], first:{ done:{}, bonus:false }, stats:{ days:0 } };
}
function migrate(raw){
  const d = defaults(); if(!raw || typeof raw !== 'object') return d;
  const out = { ...d, ...raw };
  out.day = { ...d.day, ...(raw.day || {}) };
  out.first = { ...d.first, ...(raw.first || {}) };
  out.stats = { ...d.stats, ...(raw.stats || {}) };
  out.badges = Array.isArray(raw.badges) ? raw.badges.filter(id => BADGES.some(b => b.id === id)) : [];
  ['xp','streak','best','tolerance','weekXp'].forEach(k => out[k] = Math.max(0, num(out[k])));
  return out;
}
const lsKey = () => LS_PREFIX + uid;
function loadLocal(){ try { return JSON.parse(localStorage.getItem(lsKey()) || 'null'); } catch(e){ return null; } }
function saveLocal(){ try { localStorage.setItem(lsKey(), JSON.stringify(S)); } catch(e){} }
function dirty(){
  if(!S) return;
  S.updatedAt = Date.now();
  clearTimeout(saveTimer); saveTimer = setTimeout(saveLocal, 300);
  clearTimeout(cloudTimer); cloudTimer = setTimeout(syncCloud, 8000);
  render();
}

// ── nuvem ──
const cloudOn = () => !!uid && typeof _supabase !== 'undefined' && Date.now() > cloudDownUntil;
function cloudFail(e){
  cloudDownUntil = Date.now() + CLOUD_RETRY_MS;
  if(!cloudFail.warned){ cloudFail.warned = true; console.warn('[Engage] Supabase indisponível para ranking/sync (rodou engagement.sql?). Seguindo local.', e && (e.message || e)); }
}
function myEquity(){
  // sandbox: o ranking/metas só enxergam o valor REAL congelado na entrada do sandbox
  if(window.SANDBOX_ACTIVE && window.SANDBOX_REAL) return window.SANDBOX_REAL.equity;
  try { return +((typeof realCash === 'number' ? realCash : START_EQUITY) + (typeof portfolioValue === 'function' ? portfolioValue() : 0)).toFixed(2); }
  catch(e){ return START_EQUITY; }
}
const myOrders = () => (window.SANDBOX_ACTIVE && window.SANDBOX_REAL ? window.SANDBOX_REAL.orders : (typeof totalOrders === 'number' ? totalOrders : 0));
const myReturn = () => +((myEquity() - START_EQUITY) / START_EQUITY * 100).toFixed(2);
// Check-in no servidor: devolve a data oficial e a constância calculada lá.
async function serverCheckin(){
  if(!S || !cloudOn()) return false;
  try {
    const t0 = performance.now();
    const { data, error } = await _supabase.rpc('eng_checkin', { p_name: String(window._currentName || 'Investidor').slice(0, 40), p_avatar: window._avatarUrl || null });
    if(error) throw error;
    if(!data || !data.today) throw new Error('resposta inválida');
    srvBase = Number(data.now_ms) + (performance.now() - t0) / 2; perfBase = performance.now();
    srv = data; lastCheckin = Date.now();
    S.streak = data.streak; S.best = Math.max(S.best, data.best); S.lastDay = data.last_day;
    S.tolerance = data.tolerance; S.stats.days = data.days;
    if(data.tolerance_used > 0) setTimeout(() => toast(`${ic('shield', 15)} Dia de tolerância usado: constância de ${S.streak} dias mantida.`, 'strong'), 1500);
    return true;
  } catch(e){ cloudFail(e); srv = null; return false; }
}
async function syncCloud(){
  if(!S || !cloudOn()) return;
  try {
    const sentXp = Math.round(S.xp), sentWeek = Math.round(S.weekXp);
    const a = await _supabase.rpc('eng_sync', { p_name: String(window._currentName || 'Investidor').slice(0, 40), p_avatar: window._avatarUrl || null,
      p_xp: sentXp, p_equity: myEquity(), p_orders: myOrders() });
    if(a.error) throw a.error;
    const d = a.data;
    if(d && Number.isFinite(d.xp)){
      // o servidor é a fonte oficial dos pontos; preserva só o que foi ganho enquanto a chamada estava em voo
      S.xp = d.xp + Math.max(0, Math.round(S.xp) - sentXp);
      if(d.week_key === S.weekKey) S.weekXp = d.week_xp + Math.max(0, Math.round(S.weekXp) - sentWeek);
      else { S.weekKey = d.week_key; S.weekXp = d.week_xp; }
      if(d.daily_cap_hit && !syncCloud.capWarned){ syncCloud.capWarned = true; toast('Limite diário de pontos atingido. Os pontos excedentes não são contabilizados.'); }
      saveLocal(); render();
    }
    const b = await _supabase.from('player_state').upsert({ user_id: uid, state: S, updated_at: new Date().toISOString() }); if(b.error) throw b.error;
  } catch(e){ cloudFail(e); }
}
async function loadCloudState(){
  if(!cloudOn()) return;
  try {
    const { data, error } = await _supabase.from('player_state').select('state').eq('user_id', uid).maybeSingle();
    if(error) throw error;
    if(data && data.state && num(data.state.updatedAt) > num(S.updatedAt)) S = migrate(data.state);
  } catch(e){ cloudFail(e); }
}

// ── avisos discretos ──
function toast(html, kind = ''){
  const box = $('eng-toasts'); if(!box) return;
  while(box.children.length >= 3) box.firstChild.remove();
  const t = document.createElement('div');
  t.className = 'eng-toast ' + kind; t.innerHTML = html;
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3000);
}

// ── pontos, constância, dia ──
function ensureWeek(){ const wk = weekKey(); if(S.weekKey !== wk){ S.weekKey = wk; S.weekXp = 0; } }
function addPts(n, why, opts = {}){
  n = Math.floor(n);
  if(opts.free){ const room = Math.max(0, FREE_PTS_CAP - S.day.free); n = Math.min(n, room); S.day.free += n; }
  if(n <= 0) return 0;
  ensureWeek();
  const before = levelInfo(S.xp).level;
  S.xp += n; S.weekXp += n;
  if(!opts.silent) toast(`<b>+${n} pts</b>${why ? ' · ' + esc(why) : ''}`);
  const after = levelInfo(S.xp);
  if(after.level > before) toast(`${ic('award', 15)} <b>Nível ${after.level}</b> · ${esc(after.name)}`, 'strong');
  return n;
}
function rollDay(){
  const today = dayKey();
  if(S.day.key !== today) S.day = newDay(today);
  ensureWeek();
  if(!srv && S.lastDay !== today){   // sem servidor: constância calculada localmente (manipulável)
    const gap = S.lastDay ? daysBetween(S.lastDay, today) : 1;
    if(gap === 1 || !S.lastDay) S.streak = Math.max(1, S.streak + 1);
    else if(gap > 1){
      const missed = gap - 1;
      if(S.tolerance >= missed){ S.tolerance -= missed; S.streak += 1; setTimeout(() => toast(`${ic('shield', 15)} Dia de tolerância usado: constância de ${S.streak} dias mantida.`, 'strong'), 1500); }
      else S.streak = 1;
    }
    S.best = Math.max(S.best, S.streak);
    S.lastDay = today; S.stats.days++;
  }
  if(!S.day.access){ // crédito automático do acesso diário
    S.day.access = true;
    let p = ACCESS_PTS(S.streak);
    if(S.streak % 7 === 0){ p += 30; if(!srv && S.tolerance < 2) S.tolerance++; }
    addPts(p, `Constância: ${S.streak} ${S.streak === 1 ? 'dia' : 'dias'}`, { silent: true });
    setTimeout(() => toast(`${ic('calendar', 15)} <b>+${p} pts</b> · Constância: ${S.streak} ${S.streak === 1 ? 'dia' : 'dias'}`), 1200);
  }
}

// ── metas ──
function todays(){
  const k = S.day.key;
  if(goalsCache.key === k) return goalsCache.list;
  const pick = cat => { const arr = GOAL_POOL[cat]; return { ...arr[hash(k + '|' + cat) % arr.length], cat }; };
  goalsCache = { key: k, list: [pick('easy'), pick('action'), pick('goal')] };
  return goalsCache.list;
}
const prog = m => Math.min(m.target, S.day.m[m.id] || 0);
const isDone = m => prog(m) >= m.target;
function setProg(m, val){
  const prev = S.day.m[m.id] || 0;
  val = Math.min(m.target, Math.max(prev, val));
  if(val === prev) return false;
  S.day.m[m.id] = val;
  if(val >= m.target && prev < m.target){
    toast(`${ic('check', 15)} <b>Meta concluída</b> · ${esc(m.title)}`);
    if(todays().every(isDone) && !S.day.bonus){
      S.day.bonus = true; addPts(ALL_GOALS_PTS, 'Todas as metas do dia', { silent: true });
      setTimeout(() => toast(`${ic('award', 15)} <b>+${ALL_GOALS_PTS} pts</b> · Metas do dia cumpridas`, 'strong'), 900);
    }
  }
  return true;
}
function fire(ev, n = 1){
  let ch = false;
  todays().forEach(m => { if(m.ev === ev) ch = setProg(m, (S.day.m[m.id] || 0) + n) || ch; });
  return ch;
}
function evalState(){
  if(window.SANDBOX_ACTIVE) return false;   // nunca avalia metas com dados do sandbox
  let ch = false;
  const held = (typeof holdings === 'object' && holdings) ? Object.keys(holdings).filter(s => holdings[s].qty > 0).length : 0;
  const invested = (typeof portfolioValue === 'function') ? portfolioValue() : 0;
  const auto = (typeof activeStrategyAssets === 'function') ? activeStrategyAssets().length > 0 : false;
  todays().forEach(m => {
    if(!m.state) return;
    const v = m.unit === 'assets' ? held : m.unit === 'money' ? invested : m.unit === 'bool' ? (auto ? 1 : 0) : m.unit === 'time' ? S.day.secs : 0;
    ch = setProg(m, v) || ch;
  });
  if(typeof userRiskProfile !== 'undefined' && userRiskProfile) ch = stepDone('risk') || ch;
  if(typeof orderHistory !== 'undefined' && orderHistory.some(o => o.side === 'buy' && o.source === 'manual')) ch = stepDone('buy') || ch;
  if(auto) ch = stepDone('auto') || ch;
  return ch;
}
function claimGoal(id){
  const m = todays().find(x => x.id === id);
  if(!m || !isDone(m) || S.day.claimed[id]) return;
  S.day.claimed[id] = 1; addPts(m.pts, m.title); dirty();
}
function claimAll(){
  todays().forEach(m => { if(isDone(m) && !S.day.claimed[m.id]){ S.day.claimed[m.id] = 1; addPts(m.pts, '', { silent: true }); } });
  toast('<b>Pontos das metas registrados</b>'); dirty();
}
function stepDone(id){
  if(S.first.done[id]) return false;
  S.first.done[id] = 1;
  const st = FIRST_STEPS.find(s => s.id === id);
  addPts(FIRST_STEP_PTS, st ? st.title : id);
  if(FIRST_STEPS.every(s => S.first.done[s.id]) && !S.first.bonus){
    S.first.bonus = true; addPts(FIRST_ALL_PTS, 'Configuração inicial concluída');
  }
  return true;
}
const firstLeft = () => FIRST_STEPS.filter(s => !S.first.done[s.id]);

// ── conquistas ──
function checkBadges(){
  const held = (typeof holdings === 'object' && holdings) ? Object.keys(holdings).filter(s => holdings[s].qty > 0).length : 0;
  const auto = (typeof activeStrategyAssets === 'function') ? activeStrategyAssets().length > 0 : false;
  const L = levelInfo(S.xp).level, st = Math.max(S.streak, S.best), orders = myOrders();
  const cond = {
    first: S.first.bonus, streak7: st >= 7, streak30: st >= 30, diver5: held >= 5, auto,
    orders50: orders >= 50, positive: orders >= 10 && myEquity() > START_EQUITY, lv5: L >= 5, lv10: L >= 10,
  };
  BADGES.forEach(b => {
    if(cond[b.id] && !S.badges.includes(b.id)){
      S.badges.push(b.id); toast(`${ic(b.icon, 15)} <b>Conquista:</b> ${esc(b.name)}`, 'strong');
    }
  });
}

// ── próxima ação ──
function nextAction(){
  const claimable = todays().filter(m => isDone(m) && !S.day.claimed[m.id]);
  if(claimable.length) return { icon:'check', text:`Registrar ${claimable.reduce((a, m) => a + m.pts, 0)} pts de metas concluídas`, sub:'As metas já foram cumpridas; falta apenas registrar.', btn:'Registrar', fn:'Engage.claimAll()' };
  const left = firstLeft();
  if(left.length){ const st = left[0]; return { icon:st.icon, text:st.title, sub:`Configuração inicial · passo ${FIRST_STEPS.length - left.length + 1} de ${FIRST_STEPS.length} · +${FIRST_STEP_PTS} pts`, btn:'Abrir', fn:`Engage.go('${st.go}')` }; }
  const m = todays().find(x => !isDone(x));
  if(m) return { icon:m.icon, text:m.title, sub:m.desc, btn: m.go ? 'Abrir' : '', fn: m.go ? `Engage.go('${m.go}')` : '' };
  return { icon:'trophy', text:`Metas do dia cumpridas · constância de ${S.streak} ${S.streak === 1 ? 'dia' : 'dias'}`, sub:`Novas metas em ${untilText(endOfToday())}.`, btn:'Ver ranking', fn:"Engage.go('ranking')" };
}
function go(where){
  closeModal();
  if(where === 'risk'){ if(typeof openRiskProfile === 'function') openRiskProfile(); return; }
  if(typeof switchView === 'function') switchView(where);
}

// ── avatar ──
function avatarHtml({ name, url, size = 36 }){
  const safe = url && /^https:\/\//.test(url) ? esc(url) : '';
  const bg = safe ? `background-image:url('${safe}');background-size:cover;background-position:center;` : '';
  return `<span class="eng-av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .34)}px;${bg}">${safe ? '' : esc(String(name || '?').slice(0, 2).toUpperCase())}</span>`;
}
const myAvatar = size => avatarHtml({ name: window._currentName, url: window._avatarUrl, size });

// ── painel "Hoje" ──
function fmtProg(m){
  const v = prog(m);
  if(m.unit === 'money') return `R$ ${fmtInt(v)} / ${fmtInt(m.target)}`;
  if(m.unit === 'time') return `${Math.floor(v / 60)}:${pad(v % 60)} / ${Math.floor(m.target / 60)}:00`;
  return `${v} / ${m.target}`;
}
function goalRow(m){
  const done = isDone(m), claimed = !!S.day.claimed[m.id], pct = Math.round(prog(m) / m.target * 100);
  const act = claimed ? `<span class="eng-m-ok">${ic('check', 16)}</span>`
    : done ? `<button class="eng-claim" onclick="Engage.claimGoal('${m.id}')">Registrar +${m.pts}</button>`
    : (m.go ? `<button class="eng-go" onclick="Engage.go('${m.go}')">Abrir ${ic('arrow', 12)}</button>` : `<span class="eng-m-rw">+${m.pts} pts</span>`);
  return `<div class="eng-m ${done ? 'done' : ''} ${claimed ? 'claimed' : ''}">
    <div class="eng-m-ic">${ic(m.icon, 18)}</div>
    <div class="eng-m-body">
      <div class="eng-m-t">${esc(m.title)}</div>
      <div class="eng-m-d">${esc(m.desc)}</div>
      <div class="eng-m-bar"><div class="eng-bar"><i style="width:${pct}%"></i></div><span>${fmtProg(m)}</span></div>
    </div>
    <div class="eng-m-act">${act}</div></div>`;
}
function streakDots(){
  const pos = ((Math.max(1, S.streak) - 1) % 7) + 1;
  let h = '';
  for(let i = 1; i <= 7; i++) h += `<i class="${i <= pos ? 'on' : ''}" title="Dia ${i} de 7"></i>`;
  return h;
}
function renderToday(){
  const el = $('eng-today'); if(!el || !S) return;
  const li = levelInfo(S.xp), ms = todays(), done = ms.filter(isDone).length, na = nextAction();
  const claimable = ms.filter(m => isDone(m) && !S.day.claimed[m.id]).length;
  const ret = myReturn();
  const detail = `
    <div class="eng-grid">
      <div class="card eng-card eng-me">
        <div class="eng-me-top" onclick="Engage.openHub()" title="Ver desempenho e conquistas">
          ${myAvatar(48)}
          <div class="eng-me-info">
            <div class="eng-me-name">${esc((window._currentName || 'Você').split(' ')[0])}</div>
            <div class="eng-me-lv">Nível ${li.level} · ${esc(li.name)}</div>
          </div>
          <span class="eng-link">${ic('arrow', 14)}</span>
        </div>
        <div class="eng-xp"><div class="eng-bar xp"><i style="width:${li.pct}%"></i></div><span>${fmtInt(li.into)} / ${fmtInt(li.need)} pts para o nível ${li.level + 1}</span></div>
        <div class="eng-kpis">
          <div><small>Constância</small><b>${S.streak} ${S.streak === 1 ? 'dia' : 'dias'}</b></div>
          <div><small>Rentabilidade</small><b class="${ret >= 0 ? 'pos' : 'neg'}">${fmtPct(ret)}</b></div>
          <div><small>Pontos na semana</small><b>${fmtInt(S.weekXp)}</b></div>
        </div>
        <div class="eng-streak">
          <div class="eng-dots">${streakDots()}</div>
          <small>Acesso diário soma pontos. Ao completar 7 dias: bônus de pontos e 1 dia de tolerância (${S.tolerance}/2).</small>
        </div>
      </div>

      <div class="card eng-card eng-missions">
        <div class="eng-head"><div class="card-label" style="margin:0">Metas de hoje <span class="eng-count">${done}/${ms.length}</span>${window.Feedback ? Feedback.mini('metas','as metas do dia') : ''}</div>
          <span class="eng-timer">renovam em ${untilText(endOfToday())}</span></div>
        ${ms.map(goalRow).join('')}
        ${claimable > 1 ? `<button class="eng-all" onclick="Engage.claimAll()">Registrar todas</button>` : ''}
        <div class="eng-bonus ${S.day.bonus ? 'on' : ''}">${ic(S.day.bonus ? 'check' : 'award', 15)}<span>${S.day.bonus ? `Metas do dia cumpridas · +${ALL_GOALS_PTS} pts` : `Cumprir as ${ms.length} metas rende +${ALL_GOALS_PTS} pts de bônus`}</span></div>
      </div>

      <div class="card eng-card eng-rankmini" id="eng-rankmini"></div>
    </div>
    <div class="eng-lower">
      ${firstLeft().length ? firstStepsCard() : ''}
      ${noteCard()}
    </div>`;
  const open = detailOpen();
  const ready = claimable > 0;
  el.innerHTML = `
    <div class="card eng-compact">
      <div class="eng-c-act">
        <span class="eng-c-ic">${ic(na.icon, 16)}</span>
        <div class="eng-c-tx"><small>Próxima ação</small><b>${esc(na.text)}</b></div>
        ${na.fn ? `<button class="eng-go" onclick="${na.fn}">${esc(na.btn)}</button>` : ''}
      </div>
      <div class="eng-c-kpis">
        <div><small>Nível ${li.level}</small><i class="eng-c-bar"><u style="width:${li.pct}%"></u></i></div>
        <div><small>Constância</small><b>${S.streak} ${S.streak === 1 ? 'dia' : 'dias'}</b></div>
        <div><small>Metas</small><b>${done}/${ms.length}</b></div>
      </div>
      <button class="eng-toggle ${open ? 'open' : ''}" onclick="Engage.toggleDetail()" aria-expanded="${open}">Metas e desempenho${ready ? '<i class="eng-dot"></i>' : ''}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>
    </div>
    <div class="eng-detail" ${open ? '' : 'hidden'}>${open ? detail : ''}</div>`;
  if(open) renderRankMini();
}
function detailOpen(){ try { return localStorage.getItem('aether_eng_open') === '1'; } catch(e){ return false; } }
function toggleDetail(){ try { localStorage.setItem('aether_eng_open', detailOpen() ? '0' : '1'); } catch(e){} renderToday(); }
function firstStepsCard(){
  const total = FIRST_STEPS.length, n = total - firstLeft().length;
  return `<div class="card eng-card eng-first">
    <div class="eng-head"><div class="card-label" style="margin:0">Configuração inicial <span class="eng-count">${n}/${total}</span>${window.Feedback ? Feedback.mini('desempenho','a configuração inicial') : ''}</div><span class="eng-timer">+${FIRST_STEP_PTS} pts por passo · +${FIRST_ALL_PTS} pts ao concluir</span></div>
    <div class="eng-bar"><i style="width:${n / total * 100}%"></i></div>
    <div class="eng-steps">${FIRST_STEPS.map(s => {
      const d = !!S.first.done[s.id];
      return `<button class="eng-step ${d ? 'done' : ''}" ${d ? 'disabled' : `onclick="Engage.go('${s.go}')"`}><span class="eng-step-ck">${ic(d ? 'check' : s.icon, 15)}</span><span class="eng-step-tx"><b>${esc(s.title)}</b><small>${esc(s.desc)}</small></span></button>`;
    }).join('')}</div></div>`;
}
function noteCard(){
  const tip = NOTES[hash(S.day.key) % NOTES.length];
  return `<div class="card eng-card eng-tip">
    <div class="card-label" style="display:flex;align-items:center;gap:.4rem">${ic('book', 13)} Nota técnica do dia${window.Feedback ? Feedback.mini('desempenho','a nota técnica') : ''}</div>
    <p>${esc(tip)}</p>
    ${S.day.note ? `<small class="eng-tip-ok">${ic('check', 12)} Lida hoje</small>` : `<button class="eng-go" onclick="Engage.readNote()">Marcar como lida · +5 pts</button>`}
  </div>`;
}
function readNote(){ if(S.day.note) return; S.day.note = true; addPts(5, 'Nota técnica', { free: true }); dirty(); }

async function renderRankMini(){
  const el = $('eng-rankmini'); if(!el) return;
  const head = `<div class="eng-head"><div class="card-label" style="margin:0;display:flex;align-items:center;gap:.4rem">${ic('trophy', 13)} Ranking · rentabilidade${window.Feedback ? Feedback.mini('ranking','o ranking') : ''}</div></div>`;
  el.innerHTML = head + '<div class="eng-skel"></div><div class="eng-skel"></div><div class="eng-skel"></div>';
  const b = await getBoard('return');
  const el2 = $('eng-rankmini'); if(!el2) return;
  el2.innerHTML = head + `
    <div class="eng-mini-list">${b.rows.slice(0, 3).map((r, i) => rowHtml(r, i + 1, 'return', true)).join('') || '<div class="eng-empty">Sem participantes ainda.</div>'}</div>
    <div class="eng-mini-me">${b.eligible && b.myRank ? `<span>Sua posição: <b>${b.myRank}º</b></span><small>${esc(b.chase)}</small>` : `<small>Faça ${MIN_ORDERS_RET} operações para entrar no ranking de rentabilidade.</small>`}</div>
    <button class="btn-ghost eng-mini-btn" onclick="Engage.go('ranking')">Ver ranking completo</button>`;
}

// ── ranking ──
function myRow(kind){
  return { id: uid, name: window._currentName || 'Você', avatar: window._avatarUrl || null, level: levelInfo(S.xp).level, streak: S.streak,
    value: kind === 'week' ? Math.round(S.weekXp) : kind === 'return' ? myReturn() : S.streak, me: true };
}
const valueOfKind = (kind, r) => kind === 'week' ? r.week_xp : kind === 'return' ? r.return_pct : r.streak;
async function getBoard(kind, force){
  const c = boardCache[kind];
  if(c && !force && Date.now() - c.at < 45000) return recompose(kind, c.real, c.realGreater, c.cloud);
  let real = [], realGreater = null, cloud = false;
  if(cloudOn()){
    try {
      const wk = weekKey(), yday = spKey(nowMs() - 86400000);
      let q = _supabase.from('player_stats').select('user_id,name,avatar_url,level,streak,week_xp,return_pct,orders,last_day,week_key');
      if(kind === 'week')        q = q.eq('week_key', wk).order('week_xp', { ascending: false });
      else if(kind === 'return') q = q.gte('orders', MIN_ORDERS_RET).order('return_pct', { ascending: false });
      else                       q = q.gte('last_day', yday).order('streak', { ascending: false });
      const { data, error } = await q.limit(30);
      if(error) throw error;
      cloud = true;
      real = (data || []).filter(r => r.user_id !== uid).map(r => ({ id: r.user_id, name: r.name || 'Investidor', avatar: r.avatar_url,
        level: r.level || 1, streak: r.streak || 0, value: num(Number(valueOfKind(kind, r))), me: false }));
      const mine = myRow(kind).value;
      if(real.length >= 29 && mine < real[real.length - 1].value){ // fora do top 30: conta quantos estão à frente
        let cq = _supabase.from('player_stats').select('user_id', { count: 'exact', head: true }).neq('user_id', uid);
        if(kind === 'week')        cq = cq.eq('week_key', wk).gt('week_xp', mine);
        else if(kind === 'return') cq = cq.gte('orders', MIN_ORDERS_RET).gt('return_pct', mine);
        else                       cq = cq.gte('last_day', yday).gt('streak', mine);
        const { count } = await cq; realGreater = count;
      }
    } catch(e){ cloudFail(e); cloud = false; }
  }
  boardCache[kind] = { at: Date.now(), real, realGreater, cloud };
  return recompose(kind, real, realGreater, cloud);
}
function recompose(kind, real, realGreater, cloud){
  const eligible = kind !== 'return' || myOrders() >= MIN_ORDERS_RET;
  const me = myRow(kind);
  const rows = [...real]; if(eligible) rows.push(me);
  rows.sort((a, b) => b.value - a.value || (a.me ? -1 : b.me ? 1 : a.name.localeCompare(b.name)));
  let myRank = null, chase = '';
  const idx = rows.findIndex(r => r.me);
  if(idx >= 0){
    myRank = realGreater != null ? realGreater + 1 : idx + 1;
    if(idx > 0){
      const up = rows[idx - 1], gap = up.value - me.value;
      chase = kind === 'week' ? `Faltam ${fmtInt(gap + 1)} pts para ultrapassar ${up.name}`
        : kind === 'return' ? `Faltam ${(gap + .01).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} p.p. para ultrapassar ${up.name}`
        : `Faltam ${gap + 1} ${gap + 1 > 1 ? 'dias' : 'dia'} para ultrapassar ${up.name}`;
    } else chase = rows.length > 1 ? 'Você lidera este ranking.' : 'Você é o primeiro participante.';
  }
  return { rows: rows.slice(0, 30), myRank, chase, cloud, eligible };
}
const valueText = (kind, v) => kind === 'week' ? `${fmtInt(v)} pts` : kind === 'return' ? fmtPct(v) : `${v} ${v === 1 ? 'dia' : 'dias'}`;
function rowHtml(r, rank, kind, mini){
  return `<div class="eng-row ${r.me ? 'me' : ''} ${mini ? 'mini' : ''}">
    <span class="eng-rank">${rank}</span>
    ${avatarHtml({ name: r.name, url: r.avatar, size: mini ? 28 : 36 })}
    <span class="eng-row-info"><b>${esc(r.name)}${r.me ? ' <em>você</em>' : ''}</b><small>${esc(levelName(r.level))} · nível ${r.level}</small></span>
    <span class="eng-row-val ${kind === 'return' ? (r.value >= 0 ? 'pos' : 'neg') : ''}">${valueText(kind, r.value)}</span></div>`;
}
const BOARD_INFO = {
  return: { t:'Rentabilidade', sub:`Variação do patrimônio sobre os R$ 10.000 iniciais. Participam contas com ${MIN_ORDERS_RET} ou mais operações.` },
  week:   { t:'Pontos da semana', sub:'Pontos acumulados desde segunda-feira. Zera semanalmente, para que todos disputem em igualdade.' },
  streak: { t:'Constância', sub:'Dias consecutivos de acesso. Exibe quem acessou ontem ou hoje.' },
};
async function renderRanking(){
  const el = $('eng-ranking'); if(!el || !S) return;
  const info = BOARD_INFO[boardKind];
  el.innerHTML = `
    <div class="eng-rk-head">
      <div><div class="mono-tag">// ranking</div><h2>Classificação ${window.Feedback ? Feedback.mini('ranking','o ranking') : ''}</h2></div>
      <span class="eng-timer big">${ic('clock', 13)} pontos da semana zeram em ${untilText(weekEnd())}</span>
    </div>
    <div class="eng-tabs">${Object.keys(BOARD_INFO).map(k => `<button class="${k === boardKind ? 'active' : ''}" onclick="Engage.setBoard('${k}')">${BOARD_INFO[k].t}</button>`).join('')}</div>
    <p class="eng-rk-sub">${esc(info.sub)}</p>
    <div id="eng-rk-body"><div class="eng-skel"></div><div class="eng-skel"></div><div class="eng-skel"></div></div>`;
  const b = await getBoard(boardKind, true);
  const body = $('eng-rk-body'); if(!body) return;
  const mine = b.eligible && b.myRank
    ? `<div class="eng-rk-me"><div class="eng-rk-pos">${b.myRank}º</div><div><b>Sua posição</b><span>${esc(b.chase)}</span></div>${myAvatar(40)}</div>`
    : `<div class="eng-rk-me off"><div class="eng-rk-pos">—</div><div><b>Você ainda não está neste ranking</b><span>Execute ${MIN_ORDERS_RET} operações no Mercado para participar.</span></div></div>`;
  body.innerHTML = `${mine}
    <div class="card eng-list">${b.rows.map((r, i) => rowHtml(r, i + 1, boardKind)).join('') || '<div class="eng-empty">Nenhum participante ainda.</div>'}</div>
    <div class="eng-rk-foot">
      ${b.cloud ? '' : '<p>Ranking online indisponível no momento. Exibindo apenas os seus dados.</p>'}
      <p><b>Como pontuar:</b> acesso diário · metas do dia · operações no Mercado (até ${FREE_PTS_CAP} pts/dia) · nota técnica do dia.</p>
    </div>`;
}
function setBoard(k){ boardKind = k; renderRanking(); }

// ── modal de desempenho ──
function showModal(html){
  const o = $('eng-overlay'), m = $('eng-modal'); if(!o || !m) return;
  m.innerHTML = '<button class="eng-x" onclick="Engage.closeModal()" aria-label="Fechar"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' + html;
  o.classList.add('open');
}
function closeModal(){ const o = $('eng-overlay'); if(o) o.classList.remove('open'); }
function bgClose(e){ if(e.target === $('eng-overlay')) closeModal(); }
document.addEventListener('keydown', e => { if(e.key === 'Escape') closeModal(); });

function openHub(){ if(!S) return; showModal('<div id="eng-hub"></div>'); renderHub(); }
function renderHub(){
  const el = $('eng-hub'); if(!el) return;
  const li = levelInfo(S.xp), ret = myReturn();
  el.innerHTML = `
    <div class="eng-hub-top">${myAvatar(56)}<div><h3>${esc(window._currentName || 'Você')}</h3><p>Nível ${li.level} · ${esc(li.name)}</p></div></div>
    <div class="eng-xp"><div class="eng-bar xp"><i style="width:${li.pct}%"></i></div><span>${fmtInt(S.xp)} pts no total · faltam ${fmtInt(li.need - li.into)} para o nível ${li.level + 1}</span></div>
    <div class="eng-stats">
      <div><b>${S.streak}</b><small>constância (dias)</small></div>
      <div><b>${S.best}</b><small>maior sequência</small></div>
      <div><b>${myOrders()}</b><small>operações</small></div>
      <div><b class="${ret >= 0 ? 'pos' : 'neg'}">${fmtPct(ret)}</b><small>rentabilidade</small></div>
    </div>
    <h4>Conquistas · ${S.badges.length}/${BADGES.length}</h4>
    <div class="eng-badges">${BADGES.map(b => {
      const own = S.badges.includes(b.id);
      return `<div class="eng-badge ${own ? 'own' : ''}"><span class="eng-badge-ic">${ic(own ? b.icon : 'lock', 18)}</span><div><b>${esc(b.name)}</b><small>${esc(b.how)}</small></div></div>`;
    }).join('')}</div>`;
}

// ── chip da barra superior ──
function renderChip(){
  const el = $('eng-chip'); if(!el || !S) return;
  const li = levelInfo(S.xp);
  el.style.display = 'flex';
  el.innerHTML = `<span class="eng-chip-fire">${ic('calendar', 14)}<b>${S.streak}</b></span><span class="eng-chip-lv"><b>Nv ${li.level}</b><i><u style="width:${li.pct}%"></u></i></span>`;
  el.title = `Nível ${li.level} · constância de ${S.streak} dias · ${fmtInt(S.xp)} pts`;
}

// ── ciclo ──
const signature = () => [S.xp, S.streak, S.day.key, JSON.stringify(S.day.m), Object.keys(S.day.claimed).length, S.day.note, S.badges.length, Object.keys(S.first.done).length].join('|');
function render(){
  if(!S) return;
  renderChip();
  if(typeof currentView !== 'undefined' && currentView === 'home') renderToday();
}
let rolling = false;
async function rollover(){        // virada do dia: confirma a data no servidor antes de creditar qualquer coisa
  if(rolling || !S) return; rolling = true;
  try { await serverCheckin(); rollDay(); goalsCache.key = null; dirty(); } finally { rolling = false; }
}
function tick(){
  if(window.SANDBOX_ACTIVE){ lastTick = Date.now(); return; }   // sandbox não conta tempo/metas
  if(!S || !window._loggedIn) return;
  const now = Date.now(), dt = Math.min(15, Math.round((now - (lastTick || now)) / 1000)); lastTick = now;
  if(S.day.key !== dayKey()) rollover();
  if(!document.hidden) S.day.secs += dt;
  const ch = evalState(); checkBadges();
  const sig = signature();
  if(ch || sig !== sigPrev){ sigPrev = sig; dirty(); }
}
function onView(view){
  if(!S) return;
  if(window.SANDBOX_ACTIVE){ if(view === 'ranking') renderRanking(); return; }
  if(fire('view:' + view)) dirty();
  if(view === 'market' && stepDone('market')) dirty();
  if(view === 'ranking') renderRanking();
  if(view === 'home') renderToday();
}
function onEvent(ev){
  if(!S || window.SANDBOX_ACTIVE) return;
  let ch = fire(ev);
  if(ev === 'chart') ch = stepDone('chart') || ch;
  if(ch) dirty();
}
function onTrade(t){
  if(!S || window.SANDBOX_ACTIVE) return;
  fire('trade');
  if(!t.wasHeld && t.side === 'buy') fire('buynew');
  if(t.side === 'sell') fire('sell');
  addPts(5, 'Operação', { free: true });
  if(t.side === 'sell' && t.avgBefore && t.price > t.avgBefore) addPts(10, 'Venda com resultado positivo', { free: true });
  evalState(); checkBadges(); dirty();
  clearTimeout(cloudTimer); cloudTimer = setTimeout(syncCloud, 2500);
}
async function init({ uid: u }){
  try {
    uid = u; if(!uid) return;
    S = migrate(loadLocal());
    await loadCloudState();
    S = migrate(S);
    await serverCheckin();
    rollDay(); goalsCache.key = null;
    evalState(); checkBadges();
    S.updatedAt = Date.now(); saveLocal(); sigPrev = signature();
    render();
    const rv = $('view-ranking'); if(rv && rv.style.display !== 'none') renderRanking();
    syncCloud();
    lastTick = Date.now(); clearInterval(tickTimer); tickTimer = setInterval(tick, 5000);
  } catch(e){ console.warn('[Engage] init falhou:', e); }
}
function reset(){
  clearInterval(tickTimer); clearTimeout(saveTimer); clearTimeout(cloudTimer);
  if(S) saveLocal();
  S = null; uid = null; srv = null; goalsCache = { key: null, list: [] };
  Object.keys(boardCache).forEach(k => delete boardCache[k]);
  const chip = $('eng-chip'); if(chip) chip.style.display = 'none';
  closeModal();
}
document.addEventListener('visibilitychange', () => {
  if(!S) return;
  if(document.hidden){ saveLocal(); syncCloud(); }
  else { lastTick = Date.now(); (srv && Date.now() - lastCheckin > 120000 ? serverCheckin() : Promise.resolve()).then(() => { if(S) tick(); }); }
});
window.addEventListener('pagehide', () => { if(S){ saveLocal(); syncCloud(); } });

// balões de ajuda ("?")
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('.help-tip');
  document.querySelectorAll('.help-tip.open').forEach(x => { if(x !== t) x.classList.remove('open'); });
  if(t){ e.preventDefault(); e.stopPropagation(); t.classList.toggle('open'); }
});

window.Engage = {
  init, reset, onView, onEvent, onTrade, go,
  claimGoal, claimAll, readNote, toggleDetail, openHub, closeModal, bgClose, setBoard,
  renderToday, renderRanking, _debug: () => S,
};
})();
