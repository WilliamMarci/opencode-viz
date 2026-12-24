"""Textual style lab for opencode-visualize.

This is a viewer, not a chart renderer: every preview is produced by the same
TypeScript core that runs inside the OpenCode TUI plugin.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from pathlib import Path
from typing import Any

from rich.text import Text
from textual import events, on
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Container, Horizontal, Vertical, VerticalScroll
from textual.widgets import Button, Footer, Header, Static

from viz_worker import ROOT, VizWorker, WorkerError

WIDTH_OPTIONS = [36, 44, 52, 60]
THEME_OPTIONS = ["midnight", "paper", "mono"]
THEME_LABELS = {"midnight": "Midnight", "paper": "Paper", "mono": "Mono"}
STYLE_COLORS = {
    "midnight": ["#7aa2f7", "#9ece6a", "#e0af68", "#f7768e"],
    "paper": ["#2563eb", "#15803d", "#c2660c", "#dc2626"],
    "mono": ["#e0e0e0", "#c4c4c4", "#a8a8a8", "#f0f0f0"],
}
SNAPSHOT_DIR = ROOT / ".snapshots"


def card_title(index: int, card: dict[str, Any], palette: str = "midnight") -> Text:
    colors = STYLE_COLORS.get(palette, STYLE_COLORS["midnight"])
    marker = "●" if palette != "mono" else "○"
    text = Text()
    text.append(f"{marker} ", style=f"bold {colors[index % len(colors)]}")
    text.append(f"{index + 1:02d}  ", style="bold")
    text.append(str(card["style"]), style="bold")
    text.append(" · ")
    text.append(str(card["name"]), style="bold")
    text.append(f" — {card['tagline']}", style="dim")
    if not card.get("ok", True):
        text.append("   ⚠ 渲染诊断", style="bold #f7768e")
    return text


def card_body(card: dict[str, Any], plain: bool) -> Text:
    if plain:
        return Text(card["plain"], no_wrap=True)
    return Text.from_ansi(card["ansi"])


class PreviewScroll(VerticalScroll):
    """The scrollable viewport; its Resize is the reliable signal for layout changes."""

    def on_resize(self, event: events.Resize) -> None:
        owner = self.app
        if isinstance(owner, VisualizeLab):
            owner.handle_viewport_resize()


class StyleCard(Vertical):
    """One style variant: header line + ANSI/plain rendering."""

    def __init__(self, index: int, card: dict[str, Any], plain: bool, palette: str = "midnight") -> None:
        super().__init__(classes="style-card")
        self._index = index
        self._card = card
        self._plain = plain
        self._palette = palette

    def compose(self) -> ComposeResult:
        yield Static(card_title(self._index, self._card, self._palette), classes="card-title")
        yield Static(card_body(self._card, self._plain), classes="viz-preview")


class VisualizeLab(App[None]):
    TITLE = "opencode-visualize"
    SUB_TITLE = "style lab · 9 preview boards · rendered by the TypeScript core"
    CSS = """
    Screen { background: $surface; }
    Header { background: $panel; color: $text; }
    Footer { background: $panel; color: $text-muted; }
    #type-bar {
        height: 3;
        padding: 0 1;
        background: $panel;
        align: left middle;
    }
    .bar-label { width: auto; height: 1; color: $text-muted; padding: 0 1 0 0; }
    .type-button {
        height: 1;
        width: auto;
        min-width: 0;
        border: none;
        padding: 0 1;
        margin: 0 1 0 0;
        background: $surface;
        color: $text-muted;
        text-style: none;
    }
    .type-button:hover { background: $boost; color: $text; }
    .type-button.active { background: $primary; color: $text; text-style: bold; }
    #status { height: 1; padding: 0 2; color: $text; }
    #blurb { height: auto; padding: 0 2 1 2; color: $text-muted; }
    #scroll { height: 1fr; padding: 0 1; }
    #board {
        layout: grid;
        grid-size: 2 2;
        grid-gutter: 1 2;
        height: auto;
        width: 100%;
        padding: 0 1;
    }
    #board.narrow { grid-size: 1 4; }
    #board.solo { grid-size: 1 1; }
    StyleCard {
        height: auto;
        width: 1fr;
        border: round $border;
        padding: 0 1;
        background: $panel;
    }
    .card-title { height: 1; width: auto; text-wrap: nowrap; }
    .viz-preview { height: auto; width: auto; text-wrap: nowrap; }
    .hint { color: $text-muted; padding: 1 2; }
    """
    BINDINGS = [
        Binding("[", "prev_type", "上类", show=True),
        Binding("]", "next_type", "下类", show=True),
        Binding("w", "cycle_width", "宽度", show=True),
        Binding("t", "cycle_theme", "配色", show=True),
        Binding("f", "cycle_focus", "聚焦", show=True),
        Binding("p", "toggle_plain", "纯文本", show=True),
        Binding("c", "toggle_color", "颜色", show=True),
        Binding("s", "save_snapshot", "快照", show=True),
        Binding("r", "reload", "重载", show=True),
        Binding("q", "quit_app", "退出", show=True),
    ]

    def __init__(self) -> None:
        super().__init__()
        self.worker = VizWorker()
        self.charts: list[dict[str, Any]] = []
        self.chart_type = ""
        self.config_width = 44
        self.palette = "midnight"
        self.color = True
        self.plain = False
        self.focus_style = 0  # 0 = all four styles, 1..4 = focus a single style
        self._board: dict[str, Any] | None = None
        self._effective_width = self.config_width
        self._rendered_layout: tuple[int, bool, bool] | None = None
        self._seq = 0
        self._refresh_timer = None
        self._message = ""
        self._initialized = False

    # ---------- layout ----------

    def compose(self) -> ComposeResult:
        yield Header(show_clock=False)
        with Horizontal(id="type-bar"):
            yield Static("图表", classes="bar-label")
            # Type buttons are mounted after the worker reports the catalogue.
        yield Static("正在连接 TypeScript 渲染核心…", id="status")
        yield Static("", id="blurb")
        with PreviewScroll(id="scroll"):
            with Container(id="board"):
                yield Static("正在加载样式板…", id="placeholder", classes="hint")
        yield Footer()

    def _chart(self) -> dict[str, Any] | None:
        return next((c for c in self.charts if c["type"] == self.chart_type), None)

    def _layout(self) -> tuple[int, bool, bool]:
        """Return (effective preview width, single-column, solo)."""
        available = self.size.width or 120
        width = self.config_width
        solo = self.focus_style != 0
        two_columns = (not solo) and available >= 2 * width + 12
        if two_columns:
            return width, False, False
        effective = min(width, max(24, available - 10))
        return effective, True, solo

    # ---------- lifecycle ----------

    async def on_mount(self) -> None:
        self._apply_chrome_theme()
        self.query_one("#scroll").focus()
        await self._connect()

    def _apply_chrome_theme(self) -> None:
        # The Paper palette uses dark ink intended for a light background, so the
        # surrounding Textual chrome must switch to a light theme too.
        self.theme = "textual-light" if self.palette == "paper" else "textual-dark"

    async def on_unmount(self) -> None:
        await self.worker.stop()

    async def _connect(self) -> None:
        try:
            self.charts = await self.worker.list_charts()
        except (WorkerError, OSError) as exc:
            self._show_error(str(exc))
            return
        if not self.chart_type or not self._chart():
            self.chart_type = self.charts[0]["type"]
        await self._mount_type_buttons()
        self._initialized = True
        await self._refresh()

    async def _mount_type_buttons(self) -> None:
        bar = self.query_one("#type-bar", Horizontal)
        for button in list(bar.query(".type-button")):
            await button.remove()
        buttons = [
            Button(f"{chart.get('short') or chart['name']}", id=f"chart-{chart['type']}", classes="type-button", compact=True)
            for chart in self.charts
        ]
        await bar.mount_all(buttons)
        self._sync_active_button()

    def _sync_active_button(self) -> None:
        for button in self.query(".type-button"):
            button.set_class(button.id == f"chart-{self.chart_type}", "active")

    def _show_error(self, message: str) -> None:
        self._message = f"错误：{message}"
        status = self.query_one("#status", Static)
        status.update(Text(self._message, style="bold #f7768e"))

    def _set_status(self) -> None:
        chart = self._chart()
        if not chart:
            return
        count = len(chart.get("variants", []))
        focus_label = f"{count} 款并排" if self.focus_style == 0 else f"聚焦 {self.focus_style}/{count}"
        color_label = "ANSI" if self.color else "无色"
        if self.plain:
            color_label += " · 纯文本"
        text = Text()
        text.append(f"{chart['name']} ", style="bold")
        text.append(f"{chart['en']}", style="dim")
        text.append("   │   ")
        text.append(f"{self._effective_width} 列", style="bold")
        text.append("   │   ")
        text.append(f"{THEME_LABELS.get(self.palette, self.palette)}", style="bold")
        text.append("   │   ")
        text.append(color_label, style="bold")
        text.append("   │   ")
        text.append(focus_label, style="bold")
        if self._message:
            text.append("   ·   ")
            text.append(self._message, style="italic")
        self.query_one("#status", Static).update(text)
        self.query_one("#blurb", Static).update(Text(chart["blurb"]))

    # ---------- rendering ----------

    def _schedule_refresh(self, delay: float = 0.03) -> None:
        if not self._initialized:
            return
        if self._refresh_timer is not None:
            self._refresh_timer.stop()
        self._refresh_timer = self.set_timer(delay, self._fire_refresh)

    async def _fire_refresh(self) -> None:
        self._refresh_timer = None
        await self._refresh()

    async def _refresh(self) -> None:
        if not self._initialized:
            return
        self._seq += 1
        seq = self._seq
        width, narrow, solo = self._layout()
        self._effective_width = width
        self._set_status()
        try:
            board = await self.worker.board(self.chart_type, width, self.palette, self.color)
        except (WorkerError, OSError) as exc:
            if seq == self._seq:
                self._show_error(str(exc))
            return
        if seq != self._seq:
            return  # a newer request superseded this one
        self._board = board
        self._message = ""
        self._effective_width = int(board["width"])
        self._set_status()
        await self._render_cards(narrow, solo)
        self._rendered_layout = (width, narrow, solo)

    async def _render_cards(self, narrow: bool, solo: bool) -> None:
        board = self.query_one("#board", Container)
        if self._board is None:
            return
        cards = self._board["cards"]
        if self.focus_style > len(cards):
            self.focus_style = 0
        indexed = list(enumerate(cards))
        if self.focus_style != 0:
            indexed = [(self.focus_style - 1, cards[self.focus_style - 1])]
        classes = "narrow solo" if solo else ("narrow" if narrow else "")
        board.set_classes(classes)
        await board.remove_children()
        widgets = [StyleCard(index, card, self.plain, self.palette) for index, card in indexed]
        await board.mount_all(widgets)

    # ---------- events & actions ----------

    @on(Button.Pressed, ".type-button")
    async def on_type_button(self, event: Button.Pressed) -> None:
        chart_type = (event.button.id or "").removeprefix("chart-")
        if chart_type and chart_type != self.chart_type and any(c["type"] == chart_type for c in self.charts):
            self.chart_type = chart_type
            self.focus_style = 0
            self._message = ""
            self._sync_active_button()
            await self._refresh()

    def handle_viewport_resize(self) -> None:
        if not self._initialized:
            return
        # Re-render only when the effective width or the 1/2-column layout changes.
        if self._layout() != self._rendered_layout or self._board is None:
            self._schedule_refresh(0.12)

    def _select_chart(self, step: int) -> None:
        if not self.charts:
            return
        types = [chart["type"] for chart in self.charts]
        index = types.index(self.chart_type) if self.chart_type in types else 0
        self.chart_type = types[(index + step) % len(types)]
        self.focus_style = 0
        self._message = ""
        self._sync_active_button()
        self._schedule_refresh()

    def action_next_type(self) -> None:
        self._select_chart(1)

    def action_prev_type(self) -> None:
        self._select_chart(-1)

    def action_cycle_width(self) -> None:
        index = WIDTH_OPTIONS.index(self.config_width) if self.config_width in WIDTH_OPTIONS else 1
        self.config_width = WIDTH_OPTIONS[(index + 1) % len(WIDTH_OPTIONS)]
        self._message = ""
        if self._initialized:
            self._set_status()
        self._schedule_refresh()

    def action_cycle_theme(self) -> None:
        index = THEME_OPTIONS.index(self.palette) if self.palette in THEME_OPTIONS else 0
        self.palette = THEME_OPTIONS[(index + 1) % len(THEME_OPTIONS)]
        self._apply_chrome_theme()
        self._message = ""
        self._schedule_refresh()

    def action_cycle_focus(self) -> None:
        # Not every chart type has the same number of style cards (matrix has 3).
        card_count = len(self._board["cards"]) if self._board is not None else 4
        self.focus_style = (self.focus_style + 1) % (card_count + 1)
        self._message = ""
        self._schedule_refresh()

    def action_toggle_plain(self) -> None:
        self.plain = not self.plain
        self._message = ""
        if self._initialized:
            self._set_status()
        self._schedule_refresh()

    def action_toggle_color(self) -> None:
        self.color = not self.color
        self._message = ""
        self._schedule_refresh()

    def action_save_snapshot(self) -> None:
        if not self._initialized or self._board is None:
            return
        cards = list(enumerate(self._board["cards"]))
        if self.focus_style != 0 and self.focus_style <= len(cards):
            cards = [(self.focus_style - 1, self._board["cards"][self.focus_style - 1])]
        try:
            SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
            for index, card in cards:
                base = f"{stamp}-{self.chart_type}-{self.palette}-{self._effective_width}-{index + 1:02d}-{card['style']}"
                (SNAPSHOT_DIR / f"{base}.ansi").write_text(card["ansi"] + "\n", encoding="utf-8")
                (SNAPSHOT_DIR / f"{base}.txt").write_text(card["plain"] + "\n", encoding="utf-8")
            self._message = f"已保存 {len(cards)} 款样式到 .snapshots/"
        except OSError as exc:
            self._message = f"保存失败：{exc}"
        self._set_status()

    async def action_reload(self) -> None:
        self._initialized = False
        self._message = "正在重启渲染核心…"
        self._set_status()
        try:
            await self.worker.restart()
        except (WorkerError, OSError) as exc:
            self._show_error(str(exc))
            return
        await self._connect()

    def action_quit_app(self) -> None:
        self.exit()


def main() -> None:
    app = VisualizeLab()
    app.run()


if __name__ == "__main__":
    main()
