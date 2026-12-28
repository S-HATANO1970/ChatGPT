(() => {
  const names = {
    inheritance: "継承",
    realization: "実現",
    association: "関連",
    aggregation: "集約",
    composition: "コンポジション",
    dependency: "依存",
  };
  const byId = (p, id) => p.classes.find((c) => c.id === id);
  const links = (p, c) =>
    p.relations.filter((r) => CP.isBase(r) && r.targetId === c.id);
  const label = (p, r) =>
    byId(p, r.sourceId).name +
    " " +
    CP.arrow(r) +
    " " +
    byId(p, r.targetId).name +
    (r.label ? " : " + r.label : "");
  const methodText = (p, m) =>
    m.name +
    "(" +
    m.parameters
      .map((a) => a.name + " : " + CP.typeName(p, a.type))
      .join(", ") +
    ") : " +
    CP.typeName(p, m.returnType);
  function candidates(p, c) {
    const excluded = new Set([c.id]);
    const queue = [c.id];
    for (const id of queue)
      for (const r of p.relations) {
        if (CP.isBase(r) && r.sourceId === id && !excluded.has(r.targetId)) {
          excluded.add(r.targetId);
          queue.push(r.targetId);
        }
      }
    return p.classes.filter(
      (v) =>
        !excluded.has(v.id) &&
        (c.kind !== "interface" || v.kind === "interface"),
    );
  }
  const baseKind = CP.baseKind;
  function setBases(p, c, order, original = links(p, c)) {
    const options = candidates(p, c);
    const entries = order.map((id) => {
      const parent = options.find((v) => v.id === id);
      if (!parent)
        throw Error(
          "親クラスの種類または継承順を確認してください。自己・子孫クラスは指定できません",
        );
      const kind = baseKind(c, parent);
      return {
        ...(original.find((r) => r.sourceId === id) ||
          CP.relation(id, c.id, kind)),
        kind,
      };
    });
    if (new Set(order).size !== order.length)
      throw Error("継承元の指定が重複しています");
    const old = links(p, c);
    if (
      old.length === entries.length &&
      old.every((r, i) => r.id === entries[i].id && r.kind === entries[i].kind)
    )
      return;
    let i = 0;
    p.relations = p.relations.flatMap((r) => {
      if (!old.includes(r)) return [r];
      const replacement = entries[i++];
      return replacement ? [replacement] : [];
    });
    p.relations.push(...entries.slice(i));
  }
  const sides = (r) =>
    r.direction === "both"
      ? ["attributeId", "reverseAttributeId"]
      : ["attributeId"];
  function endpoint(p, r, key) {
    const reverse = key === "reverseAttributeId";
    const owner = byId(p, reverse ? r.targetId : r.sourceId),
      other = byId(p, reverse ? r.sourceId : r.targetId);
    const mult = reverse ? r.sourceMultiplicity : r.targetMultiplicity;
    return {
      owner,
      other,
      mult,
      candidates: owner.attributes.filter(
        (a) => CP.reference(a.type) === other.id,
      ),
    };
  }
  function suggest(other, mult) {
    const m = CP.multiplicity(mult);
    const base = CP.code
      .snake(other.name)
      .replace(/_([a-z0-9])/g, (_, s) => s.toUpperCase());
    const plural = /[^aeiou]y$/i.test(base)
      ? base.slice(0, -1) + "ies"
      : base + (/(s|x|z|ch|sh)$/i.test(base) ? "es" : "s");
    const a = CP.attribute(
      m?.many ? plural : base,
      m?.many ? { kind: "list", elementType: CP.ref(other) } : CP.ref(other),
    );
    a.nullable = !!(m?.optional && !m.many);
    return a;
  }
  const propose = (a) =>
    a.type.kind === "class" ? (a.nullable ? "0..1" : "1") : "0..*";
  function dependencies(c, other) {
    const uses = (t) =>
      CP.reference(t) === other.id || t.keyType?.classId === other.id;
    return c.methods.filter(
      (m) => uses(m.returnType) || m.parameters.some((a) => uses(a.type)),
    );
  }
  const bound = (p, id) =>
    p.relations.filter(
      (r) => r.attributeId === id || r.reverseAttributeId === id,
    );
  function removeAttributes(p, ids, alsoRelations = false) {
    const set = new Set(ids);
    for (const c of p.classes)
      c.attributes = c.attributes.filter((a) => !set.has(a.id));
    p.relations = p.relations.filter((r) => {
      const keys = ["attributeId", "reverseAttributeId"].filter((k) =>
        set.has(r[k]),
      );
      if (alsoRelations && keys.length) return false;
      for (const k of keys) r[k] = null;
      return true;
    });
  }
  function removeLink(p, id, alsoFields = false) {
    const r = p.relations.find((v) => v.id === id);
    const ids = [r.attributeId, r.reverseAttributeId].filter(Boolean);
    if (alsoFields && ids.some((k) => bound(p, k).length > 1))
      throw Error("他の関連でも使う属性があります。関連だけを削除してください");
    p.relations = p.relations.filter((v) => v.id !== id);
    if (alsoFields) removeAttributes(p, ids);
  }
  function inspect(p) {
    const info = new Map(),
      issues = [];
    const add = (level, c, text, action = {}) =>
      issues.push({ level, cid: c.id, text: c.name + " • " + text, ...action });
    const seen = new Set();
    for (const r of p.relations) {
      const src = byId(p, r.sourceId),
        dst = byId(p, r.targetId);
      const key = JSON.stringify([
        src.id,
        dst.id,
        r.kind,
        r.direction,
        r.label,
      ]);
      if (seen.has(key))
        add("警告", src, "関連が重複しています：" + label(p, r), { rid: r.id });
      seen.add(key);
      if (CP.isBase(r)) {
        if (baseKind(dst, src) !== r.kind)
          add("エラー", dst, "種類に合わない継承・実現です：" + label(p, r), {
            rid: r.id,
          });
        continue;
      }
      if (!CP.structural(r)) continue;
      for (const side of sides(r)) {
        const { owner, other, mult } = endpoint(p, r, side);
        const a = owner.attributes.find((v) => v.id === r[side]);
        const action = { rid: r.id, aid: a?.id, side };
        if (!a) {
          add(
            r[side] ? "警告" : "提案",
            owner,
            other.name +
              " への" +
              names[r.kind] +
              "に対応する属性" +
              (r[side] ? "の所有元が一致しません" : "を検討できます"),
            action,
          );
          continue;
        }
        const m = CP.multiplicity(mult);
        if (CP.reference(a.type) !== other.id)
          add(
            "警告",
            owner,
            a.name + " の型が関連先 " + other.name + " と一致しません",
            action,
          );
        if (mult && m.many !== CP.code.collection(a.type))
          add(
            "警告",
            owner,
            a.name +
              " の多重度は " +
              mult +
              " です。" +
              (m.many ? "List・Set・Map" : "単一値") +
              " を検討してください",
            action,
          );
        else if (mult && !m.many && m.optional !== a.nullable)
          add(
            "警告",
            owner,
            a.name + " の多重度 " + mult + " と Null 許容が一致しません",
            action,
          );
      }
    }
    for (const c of p.classes)
      for (const a of c.attributes) {
        const id = CP.reference(a.type);
        if (id && !bound(p, a.id).length)
          add(
            "提案",
            c,
            a.name + " は " + byId(p, id).name + " 型です。関連を検討できます",
            { aid: a.id, connect: true },
          );
      }
    // The same contract resolution as the code panel, using the full design signature.
    function resolve(c) {
      if (info.has(c.id)) return info.get(c.id);
      const methods = CP.code.methods(c);
      const x = {
        p,
        c,
        methods,
        isInterface: c.kind === "interface",
        designOnly: true,
        spec: { key: (_, m) => CP.signature(m) },
        error: (text) => add("警告", c, text),
        missing: [],
        inherited: [],
        overrides: new Map(),
      };
      info.set(c.id, x);
      x.bases = links(p, c)
        .map((r) => resolve(byId(p, r.sourceId)))
        .sort((a, b) => Number(a.isInterface) - Number(b.isInterface));
      CP.code.contracts(x);
      const own = new Map(methods.map((m) => [CP.signature(m), m]));
      const fields = new Map(c.attributes.map((a) => [a.name, c]));
      const visible = new Map(),
        visited = new Set([c.id]);
      const queue = [...x.bases];
      for (const parent of queue) {
        if (visited.has(parent.c.id)) continue;
        visited.add(parent.c.id);
        queue.push(...parent.bases);
        const source = parent.c,
          attributes = [],
          inheritedMethods = [];
        for (const a of source.attributes) {
          if (a.visibility === "private") continue;
          if (fields.has(a.name))
            add(
              "警告",
              c,
              a.name +
                " は " +
                fields.get(a.name).name +
                " と " +
                source.name +
                " で重複しています",
            );
          else {
            fields.set(a.name, source);
            attributes.push(a);
          }
        }
        for (const m of parent.methods) {
          if (m.visibility === "private") continue;
          const key = CP.signature(m),
            local = own.get(key);
          if (local) {
            if (local.id && !x.overrides.has(local.id))
              x.overrides.set(local.id, source.name + "." + m.name + "()");
            continue;
          }
          const overload = c.methods.find((v) => v.name === m.name);
          if (overload && !m.abstract && !parent.isInterface)
            add(
              "提案",
              c,
              "同名の宣言で引数が異なります：" +
                source.name +
                "." +
                methodText(p, m) +
                " ／ " +
                methodText(p, overload),
              { mid: overload.id },
            );
          const other = visible.get(key);
          if (other) {
            if (
              !m.abstract &&
              !parent.isInterface &&
              !other.abstract &&
              x.bases.includes(parent) &&
              x.bases.includes(other.parent)
            )
              add(
                "警告",
                c,
                "複数の親が " +
                  m.name +
                  "() を定義しています。継承順を確認してください",
              );
            continue;
          }
          visible.set(key, {
            parent,
            abstract: m.abstract || parent.isInterface,
          });
          if (!m.source || p.settings.showAccessors) inheritedMethods.push(m);
        }
        if (attributes.length || inheritedMethods.length)
          x.inherited.push({ source, attributes, methods: inheritedMethods });
      }
      if (c.kind === "class")
        for (const [key, m] of x.required) {
          const owners = queue.filter((b) =>
            b.methods.some(
              (v) => (b.isInterface || v.abstract) && CP.signature(v) === key,
            ),
          );
          const sources = [...new Set(owners.map((b) => b.c.name))];
          if (!sources.length) sources.push(c.name);
          const related = methods.filter((v) => v.name === m.name);
          const blocked =
            own.has(key) ||
            owners.some((b) =>
              b.methods.some(
                (v) =>
                  CP.signature(v) === key &&
                  (CP.typeName(p, v.returnType) !==
                    CP.typeName(p, m.returnType) ||
                    v.static !== m.static),
              ),
            );
          const text =
            sources.join("・") +
            " の " +
            methodText(p, m) +
            (related.length
              ? " ／ 現在：" + related.map((v) => methodText(p, v)).join("、")
              : "");
          x.missing.push({ key, m, text, blocked });
          add(
            "警告",
            c,
            (blocked ? "シグネチャや可視性を確認：" : "実装が必要：") + text,
            { missing: true, mid: own.get(key)?.id },
          );
        }
      return x;
    }
    p.classes.forEach(resolve);
    return { info, issues };
  }
  function implement(p, id, keys) {
    const next = structuredClone(p),
      c = byId(next, id);
    const { missing } = inspect(p).info.get(id);
    for (const item of missing.filter((v) => keys.includes(v.key))) {
      if (item.blocked)
        throw Error("既存メソッドまたは継承元の宣言を確認してください");
      const m = structuredClone(item.m);
      m.id = CP.method().id;
      m.abstract = false;
      for (const a of m.parameters) a.id = CP.parameter().id;
      c.methods.push(m);
    }
    CP.validate(next);
    return next;
  }
  CP.design = {
    names,
    byId,
    links,
    label,
    methodText,
    candidates,
    baseKind,
    setBases,
    sides,
    endpoint,
    suggest,
    propose,
    dependencies,
    bound,
    removeLink,
    removeAttributes,
    inspect,
    implement,
  };
})();
