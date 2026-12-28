from stats_program.base_visualizer import BaseVisualizer


class GLMVisualizer(BaseVisualizer):
    analysis_name = 'Generalized linear model'

    def _create_plots(self):
        return [('予測値と逸脱度残差', self._residuals)]

    def _residuals(self, ax, color):
        r = self.analysis.results
        ax.axhline(0, color='0.5', ls='--')
        ax.scatter(r['fitted_values'], r['residuals'], color=color, alpha=.55, s=16)
        ax.set_xlabel('予測値（応答尺度）')
        ax.set_ylabel('逸脱度残差')
