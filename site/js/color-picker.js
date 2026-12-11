// ═══════════════════════════════════════════════════════════════
// SELETOR DE COR EMBUTIDO (Configurações → Aparência → Cor personalizada, recurso PRO)
// Substitui o <input type="color"> nativo do navegador/Android: quadrado de
// saturação/brilho + faixa de matiz, funcionando com mouse, toque e teclado.
// Fala com o resto do app só por selectCustomColor(hex) e sync(hex)
// (applyAccentState chama sync a cada mudança, então digitar no campo hex ou
// tocar numa cor pronta também move o seletor).
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var h = 140, s = 1, v = 0.9;     // matiz 0-360, saturação 0-1, brilho 0-1
  var raf = 0;

  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  function hsvToRgb(h, s, v) {
    var f = function (n) { var k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)].map(function (x) { return Math.round(x * 255); });
  }
  function toHex(rgb) { return '#' + rgb.map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function currentHex() { return toHex(hsvToRgb(h, s, v)); }
  function hexToHsv(hex) {
    hex = String(hex || '').replace('#', '');
    if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    var r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, hh = 0;
    if (d) {
      if (max === r) hh = ((g - b) / d) % 6; else if (max === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4;
      hh *= 60; if (hh < 0) hh += 360;
    }
    return { h: hh, s: max ? d / max : 0, v: max, gray: !d || !max };
  }

  var sv, svThumb, hue, hueThumb, panel, toggle;

  function render() {
    if (!sv) return;
    var hex = currentHex();
    sv.style.backgroundColor = toHex(hsvToRgb(h, 1, 1));
    svThumb.style.left = (s * 100) + '%';
    svThumb.style.top = ((1 - v) * 100) + '%';
    svThumb.style.background = hex;
    hueThumb.style.left = (h / 360 * 100) + '%';
    hueThumb.style.background = toHex(hsvToRgb(h, 1, 1));
    sv.setAttribute('aria-valuetext', 'saturação ' + Math.round(s * 100) + '%, brilho ' + Math.round(v * 100) + '%');
    hue.setAttribute('aria-valuenow', Math.round(h));
  }

  // manda a cor pro app no máximo 1x por quadro enquanto arrasta
  function commit() {
    render();
    if (raf) return;
    raf = requestAnimationFrame(function () {
      raf = 0;
      if (typeof selectCustomColor === 'function') selectCustomColor(currentHex());
    });
  }

  function drag(el, fn) {
    el.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.focus({ preventScroll: true });
      fn(e);
      var move = function (ev) { fn(ev); };
      var up = function () {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  // chamado por applyAccentState (e na inicialização): acompanha a cor atual sem entrar em loop
  function sync(hex) {
    var low = String(hex || '').toLowerCase();
    var cur = hexToHsv(low);
    if (cur && currentHex() !== low) {
      if (!cur.gray) h = cur.h;          // cinza/preto não tem matiz: mantém o que estava
      s = cur.s; v = cur.v;
      render();
    }
    // sem bolinha pronta com essa cor → o "+" fica marcado como ativo
    if (toggle) {
      toggle.style.setProperty('--cp-color', low);
      var match = Array.prototype.some.call(document.querySelectorAll('#custom-swatches .custom-swatch'),
        function (b) { return (b.dataset.color || '').toLowerCase() === low; });
      toggle.classList.toggle('cp-on', !match);
    }
  }

  function init() {
    sv = $('cp-sv'); hue = $('cp-hue'); panel = $('cp-panel'); toggle = $('cp-toggle');
    if (!sv || !hue || !panel || !toggle) return;
    svThumb = sv.querySelector('.cp-thumb'); hueThumb = hue.querySelector('.cp-thumb');

    drag(sv, function (e) {
      var r = sv.getBoundingClientRect();
      s = clamp((e.clientX - r.left) / r.width, 0, 1);
      v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1);
      commit();
    });
    drag(hue, function (e) {
      var r = hue.getBoundingClientRect();
      h = clamp((e.clientX - r.left) / r.width, 0, 1) * 360;
      commit();
    });

    sv.addEventListener('keydown', function (e) {
      var st = e.shiftKey ? 0.1 : 0.02, used = true;
      if (e.key === 'ArrowLeft') s = clamp(s - st, 0, 1);
      else if (e.key === 'ArrowRight') s = clamp(s + st, 0, 1);
      else if (e.key === 'ArrowUp') v = clamp(v + st, 0, 1);
      else if (e.key === 'ArrowDown') v = clamp(v - st, 0, 1);
      else used = false;
      if (used) { e.preventDefault(); commit(); }
    });
    hue.addEventListener('keydown', function (e) {
      var st = e.shiftKey ? 10 : 2, used = true;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') h = clamp(h - st, 0, 360);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') h = clamp(h + st, 0, 360);
      else used = false;
      if (used) { e.preventDefault(); commit(); }
    });

    toggle.addEventListener('click', function () {
      var open = panel.hidden;
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) render();
    });
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); e.stopPropagation(); }
    });

    sync(typeof currentCustomColor !== 'undefined' ? currentCustomColor : '#00e57a');
    render();
  }

  window.AetherColorPicker = { sync: sync };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
