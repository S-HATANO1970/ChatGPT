(() => {
  const snake = (s) =>
    s
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase();
  const collection = (t) => ["list", "set", "map"].includes(t.kind);
  const empty = (a) =>
    a.initialValue.specified &&
    a.initialValue.value !== null &&
    collection(a.type);
  const nullable = (m) =>
    !!(m.returnNullable || (m.source?.nullable && !m.parameters.length));
  const indent = (s, n = 1) =>
    s
      .split("\n")
      .map((line) => (line ? "    ".repeat(n) + line : ""))
      .join("\n");
  const join = (parts, sep = "\n\n") => parts.filter(Boolean).join(sep);
  const words = (s) => new Set(s.split(/\s+/));
  const describe = (s, extra = []) => {
    const lines = [...(s ? s.split(/\r\n?|\n/) : []), ...extra].flatMap((x) =>
      x.split(/\r\n?|\n/),
    );
    if (!lines.length) return "";
    return (
      "/**\n" +
      lines
        .map(
          (x) =>
            " * " +
            x
              .replaceAll("*/", "* /")
              .replaceAll("\\", "&#92;")
              .replaceAll("\0", " "),
        )
        .join("\n") +
      "\n */\n"
    );
  };
  function literal(a, lang) {
    const v = a.initialValue.value;
    if (v === null) return lang === "python" ? "None" : "null";
    if (typeof v === "number") {
      const s = String(v);
      return a.type.name === "Float" && !/[.e]/i.test(s) ? s + ".0" : s;
    }
    if (typeof v === "boolean")
      return lang === "python" ? (v ? "True" : "False") : String(v);
    const s = JSON.stringify(v);
    return lang === "php"
      ? s
          .replaceAll("$", "\\$")
          .replace(/(\\+)b/g, (m, bs) => (bs.length % 2 ? bs + "x08" : m))
          .replace(/(\\+)u([a-f0-9]{4})/gi, (m, bs, hex) =>
            bs.length % 2 ? bs + "u{" + hex + "}" : m,
          )
      : s;
  }
  function formatArgs(head, args, tail) {
    const inline = head + args.join(", ") + tail;
    if (inline.length <= 60 || args.length < 2) return inline;
    return head + "\n" + indent(args.join(",\n")) + "\n" + tail;
  }
  function types(p, scalars, wrap, external) {
    function type(t, boxed = false) {
      if (t.kind === "class")
        return p.classes.find((c) => c.id === t.classId).name;
      if (t.kind === "primitive") return scalars(t.name, boxed);
      if (t.kind === "external") return external(t.name);
      return wrap(
        t.kind,
        (t.kind === "map" ? [t.keyType, t.valueType] : [t.elementType]).map(
          (a) => type(a, true),
        ),
      );
    }
    return type;
  }
  function methods(c) {
    return [
      ...CP.accessors(c).map((m) => ({
        ...m,
        parameters: m.parameters.map((a) => ({
          ...a,
          initialValue: { specified: false, value: null },
        })),
      })),
      ...c.methods,
    ];
  }
  function build(p, lang) {
    const spec = CP.code.languages[lang];
    const results = p.classes.map((c) => ({
      c,
      p,
      lang,
      spec,
      filename: spec.file(c.name),
      errors: [],
      warnings: [],
      code: "",
      parents: [],
      interfaces: [],
      methods: methods(c),
      fields: [
        ...c.attributes.filter((a) => a.static),
        ...c.attributes.filter((a) => !a.static),
      ],
      own: c.attributes.filter((a) => a.constructorParam),
      isInterface: c.kind === "interface",
      error(msg) {
        if (!this.errors.includes(msg)) this.errors.push(msg);
      },
      warn(msg) {
        if (!this.warnings.includes(msg)) this.warnings.push(msg);
      },
    }));
    const byId = new Map(results.map((x) => [x.c.id, x]));
    for (const r of p.relations) {
      if (!CP.isBase(r)) continue;
      const base = byId.get(r.sourceId),
        child = byId.get(r.targetId);
      if (!child) continue;
      if (!base) {
        child.error("継承先が存在しません");
        continue;
      }
      if (CP.baseKind(child.c, base.c) !== r.kind)
        child.error(
          base.c.name + " との継承・実現関係とクラスの種類が一致しません",
        );
      const list = base.isInterface ? child.interfaces : child.parents;
      if (list.includes(base))
        child.error(base.c.name + " への継承・実現が重複しています");
      else list.push(base);
    }
    const pending = new Set(),
      done = new Set();
    function visit(x) {
      if (done.has(x)) return;
      if (pending.has(x)) {
        x.error("継承関係が循環しています");
        return;
      }
      pending.add(x);
      const bases = [...x.parents, ...x.interfaces];
      bases.forEach(visit);
      x.bases = bases;
      x.inherited = x.parents[0]?.args || [];
      x.args = [...x.inherited, ...x.own];
      x.hasInit = spec.init(x);
      try {
        if (
          results.some(
            (y) =>
              y !== x && y.filename.toLowerCase() === x.filename.toLowerCase(),
          )
        )
          x.error("ファイル名が衝突します：" + x.filename);
        for (const b of bases)
          if (b.errors.length)
            x.error(b.c.name + " を継承できません：" + b.errors[0]);
        if (!x.errors.length) {
          CP.code.validate(x);
          spec.validate(x);
          if (!x.errors.length) x.code = spec.render(x).trimEnd() + "\n";
        }
      } catch (e) {
        x.error("生成できません：" + e.message);
      }
      done.add(x);
      pending.delete(x);
    }
    results.forEach(visit);
    // A referenced type must be available, even if it appears only in an annotation.
    let changed;
    do {
      changed = false;
      for (const x of results) {
        if (x.errors.length) continue;
        const check = (t) => {
          if (t.kind === "class") {
            const y = byId.get(t.classId);
            if (!y || y.errors.length)
              x.error(
                "参照型 " + (y?.c.name || t.classId) + " を生成できません",
              );
          } else if (t.kind === "map") {
            check(t.keyType);
            check(t.valueType);
          } else if (t.elementType) check(t.elementType);
        };
        x.fields.forEach((a) => check(a.type));
        for (const m of x.methods) {
          check(m.returnType);
          m.parameters.forEach((a) => check(a.type));
        }
        for (const b of x.bases)
          if (b.errors.length)
            x.error("継承元 " + b.c.name + " を生成できません");
        if (x.errors.length) {
          x.code = "";
          changed = true;
        }
      }
    } while (changed);
    return results.map(({ c, filename, code, errors, warnings }) => ({
      id: c.id,
      name: c.name,
      filename,
      code,
      errors,
      warnings,
    }));
  }
  CP.code = {
    snake,
    collection,
    empty,
    nullable,
    indent,
    join,
    words,
    describe,
    literal,
    formatArgs,
    types,
    methods,
    build,
    languages: {},
    rules: {},
  };
})();
