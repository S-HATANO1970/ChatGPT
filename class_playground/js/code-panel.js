CP.panel = (() => {
  const $ = (id) => document.getElementById(id);
  const language = $("language"),
    selector = $("targetClass"),
    pre = $("generated"),
    board = $("board");
  const help = {
    python:
      "_ は保護を示す慣習、__ は名前マングリングです。厳密なアクセス制御ではありません。インターフェースは ABC として表現します。",
    php: "型付きプロパティを使います。array の要素型は PHPDoc に記載します。readonly は再代入を制限します。",
    java: "参照型は null を受け取れます。final は再代入を制限します。既定引数は全引数を明示する形にします。",
  };
  let files = [],
    selected = "",
    timer;
  function linkDiagram() {
    for (const node of board.querySelectorAll("g.node[id]")) {
      const name = node.id.match(/^classId-(\w+)-\d+$/)?.[1];
      const file = files.find((f) => f.name === name);
      if (file) node.dataset.classId = file.id;
    }
    highlight();
  }
  try {
    const v = localStorage.getItem("class-playground.language");
    if (Object.hasOwn(help, v)) language.value = v;
  } catch {}
  function highlight() {
    for (const card of board.querySelectorAll("[data-class-id]"))
      card.classList.toggle(
        "chosen",
        !$("codePanel").hidden && card.dataset.classId === selected,
      );
  }
  const keywords = CP.code.words(
    "class public private protected extends implements interface abstract static readonly final void return raise throw new import from if def self super parent pass function require_once None True False true false null int float double str string bool boolean object list set dict array",
  );
  function paint(text) {
    const fragment = document.createDocumentFragment();
    const tokens =
      /\/\*[\s\S]*?\*\/|#[^\n]*|\/\/[^\n]*|"""(?:\\[\s\S]|(?!""")[^\\])*"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[\w]+|\$?\b\w+\b/g;
    let start = 0;
    for (const m of text.matchAll(tokens)) {
      const t = m[0];
      const color = /^(\/|#|""")/.test(t)
        ? "comment"
        : /^["']/.test(t)
          ? "string"
          : keywords.has(t)
            ? "keyword"
            : /^[A-Z@0-9]/.test(t)
              ? "type"
              : text[m.index + t.length] === "("
                ? "call"
                : "";
      if (!color) continue;
      fragment.append(text.slice(start, m.index));
      const node = document.createElement("span");
      node.className = color;
      node.textContent = t;
      fragment.append(node);
      start = m.index + t.length;
    }
    fragment.append(text.slice(start));
    pre.replaceChildren(fragment);
  }
  function notify(s) {
    clearTimeout(timer);
    $("codeStatus").textContent = s;
    timer = setTimeout(() => ($("codeStatus").textContent = ""), 2400);
  }
  function current() {
    return files.find((f) => f.id === selected);
  }
  function show(reset = false) {
    const f = current(),
      bad = files.filter((f) => f.errors.length);
    selector.value = selected;
    selector.disabled = !f;
    $("filename").textContent = f?.filename || "クラス未選択";
    $("saveClass").disabled = $("copyClass").disabled = !f || !!f.errors.length;
    $("copyProject").disabled = !f || !!bad.length;
    $("helpText").textContent =
      help[language.value] +
      " 全クラスのコピーはファイル別の Markdown 形式です。";
    $("diagnostics").replaceChildren();
    function message(s, warning = false) {
      const line = document.createElement("div");
      line.textContent = s;
      line.className = warning ? "warn" : "issue";
      $("diagnostics").append(line);
    }
    if (f) {
      for (const error of f.errors) message(f.name + "：" + error);
      for (const info of f.warnings) message(info, true);
      if (bad.length)
        message(
          "一括コピー不可 • 生成エラー：" +
            bad.map((x) => x.name).join("、") +
            "（クラス選択で詳細を確認）",
        );
    }
    paint(
      f ? f.code : "左の図にクラスを追加すると、ここにコードが表示されます。",
    );
    if (reset) {
      pre.scrollTop = 0;
      pre.scrollLeft = 0;
    }
    highlight();
  }
  let model;
  function update(p) {
    model = p;
    files = CP.code.build(p, language.value);
    const keep = current();
    selector.replaceChildren(
      ...files.map(
        (f) => new Option(f.name + (f.errors.length ? " ⚠" : ""), f.id),
      ),
    );
    selected = keep?.id || files[0]?.id || "";
    show(!keep);
  }
  language.onchange = () => {
    try {
      localStorage.setItem("class-playground.language", language.value);
    } catch {
      notify("選択言語を保存できません");
    }
    update(model);
    pre.scrollTop = 0;
    pre.scrollLeft = 0;
  };
  selector.onchange = () => {
    selected = selector.value;
    show(true);
  };
  board.addEventListener(
    "pointerdown",
    (e) => {
      const id = e.target.closest("[data-class-id]")?.dataset.classId;
      if (id && id !== selected) {
        selected = id;
        show(true);
      }
    },
    true,
  );
  $("codeHelp").onclick = () => {
    $("helpText").hidden = !$("helpText").hidden;
    $("codeHelp").setAttribute("aria-expanded", String(!$("helpText").hidden));
  };
  $("saveClass").onclick = () => CP.exports.save(current());
  for (const id of ["copyClass", "copyProject"])
    $(id).onclick = async () => {
      try {
        const all = id === "copyProject";
        await CP.exports.copy(
          all ? CP.exports.markdown(files, language.value) : current().code,
        );
        notify(all ? "全クラスを Markdown でコピーしました" : "コピーしました");
      } catch (e) {
        notify(e.message);
      }
    };
  return {
    update,
    highlight,
    linkDiagram,
    results: () => files,
    language: () => language.options[language.selectedIndex].text,
  };
})();
