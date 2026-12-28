"""Two-stage SEM with unrestricted marginal thresholds and ordinal delta scaling."""
import numpy as np
import pandas as pd
from scipy.optimize import least_squares
from scipy.special import ndtri
from scipy.stats import chi2
from stats_program.cfa_analyzer import _correlation_covariance, _adjusted_statistic
from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer
from stats_program.statistical_dataset import StatisticalDataset


class Moments:
    def __init__(self, data, ordinal, estimator, units):
        self.n, p = data.shape
        self.estimator = estimator
        self.ord = np.array([i for i,v in enumerate(data) if v in ordinal],dtype=int)
        cont = [i for i,v in enumerate(data) if v not in ordinal]
        self.pairs = pairs = np.tril_indices(p,-1)
        self.index = tuple(np.r_[axis,np.array(cont,dtype=int)] for axis in pairs)
        if self.n*len(self.index[0])>12_000_000:
            raise ValueError('重みと標準誤差の計算量が大きすぎます。行数または変数数を減らしてください。')
        self.thresholds = []
        for i in self.ord:
            name = data.columns[i]
            levels, counts = np.unique(data[name],return_counts=True)
            if not 2<=len(levels)<=10:
                raise ValueError(f'「{name}」の順序尺度は完全ケースで2〜10段階にしてください。')
            for level,cut in zip(levels,ndtri(counts.cumsum()[:-1]/self.n)):
                self.thresholds.append([name,level,cut])
        if ordinal:
            method = 'polychoric' if not cont else 'mixed'
            analyzer = ScaleMatrixAnalyzer(StatisticalDataset(data,x=list(data)))
            R = analyzer.analyze(method=method,ordinal=ordinal).results['matrix'].to_numpy()
        else:
            R = data.corr().to_numpy()
        if not np.isfinite(R).all() or np.linalg.eigvalsh(R)[0]<=1e-9:
            raise ValueError('推定相関行列が正定値ではありません。項目の重複や少数カテゴリを確認してください。')
        self.R = R
        # Convert correlation influence functions to mixed covariance moments.
        # Ordinal latent responses have unit variance. Continuous SDs are estimated.
        phi = _correlation_covariance(data,ordinal,R,pairs,return_influence=True)
        if phi is None or not np.isfinite(phi).all():
            raise ValueError('相関の境界値または推定情報不足のため重み・標準誤差を求められません。')
        scale = np.ones(p)
        variance = {}
        for i in cont:
            col = data.iloc[:,i].to_numpy(float)
            scale[i] = col.std()/units[i]
            variance[i] = ((col-col.mean())/col.std())**2-1
        self.S = R*np.outer(scale,scale)
        for h,(i,j) in enumerate(zip(*pairs)):
            phi[h] += .5*R[i,j]*(variance.get(i,0)+variance.get(j,0))
            phi[h] *= scale[i]*scale[j]
        if cont:
            phi = np.vstack([phi]+[variance[i]*scale[i]**2 for i in cont])
        self.gamma = phi@phi.T/self.n
        diag = self.gamma.diagonal()
        if not np.isfinite(diag).all() or (diag<=1e-12).any():
            raise ValueError('標本統計量の推定分散が不足しています。2値の量的変数は順序尺度に設定してください。')
        # Use the original units for ULS. DWLS is invariant to these scale factors.
        self.root = 1/np.sqrt(diag) if estimator=='dwls' else np.outer(units,units)[self.index]
        self.weighted = self.gamma*np.outer(self.root,self.root)


