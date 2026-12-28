import pandas as pd
from sklearn.linear_model import LinearRegression
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_regression_ML_analyzer import BaseRegressionMLAnalyzer

class LinearRegressionMLAnalyzer(BaseRegressionMLAnalyzer):
    def __init__(self, dataset: StatisticalDataset, test_size:float = 0.2, random_state:int | None = None) -> None:
        """
        LinearRegressionMLAnalyzerクラスの初期化メソッド。
        Args:
            dataset (StatisticalDataset): 分析対象のデータセット。
            test_size (float): テストデータに含めるデータの割合。
            random_state (int|None): 推定器のランダム性を制御する。
        """
        super().__init__(dataset, test_size=test_size, random_state=random_state)
        self.standardize = True


    def _create_model(self) -> LinearRegression:
        # モデルの学習 (学習データのみを使用)
        return LinearRegression()

    def training_correlation(self):
        design = self.results['training_design']
        target = self.results['training_target']
        return pd.concat([design, target], axis=1).corr()

    def training_pca(self, *, standardize=False):
        """Project the fitted training design for a diagnostic plot on demand."""
        from sklearn.decomposition import PCA
        from sklearn.preprocessing import StandardScaler

        values = self.results['training_design'].to_numpy()
        if standardize:
            values = StandardScaler().fit_transform(values)
        pca = PCA(n_components=2)
        scores = pca.fit_transform(values)
        return scores, pca.explained_variance_ratio_

