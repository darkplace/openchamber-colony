import { GIFEncoder, applyPalette, quantize } from "gifenc";
import type { ColonySnapshot } from "../shared/types.ts";
import { buildGraph, formatSpan, timelineSpan, visiblePosts, type GraphMode, type NestModel, type MentionModel, type Pacing } from "./graph-model.ts";

const WIDTH = 880;
const HEIGHT = 540;
const MAX_FRAMES = 120;

export type ExportLabels = {
  nest: string;
  mentions: string;
  coordinator: string;
  other: string;
  posts: string;
  done: string;
  sent: string;
  waiting: string;
  active: string;
  retired: string;
  export: string;
};

type Palette = {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  elevated: string;
  primary: string;
  success: string;
  warning: string;
  error: string;
  accent: string;
  violet: string;
  mono: string;
};

export type ExportOptions = {
  mode: GraphMode;
  state: ColonySnapshot;
  pacing: Pacing;
  speed: number;
  hideInactive: boolean;
  expandAll: boolean;
  labels: ExportLabels;
  onProgress?: (progress: number, label?: string) => void;
};

export type ExportResult = {
  bytes: Uint8Array;
  frames: number;
  width: number;
  height: number;
};

function probeColor(probe: HTMLElement, name: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!raw) return fallback;
  probe.style.color = `var(${name})`;
  const value = getComputedStyle(probe).color;
  return value && value !== "rgba(0, 0, 0, 0)" ? value : fallback;
}

function readPalette(): Palette {
  const probe = document.createElement("span");
  probe.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;";
  document.body.append(probe);
  try {
    const root = getComputedStyle(document.documentElement);
    return {
      bg: probeColor(probe, "--oc-bg", root.getPropertyValue("--oc-bg").trim() || "#111116"),
      fg: probeColor(probe, "--oc-fg", root.getPropertyValue("--oc-fg").trim() || "#ececf1"),
      muted: probeColor(probe, "--oc-muted", root.getPropertyValue("--oc-muted").trim() || "#9a9aa5"),
      border: probeColor(probe, "--oc-border", root.getPropertyValue("--oc-border").trim() || "#2a2a33"),
      elevated: probeColor(probe, "--oc-elevated", root.getPropertyValue("--oc-elevated").trim() || "#1a1a21"),
      primary: probeColor(probe, "--oc-primary", root.getPropertyValue("--oc-primary").trim() || "#6ea8fe"),
      success: probeColor(probe, "--oc-success", root.getPropertyValue("--oc-success").trim() || "#48b96f"),
      warning: probeColor(probe, "--oc-warning", root.getPropertyValue("--oc-warning").trim() || "#d9a441"),
      error: probeColor(probe, "--oc-error", root.getPropertyValue("--oc-error").trim() || "#e05c5c"),
      accent: probeColor(probe, "--colony-accent", root.getPropertyValue("--colony-accent").trim() || "#f0c75e"),
      violet: probeColor(probe, "--colony-violet", root.getPropertyValue("--colony-violet").trim() || "#9b7bd4"),
      mono: root.getPropertyValue("--oc-mono").trim() || "ui-monospace, monospace",
    };
  } finally {
    probe.remove();
  }
}

function rgba(color: string, alpha: number): string {
  const rgb = color.match(/rgba?\(([^)]+)\)/i);
  if (rgb) {
    const parts = rgb[1].split(",").map((part) => part.trim());
    return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
  }
  const hex = color.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    const raw = hex[1];
    const expand = raw.length === 3 ? raw.split("").map((char) => char + char).join("") : raw.slice(0, 6);
    const value = Number.parseInt(expand, 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
  }
  return color;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function loadSprites(): Promise<{
  queen: HTMLImageElement | null;
  sheets: Record<"amber" | "green" | "violet", HTMLImageElement | null>;
}> {
  const [queen, amber, green, violet] = await Promise.all([
    loadImage("../assets/ant/queen/queen.png"),
    loadImage("../assets/ant/worker-amber/sheet.png"),
    loadImage("../assets/ant/worker-green/sheet.png"),
    loadImage("../assets/ant/worker-violet/sheet.png"),
  ]);
  return { queen, sheets: { amber, green, violet } };
}

function spriteColor(member: { role?: string; color?: string }): "amber" | "green" | "violet" {
  if (member.role === "verifier") return "green";
  if (member.role === "monitor") return "violet";
  const color = String(member.color ?? "").toLowerCase();
  if (color.includes("7bc96f") || color.includes("green")) return "green";
  if (color.includes("9b7bd4") || color.includes("violet")) return "violet";
  return "amber";
}

