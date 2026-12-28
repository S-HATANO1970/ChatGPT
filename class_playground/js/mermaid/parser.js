(() => {
  const reverse = {
    "--|>": "inheritance",
    "..|>": "realization",
    "<--": "association",
    "--o": "aggregation",
    "--*": "composition",
    "<..": "dependency",
  };
  const relation =
    /^([A-Za-z_]\w*)\s*(?:"([^"]+)")?\s*(<\|--|<\|\.\.|--\|>|\.\.\|>|<-->|-->|<--|o--|--o|\*--|--\*|\.\.>|<\.\.|--)\s*(?:"([^"]+)")?\s*([A-Za-z_]\w*)(?:\s*:\s*(.+))?$/;
  const fail = (line, message) => {
    throw Error(line + "行目：" + message);
  };
  const visibility = { "+": "public", "-": "private", "#": "protected" };
  function field(s, line) {
    // PHP の変数名と「名前: 型」を共通の「型 名前」にそろえる。
    s = s
      .trim()
      .replace(/(^|\s)\$(?=[A-Za-z_])/g, "$1")
      .replace(/^([A-Za-z_]\w*)\s*:\s*(\??[A-Za-z_]\w*(?:~\w+~)?)$/, "$2 $1");
    const nullable = s.trimStart().startsWith("?");
    if (nullable) s = s.trimStart().slice(1);
    if (/^[A-Za-z_]\w*$/.test(s.trim()))
      return { type: null, name: s.trim(), nullable, line };
    const m = s
      .trim()
      .match(/^([A-Za-z_]\w*(?:~[A-Za-z_]\w*~)?)\s+([A-Za-z_]\w*)$/);
    if (!m)
      fail(
        line,
        "名前または型と名前を指定してください（例：quantity、Integer quantity）。未対応の宣言：" +
          s,
      );
    return { type: m[1], name: m[2], nullable, line };
  }
  function member(c, text, line) {
    const kind = text.match(/^<<(abstract|interface)>>$/i);
    if (kind) {
      if (c.kind) fail(line, "種類の指定が重複しています");
      c.kind = kind[1].toLowerCase();
      return;
    }
    const vis = visibility[text[0]];
    if (vis) text = text.slice(1).trim();
    const isStatic = text.endsWith("$"),
      abstract = text.endsWith("*");
    if (isStatic || abstract) text = text.slice(0, -1).trim();
    if (text.includes("(")) {
      const m = text.match(
        /^([A-Za-z_]\w*)\s*\(([^()]*)\)\s*:?\s*(\??[A-Za-z_]\w*(?:~[A-Za-z_]\w*~)?)$/,
      );
      if (!m) fail(line, "メソッドの形式または戻り値が不正です");
      const parameters = m[2].trim()
        ? m[2].split(",").map((s) => field(s, line))
        : [];
      if (new Set(parameters.map((a) => a.name)).size !== parameters.length)
        fail(line, "引数名が重複しています");
      c.methods.push({
        name: m[1],
        parameters,
        returnType: m[3].replace(/^\?/, ""),
        returnNullable: m[3].startsWith("?"),
        visibility: vis,
        static: isStatic,
        abstract,
        line,
      });
    } else {
      if (abstract) fail(line, "属性に abstract は指定できません");
      const a = field(text, line);
      if (c.attributes.some((x) => x.name === a.name))
        fail(line, "属性名が重複しています：" + a.name);
      c.attributes.push({ ...a, visibility: vis, static: isStatic });
    }
  }
  // 下書きの行番号を保ち、解析とプレビューで同じ補完を使う。
  CP.normalizeMermaid = (source) =>
    source
      .split(/\r?\n/)
      .map((raw) => {
        const line = raw.trim().replace(/;$/, "").trimEnd();
        if (/^\x60{3}(?:mermaid)?$/i.test(line)) return "";
        if (line.startsWith("%%")) return raw;
        if (relation.test(line)) return line;
        const clean = line
          .replace(/<<([^<>]+)>>/g, (tag, name) =>
            /^(abstract|interface)$/i.test(name.trim())
              ? "<<" + name.trim() + ">>"
              : " ",
          )
          .trim();
        if (clean !== line && /^(?:[A-Za-z_]\w*\s*:?)?$/.test(clean)) return "";
        return clean
          .replace(/\)\s*:\s*(?=\??[A-Za-z_])/, ") ")
          .replace(
            /^((?:[A-Za-z_]\w*\s*:\s*)?[+#-]?\s*[A-Za-z_]\w*\s*\([^()]*\))\s*:?\s*([$*]?)$/,
            "$1 Void$2",
          );
      })
      .join("\n");
  CP.parseMermaid = (source) => {
    const classes = new Map(),
      relations = [],
      warnings = [];
    let header = false,
      block = null,
      start;
    const ensure = (name, line) => {
      if (!classes.has(name))
        classes.set(name, { name, line, attributes: [], methods: [] });
      return classes.get(name);
    };
    for (const [i, raw] of CP.normalizeMermaid(source).split("\n").entries()) {
      const line = i + 1,
        s = raw.trim();
      if (!s) continue;
      if (s.startsWith("%%{"))
        fail(line, "設定ディレクティブには対応していません");
      if (s.startsWith("%%")) {
        warnings.push(line + "行目：コメントは再生成時に省略します");
        continue;
      }
      if (!header) {
        header = true;
        if (s === "classDiagram") continue;
        if (!/^class\s/.test(s) && !relation.test(s))
          fail(line, "先頭に classDiagram が必要です");
      }
      if (block) {
        if (s === "}") {
          block = null;
          continue;
        }
        if (/^class\s/.test(s))
          fail(start, "クラスブロックが閉じられていません");
        member(block, s, line);
        continue;
      }
      let m = s.match(/^class\s+([A-Za-z_]\w*)\s*(\{\s*\}|\{)?$/);
      if (m) {
        const c = ensure(m[1], line);
        if (c.declared) fail(line, "クラス宣言が重複しています：" + c.name);
        c.declared = true;
        if (m[2] === "{") {
          block = c;
          start = line;
        }
        continue;
      }
      m = s.match(/^<<(abstract|interface)>>\s+([A-Za-z_]\w*)$/i);
      if (m) {
        member(ensure(m[2], line), "<<" + m[1] + ">>", line);
        continue;
      }
      m = s.match(/^([A-Za-z_]\w*)\s*:\s*(.+)$/);
      if (m) {
        member(ensure(m[1], line), m[2], line);
        continue;
      }
      m = s.match(relation);
      if (m) {
        let [, from, left = "", op, right = "", to, label = ""] = m;
        if (!CP.multiplicity(left) || !CP.multiplicity(right))
          fail(line, "多重度の形式または範囲が不正です");
        if ([left, right, label].some((v) => /[;{}<>]|%%/.test(v)))
          fail(line, "関連のラベルまたは多重度に未対応の記号があります");
        ensure(from, line);
        ensure(to, line);
        const back = reverse[op];
        if (back) {
          [from, to] = [to, from];
          [left, right] = [right, left];
        }
        const kind =
          back ||
          (op === "--" || op === "<-->"
            ? "association"
            : Object.keys(CP.arrows).find((k) => CP.arrows[k] === op));
        relations.push({
          from,
          to,
          kind,
          sourceMultiplicity: left,
          targetMultiplicity: right,
          label,
          direction:
            op === "<-->"
              ? "both"
              : op === "--"
                ? "none"
                : ["association", "dependency"].includes(kind)
                  ? "forward"
                  : "backward",
          line,
        });
        continue;
      }
      if (/^direction\s+(LR|RL|TB|BT|TD)$/.test(s)) {
        warnings.push(line + "行目：direction は再生成時に省略します");
        continue;
      }
      fail(line, "未対応の構文または関連記法です：" + s);
    }
    if (block) fail(start, "クラスブロックが閉じられていません");
    if (!header) fail(1, "classDiagram が必要です");
    return { classes: [...classes.values()], relations, warnings };
  };
})();
