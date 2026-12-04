import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColonyRuntime } from "./runtime.ts";
import { ColonyStore, modelsFilePath } from "./store.ts";
import type { PluginContext } from "./types.ts";

import { COLONY_INTENT, registerPromptReminder } from "./reminder.ts";

describe("colony intent", () => {
  test("matches the user's requests", () => {
    expect(COLONY_INTENT.test("crea una colonia de investigación sobre Ergo")).toBe(true);
    expect(COLONY_INTENT.test("create a colony to research Ergo")).toBe(true);
    expect(COLONY_INTENT.test("monta una colonia")).toBe(true);
    expect(COLONY_INTENT.test("lanza una colonia con 3 workers")).toBe(true);
    expect(COLONY_INTENT.test("start a colony for the auth module")).toBe(true);
  });

  test("ignores ordinary work", () => {
    expect(COLONY_INTENT.test("arregla el bug del parser")).toBe(false);
    expect(COLONY_INTENT.test("revisa este PR")).toBe(false);
    expect(COLONY_INTENT.test("explica cómo funciona el grafo")).toBe(false);
  });

  test("ignores a message that only names the project", () => {
    // A bare mention used to count as a request: every complaint about Colony
    // started a colony. The verb has to be there, next to the noun.
    expect(COLONY_INTENT.test("estoy harto de Colony, se ha construido a mano")).toBe(false);
    expect(COLONY_INTENT.test("las herramientas de Colony están rotas")).toBe(false);
    expect(COLONY_INTENT.test("¿qué opina Colony de esto?")).toBe(false);
    expect(COLONY_INTENT.test("la colonia de antes falló")).toBe(false);
    expect(COLONY_INTENT.test("me replanteo empezar desde cero el proyecto")).toBe(false);
  });
});

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "colony-reminder-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

type Prompt = { prompt?: { text?: string } };

/**
 * The real hook, the real runtime and store; only the host is a stand-in.
 * `fire` runs the handler the host would call for a user turn.
 */
async function harness(dir: string): Promise<{
  rt: ColonyRuntime;
  store: ColonyStore;
  fire: (text: string) => string;
}> {
  const data = new Map<string, unknown>();
  let handler: ((event: Prompt) => unknown) | null = null;
  const ctx = {
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => {
        data.set(key, value);
      },
      remove: async (key: string) => {
        data.delete(key);
      },
    },
    session: {
      hook: (name: string, fn: (event: Prompt) => unknown) => {
        if (name === "prompt") handler = fn;
        return Promise.resolve({});
      },
      prompt: async () => undefined,
      get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
    },
    model: { list: async () => [] },
  } as unknown as PluginContext;
  const store = new ColonyStore(ctx, "project-1", dir);
  await store.init();
  const rt = new ColonyRuntime(ctx, store, true);
  registerPromptReminder(ctx, rt);
  if (!handler) throw new Error("registerPromptReminder did not register the prompt hook");
  const fire = (text: string): string => {
    const event: Prompt = { prompt: { text } };
    handler?.(event);
    return event.prompt?.text ?? "";
  };
  return { rt, store, fire };
}

async function writeLanguage(dir: string, language: string): Promise<void> {
  await fs.mkdir(path.dirname(modelsFilePath(dir)), { recursive: true });
  await fs.writeFile(modelsFilePath(dir), JSON.stringify({ version: 1, language }), "utf8");
}

describe("the prompt hook carries only the start hint", () => {
  test("a colony request gets the start hint", async () => {
    const dir = await tempDir();
    const { fire } = await harness(dir);
    expect(fire("crea una colonia para el parser")).toContain("Call colony_start");
  });

  test("ordinary work is left exactly as written", async () => {
    const dir = await tempDir();
    await writeLanguage(dir, "es");
    const { rt, store, fire } = await harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });
    await rt.refreshLanguage();
    // The language is a standing rule and now travels as host instructions
    // (contributes.instructions, written by the service). Appending it here
    // made it ride every turn of every session, and it outlived the colony.
    expect(fire("revisa el parser")).toBe("revisa el parser");
  });

  test("a closed colony neither adds the language nor asks for a new one", async () => {
    const dir = await tempDir();
    await writeLanguage(dir, "es");
    const { rt, store, fire } = await harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.status = "done";
    });
    await rt.refreshLanguage();
    expect(fire("revisa el parser")).toBe("revisa el parser");
  });
});
