// ── perfil de investidor (suitability) ──
// Igual toda corretora/robo-advisor real faz antes de liberar automação:
// um questionário curto que classifica o usuário em Conservador, Moderado
// ou Arrojado, usado pra dar contexto às escolhas de risco no Mercado e na
// automação. Aqui é só educativo — nunca bloqueia nada, só avisa.

const RISK_QUESTIONS = [
  {
    id: 'objetivo',
    question: 'Qual seu objetivo principal ao investir?',
    options: [
      { label: 'Preservar o dinheiro que já tenho', score: 1 },
      { label: 'Crescimento equilibrado, sem sustos', score: 2 },
      { label: 'Maximizar o retorno, mesmo com risco', score: 3 },
    ],
  },
  {
    id: 'queda',
    question: 'Se sua carteira caísse 20% em um mês, você...',
    options: [
      { label: 'Venderia tudo pra estancar a perda', score: 1 },
      { label: 'Esperaria a recuperação sem mexer', score: 2 },
      { label: 'Compraria mais, aproveitando o preço baixo', score: 3 },
    ],
  },
  {
    id: 'horizonte',
    question: 'Por quanto tempo pretende deixar o dinheiro investido?',
    options: [
      { label: 'Menos de 1 ano', score: 1 },
      { label: 'De 1 a 5 anos', score: 2 },
      { label: 'Mais de 5 anos', score: 3 },
    ],
  },
  {
    id: 'experiencia',
    question: 'Qual sua experiência com ações e cripto?',
    options: [
      { label: 'Nenhuma, estou começando agora', score: 1 },
      { label: 'Alguma, já investi antes', score: 2 },
      { label: 'Bastante, acompanho o mercado de perto', score: 3 },
    ],
  },
];

const RISK_PROFILES = {
  conservador: { label: 'Conservador', min: 4,  max: 6,  desc: 'Você prioriza segurança. Ativos de risco baixo/médio tendem a combinar mais com seu perfil.' },
  moderado:    { label: 'Moderado',    min: 7,  max: 9,  desc: 'Você aceita alguma oscilação em troca de retorno melhor, sem exagerar no risco.' },
  arrojado:    { label: 'Arrojado',    min: 10, max: 12, desc: 'Você tolera bastante oscilação em busca de retornos maiores no longo prazo.' },
};

let riskAnswers = {};
let riskStep = 0; // índice da pergunta atual (0-based)
let userRiskProfile = null; // 'conservador' | 'moderado' | 'arrojado' | null
let userRiskScore = null;

function classifyRiskScore(score){
  for(const key of Object.keys(RISK_PROFILES)){
    const p = RISK_PROFILES[key];
    if(score >= p.min && score <= p.max) return key;
  }
  return 'moderado';
}

function renderRiskStep(){
  const q = RISK_QUESTIONS[riskStep];
  const wrap = document.getElementById('risk-quiz-list');
  if(!wrap) return;

  wrap.innerHTML = `
    <div class="risk-q">
      <div class="risk-q-title">${q.question}</div>
      <div class="risk-q-opts">
        ${q.options.map(o => `
          <button type="button" class="risk-opt${riskAnswers[q.id] === o.score ? ' selected' : ''}" onclick="selectRiskAnswer('${q.id}', ${o.score})">${o.label}</button>
        `).join('')}
      </div>
    </div>`;

  // dots de progresso
  document.getElementById('risk-quiz-dots').innerHTML = RISK_QUESTIONS.map((_,i) =>
    `<div class="risk-dot${i === riskStep ? ' active' : ''}"></div>`
  ).join('');

  document.getElementById('risk-quiz-prev').disabled = riskStep === 0;
  document.getElementById('risk-quiz-next').textContent = riskStep === RISK_QUESTIONS.length - 1 ? 'Ver meu perfil' : 'Avançar';
  document.getElementById('risk-quiz-next').disabled = riskAnswers[q.id] == null;
}

function selectRiskAnswer(qId, score){
  riskAnswers[qId] = score;
  // re-renderiza só pra marcar a seleção e liberar o botão de avançar
  renderRiskStep();
  // avança sozinho depois de um instante, mas o usuário também pode usar
  // os botões avançar/voltar a qualquer momento
  const stepAtClick = riskStep;
  setTimeout(() => { if(riskStep === stepAtClick) nextRiskStep(); }, 380);
}

