"""Visualize random forest classification importance in Python."""
import pandas as pd

from stats_program.base_classifier_visualizer import BaseClassifierVisualizer
from stats_program.random_forest_classifier_analyzer import RandomForestClassifierAnalyzer


class RandomForestClassifierVisualizer(BaseClassifierVisualizer):
    analyzer_type = RandomForestClassifierAnalyzer
    analysis_name = 'Classification using Random Forest'

    def _create_cui_plots(self):
        return super()._create_cui_plots() + [('Random Forest Feature Importance', self._plot_feature_importance)]

    def _plot_feature_importance(self, ax, color):
        names = self.analysis.X_train.columns
        importance = pd.Series(self.analysis.clf.feature_importances_, index=names).sort_values()
        ax.barh(importance.index, importance, color=color)
        ax.set_xlabel('Feature Importance')
