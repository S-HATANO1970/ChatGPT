import pandas as pd
import numpy as np
from typing import Any, Dict

class AnalysisOutput:
    def __init__(self, results: Dict[str, Any]) -> None:
        """
        AnalysisOutputクラスの初期化
        Args:
            results (Dict[str, Any]): 分析結果を格納する辞書。キーは結果の名前、値は結果のデータ。 
        """
        self.results: Dict[str, Any] = results

    def print_results(self) -> None:
        """すべての結果を画面出力"""
        for name, result in self.results.items():
            print(f"=== {name} ===")
            if (isinstance(result, pd.DataFrame) or isinstance(result, pd.Series)):
                if(result.shape[0] > 100):
                    print(result.head(100))
                else:
                    print(result)
            elif isinstance(result, dict):
                for key, value in result.items():
                    print(f"{key}: {value}")
            else:
                print(result)

        
    def save_results(self, output_dir:str) -> None:
        """
        結果データをファイルとして保存
        Args:
            output_dir (str): 保存先のディレクトリ
        """
        for name, result in self.results.items():
            if isinstance(result, pd.DataFrame) or isinstance(result, pd.Series):
                result.to_csv(f"{output_dir}/{name}.csv", index=True)
            elif isinstance(result, dict):
                with open(f"{output_dir}/{name}.csv", 'w') as file:
                    for key, value in result.items():
                        file.write(f"{key},{value}\n")
            elif isinstance(result, (list, tuple, np.ndarray)):
                # NumPy配列やリストもSeriesに変換して保存
                pd.Series(result).to_csv(f"{output_dir}/{name}.csv", index=True)


