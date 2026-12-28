"""Proportional odds model using the same predictor design as OLS and binary logit."""
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.stats import chi2
from statsmodels.miscmodels.ordinal_model import OrderedModel
from statsmodels.discrete.discrete_model import Logit
from statsmodels.tools.sm_exceptions import PerfectSeparationError

from stats_program.analysis_output import AnalysisOutput
from stats_program.ols_analyzer import OLSDesign, _RegressionAnalyzer


@dataclass
class OrdinalLogitModel:
    fitted: object
    design: OLSDesign
    columns: list
    levels: list
    means: np.ndarray
    scales: np.ndarray

    def predict(self, frame):
        x = self.design.prediction_matrix(frame, self.columns)[:, 1:]
        probs = np.asarray(self.fitted.predict((x-self.means)/self.scales))
        if not np.isfinite(probs).all() or not np.allclose(probs.sum(axis=1), 1):
            raise ValueError('予測確率を計算できません。入力値を確認してください。')
        return pd.DataFrame(probs, index=frame.index, columns=self.levels)


class OrdinalLogitAnalyzer(_RegressionAnalyzer):
    def analyze(self):
        y, design, x, _, _ = self._fit_design(self.y)
        levels = sorted(int(v) for v in y.unique())
        k, n, p = len(levels), len(y), x.shape[1]
        if not 3 <= k <= 20:
            raise ValueError('順序ロジスティック回帰には欠損除外後に3〜20段階が必要です。2段階の場合は二値ロジスティック回帰を使用してください。')
        if not p or n <= p+k-1:
            raise ValueError('説明変数または段階数に対して有効なデータが不足しています。')
        if n*(k+3) > 900000:
            raise ValueError('段階別の確率表が大きすぎます。分析対象行または段階数を減らしてください。')
        codes = pd.Categorical(y, categories=levels, ordered=True).codes.astype(int)
        means = x.mean().to_numpy()
        scales = x.std(ddof=0).to_numpy()
        z = (x.to_numpy()-means)/scales
        model = OrderedModel(codes, z, distr='logit')
        try:
            fit = model.fit(method='bfgs', disp=False, maxiter=300, gtol=1e-7)
            if not fit.mle_retvals['converged'] or not np.isfinite(fit.bse).all() or not np.isfinite(fit.llf):
                raise ValueError('推定が収束しません。回答の偏りや完全分離を確認してください。')
        except np.linalg.LinAlgError as exc:
            raise ValueError('係数を推定できません。説明変数の重複や分離を確認してください。') from exc
        beta = fit.params[:p]/scales
        se = fit.bse[:p]/scales
        # Convert log increments to actual cut points, then undo centering.
        cuts = model.transform_threshold_params(fit.params)[1:-1] + means @ beta
        counts = np.bincount(codes)
        null = counts @ np.log(counts/n)
        lr = 2*(fit.llf-null)
        self.add_result('モデル適合度', {'分析件数': n, '段階数': k, '対数尤度（閾値のみ）': null,
            '対数尤度': fit.llf, 'AIC': -2*fit.llf+2*(p+k-1), 'BIC': -2*fit.llf+np.log(n)*(p+k-1),
            'McFaddenの疑似R²': 1-fit.llf/null, '尤度比χ²': lr, '自由度': p, '尤度比検定のp値': chi2.sf(lr,p)})
        with np.errstate(over='ignore'):
            self.add_result('回帰係数とオッズ比', pd.DataFrame({'項目': x.columns,
                '係数B': beta, '標準誤差': se, 'z': beta/se, 'p値': fit.pvalues[:p],
                'オッズ比': np.exp(beta), 'OR 95%下限': np.exp(beta-1.959964*se),
                'OR 95%上限': np.exp(beta+1.959964*se)}))
        self.add_result('閾値（カットポイント）', pd.DataFrame({
            '境界': [f'{a} / {b}' for a,b in zip(levels, levels[1:])], '閾値': cuts}))
        self.model = OrdinalLogitModel(fit, design, list(x.columns), levels, means, scales)
        probs = self.model.predict(self.X.loc[y.index])
        if np.all(probs.to_numpy().argmax(axis=1) == codes):
            raise ValueError('目的変数が完全に分離しています。説明変数を見直してください。')
        self.add_result('段階別の実測割合と平均予測確率', pd.DataFrame({'段階': levels, '件数': counts,
            '実測割合': counts/n, '平均予測確率': probs.mean().to_numpy()}))
        self.add_result('各行の予測確率', pd.DataFrame({'CSV行番号': y.index+2, '実測': y.to_numpy(),
            '予測': probs.idxmax(axis=1).to_numpy(), **{f'P({v})': probs[v].to_numpy() for v in levels}}))
        self._diagnose(codes, z, beta)
        return AnalysisOutput(self.results)

    def _diagnose(self, codes, z, beta):
        # Separate binary fits are descriptive diagnostics, not independent tests.
        matrix = np.column_stack([np.ones(len(z)), z])
        rows = {'項目': self.model.columns, '共通係数': beta}
        self.failed = []
        for i, level in enumerate(self.model.levels[:-1]):
            key = f'Y > {level}'
            binary = Logit((codes > i).astype(int), matrix)
            binary.raise_on_perfect_prediction = True
            try:
                with np.errstate(over='ignore', divide='ignore', invalid='ignore'):
                    fit = binary.fit(disp=False, maxiter=100, warn_convergence=False)
                if not fit.mle_retvals['converged'] or not np.isfinite(fit.bse).all():
                    raise np.linalg.LinAlgError()
                rows[key] = fit.params[1:]/self.model.scales
            except (PerfectSeparationError, np.linalg.LinAlgError):
                self.failed.append(key)
                rows[key] = np.nan
        self.add_result('比例オッズ仮定の診断（境界別の係数）', pd.DataFrame(rows))
