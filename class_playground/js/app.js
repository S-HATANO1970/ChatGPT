(() => {
  const $ = (id) => document.getElementById(id);
  const paths = {
    pen: "M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1z M14 6l4 4",
    new: "M14 2H5v20h14V7z M14 2v5h5 M9 14h6m-3-3v6",
    folder: "M2 18V5h7l2 3h10v3 M2 19l3-8h18l-3 8z",
    save: "M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5",
    undo: "M9 5 3 11l6 6 M4 11h10q7 0 7 8",
    redo: "M15 5l6 6-6 6 M20 11H10q-7 0-7 8",
    plus: "M4 12h16M12 4v16",
    diagram: "M8 3h8v6H8z M12 9v4M5 16v-3h14v3M2 16h6v5H2z M16 16h6v5h-6z",
    fit: "M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6",
    copy: "M9 9h12v12H9zM5 15H3V3h12v2",
    code: "m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18",
    down: "m5 9 7 7 7-7",
  };
  for (const n of document.querySelectorAll("[data-icon]"))
    n.insertAdjacentHTML(
      "afterbegin",
      '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' +
        paths[n.dataset.icon] +
        '"/></svg>',
    );
  const board = $("board"),
    view = $("viewport");
  let history,
    zoom = 1,
    origin = [0, 0];
  function status(text, fail = false) {
    $("saveState").textContent = text;
    $("saveState").classList.toggle("fail", fail);
  }
  function save() {
    try {
      CP.storage.save(history.data);
      status("✓ 自動保存済み");
    } catch {
      status("自動保存に失敗しました。JSON で保存してください", true);
    }
  }
  function commit(next) {
    history.commit(next, () => refresh());
  }
  function edit(kind, cid, id) {
    const p = history.data;
    let x = Math.round(view.scrollLeft / zoom) + 40,
      y = Math.round(view.scrollTop / zoom) + 36;
    for (const card of board.querySelectorAll(".card")) {
      if (
        x + 340 > card.offsetLeft &&
        x < card.offsetLeft + 340 &&
        y + 170 > card.offsetTop &&
        y < card.offsetTop + card.offsetHeight + 10
      )
        x = card.offsetLeft + 436;
    }
    while (
      Object.values(p.layout).some(
        (pos) => Math.abs(pos.x - x) < 330 && Math.abs(pos.y - y) < 170,
      )
    )
      x += 436;
    CP.edit(
      p,
      (next) => {
        commit(next);
        if (kind === "klass" && !id)
          board.lastElementChild.scrollIntoView({
            block: "nearest",
            inline: "nearest",
          });
      },
      kind,
      cid,
      id,
      { x, y },
    );
  }
  function scale(n) {
    zoom = Math.max(0.1, Math.min(2, n));
    board.style.zoom = zoom;
    $("scale").textContent = Math.round(zoom * 100) + "%";
  }
  function fit() {
    if (!board.children.length) return scale(1);
    scale(
      Math.min(
        1,
        view.clientWidth / board.offsetWidth,
        view.clientHeight / board.offsetHeight,
      ),
    );
    view.scrollTo(0, 0);
  }
  const dismissed = new Set();
  const dismissKey = "class-playground.dismissedWarnings";
  try {
    const saved = JSON.parse(sessionStorage.getItem(dismissKey));
    if (Array.isArray(saved)) saved.forEach((message) => dismissed.add(message));
  } catch {
    // ストレージが使えない場合も、このページ内では閉じた状態を保つ。
  }
  function showWarnings(messages) {
    const visible = messages.filter((message) => !dismissed.has(message));
    $("warning").hidden = !visible.length;
    $("warningText").textContent = !visible.length
      ? ""
      : visible.length === 1
        ? "⚠ " + visible[0]
        : "⚠ 確認事項が " + visible.length + " 件あります。「設計チェック」で一覧を確認できます。";
    $("dismissWarning").onclick = () => {
      visible.forEach((message) => dismissed.add(message));
      $("warning").hidden = true;
      try {
        sessionStorage.setItem(dismissKey, JSON.stringify([...dismissed]));
      } catch {
        // 閉じる操作は保存の成否に依存しない。
      }
    };
  }
  function refresh(persist = true) {
    const p = history.data,
      isEditor = p.settings.displayMode === "editor";
    showWarnings(CP.validate(p));
    document.querySelector("#project span").textContent = p.projectName;
    $("undo").disabled = !history.canUndo;
    $("redo").disabled = !history.canRedo;
    $("access").checked = p.settings.showAccessors;
    $("inherited").checked = !!p.settings.showInherited;
    CP.designUI.update(p, commit, edit);
    $("add").disabled = !isEditor;
    for (const mode of ["editor", "mermaid"])
      $(mode).setAttribute(
        "aria-pressed",
        String(mode === p.settings.displayMode),
      );
    $("count").textContent = p.classes.length + " クラス";
    const code = CP.generate(p);
    const strong = document.createElement("strong");
    strong.textContent = "classDiagram";
    $("source").replaceChildren(strong, code.slice(12));
    $("numbers").textContent = code
      .split("\n")
      .map((_, i) => i + 1)
      .join("\n");
    $("empty").hidden = !!p.classes.length || !isEditor;
    CP.stopRender();
    board.replaceChildren();
    board.style.width = "";
    board.style.height = "";
    board.style.padding = isEditor ? "0" : "24px";
    if (isEditor) CP.draw(board, p, edit, commit, () => zoom);
    else if (p.classes.length)
      CP.renderMermaid(board, code).then((ok) => {
        if (ok) CP.panel.linkDiagram();
      });
    else board.textContent = "編集モードでクラスを追加してください。";
    CP.panel.update(p);
    if (persist) save();
  }
  function replace(p) {
    history = CP.history(p);
    scale(1);
    origin = [0, 0];
    view.scrollTo(0, 0);
    refresh();
    if (p.settings.displayMode === "editor" && p.classes.length) fit();
  }
  function confirmChange() {
    return confirm(
      "現在の設計と履歴を置き換えます。必要な場合はキャンセルして「保存」から JSON を保存してください。続けますか？",
    );
  }
  const untouched = () =>
    !history.canUndo &&
    !history.canRedo &&
    JSON.stringify(history.data) === JSON.stringify(CP.project());
  $("new").onclick = () => {
    if (untouched() || confirmChange()) replace(CP.project());
  };
  $("save").onclick = () => CP.storage.download(history.data);
  $("load").onclick = () => $("file").click();
  $("file").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      if (!$("draft").hidden) return;
      if (/\.(mmd|mermaid)$/i.test(file.name)) {
        if (workspace.classList.contains("closed")) $("collapse").click();
        $("syntaxTab").click();
        $("startDraft").click();
        $("draft").value = text;
        $("draft").dispatchEvent(new Event("input"));
        $("preview").click();
        return;
      }
      const p = CP.storage.parse(text);
      if (untouched() || confirmChange()) replace(p);
    } catch (err) {
      alert("読込に失敗しました。" + err.message);
    }
  };
  $("sample").onchange = (e) => {
    const v = e.target.value;
    e.target.value = "";
    if (v && confirmChange()) replace(CP.designSample(v));
  };
  $("project").onclick = () => edit("project");
  $("add").onclick = $("first").onclick = () => edit("klass");
  for (const op of ["undo", "redo"])
    $(op).onclick = () => {
      history[op]();
      refresh();
    };
  for (const mode of ["editor", "mermaid"])
    $(mode).onclick = () => {
      const settings = history.data.settings;
      if (settings.displayMode === mode) return;
      if (mode === "mermaid") origin = [view.scrollLeft, view.scrollTop, zoom];
      settings.displayMode = mode;
      scale(mode === "editor" ? origin[2] || 1 : 1);
      refresh();
      if (mode === "editor") view.scrollTo(origin[0], origin[1]);
      else view.scrollTo(0, 0);
    };
  $("access").onchange = (e) => {
    history.data.settings.showAccessors = e.target.checked;
    refresh();
  };
  $("inherited").onchange = (e) => {
    history.data.settings.showInherited = e.target.checked;
    refresh();
  };
  $("minus").onclick = () => scale(zoom - 0.1);
  $("plus").onclick = () => scale(zoom + 0.1);
  $("scale").onclick = () => scale(1);
  $("fit").onclick = fit;
  const divider = $("divider"),
    workspace = $("workspace");
  function resizePane(percent) {
    const size = Math.min(60, Math.max(30, Math.round(percent)));
    workspace.style.setProperty("--pane", size + "%");
    divider.setAttribute("aria-valuenow", String(size));
  }
  divider.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
  };
  divider.onpointermove = (e) => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const rect = workspace.getBoundingClientRect();
    resizePane((100 * (rect.right - e.clientX)) / rect.width);
  };
  divider.ondblclick = () => resizePane(40);
  divider.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    resizePane(
      Number(divider.getAttribute("aria-valuenow")) +
        (e.key === "ArrowLeft" ? 2 : -2),
    );
  };
  $("collapse").onclick = (e) =>
    e.currentTarget.setAttribute(
      "aria-expanded",
      String(!workspace.classList.toggle("closed")),
    );
  const tabs = [$("syntaxTab"), $("codeTab")];
  for (const tab of tabs) {
    tab.onclick = () => {
      for (const item of tabs) {
        const active = item === tab;
        item.setAttribute("aria-selected", String(active));
        item.tabIndex = active ? 0 : -1;
        $(item.getAttribute("aria-controls")).hidden = !active;
      }
      $("copy").hidden = tab !== tabs[0];
      CP.panel.highlight();
      $("startDraft").hidden = tab !== tabs[0] || !$("draft").hidden;
    };
    tab.onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        return;
      event.preventDefault();
      const next =
        event.key === "Home"
          ? tabs[0]
          : event.key === "End"
            ? tabs[1]
            : tabs.find((item) => item !== tab);
      next.click();
      next.focus();
    };
  }
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(
        $("draft").hidden ? CP.generate(history.data) : $("draft").value,
      );
      const label = $("copy").querySelector("span");
      label.textContent = "完了";
      setTimeout(() => (label.textContent = "コピー"), 1400);
    } catch {
      if ($("draft").hidden) getSelection().selectAllChildren($("source"));
      else $("draft").select();
      alert("選択した記法を Ctrl+C でコピーしてください。");
    }
  };
  let initial;
  try {
    initial = CP.storage.load();
    status("✓ 自動保存 ON");
  } catch (e) {
    initial = CP.project();
    status("復元失敗。次の変更で上書きされます", true);
    alert("自動保存を復元できません。" + e.message);
  }
  history = CP.history(initial);
  CP.setupMermaidEditor({ current: () => history.data, commit, refresh, fit });
  refresh(false);
  if (initial.classes.length && initial.settings.displayMode === "editor")
    fit();
})();
