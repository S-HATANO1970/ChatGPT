from sklearn.tree import DecisionTreeClassifier
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer

class DecisionTreeClassifierAnalyzer(BaseClassifierAnalyzer[DecisionTreeClassifier]):
    def __init__(self, dataset: StatisticalDataset, test_size:float = 0.2, random_state: int|None = None, max_depth: int|None = None) -> None:
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.max_depth = max_depth

    def _create_model(self) -> DecisionTreeClassifier:
        return DecisionTreeClassifier(random_state=self.random_state, max_depth=self.max_depth)
