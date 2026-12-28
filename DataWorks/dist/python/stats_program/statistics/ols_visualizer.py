"""Visualize the design and diagnostics of a fitted OLS regression."""
import numpy as np

from stats_program.base_visualizer import BaseVisualizer
from stats_program.ols_analyzer import OLSAnalyzer
from stats_program.plot_helpers import heatmap, scatter


class _RegressionVisualizer(BaseVisualizer):
    fit_plot_title = 'Regression line'
    fitted_label = '予測値'
    residual_label = '残差'

    def _create_plots(self):
        width = self.analysis.results['design_matrix'].shape[1]
        plots = []
        if width == 1:
            plots.append((self.fit_plot_title, self._draw_regression_line))
        if width + 1 <= 30:
            plots.append(('Correlation', self._draw_correlation))
        plots.extend([('Residuals', self._draw_residuals),
                      ('Standardized coefficients', self._draw_standardized_coefficients)])
        if width >= 2:
            plots.append(('PCA of predictors', self._draw_pca))
        return plots

    def _draw_correlation(self, ax, color):
        correlation = self.analysis.correlation_matrix()
        labels = [str(name) for name in correlation.columns]
        heatmap(ax, correlation, labels, labels)

    def _draw_residuals(self, ax, color):
        results = self.analysis.results
        target = self.analysis.Yname
        scatter(ax, results['fitted_values'], results['residuals'],
                f'{target}（{self.fitted_label}）', f'{target}（{self.residual_label}）', color)
        ax.axhline(0, color='#dc2626', linewidth=1)

    def _draw_standardized_coefficients(self, ax, color):
        results = self.analysis.results
        names = [str(name) for name in results['design_matrix'].columns]
        ax.barh(names, results['coefficients']['beta'].iloc[1:], color=color)
        ax.axvline(0, color='gray', linewidth=1)

    def _draw_pca(self, ax, color):
        coordinates = self.analysis.predictor_pca_scores()
        ax.scatter(coordinates[:, 0], coordinates[:, 1],
                   c=self.analysis.results['observed'], cmap='viridis')
        ax.set(xlabel='PC1', ylabel='PC2')


class OLSVisualizer(_RegressionVisualizer):
    analysis_name = 'LinearRegression'

    def __init__(self, analysis):
        if not isinstance(analysis, OLSAnalyzer):
            raise TypeError('Expected an OLSAnalyzer instance for analysis.')
        super().__init__(analysis)

    def _draw_regression_line(self, ax, color):
        results = self.analysis.results
        x = results['design_matrix'].iloc[:, 0]
        order = np.argsort(x.to_numpy())
        scatter(ax, x, results['observed'], str(x.name), str(self.analysis.Yname), color)
        ax.plot(x.iloc[order], results['fitted_values'].iloc[order], color='#dc2626')
