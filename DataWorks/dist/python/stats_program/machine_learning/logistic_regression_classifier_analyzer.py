from sklearn.linear_model import LogisticRegression
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer

class LogisticRegressionClassifierAnalyzer(BaseClassifierAnalyzer[LogisticRegression]):
    def __init__(self, dataset: StatisticalDataset, test_size:float = 0.2, random_state: int|None = None) -> None:
        super().__init__(dataset, test_size=test_size, random_state=random_state)
    
    def _create_model(self) -> LogisticRegression:
        return LogisticRegression(random_state=self.random_state,max_iter=2000)
