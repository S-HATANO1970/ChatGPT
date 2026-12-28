from abc import ABC, abstractmethod
from typing import Any, Dict
import numpy as np
import pandas as pd
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.analysis_output import AnalysisOutput

class BaseAnalyzer(ABC):
    y : pd.Series
    X : pd.DataFrame
    Yname : str | None
    Xnames : list[str] | None
    results: Dict[str, Any]
    def __init__(self, dataset: StatisticalDataset, has_explanatory_variables: bool = True):
        """
        BaseAnalyzerクラスの初期化メソッド。
        Args:
            dataset (StatisticalDataset): 分析対象のデータセット。
            has_explanatory_variables (bool): 説明変数があるかどうか。
        """
        self.results = {}
        self.dataset:StatisticalDataset = dataset
        self.has_explanatory_variables = has_explanatory_variables
        self.y, self.X = dataset.data_cleaning(has_explanatory_variables)
        self.Xnames = dataset.explanatory_names
        self.Yname = dataset.response_name        
    
    @abstractmethod
    def analyze(self) -> AnalysisOutput:
        """分析を実行し、結果を返す"""
        pass

    def add_result(self, name: str, result: pd.DataFrame | pd.Series | dict | list | tuple | np.ndarray | Any) -> Dict[str, pd.DataFrame | pd.Series | np.ndarray | Any]:
        """結果を追加する"""
        self.results[name] = result
        return self.results
