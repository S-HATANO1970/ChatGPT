"""Two-sided Brunner–Munzel test for two independent groups."""
import numpy as np

from statistical_extensions import two_sample_statistics
from stats_program._test_data import group_descriptive, group_samples
from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class BrunnerMunzelAnalyzer(BaseAnalyzer):
    def analyze(self) -> AnalysisOutput:
        """Use dataset.y as the measurement and dataset.x as the group column."""
        groups = group_samples(self)
        test, diagnostics = two_sample_statistics(groups, 'brunner_munzel')
        self.results = {'method': 'brunner_munzel', 'alternative': 'two-sided', 'test': test,
                        'available': bool(np.isfinite(test['pvalue'])), 'diagnostics': diagnostics,
                        'descriptive': group_descriptive(groups, self.Xnames[0]), 'groups': groups}
        return AnalysisOutput(self.results)
