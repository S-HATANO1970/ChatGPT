(() => {
  // 旧版のモデルと組み合わせても戻り値専用型を判定できるようにする。
  CP.returnOnly ??= ["Void", "Never"];
  const check = (ok, msg = "データ形式が不正です") => {
    if (!ok) throw Error(msg);
  };
  const str = (v) => typeof v === "string";
  const atom = (t) =>
    t.kind === "class" ? ["class", t.classId] : [t.kind, t.name];
  const key = (t) =>
    t.kind === "map"
      ? ["map", atom(t.keyType), atom(t.valueType)]
      : ["list", "set"].includes(t.kind)
        ? [t.kind, atom(t.elementType)]
        : atom(t);
  const signature = (m) =>
    JSON.stringify([m.name, ...m.parameters.map((a) => key(a.type))]);
  function validate(p) {
    check(
      p?.schemaVersion === 1,
      "未対応のデータ形式です（schemaVersion 1 が必要です）",
    );
    check(
      str(p.projectName) &&
        p.projectName.trim() &&
        Array.isArray(p.classes) &&
        Array.isArray(p.relations) &&
        p.layout &&
        typeof p.layout === "object" &&
        !Array.isArray(p.layout),
    );
    check(
      ["editor", "mermaid"].includes(p.settings?.displayMode) &&
        typeof p.settings.showAccessors === "boolean" &&
        (p.settings.showInherited === undefined ||
          typeof p.settings.showInherited === "boolean"),
    );
    const ids = new Set(),
      classes = new Set(p.classes.map((c) => c.id)),
      warnings = [],
      missing = [],
      attrs = new Set();
    function identify(x) {
      check(
        str(x.id) &&
          /^[\w-]+$/.test(x.id) &&
          !Object.hasOwn(Object.prototype, x.id) &&
          !ids.has(x.id),
        "ID が不正または重複しています",
      );
      ids.add(x.id);
    }
    function group(list, label) {
      check(Array.isArray(list));
      const names = new Set();
      for (const x of list) {
        identify(x);
        check(
          str(x.description) && str(x.name) && x.name,
          label + "名を入力してください",
        );
        check(
          /^[A-Za-z_][A-Za-z0-9_]*$/.test(x.name),
          label + "名は半角英数字と _ を使い、数字以外で始めてください",
        );
        if (label !== "メソッド") {
          check(!names.has(x.name), label + "名が重複しています：" + x.name);
          names.add(x.name);
        }
      }
    }
    function scalar(t, path, allowVoid = false) {
      check(
        t &&
          !["keyType", "valueType", "elementType"].some((k) =>
            Object.hasOwn(t, k),
          ),
        "型が不正です",
      );
      if (t.kind === "class") {
        if (!classes.has(t.classId)) missing.push(path);
      } else if (t.kind === "external") {
        check(
          str(t.name) &&
            /^[A-Za-z_]\w*(?:~[A-Za-z_]\w*~)?$/.test(t.name) &&
            !Object.hasOwn(t, "classId"),
          "外部型名が不正です：" + path,
        );
      } else
        check(
          t.kind === "primitive" &&
            (CP.primitives.includes(t.name) ||
              (allowVoid && CP.returnOnly.includes(t.name))),
          "型が不正です：" + path,
        );
    }
    function type(t, path, ret = false) {
      check(t && typeof t === "object", "型が不正です：" + path);
      if (t.kind === "map") check(!Object.hasOwn(t, "elementType"));
      if (["list", "set"].includes(t.kind))
        check(!Object.hasOwn(t, "valueType") && !Object.hasOwn(t, "keyType"));
      if (t.kind === "map") {
        scalar(t.keyType, path + "（キー）");
        scalar(t.valueType, path + "（値）");
      } else if (["set", "list"].includes(t.kind)) scalar(t.elementType, path);
      else scalar(t, path, ret);
    }
    function value(a, path) {
      type(a.type, path);
      const v = a.initialValue;
      check(
        typeof a.nullable === "boolean" &&
          typeof v?.specified === "boolean" &&
          (v.value === null ||
            (v.specified &&
              (CP.isEmptyCollection(a.type, v.value) ||
                str(v.value) ||
                Number.isFinite(v.value) ||
                typeof v.value === "boolean"))),
        "初期値が不正です：" + path,
      );
    }
    function member(m) {
      check(
        Object.hasOwn(CP.visibility, m.visibility) &&
          str(m.visibility) &&
          typeof m.static === "boolean",
      );
    }
    group(p.classes, "クラス");
    for (const c of p.classes) {
      check(str(c.kind) && Object.hasOwn(CP.kinds, c.kind));
      const pos = p.layout[c.id];
      check(
        [pos?.x, pos?.y].every((n) => Number.isFinite(n) && n >= 0),
        "配置が不正です：" + c.name,
      );
      group(c.attributes, "属性");
      group(c.methods, "メソッド");
      const signatures = new Set();
      for (const a of c.attributes) {
        attrs.add(a.id);
        const path = c.name + "." + a.name;
        member(a);
        value(a, path);
        check(
          [a.getter, a.setter, a.constructorParam, a.readOnly].every(
            (v) => typeof v === "boolean",
          ),
        );
        if (a.readOnly && a.setter)
          warnings.push(path + " は読み取り専用ですが Setter が有効です");
        if (a.static && a.constructorParam)
          warnings.push(
            path +
              " は static のためインスタンスのコンストラクタ引数には不向きです",
          );
      }
      for (const m of c.methods) {
        const path = c.name + "." + m.name;
        member(m);
        check(typeof m.abstract === "boolean");
        if (m.static && m.abstract)
          warnings.push(
            path +
              " は static と abstract を併用しています。Mermaid では abstract のみ表示します",
          );
        type(m.returnType, path + " の戻り値", true);
        check(
          m.returnNullable === undefined ||
            (typeof m.returnNullable === "boolean" &&
              !(m.returnNullable && CP.returnOnly.includes(m.returnType.name))),
        );
        group(m.parameters, "引数");
        for (const a of m.parameters) value(a, path + " の引数 " + a.name);
        const sig = signature(m);
        check(!signatures.has(sig), path + " の名前と引数型が重複しています");
        signatures.add(sig);
      }
      for (const m of CP.accessors(c)) {
        if (signatures.has(signature(m)))
          warnings.push(c.name + "." + m.name + " は自動生成と重複します");
        signatures.add(signature(m));
      }
    }
    for (const r of p.relations) {
      identify(r);
      check(
        [
          "association",
          "dependency",
          "inheritance",
          "realization",
          "aggregation",
          "composition",
        ].includes(r.kind) &&
          (["none", "forward", "backward"].includes(r.direction) ||
            (r.kind === "association" && r.direction === "both")),
        "関連の種類または方向が不正です",
      );
      check(
        !/[\r\n;{}<>]|%%/.test(r.label) &&
          ![r.sourceMultiplicity, r.targetMultiplicity].some((s) =>
            /["\r\n;{}<>]|%%/.test(s),
          ),
        "関連に未対応の記号があります",
      );
      check(
        [
          r.kind,
          r.direction,
          r.label,
          r.sourceMultiplicity,
          r.targetMultiplicity,
        ].every(str),
      );
      check(
        CP.multiplicity(r.sourceMultiplicity) &&
          CP.multiplicity(r.targetMultiplicity),
        "多重度が不正です。1、0..1、1..*、2..5 などで指定してください",
      );
      if (
        !classes.has(r.sourceId) ||
        !classes.has(r.targetId) ||
        (r.reverseAttributeId != null && !attrs.has(r.reverseAttributeId)) ||
        (r.attributeId !== null && !attrs.has(r.attributeId))
      )
        missing.push("関連 " + r.id);
    }
    check(
      !missing.length,
      "参照先がありません。先に次の参照を修正してください：" +
        missing.join("、"),
    );
    const parents = new Map(p.classes.map((c) => [c.id, []]));
    for (const r of p.relations.filter(CP.isBase)) {
      check(r.sourceId !== r.targetId, "自己継承・自己実現はできません");
      parents.get(r.targetId).push(r.sourceId);
    }
    const visiting = new Set(),
      done = new Set();
    function visit(id) {
      if (done.has(id)) return;
      check(!visiting.has(id), "継承関係が循環しています");
      visiting.add(id);
      parents.get(id).forEach(visit);
      visiting.delete(id);
      done.add(id);
    }
    classes.forEach(visit);
    check(
      Object.keys(p.layout).length === classes.size,
      "配置情報が一致しません",
    );
    return warnings;
  }
  Object.assign(CP, { validate, signature });
})();