function drawSheetSprite(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement | null,
  color: "amber" | "green" | "violet",
  x: number,
  y: number,
  size: number,
  frame: number,
  alpha = 1,
): void {
  if (!sheet) {
    ctx.fillStyle = `rgba(255,255,255,${alpha * 0.2})`;
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const index = ((frame % 16) + 16) % 16;
  const col = index % 4;
  const row = Math.floor(index / 4);
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sheet, col * 48, row * 48, 48, 48, x - size / 2, y - size / 2, size, size);
  ctx.globalAlpha = 1;
}

function drawQueen(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
): void {
  if (image) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
    return;
  }
  ctx.fillStyle = "#f0c75e";
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || line === "") {
      line = next;
    } else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    let trimmed = last;
    while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) trimmed = trimmed.slice(0, -1);
    lines[maxLines - 1] = trimmed === last ? last : `${trimmed}…`;
  }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function statusColor(status: string, colors: Palette): string {
  if (status === "done") return colors.success;
  if (status === "active" || status === "working" || status === "starting") return colors.primary;
  if (status === "waiting") return colors.warning;
  if (status === "blocked" || status === "failed") return colors.error;
  if (status === "retired" || status === "stopped") return colors.muted;
  return colors.border;
}

function drawNest(
  ctx: CanvasRenderingContext2D,
  model: NestModel,
  colors: Palette,
  sprites: Awaited<ReturnType<typeof loadSprites>>,
  frame: number,
  labels: ExportLabels,
): void {
  const queen = { x: model.queen.x, y: model.queen.y, r: model.queen.r };

  for (const edge of model.edges) {
    const thread = model.threads.find((item) => item.id === edge.to);
    if (!thread) continue;
    const color =
      edge.kind === "done"
        ? colors.success
        : edge.kind === "sent"
          ? colors.fg
          : edge.kind === "waiting"
            ? colors.warning
            : colors.border;
    ctx.save();
    const mx = (queen.x + thread.x) / 2 + (thread.y - queen.y) * 0.18;
    const my = (queen.y + thread.y) / 2 - (thread.x - queen.x) * 0.18;
    ctx.strokeStyle = "rgba(10,8,5,0.8)";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(queen.x, queen.y);
    ctx.quadraticCurveTo(mx, my, thread.x, thread.y);
    ctx.stroke();
    ctx.strokeStyle = rgba(color, edge.kind === "idle" ? 0.35 : 0.82);
    ctx.lineWidth = edge.kind === "done" ? 2.4 : 1.5;
    if (edge.kind === "waiting") ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(queen.x, queen.y);
    ctx.quadraticCurveTo(mx, my, thread.x, thread.y);
    ctx.stroke();
    ctx.restore();
  }

  const drawHex = (
    x: number,
    y: number,
    r: number,
    status: string,
    isQueen: boolean,
    member: NestModel["threads"][number]["member"] | undefined,
    title: string,
    progress: string,
  ): void => {
    // A dug pocket: an organic oval, lit at the rim, not a honeycomb cell.
    const color = isQueen ? colors.accent : statusColor(status, colors);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.12, (Math.sqrt(3) / 2) * r * 1.1, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(12,10,6,0.62)";
    ctx.fill();
    ctx.strokeStyle = rgba(color, status === "idle" && !isQueen ? 0.42 : 0.9);
    ctx.lineWidth = isQueen ? 2.6 : 2.1;
    ctx.stroke();
    // lit upper rim
    ctx.beginPath();
    ctx.ellipse(x, y - 1.5, r * 1.12, (Math.sqrt(3) / 2) * r * 1.1, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.strokeStyle = rgba(color, 0.5);
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const scale = Math.max(0.72, Math.min(1.08, r / 110));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (isQueen) {
      drawQueen(ctx, sprites.queen, x, y - r * 0.13, r * 0.58);
      ctx.font = `600 ${Math.round(14 * scale)}px ${colors.mono}`;
      ctx.fillStyle = colors.fg;
      ctx.fillText(title, x, y + r * 0.31);
      ctx.font = `500 ${Math.round(11 * scale)}px ${colors.mono}`;
      ctx.fillStyle = colors.muted;
      ctx.fillText(progress, x, y + r * 0.48);
    } else {
      ctx.font = `600 ${Math.round(12 * scale)}px ${colors.mono}`;
      ctx.fillStyle = colors.fg;
      const lines = wrapLines(ctx, title, r * 1.45, 2);
      lines.forEach((line, index) => {
        ctx.fillText(line, x, y - r * 0.47 + index * 14 * scale);
      });
      if (member) {
        drawSheetSprite(
          ctx,
          sprites.sheets[spriteColor(member)],
          spriteColor(member),
          x,
          y - r * 0.02,
          r * 0.45,
          frame,
          member.status === "retired" || member.status === "stopped" ? 0.38 : 1,
        );
      } else {
        ctx.fillStyle = rgba(colors.muted, 0.8);
        ctx.font = `600 ${Math.round(18 * scale)}px ${colors.mono}`;
        ctx.fillText("··", x, y - r * 0.02);
      }
      ctx.font = `500 ${Math.round(10 * scale)}px ${colors.mono}`;
      ctx.fillStyle = colors.muted;
      ctx.fillText(progress, x, y + r * 0.47);
      if (member?.status === "waiting" || member?.status === "stopped") {
        ctx.font = `600 ${Math.round(10 * scale)}px ${colors.mono}`;
        ctx.fillStyle = colors.warning;
        ctx.fillText("Zzz", x + r * 0.35, y - r * 0.25);
      }
    }
    ctx.restore();
  };

  for (const thread of model.threads) {
    const progress = thread.total > 0 ? `${thread.done}/${thread.total}` : `${thread.postCount} ${labels.posts}`;
    const title = thread.total === 1 ? thread.title : thread.member ? `@${thread.member.name}` : labels.other;
    drawHex(thread.x, thread.y, thread.r, thread.status, false, thread.member, title, progress);
  }

  const queenProgress = model.queen.total > 0 ? `${model.queen.done}/${model.queen.total}` : `${model.queen.postCount} ${labels.posts}`;
  drawHex(queen.x, queen.y, queen.r, model.queen.status, true, undefined, labels.coordinator, queenProgress);
}

function cubicPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
    y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
  };
}

