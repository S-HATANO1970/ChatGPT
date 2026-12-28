(() => {
  "use strict";

  const { randomGenerator } = DataLabModels;
  const decimal = value => Number(value.toFixed(1));

  function normal(random) {
    const uniform = () => (random.index(0xffffffff) + 0.5) / 0x100000000;
    return Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  }

  const patterns = [
    {
      id: "study", rowCount: 80,
      label: "勉強時間とテスト得点",
      description: "80件。テスト得点のヒストグラムを描き、勉強時間を使って相関・回帰を試せます。睡眠時間には欠損値もあります。",
      columns: ["テスト得点", "勉強時間（時間）", "睡眠時間（時間）"],
      seed: 42,
      rows: random => Array.from({ length: 80 }, (_, i) => {
        const study = (5 + random.index(95)) / 10;
        const sleep = (50 + random.index(40)) / 10;
        const score = 36 + 4.8 * study + 1.2 * sleep + 4 * normal(random);
        return [decimal(score), study, i % 19 === 0 ? "" : sleep];
      })
    },
    {
      id: "fertilizer", rowCount: 72,
      label: "肥料別の作物の成長",
      description: "72件。伸びた高さを3種類の肥料で比べ、箱ひげ図・Welch検定・Games–Howell法を試せます。",
      columns: ["伸びた高さ（cm）", "肥料"],
      seed: 84,
      // 肥料Bは「よく効く株」と「合わない株」に分かれ、直線的な境界では分類しにくい。
      rows: random => random.shuffle([
        ["無施肥", [17.0], 2.2],
        ["肥料A", [23.0], 2.4],
        ["肥料B", [12.0, 29.0], 2.4]
      ].flatMap(([fertilizer, means, spread]) =>
        Array.from({ length: 24 }, (_, i) =>
          [decimal(means[i % means.length] + spread * normal(random)), fertilizer])
      ))
    },
    {
      id: "curve", rowCount: 32,
      label: "曲線データと過学習",
      description: "32件。観測値を目的変数、入力値を説明変数にして、多項式の次数や決定木の深さと過学習の関係を調べます。",
      columns: ["観測値", "入力値"],
      seed: 126,
      rows: random => Array.from({ length: 32 }, (_, i) => {
        const x = (i - 15) / 5;
        return [decimal(20 + 1.8 * x - 1.4 * x ** 2 + 2 * normal(random)), x];
      })
    },
    {
      id: "flowers", rowCount: 120,
      label: "花の種類を分類",
      description: "120件。花びらの長さ・幅から花の種類を予測し、6種類の分類モデルを比べられます。種類と栽培区画のクロス集計も試せます。",
      columns: ["花の種類", "花びらの長さ（cm）", "花びらの幅（cm）", "栽培区画"],
      seed: 168,
      // 花Bには2つの系統があり、花Cを両側から挟むように分布する。
      rows: random => random.shuffle([
        ["花A", [[2.3, 0.8]], 0.50, 0.28, "北"],
        ["花B", [[2.5, 2.1], [5.4, 0.9]], 0.50, 0.28, "中央"],
        ["花C", [[4.0, 1.5]], 0.55, 0.30, "南"]
      ].flatMap(([kind, centers, lengthSd, widthSd, usualPlot]) => {
        const otherPlots = ["北", "中央", "南"].filter(plot => plot !== usualPlot);
        return Array.from({ length: 40 }, (_, i) => {
          const [length, width] = centers[i % centers.length];
          return [
            kind,
            decimal(length + lengthSd * normal(random)),
            decimal(width + widthSd * normal(random)),
            i < 28 ? usualPlot : otherPlots[i % 2]
          ];
        });
      }))
    },
    {
      id: "exam", rowCount: 180, seed: 210,
      label: "学習時間と試験の合否",
      description: "180件。学習時間と合格確率の関係をロジスティック回帰で調べ、模試得点と講習受講の有無を加えて比較できます。",
      columns: ["合否", "週間学習時間", "模試得点", "講習受講"],
      rows: random => Array.from({ length: 180 }, () => {
        const hours = decimal(1 + random.index(141) / 10);
        const score = 30 + random.index(61);
        const course = random.index(2);
        const z = 0.42 * (hours - 8) + 0.04 * (score - 60) + 0.7 * course - 0.35;
        const pass = random.index(100000) / 100000 < 1 / (1 + Math.exp(-z));
        return [pass ? "合格" : "不合格", hours, score, course ? "あり" : "なし"];
      })
    }
   ];

  const shared = globalThis.PatternSamples;
  patterns.push(...shared);

  function csvField(value) {
    const field = String(value);
    return /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
  }

  function generate(id) {
    const pattern = patterns.find(candidate => candidate.id === id);
    if (!pattern) throw new Error("サンプルの種類を選択してください。");
    if (pattern.csv) return { filename: "datalab-" + id + ".csv", csv: pattern.csv };
    const rows = [pattern.columns, ...pattern.rows(randomGenerator(pattern.seed))];
    const csv = rows.map(row => row.map(csvField).join(",")).join("\r\n");
    return { filename: `datalab-${id}.csv`, csv: `\uFEFF${csv}\r\n` };
  }

  // Curated for the original sample columns, before user changes to variable types.
  const all = patterns.map(p => p.id);
  const groups = ["fertilizer", "flowers", "exam"];
  const numericPairs = all.filter(id => id !== "fertilizer");
  const guide = [
    ["summary", "単変量分析", all, []],
    ["ttest", "t検定", groups, ["exam"]],
    ["anova", "一元配置分散分析", groups, ["fertilizer"]],
    ["multiple", "多重比較", ["fertilizer", "flowers"], ["fertilizer"]],
    ["correlation", "相関分析", numericPairs, ["study", "A", "D"]],
    ["cross", "クロス集計・独立性検定", ["flowers", "exam"], ["flowers"]],
    ["linear", "単回帰分析", numericPairs, ["study", "curve"]],
    ["dummy", "質的変数を使う線形回帰", groups, []],
    ["multilinear", "重回帰分析", ["study", "flowers", "exam", ...shared.map(d => d.id)], ["study", "C"]],
    ["logistic", "ロジスティック回帰", ["exam"], ["exam"]],
    ["regression", "回帰", all, ["study", "B"]],
    ["classifier", "分類", groups, ["flowers", "exam"]],
    ["compareRegression", "モデル比較（回帰）", all, ["curve", "B"]],
    ["compareClassifier", "モデル比較（分類）", groups, ["flowers"]],
    ["overfit", "過学習・多項式と決定木", numericPairs, ["curve"]]
  ].map(([key, label, available, recommended]) => ({
    key, label, available, recommended, ml: ["regression", "classifier", "compareRegression", "compareClassifier", "overfit"].includes(key)
  }));

  globalThis.DataLabSamples = {
    guide, shared,
    options: patterns.map(({ id, label, description, rowCount, columns }) =>
      ({ id, label, description, rowCount, columnCount: columns.length })),
    generate
  };
})();
