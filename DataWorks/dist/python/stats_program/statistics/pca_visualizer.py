"""Scree and score plots of a completed principal component analysis."""
from stats_program.base_visualizer import BaseVisualizer


class PCAVisualizer(BaseVisualizer):
    analysis_name = 'Principal component analysis'

    def _create_plots(self):
        plots = [('スクリープロット', self._draw_scree)]
        if self.analysis.results['rank'] >= 2:
            plots.append(('主成分得点の散布図', self._draw_scores))
        return plots

    def _draw_scree(self, ax, color):
        spectrum = self.analysis.results['spectrum']
        components = spectrum.index.to_numpy()
        ax.plot(components, spectrum['eigenvalue'], 'o-', color=color)
        ax.set(xlabel='主成分番号', ylabel='固有値', xticks=components)
        ax.grid(alpha=.2)

    def _draw_scores(self, ax, color):
        results = self.analysis.results
        scores = results['scores']
        first, second = results['spectrum']['contribution'].iloc[:2]
        ax.scatter(scores[1], scores[2], s=12, alpha=.45, color=color)
        ax.set(xlabel=f'主成分1（{first:.1%}）', ylabel=f'主成分2（{second:.1%}）')
        ax.axhline(0, color='gray', linewidth=.7)
        ax.axvline(0, color='gray', linewidth=.7)
