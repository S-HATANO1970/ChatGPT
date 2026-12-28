"""Partial Pearson and rank-based partial Spearman correlation."""
from statistical_extensions import partial_statistics
from stats_program._test_data import quantitative
from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class PartialCorrelationAnalyzer(BaseAnalyzer):
    def analyze(self, method='pearson', *, controls=()) -> AnalysisOutput:
        """Use common complete rows. Select targets and controls together with x=."""
        data = quantitative(self.dataset.explanatory_variables)
        controls = list(controls)
        names = [name for name in data if name not in controls]
        if (not 1 <= len(controls) <= 10 or len(set(controls)) != len(controls)
                or any(name not in data for name in controls) or not 2 <= len(names) <= 20):
            raise ValueError('相関の分析対象は2〜20変数、統御変数は重複せず1〜10変数を選択してください。')
        # The kernel ranks values for Spearman, regresses targets on controls, then correlates the residuals.
        coefficients, pvalues, n, df, diagnostics = partial_statistics(data, names, controls, method)
        self.results = {'method': method, 'controls': controls, 'coefficients': coefficients,
                        'pvalues': pvalues, 'n': n, 'df': df, 'excluded': len(data) - n,
                        'diagnostics': diagnostics}
        return AnalysisOutput(self.results)
