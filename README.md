<p align="center">
  <img src="panel/logo.svg" width="96" alt="Colony">
</p>

<h1 align="center">Colony</h1>

<p align="center">
  A terrarium for agents on OpenChamber.<br>
  One queen digs the tunnels, the workers carry the soil, and you watch the nest from above.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-e8b74a"></a>
  <img alt="OpenChamber" src="https://img.shields.io/badge/OpenChamber-%E2%89%A5%202.7.2-6e7bd4">
  <img alt="version" src="https://img.shields.io/badge/version-0.2.6-e8b74a">
  <img alt="agents" src="https://img.shields.io/badge/agents-colony-7bc96f">
  <img alt="inspired by Google Antigravity Swarm" src="https://img.shields.io/badge/inspired%20by-Antigravity%20Swarm-b8a06a">
</p>

![The colony overview](media/overview.png)

## A colony, not a queue

One agent can hold a small task in its head. A project is a different animal:
several pieces of work at once, some of which dig into the same tunnel, and a
person who needs to see the whole nest without reading five conversations.

Colony puts a queen in charge of that nest.

- **The queen plans and judges.** She splits the goal into chambers, gives each
  one to a worker, reads what comes back, and closes the run. She keeps shell and
  web access, so she can put a claim under the lamp before she believes it:
  `git log`, the test suite, the page itself. She does not edit files. Digging is
  the workers' work.
- **Every worker has its own chamber.** Each runs in a registered git worktree, so
  two of them never touch the same file and your checkout stays undisturbed until
  the tunnels are joined. When the project folder is not a git repository there is
  no worktree to make; the board says so, names the folder, and the workers share
  the checkout instead of pretending they are isolated.
- **The board is the trail.** Posts, reports, permission requests and reviews in
  one line, marked by author, with `@name` for one member and `@all` for the whole
  colony. You can read where the ants have been.
- **The nest shows the shape.** Chambers for each piece of work, a mentions graph,
  a replay of how the run unfolded, and a GIF of it. The sight of a colony
  working is the point: it tells you at a glance who is digging, who is waiting,
  and who is standing still.

![The board](media/board.png)

![The nest](media/graph.png)

## Where the idea comes from

Colony is a reimplementation of the **Swarm** that ships inside
[Google Antigravity](https://antigravity.google), studied as behaviour and as a
data model: a queen session that coordinates, workers in isolated worktrees, a
shared board, an overview with chambers and a replay.

That work is proprietary, so nothing of it is copied here. No code, no prompts,
no CSS, no art. What was taken is the shape of the idea; the implementation is
its own, written against the OpenChamber and OpenCode SDKs, with the evidence
in the code and in the commit messages. If you have used Swarm, this will feel
familiar, in a different tank.

## Install

1. OpenChamber, 2.7.2 or newer.
2. Settings → Extensions → add this repository's URL, or the zip from a release.
3. Approve the permissions the dialog lists. A git install is the only kind that
   receives updates: raise the version and push, and OpenChamber offers it.

## Use

Ask for a colony where you are already working. That is the whole first step: the
session you write in becomes the queen's, its agent switches to `colony-queen`,
and it starts planning. There is no second session to open and no button to
press; the panel is where you watch the nest, not where you launch it.

```
Start a colony to move the parser out of the legacy module and get the suite green.
```

The queen reads that, sizes the work, and gives each piece to a worker in its own
worktree. From then on the panel shows the board, the roster and the nest while
your session stays the place the queen talks to you.

Starting again in a project whose last colony was closed needs nothing from you:
the finished run stays on disk as history and the new one begins. A session can
do that on its own, and so can the panel.

### Models

Each colony runs on the model OpenChamber has selected, unless you choose
otherwise. Queen and workers can use a different provider, model and reasoning
effort, saved per project so the next run starts the same way: open the panel's
**Settings** tab and pick them there. A change saved while a colony runs applies
to the queen immediately and to workers created after it.

### What it costs

The overview's figure is the colony's own spend: what its sessions cost from the
moment it took them over. A colony started from a chat you have been using for
weeks opens near zero, because the history before it is not the colony's work.
Runs created before this was measured have no starting point recorded, and their
line says *since the session began* rather than passing a lifetime total off as
the colony's.

## What a worker inherits

Every worker is a session of the same project, so it sees the project's skills and
MCP servers. That is OpenChamber's model, not a choice Colony makes, and it has a
price worth knowing before you spawn ten workers:

- A skill costs its name and description. Its body is loaded only when the skill
  is actually used.
- An MCP server costs every tool it exposes, in every request, for every worker.
  Ten servers in a project is a bill ten workers each pay on every turn.

Neither can be scoped to one worker today: the manifest has no per-session
scope for skills or MCP, and an agent cannot drop them. If your project carries
heavy tooling, the cheap colony is a small one.

## When a worker goes quiet

A worker's turn can end without a report: it ran out of room, the provider
stopped, or it simply answered in prose and called nothing. Colony does not leave
that task in `doing` while everyone waits:

- The task closes with the reason and the board carries a `[no-report]` line.
- The queen is woken and told, with the session to read before reassigning it.
- The work may exist on disk even when the report does not, which is why the
  queen is pointed at the session first.

There is no step cap on either agent. OpenCode ends a turn when the model stops
calling tools, and a cap only forces a final answer that can arrive empty.

## What it stores

The colony's state lives in the extension's storage on your OpenChamber server:
board, roster, plan, tasks. Model choices and the colony language live in
`.openchamber/colony.json` in the project, so a clone starts configured. Nothing
leaves your machine except the model calls you configured.

## How it is built

It is an extension, not a fork. Everything the host already provides is used
rather than reimplemented: session state, turn events, worktrees, waiting,
permissions. Each of those decisions carries a measurement in the code that
depends on it.

Three surfaces, one colony:

| Surface | What it does |
| --- | --- |
| Panel | the tabs, board, nest and composer you watch |
| Service | one background process that receives the host's session events and answers the panel |
| Plugin | the `colony_*` tools the queen and workers call inside OpenCode |

## Development

```bash
bun install
bun run build      # the four bundles the host loads; they are committed
bun test           # the whole suite
bun run check      # the SDK's own package check
bun run package    # the zip
```

The bundles are versioned on purpose: a git install copies the repository and
never builds it. `bun run build` inlines the version, and a test fails if the
committed bundle stops matching its source.

Some checks exist because the compiler cannot see them: the host silently drops
an event type it does not know, so the plugin waits for a signal that never
arrives, and a test reads the host's own log to catch it.

## Third-party

| Project | What for | Licence |
| --- | --- | --- |
| [OpenChamber](https://github.com/openchamber/openchamber) | the host: panels, service, plugin loading | see its repository |
| [OpenCode](https://github.com/sst/opencode) | the agent runtime the host drives | see its repository |
| [Remixicon](https://remixicon.com) | icon names the mark uses | Apache-2.0 |
| [gifenc](https://github.com/mattdesl/gifenc) | GIF export of the nest | MIT |

Colony is not affiliated with Google or with Antigravity. Swarm was studied as a
reference; this is an independent implementation.

Full notices in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Licence

MIT. See [`LICENSE`](LICENSE).
