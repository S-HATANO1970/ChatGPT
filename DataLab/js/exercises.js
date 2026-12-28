// Column positions refer to the original sample, independent of translated labels.
globalThis.DataLabExercises = {
  clusterScores: {
    method: "anova", target: 4, predictors: [6], title: "学習行動のグループごとに小テスト得点を比べよう",
    steps: "クラスタ番号を質的変数として扱います。箱ひげ図で得点の分布を比べ、平均点の高い群がPatternLabでどんな特徴を持っていたか確認しましょう。",
    example: "学習行動4変数だけでK＝3とした標準設定では、各群の平均は約54点・74点・80点です。クラスタ番号に大小の意味はありません。得点も使ってグループを作った場合、その差を独立した検証とはみなせません。"
  },
  study: {
    method: "correlation", title: "得点と強く関連するのは、勉強時間と睡眠時間のどちら？",
    steps: "Pearsonの相関行列でテスト得点の行を見て、2つのセルを順番に選びましょう。散布図の形と有効件数にも注目してください。",
    example: "勉強時間との相関は約0.95（80件）、睡眠時間とは約0.22（75件）です。睡眠時間の欠損5件は、その変数を含むペアだけで除外されます。"
  },
  fertilizer: {
    method: "anova", target: 0, predictors: [1], title: "平均の成長量に差があるのはどの肥料の組み合わせ？",
    steps: "Welchの分散分析で全体の差を確認し、Games–Howell法で95%同時信頼区間が0をまたがない組を探しましょう。",
    example: "肥料Aと無施肥の平均差は約6.57 cmです。肥料Bはばらつきが大きく、ほかの2群との有意差は確認できません。"
  },
  curve: {
    method: "overfit", target: 0, predictors: [1], title: "次数や木の深さを増やすと、未知のデータにもよく当てはまる？",
    steps: "多項式回帰で2次と15次を試します。次に決定木回帰で最大深さを2、4、8と変え、「試したモデルを比較」で訓練とテストのRMSEを見比べましょう。",
    example: "2次から15次で、訓練RMSEは約1.95から1.05に下がり、テストRMSEは約2.01から49.83に上がります。決定木も深さ2から8で訓練RMSEは約1.60から0に下がり、テストRMSEは約2.21から3.89に上がります。"
  },
  flowers: {
    method: "compare", task: "classifier", target: 0, predictors: [1,2], title: "花びらの長さと幅だけで花の種類を当てられる？",
    steps: "6つのモデルの正解率とマクロF1を比べ、予測一覧でどの花を取り違えているか調べましょう。",
    example: "この分割ではSVMが24件中22件を正しく分類します。乱数シードを変え、順位が同じか確かめましょう。"
  },
  exam: {
    method: "logistic", target: 0, predictors: [1], title: "週間学習時間と合格確率にはどんな関係がある？",
    steps: "合格を1として確率曲線を表示し、時間を動かしましょう。次に模試得点と講習受講を加え、学習時間のオッズ比を比べます。",
    example: "学習時間だけでは1時間あたりのオッズ比は約1.50、ほかの2変数も含めると約1.59です。確率そのものの倍率ではありません。"
  },
  A: {
    method: "correlation", title: "購入頻度が高い顧客ほど年間購入金額も高い？",
    steps: "相関行列で年間購入金額と購入頻度、平均購入単価と割引利用率の2組を選び、散布図の向きを比べましょう。",
    example: "前者は約0.93、後者は約−0.81です。年間購入金額は購入頻度と単価から作られているため、強い関連には計算上の理由もあります。",
    page: "cluster", follow: "全6変数でK＝3のクラスタを作り、購入頻度・平均購入単価・割引利用率の平均を比べます。各グループの買い方に名前を付けましょう。"
  },
  B: {
    method: "compare", task: "regression", target: 3, predictors: [0,1,2,4], title: "学習行動から小テスト得点をどの程度予測できる？",
    steps: "小テスト得点を目的変数にして、残りの4変数でモデルを比較します。平均値による予測からRMSEがどれだけ小さくなったか読み取りましょう。",
    example: "平均値のRMSEは約13.10点、線形回帰は約5.88点、k近傍回帰は約6.43点です。分け方を変えた場合も比べてみましょう。",
    page: "cluster", follow: "実習リンクでは小テスト得点を除いた学習行動4変数でK＝3に設定します。統合分析で結果CSVを保存し、DataLabに戻ってクラスタ別の小テスト得点を比較しましょう。"
  },
  C: {
    method: "linear", target: 0, predictors: [1,2,3,4], title: "栄養成分が1 g増えるとエネルギーは何kcal変わる？",
    steps: "タンパク質・脂質・利用可能炭水化物・食物繊維で重回帰分析を行い、標準化する前の係数を比べましょう。",
    example: "係数は順に約4、9、4、2です。この教材でエネルギーを計算した式をほぼ復元できています。端数処理があるため完全には一致しません。",
    page: "pca", follow: "全6変数で主成分負荷量を確認し、エネルギーと同じ方向に動く成分を探します。次にエネルギーを外すと、軸の意味はどう変わるでしょうか。"
  },
  D: {
    method: "correlation", rank: true, title: "評価の順位が似ている項目のまとまりを探そう",
    steps: "Spearmanの相関行列で、品質評価と耐久性、価格評価とデザイン評価、価格評価と品質評価を比べます。",
    example: "順位相関は順に約0.84、0.77、0.03です。前の2組はそれぞれ強い正の関連があり、価格と品質の順位にはほとんど関連がありません。",
    page: "factor", follow: "2因子を抽出し、バリマックス回転後の負荷量と相関行列のまとまりを比べましょう。統合分析では元の変数と因子得点での分類を比較します。"
  }
};

// PatternLabの元の分類を使う。比較先は番号を対応づけた別の列。
globalThis.PatternFollowups = {
  B: DataLabExercises.clusterScores,
  ...Object.fromEntries([
    ["A", 2, "買い方の違いは購入頻度にどう表れる？", "購入頻度", "約8回、19回、32回"],
    ["C", 0, "栄養構成で分けた食品のエネルギーを比べよう", "エネルギー", "約182、213、392 kcal"],
    ["D", 3, "評価のまとまりごとに使いやすさを比べよう", "使いやすさ", "約2.6点、3.1点、4.1点"]
  ].map(([id,index,title,label,means])=>[id,{
    method:"anova", target:index+1, predictors:[7], title,
    steps:label+"の箱ひげ図と平均をクラスタ別に読み、PatternLabの特徴表と対応づけてください。比較先の所属がある場合はグループ分けを切り替えてみましょう。",
    example:"元の6変数を標準化した既定のk-means法（K＝3）では、各群の平均は低い順に"+means+"です。分類に使用した項目なので、差は探索的に読み取ります。"
  }]))
};

globalThis.patternResultInfo = function(headers) {
  if(headers[0]!=="データID") return null;
  const pos=headers.findIndex((h,i)=>h==="クラスタ番号" && headers[i+1]==="PC1" && headers[i+2]==="PC2");
  if(pos<1) return null;
  const sample=DataLabSamples.shared.find(d=>d.columns.length===pos-1 && d.columns.every((h,i)=>headers[i+1]===h));
  return {sample,groups:headers.slice(pos).filter(h=>h==="クラスタ番号" || /^クラスタ番号（.+・対応済）$/.test(h))};
};
