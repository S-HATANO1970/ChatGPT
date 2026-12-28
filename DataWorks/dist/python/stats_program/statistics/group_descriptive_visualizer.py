from matplotlib import axes
from typing import Sequence, TypeGuard
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.base_visualizer import BaseVisualizer
from stats_program.group_descriptive_analyzer import GroupDescriptiveAnalyzer
from stats_program.analyzer_types import HasGroupDescriptiveAnalysisResults
from stats_program.analyzer_types import PlotTupleType
from stats_program.plot_helpers import boxplot

def is_group_descriptive_analyzer_results(obj: BaseAnalyzer) -> TypeGuard[HasGroupDescriptiveAnalysisResults]:
    return isinstance(obj, GroupDescriptiveAnalyzer) 

class GroupDescriptiveVisualizer(BaseVisualizer):
    def __init__(self, analysis, *, report_style=False):
        super().__init__(analysis, report_style=report_style)
        if not is_group_descriptive_analyzer_results(analysis):
            raise TypeError("Expected a GroupDescriptiveAnalyzer instance for analysis.")
        self.group_descriptive_analysis = analysis
        self.analysis_name = "Descriptive statistics by " + self.group_descriptive_analysis.Xnames[0]

    def _create_plots(self)   -> Sequence[PlotTupleType]:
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
            return [('Group means', self._plot_means),
                    ('Group box plots', self._plot_group_boxes),
                    ('Group distributions', self._plot_distributions)]
        plots = [
            (self._plot_boxplot, None, self.group_descriptive_analysis.Xnames[0], "Value", "Box Plot", False),
            (self._plot_barplot, None, self.group_descriptive_analysis.Xnames[0], "Mean Value", "Bar Chart", False)
        ]
        return plots

    def _plot_boxplot(self, ax: axes.Axes) -> None:
        """箱ひげ図を描画"""
        import seaborn as sns

        sns.boxplot(x=self.group_descriptive_analysis.group, y=self.group_descriptive_analysis.value, ax=ax, showmeans=True,
                        meanprops={
                            'marker': 'x',
                            'markersize': 7,
                            'markerfacecolor': 'red',
                            'markeredgecolor': 'red',
                            'markeredgewidth': 2,
                            })

    def _plot_barplot(self, ax: axes.Axes) -> None:
        """棒グラフを描画"""
        import seaborn as sns

        sns.barplot(x=self.group_descriptive_analysis.group, y=self.group_descriptive_analysis.value, ax=ax)

    def _plot_means(self, ax, color):
        summary = self.analysis.results['group_summary']
        ax.bar([str(label) for label in summary.index], summary['mean'], color=color)
        ax.set(xlabel=self.analysis.Xnames[0], ylabel=self.analysis.Yname)

    def _plot_group_boxes(self, ax, color):
        groups = self.analysis.results['groups']
        boxplot(ax, [values for _, values in groups], [str(name) for name, _ in groups])
        ax.set(xlabel=self.analysis.Xnames[0], ylabel=self.analysis.Yname)

    def _plot_distributions(self, ax, color):
        for name, values in self.analysis.results['groups']:
            ax.hist(values, bins='auto', alpha=0.4, label=str(name))
        ax.legend()
        ax.set(xlabel=self.analysis.Yname, ylabel='Frequency')

