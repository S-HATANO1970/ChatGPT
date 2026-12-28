# プロジェクト構成と教材編集ガイド

Neural Playgroundのサイト名称、日本語副題、紹介文は `index.html`、表示スタイルは `css/style.css` にあります。公開URLと保存形式の識別子は既存のものを使用します。

## ディレクトリ構成

```text
index.html                  トップ、共通ナビゲーション、単独実験のHTML
css/
  style.css                 共通部品と単独・比較実験の表示
  course.css                速習コースの表示
  inquiry.css               探究コースの表示
  network-lab.css           Part 1のネットワーク操作と描画
  quest.css                 探求ラボの表示
js/
  main.js                   各モードの起動、画面切替、引き継ぎの確認
  core/                     データ、計算、状態と保存形式
  ui/                       単独・比較実験と学習実行の制御
  visualization/            CanvasとSVGの共通描画
  course/                   教材設定、テーマ別の操作と描画
  inquiry/                  探究コースの課題、実験モデル、操作と描画
    part-two/               Part 2の教材、比較制御、順伝播・集計の活動
    part-three/             Part 3の教材、一次元の更新、学習観察と比較条件
    part-four/              Part 4の教材、独立評価、データ条件と保存時点
  quest/                    探求ラボの操作とプリセット
tests/                      Node.jsで実行する検証
docs/                       教材開発記録とこのガイド
```

## モジュールの関係

| 領域 | ファイルと役割 |
|---|---|
| 起動と状態保持 | `index.html` が `js/main.js` を読み込み、`ExperimentController`、`ComparisonController`、`CourseController`、`InquiryController` を生成します。画面切替は各コントローラーを保持したまま、移動元の学習を停止します。 |
| データ | `core/dataset.js` の `generateDataset()` が `core/random.js` を使って二値分類の点を生成し、学習用・テスト用に分割します。 |
| 計算エンジン | `core/neural-network.js` の `NeuralNetwork` が `core/activations.js` を使って順伝播します。`core/trainer.js` の `batchGradients()` と `Trainer` が学習データから重みとバイアスを更新し、`core/metrics.js` の `evaluateModel()` が各集合の損失と正解率を計算します。 |
| 単独実験 | `ui/experiment-controller.js` が入力、パラメータ、描画を制御します。`ui/training-panel.js` が `ui/training-runner.js` と学習ボタン、評価の表示をつなぎます。`core/experiment-state.js` が生成条件、モデル、学習途中の状態の保存と復元を扱います。 |
| 比較実験 | `ui/comparison-controller.js` が `ui/comparison-view.js` の画面と `ui/comparison-results.js` の評価表示を制御します。`core/comparison.js` は共通データと各モデルの独立した `Trainer` を管理します。`core/repeated-experiment.js` が試行と集計、`core/comparison-files.js` がスナップショット、シナリオ、CSVを扱います。 |
| 実行の時間分割 | 単独は `TrainingRunner`、比較と速習コースは `ui/sliced-runner.js` の `SlicedRunner` を使います。計算を分割してイベントループへ処理を返し、画面側で描画をまとめます。 |
| 共通可視化 | `visualization/fields.js` の `sampleFields()` が実モデルを格子上で評価し、`paintField()` がヒートマップを描きます。`DecisionMap` は分類領域・境界・点を重ねます。`NetworkView` と `CompactNetworkView` がSVGの構造図を描き、`drawLearningCurve()` と `drawTrialPlot()` が学習過程と反復結果を描きます。 |

可視化とUIは計算エンジンの出力を使用します。計算エンジンはDOMや教材に依存しません。比較実験の2モデルはデータを共有し、パラメータと更新履歴は個別に保持します。

## 速習コースの構成

| ファイル（`js/course/`） | 役割 |
|---|---|
| `themes.js` | `THEMES` にタイトル、時間、目標、問い、観察、振り返りを定義し、`TAKEAWAYS` にコース末尾のまとめを置きます。 |
| `course-controller.js` | `ACTIVITIES` でテーマIDと実験を対応づけ、テーマ移動、再初期化、停止、描画、引き継ぎ操作を管理します。 |
| `course-view.js` | テーマ一覧、学習画面、まとめを組み立てます。`CoursePlot` が `DecisionMap` を教材用に使います。 |
| `scenarios.js` | 直線・ニューロンの設定済みモデル、Theme 04の学習条件、Theme 05・06の比較シナリオを用意します。 |
| `manual-activities.js` | Theme 01・02の直線操作、Theme 03内のステージ移動、03-eの2モデル比較を実装します。 |
| `neuron-stages.js`、`neuron-visuals.js` | Theme 03の03-a〜03-dの操作と、活性化のグラフ、合成ヒートマップの色範囲や操作部品を実装します。 |
| `training-activities.js` | Theme 04の学習、Theme 05の同期学習、Theme 06の評価を実装します。 |
| `course-transfer.js` | 教材が持つ状態を既存の単独実験ドキュメント、比較スナップショットへ複製します。比較用のコース内操作制限はコピー先に持ち込みません。 |

