// ── modal ──
const slides=[
  {
    icon:`<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#00e57a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="2,20 9,13 14,17 22,8"/><polyline points="18,8 22,8 22,12"/></svg>`,
    visual:`<svg width="160" height="160" viewBox="0 0 180 180" fill="none" stroke="#00e57a" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity=".18"><polyline points="10,140 50,95 80,115 120,60 160,30"/><line x1="10" y1="160" x2="170" y2="160"/><line x1="10" y1="20" x2="10" y2="160"/><line x1="10" y1="130" x2="170" y2="130" stroke-dasharray="3 4" opacity=".4"/><line x1="10" y1="100" x2="170" y2="100" stroke-dasharray="3 4" opacity=".4"/><line x1="10" y1="70" x2="170" y2="70" stroke-dasharray="3 4" opacity=".4"/></svg>`,
    tag:'01 · Portfólio',title:'Seu dinheiro,<br/><span class="hl">sempre visível</span>',
    desc:'Acompanhe saldo, lucro e variação do portfólio em tempo real — tudo num painel limpo e direto ao ponto.'
  },
  {
    icon:`<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#00e57a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="22" height="22" rx="3"/><line x1="3" y1="9" x2="25" y2="9"/><line x1="9" y1="3" x2="9" y2="9"/><line x1="14" y1="14" x2="14" y2="20"/><line x1="10" y1="17" x2="18" y2="17"/></svg>`,
    visual:`<svg width="160" height="160" viewBox="0 0 180 180" fill="none" stroke="#00e57a" stroke-width="1.2" stroke-linecap="round" opacity=".18"><rect x="20" y="20" width="140" height="140" rx="8"/><line x1="20" y1="50" x2="160" y2="50"/><line x1="60" y1="20" x2="60" y2="50"/><line x1="90" y1="80" x2="90" y2="110"/><line x1="70" y1="95" x2="110" y2="95"/><circle cx="90" cy="95" r="22" stroke-dasharray="4 4"/></svg>`,
    tag:'02 · Algoritmos',title:'Estratégias que<br/><span class="hl">operam por você</span>',
    desc:'Configure algoritmos de compra e venda. Eles analisam o mercado e executam ordens automaticamente, sem você precisar ficar olhando.'
  },
  {
    icon:`<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#00e57a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="14,3 17,11 26,11 19,17 22,25 14,20 6,25 9,17 2,11 11,11"/></svg>`,
    visual:`<svg width="160" height="160" viewBox="0 0 180 180" fill="none" stroke="#00e57a" stroke-width="1.2" stroke-linecap="round" opacity=".18"><circle cx="90" cy="90" r="70" stroke-dasharray="6 6"/><circle cx="90" cy="90" r="45" stroke-dasharray="4 5"/><circle cx="90" cy="90" r="20"/><line x1="90" y1="20" x2="90" y2="160"/><line x1="20" y1="90" x2="160" y2="90"/></svg>`,
    tag:'03 · Ranking',title:'Metas diárias e<br/><span class="hl">ranking de desempenho</span>',
    desc:'Cumpra metas de análise, acumule pontos, mantenha a constância e compare sua rentabilidade com a de outros investidores.'
  },
  {
    icon:`<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#00e57a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3 L25 8 L25 16 C25 21 14 26 14 26 C14 26 3 21 3 16 L3 8 Z"/><polyline points="9,14 12,17 19,11"/></svg>`,
    visual:`<svg width="160" height="160" viewBox="0 0 180 180" fill="none" stroke="#00e57a" stroke-width="1.2" stroke-linecap="round" opacity=".18"><path d="M90 15 L160 48 L160 110 C160 148 90 168 90 168 C90 168 20 148 20 110 L20 48 Z"/><polyline points="60,90 80,110 122,70"/></svg>`,
    tag:'04 · Simulação',title:'Teste sem<br/><span class="hl">arriscar nada</span>',
    desc:'Comece com R$ 10.000 virtuais. Aprenda, ajuste suas estratégias e só vá para o mercado real quando estiver confiante.'
  },
  {
    icon:`<svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#00e57a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="6,22 14,4 22,22"/><line x1="9" y1="16" x2="19" y2="16"/></svg>`,
    visual:`<svg width="160" height="160" viewBox="0 0 180 180" fill="none" stroke="#00e57a" stroke-width="1.2" stroke-linecap="round" opacity=".18"><polygon points="90,15 162,168 18,168"/><line x1="50" y1="120" x2="130" y2="120"/><line x1="68" y1="145" x2="112" y2="145"/></svg>`,
    tag:'05 · Comece agora',title:'Pronto para<br/><span class="hl">começar?</span>',
    desc:'Crie sua conta gratuita e acesse o simulador completo. Sem cartão, sem compromisso.'
  }
];

