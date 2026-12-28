(() => {
    "use strict";

    const callCore = createCoreClient();

    function createCoreClient() {
      // Browsers restrict workers on file URLs. The same core can run locally there.
      if (!["http:", "https:"].includes(location.protocol) || typeof Worker !== "function") {
        const session = DataLabCore.createSession();
        return async (method, ...args) => session[method](...args);
      }

      const worker = new Worker("./js/analysis-worker.js?v=effects20");
      const pending = new Map();
      let nextId = 0;
      let failure;
      worker.addEventListener("message", ({ data }) => {
        const request = pending.get(data.id);
        if (!request) return;
        pending.delete(data.id);
        if ("error" in data) request.reject(new Error(data.error));
        else request.resolve(data.result);
      });
      worker.addEventListener("error", () => {
        failure = new Error("分析処理を開始できませんでした。ページを再読み込みしてください。");
        for (const { reject } of pending.values()) reject(failure);
        pending.clear();
      });
      return (method, ...args) => new Promise((resolve, reject) => {
        if (failure) {
          reject(failure);
          return;
        }
        const id = nextId++;
        worker.postMessage({ id, method, args });
        pending.set(id, { resolve, reject });
      });
    }
    const fileInput = document.getElementById("csv-file");
    const restoreCsvButton = document.getElementById("restore-csv");
    const sampleLoadButtons = [];
    const csvStatus = document.getElementById("csv-status");
    const dataset = document.getElementById("dataset");
    const statisticsResults = document.getElementById("statistics-results");
    const emptyWorkspace = document.getElementById("empty-workspace");
    const themeColor = document.querySelector('meta[name="theme-color"]');
    const pages = {
      data: ["データの観察", "サンプルや手元のCSVを読み込み、変数の型やデータの内容を確認します。"],
      statistics: ["統計分析", "読み込んだデータを集計し、分布や変数同士の関係を調べます。"],
      "machine-learning": ["教師あり学習", "読み込んだデータでモデルを学習し、テストデータで予測性能を評価します。"],
    };
    let currentMode = "data";
    let hasLoadedDataset = false;
    let loadingDataset = false;
    let importedFilename = "";
    const previewPageSize = 12;
    const byId = id => document.getElementById(id);
    for (const [task,id,initial] of [["regression","ml-model","linear"],["classifier","classifier-model","logistic"]]) {
      const select = byId(id);
      for (const [key,name] of Object.entries(DataLabCore.comparisonModels(task,true))) {
        const label = key === "quadratic" ? name+"（量的変数1つ）" : name;
        select.add(new Option(label,key,key===initial,key===initial));
      }
    }
    const previewModes = ["raw", "stats", "hist", "check"];
    let dataSummary, previewMode = "raw", previewPage = 0, previewRequest = 0;

    function setMode(mode) {
      currentMode = mode;
      const root = document.documentElement;
      root.dataset.mode = mode;
      for (const page of Object.keys(pages)) {
        document.getElementById(`${page}-mode-button`).setAttribute("aria-pressed", String(mode === page));
      }
      themeColor.content = getComputedStyle(root).getPropertyValue("--bg").trim();
      const [title, description] = pages[mode];
      document.getElementById("page-title").textContent = title;
      document.getElementById("page-description").textContent = description;
      document.getElementById("data-view").hidden = mode !== "data";
      document.getElementById("analysis-view").hidden = mode === "data";
      document.getElementById("statistics-controls").hidden = mode !== "statistics";
      document.getElementById("machine-learning-menu").hidden = mode !== "machine-learning";
      document.getElementById("machine-learning-workspace").hidden = mode !== "machine-learning";
      dataset.hidden = !hasLoadedDataset;
      statisticsResults.hidden = mode !== "statistics" || !hasLoadedDataset;
      emptyWorkspace.hidden = mode !== "statistics" || hasLoadedDataset;
    }

    for (const page of Object.keys(pages)) {
      document.getElementById(`${page}-mode-button`).addEventListener("click", () => setMode(page));
    }
    document.getElementById("return-to-data").addEventListener("click", () => {
      setMode("data");
      document.getElementById("data-mode-button").focus();
    });
    document.getElementById("complete-variable-settings").addEventListener("click", () => setVariableListCollapsed(true));
    document.getElementById("reopen-variable-list").addEventListener("click", () => setVariableListCollapsed(false));
    let mlRunRequest = 0;
    let overfitRunRequest = 0;
    let overfitHasRun = false;
    let overfitRunTimer = null;
    let classifierRunRequest = 0;
    let classifierHasRun = false;
    let classifierRunTimer = null;
    let lastClassifierResult = null;
    let activeMlView = "regression";

    function displayData(data) {
      invalidatePendingStatistics();
      dataSummary = data;
      document.getElementById("row-count").textContent = `${data.row_count.toLocaleString("ja-JP")} 件`;
      document.getElementById("column-count").textContent = `${data.column_count} 変数`;

      const variables = document.getElementById("variable-rows");
      variables.replaceChildren();
      for (const [index, variable] of data.variables.entries()) {
        const row = document.createElement("li");
        const label = document.createElement("label");
        label.textContent = variable.name;
        const detail = document.createElement("small");
        detail.textContent = `欠損 ${variable.missing_count} 件 · 例 ${variable.preview.join("、") || "—"}`;
        label.append(detail);
        const select = document.createElement("select");
        select.id = `data-type-${index}`;
        label.htmlFor = select.id;
        select.setAttribute("aria-label", `${variable.name}の型`);
        for (const [value, text] of [["numeric", "量的変数"], ["category", "質的変数"]]) {
          const option = document.createElement("option"); option.value = value; option.textContent = text; option.selected = variable.type === value; select.append(option);
        }
        select.addEventListener("change", () => changeColumnType(variable.name, select));
        row.append(label, select);
        variables.append(row);
      }

      const head = document.getElementById("preview-head");
      head.replaceChildren();
      const headRow = document.createElement("tr");
      for (const name of ["ID", ...data.column_names]) { const th = document.createElement("th"); th.textContent = name; headRow.append(th); }
      head.append(headRow);
      const histogramSelect = document.getElementById("preview-hist-var");
      const previous = histogramSelect.value;
      histogramSelect.replaceChildren();
      for (const name of data.column_names) {
        const option = document.createElement("option");
        option.value = option.textContent = name;
        histogramSelect.append(option);
      }
      histogramSelect.value = data.column_names.includes(previous) ? previous : (data.numeric_columns[0] ?? data.column_names[0] ?? "");
      hasLoadedDataset = true;
      setMode(currentMode);
      refreshAnalysisVariables(data);
      renderDataPreview();
    }

    function renderPreviewRows(id, rows) {
      const body = document.getElementById(id);
      body.replaceChildren();
      for (const values of rows) {
        const row = document.createElement("tr");
        for (const [index, value] of values.entries()) {
          const cell = document.createElement(index === 0 ? "th" : "td");
          if (index === 0) cell.scope = "row";
          cell.textContent = value ?? "—";
          row.append(cell);
        }
        body.append(row);
      }
    }

    function drawObservationBox({ stats, low, high, issues }) {
      const svg = byId("observe-box");
      svg.replaceChildren();
      svg.toggleAttribute("hidden", !stats.n);
      byId("observe-quartiles").textContent = stats.n
        ? "第1四分位数 " + formatNumber(stats.q1) + "　中央値 " + formatNumber(stats.median) +
          "　第3四分位数 " + formatNumber(stats.q3) + "　四分位範囲 " + formatNumber(stats.iqr)
        : "有効な数値がないため箱ひげ図を表示できません。";
      if (!stats.n) return;
      const span = stats.maximum - stats.minimum;
      const x = v => span ? 62 + 536 * ((v - stats.minimum) / span) : 330;
      const line = (a, b, y, z) => svg.append(svgElement("line", {
        x1: x(a), x2: x(b), y1: y, y2: z, stroke: "#1e40af", "stroke-width": 2
      }));
      line(low, high, 43, 43);
      for (const v of [low, high]) line(v, v, 29, 57);
      svg.append(svgElement("rect", { x: x(stats.q1), y: 19, width: x(stats.q3) - x(stats.q1),
        height: 48, fill: "#dbeafe", stroke: "#2563eb", "stroke-width": 2 }));
      line(stats.median, stats.median, 17, 69);
      for (const [id, kind, value] of issues) {
        if (kind !== "外れ値候補") continue;
        const dot = svgElement("circle", { cx: x(value), cy: 43, r: 5, fill: "#c75109" });
        dot.append(svgElement("title", {}, "ID " + id + "　" + value));
        svg.append(dot);
      }
      for (const i of span ? [0, 1, 2, 3, 4] : [0]) {
        const v = stats.minimum + span * (i / 4);
        svg.append(svgElement("text", { x: x(v), y: 98, "text-anchor": "middle", fill: "#475569", "font-size": 14 }, formatNumber(v)));
      }
    }

    function renderObservation(result, mode) {
      const { stats, frequencies, issues, lower, upper, outliers } = result;
      const total = dataSummary.row_count;
      const missing = stats ? stats.missing_count : issues.length;
      const n = stats ? stats.n : total - missing;
      byId("observe-counts").textContent = (stats ? "量的変数" : "質的変数") +
        "　有効 " + n + " 件　欠損 " + missing + " 件（" + (100 * missing / (total || 1)).toFixed(1) + "%）" +
        (stats ? "　外れ値候補 " + outliers + " 件" : "　" + frequencies.length + " カテゴリー") +
        (stats?.non_finite_count ? "　非有限値 " + stats.non_finite_count + " 件" : "");
      if (mode === "check") {
        byId("observe-rule").textContent = !stats ? "質的変数では欠損のみを確認します。" : !n ?
          "有効な数値がないため外れ値を判定できません。" :
          "第1四分位数から四分位範囲の1.5倍を引いた値（" + formatNumber(lower) +
          "）未満、または第3四分位数に同じ幅を足した値（" + formatNumber(upper) +
          "）を超える値を候補とします。入力ミスとは限らないため、自動で除外しません。";
        byId("observe-status").textContent = issues.length ? "IDを選ぶと元データの該当行に移動します。" : "該当するデータはありません。";
        byId("observe-issues").closest(".table-wrap").hidden = !issues.length;
        renderPreviewRows("observe-issues", issues);
        for (const row of byId("observe-issues").rows) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = row.cells[0].textContent;
          row.cells[0].replaceChildren(button);
        }
        return;
      }
      byId("observe-numeric").hidden = !stats;
      byId("observe-category").hidden = !!stats;
      if (stats) {
        drawHistogram(stats, byId("observe-relative").checked, byId("preview-histogram"));
        drawObservationBox(result);
      } else {
        renderPreviewRows("observe-frequency", frequencies.map(([name, count]) =>
          [name, count, (100 * count / n).toFixed(1) + "%"]));
        for (const row of byId("observe-frequency").rows) {
          row.cells[2].style.setProperty("--share", 100 * frequencies[row.sectionRowIndex][1] / n + "%");
        }
      }
    }

    document.getElementById("observe-issues").addEventListener("click", async event => {
      const button = event.target.closest("button");
      if (!button) return;
      const index = Number(button.textContent) - 1;
      previewPage = Math.floor(index / previewPageSize);
      previewMode = "raw";
      const request = previewRequest + 1;
      await renderDataPreview();
      if (request !== previewRequest) return;
      const row = byId("preview-body").rows[index % previewPageSize];
      if (!row) return;
      const cell = row.cells[1 + dataSummary.column_names.indexOf(byId("preview-hist-var").value)];
      row.classList.add("observed-row");
      cell.tabIndex = -1;
      cell.focus();
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    document.getElementById("observe-bins").addEventListener("input", renderDataPreview);
    document.getElementById("observe-relative").addEventListener("change", renderDataPreview);

    async function renderDataPreview() {
      const request = ++previewRequest;
      const status = document.getElementById("data-preview-status");
      for (const mode of previewModes) {
        document.getElementById(`data-${mode}-button`).setAttribute("aria-pressed", String(mode === previewMode));
        if (mode !== previewMode) document.getElementById(`data-${mode}`).hidden = true;
      }
      status.textContent = "";
      byId("observe-controls").hidden = !["hist", "check"].includes(previewMode);
      if (previewMode === "stats" && !dataSummary.numeric_columns.length) {
        document.getElementById(`data-${previewMode}`).hidden = true;
        status.textContent = "基本統計量や分布を表示できる量的変数がありません。";
        return;
      }
      const mode = previewMode;
      try {
        if (mode === "raw") {
          const offset = previewPage * previewPageSize;
          const rows = await callCore("getPreviewRows", offset, previewPageSize);
          if (request !== previewRequest) return;
          const total = dataSummary.row_count;
          renderPreviewRows("preview-body", rows.map((row, i) => [offset + i + 1, ...row.map(value => value === "" ? null : value)]));
          document.getElementById("preview-caption").textContent = `${rows.length ? offset + 1 : 0}–${offset + rows.length} / ${total} 件`;
          document.getElementById("preview-prev").disabled = previewPage === 0;
          document.getElementById("preview-next").disabled = offset + rows.length >= total;
        } else if (mode === "stats") {
          const rows = await callCore("getDataStatistics");
          if (request !== previewRequest) return;
          renderPreviewRows("data-stats-rows", rows.map(([name, ...values]) => [name, ...values.map(formatNumber)]));
        } else {
          const name = byId("preview-hist-var").value;
          const bins = Number(byId("observe-bins").value);
          byId("observe-bin-label").textContent = bins;
          const result = await callCore("observeColumn", name, bins);
          if (request !== previewRequest) return;
          renderObservation(result, mode);
        }
        document.getElementById(`data-${mode}`).hidden = false;
      } catch (error) {
        if (request === previewRequest) status.textContent = error.message || "データを表示できませんでした。";
      }
    }

    for (const mode of previewModes) {
      document.getElementById(`data-${mode}-button`).addEventListener("click", () => {
        previewMode = mode;
        renderDataPreview();
      });
    }
    for (const [direction, offset] of [["prev", -1], ["next", 1]]) {
      document.getElementById(`preview-${direction}`).addEventListener("click", () => {
        const next = previewPage + offset;
        if (next < 0 || next * previewPageSize >= dataSummary.row_count) return;
        previewPage = next;
        renderDataPreview();
      });
    }
    document.getElementById("preview-hist-var").addEventListener("change", renderDataPreview);

    function setVariableListCollapsed(collapsed) {
      document.getElementById("variable-list-content").hidden = collapsed;
      document.getElementById("reopen-variable-list").hidden = !collapsed;
    }

    async function changeColumnType(name, select) {
      const hadFocus = document.activeElement === select;
      select.disabled = true;
      try {
        const data = await callCore("setColumnType", name, select.value);
        const restoreFocus = hadFocus && (document.activeElement === select || document.activeElement === document.body);
        displayData(data);
        if (practice) byId("practice-message").textContent = "";
        if (restoreFocus) document.getElementById(select.id).focus({ preventScroll: true });
        csvStatus.className = "small ok";
        csvStatus.textContent = `「${name}」の型を変更しました。`;
      } catch (error) {
        csvStatus.textContent = error.message || "型を変更できませんでした。";
        csvStatus.className = "small ng";
        select.value = select.value === "numeric" ? "category" : "numeric";
      } finally {
        select.disabled = false;
      }
    }

    function mlSettings() {
      return [
        Number(document.getElementById("ml-test-fraction").value) / 100,
        Number(document.getElementById("ml-random-seed").value)
      ];
    }

    function formatNumber(value) {
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
      return Number(value).toLocaleString("ja-JP", { maximumSignificantDigits: 6 });
    }

    let numericVariableNames = [];
    let variableMetadata = [];
    let statMethod = "summary";
    const methodGuides = {
      summary: "量的変数を1つ選び、分布と基本統計量を確認します。",
      ttest: "独立した2群の母平均が等しいかをWelchの両側t検定で調べます。同じ人の前後比較には使えません。",
      anova: "独立した全群の平均をWelchの一元配置分散分析で比較します。3群以上ではGames–Howell法で各ペアも調べます。",
      correlation: "量的変数を2つ以上選んで相関行列を作ります。色と数値で関連を比べ、散布図で確かめましょう。",
      cross: "異なる質的変数を2つ選び、クロス集計を実行してください。",
      logistic: "2値の目的変数を選び、注目する結果のオッズが説明変数とどう関連するか調べます。有効な全行を使い、最尤法で推定します。",
      linear: "説明変数を1つ以上選び、目的変数との関係を回帰式で表します。"
    };

    function resetMethodResults() {
      invalidatePendingStatistics();
      byId("method-guide").hidden = false;
      byId("method-guide").textContent = methodGuides[statMethod];
      byId("analysis-title").closest("section").hidden = statMethod !== "summary";
      byId("analysis-results").hidden = true;
      for (const id of ["relationship-panel", "logistic-panel", "categorical-analysis-panel", "cross-tab-panel", "correlation-panel"]) {
        byId(id).hidden = true;
      }
      lastCategoricalResult = lastCrossTabResult = null;
    }

    for (const button of document.querySelectorAll(".method-menu button")) {
      button.addEventListener("click", () => {
        if (button.getAttribute("aria-pressed") === "true") return;
        for (const item of button.parentElement.children) {
          item.setAttribute("aria-pressed", String(item === button));
        }
        const method = button.dataset.method;
        if (button.closest("#machine-learning-menu")) {
          activateMlView(method);
          return;
        }
        statMethod = method;
        const cross = method === "cross";
        byId("statistics-run-button").closest("section").hidden = cross;
        byId("cross-run-button").closest("section").hidden = !cross;
        if (cross) activateCrossTabResults();
        else activatePairAnalysisResults();
        resetMethodResults();
        byId("method-title").textContent = button.lastChild.textContent;
        byId("target-variable").closest(".variable-control").hidden = method === "correlation" || method === "logistic";
        byId("logistic-controls").hidden = method !== "logistic";
        byId("correlation-controls").hidden = method !== "correlation";
        const label = method === "linear" ? "目的変数" : "集計対象";
        document.querySelector('label[for="target-variable"]').textContent = label;
        byId("target-variable").setAttribute("aria-label", label);
        byId("predictor-controls").hidden = cross || method === "summary";
        document.querySelector("#predictor-controls .control-label").textContent =
          isGroupMethod() ? "グループ分け" : method === "correlation" ? "比較する変数（2つ以上）" : "説明変数（複数選択）";
        if (method === "logistic") setupLogisticTarget();
        else renderPredictorCheckboxes(byId("target-variable").value);
        updatePredictorHint();
        updateCrossRunState();
      });
    }

    let activeResultArea = "pair";
    function activatePairAnalysisResults() {
      activeResultArea = "pair";
      document.getElementById("pair-analysis-results").style.display = "contents";
      document.getElementById("cross-tab-panel").hidden = true;
    }
    function activateCrossTabResults() {
      activeResultArea = "cross";
      document.getElementById("pair-analysis-results").style.display = "none";
      document.getElementById("cross-tab-panel").hidden = false;
    }

    function getSelectedPredictorNames() {
      return Array.from(document.querySelectorAll("#predictor-controls input:checked"), input => input.value);
    }

    function isGroupMethod() {
      return statMethod === "anova" || statMethod === "ttest";
    }

    let pairRequest = 0;
    const firstGroup = byId("first-group");
    const secondGroup = byId("second-group");

    async function refreshPairChoices(target) {
      const request = ++pairRequest;
      const predictor = getSelectedPredictorNames()[0];
      const enabled = statMethod === "ttest" && target && predictor;
      byId("pair-controls").hidden = !enabled;
      const previous = [firstGroup.value, secondGroup.value];
      firstGroup.replaceChildren();
      secondGroup.replaceChildren();
      if (!enabled) return;
      const help = byId("pair-help");
      help.textContent = "グループを確認しています…";
      try {
        const groups = await callCore("comparisonGroups", target, predictor);
        if (request !== pairRequest) return;
        for (const select of [firstGroup, secondGroup]) {
          for (const { category, n } of groups) select.add(new Option(category + "（" + n + "件）", category));
        }
        if (groups.some(g => g.category === previous[0])) firstGroup.value = previous[0];
        secondGroup.value = groups.find(g => g.category === previous[1] && g.category !== firstGroup.value)?.category
          ?? groups.find(g => g.category !== firstGroup.value)?.category ?? "";
        help.textContent = groups.length < 2 ? "比較には異なる2群が必要です。" :
          groups.length > 2 ? "事前に選んだ2群だけを比較します。全ペアを調べる場合は「一元配置分散分析・多重比較」を使います。" :
          "各群の有効件数を括弧内に表示しています。";
      } catch (error) {
        if (request === pairRequest) help.textContent = error.message;
      }
      updateStatisticsRunState();
    }

    for (const select of [firstGroup, secondGroup]) {
      select.addEventListener("change", () => {
        const other = select === firstGroup ? secondGroup : firstGroup;
        if (select.value === other.value) other.selectedIndex = select.selectedIndex === 0 ? 1 : 0;
        resetMethodResults();
        updateStatisticsRunState();
      });
    }

    function setupLogisticTarget() {
      const target = byId("logistic-target");
      const options = variableMetadata.filter(v => v.binary_levels?.length === 2);
      target.replaceChildren(...options.map(v => new Option(v.name, v.name)));
      target.disabled = !options.length;
      setupEvent();
    }

    function setupEvent() {
      const target = byId("logistic-target").value;
      const levels = variableMetadata.find(v => v.name === target)?.binary_levels ?? [];
      const event = byId("logistic-event");
      event.replaceChildren(...levels.map(v => new Option(v, v)));
      event.disabled = !levels.length;
      if (levels.length) event.value = levels.find(v => ["1", "合格", "あり"].includes(v)) ?? levels[1];
      renderPredictorCheckboxes(target, numericVariableNames.filter(name => name !== target).slice(0, 1));
      updateEventLabel();
    }

    function updateEventLabel() {
      const select = byId("logistic-event");
      const reference = [...select.options].find(o => !o.selected);
      byId("logistic-reference").textContent = reference ? "比較の基準（0）は「" + reference.value + "」です。" : "";
    }

    byId("logistic-target").addEventListener("change", () => {
      setupEvent();
      updatePredictorHint();
      resetMethodResults();
    });
    byId("logistic-event").addEventListener("change", () => {
      updateEventLabel();
      resetMethodResults();
    });

    function updatePredictorHint() {
      const targetName = document.getElementById("target-variable").value;
      refreshPairChoices(targetName);
      if (statMethod === "logistic") {
        const available = !!byId("logistic-target").value;
        byId("predictor-controls").hidden = !available;
        byId("analysis-empty").hidden = available && getSelectedPredictorNames().length > 0;
        byId("analysis-empty").textContent = available ? "説明変数を1つ以上選んでください。" : "2値の目的変数が必要です。「学習時間と試験の合否」で試せます。";
        updateStatisticsRunState();
        return;
      }
      const message = byId("analysis-empty");
      if (statMethod === "correlation") {
        message.hidden = getSelectedPredictorNames().length >= 2;
        message.textContent = numericVariableNames.length < 2 ? "量的変数が2つ以上必要です。「勉強時間とテスト得点」で試せます。" : "変数を2つ以上選んでください。";
        updateStatisticsRunState();
        return;
      }
      message.hidden = !!targetName && (statMethod === "summary" || getSelectedPredictorNames().length > 0);
      message.textContent = !targetName ? "データの観察で量的変数を含むデータを選んでください。"
        : isGroupMethod() ? "グループ分けには質的変数が必要です。例：肥料別の作物の成長"
        : "説明変数を1つ以上選んでください。";
      updateStatisticsRunState();
    }

    function updateStatisticsRunState() {
      const target = byId(statMethod === "logistic" ? "logistic-target" : "target-variable").value;
      document.getElementById("statistics-run-button").disabled = loadingDataset || !hasLoadedDataset || !target ||
        (statMethod === "correlation" && getSelectedPredictorNames().length < 2) ||
        (statMethod === "ttest" && (!firstGroup.value || !secondGroup.value || firstGroup.value === secondGroup.value)) ||
        (statMethod !== "summary" && !getSelectedPredictorNames().length);
    }

    function updateCrossRunState() {
      const row = document.getElementById("cross-row-variable").value;
      const column = document.getElementById("cross-column-variable").value;
      document.getElementById("cross-run-button").disabled = loadingDataset || !hasLoadedDataset || !row || !column || row === column;
    }

    let correlationRequest = 0;
    function invalidatePendingStatistics() {
      correlationRequest++;
      byId("correlation-panel").removeAttribute("aria-busy");
      analysisRequest++;
      relationshipRequest++;
      categoricalRequest++;
      crossTabRequest++;
    }

    function renderPredictorCheckboxes(targetName, preferredNames = null) {
      const single = isGroupMethod();
      const correlation = statMethod === "correlation";
      const choices = variableMetadata.filter(variable => correlation ? variable.type === "numeric" :
        variable.name !== targetName && (statMethod === "linear" || statMethod === "logistic" || (single && variable.type === "category")));
      if (correlation) preferredNames = numericVariableNames;
      if (single) preferredNames = [choices.find(v => preferredNames?.includes(v.name))?.name ?? choices[0]?.name];
      let selectedNames = new Set(preferredNames || []);
      const groups = [
        ["numeric-predictor-options", choices.filter(variable => variable.type === "numeric"), "numeric"],
        ["category-predictor-options", choices.filter(variable => variable.type === "category"), "category"],
      ];
      for (const [containerId, variables, kind] of groups) {
        const container = document.getElementById(containerId);
        container.replaceChildren();
        for (const [index, variable] of variables.entries()) {
          const label = document.createElement("label");
          label.className = "predictor-option";
          const checkbox = document.createElement("input");
          checkbox.type = single ? "radio" : "checkbox";
          if (single) checkbox.name = "stat-predictor";
          checkbox.value = variable.name;
          checkbox.checked = selectedNames.has(variable.name);
          checkbox.setAttribute("aria-label", correlation ? variable.name + "を相関分析に含める" : `${variable.name}を説明変数にする`);
          const name = document.createElement("span");
          name.textContent = variable.name;
          label.append(checkbox, name);
          container.append(label);
        }
        container.closest("fieldset").hidden = variables.length === 0;
      }
      document.getElementById("predictor-controls").dataset.selectionMode = single ? "single" : "multiple";
    }

    function getSelectedMlPredictorNames() {
      return Array.from(document.querySelectorAll("#ml-predictor-controls input[type=checkbox]:checked"), input => input.value);
    }

    function renderMlPredictorCheckboxes(targetName, preferredNames = []) {
      const choices = variableMetadata.filter(variable => variable.name !== targetName);
      const selectedNames = new Set(preferredNames);
      for (const [containerId, variables] of [
        ["ml-numeric-predictor-options", choices.filter(variable => variable.type === "numeric")],
        ["ml-category-predictor-options", choices.filter(variable => variable.type === "category")],
      ]) {
        const container = document.getElementById(containerId);
        container.replaceChildren();
        for (const variable of variables) {
          const label = document.createElement("label");
          label.className = "predictor-option";
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = variable.name;
          checkbox.checked = selectedNames.has(variable.name);
          checkbox.setAttribute("aria-label", `${variable.name}を教師あり学習の説明変数にする`);
          const name = document.createElement("span");
          name.textContent = variable.name;
          label.append(checkbox, name);
          container.append(label);
        }
        container.closest("fieldset").hidden = variables.length === 0;
      }
      updateMlSelectionState();
    }

    function refreshMachineLearningVariables() {
      degreeHistory.clear();
      byId("ml-status").textContent = "";
      byId("classifier-status").textContent = "";
      mlRunRequest++;
      document.getElementById("ml-results").hidden = true;
      const select = document.getElementById("ml-target-variable");
      const oldTarget = select.value;
      const oldPredictors = getSelectedMlPredictorNames();
      refreshOverfitVariables();
      refreshClassifierVariables();
      const numericNames = variableMetadata.filter(variable => variable.type === "numeric").map(variable => variable.name);
      select.replaceChildren();
      for (const name of numericNames) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        select.append(option);
      }
      select.disabled = numericNames.length === 0;
      select.value = numericNames.includes(oldTarget) ? oldTarget : (numericNames[0] || "");
      renderMlPredictorCheckboxes(select.value, oldPredictors);
      invalidateComparison();
    }

    function getSelectedClassifierPredictorNames() {
      return Array.from(document.querySelectorAll("#classifier-predictor-controls input[type=checkbox]:checked"), input => input.value);
    }

    function updateClassifierSelectionState() {
      const target = document.getElementById("classifier-target-variable").value;
      const predictors = getSelectedClassifierPredictorNames();
      const categoricalTargets = variableMetadata.filter(variable => variable.type === "category").length;
      document.getElementById("classifier-run-button").disabled = loadingDataset || !target || predictors.length === 0;
      const help = document.getElementById("classifier-selection-help");
      if (!variableMetadata.length) help.textContent = "サンプルまたはCSVを読み込むと目的変数と説明変数を選択できます。";
      else if (!categoricalTargets) help.textContent = "質的な目的変数がありません。変数一覧で目的変数の型を「質的（カテゴリ）」にしてください。";
      else if (!target) help.textContent = "質的な目的変数を選択してください。";
      else if (!predictors.length) help.textContent = "量的・質的変数から説明変数を1つ以上選択してください。";
      else help.textContent = `${predictors.length}個の説明変数を選択中です。欠損補完とエンコードは訓練データから学習します。`;
    }

    function renderClassifierPredictorCheckboxes(targetName, preferredNames = []) {
      const choices = variableMetadata.filter(variable => variable.name !== targetName);
      const selectedNames = new Set(preferredNames);
      for (const [containerId, variables] of [
        ["classifier-numeric-options", choices.filter(variable => variable.type === "numeric")],
        ["classifier-category-options", choices.filter(variable => variable.type === "category")],
      ]) {
        const container = document.getElementById(containerId);
        container.replaceChildren();
        for (const variable of variables) {
          const label = document.createElement("label");
          label.className = "predictor-option";
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = variable.name;
          checkbox.checked = selectedNames.has(variable.name);
          checkbox.setAttribute("aria-label", `${variable.name}を分類モデルの説明変数にする`);
          const name = document.createElement("span");
          name.textContent = variable.name;
          label.append(checkbox, name);
          container.append(label);
        }
        container.closest("fieldset").hidden = variables.length === 0;
      }
      updateClassifierSelectionState();
    }

    function refreshClassifierVariables() {
      clearTimeout(classifierRunTimer);
      classifierRunRequest++;
      classifierHasRun = false;
      lastClassifierResult = null;
      document.getElementById("classifier-results").hidden = true;
      const targetSelect = document.getElementById("classifier-target-variable");
      const oldTarget = targetSelect.value;
      const oldPredictors = getSelectedClassifierPredictorNames();
      const names = variableMetadata.filter(variable => variable.type === "category").map(variable => variable.name);
      targetSelect.replaceChildren();
      for (const name of names) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        targetSelect.append(option);
      }
      targetSelect.disabled = names.length === 0;
      targetSelect.value = names.includes(oldTarget) ? oldTarget : (names[0] || "");
      renderClassifierPredictorCheckboxes(targetSelect.value, oldPredictors);
      updateClassifierModelDescription();
    }

    function updateClassifierModelDescription() {
      const descriptions = {
        baseline: "訓練データで最も多いカテゴリーを常に予測する比較用の基準です。",
        knn: "k近傍法は量的変数を標準化し、近い訓練例を最大5件選んで多数決で分類します。",
        neural: "ニューラルネットワーク分類は隠れ層1層（8ユニット）で学習し、予測確率が最も高いカテゴリーを選びます。",
        logistic: "ロジスティック回帰は線形な境界でカテゴリーを分類します。量的変数を標準化して学習します。",
        tree: "決定木は条件分岐の組み合わせで分類します。量的変数の標準化は行いません。",
        forest: "ランダムフォレストは複数の決定木を組み合わせて分類します。量的変数の標準化は行いません。",
        svm: "SVM（RBFカーネル）は曲線的な境界も使って分類します。量的変数を標準化して学習します。",
      };
      const key = document.getElementById("classifier-model").value;
      document.getElementById("classifier-description").textContent = descriptions[key];
      document.getElementById("classifier-model-explanation").textContent = descriptions[key];
    }

    function updateMlSelectionState() {
      const target = document.getElementById("ml-target-variable").value;
      const predictorNames = getSelectedMlPredictorNames();
      const model = byId("ml-model");
      const quadratic = model.querySelector('[value="quadratic"]');
      quadratic.disabled = predictorNames.length !== 1 || !numericVariableNames.includes(predictorNames[0]);
      if (quadratic.disabled && model.value === "quadratic") model.value = "linear";
      const descriptions = {
        baseline:"訓練データの目的変数の平均値を常に予測する比較用の基準です。",
        linear:"線形回帰は説明変数に重みを掛けて足し合わせ、数値を予測します。",
        knn:"k近傍回帰は量的変数を標準化し、近い訓練例を最大5件選んで目的変数の平均を予測します。",
        tree:"決定木回帰は最大4段階の条件分岐でデータを分け、各葉の平均値を予測します。",
        forest:"ランダムフォレスト回帰は訓練例と分岐の候補を無作為に抽出し、100本の決定木の予測を平均します。",
        svr:"サポートベクター回帰はRBFカーネルを使い、標準化した目的変数の±0.1以内の誤差を許容します。",
        neural:"ニューラルネットワーク回帰は隠れ層1層（8ユニット）で非線形な関係を学習します。",
        quadratic:"2次多項式回帰は量的変数1つとその二乗を使って、曲線で予測します。"
      };
      byId("ml-description").textContent = descriptions[model.value];
      const hasDataset = Boolean(variableMetadata.length);
      document.getElementById("ml-run-button").disabled = loadingDataset || !hasDataset || !target || predictorNames.length === 0;
      const help = document.getElementById("ml-selection-help");
      if (!hasDataset) help.textContent = "サンプルまたはCSVを読み込むと目的変数と説明変数を選択できます。";
      else if (!target) help.textContent = "目的変数にできる量的変数がありません。変数一覧で型を確認してください。";
      else if (!predictorNames.length) help.textContent = "説明変数を1つ以上選択してください。量的・質的変数を組み合わせて選択できます。";
      else help.textContent = `${predictorNames.length}個の説明変数を選択中です。質的変数は学習データでダミー変数化します。`;
    }

    function updateOverfitSelectionState() {
      const target = document.getElementById("overfit-target-variable").value;
      const predictor = document.getElementById("overfit-predictor-variable").value;
      const choices = variableMetadata.filter(variable => variable.type === "numeric" && variable.name !== target);
      document.getElementById("overfit-run-button").disabled = loadingDataset || !target || !predictor || target === predictor;
      document.getElementById("overfit-predictor-variable").disabled = choices.length === 0;
      const status = document.getElementById("overfit-status");
      if (!variableMetadata.length) status.textContent = "サンプルまたはCSVを読み込んでください。";
      else if (choices.length === 0) status.textContent = "過学習分析には異なる量的変数が2つ必要です。";
      else if (!predictor) status.textContent = "説明変数を選択してください。";
      else status.textContent = `目的変数「${target}」と説明変数「${predictor}」を選択中です。`;
    }

    function refreshOverfitVariables() {
      clearTimeout(overfitRunTimer);
      overfitRunRequest++;
      overfitHasRun = false;
      document.getElementById("overfit-results").hidden = true;
      const targetSelect = document.getElementById("overfit-target-variable");
      const predictorSelect = document.getElementById("overfit-predictor-variable");
      const oldTarget = targetSelect.value;
      const oldPredictor = predictorSelect.value;
      const names = variableMetadata.filter(variable => variable.type === "numeric").map(variable => variable.name);
      targetSelect.replaceChildren();
      for (const name of names) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        targetSelect.append(option);
      }
      targetSelect.disabled = names.length === 0;
      targetSelect.value = names.includes(oldTarget) ? oldTarget : (names[0] || "");
      predictorSelect.replaceChildren();
      const choices = names.filter(name => name !== targetSelect.value);
      for (const name of choices) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        predictorSelect.append(option);
      }
      predictorSelect.value = choices.includes(oldPredictor) ? oldPredictor : (choices[0] || "");
      updateOverfitSelectionState();
    }

    const comparisonMetrics = {
      regression: {
        rmse: ["RMSE", "誤差を二乗して平均し、平方根を取ります。大きな誤差に敏感です。"],
        mae: ["MAE", "実測値と予測値のずれの絶対値を平均します。"],
        r_squared: ["決定係数 R²", "1に近いほどよく当てはまります。負の値は、その評価データ自身の平均を使うより二乗誤差が大きいことを示します。"]
      },
      classifier: {
        accuracy: ["正解率", "予測が当たった件数の割合です。カテゴリーの偏りにも注意しましょう。"],
        precision: ["適合率（マクロ）", "そのカテゴリーと予測したうち、実際に正しかった割合をカテゴリーごとに平均します。"],
        recall: ["再現率（マクロ）", "実際にそのカテゴリーだったもののうち、正しく予測できた割合をカテゴリーごとに平均します。"],
        f1: ["F1（マクロ）", "適合率と再現率の調和平均をカテゴリーごとに計算し、同じ重みで平均します。"]
      }
    };
    let comparison = null, compareRequest = 0, casePage = 0, comparing = false;
    const compareTask = byId("compare-task");
    const foldSelect = byId("compare-folds");
    let selectedFold = 0;

    function configureFolds() {
      const count = Number(foldSelect.value);
      byId("holdout-options").hidden = activeMlView === "compare" && count > 1;
      byId("cv-help").hidden = count === 1;
      byId("cv-help").textContent = (compareTask.value === "classifier" ? "各カテゴリーの割合を保つように" : "無作為に") +
        count + "組に分け、毎回1組をテスト、残りを訓練に使います。すべてのモデルで同じ組を使います。";
    }

    const modelChoices = Object.fromEntries(["regression","classifier"].map(task =>
      [task,new Set(Object.keys(DataLabCore.comparisonModels(task,true)))]));

    function modelOptions(predictors) {
      const task = compareTask.value;
      const options = byId("model-options");
      if (options.dataset.task !== task) {
        options.dataset.task = task;
        options.replaceChildren();
        for (const [id,name] of Object.entries(DataLabCore.comparisonModels(task,true))) {
          const label = document.createElement("label");
          const box = document.createElement("input");
          box.type = "checkbox";
          box.value = id;
          box.addEventListener("change", () => {
            if (box.checked) modelChoices[task].add(id);
            else modelChoices[task].delete(id);
            invalidateComparison();
          });
          label.append(box,name);
          options.append(label);
        }
      }
      const single = predictors.length === 1 && numericVariableNames.includes(predictors[0]);
      const selected = [];
      for (const box of options.querySelectorAll("input")) {
        box.disabled = box.value === "quadratic" && !single;
        box.checked = !box.disabled && modelChoices[task].has(box.value);
        if (box.checked) selected.push(box.value);
      }
      byId("model-count").textContent = selected.length ? selected.length+"件を選択中" : "モデルを1つ以上選んでください。";
      return selected;
    }

    function comparisonInputs() {
      const classify = compareTask.value === "classifier";
      const predictors = classify ? getSelectedClassifierPredictorNames() : getSelectedMlPredictorNames();
      return [compareTask.value, byId(classify ? "classifier-target-variable" : "ml-target-variable").value,
        predictors, ...mlSettings(), Number(foldSelect.value), modelOptions(predictors)];
    }

    function updateCompareButton() {
      const [, target, predictors,,,, models] = comparisonInputs();
      byId("compare-run").disabled = loadingDataset || comparing || !target || !predictors.length || !models.length || byId("ml-random-seed").value === "";
    }

    function invalidateComparison() {
      compareRequest++;
      comparison = null;
      comparing = false;
      byId("compare-results").hidden = true;
      byId("compare-status").textContent = "目的変数と説明変数を選び、「同じ条件で比較する」を押してください。";
      updateCompareButton();
    }

    function configureComparison() {
      configureFolds();
      const classify = compareTask.value === "classifier";
      document.querySelector(".regression-settings").hidden = classify;
      document.querySelector(".classification-settings").hidden = !classify;
      byId("compare-help").textContent = classify
        ? "「花の種類を分類」では花びらの長さと幅を選んでみましょう。"
        : "2次多項式回帰は説明変数が量的変数1つだけのときに選べます。";
      updateCompareButton();
    }

    function activateMlView(view) {
      const previous = activeMlView;
      activeMlView = view;
      const compare = view === "compare";
      byId("compare-models").hidden = !compare;
      document.querySelector(".machine-learning-menu").classList.toggle("comparing", compare);
      byId("compare-panel").hidden = byId("compare-settings").hidden = byId("compare-run").hidden = !compare;
      if (compare) {
        const task = previous === "overfit" || previous === "compare" ? compareTask.value : previous;
        if (compareTask.value !== task) {
          compareTask.value = task;
          invalidateComparison();
        }
        configureComparison();
      } else {
        byId("holdout-options").hidden = false;
        document.querySelector(".regression-settings").hidden = view !== "regression";
        document.querySelector(".classification-settings").hidden = view !== "classifier";
      }
      document.querySelector(".overfit-settings").hidden = view !== "overfit";
      document.getElementById("ml-regression-results-panel").hidden = view !== "regression";
      document.getElementById("overfit-results-panel").hidden = view !== "overfit";
      document.getElementById("classifier-results-panel").hidden = view !== "classifier";
    }

    function compareHeader(id, headings) {
      const head = byId(id);
      head.replaceChildren();
      const row = head.insertRow();
      for (const label of headings) {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = label;
        row.append(th);
      }
    }

    const smallerIsBetter = key => key === "rmse" || key === "mae";

    function setupFoldView() {
      selectedFold = 0;
      const {folds, task} = comparison;
      byId("cv-summary").hidden = byId("cv-detail").hidden = !folds;
      byId("compare-case-title").textContent = folds
        ? "全件の予測を比べる（各行がテストに使われた回の予測）" : "テストデータの予測を1件ずつ比べる";
      if (!folds) return;
      byId("cv-title").textContent = (task === "classifier" ? "層化" : "") + folds + "分割交差検証";
      const controls = byId("cv-switch");
      controls.replaceChildren();
      for (let i = 0; i <= folds; i++) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = i ? i + "回目" : "全体平均";
        if (i) {
          const strip = document.createElement("span");
          strip.className = "fold-strip";
          strip.setAttribute("aria-hidden", "true");
          for (let j = 1; j <= folds; j++) {
            const block = document.createElement("i");
            if (i === j) block.className = "held-out";
            strip.append(block);
          }
          button.append(strip);
        }
        button.onclick = () => { selectedFold = i; drawComparison(); };
        controls.append(button);
      }
    }

    function drawComparison() {
      const { task, folds, splits } = comparison;
      const part = selectedFold ? splits[selectedFold-1] : null;
      const results = comparison.results.map((model,i) => part ? {...model,...part.results[i]} : model);
      const averaging = folds && !part;
      const scope = averaging ? folds+"回の平均" : part ? selectedFold+"回目" : "今回";
      const metric = byId("compare-metric").value;
      const [label, explanation] = comparisonMetrics[task][metric];
      const lower = smallerIsBetter(metric);
      const classification = task === "classifier";
      const panel = byId("compare-results");
      panel.dataset.direction = lower ? "lower" : "higher";
      byId("score-kind").textContent = (classification ? "分類" : "回帰") + "　／　" + label;
      byId("score-rule").textContent = lower ? "誤差は小さいほど良い" :
        classification ? "割合は高いほど良い" : "R² は 1 に近いほど良い";
      byId("score-hint").textContent = lower ? "テストの棒が短く、0 に近いモデルに注目しましょう。" :
        classification ? "テストの棒が長く、100% に近いモデルに注目しましょう。" :
        "テストの値を比べましょう。0 から左に伸びる棒は負の値で、左に長いほど成績が下がります。";
      const arrow = document.createElement("span");
      arrow.textContent = lower ? "←" : "→";
      byId("score-arrow").replaceChildren(arrow);
      const format = (v, key = metric) => {
        if (!Number.isFinite(v)) return "—";
        if (classification) return (100 * v).toFixed(1) + "%";
        if (key === "r_squared" && Math.abs(v) < 1e-12) return "0";
        return v && (Math.abs(v) < 0.0001 || Math.abs(v) >= 1e8) ? v.toExponential(3) : formatNumber(v);
      };
      const entries = Object.entries(comparisonMetrics[task]);
      byId("compare-table-title").textContent = averaging ? "テスト成績の平均 ± 標準偏差" : scope+"のテスト成績";
      compareHeader("compare-head", ["モデル", ...entries.map(([key, [label]]) =>
        label + (smallerIsBetter(key) ? " ↓" : " ↑"))]);
      renderPreviewRows("compare-rows", results.map(model => [model.name, ...entries.map(([key]) =>
        format(model.test[key],key) + (averaging && model.test[key] !== null ? " ± " + format(model.test_sd[key],key) : ""))]));
      if (folds) {
        Array.from(byId("cv-switch").children).forEach((btn,i) => btn.setAttribute("aria-pressed", String(selectedFold === i)));
        byId("cv-caption").textContent = part
          ? scope+"　訓練 "+part.train_count+"件・テスト "+part.test_count+"件。濃い区画が今回のテストです。"
          : "棒は各回の単純平均です。下の表の ± は各回の成績の標準偏差で、小さいほど分割による差が小さいことを示します。";
        byId("cv-detail-title").textContent = "各回のテスト成績を一覧で比べる（"+label+"）";
        compareHeader("cv-head", ["モデル", ...splits.map((_,i)=>i+1+"回目")]);
        renderPreviewRows("cv-rows", results.map((m,i)=>[m.name,...splits.map(s=>format(s.results[i].test[metric]))]));
      }
      byId("compare-explain").textContent = explanation;
      const valid = results.filter(m => Number.isFinite(m.test[metric]));
      const best = (lower ? Math.min : Math.max)(...valid.map(m => m.test[metric]));
      const winners = valid.filter(m => Math.abs(m.test[metric] - best) < 1e-10);
      byId("compare-reading").textContent = results.length === 1 && valid.length
        ? scope+"のテスト成績　"+label+" "+format(best)
        : valid.length
        ? (averaging ? "テスト成績の平均で" : scope+"のテストで") + label + "が最も" + (lower ? "小さい" : "大きい") + "のは「" +
          winners.map(m => m.name).join("」「") + "」です（" + format(best) + "）。"
        : "テストデータでこの指標を計算できません。";
      const scores = results.flatMap(m => [m.train[metric], m.test[metric]]).filter(Number.isFinite);
      const min = Math.min(0, ...scores), max = task === "classifier" || metric === "r_squared" ? 1 : Math.max(0, ...scores);
      const position = v => 100 * (v - min) / (max - min || 1);
      const chart = byId("compare-chart");
      chart.replaceChildren();
      for (const model of results) {
        const group = document.createElement("div");
        group.className = "score-group";
        const name = document.createElement("strong");
        name.textContent = model.name;
        group.append(name);
        if (results.length > 1 && winners.includes(model)) {
          group.classList.add("score-best");
          const badge = document.createElement("span");
          badge.className = "score-badge";
          badge.textContent = "テスト" + (lower ? "最小" : "最高") + (winners.length > 1 ? "（同率）" : "");
          group.append(badge);
        }
        for (const [key, text] of [["train","訓練"], ["test","テスト"]]) {
          const value = model[key][metric];
          const row = document.createElement("div");
          row.className = "score-bar";
          const track = document.createElement("div");
          track.className = "score-track";
          track.style.setProperty("--zero", position(0) + "%");
          if (value !== null) {
            const bar = document.createElement("i");
            bar.style.left = position(Math.min(0, value)) + "%";
            bar.style.width = Math.abs(position(value) - position(0)) + "%";
            track.append(bar);
          }
          const number = document.createElement("span");
          number.textContent = format(value);
          row.append(text, track, number);
          group.append(row);
        }
        chart.append(group);
      }
    }

    function drawCompareCases() {
      const { task, actual, test_rows, results } = comparison;
      const start = casePage * 12;
      const format = v => task === "classifier" ? v : formatNumber(v);
      const rows = actual.slice(start, start + 12).map((v, i) =>
        [test_rows[start+i], ...(comparison.folds ? [comparison.fold_ids[start+i]] : []), format(v), ...results.map(model => format(model.predicted[start+i]))]);
      renderPreviewRows("compare-cases", rows);
      if (task === "classifier") {
        for (const row of byId("compare-cases").rows) {
          const truth = comparison.folds ? 2 : 1;
          for (const cell of [...row.cells].slice(truth+1)) {
            if (cell.textContent !== row.cells[truth].textContent) {
              cell.className = "incorrect";
              cell.append(" ×");
            }
          }
        }
      }
      byId("compare-page").textContent = (start + 1) + "–" + (start + rows.length) + " / " + actual.length + " 件";
      byId("compare-prev").disabled = !casePage;
      byId("compare-next").disabled = start + rows.length >= actual.length;
    }

    async function runComparison() {
      if (byId("compare-run").disabled) return;
      const request = ++compareRequest;
      comparing = true;
      updateCompareButton();
      const status = byId("compare-status");
      status.textContent = foldSelect.value === "1" ? "同じ訓練・テストデータでモデルを評価しています…" :
        foldSelect.value+"分割交差検証で各モデルを学習・評価しています…";
      byId("compare-results").hidden = true;
      try {
        await new Promise(resolve => setTimeout(resolve, 25));
        if (request !== compareRequest) return;
        const inputs = comparisonInputs();
        const selectedModels = inputs.at(-1);
        const result = await callCore("compareModels", ...inputs);
        if (request !== compareRequest) return;
        comparison = result;
        const { task, target, predictors, train_count, test_count, excluded, seed, results } = result;
        const classify = task === "classifier";
        status.textContent = target + " ← " + predictors.join("、") + (result.folds
          ? "　有効 "+result.actual.length+" 件を各1回テスト"
          : "　訓練 " + train_count + " 件・テスト " + test_count + " 件") +
          "・除外 " + excluded + " 件　シード " + seed + "。" + result.warnings.join(" ");
        const entries = Object.entries(comparisonMetrics[task]);
        const select = byId("compare-metric");
        const previous = select.value;
        select.replaceChildren(...entries.map(([key, [label]]) => new Option(label, key)));
        if (entries.some(([key]) => key === previous)) select.value = previous;
        setupFoldView();
        drawComparison();
        const notes = {
          baseline: classify ? "基準は訓練データの最多カテゴリーを常に予測します。" : "基準は訓練データの平均値を常に予測します。",
          knn: "k近傍法は量的変数を標準化し、近い訓練例の" +
            (classify ? "多数決で分類します。同票なら最も近い例のある候補を選びます。" : "目的変数を平均します。") +
            "訓練時の評価では自分自身も近傍に含みます。",
          tree: classify ? "" : "決定木回帰は二乗誤差が最も減る条件でデータを分け、各葉の平均値を予測します。最大深さ4、各葉は最低2件です。",
          forest: classify ? "" : "ランダムフォレスト回帰は訓練例を復元抽出し、分岐ごとに候補の変数を無作為に選びます。100本の木（最大深さ8）の予測を平均します。",
          svr: "SVRはRBFカーネルを使い、標準化した目的変数の±0.1以内の予測誤差を許容します（C＝1）。",
          neural: "ニューラルネットワークは隠れ層1層（8ユニット、tanh）で250回学習します。" +
            (classify ? "予測確率が最大のカテゴリーを選びます。" : "")
        };
        byId("compare-note").textContent = selectedModels.map(id => notes[id]).join("") +
          (classify ? "マクロ平均では予測がないカテゴリーの適合率とF1を0として扱います。予測一覧の × は誤分類です。" :
            "訓練とテストで誤差にどれほど差があるか比べましょう。");
        compareHeader("compare-case-head", ["CSV行", ...(result.folds ? ["検証回"] : []), "実測", ...results.map(m => m.name)]);
        casePage = 0;
        drawCompareCases();
        byId("compare-results").hidden = false;
      } catch (error) {
        if (request === compareRequest) status.textContent = error.message;
      } finally {
        if (request === compareRequest) {
          comparing = false;
          updateCompareButton();
        }
      }
    }

    for (const id of ["models-all","models-none"]) {
      byId(id).onclick = () => {
        const task = compareTask.value;
        modelChoices[task] = new Set(id === "models-all" ? Object.keys(DataLabCore.comparisonModels(task,true)) : []);
        invalidateComparison();
      };
    }
    compareTask.addEventListener("change", () => { invalidateComparison(); configureComparison(); });
    foldSelect.addEventListener("change", () => { invalidateComparison(); configureFolds(); });
    byId("compare-run").addEventListener("click", runComparison);
    byId("compare-metric").addEventListener("change", drawComparison);
    for (const [id, delta] of [["compare-prev",-1], ["compare-next",1]]) {
      byId(id).addEventListener("click", () => { casePage += delta; drawCompareCases(); });
    }
    for (const button of document.querySelectorAll("[data-compare]")) {
      button.addEventListener("click", () => {
        document.querySelector('[data-method="compare"]').click();
        runComparison();
      });
    }
    for (const id of ["classifier-target-variable","classifier-predictor-controls","ml-target-variable","ml-predictor-controls"]) {
      byId(id).addEventListener("change", () => {
        if (id.startsWith("classifier") === (compareTask.value === "classifier")) invalidateComparison();
      });
    }
    byId("ml-random-seed").addEventListener("input", invalidateComparison);

    function invalidateOverfitResult(clearRunState = false) {
      clearTimeout(overfitRunTimer);
      if (clearRunState) degreeHistory.clear();
      overfitRunRequest++;
      document.getElementById("overfit-results").hidden = true;
      document.getElementById("overfit-warning").textContent = "";
      if (clearRunState) overfitHasRun = false;
    }

    function drawMlPredictionPlot(actual, predicted) {
      const svg = document.getElementById("ml-prediction-plot");
      svg.replaceChildren();
      if (!actual.length) return;
      const width = 760, height = 440;
      const plotHeight = height - 24 - 64;
      const plotWidth = plotHeight;
      const margin = { left: (width - plotWidth) / 2, right: (width - plotWidth) / 2, top: 24, bottom: 64 };
      const allValues = [...actual, ...predicted].filter(Number.isFinite);
      let minimum = Math.min(...allValues), maximum = Math.max(...allValues);
      if (minimum === maximum) { minimum -= 1; maximum += 1; }
      const padding = (maximum - minimum) * .05;
      minimum -= padding;
      maximum += padding;
      const positionX = value => margin.left + (value - minimum) / (maximum - minimum) * plotWidth;
      const positionY = value => margin.top + plotHeight - (value - minimum) / (maximum - minimum) * plotHeight;
      for (let tick = 0; tick <= 4; tick++) {
        const value = minimum + (maximum - minimum) * tick / 4;
        const x = positionX(value), y = positionY(value);
        svg.append(svgElement("line", { x1: x, y1: margin.top, x2: x, y2: margin.top + plotHeight, stroke: "#e1e5f0" }));
        svg.append(svgElement("line", { x1: margin.left, y1: y, x2: margin.left + plotWidth, y2: y, stroke: "#e1e5f0" }));
        svg.append(svgElement("text", { x, y: margin.top + plotHeight + 20, "text-anchor": "middle", fill: "#5f6780", "font-size": 11 }, formatNumber(value)));
        svg.append(svgElement("text", { x: margin.left - 9, y: y + 4, "text-anchor": "end", fill: "#5f6780", "font-size": 11 }, formatNumber(value)));
      }
      svg.append(svgElement("line", { x1: positionX(minimum), y1: positionY(minimum), x2: positionX(maximum), y2: positionY(maximum), stroke: "#5f6780", "stroke-width": 2, "stroke-dasharray": "7 5" }));
      const pointStep = Math.max(1, Math.ceil(actual.length / 2500));
      actual.forEach((value, index) => {
        if (index % pointStep) return;
        const point = svgElement("circle", { cx: positionX(value), cy: positionY(predicted[index]), r: 4, fill: "#347a45", opacity: .78 });
        point.append(svgElement("title", {}, `実測値: ${formatNumber(value)} / 予測値: ${formatNumber(predicted[index])}`));
        svg.append(point);
      });
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top + plotHeight, x2: margin.left + plotWidth, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("text", { x: margin.left + plotWidth / 2, y: height - 12, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, "実測値"));
      svg.append(svgElement("text", { x: margin.left - 54, y: margin.top + plotHeight / 2, transform: `rotate(-90 ${margin.left - 54} ${margin.top + plotHeight / 2})`, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, "予測値"));
      svg.append(svgElement("line", { x1: width - 158, y1: 18, x2: width - 134, y2: 18, stroke: "#5f6780", "stroke-width": 2, "stroke-dasharray": "7 5" }));
      svg.append(svgElement("text", { x: width - 128, y: 22, fill: "#4e5870", "font-size": 11 }, "理想線（y = x）"));
    }

    function drawOverfitChart(result) {
      const svg = document.getElementById("overfit-chart");
      svg.replaceChildren();
      const width = 820, height = 480;
      const margin = { left: 74, right: 26, top: 62, bottom: 62 };
      const plotWidth = width - margin.left - margin.right;
      const plotHeight = height - margin.top - margin.bottom;
      let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
      for (const value of result.train_x) { xMin = Math.min(xMin, value); xMax = Math.max(xMax, value); }
      for (const value of result.test_x) { xMin = Math.min(xMin, value); xMax = Math.max(xMax, value); }
      for (const series of [result.train_y, result.test_y, result.curve_y]) {
        for (const value of series) { yMin = Math.min(yMin, value); yMax = Math.max(yMax, value); }
      }
      if (xMin === xMax) { xMin -= 1; xMax += 1; }
      if (yMin === yMax) { yMin -= 1; yMax += 1; }
      const xPadding = (xMax - xMin) * .05, yPadding = (yMax - yMin) * .08;
      xMin -= xPadding; xMax += xPadding; yMin -= yPadding; yMax += yPadding;
      const xPosition = value => margin.left + (value - xMin) / (xMax - xMin) * plotWidth;
      const yPosition = value => margin.top + plotHeight - (value - yMin) / (yMax - yMin) * plotHeight;
      for (let tick = 0; tick <= 4; tick++) {
        const xValue = xMin + (xMax - xMin) * tick / 4;
        const yValue = yMin + (yMax - yMin) * tick / 4;
        const x = xPosition(xValue), y = yPosition(yValue);
        svg.append(svgElement("line", { x1: x, y1: margin.top, x2: x, y2: margin.top + plotHeight, stroke: "#e1e5f0" }));
        svg.append(svgElement("line", { x1: margin.left, y1: y, x2: margin.left + plotWidth, y2: y, stroke: "#e1e5f0" }));
        svg.append(svgElement("text", { x, y: margin.top + plotHeight + 20, "text-anchor": "middle", fill: "#5f6780", "font-size": 11 }, formatNumber(xValue)));
        svg.append(svgElement("text", { x: margin.left - 9, y: y + 4, "text-anchor": "end", fill: "#5f6780", "font-size": 11 }, formatNumber(yValue)));
      }
      const curvePoints = result.curve_x.map((x, index) => `${xPosition(x)},${yPosition(result.curve_y[index])}`).join(" ");
      svg.append(svgElement("polyline", { points: curvePoints, fill: "none", stroke: "#a23270", "stroke-width": 2.6, "stroke-linejoin": "round" }));
      const pointStep = Math.max(1, Math.ceil(Math.max(result.train_x.length, result.test_x.length) / 2500));
      const appendPoints = (xs, ys, color, label) => xs.forEach((x, index) => {
        if (index % pointStep) return;
        const point = svgElement("circle", { cx: xPosition(x), cy: yPosition(ys[index]), r: 4, fill: color, opacity: .82 });
        point.append(svgElement("title", {}, `${label}: ${formatNumber(x)} / ${formatNumber(ys[index])}`));
        svg.append(point);
      });
      appendPoints(result.train_x, result.train_y, "#347a45", "学習データ");
      appendPoints(result.test_x, result.test_y, "#ad521a", "テストデータ");
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top + plotHeight, x2: margin.left + plotWidth, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("text", { x: margin.left + plotWidth / 2, y: height - 12, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, `説明変数: ${result.predictor}`));
      svg.append(svgElement("text", { x: 18, y: margin.top + plotHeight / 2, transform: `rotate(-90 18 ${margin.top + plotHeight / 2})`, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, `目的変数: ${result.target}`));
      const legendItems = [["#347a45", `学習データ（${result.train_count}件）`, "circle"], ["#ad521a", `テストデータ（${result.test_count}件）`, "circle"], ["#a23270", `${result.model === "tree" ? "決定木・最大深さ"+result.degree : result.degree+"次回帰曲線"}`, "line"]];
      let legendX = margin.left;
      for (const [color, label, kind] of legendItems) {
        if (kind === "circle") svg.append(svgElement("circle", { cx: legendX + 5, cy: 22, r: 4, fill: color }));
        else svg.append(svgElement("line", { x1: legendX, y1: 22, x2: legendX + 16, y2: 22, stroke: color, "stroke-width": 2.5 }));
        svg.append(svgElement("text", { x: legendX + 22, y: 26, fill: "#4e5870", "font-size": 11 }, label));
        legendX += kind === "line" ? 150 : 190;
      }
    }

    const degreeHistory = new Map();
    const fitModels = { polynomial:"多項式回帰", tree:"決定木回帰" };
    const complexity = (kind, d) => kind === "tree" ? "深さ" + d : d + "次";

    function configureExperiment() {
      const kind = byId("overfit-model").value;
      const tree = kind === "tree";
      byId("complexity-label").textContent = tree ? "木の最大深さ" : "多項式の次数";
      byId("overfit-degree-label").textContent = complexity(kind, byId("overfit-degree").value);
      byId("overfit-title").textContent = "過学習（" + fitModels[kind] + "）";
      byId("overfit-help").textContent = tree
        ? "最大深さは根から何回まで分岐できるかを示します。各区間の訓練データの平均が予測値です。過学習を観察するため、葉1つに1件まで分けられます（モデル比較では最低2件）。"
        : "次数を上げたとき、訓練誤差が下がってもテスト誤差が上がる場合は、過学習の可能性があります。";
    }

    function drawFitHistory(kind, entries, result) {
      const figure = document.createElement("figure");
      const caption = document.createElement("figcaption");
      const axis = kind === "tree" ? "最大深さ" : "次数";
      const best = Math.min(...entries.map(e=>e.test));
      caption.textContent = fitModels[kind] + "　テスト最小 " + formatNumber(best) +
        "（" + entries.filter(e=>e.test===best).map(e=>complexity(kind,e.degree)).join("・") + "）";
      const svg = svgElement("svg", {viewBox:"0 0 500 258",role:"img","aria-label":axis+"と訓練・テストRMSEの推移"});
      const values = entries.flatMap(e => [e.train, e.test]);
      const low = Math.min(...values), high = Math.max(...values);
      // Leave space around both series, including flat runs and exact zero errors.
      const padding = Math.max((high-low)*0.1, (high || 1)*1e-6, high===low ? (high || 1)*0.1 : 0);
      const lower = Math.max(0, low-padding), upper = high+padding;
      const rawStep = (upper-lower)/5;
      const unit = 10 ** Math.floor(Math.log10(rawStep));
      const step = ([1, 2, 2.5, 5, 10].find(n => n*unit >= rawStep) || 10)*unit;
      const first = Math.floor(lower/step), last = Math.ceil(upper/step);
      const bottom = first*step, top = last*step;
      const x = d => 74 + (d-1)*29;
      const y = v => 200 - 172*((v-bottom)/(top-bottom));
      const text = (px,py,label,anchor="middle") => svg.append(svgElement("text",{x:px,y:py,"text-anchor":anchor,fill:"#48526f","font-size":14},label));
      if (kind===result.model) svg.append(svgElement("rect",{x:x(result.degree)-12,y:16,width:24,height:210,rx:6,fill:"#e9e6fd"}));
      text(8,15,"RMSE","start");
      for(let t=first;t<=last;t++){
        const value=t*step;
        svg.append(svgElement("line",{x1:70,x2:486,y1:y(value),y2:y(value),stroke:"#dce2ed"}));
        const label = String(Number(value.toPrecision(10)));
        text(65,y(value)+5,label,"end");
        if (label.length > 7) {
          svg.lastChild.setAttribute("textLength","60");
          svg.lastChild.setAttribute("lengthAdjust","spacingAndGlyphs");
        }
      }
      for(let d=1;d<=15;d++) text(x(d),220,String(d));
      text(277,247,axis+" →");
      for(const [key,color] of [["train","#347a45"],["test","#ad521a"]]){
        const points=entries.map(e=>x(e.degree)+","+y(e[key])).join(" ");
        svg.append(svgElement("polyline",{points,fill:"none",stroke:color,"stroke-width":3,"stroke-dasharray":key==="train"?"7 4":"none"}));
        for(const e of entries){
          const cx=x(e.degree),cy=y(e[key]);
          const mark=key==="train"?svgElement("circle",{cx,cy,r:5,fill:color})
            :svgElement("rect",{x:cx-4,y:cy-4,width:8,height:8,transform:"rotate(45 "+cx+" "+cy+")",fill:color});
          mark.append(svgElement("title",{},complexity(kind,e.degree)+"　"+(key==="train"?"訓練":"テスト")+" RMSE "+formatNumber(e[key])));
          svg.append(mark);
        }
      }
      figure.append(caption,svg);
      byId("fit-history-charts").append(figure);
    }

    function renderOverfitResults(result) {
      const {model,degree}=result;
      degreeHistory.set(model+degree,{model,degree,train:result.train_rmse,test:result.test_rmse});
      const entries=[...degreeHistory.values()].sort((a,b)=>a.model.localeCompare(b.model)||a.degree-b.degree);
      byId("fit-history-charts").replaceChildren();
      for(const kind of Object.keys(fitModels)){
        const series=entries.filter(e=>e.model===kind);
        if(series.length) drawFitHistory(kind,series,result);
      }
      renderPreviewRows("degree-history",entries.map(e=>["",formatNumber(e.train),formatNumber(e.test),formatNumber(e.test-e.train)]));
      entries.forEach((e,i)=>{
        const row=byId("degree-history").rows[i];
        const button=document.createElement("button");
        button.type="button";
        button.textContent=fitModels[e.model]+" "+complexity(e.model,e.degree);
        button.onclick=()=>{
          byId("overfit-model").value=e.model;
          byId("overfit-degree").value=e.degree;
          configureExperiment();
          runOverfitExperiment();
        };
        row.cells[0].append(button);
        if(e.model===model && e.degree===degree) row.classList.add("current-degree");
      });
      const previous=entries.filter(e=>e.model===model && e.degree<degree).at(-1);
      let reading="スライダーを動かして、別の設定も試しましょう。";
      if(previous){
        reading=complexity(model,previous.degree)+"から"+complexity(model,degree)+"に上げると、"+
          (result.train_rmse < previous.train && result.test_rmse > previous.test
            ? "訓練誤差は下がり、テスト誤差は上がりました。過学習の可能性があります。"
            : result.test_rmse < previous.test ? "テスト誤差は下がりました。" : "テスト誤差は改善しませんでした。");
      }
      byId("degree-reading").textContent=reading+" 点は試した設定です。表のボタンで再表示できます。"+
        (byId("fit-history-charts").childElementCount>1?" グラフごとに縦軸の目盛りが異なります。":"");
      document.getElementById("overfit-total-count").textContent = result.n.toLocaleString("ja-JP");
      document.getElementById("overfit-train-count").textContent = result.train_count.toLocaleString("ja-JP");
      document.getElementById("overfit-test-count").textContent = result.test_count.toLocaleString("ja-JP");
      document.getElementById("overfit-train-rmse").textContent = formatNumber(result.train_rmse);
      document.getElementById("overfit-test-rmse").textContent = formatNumber(result.test_rmse);
      document.getElementById("overfit-train-mae").textContent = formatNumber(result.train_mae);
      document.getElementById("overfit-test-mae").textContent = formatNumber(result.test_mae);
      const tree = model === "tree";
      byId("fit-title").textContent = tree ? "決定木の予測（階段状）" : "多項式回帰曲線";
      byId("overfit-chart").setAttribute("aria-label","訓練・テストデータと"+byId("fit-title").textContent);
      byId("overfit-chart-caption").textContent = result.predictor+"から"+result.target+"を予測。"+
        (tree ? "最大深さ "+degree+" ／ 実際の深さ "+result.actual_depth+" ／ 葉 "+result.leaf_count+"個" : complexity(model,degree));
      document.getElementById("overfit-warning").textContent = result.warning || "";
      drawOverfitChart(result);
      document.getElementById("overfit-results").hidden = false;
    }

    function scheduleOverfitRerun() {
      const shouldRerun = overfitHasRun;
      invalidateOverfitResult();
      if (!shouldRerun) return;
      clearTimeout(overfitRunTimer);
      overfitRunTimer = setTimeout(runOverfitExperiment, 220);
    }

    async function runOverfitExperiment() {
      clearTimeout(overfitRunTimer);
      if (document.getElementById("overfit-run-button").disabled) return;
      const requestId = ++overfitRunRequest;
      const target = document.getElementById("overfit-target-variable").value;
      const predictor = document.getElementById("overfit-predictor-variable").value;
      const degree = Number(document.getElementById("overfit-degree").value);
      const button = document.getElementById("overfit-run-button");
      const status = document.getElementById("overfit-status");
      document.getElementById("overfit-results").hidden = true;
      document.getElementById("overfit-warning").textContent = "";
      button.disabled = true;
      const model = byId("overfit-model").value;
      status.textContent = fitModels[model]+"を計算しています…";
      try {
        const result = await callCore("overfitExperiment", target, predictor, model, degree, ...mlSettings());
        if (requestId !== overfitRunRequest) return;
        renderOverfitResults(result);
        overfitHasRun = true;
        status.textContent = complexity(model,degree)+"の学習が完了しました。";
      } catch (error) {
        if (requestId === overfitRunRequest) {
          status.textContent = error.message || "過学習分析を実行できませんでした。";
          document.getElementById("overfit-results").hidden = true;
        }
      } finally {
        if (requestId === overfitRunRequest) {
          button.disabled = false;
        }
      }
    }

    function classifierMetricText(value) {
      return value === null || value === undefined || !Number.isFinite(Number(value))
        ? "算出不可"
        : `${(Number(value) * 100).toFixed(1)}%`;
    }

    function updatePositiveClassMetrics() {
      const body = document.getElementById("classifier-positive-rows");
      body.replaceChildren();
      if (!lastClassifierResult || lastClassifierResult.categories.length !== 2) return;
      const selected = document.getElementById("classifier-positive-class").value;
      const metric = lastClassifierResult.class_metrics.find(item => item.category === selected);
      if (!metric) return;
      const row = document.createElement("tr");
      [metric.category, classifierMetricText(metric.precision), classifierMetricText(metric.recall), classifierMetricText(metric.f1)].forEach(value => {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.append(cell);
      });
      body.append(row);
    }

    function renderClassifierResults(result) {
      lastClassifierResult = result;
      document.getElementById("classifier-total-count").textContent = result.n.toLocaleString("ja-JP");
      document.getElementById("classifier-train-count").textContent = result.train_count.toLocaleString("ja-JP");
      document.getElementById("classifier-test-count").textContent = result.test_count.toLocaleString("ja-JP");
      document.getElementById("classifier-accuracy").textContent = classifierMetricText(result.accuracy);

      const countsBody = document.getElementById("classifier-class-counts");
      countsBody.replaceChildren();
      for (const category of result.categories) {
        const row = document.createElement("tr");
        [category, result.class_counts[category], result.train_distribution[category], result.test_distribution[category]].forEach(value => {
          const cell = document.createElement("td");
          cell.textContent = String(value);
          row.append(cell);
        });
        countsBody.append(row);
      }

      const confusionHead = document.getElementById("classifier-confusion-head");
      confusionHead.replaceChildren();
      const header = document.createElement("tr");
      const corner = document.createElement("th");
      corner.textContent = "実際＼予測";
      header.append(corner);
      for (const category of result.categories) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = category;
        header.append(cell);
      }
      confusionHead.append(header);
      const confusionBody = document.getElementById("classifier-confusion-body");
      confusionBody.replaceChildren();
      result.categories.forEach((category, rowIndex) => {
        const row = document.createElement("tr");
        const heading = document.createElement("th");
        heading.scope = "row";
        heading.textContent = category;
        row.append(heading);
        result.confusion_matrix[rowIndex].forEach((count, columnIndex) => {
          const cell = document.createElement("td");
          cell.textContent = String(count);
          if (rowIndex === columnIndex) cell.className = "correct";
          row.append(cell);
        });
        confusionBody.append(row);
      });

      const metricBody = document.getElementById("classifier-metric-rows");
      metricBody.replaceChildren();
      const rows = result.class_metrics.map(item => [item.category, item.precision, item.recall, item.f1, item.support]);
      rows.push(["マクロ平均", result.macro_average.precision, result.macro_average.recall, result.macro_average.f1, "—"]);
      rows.push(["加重平均", result.weighted_average.precision, result.weighted_average.recall, result.weighted_average.f1, "—"]);
      for (const values of rows) {
        const row = document.createElement("tr");
        values.forEach((value, index) => {
          const cell = document.createElement(index === 0 ? "th" : "td");
          cell.textContent = index >= 1 && index <= 3 ? classifierMetricText(value) : String(value);
          row.append(cell);
        });
        metricBody.append(row);
      }

      const positiveSelect = document.getElementById("classifier-positive-class");
      const previousPositive = positiveSelect.value;
      positiveSelect.replaceChildren();
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "陽性クラスを選択してください";
      positiveSelect.append(placeholder);
      for (const category of result.categories) {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = category;
        positiveSelect.append(option);
      }
      positiveSelect.value = result.categories.includes(previousPositive) ? previousPositive : "";
      document.getElementById("classifier-positive-panel").hidden = result.categories.length !== 2;
      updatePositiveClassMetrics();
      document.getElementById("classifier-warning").textContent = result.warning || "";
      buildNewPredictionFields("classifier", result.predictor_schema, result.predictors || getSelectedClassifierPredictorNames());
      document.getElementById("classifier-results").hidden = false;
      document.getElementById("classifier-status").textContent = `${result.model_name}の評価が完了しました（乱数シード: ${result.random_seed}）。`;
      document.getElementById("classifier-model-explanation").textContent = `${result.model_name}を訓練データで学習し、テストデータでカテゴリー予測の性能を評価しました。`;
    }

    function buildNewPredictionFields(prefix, schema, fallbackNames = []) {
      const container = document.getElementById(`${prefix}-new-predictor-fields`);
      const button = document.getElementById(`${prefix}-new-predict-button`);
      const output = document.getElementById(`${prefix}-new-prediction-output`);
      container.replaceChildren();
      output.textContent = "";
      const availableSchema = Array.isArray(schema) ? schema : [];
      const featureNames = fallbackNames.length ? fallbackNames : availableSchema.map(feature => feature.name);
      const features = featureNames.map(name => {
        const trainedFeature = availableSchema.find(feature => feature.name === name);
        const metadata = variableMetadata.find(variable => variable.name === name);
        return {
          name,
          type: trainedFeature?.type || metadata?.type,
          categories: Array.isArray(trainedFeature?.categories) ? trainedFeature.categories : [],
        };
      }).filter(feature => feature.type === "numeric" || feature.type === "category");
      for (const [index, feature] of features.entries()) {
        const field = document.createElement("div");
        field.className = "new-prediction-field";
        const label = document.createElement("label");
        label.htmlFor = `${prefix}-new-input-${index}`;
        label.textContent = `${feature.name}（${feature.type === "numeric" ? "量的変数" : "質的変数"}）`;
        let control;
        if (feature.type === "numeric") {
          control = document.createElement("input");
          control.type = "number";
          control.step = "any";
          control.inputMode = "decimal";
        } else {
          control = document.createElement("input");
          control.type = "text";
          control.autocomplete = "off";
          const list = document.createElement("datalist");
          list.id = `${prefix}-new-options-${index}`;
          control.setAttribute("list", list.id);
          for (const category of feature.categories || []) {
            const option = document.createElement("option");
            option.value = category;
            list.append(option);
          }
          field.append(label, control, list);
        }
        control.id = label.htmlFor;
        control.dataset.predictorName = feature.name;
        control.dataset.predictorType = feature.type;
        control.setAttribute("aria-label", `${feature.name}の新規予測値`);
        control.addEventListener("input", () => {
          output.textContent = "";
          updateNewPredictionButton(prefix);
        });
        control.addEventListener("change", () => {
          output.textContent = "";
          updateNewPredictionButton(prefix);
        });
        if (feature.type === "numeric") field.append(label, control);
        container.append(field);
      }
      if (!features.length) output.textContent = "説明変数を取得できませんでした。変数を確認してモデルを再実行してください。";
      updateNewPredictionButton(prefix);
    }

    function getNewPredictionValues(prefix) {
      const inputs = Array.from(document.querySelectorAll(`#${prefix}-new-predictor-fields [data-predictor-name]`));
      if (!inputs.length || inputs.some(input => input.value.trim() === "")) return null;
      const values = Object.create(null);
      for (const input of inputs) {
        if (input.dataset.predictorType === "numeric") {
          const value = Number(input.value);
          if (!Number.isFinite(value)) return null;
          values[input.dataset.predictorName] = value;
        } else {
          values[input.dataset.predictorName] = input.value;
        }
      }
      return values;
    }

    function updateNewPredictionButton(prefix) {
      document.getElementById(`${prefix}-new-predict-button`).disabled = getNewPredictionValues(prefix) === null;
    }

    async function runNewRowPrediction(prefix) {
      const button = document.getElementById(`${prefix}-new-predict-button`);
      const output = document.getElementById(`${prefix}-new-prediction-output`);
      const values = getNewPredictionValues(prefix);
      if (loadingDataset || !values || button.disabled) return;
      button.disabled = true;
      output.textContent = "予測しています…";
      try {
        const result = await callCore("predict", prefix === "ml" ? "regression" : "classifier", values);
        output.textContent = prefix === "ml"
          ? `予測値（${result.target}）: ${formatNumber(result.prediction)}`
          : `予測カテゴリー（${result.target}）: ${result.prediction}`;
      } catch (error) {
        output.textContent = error.message || "入力値から予測できませんでした。";
      } finally {
        updateNewPredictionButton(prefix);
      }
    }

    function invalidateClassifier(clearRunState = false) {
      byId("classifier-status").textContent = "";
      classifierRunRequest++;
      document.getElementById("classifier-results").hidden = true;
      document.getElementById("classifier-warning").textContent = "";
      if (clearRunState) {
        classifierHasRun = false;
        lastClassifierResult = null;
        document.getElementById("classifier-positive-class").value = "";
        document.getElementById("classifier-positive-rows").replaceChildren();
      }
      updateClassifierSelectionState();
    }

    async function runClassifierModel() {
      if (document.getElementById("classifier-run-button").disabled) return;
      const requestId = ++classifierRunRequest;
      const target = document.getElementById("classifier-target-variable").value;
      const predictors = getSelectedClassifierPredictorNames();
      const modelKey = document.getElementById("classifier-model").value;
      const button = document.getElementById("classifier-run-button");
      const status = document.getElementById("classifier-status");
      classifierHasRun = true;
      document.getElementById("classifier-results").hidden = true;
      document.getElementById("classifier-warning").textContent = "";
      button.disabled = true;
      status.textContent = "分類モデルを学習しています…";
      try {
        const result = await callCore("classification", target, predictors, modelKey, ...mlSettings());
        if (requestId !== classifierRunRequest) return;
        renderClassifierResults(result);
      } catch (error) {
        if (requestId === classifierRunRequest) {
          status.textContent = error.message || "分類モデルを実行できませんでした。";
          document.getElementById("classifier-results").hidden = true;
        }
      } finally {
        if (requestId === classifierRunRequest) {
          button.disabled = false;
          updateClassifierSelectionState();
        }
      }
    }

    function renderMlResults(result) {
      document.getElementById("ml-total-count").textContent = result.n.toLocaleString("ja-JP");
      document.getElementById("ml-train-count").textContent = result.train_count.toLocaleString("ja-JP");
      document.getElementById("ml-test-count").textContent = result.test_count.toLocaleString("ja-JP");
      document.getElementById("ml-rmse").textContent = formatNumber(result.rmse);
      document.getElementById("ml-mae").textContent = formatNumber(result.mae);
      document.getElementById("ml-r-squared").textContent = formatNumber(result.r_squared);
      const body = document.getElementById("ml-prediction-rows");
      body.replaceChildren();
      result.test_actual.forEach((actual, index) => {
        const row = document.createElement("tr");
        for (const value of [result.test_row_numbers[index], formatNumber(actual), formatNumber(result.test_predicted[index])]) {
          const cell = document.createElement("td");
          cell.textContent = String(value);
          row.append(cell);
        }
        body.append(row);
      });
      drawMlPredictionPlot(result.test_actual, result.test_predicted);
      document.getElementById("ml-warning").textContent = result.warning || "";
      buildNewPredictionFields("ml", result.predictor_schema, result.predictors || getSelectedMlPredictorNames());
      document.getElementById("ml-results").hidden = false;
    }

    async function runMlRegression() {
      const requestId = ++mlRunRequest;
      const target = document.getElementById("ml-target-variable").value;
      const predictors = getSelectedMlPredictorNames();
      const button = document.getElementById("ml-run-button");
      const status = document.getElementById("ml-status");
      document.getElementById("ml-results").hidden = true;
      document.getElementById("ml-warning").textContent = "";
      button.disabled = true;
      status.textContent = "学習データで前処理と回帰モデルを学習し、テストデータを評価しています…";
      try {
        const result = await callCore("mlRegression", target, predictors, ...mlSettings(), byId("ml-model").value);
        if (requestId !== mlRunRequest) return;
        renderMlResults(result);
        status.textContent = `${result.model_name}の評価完了（乱数シード: ${result.random_seed}、テスト比率: ${Math.round(result.test_fraction * 100)}%）`;
      } catch (error) {
        if (requestId === mlRunRequest) {
          status.textContent = error.message || "回帰モデルを実行できませんでした。";
          document.getElementById("ml-results").hidden = true;
        }
      } finally {
        if (requestId === mlRunRequest) {
          button.disabled = false;
          updateMlSelectionState();
        }
      }
    }

    function fillCrossTabOptions(preferredRow = "", preferredColumn = "") {
      const categories = variableMetadata.filter(variable => variable.type === "category");
      const rowSelect = document.getElementById("cross-row-variable");
      const columnSelect = document.getElementById("cross-column-variable");
      rowSelect.replaceChildren();

      for (const variable of categories) {
        const option = document.createElement("option");
        option.value = variable.name;
        option.textContent = variable.name;
        rowSelect.append(option);
      }
      rowSelect.disabled = categories.length === 0;
      rowSelect.value = categories.some(variable => variable.name === preferredRow) ? preferredRow : (categories[0]?.name ?? "");

      columnSelect.replaceChildren();

      const columnChoices = categories.filter(variable => variable.name !== rowSelect.value);
      for (const variable of columnChoices) {
        const option = document.createElement("option");
        option.value = variable.name;
        option.textContent = variable.name;
        columnSelect.append(option);
      }
      columnSelect.disabled = categories.length < 2;
      columnSelect.value = columnChoices.some(variable => variable.name === preferredColumn) ? preferredColumn : (columnChoices[0]?.name ?? "");
      document.getElementById("cross-selection-help").textContent = categories.length < 2
        ? "クロス集計には質的変数が2項目必要です。変数一覧で型を変更できます。"
        : (rowSelect.value && columnSelect.value
          ? "選択した2項目の関連を独立性検定で調べます。"
          : "異なる質的変数を2つ選択してください。");
      updateCrossRunState();
    }

    function refreshAnalysisVariables(data) {
      const targetSelect = document.getElementById("target-variable");
      const oldTarget = targetSelect.value;
      const oldPredictors = variableMetadata.length ? getSelectedPredictorNames() : null;
      const oldCrossRow = document.getElementById("cross-row-variable").value;
      const oldCrossColumn = document.getElementById("cross-column-variable").value;
      variableMetadata = data.variables;
      numericVariableNames = variableMetadata.filter(variable => variable.type === "numeric").map(variable => variable.name);
      targetSelect.replaceChildren();
      for (const name of numericVariableNames) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        targetSelect.append(option);
      }
      targetSelect.disabled = numericVariableNames.length === 0;
      targetSelect.value = numericVariableNames.includes(oldTarget) ? oldTarget : (numericVariableNames[0] || "");
      if (statMethod === "logistic") setupLogisticTarget();
      else renderPredictorCheckboxes(targetSelect.value, oldPredictors);
      fillCrossTabOptions(oldCrossRow, oldCrossColumn);
      refreshMachineLearningVariables();

      updatePredictorHint();
      updateCrossRunState();
      document.getElementById("statistics-rows").replaceChildren();
      document.getElementById("histogram").replaceChildren();
      document.getElementById("missing-info").textContent = "";
      document.getElementById("analysis-results").hidden = numericVariableNames.length === 0;
      document.getElementById("analysis-warning").textContent = numericVariableNames.length
        ? "分析対象を選択して「分析を実行」を押してください。" : "";
      document.getElementById("relationship-panel").hidden = true;
      document.getElementById("categorical-analysis-panel").hidden = true;
      document.getElementById("scatterplot-panel").hidden = true;
      document.getElementById("cross-tab-panel").hidden = true;
      lastCategoricalResult = null;
      lastCrossTabResult = null;
      resetMethodResults();
    }

    function onTargetVariableChange() {
      activatePairAnalysisResults();
      const target = document.getElementById("target-variable").value;
      const predictors = getSelectedPredictorNames();
      renderPredictorCheckboxes(target, predictors);
      updatePredictorHint();
      resetMethodResults();
      document.getElementById("analysis-warning").textContent = "設定を変更しました。「分析を実行」を押すと結果を更新します。";
    }

    function svgElement(name, attrs = {}, text = "") {
      const element = document.createElementNS("http://www.w3.org/2000/svg", name);
      for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
      if (text) element.textContent = text;
      return element;
    }

    function drawHistogram(result, relative, svg = document.getElementById("histogram")) {
      svg.replaceChildren();
      const edges = result.histogram_edges;
      const counts = result.histogram_frequencies;
      if (!result.n || !counts.length || edges.length < 2) {
        svg.append(svgElement("text", { x: 380, y: 180, "text-anchor": "middle", fill: "#5f6780", "font-size": 16 }, "有効な数値データがありません"));
        return;
      }

      const width = 760, height = 360;
      const margin = { left: 66, right: 22, top: 22, bottom: 56 };
      const plotWidth = width - margin.left - margin.right;
      const plotHeight = height - margin.top - margin.bottom;
      const plotted = relative ? counts.map(count => count / result.n * 100) : counts;
      const maxValue = Math.max(...plotted);
      const yMax = relative ? Math.max(1, Math.ceil(maxValue / 4) * 4) : Math.max(4, Math.ceil(maxValue / 4) * 4);
      const yLabel = relative ? "相対度数（%）" : "度数";

      for (let tick = 0; tick <= 4; tick++) {
        const value = yMax * tick / 4;
        const y = margin.top + plotHeight - plotHeight * tick / 4;
        svg.append(svgElement("line", { x1: margin.left, y1: y, x2: width - margin.right, y2: y, stroke: "#e1e5f0", "stroke-width": 1 }));
        svg.append(svgElement("text", { x: margin.left - 9, y: y + 4, "text-anchor": "end", fill: "#5f6780", "font-size": 11 }, relative ? value.toFixed(1) : String(Math.round(value))));
      }
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top + plotHeight, x2: width - margin.right, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("text", { x: 18, y: margin.top + plotHeight / 2, transform: `rotate(-90 18 ${margin.top + plotHeight / 2})`, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, yLabel));

      const unitWidth = plotWidth / counts.length;
      const gap = Math.min(3, unitWidth * 0.15);
      counts.forEach((count, index) => {
        const barHeight = plotHeight * plotted[index] / yMax;
        const rect = svgElement("rect", {
          x: margin.left + index * unitWidth + gap / 2,
          y: margin.top + plotHeight - barHeight,
          width: Math.max(0, unitWidth - gap),
          height: barHeight,
          fill: "#4f75ad"
        });
        const pct = (count / result.n * 100).toFixed(2);
        rect.append(svgElement("title", {}, `${formatNumber(edges[index])} ～ ${formatNumber(edges[index + 1])}: ${count}件（${pct}%）`));
        svg.append(rect);
      });
      svg.append(svgElement("text", { x: margin.left, y: height - 20, "text-anchor": "start", fill: "#5f6780", "font-size": 11 }, formatNumber(edges[0])));
      svg.append(svgElement("text", { x: width - margin.right, y: height - 20, "text-anchor": "end", fill: "#5f6780", "font-size": 11 }, formatNumber(edges[edges.length - 1])));
      svg.append(svgElement("text", { x: margin.left + plotWidth / 2, y: height - 3, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, "値の範囲"));
    }

    for (const id of ["correlation-all", "correlation-none"]) {
      byId(id).addEventListener("click", () => {
        for (const input of byId("numeric-predictor-options").querySelectorAll("input")) {
          input.checked = id === "correlation-all";
        }
        updatePredictorHint();
        resetMethodResults();
      });
    }
    byId("correlation-color").addEventListener("change", event => {
      byId("correlation-table").classList.toggle("plain", !event.target.checked);
      byId("correlation-key").hidden = !event.target.checked;
    });
    byId("correlation-method").addEventListener("change", () => {
      if (!byId("correlation-panel").hidden || byId("correlation-panel").hasAttribute("aria-busy")) runCorrelation();
      else resetMethodResults();
    });

    async function runCorrelation() {
      byId("correlation-panel").setAttribute("aria-busy", "true");
      const request = ++correlationRequest;
      const method = byId("correlation-method").value;
      const names = getSelectedPredictorNames();
      const table = byId("correlation-table");
      const previous = !byId("correlation-panel").hidden && table.querySelector('[aria-pressed="true"]')?.dataset.pair;
      const guide = byId("method-guide");
      guide.hidden = false;
      guide.textContent = "相関行列を計算しています…";
      byId("correlation-panel").hidden = true;
      try {
        const result = await callCore("correlationMatrix", names, method);
        if (request !== correlationRequest) return;
        const spearman = method === "spearman";
        byId("correlation-title").textContent = spearman ? "Spearmanの順位相関行列" : "Pearsonの相関行列";
        table.replaceChildren();
        const header = table.createTHead().insertRow();
        for (const name of ["変数", ...names]) {
          const th = document.createElement("th");
          th.scope = "col";
          th.textContent = name;
          header.append(th);
        }
        const body = table.createTBody();
        let initial;
        for (const [i, values] of result.matrix.entries()) {
          const row = body.insertRow();
          const th = document.createElement("th");
          th.scope = "row";
          th.textContent = names[i];
          row.append(th);
          for (const [j, { coefficient: r, n }] of values.entries()) {
            const cell = row.insertCell();
            const item = document.createElement(i === j ? "span" : "button");
            const value = r === null ? "—" : r.toFixed(3);
            item.textContent = value;
            const count = document.createElement("small");
            count.textContent = "n = " + n;
            item.append(count);
            cell.append(item);
            if (i === j) continue;
            item.type = "button";
            item.dataset.pair = JSON.stringify([names[i], names[j]]);
            item.setAttribute("aria-pressed", "false");
            item.setAttribute("aria-label", names[i] + " と " + names[j] + " の相関 " + value + "、有効 " + n + " 件");
            if (r !== null) {
              const color = r < 0 ? [194, 65, 12] : [29, 78, 216];
              const rgb = color.map(c => Math.round(255 + (c - 255) * Math.abs(r)));
              const [red, green, blue] = rgb.map(c => ((c / 255 + 0.055) / 1.055) ** 2.4);
              const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
              item.style.setProperty("--heat", "rgb(" + rgb.join(",") + ")");
              item.style.setProperty("--heat-ink", luminance > 0.18 ? "black" : "white");
            }
            item.addEventListener("click", () => showCorrelationPair(item, result, i, j));
            if (!initial || previous === item.dataset.pair) initial = item;
          }
        }
        guide.hidden = true;
        byId("correlation-panel").hidden = false;
        byId("correlation-panel").removeAttribute("aria-busy");
        initial.click();
      } catch (error) {
        if (request === correlationRequest) {
          byId("correlation-panel").removeAttribute("aria-busy");
          guide.textContent = error.message;
        }
      }
    }

    async function showCorrelationPair(item, result, i, j) {
      const request = ++correlationRequest;
      byId("correlation-table").querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      item.setAttribute("aria-pressed", "true");
      const y = result.names[i], x = result.names[j];
      const { coefficient: r, n } = result.matrix[i][j];
      const spearman = result.method === "spearman";
      const label = spearman ? "Spearman ρ" : "Pearson r";
      byId("correlation-pair").textContent = y + " × " + x;
      const reading = byId("correlation-reading");
      const text = r === null ? (n < 2 ? "有効なペアが足りません。" : "値にばらつきがないため計算できません。") :
        label + " = " + formatNumber(r) + "　" + (Math.abs(r) < 0.0005 ? "係数はほぼ0です。" :
          (r > 0 ? "正" : "負") + "の相関です。");
      reading.textContent = text + "　有効 " + n + " 件・除外 " + (result.total - n) + " 件。" +
        (spearman ? " 同じ値には平均順位を使います。" : "") +
        (n === 2 ? " 2点だけでは関係の強さを判断できません。" : "");
      const plot = byId("correlation-plot");
      plot.replaceChildren();
      try {
        const points = await callCore("correlationPoints", y, x);
        if (request !== correlationRequest) return;
        drawScatterplot(points, y, x, plot);
        if (n > 3000) reading.textContent += " 散布図は一部の点を表示しています。";
      } catch (error) {
        if (request === correlationRequest) reading.textContent = error.message;
      }
    }

    function drawScatterplot(result, targetName, predictorName, svg = byId("scatterplot")) {
      const regression = svg.id === "scatterplot";
      svg.replaceChildren();
      const xs = result.points_x || [];
      const ys = result.points_y || [];
      if (!xs.length) {
        svg.append(svgElement("text", { x: 380, y: 205, "text-anchor": "middle", fill: "#5f6780", "font-size": 16 }, "有効なデータペアがありません"));
        return;
      }

      const width = 760, height = 420;
      const margin = { left: 76, right: 24, top: 28, bottom: 68 };
      const plotWidth = width - margin.left - margin.right;
      const plotHeight = height - margin.top - margin.bottom;
      const paddedRange = values => {
        let min = Infinity, max = -Infinity;
        for (const value of values) { if (value < min) min = value; if (value > max) max = value; }
        if (min === max) {
          const padding = Math.abs(min) * 0.05 || 1;
          min -= padding; max += padding;
        } else {
          const padding = (max - min) * 0.05;
          min -= padding; max += padding;
        }
        return [min, max];
      };
      const [xMin, xMax] = paddedRange(xs);
      const [yMin, yMax] = result.probability ? [0, 1] : paddedRange(ys);
      const xPos = value => margin.left + (value - xMin) / (xMax - xMin) * plotWidth;
      const yPos = value => margin.top + plotHeight - (value - yMin) / (yMax - yMin) * plotHeight;

      for (let tick = 0; tick <= 4; tick++) {
        const xValue = xMin + (xMax - xMin) * tick / 4;
        const x = margin.left + plotWidth * tick / 4;
        svg.append(svgElement("line", { x1: x, y1: margin.top, x2: x, y2: margin.top + plotHeight, stroke: "#e1e5f0" }));
        svg.append(svgElement("text", { x, y: margin.top + plotHeight + 18, "text-anchor": "middle", fill: "#5f6780", "font-size": 11 }, formatNumber(xValue)));
        const yValue = yMin + (yMax - yMin) * tick / 4;
        const y = margin.top + plotHeight - plotHeight * tick / 4;
        svg.append(svgElement("line", { x1: margin.left, y1: y, x2: margin.left + plotWidth, y2: y, stroke: "#e1e5f0" }));
        svg.append(svgElement("text", { x: margin.left - 9, y: y + 4, "text-anchor": "end", fill: "#5f6780", "font-size": 11 }, formatNumber(yValue)));
      }
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotHeight, stroke: "#5f6780" }));
      svg.append(svgElement("line", { x1: margin.left, y1: margin.top + plotHeight, x2: margin.left + plotWidth, y2: margin.top + plotHeight, stroke: "#5f6780" }));

      if (result.probability) {
        const points = Array.from({ length: 121 }, (_, i) => {
          const x = xMin + (xMax - xMin) * i / 120;
          return xPos(x) + "," + yPos(result.probability(x));
        });
        svg.append(svgElement("polyline", { points: points.join(" "), stroke: "#008579", fill: "none", "stroke-width": 3 }));
        const marker = svgElement("circle", { r: 6, fill: "#c75109", stroke: "white", "stroke-width": 2 });
        svg.append(marker);
        const slider = byId("probability-x");
        const [min, max] = result.domain;
        slider.value = "50";
        slider.oninput = () => {
          const x = min + (max - min) * Number(slider.value) / 100;
          const probability = result.probability(x);
          marker.setAttribute("cx", xPos(x));
          marker.setAttribute("cy", yPos(probability));
          byId("probability-value").textContent = predictorName + " " + formatNumber(x) + "　推定確率 " + (100 * probability).toFixed(1) + "%";
        };
        slider.oninput();
      }
      if (regression && result.line_x.length === 2 && result.line_y.length === 2) {
        svg.append(svgElement("line", { x1: xPos(result.line_x[0]), y1: yPos(result.line_y[0]), x2: xPos(result.line_x[1]), y2: yPos(result.line_y[1]), stroke: "#008579", "stroke-width": 2.5 }));
        svg.append(svgElement("line", { x1: width - 150, y1: 16, x2: width - 126, y2: 16, stroke: "#008579", "stroke-width": 2.5 }));
        svg.append(svgElement("text", { x: width - 120, y: 20, fill: "#4e5870", "font-size": 11 }, "回帰直線"));
      }
      const pointStep = Math.max(1, Math.ceil(xs.length / 3000));
      xs.forEach((x, index) => {
        if (index % pointStep !== 0) return;
        const point = svgElement("circle", { cx: xPos(x), cy: yPos(ys[index]), r: 4, fill: "#4f75ad", opacity: .85 });
        point.append(svgElement("title", {}, `${predictorName}: ${formatNumber(x)} / ${targetName}: ${formatNumber(ys[index])}`));
        svg.append(point);
      });
      svg.append(svgElement("text", { x: margin.left + plotWidth / 2, y: height - 12, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, !regression ? predictorName : `説明変数: ${predictorName}`));
      svg.append(svgElement("text", { x: 18, y: margin.top + plotHeight / 2, transform: `rotate(-90 18 ${margin.top + plotHeight / 2})`, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, !regression ? targetName : `目的変数: ${targetName}`));
    }

    let analysisRequest = 0;
    async function updateAnalysis() {
      const variable = document.getElementById("target-variable").value;
      if (!variable) return;
      const request = ++analysisRequest;
      document.getElementById("analysis-warning").textContent = "統計量とヒストグラムを計算しています…";
      const bins = Number(document.getElementById("bin-count").value);
      const relative = document.getElementById("relative-frequency").checked;
      try {
        const result = await callCore("univariate", variable, bins);
        if (request !== analysisRequest) return;
        const modes = result.mode_values.length ? result.mode_values.map(formatNumber).join("、") : "—";
        const modeText = result.mode_values.length > 1 ? `${modes}（同率）` : modes;
        const rows = [
          ["データ数（有効）", result.n], ["欠損数", result.missing_count], ["平均値", result.mean], ["中央値", result.median],
          ["最頻値", modeText], ["最小値", result.minimum], ["最大値", result.maximum], ["第1四分位数（Q1）", result.q1],
          ["第3四分位数（Q3）", result.q3], ["四分位範囲（IQR）", result.iqr], ["分散（標本）", result.variance],
          ["標準偏差（標本）", result.standard_deviation], ["変動係数", result.coefficient_of_variation === null ? null : `${formatNumber(result.coefficient_of_variation)}%`]
        ];
        const table = document.getElementById("statistics-rows"); table.replaceChildren();
        for (const [label, value] of rows) {
          const row = document.createElement("tr");
          const heading = document.createElement("th"); heading.textContent = label; row.append(heading);
          const cell = document.createElement("td"); cell.textContent = typeof value === "number" ? formatNumber(value) : (value ?? "—"); row.append(cell);
          table.append(row);
        }
        const missingPercent = result.row_count ? result.missing_count / result.row_count * 100 : 0;
        let missingText = `欠損: ${result.missing_count.toLocaleString("ja-JP")} / ${result.row_count.toLocaleString("ja-JP")} 件（${missingPercent.toFixed(1)}%）。分析では欠損値を除外しています。`;
        if (result.non_finite_count) missingText += ` 無限値など有限でない値 ${result.non_finite_count} 件も分析から除外しました。`;
        document.getElementById("missing-info").textContent = missingText;
        document.getElementById("analysis-warning").textContent = result.warning || "";
        drawHistogram(result, relative);
      } catch (error) {
        if (request === analysisRequest) document.getElementById("analysis-warning").textContent = error.message || "分析を実行できませんでした。";
      }
    }

    let relationshipRequest = 0;
    function drawEffectPlot(terms, odds = false) {
      const chart = byId(odds ? "odds-plot" : "beta-plot");
      chart.replaceChildren();
      const reference = odds ? 1 : 0;
      const transform = odds ? Math.log : x => x;
      const items = terms.slice(1).map(term => {
        const values = odds ? [term.low,term.odds,term.high] :
          [term.standardized_low,term.standardized_coefficient,term.standardized_high];
        return {term,values,valid:values.every(v => Number.isFinite(v) && (!odds || v > 0))};
      });
      const valid = items.filter(item => item.valid);
      if (!valid.length) {
        chart.textContent = odds ? "オッズ比の95%信頼区間を有限の正の値で表示できません。" :
          "目的変数にばらつきがない場合など、標準化回帰係数を求められないときは図を表示できません。";
        return;
      }
      const extent = Math.max(...valid.flatMap(item => item.values.map(v => Math.abs(transform(v)))));
      // Equal distances around the null value, in linear or log space.
      const unit = 10 ** Math.floor(Math.log10((extent || 1)/2));
      const step = odds ? Math.log([1.01,1.05,1.1,1.25,1.5,2,3,4,5,10].find(n => 2*Math.log(n) >= extent) ||
        10 ** Math.ceil(extent / (2*Math.LN10))) :
        ([1,1.5,2,2.5,3,4,5,6,8,10].find(n => 2*n*unit >= extent) || 10)*unit;
      const position = v => (50 + 23 * (transform(v)/step)) + "%";
      const number = v => v !== 0 && (Math.abs(v)<0.001 || Math.abs(v)>=10000)
        ? v.toExponential(2) : String(Number(v.toPrecision(4)));
      function node(tag,cls,text) {
        const el = document.createElement(tag);
        el.className = cls;
        if (text !== undefined) el.textContent = text;
        return el;
      }
      const guide = node("div","effect-guide");
      guide.append(node("span","negative",odds ? "← オッズ減少" : "← 負の関係"),
        node("strong","","基準 "+reference),node("span","positive",odds ? "オッズ増加 →" : "正の関係 →"));
      chart.append(guide);
      const head = node("div","effect-row effect-head");
      const ticks = node("div","effect-ticks");
      for(let i=-2;i<=2;i++) {
        const v = odds ? Math.exp(i*step) : i*step;
        const tick = node("span","",odds && (!Number.isFinite(v) || !v) ? "10^"+Math.round(i*step/Math.LN10) : number(v));
        tick.style.left = (50+23*i)+"%";
        ticks.append(tick);
      }
      head.append(node("span","","説明変数"),ticks,node("span","",(odds?"オッズ比":"β")+" ［95%信頼区間］"));
      chart.append(head);
      for(const {term,values,valid} of items) {
        const [lo,value,hi] = values;
        const direction = !valid || (lo <= reference && hi >= reference) ? "neutral" :
          value > reference ? "positive" : "negative";
        const row = node("div","effect-row "+direction);
        const label = node("strong","effect-label",term.label);
        if(term.kind !== "量的変数") label.append(node("small","",term.kind));
        const track = node("div","effect-track");
        track.setAttribute("aria-hidden","true");
        const estimate = node("div","effect-number","算出不可");
        if(valid) {
          const interval = node("i","effect-interval");
          interval.style.left = position(lo);
          interval.style.right = "calc(100% - "+position(hi)+")";
          const point = node("i","effect-point");
          point.style.left = position(value);
          track.append(interval,point);
          estimate.replaceChildren(node("strong","",number(value)),
            node("span",""," ［"+number(lo)+", "+number(hi)+"］"));
          row.title = term.label+"　"+values.map(formatNumber).join(" / ");
        }
        row.append(label,track,estimate);
        chart.append(row);
      }
      chart.append(node("p","small muted","● 推定値　├─┤ 95%信頼区間　灰色は区間に基準の"+reference+"を含む項目です。切片は除いています。"));
    }
    function equation(terms) {
      return terms.map(({ coefficient, label }, i) => i === 0 ? formatNumber(coefficient) :
        (coefficient < 0 ? " − " : " + ") + formatNumber(Math.abs(coefficient)) + " × [" + label + "]").join("");
    }

    async function runLogistic() {
      const request = ++relationshipRequest;
      const predictors = getSelectedPredictorNames();
      const status = byId("logistic-status");
      byId("logistic-panel").hidden = false;
      byId("logistic-results").hidden = true;
      status.textContent = "回帰係数を推定しています…";
      try {
        const result = await callCore("logisticRegression", byId("logistic-target").value, predictors, byId("logistic-event").value);
        if (request !== relationshipRequest) return;
        const { coefficients, event, reference, count, n, plot } = result;
        byId("odds-guide").textContent = "ほかの条件が同じとき、量的変数が1増えた場合や基準カテゴリーと比べた場合に、「"+event+"」のオッズが何倍になるかを示します。";
        drawEffectPlot(coefficients,true);
        const pText = p => p < 0.001 ? "< 0.001" : formatNumber(p);
        status.textContent = result.target + "　1＝" + event + "（" + count + "件）　0＝" + reference + "（" +
          (n - count) + "件）　除外 " + result.excluded + " 件。" + result.warning;
        byId("logistic-equation").textContent = "log(p / (1 − p)) = " + equation(coefficients);
        const readings = byId("odds-reading");
        readings.replaceChildren();
        renderPreviewRows("logistic-rows", coefficients.map((term, i) => {
          if (i) {
            const item = document.createElement("li");
            const change = term.kind === "量的変数" ? term.label + "が1増えると" : term.label + "を基準の「" + term.reference + "」と比べると";
            item.textContent = change + "、「" + event + "」の推定オッズは" + formatNumber(term.odds) + "倍です。";
            readings.append(item);
          }
          return [term.label, i ? formatNumber(term.odds) : "—", i ? "[" + formatNumber(term.low) + ", " + formatNumber(term.high) + "]" : "—",
            formatNumber(term.coefficient), formatNumber(term.se), formatNumber(term.z), pText(term.p_value), term.kind];
        }));
        renderPreviewRows("logistic-summary", [["有効件数", n], ["対数尤度", formatNumber(result.ll)], ["AIC", formatNumber(result.aic)],
          ["McFaddenの擬似R²", formatNumber(result.pseudo_r2)], ["尤度比 χ²", formatNumber(result.lr)], ["自由度", result.df], ["尤度比検定のp値", pText(result.lr_p)]]);
        byId("probability-panel").hidden = !plot;
        if (plot) {
          plot.domain = plot.points_x.reduce(([lo, hi], v) => [Math.min(lo, v), Math.max(hi, v)], [Infinity, -Infinity]);
          plot.probability = x => 1 / (1 + Math.exp(-(coefficients[0].coefficient + coefficients[1].coefficient * x)));
          byId("probability-label").textContent = predictors[0] + "を動かして「" + event + "」の確率を確認";
          drawScatterplot(plot, event + "の確率", predictors[0], byId("probability-plot"));
        }
        byId("logistic-results").hidden = false;
      } catch (error) {
        if (request === relationshipRequest) status.textContent = error.message;
      }
    }

    function renderRegressionResult(result, simpleResult = null) {
      byId("relationship-title").textContent = simpleResult ? "単回帰分析" : result.predictors.length > 1 ? "重回帰分析" : "線形回帰分析（質的変数）";
      if (result.model_available) {
        drawEffectPlot(result.coefficient_rows);
        byId("beta-panel").hidden = false;
        byId("linear-equation").textContent = result.target + " の推定値 = " + equation(result.coefficient_rows);
        const term = result.coefficient_rows[1];
        byId("linear-reading").textContent = (result.coefficient_rows.length > 2 ? "ほかの条件が同じとき、" : "") +
          (term.kind === "量的変数" ? term.label + "が1増えた場合の" : term.label + "と基準カテゴリーの間の") +
          result.target + "の推定差は " + formatNumber(term.coefficient) + " です。係数だけで因果関係は判断できません。";
      }
      const rows = [
        ["有効サンプル数", result.n], ["除外行数", result.excluded_count],
        ["決定係数 R²", result.r_squared], ["自由度調整済み R²", result.adjusted_r_squared],
        ["F統計量", result.f_statistic], ["F統計量のp値", result.f_p_value],
      ];
      if (simpleResult) rows.push(["相関係数（Pearson）", simpleResult.correlation]);
      const table = document.getElementById("relationship-results");
      table.replaceChildren();
      for (const [label, value] of rows) {
        const row = document.createElement("tr");
        const heading = document.createElement("th"); heading.textContent = label; row.append(heading);
        const cell = document.createElement("td");
        cell.textContent = typeof value !== "number" ? "—" : (label.toLowerCase().includes("p値") && value < 0.001 ? "< 0.001" : formatNumber(value));
        if (typeof value === "number" && label.toLowerCase().includes("p値")) cell.title = value.toExponential(8);
        row.append(cell); table.append(row);
      }
      const coefficientBody = document.getElementById("regression-coefficient-rows");
      coefficientBody.replaceChildren();
      const highVifTerms = [];
      for (const term of result.coefficient_rows || []) {
        const row = document.createElement("tr");
        const interval = term.ci_lower === null ? "—" : `[${formatNumber(term.ci_lower)}, ${formatNumber(term.ci_upper)}]`;
        const values = [term.label, term.kind, term.coefficient, term.standardized_coefficient, term.standard_error, term.t_value, term.p_value, interval, term.vif];
        // Allow for floating-point error when the computed VIF is exactly 10.
        if (term.vif >= 10 - 1e-12) highVifTerms.push(`${term.label}（${formatNumber(term.vif)}）`);
        values.forEach((value, index) => {
          const cell = document.createElement(index < 2 ? "th" : "td");
          if (index < 2 || index === 7) cell.textContent = String(value);
          else if (typeof value !== "number") cell.textContent = "—";
          else if (index === 6) cell.textContent = value < 0.001 ? "< 0.001" : value.toFixed(4);
          else cell.textContent = formatNumber(value);
          if (index === 6 && typeof value === "number") cell.title = value.toExponential(8);
          row.append(cell);
        });
        coefficientBody.append(row);
      }
      document.getElementById("regression-vif-alert").textContent = highVifTerms.length
        ? `VIFが10以上の項目があります。多重共線性により回帰係数の推定が不安定な可能性があります。対象項目：${highVifTerms.join("、")}`
        : "";
      document.getElementById("relationship-warning").textContent = [result.warning, simpleResult?.warning].filter(Boolean).join(" ");
    }

    async function updateRelationshipAnalysis() {
      const targetName = document.getElementById("target-variable").value;
      const predictorNames = getSelectedPredictorNames();
      const selectedVariables = predictorNames.map(name => variableMetadata.find(variable => variable.name === name)).filter(Boolean);
      const relationshipPanel = document.getElementById("relationship-panel");
      const categoricalPanel = document.getElementById("categorical-analysis-panel");
      const scatterPanel = document.getElementById("scatterplot-panel");
      const categoryOnly = predictorNames.length === 1 && selectedVariables[0]?.type === "category";
      const simpleNumeric = predictorNames.length === 1 && selectedVariables[0]?.type === "numeric";
      const request = ++relationshipRequest;
      document.getElementById("regression-vif-alert").textContent = "";
      if (!targetName || predictorNames.length === 0) {
        relationshipRequest++;
        categoricalRequest++;
        relationshipPanel.hidden = true;
        categoricalPanel.hidden = true;
        scatterPanel.hidden = true;
        document.getElementById("relationship-warning").textContent = "";
        return;
      }
      if (!categoryOnly) categoricalRequest++;
      categoricalPanel.hidden = !categoryOnly;
      scatterPanel.hidden = !simpleNumeric;
      relationshipPanel.hidden = false;
      byId("beta-panel").hidden = true;
      byId("linear-equation").textContent = "";
      byId("linear-reading").textContent = "";
      document.getElementById("regression-description").textContent = simpleNumeric
        ? "単一の量的説明変数による単回帰分析です。散布図・Pearson相関とOLSの回帰結果を表示します。"
        : (categoryOnly
          ? "質的変数は先頭カテゴリを基準としたk−1個のダミー変数に変換してOLSを行います。カテゴリ別集計も併せて表示します。"
          : "選択した量的変数と質的変数を用い、切片を含むOLSで重回帰分析します。質的変数は先頭カテゴリを基準としたk−1個のダミー変数に変換します。");
      const requestId = request;
      document.getElementById("relationship-warning").textContent = "OLSを計算しています…";
      try {
        const result = await callCore("multipleRegression", targetName, predictorNames);
        if (requestId !== relationshipRequest) return;
        let simpleResult = null;
        if (simpleNumeric) {
          simpleResult = await callCore("bivariate", targetName, predictorNames[0]);
          if (requestId !== relationshipRequest) return;
          drawScatterplot(simpleResult, targetName, predictorNames[0]);
        }
        renderRegressionResult(result, simpleResult);
        if (categoryOnly) await updateCategoricalAnalysis(targetName, predictorNames[0]);
      } catch (error) {
        if (requestId === relationshipRequest) {
          document.getElementById("relationship-warning").textContent = error.message || "回帰分析を実行できませんでした。";
          document.getElementById("relationship-results").replaceChildren();
          document.getElementById("regression-coefficient-rows").replaceChildren();
          if (categoryOnly) await updateCategoricalAnalysis(targetName, predictorNames[0]);
        }
      }
    }

    let categoricalRequest = 0;
    let lastCategoricalResult = null;
    function renderCategoryTable(groups) {
      const body = document.getElementById("category-summary-rows");
      body.replaceChildren();
      for (const group of groups) {
        const row = document.createElement("tr");
        const values = [group.category, group.n, group.sum, group.mean, group.median, group.standard_deviation, group.minimum, group.maximum];
        values.forEach((value, index) => {
          const cell = document.createElement(index === 0 ? "th" : "td");
          cell.textContent = index === 0 ? String(value) : (typeof value === "number" ? formatNumber(value) : "—");
          row.append(cell);
        });
        body.append(row);
      }
    }

    function renderWelchResult(result) {
      const groupBody = document.getElementById("welch-group-rows");
      groupBody.replaceChildren();
      for (const group of result.groups) {
        const row = document.createElement("tr");
        const values = [group.category, group.n, group.mean, group.standard_deviation, group.variance, group.standard_error, group.minimum, group.maximum];
        values.forEach((value, index) => {
          const cell = document.createElement(index === 0 ? "th" : "td");
          cell.textContent = index === 0 ? String(value) : (typeof value === "number" ? formatNumber(value) : "—");
          row.append(cell);
        });
        groupBody.append(row);
      }
      const resultBody = document.getElementById("welch-result-row");
      resultBody.replaceChildren();
      const row = document.createElement("tr");
      const decision = result.significant === null ? "検定できません" : (result.significant ? "有意差あり（p < 0.05）" : "有意差なし（p ≥ 0.05）");
      const values = [result.f_statistic, result.df_num, result.df_den, result.p_value, decision];
      values.forEach((value, index) => {
        const cell = document.createElement("td");
        cell.textContent = index === 4 ? value : (typeof value === "number" ? (index === 3 && value < 0.001 ? value.toExponential(3) : formatNumber(value)) : "—");
        row.append(cell);
      });
      resultBody.append(row);
      document.getElementById("welch-warning").textContent = result.warning || "";
    }

    function drawDifferenceIntervals(id, comparisons, simultaneous) {
      const root = byId(id);
      root.replaceChildren();
      const rows = comparisons.filter(c => Number.isFinite(c.ci_lower) && Number.isFinite(c.ci_upper));
      if (!rows.length) return;
      const note = document.createElement("p");
      note.className = "small muted";
      note.textContent = "点は平均差（左の群 − 右の群）、横線は95%" + (simultaneous ? "同時" : "") +
        "信頼区間です。中央の縦線は差が0の位置です。";
      root.append(note);
      const extent = rows.reduce((max, c) => Math.max(max, Math.abs(c.ci_lower), Math.abs(c.ci_upper)), 0) || 1;
      const position = x => (50 + 47 * (x / extent)) + "%";
      for (const c of rows) {
        const row = document.createElement("div");
        row.className = "difference-row";
        const label = document.createElement("span");
        label.textContent = c.group1 + " − " + c.group2;
        const track = document.createElement("div");
        track.className = "difference-track";
        const interval = document.createElement("span");
        interval.style.left = position(c.ci_lower);
        interval.style.right = position(-c.ci_upper);
        const dot = document.createElement("i");
        dot.style.left = position(c.mean_difference);
        track.append(interval, dot);
        const value = document.createElement("span");
        value.textContent = formatNumber(c.mean_difference) + " [" + formatNumber(c.ci_lower) + ", " + formatNumber(c.ci_upper) + "]";
        row.append(label, track, value);
        root.append(row);
      }
    }

    function renderTTest(result) {
      const summary = byId("comparison-summary");
      byId("t-rows").replaceChildren();
      drawDifferenceIntervals("t-interval", [result], false);
      if (result.significant === null) {
        summary.textContent = "検定できません。";
        return;
      }
      const p = result.p_value < 0.001 ? "< 0.001" : formatNumber(result.p_value);
      summary.textContent = result.group1 + " − " + result.group2 + " の平均差は " +
        formatNumber(result.mean_difference) + " です。5%水準で" +
        (result.significant ? "有意な差があります。" : "有意な差は確認できません。");
      renderPreviewRows("t-rows", [[...[result.mean_difference, result.standard_error, result.t_value, result.df].map(formatNumber),
        p, "[" + formatNumber(result.ci_lower) + ", " + formatNumber(result.ci_upper) + "]", formatNumber(result.cohen_d)]]);
    }

    function renderGamesHowell(result) {
      drawDifferenceIntervals("pair-intervals", result.comparisons, true);
      const status = document.getElementById("games-howell-status");
      const tableWrap = document.getElementById("games-howell-table-wrap");
      const body = document.getElementById("games-howell-rows");
      body.replaceChildren();
      tableWrap.hidden = result.skipped;
      if (result.skipped) {
        status.textContent = result.warning;
        return;
      }
      for (const comparison of result.comparisons) {
        const row = document.createElement("tr");
        row.classList.toggle("significant", comparison.significant === true);
        const pText = comparison.p_adjusted === null ? "—" : (comparison.p_adjusted < 0.001 ? "< 0.001" : comparison.p_adjusted.toFixed(4));
        const confidenceInterval = comparison.ci_lower === null ? "—" : `[${formatNumber(comparison.ci_lower)}, ${formatNumber(comparison.ci_upper)}]`;
        const significant = comparison.significant === null ? "計算不可" : (comparison.significant ? "有意差あり" : "有意差なし");
        const values = [
          comparison.group1, comparison.group2, comparison.n1, comparison.n2,
          comparison.mean_difference, comparison.statistic, comparison.df,
          pText, confidenceInterval, significant,
        ];
        values.forEach((value, index) => {
          const cell = document.createElement("td");
          if (index === 0 || index === 1 || index === 7 || index === 8 || index === 9) cell.textContent = String(value);
          else cell.textContent = typeof value === "number" ? formatNumber(value) : "—";
          if (index === 7 && comparison.p_adjusted !== null) cell.title = comparison.p_adjusted.toExponential(8);
          row.append(cell);
        });
        body.append(row);
      }
      const significant = result.comparisons.filter(c => c.significant);
      status.textContent = "全" + result.comparisons.length + "ペア中、調整後の5%水準で有意な差があるのは" +
        significant.length + "ペアです。" + (result.warning || "");
    }

    function setCategoryChartSize(svg, width, height, label) {
      svg.replaceChildren();
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      svg.setAttribute("width", width);
      svg.setAttribute("height", height);
      svg.setAttribute("aria-label", label);
    }

    function drawCategoryBarChart(result, statistic) {
      const svg = document.getElementById("category-chart");
      const groups = result.groups;
      const width = Math.max(760, groups.length * 112 + 125);
      const height = 420;
      setCategoryChartSize(svg, width, height, `カテゴリ別${statistic === "mean" ? "平均値" : "合計値"}の棒グラフ`);
      const values = groups.map(group => group[statistic]).filter(value => typeof value === "number" && Number.isFinite(value));
      if (!values.length) {
        svg.append(svgElement("text", { x: width / 2, y: 200, "text-anchor": "middle", fill: "#5f6780", "font-size": 16 }, "表示できる数値データがありません"));
        return;
      }
      let dataMin = 0, dataMax = 0;
      for (const value of values) { dataMin = Math.min(dataMin, value); dataMax = Math.max(dataMax, value); }
      const pad = (dataMax - dataMin) * .06 || 1;
      const yMin = dataMin < 0 ? dataMin - pad : 0;
      const yMax = dataMax > 0 ? dataMax + pad : 1;
      const margin = { left: 72, right: 24, top: 35, bottom: 132 };
      const plotWidth = width - margin.left - margin.right;
      const plotHeight = height - margin.top - margin.bottom;
      const yPos = value => margin.top + (yMax - value) / (yMax - yMin) * plotHeight;
      const baseline = yPos(0);
      for (let tick = 0; tick <= 4; tick++) {
        const value = yMin + (yMax - yMin) * tick / 4;
        const y = yPos(value);
        svg.append(svgElement("line", { x1: margin.left, y1: y, x2: width - margin.right, y2: y, stroke: value === 0 ? "#5f6780" : "#e1e5f0" }));
        svg.append(svgElement("text", { x: margin.left - 8, y: y + 4, "text-anchor": "end", fill: "#5f6780", "font-size": 11 }, formatNumber(value)));
      }
      const unit = plotWidth / groups.length;
      groups.forEach((group, index) => {
        const value = group[statistic];
        const x = margin.left + index * unit + unit * .2;
        const barWidth = unit * .6;
        if (typeof value === "number" && Number.isFinite(value)) {
          const valueY = yPos(value);
          const rect = svgElement("rect", { x, y: Math.min(valueY, baseline), width: barWidth, height: Math.max(1, Math.abs(baseline - valueY)), fill: "#4f75ad" });
          rect.append(svgElement("title", {}, `${group.category}: ${formatNumber(value)}（度数 ${group.n}）`));
          svg.append(rect);
          svg.append(svgElement("text", { x: x + barWidth / 2, y: value >= 0 ? valueY - 6 : valueY + 15, "text-anchor": "middle", fill: "#1c2339", "font-size": 11 }, formatNumber(value)));
        }
        const label = Array.from(group.category);
        const shortLabel = label.length > 18 ? label.slice(0, 17).join("") + "…" : group.category;
        const text = svgElement("text", { x: x + barWidth / 2, y: height - margin.bottom + 18, transform: `rotate(-42 ${x + barWidth / 2} ${height - margin.bottom + 18})`, "text-anchor": "end", fill: "#4e5870", "font-size": 11 }, shortLabel);
        text.append(svgElement("title", {}, group.category));
        svg.append(text);
      });
      svg.append(svgElement("text", { x: 18, y: margin.top + plotHeight / 2, transform: `rotate(-90 18 ${margin.top + plotHeight / 2})`, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, statistic === "mean" ? "平均値" : "合計値"));
    }

    function drawCategoryBoxPlot(result) {
      const svg = document.getElementById("category-chart");
      const groups = result.groups;
      const width = 940;
      const rowHeight = 48;
      const height = Math.max(360, groups.length * rowHeight + 100);
      setCategoryChartSize(svg, width, height, "カテゴリ別の箱ひげ図。中央値、第1・第3四分位数、ひげ、外れ値を表示");
      const populated = groups.filter(group => group.n > 0);
      if (!populated.length) {
        svg.append(svgElement("text", { x: width / 2, y: 180, "text-anchor": "middle", fill: "#5f6780", "font-size": 16 }, "表示できる数値データがありません"));
        return;
      }
      let dataMin = Infinity, dataMax = -Infinity;
      for (const group of populated) {
        dataMin = Math.min(dataMin, group.minimum);
        dataMax = Math.max(dataMax, group.maximum);
      }
      const pad = dataMax === dataMin ? (Math.abs(dataMin) * .05 || 1) : (dataMax - dataMin) * .06;
      const xMin = dataMin - pad, xMax = dataMax + pad;
      const margin = { left: 180, right: 30, top: 52, bottom: 48 };
      const plotWidth = width - margin.left - margin.right;
      const xPos = value => margin.left + (value - xMin) / (xMax - xMin) * plotWidth;
      for (let tick = 0; tick <= 4; tick++) {
        const value = xMin + (xMax - xMin) * tick / 4;
        const x = margin.left + plotWidth * tick / 4;
        svg.append(svgElement("line", { x1: x, y1: margin.top, x2: x, y2: height - margin.bottom, stroke: "#e1e5f0" }));
        svg.append(svgElement("text", { x, y: height - margin.bottom + 19, "text-anchor": "middle", fill: "#5f6780", "font-size": 11 }, formatNumber(value)));
      }
      groups.forEach((group, index) => {
        const y = margin.top + index * rowHeight + rowHeight / 2;
        const fullLabel = group.category;
        const chars = Array.from(fullLabel);
        const shortLabel = chars.length > 24 ? chars.slice(0, 23).join("") + "…" : fullLabel;
        const label = svgElement("text", { x: margin.left - 12, y: y + 4, "text-anchor": "end", fill: "#4e5870", "font-size": 12 }, shortLabel);
        label.append(svgElement("title", {}, fullLabel));
        svg.append(label);
        if (!group.n) {
          svg.append(svgElement("text", { x: margin.left + 8, y: y + 4, fill: "#555e76", "font-size": 11 }, "データなし"));
          return;
        }
        svg.append(svgElement("line", { x1: xPos(group.whisker_min), y1: y, x2: xPos(group.whisker_max), y2: y, stroke: "#4e5870", "stroke-width": 1.5 }));
        for (const whisker of [group.whisker_min, group.whisker_max]) {
          svg.append(svgElement("line", { x1: xPos(whisker), y1: y - 7, x2: xPos(whisker), y2: y + 7, stroke: "#4e5870", "stroke-width": 1.5 }));
        }
        const boxX = xPos(group.q1), boxWidth = Math.max(1, xPos(group.q3) - boxX);
        svg.append(svgElement("rect", { x: boxX, y: y - 11, width: boxWidth, height: 22, fill: "#dbeafe", stroke: "#4f75ad", "stroke-width": 1.5 }));
        svg.append(svgElement("line", { x1: xPos(group.median), y1: y - 11, x2: xPos(group.median), y2: y + 11, stroke: "#008579", "stroke-width": 2 }));
        for (const value of group.outliers) {
          const point = svgElement("circle", { cx: xPos(value), cy: y, r: 3.5, fill: "#fff", stroke: "#008579", "stroke-width": 1.5 });
          point.append(svgElement("title", {}, `外れ値: ${formatNumber(value)}`));
          svg.append(point);
        }
      });
      svg.append(svgElement("text", { x: margin.left + plotWidth / 2, y: height - 8, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, "目的変数の値"));
    }

    function drawCategoricalChart(result) {
      const graphType = document.getElementById("category-graph-type").value;
      const barStatistic = document.getElementById("category-bar-stat").value;
      const barMode = graphType === "bar";
      document.getElementById("category-bar-stat").hidden = !barMode;
      document.getElementById("category-bar-stat-label").hidden = !barMode;
      if (barMode) drawCategoryBarChart(result, barStatistic);
      else drawCategoryBoxPlot(result);
    }

    async function updateCategoricalAnalysis(targetName, predictorName) {
      const request = ++categoricalRequest;
      const pair = statMethod === "ttest";
      byId("t-panel").hidden = !pair;
      byId("anova-panel").hidden = pair;
      byId("games-howell-title").closest("section").hidden = pair;
      byId("comparison-note").textContent = pair ? "選んだ2群を第1群、第2群の順に表示します。欠損や非有限値は集計から除きます。" :
        "グループはデータに現れた順に表示します。欠損や非有限値は集計から除きます。";
      byId("categorical-analysis-title").textContent = targetName + "の比較（" + predictorName + "）";
      byId("comparison-summary").textContent = "";
      byId("pair-intervals").replaceChildren();
      byId("t-interval").replaceChildren();
      byId("t-rows").replaceChildren();
      byId("welch-warning").textContent = "";
      byId("anova-effect").textContent = "";
      document.getElementById("categorical-warning").textContent = "カテゴリ別の統計量を計算しています…";
      document.getElementById("welch-group-rows").replaceChildren();
      document.getElementById("welch-result-row").replaceChildren();
      document.getElementById("games-howell-table-wrap").hidden = true;
      document.getElementById("games-howell-rows").replaceChildren();
      document.getElementById("games-howell-status").textContent = "";
      try {
        const result = pair
          ? await callCore("welchTTest", targetName, predictorName, firstGroup.value, secondGroup.value)
          : await callCore("categoricalGroup", targetName, predictorName);
        if (request !== categoricalRequest) return;
        lastCategoricalResult = result;
        renderCategoryTable(result.groups);
        document.getElementById("categorical-warning").textContent = result.warning || "";
        drawCategoricalChart(result);
        if (pair) return renderTTest(result);
        try {
          const welchResult = await callCore("welchAnova", targetName, predictorName);
          if (request !== categoricalRequest) return;
          renderWelchResult(welchResult);
          byId("anova-effect").textContent = welchResult.significant === null || !Number.isFinite(welchResult.eta_squared) ? "" :
            "効果量 η² = " + formatNumber(welchResult.eta_squared) + "。この標本では全体のばらつき（総平方和）のうち、群間平方和の割合は" +
            (100 * welchResult.eta_squared).toFixed(1) + "%です。";
          byId("comparison-summary").textContent = welchResult.significant === null ? "分散分析を実行できません。下の注意事項を確認してください。" :
            welchResult.significant ? "5%水準で、少なくとも1組の母平均に差があると判断できます。" :
            "5%水準で母平均の差は確認できません。すべての母平均が等しいと証明されたわけではありません。";
          document.getElementById("games-howell-status").textContent = "全ペア比較を計算しています…";
          const gamesHowellResult = await callCore("gamesHowell", targetName, predictorName);
          if (request !== categoricalRequest) return;
          renderGamesHowell(gamesHowellResult);
        } catch (error) {
          if (request === categoricalRequest) {
            document.getElementById("games-howell-status").textContent = error.message || "Games–Howell法を実行できませんでした。";
            document.getElementById("games-howell-table-wrap").hidden = true;
            document.getElementById("games-howell-rows").replaceChildren();
          }
        }
      } catch (error) {
        if (request === categoricalRequest) {
          document.getElementById("categorical-warning").textContent = error.message || "カテゴリ別の比較を実行できませんでした。";
          document.getElementById("category-summary-rows").replaceChildren();
          document.getElementById("category-chart").replaceChildren();
          lastCategoricalResult = null;
          document.getElementById("welch-warning").textContent = "";
          document.getElementById("welch-group-rows").replaceChildren();
          document.getElementById("welch-result-row").replaceChildren();
          document.getElementById("games-howell-status").textContent = "";
          document.getElementById("games-howell-table-wrap").hidden = true;
          document.getElementById("games-howell-rows").replaceChildren();
        }
      }
    }

    function renderCrossTab(result) {
      const head = document.getElementById("cross-tab-head");
      const body = document.getElementById("cross-tab-body");
      const rowPercentMode = document.getElementById("cross-percent-mode").value === "rows";
      head.replaceChildren();
      body.replaceChildren();
      const headerRow = document.createElement("tr");
      const corner = document.createElement("th");
      corner.textContent = `${result.row_variable} ＼ ${result.column_variable}`;
      headerRow.append(corner);
      result.column_categories.forEach(label => {
        const cell = document.createElement("th");
        cell.textContent = label;
        headerRow.append(cell);
      });
      const totalHeading = document.createElement("th");
      totalHeading.textContent = "計";
      headerRow.append(totalHeading);
      head.append(headerRow);
      result.row_categories.forEach((label, i) => {
        const row = document.createElement("tr");
        const labelCell = document.createElement("th");
        labelCell.textContent = label;
        row.append(labelCell);
        result.column_categories.forEach((_, j) => {
          const cell = document.createElement("td");
          const rowPercent = Number.isFinite(result.row_percentages[i][j]) ? `${result.row_percentages[i][j].toFixed(1)}%` : "—";
          const columnPercent = Number.isFinite(result.column_percentages[i][j]) ? `${result.column_percentages[i][j].toFixed(1)}%` : "—";
          cell.textContent = `${result.observed[i][j].toLocaleString("ja-JP")}\n${rowPercentMode ? "行" : "列"} ${rowPercentMode ? rowPercent : columnPercent}`;
          row.append(cell);
        });
        const rowTotal = document.createElement("td");
        const total = result.row_totals[i];
        rowTotal.textContent = `${total.toLocaleString("ja-JP")}${rowPercentMode ? "\n行 100%" : ""}`;
        row.append(rowTotal);
        body.append(row);
      });
      const totalRow = document.createElement("tr");
      const totalHeader = document.createElement("th");
      totalHeader.textContent = "合計";
      totalRow.append(totalHeader);
      result.column_totals.forEach(total => {
        const cell = document.createElement("td");
        cell.textContent = `${total.toLocaleString("ja-JP")}${rowPercentMode ? "" : "\n列 100%"}`;
        totalRow.append(cell);
      });
      const grandTotal = document.createElement("td");
      grandTotal.textContent = result.n.toLocaleString("ja-JP");
      totalRow.append(grandTotal);
      body.append(totalRow);
      document.getElementById("cross-tab-n").textContent = `有効観測数: ${result.n.toLocaleString("ja-JP")} 件（欠損による除外: ${result.excluded_count.toLocaleString("ja-JP")} 件）`;

      const testBody = document.getElementById("cross-test-rows");
      testBody.replaceChildren();
      function appendTestRow(label, test) {
        const row = document.createElement("tr");
        const decision = test.p_value === null ? "検定不可" : (test.significant ? "独立性を棄却（関連あり）" : "独立性を棄却できない");
        const values = [label, test.statistic, test.df, test.p_value, decision];
        values.forEach((value, index) => {
          const cell = document.createElement(index === 0 ? "th" : "td");
          if (index === 0 || index === 4) cell.textContent = String(value);
          else if (typeof value !== "number") cell.textContent = "—";
          else if (index === 3) cell.textContent = value < 0.001 ? "< 0.001" : value.toFixed(4);
          else cell.textContent = formatNumber(value);
          if (index === 3 && typeof value === "number") cell.title = value.toExponential(8);
          row.append(cell);
        });
        testBody.append(row);
      }
      appendTestRow("Pearson（補正なし・標準）", result.pearson);
      if (result.yates) appendTestRow("Yates補正あり（参考）", result.yates);
      document.getElementById("cramers-v-result").textContent = result.cramers_v === null
        ? "クラメールのV: 算出できません（有効な行・列カテゴリが2つ以上必要です）。"
        : `クラメールのV: ${formatNumber(result.cramers_v)}`;
      document.getElementById("cross-expected-warning").textContent = result.pearson.p_value === null
        ? "検定結果・効果量は計算できませんでした。"
        : (result.small_expected_count
          ? `期待度数5未満: ${result.small_expected_count} / ${result.expected_cell_count} セル。カイ二乗近似の結果は慎重に解釈してください。`
          : "期待度数5未満のセルはありません。");
      document.getElementById("cross-tab-status").textContent = result.warning || "カテゴリの順序はデータでの出現順です。";
      drawCrossTabChart(result);
    }

    function drawCrossTabChart(result) {
      const svg = document.getElementById("cross-tab-chart");
      const rowsAsBars = document.getElementById("cross-percent-mode").value === "rows";
      const bars = rowsAsBars ? result.row_categories : result.column_categories;
      const stacks = rowsAsBars ? result.column_categories : result.row_categories;
      const width = 960;
      const legendColumns = Math.min(4, Math.max(1, stacks.length));
      const legendRows = Math.ceil(stacks.length / legendColumns);
      const margin = { left: 185, right: 42, top: 38 + legendRows * 24, bottom: 56 };
      const rowHeight = 46;
      const plotHeight = Math.max(250, bars.length * rowHeight);
      const height = margin.top + plotHeight + margin.bottom;
      const percentLabel = rowsAsBars ? "行パーセント" : "列パーセント";
      setCategoryChartSize(svg, width, height, `クロス集計の100%積み上げ横棒グラフ。棒の軸: ${rowsAsBars ? "行" : "列"}、比率表示: ${percentLabel}`);
      if (!result.n || !bars.length || !stacks.length) {
        svg.append(svgElement("text", { x: width / 2, y: 200, "text-anchor": "middle", fill: "#5f6780", "font-size": 15 }, "表示できる有効な組み合わせがありません"));
        return;
      }
      const palette = ["#2563eb", "#008579", "#ad521a", "#a23270", "#2367a3", "#635431", "#9274b8", "#4b9da3", "#7584a3", "#8d9d52"];
      stacks.forEach((label, index) => {
        const x = 68 + (index % legendColumns) * ((width - 90) / legendColumns);
        const y = 17 + Math.floor(index / legendColumns) * 22;
        svg.append(svgElement("rect", { x, y: y - 10, width: 12, height: 12, fill: palette[index % palette.length] }));
        const shortLabel = Array.from(label).length > 18 ? Array.from(label).slice(0, 17).join("") + "…" : label;
        const legend = svgElement("text", { x: x + 17, y, fill: "#4e5870", "font-size": 11 }, shortLabel);
        legend.append(svgElement("title", {}, label));
        svg.append(legend);
      });
      const plotTop = margin.top;
      const plotBottom = plotTop + plotHeight;
      const plotWidth = width - margin.left - margin.right;
      for (let tick = 0; tick <= 4; tick++) {
        const pct = tick * 25;
        const x = margin.left + plotWidth * pct / 100;
        svg.append(svgElement("line", { x1: x, y1: plotTop, x2: x, y2: plotBottom, stroke: "#e1e5f0" }));
        svg.append(svgElement("text", { x, y: plotBottom + 20, "text-anchor": "middle", fill: "#5f6780", "font-size": 11 }, `${pct}%`));
      }
      const unit = plotHeight / bars.length;
      bars.forEach((bar, barIndex) => {
        const total = rowsAsBars ? result.row_totals[barIndex] : result.column_totals[barIndex];
        const y = plotTop + barIndex * unit + unit * .2;
        const barHeight = unit * .6;
        let xLeft = margin.left;
        stacks.forEach((stack, stackIndex) => {
          const count = rowsAsBars ? result.observed[barIndex][stackIndex] : result.observed[stackIndex][barIndex];
          if (!total || !count) return;
          const percentage = count / total * 100;
          const segmentWidth = plotWidth * percentage / 100;
          const rect = svgElement("rect", { x: xLeft, y, width: segmentWidth, height: barHeight, fill: palette[stackIndex % palette.length], stroke: "white", "stroke-width": 1 });
          rect.append(svgElement("title", {}, `${bar} × ${stack}: ${count}件（${percentage.toFixed(1)}%）`));
          svg.append(rect);
          if (percentage >= 12) svg.append(svgElement("text", { x: xLeft + segmentWidth / 2, y: y + barHeight / 2 + 4, "text-anchor": "middle", fill: "white", "font-size": 10 }, `${percentage.toFixed(0)}%`));
          xLeft += segmentWidth;
        });
        const chars = Array.from(bar);
        const shortLabel = chars.length > 16 ? chars.slice(0, 15).join("") + "…" : bar;
        const label = svgElement("text", { x: margin.left - 12, y: y + barHeight / 2 + 4, "text-anchor": "end", fill: "#4e5870", "font-size": 11 }, shortLabel);
        label.append(svgElement("title", {}, bar));
        svg.append(label);
        if (!total) svg.append(svgElement("text", { x: margin.left + 8, y: y + barHeight / 2 + 4, fill: "#555e76", "font-size": 10 }, "度数0"));
      });
      svg.append(svgElement("text", { x: margin.left + plotWidth / 2, y: height - 8, "text-anchor": "middle", fill: "#4e5870", "font-size": 12 }, percentLabel));
    }

    function setCrossDisplayMode(mode) {
      document.getElementById("cross-percent-mode").value = mode;
      document.getElementById("cross-chart-axis").value = mode;
      if (lastCrossTabResult) renderCrossTab(lastCrossTabResult);
    }

    let crossTabRequest = 0;
    let lastCrossTabResult = null;
    async function updateCrossTabAnalysis() {
      const rowName = document.getElementById("cross-row-variable").value;
      const columnName = document.getElementById("cross-column-variable").value;
      const panel = document.getElementById("cross-tab-panel");
      const request = ++crossTabRequest;
      if (!rowName || !columnName || rowName === columnName) {
        panel.hidden = activeResultArea !== "cross";
        if (!panel.hidden) document.getElementById("cross-tab-status").textContent = "クロス集計には異なる質的変数を2つ選択してください。";
        lastCrossTabResult = null;
        return;
      }
      panel.hidden = activeResultArea !== "cross";
      document.getElementById("cross-tab-status").textContent = "クロス集計と独立性検定を計算しています…";
      try {
        const result = await callCore("crossTabulation", rowName, columnName);
        if (request !== crossTabRequest) return;
        lastCrossTabResult = result;
        renderCrossTab(result);
      } catch (error) {
        if (request === crossTabRequest) {
          document.getElementById("cross-tab-status").textContent = error.message || "クロス集計を実行できませんでした。";
          document.getElementById("cross-tab-head").replaceChildren();
          document.getElementById("cross-tab-body").replaceChildren();
          document.getElementById("cross-test-rows").replaceChildren();
          document.getElementById("cramers-v-result").textContent = "";
          lastCrossTabResult = null;
        }
      }
    }

    document.getElementById("target-variable").addEventListener("change", onTargetVariableChange);
    document.getElementById("predictor-controls").addEventListener("change", event => {
      if (!event.target.matches("input")) return;
      activatePairAnalysisResults();
      updatePredictorHint();
      resetMethodResults();
      document.getElementById("analysis-warning").textContent = "設定を変更しました。「分析を実行」を押すと結果を更新します。";
    });
    document.getElementById("statistics-run-button").addEventListener("click", async () => {
      if (document.getElementById("statistics-run-button").disabled) return;
      const button = document.getElementById("statistics-run-button");
      button.disabled = true;
      button.textContent = "分析を実行中…";
      try {
        byId("method-guide").hidden = true;
        if (statMethod === "summary") {
          byId("analysis-results").hidden = false;
          await updateAnalysis();
        } else if (statMethod === "correlation") {
          await runCorrelation();
        } else if (statMethod === "logistic") {
          await runLogistic();
        } else if (isGroupMethod()) {
          byId("categorical-analysis-panel").hidden = false;
          await updateCategoricalAnalysis(byId("target-variable").value, getSelectedPredictorNames()[0]);
        } else {
          byId("relationship-title").textContent = "回帰分析";
          await updateRelationshipAnalysis();
        }
      } finally {
        button.textContent = "分析を実行";
        updateStatisticsRunState();
      }
    });
    document.getElementById("cross-run-button").addEventListener("click", async () => {
      const button = document.getElementById("cross-run-button");
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = "集計を実行中…";
      byId("method-guide").hidden = true;
      try { await updateCrossTabAnalysis(); }
      finally {
        button.textContent = "クロス集計を実行";
        updateCrossRunState();
      }
    });
    document.getElementById("category-graph-type").addEventListener("change", () => {
      if (lastCategoricalResult) drawCategoricalChart(lastCategoricalResult);
    });
    document.getElementById("category-bar-stat").addEventListener("change", () => {
      if (lastCategoricalResult) drawCategoricalChart(lastCategoricalResult);
    });
    document.getElementById("bin-count").addEventListener("input", event => {
      document.getElementById("bin-count-label").textContent = event.target.value;
      invalidatePendingStatistics();
      document.getElementById("analysis-warning").textContent = "設定を変更しました。「分析を実行」を押すと結果を更新します。";
    });
    document.getElementById("relative-frequency").addEventListener("change", () => {
      invalidatePendingStatistics();
      document.getElementById("analysis-warning").textContent = "設定を変更しました。「分析を実行」を押すと結果を更新します。";
    });
    document.getElementById("cross-row-variable").addEventListener("change", () => {
      activateCrossTabResults();
      const row = document.getElementById("cross-row-variable").value;
      const column = document.getElementById("cross-column-variable").value;
      fillCrossTabOptions(row, column);
      resetMethodResults();
      document.getElementById("cross-tab-status").textContent = "設定を変更しました。「クロス集計を実行」を押すと結果を更新します。";
    });
    document.getElementById("cross-column-variable").addEventListener("change", () => {
      activateCrossTabResults();
      updateCrossRunState();
      resetMethodResults();
      document.getElementById("cross-tab-status").textContent = "設定を変更しました。「クロス集計を実行」を押すと結果を更新します。";
    });
    document.getElementById("cross-chart-axis").addEventListener("change", event => setCrossDisplayMode(event.target.value));
    document.getElementById("cross-percent-mode").addEventListener("change", event => setCrossDisplayMode(event.target.value));
    document.getElementById("ml-target-variable").addEventListener("change", () => {
      const predictors = getSelectedMlPredictorNames();
      renderMlPredictorCheckboxes(document.getElementById("ml-target-variable").value, predictors);
      updateCompareButton();
      invalidateMlResult();
    });
    document.getElementById("ml-predictor-controls").addEventListener("change", event => {
      if (!event.target.matches("input[type=checkbox]")) return;
      updateMlSelectionState();
      invalidateMlResult();
    });
    document.getElementById("ml-test-fraction").addEventListener("input", event => {
      document.getElementById("ml-test-fraction-label").textContent = `${event.target.value}%`;
      invalidateSharedMlSettings();
    });
    document.getElementById("ml-random-seed").addEventListener("change", invalidateSharedMlSettings);
    document.getElementById("ml-run-button").addEventListener("click", runMlRegression);
    byId("ml-model").addEventListener("change", () => {
      const rerun = !byId("ml-results").hidden || byId("ml-run-button").disabled;
      invalidateMlResult();
      if (rerun && !byId("ml-run-button").disabled) runMlRegression();
    });
    document.getElementById("ml-new-predict-button").addEventListener("click", () => runNewRowPrediction("ml"));
    document.getElementById("overfit-target-variable").addEventListener("change", () => {
      const previousPredictor = document.getElementById("overfit-predictor-variable").value;
      refreshOverfitPredictorOptions(previousPredictor);
      invalidateOverfitResult(true);
    });
    document.getElementById("overfit-predictor-variable").addEventListener("change", () => {
      updateOverfitSelectionState();
      invalidateOverfitResult(true);
    });
    byId("overfit-model").addEventListener("change", () => {
      byId("overfit-degree").value = "1";
      configureExperiment();
      scheduleOverfitRerun();
      updateOverfitSelectionState();
    });
    document.getElementById("overfit-degree").addEventListener("input", () => {
      configureExperiment();
      scheduleOverfitRerun();
      updateOverfitSelectionState();
    });
    document.getElementById("overfit-run-button").addEventListener("click", runOverfitExperiment);
    document.getElementById("classifier-target-variable").addEventListener("change", () => {
      const predictors = getSelectedClassifierPredictorNames();
      renderClassifierPredictorCheckboxes(document.getElementById("classifier-target-variable").value, predictors);
      updateCompareButton();
      invalidateClassifier(true);
    });
    document.getElementById("classifier-predictor-controls").addEventListener("change", event => {
      if (!event.target.matches("input[type=checkbox]")) return;
      updateClassifierSelectionState();
      invalidateClassifier(true);
    });
    document.getElementById("classifier-model").addEventListener("change", () => {
      const rerun = classifierHasRun;
      updateClassifierModelDescription();
      invalidateClassifier();
      if (rerun) runClassifierModel();
    });
    document.getElementById("classifier-positive-class").addEventListener("change", updatePositiveClassMetrics);
    document.getElementById("classifier-run-button").addEventListener("click", runClassifierModel);
    document.getElementById("classifier-new-predict-button").addEventListener("click", () => runNewRowPrediction("classifier"));

    function refreshOverfitPredictorOptions(preferredPredictor = "") {
      const target = document.getElementById("overfit-target-variable").value;
      const select = document.getElementById("overfit-predictor-variable");
      const choices = variableMetadata.filter(variable => variable.type === "numeric" && variable.name !== target);
      select.replaceChildren();
      for (const variable of choices) {
        const option = document.createElement("option");
        option.value = variable.name;
        option.textContent = variable.name;
        select.append(option);
      }
      select.value = choices.some(variable => variable.name === preferredPredictor) ? preferredPredictor : (choices[0]?.name || "");
      updateOverfitSelectionState();
    }

    function invalidateSharedMlSettings() {
      degreeHistory.clear();
      invalidateComparison();
      const rerunOverfit = overfitHasRun && activeMlView === "overfit";
      const rerunClassifier = classifierHasRun && activeMlView === "classifier";
      invalidateMlResult();
      invalidateOverfitResult();
      invalidateClassifier();
      updateOverfitSelectionState();
      if (rerunOverfit) {
        clearTimeout(overfitRunTimer);
        overfitRunTimer = setTimeout(runOverfitExperiment, 220);
      }
      if (rerunClassifier) {
        clearTimeout(classifierRunTimer);
        classifierRunTimer = setTimeout(runClassifierModel, 220);
      }
    }

    function invalidateMlResult() {
      byId("ml-status").textContent = "";
      mlRunRequest++;
      document.getElementById("ml-results").hidden = true;
      updateMlSelectionState();
    }

    async function loadDataset(filename, readSummary, sample = null) {
      if (loadingDataset) return;
      csvStatus.className = "small wait";
      csvStatus.textContent = "CSVを読み込んでいます…";
      fileInput.disabled = true;
      restoreCsvButton.disabled = true;
      for (const button of [...sampleLoadButtons, ...guideButtons]) button.disabled = true;
      loadingDataset = true;
      invalidateComparison();
      dataset.inert = true;
      statisticsResults.inert = true;
      invalidatePendingStatistics();
      updateStatisticsRunState();
      updateCrossRunState();
      updateMlSelectionState();
      updateClassifierSelectionState();
      updateOverfitSelectionState();
      try {
        let summary = await readSummary();
        const headers = summary.column_names;
        const patternResult = !sample && patternResultInfo(headers);
        for (const group of patternResult?.groups ?? []) {
          if (summary.numeric_columns.includes(group)) summary = await callCore("setColumnType", group, "category");
        }
        const lesson = patternResult?.sample;
        const followup = lesson && summary.numeric_columns.includes(headers[PatternFollowups[lesson.id].target]) &&
          summary.variables.find(v => v.name === "クラスタ番号").missing_count < summary.row_count;
        showPractice(sample, summary, followup ? lesson : null);
        if (patternResult && !followup) byId("practice-message").textContent =
          "PatternLabの結果を読み込みました。クラスタ番号は質的変数です。統計分析の「一元配置分散分析・多重比較」で、集計対象に比較したい得点など、グループ分けにクラスタ番号を選びます。クラスタ作成に使った変数の差は探索の参考として扱ってください。";
        setVariableListCollapsed(false);
        previewMode = "raw";
        byId("observe-bins").value = "10";
        byId("observe-relative").checked = false;
        previewPage = 0;
        document.getElementById("preview-hist-var").value = "";
        const name = sample?.label ?? filename;
        document.getElementById("file-name").textContent = name;
        document.getElementById("analysis-file-name").textContent = name;
        document.getElementById("dataset-source").textContent = sample ? "教材用データ" : "読み込んだ CSV";
        document.getElementById("dataset-description").textContent = sample?.description ?? "ファイルはこのブラウザ内で処理します。";
        for (const button of sampleLoadButtons) {
          button.setAttribute("aria-pressed", String(button === sample?.button));
        }
        guideButtons.forEach((button, i) => button.setAttribute("aria-pressed", String(sampleLoadButtons[i] === sample?.button)));
        if (!sample) importedFilename = filename;
        restoreCsvButton.hidden = !importedFilename;
        restoreCsvButton.setAttribute("aria-pressed", String(!sample));
        displayData(summary);
        csvStatus.className = "small ok";
        csvStatus.textContent = `${filename} を読み込みました。データはこのブラウザ内で処理されています。`;
      } catch (error) {
        csvStatus.className = "small ng";
        csvStatus.textContent = error.message || "CSVを読み込めませんでした。";
      } finally {
        loadingDataset = false;
        updateCompareButton();
        dataset.inert = false;
        statisticsResults.inert = false;
        updateStatisticsRunState();
        updateCrossRunState();
        updateMlSelectionState();
        updateClassifierSelectionState();
        updateOverfitSelectionState();
        fileInput.disabled = false;
        restoreCsvButton.disabled = false;
        for (const button of [...sampleLoadButtons, ...guideButtons]) button.disabled = false;
        fileInput.value = "";
      }
    }

    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (file) loadDataset(file.name, async () => callCore("loadCsv", new Uint8Array(await file.arrayBuffer()), true));
    });

    restoreCsvButton.addEventListener("click", () => {
      if (restoreCsvButton.getAttribute("aria-pressed") !== "true") {
        loadDataset(importedFilename, () => callCore("restoreCsv"));
      }
    });

    function downloadSample(id) {
      const { filename, csv } = DataLabSamples.generate(id);
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    const sampleButtons = document.getElementById("sample-buttons");
    const sharedIds = new Set(DataLabSamples.shared.map(item => item.id));
    let practice = null;
    let originalTypes = [];
    function showCollection(shared) {
      byId("shared-buttons").hidden = !shared;
      sampleButtons.hidden = shared;
      byId("basic-samples").setAttribute("aria-pressed", String(!shared));
      byId("shared-samples").setAttribute("aria-pressed", String(shared));
    }
    function browseCollection(shared) {
      showCollection(shared);
      const container = shared ? byId("shared-buttons") : sampleButtons;
      if (!container.querySelector('[aria-pressed="true"]')) {
        byId("practice").hidden = true;
      } else if (practice) byId("practice").hidden = false;
    }
    byId("basic-samples").onclick = () => browseCollection(false);
    byId("shared-samples").onclick = () => browseCollection(true);

    function showPractice(sample, summary, lesson) {
      practice = lesson ? PatternFollowups[lesson.id] : sample ? DataLabExercises[sample.id] : null;
      originalTypes = summary.variables.map(v => v.type);
      byId("practice-message").textContent = "";
      byId("practice").hidden = byId("practice-review").hidden = !practice;
      if (!practice) return;
      showCollection(!!lesson || sharedIds.has(sample.id));
      byId("practice-label").textContent = lesson ? "発展課題　" + lesson.label : "実習課題　" + sample.label;
      byId("practice-title").textContent = practice.title;
      byId("practice-steps").textContent = practice.steps;
      byId("practice-example").textContent = practice.example;
      byId("practice-answer").open = false;
      byId("practice-conditions").textContent = ["compare", "overfit"].includes(practice.method)
        ? "実行するとテスト比率を20%、乱数シードを42に設定します。" + (practice.method === "compare" ? "比較可能な全モデルを選択します。" : "") : "実行すると課題に使う変数と分析方法が選択されます。";
      byId("pattern-follow").hidden = !practice.page;
      if (practice.page) {
        byId("pattern-steps").textContent = practice.follow;
        const link = byId("pattern-link");
        link.href = "../PatternLab/dist/index.html?sample=" + sample.id + "&practice=1#" + practice.page;
      }
    }

    byId("practice-review").onclick = () => {
      setMode("data");
      byId("practice").hidden = false;
      byId("practice-start").focus({ preventScroll: true });
      byId("practice").scrollIntoView({ block: "center" });
    };

    function setPracticeValue(id, value, event = "change") {
      const input = byId(id);
      input.value = value;
      input.dispatchEvent(new Event(event, { bubbles: true }));
    }

    byId("practice-start").onclick = () => {
      if (!practice || loadingDataset) return;
      if (variableMetadata.some((v, i) => v.type !== originalTypes[i])) {
        byId("practice-message").textContent = "変数の型が変更されています。課題を実行するには元の型に戻してください。";
        return;
      }
      const { method, task, rank } = practice;
      const names = dataSummary.column_names;
      const target = names[practice.target];
      const predictors = practice.predictors?.map(i => names[i]) ?? names;
      const ml = method === "compare" || method === "overfit";
      setMode(ml ? "machine-learning" : "statistics");
      document.querySelector('[data-method="' + method + '"]').click();
      if (ml) {
        byId("ml-test-fraction").value = 20;
        byId("ml-test-fraction-label").textContent = "20%";
        byId("ml-random-seed").value = 42;
        invalidateSharedMlSettings();
      }
      if (method === "compare") {
        modelChoices[task] = new Set(Object.keys(DataLabCore.comparisonModels(task,true)));
        foldSelect.value = "1";
        configureFolds();
        setPracticeValue("compare-task", task);
        const classifier = task === "classifier";
        setPracticeValue(classifier ? "classifier-target-variable" : "ml-target-variable", target);
        if (classifier) renderClassifierPredictorCheckboxes(target, predictors);
        else renderMlPredictorCheckboxes(target, predictors);
        byId("compare-metric").replaceChildren();
        invalidateComparison();
        runComparison();
      } else if (method === "overfit") {
        byId("overfit-model").value = "polynomial";
        configureExperiment();
        setPracticeValue("overfit-target-variable", target);
        setPracticeValue("overfit-predictor-variable", predictors[0]);
        setPracticeValue("overfit-degree", 2, "input");
        runOverfitExperiment();
      } else {
        if (method === "logistic") {
          setPracticeValue("logistic-target", target);
          setPracticeValue("logistic-event", "合格");
        } else if (method === "correlation") {
          byId("correlation-method").value = rank ? "spearman" : "pearson";
          byId("correlation-color").checked = true;
          byId("correlation-color").dispatchEvent(new Event("change"));
        } else {
          byId("target-variable").value = target;
        }
        if (method === "anova") {
          byId("category-graph-type").value = "box";
        }
        renderPredictorCheckboxes(target, predictors);
        updatePredictorHint();
        resetMethodResults();
        byId("statistics-run-button").click();
      }
      byId("practice-review").focus({ preventScroll: true });
      byId("analysis-view").scrollIntoView({ block: "start" });
    };

    const sampleIcons = {
      A: "M3 9h18l-2 10H5L3 9Zm3 0 4-5m8 5-4-5M9 13v3m6-3v3",
      B: "M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14",
      C: "M5 3v6a3 3 0 0 0 6 0V3M8 3v18M18 3c-3 3-3 7-3 10h4m0-10v18",
      D: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9L12 3Z",
      exam: "M3 3v18h18M5 17c10 0 4-12 15-12",
      study: "M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14",
      fertilizer: "M12 21v-9m0 3C5 15 3 10 3 6c5 0 9 2 9 7m0 3c0-6 4-9 9-9 0 5-3 9-9 9",
      curve: "M3 3v18h18M6 16c4 0 3-9 7-9s3 7 8 7",
      flowers: "M12 8c-2-7-9-3-5 2-7 1-4 8 2 5 0 7 8 7 6 0 6 3 9-4 2-5 4-5-3-9-5-2Zm0 3v1",
    };
    for (const { id, label, description, rowCount, columnCount } of DataLabSamples.options) {
      const card = document.createElement("div");
      card.className = "sample-card";

      const load = document.createElement("button");
      load.type = "button";
      load.className = "sample-load";
      load.dataset.sample = id;
      load.setAttribute("aria-pressed", "false");
      const markers = document.createElement("span");
      markers.className = "sample-markers";
      markers.setAttribute("aria-hidden", "true");
      const icon = document.createElement("span");
      icon.className = "sample-icon";
      const symbol = svgElement("svg", { viewBox: "0 0 24 24", width: 20, height: 20, fill: "none",
        stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round" });
      symbol.append(svgElement("path", { d: sampleIcons[id] }));
      icon.append(symbol);
      const choice = document.createElement("span");
      choice.className = "sample-choice";
      markers.append(icon, choice);
      const heading = document.createElement("span");
      heading.className = "sample-title";
      const title = document.createElement("strong");
      title.id = `sample-${id}-title`;
      title.textContent = label;
      heading.append(title);
      const detail = document.createElement("span");
      detail.id = `sample-${id}-description`;
      detail.className = "sample-description";
      detail.textContent = `${rowCount}件 · ${columnCount}変数`;
      load.setAttribute("aria-labelledby", title.id);
      const topics = document.createElement("span");
      topics.className = "sample-topics";
      topics.id = "topics-" + id;
      for (const topic of DataLabSamples.guide.filter(t => t.recommended.includes(id))) {
        const tag = document.createElement("span");
        tag.className = topic.ml ? "topic-tag ml-topic" : "topic-tag";
        tag.textContent = topic.label;
        topics.append(tag);
      }
      load.setAttribute("aria-describedby", detail.id + " " + topics.id);
      load.append(markers, heading, detail, topics);
      load.addEventListener("click", () => {
        const { filename, csv } = DataLabSamples.generate(id);
        if (load.getAttribute("aria-pressed") !== "true") {
          loadDataset(filename, () => callCore("loadCsv", new TextEncoder().encode(csv)), { id, button: load, label, description });
        }
      });
      sampleLoadButtons.push(load);

      const download = document.createElement("button");
      download.type = "button";
      download.className = "sample-download";
      download.textContent = "元データ CSV ↓";
      download.setAttribute("aria-label", `${label}の元データを CSV で保存`);
      download.addEventListener("click", () => downloadSample(id));

      card.append(load, download);
      (sharedIds.has(id) ? byId("shared-buttons") : sampleButtons).append(card);
    }
    const guideTable = byId("guide-table");
    const guideHeader = guideTable.createTHead().insertRow();
    const corner = document.createElement("th");
    corner.textContent = "分析手法";
    guideHeader.append(corner);
    const guideButtons = DataLabSamples.options.map(({ label }, index) => {
      const th = document.createElement("th");
      th.scope = "col";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => sampleLoadButtons[index].click());
      th.append(button);
      guideHeader.append(th);
      return button;
    });
    const guideBody = guideTable.createTBody();
    for (const topic of DataLabSamples.guide) {
      if (topic.key === "summary" || topic.key === "regression") {
        const group = guideBody.insertRow().insertCell();
        group.colSpan = guideHeader.cells.length;
        group.className = topic.ml ? "guide-section ml-topic" : "guide-section";
        group.textContent = topic.ml ? "教師あり学習" : "統計分析";
      }
      const row = guideBody.insertRow();
      row.dataset.topic = topic.key;
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = topic.label;
      row.append(name);
      for (const { id } of DataLabSamples.options) {
        const cell = row.insertCell();
        const recommended = topic.recommended.includes(id);
        const available = topic.available.includes(id);
        cell.textContent = recommended ? "★" : available ? "○" : "—";
        cell.title = recommended ? "おすすめ" : available ? "実行可能" : "対応なし";
        cell.setAttribute("aria-label", cell.title);
        cell.className = recommended ? "guide-star" : available ? "guide-ok" : "guide-no";
      }
    }
    function toggleGuide(open, method) {
      byId("sample-guide").hidden = !open;
      byId("guide-toggle").setAttribute("aria-expanded", String(open));
      byId("guide-toggle").textContent = open ? "対応表を閉じる" : "分析別の対応表を開く";
      for (const row of guideBody.querySelectorAll("[data-topic]")) {
        const topic = row.dataset.topic;
        row.classList.toggle("guide-active", topic === method ||
          (method === "linear" && ["multilinear", "dummy"].includes(topic)) || (method === "anova" && topic === "multiple"));
      }
    }
    byId("guide-toggle").addEventListener("click", () => toggleGuide(byId("sample-guide").hidden));
    byId("find-sample").addEventListener("click", () => {
      const method = currentMode === "statistics" ? statMethod : activeMlView === "compare" ?
        (compareTask.value === "classifier" ? "compareClassifier" : "compareRegression") : activeMlView;
      setMode("data");
      toggleGuide(true, method);
      byId("guide-toggle").focus({ preventScroll: true });
      byId("guide-toggle").scrollIntoView({ block: "start" });
      const active = guideBody.querySelector(".guide-active");
      const recommended = active?.querySelector(".guide-star");
      if (active) {
        const wrap = guideTable.parentElement;
        wrap.scrollTop = active.offsetTop - guideBody.rows[0].offsetTop - 30;
        wrap.scrollLeft = recommended ? recommended.offsetLeft - active.cells[0].offsetWidth : 0;
      }
    });
    const requested = new URLSearchParams(location.search).get("sample");
    const initial = sharedIds.has(requested) && sampleLoadButtons.find(b=>b.dataset.sample===requested);
    (initial || sampleLoadButtons[0])?.click();
  })();

