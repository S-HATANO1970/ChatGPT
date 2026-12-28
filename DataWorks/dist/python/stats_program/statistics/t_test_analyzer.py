"""Two-sided independent-samples t tests."""
import numpy as np
import pandas as pd
from scipy.stats import ttest_ind

from stats_program.analysis_output import AnalysisOutput
from stats_program.group_descriptive_analyzer import GroupDescriptiveAnalyzer


class TTestAnalyzer(GroupDescriptiveAnalyzer):
    def analyze(self) -> AnalysisOutput:
        summary, groups = self.describe_groups()
        if len(groups) != 2:
            raise ValueError('独立2群のt検定にはちょうど2群が必要です。')
        if (summary['count'] < 2).any():
            raise ValueError('t検定には各群2件以上の有効なデータが必要です。')
        a, b = (values for _, values in groups)
        pooled_var = ((len(a)-1)*a.var(ddof=1) + (len(b)-1)*b.var(ddof=1)) / (len(a)+len(b)-2)
        if pooled_var <= 0 or not np.isfinite(pooled_var):
            raise ValueError('群内の合併分散が0または計算範囲外のため、t検定を実行できません。')
        difference = a.mean() - b.mean()
        d = difference / np.sqrt(pooled_var)
        rows = []
        for label, equal in [('Student', True), ('Welch', False)]:
            test = ttest_ind(a, b, equal_var=equal, alternative='two-sided')
            t, df = test.statistic, test.df
            ci = test.confidence_interval()
            rows.append({'検定': label, '平均差': difference, 't': t, '自由度': df,
                         'p値（両側）': test.pvalue, '95%CI下限': ci.low, '95%CI上限': ci.high,
                         'Cohenのd': d, 'r': t / np.hypot(t, np.sqrt(df))})
        self.add_result('tests', pd.DataFrame(rows).set_index('検定'))
        return AnalysisOutput(self.results)
