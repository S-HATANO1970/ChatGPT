/* 画面と操作状態。分析条件が変わると結果と表示中の選択を更新する。 */
"use strict";

const math = globalThis.LabMath;
const datasets = globalThis.LabData;
const csv = globalThis.LabCsv;
const { colors, fmt, fmtRaw, pct, escape, scatter, histogram, bars } = globalThis.LabCharts;
const view = document.querySelector("#view");
const nav = document.querySelector("#steps");
const pages = [
  ["data", "データの観察", "データの観察", "サンプルやCSVを読み込み、変数の型と分布を確認して分析に使う項目を選びます。"],
  ["cluster", "クラスタリング", "似たものをグループに分ける", "k-means法と階層的クラスタリングで観測対象をまとめ、グループごとの特徴を読み取ります。"],
  ["pca", "主成分分析", "多くの変数を少数の軸にまとめる", "主成分分析（PCA）で情報を2つの軸に要約し、軸の意味とデータの広がりを調べます。"],
  ["factor", "因子分析", "項目の背後にある共通因子を考える", "探索的因子分析（EFA）で項目間の相関を説明する共通因子を探し、負荷量と因子得点を読み取ります。"],
  ["combined", "統合分析", "分類と得点を重ねて見る", "元の変数・主成分得点・因子得点でグループを作り、所属と特徴の変化を調べます。"]
];
const icons = {
  basket: "M3 9h18l-2 10H5L3 9Zm3 0 4-5m8 5-4-5M9 13v3m6-3v3",
  book: "M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14",
  food: "M5 3v6a3 3 0 0 0 6 0V3M8 3v18M18 3c-3 3-3 7-3 10h4m0-10v18",
  star: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9L12 3Z"
};
const requestedSample = new URLSearchParams(location.search).get("sample");
let dataset = datasets.find(item => item.id === requestedSample) ?? datasets[0];
let imported = null, csvError = "", reading = false, importRequest = 0;
const typesByDataset = new WeakMap();
let variableTypes, selected;
let prepared, cluster, projection, clusterError, pcaError;
let k = 3;
let names = [];
let point = null, focus = null;
let dataMode = "raw", histogramColumn = 0, tablePage = 0, pcaMode = "coefficients";
let comparison = null;
const pageSize = 12;

let observation;
const settings = new WeakMap();
const hypotheses = new WeakMap();
function useDataset(next) {
  if (selected) settings.set(dataset, { pcState, km, observation, selected, k, names, dataMode, histogramColumn, tablePage, pcaMode, point, focus });
  dataset = next;
  if (!typesByDataset.has(dataset)) {
    typesByDataset.set(dataset, dataset.features.map((_, i) => canBeNumeric(i) ? "numeric" : "category"));
  }
  variableTypes = typesByDataset.get(dataset);
  const previous = settings.get(next);
  observation = previous?.observation ?? { scale:true, rank:false, pair:[], check:0, left:0, right:1, metric:"euclidean" };
  selected = previous?.selected ?? numericColumns().filter(isSelectable);
  if(!previous && practiceMode && requestedSample==="B" && dataset.id==="B") selected=selected.filter(i=>i!==3);
  k = previous?.k ?? 3;
  km = previous?.km ?? { tree:false, link:"ward", init:"plus", seed:42, runs:12, ids:[], x:0, y:1 };
  histogramColumn = previous?.histogramColumn ?? numericColumns()[0] ?? 0;
  tablePage = previous?.tablePage ?? 0;
  dataMode = previous?.dataMode ?? "raw";
  pcState = previous?.pcState ?? { axes:[0,1], keep:2, names:{} };
  pcaMode = previous?.pcaMode ?? "coefficients";
  recompute();
  if (previous) ({ names, point, focus } = previous);
}

async function importCsv(file) {
  const request = ++importRequest;
  reading = true;
  csvError = "";
  render();
  try {
    if (file.size > csv.limits.bytes) throw new Error("ファイルサイズは2 MB以内にしてください。");
    const data = csv.read(await file.arrayBuffer());
    if (request !== importRequest) return;
    imported = {
      ...data, id: "CSV", title: file.name, tag: "読み込んだ CSV",
      description: "ファイルはこのブラウザ内で処理します。質的変数は元データで確認できます。",
      focus: "どの列を選ぶと、比較したい特徴が見えてくるでしょうか。",
      features: data.titles.map((title, i) => [title, "", data.columns[i].note])
    };
    useDataset(imported);
  } catch (error) {
    if (request === importRequest) csvError = "CSV を読み込めませんでした。 " + error.message;
  } finally {
    if (request === importRequest) {
      reading = false;
      render();
    }
  }
}

function csvHeaders(item) {
  return item.headers ?? item.features.map(([title, units]) =>
    units ? title + "（" + units + "）" : title);
}

