from sklearn.neighbors import KNeighborsRegressor

from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer


class _CheckedKNeighborsRegressor(KNeighborsRegressor):
    def fit(self, X, y):
        if self.n_neighbors > len(y):
            raise ValueError(f'近傍数 k は各分割の学習件数（今回は{len(y)}件）以下にしてください。')
        return super().fit(X, y)


class KNNRegressorAnalyzer(BaseRegressionMLAnalyzer):
    """前処理後のユークリッド距離が近い k 件の目的変数を平均する。"""

    def __init__(self, dataset, test_size=0.2, random_state=None, *, n_neighbors=5):
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        if isinstance(n_neighbors, str) and n_neighbors.strip().isdecimal():
            n_neighbors = int(n_neighbors)
        if type(n_neighbors) is not int or n_neighbors < 1:
            raise ValueError('近傍数 k は1以上の整数を指定してください。')
        self.n_neighbors = n_neighbors

    def _create_model(self):
        return _CheckedKNeighborsRegressor(n_neighbors=self.n_neighbors, algorithm='kd_tree')
