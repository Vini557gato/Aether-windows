// ── theme ──
let currentTheme = 'dark';          // dark | light | system  → só o fundo
let customColorEnabled = false;     // liga/desliga a cor personalizada (funciona junto com qualquer fundo)
let currentCustomColor = '#00e57a';
let fullColorize = false;           // colore fundos/bordas também, não só destaques
let systemThemeQuery = window.matchMedia('(prefers-color-scheme: light)');

// cores predefinidas da paleta custom
const CUSTOM_THEME_PRESETS = ['#00e57a', '#5ee3f2', '#a06cff', '#ff4d9e', '#ff8a3d', '#ffd60a', '#3ee0a1', '#ff6b81'];

// neutros-base de cada fundo (os mesmos valores de css/base.css e do bloco body.theme-light)
const BASE_NEUTRALS = {
  dark:  { bg: '#090a12', surface: '#0e1019', card: '#131522', border: '#1d2033', border2: '#2a2e47' },
  light: { bg: '#f4f5fb', surface: '#eceef8', card: '#ffffff', border: '#dcdff0', border2: '#cdd1e8' },
};
// alvo de luminosidade (L, 0-100) de cada neutro — extraído do HSL real da
// paleta acima, pra manter o MESMO nível de "quase preto"/claridade não
// importa qual matiz o usuário escolha
const NEUTRAL_LIGHTNESS = {
  dark:  { bg: 5.5,  surface: 8.8,  card: 11.6, border: 15.9, border2: 22.0 },
  light: { bg: 96.8, surface: 94.0, card: 98,   border: 89.5, border2: 85.0 },
};
// saturação alvo — baixa de propósito ("estilo Android"/Material You: mesma
// matiz do accent escolhido, mas croma bem reduzido, então o fundo fica
// "quase preto com uma pitada da cor", não a cor lavada em cima do fundo
const NEUTRAL_CHROMA = { dark: 26, light: 18 };

function hexToRgbString(hex){
  hex = (hex || '').replace('#','').trim();
  if(hex.length === 3) hex = hex.split('').map(c => c+c).join('');
  if(!/^[0-9a-fA-F]{6}$/.test(hex)) return '0,229,122';
  const r = parseInt(hex.slice(0,2),16), g = parseInt(hex.slice(2,4),16), b = parseInt(hex.slice(4,6),16);
  return `${r},${g},${b}`;
}

// clareia/escurece um hex em `percent` (-1..1) — usado pra derivar o --green2 (hover) a partir da cor escolhida
function shadeHex(hex, percent){
  hex = (hex || '').replace('#','').trim();
  if(hex.length === 3) hex = hex.split('').map(c => c+c).join('');
  if(!/^[0-9a-fA-F]{6}$/.test(hex)) hex = '00e57a';
  const num = parseInt(hex,16);
  let r = (num >> 16), g = (num >> 8 & 0x00FF), b = (num & 0x0000FF);
  r = Math.min(255, Math.max(0, Math.round(r + (percent < 0 ? r : 255 - r) * percent)));
  g = Math.min(255, Math.max(0, Math.round(g + (percent < 0 ? g : 255 - g) * percent)));
  b = Math.min(255, Math.max(0, Math.round(b + (percent < 0 ? b : 255 - b) * percent)));
  return '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('');
}

// mistura baseHex com accentHex na proporção `amount` (0..1) — ainda usada
// pro hover do botão (--green2), onde queremos a cor cheia mesmo
function tintColor(baseHex, accentHex, amount){
  const b = hexToRgbString(baseHex).split(',').map(Number);
  const a = hexToRgbString(accentHex).split(',').map(Number);
  const mix = b.map((v,i) => Math.round(v + (a[i] - v) * amount));
  return '#' + mix.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2,'0')).join('');
}

function hexToHsl(hex){
  const [r,g,b] = hexToRgbString(hex).split(',').map(n => n/255);
  const max = Math.max(r,g,b), min = Math.min(r,g,b);
  let h, s, l = (max+min)/2;
  if(max === min){ h = s = 0; }
  else {
    const d = max - min;
    s = l > .5 ? d / (2 - max - min) : d / (max + min);
    switch(max){
      case r: h = (g-b)/d + (g < b ? 6 : 0); break;
      case g: h = (b-r)/d + 2; break;
      default: h = (r-g)/d + 4;
    }
    h *= 60;
  }
  return { h, s: s*100, l: l*100 };
}