function saveCsv(content, filename, mime="text/csv") {
  const url = URL.createObjectURL(new Blob([content], { type: mime+";charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv() {
  const content = csv.result(csvHeaders(dataset), dataset.original ?? dataset.rows, prepared.rowIndices,
    cluster?.labels, fullPca?.scores, record, currentPage()[0]==="combined"?combinedExport:[]);
  saveCsv(content, "data-exploration-" + dataset.id + ".csv");
}

function recompute() {
  prepared = math.prepare(dataset.rows, selected, observation.scale);
  projection = null;
  pcaError = "";
  fullPca=null;
  const signature=JSON.stringify([selected,observation.scale]);
  if(pcState.signature!==signature) pcState.names={};
  pcState.signature=signature;
  try { fullPca = math.pca(prepared.matrix); chooseAxes(); }
  catch (error) { pcaError = error.message; }
  clusterAgain();
}

function clusterAgain(reset = true) {
  kmStop();
  kmIndex=0;
  if (Math.max(km.x,km.y)>=prepared.active.length) { km.x=0; km.y=1; }
  km.ids=km.ids.filter(id=>prepared.rowIndices.includes(id)).slice(0,k);
  if (km.init==="manual" && km.ids.length<k) {
    const used=new Set(km.ids.map(id=>prepared.matrix[prepared.rowIndices.indexOf(id)].join(",")));
    for(const [i,row] of prepared.matrix.entries()) {
      if(!used.has(row.join(","))) {
        km.ids.push(prepared.rowIndices[i]);
        used.add(row.join(","));
        if(km.ids.length===k) break;
      }
    }
  }
  if (reset) {
    names = [];
    focus = point = comparison = null;
  }
  cluster = null;
  clusterError = "";
  try {
    if (!prepared.active.length) throw new Error("ばらつきのある変数を1つ以上選んでください。");
    cluster = km.tree ? treeFit(prepared.matrix) : kmFit(prepared.matrix,true);
  } catch (error) { clusterError = error.message; }
}

function currentPage() {
  return pages.find(page => "#" + page[0] === location.hash) ?? pages[0];
}

function hero(page, step) {
  return `<section class="hero">
    <div class="hero-copy"><p class="eyebrow">STEP ${String(step + 1).padStart(2, "0")} / ${String(pages.length).padStart(2,"0")}</p>
    <h1>${page[2]}</h1><p>${page[3]}</p></div>
    <svg class="hero-art" viewBox="0 0 235 120" aria-hidden="true">
      <defs><pattern id="grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0H0V18" fill="none" stroke="#d7d3ef"/></pattern></defs>
      <rect x="14" y="4" width="210" height="108" rx="12" fill="url(#grid)" stroke="#dbd7f3"/>
      <path d="M35 93h168M35 93V23" stroke="#b7afd9" stroke-width="1.4" stroke-linecap="round"/>
      <ellipse cx="86" cy="73" rx="31" ry="16" transform="rotate(-18 86 73)" fill="#cfc7f6" fill-opacity=".42"/>
      <ellipse cx="159" cy="47" rx="32" ry="17" transform="rotate(-18 159 47)" fill="#b5e5d9" fill-opacity=".54"/>
      <g fill="#6c5cce"><circle cx="64" cy="78" r="4"/><circle cx="80" cy="64" r="4"/><circle cx="83" cy="81" r="3"/><circle cx="96" cy="73" r="4"/><circle cx="105" cy="62" r="4"/><circle cx="74" cy="85" r="2.5"/></g>
      <g fill="#008579"><circle cx="143" cy="49" r="4"/><circle cx="153" cy="38" r="3"/><circle cx="163" cy="52" r="4"/><circle cx="171" cy="43" r="3.5"/><circle cx="181" cy="35" r="4"/></g>
      <circle cx="116" cy="44" r="3.5" fill="#b38ed8"/><circle cx="132" cy="71" r="3" fill="#b38ed8"/>
    </svg>
  </section>`;
}

function table(headers, body, label) {
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${label}"><table aria-label="${label}">
    <thead><tr>${headers.map(title => `<th scope="col">${title}</th>`).join("")}</tr></thead><tbody>${body.map(row =>
      `<tr><th scope="row">${row[0]}</th>${row.slice(1).map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function variable(i) { return escape(dataset.features[i][0]); }
function unit(i) { return dataset.features[i][1] ? "（" + escape(dataset.features[i][1]) + "）" : ""; }
function record(i) { return dataset.id + "-" + String(i + 1).padStart(3, "0"); }
function recordForPoint(i) { return record(prepared.rowIndices[i]); }

function numericColumns() {
  return variableTypes.flatMap((type, i) => type === "numeric" ? [i] : []);
}

function canBeNumeric(i) { return !dataset.columns || dataset.columns[i].numeric; }
function isSelectable(i) { return variableTypes[i] === "numeric" && (!dataset.columns || dataset.columns[i].selectable); }

function displayCell(row, column) {
  if (!dataset.original) return fmt(dataset.rows[row][column]);
  const value = dataset.original[row][column];
  return value.trim() ? `<span class="csv-value">${escape(value)}</span>` : "—";
}

function datasetPreview() {
  const columns = numericColumns();
  const format = dataset.original ? fmtRaw : fmt;
  if (dataMode === "check") return checkPage();
  if (dataMode === "distance") return distancePage();
  if (dataMode === "scale") return scalePage();
  if (dataMode === "corr") return correlationPage(columns);
  if (dataMode === "stats" && !columns.length) return '<p class="note">量的変数がありません。</p>';
  if (dataMode === "stats") {
    const body = columns.map(i => {
      const s = math.distribution(dataset.rows.map(row => row[i]));
      return [variable(i)+unit(i), s.n, s.missing.length, format(s.mean), s.n>1 ? format(s.sd) : "—",
        ...[s.min,s.q1,s.median,s.q3,s.max,s.iqr].map(format)];
    });
    return table(["変数","有効件数","欠損","平均","標本標準偏差","最小","第1四分位数","中央値","第3四分位数","最大","四分位範囲"],body,"基本統計量") +
      '<p class="small muted">変数ごとに欠損を除外しています。四分位範囲は第3四分位数から第1四分位数を引いた値です。</p>';
  }
  if (dataMode === "hist") {
    const picker = columnPicker(dataset.features.map((_,i) => i));
    if (variableTypes[histogramColumn] === "category") return picker + categoryDistribution(histogramColumn);
    const values = dataset.rows.map(row => row[histogramColumn]);
    const s = math.distribution(values);
    return picker + (s.n ? `<h3 class="spaced">ヒストグラム　有効 ${s.n} 件</h3>
      ${histogram(values.filter(Number.isFinite),dataset.features[histogramColumn][0],dataset.features[histogramColumn][1],format)}
      <h3>箱ひげ図</h3>${boxPlot(values,s)}` : "<p>数値がありません。</p>");
  }
  const start = tablePage * pageSize;
  const rows = dataset.rows.slice(start, start + pageSize).map((row, i) =>
    [record(start + i), ...row.map((_, j) => displayCell(start + i, j))]);
  return table(["ID", ...dataset.features.map((_, i) => variable(i) + `<small>${unit(i)}</small>`)], rows, "元データ") +
    `<div class="pager"><span class="muted small">${start + 1}–${Math.min(start + pageSize, dataset.rows.length)} / ${dataset.rows.length} 件</span>
      <div><button class="btn" id="prev" ${start === 0 ? "disabled" : ""}>前へ</button>
      <button class="btn" id="next" ${start + pageSize >= dataset.rows.length ? "disabled" : ""}>次へ</button></div></div>`;
}

const methods = [
  ["cluster", "クラスタリング", "似たものをまとめる", ["A","B"]],
  ["pca", "主成分分析", "変数を要約する", ["B","C","D"]],
  ["factor", "因子分析", "共通因子を考える", ["D"]],
  ["combined", "統合分析", "分類と得点を比べる", ["A","C","D"]]
];
function samplesGuide() {
  return `<details id="sample-guide"><summary>分析別の対応表</summary>
    <p class="small muted">★ おすすめ　○ 利用可能　｜　初期設定での対応です。因子分析は商品評価の2因子から始めるのがおすすめです。顧客データでは不適解を観察できます。</p>
    <div class="guide-scroll"><table><thead><tr><th>目的・手法</th>${datasets.map(d => `<th><button type="button" class="btn" id="guide-${d.id}" data-dataset="${d.id}" aria-pressed="${dataset === d}">${escape(d.title)}</button></th>`).join("")}</tr></thead>
    <tbody>${methods.map(([id, label, goal, best]) => `<tr><th scope="row"><a href="#${id}">${label}</a><small>${goal}</small></th>${datasets.map(d => best.includes(d.id) ? '<td class="star" aria-label="おすすめ">★</td>' : '<td aria-label="利用可能">○</td>').join("")}</tr>`).join("")}</tbody></table></div>
    <p class="small muted">列のデータ名を選び、行の分析名を押すと、その教材で実習を始められます。</p></details>`;
}

function dataPage() {
  return `<section class="section" aria-labelledby="datasets-title">
    <div class="section-head"><h2 id="datasets-title">データセットを選択</h2><span class="pill neutral">すべて教材用の架空データ</span></div>
    ${samplesGuide()}
    <div class="dataset-grid">${datasets.map(item => `<div class="dataset-card"><button type="button" class="dataset" id="dataset-${item.id}" data-dataset="${item.id}" aria-pressed="${item === dataset}">
      <span class="dataset-top"><span class="dataset-icon"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[item.icon]}"/></svg></span><span class="choice" aria-hidden="true"></span></span>
      <strong>${item.title}</strong><span class="dataset-meta">${item.rows.length}件 · ${item.features.length}変数</span>
      <span class="topics">${methods.filter(m => m[3].includes(item.id)).map(([id,label]) => `<span data-tone="${id}">${label}</span>`).join("")}</span></button>
      <button type="button" class="btn sample-download" data-sample-download="${item.id}" aria-label="${escape(item.title)}の元データを CSV で保存">元データ CSV ↓</button></div>`).join("")}</div>
    <div class="context csv-controls">
      <div><label for="csv-file">CSV を読み込む</label><p class="muted small" id="csv-format">UTF-8 / Shift_JIS・カンマ区切り・先頭行に列名。2 MB、2,000件、50列まで。</p></div>
      <input id="csv-file" type="file" accept=".csv,text/csv" aria-describedby="csv-format">
      ${imported ? `<button class="btn" id="dataset-CSV" data-dataset="CSV" aria-pressed="${dataset === imported}">読み込んだ CSV を表示</button>` : ""}
      ${reading ? '<span role="status">読み込み中…</span>' : ""}
    </div>
    ${csvError ? errorBox(csvError) : ""}
  </section>
  <div class="section grid">
    <section class="panel">
      <h2>${escape(dataset.title)}</h2>
      <div class="pills"><span class="pill">${dataset.original ? "読み込んだ CSV" : "PatternLab・DataLab 共通教材"}</span><span class="pill neutral">${dataset.rows.length} 件</span></div>
      <p class="muted small">${dataset.description}</p><p class="focus">${dataset.focus}</p>
      <div class="section-head spaced"><h3>変数一覧</h3><span class="pill" aria-live="polite">${selected.length} / ${dataset.features.length} 選択</span></div>
      <p class="muted small">変数の型を設定し、分析に使う量的変数にチェックを入れます。</p>
      ${scaleControl()}
      <div class="controls spaced"><button class="btn" id="select-all">すべて選択</button><button class="btn" id="select-none">すべて解除</button></div>
      ${preparedNote()}
      <ul class="checklist">${dataset.features.map((feature, i) => `<li class="variable-row">
        <label><input id="feature-${i}" type="checkbox" data-feature="${i}" ${selected.includes(i) ? "checked" : ""} ${isSelectable(i) ? "" : "disabled"}><span>${variable(i)}${unit(i)}<small>${escape(feature[2])}</small></span></label>
        <select id="type-${i}" data-type-index="${i}" aria-label="${variable(i)}の型">
          <option value="numeric" ${variableTypes[i] === "numeric" ? "selected" : ""} ${canBeNumeric(i) ? "" : "disabled"}>量的変数</option>
          <option value="category" ${variableTypes[i] === "category" ? "selected" : ""}>質的変数</option>
        </select></li>`).join("")}</ul>
      ${dataset.original ? '<p class="small muted">空欄、NA、N/A、NULL、NaN は欠損として扱います。基本統計量と分布は列ごとの有効値を使用します。</p>' : ""}
      ${selected.length < 2 ? '<p class="note small">PCA を行うには変数を2つ以上選んでください。</p>' : ""}
      <h3 class="spaced">目的から分析を選ぶ</h3><div class="method-list">${methods.map(([id,label,goal]) => `<a href="#${id}" data-tone="${id}"><small>${goal}</small>${label}</a>`).join("")}</div>
    </section>
    <section class="panel">
      <h2>データの中身</h2>
      <p class="muted small">分布と関連を観察し、選択した変数で標準化や距離の変化を試せます。</p>
      <div class="subnav" aria-label="データの表示">${[["raw","元データ"],["stats","基本統計量"],["hist","分布・箱ひげ図"],["corr","相関行列"],["check","欠損・外れ値"],["scale","標準化"],["distance","距離の比較"]].map(([id, name]) => `<button id="mode-${id}" data-mode="${id}" aria-pressed="${dataMode === id}">${name}</button>`).join("")}</div>
      ${datasetPreview()}
    </section>
  </div>`;
}

function analysisSettings(withK, factor=false) {
  return `<aside class="panel settings"><h2>分析の設定</h2>
    ${withK ? `${methodControls()}<div class="controls spaced"><label for="cluster-k">クラスタ数 K</label><select id="cluster-k">${[2,3,4,5,6].map(value =>
      `<option ${k === value ? "selected" : ""}>${value}</option>`).join("")}</select><button class="btn primary" id="run">再分析</button></div>${km.tree ? "" : kmControls()}` : ""}
    <div class="section-head spaced"><h3>使用する変数</h3><span class="pill">${prepared.active.length} 変数</span></div>
    ${factor ? factorControls() : scaleControl()}
    <ul class="checklist">${dataset.features.map((_,i) => `<li><label><input id="feature-${i}" type="checkbox" data-feature="${i}" ${selected.includes(i) ? "checked" : ""} ${isSelectable(i) ? "" : "disabled"}><span>${variable(i)}${unit(i)}${isSelectable(i) ? "" : "<small>分析対象外</small>"}</span></label></li>`).join("")}</ul>
    <p class="small muted">有効データ　${prepared.matrix.length} / ${dataset.rows.length} 件</p>
    <a class="btn spaced" href="#data">型と分布を確認</a></aside>`;
}

function scaleLabel() { return observation.scale ? "標準化後" : "元の尺度"; }

function context() {
  return `
    ${prepared.excluded.length ? `<p class="note">分析から除外した変数（分散を計算できないか、ばらつきがない変数）　${prepared.excluded.map(variable).join("、")}</p>` : ""}
    ${prepared.matrix.length < dataset.rows.length ? `<p class="note">選択した変数に欠損がある ${dataset.rows.length - prepared.matrix.length} 件を分析から除外しました。</p>` : ""}`;
}

function errorBox(message) {
  return `<p class="error" role="alert">${escape(message)}</p>`;
}

function clusterName(i) {
  const base = "クラスタ " + (i + 1);
  return names[i] ? base + " · " + names[i] : base;
}

function marker(i) { return `<span class="dot" style="--cluster:${colors[i]}" aria-hidden="true"></span>`; }

function metric(label, value, caption, color) {
  return `<div class="metric"${color ? ` style="--cluster:${color}"` : ""}><span>${label}</span><b>${value}</b><span>${caption}</span></div>`;
}

function clusterMetrics(cluster,clusterName) {
  const counts = Array(k).fill(0);
  cluster.labels.forEach(i => { counts[i]++; });
  return `<div class="metrics" aria-label="クラスタの件数と構成比">${counts.map((count, i) =>
    metric(escape(clusterName(i)), count + " 件", "全体の " + pct(count / cluster.labels.length), colors[i])).join("")}</div>`;
}

function heatColor(value) {
  const mix = Math.min(1, Math.abs(value) / 1.7);
  const target = value < 0 ? [155, 188, 240] : [237, 178, 145];
  return `rgb(${target.map(channel => Math.round(247 + (channel - 247) * mix)).join(",")})`;
}

function profile(cluster,clusterName) {
  // Regardless of fitting scale, compare cluster means in sample SD units.
  const normalized = cluster.centers.map(center => center.map((v,j) =>
    observation.scale ? v : (v-prepared.stats[j].mean)/prepared.stats[j].sd));
  const headers = ["変数", ...cluster.centers.map((_, i) => marker(i) + escape(clusterName(i)))];
  const heat = prepared.active.map((column, j) => [
    variable(column), ...normalized.map(center => {
      const value = center[j];
      return `<span class="heat" style="background:${heatColor(value)}">${value >= .005 ? "+" : ""}${fmt(value)}</span>`;
    })
  ]);
  const raw = prepared.active.map(column => [
    variable(column) + unit(column), ...cluster.centers.map((_, label) => (dataset.original ? fmtRaw : fmt)(math.summarize(
      prepared.rowIndices.filter((__, i) => cluster.labels[i] === label).map(i => dataset.rows[i][column])).mean))
  ]);
  const features = normalized.map((center, label) => {
    const sorted = center.map((value, j) => ({ value, column: prepared.active[j] }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const top = sorted.slice(0, 2).filter(item => Math.abs(item.value) >= .1);
    return `<li>${marker(label)}<strong>${escape(clusterName(label))}</strong>　${top.length
      ? top.map(({ column, value }) => `${variable(column)}が全体平均より${value > 0 ? "高め" : "低め"}（${value > 0 ? "+" : ""}${fmt(value)}）`).join("、")
      : "どの変数も、平均値は全体平均に近いです。"}</li>`;
  });
  return `<section class="panel section">
    <div class="section-head"><h2>クラスタ別の特徴を比較</h2><span class="heat-key">低い <i></i> 高い</span></div>
    <p class="muted small">分析時の設定にかかわらず、比較用のセルは標準化したクラスタ平均です。0 は分析対象全体の平均で、+1 は標準偏差1つ分だけ高いことを表します。</p>
    <div class="spaced">${table(headers, heat, "クラスタ別の標準化平均")}</div>
    <h3 class="spaced">全体平均との差が大きい変数</h3><ul class="feature-summary">${features.join("")}</ul>
    <details><summary>元の単位でクラスタ平均を見る</summary><div class="spaced">${table(headers, raw, "クラスタ別の元の単位での平均")}</div></details>
  </section>`;
}

function questions(items) {
  return `<aside class="panel section questions"><p class="eyebrow">OBSERVE &amp; DISCUSS</p><h2>結果を見て考えよう</h2><ul>${items.map(item => `<li>${item}</li>`).join("")}</ul></aside>`;
}

function clusterPage() {
  return context() + (cluster ? (km.tree ? treePanel() : kmPanel()) + clusterMetrics(cluster,clusterName) + profile(cluster,clusterName) +
    questions([
      dataset.focus,
      "2つのクラスタを選ぶと、どの変数の平均値に一番大きな違いがありますか。",
      "K を1つ増やすと、各クラスタの人数や特徴はどう変わりますか。"
    ]) + `<div class="equal section">
      <section class="panel"><h2>特徴に名前をつける</h2><p class="muted small">番号はグループを区別する記号です。表で見つけた特徴を、自分の言葉で表してみましょう。</p>
        ${cluster.centers.map((_, i) => `<div class="name-row"><label for="name-${i}">${marker(i)}クラスタ ${i + 1}</label><input id="name-${i}" type="text" data-name="${i}" maxlength="26" value="${escape(names[i] ?? "")}" placeholder="任意の名前"></div>`).join("")}
        <button class="btn spaced" id="save-names">名前を反映</button>
      </section>
      <section class="panel">${km.tree ? `<h2>樹形図の読み方</h2><p>枝の左右の並びには順位の意味はありません。合流する高さに注目し、結合法を変えて同じ点が一緒にまとまるか調べましょう。</p>` : `<h2>K-means の読み方</h2><p class="muted">選んだ変数で似た点をまとめます。分類の見え方は K や使う変数によって変わります。</p>
        <details><summary>標準化と初期中心</summary><p class="small">各変数から平均を引いて標準偏差で割り、単位の違いによる影響を抑えます。初期中心を変えると、収束先が変わることがあります。試行回数を1回にしてシードを変え、最終 SSE を比較してみましょう。</p></details>`}
        <div class="actions"><a class="btn primary" href="#pca">PCAへ →</a></div>
      </section></div>` : errorBox(clusterError));
}

function pointDetails(withClusters) {
  if (point === null) return '<p class="muted small">散布図の点をクリックするか、上の ID を選ぶと元の値を確認できます。</p>';
  const index = prepared.rowIndices[point];
  const [a, b] = projection.scores[point];
  const label = withClusters ? cluster.labels[point] : null;
  return `<p class="spaced"><strong>${record(index)}</strong>${label === null ? "" : " · " + marker(label) + escape(clusterName(label))}</p>
    <p class="muted small">PC${pcState.axes[0]+1} ${fmt(a)}　PC${pcState.axes[1]+1} ${fmt(b)}</p>
    <dl class="point-values">${dataset.rows[index].map((_, j) =>
      `<dt>${variable(j)}</dt><dd>${displayCell(index, j)}${unit(j)}</dd>`).join("")}</dl>${pcScores(point)}`;
}

function scatterPanel(withClusters) {
  const legend = withClusters ? `<div class="legend" aria-label="強調するクラスタを選択">
    <button id="focus-all" data-focus="all" aria-pressed="${focus === null}">すべて</button>
    ${cluster.centers.map((_, i) => `<button id="focus-${i}" data-focus="${i}" aria-pressed="${focus === i}">${marker(i)}${escape(clusterName(i))}</button>`).join("")}
  </div>` : "";
  return `<div class="section grid results-grid">
    <section class="panel">
      <h2>PCA 散布図</h2><p class="muted small">1点が元データの1件を表します。${withClusters ? `色は${scaleLabel()}の変数による分類です。` : "縦軸と横軸は選択した変数の組み合わせです。"}</p>
      ${pcAxes()}${legend}
      ${scatter(projection.scores, projection.components, withClusters ? cluster.labels : null, recordForPoint, withClusters ? focus : null, point)}
    </section>
    <aside class="panel"><h2>点の元データ</h2><div class="controls spaced"><label for="point-select">データ ID</label><select id="point-select">
      <option value="">選択してください</option>${projection.scores.map((_, i) => `<option value="${i}" ${point === i ? "selected" : ""}>${recordForPoint(i)}</option>`).join("")}</select></div>
      <div aria-live="polite">${pointDetails(withClusters)}</div>
    </aside>
  </div>`;
}

function pcaPage() {
  if (!projection) return context() + errorBox(pcaError);
  const [pc1, pc2] = projection.components;
  const cumulative = pc1.ratio + pc2.ratio;
  const mode = pcaMode === "coefficients" ? "係数" : "負荷量";
  return context() + `<div class="metrics">
    ${metric("元の変数", prepared.active.length + " → 2", "分析に使った変数数 → 表示する軸の数")}
    ${metric("横軸 · PC"+pc1.number, pct(pc1.ratio), "寄与率")}
    ${metric("縦軸 · PC"+pc2.number, pct(pc2.ratio), "寄与率")}
    ${metric("表示する2軸", pct(cumulative), "寄与率の合計")}
  </div><p class="note">${scaleLabel()}の変数の分散の約 <strong>${pct(cumulative)}</strong> を、この2つの軸で表現しています。</p>` +
    pcSpectrum() + scatterPanel(false) + pcCircle() + `<section class="panel section">
    <h2>主成分の軸は何を表す？</h2>
    <p class="muted">PCA は元の変数を組み合わせて新しい軸を作ります。棒が長い変数と、正負の組み合わせに注目しましょう。</p>
    <div class="subnav" aria-label="主成分と変数の関係の表示">${[["coefficients","係数"],["loadings","負荷量"]].map(([id, title]) =>
      `<button id="pca-${id}" data-pca-mode="${id}" aria-pressed="${id === pcaMode}">${title}</button>`).join("")}</div>
    <div class="equal">${projection.components.map((component, i) => {
      const values = component[pcaMode];
      const top = values.map((value, j) => ({ value, j })).filter(item => item.value !== null && Math.abs(item.value) > .01)
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 3);
      return `<div><h3>第${component.number}主成分（PC${component.number}）</h3><label>軸の名前 <input type="text" maxlength="24" data-pc-name="${component.number}" value="${escape(pcState.names[component.number]??"")}" placeholder="特徴を自分の言葉で" style="max-width:100%"></label>
      ${bars(prepared.active.map(j => dataset.features[j][0]), values, mode, "PC" + component.number)}
      <p class="small muted">${top.length ? "絶対値が大きい項目　" + top.map(item =>
        variable(prepared.active[item.j]) + "（" + (item.value > 0 ? "+" : "") + fmt(item.value) + "）").join("、")
        : "この軸の得点にばらつきがない場合、負荷量は定義できません。"}</p></div>`;
    }).join("")}</div>
    <details><summary>係数・負荷量・符号について</summary><p class="small">係数は${scaleLabel()}の各変数から主成分得点を作るときの重みです。ここでの負荷量は各変数と主成分得点との相関係数です。主成分の符号は軸ごとに反転できます。ここでは絶対値が最大の係数を正にそろえています。</p></details>
  </section>` + questions([
    "横軸で棒が長い変数には、どんな共通点がありますか。横軸に名前をつけるなら何と呼びますか。",
    "縦軸で正の項目と負の項目を見比べると、得点が高いデータはどんな特徴を持ちそうですか。",
    "2軸で表しきれなかった分散はどのくらいでしょうか。"
  ]) + '<div class="actions"><button class="btn" id="csv-download">全主成分得点を含む結果CSVを保存</button><a class="btn" href="#factor">因子分析へ</a><a class="btn primary" href="#combined">統合分析へ →</a></div>';
}

function factorPage() {
  const hypothesis = hypotheses.get(dataset) ?? "";
  return context() + `
    ${dataset.id!=="D"?'<div class="actions section"><button class="btn" data-dataset="D">おすすめ教材「商品評価」に切り替える</button></div>':""}
    <section class="panel"><h2>観測できる項目から仮説を立てる</h2>
    <p>因子分析では、項目間の相関を少数の共通因子で説明できるかを調べます。ここでは計算の前に、項目と因子の関係を予想します。</p>
    <p class="focus">例えば商品評価で「品質評価」「耐久性」「機能性」が一緒に高くなるなら、背景にはどんな共通の特徴があるでしょうか。</p>
    <label class="hypothesis-label" for="hypothesis">自分の仮説　共通因子の名前と関連しそうな項目</label>
    <textarea id="hypothesis" rows="4" maxlength="1000" placeholder="例：実用性 → 品質評価、耐久性、機能性">${escape(hypothesis)}</textarea>
    <p class="small muted">メモは教材ごとにこのページを開いている間だけ保持します。</p>
    <details><summary>主成分分析との違い</summary><p>主成分分析では、観測した変数を組み合わせて、データのばらつきをよく表す軸を作ります。因子分析では、項目に共通する変動と項目固有の変動を分けて考えます。</p></details>
    </section>
    ${factorResults()}
    <div class="actions spaced"><a class="btn" href="#pca">主成分分析で項目を確認</a><a class="btn primary" href="#combined">統合分析へ →</a></div>`;
}

view.addEventListener("input", event => {
  if (event.target.id === "hypothesis") hypotheses.set(dataset, event.target.value);
});

const renderPage = { factor: factorPage, data: dataPage, cluster: clusterPage, pca: pcaPage, combined: combinedPage };

function render(preserveFocus = true) {
  kmStop();
  const focusId = preserveFocus && view.contains(document.activeElement) ? document.activeElement.id : null;
  const openDetails = preserveFocus ? [...view.querySelectorAll("details")].map(detail => detail.open) : [];
  const page = currentPage();
  nav.innerHTML = pages.map(([id, name], index) =>
    `<a class="step" href="#${id}" ${id === page[0] ? 'aria-current="step"' : ""}><span class="step-no">${String(index + 1).padStart(2, "0")}</span>${name}</a>`).join("");
  const id = page[0];
  document.documentElement.dataset.page = id;
  document.title = "PatternLab｜" + page[1];
  const current = `<div class="context active-data"><div><span class="muted small">使用中のデータセット</span> <strong>${escape(dataset.title)}</strong> <span class="muted small">· ${dataset.rows.length} 件 · ${dataset.features.length} 変数</span></div>
    ${id !== "data" ? '<a class="btn" href="#data">データの観察へ</a>' : ""}</div>`;
  const content = renderPage[id]();
  view.innerHTML = hero(page, pages.indexOf(page)) + current + lessonPanel(id) +
    (["cluster","pca","factor","combined"].includes(id) ? '<div class="analysis-layout section">' + analysisSettings(id==='cluster'||id==='combined',id==='factor') + '<div class="analysis-main">' + content + '</div></div>' : content);
  view.querySelectorAll("details").forEach((detail, i) => {
    if (!detail.closest("#lab-lesson") && openDetails[i] && (detail.id !== "advanced" || cluster && projection)) detail.open = true;
  });
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}

view.addEventListener("click", event => {
  const control = event.target.closest("button, [data-point]");
  if (!control) return;
  if (["fa-save","fa-loadings","fa-scores"].includes(control.id)) return factorAction(control.id);
  if (control.id === "tree-detail") { km.detail=!km.detail; } else if (control.dataset.sampleDownload) {
    const item = datasets.find(sample => sample.id === control.dataset.sampleDownload);
    saveCsv(csv.write(csvHeaders(item), item.rows), "sample-" + item.id + "-" + item.title + ".csv");
    return;
  } else if (control.dataset.dataset) {
    const next = control.dataset.dataset === "CSV" ? imported : datasets.find(item => item.id === control.dataset.dataset);
    importRequest++;
    reading = false;
    csvError = "";
    if (next && next !== dataset) useDataset(next);
  } else if (control.id === "select-all" || control.id === "select-none") {
    selected = control.id === "select-all" ? numericColumns().filter(isSelectable) : [];
    recompute();
  } else if (control.dataset.check !== undefined) {
    observation.check = Number(control.dataset.check);
  } else if (control.dataset.jump !== undefined) {
    const i = Number(control.dataset.jump);
    tablePage = Math.floor(i / pageSize);
    dataMode = "raw";
    render(false);
    const cell = view.querySelector('table[aria-label="元データ"]').tBodies[0].rows[i%pageSize].cells[observation.check+1];
    cell.classList.add("observed-cell");
    cell.tabIndex = -1;
    cell.focus();
    cell.scrollIntoView({block:"nearest",inline:"nearest"});
    return;
  } else if (control.dataset.pair) {
    observation.pair = control.dataset.pair.split(",").map(Number);
    const wrap = control.closest(".table-wrap");
    const {scrollLeft,scrollTop} = wrap;
    render();
    view.querySelector(".corr-grid .table-wrap").scrollTo(scrollLeft,scrollTop);
    return;
  } else if (control.dataset.mode) {
    dataMode = control.dataset.mode;
  } else if (control.dataset.pcaMode) {
    pcaMode = control.dataset.pcaMode;
  } else if (control.dataset.focus !== undefined) {
    focus = control.dataset.focus === "all" ? null : Number(control.dataset.focus);
  } else if (control.dataset.point !== undefined) {
    point = Number(control.dataset.point);
    if(control.closest("#changed-list")){
      render();
      const picker=view.querySelector("#point-select");
      picker.focus({preventScroll:true});
      picker.scrollIntoView({block:"center"});
      return;
    }
  } else if (control.id === "prev" || control.id === "next") {
    tablePage += control.id === "next" ? 1 : -1;
  } else if (control.id === "run") {
    clusterAgain(false);
  } else if (control.id === "save-names") {
    names = [...view.querySelectorAll("[data-name]")].map(input => input.value.trim());
  } else if (control.id === "compare") {
    combinedStates.get(dataset).source="pair";
  } else if (control.id === "csv-download") {
    downloadCsv();
    return;
  } else { return; }
  render();
});

view.addEventListener("input", event=>{
  const id=event.target.dataset.pcName;
  if(id) {
    const name=event.target.value.trim();
    pcState.names[id]=name;
    document.getElementById("pc-title-"+id).textContent=name?"（"+name+"）":"";
  }
});
view.addEventListener("change", event => {
  const input = event.target;
  if (input.id === "csv-file") {
    if (input.files[0]) return importCsv(input.files[0]);
    return;
  } else if (input.id.startsWith("mix-")) {
    const key=input.id.slice(4);
    combinedStates.get(dataset)[key]=key==="centers"?input.checked:input.value;
  } else if (["fa-count","fa-rotation","fa-threshold"].includes(input.id)) {
    factorState()[input.id.slice(3)]=input.id==="fa-rotation"?input.value:Number(input.value);
  } else if (input.id==="pc-keep") {
    pcState.keep=Number(input.value);
  } else if (input.id==="pc-x" || input.id==="pc-y") {
    const i=input.id==="pc-x"?0:1, v=Number(input.value);
    if(pcState.axes[1-i]===v) pcState.axes.reverse();
    else pcState.axes[i]=v;
    chooseAxes();
  } else if (input.id === "standardize") {
    observation.scale = input.checked;
    recompute();
  } else if (input.id === "corr-kind") {
    observation.rank = input.value === "spearman";
  } else if (input.id === "distance-metric") {
    observation.metric = input.value;
  } else if (input.id === "distance-left" || input.id === "distance-right") {
    const key = input.id === "distance-left" ? "left" : "right";
    const other = key === "left" ? "right" : "left";
    if (Number(input.value) === observation[other]) observation[other] = observation[key];
    observation[key] = Number(input.value);
  } else if (input.dataset.feature !== undefined) {
    selected = [...view.querySelectorAll("[data-feature]:checked")].map(item => Number(item.dataset.feature));
    recompute();
  } else if (input.dataset.typeIndex !== undefined) {
    const index = Number(input.dataset.typeIndex);
    variableTypes[index] = input.value;
    selected = selected.filter(isSelectable);
    if (isSelectable(index) && !selected.includes(index)) {
      selected = [...selected, index].sort((a, b) => a - b);
    }
    const columns = numericColumns();
    if (!columns.includes(histogramColumn)) histogramColumn = columns[0] ?? 0;
    recompute();
  } else if (input.id === "cluster-method" || input.id === "tree-link") {
    if(input.id==="cluster-method") km.tree=input.value==="tree";
    else km.link=input.value;
    clusterAgain();
  } else if (input.id === "cluster-k" || input.id === "tree-k") {
    k = Number(input.value);
    clusterAgain();
  } else if (input.id === "point-select") {
    point = input.value === "" ? null : Number(input.value);
  } else if (input.id === "hist-var") {
    histogramColumn = Number(input.value);
  } else { return; }
  render();
});

document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault();
  view.focus();
});

window.addEventListener("hashchange", () => {
  render(false);
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

useDataset(dataset);
render(false);
