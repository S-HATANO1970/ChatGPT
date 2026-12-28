from matplotlib import axes
from typing import Sequence, TypeGuard
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.base_visualizer import BaseVisualizer
from stats_program.descriptive_analyzer import DescriptiveAnalyzer
from stats_program.analyzer_types import HasDescriptiveAnalysisResults
from stats_program.analyzer_types import PlotTupleType

def is_descriptive_analyzer_results(obj: BaseAnalyzer) -> TypeGuard[HasDescriptiveAnalysisResults]:
    return isinstance(obj, DescriptiveAnalyzer) 

class DescriptiveVisualizer(BaseVisualizer):
    def __init__(self, analysis, *, report_style=False):
        super().__init__(analysis, report_style=report_style)
        if not is_descriptive_analyzer_results(analysis):
            raise TypeError("Expected a DescriptiveAnalyzer instance for analysis.")
        self.descriptive_analysis = analysis
        self.analysis_name = "Descriptive statistics"

    def _create_plots(self)  -> Sequence[PlotTupleType]:
        """
        各プロットの構成要素を定義する。

        Returns:
            List of tuples, where each tuple represents one plot and contains:
                - plot_func (Callable): 主な描画を行う関数。引数 ax を受け取り、主プロットを描画。
                - decorate_func (Callable): 補助描画（補助線、注釈など）を行う関数。None でもよい。
                - xlabel (str): x軸のラベル。
                - ylabel (str): y軸のラベル。
                - title (str): グラフのタイトル。
                - grid (bool): グリッド線を表示するかどうか。
        """
        if self.report_style:
            return [('Histogram', self._plot_frequency)]
        plots = [
            (self._plot_histogram, None, "Value", "Frequency", "Histogram", False)
        ]
        return plots

    def _plot_histogram(self, ax: axes.Axes) -> None:
        """ヒストグラムをプロット"""
        import seaborn as sns

        sns.histplot(self.descriptive_analysis.vars, edgecolor="black", bins=self.descriptive_analysis.bins, binrange=self.descriptive_analysis.range, ax=ax)

    def _plot_frequency(self, ax, color):
        analysis = self.descriptive_analysis
        edges = analysis.bins_array
        widths = edges[1:] - edges[:-1]
        ax.bar(edges[:-1] + .5 * widths, analysis.hist, width=widths, color=color)
        ax.set(xlabel=str(analysis.Yname), ylabel='Frequency')


class OrdinalDescriptiveVisualizer(BaseVisualizer):
    analysis_name = '順序尺度'

    def _create_plots(self):
        plots = [('回答割合（100%積み上げ）', self._stack),
                 ('回答割合（中央揃え）', self._diverging),
                 ('回答割合のヒートマップ（%）', self._heat)]
        return plots if len(self.analysis.labels) <= 20 else [('累積相対度数（%）', self._curve)]

    def _curve(self, ax, color):
        for name, row in zip(self.analysis.items, self.analysis.percentages):
            ax.step(range(len(row)), row.cumsum(), where='post', label=name)
        ax.set(xlabel='段階（0からの位置）', ylabel='累積割合（%）')
        ax.legend(fontsize=8)

    def _diverging(self, ax, color):
        self._stack(ax, color, True)

    def _stack(self, ax, color, diverging=False):
        import numpy as np
        from matplotlib import colormaps
        a = self.analysis
        p = a.percentages
        k = p.shape[1]
        left = np.zeros(len(p))
        if diverging:
            left -= p[:, :k//2].sum(axis=1)
            if k % 2:
                left -= p[:, k//2] / 2
            ax.axvline(0, color='#334155', lw=1, zorder=3)
        for i, label in enumerate(a.labels):
            shade = colormaps['RdBu'](.08 + .84*i/max(1,k-1))
            bars = ax.barh(range(len(p)), p[:, i], left=left, color=shade, label=label, height=.62)
            for bar, value in zip(bars, p[:, i]):
                if value >= 9:
                    ax.text(bar.get_x()+value/2, bar.get_y()+.31, f'{value:.0f}%',
                            ha='center', va='center', fontsize=8, color='white' if sum(shade[:3]) < 1.6 else '#152337')
            left += p[:, i]
        ax.set_yticks(range(len(p)), a.items)
        ax.invert_yaxis()
        ax.set_xlim((-100,100) if diverging else (0,100))
        ax.xaxis.set_major_formatter(lambda x, _: f'{abs(x):g}%')
        ax.legend(loc='upper center', bbox_to_anchor=(.5,-.12), ncol=min(k,4), fontsize=8)

    def _heat(self, ax, color):
        a = self.analysis
        ax.imshow(a.percentages, cmap='Blues', aspect='auto', vmin=0, vmax=100)
        ax.set_xticks(range(len(a.labels)), a.labels, rotation=45, ha='right')
        ax.set_yticks(range(len(a.items)), a.items)
        for i, row in enumerate(a.percentages):
            for j, v in enumerate(row):
                ax.text(j, i, f'{v:.1f}', ha='center', va='center', fontsize=8,
                        color='white' if v > 55 else '#152337')
