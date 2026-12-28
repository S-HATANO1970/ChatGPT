import numpy as np
from stats_program.base_visualizer import BaseVisualizer


class OrdinalClassifierVisualizer(BaseVisualizer):
    analysis_name = '順序分類'

    def _create_plots(self):
        return [('順序付き混同行列（テスト）', self._matrix), ('予測のずれ（テスト）', self._errors)]

    def _matrix(self, ax, color):
        from matplotlib.colors import ListedColormap
        cm = self.analysis.cm
        pos = np.arange(len(cm))
        labels = [str(int(x)) for x in cm.index]
        distance = np.minimum(abs(pos[:,None]-pos),3)
        ax.imshow(distance, cmap=ListedColormap(['#a7e6c4','#fff0aa','#ffc087','#ff9797']), vmin=0, vmax=3)
        for (i,j), n in np.ndenumerate(cm.to_numpy()):
            ax.text(j,i,str(n),ha='center',va='center',fontsize=8)
        ax.set_xticks(pos,labels,rotation=45)
        ax.set_yticks(pos,labels)
        ax.set(xlabel='予測値',ylabel='実測値')

    def _errors(self, ax, color):
        k = len(self.analysis.cm)
        x = np.arange(1-k,k)
        delta = self.analysis.results['test_results']['段階誤差（予測−実測）']
        ax.bar(x, delta.value_counts().reindex(x,fill_value=0),
               color=['#d97706' if i<0 else '#2563eb' if i>0 else '#16834a' for i in x])
        ax.set_xticks(x[::max(1,k//8)])
        ax.set(xlabel='予測 − 実測（段階）',ylabel='件数')
