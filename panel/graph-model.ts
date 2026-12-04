import type { ColonySnapshot, Member, PlanStep, Post, Task } from "../shared/types.ts";

export type GraphMode = "nest" | "mentions";
export type Pacing = "even" | "real";
export type NestStatus = "active" | "done" | "blocked" | "waiting" | "retired" | "idle";

export type HexPoint = [number, number];

export type NestQueen = {
  x: number;
  y: number;
  r: number;
  width: number;
  height: number;
  done: number;
  total: number;
  status: NestStatus;
  postCount: number;
};

export type NestThread = {
  id: string;
  owner?: string;
  member?: Member;
  /** Members of an outcome group; empty for a per-agent thread. */
  members?: Member[];
  /** True when this hex stands for a deliverable, not a person. */
  group?: boolean;
  /** What the group delivers, shown as the sub-line. */
  goal?: string;
  title: string;
  description: string;
  steps: PlanStep[];
  task?: Task;
  done: number;
  total: number;
  status: NestStatus;
  postCount: number;
  x: number;
  y: number;
  r: number;
  width: number;
  height: number;
  points: HexPoint[];
};

export type NestEdgeKind = "done" | "sent" | "waiting" | "idle";

export type NestEdge = {
  from: "queen" | string;
  to: "queen" | string;
  kind: NestEdgeKind;
};

export type NestModel = {
  mode: "nest";
  width: number;
  height: number;
  queen: NestQueen;
  threads: NestThread[];
  edges: NestEdge[];
  posts: number;
  cursorTs: number;
};

export type MentionStatus = "queen" | Member["status"];

export type MentionNode = {
  id: string;
  name: string;
  label: string;
  role: "queen" | Member["role"] | "all";
  member?: Member;
  synthetic?: boolean;
  status: MentionStatus;
  active: boolean;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  postCount: number;
  mentionCount: number;
  lastPost?: Post;
};

export type MentionEdge = {
  from: string;
  to: string;
  weight: number;
  viaAll: boolean;
  recent: boolean;
};

export type MentionModel = {
  mode: "mentions";
  width: number;
  height: number;
  nodes: MentionNode[];
  edges: MentionEdge[];
  posts: number;
  cursorTs: number;
  broadcasts: number;
};

export type GraphModel = NestModel | MentionModel;

export type NestOptions = {
  /** Shown when plan steps have no owner. */
  otherLabel?: string;
  /** Width the graph is rendered into; narrow panes stack the hexes. */
  availableWidth?: number;
};

const MIN_WORLD_WIDTH = 940;
const MIN_WORLD_HEIGHT = 556;

export function visiblePosts(state: ColonySnapshot, replayCount: number | null): Post[] {
  const count = replayCount === null ? state.board.length : Math.max(0, Math.min(replayCount, state.board.length));
  return count === state.board.length ? state.board : state.board.slice(0, count);
}

export function cursorTime(posts: Post[]): number {
  return posts.length > 0 ? posts[posts.length - 1].ts : 0;
}

export function timelineSpan(posts: Post[]): { posts: number; first?: Post; last?: Post; ms: number } {
  const first = posts[0];
  const last = posts[posts.length - 1];
  return { posts: posts.length, first, last, ms: first && last ? Math.max(0, last.ts - first.ts) : 0 };
}

