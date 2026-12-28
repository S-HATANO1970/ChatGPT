"""Poisson RC likelihood with free factors; identify scores by SVD after fitting."""
import numpy as np
from scipy.optimize import minimize
from scipy.linalg import helmert


def center(a):
    return a - a.mean(0, keepdims=True)


def interaction(a):
    return center(center(a).T).T


def fit_rc(n, rank, starts, seed, max_iter, tolerance, warm=None):
    r, c = n.shape
    rng = np.random.default_rng(seed)
    base = np.log(n.sum(1, keepdims=True)*n.sum(0)/n.sum())
    p, s, qt = np.linalg.svd(interaction(np.log(n + .5)), full_matrices=False)
    split = r+c+r*rank

    def unpack(x):
        u = center(x[r+c:split].reshape(r, rank))
        v = center(x[split:].reshape(c, rank))
        eta = base + x[:r, None] + x[None, r:r+c] + u @ v.T
        return eta, u, v

    def objective(x):
        eta, u, v = unpack(x)
        # Linear extension beyond any feasible fitted cell count avoids overflow.
        cap = np.log(n.sum()) + 3
        mu = np.exp(np.minimum(eta, cap))
        diff = mu - n
        loss = np.sum(mu*(1+np.maximum(eta-cap, 0)) - n*eta)
        grad = np.concatenate([diff.sum(1), diff.sum(0), center(diff @ v).ravel(),
                               center(diff.T @ u).ravel()])
        return loss/n.sum(), grad/n.sum()

    trials, candidates = [], []
    total = n.sum()
    # Compare per-record gradient and relative likelihood change independently.
    threshold = max(tolerance, 1e-7)
    for i in range(starts):
        u = p[:, :rank]*np.sqrt(s[:rank])
        v = qt[:rank].T*np.sqrt(s[:rank])
        offsets = np.zeros(r+c)
        origin = '特異値分解'
        if i == 0 and warm is not None:
            # Reconstruct RC(1) and initialize the added axis from its residuals.
            eta = np.log(warm)
            a, b, t = np.linalg.svd(interaction(eta), full_matrices=False)
            u[:, 0], v[:, 0] = a[:, 0]*np.sqrt(b[0]), t[0]*np.sqrt(b[0])
            rest = eta-base
            offsets = np.r_[rest.mean(1), rest.mean(0)-rest.mean()]
            a, b, t = np.linalg.svd(interaction(n-warm), full_matrices=False)
            u[:, 1], v[:, 1] = a[:, 0]*.3, t[0]*.3
            origin = 'RC(1)推定値'
        elif i == 1:
            origin = '別の特異方向'
            # Try the next singular direction in place of the weakest retained one.
            u[:, -1] = p[:, rank]*np.sqrt(s[rank])
            v[:, -1] = qt[rank]*np.sqrt(s[rank])
        elif i > 1 and not (i == 2 and warm is not None):
            origin = '乱数'
            u = rng.normal(0, .5, u.shape)
            v = rng.normal(0, .5, v.shape)
        x = np.concatenate([offsets, u.ravel(), v.ravel()])
        previous = objective(x)[0]
        change = None

        def record(intermediate_result):
            nonlocal previous, change
            change = abs(previous-intermediate_result.fun)*total
            previous = intermediate_result.fun

        opt = minimize(objective, x, jac=True, method='L-BFGS-B', callback=record,
                       options=dict(maxiter=max_iter, ftol=np.finfo(float).eps,
                                    gtol=tolerance/10, maxls=50, maxfun=max(15000, max_iter*10)))
        grad = np.max(abs(opt.jac))
        stable = change is not None and change <= tolerance*max(total, abs(opt.fun)*total)
        finite = np.isfinite(opt.fun) and np.isfinite(grad) and np.isfinite(opt.x).all()
        if not finite:
            reason = '計算値が有限範囲外'
        elif not opt.success:
            reason = '反復上限' if opt.nit >= max_iter else '評価回数上限' if opt.status == 1 else '探索停止'
        elif grad > threshold:
            reason = '勾配が許容値を超過'
        elif grad > tolerance and not stable:
            reason = '対数尤度が不安定'
        else:
            reason = '勾配収束' if grad <= tolerance else '勾配・対数尤度が安定'
            candidates.append((i, opt))
        trials.append(dict(start=i+1, origin=origin, iterations=opt.nit, gradient=grad,
                           likelihood_change=change, reason=reason, selected=False,
                           converged=bool(candidates and candidates[-1][0] == i)))
    if not candidates:
        return None, trials
    index, best = min(candidates, key=lambda item: item[1].fun)
    trials[index]['selected'] = True
    eta, _, _ = unpack(best.x)
    mu = np.exp(eta)
    # Work in the contrast subspaces so even null axes stay centered.
    left, right = helmert(r), helmert(c)
    u, s, vt = np.linalg.svd(left @ eta @ right.T, full_matrices=False)
    u, s, v = left.T @ u[:, :rank], s[:rank], right.T @ vt[:rank].T
    signs = np.where(u[np.argmax(abs(u), axis=0), np.arange(rank)] < 0, -1, 1)
    return (mu, u*signs, s, v*signs, best.nit, [x.fun*total for _, x in candidates]), trials
