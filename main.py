"""
AetherTrade Desktop Shell (PyQt6 + QWebEngineView)  —  v19
-----------------------------------------------------------
Carrega o SITE (HTML/CSS/JS que está em ./site) dentro de um
QWebEngineView (Chromium embutido), embrulhado numa janela 100% nativa:

  - Sem moldura do sistema: barra de título própria, com botões de
    janela desenhados à mão (animação suave de hover, ícone de
    "restaurar" quando maximizada) e botões de navegação
    (voltar / avançar / recarregar / menu) com área de clique grande.
  - Barra de progresso fina no rodapé da barra de título durante
    carregamentos.
  - Chrome sincronizada com o tema real do site (cor de destaque,
    claro/escuro, Modo Papel).
  - Menus (☰ e botão direito) arredondados, no mesmo visual.
  - CSS extra de desktop (shell_assets/desktop.css) injetado por cima
    do site -- botões de navegação do site maiores, scrollbar, foco --
    SEM alterar nenhum arquivo da pasta site/.
  - Links externos abrem no navegador padrão; páginas informativas do
    site (/sobre, /aprender/...) abrem dentro do app.
  - Anúncios (AdSense) bloqueados: no app não fazem sentido.
  - Escala de interface (zoom) persistente via QSettings.

Para atualizar o site: troque o conteúdo de ./site pelo novo release e
reaplique as 3 linhas do shell no index.html (ver README.md).
"""

import ctypes
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

if sys.platform == "win32":
    import ctypes.wintypes

from PyQt6.QtCore import (
    Qt, QUrl, QSettings, QTimer, QSize, QRectF, QPointF, QEvent,
    QVariantAnimation, QEasingCurve, QObject, pyqtSlot, QByteArray, QThread,
    pyqtSignal,
)
from PyQt6.QtNetwork import QLocalServer, QLocalSocket
from PyQt6.QtGui import (
    QAction, QKeySequence, QIcon, QPixmap, QCursor, QPainter, QPen, QColor,
    QLinearGradient, QRadialGradient, QPainterPath, QDesktopServices, QBrush, QImageReader,
)
from PyQt6.QtWidgets import (
    QApplication, QMainWindow, QWidget, QVBoxLayout, QHBoxLayout,
    QLabel, QMenu, QAbstractButton, QGraphicsDropShadowEffect, QPushButton,
    QMessageBox,
)
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWebEngineCore import (
    QWebEngineSettings, QWebEnginePage, QWebEngineProfile, QWebEngineScript,
    QWebEngineUrlRequestInterceptor,
)
from PyQt6.QtWebChannel import QWebChannel

# ======================================================================
# CONSTANTES
# ======================================================================
DEFAULT_COLORS = {
    "bg": "#080b10",
    "surface": "#0e1219",
    "card": "#111720",
    "border": "#1a2030",
    "border2": "#222a3a",
    "text": "#d4dde8",
    "sub": "#5a6478",
    "accent": "#00e57a",
    "red": "#ff4d6a",
}
# Cores vivas da chrome (lidas do tema do site; ver _poll_theme)
CURRENT = dict(DEFAULT_COLORS)

FONT_SANS = "Segoe UI"
FONT_MONO = "Cascadia Mono, Consolas, Courier New"

APP_NAME = "AetherTrade"
ORG_NAME = "AetherTradeApp"
APP_USER_MODEL_ID = "Aether.AetherTrade.Desktop"
OAUTH_SERVER_NAME = "AetherTradeDesktopOAuth"

TITLE_BAR_HEIGHT = 38
RESIZE_MARGIN = 6          # precisa bater com MARGIN em site/js/native-resize.js
MIN_WINDOW_SIZE = (760, 520)
DEFAULT_WINDOW_SIZE = (1280, 800)

ZOOM_STEP = 0.10
ZOOM_MIN = 0.5
ZOOM_MAX = 2.5
ZOOM_DEFAULT = 1.0

THEME_POLL_INTERVAL_MS = 1500
UPDATE_BASE_URL = "https://aethertrade.vercel.app/"
UPDATE_MANIFEST_URL = urllib.parse.urljoin(UPDATE_BASE_URL, "downloads/latest.json")
UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
UPDATE_USER_AGENT = "AetherTrade-Desktop-Updater"

HEX_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")

BLOCKED_HOSTS = (
    "googlesyndication.com", "doubleclick.net", "googleadservices.com",
    "adtrafficquality.google",
)


def resource_path(relative_path: str) -> str:
    """Resolve caminho tanto rodando como script quanto empacotado (PyInstaller)."""
    base_path = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base_path, relative_path)


def site_dir() -> str:
    return resource_path("site")


def site_index_url(oauth_callback: QUrl = None) -> QUrl:
    target = QUrl.fromLocalFile(os.path.join(site_dir(), "index.html"))
    if oauth_callback is not None:
        if oauth_callback.hasQuery():
            target.setQuery(oauth_callback.query())
        if oauth_callback.hasFragment():
            target.setFragment(oauth_callback.fragment())
    return target


def read_site_version() -> str:
    """Lê APP_VERSION de site/js/config.js (ex.: '2.15.0-release' -> '2.15.0')."""
    try:
        with open(os.path.join(site_dir(), "js", "config.js"), encoding="utf-8") as f:
            m = re.search(r"APP_VERSION\s*=\s*['\"]([^'\"]+)['\"]", f.read())
        if m:
            return m.group(1).replace("-release", "")
    except OSError:
        pass
    return ""


# ======================================================================
# WINDOWS: borda nativa, cantos arredondados, ID de aplicativo
# ======================================================================
DWMWA_WINDOW_CORNER_PREFERENCE = 33
DWMWA_BORDER_COLOR = 34
DWMWCP_ROUND = 2
DWMWA_COLOR_NONE = 0xFFFFFFFE


def _dwm_set(hwnd: int, attr: int, value: int):
    try:
        v = ctypes.c_int(value)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(
            ctypes.wintypes.HWND(hwnd), ctypes.c_int(attr),
            ctypes.byref(v), ctypes.sizeof(v),
        )
    except Exception:
        pass  # Windows 10 / build sem suporte: segue sem o efeito


def polish_native_window(hwnd: int):
    """Tira a borda escura do DWM (Windows 11) e pede cantos arredondados."""
    if sys.platform != "win32":
        return
    _dwm_set(hwnd, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE)
    _dwm_set(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND)


def set_app_user_model_id():
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
    except Exception:
        pass


# ======================================================================
# CURSORES CUSTOMIZADOS (exclusivos do shell desktop)
# ======================================================================
CURSOR_POINTER_FILE = "pointer.png"
CURSOR_LINK_FILE = "link.png"
CURSOR_TEXT_FILE = "beam.png"
CURSOR_LOADING_FILE = "loading-cursor.gif"
CURSOR_LOADING_FPS = 25
CURSOR_HOTSPOT = (0, 0)


def load_cursor(filename: str):
    pixmap = QPixmap(resource_path(os.path.join("shell_assets", "cursors", filename)))
    if pixmap.isNull():
        return None
    return QCursor(pixmap, CURSOR_HOTSPOT[0], CURSOR_HOTSPOT[1])


def load_loading_cursor_frames() -> list:
    reader = QImageReader(resource_path(os.path.join("shell_assets", "cursors", CURSOR_LOADING_FILE)))
    frames = []
    while reader.canRead():
        image = reader.read()
        if image.isNull():
            break
        frames.append(QCursor(QPixmap.fromImage(image), CURSOR_HOTSPOT[0], CURSOR_HOTSPOT[1]))
        if not reader.jumpToNextImage():
            break
    return frames


# ======================================================================
# UTILITÁRIOS DE COR
# ======================================================================
def hex_to_rgb(hex_color: str) -> tuple:
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def qcolor(hex_color: str, alpha: float = 1.0) -> QColor:
    r, g, b = hex_to_rgb(hex_color)
    c = QColor(r, g, b)
    c.setAlphaF(max(0.0, min(1.0, alpha)))
    return c


def mix(a: QColor, b: QColor, t: float) -> QColor:
    t = max(0.0, min(1.0, t))
    return QColor.fromRgbF(
        a.redF() + (b.redF() - a.redF()) * t,
        a.greenF() + (b.greenF() - a.greenF()) * t,
        a.blueF() + (b.blueF() - a.blueF()) * t,
        a.alphaF() + (b.alphaF() - a.alphaF()) * t,
    )


