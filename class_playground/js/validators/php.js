(() => {
  const { words, identifiers, collection } = CP.code;
  const reserved = words(
    "abstract and array as break callable case catch class clone const continue declare default die do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield self parent true false null void int float string bool object mixed never iterable resource numeric logicexception exception throwable stdclass error closure generator traversable iterator countable stringable serializable datetime enum",
  );
  CP.code.rules.php = (x) => {
    if (x.parents.length > 1) x.error("PHP はクラスの多重継承に対応しません");
    identifiers(x, (name, kind, obj) => {
      const s = name.toLowerCase();
      if (
        (kind === "class" && reserved.has(s)) ||
        (kind === "method" && s.startsWith("__")) ||
        (["field", "param"].includes(kind) &&
          [
            "this",
            "GLOBALS",
            "_SERVER",
            "_GET",
            "_POST",
            "_FILES",
            "_COOKIE",
            "_SESSION",
            "_REQUEST",
            "_ENV",
          ].includes(name))
      )
        x.error(name + " は PHP の予約語・特殊な名前です");
    });
    for (const a of x.fields) {
      if (
        a.readOnly &&
        (a.static || (!a.constructorParam && !a.initialValue.specified))
      )
        x.error(
          a.name +
            " は readonly の初期化条件を満たしません（static 不可・初期化必須）",
        );
    }
    const check = (t) => {
      if (collection(t))
        x.warn("array の要素型は PHPDoc で示し、実行時には保証されません");
      if (t.kind === "set")
        x.warn("PHP の array は Set の重複排除を保証しません");
      if (t.kind === "map" && !["Integer", "String"].includes(t.keyType.name))
        x.error("PHP の Map キーは Integer または String にしてください");
      else if (t.kind === "map")
        x.warn(
          "PHP の配列キーは int / string です。数値文字列は整数に変換される場合があります",
        );
    };
    x.fields.forEach((a) => check(a.type));
    x.methods.forEach((m) => {
      check(m.returnType);
      m.parameters.forEach((a) => check(a.type));
    });
    for (const b of x.parents)
      for (const a of x.fields) {
        const parent = b.fields.find(
          (v) => v.name === a.name && v.visibility !== "private",
        );
        if (parent)
          x.error(a.name + " は親クラスの公開・保護プロパティと重複しています");
      }
  };
})();
