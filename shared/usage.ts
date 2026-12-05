import type { ColonySnapshot } from "./types.ts";

export type UsageMember = {
  name: string;
  cost: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type Usage = {
  cost: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Share of prompt tokens served from cache, 0–1. Higher is cheaper. */
  cacheRate: number;
  /**
   * True when a session in this colony was never given a baseline, so the
   * figures are that session's lifetime totals rather than the colony's spend.
   * A colony created before baselines existed reads like this, and saying so is
   * better than quietly redefining the number under the reader.
   */
  lifetime?: boolean;
  members: UsageMember[];
};

export function emptyUsage(): Usage {
  return { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheRate: 0, members: [] };
}

export function usageOf(state: ColonySnapshot, costs: Record<string, { cost?: number; tokens?: { input?: number; output?: number; cache?: { read?: number; write?: number } } }>): Usage {
  const members: UsageMember[] = [];
  const total = emptyUsage();
  const add = (target: UsageMember | Usage, info: { cost?: number; tokens?: { input?: number; output?: number; cache?: { read?: number; write?: number } } } | undefined): void => {
    if (!info) return;
    const input = info.tokens?.input ?? 0;
    const cacheRead = info.tokens?.cache?.read ?? 0;
    target.cost += info.cost ?? 0;
    target.input += input;
    target.output += info.tokens?.output ?? 0;
    target.cacheRead += cacheRead;
    target.cacheWrite += info.tokens?.cache?.write ?? 0;
  };

  const queen = state.queen ? costs[state.queen.sessionID] : undefined;
  add(total, queen);
  if (state.queen) {
    members.push({ name: "queen", cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    add(members[members.length - 1], queen);
  }
  for (const member of Object.values(state.members)) {
    const entry: UsageMember = { name: member.name, cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    add(entry, costs[member.sessionID]);
    members.push(entry);
    add(total, costs[member.sessionID]);
  }

  const promptTokens = total.input + total.cacheRead;
  total.cacheRate = promptTokens > 0 ? total.cacheRead / promptTokens : 0;
  // A colony with no recorded baseline reports its sessions' lifetime totals.
  const tracked = [state.queen?.sessionID, ...Object.values(state.members).map((m) => m.sessionID)].filter(Boolean);
  total.lifetime = tracked.length > 0 && tracked.some((id) => !state.usageBase?.[id as string]);
  total.members = members.sort((a, b) => b.cost - a.cost);
  return total;
}

export function formatCost(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}
