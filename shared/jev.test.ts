import { describe, expect, test } from "bun:test";
import {
  REPORT_LIMIT,
  TASK_LIMIT,
  clipReport,
  clipTask,
  decisionRequest,
  jevEndpoint,
  normalizeCustomEndpoint,
  readDecision,
} from "./jev.ts";

/**
 * Colony does not keep a source table any more: OpenChamber owns the pick and
 * its fallback, and decision.ts reads the endpoint it resolves. What is still
 * Colony's is turning a resolved provider into a URL and asking a question.
 */
describe("endpoints", () => {
  test("a resolved provider becomes a System One URL, never chat completions", () => {
    const url = jevEndpoint({ url: "https://openrouter.ai/api", path: "/v1/systemone", model: "jev-latest", auth: "bearer" });
    expect(url).toBe("https://openrouter.ai/api/v1/systemone");
    expect(url).not.toContain("chat/completions");
  });

  test("joins a base and a path without doubling the slash", () => {
    expect(jevEndpoint({ url: "https://x.test/", path: "/v1/systemone", model: "m", auth: "bearer" })).toBe(
      "https://x.test/v1/systemone",
    );
  });

  test("a custom URL normalizes to one endpoint", () => {
    expect(normalizeCustomEndpoint("https://x.test")?.path).toBe("/v1/systemone");
    expect(normalizeCustomEndpoint("https://x.test/v1")?.path).toBe("/systemone");
    expect(normalizeCustomEndpoint("https://x.test/v1/systemone")?.url).toBe("https://x.test/v1");
  });
});

describe("reading an answer", () => {
  test("the three typed answers become one decision", () => {
    expect(readDecision({ fit: { noul: 0.7 }, verdict: { choice: "accept" }, reason: { choice: "complete" } })).toEqual({
      score: 0.7,
      verdict: "accept",
      reasonKey: "complete",
    });
  });

  test("a partial answer is still a partial decision, never an error", () => {
    expect(readDecision({ fit: { noul: 0.7 } })).toEqual({ score: 0.7, verdict: null, reasonKey: null });
    expect(readDecision({})).toEqual({ score: null, verdict: null, reasonKey: null });
  });
});

/**
 * The real report this colony judged: 3155 characters, five numbered sections,
 * "BENCHMARKS" at the end. The old 2000-character cut hid section 5 entirely,
 * so Jev answered "missing" about a complete report.
 */
