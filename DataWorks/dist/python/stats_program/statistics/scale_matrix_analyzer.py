"""Two-step latent-normal correlations and permutation reference spectra."""
import numpy as np
import pandas as pd
from scipy.special import ndtr, ndtri
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput

_NODES, _WEIGHTS = np.polynomial.legendre.leggauss(24)


def _log_cells(grid, cuts_a, cuts_b):
    # Integrate the bivariate normal density over correlation (Plackett identity).
    # The angular substitution keeps the integrand stable near |rho|=1.
    x, y = cuts_a[None,1:-1,None], cuts_b[None,None,1:-1]
    angles = np.arcsin(grid)[:,None,None]
    cdf = np.zeros((len(grid),len(cuts_a),len(cuts_b)))
    cdf[:,-1,:] = ndtr(cuts_b)
    cdf[:,:,-1] = ndtr(cuts_a)
    interior = cdf[:,1:-1,1:-1]
    interior[:] = ndtr(x)*ndtr(y)
    for node, weight in zip(_NODES,_WEIGHTS):
        theta = (node+1)*angles/2
        interior += weight*angles/(4*np.pi)*np.exp(-.5*(x*x+((y-x*np.sin(theta))/np.cos(theta))**2))
    return np.log(np.maximum(np.diff(np.diff(cdf,axis=1),axis=2),1e-100))


def _polychoric(a, b, cuts_a, cuts_b, refine):
    grid = np.linspace(-.999,.999,201)
    logp = _log_cells(grid,cuts_a,cuts_b)
    width = len(cuts_b)-1
    counts = np.array([np.bincount(i*width+j, minlength=logp.shape[1]*width) for i,j in zip(a,b)])
    ll = counts @ logp.reshape(len(grid),-1).T
    peak = ll.argmax(axis=1)
    left, mid, right = ll[np.arange(len(a))[:,None],peak.clip(1,len(grid)-2)[:,None]+[-1,0,1]].T
    offset = .5*(right-left)/np.maximum(2*mid-left-right,1e-14)
    estimates = grid[peak]+np.where((peak>0)&(peak<len(grid)-1),offset.clip(-.5,.5)*(grid[1]-grid[0]),0)
    if refine:
        # The observed pair gets a finer grid around its maximum. Permutations
        # share the coarse likelihood table and quadratic interpolation.
        center = grid[peak[0]]
        for step in (.001,.0001,.00001,.000001):
            local = np.clip(center+np.arange(-10,11)*step,-.999,.999)
            ll = _log_cells(local,cuts_a,cuts_b).reshape(len(local),-1) @ counts[0]
            center = local[ll.argmax()]
        estimates[0] = center
    return estimates


def _polyserial(x, codes, cuts):
    lower, upper = cuts[codes], cuts[codes+1]
    def likelihood(r):
        scale = np.sqrt(1-r*r)
        lo, hi = (lower-r*x)/scale, (upper-r*x)/scale
        prob = np.where(lo>0, ndtr(-lo)-ndtr(-hi), ndtr(hi)-ndtr(lo))
        return np.log(np.maximum(prob,1e-100)).sum(axis=1,keepdims=True)
    lo = np.full((len(x),1),-.999)
    hi = -lo
    for _ in range(24):
        a,b = (2*lo+hi)/3,(lo+2*hi)/3
        greater = likelihood(a)>likelihood(b)
        lo,hi = np.where(greater,lo,a),np.where(greater,b,hi)
    return ((lo+hi)/2).ravel()


class ScaleMatrixAnalyzer(BaseAnalyzer):
    def analyze(self, *, method, ordinal, repetitions=0):
        data = self.X
        n,p = data.shape
        if method not in ('mixed','polychoric','spearman','pearson'):
            raise ValueError('相関行列の種類が不正です。')
        if n<3 or (data.nunique()<2).any():
            raise ValueError('完全な回答が3件以上必要です。値が一定の項目は外してください。')
        if method=='polychoric' and set(ordinal)!=set(data):
            raise ValueError('ポリコリック相関は順序尺度だけを選択してください。量的変数を含む場合は混合相関を選択してください。')
        cuts, arrays, scores = {}, [], {}
        for i,name in enumerate(data):
            s = data[name]
            if name in ordinal and method in ('mixed','polychoric'):
                _, v, freq = np.unique(s,return_inverse=True,return_counts=True)
                if len(freq)>20:
                    raise ValueError(f'「{name}」の潜在相関は20段階以下で計算できます。')
                cuts[i] = ndtri(np.r_[0, freq.cumsum()/n])
                phi = np.exp(-cuts[i]**2/2)/np.sqrt(2*np.pi)
                scores[name] = (-np.diff(phi)*n/freq)[v]
            else:
                if method=='spearman':
                    s = s.rank()
                v = s.to_numpy(float)
                v = v/np.abs(v).max()
                v = (v-v.mean())/v.std()
                scores[name] = v
            arrays.append(v)
        matrices = np.tile(np.eye(p),(repetitions+1,1,1))
        kinds = np.full((p,p),'—',dtype=object)
        rng = np.random.default_rng(42)
        batch = max(1, min(101, 500000//(n*p)))
        for start in range(0,len(matrices),batch):
            out = matrices[start:start+batch]
            columns = [np.array([rng.permutation(a) if start+r else a for r in range(len(out))]) for a in arrays]
            for i in range(p):
                for j in range(i):
                    a,b = columns[i],columns[j]
                    if i in cuts and j in cuts:
                        val = _polychoric(a,b,cuts[i],cuts[j],start==0)
                        kind = 'テトラコリック' if len(cuts[i])==len(cuts[j])==3 else 'ポリコリック'
                    elif i in cuts or j in cuts:
                        val = _polyserial(b,a,cuts[i]) if i in cuts else _polyserial(a,b,cuts[j])
                        kind = 'ポリシリアル'
                    else:
                        val = (a*b).mean(axis=1)
                        kind = 'Spearman' if method=='spearman' else 'Pearson'
                    out[:,i,j] = out[:,j,i] = val
                    kinds[i,j] = kinds[j,i] = kind
        self.results = {'matrix':pd.DataFrame(matrices[0],index=data.columns,columns=data.columns),
                        'types':pd.DataFrame(kinds,index=data.columns,columns=data.columns),
                        'scores':pd.DataFrame(scores,index=data.index)}
        if repetitions:
            self.results['reference'] = np.percentile(np.linalg.eigvalsh(matrices[1:])[:,::-1],95,axis=0)
        return AnalysisOutput(self.results)
