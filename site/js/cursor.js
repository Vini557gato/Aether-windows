// ═══════════════════════════════════════════════════════════════════════
// O site usa os cursores padrão do navegador. O shell desktop substitui o
// estado de carregamento pelo cursor animado nativo do Qt via QWebChannel.
function setBusyCursor(active){
  if(window.qt?.webChannelTransport && window.aetherCursorBridge){
    window.aetherCursorBridge.set_busy_cursor(!!active);
    return;
  }
  document.body.style.cursor = active ? 'progress' : '';
}

window.setBusyCursor = setBusyCursor;
