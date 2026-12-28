"""Generalized linear models with the shared regression design."""
import numpy as np
import pandas as pd

from stats_program.analysis_output import AnalysisOutput
from stats_program.ols_analyzer import _RegressionAnalyzer


class GLMAnalyzer(_RegressionAnalyzer):
    labels = {'gaussian': '正規（恒等リンク）', 'binomial': '二項（ロジットリンク）',
              'poisson': 'ポアソン（対数リンク）', 'gamma': 'ガンマ（対数リンク）'}

    def analyze(self, *, family='gaussian', event=None):
        from statsmodels.genmod import families
        from statsmodels.genmod.generalized_linear_model import GLM

        families_by_name = dict(gaussian=families.Gaussian(), binomial=families.Binomial(),
                                poisson=families.Poisson(), gamma=families.Gamma(link=families.links.Log()))
        if family not in families_by_name:
            raise ValueError('GLMの分布を選択してください。')
        y, design, _, matrix, _ = self._fit_design(self.y)
        if family == 'binomial':
            if y.nunique() != 2 or event not in y.unique():
                raise ValueError('欠損除外後にイベントを含む2種類の値が必要です。')
            y = (y == event).astype(float)
        else:
            y = y.astype(float)
            if family == 'poisson' and ((y < 0) | (y != np.floor(y))).any():
                raise ValueError('ポアソン分布の目的変数は0以上の整数にしてください。')
            if family == 'gamma' and (y <= 0).any():
                raise ValueError('ガンマ分布の目的変数は正の値にしてください。')
        if y.nunique() < 2 or not np.isfinite(y).all():
            raise ValueError('目的変数には異なる有限の値が必要です。')
        try:
            fit = GLM(y, matrix, family=families_by_name[family]).fit(maxiter=100)
        except (ValueError, np.linalg.LinAlgError, FloatingPointError) as exc:
            raise ValueError('GLMを推定できません。値の範囲や説明変数を確認してください。') from exc
        if (not fit.converged or not np.isfinite(fit.bse).all() or
                not np.isfinite([fit.llf, fit.deviance]).all() or
                np.allclose(fit.fittedvalues, y, atol=0, rtol=1e-12) or
                (family == 'binomial' and ((fit.fittedvalues >= .5) == y).all())):
            raise ValueError('完全分離や完全適合、未収束のため推定できません。説明変数を見直してください。')
        ci = fit.conf_int()
        coef = pd.DataFrame({'係数B': fit.params, '標準誤差': fit.bse, 'z値': fit.tvalues,
                             'p値': fit.pvalues, '95%下限': ci[0], '95%上限': ci[1]})
        if family != 'gaussian':
            ratio = 'オッズ比' if family == 'binomial' else '平均の比'
            with np.errstate(over='ignore'):
                coef[[ratio, ratio+' 95%下限', ratio+' 95%上限']] = np.exp(coef[['係数B','95%下限','95%上限']])
        self.results = dict(model=fit, design=design, coefficients=coef, observed=y,
                            fitted_values=fit.fittedvalues, residuals=fit.resid_deviance)
        return AnalysisOutput(self.results)