## 教材修正用の対応表

| 修正したい内容 | 主な修正対象 | 関連する関数・設定 |
|---|---|---|
| テーマの説明文・目安時間 | `js/course/themes.js` | `THEMES`、`TAKEAWAYS` |
| Theme 01の実験 | `themes.js`、`manual-activities.js`、`scenarios.js` | `pattern`、`lineActivity()`、`lineModel()`、`setLine()` |
| Theme 02の実験 | 同上 | 同心円の `pattern` と共通の直線操作 |
| Theme 03の順序と03-e | `js/course/manual-activities.js` | `STEPS`、`neuronActivity()`、`combinationActivity()` |
| 03-a 重みによる境界 | `js/course/neuron-stages.js`、`scenarios.js` | `weightedLineActivity()`、`weightedLineModel()` |
| 03-b ニューロン数 | 同上 | `linearWidthActivity()`、`linearWidthModel()`、`LINEAR_PROFILES` |
| 03-c 活性化 | 同上 | `activationActivity()`、`directionalModel()`、`DIRECTIONS` |
| 03-d 出力の合成と03-eへの接続 | `js/course/neuron-stages.js`、`manual-activities.js`、`scenarios.js` | `sumActivity()`、`sumModel()`、`setSumSelection()`、`SUM_START`。共通の選択状態を介して03-eへ渡します。 |
| Theme 04の学習 | `js/course/training-activities.js`、`scenarios.js` | `trainingActivity()`、`LEARNING_DEMO` |
| Theme 05の比較 | 同上、`js/core/comparison-presets.js` | `depthActivity()`、`courseComparison()` とプリセットD |
| Theme 06の評価 | 同上 | `evaluationActivity()`、`courseComparison()` とプリセットG |
| 実験プリセットとヒント | `js/core/presets.js`、`comparison-presets.js`、`js/ui/experiment-guides.js` | `PRESETS`、`COMPARISON_PRESETS`、`SINGLE_GUIDES`、`COMPARISON_GUIDES` |
| ネットワーク構造図 | `js/visualization/network-view.js`、`compact-network-view.js` | `NetworkView`、`CompactNetworkView` |
| 色や表示スタイル | `css/style.css`、`css/course.css`、`js/visualization/fields.js`、`decision-map.js` | `--class-zero`、`--class-one`、`PROBABILITY_COLORS`、`POINT_COLORS` |
| トップページ | `index.html`、`js/main.js` | `#lab-home`、`switchMode()`、`THEMES` に基づく時間表示 |

### 探究コース Part 1

| 修正したい内容 | 主な修正対象（`js/inquiry/`） | 関連する関数・設定 |
|---|---|---|
| テーマの導入、実験の解説・ヒント、Part 1のまとめ | `parts.js` | `PARTS`、`PART_ONE_SUMMARY` |
| テーマページ、実験へのページ内移動とメモ | `controller.js`、`view.js` | `inquiryRoute()`、`InquiryController`、`PAGES`、`inquiryTheme()` |
| Theme 01 の開始条件と入力点の計算 | `scenarios.js`、`network-model.js` | `DESIGN_START`、`networkLabStart()`、`traceInput()` |
| Theme 01 の課題切り替え、比較、目標図と一致度 | `network-lab.js`、`scenarios.js` | `mountNetworkLab()`、`FREE_DESIGNS`、`targetField()`、`gridAgreement()` |
| Theme 01 のネットワーク図、スライダー、出力マップ | `network-board.js`、`css/network-lab.css` | `mountNetworkBoard()`、`paintClassification()` |
| Theme 02 変換の形 | `activation-activity.js`、`scenarios.js` | `shapesActivity()`、`graphMarkup()`、`activationProbe()`、`ACTIVATION_RANGES` |
| Theme 02 同じ重みで比較 | 同上 | `pairActivity()`、`activationPair()` |
| Theme 02 活性化に合わせて調整 | 同上 | `pairActivity()`、`SIGMOID_CONTROLS`、`SIGMOID_EXAMPLE` |
| Theme 02 の分類図、構造図、ヒートマップ、一致度 | `plots.js`、`scenarios.js`、`css/inquiry.css` | `mountPlots()`、`gridAgreement()` |

