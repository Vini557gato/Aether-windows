// ═══════════════════════════════════════════════════════════════════════
//  AETHER PREMIUM
//
//  Regra de ouro do produto: Premium NUNCA dá vantagem de rentabilidade,
//  ranking ou velocidade de pontos/metas. Só remove anúncios, libera
//  cosméticos e ferramentas extras (sandbox, relatórios…).
//
//  Fonte da verdade: profiles.premium_until (ver supabase/premium.sql).
//  O navegador só LÊ essa coluna — quem escreve é o backend de pagamento.
//  Tudo aqui é conveniência de interface; nada de sensível depende só do
//  front-end.
//
//  API pública (window.Premium):
//    isActive()            → true se o plano está ativo agora
//    setFromProfile(row)   → chamado no login (js/auth.js)
//    reset()               → chamado no logout
//    openModal(motivo)     → abre o popup de planos
//    require(motivo)       → true se Premium; senão abre o popup e retorna false
// ═══════════════════════════════════════════════════════════════════════

// ── CONFIGURAÇÃO (edite aqui) ───────────────────────────────────────────
const PREMIUM_CONFIG = {
  // ⚠️ PREÇOS PLACEHOLDER — defina os valores reais antes de publicar.
  plans: {
    monthly: { label: 'Mensal', price: 'R$ 9,90',  per: '/mês', note: '' },
    yearly:  { label: 'Anual',  price: 'R$ 89,90', per: '/ano', note: 'economize ~25%' },
  },
  // Link de pagamento de cada plano (Stripe Payment Link, Mercado Pago,
  // Asaas, Kiwify…). Vazio = botão mostra "em breve" e nada é cobrado.
  // O site acrescenta ?client_reference_id=<uid>&prefilled_email=<email>
  // (formato do Stripe) — o webhook do provedor usa isso pra saber quem
  // pagou e chama public.grant_premium(uid, dias).
  checkoutUrl: { monthly: '', yearly: '' },
  // Link do portal de assinatura (cancelar/trocar cartão). Opcional.
  manageUrl: '',
};

// Cores exclusivas (paleta extra no seletor de cor personalizada)
const PREMIUM_COLOR_PRESETS = ['#f5c542', '#ff6b9d', '#9b5cff', '#2ee6d6', '#ff7849', '#a3e635', '#38bdf8', '#e879f9'];

// Recursos listados no popup. status: 'now' (já funciona) | 'soon' (em breve)
const PREMIUM_FEATURES = [
  { name: 'Sem anúncios',                     free: 'Com anúncios', pro: 'Nenhum',   status: 'now'  },
  { name: 'Cores exclusivas do app',          free: '—',            pro: 'Incluído', status: 'now'  },
  { name: 'Selo de apoiador',                 free: '—',            pro: 'Incluído', status: 'now'  },
  { name: 'Sandbox com dados manipuláveis',   free: '—',            pro: 'Incluído', status: 'now'  },
  { name: 'Relatórios avançados + exportação',free: '—',            pro: 'Incluído', status: 'now'  },
  { name: 'Alertas de preço',                 free: '—',            pro: 'Incluído', status: 'soon' },
];

