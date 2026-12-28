"""Visualize linear regression results in Python."""
import numpy as np

from stats_program.linear_regression_ML_analyzer import LinearRegressionMLAnalyzer
from stats_program.regression_visualizer import RegressionVisualizer
from stats_program.plot_helpers import heatmap


class LinearRegressionMLVisualizer(RegressionVisualizer):
    analyzer_type = LinearRegressionMLAnalyzer
    analysis_name = 'LinearRegression'

    def _create_cui_plots(self):
        plots = super()._create_cui_plots()
        design = self.analysis.results['training_design']
        plots.append(('Correlation Heatmap of Variables', self._plot_heatmap))
        if min(design.shape) >= 2:
            plots.append(('PCA Visualization of Multiple Regression', self._plot_pca))
        return plots

    def _plot_heatmap(self, ax, color):
        corr = self.analysis.training_correlation()
        image = ax.imshow(corr, cmap='coolwarm', vmin=-1, vmax=1)
        ax.figure.colorbar(image, ax=ax)
        ax.set_xticks(range(len(corr)), corr.columns, rotation=45, ha='right')
        ax.set_yticks(range(len(corr)), corr.index)
        if corr.size <= 100:
            for (row, column), value in np.ndenumerate(corr.to_numpy()):
                ax.text(column, row, f'{value:.3g}', ha='center', va='center')

    def _plot_pca(self, ax, color):
        scores, (first, second) = self.analysis.training_pca(standardize=True)
        ax.scatter(scores[:, 0], scores[:, 1], c=self.analysis.results['training_target'], cmap='viridis')
        ax.set(xlabel=f'PC1 ({first:.1%})', ylabel=f'PC2 ({second:.1%})')

    def _create_report_plots(self):
        plots = super()._create_report_plots()
        design = self.analysis.results['training_design']
        if design.shape[1] + 1 <= 30:
            plots.append(('Training correlation', self._report_correlation))
        if min(design.shape) >= 2:
            plots.append(('Training predictors (PCA)', self._report_pca))
        return plots

    def _report_correlation(self, ax, color):
        corr = self.analysis.training_correlation()
        heatmap(ax, corr, list(corr.columns), list(corr.index))

    def _report_pca(self, ax, color):
        scores, _ = self.analysis.training_pca()
        ax.scatter(scores[:, 0], scores[:, 1], c=self.analysis.results['training_target'],
                   cmap='viridis', s=22)
        ax.set(xlabel='PC1', ylabel='PC2')
