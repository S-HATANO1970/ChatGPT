"""Visualize random forest regression results in Python."""
from stats_program.random_forest_regressor_analyzer import RandomForestRegressorAnalyzer
from stats_program.regression_visualizer import RegressionVisualizer


class RandomForestRegressorVisualizer(RegressionVisualizer):
    analyzer_type = RandomForestRegressorAnalyzer
    analysis_name = 'RandomForest'

    def _create_cui_plots(self):
        return super()._create_cui_plots() + [('Feature Importances', self._plot_feature_importance)]
