"""Headless smoke test for the Textual style lab.

Run from the project root with: pnpm preview:smoke
"""

from __future__ import annotations

import asyncio
import shutil
import tempfile
from pathlib import Path
from typing import Callable

import app as app_module
from app import VisualizeLab


async def wait_for(pilot, predicate: Callable[[], bool], timeout: float = 8.0) -> None:
    elapsed = 0.0
    while not predicate():
        if elapsed >= timeout:
            raise TimeoutError("timed out waiting for the preview worker")
        await pilot.pause(0.05)
        elapsed += 0.05


async def settle(pilot, app: VisualizeLab, chart_type: str) -> None:
    await wait_for(pilot, lambda: app._board is not None and app._board["type"] == chart_type and app._initialized)
    await pilot.pause(0.15)


async def main() -> None:
    snapshot_dir = Path(tempfile.mkdtemp(prefix="opencode-viz-smoke-"))
    app_module.SNAPSHOT_DIR = snapshot_dir
    app = VisualizeLab()
    try:
        async with app.run_test(size=(128, 46)) as pilot:
            expected_variants = {
                "composition": 4,
                "bar": 4,
                "sparkline": 4,
                "plot": 4,
                "matrix": 3,
                "timeline": 2,
                "waterfall": 2,
                "svg-3d": 3,
                "svg-tech": 3,
            }
            await settle(pilot, app, "composition")
            assert [c["type"] for c in app.charts] == list(expected_variants), [c["type"] for c in app.charts]
            for chart in app.charts:
                assert len(chart["variants"]) == expected_variants[chart["type"]], chart["type"]

            # Visit every chart type with the keyboard and check its style board.
            for index, chart in enumerate(app.charts):
                if index > 0:
                    await pilot.press("]")
                await settle(pilot, app, chart["type"])
                cards = app.query(".style-card")
                variant_count = len(chart["variants"])
                assert len(cards) == variant_count, (chart["type"], len(cards))
                styles = [card._card["style"] for card in cards]
                assert styles == [v["style"] for v in chart["variants"]], styles
                assert all(card._card["ok"] for card in cards), chart["type"]
                # Default style is always shown first.
                assert chart["variants"][0].get("isDefault") is True, chart["type"]

            # On matrix (3 styles) focus mode cycles 0→1→2→3→0 and never indexes a 4th card.
            await pilot.press("f")
            await pilot.pause(0.25)
            await wait_for(pilot, lambda: len(app.query(".style-card")) == 1)
            assert app.focus_style == 1
            assert "solo" in app.query_one("#board").classes
            # Saving while focused writes exactly the focused card.
            app.action_save_snapshot()
            focused_files = sorted(snapshot_dir.glob("*"))
            assert len(focused_files) == 2, [f.name for f in focused_files]
            for f in focused_files:
                f.unlink()
            for _ in range(variant_count):
                await pilot.press("f")
                await pilot.pause(0.08)
            await wait_for(pilot, lambda: len(app.query(".style-card")) == variant_count)
            assert app.focus_style == 0

            # Width, palette, plain and color toggles.
            await pilot.press("w", "t", "p")
            await pilot.pause(0.1)
            await wait_for(pilot, lambda: app.palette == "paper" and app.plain and app.config_width == 52)
            await pilot.pause(0.3)
            assert app._board is not None and app._board["theme"] == "paper"
            assert app._effective_width == 52
            await pilot.press("c")
            await wait_for(pilot, lambda: app._board is not None and app._board["color"] is False)
            await pilot.press("t")
            await wait_for(pilot, lambda: app.palette == "mono")
            await pilot.pause(0.3)
            assert app._board is not None and app._board["theme"] == "mono"

            # Save snapshots for every style of the current chart (3 for matrix, 4 otherwise).
            app.action_save_snapshot()
            files = sorted(snapshot_dir.glob("*"))
            assert len(files) == 2 * variant_count, [f.name for f in files]
            assert sum(1 for f in files if f.suffix == ".ansi") == variant_count
            assert all(f.stat().st_size > 0 for f in files)
            print("snapshots:", ", ".join(f.name for f in files[:2]), "...")

            # A medium terminal switches to one column even at the same preview width.
            await pilot.resize_terminal(72, 40)
            await wait_for(pilot, lambda: "narrow" in app.query_one("#board").classes, timeout=6.0)
            assert app._effective_width == 52

            # A narrower terminal also shrinks the preview width.
            await pilot.resize_terminal(56, 40)
            await wait_for(pilot, lambda: app._effective_width < 52, timeout=6.0)
            assert "narrow" in app.query_one("#board").classes, app.query_one("#board").classes
            print("chart types:", len(app.charts), "| final width:", app._effective_width)

            # Reload the TypeScript worker in place.
            await app.action_reload()
            await settle(pilot, app, app.chart_type)
            current = next(c for c in app.charts if c["type"] == app.chart_type)
            assert app._board is not None and len(app._board["cards"]) == len(current["variants"])
            print("smoke test passed")
    finally:
        shutil.rmtree(snapshot_dir, ignore_errors=True)


if __name__ == "__main__":
    asyncio.run(main())