def _is_light(hex_color: str) -> bool:
    r, g, b = hex_to_rgb(hex_color)
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150


def lighten_hex(hex_color: str, amount: float) -> str:
    r, g, b = hex_to_rgb(hex_color)
    r = round(r + (255 - r) * amount)
    g = round(g + (255 - g) * amount)
    b = round(b + (255 - b) * amount)
    return f"#{r:02x}{g:02x}{b:02x}"


# ======================================================================
# LOGO (nuvem do site) renderizada em alta resolução
# ======================================================================
LOGO_SVG_TEMPLATE = """
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
<path d="M7 18H17C19.7614 18 22 15.7614 22 13C22 10.467 20.119 8.376 17.667 8.05
C16.964 5.162 14.36 3 11.25 3C7.589 3 4.603 5.94 4.505 9.578C2.469 10.275 1 12.208 1 14.5
C1 16.985 3.015 18 5.5 18H7Z" stroke="{color}" stroke-width="{stroke}"
stroke-linecap="round" stroke-linejoin="round"/></svg>
"""


def render_logo_icon(color_hex: str, size: int = 20, dpr: float = 2.0, stroke: float = 1.8) -> QPixmap:
    from PyQt6.QtSvg import QSvgRenderer
    svg = LOGO_SVG_TEMPLATE.format(color=color_hex, stroke=stroke)
    renderer = QSvgRenderer(QByteArray(svg.encode("utf-8")))
    px = QPixmap(int(size * dpr), int(size * dpr))
    px.fill(Qt.GlobalColor.transparent)
    painter = QPainter(px)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    renderer.render(painter)
    painter.end()
    px.setDevicePixelRatio(dpr)
    return px


def build_app_icon() -> QIcon:
    """Ícone do app (barra de tarefas / janela): nuvem verde sobre fundo escuro arredondado."""
    icon = QIcon()
    for size in (16, 24, 32, 48, 64, 128, 256):
        px = QPixmap(size, size)
        px.fill(Qt.GlobalColor.transparent)
        p = QPainter(px)
        p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        r = QRectF(0, 0, size, size)
        grad = QLinearGradient(0, 0, 0, size)
        grad.setColorAt(0, QColor("#16202c"))
        grad.setColorAt(1, QColor("#080b10"))
        p.setBrush(QBrush(grad))
        p.setPen(Qt.PenStyle.NoPen)
        p.drawRoundedRect(r, size * 0.22, size * 0.22)
        glyph = render_logo_icon("#ffffff", size=int(size * 0.66), dpr=1.0, stroke=2.0 if size >= 32 else 2.4)
        off = (size - glyph.width()) / 2
        p.drawPixmap(int(off), int(off), glyph)
        p.end()
        icon.addPixmap(px)
    return icon


# ======================================================================
# FOLHA DE ESTILO (QSS) — menus, tooltips, chip de versão
# ======================================================================
def build_stylesheet(colors: dict = None) -> str:
    c = dict(DEFAULT_COLORS)
    if colors:
        c.update(colors)
    ar, ag, ab = hex_to_rgb(c["accent"])
    accent_rgb = f"{ar},{ag},{ab}"
    light = _is_light(c["bg"])
    menu_bg = c["card"] if not light else c["surface"]

    return f"""
    QMainWindow, #windowContainer {{
        background-color: {c["bg"]};
        border: 1px solid {c["border"]};
    }}
    #windowContainer[maximized="true"] {{ border: none; }}

    #versionChip {{
        color: {c["sub"]};
        background-color: rgba({accent_rgb},0.08);
        border: 1px solid rgba({accent_rgb},0.22);
        border-radius: 10px;
        padding: 2px 9px;
        font-family: {FONT_MONO};
        font-size: 11px;
        font-weight: 600;
    }}

    #updateButton {{
        color: {c["bg"]};
        background-color: {c["accent"]};
        border: 1px solid {c["accent"]};
        border-radius: 10px;
        padding: 2px 9px;
        font-family: {FONT_SANS};
        font-size: 11px;
        font-weight: 700;
    }}
    #updateButton:hover {{ background-color: {c["text"]}; border-color: {c["text"]}; }}
    #updateButton:disabled {{ color: {c["sub"]}; background-color: {c["surface"]}; border-color: {c["border"]}; }}

    QToolTip {{
        background-color: {menu_bg};
        color: {c["text"]};
        border: 1px solid {c["border2"]};
        border-radius: 6px;
        padding: 5px 9px;
        font-family: "{FONT_SANS}";
        font-size: 12px;
    }}

    QMenu {{
        background-color: {menu_bg};
        color: {c["text"]};
        border: 1px solid {c["border2"]};
        border-radius: 12px;
        font-family: "{FONT_SANS}";
        font-size: 13px;
        padding: 7px;
    }}
    QMenu::item {{
        padding: 9px 30px 9px 14px;
        margin: 1px 0;
        border-radius: 8px;
    }}
    QMenu::item:selected {{
        background-color: rgba({accent_rgb},0.14);
        color: {c["accent"]};
    }}
    QMenu::item:disabled {{
        color: {c["sub"]};
        font-size: 10px;
        font-weight: 700;
        padding: 9px 14px 4px 14px;
        background: transparent;
    }}
    QMenu::separator {{
        height: 1px;
        background: {c["border"]};
        margin: 6px 8px;
    }}
    """


# ======================================================================
# BOTÕES DESENHADOS À MÃO (janela + navegação)
#   - ícones vetoriais (nítidos em qualquer DPI, iguais em qualquer PC)
#   - transição suave de hover/pressionado
# ======================================================================
class GlyphButton(QAbstractButton):
    """role: 'win' (min/max/restore), 'close' ou 'nav' (voltar/avançar/recarregar/menu)."""

    def __init__(self, kind: str, role: str, size: tuple, radius: float, cursor=None, parent=None):
        super().__init__(parent)
        self.kind = kind
        self.role = role
        self._radius = radius
        self._hover = 0.0
        self.setFixedSize(*size)
        self.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.setMouseTracking(True)
        if cursor is not None:
            self.setCursor(cursor)
        else:
            self.setCursor(Qt.CursorShape.PointingHandCursor)
        self._anim = QVariantAnimation(self)
        self._anim.setDuration(150)
        self._anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        self._anim.valueChanged.connect(self._on_anim)

    def set_kind(self, kind: str):
        if kind != self.kind:
            self.kind = kind
            self.update()

    def _on_anim(self, value):
        self._hover = float(value)
        self.update()

    def _animate_to(self, target: float):
        self._anim.stop()
        self._anim.setStartValue(self._hover)
        self._anim.setEndValue(target)
        self._anim.start()

    def enterEvent(self, event):
        if self.isEnabled():
            self._animate_to(1.0)
        super().enterEvent(event)

    def leaveEvent(self, event):
        self._animate_to(0.0)
        super().leaveEvent(event)

    def changeEvent(self, event):
        if event.type() == QEvent.Type.EnabledChange and not self.isEnabled():
            self._anim.stop()
            self._hover = 0.0
        super().changeEvent(event)

    # ---- cores -------------------------------------------------
    def _colors(self):
        c = CURRENT
        h = self._hover
        pressed = self.isDown()
        text = qcolor(c["text"])
        icon = qcolor(c["text"], 0.62)
        accent = qcolor(c["accent"])

        if not self.isEnabled():
            return QColor(0, 0, 0, 0), qcolor(c["text"], 0.22)

        if self.role == "close":
            red = qcolor(c["red"])
            bg = QColor(red)
            bg.setAlphaF(h * (0.78 if pressed else 1.0))
            ic = mix(icon, QColor("#ffffff"), h)
        elif self.role == "nav":
            bg = QColor(accent)
            bg.setAlphaF(h * (0.20 if pressed else 0.13))
            ic = mix(icon, accent, h)
        else:
            bg = QColor(text)
            bg.setAlphaF(h * (0.16 if pressed else 0.10))
            ic = mix(icon, text, h)
        return bg, ic

    # ---- desenho -----------------------------------------------
    def paintEvent(self, event):
        bg, ic = self._colors()
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing, True)

        if bg.alphaF() > 0.003:
            p.setPen(Qt.PenStyle.NoPen)
            p.setBrush(bg)
            p.drawRect(QRectF(self.rect()))

        p.translate(self.width() / 2.0, self.height() / 2.0)
        width = 1.7 if self.role == "nav" else 1.35
        pen = QPen(ic)
        pen.setWidthF(width)
        pen.setCapStyle(Qt.PenCapStyle.RoundCap)
        pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
        p.setPen(pen)
        p.setBrush(Qt.BrushStyle.NoBrush)

        k = self.kind
        if k == "minimize":
            p.drawLine(QPointF(-4.6, 0.5), QPointF(4.6, 0.5))
        elif k == "maximize":
            p.drawRoundedRect(QRectF(-4.5, -4.0, 9.0, 9.0), 1.8, 1.8)
        elif k == "restore":
            p.drawRoundedRect(QRectF(-4.8, -2.0, 7.2, 7.2), 1.6, 1.6)
            p.drawPolyline([QPointF(-2.0, -2.6), QPointF(-2.0, -4.6), QPointF(4.8, -4.6),
                            QPointF(4.8, 2.2), QPointF(3.0, 2.2)])
        elif k == "close":
            p.drawLine(QPointF(-4.4, -4.4), QPointF(4.4, 4.4))
            p.drawLine(QPointF(-4.4, 4.4), QPointF(4.4, -4.4))
        elif k in ("back", "forward"):
            s = -1 if k == "back" else 1
            p.drawLine(QPointF(-6.5 * s, 0), QPointF(6.5 * s, 0))
            p.drawPolyline([QPointF(1.6 * s, -5.0), QPointF(6.5 * s, 0), QPointF(1.6 * s, 5.0)])
        elif k == "reload":
            # arco de 300° no sentido horário, com ponta de seta no topo
            path = QPainterPath()
            rect = QRectF(-5.6, -5.6, 11.2, 11.2)
            path.arcMoveTo(rect, 30)
            path.arcTo(rect, 30, -300)
            p.drawPath(path)
            p.drawPolyline([QPointF(-1.9, -8.6), QPointF(1.5, -5.6), QPointF(-1.9, -2.6)])
        elif k == "menu":
            for y in (-5.0, 0.0, 5.0):
                p.drawLine(QPointF(-6.5, y), QPointF(6.5, y))
        p.end()