const Premium = (function(){
  const DEV_KEY = 'aether-dev-premium';
  const S = { until: null, plan: null, loaded: false, picked: 'yearly' };

  const isLocal = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
  function devOn(){ try { return isLocal() && localStorage.getItem(DEV_KEY) === '1'; } catch(e){ return false; } }

  function isActive(){
    if(devOn()) return true;
    return !!(S.until && S.until.getTime() > Date.now());
  }
  const isPremiumColor = hex => PREMIUM_COLOR_PRESETS.includes((hex || '').toLowerCase());

  function fmtDate(d){ return d.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit', year:'numeric' }); }
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const LOCK  = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

  // ── estado da interface ───────────────────────────────────────────────
  function apply(){
    const on = isActive();
    document.body.classList.toggle('is-premium', on);

    // se perdeu o Premium, volta ao verde padrão caso estivesse numa cor exclusiva
    if(S.loaded && !on && typeof currentCustomColor !== 'undefined' && isPremiumColor(currentCustomColor)){
      currentCustomColor = '#00e57a';
      if(typeof applyAccentState === 'function') applyAccentState();
    }

    // remove anúncios já carregados (caso o plano tenha sido ativado com o app aberto)
    if(on) document.querySelectorAll('.ad-google-slot ins.adsbygoogle').forEach(el => el.remove());

    const pill = $('prem-pill'); if(pill) pill.style.display = on ? '' : 'none';
    const lbl  = $('prem-menu-label'); if(lbl) lbl.textContent = on ? 'Meu plano Premium' : 'Aether Premium';
    document.querySelectorAll('.prem-swatch').forEach(b => b.classList.toggle('locked', !on));
    renderModal();
  }

  function setFromProfile(row){
    S.until = row && row.premium_until ? new Date(row.premium_until) : null;
    S.plan  = row ? (row.premium_plan || null) : null;
    S.loaded = true;
    apply();
  }
  function reset(){ S.until = null; S.plan = null; S.loaded = false; apply(); }

  // ── cores exclusivas ──────────────────────────────────────────────────
  function buildPremiumSwatches(){
    const wrap = $('premium-swatches');
    if(!wrap || wrap.children.length) return;
    PREMIUM_COLOR_PRESETS.forEach(hex => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'custom-swatch prem-swatch locked';
      b.dataset.color = hex;
      b.style.background = hex;
      b.title = 'Cor exclusiva Premium';
      b.innerHTML = `<span class="prem-swatch-lock">${LOCK}</span>`;
      b.onclick = () => {
        if(!require('palette')) return;
        if(typeof customColorEnabled !== 'undefined' && !customColorEnabled && typeof toggleCustomColor === 'function') toggleCustomColor(true);
        selectCustomColor(hex);
      };
      wrap.appendChild(b);
    });
  }

  // ── popup de planos ───────────────────────────────────────────────────
  const REASONS = {
    palette: 'Essa cor é exclusiva do Premium.',
    ads:     'Quer navegar sem anúncios?',
    sandbox: 'O Sandbox é exclusivo do Premium.',
    report:  'O Relatório avançado é exclusivo do Premium.',
  };

  function renderModal(){
    const box = $('prem-body'); if(!box) return;
    const on = isActive();
    const reason = S.reason && !on ? `<div class="prem-reason">${esc(REASONS[S.reason] || '')}</div>` : '';

    const rows = PREMIUM_FEATURES.map(f => `
      <div class="prem-row">
        <div class="prem-row-name">${esc(f.name)}${f.status === 'soon' ? '<span class="prem-soon">em breve</span>' : ''}</div>
        <div class="prem-row-free">${esc(f.free)}</div>
        <div class="prem-row-pro">${CHECK}<span>${esc(f.pro)}</span></div>
      </div>`).join('');

    const table = `
      <div class="prem-table">
        <div class="prem-row prem-row-head"><div></div><div>Grátis</div><div class="prem-head-pro">Premium</div></div>
        ${rows}
      </div>
      <p class="prem-fair">Justo com todo mundo: o Premium <b>não dá vantagem</b> em rentabilidade, ranking nem pontos. Simulador, ranking, metas diárias e estratégias continuam completos no plano grátis.</p>`;

    if(on){
      const until = S.until ? `Ativo até <b>${fmtDate(S.until)}</b>.` : (devOn() ? 'Modo de desenvolvimento (só neste computador).' : '');
      const manage = PREMIUM_CONFIG.manageUrl ? `<a class="prem-cta ghost" href="${esc(PREMIUM_CONFIG.manageUrl)}" target="_blank" rel="noopener">Gerenciar assinatura</a>` : '';
      box.innerHTML = `
        <div class="prem-active">${CHECK}<div><b>Você é Premium. Obrigado por apoiar o Aether!</b><span>${until}</span></div></div>
        ${table}
        <div class="prem-actions">${manage}<button class="prem-cta ghost" onclick="Premium.closeModal()">Fechar</button></div>
        ${devControls()}`;
      return;
    }

    const plans = Object.entries(PREMIUM_CONFIG.plans).map(([key, p]) => `
      <button type="button" class="prem-plan${S.picked === key ? ' on' : ''}" onclick="Premium.pick('${key}')">
        <span class="prem-plan-label">${esc(p.label)}${p.note ? `<i>${esc(p.note)}</i>` : ''}</span>
        <span class="prem-plan-price">${esc(p.price)}<small>${esc(p.per)}</small></span>
      </button>`).join('');

    const hasCheckout = !!PREMIUM_CONFIG.checkoutUrl[S.picked];
    box.innerHTML = `
      ${reason}
      <div class="prem-plans">${plans}</div>
      <button class="prem-cta" onclick="Premium.checkout()">${hasCheckout ? 'Assinar o Premium' : 'Assinaturas em breve'}</button>
      ${table}
      ${devControls()}`;
  }

  function devControls(){
    if(!isLocal()) return '';
    return `<button class="prem-dev" onclick="Premium.devToggle()">🛠 Dev (só localhost): ${devOn() ? 'desligar' : 'ligar'} Premium neste navegador</button>`;
  }

  function pick(key){ S.picked = key; renderModal(); }

  function checkout(){
    const base = PREMIUM_CONFIG.checkoutUrl[S.picked];
    if(!base){
      notify('As assinaturas ainda não estão abertas. Em breve!');
      return;
    }
    if(!window._loggedIn){ closeModal(); if(typeof openAuth === 'function') openAuth('login'); return; }
    let url;
    try {
      const u = new URL(base);
      u.searchParams.set('client_reference_id', window._uid || '');
      if(window._currentEmail) u.searchParams.set('prefilled_email', window._currentEmail);
      url = u.toString();
    } catch(e){ notify('Link de pagamento inválido.'); return; }
    window.open(url, '_blank', 'noopener');
  }

  function notify(msg){
    if(window.Engage && typeof toast === 'function'){ try { toast(msg); return; } catch(e){} }
    const el = $('prem-note'); if(el){ el.textContent = msg; el.style.display = ''; }
  }

  function openModal(reason){
    S.reason = reason || null;
    const n = $('prem-note'); if(n) n.style.display = 'none';
    renderModal();
    $('prem-overlay')?.classList.add('open');
    document.addEventListener('keydown', onKey);
  }
  function closeModal(){
    $('prem-overlay')?.classList.remove('open');
    document.removeEventListener('keydown', onKey);
  }
  function bgClose(e){ if(e.target === $('prem-overlay')) closeModal(); }
  function onKey(e){ if(e.key === 'Escape') closeModal(); }

  function require(reason){
    if(isActive()) return true;
    openModal(reason);
    return false;
  }

  function devToggle(){
    if(!isLocal()) return;
    try { localStorage.setItem(DEV_KEY, devOn() ? '0' : '1'); } catch(e){}
    apply();
  }

  document.addEventListener('DOMContentLoaded', () => { buildPremiumSwatches(); apply(); });
  if(document.readyState !== 'loading'){ buildPremiumSwatches(); apply(); }

  return { isActive, isPremiumColor, setFromProfile, reset, openModal, closeModal, bgClose, require, pick, checkout, devToggle };
})();
window.Premium = Premium;