探究コースは `PARTS` の階層からルートを作ります。Part 1は導入文 `pageIntro` を持つテーマを1ページにまとめ、従来のStageルートをページ内の実験に対応させます。`kind` は `controller.js` の `MOUNTS` で実験に対応します。各活動は描画とリセットの処理を返し、`createExperiment()` や `ComparisonExperiment` を利用します。実験例を差し替えるときは、目標を定義した式と順伝播による分類を `tests/phase05a.test.mjs` のように照合します。

`mountPlots()` は分類に `DecisionMap`、構造に `CompactNetworkView`、出力に `sampleFields()` と速習コースの `paintValues()` を使用します。モデルを比較するときは `ComparisonExperiment` の共通データを使います。目標を式で定義する課題では、モデルの出力と独立に `targetField()` で判定を用意します。自由設計の引き継ぎは既存の `singleCourseTransfer()` を使い、`js/main.js` の共通確認ダイアログで保存・置換を扱います。

### 探究コース Part 2

| 修正したい内容 | 主な修正対象（`js/inquiry/part-two/`） | 関連する関数・設定 |
|---|---|---|
| 問い、観察、ヒントとまとめ | `part.js` | `PART_TWO`、`width`、`depth`、`complexity` |
| Theme 01・Stage 01 単純なデータ | `scenarios.js` | `STRUCTURE_EXPERIMENTS.simple` |
| Theme 01・Stage 02 複雑なデータ | 同上 | `STRUCTURE_EXPERIMENTS.rings` |
| Theme 01・Stage 03 必要なニューロン数 | 同上 | `STRUCTURE_EXPERIMENTS['choose-width']` |
| Theme 02・Stage 01 変換を重ねる | `layer-activity.js`、`scenarios.js` | `layerActivity()`、`LAYER_START`、`layeredNetwork()`、`setLayeredParameters()` |
| Theme 02・Stage 02 隠れ層数比較 | `scenarios.js` | `STRUCTURE_EXPERIMENTS.depth` |
| Theme 02・Stage 03 深いモデルの再実験 | 同上 | `STRUCTURE_EXPERIMENTS['depth-limit']`、`SEEDS` |
| Theme 03・Stage 01 パラメータ数 | `parameter-activity.js` | `parameterActivity()`、共通の `modelSummary()` と `CompactNetworkView.highlightLayer()` |
| Theme 03・Stage 02 同じニューロン数 | `scenarios.js` | `STRUCTURE_EXPERIMENTS['equal-neurons']` |
| Theme 03・Stage 03 同じパラメータ数 | `scenarios.js`、`comparison-activity.js` | `STRUCTURE_EXPERIMENTS['equal-parameters']`、`comparisonActivity()` 内のB − A表示 |
| 共通の学習条件、停止条件、記録 | `scenarios.js`、`comparison-activity.js` | `STRUCTURE_TRAINING`、`STRUCTURE_DATA`、`EPOCH_TARGET`、`structureComparison()` |

Part 2の幅・深さの比較は `comparisonActivity()` に集約しています。`ComparisonExperiment` と `ComparisonPlan` が共通条件と同期学習を扱い、`SlicedRunner` が処理を分割します。描画は `CoursePlot`、`CompactNetworkView`、`drawLearningCurve()` を再利用します。モード・Stageの移動時は `InquiryController` が活動の `pause()` を呼びます。任意の記録はStage単位でタブに保持します。`comparisonCourseTransfer()` はJSON保存と自由比較へのコピーの両方で既存の比較スナップショットを作ります。

学習課題の条件を変更した場合は、`tests/phase05b.test.mjs` を参考に、指定エポック数と複数のシードで共通データ、提示順、実測値を確認します。手動変換の変更では、比較用のヒートマップの尺度とSigmoid出力に使うしきい値を確認します。Partごとのまとめは `PARTS` と `view.js` の `SUMMARY_PARTS` に対応し、Part 1の既存URLを維持しています。

### 探究コース Part 3