# ======================================================================
# BARRA DE TÍTULO
# ======================================================================
class UpdateWorker(QThread):
    """Consulta o registro público e, quando pedido, baixa o instalador."""

    result = pyqtSignal(str, object)
    progress = pyqtSignal(int)

    def __init__(self, mode: str, current_version: str, manifest: dict = None):
        super().__init__()
        self.mode = mode
        self.current_version = current_version
        self.manifest = manifest or {}

    @staticmethod
    def _version_key(value: str):
        match = re.match(r"^\s*(\d+(?:\.\d+){0,3})", str(value))
        if not match:
            raise ValueError("Versão inválida no registro de atualizações.")
        return tuple(int(part) for part in match.group(1).split("."))

    @staticmethod
    def _request(url: str):
        req = urllib.request.Request(url, headers={"User-Agent": UPDATE_USER_AGENT})
        return urllib.request.urlopen(req, timeout=30)

    def run(self):
        try:
            if self.mode == "check":
                with self._request(UPDATE_MANIFEST_URL) as response:
                    manifest = json.loads(response.read().decode("utf-8"))
                latest = str(manifest.get("app_version") or manifest.get("version") or "")
                if self._version_key(latest) > self._version_key(self.current_version):
                    installer_version = str(manifest.get("installer_version") or latest)
                    base = urllib.parse.urlsplit(UPDATE_BASE_URL)
                    installer_parts = manifest.get("installer_parts") or []
                    if installer_parts:
                        normalized_parts = []
                        for item in installer_parts:
                            item = {"url": item, "size": 0} if isinstance(item, str) else item
                            part_url = urllib.parse.urljoin(UPDATE_MANIFEST_URL, str(item.get("url", "")))
                            parsed = urllib.parse.urlsplit(part_url)
                            part_size = int(item.get("size", 0))
                            if (parsed.scheme != "https" or parsed.netloc.lower() != base.netloc.lower()
                                    or part_size <= 0 or part_size >= 25_000_000):
                                raise ValueError("Uma parte do instalador é inválida ou excede 25 MB.")
                            normalized_parts.append({"url": part_url, "size": part_size})
                        manifest["installer_parts"] = normalized_parts
                    else:
                        installer_name = (manifest.get("installer_url") or
                                          manifest.get("installer") or "")
                        if not installer_name:
                            raise ValueError("O registro não informa o instalador Windows.")
                        installer_url = urllib.parse.urljoin(UPDATE_MANIFEST_URL, installer_name)
                        parsed = urllib.parse.urlsplit(installer_url)
                        if parsed.scheme != "https" or parsed.netloc.lower() != base.netloc.lower():
                            raise ValueError("O instalador precisa estar hospedado no site oficial.")
                        manifest["installer_url"] = installer_url
                    manifest["app_version"] = latest
                    manifest["installer_version"] = installer_version
                    self.result.emit("available", manifest)
                else:
                    self.result.emit("current", {})
                return

            if self.mode == "download":
                base = urllib.parse.urlsplit(UPDATE_BASE_URL)
                version = str(self.manifest["installer_version"])
                folder = Path(tempfile.gettempdir()) / "AetherTradeUpdates"
                folder.mkdir(parents=True, exist_ok=True)
                destination = folder / f"AetherTrade-Setup-{version}.exe"
                partial = destination.with_suffix(".exe.part")
                installer_parts = self.manifest.get("installer_parts") or []
                received = 0
                digest = hashlib.sha256()
                expected_size = int(self.manifest.get("installer_size", 0))
                with partial.open("wb") as out:
                    if installer_parts:
                        total = sum(int(item["size"]) for item in installer_parts)
                        for item in installer_parts:
                            part_url = str(item["url"])
                            parsed = urllib.parse.urlsplit(part_url)
                            if parsed.scheme != "https" or parsed.netloc.lower() != base.netloc.lower():
                                raise ValueError("Endereço de uma parte do instalador inválido.")
                            part_size = int(item["size"])
                            got = 0
                            with self._request(part_url) as response:
                                while True:
                                    chunk = response.read(1024 * 1024)
                                    if not chunk:
                                        break
                                    out.write(chunk)
                                    digest.update(chunk)
                                    got += len(chunk)
                                    received += len(chunk)
                                    self.progress.emit(min(100, int(received * 100 / total)))
                            if got != part_size:
                                raise ValueError("O download de uma parte do instalador ficou incompleto.")
                    else:
                        installer_url = str(self.manifest["installer_url"])
                        parsed = urllib.parse.urlsplit(installer_url)
                        if parsed.scheme != "https" or parsed.netloc.lower() != base.netloc.lower():
                            raise ValueError("Endereço de download inválido.")
                        with self._request(installer_url) as response:
                            total = int(response.headers.get("Content-Length") or 0)
                            while True:
                                chunk = response.read(1024 * 1024)
                                if not chunk:
                                    break
                                out.write(chunk)
                                digest.update(chunk)
                                received += len(chunk)
                                if total:
                                    self.progress.emit(min(100, int(received * 100 / total)))
                if expected_size and received != expected_size:
                    raise ValueError("O instalador baixado ficou incompleto.")
                expected_hash = str(self.manifest.get("installer_sha256", "")).lower()
                if expected_hash and digest.hexdigest() != expected_hash:
                    raise ValueError("A verificação do instalador falhou.")
                with open(partial, "rb") as downloaded:
                    if downloaded.read(2) != b"MZ":
                        raise ValueError("O arquivo baixado não parece ser um instalador Windows válido.")
                os.replace(partial, destination)
                self.result.emit("downloaded", str(destination))
                return

            raise ValueError("Operação de atualização desconhecida.")
        except Exception as exc:  # rede e arquivo vêm de uma origem externa
            self.result.emit("error", str(exc))


class BrandButton(QWidget):
    """Logo + nome na barra de título. Clique simples emite `clicked`; arrastar
    a janela por cima dela continua funcionando (o clique só vale se o botão
    for solto sem ter virado um arrasto do sistema)."""

    clicked = pyqtSignal()

    def __init__(self, cursor=None, parent=None):
        super().__init__(parent)
        self.setObjectName("brandButton")
        self.setToolTip("Voltar ao início")
        self.setCursor(cursor if cursor is not None else Qt.CursorShape.PointingHandCursor)
        self._pressed = False

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            self._pressed = True
        event.accept()

    def mouseReleaseEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton and self._pressed:
            self._pressed = False
            if self.rect().contains(event.position().toPoint()):
                self.clicked.emit()
        event.accept()

    def mouseDoubleClickEvent(self, event):
        # duplo clique na logo não maximiza a janela: conta como dois cliques
        event.accept()


