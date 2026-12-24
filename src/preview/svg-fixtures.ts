/** SVG schematic examples rendered by the built-in terminal SVG subset. */

export const CUBE_SVG = `<svg viewBox="0 0 64 42">
  <line x1="24" y1="6" x2="24" y2="30" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 1.5"/>
  <polygon points="8,16 38,16 54,6 24,6" fill="#3b82f6" fill-opacity="0.32" stroke="none"/>
  <polygon points="8,16 38,16 38,40 8,40" fill="none" stroke="currentColor" stroke-width="1.2"/>
  <polyline points="24,6 54,6 54,30" fill="none" stroke="currentColor" stroke-width="1.1"/>
  <line x1="38" y1="30" x2="54" y2="30" stroke="currentColor" stroke-width="1.1"/>
  <line x1="8" y1="16" x2="24" y2="6" stroke="currentColor" stroke-width="1.1"/>
  <line x1="38" y1="16" x2="54" y2="6" stroke="currentColor" stroke-width="1.1"/>
  <line x1="38" y1="40" x2="54" y2="30" stroke="currentColor" stroke-width="1.1"/>
  <text x="23" y="32" text-anchor="middle" fill="#e2e8f0" data-size="normal">前</text>
  <text x="31" y="14" text-anchor="middle" fill="#dbeafe" data-size="normal">顶</text>
</svg>`;

export const PYRAMID_SVG = `<svg viewBox="0 0 64 44">
  <line x1="8" y1="30" x2="34" y2="22" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 1.5"/>
  <polygon points="32,5 30,38 56,30" fill="#f59e0b" fill-opacity="0.3" stroke="none"/>
  <polyline points="8,30 30,38 56,30 34,22" fill="none" stroke="currentColor" stroke-width="1.1"/>
  <line x1="32" y1="5" x2="8" y2="30" stroke="currentColor" stroke-width="1.1"/>
  <line x1="32" y1="5" x2="30" y2="38" stroke="currentColor" stroke-width="1.1"/>
  <line x1="32" y1="5" x2="56" y2="30" stroke="currentColor" stroke-width="1.1"/>
  <line x1="32" y1="5" x2="34" y2="22" stroke="currentColor" stroke-width="1.1"/>
  <text x="33" y="4" fill="#f8fafc" data-size="normal">S</text>
  <text x="3" y="31" fill="#cbd5e1" data-size="normal">A</text>
  <text x="29" y="42" fill="#cbd5e1" data-size="normal">B</text>
  <text x="58" y="31" fill="#cbd5e1" data-size="normal">C</text>
  <text x="36" y="22" fill="#cbd5e1" data-size="normal">D</text>
</svg>`;

export const SPHERE_SVG = `<svg viewBox="0 0 64 44">
  <circle cx="32" cy="20" r="15" fill="#38bdf8" fill-opacity="0.24" stroke="currentColor" stroke-width="1.3"/>
  <ellipse cx="32" cy="20" rx="15" ry="5" fill="none" stroke="#93c5fd" stroke-width="1" stroke-dasharray="1.8 1.2"/>
  <ellipse cx="32" cy="20" rx="15" ry="10" fill="none" stroke="#93c5fd" stroke-width="0.9" stroke-opacity="0.7"/>
  <ellipse cx="32" cy="20" rx="6" ry="15" fill="none" stroke="#93c5fd" stroke-width="1"/>
  <ellipse cx="32" cy="20" rx="11" ry="15" fill="none" stroke="#93c5fd" stroke-width="0.9" stroke-dasharray="1.8 1.2"/>
  <line x1="32" y1="5" x2="32" y2="35" stroke="#93c5fd" stroke-width="0.8" stroke-opacity="0.7"/>
  <circle cx="25" cy="13" r="2.6" fill="#f8fafc" fill-opacity="0.72" stroke="none"/>
  <text x="32" y="41" text-anchor="middle" fill="#cbd5e1" data-size="normal">球体 · 经纬线</text>
</svg>`;

export const FEYNMAN_SVG = `<svg viewBox="0 0 72 42">
  <line x1="4" y1="34" x2="24" y2="20" stroke="currentColor" stroke-width="1.2" marker-end="url(#arrow)"/>
  <line x1="4" y1="6" x2="24" y2="20" stroke="#f87171" stroke-width="1.2" marker-end="url(#arrow)"/>
  <path d="M24 20 q3 -6 6 0 t6 0 t6 0 t6 0" fill="none" stroke="#fbbf24" stroke-width="1.3"/>
  <line x1="48" y1="20" x2="68" y2="6" stroke="currentColor" stroke-width="1.2" marker-end="url(#arrow)"/>
  <line x1="48" y1="20" x2="68" y2="34" stroke="#f87171" stroke-width="1.2" marker-end="url(#arrow)"/>
  <circle cx="24" cy="20" r="1.8" fill="#f8fafc" stroke="none"/>
  <circle cx="48" cy="20" r="1.8" fill="#f8fafc" stroke="none"/>
  <text x="4" y="39" fill="#e2e8f0" data-size="normal">e⁻</text>
  <text x="4" y="5" fill="#fca5a5" data-size="normal">e⁺</text>
  <text x="35" y="12" text-anchor="middle" fill="#fcd34d" data-size="normal">γ</text>
  <text x="65" y="5" fill="#e2e8f0" data-size="normal">e⁻</text>
  <text x="65" y="40" fill="#fca5a5" data-size="normal">e⁺</text>
</svg>`;

