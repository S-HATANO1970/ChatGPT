import numpy as np
import pandas as pd
from scipy.stats import chi2_contingency, norm
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput

class CrosstabAnalyzer(BaseAnalyzer):
    def __init__(self, dataset: StatisticalDataset):
        """
        CrosstabAnalyzerクラスの初期化メソッド。
        Args:
            dataset (StatisticalDataset): 分析対象のデータセット。
        """
        super().__init__(dataset)
        self.cross_table = pd.crosstab(
            StatisticalDataset.get_one_explanatory(self.X),
            self.y
        )

    def analyze(self) -> AnalysisOutput:
        """
        統計的なクロス集計分析を実行し、結果をAnalysisOutputとして返すメソッド。
        Returns:
            AnalysisOutput: 分析結果を含むOutputterオブジェクト。
        """
        chi2, p, dof, expected = chi2_contingency(
            self.cross_table,
            correction=False
        )
        self.expected_counts = expected
        std_residuals = (self.cross_table - expected) / np.sqrt(np.asarray(expected))

        row_sums = np.asarray(self.cross_table.sum(axis=1).values).reshape(-1, 1)
        column_sums = np.asarray(self.cross_table.sum(axis=0).values).reshape(1, -1)

        adj_residuals = std_residuals / np.sqrt(
            (1 - row_sums / self.cross_table.values.sum()) *
            (1 - column_sums / self.cross_table.values.sum())
        )
        
        res_p_values = 2 * (1 - norm.cdf(np.abs(adj_residuals)))
        res_p_values_df = pd.DataFrame(res_p_values, index=self.cross_table.index, columns=self.cross_table.columns)
        
        n = self.cross_table.values.sum()
        cramer_v = np.sqrt(chi2 / (n * (min(self.cross_table.shape) - 1)))
        cramer_key = "cramerV"
        cramer_v_dict = {cramer_key:cramer_v}

        self.add_result("cross_table", self.cross_table)
        self.add_result("row_ratio", self.cross_table.div(self.cross_table.sum(axis=1), axis=0))
        self.add_result("column_ratio", self.cross_table.div(self.cross_table.sum(axis=0), axis=1))
        self.add_result("chi_squared", {"chi2": chi2, "p_value": p, "degrees_of_freedom": dof})
        self.add_result("std_residuals",std_residuals)
        self.add_result("adj_residuals", adj_residuals)
        self.add_result("residual_p_value", res_p_values_df)
        self.add_result("cramer_v", cramer_v_dict)

        return AnalysisOutput(self.results)

    def ordinal_association(self):
        from scipy.stats import kendalltau, somersd
        from statsmodels.stats.contingency_tables import Table
        counts = self.cross_table.to_numpy()
        concordant = discordant = 0
        previous = np.zeros(counts.shape[1], dtype=np.int64)
        for row in counts:
            prefix = previous.cumsum()
            concordant += row @ (prefix - previous)
            discordant += row @ (prefix[-1] - prefix)
            previous += row
        x = self.X.iloc[:, 0]
        trend = Table(counts, shift_zeros=False).test_ordinal_association()
        return {'Goodman–Kruskal γ': (concordant-discordant)/(concordant+discordant),
                'Kendall τ-b': kendalltau(x, self.y).statistic,
                'Kendall τ-c': kendalltau(x, self.y, variant='c').statistic,
                'Somers D（行→列）': somersd(counts).statistic,
                'Somers D（列→行）': somersd(counts.T).statistic,
                '線形傾向検定 z': trend.zscore, '線形傾向検定 p値（両側）': trend.pvalue}
