# DataCraft 開発ガイド

## 起動と変更時の注意

- UTF-8 の静的アプリ。index.html を Chrome で直接開く。配布時は styles.css と js/ 以下も相対パスを保ってコピーする。ビルドは不要。
- index.html は画面の骨組み、ダイアログ、イベント属性、スクリプトの読み込み順を管理する。styles.css は画面全体のスタイルを定義する。動的な HTML、SVG、座標指定は各描画関数にもある。
- JS はすべて strict モードの通常スクリプト。グローバルスコープを共有する。HTML のイベント属性とテストが関数名を直接参照するため、改名時は呼び出し元も検索する。非同期読み込みは避け、初回描画は最後に行う。
- 例として state.js の replaceDesign は後続ファイルの状態も初期化する。後続ファイルの定義を参照する処理は、全ファイルの読み込み後に呼ぶ。

## js/ の責務（読み込み順）

| ファイル | 担当 |
| --- | --- |
| model.js | DOM 取得・エスケープ、変数型、設計の初期値と検証、基本サンプル |
| generation.js | シード付き乱数、分布別の生成、欠損の割当、基礎統計 |
| csv-export.js | 表示値、行・見出しの構築、CSV 出力、共通ダウンロード |
| csv-import.js | 文字コード、引用符解析、型推定、欠損指定、取込プレビューと確定 |
| columns.js | 原本・固定列の管理、分析用の型変換、生成方法・尺度の変更 |
| project.js | 設計・プロジェクト JSON の保存、検証、旧形式の読み込み |
| state.js | 設計と結果の状態、変更検知、設計の置換、生成実行、エラー表示 |
| canvas.js | Undo/Redo、表示切替、カード配置、ズーム、ドラッグ、選択 |
| variables.js | 変数の追加・順序変更、設定フォーム、一括変更、識別用列 |
| table.js | 状態表示、ページ送り、結果表の組み立て |
| transactions.js | 列変更の検証・確定、固定化、復元ポイント、編集履歴 |
| edit-grid.js | 行抽出、ソート、編集表、単一セルの変更 |
| edit-tools.js | 変更前後の比較、外れ値の検出、水準変更、一括置換 |
| results.js | 記述統計、グラフ、結果タブ、全体の再描画 |
| correlation.js | Pearson 相関、到達範囲、行の置換探索 |
| relationships.js | 関係の定義・検証、調整対象の判定、相関サンプル |
| network.js | 観測ペアの計算・一覧、詳細表示、設計済み関係の選択・削除 |
| link-editor.js | 接続先の選択、SVG の線、関係の作成・設定・状態表示 |
| pair-analysis.js | 散布図、個別調整のプレビュー・確定、相関分析 |
| joint-correlation.js | 複数相関の同時調整、探索と結果ダイアログ |
| groups.js | 群別統計、η²、Welch 検定、群別平均の設定と調整、混合例 |
| categories.js | クロス集計、Cramér の V、目標表の編集と探索 |
| whole-search.js | 全体調整の対象構築、整合性検査、損失評価、並べ替え探索 |
| whole-dialog.js | 全体調整の設定、目標編集、プレビュー、適用 |
| flex-options.js | 変更許可、分布の基準値、範囲の維持、探索前の検証 |
| flex-search.js | 分布の変化量、数値・群・カテゴリの候補生成と検証 |
| effect-targets.js | 効果量と有効件数の判定、全体探索の制御と報告 |
| samples.js | 最小例、4B の A～D、全体調整のサンプル |
| main.js | 全スクリプト読み込み後に render() を実行 |

## データ構造と更新規則

- design は編集中の設計。内部の version は 2。name、行数 size、乱数 seed、ID 列出力の includeId、表示順の variables を持つ。index は選択中の変数の添字で、未選択は -1。
- 各変数は id、name、type、origin、method、missing を持つ。missing は欠損件数。continuous と integer は分布と範囲、binary は probability、nominal と ordinal は生成用の levels（label と weight の配列）を使う。identifier が真の列は分析から除く。
- data は未生成なら null。生成後は design の複製と columns を持つ。data.columns[j][i] は data.design.variables[j] の行 i の値（ともに 0 始まり）。欠損は null。結果の解釈には生成時の data.design を使う。stale() が編集中の設計との差を判定する。
- original は CSV の原本で size、headers、columns、ids、types、missingRows を保持する。変数の sourceId で原本の ids を引く。fixed は変数 id から値配列への Map。method が fixed の列は再生成時にもこの配列を使う。
- 原本、現在列、固定列、履歴では値配列を共有する。直接書き換えると履歴や WeakMap の集計結果が壊れる。編集は applyColumns() で検証後に列を差し替える。edited は変更した変数 ID、adjustedLinks は調整した関係 ID の配列。表示のソートでは行番号だけを並べ替える。
- past と future は操作の取り消し・やり直し用。baseline は作成日時付きの復元用データ、editLog は編集記録。positions は変数 ID と座標を対応させる Map。viewport は x、y、zoom を持つ。

## 関係と永続化

- relationships は design と別に管理する配列。id は関係の ID、variableIds は変数 ID のペア、adjustVariableId は調整対象。pearson_correlation は目標相関、group_difference は η² または means、categorical_association は V または cells（行変数 × 列変数の度数表）を指定する。実測値は現在列から計算する。
- globalOptions は全体調整の方針、探索シード、関係別の重み、列別の変更許可などを保持する。whole は探索中の作業状態。nodes は列、edges は関係を表す。適用前は元の列を変更しない。
- save() の出力は version 4。openDocument() は 1～4 に対応する。format が design の場合は設計、関係、レイアウト、設定を保存する。固定列の値は含まれない。project はさらに original、current（data）、fixed（ID をキーにしたオブジェクト）、baseline、editLog、ui を保存する。Undo/Redo のスタックは復元しない。

## 確認方法と関連資料

- 3変数の関係設計.json と 3変数の関係設計.csv はサンプル。Phase4B.md は全体調整の資料。
- Chrome と playwright-core のある環境で、プロジェクト直下から node phase4b-check.cjs を実行する。末尾の PASS と終了コード 0 を確認する。phase4b-results.csv が上書きされるため、既存の計測結果を残す場合は index.html、styles.css、js/、phase4b-check.cjs を一時ディレクトリにコピーしてそこで実行する。