function hslToHex(h, s, l){
  s /= 100; l /= 100;
  const c = (1 - Math.abs(2*l - 1)) * s;
  const x = c * (1 - Math.abs((h/60) % 2 - 1));
  const m = l - c/2;
  let r=0, g=0, b=0;
  if(h < 60){ r=c; g=x; b=0; }
  else if(h < 120){ r=x; g=c; b=0; }
  else if(h < 180){ r=0; g=c; b=x; }
  else if(h < 240){ r=0; g=x; b=c; }
  else if(h < 300){ r=x; g=0; b=c; }
  else { r=c; g=0; b=x; }
  const toHex = v => Math.round((v+m)*255).toString(16).padStart(2,'0');
  return '#' + toHex(r) + toHex(g) + toHex(b);
}

// estilo Android/Material You: deriva um neutro usando a MESMA matiz da cor
// escolhida, mas com croma bem baixo — mantém o "quase preto"/claro original
// (mesma luminosidade da paleta padrão) só com uma pitada da cor, em vez de
// lavar a cor cheia em cima do fundo
function deriveAndroidNeutral(accentHex, targetLightness, chroma){
  const { h } = hexToHsl(accentHex);
  return hslToHex(h, chroma, targetLightness);
}

// aplica (ou remove) as variáveis de cor no <body> de acordo com o estado atual —
// chamada sempre que o fundo, a cor personalizada, ou o "colorir tudo" mudarem
function applyAccentState(){
  const isLight = currentTheme === 'light' || (currentTheme === 'system' && systemThemeQuery.matches);
  document.body.classList.toggle('theme-light', isLight);

  if(customColorEnabled){
    document.body.style.setProperty('--green', currentCustomColor);
    document.body.style.setProperty('--green2', shadeHex(currentCustomColor, .18));
    document.body.style.setProperty('--accent-rgb', hexToRgbString(currentCustomColor));
  } else {
    document.body.style.removeProperty('--green');
    document.body.style.removeProperty('--green2');
    document.body.style.removeProperty('--accent-rgb');
  }

  if(customColorEnabled && fullColorize){
    const targets = NEUTRAL_LIGHTNESS[isLight ? 'light' : 'dark'];
    const chroma = NEUTRAL_CHROMA[isLight ? 'light' : 'dark'];
    Object.keys(targets).forEach(key => {
      document.body.style.setProperty('--' + key, deriveAndroidNeutral(currentCustomColor, targets[key], chroma));
    });
  } else {
    ['bg','surface','card','border','border2'].forEach(key => document.body.style.removeProperty('--' + key));
  }

  // sincroniza os controles do painel (caso já estejam na tela)
  const colorToggle = document.getElementById('custom-color-toggle');
  if(colorToggle) colorToggle.checked = customColorEnabled;
  const paletteEl = document.getElementById('custom-palette');
  if(paletteEl) paletteEl.style.display = customColorEnabled ? '' : 'none';
  const fullRow = document.getElementById('full-colorize-row');
  if(fullRow) fullRow.style.display = customColorEnabled ? '' : 'none';
  const fullToggle = document.getElementById('full-colorize-toggle');
  if(fullToggle) fullToggle.checked = fullColorize;

  document.querySelectorAll('.custom-swatch').forEach(s =>
    s.classList.toggle('active', customColorEnabled && s.dataset.color?.toLowerCase() === currentCustomColor.toLowerCase()));
  const hexInput = document.getElementById('custom-color-hex');
  if(hexInput && document.activeElement !== hexInput) hexInput.value = currentCustomColor;
  if(window.AetherColorPicker) AetherColorPicker.sync(currentCustomColor);   // seletor embutido (js/color-picker.js)

  localStorage.setItem('aether-theme', currentTheme);
  localStorage.setItem('aether-custom-enabled', customColorEnabled ? '1' : '0');
  localStorage.setItem('aether-custom-color', currentCustomColor);
  localStorage.setItem('aether-full-colorize', fullColorize ? '1' : '0');
}

function applyTheme(theme){
  currentTheme = theme;
  applyAccentState();
}

function selectTheme(theme){
  document.querySelectorAll('.theme-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === theme);
  });
  applyTheme(theme);
}

function selectCustomColor(hex){
  currentCustomColor = hex;
  applyAccentState();
}

