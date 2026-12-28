"""Recursive Gaussian covariance SEM. Edges: source, destination, op, constraint."""
import re
import numpy as np
import pandas as pd
from scipy.optimize import minimize, brentq
from scipy.stats import chi2, norm, ncx2
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput


def _pd(a):
    return np.linalg.eigvalsh(a)[0] > 1e-10


class _Model:
    def __init__(self, names, groups, paths, sd, loadings):
        factors = list(dict.fromkeys(g for g in groups if g))
        if len(groups) != len(names) or len(factors)>6 or set(names)&set(factors):
            raise ValueError('因子名の重複または割り当てを確認してください（最大6因子）。')
        self.names = names + factors
        self.p, self.m = p, m = len(names), len(self.names)
        self.nodes = [v for v,g in zip(names,groups) if not g]+factors
        edges = []
        units = list(sd)
        for f in factors:
            items = [v for v,g in zip(names,groups) if g==f]
            if len(items)<3:
                raise ValueError(f'{f} に3項目以上割り当ててください。')
            units.append(sd[names.index(items[0])])
            edges.extend([f,v,'=~','1' if i==0 else loadings.get(v,'')] for i,v in enumerate(items))
        adj = np.zeros((m,m))
        self.edges = edges + paths + [[v,v,'~~',''] for v in self.names]
        self.spec = []
        labels, seen, start = {}, set(), []
        for a,b,op,c in self.edges:
            if a not in self.names or b not in self.names or op not in ('~','=~','~~'):
                raise ValueError('パスに未選択の変数があります。')
            i,j = self.names.index(b), self.names.index(a)
            cov = op=='~~'
            key = (min(i,j),max(i,j),'cov') if cov else (i,j,'path')
            if key in seen or (op=='~' and (a not in self.nodes or b not in self.nodes)):
                raise ValueError('パスが重複しているか、測定項目に構造パスが指定されています。')
            seen.add(key)
            if not cov:
                adj[i,j] = 1
            scale = units[i]*units[j] if cov else units[i]/units[j]
            init = (.55 if i==j else 0.) if cov else (.7 if op=='=~' else 0.)
            c = str(c).strip()
            fixed = None
            if c and not re.fullmatch('[A-Za-z][A-Za-z0-9_]*',c):
                try:
                    fixed = float(c)/scale
                    if not np.isfinite(fixed):
                        raise ValueError
                except ValueError:
                    raise ValueError('制約には数値または英字で始まるラベルを入力してください。')
            idx = None
            ratio = 1.
            if fixed is None:
                if c and c in labels:
                    idx,base = labels[c]
                    ratio = base/scale
                else:
                    idx = len(start)
                    start.append(init)
                    if c:
                        labels[c] = idx,scale
            self.spec.append((i,j,cov,scale,idx,ratio,fixed))
        self.reach = np.linalg.matrix_power(np.eye(m)+adj,m)>0
        if np.any(np.diag(np.linalg.matrix_power(np.eye(m)+adj,m))>1):
            raise ValueError('循環パスは指定できません。')
        self.df = p*(p+1)//2-len(start)
        if self.df<0:
            raise ValueError('自由度が負です。パスを減らしてください。')
        self.start = np.array(start)
        self.sd = sd

    def matrices(self,x):
        B,P = np.zeros((2,self.m,self.m))
        for i,j,cov,_,k,r,f in self.spec:
            v = f if k is None else x[k]*r
            if cov:
                P[i,j] = P[j,i] = v
            else:
                B[i,j] = v
        A = np.linalg.inv(np.eye(self.m)-B)
        return B,P,A,A@P@A.T

    def fit(self,S,initial=None):
        p = self.p
        def objective(x):
            B,P,A,V = self.matrices(x)
            C = V[:p,:p]
            if not _pd(C):
                return 1e12,np.zeros_like(x)
            W = np.linalg.inv(C)
            G = A[:p].T@(W-W@S@W)
            GB,GP = 2*G@V[:p],G@A[:p]
            grad = np.zeros_like(x)
            for i,j,cov,_,k,r,_ in self.spec:
                if k is not None:
                    grad[k] += r*(GP[i,j]*(1+(i!=j)) if cov else GB[i,j])
            return np.linalg.slogdet(C)[1]+np.trace(W@S),grad
        bounds = [(None,None)]*len(self.start)
        for i,j,cov,_,k,_,_ in self.spec:
            if cov and i==j:
                bounds[k] = (1e-7,None)
        opt = minimize(objective,self.start if initial is None else initial,jac=True,
                       method='L-BFGS-B',bounds=bounds,
                       options=dict(maxiter=1200,ftol=1e-13,gtol=1e-8,maxls=60))
        if not opt.success or max(abs(opt.jac))>1e-4:
            raise ValueError('収束しませんでした。負の誤差分散や制約、モデル構造を確認してください。')
        B,P,A,V = self.matrices(opt.x)
        if min(np.diag(P))<1e-6 or not _pd(P):
            raise ValueError('誤差分散が境界値か、残差共分散行列が正定値ではありません。')
        return opt.x,max(0.,opt.fun-np.linalg.slogdet(S)[1]-p)

    def inference(self,x,S,n):
        B,P,A,V = self.matrices(x)
        p = self.p
        C = V[:p,:p]
        W = np.linalg.inv(C)
        def derivative(i,j,cov):
            v = np.outer(A[:p,i], A[:p,j] if cov else V[j,:p])
            return v if i==j and cov else v+v.T
        D = np.zeros((len(x),p,p))
        for i,j,cov,_,k,r,_ in self.spec:
            if k is not None:
                D[k] += r*derivative(i,j,cov)
        WD = W@D
        info = n/2*np.einsum('kij,lji->kl',WD,WD)
        if np.linalg.matrix_rank(info)<len(x) or np.linalg.cond(info)>1e12:
            raise ValueError('情報行列が特異です。識別できないパスや強い共線性を確認してください。')
        vc = np.linalg.inv(info)
        # Efficient score for freeing one omitted parameter, projecting out nuisance scores.
        rows = []
        for i,b in enumerate(self.names):
            for j,a in enumerate(self.names):
                for cov in (True,False):
                    if (cov and i<=j) or (not cov and (self.reach[j,i] or a not in self.nodes or b not in self.nodes)):
                        continue
                    if any(c==cov and ((u,v)==(i,j) or cov and (u,v)==(j,i)) for u,v,c,*_ in self.spec):
                        continue
                    H = W@derivative(i,j,cov)
                    cross = n/2*np.einsum('kij,ji->k',WD,H)
                    eff = n/2*np.trace(H@H)-cross@vc@cross
                    if eff>1e-7*n:
                        score = n/2*np.trace(H@W@(S-C))
                        rows.append([a,'↔' if cov else '→',b,score**2/eff])
        return vc,pd.DataFrame(rows,columns=['起点','関係','終点','MI']).sort_values('MI',ascending=False).head(20).reset_index(drop=True)


