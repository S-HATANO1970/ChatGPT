from sklearn.tree import DecisionTreeRegressor
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer

class DecisionTreeRegressorAnalyzer(BaseRegressionMLAnalyzer):
    def __init__(self, dataset: StatisticalDataset, test_size: float = 0.2, random_state: int | None = None, max_depth: int | None = None) -> None:
        """
        DecisionTreeAnalyzerクラスの初期化メソッド。
        Args:
            dataset (StatisticalDataset): 分析対象のデータセット。
            test_size (float): テストデータに含めるデータの割合。
            random_state (int|None): 推定器のランダム性を制御する。
            max_depth (int|None): 木の最大深さ。Noneの場合、すべての葉が純粋になるまでノードが展開される。
        """
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.max_depth = max_depth

    def _create_model(self) -> DecisionTreeRegressor:
        # モデルの学習 (学習データのみを使用)
        return DecisionTreeRegressor(
            random_state=self.random_state,
            max_depth=self.max_depth
        )
        