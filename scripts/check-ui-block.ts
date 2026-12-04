#!/usr/bin/env bun
// Checks an openui-lang block before it is sent.
//
// A block is a program the chat draws. The host drops a component called with
// the wrong number of arguments and keeps the rest, so a broken block arrives
// with a warning instead of a result: six of them shipped before this check
// existed. The catalogue is the ARITY table below, which is the single source:
// the validator and the documentation read it from here.
//
// Usage: bun run scripts/check-ui-block.ts path/to/block.txt
import { readFileSync } from "node:fs";

type Arity = { min: number; max: number };

/** The component catalogue the validator enforces. */
export const ARITY: Record<string, Arity> = {
  Stack: { min: 1, max: 1 },
  Row: { min: 1, max: 1 },
  Card: { min: 2, max: 2 },
  Tabs: { min: 1, max: 1 },
  Tab: { min: 2, max: 2 },
  Details: { min: 2, max: 2 },
  Text: { min: 1, max: 1 },
  Badge: { min: 1, max: 2 },
  Callout: { min: 1, max: 3 },
  KeyValue: { min: 1, max: 1 },
  Table: { min: 2, max: 2 },
  Steps: { min: 1, max: 2 },
  BarChart: { min: 2, max: 3 },
  LineChart: { min: 2, max: 3 },
  Series: { min: 2, max: 2 },
  Stat: { min: 2, max: 4 },
  Progress: { min: 2, max: 3 },
  Choice: { min: 3, max: 4 },
  Input: { min: 1, max: 4 },
  DateInput: { min: 2, max: 4 },
  Slider: { min: 2, max: 6 },
  Button: { min: 1, max: 3 },
};

/** A component that holds no other component. */
const LEAF = new Set(["Text", "Badge", "KeyValue", "Table", "Stat", "Progress", "Series"]);

/** Split the inside of `Name(...)` on commas that are not inside quotes or brackets. */
export function splitArgs(inside: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  let current = "";
  for (let i = 0; i < inside.length; i += 1) {
    const ch = inside[i];
    if (quote) {
      current += ch;
      if (ch === "\\") {
        i += 1;
        current += inside[i] ?? "";
      } else if (ch === '"') {
        quote = false;
      }
      continue;
    }
    if (ch === '"') { quote = true; current += ch; continue; }
    if (ch === "[" || ch === "(" || ch === "{") depth += 1;
    if (ch === "]" || ch === ")" || ch === "}") depth -= 1;
    if (ch === "," && depth === 0) { out.push(current.trim()); current = ""; continue; }
    current += ch;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

export type Problem = { line: number; message: string };

/**
 * Check one block.
 *
 * `source` is the body of the fence, without the fence lines. It returns the
 * problems found, each with the line to fix; an empty list means the block can
 * be sent.
 */
export function checkBlock(source: string): Problem[] {
  const problems: Problem[] = [];
  const lines = source.split("\n");
  const named = new Map<string, number>();
  const used = new Set<string>();

  const firstCode = lines.findIndex((line) => line.trim() && !line.trim().startsWith("#"));
  if (firstCode < 0) return [{ line: 1, message: "the block is empty" }];
  if (!lines[firstCode].trim().startsWith("root")) {
    problems.push({ line: firstCode + 1, message: "the first statement must define `root`" });
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    const assign = /^([a-zA-Z][a-zA-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!assign) {
      problems.push({ line: index + 1, message: `not a statement: ${line.slice(0, 40)}` });
      continue;
    }
    const [, name, expr] = assign;
    if (named.has(name)) {
      problems.push({ line: index + 1, message: `\`${name}\` is defined twice` });
    }
    named.set(name, index + 1);

    // Every component call on the line, with the text of its own parentheses.
    const callPattern = /([A-Z][a-zA-Z]*)\s*\(/g;
    let match: RegExpExecArray | null;
    while ((match = callPattern.exec(expr))) {
      const component = match[1];
      const arity = ARITY[component];
      if (!arity) {
        problems.push({ line: index + 1, message: `unknown component \`${component}\`` });
        continue;
      }
      const open = match.index + match[0].length - 1;
      let depth = 0;
      let quote = false;
      let close = -1;
      for (let i = open; i < expr.length; i += 1) {
        const ch = expr[i];
        if (quote) {
          if (ch === "\\") i += 1;
          else if (ch === '"') quote = false;
          continue;
        }
        if (ch === '"') { quote = true; continue; }
        if (ch === "(") depth += 1;
        if (ch === ")") { depth -= 1; if (depth === 0) { close = i; break; } }
      }
      if (close < 0) {
        problems.push({ line: index + 1, message: `\`${component}(\` is never closed` });
        continue;
      }
      const inside = expr.slice(open + 1, close).trim();
      const args = inside ? splitArgs(inside) : [];
      // Prose that fell into the code: a bare word outside every string. A
      // component's arguments are strings, numbers, arrays, objects or other
      // components; anything else is a sentence someone pasted.
      const bare = inside.replace(/"(?:[^"\\]|\\.)*"/g, '""');
      const strayWord = /(^|[\s,\[(])(?:parameter|texto|the|and|with|from|this|that)\b/i.exec(bare);
      if (strayWord) {
        problems.push({
          line: index + 1,
          message: `${component} has prose outside its quotes: ${strayWord[0].trim()}`,
        });
      }
      if (args.length < arity.min || args.length > arity.max) {
        const want = arity.min === arity.max ? `${arity.min}` : `${arity.min}-${arity.max}`;
        problems.push({
          line: index + 1,
          message: `${component} takes ${want} argument(s), got ${args.length}`,
        });
      }
      // Names used as references, so a statement nobody reaches is caught.
      // Strings are removed first: a word inside a message ("colony_add",
      // "deepseek-v4.1-flash") is prose, not a reference to a statement, and
      // counting it made the check refuse every block that mentioned one.
      for (const arg of args) {
        const code = arg.replace(/"(?:[^"\\]|\\.)*"/g, '""');
        for (const ref of code.matchAll(/(?:^|[^a-zA-Z0-9_])([a-z][a-zA-Z0-9_]*)/g)) {
          used.add(ref[1]);
        }
      }
    }
  }

  // Every defined name must be reachable from root.
  for (const [name, line] of named) {
    if (name === "root") continue;
    if (!used.has(name)) problems.push({ line, message: `\`${name}\` is defined and never used` });
  }
  for (const ref of used) {
    if (ARITY[ref] || LEAF.has(ref)) continue;
    if (!named.has(ref) && !LEAF.has(ref)) {
      // A bare lowercase word that is not a statement: usually prose that fell in.
      if (/^[a-z]+$/.test(ref)) continue;
      problems.push({ line: 1, message: `\`${ref}\` is used and never defined` });
    }
  }
  return problems;
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: bun run scripts/check-ui-block.ts <file>");
    process.exit(2);
  }
  const problems = checkBlock(readFileSync(path, "utf8"));
  if (problems.length === 0) {
    console.log("ok: the block is sendable");
    process.exit(0);
  }
  for (const problem of problems) console.error(`  line ${problem.line}: ${problem.message}`);
  process.exit(1);
}
