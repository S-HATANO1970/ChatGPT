"""Visualize logistic coefficients in Python."""
import numpy as np

from stats_program.base_classifier_visualizer import BaseClassifierVisualizer
from stats_program.logistic_regression_classifier_analyzer import LogisticRegressionClassifierAnalyzer


class LogisticRegressionClassifierVisualizer(BaseClassifierVisualizer):
    analyzer_type = LogisticRegressionClassifierAnalyzer
    analysis_name = 'Classification using Logistic Regression'

    def _create_cui_plots(self):
        return super()._create_cui_plots() + [('Logistic Regression Coefficients', self._plot_coefficients)]

    def _plot_coefficients(self, ax, color):
        classifier = self.analysis.clf
        names = self.analysis.X_train.columns
        coefficients = classifier.coef_
        labels = classifier.classes_[1:] if len(coefficients) == 1 else classifier.classes_
        y = np.arange(len(names))
        height = .8 / len(coefficients)
        for index, (label, row) in enumerate(zip(labels, coefficients)):
            ax.barh(y + (index - (len(labels) - 1) / 2) * height, row,
                    height=height, label=str(label), color=color if len(labels) == 1 else None)
        ax.set_yticks(y, names)
        ax.set_xlabel('Coefficient Value')
        ax.legend(title='Class')