class TitleBar(QWidget):
    def __init__(self, window: "MainWindow"):
        super().__init__()
        self.win = window
        self.setObjectName("titleBar")
        self.setFixedHeight(TITLE_BAR_HEIGHT)
        self.setMouseTracking(True)
        self._last_edge = None
        self._progress = 0.0
        self._progress_anim = QVariantAnimation(self)
        self._progress_anim.setDuration(260)
        self._progress_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        self._progress_anim.valueChanged.connect(self._on_progress_anim)
        self._fade = 1.0
        self._fade_anim = QVariantAnimation(self)
        self._fade_anim.setDuration(420)
        self._fade_anim.setStartValue(1.0)
        self._fade_anim.setEndValue(0.0)
        self._fade_anim.valueChanged.connect(self._on_fade_anim)

        if window.cursor_pointer:
            self.setCursor(window.cursor_pointer)
        link = window.cursor_link

        layout = QHBoxLayout(self)
        layout.setContentsMargins(16, 0, 0, 0)
        layout.setSpacing(0)

        # --- marca (clicável: Início; se já estiver nele, tela pré-login) ---
        self.brand_btn = BrandButton(link)
        brand_layout = QHBoxLayout(self.brand_btn)
        brand_layout.setContentsMargins(0, 0, 0, 0)
        brand_layout.setSpacing(6)

        self.icon_label = QLabel()
        self.icon_label.setFixedSize(20, 20)
        self.icon_label.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        brand_layout.addWidget(self.icon_label)

        self.brand_label = QLabel()
        self.brand_label.setTextFormat(Qt.TextFormat.RichText)
        self.brand_label.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        brand_layout.addWidget(self.brand_label)

        layout.addWidget(self.brand_btn)
        self.brand_btn.clicked.connect(window.on_brand_clicked)

        layout.addSpacing(16)

        # --- navegação ---
        nav_size = (42, TITLE_BAR_HEIGHT - 1)
        self.back_btn = GlyphButton("back", "nav", nav_size, 0, link)
        self.fwd_btn = GlyphButton("forward", "nav", nav_size, 0, link)
        self.reload_btn = GlyphButton("reload", "nav", nav_size, 0, link)
        self.menu_btn = GlyphButton("menu", "nav", nav_size, 0, link)
        self.back_btn.setToolTip("Voltar  (Alt+←)")
        self.fwd_btn.setToolTip("Avançar  (Alt+→)")
        self.reload_btn.setToolTip("Recarregar  (Ctrl+R)")
        self.menu_btn.setToolTip("Menu")
        for b in (self.back_btn, self.fwd_btn, self.reload_btn, self.menu_btn):
            layout.addWidget(b)

        self.back_btn.clicked.connect(window.go_back)
        self.fwd_btn.clicked.connect(window.go_forward)
        self.reload_btn.clicked.connect(window.reload_site)
        self.menu_btn.clicked.connect(self._open_main_menu)

        layout.addStretch()

        # --- versão ---
        self.version_chip = QLabel(f"v{read_site_version()}" if read_site_version() else "")
        self.version_chip.setObjectName("versionChip")
        self.version_chip.setVisible(bool(self.version_chip.text()))
        self.version_chip.setFixedHeight(20)
        self.version_chip.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.version_chip.setToolTip("Versão do site embutido neste app")
        layout.addWidget(self.version_chip)
        self.update_button = QPushButton("Novo update disponível")
        self.update_button.setObjectName("updateButton")
        self.update_button.setFixedHeight(22)
        self.update_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.update_button.setToolTip("Baixar e instalar a nova versão")
        self.update_button.setVisible(False)
        self.update_button.clicked.connect(window.on_update_button_clicked)
        layout.addWidget(self.update_button)
        layout.addSpacing(10)

        # --- controles de janela ---
        win_size = (46, TITLE_BAR_HEIGHT - 1)
        self.min_btn = GlyphButton("minimize", "win", win_size, 0, link)
        self.max_btn = GlyphButton("maximize", "win", win_size, 0, link)
        self.close_btn = GlyphButton("close", "close", win_size, 0, link)
        self.min_btn.setToolTip("Minimizar")
        self.max_btn.setToolTip("Maximizar")
        self.close_btn.setToolTip("Fechar")
        for b in (self.min_btn, self.max_btn, self.close_btn):
            layout.addWidget(b)

        self.min_btn.clicked.connect(window.showMinimized)
        self.max_btn.clicked.connect(self._toggle_max)
        self.close_btn.clicked.connect(window.close)

        self.refresh_brand()

    # ---- tema ----
    def refresh_brand(self):
        accent, sub = CURRENT["accent"], CURRENT["sub"]
        cloud = CURRENT["text"] if _is_light(CURRENT["bg"]) else "#ffffff"
        self.icon_label.setPixmap(render_logo_icon(cloud, size=20, stroke=1.9))
        self.brand_label.setText(
            f'<span style="font-family:\'{FONT_SANS}\'; font-size:14px; font-weight:700; letter-spacing:.3px;">'
            f'<span style="color:{accent};">Aether</span>'
            f'<span style="color:{sub};">.Trade</span></span>'
        )
        for b in self.findChildren(GlyphButton):
            b.update()
        self.update()

    def update_max_state(self, maximized: bool):
        self.max_btn.set_kind("restore" if maximized else "maximize")
        self.max_btn.setToolTip("Restaurar" if maximized else "Maximizar")

    def update_nav_state(self, can_back: bool, can_forward: bool):
        self.back_btn.setEnabled(can_back)
        self.fwd_btn.setEnabled(can_forward)

    # ---- progresso de carregamento ----
    def set_progress(self, percent: int):
        target = max(0.0, min(1.0, percent / 100.0))
        self._fade_anim.stop()
        self._fade = 1.0
        self._progress_anim.stop()
        self._progress_anim.setStartValue(self._progress if target >= self._progress else 0.0)
        self._progress_anim.setEndValue(target)
        self._progress_anim.start()
        if percent >= 100:
            QTimer.singleShot(280, self._fade_anim.start)

    def _on_progress_anim(self, v):
        self._progress = float(v)
        self.update()

    def _on_fade_anim(self, v):
        self._fade = float(v)
        if self._fade <= 0.001:
            self._progress = 0.0
        self.update()

    # ---- pintura ----
    def paintEvent(self, event):
        c = CURRENT
        w, h = self.width(), self.height()
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing, True)

        base = qcolor(c["surface"])
        light = _is_light(c["bg"])
        top = mix(base, QColor("#ffffff"), 0.03 if not light else 0.5)
        grad = QLinearGradient(0, 0, 0, h)
        grad.setColorAt(0.0, top)
        grad.setColorAt(1.0, base)
        p.fillRect(self.rect(), grad)

        # brilho suave da cor de destaque atrás da marca
        glow = QRadialGradient(QPointF(70, h + 6), 260)
        glow.setColorAt(0.0, qcolor(c["accent"], 0.10 if not light else 0.07))
        glow.setColorAt(1.0, qcolor(c["accent"], 0.0))
        p.fillRect(self.rect(), glow)

        # linha inferior
        p.setPen(qcolor(c["border"], 0.9))
        p.drawLine(0, h - 1, w, h - 1)

        # progresso
        if self._progress > 0.001 and self._fade > 0.001:
            pw = w * self._progress
            g = QLinearGradient(0, 0, max(pw, 1), 0)
            g.setColorAt(0.0, qcolor(c["accent"], 0.0))
            g.setColorAt(0.55, qcolor(c["accent"], 0.85 * self._fade))
            g.setColorAt(1.0, qcolor(lighten_hex(c["accent"], 0.35), self._fade))
            p.fillRect(QRectF(0, h - 2, pw, 2), g)
        p.end()

    # ---- interação ----
    def _open_main_menu(self):
        if self.win.main_menu is None:
            self.win.main_menu = self.win._build_main_menu()
        pos = self.menu_btn.mapToGlobal(self.menu_btn.rect().bottomLeft())
        pos.setY(pos.y() + 4)
        self.win.main_menu.exec(pos)

    def _toggle_max(self):
        if self.win.isMaximized():
            self.win.showNormal()
        else:
            self.win.showMaximized()

    def mouseDoubleClickEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            self._toggle_max()

    def _top_edge_at(self, pos):
        m = RESIZE_MARGIN
        w = self.width()
        left, right = pos.x() <= m, pos.x() >= w - m
        if pos.y() > m:
            return None
        if left:
            return Qt.Edge.TopEdge | Qt.Edge.LeftEdge
        if right:
            return Qt.Edge.TopEdge | Qt.Edge.RightEdge
        return Qt.Edge.TopEdge

    def mouseMoveEvent(self, event):
        if event.buttons() == Qt.MouseButton.NoButton and not self.win.isMaximized():
            edge = self._top_edge_at(event.position().toPoint())
            if edge != self._last_edge:
                self._last_edge = edge
                self.setCursor(_cursor_for_edge(edge) if edge else (self.win.cursor_pointer or Qt.CursorShape.ArrowCursor))
        super().mouseMoveEvent(event)

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            handle = self.win.windowHandle()
            if handle is not None:
                edge = None if self.win.isMaximized() else self._top_edge_at(event.position().toPoint())
                if edge:
                    handle.startSystemResize(edge)
                else:
                    handle.startSystemMove()
            event.accept()


