"""Ordered group trends and repeated measurements."""
from itertools import combinations

import numpy as np
import pandas as pd
from scipy import stats
from statsmodels.stats.multitest import multipletests

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class OrderedTrendAnalyzer(BaseAnalyzer):
    def analyze(self, alternative='two-sided'):
        groups = [(key, group.to_numpy()) for key, group in self.y.groupby(self.X.iloc[:, 0], sort=True)]
        if len(groups) < 3 or self.y.nunique() < 2:
            raise ValueError('傾向検定には3群以上と、異なる値が2種類以上の回答が必要です。')
        if alternative not in ('greater', 'less', 'two-sided'):
            raise ValueError('傾向の方向が不正です。')
        # Each later observation contributes 1 for a win and 1/2 for a tie.
        j = 0.
        for i, (_, later) in enumerate(groups[1:], 1):
            earlier = np.concatenate([x for _, x in groups[:i]])
            ranks = stats.rankdata(np.concatenate([earlier, later]))
            j += ranks[-len(later):].sum() - len(later)*(len(later)+1)/2
        # Kendall S = 2J - number of between-group pairs. Same tie-corrected null test.
        test = stats.kendalltau(self.X.iloc[:, 0], self.y, method='asymptotic', alternative=alternative)
        self.add_result('groups', groups)
        self.add_result('群別の要約', pd.DataFrame([
            (g, len(x), np.quantile(x, .5, method='inverted_cdf')) for g, x in groups
        ], columns=['群', '有効数', '中央値']))
        self.add_result('Jonckheere–Terpstra検定', {'J': j, 'Kendall τ-b': test.statistic, 'p値（正規近似）': test.pvalue})
        return AnalysisOutput(self.results)


class PairedRankAnalyzer(BaseAnalyzer):
    @staticmethod
    def sign(a, b):
        up, down = int((b > a).sum()), int((b < a).sum())
        p = stats.binomtest(up, up + down).pvalue if up + down else None
        return up, down, len(a)-up-down, p

    def analyze(self, method='sign', posthoc=True):
        frame = pd.concat([self.y, self.X], axis=1)
        n, k = frame.shape
        if method == 'sign' and k == 2:
            a, b = self.y, self.X.iloc[:, 0]
            up, down, same, p = self.sign(a, b)
            self.add_result('変化の方向', pd.DataFrame([
                (key, v, v*100/n) for key, v in [('上昇', up), ('変化なし', same), ('下降', down)]
            ], columns=['方向', '件数', '割合（%）']))
            self.add_result('符号検定（両側）', {'差があるペア数': up+down, '正確p値': p})
            if max(a.nunique(), b.nunique()) <= 50:
                self.add_result('推移表（行＝第1変数、列＝第2変数）', pd.crosstab(a, b))
        elif method == 'friedman' and 3 <= k <= 20:
            if n < 2 or (frame.nunique(axis=1) == 1).all():
                raise ValueError('Friedman検定には完全な2行以上と、項目間に差がある行が必要です。')
            test = stats.friedmanchisquare(*frame.to_numpy().T)
            self.add_result('Friedman検定', {'有効数': n, 'χ²': test.statistic, '自由度': k-1,
                'p値（近似）': test.pvalue, 'Kendallの一致係数W': test.statistic/(n*(k-1))})
            self.add_result('平均順位', frame.rank(axis=1).mean())
            if posthoc:
                rows = [(a, b, *self.sign(frame[a], frame[b])) for a, b in combinations(frame, 2)]
                table = pd.DataFrame(rows, columns=['第1変数', '第2変数', '上昇', '下降', '同値', 'p値'])
                table['Holm補正p値'] = multipletests(table['p値'].fillna(1), method='holm')[1]
                table.loc[table['p値'].isna(), 'Holm補正p値'] = np.nan
                self.add_result('ペア別の符号検定（両側・Holm補正）', table)
        else:
            raise ValueError('符号検定は2変数、Friedman検定は3〜20変数を選択してください。')
        return AnalysisOutput(self.results)
