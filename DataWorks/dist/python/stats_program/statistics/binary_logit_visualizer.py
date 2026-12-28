import numpy as np

from stats_program.base_visualizer import BaseVisualizer


class BinaryLogitVisualizer(BaseVisualizer):
    analysis_name = 'Binary logistic regression'

    def _create_plots(self):
        return [('オッズ比のフォレストプロット', self._forest),
                ('予測確率曲線', self._probability),
                ('ROC曲線', self._roc),
                ('キャリブレーションプロット', self._calibration)]

    def _forest(self, ax, color):
        frame = self.analysis.results['coefficients'].iloc[1:]
        y = np.arange(len(frame))
        ax.figure.set_figheight(max(4.5, 1.6 + .31*len(frame)))
        ax.axvline(1, color='0.5', ls='--')
        ax.hlines(y, frame.odds_ratio_ci_lower, frame.odds_ratio_ci_upper, color=color)
        ax.scatter(frame.odds_ratio, y, color=color, zorder=3)
        ax.set_xscale('log')
        ax.set_yticks(y, frame.index)
        ax.invert_yaxis()
        ax.set_xlabel('オッズ比（95%信頼区間・対数目盛）')

    def _probability(self, ax, color):
        r = self.analysis.results
        curve = r['curve']
        p, lo, hi = (curve[k].to_numpy() for k in ('mean', 'mean_ci_lower', 'mean_ci_upper'))
        if r['focal'] in r['model'].design.category_levels:
            x = np.arange(len(p))
            ax.errorbar(x, p, yerr=[p-lo, hi-p], fmt='o', color=color, capsize=4, label='95%信頼区間')
            ax.set_xticks(x, curve.index, rotation=35, ha='right')
        else:
            ax.plot(curve.index, p, color=color)
            ax.fill_between(curve.index, lo, hi, color=color, alpha=.16, label='95%信頼区間')
        ax.set(xlabel=r['focal'], ylabel=f"P({self.analysis.Yname} = {r['classes'][1]})", ylim=(0, 1))
        ax.legend()

    def _roc(self, ax, color):
        r = self.analysis.results
        ax.plot([0, 1], [0, 1], '--', color='0.6')
        ax.step(*r['roc'], where='post', color=color, label=f"AUC = {r['metrics']['ROC AUC']:.3f}")
        ax.set(xlabel='1 − 特異度', ylabel='感度', aspect='equal')
        ax.legend(loc='lower right')

    def _calibration(self, ax, color):
        data = self.analysis.results['calibration']
        ax.plot([0, 1], [0, 1], '--', color='0.6', label='理想')
        ax.plot(data['平均予測確率'], data['実測割合'], 'o-', color=color, label='実測')
        ax.set(xlabel='平均予測確率', ylabel='イベントの実測割合', aspect='equal')
        ax.legend()
