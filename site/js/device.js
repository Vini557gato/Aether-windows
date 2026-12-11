// Detecção do TIPO DE DISPOSITIVO (celular / tablet / pc) — independente do tamanho da janela.
//
// Roda de forma síncrona no <head>, antes do primeiro desenho da página, e grava o resultado em
//   <html data-device="phone|tablet|desktop">
// O CSS usa esse atributo (ex.: a barra de abas inferior só aparece em html[data-device="phone"]).
// Quem precisar no JS: window.DEVICE_TYPE  ('phone' | 'tablet' | 'desktop').
//
// Como decide (ordem importa):
//  1. Shells de PC (Electron / QtWebEngine = instalador do Windows)  → desktop
//  2. Aparelho de toque? = app Capacitor (Android/iOS), UA de celular/tablet, iPadOS disfarçado de Mac,
//     ou só tem ponteiro "coarse" (dedo) e nenhum "fine" (mouse). Notebook com tela de toque + mouse NÃO conta.
//  3. Se for de toque: celular ou tablet pelo MENOR lado da tela física (screen.*), não da janela.
//     Corte em 600 px — o mesmo critério do Android (sw600dp). Redimensionar a janela não muda o resultado.
//
// Para testar no PC: abra o site com ?device=phone (ou tablet / desktop). A escolha fica salva na aba;
// use ?device=auto para voltar à detecção normal.
(function(){
  var PHONE_MAX_SHORT_SIDE = 600;   // px CSS do lado menor da tela física

  function safe(fn, fallback){ try { return fn(); } catch(e){ return fallback; } }

  function forced(){
    var q = safe(function(){ return new URLSearchParams(location.search).get('device'); }, null);
    if(q === 'auto'){ safe(function(){ sessionStorage.removeItem('aether-device'); }); return null; }
    if(q === 'phone' || q === 'tablet' || q === 'desktop'){
      safe(function(){ sessionStorage.setItem('aether-device', q); });
      return q;
    }
    var saved = safe(function(){ return sessionStorage.getItem('aether-device'); }, null);
    return (saved === 'phone' || saved === 'tablet' || saved === 'desktop') ? saved : null;
  }

  function detect(){
    var ua = navigator.userAgent || '';
    var mq = function(q){ return safe(function(){ return window.matchMedia(q).matches; }, false); };

    // 1) shells de computador
    if(/Electron|QtWebEngine/i.test(ua)) return 'desktop';

    // 2) é aparelho de toque?
    var capPlatform = safe(function(){ return window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform(); }, '');
    var isCapacitorMobile = capPlatform === 'android' || capPlatform === 'ios';

    var uaData = navigator.userAgentData;
    var uaMobile  = (uaData && uaData.mobile === true) || /iPhone|iPod|Windows Phone|Android.*Mobile|Mobile.*Android/i.test(ua);
    var iPadOS    = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
    var androidTablet = /Android/i.test(ua) && !/Mobile/i.test(ua);
    var touchOnly = mq('(any-pointer: coarse)') && !mq('(any-pointer: fine)');   // só dedo, sem mouse

    var isTouchDevice = isCapacitorMobile || uaMobile || iPadOS || androidTablet || touchOnly;
    if(!isTouchDevice) return 'desktop';

    // 3) celular ou tablet — pelo menor lado da TELA (não da janela)
    if(iPadOS || androidTablet) return 'tablet';
    var shortSide = Math.min(screen.width || 0, screen.height || 0) || Math.min(window.innerWidth, window.innerHeight);
    return shortSide < PHONE_MAX_SHORT_SIDE ? 'phone' : 'tablet';
  }

  var type = forced() || safe(detect, 'desktop');
  window.DEVICE_TYPE = type;
  document.documentElement.setAttribute('data-device', type);
})();
