(() => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const aliases = new Map(
    Object.entries({
      int: "Integer",
      integer: "Integer",
      float: "Float",
      double: "Float",
      str: "String",
      string: "String",
      bool: "Boolean",
      boolean: "Boolean",
      object: "Object",
      void: "Void",
      none: "Void",
      never: "Never",
      noreturn: "Never",
    }),
  );
  const named = (list, name) => list.find((x) => x.name === name);
  function diff(before, after) {
    const rows = [],
      loss = [];
    const collect = (p) => {
      const result = { クラス: [], 属性: [], メソッド: [], 引数: [], 関連: [] };
      for (const { attributes, methods, ...c } of p.classes) {
        result.クラス.push(c);
        for (const a of attributes)
          result.属性.push({ ...a, path: c.name + "." + a.name });
        for (const { parameters, ...m } of methods) {
          result.メソッド.push({ ...m, path: c.name + "." + m.name });
          for (const a of parameters)
            result.引数.push({
              ...a,
              path: c.name + "." + m.name + "." + a.name,
            });
        }
      }
      for (const r of p.relations)
        result.関連.push({
          ...r,
          path:
            p.classes.find((c) => c.id === r.sourceId).name +
            " " +
            CP.arrow(r) +
            " " +
            p.classes.find((c) => c.id === r.targetId).name,
        });
      return result;
    };
    const a = collect(before),
      b = collect(after);
    for (const k of Object.keys(a)) {
      const old = new Map(a[k].map((x) => [x.id, x])),
        ids = new Set(b[k].map((x) => x.id));
      const deleted = a[k].filter((x) => !ids.has(x.id));
      const added = b[k].filter((x) => !old.has(x.id)).length;
      const changed = b[k].filter(
        (x) => old.has(x.id) && !same(old.get(x.id), x),
      ).length;
      if (added || deleted.length || changed)
        rows.push(
          k + " ＋" + added + " 変更" + changed + " 削除" + deleted.length,
        );
      else if (a[k].some((x, i) => x.id !== b[k][i].id))
        rows.push(k + "の順序変更");
      loss.push(...deleted.map((x) => k + " " + (x.path || x.name)));
    }
    return { summary: rows.join(" ／ ") || "設計の変更なし", loss };
  }
  CP.reconcile = (base, ast, answers = {}) => {
    const questions = [];
    try {
      return integrate(base, ast, answers, questions);
    } catch (error) {
      error.questions = questions;
      throw error;
    }
  };
  function integrate(base, ast, answers, questions) {
    const p = structuredClone(base),
      warnings = [...ast.warnings],
      risks = [];
    const oldClasses = structuredClone(base.classes);
    const ask = (key, label, options) => {
      questions.push({ key, label, options });
      return options.find(([id]) => id === answers[key])?.[0] || options[0][0];
    };
    function match(list, inputs, raw, scope, label, similar) {
      const exact = named(list, raw.name);
      if (exact) return exact;
      const missing = list.filter((x) => !named(inputs, x.name));
      const candidates = missing.filter(similar);
      if (
        !candidates.length &&
        missing.length === 1 &&
        inputs.filter((x) => !named(list, x.name)).length === 1
      )
        candidates.push(missing[0]);
      if (!candidates.length) return;
      const id = ask(
        "rename:" + scope + ":" + raw.line,
        scope + " " + label + "「" + raw.name + "」の扱い",
        [
          [":new", "新規追加（消えた要素は削除）"],
          ...candidates.map((x) => [
            x.id,
            x.name + " → " + raw.name + " に改名",
          ]),
        ],
      );
      return candidates.find((x) => x.id === id);
    }
    const used = new Set();
    function retain(old, create, name) {
      if (!old) return create(name);
      if (used.has(old.id))
        throw Error("同じ要素を複数の改名先に指定できません：" + old.name);
      used.add(old.id);
      return { ...old, name };
    }
    p.classes = ast.classes.map((raw) => {
      const old = match(oldClasses, ast.classes, raw, "", "クラス", (c) =>
        [...c.attributes, ...c.methods].some((v) =>
          named([...raw.attributes, ...raw.methods], v.name),
        ),
      );
      const c = retain(old, CP.klass, raw.name);
      c.kind =
        raw.kind ||
        (!raw.declared &&
        ast.relations.some(
          (r) => r.kind === "realization" && r.from === raw.name,
        )
          ? "interface"
          : "class");
      return c;
    });
    const ids = new Set(p.classes.map((c) => c.id));
    for (const id of Object.keys(p.layout))
      if (!ids.has(id)) delete p.layout[id];
    function type(text, line, prior, ret = false) {
      const fail = (msg) => {
        throw Error(line + "行目：" + msg);
      };
      if (prior && prior.kind === "map" && text === "Map") return prior;
      const group = text.match(/^(List|Set)~(\w+)~$/i);
      if (group)
        return {
          kind: group[1].toLowerCase(),
          elementType: type(group[2], line, prior?.elementType),
        };
      const target = named(p.classes, text);
      const basic = aliases.get(text.toLowerCase());
      if (
        target &&
        basic === text &&
        !(prior?.kind === "primitive" && prior.name === text) &&
        prior?.classId !== target.id
      )
        fail("クラス名と基本型が同じため区別できません：" + text);
      if (target && !(prior?.kind === "primitive" && prior.name === text))
        return CP.ref(target);
      if (!basic) {
        if (prior?.kind === "primitive" && prior.name === text) return prior;
        return { kind: "external", name: text };
      }
      if (CP.returnOnly.includes(basic)) {
        if (!ret) fail(basic + " は戻り値のみ指定できます");
        return CP.primitive(basic);
      }
      return CP.primitive(basic);
    }
    function checkChange(old, t, path) {
      if (!old || same(old.type, t)) return;
      if (JSON.stringify(old.type).includes('"classId"'))
        risks.push(path + " の参照型が変わります");
      if (!old.initialValue?.specified) return;
      const v = old.initialValue.value;
      const valid =
        v === null
          ? old.nullable
          : CP.isEmptyCollection(t, v) ||
            (t.kind === "primitive" &&
              {
                Integer: Number.isInteger(v),
                Float: Number.isFinite(v),
                String: typeof v === "string",
                Boolean: typeof v === "boolean",
                Object: true,
              }[t.name]);
      if (!valid)
        warnings.push(
          path +
            " の初期値・既定値が新しい型と一致しません。反映後に修正してください",
        );
    }
    function typed(raw, old, create, path) {
      const a = retain(old, create, raw.name);
      a.type =
        raw.type === null
          ? (old?.type ?? CP.primitive("Object"))
          : type(raw.type, raw.line, old?.type);
      if (raw.nullable) a.nullable = true;
      checkChange(old, a.type, path + "." + a.name);
      return a;
    }
    const display = (t) => CP.typeName(p, t, true);
    const normalize = (t) =>
      named(p.classes, t)
        ? t
        : t.replace(/\w+/g, (v) =>
            named(p.classes, v) ? v : aliases.get(v.toLowerCase()) || v,
          );
    const equivalent = (t, s) => {
      if (s === null) return false;
      try {
        return display(t) === s || display(t) === normalize(s);
      } catch {
        return false;
      }
    };
    const signature = (m, raw) =>
      m.name === raw.name &&
      m.parameters.length === raw.parameters.length &&
      m.parameters.every((a, i) => {
        const input = raw.parameters[i];
        return input.type === null
          ? input.name === a.name
          : equivalent(a.type, input.type);
      });
    const full = (m, raw) =>
      signature(m, raw) &&
      equivalent(m.returnType, raw.returnType) &&
      (!raw.visibility || raw.visibility === m.visibility) &&
      m.static === raw.static &&
      !raw.abstract &&
      m.parameters.every((a, i) => a.name === raw.parameters[i].name);
    for (const [i, c] of p.classes.entries()) {
      const raw = ast.classes[i],
        old = oldClasses.find((v) => v.id === c.id) || CP.klass(c.name);
      c.attributes = raw.attributes.map((v) => {
        const prev = match(
          old.attributes,
          raw.attributes,
          v,
          c.name,
          "属性",
          (a) => equivalent(a.type, v.type),
        );
        const a = typed(v, prev, CP.attribute, c.name);
        if (!v.visibility && !prev && v.type !== null && !v.nullable)
          warnings.push(v.line + "行目：可視性がない属性は private にします");
        a.visibility = v.visibility || a.visibility;
        a.static = v.static;
        return a;
      });
      // Reserve exact overload matches before considering changed signatures.
      const pending = new Set(raw.methods),
        pairs = new Map(),
        available = new Set(old.methods);
      const unchangedOrder = old.methods.every(
        (m, j) =>
          raw.methods[j] &&
          signature(m, raw.methods[j]) &&
          m.parameters.every(
            (a, k) => a.name === raw.methods[j].parameters[k].name,
          ),
      );
      // 型を明記した宣言から照合し、省略した宣言が別の候補を奪うのを防ぐ。
      const omitted = (m) => m.parameters.filter((a) => a.type === null).length;
      const ordered = [...raw.methods.entries()].sort(
        ([, a], [, b]) => omitted(a) - omitted(b),
      );
      for (const [j, v] of ordered) {
        const candidates = [...available].filter((m) => signature(m, v));
        if (candidates.length > 1 && omitted(v))
          throw Error(
            v.line +
              "行目：" +
              v.name +
              " の候補が複数あります。引数の型を指定してください",
          );
        if (candidates.length === 1) {
          pairs.set(v, candidates[0]);
          available.delete(candidates[0]);
          pending.delete(v);
        } else if (
          candidates.length > 1 &&
          candidates.some((m) =>
            m.parameters.some((a) => a.type.kind === "map"),
          )
        ) {
          const exact =
            unchangedOrder && candidates.includes(old.methods[j])
              ? [old.methods[j]]
              : candidates.filter((m) =>
                  m.parameters.every((a, j) => a.name === v.parameters[j].name),
                );
          if (exact.length !== 1)
            throw Error(
              v.line +
                "行目：Map のオーバーロードを区別できません。GUI で編集してください",
            );
          pairs.set(v, exact[0]);
          available.delete(exact[0]);
          pending.delete(v);
        }
      }
      const skip = new Set();
      const consume = (v) => {
        skip.add(v);
        pending.delete(v);
      };
      for (const m of CP.accessors(c)) {
        const key = m.parameters.length ? "setter" : "getter";
        const before = CP.accessors(old).find(
          (x) =>
            x.source.id === m.source.id &&
            x.parameters.length === m.parameters.length,
        );
        const exact = [...pending].find((v) => full(m, v));
        if (exact) {
          if (!base.settings.showAccessors)
            warnings.push(
              exact.line +
                "行目：" +
                m.name +
                " は設定済みの自動生成メソッドです。現在は非表示です",
            );
          consume(exact);
          continue;
        }
        const edited =
          [...pending].find(
            (v) => signature(m, v) || (before && signature(before, v)),
          ) ||
          (base.settings.showAccessors
            ? [...pending].find(
                (v) => v.name === m.name || v.name === before?.name,
              )
            : undefined);
        if (!base.settings.showAccessors && !edited) continue;
        const options = [
          ["keep", "生成設定を維持（該当する記述は再生成）"],
          ["off", "生成を OFF にして記述を除外"],
        ];
        if (edited)
          options.push(["normal", "生成を OFF にして通常メソッドとして登録"]);
        const answer = ask(
          "access:" + m.source.id + key,
          c.name + "." + m.name + " の記述が変更または削除されています",
          options,
        );
        if (answer !== "keep") m.source[key] = false;
        if (edited && answer !== "normal") consume(edited);
      }
      for (const v of [...pending]) {
        const sameName = [...available].filter((m) => m.name === v.name);
        if (
          sameName.length === 1 &&
          [...pending].filter((x) => x.name === v.name).length === 1
        ) {
          pairs.set(v, sameName[0]);
          available.delete(sameName[0]);
          pending.delete(v);
          continue;
        }
        if (sameName.length) {
          warnings.push(
            v.line + "行目：オーバーロードの照合が一意でないため新規扱いです",
          );
          continue;
        }
        const candidate = match(
          [...available].filter((x) => !named([...pending], x.name)),
          [...pending],
          v,
          c.name,
          "メソッド",
          (m) => signature({ ...m, name: v.name }, v),
        );
        if (candidate) {
          pairs.set(v, candidate);
          available.delete(candidate);
          pending.delete(v);
          continue;
        }
        const possible = CP.accessors({
          attributes: c.attributes.map((a) => ({
            ...a,
            getter: true,
            setter: true,
          })),
        }).filter((m) => full(m, v));
        if (possible.length === 1) {
          const m = possible[0],
            a = c.attributes.find((x) => x.id === m.source.id),
            flag = m.parameters.length ? "setter" : "getter";
          if (
            !a[flag] &&
            ask(
              "convert:" + v.line,
              c.name +
                "." +
                v.name +
                " を " +
                a.name +
                " の自動生成に変換しますか？",
              [
                ["method", "通常メソッド"],
                ["convert", flag + " 生成を ON"],
              ],
            ) === "convert"
          ) {
            a[flag] = true;
            consume(v);
          }
        }
      }
      c.methods = raw.methods
        .filter((v) => !skip.has(v))
        .map((v) => {
          const prev = pairs.get(v),
            m = retain(prev, CP.method, v.name);
          m.visibility = v.visibility || m.visibility;
          m.abstract = v.abstract;
          m.static =
            v.static || !!(prev?.abstract && prev.static && v.abstract);
          m.returnType = type(v.returnType, v.line, prev?.returnType, true);
          if (CP.returnOnly.includes(m.returnType.name))
            delete m.returnNullable;
          else if (v.returnNullable) m.returnNullable = true;
          if (prev)
            checkChange(
              { type: prev.returnType },
              m.returnType,
              c.name + "." + v.name + " 戻り値",
            );
          m.parameters = v.parameters.map((a) => {
            const prior = match(
              prev?.parameters || [],
              v.parameters,
              a,
              c.name + "." + m.name + " " + a.name,
              "引数",
              (x) => equivalent(x.type, a.type),
            );
            return typed(a, prior, CP.parameter, c.name + "." + m.name);
          });
          return m;
        });
    }
    for (const r of ast.relations.filter(CP.isBase)) {
      if (
        CP.baseKind(named(p.classes, r.to), named(p.classes, r.from)) !== r.kind
      )
        throw Error(
          r.line +
            "行目：" +
            r.from +
            " と " +
            r.to +
            " の種類に合わない継承・実現です",
        );
    }
    const remaining = new Set(base.relations);
    const records = ast.relations.map(({ from, to, line, ...rest }) => ({
      ...rest,
      sourceId: named(p.classes, from).id,
      targetId: named(p.classes, to).id,
    }));
    const matches = new Map();
    // A group of identical lines carries no individual identity in Mermaid.
    // Keep its order only when the complete group is unchanged.
    const ambiguous = new Set();
    const reserved = new Set();
    for (const keys of [
      [
        "sourceId",
        "targetId",
        "kind",
        "label",
        "sourceMultiplicity",
        "targetMultiplicity",
        "direction",
      ],
      ["sourceId", "targetId", "kind", "label"],
      ["sourceId", "targetId", "direction", "label"],
      ["sourceId", "targetId", "label"],
      ["sourceId", "targetId", "kind"],
      ["sourceId", "targetId"],
    ]) {
      for (const r of records) {
        if (matches.has(r) || ambiguous.has(r)) continue;
        const test = (x) => keys.every((k) => x[k] === r[k]);
        const found = [...remaining].filter((x) => !reserved.has(x) && test(x));
        const group = records.filter(
          (x) => !matches.has(x) && !ambiguous.has(x) && test(x),
        );
        if (
          keys.length === 7 &&
          found.length &&
          found.length !== group.length
        ) {
          found.forEach((x) => reserved.add(x));
          group.forEach((x) => ambiguous.add(x));
          risks.push(
            "同じ記法の関連の件数が変わったため、該当する対応付けを引き継ぎません",
          );
        } else if (
          found.length === group.length &&
          (keys.length === 7 || found.length === 1)
        ) {
          matches.set(r, found[0]);
          remaining.delete(found[0]);
        }
      }
    }
    // Reversing a bidirectional line also reverses the two attribute roles.
    for (const r of records) {
      if (
        matches.has(r) ||
        ambiguous.has(r) ||
        r.sourceId === r.targetId ||
        r.direction !== "both"
      )
        continue;
      const reverse = [...remaining].filter(
        (old) =>
          !reserved.has(old) &&
          old.direction === "both" &&
          old.sourceId === r.targetId &&
          old.targetId === r.sourceId &&
          old.label === r.label,
      );
      if (
        reverse.length !== 1 ||
        records.filter(
          (v) =>
            v.sourceId === r.sourceId &&
            v.targetId === r.targetId &&
            v.label === r.label,
        ).length !== 1
      )
        continue;
      const [old] = reverse;
      matches.set(r, {
        ...old,
        attributeId: old.reverseAttributeId ?? null,
        reverseAttributeId: old.attributeId,
      });
      remaining.delete(old);
    }
    p.relations = records.map((r) => {
      const prev = matches.get(r);
      if (prev && Object.keys(r).some((k) => prev[k] !== r[k]))
        risks.push("関連の方向・種類・多重度またはラベルが変更されます");
      const link = {
        ...(prev || CP.relation(r.sourceId, r.targetId, r.kind)),
        ...r,
      };
      for (const k of ["attributeId", "reverseAttributeId"]) {
        if (!link[k]) continue;
        const owner = p.classes.find(
          (c) => c.id === (k === "attributeId" ? link.sourceId : link.targetId),
        );
        if (
          !CP.structural(r) ||
          (k === "reverseAttributeId" && r.direction !== "both") ||
          !owner.attributes.some((a) => a.id === link[k])
        ) {
          risks.push(owner.name + " の属性との対応付けを解除します");
          link[k] = null;
        }
      }
      return link;
    });
    const height = (c) =>
      190 +
      38 *
        (c.attributes.length +
          c.methods.length +
          (p.settings.showAccessors ? CP.accessors(c).length : 0));
    const rowStep = Math.max(330, ...p.classes.map(height)) + 85;
    // Walk connected cards in a serpentine grid, without reordering design data.
    const order = [],
      waiting = new Set(p.classes.map((c) => c.id));
    const links = new Map(p.classes.map((c) => [c.id, []]));
    for (const r of p.relations) {
      links.get(r.sourceId).push(r.targetId);
      links.get(r.targetId).push(r.sourceId);
    }
    while (waiting.size) {
      const last = order.at(-1);
      const next =
        (last && links.get(last).find((id) => waiting.has(id))) ||
        [...waiting].find((id) => links.get(id).length === 1) ||
        waiting.values().next().value;
      waiting.delete(next);
      order.push(next);
    }
    let slot = 0;
    for (const id of order) {
      const c = p.classes.find((v) => v.id === id);
      if (p.layout[c.id]) continue;
      let x, y;
      do {
        x = 44 + [0, 1, 1, 0][slot % 4] * 516;
        y = 48 + Math.floor(slot / 2) * rowStep;
        slot++;
      } while (
        p.classes.some((o) => {
          const pos = p.layout[o.id];
          return (
            pos &&
            Math.abs(x - pos.x) < 390 &&
            y + height(c) + 60 > pos.y &&
            pos.y + height(o) + 60 > y
          );
        })
      );
      p.layout[c.id] = { x, y };
    }
    warnings.push(...CP.validate(p));
    return {
      data: p,
      questions,
      warnings: [...new Set(warnings)],
      risks: [...new Set(risks)],
      ...diff(base, p),
    };
  }
})();
