import type { Member } from "./types.ts";

export type SpriteSize = "xs" | "sm" | "md" | "lg";
export type SpriteColor = "amber" | "green" | "violet";

const SHEETS: Record<SpriteColor, string> = {
  amber: "../assets/ant/worker-amber/sheet.png",
  green: "../assets/ant/worker-green/sheet.png",
  violet: "../assets/ant/worker-violet/sheet.png",
};

const QUEEN = "../assets/ant/queen/queen.png";

/**
 * States an ant can be in beyond walking. Each is a 4x4 walk sheet, so the
 * swap is a background change on the same node: the animation never restarts.
 */
const STATE_SHEETS = {
  carry: "../assets/ant/state-carry/sheet.png",
  blocked: "../assets/ant/state-blocked/sheet.png",
  newborn: "../assets/ant/state-newborn/sheet.png",
} as const;

export type AntState = keyof typeof STATE_SHEETS | "walk";

/** What the ant is doing, read from the member alone. */
export function antState(member: Member): AntState {
  if (member.status === "starting") return "newborn";
  if (member.status === "failed") return "blocked";
  // A worker in review has finished its task and is carrying the result back.
  if (member.status === "waiting" && member.lastReport) return "carry";
  return "walk";
}

export function spriteColor(member: Member): SpriteColor {
  if (member.role === "verifier") return "green";
  if (member.role === "monitor") return "violet";
  const color = (member.color ?? "").toLowerCase();
  if (color.includes("7bc96f") || color.includes("green")) return "green";
  if (color.includes("9b7bd4") || color.includes("violet")) return "violet";
  return "amber";
}

function well(size?: SpriteSize, extra = ""): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = `sprite-well${size ? ` ${size}` : ""}${extra}`;
  node.setAttribute("aria-hidden", "true");
  return node;
}

/**
 * Workers use the generated 4x4 walk sheet through CSS. The negative delay
 * keeps every ant on the same global frame even when a replay re-renders the
 * node, so the animation never restarts or freezes.
 */
export function antSprite(color: SpriteColor, state: AntState = "walk"): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = `ant-sprite ant-${color}${state === "walk" ? "" : ` ant-state-${state}`}`;
  node.style.backgroundImage = `url("${state === "walk" ? SHEETS[color] : STATE_SHEETS[state]}")`;
  node.style.animationDelay = `-${((performance.now() / 1000) % 2).toFixed(3)}s`;
  return node;
}

export function antMark(size: number, className = "ant-mark"): HTMLElement {
  const mark = document.createElement("span");
  mark.className = className;
  mark.setAttribute("aria-hidden", "true");
  mark.style.width = `${size}px`;
  mark.style.height = `${size}px`;
  return mark;
}

export function queenSprite(size?: SpriteSize): HTMLElement {
  const node = well(size, " queen");
  const image = document.createElement("img");
  image.className = "sprite";
  image.src = QUEEN;
  image.alt = "";
  image.decoding = "async";
  node.append(image);
  return node;
}

export function memberSprite(member: Member, size?: SpriteSize): HTMLElement {
  const retired = member.status === "retired";
  const node = well(size, retired ? " is-retired" : "");
  node.append(antSprite(spriteColor(member), antState(member)));
  if (member.status === "waiting" || member.status === "stopped") {
    const zzz = document.createElement("span");
    zzz.className = "zzz";
    zzz.textContent = "z z";
    node.append(zzz);
  }
  return node;
}
