(() => {
  "use strict";

  const { sum, mean, dot, squares, centerer, centered, variance, sorted, quantile, transpose, leastSquares,
    fSurvival, tTwoSided, chiSquaredSurvival, inverseSurvival, studentizedRangeSurvival } = DataLabMath;
  const { randomGenerator, fitClassifier } = DataLabModels;
  const numericPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const infinityPattern = /^[+-]?inf(?:inity)?$/i;
  const missing = new Set(["", "#N/A", "#N/A N/A", "#NA", "-1.#IND", "-1.#QNAN", "-NaN", "-nan",
    "1.#IND", "1.#QNAN", "<NA>", "N/A", "NA", "NULL", "NaN", "None", "n/a", "nan", "null"]);
  const unique = values => [...new Set(values)];
  const countValues = values => {
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
    return counts;
  };
  const finite = value => Number.isFinite(value) ? value : null;
  const numeric = value => {
    const text = String(value).trim();
    if (numericPattern.test(text)) return Number(text);
    if (infinityPattern.test(text)) return text.startsWith("-") ? -Infinity : Infinity;
    return NaN;
  };

  function parseCsv(bytes) {
    let source;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      try { source = new TextDecoder("shift_jis", { fatal: true }).decode(bytes); }
      catch { throw new Error("文字コードを判別できません。UTF-8またはShift_JISで保存してください。"); }
    }
    const rows = [];
    let row = [];
    let field = "";
    let state = "start";
    let hasData = false;
    function endField() {
      row.push(field);
      field = "";
      state = "start";
    }
    function endRow() {
      if (hasData) {
        endField();
        rows.push(row);
      }
      row = [];
      field = "";
      state = "start";
      hasData = false;
    }
    const invalid = () => new Error("CSVの区切りを解析できません。形式を確認してください。");
    for (let i = 0; i < source.length; i++) {
      const character = source[i];
      if (state === "quoted") {
        if (character !== '"') field += character;
        else if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else state = "closed";
      } else if (character === "\r" || character === "\n") {
        endRow();
        if (character === "\r" && source[i + 1] === "\n") i++;
      } else if (character === ",") {
        hasData = true;
        endField();
      } else if (character === " " && state === "start") {
        continue;
      } else if (character === '"' && state === "start") {
        hasData = true;
        state = "quoted";
      } else {
        if (state === "closed" && character !== " " && character !== "\t") throw invalid();
        field += character;
        hasData ||= character !== "\t";
        if (state !== "closed") state = "plain";
      }
    }
    if (state === "quoted") throw invalid();
    endRow();
    if (!rows.length) throw new Error("CSVに読み込めるデータがありません。");
    const names = rows.shift().map((name, index) => name.trim() || `列${index + 1}`);
    if (unique(names).length !== names.length) throw new Error("同じ名前の列が複数あります。列名を一意にしてください。");
    if (rows.some(values => values.length > names.length)) throw invalid();
    const columns = new Map(names.map((name, i) => {
      const original = rows.map(row => row[i] ?? null);
      const values = original.map(value => missing.has(value) ? null : value);
      const converted = values.map(value => value === null ? null : numeric(value));
      const isNumeric = values.length > 0 && !converted.some(Number.isNaN);
      return [name, { type: isNumeric ? "numeric" : "category", values: isNumeric ? converted : values, original }];
    }));
    return { columns, indices: rows.map((_, i) => i) };
  }

  function createSession() {
    let data = null;
    let imported = null;
    const models = new Map();

    function requireData() {
      if (!data) throw new Error("先にCSVを読み込んでください。");
      return data;
    }

    function getSummary(previewLimit = 8) {
      const { columns, indices } = requireData();
      const columnNames = [...columns.keys()];
      const variables = [...columns].map(([name, { type, values }]) => ({
        name, type, binary_levels: binaryLevels(values), missing_count: values.filter(value => value === null).length,
        preview: values.slice(0, 3).map(value => value === null ? "NA" : String(value))
      }));
      return {
        row_count: indices.length, column_count: columns.size, column_names: columnNames, variables,
        preview_rows: getPreviewRows(0, previewLimit, false),
        numeric_columns: variables.filter(variable => variable.type === "numeric").map(variable => variable.name),
        category_columns: variables.filter(variable => variable.type === "category").map(variable => variable.name)
      };
    }

    function getPreviewRows(offset, limit, raw = true) {
      const { columns, indices } = requireData();
      const series = Array.from(columns.values(), column => raw ? column.original : column.values);
      return indices.slice(offset, offset + limit).map(i => series.map(values =>
        values[i] === null ? null : String(values[i])));
    }

    function loadCsv(bytes, remember = false) {
      data = parseCsv(bytes);
      if (remember) imported = data;
      models.clear();
      return getSummary();
    }

    function restoreCsv() {
      if (!imported) throw new Error("先にCSVを読み込んでください。");
      data = imported;
      models.clear();
      return getSummary();
    }

    function setColumnType(name, type) {
      const column = requireData().columns.get(name);
      if (!column || !["numeric", "category"].includes(type)) throw new Error("変数または型の指定が正しくありません。");
      if (type === "numeric" && column.type !== type) {
        const values = column.values.map(value => value === null ? null : numeric(value));
        const invalid = unique(column.values.filter((_, i) => Number.isNaN(values[i]))).slice(0, 3);
        if (invalid.length) throw new Error(`数値に変換できない値があります（例: ${invalid.join("、")}）。`);
        column.values = values;
      } else if (type === "category" && column.type !== type) {
        column.values = column.original.map(value => missing.has(value) ? null : value);
      }
      column.type = type;
      return getSummary();
    }

    function validate(target, predictors, targetType, predictorType) {
      const { columns } = requireData();
      if (!predictors.length) throw new Error("説明変数を1つ以上選択してください。");
      if (unique(predictors).length !== predictors.length) throw new Error("同じ説明変数を重複して選択できません。");
      if (predictors.includes(target)) throw new Error("目的変数は説明変数に選択できません。");
      const label = type => type === "numeric" ? "量的変数" : "質的変数";
      if (columns.get(target)?.type !== targetType) throw new Error(`目的変数には${label(targetType)}を選択してください。`);
      for (const name of predictors) {
        if (!columns.has(name)) throw new Error(`説明変数「${name}」が見つからないか、型が不正です。`);
        if (predictorType && columns.get(name).type !== predictorType) {
          throw new Error(`説明変数には${label(predictorType)}を選択してください。`);
        }
      }
    }

    function univariate(name, bins = 10) {
      const column = requireData().columns.get(name);
      if (column?.type !== "numeric") throw new Error("分析対象には量的変数を選択してください。");
      if (!Number.isInteger(bins) || bins < 1 || bins > 30) throw new Error("階級数は1から30の範囲で指定してください。");
      const raw = column.values.filter(value => value !== null);
      const values = sorted(raw.filter(Number.isFinite));
      const n = values.length;
      const warnings = [];
      const nonFinite = raw.length - n;
      if (nonFinite) warnings.push(`無限値など有限でない値を${nonFinite}件除外しました。`);
      const summary = {
        variable: name, n, row_count: column.values.length, missing_count: column.values.length - raw.length,
        non_finite_count: nonFinite, mean: null, median: null, mode_values: [], mode_frequency: null,
        minimum: null, maximum: null, q1: null, q3: null, iqr: null, variance: null, standard_deviation: null,
        coefficient_of_variation: null, histogram_edges: [], histogram_frequencies: []
      };
      if (!n) return { ...summary, warning: [...warnings, "有効な数値データがありません。"].join(" ") };
      const average = mean(values);
      const sampleVariance = variance(values);
      const sd = sampleVariance === null ? null : Math.sqrt(sampleVariance);
      const counts = countValues(values);
      const frequency = [...counts.values()].reduce((max, value) => Math.max(max, value), 0);
      const minimum = values[0];
      const maximum = values[n - 1];
      const start = minimum === maximum ? minimum - 0.5 : minimum;
      const end = minimum === maximum ? maximum + 0.5 : maximum;
      const edges = Array.from({ length: bins + 1 }, (_, i) => start * (1 - i / bins) + end * (i / bins));
      const frequencies = Array(bins).fill(0);
      for (const value of values) {
        let bin = bins - 1;
        while (bin > 0 && value < edges[bin]) bin--;
        frequencies[bin]++;
      }
      if (n < 2) warnings.push("有効データが1件のため、標本分散・標準偏差・変動係数は算出できません（2件以上必要）。");
      if (average === 0) warnings.push("平均値が0のため、変動係数は算出できません。");
      const q1 = quantile(values, 0.25);
      const q3 = quantile(values, 0.75);
      return {
        ...summary, mean: average, median: quantile(values, 0.5), mode_frequency: frequency,
        mode_values: frequency > 1 ? [...counts.keys()].filter(value => counts.get(value) === frequency) : [],
        minimum, maximum, q1, q3, iqr: q3 - q1, variance: sampleVariance, standard_deviation: sd,
        coefficient_of_variation: sd === null || average === 0 ? null : sd / average * 100,
        histogram_edges: edges, histogram_frequencies: frequencies, warning: warnings.join(" ")
      };
    }

    function observeColumn(name, bins = 10) {
      const column = requireData().columns.get(name);
      if (!column) throw new Error("変数を選択してください。");
      const stats = column.type === "numeric" ? univariate(name, bins) : null;
      const frequencies = new Map();
      const issues = [];
      let low = null, high = null, outliers = 0;
      const lower = stats?.n ? stats.q1 - 1.5 * stats.iqr : null;
      const upper = stats?.n ? stats.q3 + 1.5 * stats.iqr : null;
      column.values.forEach((value, index) => {
        if (value === null) issues.push([index + 1, "欠損", null]);
        else if (!stats) frequencies.set(value, (frequencies.get(value) || 0) + 1);
        else if (!Number.isFinite(value)) issues.push([index + 1, "非有限値", String(value)]);
        else if (value < lower || value > upper) {
          issues.push([index + 1, "外れ値候補", value]);
          outliers++;
        } else {
          if (low === null || value < low) low = value;
          if (high === null || value > high) high = value;
        }
      });
      return { stats, issues, lower, upper, low, high, outliers,
        frequencies: [...frequencies].sort((a, b) => b[1] - a[1]) };
    }

    function getDataStatistics() {
      return Array.from(requireData().columns).flatMap(([name, column]) => {
        if (column.type !== "numeric") return [];
        const { n, missing_count, mean, standard_deviation, minimum, q1, median, q3, maximum, iqr } = univariate(name);
        return [[name, n, missing_count, mean, standard_deviation, minimum, q1, median, q3, maximum, iqr]];
      });
    }

    function completeRows(target, predictors) {
      const { columns, indices } = requireData();
      const selected = [target, ...predictors].map(name => columns.get(name));
      return indices.map(i => selected.map(({ type, values }) => type === "numeric" ? finite(values[i]) : values[i]))
        .filter(row => row.every(value => value !== null));
    }

    function averageRanks(values) {
      const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
      const ranks = new Array(values.length);
      for (let start = 0; start < order.length;) {
        let end = start + 1;
        while (end < order.length && values[order[end]] === values[order[start]]) end++;
        const rank = (start + 1 + end) / 2;
        for (let i = start; i < end; i++) ranks[order[i]] = rank;
        start = end;
      }
      return ranks;
    }

    function correlationMatrix(names, method = "pearson") {
      if (!["pearson", "spearman"].includes(method)) throw new Error("相関係数の種類を確認してください。");
      validate(names[0], names.slice(1), "numeric", "numeric");
      const columns = names.map(name => data.columns.get(name).values);
      const matrix = names.map(() => []);
      for (let i = 0; i < columns.length; i++) {
        for (let j = 0; j <= i; j++) {
          const x = [], y = [];
          for (const k of data.indices) {
            if (Number.isFinite(columns[i][k]) && Number.isFinite(columns[j][k])) {
              x.push(columns[i][k]);
              y.push(columns[j][k]);
            }
          }
          const n = x.length;
          let coefficient = null;
          if (n >= 2) {
            // Rank after pairwise deletion so ties and ranks use the same observations.
            const dx = centered(method === "spearman" ? averageRanks(x) : x);
            const dy = centered(method === "spearman" ? averageRanks(y) : y);
            const r = dot(dx, dy) / Math.sqrt(squares(dx)) / Math.sqrt(squares(dy));
            if (Number.isFinite(r)) coefficient = i === j ? 1 : Math.max(-1, Math.min(1, r));
          }
          matrix[i][j] = matrix[j][i] = { coefficient, n };
        }
      }
      return { names, method, matrix, total: data.indices.length };
    }

    function correlationPoints(y, x) {
      validate(y, [x], "numeric", "numeric");
      const rows = completeRows(y, [x]);
      return { points_x: rows.map(row => row[1]), points_y: rows.map(row => row[0]) };
    }

    function bivariate(target, predictor) {
      validate(target, [predictor], "numeric", "numeric");
      const rows = completeRows(target, [predictor]);
      const n = rows.length;
      const excluded = data.indices.length - n;
      const warnings = excluded ? [`欠損または有限でない値を含む行を${excluded}件除外しました。`] : [];
      const [y, x] = n ? transpose(rows) : [[], []];
      let correlation = null;
      let coefficient = null;
      let intercept = null;
      let lineX = [];
      if (n < 2) warnings.push("相関係数と単回帰係数の計算には、有効なペアが2件以上必要です。");
      else {
        const dx = centered(x);
        const dy = centered(y);
        const xSum = squares(dx);
        const ySum = squares(dy);
        const cross = dot(dx, dy);
        if (xSum > 0) {
          coefficient = cross / xSum;
          intercept = mean(y) - coefficient * mean(x);
          const ordered = sorted(x);
          lineX = [ordered[0], ordered[n - 1]];
        } else warnings.push("説明変数が全て同じ値のため、回帰係数と相関係数は計算できません。");
        if (ySum === 0) warnings.push("目的変数が全て同じ値のため、相関係数は計算できません。");
        else if (xSum > 0) correlation = cross / Math.sqrt(xSum) / Math.sqrt(ySum);
      }
      return { target, predictors: [predictor], n, excluded_count: excluded, correlation, coefficient, intercept,
        points_x: x, points_y: y, line_x: lineX, line_y: lineX.map(value => intercept + coefficient * value),
        warning: warnings.join(" ") };
    }

    function regressionTerms(predictors, features, n, warnings) {
      const terms = [{ label: "切片", kind: "モデル切片", values: Array(n).fill(1) }];
      predictors.forEach((name, i) => {
        const values = features[i];
        const levels = unique(values);
        if (data.columns.get(name).type === "numeric") {
          if (levels.length > 1) terms.push({ label: name, kind: "量的変数", values });
          else warnings.push(`説明変数「${name}」は定数のためモデルから除外しました。`);
        } else if (levels.length < 2) {
          warnings.push(`質的変数「${name}」は有効データ内で1カテゴリのみのためモデルから除外しました。`);
        } else {
          for (const level of levels.slice(1)) {
            terms.push({ label: `${name} = ${level}`, kind: `ダミー変数（基準カテゴリ: ${levels[0]}）`, reference: levels[0],
              values: values.map(value => Number(value === level)) });
          }
        }
      });
      return terms;
    }

    function binaryLevels(values) {
      const levels = new Set();
      for (const value of values) {
        if (value === null || (typeof value === "number" && !Number.isFinite(value))) continue;
        levels.add(String(value));
        if (levels.size > 2) return [];
      }
      return levels.size === 2 ? [...levels] : [];
    }

    function logisticRegression(target, predictors, event) {
      const column = requireData().columns.get(target);
      validate(target, predictors, column?.type);
      const levels = binaryLevels(column.values);
      if (!levels.includes(event)) throw new Error("目的変数には2種類の値が必要です。");
      const rows = completeRows(target, predictors);
      const n = rows.length;
      const y = rows.map(row => Number(String(row[0]) === event));
      const count = sum(y);
      if (!count || count === n) throw new Error("欠損を除いた後に、目的変数の両方の値が必要です。");
      const warnings = [];
      const terms = regressionTerms(predictors, transpose(rows).slice(1), n, warnings);
      const p = terms.length;
      if (p === 1 || p >= n) throw new Error("推定には、ばらつきのある説明変数と係数の数を上回る有効件数が必要です。");
      const design = transpose(terms.map(term => term.values));
      const beta = Array(p).fill(0);
      beta[0] = Math.log(count / (n - count));
      const logLikelihood = b => -sum(design.map((row, i) => {
        const z = (1 - 2 * y[i]) * dot(row, b);
        return Math.max(0, z) + Math.log1p(Math.exp(-Math.abs(z)));
      }));
      const nullLL = logLikelihood(beta);
      let ll = nullLL;
      const failure = "推定が収束しません。完全分離・準完全分離や極端な値がないか、説明変数を確認してください。";
      // Newton scoring with a weighted least-squares step and likelihood backtracking.
      for (let iteration = 0; iteration < 60; iteration++) {
        const residual = [];
        const weighted = design.map((row, i) => {
          const z = dot(row, beta);
          const e = Math.exp(-Math.abs(z));
          const root = Math.sqrt(e) / (1 + e);
          const error = (y[i] ? 1 : -1) * ((z >= 0) === !!y[i] ? e : 1) / (1 + e);
          residual.push(error / Math.max(root, 1e-150));
          return row.map(x => x * root);
        });
        const fit = leastSquares(weighted, residual);
        if (fit.rank < p) throw new Error(iteration ? failure : "説明変数が線形従属です。重複する変数を外してください。");
        const step = fit.coefficients;
        if (step.every((v, i) => Math.abs(v) < 1e-9 * (1 + Math.abs(beta[i])))) {
          if (fit.condition > 1e10) warnings.push("説明変数の尺度や強い相関により推定が不安定な可能性があります。");
          if (Math.min(count, n - count) < 10 * (p - 1)) warnings.push("少ない方の群の件数に対して係数が多く、推定が不安定な可能性があります。");
          const coefficients = terms.map(({ label, kind, reference }, i) => {
            const se = Math.sqrt(fit.covarianceDiagonal[i]);
            const z = beta[i] / se;
            const margin = 1.959963984540054 * se;
            return { label, kind, reference, coefficient: beta[i], se, z, p_value: chiSquaredSurvival(z * z, 1),
              odds: Math.exp(beta[i]), low: Math.exp(beta[i] - margin), high: Math.exp(beta[i] + margin) };
          });
          const lr = Math.max(0, 2 * (ll - nullLL));
          const plot = predictors.length === 1 && data.columns.get(predictors[0]).type === "numeric"
            ? { points_x: terms[1].values, points_y: y } : null;
          return { target, event, reference: levels.find(v => v !== event), count, n, excluded: data.indices.length - n,
            coefficients, ll, aic: 2 * (p - ll), pseudo_r2: 1 - ll / nullLL, lr, df: p - 1,
            lr_p: chiSquaredSurvival(lr, p - 1), warning: warnings.join(" "), plot };
        }
        let factor = 1;
        while (factor > 1e-10) {
          const candidate = beta.map((b, i) => b + factor * step[i]);
          const next = logLikelihood(candidate);
          if (Number.isFinite(next) && next >= ll - 1e-12 * (1 + Math.abs(ll))) {
            beta.splice(0, p, ...candidate);
            ll = next;
            break;
          }
          factor /= 2;
        }
        if (factor <= 1e-10) break;
      }
      throw new Error(failure);
    }

    function multipleRegression(target, predictors) {
      validate(target, predictors, "numeric");
      const rows = completeRows(target, predictors);
      const n = rows.length;
      const excluded = data.indices.length - n;
      const warnings = excluded ? [`欠損値または有限でない値を含む行を${excluded}件除外しました（有効データ数: ${n}件）。`] : [];
      const base = { target, predictors, n, excluded_count: excluded };
      const unavailable = message => ({ ...base, model_available: false, warning: [message, ...warnings].join(" ") });
      if (n < 2) return unavailable("OLSの計算には有効データが2件以上必要です。");
      const [y, ...features] = transpose(rows);
      const terms = regressionTerms(predictors, features, n, warnings);
      const p = terms.length;
      if (p === 1) return unavailable("利用できる説明変数がありません。定数ではない量的変数または2カテゴリ以上を含む質的変数が必要です。");
      if (n <= p) return unavailable(`有効データ数${n}件に対して推定する係数が多すぎます（切片を含め${p}係数）。説明変数を減らすかデータを増やしてください。`);
      const design = transpose(terms.map(term => term.values));
      const fit = leastSquares(design, y);
      if (fit.rank < p) return unavailable("説明変数間に完全な多重共線性があります。重複する情報を持つ変数またはカテゴリを外してください。");
      const df = n - p;
      if (df < 5) warnings.push("残差自由度が小さいため、係数や検定結果が不安定な可能性があります。");
      if (fit.condition > 1e10) warnings.push("説明変数間の強い相関により推定が不安定な可能性があります。");
      const sse = sum(design.map((row, i) => (y[i] - dot(row, fit.coefficients)) ** 2));
      const sst = squares(centered(y));
      const mse = sse / df;
      const critical = inverseSurvival(value => tTwoSided(value, df), 0.05);
      const coefficientRows = terms.map(({ label, kind, values }, i) => {
        const coefficient = fit.coefficients[i];
        const standardError = Math.sqrt(mse * fit.covarianceDiagonal[i]);
        const t = coefficient / standardError;
        const predictorSst = i ? squares(centered(values)) : 0;
        const scale = i && sst > 0 ? Math.sqrt(predictorSst / sst) : NaN;
        return { label, kind, coefficient: finite(coefficient), standard_error: finite(standardError),
          standardized_coefficient: finite(coefficient * scale),
          standardized_low: finite((coefficient - critical * standardError) * scale),
          standardized_high: finite((coefficient + critical * standardError) * scale),
          vif: i ? finite(Math.max(1, fit.covarianceDiagonal[i] * predictorSst)) : null,
          t_value: finite(t), p_value: Number.isNaN(t) ? null : tTwoSided(t, df),
          ci_lower: finite(coefficient - critical * standardError), ci_upper: finite(coefficient + critical * standardError) };
      });
      const f = sst > 0 ? Math.max(0, sst - sse) / (p - 1) / mse : NaN;
      return { ...base, model_available: true, r_squared: finite(1 - sse / sst),
        adjusted_r_squared: finite(1 - sse / sst * (n - 1) / df), f_statistic: finite(f),
        f_p_value: Number.isNaN(f) ? null : fSurvival(f, p - 1, df), residual_df: df,
        coefficient_rows: coefficientRows, warning: warnings.join(" ") };
    }

    function grouped(target, predictor) {
      validate(target, [predictor], "numeric", "category");
      const categories = data.columns.get(predictor).values;
      const values = data.columns.get(target).values;
      const groups = new Map();
      categories.forEach((category, i) => {
        if (category === null) return;
        if (!groups.has(category)) groups.set(category, []);
        if (Number.isFinite(values[i])) groups.get(category).push(values[i]);
      });
      return [...groups].map(([category, values]) => {
        const ordered = sorted(values);
        return { category: String(category), values: ordered, n: ordered.length,
          mean: ordered.length ? mean(ordered) : null, variance: variance(ordered),
          minimum: ordered[0] ?? null, maximum: ordered.at(-1) ?? null };
      });
    }

    function categoricalGroup(target, predictor) {
      const groups = grouped(target, predictor).map(({ values, variance, ...group }) => {
        const q1 = values.length ? quantile(values, 0.25) : null;
        const q3 = values.length ? quantile(values, 0.75) : null;
        const iqr = values.length ? q3 - q1 : null;
        const lower = q1 - 1.5 * iqr;
        const upper = q3 + 1.5 * iqr;
        const inside = values.filter(value => value >= lower && value <= upper);
        return { ...group, sum: values.length ? sum(values) : null, median: values.length ? quantile(values, 0.5) : null,
          standard_deviation: variance === null ? null : Math.sqrt(variance), q1, q3, iqr,
          whisker_min: inside[0] ?? null, whisker_max: inside.at(-1) ?? null,
          outliers: values.filter(value => value < lower || value > upper) };
      });
      const n = sum(groups.map(group => group.n));
      const excluded = data.indices.length - n;
      const warnings = excluded ? [`欠損値または有限でない値を含む行を${excluded}件除外しました。`] : [];
      const small = groups.filter(group => group.n < 5);
      if (small.length) {
        const labels = small.slice(0, 5).map(group => `${group.category}（${group.n}件）`);
        if (small.length > 5) labels.push(`ほか${small.length - 5}カテゴリ`);
        warnings.push(`データ数が5件未満のカテゴリ: ${labels.join("、")}。`);
      }
      if (!groups.length) warnings.push("分析できるカテゴリがありません。");
      return { target, predictor, row_count: data.indices.length, n, excluded_count: excluded, groups, warning: warnings.join(" ") };
    }

    function comparisonGroups(target, predictor) {
      return grouped(target, predictor).map(({ category, n }) => ({ category, n }));
    }

    function welchTTest(target, predictor, first, second) {
      const summary = categoricalGroup(target, predictor);
      const groups = [first, second].map(name => summary.groups.find(g => g.category === name));
      if (first === second || groups.some(g => !g)) throw new Error("異なる2群を選択してください。");
      const [a, b] = groups;
      const n = a.n + b.n;
      const result = { target, predictor, groups, n, group1: first, group2: second,
        mean_difference: null, standard_error: null, t_value: null, df: null, p_value: null,
        ci_lower: null, ci_upper: null, cohen_d: null, significant: null, warning: "" };
      if (groups.some(g => g.n < 2)) return { ...result, warning: "各群に有効な値が2件以上必要です。" };
      const v1 = a.standard_deviation ** 2 / a.n;
      const v2 = b.standard_deviation ** 2 / b.n;
      const v = v1 + v2;
      const difference = a.mean - b.mean;
      if (!(v > 0 && Number.isFinite(v) && Number.isFinite(difference))) {
        return { ...result, warning: "標準誤差が0または計算不能のため検定できません。" };
      }
      const se = Math.sqrt(v);
      const df = 1 / ((v1 / v) ** 2 / (a.n - 1) + (v2 / v) ** 2 / (b.n - 1));
      const t = difference / se;
      const p = tTwoSided(t, df);
      const margin = inverseSurvival(x => tTwoSided(x, df), 0.05) * se;
      const pooled = Math.sqrt(((a.n - 1) * a.standard_deviation ** 2 +
        (b.n - 1) * b.standard_deviation ** 2) / (n - 2));
      return { ...result, mean_difference: difference, standard_error: se, df, t_value: t,
        p_value: p, significant: p < 0.05, ci_lower: difference - margin, ci_upper: difference + margin,
        cohen_d: difference / pooled,
        warning: groups.some(g => g.n < 5) ? "5件未満の群があります。分布や外れ値も確認してください。" : "" };
    }

    function welchAnova(target, predictor) {
      const groups = grouped(target, predictor).map(({ values, ...group }) => ({
        ...group, standard_deviation: group.n > 1 ? Math.sqrt(group.variance) : null,
        standard_error: group.n > 1 ? Math.sqrt(group.variance / group.n) : null
      }));
      const k = groups.length;
      const n = sum(groups.map(group => group.n));
      const excluded = data.indices.length - n;
      const warnings = excluded ? [`欠損値または有限でない値を含む行を${excluded}件除外しました。`] : [];
      const result = { target, predictor, n, excluded_count: excluded, groups, group_count: k,
        f_statistic: null, df_num: null, df_den: null, p_value: null, significant: null };
      // Descriptive sample eta squared uses the raw sums of squares, not Welch's weighted F.
      const grandMean = sum(groups.map(g => g.n * g.mean)) / n;
      const between = sum(groups.map(g => g.n * (g.mean - grandMean) ** 2));
      const within = sum(groups.map(g => (g.n - 1) * g.variance));
      result.eta_squared = between + within > 0 ? between / (between + within) : null;
      const insufficient = groups.filter(group => group.n < 2);
      const constant = groups.filter(group => group.variance === 0);
      if (k < 2) warnings.push("Welchの一元配置分散分析には、有効なカテゴリが2グループ以上必要です。");
      else if (insufficient.length) {
        const labels = insufficient.map(group => `${group.category}（${group.n}件）`);
        warnings.push(`各グループに有効データが2件以上必要です。対象: ${labels.join("、")}。検定は実施していません。`);
      } else if (constant.length) {
        warnings.push(`分散が0のグループ（${constant.map(group => group.category).join("、")}）があるため、Welch検定は実施できません。`);
      } else {
        const weights = groups.map(group => group.n / group.variance);
        const weightSum = sum(weights);
        const average = sum(groups.map((group, i) => group.mean * (weights[i] / weightSum)));
        const correction = sum(groups.map((group, i) => (1 - weights[i] / weightSum) ** 2 / (group.n - 1)));
        const df1 = k - 1;
        const df2 = (k * k - 1) / (3 * correction);
        const f = sum(groups.map((group, i) => weights[i] * (group.mean - average) ** 2)) / df1
          / (1 + 2 * (k - 2) / (k * k - 1) * correction);
        if (Number.isFinite(f) && Number.isFinite(df2) && df2 > 0) {
          const p = fSurvival(f, df1, df2);
          Object.assign(result, { f_statistic: f, df_num: df1, df_den: df2, p_value: p, significant: p < 0.05 });
        } else warnings.push("検定統計量を安定して計算できませんでした。");
      }
      return { ...result, warning: warnings.join(" ") };
    }

    function gamesHowell(target, predictor, alpha = 0.05) {
      if (!(alpha > 0 && alpha < 1)) throw new Error("有意水準は0より大きく1未満で指定してください。");
      const groups = grouped(target, predictor);
      const k = groups.length;
      const result = { target, predictor, group_count: k, alpha, comparisons: [], skipped: false, warning: "" };
      if (k < 3) return { ...result, skipped: true,
        warning: "Games–Howell法は3グループ以上の場合に実施します。Welchの一元配置分散分析の結果を確認してください。" };
      const insufficient = groups.filter(group => group.n < 2);
      if (insufficient.length) {
        const labels = insufficient.map(group => `${group.category}（${group.n}件）`);
        return { ...result, skipped: true,
          warning: `各グループに有効データが2件以上必要です。対象: ${labels.join("、")}。Games–Howell法は実施していません。` };
      }
      const warnings = [];
      const distributions = new Map();
      for (let i = 0; i < k - 1; i++) {
        const first = groups[i];
        for (const second of groups.slice(i + 1)) {
          const n1 = first.n;
          const n2 = second.n;
          const v1 = first.variance / n1;
          const v2 = second.variance / n2;
          const combined = v1 + v2;
          const difference = first.mean - second.mean;
          const comparison = { group1: first.category, group2: second.category, n1, n2,
            mean_difference: difference, statistic: null, df: null, p_adjusted: null,
            ci_lower: null, ci_upper: null, significant: null };
          if (combined > 0 && Number.isFinite(combined) && Number.isFinite(difference)) {
            const scale = Math.sqrt(combined) / Math.SQRT2;
            const df = 1 / ((v1 / combined) ** 2 / (n1 - 1) + (v2 / combined) ** 2 / (n2 - 1));
            const q = Math.abs(difference) / scale;
            if (!distributions.has(df)) {
              const survival = studentizedRangeSurvival(k, df);
              distributions.set(df, { survival, critical: inverseSurvival(survival, alpha) });
            }
            const { survival, critical } = distributions.get(df);
            const p = survival(q);
            const width = critical * scale;
            Object.assign(comparison, { statistic: q, df, p_adjusted: p, ci_lower: difference - width,
              ci_upper: difference + width, significant: p < alpha });
          } else {
            warnings.push(`${first.category}・${second.category}間は分散がともに0などの理由で計算できませんでした。`);
          }
          result.comparisons.push(comparison);
        }
      }
      return { ...result, warning: warnings.join(" ") };
    }

    function crossTabulation(rowName, columnName) {
      const { columns, indices } = requireData();
      if (!rowName || !columnName) throw new Error("クロス集計には質的変数を2つ選択してください。");
      if (rowName === columnName) throw new Error("異なる質的変数を選択してください。");
      if ([rowName, columnName].some(name => columns.get(name)?.type !== "category")) {
        throw new Error("クロス集計には質的変数を選択してください。");
      }
      const rows = columns.get(rowName).values;
      const cols = columns.get(columnName).values;
      const rowCategories = unique(rows.filter(value => value !== null));
      const columnCategories = unique(cols.filter(value => value !== null));
      const rowIndices = new Map(rowCategories.map((value, i) => [value, i]));
      const columnIndices = new Map(columnCategories.map((value, i) => [value, i]));
      const observed = rowCategories.map(() => columnCategories.map(() => 0));
      const rowTotals = rowCategories.map(() => 0);
      const columnTotals = columnCategories.map(() => 0);
      let n = 0;
      for (const i of indices) {
        if (rows[i] === null || cols[i] === null) continue;
        const row = rowIndices.get(rows[i]);
        const column = columnIndices.get(cols[i]);
        observed[row][column]++;
        rowTotals[row]++;
        columnTotals[column]++;
        n++;
      }
      const activeRows = rowTotals.map((_, i) => i).filter(i => rowTotals[i] > 0);
      const activeColumns = columnTotals.map((_, i) => i).filter(i => columnTotals[i] > 0);
      const shape = [activeRows.length, activeColumns.length];
      const excluded = indices.length - n;
      const warnings = excluded ? [`欠損値を含む行を${excluded}件除外しました。`] : [];
      if (shape[0] !== rowCategories.length || shape[1] !== columnCategories.length) {
        warnings.push("有効度数が0の行または列カテゴリは独立性検定から除外しました。");
      }
      const result = { row_variable: rowName, column_variable: columnName,
        row_categories: rowCategories.map(String), column_categories: columnCategories.map(String), observed,
        row_percentages: observed.map((row, i) => row.map(count => rowTotals[i] ? count / rowTotals[i] * 100 : null)),
        column_percentages: observed.map(row => row.map((count, i) => columnTotals[i] ? count / columnTotals[i] * 100 : null)),
        row_totals: rowTotals, column_totals: columnTotals, n, excluded_count: excluded, test_shape: shape,
        pearson: { statistic: null, df: null, p_value: null, significant: null },
        yates: null, small_expected_count: 0, min_expected: null, expected_cell_count: 0, cramers_v: null };
      if (shape.some(size => size < 2)) {
        warnings.push("独立性検定とクラメールのVには、有効度数のある行・列カテゴリがそれぞれ2つ以上必要です。");
        return { ...result, warning: warnings.join(" ") };
      }
      const df = (shape[0] - 1) * (shape[1] - 1);
      let chi = 0;
      let yates = 0;
      let minExpected = Infinity;
      let smallCount = 0;
      for (const row of activeRows) {
        for (const col of activeColumns) {
          const expected = rowTotals[row] * columnTotals[col] / n;
          const difference = Math.abs(observed[row][col] - expected);
          chi += difference ** 2 / expected;
          yates += Math.max(0, difference - 0.5) ** 2 / expected;
          minExpected = Math.min(minExpected, expected);
          if (expected < 5) smallCount++;
        }
      }
      function test(statistic) {
        const p = chiSquaredSurvival(statistic, df);
        return { statistic, df, p_value: p, significant: p < 0.05 };
      }
      const expectedCount = shape[0] * shape[1];
      if (smallCount) warnings.push(`期待度数5未満のセルが${smallCount}/${expectedCount}個あります。カイ二乗近似による結果は慎重に解釈してください。`);
      if (minExpected < 1) warnings.push("期待度数1未満のセルがあります。");
      return { ...result, pearson: test(chi), yates: rowCategories.length === 2 && columnCategories.length === 2 ? test(yates) : null,
        small_expected_count: smallCount, min_expected: minExpected, expected_cell_count: expectedCount,
        cramers_v: Math.sqrt(chi / (n * (Math.min(...shape) - 1))), warning: warnings.join(" ") };
    }

    function splitRows(indices, fraction, seed, labels = null) {
      if (!(fraction >= 0.1 && fraction <= 0.5)) throw new Error("テストデータ比率は10%から50%の範囲で指定してください。");
      if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
        throw new Error("乱数シードは0以上4294967295以下で指定してください。");
      }
      const n = indices.length;
      const testCount = Math.ceil(n * fraction);
      const trainCount = n - testCount;
      const random = randomGenerator(seed);
      if (!labels) {
        if (testCount < 2 || trainCount < 2) {
          throw new Error(`学習・評価には有効なデータが最低4件必要です（現在${n}件）。学習・テスト各データに2件以上必要です。`);
        }
        const order = random.shuffle(indices);
        return { train: order.slice(testCount), test: order.slice(0, testCount) };
      }
      const groups = new Map();
      for (const i of indices) {
        const label = labels[i];
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(i);
      }
      if (groups.size < 2) throw new Error("分類モデルには目的変数のカテゴリーが2種類以上必要です。");
      const sparse = [...groups].filter(([, group]) => group.length < 2);
      if (sparse.length) {
        throw new Error("層化抽出には各カテゴリー2件以上が必要です。データ数が不足しています: "
          + sparse.map(([name, group]) => `${name}（${group.length}件）`).join("、"));
      }
      if (Math.min(testCount, trainCount) < groups.size) {
        throw new Error(`カテゴリー${groups.size}種類を訓練・テスト双方に含めるには、現在の分割設定ではデータ数が不足します（訓練${trainCount}件・テスト${testCount}件）。`);
      }
      const strata = random.shuffle([...groups.values()]).map(members => {
        const ideal = members.length * testCount / n;
        return { members, ideal, count: Math.max(1, Math.min(members.length - 1, Math.floor(ideal))) };
      });
      let remaining = testCount - sum(strata.map(group => group.count));
      while (remaining) {
        const direction = Math.sign(remaining);
        let best = null;
        for (const group of strata) {
          const next = group.count + direction;
          if (next < 1 || next >= group.members.length) continue;
          const gain = direction * (group.ideal - group.count);
          if (!best || gain > best.gain) best = { group, gain };
        }
        best.group.count += direction;
        remaining -= direction;
      }
      const train = [];
      const test = [];
      for (const { members, count } of strata) {
        random.shuffle(members).forEach((i, position) => (position < count ? test : train).push(i));
      }
      return { train: random.shuffle(train), test: random.shuffle(test) };
    }

    function standardizer(values) {
      const center = centerer(values);
      const scale = Math.sqrt(squares(values.map(center)) / values.length) || 1;
      return value => center(value) / scale;
    }

    function preprocess(predictors, train, scale) {
      const features = predictors.map(name => {
        const { values, type } = data.columns.get(name);
        if (type === "numeric") {
          const available = sorted(train.map(i => values[i]).filter(Number.isFinite));
          const imputed = available.length ? quantile(available, 0.5) : 0;
          const fill = value => finite(value) ?? imputed;
          const transform = scale ? standardizer(train.map(i => fill(values[i]))) : value => value;
          return { schema: { name, type, categories: [] }, encode: value => [transform(fill(value))] };
        }
        const frequencies = countValues(train.map(i => values[i]).filter(value => value !== null).map(String));
        const categories = [...frequencies.keys()].sort();
        if (!categories.length) categories.push("0");
        const mode = categories.reduce((best, value) => frequencies.get(value) > frequencies.get(best) ? value : best);
        return { schema: { name, type, categories },
          encode: value => categories.map(category => Number(category === (value === null ? mode : String(value)))) };
      });
      const schema = features.map(feature => feature.schema);
      return { schema, encode: read => features.flatMap(({ schema, encode }) => encode(read(schema.name))) };
    }

    function linearPredictor(rows, actual) {
      const centers = transpose(rows).map(centerer);
      const average = mean(actual);
      const center = row => row.map((value, i) => centers[i](value));
      const { coefficients } = leastSquares(rows.map(center), centered(actual));
      return row => average + dot(center(row), coefficients);
    }

    function errors(actual, predictions) {
      if (!predictions.every(Number.isFinite)) throw new Error("予測値が有限の範囲を超えました。入力値を確認してください。");
      const residuals = actual.map((value, i) => value - predictions[i]);
      const sse = squares(residuals);
      const sst = squares(centered(actual));
      return { rmse: Math.sqrt(sse / actual.length), mae: mean(residuals.map(Math.abs)),
        r_squared: sst > 0 ? 1 - sse / sst : null };
    }

    function mlRegression(target, predictors, fraction = 0.2, seed = 42, kind = "linear") {
      validate(target, predictors, "numeric");
      const values = data.columns.get(target).values;
      const indices = data.indices.filter(i => Number.isFinite(values[i]));
      const { train, test } = splitRows(indices, fraction, seed);
      const { schema, encode } = preprocess(predictors, train, true);
      const row = i => encode(name => data.columns.get(name).values[i]);
      const trainRows = train.map(row);
      const options = comparisonModels("regression", predictors.length === 1 && data.columns.get(predictors[0]).type === "numeric");
      if (!Object.hasOwn(options,kind)) throw new Error("選択した説明変数ではこの回帰モデルを利用できません。");
      const warnings = [];
      const fit = fitModel(kind,trainRows,train.map(i => values[i]),seed,false,warnings);
      const actual = test.map(i => values[i]);
      const predictions = test.map(i => fit(row(i)));
      const scores = errors(actual, predictions);
      const excluded = data.indices.length - indices.length;
      if (excluded) warnings.push(`目的変数が欠損または有限でない行を${excluded}件除外しました。説明変数の欠損は学習データで学習した補完処理を適用しています。`);
      if (train.length <= trainRows[0].length + 1) warnings.push("学習データ数に対して説明変数が多く、過学習や推定の不安定さに注意してください。");
      if (scores.r_squared === null) warnings.push("テストデータの目的変数が全て同じ値のため、R²は計算できません。");
      models.set("regression", { target, schema, predict: read => fit(encode(read)) });
      return { target, predictors, predictor_schema: schema, model_key:kind, model_name:modelLabel(kind,options[kind],train.length,false), n: indices.length, excluded_target_count: excluded,
        train_count: train.length, test_count: test.length, test_fraction: fraction, random_seed: seed,
        ...scores, test_actual: actual, test_predicted: predictions, test_row_numbers: test.map(i => i + 2), warning: warnings.join(" ") };
    }

    function polynomialRegression(target, predictor, degree = 1, fraction = 0.2, seed = 42) {
      return overfitExperiment(target, predictor, "polynomial", degree, fraction, seed);
    }

    function overfitExperiment(target, predictor, model, degree, fraction = 0.2, seed = 42) {
      validate(target, [predictor], "numeric", "numeric");
      if (!["polynomial", "tree"].includes(model)) throw new Error("実験するモデルを選択してください。");
      if (!Number.isInteger(degree) || degree < 1 || degree > 15) throw new Error("次数・最大深さは1から15の範囲で指定してください。");
      const x = data.columns.get(predictor).values;
      const y = data.columns.get(target).values;
      const indices = data.indices.filter(i => Number.isFinite(x[i]) && Number.isFinite(y[i]));
      const { train, test } = splitRows(indices, fraction, seed);
      const trainX = train.map(i => x[i]);
      const trainY = train.map(i => y[i]);
      const testX = test.map(i => x[i]);
      const testY = test.map(i => y[i]);
      const ordered = sorted(indices.map(i => x[i]));
      const excluded = data.indices.length - indices.length;
      const warnings = [];
      if (excluded) warnings.push(`目的変数または説明変数が欠損・有限でない行を${excluded}件除外しました。`);
      const common = {model,target,predictor,degree,n:indices.length,excluded_count:excluded,
        train_count:train.length,test_count:test.length,test_fraction:fraction,random_seed:seed,
        train_x:trainX,train_y:trainY,test_x:testX,test_y:testY};
      if (model === "tree") {
        // With a single feature, a left-to-right traversal gives the exact step function.
        const leaves = [];
        const fit = regressionTree(trainX.map(v => [v]), trainY, degree, null, 1,
          (lo,hi,value,depth,size) => leaves.push({lo,hi,value,depth,size}));
        const predict = v => fit([v]);
        const training = errors(trainY,trainX.map(predict));
        const testing = errors(testY,testX.map(predict));
        const actualDepth = Math.max(...leaves.map(leaf => leaf.depth));
        if (actualDepth < degree) warnings.push("分割できる葉がなくなったため、最大深さに達する前に学習が止まりました。");
        return {...common, actual_depth:actualDepth, leaf_count:leaves.length,
          train_rmse:training.rmse, test_rmse:testing.rmse, train_mae:training.mae, test_mae:testing.mae,
          curve_x:leaves.flatMap(leaf=>[leaf.lo ?? ordered[0],leaf.hi ?? ordered.at(-1)]),
          curve_y:leaves.flatMap(leaf=>[leaf.value,leaf.value]), warning:warnings.join(" ")};
      }
      const scale = standardizer(trainX);
      function polynomial(value) {
        const z = scale(value);
        return Array.from({ length: degree }, (_, i) => z ** (i + 1));
      }
      const curveX = Array.from({ length: 240 }, (_, i) => ordered[0] * (1 - i / 239) + ordered.at(-1) * (i / 239));
      const trainDesign = trainX.map(polynomial);
      const fit = linearPredictor(trainDesign, trainY);
      const predict = value => fit(polynomial(value));
      const curveY = curveX.map(predict);
      if (!curveY.every(Number.isFinite)) throw new Error("この次数では数値計算が不安定になりました。次数を下げるか、説明変数の値を確認してください。");
      const trainErrors = errors(trainY, trainX.map(predict));
      const testErrors = errors(testY, testX.map(predict));
      const { condition } = leastSquares(trainDesign.map(row => [1, ...row]), trainY);
      if (train.length <= degree + 1) warnings.push("学習データ数に対して多項式の係数が多く、推定が不安定または過学習しやすい状態です。");
      if (unique(ordered).length <= degree) warnings.push("説明変数の異なる値が次数に対して少ないため、多項式を安定して推定できない可能性があります。");
      if (degree >= 10) warnings.push("高次数では学習データへの過剰適合や数値的不安定性に注意してください。");
      if (condition > 1e12) warnings.push("多項式特徴量の条件数が大きく、係数や曲線が数値的に不安定な可能性があります。");
      return { ...common, train_rmse: trainErrors.rmse, test_rmse: testErrors.rmse,
        train_mae: trainErrors.mae, test_mae: testErrors.mae, condition_number: condition,
        curve_x: curveX, curve_y: curveY, warning: warnings.join(" ") };
    }

    function classificationMetrics(actual, predicted, categories) {
      const lookup = new Map(categories.map((label, i) => [label, i]));
      const matrix = categories.map(() => categories.map(() => 0));
      actual.forEach((label, i) => matrix[lookup.get(label)][lookup.get(predicted[i])]++);
      const metrics = categories.map((label, i) => {
        const support = sum(matrix[i]);
        const predictedCount = sum(matrix.map(row => row[i]));
        const correct = matrix[i][i];
        return { category: label, support, predicted_count: predictedCount, precision: predictedCount ? correct / predictedCount : null,
          recall: support ? correct / support : null, f1: support && predictedCount ? 2 * correct / (support + predictedCount) : null };
      });
      function averages(weighted) {
        return Object.fromEntries(["precision", "recall", "f1"].map(key => [key, weighted
          ? sum(metrics.map(metric => (metric[key] ?? 0) * metric.support)) / actual.length
          : mean(metrics.map(metric => metric[key] ?? 0))]));
      }
      return { accuracy: sum(matrix.map((row, i) => row[i])) / actual.length, confusion_matrix: matrix,
        class_metrics: metrics, macro_average: averages(false), weighted_average: averages(true) };
    }

    function fitModel(kind, trainX, training, seed, classify, warnings) {
      const k = Math.min(5, trainX.length);
      function neighbors(row) {
        const nearest = [];
        for (let i = 0; i < trainX.length; i++) {
          let distance = 0;
          for (let j = 0; j < row.length; j++) distance += (trainX[i][j] - row[j]) ** 2;
          if (nearest.length === k && distance >= nearest[k-1].distance) continue;
          const pos = nearest.findIndex(item => distance < item.distance);
          nearest.splice(pos < 0 ? nearest.length : pos, 0, { distance, value: training[i] });
          if (nearest.length > k) nearest.pop();
        }
        return nearest.map(item => item.value);
      }
      function vote(values) {
        const counts = countValues(values);
        // Neighbor order breaks vote ties in favor of the nearest tied class.
        return values.reduce((best, v) => counts.get(v) > counts.get(best) ? v : best);
      }

      if (kind === "baseline") {
        if (!classify) {
          const average = mean(training);
          return () => average;
        }
        const majority = vote(training);
        return () => majority;
      }
      if (kind === "knn") return row => classify ? vote(neighbors(row)) : mean(neighbors(row));
      if (kind === "neural") return neuralPredictor(trainX, training, seed, classify ? unique(training) : null);
      if (classify) return fitClassifier(kind, trainX, training, seed);
      switch (kind) {
        case "linear": return linearPredictor(trainX, training);
        case "tree": return regressionTree(trainX, training, 4);
        case "forest": return regressionForest(trainX, training, seed);
        case "svr": return DataLabModels.fitSvr(trainX, training);
        case "quadratic": {
          const square = ([x]) => [x, x*x];
          if (unique(trainX.map(row=>row[0])).length < 3) warnings.push("訓練データの説明変数が3種類未満のため、2次式の係数は一意に決まりません。");
          const fit = linearPredictor(trainX.map(square), training);
          return row => fit(square(row));
        }
        default: throw new Error("回帰モデルの種類が不正です。");
      }
    }

    function modelLabel(kind, name, n, classify) {
      if (kind === "knn") return name+"（k="+Math.min(n,5)+"）";
      if (!classify && kind === "tree") return name+"（最大深さ4）";
      if (kind === "svm") return "サポートベクターマシン（RBF）";
      return name;
    }

    function scaleInputs(kind, classify) {
      return !classify || !["tree","forest"].includes(kind);
    }

    // CART regression. Maximize the reduction in within-leaf squared error.
    function regressionTree(rows, targets, maxDepth, random = null, minLeaf = 2, onLeaf = null) {
      const columns = rows[0].map((_, j) => j);
      const subset = Math.ceil(Math.sqrt(columns.length));
      function build(indices, depth, lo, hi) {
        const n = indices.length;
        const average = mean(indices.map(i => targets[i]));
        function leaf() {
          onLeaf?.(lo,hi,average,depth,n);
          return () => average;
        }
        if (depth >= maxDepth || n < 2*minLeaf || indices.every(i => targets[i] === targets[indices[0]])) return leaf();
        let bestGain = 0, feature, threshold;
        const candidates = random ? random.shuffle(columns) : columns;
        for (const [position, j] of candidates.entries()) {
          // Continue past the random subset only if no usable split was found.
          if (random && position >= subset && bestGain > 0) break;
          const order = indices.slice().sort((a,b) => rows[a][j] - rows[b][j]);
          let centeredSum = 0;
          for (let left = 1; left <= n - minLeaf; left++) {
            centeredSum += targets[order[left - 1]] - average;
            const a = rows[order[left - 1]][j], b = rows[order[left]][j];
            if (left < minLeaf || a === b) continue;
            const gain = centeredSum ** 2 * n / (left * (n - left));
            if (gain > bestGain) {
              bestGain = gain;
              feature = j;
              const midpoint = a / 2 + b / 2;
              threshold = midpoint >= a && midpoint < b ? midpoint : a;
            }
          }
        }
        if (!bestGain) return leaf();
        const left = [], right = [];
        for (const i of indices) (rows[i][feature] <= threshold ? left : right).push(i);
        const low = build(left, depth + 1, lo, threshold), high = build(right, depth + 1, threshold, hi);
        return row => row[feature] <= threshold ? low(row) : high(row);
      }
      return build(rows.map((_, i) => random ? random.index(rows.length - 1) : i), 0);
    }

    function regressionForest(rows, targets, seed) {
      const random = randomGenerator(seed);
      const trees = Array.from({length:100}, () => regressionTree(rows, targets, 8, random));
      return row => mean(trees.map(tree => tree(row)));
    }

    // Shared tanh layer; linear output for regression, softmax for classification.
    function neuralPredictor(rows, targets, seed, classes = null) {
      const average = classes ? 0 : mean(targets);
      const scale = classes ? 1 : Math.sqrt(mean(targets.map(y => (y - average) ** 2)));
      if (!scale) return () => average;
      const outputs = classes ? classes.length : 1;
      const labels = classes && targets.map(y => classes.indexOf(y));
      const width = rows[0].length, units = 8;
      const random = randomGenerator(seed);
      const weight = limit => (random.index(0xffffff) / 0xffffff * 2 - 1) * limit;
      // Each hidden unit stores its input weights, bias and output weight.
      const stride = width + 1 + outputs, bias = units * stride;
      const params = new Float64Array(bias + outputs);
      for (let base = 0; base < bias; base += stride) {
        for (let j = 0; j < width; j++) params[base+j] = weight(Math.sqrt(6 / (width + units)));
        for (let c = 0; c < outputs; c++) params[base+width+1+c] = weight(Math.sqrt(6 / (units + outputs)));
      }
      const hidden = new Float64Array(units);
      const output = new Float64Array(outputs);
      function forward(row) {
        for (let c = 0; c < outputs; c++) output[c] = params[bias+c];
        for (let h = 0; h < units; h++) {
          const base = h * stride;
          let z = params[base+width];
          for (let j = 0; j < width; j++) z += params[base+j] * row[j];
          hidden[h] = Math.tanh(z);
          for (let c = 0; c < outputs; c++) output[c] += hidden[h] * params[base+width+1+c];
        }
        if (classes) {
          const peak = Math.max(...output);
          let total = 0;
          for (let c = 0; c < outputs; c++) total += (output[c] = Math.exp(output[c] - peak));
          for (let c = 0; c < outputs; c++) output[c] /= total;
        }
      }
      // Full-batch Adam on cross-entropy or mean squared error.
      const delta = new Float64Array(outputs);
      const grad = new Float64Array(params.length);
      const first = new Float64Array(params.length), second = new Float64Array(params.length);
      for (let step = 1; step <= 250; step++) {
        grad.fill(0);
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          forward(row);
          for (let c = 0; c < outputs; c++) {
            delta[c] = classes ? (output[c] - Number(labels[i] === c)) / rows.length
              : 2 * (output[c] - (targets[i] - average) / scale) / rows.length;
            grad[bias+c] += delta[c];
          }
          for (let h = 0; h < units; h++) {
            const base = h * stride, a = hidden[h];
            let propagated = 0;
            for (let c = 0; c < outputs; c++) {
              propagated += delta[c] * params[base+width+1+c];
              grad[base+width+1+c] += delta[c] * a;
            }
            const dz = propagated * (1 - a*a);
            for (let j = 0; j < width; j++) grad[base+j] += dz * row[j];
            grad[base+width] += dz;
          }
        }
        const correction1 = 1 - 0.9 ** step, correction2 = 1 - 0.999 ** step;
        for (let j = 0; j < params.length; j++) {
          first[j] = 0.9 * first[j] + 0.1 * grad[j];
          second[j] = 0.999 * second[j] + 0.001 * grad[j] ** 2;
          params[j] -= 0.01 * (first[j] / correction1) / (Math.sqrt(second[j] / correction2) + 1e-8);
        }
      }
      return row => {
        forward(row);
        return classes ? classes[output.indexOf(Math.max(...output))] : average + scale * output[0];
      };
    }

    function crossValidationSplits(indices, labels, count, seed) {
      if (![3,5,10].includes(count)) throw new Error("交差検証は3・5・10分割から選んでください。");
      if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error("乱数シードは0以上4294967295以下で指定してください。");
      const random = randomGenerator(seed);
      const groups = new Map();
      for (const index of indices) {
        const key = labels ? labels[index] : null;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(index);
      }
      if (labels) {
        if (groups.size < 2) throw new Error("分類には2種類以上のカテゴリーが必要です。");
        for (const [label, group] of groups) {
          if (group.length < count) throw new Error(`「${label}」は${group.length}件です。層化${count}分割には各カテゴリー${count}件以上が必要です。分割数を減らすか、1回分割を選んでください。`);
        }
      } else if (indices.length < 2 * count) {
        throw new Error(`回帰の${count}分割には有効なデータが${2*count}件以上必要です。分割数を減らしてください。`);
      }
      // Continue the round robin across classes to balance total fold sizes too.
      const bins = Array.from({length:count}, () => []);
      let next = 0;
      for (const group of groups.values()) {
        for (const index of random.shuffle(group)) bins[next++ % count].push(index);
      }
      return bins.map(test => ({
        test, train:random.shuffle(bins.filter(bin => bin !== test).flat())
      }));
    }

    function compareModels(task, target, predictors, fraction = 0.2, seed = 42, folds = 1, selected = null) {
      if (!["classifier", "regression"].includes(task)) throw new Error("回帰または分類を選択してください。");
      const classify = task === "classifier";
      validate(target, predictors, classify ? "category" : "numeric");
      const available = comparisonModels(task, predictors.length === 1 && data.columns.get(predictors[0]).type === "numeric");
      const models = new Set(selected ?? Object.keys(available));
      if (!models.size || [...models].some(id => !Object.hasOwn(available,id))) {
        throw new Error("利用可能なモデルを1つ以上選択してください。");
      }
      const raw = data.columns.get(target).values;
      const values = classify ? raw.map(v => v === null ? null : String(v)) : raw;
      const usable = data.indices.filter(i => classify ? values[i] !== null : Number.isFinite(values[i]));
      const labels = classify ? values : null;
      const excluded = data.indices.length - usable.length;
      const run = split => evaluateSplit(classify, predictors, values, split, seed, models);
      if (folds === 1) return { task,target,predictors,seed,fraction,excluded,
        ...run(splitRows(usable, fraction, seed, labels)) };

      const parts = crossValidationSplits(usable, labels, folds, seed).map(run);
      const order = parts.flatMap((part, fold) => part.test_rows.map((row, i) =>
        ({row, fold, i}))).sort((a,b) => a.row-b.row);
      const results = parts[0].results.map((model, j) => {
        const scores = parts.map(part => part.results[j]);
        const summary = {name:model.name, predicted:order.map(({fold,i}) => scores[fold].predicted[i])};
        for (const set of ["train","test"]) {
          summary[set] = {};
          summary[set+"_sd"] = {};
          for (const key of Object.keys(model[set])) {
            const numbers = scores.map(m => m[set][key]);
            const avg = numbers.every(Number.isFinite) ? mean(numbers) : null;
            summary[set][key] = avg;
            summary[set+"_sd"][key] = avg === null ? null : Math.sqrt(mean(numbers.map(v => (v-avg)**2)));
          }
        }
        return summary;
      });
      return { task,target,predictors,seed,excluded,folds,results,
        warnings:unique(parts.flatMap(p => p.warnings)),
        test_rows:order.map(o => o.row), actual:order.map(o => values[o.row-2]),
        fold_ids:order.map(o => o.fold+1),
        splits:parts.map(({train_count,test_count,results}) => ({
          train_count,test_count,results:results.map(({train,test})=>({train,test}))
        })) };
    }

    // Fit all preprocessing and models anew on this split's training rows.
    function evaluateSplit(classify, predictors, values, {train,test}, seed, models) {
      const training = train.map(i => values[i]);
      const actual = test.map(i => values[i]);
      const categories = classify ? unique(training) : [];
      const results = [], warnings = [];
      const encoded = new Map();
      function features(scale) {
        if (!encoded.has(scale)) {
          const { encode } = preprocess(predictors, train, scale);
          const row = i => encode(name => data.columns.get(name).values[i]);
          encoded.set(scale, { trainX: train.map(row), testX: test.map(row) });
        }
        return encoded.get(scale);
      }
      function score(truth, predictions) {
        if (!classify) return errors(truth, predictions);
        const m = classificationMetrics(truth, predictions, categories);
        return { accuracy: m.accuracy, ...m.macro_average };
      }
      function evaluate(name, trainX, testX, fit) {
        const predicted = testX.map(row => fit(row));
        results.push({ name, train: score(training, trainX.map(row => fit(row))),
          test: score(actual, predicted), predicted });
      }
      const options = comparisonModels(classify ? "classifier" : "regression", true);
      for (const [kind, name] of Object.entries(options)) {
        if (!models.has(kind)) continue;
        const {trainX,testX} = features(scaleInputs(kind,classify));
        const fit = fitModel(kind,trainX,training,seed,classify,warnings);
        evaluate(modelLabel(kind,name,train.length,classify),trainX,testX,fit);
      }
      if (!classify) {
        const {trainX} = features(true);
        if (train.length <= trainX[0].length + 1) warnings.push("説明変数の数に対して訓練データが少ないため、過学習に注意してください。");
        if (results[0].test.r_squared === null) warnings.push("テストデータの目的変数が一定のためR²は算出できません。");
      }
      return {train_count: train.length, test_count: test.length,
        test_rows: test.map(i => i + 2), actual, results, warnings };
    }

    function classification(target, predictors, kind = "logistic", fraction = 0.2, seed = 42) {
      validate(target, predictors, "category");
      const names = comparisonModels("classifier");
      if (!Object.hasOwn(names,kind)) throw new Error("分類モデルの種類が不正です。");
      const labels = data.columns.get(target).values.map(value => value === null ? null : String(value));
      const indices = data.indices.filter(i => labels[i] !== null);
      const { train, test } = splitRows(indices, fraction, seed, labels);
      const counts = countValues(indices.map(i => labels[i]));
      const categories = [...counts.keys()];
      const { schema, encode } = preprocess(predictors, train, scaleInputs(kind,true));
      const row = i => encode(name => data.columns.get(name).values[i]);
      const trainingLabels = train.map(i => labels[i]);
      const actual = test.map(i => labels[i]);
      const fit = fitModel(kind, train.map(row), trainingLabels, seed, true);
      const scores = classificationMetrics(actual, test.map(i => fit(row(i))), categories);
      const distribution = samples => {
        const frequencies = countValues(samples);
        return Object.fromEntries(categories.map(label => [label, frequencies.get(label) || 0]));
      };
      const excluded = data.indices.length - indices.length;
      const warnings = [];
      if (excluded) warnings.push(`目的変数が欠損している行を${excluded}件除外しました。説明変数の欠損は訓練データで学習した補完処理を適用しています。`);
      const sizes = sorted([...counts.values()]);
      if (sizes.at(-1) / sizes[0] >= 5) warnings.push("カテゴリーごとのデータ数に偏りがあります。正解率だけでなく各カテゴリーの指標と混同行列も確認してください。");
      models.set("classifier", { target, schema, predict: read => fit(encode(read)) });
      return { target, predictors, predictor_schema: schema, model_key: kind, model_name: modelLabel(kind,names[kind],train.length,true), n: indices.length,
        excluded_target_count: excluded, train_count: train.length, test_count: test.length, test_fraction: fraction, random_seed: seed,
        categories, class_counts: Object.fromEntries(counts), train_distribution: distribution(trainingLabels),
        test_distribution: distribution(actual), ...scores, warning: warnings.join(" ") };
    }

    function predict(kind, values) {
      const model = models.get(kind);
      if (!model) throw new Error(`先に${kind === "regression" ? "回帰" : "分類"}モデルを学習してください。`);
      const row = new Map(model.schema.map(({ name, type }) => {
        const value = Object.hasOwn(values, name) ? values[name] : null;
        if (value == null || String(value).trim() === "") throw new Error(`説明変数「${name}」を入力してください。`);
        if (type === "category") return [name, String(value)];
        const number = numeric(value);
        if (!Number.isFinite(number)) throw new Error(`説明変数「${name}」には有限の数値を入力してください。`);
        return [name, number];
      }));
      const prediction = model.predict(name => row.get(name));
      if (typeof prediction === "number" && !Number.isFinite(prediction)) {
        throw new Error("予測値を計算できませんでした。入力値を確認してください。");
      }
      return { target: model.target, prediction };
    }

    return { loadCsv, restoreCsv, getSummary, getPreviewRows, getDataStatistics, observeColumn, setColumnType, univariate, correlationMatrix, correlationPoints, bivariate, multipleRegression, logisticRegression, categoricalGroup,
      comparisonGroups, welchTTest, welchAnova, gamesHowell, crossTabulation, mlRegression, polynomialRegression, overfitExperiment, classification, compareModels, predict };
  }

  function comparisonModels(task, singleNumeric) {
    return task === "classifier" ? {
      baseline:"基準・最多カテゴリー", logistic:"ロジスティック回帰", knn:"k近傍法", tree:"決定木",
      forest:"ランダムフォレスト", svm:"サポートベクターマシン（SVM）", neural:"ニューラルネットワーク分類"
    } : {
      baseline:"基準・平均値", linear:"線形回帰", knn:"k近傍回帰", tree:"決定木回帰",
      forest:"ランダムフォレスト回帰", svr:"サポートベクター回帰（SVR）", neural:"ニューラルネットワーク回帰",
      ...(singleNumeric ? {quadratic:"2次多項式回帰"} : {})
    };
  }
  globalThis.DataLabCore = { createSession, comparisonModels };
})();
