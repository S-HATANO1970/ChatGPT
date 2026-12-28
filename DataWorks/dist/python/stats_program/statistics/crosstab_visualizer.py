from matplotlib import axes
from typing import Sequence, TypeGuard
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.base_visualizer import BaseVisualizer
from stats_program.crosstab_analyzer import CrosstabAnalyzer
from stats_program.analyzer_types import HasCrosstabAnalysisResults
from stats_program.analyzer_types import PlotTupleType
from stats_program.plot_helpers import heatmap

def is_crosstab_analyzer_results(obj: BaseAnalyzer) -> TypeGuard[HasCrosstabAnalysisResults]:
    return isinstance(obj, CrosstabAnalyzer) 

class CrosstabVisualizer(BaseVisualizer):
    def __init__(self, analysis, *, report_style=False):
        super().__init__(analysis, report_style=report_style)
        if not is_crosstab_analyzer_results(analysis):
            raise TypeError("Expected a CrosstabAnalyzer instance for analysis.")
        self.crosstab_analysis = analysis
        self.analysis_name = "Cross tabulation"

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
            return [('Cross tabulation', self._plot_counts),
                    ('Adjusted residuals', self._plot_adjusted_residuals),
                    ('100% stacked proportions', self._plot_percentages)]
        plots = [
            (self._plot_stacked_bar, None, 'Percentage', self.crosstab_analysis.Xnames[0], 'Stacked Bar Chart', False)
        ]
        return plots

    def _plot_stacked_bar(self, ax: axes.Axes) -> None:
        """100%積み上げ横棒グラフをプロット"""
        cross_table = self.crosstab_analysis.cross_table
        # 各行の合計で各値を割ることで、各行の値が100%になるように正規化
        cross_table_normalized = cross_table.div(cross_table.sum(axis=1), axis=0)
        # 100%積み上げ横棒グラフの作成
        cross_table_normalized.plot(kind='barh', stacked=True, ax=ax)

    def _plot_counts(self, ax, color):
        self._plot_matrix(ax, self.analysis.results['cross_table'])

    def _plot_adjusted_residuals(self, ax, color):
        self._plot_matrix(ax, self.analysis.results['adj_residuals'], diverging=True)

    @staticmethod
    def _plot_matrix(ax, matrix, *, diverging=False):
        heatmap(ax, matrix, [str(value) for value in matrix.columns],
                [str(value) for value in matrix.index], diverging=diverging)

    def _plot_percentages(self, ax, color):
        ratios = self.analysis.results['row_ratio']
        percentages = (ratios * 100).rename(index=str, columns=str)
        percentages = percentages.rename_axis(index=None, columns=None)
        percentages.plot.barh(stacked=True, ax=ax)
        ax.set(xlabel='Percentage', ylabel=self.analysis.Xnames[0], xlim=(0, 100))

