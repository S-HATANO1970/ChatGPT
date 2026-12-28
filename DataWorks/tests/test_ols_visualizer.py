import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
import pandas as pd

from stats_program.base_visualizer import BaseVisualizer
from stats_program.ols_analyzer import OLSAnalyzer
from stats_program.ols_visualizer import OLSVisualizer
from stats_program.statistical_dataset import StatisticalDataset


class OLSVisualizerTests(unittest.TestCase):
    def setUp(self):
        import matplotlib.pyplot as plt

        self.plt = plt
        self.figures_before = set(plt.get_fignums())
        self.addCleanup(self.close_test_figures)
        x = np.array([3, 1, 5, 2, 4, 6], dtype=float)
        z = np.array([1, 3, 2, 1, 3, 2], dtype=float)
        self.data = pd.DataFrame({'x': x, 'z': z, 'y': 2*x + z/4})

    def close_test_figures(self):
        for number in set(self.plt.get_fignums()) - self.figures_before:
            self.plt.close(number)

    def analyzer(self, predictors):
        return OLSAnalyzer(StatisticalDataset(self.data, y='y', x=predictors))

    def test_requires_analysis_then_redraws_without_retaining_old_figures(self):
        analyzer = self.analyzer('x')
        visualizer = OLSVisualizer(analyzer)
        with self.assertRaises(BaseVisualizer.NotAnalyzedError):
            visualizer.get_graph_dict()
        with self.assertRaises(BaseVisualizer.NotAnalyzedError):
            visualizer.visualize()
        analyzer.analyze()
        first = visualizer.visualize(single_figure=False)
        self.assertEqual(list(first.graph_dict), ['Regression line', 'Correlation', 'Residuals', 'Standardized coefficients'])
        ax = first.graph_dict['Regression line'].axes[0]
        self.assertEqual((ax.get_xlabel(), ax.get_ylabel()), ('x', 'y'))
        np.testing.assert_array_equal(ax.lines[0].get_xdata(), np.sort(self.data.x))
        np.testing.assert_allclose(ax.lines[0].get_ydata(), analyzer.results['fitted_values'].iloc[np.argsort(self.data.x)])
        with patch.object(analyzer, 'analyze', side_effect=AssertionError('OLS must not be fitted again')):
            second = visualizer.visualize()
        self.assertEqual(list(second.graph_dict), ['LinearRegression'])
        self.assertEqual(len(first.graph_dict), 4)
        figure = second.graph_dict['LinearRegression']
        self.assertEqual(set(self.plt.get_fignums()) - self.figures_before, {figure.number})
        self.assertIs(visualizer.get_graph_dict()['LinearRegression'], figure)
        visualizer.close()
        self.assertEqual(set(self.plt.get_fignums()), self.figures_before)
        self.assertIn('LinearRegression', visualizer.get_graph_dict())

    def test_individual_figures_are_lazy_and_pca_is_only_computed_for_its_plot(self):
        analyzer = self.analyzer(['x', 'z'])
        with patch.object(analyzer, 'predictor_pca_scores', wraps=analyzer.predictor_pca_scores) as pca:
            analyzer.analyze()
            plots = list(OLSVisualizer(analyzer).individual_plots(color='#2563eb', figsize=(7.2, 4.5)))
            self.assertEqual([title for title, _ in plots], ['Correlation', 'Residuals', 'Standardized coefficients', 'PCA of predictors'])
            pca.assert_not_called()
            self.assertEqual(set(self.plt.get_fignums()), self.figures_before)
            with patch.object(analyzer, 'correlation_matrix', side_effect=ValueError('bad correlation')):
                with self.assertRaisesRegex(ValueError, 'bad correlation'):
                    plots[0][1]()
            self.assertEqual(set(self.plt.get_fignums()), self.figures_before)
            output = plots[1][1]()
            figure = output.graph_dict['Residuals']
            np.testing.assert_allclose(figure.get_size_inches(), [7.2, 4.5])
            residuals = figure.axes[0].collections[0].get_offsets()
            np.testing.assert_allclose(residuals, np.column_stack([analyzer.results['fitted_values'], analyzer.results['residuals']]))
            output.close()
            pca.assert_not_called()
            output = plots[-1][1]()
            pca.assert_called_once()
            ax = output.graph_dict['PCA of predictors'].axes[0]
            self.assertEqual((ax.get_xlabel(), ax.get_ylabel()), ('PC1', 'PC2'))
            np.testing.assert_allclose(ax.collections[0].get_offsets(), analyzer.predictor_pca_scores())
            output.close()

    def test_saves_individual_figures_with_a_scoped_font(self):
        from matplotlib import rcParams

        analyzer = self.analyzer('x')
        analyzer.analyze()
        before = list(rcParams['font.family'])
        visualizer = OLSVisualizer(analyzer)
        output = visualizer.visualize(single_figure=False, font_family='DejaVu Serif')
        label = output.graph_dict['Residuals'].axes[0].xaxis.label
        self.assertEqual(label.get_fontfamily(), ['DejaVu Serif'])
        self.assertEqual(rcParams['font.family'], before)
        with TemporaryDirectory() as folder:
            output.save_graphs(folder)
            self.assertTrue((Path(folder) / 'Regression line.png').read_bytes().startswith(b'\x89PNG'))
        self.assertEqual(rcParams['font.family'], before)
        with patch.object(self.plt, 'show') as show:
            output.show_graphs()
        show.assert_called_once()
        output.close()


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(OLSVisualizerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
