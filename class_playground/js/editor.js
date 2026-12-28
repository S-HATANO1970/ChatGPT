(() => {
  const $ = (s) => document.querySelector(s);
  function node(parent, tag, text = "", cls = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = cls;
    parent.append(el);
    return el;
  }
  function button(parent, label, action, disabled = false) {
    const b = node(parent, "button", label);
    b.type = "button";
    b.onclick = action;
    b.disabled = disabled;
    return b;
  }
  function input(parent, label, value, set, wide = false, area = false) {
    const wrapper = node(parent, "label", label, wide ? "wide" : "");
    const el = node(wrapper, area ? "textarea" : "input");
    el.value = value;
    el.oninput = () => set(el.value);
    return el;
  }
  function select(parent, label, value, options, set) {
    const el = node(node(parent, "label", label), "select");
    for (const [v, text] of options) el.add(new Option(text, v));
    el.value = value;
    el.onchange = () => set(el.value);
    return el;
  }
  function flags(parent, x, labels) {
    const row = node(parent, "div", "", "flags");
    for (const [key, text] of Object.entries(labels)) {
      const label = node(row, "label");
      const box = node(label, "input");
      box.type = "checkbox";
      box.checked = x[key];
      box.onchange = () => (x[key] = box.checked);
      label.append(text);
    }
  }
  function nameField(parent, x, label) {
    input(parent, label + "名（必須）", x.name, (v) => { x.name = v; }, true);
  }
  CP.edit = (p, commit, kind, cid, id, position, seed) => {
    const draft = structuredClone(p);
    const c = draft.classes.find((v) => v.id === cid);
    const [title, list, create] = {
      project: ["プロジェクト", null, null],
      klass: ["クラス", draft.classes, CP.klass],
      attribute: ["属性", c?.attributes, CP.attribute],
      method: ["メソッド", c?.methods, CP.method],
    }[kind];
    const x = !list
      ? draft
      : id
        ? list.find((v) => v.id === id)
        : seed
          ? structuredClone(seed)
          : create();
    const parents =
      kind === "klass" ? CP.design.links(draft, x).map((r) => r.sourceId) : [];
    if (list && !id) {
      list.push(x);
      if (kind === "klass") draft.layout[x.id] = position;
    }
    const dialog = $("dialog"),
      fields = $("#fields"),
      error = $("#error");
    $("form h2").textContent =
      (c ? c.name + " ／ " : "") + title + (!list || id ? "の編集" : "の追加");
    error.textContent = "";
    $("#apply").textContent = seed
      ? "接続の下書きに追加"
      : !list || id
        ? "確定"
        : "追加";
    $("#cancel").onclick = $("#close").onclick = () => dialog.close();
    function finish(data) {
      try {
        commit(data);
        dialog.close();
      } catch (e) {
        error.textContent = e.message;
      }
    }
    $("#delete").hidden = !id;
    $("#delete").onclick = () => {
      if (kind === "klass") {
        const related = p.relations.filter(
          (r) => r.sourceId === id || r.targetId === id,
        );
        if (related.length) {
          error.textContent =
            "先に関連線または「設計チェック」の関係一覧から解除してください：" +
            related.map((r) => CP.design.label(p, r)).join("、");
          return;
        }
      }
      if (kind === "attribute" && CP.design.bound(p, id).length) {
        CP.designUI.deleteAttribute(p, cid, id, finish);
        return;
      }
      const next = structuredClone(p);
      const target =
        kind === "klass"
          ? next.classes
          : next.classes.find((v) => v.id === cid)[kind + "s"];
      const [old] = target.splice(
        target.findIndex((v) => v.id === id),
        1,
      );
      if (kind === "klass") delete next.layout[id];
      try {
        CP.validate(next);
      } catch (e) {
        error.textContent = e.message;
        return;
      }
      if (confirm(old.name + " を削除しますか？")) finish(next);
    };
    $("form").onsubmit = (e) => {
      e.preventDefault();
      if (!list && !draft.projectName.trim()) {
        error.textContent = "プロジェクト名を入力してください";
        return;
      }
      try {
        const data = structuredClone(draft);
        if (kind === "klass") {
          CP.design.setBases(data, x, parents);
          for (const r of data.relations.filter(
            (r) => CP.isBase(r) && r.sourceId === x.id,
          )) {
            const child = CP.design.byId(data, r.targetId);
            if (CP.design.baseKind(child, x) !== r.kind)
              throw Error(child.name + " との継承・実現を先に解除してください");
          }
        }
        const entry =
          kind === "method"
            ? data.classes
                .find((v) => v.id === cid)
                .methods.find((v) => v.id === x.id)
            : null;
        const values = entry
          ? entry.parameters
          : kind === "attribute"
            ? [
                data.classes
                  .find((v) => v.id === cid)
                  .attributes.find((v) => v.id === x.id),
              ]
            : [];
        for (const v of values) {
          const raw = v.initialValue;
          if (typeof raw !== "string") continue;
          try {
            v.initialValue = raw.trim()
              ? { specified: true, value: JSON.parse(raw) }
              : { specified: false, value: null };
          } catch {
            throw Error(
              v.name +
                ' の値は JSON 形式で入力してください。文字列は " " で囲みます',
            );
          }
        }
        finish(data);
      } catch (e) {
        error.textContent = e.message;
      }
    };
    function typeFields(parent, obj, ret = false) {
      const prop = ret ? "returnType" : "type",
        t = obj[prop];
      const value =
        t.kind === "map"
          ? t.valueType
          : ["list", "set"].includes(t.kind)
            ? t.elementType
            : t;
      const shape = ["list", "set", "map"].includes(t.kind) ? t.kind : "single";
      function scalar(label, atom, change, voidOK = false) {
        const options = [
          ...CP.primitives,
          ...(voidOK ? CP.returnOnly : []),
        ].map((v) => [v, v]);
        if (atom.kind === "external")
          options.push(["!" + atom.name, atom.name + "（外部型）"]);
        for (const cl of draft.classes)
          options.push(["@" + cl.id, cl.name + "（クラス）"]);
        select(
          parent,
          label,
          atom.kind === "class"
            ? "@" + atom.classId
            : atom.kind === "external"
              ? "!" + atom.name
              : atom.name,
          options,
          (v) => {
            change(
              v.startsWith("@")
                ? { kind: "class", classId: v.slice(1) }
                : v.startsWith("!")
                  ? { kind: "external", name: v.slice(1) }
                  : CP.primitive(v),
            );
            draw();
          },
        );
      }
      scalar(
        ret ? "戻り値の型" : shape === "map" ? "値の型" : "データ型",
        value,
        (v) => {
          if (ret && CP.returnOnly.includes(v.name)) delete obj.returnNullable;
          if (CP.returnOnly.includes(v.name) || shape === "single")
            obj[prop] = v;
          else if (shape === "map") t.valueType = v;
          else t.elementType = v;
        },
        ret,
      );
      select(
        parent,
        ret ? "戻り値のデータ構造" : "データ構造",
        shape,
        [
          ["single", "単一値"],
          ["list", "List"],
          ["set", "Set"],
          ["map", "Map"],
        ],
        (v) => {
          obj[prop] =
            v === "single"
              ? value
              : v === "map"
                ? { kind: v, keyType: CP.primitive(), valueType: value }
                : { kind: v, elementType: value };
          draw();
        },
      ).disabled =
        value.kind === "primitive" && CP.returnOnly.includes(value.name);
      if (shape === "map")
        scalar("Map キーの型", t.keyType, (v) => (t.keyType = v));
    }
    function literal(parent, obj, label) {
      const v = obj.initialValue;
      const field = input(
        parent,
        label + "（JSON リテラル）",
        typeof v === "string" ? v : v.specified ? JSON.stringify(v.value) : "",
        (s) => (obj.initialValue = s),
        true,
      );
      field.placeholder = '空欄は未指定 ／ ""、"文字列"、0、false、null';
      if (["map", "list", "set"].includes(obj.type.kind)) {
        const value = obj.type.kind === "map" ? "{}" : "[]";
        field.placeholder =
          "空欄は未指定 ／ " + value + " は空のコレクション ／ null";
        button(parent, "空のコレクションを指定 " + value, () => {
          field.value = obj.initialValue = value;
        });
      }
    }
    function draw() {
      const scroll = fields.scrollTop;
      fields.replaceChildren();
      if (!list) {
        input(
          fields,
          "プロジェクト名",
          x.projectName,
          (v) => (x.projectName = v),
          true,
        );
        return;
      }
      nameField(fields, x, title);
      if (kind === "klass") {
        select(fields, "種類", x.kind, Object.entries(CP.kinds), (v) => {
          x.kind = v;
          draw();
        });
        CP.designUI.bases(fields, draft, x, parents, draw);
      } else {
        select(
          fields,
          "可視性",
          x.visibility,
          Object.entries(CP.visibility).map(([k, v]) => [
            k,
            k + "（" + v + "）",
          ]),
          (v) => (x.visibility = v),
        );
        typeFields(fields, x, kind === "method");
        if (kind === "attribute") {
          literal(fields, x, "初期値");
          flags(fields, x, {
            getter: "Getter 生成",
            setter: "Setter 生成",
            constructorParam: "コンストラクタ引数",
            static: "static",
            readOnly: "読み取り専用",
            nullable: "Null 許容",
          });
        } else {
          flags(fields, x, { static: "static", abstract: "abstract" });
          if (!CP.returnOnly.includes(x.returnType.name))
            flags(fields, x, { returnNullable: "戻り値の Null 許容" });
          x.parameters.forEach((a, i) => {
            const box = node(fields, "fieldset");
            const bar = node(box, "legend", "引数 " + (i + 1));
            button(
              bar,
              "↑",
              () => {
                CP.move(x.parameters, i, -1);
                draw();
              },
              !i,
            );
            button(
              bar,
              "↓",
              () => {
                CP.move(x.parameters, i, 1);
                draw();
              },
              i === x.parameters.length - 1,
            );
            button(bar, "引数削除", () => {
              x.parameters.splice(i, 1);
              draw();
            });
            nameField(box, a, "引数");
            typeFields(box, a);
            literal(box, a, "既定値");
            flags(box, a, { nullable: "Null 許容" });
            input(
              box,
              "説明",
              a.description,
              (v) => (a.description = v),
              true,
              true,
            );
          });
          button(fields, "＋ 引数追加", () => {
            x.parameters.push(CP.parameter());
            draw();
            fields.querySelector("fieldset:last-of-type input").focus();
          });
        }
      }
      input(
        fields,
        kind === "method" ? "処理仕様" : "説明",
        x.description,
        (v) => (x.description = v),
        true,
        true,
      );
      fields.scrollTop = scroll;
    }
    draw();
    dialog.showModal();
    fields.scrollTop = 0;
    fields.querySelector("input").select();
  };
})();
