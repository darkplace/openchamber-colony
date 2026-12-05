import { describe, expect, test } from "bun:test";
import { usageOf } from "./usage.ts";
import { catalogFrom, effortLabel, findEntry, formatModelRef, isValidModel, modelsUnset, normalizeModels, parseModelRef, resolveWorkerModel, sameModel, workerModelFor, modelHint, contextLabel } from "./models.ts";

const host = {
  data: [
    { providerID: "opencode", id: "deepseek-v4.1-flash-free", name: "DeepSeek V4.1 Flash Free", enabled: true, variants: [{ id: "low" }, { id: "high" }] },
    { providerID: "opencode", id: "big-pickle", name: "Big Pickle", enabled: true, variants: [] },
    { providerID: "hidden", id: "off", name: "Off", enabled: false, variants: [] },
  ],
};

describe("model refs", () => {
  test("parses provider/model and variant", () => {
    expect(parseModelRef("opencode/big-pickle")).toEqual({ providerID: "opencode", modelID: "big-pickle" });
    expect(parseModelRef("opencode/x#max")).toEqual({ providerID: "opencode", modelID: "x", variant: "max" });
    expect(parseModelRef("nope")).toBeNull();
    expect(parseModelRef("/x")).toBeNull();
    expect(parseModelRef("")).toBeNull();
  });

  test("round-trips and compares", () => {
    const ref = parseModelRef("opencode/x#high");
    expect(formatModelRef(ref)).toBe("opencode/x#high");
    expect(sameModel(ref, parseModelRef("opencode/x#high"))).toBe(true);
    expect(sameModel(ref, parseModelRef("opencode/x"))).toBe(false);
  });
});

describe("catalog", () => {
  test("flattens the host list and skips disabled entries", () => {
    const catalog = catalogFrom(host);
    expect(catalog).toHaveLength(2);
    expect(catalog[0].label).toBe("Big Pickle — opencode");
    expect(catalog.find((entry) => entry.modelID === "deepseek-v4.1-flash-free")?.variants.map((v) => v.id)).toEqual(["low", "high"]);
  });

  test("validates against the catalog", () => {
    const catalog = catalogFrom(host);
    expect(isValidModel(catalog, parseModelRef("opencode/big-pickle"))).toBe(true);
    expect(isValidModel(catalog, parseModelRef("opencode/missing"))).toBe(false);
    expect(isValidModel(catalog, parseModelRef("opencode/big-pickle#max"))).toBe(true);
    expect(isValidModel(catalog, parseModelRef("opencode/deepseek-v4.1-flash-free#max"))).toBe(false);
  });

  test("an empty catalog accepts any well-formed ref", () => {
    expect(isValidModel([], parseModelRef("anything/goes"))).toBe(true);
  });

  test("findEntry locates by provider and model", () => {
    const catalog = catalogFrom(host);
    expect(findEntry(catalog, parseModelRef("opencode/big-pickle"))?.name).toBe("Big Pickle");
    expect(findEntry(catalog, null)).toBeUndefined();
  });
});