def _metrics(S,C,n,df,F,k,sd):
    p = len(S)
    stat = n*F
    df0 = p*(p-1)/2
    base = -n*np.linalg.slogdet(S)[1]-df0
    excess = max(stat-df,0)
    ll2 = n*(p*(1+np.log(2*np.pi))+np.linalg.slogdet(S)[1]+2*np.log(sd).sum()+F)
    E = np.linalg.solve(C,S)
    gfi = 1-np.trace((E-np.eye(p))@(E-np.eye(p)))/np.trace(E@E)
    def limit(q):
        if ncx2.cdf(stat,df,0)<=q:
            return 0.
        hi = stat+100*np.sqrt(stat+1)+100
        return np.sqrt(brentq(lambda t:ncx2.cdf(stat,df,t)-q,0,hi)/(n*df))
    return {'自由度':df,'χ²':stat,'p値':chi2.sf(stat,df) if df else None,
            'CFI':1-excess/max(excess,base) if df and max(excess,base)>0 else None,
            'TLI':1-(stat-df)*df0/(df*base) if df and base>0 else None,
            'RMSEA':np.sqrt(excess/(n*df)) if df else None,
            '90%下限':limit(.95) if df else None,'90%上限':limit(.05) if df else None,
            'SRMR':np.sqrt(np.mean((S-C)[np.tril_indices(p)]**2)),
            'GFI':gfi,'AGFI':1-p*(p+1)*(1-gfi)/(2*df) if df else None,
            'AIC':ll2+2*k,'BIC':ll2+k*np.log(n)}


