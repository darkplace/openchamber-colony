import { describe, expect, test } from "bun:test";
import { askJev, probe, readSettings, resolve, scoreReport } from "./decision.ts";
import { decisionRequest, readDecision } from "../shared/jev.ts";
import type { ResolvedOpenChamber } from "../shared/openchamber-jev.ts";

/**
 * The resolution this suite pins is deliberately narrow: the extension has one
 * switch, and everything about where Jev goes comes from OpenChamber. A test
 * that re-derived endpoints from a local source table is what let the previous
 * version ship an endpoint the provider refuses.
 */

const target = (over: Partial<ResolvedOpenChamber> = {}): ResolvedOpenChamber => ({
  provider: { url: "https://openrouter.ai/api", path: "/v1/systemone", model: "jev-latest", auth: "bearer" },
  source: "openrouter",
  selected: "openrouter",
  key: "k",
  reason: null,
  ...over,
});

const from = (over: Partial<ResolvedOpenChamber> = {}) => ({ resolveOpenChamber: () => target(over) });

describe("the switch", () => {
  test("an empty file is ON, and a stored off stays off", () => {
    expect(readSettings(null).enabled).toBe(true);
    expect(readSettings({}).enabled).toBe(true);
    expect(readSettings({ source: "off" }).enabled).toBe(false);
  });

  test("a 0.19.0 file with a real source reads as on", () => {
    expect(readSettings({ source: "opencode" }).enabled).toBe(true);
    expect(readSettings({ source: "openrouter" }).enabled).toBe(true);
    expect(readSettings({ source: "custom" }).enabled).toBe(true);
  });

  test("the new flag wins when both are present", () => {
    expect(readSettings({ enabled: "true", source: "off" }).enabled).toBe(true);
    expect(readSettings({ enabled: "false", source: "openrouter" }).enabled).toBe(false);
  });
});

describe("resolution comes from OpenChamber", () => {
  test("off never resolves", () => {
    const resolved = resolve({ enabled: false }, from());
    expect("error" in resolved).toBe(true);
  });

  test("on uses the provider OpenChamber answered with", () => {
    const resolved = resolve({ enabled: true }, from());
    if ("error" in resolved) throw new Error(resolved.error);
    expect(resolved.provider.url).toBe("https://openrouter.ai/api");
    expect(resolved.provider.path).toBe("/v1/systemone");
    expect(resolved.provider.model).toBe("jev-latest");
    expect(resolved.usable).toBe(true);
    expect(resolved.key).toBe("k");
  });

  test("OpenChamber having no usable source is an error, not a silent skip", () => {
    const resolved = resolve(
      { enabled: true },
      from({ provider: null, source: null, key: null, reason: "OpenChamber selected \"openrouter\", but none of its sources has a usable credential." }),
    );
    expect("error" in resolved).toBe(true);
    if ("error" in resolved) expect(resolved.error).toContain("usable credential");
  });

  test("a Zen promo source carries no credential and is still usable", () => {
    const resolved = resolve(
      { enabled: true },
      from({
        provider: { url: "https://opencode.ai/zen/v1", path: "/systemone", model: "jev-1.13-free", auth: "none" },
        source: "zen-promo",
        key: null,
      }),
    );
    if ("error" in resolved) throw new Error(resolved.error);
    expect(resolved.usable).toBe(true);
    expect(resolved.key).toBeNull();
    expect(resolved.keyFrom).toBe("none");
  });

  test("the endpoint is never chat/completions", () => {
    const resolved = resolve({ enabled: true }, from());
    if ("error" in resolved) throw new Error(resolved.error);
    expect(`${resolved.provider.url}${resolved.provider.path}`).not.toContain("chat/completions");
  });
});

describe("the wire", () => {
  const resolved = resolve({ enabled: true }, from());
  const ready = (() => {
    if ("error" in resolved) throw new Error(resolved.error);
    return resolved;
  })();

  test("a request carries state and typed questions, not chat messages", () => {
    const request = decisionRequest({ task: "fix math", summary: "done", files: ["math.js"], tests: ["bun test"] });
    expect(request.state).toMatchObject({ task: "fix math", report: "done" });
    expect(request.questions.fit.type).toBe("noul");
    expect(JSON.stringify(request)).not.toContain("messages");
  });

  test("a normal report is sent whole, and an oversized one is cut with the cut declared", () => {
    const normal = decisionRequest({ task: "t", summary: "x".repeat(3_155), files: [], tests: [] });
    expect(String(normal.state.report)).toBe("x".repeat(3_155));
    const oversized = decisionRequest({ task: "t", summary: "x".repeat(20_000), files: [], tests: [] });
    expect(String(oversized.state.report)).toContain("informe truncado");
  });

  test("reads the three typed answers into one decision", () => {
    expect(readDecision({ fit: { noul: 0.82 }, verdict: { choice: "accept" }, reason: { choice: "complete" } })).toEqual({
      score: 0.82,
      verdict: "accept",
      reasonKey: "complete",
    });
  });

  test("clamps a probability and survives a missing key", () => {
    expect(readDecision({ fit: { noul: 1.7 } }).score).toBe(1);
    expect(readDecision({ fit: { noul: -2 } }).score).toBe(0);
    expect(readDecision({ verdict: { choice: "bogus" } }).verdict).toBeNull();
    expect(readDecision({}).score).toBeNull();
  });

  test("a provider that is down returns a reason instead of throwing", async () => {
    const failing = (async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;
    const result = await askJev(ready, decisionRequest({ task: "t", summary: "s", files: [], tests: [] }), failing);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("network");
  });

  test("a real answer is read through the client", async () => {
    const fake = (async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          model: "typesafe/jev-1.14",
          answers: { fit: { noul: 0.8 }, verdict: { choice: "accept" }, reason: { choice: "complete" } },
        }),
    })) as unknown as typeof fetch;
    const scored = await scoreReport(ready, { task: "t", summary: "s", files: [], tests: [] }, fake);
    if ("error" in scored) throw new Error(scored.error);
    expect(scored.decision.verdict).toBe("accept");
    expect(scored.model).toBe("typesafe/jev-1.14");
  });

  test("a non-JSON answer is a failure, not a zero score", async () => {
    const fake = (async () => ({ ok: true, text: async () => "<html>gateway</html>" })) as unknown as typeof fetch;
    const result = await askJev(ready, decisionRequest({ task: "t", summary: "s", files: [], tests: [] }), fake);
    expect(result.ok).toBe(false);
  });

  test("an HTTP error keeps the provider's line for the settings page", async () => {
    const fake = (async () => ({ ok: false, status: 401, text: async () => '{"error":"bad key"}' })) as unknown as typeof fetch;
    const result = await askJev(ready, decisionRequest({ task: "t", summary: "s", files: [], tests: [] }), fake);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("401");
  });

  test("the probe only passes when the probe question comes back", async () => {
    const good = (async () => ({ ok: true, text: async () => JSON.stringify({ answers: { ready: { noul: 0.9 } } }) })) as unknown as typeof fetch;
    expect((await probe(ready, good)).ok).toBe(true);

    const empty = (async () => ({ ok: true, text: async () => JSON.stringify({ answers: {} }) })) as unknown as typeof fetch;
    expect((await probe(ready, empty)).ok).toBe(false);
  });
});