| 修正したい内容 | 主な修正対象（`js/inquiry/part-three/`） | 関連する関数・設定 |
|---|---|---|
| 問い、観察、ヒント、まとめ | `part.js` | `PART_THREE` |
| Theme 01・Stage 01 学習する前から分類できるモデル | `network-activities.js`、`scenarios.js` | `manualReferenceActivity()`、`representationComparison()`、Part 1の `RELU_DIAMOND_REFERENCE` |
| Theme 01・Stage 02 同じ構造を自動学習 | `scenarios.js` | `LEARNING_EXPERIMENTS['learn-same']`、`fixedReference` |
| Theme 02・Stage 01 損失を小さくする重み | `descent-model.js`、`descent-activity.js` | `QUADRATIC`、`predictionRows()`、`DESCENT_STAGES['loss-weight']` |
| Theme 02・Stage 02 勾配で更新 | 同上 | `descentStep()`、`DESCENT_STAGES['gradient-step']` |
| Theme 02・Stage 03 ネットワークの学習を観察 | `network-activities.js`、`scenarios.js` | `observeNetworkActivity()`、`trackedPlan()`、`observationState()` |
| Theme 03・Stage 01 一歩の大きさ | `descent-model.js`、`descent-activity.js` | `DESCENT_STAGES['step-size']`、学習率の選択肢 |
| Theme 03・Stage 02 ネットワークで学習率を比較 | `scenarios.js` | `LEARNING_EXPERIMENTS['network-rates']`、`rateComparison()` |
| Theme 03・Stage 03 適切な学習率 | 同上 | `LEARNING_EXPERIMENTS['choose-rate']`、`rateInputs`、`recordObservation` |
| Theme 04・Stage 01 初期値だけを比較 | 同上 | `LEARNING_EXPERIMENTS['different-seeds']`、`seedComparison()`、`alignSeeds` |
| Theme 04・Stage 02 二つの谷 | `descent-model.js`、`descent-activity.js` | `TWO_VALLEYS`、`DESCENT_STAGES['two-valleys']` |
| Theme 04・Stage 03 構造の違いを再比較 | `scenarios.js` | `LEARNING_EXPERIMENTS['revisit-structure']`、`revisitComparison()`、Part 2の `STRUCTURE_EXPERIMENTS` |
| 一次元の曲線、接線、履歴の点 | `descent-plot.js` | `drawDescent()` |

一次元の活動4つは `descentActivity()` で共通化しています。描画と更新は `descent-model.js` の損失・勾配を使い、分類用エンジンから独立しています。分類の学習は既存の `ComparisonPlan` と `SlicedRunner` を使います。観察用の `trackedPlan()` は更新前後の実パラメータを記録します。比較・記録・引き継ぎは `js/inquiry/part-two/comparison-activity.js` の `comparisonLab()` をPart 2と共用します。固定参照の課題ではAを学習計画や学習曲線の系列から外します。検証条件は `tests/phase05c.test.mjs` にまとめています。

### 探究コース Part 4

章立て、問い、観察、折りたたみ解説、まとめは `part-four/part.js` で編集します。共通のルート `#inquiry/prediction/<theme>/<stage>` は `parts.js`、`view.js`、`controller.js` が管理し、探究コースの課題一覧からすべてのStageを開けます。

| 修正したい内容 | 主な修正対象（`js/inquiry/part-four/`） | 関連する関数・設定 |
|---|---|---|
| 問い、ヒント、まとめ | `part.js` | `PART_FOUR` |
| Theme 01・Stage 01 学習データで評価 | `scenarios.js`、`prediction-view.js` | `PREDICTION_EXPERIMENTS.fit`、`fitOnly` |
| Theme 01・Stage 02 未知のデータ | `prediction-activity.js`、`checkpoints.js` | `UNKNOWN_ROUTE`、`carryTraining()`、`restoreTraining()` |
| Theme 02・Stage 01 少ないデータ | `scenarios.js` | `PREDICTION_EXPERIMENTS.few`、`trainingSample()` |
| Theme 02・Stage 02 学習データを増やす | `scenarios.js`、`checkpoints.js` | `PREDICTION_EXPERIMENTS.more`、`evaluationPlan()`、`processedCount()` |
| Theme 02・Stage 03 データ量と複雑さ | `scenarios.js`、`prediction-activity.js` | `PREDICTION_EXPERIMENTS.complexity`、`matrix` |
| Theme 03・Stage 01 測定値のばらつき | `scenarios.js` | `PREDICTION_EXPERIMENTS.measurement`、`predictionData()`、`trainingSample()` |
| Theme 03・Stage 02 正解ラベルの誤り | `scenarios.js`、`prediction-view.js` | `PREDICTION_EXPERIMENTS.labels`、`labelFlipped`、`predictionCard()` |
| Theme 03・Stage 03 量と質 | `scenarios.js` | `PREDICTION_EXPERIMENTS['quantity-quality']`、`quality` |
| Theme 04・Stage 01 学習を続ける | 同上 | `PREDICTION_EXPERIMENTS.continue`、`OVERFIT`、`TIMELINE` |
| Theme 04・Stage 02 過学習の条件を探す | `scenarios.js`、`prediction-activity.js` | `PREDICTION_EXPERIMENTS.search`、`PRESET_VALUES` |
| Theme 04・Stage 03 終了時点を選ぶ | `checkpoints.js`、`prediction-activity.js` | `saveCheckpoint()`、`restoreCheckpoint()`、`evaluateFinal()` |