let currentSlide=0;

// Reinicia as animações de entrada dos elementos do slide. Elas rodavam uma
// única vez, quando a página carregava (com o conteúdo ainda vazio, e o modal
// invisível), então ao abrir o "Ver como funciona" o slide 1 podia aparecer em
// branco até o usuário avançar e voltar. Agora toda abertura/troca replay.
function replaySlideAnimations(){
  ['slide-visual','slide-icon','slide-tag','slide-title','slide-desc'].forEach(id=>{
    const el=document.getElementById(id);
    if(!el) return;
    el.style.animation='none';
    void el.offsetWidth; // força reflow para o navegador "esquecer" a animação anterior
    el.style.animation='';
  });
}

function renderSlide(idx){
  const s=slides[idx];
  const g=id=>document.getElementById(id);
  g('slide-icon').innerHTML=s.icon;
  g('slide-visual').innerHTML=s.visual;
  g('slide-tag').textContent=s.tag;
  g('slide-title').innerHTML=s.title;
  g('slide-desc').textContent=s.desc;
  g('modal-prog').style.width=((idx+1)/slides.length*100)+'%';
  document.querySelectorAll('.modal-dot').forEach((d,i)=>d.classList.toggle('active',i===idx));
  g('btn-prev').disabled=idx===0;
  g('btn-next').innerHTML=idx===slides.length-1
    ?`<svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M5 10.5L12 4L19 10.5V18A1 1 0 0 1 18 19H6A1 1 0 0 1 5 18V10.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`
    :`<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M9 6L15 12L9 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  replaySlideAnimations();
}

function openModal(){
  currentSlide=0;
  document.getElementById('modal-dots').innerHTML=slides.map((_,i)=>`<div class="modal-dot${i===0?' active':''}" onclick="goSlide(${i})"></div>`).join('');
  renderSlide(0); // preenche o conteúdo ANTES de mostrar o modal
  document.getElementById('modal-overlay').classList.add('open');
  document.addEventListener('keydown',modalKey);
}

function closeModalDirect(){ document.getElementById('modal-overlay').classList.remove('open'); document.removeEventListener('keydown',modalKey); }
function closeModal(e){ if(e.target===document.getElementById('modal-overlay')) closeModalDirect(); }
function nextSlide(){ if(currentSlide===slides.length-1){closeModalDirect();return;} currentSlide++; renderSlide(currentSlide); }
function prevSlide(){ if(currentSlide===0)return; currentSlide--; renderSlide(currentSlide); }
function goSlide(i){ currentSlide=i; renderSlide(i); }

// teclado no "Ver como funciona": Esc fecha, setas navegam.
// (esta função era chamada em openModal/closeModalDirect mas nunca foi
// definida — o ReferenceError interrompia openModal e o slide 1 abria vazio)
function modalKey(e){
  if(e.key==='Escape') closeModalDirect();
  else if(e.key==='ArrowRight') nextSlide();
  else if(e.key==='ArrowLeft') prevSlide();
}
