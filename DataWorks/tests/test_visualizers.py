"""Use the visualizers through the Python API without the Web adapter."""
from io import BytesIO
import unittest

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from stats_program.correlation_analyzer import CorrelationAnalyzer
from stats_program.correlation_visualizer import CorrelationVisualizer, PartialCorrelationVisualizer
from stats_program.crosstab_analyzer import CrosstabAnalyzer
from stats_program.crosstab_visualizer import CrosstabVisualizer
from stats_program.descriptive_analyzer import DescriptiveAnalyzer
from stats_program.descriptive_visualizer import DescriptiveVisualizer
from stats_program.factor_analyzer import FactorAnalyzer
from stats_program.factor_visualizer import FactorVisualizer
from stats_program.group_descriptive_analyzer import GroupDescriptiveAnalyzer
from stats_program.group_descriptive_visualizer import GroupDescriptiveVisualizer
from stats_program.mann_whitney_analyzer import MannWhitneyAnalyzer
from stats_program.nonparametric_visualizer import NonparametricGroupVisualizer, WilcoxonSignedRankVisualizer
from stats_program.partial_correlation_analyzer import PartialCorrelationAnalyzer
from stats_program.pca_analyzer import PCAAnalyzer
from stats_program.pca_visualizer import PCAVisualizer
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.wilcoxon_signed_rank_analyzer import WilcoxonSignedRankAnalyzer


class VisualizerTests(unittest.TestCase):
    def test_residual_colors(self):
        for values, limit in [([-5.94, 5.94], 5.94), ([-2, 5], 5), ([0, 0], 1)]:
            fig, ax = plt.subplots()
            try:
                CrosstabVisualizer._plot_matrix(ax, pd.DataFrame([values]), diverging=True)
                image = ax.images[0]
                self.assertEqual(image.cmap.name, 'RdBu_r')
                self.assertEqual(image.get_clim(), (-limit, limit))
                self.assertEqual(image.norm(0), 0.5)
                self.assertEqual([t.get_text() for t in ax.texts], [f'{v:.3g}' for v in values])
            finally:
                plt.close(fig)

    def setUp(self):
        rng = np.random.default_rng(42)
        x = rng.normal(size=240)
        self.frame = pd.DataFrame({
            'x': x, 'y': x + rng.normal(size=240), 'z': rng.normal(size=240),
            'w': rng.normal(size=240),
            'group': np.tile(['A', 'B'], 120),
            'category': np.tile(['C', 'C', 'D', 'D'], 60),
        })

    def test_statistical_visualizers_return_individual_figures(self):
        numeric = StatisticalDataset(self.frame, x=['x', 'y', 'z', 'w'])
        grouped = StatisticalDataset(self.frame, y='x', x='group')
        cross = StatisticalDataset(self.frame, y='category', x='group')
        cases = [
            (DescriptiveAnalyzer(grouped), DescriptiveVisualizer, {'report_style': True}, {}, 1),
            (GroupDescriptiveAnalyzer(grouped), GroupDescriptiveVisualizer, {'report_style': True}, {}, 3),
            (CrosstabAnalyzer(cross), CrosstabVisualizer, {'report_style': True}, {}, 3),
            (CorrelationAnalyzer(numeric), CorrelationVisualizer, {}, {}, 1),
            (PartialCorrelationAnalyzer(numeric), PartialCorrelationVisualizer, {}, {'controls': ['w']}, 1),
            (MannWhitneyAnalyzer(grouped), NonparametricGroupVisualizer, {}, {}, 1),
            (PCAAnalyzer(numeric), PCAVisualizer, {}, {}, 2),
            (FactorAnalyzer(numeric), FactorVisualizer, {}, {}, 1),
        ]
        for analyzer, visualizer_type, options, analysis_options, count in cases:
            with self.subTest(visualizer=visualizer_type.__name__):
                analyzer.analyze(**analysis_options)
                output = visualizer_type(analyzer, **options).visualize(single_figure=False)
                try:
                    self.assertEqual(len(output.graph_dict), count)
                    for title, figure in output.graph_dict.items():
                        self.assertEqual(figure.axes[0].get_title(), title)
                finally:
                    output.close()
        self.assertFalse(plt.get_fignums())

    def test_paired_plots_sample_only_lines(self):
        analyzer = WilcoxonSignedRankAnalyzer(StatisticalDataset(self.frame, y='x', x='y'))
        analyzer.analyze()
        output = WilcoxonSignedRankVisualizer(analyzer).visualize()
        try:
            figure, = output.graph_dict.values()
            self.assertEqual(len(figure.axes[0].lines), 200)
            means = [line.get_ydata()[0] for line in figure.axes[1].lines if line.get_marker() == '^']
            np.testing.assert_allclose(means, self.frame[['x', 'y']].mean())
            with BytesIO() as png:
                figure.savefig(png, format='png')
                self.assertTrue(png.getvalue().startswith(b'\x89PNG'))
        finally:
            output.close()


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(VisualizerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
