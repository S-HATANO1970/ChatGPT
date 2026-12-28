"""Kruskal–Wallis test with optional Dunn–Holm comparisons."""
import numpy as np

from statistical_extensions import dunn_statistics, kruskal_statistics
from stats_program._test_data import group_descriptive, group_samples
from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class KruskalWallisAnalyzer(BaseAnalyzer):
    def analyze(self, *, dunn=True) -> AnalysisOutput:
        """Compare at least three groups in dataset.x using measurements in dataset.y."""
        groups = group_samples(self)
        test, diagnostics = kruskal_statistics(groups)
        # The omnibus result does not determine whether the requested comparisons are run.
        comparisons = dunn_statistics(groups) if dunn else None
        self.results = {'method': 'kruskal', 'test': test, 'comparisons': comparisons,
                        'available': bool(np.isfinite(test['pvalue'])), 'diagnostics': diagnostics,
                        'descriptive': group_descriptive(groups, self.Xnames[0]), 'groups': groups}
        return AnalysisOutput(self.results)
