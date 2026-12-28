from stats_program.base_visualizer import BaseVisualizer


class MultinomialLogitVisualizer(BaseVisualizer):
    analysis_name = '多項ロジスティック回帰'

    def _create_plots(self):
        return [('混同行列（実測カテゴリごとの予測割合）', self._confusion),
                ('回帰係数と95%信頼区間（切片を除く）', self._coefficients)]

    def _confusion(self, ax, color):
        table = self.analysis.results['混同行列（分析データ）']
        counts = table.iloc[:, 1:].to_numpy()
        rates = counts/counts.sum(axis=1, keepdims=True)
        ax.imshow(rates, cmap='Blues', vmin=0, vmax=1)
        ax.set_xticks(range(len(table)), table['実測'], rotation=45, ha='right')
        ax.set_yticks(range(len(table)), table['実測'])
        ax.set(xlabel='予測', ylabel='実測')
        ax.grid(False)
        if len(table) <= 10:
            for i, row in enumerate(rates):
                for j, value in enumerate(row):
                    ax.text(j, i, f'{value:.0%}', ha='center', va='center',
                            color='white' if value > .55 else 'black')

    def _coefficients(self, ax, color):
        table = self.analysis.results['回帰係数とオッズ比']
        table = table[table.groupby('比較カテゴリ').cumcount() > 0]
        labels = table['比較カテゴリ'].astype(str) + ' ／ ' + table['項目']
        ax.axvline(0, color='#94a3b8', linestyle='--')
        ax.errorbar(table['係数B'], range(len(table)), xerr=1.959964*table['標準誤差'],
                    fmt='o', color=color, capsize=3)
        ax.set_yticks(range(len(table)), labels)
        ax.invert_yaxis()
        ax.set_xlabel(f"係数B（基準：{table['基準カテゴリ'].iloc[0]}）")
