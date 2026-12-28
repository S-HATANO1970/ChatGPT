(() => {
  let serial = 0;
  CP.stopRender = () => ++serial;
  CP.renderMermaid = async (box, source) => {
    const n = ++serial;
    box.textContent = "描画中…";
    try {
      if (
        !/^\s*(?:%%[^\n]*\n\s*)*classDiagram\b/.test(source) ||
        /%%\s*\{|^\s*(?:click|link|callback|style|classDef|cssClass)\s|<\/?[a-z!]/im.test(
          source.replace(/<<[A-Za-z_]+>>/g, ""),
        )
      )
        throw Error(
          "安全のため classDiagram のみ描画します。設定・リンク・スタイル・HTML は利用できません。",
        );
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: "base",
        themeVariables: {
          primaryColor: "#eef5ff",
          primaryBorderColor: "#526a92",
          primaryTextColor: "#192c48",
          fontFamily: "Segoe UI, sans-serif",
        },
      });
      const { svg } = await mermaid.render("uml" + n, source);
      if (serial !== n) return;
      box.innerHTML = svg;
      const el = box.querySelector("svg");
      el.style.maxWidth = "none";
      el.setAttribute("width", el.viewBox.baseVal.width);
      return true;
    } catch (e) {
      if (serial === n)
        box.textContent =
          "描画エラー。編集モードで確認してください。\n" + e.message;
      return false;
    }
  };
})();