export const OPTICS_SVG = `<svg viewBox="0 0 72 45">
  <line x1="3" y1="20" x2="69" y2="20" stroke="#64748b" stroke-width="1" stroke-dasharray="2 1.5"/>
  <path d="M36 4 Q29 20 36 36 Q43 20 36 4 Z" fill="#38bdf8" fill-opacity="0.3" stroke="#93c5fd" stroke-width="1.2"/>
  <line x1="24" y1="17" x2="24" y2="23" stroke="#64748b" stroke-width="0.8"/>
  <line x1="48" y1="17" x2="48" y2="23" stroke="#64748b" stroke-width="0.8"/>
  <circle cx="24" cy="20" r="1.3" fill="#fbbf24" stroke="none"/>
  <circle cx="48" cy="20" r="1.3" fill="#fbbf24" stroke="none"/>
  <line x1="14" y1="20" x2="14" y2="10" stroke="#22c55e" stroke-width="1.4" marker-end="url(#arrow)"/>
  <line x1="14" y1="10" x2="36" y2="10" stroke="#f97316" stroke-width="1.1"/>
  <line x1="36" y1="10" x2="70" y2="38.3" stroke="#f97316" stroke-width="1.1" marker-end="url(#arrow)"/>
  <line x1="14" y1="10" x2="70" y2="35.5" stroke="#fb923c" stroke-width="1" stroke-opacity="0.85"/>
  <line x1="62.4" y1="20" x2="62.4" y2="32" stroke="#fbbf24" stroke-width="1.5" marker-end="url(#arrow)"/>
  <text x="24" y="27" text-anchor="middle" fill="#fcd34d" data-size="normal">F</text>
  <text x="48" y="27" text-anchor="middle" fill="#fcd34d" data-size="normal">F′</text>
  <text x="14" y="40" text-anchor="middle" fill="#86efac" data-size="normal">物</text>
  <text x="63" y="40" text-anchor="middle" fill="#fcd34d" data-size="normal">像</text>
  <text x="36" y="44" text-anchor="middle" fill="#93c5fd" data-size="normal">凸透镜</text>
  <text x="5" y="7" fill="#94a3b8" data-size="normal">光路</text>
</svg>`;

export const MECHANICAL_SVG = `<svg viewBox="0 0 72 44">
  <polygon points="20,29 32,29 26,17" fill="#38bdf8" fill-opacity="0.35" stroke="currentColor" stroke-width="1.1"/>
  <line x1="15" y1="29" x2="37" y2="29" stroke="currentColor" stroke-width="1.4"/>
  <line x1="6" y1="15" x2="66" y2="15" stroke="currentColor" stroke-width="2"/>
  <line x1="10" y1="15" x2="10" y2="23" stroke="#cbd5e1" stroke-width="1.1"/>
  <rect x="4" y="23" width="12" height="9" fill="#f59e0b" fill-opacity="0.5" stroke="currentColor" stroke-width="1.1"/>
  <text x="10" y="29.5" text-anchor="middle" fill="#fff7ed" data-size="normal">m</text>
  <line x1="62" y1="3" x2="62" y2="15" stroke="#f87171" stroke-width="1.5" marker-end="url(#arrow)"/>
  <text x="64" y="9" fill="#fca5a5" data-size="normal">F</text>
  <line x1="15" y1="38" x2="26" y2="38" stroke="#94a3b8" stroke-width="0.9" marker-start="url(#arrow)" marker-end="url(#arrow)"/>
  <line x1="26" y1="38" x2="62" y2="38" stroke="#94a3b8" stroke-width="0.9" marker-start="url(#arrow)" marker-end="url(#arrow)"/>
  <text x="20.5" y="36" text-anchor="middle" fill="#cbd5e1" data-size="normal">L₁</text>
  <text x="44" y="36" text-anchor="middle" fill="#cbd5e1" data-size="normal">L₂</text>
  <text x="26" y="34" text-anchor="middle" fill="#93c5fd" data-size="normal">支点</text>
  <text x="4" y="9" fill="#94a3b8" data-size="normal">杠杆</text>
</svg>`;