def _cursor_for_edge(edge):
    if edge is None:
        return Qt.CursorShape.ArrowCursor
    diag1 = Qt.Edge.TopEdge | Qt.Edge.LeftEdge
    diag3 = Qt.Edge.TopEdge | Qt.Edge.RightEdge
    if edge == diag1:
        return Qt.CursorShape.SizeFDiagCursor
    if edge == diag3:
        return Qt.CursorShape.SizeBDiagCursor
    return Qt.CursorShape.SizeVerCursor


# ======================================================================
# MENU ARREDONDADO
# ======================================================================
class AetherMenu(QMenu):
    """QMenu com fundo translúcido, pra o border-radius do QSS aparecer de verdade."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowFlags(self.windowFlags() | Qt.WindowType.FramelessWindowHint
                            | Qt.WindowType.NoDropShadowWindowHint)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)


def add_menu_header(menu: QMenu, text: str):
    act = menu.addAction(text.upper())
    act.setEnabled(False)
    return act


# ======================================================================
# PÁGINA / WEBVIEW
# ======================================================================
class AdBlocker(QWebEngineUrlRequestInterceptor):
    """Bloqueia anúncios e conserta caminhos absolutos do site em file://."""

    def interceptRequest(self, info):
        url = info.requestUrl()
        if url.scheme() == "file":
            # páginas informativas (/sobre, /aprender/...) usam "/css/pages.css",
            # que em file:// aponta pra raiz do disco -- redireciona pra site/
            if not is_inside_site(url):
                mapped = map_to_site(url)
                if mapped is not None:
                    info.redirect(mapped)
            return
        host = url.host().lower()
        for d in BLOCKED_HOSTS:
            if host == d or host.endswith("." + d):
                info.block(True)
                return


def map_to_site(url: QUrl):
    """Converte links absolutos do site ('/sobre', '/aprender/') -- que viram
    file:///sobre ao rodar de arquivo -- na página correspondente em site/."""
    local = url.toLocalFile().replace("\\", "/")
    local = re.sub(r"^[A-Za-z]:", "", local)
    rel = local.lstrip("/")
    if rel == "" or rel.endswith("/"):
        rel += "index.html"
    elif "." not in os.path.basename(rel):
        rel += ".html"
    candidate = os.path.join(site_dir(), *rel.split("/"))
    if not os.path.isfile(candidate):
        return None
    mapped = QUrl.fromLocalFile(candidate)
    if url.hasQuery():
        mapped.setQuery(url.query())
    if url.hasFragment():
        mapped.setFragment(url.fragment())
    return mapped


def is_inside_site(url: QUrl) -> bool:
    path = os.path.normcase(os.path.abspath(url.toLocalFile()))
    base = os.path.normcase(os.path.abspath(site_dir()))
    return path == base or path.startswith(base + os.sep)


class AetherPage(QWebEnginePage):
    def acceptNavigationRequest(self, url, nav_type, is_main_frame):
        if not is_main_frame:
            return True
        scheme = url.scheme()
        if scheme in ("http", "https"):
            if (url.host().lower() == "aajyzlminztiizzxxxss.supabase.co"
                    and url.path().startswith("/auth/v1/authorize")):
                QDesktopServices.openUrl(url)
                return False
            if nav_type == QWebEnginePage.NavigationType.NavigationTypeLinkClicked:
                QDesktopServices.openUrl(url)   # links externos -> navegador padrão
                return False
            return True
        if scheme in ("mailto", "tel"):
            QDesktopServices.openUrl(url)
            return False
        if scheme == "aethertrade":
            # OAuth do shell retorna por esta URI customizada; mantemos o callback
            # dentro da mesma WebView para preservar PKCE e a sessão local.
            if url.host().lower() == "oauth" and url.path() == "/callback":
                target = site_index_url()
                if url.hasQuery():
                    target.setQuery(url.query())
                if url.hasFragment():
                    target.setFragment(url.fragment())
                QTimer.singleShot(0, lambda: self.setUrl(target))
            return False
        if scheme == "file" and not is_inside_site(url):
            mapped = map_to_site(url)
            if mapped is not None:
                QTimer.singleShot(0, lambda: self.setUrl(mapped))
            return False
        return True

    def createWindow(self, window_type):
        # target="_blank" / window.open: redireciona pro mesmo tratamento acima,
        # sem abrir uma segunda janela dentro do app.
        proxy = _LinkProxyPage(self.profile(), self)
        return proxy


class _LinkProxyPage(QWebEnginePage):
    def __init__(self, profile, owner: AetherPage):
        super().__init__(profile, owner)
        self._owner = owner

    def acceptNavigationRequest(self, url, nav_type, is_main_frame):
        scheme = url.scheme()
        if scheme in ("http", "https", "mailto", "tel"):
            QDesktopServices.openUrl(url)
        elif scheme == "file":
            target = url if is_inside_site(url) else map_to_site(url)
            if target is not None:
                QTimer.singleShot(0, lambda: self._owner.setUrl(target))
        QTimer.singleShot(0, self.deleteLater)
        return False


class AetherWebView(QWebEngineView):
    def __init__(self, window: "MainWindow"):
        super().__init__()
        self.win = window

    def contextMenuEvent(self, event):
        menu = AetherMenu(self)
        page = self.page()

        act_back = menu.addAction("Voltar")
        act_back.setEnabled(page.history().canGoBack())
        act_back.triggered.connect(self.win.go_back)

        act_fwd = menu.addAction("Avançar")
        act_fwd.setEnabled(page.history().canGoForward())
        act_fwd.triggered.connect(self.win.go_forward)

        act_reload = menu.addAction("Recarregar")
        act_reload.triggered.connect(self.win.reload_site)

        menu.addSeparator()

        act_copy = menu.addAction("Copiar")
        act_copy.setEnabled(page.action(QWebEnginePage.WebAction.Copy).isEnabled())
        act_copy.triggered.connect(lambda: page.triggerAction(QWebEnginePage.WebAction.Copy))

        act_paste = menu.addAction("Colar")
        act_paste.triggered.connect(lambda: page.triggerAction(QWebEnginePage.WebAction.Paste))

        menu.addSeparator()

        zoom_in = menu.addAction("Aumentar zoom")
        zoom_in.triggered.connect(lambda: self.win.change_zoom(ZOOM_STEP))
        zoom_out = menu.addAction("Diminuir zoom")
        zoom_out.triggered.connect(lambda: self.win.change_zoom(-ZOOM_STEP))

        if getattr(sys, "aether_dev_mode", False):
            menu.addSeparator()
            act_inspect = menu.addAction("Inspecionar elemento (dev)")
            act_inspect.triggered.connect(lambda: page.triggerAction(QWebEnginePage.WebAction.InspectElement))

        menu.exec(event.globalPos())


class SimpleContainer(QWidget):
    def __init__(self, host: "MainWindow"):
        super().__init__()
        self.host = host
        self.setObjectName("windowContainer")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)


