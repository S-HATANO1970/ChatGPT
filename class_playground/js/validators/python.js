(() => {
  const { words, identifiers, snake } = CP.code;
  const reserved = words(
    "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield",
  );
  const internals = words(
    "self cls __init__ __class__ __dict__ __slots__ __annotations__ _Unset _UNSET __debug__",
  );
  function linearize(x) {
    const rows = x.bases.map((b) => [...(b.mro || [b])]);
    rows.push([...x.bases]);
    x.mro = [x];
    while (rows.some((r) => r.length)) {
      const head = rows.find(
        (r) => r.length && !rows.some((s) => s.slice(1).includes(r[0])),
      )?.[0];
      if (!head) {
        x.error("Python のメソッド解決順序（MRO）が矛盾します");
        return;
      }
      x.mro.push(head);
      for (const row of rows) if (row[0] === head) row.shift();
    }
  }
  CP.code.rules.python = (x) => {
    linearize(x);
    if (x.parents.length > 1) {
      if (x.parents.some((b) => b.hasInit || b.args.length))
        x.error("複数の親にまたがる初期化は安全に生成できません");
      else x.warn("多重継承は記載順に基づく MRO で解決します");
    }
    const members = new Map();
    const seenMethods = new Set();
    for (const m of x.methods) {
      const key = snake(m.name);
      if (
        seenMethods.has(key) &&
        x.methods.some(
          (other) =>
            other !== m &&
            snake(other.name) === key &&
            other.visibility !== m.visibility,
        )
      )
        x.error(m.name + " は可視性の異なる同名メソッドと衝突します");
      seenMethods.add(key);
    }
    identifiers(x, (s, kind, obj) => {
      const raw = kind === "class" ? obj.name : snake(obj.name);
      if (
        reserved.has(s) ||
        reserved.has(raw) ||
        internals.has(raw) ||
        /^__.*__$/.test(raw)
      )
        x.error(obj.name + " は Python の予約語または特殊な識別子です");
      if (kind === "field" || kind === "method") {
        const key = s.startsWith("__")
          ? "_" + x.c.name.replace(/^_+/, "") + s
          : s;
        if (members.has(key) && members.get(key) !== kind)
          x.error(s + " は属性とメソッドで衝突します");
        members.set(key, kind);
        if (
          [
            "staticmethod",
            "classmethod",
            "abstractmethod",
            "set",
            "_UNSET",
          ].includes(s)
        )
          x.error(s + " は生成処理で使用する名前です");
      }
      if (
        kind === "class" &&
        (reserved.has(snake(s)) ||
          ["typing", "abc", "__future__"].includes(snake(s)) ||
          [
            "ABC",
            "ClassVar",
            "Never",
            "TYPE_CHECKING",
            "NotImplementedError",
            "int",
            "float",
            "str",
            "bool",
            "object",
            "dict",
            "set",
            "list",
            "_Unset",
          ].includes(s))
      )
        x.error(s + " はモジュール名・組み込み識別子と衝突します");
    });
    if (x.fields.some((a) => a.readOnly))
      x.warn(
        "読み取り専用はコメントで示します。Python の実行時には再代入を禁止しません",
      );
    if (x.c.kind === "abstract" && !x.required.size)
      x.warn("ABC でも抽象メソッドがなければインスタンス化できます");
  };
})();
