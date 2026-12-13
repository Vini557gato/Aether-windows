# AetherTrade Desktop Shell — v20

Janela nativa Windows (PyQt6) que carrega os arquivos locais do AetherTrade num
`QWebEngineView` (Chromium embutido). Site embutido: **release 3.3.0**.

O app desktop tem uma entrada própria para login e cadastro; a landing pública
do site fica apenas no navegador. Google e GitHub autenticam no navegador
padrão e retornam para a janela desktop.

## O que mudou na v19

- **Site atualizado para o release 2.15.7** (antes era 2.6.0). Arquivos só
  da web (downloads/, start.bat, ads.txt, robots.txt, vercel.json) ficam de fora.
  A pasta `site/` não foi editada além das 3 linhas do shell no `index.html`
  (connectivity.js, qwebchannel.js, native-resize.js) — as mesmas da v18.
- **Barra de título nova** (46 px): gradiente suave, brilho da cor do tema,
  chip com a versão do site, barra de progresso fina durante carregamentos.
- **Botões de janela redesenhados** (46×32, cantos arredondados, animação
  de hover/pressionado, ícone de "restaurar" quando maximizada, vermelho
  no fechar). Ícones vetoriais: nítidos em qualquer DPI.
- **Botões de navegação novos**: Voltar, Avançar, Recarregar e Menu
  (40×34, área de clique grande, tooltips, Alt+← / Alt+→ / F5).
- **Navegação do site maior** (barra de cima e barra inferior da janela
  estreita): botões, ícones e áreas de clique maiores — via
  `shell_assets/desktop.css`, injetado em cima do site sem alterá-lo.
  Também: scrollbar, seleção de texto e foco de teclado mais bonitos.
- **Menus arredondados** (☰ e botão direito) com seções.
- Cantos arredondados no Windows 11; ícone do app (`icon_shell.ico`) —
  o `.bat` antes apontava para um arquivo que não existia.
- **Compatibilidade file://**: o site 2.15.0 chama `history.replaceState('/dashboard')`,
  que o Chromium bloqueia em file:// e travava a entrada no app. O shell
  engole esse erro (shim injetado), sem mexer no site.
- Links externos abrem no navegador; páginas do site (`/sobre`, `/aprender/`…)
  abrem dentro do app. Anúncios (AdSense) bloqueados no desktop; botão
  "Baixar app" escondido.
- Cursores customizados (seta, mão, texto e loading animado) são exclusivos
  do app desktop. Os PNGs e o GIF ficam em `shell_assets/cursors/`; o site
  publicado usa os cursores padrão do navegador e do Windows.

## Navegação igual ao site

A barra de navegação do site (abas arredondadas) aparece sem alterações no app.
A logo da barra de título é clicável, como a do site: fora do Início ela leva
ao Início; já no Início, volta para a tela de antes do login.

## Rodar

```
pip install PyQt6 PyQt6-WebEngine
python main.py          # --dev habilita "Inspecionar elemento"
```

## Atualizar o site (releases futuros)

```
python update_site.py caminho\release-X.Y.Z.zip
```

Troca `site/` pelo release, remove arquivos só-web, restaura o `offline.html`
do shell e reinjeta os scripts do shell. Assets de cursor ficam fora de `site/`.
Depois rode `build_shell.bat`.

## Empacotar

`build_shell.bat` (dentro do Windows) cria/atualiza `.build-venv` para manter PyQt6, Qt WebEngine e PyInstaller isolados das instalações globais, e gera um build limpo em `dist\AetherTrade\AetherTrade.exe`.
Para o instalador, copie `dist\AetherTrade\` inteiro para o `app_source\`.

## Experiência desktop e OAuth

- A tela de entrada do Windows é própria do app; o site público mantém sua
  landing promocional. Ambos continuam usando a mesma conta e plataforma.
- Google e GitHub abrem no navegador padrão e retornam ao app por
  `aethertrade://oauth/callback`. O instalador registra esse protocolo no
  Windows e a instância já aberta recebe a sessão.
- No Supabase, adicione `aethertrade://oauth/callback` em Authentication →
  URL Configuration → Redirect URLs. Não altere o callback cadastrado no
  Google/GitHub; ele continua sendo o callback do Supabase.
- Site embutido ainda é pasta solta dentro do .exe (não `.qrc`).
