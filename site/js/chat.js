// ═══════════════════════════════════════════
// CHAT COM A EMPRESA (mensagens reais, persistidas no Supabase)
// Tabela: chat_messages (user_id, symbol, sender, content, created_at)
// ═══════════════════════════════════════════
let chatSymbol = null;
let chatPolling = null;

const COMPANY_AUTOREPLIES = [
  'Obrigado pelo contato! Nossa equipe de relação com investidores já recebeu sua mensagem.',
  'Boa pergunta — vamos verificar os dados mais recentes e te respondemos em breve.',
  'Você pode acompanhar nossos resultados na aba Mercado, dentro do simulador.',
  'Lembrando que este é um ambiente de simulação: nenhuma informação aqui constitui recomendação de investimento real.',
];

function openChatFor(symbol){
  if(!window._loggedIn){ openAuth('login'); return; }
  chatSymbol = symbol;
  const asset = ASSET_CATALOG.find(a => a.symbol === symbol);
  document.getElementById('chat-company-avatar').textContent = symbol.slice(0,2);
  document.getElementById('chat-company-avatar').style.background = assetColor(symbol);
  document.getElementById('chat-company-name').textContent = asset?.name || symbol;
  document.getElementById('chat-input-row').style.display = 'flex';
  openChatBox();
  loadChatMessages();
}

function openChatBox(){
  document.getElementById('chat-box').classList.add('open');
  document.getElementById('chat-launcher').style.display = 'none';
}
function toggleChat(){
  const box = document.getElementById('chat-box');
  const isOpen = box.classList.contains('open');
  box.classList.toggle('open', !isOpen);
  document.getElementById('chat-launcher').style.display = isOpen ? 'flex' : 'none';
}

async function loadChatMessages(){
  const body = document.getElementById('chat-box-body');
  body.innerHTML = '<div class="chat-empty"><p>Carregando conversa…</p></div>';
  let rows = [];
  if(window._uid){
    try {
      const { data } = await _supabase.from('chat_messages').select('sender, content, created_at')
        .eq('user_id', window._uid).eq('symbol', chatSymbol).order('created_at', { ascending: true });
      rows = data || [];
    } catch(e) { /* tabela pode não existir ainda */ }
  }
  renderChatMessages(rows);
}

function renderChatMessages(rows){
  const body = document.getElementById('chat-box-body');
  if(rows.length === 0){
    const asset = ASSET_CATALOG.find(a => a.symbol === chatSymbol);
    body.innerHTML = `<div class="chat-empty"><p>Esta é o início da sua conversa com ${asset?.name || chatSymbol}. Pergunte algo sobre o ativo!</p></div>`;
    return;
  }
  body.innerHTML = rows.map(m => `
    <div class="chat-msg ${m.sender === 'user' ? 'user' : 'company'}">
      ${escapeHtml(m.content)}
      <span class="chat-msg-time">${new Date(m.created_at).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' })}</span>
    </div>`).join('');
  body.scrollTop = body.scrollHeight;
}

function escapeHtml(s){
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

async function sendChatMessage(){
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if(!text || !chatSymbol) return;
  input.value = '';

  const userMsg = { sender: 'user', content: text, created_at: new Date().toISOString() };
  appendChatMessage(userMsg);

  if(window._uid){
    try { await _supabase.from('chat_messages').insert({ user_id: window._uid, symbol: chatSymbol, sender: 'user', content: text }); } catch(e) {}
  }

  // resposta automática simples simulando a empresa (sem IA real, só placeholder)
  setTimeout(async () => {
    const reply = COMPANY_AUTOREPLIES[Math.floor(Math.random() * COMPANY_AUTOREPLIES.length)];
    const companyMsg = { sender: 'company', content: reply, created_at: new Date().toISOString() };
    appendChatMessage(companyMsg);
    if(window._uid){
      try { await _supabase.from('chat_messages').insert({ user_id: window._uid, symbol: chatSymbol, sender: 'company', content: reply }); } catch(e) {}
    }
  }, 900 + Math.random() * 700);
}

function appendChatMessage(m){
  const body = document.getElementById('chat-box-body');
  const empty = document.getElementById('chat-empty');
  if(empty) empty.remove();
  const div = document.createElement('div');
  div.className = 'chat-msg ' + (m.sender === 'user' ? 'user' : 'company');
  div.innerHTML = `${escapeHtml(m.content)}<span class="chat-msg-time">${new Date(m.created_at).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' })}</span>`;
  body.appendChild(div);
  body.scrollTop = body.scrollHeight;
}
