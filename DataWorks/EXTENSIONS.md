# 相関・ノンパラメトリック検定の拡張

## 既存コード調査と変更範囲

- `python/web_core.py`：既存の`ANALYZERS`ディスパッチと表・画像・CSVの出力方式を維持。`_frame`に相関のペアワイズ処理と対応ペアの型検証を追加。`_analyze_correlation`、`_analyze_nonparametric_group`、`_analyze_paired`を独立した関数として追加。既存`_analyze_group`は検定方法未指定なら従来のWelch・Games–Howellを実行する。
- `python/statistical_extensions.py`：追加の数値計算を分離。`correlation_matrices`、`partial_matrices`、`two_sample_test`、`kruskal_test`、`dunn_holm`、`paired_test`。NumPy・pandas・SciPyのみを使用する。
- `python/stats_program/statistics/group_descriptive_analyzer.py`：通常のη²を平方和から直接計算。従来の通常ANOVAのFによる式と数値が一致することを回帰テストで確認。
- `python/stats_program/statistics/crosstab_analyzer.py`：既に`correction=False`。CramérのVと検定がYates補正なしであることを追加テストし、古いREADMEの説明を修正。
- `app.js`：統計の青テーマ・左右2ペインを維持し、相関・対応2群をメニューに追加。群別分析に検定方法の選択を追加。型・重複・群数による実行可否と履歴の条件表示を追加。相関の使用件数は一律の除外件数として表示せず、ペア別行列へ案内する。
- `worker.js`：新しいPythonモジュールを同じサーバーから取得。既存の固定バージョンと遅延パッケージ読込を維持。新しいパッケージは追加しない。
- `tests/test_extensions.py`、`tests/test-extensions-ui.cjs`：独立した検証を追加。既存テストは維持。

## 数値処理の定義

偏相関の残差計算には切片を含む最小二乗法を使用し、尺度の差による数値的な影響を減らすため中心化・正規化する。統御変数の行列ランクを検査し、残差ノルムが正規化前の変動に対して1e−10以下の対象は残差分散0と扱う。p値は指定の自由度n−k−2の両側t検定。順位変換は共通の完全ケース内で行う。

2群の相対効果は全ペア配列を作らず、プールした平均順位から計算する。Dunnはプール順位の分散N(N+1)/12−Σ(t³−t)/[12(N−1)]を使う。z=(平均順位A−平均順位B)/√{分散×(1/nA+1/nB)}、p=2Φ(−|z|)。Holm補正は全群の組み合わせを一つのファミリーとする。完全同順位は分散0のため算出不可。

WilcoxonはSciPy 1.14.1で同順位を含む`method=exact`が厳密なp値にならない点を考慮し、絶対差の同順位がある場合も明示的に`approx`を選択する。差の丸めはユーザー指定時のみ適用する。

リソース制限は既存のものを継続。追加分析の対象変数は相関20個・統御10個まで、群別は20群まで、変化線は200ペアまで。通常相関の係数は負値も比較できる共通−1〜1スケールで描画する。

## 参照と照合

- [SciPy 1.14.1 Brunner–Munzel](https://docs.scipy.org/doc/scipy-1.14.1/reference/generated/scipy.stats.brunnermunzel.html)：公表例のW=3.1374674823029505、p=0.0057862086661515377に照合。別実装の`statsmodels.stats.nonparametric.rank_compare_2indep(use_t=True)`とも統計量（符号の向きを調整）・p値・相対効果を照合。
- [SciPy 1.14.1 Mann–Whitney](https://docs.scipy.org/doc/scipy-1.14.1/reference/generated/scipy.stats.mannwhitneyu.html)：exact／同順位補正を伴う漸近法の選択を確認。
- [SciPy 1.14.1 Wilcoxon](https://docs.scipy.org/doc/scipy-1.14.1/reference/generated/scipy.stats.wilcoxon.html)：差0・同順位・計算方法の仕様を確認。小標本は全符号組み合わせの独立した列挙とも照合。
- [scikit-posthocs 0.11.4 Dunn参照実装](https://github.com/maximtrp/scikit-posthocs/blob/v0.11.4/scikit_posthocs/_posthocs.py)：同順位補正の定義を確認。テストでは別式であるプールした平均順位の不偏標本分散からzを求め、Holm補正はstatsmodelsの`multipletests(method='holm')`で独立に照合。scikit-posthocsはアプリに導入しない。
- 偏相関は残差法とは別の共分散行列の逆行列による係数、statsmodelsのOLSによる説明変数のt検定p値と照合。Pearsonと順位変換後のSpearmanの両方で、共通欠損除外・2つの統御変数を含むケースを検証。

検証用CSVは`tests/extension_sample.csv`。ブラウザで手動選択して各分析に使用できる。

## サーバー更新

`web`全体を更新する。特に`python/statistical_extensions.py`の追加、`python/web_core.py`、`python/stats_program/statistics/group_descriptive_analyzer.py`、`app.js`、`worker.js`を同時に反映する。日本語フォントを含む既存の`assets/fonts/`も保持する。ブラウザを完全に再読み込みし、CSVを読み直して実行する。