class SEMAnalyzer(BaseAnalyzer):
    def analyze(self, assignments, paths, bootstrap=0, seed=42, compare=None, loadings=None, ordinal=(), estimator='auto'):
        self.warnings = []
        X = self.X.to_numpy(dtype=float)
        n,p = X.shape
        sd = X.std(axis=0)
        if n<=p or not np.all(np.isfinite(sd)) or min(sd)<=0:
            raise ValueError('有効行数は変数数より多く、各変数に分散が必要です。')
        names = list(self.X.columns)
        if isinstance(ordinal,str) or not set(ordinal).issubset(names):
            raise ValueError('順序尺度には分析対象の列名を指定してください。')
        ordinal = set(ordinal)
        if estimator=='auto':
            estimator = 'dwls' if ordinal else 'ml'
        if estimator not in ('ml','uls','dwls') or ordinal and estimator=='ml':
            raise ValueError('順序尺度を含む場合はULSまたはDWLSを指定してください。')
        ls = estimator!='ml'
        if ls:
            from stats_program.sem_least_squares import Moments, LeastSquares
            for name in ordinal:
                sd[names.index(name)] = 1.
            moments = Moments(self.X,ordinal,estimator,sd)
            S = moments.S
        else:
            S = np.corrcoef(X.T)
        if not _pd(S):
            raise ValueError('標本共分散行列が正定値ではありません。重複列を確認してください。')
        model = self.model = _Model(names,assignments,paths,sd,loadings or {})
        if ls:
            solver = LeastSquares(model,moments)
            x,res = solver.fit()
            vc,mi,fit = solver.inference(x,res)
            if model.df and fit['補正χ²'] is None:
                self.warnings.append('推定情報不足により補正χ²を計算できません。')
        else:
            x,F = model.fit(S)
            vc,mi = model.inference(x,S,n)
        B,P,A,V = model.matrices(x)
        C = V[:p,:p]
        if not ls:
            fit = _metrics(S,C,n,model.df,F,len(x),sd)
        if not model.df:
            self.warnings.append('自由度が0のため、モデル全体の適合度を検定できません。')
        if model.m-p>1:
            corr = V[p:,p:]/np.sqrt(np.outer(V.diagonal()[p:],V.diagonal()[p:]))
            if np.max(abs(corr-np.eye(len(corr))))>.95:
                self.warnings.append('潜在変数間の相関の絶対値が0.95を超えています。')
        result = self.results = {'モデル適合度':pd.DataFrame([fit])}
        if ls and moments.thresholds:
            result['順序尺度の閾値'] = pd.DataFrame(moments.thresholds,columns=['変数','境界の下側カテゴリ','閾値'])
            result['推定相関行列'] = pd.DataFrame(moments.R,index=names,columns=names)
        units = list(sd)+[sd[assignments.index(f)] for f in model.names[p:]]
        pairs = [(i,j) for j,a in enumerate(model.names) for i,b in enumerate(model.names)
                 if a in model.nodes and b in model.nodes and i!=j and model.reach[i,j]]
        def effects(t):
            beta,_,total,_ = model.matrices(t)
            return np.array([[beta[i,j],total[i,j]-beta[i,j],total[i,j]] for i,j in pairs])
        draws = []
        if not isinstance(bootstrap,int) or bootstrap not in range(0,5001) or 0<bootstrap<100:
            raise ValueError('反復数は0または100〜5000で指定してください。')
        if bootstrap:
            rng = np.random.default_rng(seed)
            for _ in range(bootstrap):
                idx = rng.integers(n,size=n)
                try:
                    if ls:
                        sample = self.X.iloc[idx].reset_index(drop=True)
                        if any(sample[v].nunique()!=self.X[v].nunique() for v in ordinal):
                            continue
                        boot = Moments(sample,ordinal,estimator,sd)
                        t,_ = LeastSquares(model,boot).fit(x)
                    else:
                        s = np.cov((X[idx]/sd).T,bias=True)
                        if not _pd(s):
                            continue
                        t,_ = model.fit(s,x)
                    draws.append((t,effects(t)))
                except (ValueError,np.linalg.LinAlgError):
                    continue
            self.warnings.append(f'ブートストラップ成功 {len(draws)}/{bootstrap} 回（シード {seed}）。成功率90%未満では区間を表示しません。')
            if len(draws)<.9*bootstrap:
                draws = []
        def interval(values):
            return list(np.percentile(values,[2.5,97.5])) if draws else [None,None]
        rows = {'~':[],'=~':[],'~~':[]}
        self.plot_edges = []
        for (a,b,op,c),(i,j,cov,scale,k,r,f) in zip(model.edges,model.spec):
            value = P[i,j] if cov else B[i,j]
            est = value*scale
            std = value/np.sqrt(V[i,i]*V[j,j]) if cov else value*np.sqrt(V[j,j]/V[i,i])
            se = np.sqrt(vc[k,k])*r*scale if k is not None and vc[k,k]>0 else None
            z = est/se if se else None
            rows[op].append([a,b,c,est,std,se,z,2*norm.sf(abs(z)) if se else None,
                             est-1.96*se if se else None,est+1.96*se if se else None]+
                            (interval([t[k]*r*scale for t,_ in draws]) if se else [None,None]))
            if i!=j:
                self.plot_edges.append((a,b,cov,std))
        bootcols = ['Bootstrap下限','Bootstrap上限']
        for op,title in [('~','構造パス'),('=~','測定モデル'),('~~','分散・共分散')]:
            if rows[op]:
                frame = pd.DataFrame(rows[op],columns=['起点','終点','制約','推定値','標準化','標準誤差','z','p値','95%下限','95%上限']+bootcols)
                result[title] = frame if draws else frame.drop(columns=bootcols)
        if pairs:
            rows = []
            for h,((i,j),values) in enumerate(zip(pairs,effects(x))):
                scale = units[i]/units[j]
                for l,label in enumerate(['直接','間接','総合']):
                    rows.append([model.names[j],model.names[i],label,values[l]*scale,values[l]*np.sqrt(V[j,j]/V[i,i])]+
                                interval([e[h,l]*scale for _,e in draws]))
            frame = pd.DataFrame(rows,columns=['起点','終点','効果','推定値','標準化']+bootcols)
            result['効果の分解'] = frame if draws else frame.drop(columns=bootcols)
        r2 = [(v,1-P[i,i]/V[i,i]) for i,v in enumerate(model.names) if np.any(B[i])]
        if r2:
            result['決定係数'] = pd.DataFrame(r2,columns=['変数','R²'])
        if compare is not None:
            if not isinstance(compare,int) or not 0<=compare<len(paths) or paths[compare][3]:
                raise ValueError('比較には制約のないパスを選択してください。')
            sub = _Model(names,assignments,paths[:compare]+paths[compare+1:],sd,loadings or {})
            if ls:
                reduced = LeastSquares(sub,moments)
                y,res0 = reduced.fit()
                _,_,other = reduced.inference(y,res0)
                k = model.spec[model.edges.index(paths[compare])][4]
                if vc[k,k]>0:
                    wald = x[k]**2/vc[k,k]
                    other.update({'Wald χ²':wald,'Δdf':1,'Wald p値':chi2.sf(wald,1)})
            else:
                y,f = sub.fit(S)
                sub.inference(y,S,n)
                other = _metrics(S,sub.matrices(y)[3][:p,:p],n,sub.df,f,len(y),sd)
                diff = n*(f-F)
                if diff < -1e-5:
                    raise ValueError('比較モデルの尤度が逆転しました。収束を確認してください。')
                other.update({'Δχ²':max(0,diff),'Δdf':1,'差のp値':chi2.sf(max(0,diff),1)})
            result['モデル比較'] = pd.DataFrame([fit,other],index=['指定モデル', '除外：'+' '.join(paths[compare][:3])])
        result['残差共分散（観測－モデル）'] = pd.DataFrame((S-C)*np.outer(sd,sd),index=names,columns=names)
        if model.df and len(mi):
            result['修正指標（上位20件）'] = mi
            self.warnings.append('MIは未指定の関係を1本追加するスコア検定の近似統計量です。理論的妥当性を確認してください。')
        return AnalysisOutput(result)
