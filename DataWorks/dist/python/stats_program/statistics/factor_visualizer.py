"""Plot the observed and reference eigenvalues from parallel analysis."""
from stats_program.base_visualizer import BaseVisualizer


class FactorVisualizer(BaseVisualizer):
    analysis_name = 'Factor analysis'

    def _create_plots(self):
        return [('スクリープロット・平行分析', self._draw_scree)]

    def _draw_scree(self, ax, color):
        parallel = self.analysis.results['parallel_analysis']
        components = parallel.index.to_numpy()
        ax.plot(components, parallel['eigenvalue'], 'o-', color=color, label='実データ')
        ax.plot(components, parallel['reference'], 's--', color='#b45309',
                label='乱数データの95パーセンタイル')
        ax.set(xlabel='成分番号', ylabel='固有値', xticks=components)
        ax.legend()
        ax.grid(alpha=.2)
