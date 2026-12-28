"""Visualize the fitted classification tree in Python."""
from stats_program.base_classifier_visualizer import BaseClassifierVisualizer
from stats_program.decision_tree_classifier_analyzer import DecisionTreeClassifierAnalyzer


class DecisionTreeClassifierVisualizer(BaseClassifierVisualizer):
    analyzer_type = DecisionTreeClassifierAnalyzer
    analysis_name = 'Classification using Decision Tree'

    def _create_cui_plots(self):
        return super()._create_cui_plots() + [('Decision Tree', self._plot_tree)]

    def _plot_tree(self, ax, color):
        from sklearn.tree import plot_tree

        classifier = self.analysis.clf
        plot_tree(classifier, filled=True, ax=ax,
                  feature_names=self.analysis.X_train.columns.tolist(),
                  class_names=[str(label) for label in classifier.classes_])
