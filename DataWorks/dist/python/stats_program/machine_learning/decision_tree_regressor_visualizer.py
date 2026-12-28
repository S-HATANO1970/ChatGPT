"""Visualize a fitted regression tree in Python."""
from stats_program.decision_tree_regressor_analyzer import DecisionTreeRegressorAnalyzer
from stats_program.regression_visualizer import RegressionVisualizer


class DecisionTreeRegressorVisualizer(RegressionVisualizer):
    analyzer_type = DecisionTreeRegressorAnalyzer
    analysis_name = 'DecisionTree'

    def _create_cui_plots(self):
        return super()._create_cui_plots() + [
            ('Decision Tree', self._plot_decision_tree),
            ('Feature Importances', self._plot_feature_importance),
        ]

    def _plot_decision_tree(self, ax, color):
        from sklearn.tree import plot_tree

        names = self.analysis.results['training_design'].columns.tolist()
        plot_tree(self.analysis.model, feature_names=names, filled=True, rounded=True, fontsize=8, ax=ax)
