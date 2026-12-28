"""Draw K-means results without fitting additional clustering models."""
from math import ceil

import numpy as np

from stats_program.base_visualizer import BaseVisualizer
from stats_program.cluster_analyzer import ClusterAnalyzer


def cluster_plots(analysis):
    """Return the plots shared by Python and the Web adapter."""
    results = analysis.results
    scaled = results['standardized_data'].to_numpy()
    sample_indices = results['sample_indices']
    model = results['model']
    k = model.n_clusters
    elbow = results['elbow']
    scores = results['Silhouette Samples']['Silhouette Score']
    valid_scores = scores[np.isfinite(scores)]

    def draw_pca(ax, color):
        from matplotlib import colormaps
        reduced = analysis.sampled_pca_scores()
        labels = model.labels_[sample_indices]
        colors = colormaps['tab10' if k <= 10 else 'gist_ncar']
        for label in np.unique(labels):
            selected = labels == label
            ax.scatter(reduced[selected, 0], reduced[selected, 1],
                       color=colors(label / (k - 1)), s=22, label=str(label))
        ax.legend(title='Cluster', loc='upper left', bbox_to_anchor=(1.01, 1),
                  fontsize=8, ncol=ceil(k / 15))
        ax.set(xlabel='PC1', ylabel='PC2')

    def draw_elbow(ax, color):
        ax.plot(elbow['n_clusters'], elbow['inertia'], 'o-', color=color)
        ax.set(xlabel='Number of clusters', ylabel='Inertia', xticks=elbow['n_clusters'])

    def draw_silhouette(ax, color):
        ax.hist(valid_scores, bins=20, color=color)
        ax.set(xlabel='Silhouette score', ylabel='Frequency')

    plots = []
    if min(scaled.shape) >= 2:
        plots.append(('K-means clusters (PCA)', draw_pca))
    plots.extend([('Elbow method', draw_elbow), ('Silhouette distribution', draw_silhouette)])
    return plots


class ClusterVisualizer(BaseVisualizer):
    analysis_name = 'Cluster_Analysis'

    def __init__(self, analysis):
        if not isinstance(analysis, ClusterAnalyzer):
            raise TypeError('Expected a ClusterAnalyzer instance for analysis.')
        super().__init__(analysis)

    def _create_plots(self):
        return cluster_plots(self.analysis)

class MixedClusterVisualizer(BaseVisualizer):
    analysis_name = 'Gower距離'

    def _create_plots(self):
        plots = [('クラスタ別シルエット係数',self._silhouette)]
        if hasattr(self.analysis,'linkage'):
            plots.append(('樹形図（群平均法）',self._tree))
        return plots

    def _silhouette(self,ax,color):
        labels = self.analysis.labels
        values = self.analysis.silhouette_samples_values
        start = 0
        ticks = []
        for i in np.unique(labels):
            group = np.sort(values[labels==i])
            ticks.append(start+(len(group)-1)/2)
            ax.barh(np.arange(len(group))+start,group,height=1,color=color if i%2 else '#0f766e')
            start += len(group)+1
        ax.axvline(values.mean(),color='#d97706',linestyle='--')
        ax.set_yticks(ticks,np.unique(labels))
        ax.set(xlabel='シルエット係数（破線は平均）',ylabel='クラスタ',xlim=(-1,1))

    def _tree(self,ax,color):
        from scipy.cluster.hierarchy import dendrogram
        dendrogram(self.analysis.linkage,ax=ax,truncate_mode='lastp',p=25,
                   labels=[str(i+2) for i in self.analysis.X.index],leaf_rotation=90)
        ax.set(xlabel='CSV行番号（括弧内は集約件数）',ylabel='Gower距離')
