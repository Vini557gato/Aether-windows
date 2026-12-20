// ════════════════════════════════════════════════════════════════════
// PUXAR PARA RECARREGAR — bolinha clássica (com ou sem Liquid Glass)
//
//  • html/body do app são overflow:hidden; a rolagem acontece dentro de contêineres
//    (#landing, .dash-body…). Por isso o gesto é próprio: no toque, subimos a árvore a partir do
//    alvo e só puxamos se NENHUM contêiner rolável estiver deslocado do topo.
//  • A bolinha nasce na borda de cima do contêiner que está sendo puxado (a área rolável — por
//    exemplo, logo abaixo da barra de navegação), e não do topo da tela. Um recorte (overflow:hidden)
//    faz ela surgir "de dentro" dessa borda.
//  • Puxar: a bolinha desce, o anel enche e a seta gira ao passar do limite. Soltar antes do limite:
//    sobe e some. Soltar depois: vira um spinner e a página recarrega (location.reload()).
//  • Visual: a bolha segue a configuração de vidro do app — com Liquid Glass (html.lg-refract) é
//    uma lente com refração (mesmo motor de js/glass.js); sem vidro (html.no-glass) é sólida.
//
// Diagnóstico: abra o site com ?ptrdebug=1 (fica na aba; ?ptrdebug=0 desliga).
// ════════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  if (window.AetherPull) return;

  var NS = 'http://www.w3.org/2000/svg';

  // ── constantes (px) ──
  var SIZE = 44;          // diâmetro da bolinha
  var TH   = 72;          // puxou isto = armado; ao soltar, recarrega
  var MAX  = 132;         // limite do "elástico"
  var HOST_H = 170;       // altura do recorte abaixo da borda do contêiner
  var GAP = 8;            // folga entre a borda e a bolinha no ponto de repouso
  var R = 10, CIRC = 2 * Math.PI * R;
  var MIN_LOADING_MS = 650;

  var reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  var BLOCKED = 'input,textarea,select,canvas,[contenteditable="true"],[role="dialog"],.profile-menu,.ae-no-ptr';
  var OVERLAYS = '.auth-overlay.open,.panel-overlay.open,.modal-overlay.open,.eng-overlay.open,.fb-overlay.open,.view-loading-overlay.open';

  // ── DOM (criado só no primeiro uso) ──
  var host, bub, svgEl, arrowG, prog;
  var inset = 0, ready = false;

  function el(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function build() {
    if (ready) return;
    host = document.createElement('div');
    host.className = 'ae-ptr';
    host.setAttribute('aria-hidden', 'true');

    bub = document.createElement('div');
    bub.className = 'ae-ptr-b';

    svgEl = el('svg', { viewBox: '0 0 24 24', width: '24', height: '24', 'class': 'ae-ptr-svg' });
    el('circle', { 'class': 'ae-ptr-track', cx: 12, cy: 12, r: R }, svgEl);
    prog = el('circle', { 'class': 'ae-ptr-prog', cx: 12, cy: 12, r: R, 'stroke-dasharray': '0 ' + CIRC, transform: 'rotate(-90 12 12)' }, svgEl);
    arrowG = el('g', { 'class': 'ae-ptr-arrow' }, svgEl);
    el('path', { d: 'M12 7.5v8.2M8.4 12.4 12 16l3.6-3.6' }, arrowG);
    bub.appendChild(svgEl);
    host.appendChild(bub);
    document.body.appendChild(host);

    // área segura (notch): mede uma vez
    try {
      var probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden';
      document.body.appendChild(probe);
      inset = probe.offsetHeight || 0;
      probe.remove();
    } catch (e) { inset = 0; }
    ready = true;
  }

  // ── desenho ──
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };

  // p = quanto a bolinha foi puxada (px); loadingK = 1 quando recarregando
  function render(p, loadingK, armed) {
    var t = clamp(p / TH, 0, 1);
    var y = p - SIZE - GAP;                          // p=0 → escondida acima da borda
    var sc = 0.6 + 0.4 * t;
    bub.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0) scale(' + sc.toFixed(3) + ')';
    bub.style.opacity = String(clamp(p / 22, 0, 1));
    prog.setAttribute('stroke-dasharray', (CIRC * t).toFixed(2) + ' ' + CIRC.toFixed(2));
    arrowG.style.transform = armed ? 'rotate(180deg)' : 'rotate(0deg)';
    bub.classList.toggle('armed', !!armed);
    bub.classList.toggle('loading', loadingK > 0.5);
  }

  // ── estado do gesto ──
  var st = {
    mode: 0,          // 0 indeciso · 1 puxando · -1 ignorar
    sx: 0, sy: 0,
    target: 0,        // alvo (já amortecido)
    shown: 0,         // o que está desenhado (suavizado)
    armed: false,
    loading: false,
    loadingK: 0,
    raf: 0,
    releasing: false,
    anchor: null      // {top,left,width} do contêiner rolável
  };

  function damp(dy) { return MAX * (1 - Math.exp(-(dy * 0.95) / MAX)); }

  function describe(n) {
    return (n.tagName || '?').toLowerCase() + (n.id ? '#' + n.id : '') +
      (typeof n.className === 'string' && n.className ? '.' + n.className.split(' ')[0] : '');
  }

  // contêiner rolável já deslocado do topo (ou null). Tolerância de 2px: em telas de alta
  // densidade o "topo" pode ficar em 0.3–0.7px e não deve contar como rolado.
  function scrolledAway(node) {
    for (var e = node; e && e !== document.documentElement; e = e.parentElement) {
      var cs;
      try { cs = getComputedStyle(e); } catch (x) { continue; }
      if (/(auto|scroll|overlay)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1 && e.scrollTop > 2) return e;
    }
    return null;
  }

  // A área rolável onde o toque caiu (mesmo que o conteúdo caiba e não role): é a borda de onde a
  // bolinha nasce. Pega o contêiner MAIS EXTERNO da cadeia (ex.: .view-port, e não o .dash-body
  // aninhado com padding), que é a borda logo abaixo da barra de navegação.
  // Devolve null se o toque não está dentro de nenhuma área rolável (avisos, barra de cima,
  // barra de baixo…): nesses lugares o gesto NÃO existe.
  function findAnchor(node) {
    var found = null;
    for (var e = node; e && e !== document.documentElement && e !== document.body; e = e.parentElement) {
      var cs;
      try { cs = getComputedStyle(e); } catch (x) { continue; }
      if (/(auto|scroll|overlay)/.test(cs.overflowY)) {
        var r = e.getBoundingClientRect();
        if (r.width > 40 && r.height > 40) found = { top: r.top, left: r.left, width: r.width };
      }
    }
    return found;
  }

  // null se pode puxar; senão o motivo (texto) para o modo diagnóstico
  function whyNot(target) {
    if (!target || target.nodeType !== 1) target = (target && target.parentElement) || document.body;
    try {
      var b = target.closest(BLOCKED);
      if (b) return 'alvo bloqueado: ' + describe(b);
      var o = document.querySelector(OVERLAYS);
      if (o) return 'overlay aberto: ' + describe(o);
    } catch (e) {}
    if (!findAnchor(target)) return 'fora da área rolável: ' + describe(target);
    var sc = scrolledAway(target);
    if (sc) return 'rolado: ' + describe(sc) + ' st=' + Math.round(sc.scrollTop);
    return null;
  }

  // ── modo diagnóstico ──
  var dbgOn = false, dbgEl = null;
  try {
    var q = new URLSearchParams(location.search).get('ptrdebug');
    if (q === '1') sessionStorage.setItem('aether-ptr-debug', '1');
    if (q === '0') sessionStorage.removeItem('aether-ptr-debug');
    dbgOn = sessionStorage.getItem('aether-ptr-debug') === '1';
  } catch (e) {}
  function dbg(msg) {
    if (!dbgOn) return;
    if (!dbgEl) {
      dbgEl = document.createElement('div');
      dbgEl.style.cssText = 'position:fixed;left:6px;right:6px;bottom:6px;z-index:2147483000;padding:6px 8px;border-radius:8px;' +
        'background:rgba(0,0,0,.78);color:#9ff5cf;font:11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre-wrap';
      document.body.appendChild(dbgEl);
    }
    dbgEl.textContent = 'puxar p/ recarregar: ' + msg;
  }

  function placeHost(a) {
    var top = Math.max(a.top, inset);
    host.style.top = top + 'px';
    host.style.left = a.left + 'px';
    host.style.width = a.width + 'px';
    host.style.height = HOST_H + 'px';
  }

  function loop() {
    st.raf = 0;
    if (st.loading) {
      st.loadingK += (1 - st.loadingK) * 0.2;
      st.shown += (TH - st.shown) * 0.22;
    } else if (st.releasing) {
      st.shown += (0 - st.shown) * (reduceMotion ? 0.5 : 0.22);
      if (st.shown < 0.4) { finishHide(); return; }
    } else {
      st.shown += (st.target - st.shown) * 0.5;
    }
    render(st.shown, st.loadingK, st.armed || st.loading);
    st.raf = requestAnimationFrame(loop);
  }

  function start() {
    build();
    placeHost(st.anchor || { top: 0, left: 0, width: window.innerWidth || document.documentElement.clientWidth });
    host.classList.add('on');
    if (!st.raf) st.raf = requestAnimationFrame(loop);
  }

  function finishHide() {
    st.shown = 0; st.target = 0; st.releasing = false; st.armed = false; st.loadingK = 0;
    if (host) host.classList.remove('on');
    if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  }

  function startLoading() {
    st.loading = true;
    st.releasing = false;
    if (!st.raf) st.raf = requestAnimationFrame(loop);
    setTimeout(function () { try { location.reload(); } catch (e) {} }, MIN_LOADING_MS);
  }

  // ── eventos de toque ──
  function onStart(e) {
    st.mode = -1;
    if (st.loading) { dbg('ignorado: já recarregando'); return; }
    if (!e.touches || e.touches.length !== 1) { dbg('ignorado: mais de um dedo'); return; }
    var why = whyNot(e.target);
    if (why) { dbg('ignorado no toque — ' + why); return; }
    st.mode = 0;
    st.sx = e.touches[0].clientX;
    st.sy = e.touches[0].clientY;
    st.anchor = findAnchor(e.target);
    dbg('toque ok, aguardando arrasto para baixo');
  }

  function onMove(e) {
    if (st.mode === -1 || st.loading || !e.touches || !e.touches.length) return;
    var dx = e.touches[0].clientX - st.sx;
    var dy = e.touches[0].clientY - st.sy;

    if (st.mode === 0) {
      if (Math.abs(dy) < 2 && Math.abs(dx) < 2) return;
      // Decide JÁ no primeiro movimento: no Chrome/Android, se o primeiro touchmove de uma rolagem
      // não for cancelado, os seguintes viram "não canceláveis" e o preventDefault não vale mais.
      if (dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        st.mode = 1; st.releasing = false; st.armed = false;
        start();
      } else {
        st.mode = -1;
        dbg('ignorado: gesto ' + (dy <= 0 ? 'para cima' : 'lateral'));
        return;
      }
    }

    if (st.mode === 1) {
      if (e.cancelable) e.preventDefault();
      st.target = dy > 0 ? damp(dy) : 0;
      dbg('puxando dy=' + Math.round(dy) + ' bolha=' + Math.round(st.target) + '/' + TH + (e.cancelable ? '' : ' (navegador não deixa cancelar!)'));
      if (!st.armed && st.target >= TH) {
        st.armed = true;
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (x) {}
      } else if (st.armed && st.target < TH - 8) {
        st.armed = false;
      }
    }
  }

  function onEnd(e) {
    if (st.mode !== 1) { st.mode = -1; return; }
    st.mode = -1;
    var cancelled = e && e.type === 'touchcancel';
    dbg((cancelled ? 'toque CANCELADO pelo navegador' : 'soltou') + ' bolha=' + Math.round(st.target) + (st.target >= TH ? ' → recarrega' : ' → volta'));
    // touchcancel com a bolha já armada também recarrega: o navegador roubou o gesto, mas já tinha puxado o suficiente
    if (st.target >= TH) startLoading();
    else { st.releasing = true; st.target = 0; if (!st.raf) st.raf = requestAnimationFrame(loop); }
  }

  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd, { passive: true });
  document.addEventListener('touchcancel', onEnd, { passive: true });

  // API pública (e ganchos de teste)
  window.AetherPull = {
    TH: TH,
    // desenha um quadro fixo, sem gesto; anchorEl = elemento cuja borda de cima serve de origem
    preview: function (p, loading, anchorEl) {
      st.anchor = anchorEl ? (function (r) { return { top: r.top, left: r.left, width: r.width }; })(anchorEl.getBoundingClientRect()) : null;
      start();
      if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
      render(p, loading ? 1 : 0, p >= TH || !!loading);
    },
    hide: function () { finishHide(); },
    // recarrega com a animação, sem gesto
    trigger: function () { if (st.loading) return; st.anchor = null; start(); st.shown = st.target = TH; st.armed = true; startLoading(); }
  };
})();
