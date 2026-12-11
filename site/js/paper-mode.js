// ═══════════════════════════════════════════
// MODO PAPEL — easter egg escondido em Configurações > Aparência.
// Fluxo: "1234" na 1ª vez liga o tema só nesta sessão (some ao recarregar),
// mas grava uma pista em localStorage. Só depois que o site reinicia de
// verdade (nova sessão) o botão passa a pedir "de novo" — digitar "1234"
// nessa segunda sessão confirma e vira conquista permanente (salva em
// profiles.settings, igual tema/cor personalizada), virando um toggle
// livre sem senha dali pra frente.
// ═══════════════════════════════════════════
const PAPER_MODE_PASSWORD = '1234';
const PAPER_MODE_LS_KEY = 'aether-paper-attempted';

let paperModeUnlocked = false;  // conquista permanente (persistida no Supabase)
let paperModeEnabled  = false;  // Modo Papel ligado agora
let paperModeTempStage = false; // true só depois de reiniciar o site, uma vez já ter acertado antes

// restaura, ao carregar a página, se numa sessão ANTERIOR o usuário já
// tinha acertado a senha uma vez — é isso que faz o "de novo" só aparecer
// depois de reiniciar o site, nunca no mesmo carregamento
(function(){
  try{
    if(localStorage.getItem(PAPER_MODE_LS_KEY) === '1') paperModeTempStage = true;
  }catch(e){}
})();

function applyPaperMode(on){
  document.body.classList.toggle('paper-mode', !!on);
  paperModeEnabled = !!on;
  // Modo Papel não tem efeito de vidro: faz o glass.js reavaliar (ligado ou não nas opções)
  try{ if(window.AetherGlass && AetherGlass.refresh) AetherGlass.refresh(); }catch(e){}
}

function updatePaperButtonUI(){
  const btn = document.getElementById('paper-mode-btn');
  const sub = document.getElementById('paper-mode-sub');
  if(!btn) return;

  btn.style.display = ''; // garante que volta a aparecer (só fica escondido no intervalo pós-1ª senha certa)

  if(paperModeUnlocked){
    btn.textContent = paperModeEnabled ? '🎨 Modo Papel: ativado' : '🎨 Modo Papel: desativado';
    btn.classList.add('paper-btn-unlocked');
    btn.onclick = togglePaperMode;
    if(sub) sub.textContent = 'Você desbloqueou o Modo Papel. Ative quando quiser.';
  } else if(paperModeTempStage){
    btn.textContent = 'Duvido descobrir de novo...';
    btn.classList.remove('paper-btn-unlocked');
    btn.onclick = onPaperModeBtnClick;
    if(sub) sub.textContent = 'Quase lá. Confirme de novo pra valer.';
  } else {
    btn.textContent = 'Duvido descobrir a senha!';
    btn.classList.remove('paper-btn-unlocked');
    btn.onclick = onPaperModeBtnClick;
    if(sub) sub.textContent = 'Alguns dizem que tem algo escondido por aqui...';
  }
}
updatePaperButtonUI();

function togglePaperMode(){
  applyPaperMode(!paperModeEnabled);
  updatePaperButtonUI();
  persistPaperModeNow();
}

function onPaperModeBtnClick(){
  if(paperModeUnlocked) return togglePaperMode();
  openPaperPasswordModal();
}

function openPaperPasswordModal(){
  const title = document.getElementById('paper-password-title');
  if(title){
    title.textContent = paperModeTempStage
      ? 'Digite a senha mais uma vez, para descobrir...'
      : 'Duvido você descobrir a senha';
  }
  document.getElementById('paper-password-error').style.display = 'none';
  document.getElementById('paper-password-input').value = '';
  document.getElementById('paper-password-overlay').classList.add('open');
  setTimeout(()=> document.getElementById('paper-password-input').focus(), 200);
  document.addEventListener('keydown', paperPasswordKey);
}

function closePaperPasswordModal(){
  document.getElementById('paper-password-overlay').classList.remove('open');
  document.removeEventListener('keydown', paperPasswordKey);
}

function paperPasswordBgClose(e){
  if(e.target === document.getElementById('paper-password-overlay')) closePaperPasswordModal();
}
function paperPasswordKey(e){ if(e.key === 'Escape') closePaperPasswordModal(); }

function confirmPaperPassword(){
  const input = document.getElementById('paper-password-input');
  const errEl = document.getElementById('paper-password-error');

  if(input.value !== PAPER_MODE_PASSWORD){
    errEl.textContent = 'Senha incorreta.';
    errEl.style.display = 'block';
    input.value = '';
    input.focus();
    return;
  }

  if(!paperModeTempStage){
    // 1ª vez (ou repetiu na mesma sessão): liga o tema só agora. O botão
    // some da tela — só reaparece (com o texto de "de novo") depois que o
    // site for reiniciado de verdade.
    try{ localStorage.setItem(PAPER_MODE_LS_KEY, '1'); }catch(e){}
    applyPaperMode(true);
    closePaperPasswordModal();
    const btn = document.getElementById('paper-mode-btn');
    if(btn) btn.style.display = 'none';
    return;
  }

  // já tinha acertado numa sessão anterior (persistido via localStorage) →
  // esta é a confirmação definitiva
  paperModeUnlocked = true;
  try{ localStorage.removeItem(PAPER_MODE_LS_KEY); }catch(e){}
  applyPaperMode(true);
  updatePaperButtonUI();
  closePaperPasswordModal();
  persistPaperModeNow();
}

// salva imediatamente (sem esperar o botão "Salvar configurações"), reaproveitando
// o mesmo objeto de settings usado pelo resto do painel de Aparência
async function persistPaperModeNow(){
  if(!window._uid || typeof _supabase === 'undefined') return;
  try{
    const { error } = await _supabase.from('profiles').upsert({ id: window._uid, settings: getSettingsObj() });
    if(error) console.error('Erro ao salvar Modo Papel:', error);
  }catch(err){
    console.error('Erro ao salvar Modo Papel:', err);
  }
}
