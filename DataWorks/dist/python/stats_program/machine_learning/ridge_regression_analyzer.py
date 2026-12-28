import math

from sklearn.linear_model import Ridge

from stats_program.linear_regression_ML_analyzer import LinearRegressionMLAnalyzer


class RidgeRegressionAnalyzer(LinearRegressionMLAnalyzer):
    def __init__(self, dataset, test_size=0.2, random_state=None, *, alpha=1.0):
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        try:
            self.alpha = float(alpha)
        except (TypeError, ValueError, OverflowError):
            self.alpha = math.nan
        if isinstance(alpha, bool) or not math.isfinite(self.alpha) or self.alpha <= 0:
            raise ValueError('正則化の強さ α は0より大きい数値を指定してください。')

    def _create_model(self) -> Ridge:
        return Ridge(alpha=self.alpha)
