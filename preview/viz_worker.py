"""Async JSON-lines client for the TypeScript rendering core."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent


class WorkerError(RuntimeError):
    pass


class VizWorker:
    """A warm Node process running src/preview/worker.ts."""

    def __init__(self, root: Path = ROOT) -> None:
        self.root = root
        self._proc: asyncio.subprocess.Process | None = None
        self._reader: asyncio.Task[None] | None = None
        self._stderr: asyncio.Task[None] | None = None
        self._pending: dict[int, asyncio.Future[dict[str, Any]]] = {}
        self._next_id = 0
        self.stderr_lines: list[str] = []

    def _command(self) -> list[str]:
        local = self.root / "node_modules" / ".bin" / "tsx"
        if local.exists():
            return [str(local), str(self.root / "src" / "preview" / "worker.ts")]
        tsx = shutil.which("tsx")
        if tsx:
            return [tsx, str(self.root / "src" / "preview" / "worker.ts")]
        pnpm = shutil.which("pnpm")
        if pnpm:
            return [pnpm, "exec", "tsx", str(self.root / "src" / "preview" / "worker.ts")]
        raise WorkerError("找不到 tsx；请先在项目根目录执行 pnpm install")

    async def start(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            return
        env = dict(os.environ)
        env.setdefault("NO_COLOR", "1")
        self._proc = await asyncio.create_subprocess_exec(
            *self._command(),
            cwd=str(self.root),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=env,
        )
        self._reader = asyncio.create_task(self._read_stdout())
        self._stderr = asyncio.create_task(self._read_stderr())

    async def _read_stdout(self) -> None:
        assert self._proc is not None and self._proc.stdout is not None
        while True:
            line = await self._proc.stdout.readline()
            if not line:
                break
            try:
                message = json.loads(line.decode("utf-8", errors="replace"))
            except json.JSONDecodeError:
                continue
            request_id = message.get("id")
            future = self._pending.pop(request_id, None)
            if future is not None and not future.done():
                future.set_result(message)
        # Reject anything left waiting when the process exits.
        error = WorkerError("渲染进程已退出：" + " | ".join(self.stderr_lines[-3:]))
        for future in list(self._pending.values()):
            if not future.done():
                future.set_exception(error)
        self._pending.clear()

    async def _read_stderr(self) -> None:
        assert self._proc is not None and self._proc.stderr is not None
        while True:
            line = await self._proc.stderr.readline()
            if not line:
                break
            self.stderr_lines.append(line.decode("utf-8", errors="replace").rstrip())
            del self.stderr_lines[:-20]

    async def request(self, payload: dict[str, Any], timeout: float = 10.0) -> dict[str, Any]:
        if self._proc is None or self._proc.returncode is not None:
            await self.start()
        assert self._proc is not None and self._proc.stdin is not None
        self._next_id += 1
        request_id = self._next_id
        future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._pending[request_id] = future
        message = dict(payload)
        message["id"] = request_id
        self._proc.stdin.write((json.dumps(message, ensure_ascii=False) + "\n").encode("utf-8"))
        await self._proc.stdin.drain()
        try:
            response = await asyncio.wait_for(future, timeout=timeout)
        except asyncio.TimeoutError as exc:
            self._pending.pop(request_id, None)
            raise WorkerError(f"渲染请求超时（{payload.get('op')}）") from exc
        if not response.get("ok", False):
            raise WorkerError(str(response.get("error") or "渲染失败"))
        return response

    async def list_charts(self) -> list[dict[str, Any]]:
        response = await self.request({"op": "list"})
        return list(response.get("charts", []))

    async def board(self, chart_type: str, width: int, theme: str, color: bool = True) -> dict[str, Any]:
        return await self.request(
            {"op": "board", "type": chart_type, "width": width, "theme": theme, "color": color}
        )

    async def render(
        self, *, source: str | None = None, doc: Any = None, width: int = 60, theme: str = "midnight", color: bool = True
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {"op": "render", "width": width, "theme": theme, "color": color}
        if source is not None:
            payload["source"] = source
        else:
            payload["doc"] = doc
        return await self.request(payload)

    async def stop(self) -> None:
        proc = self._proc
        self._proc = None
        if proc is not None and proc.returncode is None:
            try:
                if proc.stdin is not None:
                    proc.stdin.close()
                proc.terminate()
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            except (ProcessLookupError, asyncio.TimeoutError):
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
        for task in (self._reader, self._stderr):
            if task is not None and not task.done():
                task.cancel()

    async def restart(self) -> None:
        await self.stop()
        self.stderr_lines.clear()
        await self.start()
