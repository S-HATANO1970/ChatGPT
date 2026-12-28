"""Matplotlib views of a completed classification analysis."""
from math import ceil

import numpy as np

from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer
from stats_program.base_visualizer import BaseVisualizer
from stats_program.model_plots import model_plots
from stats_program.plot_helpers import heatmap


def draw_pca_boundary(ax, analysis, *, mesh_resolution=None, show_training=False):
    """Draw the decision grid and observations from an analyzer's PCA projection."""
    from matplotlib import colormaps

    results = analysis.results
    labels = analysis.clf.classes_
    training, test, xx, yy, boundary = analysis.pca_boundary(mesh_resolution)
    ax.contourf(xx, yy, boundary, levels=np.arange(len(labels) + 1) - .5, cmap='Pastel1', alpha=.6)
    colors = colormaps['tab10'] if len(labels) <= 10 else colormaps['gist_ncar']
    observed = results['test_results']['observed'].to_numpy()
    for index, label in enumerate(labels):
        color = colors(index / max(1, len(labels) - 1))
        selected = observed == label
        if show_training:
            train_rows = results['training_target'].to_numpy() == label
            ax.scatter(training[train_rows, 0], training[train_rows, 1], color=color, s=22, label=f'Train {label}')
            ax.scatter(test[selected, 0], test[selected, 1], color=color, marker='x', s=36, label=f'Test {label}')
        else:
            ax.scatter(test[selected, 0], test[selected, 1], color=color, s=22, label=str(label))
    ax.legend(title=analysis.Yname, fontsize=8, ncol=max(1, ceil(len(labels) / 10)))
    ax.set(xlabel='PC1', ylabel='PC2')


class BaseClassifierVisualizer(BaseVisualizer):
    analyzer_type = BaseClassifierAnalyzer
    analysis_name = 'Classification'

    def __init__(self, analysis, mesh_resolution=.01, *, report_style=False, pca_boundary=True):
        if not isinstance(analysis, self.analyzer_type):
            raise TypeError(f'Expected a {self.analyzer_type.__name__} instance for analysis.')
        if mesh_resolution <= 0:
            raise ValueError('メッシュ間隔は正の値を指定してください。')
        super().__init__(analysis, report_style=report_style)
        self.mesh_resolution = mesh_resolution
        self.pca_boundary = pca_boundary

    def _create_plots(self):
        if self.report_style:
            plots = [('Confusion matrix (test)', self._report_confusion_matrix)]
            if self.shows_pca_boundary:
                plots.append(('PCA boundary (separate visualization model)', self._report_pca_boundary))
            return plots + model_plots(self.analysis.clf, self.analysis.X_train.columns)
        return self._create_cui_plots()

    @property
    def shows_pca_boundary(self):
        if not self.pca_boundary or min(self.analysis.X_train.shape) < 2:
            return False
        return self.report_style or (self.analysis.scale and self.analysis.num_groups <= 10
                                     and not self.analysis.has_missing_class)

    def _create_cui_plots(self):
        plots = [('Confusion Matrix', self._plot_confusion_matrix)]
        if self.shows_pca_boundary:
            plots.append(('Decision Boundary with PCA (2D)', self._plot_pca_decision_boundary))
        return plots

    def _plot_confusion_matrix(self, ax, color):
        cm = self.analysis.results['Confusion Matrix']
        image = ax.imshow(cm, cmap='Blues')
        ax.figure.colorbar(image, ax=ax)
        ax.set_xticks(range(len(cm)), [str(label) for label in cm.columns])
        ax.set_yticks(range(len(cm)), [str(label) for label in cm.index])
        ax.set(xlabel='Predicted Label', ylabel='True Label')
        for (row, column), count in np.ndenumerate(cm.to_numpy()):
            ax.text(column, row, str(count), ha='center', va='center')

    def _plot_pca_decision_boundary(self, ax, color):
        draw_pca_boundary(ax, self.analysis, mesh_resolution=self.mesh_resolution, show_training=True)

    def _report_confusion_matrix(self, ax, color):
        matrix = self.analysis.results['Confusion Matrix']
        labels = [str(label) for label in matrix.index]
        target = self.analysis.Yname
        heatmap(ax, matrix, labels, labels)
        ax.set(xlabel=f'{target}（予測）', ylabel=f'{target}（実測）')

    def _report_pca_boundary(self, ax, color):
        draw_pca_boundary(ax, self.analysis)
