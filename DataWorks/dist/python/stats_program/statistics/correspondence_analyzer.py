import numpy as np
import pandas as pd
from stats_program.crosstab_analyzer import CrosstabAnalyzer


class CorrespondenceAnalyzer(CrosstabAnalyzer):
    def analyze(self):
        counts = self.cross_table
        counts = counts.loc[counts.sum(axis=1)>0, counts.sum()>0]
        if min(counts.shape) < 2:
            raise ValueError('コレスポンデンス分析には各変数に2種類以上のカテゴリが必要です。')
        p = counts.to_numpy(dtype=float)
        p /= p.sum()
        r, c = p.sum(axis=1), p.sum(axis=0)
        expected = np.outer(r, c)
        s = (p - expected) / np.sqrt(expected)
        u, d, vt = np.linalg.svd(s, full_matrices=False)
        tol = max(p.shape) * np.finfo(float).eps * max(1., d[0])
        k = min(min(p.shape)-1, int((d > tol).sum()))
        d = d[:k]
        eigen = d**2
        pct = 100*eigen/eigen.sum() if k else eigen
        axes = pd.DataFrame({'軸':np.arange(1,k+1), '特異値':d, '固有値':eigen,
                             '寄与率 (%)':pct, '累積寄与率 (%)':pct.cumsum()})
        f = u[:, :k]*d/np.sqrt(r[:, None])
        g = vt.T[:, :k]*d/np.sqrt(c[:, None])
        # Treat rounding noise in equal maxima as a tie across SVD implementations.
        peak = abs(f).max(axis=0)
        pivot = np.argmax(abs(f) >= peak*(1-1e-12), axis=0)
        sign = np.sign(f[pivot, np.arange(k)])

        def points(freq, mass, coords, prefix):
            coords *= sign
            sq = coords**2
            dist = sq.sum(axis=1)
            cols = {'番号':[prefix+str(i+1) for i in range(len(freq))],
                    'カテゴリ':freq.index, '度数':freq.values, '質量':mass}
            for i in range(k):
                label = f'第{i+1}軸 '
                cols[label+'主座標'] = coords[:,i]
                cols[label+'貢献度 (%)'] = 100*mass*sq[:,i]/eigen[i]
                cols[label+'cos²'] = sq[:,i]/np.where(dist>tol**2, dist, np.nan)
            return pd.DataFrame(cols)
        return axes, points(counts.sum(axis=1), r, f, 'R'), points(counts.sum(), c, g, 'C'), counts
