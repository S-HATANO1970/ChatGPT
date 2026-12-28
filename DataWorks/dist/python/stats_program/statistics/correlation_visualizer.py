"""Heatmaps of ordinary and partial correlation coefficients."""
import numpy as np

from stats_program.base_visualizer import BaseVisualizer


class CorrelationVisualizer(BaseVisualizer):
    analysis_name = 'Correlation'

    def __init__(self, analysis, *, title=None):
        super().__init__(analysis)
        self.title = title

    def _create_plots(self):
        return [(self.title or self.analysis_name, self._draw_matrix)]

    def _draw_matrix(self, ax, color):
        matrix = self.analysis.results['coefficients']
        values = matrix.to_numpy(dtype=float)
        image = ax.imshow(np.ma.masked_invalid(values), cmap='coolwarm', vmin=-1, vmax=1)
        ax.set_facecolor('#e5e7eb')
        ax.figure.colorbar(image, ax=ax)
        ax.set_xticks(range(len(matrix)), matrix.columns, rotation=45, ha='right')
        ax.set_yticks(range(len(matrix)), matrix.index)
        if len(matrix) <= 10:
            for (i, j), value in np.ndenumerate(values):
                ax.text(j, i, f'{value:.2f}' if np.isfinite(value) else '—',
                        ha='center', va='center', fontsize=8)


class PartialCorrelationVisualizer(CorrelationVisualizer):
    analysis_name = 'Partial correlation'
