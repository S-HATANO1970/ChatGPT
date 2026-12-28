CP.draw = (board, p, edit, commit, zoom) => {
  function el(parent, cls, text = "", fn) {
    const n = document.createElement(fn ? "button" : "div");
    n.className = cls;
    n.textContent = text;
    if (fn) n.onclick = fn;
    parent.append(n);
    return n;
  }
  const type = (t) => CP.typeName(p, t);
  const { state, connect, missing } = CP.designUI;
  for (const c of p.classes) {
    const info = state.info.get(c.id);
    const card = el(board, "card"),
      pos = p.layout[c.id];
    card.dataset.classId = c.id;
    const place = (x, y) => {
      card.style.left = x + "px";
      card.style.top = y + "px";
    };
    place(pos.x, pos.y);
    const head = el(card, "head", "⠿");
    head.title = "ドラッグで移動";
    el(head, "", (c.kind === "class" ? "" : "«" + c.kind + "» ") + c.name, () =>
      edit("klass", null, c.id),
    ).title = c.description || "クラスを編集";
    el(head, "connect", "接続", () => connect(c)).title =
      c.name + " から関連・集約・コンポジション・依存を設定";
    head.onpointerdown = (e) => {
      if (e.target !== head || e.button !== 0) return;
      head.setPointerCapture(e.pointerId);
      card.style.zIndex = 10;
      let x = pos.x,
        y = pos.y;
      head.onpointermove = (ev) => {
        x = Math.max(0, Math.round(pos.x + (ev.clientX - e.clientX) / zoom()));
        y = Math.max(0, Math.round(pos.y + (ev.clientY - e.clientY) / zoom()));
        place(x, y);
        CP.drawRelations(board, p);
      };
      head.onlostpointercapture = () => {
        head.onpointermove = null;
        card.style.zIndex = "";
        if (x === pos.x && y === pos.y) return;
        const next = structuredClone(p);
        next.layout[c.id] = { x, y };
        commit(next);
      };
    };
    function signature(m) {
      return (
        CP.visibility[m.visibility] +
        " " +
        m.name +
        "(" +
        m.parameters.map((a) => a.name + " : " + type(a.type)).join(", ") +
        ") : " +
        type(m.returnType) +
        (m.static ? " $" : "") +
        (m.abstract ? " *" : "")
      );
    }
    for (const kind of ["attribute", "method"]) {
      const attr = kind === "attribute",
        list = c[kind + "s"],
        group = el(card, "group " + kind + "s");
      list.forEach((v, i) => {
        const row = el(group, "row");
        const text = attr
          ? CP.visibility[v.visibility] +
            " " +
            v.name +
            " : " +
            type(v.type) +
            (v.static ? " $" : "")
          : signature(v);
        el(row, "", text, () => edit(kind, c.id, v.id)).title =
          v.description || "編集";
        if (attr && CP.reference(v.type) && !CP.design.bound(p, v.id).length) {
          el(row, "unlinked", "関連未設定", () => connect(c, v)).title =
            "この属性を使って関連を設定";
        }
        const issue =
          attr && state.issues.find((item) => item.aid === v.id && item.rid);
        if (issue)
          el(row, "unlinked warningLink", "⚠", () =>
            CP.designUI.openLink(p.relations.find((r) => r.id === issue.rid)),
          ).title = issue.text;
        if (!attr && info.overrides.has(v.id))
          el(row, "override", "↥").title =
            info.overrides.get(v.id) + " のオーバーライド候補";
        for (const delta of [-1, 1]) {
          const b = el(row, "", delta < 0 ? "↑" : "↓", () => {
            const next = structuredClone(p);
            CP.move(
              next.classes.find((o) => o.id === c.id)[kind + "s"],
              i,
              delta,
            );
            commit(next);
          });
          b.title = delta < 0 ? "上へ" : "下へ";
          b.disabled = !list[i + delta];
        }
      });
      if (!attr) {
        const derived = CP.accessors(c);
        if (p.settings.showAccessors)
          for (const m of derived)
            el(group, "derived", signature(m), () =>
              edit("attribute", c.id, m.source.id),
            ).title = "生成元の属性を編集";
        else if (derived.length)
          el(
            group,
            "derived",
            "自動生成メソッド " + derived.length + "件を省略",
          );
      }
      el(group, "", "＋ " + (attr ? "属性" : "メソッド") + "追加", () =>
        edit(kind, c.id),
      );
    }
    if (info.missing.length)
      el(card, "missing", "⚠ 実装を確認　" + info.missing.length + "件", () =>
        missing(c.id),
      );
    if (p.settings.showInherited)
      for (const group of info.inherited) {
        const inherited = el(card, "inheritedGroup");
        el(
          inherited,
          "origin",
          group.source.name +
            (group.source.kind === "interface" ? " の契約" : " から継承"),
        );
        for (const a of group.attributes)
          el(
            inherited,
            "",
            CP.visibility[a.visibility] +
              " " +
              a.name +
              " : " +
              type(a.type) +
              (a.static ? " $" : ""),
          );
        for (const m of group.methods) el(inherited, "", signature(m));
      }
  }
  board.style.width =
    Math.max(...Object.values(p.layout).map((pos) => pos.x + 410), 0) + "px";
  board.style.height =
    Math.max(
      ...Array.from(board.children, (n) => n.offsetTop + n.offsetHeight + 110),
      0,
    ) + "px";
  CP.drawRelations(board, p);
};
