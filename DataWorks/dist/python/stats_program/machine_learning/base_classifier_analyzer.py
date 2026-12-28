"""Train and evaluate classifiers with preprocessing learned on training data."""
from abc import abstractmethod
from math import ceil
from typing import Generic, TypeVar

import numpy as np
import pandas as pd
from sklearn.base import ClassifierMixin, clone
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from stats_program.split_plan import holdout
from sklearn.pipeline import Pipeline

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.ml_preprocessing import build_preprocessor, feature_names, resolve_feature_options
from stats_program.statistical_dataset import StatisticalDataset

TClassifierModel = TypeVar('TClassifierModel', bound=ClassifierMixin)


def predict_classes(pipeline: Pipeline, frame: pd.DataFrame):
    """Return the predicted labels and the probability for each class in model order."""
    labels = pd.Series(pipeline.predict(frame), index=frame.index)
    probabilities = pd.DataFrame(pipeline.predict_proba(frame), index=frame.index, columns=pipeline.classes_)
    return labels, probabilities


class BaseClassifierAnalyzer(BaseAnalyzer, Generic[TClassifierModel]):
    def __init__(self, dataset: StatisticalDataset, test_size: float = 0.2,
                 random_state: int | None = None) -> None:
        predictors = dataset.explanatory_names
        if not dataset.response_name or not predictors or dataset.response_name in predictors or len(set(predictors)) != len(predictors):
            raise ValueError('目的変数と、重複しない説明変数を1つ以上指定してください。')
        super().__init__(dataset)
        self.test_size = test_size
        self.random_state = random_state
        self.scale = True
        self.clf: TClassifierModel | None = None
        self.model_name = ''
        self.num_groups = self.y.nunique()
        self.has_missing_class = False
        self.pca_model = None
        self.X_pca = None

    def _prepare_data(self, categorical):
        """Keep complete cases and use the response for stratified splitting."""
        X, y = self.X.copy(), self.y
        numeric = [name for name in self.Xnames if name not in categorical]
        X[numeric] = X[numeric].astype(float)
        valid = np.isfinite(X[numeric]).all(axis=1)
        if pd.api.types.is_numeric_dtype(y):
            valid &= np.isfinite(y)
        X, y = X.loc[valid], y.loc[valid]
        return holdout(X, y, self, True)

    @abstractmethod
    def _create_model(self) -> TClassifierModel:
        """Create the unfitted estimator for this method."""

    def analyze(self, test_size=None, random_state=None, scale=True, n_estimators=None,
                max_depth=None, max_features=None, *, categorical=None, degrees=None, ordinal_modes=None) -> AnalysisOutput:
        """Fit a classifier and evaluate it on holdout rows in their original order."""
        settings = dict(test_size=test_size, random_state=random_state, scale=scale,
                        n_estimators=n_estimators, max_depth=max_depth, max_features=max_features)
        for name, value in settings.items():
            if value is not None and hasattr(self, name):
                setattr(self, name, value)

        categorical, powers = resolve_feature_options(self.X, categorical, degrees)
        Xtrain, Xtest, ytrain, ytest = self._prepare_data(categorical)
        preprocessor = build_preprocessor(self.Xnames, categorical, self.scale, powers, ordinal_modes)
        classifier = self._create_model()
        pipeline = Pipeline([('preprocessor', preprocessor), ('model', classifier)])
        pipeline.fit(Xtrain, ytrain)

        test_design = preprocessor.transform(Xtest)
        predicted = classifier.predict(test_design)
        training_design = preprocessor.transform(Xtrain)
        names = feature_names(preprocessor, powers)
        training_design = pd.DataFrame(training_design, columns=names, index=Xtrain.index)
        test_design = pd.DataFrame(test_design, columns=names, index=Xtest.index)
        labels = np.union1d(classifier.classes_, ytest)
        accuracy = {'train': accuracy_score(ytrain, classifier.predict(training_design.to_numpy())),
                    'test': accuracy_score(ytest, predicted)}
        cm = pd.DataFrame(confusion_matrix(ytest, predicted, labels=labels), index=labels, columns=labels)
        report = classification_report(ytest, predicted, output_dict=True, zero_division=0)
        test_results = pd.DataFrame({'observed': ytest, 'predicted': predicted,
                                     'correct': ytest.to_numpy() == predicted})

        self.clf, self.model_name = classifier, type(classifier).__name__
        self.X_train, self.X_test, self.X_test_origin = training_design, test_design, Xtest
        self.y_train, self.y_test = ytrain, ytest
        self.cm, self.num_groups = cm, len(labels)
        self.has_missing_class = not set(ytest).issubset(predicted)
        self.pca_model, self.X_pca = None, None
        legacy_predictions = test_results.rename(columns={'observed': 'y_test', 'predicted': 'y_pred', 'correct': 'is_correct'})
        legacy_predictions['is_correct'] = np.where(test_results['correct'], True, '')
        self.results = {
            'prediction_results': pd.concat([Xtest, legacy_predictions], axis=1).reset_index(drop=True),
            'Accuracy': accuracy['test'],
            'Confusion Matrix': cm,
            'Classification Report': pd.DataFrame(report).T,
            'pipeline': pipeline,
            'training_data': Xtrain,
            'training_design': training_design,
            'test_design': test_design,
            'training_target': ytrain,
            'test_results': test_results,
            'accuracy': accuracy,
            'split_warnings': self.split_warnings,
            'macro_f1': report['macro avg']['f1-score'],
            'unseen_test_categories': [name for name in categorical if not set(Xtest[name]).issubset(Xtrain[name])],
        }
        return AnalysisOutput(self.results)

    def fit_pca(self, n_components: int = 2):
        """Fit a PCA projection for standalone visualization using training features."""
        scores, self.pca_model = self._project_training(n_components)
        columns = [f'PC{i + 1}' for i in range(n_components)]
        self.X_pca = pd.DataFrame(scores, columns=columns, index=self.X_train.index)
        return self.X_pca, self.pca_model

    def _project_training(self, n_components):
        from sklearn.decomposition import PCA

        if not self.results:
            raise ValueError('先に分析を実行してください。')
        pca = PCA(n_components=n_components)
        return pca.fit_transform(self.X_train.to_numpy()), pca

    def pca_boundary(self, mesh_resolution=None):
        """Calculate a decision grid from a separate model on two training PCs."""
        training, pca = self._project_training(2)
        classifier = self.create_pca_fitted_classifier(training, self.results['training_target'])
        test = pca.transform(self.results['test_design'].to_numpy())
        lo, hi = training.min(axis=0) - .5, training.max(axis=0) + .5
        points = [90, 90] if mesh_resolution is None else [
            min(400, max(2, ceil(span / mesh_resolution) + 1)) for span in hi - lo
        ]
        xx, yy = np.meshgrid(np.linspace(lo[0], hi[0], points[0]),
                             np.linspace(lo[1], hi[1], points[1]))
        label_codes = {label: index for index, label in enumerate(self.clf.classes_)}
        predicted = classifier.predict(np.c_[xx.ravel(), yy.ravel()])
        codes = np.array([label_codes[label] for label in predicted]).reshape(xx.shape)
        return training, test, xx, yy, codes

    def create_pca_fitted_classifier(self, X_pca_transformed, y_train):
        """Fit a separate estimator without modifying the evaluated classifier."""
        classifier = clone(self.clf) if self.clf is not None else self._create_model()
        return classifier.fit(X_pca_transformed, y_train)
