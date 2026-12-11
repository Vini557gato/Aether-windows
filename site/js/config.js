// ╔══════════════════════════════════════════════════════════════════════╗
// ║  🚨🚨🚨  PARE E LEIA — ISSO NÃO É OPCIONAL  🚨🚨🚨                        ║
// ║                                                                        ║
// ║  Você (dev ou IA) está prestes a mexer no código. Antes de considerar  ║
// ║  o trabalho terminado, PERGUNTE-SE: "eu atualizei APP_VERSION e        ║
// ║  APP_VERSION_DATE abaixo?" Se a resposta for não, PARE E FAÇA ISSO     ║
// ║  AGORA — não deixe pra depois, não "esquece que é só um ajuste         ║
// ║  pequeno". TODA alteração relevante — feature nova, correção de bug,   ║
// ║  refatoração — exige os dois atualizados.                              ║
// ║                                                                        ║
// ║  Por quê isso importa tanto: é a ÚNICA forma de saber, olhando o menu  ║
// ║  "Sobre" no site publicado, qual versão do código está rodando em      ║
// ║  cada lugar (produção, beta, local) — e HÁ MAIS DE UM BUILD deste      ║
// ║  projeto (release + beta). Sem isso a gente se perde entre eles.       ║
// ║                                                                        ║
// ║  Formato: MAJOR.MINOR.PATCH (ex: 1.4.2)                                ║
// ║    MAJOR → mudança grande / quebra compatibilidade                    ║
// ║    MINOR → feature nova                                               ║
// ║    PATCH → correção de bug / ajuste pequeno                           ║
// ║  Data: sempre a data de HOJE, formato AAAA-MM-DD.                      ║
// ║                                                                        ║
// ║  Estas duas constantes são a ÚNICA fonte de versão do site inteiro —   ║
// ║  o menu "Sobre" (js/about.js) e o console do navegador (main.js) leem  ║
// ║  direto daqui. Não crie outro número de versão em outro arquivo.       ║
// ╚══════════════════════════════════════════════════════════════════════╝
const APP_VERSION = '2.21.6-release';
const APP_VERSION_DATE = '2026-11-04';       // AAAA-MM-DD — data desta versão, sempre atualizar junto
// Versão dos Termos/Privacidade que o usuário precisa aceitar. Mude esta data quando os textos mudarem
// de forma relevante: todos terão que aceitar de novo no próximo acesso.
const TERMS_VERSION = '2026-10-03';
const APP_VERSION_LABEL = 'Release';          // ex: 'Release', 'Beta', 'Dev local' — dá contexto ao número acima

// ── Google AdSense ──
// ADSENSE_SLOT_HOME: ID numérico do bloco de anúncio (AdSense → Anúncios → Por bloco
// de anúncios → criar "Display" → copiar o data-ad-slot). Enquanto estiver vazio,
// o placeholder fica na tela e nenhum anúncio é pedido.
const ADSENSE_CLIENT = 'ca-pub-6015830030051136';
const ADSENSE_SLOT_HOME = '7905588283';

// A lógica dos anúncios (initAdsense, detecção de app nativo, diagnóstico, chave de teste)
// mora em js/ads.js. Aqui ficam só as constantes ADSENSE_CLIENT / ADSENSE_SLOT_HOME.

// ── dados do criador, exibidos no menu "Sobre" ──
// CREATOR_ID: o UID (id da tabela profiles) da conta do Vinícius no Supabase.
// Cole aqui o UUID real (Supabase → Authentication → Users → copiar o UID).
// Se ficar vazio ou a consulta falhar (RLS bloqueando leitura pública), o
// site usa o CREATOR_FALLBACK abaixo em vez de travar o menu.
const CREATOR_ID = 'df38e73a-bfe4-41b9-b7f4-4b24b9302782';
const CREATOR_FALLBACK = { name: 'Vinícius', avatar_url: null };

const _supabase = supabase.createClient(
  'https://aajyzlminztiizzxxxss.supabase.co',
  'sb_publishable_69-uso9YXHjXi10Rz6XA_g_ZnpuFcCj',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: window.localStorage,
    }
  }
);

emailjs.init('du3JPoLMAzFkroyHJ');

const TWELVEDATA_TOKEN = '100571188b1d47fb81844cbdd18e9268';
const BRAPI_TOKEN = 'neJx6dZrPHNyBUJcYEyzdd';

const ASSET_CATALOG = [
  { symbol: 'PETR4', name: 'Petrobras PN',        cat: 'acao',   kind: 'brapi',  td: 'PETR4:BVMF', risk: 'medio' },
  { symbol: 'VALE3', name: 'Vale ON',              cat: 'acao',   kind: 'brapi',  td: 'VALE3:BVMF', risk: 'medio' },
  { symbol: 'ITUB4', name: 'Itaú Unibanco PN',     cat: 'acao',   kind: 'brapi',  td: 'ITUB4:BVMF', risk: 'baixo' },
  { symbol: 'MGLU3', name: 'Magazine Luiza ON',    cat: 'acao',   kind: 'brapi',  td: 'MGLU3:BVMF', risk: 'alto'  },
  { symbol: 'BTC',   name: 'Bitcoin',              cat: 'cripto', kind: 'crypto', td: 'BTC/BRL',    risk: 'alto'  },
  { symbol: 'ETH',   name: 'Ethereum',             cat: 'cripto', kind: 'crypto', td: 'ETH/BRL',    risk: 'alto'  },
  { symbol: 'BNB',   name: 'BNB',                  cat: 'cripto', kind: 'crypto', td: 'BNB/BRL',    risk: 'alto'  },
  { symbol: 'SOL',   name: 'Solana',               cat: 'cripto', kind: 'crypto', td: 'SOL/BRL',    risk: 'alto'  },
];

function assetColor(symbol){
  // cor determinística a partir do símbolo, pra dar identidade visual a cada ativo
  const palette = ['#00e57a','#3ea6ff','#ffb800','#ff7a59','#b388ff','#ff4d6a','#2ee6c4','#f4c95d'];
  let h = 0; for(const c of symbol) h = (h * 31 + c.charCodeAt(0)) % palette.length;
  return palette[h];
}

const SPONSORED_ADS = [
  { name: 'NovaCorp Seguros',  tagline: 'Proteja seu patrimônio simulado com planos a partir de R$ 0 — é tudo fictício, mas o aprendizado é real.', cta: 'Conhecer planos' },
  { name: 'Brasil Câmbio',     tagline: 'Acompanhe cotações de moedas estrangeiras direto no seu painel. Anúncio ilustrativo.', cta: 'Ver cotações' },
  { name: 'EduInveste',        tagline: 'Curso gratuito de 5 aulas sobre como ler um gráfico de candles. Conteúdo educativo patrocinado.', cta: 'Começar curso' },
];

function fmt(n){ return n.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function fmtMoney(v){ return (v < 0 ? '-R$ ' : 'R$ ') + fmt(Math.abs(v)); }
