from stats_program.knn_regressor_analyzer import KNNRegressorAnalyzer
from stats_program.knn_regressor_visualizer import KNNRegressorVisualizer
from stats_program.ridge_regression_analyzer import RidgeRegressionAnalyzer
from stats_program.ridge_regression_visualizer import RidgeRegressionVisualizer
from pathlib import Path
from typing import Union, Literal

from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer
from stats_program.base_visualizer import BaseVisualizer
from stats_program.random_forest_regressor_analyzer import RandomForestRegressorAnalyzer
from stats_program.random_forest_regressor_visualizer import RandomForestRegressorVisualizer

from stats_program.decision_tree_regressor_analyzer import DecisionTreeRegressorAnalyzer
from stats_program.decision_tree_regressor_visualizer import DecisionTreeRegressorVisualizer

from stats_program.linear_regression_ML_analyzer import LinearRegressionMLAnalyzer
from stats_program.linear_regression_ML_visualizer import LinearRegressionMLVisualizer

class RegressorManager:
    analyzer:BaseRegressionMLAnalyzer
    visualizer:BaseVisualizer
    def __init__(self, dataset: StatisticalDataset, method: str = "l"):
        self.dataset = dataset
        self.method = method
        self._initialize_pipeline()

    def _initialize_pipeline(self):
        method = self.method.lower()
        if method == 'r':
            self.analyzer = RandomForestRegressorAnalyzer(self.dataset)
            self.visualizer = RandomForestRegressorVisualizer(self.analyzer)
        elif method == 'd':
            self.analyzer = DecisionTreeRegressorAnalyzer(self.dataset)
            self.visualizer = DecisionTreeRegressorVisualizer(self.analyzer)
        elif method == 'knn':
            self.analyzer = KNNRegressorAnalyzer(self.dataset)
            self.visualizer = KNNRegressorVisualizer(self.analyzer)
        elif method == 'ridge':
            self.analyzer = RidgeRegressionAnalyzer(self.dataset)
            self.visualizer = RidgeRegressionVisualizer(self.analyzer)
        elif method == 'l':
            self.analyzer = LinearRegressionMLAnalyzer(self.dataset)
            self.visualizer = LinearRegressionMLVisualizer(self.analyzer)
        else:
            raise ValueError(f"Unknown method: {self.method}")

    def set_analyze(self, standardize:bool = True, test_size: float|None = 0.2, random_state: int|None = None, n_estimators: int = 100, max_depth: int|None = None, max_features: Union[float, Literal["sqrt", "log2"]] = "sqrt"):
        self.analysis_output = self.analyzer.analyze(standardize=standardize, test_size = test_size, random_state=random_state, n_estimators=n_estimators, max_depth=max_depth, max_features=max_features)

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
