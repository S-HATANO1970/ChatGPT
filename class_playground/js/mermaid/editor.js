CP.setupMermaidEditor = ({ current, commit, refresh, fit }) => {
  const $ = (id) => document.getElementById(id);
  const draft = $("draft"),
    out = $("outcome"),
    changes = $("changes"),
    choices = $("choices"),
    board = $("board");
  const locks = [
    "project",
    "new",
    "load",
    "sample",
    "undo",
    "redo",
    "add",
    "access",
    "inherited",
    "checks",
    "first",
    "editor",
    "mermaid",
  ];
  let original,
    answers,
    timer,
    revision = 0,
    previewing = false;
  const dirty = () => !draft.hidden && draft.value !== original;
  function toggle(active) {
    revision++;
    clearTimeout(timer);
    for (const id of locks) $(id).disabled = active;
    for (const id of ["draft", "draftBar", "review", "draftArea"])
      $(id).hidden = !active;
    document.querySelector(".source").hidden = active;
    $("startDraft").hidden = active;
    board.inert = active;
    previewing = false;
  }
  function report(text, bad = false) {
    out.textContent = text;
    out.classList.toggle("bad", bad);
  }
  function inspect() {
    clearTimeout(timer);
    choices.replaceChildren();
    try {
      const ast = CP.parseMermaid(draft.value);
      const result = CP.reconcile(current(), ast, answers);
      const omitted = (field) => field.type === null;
      result.previewSource =
        !/^\s*classDiagram\s*;?\s*$/m.test(draft.value) ||
        /\$\w|\w\s*:\s*\??\w/.test(draft.value) ||
        ast.classes.some(
          (c) =>
            c.attributes.some(omitted) ||
            c.methods.some((m) => m.parameters.some(omitted)),
        )
          ? CP.generate(result.data)
          : CP.normalizeMermaid(draft.value);
      const { questions, warnings, risks, loss, summary } = result;
      changes.textContent = [
        summary,
        ...warnings,
        ...risks,
        loss.length ? "削除対象：" + loss.join("、") : "",
      ]
        .filter(Boolean)
        .join("\n");
      changes.classList.toggle(
        "caution",
        !!(warnings.length || risks.length || loss.length),
      );
      showChoices(questions);
      return result;
    } catch (e) {
      showChoices(e.questions || []);
      changes.textContent = e.message;
      changes.classList.add("caution");
      return null;
    }
  }
  function showChoices(questions) {
    for (const q of questions) {
      const label = document.createElement("label"),
        select = document.createElement("select");
      label.textContent = q.label;
      select.add(new Option("選択してください", ""));
      for (const [value, text] of q.options)
        select.add(new Option(text, value));
      select.value = answers[q.key] || "";
      select.onchange = () => {
        revision++;
        answers[q.key] = select.value;
        inspect();
        report("選択を差分に反映しました。設計は未確定です。");
      };
      label.append(select);
      choices.append(label);
    }
  }
  function input() {
    revision++;
    answers = {};
    clearTimeout(timer);
    $("draftNumbers").textContent = draft.value
      .split("\n")
      .map((_, i) => i + 1)
      .join("\n");
    $("draftNumbers").scrollTop = draft.scrollTop;
    choices.replaceChildren();
    changes.textContent = "";
    report(
      (previewing ? "左図は前回のプレビューです。" : "") +
        "未反映 • 反映時に書式を統一します。",
    );
    timer = setTimeout(inspect, 280);
  }
  $("startDraft").onclick = () => {
    original = CP.generate(current());
    draft.value = original;
    toggle(true);
    input();
    draft.focus();
    draft.scrollTop = 0;
  };
  draft.oninput = input;
  draft.onscroll = () => {
    $("draftNumbers").scrollTop = draft.scrollTop;
  };
  $("example").onchange = (e) => {
    const key = e.target.value;
    e.target.value = "";
    if (
      key &&
      (!dirty() || confirm("編集中の記法をサンプルに置き換えますか？"))
    ) {
      draft.value = CP.examples[key];
      input();
      draft.focus();
    }
  };
  $("discard").onclick = () => {
    if (dirty() && !confirm("未反映の記法を破棄しますか？")) return;
    toggle(false);
    draft.value = "";
    refresh(false);
  };
  $("preview").onclick = async () => {
    const rev = ++revision,
      result = inspect();
    previewing = true;
    $("empty").hidden = true;
    $("count").textContent = "プレビュー • 未反映";
    board.style.width = "";
    board.style.height = "";
    board.style.padding = "24px";
    report("プレビューを描画中…");
    const ok = await CP.renderMermaid(
      board,
      result?.previewSource ?? CP.normalizeMermaid(draft.value),
    );
    if (rev !== revision) return;
    if (!ok)
      return report(
        "描画できません。左図のエラーと記法を確認してください。",
        true,
      );
    report(
      !result
        ? "描画成功 • 設計へ反映できません"
        : result.warnings.length ||
            result.questions.length ||
            result.loss.length ||
            result.risks.length
          ? "描画成功 • 反映前に確認が必要です"
          : "描画成功 • 設計へ反映できます",
      !result,
    );
  };
  $("merge").onclick = async () => {
    const rev = ++revision,
      base = current(),
      result = inspect();
    if (!result)
      return report("反映できません。入力と選択内容を確認してください。", true);
    const { questions, data, loss, warnings, risks, summary } = result;
    const missing = choices.querySelectorAll("select");
    for (const select of missing)
      if (!select.value) {
        report("変更の扱いを選択してください。", true);
        select.focus();
        return;
      }
    try {
      report("記法を検証中…");
      const check = document.createElement("div");
      for (const source of new Set([result.previewSource, CP.generate(data)])) {
        if (source.trim() === "classDiagram") continue;
        const ok = await CP.renderMermaid(check, source);
        if (rev !== revision || base !== current()) return;
        if (!ok) return report(check.textContent, true);
      }
      if (rev !== revision || base !== current()) return;
      if (
        (loss.length || warnings.length || risks.length || questions.length) &&
        !confirm(
          "次の内容で設計に反映しますか？\n" +
            summary +
            "\n" +
            [
              ...warnings,
              ...risks,
              ...(loss.length
                ? ["削除（付加情報を含む）：" + loss.join("、")]
                : []),
            ].join("\n"),
        )
      ) {
        report("反映を保留しました。");
        return;
      }
      const first = !base.classes.length;
      CP.validate(data);
      toggle(false);
      commit(data);
      draft.value = "";
      if (first && data.settings.displayMode === "editor") fit();
    } catch (e) {
      if (draft.hidden && current() === base) {
        refresh(false);
        toggle(true);
      }
      report("反映失敗：" + e.message, true);
    }
  };
  window.addEventListener("beforeunload", (e) => {
    if (dirty()) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
};
