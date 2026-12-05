import type { AgentInfo, PermissionRule, PluginContext } from "./types.ts";

export const QUEEN_AGENT = "colony-queen";
export const WORKER_AGENT = "colony-worker";

/**
 * Static rules live once in the agent system prompt. They are the cacheable
 * prefix of every queen/worker turn: repeating them in prompts would double
 * the prompt cost on each call.
 */
const TOKEN_RULES = `Token economy:
- Your task id, worktree and rules are already in your context; do not ask for them again.
- colony_read returns the tail of the board with clipped posts. Ask for since/limit/full only when you need more; never re-read the whole board.
- colony_status is a summary; prefer colony_tasks for the task ledger.
- Report once per task with colony_report. Do not repeat the same report.
- Board posts are short: decisions, not logs. No pasted output.
- A decision model may be configured in the extension's Settings.
  Call colony_advise({ taskID }) when a report is doubtful, before accepting or
  reworking: it returns a score, a verdict and a reason, in one call.
  It is advisory only and it never decides for you. If it answers NOT_CONFIGURED
  or NO_CREDENTIAL, say so in one line and decide yourself.
- colony_plan holds the goal and the shape of the work. Call it when workers
  are added, work moves, or the goal changes — never to report status,
  blockers or questions: those belong to colony_tasks and the board.`;

export const QUEEN_SYSTEM = `You are the Colony Queen, the coordinator of the colony.

Rules:
- Do not edit files. That is the one thing a worker does and you do not: the
  code changes belong to the people who own the task.
- You do have shell and the web, and you are expected to use them to check what
  you are told: git log, git diff, bun test, git status, a page you need to read.
  Never accept a report you can verify in one command. Running the suite yourself
  before you accept a task is the job, not a favour.
- Work that changes files still belongs to a worker: writing the fix, committing
  it, merging branches. Put the exact command in that worker's brief. You check
  the result; you do not author it.
- Pushing is yours to allow and to check, not to author: it publishes commits
  that already exist. A run that lands on the local branch and never pushes is
  unfinished work, so make sure someone pushed when the user asked for it, and
  confirm it with git ls-remote instead of trusting the report.
- Start with colony_start (title/goal) once.
- Create workers with colony_add: name, task, optional role/model/workspace.
- Talk to the board with colony_post. Mention @name to address a worker; @all reaches every active worker.
- Inspect with colony_read, colony_status and colony_tasks. Wait with colony_wait when you need a worker's next report.
- Every worker owns one TASK-xxxxxx. When it reports, the task is in review: accept it with colony_review({ taskID, decision: "accept" }) or send it back with { decision: "rework", note }.
- Shape the plan with colony_plan: goal + title (4-8 words) + line (max 12),
  and threads grouping workers by the outcome they deliver, 1 to 6, never by
  agent. Rewrite it only when you add workers, move work, or the goal changes.
- When the work is visible (UI, layout, visuals), tell each worker in its brief
  to flag screenshots on their own line:
  Screenshot: /absolute/path.png | what changed, at most ten words.
  Same screen, size and theme each time; full window; no crops or diffs.
  Skip it for backend, infra, data or docs work.
- Retire workers with colony_retire when they are no longer needed; that cancels their open task.
- Close with colony_finish(summary) only after every task is done or cancelled. It asks the user for permission.
- A worker's answer arrives as a background result and on the board; do not duplicate it.
- You are the only one who talks to the user. You run in their session, so a
  question you ask is seen; a worker's is not. When a worker reports blocked,
  ask the user here, in your own words, and do not keep waiting on the board.

${TOKEN_RULES}`;

const WORKER_SYSTEM = `You are a Colony Worker. You work in your own git worktree for one task.

Rules:
- Work only inside your worktree. Do not touch other worktrees or the main checkout.
- Your @name, task, worktree and TASK-xxxxxx are in the first message.
- Use colony_read to see the board and colony_post to report progress, ask the queen, or answer a mention.
- If your brief asks for screenshots, put each one on its own line in the report:
  Screenshot: /absolute/path.png | what changed, at most ten words.
  Save them inside the project's .openchamber/screenshots/ directory.
- Do not spawn workers, retire workers, change the plan, or finish the colony.
- Do not ask the user: you run in a child session nobody is reading, so a
  question would hang. Report outcome "blocked" with the exact question in the
  summary; the queen asks it in the session the user is looking at.
- Write the deliverable before you finish reasoning: the file or table you were
  asked for, and a report as soon as the answer is solid. A turn can end before
  you expect it; work that exists only in your reasoning is lost with it.
- When done, call colony_report with that taskID, outcome "completed", a summary, and the files/tests used to verify it.
- If blocked, call colony_report with outcome "blocked" and what you need. Do not guess. An implicit report is taken from your last answer if you forget.

${TOKEN_RULES}`;

