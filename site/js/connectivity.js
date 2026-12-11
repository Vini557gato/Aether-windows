/* ============================================================
   AetherTrade — Detecção de conexão
   Mostra offline.html sempre que a internet cair, seja na abertura
   do app ou durante o uso. Funciona tanto na versão web quanto no
   shell desktop (que carrega os arquivos via file://, onde o service
   worker do PWA não tem efeito nenhum).

   navigator.onLine sozinho não é confiável -- ele só diz se a
   interface de rede está ativa, não se a internet está funcionando
   de verdade (ex: conectado no Wi-Fi mas sem sinal do roteador pra
   fora). Por isso confirmamos com uma requisição real, leve e com
   timeout curto, antes de decidir que está offline.
   ============================================================ */
(function () {
  "use strict";

  var OFFLINE_PAGE = "offline.html";
  var PING_URL = "https://www.gstatic.com/generate_204";
  var PING_TIMEOUT_MS = 4000;
  var CHECK_INTERVAL_MS = 15000;
  var RETURN_KEY = "aether_return_to";

  function onOfflinePage() {
    return location.pathname.replace(/\\/g, "/").split("/").pop() === OFFLINE_PAGE;
  }

  function goOffline() {
    if (onOfflinePage()) return;
    try {
      sessionStorage.setItem(RETURN_KEY, location.href);
    } catch (e) {
      /* sessionStorage pode falhar em alguns contextos file:// restritos -- sem problema, offline.html cai para index.html */
    }
    location.href = OFFLINE_PAGE;
  }

  function checkConnectivity(callback) {
    if (navigator.onLine === false) {
      callback(false);
      return;
    }
    if (typeof fetch !== "function" || typeof AbortController === "undefined") {
      // Ambiente sem fetch/AbortController: confia só no navigator.onLine
      callback(navigator.onLine !== false);
      return;
    }
    var controller = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      controller.abort();
    }, PING_TIMEOUT_MS);

    fetch(PING_URL, { mode: "no-cors", cache: "no-store", signal: controller.signal })
      .then(function () {
        clearTimeout(timer);
        callback(true);
      })
      .catch(function () {
        clearTimeout(timer);
        callback(false);
      });
  }

  function checkAndReact() {
    checkConnectivity(function (online) {
      if (!online) goOffline();
    });
  }

  window.addEventListener("offline", goOffline);
  window.addEventListener("online", checkAndReact); // confirma de verdade antes de confiar no evento

  if (!onOfflinePage()) {
    checkAndReact();
    setInterval(checkAndReact, CHECK_INTERVAL_MS);
  }

  // Exposto pro offline.html usar no botão "Tentar novamente"
  window.__aetherCheckConnectivity = checkConnectivity;
  window.__aetherReturnKey = RETURN_KEY;
})();
