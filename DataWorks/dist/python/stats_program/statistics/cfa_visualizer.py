from stats_program.base_visualizer import BaseVisualizer


class CFAVisualizer(BaseVisualizer):
    analysis_name = '確認的因子分析'

    def _create_plots(self):
        return [('パス図（標準化因子負荷量・因子間相関）', self._paths),
                ('標準化因子負荷量', self._loadings), ('残差相関（観測－モデル）', self._residuals)]

    def _paths(self, ax, color):
        from matplotlib.patches import Ellipse, FancyArrowPatch, Rectangle
        from matplotlib.path import Path
        from unicodedata import east_asian_width

        table = self.analysis.results['標準化推定値'].reset_index(drop=True)
        phi = self.analysis.results['因子間相関']
        k = len(phi)
        height = len(table) + .65*(k-1)
        left = .9*(k-1)
        fig = ax.figure
        rows, cols = ax.get_subplotspec().get_gridspec().get_geometry()
        width = 10.9 + .6*left
        fig.set_size_inches(max(fig.get_figwidth(), width*cols),
                            max(fig.get_figheight(), (.43*height+1.55)*rows))
        ax.set(xlim=(-left-1.15, 13.95), ylim=(height+.5, -.6))
        ax.set_axis_off()
        teal = '#08776d'
        error_color = '#994515'
        for x, label, ink in [(6.475, '観測変数', '#20354c'), (9.8, '誤差項', error_color),
                              (11.35, '決定係数（R²）', color),
                              (13.05, '標準化誤差分散', error_color)]:
            ax.text(x, 0, label, color=ink, fontsize=9, ha='center', va='center', weight='bold')
        centers = []
        y = 1

        def coefficient(x, y, value, ink):
            ax.text(x, y, f'{value:.3f}', ha='center', va='center', fontsize=9,
                    color=ink, zorder=5, bbox=dict(fc='white', ec='none', pad=1))

        for factor in phi.index:
            items = table[table['因子'] == factor]
            mid = y + (len(items)-1)/2
            centers.append(mid)
            ax.add_patch(Ellipse((0, mid), 1.18, 1.28, fc='#eaf2ff', ec=color, lw=1.5))
            ax.text(0, mid, factor, ha='center', va='center', weight='bold', color=color)
            for i, item in items.iterrows():
                name, value = item['変数'], item['因子負荷量']
                ax.add_patch(FancyArrowPatch((.59, mid), (4.4, y), arrowstyle='-|>',
                                             mutation_scale=12, color=color, lw=1.3,
                                             shrinkA=0, shrinkB=1))
                coefficient(.59 + .79*3.81, mid + .79*(y-mid), value, color)
                ax.add_patch(Rectangle((4.4, y-.39), 4.15, .78, fc='#f7fafc', ec='#8296ad'))
                units = sum(2 if east_asian_width(c) in 'WF' else 1 for c in str(name))
                ax.text(6.475, y, str(name), ha='center', va='center', parse_math=False,
                        fontsize=min(10, 375/max(1, units)), color='#20354c')
                # Number by original item order, even when grouped by factor.
                ax.add_patch(Ellipse((9.8, y), .78, .81, fc='#fff4e7', ec=error_color))
                ax.text(9.8, y, f'e{i+1}', ha='center', va='center', fontsize=9, color=error_color)
                ax.add_patch(FancyArrowPatch((9.41, y), (8.55, y), arrowstyle='-|>',
                                             mutation_scale=11, color=error_color,
                                             shrinkA=0, shrinkB=1))
                coefficient(11.35, y, item['R²'], color)
                coefficient(13.05, y, item['誤差分散'], error_color)
                y += 1
            y += .65

        # Separate nested correlations by factor distance, with labels at curve midpoints.
        for j, end in enumerate(centers):
            for i, start in enumerate(centers[:j]):
                depth = .9*(j-i)
                control = -.59 - 4*depth/3
                curve = Path([(-.59, start), (control, start), (control, end), (-.59, end)],
                             [Path.MOVETO, Path.CURVE4, Path.CURVE4, Path.CURVE4])
                ax.add_patch(FancyArrowPatch(path=curve, arrowstyle='<|-|>', color=teal,
                                             lw=1.3, mutation_scale=11))
                coefficient(-.59-depth, (start+end)/2, phi.iloc[i, j], teal)

    def _loadings(self, ax, color):
        table = self.analysis.results['標準化推定値']
        y = range(len(table))
        ax.barh(y, table['因子負荷量'], color=color)
        ax.set_yticks(y, table['因子'] + '  ' + table['変数'].astype(str), fontsize=8)
        ax.invert_yaxis()
        ax.axvline(0, color='gray', lw=.8)
        ax.set_xlim(-1, 1)

    def _residuals(self, ax, color):
        matrix = self.analysis.results['残差相関（観測－モデル）']
        limit = max(.1, abs(matrix.to_numpy()).max())
        ax.grid(False)
        img = ax.imshow(matrix, cmap='RdBu_r', vmin=-limit, vmax=limit)
        ax.set_xticks(range(len(matrix)), matrix.columns, rotation=90, fontsize=8)
        ax.set_yticks(range(len(matrix)), matrix.index, fontsize=8)
        ax.figure.colorbar(img, ax=ax)
