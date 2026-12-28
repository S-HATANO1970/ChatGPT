"""Visualize the fitted probabilities and diagnostics of binary logistic regression."""
import numpy as np
from scipy.special import expit

from stats_program.logistic_regression_analyzer import LogisticRegressionAnalyzer
from stats_program.ols_visualizer import _RegressionVisualizer
from stats_program.plot_helpers import scatter


class LogisticRegressionVisualizer(_RegressionVisualizer):
    analysis_name = 'LogisticRegression'
    fit_plot_title = 'Predicted probability'
    fitted_label = '予測確率'
    residual_label = '逸脱度残差'

    def __init__(self, analysis):
        if not isinstance(analysis, LogisticRegressionAnalyzer):
            raise TypeError('Expected a LogisticRegressionAnalyzer instance for analysis.')
        super().__init__(analysis)

    def _draw_regression_line(self, ax, color):
        results = self.analysis.results
        model = results['model']
        x = results['design_matrix'].iloc[:, 0]
        event = model.classes[1]
        scatter(ax, x, results['observed'], str(x.name), f'P({self.analysis.Yname} = {event})', color)
        if x.name in model.design.predictors and x.name not in model.design.category_levels:
            grid = np.linspace(x.min(), x.max(), 100)
            intercept, slope = model.fitted.params
            ax.plot(grid, expit(intercept + slope * grid), color='#dc2626')
        else:
            ax.scatter(x.unique(), results['fitted_values'][~x.duplicated()], color='#dc2626', zorder=3)
        ax.set_ylim(-0.05, 1.05)

    def _draw_standardized_coefficients(self, ax, color):
        super()._draw_standardized_coefficients(ax, color)
        ax.set_xlabel('説明変数が1標準偏差増加したときの対数オッズの変化')
