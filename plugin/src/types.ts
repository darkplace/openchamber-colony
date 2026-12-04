import type { ColonySnapshot, ColonyState, ToolResult } from "../../shared/types.ts";

export type PermissionRule = {
  action: string;
  resource: string;
  effect: "allow" | "deny" | "ask";
};

export type SessionInfo = {
  id: string;
  parentID?: string;
  projectID?: string;
  title: string;
  agent?: string;
  /**
   * The host reports a session model as `{ id, providerID, variant }`; older
   * builds used `modelID`. Both shapes reach us, so both are accepted.
   */
  model?: { providerID: string; id?: string; modelID?: string; variant?: string };
  metadata?: Record<string, unknown>;
  permissions?: PermissionRule[];
  location?: { directory: string };
  time?: { created?: number; updated?: number; busy?: number; idle?: number; archived?: number };
  outcome?: "completed" | "failed" | null;
  activity?: string;
  cost?: number;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
};

export type SessionRef = { sessionID: string };

export type ToolContext = {
  sessionID: string;
  messageID?: string;
  agent?: string;
  directory?: string;
  worktree?: string;
  abort?: AbortSignal;
  metadata?: (input: { title?: string; metadata?: Record<string, unknown> }) => void;
  ask?: (input: {
    permission: string;
    patterns: string[];
    always: string[];
    metadata: Record<string, unknown>;
  }) => Promise<void>;
};