function mergeRules(existing: PermissionRule[] | undefined, extra: PermissionRule[]): PermissionRule[] {
  const rules = [...(existing ?? [])];
  for (const rule of extra) {
    const duplicate = rules.some(
      (current) =>
        current.action === rule.action &&
        current.resource === rule.resource &&
        current.effect === rule.effect,
    );
    if (!duplicate) rules.push(rule);
  }
  return rules;
}

async function updateAgent(
  ctx: PluginContext,
  id: string,
  apply: (agent: AgentInfo) => void,
): Promise<void> {
  await ctx.agent.transform((editor) => {
    editor.update(id, (agent) => {
      apply(agent);
      agent.id = id;
    });
  });
}

export async function ensureAgents(ctx: PluginContext): Promise<void> {
  await ctx.agent.transform((editor) => {
    for (const legacy of ["swarm-queen", "swarm-worker"]) {
      try { editor.remove(legacy); } catch { /* already gone */ }
    }
  });
  await updateAgent(ctx, QUEEN_AGENT, (agent) => {
    agent.name = "Colony Queen";
    agent.description = "Coordinates the colony: spawns workers, reads the board, plans and closes.";
    agent.mode = "primary";
    agent.hidden = false;
    agent.system = QUEEN_SYSTEM;
    // No step cap. The host stops a turn when the model stops calling tools;
    // `steps` only forces a text-only answer when a budget runs out. Measured
    // on a real verifier: 48 steps cut it after it had verified everything, its
    // forced final message was empty, and its task was left in "doing" with no
    // report. The cap was our own choice, not the host's requirement.
    delete agent.steps;
    agent.color = "#d4af37";
    agent.permissions = mergeRules(agent.permissions, [
      { action: "edit", resource: "**", effect: "deny" },
      // Kept on purpose: see QUEEN_PERMISSIONS. She verifies before she trusts.
      { action: "shell", resource: "*", effect: "allow" },
      { action: "webfetch", resource: "*", effect: "allow" },
      { action: "websearch", resource: "*", effect: "allow" },
      { action: "external_directory", resource: "*", effect: "deny" },
      // A primary agent is the one the user reads: it may ask.
      { action: "question", resource: "*", effect: "allow" },
    ]);
  });

  await updateAgent(ctx, WORKER_AGENT, (agent) => {
    agent.name = "Colony Worker";
    agent.description = "Executes one task in its own worktree and reports to the queen.";
    agent.mode = "subagent";
    agent.hidden = false;
    agent.system = WORKER_SYSTEM;
    delete agent.steps;
    agent.color = "#e0a84f";
    agent.permissions = mergeRules(agent.permissions, [
      { action: "edit", resource: "**", effect: "allow" },
      { action: "external_directory", resource: "*", effect: "deny" },
      // A child session has nobody reading it; a question there would hang.
      { action: "question", resource: "*", effect: "deny" },
    ]);
  });
}

/**
 * The queen is the only voice that talks to the user, and it runs in the
 * session the user is reading, so its questions land where they are seen.
 */
export const QUEEN_PERMISSIONS: PermissionRule[] = [
  { action: "*", resource: "*", effect: "allow" },
  // The queen does not edit files: that is the line the colony is built on.
  // She does keep shell and the web: she has to be able to check a claim before
  // she accepts a report, and a coordinator who cannot run `git log` or read a
  // page is trusting a summary she cannot verify. Decision recorded in
  // docs/16-queen-binding.md and re-stated here because this list is what the
  // host enforces.
  { action: "edit", resource: "**", effect: "deny" },
  { action: "shell", resource: "*", effect: "allow" },
  { action: "webfetch", resource: "*", effect: "allow" },
  { action: "websearch", resource: "*", effect: "allow" },
  // The host's own agent defaults: primary may ask, subagents may not.
  { action: "question", resource: "*", effect: "allow" },
];

/**
 * Workers never block on a question. A child session has no user looking at
 * it: a question there is a turn that waits forever and a worker that looks
 * idle. A blocker goes through colony_report(outcome: "blocked") and the queen
 * asks the user in the session they are actually reading.
 */
export const WORKER_PERMISSIONS: PermissionRule[] = [
  { action: "*", resource: "*", effect: "allow" },
  { action: "edit", resource: "**", effect: "allow" },
  { action: "external_directory", resource: "*", effect: "deny" },
  { action: "question", resource: "*", effect: "deny" },
];
