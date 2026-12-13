"""
Atualiza a pasta site/ com um release novo do AetherTrade (zip ou pasta)
e reaplica tudo que é específico do shell desktop:

  - remove arquivos que só servem pro site hospedado (downloads/, api/,
    latest.json, start.bat, ads.txt, robots.txt, vercel.json, .well-known/,
    captura.html etc.);
  - restaura o offline.html do shell (botão "tentar de novo" com checagem real);
  - copia connectivity.js, native-resize.js e desktop-mode.js pra site/js/;
  - injeta no index.html as linhas que ligam esses scripts.

Uso:   python update_site.py caminho/para/release-X.Y.Z.zip
       python update_site.py caminho/para/pasta_do_release
"""
import os
import shutil
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, "site")
OVERRIDES = os.path.join(HERE, "shell_assets", "site_overrides")
WEB_ONLY = ("downloads", "start.bat", "ads.txt", "robots.txt", "vercel.json",
            "api", "latest.json", "README.md", ".gitignore", ".vercelignore",
            ".well-known", "captura.html", os.path.join("js", "capture.js"),
            os.path.join("aprender", "A"))

HEAD_MARK = '<script src="js/connectivity.js"></script>'
TAIL_MARK = '<script src="js/native-resize.js"></script>'
DESKTOP_MARK = '<script src="js/desktop-mode.js"></script>'
TAIL_BLOCK = ('<script src="qrc:///qtwebchannel/qwebchannel.js"></script>\n'
              '<script src="js/native-resize.js"></script>\n')


def find_root(folder):
    """Entra numa subpasta única, se o zip tiver sido compactado com uma pasta raiz."""
    for _ in range(3):
        if os.path.isfile(os.path.join(folder, "index.html")):
            return folder
        entries = [e for e in os.listdir(folder) if not e.startswith("__MACOSX")]
        if len(entries) == 1 and os.path.isdir(os.path.join(folder, entries[0])):
            folder = os.path.join(folder, entries[0])
        else:
            break
    return folder if os.path.isfile(os.path.join(folder, "index.html")) else None


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    src = sys.argv[1]
    tmp = None
    if os.path.isfile(src) and src.lower().endswith(".zip"):
        tmp = tempfile.mkdtemp(prefix="aether_release_")
        with zipfile.ZipFile(src) as z:
            z.extractall(tmp)
        src_dir = find_root(tmp)
    else:
        src_dir = find_root(src)
    if not src_dir:
        sys.exit("Não achei index.html no release informado.")

    new_site = SITE + ".new"
    shutil.rmtree(new_site, ignore_errors=True)
    shutil.copytree(src_dir, new_site)
    for name in WEB_ONLY:
        path = os.path.join(new_site, name)
        if os.path.isdir(path):
            shutil.rmtree(path)
        elif os.path.exists(path):
            os.remove(path)

    shutil.copy(os.path.join(OVERRIDES, "offline.html"), os.path.join(new_site, "offline.html"))
    for js in ("connectivity.js", "native-resize.js", "desktop-mode.js"):
        shutil.copy(os.path.join(OVERRIDES, js), os.path.join(new_site, "js", js))

    index = os.path.join(new_site, "index.html")
    with open(index, encoding="utf-8") as f:
        html = f.read()
    # A chamada para baixar o app existe no site público, mas não na tela
    # inicial do shell desktop.
    import re
    html = re.sub(
        r'\s*<button\b(?=[^>]*\bid="download-app-cta")[^>]*>.*?</button>',
        '', html, count=1, flags=re.IGNORECASE | re.DOTALL)
    if HEAD_MARK not in html:
        if "<head>" not in html:
            sys.exit("index.html sem <head>: não consegui injetar o connectivity.js.")
        html = html.replace("<head>", "<head>\n  " + HEAD_MARK, 1)
    if TAIL_MARK not in html:
        if "</body>" not in html:
            sys.exit("index.html sem </body>: não consegui injetar o native-resize.js.")
        html = html.replace("</body>", TAIL_BLOCK + "</body>", 1)
    if DESKTOP_MARK not in html:
        if "</body>" not in html:
            sys.exit("index.html sem </body>: não consegui injetar o desktop-mode.js.")
        html = html.replace("</body>", "  " + DESKTOP_MARK + "\n</body>", 1)
    with open(index, "w", encoding="utf-8", newline="") as f:
        f.write(html)

    shutil.rmtree(SITE, ignore_errors=True)
    os.rename(new_site, SITE)
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)

    version = "?"
    try:
        import re
        with open(os.path.join(SITE, "js", "config.js"), encoding="utf-8") as f:
            m = re.search(r"APP_VERSION\s*=\s*['\"]([^'\"]+)['\"]", f.read())
        version = m.group(1) if m else "?"
    except OSError:
        pass
    print(f"site/ atualizado para {version}. Agora rode o app (python main.py) ou o build_shell.bat.")


if __name__ == "__main__":
    main()
