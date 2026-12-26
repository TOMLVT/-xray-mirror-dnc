/** Saving the view as a picture. */

import { el } from "../app/dom";
import { state, tr } from "../app/state";
import { board } from "../board/board";
import { paintTags } from "../board/inBody";
import { paintWords } from "../board/overlay";
import { labelMarks } from "../practice/marks";
import { currentTheme } from "../ui/appearance";
import { bothNames } from "../ui/names";
import { shownEdges } from "./orientationMarks";
import { paintStageFlows } from "./stageFlows";

/** PNG of the view with the selected structure's name and the data attribution burnt in. */
export function saveImage(): void {
  if (!state.atlas) return;
  state.renderer.draw();
  const src = state.renderer.canvas;
  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext("2d")!;
  ctx.drawImage(src, 0, 0);
  const s = out.height / 900;
  const dark = state.renderer.style === "film" || currentTheme() === "dark";
  const face = getComputedStyle(document.body).fontFamily; // the typeface chosen in the settings
  // Side letters, as on a film: a picture that leaves the app still says which side is which.
  ctx.fillStyle = dark ? "rgba(200,208,216,0.6)" : "rgba(92,107,122,0.6)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(30 * s)}px ${face}`;
  for (const [edge, side] of board.on ? [] : shownEdges()) {
    const x = edge === "left" ? 36 * s : edge === "right" ? out.width - 36 * s : out.width / 2;
    const y = edge === "top" ? 36 * s : edge === "bottom" ? out.height - 60 * s : out.height / 2;
    ctx.fillText(side, x, y);
  }
  paintTags(ctx, out.width / Math.max(1, src.clientWidth), face, dark ? "#efe8da" : "#1d2733", dark ? "#1e1e1e" : "#f5f5f5");
  // Names of the layers, or of the parts of one layer with their lines.
  const px = out.width / Math.max(1, src.clientWidth);
  ctx.font = `600 ${Math.round(13 * px)}px ${face}`;
  ctx.lineWidth = px;
  for (const m of [...state.split.marks(), ...labelMarks()]) {
    ctx.fillStyle = ctx.strokeStyle = dark ? "#efe8da" : "#1d2733";
    if (m.line) {
      ctx.beginPath();
      ctx.moveTo(m.line[0] * px, m.line[1] * px);
      ctx.lineTo(m.line[2] * px, m.line[3] * px);
      ctx.stroke();
    }
    if (m.path) {
      ctx.save();
      ctx.scale(px, px);
      ctx.strokeStyle = ctx.fillStyle = m.path.color;
      ctx.lineWidth = 1.8;
      ctx.stroke(new Path2D(m.path.line));
      ctx.fill(new Path2D(m.path.head));
      ctx.restore();
      // The text breaks the line, as on screen.
      const w = ctx.measureText(m.text).width + 12 * px;
      ctx.save();
      ctx.fillStyle = dark ? "#1e1e1e" : "#f5f5f5";
      ctx.fillRect(m.x * px - w / 2, (m.y - 9) * px, w, 18 * px);
      ctx.restore();
    }
    ctx.textAlign = m.align;
    const inset = m.align === "right" ? -6 : m.align === "left" ? 6 : 0;
    ctx.fillText(m.text, (m.x + inset) * px, m.y * px);
  }
  paintWords(ctx, px);
  paintStageFlows(ctx, px, dark, face);
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  if (state.selection >= 0) {
    const label = bothNames(state.selection);
    ctx.font = `600 ${Math.round(26 * s)}px ${face}`;
    ctx.fillStyle = dark ? "#efe8da" : "#1d2733";
    ctx.fillText(label, 24 * s, out.height - 44 * s);
  }
  ctx.font = `${Math.round(13 * s)}px ${face}`;
  ctx.fillStyle = dark ? "rgba(230,225,214,0.75)" : "rgba(30,40,50,0.7)";
  ctx.fillText(`${state.atlas.index.attribution ?? ""} · ${tr("app.title")} — ${tr("app.sub")}`, 24 * s, out.height - 18 * s);
  const name = state.selection >= 0 ? state.atlas.concepts[state.selection].name.replace(/[^a-z0-9]+/gi, "-") : "view";
  const a = el("a", { href: out.toDataURL("image/png"), download: `anatomy-${name}.png` });
  document.body.appendChild(a);
  a.click();
  a.remove();
}
