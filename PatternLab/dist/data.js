/* 教材用の架空データ。定義を差し替えても分析ロジックは共通。 */
(function (root) {
  "use strict";

  const definitions = [
    {
      id: "A", icon: "basket", title: "顧客の購買行動", tag: "クラスタリング向き", size: 150, seed: 2101,
      description: "架空のオンラインショップでの年間の購買・閲覧行動です。購買金額や頻度、割引の使い方から、顧客グループの違いを見つけます。",
      focus: "年間購入金額が近くても、購入頻度や割引利用率には違いがあるでしょうか。",
      features: [
        ["年齢", "歳", "顧客の年齢"], ["年間購入金額", "万円", "1年間に購入した合計金額"],
        ["購入頻度", "回/年", "1年間に購入した回数"], ["平均購入単価", "円", "1回あたりの平均購入金額"],
        ["割引利用率", "%", "割引を利用した購入の割合"], ["Webサイト訪問頻度", "回/月", "1か月あたりのサイト訪問回数"]
      ],
      generate(g, z) {
        const activity = [1.3, .25, -1.1][g] + .52 * z();
        const discount = [-.7, 1.35, -.3][g] + .53 * z();
        const frequency = integer(18 + activity * 10 + z() * 3, 2, 55);
        const unit = bound(3400 + activity * 260 - discount * 650 + z() * 450, 900, 6500);
        return [integer(38 + [3, -5, 4][g] + z() * 10, 18, 74), round(frequency * unit / 10000),
          frequency, Math.round(unit), integer(41 + 24 * discount, 1, 98),
          integer(12 + 5 * activity + 2.4 * discount + z() * 2.5, 1, 45)];
      }
    },
    {
      id: "B", icon: "book", title: "学生の学習行動", tag: "両方の分析向き", size: 144, seed: 2102,
      description: "架空の授業で記録した学生の学習行動です。学習時間、授業への参加、得点の組み合わせを観察します。",
      focus: "授業への参加が多い学生と、自主学習に時間をかける学生は、同じグループにまとまるでしょうか。",
      features: [
        ["週間学習時間", "時間", "授業外で1週間に学習した合計時間"], ["授業出席率", "%", "授業に出席した割合"],
        ["課題提出率", "%", "課題を期限内に提出した割合"], ["小テスト得点", "点", "小テストの平均点（100点満点）"],
        ["自主学習時間", "時間", "週間学習時間のうち、課題以外に自主学習した時間"]
      ],
      generate(g, z) {
        const attendance = [1.15, -.45, -.8][g] + .58 * z();
        const independent = [.22, 1.27, -.95][g] + .57 * z();
        const self = bound(4 + independent * 2.65 + z() * .7, .1, 14);
        return [round(self + bound(4 + 1.6 * attendance + .8 * z(), .5, 10)),
          integer(80 + attendance * 12 + z() * 4, 32, 100),
          integer(79 + 12 * attendance + 4 * independent + z() * 5, 25, 100),
          integer(68 + 7 * attendance + 9 * independent + z() * 5, 25, 100), round(self)];
      }
    },
    {
      id: "C", icon: "food", title: "食品の栄養成分", tag: "両方の分析向き", size: 156, seed: 2103,
      description: "架空の食品の100 gあたりの栄養成分です。エネルギーと三大栄養素の関係や、食品ごとの特徴を観察します。",
      focus: "エネルギーの高い食品を、脂質や利用可能炭水化物の違いでさらに分けられるでしょうか。",
      features: [
        ["エネルギー", "kcal", "100 gあたりのエネルギー。教材では成分量（g）をタンパク質×4、脂質×9、利用可能炭水化物×4、食物繊維×2として合計し、整数に丸めます。"],
        ["タンパク質", "g", "100 gあたりのタンパク質"], ["脂質", "g", "100 gあたりの脂質"],
        ["利用可能炭水化物", "g", "100 gあたりの利用可能炭水化物"],
        ["食物繊維", "g", "100 gあたりの食物繊維"], ["ナトリウム", "mg", "100 gあたりのナトリウム"]
      ],
      generate(g, z) {
        const dense = z(), savory = z();
        const protein = round(bound([3, 8, 21, 8][g] + 2.4 * dense + 2 * z(), .1, 25));
        const fat = round(bound([1, 6, 12, 23][g] + 3.3 * dense + 3 * z(), .1, 30));
        const availableCarbs = round(bound([10, 49, 5, 36][g] + 6 * dense + 7 * z(), .1, 60));
        const fiber = round(bound([3.7, 6, .8, 2.5][g] + .5 * dense + 1.2 * z(), .1, 10));
        const sodium = integer([55, 170, 290, 440][g] + 100 * savory + 45 * z(), 1, 1000);
        const energy = Math.round(round(4 * protein + 9 * fat + 4 * availableCarbs + 2 * fiber));
        return [energy, protein, fat, availableCarbs, fiber, sodium];
      }
    },
    {
      id: "D", icon: "star", title: "商品評価アンケート", tag: "PCA向き", size: 160, seed: 2104,
      description: "架空の製品に対する6項目の満足度です。各項目は1～5点で、点数が高いほど満足度が高いことを表します。",
      focus: "品質・耐久性と、価格・デザインの評価は、同じ軸で表せるでしょうか。",
      features: [
        ["価格評価", "点", "価格への満足度"], ["品質評価", "点", "品質への満足度"],
        ["デザイン評価", "点", "見た目への満足度"], ["使いやすさ", "点", "操作への満足度"],
        ["耐久性", "点", "長く使えることへの満足度"], ["機能性", "点", "機能への満足度"]
      ],
      generate(g, z) {
        const practical = z(), appeal = z(), overall = .32 * z();
        return [.77 * appeal - .22 * practical, .88 * practical + .18 * appeal,
          .9 * appeal, .58 * practical + .48 * appeal, .94 * practical,
          .81 * practical + .24 * appeal].map(value => round(bound(3.2 + value + overall + .37 * z(), 1, 5)));
      }
    }
  ];

  function bound(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function round(x) { return Math.round(x * 10) / 10; }
  function integer(x, lo, hi) { return Math.round(bound(x, lo, hi)); }

  const math = typeof module !== "undefined" && module.exports ? require("./analysis.js") : root.LabMath;
  const datasets = definitions.map(({ generate, seed, size, features, ...details }) => {
    const rng = math.random(seed);
    const normal = () => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-12))) * Math.cos(2 * Math.PI * rng());
    const groupCount = details.id === "C" ? 4 : 3;
    return { ...details, features, rows: Array.from({ length: size }, (_, i) => generate(i % groupCount, normal)) };
  });
  if (typeof module !== "undefined" && module.exports) module.exports = datasets;
  else root.LabData = datasets;
})(globalThis);
