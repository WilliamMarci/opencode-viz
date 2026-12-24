import { renderBoard } from "./worker.ts";

function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const type = arg("type", "bar")!;
const width = Number(arg("width", "44"));
const theme = arg("theme", "midnight") as "midnight" | "paper" | "mono";
const style = arg("style", "all");
const color = arg("color", "true") !== "false";
const plainOnly = process.argv.includes("--plain");

const board = renderBoard({ type, width, theme, color });
const cards = style === "all" ? board.cards : board.cards.filter((card) => card.style === style);
if (cards.length === 0) {
  console.error(`Unknown style "${style}". Available: ${board.cards.map((c) => c.style).join(", ")}`);
  process.exit(1);
}

for (const card of cards) {
  process.stdout.write(`\n── ${card.name} · ${card.style} — ${card.tagline} ${"─".repeat(10)}\n`);
  process.stdout.write((plainOnly ? card.plain : card.ansi) + "\n");
  for (const error of card.errors) process.stdout.write(`  ! ${error.path}: ${error.message}\n`);
}