class LeastSquares:
    def __init__(self, model, moments):
        self.model, self.mom = model, moments
        diag = {i:k for i,j,cov,_,k,*_ in model.spec if cov and i==j}
        self.dep = np.array([diag[i] for i in moments.ord],dtype=int)
        self.free = np.setdiff1d(np.arange(len(model.start)),self.dep)
        self.positive = np.isin(self.free,list(diag.values()))

    def expand(self,t):
        # Solve diag(A Psi A') = 1 simultaneously for ordinal residual variances.
        m,o = self.model,self.mom.ord
        x = np.zeros_like(m.start)
        x[self.free] = t
        if len(o):
            _,_,A,V = m.matrices(x)
            x[self.dep] = np.linalg.solve(A[np.ix_(o,o)]**2,1-V[o,o])
        return x

    def fit(self,initial=None):
        m,h = self.model,self.mom
        def residual(t):
            V = m.matrices(self.expand(t))[3]
            return (V[h.index]-h.S[h.index])*h.root
        t = (m.start if initial is None else initial)[self.free]
        if len(t):
            opt = least_squares(residual,t,bounds=(np.where(self.positive,1e-8,-np.inf),np.inf),
                                ftol=1e-12,xtol=1e-12,gtol=1e-10,max_nfev=600)
            if not opt.success or opt.optimality>1e-4*max(1,opt.cost):
                raise ValueError('最小二乗法が収束しません。変数の単位や制約を確認してください。')
            t = opt.x
        x = self.expand(t)
        P = m.matrices(x)[1]
        if np.linalg.eigvalsh(P)[0]<=1e-7:
            raise ValueError('残差分散が負・境界値または残差共分散行列が非正定値です。モデルを確認してください。')
        return x, residual(t)

    def inference(self,x,res):
        m,h = self.model,self.mom
        o = h.ord
        _,_,A,V = m.matrices(x)
        # Derivatives before and after imposing the unit variance constraints.
        def derivative(i,j,cov):
            H = np.outer(A[:m.p,i],A[:m.p,j] if cov else V[j,:m.p])
            return H if cov and i==j else H+H.T
        D = np.zeros((len(x),m.p,m.p))
        for i,j,cov,_,k,r,_ in m.spec:
            if k is not None:
                D[k] += r*derivative(i,j,cov)
        T = np.eye(len(x))[:,self.free]
        if len(o):
            inv = np.linalg.inv(A[np.ix_(o,o)]**2)
            T[self.dep] = -inv@D[self.free][:,o,o].T
        J = h.root[:,None]*(D[:,*h.index].T@T)
        if J.shape[1] and (np.linalg.matrix_rank(J)<len(self.free) or np.linalg.cond(J)>1e10):
            raise ValueError('ヤコビ行列が特異です。識別できないパスや等値制約を確認してください。')
        Q = np.linalg.qr(J,mode='complete')[0][:,len(self.free):]
        influence = T@np.linalg.pinv(J)
        vc = influence@h.weighted@influence.T/h.n
        rows = []
        if m.df:
            for i,b in enumerate(m.names):
                for j,a in enumerate(m.names):
                    for cov in (True,False):
                        if (cov and i<=j) or (not cov and (m.reach[j,i] or a not in m.nodes or b not in m.nodes)):
                            continue
                        if any(c==cov and ((u,v)==(i,j) or cov and (u,v)==(j,i)) for u,v,c,*_ in m.spec):
                            continue
                        H = derivative(i,j,cov)
                        if len(o):
                            H -= np.tensordot(inv@H[o,o],D[self.dep],axes=1)
                        z = Q@(Q.T@(H[h.index]*h.root))
                        var = z@h.weighted@z
                        if var>1e-10:
                            rows.append([a,'↔' if cov else '→',b,h.n*(z@res)**2/var])
        mi = pd.DataFrame(rows,columns=['起点','関係','終点','MI']).nlargest(20,'MI') if rows else pd.DataFrame()
        return vc,mi.reset_index(drop=True),self.metrics(V[:m.p,:m.p],res,Q)

    def metrics(self,C,res,Q):
        m,h = self.model,self.mom
        df,n = m.df,h.n
        df0 = len(h.pairs[0])
        stat = _adjusted_statistic(n*(res@res),Q.T@h.weighted@Q) if df else None
        null = h.root[:df0]*h.S[h.pairs]
        base = _adjusted_statistic(n*(null@null),h.weighted[:df0,:df0])
        excess = max(0,stat-df) if stat is not None else None
        baseline = base-df0 if base is not None else 0
        R = (h.S-C)/np.sqrt(np.outer(h.S.diagonal(),h.S.diagonal()))
        return {'推定法':h.estimator.upper(),'自由度':df,'目的関数':res@res,'補正χ²':stat,
                'p値':chi2.sf(stat,df) if stat is not None else None,
                'CFI':1-excess/max(excess,baseline) if excess is not None and baseline>0 else None,
                'TLI':1-(stat-df)*df0/(df*baseline) if stat is not None and baseline>0 else None,
                'RMSEA':np.sqrt(excess/(n*df)) if excess is not None else None,
                'SRMR':np.sqrt(np.mean(R[np.tril_indices(m.p)]**2))}

