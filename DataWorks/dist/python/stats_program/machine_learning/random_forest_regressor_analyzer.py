from typing import Literal
from sklearn.ensemble import RandomForestRegressor
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer

class RandomForestRegressorAnalyzer(BaseRegressionMLAnalyzer):
    def __init__(self, dataset: StatisticalDataset, test_size: float = 0.2, n_estimators: int = 100, max_depth: int | None = None, max_features: float | Literal["sqrt", "log2"] | None = "sqrt", random_state: int | None = None) -> None:
        """
        RandomForestAnalyzerクラスの初期化メソッド。
        Args:
            dataset (StatisticalDataset): 分析対象のデータセット。
            test_size (float): テストデータに含めるデータの割合。
            n_estimators (int): 森の中の木の数。
            max_depth (int|None): 木の最大深さ。Noneの場合、すべての葉が純粋になるまでノードが展開される。
            max_features (float|Literal["sqrt", "log2"]): 各分割で考慮する特徴量の数。
            random_state (int|None): 推定器のランダム性を制御する。
        """
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.n_estimators = n_estimators
        self.max_depth = max_depth
        self.max_features = max_features

    def _create_model(self) -> RandomForestRegressor:
        # モデルの学習 (学習データのみを使用)
        return RandomForestRegressor(
            n_estimators=self.n_estimators,
            max_depth=self.max_depth,
            max_features=self.max_features,
            random_state=self.random_state,
            n_jobs=1,
        )