function nextRiskStep(){
  const q = RISK_QUESTIONS[riskStep];
  if(riskAnswers[q.id] == null) return; // precisa responder antes de avançar
  if(riskStep === RISK_QUESTIONS.length - 1){
    submitRiskProfile();
    return;
  }
  riskStep++;
  renderRiskStep();
}

function prevRiskStep(){
  if(riskStep === 0) return;
  riskStep--;
  renderRiskStep();
}

async function submitRiskProfile(){
  const score = Object.values(riskAnswers).reduce((a,b) => a+b, 0);
  const profile = classifyRiskScore(score);
  userRiskScore = score;
  userRiskProfile = profile;

  if(window._uid){
    const { error } = await _supabase.from('profiles').upsert({ id: window._uid, risk_profile: profile, risk_score: score });
    if(error) console.error('Erro ao salvar perfil de investidor:', error);
  }

  showRiskResult(profile);
  updateRiskBadge();
}

function showRiskResult(profile){
  const p = RISK_PROFILES[profile];
  document.getElementById('risk-quiz-view').style.display = 'none';
  const resultView = document.getElementById('risk-result-view');
  resultView.style.display = '';
  document.getElementById('risk-result-label').textContent = p.label;
  document.getElementById('risk-result-label').className = 'risk-result-label risk-' + profile;
  document.getElementById('risk-result-desc').textContent = p.desc;
  document.getElementById('risk-quiz-skip').style.display = 'none';
  document.getElementById('risk-quiz-nav').style.display = 'none';
  document.getElementById('risk-result-close').style.display = '';
  document.getElementById('risk-result-retake').style.display = '';
}

function renderRiskQuiz(){
  riskAnswers = {};
  riskStep = 0;
  document.getElementById('risk-quiz-view').style.display = '';
  document.getElementById('risk-result-view').style.display = 'none';
  document.getElementById('risk-quiz-skip').style.display = '';
  document.getElementById('risk-quiz-nav').style.display = '';
  document.getElementById('risk-result-close').style.display = 'none';
  document.getElementById('risk-result-retake').style.display = 'none';
  renderRiskStep();
}

function openRiskProfile(){
  document.getElementById('risk-profile-overlay').classList.add('open');
  if(userRiskProfile){
    showRiskResult(userRiskProfile);
  } else {
    renderRiskQuiz();
  }
}

function retakeRiskQuiz(){
  renderRiskQuiz();
}

function closeRiskProfile(){
  document.getElementById('risk-profile-overlay').classList.remove('open');
}

function riskProfileBgClose(e){
  if(e.target === document.getElementById('risk-profile-overlay')) closeRiskProfile();
}

// pequeno selo "seu perfil: X" mostrado no Dashboard/Mercado depois que
// o usuário responde — clicável, abre o modal de novo (pra refazer)
function updateRiskBadge(){
  document.querySelectorAll('.risk-profile-badge').forEach(el => {
    if(userRiskProfile){
      el.textContent = 'Perfil: ' + RISK_PROFILES[userRiskProfile].label;
      el.className = 'risk-profile-badge risk-' + userRiskProfile;
      el.style.display = '';
    } else {
      el.style.display = 'none';
    }
  });
}

// abre o quiz automaticamente, uma vez por sessão (e só se o usuário nunca
// respondeu antes) — não bloqueia nada, só sugere
let riskProfilePromptedThisSession = false;
function maybePromptRiskProfile(){
  if(riskProfilePromptedThisSession || userRiskProfile) return;
  riskProfilePromptedThisSession = true;
  setTimeout(() => openRiskProfile(), 1200);
}

const RISK_LABELS = { baixo: 'Risco baixo', medio: 'Risco médio', alto: 'Risco alto' };

// usado pra dar um aviso educativo (nunca bloqueia) quando um ativo tem
// risco acima do que combina com o perfil do usuário
function riskExceedsProfile(assetRisk){
  if(!userRiskProfile) return false;
  const order = { baixo: 1, medio: 2, alto: 3 };
  const profileMax = { conservador: 1, moderado: 2, arrojado: 3 };
  return order[assetRisk] > profileMax[userRiskProfile];
}
