"""K-means clustering and diagnostics on a common standardized design."""
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.ml_preprocessing import resolve_categorical_columns
from stats_program.statistical_dataset import StatisticalDataset

MAX_SILHOUETTE_ROWS = 2000


def _sampled_silhouette(scaled, labels, seed):
    """Evaluate all rows or draw a reproducible sample including each cluster."""
    from sklearn import config_context
    from sklearn.metrics import silhouette_samples

    n = len(labels)
    size = min(n, MAX_SILHOUETTE_ROWS)
    if n <= size:
        indices = np.arange(n)
    else:
        rng = np.random.default_rng(seed)
        representatives = np.array([rng.choice(np.flatnonzero(labels == label)) for label in np.unique(labels)])
        if len(representatives) >= size:
            indices = np.sort(rng.choice(n, size, replace=False))
        else:
            rest = np.setdiff1d(np.arange(n), representatives)
            indices = np.sort(np.concatenate([representatives, rng.choice(rest, size - len(representatives), replace=False)]))
    scores = np.full(n, np.nan)
    if 1 < len(np.unique(labels[indices])) < len(indices):
        with config_context(working_memory=16):
            scores[indices] = silhouette_samples(scaled[indices], labels[indices])
    return scores, indices


class ClusterAnalyzer(BaseAnalyzer):
    def __init__(self, dataset: StatisticalDataset, n_clusters: int = 3,
                 *, random_state: int | None = 0):
        super().__init__(dataset)
        self.n_clusters = n_clusters
        self.random_state = random_state
        self.labels = None
        self.silhouette_samples_values = None

    def _prepare_features(self, categorical):
        data = self.X.copy()
        categorical = resolve_categorical_columns(data, categorical)
        numeric = [name for name in data if name not in categorical]
        data[numeric] = data[numeric].astype(float)
        data = data.loc[np.isfinite(data[numeric]).all(axis=1)]
        encoded = pd.get_dummies(data, columns=categorical, dtype=float).astype(float)
        if encoded.shape[1] == 0 or (encoded.nunique() < 2).all():
            raise ValueError('クラスタリングに使える変化のある変数がありません。')
        return data, encoded

    def analyze(self, n_clusters: int | None = None, *, categorical=None) -> AnalysisOutput:
        """Fit all complete rows and evaluate silhouette and elbow on the same sample."""
        k = self.n_clusters if n_clusters is None else n_clusters
        data, encoded = self._prepare_features(categorical)
        if isinstance(k, (bool, np.bool_)) or not isinstance(k, (int, np.integer)) or not 2 <= k < len(data):
            raise ValueError('クラスタ数は2以上で、有効なデータ件数より少なくしてください。')

        scaled = self.dataset.standardize(encoded).set_axis(data.index)
        values = scaled.to_numpy()
        if len(np.unique(values, axis=0)) < k:
            raise ValueError('異なるデータ点の数よりクラスタ数が多くなっています。')
        model = self._fit_kmeans(values, k)

        labels = model.labels_
        scores, sample_indices = _sampled_silhouette(values, labels, self.random_state)
        valid_scores = scores[np.isfinite(scores)]
        mean_score = float(np.mean(valid_scores)) if len(valid_scores) else None
        elbow = self._elbow(values[sample_indices])

        cluster_sizes = pd.Series(labels).value_counts().sort_index()
        self.n_clusters, self.X_scaled, self.labels = k, scaled, labels
        self.silhouette_samples_values = scores
        self.results = {
            'Cluster Centers': pd.DataFrame(model.cluster_centers_, columns=encoded.columns),
            'Cluster Sizes': cluster_sizes.rename_axis('Cluster').reset_index(name='Size'),
            'Silhouette Score': pd.DataFrame({'Average Silhouette Score': [mean_score]}),
            'Silhouette Samples': pd.DataFrame({'Silhouette Score': scores}, index=data.index),
            'Labeled Data': encoded.assign(Cluster=labels),
            'original_data': data,
            'standardized_data': scaled,
            'model': model,
            'silhouette': {
                'sampled': len(sample_indices) < len(data),
                'sample_size': len(sample_indices),
                'seed': self.random_state,
            },
            'sample_indices': sample_indices,
            'elbow': elbow,
        }
        return AnalysisOutput(self.results)

    def sampled_pca_scores(self):
        """Project the same standardized sample used for the cluster diagnostics."""
        from sklearn.decomposition import PCA

        indices = self.results['sample_indices']
        values = self.results['standardized_data'].to_numpy()[indices]
        return PCA(n_components=2).fit_transform(values)

    def _fit_kmeans(self, values, k):
        return KMeans(n_clusters=k, random_state=self.random_state, n_init=10).fit(values)

    def _elbow(self, evaluation_data):
        limit = min(10, len(evaluation_data), len(np.unique(evaluation_data, axis=0)))
        cluster_counts = list(range(1, limit + 1))
        inertia = [self._fit_kmeans(evaluation_data, k).inertia_ for k in cluster_counts]
        return pd.DataFrame({'n_clusters': cluster_counts, 'inertia': inertia})

