import path from "node:path";

/**
 * Windows paths are case-insensitive and hosts sometimes normalize the drive
 * letter or separators. Compare resolved paths the way the platform does.
 *
 * One copy: the plugin and the service both run in Node and both compare a
 * bridge's directory against a session's, and two copies of this rule drifted
 * apart before.
 */
export function samePath(a: string | undefined | null, b: string | undefined | null): boolean {
  if (!a || !b) return false;
  const normalize = (value: string): string => {
    const resolved = path.resolve(value);
    return process.platform === "win32" ? resolved.replace(/^\\\\\?\\/, "").toLowerCase() : resolved;
  };
  return normalize(a) === normalize(b);
}
