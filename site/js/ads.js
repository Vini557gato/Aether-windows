// ═══════════════════════════════════════════════════════════════════════════
//  ANÚNCIOS (Google AdSense) — módulo próprio, substitui o antigo initAdsense() do config.js
//
//  O que ele faz:
//   • decide se há anúncio (e diz o MOTIVO quando não há — ver Ads.reason());
//   • escolhe os espaços pelo que está VISÍVEL na tela, sem repetir media query do CSS
//     (era isso que podia dar divergência entre CSS e JS no celular);
//   • pede um anúncio por espaço, acompanha o resultado e tenta de novo se falhar;
//   • detecta quando o script do Google é bloqueado (bloqueador, DNS privado, economia de dados);
//   • tem a chave de TESTE do criador pra desligar tudo (ver "Desligar anúncios" mais abaixo);
//   • tem painel de diagnóstico na tela para celular: abra o site com ?adsdebug=1
//
//  Usa as constantes do js/config.js: ADSENSE_CLIENT, ADSENSE_SLOT_HOME, CREATOR_ID.
//  O CSS correspondente está em css/ads.css.
// ═══════════════════════════════════════════════════════════════════════════
(function(){
  'use strict';

  const LS_OFF       = 'aether-ads-off';   // '1' = anúncios desligados neste navegador (só teste)
  const MIN_WIDTH    = 120;                // largura mínima do espaço pra pedir anúncio
  const FILL_TIMEOUT = 10000;              // sem resposta do Google depois disso = sem anúncio
  const RETRY_AFTER  = 30000;              // espera mínima antes de tentar de novo no mesmo espaço
  const MAX_TRIES    = 3;

  const slotState = new Map();             // slot -> { state, tries, last, ins, why }
  const logLines  = [];
  let scriptDeadReported = false;

  // ── armazenamento (pode falhar em aba anônima etc.) ──────────────────────
  const store = {
    get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
    set(k, v){ try { localStorage.setItem(k, v); } catch(e){} },
    del(k){ try { localStorage.removeItem(k); } catch(e){} },
  };

  // ── log + painel de diagnóstico ──────────────────────────────────────────
  const DEBUG = /[?&]adsdebug=1/.test(location.search);
  function log(msg){
    const t = new Date().toLocaleTimeString('pt-BR');
    logLines.push(t + '  ' + msg);
    if(logLines.length > 60) logLines.shift();
    if(DEBUG) renderPanel();
  }
  function nativeSummary(){ return nativeReason() || 'não'; }
  function slotRows(){
    return Array.from(document.querySelectorAll('.ad-google-slot[data-adsense]')).map(s => {
      const st = slotState.get(s) || {};
      const ins = s.querySelector('ins.adsbygoogle');
      const w = Math.round(s.getBoundingClientRect().width);
      const shown = s.getClientRects().length > 0;
      return (s.id || '?').padEnd(22) + (shown ? 'visível ' : 'oculto  ') + ('w=' + w).padEnd(7)
        + ('estado=' + (st.state || '-')).padEnd(17) + (ins ? 'google=' + (ins.getAttribute('data-ad-status') || '…') + ' h=' + ins.offsetHeight : '');
    });
  }
  function renderPanel(){
    if(!DEBUG || !document.body) return;
    let box = document.getElementById('ads-debug');
    if(!box){
      box = document.createElement('div');
      box.id = 'ads-debug';
      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;max-height:45vh;overflow:auto;background:#000d;color:#7dffb0;font:11px/1.35 monospace;padding:6px 8px 8px;white-space:pre-wrap;-webkit-overflow-scrolling:touch';
      box.innerHTML = '<div style="position:sticky;top:0;display:flex;gap:6px;justify-content:flex-end;margin-bottom:4px"></div><pre id="ads-debug-t" style="margin:0;font:inherit;white-space:pre-wrap"></pre>';
      const bar = box.firstChild;
      const mk = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'font:11px monospace;padding:3px 8px;border-radius:6px;border:1px solid #7dffb0;background:#000;color:#7dffb0'; b.onclick = fn; bar.appendChild(b); };
      mk('copiar', () => { const txt = box.querySelector('#ads-debug-t').textContent; (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).catch(() => { const r = document.createRange(); r.selectNodeContents(box.querySelector('#ads-debug-t')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }); });
      mk('tentar de novo', () => { slotState.forEach(v => { if(v.state !== 'filled'){ v.last = 0; v.tries = 0; } }); init(currentViewName(), true); });
      mk('fechar', () => box.remove());
      document.body.appendChild(box);
    }
    const lib = window.adsbygoogle;
    const head = [
      'ANÚNCIOS — diagnóstico',
      'motivo p/ não mostrar : ' + (reason() || 'nenhum (deveria mostrar)'),
      'aparelho (device.js)  : ' + (window.DEVICE_TYPE || '?') + '  ·  janela ' + innerWidth + 'x' + innerHeight + '  ·  tela ' + screen.width + 'x' + screen.height,
      'app nativo?           : ' + nativeSummary(),
      'teste (desligado)?    : ' + (testerOff() ? 'SIM' : 'não') + '  ·  premium: ' + (isPremium() ? 'SIM' : 'não'),
      'script do Google      : ' + (lib && lib.loaded ? 'carregado' : (window.__adsScriptFailed ? 'FALHOU (bloqueado)' : 'ainda não carregou')),
      'slot / client         : ' + (typeof ADSENSE_SLOT_HOME !== 'undefined' ? ADSENSE_SLOT_HOME : '(vazio)') + ' / ' + (typeof ADSENSE_CLIENT !== 'undefined' ? ADSENSE_CLIENT : '?'),
      'user agent            : ' + (navigator.userAgent || ''),
      '', 'ESPAÇOS:',
    ].concat(slotRows(), ['', 'LOG:'], logLines.slice().reverse());
    box.querySelector('#ads-debug-t').textContent = head.join('\n');
  }

  // ── por que (não) há anúncio ─────────────────────────────────────────────
  function isPremium(){ return !!(window.Premium && Premium.isActive && Premium.isActive()); }
  function testerOff(){ return store.get(LS_OFF) === '1'; }

  // Shells do próprio app (Windows/Android) NÃO podem mostrar AdSense (política do Google).
  // Devolve o motivo (texto) ou '' se for navegador comum.
  // Importante: abrir o site a partir de outro app do Android (WhatsApp, Google, Discord…) manda
  // referrer "android-app://…" mesmo no Chrome — por isso o referrer SÓ conta junto com
  // display-mode "standalone" (que é o que um app TWA instalado tem). Antes só o referrer já
  // desligava os anúncios no celular de quem chegava por link de outro app.
  function nativeReason(){
    const ua = navigator.userAgent || '';
    if(/Electron|QtWebEngine/i.test(ua)) return 'janela do Windows (Electron/Qt)';
    try {
      const C = window.Capacitor;
      if(C && (typeof C.isNativePlatform === 'function' ? C.isNativePlatform() : true)) return 'app Capacitor';
    } catch(e){}
    if(/Capacitor/i.test(ua)) return 'UA Capacitor';
    if(/; wv\)/.test(ua)) return 'Android WebView (UA contém "; wv)")';
    try {
      if((document.referrer || '').startsWith('android-app://') && window.matchMedia('(display-mode: standalone)').matches) return 'app Android instalado (TWA)';
    } catch(e){}
    return '';
  }

  function scriptDead(){
    if(window.__adsScriptFailed) return true;
    return !!(window.__adsScriptChecked && !(window.adsbygoogle && window.adsbygoogle.loaded));
  }

  // texto curto com o motivo, ou '' se pode mostrar anúncio
  function reason(){
    if(testerOff())   return 'desligado pela chave de teste (Ads.setEnabled)';
    if(isPremium())   return 'conta Premium';
    const n = nativeReason(); if(n) return 'app nativo: ' + n;
    if(typeof ADSENSE_SLOT_HOME === 'undefined' || !ADSENSE_SLOT_HOME) return 'ADSENSE_SLOT_HOME vazio no config.js';
    if(scriptDead())  return 'script do Google bloqueado/não carregou (bloqueador, DNS privado, economia de dados ou rede)';
    return '';
  }

  function currentViewName(){ return (typeof currentView !== 'undefined' && currentView) || 'home'; }

  // ── estado visual (classes no <body>) ────────────────────────────────────
  function syncBodyClasses(){
    const b = document.body; if(!b) return;
    b.classList.toggle('ads-off', testerOff());
    b.classList.toggle('native-shell', !!nativeReason());
  }

  // ── espaços ──────────────────────────────────────────────────────────────
  // visível = ocupa espaço na tela AGORA (cobre display:none do CSS sem repetir breakpoint)
  const isRendered = el => el.getClientRects().length > 0;

  function candidateSlots(viewName){
    const out = [];
    document.querySelectorAll('.app-ad-rail .ad-google-slot[data-adsense]').forEach(s => out.push(s));
    const view = document.getElementById('view-' + viewName);
    if(view) view.querySelectorAll('.ad-google-slot[data-adsense]').forEach(s => out.push(s));
    return out.filter(slot => {
      const box = boxOf(slot);
      const hid = box.classList.contains('ad-empty');
      if(hid) box.classList.remove('ad-empty');   // mede sem a nossa própria classe de "sem anúncio"
      const shown = isRendered(slot);
      if(hid) box.classList.add('ad-empty');      // (síncrono: nada é desenhado entre os dois)
      return shown;
    });
  }

  function boxOf(slot){ return slot.closest('.ad-rail-slot, .home-hero-adslot, .mobile-ad-inline') || slot; }

  function setBox(slot, mode){            // mode: 'pending' | 'ready' | 'empty'
    const box = boxOf(slot);
    box.classList.toggle('ad-pending', mode === 'pending');
    box.classList.toggle('ad-empty',   mode === 'empty');
  }

  function clearSlot(slot){
    const st = slotState.get(slot);
    if(st && st.mo){ st.mo.disconnect(); }
    if(st && st.timer){ clearTimeout(st.timer); }
    const ins = slot.querySelector('ins.adsbygoogle'); if(ins) ins.remove();
    slotState.delete(slot);
    delete slot.dataset.adLoaded;
  }

  function request(slot){
    const prev = slotState.get(slot) || { tries: 0 };
    const st = { state: 'requested', tries: prev.tries + 1, last: Date.now() };
    slotState.set(slot, st);

    // espaço novo a cada tentativa (o Google não aceita reusar um <ins> já usado)
    slot.querySelectorAll('ins.adsbygoogle').forEach(n => n.remove());
    const fullWidth = !!slot.closest('.mobile-ad-inline') || innerWidth <= 760;
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.cssText = 'display:block;width:100%';
    ins.setAttribute('data-ad-client', ADSENSE_CLIENT);
    ins.setAttribute('data-ad-slot', ADSENSE_SLOT_HOME);
    ins.setAttribute('data-ad-format', 'auto');
    ins.setAttribute('data-full-width-responsive', fullWidth ? 'true' : 'false');
    slot.appendChild(ins);
    st.ins = ins;
    setBox(slot, 'pending');
    document.body.classList.add('ads-on');   // esconde o texto "Espaço para anúncio"
    slot.dataset.adLoaded = '1';

    const done = (state, why) => {
      st.state = state; st.why = why || '';
      if(st.timer){ clearTimeout(st.timer); st.timer = 0; }
      if(state === 'filled') setBox(slot, 'ready');
      else if(state === 'unfilled' || state === 'timeout' || state === 'error') setBox(slot, 'empty');
      log(slot.id + ' → ' + state + (why ? ' (' + why + ')' : '') + ' · ' + Math.round(slot.getBoundingClientRect().width) + 'px');
    };

    // o Google escreve data-ad-status="filled" | "unfilled" no <ins>
    st.mo = new MutationObserver(() => {
      const s = ins.getAttribute('data-ad-status');
      if(s === 'filled') done('filled');
      else if(s === 'unfilled') done('unfilled', 'Google não tinha anúncio pra esse espaço');
    });
    st.mo.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });

    // sem resposta: ou o script foi bloqueado, ou o Google demorou/recusou
    st.timer = setTimeout(() => {
      const s = ins.getAttribute('data-ad-status');
      if(s === 'filled' || ins.offsetHeight > 40){ done('filled'); return; }
      window.__adsScriptChecked = true;
      if(scriptDead()){ done('error', 'script do Google não carregou'); reportScriptDead(); }
      else done('timeout', 'Google não respondeu em ' + (FILL_TIMEOUT / 1000) + 's');
    }, FILL_TIMEOUT);

    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); log(slot.id + ' pedido (largura ' + Math.round(slot.getBoundingClientRect().width) + 'px, tentativa ' + st.tries + ')'); }
    catch(e){ done('error', 'push falhou: ' + (e && e.message)); }
  }

  function reportScriptDead(){
    if(scriptDeadReported) return;
    scriptDeadReported = true;
    console.warn('[Ads] O script do Google AdSense não carregou. Provável bloqueador de anúncios, DNS privado, economia de dados ou rede. Abra o site com ?adsdebug=1 para ver os detalhes.');
  }

  // espera o espaço ter largura de verdade (view animando, aba escondida...) antes de pedir
  function whenReady(slot, cb){
    const ready = () => slot.getBoundingClientRect().width >= MIN_WIDTH && isRendered(slot);
    if(ready()){ cb(); return; }
    const st = slotState.get(slot) || { tries: 0 };
    st.state = 'waiting'; slotState.set(slot, st);
    if(!('ResizeObserver' in window)){ setTimeout(() => { if(ready()) cb(); }, 600); return; }
    const ro = new ResizeObserver(() => { if(ready()){ ro.disconnect(); cb(); } });
    ro.observe(slot);
    // não fica observando pra sempre; libera o estado pra uma próxima troca de aba tentar de novo
    setTimeout(() => { ro.disconnect(); const c = slotState.get(slot); if(c && c.state === 'waiting') slotState.delete(slot); }, 15000);
  }

  // ── API principal: chamada a cada troca de aba (main.js → initAdsense) ───
  function init(viewName, force){
    syncBodyClasses();
    if(!document.body) return;
    const why = reason();
    if(DEBUG) log('init(' + viewName + ') ' + (why ? 'SEM anúncio: ' + why : 'ok'));
    if(why){
      // sem anúncio: tira as caixas vazias (menos no caso de "script não carregou" no 1º momento)
      return;
    }
    candidateSlots(viewName).forEach(slot => {
      const st = slotState.get(slot);
      if(st){
        if(st.state === 'filled' || st.state === 'requested' || st.state === 'waiting') return;
        // deu errado/sem anúncio antes: tenta de novo, com intervalo e limite
        if(!force && (st.tries >= MAX_TRIES || Date.now() - st.last < RETRY_AFTER)) return;
      }
      whenReady(slot, () => {
        const cur = slotState.get(slot);
        if(cur && (cur.state === 'requested' || cur.state === 'filled')) return;
        if(reason()) return;
        request(slot);
      });
    });
    if(DEBUG) renderPanel();
  }

  // ── DESLIGAR ANÚNCIOS (só para teste do criador) ─────────────────────────
  //  • No celular: abra  https://SEU-SITE/?ads=off  (volta com ?ads=on). Fica salvo neste navegador.
  //  • Logado na sua conta (CREATOR_ID): menu do perfil → "Anúncios (teste)".
  //  Só afeta o aparelho/navegador onde foi ligado — como se fosse um bloqueador seu. Não muda nada pros outros.
  function setEnabled(on){
    if(on) store.del(LS_OFF); else store.set(LS_OFF, '1');
    if(!on){
      Array.from(slotState.keys()).forEach(clearSlot);
      document.querySelectorAll('.ad-google-slot ins.adsbygoogle').forEach(n => n.remove());
      document.querySelectorAll('.ad-pending, .ad-empty').forEach(n => n.classList.remove('ad-pending', 'ad-empty'));
      document.body.classList.remove('ads-on');
    }
    syncBodyClasses();
    syncMenu();
    log('anúncios ' + (on ? 'LIGADOS' : 'DESLIGADOS') + ' pela chave de teste');
    console.info('[Ads] anúncios ' + (on ? 'ligados' : 'desligados (modo teste, só neste navegador)'));
    if(on) init(currentViewName(), true);
  }
  function toggleTest(){ setEnabled(testerOff()); }

  // item "Anúncios (teste)" do menu do perfil: só aparece na conta do criador
  function syncMenu(){
    const item = document.getElementById('ads-test-item'); if(!item) return;
    const isCreator = typeof CREATOR_ID !== 'undefined' && CREATOR_ID && window._uid === CREATOR_ID;
    item.style.display = isCreator ? '' : 'none';
    const lbl = document.getElementById('ads-test-label');
    if(lbl) lbl.textContent = testerOff() ? 'Anúncios (teste): desligados' : 'Anúncios (teste): ligados';
  }

  // ?ads=off / ?ads=on — salva a escolha e tira o parâmetro da barra de endereço
  function readUrlSwitch(){
    try {
      const u = new URL(location.href);
      const v = (u.searchParams.get('ads') || '').toLowerCase();
      if(v === 'off' || v === 'on'){
        if(v === 'off') store.set(LS_OFF, '1'); else store.del(LS_OFF);
        u.searchParams.delete('ads');
        history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash);
      }
    } catch(e){}
  }

  // ── detecta falha do script do Google logo no começo (não espera o 1º pedido) ──
  function watchScript(){
    const check = () => { window.__adsScriptChecked = true; if(scriptDead()){ reportScriptDead(); log('script do Google não carregou'); } else if(DEBUG) log('script do Google carregado'); };
    if(document.readyState === 'complete') setTimeout(check, 4000);
    else window.addEventListener('load', () => setTimeout(check, 4000));
  }

  readUrlSwitch();
  const start = () => { syncBodyClasses(); syncMenu(); if(DEBUG){ renderPanel(); log('módulo de anúncios iniciado'); } };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  watchScript();

  window.Ads = { init, reason, isEnabled: () => !testerOff(), setEnabled, toggleTest, syncMenu, debugPanel: renderPanel };
  window.initAdsense = init;      // nome antigo, usado pelo main.js
})();
