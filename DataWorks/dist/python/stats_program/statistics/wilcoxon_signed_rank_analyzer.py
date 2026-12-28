"""Two-sided Wilcoxon signed-rank test on complete pairs."""
import numpy as np
import pandas as pd

from statistical_extensions import paired_statistics, summarize_values
from stats_program._test_data import quantitative, response_and_predictor
from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class WilcoxonSignedRankAnalyzer(BaseAnalyzer):
    def analyze(self, *, decimals=None) -> AnalysisOutput:
        """Use dataset.y as the first measure, dataset.x as the second, and test second minus first."""
        if decimals is not None and (isinstance(decimals, (bool, np.bool_))
                                     or not isinstance(decimals, (int, np.integer)) or not 0 <= decimals <= 12):
            raise ValueError('差の丸め桁数は0〜12の整数で指定してください。')
        pairs = quantitative(response_and_predictor(self)).dropna()
        if pairs.empty:
            raise ValueError('欠損行・無限値を除外すると有効なデータがありません。')
        first, second = pairs.to_numpy().T
        test, difference, diagnostics = paired_statistics(first, second, decimals)
        descriptive = pd.DataFrame([summarize_values(values) for values in (first, second, difference)],
                                   index=['first', 'second', 'difference'])
        self.results = {'method': 'wilcoxon', 'alternative': 'two-sided', 'test': test,
                        'available': bool(np.isfinite(test['pvalue'])), 'diagnostics': diagnostics,
                        'decimals': decimals, 'descriptive': descriptive, 'pairs': pairs,
                        'differences': pd.Series(difference, index=pairs.index, name='difference')}
        return AnalysisOutput(self.results)