const REAL_REPORT = `Ficha de Ternary Bonsai 2.5 27B (Prism ML), todo por API de HF y cabeceras GGUF. Sin descargar pesos.

1) ORG. prism-ml existe (isVerified false, 16 usuarios, 44 modelos). Oficiales 2.5: Ternary-Bonsai-2.5-27B-GGUF (2026-11-24T16:32:20Z, 962541 descargas, 1117 likes) y -mlx-2bit (2026-11-24T18:38:32Z, 15598, 64). La colección bonsai-25-27b tiene exactamente esos 2. No existe "2.9B": es Bonsai 2 · 9B (prism-ml/Ternary-Bonsai-2-9B-gguf, 2026-09-23T06:12:31Z, 2215004). "search=2.9" y "Bonsai-2.5-9B" dan []. Terceros: AtomicChat Uncensored (89556), LoRA (1527), Loop4 (2755); kelsey1337 MTP (57548); dealignai (32004); isichan-ai (7913); WaveCut NInfer (9990). OrcaRouter: la org real es "orcarouter" (minúsculas), sin ningún repo Bonsai; search=orcabonsai da [].

2) LICENCIA. LICENSE = Apache License Version 2.0, January 2004 (10174 B). NOTICE: "copyright 2026-present Prism ML, Inc. ... Apache 2.0". cardData.license apache-2.0. dealignai → license: other, DealignAI Community Model License v0.3, prohíbe hosted inference a terceros.

3) ARQUITECTURA. general.architecture qwen35; config MLX model_type prism_hadamard_qwen35, base_model_type qwen3_5. 64 bloques, hidden 5120, ffn 17408, heads 24 / kv 4, head_dim 256, vocab 248320, ctx 262144, full_attention_interval 4, SSM state 128 / inner 6144 / groups 16. Base Qwen/Qwen3.8-27B. Params contados del índice de tensores: 851 tensores, 26.895.998.464 (emb 1.271.398.400 + output 1.271.398.400 + resto 24.353.201.664), = 24,35B lenguaje + 2,54B emb/lm-head; visión 0,47B aparte en mmproj. Ternario = {-1,0,+1} con un scale FP16 por grupo de 128, en base Hadamard rotada (normalized-sylvester-walsh-hadamard, block 1024). Tipo GGUF 143 = GGML_TYPE_PTQ1_0 (Prism-private ternary group 128): 24 B qs (5 trits/byte) + 2 B qh (4 trits/byte) + half d = 28 B/128 = 1,75 bpw. PQ2_0 = tipo 142 (d + 32 B, 2,125 bpw), Q2_0 = tipo 42 stock.

4) TAMAÑOS (bytes exactos de tree/main). PTQ1_0 5.993.834.848; +mtp 6.232.818.944; PQ2_0 7.253.354.848; +mtp 7.492.338.944; Q2_0 7.673.194.848; +mtp 7.912.178.944; mmproj-BF16 931.145.856; mmproj-Q8_0 629.246.976. MLX model.safetensors 8.595.477.990, head 265.528.088, repo total 8.881.434.097. BF16 de 2.5 NO EXISTE (3 búsquedas dan []); el BF16 de referencia es Qwen/Qwen3.8-27B, 18 safetensors, 55.586.107.015 B. 9B: PTQ1_0 1.997.486.976 / PQ2_0 2.416.851.840 / Q2_0 2.556.640.128.

5) BENCHMARKS. Vendor (card): τ² 82.0, τ³ 73.9, BFCL v3 72.6, BFCL v4 67.2, AppWorld 90.5 (media 77.2); Terminal-Bench 2.1 60.1, SWE-bench Verified 75.6, DeepSWE 27.0 (media 54.2); MMLU-Redux 89.1, GPQA-D 87.7, AIME26 94.2, HMMT26 86.0, LiveCodeBench v6 83.0 (media general 82.12 vs 84.32 FP16). GSM8K y HumanEval NO aparecen en la card. Terceros: AtomicChat MMLU 401/500 (80.2%) base y 406/500 (81.2%) compact; dealignai MMLU-400 logit 47.50%; Loop4 GSM8K 36/40 vs 34 base; sahenjp GSM8K 26/30.

CORRECCIÓN al verifier: el 1,76 bpw del README usa denominador 27,2-27,36e9 params que no están en el fichero. Con los 26.895.998.464 params del propio fichero son 1,7828. El layout cierra al byte: 5.877.760.000 B ternarios + 104.953.856 B F32 + 11.120.961 B cabecera = 5.993.834.848.`;

describe("the report reaches the model whole", () => {
  test("the limits are the raised ones", () => {
    expect(REPORT_LIMIT).toBe(12_000);
    expect(TASK_LIMIT).toBe(4_000);
  });

  test("the real 3155-character report arrives intact, BENCHMARKS included", () => {
    expect(REAL_REPORT.length).toBe(3155);
    const request = decisionRequest({ task: "ficha", summary: REAL_REPORT, files: [], tests: [] });
    const report = String(request.state.report);
    expect(report).toBe(REAL_REPORT);
    expect(report.length).toBe(3155);
    expect(report).toContain("BENCHMARKS");
  });

  test("a 20000-character report is cut and the cut is declared", () => {
    const report = clipReport("x".repeat(20_000));
    expect(report.length).toBeLessThanOrEqual(REPORT_LIMIT + 200);
    expect(report).toContain("informe truncado");
    expect(report).toContain("12000 de 20000");
    expect(report.startsWith("x".repeat(REPORT_LIMIT))).toBe(true);
  });

  test("a short report is sent untouched, with no truncation mark", () => {
    const short = "y".repeat(100);
    expect(clipReport(short)).toBe(short);
    const request = decisionRequest({ task: "t", summary: short, files: [], tests: [] });
    expect(request.state.report).toBe(short);
    expect(String(request.state.report)).not.toContain("truncado");
  });

  test("a task over its limit is cut with its own declared mark", () => {
    expect(clipTask("short task")).toBe("short task");
    const task = clipTask("t".repeat(TASK_LIMIT + 500));
    expect(task).toContain("tarea truncada");
    expect(task.length).toBeLessThanOrEqual(TASK_LIMIT + 200);
  });
});