function drawMentions(
  ctx: CanvasRenderingContext2D,
  model: MentionModel,
  colors: Palette,
  sprites: Awaited<ReturnType<typeof loadSprites>>,
  frame: number,
  labels: ExportLabels,
): void {
  const byID = new Map(model.nodes.map((node) => [node.id, node]));

  for (const edge of model.edges) {
    const from = byID.get(edge.from);
    const to = byID.get(edge.to);
    if (!from || !to) continue;
    const sameRow = Math.abs(from.y - to.y) < 12;
    let p0: { x: number; y: number };
    let p3: { x: number; y: number };
    let p1: { x: number; y: number };
    let p2: { x: number; y: number };
    if (sameRow) {
      const left = from.x < to.x;
      p0 = { x: left ? from.x + from.width : from.x, y: from.y + from.height / 2 };
      p3 = { x: left ? to.x : to.x + to.width, y: to.y + to.height / 2 };
      const mid = (p0.x + p3.x) / 2;
      p1 = { x: mid, y: p0.y + 40 };
      p2 = { x: mid, y: p3.y + 40 };
    } else {
      const targetX = to.x + to.width / 2;
      const fromCenter = from.x + from.width / 2;
      const fan = from.role === "queen";
      p0 = {
        x: fan ? Math.max(from.x + 22, Math.min(from.x + from.width - 22, fromCenter + (targetX - fromCenter) * 0.34)) : fromCenter,
        y: from.y + from.height,
      };
      p3 = { x: targetX, y: to.y };
      const lift = Math.max(22, Math.abs(p3.y - p0.y) * 0.38);
      p1 = { x: p0.x, y: p0.y + lift };
      p2 = { x: p3.x, y: p3.y - lift };
    }
    ctx.save();
    ctx.strokeStyle = rgba(edge.viaAll ? colors.muted : edge.recent ? colors.fg : colors.border, edge.recent ? 0.72 : 0.32);
    ctx.lineWidth = Math.min(2.2, 0.9 + edge.weight * 0.25);
    if (edge.viaAll) ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const angle = Math.atan2(p3.y - p2.y, p3.x - p2.x);
    ctx.fillStyle = rgba(edge.recent ? colors.fg : colors.muted, 0.85);
    ctx.beginPath();
    ctx.moveTo(p3.x, p3.y);
    ctx.lineTo(p3.x - Math.cos(angle - 0.42) * 9, p3.y - Math.sin(angle - 0.42) * 9);
    ctx.lineTo(p3.x - Math.cos(angle + 0.42) * 9, p3.y - Math.sin(angle + 0.42) * 9);
    ctx.closePath();
    ctx.fill();

    if (edge.weight > 1) {
      const mid = cubicPoint(p0, p1, p2, p3, 0.5);
      ctx.font = `600 10px ${colors.mono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const text = String(edge.weight);
      const width = ctx.measureText(text).width + 8;
      ctx.fillStyle = rgba(colors.bg, 0.92);
      roundRect(ctx, mid.x - width / 2, mid.y - 7, width, 14, 7);
      ctx.fill();
      ctx.fillStyle = colors.muted;
      ctx.fillText(text, mid.x, mid.y);
    }
    ctx.restore();
  }

  for (const node of model.nodes) {
    const color = node.role === "queen" ? colors.accent : statusColor(node.status, colors);
    const inactive = node.status === "retired" || node.status === "stopped";
    ctx.save();
    ctx.globalAlpha = inactive ? 0.55 : 1;
    if (node.active && node.role !== "queen") {
      ctx.shadowColor = rgba(colors.success, 0.45);
      ctx.shadowBlur = 12;
    }
    ctx.fillStyle = rgba(colors.elevated, 0.96);
    roundRect(ctx, node.x, node.y, node.width, node.height, node.height / 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(color, node.active || node.role === "queen" ? 0.9 : 0.5);
    ctx.lineWidth = node.role === "queen" ? 2.2 : 1.4;
    ctx.stroke();

    const spriteSize = node.role === "queen" ? 34 : 28;
    const centerY = node.y + node.height / 2;
    if (node.role === "queen") {
      drawQueen(ctx, sprites.queen, node.x + 24, centerY, spriteSize);
    } else if (node.synthetic) {
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(node.x + 24, centerY, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = colors.accent;
      ctx.font = `700 13px ${colors.mono}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("@", node.x + 24, centerY + 1);
    } else if (node.member) {
      drawSheetSprite(
        ctx,
        sprites.sheets[spriteColor(node.member)],
        spriteColor(node.member),
        node.x + 24,
        centerY,
        spriteSize,
        frame,
        inactive ? 0.5 : 1,
      );
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `600 12px ${colors.mono}`;
    ctx.fillStyle = colors.fg;
    const label = node.role === "queen" ? labels.coordinator : node.label;
    ctx.fillText(label, node.x + 44, centerY + 1, node.width - 76);

    ctx.beginPath();
    ctx.fillStyle = rgba(color, 0.95);
    ctx.arc(node.x + node.width - 14, centerY, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawChrome(
  ctx: CanvasRenderingContext2D,
  colors: Palette,
  mode: GraphMode,
  labels: ExportLabels,
  posts: number,
  span: string,
  total: number,
): void {
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `700 15px ${colors.mono}`;
  ctx.fillStyle = colors.accent;
  ctx.fillText("Colony", 28, 30);
  ctx.fillStyle = colors.muted;
  ctx.font = `500 12px ${colors.mono}`;
  ctx.fillText(`· ${mode === "nest" ? labels.nest : labels.mentions}`, 88, 31);
  ctx.textAlign = "right";
  ctx.fillStyle = colors.muted;
  ctx.fillText(`${posts}/${total} ${labels.posts} · ${span}`, WIDTH - 28, 31);
  ctx.strokeStyle = rgba(colors.border, 0.8);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(28, 54);
  ctx.lineTo(WIDTH - 28, 54);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.font = `500 10px ${colors.mono}`;
  ctx.fillStyle = colors.muted;
  const legend = mode === "nest" ? [
    [colors.success, labels.done, false],
    [colors.fg, labels.sent, false],
    [colors.warning, labels.waiting, true],
  ] as const : [
    [colors.success, labels.active, false],
    [colors.warning, labels.waiting, false],
    [colors.muted, labels.retired, true],
  ] as const;
  let x = 28;
  for (const [color, label, dashed] of legend) {
    ctx.strokeStyle = rgba(color, 0.9);
    ctx.lineWidth = 2;
    ctx.setLineDash(dashed ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x, HEIGHT - 22);
    ctx.lineTo(x + 18, HEIGHT - 22);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colors.muted;
    ctx.fillText(label, x + 24, HEIGHT - 21);
    x += 24 + ctx.measureText(label).width + 24;
  }

  ctx.textAlign = "right";
  ctx.fillStyle = colors.muted;
  ctx.fillText(labels.export, WIDTH - 28, HEIGHT - 21);
  ctx.restore();
}

async function renderFrame(
  ctx: CanvasRenderingContext2D,
  state: ColonySnapshot,
  mode: GraphMode,
  posts: number,
  colors: Palette,
  sprites: Awaited<ReturnType<typeof loadSprites>>,
  labels: ExportLabels,
  frame: number,
  hideInactive: boolean,
  expandAll: boolean,
): Promise<void> {
  const visible = visiblePosts(state, posts);
  const model = buildGraph(state, visible, mode, { hideInactive, expandAll, otherLabel: labels.other });
  const span = formatSpan(timelineSpan(visible).ms);

  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  gradient.addColorStop(0, rgba(colors.bg, 1));
  gradient.addColorStop(1, rgba(colors.elevated, 0.55));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  drawChrome(ctx, colors, mode, labels, visible.length, span || "0m", state.board.length);

  const contentTop = 62;
  const contentBottom = HEIGHT - 42;
  const scale = Math.min((WIDTH - 56) / model.width, (contentBottom - contentTop) / model.height, 1);
  const offsetX = (WIDTH - model.width * scale) / 2;
  const offsetY = contentTop + Math.max(0, (contentBottom - contentTop - model.height * scale) / 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, contentTop - 4, WIDTH, contentBottom - contentTop + 8);
  ctx.clip();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);
  if (mode === "nest") {
    drawNest(ctx, model as NestModel, colors, sprites, frame, labels);
  } else {
    drawMentions(ctx, model as MentionModel, colors, sprites, frame, labels);
  }
  ctx.restore();
}

export async function exportGraphGif(options: ExportOptions): Promise<ExportResult> {
  const colors = readPalette();
  const sprites = await loadSprites();
  const total = options.state.board.length;
  const frameCount = Math.max(1, Math.min(MAX_FRAMES, total || 1));
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas is not available");

  // The final frame carries every colour the replay can use. One palette for
  // the whole GIF keeps the file small and the ants' colours stable.
  await renderFrame(ctx, options.state, options.mode, total, colors, sprites, options.labels, frameCount - 1, options.hideInactive, options.expandAll);
  const reference = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
  const palette = quantize(reference, 128);

  const gif = GIFEncoder();
  let previousPosts = 0;
  for (let index = 0; index < frameCount; index += 1) {
    const posts = total === 0 ? 0 : Math.max(1, Math.round(((index + 1) / frameCount) * total));
    await renderFrame(ctx, options.state, options.mode, posts, colors, sprites, options.labels, index, options.hideInactive, options.expandAll);
    const data = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
    const indexed = applyPalette(data, palette);
    const current = options.state.board[posts - 1];
    const previous = options.state.board[previousPosts - 1];
    const realGap = current && previous ? Math.max(0, current.ts - previous.ts) : 0;
    const base = options.pacing === "real" && realGap > 0 ? Math.min(600, Math.max(60, realGap / 30)) : 120;
    const delay = Math.max(30, Math.round(base / options.speed));
    gif.writeFrame(indexed, WIDTH, HEIGHT, { palette: index === 0 ? palette : undefined, delay });
    previousPosts = posts;
    options.onProgress?.(Math.round(((index + 1) / frameCount) * 88));
    if (index % 4 === 3) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  gif.finish();
  options.onProgress?.(92);
  return { bytes: gif.bytes(), frames: frameCount, width: WIDTH, height: HEIGHT };
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
}

export type UploadOptions = {
  request: (path: string, body: unknown) => Promise<{ ok?: boolean; result?: unknown; error?: string }>;
  directory: string;
  bytes: Uint8Array;
  mode: GraphMode;
  onProgress?: (progress: number) => void;
};

export async function uploadGraphGif(options: UploadOptions): Promise<{ path: string; name: string; bytes: number }> {
  const encoded = toBase64(options.bytes);
  const chunkSize = 40_000;
  const total = Math.max(1, Math.ceil(encoded.length / chunkSize));
  const exportId = `colony-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  for (let index = 0; index < total; index += 1) {
    const response = await options.request("/export/chunk", {
      directory: options.directory,
      exportId,
      index,
      total,
      data: encoded.slice(index * chunkSize, (index + 1) * chunkSize),
    });
    if (response.ok !== true) throw new Error(response.error || "The export chunk was refused");
    options.onProgress?.(92 + Math.round(((index + 1) / total) * 7));
  }
  const response = await options.request("/export/finish", {
    directory: options.directory,
    exportId,
    mode: options.mode,
  });
  if (response.ok !== true || !response.result) throw new Error(response.error || "The GIF could not be saved");
  options.onProgress?.(100);
  return response.result as { path: string; name: string; bytes: number };
}
