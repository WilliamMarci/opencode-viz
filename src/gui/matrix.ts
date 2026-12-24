import { formatValue, heatBucket } from "../core/scale.ts";
import type { HeatRole, MatrixSpec } from "../core/types.ts";
import { cleanText, heatRange, valueWithUnit } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { nativeColor, readableInk } from "./palette.ts";

function numericHeatRole(bucket: number): HeatRole {
  return `heat-${Math.max(4, Math.min(7, 4 + Math.floor(bucket / 2)))}` as HeatRole;
}

export function renderMatrix(spec: MatrixSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const unit = spec.unit ?? "";
  const [min, max] = heatRange(spec.values.flat(), spec.min, spec.max);
  const showValues = spec.showValues;
  const cellW = showValues ? 76 : 46;
  const rowH = showValues ? 28 : 24;
  const labelW = 108;
  const rowGap = 2;
  const gridW = labelW + 6 + spec.cols.length * (cellW + rowGap);

  const header = ui.row({ w: gridW, gap: rowGap, align: "center", wrap: false }, [
    ui.box({ w: labelW + 6, h: rowH }),
    ...spec.cols.map((col) =>
      ui.box({ w: cellW, h: rowH, align: "center", justify: "center" }, [
        ui.text(cleanText(col), {
          color: nativeColor("muted", palette),
          size: 11,
          textAlign: "center",
          truncate: true,
          selectable: true,
        }),
      ]),
    ),
  ]);

  const valueRows = spec.rows.map((rowLabel, ri) => {
    const cells = spec.cols.map((colLabel, ci) => {
      const raw = spec.values[ri]?.[ci];
      const value = raw === undefined || raw === null || !Number.isFinite(raw) ? null : raw;
      const bucket = heatBucket(value, min, max);
      const role = bucket === null ? undefined : showValues ? numericHeatRole(bucket) : (`heat-${bucket}` as HeatRole);
      const help = `${cleanText(rowLabel)} · ${cleanText(colLabel)}: ${valueWithUnit(value, unit)}`;
      if (value === null || !role) {
        return ui.box(
          {
            w: cellW,
            h: rowH,
            fill: "surface-1",
            radius: 3,
            align: "center",
            justify: "center",
            help,
            label: help,
          },
          showValues
            ? [ui.text("–", { color: nativeColor("faint", palette), size: 11, mono: true })]
            : undefined,
        );
      }
      const fill = palette[role] ?? palette.text;
      return ui.box(
        {
          w: cellW,
          h: rowH,
          fill,
          radius: 3,
          align: "center",
          justify: "center",
          help,
          label: help,
        },
        showValues
          ? [
              ui.text(valueWithUnit(value, unit), {
                color: readableInk(fill),
                size: 11,
                mono: true,
                tabular: true,
                textAlign: "center",
              }),
            ]
          : undefined,
      );
    });
    return ui.row({ w: gridW, gap: rowGap, align: "center", wrap: false }, [
      ui.box({ w: labelW + 6, h: rowH, align: "center" }, [
        ui.text(cleanText(rowLabel), {
          color: nativeColor("text", palette),
          size: 12,
          truncate: true,
          selectable: true,
        }),
      ]),
      ...cells,
    ]);
  });

  const grid = ui.box({ w: "full", scrollX: true, justify: "start" }, [
    ui.col({ w: gridW, gap: 2 }, [header, ...valueRows]),
  ]);

  const swatches: GuiNode[] = [];
  const startBucket = showValues ? 4 : 0;
  for (let i = startBucket; i <= 7; i++) {
    const color = palette[`heat-${i}`] ?? palette.text;
    swatches.push(ui.box({ key: `heat-${i}`, w: 20, h: 10, fill: color, radius: 2 }));
  }
  const legend = ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
    ui.text(`${formatValue(min)}${unit}`, {
      color: nativeColor("muted", palette),
      size: 11,
      tabular: true,
      noWrap: true,
      selectable: true,
    }),
    ui.row({ gap: 2, align: "center", wrap: false }, swatches),
    ui.text(`${formatValue(max)}${unit}`, {
      color: nativeColor("muted", palette),
      size: 11,
      tabular: true,
      noWrap: true,
      selectable: true,
    }),
  ]);

  return ui.col(
    {
      w: "full",
      gap: 8,
      role: "group",
      label: `Heatmap: ${spec.rows.length} rows by ${spec.cols.length} columns, values from ${formatValue(min)} to ${formatValue(max)}${unit}`,
    },
    [grid, legend],
  );
}
