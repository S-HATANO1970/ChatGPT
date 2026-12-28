"""Common holdout plots for machine-learning regressors."""
import pandas as pd

from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer
from stats_program.base_visualizer import BaseVisualizer
from stats_program.model_plots import model_plots
from stats_program.plot_helpers import scatter


class RegressionVisualizer(BaseVisualizer):
    analyzer_type = BaseRegressionMLAnalyzer
    analysis_name = 'Regression'

    def __init__(self, analysis, *, report_style=False):
        if not isinstance(analysis, self.analyzer_type):
            raise TypeError(f'Expected a {self.analyzer_type.__name__} instance for analysis.')
        super().__init__(analysis, report_style=report_style)

    def _create_plots(self):
        if self.report_style:
            names = self.analysis.results['training_design'].columns
            return self._create_report_plots() + model_plots(self.analysis.model, names)
        return self._create_cui_plots()

    def _create_cui_plots(self):
        return [('Residual Plot', self._plot_residuals),
                ('Predicted Values vs Actual Values', self._plot_predicted_vs_actual)]

    def _create_report_plots(self):
        return [('Actual vs predicted (test)', self._report_actual_vs_predicted),
                ('Residuals (test)', self._report_residuals)]

    def _report_actual_vs_predicted(self, ax, color):
        test = self.analysis.results['test_results']
        target = self.analysis.Yname
        scatter(ax, test['observed'], test['predicted'], f'{target}（実測値）', f'{target}（予測値）', color)
        ax.axline((0, 0), slope=1, color='gray', linewidth=1)

    def _report_residuals(self, ax, color):
        test = self.analysis.results['test_results']
        target = self.analysis.Yname
        scatter(ax, test['predicted'], test['residual'], f'{target}（予測値）', f'{target}（残差）', color)
        ax.axhline(0, color='gray', linewidth=1)

    def _plot_residuals(self, ax, color):
        test = self.analysis.results['test_results']
        ax.scatter(test['predicted'], test['residual'], color=color)
        ax.axhline(0, color='red', linestyle='--')
        ax.set(xlabel='Predicted Values', ylabel='Residuals')

    def _plot_predicted_vs_actual(self, ax, color):
        test = self.analysis.results['test_results']
        ax.scatter(test['observed'], test['predicted'], color=color)
        ax.axline((0, 0), slope=1, color='gray')
        ax.set(xlabel='Actual Values', ylabel='Predicted Values')

    def _plot_feature_importance(self, ax, color):
        names = self.analysis.results['training_design'].columns
        importance = pd.Series(self.analysis.model.feature_importances_, index=names).sort_values()
        ax.barh(importance.index, importance, color=color)
        ax.set(xlabel='Importance', ylabel='Feature')
