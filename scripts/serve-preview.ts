#!/usr/bin/env bun
// Serves the preview from the repository root.
//
// The preview page lives in `preview/` and links `../panel/styles.css` and
// `../panel/icon.svg`, because the panel's own document resolves them that way.
// Serving from `preview/` answers both with 404: every visual check then measured
// the host's look without the extension's stylesheet, which is how a 40px list
// gutter survived four reviews.
//
// Usage: bun run scripts/serve-preview.ts [port]
const port = Number(process.argv[2] ?? 35000);
const root = new URL("..", import.meta.url).pathname;

const server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(request) {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);
    const file = Bun.file(`${root}${path.replace(/^\/+/, "")}`);
    if (!(await file.exists())) {
      return new Response("not found", { status: 404 });
    }
    return new Response(file);
  },
});

console.log(`preview on http://127.0.0.1:${server.port}/preview/panel.html`);
