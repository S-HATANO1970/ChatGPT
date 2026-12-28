(() => {
  const { nullable, collection } = CP.code;
  function validateValue(x, a, path) {
    const { specified, value: v } = a.initialValue,
      t = a.type;
    if (!specified) return;
    if (v === null) {
      if (!a.nullable)
        x.error(path + " は Null 非許容ですが null が指定されています");
      return;
    }
    const ok = collection(t)
      ? CP.isEmptyCollection(t, v)
      : t.kind === "primitive" &&
        {
          Integer: Number.isSafeInteger(v),
          Float: Number.isFinite(v),
          String: typeof v === "string",
          Boolean: typeof v === "boolean",
        }[t.name];
    if (!ok)
      x.error(
        path + " の初期値・既定値が型と一致しないか、安全に表現できません",
      );
    if (typeof v === "string" && v.isWellFormed && !v.isWellFormed())
      x.error(path + " の文字列に不正なサロゲートがあります");
  }
  function duplicates(x, items, key, label) {
    const seen = new Map();
    for (const a of items) {
      const k = key(a);
      if (seen.has(k))
        x.error(
          label + "が衝突します：" + seen.get(k) + " / " + a.name + " → " + k,
        );
      seen.set(k, a.name);
    }
  }
  function params(x, args, label) {
    duplicates(x, args, (a) => x.spec.param(a.name), label + " の引数名");
    let optional = false;
    for (const a of args) {
      const path = label + "." + a.name;
      validateValue(x, a, path);
      if (a.initialValue.specified) {
        optional = true;
        if (x.lang === "java")
          x.warn("Java に既定引数はありません。すべての引数を明示してください");
      } else if (optional && x.lang !== "java")
        x.error(
          path +
            " は既定値付き引数の後にある必須引数です。順序を確認してください",
        );
    }
  }
  function contracts(x) {
    const { p, c, spec } = x;
    const key = (m) => spec.key(x, m);
    const type = (t) => CP.typeName(p, t);
    const signature = (m) =>
      m.name +
      "(" +
      m.parameters.map((a) => type(a.type) + " " + a.name).join(", ") +
      ") : " +
      type(m.returnType);
    const compatible = (a, b) =>
      a.static === b.static &&
      type(a.returnType) === type(b.returnType) &&
      nullable(a) === nullable(b) &&
      a.parameters.length === b.parameters.length &&
      a.parameters.every((v, i) => {
        const w = b.parameters[i];
        return (
          type(v.type) === type(w.type) &&
          v.nullable === w.nullable &&
          (x.lang === "java" ||
            !w.initialValue.specified ||
            v.initialValue.specified)
        );
      });
    const access = { public: 3, protected: 2, private: 1 };
    const required = new Map(),
      provided = new Map();
    for (const base of x.bases) {
      for (const [k, m] of base.required || []) {
        if (required.has(k) && !compatible(required.get(k), m))
          x.error("継承する宣言が競合します：" + signature(m));
        required.set(k, m);
      }
      for (const [k, m] of base.provided || [])
        if (m.visibility !== "private" && !provided.has(k)) provided.set(k, m);
    }
    for (const m of x.methods) {
      const k = key(m),
        prior = provided.get(k);
      if (
        prior &&
        (!compatible(m, prior) ||
          access[m.visibility] < access[prior.visibility])
      )
        x.error("親のメソッドと互換性がありません：" + signature(prior));
      if (m.abstract || x.isInterface) {
        if (required.has(k) && !compatible(m, required.get(k)))
          x.error("抽象メソッドの宣言が一致しません：" + signature(m));
        required.set(k, m);
        provided.delete(k);
      } else provided.set(k, m);
    }
    for (const [k, m] of required) {
      const impl = provided.get(k);
      if (
        impl &&
        compatible(impl, m) &&
        access[impl.visibility] >= access[m.visibility]
      )
        required.delete(k);
      else if (!x.designOnly && (impl || c.kind === "class"))
        x.error("必要なメソッドが未実装または不一致です：" + signature(m));
    }
    x.required = required;
    x.provided = provided;
  }
  CP.code.contracts = contracts;
  CP.code.validate = (x) => {
    const { c, spec, fields, methods, isInterface } = x;
    if (isInterface && fields.length)
      x.error("共通インターフェースに属性・コンストラクタは指定できません");
    const missing = [];
    for (const a of fields) {
      validateValue(x, a, a.name);
      if (a.static && a.constructorParam)
        x.error(a.name + " は static のためコンストラクタ引数にできません");
      if (a.readOnly && a.setter)
        x.error(a.name + " は読み取り専用のため Setter を生成できません");
      if (!a.constructorParam && !a.initialValue.specified)
        missing.push(a.name);
    }
    if (missing.length) x.warn("初期化方法が未指定です：" + missing.join("、"));
    duplicates(x, fields, spec.member, "属性名");
    duplicates(x, methods, (m) => spec.key(x, m), "メソッド名・シグネチャ");
    params(x, x.args, "コンストラクタ");
    for (const m of methods) {
      if (isInterface && (m.static || m.visibility !== "public"))
        x.error(
          m.name +
            " はインターフェースの public インスタンスメソッドにしてください",
        );
      if (m.abstract && c.kind === "class")
        x.error(m.name + " は抽象メソッドです。クラスの種類を確認してください");
      if (m.abstract && m.visibility === "private")
        x.error(m.name + " は private のため子クラスで実装できません");
      params(x, m.parameters, m.name);
    }
    contracts(x);
  };
  CP.code.identifiers = (x, check) => {
    check(x.c.name, "class", x.c);
    for (const a of x.fields) check(x.spec.member(a), "field", a);
    for (const m of x.methods) {
      check(x.spec.member(m), "method", m);
      for (const a of m.parameters) check(x.spec.param(a.name), "param", a);
    }
    for (const a of x.args) check(x.spec.param(a.name), "param", a);
  };
})();
