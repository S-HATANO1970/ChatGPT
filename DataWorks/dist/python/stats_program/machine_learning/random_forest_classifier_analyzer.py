from typing import Literal
from sklearn.ensemble import RandomForestClassifier
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer

class RandomForestClassifierAnalyzer(BaseClassifierAnalyzer[RandomForestClassifier]):
    max_features: float | Literal["sqrt", "log2"] | None = "sqrt"
    def __init__(self, dataset: StatisticalDataset, test_size:float = 0.2, random_state: int|None = None, n_estimators: int = 100, max_depth: int|None = None, max_features: float | Literal["sqrt", "log2"] | None = "sqrt") -> None:
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.max_depth = max_depth
        self.n_estimators = n_estimators
        self.max_features = max_features

    def _create_model(self) -> RandomForestClassifier:
        return RandomForestClassifier(
            random_state=self.random_state,
            n_estimators=self.n_estimators,
            max_depth=self.max_depth,
            max_features=self.max_features,
            n_jobs=1,
        )