`predictionRun()` は `createExperiment()` のデータ注入口と既存の `Trainer` を使います。学習集合はモデルごとに作り、独立した評価集合の配列を共有します。`evaluationPlan()` はエポック揃えでは `ComparisonPlan` を呼び、更新回数揃えでは上限まで同じ `Trainer.step()` を呼びます。いずれも `SlicedRunner` が時間分割します。表示は `CoursePlot`、`CompactNetworkView`、`drawLearningCurve()` を再利用します。

Stageごとのタブ内状態に、学習器、表示設定、保存時点、最終評価の確定結果を保持します。Stage・モード移動で計算を止め、再訪時は停止した状態で表示します。Stage 01から02へ移るときは現在と初期のパラメータ、エポック、更新回数、評価履歴を複製します。学習の続きに必要なミニバッチ位置は既存の `Trainer` が履歴と更新位置から再現します。

終了時点を選ぶStageでは、検証500件を既存の `data.test` に入れます。0エポックと10エポックごとに最大41時点を保存します。選択時点を参照用の別モデルに復元し、時点を確定してから初めてテスト500件を生成して `evaluateFinal()` に渡します。次のテスト用シードはStage内の状態に保持します。Part 4の比較記録は `prediction-lesson-results` 形式です。自由実験の保存形式は既存の形式を使います。データとスナップショットの検証は `tests/phase05d.test.mjs` にあります。

### 旧版資料　探究コース Part 5

以下は旧版ソースの対応表です。この作業フォルダーの教材はPart 4までです。

共通の教材名・問い・観察項目・振り返りは `js/inquiry/part-five/part.js` の `PART_FIVE` にあります。画面の入口を `inquiry/parts.js` に登録し、`InquiryController` がStage個別の状態とPartで共有するタブ内状態を渡します。

| 修正したい内容 | 主な修正対象（`js/inquiry/part-five/`） | 関連する関数・設定 |
|---|---|---|
| Theme 01・Stage 01 二つのモデルを比較する | `scenarios.js`、`once-activity.js`、`pair-view.js` | `baselineComparison()`、`onceActivity()`、`verifyPair()` |
| Theme 01・Stage 02 別の初期値で再実験する | `scenarios.js`、`once-activity.js` | `baselineComparison(seed)`、`onceActivity()` |
| Theme 01・Stage 03 何によって結果が変わるのか | `scenarios.js`、`once-activity.js` | `factorComparison()` |
| Theme 02・Stage 01 反復実験を行う | `scenarios.js`、`trial-activity.js` | `TRIAL_SEEDS`、`trialActivity()` |
| Theme 02・Stage 02 平均値とばらつきを比較する | `statistics.js`、`trial-view.js` | `describe()`、`trialProgress()`、`pairedDifferences()`、`trialView()` |
| Theme 02・Stage 03 実験回数を増やす | `trial-activity.js`、`statistics.js` | `trialActivity()`、`mergeTrials()`、`cumulativeMeans()` |
| Theme 03・Stage 01 何を固定し、何を変更するのか | `scenarios.js`、`once-activity.js` | `confoundedComparison()`、`CONFOUND_FIELDS` |
| Theme 03・Stage 02 同じ条件で比較するということ | `scenarios.js`、`tuning-activity.js` | `RATE_CANDIDATES`、`PILOT_SEEDS`、`tuningComparison()`、`tuningActivity()` |
| Theme 03・Stage 03 評価指標によって結論は変わるのか | `trial-activity.js`、`trial-view.js` | `trialActivity()`、`trialMarkup()` |
| Theme 04・Stage 01 研究課題を設定する | `scenarios.js`、`research.js` | `RESEARCH_TOPICS`、`researchActivity()` |
| Theme 04・Stage 02 比較実験を計画・実行する | `research.js`、`scenarios.js` | `researchPreset()`、`captureResearch()`、`conditionRows()` |
| Theme 04・Stage 03 実験結果を分析し、考察する | `research.js`、`statistics.js` | `researchMarkdown()`、`verificationCsv()` |

