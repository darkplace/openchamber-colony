/**
 * Geometry audit for the panel, run inside the preview page.
 *
 * It does not judge taste: it reports the measurements that make a UI look
 * broken — left edges that do not share a column, icons that sit off the text
 * baseline, rows whose cells do not align, and spacing that differs between
 * blocks that should match. Anything it reports is a fact, not an opinion.
 *
 * Usage: open panel.html?audit=1 and read window.__AUDIT__ / the <pre>.
 */
(function () {
  const root = document.getElementById("root");
  if (!root) return;

  function runAudit() {

  const px = (value) => Math.round(value * 100) / 100;

  function box(node) {
    const r = node.getBoundingClientRect();
    return { x: px(r.x), y: px(r.y), w: px(r.width), h: px(r.height), bottom: px(r.bottom), right: px(r.right) };
  }

  function visible(node) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  /** Distinct left edges of the blocks that carry the page structure. */
  function leftEdges() {
    const selectors = [
      ".goal-card",
      ".questions-section",
      ".question-card",
      ".running-section",
      ".models-section",
      ".shots-section",
      ".threads-section",
      ".section",
      ".board",
      ".list-shell",
      ".settings-page",
      ".empty.compact",
      ".post",
      ".member",
      ".members-group",
    ];
    const seen = new Map();
    for (const selector of selectors) {
      for (const node of root.querySelectorAll(selector)) {
        if (!visible(node)) continue;
        const x = px(node.getBoundingClientRect().x);
        const key = String(x);
        const list = seen.get(key) ?? [];
        list.push(`${selector}`);
        seen.set(key, list);
      }
    }
    return [...seen.entries()]
      .map(([x, list]) => ({ x: Number(x), count: list.length, sample: [...new Set(list)].slice(0, 4) }))
      .sort((a, b) => a.x - b.x);
  }

  /** A heading row: the h3, its info tip and its trailing control must share a centre line. */
  function labelLines() {
    const out = [];
    for (const line of root.querySelectorAll(".label-line")) {
      if (!visible(line)) continue;
      const kids = [...line.children].filter(visible);
      if (kids.length === 0) continue;
      const centres = kids.map((kid) => {
        const r = kid.getBoundingClientRect();
        return { tag: kid.className || kid.tagName, c: px(r.y + r.height / 2), h: px(r.height) };
      });
      const spread = Math.max(...centres.map((c) => c.c)) - Math.min(...centres.map((c) => c.c));
      out.push({
        text: (line.textContent || "").trim().slice(0, 32),
        spread,
        kids: centres,
      });
    }
    return out.filter((item) => item.spread > 1.5);
  }

  /** Rows of a list should put their cells on the same x within the list. */
  function rowColumns(selector, cellSelector) {
    const rows = [...root.querySelectorAll(selector)].filter(visible);
    if (rows.length < 2) return null;
    const columns = new Map();
    for (const row of rows) {
      for (const cell of row.querySelectorAll(cellSelector)) {
        if (!visible(cell)) continue;
        const name = cell.className.split(" ")[0];
        const x = px(cell.getBoundingClientRect().x);
        const values = columns.get(name) ?? [];
        values.push(x);
        columns.set(name, values);
      }
    }
    return [...columns.entries()].map(([name, xs]) => ({
      cell: name,
      rows: xs.length,
      min: Math.min(...xs),
      max: Math.max(...xs),
      spread: px(Math.max(...xs) - Math.min(...xs)),
    }));
  }

  /** Text that is clipped by its own box, or overflows the viewport. */
  function clipped() {
    const out = [];
    for (const node of root.querySelectorAll(".member-handle, .member-task, .member-model, .running-task, .thread-title, .elsewhere-name, .brand-sub, .question-title, .hive-title, .nest-title")) {
      if (!visible(node)) continue;
      if (node.scrollWidth - node.clientWidth > 2) {
        out.push({ text: (node.textContent || "").trim().slice(0, 40), over: node.scrollWidth - node.clientWidth });
      }
    }
    return out;
  }

  /** The page must not scroll sideways. */
  function overflow() {
    return { doc: document.documentElement.scrollWidth, view: window.innerWidth };
  }

  /** Inner left edge of each block: where its content actually starts. */
  function contentEdges() {
    const out = [];
    for (const node of root.querySelectorAll(".goal-card, .question-card, .section, .board, .list-shell, .models-section")) {
      if (!visible(node)) continue;
      const first = [...node.children].find((kid) => visible(kid) && !kid.classList.contains("info-tip"));
      if (!first) continue;
      const nodeStyle = getComputedStyle(node);
      out.push({
        block: node.className.split(" ").slice(0, 2).join("."),
        first: first.className.split(" ").slice(0, 2).join(".") || first.tagName,
        padRight: px(parseFloat(nodeStyle.paddingRight)),
        marginLeft: px(parseFloat(nodeStyle.marginLeft)),
        padLeft: px(parseFloat(nodeStyle.paddingLeft)),
        contentX: px(first.getBoundingClientRect().x),
      });
    }
    return out;
  }

  /** Vertical rhythm: the gap above each block, to see where it breaks. */
  function rhythm() {
    const out = [];
    const blocks = [...root.querySelectorAll("#view > .section, #view > .goal-card, #view > .empty")].filter(visible);
    for (let i = 1; i < blocks.length; i += 1) {
      const prev = blocks[i - 1].getBoundingClientRect();
      const cur = blocks[i].getBoundingClientRect();
      out.push({ block: blocks[i].className.split(" ")[0], gap: px(cur.y - prev.bottom) });
    }
    return out;
  }

  /** Interactive targets smaller than a comfortable hit area. */
  function smallTargets() {
    const out = [];
    for (const node of root.querySelectorAll("button, [role=button], a")) {
      if (!visible(node)) continue;
      const r = node.getBoundingClientRect();
      if (r.height < 24 || r.width < 24) {
        const cs2 = getComputedStyle(node);
        out.push({
          text: (node.textContent || node.className).trim().slice(0, 24),
          w: px(r.width), h: px(r.height),
          pad: cs2.paddingTop + "/" + cs2.paddingBottom,
          lh: cs2.lineHeight,
          fs: cs2.fontSize,
          display: cs2.display,
        });
      }
    }
    return out;
  }

  /** Wide, flat elements: they read as stray rules across the stage. */
  function flatLines() {
    const out = [];
    for (const node of root.querySelectorAll("#graph-stage *")) {
      if (!visible(node)) continue;
      const r = node.getBoundingClientRect();
      if (r.width > 60 && r.height < 8) {
        out.push({
          cls: node.className && node.className.baseVal !== undefined ? node.className.baseVal : String(node.className),
          tag: node.tagName,
          w: px(r.width),
          h: px(r.height),
          x: px(r.x),
          y: px(r.y),
        });
      }
    }
    return out;
  }

  /** SVG shapes actually in the document, with geometry, alpha and stroke. */
  function svgShapes() {
    const out = [];
    for (const svg of root.querySelectorAll("svg")) {
      if (!visible(svg)) continue;
      for (const shape of svg.querySelectorAll("line, path, rect, circle, ellipse, polygon, polyline")) {
        const cs = getComputedStyle(shape);
        if (cs.display === "none") continue;
        const r = shape.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        out.push({
          outline: cs.outlineStyle + "/" + cs.outlineWidth,
          tag: shape.tagName,
          cls: String(shape.getAttribute("class") || ""),
          display: cs.display,
          stroke: cs.stroke,
          sw: cs.strokeWidth,
          opacity: cs.opacity,
          w: px(r.width),
          h: px(r.height),
          y: px(r.y),
          d: (shape.getAttribute("d") || "").slice(0, 40),
        });
      }
    }
    return out;
  }

  /** Anything painting a visible box inside a nest node. */
  function nestPieces() {
    const out = [];
    for (const node of root.querySelectorAll(".nest-node")) {
      for (const kid of node.querySelectorAll("*")) {
        const cs = getComputedStyle(kid);
        const bg = cs.backgroundImage !== "none" || cs.backgroundColor !== "rgba(0, 0, 0, 0)";
        const bd = cs.borderTopWidth !== "0px";
        const r = kid.getBoundingClientRect();
        if (bg || bd) {
          out.push({
            cls: String(kid.getAttribute("class") || kid.tagName),
            bg: cs.backgroundImage.slice(0, 40) + "|" + cs.backgroundColor,
            border: cs.borderTopWidth,
            w: px(r.width),
            h: px(r.height),
          });
        }
      }
    }
    return out;
  }

  /** Every element inside the stage, with its paint, sorted by area. */
  function stageInventory() {
    const out = [];
    const stage = root.querySelector("#graph-stage");
    if (!stage) return out;
    for (const node of stage.querySelectorAll("*")) {
      const cs = getComputedStyle(node);
      const r = node.getBoundingClientRect();
      const paints = cs.backgroundImage !== "none" || cs.borderTopWidth !== "0px" || cs.boxShadow !== "none";
      if (!paints && node.tagName !== "SVG" && node.tagName !== "PATH") continue;
      out.push({
        tag: node.tagName,
        cls: String(node.getAttribute("class") || ""),
        w: px(r.width),
        h: px(r.height),
        x: px(r.x),
        y: px(r.y),
        bg: cs.backgroundImage === "none" ? "" : cs.backgroundImage.slice(0, 28),
        border: cs.borderTopWidth,
        shadow: cs.boxShadow === "none" ? "" : cs.boxShadow.slice(0, 28),
      });
    }
    return out.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 25);
  }

  /** Interactives without a name, headings without an order, images without alt. */
  function a11yGaps() {
    const out = [];
    for (const node of root.querySelectorAll("button, [role=button], input, select, textarea, a")) {
      if (!visible(node)) continue;
      const name = (node.getAttribute("aria-label") || node.textContent || "").trim()
        || (node.labels && node.labels.length ? node.labels[0].textContent.trim() : "")
        || node.getAttribute("placeholder") || node.getAttribute("title") || "";
      if (!name) out.push({ kind: "unnamed", tag: node.tagName, cls: String(node.className).slice(0, 30) });
    }
    for (const img of root.querySelectorAll("img")) {
      if (img.getAttribute("alt") === null) out.push({ kind: "img-no-alt", src: String(img.src).slice(-24) });
    }
    const headings = [...root.querySelectorAll("h1,h2,h3,h4")].filter(visible).map((h) => h.tagName);
    if (headings[0] !== "H1" && headings.length) out.push({ kind: "no-h1", first: headings[0] });
    return out;
  }

  /** Regions: what jobs the screen has, and where each lives. */
  function regions() {
    const out = [];
    for (const node of root.querySelectorAll("#root > *, .header, .tabs, .view > *")) {
      if (!visible(node)) continue;
      const r = node.getBoundingClientRect();
      out.push({
        cls: String(node.className).split(" ").slice(0, 2).join(".") || node.id || node.tagName,
        w: px(r.width), h: px(r.height),
        y: px(r.y),
      });
    }
    return out;
  }

  /** What the browser actually parsed, and any rule it dropped. */
  function cssHealth() {
    let rules = 0;
    const dropped = [];
    for (const sheet of document.styleSheets) {
      let list;
      try { list = sheet.cssRules; } catch { continue; }
      const walk = (ruleset) => {
        for (const r of ruleset) {
          rules += 1;
          if (r.cssRules) walk(r.cssRules);
          if (r.type === 4 || r.conditionText) continue;
          if (r.selectorText === undefined && r.style === undefined) dropped.push(String(r.cssText).slice(0, 60));
        }
      };
      walk(list);
    }
    return { rules, dropped: dropped.slice(0, 8) };
  }

  /** For a small target, what its children are doing. */
  function childHeights() {
    const out = [];
    for (const node of root.querySelectorAll(".tab")) {
      if (!visible(node)) continue;
      const kids = [...node.children].map((k) => {
        const r = k.getBoundingClientRect();
        return { cls: String(k.className), h: px(r.height), pos: getComputedStyle(k).position };
      });
      const cs = getComputedStyle(node);
      out.push({
        node: (node.textContent || "").slice(0, 10),
        h: px(node.getBoundingClientRect().height),
        kids,
        align: cs.alignItems,
        display: cs.display,
        minH: cs.minHeight,
        overflow: cs.overflow,
      });
      break;
    }
    return out;
  }

  /** Forms: every control named, every field with a label, no orphan buttons. */
  function formAudit() {
    const out = { unnamed: [], noLabel: [], fields: [], buttons: [] };
    for (const node of root.querySelectorAll("input, select, textarea")) {
      const cs = getComputedStyle(node);
      if (cs.display === "none") continue;
      const label = node.labels && node.labels.length ? node.labels[0].textContent.trim() : "";
      const name = label || node.getAttribute("aria-label") || node.getAttribute("placeholder") || "";
      const r = node.getBoundingClientRect();
      out.fields.push({ tag: node.tagName, name: name.slice(0, 24), w: px(r.width), h: px(r.height), required: node.required });
      if (!name) out.noLabel.push({ tag: node.tagName, id: node.id, cls: String(node.className).slice(0, 20) });
    }
    for (const node of root.querySelectorAll("button")) {
      const cs = getComputedStyle(node);
      if (cs.display === "none") continue;
      const r = node.getBoundingClientRect();
      const name = (node.textContent || "").trim() || node.getAttribute("aria-label") || "";
      out.buttons.push({ text: name.slice(0, 18), w: px(r.width), h: px(r.height), primary: node.className.includes("primary") });
      if (!name) out.unnamed.push({ cls: String(node.className).slice(0, 20) });
    }
    return out;
  }

  /** Empty state: what it says, and how much of it is prose. */
  function emptyAudit() {
    const node = root.querySelector(".empty");
    if (!node) return null;
    const texts = [...node.querySelectorAll("p, .empty-cta, h2")].map((n) => ({
      tag: n.tagName,
      cls: String(n.className).slice(0, 16),
      len: (n.textContent || "").length,
    }));
    return {
      blockH: px(node.getBoundingClientRect().height),
      texts,
      proseChars: texts.reduce((sum, t) => sum + t.len, 0),
      controls: node.querySelectorAll("button, input").length,
    };
  }

  /** Text contrast against its own background, as WCAG computes it. */
  function contrastGaps() {
    const lum = (rgb) => {
      const c = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const parse = (color) => {
      // rgb()/rgba() and the CSS Color 4 form color(srgb r g b[/a]) that
      // color-mix() computes to — both must measure, or kit buttons with a
      // mixed background silently pass as the page colour.
      const srgb = color.match(/color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+))?\)/);
      if (srgb) {
        return {
          rgb: [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255],
          a: srgb[4] === undefined ? 1 : Number(srgb[4]),
        };
      }
      const m = color.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(",").map((v) => parseFloat(v));
      return { rgb: parts.slice(0, 3), a: parts.length > 3 ? parts[3] : 1 };
    };
    const bgOf = (node) => {
      let el = node;
      while (el && el !== document.documentElement) {
        const p = parse(getComputedStyle(el).backgroundColor);
        if (p && p.a > 0.85) return p.rgb;
        el = el.parentElement;
      }
      const root = parse(getComputedStyle(document.documentElement).backgroundColor);
      return root ? root.rgb : [0, 0, 0];
    };
    const out = [];
    for (const node of root.querySelectorAll("*")) {
      if (!visible(node)) continue;
      const cs = getComputedStyle(node);
      if (node.children.length > 0) continue;      // leaf text only
      const text = (node.textContent || "").trim();
      if (!text) continue;
      const fg = parse(cs.color);
      if (!fg) continue;
      const bg = bgOf(node);
      const l1 = lum(fg.rgb), l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const need = large ? 3 : 4.5;
      if (ratio < need) {
        out.push({ text: text.slice(0, 22), ratio: Math.round(ratio * 100) / 100, need, size: Math.round(size * 10) / 10, fg: cs.color.slice(0, 28), bg: bg.map(Math.round).join(","), cls: String(node.className).slice(0, 22) });
      }
    }
    return out;
  }

  /** Bounding boxes of visible blocks, for before/after comparison. */
  function boxes() {
    const out = {};
    for (const node of root.querySelectorAll(".member, .post, .queue-item, .btn, .tab, .running-row, .elsewhere-row, .bar-row, .spark-row, .states-bar, .metric, .source-option, .source-list, .section, .goal-card, .settings-page, .settings-form, .settings-field, #view > *")) {
      if (!visible(node)) continue;
      const r = node.getBoundingClientRect();
      const key = String(node.className).split(" ").slice(0, 2).join(".") + "|" + (node.textContent || "").trim().slice(0, 12);
      out[key] = [px(r.x), px(r.width)];
    }
    return out;
  }

  /** Interactive controls with nothing wired to them. */
  function unwired() {
    const out = [];
    for (const node of root.querySelectorAll("button, select, input, textarea, [role=button]")) {
      if (!visible(node)) continue;
      const d = node.dataset || {};
      const wired = d.action || d.graphAction || d.tab || d.mode || d.questionInput || d.rotationAdd || d.modelRole;
      if (!wired) {
        out.push({
          tag: node.tagName,
          cls: String(node.className).slice(0, 28),
          text: (node.textContent || node.getAttribute("aria-label") || "").trim().slice(0, 22),
          type: node.getAttribute("type") || node.tagName,
        });
      }
    }
    return out;
  }

  // Count actual repaints over the observation window.
  window.__RENDER_TICKS__ = (window.__RENDER_TICKS__ ?? 0) + 1;

  /** How a roster row uses its container. */
  function rowFit() {
    const row = root.querySelector(".member");
    const shell = root.querySelector(".list-shell");
    if (!row || !shell) return null;
    const r = row.getBoundingClientRect();
    const sr = shell.getBoundingClientRect();
    const kids = [...row.children].map((k) => {
      const b = k.getBoundingClientRect();
      return { cls: String(k.className).split(" ")[0], x: px(b.x - r.x), w: px(b.width) };
    });
    return { rowW: px(r.width), shellW: px(sr.width), rowX: px(r.x - sr.x), padL: px(parseFloat(getComputedStyle(row).paddingLeft)), cols: getComputedStyle(row).gridTemplateColumns, kids };
  }

  const audit = {
    rowFit: rowFit(),
    renderTicks: window.__RENDER_TICKS__,
    unwired: unwired(),
    boxes: boxes(),
    contrastGaps: contrastGaps(),
    formAudit: formAudit(),
    emptyAudit: emptyAudit(),
    childHeights: childHeights(),
    cssHealth: cssHealth(),
    a11yGaps: a11yGaps(),
    regions: regions(),
    stageInventory: stageInventory(),
    nestPieces: nestPieces(),
    svgShapes: svgShapes(),
    flatLines: flatLines(),
    contentEdges: contentEdges(),
    rhythm: rhythm(),
    smallTargets: smallTargets(),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    leftEdges: leftEdges(),
    labelLines: labelLines(),
    memberColumns: rowColumns(".member", ".member > *"),
    postColumns: rowColumns(".post", ".post > *"),
    clipped: clipped(),
    overflow: overflow(),
  };

  const pre = document.getElementById("audit") || document.createElement("pre");
  pre.id = "audit";
  pre.style.display = "none";
  pre.textContent = JSON.stringify(audit);
  if (!pre.isConnected) document.body.append(pre);
  window.__AUDIT__ = audit;
  return audit;
  }

  // Wait for the panel to mount, then audit; the tab switch may come later.
  const start = () => setTimeout(() => runAudit(), 1200);
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
  window.__AUDIT_RUN__ = runAudit;
})();
