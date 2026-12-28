import pandas as pd
from typing import Tuple

class StatisticalDataset:
    def __init__(self, data: str | pd.DataFrame, y: str| None = None, x: str| list[str] | None = None):
        """
        StatisticalDatasetクラスのコンストラクタ

        Args:
            data: CSVファイルのパスまたはDataFrame
            y: 目的変数の列名。
            x: 説明変数の列名のリスト
            Noneの場合、Analyzer によって自動決定される（全列 or 不要など）
        """
        # データの読み込み
        if isinstance(data, str):
            self.__data = pd.read_csv(data, na_values=["NA", "N/A", "NULL", "-", ""])
        elif isinstance(data, pd.DataFrame):
            self.__data = data.copy()
        else:
            raise ValueError("dataはstr（ファイルパス）またはpandas.DataFrameである必要があります。")

        # 変数名の保存
        self.__response_variable_name:str|None = y

        if isinstance(x, str):
            # 単一の説明変数名が指定された場合、リストに変換
            self.__explanatory_variables_name = [x]
        elif isinstance(x, list):
            # 複数の説明変数名が指定された場合、そのまま使用
            self.__explanatory_variables_name = x
        else:
            # Noneまたはその他の型の場合、Noneに設定
            self.__explanatory_variables_name = None

        # 目的変数と説明変数の自動決定
        if self.__response_variable_name and not self.__explanatory_variables_name:
            # 目的変数のみ指定された場合、残りの変数を説明変数とする
            self.__explanatory_variables_name = [col for col in self.__data.columns if col != self.__response_variable_name]
        elif not self.__response_variable_name and not self.__explanatory_variables_name:
            # 目的変数も説明変数も指定されていない場合、全ての変数を説明変数とする
            self.__explanatory_variables_name = self.__data.columns.tolist()

    @property
    def response_variable(self) -> pd.Series:
        """
        目的変数のデータを返す
        Returns:
            pd.Series: 目的変数のデータ
        """
        return self.__data[self.__response_variable_name]

    @property
    def explanatory_variables(self) -> pd.DataFrame:
        """
        説明変数のデータを返す
        Returns:
            pd.DataFrame: 説明変数のデータフレーム
        """
        return pd.DataFrame(self.__data[self.__explanatory_variables_name])

    @property
    def response_name(self) -> str|None:
        """
        目的変数の列名を返す
        Returns:
            str|None: 目的変数の列名。Noneの場合は目的変数がないことを示す。
        """
        return self.__response_variable_name

    @property
    def explanatory_names(self) -> list[str]|None:
        """
        説明変数の列名を返す"
        Returns:
            list[str]|None: 説明変数の列名のリスト。Noneの場合は説明変数がないことを示す。
        """
        return self.__explanatory_variables_name

    def data_cleaning(self, has_explanatory_variables:bool = True) -> Tuple[pd.Series, pd.DataFrame]:
        """
        指定された変数全ての欠損値処理を行う
        Args:
            has_explanatory_variables (bool): 説明変数があるかどうか
        Returns:
            Tuple[pd.Series, pd.DataFrame]: クリーニング後の目的変数と説明変数
        """
        response_variable = pd.Series([], dtype='float64')  # 空のSeriesを初期化
        explanatory_variables = pd.DataFrame([], dtype='float64')  # 空のDataFrameを初期化
        if not has_explanatory_variables:
            response_variable = self.response_variable.dropna()

        elif self.__response_variable_name and self.__explanatory_variables_name:
            response_df = self.response_variable
            df = pd.concat([response_df, self.explanatory_variables], axis=1)
            df = df.dropna()
            response_variable = df.iloc[:, 0]
            explanatory_variables = df.iloc[:, 1:]

        else:
            df = self.explanatory_variables.dropna()
            response_variable = pd.Series([], dtype='float64')  # 空のSeriesを返す
            explanatory_variables = df
        return (response_variable, explanatory_variables)

    @staticmethod 
    def auto_dummy_code_categorical_variables(data:pd.DataFrame) -> pd.DataFrame:
        """
        カテゴリカル変数を自動的にダミー変数化する。
        Args:
            data (pd.DataFrame): ダミー変数化するデータフレーム
        Returns:
            pd.DataFrame: ダミー変数化されたデータフレーム
        """
        # カテゴリカル変数を自動検出（文字列型の列を選択）
        categorical_columns = data.select_dtypes(include=['object']).columns
        
        # カテゴリカル変数をダミー変数化
        for col in categorical_columns:
            dummies = pd.get_dummies(data[col], prefix=col, drop_first=True)
            data = pd.concat([data, dummies], axis=1)
            data.drop(col, axis=1, inplace=True)
        
        # ダミー変数化後の列を数値型に変換
        data = data.astype(float)
        return data
    
    @staticmethod    
    def standardize(df: pd.DataFrame) -> pd.DataFrame:
        """
        標準化を行うメソッド
        Args:
            df (pd.DataFrame): 変数のデータフレーム
        Returns:
            pd.DataFrame: 標準化された変数のデータフレーム
        """
        from sklearn.preprocessing import StandardScaler
        scaler = StandardScaler()
        df_scaled = pd.DataFrame(scaler.fit_transform(df), columns=df.columns)
        return df_scaled
    
    @staticmethod    
    def get_one_explanatory(x: pd.DataFrame) -> pd.Series:
        """
        単一の説明変数を取得するメソッド
        Args:
            x (pd.DataFrame): 説明変数のデータフレーム
        Returns:
            pd.Series: 単一の説明変数
        """
        return x.iloc[:, 0]
