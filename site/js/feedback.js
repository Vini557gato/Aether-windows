// ═══════════════════════════════════════════
// FEEDBACK — botão flutuante + botões pequenos espalhados pelo app.
// Cada envio vira um e-mail (EmailJS) e, se a tabela `feedback` existir no
// Supabase (ver engagement.sql), também fica salvo lá como cópia de segurança.
// O texto traz o contexto automático (tela, versão, aparelho) pra facilitar o conserto.
// ═══════════════════════════════════════════
(function(){
'use strict';

const OWNER_EMAIL = 'vinigt0012@gmail.com';
const EMAILJS_SERVICE = 'service_42j53a6';
const EMAILJS_TEMPLATE = 'template_z4eu9l8';  // template de boas-vindas (reserva, caso o de feedback ainda não exista)
// Template DEDICADO de feedback (ver emailjs-feedback-template.html): crie no painel do EmailJS e cole o ID aqui,
// por exemplo 'template_abc123'. Enquanto estiver vazio, o envio usa o template de boas-vindas acima.
const EMAILJS_TEMPLATE_FEEDBACK = '';
const COOLDOWN_MS = 20 * 1000;
const MAX_PER_HOUR = 6;
const LS_KEY = 'aether_feedback_log';

const AREAS = [
  ['geral','Geral / outro'], ['home','Início'], ['metas','Metas do dia'], ['ranking','Ranking'], ['mercado','Mercado'],
  ['portfolio','Portfólio'], ['historico','Histórico'], ['dashboard','Dashboard'], ['estrategias','Estratégias / robô'],
  ['grafico','Gráfico de patrimônio'], ['conta','Conta / login'], ['desempenho','Desempenho e conquistas'],
];
const TYPES = [
  ['problema','Problema', '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'],
  ['sugestao','Sugestão', '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>'],
  ['elogio','O que funciona', '<path d="M5 12.5l4.5 4.5L19 7"/>'],
];
const svg = (p, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const MSG_ICON = '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/>';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = id => document.getElementById(id);

let type = 'problema', sending = false;

function viewToArea(){
  const v = (typeof currentView !== 'undefined') ? currentView : 'home';
  return ({ home:'home', market:'mercado', dashboard:'dashboard', portfolio:'portfolio', history:'historico', ranking:'ranking' })[v] || 'geral';
}

function build(){
  if($('fb-launcher')) return;
  const l = document.createElement('button');
  l.id = 'fb-launcher'; l.className = 'fb-launcher'; l.type = 'button';
  l.setAttribute('aria-label', 'Enviar feedback');
  l.innerHTML = svg(MSG_ICON, 16) + '<span>Feedback</span>';
  l.onclick = () => open();
  document.body.appendChild(l);

  const o = document.createElement('div');
  o.id = 'fb-overlay'; o.className = 'fb-overlay';
  o.onclick = e => { if(e.target === o) close(); };
  o.innerHTML = `
    <div class="fb-modal" role="dialog" aria-modal="true" aria-labelledby="fb-title">
      <button class="fb-x" type="button" aria-label="Fechar" onclick="Feedback.close()">${svg('<path d="M6 6l12 12M18 6L6 18"/>', 14)}</button>
      <div id="fb-form">
        <h3 id="fb-title">Enviar feedback</h3>
        <p class="fb-sub">Conte o que encontrou ou o que melhorar. Cada mensagem é lida.</p>
        <div class="fb-types" id="fb-types">${TYPES.map(t => `<button type="button" data-t="${t[0]}" onclick="Feedback.setType('${t[0]}')">${svg(t[2], 15)}<span>${t[1]}</span></button>`).join('')}</div>
        <label class="fb-l" for="fb-area">Sobre qual parte?</label>
        <select id="fb-area">${AREAS.map(a => `<option value="${a[0]}">${a[1]}</option>`).join('')}</select>
        <label class="fb-l" for="fb-text">O que aconteceu ou o que você sugere?</label>
        <textarea id="fb-text" maxlength="1500" rows="5" placeholder="Descreva com o máximo de detalhe. Se for um problema: o que você fez, o que esperava e o que aconteceu."></textarea>
        <div class="fb-count"><span id="fb-n">0</span>/1500</div>
        <input type="text" id="fb-hp" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0;height:0">
        <label class="fb-check" id="fb-contact-row"><input type="checkbox" id="fb-contact"><span>Podem responder por e-mail (<b id="fb-email"></b>)</span></label>
        <div class="fb-err" id="fb-err"></div>
        <button class="btn-main fb-send" id="fb-send" type="button" onclick="Feedback.send()">Enviar feedback</button>
      </div>
      <div id="fb-done" style="display:none">
        <div class="fb-done-ic">${svg('<path d="M5 12.5l4.5 4.5L19 7"/>', 26)}</div>
        <h3>Feedback enviado</h3>
        <p class="fb-sub">Obrigado. Sua mensagem chegou e será analisada.</p>
        <button class="btn-ghost fb-send" type="button" onclick="Feedback.close()">Fechar</button>
      </div>
    </div>`;
  document.body.appendChild(o);
  $('fb-text').addEventListener('input', e => { $('fb-n').textContent = e.target.value.length; $('fb-err').textContent = ''; });
  document.addEventListener('keydown', e => { if(e.key === 'Escape') close(); });
}

function setType(t){
  type = t;
  document.querySelectorAll('#fb-types button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
}

function open(area){
  build();
  $('fb-form').style.display = ''; $('fb-done').style.display = 'none';
  $('fb-err').textContent = ''; $('fb-text').value = ''; $('fb-n').textContent = '0';
  $('fb-area').value = AREAS.some(a => a[0] === area) ? area : viewToArea();
  setType(type === 'problema' || type === 'sugestao' || type === 'elogio' ? type : 'problema');
  const logged = !!window._loggedIn && !!window._currentEmail;
  $('fb-contact-row').style.display = logged ? '' : 'none';
  $('fb-email').textContent = window._currentEmail || '';
  $('fb-contact').checked = false;
  $('fb-overlay').classList.add('open');
  setTimeout(() => $('fb-text').focus(), 200);
}
function close(){ const o = $('fb-overlay'); if(o) o.classList.remove('open'); }

function readLog(){ try { return (JSON.parse(localStorage.getItem(LS_KEY) || '[]') || []).filter(t => Date.now() - t < 3600000); } catch(e){ return []; } }
function pushLog(){ try { const l = readLog(); l.push(Date.now()); localStorage.setItem(LS_KEY, JSON.stringify(l)); } catch(e){} }

function context(){
  const nav = navigator.userAgent || '';
  return {
    versao: (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '?'),
    tela: (typeof currentView !== 'undefined' ? currentView : '?'),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    aparelho: nav.slice(0, 160),
    logado: !!window._loggedIn,
    usuario: window._loggedIn ? `${window._currentName || ''} (${window._uid || ''})` : 'visitante',
  };
}

async function send(){
  if(sending) return;
  const err = $('fb-err'), text = $('fb-text').value.trim(), area = $('fb-area').value;
  err.textContent = '';
  if($('fb-hp').value) { close(); return; }                       // robô preencheu o campo escondido
  if(text.length < 10){ err.textContent = 'Escreva um pouco mais (mínimo de 10 caracteres).'; return; }
  const log = readLog();
  if(log.length && Date.now() - log[log.length - 1] < COOLDOWN_MS){ err.textContent = 'Aguarde alguns segundos antes de enviar outro.'; return; }
  if(log.length >= MAX_PER_HOUR){ err.textContent = 'Limite de envios por hora atingido. Tente mais tarde.'; return; }

  sending = true;
  const btn = $('fb-send'); btn.disabled = true; btn.textContent = 'Enviando…';
  const ctx = context();
  const typeLabel = (TYPES.find(t => t[0] === type) || [])[1] || type;
  const areaLabel = (AREAS.find(a => a[0] === area) || [])[1] || area;
  const contact = $('fb-contact').checked && window._currentEmail ? window._currentEmail : '';
  const now = new Date();
  const message = [
    `Tipo: ${typeLabel}`, `Área: ${areaLabel}`, '', text, '', '— Contexto —',
    `Versão: ${ctx.versao}`, `Tela aberta: ${ctx.tela}`, `Janela: ${ctx.viewport}`, `Usuário: ${ctx.usuario}`,
    `Responder por e-mail: ${contact || 'não autorizado'}`, `Aparelho: ${ctx.aparelho}`,
  ].join('\n');

  let ok = false;
  try {
    await emailjs.send(EMAILJS_SERVICE, EMAILJS_TEMPLATE_FEEDBACK || EMAILJS_TEMPLATE, {
      to_email: OWNER_EMAIL, to_name: 'Vinícius', reply_to: contact || OWNER_EMAIL,
      date: now.toLocaleDateString('pt-BR'), time: now.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' }), balance: '—',
      subject: `[Feedback AetherTrade] ${typeLabel} · ${areaLabel}`, message,
      // campos usados pelo template dedicado de feedback
      fb_type: typeLabel, fb_area: areaLabel, fb_text: text, fb_user: ctx.usuario, fb_version: ctx.versao,
      fb_screen: ctx.tela, fb_viewport: ctx.viewport, fb_device: ctx.aparelho, fb_contact: contact || 'não autorizado',
    });
    ok = true;
  } catch(e){ console.warn('[Feedback] e-mail falhou:', e); }

  if(window._uid && typeof _supabase !== 'undefined'){                 // cópia de segurança (best-effort)
    try {
      const r = await _supabase.from('feedback').insert({ user_id: window._uid, type, area, message: text, contact_email: contact || null, context: ctx });
      if(!r.error) ok = true;
    } catch(e){}
  }

  sending = false; btn.disabled = false; btn.textContent = 'Enviar feedback';
  if(!ok){ err.textContent = 'Não foi possível enviar agora. Verifique a conexão e tente de novo.'; return; }
  pushLog();
  $('fb-form').style.display = 'none'; $('fb-done').style.display = '';
}

// botão pequeno para colocar em cabeçalhos de cards: Feedback.mini('ranking')
function mini(area, label){
  return `<button class="fb-mini" type="button" title="Enviar feedback sobre ${esc(label || 'esta parte')}" aria-label="Enviar feedback sobre ${esc(label || 'esta parte')}" onclick="event.stopPropagation();Feedback.open('${esc(area)}')">${svg(MSG_ICON, 12)}</button>`;
}

window.Feedback = { open, close, send, setType, mini };
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
