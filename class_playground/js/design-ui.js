(() => {
  const D = CP.design;
  function el(parent, tag, text = "", cls = "") {
    const n = document.createElement(tag);
    n.className = cls;
    n.textContent = text;
    parent.append(n);
    return n;
  }
  function button(parent, text, fn, cls = "") {
    const b = el(parent, "button", text, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function choice(parent, text, value, onchange) {
    const label = el(parent, "label", "", "checkChoice"),
      box = el(label, "input");
    box.type = "checkbox";
    box.checked = value;
    box.onchange = () => onchange(box.checked);
    label.append(text);
    return box;
  }
  function modal(title, id) {
    const dialog = el(document.body, "dialog", "", "designDialog");
    dialog.id = id;
    const bar = el(dialog, "div", "", "bar");
    el(bar, "h2", title);
    const close = () => dialog.close();
    button(bar, "×", close).setAttribute("aria-label", "閉じる");
    const body = el(dialog, "div", "", "designBody"),
      error = el(dialog, "div", "", "designError"),
      actions = el(dialog, "div", "", "actions");
    error.role = "alert";
    const cancel = button(actions, "キャンセル", close, "dismiss");
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    function accept(fn) {
      try {
        fn();
        close();
      } catch (e) {
        error.textContent = e.message;
      }
    }
    dialog.showModal();
    return { dialog, body, actions, cancel, close, accept, error };
  }
  function bases(fields, p, c, order, draw) {
    const options = D.candidates(p, c);
    for (const [kind, title, hint] of [
      [
        "inheritance",
        c.kind === "interface" ? "親インターフェース" : "親クラス",
        "<|-- 「〜の一種」を表します。複数選択時は上から順に継承します。",
      ],
      [
        "realization",
        "実現するインターフェース",
        "<|.. 公開メソッドの契約を満たします。",
      ],
    ]) {
      if (kind === "realization" && c.kind === "interface") continue;
      const selected = order
        .map((id) => D.byId(p, id))
        .filter((v) => (D.baseKind(c, v) || "inheritance") === kind);
      const list = [
        ...selected,
        ...options.filter(
          (v) => D.baseKind(c, v) === kind && !order.includes(v.id),
        ),
      ];
      const box = el(fields, "div", "", "baseBox wide");
      el(
        box,
        "strong",
        title + "（" + (kind === "inheritance" ? "継承" : "実現") + "）",
      );
      if (!list.length) {
        el(box, "div", "選択できる候補はありません。", "subtle");
        continue;
      }
      el(box, "div", hint, "subtle");
      list.forEach((v, i) => {
        const row = el(box, "div", "", "baseRow");
        const checked = order.includes(v.id);
        const tick = choice(
          row,
          v.name +
            (options.includes(v)
              ? ""
              : "（種類が不適切です。解除してください）"),
          checked,
          (on) => {
            if (on) order.push(v.id);
            else order.splice(order.indexOf(v.id), 1);
            draw();
          },
        );
        tick.dataset.base = v.id;
        if (checked && selected.length > 1)
          for (const step of [-1, 1]) {
            const b = button(row, step === 1 ? "↓" : "↑", () => {
              const a = order.indexOf(v.id),
                b = order.indexOf(selected[i + step].id);
              [order[a], order[b]] = [order[b], order[a]];
              draw();
            });
            b.disabled = !selected[i + step];
            b.title = step === 1 ? "順序を下げる" : "順序を上げる";
          }
      });
    }
  }
  let state;
  function update(p, commit, edit) {
    const report = D.inspect(p);
    state = { p, commit, edit, ...report };
    const checks = document.getElementById("checks");
    const n = report.issues.length;
    checks.lastChild.textContent = "設計チェック" + (n ? " (" + n + ")" : "");
    checks.onclick = () => review();
  }
  function openLink(r) {
    if (CP.isBase(r)) return state.edit("klass", null, r.targetId);
    CP.connection(state, { r });
  }
  function connect(c, a) {
    if (a) {
      const available = state.p.relations.flatMap((r) =>
        CP.structural(r)
          ? D.sides(r)
              .filter((key) => {
                const { owner, other } = D.endpoint(state.p, r, key);
                return (
                  !r[key] &&
                  owner.id === c.id &&
                  other.id === CP.reference(a.type)
                );
              })
              .map((key) => ({ r, key }))
          : [],
      );
      if (available.length === 1)
        return CP.connection(state, { ...available[0], c, a });
    }
    CP.connection(state, { c, a });
  }
  function fixAttribute(issue) {
    const { p, commit } = state,
      next = structuredClone(p);
    const r = next.relations.find((v) => v.id === issue.rid);
    const { owner, other, mult } = D.endpoint(next, r, issue.side);
    const a = owner.attributes.find((v) => v.id === issue.aid);
    const count = CP.multiplicity(mult);
    const many = mult ? count.many : CP.code.collection(a.type);
    if (!many) {
      a.type = CP.ref(other);
      if (mult) a.nullable = count.optional;
    } else if (a.type.kind === "map") a.type.valueType = CP.ref(other);
    else
      a.type = {
        kind: a.type.kind === "set" ? "set" : "list",
        elementType: CP.ref(other),
      };
    CP.edit(next, commit, "attribute", owner.id, a.id);
  }
  function missing(id) {
    const { p, info, commit, edit } = state,
      c = D.byId(p, id);
    const m = modal(c.name + " ／ 不足メソッド", "missingDialog");
    const entries = info.get(id).missing,
      selected = new Set();
    el(
      m.body,
      "div",
      "選択した宣言を具象メソッドとして追加します。既存の処理やメソッドは変更しません。",
      "subtle",
    );
    const apply = (keys) => m.accept(() => commit(D.implement(p, id, keys)));
    const choose = button(
      m.actions,
      "選択を追加",
      () => apply([...selected]),
      "primary",
    );
    choose.disabled = true;
    const eligible = entries.filter((v) => !v.blocked);
    button(m.actions, "すべて追加", () =>
      apply(eligible.map((v) => v.key)),
    ).disabled = !eligible.length;
    for (const item of entries) {
      const line = el(m.body, "div", "", "checkRow");
      if (!item.blocked) {
        choice(line, item.text, false, (on) => {
          if (on) selected.add(item.key);
          else selected.delete(item.key);
          choose.disabled = !selected.size;
        });
        button(line, "個別に追加", () => apply([item.key]));
      } else {
        el(
          line,
          "div",
          item.text + " ／ 同じシグネチャの宣言を確認してください。",
          "designError",
        );
        const local = c.methods.find((v) => CP.signature(v) === item.key);
        if (local)
          button(line, "既存メソッドを編集", () => {
            m.close();
            edit("method", id, local.id);
          });
      }
    }
  }
  function review() {
    const { p, issues, edit } = state,
      m = modal("設計チェック", "reviewDialog");
    m.cancel.textContent = "閉じる";
    const action = (row, label, fn) =>
      button(row, label, () => {
        m.close();
        fn();
      });
    el(m.body, "h3", "共通設計");
    const other = CP.validate(p);
    if (!issues.length && !other.length)
      el(m.body, "p", "共通設計の確認事項はありません。");
    const rowFor = (level, text) => {
      const row = el(m.body, "div", "", "checkRow");
      el(
        row,
        "strong",
        level,
        level === "エラー"
          ? "danger"
          : level === "警告"
            ? "attention"
            : "proposal",
      );
      el(row, "span", text);
      return row;
    };
    for (const s of other) rowFor("警告", s);
    for (const level of ["エラー", "警告", "提案"])
      for (const v of issues.filter((i) => i.level === level)) {
        const row = rowFor(level, v.text);
        const c = D.byId(p, v.cid);
        if (v.rid)
          action(row, "関連を編集", () =>
            openLink(p.relations.find((r) => r.id === v.rid)),
          );
        if (v.connect)
          action(row, "関連を設定", () =>
            connect(
              c,
              c.attributes.find((a) => a.id === v.aid),
            ),
          );
        if (v.aid)
          action(row, "属性を編集", () => edit("attribute", v.cid, v.aid));
        if (v.aid && v.rid)
          action(row, "属性の修正案を確認", () => fixAttribute(v));
        if (v.missing) action(row, "実装を確認", () => missing(v.cid));
        if (v.mid)
          action(row, "メソッドを編集", () => edit("method", v.cid, v.mid));
        if (!row.querySelector("button"))
          action(row, "クラスを編集", () => edit("klass", null, v.cid));
      }
    el(m.body, "h3", CP.panel.language() + " ／ コード生成");
    const results = CP.panel.results();
    if (!results.some((f) => f.errors.length || f.warnings.length))
      el(m.body, "p", "生成上の確認事項はありません。");
    for (const f of results) {
      for (const s of f.errors) rowFor("エラー", f.name + " • " + s);
      for (const s of f.warnings) rowFor("警告", f.name + " • " + s);
    }
    el(m.body, "h3", "関係一覧（" + p.relations.length + "）");
    for (const r of p.relations)
      button(
        m.body,
        D.names[r.kind] + "　" + D.label(p, r),
        () => {
          m.close();
          openLink(r);
        },
        "linkEntry",
      );
  }
  function deleteAttribute(p, cid, id, finish) {
    const a = D.byId(p, cid).attributes.find((v) => v.id === id);
    const m = modal(a.name + " の削除", "deleteAttribute");
    for (const r of D.bound(p, id)) el(m.body, "div", D.label(p, r));
    el(
      m.body,
      "p",
      "標準では関連を残し、削除する属性の対応付けだけを解除します。",
    );
    const both = choice(
      m.body,
      "上記の関連も削除する（相手側の属性は残す）",
      false,
      () => {},
    );
    button(
      m.actions,
      "属性を削除",
      () =>
        m.accept(() => {
          const next = structuredClone(p);
          D.removeAttributes(next, [id], both.checked);
          CP.validate(next);
          finish(next);
        }),
      "danger",
    );
  }
  CP.designUI = {
    el,
    button,
    choice,
    modal,
    bases,
    update,
    openLink,
    connect,
    missing,
    deleteAttribute,
    get state() {
      return state;
    },
  };
})();
