/**
 * Provider/model/effort selection for a colony. The host reports its catalog;
 * these helpers parse, format and validate the refs both sides exchange.
 */

export type ModelVariant = { id: string };

export type ModelEntry = {
  providerID: string;
  modelID: string;
  name: string;
  variants: ModelVariant[];
  /** Provider + model, no variant: "provider/model". */
  ref: string;
  /** Human label for a select: "Model — Provider". */
  label: string;
  /**
   * The model's context window, in tokens, when the host reports it.
   *
   * `model.list` carries `limit: { context, input, output }`. The app's own
   * picker shows that number on every row ("1,05 M"), and a reader choosing a
   * queen needs it: a worker that runs out of context mid-task is a worse
   * surprise than a smaller model. Absent on hosts that do not report it.
   */
  context?: number;
  /** Dollars per million input tokens, from `cost[0].input`, when reported. */
  inputCost?: number;
};

export type ModelRef = {
  providerID: string;
  modelID: string;
  /** Reasoning effort, when the model declares variants. */
  variant?: string;
};

export type ColonyModels = {
  queen: ModelRef | null;
  worker: ModelRef | null;
  /** Extra models workers rotate through, in order. */
  rotation: ModelRef[];
};

export type ModelsConfig = ColonyModels & {
  version: 1;
  updatedAt: number;
};

export function emptyModels(): ColonyModels {
  return { queen: null, worker: null, rotation: [] };
}

/** True when the project has never chosen a model. */
export function modelsUnset(models: ColonyModels): boolean {
  return !models.queen && !models.worker && models.rotation.length === 0;
}

export function parseModelRef(value: unknown): ModelRef | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const [ref, variant] = raw.split("#", 2);
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1) return null;
  const providerID = ref.slice(0, slash).trim();
  const modelID = ref.slice(slash + 1).trim();
  if (!providerID || !modelID) return null;
  return { providerID, modelID, ...(variant?.trim() ? { variant: variant.trim() } : {}) };
}

export function formatModelRef(model: ModelRef | null | undefined): string {
  if (!model) return "";
  return `${model.providerID}/${model.modelID}${model.variant ? `#${model.variant}` : ""}`;
}

export function sameModel(a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean {
  return formatModelRef(a) === formatModelRef(b);
}

/** Turn the host catalog into flat, stable entries for a select. */
export function catalogFrom(host: unknown): ModelEntry[] {
  const data = (host as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const entries: ModelEntry[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const providerID = String(record.providerID ?? "");
    const modelID = String(record.id ?? record.modelID ?? "");
    if (!providerID || !modelID) continue;
    if (record.enabled === false) continue;
    const name = String(record.name ?? modelID);
    const variants = Array.isArray(record.variants)
      ? record.variants
          .map((variant) => {
            if (!variant || typeof variant !== "object") return null;
            const id = String((variant as Record<string, unknown>).id ?? "");
            return id ? { id } : null;
          })
          .filter((variant): variant is ModelVariant => Boolean(variant))
      : [];
    const limit = record.limit as { context?: unknown } | undefined;
    const context = typeof limit?.context === "number" && limit.context > 0 ? limit.context : undefined;
    const costs = Array.isArray(record.cost) ? record.cost : [];
    const firstCost = costs[0] as { input?: unknown } | undefined;
    const inputCost = typeof firstCost?.input === "number" ? firstCost.input : undefined;
    entries.push({
      providerID,
      modelID,
      name,
      variants,
      ref: `${providerID}/${modelID}`,
      label: `${name} — ${providerID}`,
      ...(context ? { context } : {}),
      ...(inputCost !== undefined ? { inputCost } : {}),
    });
  }
  return entries.sort((a, b) => a.label.localeCompare(b.label));
}

export function findEntry(catalog: ModelEntry[], model: ModelRef | null): ModelEntry | undefined {
  if (!model) return undefined;
  return catalog.find((entry) => entry.providerID === model.providerID && entry.modelID === model.modelID);
}

/**
 * A model is valid when the catalog lists it; when the catalog is empty (an
 * older host, or a failed listing) accept any well-formed ref.
 */
export function isValidModel(catalog: ModelEntry[], model: ModelRef | null): boolean {
  if (!model) return true;
  if (catalog.length === 0) return true;
  const entry = findEntry(catalog, model);
  if (!entry) return false;
  if (!model.variant) return true;
  return entry.variants.length === 0 || entry.variants.some((variant) => variant.id === model.variant);
}

/** Accepts either a ModelRef or its "provider/model#effort" string form. */
function toRef(value: unknown): ModelRef | null {
  if (typeof value === "string") return parseModelRef(value);
  return parseModelRef(formatModelRef(value as ModelRef | null));
}

export function normalizeModels(value: unknown): ColonyModels {
  const record = (value ?? {}) as Partial<ModelsConfig>;
  const rotation = Array.isArray(record.rotation)
    ? record.rotation
        .map((item) => toRef(item))
        .filter((item): item is ModelRef => Boolean(item))
        .slice(0, 8)
    : [];
  return {
    queen: toRef(record.queen),
    worker: toRef(record.worker),
    rotation,
  };
}

/** The model for the next worker: rotate through the list when it has entries. */
export function workerModelFor(models: ColonyModels, index: number): ModelRef | null {
  if (models.rotation.length > 0) {
    return models.rotation[((index % models.rotation.length) + models.rotation.length) % models.rotation.length];
  }
  return models.worker;
}

/**
 * What a new worker runs on, in priority order: one-off override, rotation,
 * the worker default, then the queen. The queen is last because inheriting it
 * is always better than falling through to the host's global default, which
 * belongs to a provider the colony never chose.
 */
export function resolveWorkerModel(
  models: ColonyModels,
  index: number,
  queen: ModelRef | null,
  override?: ModelRef | null,
): ModelRef | null {
  return override ?? workerModelFor(models, index) ?? models.queen ?? queen;
}

/**
 * The effort's own name. `high`, `xhigh` and `max` are three different levels
 * the provider offers: folding them into one label printed "High" twice and
 * hid the level the user picked.
 */
export function effortLabel(variant: string): string {
  switch (variant) {
    case "minimal":
      return "Minimal";
    case "low":
      return "Low";
    case "medium":
      return "Medium";
    case "high":
      return "High";
    case "xhigh":
      return "Extra high";
    case "max":
      return "Max";
    case "default":
    case "none":
      return "Default";
    default:
      return variant;
  }
}

/**
 * "1,05 M", "128 k": the size a picker row shows, the way the app's own picker
 * writes it.
 */
export function contextLabel(tokens: number | undefined, locale: string): string {
  if (!tokens || tokens <= 0) return "";
  const format = (value: number, unit: string) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: value < 10 ? 2 : 0 }).format(value) + unit;
  if (tokens >= 1_000_000) return format(tokens / 1_000_000, " M");
  if (tokens >= 1_000) return format(tokens / 1_000, " k");
  return String(tokens);
}

/** What a picker row says on the right: context first, then the input price. */
export function modelHint(entry: ModelEntry, locale: string): string {
  const bits: string[] = [];
  const context = contextLabel(entry.context, locale);
  if (context) bits.push(context);
  if (entry.inputCost !== undefined) bits.push(`$${entry.inputCost}/M in`);
  return bits.join(" · ");
}
