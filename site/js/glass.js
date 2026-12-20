// ═══════════════════════════════════════════════════════════════
// LIQUID GLASS (só Chromium) — motor baseado em shuding/liquid-glass (MIT © 2025 Shu Ding)
// https://github.com/shuding/liquid-glass   (licença em js/glass-shuding.LICENSE)
//
// Mesma receita do original: um mapa de deslocamento (canvas → feImage) alimenta um
// feDisplacementMap, aplicado como backdrop-filter: url(#filtro) blur(.25px) contrast(1.2)
// brightness(1.05) saturate(1.1). O perfil usa smoothStep na borda como no shader original.
// Adaptação: o original calcula em UV normalizado (lente 300×200); aqui a distância à borda
// é em pixels, para valer em barras largas (dock), pílulas (selo, feedback, toasts) e cartões.
//
// Cada elemento ganha o próprio filtro (tamanhos diferentes) e recebe --lg-f no style; o CSS
// (aether-ui.css) usa var(--lg-f). O mapa é desenhado UMA vez por tamanho, nunca por quadro,
// e o backdrop-filter refrata o que está atrás AO VIVO.
//
// Configurações → Aparência → "Efeito de vidro (Experimental)" liga/desliga.
// Sem escolha salva: ligado no PC, desligado em celular/tablet. ?glass=on|off também funciona
// (fica salvo). Fora do Chromium a refração não existe e vale o vidro CSS.
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var root = document.documentElement, SVGNS = 'http://www.w3.org/2000/svg', XLINK = 'http://www.w3.org/1999/xlink';

  var KEY = 'aether-glass';   // 'on' | 'off'
  function pref() {
    try {
      var q = (location.search.match(/[?&]glass=(on|off)/i) || [])[1];
      if (q) localStorage.setItem(KEY, q.toLowerCase());
      return localStorage.getItem(KEY);
    } catch (e) { return null; }
  }
  function defaultOn() {
    if (root.getAttribute('data-device') !== 'desktop') return false;
    return !(window.matchMedia && matchMedia('(prefers-reduced-transparency: reduce)').matches);
  }
  function enabled() { var p = pref(); return p ? p === 'on' : defaultOn(); }

  // backdrop-filter com url() só funciona no Chromium (Chrome, Edge, Samsung Internet, Electron, Android WebView);
  // iOS (inclusive Chrome/Edge do iPhone, que usam WebKit) e Firefox ficam com o vidro CSS
  function engineOK() {
    var ua = navigator.userAgent || '';
    if (!(window.chrome || /Chrome\/|SamsungBrowser/.test(ua)) || /Firefox|FxiOS|CriOS|EdgiOS/.test(ua)) return false;
    return !!(window.CSS && CSS.supports && CSS.supports('backdrop-filter', 'blur(1px)'));
  }
  var built = false;   // já existe ao menos um mapa pronto

  // Modo Papel (js/paper-mode.js) nunca tem vidro, esteja o toggle ligado ou não:
  // com ele ativo o html recebe 'no-glass' (superfície sólida do tema) e nunca 'lg-refract'.
  // A escolha salva do usuário NÃO é alterada — ao sair do Modo Papel o vidro volta como estava.
  function paperOn() { return !!(document.body && document.body.classList.contains('paper-mode')); }

  function apply() {
    var pref = enabled();
    var on = pref && !paperOn();
    root.classList.toggle('no-glass', !on);
    root.classList.toggle('lg-refract', on && built);
    var cb = document.getElementById('cfg-glass'); if (cb) cb.checked = pref;
  }
  // 'style' / 'setStyle' ficam só por compatibilidade com o painel de configurações antigo
  window.AetherGlass = {
    enabled: enabled,
    set: function (on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) {} apply(); },
    refresh: apply,   // chamado pelo Modo Papel ao ligar/desligar
    style: function () { return 'shuding'; },
    setStyle: function () {}
  };
  apply();
  if (!engineOK()) return;

  // radius = raio dos cantos (px); bezel = largura da faixa que refrata (px); depth = deslocamento máximo (px)
  var OVR = window.AETHER_GLASS || {};
  var TARGETS = [
    { sel: '.bottom-nav',    key: 'dock',  radius: 26,  bezel: 22, depth: 16 },
    { sel: '.nav-links', key: 'tabs', radius: 999, bezel: 14, depth: 10 },
    { sel: '.profile-menu',  key: 'menu',  radius: 18,  bezel: 22, depth: 14 },
    { sel: '.version-badge', key: 'badge', radius: 999, bezel: 12, depth: 9 },
    { sel: '.fb-launcher',   key: 'fab',   radius: 999, bezel: 18, depth: 12 },
    { sel: '.eng-toast',     key: 'toast', radius: 999, bezel: 12, depth: 9 },
    { sel: '.lp-float',      key: 'card',  radius: 16,  bezel: 18, depth: 12 },
    { sel: '.ae-ptr-b',      key: 'ptr',   radius: 999, bezel: 14, depth: 10 }   // bolinha de puxar para recarregar (js/pull-refresh.js)
  ];
  TARGETS.forEach(function (t) { var o = OVR[t.key]; if (o) for (var k in o) t[k] = o[k]; });

  var svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  document.body.appendChild(svg);

  // smoothStep do shader original (aceita a > b: curva decrescente)
  function smoothStep(a, b, t) { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); }

  function buildMap(w, h, t) {
    var r = Math.min(t.radius, w / 2, h / 2), bezel = Math.max(4, Math.min(t.bezel, w / 2, h / 2));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'), im = ctx.createImageData(w, h), d = im.data;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var cx = x + 0.5 - w / 2, cy = y + 0.5 - h / 2;
        var qx = Math.abs(cx) - (w / 2 - r), qy = Math.abs(cy) - (h / 2 - r);
        var ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.sqrt(ox * ox + oy * oy);
        var sdf = Math.min(Math.max(qx, qy), 0) + len - r;      // < 0 dentro do vidro
        var depth = Math.max(0, -sdf);                            // px para dentro da borda
        // normal que aponta para fora
        var nx, ny;
        if (qx > 0 || qy > 0) { nx = len ? ox / len : 0; ny = len ? oy / len : 0; }
        else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
        if (cx < 0) nx = -nx; if (cy < 0) ny = -ny;
        // perfil do original: 1 na borda → 0 no fim do bezel, suavizado duas vezes
        var k = smoothStep(0, 1, smoothStep(bezel, 0, depth));
        var i = (y * w + x) * 4;
        // amostra de DENTRO (contra a normal): o conteúdo da borda "estica" para fora, como uma lente
        d[i]     = Math.round(255 * (0.5 - nx * k * 0.5));
        d[i + 1] = Math.round(255 * (0.5 - ny * k * 0.5));
        d[i + 2] = 0; d[i + 3] = 255;
      }
    }
    ctx.putImageData(im, 0, 0);
    return c.toDataURL();
  }

  function el(n, a) { var e = document.createElementNS(SVGNS, n); for (var k in a) e.setAttribute(k, a[k]); return e; }

  var INST = [], uid = 0;
  function bind(T, node) {
    if (node._lg) return; node._lg = 1;
    var t = {}; for (var k in T) t[k] = T[k];
    t.id = 'lg-' + t.key + '-' + (++uid); t._node = node; t._w = t._h = 0;
    t._f = el('filter', { id: t.id, filterUnits: 'userSpaceOnUse', x: '0', y: '0', width: '1', height: '1', 'color-interpolation-filters': 'sRGB' });
    t._img = el('feImage', { result: 'map', x: '0', y: '0', preserveAspectRatio: 'none' });
    t._dm = el('feDisplacementMap', { 'in': 'SourceGraphic', in2: 'map', xChannelSelector: 'R', yChannelSelector: 'G' });
    t._f.appendChild(t._img); t._f.appendChild(t._dm); svg.appendChild(t._f);
    INST.push(t);
    var raf, go = function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(function () { refresh(t); }); };
    if (window.ResizeObserver) { t._ro = new ResizeObserver(go); t._ro.observe(node); } else window.addEventListener('resize', go);
    refresh(t);
  }
  function refresh(t) {
    var w = Math.round(t._node.offsetWidth), h = Math.round(t._node.offsetHeight);
    if (!w || !h || (w === t._w && h === t._h)) return;
    t._w = w; t._h = h;
    var url = buildMap(w, h, t);
    t._f.setAttribute('width', w); t._f.setAttribute('height', h);
    t._img.setAttribute('width', w); t._img.setAttribute('height', h);
    t._img.setAttribute('href', url); t._img.setAttributeNS(XLINK, 'xlink:href', url);
    t._dm.setAttribute('scale', String(t.depth * 2));          // R,G ∈ [0,1] → ±depth px
    t._node.style.setProperty('--lg-f', 'url(#' + t.id + ')');
    built = true; apply();                                      // só liga depois do primeiro mapa pronto
  }
  function prune() {   // toasts somem do DOM: apaga os filtros órfãos
    INST = INST.filter(function (t) {
      if (t._node.isConnected) return true;
      if (t._f.parentNode) t._f.parentNode.removeChild(t._f);
      if (t._ro) t._ro.disconnect();
      return false;
    });
  }
  function scan() {
    prune();
    TARGETS.forEach(function (T) { var n = document.querySelectorAll(T.sel); for (var i = 0; i < n.length; i++) bind(T, n[i]); });
  }
  scan();
  var pend = 0;   // os preços mudam o DOM o tempo todo: no máximo 1 varredura por quadro
  new MutationObserver(function () { if (pend) return; pend = requestAnimationFrame(function () { pend = 0; scan(); }); })
    .observe(document.body, { childList: true, subtree: true });
})();
