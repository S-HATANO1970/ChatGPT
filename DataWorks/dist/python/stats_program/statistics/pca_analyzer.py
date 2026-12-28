"""Principal component analysis on standardized quantitative observations."""
import numpy as np
import pandas as pd

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class PCAAnalyzer(BaseAnalyzer):
    def analyze(self, *, matrix_method='pearson', ordinal=()) -> AnalysisOutput:
        """Return the spectrum, loadings, coefficients and row-aligned scores."""
        data = self.X
        if not 2 <= data.shape[1] <= 20 or data.select_dtypes(include='number', exclude='complex').shape != data.shape:
            raise ValueError('主成分分析には量的変数を2〜20個選択してください。')
        data = data.replace([np.inf, -np.inf], np.nan).dropna()
        if len(data) < 2:
            raise ValueError('欠損除外後に有効な行が2件以上必要です。')
        constant = data.columns[data.nunique() < 2].tolist()
        if constant:
            raise ValueError('定数変数を外してください。' + '、'.join(constant))

        matrix = None
        if matrix_method!='pearson':
            from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer
            analysis = ScaleMatrixAnalyzer(self.dataset).analyze(method=matrix_method, ordinal=ordinal).results
            data, matrix = analysis['scores'], analysis['matrix']
        standardized = self._standardize(data)
        try:
            if matrix is None:
                _, singular, directions = np.linalg.svd(standardized, full_matrices=False)
            else:
                values, vectors = np.linalg.eigh(matrix)
                if values.min() < -1e-7:
                    raise ValueError('推定相関行列が半正定値ではありません。項目を見直すか順位相関を選択してください。')
                singular = np.sqrt(np.maximum(0,values[::-1])*(len(data)-1))
                directions = vectors[:,::-1].T
        except np.linalg.LinAlgError as exc:
            raise ValueError('主成分を計算できませんでした。変数を見直してください。') from exc

        tolerance = np.finfo(float).eps * max(standardized.shape) * singular[0]
        rank = int(np.count_nonzero(singular > tolerance))
        if matrix is None:
            rank = min(len(data)-1,rank)
        else:
            rank = int(np.count_nonzero(values>1e-10))
        eigenvalues = np.zeros(data.shape[1])
        eigenvalues[:rank] = (singular[:rank] / np.sqrt(len(data) - 1))**2
        contribution = eigenvalues / eigenvalues.sum()
        cumulative = contribution.cumsum()
        cumulative[rank - 1:] = 1

        # Choose each sign using the coefficient with largest absolute value.
        directions = directions[:rank].T
        anchors = directions[np.argmax(np.abs(directions), axis=0), np.arange(rank)]
        directions *= np.where(anchors < 0, -1, 1)
        components = pd.RangeIndex(1, rank + 1)
        self.results = {
            'rank': rank,
            'spectrum': pd.DataFrame({'eigenvalue': eigenvalues, 'contribution': contribution,
                                      'cumulative': cumulative}, index=pd.RangeIndex(1, len(eigenvalues) + 1)),
            'loadings': pd.DataFrame(directions * np.sqrt(eigenvalues[:rank]), index=data.columns, columns=components),
            'coefficients': pd.DataFrame(directions, index=data.columns, columns=components),
            'scores': pd.DataFrame(standardized @ directions, index=data.index, columns=components),
        }
        if matrix is not None:
            self.results['matrix'] = matrix
        return AnalysisOutput(self.results)

    @staticmethod
    def _standardize(data):
        # Rescale first so centering does not overflow for large finite inputs.
        values = data.to_numpy(dtype=float, copy=True)
        values /= np.max(np.abs(values), axis=0)
        values -= values.mean(axis=0)
        norms = np.linalg.norm(values, axis=0)
        if np.any(norms == 0):
            raise ValueError('値の差が小さすぎて標準化できない変数があります。')
        return values / norms * np.sqrt(len(data) - 1)
