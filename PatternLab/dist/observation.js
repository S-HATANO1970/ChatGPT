/* Data exploration views called by app.js after initialization. */
"use strict";

function boxPlot(values, s) {
  if (!s.n) return "<p>有効な数値がありません。</p>";
  const x = v => s.max === s.min ? 310 : 48 + (v-s.min)/(s.max-s.min)*524;
  return `<svg class="chart" viewBox="0 0 620 96" role="img" aria-label="箱ひげ図">
    <path d="M${x(s.low)} 24v28m0 -14H${x(s.high)}m0 -14v28" stroke="#215bbf" stroke-width="2"/>
    <rect x="${x(s.q1)}" width="${x(s.q3)-x(s.q1)}" y="14" height="48" fill="#dfebff" stroke="#215bbf" stroke-width="2"/>
    <path d="M${x(s.median)} 14v48" stroke="#183577" stroke-width="3"/>
    ${s.outliers.map(i => `<circle cx="${x(values[i])}" cy="38" r="4" fill="#c75109"><title>${record(i)} · ${fmtRaw(values[i])}</title></circle>`).join("")}
    ${(s.min === s.max ? [s.min] : [s.min,s.max]).map(v => `<text x="${x(v)}" y="83" text-anchor="middle">${fmtRaw(v)}</text>`).join("")}</svg>
    <p class="small">第1四分位数 ${fmtRaw(s.q1)}　中央値 ${fmtRaw(s.median)}　第3四分位数 ${fmtRaw(s.q3)}</p>
    <p class="small muted">箱は中央50%の範囲、箱内の線は中央値です。ひげは外れ値候補を除いた両端まで伸び、橙色の点は外れ値候補です。</p>`;
}

function columnPicker(columns) {
  return `<label for="hist-var">変数</label> <select id="hist-var">${columns.map(i =>
    `<option value="${i}" ${i===histogramColumn ? "selected" : ""}>${variable(i)}${unit(i)}</option>`).join("")}</select>`;
}

function missingRows(j) {
  return dataset.original ? dataset.original.flatMap((row,k) => /^(?:|NA|N\/A|NULL|NaN)$/i.test(row[j].trim()) ? [k] : []) : [];
}

