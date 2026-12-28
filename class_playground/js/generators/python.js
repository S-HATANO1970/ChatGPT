(() => {
  const { snake, indent, join, nullable, formatArgs, types, empty, literal } =
    CP.code;
  const member = (a) =>
    ({ public: "", protected: "_", private: "__" })[a.visibility] +
    snake(a.name);
  const file = (name) => snake(name) + ".py";
  const init = (x) => x.fields.some((a) => !a.static) || x.inherited.length > 0;
  const clean = (s) => s.replaceAll("\0", "\\0").replace(/\r\n?/g, "\n");
  const doc = (s) =>
    s
      ? '"""' + clean(s).replaceAll("\\", "\\\\").replaceAll('"', '\\"') + '"""'
      : "";
  const comments = (a) =>
    join([a.description, a.readOnly ? "読み取り専用" : ""], "\n")
      .split(/\r\n?|\n/)
      .filter(Boolean)
      .map((line) => "# " + clean(line) + "\n")
      .join("");
  function render(x) {
    const { c, p, fields, bases, methods } = x;
    const abc = new Set(),
      typing = new Set(),
      refs = new Set();
    const type = types(
      p,
      (n) =>
        ({
          Integer: "int",
          Float: "float",
          Boolean: "bool",
          Object: "object",
          DateTimeImmutable: "datetime",
          Array: "object",
          Void: "None",
          Never: "Never",
          String: "str",
        })[n],
      (kind, args) =>
        (kind === "map" ? "dict" : kind) + "[" + args.join(", ") + "]",
      (name) => {
        if (name === "DateTimeImmutable") return "datetime";
        if (name === "Array" || name === "array") return "object";
        needsForward = true;
        x.warn("外部型 " + name + " の定義または import を確認してください");
        return name.replace(/~(\w+)~/, "[$1]");
      },
    );
    let needsDatetime = false,
      needsForward = false;
    const hint = (t, optional = false) => {
      const record = (v) => {
        if (v.name === "DateTimeImmutable") needsDatetime = true;
        if (v.name === "Array" || v.name === "array")
          x.warn(
            "PHP の array はキーと要素の型が不明なため object で表現します",
          );
        if (v.kind === "primitive" && v.name === "Never") typing.add("Never");
        if (v.kind === "class") refs.add(type(v));
        if (v.elementType) record(v.elementType);
        if (v.kind === "map") {
          record(v.keyType);
          record(v.valueType);
        }
      };
      record(t);
      return type(t) + (optional ? " | None" : "");
    };
    const value = (a) =>
      empty(a)
        ? { list: "[]", map: "{}", set: "set()" }[a.type.kind]
        : literal(a, "python");
    let sentinel = false;
    function param(a) {
      let text = snake(a.name) + ": " + hint(a.type, a.nullable);
      if (empty(a)) {
        sentinel = true;
        return text + " | _Unset = _UNSET";
      }
      if (a.initialValue.specified) text += " = " + value(a);
      return text;
    }
    const defaults = (args) =>
      args.filter(empty).map((a) => {
        const n = snake(a.name);
        return "if isinstance(" + n + ", _Unset):\n    " + n + " = " + value(a);
      });
    const basesNames = bases.map((b) => b.c.name);
    if (c.kind !== "class" && !bases.some((b) => b.c.kind !== "class")) {
      abc.add("ABC");
      basesNames.push("ABC");
    }
    const header =
      "class " +
      c.name +
      (basesNames.length ? "(" + basesNames.join(", ") + ")" : "") +
      ":";
    const content = [doc(c.description)];
    content.push(
      fields
        .filter((a) => a.static)
        .map((a) => {
          typing.add("ClassVar");
          return (
            comments(a) +
            member(a) +
            ": ClassVar[" +
            hint(a.type, a.nullable) +
            "]" +
            (a.initialValue.specified ? " = " + value(a) : "")
          );
        })
        .join("\n"),
    );
    if (x.hasInit) {
      const body = defaults(x.args);
      if (x.parents[0]?.hasInit)
        body.push(
          "super().__init__(" +
            x.inherited.map((a) => snake(a.name)).join(", ") +
            ")",
        );
      for (const a of fields.filter((a) => !a.static)) {
        const v = a.constructorParam
          ? snake(a.name)
          : a.initialValue.specified
            ? value(a)
            : "";
        body.push(
          comments(a) +
            "self." +
            member(a) +
            ": " +
            hint(a.type, a.nullable) +
            (v ? " = " + v : ""),
        );
      }
      content.push(
        formatArgs(
          "def __init__(",
          ["self", ...x.args.map(param)],
          ") -> None:",
        ) +
          "\n" +
          indent(body.join("\n")),
      );
    }
    for (const m of methods) {
      const receiver = m.static ? "cls" : "self",
        a = m.source;
      const attrs = m.static ? [a ? "@classmethod" : "@staticmethod"] : [];
      if (m.abstract || x.isInterface) {
        abc.add("abstractmethod");
        attrs.push("@abstractmethod");
      }
      const args = m.parameters.map(param);
      if (a || !m.static) args.unshift(receiver);
      attrs.push(
        formatArgs(
          "def " + member(m) + "(",
          args,
          ") -> " + hint(m.returnType, nullable(m)) + ":",
        ),
      );
      const body = [];
      if (a) {
        const field = receiver + "." + member(a);
        body.push(
          m.parameters.length
            ? field + " = " + snake(a.name)
            : "return " + field,
        );
      } else {
        const info = m.parameters
          .filter((v) => v.description)
          .map((v) => snake(v.name) + ": " + v.description);
        body.push(
          doc(join([m.description, ...info], "\n")),
          ...defaults(m.parameters),
          'raise NotImplementedError("Not implemented")',
        );
      }
      content.push(attrs.join("\n") + "\n" + indent(join(body, "\n")));
    }
    const forward = refs.has(c.name);
    refs.delete(c.name);
    for (const b of bases) refs.delete(b.c.name);
    if (refs.size) typing.add("TYPE_CHECKING");
    const imports = join(
      [
        refs.size || forward || needsForward
          ? "from __future__ import annotations"
          : "",
        abc.size ? "from abc import " + [...abc].join(", ") : "",
        needsDatetime ? "from datetime import datetime" : "",
        typing.size
          ? "from typing import " + [...typing].sort().join(", ")
          : "",
        ...bases.map((b) => "from " + snake(b.c.name) + " import " + b.c.name),
      ],
      "\n",
    );
    const checks = refs.size
      ? "if TYPE_CHECKING:\n" +
        indent(
          [...refs].map((n) => "from " + snake(n) + " import " + n).join("\n"),
        )
      : "";
    const marker = sentinel
      ? "class _Unset:\n    pass\n\n\n_UNSET = _Unset()"
      : "";
    return join(
      [
        join([imports, checks]),
        marker,
        header + "\n" + indent(join(content) || "pass"),
      ],
      "\n\n\n",
    );
  }
  CP.code.languages.python = {
    file,
    member,
    param: snake,
    key: (_, m) => member(m),
    init,
    render,
    validate: CP.code.rules.python,
  };
})();
