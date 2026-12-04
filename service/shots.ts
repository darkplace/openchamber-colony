import fs from "node:fs/promises";
import path from "node:path";

/** Image types the panel may show; nothing else is ever served. */
export const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

/**
 * 2 MB, not 8: the host hands a service answer back as a UTF-8 string, so the
 * image travels base64 (×1.37). A screenshot a worker shows is a step of a
 * timeline, not a printable poster.
 */
export const SHOT_MAX_BYTES = 2 * 1024 * 1024;

export type ShotBytes = { data: Buffer; type: string };

/**
 * Serve a screenshot a worker flagged.
 *
 * The path comes from a post, so it is untrusted: only image files inside the
 * project's own `.openchamber` directory are served, after resolving symlinks.
 * A worker can show what it produced; it cannot read the rest of the disk
 * through the panel.
 */
export async function readShot(directory: string, requested: string): Promise<ShotBytes | null> {
  if (!requested) return null;
  const root = path.join(directory, ".openchamber");
  let resolvedRoot: string;
  let target: string;
  try {
    resolvedRoot = await fs.realpath(root);
    // resolve() before realpath so `..` segments cannot escape the prefix check
    target = await fs.realpath(path.resolve(requested));
  } catch {
    return null;
  }
  if (target !== resolvedRoot && !target.startsWith(`${resolvedRoot}${path.sep}`)) return null;
  const type = IMAGE_TYPES[path.extname(target).toLowerCase()];
  if (!type) return null;
  let stat;
  try {
    stat = await fs.stat(target);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > SHOT_MAX_BYTES) return null;
  return { data: await fs.readFile(target), type };
}
