(() => {
  const {
    types,
    nullable,
    describe,
    join,
    indent,
    formatArgs,
    collection,
    empty,
    literal,
  } = CP.code;
  const init = (x) =>
    x.args.length > 0 ||
    x.fields.some((a) => a.readOnly) ||
    !!x.parents[0]?.hasInit;
  function render(x) {
    const { p, c, parents, interfaces, isInterface, fields } = x;
    const primitive = (n) =>
      ({
        Integer: "int",
        Float: "float",
        Boolean: "bool",
        String: "string",
        Object: "object",
        DateTimeImmutable: "DateTimeImmutable",
        Array: "array",
        Void: "void",
        Never: "never",
      })[n];
    const external = (name) => {
      if (name === "Array" || name === "array") return "array";
      if (name !== "DateTimeImmutable")
        x.warn("外部型 " + name + " の定義を確認してください");
      return name.split("~")[0];
    };
    const type = types(p, primitive, () => "array", external);
    const docType = types(
      p,
      primitive,
      (kind, args) =>
        kind === "map" ? "array<" + args.join(", ") + ">" : args[0] + "[]",
      external,
    );
    const hint = (t, n) => (n ? "?" : "") + type(t);
    const info = (t, n) => docType(t) + (n ? "|null" : "");
    const value = (a) => (empty(a) ? "[]" : literal(a, "php"));
    const param = (a) =>
      hint(a.type, a.nullable) +
      " $" +
      a.name +
      (a.initialValue.specified ? " = " + value(a) : "");
    const docs = (args) =>
      args
        .filter((a) => a.description || collection(a.type))
        .map(
          (a) =>
            "@param " +
            info(a.type, a.nullable) +
            " $" +
            a.name +
            (a.description ? " " + a.description : ""),
        );
    const requires = x.bases
      .map((b) => "require_once __DIR__ . '/" + b.c.name + ".php';")
      .join("\n");
    const declaration =
      describe(c.description) +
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
        .map((a) => {
          const comment = describe(
            a.description,
            collection(a.type) ? ["@var " + info(a.type, a.nullable)] : [],
          );
          return (
            comment +
            a.visibility +
            " " +
            (a.static ? "static " : "") +
            (a.readOnly ? "readonly " : "") +
            hint(a.type, a.nullable) +
            " $" +
            a.name +
            (!a.constructorParam && !a.readOnly && a.initialValue.specified
              ? " = " + value(a)
              : "") +
            ";"
          );
        })
        .join("\n"),
    ];
    if (x.hasInit) {
      const lines = [];
      if (parents[0]?.hasInit)
        lines.push(
          "parent::__construct(" +
            x.inherited.map((a) => "$" + a.name).join(", ") +
            ");",
        );
      for (const a of fields)
        if (a.constructorParam || a.readOnly)
          lines.push(
            "$this->" +
              a.name +
              " = " +
              (a.constructorParam ? "$" + a.name : value(a)) +
              ";",
          );
      body.push(
        describe("", docs(x.args)) +
          formatArgs("public function __construct(", x.args.map(param), ")") +
          "\n{\n" +
          indent(lines.join("\n")) +
          "\n}",
      );
    }
    for (const m of x.methods) {
      const tags = docs(m.parameters);
      if (collection(m.returnType))
        tags.push("@return " + info(m.returnType, nullable(m)));
      const head =
        describe(m.description, tags) +
        formatArgs(
          (m.abstract && !isInterface ? "abstract " : "") +
            m.visibility +
            " " +
            (m.static ? "static " : "") +
            "function " +
            m.name +
            "(",
          m.parameters.map(param),
          "): " + hint(m.returnType, nullable(m)),
        );
      if (isInterface || m.abstract) {
        body.push(head + ";");
        continue;
      }
      let line = "throw new \\LogicException('Not implemented');";
      if (m.source) {
        const name = m.source.name,
          field = (m.static ? "self::$" : "$this->") + name;
        line = m.parameters.length
          ? field + " = $" + name + ";"
          : "return " + field + ";";
      }
      body.push(head + "\n{\n" + indent(line) + "\n}");
    }
    return join([
      "<?php",
      requires,
      declaration + "\n{\n" + indent(join(body)) + "\n}",
    ]);
  }
  CP.code.languages.php = {
    file: (n) => n + ".php",
    member: (a) => a.name,
    param: (n) => n,
    key: (_, m) => m.name.toLowerCase(),
    init,
    render,
    validate: CP.code.rules.php,
  };
})();
