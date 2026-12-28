"""Plots of the observations used in independent and paired rank tests."""
from stats_program.base_visualizer import BaseVisualizer
from stats_program.plot_helpers import boxplot


class NonparametricGroupVisualizer(BaseVisualizer):
    analysis_name = 'Nonparametric group comparison'

    def _create_plots(self):
        return [('群別箱ひげ図', self._draw_boxes)]

    def _draw_boxes(self, ax, color):
        groups = self.analysis.results['groups']
        boxplot(ax, [values for _, values in groups], [str(name) for name, _ in groups])
        ax.set(xlabel=self.analysis.Xnames[0], ylabel=self.analysis.Yname)


class WilcoxonSignedRankVisualizer(BaseVisualizer):
    analysis_name = 'Wilcoxon signed-rank'
    max_line_pairs = 200

    def _create_plots(self):
        return [('対応のある2変数の変化', self._draw_lines),
                ('対応のある2変数の箱ひげ図', self._draw_boxes)]

    def _draw_lines(self, ax, color):
        pairs = self.analysis.results['pairs']
        if len(pairs) > self.max_line_pairs:
            pairs = pairs.sample(self.max_line_pairs, random_state=42)
        names = [self.analysis.Yname, self.analysis.Xnames[0]]
        ax.plot([0, 1], pairs[names].to_numpy().T, color=color,
                alpha=.2, linewidth=.8, marker='o', markersize=2)
        ax.set_xticks([0, 1], names)
        ax.set_ylabel('測定値')

    def _draw_boxes(self, ax, color):
        pairs = self.analysis.results['pairs']
        names = [self.analysis.Yname, self.analysis.Xnames[0]]
        boxplot(ax, [pairs[name].to_numpy() for name in names], names)
        ax.set_ylabel('測定値')

class TransitionVisualizer(BaseVisualizer):
    analysis_name = '推移表'

    def _create_plots(self):
        return [('回答の推移（件数）', self._draw)]

    def _draw(self, ax, color):
        table = self.analysis.results['推移表（行＝第1変数、列＝第2変数）']
        image = ax.imshow(table, cmap='Blues', aspect='auto', vmin=0)
        ax.set_xticks(range(len(table.columns)), table.columns, rotation=45)
        ax.set_yticks(range(len(table)), table.index)
        ax.set(xlabel=self.analysis.Xnames[0], ylabel=self.analysis.Yname)
        if max(table.shape) <= 12:
            import numpy as np
            for (i, j), value in np.ndenumerate(table.to_numpy()):
                ax.text(j, i, str(value), ha='center', va='center',
                        color='white' if value > table.values.max()/2 else 'black')
        else:
            ax.figure.colorbar(image, ax=ax)
