"""RC category scores in the analyzer's unweighted, unit-length convention."""
from functools import partial
import numpy as np

from .contingency_visualizer import ContingencyVisualizer
from .rc_association_analyzer import RCAssociationAnalyzer


def _groups(fit, color):
    return [(fit['row_scores'], color, 'o'), (fit['column_scores'], '#d97706', 'D')]


def _scores(ax, color, fit, axis):
    labels = []
    ax.axvline(0, color='0.55', lw=1)
    for frame, ink, marker in _groups(fit, color):
        y = np.arange(len(frame)) + len(labels)
        x = frame.iloc[:, axis]
        ax.hlines(y, 0, x, color=ink, alpha=.45)
        ax.scatter(x, y, color=ink, marker=marker)
        labels.extend(f'{frame.index.name} · {label}' for label in frame.index)
    ax.set_yticks(range(len(labels)), labels)
    ax.invert_yaxis()
    ax.set_xlabel(f'Axis {axis+1} score   (φ = {fit["association_parameters"].iloc[axis]:.4g})')
    ax.grid(axis='x', alpha=.15)


def _map(ax, color, fit):
    phi = fit['association_parameters']
    ax.axvline(0, color='0.7', lw=1)
    ax.axhline(0, color='0.7', lw=1)
    for frame, ink, marker in _groups(fit, color):
        points = frame.iloc[:, :2].to_numpy()
        ax.scatter(*points.T, color=ink, marker=marker, label=str(frame.index.name))
        for label, xy in zip(frame.index, points):
            ax.annotate(str(label), xy, xytext=(5, 5 if marker == 'o' else -11),
                        textcoords='offset points', color=ink, fontsize=9)
    ax.set(xlabel=f'Axis 1 (φ = {phi.iloc[0]:.4g})', ylabel=f'Axis 2 (φ = {phi.iloc[1]:.4g})',
           aspect='equal')
    ax.margins(.2)
    ax.legend(frameon=False, loc='upper left', bbox_to_anchor=(1, 1))


class RCAssociationVisualizer(ContingencyVisualizer):
    """Plot scores and fitted tables. For RC(2), interpret weighted products, not distances."""
    analysis_name = 'RC association models'

    def __init__(self, analysis, *, report_style=False, models=None, details=False):
        if not isinstance(analysis, RCAssociationAnalyzer):
            raise TypeError('Expected RCAssociationAnalyzer.')
        super().__init__(analysis, report_style=report_style, models=models, details=details)

    def _create_plots(self):
        yield from super()._create_plots()
        results = self.analysis.results
        for key in (results['model_comparison'].index if self.models is None else self.models):
            fit = results[key]
            if not fit['converged']:
                continue
            phi = fit['association_parameters']
            if len(phi) >= 2 and phi.iloc[1] > 1e-6:
                yield key+' - Category map', partial(_map, fit=fit)
            for i, strength in enumerate(phi):
                if strength > 1e-6 and (len(phi) == 1 or self.details or phi.iloc[1] <= 1e-6):
                    yield f'{key} - Axis {i+1} scores', partial(_scores, fit=fit, axis=i)