# ======================================================================
# PONTE DE REDIMENSIONAR (QWebChannel) — ver site/js/native-resize.js
# ======================================================================
class ResizeBridge(QObject):
    _EDGES = {
        "n": Qt.Edge.TopEdge,
        "s": Qt.Edge.BottomEdge,
        "e": Qt.Edge.RightEdge,
        "w": Qt.Edge.LeftEdge,
        "ne": Qt.Edge.TopEdge | Qt.Edge.RightEdge,
        "nw": Qt.Edge.TopEdge | Qt.Edge.LeftEdge,
        "se": Qt.Edge.BottomEdge | Qt.Edge.RightEdge,
        "sw": Qt.Edge.BottomEdge | Qt.Edge.LeftEdge,
    }

    def __init__(self, window: "MainWindow"):
        super().__init__()
        self.window = window

    @pyqtSlot(str)
    def set_cursor_type(self, cursor_type: str):
        self.window.set_content_cursor(cursor_type)

    @pyqtSlot(bool)
    def set_busy_cursor(self, active: bool):
        self.window.set_busy_cursor(active)

    @pyqtSlot(str)
    def start_resize(self, edge_name: str):
        edge = self._EDGES.get(edge_name)
        if edge is None or self.window.isMaximized():
            return
        handle = self.window.windowHandle()
        if handle is not None:
            handle.startSystemResize(edge)