function categoryDistribution(j) {
  const missing = new Set(missingRows(j));
  const n = dataset.rows.length - missing.size;
  const counts = new Map();
  dataset.rows.forEach((row,k) => {
    if (missing.has(k)) return;
    const label = dataset.original ? dataset.original[k][j].trim() : String(row[j]);
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  return `<h3 class="spaced">カテゴリー別の分布</h3>
    <p class="small muted">有効 ${n} 件・欠損 ${missing.size} 件。割合は有効件数を基準に計算します。</p>` +
    (n ? table(["カテゴリー","件数","割合"], [...counts].sort((a,b)=>b[1]-a[1]).map(([label,count]) =>
      [escape(label),count,`<span class="share" style="--share:${100*count/n}%">${pct(count/n)}</span>`]), "カテゴリー別の度数") : "");
}

function checkPage() {
  const all = dataset.features.map((_,i) => i);
  const i = observation.check;
  const items = all.map(j => {
    if (variableTypes[j] === "numeric") return math.distribution(dataset.rows.map(row => row[j]));
    const missing = missingRows(j);
    return {missing, outliers:[]};
  });
  const selectedStats = items[i];
  const ids = new Set(selectedStats.missing);
  const issues = [...ids, ...selectedStats.outliers].sort((a,b)=>a-b);
  return table(["変数","欠損数","欠損率","外れ値候補"], items.map((s,j) => [
    `<button class="btn" id="check-${j}" data-check="${j}" aria-pressed="${i===j}">${variable(j)}</button>`,
    s.missing.length, pct(s.missing.length/dataset.rows.length), s.n ? s.outliers.length : "—"
  ]), "変数別の欠損と外れ値") +
    `<h3 class="spaced">${variable(i)}の確認</h3>
    <p class="small muted">変数名を選ぶと該当する行を確認できます。欠損行は分析に使う変数の組み合わせに応じて除外します。</p>
    ${selectedStats.n ? `<p class="small">四分位範囲の1.5倍を箱の両端から広げた範囲（${fmtRaw(selectedStats.lower)} ～ ${fmtRaw(selectedStats.upper)}）の外を候補とします。自動では除外しません。</p>` : ""}
    ${issues.length ? table(["元データへ","種類","値"], issues.map(k => [
      `<button class="btn" data-jump="${k}">${record(k)}</button>`, ids.has(k) ? "欠損" : "外れ値候補", displayCell(k,i)
    ]), "該当行") : "<p>該当する行はありません。</p>"}`;
}

function pairScatter(x, y) {
  const valid = dataset.rows.flatMap((row,i) => Number.isFinite(row[x]) && Number.isFinite(row[y]) ? [i] : []);
  if (!valid.length) return "<p>両方に値のある行がありません。</p>";
  function axis(j) {
    const values = valid.map(i => dataset.rows[i][j]);
    const lo = Math.min(...values), hi = Math.max(...values);
    return {lo, hi, pos: i => hi===lo ? .5 : (dataset.rows[i][j]-lo)/(hi-lo)};
  }
  const a = axis(x), b = axis(y);
  return `<svg class="chart" viewBox="0 0 620 350" role="img" aria-label="${variable(x)}と${variable(y)}の散布図">
    ${[0,.25,.5,.75,1].map(t => `<path d="M${92+454*t} 25V285M92 ${285-260*t}H546" stroke="#d8e1ef"/>
    ${a.lo!==a.hi || t===.5 ? `<text x="${92+454*t}" y="310" text-anchor="middle">${fmtRaw(a.lo+t*(a.hi-a.lo))}</text>` : ""}
    ${b.lo!==b.hi || t===.5 ? `<text x="85" y="${290-260*t}" text-anchor="end">${fmtRaw(b.lo+t*(b.hi-b.lo))}</text>` : ""}`).join("")}
    ${valid.map(i => `<circle cx="${92+454*a.pos(i)}" cy="${285-260*b.pos(i)}" r="4" fill="#215bbf" opacity=".62"><title>${record(i)} · ${fmtRaw(dataset.rows[i][x])}, ${fmtRaw(dataset.rows[i][y])}</title></circle>`).join("")}
    </svg>`;
}

function correlationPage(columns) {
  if (columns.length < 2) return "<p>相関を見るには量的変数が2つ以上必要です。</p>";
  let [y,x] = observation.pair;
  if (!columns.includes(y) || !columns.includes(x)) [y,x] = columns;
  const matrix = columns.map(() => []);
  columns.forEach((a,i) => columns.slice(0,i+1).forEach((b,j) => {
    matrix[i][j] = matrix[j][i] = math.correlation(dataset.rows,a,b,observation.rank);
  }));
  const info = matrix[columns.indexOf(y)][columns.indexOf(x)];
  const label = r => r===null ? "—" : r.toFixed(3);
  return `<div class="controls"><label for="corr-kind">相関係数</label>
    <select id="corr-kind"><option value="pearson">Pearson</option><option value="spearman" ${observation.rank ? "selected" : ""}>Spearman（順位）</option></select>
    <span class="heat-key">負 <i></i> 正</span></div>
    <p class="small muted">量的変数をすべて表示します。欠損はペアごとに除外します。値が一定または有効件数が2件未満のときは「—」です。</p>
    <div class="corr-grid">${table(["変数",...columns.map(variable)],columns.map((a,i) => [variable(a), ...columns.map((b,j) => {
      const {r,n} = matrix[i][j];
      const text = label(r) + "<small>n = " + n + "</small>";
      if (a===b) return text;
      return `<button id="pair-${a}-${b}" data-pair="${a},${b}" aria-pressed="${a===y && b===x}" style="background:${heatColor((r ?? 0)*1.7)}">${text}</button>`;
    })]),"相関行列")}</div>
    <h3 class="spaced">散布図　${observation.rank ? "ρ" : "r"} = ${label(info.r)}（${info.n}件）</h3>
    <p class="small">横軸　${variable(x)}${unit(x)}　縦軸　${variable(y)}${unit(y)}</p>
    <p class="small muted">セルを選ぶと、対応する元の値を表示します。相関の強さだけで因果関係は判断できません。</p>
    ${pairScatter(x,y)}`;
}

function scaleControl() {
  return `<label class="scale-toggle"><input type="checkbox" id="standardize" ${observation.scale ? "checked" : ""}>標準化して分析する</label>
    <p class="small muted">クラスタリング・主成分分析・統合分析に共通です。変数や標準化を変更するとクラスタ名はリセットされます。</p>`;
}

function preparedNote() {
  return `<p class="small muted">選択変数に欠損のない ${prepared.rowIndices.length} 件を使用します。定数列などは除きます。</p>
    ${prepared.excluded.length ? `<p class="note">除外した変数　${prepared.excluded.map(variable).join("、")}</p>` : ""}`;
}

function scalePage() {
  const {active,stats,raw,z} = prepared;
  if (!active.length) return preparedNote() + "<p>ばらつきのある量的変数を選んでください。</p>";
  if (!active.includes(histogramColumn)) histogramColumn = active[0];
  const j = active.indexOf(histogramColumn), s = stats[j];
  const name = dataset.features[histogramColumn][0];
  const rawValues = raw.map(row => row[j]), scaled = z.map(row => row[j]);
  const index = Math.max(0, prepared.rowIndices.indexOf(observation.left));
  return preparedNote() + columnPicker(active) + `
    <div class="note"><strong>標準化した値 z ＝（元の値 − 平均）÷ 標本標準偏差</strong>
    <p>${recordForPoint(index)}　（${fmtRaw(rawValues[index])} − ${fmtRaw(s.mean)}）÷ ${fmtRaw(s.sd)} ≈ ${fmt(scaled[index])}</p></div>
    <h3>元の値　平均 ${fmtRaw(s.mean)} ・ 標準偏差 ${fmtRaw(s.sd)}</h3>
    ${histogram(rawValues,name,dataset.features[histogramColumn][1],fmtRaw)}
    <h3>標準化後　平均 0 ・ 標準偏差 1</h3>
    ${histogram(scaled,name,"標準化後",fmt)}
    <p class="small muted">横軸の目盛りが変わっても、分布の形や値の大小関係は変わりません。</p>
    ${table(["ID","元の値","標準化後"], rawValues.map((v,i) => [recordForPoint(i),fmtRaw(v),fmt(scaled[i])]),"標準化前後の値")}`;
}

function distancePage() {
  const {active,rowIndices,raw,z} = prepared;
  if (!active.length || raw.length < 2) return preparedNote() + "<p>比較には有効な2件と、ばらつきのある量的変数が必要です。</p>";
  const o = observation;
  if (!rowIndices.includes(o.left)) o.left = rowIndices[0];
  if (!rowIndices.includes(o.right) || o.left===o.right) o.right = rowIndices.find(v => v !== o.left);
  const a = rowIndices.indexOf(o.left), b = rowIndices.indexOf(o.right);
  const select = key => `<select id="distance-${key}">${rowIndices.map(i => `<option value="${i}" ${i===o[key] ? "selected" : ""}>${record(i)}</option>`).join("")}</select>`;
  const before = math.distanceParts(raw[a],raw[b],o.metric);
  const after = math.distanceParts(z[a],z[b],o.metric);
  const manhattan = o.metric==="manhattan";
  const bar = value => `<span class="share" style="--share:${value*100}%">${pct(value)}</span>`;
  return preparedNote() + `<div class="controls spaced">
    <label for="distance-left">対象A</label>${select("left")}<label for="distance-right">対象B</label>${select("right")}
    <label for="distance-metric">距離</label><select id="distance-metric">
    <option value="euclidean">ユークリッド距離</option><option value="manhattan" ${manhattan ? "selected" : ""}>マンハッタン距離</option></select></div>
    <p class="note">${manhattan ? "距離 ＝ 各変数の差の絶対値の合計。表はその合計に占める割合です。" : "距離 ＝ 各変数の差の二乗を合計した値の平方根。表は二乗和に占める割合です。"} 距離の種類はこの実習だけに適用されます。</p>
    <div class="metrics">${metric("元の値での距離",fmtRaw(before.distance),"単位や尺度の影響を受けます")}${metric("標準化後の距離",fmtRaw(after.distance),"標準偏差を単位に比較します")}</div>
    <h3 class="spaced">距離に大きく影響する変数は？</h3>
    ${table(["変数","A","B","標準化前の割合","標準化後の割合","A の z","B の z"],active.map((v,j) =>
      [variable(v)+unit(v),fmtRaw(raw[a][j]),fmtRaw(raw[b][j]),bar(before.shares[j]),bar(after.shares[j]),fmt(z[a][j]),fmt(z[b][j])]),"距離への寄与")}
    <p class="small muted">${before.distance===0 ? "2件の値はすべて同じです。距離が0のため各割合も0と表示します。" : "距離の値そのものよりも、標準化の前後でどの変数の割合が変わったかに注目しましょう。"}</p>`;
}
