(() => {
  const { words, identifiers } = CP.code;
  const reserved = words(
    "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null _",
  );
  const names = words(
    "var yield record sealed permits String Object Integer Double Boolean List Set Map ArrayList HashSet HashMap UnsupportedOperationException",
  );
  CP.code.rules.java = (x) => {
    if (x.methods.some((m) => m.returnType.name === "Never"))
      x.warn(
        "Java では Never を void で表現します。正常に戻らないことは型で保証されません。",
      );
    if (x.parents.length > 1) x.error("Java はクラスの多重継承に対応しません");
    for (const m of x.methods)
      if (m.static && m.abstract)
        x.error(m.name + " は Java で static と abstract を併用できません");
    identifiers(x, (s, kind, obj) => {
      if (reserved.has(s) || (kind === "class" && names.has(s)))
        x.error(s + " は Java の予約語または生成に使う型名です");
      if (
        kind === "method" &&
        ["getClass", "notify", "notifyAll", "wait"].includes(s)
      )
        x.error(s + " は Object の final メソッドと衝突する可能性があります");
      if (
        kind === "method" &&
        obj.parameters.length === 0 &&
        ["toString", "hashCode", "clone", "finalize"].includes(s)
      ) {
        const expected = {
          toString: "String",
          hashCode: "Integer",
          clone: "Object",
          finalize: "Void",
        }[s];
        if (
          obj.returnType.name !== expected ||
          obj.static ||
          obj.visibility !== "public"
        )
          x.error(s + " は Object の宣言と互換性がありません");
      }
      const v = obj.initialValue?.value;
      if (
        obj.type?.name === "Integer" &&
        typeof v === "number" &&
        (v > 2147483647 || v < -2147483648)
      )
        x.error(s + " が Java int の範囲外です");
    });
    for (const a of x.fields) {
      if (a.readOnly && !a.constructorParam && !a.initialValue.specified)
        x.error(a.name + " は final の初期化が必要です");
    }
    if (
      [...x.fields, ...x.methods.flatMap((m) => m.parameters)].some(
        (a) =>
          a.nullable || !["Integer", "Float", "Boolean"].includes(a.type.name),
      )
    )
      x.warn("Java の参照型は型だけで Null 非許容を保証できません");
  };
})();