function toggleCustomColor(enabled){
  // Cor personalizada é recurso PRO: quem não é Premium cai no popup de compra
  // e o interruptor volta para desligado (applyAccentState sincroniza o checkbox)
  if(enabled && window.Premium && !Premium.isActive()){
    Premium.openModal('palette');
    applyAccentState();
    return;
  }
  customColorEnabled = enabled;
  applyAccentState();
}

function toggleFullColorize(enabled){
  fullColorize = enabled;
  applyAccentState();
}

// listen for system theme changes
systemThemeQuery.addEventListener('change', () => {
  if(currentTheme === 'system') applyAccentState();
});

// monta as bolinhas de cor predefinidas dentro de #custom-swatches
function buildCustomSwatches(){
  const wrap = document.getElementById('custom-swatches');
  if(!wrap || wrap.children.length) return;
  // as cores que antes ficavam na barra "Cores exclusivas" agora fazem parte da paleta (tudo é Pro)
  const extra = (typeof PREMIUM_COLOR_PRESETS !== 'undefined') ? PREMIUM_COLOR_PRESETS : [];
  CUSTOM_THEME_PRESETS.concat(extra).forEach(hex => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'custom-swatch';
    b.dataset.color = hex;
    b.style.background = hex;
    b.title = hex;
    b.onclick = () => selectCustomColor(hex);
    wrap.appendChild(b);
  });
}
buildCustomSwatches();

// restore saved theme on load
(function(){
  currentTheme = localStorage.getItem('aether-theme') || 'dark';
  customColorEnabled = localStorage.getItem('aether-custom-enabled') === '1';
  currentCustomColor = localStorage.getItem('aether-custom-color') || '#00e57a';
  fullColorize = localStorage.getItem('aether-full-colorize') === '1';
  const btn = document.querySelector(`.theme-btn[data-theme="${currentTheme}"]`);
  if(btn){ document.querySelectorAll('.theme-btn').forEach(b=>b.classList.remove('active')); btn.classList.add('active'); }
  applyAccentState();
})();

function getSettingsObj(){
  return {
    autoOrders:   document.getElementById('cfg-auto-orders').checked,
    speed:        parseInt(document.getElementById('cfg-speed').value),
    conservative: document.getElementById('cfg-conservative').checked,
    animations:   document.getElementById('cfg-animations').checked,
    grid:         document.getElementById('cfg-grid').checked,
    theme:        currentTheme,
    customColorEnabled: customColorEnabled,
    customColor:  currentCustomColor,
    fullColorize: fullColorize,
    notifRisk:    document.getElementById('cfg-notif-risk') ? document.getElementById('cfg-notif-risk').checked : true,
    notifStrat:   document.getElementById('cfg-notif-strat') ? document.getElementById('cfg-notif-strat').checked : true,
    paperModeUnlocked: typeof paperModeUnlocked !== 'undefined' ? paperModeUnlocked : false,
    paperModeEnabled:  typeof paperModeEnabled  !== 'undefined' ? paperModeEnabled  : false,
  };
}

function applySettingsObj(s){
  if(!s) return;
  if(s.customColor) currentCustomColor = s.customColor;
  if(s.customColorEnabled !== undefined) customColorEnabled = s.customColorEnabled;
  if(s.fullColorize !== undefined) fullColorize = s.fullColorize;
  if(s.theme) selectTheme(s.theme);
  if(s.autoOrders  !== undefined) document.getElementById('cfg-auto-orders').checked  = s.autoOrders;
  if(s.speed       !== undefined) document.getElementById('cfg-speed').value           = s.speed;
  if(s.conservative!== undefined) document.getElementById('cfg-conservative').checked  = s.conservative;

  if(s.animations  !== undefined) document.getElementById('cfg-animations').checked    = s.animations;
  if(s.grid        !== undefined) document.getElementById('cfg-grid').checked          = s.grid;
  if(s.notifRisk   !== undefined) document.getElementById('cfg-notif-risk').checked    = s.notifRisk;
  if(s.notifStrat  !== undefined) document.getElementById('cfg-notif-strat').checked   = s.notifStrat;

  // restaura o easter egg "Modo Papel" (conquista + estado ligado/desligado)
  if(s.paperModeUnlocked){
    paperModeUnlocked = true;
    paperModeEnabled  = s.paperModeEnabled ?? false;
    applyPaperMode(paperModeEnabled);
    updatePaperButtonUI();
  }

  // apply conservative mode
  conservativeMode = s.conservative ?? false;

  // apply animations
  const anim = s.animations ?? true;
  let animStyle = document.getElementById('anim-toggle-style');
  if(!animStyle){ animStyle = document.createElement('style'); animStyle.id='anim-toggle-style'; document.head.appendChild(animStyle); }
  animStyle.textContent = anim ? '' : '*, *::before, *::after { transition: none !important; animation: none !important; }';

  // apply grid
  const grid = s.grid ?? true;
  let gridStyle = document.getElementById('grid-toggle-style');
  if(!gridStyle){ gridStyle = document.createElement('style'); gridStyle.id='grid-toggle-style'; document.head.appendChild(gridStyle); }
  gridStyle.textContent = grid ? '' : 'body::before { display: none !important; }';

  // apply simulation speed + auto-orders (only after sim has started)
  if(simStarted){
    const speed = s.speed ?? 2500;
    const auto  = s.autoOrders ?? true;
    clearInterval(orderInterval); orderInterval = null;
    clearInterval(chartInterval); chartInterval = null;
    clearInterval(stratInterval); stratInterval = null;
    clearInterval(marketRefreshInterval); marketRefreshInterval = null;
    if(auto){
      orderInterval = setInterval(()=>{ addOrder(); }, speed);
      chartInterval = setInterval(pushEquityChart, speed * 1.2);
      stratInterval = setInterval(updateStrats, speed * 1.6);
      // mantém o refresh de cotação bem mais rápido que o ciclo de ordens,
      // pra não voltar a travar o gráfico reto entre atualizações de preço
      marketRefreshInterval = setInterval(()=>{ if(marketLoadedOnce) loadMarketData(); }, Math.max(15000, speed * 5));
    }
  }
}

