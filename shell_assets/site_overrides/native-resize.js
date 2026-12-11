/* ============================================================
   AetherTrade Desktop Shell (PyQt6) — resize sem margem reservada
   ------------------------------------------------------------
   Em vez de reservar uma faixa de pixels visível só pra "pegar" o
   mouse na borda da janela pra redimensionar, essa detecção acontece
   AQUI, sobre o próprio conteúdo já renderizado (zero espaço extra).
   Quando detecta o mouse perto de uma borda e o usuário clica, chama
   o Python (via QWebChannel) UMA VEZ só pra pedir que o Windows
   assuma o redimensionar nativamente -- depois disso é o próprio
   sistema operacional quem cuida do arrasto, sem nenhuma chamada
   repetida da nossa parte (mesmo padrão seguro que já usamos pros
   botões de fechar/maximizar).

   Só cobre laterais e embaixo -- o topo e os cantos superiores já são
   cobertos pela barra de título nativa (widget Qt normal, sem esse
   problema de espaço). Só faz sentido dentro do shell desktop: em
   qualquer outro contexto (navegador normal, PWA) o QWebChannel não
   existe e este script não faz nada.
   ============================================================ */
(function () {
  "use strict";

  if (typeof qt === "undefined" || !qt.webChannelTransport) return;

  var MARGIN = 6; // precisa bater com RESIZE_MARGIN no main.py
  // Só a barra de navegação de baixo é excluída -- ela é o único
  // elemento que realmente encosta na borda da tela. Uma exclusão
  // genérica por "qualquer elemento clicável" (via .closest()) sobe a
  // árvore do DOM inteira e acaba bloqueando áreas grandes demais
  // (qualquer card/lista clicável que encoste na borda), sobrando só
  // uma fresta mínima pro resize funcionar.
  var BOTTOM_NAV_SELECTOR = ".bottom-nav, #bottom-nav";

  function edgeAt(x, y, w, h, target) {
    var left = x <= MARGIN, right = x >= w - MARGIN;
    var bottom = y >= h - MARGIN;

    // A barra de baixo cobre a largura toda bem na borda inferior --
    // sem essa checagem, resize e clique nos itens dela brigam o tempo
    // todo. Só desativa o "bottom"/cantos inferiores, não os lados.
    if (bottom && target && target.closest && target.closest(BOTTOM_NAV_SELECTOR)) {
      bottom = false;
    }

    if (bottom && left) return "sw";
    if (bottom && right) return "se";
    if (left) return "w";
    if (right) return "e";
    if (bottom) return "s";
    return null;
  }

  new QWebChannel(qt.webChannelTransport, function (channel) {
    var bridge = channel.objects.resizeBridge;
    if (!bridge) return;
    window.aetherCursorBridge = bridge;

    var lastEdge = null; // só troca o cursor quando o estado muda de verdade
    var lastCursor = null;

    function setNativeCursor(cursor) {
      if (cursor === lastCursor) return;
      lastCursor = cursor;
      bridge.set_cursor_type(cursor);
    }

    document.addEventListener("mousemove", function (e) {
      if (e.buttons !== 0) return; // já arrastando algo -- não mexe no cursor
      var edge = edgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight, e.target);
      if (edge !== lastEdge) lastEdge = edge;
      if (edge) {
        setNativeCursor(edge === "w" || edge === "e" ? "ew-resize" :
          edge === "s" ? "ns-resize" : edge === "sw" ? "nesw-resize" : "nwse-resize");
        return;
      }
      // Mantém o cursor visual do documento sob controle do Qt.
      document.body.style.cursor = "";
      var cursor = getComputedStyle(e.target).cursor;
      if (cursor === "pointer") setNativeCursor("pointer");
      else if (cursor === "text") setNativeCursor("text");
      else if (cursor === "ew-resize" || cursor === "col-resize") setNativeCursor("ew-resize");
      else if (cursor === "ns-resize" || cursor === "row-resize") setNativeCursor("ns-resize");
      else if (cursor === "nesw-resize" || cursor === "sw-resize") setNativeCursor("nesw-resize");
      else if (cursor === "nwse-resize" || cursor === "se-resize") setNativeCursor("nwse-resize");
      else if (cursor === "move" || cursor === "grab" || cursor === "grabbing") setNativeCursor("move");
      else if (cursor === "progress" || cursor === "wait") setNativeCursor("progress");
      else setNativeCursor("default");
    });

    document.addEventListener("mousedown", function (e) {
      if (e.button !== 0) return;
      var edge = edgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight, e.target);
      if (edge) {
        e.preventDefault();
        bridge.start_resize(edge);
      }
    });

    // Se o mouse sair da janela (ex: arrastou rápido demais) o cursor
    // customizado do resize não deve ficar "grudado".
    document.addEventListener("mouseleave", function () {
      lastEdge = null;
      setNativeCursor("default");
      document.body.style.cursor = "";
    });
  });
})();
