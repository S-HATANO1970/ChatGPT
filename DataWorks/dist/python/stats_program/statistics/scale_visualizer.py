"""Plots shared by scale and mixed-data analyses."""
import numpy as np
from stats_program.base_visualizer import BaseVisualizer


class ScaleVisualizer(BaseVisualizer):
    analysis_name = '項目間相関'

    def _create_plots(self):
        return [('項目間相関', self._matrix)]

    def _matrix(self, ax, color):
        matrix = self.analysis.results.get('matrix', self.analysis.results.get('項目間相関'))
        n = len(matrix)
        image = ax.imshow(matrix, cmap='RdBu_r', vmin=-1, vmax=1)
        ax.set_xticks(range(n),matrix.columns,rotation=45,ha='right')
        ax.set_yticks(range(n),matrix.index)
        if n<=12:
            for (i,j),v in np.ndenumerate(matrix.to_numpy()):
                ax.text(j,i,f'{v:.2f}',ha='center',va='center',fontsize=8,color='white' if abs(v)>.6 else '#172033')
        ax.figure.colorbar(image,ax=ax)