# ======================================================================
# JANELA PRINCIPAL
# ======================================================================
class MainWindow(QMainWindow):
    def __init__(self, oauth_server=None, oauth_callback: QUrl = None):
        super().__init__()
        self.oauth_server = oauth_server
        if self.oauth_server is not None:
            self.oauth_server.newConnection.connect(self._handle_oauth_connection)
        self.settings = QSettings(ORG_NAME, APP_NAME)

        self.setWindowFlags(self.windowFlags() | Qt.WindowType.FramelessWindowHint)
        self.setMinimumSize(*MIN_WINDOW_SIZE)
        self.resize(*self._restore_window_size())
        self.setWindowTitle(APP_NAME)

        self.cursor_pointer = load_cursor(CURSOR_POINTER_FILE)
        self.cursor_link = load_cursor(CURSOR_LINK_FILE)
        self.cursor_text = load_cursor(CURSOR_TEXT_FILE)
        self.cursor_shapes = {
            "default": self.cursor_pointer or QCursor(Qt.CursorShape.ArrowCursor),
            "pointer": self.cursor_link or QCursor(Qt.CursorShape.PointingHandCursor),
            "text": self.cursor_text or QCursor(Qt.CursorShape.IBeamCursor),
            "progress": QCursor(Qt.CursorShape.WaitCursor),
            "ew-resize": QCursor(Qt.CursorShape.SizeHorCursor),
            "ns-resize": QCursor(Qt.CursorShape.SizeVerCursor),
            "nesw-resize": QCursor(Qt.CursorShape.SizeBDiagCursor),
            "nwse-resize": QCursor(Qt.CursorShape.SizeFDiagCursor),
            "move": QCursor(Qt.CursorShape.SizeAllCursor),
        }
        self._content_cursor_type = "default"
        self._loading_cursor_frames = load_loading_cursor_frames()
        self._loading_cursor_index = 0
        self._loading_cursor_timer = QTimer(self)
        self._loading_cursor_timer.timeout.connect(self._advance_loading_cursor)
        self._busy_count = 0

        if self.cursor_pointer:
            self.setCursor(self.cursor_pointer)

        self._native_border_handled = False

        self.container = SimpleContainer(self)
        self.container.setProperty("maximized", False)
        outer = QVBoxLayout(self.container)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)

        self.main_menu = None

        self.title_bar = TitleBar(self)
        outer.addWidget(self.title_bar)

        self.web_view = AetherWebView(self)
        self.web_view.setCursor(self.cursor_shapes["default"])

        profile_dir = os.path.join(
            os.getenv("LOCALAPPDATA", os.path.expanduser("~")), APP_NAME, "webprofile"
        )
        os.makedirs(profile_dir, exist_ok=True)
        self.web_profile = QWebEngineProfile(APP_NAME, self)
        self.web_profile.setPersistentStoragePath(profile_dir)
        self.web_profile.setPersistentCookiesPolicy(
            QWebEngineProfile.PersistentCookiesPolicy.ForcePersistentCookies
        )
        self._ad_blocker = AdBlocker(self)
        self.web_profile.setUrlRequestInterceptor(self._ad_blocker)

        page = AetherPage(self.web_profile, self.web_view)
        self.web_view.setPage(page)
        self._install_desktop_css(page)
        self._install_file_protocol_shim(page)

        self.resize_bridge = ResizeBridge(self)
        self.web_channel = QWebChannel(page)
        self.web_channel.registerObject("resizeBridge", self.resize_bridge)
        page.setWebChannel(self.web_channel)

        page.loadStarted.connect(self._on_load_started)
        page.loadProgress.connect(self.title_bar.set_progress)
        page.loadFinished.connect(self._on_load_finished)
        page.urlChanged.connect(lambda _u: self._refresh_nav_state())

        s = self.web_view.settings()
        s.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, True)
        s.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessFileUrls, True)
        s.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanAccessClipboard, True)
        s.setAttribute(QWebEngineSettings.WebAttribute.ScrollAnimatorEnabled, True)

        outer.addWidget(self.web_view, stretch=1)
        self.setCentralWidget(self.container)

        self.web_view.setUrl(site_index_url(oauth_callback))
        self.web_view.setZoomFactor(self._restore_zoom())

        self._build_shortcuts()
        self.setMouseTracking(True)
        self._refresh_nav_state()

        # Reajuste do layout da página quando a janela muda de tamanho/estado
        # (janela <-> maximizada <-> tela cheia). Com janela sem moldura, o
        # QWebEngineView às vezes mantém o viewport antigo e o site fica cortado.
        self._relayout_timer = QTimer(self)
        self._relayout_timer.setSingleShot(True)
        self._relayout_timer.setInterval(60)
        self._relayout_timer.timeout.connect(self._sync_web_layout)

        self._last_theme_colors = None
        self._theme_timer = QTimer(self)
        self._theme_timer.timeout.connect(self._poll_theme)
        self._theme_timer.start(THEME_POLL_INTERVAL_MS)

        self._update_worker = None
        self._pending_update = None
        self._update_timer = QTimer(self)
        self._update_timer.timeout.connect(self.check_for_updates)
        self._update_timer.start(UPDATE_CHECK_INTERVAL_MS)
        QTimer.singleShot(12_000, self.check_for_updates)

    # ------------------------------------------------------------
    # ATUALIZAÇÃO DO APP — registro público em /downloads/latest.json
    # ------------------------------------------------------------
    def _handle_oauth_connection(self):
        while self.oauth_server.hasPendingConnections():
            channel = self.oauth_server.nextPendingConnection()
            if not channel.waitForReadyRead(1000):
                channel.deleteLater()
                continue
            raw = bytes(channel.readAll()).decode("utf-8", "replace").strip()
            callback = QUrl(raw)
            if (callback.scheme() == "aethertrade" and callback.host().lower() == "oauth"
                    and callback.path() == "/callback"):
                self.web_view.setUrl(site_index_url(callback))
            self.showNormal()
            self.raise_()
            self.activateWindow()
            channel.disconnectFromServer()
            channel.deleteLater()

    def check_for_updates(self):
        if self._update_worker is not None:
            return
        worker = UpdateWorker("check", read_site_version())
        self._start_update_worker(worker)

    def on_update_button_clicked(self):
        if self._update_worker is not None:
            return
        if self._pending_update:
            self.title_bar.update_button.setEnabled(False)
            self.title_bar.update_button.setText("Baixando…")
            worker = UpdateWorker("download", read_site_version(), self._pending_update)
            worker.progress.connect(self._on_update_download_progress)
            self._start_update_worker(worker)
        else:
            self.check_for_updates()

    def _start_update_worker(self, worker: UpdateWorker):
        self._update_worker = worker
        worker.result.connect(self._on_update_result)
        worker.finished.connect(lambda w=worker: self._clear_update_worker(w))
        worker.finished.connect(worker.deleteLater)
        worker.start()

    def _clear_update_worker(self, worker):
        if self._update_worker is worker:
            self._update_worker = None

    def _on_update_result(self, status: str, value):
        button = self.title_bar.update_button
        if status == "available":
            self._pending_update = value
            version = value.get("app_version", "")
            button.setText(f"Atualização v{version} · baixar")
            button.setToolTip("Baixar e instalar a nova versão do AetherTrade")
            button.setEnabled(True)
            button.setVisible(True)
        elif status == "current":
            self._pending_update = None
            button.setVisible(False)
        elif status == "downloaded":
            self._open_update_installer(str(value))
        elif status == "error":
            button.setEnabled(True)
            if self._pending_update:
                button.setText("Tentar baixar novamente")
                button.setToolTip(str(value))
            # A falha de checagem fica silenciosa para não interromper o uso.

    def _on_update_download_progress(self, percent: int):
        self.title_bar.update_button.setText(f"Baixando atualização… {percent}%")

    def _open_update_installer(self, installer_path: str):
        try:
            flags = (getattr(subprocess, "DETACHED_PROCESS", 0) |
                     getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
            subprocess.Popen([installer_path, "--update"], cwd=os.path.dirname(installer_path),
                             creationflags=flags, close_fds=True)
            # O instalador encerra qualquer instância ainda aberta antes de copiar os arquivos.
            QTimer.singleShot(250, self.close)
        except OSError as exc:
            self.title_bar.update_button.setEnabled(True)
            self.title_bar.update_button.setText("Falha ao abrir instalador")
            QMessageBox.warning(self, "Atualização", f"Não foi possível abrir o instalador:\n{exc}")

    # ------------------------------------------------------------
    # CSS DE DESKTOP — injetado por cima do site (site/ fica intacto)
    # ------------------------------------------------------------
    def _install_desktop_css(self, page: QWebEnginePage):
        try:
            with open(resource_path(os.path.join("shell_assets", "desktop.css")), encoding="utf-8") as f:
                css = f.read()
        except OSError:
            return
        js = (
            "(function(){var css=" + json.dumps(css) + ";"
            "function add(){if(document.getElementById('aether-desktop-css'))return;"
            "var s=document.createElement('style');s.id='aether-desktop-css';s.textContent=css;"
            "(document.head||document.documentElement).appendChild(s);}"
            "if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',add);}else{add();}"
            "})();"
        )
        script = QWebEngineScript()
        script.setName("aether-desktop-css")
        script.setSourceCode(js)
        script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentReady)
        script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
        script.setRunsOnSubFrames(False)
        page.scripts().insert(script)

    # ------------------------------------------------------------
    # COMPATIBILIDADE COM file:// — o site (2.15.0+) atualiza a URL com
    # history.replaceState('/dashboard'), que o Chromium bloqueia em
    # file:// (SecurityError) e derrubava o resto do código de entrada.
    # Este shim engole o erro só dentro do app; o site fica intacto.
    # ------------------------------------------------------------
    def _install_file_protocol_shim(self, page: QWebEnginePage):
        js = (
            "(function(){if(location.protocol!=='file:')return;"
            "['replaceState','pushState'].forEach(function(n){"
            "var orig=history[n];if(!orig)return;"
            "history[n]=function(state,title,url){"
            "try{return orig.call(history,state,title,url);}"
            "catch(e){try{return orig.call(history,state,title);}catch(e2){}}};});})();"
        )
        script = QWebEngineScript()
        script.setName("aether-file-shim")
        script.setSourceCode(js)
        script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentCreation)
        script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
        script.setRunsOnSubFrames(False)
        page.scripts().insert(script)

    # ------------------------------------------------------------
    # MENU PRINCIPAL
    # ------------------------------------------------------------
    def _build_main_menu(self) -> QMenu:
        menu = AetherMenu(self)
        menu.setMinimumWidth(250)

        add_menu_header(menu, "Navegar")

        act_home = QAction("Ir para o Início", self)
        act_home.setShortcut(QKeySequence("Ctrl+H"))
        act_home.triggered.connect(lambda: self.run_js("switchView('home')"))
        menu.addAction(act_home)

        act_dashboard = QAction("Abrir Dashboard", self)
        act_dashboard.setShortcut(QKeySequence("Ctrl+D"))
        act_dashboard.triggered.connect(lambda: self.run_js("switchView('dashboard')"))
        menu.addAction(act_dashboard)

        menu.addSeparator()

        act_reload = QAction("Recarregar", self)
        act_reload.setShortcut(QKeySequence("Ctrl+R"))
        act_reload.triggered.connect(self.reload_site)
        menu.addAction(act_reload)

        menu.addSeparator()

        act_logout = QAction("Sair da conta", self)
        act_logout.triggered.connect(lambda: self.run_js("logOut()"))
        menu.addAction(act_logout)

        act_quit = QAction("Fechar AetherTrade", self)
        act_quit.setShortcut(QKeySequence("Ctrl+Q"))
        act_quit.triggered.connect(self.close)
        menu.addAction(act_quit)

        add_menu_header(menu, "Editar")

        act_copy = QAction("Copiar", self)
        act_copy.setShortcut(QKeySequence.StandardKey.Copy)
        act_copy.triggered.connect(lambda: self.web_view.page().triggerAction(QWebEnginePage.WebAction.Copy))
        menu.addAction(act_copy)

        act_paste = QAction("Colar", self)
        act_paste.setShortcut(QKeySequence.StandardKey.Paste)
        act_paste.triggered.connect(lambda: self.web_view.page().triggerAction(QWebEnginePage.WebAction.Paste))
        menu.addAction(act_paste)

        act_selectall = QAction("Selecionar tudo", self)
        act_selectall.setShortcut(QKeySequence.StandardKey.SelectAll)
        act_selectall.triggered.connect(lambda: self.web_view.page().triggerAction(QWebEnginePage.WebAction.SelectAll))
        menu.addAction(act_selectall)

        add_menu_header(menu, "Exibir")

        act_zoom_in = QAction("Aumentar escala da interface", self)
        act_zoom_in.setShortcut(QKeySequence("Ctrl+="))
        act_zoom_in.triggered.connect(lambda: self.change_zoom(ZOOM_STEP))
        menu.addAction(act_zoom_in)

        act_zoom_out = QAction("Diminuir escala da interface", self)
        act_zoom_out.setShortcut(QKeySequence("Ctrl+-"))
        act_zoom_out.triggered.connect(lambda: self.change_zoom(-ZOOM_STEP))
        menu.addAction(act_zoom_out)

        act_zoom_reset = QAction("Restaurar escala padrão", self)
        act_zoom_reset.setShortcut(QKeySequence("Ctrl+0"))
        act_zoom_reset.triggered.connect(lambda: self.set_zoom(ZOOM_DEFAULT))
        menu.addAction(act_zoom_reset)

        act_full = QAction("Tela cheia", self)
        act_full.setShortcut(QKeySequence("F11"))
        act_full.triggered.connect(self._toggle_fullscreen)
        menu.addAction(act_full)

        menu.addSeparator()

        act_about = QAction("Sobre o AetherTrade", self)
        act_about.triggered.connect(lambda: self.run_js("openAbout()"))
        menu.addAction(act_about)

        # registra na janela pra os atalhos funcionarem com o menu fechado
        # (as ações-cabeçalho, desabilitadas, ficam de fora)
        self.addActions([a for a in menu.actions() if a.isEnabled() and not a.isSeparator()])
        return menu

    def _build_shortcuts(self):
        # atalhos de navegação e de menu funcionam desde o início, não só
        # depois do primeiro clique no ☰
        extra = (
            ("Alt+Left", self.go_back),
            ("Alt+Right", self.go_forward),
            ("F5", self.reload_site),
        )
        for seq, slot in extra:
            act = QAction(self)
            act.setShortcut(QKeySequence(seq))
            act.triggered.connect(slot)
            self.addAction(act)
        if self.main_menu is None:
            self.main_menu = self._build_main_menu()

    # ------------------------------------------------------------
    # AÇÕES
    # ------------------------------------------------------------
    def run_js(self, code: str):
        self.web_view.page().runJavaScript(code)

    # Mesmo comportamento da logo do site: dentro do app, fora do Início →
    # volta pro Início; já no Início → volta pra tela de antes do login.
    _BRAND_CLICK_JS = (
        "(function(){"
        "var d=document.getElementById('dashboard');"
        "var inApp=!!(d&&d.classList.contains('enter'));"
        "if(inApp&&typeof currentView!=='undefined'&&currentView!=='home'){"
        "if(typeof switchView==='function')switchView('home');"
        "}else if(typeof goHome==='function'){goHome();}"
        "})();"
    )

    def on_brand_clicked(self):
        self.run_js(self._BRAND_CLICK_JS)

    def go_back(self):
        if self.web_view.page().history().canGoBack():
            self.web_view.back()

    def go_forward(self):
        if self.web_view.page().history().canGoForward():
            self.web_view.forward()

    def _refresh_nav_state(self):
        hist = self.web_view.page().history()
        self.title_bar.update_nav_state(hist.canGoBack(), hist.canGoForward())

    def reload_site(self):
        name = os.path.basename(self.web_view.url().path())
        if name == "offline.html" or not self.web_view.url().isValid() or self.web_view.url().isEmpty():
            self.web_view.setUrl(site_index_url())
        else:
            self.web_view.reload()

    def _on_load_started(self):
        self.set_busy_cursor(True)
        self.title_bar.set_progress(6)

    def _on_load_finished(self, ok: bool):
        self.set_busy_cursor(False)
        self._refresh_nav_state()

    # ------------------------------------------------------------
    # TEMA DINÂMICO — lê as CSS custom properties do site
    # ------------------------------------------------------------
    _THEME_JS = """
    (function () {
        if (!document.body) return null;
        var s = getComputedStyle(document.body);
        function v(name, fallback) {
            var val = s.getPropertyValue(name).trim();
            return val || fallback;
        }
        return {
            bg:      v('--bg', '#080b10'),
            surface: v('--surface', '#0e1219'),
            card:    v('--card', '#111720'),
            border:  v('--border', '#1a2030'),
            border2: v('--border2', '#222a3a'),
            text:    v('--text', '#d4dde8'),
            sub:     v('--sub', '#5a6478'),
            accent:  v('--green', '#00e57a'),
            red:     v('--red', '#ff4d6a'),
            paperMode: document.body.classList.contains('paper-mode')
        };
    })()
    """

    def _poll_theme(self):
        self.web_view.page().runJavaScript(self._THEME_JS, self._apply_theme_from_js)

    def _apply_theme_from_js(self, result):
        if not isinstance(result, dict):
            return
        colors = {}
        for key in DEFAULT_COLORS:
            value = result.get(key)
            if isinstance(value, str) and HEX_RE.match(value):
                colors[key] = value
        if not colors:
            return

        fingerprint = (tuple(sorted(colors.items())), bool(result.get("paperMode")))
        if fingerprint == self._last_theme_colors:
            return
        self._last_theme_colors = fingerprint

        CURRENT.update(colors)
        QApplication.instance().setStyleSheet(build_stylesheet(CURRENT))
        self.title_bar.refresh_brand()

    # ------------------------------------------------------------
    # CURSOR DE "CARREGANDO"
    # ------------------------------------------------------------
    def set_busy_cursor(self, active: bool):
        if active:
            self._busy_count += 1
        else:
            self._busy_count = max(0, self._busy_count - 1)

        if self._busy_count > 0:
            if self._loading_cursor_frames:
                if not self._loading_cursor_timer.isActive():
                    self._loading_cursor_index = 0
                    self._apply_loading_cursor(self._loading_cursor_frames[0])
                    self._loading_cursor_timer.start(int(1000 / CURSOR_LOADING_FPS))
            else:
                QApplication.instance().setOverrideCursor(Qt.CursorShape.BusyCursor)
        else:
            self._loading_cursor_timer.stop()
            if self._loading_cursor_frames:
                self.set_content_cursor(self._content_cursor_type)
            else:
                QApplication.instance().restoreOverrideCursor()

    def _advance_loading_cursor(self):
        if not self._loading_cursor_frames:
            return
        self._loading_cursor_index = (self._loading_cursor_index + 1) % len(self._loading_cursor_frames)
        self._apply_loading_cursor(self._loading_cursor_frames[self._loading_cursor_index])

    def _apply_loading_cursor(self, cursor):
        self.setCursor(cursor)
        if hasattr(self, "web_view"):
            self.web_view.setCursor(cursor)

    def set_content_cursor(self, cursor_type: str):
        if cursor_type not in self.cursor_shapes:
            cursor_type = "default"
        self._content_cursor_type = cursor_type
        if self._busy_count:
            return
        cursor = self.cursor_shapes[cursor_type]
        self.setCursor(cursor)
        if hasattr(self, "web_view"):
            self.web_view.setCursor(cursor)

    # ------------------------------------------------------------
    # ZOOM / TAMANHO
    # ------------------------------------------------------------
    def change_zoom(self, delta: float):
        self.set_zoom(self.web_view.zoomFactor() + delta)

    def set_zoom(self, value: float):
        value = max(ZOOM_MIN, min(ZOOM_MAX, round(value, 2)))
        self.web_view.setZoomFactor(value)
        self.settings.setValue("zoom_factor", value)

    def _restore_zoom(self) -> float:
        try:
            return float(self.settings.value("zoom_factor", ZOOM_DEFAULT))
        except (TypeError, ValueError):
            return ZOOM_DEFAULT

    def _restore_window_size(self):
        try:
            w = int(self.settings.value("window_w", DEFAULT_WINDOW_SIZE[0]))
            h = int(self.settings.value("window_h", DEFAULT_WINDOW_SIZE[1]))
        except (TypeError, ValueError):
            return DEFAULT_WINDOW_SIZE
        return (max(w, MIN_WINDOW_SIZE[0]), max(h, MIN_WINDOW_SIZE[1]))

    def _toggle_fullscreen(self):
        if self.isFullScreen():
            self.showNormal()
        else:
            self.showFullScreen()

    # ------------------------------------------------------------
    # EVENTOS DA JANELA
    # ------------------------------------------------------------
    def changeEvent(self, event):
        if event.type() == QEvent.Type.WindowStateChange:
            maximized = self.isMaximized() or self.isFullScreen()
            self.title_bar.update_max_state(self.isMaximized())
            self.container.setProperty("maximized", maximized)
            self.container.style().unpolish(self.container)
            self.container.style().polish(self.container)
            # o Windows anima maximizar/restaurar: sincroniza agora e de novo no fim
            self._schedule_web_relayout()
            QTimer.singleShot(250, self._sync_web_layout)
        super().changeEvent(event)

    def resizeEvent(self, event):
        super().resizeEvent(event)
        if hasattr(self, "_relayout_timer"):
            self._schedule_web_relayout()

    def _schedule_web_relayout(self):
        self._relayout_timer.start()

    def _sync_web_layout(self):
        """Força o QWebEngineView a ocupar a área atual e o site a recalcular o layout."""
        layout = self.container.layout()
        if layout is not None:
            layout.invalidate()
            layout.activate()
        self.web_view.updateGeometry()
        self.web_view.update()
        self.web_view.page().runJavaScript(
            "window.dispatchEvent(new Event('resize'));"
        )

    def showEvent(self, event):
        super().showEvent(event)
        if not self._native_border_handled:
            self._native_border_handled = True
            polish_native_window(int(self.winId()))

    def closeEvent(self, event):
        if not (self.isMaximized() or self.isFullScreen()):
            self.settings.setValue("window_w", self.width())
            self.settings.setValue("window_h", self.height())
        super().closeEvent(event)