class MixedClusterAnalyzer(ClusterAnalyzer):
    """Equal-weight Gower dissimilarity and medoid or average-linkage partitions."""
    def analyze(self, *, categorical, ordinal, method):
        from scipy.spatial.distance import pdist, squareform
        from scipy.cluster.hierarchy import linkage, cut_tree
        from sklearn.metrics import silhouette_samples
        data = self.X
        n, k = len(data), self.n_clusters
        if not 2 <= k < n or n>1500:
            raise ValueError('Gower距離は有効行1500件以下、クラスタ数は2以上かつ有効件数未満で指定してください。')
        distance = np.zeros(n*(n-1)//2)
        used = []
        for name in data:
            if data[name].nunique()<2:
                continue
            used.append(name)
            if name in categorical:
                codes = pd.factorize(data[name])[0]
                distance += pdist(codes[:,None],metric='hamming')
            else:
                v = data[name].rank(method='dense') if name in ordinal else data[name]
                x = v.to_numpy(float)
                x = x/np.abs(x).max()
                distance += pdist((x/np.ptp(x))[:,None],metric='cityblock')
        if not used or len(data.drop_duplicates())<k:
            raise ValueError('異なる回答パターンがクラスタ数以上必要です。')
        distance /= len(used)
        d = squareform(distance)
        def representatives(labels):
            indices = [np.flatnonzero(labels==i) for i in range(k)]
            return np.array([s[d[np.ix_(s,s)].sum(axis=1).argmin()] for s in indices])
        if method=='hierarchical':
            self.linkage = linkage(distance,method='average')
            labels = cut_tree(self.linkage,n_clusters=k).ravel()
            medoids = representatives(labels)
        elif method=='medoids':
            rng = np.random.default_rng(self.random_state)
            medoids = [int(rng.integers(n))]
            while len(medoids)<k:
                medoids.append(d[:,medoids].min(axis=1).argmax())
            for _ in range(100):
                labels = d[:,medoids].argmin(axis=1)
                updated = representatives(labels)
                if np.array_equal(updated,medoids):
                    break
                medoids = updated
            else:
                raise ValueError('代表点の更新が収束しません。乱数シードやクラスタ数を変更してください。')
        else:
            raise ValueError('クラスタリング手法が不正です。')
        scores = silhouette_samples(d,labels,metric='precomputed')
        self.labels = labels+1
        self.silhouette_samples_values = scores
        self.add_result('分析の概要',{'有効件数':n,'使用変数数':len(used),'平均シルエット係数':scores.mean(),
            '代表点までの平均距離':d[np.arange(n),np.asarray(medoids)[labels]].mean()})
        self.add_result('クラスタ別の代表点',pd.DataFrame({'クラスタ':np.arange(1,k+1),
            '件数':np.bincount(labels),'代表点のCSV行番号':data.index[medoids]+2,
            '平均シルエット係数':[scores[labels==j].mean() for j in range(k)]}))
        self.add_result('代表点の回答',data.iloc[medoids].set_axis(pd.Index(range(1,k+1),name='クラスタ')))
        self.add_result('クラスタ割当データ',pd.DataFrame({'CSV行番号':data.index+2,'クラスタ':labels+1,
            '代表点までの距離':d[np.arange(n),np.asarray(medoids)[labels]],'シルエット係数':scores}))
        return AnalysisOutput(self.results)
