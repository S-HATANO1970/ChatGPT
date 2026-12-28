CP.connection = (
  { p, commit },
  { r: original, c, a, key: side = "attributeId" },
) => {
  const D = CP.design,
    { modal, el, button, choice } = CP.designUI;
  const r = original
    ? structuredClone(original)
    : CP.relation(
        c.id,
        (a ? CP.reference(a.type) : p.classes.find((v) => v !== c)?.id) || c.id,
        "association",
      );
  if (a) {
    r[side] = a.id;
    r[side === "attributeId" ? "targetMultiplicity" : "sourceMultiplicity"] ||=
      D.propose(a);
  }
  const m = modal(original ? "関係を編集" : "クラスを接続", "connectionDialog");
  const hints = {
    association:
      "関連　他のオブジェクトとの構造的なつながり。例：注文明細 → 商品",
    aggregation: "◇ 集約　部分は全体から独立して存在できます。例：チームと選手",
    composition:
      "◆ コンポジション　全体が部分を所有し、生存期間に責任を持ちます。例：注文と注文明細",
    dependency: "依存　処理で一時的に利用します。例：レポート生成 → プリンター",
  };
  let drafts = {},
    chosen = {},
    preview,
    explain;
  const names = p.classes.map((v) => [v.id, v.name]);
  const refs = (rel) =>
    [rel.attributeId, rel.reverseAttributeId].filter(Boolean);
  function select(parent, title, id, options, value, fn) {
    const n = el(el(parent, "label", title), "select");
    n.id = id;
    for (const [key, text] of options) n.add(new Option(text, key));
    n.value = value;
    n.onchange = () => {
      fn(n.value);
      draw();
    };
    return n;
  }
  function reset() {
    drafts = {};
    chosen = {};
    r.attributeId = null;
    delete r.reverseAttributeId;
  }
  function showPreview() {
    const src = D.byId(p, r.sourceId),
      dst = D.byId(p, r.targetId);
    const left = r.sourceMultiplicity ? ' "' + r.sourceMultiplicity + '"' : "";
    const right = r.targetMultiplicity ? '"' + r.targetMultiplicity + '" ' : "";
    preview.replaceChildren();
    const diagram = el(preview, "div", "", "miniDiagram");
    el(diagram, "span", src.name, "miniCard");
    const line = el(diagram, "div", "", "miniLine " + r.kind);
    const symbol =
      { aggregation: "◇", composition: "◆" }[r.kind] ||
      (r.direction === "both" ? "‹" : "");
    el(line, "b", symbol, "miniStart");
    el(
      line,
      "b",
      r.direction === "forward" || r.direction === "both" ? "›" : "",
      "miniEnd",
    );
    el(line, "span", r.sourceMultiplicity, "miniLeft");
    el(line, "span", r.targetMultiplicity, "miniRight");
    el(diagram, "span", dst.name, "miniCard");
    el(
      preview,
      "div",
      src.name +
        left +
        " " +
        CP.arrow(r) +
        " " +
        right +
        dst.name +
        (r.label ? " : " + r.label : ""),
    );
    const lines = [];
    for (const [owner, other, mult] of [
      [src, dst, r.targetMultiplicity],
      [dst, src, r.sourceMultiplicity],
    ]) {
      if (!mult) continue;
      const v = CP.multiplicity(mult);
      lines.push(
        "1つの " +
          owner.name +
          " に対する " +
          other.name +
          " の数：" +
          (v ? v.text : "不正な多重度"),
      );
    }
    if (r.kind !== "dependency")
      lines.push("所有や個数の制約は属性宣言だけでは保証されません。");
    explain.textContent = lines.join("\n");
  }
  function input(parent, title, key, multi = false) {
    const n = el(el(parent, "label", title), "input");
    n.id = key;
    n.value = r[key];
    if (multi) {
      n.setAttribute("list", "multiplicityOptions");
      n.placeholder = "未指定 ／ 2..5 など";
    }
    n.oninput = () => {
      r[key] = n.value.trim();
      m.error.textContent = "";
      showPreview();
    };
  }
  function binding(key) {
    const { owner, other, candidates, mult } = D.endpoint(p, r, key);
    const box = el(m.body, "div", "", "binding");
    const existing = owner.attributes.find((v) => v.id === r[key]);
    const options = candidates.map((v) => [
      v.id,
      "既存を利用：" + v.name + " : " + CP.typeName(p, v.type),
    ]);
    if (existing && !candidates.includes(existing))
      options.push([
        existing.id,
        "型が不一致：" + existing.name + " : " + CP.typeName(p, existing.type),
      ]);
    if (!Object.hasOwn(chosen, key)) {
      const count = CP.multiplicity(mult);
      const usable = candidates.filter(
        (v) =>
          v.id !== chosen.attributeId &&
          (!mult ||
            (count?.many === CP.code.collection(v.type) &&
              (count.many || v.nullable === count.optional))),
      );
      chosen[key] =
        existing?.id || (!original && usable.length === 1 ? usable[0].id : "");
    }
    const stage = drafts[key];
    if (stage)
      options.push([
        ":draft",
        "新規：" + stage.name + " : " + CP.typeName(p, stage.type),
      ]);
    options.push(["", "属性と対応付けない"]);
    el(
      box,
      "strong",
      owner.name +
        " が " +
        other.name +
        " を保持する属性" +
        (r.sourceId === r.targetId
          ? key === "attributeId"
            ? "（接続元）"
            : "（接続先）"
          : ""),
    );
    el(
      box,
      "div",
      candidates.length
        ? "利用できる既存属性が " + candidates.length + " 件あります。"
        : "対応する既存属性はありません。",
      "subtle",
    );
    select(
      box,
      "対応付け",
      key,
      options,
      chosen[key],
      (v) => (chosen[key] = v),
    );
    button(
      box,
      stage ? "新規属性の下書きを編集" : "＋ 新しい属性を作成",
      () => {
        const suggested = stage || D.suggest(other, D.endpoint(p, r, key).mult);
        CP.edit(
          p,
          (data) => {
            CP.validate(data);
            const created = D.byId(data, owner.id).attributes.at(-1);
            if (CP.reference(created.type) !== other.id)
              throw Error(
                "データ型には " +
                  other.name +
                  " を指定してください（Map は値の型）",
              );
            drafts[key] = created;
            chosen[key] = ":draft";
            draw();
          },
          "attribute",
          owner.id,
          null,
          null,
          suggested,
        );
      },
      "newAttribute",
    );
  }
  function draw() {
    const scroll = m.body.scrollTop;
    m.body.replaceChildren();
    m.error.textContent = "";
    const grid = el(m.body, "div", "", "connectGrid");
    const whole = ["aggregation", "composition"].includes(r.kind);
    for (const [key, title] of [
      [
        "sourceId",
        whole
          ? "接続元（全体 " + (r.kind === "composition" ? "◆" : "◇") + "）"
          : "接続元",
      ],
      ["targetId", whole ? "接続先（部分）" : "接続先"],
    ]) {
      select(grid, title, key, names, r[key], (id) => {
        if (
          Object.keys(drafts).length &&
          !confirm("接続先の変更に伴い新規属性の下書きを破棄しますか？")
        )
          return;
        r[key] = id;
        reset();
      });
    }
    select(
      grid,
      "関係の種類",
      "relationKind",
      Object.keys(hints).map((k) => [k, D.names[k]]),
      r.kind,
      (k) => {
        if (
          k === "dependency" &&
          Object.keys(drafts).length &&
          !confirm("依存には属性を対応付けません。下書きを破棄しますか？")
        )
          return;
        r.kind = k;
        r.direction = CP.relation(r.sourceId, r.targetId, k).direction;
        if (k === "dependency") {
          reset();
          r.sourceMultiplicity = "";
          r.targetMultiplicity = "";
        }
      },
    );
    if (r.kind === "association")
      select(
        grid,
        "方向",
        "relationDirection",
        [
          ["forward", "→ 接続元から接続先"],
          ["both", "↔ 双方向"],
          ["none", "— 方向指定なし"],
        ],
        r.direction,
        (v) => (r.direction = v),
      );
    button(
      grid,
      "⇄ 接続元・接続先を交換",
      () => {
        if (
          Object.keys(drafts).length &&
          !confirm("交換時に新規属性の下書きを破棄しますか？")
        )
          return;
        [r.sourceId, r.targetId] = [r.targetId, r.sourceId];
        [r.sourceMultiplicity, r.targetMultiplicity] = [
          r.targetMultiplicity,
          r.sourceMultiplicity,
        ];
        const forward = chosen.attributeId,
          reverse = chosen.reverseAttributeId;
        reset();
        if (r.direction === "both") {
          r.attributeId = reverse && reverse !== ":draft" ? reverse : null;
          r.reverseAttributeId =
            forward && forward !== ":draft" ? forward : null;
        }
        draw();
      },
      "swap",
    );
    el(m.body, "div", hints[r.kind], "lesson");
    const src = D.byId(p, r.sourceId),
      dst = D.byId(p, r.targetId);
    if (r.kind !== "dependency") {
      const multi = el(m.body, "div", "", "connectGrid");
      const list = el(multi, "datalist");
      list.id = "multiplicityOptions";
      for (const v of ["1", "0..1", "0..*", "1..*", "*"])
        list.append(new Option(CP.multiplicity(v).text, v));
      input(
        multi,
        "接続元の多重度（" + src.name + "）",
        "sourceMultiplicity",
        true,
      );
      input(
        multi,
        "接続先の多重度（" + dst.name + "）",
        "targetMultiplicity",
        true,
      );
    }
    input(m.body, "関連ラベル（任意）", "label");
    preview = el(m.body, "div", "", "linkPreview");
    explain = el(m.body, "div", "", "subtle");
    showPreview();
    if (r.kind === "dependency") {
      const methods = D.dependencies(src, dst);
      el(
        m.body,
        "div",
        methods.length
          ? "引数・戻り値に使用するメソッド\n" +
              methods.map((v) => D.methodText(p, v)).join("\n")
          : "該当する引数・戻り値はありません。処理中だけ利用する場合も登録できます。",
        "lesson",
      );
    } else D.sides(r).forEach(binding);
    m.body.scrollTop = scroll;
  }
  if (original) {
    const remove = button(
      m.actions,
      "関連を削除",
      () => {
        const check = modal("関連の削除", "deleteLink");
        el(check.body, "strong", D.label(p, original));
        const ids = refs(original);
        const matches = p.classes.flatMap((v) =>
          v.attributes
            .filter((attr) => ids.includes(attr.id))
            .map((attr) => v.name + "." + attr.name),
        );
        let both;
        if (ids.length) {
          el(
            check.body,
            "p",
            "標準では関連のみ削除し、" + matches.join("、") + " は残します。",
          );
          both = choice(check.body, "対応する属性も削除する", false, () => {});
          if (ids.some((id) => D.bound(p, id).length > 1)) {
            both.disabled = true;
            el(
              check.body,
              "div",
              "他の関連でも使われているため属性は削除できません。",
              "subtle",
            );
          }
        }
        button(
          check.actions,
          "削除を確定",
          () =>
            check.accept(() => {
              const next = structuredClone(p);
              D.removeLink(next, r.id, !!both?.checked);
              commit(next);
              m.close();
            }),
          "danger",
        );
      },
      "danger",
    );
    m.actions.prepend(remove);
  }
  button(
    m.actions,
    original ? "変更を確定" : "接続を確定",
    () => {
      try {
        const next = structuredClone(p),
          link = { ...r, attributeId: null };
        delete link.reverseAttributeId;
        if (CP.structural(r))
          for (const key of D.sides(r)) {
            const { owner } = D.endpoint(next, r, key);
            if (chosen[key] === ":draft") {
              owner.attributes.push(structuredClone(drafts[key]));
              link[key] = drafts[key].id;
            } else link[key] = chosen[key] || null;
          }
        if (link.attributeId && link.attributeId === link.reverseAttributeId)
          throw Error("自己関連の両端には別々の属性を指定してください");
        if (original)
          next.relations[next.relations.findIndex((v) => v.id === r.id)] = link;
        else next.relations.push(link);
        CP.validate(next);
        const warnings = D.inspect(next)
          .issues.filter((v) => v.rid === r.id && v.level === "警告")
          .map((v) => v.text);
        if (
          original &&
          link.kind === "dependency" &&
          (original.sourceMultiplicity || original.targetMultiplicity) &&
          !link.sourceMultiplicity &&
          !link.targetMultiplicity
        )
          warnings.push("依存への変更で両端の多重度を外します。");
        if (original && refs(original).some((id) => !refs(link).includes(id)))
          warnings.push("既存属性の対応付けを解除します。属性自体は残ります。");
        if (
          warnings.length &&
          !confirm(warnings.join("\n") + "\nこの設定で確定しますか？")
        )
          return;
        commit(next);
        m.close();
      } catch (e) {
        m.error.textContent = e.message;
      }
    },
    "primary",
  );
  draw();
};
