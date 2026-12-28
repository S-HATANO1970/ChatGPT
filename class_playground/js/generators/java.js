(() => {
  const {
    types,
    nullable,
    describe,
    join,
    indent,
    formatArgs,
    empty,
    literal,
  } = CP.code;
  function javaType(p, imports, context) {
    const basic = {
      Integer: "int",
      Float: "double",
      String: "String",
      Boolean: "boolean",
      Object: "Object",
      DateTimeImmutable: "java.time.ZonedDateTime",
      Array: "Object",
      Void: "void",
      Never: "void",
    };
    const boxed = { Integer: "Integer", Float: "Double", Boolean: "Boolean" };
    return types(
      p,
      (n, b) => {
        if (n === "Array")
          context?.warn(
            "PHP の array はキーと要素の型が不明なため Object で表現します",
          );
        return (b && boxed[n]) || basic[n];
      },
      (kind, args) => {
        const name = { list: "List", set: "Set", map: "Map" }[kind];
        imports?.add(name);
        return name + "<" + args.join(", ") + ">";
      },
      (name) => {
        if (name === "DateTimeImmutable") return basic.DateTimeImmutable;
        if (name === "Array" || name === "array") {
          context?.warn(
            "PHP の array はキーと要素の型が不明なため Object で表現します",
          );
          return "Object";
        }
        context?.warn(
          "外部型 " + name + " の定義または import を確認してください",
        );
        return name.replace(/~(\w+)~/, "<$1>");
      },
    );
  }
  function key(x, m) {
    const type = javaType(x.p);
    return (
      m.name +
      "(" +
      m.parameters
        .map((a) => type(a.type, a.nullable).split("<")[0])
        .join(", ") +
      ")"
    );
  }
  function render(x) {
    const { p, c, parents, interfaces, isInterface, fields } = x;
    const imports = new Set(),
      type = javaType(p, imports, x);
    function value(a) {
      if (!empty(a)) return literal(a, "java");
      const name = { list: "ArrayList", map: "HashMap", set: "HashSet" }[
        a.type.kind
      ];
      imports.add(name);
      return "new " + name + "<>()";
    }
    const param = (a) => type(a.type, a.nullable) + " " + a.name;
    const docs = (args) =>
      args
        .filter((a) => a.description || a.nullable)
        .map(
          (a) =>
            "@param " +
            a.name +
            " " +
            (a.nullable ? "（Null 許容）" : "") +
            a.description,
        );
    const declaration =
      describe(c.description) +
      "public " +
      (isInterface
        ? "interface "
        : c.kind === "abstract"
          ? "abstract class "
          : "class ") +
      c.name +
      (parents.length ? " extends " + parents[0].c.name : "") +
      (interfaces.length
        ? (isInterface ? " extends " : " implements ") +
          interfaces.map((b) => b.c.name).join(", ")
        : "");
    const body = [
      fields
        .map(
          (a) =>
            describe(a.description, a.nullable ? ["Null 許容"] : []) +
            a.visibility +
            " " +
            (a.static ? "static " : "") +
            (a.readOnly ? "final " : "") +
            param(a) +
            (!a.constructorParam && a.initialValue.specified
              ? " = " + value(a)
              : "") +
            ";",
        )
        .join("\n"),
    ];
    if (x.hasInit) {
      const lines = [];
      if (parents.length)
        lines.push("super(" + x.inherited.map((a) => a.name).join(", ") + ");");
      for (const a of x.own)
        lines.push("this." + a.name + " = " + a.name + ";");
      body.push(
        describe("", docs(x.args)) +
          formatArgs("public " + c.name + "(", x.args.map(param), ") {") +
          "\n" +
          indent(lines.join("\n")) +
          "\n}",
      );
    }
    for (const m of x.methods) {
      const head =
        describe(m.description, docs(m.parameters)) +
        formatArgs(
          (isInterface ? "" : m.visibility + " ") +
            (m.static ? "static " : "") +
            (m.abstract && !isInterface ? "abstract " : "") +
            type(m.returnType, nullable(m)) +
            " " +
            m.name +
            "(",
          m.parameters.map(param),
          ")",
        );
      if (isInterface || m.abstract) {
        body.push(head + ";");
        continue;
      }
      let line = 'throw new UnsupportedOperationException("Not implemented");';
      if (m.source) {
        const name = m.source.name,
          field = (m.static ? c.name : "this") + "." + name;
        line = m.parameters.length
          ? field + " = " + name + ";"
          : "return " + field + ";";
      }
      body.push(head + " {\n" + indent(line) + "\n}");
    }
    return join([
      [...imports]
        .sort()
        .map((n) => "import java.util." + n + ";")
        .join("\n"),
      declaration + " {\n" + indent(join(body)) + "\n}",
    ]);
  }
  CP.code.languages.java = {
    file: (n) => n + ".java",
    member: (a) => a.name,
    param: (n) => n,
    key,
    init: (x) => x.args.length > 0,
    render,
    validate: CP.code.rules.java,
  };
})();