def _oauth_callback_from_args():
    for arg in sys.argv[1:]:
        callback = QUrl(arg)
        if (callback.scheme() == "aethertrade" and callback.host().lower() == "oauth"
                and callback.path() == "/callback"):
            return callback
    return None


def _claim_app_instance():
    server = QLocalServer()
    if server.listen(OAUTH_SERVER_NAME):
        return server
    callback = _oauth_callback_from_args()
    client = QLocalSocket()
    client.connectToServer(OAUTH_SERVER_NAME)
    if client.waitForConnected(500):
        message = callback.toString() if callback is not None else "activate"
        client.write(message.encode("utf-8"))
        client.waitForBytesWritten(1000)
        client.disconnectFromServer()
        return None
    # A previous process may have exited before Qt removed its local socket.
    QLocalServer.removeServer(OAUTH_SERVER_NAME)
    if server.listen(OAUTH_SERVER_NAME):
        return server
    return None


def main():
    if len(sys.argv) > 1 and "--dev" in sys.argv[1:]:
        sys.aether_dev_mode = True

    # PRECISA vir antes de criar o QApplication (evita crash nativo do QtWebEngine)
    QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts)

    set_app_user_model_id()
    app = QApplication(sys.argv)
    app.setStyleSheet(build_stylesheet())
    app.setApplicationName(APP_NAME)
    app.setWindowIcon(build_app_icon())

    oauth_server = _claim_app_instance()
    if oauth_server is None:
        return
    window = MainWindow(oauth_server, _oauth_callback_from_args())
    window.setWindowIcon(app.windowIcon())
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