describe("colony models", () => {
  test("normalizes a saved config", () => {
    const models = normalizeModels({
      queen: { providerID: "opencode", modelID: "big-pickle" },
      worker: { providerID: "opencode", modelID: "x", variant: "low" },
      rotation: [{ providerID: "a", modelID: "b" }],
    });
    expect(formatModelRef(models.queen)).toBe("opencode/big-pickle");
    expect(formatModelRef(models.worker)).toBe("opencode/x#low");
    expect(models.rotation).toHaveLength(1);
  });

  test("accepts string refs as well as objects", () => {
    const models = normalizeModels({ queen: "opencode/big-pickle", worker: "opencode/x#low", rotation: ["a/b"] });
    expect(formatModelRef(models.queen)).toBe("opencode/big-pickle");
    expect(formatModelRef(models.worker)).toBe("opencode/x#low");
    expect(models.rotation).toHaveLength(1);
  });

  test("workers rotate, then fall back to the worker default", () => {
    const models = { queen: null, worker: parseModelRef("opencode/w"), rotation: [parseModelRef("a/one")!, parseModelRef("a/two")!] };
    expect(formatModelRef(workerModelFor(models, 0))).toBe("a/one");
    expect(formatModelRef(workerModelFor(models, 1))).toBe("a/two");
    expect(formatModelRef(workerModelFor(models, 2))).toBe("a/one");
    expect(formatModelRef(workerModelFor({ queen: null, worker: parseModelRef("opencode/w"), rotation: [] }, 3))).toBe("opencode/w");
  });

  test("a worker inherits the queen when nothing else is set", () => {
    const queen = parseModelRef("commandcode/deepseek-v4.1-flash#high")!;
    const empty = { queen: null, worker: null, rotation: [] };
    expect(formatModelRef(resolveWorkerModel(empty, 0, queen))).toBe("commandcode/deepseek-v4.1-flash#high");
    // The queue never wins over an explicit choice.
    const saved = { queen: queen, worker: parseModelRef("opencode/cheap")!, rotation: [] };
    expect(formatModelRef(resolveWorkerModel(saved, 0, queen))).toBe("opencode/cheap");
    expect(formatModelRef(resolveWorkerModel(empty, 0, queen, parseModelRef("a/one")))).toBe("a/one");
  });

  test("modelsUnset tells a first colony from a configured project", () => {
    expect(modelsUnset({ queen: null, worker: null, rotation: [] })).toBe(true);
    expect(modelsUnset({ queen: parseModelRef("a/b"), worker: null, rotation: [] })).toBe(false);
    expect(modelsUnset({ queen: null, worker: null, rotation: [parseModelRef("a/b")!] })).toBe(false);
  });

  test("labels effort variants", () => {
    expect(effortLabel("low")).toBe("Low");
    expect(effortLabel("medium")).toBe("Medium");
    expect(effortLabel("high")).toBe("High");
    expect(effortLabel("xhigh")).toBe("Extra high");
    // Each level keeps its own name: two of them reading "High" hid which one
    // the user picked.
    expect(effortLabel("max")).toBe("Max");
    expect(effortLabel("default")).toBe("Default");
    expect(effortLabel("weird")).toBe("weird");
  });
});

describe("what a picker row says about a model", () => {
  test("the context window reads the way the app's own picker writes it", () => {
    // Measured from a real catalog: CommandCode's GPT-6.1 Terra reports
    // limit.context 1050000, which the host picker draws as "1,05 M".
    expect(contextLabel(1_050_000, "en")).toBe("1.05 M");
    expect(contextLabel(1_050_000, "es")).toBe("1,05 M");
    expect(contextLabel(128_000, "en")).toBe("128 k");
    expect(contextLabel(900, "en")).toBe("900");
    expect(contextLabel(undefined, "en")).toBe("");
  });

  test("the row shows context and price, in that order", () => {
    const entry = {
      providerID: "commandcode", modelID: "deepseek/deepseek-v4.1-flash",
      name: "DeepSeek V4.1 Flash", variants: [], ref: "commandcode/x",
      label: "DeepSeek — commandcode", context: 1_000_000, inputCost: 0.15,
    };
    expect(modelHint(entry, "en")).toBe("1 M · $0.15/M in");
    // A model the host reports without a window falls back to the price alone,
    // and one without either gives an empty hint rather than a stray separator.
    expect(modelHint({ ...entry, context: undefined }, "en")).toBe("$0.15/M in");
    expect(modelHint({ ...entry, context: undefined, inputCost: undefined }, "en")).toBe("");
  });

  test("the catalog keeps the window and the price from model.list", () => {
    // The shape ctx.model.list() returns, trimmed to the fields that matter.
    const catalog = catalogFrom({
      data: [{
        providerID: "commandcode", id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash",
        limit: { context: 1_000_000, input: 922_000, output: 128_000 },
        cost: [{ input: 0.15, output: 0.6 }],
      }],
    });
    expect(catalog[0]?.context).toBe(1_000_000);
    expect(catalog[0]?.inputCost).toBe(0.15);
  });
});

