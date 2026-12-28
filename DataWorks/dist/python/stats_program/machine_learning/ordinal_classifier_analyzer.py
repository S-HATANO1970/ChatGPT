"""Ordinal classification with holdout evaluation on ordered category positions."""
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.base import BaseEstimator, ClassifierMixin, clone
from sklearn.metrics import cohen_kappa_score
from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer
from stats_program.analysis_output import AnalysisOutput


def _ordered_model(codes, X, link):
    # Keep statsmodels optional for the cumulative binary classifiers.
    from statsmodels.miscmodels.ordinal_model import OrderedModel
    from scipy.special import expit

    class AnalyticOrderedModel(OrderedModel):
        def score(self, params):
            low, high = self._bounds(params)
            bounds = np.stack((low, high))
            if link == 'logit':
                density = expit(bounds) * expit(-bounds)
            else:  # standard normal
                density = np.exp(-0.5 * bounds**2) / np.sqrt(2 * np.pi)
            # Match OrderedModel.loglikeobs, including its probability floor.
            left, right = density / (self.prob(low, high) + 1e-20)
            beta = self.exog.T @ (left - right)
            # Each interior cut is the upper bound of one class and the
            # lower bound of the next. Infinite endpoints have zero density.
            cuts = (np.bincount(self.endog, weights=right, minlength=self.k_levels)[:-1]
                    - np.bincount(self.endog, weights=left, minlength=self.k_levels)[1:])
            # First cut is free. Each log-gap shifts all subsequent cuts.
            transformed = np.cumsum(cuts[::-1])[::-1].copy()
            transformed[1:] *= np.exp(params[self.k_vars + 1:])
            return np.concatenate((beta, transformed))

    return AnalyticOrderedModel(codes, X, distr=link)


class OrderedClassifier(ClassifierMixin, BaseEstimator):
    def __init__(self, estimator=None, link=None):
        self.estimator = estimator
        self.link = link

    def fit(self, X, y):
        self.classes_, codes = np.unique(y, return_inverse=True)
        self.n_features_in_ = X.shape[1]
        if self.link:
            from scipy.linalg import qr
            # Remove redundant columns, including implicit constants in full one-hot blocks.
            centered = X-X.mean(axis=0)
            rank = np.linalg.matrix_rank(centered)
            if not 1 <= rank <= 20 or len(y) <= rank+len(self.classes_)-1:
                raise ValueError('順序回帰には独立な説明列が1〜20列と、推定パラメータ数を超える学習件数が必要です。')
            self.keep_ = qr(centered, mode='economic', pivoting=True)[2][:rank]
            model = _ordered_model(codes, X[:, self.keep_], self.link)
            # ML predictions and coefficient summaries need no covariance matrix.
            self.fit_ = model.fit(method='bfgs', disp=False, maxiter=300, skip_hessian=True)
            if not self.fit_.mle_retvals['converged'] or not np.isfinite(self.fit_.params).all():
                raise ValueError('順序回帰が収束しません。標準化や説明変数の見直しをお試しください。')
        else:
            self.models_ = [clone(self.estimator).fit(X, codes > j) for j in range(len(self.classes_)-1)]
        return self

    def predict_proba(self, X):
        if self.link:
            probs = np.asarray(self.fit_.predict(X[:, self.keep_]))
        else:
            above = np.column_stack([m.predict_proba(X)[:, 1] for m in self.models_])
            # Project each crossing survival curve onto the nonincreasing cone.
            from scipy.optimize import isotonic_regression
            for i in np.flatnonzero((np.diff(above, axis=1)>0).any(axis=1)):
                above[i] = isotonic_regression(above[i], increasing=False).x
            probs = -np.diff(above, axis=1, prepend=1., append=0.)
        if not np.isfinite(probs).all() or not np.allclose(probs.sum(axis=1), 1):
            raise ValueError('予測確率を計算できません。説明変数を確認してください。')
        return probs

    def predict(self, X):
        return self.classes_[self.predict_proba(X).argmax(axis=1)]


class OrdinalClassifierAnalyzer(BaseClassifierAnalyzer):
    def __init__(self, dataset, estimator, link, **kwargs):
        super().__init__(dataset, **kwargs)
        self.estimator = estimator
        self.link = link

    def _create_model(self):
        return OrderedClassifier(self.estimator, self.link)

    ordered_target = True

    @staticmethod
    def evaluate(y, probs, levels, predicted=None):
        actual = np.searchsorted(levels, np.asarray(y))
        # SVC.predict can differ from the most probable class.
        pred = probs.argmax(axis=1) if predicted is None else np.searchsorted(levels, predicted)
        delta = pred-actual
        thresholds = np.arange(len(levels)-1)
        diff = probs.cumsum(axis=1)[:, :-1] - (actual[:, None] <= thresholds)
        metrics = {'正解率': np.mean(delta==0), '±1段階以内正解率': np.mean(abs(delta)<=1),
                   'MAE（段階）': np.mean(abs(delta)), 'RMSE（段階）': np.sqrt(np.mean(delta**2)),
                   '線形重み付きκ': cohen_kappa_score(actual,pred,labels=np.arange(len(levels)),weights='linear'),
                   '二乗重み付きκ': cohen_kappa_score(actual,pred,labels=np.arange(len(levels)),weights='quadratic'),
                   'Spearman順位相関': spearmanr(actual,pred).statistic if np.ptp(pred) else np.nan,
                   'RPS（正規化）': np.mean(diff**2),
                   '過大評価率': np.mean(delta>0), '過小評価率': np.mean(delta<0)}
        return metrics, delta

    @classmethod
    def evaluate_nominal(cls, analyzer, test):
        numbers = pd.to_numeric(analyzer.clf.classes_)
        levels = np.union1d(numbers, pd.to_numeric(test['observed']))
        positions = np.searchsorted(levels, numbers)
        metrics = {}
        for name, design, actual, predicted in [
            ('学習', analyzer.X_train, analyzer.y_train, analyzer.clf.predict(analyzer.X_train.to_numpy())),
            ('テスト', analyzer.X_test, test['observed'], test['predicted']),
        ]:
            probs = np.zeros((len(design),len(levels)))
            probs[:, positions] = analyzer.clf.predict_proba(design.to_numpy())
            metrics[name], delta = cls.evaluate(pd.to_numeric(actual), probs, levels, pd.to_numeric(predicted))
        return pd.DataFrame(metrics), delta, levels

    def analyze(self, **kwargs):
        r = super().analyze(**kwargs).results
        levels = self.clf.classes_
        rows = {}
        for label, design, y in [('学習',self.X_train,self.y_train), ('テスト',self.X_test,self.y_test)]:
            probs = self.clf.predict_proba(design.to_numpy())
            rows[label], delta = self.evaluate(y, probs, levels)
        r['metrics'] = pd.DataFrame(rows)
        r['test_results']['段階誤差（予測−実測）'] = delta
        for level, values in zip(levels, probs.T):
            r['test_results'][f'P({int(level)})'] = values
        r['test_results'].sort_index(inplace=True)
        return AnalysisOutput(r)
