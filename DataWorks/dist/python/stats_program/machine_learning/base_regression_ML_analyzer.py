"""Train and evaluate scikit-learn regressors on separate data."""
from abc import abstractmethod

import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from stats_program.split_plan import holdout
from sklearn.pipeline import Pipeline

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.ml_preprocessing import build_preprocessor, feature_names, resolve_feature_options
from stats_program.statistical_dataset import StatisticalDataset


class BaseRegressionMLAnalyzer(BaseAnalyzer):
    def __init__(self, dataset: StatisticalDataset, test_size: float = 0.2,
                 random_state: int | None = None) -> None:
        predictors = dataset.explanatory_names
        if not dataset.response_name or not predictors or dataset.response_name in predictors or len(set(predictors)) != len(predictors):
            raise ValueError('目的変数と、重複しない説明変数を1つ以上指定してください。')
        super().__init__(dataset)
        self.test_size = test_size
        self.random_state = random_state
        self.standardize = False
        self.model = None

    def _prepare_data(self, categorical):
        """Use complete cases and keep original row indices through the split."""
        X, y = self.X.copy(), self.y.astype(float)
        numeric = [name for name in self.Xnames if name not in categorical]
        X[numeric] = X[numeric].astype(float)
        valid = np.isfinite(y) & np.isfinite(X[numeric]).all(axis=1)
        X, y = X.loc[valid], y.loc[valid]
        return holdout(X, y, self, False)

    @abstractmethod
    def _create_model(self):
        """Create the unfitted estimator for this regression method."""

    def analyze(self, standardize=None, test_size=None, max_depth=None, n_estimators=None,
                max_features=None, random_state=None, *, categorical=None, degrees=None, ordinal_modes=None) -> AnalysisOutput:
        """Fit preprocessing and the estimator on training rows, then evaluate both splits.

        By default the predictor dtypes determine which columns are categorical.
        Pass categorical names explicitly to treat numeric codes as categories.
        The fitted pipeline in the output accepts new rows with the original columns.
        """
        settings = dict(standardize=standardize, test_size=test_size, max_depth=max_depth,
                        n_estimators=n_estimators, max_features=max_features, random_state=random_state)
        for name, value in settings.items():
            if value is not None and hasattr(self, name):
                setattr(self, name, value)

        categorical, powers = resolve_feature_options(self.X, categorical, degrees)
        Xtrain, Xtest, ytrain, ytest = self._prepare_data(categorical)

        preprocessor = build_preprocessor(self.Xnames, categorical, self.standardize, powers, ordinal_modes)
        model = self._create_model()
        pipeline = Pipeline([('preprocessor', preprocessor), ('model', model)])
        pipeline.fit(Xtrain, ytrain)

        train_prediction = pipeline.predict(Xtrain)
        test_prediction = pipeline.predict(Xtest)
        metrics = pd.DataFrame([
            self._evaluate(ytrain, train_prediction),
            self._evaluate(ytest, test_prediction),
        ], index=['train', 'test'])
        names = feature_names(preprocessor, powers)
        training_design = pd.DataFrame(preprocessor.transform(Xtrain), index=Xtrain.index, columns=names)
        test_results = pd.DataFrame({'observed': ytest, 'predicted': test_prediction,
                                     'residual': ytest - test_prediction})
        constant_test_target = ytest.nunique() < 2

        # Keep the CUI summary keys and the fitted estimator available to existing callers.
        self.model = model
        self.X_test_origin, self.y_test, self.y_test_pred = Xtest, ytest, test_prediction
        self.summary = {
            'Train R2': metrics.loc['train', 'R²'], 'Test R2': metrics.loc['test', 'R²'],
            'Train RMSE': metrics.loc['train', 'RMSE'], 'Test RMSE': metrics.loc['test', 'RMSE'],
            'Train MAE': metrics.loc['train', 'MAE'], 'Test MAE': metrics.loc['test', 'MAE'],
        }
        residual = test_results.set_axis(['y_test', 'y_pred', 'residual'], axis=1)
        self.results = {
            'Residual': pd.concat([Xtest, residual], axis=1).reset_index(drop=True),
            'regression_summary': self.summary,
            'pipeline': pipeline,
            'training_data': Xtrain,
            'training_design': training_design,
            'training_target': ytrain,
            'test_results': test_results,
            'metrics': metrics,
            'diagnostics': {
                'unseen_test_categories': [name for name in categorical if not set(Xtest[name]).issubset(Xtrain[name])],
                'many_features': training_design.shape[1] >= len(Xtrain),
                'constant_test_target': constant_test_target,
            },
        }
        return AnalysisOutput(self.results)

    @staticmethod
    def _evaluate(observed, predicted):
        return {'R²': r2_score(observed, predicted),
                'RMSE': np.sqrt(mean_squared_error(observed, predicted)),
                'MAE': mean_absolute_error(observed, predicted)}
