/* Experience dedicated to the Windows shell. Never loaded by the public site. */
(function () {
  if (window.location.protocol !== 'file:') return;

  function mountDesktopEntry() {
    const landing = document.getElementById('landing');
    if (!landing) return;
    landing.classList.add('desktop-entry');
    landing.innerHTML = `
      <main class="desktop-entry-panel">
        <div class="desktop-entry-copy">
          <div class="desktop-entry-eyebrow"><span></span> AETHER.TRADE · WINDOWS</div>
          <h1>Seu espaço para<br><em>simular e aprender.</em></h1>
          <p>Acompanhe o mercado, teste estratégias e ganhe confiança com uma carteira totalmente virtual.</p>
          <div class="desktop-entry-highlights">
            <span>Mercado ao vivo</span>
            <span>Carteira simulada</span>
            <span>Dados sincronizados</span>
          </div>
        </div>
        <section class="desktop-entry-card" aria-label="Acesso à conta">
          <div class="desktop-entry-card-kicker">SEU ESPAÇO</div>
          <h2>Entre na sua conta</h2>
          <p>Entre com sua conta Aether.Trade para continuar de onde parou.</p>
          <button class="btn-main desktop-entry-login" onclick="openAuth('login')">Entrar na conta <span aria-hidden="true">→</span></button>
          <button class="btn-ghost desktop-entry-register" onclick="openAuth('register')">Criar uma conta</button>
          <div class="desktop-entry-secure">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5 16 5v4.4c0 3.7-2.5 6.3-6 8.1-3.5-1.8-6-4.4-6-8.1V5l6-2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m7.5 9.9 1.7 1.7 3.5-3.7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Acesso protegido por Google, GitHub ou e-mail</span>
          </div>
        </section>
      </main>`;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountDesktopEntry, { once: true });
  } else {
    mountDesktopEntry();
  }
})();