export function formatSpan(ms: number): string {
  const totalMinutes = Math.max(0, Math.round(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 48) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  return `${minutes}m`;
}

export function flatHexPoints(cx: number, cy: number, r: number): HexPoint[] {
  // Flat-top hexagon: width 2r, height sqrt(3) * r.
  const halfH = (Math.sqrt(3) / 2) * r;
  return [
    [cx - r * 0.5, cy - halfH],
    [cx + r * 0.5, cy - halfH],
    [cx + r, cy],
    [cx + r * 0.5, cy + halfH],
    [cx - r * 0.5, cy + halfH],
    [cx - r, cy],
  ];
}

function hexWidth(r: number): number {
  // Slightly wider than a pure hexagon: the label needs the room and the
  // chamber reads as a hollow, not a wall.
  return r * 2.25;
}

function hexHeight(r: number): number {
  return Math.sqrt(3) * r;
}

function normalizeOwner(step: PlanStep): string {
  return String(step.owner ?? "").trim().toLowerCase();
}

function memberPostCount(posts: Post[], name: string): number {
  let count = 0;
  for (const post of posts) {
    if (post.from === name) count += 1;
  }
  return count;
}

function threadStatus(steps: PlanStep[], member: Member | undefined): NestStatus {
  if (steps.some((step) => step.status === "blocked")) return "blocked";
  if (member?.status === "failed") return "blocked";
  if (steps.length > 0 && steps.every((step) => step.status === "done")) return "done";
  if (steps.some((step) => step.status === "doing")) return "active";
  if (member?.status === "working" || member?.status === "starting") return "active";
  if (member?.status === "waiting") return "waiting";
  if (member?.status === "retired" || member?.status === "stopped") return "retired";
  return "idle";
}

function ringAngles(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  if (count === 2) return [Math.PI, 0];
  if (count === 3) return [Math.PI, -Math.PI / 3, Math.PI / 3];
  if (count === 4) return [Math.PI, -Math.PI / 2, 0, Math.PI / 2];
  return Array.from({ length: count }, (_, index) => -Math.PI / 2 + (index * Math.PI * 2) / count);
}

function taskOwner(value: string | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

/**
 * A member's work is its task. When tasks exist they win over plan steps, so
 * a reassignment or a rework keeps the same hexagon and the same title.
 */
function tasksByOwner(state: ColonySnapshot): Map<string, Task[]> {
  const groups = new Map<string, Task[]>();
  for (const task of state.tasks ?? []) {
    if (task.status === "cancelled") continue;
    const key = taskOwner(task.owner);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(task);
    groups.set(key, list);
  }
  return groups;
}

function taskNestThread(task: Task): NestStatus {
  if (task.status === "done") return "done";
  if (task.status === "review") return "waiting";
  if (task.status === "doing") return "active";
  return "idle";
}

export function buildNest(state: ColonySnapshot, posts: Post[], options: NestOptions = {}): NestModel {
  const names = new Set<string>();
  for (const post of posts) {
    if (post.from !== "panel" && post.from !== "system" && post.from !== "queen") names.add(post.from);
    for (const mention of post.mentions) {
      if (mention !== "all" && mention !== "queen") names.add(mention);
    }
  }
  const now = cursorTime(posts);
  const live = posts.length === state.board.length;
  const canShow = (member: Member): boolean => {
    if (live) return true;
    if (!now) return names.has(member.name);
    if (member.createdAt && member.createdAt > now && !names.has(member.name)) return false;
    return true;
  };

  const groups = new Map<string, PlanStep[]>();
  for (const step of state.plan.steps) {
    const owner = normalizeOwner(step);
    const key = owner || "other";
    const list = groups.get(key) ?? [];
    list.push(step);
    groups.set(key, list);
  }

  const usableMembers = Object.values(state.members).filter((member) => canShow(member));
  const tasks = tasksByOwner(state);
  const hasTasks = (state.tasks ?? []).some((task) => task.status !== "cancelled");
  if (!hasTasks) {
    if (groups.size === 0) {
      for (const member of usableMembers) {
        if (member.status === "retired" && memberPostCount(posts, member.name) === 0) continue;
        groups.set(member.name, []);
      }
    }
  } else {
    // Tasks replace plan steps as the unit of work; members without a task
    // stay visible as idle hexes so the roster is never hidden.
    groups.clear();
    for (const member of usableMembers) {
      groups.set(member.name, []);
    }
  }

  const rawThreadsByAgent = [...groups.entries()].map(([key, steps]) => {
    if (key === "queen") return null;
    const member = key === "other" ? undefined : state.members[key];
    if (member && !canShow(member)) return null;
    const owned = hasTasks && member ? (tasks.get(member.name) ?? []) : [];
    const task = owned[0];
    const done = task ? (task.status === "done" ? 1 : 0) : steps.filter((step) => step.status === "done").length;
    const total = task ? 1 : steps.length;
    const status = task ? taskNestThread(task) : threadStatus(steps, member);
    const fallback = options.otherLabel ?? "Other";
    const title = task ? task.title : total === 1 ? steps[0].title : member ? `@${member.name}` : key === "other" ? fallback : `@${key}`;
    const description = task ? task.description : steps.map((step) => step.title).join(" · ");
    return {
      id: member?.name ?? (key === "other" ? "other" : key),
      owner: member?.name ?? (key === "other" ? undefined : key),
      member,
      title,
      description,
      steps,
      task,
      done,
      total,
      status,
      postCount: member ? memberPostCount(posts, member.name) : 0,
    } satisfies Omit<NestThread, "x" | "y" | "r" | "width" | "height" | "points">;
  }).filter((thread): thread is NonNullable<typeof thread> => Boolean(thread));

  // Outcome groups replace per-agent hexes when the plan declares threads:
  // a deliverable is what the user cares about, a roster is what Members shows.
  const planThreads = state.plan.threads ?? [];
  const groupThreads = planThreads.length > 0
    ? planThreads
        .map((thread) => {
          const membersInGroup = thread.tasks
            .map((name) => state.members[name])
            .filter((member): member is Member => Boolean(member) && canShow(member));
          const owned = membersInGroup.flatMap((member) => tasks.get(member.name) ?? []);
          const done = owned.filter((task) => task.status === "done").length;
          const total = owned.length;
          const status: NestStatus = membersInGroup.some((member) => member.status === "failed")
            ? "blocked"
            : owned.length > 0 && done === total
              ? "done"
              : membersInGroup.some((member) => member.status === "working" || member.status === "starting")
                ? "active"
                : membersInGroup.some((member) => member.status === "waiting")
                  ? "waiting"
                  : membersInGroup.length === 0
                    ? "idle"
                    : "waiting";
          return {
            id: thread.id,
            owner: membersInGroup[0]?.name,
            member: membersInGroup[0],
            members: membersInGroup,
            group: true,
            goal: thread.goal,
            title: thread.title,
            description: thread.goal ?? thread.title,
            steps: [],
            done,
            total,
            status,
            postCount: membersInGroup.reduce((sum, member) => sum + memberPostCount(posts, member.name), 0),
          } satisfies Omit<NestThread, "x" | "y" | "r" | "width" | "height" | "points">;
        })
    : [];
  type RawThread = Omit<NestThread, "x" | "y" | "r" | "width" | "height" | "points">;
  // Members the plan did not put in any thread still exist and work. Grouping
  // by outcome hid them: the Roster said 3 and the graph drew 2, because a
  // worker with its own task was in no thread. They are added back as their own
  // hex, next to the outcome groups.
  const grouped = new Set(groupThreads.flatMap((thread) => (thread.members ?? []).map((member) => member.name)));
  const ungrouped = rawThreadsByAgent.filter(
    (thread) => thread.member && !grouped.has(thread.member.name) && thread.member.status !== "retired",
  );
  const rawThreads: RawThread[] = groupThreads.length > 0 ? [...groupThreads, ...ungrouped] : rawThreadsByAgent;

  const rank: Record<NestStatus, number> = { blocked: 0, active: 1, waiting: 2, idle: 3, done: 4, retired: 5 };
  rawThreads.sort((a, b) => rank[a.status] - rank[b.status] || a.title.localeCompare(b.title));

  const count = rawThreads.length;
  const available = options.availableWidth && options.availableWidth > 0 ? options.availableWidth : MIN_WORLD_WIDTH;
  const compact = available < 620;
  const radius = compact ? 84 : count <= 2 ? 168 : count <= 6 ? 136 : count <= 12 ? 104 : 78;
  const placed: NestThread[] = [];
  let width = MIN_WORLD_WIDTH;
  let height = MIN_WORLD_HEIGHT;
  let queenX = width / 2;
  let queenY = height / 2;
  let queenRadius = radius * 1.05;

  if (compact) {
    width = Math.max(340, available);
    const cols = 2;
    const rows = Math.max(1, Math.ceil(count / cols));
    const gap = 14;
    const rowGap = hexHeight(radius) + 18;
    // The queen sits at the top centre and the first row starts below her.
    // A fixed 198 ignored the chamber radius, so on a wide phone the queen
    // overlapped the row by 59px. Place the row from her own geometry.
    queenX = width / 2;
    queenY = 92;
    queenRadius = radius * 1.1;
    const startY = queenY + queenRadius + hexHeight(radius) / 2 + 18;
    height = Math.max(430, startY + (rows - 1) * rowGap + hexHeight(radius) / 2 + 24);
    rawThreads.forEach((source, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const rowCount = Math.min(cols, count - row * cols);
      const x = width / 2 + (col - (rowCount - 1) / 2) * (hexWidth(radius) + gap);
      const y = startY + row * rowGap;
      placed.push({
        ...source,
        x,
        y,
        r: radius,
        width: hexWidth(radius),
        height: hexHeight(radius),
        points: flatHexPoints(0, 0, radius),
      });
    });
  } else {
    let maxRadius = 0;
    let cursor = 0;
    for (let ringIndex = 0; cursor < count; ringIndex += 1) {
      const inRing = ringIndex === 0 ? Math.min(count, 6) : Math.min(count - cursor, 10);
      // Round chambers are wider than hexes at the same radius: the ring grows
      // so pockets never overlap.
      const ringRadius = ringIndex === 0 ? (count <= 2 ? radius * 2.1 : radius * 2.45) : radius * 2.45 * (ringIndex + 1);
      maxRadius = Math.max(maxRadius, ringRadius);
      const angles = ringAngles(inRing);
      for (let index = 0; index < inRing; index += 1) {
        const source = rawThreads[cursor + index];
        const angle = angles[index] ?? 0;
        placed.push({
          ...source,
          x: Math.cos(angle) * ringRadius,
          y: Math.sin(angle) * ringRadius,
          r: radius,
          width: hexWidth(radius),
          height: hexHeight(radius),
          points: flatHexPoints(0, 0, radius),
        });
      }
      cursor += inRing;
    }
    // The world hugs the colony: a fixed minimum canvas shrank the chambers
  // every time it was fitted to the stage, which read as tiny ants in a void.
    // Room for the label under the lowest chamber and a rim all round.
    // The world is the colony's bounding box plus a label strip, nothing more:
    // a fixed minimum canvas is what shrank the chambers when fitted.
    const halfW = maxRadius + radius * 1.15 + 20;
    const halfH = maxRadius + hexHeight(radius) / 2 + 74;
    width = Math.max(320, halfW * 2);
    height = Math.max(280, halfH * 2);
    queenX = width / 2;
    queenY = height / 2;
    queenRadius = radius * 1.06;
    for (const thread of placed) {
      thread.x += queenX;
      thread.y += queenY;
    }
  }

  const queenStatus: NestStatus = state.status === "done" ? "done" : "active";
  const queenDone = state.plan.steps.filter((step) => step.status === "done").length;
  const queenTotal = state.plan.steps.length;
  const queen: NestQueen = {
    x: queenX,
    y: queenY,
    r: queenRadius,
    width: hexWidth(queenRadius),
    height: hexHeight(queenRadius),
    done: queenDone,
    total: queenTotal,
    status: queenStatus,
    postCount: memberPostCount(posts, "queen"),
  };

  const last = posts[posts.length - 1];
  const edges: NestEdge[] = placed.map((thread) => {
    let kind: NestEdgeKind = "idle";
    if (thread.status === "waiting") kind = "waiting";
    else if (thread.total > 0 && thread.done === thread.total) kind = "done";
    if (last && thread.owner) {
      if (last.from === "queen" && last.mentions.includes(thread.owner)) kind = "sent";
      else if (last.from === thread.owner) kind = "sent";
    }
    if (thread.status === "waiting" && kind !== "sent") kind = "waiting";
    return { from: "queen", to: thread.id, kind };
  });

  return { mode: "nest", width, height, queen, threads: placed, edges, posts: posts.length, cursorTs: now };
}

function isInactive(member: Member): boolean {
  return member.status === "retired" || member.status === "stopped";
}

function mentionDepth(adjacency: Map<string, Set<string>>, queenID: string): Map<string, number> {
  const depth = new Map<string, number>([[queenID, 0]]);
  const queue = [queenID];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    const nextDepth = (depth.get(current) ?? 0) + 1;
    for (const next of adjacency.get(current) ?? []) {
      if (depth.has(next)) continue;
      depth.set(next, nextDepth);
      queue.push(next);
    }
  }
  return depth;
}

export type MentionOptions = {
  hideInactive: boolean;
  expandAll: boolean;
  /** Width the graph is rendered into; the layout gets denser on narrow panes. */
  availableWidth?: number;
};

export function buildMentions(state: ColonySnapshot, posts: Post[], options: MentionOptions): MentionModel {
  const live = posts.length === state.board.length;
  const now = cursorTime(posts);
  const lastSeq = posts[posts.length - 1]?.seq ?? 0;
  const byID = new Map<string, Member>();
  for (const member of Object.values(state.members)) byID.set(member.name, member);

  const postCount = new Map<string, number>();
  const mentionCount = new Map<string, number>();
  const lastPost = new Map<string, Post>();
  const activity = new Set<string>();
  let broadcasts = 0;

  for (const post of posts) {
    const from = post.from === "queen" ? "queen" : post.from;
    if (from === "queen" || byID.has(from)) {
      postCount.set(from, (postCount.get(from) ?? 0) + 1);
      lastPost.set(from, post);
      activity.add(from);
    }
    for (const mention of post.mentions) {
      if (mention === "all") {
        broadcasts += 1;
        if (!options.expandAll) activity.add("all");
        continue;
      }
      mentionCount.set(mention, (mentionCount.get(mention) ?? 0) + 1);
      if (byID.has(mention) || mention === "queen") activity.add(mention);
    }
  }

  const nodes: MentionNode[] = [];
  if (state.queen) {
    nodes.push({
      id: "queen",
      name: "queen",
      label: "Coordinator",
      role: "queen",
      status: "queen",
      active: true,
      depth: 0,
      x: 0,
      y: 0,
      width: 176,
      height: 48,
      postCount: postCount.get("queen") ?? 0,
      mentionCount: mentionCount.get("queen") ?? 0,
      lastPost: lastPost.get("queen"),
    });
  }

  for (const member of Object.values(state.members)) {
    if (options.hideInactive && isInactive(member)) continue;
    if (!live && (now === 0 || member.createdAt > now) && !activity.has(member.name)) continue;
    if (!state.queen && member.name === "queen") continue;
    nodes.push({
      id: member.name,
      name: member.name,
      label: `@${member.name}`,
      role: member.role,
      member,
      status: member.status,
      active: member.status === "working" || member.status === "starting",
      depth: 1,
      x: 0,
      y: 0,
      width: 176,
      height: 48,
      postCount: postCount.get(member.name) ?? 0,
      mentionCount: mentionCount.get(member.name) ?? 0,
      lastPost: lastPost.get(member.name),
    });
  }

  const allNeeded = !options.expandAll && broadcasts > 0 && nodes.length > 1;
  if (allNeeded) {
    nodes.push({
      id: "all",
      name: "all",
      label: "@all",
      role: "all",
      synthetic: true,
      status: "queen",
      active: false,
      depth: 1,
      x: 0,
      y: 0,
      width: 120,
      height: 44,
      postCount: 0,
      mentionCount: broadcasts,
      lastPost: undefined,
    });
  }

  const present = new Set(nodes.map((node) => node.id));
  const edges = new Map<string, MentionEdge>();
  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string): void => {
    if (a === b) return;
    const set = adjacency.get(a) ?? new Set<string>();
    set.add(b);
    adjacency.set(a, set);
    const reverse = adjacency.get(b) ?? new Set<string>();
    reverse.add(a);
    adjacency.set(b, reverse);
  };

  for (const post of posts) {
    const from = post.from === "queen" ? "queen" : post.from;
    if (!present.has(from)) continue;
    const recent = post.seq === lastSeq;
    for (const mention of post.mentions) {
      const targets: string[] = [];
      let viaAll = false;
      if (mention === "all") {
        viaAll = true;
        if (options.expandAll) {
          for (const member of Object.values(state.members)) {
            if (member.name === from) continue;
            if (options.hideInactive && isInactive(member)) continue;
            if (!present.has(member.name)) continue;
            if (member.createdAt > post.ts) continue;
            targets.push(member.name);
          }
        } else if (present.has("all")) {
          targets.push("all");
        }
      } else if (present.has(mention) && mention !== from) {
        targets.push(mention);
      }
      for (const to of targets) {
        const key = `${from}\u0000${to}`;
        const edge = edges.get(key);
        if (edge) {
          edge.weight += 1;
          edge.recent = edge.recent || recent;
          edge.viaAll = edge.viaAll || viaAll;
        } else {
          edges.set(key, { from, to, weight: 1, viaAll, recent });
        }
        link(from, to);
      }
    }
  }

  const depth = mentionDepth(adjacency, "queen");
  for (const node of nodes) {
    if (node.id === "all") node.depth = 1;
    else node.depth = Math.min(depth.get(node.id) ?? 1, 4);
  }

  const targetWidth =
    options.availableWidth && options.availableWidth > 0 ? Math.max(320, options.availableWidth) : MIN_WORLD_WIDTH;
  const narrow = targetWidth < 540;
  const medium = targetWidth >= 540 && targetWidth < 800;
  const nodeW = narrow ? 150 : medium ? 196 : nodes.length > 28 ? 156 : 176;
  const gapX = narrow ? 10 : 16;
  const idealPerRow = Math.max(1, Math.floor((targetWidth - 72 + gapX) / (nodeW + gapX)));
  const perRow = narrow ? 2 : Math.max(1, Math.min(medium ? 2 : 6, idealPerRow, Math.max(1, nodes.length)));
  const rowH = narrow ? 74 : 80;
  const minWorld = targetWidth >= 800 ? MIN_WORLD_WIDTH : targetWidth;
  const worldWidth = Math.max(minWorld, perRow * (nodeW + gapX) + 72);
  const queenNode = nodes.find((node) => node.id === "queen");
  if (queenNode) {
    queenNode.width = narrow ? 196 : 190;
    queenNode.height = 52;
    queenNode.x = (worldWidth - queenNode.width) / 2;
    queenNode.y = 28;
  }

  const buckets = new Map<number, MentionNode[]>();
  const sorted = nodes
    .filter((node) => node.id !== "queen")
    .sort((a, b) => a.depth - b.depth || numberRank(a) - numberRank(b) || a.name.localeCompare(b.name));
  for (const node of sorted) {
    const bucket = buckets.get(node.depth) ?? [];
    bucket.push(node);
    buckets.set(node.depth, bucket);
  }
  const rows: MentionNode[][] = [];
  for (const depth of [...buckets.keys()].sort((a, b) => a - b)) {
    const bucket = buckets.get(depth) ?? [];
    for (let index = 0; index < bucket.length; index += perRow) {
      rows.push(bucket.slice(index, index + perRow));
    }
  }

  let y = queenNode ? 112 : 32;
  for (const row of rows) {
    if (row.length === 0) continue;
    const totalW = row.length * nodeW + (row.length - 1) * gapX;
    let x = (worldWidth - totalW) / 2;
    for (const node of row) {
      node.width = nodeW;
      node.x = x;
      node.y = y;
      x += nodeW + gapX;
    }
    y += rowH;
  }

  const worldHeight = Math.max(narrow ? 380 : MIN_WORLD_HEIGHT, y + 36);
  for (const node of nodes) {
    if (node.id === "queen") {
      node.x = (worldWidth - node.width) / 2;
    }
  }

  return {
    mode: "mentions",
    width: worldWidth,
    height: worldHeight,
    nodes,
    edges: [...edges.values()],
    posts: posts.length,
    cursorTs: now,
    broadcasts,
  };
}

function numberRank(node: MentionNode): number {
  if (node.role === "queen") return 0;
  if (node.synthetic) return 1;
  return 2;
}

export function buildGraph(
  state: ColonySnapshot,
  posts: Post[],
  mode: GraphMode,
  options: { hideInactive: boolean; expandAll: boolean; otherLabel?: string; availableWidth?: number },
): GraphModel {
  if (mode === "nest") return buildNest(state, posts, { otherLabel: options.otherLabel, availableWidth: options.availableWidth });
  return buildMentions(state, posts, {
    hideInactive: options.hideInactive,
    expandAll: options.expandAll,
    availableWidth: options.availableWidth,
  });
}