function saveSettings(){
  const autoOrders = document.getElementById('cfg-auto-orders').checked;
  const speed      = parseInt(document.getElementById('cfg-speed').value);

  // 1. parar tudo primeiro
  clearInterval(orderInterval); orderInterval = null;
  clearInterval(chartInterval);  chartInterval = null;
  clearInterval(stratInterval);  stratInterval = null;
  clearInterval(marketRefreshInterval); marketRefreshInterval = null;

  // 2. recriar só o que deve estar ativo
  if(autoOrders){
    orderInterval = setInterval(()=>{ addOrder(); }, speed);
    chartInterval = setInterval(pushEquityChart, speed * 1.2);
    stratInterval = setInterval(updateStrats, speed * 1.6);
    marketRefreshInterval = setInterval(()=>{ if(marketLoadedOnce) loadMarketData(); }, Math.max(15000, speed * 5));
  }

  // 3. modo conservador
  conservativeMode = document.getElementById('cfg-conservative').checked;

  // 4. animações
  const anim = document.getElementById('cfg-animations').checked;
  let animStyle = document.getElementById('anim-toggle-style');
  if(!animStyle){ animStyle = document.createElement('style'); animStyle.id='anim-toggle-style'; document.head.appendChild(animStyle); }
  animStyle.textContent = anim ? '' : '*, *::before, *::after { transition: none !important; animation: none !important; }';

  // 5. grade de fundo
  const grid = document.getElementById('cfg-grid').checked;
  let gridStyle = document.getElementById('grid-toggle-style');
  if(!gridStyle){ gridStyle = document.createElement('style'); gridStyle.id='grid-toggle-style'; document.head.appendChild(gridStyle); }
  gridStyle.textContent = grid ? '' : 'body::before { display: none !important; }';

  // 6. salvar no Supabase
  if(window._uid){
    const settings = {
      autoOrders:   document.getElementById('cfg-auto-orders').checked,
      speed:        parseInt(document.getElementById('cfg-speed').value),
      conservative: document.getElementById('cfg-conservative').checked,
      animations:   document.getElementById('cfg-animations').checked,
      grid:         document.getElementById('cfg-grid').checked,
      theme:        currentTheme,
      customColorEnabled: customColorEnabled,
      customColor:  currentCustomColor,
      fullColorize: fullColorize,
      notifRisk:    document.getElementById('cfg-notif-risk').checked,
      notifStrat:   document.getElementById('cfg-notif-strat').checked,
      paperModeUnlocked: typeof paperModeUnlocked !== 'undefined' ? paperModeUnlocked : false,
      paperModeEnabled:  typeof paperModeEnabled  !== 'undefined' ? paperModeEnabled  : false,
    };
    (async()=>{
      const { error } = await _supabase.from('profiles').upsert({ id: window._uid, settings });
      if(error) console.error('Erro ao salvar tema:', error);
    })();
  }

  closePanel();
}
