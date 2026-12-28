"""Pairwise Pearson, Spearman and Kendall tau-b correlation."""
from statistical_extensions import correlation_statistics
from stats_program._test_data import quantitative
from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class CorrelationAnalyzer(BaseAnalyzer):
    def analyze(self, method='pearson') -> AnalysisOutput:
        """Use the columns selected with x=, dropping missing values per pair."""
        # BaseAnalyzer.X contains only complete rows. Pairwise analysis needs the original rows.
        data = quantitative(self.dataset.explanatory_variables)
        names = data.columns.tolist()
        if not 2 <= len(names) <= 20:
            raise ValueError('相関の分析対象は2〜20変数を選択してください。')
        coefficients, pvalues, sample_sizes, diagnostics = correlation_statistics(data, names, method)
        self.results = {'method': method, 'coefficients': coefficients, 'pvalues': pvalues,
                        'sample_sizes': sample_sizes, 'diagnostics': diagnostics}
        return AnalysisOutput(self.results)
