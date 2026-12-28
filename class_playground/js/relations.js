CP.drawRelations = (board, p) => {
  if (!p.relations.length) return;
  board.querySelector(".connections")?.remove();
  function svg(parent, tag, attrs, text) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  const cards = Array.from(board.querySelectorAll(".card"));
  const rects = new Map(
    p.classes.map((c, i) => {
      const n = cards[i],
        w = n.offsetWidth,
        h = n.offsetHeight;
      return [
        c.id,
        { x: n.offsetLeft + w / 2, y: n.offsetTop + h / 2, w: w / 2, h: h / 2 },
      ];
    }),
  );
  const layer = svg(board, "svg", {
    class: "connections",
    width: "100%",
    height: "100%",
  });
  board.prepend(layer);
  const defs = svg(layer, "defs", {}),
    ink = "#36517a";
  for (const [name, d, fill] of [
    ["arrow", "M1 1L14 8L1 15", "none"],
    ["triangle", "M1 1L15 8L1 15Z", "white"],
    ["filled", "M1 8L10 2L19 8L10 14Z", ink],
    ["open", "M1 8L10 2L19 8L10 14Z", "white"],
  ]) {
    const marker = svg(defs, "marker", {
      id: "tip-" + name,
      markerWidth: 21,
      markerHeight: 17,
      refX: name === "arrow" || name === "triangle" ? 15 : 19,
      refY: 8,
      orient: "auto-start-reverse",
      markerUnits: "userSpaceOnUse",
    });
    svg(marker, "path", { d, stroke: ink, fill, "stroke-width": 1.6 });
  }
  function edge(a, b) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const k = 1 / Math.max(Math.abs(dx) / a.w, Math.abs(dy) / a.h, 0.001);
    return [a.x + dx * k, a.y + dy * k];
  }
  const counts = new Map();
  for (const r of p.relations) {
    const a = rects.get(r.sourceId),
      b = rects.get(r.targetId);
    const pair = [r.sourceId, r.targetId].sort().join(":");
    const index = counts.get(pair) || 0;
    counts.set(pair, index + 1);
    const offset =
      a === b ? index * 48 : Math.ceil(index / 2) * (index % 2 ? 1 : -1) * 48;
    const horizontal = Math.abs(a.x - b.x) > Math.abs(a.y - b.y);
    const middle = {
      x: (a.x + b.x) / 2 + (horizontal ? 0 : offset),
      y: (a.y + b.y) / 2 + (horizontal ? offset : 0),
    };
    let [x, y] = edge(a, middle),
      [u, v] = edge(b, middle);
    let path =
      "M" + x + " " + y + " L" + middle.x + " " + middle.y + " L" + u + " " + v;
    if (a === b) {
      x = u = a.x + a.w;
      y = a.y - Math.min(a.h - 6, 32 + index * 14);
      v = a.y + Math.min(a.h - 6, 32 + index * 14);
      middle.x = x + 62 + offset;
      middle.y = a.y;
      path = "M" + x + " " + y + " H" + middle.x + " V" + v + " H" + u;
    }
    const attrs = { d: path, stroke: ink, fill: "none", "stroke-width": 1.8 };
    if (["dependency", "realization"].includes(r.kind))
      attrs["stroke-dasharray"] = "6 4";
    if (r.direction !== "none") {
      const tip =
        {
          inheritance: "triangle",
          realization: "triangle",
          aggregation: "open",
          composition: "filled",
        }[r.kind] || "arrow";
      attrs[
        r.direction === "forward" || r.direction === "both"
          ? "marker-end"
          : "marker-start"
      ] = "url(#tip-" + tip + ")";
      if (r.direction === "both") attrs["marker-start"] = "url(#tip-arrow)";
    }
    const line = svg(layer, "path", attrs);
    const title = CP.design.names[r.kind] + "　" + CP.design.label(p, r);
    const hit = svg(layer, "path", {
      class: "hit",
      d: path,
      stroke: "transparent",
      "stroke-width": 16,
      fill: "none",
      role: "button",
      tabindex: 0,
      "aria-label": title,
    });
    svg(hit, "title", {}, title);
    hit.onclick = () => {
      line.classList.add("activeEdge");
      CP.designUI.openLink(r);
      document
        .querySelector("dialog[open]")
        ?.addEventListener("close", () => line.classList.remove("activeEdge"), {
          once: true,
        });
    };
    hit.onkeydown = (e) => {
      if (["Enter", " "].includes(e.key)) {
        e.preventDefault();
        hit.onclick();
      }
    };
    const label = (x, y, s) => {
      if (s) svg(layer, "text", { x, y, "text-anchor": "middle" }, s);
    };
    const midX = a === b || index ? middle.x : (x + u) / 2,
      midY = a === b || index ? middle.y : (y + v) / 2;
    label(midX, midY + (a === b || !horizontal ? 4 : -9), r.label);
    const side = a === b || horizontal;
    label(
      x + (side ? Math.sign(middle.x - x) * 24 : 23),
      y + (side ? 17 : Math.sign(middle.y - y) * 19),
      r.sourceMultiplicity,
    );
    label(
      u + (side ? Math.sign(middle.x - u) * 24 : 23),
      v + (side ? 17 : Math.sign(middle.y - v) * 19),
      r.targetMultiplicity,
    );
  }
};
