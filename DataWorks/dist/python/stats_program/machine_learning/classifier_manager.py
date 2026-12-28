from pathlib import Path
from typing import Union, Literal

from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_classifier_analyzer import BaseClassifierAnalyzer
from stats_program.base_classifier_visualizer import BaseClassifierVisualizer
from stats_program.svm_classifier_analyzer import SVMClassifierAnalyzer
from stats_program.svm_classifier_visualizer import SVMClassifierVisualizer

from stats_program.random_forest_classifier_analyzer import RandomForestClassifierAnalyzer
from stats_program.random_forest_classifier_visualizer import RandomForestClassifierVisualizer

from stats_program.decision_tree_classifier_analyzer import DecisionTreeClassifierAnalyzer
from stats_program.decision_tree_classifier_visualizer import DecisionTreeClassifierVisualizer

from stats_program.logistic_regression_classifier_analyzer import LogisticRegressionClassifierAnalyzer
from stats_program.logistic_regression_classifier_visualizer import LogisticRegressionClassifierVisualizer

class ClassifierManager:
    analyzer:BaseClassifierAnalyzer
    visualizer:BaseClassifierVisualizer
    def __init__(self, dataset: StatisticalDataset, method: str = "s"):
        self.dataset = dataset
        self.method = method
        self._initialize_pipeline()

    def _initialize_pipeline(self):
        method = self.method.lower()
        if method == 's':
            self.analyzer = SVMClassifierAnalyzer(self.dataset)
            self.visualizer = SVMClassifierVisualizer(self.analyzer)
        elif method == 'r':
            self.analyzer = RandomForestClassifierAnalyzer(self.dataset)
            self.visualizer = RandomForestClassifierVisualizer(self.analyzer)
        elif method == 'd':
            self.analyzer = DecisionTreeClassifierAnalyzer(self.dataset)
            self.visualizer = DecisionTreeClassifierVisualizer(self.analyzer)
        elif method == 'l':
            self.analyzer = LogisticRegressionClassifierAnalyzer(self.dataset)
            self.visualizer = LogisticRegressionClassifierVisualizer(self.analyzer)
        else:
            raise ValueError(f"Unknown method: {self.method}")

    def set_analyze(self, test_size: float|None = None, random_state: int|None = None, scale=True, n_estimators: int = 100, max_depth: int|None = None, max_features: Union[float, Literal["sqrt", "log2"]] = "sqrt"):
        self.analysis_output = self.analyzer.analyze(test_size = test_size, random_state=random_state, scale=scale, n_estimators=n_estimators, max_depth=max_depth, max_features=max_features)

    def summarize(self, graph_enabled: bool = True, single_figure: bool =True, save: bool = False, save_dir: str = "result/"):
        if not hasattr(self, "analysis_output") :
            raise RuntimeError("Analysis has not been performed yet. Please call set_analyze() before summarizing.")            
        self.analysis_output.print_results()
        if graph_enabled:
            graph_output = self.visualizer.visualize(single_figure=single_figure)
            graph_output.show_graphs()
            if save:
                graph_output.save_graphs(save_dir)

        if save:
            Path(save_dir).mkdir(parents=True, exist_ok=True)
            self.analysis_output.save_results(save_dir)
