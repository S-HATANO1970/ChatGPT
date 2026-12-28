from stats_program.base_visualizer import BaseVisualizer


class OrdinalLogitVisualizer(BaseVisualizer):
    analysis_name = '順序ロジスティック回帰'

    def _create_plots(self):
        return [('段階別の実測割合と平均予測確率', self._probabilities),
                ('回帰係数と95%信頼区間', self._coefficients)]

    def _probabilities(self, ax, color):
        table = self.analysis.results['段階別の実測割合と平均予測確率']
        table.set_index('段階')[['実測割合','平均予測確率']].plot.bar(
            ax=ax, rot=0, color=['#94a3b8', color])
        ax.set_ylim(bottom=0)
        ax.yaxis.set_major_formatter(lambda x, _: f'{x:.0%}')

    def _coefficients(self, ax, color):
        table = self.analysis.results['回帰係数とオッズ比']
        ax.axvline(0, color='#94a3b8', linestyle='--')
        ax.errorbar(table['係数B'], range(len(table)), xerr=1.959964*table['標準誤差'],
                    fmt='o', color=color, capsize=3)
        ax.set_yticks(range(len(table)), table['項目'])
        ax.invert_yaxis()
        ax.set_xlabel('係数B')
