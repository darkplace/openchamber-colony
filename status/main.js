(() => {
  // node_modules/@openchamber/sdk/dist/api-version.js
  var OPENCHAMBER_SDK_CHANNEL = "openchamber.sdk";
  var OPENCHAMBER_SDK_API_VERSION = 1;
  // node_modules/@openchamber/sdk/dist/scrollbar-style.js
  var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
  var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
  function installGuestScrollbarActivity(doc) {
    const root = doc.documentElement;
    if (root.hasAttribute("data-oc-scrollbar-activity"))
      return;
    root.setAttribute("data-oc-scrollbar-activity", "");
    const timers = new WeakMap;
    doc.addEventListener("scroll", (event) => {
      const target = event.target === doc ? root : event.target;
      if (!(target instanceof Element))
        return;
      if (!target.hasAttribute("data-oc-scrolling"))
        target.setAttribute("data-oc-scrolling", "");
      const pending = timers.get(target);
      if (pending !== undefined)
        clearTimeout(pending);
      timers.set(target, setTimeout(() => {
        timers.delete(target);
        target.removeAttribute("data-oc-scrolling");
      }, 1000));
    }, { capture: true, passive: true });
  }
  var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
  // node_modules/@openchamber/sdk/dist/workspace.js
  var GUEST_STORAGE_KEY_MAX = 128;
  var GUEST_STORAGE_VALUE_BYTES = 65536;
  // node_modules/@openchamber/sdk/dist/shells.js
  var GUEST_SHELL_ID_MAX = 128;
  var GUEST_SHELL_OUTPUT_TAIL_MAX = 65536;
  // node_modules/@openchamber/sdk/dist/microphone.js
  var GUEST_MICROPHONE_SAMPLE_RATE_MIN = 8000;
  var GUEST_MICROPHONE_SAMPLE_RATE_MAX = 192000;
  var GUEST_MICROPHONE_OPEN_TIMEOUT_MS = 120000;
  var createSampleQueue = (capacity) => {
    const chunks = [];
    let offset = 0;
    let queued = 0;
    return {
      push: (samples) => {
        chunks.push(samples);
        queued += samples.length;
        while (queued - offset > capacity && chunks.length > 1) {
          const dropped = chunks.shift();
          queued -= dropped?.length ?? 0;
          offset = 0;
        }
      },
      pull: (out) => {
        let written = 0;
        while (written < out.length && chunks.length > 0) {
          const head = chunks[0];
          const count = Math.min(out.length - written, head.length - offset);
          out.set(head.subarray(offset, offset + count), written);
          written += count;
          offset += count;
          if (offset >= head.length) {
            chunks.shift();
            queued -= head.length;
            offset = 0;
          }
        }
        out.fill(0, written);
      },
      clear: () => {
        chunks.length = 0;
        offset = 0;
        queued = 0;
      },
      get size() {
        return queued - offset;
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/status-controls.js
  var GUEST_STATUS_CONTROLS_MAX = 4;
  var GUEST_STATUS_CONTROL_ID = /^[a-z][a-z0-9-]{0,39}$/;
  var GUEST_STATUS_CONTROL_LABEL_MAX = 60;
  var GUEST_STATUS_CONTROL_OPTIONS_MAX = 16;
  var GUEST_STATUS_CONTROL_VALUE_MAX = 80;
  var isControlObject = (value) => Object(value) === value && !Array.isArray(value);
  var hasOnlyKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
  var isLabel = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_LABEL_MAX;
  var isValue = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_VALUE_MAX;
  var isGuestStatusControls = (controls) => {
    if (!Array.isArray(controls) || controls.length > GUEST_STATUS_CONTROLS_MAX)
      return false;
    const ids = new Set;
    for (const control of controls) {
      if (!isControlObject(control) || !GUEST_STATUS_CONTROL_ID.test(control.id) || !isLabel(control.label))
        return false;
      if (control.disabled !== undefined && control.disabled !== true && control.disabled !== false)
        return false;
      if (ids.has(control.id))
        return false;
      ids.add(control.id);
      if (control.kind === "button") {
        if (!hasOnlyKeys(control, ["kind", "id", "label", "disabled"]))
          return false;
        continue;
      }
      if (control.kind !== "select" || !hasOnlyKeys(control, ["kind", "id", "label", "value", "options", "disabled"]))
        return false;
      if (!isValue(control.value) || !Array.isArray(control.options) || control.options.length < 1 || control.options.length > GUEST_STATUS_CONTROL_OPTIONS_MAX)
        return false;
      const values = new Set;
      for (const option of control.options) {
        if (!isControlObject(option) || !hasOnlyKeys(option, ["value", "label"]) || !isValue(option.value) || !isLabel(option.label) || values.has(option.value))
          return false;
        values.add(option.value);
      }
      if (!values.has(control.value))
        return false;
    }
    return true;
  };
  // node_modules/@openchamber/sdk/dist/manifest.js
  var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
  var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
  var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
  // node_modules/@openchamber/sdk/dist/session-events.js
  var GUEST_SESSION_EVENT_TYPES = [
    "turn-finished",
    "turn-failed",
    "permission-asked",
    "question-asked",
    "turn-started",
    "session-created",
    "session-archived",
    "session-deleted"
  ];
  var SESSION_EVENTS_IDLE_MS = 10 * 60000;
  var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
  // node_modules/@openchamber/sdk/dist/service-host.js
  var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
  var MENTIONS_IDLE_MS = 10 * 60000;
  // node_modules/@openchamber/sdk/dist/file-editor.js
  var GUEST_FILE_EDITOR_CONTENT_MAX = 20000000;
  var GUEST_FILE_EDITOR_VERSION_MAX = 256;
  var patternExpressions = new Map;
  var fileEditorPayloadSize = (value) => ("bytes" in value) ? value.bytes.byteLength : value.content.length;
  var sameFileEditorDocument = (left, right) => {
    if (left.path !== right.path || left.readOnly !== right.readOnly)
      return false;
    if (left.encoding === "text" || right.encoding === "text") {
      return left.encoding === "text" && right.encoding === "text" && left.content === right.content;
    }
    if (left.bytes.byteLength !== right.bytes.byteLength)
      return false;
    for (let index = 0;index < left.bytes.byteLength; index += 1) {
      if (left.bytes[index] !== right.bytes[index])
        return false;
    }
    return true;
  };
  // node_modules/@openchamber/sdk/dist/popover.js
  var GUEST_POPOVER_ID = /^[A-Za-z0-9_-]{1,80}$/;
  var GUEST_POPOVER_COORDINATE_MAX = 1e5;
  var GUEST_POPOVER_WIDTH_MIN = 160;
  var GUEST_POPOVER_WIDTH_MAX = 640;
  var GUEST_POPOVER_HEIGHT_MIN = 48;
  var GUEST_POPOVER_HEIGHT_MAX = 480;
  var GUEST_POPOVER_DATA_MAX = 16000;
  var GUEST_POPOVER_DATA_DEPTH_MAX = 32;
  var GUEST_POPOVER_SIDES = ["left", "right", "top", "bottom"];
  var hasBoundedJsonTree = (value, depth = 0, budget = { remaining: GUEST_POPOVER_DATA_MAX }) => {
    if (--budget.remaining < 0 || depth >= GUEST_POPOVER_DATA_DEPTH_MAX)
      return false;
    if (value === null)
      return true;
    const children = Array.isArray(value) ? value : Object(value) === value ? Object.values(value) : [];
    for (const item of children) {
      if (!hasBoundedJsonTree(item, depth + 1, budget))
        return false;
    }
    return true;
  };
  var isFiniteJson = (value) => {
    if (value === null || value === true || value === false)
      return true;
    if (Array.isArray(value))
      return Object.keys(value).every((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length) && value.every(isFiniteJson);
    if (Object(value) === value) {
      const prototype = Object.getPrototypeOf(value);
      return (prototype === null || prototype === Object.prototype) && Object.values(value).every(isFiniteJson);
    }
    return String(value) === value || Number.isFinite(value);
  };
  var isGuestPopoverRequest = (request) => {
    try {
      if (String(request.id) !== request.id || !GUEST_POPOVER_ID.test(request.id) || !Number.isFinite(request.anchor.x) || Math.abs(request.anchor.x) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.y) || Math.abs(request.anchor.y) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.width) || !Number.isFinite(request.anchor.height) || request.anchor.width <= 0 || request.anchor.height <= 0 || request.anchor.width > GUEST_POPOVER_COORDINATE_MAX || request.anchor.height > GUEST_POPOVER_COORDINATE_MAX || !Number.isInteger(request.width) || request.width < GUEST_POPOVER_WIDTH_MIN || request.width > GUEST_POPOVER_WIDTH_MAX || !Number.isInteger(request.height) || request.height < GUEST_POPOVER_HEIGHT_MIN || request.height > GUEST_POPOVER_HEIGHT_MAX || request.side !== undefined && !GUEST_POPOVER_SIDES.includes(request.side) || request.focus !== undefined && request.focus !== true && request.focus !== false || !hasBoundedJsonTree(request.data) || !isFiniteJson(request.data))
        return false;
      return JSON.stringify(request.data).length <= GUEST_POPOVER_DATA_MAX;
    } catch {
      return false;
    }
  };

  // node_modules/@openchamber/sdk/dist/contract.js
  var GUEST_BLOCK_ANSWER_MAX = 2000;
  var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
  var isStartSessionResult = (value) => Boolean(value && "sessionId" in value);
  var isPromptResult = (value) => Boolean(value && "sent" in value && !("sessionId" in value));
  var GUEST_COMMIT_SHA = /^[0-9a-f]{7,64}$/i;
  var isGuestCommitSha = (value) => GUEST_COMMIT_SHA.test(value);
  var GUEST_TOAST_MAX = 500;
  var GUEST_CLIPBOARD_TEXT_MAX = 32000;
  var GUEST_COMPOSE_TEXT_MAX = 16000;
  var GUEST_ATTACH_ID_MAX = 128;
  var GUEST_ATTACH_TITLE_MAX = 200;
  var GUEST_ATTACH_URL_MAX = 2000;
  var GUEST_ATTACH_TEXT_MAX = 16000;
  var GUEST_ATTACH_AUTHOR_MAX = 80;
  var GUEST_ATTACH_BRANCH_MAX = 200;
  var GUEST_ATTACH_DATA_MAX = 16000;
  var GUEST_REQUEST_PATH_MAX = 2000;
  var GUEST_REQUEST_TIMEOUT_MS = 20000;
  var GUEST_FILE_PATH_MAX = 1024;
  var GUEST_FILE_CONTENT_MAX = 2000000;
  var GUEST_GENERATE_PROMPT_MAX = 64000;
  var GUEST_GENERATE_SYSTEM_MAX = 8000;
  var GUEST_GENERATE_OUTPUT_TOKENS_MAX = 4000;
  var GUEST_GENERATE_TIMEOUT_MS = 960000;
  var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
  var GUEST_BADGE_MAX = 999;
  var GUEST_FRAME_HEIGHT_MAX = 1e4;
  var GUEST_RESOLVE_ERROR_MAX = 500;
  var HOST_REQUEST_ERROR_CODES = [
    "HOST_UNAVAILABLE",
    "HOST_TIMEOUT",
    "HOST_REJECTED",
    "DISCONNECTED",
    "DISABLED",
    "BAD_PATH",
    "NO_INTEGRATION",
    "NO_SERVICE",
    "SERVICE_FAILED",
    "REQUEST_FAILED",
    "RESPONSE_TOO_LARGE",
    "NO_SESSION",
    "SESSION_BUSY",
    "NOT_GRANTED",
    "NO_DIRECTORY",
    "NOT_FOUND",
    "FILE_TOO_LARGE",
    "DENIED",
    "NO_MODEL",
    "MODEL_FAILED",
    "UNSUPPORTED"
  ];
  var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
  var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
  var isHostRequestErrorCode = (value) => hostRequestErrorCodeSet.has(value);
  var resolveHostRequestErrorCode = (value) => value && isHostRequestErrorCode(value) ? value : "HOST_REJECTED";
  var isJsonValue = (value) => {
    if (value === undefined)
      return false;
    if (value === null || value === true || value === false)
      return true;
    if (String(value) === value)
      return true;
    if (Number(value) === value)
      return Number.isFinite(value);
    if (Array.isArray(value))
      return value.every(isJsonValue);
    if (Object(value) === value)
      return Object.values(value).every(isJsonValue);
    return false;
  };
  var isAttachData = (value) => isJsonValue(value) && JSON.stringify(value).length <= GUEST_ATTACH_DATA_MAX;
  var clampBranch = (value) => value?.trim().slice(0, GUEST_ATTACH_BRANCH_MAX) ?? "";
  var clampAttachRequest = (request) => {
    const id = request.id.trim().slice(0, GUEST_ATTACH_ID_MAX);
    const title = request.title.trim().slice(0, GUEST_ATTACH_TITLE_MAX);
    const url = request.url.trim().slice(0, GUEST_ATTACH_URL_MAX);
    const text = request.text?.trim().slice(0, GUEST_ATTACH_TEXT_MAX);
    const author = request.author?.trim().slice(0, GUEST_ATTACH_AUTHOR_MAX);
    const kind = request.kind === "pull" ? "pull" : "issue";
    const next = {
      providerId: request.providerId.trim(),
      id,
      title: title || id,
      url,
      kind
    };
    if (text) {
      next.text = text;
    }
    if (author) {
      next.author = author;
    }
    if (kind === "pull") {
      const head = clampBranch(request.branches?.head);
      const base = clampBranch(request.branches?.base);
      if (head && base) {
        next.branches = { head, base };
      }
    }
    if (isAttachData(request.data)) {
      next.data = request.data;
    }
    return next;
  };
  var clampStartSessionRequest = (request) => {
    const next = clampAttachRequest(request);
    if (request.projectId)
      next.projectId = request.projectId;
    if (request.navigation)
      next.navigation = request.navigation;
    if (request.worktree) {
      next.worktree = request.worktree;
    }
    return next;
  };
  var clampPromptRequest = (request) => {
    const next = {
      text: request.text.trim().slice(0, GUEST_COMPOSE_TEXT_MAX)
    };
    if (request.send) {
      next.send = true;
    }
    return next;
  };
  var clampBadgeCount = (count) => {
    if (count === null || !Number.isFinite(count))
      return null;
    return Math.min(GUEST_BADGE_MAX, Math.max(0, Math.round(count)));
  };
  var clampFrameHeight = (height) => {
    if (!Number.isFinite(height))
      return 0;
    return Math.min(GUEST_FRAME_HEIGHT_MAX, Math.max(0, Math.ceil(height)));
  };
  var isGuestFilePath = (value) => value.length > 0 && value.length <= GUEST_FILE_PATH_MAX && !value.includes("\x00") && !value.includes("\\");
  var isGuestRequestPath = (value) => {
    if (!value.startsWith("/") || value.includes("\x00") || value.includes("\\") || value.includes("://")) {
      return false;
    }
    if (value.length > GUEST_REQUEST_PATH_MAX) {
      return false;
    }
    const segments = value.split("/");
    return !segments.some((segment) => segment === "." || segment === "..");
  };
  var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
  var isServiceStatusResult = (value) => Boolean(value && "status" in value && serviceStatusSet.has(String(value.status)) && !("body" in value));
  var isGuestRequestResult = (value) => Boolean(value && "status" in value && "body" in value && Number.isInteger(value.status));
  var isFileReadResult = (value) => Boolean(value && "content" in value && String(value.content) === value.content);
  var isFileWriteResult = (value) => Boolean(value && "written" in value && value.written === true);
  var isFileListResult = (value) => Boolean(value && "entries" in value && Array.isArray(value.entries));
  var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
  var isFileStatResult = (value) => Boolean(value && "kind" in value && "size" in value && fileStatKindSet.has(String(value.kind)) && Number.isFinite(value.size));
  var isGenerateResult = (value) => Boolean(value && "text" in value && String(value.text) === value.text && !("status" in value));
  var HOST_PUSH_TYPES = new Set([
    "workspace",
    "shells",
    "ready",
    "directory",
    "session",
    "connection",
    "settings",
    "session-lifecycle",
    "item",
    "resolve",
    "action",
    "service-event",
    "status-control-event",
    "popover-closed",
    "file-open",
    "file-snapshot",
    "file-saved",
    "generate-late",
    "microphone-audio",
    "microphone-ended"
  ]);
  var asWireRecord = (data) => Object(data) === data ? data : null;
  var isNonEmptyString = (value) => String(value) === value && value.length > 0;
  var readResultMessage = (wire) => {
    if (!isNonEmptyString(wire.id))
      return null;
    if (wire.ok === true) {
      const message = {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: true
      };
      if (Object(wire.payload) === wire.payload) {
        message.payload = wire.payload;
      }
      return message;
    }
    if (wire.ok === false && isNonEmptyString(wire.error)) {
      return {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: false,
        error: wire.error,
        code: resolveHostRequestErrorCode(isNonEmptyString(wire.code) ? wire.code : undefined)
      };
    }
    return null;
  };
  var readHostMessage = (data) => {
    const wire = asWireRecord(data);
    if (!wire || wire.channel !== OPENCHAMBER_SDK_CHANNEL || wire.v !== OPENCHAMBER_SDK_API_VERSION)
      return null;
    if (wire.type === "result")
      return readResultMessage(wire);
    if (!HOST_PUSH_TYPES.has(String(wire.type)) || Object(wire.payload) !== wire.payload)
      return null;
    return wire;
  };

  // node_modules/@openchamber/sdk/dist/host.js
  var isKeyEvent = (event) => ("key" in event) && ("metaKey" in event) && ("ctrlKey" in event);
  var isSaveShortcut = (event) => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s";

  class HostRequestError extends Error {
    code;
    constructor(code, message) {
      super(message);
      this.name = "HostRequestError";
      this.code = code;
    }
  }
  var rejectBadPath = () => Promise.reject(new HostRequestError("BAD_PATH", 'Request path must start with "/" and stay on the declared origin.'));
  var rejectBadFilePath = () => Promise.reject(new HostRequestError("BAD_PATH", `File path must be 1 to ${GUEST_FILE_PATH_MAX} characters without NUL or backslash.`));
  var deviceStorageScope = (options) => {
    if (options === undefined)
      return;
    if (Object(options) !== options || Array.isArray(options) || options.scope !== undefined && options.scope !== "instance" && options.scope !== "device") {
      throw new HostRequestError("HOST_REJECTED", 'Storage scope must be "instance" or "device".');
    }
    return options.scope === "device" ? "device" : undefined;
  };
  var nextId = (n) => {
    n.value += 1;
    return `oc-${n.value}`;
  };
  var connectHost = (options = {}) => {
    const target = options.target ?? ("window" in globalThis ? window : null);
    if (!target) {
      throw new HostRequestError("HOST_UNAVAILABLE", "No window. connectHost runs in a browser frame.");
    }
    const acceptSource = options.acceptSource ?? ((source) => source === target.parent);
    const requestTimeoutMs = options.requestTimeoutMs ?? GUEST_REQUEST_TIMEOUT_MS;
    const readyListeners = new Set;
    const directoryListeners = new Set;
    const sessionListeners = new Set;
    const lifecycleListeners = new Set;
    const connectionListeners = new Set;
    const settingsListeners = new Set;
    const itemListeners = new Set;
    const blockListeners = new Set;
    const serviceEventListeners = new Set;
    const statusControlListeners = new Set;
    const popoverClosedListeners = new Set;
    const lateGenerateListeners = new Set;
    const unclaimedLateGenerate = [];
    let resolveHandler = null;
    let actionHandler = null;
    const fileOpenListeners = new Set;
    const fileSavedListeners = new Set;
    let fileSnapshotHandler = null;
    let lastFile = null;
    let saveShortcutInstalled = false;
    const pending = new Map;
    const workspaceListeners = new Map;
    const shellsListeners = new Map;
    let disposed = false;
    const ids = { value: 0 };
    let lastReady = null;
    let lastLifecycle = null;
    let popoverPointerActive = false;
    let popoverFocusActive = false;
    let popoverActivityReported = null;
    let microphone = null;
    const lifecycleFromSession = (session) => {
      if (!session)
        return null;
      return {
        sessionId: session.id,
        phase: session.busy ? "started" : "completed"
      };
    };
    const post = (message) => {
      target.parent.postMessage(message, "*");
    };
    const listenForLateGenerate = () => {
      if (disposed || target.parent === target || lateGenerateListeners.size === 0 || lastReady?.features?.lateGenerateResults !== true)
        return;
      post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "generate-late-listen" });
    };
    const emit = (listeners, value) => {
      for (const listener of listeners) {
        try {
          listener(value);
        } catch (error) {
          console.error(error);
        }
      }
    };
    const onMessage = (event) => {
      if (!(event instanceof MessageEvent))
        return;
      if (!acceptSource(event.source))
        return;
      const message = readHostMessage(event.data);
      if (!message)
        return;
      if (message.type === "workspace") {
        const listener = workspaceListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "shells") {
        const listener = shellsListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "microphone-audio") {
        microphone?.queue.push(message.payload.samples);
        return;
      }
      if (message.type === "microphone-ended") {
        const open = microphone;
        if (!open)
          return;
        microphone = null;
        open.release();
        emit(open.endedListeners, message.payload.reason);
        return;
      }
      if (message.type === "ready") {
        lastReady = message.payload;
        lastLifecycle = lifecycleFromSession(message.payload.session);
        emit(readyListeners, message.payload);
        emit(directoryListeners, message.payload.directory);
        emit(sessionListeners, message.payload.session);
        if (lastLifecycle) {
          emit(lifecycleListeners, lastLifecycle);
        }
        emit(connectionListeners, message.payload.connection);
        emit(settingsListeners, message.payload.settings);
        emit(itemListeners, message.payload.item);
        if (message.payload.block)
          emit(blockListeners, message.payload.block);
        listenForLateGenerate();
        return;
      }
      if (message.type === "service-event") {
        emit(serviceEventListeners, message.payload);
        return;
      }
      if (message.type === "generate-late") {
        if (lateGenerateListeners.size === 0)
          unclaimedLateGenerate.push(message.payload);
        else
          emit(lateGenerateListeners, message.payload);
        return;
      }
      if (message.type === "directory") {
        if (lastReady) {
          lastReady = { ...lastReady, directory: message.payload.directory };
        }
        emit(directoryListeners, message.payload.directory);
        return;
      }
      if (message.type === "session") {
        if (lastReady) {
          lastReady = { ...lastReady, session: message.payload.session };
        }
        if (!message.payload.session) {
          lastLifecycle = null;
        } else if (lastLifecycle?.sessionId !== message.payload.session.id) {
          lastLifecycle = lifecycleFromSession(message.payload.session);
        }
        emit(sessionListeners, message.payload.session);
        return;
      }
      if (message.type === "session-lifecycle") {
        lastLifecycle = message.payload;
        emit(lifecycleListeners, message.payload);
        return;
      }
      if (message.type === "connection") {
        if (lastReady) {
          lastReady = { ...lastReady, connection: message.payload.connection };
        }
        emit(connectionListeners, message.payload.connection);
        return;
      }
      if (message.type === "settings") {
        if (lastReady) {
          lastReady = { ...lastReady, settings: message.payload.settings };
        }
        emit(settingsListeners, message.payload.settings);
        return;
      }
      if (message.type === "item") {
        if (lastReady) {
          lastReady = { ...lastReady, item: message.payload.item };
        }
        emit(itemListeners, message.payload.item);
        return;
      }
      if (message.type === "status-control-event") {
        emit(statusControlListeners, message.payload);
        return;
      }
      if (message.type === "popover-closed") {
        emit(popoverClosedListeners, message.payload);
        return;
      }
      if (message.type === "action") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "action-result",
              id: message.id,
              payload
            });
        };
        const handler = actionHandler;
        if (!handler) {
          answer({ ok: false, error: "This extension does not handle background actions." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then(() => answer({ ok: true }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ ok: false, error: (text || "Action failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      if (message.type === "file-open") {
        const next = message.payload;
        if (lastFile && sameFileEditorDocument(lastFile, next))
          return;
        lastFile = next;
        emit(fileOpenListeners, message.payload);
        return;
      }
      if (message.type === "file-saved") {
        emit(fileSavedListeners, message.payload.version);
        return;
      }
      if (message.type === "file-snapshot") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "file-snapshot-result",
              id: message.id,
              payload
            });
        };
        const fail = (text) => answer({ error: (text.trim() || "Could not read the edited file.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        const handler = fileSnapshotHandler;
        if (!handler) {
          fail("This extension does not edit files.");
          return;
        }
        Promise.resolve().then(() => handler(message.payload.purpose)).then((snapshot) => {
          if (fileEditorPayloadSize(snapshot) > GUEST_FILE_EDITOR_CONTENT_MAX) {
            fail(`The file is over ${GUEST_FILE_EDITOR_CONTENT_MAX} ${"bytes" in snapshot ? "bytes" : "characters"}.`);
            return;
          }
          if (snapshot.version.length > GUEST_FILE_EDITOR_VERSION_MAX) {
            fail(`The snapshot version is over ${GUEST_FILE_EDITOR_VERSION_MAX} characters.`);
            return;
          }
          answer({ snapshot: "bytes" in snapshot ? { bytes: snapshot.bytes, version: snapshot.version } : { content: snapshot.content, version: snapshot.version } });
        }, (error) => fail(error instanceof Error ? error.message : String(error)));
        return;
      }
      if (message.type === "resolve") {
        const answer = (payload) => {
          post({
            channel: OPENCHAMBER_SDK_CHANNEL,
            v: OPENCHAMBER_SDK_API_VERSION,
            type: "resolve-result",
            id: message.id,
            payload
          });
        };
        const handler = resolveHandler;
        if (!handler) {
          answer({ error: "This extension does not resolve commands." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then((item) => answer({ item: item ? clampAttachRequest(item) : null }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ error: (text || "Command failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      const waiter = pending.get(message.id);
      if (!waiter)
        return;
      clearTimeout(waiter.timer);
      pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.payload);
        return;
      }
      waiter.reject(new HostRequestError(message.code, message.error));
    };
    target.addEventListener("message", onMessage);
    post({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: "hello"
    });
    const send = (message, timeoutMs = requestTimeoutMs) => {
      if (disposed || target.parent === target) {
        return Promise.reject(new HostRequestError("HOST_UNAVAILABLE", "No host frame. This page is not in an iframe."));
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(message.id);
          reject(new HostRequestError("HOST_TIMEOUT", "Host did not answer in time."));
        }, timeoutMs);
        pending.set(message.id, { resolve, reject, timer });
        post(message);
      });
    };
    const request = (message) => send(message).then(() => {
      return;
    });
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    const notify = (message) => {
      if (!disposed && target.parent !== target)
        post(message);
    };
    const requestFileSave = () => notify({ ...envelope, type: "file-save" });
    const postMicrophoneClose = () => {
      if (!disposed && target.parent !== target)
        post({ ...envelope, type: "microphone-close", id: nextId(ids) });
    };
    const openMicrophone = async () => {
      if (microphone)
        throw new HostRequestError("HOST_REJECTED", "The microphone is already open in this frame.");
      if (lastReady?.features?.microphone !== true) {
        throw new HostRequestError("UNSUPPORTED", "This OpenChamber cannot share the microphone with extensions.");
      }
      const AudioContextCtor = globalThis.AudioContext;
      if (typeof AudioContextCtor !== "function")
        throw new HostRequestError("UNSUPPORTED", "This frame has no Web Audio.");
      const context = new AudioContextCtor;
      if (context.sampleRate < GUEST_MICROPHONE_SAMPLE_RATE_MIN || context.sampleRate > GUEST_MICROPHONE_SAMPLE_RATE_MAX) {
        context.close().catch(() => {
          return;
        });
        throw new HostRequestError("UNSUPPORTED", `Audio at ${context.sampleRate} Hz is not supported.`);
      }
      const resumed = context.state === "suspended" ? context.resume().catch(() => {
        return;
      }) : undefined;
      const queue = createSampleQueue(Math.round(context.sampleRate / 4));
      const processor = context.createScriptProcessor(1024, 1, 1);
      processor.onaudioprocess = (event) => queue.pull(event.outputBuffer.getChannelData(0));
      const destination = context.createMediaStreamDestination();
      processor.connect(destination);
      const endedListeners = new Set;
      const open = {
        queue,
        endedListeners,
        release: () => {
          processor.onaudioprocess = null;
          processor.disconnect();
          queue.clear();
          for (const track of destination.stream.getTracks())
            track.stop();
          context.close().catch(() => {
            return;
          });
        }
      };
      microphone = open;
      try {
        const result = await send({ ...envelope, type: "microphone-open", id: nextId(ids), payload: { sampleRate: context.sampleRate } }, GUEST_MICROPHONE_OPEN_TIMEOUT_MS);
        if (!result || !("opened" in result) || result.opened !== true) {
          throw new HostRequestError("HOST_REJECTED", "Host did not open the microphone.");
        }
        await resumed;
        if (microphone !== open)
          throw new HostRequestError("DISCONNECTED", "The microphone closed while it was opening.");
      } catch (error) {
        if (microphone === open)
          microphone = null;
        open.release();
        postMicrophoneClose();
        throw error;
      }
      return {
        stream: destination.stream,
        close: () => {
          if (microphone !== open)
            return;
          microphone = null;
          open.release();
          postMicrophoneClose();
        },
        onEnded: (listener) => {
          endedListeners.add(listener);
          return () => {
            endedListeners.delete(listener);
          };
        }
      };
    };
    const onSaveShortcut = (event) => {
      if (!isKeyEvent(event) || !isSaveShortcut(event))
        return;
      event.preventDefault();
      requestFileSave();
    };
    const onPopoverEscape = (event) => {
      if (!isKeyEvent(event) || event.key !== "Escape" || lastReady?.surface !== "popover" || !lastReady.popover)
        return;
      event.preventDefault();
      closePopover(lastReady.popover.id, "escape").catch(() => {
        return;
      });
    };
    const reportPopoverActivity = () => {
      const popover = lastReady?.surface === "popover" ? lastReady.popover : undefined;
      if (!popover)
        return;
      const active = popoverPointerActive || popoverFocusActive;
      if (popoverActivityReported === active)
        return;
      popoverActivityReported = active;
      setPopoverAnchorActive(popover.id, active).catch(() => {
        return;
      });
    };
    const onPopoverPointerOver = () => {
      if (lastReady?.surface !== "popover" || popoverPointerActive)
        return;
      popoverPointerActive = true;
      reportPopoverActivity();
    };
    const onPopoverPointerOut = (event) => {
      if (lastReady?.surface !== "popover" || event.relatedTarget !== null || !popoverPointerActive)
        return;
      popoverPointerActive = false;
      reportPopoverActivity();
    };
    const onPopoverFocus = () => {
      if (lastReady?.surface !== "popover" || popoverFocusActive)
        return;
      popoverFocusActive = true;
      reportPopoverActivity();
    };
    const onPopoverBlur = () => {
      if (lastReady?.surface !== "popover" || !popoverFocusActive)
        return;
      popoverFocusActive = false;
      reportPopoverActivity();
    };
    const requireIdentity = (value, maximum = 1024) => {
      if (!value.trim() || value.length > maximum)
        throw new HostRequestError("HOST_REJECTED", `Identity must contain 1 to ${maximum} characters.`);
    };
    const readWorkspace = async (query) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const result = await send({ ...envelope, type: "workspace-read", id: nextId(ids), payload: query });
      if (!result || !("kind" in result) || !("state" in result) || result.kind !== query.kind) {
        throw new HostRequestError("HOST_REJECTED", "Host did not return workspace data.");
      }
      return result;
    };
    const subscribeWorkspace = async (query, listener) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const subscriptionId = nextId(ids);
      workspaceListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "workspace-subscribe", id: nextId(ids), payload: { subscriptionId, query } });
      } catch (error) {
        workspaceListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!workspaceListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const subscribeShells = async (scope, listener) => {
      if (scope.kind === "session")
        requireIdentity(scope.sessionId);
      if (scope.kind === "project")
        requireIdentity(scope.projectId);
      const subscriptionId = nextId(ids);
      shellsListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "shells-subscribe", id: nextId(ids), payload: { subscriptionId, scope } });
      } catch (error) {
        shellsListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!shellsListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const storage = async (payload) => {
      if ("key" in payload && (payload.key.length === 0 || payload.key.length > GUEST_STORAGE_KEY_MAX)) {
        throw new HostRequestError("HOST_REJECTED", "Storage key must contain 1 to 128 characters.");
      }
      if (payload.op === "set" && !isJsonValue(payload.value)) {
        throw new HostRequestError("HOST_REJECTED", "Storage values must be JSON.");
      }
      if (payload.op === "set" && new TextEncoder().encode(JSON.stringify(payload.value)).length > GUEST_STORAGE_VALUE_BYTES) {
        throw new HostRequestError("HOST_REJECTED", "Storage value exceeds 64 KiB.");
      }
      if (payload.scope === "device" && lastReady?.features?.deviceStorage !== true) {
        throw new HostRequestError("UNSUPPORTED", "This host does not support device storage.");
      }
      const result = await send({ ...envelope, type: "storage", id: nextId(ids), payload });
      if (!result || !("storage" in result) || result.op !== payload.op)
        throw new HostRequestError("HOST_REJECTED", "Host did not return storage data.");
      return result;
    };
    const closePopover = (id, reason) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-close", id: nextId(ids), payload: reason ? { id, reason } : { id } });
    const setPopoverAnchorActive = (id, active) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-anchor", id: nextId(ids), payload: { id, active } });
    target.addEventListener("keydown", onPopoverEscape, true);
    target.addEventListener("pointerover", onPopoverPointerOver);
    target.addEventListener("pointermove", onPopoverPointerOver);
    target.addEventListener("pointerout", onPopoverPointerOut);
    target.addEventListener("focus", onPopoverFocus);
    target.addEventListener("blur", onPopoverBlur);
    return {
      onAction: (handler) => {
        actionHandler = handler;
        return () => {
          if (actionHandler === handler)
            actionHandler = null;
        };
      },
      listProjects: async () => {
        const result = await readWorkspace({ kind: "projects" });
        if (result.kind !== "projects")
          throw new HostRequestError("HOST_REJECTED", "Expected projects.");
        return result;
      },
      listWorktrees: async (projectId) => {
        const result = await readWorkspace({ kind: "worktrees", projectId });
        if (result.kind !== "worktrees")
          throw new HostRequestError("HOST_REJECTED", "Expected worktrees.");
        return result;
      },
      listSessions: async (projectId) => {
        const result = await readWorkspace({ kind: "sessions", projectId });
        if (result.kind !== "sessions")
          throw new HostRequestError("HOST_REJECTED", "Expected sessions.");
        return result;
      },
      onProjects: (listener) => subscribeWorkspace({ kind: "projects" }, (snapshot) => {
        if (snapshot.kind === "projects")
          listener(snapshot);
      }),
      onWorktrees: (projectId, listener) => subscribeWorkspace({ kind: "worktrees", projectId }, (snapshot) => {
        if (snapshot.kind === "worktrees")
          listener(snapshot);
      }),
      onSessions: (projectId, listener) => subscribeWorkspace({ kind: "sessions", projectId }, (snapshot) => {
        if (snapshot.kind === "sessions")
          listener(snapshot);
      }),
      onRunningShells: (scope, listener) => subscribeShells(scope, listener),
      readShellOutput: async (shellId, options) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const cursor = options?.cursor;
        if (cursor !== undefined && (!Number.isInteger(cursor) || cursor < 0)) {
          throw new HostRequestError("HOST_REJECTED", "Shell output cursor must be a non-negative integer.");
        }
        const tailBytes = options?.tailBytes;
        if (tailBytes !== undefined && (!Number.isInteger(tailBytes) || tailBytes < 1 || tailBytes > GUEST_SHELL_OUTPUT_TAIL_MAX)) {
          throw new HostRequestError("HOST_REJECTED", `Shell output tailBytes must be an integer between 1 and ${GUEST_SHELL_OUTPUT_TAIL_MAX}.`);
        }
        const result = await send({ ...envelope, type: "shell-output", id: nextId(ids), payload: { shellId, cursor, tailBytes } });
        const output = result;
        if (!output || typeof output.output !== "string" || !Number.isFinite(output.cursor)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return shell output.");
        }
        return output;
      },
      stopShell: async (shellId) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const result = await send({ ...envelope, type: "shell-stop", id: nextId(ids), payload: { shellId } });
        if (result?.stopped !== true)
          throw new HostRequestError("HOST_REJECTED", "Host did not stop the shell.");
        return { stopped: true };
      },
      openSession: async (sessionId) => {
        requireIdentity(sessionId);
        await request({ ...envelope, type: "open-session", id: nextId(ids), payload: { sessionId } });
      },
      storage: {
        get: async (key, options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "get", key };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          return result.op === "get" && result.found ? result.value : undefined;
        },
        set: async (key, value, options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "set", key, value };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        delete: async (key, options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "delete", key };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        keys: async (options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "keys" };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          if (result.op !== "keys")
            throw new HostRequestError("HOST_REJECTED", "Expected storage keys.");
          return result.keys;
        }
      },
      onReady: (listener) => {
        readyListeners.add(listener);
        if (lastReady)
          listener(lastReady);
        return () => {
          readyListeners.delete(listener);
        };
      },
      onDirectory: (listener) => {
        directoryListeners.add(listener);
        if (lastReady)
          listener(lastReady.directory);
        return () => {
          directoryListeners.delete(listener);
        };
      },
      onSession: (listener) => {
        sessionListeners.add(listener);
        if (lastReady)
          listener(lastReady.session);
        return () => {
          sessionListeners.delete(listener);
        };
      },
      onSessionLifecycle: (listener) => {
        lifecycleListeners.add(listener);
        if (lastLifecycle)
          listener(lastLifecycle);
        return () => {
          lifecycleListeners.delete(listener);
        };
      },
      onConnection: (listener) => {
        connectionListeners.add(listener);
        if (lastReady)
          listener(lastReady.connection);
        return () => {
          connectionListeners.delete(listener);
        };
      },
      onSettings: (listener) => {
        settingsListeners.add(listener);
        if (lastReady)
          listener(lastReady.settings);
        return () => {
          settingsListeners.delete(listener);
        };
      },
      onItem: (listener) => {
        itemListeners.add(listener);
        if (lastReady)
          listener(lastReady.item);
        return () => {
          itemListeners.delete(listener);
        };
      },
      onBlock: (listener) => {
        blockListeners.add(listener);
        if (lastReady?.block)
          listener(lastReady.block);
        return () => {
          blockListeners.delete(listener);
        };
      },
      onServiceEvent: (listener) => {
        serviceEventListeners.add(listener);
        return () => {
          serviceEventListeners.delete(listener);
        };
      },
      onStatusControl: (listener) => {
        statusControlListeners.add(listener);
        return () => {
          statusControlListeners.delete(listener);
        };
      },
      onPopoverClosed: (listener) => {
        popoverClosedListeners.add(listener);
        return () => {
          popoverClosedListeners.delete(listener);
        };
      },
      setStatusControls: (controls) => {
        if (lastReady?.features?.statusControls !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support status controls."));
        }
        if (!isGuestStatusControls(controls)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Status controls must have unique bounded ids and valid selected options."));
        }
        return request({ ...envelope, type: "status-controls", id: nextId(ids), payload: { controls } });
      },
      openPopover: (payload) => {
        if (lastReady?.features?.popovers !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers."));
        }
        if (!isGuestPopoverRequest(payload)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Popover requests need bounded geometry and JSON data."));
        }
        return request({ ...envelope, type: "popover-open", id: nextId(ids), payload });
      },
      closePopover,
      setPopoverAnchorActive,
      onResolve: (handler) => {
        resolveHandler = handler;
        return () => {
          if (resolveHandler === handler)
            resolveHandler = null;
        };
      },
      toast: (payload) => {
        const message = payload.message.trim();
        if (!message || message.length > GUEST_TOAST_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast message must contain 1 to ${GUEST_TOAST_MAX} characters.`));
        }
        if (payload.copy && payload.copy !== true && (!payload.copy.text.length || payload.copy.text.length > GUEST_CLIPBOARD_TEXT_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast copy text must contain 1 to ${GUEST_CLIPBOARD_TEXT_MAX} characters.`));
        }
        return request({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "toast",
          id: nextId(ids),
          payload: { ...payload, message }
        });
      },
      openUrl: (url) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-url",
        id: nextId(ids),
        payload: { url }
      }),
      openCommit: (sha) => isGuestCommitSha(sha) ? request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-commit",
        id: nextId(ids),
        payload: { sha }
      }) : Promise.reject(new HostRequestError("HOST_REJECTED", "Commit id must be 7 to 64 hex characters.")),
      answerBlock: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "block-answer",
        id: nextId(ids),
        payload: { text: text.trim().slice(0, GUEST_BLOCK_ANSWER_MAX) }
      }),
      openSurface: (surfaceId) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-surface",
        id: nextId(ids),
        payload: { surfaceId }
      }),
      writeClipboard: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "clipboard-write",
        id: nextId(ids),
        payload: { text }
      }),
      compose: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "compose",
        id: nextId(ids),
        payload
      }),
      attach: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "attach",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      startSession: async (payload) => {
        if (payload.projectId !== undefined)
          requireIdentity(payload.projectId);
        const worktree = payload.worktree;
        if (worktree && worktree !== true) {
          if (worktree.kind === "existing")
            requireIdentity(worktree.directory);
          else {
            if (worktree.name !== undefined)
              requireIdentity(worktree.name, 200);
            if (worktree.baseBranch !== undefined)
              requireIdentity(worktree.baseBranch, 200);
          }
        }
        const result = await send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "start-session",
          id: nextId(ids),
          payload: clampStartSessionRequest(payload)
        }, options.requestTimeoutMs ?? 180000);
        if (!isStartSessionResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a session.");
        }
        return result;
      },
      prompt: (payload) => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "prompt",
        id: nextId(ids),
        payload: clampPromptRequest(payload)
      }).then((result) => {
        if (!isPromptResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a prompt result.");
        }
        return result;
      }),
      sessionLink: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "session-link",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      close: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "close",
        id: nextId(ids)
      }),
      oauthStart: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-start",
        id: nextId(ids)
      }),
      oauthDisconnect: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-disconnect",
        id: nextId(ids)
      }),
      request: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host request result was empty.");
        }
        return result;
      }),
      serviceRequest: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host service request result was empty.");
        }
        return result;
      }),
      serviceStatus: () => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-status",
        id: nextId(ids)
      }).then((result) => {
        if (!isServiceStatusResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return service status.");
        }
        return result;
      }),
      readFile: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-read",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileReadResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file content.");
        }
        return result;
      }),
      writeFile: (path, content) => {
        if (!isGuestFilePath(path)) {
          return rejectBadFilePath();
        }
        if (content.length > GUEST_FILE_CONTENT_MAX) {
          return Promise.reject(new HostRequestError("FILE_TOO_LARGE", `Content is over ${GUEST_FILE_CONTENT_MAX} characters.`));
        }
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "file-write",
          id: nextId(ids),
          payload: { path, content }
        }).then((result) => {
          if (!isFileWriteResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not confirm the write.");
          }
          return result;
        });
      },
      listDir: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-list",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileListResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return directory entries.");
        }
        return result;
      }),
      stat: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-stat",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileStatResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file status.");
        }
        return result;
      }),
      generate: (input) => {
        const prompt = input.prompt.trim();
        const system = input.system?.trim();
        if (prompt.length === 0 || prompt.length > GUEST_GENERATE_PROMPT_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Prompt must be 1 to ${GUEST_GENERATE_PROMPT_MAX} characters.`));
        }
        if (system !== undefined && (system.length === 0 || system.length > GUEST_GENERATE_SYSTEM_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `System prompt must be 1 to ${GUEST_GENERATE_SYSTEM_MAX} characters.`));
        }
        const maxOutputTokens = input.maxOutputTokens === undefined ? undefined : Math.min(GUEST_GENERATE_OUTPUT_TOKENS_MAX, Math.max(1, Math.floor(input.maxOutputTokens)));
        if (maxOutputTokens !== undefined && !Number.isFinite(maxOutputTokens)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "maxOutputTokens must be a number."));
        }
        const payload = { prompt };
        if (system !== undefined)
          payload.system = system;
        if (maxOutputTokens !== undefined)
          payload.maxOutputTokens = maxOutputTokens;
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "generate",
          id: nextId(ids),
          payload
        }, options.requestTimeoutMs ?? GUEST_GENERATE_TIMEOUT_MS).then((result) => {
          if (!isGenerateResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not return generated text.");
          }
          return result;
        });
      },
      onLateGenerateResult: (listener) => {
        lateGenerateListeners.add(listener);
        for (const result of unclaimedLateGenerate.splice(0))
          emit([listener], result);
        listenForLateGenerate();
        return () => {
          lateGenerateListeners.delete(listener);
        };
      },
      openMicrophone,
      setBadge: (count) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "badge",
        id: nextId(ids),
        payload: { count: clampBadgeCount(count) }
      }),
      setHeight: (height) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "resize",
        id: nextId(ids),
        payload: { height: clampFrameHeight(height) }
      }),
      onFileOpen: (listener) => {
        fileOpenListeners.add(listener);
        if (!saveShortcutInstalled) {
          saveShortcutInstalled = true;
          target.addEventListener("keydown", onSaveShortcut, true);
        }
        if (lastFile)
          listener(lastFile);
        return () => {
          fileOpenListeners.delete(listener);
        };
      },
      onFileSnapshot: (handler) => {
        fileSnapshotHandler = handler;
        return () => {
          if (fileSnapshotHandler === handler)
            fileSnapshotHandler = null;
        };
      },
      onFileSaved: (listener) => {
        fileSavedListeners.add(listener);
        return () => {
          fileSavedListeners.delete(listener);
        };
      },
      reportFileChange: (change) => notify({ ...envelope, type: "file-change", payload: { dirty: change.dirty, edited: change.edited } }),
      requestFileSave,
      reportFileUnsupported: () => notify({ ...envelope, type: "file-unsupported" }),
      dispose: () => {
        for (const subscriptionId of workspaceListeners.keys()) {
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        workspaceListeners.clear();
        for (const subscriptionId of shellsListeners.keys()) {
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        shellsListeners.clear();
        if (microphone) {
          postMicrophoneClose();
          microphone.release();
          microphone = null;
        }
        disposed = true;
        resolveHandler = null;
        actionHandler = null;
        fileSnapshotHandler = null;
        fileOpenListeners.clear();
        fileSavedListeners.clear();
        if (saveShortcutInstalled)
          target.removeEventListener("keydown", onSaveShortcut, true);
        target.removeEventListener("message", onMessage);
        target.removeEventListener("keydown", onPopoverEscape, true);
        target.removeEventListener("pointerover", onPopoverPointerOver);
        target.removeEventListener("pointermove", onPopoverPointerOver);
        target.removeEventListener("pointerout", onPopoverPointerOut);
        target.removeEventListener("focus", onPopoverFocus);
        target.removeEventListener("blur", onPopoverBlur);
        for (const waiter of pending.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(new HostRequestError("HOST_UNAVAILABLE", "Host client was disposed."));
        }
        pending.clear();
        readyListeners.clear();
        directoryListeners.clear();
        sessionListeners.clear();
        lifecycleListeners.clear();
        connectionListeners.clear();
        settingsListeners.clear();
        itemListeners.clear();
        blockListeners.clear();
        serviceEventListeners.clear();
        statusControlListeners.clear();
        popoverClosedListeners.clear();
        lateGenerateListeners.clear();
        unclaimedLateGenerate.length = 0;
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/service-providers.js
  var BROWSER_CONTROL_ACTIONS = [
    "browser.open",
    "browser.snapshot",
    "browser.click",
    "browser.type",
    "browser.select",
    "browser.scroll",
    "browser.back",
    "browser.forward",
    "browser.inspect",
    "browser.capture",
    "browser.resize",
    "browser.close"
  ];
  var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
  var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
  var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
  var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
  var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
  var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
  // node_modules/@openchamber/sdk/dist/service-surface.js
  var SURFACE_CONTROLLERS = ["none", "agent", "user"];
  var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
  // node_modules/@openchamber/sdk/dist/ui/theme.js
  var TOKEN_VARS = [
    ["--oc-bg", "background"],
    ["--oc-elevated", "elevated"],
    ["--oc-fg", "foreground"],
    ["--oc-muted", "muted"],
    ["--oc-subtle", "subtle"],
    ["--oc-border", "border"],
    ["--oc-hover", "hover"],
    ["--oc-selection", "selection"],
    ["--oc-focus", "focus"],
    ["--oc-primary", "primary"],
    ["--oc-muted-surface", "mutedSurface"],
    ["--oc-elevated-fg", "elevatedForeground"],
    ["--oc-active", "active"],
    ["--oc-selection-fg", "selectionForeground"],
    ["--oc-primary-fg", "primaryForeground"],
    ["--oc-primary-text", "primaryText"],
    ["--oc-success-text", "successText"],
    ["--oc-warning-text", "warningText"],
    ["--oc-error-text", "errorText"],
    ["--oc-info-text", "infoText"],
    ["--oc-success", "success"],
    ["--oc-warning", "warning"],
    ["--oc-error", "error"],
    ["--oc-info", "info"],
    ["--oc-font", "font"],
    ["--oc-mono", "mono"],
    ["--oc-radius", "radius"],
    ["--surface-background", "background"],
    ["--surface-elevated", "elevated"],
    ["--surface-foreground", "foreground"],
    ["--surface-muted-foreground", "muted"],
    ["--surface-subtle", "subtle"],
    ["--interactive-border", "border"],
    ["--interactive-hover", "hover"],
    ["--interactive-selection", "selection"],
    ["--interactive-focus-ring", "focus"],
    ["--primary", "primary"],
    ["--surface-muted", "mutedSurface"],
    ["--surface-elevated-foreground", "elevatedForeground"],
    ["--interactive-active", "active"],
    ["--interactive-selection-foreground", "selectionForeground"],
    ["--primary-foreground", "primaryForeground"],
    ["--primary-text", "primaryText"],
    ["--success-text", "successText"],
    ["--warning-text", "warningText"],
    ["--error-text", "errorText"],
    ["--info-text", "infoText"],
    ["--status-success", "success"],
    ["--status-warning", "warning"],
    ["--status-error", "error"],
    ["--status-info", "info"],
    ["--font-sans", "font"],
    ["--font-mono", "mono"],
    ["--radius", "radius"]
  ];
  var SYNTAX_TOKEN_VARS = [
    ["--oc-syntax-keyword", "--syntax-keyword", "syntaxKeyword"],
    ["--oc-syntax-string", "--syntax-string", "syntaxString"],
    ["--oc-syntax-number", "--syntax-number", "syntaxNumber"],
    ["--oc-syntax-function", "--syntax-function", "syntaxFunction"],
    ["--oc-syntax-type", "--syntax-type", "syntaxType"],
    ["--oc-syntax-comment", "--syntax-comment", "syntaxComment"],
    ["--oc-syntax-variable", "--syntax-variable", "syntaxVariable"],
    ["--oc-syntax-operator", "--syntax-operator", "syntaxOperator"]
  ];
  var applyHostTheme = (theme, root) => {
    root.style.colorScheme = theme.mode;
    for (const [name, key] of TOKEN_VARS) {
      root.style.setProperty(name, theme.tokens[key]);
    }
    for (const [alias, hostName, key] of SYNTAX_TOKEN_VARS) {
      const value = theme.tokens[key] ?? "";
      root.style.setProperty(alias, value);
      root.style.setProperty(hostName, value);
    }
    root.style.setProperty("font-family", theme.tokens.font);
    root.style.setProperty("font-size", theme.tokens.fontSize ?? "0.875rem");
    root.style.setProperty("line-height", "1.45");
    root.style.setProperty("color", theme.tokens.foreground);
  };
  var applyHostReady = (ctx, root) => {
    applyHostTheme(ctx.theme, root);
    if (root.dataset) {
      root.dataset.ocSurface = ctx.surface;
      root.dataset.ocTheme = ctx.theme.mode;
    }
  };
  // node_modules/@openchamber/sdk/dist/ui/style.js
  var OC_ALIAS = {
    "surface-background": "bg",
    "surface-elevated": "elevated",
    "surface-elevated-foreground": "elevated-fg",
    "surface-foreground": "fg",
    "surface-muted-foreground": "muted",
    "surface-muted": "muted-surface",
    "surface-subtle": "subtle",
    "interactive-border": "border",
    "interactive-hover": "hover",
    "interactive-active": "active",
    "interactive-selection": "selection",
    "interactive-selection-foreground": "selection-fg",
    "interactive-focus-ring": "focus",
    primary: "primary",
    "primary-foreground": "primary-fg",
    "primary-text": "primary-text",
    "success-text": "success-text",
    "warning-text": "warning-text",
    "error-text": "error-text",
    "info-text": "info-text",
    "status-success": "success",
    "status-warning": "warning",
    "status-error": "error",
    "status-info": "info",
    "font-sans": "font",
    "font-mono": "mono",
    radius: "radius"
  };
  var v = (name, fallback) => `var(--${name}, var(--oc-${OC_ALIAS[name]}, ${fallback}))`;
  var bg = v("surface-background", "transparent");
  var elevated = v("surface-elevated", "transparent");
  var elevatedFg = v("surface-elevated-foreground", "inherit");
  var fg = v("surface-foreground", "inherit");
  var muted = v("surface-muted-foreground", "gray");
  var secondary = v("surface-muted", "transparent");
  var border = v("interactive-border", "currentColor");
  var hover = v("interactive-hover", "transparent");
  var active = v("interactive-active", "transparent");
  var selection = v("interactive-selection", "transparent");
  var selectionFg = v("interactive-selection-foreground", "inherit");
  var primary = v("primary", "currentColor");
  var primaryText = v("primary-text", "inherit");
  var errorText = v("error-text", "inherit");
  var font = v("font-sans", "inherit");
  var mono = v("font-mono", "monospace");
  var radius = v("radius", "9px");
  var controlRadius = `calc(${radius} - 2px)`;
  var smallRadius = `calc(${radius} - 4px)`;
  var mix = (color, pct, base = "transparent") => `color-mix(in srgb, ${color} ${pct}%, ${base})`;
  var focusFill = `background-image: linear-gradient(${hover}, ${hover});`;
  var field = (edge, width = "0.5px") => `box-shadow: inset 0 0 0 ${width} ${edge}, var(--oc-sdk-field-lift);`;
  var raised = "border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);";
  var litButton = "box-shadow: var(--oc-sdk-lit);";
  var darkLift = `inset 0 0.5px 0 0 ${mix(fg, 8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`;
  var THEME_VARS = `
:root {
  --oc-sdk-edge: ${mix(fg, 16)};
  --oc-sdk-field-bg: ${elevated};
  --oc-sdk-raised-bg: ${bg};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${mix(fg, 14)};
  --oc-sdk-field-bg: ${mix(bg, 50, elevated)};
  --oc-sdk-raised-bg: ${elevated};
  --oc-sdk-field-lift: ${darkLift};
  --oc-sdk-raised-lift: ${darkLift};
  --oc-sdk-lit: ${darkLift};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`;
  var tone = (name) => {
    const color = v(`status-${name}`, "currentColor");
    return `
.oc-sdk[data-tone="${name}"], .oc-sdk [data-tone="${name}"] { --oc-sdk-tone: ${color}; --oc-sdk-tone-text: ${v(`${name}-text`, "inherit")}; }`;
  };
  var len = (px) => `calc(${px}rem / 14)`;
  var UI_SIZE_CSS = `
.oc-sdk { box-sizing: border-box; font-size: 0.875rem; line-height: 1.45; }
.oc-sdk *, .oc-sdk *::before, .oc-sdk *::after { box-sizing: border-box; }
/* :where() keeps the reset at zero specificity so every primitive class below overrides it. */
:where(.oc-sdk) :where(button, input, textarea), :where(button.oc-sdk, input.oc-sdk, textarea.oc-sdk) { font: inherit; color: inherit; margin: 0; }
:where(.oc-sdk) :where(button), :where(button.oc-sdk) { cursor: pointer; background: none; border: 0; padding: 0; }
.oc-sdk button:disabled, button.oc-sdk:disabled, .oc-sdk[aria-disabled="true"], .oc-sdk [aria-disabled="true"] { opacity: .5; pointer-events: none; }

.oc-sdk-btn { display: inline-flex; align-items: center; justify-content: center; gap: ${len(8)}; height: ${len(32)}; padding: 0 ${len(12)}; border: 1px solid transparent; font-size: 0.875rem; font-weight: 500; line-height: 1; white-space: nowrap; }
.oc-sdk-btn[data-size="sm"] { gap: ${len(6)}; height: ${len(28)}; padding: 0 ${len(10)}; font-size: 0.8125rem; }
.oc-sdk-btn[data-size="xs"] { gap: ${len(4)}; height: ${len(24)}; padding: 0 ${len(8)}; font-size: 0.75rem; }
.oc-sdk-btn[data-loading="true"] { opacity: .5; pointer-events: none; }
.oc-sdk-btn > .oc-sdk-spinner-ring { width: ${len(14)}; height: ${len(14)}; }

.oc-sdk-field { display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-field-label { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-field-note { font-size: 0.75rem; }
.oc-sdk-input { display: block; width: 100%; min-width: 0; height: ${len(32)}; padding: 0 ${len(10)}; border: 0; font-size: 0.875rem; line-height: 1.45; appearance: none; }
textarea.oc-sdk-input { height: auto; padding: ${len(8)} ${len(10)}; resize: vertical; }

.oc-sdk-search { position: relative; min-width: 0; }
.oc-sdk-search .oc-sdk-input { padding-left: ${len(34)}; padding-right: ${len(34)}; }
.oc-sdk-search-icon { position: absolute; left: ${len(11)}; top: 50%; transform: translateY(-50%); pointer-events: none; }
.oc-sdk-search-clear { position: absolute; right: ${len(6)}; top: 50%; transform: translateY(-50%); display: none; align-items: center; justify-content: center; width: ${len(24)}; height: ${len(24)}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-clear { display: inline-flex; }

.oc-sdk-select { position: relative; display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-trigger { display: inline-flex; align-items: center; gap: ${len(6)}; align-self: flex-start; width: auto; max-width: 100%; min-width: 0; height: ${len(28)}; padding: 0 ${len(10)}; border: 1px solid transparent; font-size: 0.8125rem; text-align: left; }
.oc-sdk-trigger-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-trigger-chevron { flex: 0 0 auto; }
.oc-sdk-popup { position: fixed; z-index: 50; display: flex; flex-direction: column; gap: ${len(2)}; min-width: ${len(160)}; max-width: calc(100vw - ${len(16)}); max-height: min(${len(320)}, calc(100vh - ${len(16)})); overflow: auto; padding: ${len(4)}; border: 1px solid transparent; }
.oc-sdk-popup-search { flex: 0 0 auto; padding: ${len(2)} ${len(2)} ${len(4)}; }
.oc-sdk-popup-search .oc-sdk-input { height: ${len(28)}; font-size: 0.8125rem; }
.oc-sdk-option { display: flex; align-items: center; gap: ${len(8)}; width: 100%; padding: ${len(6)} ${len(8)}; font-size: 0.8125rem; text-align: left; }
.oc-sdk-option-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-option-hint { flex: 0 0 auto; font-size: 0.75rem; }
.oc-sdk-option-check { flex: 0 0 auto; display: inline-flex; width: ${len(14)}; visibility: hidden; }
.oc-sdk-option[aria-selected="true"] > .oc-sdk-option-check { visibility: visible; }
.oc-sdk-popup-empty { padding: ${len(8)}; font-size: 0.8125rem; }

.oc-sdk-check { display: inline-flex; align-items: flex-start; gap: ${len(8)}; width: 100%; text-align: left; }
.oc-sdk-check-box { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: ${len(14)}; height: ${len(14)}; margin-top: ${len(3)}; border: 1px solid transparent; }
.oc-sdk-check-box > svg { display: none; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box > svg { display: block; }
.oc-sdk-check-thumb { flex: 0 0 auto; position: relative; width: ${len(36)}; height: ${len(20)}; --oc-sdk-thumb-travel: ${len(16)}; }
.oc-sdk-check-thumb::after { content: ""; position: absolute; top: ${len(2)}; left: ${len(2)}; width: ${len(16)}; height: ${len(16)}; }
.oc-sdk-check-text { display: flex; flex-direction: column; min-width: 0; }
.oc-sdk-check-label { font-size: 0.875rem; }
.oc-sdk-check-desc { font-size: 0.75rem; }

.oc-sdk-tabs { display: inline-flex; gap: ${len(2)}; padding: ${len(2)}; max-width: 100%; overflow: auto; }
.oc-sdk-tab { display: inline-flex; align-items: center; gap: ${len(6)}; height: ${len(28)}; padding: 0 ${len(10)}; border: 1px solid transparent; font-size: 0.8125rem; font-weight: 500; white-space: nowrap; }
.oc-sdk-tab-count { font-size: 0.75rem; font-variant-numeric: tabular-nums; }

.oc-sdk-badge { display: inline-flex; align-items: center; padding: ${len(1)} ${len(6)}; font-size: ${len(11)}; font-weight: 500; line-height: ${len(16)}; white-space: nowrap; }

.oc-sdk-list { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.oc-sdk-row { display: flex; align-items: center; gap: ${len(8)}; width: 100%; padding: ${len(6)} ${len(8)}; text-align: left; }
.oc-sdk-row-lead { flex: 0 0 auto; width: ${len(64)}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.oc-sdk-row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-row-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-meta { flex: 0 0 auto; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-list-empty { padding: ${len(16)} ${len(8)}; text-align: center; font-size: 0.8125rem; }

.oc-sdk-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${len(4)}; padding: ${len(40)} ${len(16)}; text-align: center; }
.oc-sdk-empty-title { margin: 0; font-size: 0.8125rem; font-weight: 600; }
.oc-sdk-empty-body { margin: 0; max-width: 32rem; font-size: 0.8125rem; }
.oc-sdk-empty-action { margin-top: ${len(12)}; }

@keyframes oc-sdk-spin { to { transform: rotate(360deg); } }
.oc-sdk-spinner { display: inline-flex; align-items: center; gap: ${len(8)}; font-size: 0.8125rem; }
.oc-sdk-spinner-ring { width: ${len(16)}; height: ${len(16)}; border: 2px solid transparent; animation: oc-sdk-spin .8s linear infinite; }
.oc-sdk-spinner[data-size="sm"] .oc-sdk-spinner-ring { width: ${len(12)}; height: ${len(12)}; }

.oc-sdk-banner { display: flex; align-items: flex-start; gap: ${len(12)}; padding: ${len(8)} ${len(12)}; border: 1px solid transparent; }
.oc-sdk-banner-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: ${len(2)}; }
.oc-sdk-banner-title { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-banner-body { font-size: 0.8125rem; }
.oc-sdk-banner-action { flex: 0 0 auto; }

.oc-sdk-separator { display: flex; align-items: center; gap: ${len(8)}; width: 100%; margin: ${len(8)} 0; font-size: 0.75rem; }
.oc-sdk-separator::before, .oc-sdk-separator::after { content: ""; flex: 1 1 auto; height: 1px; }
.oc-sdk-separator[data-labeled="false"]::after { display: none; }
.oc-sdk-popup > .oc-sdk-separator { margin: ${len(4)} 0; }

.oc-sdk-progress { display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-progress-label { display: flex; justify-content: space-between; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-progress-track { height: ${len(6)}; overflow: hidden; }
.oc-sdk-progress-fill { height: 100%; transform-origin: left; transition: transform 200ms ease-out; }
.oc-sdk-progress-value { display: inline-flex; align-items: center; gap: ${len(2)}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { font-weight: 600; }

.oc-sdk-menu { position: relative; display: inline-flex; }

.oc-sdk-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.oc-sdk-text img { display: block; max-width: 100%; margin: ${len(8)} 0; }

/* Under a finger the controls reach the app's touch sizes: rows and options 44px like its sheets, every other
   control at least 36px. Inputs keep 16px text, below which iOS zooms the page on focus. */
@media (pointer: coarse) {
  .oc-sdk-btn, .oc-sdk-input { height: ${len(40)}; }
  .oc-sdk-btn[data-size="sm"], .oc-sdk-btn[data-size="xs"], .oc-sdk-trigger, .oc-sdk-tab, .oc-sdk-popup-search .oc-sdk-input { height: ${len(36)}; }
  .oc-sdk-input, .oc-sdk-popup-search .oc-sdk-input { font-size: max(16px, 0.875rem); }
  .oc-sdk-search-clear { width: ${len(36)}; height: ${len(36)}; right: 0; }
  .oc-sdk-row, .oc-sdk-option { min-height: ${len(44)}; }
  .oc-sdk-check { min-height: ${len(36)}; padding: ${len(8)} 0; }
}
`;
  var GUEST_UI_LOOK_CSS = `${THEME_VARS}
.oc-sdk { color: ${fg}; font-family: ${font}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${focusFill} }
.oc-sdk-mono { font-family: ${mono}; }
.oc-sdk-muted { color: ${muted}; }
${tone("success")}${tone("warning")}${tone("error")}${tone("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${primary}; --oc-sdk-tone-text: ${primaryText}; }

.oc-sdk-btn { border-radius: ${controlRadius}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${smallRadius}; }
.oc-sdk-btn[data-variant="default"] { color: ${primaryText}; background: ${mix(primary, 10, bg)}; border-color: ${mix(primary, 12)}; ${litButton} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${mix(primary, 16, bg)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${mix(primary, 22, bg)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${secondary}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${active}, ${active}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${elevatedFg}; ${raised} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${active}, ${active}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${hover}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${active}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error", "red")}; color: ${errorText}; background: ${mix("var(--oc-sdk-tone)", 7, bg)}; border-color: ${mix("var(--oc-sdk-tone)", 12)}; ${litButton} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${mix("var(--oc-sdk-tone)", 9, bg)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${mix("var(--oc-sdk-tone)", 11, bg)}; box-shadow: none; }

.oc-sdk-field-note { color: ${muted}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${errorText}; }
.oc-sdk-input { border-radius: ${controlRadius}; background: var(--oc-sdk-field-bg); color: ${elevatedFg}; ${field("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${muted}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${field(mix(fg, 26), "1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${field(v("status-error", "red"), "1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${mono}; }

.oc-sdk-search-icon { color: ${muted}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${primary}; }
.oc-sdk-search-clear { border-radius: ${smallRadius}; color: ${muted}; }
.oc-sdk-search-clear:hover { background: ${hover}; color: ${fg}; }

.oc-sdk-trigger { border-radius: ${controlRadius}; background: var(--oc-sdk-raised-bg); color: ${elevatedFg}; ${raised} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${active}, ${active}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${muted}; }
.oc-sdk-trigger-chevron { color: ${muted}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${elevatedFg}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${elevated}; background-clip: padding-box; color: ${elevatedFg}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${hover}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${selection}; color: ${selectionFg}; }
.oc-sdk-option-check { color: ${fg}; }
.oc-sdk-option[data-destructive="true"] { color: ${errorText}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${mix(v("status-error", "red"), 10)}; }
.oc-sdk-option-hint { color: ${muted}; }
.oc-sdk-popup-empty { color: ${muted}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${border}; border-radius: 4px; color: ${fg}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${mix(fg, 60, border)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${border}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${bg}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${primary}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${focusFill} }
.oc-sdk-check-desc { color: ${muted}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${mix(fg, 4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${muted}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${fg}; }
.oc-sdk-tab[aria-selected="true"] { color: ${selectionFg}; background: ${selection}; border-color: ${border}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${elevatedFg}; background: var(--oc-sdk-raised-bg); ${raised} }
.oc-sdk-tab-count { color: ${muted}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${mix(fg, 6)}; color: ${muted}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${mix("var(--oc-sdk-tone)", 15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${hover}; }
.oc-sdk-row[aria-selected="true"] { background: ${selection}; color: ${selectionFg}; }
.oc-sdk-row-lead { font-family: ${mono}; color: ${muted}; }
.oc-sdk-row-sub { color: ${muted}; }
.oc-sdk-row-meta { color: ${muted}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${muted}; }

.oc-sdk-empty-body { color: ${muted}; }

.oc-sdk-spinner { color: ${muted}; }
.oc-sdk-spinner-ring { border-color: ${border}; border-top-color: ${primary}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${mix("var(--oc-sdk-tone)", 10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${muted}; }

.oc-sdk-separator { color: ${muted}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${mix(border, 40)}; }

.oc-sdk-progress-label { color: ${muted}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${mix(fg, 6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${primary}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success", "currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text", "inherit")}; }

.oc-sdk-text a { color: ${primaryText}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${mix(border, 60)}; }
`;
  var UI_CSS = `
${GUEST_SCROLLBAR_CSS}
${UI_SIZE_CSS}
${GUEST_UI_LOOK_CSS}`;
  // node_modules/@openchamber/sdk/dist/ui/dom.js
  var STYLE_ID = "oc-sdk-ui-style";
  var ensureStyle = (css) => {
    const existing = document.getElementById(STYLE_ID);
    if (existing instanceof HTMLStyleElement) {
      if (existing.textContent !== css) {
        existing.textContent = css;
      }
      return;
    }
    installGuestScrollbarActivity(document);
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  };
  var el = (tag, className) => {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    return node;
  };
  var setText = (node, text) => {
    const next = text ?? "";
    if (node.textContent !== next) {
      node.textContent = next;
    }
  };
  var setAttr = (node, name, value) => {
    if (value === undefined || value === null || value === "") {
      node.removeAttribute(name);
    } else if (node.getAttribute(name) !== value) {
      node.setAttribute(name, value);
    }
  };
  // node_modules/@openchamber/sdk/dist/ui/badge.js
  var applyTone = (node, tone) => {
    setAttr(node, "data-tone", tone && tone !== "neutral" ? tone : null);
  };
  var mountBadge = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const node = el("span", "oc-sdk oc-sdk-badge");
    root.append(node);
    const paint = () => {
      setText(node, props.label);
      applyTone(node, props.tone);
    };
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        node.remove();
      }
    };
  };
  // shared/locales/de.ts
  var de = {
    "brand.title": "Colony",
    "brand.project": "Projekt",
    "brand.noColony": "Noch keine Kolonie",
    "brand.noActivity": "Keine Aktivität",
    "status.starting": "Startet",
    "status.pluginInactive": "Plugin läuft nicht",
    "status.active": "Aktiv",
    "status.done": "Fertig",
    "status.idle": "Leerlauf",
    "status.error": "Fehler",
    "counts.active": "{n} aktiv",
    "counts.posts": "{n} Beiträge",
    "metrics.active": "aktiv",
    "metrics.waiting": "wartend",
    "metrics.posts": "Beiträge",
    "usage.cached": "zwischengespeichert",
    "usage.tokens": "{n} Eingabe · {pct}% {cached}",
    "usage.hint": "Kosten dieses Laufs. Cache-Treffer werden günstiger berechnet.",
    "usage.lifetime": "seit Beginn der Sitzung",
    "usage.lifetimeHint": "Diese Kolonie startete, bevor Ausgaben pro Kolonie gemessen wurden. Es sind die Summen der ganzen Sitzung, nicht die der Kolonie.",
    "models.searchPlaceholder": "Anbieter oder Modell suchen",
    "models.anyProvider": "Beliebiger Anbieter",
    "models.provider": "Anbieter",
    "models.searchProvider": "Anbieter suchen",
    "models.noMatches": "Keine Treffer",
    "models.hasEffort": "Aufwand",
    "models.selected": "gewählt",
    "models.title": "Modelle",
    "models.subtitle": "Womit Königin und Workers laufen. Gespeichert in .openchamber/colony.json, damit ein Klon startklar ist.",
    "models.queen": "Königin",
    "models.workers": "Workers",
    "models.effort": "Denkaufwand",
    "models.effortDefault": "Von OpenChamber geerbt",
    "models.queenHint": "Die Königin plant, delegiert und prüft. Tiefe zahlt sich hier aus.",
    "models.workersHint": "Workers führen die Änderungen aus. Ein günstigeres Modell reicht meist.",
    "models.save": "Modelle speichern",
    "models.saved": "Modellauswahl für dieses Projekt gespeichert",
    "actions.openQueen": "Königin öffnen",
    "actions.send": "Senden",
    "composer.sendHint": "Senden · Strg oder Cmd + Eingabe",
    "questions.sendHint": "Diese Antwort senden · Strg oder Cmd + Umschalt + Eingabe",
    "actions.retire": "Ausmusterung",
    "actions.close": "Schließen",
    "actions.dismiss": "Verwerfen",
    "actions.retry": "Erneut",
    "actions.cancel": "Abbrechen",
    "tabs.overview": "Übersicht",
    "tabs.board": "Board",
    "tabs.members": "Mitglieder",
    "tabs.graph": "Graph",
    "empty.title": "Noch keine Kolonie",
    "starting.title": "Kolonie wird geladen",
    "starting.body": "Das Panel fragt den Dienst. Bei einem Kaltstart dauert das einen Moment.",
    "empty.body": "Eine Königin-Sitzung koordiniert Worker-Sitzungen auf einem Board. Worker erhalten ihren eigenen Worktree, wenn das Projekt ein Git-Repository ist.",
    "empty.about": "Über die Kolonie",
    "overview.noGoal": "Noch kein Ziel",
    "overview.running": "Läuft",
    "overview.progress": "{done} von {total} Aufgaben erledigt",
    "overview.plan": "Plan",
    "overview.noPlan": "Noch kein Plan",
    "overview.recent": "Letzte Beiträge",
    "overview.noPosts": "Noch keine Beiträge",
    "overview.run": "Lauf beenden",
    "overview.tasks": "Aufgaben",
    "shots.title": "Bildschirmfotos",
    "shots.image": "Bildschirmfoto",
    "shots.missing": "Kann nicht angezeigt werden",
    "shots.untitled": "Bildschirmfoto",
    "empty.cta": "Fragen Sie im Chat nach einer Kolonie, dann startet sie hier.",
    "empty.tab.board": "Auf dem Brett spricht die Kolonie: Beiträge, Berichte, Fragen und Reviews in einer Zeile. Es füllt sich, sobald ein Lauf startet.",
    "empty.tab.members": "Hier erscheint jedes Mitglied des Laufs: die Königin, jeder Worker, wer arbeitet und wer wartet, mit dem Modell von jedem.",
    "empty.tab.graph": "Der Bau zeichnet den Lauf, während er passiert: Kammern für jede Arbeit, wer wen erwähnt, und eine Wiederholung zum Durchscrubben.",
    "empty.tab.raw": "Der exakte Zustand, den das Plugin hält, als JSON, für den Fall, dass Panel und Kolonie sich uneinig sind, was passiert ist.",
    "empty.ctaHint": "Eine Kolonie zu erwähnen bindet die Sitzung, in der Sie schreiben. Es gibt keine zweite Sitzung zu öffnen.",
    "elsewhere.title": "Läuft woanders",
    "elsewhere.hint": "Kolonien in anderen Verzeichnissen dieser Maschine: Worktree, Klon, Sandbox. Eine zu öffnen verschiebt das Panel dorthin.",
    "elsewhere.state.active": "aktiv",
    "elsewhere.state.done": "beendet",
    "elsewhere.metrics": "{active} arbeiten · {open} offen",
    "elsewhere.noQueen": "Diese Kolonie hat keine Königin-Sitzung zum Öffnen.",
    "health.blocked": "Blockiert",
    "health.needs": "Wartet auf Sie",
    "health.working": "Arbeitet",
    "health.idle": "Leerlauf",
    "health.closed": "Beendet",
    "health.blockedDetail": "{n} Dinge stehen still",
    "health.needsDetail": "{n} Entscheidung(en) liegen bei Ihnen",
    "health.workingDetail": "{n} Worker dabei",
    "health.idleDetail": "Niemand arbeitet",
    "health.closedDetail": "Der Lauf ist beendet",
    "chart.progress": "Aufgaben",
    "states.label": "Aufgabenstatus",
    "states.done": "Fertig",
    "states.review": "Prüfung",
    "states.doing": "Läuft",
    "states.todo": "Offen",
    "states.cancelled": "Abgesagt",
    "spark.label": "Aktivität",
    "queue.title": "Wartet auf Sie",
    "queue.count": "{n} offen",
    "queue.clear": "Nichts offen",
    "queue.more": "Den ganzen Bericht anzeigen",
    "queue.files": "{n} Dateien",
    "queue.tests": "{n} von {total} Tests bestehen",
    "queue.partial": "Teilweise: Teil der Aufgabe geliefert",
    "queue.failedNoReason": "Die Sitzung endete ohne Bericht.",
    "queue.resolve": "Fertig",
    "queue.open": "Öffnen",
    "queue.kind.question": "Frage",
    "queue.kind.review": "Bericht",
    "queue.kind.blocked": "blockiert",
    "queue.kind.failed": "fehlgeschlagen",
    "task.advice": "Jev fragen",
    "task.adviceAgain": "Erneut fragen",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "Das Entscheidungsmodell antwortete nicht.",
    "task.adviceNotConfigured": "Kein Entscheidungsmodell. In den Erweiterungseinstellungen hinzufügen.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Rechtsklick auf das Bild, um es zu speichern.",
    "graph.gifOpen": "In neuem Tab öffnen",
    "tabs.raw": "Rohdaten",
    "raw.file": "Datei",
    "raw.copy": "Kopieren",
    "raw.copied": "Kopiert",
    "raw.copiedClipped": "Die ersten {max} Zeichen kopiert; der Rest passt nicht in die Zwischenablage.",
    "raw.copyFailed": "Kopieren fehlgeschlagen",
    "raw.size": "{n} Zeichen",
    "raw.empty": "Noch keine Daten aufgezeichnet.",
    "tabs.settings": "Einstellungen",
    "settings.title": "Einstellungen",
    "settings.hint": "Optional. Bewertet einen zweifelhaften Bericht und begründet; Sie entscheiden.",
    "settings.source": "Entscheidungsmodell",
    "settings.sourceHint": "Bewertet einen zweifelhaften Bericht und begründet es. Sie entscheiden. Gleiche Anbieter wie die Klassifizierungsseite von OpenChamber.",
    "settings.failed": "Einstellungen konnten nicht gespeichert werden",
    "questions.freePlaceholder": "Antwort eingeben",
    "questions.send": "Antworten",
    "questions.untitled": "Eine Frage ohne Text",
    "questions.dismiss": "Verwerfen",
    "questions.answered": "Beantwortet",
    "questions.dismissed": "Verworfen",
    "questions.failed": "Frage konnte nicht beantwortet werden",
    "questions.stale": "Diese Sitzung wartet nicht mehr auf eine Antwort.",
    "shots.inPost.one": "1 Screenshot",
    "shots.inPost.other": "{n} Screenshots",
    "task.status.todo": "offen",
    "task.status.doing": "läuft",
    "task.status.review": "in Prüfung",
    "task.status.done": "fertig",
    "task.status.cancelled": "abgesagt",
    "task.files": "Dateien",
    "task.accept": "Annehmen",
    "task.acceptAll": "Alle abgedeckten akzeptieren",
    "task.bulkCovered": "Die Beratung hat alle {n} Berichte in Prüfung bestanden.",
    "toast.acceptedAll": "{n} Berichte akzeptiert.",
    "task.rework": "Nacharbeiten",
    "overview.done": "Lauf beendet",
    "overview.newColony": "Neue Kolonie",
    "finish.action": "Kolonie schließen",
    "finish.hint": "Mustert jeden Worker aus",
    "finish.confirm": "Worker ausmustern?",
    "finish.confirmAction": "Schließen und ausmustern",
    "finish.summary": "Kolonie vom Panel geschlossen.",
    "toast.finished": "Kolonie geschlossen",
    "toast.reset": "Kolonie zurückgesetzt",
    "board.emptyTitle": "Das Board ist leer",
    "board.search": "Board durchsuchen",
    "board.noMatches": "Keine Beiträge gefunden.",
    "board.more": "Mehr zeigen",
    "graph.nest": "Bau",
    "graph.focus": "Fokus",
    "graph.focusExit": "Fokus beenden",
    "graph.mentions": "Erwähnungen",
    "graph.even": "Gleichmäßige Wiedergabe",
    "graph.real": "Echtzeit",
    "graph.pacing": "Wiedergabetempo",
    "graph.speed": "Wiedergabetempo",
    "graph.live": "Live",
    "graph.hideInactive": "Inaktive ausblenden",
    "graph.expandAll": "@all ausklappen",
    "graph.export": "GIF exportieren",
    "graph.exporting": "Exportiere {p}%",
    "graph.exportSaved": "GIF gespeichert als {name}",
    "graph.meta": "{posts} Beiträge über {span}",
    "graph.noPosts": "Noch keine Beiträge. Der Graph erscheint, wenn die Kolonie startet.",
    "graph.posts": "Beiträge",
    "graph.postsCount": "{n} Beiträge",
    "graph.groupProgress": "{done}/{total} fertig",
    "graph.other": "Sonstige",
    "graph.coordinator": "Koordinator",
    "graph.legendDone": "Aufgaben fertig",
    "graph.legendSent": "Nachricht gerade gesendet",
    "graph.legendWaiting": "Wartet auf",
    "graph.legendActive": "Aktiv",
    "graph.legendRetired": "Ausgemustert",
    "graph.replayStart": "Zum Anfang",
    "graph.replayPrev": "Vorheriger Beitrag",
    "graph.replayPlay": "Wiedergabe starten",
    "graph.replayPause": "Wiedergabe pausieren",
    "graph.replayNext": "Nächster Beitrag",
    "graph.replayLive": "Zum Live",
    "graph.zoomIn": "Vergrößern",
    "graph.zoomOut": "Verkleinern",
    "graph.fit": "Graph einpassen",
    "graph.detailClose": "Details schließen",
    "graph.detailPosts": "{n} Beiträge",
    "graph.detailMentions": "{n} Erwähnungen",
    "graph.detailLast": "Letzter Beitrag",
    "graph.detailOpen": "Unterhaltung öffnen",
    "members.noQueen": "Noch keine Königin",
    "members.noWorkers": "Noch keine Workers",
    "members.search": "Mitglieder suchen",
    "members.active": "Aktiv",
    "members.retired": "Ausgemustert",
    "members.noMatches": "Keine Mitglieder gefunden.",
    "members.role.queen": "Königin",
    "members.role.worker": "Worker",
    "members.role.verifier": "Prüfer",
    "members.role.monitor": "Beobachter",
    "composer.placeholder": "An die Kolonie schreiben…",
    "composer.label": "Nachricht",
    "composer.to": "Empfänger",
    "composer.questionWaiting": "{name} wartet auf eine Antwort: Öffne die Frage oben, ein Beitrag hier löst sie nicht.",
    "composer.aWorker": "Ein Worker",
    "composer.theQueen": "Die Königin",
    "composer.target.board": "Board",
    "composer.target.queen": "Königin",
    "member.status.starting": "startet",
    "member.status.working": "arbeitet",
    "member.status.waiting": "wartet",
    "member.status.stopped": "gestoppt",
    "member.status.retired": "ausgemustert",
    "member.status.failed": "fehlgeschlagen",
    "post.kind.post": "Beitrag",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Antwortet auf Beitrag #{n} von {who}",
    "post.kind.report": "Bericht",
    "post.kind.system": "System",
    "post.kind.error": "Fehler",
    "post.kind.permission": "Berechtigung",
    "post.from.you": "Sie",
    "post.from.queen": "Königin",
    "post.from.system": "System",
    "system.queenCreated": "Königin für „{title}“ erstellt",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} ausgemustert",
    "system.permissionFor": "Berechtigung für @{name}: {detail}",
    "system.errorFor": "Fehler bei @{name}: {detail}",
    "system.modelFor": "@{name} nutzt jetzt {model}",
    "system.planSet": "Plan: {summary}",
    "system.doneSummary": "Fertig: {summary}",
    "system.reviewAccepted": "{id} angenommen.",
    "system.reviewRework": "{id} zur Überarbeitung zurückgegeben.",
    "system.reviewReworkNote": "{id} zur Überarbeitung zurückgegeben: {note}.",
    "system.startAck": "Koloniestart bestätigt",
    "system.sharedCheckout": "im gemeinsamen Checkout",
    "system.inPath": "in {path}",
    "statusSection.live": "Live",
    "statusSection.idle": "Leerlauf",
    "statusSection.queen": "Die Königin",
    "waiting.compose": "Erstelle eine Kolonie für ",
    "waiting.failed": "Chat konnte nicht geöffnet werden.",
    "statusSection.starting": "Kolonie startet…",
    "statusSection.empty": "Keine Kolonie",
    "statusSection.title.error": "Kolonie nicht verfügbar",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Offen",
    "plan.status.doing": "Läuft",
    "plan.status.done": "Fertig",
    "plan.status.blocked": "Blockiert",
    "error.hostTimeout": "OpenChamber antwortete nicht rechtzeitig. Erneut versuchen.",
    "error.noService": "Der Colony-Dienst startet. Gleich erneut versuchen.",
    "pluginInactive.title": "Das Colony-Plugin läuft nicht",
    "pluginInactive.body": "Diese Erweiterung arbeitet über ein Plugin in OpenCode, und dieser OpenCode hat es nicht geladen. Ohne es kann die Kolonie nicht starten, und Warten ändert daran nichts.",
    "pluginInactive.fix": "Öffne Einstellungen → Erweiterungen: die Colony-Karte sagt, welcher Fall vorliegt, und bietet die Lösung an, Zur globalen Konfiguration hinzufügen.",
    "error.notGranted": "Erweiterungsberechtigungen unter Einstellungen → Erweiterungen genehmigen.",
    "error.hostUnavailable": "Das Panel hat die Verbindung zum Host verloren.",
    "error.serviceFailed": "Der Colony-Dienst ist fehlgeschlagen. Erweiterung und Logs prüfen.",
    "error.colonyClosed": "Die letzte Kolonie dieses Projekts ist geschlossen. Setze sie zurück, um eine neue zu starten.",
    "error.generic": "Etwas ist schiefgelaufen: {message}",
    "error.sessionGone": "Diese Sitzung gibt es nicht mehr.",
    "error.tasksOpen": "Schließe die Kolonie, nachdem ihre {n} offenen Aufgabe(n) gemeldet, geprüft oder abgebrochen sind.",
    "error.tasksOpenUnknown": "Schließe die Kolonie, nachdem ihre offenen Aufgaben gemeldet, geprüft oder abgebrochen sind.",
    "error.renderFailed": "Das Panel konnte nicht gezeichnet werden: {message}",
    "toast.retired": "@{name} ausgemustert",
    "retire.undo": "Ausmustern rückgängig",
    "toast.unretired": "@{name} ist zurück.",
    "toast.unretiredPartial": "@{name} ist zurück; nicht wiederhergestellt: {lost}.",
    "toast.unretireFailed": "@{name} konnte nicht wiederhergestellt werden. Die Sitzung ist weg.",
    "retire.confirm": "@{name} ausmustern? Die offene Aufgabe wird abgebrochen.",
    "retire.confirmAction": "Ausmustern",
    "toast.openFailed": "Königin unter Mitglieder öffnen.",
    "graph.expandAllEmpty": "Noch kein Beitrag erwähnt @all, also gibt es nichts zu erweitern.",
    "graph.expandAllHint": "Zeichnet jede Rundnachricht als Link zu jedem Mitglied, ohne @all-Knoten.",
    "graph.replay": "Wiedergabe",
    "graph.replayHint": "Wie der Graph aufgezeichnete Aktivität wiedergibt. Einmal gesetzt und selten geändert.",
    "language.failed": "Die Sprache konnte nicht gespeichert werden.",
    "language.hint": "Die Sprache, in der Königin und Arbeiter schreiben. Aufgaben-IDs, Zustände und JSON-Schlüssel bleiben englisch.",
    "language.title": "Sprache der Kolonie",
    "models.change": "Ändern",
    "models.choose": "Wählen",
    "models.inherited": "Von OpenChamber geerbt",
    "models.inheritedFrom": "OpenChamber-Standard",
    "settings.adviseReports": "Bei zweifelhaften Berichten beraten",
    "settings.check": "Erneut prüfen",
    "settings.statusFailed": "Funktioniert nicht: {error}",
    "settings.statusModelUnknown": "unbekanntes Modell",
    "settings.statusNoKey": "Für diese Quelle wurde kein Zugangsschlüssel gefunden.",
    "settings.statusReady": "Funktioniert · {model}",
    "settings.viaOpenChamber": "über OpenChamber · {source}",
    "shots.hint": "Schritte, die ein Arbeiter mit „Screenshot: Pfad | was sich geändert hat“ in eigener Zeile gezeigt hat.",
    "task.reason.complete": "die Aufgabe ist abgedeckt und der Beleg liegt vor",
    "task.reason.failing": "ein Test oder eine Prüfung ist fehlgeschlagen",
    "task.reason.missing": "ein Teil der Aufgabe ist nicht behandelt",
    "task.reason.unclear": "der Bericht sagt zu wenig, um zu urteilen",
    "task.reason.unverified": "die Arbeit ist womöglich getan, aber nichts belegt sie",
    "task.verdict.accept": "annehmen",
    "task.verdict.rework": "überarbeiten",
    "task.verdict.unsure": "unsicher"
  };

  // shared/locales/fr.ts
  var fr = {
    "brand.title": "Colony",
    "brand.project": "Projet",
    "brand.noColony": "Pas encore de colonie",
    "brand.noActivity": "Aucune activité",
    "status.starting": "Démarrage",
    "status.pluginInactive": "Plugin arrêté",
    "status.active": "Actif",
    "status.done": "Terminé",
    "status.idle": "Inactif",
    "status.error": "Erreur",
    "counts.active": "{n} actifs",
    "counts.posts": "{n} messages",
    "metrics.active": "actifs",
    "metrics.waiting": "en attente",
    "metrics.posts": "messages",
    "usage.cached": "en cache",
    "usage.tokens": "{n} en entrée · {pct}% {cached}",
    "usage.hint": "Coût de cette exécution. Les acquis de cache sont facturés moins cher.",
    "usage.lifetime": "depuis le début de la session",
    "usage.lifetimeHint": "Cette colonie a démarré avant que la dépense ne soit mesurée par colonie : ce sont les totaux de toute la session, pas ceux de la colonie.",
    "models.searchPlaceholder": "Rechercher un fournisseur ou un modèle",
    "models.anyProvider": "Tous les fournisseurs",
    "models.provider": "Fournisseur",
    "models.searchProvider": "Rechercher un fournisseur",
    "models.noMatches": "Aucun résultat",
    "models.hasEffort": "effort",
    "models.selected": "choisi",
    "models.title": "Modèles",
    "models.subtitle": "Ce sur quoi tournent la reine et les workers. Enregistré dans .openchamber/colony.json, pour qu’un clone démarre configuré.",
    "models.queen": "Reine",
    "models.workers": "Workers",
    "models.effort": "Effort de raisonnement",
    "models.effortDefault": "Hérité d’OpenChamber",
    "models.queenHint": "La reine planifie, délègue et vérifie. La profondeur paie ici.",
    "models.workersHint": "Les workers font les modifications. Un modèle moins cher suffit en général.",
    "models.save": "Enregistrer les modèles",
    "models.saved": "Choix de modèle enregistré pour ce projet",
    "actions.openQueen": "Ouvrir la reine",
    "actions.send": "Envoyer",
    "composer.sendHint": "Envoyer · Ctrl ou Cmd + Entrée",
    "questions.sendHint": "Envoyer cette réponse · Ctrl ou Cmd + Maj + Entrée",
    "actions.retire": "Retirer",
    "actions.close": "Fermer",
    "actions.dismiss": "Ignorer",
    "actions.retry": "Réessayer",
    "actions.cancel": "Annuler",
    "tabs.overview": "Aperçu",
    "tabs.board": "Tableau",
    "tabs.members": "Membres",
    "tabs.graph": "Graphe",
    "empty.title": "Pas encore de colonie",
    "starting.title": "Chargement de la colonie",
    "starting.body": "Le panneau interroge le service. Cela prend un instant au démarrage à froid.",
    "empty.body": "Une session reine coordonne les sessions des workers sur un tableau. Les workers reçoivent leur propre worktree si le projet est un dépôt git.",
    "empty.about": "À propos de la colonie",
    "overview.noGoal": "Aucun objectif",
    "overview.running": "En cours",
    "overview.progress": "{done} sur {total} tâches terminées",
    "overview.plan": "Plan",
    "overview.noPlan": "Aucun plan",
    "overview.recent": "Derniers messages",
    "overview.noPosts": "Aucun message",
    "overview.run": "Terminer l’exécution",
    "overview.tasks": "Tâches",
    "shots.title": "Captures d’écran",
    "shots.image": "Capture",
    "shots.missing": "Impossible à afficher",
    "shots.untitled": "Capture",
    "empty.cta": "Demandez une colonie dans le chat et elle démarre ici.",
    "empty.tab.board": "Le tableau est là où la colonie parle : messages, rapports, questions et revues, sur une seule ligne. Il se remplit dès qu'un run démarre.",
    "empty.tab.members": "Chaque membre du run apparaît ici : la reine, chaque worker, qui travaille et qui attend, avec le modèle de chacun.",
    "empty.tab.graph": "Le nid dessine le run au fur et à mesure : des chambres pour chaque travail, qui mentionne qui, et un replay à parcourir.",
    "empty.tab.raw": "L'état exact que tient le plugin, en JSON, pour quand le panneau et la colonie ne sont pas d'accord sur ce qui s'est passé.",
    "empty.ctaHint": "Mentionner une colonie lie la session où vous écrivez. Il n’y a pas de seconde session à ouvrir.",
    "elsewhere.title": "En cours ailleurs",
    "elsewhere.hint": "Colonies dans d’autres répertoires de cette machine : worktree, clone, bac à sable. Ouvrir l’une d’elles y déplace le panneau.",
    "elsewhere.state.active": "active",
    "elsewhere.state.done": "terminée",
    "elsewhere.metrics": "{active} en travail · {open} ouvertes",
    "elsewhere.noQueen": "Cette colonie n’a pas de session reine à ouvrir.",
    "health.blocked": "Bloquée",
    "health.needs": "En attente de vous",
    "health.working": "En travail",
    "health.idle": "Inactif",
    "health.closed": "Terminée",
    "health.blockedDetail": "{n} chose(s) à l’arrêt",
    "health.needsDetail": "{n} décision(s) vous reviennent",
    "health.workingDetail": "{n} worker(s) dessus",
    "health.idleDetail": "Personne ne travaille",
    "health.closedDetail": "L’exécution est terminée",
    "chart.progress": "Tâches",
    "states.label": "États des tâches",
    "states.done": "Terminées",
    "states.review": "En revue",
    "states.doing": "En cours",
    "states.todo": "À faire",
    "states.cancelled": "Annulées",
    "spark.label": "Activité",
    "queue.title": "En attente de vous",
    "queue.count": "{n} en attente",
    "queue.clear": "Rien en attente",
    "queue.more": "Voir le rapport entier",
    "queue.files": "{n} fichiers",
    "queue.tests": "{n} tests sur {total} passent",
    "queue.partial": "Partiel : une partie de la tâche est livrée",
    "queue.failedNoReason": "La session s’est terminée sans rapport.",
    "queue.resolve": "Terminé",
    "queue.open": "Ouvrir",
    "queue.kind.question": "question",
    "queue.kind.review": "rapport",
    "queue.kind.blocked": "bloqué",
    "queue.kind.failed": "échoué",
    "task.advice": "Consulter Jev",
    "task.adviceAgain": "Redemander",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "Le modèle de décision n’a pas répondu.",
    "task.adviceNotConfigured": "Aucun modèle de décision configuré. Ajoutez-en un dans les réglages de l’extension.",
    "graph.gifSize": "{n} Ko",
    "graph.gifHint": "Clic droit sur l'image pour l'enregistrer.",
    "graph.gifOpen": "Ouvrir dans un nouvel onglet",
    "tabs.raw": "Brut",
    "raw.file": "Fichier",
    "raw.copy": "Copier",
    "raw.copied": "Copié",
    "raw.copiedClipped": "Les {max} premiers caractères sont copiés ; le reste ne tient pas dans le presse-papiers.",
    "raw.copyFailed": "Copie impossible",
    "raw.size": "{n} caractères",
    "raw.empty": "Aucune donnée enregistrée.",
    "tabs.settings": "Réglages",
    "settings.title": "Réglages",
    "settings.hint": "Facultatif. Évalue un rapport douteux et l’explique ; vous décidez.",
    "settings.source": "Modèle de décision",
    "settings.sourceHint": "Évalue un rapport douteux et l’explique. Vous décidez. Les mêmes fournisseurs que la page de classification d’OpenChamber.",
    "settings.failed": "Impossible d’enregistrer les réglages",
    "questions.freePlaceholder": "Saisissez la réponse",
    "questions.send": "Répondre",
    "questions.untitled": "Une question sans texte",
    "questions.dismiss": "Ignorer",
    "questions.answered": "Répondue",
    "questions.dismissed": "Ignorée",
    "questions.failed": "Impossible de répondre à la question",
    "questions.stale": "Cette session n'attend plus de réponse.",
    "shots.inPost.one": "1 capture",
    "shots.inPost.other": "{n} captures",
    "task.status.todo": "à faire",
    "task.status.doing": "en cours",
    "task.status.review": "en revue",
    "task.status.done": "terminé",
    "task.status.cancelled": "annulé",
    "task.files": "fichiers",
    "task.accept": "Accepter",
    "task.acceptAll": "Accepter tous les couverts",
    "task.bulkCovered": "L'avis a validé les {n} rapports en revue.",
    "toast.acceptedAll": "{n} rapports acceptés.",
    "task.rework": "À reprendre",
    "overview.done": "Exécution terminée",
    "overview.newColony": "Nouvelle colonie",
    "finish.action": "Fermer la colonie",
    "finish.hint": "Retire chaque worker",
    "finish.confirm": "Retirer les workers ?",
    "finish.confirmAction": "Fermer et retirer",
    "finish.summary": "Colonie fermée depuis le panneau.",
    "toast.finished": "Colonie fermée",
    "toast.reset": "Colonie réinitialisée",
    "board.emptyTitle": "Le tableau est vide",
    "board.search": "Rechercher dans le tableau",
    "board.noMatches": "Aucun message correspondant.",
    "board.more": "Voir plus",
    "graph.nest": "Nid",
    "graph.focus": "Focus",
    "graph.focusExit": "Quitter le focus",
    "graph.mentions": "Mentions",
    "graph.even": "Rythme régulier",
    "graph.real": "Temps réel",
    "graph.pacing": "Rythme de relecture",
    "graph.speed": "Vitesse de relecture",
    "graph.live": "En direct",
    "graph.hideInactive": "Masquer les inactifs",
    "graph.expandAll": "Déplier @all",
    "graph.export": "Exporter en GIF",
    "graph.exporting": "Exportation {p}%",
    "graph.exportSaved": "GIF enregistré sous {name}",
    "graph.meta": "{posts} messages sur {span}",
    "graph.noPosts": "Aucun message. Le graphe apparaît quand la colonie démarre.",
    "graph.posts": "messages",
    "graph.postsCount": "{n} messages",
    "graph.groupProgress": "{done}/{total} fait",
    "graph.other": "Autre",
    "graph.coordinator": "Coordination",
    "graph.legendDone": "Tâches terminées",
    "graph.legendSent": "Message envoyé à l’instant",
    "graph.legendWaiting": "En attente de",
    "graph.legendActive": "Actif",
    "graph.legendRetired": "Retiré",
    "graph.replayStart": "Aller au début",
    "graph.replayPrev": "Message précédent",
    "graph.replayPlay": "Lire la relecture",
    "graph.replayPause": "Mettre en pause",
    "graph.replayNext": "Message suivant",
    "graph.replayLive": "Aller au direct",
    "graph.zoomIn": "Zoom avant",
    "graph.zoomOut": "Zoom arrière",
    "graph.fit": "Ajuster le graphe",
    "graph.detailClose": "Fermer les détails",
    "graph.detailPosts": "{n} messages",
    "graph.detailMentions": "{n} mentions",
    "graph.detailLast": "Dernier message",
    "graph.detailOpen": "Ouvrir la conversation",
    "members.noQueen": "Pas encore de reine",
    "members.noWorkers": "Pas encore de workers",
    "members.search": "Rechercher des membres",
    "members.active": "Actifs",
    "members.retired": "Retirés",
    "members.noMatches": "Aucun membre correspondant.",
    "members.role.queen": "reine",
    "members.role.worker": "worker",
    "members.role.verifier": "vérificateur",
    "members.role.monitor": "observateur",
    "composer.placeholder": "Écrire à la colonie…",
    "composer.label": "Message",
    "composer.to": "Destinataire",
    "composer.questionWaiting": "{name} attend une réponse : ouvre la question ci-dessus, un message ici ne la débloque pas.",
    "composer.aWorker": "Un worker",
    "composer.theQueen": "La reine",
    "composer.target.board": "Tableau",
    "composer.target.queen": "Reine",
    "member.status.starting": "démarrage",
    "member.status.working": "en travail",
    "member.status.waiting": "en attente",
    "member.status.stopped": "arrêté",
    "member.status.retired": "retiré",
    "member.status.failed": "échoué",
    "post.kind.post": "message",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Répond au billet #{n} de {who}",
    "post.kind.report": "rapport",
    "post.kind.system": "système",
    "post.kind.error": "erreur",
    "post.kind.permission": "permission",
    "post.from.you": "Vous",
    "post.from.queen": "Reine",
    "post.from.system": "Système",
    "system.queenCreated": "Reine créée pour « {title} »",
    "system.spawned": "Worker @{name} ({role}) {placement} : {task}",
    "system.retired": "@{name} retiré",
    "system.permissionFor": "Permission pour @{name} : {detail}",
    "system.errorFor": "Erreur chez @{name} : {detail}",
    "system.modelFor": "@{name} utilise maintenant {model}",
    "system.planSet": "Plan : {summary}",
    "system.doneSummary": "Terminé : {summary}",
    "system.reviewAccepted": "{id} acceptée.",
    "system.reviewRework": "{id} renvoyée pour reprise.",
    "system.reviewReworkNote": "{id} renvoyée pour reprise : {note}.",
    "system.startAck": "Démarrage de la colonie confirmé",
    "system.sharedCheckout": "dans le checkout partagé",
    "system.inPath": "dans {path}",
    "statusSection.live": "En direct",
    "statusSection.idle": "Inactif",
    "statusSection.queen": "La reine",
    "waiting.compose": "Créer une colonie pour ",
    "waiting.failed": "Impossible d’ouvrir un chat.",
    "statusSection.starting": "Démarrage de Colony…",
    "statusSection.empty": "Pas de colonie",
    "statusSection.title.error": "Colony indisponible",
    "statusSection.lastPost": "#{seq} {from} : {text}",
    "plan.status.todo": "En attente",
    "plan.status.doing": "En cours",
    "plan.status.done": "Terminé",
    "plan.status.blocked": "Bloqué",
    "error.hostTimeout": "OpenChamber n’a pas répondu à temps. Réessayez.",
    "error.noService": "Le service Colony démarre. Réessayez dans un instant.",
    "pluginInactive.title": "Le plugin Colony ne tourne pas",
    "pluginInactive.body": "Cette extension fonctionne via un plugin dans OpenCode, et cet OpenCode ne l'a pas chargé. Sans lui, la colonie ne peut pas démarrer, et attendre n'y changera rien.",
    "pluginInactive.fix": "Ouvrez Réglages → Extensions : la carte Colony indique de quel cas il s'agit et propose la solution, Ajouter à la configuration globale.",
    "error.notGranted": "Approuvez les droits de l’extension dans Réglages → Extensions.",
    "error.hostUnavailable": "Le panneau a perdu la connexion à l’hôte.",
    "error.serviceFailed": "Le service Colony a échoué. Vérifiez l’extension et ses journaux.",
    "error.colonyClosed": "La dernière colonie de ce projet est close. Réinitialisez-la pour en démarrer une autre.",
    "error.generic": "Un problème est survenu : {message}",
    "error.sessionGone": "Cette session n'existe plus.",
    "error.tasksOpen": "Ferme la colonie après que ses {n} tâche(s) ouverte(s) ont été rapportées, revues ou annulées.",
    "error.tasksOpenUnknown": "Ferme la colonie après que ses tâches ouvertes ont été rapportées, revues ou annulées.",
    "error.renderFailed": "Le panneau n'a pas pu se dessiner : {message}",
    "toast.retired": "@{name} retiré",
    "retire.undo": "Annuler le retrait",
    "toast.unretired": "@{name} est de retour.",
    "toast.unretiredPartial": "@{name} est de retour ; non restauré : {lost}.",
    "toast.unretireFailed": "@{name} n'a pas pu être restauré. La session a disparu.",
    "retire.confirm": "Retirer @{name} ? Sa tâche ouverte sera annulée.",
    "retire.confirmAction": "Retirer",
    "toast.openFailed": "Ouvrez la reine depuis Membres.",
    "graph.expandAllEmpty": "Aucun message ne mentionne encore @all, il n'y a donc rien à déployer.",
    "graph.expandAllHint": "Dessine chaque diffusion comme un lien vers chaque membre, sans nœud @all.",
    "graph.replay": "Lecture",
    "graph.replayHint": "Comment le graphe rejoue l'activité enregistrée. Réglé une fois et rarement modifié.",
    "language.failed": "La langue n'a pas pu être enregistrée.",
    "language.hint": "La langue dans laquelle la reine et les ouvriers écrivent. Les identifiants de tâche, les états et les clés JSON restent en anglais.",
    "language.title": "Langue de la colonie",
    "models.change": "Changer",
    "models.choose": "Choisir",
    "models.inherited": "Hérité d'OpenChamber",
    "models.inheritedFrom": "Par défaut dans OpenChamber",
    "settings.adviseReports": "Conseiller sur les rapports douteux",
    "settings.check": "Vérifier à nouveau",
    "settings.statusFailed": "Ne fonctionne pas : {error}",
    "settings.statusModelUnknown": "modèle inconnu",
    "settings.statusNoKey": "Aucun identifiant trouvé pour cette source.",
    "settings.statusReady": "Fonctionne · {model}",
    "settings.viaOpenChamber": "via OpenChamber · {source}",
    "shots.hint": "Étapes qu'un ouvrier a montrées avec « Screenshot: chemin | ce qui a changé » sur sa propre ligne.",
    "task.reason.complete": "la tâche est couverte et la preuve est là",
    "task.reason.failing": "un test ou une vérification a échoué",
    "task.reason.missing": "une partie de la tâche n'est pas traitée",
    "task.reason.unclear": "le rapport en dit trop peu pour juger",
    "task.reason.unverified": "le travail est peut-être fait, mais rien ne le prouve",
    "task.verdict.accept": "accepter",
    "task.verdict.rework": "retravailler",
    "task.verdict.unsure": "pas sûr"
  };

  // shared/locales/nl.ts
  var nl = {
    "brand.title": "Colony",
    "brand.project": "Project",
    "brand.noColony": "Nog geen kolonie",
    "brand.noActivity": "Geen activiteit",
    "status.starting": "Starten",
    "status.pluginInactive": "Plugin draait niet",
    "status.active": "Actief",
    "status.done": "Klaar",
    "status.idle": "Inactief",
    "status.error": "Fout",
    "counts.active": "{n} actief",
    "counts.posts": "{n} berichten",
    "metrics.active": "actief",
    "metrics.waiting": "wachtend",
    "metrics.posts": "berichten",
    "usage.cached": "uit cache",
    "usage.tokens": "{n} invoer · {pct}% {cached}",
    "usage.hint": "Wat deze run kostte. Cache-hits worden goedkoper gefactureerd.",
    "usage.lifetime": "sinds het begin van de sessie",
    "usage.lifetimeHint": "Deze kolonie startte voordat uitgaven per kolonie werden gemeten, dus dit zijn de totalen van de hele sessie, niet van de kolonie.",
    "models.searchPlaceholder": "Provider of model zoeken",
    "models.anyProvider": "Elke provider",
    "models.provider": "Provider",
    "models.searchProvider": "Providers zoeken",
    "models.noMatches": "Niets gevonden",
    "models.hasEffort": "inspanning",
    "models.selected": "gekozen",
    "models.title": "Modellen",
    "models.subtitle": "Waar koningin en workers op draaien. Opgeslagen in .openchamber/colony.json, zodat een kloon meteen klaar is.",
    "models.queen": "Koningin",
    "models.workers": "Workers",
    "models.effort": "Redeneerinspanning",
    "models.effortDefault": "Overgenomen van OpenChamber",
    "models.queenHint": "De koningin plant, delegeert en controleert. Diepte loont hier.",
    "models.workersHint": "Workers doen de wijzigingen. Een goedkoper model volstaat meestal.",
    "models.save": "Modellen opslaan",
    "models.saved": "Modelkeuze opgeslagen voor dit project",
    "actions.openQueen": "Koningin openen",
    "actions.send": "Verzenden",
    "composer.sendHint": "Verzenden · Ctrl of Cmd + Enter",
    "questions.sendHint": "Dit antwoord verzenden · Ctrl of Cmd + Shift + Enter",
    "actions.retire": "Stoppen",
    "actions.close": "Sluiten",
    "actions.dismiss": "Negeren",
    "actions.retry": "Opnieuw",
    "actions.cancel": "Annuleren",
    "tabs.overview": "Overzicht",
    "tabs.board": "Bord",
    "tabs.members": "Leden",
    "tabs.graph": "Grafiek",
    "empty.title": "Nog geen kolonie",
    "starting.title": "Kolonie wordt geladen",
    "starting.body": "Het paneel vraagt het aan de dienst. Bij een koude start duurt dat even.",
    "empty.body": "Een koninginssessie coördineert workersessies op één bord. Workers krijgen hun eigen worktree als het project een git-repository is.",
    "empty.about": "Over de kolonie",
    "overview.noGoal": "Nog geen doel",
    "overview.running": "Actief",
    "overview.progress": "{done} van {total} taken klaar",
    "overview.plan": "Plan",
    "overview.noPlan": "Nog geen plan",
    "overview.recent": "Laatste berichten",
    "overview.noPosts": "Nog geen berichten",
    "overview.run": "Run beëindigen",
    "overview.tasks": "Taken",
    "shots.title": "Schermafbeeldingen",
    "shots.image": "Schermafbeelding",
    "shots.missing": "Kan niet tonen",
    "shots.untitled": "Schermafbeelding",
    "empty.cta": "Vraag een kolonie in de chat en die start hier.",
    "empty.tab.board": "Het bord is waar de kolonie praat: berichten, rapporten, vragen en reviews, op één regel. Het vult zich zodra een run start.",
    "empty.tab.members": "Elk lid van de run verschijnt hier: de koningin, elke worker, wie werkt en wie wacht, met het model van elk.",
    "empty.tab.graph": "Het nest tekent de run terwijl hij gebeurt: kamers voor elk stuk werk, wie wie noemt, en een replay om doorheen te scrubben.",
    "empty.tab.raw": "De exacte staat die de plugin vasthoudt, als JSON, voor wanneer het paneel en de kolonie het oneens zijn over wat er gebeurde.",
    "empty.ctaHint": "Een kolonie noemen koppelt de sessie waarin je schrijft. Er is geen tweede sessie om te openen.",
    "elsewhere.title": "Elders actief",
    "elsewhere.hint": "Kolonies in andere mappen op deze machine: een worktree, een kloon, een sandbox. Er één openen verplaatst het paneel daarheen.",
    "elsewhere.state.active": "actief",
    "elsewhere.state.done": "gesloten",
    "elsewhere.metrics": "{active} aan het werk · {open} open",
    "elsewhere.noQueen": "Die kolonie heeft geen koninginssessie om te openen.",
    "health.blocked": "Geblokkeerd",
    "health.needs": "Wacht op jou",
    "health.working": "Aan het werk",
    "health.idle": "Inactief",
    "health.closed": "Gesloten",
    "health.blockedDetail": "{n} ding(en) staan stil",
    "health.needsDetail": "{n} beslissing(en) zijn voor jou",
    "health.workingDetail": "{n} worker(s) mee bezig",
    "health.idleDetail": "Niemand werkt",
    "health.closedDetail": "De run is klaar",
    "chart.progress": "Taken",
    "states.label": "Taakstatussen",
    "states.done": "Klaar",
    "states.review": "Controle",
    "states.doing": "Bezig",
    "states.todo": "Te doen",
    "states.cancelled": "Geannuleerd",
    "spark.label": "Activiteit",
    "queue.title": "Wacht op jou",
    "queue.count": "{n} item(s) in wachtrij",
    "queue.clear": "Er wacht niets",
    "queue.more": "Het hele rapport tonen",
    "queue.files": "{n} bestanden",
    "queue.tests": "{n} van {total} tests slagen",
    "queue.partial": "Gedeeltelijk: een deel van de taak geleverd",
    "queue.failedNoReason": "De sessie eindigde zonder rapport.",
    "queue.resolve": "Klaar",
    "queue.open": "Openen",
    "queue.kind.question": "vraag",
    "queue.kind.review": "rapport",
    "queue.kind.blocked": "geblokkeerd",
    "queue.kind.failed": "mislukt",
    "task.advice": "Jev raadplegen",
    "task.adviceAgain": "Opnieuw vragen",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "Het beslismodel gaf geen antwoord.",
    "task.adviceNotConfigured": "Geen beslismodel ingesteld. Voeg er één toe in de extensie-instellingen.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Rechtsklik op de afbeelding om op te slaan.",
    "graph.gifOpen": "Openen in nieuw tabblad",
    "tabs.raw": "Ruw",
    "raw.file": "Bestand",
    "raw.copy": "Kopiëren",
    "raw.copied": "Gekopieerd",
    "raw.copiedClipped": "De eerste {max} tekens gekopieerd; de rest past niet op het klembord.",
    "raw.copyFailed": "Kopiëren mislukt",
    "raw.size": "{n} tekens",
    "raw.empty": "Nog geen gegevens vastgelegd.",
    "tabs.settings": "Instellingen",
    "settings.title": "Instellingen",
    "settings.hint": "Optioneel. Beoordeelt een twijfelachtig rapport en licht toe; jij beslist.",
    "settings.source": "Beslismodel",
    "settings.sourceHint": "Beoordeelt een twijfelachtig rapport en licht toe waarom. Jij beslist. Zelfde providers als de classificatiepagina van OpenChamber.",
    "settings.failed": "Kon de instellingen niet opslaan",
    "questions.freePlaceholder": "Typ het antwoord",
    "questions.send": "Beantwoorden",
    "questions.untitled": "Een vraag zonder tekst",
    "questions.dismiss": "Negeren",
    "questions.answered": "Beantwoord",
    "questions.dismissed": "Genegeerd",
    "questions.failed": "Kon de vraag niet beantwoorden",
    "questions.stale": "Die sessie wacht niet meer op een antwoord.",
    "shots.inPost.one": "1 schermafbeelding",
    "shots.inPost.other": "{n} schermafbeeldingen",
    "task.status.todo": "te doen",
    "task.status.doing": "bezig",
    "task.status.review": "in controle",
    "task.status.done": "klaar",
    "task.status.cancelled": "geannuleerd",
    "task.files": "bestanden",
    "task.accept": "Accepteren",
    "task.acceptAll": "Alle gedekte accepteren",
    "task.bulkCovered": "Het advies keurde alle {n} verslagen in beoordeling goed.",
    "toast.acceptedAll": "{n} verslagen geaccepteerd.",
    "task.rework": "Herzien",
    "overview.done": "Run gesloten",
    "overview.newColony": "Nieuwe kolonie",
    "finish.action": "Kolonie sluiten",
    "finish.hint": "Archiveert elke worker",
    "finish.confirm": "Workers archiveren?",
    "finish.confirmAction": "Sluiten en archiveren",
    "finish.summary": "Kolonie gesloten vanuit het paneel.",
    "toast.finished": "Kolonie gesloten",
    "toast.reset": "Kolonie gereset",
    "board.emptyTitle": "Het bord is leeg",
    "board.search": "Bord doorzoeken",
    "board.noMatches": "Geen berichten gevonden.",
    "board.more": "Meer tonen",
    "graph.nest": "Nest",
    "graph.focus": "Focus",
    "graph.focusExit": "Focus verlaten",
    "graph.mentions": "Vermeldingen",
    "graph.even": "Gelijkmatig tempo",
    "graph.real": "Realtime",
    "graph.pacing": "Afspeeltempo",
    "graph.speed": "Afspeelsnelheid",
    "graph.live": "Live",
    "graph.hideInactive": "Inactieve verbergen",
    "graph.expandAll": "@all uitklappen",
    "graph.export": "GIF exporteren",
    "graph.exporting": "Exporteren {p}%",
    "graph.exportSaved": "GIF opgeslagen als {name}",
    "graph.meta": "{posts} berichten over {span}",
    "graph.noPosts": "Nog geen berichten. De grafiek verschijnt als de kolonie start.",
    "graph.posts": "berichten",
    "graph.postsCount": "{n} berichten",
    "graph.groupProgress": "{done}/{total} klaar",
    "graph.other": "Overig",
    "graph.coordinator": "Coördinator",
    "graph.legendDone": "Taken klaar",
    "graph.legendSent": "Bericht net verzonden",
    "graph.legendWaiting": "Wacht op",
    "graph.legendActive": "Actief",
    "graph.legendRetired": "Gestopt",
    "graph.replayStart": "Naar het begin",
    "graph.replayPrev": "Vorig bericht",
    "graph.replayPlay": "Replay afspelen",
    "graph.replayPause": "Replay pauzeren",
    "graph.replayNext": "Volgend bericht",
    "graph.replayLive": "Naar live",
    "graph.zoomIn": "Inzoomen",
    "graph.zoomOut": "Uitzoomen",
    "graph.fit": "Grafiek passen",
    "graph.detailClose": "Details sluiten",
    "graph.detailPosts": "{n} berichten",
    "graph.detailMentions": "{n} vermeldingen",
    "graph.detailLast": "Laatste bericht",
    "graph.detailOpen": "Gesprek openen",
    "members.noQueen": "Nog geen koningin",
    "members.noWorkers": "Nog geen workers",
    "members.search": "Leden zoeken",
    "members.active": "Actief",
    "members.retired": "Gestopt",
    "members.noMatches": "Geen leden gevonden.",
    "members.role.queen": "koningin",
    "members.role.worker": "worker",
    "members.role.verifier": "controleur",
    "members.role.monitor": "waarnemer",
    "composer.placeholder": "Bericht aan de kolonie…",
    "composer.label": "Bericht",
    "composer.to": "Ontvanger",
    "composer.questionWaiting": "{name} wacht op een antwoord: open de vraag hierboven, een bericht hier lost niets op.",
    "composer.aWorker": "Een worker",
    "composer.theQueen": "De koningin",
    "composer.target.board": "Bord",
    "composer.target.queen": "Koningin",
    "member.status.starting": "starten",
    "member.status.working": "werkt",
    "member.status.waiting": "wacht",
    "member.status.stopped": "gestopt",
    "member.status.retired": "gestopt",
    "member.status.failed": "mislukt",
    "post.kind.post": "bericht",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Antwoordt op bericht #{n} van {who}",
    "post.kind.report": "rapport",
    "post.kind.system": "systeem",
    "post.kind.error": "fout",
    "post.kind.permission": "machtiging",
    "post.from.you": "Jij",
    "post.from.queen": "Koningin",
    "post.from.system": "Systeem",
    "system.queenCreated": "Koningin aangemaakt voor “{title}”",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} gestopt",
    "system.permissionFor": "Machtiging voor @{name}: {detail}",
    "system.errorFor": "Fout bij @{name}: {detail}",
    "system.modelFor": "@{name} gebruikt nu {model}",
    "system.planSet": "Plan: {summary}",
    "system.doneSummary": "Klaar: {summary}",
    "system.reviewAccepted": "{id} geaccepteerd.",
    "system.reviewRework": "{id} teruggestuurd voor herwerk.",
    "system.reviewReworkNote": "{id} teruggestuurd voor herwerk: {note}.",
    "system.startAck": "Koloniestart bevestigd",
    "system.sharedCheckout": "in de gedeelde checkout",
    "system.inPath": "in {path}",
    "statusSection.live": "Live",
    "statusSection.idle": "Inactief",
    "statusSection.queen": "De koningin",
    "waiting.compose": "Maak een kolonie voor ",
    "waiting.failed": "Kon geen chat openen.",
    "statusSection.starting": "Colony starten…",
    "statusSection.empty": "Geen kolonie",
    "statusSection.title.error": "Colony niet beschikbaar",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Openstaand",
    "plan.status.doing": "Bezig",
    "plan.status.done": "Klaar",
    "plan.status.blocked": "Geblokkeerd",
    "error.hostTimeout": "OpenChamber antwoordde niet op tijd. Probeer opnieuw.",
    "error.noService": "De colony-dienst start. Probeer het zo meteen opnieuw.",
    "pluginInactive.title": "De Colony-plugin draait niet",
    "pluginInactive.body": "Deze extensie werkt via een plugin in OpenCode, en die OpenCode heeft hem niet geladen. Zonder plugin kan de kolonie niet starten, en wachten verandert dat niet.",
    "pluginInactive.fix": "Open Instellingen → Extensies: de Colony-kaart zegt welk geval dit is en biedt de oplossing, Toevoegen aan globale configuratie.",
    "error.notGranted": "Keur de extensiemachtigingen goed in Instellingen → Extensies.",
    "error.hostUnavailable": "Het paneel verloor de verbinding met de host.",
    "error.serviceFailed": "De colony-dienst is mislukt. Controleer de extensie en de logboeken.",
    "error.colonyClosed": "De laatste kolonie van dit project is gesloten. Zet die terug om een nieuwe te starten.",
    "error.generic": "Er ging iets mis: {message}",
    "error.sessionGone": "Die sessie bestaat niet meer.",
    "error.tasksOpen": "Sluit de kolonie nadat de {n} open taak/taken zijn gemeld, beoordeeld of geannuleerd.",
    "error.tasksOpenUnknown": "Sluit de kolonie nadat de open taken zijn gemeld, beoordeeld of geannuleerd.",
    "error.renderFailed": "Het paneel kon niet tekenen: {message}",
    "toast.retired": "@{name} gestopt",
    "retire.undo": "Uit dienst nemen ongedaan maken",
    "toast.unretired": "@{name} is terug.",
    "toast.unretiredPartial": "@{name} is terug; niet hersteld: {lost}.",
    "toast.unretireFailed": "@{name} kon niet worden hersteld. De sessie is weg.",
    "retire.confirm": "@{name} uit dienst nemen? De open taak wordt geannuleerd.",
    "retire.confirmAction": "Uit dienst nemen",
    "toast.openFailed": "Open de koningin via Leden.",
    "graph.expandAllEmpty": "Nog geen bericht noemt @all, dus er valt niets uit te klappen.",
    "graph.expandAllHint": "Tekent elke uitzending als een link naar elk lid, zonder @all-knooppunt.",
    "graph.replay": "Afspelen",
    "graph.replayHint": "Hoe de grafiek opgenomen activiteit afspeelt. Eén keer ingesteld en zelden gewijzigd.",
    "language.failed": "De taal kon niet worden opgeslagen.",
    "language.hint": "De taal waarin de koningin en werkers schrijven. Taak-id's, statussen en JSON-sleutels blijven Engels.",
    "language.title": "Taal van de kolonie",
    "models.change": "Wijzigen",
    "models.choose": "Kiezen",
    "models.inherited": "Geërfd van OpenChamber",
    "models.inheritedFrom": "Standaard van OpenChamber",
    "settings.adviseReports": "Advies bij twijfelachtige rapporten",
    "settings.check": "Opnieuw controleren",
    "settings.statusFailed": "Werkt niet: {error}",
    "settings.statusModelUnknown": "onbekend model",
    "settings.statusNoKey": "Geen inloggegevens gevonden voor deze bron.",
    "settings.statusReady": "Werkt · {model}",
    "settings.viaOpenChamber": "via OpenChamber · {source}",
    "shots.hint": 'Stappen die een werker toonde met "Screenshot: pad | wat er veranderde" op een eigen regel.',
    "task.reason.complete": "de taak is gedekt en het bewijs is er",
    "task.reason.failing": "een test of controle is mislukt",
    "task.reason.missing": "een deel van de taak is niet behandeld",
    "task.reason.unclear": "het rapport zegt te weinig om te beoordelen",
    "task.reason.unverified": "het werk is misschien gedaan, maar niets bewijst het",
    "task.verdict.accept": "accepteren",
    "task.verdict.rework": "herwerken",
    "task.verdict.unsure": "niet zeker"
  };

  // shared/locales/pt-BR.ts
  var ptBR = {
    "brand.title": "Colony",
    "brand.project": "Projeto",
    "brand.noColony": "Ainda sem colônia",
    "brand.noActivity": "Sem atividade",
    "status.starting": "Iniciando",
    "status.pluginInactive": "Plugin parado",
    "status.active": "Ativo",
    "status.done": "Concluído",
    "status.idle": "Ocioso",
    "status.error": "Erro",
    "counts.active": "{n} ativo(s)",
    "counts.posts": "{n} publicações",
    "metrics.active": "ativo",
    "metrics.waiting": "aguardando",
    "metrics.posts": "publicações",
    "usage.cached": "do cache",
    "usage.tokens": "{n} de entrada · {pct}% {cached}",
    "usage.hint": "O que esta execução custou. Acertos de cache saem mais baratos.",
    "usage.lifetime": "desde o início da sessão",
    "usage.lifetimeHint": "Esta colônia começou antes de o gasto ser medido por colônia, então são os totais da sessão inteira, não os da colônia.",
    "models.searchPlaceholder": "Buscar provedor ou modelo",
    "models.anyProvider": "Qualquer provedor",
    "models.provider": "Provedor",
    "models.searchProvider": "Buscar provedores",
    "models.noMatches": "Nada encontrado",
    "models.hasEffort": "esforço",
    "models.selected": "escolhido",
    "models.title": "Modelos",
    "models.subtitle": "O que a rainha e os workers usam. Salvo em .openchamber/colony.json, para um clone já iniciar configurado.",
    "models.queen": "Rainha",
    "models.workers": "Workers",
    "models.effort": "Esforço de raciocínio",
    "models.effortDefault": "Herdado do OpenChamber",
    "models.queenHint": "A rainha planeja, delega e revisa. Profundidade vale a pena aqui.",
    "models.workersHint": "Os workers fazem as edições. Um modelo mais barato costuma bastar.",
    "models.save": "Salvar modelos",
    "models.saved": "Escolha de modelo salva para este projeto",
    "actions.openQueen": "Abrir rainha",
    "actions.send": "Enviar",
    "composer.sendHint": "Enviar · Ctrl ou Cmd + Enter",
    "questions.sendHint": "Enviar esta resposta · Ctrl ou Cmd + Shift + Enter",
    "actions.retire": "Aposentar",
    "actions.close": "Fechar",
    "actions.dismiss": "Dispensar",
    "actions.retry": "Tentar de novo",
    "actions.cancel": "Cancelar",
    "tabs.overview": "Visão geral",
    "tabs.board": "Quadro",
    "tabs.members": "Membros",
    "tabs.graph": "Grafo",
    "empty.title": "Ainda sem colônia",
    "starting.title": "Carregando a colônia",
    "starting.body": "O painel está perguntando ao serviço. Numa partida fria leva um instante.",
    "empty.body": "Uma sessão de rainha coordena as sessões dos workers em um só quadro. Workers recebem seu próprio worktree quando o projeto é um repositório git.",
    "empty.about": "Sobre a colônia",
    "overview.noGoal": "Ainda sem objetivo",
    "overview.running": "Em execução",
    "overview.progress": "{done} de {total} tarefas concluídas",
    "overview.plan": "Plano",
    "overview.noPlan": "Ainda sem plano",
    "overview.recent": "Últimas publicações",
    "overview.noPosts": "Ainda sem publicações",
    "overview.run": "Encerrar execução",
    "overview.tasks": "Tarefas",
    "shots.title": "Capturas de tela",
    "shots.image": "Captura de tela",
    "shots.missing": "Não é possível mostrar",
    "shots.untitled": "Captura de tela",
    "empty.cta": "Peça uma colônia no chat e ela começa aqui.",
    "empty.tab.board": "O tabuleiro é onde a colônia fala: posts, relatórios, perguntas e revisões, em uma linha. Ele se enche assim que uma colônia começa.",
    "empty.tab.members": "Cada membro da colônia aparece aqui: a rainha, cada worker, quem trabalha e quem espera, com o modelo de cada um.",
    "empty.tab.graph": "O formigueiro desenha a colônia enquanto acontece: câmaras para cada trabalho, quem menciona quem, e uma repetição para percorrer.",
    "empty.tab.raw": "O estado exato que o plugin guarda, em JSON, para quando o painel e a colônia discordam sobre o que aconteceu.",
    "empty.ctaHint": "Mencionar uma colônia vincula a sessão em que você escreve. Não há uma segunda sessão para abrir.",
    "elsewhere.title": "Em execução em outro lugar",
    "elsewhere.hint": "Colônias em outros diretórios desta máquina: um worktree, um clone, um sandbox. Abrir uma move o painel para lá.",
    "elsewhere.state.active": "ativa",
    "elsewhere.state.done": "encerrada",
    "elsewhere.metrics": "{active} trabalhando · {open} aberta(s)",
    "elsewhere.noQueen": "Essa colônia não tem sessão de rainha para abrir.",
    "health.blocked": "Bloqueada",
    "health.needs": "Esperando por você",
    "health.working": "Trabalhando",
    "health.idle": "Ociosa",
    "health.closed": "Encerrada",
    "health.blockedDetail": "{n} coisa(s) parada(s)",
    "health.needsDetail": "{n} decisão(ões) são suas",
    "health.workingDetail": "{n} worker(s) nisso",
    "health.idleDetail": "Ninguém está trabalhando",
    "health.closedDetail": "A execução terminou",
    "chart.progress": "Tarefas",
    "states.label": "Estados das tarefas",
    "states.done": "Concluída",
    "states.review": "Em revisão",
    "states.doing": "Em andamento",
    "states.todo": "A fazer",
    "states.cancelled": "Cancelada",
    "spark.label": "Atividade",
    "queue.title": "Esperando por você",
    "queue.count": "{n} item(ns) aguardando",
    "queue.clear": "Nada aguardando",
    "queue.more": "Ver o relatório inteiro",
    "queue.files": "{n} arquivos",
    "queue.tests": "{n} de {total} testes passam",
    "queue.partial": "Parcial: parte da tarefa entregue",
    "queue.failedNoReason": "A sessão terminou sem relatório.",
    "queue.resolve": "Concluído",
    "queue.open": "Abrir",
    "queue.kind.question": "pergunta",
    "queue.kind.review": "relatório",
    "queue.kind.blocked": "bloqueado",
    "queue.kind.failed": "falhou",
    "task.advice": "Consultar o Jev",
    "task.adviceAgain": "Perguntar de novo",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "O modelo de decisão não respondeu.",
    "task.adviceNotConfigured": "Nenhum modelo de decisão configurado. Adicione um nas configurações da extensão.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Clique com o botão direito para salvar.",
    "graph.gifOpen": "Abrir em nova aba",
    "tabs.raw": "Bruto",
    "raw.file": "Arquivo",
    "raw.copy": "Copiar",
    "raw.copied": "Copiado",
    "raw.copiedClipped": "Copiados os primeiros {max} caracteres; o restante não cabe na área de transferência.",
    "raw.copyFailed": "Não foi possível copiar",
    "raw.size": "{n} caracteres",
    "raw.empty": "Nenhum dado registrado ainda.",
    "tabs.settings": "Configurações",
    "settings.title": "Configurações",
    "settings.hint": "Opcional. Avalia um relatório duvidoso e explica; quem decide é você.",
    "settings.source": "Modelo de decisão",
    "settings.sourceHint": "Avalia um relatório duvidoso e explica o porquê. Você decide. Mesmos provedores da página de Classificação do OpenChamber.",
    "settings.failed": "Não foi possível salvar as configurações",
    "questions.freePlaceholder": "Digite a resposta",
    "questions.send": "Responder",
    "questions.untitled": "Uma pergunta sem texto",
    "questions.dismiss": "Dispensar",
    "questions.answered": "Respondida",
    "questions.dismissed": "Dispensada",
    "questions.failed": "Não foi possível responder à pergunta",
    "questions.stale": "Essa sessão não está mais esperando resposta.",
    "shots.inPost.one": "1 captura de tela",
    "shots.inPost.other": "{n} capturas de tela",
    "task.status.todo": "a fazer",
    "task.status.doing": "em andamento",
    "task.status.review": "em revisão",
    "task.status.done": "concluída",
    "task.status.cancelled": "cancelada",
    "task.files": "arquivos",
    "task.accept": "Aceitar",
    "task.acceptAll": "Aceitar todos os cobertos",
    "task.bulkCovered": "O conselho aprovou todos os {n} relatórios em revisão.",
    "toast.acceptedAll": "{n} relatórios aceitos.",
    "task.rework": "Refazer",
    "overview.done": "Execução encerrada",
    "overview.newColony": "Nova colônia",
    "finish.action": "Encerrar colônia",
    "finish.hint": "Aposenta todos os workers",
    "finish.confirm": "Aposentar os workers?",
    "finish.confirmAction": "Encerrar e aposentar",
    "finish.summary": "Colônia encerrada pelo painel.",
    "toast.finished": "Colônia encerrada",
    "toast.reset": "Colônia reiniciada",
    "board.emptyTitle": "O quadro está vazio",
    "board.search": "Buscar no quadro",
    "board.noMatches": "Nenhuma publicação corresponde.",
    "board.more": "Mostrar mais",
    "graph.nest": "Ninho",
    "graph.focus": "Foco",
    "graph.focusExit": "Sair do foco",
    "graph.mentions": "Menções",
    "graph.even": "Ritmo uniforme",
    "graph.real": "Tempo real",
    "graph.pacing": "Ritmo da reprodução",
    "graph.speed": "Velocidade da reprodução",
    "graph.live": "Ao vivo",
    "graph.hideInactive": "Ocultar inativos",
    "graph.expandAll": "Expandir @all",
    "graph.export": "Exportar GIF",
    "graph.exporting": "Exportando {p}%",
    "graph.exportSaved": "GIF salvo como {name}",
    "graph.meta": "{posts} publicações em {span}",
    "graph.noPosts": "Ainda sem publicações. O grafo aparece quando a colônia começa.",
    "graph.posts": "publicações",
    "graph.postsCount": "{n} publicações",
    "graph.groupProgress": "{done}/{total} concluído",
    "graph.other": "Outro",
    "graph.coordinator": "Coordenadora",
    "graph.legendDone": "Tarefas concluídas",
    "graph.legendSent": "Mensagem recém-enviada",
    "graph.legendWaiting": "Aguardando",
    "graph.legendActive": "Ativa",
    "graph.legendRetired": "Aposentada",
    "graph.replayStart": "Ir ao início",
    "graph.replayPrev": "Publicação anterior",
    "graph.replayPlay": "Reproduzir",
    "graph.replayPause": "Pausar",
    "graph.replayNext": "Próxima publicação",
    "graph.replayLive": "Ir ao vivo",
    "graph.zoomIn": "Aproximar",
    "graph.zoomOut": "Afastar",
    "graph.fit": "Ajustar grafo",
    "graph.detailClose": "Fechar detalhes",
    "graph.detailPosts": "{n} publicações",
    "graph.detailMentions": "{n} menções",
    "graph.detailLast": "Última publicação",
    "graph.detailOpen": "Abrir conversa",
    "members.noQueen": "Ainda sem rainha",
    "members.noWorkers": "Ainda sem workers",
    "members.search": "Buscar membros",
    "members.active": "Ativos",
    "members.retired": "Aposentados",
    "members.noMatches": "Nenhum membro corresponde.",
    "members.role.queen": "rainha",
    "members.role.worker": "worker",
    "members.role.verifier": "verificador",
    "members.role.monitor": "observador",
    "composer.placeholder": "Mensagem para a colônia…",
    "composer.label": "Mensagem",
    "composer.to": "Destinatário",
    "composer.questionWaiting": "{name} aguarda uma resposta: abra a pergunta acima, uma mensagem aqui não desbloqueia.",
    "composer.aWorker": "Um worker",
    "composer.theQueen": "A rainha",
    "composer.target.board": "Quadro",
    "composer.target.queen": "Rainha",
    "member.status.starting": "iniciando",
    "member.status.working": "trabalhando",
    "member.status.waiting": "aguardando",
    "member.status.stopped": "parado",
    "member.status.retired": "aposentado",
    "member.status.failed": "falhou",
    "post.kind.post": "publicação",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Responde ao post #{n} de {who}",
    "post.kind.report": "relatório",
    "post.kind.system": "sistema",
    "post.kind.error": "erro",
    "post.kind.permission": "permissão",
    "post.from.you": "Você",
    "post.from.queen": "Rainha",
    "post.from.system": "Sistema",
    "system.queenCreated": "Rainha criada para “{title}”",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} aposentado",
    "system.permissionFor": "Permissão para @{name}: {detail}",
    "system.errorFor": "Erro em @{name}: {detail}",
    "system.modelFor": "@{name} agora usa {model}",
    "system.planSet": "Plano: {summary}",
    "system.doneSummary": "Concluído: {summary}",
    "system.reviewAccepted": "{id} aceita.",
    "system.reviewRework": "{id} devolvida para refazer.",
    "system.reviewReworkNote": "{id} devolvida para refazer: {note}.",
    "system.startAck": "Início da colônia confirmado",
    "system.sharedCheckout": "no checkout compartilhado",
    "system.inPath": "em {path}",
    "statusSection.live": "Ao vivo",
    "statusSection.idle": "Ocioso",
    "statusSection.queen": "A rainha",
    "waiting.compose": "Crie uma colônia para ",
    "waiting.failed": "Não foi possível abrir um chat.",
    "statusSection.starting": "Iniciando a Colony…",
    "statusSection.empty": "Sem colônia",
    "statusSection.title.error": "Colony indisponível",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Pendente",
    "plan.status.doing": "Em andamento",
    "plan.status.done": "Concluído",
    "plan.status.blocked": "Bloqueado",
    "error.hostTimeout": "O OpenChamber não respondeu a tempo. Tente de novo.",
    "error.noService": "O serviço da Colony está iniciando. Tente de novo em instantes.",
    "pluginInactive.title": "O plugin do Colony não está rodando",
    "pluginInactive.body": "Esta extensão funciona com um plugin dentro do OpenCode, e esse OpenCode não o carregou. A colônia não pode iniciar sem ele, e esperar não muda isso.",
    "pluginInactive.fix": "Abra Configurações → Extensões: o cartão do Colony diz qual é o caso e oferece a solução, Adicionar à configuração global.",
    "error.notGranted": "Aprove as capacidades da extensão em Configurações → Extensões.",
    "error.hostUnavailable": "O painel perdeu a conexão com o host.",
    "error.serviceFailed": "O serviço da Colony falhou. Verifique a extensão e os logs.",
    "error.colonyClosed": "A última colônia deste projeto está fechada. Redefina-a para iniciar outra.",
    "error.generic": "Algo deu errado: {message}",
    "error.sessionGone": "Essa sessão não existe mais.",
    "error.tasksOpen": "Feche a colônia depois que suas {n} tarefas abertas forem reportadas, revisadas ou canceladas.",
    "error.tasksOpenUnknown": "Feche a colônia depois que suas tarefas abertas forem reportadas, revisadas ou canceladas.",
    "error.renderFailed": "O painel não pôde ser desenhado: {message}",
    "toast.retired": "@{name} aposentado",
    "retire.undo": "Desfazer retirada",
    "toast.unretired": "@{name} voltou.",
    "toast.unretiredPartial": "@{name} voltou; não restaurado: {lost}.",
    "toast.unretireFailed": "Não foi possível restaurar @{name}. A sessão sumiu.",
    "retire.confirm": "Retirar @{name}? A tarefa aberta será cancelada.",
    "retire.confirmAction": "Retirar",
    "toast.openFailed": "Abra a rainha em Membros.",
    "graph.expandAllEmpty": "Nenhuma mensagem menciona @all ainda, então não há nada para expandir.",
    "graph.expandAllHint": "Desenha cada transmissão como um link para cada membro, sem nó @all.",
    "graph.replay": "Reproduzir",
    "graph.replayHint": "Como o grafo reproduz a atividade gravada. Definido uma vez e raramente alterado.",
    "language.failed": "Não foi possível salvar o idioma.",
    "language.hint": "O idioma em que a rainha e os operários escrevem. IDs de tarefa, estados e chaves JSON continuam em inglês.",
    "language.title": "Idioma da colônia",
    "models.change": "Alterar",
    "models.choose": "Escolher",
    "models.inherited": "Herdado do OpenChamber",
    "models.inheritedFrom": "Padrão do OpenChamber",
    "settings.adviseReports": "Opinar sobre relatórios duvidosos",
    "settings.check": "Verificar de novo",
    "settings.statusFailed": "Não está funcionando: {error}",
    "settings.statusModelUnknown": "modelo desconhecido",
    "settings.statusNoKey": "Nenhuma credencial encontrada para esta origem.",
    "settings.statusReady": "Funcionando · {model}",
    "settings.viaOpenChamber": "via OpenChamber · {source}",
    "shots.hint": 'Passos que um operário mostrou com "Screenshot: caminho | o que mudou" em uma linha própria.',
    "task.reason.complete": "a tarefa está coberta e a evidência está lá",
    "task.reason.failing": "um teste ou verificação falhou",
    "task.reason.missing": "parte da tarefa não foi tratada",
    "task.reason.unclear": "o relatório diz pouco para julgar",
    "task.reason.unverified": "o trabalho pode estar feito, mas nada prova",
    "task.verdict.accept": "aceitar",
    "task.verdict.rework": "refazer",
    "task.verdict.unsure": "não sei"
  };

  // shared/locales/zh-CN.ts
  var zhCN = {
    "brand.title": "Colony",
    "brand.project": "项目",
    "brand.noColony": "还没有蚁群",
    "brand.noActivity": "暂无活动",
    "status.starting": "启动中",
    "status.pluginInactive": "插件未运行",
    "status.active": "进行中",
    "status.done": "已完成",
    "status.idle": "空闲",
    "status.error": "出错",
    "counts.active": "{n} 个进行中",
    "counts.posts": "{n} 条消息",
    "metrics.active": "进行中",
    "metrics.waiting": "等待中",
    "metrics.posts": "消息",
    "usage.cached": "缓存",
    "usage.tokens": "输入 {n} · {pct}% {cached}",
    "usage.hint": "本次运行的花费。缓存命中计费更低。",
    "usage.lifetime": "自会话开始",
    "usage.lifetimeHint": "此殖民地开始于按殖民地计量花费之前，因此这里是整个会话的合计，而不是殖民地自身的。",
    "models.searchPlaceholder": "搜索提供商或模型",
    "models.anyProvider": "任意提供商",
    "models.provider": "提供商",
    "models.searchProvider": "搜索提供商",
    "models.noMatches": "没有匹配项",
    "models.hasEffort": "推理力度",
    "models.selected": "已选择",
    "models.title": "模型",
    "models.subtitle": "蚁后与工蚁运行所用的模型。保存在 .openchamber/colony.json，克隆即可直接使用。",
    "models.queen": "蚁后",
    "models.workers": "工蚁",
    "models.effort": "推理力度",
    "models.effortDefault": "继承自 OpenChamber",
    "models.queenHint": "蚁后负责规划、分派和审查。这里值得用更强的模型。",
    "models.workersHint": "工蚁负责修改代码。通常用更便宜的模型就够了。",
    "models.save": "保存模型",
    "models.saved": "已为该项目保存模型选择",
    "actions.openQueen": "打开蚁后",
    "actions.send": "发送",
    "composer.sendHint": "发送 · Ctrl 或 Cmd + Enter",
    "questions.sendHint": "发送此回答 · Ctrl 或 Cmd + Shift + Enter",
    "actions.retire": "退役",
    "actions.close": "关闭",
    "actions.dismiss": "忽略",
    "actions.retry": "重试",
    "actions.cancel": "取消",
    "tabs.overview": "概览",
    "tabs.board": "看板",
    "tabs.members": "成员",
    "tabs.graph": "图谱",
    "empty.title": "还没有蚁群",
    "starting.title": "正在加载殖民地",
    "starting.body": "面板正在询问服务。冷启动时需要一点时间。",
    "empty.body": "一个蚁后会话在同一块看板上协调工蚁会话。项目是 git 仓库时，工蚁各自拥有独立的 worktree。",
    "empty.about": "关于蚁群",
    "overview.noGoal": "还没有目标",
    "overview.running": "进行中",
    "overview.progress": "已完成 {done}/{total} 个任务",
    "overview.plan": "计划",
    "overview.noPlan": "还没有计划",
    "overview.recent": "最新消息",
    "overview.noPosts": "还没有消息",
    "overview.run": "结束运行",
    "overview.tasks": "任务",
    "shots.title": "截图",
    "shots.image": "截图",
    "shots.missing": "无法显示",
    "shots.untitled": "截图",
    "empty.cta": "在聊天中请求一个蚁群，它就会在这里启动。",
    "empty.tab.board": "看板是殖民地交流的地方：帖子、报告、问题和评审，连成一条时间线。殖民一开始就会填满。",
    "empty.tab.members": "殖民地的每个成员都会出现在这里：女王、每个 worker、谁在工作、谁在等待，以及各自使用的模型。",
    "empty.tab.graph": "蚁巢会随着殖民地进行而绘制：每项工作一个巢室、谁提到了谁，以及可以拖动查看的回放。",
    "empty.tab.raw": "插件持有的确切状态，以 JSON 呈现，用于面板和殖民地对于发生了什么存在分歧的时候。",
    "empty.ctaHint": "提到蚁群会绑定你正在输入的那个会话。没有第二个会话可打开。",
    "elsewhere.title": "其他地方运行中",
    "elsewhere.hint": "本机其他目录中的蚁群：worktree、克隆、沙箱。打开其中一个会把面板移过去。",
    "elsewhere.state.active": "进行中",
    "elsewhere.state.done": "已结束",
    "elsewhere.metrics": "{active} 个工作中 · {open} 个未结",
    "elsewhere.noQueen": "该蚁群没有可打开的蚁后会话。",
    "health.blocked": "已阻塞",
    "health.needs": "等你决定",
    "health.working": "工作中",
    "health.idle": "空闲",
    "health.closed": "已结束",
    "health.blockedDetail": "{n} 件事停滞",
    "health.needsDetail": "{n} 个决定等你拍板",
    "health.workingDetail": "{n} 个工蚁在忙",
    "health.idleDetail": "没有人在工作",
    "health.closedDetail": "本次运行已结束",
    "chart.progress": "任务",
    "states.label": "任务状态",
    "states.done": "完成",
    "states.review": "审查",
    "states.doing": "进行中",
    "states.todo": "待办",
    "states.cancelled": "已取消",
    "spark.label": "活动",
    "queue.title": "等你处理",
    "queue.count": "{n} 项待处理",
    "queue.clear": "没有待办",
    "queue.more": "查看完整报告",
    "queue.files": "{n} 个文件",
    "queue.tests": "{total} 个测试中 {n} 个通过",
    "queue.partial": "部分完成：交付了任务的一部分",
    "queue.failedNoReason": "会话结束时没有报告。",
    "queue.resolve": "完成",
    "queue.open": "打开",
    "queue.kind.question": "问题",
    "queue.kind.review": "报告",
    "queue.kind.blocked": "阻塞",
    "queue.kind.failed": "失败",
    "task.advice": "咨询 Jev",
    "task.adviceAgain": "再问一次",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "决策模型没有给出答案。",
    "task.adviceNotConfigured": "未配置决策模型。可在扩展设置中添加。",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "右键图片可保存。",
    "graph.gifOpen": "在新标签页中打开",
    "tabs.raw": "原始",
    "raw.file": "文件",
    "raw.copy": "复制",
    "raw.copied": "已复制",
    "raw.copiedClipped": "已复制前 {max} 个字符，其余内容放不进剪贴板。",
    "raw.copyFailed": "无法复制",
    "raw.size": "{n} 个字符",
    "raw.empty": "尚未记录数据。",
    "tabs.settings": "设置",
    "settings.title": "设置",
    "settings.hint": "可选。为可疑报告打分并解释，仍由你决定。",
    "settings.source": "决策模型",
    "settings.sourceHint": "为可疑报告打分并解释原因。仍由你决定。与 OpenChamber 的分类页相同的提供商。",
    "settings.failed": "无法保存设置",
    "questions.freePlaceholder": "输入答案",
    "questions.send": "回答",
    "questions.untitled": "没有文字的问题",
    "questions.dismiss": "忽略",
    "questions.answered": "已回答",
    "questions.dismissed": "已忽略",
    "questions.failed": "无法回答该问题",
    "questions.stale": "该会话已不再等待回答。",
    "shots.inPost.one": "1 张截图",
    "shots.inPost.other": "{n} 张截图",
    "task.status.todo": "待办",
    "task.status.doing": "进行中",
    "task.status.review": "审查中",
    "task.status.done": "完成",
    "task.status.cancelled": "已取消",
    "task.files": "文件",
    "task.accept": "接受",
    "task.acceptAll": "接受所有已覆盖项",
    "task.bulkCovered": "建议通过了审核中的 {n} 份报告。",
    "toast.acceptedAll": "已接受 {n} 份报告。",
    "task.rework": "返工",
    "overview.done": "运行已结束",
    "overview.newColony": "新建蚁群",
    "finish.action": "关闭蚁群",
    "finish.hint": "让每个工蚁退役",
    "finish.confirm": "让工蚁退役？",
    "finish.confirmAction": "关闭并退役",
    "finish.summary": "已从面板关闭蚁群。",
    "toast.finished": "蚁群已关闭",
    "toast.reset": "蚁群已重置",
    "board.emptyTitle": "看板是空的",
    "board.search": "搜索看板",
    "board.noMatches": "没有匹配的消息。",
    "board.more": "显示更多",
    "graph.nest": "巢穴",
    "graph.focus": "聚焦",
    "graph.focusExit": "退出聚焦",
    "graph.mentions": "提及",
    "graph.even": "匀速回放",
    "graph.real": "实时",
    "graph.pacing": "回放节奏",
    "graph.speed": "回放速度",
    "graph.live": "实时",
    "graph.hideInactive": "隐藏不活跃",
    "graph.expandAll": "展开 @all",
    "graph.export": "导出 GIF",
    "graph.exporting": "正在导出 {p}%",
    "graph.exportSaved": "GIF 已保存为 {name}",
    "graph.meta": "{span} 内 {posts} 条消息",
    "graph.noPosts": "还没有消息。蚁群启动后图谱才会出现。",
    "graph.posts": "消息",
    "graph.postsCount": "{n} 条消息",
    "graph.groupProgress": "{done}/{total} 完成",
    "graph.other": "其他",
    "graph.coordinator": "协调者",
    "graph.legendDone": "任务完成",
    "graph.legendSent": "刚发出的消息",
    "graph.legendWaiting": "等待中",
    "graph.legendActive": "活跃",
    "graph.legendRetired": "已退役",
    "graph.replayStart": "回到开头",
    "graph.replayPrev": "上一条消息",
    "graph.replayPlay": "播放回放",
    "graph.replayPause": "暂停回放",
    "graph.replayNext": "下一条消息",
    "graph.replayLive": "回到实时",
    "graph.zoomIn": "放大",
    "graph.zoomOut": "缩小",
    "graph.fit": "适应图谱",
    "graph.detailClose": "关闭详情",
    "graph.detailPosts": "{n} 条消息",
    "graph.detailMentions": "{n} 次提及",
    "graph.detailLast": "最后一条消息",
    "graph.detailOpen": "打开对话",
    "members.noQueen": "还没有蚁后",
    "members.noWorkers": "还没有工蚁",
    "members.search": "搜索成员",
    "members.active": "活跃",
    "members.retired": "已退役",
    "members.noMatches": "没有匹配的成员。",
    "members.role.queen": "蚁后",
    "members.role.worker": "工蚁",
    "members.role.verifier": "校验者",
    "members.role.monitor": "观察者",
    "composer.placeholder": "给蚁群发消息…",
    "composer.label": "消息",
    "composer.to": "收件人",
    "composer.questionWaiting": "{name} 正在等待回答：请打开上方的提问，在这里发消息不会解除等待。",
    "composer.aWorker": "一个 worker",
    "composer.theQueen": "女王",
    "composer.target.board": "看板",
    "composer.target.queen": "蚁后",
    "member.status.starting": "启动中",
    "member.status.working": "工作中",
    "member.status.waiting": "等待中",
    "member.status.stopped": "已停止",
    "member.status.retired": "已退役",
    "member.status.failed": "失败",
    "post.kind.post": "消息",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "回复 {who} 的第 {n} 条",
    "post.kind.report": "报告",
    "post.kind.system": "系统",
    "post.kind.error": "错误",
    "post.kind.permission": "权限",
    "post.from.you": "你",
    "post.from.queen": "蚁后",
    "post.from.system": "系统",
    "system.queenCreated": "已为「{title}」创建蚁后",
    "system.spawned": "工蚁 @{name}（{role}）{placement}：{task}",
    "system.retired": "@{name} 已退役",
    "system.permissionFor": "@{name} 的权限：{detail}",
    "system.errorFor": "@{name} 出错：{detail}",
    "system.modelFor": "@{name} 现在使用 {model}",
    "system.planSet": "计划：{summary}",
    "system.doneSummary": "完成：{summary}",
    "system.reviewAccepted": "{id} 已接受。",
    "system.reviewRework": "{id} 已退回重做。",
    "system.reviewReworkNote": "{id} 已退回重做：{note}。",
    "system.startAck": "蚁群启动已确认",
    "system.sharedCheckout": "在共享工作区",
    "system.inPath": "在 {path}",
    "statusSection.live": "实时",
    "statusSection.idle": "空闲",
    "statusSection.queen": "蚁后",
    "waiting.compose": "创建一个蚁群用于 ",
    "waiting.failed": "无法打开聊天。",
    "statusSection.starting": "正在启动 Colony…",
    "statusSection.empty": "没有蚁群",
    "statusSection.title.error": "Colony 不可用",
    "statusSection.lastPost": "#{seq} {from}：{text}",
    "plan.status.todo": "待办",
    "plan.status.doing": "进行中",
    "plan.status.done": "完成",
    "plan.status.blocked": "阻塞",
    "error.hostTimeout": "OpenChamber 未及时响应。请重试。",
    "error.noService": "Colony 服务正在启动。请稍后重试。",
    "pluginInactive.title": "Colony 插件未运行",
    "pluginInactive.body": "此扩展通过 OpenCode 内的插件工作，而该 OpenCode 没有加载它。没有它 Colony 无法启动，等待也不会改变这一点。",
    "pluginInactive.fix": "打开 设置 → 扩展：Colony 卡片会说明属于哪种情况，并提供解决办法——添加到全局配置。",
    "error.notGranted": "请在 设置 → 扩展 中批准扩展能力。",
    "error.hostUnavailable": "面板与宿主的连接已断开。",
    "error.serviceFailed": "Colony 服务出错。请检查扩展及其日志。",
    "error.colonyClosed": "此项目的上一个 Colony 已关闭。重置后才能开始新的。",
    "error.generic": "出了点问题：{message}",
    "error.sessionGone": "该会话已不存在。",
    "error.tasksOpen": "请先报告、审核或取消 {n} 个未完成任务，再关闭殖民地。",
    "error.tasksOpenUnknown": "请先报告、审核或取消未完成任务，再关闭殖民地。",
    "error.renderFailed": "面板无法绘制：{message}",
    "toast.retired": "@{name} 已退役",
    "retire.undo": "撤销退役",
    "toast.unretired": "@{name} 已恢复。",
    "toast.unretiredPartial": "@{name} 已恢复；未还原：{lost}。",
    "toast.unretireFailed": "无法恢复 @{name}。会话已不存在。",
    "retire.confirm": "让 @{name} 退役？其未完成的任务将被取消。",
    "retire.confirmAction": "退役",
    "toast.openFailed": "从「成员」打开蚁后。",
    "graph.expandAllEmpty": "还没有帖子提到 @all，所以没有可展开的内容。",
    "graph.expandAllHint": "把每次广播画成指向每位成员的连线，不设 @all 节点。",
    "graph.replay": "回放",
    "graph.replayHint": "图谱如何回放记录下来的活动。设一次，很少改动。",
    "language.failed": "无法保存语言。",
    "language.hint": "女王和工人书写的语言。任务 id、状态和 JSON 键保持英文。",
    "language.title": "Colony 语言",
    "models.change": "更改",
    "models.choose": "选择",
    "models.inherited": "继承自 OpenChamber",
    "models.inheritedFrom": "OpenChamber 默认",
    "settings.adviseReports": "对存疑的报告给出意见",
    "settings.check": "再次检查",
    "settings.statusFailed": "无法使用：{error}",
    "settings.statusModelUnknown": "未知模型",
    "settings.statusNoKey": "未找到此来源的凭据。",
    "settings.statusReady": "正常 · {model}",
    "settings.viaOpenChamber": "经由 OpenChamber · {source}",
    "shots.hint": "工人用单独一行的“Screenshot: 路径 | 改了什么”展示的步骤。",
    "task.reason.complete": "任务已覆盖，证据齐全",
    "task.reason.failing": "有测试或检查失败",
    "task.reason.missing": "任务有部分未处理",
    "task.reason.unclear": "报告说得不够，无法判断",
    "task.reason.unverified": "工作可能已完成，但无从证明",
    "task.verdict.accept": "接受",
    "task.verdict.rework": "返工",
    "task.verdict.unsure": "不确定"
  };

  // shared/locales/zh-TW.ts
  var zhTW = {
    "brand.title": "Colony",
    "brand.project": "專案",
    "brand.noColony": "尚無蟻群",
    "brand.noActivity": "暫無活動",
    "status.starting": "啟動中",
    "status.pluginInactive": "外掛未執行",
    "status.active": "進行中",
    "status.done": "已完成",
    "status.idle": "閒置",
    "status.error": "發生錯誤",
    "counts.active": "{n} 個進行中",
    "counts.posts": "{n} 則訊息",
    "metrics.active": "進行中",
    "metrics.waiting": "等待中",
    "metrics.posts": "訊息",
    "usage.cached": "快取",
    "usage.tokens": "輸入 {n} · {pct}% {cached}",
    "usage.hint": "本次執行的花費。快取命中計費較低。",
    "usage.lifetime": "自工作階段開始",
    "usage.lifetimeHint": "此殖民地在按殖民地計量花費之前就開始了，因此這裡是整個工作階段的合計，而不是殖民地本身的。",
    "models.searchPlaceholder": "搜尋提供者或模型",
    "models.anyProvider": "任何提供者",
    "models.provider": "提供者",
    "models.searchProvider": "搜尋提供者",
    "models.noMatches": "沒有符合的項目",
    "models.hasEffort": "推理強度",
    "models.selected": "已選擇",
    "models.title": "模型",
    "models.subtitle": "蟻后與工蟻執行所用的模型。儲存在 .openchamber/colony.json，複製即可直接使用。",
    "models.queen": "蟻后",
    "models.workers": "工蟻",
    "models.effort": "推理強度",
    "models.effortDefault": "繼承自 OpenChamber",
    "models.queenHint": "蟻后負責規劃、分派與審查。這裡值得用更強的模型。",
    "models.workersHint": "工蟻負責修改程式碼。通常用較便宜的模型就足夠。",
    "models.save": "儲存模型",
    "models.saved": "已為此專案儲存模型選擇",
    "actions.openQueen": "開啟蟻后",
    "actions.send": "傳送",
    "composer.sendHint": "傳送 · Ctrl 或 Cmd + Enter",
    "questions.sendHint": "傳送此回答 · Ctrl 或 Cmd + Shift + Enter",
    "actions.retire": "退役",
    "actions.close": "關閉",
    "actions.dismiss": "忽略",
    "actions.retry": "重試",
    "actions.cancel": "取消",
    "tabs.overview": "總覽",
    "tabs.board": "看板",
    "tabs.members": "成員",
    "tabs.graph": "圖表",
    "empty.title": "尚無蟻群",
    "starting.title": "正在載入殖民地",
    "starting.body": "面板正在詢問服務。冷啟動時需要一點時間。",
    "empty.body": "一個蟻后工作階段在同一塊看板上協調工蟻工作階段。專案是 git 儲存庫時，工蟻各自擁有獨立的 worktree。",
    "empty.about": "關於蟻群",
    "overview.noGoal": "尚無目標",
    "overview.running": "進行中",
    "overview.progress": "已完成 {done}/{total} 個任務",
    "overview.plan": "計畫",
    "overview.noPlan": "尚無計畫",
    "overview.recent": "最新訊息",
    "overview.noPosts": "尚無訊息",
    "overview.run": "結束執行",
    "overview.tasks": "任務",
    "shots.title": "螢幕截圖",
    "shots.image": "螢幕截圖",
    "shots.missing": "無法顯示",
    "shots.untitled": "螢幕截圖",
    "empty.cta": "在聊天中要求一個蟻群，它就會在這裡啟動。",
    "empty.tab.board": "看板是殖民地交流的地方：貼文、報告、問題和審查，連成一條時間線。殖民一開始就會填滿。",
    "empty.tab.members": "殖民地的每個成員都會出現在這裡：女王、每個 worker、誰在工作、誰在等待，以及各自使用的模型。",
    "empty.tab.graph": "蟻巢會隨著殖民地進行而繪製：每項工作一個巢室、誰提到了誰，以及可以拖動查看的重播。",
    "empty.tab.raw": "外掛持有的確切狀態，以 JSON 呈現，用於面板和殖民地對於發生了什麼存在分歧的時候。",
    "empty.ctaHint": "提到蟻群會綁定你正在輸入的那個工作階段。沒有第二個工作階段可開啟。",
    "elsewhere.title": "其他地方執行中",
    "elsewhere.hint": "本機其他目錄中的蟻群：worktree、複製、沙箱。開啟其中一個會把面板移過去。",
    "elsewhere.state.active": "進行中",
    "elsewhere.state.done": "已結束",
    "elsewhere.metrics": "{active} 個工作中 · {open} 個未結",
    "elsewhere.noQueen": "該蟻群沒有可開啟的蟻后工作階段。",
    "health.blocked": "已阻塞",
    "health.needs": "等你決定",
    "health.working": "工作中",
    "health.idle": "閒置",
    "health.closed": "已結束",
    "health.blockedDetail": "{n} 件事停滯",
    "health.needsDetail": "{n} 個決定等你拍板",
    "health.workingDetail": "{n} 個工蟻在忙",
    "health.idleDetail": "沒有人在工作",
    "health.closedDetail": "本次執行已結束",
    "chart.progress": "任務",
    "states.label": "任務狀態",
    "states.done": "完成",
    "states.review": "審查",
    "states.doing": "進行中",
    "states.todo": "待辦",
    "states.cancelled": "已取消",
    "spark.label": "活動",
    "queue.title": "等你處理",
    "queue.count": "{n} 項待處理",
    "queue.clear": "沒有待辦",
    "queue.more": "查看完整報告",
    "queue.files": "{n} 個檔案",
    "queue.tests": "{total} 個測試中 {n} 個通過",
    "queue.partial": "部分完成：交付了任務的一部分",
    "queue.failedNoReason": "工作階段結束時沒有報告。",
    "queue.resolve": "完成",
    "queue.open": "開啟",
    "queue.kind.question": "問題",
    "queue.kind.review": "報告",
    "queue.kind.blocked": "阻塞",
    "queue.kind.failed": "失敗",
    "task.advice": "諮詢 Jev",
    "task.adviceAgain": "再問一次",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "決策模型沒有給出答案。",
    "task.adviceNotConfigured": "未設定決策模型。可在擴充功能設定中新增。",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "右鍵圖片可儲存。",
    "graph.gifOpen": "在新分頁中開啟",
    "tabs.raw": "原始",
    "raw.file": "檔案",
    "raw.copy": "複製",
    "raw.copied": "已複製",
    "raw.copiedClipped": "已複製前 {max} 個字元，其餘內容放不進剪貼簿。",
    "raw.copyFailed": "無法複製",
    "raw.size": "{n} 個字元",
    "raw.empty": "尚未記錄資料。",
    "tabs.settings": "設定",
    "settings.title": "設定",
    "settings.hint": "選填。為可疑報告評分並解釋，仍由你決定。",
    "settings.source": "決策模型",
    "settings.sourceHint": "為可疑報告評分並解釋原因。仍由你決定。與 OpenChamber 分類頁相同的提供者。",
    "settings.failed": "無法儲存設定",
    "questions.freePlaceholder": "輸入答案",
    "questions.send": "回答",
    "questions.untitled": "沒有文字的問題",
    "questions.dismiss": "忽略",
    "questions.answered": "已回答",
    "questions.dismissed": "已忽略",
    "questions.failed": "無法回答該問題",
    "questions.stale": "該工作階段已不再等待回答。",
    "shots.inPost.one": "1 張螢幕截圖",
    "shots.inPost.other": "{n} 張螢幕截圖",
    "task.status.todo": "待辦",
    "task.status.doing": "進行中",
    "task.status.review": "審查中",
    "task.status.done": "完成",
    "task.status.cancelled": "已取消",
    "task.files": "檔案",
    "task.accept": "接受",
    "task.acceptAll": "接受所有已涵蓋項",
    "task.bulkCovered": "建議通過了審核中的 {n} 份報告。",
    "toast.acceptedAll": "已接受 {n} 份報告。",
    "task.rework": "返工",
    "overview.done": "執行已結束",
    "overview.newColony": "新建蟻群",
    "finish.action": "關閉蟻群",
    "finish.hint": "讓每個工蟻退役",
    "finish.confirm": "讓工蟻退役？",
    "finish.confirmAction": "關閉並退役",
    "finish.summary": "已從面板關閉蟻群。",
    "toast.finished": "蟻群已關閉",
    "toast.reset": "蟻群已重設",
    "board.emptyTitle": "看板是空的",
    "board.search": "搜尋看板",
    "board.noMatches": "沒有符合的訊息。",
    "board.more": "顯示更多",
    "graph.nest": "巢穴",
    "graph.focus": "聚焦",
    "graph.focusExit": "結束聚焦",
    "graph.mentions": "提及",
    "graph.even": "等速回放",
    "graph.real": "即時",
    "graph.pacing": "回放節奏",
    "graph.speed": "回放速度",
    "graph.live": "即時",
    "graph.hideInactive": "隱藏不活躍",
    "graph.expandAll": "展開 @all",
    "graph.export": "匯出 GIF",
    "graph.exporting": "正在匯出 {p}%",
    "graph.exportSaved": "GIF 已儲存為 {name}",
    "graph.meta": "{span} 內 {posts} 則訊息",
    "graph.noPosts": "尚無訊息。蟻群啟動後圖表才會出現。",
    "graph.posts": "訊息",
    "graph.postsCount": "{n} 則訊息",
    "graph.groupProgress": "{done}/{total} 完成",
    "graph.other": "其他",
    "graph.coordinator": "協調者",
    "graph.legendDone": "任務完成",
    "graph.legendSent": "剛建立的訊息",
    "graph.legendWaiting": "等待中",
    "graph.legendActive": "活躍",
    "graph.legendRetired": "已退役",
    "graph.replayStart": "回到開頭",
    "graph.replayPrev": "上一則訊息",
    "graph.replayPlay": "播放回放",
    "graph.replayPause": "暫停回放",
    "graph.replayNext": "下一則訊息",
    "graph.replayLive": "回到即時",
    "graph.zoomIn": "放大",
    "graph.zoomOut": "縮小",
    "graph.fit": "符合圖表",
    "graph.detailClose": "關閉詳情",
    "graph.detailPosts": "{n} 則訊息",
    "graph.detailMentions": "{n} 次提及",
    "graph.detailLast": "最後一則訊息",
    "graph.detailOpen": "開啟對話",
    "members.noQueen": "尚無蟻后",
    "members.noWorkers": "尚無工蟻",
    "members.search": "搜尋成員",
    "members.active": "活躍",
    "members.retired": "已退役",
    "members.noMatches": "沒有符合的成員。",
    "members.role.queen": "蟻后",
    "members.role.worker": "工蟻",
    "members.role.verifier": "驗證者",
    "members.role.monitor": "觀察者",
    "composer.placeholder": "傳訊息給蟻群…",
    "composer.label": "訊息",
    "composer.to": "收件人",
    "composer.questionWaiting": "{name} 正在等待回答：請開啟上方的提問，在這裡發訊息不會解除等待。",
    "composer.aWorker": "一個 worker",
    "composer.theQueen": "女王",
    "composer.target.board": "看板",
    "composer.target.queen": "蟻后",
    "member.status.starting": "啟動中",
    "member.status.working": "工作中",
    "member.status.waiting": "等待中",
    "member.status.stopped": "已停止",
    "member.status.retired": "已退役",
    "member.status.failed": "失敗",
    "post.kind.post": "訊息",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "回覆 {who} 的第 {n} 則",
    "post.kind.report": "報告",
    "post.kind.system": "系統",
    "post.kind.error": "錯誤",
    "post.kind.permission": "權限",
    "post.from.you": "你",
    "post.from.queen": "蟻后",
    "post.from.system": "系統",
    "system.queenCreated": "已為「{title}」建立蟻后",
    "system.spawned": "工蟻 @{name}（{role}）{placement}：{task}",
    "system.retired": "@{name} 已退役",
    "system.permissionFor": "@{name} 的權限：{detail}",
    "system.errorFor": "@{name} 發生錯誤：{detail}",
    "system.modelFor": "@{name} 現在使用 {model}",
    "system.planSet": "計畫：{summary}",
    "system.doneSummary": "完成：{summary}",
    "system.reviewAccepted": "{id} 已接受。",
    "system.reviewRework": "{id} 已退回重做。",
    "system.reviewReworkNote": "{id} 已退回重做：{note}。",
    "system.startAck": "蟻群啟動已確認",
    "system.sharedCheckout": "在共用工作區",
    "system.inPath": "在 {path}",
    "statusSection.live": "即時",
    "statusSection.idle": "閒置",
    "statusSection.queen": "蟻后",
    "waiting.compose": "建立一個蟻群用於 ",
    "waiting.failed": "無法開啟聊天。",
    "statusSection.starting": "正在啟動 Colony…",
    "statusSection.empty": "沒有蟻群",
    "statusSection.title.error": "Colony 無法使用",
    "statusSection.lastPost": "#{seq} {from}：{text}",
    "plan.status.todo": "待辦",
    "plan.status.doing": "進行中",
    "plan.status.done": "完成",
    "plan.status.blocked": "阻塞",
    "error.hostTimeout": "OpenChamber 未及時回應。請重試。",
    "error.noService": "Colony 服務正在啟動。請稍後重試。",
    "pluginInactive.title": "Colony 外掛未執行",
    "pluginInactive.body": "此外掛透過 OpenCode 內的外掛運作，而該 OpenCode 沒有載入它。沒有它 Colony 無法啟動，等待也不會改變這一點。",
    "pluginInactive.fix": "開啟 設定 → 擴充功能：Colony 卡片會說明屬於哪種情況，並提供解決方法——加入全域設定。",
    "error.notGranted": "請在 設定 → 擴充功能 中核准擴充功能權限。",
    "error.hostUnavailable": "面板與主機的連線已中斷。",
    "error.serviceFailed": "Colony 服務發生錯誤。請檢查擴充功能及其記錄。",
    "error.colonyClosed": "此專案的上一個 Colony 已關閉。重設後才能開始新的。",
    "error.generic": "出了點問題：{message}",
    "error.sessionGone": "該工作階段已不存在。",
    "error.tasksOpen": "請先回報、審核或取消 {n} 個未完成任務，再關閉殖民地。",
    "error.tasksOpenUnknown": "請先回報、審核或取消未完成任務，再關閉殖民地。",
    "error.renderFailed": "面板無法繪製：{message}",
    "toast.retired": "@{name} 已退役",
    "retire.undo": "復原退役",
    "toast.unretired": "@{name} 已恢復。",
    "toast.unretiredPartial": "@{name} 已恢復；未還原：{lost}。",
    "toast.unretireFailed": "無法復原 @{name}。工作階段已不存在。",
    "retire.confirm": "讓 @{name} 退役？其未完成的任務將被取消。",
    "retire.confirmAction": "退役",
    "toast.openFailed": "從「成員」開啟蟻后。",
    "graph.expandAllEmpty": "還沒有貼文提到 @all，所以沒有可展開的內容。",
    "graph.expandAllHint": "把每次廣播畫成指向每位成員的連線，不設 @all 節點。",
    "graph.replay": "回放",
    "graph.replayHint": "圖譜如何回放記錄下來的活動。設一次，很少改動。",
    "language.failed": "無法儲存語言。",
    "language.hint": "女王和工人書寫的語言。任務 id、狀態和 JSON 鍵保持英文。",
    "language.title": "Colony 語言",
    "models.change": "變更",
    "models.choose": "選擇",
    "models.inherited": "繼承自 OpenChamber",
    "models.inheritedFrom": "OpenChamber 預設",
    "settings.adviseReports": "對存疑的報告給出意見",
    "settings.check": "再次檢查",
    "settings.statusFailed": "無法使用：{error}",
    "settings.statusModelUnknown": "未知模型",
    "settings.statusNoKey": "找不到此來源的憑證。",
    "settings.statusReady": "正常 · {model}",
    "settings.viaOpenChamber": "經由 OpenChamber · {source}",
    "shots.hint": "工人用單獨一行的「Screenshot: 路徑 | 改了什麼」展示的步驟。",
    "task.reason.complete": "任務已涵蓋，證據齊全",
    "task.reason.failing": "有測試或檢查失敗",
    "task.reason.missing": "任務有部分未處理",
    "task.reason.unclear": "報告說得不夠，無法判斷",
    "task.reason.unverified": "工作可能已完成，但無從證明",
    "task.verdict.accept": "接受",
    "task.verdict.rework": "重做",
    "task.verdict.unsure": "不確定"
  };

  // shared/locales/uk.ts
  var uk = {
    "brand.title": "Colony",
    "brand.project": "Проєкт",
    "brand.noColony": "Ще без колонії",
    "brand.noActivity": "Немає активності",
    "status.starting": "Запуск",
    "status.pluginInactive": "Плагін не працює",
    "status.active": "Активна",
    "status.done": "Готово",
    "status.idle": "Простоює",
    "status.error": "Помилка",
    "counts.active": "{n} активних",
    "counts.posts": "{n} дописів",
    "metrics.active": "активних",
    "metrics.waiting": "очікують",
    "metrics.posts": "дописи",
    "usage.cached": "з кешу",
    "usage.tokens": "{n} на вході · {pct}% {cached}",
    "usage.hint": "Вартість цього запуску. Кеш-попади тарифікуються дешевше.",
    "usage.lifetime": "від початку сесії",
    "usage.lifetimeHint": "Ця колонія почалася до того, як витрати почали міряти на колонію, тож це підсумки всієї сесії, а не самої колонії.",
    "models.searchPlaceholder": "Пошук провайдера або моделі",
    "models.anyProvider": "Будь-який провайдер",
    "models.provider": "Провайдер",
    "models.searchProvider": "Пошук провайдерів",
    "models.noMatches": "Нічого не знайдено",
    "models.hasEffort": "глибина",
    "models.selected": "обрано",
    "models.title": "Моделі",
    "models.subtitle": "На чому працюють матка та робітники. Зберігається в .openchamber/colony.json, тож клон стартує готовим.",
    "models.queen": "Матка",
    "models.workers": "Робітники",
    "models.effort": "Глибина міркування",
    "models.effortDefault": "Успадковується від OpenChamber",
    "models.queenHint": "Матка планує, делегує та перевіряє. Тут варта глибша модель.",
    "models.workersHint": "Робітники вносять зміни. Зазвичай вистачає дешевшої моделі.",
    "models.save": "Зберегти моделі",
    "models.saved": "Вибір моделі збережено для цього проєкту",
    "actions.openQueen": "Відкрити матку",
    "actions.send": "Надіслати",
    "composer.sendHint": "Надіслати · Ctrl або Cmd + Enter",
    "questions.sendHint": "Надіслати цю відповідь · Ctrl або Cmd + Shift + Enter",
    "actions.retire": "Вивести",
    "actions.close": "Закрити",
    "actions.dismiss": "Сховати",
    "actions.retry": "Повторити",
    "actions.cancel": "Скасувати",
    "tabs.overview": "Огляд",
    "tabs.board": "Дошка",
    "tabs.members": "Учасники",
    "tabs.graph": "Граф",
    "empty.title": "Ще без колонії",
    "starting.title": "Завантаження колонії",
    "starting.body": "Панель питає сервіс. На холодному старті це триває мить.",
    "empty.body": "Сесія матки координує сесії робітників на одній дошці. Робітники отримують власний worktree, коли проєкт — git-репозиторій.",
    "empty.about": "Про колонію",
    "overview.noGoal": "Ще без цілі",
    "overview.running": "У роботі",
    "overview.progress": "{done} із {total} завдань готово",
    "overview.plan": "План",
    "overview.noPlan": "Ще без плану",
    "overview.recent": "Останні дописи",
    "overview.noPosts": "Ще без дописів",
    "overview.run": "Завершити запуск",
    "overview.tasks": "Завдання",
    "shots.title": "Скриншоти",
    "shots.image": "Скриншот",
    "shots.missing": "Не вдається показати",
    "shots.untitled": "Скриншот",
    "empty.cta": "Попросіть колонію в чаті — і вона почнеться тут.",
    "empty.tab.board": "Дошка — це місце, де говорить колонія: дописи, звіти, питання й огляди в одному рядку. Вона наповнюється, щойно починається запуск.",
    "empty.tab.members": "Тут з'являється кожен член запуску: королева, кожен воркер, хто працює і хто чекає, з моделлю кожного.",
    "empty.tab.graph": "Гніздо малює запуск у міру того, як він відбувається: камери для кожної роботи, хто кого згадує, і повтор із прокруткою.",
    "empty.tab.raw": "Точний стан, який тримає плагін, у JSON, для випадків, коли панель і колонія розходяться в тому, що сталося.",
    "empty.ctaHint": "Згадка колонії прив’язує сесію, у якій ви пишете. Немає другої сесії для відкриття.",
    "elsewhere.title": "Працює в іншому місці",
    "elsewhere.hint": "Колонії в інших каталогах цієї машини: worktree, клон, пісочниця. Відкриття однієї переміщує туди панель.",
    "elsewhere.state.active": "активна",
    "elsewhere.state.done": "завершена",
    "elsewhere.metrics": "{active} працюють · {open} відкритих",
    "elsewhere.noQueen": "Ця колонія не має сесії матки для відкриття.",
    "health.blocked": "Заблоковано",
    "health.needs": "Чекає на вас",
    "health.working": "Працює",
    "health.idle": "Простоює",
    "health.closed": "Завершено",
    "health.blockedDetail": "{n} речей зупинено",
    "health.needsDetail": "{n} рішень за вами",
    "health.workingDetail": "{n} робітників над цим",
    "health.idleDetail": "Ніхто не працює",
    "health.closedDetail": "Запуск завершено",
    "chart.progress": "Завдання",
    "states.label": "Стани завдань",
    "states.done": "Готово",
    "states.review": "Перевірка",
    "states.doing": "У роботі",
    "states.todo": "До зроблення",
    "states.cancelled": "Скасовано",
    "spark.label": "Активність",
    "queue.title": "Чекає на вас",
    "queue.count": "{n} позицій очікують",
    "queue.clear": "Нічого не очікує",
    "queue.more": "Показати весь звіт",
    "queue.files": "{n} файлів",
    "queue.tests": "{n} з {total} тестів проходять",
    "queue.partial": "Частково: доставлено частину завдання",
    "queue.failedNoReason": "Сесія завершилася без звіту.",
    "queue.resolve": "Готово",
    "queue.open": "Відкрити",
    "queue.kind.question": "запитання",
    "queue.kind.review": "звіт",
    "queue.kind.blocked": "заблоковано",
    "queue.kind.failed": "невдача",
    "task.advice": "Порадитися з Jev",
    "task.adviceAgain": "Запитати ще",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "Модель рішень не відповіла.",
    "task.adviceNotConfigured": "Модель рішень не налаштована. Додайте її в налаштуваннях розширення.",
    "graph.gifSize": "{n} КБ",
    "graph.gifHint": "Клацніть правою кнопкою, щоб зберегти.",
    "graph.gifOpen": "Відкрити в новій вкладці",
    "tabs.raw": "Дані",
    "raw.file": "Файл",
    "raw.copy": "Копіювати",
    "raw.copied": "Скопійовано",
    "raw.copiedClipped": "Скопійовано перші {max} символів; решта не вміщається в буфер обміну.",
    "raw.copyFailed": "Не вдалося скопіювати",
    "raw.size": "{n} символів",
    "raw.empty": "Даних ще не записано.",
    "tabs.settings": "Налаштування",
    "settings.title": "Налаштування",
    "settings.hint": "Необов’язково. Оцінює сумнівний звіт і пояснює; рішення за вами.",
    "settings.source": "Модель рішень",
    "settings.sourceHint": "Оцінює сумнівний звіт і пояснює чому. Рішення за вами. Ті самі провайдери, що й на сторінці класифікації OpenChamber.",
    "settings.failed": "Не вдалося зберегти налаштування",
    "questions.freePlaceholder": "Введіть відповідь",
    "questions.send": "Відповісти",
    "questions.untitled": "Питання без тексту",
    "questions.dismiss": "Сховати",
    "questions.answered": "Відповідено",
    "questions.dismissed": "Сховано",
    "questions.failed": "Не вдалося відповісти на запитання",
    "questions.stale": "Ця сесія вже не чекає на відповідь.",
    "shots.inPost.one": "1 скриншот",
    "shots.inPost.other": "{n} скриншотів",
    "task.status.todo": "до зроблення",
    "task.status.doing": "у роботі",
    "task.status.review": "на перевірці",
    "task.status.done": "готово",
    "task.status.cancelled": "скасовано",
    "task.files": "файли",
    "task.accept": "Прийняти",
    "task.acceptAll": "Прийняти всі охоплені",
    "task.bulkCovered": "Порада схвалила всі {n} звіти на розгляді.",
    "toast.acceptedAll": "Прийнято {n} звітів.",
    "task.rework": "Доопрацювати",
    "overview.done": "Запуск завершено",
    "overview.newColony": "Нова колонія",
    "finish.action": "Закрити колонію",
    "finish.hint": "Виводить кожного робітника",
    "finish.confirm": "Вивести робітників?",
    "finish.confirmAction": "Закрити й вивести",
    "finish.summary": "Колонію закрито з панелі.",
    "toast.finished": "Колонію закрито",
    "toast.reset": "Колонію скинуто",
    "board.emptyTitle": "Дошка порожня",
    "board.search": "Пошук на дошці",
    "board.noMatches": "Немає дописів за запитом.",
    "board.more": "Показати більше",
    "graph.nest": "Гніздо",
    "graph.focus": "Фокус",
    "graph.focusExit": "Вийти з фокусу",
    "graph.mentions": "Згадки",
    "graph.even": "Рівномірний темп",
    "graph.real": "Реальний час",
    "graph.pacing": "Темп відтворення",
    "graph.speed": "Швидкість відтворення",
    "graph.live": "Наживо",
    "graph.hideInactive": "Сховати неактивні",
    "graph.expandAll": "Розгорнути @all",
    "graph.export": "Експортувати GIF",
    "graph.exporting": "Експорт {p}%",
    "graph.exportSaved": "GIF збережено як {name}",
    "graph.meta": "{posts} дописів за {span}",
    "graph.noPosts": "Ще без дописів. Граф з’явиться, коли колонія стартує.",
    "graph.posts": "дописи",
    "graph.postsCount": "{n} дописів",
    "graph.groupProgress": "{done}/{total} готово",
    "graph.other": "Інше",
    "graph.coordinator": "Координатор",
    "graph.legendDone": "Завдання готові",
    "graph.legendSent": "Щойно надіслане повідомлення",
    "graph.legendWaiting": "Чекає на",
    "graph.legendActive": "Активний",
    "graph.legendRetired": "Виведений",
    "graph.replayStart": "На початок",
    "graph.replayPrev": "Попередній допис",
    "graph.replayPlay": "Відтворити",
    "graph.replayPause": "Пауза",
    "graph.replayNext": "Наступний допис",
    "graph.replayLive": "До наживо",
    "graph.zoomIn": "Збільшити",
    "graph.zoomOut": "Зменшити",
    "graph.fit": "Вмістити граф",
    "graph.detailClose": "Закрити деталі",
    "graph.detailPosts": "{n} дописів",
    "graph.detailMentions": "{n} згадок",
    "graph.detailLast": "Останній допис",
    "graph.detailOpen": "Відкрити розмову",
    "members.noQueen": "Ще без матки",
    "members.noWorkers": "Ще без робітників",
    "members.search": "Пошук учасників",
    "members.active": "Активні",
    "members.retired": "Виведені",
    "members.noMatches": "Немає учасників за запитом.",
    "members.role.queen": "матка",
    "members.role.worker": "робітник",
    "members.role.verifier": "верифікатор",
    "members.role.monitor": "спостерігач",
    "composer.placeholder": "Повідомлення колонії…",
    "composer.label": "Повідомлення",
    "composer.to": "Отримувач",
    "composer.questionWaiting": "{name} чекає на відповідь: відкрий питання вище, повідомлення тут його не розблокує.",
    "composer.aWorker": "Воркер",
    "composer.theQueen": "Королева",
    "composer.target.board": "Дошка",
    "composer.target.queen": "Матка",
    "member.status.starting": "запуск",
    "member.status.working": "працює",
    "member.status.waiting": "чекає",
    "member.status.stopped": "зупинено",
    "member.status.retired": "виведений",
    "member.status.failed": "невдача",
    "post.kind.post": "допис",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Відповідь на допис #{n} від {who}",
    "post.kind.report": "звіт",
    "post.kind.system": "система",
    "post.kind.error": "помилка",
    "post.kind.permission": "дозвіл",
    "post.from.you": "Ви",
    "post.from.queen": "Матка",
    "post.from.system": "Система",
    "system.queenCreated": "Створено матку для «{title}»",
    "system.spawned": "Робітник @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} виведено",
    "system.permissionFor": "Дозвіл для @{name}: {detail}",
    "system.errorFor": "Помилка в @{name}: {detail}",
    "system.modelFor": "@{name} тепер використовує {model}",
    "system.planSet": "План: {summary}",
    "system.doneSummary": "Готово: {summary}",
    "system.reviewAccepted": "{id} прийнято.",
    "system.reviewRework": "{id} повернуто на доопрацювання.",
    "system.reviewReworkNote": "{id} повернуто на доопрацювання: {note}.",
    "system.startAck": "Старт колонії підтверджено",
    "system.sharedCheckout": "у спільному checkout",
    "system.inPath": "у {path}",
    "statusSection.live": "Наживо",
    "statusSection.idle": "Простоює",
    "statusSection.queen": "Матка",
    "waiting.compose": "Створити колонію для ",
    "waiting.failed": "Не вдалося відкрити чат.",
    "statusSection.starting": "Запуск Colony…",
    "statusSection.empty": "Немає колонії",
    "statusSection.title.error": "Colony недоступне",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Очікує",
    "plan.status.doing": "У роботі",
    "plan.status.done": "Готово",
    "plan.status.blocked": "Заблоковано",
    "error.hostTimeout": "OpenChamber не відповів вчасно. Спробуйте ще.",
    "error.noService": "Служба Colony запускається. Спробуйте за мить.",
    "pluginInactive.title": "Плагін Colony не працює",
    "pluginInactive.body": "Це розширення працює через плагін усередині OpenCode, і цей OpenCode його не завантажив. Без нього колонія не запуститься, і очікування цього не змінить.",
    "pluginInactive.fix": "Відкрийте Налаштування → Розширення: картка Colony скаже, який це випадок, і запропонує рішення — додати до глобальної конфігурації.",
    "error.notGranted": "Підтвердьте можливості розширення в Налаштування → Розширення.",
    "error.hostUnavailable": "Панель втратила з’єднання з хостом.",
    "error.serviceFailed": "Служба Colony дала збій. Перевірте розширення та його журнали.",
    "error.colonyClosed": "Останню колонію цього проєкту закрито. Скиньте її, щоб почати нову.",
    "error.generic": "Щось пішло не так: {message}",
    "error.sessionGone": "Цієї сесії більше немає.",
    "error.tasksOpen": "Закрий колонію після того, як {n} відкритих завдань буде звітовано, переглянуто або скасовано.",
    "error.tasksOpenUnknown": "Закрий колонію після того, як відкриті завдання буде звітовано, переглянуто або скасовано.",
    "error.renderFailed": "Панель не змогла намалюватися: {message}",
    "toast.retired": "@{name} виведено",
    "retire.undo": "Скасувати виведення",
    "toast.unretired": "@{name} повернувся.",
    "toast.unretiredPartial": "@{name} повернувся; не відновлено: {lost}.",
    "toast.unretireFailed": "Не вдалося відновити @{name}. Сесії більше немає.",
    "retire.confirm": "Вивести @{name}? Відкрите завдання буде скасовано.",
    "retire.confirmAction": "Вивести",
    "toast.openFailed": "Відкрийте матку в розділі Учасники.",
    "graph.expandAllEmpty": "Ще жоден допис не згадує @all, тож розгортати нічого.",
    "graph.expandAllHint": "Малює кожне розсилання як зв'язок до кожного учасника, без вузла @all.",
    "graph.replay": "Відтворення",
    "graph.replayHint": "Як граф відтворює записану активність. Задається раз і рідко змінюється.",
    "language.failed": "Не вдалося зберегти мову.",
    "language.hint": "Мова, якою пишуть королева й робітники. Ідентифікатори завдань, стани та ключі JSON лишаються англійською.",
    "language.title": "Мова колонії",
    "models.change": "Змінити",
    "models.choose": "Вибрати",
    "models.inherited": "Успадковано від OpenChamber",
    "models.inheritedFrom": "Типово в OpenChamber",
    "settings.adviseReports": "Радити щодо сумнівних звітів",
    "settings.check": "Перевірити ще раз",
    "settings.statusFailed": "Не працює: {error}",
    "settings.statusModelUnknown": "невідома модель",
    "settings.statusNoKey": "Не знайдено облікових даних для цього джерела.",
    "settings.statusReady": "Працює · {model}",
    "settings.viaOpenChamber": "через OpenChamber · {source}",
    "shots.hint": "Кроки, які робітник показав рядком «Screenshot: шлях | що змінилося».",
    "task.reason.complete": "завдання охоплено, докази є",
    "task.reason.failing": "тест або перевірка не пройшли",
    "task.reason.missing": "частину завдання не опрацьовано",
    "task.reason.unclear": "звіт каже замало, щоб судити",
    "task.reason.unverified": "роботу, можливо, зроблено, але ніщо це не доводить",
    "task.verdict.accept": "прийняти",
    "task.verdict.rework": "переробити",
    "task.verdict.unsure": "не впевнений"
  };

  // shared/locales/ko.ts
  var ko = {
    "brand.title": "Colony",
    "brand.project": "프로젝트",
    "brand.noColony": "아직 개미집 없음",
    "brand.noActivity": "활동 없음",
    "status.starting": "시작 중",
    "status.pluginInactive": "플러그인 미실행",
    "status.active": "진행 중",
    "status.done": "완료",
    "status.idle": "대기 중",
    "status.error": "오류",
    "counts.active": "{n}개 진행 중",
    "counts.posts": "게시물 {n}개",
    "metrics.active": "진행 중",
    "metrics.waiting": "대기 중",
    "metrics.posts": "게시물",
    "usage.cached": "캐시",
    "usage.tokens": "입력 {n} · {pct}% {cached}",
    "usage.hint": "이번 실행 비용입니다. 캐시 히트는 더 저렴하게 청구됩니다.",
    "usage.lifetime": "세션 시작부터",
    "usage.lifetimeHint": "이 콜로니는 콜로니별 지출을 측정하기 전에 시작되었으므로, 세션 전체의 합계이며 콜로니 자체의 지출이 아닙니다.",
    "models.searchPlaceholder": "제공자 또는 모델 검색",
    "models.anyProvider": "모든 제공자",
    "models.provider": "제공자",
    "models.searchProvider": "제공자 검색",
    "models.noMatches": "일치하는 항목 없음",
    "models.hasEffort": "추론 깊이",
    "models.selected": "선택됨",
    "models.title": "모델",
    "models.subtitle": "여왕과 일개미가 사용할 모델입니다. .openchamber/colony.json에 저장되어 복제본도 바로 시작됩니다.",
    "models.queen": "여왕",
    "models.workers": "일개미",
    "models.effort": "추론 깊이",
    "models.effortDefault": "OpenChamber에서 상속",
    "models.queenHint": "여왕은 계획, 위임, 검토를 맡습니다. 여기에는 깊은 모델이 효과적입니다.",
    "models.workersHint": "일개미가 편집을 수행합니다. 보통 더 저렴한 모델로 충분합니다.",
    "models.save": "모델 저장",
    "models.saved": "이 프로젝트의 모델 선택을 저장했습니다",
    "actions.openQueen": "여왕 열기",
    "actions.send": "보내기",
    "composer.sendHint": "보내기 · Ctrl 또는 Cmd + Enter",
    "questions.sendHint": "이 답변 보내기 · Ctrl 또는 Cmd + Shift + Enter",
    "actions.retire": "은퇴",
    "actions.close": "닫기",
    "actions.dismiss": "닫기",
    "actions.retry": "다시 시도",
    "actions.cancel": "취소",
    "tabs.overview": "개요",
    "tabs.board": "게시판",
    "tabs.members": "구성원",
    "tabs.graph": "그래프",
    "empty.title": "아직 개미집 없음",
    "starting.title": "콜로니 불러오는 중",
    "starting.body": "패널이 서비스에 묻고 있습니다. 콜드 스타트에서는 잠시 걸립니다.",
    "empty.body": "여왕 세션이 하나의 게시판에서 일개미 세션을 조율합니다. 프로젝트가 git 저장소라면 일개미마다 자체 worktree를 받습니다.",
    "empty.about": "개미집 소개",
    "overview.noGoal": "아직 목표 없음",
    "overview.running": "실행 중",
    "overview.progress": "작업 {total}개 중 {done}개 완료",
    "overview.plan": "계획",
    "overview.noPlan": "아직 계획 없음",
    "overview.recent": "최근 게시물",
    "overview.noPosts": "아직 게시물 없음",
    "overview.run": "실행 종료",
    "overview.tasks": "작업",
    "shots.title": "스크린샷",
    "shots.image": "스크린샷",
    "shots.missing": "표시할 수 없음",
    "shots.untitled": "스크린샷",
    "empty.cta": "채팅에서 개미집을 요청하면 여기서 시작됩니다.",
    "empty.tab.board": "보드는 콜로니가 대화하는 곳입니다. 게시물, 보고, 질문, 리뷰가 한 줄로 이어집니다. 콜로니가 시작되면 채워집니다.",
    "empty.tab.members": "콜로니의 모든 멤버가 여기에 나타납니다. 여왕, 각 워커, 누가 작업 중이고 누가 대기 중인지, 그리고 각자의 모델까지.",
    "empty.tab.graph": "둥지는 콜로니가 진행되는 동안 그려집니다. 작업마다 방, 누가 누구를 언급했는지, 그리고 넘겨 볼 수 있는 다시보기까지.",
    "empty.tab.raw": "플러그인이 보유한 정확한 상태를 JSON으로 보여줍니다. 패널과 콜로니가 무슨 일이 있었는지에 대해 어긋날 때 쓰입니다.",
    "empty.ctaHint": "개미집을 언급하면 작성 중인 세션이 연결됩니다. 열릴 다른 세션은 없습니다.",
    "elsewhere.title": "다른 곳에서 실행 중",
    "elsewhere.hint": "이 기기의 다른 디렉터리에 있는 개미집: worktree, 복제본, 샌드박스. 열면 패널이 그쪽으로 이동합니다.",
    "elsewhere.state.active": "진행 중",
    "elsewhere.state.done": "종료됨",
    "elsewhere.metrics": "{active}개 작업 중 · {open}개 미해결",
    "elsewhere.noQueen": "이 개미집에는 열 여왕 세션이 없습니다.",
    "health.blocked": "차단됨",
    "health.needs": "당신의 결정 대기",
    "health.working": "작업 중",
    "health.idle": "대기 중",
    "health.closed": "종료됨",
    "health.blockedDetail": "{n}개가 멈춰 있습니다",
    "health.needsDetail": "{n}개의 결정이 당신에게 있습니다",
    "health.workingDetail": "{n}개 일개미가 작업 중",
    "health.idleDetail": "아무도 작업하지 않습니다",
    "health.closedDetail": "이번 실행이 끝났습니다",
    "chart.progress": "작업",
    "states.label": "작업 상태",
    "states.done": "완료",
    "states.review": "검토",
    "states.doing": "진행 중",
    "states.todo": "할 일",
    "states.cancelled": "취소됨",
    "spark.label": "활동",
    "queue.title": "당신의 결정 대기",
    "queue.count": "{n}개 대기 중",
    "queue.clear": "대기 항목 없음",
    "queue.more": "전체 보고서 보기",
    "queue.files": "파일 {n}개",
    "queue.tests": "테스트 {total}개 중 {n}개 통과",
    "queue.partial": "부분 완료: 작업 일부를 전달했습니다",
    "queue.failedNoReason": "세션이 보고서 없이 종료되었습니다.",
    "queue.resolve": "완료",
    "queue.open": "열기",
    "queue.kind.question": "질문",
    "queue.kind.review": "보고서",
    "queue.kind.blocked": "차단됨",
    "queue.kind.failed": "실패",
    "task.advice": "Jev에 문의",
    "task.adviceAgain": "다시 묻기",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "의사결정 모델이 답하지 않았습니다.",
    "task.adviceNotConfigured": "의사결정 모델이 없습니다. 확장 설정에서 추가하세요.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "이미지를 마우스 오른쪽 버튼으로 클릭해 저장하세요.",
    "graph.gifOpen": "새 탭에서 열기",
    "tabs.raw": "원본",
    "raw.file": "파일",
    "raw.copy": "복사",
    "raw.copied": "복사됨",
    "raw.copiedClipped": "처음 {max}자만 복사했습니다. 나머지는 클립보드에 들어가지 않습니다.",
    "raw.copyFailed": "복사하지 못했습니다",
    "raw.size": "{n}자",
    "raw.empty": "아직 기록된 데이터가 없습니다.",
    "tabs.settings": "설정",
    "settings.title": "설정",
    "settings.hint": "선택 사항. 의심스러운 보고서를 채점하고 설명합니다. 결정은 당신이 합니다.",
    "settings.source": "의사결정 모델",
    "settings.sourceHint": "의심스러운 보고서를 채점하고 이유를 설명합니다. 결정은 당신이 합니다. OpenChamber 분류 페이지와 같은 제공자입니다.",
    "settings.failed": "설정을 저장할 수 없습니다",
    "questions.freePlaceholder": "답변 입력",
    "questions.send": "답변",
    "questions.untitled": "텍스트 없는 질문",
    "questions.dismiss": "닫기",
    "questions.answered": "답변됨",
    "questions.dismissed": "닫힘",
    "questions.failed": "질문에 답변할 수 없습니다",
    "questions.stale": "이 세션은 더 이상 답변을 기다리지 않습니다.",
    "shots.inPost.one": "스크린샷 1장",
    "shots.inPost.other": "스크린샷 {n}장",
    "task.status.todo": "할 일",
    "task.status.doing": "진행 중",
    "task.status.review": "검토 중",
    "task.status.done": "완료",
    "task.status.cancelled": "취소됨",
    "task.files": "파일",
    "task.accept": "수락",
    "task.acceptAll": "포함된 항목 모두 수락",
    "task.bulkCovered": "조언이 검토 중인 보고서 {n}개를 모두 통과시켰습니다.",
    "toast.acceptedAll": "보고서 {n}개를 수락했습니다.",
    "task.rework": "재작업",
    "overview.done": "실행 종료됨",
    "overview.newColony": "새 개미집",
    "finish.action": "개미집 종료",
    "finish.hint": "모든 일개미를 은퇴시킵니다",
    "finish.confirm": "일개미를 은퇴시킬까요?",
    "finish.confirmAction": "종료하고 은퇴",
    "finish.summary": "패널에서 개미집을 종료했습니다.",
    "toast.finished": "개미집을 종료했습니다",
    "toast.reset": "개미집을 초기화했습니다",
    "board.emptyTitle": "게시판이 비어 있습니다",
    "board.search": "게시판 검색",
    "board.noMatches": "일치하는 게시물이 없습니다.",
    "board.more": "더 보기",
    "graph.nest": "둥지",
    "graph.focus": "집중",
    "graph.focusExit": "집중 해제",
    "graph.mentions": "멘션",
    "graph.even": "균일한 속도",
    "graph.real": "실시간",
    "graph.pacing": "재생 속도",
    "graph.speed": "재생 배속",
    "graph.live": "라이브",
    "graph.hideInactive": "비활성 숨기기",
    "graph.expandAll": "@all 펼치기",
    "graph.export": "GIF 내보내기",
    "graph.exporting": "내보내는 중 {p}%",
    "graph.exportSaved": "GIF를 {name}으로 저장했습니다",
    "graph.meta": "{span} 동안 게시물 {posts}개",
    "graph.noPosts": "아직 게시물이 없습니다. 개미집이 시작되면 그래프가 나타납니다.",
    "graph.posts": "게시물",
    "graph.postsCount": "게시물 {n}개",
    "graph.groupProgress": "{done}/{total} 완료",
    "graph.other": "기타",
    "graph.coordinator": "조율자",
    "graph.legendDone": "완료된 작업",
    "graph.legendSent": "방금 보낸 메시지",
    "graph.legendWaiting": "대기 중",
    "graph.legendActive": "활성",
    "graph.legendRetired": "은퇴",
    "graph.replayStart": "처음으로",
    "graph.replayPrev": "이전 게시물",
    "graph.replayPlay": "재생",
    "graph.replayPause": "일시정지",
    "graph.replayNext": "다음 게시물",
    "graph.replayLive": "라이브로",
    "graph.zoomIn": "확대",
    "graph.zoomOut": "축소",
    "graph.fit": "그래프 맞춤",
    "graph.detailClose": "세부 정보 닫기",
    "graph.detailPosts": "게시물 {n}개",
    "graph.detailMentions": "멘션 {n}개",
    "graph.detailLast": "마지막 게시물",
    "graph.detailOpen": "대화 열기",
    "members.noQueen": "아직 여왕 없음",
    "members.noWorkers": "아직 일개미 없음",
    "members.search": "구성원 검색",
    "members.active": "활성",
    "members.retired": "은퇴",
    "members.noMatches": "일치하는 구성원이 없습니다.",
    "members.role.queen": "여왕",
    "members.role.worker": "일개미",
    "members.role.verifier": "검증자",
    "members.role.monitor": "관찰자",
    "composer.placeholder": "개미집에 메시지…",
    "composer.label": "메시지",
    "composer.to": "받는 사람",
    "composer.questionWaiting": "{name} 님이 답변을 기다리고 있습니다. 위의 질문을 여세요. 여기에 글을 써도 풀리지 않습니다.",
    "composer.aWorker": "워커",
    "composer.theQueen": "여왕",
    "composer.target.board": "게시판",
    "composer.target.queen": "여왕",
    "member.status.starting": "시작 중",
    "member.status.working": "작업 중",
    "member.status.waiting": "대기 중",
    "member.status.stopped": "중지됨",
    "member.status.retired": "은퇴",
    "member.status.failed": "실패",
    "post.kind.post": "게시물",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "{who}의 게시물 #{n}에 답장",
    "post.kind.report": "보고서",
    "post.kind.system": "시스템",
    "post.kind.error": "오류",
    "post.kind.permission": "권한",
    "post.from.you": "나",
    "post.from.queen": "여왕",
    "post.from.system": "시스템",
    "system.queenCreated": "“{title}”의 여왕을 만들었습니다",
    "system.spawned": "일개미 @{name}({role}) {placement}: {task}",
    "system.retired": "@{name} 은퇴함",
    "system.permissionFor": "@{name}의 권한: {detail}",
    "system.errorFor": "@{name}의 오류: {detail}",
    "system.modelFor": "@{name}이(가) 이제 {model} 사용",
    "system.planSet": "계획: {summary}",
    "system.doneSummary": "완료: {summary}",
    "system.reviewAccepted": "{id} 승인됨.",
    "system.reviewRework": "{id} 재작업으로 반려됨.",
    "system.reviewReworkNote": "{id} 재작업으로 반려됨: {note}.",
    "system.startAck": "개미집 시작 확인됨",
    "system.sharedCheckout": "공유 체크아웃에서",
    "system.inPath": "{path}에서",
    "statusSection.live": "라이브",
    "statusSection.idle": "대기 중",
    "statusSection.queen": "여왕",
    "waiting.compose": "다음을 위한 개미집 만들기: ",
    "waiting.failed": "채팅을 열 수 없습니다.",
    "statusSection.starting": "Colony 시작 중…",
    "statusSection.empty": "개미집 없음",
    "statusSection.title.error": "Colony를 사용할 수 없습니다",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "보류",
    "plan.status.doing": "진행 중",
    "plan.status.done": "완료",
    "plan.status.blocked": "차단됨",
    "error.hostTimeout": "OpenChamber가 제때 응답하지 않았습니다. 다시 시도하세요.",
    "error.noService": "Colony 서비스를 시작하는 중입니다. 잠시 후 다시 시도하세요.",
    "pluginInactive.title": "Colony 플러그인이 실행 중이 아닙니다",
    "pluginInactive.body": "이 확장은 OpenCode 내부의 플러그인으로 동작하며, 그 OpenCode가 플러그인을 로드하지 않았습니다. 없으면 Colony를 시작할 수 없고, 기다린다고 달라지지 않습니다.",
    "pluginInactive.fix": "설정 → 확장을 여세요. Colony 카드가 어떤 경우인지 알려주고 해결 방법인 전역 설정에 추가를 제공합니다.",
    "error.notGranted": "설정 → 확장에서 확장 기능을 승인하세요.",
    "error.hostUnavailable": "패널이 호스트와의 연결을 잃었습니다.",
    "error.serviceFailed": "Colony 서비스가 실패했습니다. 확장과 로그를 확인하세요.",
    "error.colonyClosed": "이 프로젝트의 마지막 Colony가 종료되었습니다. 새로 시작하려면 초기화하세요.",
    "error.generic": "문제가 발생했습니다: {message}",
    "error.sessionGone": "해당 세션이 더 이상 없습니다.",
    "error.tasksOpen": "진행 중인 작업 {n}개를 보고·검토·취소한 뒤 콜로니를 닫으세요.",
    "error.tasksOpenUnknown": "진행 중인 작업을 보고·검토·취소한 뒤 콜로니를 닫으세요.",
    "error.renderFailed": "패널을 그리지 못했습니다: {message}",
    "toast.retired": "@{name} 은퇴함",
    "retire.undo": "은퇴 취소",
    "toast.unretired": "@{name} 님이 돌아왔습니다.",
    "toast.unretiredPartial": "@{name} 님이 돌아왔습니다. 복구되지 않음: {lost}.",
    "toast.unretireFailed": "@{name} 님을 복구할 수 없습니다. 세션이 사라졌습니다.",
    "retire.confirm": "@{name} 님을 은퇴시키시겠습니까? 진행 중인 작업은 취소됩니다.",
    "retire.confirmAction": "은퇴",
    "toast.openFailed": "구성원에서 여왕을 여세요.",
    "graph.expandAllEmpty": "@all을 언급한 글이 아직 없어 펼칠 것이 없습니다.",
    "graph.expandAllHint": "각 방송을 @all 노드 없이 모든 멤버로 향하는 링크로 그립니다.",
    "graph.replay": "재생",
    "graph.replayHint": "그래프가 기록된 활동을 재생하는 방식입니다. 한 번 정하면 거의 바꾸지 않습니다.",
    "language.failed": "언어를 저장하지 못했습니다.",
    "language.hint": "여왕과 워커가 쓰는 언어입니다. 작업 id, 상태, JSON 키는 영어로 유지됩니다.",
    "language.title": "Colony 언어",
    "models.change": "변경",
    "models.choose": "선택",
    "models.inherited": "OpenChamber에서 상속됨",
    "models.inheritedFrom": "OpenChamber 기본값",
    "settings.adviseReports": "의심스러운 보고서에 조언",
    "settings.check": "다시 확인",
    "settings.statusFailed": "작동하지 않음: {error}",
    "settings.statusModelUnknown": "알 수 없는 모델",
    "settings.statusNoKey": "이 소스의 자격 증명을 찾지 못했습니다.",
    "settings.statusReady": "작동 중 · {model}",
    "settings.viaOpenChamber": "OpenChamber 경유 · {source}",
    "shots.hint": '워커가 "Screenshot: 경로 | 바뀐 것"을 한 줄로 보여 준 단계입니다.',
    "task.reason.complete": "작업이 모두 다뤄졌고 근거가 있습니다",
    "task.reason.failing": "테스트나 검사가 실패했습니다",
    "task.reason.missing": "작업의 일부가 다뤄지지 않았습니다",
    "task.reason.unclear": "보고서가 판단하기에 충분하지 않습니다",
    "task.reason.unverified": "작업은 끝났을 수 있지만 증명이 없습니다",
    "task.verdict.accept": "수락",
    "task.verdict.rework": "재작업",
    "task.verdict.unsure": "잘 모르겠음"
  };

  // shared/locales/pl.ts
  var pl = {
    "brand.title": "Colony",
    "brand.project": "Projekt",
    "brand.noColony": "Jeszcze bez kolonii",
    "brand.noActivity": "Brak aktywności",
    "status.starting": "Uruchamianie",
    "status.pluginInactive": "Wtyczka nie działa",
    "status.active": "Aktywna",
    "status.done": "Gotowe",
    "status.idle": "Bezczynna",
    "status.error": "Błąd",
    "counts.active": "{n} aktywnych",
    "counts.posts": "{n} wpisów",
    "metrics.active": "aktywnych",
    "metrics.waiting": "oczekujących",
    "metrics.posts": "wpisów",
    "usage.cached": "z pamięci podręcznej",
    "usage.tokens": "{n} wejścia · {pct}% {cached}",
    "usage.hint": "Koszt tego uruchomienia. Trafienia w pamięć podręczną są tańsze.",
    "usage.lifetime": "od początku sesji",
    "usage.lifetimeHint": "Ta kolonia zaczęła się, zanim wydatki mierzono per kolonia, więc to sumy całej sesji, a nie samej kolonii.",
    "models.searchPlaceholder": "Szukaj dostawcy lub modelu",
    "models.anyProvider": "Dowolny dostawca",
    "models.provider": "Dostawca",
    "models.searchProvider": "Szukaj dostawców",
    "models.noMatches": "Brak wyników",
    "models.hasEffort": "głębokość",
    "models.selected": "wybrany",
    "models.title": "Modele",
    "models.subtitle": "Na czym pracują królowa i workery. Zapisane w .openchamber/colony.json, więc klon startuje gotowy.",
    "models.queen": "Królowa",
    "models.workers": "Workery",
    "models.effort": "Głębokość rozumowania",
    "models.effortDefault": "Dziedziczone z OpenChamber",
    "models.queenHint": "Królowa planuje, deleguje i sprawdza. Tu opłaca się głębszy model.",
    "models.workersHint": "Workery robią zmiany. Zazwyczaj wystarczy tańszy model.",
    "models.save": "Zapisz modele",
    "models.saved": "Wybór modelu zapisany dla tego projektu",
    "actions.openQueen": "Otwórz królową",
    "actions.send": "Wyślij",
    "composer.sendHint": "Wyślij · Ctrl lub Cmd + Enter",
    "questions.sendHint": "Wyślij tę odpowiedź · Ctrl lub Cmd + Shift + Enter",
    "actions.retire": "Wycofaj",
    "actions.close": "Zamknij",
    "actions.dismiss": "Odrzuć",
    "actions.retry": "Spróbuj ponownie",
    "actions.cancel": "Anuluj",
    "tabs.overview": "Przegląd",
    "tabs.board": "Tablica",
    "tabs.members": "Członkowie",
    "tabs.graph": "Wykres",
    "empty.title": "Jeszcze bez kolonii",
    "starting.title": "Ładowanie kolonii",
    "starting.body": "Panel pyta usługę. Przy zimnym starcie to chwilę trwa.",
    "empty.body": "Sesja królowej koordynuje sesje workerów na jednej tablicy. Workery dostają własny worktree, gdy projekt jest repozytorium git.",
    "empty.about": "O kolonii",
    "overview.noGoal": "Jeszcze bez celu",
    "overview.running": "W toku",
    "overview.progress": "{done} z {total} zadań gotowych",
    "overview.plan": "Plan",
    "overview.noPlan": "Jeszcze bez planu",
    "overview.recent": "Ostatnie wpisy",
    "overview.noPosts": "Jeszcze bez wpisów",
    "overview.run": "Zakończ uruchomienie",
    "overview.tasks": "Zadania",
    "shots.title": "Zrzuty ekranu",
    "shots.image": "Zrzut ekranu",
    "shots.missing": "Nie można wyświetlić",
    "shots.untitled": "Zrzut ekranu",
    "empty.cta": "Poproś o kolonię na czacie, a zacznie się tutaj.",
    "empty.tab.board": "Tablica to miejsce, w którym mówi kolonia: posty, raporty, pytania i przeglądy w jednej linii. Wypełnia się, gdy tylko ruszy kolonia.",
    "empty.tab.members": "Tutaj pojawia się każdy członek kolonii: królowa, każdy worker, kto pracuje i kto czeka, wraz z modelem każdego z nich.",
    "empty.tab.graph": "Gniazdo rysuje kolonię na bieżąco: komory dla każdej pracy, kto kogo wspomina, i powtórka do przewijania.",
    "empty.tab.raw": "Dokładny stan przechowywany przez wtyczkę, jako JSON, na wypadek gdy panel i kolonia nie zgadzają się co do tego, co się stało.",
    "empty.ctaHint": "Wzmianka o kolonii wiąże sesję, w której piszesz. Nie ma drugiej sesji do otwarcia.",
    "elsewhere.title": "Działa gdzie indziej",
    "elsewhere.hint": "Kolonie w innych katalogach tej maszyny: worktree, klon, piaskownica. Otwarcie jednej przenosi tam panel.",
    "elsewhere.state.active": "aktywna",
    "elsewhere.state.done": "zamknięta",
    "elsewhere.metrics": "{active} pracuje · {open} otwartych",
    "elsewhere.noQueen": "Ta kolonia nie ma sesji królowej do otwarcia.",
    "health.blocked": "Zablokowana",
    "health.needs": "Czeka na Ciebie",
    "health.working": "Pracuje",
    "health.idle": "Bezczynna",
    "health.closed": "Zamknięta",
    "health.blockedDetail": "{n} rzeczy stoi",
    "health.needsDetail": "{n} decyzji należy do Ciebie",
    "health.workingDetail": "{n} worker(ów) przy tym",
    "health.idleDetail": "Nikt nie pracuje",
    "health.closedDetail": "Uruchomienie zakończone",
    "chart.progress": "Zadania",
    "states.label": "Stany zadań",
    "states.done": "Gotowe",
    "states.review": "Przegląd",
    "states.doing": "W toku",
    "states.todo": "Do zrobienia",
    "states.cancelled": "Anulowane",
    "spark.label": "Aktywność",
    "queue.title": "Czeka na Ciebie",
    "queue.count": "{n} pozycji czeka",
    "queue.clear": "Nic nie czeka",
    "queue.more": "Pokaż cały raport",
    "queue.files": "{n} plików",
    "queue.tests": "{n} z {total} testów przechodzi",
    "queue.partial": "Częściowo: dostarczono część zadania",
    "queue.failedNoReason": "Sesja zakończyła się bez raportu.",
    "queue.resolve": "Gotowe",
    "queue.open": "Otwórz",
    "queue.kind.question": "pytanie",
    "queue.kind.review": "raport",
    "queue.kind.blocked": "zablokowane",
    "queue.kind.failed": "niepowodzenie",
    "task.advice": "Zapytaj Jev",
    "task.adviceAgain": "Zapytaj ponownie",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "Model decyzyjny nie odpowiedział.",
    "task.adviceNotConfigured": "Brak modelu decyzyjnego. Dodaj go w ustawieniach rozszerzenia.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Kliknij prawym, aby zapisać.",
    "graph.gifOpen": "Otwórz w nowej karcie",
    "tabs.raw": "Surowe",
    "raw.file": "Plik",
    "raw.copy": "Kopiuj",
    "raw.copied": "Skopiowano",
    "raw.copiedClipped": "Skopiowano pierwsze {max} znaków; reszta nie mieści się w schowku.",
    "raw.copyFailed": "Nie udało się skopiować",
    "raw.size": "{n} znaków",
    "raw.empty": "Brak zapisanych danych.",
    "tabs.settings": "Ustawienia",
    "settings.title": "Ustawienia",
    "settings.hint": "Opcjonalne. Ocenia wątpliwy raport i wyjaśnia; decyzja należy do Ciebie.",
    "settings.source": "Model decyzyjny",
    "settings.sourceHint": "Ocenia wątpliwy raport i wyjaśnia dlaczego. Decyzja należy do Ciebie. Ci sami dostawcy co strona klasyfikacji OpenChamber.",
    "settings.failed": "Nie udało się zapisać ustawień",
    "questions.freePlaceholder": "Wpisz odpowiedź",
    "questions.send": "Odpowiedz",
    "questions.untitled": "Pytanie bez treści",
    "questions.dismiss": "Odrzuć",
    "questions.answered": "Odpowiedziano",
    "questions.dismissed": "Odrzucono",
    "questions.failed": "Nie udało się odpowiedzieć na pytanie",
    "questions.stale": "Ta sesja nie czeka już na odpowiedź.",
    "shots.inPost.one": "1 zrzut ekranu",
    "shots.inPost.other": "{n} zrzutów ekranu",
    "task.status.todo": "do zrobienia",
    "task.status.doing": "w toku",
    "task.status.review": "w przeglądzie",
    "task.status.done": "gotowe",
    "task.status.cancelled": "anulowane",
    "task.files": "pliki",
    "task.accept": "Akceptuj",
    "task.acceptAll": "Akceptuj wszystkie objęte",
    "task.bulkCovered": "Rada zatwierdziła wszystkie {n} raporty w przeglądzie.",
    "toast.acceptedAll": "Zaakceptowano {n} raportów.",
    "task.rework": "Przerób",
    "overview.done": "Uruchomienie zamknięte",
    "overview.newColony": "Nowa kolonia",
    "finish.action": "Zamknij kolonię",
    "finish.hint": "Wycofuje każdego workera",
    "finish.confirm": "Wycofać workery?",
    "finish.confirmAction": "Zamknij i wycofaj",
    "finish.summary": "Kolonia zamknięta z panelu.",
    "toast.finished": "Kolonia zamknięta",
    "toast.reset": "Kolonia zresetowana",
    "board.emptyTitle": "Tablica jest pusta",
    "board.search": "Szukaj na tablicy",
    "board.noMatches": "Brak pasujących wpisów.",
    "board.more": "Pokaż więcej",
    "graph.nest": "Gniazdo",
    "graph.focus": "Skupienie",
    "graph.focusExit": "Wyjdź ze skupienia",
    "graph.mentions": "Wzmianki",
    "graph.even": "Równe tempo",
    "graph.real": "Czas rzeczywisty",
    "graph.pacing": "Tempo odtwarzania",
    "graph.speed": "Prędkość odtwarzania",
    "graph.live": "Na żywo",
    "graph.hideInactive": "Ukryj nieaktywne",
    "graph.expandAll": "Rozwiń @all",
    "graph.export": "Eksportuj GIF",
    "graph.exporting": "Eksportowanie {p}%",
    "graph.exportSaved": "GIF zapisany jako {name}",
    "graph.meta": "{posts} wpisów w ciągu {span}",
    "graph.noPosts": "Jeszcze bez wpisów. Wykres pojawi się, gdy kolonia wystartuje.",
    "graph.posts": "wpisy",
    "graph.postsCount": "{n} wpisów",
    "graph.groupProgress": "{done}/{total} gotowe",
    "graph.other": "Inne",
    "graph.coordinator": "Koordynator",
    "graph.legendDone": "Zadania gotowe",
    "graph.legendSent": "Właśnie wysłana wiadomość",
    "graph.legendWaiting": "Czeka na",
    "graph.legendActive": "Aktywny",
    "graph.legendRetired": "Wycofany",
    "graph.replayStart": "Przejdź na początek",
    "graph.replayPrev": "Poprzedni wpis",
    "graph.replayPlay": "Odtwórz",
    "graph.replayPause": "Pauza",
    "graph.replayNext": "Następny wpis",
    "graph.replayLive": "Przejdź na żywo",
    "graph.zoomIn": "Powiększ",
    "graph.zoomOut": "Pomniejsz",
    "graph.fit": "Dopasuj wykres",
    "graph.detailClose": "Zamknij szczegóły",
    "graph.detailPosts": "{n} wpisów",
    "graph.detailMentions": "{n} wzmianek",
    "graph.detailLast": "Ostatni wpis",
    "graph.detailOpen": "Otwórz rozmowę",
    "members.noQueen": "Jeszcze bez królowej",
    "members.noWorkers": "Jeszcze bez workerów",
    "members.search": "Szukaj członków",
    "members.active": "Aktywni",
    "members.retired": "Wycofani",
    "members.noMatches": "Brak pasujących członków.",
    "members.role.queen": "królowa",
    "members.role.worker": "worker",
    "members.role.verifier": "weryfikator",
    "members.role.monitor": "obserwator",
    "composer.placeholder": "Napisz do kolonii…",
    "composer.label": "Wiadomość",
    "composer.to": "Odbiorca",
    "composer.questionWaiting": "{name} czeka na odpowiedź: otwórz pytanie powyżej, wpis tutaj nic nie odblokuje.",
    "composer.aWorker": "Worker",
    "composer.theQueen": "Królowa",
    "composer.target.board": "Tablica",
    "composer.target.queen": "Królowa",
    "member.status.starting": "uruchamianie",
    "member.status.working": "pracuje",
    "member.status.waiting": "czeka",
    "member.status.stopped": "zatrzymany",
    "member.status.retired": "wycofany",
    "member.status.failed": "niepowodzenie",
    "post.kind.post": "wpis",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Odpowiada na wpis #{n} od {who}",
    "post.kind.report": "raport",
    "post.kind.system": "system",
    "post.kind.error": "błąd",
    "post.kind.permission": "uprawnienie",
    "post.from.you": "Ty",
    "post.from.queen": "Królowa",
    "post.from.system": "System",
    "system.queenCreated": "Utworzono królową dla „{title}”",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} wycofany",
    "system.permissionFor": "Uprawnienie dla @{name}: {detail}",
    "system.errorFor": "Błąd w @{name}: {detail}",
    "system.modelFor": "@{name} teraz używa {model}",
    "system.planSet": "Plan: {summary}",
    "system.doneSummary": "Gotowe: {summary}",
    "system.reviewAccepted": "{id} zaakceptowane.",
    "system.reviewRework": "{id} odesłane do poprawy.",
    "system.reviewReworkNote": "{id} odesłane do poprawy: {note}.",
    "system.startAck": "Start kolonii potwierdzony",
    "system.sharedCheckout": "we wspólnym checkoutcie",
    "system.inPath": "w {path}",
    "statusSection.live": "Na żywo",
    "statusSection.idle": "Bezczynna",
    "statusSection.queen": "Królowa",
    "waiting.compose": "Utwórz kolonię dla ",
    "waiting.failed": "Nie udało się otworzyć czatu.",
    "statusSection.starting": "Uruchamianie Colony…",
    "statusSection.empty": "Brak kolonii",
    "statusSection.title.error": "Colony niedostępne",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Oczekujące",
    "plan.status.doing": "W toku",
    "plan.status.done": "Gotowe",
    "plan.status.blocked": "Zablokowane",
    "error.hostTimeout": "OpenChamber nie odpowiedziało na czas. Spróbuj ponownie.",
    "error.noService": "Usługa Colony się uruchamia. Spróbuj za chwilę.",
    "pluginInactive.title": "Wtyczka Colony nie działa",
    "pluginInactive.body": "To rozszerzenie działa przez wtyczkę wewnątrz OpenCode, a ten OpenCode jej nie załadował. Bez niej kolonia nie wystartuje, a czekanie tego nie zmieni.",
    "pluginInactive.fix": "Otwórz Ustawienia → Rozszerzenia: karta Colony mówi, który to przypadek, i oferuje rozwiązanie — dodaj do konfiguracji globalnej.",
    "error.notGranted": "Zatwierdź uprawnienia rozszerzenia w Ustawienia → Rozszerzenia.",
    "error.hostUnavailable": "Panel utracił połączenie z hostem.",
    "error.serviceFailed": "Usługa Colony nie powiodła się. Sprawdź rozszerzenie i jego logi.",
    "error.colonyClosed": "Ostatnia kolonia tego projektu jest zamknięta. Zresetuj ją, aby zacząć nową.",
    "error.generic": "Coś poszło nie tak: {message}",
    "error.sessionGone": "Ta sesja już nie istnieje.",
    "error.tasksOpen": "Zamknij kolonię po zgłoszeniu, sprawdzeniu lub anulowaniu {n} otwartych zadań.",
    "error.tasksOpenUnknown": "Zamknij kolonię po zgłoszeniu, sprawdzeniu lub anulowaniu otwartych zadań.",
    "error.renderFailed": "Panel nie mógł się narysować: {message}",
    "toast.retired": "@{name} wycofany",
    "retire.undo": "Cofnij wycofanie",
    "toast.unretired": "@{name} wrócił.",
    "toast.unretiredPartial": "@{name} wrócił; nie przywrócono: {lost}.",
    "toast.unretireFailed": "Nie udało się przywrócić @{name}. Sesja zniknęła.",
    "retire.confirm": "Wycofać @{name}? Otwarte zadanie zostanie anulowane.",
    "retire.confirmAction": "Wycofaj",
    "toast.openFailed": "Otwórz królową z zakładki Członkowie.",
    "graph.expandAllEmpty": "Żaden wpis nie wspomina jeszcze @all, więc nie ma czego rozwijać.",
    "graph.expandAllHint": "Rysuje każdą transmisję jako łącze do każdego członka, bez węzła @all.",
    "graph.replay": "Odtwarzanie",
    "graph.replayHint": "Jak graf odtwarza zapisaną aktywność. Ustawiane raz i rzadko zmieniane.",
    "language.failed": "Nie udało się zapisać języka.",
    "language.hint": "Język, w którym piszą królowa i robotnicy. Identyfikatory zadań, stany i klucze JSON pozostają po angielsku.",
    "language.title": "Język kolonii",
    "models.change": "Zmień",
    "models.choose": "Wybierz",
    "models.inherited": "Odziedziczone z OpenChamber",
    "models.inheritedFrom": "Domyślne w OpenChamber",
    "settings.adviseReports": "Doradzaj przy wątpliwych raportach",
    "settings.check": "Sprawdź ponownie",
    "settings.statusFailed": "Nie działa: {error}",
    "settings.statusModelUnknown": "nieznany model",
    "settings.statusNoKey": "Nie znaleziono danych logowania dla tego źródła.",
    "settings.statusReady": "Działa · {model}",
    "settings.viaOpenChamber": "przez OpenChamber · {source}",
    "shots.hint": "Kroki, które robotnik pokazał w osobnym wierszu „Screenshot: ścieżka | co się zmieniło”.",
    "task.reason.complete": "zadanie jest pokryte, a dowody są",
    "task.reason.failing": "test lub sprawdzenie nie powiodło się",
    "task.reason.missing": "część zadania nie została ujęta",
    "task.reason.unclear": "raport mówi za mało, by ocenić",
    "task.reason.unverified": "praca może być zrobiona, ale nic tego nie dowodzi",
    "task.verdict.accept": "przyjmij",
    "task.verdict.rework": "popraw",
    "task.verdict.unsure": "nie wiem"
  };

  // shared/locales/ja.ts
  var ja = {
    "brand.title": "Colony",
    "brand.project": "プロジェクト",
    "brand.noColony": "コロニーはまだありません",
    "brand.noActivity": "アクティビティなし",
    "status.starting": "起動中",
    "status.pluginInactive": "プラグイン停止中",
    "status.active": "アクティブ",
    "status.done": "完了",
    "status.idle": "待機中",
    "status.error": "エラー",
    "counts.active": "{n} 件進行中",
    "counts.posts": "{n} 件の投稿",
    "metrics.active": "進行中",
    "metrics.waiting": "待機中",
    "metrics.posts": "投稿",
    "usage.cached": "キャッシュ",
    "usage.tokens": "入力 {n} · {pct}% {cached}",
    "usage.hint": "今回の実行コスト。キャッシュヒットは割安です。",
    "usage.lifetime": "セッション開始から",
    "usage.lifetimeHint": "このコロニーはコロニー単位の支出を測る前に始まったため、これはセッション全体の合計で、コロニー自身の支出ではありません。",
    "models.searchPlaceholder": "プロバイダーまたはモデルを検索",
    "models.anyProvider": "すべてのプロバイダー",
    "models.provider": "プロバイダー",
    "models.searchProvider": "プロバイダーを検索",
    "models.noMatches": "一致するものがありません",
    "models.hasEffort": "推論の深さ",
    "models.selected": "選択済み",
    "models.title": "モデル",
    "models.subtitle": "女王とワーカーが使うモデル。.openchamber/colony.json に保存され、クローンでもすぐ使えます。",
    "models.queen": "女王",
    "models.workers": "ワーカー",
    "models.effort": "推論の深さ",
    "models.effortDefault": "OpenChamber から引き継ぐ",
    "models.queenHint": "女王は計画・委任・レビューを担います。ここは高性能なモデルが効きます。",
    "models.workersHint": "ワーカーが編集を実行します。安価なモデルで十分なことが多いです。",
    "models.save": "モデルを保存",
    "models.saved": "このプロジェクトのモデル選択を保存しました",
    "actions.openQueen": "女王を開く",
    "actions.send": "送信",
    "composer.sendHint": "送信 · Ctrl または Cmd + Enter",
    "questions.sendHint": "この回答を送信 · Ctrl または Cmd + Shift + Enter",
    "actions.retire": "退役",
    "actions.close": "閉じる",
    "actions.dismiss": "閉じる",
    "actions.retry": "再試行",
    "actions.cancel": "キャンセル",
    "tabs.overview": "概要",
    "tabs.board": "ボード",
    "tabs.members": "メンバー",
    "tabs.graph": "グラフ",
    "empty.title": "コロニーはまだありません",
    "starting.title": "コロニーを読み込み中",
    "starting.body": "パネルがサービスに問い合わせています。コールドスタートでは少し時間がかかります。",
    "empty.body": "女王セッションが1つのボードでワーカーセッションを調整します。プロジェクトが git リポジトリなら、ワーカーごとに専用の worktree が割り当てられます。",
    "empty.about": "コロニーについて",
    "overview.noGoal": "目標はまだありません",
    "overview.running": "実行中",
    "overview.progress": "{total} 件中 {done} 件のタスクが完了",
    "overview.plan": "計画",
    "overview.noPlan": "計画はまだありません",
    "overview.recent": "最新の投稿",
    "overview.noPosts": "投稿はまだありません",
    "overview.run": "実行を終了",
    "overview.tasks": "タスク",
    "shots.title": "スクリーンショット",
    "shots.image": "スクリーンショット",
    "shots.missing": "表示できません",
    "shots.untitled": "スクリーンショット",
    "empty.cta": "チャットでコロニーを頼むと、ここに始まります。",
    "empty.tab.board": "ボードはコロニーが話す場所です。投稿、レポート、質問、レビューが一本の線になります。コロニーが始まれば埋まります。",
    "empty.tab.members": "コロニーの全メンバーがここに現れます。女王、各ワーカー、誰が作業中で誰が待機中か、それぞれのモデルとともに。",
    "empty.tab.graph": "巣はコロニーの進行に合わせて描かれます。作業ごとの部屋、誰が誰に言及したか、そしてスクラブできるリプレイ。",
    "empty.tab.raw": "プラグインが保持している正確な状態を JSON で表示します。パネルとコロニーで何が起きたかの認識が食い違うときに使います。",
    "empty.ctaHint": "コロニーに言及すると、その書いているセッションが結び付きます。開くべき別のセッションはありません。",
    "elsewhere.title": "他の場所で実行中",
    "elsewhere.hint": "このマシンの別ディレクトリにあるコロニー：worktree、クローン、サンドボックス。開くとパネルがそこへ移動します。",
    "elsewhere.state.active": "アクティブ",
    "elsewhere.state.done": "終了",
    "elsewhere.metrics": "{active} 件稼働 · {open} 件未完",
    "elsewhere.noQueen": "このコロニーには開ける女王セッションがありません。",
    "health.blocked": "停止中",
    "health.needs": "あなたの判断待ち",
    "health.working": "作業中",
    "health.idle": "待機中",
    "health.closed": "終了",
    "health.blockedDetail": "{n} 件が停止しています",
    "health.needsDetail": "{n} 件の判断があなたに委ねられています",
    "health.workingDetail": "{n} 件のワーカーが作業中",
    "health.idleDetail": "誰も作業していません",
    "health.closedDetail": "この実行は終了しました",
    "chart.progress": "タスク",
    "states.label": "タスクの状態",
    "states.done": "完了",
    "states.review": "レビュー",
    "states.doing": "作業中",
    "states.todo": "未着手",
    "states.cancelled": "キャンセル",
    "spark.label": "アクティビティ",
    "queue.title": "あなたの判断待ち",
    "queue.count": "{n} 件が保留中",
    "queue.clear": "保留なし",
    "queue.more": "レポート全体を表示",
    "queue.files": "{n} ファイル",
    "queue.tests": "{total} 件中 {n} 件のテストが成功",
    "queue.partial": "一部完了：タスクの一部を納品",
    "queue.failedNoReason": "セッションはレポートなしで終了しました。",
    "queue.resolve": "完了",
    "queue.open": "開く",
    "queue.kind.question": "質問",
    "queue.kind.review": "レポート",
    "queue.kind.blocked": "ブロック中",
    "queue.kind.failed": "失敗",
    "task.advice": "Jev に相談",
    "task.adviceAgain": "もう一度聞く",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "意思決定モデルから答えがありませんでした。",
    "task.adviceNotConfigured": "意思決定モデルが未設定です。拡張機能の設定で追加してください。",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "画像を右クリックして保存します。",
    "graph.gifOpen": "新しいタブで開く",
    "tabs.raw": "生データ",
    "raw.file": "ファイル",
    "raw.copy": "コピー",
    "raw.copied": "コピーしました",
    "raw.copiedClipped": "先頭 {max} 文字だけをコピーしました。残りはクリップボードに収まりません。",
    "raw.copyFailed": "コピーできませんでした",
    "raw.size": "{n} 文字",
    "raw.empty": "まだデータがありません。",
    "tabs.settings": "設定",
    "settings.title": "設定",
    "settings.hint": "任意。疑わしいレポートを採点して説明します。判断はあなたが下します。",
    "settings.source": "意思決定モデル",
    "settings.sourceHint": "疑わしいレポートを採点し、理由を説明します。判断はあなたが下します。OpenChamber の分類ページと同じプロバイダーです。",
    "settings.failed": "設定を保存できませんでした",
    "questions.freePlaceholder": "答えを入力",
    "questions.send": "回答",
    "questions.untitled": "テキストのない質問",
    "questions.dismiss": "閉じる",
    "questions.answered": "回答済み",
    "questions.dismissed": "却下済み",
    "questions.failed": "質問に回答できませんでした",
    "questions.stale": "このセッションはもう回答を待っていません。",
    "shots.inPost.one": "スクリーンショット 1 枚",
    "shots.inPost.other": "スクリーンショット {n} 枚",
    "task.status.todo": "未着手",
    "task.status.doing": "作業中",
    "task.status.review": "レビュー中",
    "task.status.done": "完了",
    "task.status.cancelled": "キャンセル",
    "task.files": "ファイル",
    "task.accept": "承認",
    "task.acceptAll": "対象をすべて承認",
    "task.bulkCovered": "助言はレビュー中の{n}件すべてを合格としました。",
    "toast.acceptedAll": "{n}件の報告を承認しました。",
    "task.rework": "差し戻し",
    "overview.done": "実行は終了しました",
    "overview.newColony": "新しいコロニー",
    "finish.action": "コロニーを終了",
    "finish.hint": "すべてのワーカーを退役させます",
    "finish.confirm": "ワーカーを退役させますか？",
    "finish.confirmAction": "終了して退役",
    "finish.summary": "パネルからコロニーを終了しました。",
    "toast.finished": "コロニーを終了しました",
    "toast.reset": "コロニーをリセットしました",
    "board.emptyTitle": "ボードは空です",
    "board.search": "ボードを検索",
    "board.noMatches": "一致する投稿がありません。",
    "board.more": "もっと見る",
    "graph.nest": "巣",
    "graph.focus": "フォーカス",
    "graph.focusExit": "フォーカス解除",
    "graph.mentions": "メンション",
    "graph.even": "均等なペース",
    "graph.real": "リアルタイム",
    "graph.pacing": "再生ペース",
    "graph.speed": "再生速度",
    "graph.live": "ライブ",
    "graph.hideInactive": "非アクティブを隠す",
    "graph.expandAll": "@all を展開",
    "graph.export": "GIF を書き出す",
    "graph.exporting": "書き出し中 {p}%",
    "graph.exportSaved": "GIF を {name} として保存しました",
    "graph.meta": "{span} に {posts} 件の投稿",
    "graph.noPosts": "投稿はまだありません。コロニーが始まるとグラフが現れます。",
    "graph.posts": "投稿",
    "graph.postsCount": "{n} 件の投稿",
    "graph.groupProgress": "{done}/{total} 完了",
    "graph.other": "その他",
    "graph.coordinator": "コーディネーター",
    "graph.legendDone": "タスク完了",
    "graph.legendSent": "送信直後のメッセージ",
    "graph.legendWaiting": "待ち中",
    "graph.legendActive": "アクティブ",
    "graph.legendRetired": "退役",
    "graph.replayStart": "先頭へ",
    "graph.replayPrev": "前の投稿",
    "graph.replayPlay": "再生",
    "graph.replayPause": "一時停止",
    "graph.replayNext": "次の投稿",
    "graph.replayLive": "ライブへ",
    "graph.zoomIn": "拡大",
    "graph.zoomOut": "縮小",
    "graph.fit": "グラフをフィット",
    "graph.detailClose": "詳細を閉じる",
    "graph.detailPosts": "{n} 件の投稿",
    "graph.detailMentions": "{n} 件のメンション",
    "graph.detailLast": "最新の投稿",
    "graph.detailOpen": "会話を開く",
    "members.noQueen": "女王はまだいません",
    "members.noWorkers": "ワーカーはまだいません",
    "members.search": "メンバーを検索",
    "members.active": "アクティブ",
    "members.retired": "退役",
    "members.noMatches": "一致するメンバーがいません。",
    "members.role.queen": "女王",
    "members.role.worker": "ワーカー",
    "members.role.verifier": "検証者",
    "members.role.monitor": "モニター",
    "composer.placeholder": "コロニーへメッセージ…",
    "composer.label": "メッセージ",
    "composer.to": "宛先",
    "composer.questionWaiting": "{name} が回答を待っています。上の質問を開いてください。ここへの投稿では解除されません。",
    "composer.aWorker": "ワーカー",
    "composer.theQueen": "クイーン",
    "composer.target.board": "ボード",
    "composer.target.queen": "女王",
    "member.status.starting": "起動中",
    "member.status.working": "作業中",
    "member.status.waiting": "待機中",
    "member.status.stopped": "停止",
    "member.status.retired": "退役",
    "member.status.failed": "失敗",
    "post.kind.post": "投稿",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "#{n} への返信（{who}）",
    "post.kind.report": "レポート",
    "post.kind.system": "システム",
    "post.kind.error": "エラー",
    "post.kind.permission": "権限",
    "post.from.you": "あなた",
    "post.from.queen": "女王",
    "post.from.system": "システム",
    "system.queenCreated": "「{title}」の女王を作成しました",
    "system.spawned": "ワーカー @{name}（{role}）{placement}：{task}",
    "system.retired": "@{name} を退役させました",
    "system.permissionFor": "@{name} の権限：{detail}",
    "system.errorFor": "@{name} のエラー：{detail}",
    "system.modelFor": "@{name} は現在 {model} を使用",
    "system.planSet": "計画：{summary}",
    "system.doneSummary": "完了：{summary}",
    "system.reviewAccepted": "{id} を承認しました。",
    "system.reviewRework": "{id} を差し戻しました。",
    "system.reviewReworkNote": "{id} を差し戻しました: {note}。",
    "system.startAck": "コロニー開始を確認しました",
    "system.sharedCheckout": "共有チェックアウト内",
    "system.inPath": "{path} 内",
    "statusSection.live": "ライブ",
    "statusSection.idle": "待機中",
    "statusSection.queen": "女王",
    "waiting.compose": "次のためのコロニーを作成： ",
    "waiting.failed": "チャットを開けませんでした。",
    "statusSection.starting": "Colony を起動中…",
    "statusSection.empty": "コロニーなし",
    "statusSection.title.error": "Colony を利用できません",
    "statusSection.lastPost": "#{seq} {from}：{text}",
    "plan.status.todo": "保留",
    "plan.status.doing": "進行中",
    "plan.status.done": "完了",
    "plan.status.blocked": "ブロック中",
    "error.hostTimeout": "OpenChamber が時間内に応答しませんでした。再試行してください。",
    "error.noService": "Colony サービスを起動中です。しばらくして再試行してください。",
    "pluginInactive.title": "Colony プラグインが動作していません",
    "pluginInactive.body": "この拡張は OpenCode 内のプラグインで動作しますが、その OpenCode が読み込んでいません。これがないと Colony は開始できず、待っても変わりません。",
    "pluginInactive.fix": "設定 → 拡張機能を開いてください。Colony のカードがどのケースかを示し、解決策であるグローバル設定への追加を提供します。",
    "error.notGranted": "設定 → 拡張機能 で拡張機能の権限を承認してください。",
    "error.hostUnavailable": "パネルはホストとの接続を失いました。",
    "error.serviceFailed": "Colony サービスが失敗しました。拡張機能とログを確認してください。",
    "error.colonyClosed": "このプロジェクトの前回の Colony は終了しています。リセットすると新しく始められます。",
    "error.generic": "問題が発生しました：{message}",
    "error.sessionGone": "そのセッションはもうありません。",
    "error.tasksOpen": "未完了のタスク（{n}件）を報告・確認・取り消してからコロニーを閉じてください。",
    "error.tasksOpenUnknown": "未完了のタスクを報告・確認・取り消してからコロニーを閉じてください。",
    "error.renderFailed": "パネルを描画できませんでした: {message}",
    "toast.retired": "@{name} を退役させました",
    "retire.undo": "退役を取り消す",
    "toast.unretired": "@{name} が戻りました。",
    "toast.unretiredPartial": "@{name} が戻りました。復元されなかったもの: {lost}。",
    "toast.unretireFailed": "@{name} を復元できませんでした。セッションはもうありません。",
    "retire.confirm": "@{name} を退役させますか？未完了のタスクは取り消されます。",
    "retire.confirmAction": "退役させる",
    "toast.openFailed": "メンバーから女王を開いてください。",
    "graph.expandAllEmpty": "まだ @all に触れた投稿がないため、展開するものはありません。",
    "graph.expandAllHint": "各ブロードキャストを @all ノードなしで全メンバーへの線として描きます。",
    "graph.replay": "再生",
    "graph.replayHint": "グラフが記録された活動を再生する方法。一度決めたらほとんど変えません。",
    "language.failed": "言語を保存できませんでした。",
    "language.hint": "女王とワーカーが書く言語です。タスク id、状態、JSON キーは英語のままです。",
    "language.title": "コロニーの言語",
    "models.change": "変更",
    "models.choose": "選択",
    "models.inherited": "OpenChamber から継承",
    "models.inheritedFrom": "OpenChamber の既定",
    "settings.adviseReports": "疑わしい報告に助言する",
    "settings.check": "再確認",
    "settings.statusFailed": "動作していません: {error}",
    "settings.statusModelUnknown": "不明なモデル",
    "settings.statusNoKey": "このソースの認証情報が見つかりません。",
    "settings.statusReady": "動作中 · {model}",
    "settings.viaOpenChamber": "OpenChamber 経由 · {source}",
    "shots.hint": "ワーカーが「Screenshot: パス | 変更点」を単独の行で示した手順。",
    "task.reason.complete": "タスクは網羅され、根拠もある",
    "task.reason.failing": "テストかチェックが失敗した",
    "task.reason.missing": "タスクの一部が扱われていない",
    "task.reason.unclear": "報告が乏しく判断できない",
    "task.reason.unverified": "作業は済んだかもしれないが、証明がない",
    "task.verdict.accept": "受け入れる",
    "task.verdict.rework": "やり直す",
    "task.verdict.unsure": "わからない"
  };

  // shared/locales/tr.ts
  var tr = {
    "brand.title": "Colony",
    "brand.project": "Proje",
    "brand.noColony": "Henüz koloni yok",
    "brand.noActivity": "Etkinlik yok",
    "status.starting": "Başlıyor",
    "status.pluginInactive": "Eklenti çalışmıyor",
    "status.active": "Etkin",
    "status.done": "Tamamlandı",
    "status.idle": "Boşta",
    "status.error": "Hata",
    "counts.active": "{n} etkin",
    "counts.posts": "{n} gönderi",
    "metrics.active": "etkin",
    "metrics.waiting": "bekliyor",
    "metrics.posts": "gönderi",
    "usage.cached": "önbellekten",
    "usage.tokens": "{n} giriş · %{pct} {cached}",
    "usage.hint": "Bu çalışmanın maliyeti. Önbellek isabetleri daha ucuza faturalanır.",
    "usage.lifetime": "oturum başından beri",
    "usage.lifetimeHint": "Bu koloni harcama koloni başına ölçülmeden önce başladı; bu yüzden bunlar koloninin değil, oturumun tamamının toplamları.",
    "models.searchPlaceholder": "Sağlayıcı veya model ara",
    "models.anyProvider": "Herhangi bir sağlayıcı",
    "models.provider": "Sağlayıcı",
    "models.searchProvider": "Sağlayıcı ara",
    "models.noMatches": "Eşleşme yok",
    "models.hasEffort": "derinlik",
    "models.selected": "seçili",
    "models.title": "Modeller",
    "models.subtitle": "Kraliçe ile worker'ların çalıştığı model. .openchamber/colony.json'a kaydedilir; bir klon hazır başlar.",
    "models.queen": "Kraliçe",
    "models.workers": "Worker'lar",
    "models.effort": "Akıl yürütme derinliği",
    "models.effortDefault": "OpenChamber'dan devralınır",
    "models.queenHint": "Kraliçe planlar, devreder ve gözden geçirir. Burada derinlik işe yarar.",
    "models.workersHint": "Değişiklikleri worker'lar yapar. Genellikle daha ucuz bir model yeterlidir.",
    "models.save": "Modelleri kaydet",
    "models.saved": "Model seçimi bu proje için kaydedildi",
    "actions.openQueen": "Kraliçeyi aç",
    "actions.send": "Gönder",
    "composer.sendHint": "Gönder · Ctrl veya Cmd + Enter",
    "questions.sendHint": "Bu yanıtı gönder · Ctrl veya Cmd + Shift + Enter",
    "actions.retire": "Emekli et",
    "actions.close": "Kapat",
    "actions.dismiss": "Kapat",
    "actions.retry": "Tekrar dene",
    "actions.cancel": "İptal",
    "tabs.overview": "Genel bakış",
    "tabs.board": "Pano",
    "tabs.members": "Üyeler",
    "tabs.graph": "Grafik",
    "empty.title": "Henüz koloni yok",
    "starting.title": "Koloni yükleniyor",
    "starting.body": "Panel servise soruyor. Soğuk başlangıçta bir an sürer.",
    "empty.body": "Bir kraliçe oturumu, worker oturumlarını tek bir panoda koordine eder. Proje bir git deposuysa worker'lar kendi worktree'lerini alır.",
    "empty.about": "Koloni hakkında",
    "overview.noGoal": "Henüz hedef yok",
    "overview.running": "Çalışıyor",
    "overview.progress": "{total} görevden {done} tanesi tamamlandı",
    "overview.plan": "Plan",
    "overview.noPlan": "Henüz plan yok",
    "overview.recent": "Son gönderiler",
    "overview.noPosts": "Henüz gönderi yok",
    "overview.run": "Çalışmayı bitir",
    "overview.tasks": "Görevler",
    "shots.title": "Ekran görüntüleri",
    "shots.image": "Ekran görüntüsü",
    "shots.missing": "Gösterilemiyor",
    "shots.untitled": "Ekran görüntüsü",
    "empty.cta": "Sohbette bir koloni isteyin; burada başlasın.",
    "empty.tab.board": "Pano, koloninin konuştuğu yerdir: gönderiler, raporlar, sorular ve incelemeler tek bir satırda. Koloni başladığı anda dolar.",
    "empty.tab.members": "Koloninin her üyesi burada görünür: kraliçe, her worker, kim çalışıyor ve kim bekliyor, her birinin modeliyle birlikte.",
    "empty.tab.graph": "Yuva, koloni ilerledikçe çizilir: her iş için odalar, kim kimi anıyor ve baştan sona kaydırabileceğin bir tekrar.",
    "empty.tab.raw": "Eklentinin tuttuğu tam durum, JSON olarak; panel ile koloni ne olduğu konusunda anlaşamadığında.",
    "empty.ctaHint": "Koloniden söz etmek, yazdığınız oturumu bağlar. Açılacak ikinci bir oturum yoktur.",
    "elsewhere.title": "Başka yerde çalışıyor",
    "elsewhere.hint": "Bu makinedeki diğer dizinlerdeki koloniler: worktree, klon, kum havuzu. Birini açmak paneli oraya taşır.",
    "elsewhere.state.active": "etkin",
    "elsewhere.state.done": "kapanmış",
    "elsewhere.metrics": "{active} çalışıyor · {open} açık",
    "elsewhere.noQueen": "Bu koloninin açılacak bir kraliçe oturumu yok.",
    "health.blocked": "Engellendi",
    "health.needs": "Sizi bekliyor",
    "health.working": "Çalışıyor",
    "health.idle": "Boşta",
    "health.closed": "Kapandı",
    "health.blockedDetail": "{n} şey durdu",
    "health.needsDetail": "{n} karar sizde",
    "health.workingDetail": "{n} worker üzerinde",
    "health.idleDetail": "Kimse çalışmıyor",
    "health.closedDetail": "Çalışma bitti",
    "chart.progress": "Görevler",
    "states.label": "Görev durumları",
    "states.done": "Tamamlandı",
    "states.review": "İnceleme",
    "states.doing": "Devam ediyor",
    "states.todo": "Yapılacak",
    "states.cancelled": "İptal edildi",
    "spark.label": "Etkinlik",
    "queue.title": "Sizi bekliyor",
    "queue.count": "{n} kalem bekliyor",
    "queue.clear": "Bekleyen yok",
    "queue.more": "Raporun tamamını göster",
    "queue.files": "{n} dosya",
    "queue.tests": "{total} testten {n} tanesi geçti",
    "queue.partial": "Kısmi: görevin bir kısmı teslim edildi",
    "queue.failedNoReason": "Oturum raporsuz sonlandı.",
    "queue.resolve": "Tamamlandı",
    "queue.open": "Aç",
    "queue.kind.question": "soru",
    "queue.kind.review": "rapor",
    "queue.kind.blocked": "engelli",
    "queue.kind.failed": "başarısız",
    "task.advice": "Jev'e danış",
    "task.adviceAgain": "Tekrar sor",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "Karar modeli yanıt vermedi.",
    "task.adviceNotConfigured": "Karar modeli yapılandırılmamış. Eklenti ayarlarından ekleyin.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Kaydetmek için görsele sağ tıklayın.",
    "graph.gifOpen": "Yeni sekmede aç",
    "tabs.raw": "Ham",
    "raw.file": "Dosya",
    "raw.copy": "Kopyala",
    "raw.copied": "Kopyalandı",
    "raw.copiedClipped": "İlk {max} karakter kopyalandı; geri kalanı panoya sığmıyor.",
    "raw.copyFailed": "Kopyalanamadı",
    "raw.size": "{n} karakter",
    "raw.empty": "Henüz veri kaydedilmedi.",
    "tabs.settings": "Ayarlar",
    "settings.title": "Ayarlar",
    "settings.hint": "İsteğe bağlı. Şüpheli bir raporu puanlar ve açıklar; karar sizindir.",
    "settings.source": "Karar modeli",
    "settings.sourceHint": "Şüpheli bir raporu puanlar ve nedenini açıklar. Karar sizindir. OpenChamber'ın Sınıflandırma sayfasıyla aynı sağlayıcılar.",
    "settings.failed": "Ayarlar kaydedilemedi",
    "questions.freePlaceholder": "Yanıtı yazın",
    "questions.send": "Yanıtla",
    "questions.untitled": "Metni olmayan bir soru",
    "questions.dismiss": "Kapat",
    "questions.answered": "Yanıtlandı",
    "questions.dismissed": "Kapatıldı",
    "questions.failed": "Soru yanıtlanamadı",
    "questions.stale": "Bu oturum artık yanıt beklemiyor.",
    "shots.inPost.one": "1 ekran görüntüsü",
    "shots.inPost.other": "{n} ekran görüntüsü",
    "task.status.todo": "yapılacak",
    "task.status.doing": "devam ediyor",
    "task.status.review": "incelemede",
    "task.status.done": "tamamlandı",
    "task.status.cancelled": "iptal edildi",
    "task.files": "dosyalar",
    "task.accept": "Kabul et",
    "task.acceptAll": "Kapsananların tümünü kabul et",
    "task.bulkCovered": "Öneri incelemedeki {n} raporun tümünü geçti.",
    "toast.acceptedAll": "{n} rapor kabul edildi.",
    "task.rework": "Yeniden çalış",
    "overview.done": "Çalışma kapandı",
    "overview.newColony": "Yeni koloni",
    "finish.action": "Koloniyi kapat",
    "finish.hint": "Her worker'ı emekli eder",
    "finish.confirm": "Worker'lar emekli edilsin mi?",
    "finish.confirmAction": "Kapat ve emekli et",
    "finish.summary": "Koloni panelden kapatıldı.",
    "toast.finished": "Koloni kapatıldı",
    "toast.reset": "Koloni sıfırlandı",
    "board.emptyTitle": "Pano boş",
    "board.search": "Panoda ara",
    "board.noMatches": "Eşleşen gönderi yok.",
    "board.more": "Daha fazla göster",
    "graph.nest": "Yuva",
    "graph.focus": "Odakla",
    "graph.focusExit": "Odaktan çık",
    "graph.mentions": "Bahsetmeler",
    "graph.even": "Düzenli tempo",
    "graph.real": "Gerçek zamanlı",
    "graph.pacing": "Oynatma temposu",
    "graph.speed": "Oynatma hızı",
    "graph.live": "Canlı",
    "graph.hideInactive": "Etkin olmayanları gizle",
    "graph.expandAll": "@all genişlet",
    "graph.export": "GIF dışa aktar",
    "graph.exporting": "Dışa aktarılıyor {p}%",
    "graph.exportSaved": "GIF {name} olarak kaydedildi",
    "graph.meta": "{span} içinde {posts} gönderi",
    "graph.noPosts": "Henüz gönderi yok. Koloni başlayınca grafik görünür.",
    "graph.posts": "gönderi",
    "graph.postsCount": "{n} gönderi",
    "graph.groupProgress": "{done}/{total} tamamlandı",
    "graph.other": "Diğer",
    "graph.coordinator": "Koordinatör",
    "graph.legendDone": "Tamamlanan görevler",
    "graph.legendSent": "Az önce gönderilen ileti",
    "graph.legendWaiting": "Bekliyor",
    "graph.legendActive": "Etkin",
    "graph.legendRetired": "Emekli",
    "graph.replayStart": "Başa git",
    "graph.replayPrev": "Önceki gönderi",
    "graph.replayPlay": "Oynat",
    "graph.replayPause": "Duraklat",
    "graph.replayNext": "Sonraki gönderi",
    "graph.replayLive": "Canlıya geç",
    "graph.zoomIn": "Yakınlaştır",
    "graph.zoomOut": "Uzaklaştır",
    "graph.fit": "Grafiği sığdır",
    "graph.detailClose": "Ayrıntıları kapat",
    "graph.detailPosts": "{n} gönderi",
    "graph.detailMentions": "{n} bahsetme",
    "graph.detailLast": "Son gönderi",
    "graph.detailOpen": "Sohbeti aç",
    "members.noQueen": "Henüz kraliçe yok",
    "members.noWorkers": "Henüz worker yok",
    "members.search": "Üye ara",
    "members.active": "Etkin",
    "members.retired": "Emekli",
    "members.noMatches": "Eşleşen üye yok.",
    "members.role.queen": "kraliçe",
    "members.role.worker": "worker",
    "members.role.verifier": "doğrulayıcı",
    "members.role.monitor": "gözlemci",
    "composer.placeholder": "Koloniye ileti yaz…",
    "composer.label": "İleti",
    "composer.to": "Alıcı",
    "composer.questionWaiting": "{name} yanıt bekliyor: yukarıdaki soruyu aç, buraya yazmak onu açmaz.",
    "composer.aWorker": "Bir worker",
    "composer.theQueen": "Kraliçe",
    "composer.target.board": "Pano",
    "composer.target.queen": "Kraliçe",
    "member.status.starting": "başlıyor",
    "member.status.working": "çalışıyor",
    "member.status.waiting": "bekliyor",
    "member.status.stopped": "durduruldu",
    "member.status.retired": "emekli",
    "member.status.failed": "başarısız",
    "post.kind.post": "gönderi",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "{who} tarafından #{n} numaralı gönderiye yanıt",
    "post.kind.report": "rapor",
    "post.kind.system": "sistem",
    "post.kind.error": "hata",
    "post.kind.permission": "izin",
    "post.from.you": "Siz",
    "post.from.queen": "Kraliçe",
    "post.from.system": "Sistem",
    "system.queenCreated": "“{title}” için kraliçe oluşturuldu",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} emekli edildi",
    "system.permissionFor": "@{name} için izin: {detail}",
    "system.errorFor": "@{name} içinde hata: {detail}",
    "system.modelFor": "@{name} artık {model} kullanıyor",
    "system.planSet": "Plan: {summary}",
    "system.doneSummary": "Tamamlandı: {summary}",
    "system.reviewAccepted": "{id} kabul edildi.",
    "system.reviewRework": "{id} yeniden çalışılmak üzere geri gönderildi.",
    "system.reviewReworkNote": "{id} yeniden çalışılmak üzere geri gönderildi: {note}.",
    "system.startAck": "Koloni başlangıcı onaylandı",
    "system.sharedCheckout": "ortak checkout'ta",
    "system.inPath": "{path} içinde",
    "statusSection.live": "Canlı",
    "statusSection.idle": "Boşta",
    "statusSection.queen": "Kraliçe",
    "waiting.compose": "Şunun için bir koloni oluştur: ",
    "waiting.failed": "Sohbet açılamadı.",
    "statusSection.starting": "Colony başlatılıyor…",
    "statusSection.empty": "Koloni yok",
    "statusSection.title.error": "Colony kullanılamıyor",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Beklemede",
    "plan.status.doing": "Devam ediyor",
    "plan.status.done": "Tamamlandı",
    "plan.status.blocked": "Engellendi",
    "error.hostTimeout": "OpenChamber zamanında yanıt vermedi. Tekrar deneyin.",
    "error.noService": "Colony hizmeti başlıyor. Birazdan tekrar deneyin.",
    "pluginInactive.title": "Colony eklentisi çalışmıyor",
    "pluginInactive.body": "Bu eklenti OpenCode içindeki bir eklentiyle çalışır ve o OpenCode onu yüklemedi. O olmadan koloni başlayamaz; beklemek bunu değiştirmez.",
    "pluginInactive.fix": "Ayarlar → Uzantılar'ı açın: Colony kartı bunun hangi durum olduğunu söyler ve çözümü, genel yapılandırmaya ekle'yi sunar.",
    "error.notGranted": "Ayarlar → Eklentiler bölümünde eklenti yetkilerini onaylayın.",
    "error.hostUnavailable": "Panel ana bilgisayarla bağlantısını kaybetti.",
    "error.serviceFailed": "Colony hizmeti başarısız oldu. Eklentiyi ve günlüklerini kontrol edin.",
    "error.colonyClosed": "Bu projenin son kolonisi kapatıldı. Yenisini başlatmak için sıfırlayın.",
    "error.generic": "Bir şeyler ters gitti: {message}",
    "error.sessionGone": "O oturum artık yok.",
    "error.tasksOpen": "Açık {n} görevi bildirip inceleyip iptal ettikten sonra koloniyi kapat.",
    "error.tasksOpenUnknown": "Açık görevleri bildirip inceleyip iptal ettikten sonra koloniyi kapat.",
    "error.renderFailed": "Panel çizemedi: {message}",
    "toast.retired": "@{name} emekli edildi",
    "retire.undo": "Emekliliği geri al",
    "toast.unretired": "@{name} geri döndü.",
    "toast.unretiredPartial": "@{name} geri döndü; geri gelmeyen: {lost}.",
    "toast.unretireFailed": "@{name} geri getirilemedi. Oturum yok.",
    "retire.confirm": "@{name} emekliye ayrılsın mı? Açık görevi iptal edilir.",
    "retire.confirmAction": "Emekliye ayır",
    "toast.openFailed": "Kraliçeyi Üyeler'den açın.",
    "graph.expandAllEmpty": "Henüz hiçbir gönderi @all'dan söz etmiyor, açılacak bir şey yok.",
    "graph.expandAllHint": "Her yayını @all düğümü olmadan her üyeye bir bağlantı olarak çizer.",
    "graph.replay": "Yeniden oynat",
    "graph.replayHint": "Grafiğin kaydedilmiş etkinliği nasıl oynattığı. Bir kez ayarlanır, pek değişmez.",
    "language.failed": "Dil kaydedilemedi.",
    "language.hint": "Kraliçe ve işçilerin yazdığı dil. Görev kimlikleri, durumlar ve JSON anahtarları İngilizce kalır.",
    "language.title": "Koloni dili",
    "models.change": "Değiştir",
    "models.choose": "Seç",
    "models.inherited": "OpenChamber'dan devralındı",
    "models.inheritedFrom": "OpenChamber varsayılanı",
    "settings.adviseReports": "Şüpheli raporlara görüş bildir",
    "settings.check": "Yeniden denetle",
    "settings.statusFailed": "Çalışmıyor: {error}",
    "settings.statusModelUnknown": "bilinmeyen model",
    "settings.statusNoKey": "Bu kaynak için kimlik bilgisi bulunamadı.",
    "settings.statusReady": "Çalışıyor · {model}",
    "settings.viaOpenChamber": "OpenChamber üzerinden · {source}",
    "shots.hint": 'Bir işçinin kendi satırında "Screenshot: yol | ne değişti" ile gösterdiği adımlar.',
    "task.reason.complete": "görev kapsanmış ve kanıtı var",
    "task.reason.failing": "bir test veya denetim başarısız oldu",
    "task.reason.missing": "görevin bir kısmı ele alınmadı",
    "task.reason.unclear": "rapor yargılamak için az şey söylüyor",
    "task.reason.unverified": "iş yapılmış olabilir ama kanıtı yok",
    "task.verdict.accept": "kabul et",
    "task.verdict.rework": "yeniden yap",
    "task.verdict.unsure": "emin değilim"
  };

  // shared/locales/ar.ts
  var ar = {
    "brand.title": "Colony",
    "brand.project": "المشروع",
    "brand.noColony": "لا مستعمرة بعد",
    "brand.noActivity": "لا نشاط",
    "status.starting": "جارٍ البدء",
    "status.pluginInactive": "الإضافة متوقفة",
    "status.active": "نشطة",
    "status.done": "تم",
    "status.idle": "خاملة",
    "status.error": "خطأ",
    "counts.active": "{n} نشطة",
    "counts.posts": "{n} منشورًا",
    "metrics.active": "نشط",
    "metrics.waiting": "في الانتظار",
    "metrics.posts": "منشورات",
    "usage.cached": "من الذاكرة المؤقتة",
    "usage.tokens": "{n} إدخال · {pct}% {cached}",
    "usage.hint": "تكلفة هذا التشغيل. إصابات الذاكرة المؤقتة تُحسب بسعر أقل.",
    "usage.lifetime": "منذ بداية الجلسة",
    "usage.lifetimeHint": "بدأت هذه المستعمرة قبل قياس الإنفاق لكل مستعمرة، فهذه إجماليات الجلسة كلها وليست إنفاق المستعمرة.",
    "models.searchPlaceholder": "ابحث عن مزوّد أو نموذج",
    "models.anyProvider": "أي مزوّد",
    "models.provider": "المزوّد",
    "models.searchProvider": "ابحث عن مزوّدين",
    "models.noMatches": "لا تطابق",
    "models.hasEffort": "عمق",
    "models.selected": "مختار",
    "models.title": "النماذج",
    "models.subtitle": "ما تعمل عليه الملكة والعمّال. يُحفظ في ‎.openchamber/colony.json‎ ليبدأ المستنسخ مهيّأً.",
    "models.queen": "الملكة",
    "models.workers": "العمّال",
    "models.effort": "عمق الاستدلال",
    "models.effortDefault": "موروث من OpenChamber",
    "models.queenHint": "الملكة تخطط وتُفوّض وتراجع. العمق يجدي هنا.",
    "models.workersHint": "العمّال يجرون التعديلات. نموذج أرخص يكفي عادةً.",
    "models.save": "حفظ النماذج",
    "models.saved": "حُفظ اختيار النموذج لهذا المشروع",
    "actions.openQueen": "افتح الملكة",
    "actions.send": "إرسال",
    "composer.sendHint": "إرسال · Ctrl أو Cmd + Enter",
    "questions.sendHint": "إرسال هذه الإجابة · Ctrl أو Cmd + Shift + Enter",
    "actions.retire": "إحالة",
    "actions.close": "إغلاق",
    "actions.dismiss": "تجاهل",
    "actions.retry": "إعادة المحاولة",
    "actions.cancel": "إلغاء",
    "tabs.overview": "نظرة عامة",
    "tabs.board": "اللوحة",
    "tabs.members": "الأعضاء",
    "tabs.graph": "الرسم",
    "empty.title": "لا مستعمرة بعد",
    "starting.title": "جارٍ تحميل المستعمرة",
    "starting.body": "اللوحة تسأل الخدمة. يستغرق هذا لحظة عند البدء البارد.",
    "empty.body": "جلسة ملكة تنسيق جلسات العمال على لوح واحد. يحصل العمال على worktree خاص بهم عندما يكون المشروع مستودع git.",
    "empty.about": "عن المستعمرة",
    "overview.noGoal": "لا هدف بعد",
    "overview.running": "قيد التشغيل",
    "overview.progress": "اكتمل {done} من {total} مهمة",
    "overview.plan": "الخطة",
    "overview.noPlan": "لا خطة بعد",
    "overview.recent": "أحدث المنشورات",
    "overview.noPosts": "لا منشورات بعد",
    "overview.run": "إنهاء التشغيل",
    "overview.tasks": "المهام",
    "shots.title": "لقطات الشاشة",
    "shots.image": "لقطة شاشة",
    "shots.missing": "تعذّر العرض",
    "shots.untitled": "لقطة شاشة",
    "empty.cta": "اطلب مستعمرة في المحادثة لتبدأ هنا.",
    "empty.tab.board": "اللوحة هي حيث تتحدث المستعمرة: منشورات وتقارير وأسئلة ومراجعات في سطر واحد. تمتلئ بمجرد أن تبدأ المستعمرة.",
    "empty.tab.members": "يظهر هنا كل عضو في المستعمرة: الملكة، وكل عامل، ومن يعمل ومن ينتظر، مع النموذج الذي يعمل عليه كل واحد.",
    "empty.tab.graph": "يرسم العش المستعمرة أثناء حدوثها: غرف لكل عمل، ومن يذكر من، وإعادة يمكنك تحريكها.",
    "empty.tab.raw": "الحالة الدقيقة التي تحتفظ بها الإضافة، بصيغة JSON، عندما يختلف الپانل والمستعمرة حول ما حدث.",
    "empty.ctaHint": "ذكر المستعمرة يربط الجلسة التي تكتب فيها. لا توجد جلسة ثانية لفتحها.",
    "elsewhere.title": "تعمل في مكان آخر",
    "elsewhere.hint": "مستعمرات في أدلة أخرى على هذا الجهاز: worktree، نسخة، بيئة معزولة. فتح إحداها ينقل اللوحة إليها.",
    "elsewhere.state.active": "نشطة",
    "elsewhere.state.done": "منتهية",
    "elsewhere.metrics": "{active} تعمل · {open} مفتوحة",
    "elsewhere.noQueen": "هذه المستعمرة ليس لها جلسة ملكة لفتحها.",
    "health.blocked": "متوقفة",
    "health.needs": "بانتظارك",
    "health.working": "تعمل",
    "health.idle": "خاملة",
    "health.closed": "منتهية",
    "health.blockedDetail": "{n} أمر متوقف",
    "health.needsDetail": "{n} قرار يعود إليك",
    "health.workingDetail": "{n} عامل عليها",
    "health.idleDetail": "لا أحد يعمل",
    "health.closedDetail": "انتهى التشغيل",
    "chart.progress": "المهام",
    "states.label": "حالات المهام",
    "states.done": "تمت",
    "states.review": "مراجعة",
    "states.doing": "قيد التنفيذ",
    "states.todo": "للعمل",
    "states.cancelled": "أُلغيت",
    "spark.label": "النشاط",
    "queue.title": "بانتظارك",
    "queue.count": "{n} عنصر في الانتظار",
    "queue.clear": "لا شيء ينتظر",
    "queue.more": "عرض التقرير كاملاً",
    "queue.files": "{n} ملفات",
    "queue.tests": "{n} من {total} اختبارات ناجحة",
    "queue.partial": "جزئي: سُلّمت جزء من المهمة",
    "queue.failedNoReason": "انتهت الجلسة دون تقرير.",
    "queue.resolve": "تم",
    "queue.open": "فتح",
    "queue.kind.question": "سؤال",
    "queue.kind.review": "تقرير",
    "queue.kind.blocked": "متوقف",
    "queue.kind.failed": "فشل",
    "task.advice": "استشر Jev",
    "task.adviceAgain": "اسأل مجددًا",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "لم يجب نموذج القرار.",
    "task.adviceNotConfigured": "لا نموذج قرار مُهيّأ. أضِف واحدًا في إعدادات الإضافة.",
    "graph.gifSize": "{n} كيلوبايت",
    "graph.gifHint": "انقر بزر الفأرة الأيمن على الصورة لحفظها.",
    "graph.gifOpen": "افتح في علامة تبويب جديدة",
    "tabs.raw": "البيانات",
    "raw.file": "ملف",
    "raw.copy": "نسخ",
    "raw.copied": "تم النسخ",
    "raw.copiedClipped": "نُسخت أول {max} حرفًا؛ الباقي لا يتّسع في الحافظة.",
    "raw.copyFailed": "تعذر النسخ",
    "raw.size": "{n} حرفًا",
    "raw.empty": "لم تُسجَّل بيانات بعد.",
    "tabs.settings": "الإعدادات",
    "settings.title": "الإعدادات",
    "settings.hint": "اختياري. يقيّم تقريرًا مشكوكًا فيه ويشرح؛ القرار قرارك.",
    "settings.source": "نموذج القرار",
    "settings.sourceHint": "يقيّم تقريرًا مشكوكًا فيه ويشرح السبب. القرار قرارك. نفس مزوّدي صفحة التصنيف في OpenChamber.",
    "settings.failed": "تعذّر حفظ الإعدادات",
    "questions.freePlaceholder": "اكتب الإجابة",
    "questions.send": "إجابة",
    "questions.untitled": "سؤال بلا نص",
    "questions.dismiss": "تجاهل",
    "questions.answered": "أُجيب",
    "questions.dismissed": "أُهمل",
    "questions.failed": "تعذّرت الإجابة عن السؤال",
    "questions.stale": "هذه الجلسة لم تعد تنتظر إجابة.",
    "shots.inPost.one": "لقطة شاشة واحدة",
    "shots.inPost.other": "{n} لقطات شاشة",
    "task.status.todo": "للعمل",
    "task.status.doing": "قيد التنفيذ",
    "task.status.review": "قيد المراجعة",
    "task.status.done": "تمت",
    "task.status.cancelled": "أُلغيت",
    "task.files": "ملفات",
    "task.accept": "قبول",
    "task.acceptAll": "قبول كل المُغطّى",
    "task.bulkCovered": "اجتازت المشورة جميع التقارير {n} قيد المراجعة.",
    "toast.acceptedAll": "تم قبول {n} تقارير.",
    "task.rework": "إعادة عمل",
    "overview.done": "انتهى التشغيل",
    "overview.newColony": "مستعمرة جديدة",
    "finish.action": "إغلاق المستعمرة",
    "finish.hint": "يُحيل كل عامل",
    "finish.confirm": "إحالة العمال؟",
    "finish.confirmAction": "إغلاق وإحالة",
    "finish.summary": "أُغلقت المستعمرة من اللوحة.",
    "toast.finished": "أُغلقت المستعمرة",
    "toast.reset": "أُعيدت المستعمرة إلى الصفر",
    "board.emptyTitle": "اللوحة فارغة",
    "board.search": "ابحث في اللوحة",
    "board.noMatches": "لا منشورات مطابقة.",
    "board.more": "عرض المزيد",
    "graph.nest": "العش",
    "graph.focus": "تركيز",
    "graph.focusExit": "إنهاء التركيز",
    "graph.mentions": "الإشارات",
    "graph.even": "وتيرة منتظمة",
    "graph.real": "الوقت الحقيقي",
    "graph.pacing": "وتيرة الإعادة",
    "graph.speed": "سرعة الإعادة",
    "graph.live": "مباشر",
    "graph.hideInactive": "إخفاء الخاملة",
    "graph.expandAll": "توسيع @all",
    "graph.export": "تصدير GIF",
    "graph.exporting": "جارٍ التصدير {p}%",
    "graph.exportSaved": "حُفظ GIF باسم {name}",
    "graph.meta": "{posts} منشورًا على مدى {span}",
    "graph.noPosts": "لا منشورات بعد. يظهر الرسم عندما تبدأ المستعمرة.",
    "graph.posts": "منشورات",
    "graph.postsCount": "{n} منشورًا",
    "graph.groupProgress": "تم {done}/{total}",
    "graph.other": "أخرى",
    "graph.coordinator": "المنسّقة",
    "graph.legendDone": "مهام تمت",
    "graph.legendSent": "رسالة أُرسلت للتو",
    "graph.legendWaiting": "في انتظار",
    "graph.legendActive": "نشط",
    "graph.legendRetired": "مُحال",
    "graph.replayStart": "الذهاب إلى البداية",
    "graph.replayPrev": "المنشور السابق",
    "graph.replayPlay": "تشغيل الإعادة",
    "graph.replayPause": "إيقاف الإعادة مؤقتًا",
    "graph.replayNext": "المنشور التالي",
    "graph.replayLive": "الذهاب إلى البث",
    "graph.zoomIn": "تكبير",
    "graph.zoomOut": "تصغير",
    "graph.fit": "ملاءمة الرسم",
    "graph.detailClose": "إغلاق التفاصيل",
    "graph.detailPosts": "{n} منشورًا",
    "graph.detailMentions": "{n} إشارة",
    "graph.detailLast": "آخر منشور",
    "graph.detailOpen": "فتح المحادثة",
    "members.noQueen": "لا ملكة بعد",
    "members.noWorkers": "لا عمّال بعد",
    "members.search": "ابحث عن الأعضاء",
    "members.active": "نشط",
    "members.retired": "مُحال",
    "members.noMatches": "لا أعضاء مطابقون.",
    "members.role.queen": "ملكة",
    "members.role.worker": "عامل",
    "members.role.verifier": "متحقّق",
    "members.role.monitor": "مراقب",
    "composer.placeholder": "راسل المستعمرة…",
    "composer.label": "الرسالة",
    "composer.to": "المستلم",
    "composer.questionWaiting": "{name} ينتظر إجابة: افتح السؤال أعلاه، والرسالة هنا لا تفتحه.",
    "composer.aWorker": "عامل",
    "composer.theQueen": "الملكة",
    "composer.target.board": "اللوحة",
    "composer.target.queen": "الملكة",
    "member.status.starting": "يبدأ",
    "member.status.working": "يعمل",
    "member.status.waiting": "في الانتظار",
    "member.status.stopped": "متوقف",
    "member.status.retired": "مُحال",
    "member.status.failed": "فشل",
    "post.kind.post": "منشور",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "يرد على المنشور #{n} لـ {who}",
    "post.kind.report": "تقرير",
    "post.kind.system": "نظام",
    "post.kind.error": "خطأ",
    "post.kind.permission": "إذن",
    "post.from.you": "أنت",
    "post.from.queen": "الملكة",
    "post.from.system": "النظام",
    "system.queenCreated": "أُنشئت ملكة لـ«{title}»",
    "system.spawned": "العامل @{name} ({role}) {placement}: {task}",
    "system.retired": "أُحيل @{name}",
    "system.permissionFor": "إذن لـ@{name}: {detail}",
    "system.errorFor": "خطأ في @{name}: {detail}",
    "system.modelFor": "@{name} يستخدم الآن {model}",
    "system.planSet": "الخطة: {summary}",
    "system.doneSummary": "تم: {summary}",
    "system.reviewAccepted": "{id} مقبولة.",
    "system.reviewRework": "{id} أُعيدت للمراجعة.",
    "system.reviewReworkNote": "{id} أُعيدت للمراجعة: {note}.",
    "system.startAck": "أُكّد بدء المستعمرة",
    "system.sharedCheckout": "في الفحص المشترك",
    "system.inPath": "في {path}",
    "statusSection.live": "مباشر",
    "statusSection.idle": "خاملة",
    "statusSection.queen": "الملكة",
    "waiting.compose": "أنشئ مستعمرة لـ ",
    "waiting.failed": "تعذّر فتح محادثة.",
    "statusSection.starting": "جارٍ بدء Colony…",
    "statusSection.empty": "لا مستعمرة",
    "statusSection.title.error": "Colony غير متاحة",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "معلّقة",
    "plan.status.doing": "قيد التنفيذ",
    "plan.status.done": "تمت",
    "plan.status.blocked": "متوقفة",
    "error.hostTimeout": "لم يجب OpenChamber في الوقت المناسب. أعد المحاولة.",
    "error.noService": "خدمة Colony تبدأ. أعد المحاولة بعد قليل.",
    "pluginInactive.title": "إضافة Colony لا تعمل",
    "pluginInactive.body": "هذا الامتداد يعمل عبر إضافة داخل OpenCode، وذلك OpenCode لم يحمّلها. لا يمكن أن تبدأ المستعمرة بدونها، والانتظار لن يغيّر ذلك.",
    "pluginInactive.fix": "افتح الإعدادات ← الإضافات: بطاقة Colony تبيّن أي حالة هذه وتعرض الحل، أضف إلى الإعدادات العامة.",
    "error.notGranted": "وافق على صلاحيات الإضافة في الإعدادات ← الإضافات.",
    "error.hostUnavailable": "فقدت اللوحة اتصالها بالمضيف.",
    "error.serviceFailed": "فشلت خدمة Colony. تحقّق من الإضافة وسجلاتها.",
    "error.colonyClosed": "آخر مستعمرة في هذا المشروع مغلقة. أعد ضبطها لبدء واحدة جديدة.",
    "error.generic": "حدث خطأ ما: {message}",
    "error.sessionGone": "تلك الجلسة لم تعد موجودة.",
    "error.tasksOpen": "أغلق المستعمرة بعد الإبلاغ عن مهامها المفتوحة ({n}) أو مراجعتها أو إلغائها.",
    "error.tasksOpenUnknown": "أغلق المستعمرة بعد الإبلاغ عن مهامها المفتوحة أو مراجعتها أو إلغائها.",
    "error.renderFailed": "تعذّر على اللوحة الرسم: {message}",
    "toast.retired": "أُحيل @{name}",
    "retire.undo": "تراجع عن الإزالة",
    "toast.unretired": "عاد @{name}.",
    "toast.unretiredPartial": "عاد @{name}؛ لم يُستعد: {lost}.",
    "toast.unretireFailed": "تعذّر استعادة @{name}. الجلسة لم تعد موجودة.",
    "retire.confirm": "هل تريد إزالة @{name}؟ ستُلغى مهمته المفتوحة.",
    "retire.confirmAction": "إزالة",
    "toast.openFailed": "افتح الملكة من الأعضاء.",
    "graph.expandAllEmpty": "لا يذكر أي منشور @all بعد، لذا لا يوجد ما يُوسَّع.",
    "graph.expandAllHint": "يرسم كل بثّ كرابط إلى كل عضو، دون عقدة @all.",
    "graph.replay": "إعادة العرض",
    "graph.replayHint": "كيف يعيد الرسم تشغيل النشاط المسجّل. يُضبط مرة ويقلّ تغييره.",
    "language.failed": "تعذّر حفظ اللغة.",
    "language.hint": "اللغة التي تكتب بها الملكة والعاملون. تبقى معرّفات المهام والحالات ومفاتيح JSON بالإنجليزية.",
    "language.title": "لغة المستعمرة",
    "models.change": "تغيير",
    "models.choose": "اختيار",
    "models.inherited": "موروث من OpenChamber",
    "models.inheritedFrom": "افتراضي OpenChamber",
    "settings.adviseReports": "أبدِ رأيًا في التقارير المشكوك فيها",
    "settings.check": "تحقّق مرة أخرى",
    "settings.statusFailed": "لا يعمل: {error}",
    "settings.statusModelUnknown": "طراز غير معروف",
    "settings.statusNoKey": "لم يُعثر على بيانات اعتماد لهذا المصدر.",
    "settings.statusReady": "يعمل · {model}",
    "settings.viaOpenChamber": "عبر OpenChamber · {source}",
    "shots.hint": "خطوات عرضها عامل بسطر خاص «Screenshot: المسار | ما تغيّر».",
    "task.reason.complete": "المهمة مغطّاة والدليل موجود",
    "task.reason.failing": "فشل اختبار أو تحقّق",
    "task.reason.missing": "جزء من المهمة لم يُعالَج",
    "task.reason.unclear": "التقرير لا يقول ما يكفي للحكم",
    "task.reason.unverified": "قد يكون العمل منجزًا لكن لا شيء يثبته",
    "task.verdict.accept": "قبول",
    "task.verdict.rework": "إعادة العمل",
    "task.verdict.unsure": "غير متأكد"
  };

  // shared/locales/he.ts
  var he = {
    "brand.title": "Colony",
    "brand.project": "פרויקט",
    "brand.noColony": "עוד אין מושבה",
    "brand.noActivity": "אין פעילות",
    "status.starting": "מתחיל",
    "status.pluginInactive": "התוסף לא פועל",
    "status.active": "פעילה",
    "status.done": "הסתיים",
    "status.idle": "בהמתנה",
    "status.error": "שגיאה",
    "counts.active": "{n} פעילים",
    "counts.posts": "{n} פוסטים",
    "metrics.active": "פעילים",
    "metrics.waiting": "ממתינים",
    "metrics.posts": "פוסטים",
    "usage.cached": "מטמון",
    "usage.tokens": "{n} קלט · {pct}% {cached}",
    "usage.hint": "עלות ההרצה הזו. פגיעות מטמון מחויבות בזול יותר.",
    "usage.lifetime": "מתחילת ההפעלה",
    "usage.lifetimeHint": "המושבה הזו התחילה לפני שמדדו הוצאות לפי מושבה, ולכן אלו סכומי ההפעלה כולה ולא של המושבה.",
    "models.searchPlaceholder": "חיפוש ספק או מודל",
    "models.anyProvider": "כל ספק",
    "models.provider": "ספק",
    "models.searchProvider": "חיפוש ספקים",
    "models.noMatches": "אין התאמות",
    "models.hasEffort": "עומק",
    "models.selected": "נבחר",
    "models.title": "מודלים",
    "models.subtitle": "המודל שמפעיל את המלכה והעובדים. נשמר ב־‎.openchamber/colony.json‎ כדי שклон יתחיל מוכן.",
    "models.queen": "מלכה",
    "models.workers": "עובדים",
    "models.effort": "עומק החשיבה",
    "models.effortDefault": "מוחלט מ־OpenChamber",
    "models.queenHint": "המלכה מתכננת, מ.delegateת ובודקת. כאן העומק משתלם.",
    "models.workersHint": "העובדים מבצעים את השינויים. בדרך כלל מודל זול מספיק.",
    "models.save": "שמירת מודלים",
    "models.saved": "בחירת המודל נשמרה לפרויקט הזה",
    "actions.openQueen": "פתיחת המלכה",
    "actions.send": "שליחה",
    "composer.sendHint": "שלח · Ctrl או Cmd + Enter",
    "questions.sendHint": "שלח תשובה זו · Ctrl או Cmd + Shift + Enter",
    "actions.retire": "שחרור",
    "actions.close": "סגירה",
    "actions.dismiss": "התעלמות",
    "actions.retry": "ניסיון חוזר",
    "actions.cancel": "ביטול",
    "tabs.overview": "סקירה",
    "tabs.board": "לוח",
    "tabs.members": "חברים",
    "tabs.graph": "גרף",
    "empty.title": "עוד אין מושבה",
    "starting.title": "טוען את המושבה",
    "starting.body": "הלוח שואל את השירות. זה נמשך רגע בהתחלה קרה.",
    "empty.body": "הפעלת מלכה מתאמת הפעלות עובדים על לוח אחד. עובדים מקבלים worktree משלהם כשהפרויקט הוא מאגר git.",
    "empty.about": "אודות המושבה",
    "overview.noGoal": "עוד אין מטרה",
    "overview.running": "רץ",
    "overview.progress": "{done} מתוך {total} משימות הושלמו",
    "overview.plan": "תוכנית",
    "overview.noPlan": "עוד אין תוכנית",
    "overview.recent": "הפוסטים האחרונים",
    "overview.noPosts": "עוד אין פוסטים",
    "overview.run": "סיום ההרצה",
    "overview.tasks": "משימות",
    "shots.title": "צילומי מסך",
    "shots.image": "צילום מסך",
    "shots.missing": "לא ניתן להציג",
    "shots.untitled": "צילום מסך",
    "empty.cta": "בקשו מושבה בצ'אט והיא תתחיל כאן.",
    "empty.tab.board": "הלוח הוא המקום שבו המושבה מדברת: פוסטים, דוחות, שאלות וסקירות בשורה אחת. הוא מתמלא ברגע שהמושבה מתחילה.",
    "empty.tab.members": "כאן מופיע כל חבר במושבה: המלכה, כל עובד, מי עובד ומי ממתין, עם המודל שכל אחד מהם מריץ.",
    "empty.tab.graph": "הקן מצייר את המושבה תוך כדי התרחשותה: חדרים לכל עבודה, מי מזכיר את מי, ושידור חוזר שאפשר לגרור.",
    "empty.tab.raw": "המצב המדויק שהתוסף מחזיק, כ-JSON, למקרה שהפאנל והמושבה חולקים על מה שקרה.",
    "empty.ctaHint": "אזכור מושבה מקשר את ההפעלה שכותבים בה. אין הפעלה שנייה לפתוח.",
    "elsewhere.title": "רץ במקום אחר",
    "elsewhere.hint": "מושבות בתיקיות אחרות במכונה הזו: worktree, שכפול, ארגז חול. פתיחה של אחת מעבירה את הפאנל לשם.",
    "elsewhere.state.active": "פעילה",
    "elsewhere.state.done": "נסגרה",
    "elsewhere.metrics": "{active} עובדים · {open} פתוחות",
    "elsewhere.noQueen": "למושבה הזו אין הפעלת מלכה לפתוח.",
    "health.blocked": "חסומה",
    "health.needs": "ממתינה לכם",
    "health.working": "עובדת",
    "health.idle": "בהמתנה",
    "health.closed": "נסגרה",
    "health.blockedDetail": "{n} דברים נעצרו",
    "health.needsDetail": "{n} החלטות אצלכם",
    "health.workingDetail": "{n} עובדים על זה",
    "health.idleDetail": "אף אחד לא עובד",
    "health.closedDetail": "ההרצה הסתיימה",
    "chart.progress": "משימות",
    "states.label": "מצבי משימות",
    "states.done": "הושלמה",
    "states.review": "בבדיקה",
    "states.doing": "בביצוע",
    "states.todo": "לעשות",
    "states.cancelled": "בוטלה",
    "spark.label": "פעילות",
    "queue.title": "ממתינה לכם",
    "queue.count": "{n} פריטים ממתינים",
    "queue.clear": "שום דבר לא ממתין",
    "queue.more": "הצג את הדוח המלא",
    "queue.files": "{n} קבצים",
    "queue.tests": "{n} מתוך {total} בדיקות עוברות",
    "queue.partial": "חלקי: נמסר חלק מהמשימה",
    "queue.failedNoReason": "ההפעלה הסתיימה בלי דוח.",
    "queue.resolve": "בוצע",
    "queue.open": "פתיחה",
    "queue.kind.question": "שאלה",
    "queue.kind.review": "דוח",
    "queue.kind.blocked": "חסום",
    "queue.kind.failed": "נכשל",
    "task.advice": "התייעצות עם Jev",
    "task.adviceAgain": "לשאול שוב",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "מודל ההחלטות לא ענה.",
    "task.adviceNotConfigured": "לא הוגדר מודל החלטות. הוסיפו אחד בהגדרות התוסף.",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "לחץ ימני על התמונה כדי לשמור.",
    "graph.gifOpen": "פתח בכרטיסייה חדשה",
    "tabs.raw": "גולמי",
    "raw.file": "קובץ",
    "raw.copy": "העתק",
    "raw.copied": "הועתק",
    "raw.copiedClipped": "הועתקו {max} התווים הראשונים; השאר לא נכנס ללוח.",
    "raw.copyFailed": "ההעתקה נכשלה",
    "raw.size": "{n} תווים",
    "raw.empty": "לא נרשמו נתונים עדיין.",
    "tabs.settings": "הגדרות",
    "settings.title": "הגדרות",
    "settings.hint": "אופציונלי. מדרג דוח מפוקפק ומסביר; ההחלטה שלכם.",
    "settings.source": "מודל החלטות",
    "settings.sourceHint": "מדרג דוח מפוקפק ומסביר מדוע. ההחלטה שלכם. אותם ספקים כמו עמוד הסיווג של OpenChamber.",
    "settings.failed": "לא ניתן לשמור את ההגדרות",
    "questions.freePlaceholder": "כתבו את התשובה",
    "questions.send": "תשובה",
    "questions.untitled": "שאלה בלי טקסט",
    "questions.dismiss": "התעלמות",
    "questions.answered": "נענה",
    "questions.dismissed": "הוסר",
    "questions.failed": "לא ניתן לענות על השאלה",
    "questions.stale": "השיחה הזו כבר לא ממתינה לתשובה.",
    "shots.inPost.one": "צילום מסך אחד",
    "shots.inPost.other": "{n} צילומי מסך",
    "task.status.todo": "לעשות",
    "task.status.doing": "בביצוע",
    "task.status.review": "בבדיקה",
    "task.status.done": "הושלמה",
    "task.status.cancelled": "בוטלה",
    "task.files": "קבצים",
    "task.accept": "אישור",
    "task.acceptAll": "אשר את כל המכוסים",
    "task.bulkCovered": "הייעוץ אישר את כל {n} הדוחות בבדיקה.",
    "toast.acceptedAll": "{n} דוחות אושרו.",
    "task.rework": "עיבוד מחדש",
    "overview.done": "ההרצה נסגרה",
    "overview.newColony": "מושבה חדשה",
    "finish.action": "סגירת המושבה",
    "finish.hint": "משחרר כל עובד",
    "finish.confirm": "לשחרר את העובדים?",
    "finish.confirmAction": "לסגור ולשחרר",
    "finish.summary": "המושבה נסגרה מהפאנל.",
    "toast.finished": "המושבה נסגרה",
    "toast.reset": "המושבה אופסה",
    "board.emptyTitle": "הלוח ריק",
    "board.search": "חיפוש בלוח",
    "board.noMatches": "אין פוסטים תואמים.",
    "board.more": "הצגת עוד",
    "graph.nest": "קן",
    "graph.focus": "מיקוד",
    "graph.focusExit": "יציאה ממיקוד",
    "graph.mentions": "אזכורים",
    "graph.even": "קצב אחיד",
    "graph.real": "זמן אמת",
    "graph.pacing": "קצב השחזור",
    "graph.speed": "מהירות השחזור",
    "graph.live": "שידור חי",
    "graph.hideInactive": "הסתרת לא פעילים",
    "graph.expandAll": "הרחבת @all",
    "graph.export": "ייצוא GIF",
    "graph.exporting": "מייצא {p}%",
    "graph.exportSaved": "ה־GIF נשמר בשם {name}",
    "graph.meta": "{posts} פוסטים לאורך {span}",
    "graph.noPosts": "עוד אין פוסטים. הגרף מופיע כשהמושבה מתחילה.",
    "graph.posts": "פוסטים",
    "graph.postsCount": "{n} פוסטים",
    "graph.groupProgress": "{done}/{total} הושלמו",
    "graph.other": "אחר",
    "graph.coordinator": "מתאם",
    "graph.legendDone": "משימות שהושלמו",
    "graph.legendSent": "הודעה שנשלחה עכשיו",
    "graph.legendWaiting": "ממתינה ל",
    "graph.legendActive": "פעיל",
    "graph.legendRetired": "שוחרר",
    "graph.replayStart": "מעבר להתחלה",
    "graph.replayPrev": "הפוסט הקודם",
    "graph.replayPlay": "הפעלת שחזור",
    "graph.replayPause": "השהיית שחזור",
    "graph.replayNext": "הפוסט הבא",
    "graph.replayLive": "מעבר לשידור חי",
    "graph.zoomIn": "הגדלה",
    "graph.zoomOut": "הקטנה",
    "graph.fit": "התאמת הגרף",
    "graph.detailClose": "סגירת פרטים",
    "graph.detailPosts": "{n} פוסטים",
    "graph.detailMentions": "{n} אזכורים",
    "graph.detailLast": "הפוסט האחרון",
    "graph.detailOpen": "פתיחת השיחה",
    "members.noQueen": "עוד אין מלכה",
    "members.noWorkers": "עוד אין עובדים",
    "members.search": "חיפוש חברים",
    "members.active": "פעילים",
    "members.retired": "משוחררים",
    "members.noMatches": "אין חברים תואמים.",
    "members.role.queen": "מלכה",
    "members.role.worker": "עובד",
    "members.role.verifier": "מאמת",
    "members.role.monitor": "צופה",
    "composer.placeholder": "הודעה למושבה…",
    "composer.label": "הודעה",
    "composer.to": "נמען",
    "composer.questionWaiting": "{name} ממתין לתשובה: פתח את השאלה למעלה, הודעה כאן לא משחררת אותה.",
    "composer.aWorker": "עובד",
    "composer.theQueen": "המלכה",
    "composer.target.board": "לוח",
    "composer.target.queen": "מלכה",
    "member.status.starting": "מתחיל",
    "member.status.working": "עובד",
    "member.status.waiting": "ממתין",
    "member.status.stopped": "נעצר",
    "member.status.retired": "שוחרר",
    "member.status.failed": "נכשל",
    "post.kind.post": "פוסט",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "משיב לפוסט #{n} מאת {who}",
    "post.kind.report": "דוח",
    "post.kind.system": "מערכת",
    "post.kind.error": "שגיאה",
    "post.kind.permission": "הרשאה",
    "post.from.you": "אתם",
    "post.from.queen": "מלכה",
    "post.from.system": "מערכת",
    "system.queenCreated": "נוצרה מלכה עבור «{title}»",
    "system.spawned": "העובד @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} שוחרר",
    "system.permissionFor": "הרשאה עבור @{name}: {detail}",
    "system.errorFor": "שגיאה ב־@{name}: {detail}",
    "system.modelFor": "@{name} משתמש כעת ב־{model}",
    "system.planSet": "תוכנית: {summary}",
    "system.doneSummary": "הסתיים: {summary}",
    "system.reviewAccepted": "{id} התקבלה.",
    "system.reviewRework": "{id} הוחזרה לעבודה.",
    "system.reviewReworkNote": "{id} הוחזרה לעבודה: {note}.",
    "system.startAck": "תחילת המושבה אושרה",
    "system.sharedCheckout": "ב־checkout המשותף",
    "system.inPath": "ב־{path}",
    "statusSection.live": "שידור חי",
    "statusSection.idle": "בהמתנה",
    "statusSection.queen": "המלכה",
    "waiting.compose": "יצירת מושבה עבור ",
    "waiting.failed": "לא ניתן לפתוח צ'אט.",
    "statusSection.starting": "מתחיל את Colony…",
    "statusSection.empty": "אין מושבה",
    "statusSection.title.error": "Colony אינה זמינה",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "ממתין",
    "plan.status.doing": "בביצוע",
    "plan.status.done": "הסתיים",
    "plan.status.blocked": "חסום",
    "error.hostTimeout": "OpenChamber לא ענה בזמן. נסו שוב.",
    "error.noService": "שירות Colony מתחיל. נסו שוב בעוד רגע.",
    "pluginInactive.title": "התוסף של Colony לא פועל",
    "pluginInactive.body": "ההרחבה הזו פועלת דרך תוסף בתוך OpenCode, וה-OpenCode הזה לא טען אותו. בלי התוסף המושבה לא יכולה להתחיל, והמתנה לא תשנה את זה.",
    "pluginInactive.fix": "פתח הגדרות ← הרחבות: הכרטיס של Colony אומר איזה מקרה זה ומציע את הפתרון, הוסף להגדרות הגלובליות.",
    "error.notGranted": "אשרו את הרשאות התוסף בהגדרות ← תוספים.",
    "error.hostUnavailable": "הפאנל איבד את החיבור למארח.",
    "error.serviceFailed": "שירות Colony נכשל. בדקו את התוסף והיומנים שלו.",
    "error.colonyClosed": "המושבה האחרונה של הפרויקט הזה נסגרה. אפס אותה כדי להתחיל חדשה.",
    "error.generic": "משהו השתבש: {message}",
    "error.sessionGone": "השיחה הזו כבר לא קיימת.",
    "error.tasksOpen": "סגור את המושבה לאחר ש-{n} המשימות הפתוחות דווחו, נבדקו או בוטלו.",
    "error.tasksOpenUnknown": "סגור את המושבה לאחר שהמשימות הפתוחות דווחו, נבדקו או בוטלו.",
    "error.renderFailed": "הלוח לא הצליח להציג: {message}",
    "toast.retired": "@{name} שוחרר",
    "retire.undo": "בטל הסרה",
    "toast.unretired": "@{name} חזר.",
    "toast.unretiredPartial": "@{name} חזר; לא שוחזר: {lost}.",
    "toast.unretireFailed": "לא ניתן היה לשחזר את @{name}. השיחה איננה.",
    "retire.confirm": "להסיר את @{name}? המשימה הפתוחה תבוטל.",
    "retire.confirmAction": "הסרה",
    "toast.openFailed": "פתחו את המלכה מהחברים.",
    "graph.expandAllEmpty": "אף פוסט עדיין לא מזכיר את @all, ולכן אין מה להרחיב.",
    "graph.expandAllHint": "מצייר כל שידור כקישור לכל חבר, בלי צומת @all.",
    "graph.replay": "הצגה חוזרת",
    "graph.replayHint": "איך הגרף משחזר את הפעילות שהוקלטה. נקבע פעם אחת וכמעט לא משתנה.",
    "language.failed": "לא ניתן היה לשמור את השפה.",
    "language.hint": "השפה שבה כותבות המלכה והעובדים. מזהי משימות, מצבים ומפתחות JSON נשארים באנגלית.",
    "language.title": "שפת המושבה",
    "models.change": "שינוי",
    "models.choose": "בחירה",
    "models.inherited": "בירושה מ-OpenChamber",
    "models.inheritedFrom": "ברירת המחדל של OpenChamber",
    "settings.adviseReports": "לתת חוות דעת על דוחות מפוקפקים",
    "settings.check": "לבדוק שוב",
    "settings.statusFailed": "לא עובד: {error}",
    "settings.statusModelUnknown": "מודל לא ידוע",
    "settings.statusNoKey": "לא נמצאו פרטי התחברות למקור הזה.",
    "settings.statusReady": "עובד · {model}",
    "settings.viaOpenChamber": "דרך OpenChamber · {source}",
    "shots.hint": 'שלבים שעובד הציג בשורה נפרדת "Screenshot: נתיב | מה השתנה".',
    "task.reason.complete": "המשימה מכוסה והראיה קיימת",
    "task.reason.failing": "בדיקה או בדיקה אוטומטית נכשלה",
    "task.reason.missing": "חלק מהמשימה לא טופל",
    "task.reason.unclear": "הדוח אומר מעט מדי כדי לשפוט",
    "task.reason.unverified": "ייתכן שהעבודה נעשתה, אבל דבר לא מוכיח זאת",
    "task.verdict.accept": "קבלה",
    "task.verdict.rework": "עבודה מחדש",
    "task.verdict.unsure": "לא בטוח"
  };

  // shared/i18n.ts
  var en = {
    "brand.title": "Colony",
    "brand.project": "Project",
    "brand.noColony": "No colony yet",
    "brand.noActivity": "No activity",
    "status.starting": "Starting",
    "status.pluginInactive": "Plugin not running",
    "status.active": "Active",
    "status.done": "Done",
    "status.idle": "Idle",
    "status.error": "Error",
    "counts.active": "{n} active",
    "counts.posts": "{n} posts",
    "metrics.active": "active",
    "metrics.waiting": "waiting",
    "metrics.posts": "posts",
    "usage.cached": "cached",
    "usage.tokens": "{n} in · {pct}% {cached}",
    "usage.hint": "What this run cost. Cache hits are billed lower.",
    "usage.lifetime": "since the session began",
    "usage.lifetimeHint": "This colony was started before spending was measured per colony, so these are the whole session's totals, not the colony's own.",
    "models.change": "Change",
    "models.choose": "Choose",
    "models.inherited": "Inherited from OpenChamber",
    "models.inheritedFrom": "OpenChamber default",
    "models.searchPlaceholder": "Search provider or model",
    "models.anyProvider": "Any provider",
    "models.provider": "Provider",
    "models.searchProvider": "Search providers",
    "models.noMatches": "Nothing matches",
    "models.hasEffort": "effort",
    "models.selected": "chosen",
    "models.title": "Models",
    "models.subtitle": "What the queen and workers run on. Saved in .openchamber/colony.json, so a clone starts configured.",
    "models.queen": "Queen",
    "models.workers": "Workers",
    "models.effort": "Reasoning effort",
    "models.effortDefault": "Inherited from OpenChamber",
    "models.queenHint": "The queen plans, delegates and reviews. Depth pays off here.",
    "models.workersHint": "Workers do the edits. A cheaper model is usually enough.",
    "models.save": "Save models",
    "models.saved": "Model choice saved for this project",
    "actions.openQueen": "Open queen",
    "actions.send": "Send",
    "composer.sendHint": "Send · Ctrl or Cmd + Enter",
    "questions.sendHint": "Send this answer · Ctrl or Cmd + Shift + Enter",
    "actions.retire": "Retire",
    "actions.close": "Close",
    "actions.dismiss": "Dismiss",
    "actions.retry": "Retry",
    "actions.cancel": "Cancel",
    "tabs.overview": "Overview",
    "tabs.board": "Board",
    "tabs.members": "Members",
    "tabs.graph": "Graph",
    "empty.title": "No colony yet",
    "starting.title": "Loading the colony",
    "starting.body": "The panel is asking the service. This takes a moment on a cold start.",
    "empty.body": "A queen session coordinates worker sessions on one board. Workers get their own worktree when the project is a git repository.",
    "empty.about": "About the colony",
    "overview.noGoal": "No goal yet",
    "overview.running": "Running",
    "overview.progress": "{done} of {total} tasks done",
    "overview.plan": "Plan",
    "overview.noPlan": "No plan yet",
    "overview.recent": "Latest posts",
    "overview.noPosts": "No posts yet",
    "overview.run": "End the run",
    "overview.tasks": "Tasks",
    "shots.title": "Screenshots",
    "shots.hint": 'Steps a worker showed with "Screenshot: path | what changed" on its own line.',
    "shots.image": "Screenshot",
    "shots.missing": "Cannot show",
    "shots.untitled": "Screenshot",
    "empty.cta": "Ask for a colony in the chat and it starts here.",
    "empty.tab.board": "The board is where the colony talks: posts, reports, questions and reviews, in one line. It fills the moment a run starts.",
    "empty.tab.members": "Every member of the run appears here: the queen, each worker, who is working and who is waiting, with the model each one runs on.",
    "empty.tab.graph": "The nest draws the run as it happens: chambers for each piece of work, who mentions whom, and a replay you can scrub through.",
    "empty.tab.raw": "The exact state the plugin holds, as JSON, for when the panel and the colony disagree about what happened.",
    "empty.ctaHint": "Mentioning a colony binds the session you are writing in. There is no second session to open.",
    "elsewhere.title": "Running elsewhere",
    "elsewhere.hint": "Colonies in other directories on this machine: a worktree, a clone, a sandbox. Opening one moves the panel there.",
    "elsewhere.state.active": "active",
    "elsewhere.state.done": "closed",
    "elsewhere.metrics": "{active} working · {open} open",
    "elsewhere.noQueen": "That colony has no queen session to open.",
    "health.blocked": "Blocked",
    "health.needs": "Waiting on you",
    "health.working": "Working",
    "health.idle": "Idle",
    "health.closed": "Closed",
    "health.blockedDetail": "{n} thing(s) stopped",
    "health.needsDetail": "{n} decision(s) are yours",
    "health.workingDetail": "{n} worker(s) on it",
    "health.idleDetail": "Nobody is working",
    "health.closedDetail": "The run is finished",
    "chart.progress": "Tasks",
    "states.label": "Task states",
    "states.done": "Done",
    "states.review": "Review",
    "states.doing": "Doing",
    "states.todo": "To do",
    "states.cancelled": "Cancelled",
    "spark.label": "Activity",
    "queue.title": "Waiting on you",
    "queue.count": "{n} item(s) waiting",
    "queue.clear": "Nothing is waiting",
    "queue.more": "Show the whole report",
    "queue.files": "{n} files",
    "queue.tests": "{n} of {total} tests pass",
    "queue.partial": "Partial: delivered part of the task",
    "queue.failedNoReason": "The session ended without a report.",
    "queue.resolve": "Done",
    "queue.open": "Open",
    "queue.kind.question": "question",
    "queue.kind.review": "report",
    "queue.kind.blocked": "blocked",
    "queue.kind.failed": "failed",
    "task.advice": "Consult Jev",
    "task.adviceAgain": "Ask again",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "The decision model gave no answer.",
    "task.reason.complete": "the task is covered and the evidence is there",
    "task.reason.unverified": "the work may be done, but nothing proves it",
    "task.reason.missing": "part of the task is not addressed",
    "task.reason.failing": "a test or check failed",
    "task.reason.unclear": "the report does not say enough to judge",
    "task.verdict.accept": "accept",
    "task.verdict.rework": "rework",
    "task.verdict.unsure": "not sure",
    "task.adviceNotConfigured": "No decision model configured. Add one in the extension settings.",
    "tabs.raw": "Raw",
    "raw.file": "File",
    "raw.copy": "Copy",
    "raw.copied": "Copied",
    "raw.copiedClipped": "Copied the first {max} characters; the rest does not fit in the clipboard.",
    "raw.copyFailed": "Could not copy",
    "raw.size": "{n} characters",
    "raw.empty": "No data recorded yet.",
    "tabs.settings": "Settings",
    "settings.title": "Settings",
    "settings.hint": "Optional. Scores a doubtful report and explains; you still decide.",
    "settings.source": "Decision model",
    "settings.adviseReports": "Advise on doubtful reports",
    "settings.viaOpenChamber": "via OpenChamber · {source}",
    "settings.sourceHint": "Scores a doubtful report and explains why. You still decide. Uses the Jev source OpenChamber already routes to, so there is nothing to configure here.",
    "settings.statusReady": "Working · {model}",
    "settings.statusNoKey": "No credential found for this source.",
    "settings.statusFailed": "Not working: {error}",
    "settings.statusModelUnknown": "unknown model",
    "settings.check": "Check again",
    "language.title": "Colony language",
    "language.hint": "The language the queen and workers write in. Task ids, states and JSON keys stay in English.",
    "language.failed": "The language could not be saved.",
    "settings.failed": "Could not save the settings",
    "questions.freePlaceholder": "Type the answer",
    "questions.send": "Answer",
    "questions.untitled": "A question with no text",
    "questions.dismiss": "Dismiss",
    "questions.answered": "Answered",
    "questions.dismissed": "Dismissed",
    "questions.failed": "Could not answer the question",
    "questions.stale": "That session is no longer waiting for an answer.",
    "shots.inPost.one": "1 screenshot",
    "shots.inPost.other": "{n} screenshots",
    "task.status.todo": "todo",
    "task.status.doing": "doing",
    "task.status.review": "in review",
    "task.status.done": "done",
    "task.status.cancelled": "cancelled",
    "task.files": "files",
    "task.accept": "Accept",
    "task.acceptAll": "Accept all covered",
    "task.bulkCovered": "The advice passed all {n} reports in review.",
    "toast.acceptedAll": "{n} reports accepted.",
    "task.rework": "Rework",
    "overview.done": "Run closed",
    "overview.newColony": "New colony",
    "finish.action": "Close colony",
    "finish.hint": "Archives every worker",
    "finish.confirm": "Archive the workers?",
    "finish.confirmAction": "Close and archive",
    "finish.summary": "Colony closed from the panel.",
    "toast.finished": "Colony closed",
    "toast.reset": "Colony reset",
    "board.emptyTitle": "The board is empty",
    "board.search": "Search the board",
    "board.noMatches": "No posts match.",
    "board.more": "Show more",
    "graph.nest": "Nest",
    "graph.focus": "Focus",
    "graph.focusExit": "Exit focus",
    "graph.mentions": "Mentions",
    "graph.even": "Even pacing",
    "graph.real": "Real time",
    "graph.pacing": "Replay pacing",
    "graph.speed": "Replay speed",
    "graph.replay": "Replay",
    "graph.replayHint": "How the graph plays back recorded activity. Set once and rarely changed.",
    "graph.live": "Live",
    "graph.hideInactive": "Hide inactive",
    "graph.expandAll": "Expand @all",
    "graph.expandAllHint": "Draws each broadcast as a link to every member, with no @all node.",
    "graph.expandAllEmpty": "No post mentions @all yet, so there is nothing to expand.",
    "graph.export": "Export GIF",
    "graph.exporting": "Exporting {p}%",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Right-click the image to save it.",
    "graph.gifOpen": "Open in a new tab",
    "graph.exportSaved": "GIF saved as {name}",
    "graph.meta": "{posts} posts over {span}",
    "graph.noPosts": "No posts yet. The graph appears when the colony starts.",
    "graph.posts": "posts",
    "graph.postsCount": "{n} posts",
    "graph.groupProgress": "{done}/{total} done",
    "graph.other": "Other",
    "graph.coordinator": "Coordinator",
    "graph.legendDone": "Tasks done",
    "graph.legendSent": "Message just sent",
    "graph.legendWaiting": "Waiting on",
    "graph.legendActive": "Active",
    "graph.legendRetired": "Retired",
    "graph.replayStart": "Go to start",
    "graph.replayPrev": "Previous post",
    "graph.replayPlay": "Play replay",
    "graph.replayPause": "Pause replay",
    "graph.replayNext": "Next post",
    "graph.replayLive": "Go live",
    "graph.zoomIn": "Zoom in",
    "graph.zoomOut": "Zoom out",
    "graph.fit": "Fit graph",
    "graph.detailClose": "Close details",
    "graph.detailPosts": "{n} posts",
    "graph.detailMentions": "{n} mentions",
    "graph.detailLast": "Last post",
    "graph.detailOpen": "Open conversation",
    "members.noQueen": "No queen yet",
    "members.noWorkers": "No workers yet",
    "members.search": "Search members",
    "members.active": "Active",
    "members.retired": "Retired",
    "members.noMatches": "No members match.",
    "members.role.queen": "queen",
    "members.role.worker": "worker",
    "members.role.verifier": "verifier",
    "members.role.monitor": "monitor",
    "composer.placeholder": "Message the colony…",
    "composer.label": "Message",
    "composer.to": "Recipient",
    "composer.questionWaiting": "{name} is waiting for an answer: open the question above, a post here does not unblock it.",
    "composer.aWorker": "A worker",
    "composer.theQueen": "The queen",
    "composer.target.board": "Board",
    "composer.target.queen": "Queen",
    "member.status.starting": "starting",
    "member.status.working": "working",
    "member.status.waiting": "waiting",
    "member.status.stopped": "stopped",
    "member.status.retired": "retired",
    "member.status.failed": "failed",
    "post.kind.post": "post",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Answers post #{n} by {who}",
    "post.kind.report": "report",
    "post.kind.system": "system",
    "post.kind.error": "error",
    "post.kind.permission": "permission",
    "post.from.you": "You",
    "post.from.queen": "Queen",
    "post.from.system": "System",
    "system.queenCreated": "Queen created for “{title}”",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} retired",
    "system.permissionFor": "Permission for @{name}: {detail}",
    "system.errorFor": "Error in @{name}: {detail}",
    "system.modelFor": "@{name} now uses {model}",
    "system.planSet": "Plan: {summary}",
    "system.doneSummary": "Done: {summary}",
    "system.reviewAccepted": "{id} accepted.",
    "system.reviewRework": "{id} sent back for rework.",
    "system.reviewReworkNote": "{id} sent back for rework: {note}.",
    "system.startAck": "Colony start acknowledged",
    "system.sharedCheckout": "in the shared checkout",
    "system.inPath": "in {path}",
    "statusSection.live": "Live",
    "statusSection.idle": "Idle",
    "statusSection.queen": "The queen",
    "waiting.compose": "Create a colony to ",
    "waiting.failed": "Could not open a chat.",
    "statusSection.starting": "Starting Colony…",
    "statusSection.empty": "No colony",
    "statusSection.title.error": "Colony unavailable",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Pending",
    "plan.status.doing": "In progress",
    "plan.status.done": "Done",
    "plan.status.blocked": "Blocked",
    "error.hostTimeout": "OpenChamber did not answer in time. Try again.",
    "error.noService": "The colony service is starting. Try again in a moment.",
    "pluginInactive.title": "The Colony plugin is not running",
    "pluginInactive.body": "This extension works through a plugin inside OpenCode, and that OpenCode did not load it. The colony cannot start without it, and waiting will not change that.",
    "pluginInactive.fix": "Open Settings → Extensions: the Colony card says which case this is and offers the fix, Add to global config.",
    "error.notGranted": "Approve the extension capabilities in Settings → Extensions.",
    "error.hostUnavailable": "The panel lost its connection to the host.",
    "error.serviceFailed": "The colony service failed. Check the extension and its logs.",
    "error.colonyClosed": "This project's last colony is closed. Reset it to start a new one.",
    "error.generic": "Something went wrong: {message}",
    "error.sessionGone": "That session is gone.",
    "error.tasksOpen": "Close the colony after its {n} open task(s) are reported, reviewed or cancelled.",
    "error.tasksOpenUnknown": "Close the colony after its open tasks are reported, reviewed or cancelled.",
    "error.renderFailed": "The panel could not draw: {message}",
    "toast.retired": "@{name} retired",
    "retire.undo": "Undo retire",
    "toast.unretired": "@{name} is back.",
    "toast.unretiredPartial": "@{name} is back; not restored: {lost}.",
    "toast.unretireFailed": "@{name} could not be restored. The session is gone.",
    "retire.confirm": "Retire @{name}? Their open task is cancelled.",
    "retire.confirmAction": "Retire",
    "toast.openFailed": "Open the queen from Members."
  };
  var es = {
    "brand.title": "Colony",
    "brand.project": "Proyecto",
    "brand.noColony": "Aún sin colonia",
    "brand.noActivity": "Sin actividad",
    "status.starting": "Iniciando",
    "status.pluginInactive": "Plugin sin arrancar",
    "status.active": "Activo",
    "status.done": "Terminado",
    "status.idle": "Inactivo",
    "status.error": "Error",
    "counts.active": "{n} activos",
    "counts.posts": "{n} posts",
    "metrics.active": "activos",
    "metrics.waiting": "en espera",
    "metrics.posts": "posts",
    "usage.cached": "en caché",
    "usage.tokens": "{n} de entrada · {pct}% {cached}",
    "usage.hint": "Lo que ha costado esta ejecución. Las cachés se facturan más baratas.",
    "usage.lifetime": "desde que empezó la sesión",
    "usage.lifetimeHint": "Esta colonia empezó antes de que se midiera el gasto por colonia, así que son los totales de toda la sesión, no los de la colonia.",
    "models.change": "Cambiar",
    "models.choose": "Elegir",
    "models.inherited": "Heredado de OpenChamber",
    "models.inheritedFrom": "Valor de OpenChamber",
    "models.searchPlaceholder": "Buscar proveedor o modelo",
    "models.anyProvider": "Cualquier proveedor",
    "models.provider": "Proveedor",
    "models.searchProvider": "Buscar proveedor",
    "models.noMatches": "Nada coincide",
    "models.hasEffort": "esfuerzo",
    "models.selected": "elegido",
    "models.title": "Modelos",
    "models.subtitle": "Con qué corren la reina y los workers. Se guarda en .openchamber/colony.json, así un clon arranca configurado.",
    "models.queen": "Reina",
    "models.workers": "Workers",
    "models.effort": "Esfuerzo de razonamiento",
    "models.effortDefault": "Heredado de OpenChamber",
    "models.queenHint": "La reina planifica, delega y revisa. Aquí compensa la profundidad.",
    "models.workersHint": "Los workers hacen las ediciones. Suele bastar un modelo más barato.",
    "models.save": "Guardar modelos",
    "models.saved": "Elección de modelos guardada para este proyecto",
    "actions.openQueen": "Abrir reina",
    "actions.send": "Enviar",
    "composer.sendHint": "Enviar · Ctrl o Cmd + Intro",
    "questions.sendHint": "Enviar esta respuesta · Ctrl o Cmd + Mayús + Intro",
    "actions.retire": "Retirar",
    "actions.close": "Cerrar",
    "actions.dismiss": "Descartar",
    "actions.retry": "Reintentar",
    "actions.cancel": "Cancelar",
    "tabs.overview": "Resumen",
    "tabs.board": "Tablero",
    "tabs.members": "Miembros",
    "tabs.graph": "Grafo",
    "empty.title": "Aún sin colonia",
    "starting.title": "Cargando la colonia",
    "starting.body": "El panel está preguntando al servicio. En un arranque en frío tarda un momento.",
    "empty.body": "Una sesión reina coordina las de los workers en un tablero. Los workers reciben su worktree si el proyecto es un repositorio git.",
    "empty.about": "Qué es la colonia",
    "overview.noGoal": "Aún sin objetivo",
    "overview.running": "En marcha",
    "overview.progress": "{done} de {total} tareas hechas",
    "overview.plan": "Plan",
    "overview.noPlan": "Aún sin plan",
    "overview.recent": "Últimos posts",
    "overview.noPosts": "Aún sin posts",
    "overview.run": "Cerrar la ejecución",
    "overview.tasks": "Tareas",
    "shots.title": "Capturas",
    "shots.hint": 'Pasos que un worker mostró con "Screenshot: ruta | qué cambió" en su propia línea.',
    "shots.image": "Captura",
    "shots.missing": "No se puede mostrar",
    "shots.untitled": "Captura",
    "empty.cta": "Pide una colonia en el chat y empieza aquí.",
    "empty.tab.board": "El tablero es donde habla la colonia: mensajes, reportes, preguntas y revisiones, en una sola línea. Se llena en cuanto arranca una colonia.",
    "empty.tab.members": "Aquí aparece cada miembro de la colonia: la reina, cada worker, quién trabaja y quién espera, con el modelo de cada uno.",
    "empty.tab.graph": "El hormiguero dibuja la colonia mientras ocurre: cámaras para cada trabajo, quién menciona a quién, y una repetición que puedes recorrer.",
    "empty.tab.raw": "El estado exacto que guarda el plugin, en JSON, para cuando el panel y la colonia no coinciden en lo que pasó.",
    "empty.ctaHint": "Mencionar una colonia vincula la sesión en la que escribes. No hay una segunda sesión que abrir.",
    "elsewhere.title": "Corriendo en otro sitio",
    "elsewhere.hint": "Colonias en otros directorios de esta máquina: un worktree, un clon, un sandbox. Al abrir una, el panel se mueve allí.",
    "elsewhere.state.active": "activa",
    "elsewhere.state.done": "cerrada",
    "elsewhere.metrics": "{active} trabajando · {open} abiertas",
    "elsewhere.noQueen": "Esa colonia no tiene sesión de reina que abrir.",
    "health.blocked": "Bloqueada",
    "health.needs": "Esperando por ti",
    "health.working": "Trabajando",
    "health.idle": "En reposo",
    "health.closed": "Cerrada",
    "health.blockedDetail": "{n} cosa(s) paradas",
    "health.needsDetail": "{n} decisión(es) son tuyas",
    "health.workingDetail": "{n} worker(s) en ello",
    "health.idleDetail": "Nadie está trabajando",
    "health.closedDetail": "La ejecución ha terminado",
    "chart.progress": "Tareas",
    "states.label": "Estados de las tareas",
    "states.done": "Hechas",
    "states.review": "En revisión",
    "states.doing": "En curso",
    "states.todo": "Por hacer",
    "states.cancelled": "Canceladas",
    "spark.label": "Actividad",
    "queue.title": "Esperando por ti",
    "queue.count": "{n} elemento(s) en espera",
    "queue.clear": "Nada pendiente",
    "queue.more": "Ver el informe entero",
    "queue.files": "{n} archivos",
    "queue.tests": "{n} de {total} pruebas pasan",
    "queue.partial": "Parcial: entregó parte de la tarea",
    "queue.failedNoReason": "La sesión terminó sin informe.",
    "queue.resolve": "Hecho",
    "queue.open": "Abrir",
    "queue.kind.question": "pregunta",
    "queue.kind.review": "informe",
    "queue.kind.blocked": "bloqueo",
    "queue.kind.failed": "fallo",
    "task.advice": "Consultar a Jev",
    "task.adviceAgain": "Preguntar otra vez",
    "task.adviceResult": "{pct}% · {reason}",
    "task.adviceUnavailable": "El modelo de decisión no dio respuesta.",
    "task.reason.complete": "la tarea está cubierta y la evidencia está ahí",
    "task.reason.unverified": "el trabajo puede estar hecho, pero nada lo demuestra",
    "task.reason.missing": "parte de la tarea no está atendida",
    "task.reason.failing": "una prueba o comprobación falló",
    "task.reason.unclear": "el informe no dice lo suficiente para juzgar",
    "task.verdict.accept": "aceptar",
    "task.verdict.rework": "rehacer",
    "task.verdict.unsure": "no está seguro",
    "task.adviceNotConfigured": "No hay modelo de decisión configurado. Añádelo en los ajustes de la extensión.",
    "tabs.raw": "Datos",
    "raw.file": "Fichero",
    "raw.copy": "Copiar",
    "raw.copied": "Copiado",
    "raw.copiedClipped": "Copiados los primeros {max} caracteres; el resto no cabe en el portapapeles.",
    "raw.copyFailed": "No se pudo copiar",
    "raw.size": "{n} caracteres",
    "raw.empty": "Aún no hay datos registrados.",
    "tabs.settings": "Ajustes",
    "settings.title": "Ajustes",
    "settings.hint": "Opcional. Puntúa un informe dudoso y explica; tú decides.",
    "settings.source": "Modelo de decisión",
    "settings.adviseReports": "Aconsejar en informes dudosos",
    "settings.viaOpenChamber": "vía OpenChamber · {source}",
    "settings.sourceHint": "Puntúa un informe dudoso y explica por qué. Tú decides. Usa la fuente de Jev a la que OpenChamber ya enruta, así que aquí no hay nada que configurar.",
    "settings.statusReady": "Funciona · {model}",
    "settings.statusNoKey": "No se encontró credencial para esta fuente.",
    "settings.statusFailed": "No funciona: {error}",
    "settings.statusModelUnknown": "modelo desconocido",
    "settings.check": "Comprobar de nuevo",
    "language.title": "Idioma de la colonia",
    "language.hint": "El idioma en el que escriben la reina y los workers. Los ids de tarea, los estados y las claves JSON siguen en inglés.",
    "language.failed": "No se pudo guardar el idioma.",
    "settings.failed": "No se pudieron guardar los ajustes",
    "questions.freePlaceholder": "Escribe la respuesta",
    "questions.send": "Responder",
    "questions.untitled": "Una pregunta sin texto",
    "questions.dismiss": "Descartar",
    "questions.answered": "Respondida",
    "questions.dismissed": "Descartada",
    "questions.failed": "No se pudo responder la pregunta",
    "questions.stale": "Esa sesión ya no espera respuesta.",
    "shots.inPost.one": "1 captura",
    "shots.inPost.other": "{n} capturas",
    "task.status.todo": "pendiente",
    "task.status.doing": "en curso",
    "task.status.review": "en revisión",
    "task.status.done": "hecha",
    "task.status.cancelled": "cancelada",
    "task.files": "archivos",
    "task.accept": "Aceptar",
    "task.acceptAll": "Aceptar todos los cubiertos",
    "task.bulkCovered": "El consejo aprobó los {n} informes en revisión.",
    "toast.acceptedAll": "{n} informes aceptados.",
    "task.rework": "Rehacer",
    "overview.done": "Ejecución cerrada",
    "overview.newColony": "Nueva colonia",
    "finish.action": "Cerrar colonia",
    "finish.hint": "Archiva a todos los workers",
    "finish.confirm": "¿Archivar a los workers?",
    "finish.confirmAction": "Cerrar y archivar",
    "finish.summary": "Colonia cerrada desde el panel.",
    "toast.finished": "Colonia cerrada",
    "toast.reset": "Colonia reiniciada",
    "board.emptyTitle": "El tablero está vacío",
    "board.search": "Buscar en el tablero",
    "board.noMatches": "Ningún post coincide.",
    "board.more": "Ver más",
    "graph.nest": "Hormiguero",
    "graph.focus": "Enfocar",
    "graph.focusExit": "Salir del foco",
    "graph.mentions": "Menciones",
    "graph.even": "Ritmo uniforme",
    "graph.real": "Tiempo real",
    "graph.pacing": "Ritmo del replay",
    "graph.speed": "Velocidad del replay",
    "graph.replay": "Reproducción",
    "graph.replayHint": "Cómo reproduce el grafo la actividad grabada. Se ajusta una vez y rara vez se cambia.",
    "graph.live": "En vivo",
    "graph.hideInactive": "Ocultar inactivos",
    "graph.expandAll": "Expandir @all",
    "graph.expandAllHint": "Dibuja cada emisión como enlace a todos los miembros, sin nodo @all.",
    "graph.expandAllEmpty": "Ningún post menciona @all todavía, así que no hay nada que expandir.",
    "graph.export": "Exportar GIF",
    "graph.exporting": "Exportando {p}%",
    "graph.gifSize": "{n} KB",
    "graph.gifHint": "Clic derecho en la imagen para guardarla.",
    "graph.gifOpen": "Abrir en una pestaña nueva",
    "graph.exportSaved": "GIF guardado como {name}",
    "graph.meta": "{posts} posts en {span}",
    "graph.noPosts": "Aún no hay posts. El grafo aparece cuando arranca la colonia.",
    "graph.posts": "posts",
    "graph.postsCount": "{n} posts",
    "graph.groupProgress": "{done}/{total} hechas",
    "graph.other": "Otros",
    "graph.coordinator": "Coordinadora",
    "graph.legendDone": "Tareas hechas",
    "graph.legendSent": "Mensaje recién enviado",
    "graph.legendWaiting": "Esperando a",
    "graph.legendActive": "Activo",
    "graph.legendRetired": "Retirado",
    "graph.replayStart": "Ir al inicio",
    "graph.replayPrev": "Post anterior",
    "graph.replayPlay": "Reproducir replay",
    "graph.replayPause": "Pausar replay",
    "graph.replayNext": "Post siguiente",
    "graph.replayLive": "Ir a vivo",
    "graph.zoomIn": "Acercar",
    "graph.zoomOut": "Alejar",
    "graph.fit": "Ajustar grafo",
    "graph.detailClose": "Cerrar detalle",
    "graph.detailPosts": "{n} posts",
    "graph.detailMentions": "{n} menciones",
    "graph.detailLast": "Último post",
    "graph.detailOpen": "Abrir conversación",
    "members.noQueen": "Aún sin reina",
    "members.noWorkers": "Aún sin workers",
    "members.search": "Buscar miembros",
    "members.active": "Activos",
    "members.retired": "Retirados",
    "members.noMatches": "Ningún miembro coincide.",
    "members.role.queen": "reina",
    "members.role.worker": "worker",
    "members.role.verifier": "verificador",
    "members.role.monitor": "monitor",
    "composer.placeholder": "Escribe a la colonia…",
    "composer.label": "Mensaje",
    "composer.to": "Destinatario",
    "composer.questionWaiting": "{name} espera una respuesta: ábrela arriba, un mensaje aquí no la desbloquea.",
    "composer.aWorker": "Un worker",
    "composer.theQueen": "La reina",
    "composer.target.board": "Tablero",
    "composer.target.queen": "Reina",
    "member.status.starting": "iniciando",
    "member.status.working": "trabajando",
    "member.status.waiting": "en espera",
    "member.status.stopped": "parado",
    "member.status.retired": "retirado",
    "member.status.failed": "fallido",
    "post.kind.post": "post",
    "post.repliesTo": "↳ #{n}",
    "post.repliesToFull": "Responde al post #{n} de {who}",
    "post.kind.report": "reporte",
    "post.kind.system": "sistema",
    "post.kind.error": "error",
    "post.kind.permission": "permiso",
    "post.from.you": "Tú",
    "post.from.queen": "Reina",
    "post.from.system": "Sistema",
    "system.queenCreated": "Reina creada para «{title}»",
    "system.spawned": "Worker @{name} ({role}) {placement}: {task}",
    "system.retired": "@{name} retirado",
    "system.permissionFor": "Permiso para @{name}: {detail}",
    "system.errorFor": "Error en @{name}: {detail}",
    "system.modelFor": "@{name} ahora usa {model}",
    "system.planSet": "Plan: {summary}",
    "system.doneSummary": "Hecho: {summary}",
    "system.reviewAccepted": "{id} aceptada.",
    "system.reviewRework": "{id} devuelta para rehacer.",
    "system.reviewReworkNote": "{id} devuelta para rehacer: {note}.",
    "system.startAck": "Inicio de la colonia confirmado",
    "system.sharedCheckout": "en el checkout compartido",
    "system.inPath": "en {path}",
    "statusSection.live": "En vivo",
    "statusSection.idle": "En espera",
    "statusSection.queen": "La reina",
    "waiting.compose": "Crea una colonia para ",
    "waiting.failed": "No se pudo abrir un chat.",
    "statusSection.starting": "Iniciando Colony…",
    "statusSection.empty": "Sin colonia",
    "statusSection.title.error": "Colony no disponible",
    "statusSection.lastPost": "#{seq} {from}: {text}",
    "plan.status.todo": "Pendiente",
    "plan.status.doing": "En curso",
    "plan.status.done": "Hecho",
    "plan.status.blocked": "Bloqueado",
    "error.hostTimeout": "OpenChamber no respondió a tiempo. Reintenta.",
    "error.noService": "El servicio de Colony está arrancando. Reintenta en un momento.",
    "pluginInactive.title": "El plugin de Colony no está en marcha",
    "pluginInactive.body": "Esta extensión funciona con un plugin dentro de OpenCode, y ese OpenCode no lo ha cargado. La colonia no puede arrancar sin él, y esperar no lo va a cambiar.",
    "pluginInactive.fix": "Abre Ajustes → Extensiones: la tarjeta de Colony dice qué caso es y ofrece la solución, Añadir a la configuración global.",
    "error.notGranted": "Aprueba las capacidades de la extensión en Settings → Extensions.",
    "error.hostUnavailable": "El panel perdió la conexión con el host.",
    "error.serviceFailed": "El servicio de Colony falló. Revisa la extensión y sus logs.",
    "error.colonyClosed": "La última colonia de este proyecto está cerrada. Reiníciala para empezar otra.",
    "error.generic": "Algo falló: {message}",
    "error.sessionGone": "Esa sesión ya no existe.",
    "error.tasksOpen": "Cierra la colonia cuando sus {n} tareas abiertas estén informadas, revisadas o canceladas.",
    "error.tasksOpenUnknown": "Cierra la colonia cuando sus tareas abiertas estén informadas, revisadas o canceladas.",
    "error.renderFailed": "El panel no pudo dibujarse: {message}",
    "toast.retired": "@{name} retirado",
    "retire.undo": "Deshacer retirada",
    "toast.unretired": "@{name} vuelve.",
    "toast.unretiredPartial": "@{name} vuelve; sin restaurar: {lost}.",
    "toast.unretireFailed": "No se pudo restaurar a @{name}. La sesión ya no está.",
    "retire.confirm": "¿Retirar a @{name}? Su tarea abierta se cancela.",
    "retire.confirmAction": "Retirar",
    "toast.openFailed": "Abre la reina desde Miembros."
  };
  var messages = {
    en,
    es,
    de,
    fr,
    nl,
    "pt-BR": ptBR,
    "zh-CN": zhCN,
    "zh-TW": zhTW,
    uk,
    ko,
    pl,
    ja,
    tr,
    ar,
    he
  };
  var aliases = { zh: "zh-CN", pt: "pt-BR", he: "he", iw: "he" };
  function canonicalLocale(locale) {
    const normalized = String(locale ?? "en").trim().replace(/_/g, "-").toLowerCase();
    if (aliases[normalized])
      return aliases[normalized];
    const exact = Object.keys(messages).find((k) => k.toLowerCase() === normalized);
    if (exact)
      return exact;
    return normalized;
  }
  function makeTranslator(locale) {
    const canonical = canonicalLocale(locale);
    const base = canonical.split("-")[0] ?? "en";
    const dict = messages[canonical] ?? messages[base] ?? en;
    return (key, vars) => {
      const template = dict[key] ?? en[key] ?? key;
      if (!vars)
        return template;
      return template.replace(/\{([a-z0-9_]+)\}/gi, (_, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : `{${name}}`);
    };
  }

  // shared/shots.ts
  var SHOT_RE = /^\s*Screenshot:\s*(\S+?)(?:\s*\|\s*(.*))?\s*$/i;
  function stripShots(text) {
    return String(text ?? "").split(`
`).filter((line) => !SHOT_RE.test(line)).join(`
`).replace(/\n{3,}/g, `

`).trim();
  }

  // shared/postText.ts
  function localizePlacement(placement, t) {
    if (/shared checkout/i.test(placement))
      return t("system.sharedCheckout");
    if (placement.startsWith("in "))
      return t("system.inPath", { path: placement.slice(3) });
    return placement;
  }
  function displayPostText(post, t, hideShots = false) {
    const source = hideShots ? stripShots(post.text) : post.text;
    if (post.kind !== "system" && post.kind !== "permission" && post.kind !== "error") {
      return source;
    }
    const text = source;
    const rules = [
      [/^\[colony\] queen created for "([\s\S]+)"$/, (m) => t("system.queenCreated", { title: m[1] })],
      [
        /^\[spawn\] @([a-z0-9-]+) \(([^)]+)\) (in .*?): ([\s\S]*)$/,
        (m) => t("system.spawned", {
          name: m[1],
          role: m[2],
          placement: localizePlacement(m[3], t),
          task: m[4]
        })
      ],
      [/^\[retire\] @([a-z0-9-]+) archived$/, (m) => t("system.retired", { name: m[1] })],
      [/^\[needs permission\] @([a-z0-9-]+): ([\s\S]*)$/, (m) => t("system.permissionFor", { name: m[1], detail: m[2] })],
      [/^\[error\] @([a-z0-9-]+): ([\s\S]*)$/, (m) => t("system.errorFor", { name: m[1], detail: m[2] })],
      [/^\[model\] @([a-z0-9-]+) -> ([\s\S]*)$/, (m) => t("system.modelFor", { name: m[1], model: m[2] })],
      [/^\[plan\] ([\s\S]*)$/, (m) => t("system.planSet", { summary: m[1] })],
      [/^\[done\] ([\s\S]*)$/, (m) => t("system.doneSummary", { summary: m[1] })],
      [
        /^\[review\] ([A-Z0-9][A-Z0-9-]*) (accepted|sent back)(?:: ([\s\S]*))?$/,
        (m) => {
          if (m[2] === "accepted")
            return t("system.reviewAccepted", { id: m[1] });
          return m[3] ? t("system.reviewReworkNote", { id: m[1], note: m[3] }) : t("system.reviewRework", { id: m[1] });
        }
      ],
      [/^\[colony\] start acknowledged$/, () => t("system.startAck")]
    ];
    for (const [pattern, render] of rules) {
      const match = text.match(pattern);
      if (match)
        return render(match);
    }
    const prefix = text.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
    if (prefix) {
      const key = `system.${prefix[1]}`;
      const label = t(key);
      if (label !== key)
        return `[${label}] ${prefix[2]}`;
    }
    return text;
  }

  // shared/theme-fallback.ts
  var FALLBACK_TOKENS = {
    dark: {
      background: "#101014",
      elevated: "#1a1a21",
      foreground: "#ececf1",
      muted: "#9a9aa5",
      subtle: "#22222b",
      border: "#2a2a33",
      hover: "#22222b",
      selection: "#2b2b36",
      focus: "#f0c75e",
      primary: "#8e6bd6",
      mutedSurface: "#17171d",
      elevatedForeground: "#ececf1",
      active: "#2b2b36",
      selectionForeground: "#ffffff",
      primaryForeground: "#ffffff",
      primaryText: "#cbb8f2",
      successText: "#48b96f",
      warningText: "#d9a441",
      errorText: "#e05c5c",
      infoText: "#5aa9e6",
      success: "#48b96f",
      warning: "#d9a441",
      error: "#e05c5c",
      info: "#5aa9e6",
      radius: 9,
      font: "inherit",
      fontSize: "0.875rem",
      mono: "monospace"
    },
    light: {
      background: "#ffffff",
      elevated: "#f6f6f8",
      foreground: "#1c1c22",
      muted: "#61616b",
      subtle: "#ececf0",
      border: "#dcdce2",
      hover: "#ececf0",
      selection: "#e4e4ee",
      focus: "#8a6400",
      primary: "#5b3fb8",
      mutedSurface: "#f2f2f5",
      elevatedForeground: "#1c1c22",
      active: "#dcdce2",
      selectionForeground: "#1c1c22",
      primaryForeground: "#ffffff",
      primaryText: "#4b2fa9",
      successText: "#1d6b3c",
      warningText: "#7a5200",
      errorText: "#a32525",
      infoText: "#17558f",
      success: "#1d6b3c",
      warning: "#7a5200",
      error: "#a32525",
      info: "#17558f",
      radius: 9,
      font: "inherit",
      fontSize: "0.875rem",
      mono: "monospace"
    }
  };
  function withSafeTheme(ctx) {
    const mode = ctx.theme?.mode === "light" ? "light" : "dark";
    const sent = ctx.theme?.tokens ?? {};
    const tokens = { ...FALLBACK_TOKENS[mode] };
    for (const [key, value] of Object.entries(sent)) {
      if (value !== undefined && value !== null)
        tokens[key] = value;
    }
    return { ...ctx, theme: { mode, tokens } };
  }

  // shared/sprites.ts
  var QUEEN = "../assets/ant/queen/queen.png";
  function well(size, extra = "") {
    const node = document.createElement("span");
    node.className = `sprite-well${size ? ` ${size}` : ""}${extra}`;
    node.setAttribute("aria-hidden", "true");
    return node;
  }
  function antMark(size, className = "ant-mark") {
    const mark = document.createElement("span");
    mark.className = className;
    mark.setAttribute("aria-hidden", "true");
    mark.style.width = `${size}px`;
    mark.style.height = `${size}px`;
    return mark;
  }
  function queenSprite(size) {
    const node = well(size, " queen");
    const image = document.createElement("img");
    image.className = "sprite";
    image.src = QUEEN;
    image.alt = "";
    image.decoding = "async";
    node.append(image);
    return node;
  }

  // status/main.ts
  var host = connectHost();
  var root = document.querySelector("#root");
  if (!root)
    throw new Error("Missing #root");
  var mounted = false;
  var locale = "en";
  var t = makeTranslator(locale);
  var directory = null;
  var snapshot = null;
  var phase = "loading";
  var errorText2 = "";
  var refreshing = false;
  var startingSince = 0;
  function el2(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    const { class: className, dataset, attrs, ...rest } = props;
    if (className)
      node.className = String(className);
    if (dataset)
      for (const [key, value] of Object.entries(dataset))
        node.dataset[key] = value;
    if (attrs)
      for (const [key, value] of Object.entries(attrs))
        node.setAttribute(key, value);
    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined || value === null)
        continue;
      if (key === "textContent")
        node.textContent = String(value);
      else if (key in node)
        node[key] = value;
      else
        node.setAttribute(key, String(value));
    }
    for (const child of children) {
      if (child === null || child === undefined)
        continue;
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }
  function setLocale(next) {
    locale = String(next || "en").trim() || "en";
    t = makeTranslator(locale);
    document.documentElement.lang = locale.split("-")[0] || "en";
    document.documentElement.dataset.locale = locale;
  }
  function fromLabel(from) {
    if (from === "queen")
      return t("post.from.queen");
    if (from === "panel")
      return t("post.from.you");
    if (from === "system")
      return t("post.from.system");
    return `@${from}`;
  }
  function friendlyError(error) {
    const code = error?.code;
    if (code === "HOST_TIMEOUT")
      return t("error.hostTimeout");
    if (code === "NO_SERVICE")
      return t("error.noService");
    if (code === "NOT_GRANTED")
      return t("error.notGranted");
    if (code === "HOST_UNAVAILABLE")
      return t("error.hostUnavailable");
    if (code === "SERVICE_FAILED" || code === "REQUEST_FAILED")
      return t("error.serviceFailed");
    return t("error.generic", { message: String(error?.message ?? error ?? "") });
  }
  async function rpc(path, query) {
    const call = host.serviceRequest({ method: "GET", path, ...query ? { query } : {} });
    const response = await Promise.race([
      call,
      new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("service request timed out"), { code: "HOST_TIMEOUT" })), 12000))
    ]);
    return typeof response.body === "string" ? JSON.parse(response.body) : response.body;
  }
  var emptyPolls = 0;
  var pollTimer = null;
  function schedulePoll() {
    if (pollTimer)
      clearTimeout(pollTimer);
    const delay = snapshot ? 60000 : Math.min(2000 * 2 ** Math.min(emptyPolls, 3), 15000);
    pollTimer = setTimeout(() => {
      pollTimer = null;
      refresh();
    }, delay);
  }
  async function refresh() {
    if (refreshing)
      return;
    refreshing = true;
    try {
      const data = await rpc("/state", directory ? { directory } : undefined);
      if (data.status === "starting" || !data.state) {
        phase = "ready";
        snapshot = null;
        render();
        return;
      }
      startingSince = 0;
      snapshot = data.state.id ? data.state : null;
      phase = "ready";
      errorText2 = "";
      render();
    } catch (error) {
      phase = "error";
      errorText2 = friendlyError(error);
      render();
    } finally {
      refreshing = false;
      emptyPolls = snapshot ? 0 : emptyPolls + 1;
      schedulePoll();
    }
  }
  function fitHeight() {
    const row = root.querySelector(".status-row");
    if (!row)
      return;
    const wanted = Math.ceil(row.getBoundingClientRect().height);
    const height = Math.max(56, Math.min(480, wanted));
    if (height === lastHeight)
      return;
    lastHeight = height;
    host.setHeight(height).catch(() => {
      return;
    });
  }
  var lastHeight = 0;
  function metricLine(snapshot) {
    const posts = t("counts.posts", { n: snapshot.counts.posts });
    return `${t("counts.active", { n: snapshot.counts.active })} · ${posts}`;
  }
  var ready = false;
  var cardBuilt = false;
  var cardTitle = null;
  var cardTag = null;
  var cardTagMount = null;
  var badgeHandle = null;
  function render() {
    if (!ready)
      return;
    if (!cardBuilt)
      buildCard();
    const last = snapshot?.board.at(-1);
    const live = Boolean(snapshot && snapshot.counts.active > 0);
    if (snapshot) {
      const detail = last ? t("statusSection.lastPost", { seq: last.seq, from: fromLabel(last.from), text: displayPostText(last, t) }) : "";
      if (cardTitle)
        cardTitle.textContent = metricLine(snapshot);
      if (cardTitle)
        cardTitle.title = detail;
    } else if (phase === "error") {
      if (cardTitle)
        cardTitle.textContent = t("statusSection.title.error");
    } else {
      const starting = phase === "starting" || phase === "loading";
      if (cardTitle)
        cardTitle.textContent = starting ? t("statusSection.starting") : t("statusSection.empty");
    }
    if (cardTag && snapshot?.plan.goal)
      cardTag.title = snapshot.plan.goal;
    const label = live ? t("statusSection.live") : t("statusSection.idle");
    const tone = live ? "success" : "neutral";
    if (!badgeHandle && cardTagMount) {
      badgeHandle = mountBadge(cardTagMount, { label, tone });
    } else if (badgeHandle) {
      badgeHandle.update({ label, tone });
    }
  }
  function buildCard() {
    cardBuilt = true;
    root.textContent = "";
    const row = el2("div", { class: "status-row", attrs: { role: "status" } });
    const copy = el2("div", { class: "copy" });
    cardTitle = el2("div", { class: "title" });
    cardTag = el2("div", { class: "tag", id: "status-tag" });
    cardTagMount = cardTag;
    const titleLine = el2("div", { class: "title-line" });
    titleLine.append(cardTitle, cardTag);
    copy.append(titleLine);
    const crew = el2("div", { class: "crew" });
    row.append(snapshot?.queen ? queenSprite() : antMark(36), copy, crew);
    root.append(row);
  }
  host.onReady((rawCtx) => {
    const ctx = withSafeTheme(rawCtx);
    applyHostReady(ctx, document.documentElement);
    setLocale(ctx.locale);
    ready = true;
    directory = ctx.directory;
    startingSince = 0;
    if (!mounted) {
      mounted = true;
      render();
      fitHeight();
      refresh();
      schedulePoll();
    } else {
      render();
      refresh();
    }
  });
  host.onDirectory((next) => {
    directory = next;
    startingSince = 0;
    refresh();
  });
  host.onServiceEvent((event) => {
    if (event.topic !== "colony")
      return;
    const signal = event.data;
    const seq = signal?.signal?.seq;
    if (typeof seq === "number" && snapshot?.seq === seq)
      return;
    startingSince = 0;
    refresh();
  });
})();