export type ToolSpec = {
  name: string;
  description: string;
  input: Record<string, unknown>;
  execute: (input: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>;
};

export type ToolEditor = {
  add: (tool: ToolSpec) => void;
  update: (name: string, fn: (tool: ToolSpec) => void) => void;
  remove: (name: string) => void;
  namespace: (input: { name: string; description: string }) => void;
  list: () => ToolSpec[];
  get: (name: string) => ToolSpec | undefined;
};

export type AgentInfo = {
  id: string;
  name: string;
  description?: string;
  mode: "subagent" | "primary" | "all";
  hidden?: boolean;
  system?: string;
  permissions?: PermissionRule[];
  steps?: number;
  color?: string;
  model?: { providerID: string; modelID: string };
  request?: Record<string, unknown>;
};

export type AgentEditor = {
  list: () => AgentInfo[];
  get: (id: string) => AgentInfo | undefined;
  default: (id?: string) => string | undefined;
  update: (id: string, fn: (agent: AgentInfo) => void) => void;
  remove: (id: string) => void;
};

export type PermissionRequest = {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string;
};

export type PermissionAPI = {
  assert: (input: {
    sessionID: string;
    action: string;
    resources: string[];
    save?: string[];
    source?: { type: "tool"; messageID?: string; id?: string };
    metadata?: Record<string, unknown>;
  }) => Promise<void>;
  list: (input: { sessionID: string }) => Promise<PermissionRequest[]>;
  reply: (input: { sessionID: string; requestID: string; decision: "once" | "always" | "reject"; message?: string }) => Promise<unknown>;
  hook: (
    name: "evaluate",
    handler: (event: {
      sessionID: string;
      action: string;
      resources: string[];
      effect: "allow" | "deny" | "ask";
      message?: string;
      metadata?: Record<string, unknown>;
    }) => unknown,
  ) => Promise<{ dispose?: () => void }> | { dispose?: () => void };
};

export type PluginContext = {
  app: { version: string };
  permission?: PermissionAPI;
  location: {
    directory: string;
    project: { id: string; directory: string; canonical: string };
  };
  options: Record<string, unknown>;
  session: {
    create: (input: {
      id?: string;
      parentID?: string;
      title?: string;
      agent?: string;
      model?: { providerID: string; id: string; variant?: string };
      location?: { directory: string };
      metadata?: Record<string, unknown>;
      permissions?: PermissionRule[];
    }) => Promise<SessionInfo>;
    get: (input: SessionRef) => Promise<SessionInfo>;
    list: (input?: Record<string, unknown>) => Promise<{ data: SessionInfo[]; cursor?: string }>;
    update: (input: {
      sessionID: string;
      title?: string;
      metadata?: Record<string, unknown>;
      permissions?: PermissionRule[];
      archived?: boolean;
    }) => Promise<SessionInfo>;
    prompt: (input: {
      sessionID: string;
      id?: string;
      text: string;
      delivery?: "steer" | "queue";
      resume?: boolean;
      metadata?: Record<string, unknown>;
    }) => Promise<unknown>;
    synthetic: (input: {
      sessionID: string;
      id?: string;
      text: string;
      description?: string;
      metadata?: Record<string, unknown>;
      delivery?: "steer" | "queue";
      resume?: boolean;
    }) => Promise<unknown>;
    wait: (input: SessionRef) => Promise<unknown>;
    interrupt: (input: SessionRef & { resume?: boolean }) => Promise<unknown>;
    remove: (input: SessionRef) => Promise<unknown>;
    move: (input: { sessionID: string; directory: string; delivery?: "steer" | "queue" }) => Promise<unknown>;
    switchAgent: (input: { sessionID: string; agent: string }) => Promise<unknown>;
    switchModel: (input: {
      sessionID: string;
      /**
       * A Model.Ref: `id`, not `modelID`. The host rejects `modelID` with 400
       * `Missing key at ["model"]["id"]` (measured on OpenCode 2.4.3). The
       * flat pair is kept only for builds older than Model.Ref.
       */
      model?: { providerID: string; id?: string; modelID?: string; variant?: string };
      providerID?: string;
      modelID?: string;
    }) => Promise<unknown>;
    context: (input: SessionRef) => Promise<MessageLike[]>;
    compact: (input: SessionRef & { delivery?: "steer" | "queue" }) => Promise<unknown>;
    hook: (name: string, handler: (event: unknown) => unknown) => Promise<{ dispose?: () => void }>;
  };
  worktree: {
    create: (input: { projectID: string; name?: string; from?: string; branch?: string; directory?: string }) => Promise<{ directory: string }>;
    list: (input: { projectID: string }) => Promise<Array<{ directory: string; strategy?: string }>>;
    remove: (input: { projectID: string; directory: string; force?: boolean }) => Promise<unknown>;
    refresh: (input: { projectID: string }) => Promise<unknown>;
  };
  storage: {
    get: (key: string) => Promise<unknown>;
    set: (key: string, value: unknown) => Promise<void>;
    remove: (key: string) => Promise<void>;
    /**
     * One page of stored values. Measured on 2.4.3: the host takes `after` as
     * the cursor from the previous page and answers `next` for the following
     * one, so a namespace larger than one page can be walked.
     */
    scan: (input: { prefix?: string; after?: string; limit?: number }) => Promise<{
      entries: Array<{ key: string; value: unknown }>;
      next?: string;
    }>;
  };
  tool: {
    /**
     * The host's own `Hooks<{ transform: ... }>` type: the call answers a
     * promise for the registration, not the editor. A caller that drops it
     * neither hears a failed registration nor knows when it landed.
     */
    transform: (fn: (editor: ToolEditor) => void) => Promise<{ dispose?: () => void }>;
    list: () => Promise<ToolSpec[]>;
    // OpenCode's own `Hooks` type: the call answers a promise, so a failed
    // registration is a rejection the caller must handle.
    hook: (
      name: "execute.before" | "execute.after",
      handler: (event: ToolHookEvent) => unknown,
    ) => Promise<{ dispose?: () => void }>;
  };
  agent: {
    /** Same shape as `tool.transform`: a promise for the registration. */
    transform: (fn: (editor: AgentEditor) => void) => Promise<{ dispose?: () => void }>;
    list: () => Promise<{ location?: unknown; data: AgentInfo[] }>;
    get: (id: string) => Promise<AgentInfo | undefined>;
  };
  event: {
    subscribe: (input: { types?: string[]; signal?: AbortSignal }) => AsyncIterable<PluginEvent>;
  };
  model: {
    list: () => Promise<unknown>;
    default: () => Promise<unknown>;
  };
};

export type MessageLike = {
  /** Older OpenCode builds nest the message under info + parts. */
  info?: { role?: string; type?: string; time?: { created?: number } };
  parts?: Array<{ type?: string; text?: string }>;
  /** OpenCode 2.4 returns the record flat: type, content, text. */
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
  text?: string;
};

export type PluginEvent = {
  type: string;
  properties?: Record<string, unknown>;
  data?: Record<string, unknown>;
  location?: { directory?: string };
};

export type ToolHookEvent = {
  tool?: string;
  name?: string;
  sessionID?: string;
  callID?: string;
  input?: Record<string, unknown>;
  args?: Record<string, unknown>;
  status?: string;
  result?: unknown;
  error?: unknown;
  info?: { sessionID?: string };
};

export type RuntimeSnapshot = ColonySnapshot;

export type RuntimeResult = {
  state: ColonyState;
  snapshot: RuntimeSnapshot;
  [key: string]: unknown;
};