**実行とシード。** 単回比較は既存の `ComparisonPlan`、`Trainer`、`SlicedRunner` で実行します。Phase 03の `RepeatedExperiment` は各試行で新しいモデルを初期化し、既存の試行数指定に加え、教材から最大20個の重複しないシードを受け取れます。初期化を変える実験では分割やシャッフルを固定します。要因の比較にはPart 4の抽出器と独立評価を使い、学習点やシャッフルだけを変える比較もできます。学習率選択ではPart 4の独立評価データ生成を使い、候補の実行時は検証点のみを評価用として渡します。確定後に独立したテスト点を生成し、共通と個別の学習率を同じテスト点で評価します。

**保存と集計。** 反復レポートは `conditions` に共通設定、モデル設定、試行シードと目標エポックを、`rows` にモデル、シード、エポック、更新回数、学習・評価指標、エラーの有無を保持します。同一レポート内の対応はシードとモデル識別子で管理します。中止後は記録済みの結果を保持し、追加実行では足りない組み合わせを実行します。有限な低スコアを含めて有効試行を集計し、技術的失敗は理由を記録して集計対象から除きます。指標が取れない失敗行では値を `null` で保存できます。既存の通常行や過去の比較JSONも読み込めます。対応差は有効なA・Bが揃ったシードのA−Bです。

`describe()` は既存の `summarize()` に中央値を組み合わせます。標準偏差は有効な値の偏差平方和を有効件数で割った値の平方根です。有効値が1件なら0、0件なら欠測です。`cumulativeMeans()` は実行順の各時点までの有効値を集計します。 `visualization/trial-plot.js` が共通軸に点を積み上げ、平均線を描画します。累積平均は `visualization/learning-curve.js` を、試行の再現や研究記録の可視化は `CompactNetworkView` と `CoursePlot` を使用します。

**出力。** 反復CSVはUTF-8 BOM付きで、1行が1試行の1モデルです。実験IDと試行番号で対応づけ、モデルとシード、結果・更新回数・状態、再現に使う条件を付けます。集計値は画面とMarkdownで参照できます。研究では比較画面の保存スナップショットを取り込み、既存形式の比較JSONを出力します。単回比較のCSVは既存機能を使います。Markdownは入力された問いや考察、保存した実測値と条件から生成します。研究の入力欄と、取り込んだ比較の記録はタブ内に保持します。検証コードは `tests/phase05e.test.mjs` にあります。

## テーマ・プリセットの追加と検証

1. **テーマを追加する**。 `THEMES` に固有のID、タイトル、時間、導入、目標、観察項目を追加します。実験を指定する `ACTIVITIES` に同じIDを登録し、既存活動の引数と返り値を参考にします。自動学習を使う活動は、モード移動時に呼ばれる停止処理を返します。テーマの追加に合わせて一覧、直接移動、振り返りを確認します。
2. **設定を変更する**。 `scenarios.js` の該当モデルや、再利用元の `COMPARISON_PRESETS` を編集します。共用プリセットを変える場合は比較実験への影響も確認します。シード、エポック、分類や損失の実測値を固定条件で再検証します。
3. **比較プリセットを追加する**。 `COMPARISON_PRESETS` に共通条件、モデルA・B、累積エポック目標を追加し、同じ順序で `COMPARISON_GUIDES` に最初の操作と観察点を記載します。双方が同じ分割を使うことと、観察した結果をテストで確認します。
4. **学習シナリオを再利用する**。 比較実験の「保存・復元」からシナリオJSONを取得します。`makeScenario()` は開始時のモデル、表示設定、操作制限、停止条件を記録し、`readComparisonFile()` が読み込みます。実験途中の学習履歴を再現する場合は比較スナップショットを保存します。
5. **共通描画を利用する**。 分類結果は `DecisionMap` と `sampleFields()`、隠れニューロンは `paintField()`、構造は既存SVGコンポーネントを利用します。モデル間や切替前後では座標範囲と比較対象の色スケールを揃えます。教材の実験条件と観察結果は [Phase 04 開発記録](phase04-development.md) に記録します。
