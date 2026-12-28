"""Train gradient-boosted trees with the shared supervised analysis pipelines."""
from sklearn.ensemble import GradientBoostingClassifier, GradientBoostingRegressor

from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer
from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer
from stats_program.statistical_dataset import StatisticalDataset


class GradientBoostingRegressorAnalyzer(BaseRegressionMLAnalyzer):
    def __init__(self, dataset: StatisticalDataset, test_size: float = 0.2,
                 random_state: int | None = None, max_depth: int = 3,
                 n_estimators: int = 100, learning_rate: float = 0.1) -> None:
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.max_depth = max_depth
        self.n_estimators = n_estimators
        self.learning_rate = learning_rate

    def _create_model(self) -> GradientBoostingRegressor:
        return GradientBoostingRegressor(
            max_depth=self.max_depth, n_estimators=self.n_estimators,
            learning_rate=self.learning_rate, random_state=self.random_state,
        )


class GradientBoostingClassifierAnalyzer(BaseClassifierAnalyzer[GradientBoostingClassifier]):
    def __init__(self, dataset: StatisticalDataset, test_size: float = 0.2,
                 random_state: int | None = None, max_depth: int = 3,
                 n_estimators: int = 100, learning_rate: float = 0.1) -> None:
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.max_depth = max_depth
        self.n_estimators = n_estimators
        self.learning_rate = learning_rate

    def _create_model(self) -> GradientBoostingClassifier:
        return GradientBoostingClassifier(
            max_depth=self.max_depth, n_estimators=self.n_estimators,
            learning_rate=self.learning_rate, random_state=self.random_state,
        )
