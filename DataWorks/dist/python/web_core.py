"""O-StatsのWeb UIと分析モジュールをつなぐPythonアダプター。

【主な責務】
1. CSVを読み込み、列の型を推定し、データセットを保持・切替する。
2. UIで指定された変数設定・分析条件を検証し、分析対象データを取り出す。
3. 手法に応じてstats_programのAnalyzerとVisualizerを呼び出す。
4. 結果表・警告・解説を構成し、FigureをBase64形式のPNGに変換する。
5. CSV出力用の結果表と予測用の学習済みモデルを保持する。
6. 新規データを検証して予測し、操作結果をJavaScriptへJSONで返す。

【基本的な処理の流れ】
worker.js → dispatch()
    ├─ load_csv()        CSVの形式・サイズを検証して読み込む
    ├─ configure()       変数の型と使用する列の設定を反映する
    ├─ analyze()         _frame()で入力を検証し、手法別の_analyze_*()を呼ぶ
    │   ├─ _table()          表のプレビューを作り、CSV出力用に全件を保持する
    │   └─ _render_graph()   VisualizerのFigureをPNGに変換する
    ├─ export_table()     保持した結果表をCSVに変換する
    └─ predict_new()      保持したモデルで新規データ1件を予測する
dispatch()は各操作の結果をJSONに変換してworker.jsへ返す。

【設計方針】
統計計算や機械学習の学習はstats_programのAnalyzerに委譲し、
グラフの作成はVisualizerに委譲する。このモジュールはブラウザ向けの
入力検証、状態管理、表示形式への変換を担当する。CSVの読み込みから
分析・予測までPyodideワーカー内で処理する。
"""
import base64
import csv
import io
import json
import math
import warnings
import uuid
from itertools import islice
from pathlib import Path
from collections import OrderedDict
from contextvars import ContextVar
import numpy as np
import pandas as pd

# データセットの状態と、ブラウザ内での入力・保持・出力の上限
# _sourceは読み込んだ列の値、_workingは変数設定に従って型変換したデータ。
_source = None
_working = None
_schema = []
_filename = ''
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_DATASETS = 5
MAX_TOTAL_FILE_BYTES = 20 * 1024 * 1024
MAX_TOTAL_DATA_CELLS = 1000000
MAX_ROWS = 20000
MAX_COLUMNS = 100
MAX_CELLS = 500000
MAX_CATEGORIES = 50
MAX_GROUPS = 20
MAX_FEATURES = 100
MAX_MATRIX_CELLS = 1000000
MAX_MODELS = 3
MAX_RESULTS = 3
MAX_RESULT_CELLS = 1000000
MAX_TOTAL_RESULT_CELLS = 2000000
PREVIEW_ROWS = 200
MAX_GRAPHS = 8
MAX_GRAPH_BYTES = 4 * 1024 * 1024
EXPECTED_VERSIONS = {'numpy': '2.2.5', 'pandas': '2.3.2', 'scipy': '1.14.1', 'matplotlib': '3.8.4', 'scikit-learn': '1.7.0', 'statsmodels': '0.14.4'}
_prediction_models = OrderedDict()
_result_exports = OrderedDict()
_datasets = OrderedDict()
_dataset_id = None
_dataset_bytes = 0
_model_order = OrderedDict()

# 分析1回分のCSV出力用の表、警告、グラフ使用量を各ヘルパーで共有する。
_active_exports = ContextVar('analysis_exports', default=None)
_active_warnings = ContextVar('analysis_warnings', default=None)
_active_plot_budget = ContextVar('analysis_plot_budget', default=None)
PLOT_FONT_PATH = '/home/pyodide/fonts/NotoSansJP-Regular.otf'
_plot_font_name = None


# ワーカーの初期化と実行環境の確認

def configure_plot_font(path=None):
    """同梱の日本語フォントをインタープリターごとに一度だけ登録する。"""
    global _plot_font_name
    if _plot_font_name is None:
        from matplotlib import font_manager
        font_path = path or PLOT_FONT_PATH
        if not Path(font_path).is_file():
            raise FileNotFoundError('日本語フォントがありません。assets/fontsもサーバーへ配置してください。')
        font_manager.fontManager.addfont(font_path)
        _plot_font_name = font_manager.FontProperties(fname=font_path).get_name()
    return _plot_font_name

def limits():
    return {'max_datasets': MAX_DATASETS, 'max_total_file_bytes': MAX_TOTAL_FILE_BYTES, 'max_total_data_cells': MAX_TOTAL_DATA_CELLS, 'max_file_bytes': MAX_FILE_BYTES, 'max_rows': MAX_ROWS, 'max_columns': MAX_COLUMNS, 'max_cells': MAX_CELLS, 'max_categories': MAX_CATEGORIES, 'max_models': MAX_MODELS, 'max_results': MAX_RESULTS, 'preview_rows': PREVIEW_ROWS}

def verify_versions(packages=('numpy', 'pandas')):
    from importlib.metadata import version
    for name in packages:
        if name in EXPECTED_VERSIONS and version(name) != EXPECTED_VERSIONS[name]:
            raise RuntimeError(f'{name}のバージョンが固定環境と一致しません。ページを再読み込みしてください。')


# JavaScript向けの値・結果表の整形とCSV出力

class _GraphList(list):
    # 描画の失敗や上限により生成できなかったグラフを表示リストから除く。

    def append(self, graph):
        if graph is not None:
            super().append(graph)

    def extend(self, graphs):
        for graph in graphs:
            self.append(graph)

def _clean(value):
    # NumPy型や配列を標準のPython型に、欠損値や無限値をNoneに変換する。
    if isinstance(value, dict):
        return {str(k): _clean(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, np.ndarray)):
        return [_clean(v) for v in value]
    if isinstance(value, (np.integer, np.bool_)):
        return value.item()
    if isinstance(value, (float, np.floating)):
        return float(value) if np.isfinite(value) else None
    if value is None or value is pd.NA or value is pd.NaT:
        return None
    return value if isinstance(value, (str, int, bool)) else str(value)

def _row_table(config, title, frame):
    """分析完了後に元のCSV行番号で照合する。分割・並べ替え後の位置は使わない。"""
    if config.get('show_identifiers') is True:
        raw = _datasets[_dataset_id]['raw']
        positions = frame['CSV行番号'].to_numpy() - 2
        frame = frame.reset_index(drop=True)
        for item in reversed(_schema):
            if item.get('isIdentifier'):
                name = item['name']
                label = name
                while label in frame.columns:
                    label += '（識別用）'
                values = raw[name] if name in raw else _source[name]
                frame.insert(1, label, values.iloc[positions].to_numpy())
    return _table(title, frame)


def _table(title, value):
    if isinstance(value, dict):
        frame = pd.DataFrame(list(value.items()), columns=['項目', '値'])
    elif isinstance(value, pd.Series):
        frame = value.rename('値').to_frame().rename_axis('項目').reset_index()
    elif isinstance(value, pd.DataFrame):
        frame = value
        if not isinstance(frame.index, pd.RangeIndex) or frame.index.name:
            index_label = frame.index.name or '項目'
            while index_label in frame.columns:
                index_label += '（行）'
            frame = frame.rename_axis(index_label).reset_index()
    else:
        frame = pd.DataFrame({'値': [value]})
    exports = _active_exports.get()
    if exports is not None and sum((v[1].size for v in exports.values())) + frame.size > MAX_RESULT_CELLS:
        raise ValueError('結果表の合計が100万セルを超えます。分析対象の行・変数を減らしてください。')
    table_id = uuid.uuid4().hex
    if exports is None:
        _result_exports[table_id] = {table_id: (title, frame)}
        while len(_result_exports) > MAX_RESULTS:
            _result_exports.popitem(last=False)
    else:
        exports[table_id] = (title, frame)
    # CSV出力には表全体を保持し、画面表示用の応答には先頭行だけを含める。
    preview = frame.head(PREVIEW_ROWS)
    return {'id': table_id, 'title': title, 'columns': [str(c) for c in frame.columns], 'rows': _clean(preview.astype(object).where(preview.notna(), None).values.tolist()), 'row_count': len(frame)}

def export_table(table_id):
    entry = next((tables[table_id] for tables in _result_exports.values() if table_id in tables), None)
    if entry is None:
        raise ValueError('この表の保存期間が終了しました。分析を再実行してください。')
    title, frame = entry
    # 表計算ソフトが文字列を数式と解釈し得る場合、先頭に引用符を付ける。
    safe = frame.astype(object)
    for col in safe.columns:
        safe[col] = safe[col].map(lambda v: "'" + v if isinstance(v, str) and v.startswith(('=', '+', '-', '@', '\t', '\r')) else v)
    safe.columns = ["'" + str(c) if str(c).startswith(('=', '+', '-', '@')) else str(c) for c in safe.columns]
    return {'title': title, 'csv': safe.to_csv(index=False, lineterminator='\r\n')}

# データセットの概要、CSVの読み込み・切替・終了、変数設定の反映

def _can_log(values):
    return bool(len(values) and np.isfinite(values).all() and (values > 0).all())

def _can_ordinal(values):
    return bool(len(values) and np.isfinite(values).all() and (values == np.trunc(values)).all())

def _category_info(series):
    levels = series.dropna().unique()
    numbers = pd.to_numeric(levels, errors='coerce')
    return {'category_count': len(levels), 'multinomial_levels': sorted(map(str, levels)) if 3 <= len(levels) <= 20 else [],
            'binary_levels': sorted(levels) if len(levels) == 2 else [],
            'can_log': _can_log(numbers), 'can_ordinal': _can_ordinal(numbers)}

def summary():
    if _working is None:
        raise ValueError('先にCSVを読み込んでください。')
    return {'dataset_id': _dataset_id, 'available_model_ids': [key for key, owner in _model_order.items() if key in owner], 'filename': _filename, 'rows': len(_working), 'columns': len(_working.columns), 'variables': [{**v, **_category_info(_source[v['name']]), 'missing': int(_working[v['name']].isna().sum()), 'examples': [str(x) for x in _working[v['name']].dropna().head(3)]} for v in _schema], 'group_counts': _group_counts(), 'preview': _clean(_working.head(20).astype(object).where(_working.head(20).notna(), None).values.tolist())}

def _analysis_variables():
    return [v for v in _schema if v['use'] and not v.get('isIdentifier', False)]

def _group_counts():
    """UIで検定の可否を判断できるよう、有効な量的値がある群の数を返す。"""
    counts = {}
    variables = _analysis_variables()
    numeric = [v['name'] for v in variables if v['type'] in ('numeric', 'ordinal')]
    for v in variables:
        if v['type'] not in ('category', 'ordinal'):
            continue
        group = _working[v['name']]
        counts[v['name']] = {name: int(group[_working[name].notna() & np.isfinite(_working[name])].nunique()) for name in numeric}
    return counts

def _save_dataset():
    # 選択中のCSVに、変数設定とモデル・結果表の参照をひも付ける。
    if _dataset_id is not None:
        _datasets[_dataset_id] = dict(raw=_datasets.get(_dataset_id, {}).get('raw'),
                                      source=_source, working=_working, schema=_schema,
                                      filename=_filename, size=_dataset_bytes,
                                      models=_prediction_models, exports=_result_exports)


def switch_dataset(dataset_id):
    global _source, _working, _schema, _filename, _dataset_id, _dataset_bytes
    global _prediction_models, _result_exports
    if dataset_id not in _datasets:
        raise ValueError('このCSVは保持されていません。もう一度読み込んでください。')
    _save_dataset()
    record = _datasets[dataset_id]
    _source, _working, _schema, _filename = (record['source'], record['working'],
                                            record['schema'], record['filename'])
    _prediction_models, _result_exports = record['models'], record['exports']
    _dataset_id, _dataset_bytes = dataset_id, record['size']
    return summary()


def close_dataset(dataset_id):
    global _source, _working, _schema, _filename, _dataset_id, _dataset_bytes
    global _prediction_models, _result_exports
    if dataset_id not in _datasets:
        raise ValueError('このCSVは保持されていません。')
    _save_dataset()
    removed = _datasets.pop(dataset_id)
    for model_id, owner in list(_model_order.items()):
        if owner is removed['models']:
            _model_order.pop(model_id, None)
    if dataset_id == _dataset_id:
        _dataset_id = None
        if _datasets:
            return switch_dataset(next(iter(_datasets)))
        _source, _working, _schema, _filename = None, None, [], ''
        _dataset_bytes = 0
        _prediction_models, _result_exports = OrderedDict(), OrderedDict()
        return None
    return summary()


def _validated_csv(content):
    if len(content) > MAX_FILE_BYTES:
        raise ValueError('CSVファイルは10 MiB以下にしてください。')
    content = bytes(content)
    if not content:
        raise ValueError('CSVが空です。')
    for encoding in ('utf-8-sig', 'cp932'):
        try:
            decoded = content.decode(encoding)
            break
        except UnicodeDecodeError:
            decoded = None
    if decoded is None:
        raise ValueError('文字コードを読み取れません。UTF-8またはShift_JISのCSVを指定してください。')
    # pandasで取り込む前にヘッダーと各行の列数、行数・セル数を検証する。
    try:
        reader = csv.reader(io.StringIO(decoded, newline=""), strict=True)
        header = next(reader)
        header = [c.strip() for c in header]
        if len(header) > MAX_COLUMNS:
            raise ValueError(f'CSVの列数は{MAX_COLUMNS}列以下にしてください。')
        if not header or any((not c for c in header)):
            raise ValueError('先頭行には空欄のない変数名を指定してください。')
        if len(header) != len(set(header)):
            raise ValueError('変数名が重複しています。CSVの列名を一意にしてください。')
        row_count = 0
        for row in reader:
            if not row:
                continue
            row_count += 1
            if row_count > MAX_ROWS:
                raise ValueError(f'CSVのデータ行は{MAX_ROWS:,}行以下にしてください。')
            if row_count * len(header) > MAX_CELLS:
                raise ValueError(f'CSVのデータは{MAX_CELLS:,}セル以下にしてください。')
            if row and len(row) != len(header):
                raise ValueError(f'CSVの{reader.line_num}行付近で列数が一致しません。ヘッダーと各行の列数を確認してください。')
    except (StopIteration, csv.Error) as exc:
        raise ValueError('CSVの形式を読み取れません。ヘッダーと各行の列数を確認してください。') from exc
    if not row_count:
        raise ValueError('CSVにデータ行がありません。')
    return decoded, header


def load_csv(content, filename, keep_existing=False, replace=False):
    global _source, _working, _schema, _filename, _dataset_id, _dataset_bytes
    global _prediction_models, _result_exports
    others = [d for k, d in _datasets.items() if not replace or k != _dataset_id]
    if keep_existing:
        if len(others) >= MAX_DATASETS:
            raise ValueError(f'保持できるCSVは{MAX_DATASETS}件までです。不要なデータを閉じてください。')
        if sum(item['size'] for item in others) + len(content) > MAX_TOTAL_FILE_BYTES:
            raise ValueError('保持するCSVの合計は20 MiB以下にしてください。不要なデータを閉じてください。')
    decoded, header = _validated_csv(content)
    try:
        raw = pd.read_csv(io.StringIO(decoded), dtype=str, keep_default_na=False, skipinitialspace=True)
        raw.columns = header
        frame = raw.mask(raw.isin(['', 'NA', 'N/A', 'NULL', '-'])).replace(r'^\s+$', np.nan, regex=True)
    except (pd.errors.ParserError, pd.errors.EmptyDataError, StopIteration, csv.Error) as exc:
        raise ValueError('CSVの形式を読み取れません。ヘッダーと各行の列数を確認してください。') from exc
    del decoded
    if frame.empty:
        raise ValueError('CSVにデータ行がありません。')
    schema = []
    for name in frame.columns:
        values = frame[name].dropna()
        numeric = pd.to_numeric(values, errors='coerce')
        kind = 'numeric' if len(values) and numeric.notna().all() else 'category'
        is_text = kind == 'category'
        if kind == 'numeric' and numeric.isin([0, 1]).all() and numeric.nunique() == 2:
            kind = 'category'
        identifier = (len(frame) > 1 and len(values) == len(frame) and values.is_unique
                      and (is_text or pd.api.types.is_integer_dtype(numeric)))
        schema.append({'name': name, 'type': kind, 'use': True, 'isIdentifier': identifier})
    if keep_existing and sum(item['source'].size for item in others) + frame.size > MAX_TOTAL_DATA_CELLS:
        raise ValueError('保持するCSVの合計は1,000,000セル以下にしてください。不要なデータを閉じてください。')
    # 初期の型変換まで成功してから、選択中のデータセットを更新する。
    candidate = _configured_frame(frame, schema)
    if keep_existing:
        _save_dataset()
    else:
        _datasets.clear()
        _model_order.clear()
    _source, _working, _filename, _schema = (frame, candidate, str(filename), schema)
    if replace:
        for key, owner in list(_model_order.items()):
            if owner is _prediction_models:
                _model_order.pop(key)
    else:
        _dataset_id = uuid.uuid4().hex
    _dataset_bytes = len(content)
    _prediction_models, _result_exports = OrderedDict(), OrderedDict()
    _save_dataset()
    _datasets[_dataset_id]['raw'] = raw
    return summary()

_PROJECT_LIMIT = 32 * 1024 * 1024
_PROJECT_FILES = ('manifest.json', 'data.csv', 'metadata.json', 'transforms.json')


def _check_project_metadata(meta, names):
    variables = meta['variables']
    if (type(meta['confirmed']) is not bool or not isinstance(variables, list)
            or [v['name'] for v in variables] != names
            or any(v['type'] not in ('numeric', 'category', 'ordinal')
                   or type(v['use']) is not bool or type(v['isIdentifier']) is not bool
                   or set(v) != {'name', 'type', 'use', 'isIdentifier'} for v in variables)
            or not isinstance(meta['labels'], dict)
            or any(k not in names or not isinstance(v, str) or not v.strip()
                   for k, v in meta['labels'].items())):
        raise ValueError('変数設定またはラベルが不正です。')


def save_project(content, meta):
    import zipfile
    transforms = meta.pop('transforms')
    _check_project_metadata(meta, list(_source))
    for step in transforms:
        series = _source[step['target']]
        step['values'] = series.where(series.notna(), None).tolist()
    manifest = dict(format='DataWorks', version=1, filename=_filename)
    parts = [bytes(content) if part is None else json.dumps(
        part, ensure_ascii=False, allow_nan=False).encode('utf-8')
        for part in (manifest, None, meta, transforms)]
    if sum(map(len, parts)) > _PROJECT_LIMIT:
        raise ValueError('展開後の合計が32 MiBを超えるため保存できません。')
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
        for name, part in zip(_PROJECT_FILES, parts):
            archive.writestr(name, part)
    return output.getvalue()


def _restore_columns(steps):
    global _source, _working, _schema
    if not isinstance(steps, list):
        raise ValueError('変換情報が不正です。')
    extra = len(steps) * len(_source)
    if (len(_source.columns) + len(steps) > MAX_COLUMNS or _source.size + extra > MAX_CELLS
            or sum(d['source'].size for d in _datasets.values()) + extra > MAX_TOTAL_DATA_CELLS):
        raise ValueError('変換後の列数またはセル数が上限を超えます。')
    source, working, schema = _source.copy(deep=False), _working.copy(deep=False), _schema.copy()
    for step in steps:
        name, method, target = step['name'], step['method'], step['target']
        values = step['values']
        if (set(step) != {'name', 'method', 'target', 'values'} or name not in source
                or method not in ('z', 'ln', 'log10') or target != f'{name}_{method}'
                or target in source or not isinstance(values, list) or len(values) != len(source)
                or any(x is not None and (not isinstance(x, str) or not np.isfinite(float(x)))
                       for x in values)):
            raise ValueError('変換列の情報が不正です。')
        pos = source.columns.get_loc(name) + 1
        source.insert(pos, target, pd.Series(values, index=source.index, dtype=object))
        working.insert(pos, target, np.asarray(values, dtype=float))
        schema.insert(pos, dict(name=target, type='numeric', use=True, isIdentifier=False))
    _source, _working, _schema = source, working, schema


def open_project(content):
    import zipfile
    previous = _dataset_id
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            entries = archive.infolist()
            if (len(entries) != 4 or set(archive.namelist()) != set(_PROJECT_FILES)
                    or sum(e.file_size for e in entries) > _PROJECT_LIMIT
                    or archive.getinfo('data.csv').file_size > MAX_FILE_BYTES
                    or any(e.compress_type not in (0, 8) for e in entries)):
                raise ValueError('ファイル構成または展開サイズが不正です。')
            manifest, raw, meta, steps = [archive.read(n) for n in _PROJECT_FILES]
        manifest, meta, steps = map(json.loads, (manifest, meta, steps))
        filename = manifest['filename']
        if (manifest['format'] != 'DataWorks' or manifest['version'] != 1
                or not isinstance(filename, str) or not filename.strip()):
            raise ValueError('未対応の形式またはバージョンです。')
        load_csv(raw, filename, keep_existing=True)
        names = list(_source)
        _restore_columns(steps)
        _check_project_metadata(meta, list(_source))
        if meta['confirmed']:
            configure(meta['variables'])
        else:
            _save_dataset()
        result = dict(data=summary(), names=names, transforms=steps, metadata=meta)
        return raw, json.dumps(_clean(result), ensure_ascii=False, allow_nan=False)
    except Exception as exc:
        if _dataset_id != previous:
            close_dataset(_dataset_id)
            if previous and previous != _dataset_id:
                switch_dataset(previous)
        reason = str(exc) if type(exc) is ValueError else 'ファイルの破損または形式を確認してください。'
        raise ValueError('DataWorksファイルを読み込めません。' + reason) from exc


def transform_variable(name, method):
    global _source, _working, _schema
    if _source is None or name not in _source or method not in ('z', 'ln', 'log10'):
        raise ValueError('変数と変換方法を確認してください。')
    target = f'{name}_{method}'
    if target in _source:
        raise ValueError(f'「{target}」は既に存在します。')
    if len(_source.columns) >= MAX_COLUMNS or _source.size + len(_source) > MAX_CELLS:
        raise ValueError(f'変換後のデータは{MAX_COLUMNS}列・{MAX_CELLS:,}セル以下にしてください。')
    if sum(item['source'].size for item in _datasets.values()) + len(_source) > MAX_TOTAL_DATA_CELLS:
        raise ValueError('保持するデータのセル数が上限を超えます。不要なCSVを閉じてください。')

    # 未確定の型変更にも対応し、対象列だけを数値として検証する。
    values = _configured_frame(_source[[name]], [{'name': name, 'type': 'numeric', 'use': True}])[name]
    if method == 'z':
        values = values.where(np.isfinite(values))
        sd = values.std(ddof=1)
        if not np.isfinite(sd) or sd <= 0 or values.nunique() < 2:
            raise ValueError('標準化には異なる有限の値が2つ以上必要です。')
        result = (values - values.mean()) / sd
    else:
        if not _can_log(values.dropna()):
            raise ValueError('対数変換は欠損を除くすべての値が正の有限数の場合に限ります。')
        result = (np.log if method == 'ln' else np.log10)(values)

    pos = _source.columns.get_loc(name) + 1
    source, working = _source.copy(deep=False), _working.copy(deep=False)
    source.insert(pos, target, result.map(str, na_action='ignore'))
    working.insert(pos, target, result)
    _source, _working = source, working
    _schema = _schema[:pos] + [{'name': target, 'type': 'numeric', 'use': True, 'isIdentifier': False}] + _schema[pos:]
    _prediction_models.clear()
    _save_dataset()
    return summary()

def configure(schema):
    global _working, _schema
    if _source is None:
        raise ValueError('先にCSVを読み込んでください。')
    if len(schema) != len(_source.columns) or [x.get('name') for x in schema] != list(_source.columns):
        raise ValueError('変数設定とCSVの列が一致しません。')
    schema = [dict(name=x['name'], type=x.get('type'), use=x.get('use'),
                   isIdentifier=x.get('isIdentifier', False)) for x in schema]
    if any(not isinstance(x['isIdentifier'], bool) for x in schema):
        raise ValueError('識別用の指定が不正です。')
    candidate = _configured_frame(_source, schema)
    # 学習時の型・使用変数と一致しなくなるため、設定変更時はモデルを破棄する。
    if schema != _schema:
        _prediction_models.clear()
    _working, _schema = (candidate, [dict(x) for x in schema])
    _save_dataset()
    return summary()

def _configured_frame(source, schema):
    candidate = source.copy(deep=False)
    for item in schema:
        name, kind = (item['name'], item.get('type'))
        if kind not in ('numeric', 'ordinal', 'category') or not isinstance(item.get('use'), bool):
            raise ValueError('変数の型または使用指定が不正です。')
        if kind in ('numeric', 'ordinal'):
            values = pd.to_numeric(candidate[name], errors='coerce')
            if kind == 'ordinal' and not _can_ordinal(values[candidate[name].notna()]):
                raise ValueError(f'「{name}」は欠損を除く値がすべて有限の整数の場合のみ順序尺度に設定できます。')
            invalid = candidate[name].notna() & values.isna()
            if invalid.any():
                examples = '、'.join(candidate.loc[invalid, name].drop_duplicates().head(3))
                raise ValueError(f'「{name}」を数値に変換できません（例：{examples}）。質的変数にするか、元のCSVを修正してください。')
            candidate[name] = values.astype(float)
        else:
            candidate[name] = candidate[name].astype(object)
    if not any((x['use'] for x in schema)):
        raise ValueError('使用する変数を1つ以上選択してください。')
    return candidate

# 分析条件の検証と、Analyzerに渡すデータの抽出

def _integer(value, label, low, high):
    if isinstance(value, bool):
        raise ValueError(f'{label}は整数で指定してください。')
    try:
        result = int(value)
        if float(value) != result or not low <= result <= high:
            raise ValueError()
        return result
    except (ValueError, TypeError, OverflowError) as exc:
        raise ValueError(f'{label}は{low}〜{high}の整数で指定してください。') from exc

def _frame(config):
    if _working is None:
        raise ValueError('先にCSVを読み込んでください。')
    method, target = (config['method'], config.get('target'))
    predictors = config.get('predictors', [])
    # 変数設定では順序尺度を保持し、分析には元の数値をそのまま渡す。
    schema = {x['name']: dict(x, type='numeric', scale_type='ordinal') if x['type'] == 'ordinal' else x
              for x in _analysis_variables()}
    if not isinstance(predictors, list) or len(predictors) != len(set(predictors)):
        raise ValueError('説明変数の指定が不正です。')
    controls = config.get('controls', []) if method == 'correlation' else []
    if not isinstance(controls, list) or len(controls) != len(set(controls)):
        raise ValueError('統御変数の指定が不正です。')
    names = predictors + controls if method == 'correlation' else predictors if method in ('cluster', 'sem', 'cfa', 'efa', 'pca', 'reliability') else [target] + predictors
    if not names or any((n not in schema for n in names)):
        raise ValueError('対象変数を選択してください。除外した変数は使用できません。')
    if len(names) != len(set(names)):
        raise ValueError('分析対象・統御変数・目的変数には重複しない変数を選択してください。')
    if method == 'reliability' and (not 2 <= len(names) <= 20 or any(schema[n]['type']!='numeric' for n in names)):
        raise ValueError('信頼性分析には量的変数または順序尺度を2〜20個選択してください。')
    mixed_cluster = method == 'cluster' and config.get('cluster_method','kmeans')!='kmeans'
    latent = method == 'correlation' and config.get('correlation_type') in ('mixed','polychoric')
    if latent and controls:
        raise ValueError('潜在相関では統御変数を外してください。')
    if method == 'correlation':
        if len(predictors) < 2 or len(predictors) > 20 or len(controls) > 10:
            raise ValueError('相関の分析対象は2〜20変数、統御変数は10変数以下を選択してください。')
        if any(schema[name]['type'] != 'numeric' for name in names):
            raise ValueError('相関の分析対象・統御変数は量的変数にしてください。')
        if config.get('correlation_type', 'pearson') == 'kendall' and controls:
            raise ValueError('Kendallの偏相関は非対応です。統御変数を外してください。')
    if method == 'pca' and (not 2 <= len(names) <= 20 or any(schema[name]['type'] != 'numeric' for name in names)):
        raise ValueError('主成分分析には量的変数を2〜20個選択してください。')
    if method == 'sem' and (not 2 <= len(names) <= 20
                            or any(schema[n]['type']!='numeric' for n in names)):
        raise ValueError('共分散構造分析には量的変数・順序尺度を2〜20個選択してください。')
    if method == 'cfa' and (not 3 <= len(names) <= 20 or any(
            schema[name]['type'] != 'numeric' for name in names)):
        raise ValueError('確認的因子分析には量的変数・順序尺度を3〜20個選択してください。')
    if method == 'efa' and (not 3 <= len(names) <= 20 or any(schema[name]['type'] != 'numeric' for name in names)):
        raise ValueError('探索的因子分析には量的変数を3〜20個選択してください。')
    if method == 'paired' and config.get('paired_test') == 'friedman':
        if not 3 <= len(names) <= 20 or any(schema[n]['type'] != 'numeric' for n in names):
            raise ValueError('Friedman検定には量的変数・順序尺度を3〜20個指定してください。')
    elif method == 'paired' and (len(predictors) != 1 or any(schema[name]['type'] != 'numeric' for name in names)):
        raise ValueError('対応のある検定には異なる量的変数を2つ指定してください。')
    if method == 'descriptive' and predictors and schema[target].get('scale_type') != 'ordinal':
        raise ValueError('記述統計には対象変数のみを指定してください。')
    if method in ('group', 'cross', 'ca') and len(predictors) != 1:
        raise ValueError('グループ変数／行の変数を1つ指定してください。')
    if method == 'multinomial_logit' and (schema[target]['type'] != 'category' or not 3 <= _working[target].nunique() <= 20):
        raise ValueError('目的変数には3〜20カテゴリの質的変数を選択してください。')
    if method == 'binary_logit' and (schema[target]['type'] != 'category' or _working[target].nunique() != 2):
        raise ValueError('二値ロジスティック回帰の目的変数には質的変数(2値)を指定してください。')
    if method == 'ordinal_logit' and schema[target].get('scale_type') != 'ordinal':
        raise ValueError('目的変数には順序尺度を選択してください。')
    if method in ('glm', 'ols', 'binary_logit', 'multinomial_logit', 'ordinal_logit', 'regression', 'classification', 'cluster') and (not predictors):
        raise ValueError('説明変数／使用する変数を1つ以上選択してください。')
    if method in ('group', 'ols', 'regression') and schema[target]['type'] != 'numeric':
        raise ValueError('目的変数・集計対象には量的変数を選択してください。')
    ordinal = {n for n in names if schema[n].get('scale_type') == 'ordinal'}
    if method == 'contingency' and len(predictors) not in (1, 2):
        raise ValueError('行の変数と、必要に応じて層の変数を指定してください。')
    if method in ('cross', 'ca', 'contingency') and any(schema[n]['type'] != 'category' and n not in ordinal for n in names):
        raise ValueError('クロス集計には質的変数または順序尺度を選択してください。')
    if method == 'classification' and target in ordinal:
        if not 2 <= _working[target].nunique() <= 20:
            raise ValueError('順序分類の目的変数には2〜20段階を指定してください。')
    elif method == 'classification' and schema[target]['type'] != 'category':
        raise ValueError('目的変数・列の変数には質的変数を選択してください。')
    if method == 'classification' and config.get('ordinal_evaluation'):
        values = pd.to_numeric(_source[target].dropna().unique(), errors='coerce')
        if target in ordinal or not _can_ordinal(values):
            raise ValueError('順序の追加評価には、欠損を除く値がすべて有限の整数である質的変数を指定してください。')
        if len(np.unique(values)) != len(values):
            raise ValueError('同じ数値を表す異なるカテゴリがあります。追加評価には表記を統一してください。')
    if method == 'group' and predictors[0] not in ordinal and schema[predictors[0]]['type'] != 'category':
        raise ValueError('グループ変数・行の変数には質的変数を選択してください。')
    data = _working[names].copy()
    if method == 'group' and config.get('group_test') in ('t_test', 'brunner_munzel', 'mann_whitney') and data[predictors[0]].nunique() != 2:
        raise ValueError('この検定にはちょうど2群の質的変数(2値)を指定してください。')
    for name in names:
        if schema[name]['type'] == 'numeric':
            data[name] = data[name].replace([np.inf, -np.inf], np.nan)
    # 相関はペアごと、偏相関は統御変数を含む完全ケースで除外するため、
    # 相関系の欠損処理は各Analyzerに委ねる。
    if method == 'descriptive' and schema[target].get('scale_type') == 'ordinal':
        if len(names) > 20 or any(schema[n].get('scale_type') != 'ordinal' for n in names):
            raise ValueError('共通の順序尺度を使う変数を20個まで選択してください。')
    elif method != 'correlation' or latent:
        data = data.dropna().copy()
    if not len(data):
        raise ValueError('欠損行・無限値を除外すると有効なデータがありません。')
    for name in names:
        if not mixed_cluster and (schema[name]['type'] == 'category' or name in ordinal and (method in ('cross', 'ca', 'contingency') or method == 'group' and name in predictors)):
            count = data[name].nunique()
            limit = MAX_GROUPS if method == 'group' else MAX_CATEGORIES
            if count > limit:
                raise ValueError(f'「{name}」は{count}カテゴリあります。この分析は{limit}カテゴリ以下にしてください。ID列・日付列は分析対象から除外してください。')
    if method in ('regression', 'classification', 'cluster') and not mixed_cluster:
        _guard_expansion(data, predictors, schema)
    if method in ('regression', 'classification', 'cluster') and len(data) > 10000:
        raise ValueError('機械学習の分析対象は10,000行以下にしてください。')
    if method == 'classification' and config.get('model') == 'svm' and (len(data) > 2000):
        raise ValueError('SVMの分析対象は2,000行以下にしてください。')
    return (data, schema)

def _guard_expansion(data, predictors, schema, degrees=None):
    # ダミー変数化や多項式展開の後に使う列数・セル数を事前に見積もる。
    degrees = degrees or {}
    width = 0
    for name in predictors:
        if schema[name]['type'] == 'numeric':
            width += degrees.get(name, 1)
        else:
            series = data[name]
            count = len(series.cat.categories) if isinstance(series.dtype, pd.CategoricalDtype) else series.nunique()
            if count > MAX_CATEGORIES:
                raise ValueError(f'「{name}」のカテゴリ数は{MAX_CATEGORIES}以下にしてください。')
            width += count
    limit = MAX_FEATURES
    expansion = '多項式展開・ダミー変数化' if degrees else 'ダミー変数化'
    if width > limit:
        raise ValueError(f'{expansion}後の説明変数は{limit}列以下にしてください（現在{width}列）。')
    if len(data) * max(1, width) > MAX_MATRIX_CELLS:
        raise ValueError(f'{expansion}後のデータが100万セルを超えます。行数・説明変数を減らしてください。')

# Visualizerが生成するFigureのPNG変換

def _visualizer_plots(visualizer, color):
    return visualizer.individual_plots(color=color, figsize=(7.2, 4.5))


def _append_graphs(graphs, plots):
    for title, create_output in plots:
        graphs.append(_render_graph(title, create_output))


def _graph_text(figure, event, positions):
    # Geometry only. The browser can relabel cached plots without rerunning analysis.
    positions.clear()
    names = [v['name'] for v in _schema if not v['name'].isdigit()]
    renderer = event.renderer
    for ax in figure.axes:
        legend = ax.get_legend()
        elements = [(ax.title, 'title'), (ax.xaxis.label, 'axis'), (ax.yaxis.label, 'axis')]
        if legend is not None:
            elements.extend((t, 'legend') for t in [legend.get_title(), *legend.get_texts()])
        elements.extend((t, 'tick') for t in ax.get_xticklabels() + ax.get_yticklabels())
        for t, kind in elements:
            text = t.get_text()
            if not text or not t.get_visible() or not any(n in text for n in names):
                continue
            box = t.get_window_extent(renderer)
            positions.append(dict(text=text, kind=kind, x=float(box.x0),
                                  y=float(renderer.height-box.y1), w=float(box.width),
                                  h=float(box.height), angle=float(t.get_rotation()),
                                  size=float(renderer.points_to_pixels(t.get_fontsize()))))
            if len(positions) >= 300:
                return


def _render_graph(title, create_output):
    # グラフごとに描画し、Base64化した画像の合計容量と枚数を制限する。
    output = None
    budget = _active_plot_budget.get()
    if budget is not None and (budget['count'] >= MAX_GRAPHS or budget['bytes'] >= MAX_GRAPH_BYTES):
        notes = _active_warnings.get()
        if notes is not None and not budget.get('warned'):
            notes.append('グラフは最大8枚・合計4 MiBまで表示します。残りの数値結果は表で確認できます。')
            budget['warned'] = True
        return None
    try:
        import matplotlib
        matplotlib.use('Agg')
        font = configure_plot_font()
        with matplotlib.rc_context({'font.family': [font, 'DejaVu Sans'], 'axes.unicode_minus': False}):
            output = create_output()
            figure, = output.graph_dict.values()
            stream = io.BytesIO()
            positions = []

            def capture(event):
                try:
                    _graph_text(figure, event, positions)
                except Exception:
                    positions.clear()

            listener = figure.canvas.mpl_connect('draw_event', capture)
            try:
                figure.savefig(stream, format='png', dpi=125, facecolor='white')
            finally:
                figure.canvas.mpl_disconnect(listener)
            png = base64.b64encode(stream.getvalue()).decode('ascii')
        if budget is not None:
            if budget['bytes'] + len(png) > MAX_GRAPH_BYTES:
                budget['bytes'] = MAX_GRAPH_BYTES
                raise ValueError('グラフ画像の容量上限を超えました')
            budget['count'] += 1
            budget['bytes'] += len(png)
        return {'title':title,'png':png,'text_positions':positions}
    except Exception as error:
        message = f'グラフ「{title}」を作成できませんでした。数値結果は保持しています（{type(error).__name__}: {str(error)[:200]}）。'
        notes = _active_warnings.get()
        if notes is not None:
            notes.append(message)
        else:
            warnings.warn(message, RuntimeWarning)
        return None
    finally:
        if output is not None:
            output.close()

# 学習済みモデルの表示情報と、新規データ1件の予測

def _model_tables(model, names, tables, *, include_intercept=False):
    if hasattr(model, 'coef_'):
        coefs = np.atleast_2d(model.coef_).T
        if include_intercept:
            coefs = np.vstack((model.intercept_, coefs))
            names = ['切片', *names]
        tables.append(_table('モデル係数（前処理後の尺度）', pd.DataFrame(
            coefs, index=names, columns=[f'係数 {i + 1}' for i in range(coefs.shape[1])])))
    if hasattr(model, 'feature_importances_'):
        importance = pd.Series(model.feature_importances_, index=names).sort_values(ascending=False)
        tables.append(_table('変数重要度', importance))


def _prediction_features(frame, predictors, schema, *, ordinal=False):
    # 予測フォームと入力検証に使うカテゴリの候補・量的変数の範囲を返す。
    features = []
    for name in predictors:
        feature = {'name': name, 'type': schema[name]['type']}
        if ordinal and schema[name].get('scale_type') == 'ordinal':
            feature.update(type='ordinal', categories=[str(int(v)) for v in sorted(frame[name].unique())])
        elif feature['type'] == 'category':
            feature['categories'] = sorted((str(v) for v in frame[name].unique()))
        else:
            feature.update(minimum=float(frame[name].min()), maximum=float(frame[name].max()))
        features.append(feature)
    return features

_imported_model = None


def model_bytes(model_id, *, for_encryption=False, variable_labels=None):
    from stats_program.portable_model import encode
    record = _prediction_models.get(model_id)
    if _imported_model and _imported_model['metadata']['id'] == model_id:
        record = _imported_model
    if not record or record['metadata']['method'] not in ('regression', 'classification'):
        raise ValueError('保存できる学習済みモデルがありません。')
    if variable_labels:
        metadata = dict(record['metadata'])
        allowed = {metadata['target'], *(f['name'] for f in metadata['features'])}
        metadata['variable_labels'] = [[k, v] for k, v in json.loads(variable_labels)
                                       if k in allowed and isinstance(v, str) and v.strip()]
        record = {**record, 'metadata': metadata}
    if for_encryption:
        import pickle
        return pickle.dumps(record, protocol=5)
    return encode(record, _clean(record['metadata']))


def restore_portable_model(content):
    from stats_program.portable_model import decode
    return _activate_model(decode(bytes(content)))


def restore_authenticated_model(content):
    # Only called after worker.js authenticates the complete file with the local key.
    import pickle
    return _activate_model(pickle.loads(bytes(content)))


def _activate_model(record):
    global _imported_model
    if 'details' not in record['metadata']:
        from stats_program.model_summary import describe
        record['metadata']['details'] = _clean(describe(record))
    record['metadata']['id'] = uuid.uuid4().hex
    response = json.dumps(_clean(record['metadata']), ensure_ascii=False, allow_nan=False)
    _imported_model = record
    return response


def _prediction_row(metadata, values):
    if not isinstance(values, dict):
        raise ValueError('説明変数の値を入力してください。')
    expected = [feature['name'] for feature in metadata['features']]
    if set(values) != set(expected):
        raise ValueError('学習時と同じ説明変数すべてに値を指定してください。')
    row, notes = ({}, [])
    for feature in metadata['features']:
        name, value = (feature['name'], values[feature['name']])
        if value is None or isinstance(value, (dict, list, bool)) or str(value).strip() == '':
            raise ValueError(f'「{name}」の値を入力してください。欠損のある新規データは予測できません。')
        if feature['type'] == 'numeric':
            try:
                value = float(value)
            except (ValueError, TypeError, OverflowError) as exc:
                raise ValueError(f'「{name}」には数値を入力してください。') from exc
            if not np.isfinite(value):
                raise ValueError(f'「{name}」には有限の数値を入力してください。')
            if value < feature['minimum'] or value > feature['maximum']:
                notes.append(f"{name}：学習時の範囲（{feature['minimum']:g}〜{feature['maximum']:g}）外の値です。予測の解釈に注意してください。")
        else:
            value = str(value)
            if value not in feature['categories']:
                raise ValueError(f'「{name}」は学習時に含まれるカテゴリから選択してください。')
            if feature['type'] == 'ordinal':
                value = float(value)
        row[name] = value
    return row, notes


def _csv_cell(value):
    # Keep signed numbers numeric, but protect text that spreadsheet apps may execute.
    if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@')):
        try:
            if math.isfinite(float(value)):
                return value
        except ValueError:
            pass
        return "'" + value
    return value


def _batch_observation(raw, meta):
    value = raw.strip()
    if value in ('', 'NA', 'N/A', 'NULL', '-'):
        raise ValueError('実測値がありません')
    if meta['method'] == 'classification' and not meta.get('ordered'):
        return value
    try:
        numeric = float(value)
    except (ValueError, OverflowError):
        numeric = math.nan
    if not math.isfinite(numeric):
        raise ValueError('実測値が有限の数値ではありません')
    if meta.get('ordered'):
        if not numeric.is_integer():
            raise ValueError('実測値が整数の段階ではありません')
        return str(int(numeric))
    return numeric


def _batch_evaluation(meta, classes, pairs):
    """Evaluate all comparable rows, independently of the preview and training scores."""
    n = len(pairs)
    evaluation = dict(count=n, target=meta['target'], method=meta['method'], metrics={})
    if not n:
        return evaluation
    if meta['method'] == 'regression':
        actual, predicted = np.asarray(pairs, dtype=float).T
        residual = actual - predicted
        # Scale before squaring to avoid overflow for large finite values.
        scale = float(np.max(np.abs(residual)))
        rmse = mae = 0.
        if scale:
            normalized = residual / scale
            rmse = scale * np.sqrt(np.mean(normalized**2))
            mae = scale * np.mean(np.abs(normalized))
        r2 = None
        if n > 1 and actual.min() != actual.max():
            unit = max(float(np.max(np.abs(actual))), scale)
            y = actual / unit
            with np.errstate(divide='ignore', invalid='ignore', over='ignore'):
                r2 = 1 - np.sum((residual / unit)**2) / np.sum((y - y.mean())**2)
        evaluation['metrics'] = {'R²': r2, 'RMSE': rmse, 'MAE': mae}
        return evaluation

    from collections import Counter
    counts = Counter(pairs)
    observed, predicted = map(Counter, zip(*pairs))
    correct = sum(a == b for a,b in pairs)
    # Macro scores use the union of actual and predicted classes, as in training.
    scores = []
    for label in observed.keys() | predicted.keys():
        hits = counts[label,label]
        scores.append([hits / max(observed[label],1), hits / max(predicted[label],1),
                       2*hits / (observed[label]+predicted[label])])
    recall, precision, f1 = np.mean(scores, axis=0)
    evaluation.update(correct=correct, metrics={'正解率':correct/n, '適合率（macro）':precision,
                         '再現率（macro）':recall, 'F1（macro）':f1})
    matrix = [[a]+[counts[a,b] for b in classes] for a in classes]
    unknown = [predicted[b]-sum(counts[a,b] for a in classes) for b in classes]
    if sum(unknown):
        matrix.append(['学習時にないカテゴリ（合計）', *unknown])
    evaluation.update(classes=classes, matrix=matrix, unknown=sum(unknown))
    if meta.get('ordered'):
        levels = {v:i for i,v in enumerate(classes)}
        ranked = [(levels[a],levels[b]) for a,b in pairs if a in levels]
        evaluation['ranked'] = len(ranked)
        if ranked:
            a,b = np.asarray(ranked).T
            delta = b-a
            expected = np.var(a)+np.var(b)+(a.mean()-b.mean())**2
            evaluation['metrics'].update({'±1段階以内正解率':np.mean(abs(delta)<=1),
                'MAE（段階）':np.mean(abs(delta)), 'RMSE（段階）':np.sqrt(np.mean(delta**2)),
                '二乗重み付きκ':1-np.mean(delta**2)/expected if expected else None})
    return evaluation


def predict_csv(content, model_id):
    record = _imported_model
    if not record or record['metadata']['id'] != model_id:
        raise ValueError('一括予測に使うモデルを取り込んでください。')
    meta = record['metadata']
    decoded, header = _validated_csv(content)
    reader = csv.reader(io.StringIO(decoded, newline=''), strict=True)
    original = next(reader)
    features = meta['features']
    missing = [f['name'] for f in features if f['name'] not in header]
    if missing:
        raise ValueError('CSVに必要な列がありません。' + '、'.join(missing))
    positions = [(f, header.index(f['name'])) for f in features]
    classes = []
    if meta['method'] == 'classification':
        labels = record['portable']['classes'] if 'portable' in record else record['model'].classes_
        classes = [str(int(v)) if meta.get('ordered') else str(v) for v in labels]
    target = header.index(meta['target']) if meta['target'] in header else None
    pairs = []
    added = ['予測_' + meta['target']]
    if target is not None:
        added.append('正誤' if classes else '残差')
    added += ['予測確率_' + c for c in classes] + ['予測メモ']
    used = set(header)
    for i, base in enumerate(added):
        name, number = base, 1
        while name in used:
            number += 1
            name = f'{base}_{number}'
        used.add(name)
        added[i] = name
    out = io.StringIO(newline='')
    writer = csv.writer(out)
    writer.writerow(map(_csv_cell, original + added))
    preview = []
    total = failed = warned = 0
    for cells in reader:
        if not cells:
            continue
        total += 1
        values = {}
        for f, index in positions:
            value = cells[index]
            if f['type'] == 'ordinal' and value not in f['categories']:
                try:
                    level = float(value)
                    if level.is_integer():
                        value = str(int(level))
                except ValueError:
                    pass
            if f['type'] != 'category' or value not in f['categories']:
                value = value.strip()
            values[f['name']] = None if value in ('', 'NA', 'N/A', 'NULL', '-') else value
        try:
            row, notes = _prediction_row(meta, values)
            if 'portable' in record:
                from stats_program.portable_model import infer
                prediction, probs = infer(record['portable'], row)
                if meta.get('ordered'):
                    prediction = str(int(prediction))
                result = [prediction] + (probs.tolist() if classes else [])
            else:
                answer = predict_new(dict(model_id=model_id, values=values))
                result = [answer['prediction']] + [p['probability'] for p in answer.get('probabilities', [])]
            warned += bool(notes)
            if target is not None:
                comparison = ''
                try:
                    actual = _batch_observation(cells[target], meta)
                    if classes:
                        predicted = str(result[0])
                        comparison = '正解' if actual == predicted else '不正解'
                        if actual not in classes:
                            notes.append('実測値が学習時にないカテゴリです')
                    else:
                        predicted = float(result[0])
                        if not math.isfinite(actual - predicted):
                            raise ValueError('残差が数値範囲を超えています')
                        comparison = actual - predicted
                    pairs.append((actual, predicted))
                except ValueError as exc:
                    notes.append('評価対象外：' + str(exc))
                result.insert(1, comparison)
            result.append(' ／ '.join(notes))
        except (ValueError, ArithmeticError) as exc:
            failed += 1
            result = [''] * (len(added)-1) + ['予測不可：' + str(exc)]
        writer.writerow(map(_csv_cell, cells + result))
        if out.tell() > 64 * 1024 * 1024:
            raise ValueError('出力が大きすぎます。CSVを分割してください。')
        if len(preview) < 20:
            if target is None:
                preview.append([total] + result + cells)
            else:
                preview.append([total, cells[target]] + result + cells[:target] + cells[target+1:])
    columns = ['データ番号'] + added + original
    evaluation = None
    if target is not None:
        columns = ['データ番号', '実測_' + meta['target']] + added + original[:target] + original[target+1:]
        evaluation = _batch_evaluation(meta, classes, pairs)
    return dict(csv=out.getvalue(), columns=columns, evaluation=evaluation,
                preview=preview, total=total, failed=failed, warned=warned)


def predict_new(payload):
    record = _prediction_models.get(payload.get('model_id'))
    if _imported_model and _imported_model['metadata']['id'] == payload.get('model_id'):
        record = _imported_model
    if record is None:
        raise ValueError('この予測モデルは利用できません。CSVや変数設定を変更した場合は、分析を再実行してください。')
    metadata = record['metadata']
    row, notes = _prediction_row(metadata, payload.get('values'))
    frame = pd.DataFrame([row]) if 'portable' not in record else None
    answer = {'model_id': metadata['id'], 'method': metadata['method'], 'target': metadata['target'], 'values': row, 'warnings': notes, 'evaluation': metadata['evaluation'], 'metrics': metadata['metrics']}
    # 学習済みモデルに新規行を渡し、OLSの予測区間や分類のクラス別確率を添える。
    if metadata['method'] in ('ordinal_logit', 'multinomial_logit'):
        scores = record['model'].predict(frame).iloc[0]
        answer.update(prediction=str(scores.idxmax()), predicted_probability=float(scores.max()),
                      probabilities=[{'class': str(v), 'probability': float(p)} for v,p in scores.items()])
    elif metadata['method'] == 'ols':
        model = record['model']
        interval = model.predict(frame).iloc[0]
        answer.update(prediction=float(interval['mean']), prediction_interval={'level': 0.95, 'lower': float(interval['obs_ci_lower']), 'upper': float(interval['obs_ci_upper'])})
        notes.append('95%予測区間は線形回帰モデルの仮定に基づく新しい1件の観測値の区間です。')
        if model.design.interactions or model.design.degrees or model.design.centers:
            notes.append('学習時と同じ平均中心化・ダミー変数化で、交互作用項と指定した次数までの多項式を自動計算します。')
    else:
        if 'portable' in record:
            from stats_program.portable_model import infer
            predicted, probs = infer(record['portable'], row)
            if probs is not None:
                scores = pd.Series(probs, index=record['portable']['classes'])
        elif metadata['method'] == 'classification':
            from stats_program.base_classifier_analyzer import predict_classes

            predictions, probabilities = predict_classes(record['model'], frame)
            predicted = predictions.iloc[0]
            scores = probabilities.iloc[0]
        else:
            predicted = record['model'].predict(frame)[0]
        if metadata['method'] == 'classification':
            label_text = lambda v: str(int(v)) if metadata.get('ordered') else str(v)
            answer['prediction'] = label_text(predicted)
            answer['probabilities'] = [{'class': label_text(label), 'probability': float(p)} for label, p in scores.items()]
            answer['predicted_probability'] = float(scores.loc[predicted])
            if metadata.get('model') == 'svm' and not metadata.get('ordered'):
                notes.append('SVMの確率は校正による推定値です。予測カテゴリと確率が最大のカテゴリが異なる場合があります。')
            notes.append('予測確率は、この1件が正解する実測の精度を表すものではありません。')
        else:
            answer['prediction'] = float(predicted)
            notes.append('RMSE・MAEはテストデータでの平均的な誤差であり、この1件の誤差範囲を保証しません。')
    if isinstance(answer['prediction'], float) and (not np.isfinite(answer['prediction'])):
        raise ValueError('有限の予測値を計算できませんでした。入力値を確認してください。')
    return _clean(answer)

# 手法別の分析処理で共通の結果構造と表示ラベル

def _analysis_parts(data, schema, config):
    method = config['method']
    target, predictors = (config.get('target'), config.get('predictors', []))
    color = '#2563eb' if method in ('descriptive', 'group', 'cross', 'glm', 'ols', 'binary_logit', 'correlation', 'paired', 'cfa', 'efa', 'pca') else '#16834a'
    notes = _active_warnings.get()
    result = {'row_count': len(_working), 'n': len(data), 'excluded': len(_working) - len(data), 'tables': [], 'graphs': _GraphList(), 'warnings': notes if notes is not None else [], 'preprocessing': []}
    tables, graphs, notes = (result['tables'], result['graphs'], result['warnings'])
    all_names = list(data.columns)
    aliases = {name: str(name) for name in all_names}
    category_codes = {}
    for name in all_names:
        if schema[name]['type'] == 'category':
            category_codes[name] = {v: str(v) for v in sorted(data[name].unique())}
    result['plot_labels'] = [{'label': a, 'name': n} for n, a in aliases.items()]
    result['category_labels'] = [{'variable': n, 'label': c, 'value': str(v)} for n, codes in category_codes.items() for v, c in codes.items()]
    return result, target, predictors, color

# 記述統計・群間比較・クロス集計

def _analyze_descriptive(data, schema, config):
    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs, notes = (result['tables'], result['graphs'], result['warnings'])
    if schema[target]['type'] == 'category':
        counts = data[target].value_counts()
        counts = counts[counts > 0]
        tables.append(_table('基本統計量', {
            '有効件数': len(data), '欠損数': result['excluded'], 'カテゴリ数': len(counts),
            '最頻値': '、'.join(map(str, counts[counts == counts.max()].index))
        }))
        tables.append(_table('度数分布', pd.DataFrame({
            'カテゴリ': counts.index, '度数': counts.values, '割合（%）': counts.values * 100 / len(data)
        })))
        return result
    from stats_program.statistical_dataset import StatisticalDataset
    dataset = StatisticalDataset(data, y=target, x=predictors or None)
    from stats_program.descriptive_analyzer import DescriptiveAnalyzer
    from stats_program.descriptive_visualizer import DescriptiveVisualizer
    if schema[target].get('scale_type') == 'ordinal':
        from stats_program.descriptive_analyzer import OrdinalDescriptiveAnalyzer
        from stats_program.descriptive_visualizer import OrdinalDescriptiveVisualizer
        analyzer = OrdinalDescriptiveAnalyzer(dataset)
        output = analyzer.analyze(scale=config.get('levels', ''), labels=config.get('value_labels', ''),
                                  width=config.get('box_width'), moments=config.get('moments', False)).results
        result['n'] = int(data.notna().any(axis=1).sum())
        result['excluded'] = len(data) - result['n']
        result['preprocessing'].extend([
            '有効行は1項目以上に回答した行です。各割合は項目ごとに欠損を除いて計算します。',
            '四分位数は累積割合が25%、50%、75%に初めて達する回答です。最小・最大は設定した順序に従います。',
            '上位・下位は尺度の両端から集計し、それ以外を中間とします。'])
        if config.get('moments'):
            result['preprocessing'].append('平均・標準偏差・分散は元の数値を等間隔とみなして計算します。')
        tables.extend(_table(title, frame) for title, frame in output.items())
        visualizer = OrdinalDescriptiveVisualizer(analyzer, report_style=True)
        _append_graphs(graphs, visualizer.individual_plots(color=color, figsize=(
            min(15, max(8, len(analyzer.labels)*.65)), max(4, len(data.columns)*.48+2))))
        return result
    bins = config.get('bins', 'auto')
    bins = 'auto' if bins == 'auto' else _integer(bins, '階級数', 1, 100)
    analyzer = DescriptiveAnalyzer(dataset, bins=bins)
    output = analyzer.analyze().results
    output['descriptive_stats']['Missing value'] = result['excluded']
    tables.extend([_table('基本統計量', output['descriptive_stats']), _table('度数分布', output['frequency_distribution'])])

    visualizer = DescriptiveVisualizer(analyzer, report_style=True)
    _append_graphs(graphs, _visualizer_plots(visualizer, color))
    return result

def _analyze_group(data, schema, config):
    # 選択された検定で分岐し、Welchでは群別統計・効果量・多重比較も構成する。
    test = config.get('group_test', 'welch')
    if test == 'jt':
        from stats_program.ordinal_tests import OrderedTrendAnalyzer
        from stats_program.nonparametric_visualizer import NonparametricGroupVisualizer
        from stats_program.statistical_dataset import StatisticalDataset
        result, target, predictors, color = _analysis_parts(data, schema, config)
        if schema[predictors[0]].get('scale_type') != 'ordinal':
            raise ValueError('傾向検定のグループには順序尺度を指定してください。')
        analyzer = OrderedTrendAnalyzer(StatisticalDataset(data, y=target, x=predictors))
        direction = config.get('direction', 'two-sided')
        output = analyzer.analyze(direction).results
        result['tables'].extend(_table(k, v) for k, v in output.items() if k != 'groups')
        result['preprocessing'].append('群は数値の昇順。対立仮説は' + {'greater':'増加','less':'減少','two-sided':'両側'}[direction] + '。同順位を補正した正規近似を使用します。')
        _append_graphs(result['graphs'], _visualizer_plots(NonparametricGroupVisualizer(analyzer), color))
        return result
    if test == 't_test':
        return _analyze_t_test(data, schema, config)
    if test not in ('welch', 'brunner_munzel', 'mann_whitney', 'kruskal'):
        raise ValueError('群間比較の検定方法が正しくありません。')
    if test != 'welch':
        return _analyze_nonparametric_group(data, schema, config)
    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs, notes = (result['tables'], result['graphs'], result['warnings'])
    from stats_program.statistical_dataset import StatisticalDataset
    dataset = StatisticalDataset(data, y=target, x=predictors or None)
    from stats_program.group_descriptive_analyzer import GroupDescriptiveAnalyzer, student_anova_effect_size, games_howell_comparisons
    from stats_program.group_descriptive_visualizer import GroupDescriptiveVisualizer
    analyzer = GroupDescriptiveAnalyzer(dataset)
    stats, groups = analyzer.describe_groups()
    tables.append(_table('グループ別基本統計量', stats))
    effect = None
    if len(stats) < 2 or (stats['count'] < 2).any() or (stats['var'] <= 0).any():
        notes.append('Welchの分散分析には2群以上、各群2件以上、各群の正の分散が必要です。Welch検定は表示しません。')
        if len(stats) >= 2 and len(data) > len(stats):
            effect = student_anova_effect_size([values for _, values in groups])
    else:
        output = analyzer.analyze().results
        tables.append(_table('Welchの分散分析', {k: v for k, v in output['anova_results'].items() if k != 'eta2'}))
        effect = output['student_anova_results']
    if effect is not None:
        tables.append(_table('効果量η²（通常の一元配置分散分析）', effect))
        notes.append('通常のη²=群間平方和／全平方和です。通常の一元配置分散分析のF値・自由度による式とも一致します。WelchのF値・自由度は使用しません。')
        if not np.isfinite(effect['eta2']):
            notes.append('全体の分散が0のため、η²は算出できません。')
    if len(stats) >= 2:
        comparisons = games_howell_comparisons(groups)
        comparison_table = _table('Games–Howell法による多重比較（有意水準5%）', comparisons)
        comparison_table['highlight_rows'] = (comparisons['判定'] == '有意差あり').tolist()
        tables.append(comparison_table)
        comparison_table['note'] = '平均差は群A−群Bです。95%CIは全群数と各ペアの自由度を用いた多重比較調整済みの同時信頼区間です。調整済みp値が0.05未満の行を薄いオレンジで表示します。'
        if (comparisons['判定'] == '算出不可').any():
            notes.append('Games–Howell法で、各群2件未満、または両群の分散が0などの比較は算出不可です。計算可能な組み合わせも、全群数を用いて多重比較を調整しています。')
    else:
        notes.append('Games–Howell法には2群以上が必要です。')
    visualizer = GroupDescriptiveVisualizer(analyzer, report_style=True)
    _append_graphs(graphs, _visualizer_plots(visualizer, color))
    return result

def _analyze_t_test(data, schema, config):
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.t_test_analyzer import TTestAnalyzer
    from stats_program.t_test_visualizer import TTestVisualizer

    result, target, predictors, color = _analysis_parts(data, schema, config)
    analyzer = TTestAnalyzer(StatisticalDataset(data, y=target, x=predictors))
    output = analyzer.analyze().results
    summary = output['group_summary']
    result['tables'].append(_table('グループ別基本統計量', summary))
    table = _table('独立2群のt検定（両側）', output['tests'])
    first, second = summary.index
    table['note'] = (f'平均差は「{first}」−「{second}」。95%CIは平均差の信頼区間です。'
                     'Studentは等分散を仮定し、Welchは等分散を仮定しません。'
                     'Cohenのdは平均差を合併標準偏差で割った共通の値です。'
                     'rは各検定のt値と自由度から t/√(t²+自由度) で換算した符号付き効果量です。')
    result['tables'].append(table)
    _append_graphs(result['graphs'], _visualizer_plots(TTestVisualizer(analyzer), color))
    return result

def _analyze_contingency(data, schema, config):
    from copy import copy
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.loglinear_analyzer import LogLinearAnalyzer
    from stats_program.rc_association_analyzer import RCAssociationAnalyzer
    from stats_program.loglinear_visualizer import LogLinearVisualizer
    from stats_program.rc_association_visualizer import RCAssociationVisualizer

    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, notes = result['tables'], result['warnings']
    layered = len(predictors) == 2
    names = {'independence': '独立', 'linear_by_linear': '線形×線形', 'saturated': '飽和',
             'rc1': 'RC(1)', 'rc2': 'RC(2)'}
    allowed = {'[A][B][C]', '[AB][C]', '[AC][B]', '[BC][A]', '[AC][BC]', '[AB][AC]',
               '[AB][BC]', '[AB][AC][BC]', '[ABC]'} if layered else set(names)
    models = config.get('models')
    if not isinstance(models, list) or not models or not set(models) <= allowed or len(set(models)) != len(models):
        raise ValueError('分割表に対応するモデルを選択してください。')
    sizes = data.nunique()
    if sizes.min() < 2:
        raise ValueError('欠損除外後に各変数に2カテゴリ以上必要です。')
    if 'linear_by_linear' in models and any(schema[n].get('scale_type') != 'ordinal' for n in data):
        raise ValueError('線形×線形には順序尺度の行・列を指定してください。')
    dataset = StatisticalDataset(data, y=target, x=predictors)
    adjustment = config.get('residual_adjustment', 'none')
    score = config.get('score_mode', 'equal')
    if score == 'custom':
        try:
            scores = [[float(x) for x in config[k].replace('、', ',').replace('，', ',').split(',')]
                      for k in ('row_scores', 'column_scores')]
        except (KeyError, ValueError):
            raise ValueError('行と列の得点をカンマ区切りで入力してください。')
        for values, col in zip(scores, [predictors[0], target]):
            if len(values) != sizes[col] or not np.isfinite(values).all() or not np.all(np.diff(values) > 0):
                raise ValueError(f'「{col}」の得点をカテゴリの昇順に{sizes[col]}個、重複なく指定してください。')
    elif score in ('equal', 'numeric'):
        scores = [score, score]
    else:
        raise ValueError('得点の設定が不正です。')
    fits, tests, rc = {}, None, None
    logkeys = [k for k in models if k not in ('rc1', 'rc2')]
    if logkeys:
        log = LogLinearAnalyzer(dataset, logkeys, row_scores=scores[0], column_scores=scores[1],
                                residual_adjustment=adjustment)
        output = log.analyze().results
        fits.update({k: output[k] for k in logkeys})
        tests = output['model_tests']
    ranks = [int(k[-1]) for k in models if k in ('rc1', 'rc2')]
    if ranks:
        if max(ranks)+2 > sizes.min():
            raise ValueError(f'欠損除外後の行・列にそれぞれ{max(ranks)+2}カテゴリ以上必要です。RCの次元を下げてください。')
        max_iter, starts = config.get('rc_max_iter',2500), config.get('rc_starts',8)
        if type(max_iter) != int or type(starts) != int or not 1 <= max_iter <= 10000 or not 1 <= starts <= 20:
            raise ValueError('RCの反復上限は1〜10000、初期値数は1〜20の整数を指定してください。')
        rc = RCAssociationAnalyzer(dataset, ranks, max_iter=max_iter, n_starts=starts)
        output = rc.analyze().results
        fits.update({f'rc{d}': output[f'rc{d}'] for d in ranks})
    obs = output['observed_counts']
    from stats_program.contingency_model_utils import summarize
    summary = summarize({k: fits[k] for k in models})
    successful = [k for k in models if fits[k]['converged']]
    comparison = summary.rename(index=names, columns={'G2':'G²', 'df':'自由度', 'p_value':'適合度p値',
        'pearson_chi2':'Pearson χ²', 'log_likelihood':'対数尤度', 'parameters':'パラメータ数',
        'converged':'収束'}).rename_axis('モデル')
    comparison.insert(0, '収束状態', comparison.pop('収束').map({True:'成功',False:'未収束'}))
    tables.append(_table('モデル比較', comparison))
    if len(successful) < len(models):
        tables[0]['warning_after'] = '未収束のモデルは適合度・検定・グラフから除外しました。' + (
            '収束したモデルの結果を表示しています。' if successful else '今回は全モデルが未収束です。分割表と推定状況を確認してください。')
    if len(successful) > 1:
        minima = comparison[['AIC', 'BIC']].min()
        tables[0]['highlight_cells'] = [
            [False] + [bool(key in minima and row[key] == minima[key]) for key in comparison]
            for _, row in comparison.iterrows()]
    tables[0]['note'] = 'AIC・BICは小さいほど良好です。適合度のp値が小さい場合はモデルの当てはまりに注意してください。自由度0では検定できません。'
    if tests is not None and not tests.empty:
        tests = tests.replace({'reduced': names, 'full': names})
        tables.append(_table('対数線形モデル間の尤度比検定', tests.rename(columns={
            'reduced':'縮小モデル','full':'拡張モデル','delta_G2':'ΔG²','df':'自由度差','p_value':'p値'})))
    def add(title, frame, model=None):
        if isinstance(frame, pd.DataFrame) and isinstance(frame.index, pd.MultiIndex):
            # Preserve both layer and row labels in the preview and CSV.
            labels = []
            for name in frame.index.names:
                while name in frame.columns or name in labels:
                    name += '（変数）'
                labels.append(name)
            frame = frame.rename_axis(labels).reset_index()
        if isinstance(frame, pd.Series) and frame.index.name:
            frame = frame.to_frame('得点' if frame.index.name != '得点' else '得点値')
        item = _table(title, frame)
        if model:
            item['model_key'] = model
        tables.append(item)
    add('分割表の診断', output['table_diagnostics'])
    tables[-1]['note'] = '期待度数は全変数の独立を仮定して計算しています。度数0のセルだけで未収束の原因は特定できません。'
    add('観測度数', obs)
    if not layered and successful:
        add('観測度数の局所オッズ比', fits[successful[0]]['observed_local_odds_ratios'])
        tables[-1]['note'] = '行・列の各値とその次のカテゴリで作る2×2表の比です。ゼロ除算は空欄です。'
    titles = {'expected_counts':'期待度数', 'residuals':'観測度数 − 期待度数',
              'pearson_residuals':'Pearson残差', 'deviance_residuals':'逸脱度残差',
              'adj_residuals':'調整済み残差', 'residual_p_value':'残差のp値（'+('Holm法・全セル' if adjustment=='holm' else '補正なし')+'）',
              'fitted_local_odds_ratios':'推定局所オッズ比', 'row_scores':'行得点', 'column_scores':'列得点',
              'association_parameters':'連関パラメータ φ'}
    messages = {'Expected counts below 5; asymptotic inference may be unreliable.':'期待度数5未満のセルがあります。',
                'Boundary or unidentified fit; nominal parameter counts, AIC and BIC require caution.':'境界解または識別困難な推定です。AIC・BICの解釈に注意してください。',
                'Some starts failed or reached different solutions.':'初期値によって収束状況や解が異なります。',
                'Zero cells: verify stability of the finite RC estimates.':'度数0のセルがあるためRC推定の安定性に注意してください。'}
    for k in models:
        fit = fits[k]
        prefix = names.get(k, k)+' ｜ '
        notes.extend(prefix+messages.get(w,w) for w in fit['warnings'])
        if 'phi' in fit:
            add(prefix+'連関パラメータ', {'φ':fit['phi']}, k)
        if 'converged_starts' in fit:
            add(prefix+'推定状況', {'収束状態':'成功' if fit['converged'] else '未収束',
                '初期値試行回数':len(fit['trials']), '収束成功回数':fit['converged_starts'],
                '最大反復回数（各試行）':fit['max_iter'], '採用解の反復回数':fit.get('iterations'),
                '収束解の目的関数の最大差':fit.get('objective_spread')}, k)
            if not fit['trials'].empty:
                add(prefix+'初期値ごとの推定記録', fit['trials'].rename(columns={
                    'start':'試行','origin':'初期値','iterations':'反復回数','gradient':'最大絶対勾配（1件あたり）',
                    'likelihood_change':'最終対数尤度変化（絶対値）','reason':'停止理由','selected':'採用','converged':'収束'}), k)
                tables[-1]['note'] = '収束した試行のうち、対数尤度が最大の解を採用します。反復上限に達した場合は詳細設定で上限を増やせます。'
        if not fit['converged']:
            tables[0]['warning_after'] += ' ' + prefix + fit['warnings'][0]
        for key, label in titles.items():
            if key in fit:
                add(prefix+label, fit[key], k)
    result['model_labels'] = {k:names.get(k,k) for k in models}
    result['interpretation'] = '残差は正なら期待より多く、負なら少ないことを示します。構造的ゼロは想定していません。'
    if ranks:
        result['interpretation'] += ' RC得点は順序を制約せず推定します。行と列の関連は各軸の得点の積にφを掛けた和で読みます。RCの次元間の尤度比検定は行いません。'
    if not successful:
        return result
    # A combined view shares the Pearson color scale across both model families.
    view = copy(log if logkeys else rc)
    view.results = dict(observed_counts=obs, model_comparison=summary, **fits)
    focus = config.get('graph_model', '')
    if focus and focus not in fits:
        raise ValueError('グラフの対象モデルを選び直してください。')
    if focus and focus not in successful:
        notes.append('指定したモデルが未収束のため、収束したモデルの比較グラフを表示します。')
        focus = ''
    cls = LogLinearVisualizer if logkeys else RCAssociationVisualizer
    vis = cls(view, models=[focus] if focus else successful, details=bool(focus))
    plots = dict(_visualizer_plots(vis, color))
    if rc and logkeys:
        for title, draw in _visualizer_plots(RCAssociationVisualizer(rc), color):
            if 'Axis ' in title or 'Category map' in title:
                plots[title] = draw
    chosen = []
    if focus:
        chosen = [t for t in plots if t.startswith(focus+' - ') or t.startswith('Observed counts')]
        if focus == 'rc2':
            chosen = [t for t in chosen if 'Axis ' not in t]
    else:
        chosen = ['Model comparison']
        chosen += [t for t in plots if 'Axis ' in t or 'Category map' in t]
        chosen += [t for t in plots if t.startswith('Observed counts') or t.endswith('Pearson residuals')]
        if not layered:
            chosen += [t for t in plots if t.endswith('Expected counts')][:max(0,MAX_GRAPHS-len(chosen))]
    page = int(config.get('graph_page', 1))
    pages = (len(chosen)+MAX_GRAPHS-1)//MAX_GRAPHS
    if page > pages and len(successful) < len(models):
        page = 1
    if not 1 <= page <= pages:
        raise ValueError(f'グラフのページは1〜{pages}を指定してください。')
    if pages > 1:
        notes.append(f'グラフは{page} / {pages}ページです。分析条件のページ番号を変更して再実行できます。')
    chosen = chosen[(page-1)*MAX_GRAPHS:page*MAX_GRAPHS]
    _append_graphs(result['graphs'], ((title, plots[title]) for title in chosen))
    result['graph_after_table'] = 0
    return result


def _analyze_ca(data, schema, config):
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.correspondence_analyzer import CorrespondenceAnalyzer
    result, col, rows, _ = _analysis_parts(data, schema, config)
    for name in (rows[0], col):
        missing = _working[name].dropna().drop_duplicates()
        missing = missing[~missing.isin(data[name])]
        if len(missing):
            result['warnings'].append(f'「{name}」の度数ゼロのカテゴリを除外しました：' +
                                      '、'.join(map(str, missing)))
    axes, row, column, counts = CorrespondenceAnalyzer(
        StatisticalDataset(data, y=col, x=rows)).analyze()
    result['tables'] = [_table('軸別統計量', axes), _table('行カテゴリ｜'+rows[0], row),
                        _table('列カテゴリ｜'+col, column), _table('実測度数', counts)]
    return result


def _analyze_cross(data, schema, config):
    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs, notes = (result['tables'], result['graphs'], result['warnings'])
    from stats_program.statistical_dataset import StatisticalDataset
    dataset = StatisticalDataset(data, y=target, x=predictors or None)
    from stats_program.crosstab_analyzer import CrosstabAnalyzer
    from stats_program.crosstab_visualizer import CrosstabVisualizer
    analyzer = CrosstabAnalyzer(dataset)
    if min(analyzer.cross_table.shape) < 2:
        raise ValueError('クロス集計・独立性検定には、各変数に2種類以上のカテゴリが必要です。')
    output = analyzer.analyze().results
    from statsmodels.stats.multitest import multipletests
    raw = output['residual_p_value']
    adjusted = multipletests(raw.to_numpy().ravel(), method='holm')[1]
    p_values = {'none':raw, 'holm':pd.DataFrame(adjusted.reshape(raw.shape),
                                               index=raw.index, columns=raw.columns)}
    titles = {'cross_table':'クロス集計（実測度数）', 'expected':'クロス集計（期待度数）',
              'row_ratio':'クロス集計（行%）', 'column_ratio':'クロス集計（列%）',
              'chi_squared':'カイ二乗検定', 'cramer_v':'CramérのV',
              'std_residuals':'標準化残差', 'adj_residuals':'調整済み残差',
              'none':'残差のp値（補正なし）', 'holm':'残差のp値（Holm補正後）'}
    def add_cross(key, value):
        item = _table(titles[key], value)
        item['cross_key'] = key
        if key == 'chi_squared':
            item['note_after'] = 'カイ二乗検定とCramérのVはYates補正なしのPearsonのカイ二乗統計量から計算しています。'
        tables.append(item)
    add_cross('cross_table', output['cross_table'])
    add_cross('expected', pd.DataFrame(analyzer.expected_counts, index=raw.index, columns=raw.columns))
    for key in ('row_ratio', 'column_ratio'):
        add_cross(key, 100 * output[key])
    for key in ('chi_squared', 'cramer_v', 'std_residuals', 'adj_residuals'):
        add_cross(key, output[key])
    for key in ('none', 'holm'):
        add_cross(key, p_values[key])
    if all(schema[n].get('scale_type') == 'ordinal' for n in data):
        tables.append(_table('順序尺度間の関連と線形傾向', analyzer.ordinal_association()))
        result['preprocessing'].append('行・列とも数値の昇順です。線形傾向検定は観測された各段階に等間隔の得点を与えます。')
    if (analyzer.expected_counts < 5).any():
        notes.append('期待度数が5未満のセルがあります。カイ二乗近似による検定結果の解釈に注意してください。')
    visualizer = CrosstabVisualizer(analyzer, report_style=True)
    _append_graphs(graphs, _visualizer_plots(visualizer, color))
    return result

# 最小二乗法（OLS）の回帰と予測用モデル情報

def _ordinal_modes(schema, config, result):
    modes = config.get('ordinal_modes', {})
    names = [n for n in config['predictors'] if schema[n].get('scale_type') == 'ordinal']
    labels = {'numeric':'元の数値（等間隔を仮定）', 'dummy':'ダミー変数（最低段階が基準）',
              'cumulative':'累積ダミー変数（係数は隣接段階の差）'}
    if not isinstance(modes, dict) or set(modes)-set(names) or any(m not in labels for m in modes.values()):
        raise ValueError('順序尺度の説明変数の設定を確認してください。')
    selected = {n: modes.get(n, 'numeric') for n in names}
    result['preprocessing'].extend(f'{n}：{labels[m]}' for n,m in selected.items())
    return selected


def _analyze_categorical_logit(data, schema, config):
    multi = config['method'] == 'multinomial_logit'
    if multi:
        from stats_program.multinomial_logit_analyzer import MultinomialLogitAnalyzer as Analyzer
        from stats_program.multinomial_logit_visualizer import MultinomialLogitVisualizer as Visualizer
    else:
        from stats_program.ordinal_logit_analyzer import OrdinalLogitAnalyzer as Analyzer
        from stats_program.ordinal_logit_visualizer import OrdinalLogitVisualizer as Visualizer
    from stats_program.statistical_dataset import StatisticalDataset
    result, target, predictors, _ = _analysis_parts(data, schema, config)
    analyzer = Analyzer(StatisticalDataset(data, y=target, x=predictors),
        categorical=[n for n in predictors if schema[n]['type']=='category'],
        ordinal_modes=_ordinal_modes(schema, config, result))
    output = (analyzer.analyze(reference=config.get('reference')) if multi else analyzer.analyze()).results
    model = analyzer.model
    if multi:
        result['preprocessing'].append(f'目的変数の基準カテゴリ：{model.levels[0]}。他の説明変数を固定し、説明変数が1単位増えたときの「比較カテゴリの確率 ÷ 基準カテゴリの確率」の倍率がオッズ比です。')
    else:
        result['preprocessing'].extend([
            '目的変数の順序（低→高）：' + ' < '.join(map(str, model.levels)),
            '比例オッズモデル。係数が正なら上の段階に入るオッズが増えます。共通の切片の代わりに各境界の閾値を推定します。'])
    for name, levels in model.design.category_levels.items():
        if name not in model.design.cumulative:
            result['preprocessing'].append(f'{name}：基準カテゴリ {levels[0]}')
    for title, value in output.items():
        table = _table(title, value)
        if title.startswith('比例オッズ'):
            table['note'] = '各境界で個別に二値ロジスティック回帰を行いました。係数の方向や大きさの違いを確認する参考表です。仮定の正式な検定ではありません。'
        result['tables'].append(table)
    if not multi and analyzer.failed:
        result['warnings'].append('分離・収束不良で境界別係数を推定できません：'+'、'.join(analyzer.failed))
    metrics = output['モデル適合度']
    result['_prediction_record'] = {'model': model, 'metadata': {
        'method': config['method'], 'target': target,
        'features': _prediction_features(data, predictors, schema, ordinal=True),
        'evaluation': '推定に使ったデータへの当てはまり。予測は確率が最大のカテゴリです。',
        'metrics': {k: metrics[k] for k in ('McFaddenの疑似R²','AIC','BIC')}}}
    rows = len(model.columns) * (len(model.levels)-1 if multi else 1)
    _append_graphs(result['graphs'], Visualizer(analyzer).individual_plots(
        color='#2563eb', figsize=(8, max(4.5, min(30, rows*.4)))))
    return result


def _analyze_glm(data, schema, config):
    from stats_program.glm_analyzer import GLMAnalyzer
    from stats_program.glm_visualizer import GLMVisualizer
    from stats_program.statistical_dataset import StatisticalDataset
    result, target, predictors, color = _analysis_parts(data, schema, config)
    family = config.get('family', 'gaussian')
    if (family == 'binomial') != (schema[target]['type'] == 'category'):
        raise ValueError('二項分布には2値の質的変数、それ以外には数値の目的変数が必要です。')
    analyzer = GLMAnalyzer(StatisticalDataset(data, y=target, x=predictors),
        ordinal_modes=_ordinal_modes(schema, config, result),
        categorical=[k for k in predictors if schema[k]['type'] == 'category'])
    r = analyzer.analyze(family=family, event=config.get('event')).results
    fit = r['model']
    result['preprocessing'].append('一般化線形モデル：' + analyzer.labels[family] + '。切片あり。')
    if family == 'binomial':
        result['preprocessing'].append(f"イベント（1）＝{config['event']}、該当件数＝{int(r['observed'].sum())}")
    for name, levels in r['design'].category_levels.items():
        if name not in r['design'].cumulative:
            result['preprocessing'].append(f'「{name}」の基準カテゴリ：{levels[0]}')
    dispersion = fit.pearson_chi2 / fit.df_resid
    result['tables'].append(_table('モデル適合度', {'分析件数': len(data), '対数尤度': fit.llf,
        'AIC': fit.aic, '逸脱度（切片のみ）': fit.null_deviance, '残差逸脱度': fit.deviance,
        '残差自由度': fit.df_resid, 'Pearson χ² / 残差自由度': dispersion}))
    result['tables'].append(_table('回帰係数', r['coefficients'].rename_axis('項目')))
    result['tables'][-1]['note'] = '先頭は切片です。信頼区間はWald法です。'
    if family == 'poisson' and dispersion > 1.5:
        result['warnings'].append('過分散の可能性があります。標準誤差が過小になることがあります。')
    _append_graphs(result['graphs'], _visualizer_plots(GLMVisualizer(analyzer), color))
    return result


def _analyze_binary_logit(data, schema, config):
    from stats_program.binary_logit_analyzer import BinaryLogitAnalyzer
    from stats_program.binary_logit_visualizer import BinaryLogitVisualizer
    from stats_program.statistical_dataset import StatisticalDataset
    result, target, predictors, color = _analysis_parts(data, schema, config)
    analyzer = BinaryLogitAnalyzer(StatisticalDataset(data, y=target, x=predictors),
        ordinal_modes=_ordinal_modes(schema, config, result),
        categorical=[k for k in predictors if schema[k]['type'] == 'category'])
    r = analyzer.analyze(event=config.get('event'), focal=config.get('focal')).results
    null, event = r['classes']
    positives = int(r['observed'].sum())
    summary, lr = r['summary'], r['likelihood_ratio_test']
    result['preprocessing'].append(f'目的変数「{target}」のイベント（1）＝{event}、非イベント（0）＝{null}。切片を含む最尤推定。')
    levels = {k:v for k,v in r['model'].design.category_levels.items() if k not in r['model'].design.cumulative}
    if levels:
        result['preprocessing'].append('説明変数の基準カテゴリ：' + '、'.join(f'{k}＝{v[0]}' for k,v in levels.items()))
    fixed = '、'.join(f'{k}＝{v}' for k,v in r['fixed'].items())
    result['preprocessing'].append('予測確率の横軸：' + r['focal'] + ('。他の変数の固定値：' + fixed if fixed else ''))
    tables = result['tables']
    tables.append(_table('モデル適合度', {'分析件数': len(data), 'イベント数': positives,
        '非イベント数': len(data)-positives, '対数尤度（切片のみ）': summary['null_log_likelihood'],
        '対数尤度': summary['log_likelihood'], '逸脱度': -2*summary['log_likelihood'],
        'McFaddenの疑似R²': summary['mcfadden_r_squared'], 'AIC': summary['aic'], 'BIC': summary['bic'],
        '尤度比χ²': lr['chi2'], '自由度': lr['df'], '尤度比検定のp値': lr['p']}))
    coeff = r['coefficients'].rename(columns={'b':'係数B','beta':'標準偏差あたりのB','p':'p値',
        'odds_ratio':'オッズ比','odds_ratio_ci_lower':'OR 95%下限','odds_ratio_ci_upper':'OR 95%上限'})
    tables.append(_table('回帰係数とオッズ比', coeff.rename_axis('項目')))
    tables[-1]['note'] = 'const は切片です。オッズ比は他の変数を固定したときの1単位増加または基準カテゴリとの比較です。信頼区間はWald法です。'
    tables.append(_table('分類表（判定閾値 0.5）', r['confusion']))
    tables.append(_table('予測性能', r['metrics']))
    tables[-1]['note'] = '推定に使用した同じデータで評価しています。未知のデータに対する性能は過大評価される可能性があります。'
    tables.append(_table('キャリブレーション（予測確率の分位別）', r['calibration']))
    if not r['high_vif'].empty:
        result['warnings'].append('VIFが高い説明変数があります。' + '、'.join(r['high_vif'].index))
    _append_graphs(result['graphs'], _visualizer_plots(BinaryLogitVisualizer(analyzer), color))
    return result

def _analyze_ols(data, schema, config):
    from stats_program.ols_analyzer import OLSAnalyzer
    from stats_program.ols_visualizer import OLSVisualizer
    from stats_program.statistical_dataset import StatisticalDataset

    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs, notes = result['tables'], result['graphs'], result['warnings']
    degrees = config.get('degrees', {})
    if not isinstance(degrees, dict):
        raise ValueError('多項式の次数の指定が不正です。')
    dataset = StatisticalDataset(data, y=target, x=predictors)
    analyzer = OLSAnalyzer(
        dataset, categorical=[name for name in predictors if schema[name]['type'] == 'category'],
        ordinal_modes=_ordinal_modes(schema, config, result),
        interactions=config.get('interactions', []), squares=config.get('squares', []),
        degrees=degrees, center_numeric=config.get('center_numeric', False),
    )
    analysis = analyzer.analyze().results

    model = analysis['model']
    design = model.design
    centers, degrees, interactions = design.centers, design.degrees, design.interactions
    X = analysis['design_matrix']
    observed, fitted_values, residuals = (analysis['observed'], analysis['fitted_values'], analysis['residuals'])
    summary = analysis['summary']
    metrics = {'R²': summary['r_squared'], '残差標準誤差': summary['residual_standard_error']}
    prediction_record = {'model': model, 'metadata': {
        'method': config['method'], 'target': target, 'interactions': interactions,
        'features': _prediction_features(data, predictors, schema, ordinal=True),
        'evaluation': '学習データへの当てはまり（未知データでの精度ではありません）', 'metrics': metrics,
    }}
    tables.append(_table('回帰モデルの要約', {
        'R': summary['r'], 'R²': metrics['R²'], '調整済みR²': summary['adjusted_r_squared'],
        '残差標準誤差': metrics['残差標準誤差'],
    }))
    coefficients = analysis['coefficients']
    coefficient_table = _table('回帰係数', coefficients)
    high_vif = [f"{name}（VIF {'∞' if np.isposinf(value) else format(value, '.4g')}）"
                for name, value in analysis['high_vif'].items()]
    if high_vif:
        coefficient_table['warning_after'] = (
            'VIFが10以上の項があります。多重共線性により回帰係数の推定が不安定な可能性があります。'
            + '対象：' + '、'.join(high_vif)
        )
    tables.append(coefficient_table)
    anova = analysis['anova'].rename(
        columns={'df': '自由度', 'sum_sq': '平方和', 'mean_sq': '平均平方', 'f': 'F', 'p': 'p'},
        index={'regression': '回帰', 'residual': '残差', 'total': '全体'},
    )
    tables.append(_table('分散分析表', anova))
    encoded_alias = [str(name) for name in X.columns]
    tables.append(_table('ダミー変数化後の列', pd.DataFrame({'列名': encoded_alias})))
    tables.append(_row_table(config, '予測・残差', pd.DataFrame({
        'CSV行番号': observed.index + 2, '実測値': observed, '予測値': fitted_values, '残差': residuals,
    })))
    if centers:
        result['preprocessing'].append('欠損除外後の平均で量的説明変数を中心化してから、交互作用・多項式を計算しています。')
        tables.append(_table('平均中心化に使った平均', centers))
    if degrees:
        result['preprocessing'].append('多項式の次数：' + '、'.join(f'{name}（{degree}次）' for name, degree in degrees.items()))
        notes.append('多項式を含む変数の傾きは値によって変わります。一次項の係数は、その変数がモデル上で0の点（中心化時は学習時の平均）における傾きです。交互作用は選んだ2変数の一次項同士の積を追加します。')
    if analysis['interaction_tests']:
        tests = [{'交互作用': ' × '.join(test['variables']), '展開列数': test['column_count'],
                  'F値': test['f'], '自由度（分子）': test['df_num'],
                  '自由度（分母）': test['df_denom'], 'p値': test['p']}
                 for test in analysis['interaction_tests']]
        tables.append(_table('交互作用項の同時F検定', pd.DataFrame(tests)))
        result['preprocessing'].append('主効果をすべて残し、指定した2変数の交互作用を追加しています。質的変数は基準カテゴリを除くダミー列に変換し、対応する列の積を追加します。')
        result['preprocessing'].append('交互作用：' + '、'.join(' × '.join(pair) for pair in interactions))
        notes.append('交互作用を含む主効果の係数は、相手の量的変数がモデル上で0（中心化時は学習時の平均）／質的変数が基準カテゴリのときの効果です。betaは展開後の各列を個別に標準化した係数です。同時F検定は他の項を残して当該交互作用の全係数が0かを検定し、各p値の多重比較補正は行いません。')
    for name, levels in design.category_levels.items():
        if name in design.cumulative:
            continue
        result['preprocessing'].append(f'{name}：基準カテゴリ {levels[0]} を除いてダミー変数化')
    visualizer = OLSVisualizer(analyzer)
    _append_graphs(graphs, _visualizer_plots(visualizer, color))
    result['_prediction_record'] = prediction_record
    return result

# 機械学習の回帰・分類で共通の学習設定と前処理の説明

def _supervised_options(data, predictors, schema, config, model_keys):
    method, target = config['method'], config['target']
    key = config.get('model', model_keys[0])
    if key not in model_keys:
        raise ValueError('モデルの種類が不正です。')
    seed = _integer(config.get('seed', 42), '乱数シード', 0, 4294967295)
    evaluation = config.get('evaluation', 'holdout')
    if evaluation not in ('holdout', 'kfold', 'repeated'):
        raise ValueError('評価方法を確認してください。')
    fraction = float(config.get('test_fraction', 0.2)) if evaluation == 'holdout' else 0.2
    if not math.isfinite(fraction) or not 0.1 <= fraction <= 0.5:
        raise ValueError('テストデータの割合は10〜50%にしてください。')
    depth = config.get('max_depth')
    depth = (3 if key == 'boosting' else 10) if depth in (None, '') else _integer(depth, '木の最大深さ', 1, 20)
    trees = _integer(config.get('n_estimators', 100), '木の本数', 10, 500)
    features = config.get('max_features', 'sqrt')
    if features not in ('sqrt', 'log2', None, 1.0):
        raise ValueError('分岐で使う変数数の指定が不正です。')
    scale = bool(config.get('scale', True))
    requested_degrees = config.get('degrees', {})
    if not isinstance(requested_degrees, dict):
        raise ValueError('多項式の次数の指定が不正です。')
    degrees = {}
    for name, value in requested_degrees.items():
        if name not in predictors or schema[name]['type'] != 'numeric':
            raise ValueError('次数は選択済みの量的説明変数に指定してください。')
        degree = _integer(value, f'「{name}」の次数', 1, 5)
        if degree > 1:
            degrees[name] = degree
    if degrees:
        _guard_expansion(data, predictors, schema, degrees)
    y = data[target]
    ntest = math.ceil(len(data) * fraction) if evaluation == 'holdout' else 0
    max_nodes = min(2 * (len(data) - ntest) - 1, 2 ** (depth + 1) - 1)
    class_count = y.nunique() if method == 'classification' else 1
    model_options = {'max_depth': depth} if key in ('tree', 'forest', 'boosting') else {}
    if key == 'forest':
        factor = 10*(class_count-1) if method=='classification' and schema[target].get('scale_type')=='ordinal' else 8+class_count
        if max_nodes * trees * factor > 5_000_000:
            raise ValueError('ランダムフォレストの推定メモリ規模が上限を超えます。木の本数・最大深さ・行数を減らしてください。')
        model_options.update(n_estimators=trees, max_features=features)
    if key == 'boosting':
        learning_rate = config.get('learning_rate')
        try:
            rate = 0.1 if learning_rate in (None, '') else float(learning_rate)
        except (ValueError, TypeError, OverflowError):
            raise ValueError('学習率は0.01〜1にしてください。') from None
        if isinstance(learning_rate, bool) or not 0.01 <= rate <= 1:
            raise ValueError('学習率は0.01〜1にしてください。')
        trees_per_stage = class_count if class_count > 2 else 1
        if max_nodes * trees * trees_per_stage * 9 > 5_000_000:
            raise ValueError('勾配ブースティング決定木の推定メモリ規模が上限を超えます。木の本数・最大深さ・行数を減らしてください。')
        model_options.update(n_estimators=trees, learning_rate=rate)
    return key, seed, fraction, model_options, scale, degrees


def _ml_modes(data, schema, config, result, degrees):
    modes = config.get('ml_modes', {})
    labels = {'numeric':'元の数値', 'ordinal':'段階番号（0始まり）', 'rank':'学習データの平均順位',
              'onehot':'One-Hot', 'cumulative':'累積ダミー'}
    expanded = dict(schema)
    if not isinstance(modes, dict):
        raise ValueError('順序尺度の設定を確認してください。')
    for n,m in modes.items():
        if n not in config['predictors'] or schema[n].get('scale_type')!='ordinal' or m not in labels or n in degrees:
            raise ValueError('順序尺度の説明変数と変換方法を確認してください。')
        result['preprocessing'].append(f'{n}：{labels[m]}')
        if m in ('onehot','cumulative'):
            expanded[n] = {'type':'category'}
    _guard_expansion(data, config['predictors'], expanded, degrees)
    return modes


def _describe_supervised_preprocessing(result, scale, degrees, unseen_categories):
    notes = result['warnings']
    result['preprocessing'].append('学習データのみでカテゴリ変換' + ('・標準化を学習' if scale else 'を学習（標準化なし）'))
    if degrees:
        result['preprocessing'].append('多項式の次数：' + '、'.join(f'{name}（{degree}次）' for name, degree in degrees.items()))
        if scale:
            result['preprocessing'].append('多項式の展開後に、各量的な項を標準化しました。')
    for name in unseen_categories:
        notes.append(f'{name}：テストデータに学習時にないカテゴリがあり、対応するダミー変数をすべて0として処理しました。')


# クラスタリングの割当・中心・評価結果の表示

def _analyze_cluster(data, schema, config):
    from stats_program.cluster_analyzer import ClusterAnalyzer
    from stats_program.cluster_visualizer import ClusterVisualizer
    from stats_program.statistical_dataset import StatisticalDataset

    result, _, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs, notes = result['tables'], result['graphs'], result['warnings']
    k = _integer(config.get('clusters', 3), 'クラスタ数', 2, min(len(data) - 1, 30))
    seed = _integer(config.get('seed', 42), '乱数シード', 0, 4294967295)
    categorical = [name for name in predictors if schema[name]['type'] == 'category']
    dataset = StatisticalDataset(data, x=predictors)
    method = config.get('cluster_method','kmeans')
    if method!='kmeans':
        from stats_program.cluster_analyzer import MixedClusterAnalyzer
        from stats_program.cluster_visualizer import MixedClusterVisualizer
        analyzer = MixedClusterAnalyzer(dataset,n_clusters=k,random_state=seed)
        output = analyzer.analyze(categorical=categorical,ordinal=_ordinal_names(schema,predictors),method=method).results
        result['preprocessing'].append('Gower距離は量的変数を範囲で、順序尺度を段階番号の範囲で正規化し、質的変数は不一致を1とします。定数列を除き等しい重みで平均します。')
        result['preprocessing'].append('K-medoids（代表点と割り当てを交互に更新）' if method=='medoids' else '階層型クラスタリング（群平均法）')
        tables.extend(_table(title,frame) for title,frame in output.items())
        _append_graphs(graphs,_visualizer_plots(MixedClusterVisualizer(analyzer),color))
        return result
    analyzer = ClusterAnalyzer(dataset, n_clusters=k, random_state=seed)
    analysis = analyzer.analyze(categorical=categorical).results

    silhouette = analysis['silhouette']
    sampled, sample_size = silhouette['sampled'], silhouette['sample_size']
    mean_score = analysis['Silhouette Score'].iat[0, 0]
    result['silhouette'] = silhouette
    if sampled:
        notes.append(f'シルエット評価は全{len(data):,}件中{sample_size:,}件の標本による近似です（シード{seed}）。未評価行のスコアは空欄です。エルボー法も同じ標本を使用します。')
    if mean_score is None:
        notes.append('標本内に評価可能なクラスタ構成がないため、シルエットスコアを算出できませんでした。')
    centers = analysis['Cluster Centers'].T.rename_axis('説明変数')
    names = [str(name) for name in centers.index]
    tables.append(_table('前処理後の説明変数', pd.DataFrame({'列名': names})))
    tables.append(_table('クラスタ中心（標準化後）', centers))
    sizes = analysis['Cluster Sizes'].set_index('Cluster')['Size']
    tables.append(_table('クラスタ件数', sizes))
    tables.append(_table('シルエット評価', {
        '平均シルエットスコア': mean_score, '評価件数': sample_size, '全件数': len(data),
        '方式': '標本による近似' if sampled else '全件',
    }))
    labeled = analysis['original_data'].copy()
    labeled.insert(0, 'CSV行番号', labeled.index + 2)
    labeled['クラスタ'] = analysis['model'].labels_
    labeled['シルエットスコア'] = analysis['Silhouette Samples']['Silhouette Score']
    tables.append(_row_table(config, 'クラスタ割当データ', labeled.reset_index(drop=True)))
    result['preprocessing'].append('カテゴリをダミー変数化し、分析対象データ全体で標準化')
    elbow = analysis['elbow'].rename(columns={'n_clusters': 'クラスタ数', 'inertia': '慣性'})
    tables.append(_table('エルボー法', elbow))
    _append_graphs(graphs, _visualizer_plots(ClusterVisualizer(analyzer), color))
    return result


# 機械学習の回帰・分類と予測用モデル情報

def _supervised_plan(data, schema, config):
    from stats_program.split_plan import get_plan
    classification = config['method'] == 'classification'
    target = config['target']
    ordered = classification and schema[target].get('scale_type') == 'ordinal'
    if ordered:
        omitted = set(_working[target].dropna().unique()) - set(data[target].unique())
        if omitted:
            raise ValueError('順序分類の学習データには全段階が必要です。特徴量の欠損により除外された段階：'+
                             '、'.join(str(int(x)) for x in sorted(omitted))+'。特徴量を見直してください。')
    seed = _integer(config.get('seed',42), '乱数シード', 0, 4294967295)
    evaluation = config.get('evaluation','holdout')
    if evaluation not in ('holdout','kfold','repeated'):
        raise ValueError('評価方法を確認してください。')
    cv = evaluation != 'holdout'
    fraction = None if cv else float(config.get('test_fraction',.2))
    if not cv and not .1 <= fraction <= .5:
        raise ValueError('テストデータの割合は10〜50%にしてください。')
    folds = _integer(config.get('folds',5),'分割数',2,10) if cv else None
    repeats = _integer(config.get('repeats',10),'反復回数',2,20) if evaluation=='repeated' else 1
    stratified = classification and config.get('cv_split' if cv else 'holdout_split') != 'plain'
    scope = (_dataset_id, target, tuple(config['predictors']))
    return get_plan(data[target], classification, ordered, seed, fraction, folds, repeats, stratified, scope)


def _split_preview(config):
    from stats_program.split_plan import describe_plan
    if config.get('dataset_id') != _dataset_id or config.get('method') not in ('regression','classification'):
        raise ValueError('データと予測課題を確認してください。')
    data, schema = _frame(config)
    plan = _supervised_plan(data, schema, config)
    target = config['target']
    result = describe_plan(plan, data[target], config['method']=='classification', len(_working), plan.parts[-1][0])
    result['values'] = _working[target].tolist()
    result['n'] = len(data)
    return result


def _cross_validation(result, data, schema, config, analyzer, categorical, scale, degrees, modes, seed):
    from stats_program.cross_validation import validate_and_refit, boxplots, effect_summary, effect_plot
    from stats_program.ml_preprocessing import feature_names
    folds = _integer(config.get('folds', 5), '分割数', 2, 10)
    repeated = config['evaluation'] == 'repeated'
    repeats = _integer(config.get('repeats', 10), '反復回数', 2, 20) if repeated else 1
    target, predictors = config['target'], config['predictors']
    classification = config['method'] == 'classification'
    ordered = classification and schema[target].get('scale_type') == 'ordinal'
    X, y = data[predictors], data[target]
    stratified = classification and config.get('cv_split') != 'plain'
    summary, details, pipeline, unseen, samples = validate_and_refit(
        analyzer, X, y, categorical, scale, degrees, modes, classification,
        ordered or config.get('ordinal_evaluation', False), folds, repeats, seed, stratified)
    label = ('反復' if repeated else '') + ('層化' if stratified else '通常のKFold・' if classification else '') + f'{folds}分割交差検証'
    if repeated:
        label += f'（{repeats}反復）'
    if classification and not stratified and y.value_counts().min() == 1:
        result['preprocessing'].append('1件だけのカテゴリは、その1件を検証する分割では学習できず、必ず誤分類となります。')
    result['cv_count'] = len(details)
    result['preprocessing'].append(f'{label}。各分割の学習データで前処理とモデルを学習し、検証データで評価しました。')
    _describe_supervised_preprocessing(result, scale, degrees, unseen)
    if classification and (ordered or config.get('ordinal_evaluation')):
        result['preprocessing'].append('段階誤差の順序（低→高）：' +
                                       ' < '.join(str(int(v)) for v in sorted(pd.to_numeric(y.unique()))))
    result['preprocessing'].append('新規予測・保存用のモデルは、評価後に有効な全件で再学習しました。')
    tables = result['tables']
    tables.append(_table('交差検証の評価', summary))
    tables[-1]['note'] = (f'検証データでの全{len(details)}回の評価を等しく扱い、指標ごとに算出できた値の平均と'
                          '標本標準偏差を表示します。分割間のばらつきであり、平均の標準誤差ではありません。')
    tables.append(_table('分割ごとの評価', details))

    scores = details[summary.index]
    for start in range(0, len(summary), 6):
        block = scores.iloc[:, start:start+6]
        title = '交差検証の箱ひげ図（◆ 平均・縦線 中央値）'
        if len(summary) > 6:
            title += f' {start//6+1}/{math.ceil(len(summary)/6)}'
        result['graphs'].append(_render_graph(title, lambda: boxplots(block)))

    importance = config.get('model') in ('tree', 'forest', 'boosting')
    effects = effect_summary(pipeline, degrees, samples, importance)
    names = feature_names(pipeline.named_steps['preprocessor'], degrees)
    if effects is None:
        tables.append(_table('全件再学習後の説明変数', pd.DataFrame({'列名': names})))
        tables[-1]['note'] = 'RBFカーネルのSVMでは説明変数ごとの係数や変数重要度を直接取得できません。'
    else:
        metric, full, stability, draws = effects
        title = '全件再学習後の' + metric
        tables.append(_table(title, full))
        note = ('木の分岐による不純度の減少に基づく重要度です。順位は対象ごとに計算します。'
                if importance else '前処理後の各列の係数です。切片と閾値は含みません。尺度が異なる列の絶対値は単純に比較できません。')
        included = set(full['説明変数'])
        excluded = [str(n) for n in names if n not in included]
        if excluded:
            note += '定数・従属列として除外した列：' + '、'.join(excluded)
        tables[-1]['note'] = note
        limit = '（全件再学習時の絶対値上位25件）' if len(full) > 25 else ''
        result['graphs'].append(_render_graph(title + limit, lambda: effect_plot(metric, full)))
        title = '交差検証における' + metric + 'の安定性'
        tables.append(_table(title, stability))
        tables[-1]['note'] = ('各分割の学習モデルで対象と列名が一致する値を集計しました。存在しない列は除外し、'
                              '標準偏差は有効回数が2回以上の場合に表示します。分割ごとに前処理の尺度や基準カテゴリが変わる場合があります。')
        result['graphs'].append(_render_graph(title + limit + '（◆ 平均・縦線 中央値）',
                                              lambda: effect_plot(metric, full, draws)))
    result['_prediction_record'] = {'model': pipeline, 'metadata': {
        'method': config['method'], 'model': config.get('model', 'logistic' if classification else 'linear'),
        'target': target, 'ordered': ordered,
        'features': _prediction_features(X, predictors, schema, ordinal=True),
        'evaluation': label + 'の平均値（予測モデルは全件で再学習）',
        'metrics': summary['平均値'].to_dict(),
    }}
    return result


def _analyze_regression(data, schema, config):
    from stats_program.decision_tree_regressor_analyzer import DecisionTreeRegressorAnalyzer
    from stats_program.decision_tree_regressor_visualizer import DecisionTreeRegressorVisualizer
    from stats_program.gradient_boosting_analyzers import GradientBoostingRegressorAnalyzer
    from stats_program.knn_regressor_analyzer import KNNRegressorAnalyzer
    from stats_program.knn_regressor_visualizer import KNNRegressorVisualizer
    from stats_program.ridge_regression_analyzer import RidgeRegressionAnalyzer
    from stats_program.ridge_regression_visualizer import RidgeRegressionVisualizer
    from stats_program.linear_regression_ML_analyzer import LinearRegressionMLAnalyzer
    from stats_program.linear_regression_ML_visualizer import LinearRegressionMLVisualizer
    from stats_program.random_forest_regressor_analyzer import RandomForestRegressorAnalyzer
    from stats_program.random_forest_regressor_visualizer import RandomForestRegressorVisualizer
    from stats_program.regression_visualizer import RegressionVisualizer
    from stats_program.statistical_dataset import StatisticalDataset

    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs = result['tables'], result['graphs']
    key, seed, fraction, options, scale, degrees = _supervised_options(
        data, predictors, schema, config, ('linear', 'ridge', 'knn', 'tree', 'forest', 'boosting'))
    dataset = StatisticalDataset(data, y=target, x=predictors)
    if key == 'ridge':
        alpha = config.get('alpha', 1.0)
        options['alpha'] = 1.0 if alpha == '' else alpha
    if key == 'knn':
        neighbors = config.get('n_neighbors', 5)
        options['n_neighbors'] = 5 if neighbors == '' else neighbors
    regressors = {
        'knn': KNNRegressorAnalyzer,
        'ridge': RidgeRegressionAnalyzer,
        'linear': LinearRegressionMLAnalyzer, 'tree': DecisionTreeRegressorAnalyzer,
        'forest': RandomForestRegressorAnalyzer, 'boosting': GradientBoostingRegressorAnalyzer,
    }
    analyzer = regressors[key](dataset, test_size=fraction, random_state=seed, **options)
    analyzer.split_plan = _supervised_plan(data, schema, config)
    categorical = [name for name in predictors if schema[name]['type'] == 'category']
    modes = _ml_modes(data, schema, config, result, degrees)
    if config.get('evaluation', 'holdout') != 'holdout':
        return _cross_validation(result, data, schema, config, analyzer, categorical, scale, degrees, modes, seed)
    analysis = analyzer.analyze(standardize=scale, categorical=categorical, degrees=degrees, ordinal_modes=modes).results

    Xtrain = analysis['training_data']
    training_design = analysis['training_design']
    test = analysis['test_results']
    pipeline = analysis['pipeline']
    diagnostics = analysis['diagnostics']
    metric = analysis['metrics'].rename(index={'train': '学習', 'test': 'テスト'})
    name_alias = [str(name) for name in training_design.columns]
    tables.append(_table('前処理後の説明変数', pd.DataFrame({'列名': name_alias})))
    _describe_supervised_preprocessing(result, scale, degrees, diagnostics['unseen_test_categories'])
    result['train_count'], result['test_count'] = len(Xtrain), len(test)

    tables.append(_table('回帰モデルの評価', metric))
    result['_prediction_record'] = {'model': pipeline, 'metadata': {
        'method': config['method'], 'model': key, 'target': target,
        'features': _prediction_features(Xtrain, predictors, schema, ordinal=True),
        'evaluation': '学習に使わなかったテストデータでの評価',
        'metrics': {
            'テストR²': None if diagnostics['constant_test_target'] else metric.loc['テスト', 'R²'],
            'テストRMSE': metric.loc['テスト', 'RMSE'], 'テストMAE': metric.loc['テスト', 'MAE'],
        },
    }}

    visualizers = {
        'knn': KNNRegressorVisualizer, 'ridge': RidgeRegressionVisualizer, 'linear': LinearRegressionMLVisualizer, 'tree': DecisionTreeRegressorVisualizer,
        'forest': RandomForestRegressorVisualizer, 'boosting': RegressionVisualizer,
    }
    visualizer = visualizers[key](analyzer, report_style=True)
    plots = _visualizer_plots(visualizer, color)
    _append_graphs(graphs, islice(plots, 2))
    if diagnostics['many_features']:
        result['warnings'].append('学習件数に対して説明変数が多いため、過学習に注意してください。')
    if diagnostics['constant_test_target']:
        result['warnings'].append('テストデータの目的変数が一定のため、R²の解釈に注意してください。')
    _append_graphs(graphs, plots)
    prediction = test.rename(columns={'observed': '実測値', 'predicted': '予測値', 'residual': '残差'})
    prediction.insert(0, 'CSV行番号', test.index + 2)
    tables.append(_row_table(config, 'テストデータの予測結果', prediction))
    _model_tables(analyzer.model, name_alias, tables, include_intercept=key in ('linear', 'ridge'))
    return result


def _analyze_classification(data, schema, config):
    from stats_program.base_classifier_visualizer import BaseClassifierVisualizer
    from stats_program.decision_tree_classifier_analyzer import DecisionTreeClassifierAnalyzer
    from stats_program.decision_tree_classifier_visualizer import DecisionTreeClassifierVisualizer
    from stats_program.gradient_boosting_analyzers import GradientBoostingClassifierAnalyzer
    from stats_program.logistic_regression_classifier_analyzer import LogisticRegressionClassifierAnalyzer
    from stats_program.logistic_regression_classifier_visualizer import LogisticRegressionClassifierVisualizer
    from stats_program.random_forest_classifier_analyzer import RandomForestClassifierAnalyzer
    from stats_program.random_forest_classifier_visualizer import RandomForestClassifierVisualizer
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.svm_classifier_analyzer import SVMClassifierAnalyzer
    from stats_program.svm_classifier_visualizer import SVMClassifierVisualizer

    result, target, predictors, color = _analysis_parts(data, schema, config)
    tables, graphs, notes = result['tables'], result['graphs'], result['warnings']
    ordered = schema[target].get('scale_type') == 'ordinal'
    keys = ('logistic', 'tree', 'forest', 'svm', 'boosting')
    key, seed, fraction, options, scale, degrees = _supervised_options(
        data, predictors, schema, config, keys + (('ordered_logit','ordered_probit') if ordered else ()))
    dataset = StatisticalDataset(data, y=target, x=predictors)
    classifiers = {
        'logistic': LogisticRegressionClassifierAnalyzer, 'tree': DecisionTreeClassifierAnalyzer,
        'forest': RandomForestClassifierAnalyzer, 'svm': SVMClassifierAnalyzer,
        'boosting': GradientBoostingClassifierAnalyzer,
    }
    if ordered:
        from stats_program.ordinal_classifier_analyzer import OrdinalClassifierAnalyzer
        from stats_program.ordinal_classifier_visualizer import OrdinalClassifierVisualizer
        link = {'ordered_logit':'logit','ordered_probit':'probit'}.get(key)
        base = None if link else classifiers[key](dataset, random_state=seed, **options)._create_model()
        analyzer = OrdinalClassifierAnalyzer(dataset, base, link, test_size=fraction, random_state=seed)
    else:
        analyzer = classifiers[key](dataset, test_size=fraction, random_state=seed, **options)
    analyzer.split_plan = _supervised_plan(data, schema, config)
    notes.extend(analyzer.split_plan.warnings)
    categorical = [name for name in predictors if schema[name]['type'] == 'category']
    modes = _ml_modes(data, schema, config, result, degrees)
    if config.get('evaluation', 'holdout') != 'holdout':
        return _cross_validation(result, data, schema, config, analyzer, categorical, scale, degrees, modes, seed)
    analysis = analyzer.analyze(scale=scale, categorical=categorical, degrees=degrees, ordinal_modes=modes).results

    pipeline = analysis['pipeline']
    classifier = pipeline.named_steps['model']
    Xtrain = analysis['training_data']
    training_design = analysis['training_design']
    test = analysis['test_results']
    names = [str(name) for name in training_design.columns]
    tables.append(_table('前処理後の説明変数', pd.DataFrame({'列名': names})))
    _describe_supervised_preprocessing(result, scale, degrees, analysis['unseen_test_categories'])
    result['train_count'], result['test_count'] = len(Xtrain), len(test)
    labels = classifier.classes_
    if ordered:
        result['preprocessing'].extend([
            '順序分類（低→高）：'+' < '.join(str(int(v)) for v in labels),
            '順序回帰で段階別確率を推定。定数・従属列は除外します。' if link else
            f'各境界を超える確率を{len(labels)-1}個の二値モデルで推定し、単調減少になるよう等張回帰で補正します。',
            '最大確率の段階を予測します。誤差は段階番号の差です。RPSは累積確率の二乗誤差を境界数で平均します。'])
        tables.append(_table('順序分類の評価', analysis['metrics']))
        tables.append(_table('混同行列（行：実測、列：予測）', analysis['Confusion Matrix']))
        tables[-1]['note'] = 'グラフの緑は正解、黄は1段階、橙は2段階、赤は3段階以上の誤差です。'
        tables.append(_table('分類評価（適合率・再現率・F1）', analysis['Classification Report']))
        prediction = test.rename(columns={'observed':'実測値','predicted':'予測値','correct':'正解'})
        prediction.insert(0,'CSV行番号', test.index+2)
        tables.append(_row_table(config, 'テストデータの予測結果', prediction.reset_index(drop=True)))
        _append_graphs(graphs, OrdinalClassifierVisualizer(analyzer).individual_plots(color=color, figsize=(8, max(5,len(labels)*.42))))
        result['_prediction_record'] = {'model':pipeline,'metadata':{
            'method':'classification','model':key,'ordered':True,'target':target,
            'features':_prediction_features(Xtrain,predictors,schema,ordinal=True),
            'evaluation':'学習に使わなかったテストデータでの評価',
            'metrics':{'テスト'+k:analysis['metrics'].loc[k,'テスト'] for k in ('正解率','±1段階以内正解率','MAE（段階）','二乗重み付きκ')}}}
        return result
    if key == 'logistic':
        result['preprocessing'].append('ロジスティック回帰係数の対応：' + (f'係数1は {labels[1]}（対 {labels[0]}）' if len(labels) == 2 else '、'.join(f'係数{i + 1}は {label}' for i, label in enumerate(labels))))

    accuracy = analysis['accuracy']
    cm = analysis['Confusion Matrix']
    tables.append(_table('正解率', {'学習': accuracy['train'], 'テスト': accuracy['test']}))
    if config.get('ordinal_evaluation'):
        from stats_program.ordinal_classifier_analyzer import OrdinalClassifierAnalyzer
        metrics, delta, levels = OrdinalClassifierAnalyzer.evaluate_nominal(analyzer, test)
        result['preprocessing'].append('通常分類の予測を数値の昇順で追加評価（低→高）：' +
                                       ' < '.join(str(int(v)) for v in levels))
        tables.append(_table('順序を考慮した追加評価', metrics))
        tables[-1]['note'] = '誤差は段階番号の差です。RPSは累積確率の二乗誤差を境界数で平均します。'
        test = test.assign(**{'段階誤差（予測−実測）': delta})
    tables.append(_table('混同行列（行：実測、列：予測）', cm))
    tables.append(_table('分類評価（適合率・再現率・F1）', analysis['Classification Report']))
    visualizers = {
        'logistic': LogisticRegressionClassifierVisualizer, 'tree': DecisionTreeClassifierVisualizer,
        'forest': RandomForestClassifierVisualizer, 'svm': SVMClassifierVisualizer,
        'boosting': BaseClassifierVisualizer,
    }
    visualizer = visualizers[key](analyzer, report_style=True, pca_boundary=config.get('pca_boundary', True))
    plots = _visualizer_plots(visualizer, color)
    _append_graphs(graphs, islice(plots, 2 if visualizer.shows_pca_boundary else 1))
    if visualizer.shows_pca_boundary:
        notes.append('PCA決定境界は2次元の主成分で別途学習した可視化用モデルです。上記のテスト評価は元の説明変数で学習したモデルの値です。')

    prediction = test.rename(columns={'observed': '実測値', 'predicted': '予測値', 'correct': '正解'})
    prediction.insert(0, 'CSV行番号', test.index + 2)
    tables.append(_row_table(config, 'テストデータの予測結果', prediction))
    _model_tables(classifier, names, tables, include_intercept=key == 'logistic')
    _append_graphs(graphs, plots)
    result['_prediction_record'] = {'model': pipeline, 'metadata': {
        'method': config['method'], 'model': key, 'target': target,
        'features': _prediction_features(Xtrain, predictors, schema, ordinal=True),
        'evaluation': '学習に使わなかったテストデータでの評価',
        'metrics': {'テスト正解率': accuracy['test'], 'テストF1（macro）': analysis['macro_f1']},
    }}
    return result

# 相関・偏相関の係数、p値、有効標本サイズの表示

def _correlation_table(title, coefficients, pvalues):
    table = _table(title, coefficients)
    significant = np.isfinite(coefficients.to_numpy()) & np.isfinite(pvalues.to_numpy()) & (pvalues.to_numpy() < .05)
    np.fill_diagonal(significant, False)
    # 表示上の先頭列には変数名が入るため、係数の着色位置を1列ずらす。
    table['highlight_cells'] = [[False] + row.tolist() for row in significant]
    table['note'] = '薄いオレンジは5%水準で有意（両側p<0.05・多重比較補正なし）。対角・算出不可のセルは対象外です。'
    return table


def _ordinal_names(schema,names):
    return [n for n in names if schema[n].get('scale_type')=='ordinal']


def _matrix_settings(schema,names,method,result):
    ordinal = _ordinal_names(schema,names)
    labels = {'mixed':'混合相関','polychoric':'ポリコリック相関','spearman':'Spearman順位相関','pearson':'Pearson相関'}
    if method not in labels:
        raise ValueError('相関行列の種類を確認してください。')
    result['preprocessing'].append('相関行列：'+labels[method]+'（全選択項目に回答した行を使用）')
    if method in ('mixed','polychoric'):
        result['preprocessing'].append('順序尺度は数値の昇順。潜在正規分布を仮定し、周辺度数から閾値を求めて相関を近似最尤推定します。量的同士はPearson、量的と順序はポリシリアル、順序同士はポリコリックです。')
        if ordinal:
            result['preprocessing'].append('順序尺度：'+'、'.join(ordinal))
    return ordinal


def _analyze_reliability(data,schema,config):
    from stats_program.reliability_analyzer import ReliabilityAnalyzer
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.scale_visualizer import ScaleVisualizer
    result,_,names,color = _analysis_parts(data,schema,config)
    method = config.get('matrix_method','pearson')
    ordinal = _matrix_settings(schema,names,method,result)
    reverse = config.get('reverse',[])
    analyzer = ReliabilityAnalyzer(StatisticalDataset(data,x=names))
    output = analyzer.analyze(ordinal=ordinal,reverse=reverse,method=method,agreement=config.get('agreement',False)).results
    if reverse:
        result['preprocessing'].append('逆転項目（観測最小値＋最大値−回答値）：'+'、'.join(reverse))
    result['tables'].extend(_table(k,v) for k,v in output.items())
    result['tables'][0]['note']='元の得点のαと修正I-T相関は逆転処理後の得点で計算します。ωは選択した相関行列に対する1因子の最小二乗推定です。3項目未満や不適解では空欄です。'
    result['tables'][1]['note']='修正I-T相関は当該項目と残りの合計点の相関です。削除後に1項目だけになる場合はαを計算しません。'
    if np.linalg.eigvalsh(output['項目間相関'])[0] < -1e-7:
        result['warnings'].append('推定した項目間相関行列が半正定値ではありません。相関行列に基づくαの解釈には注意し、項目や尺度を見直してください。')
    if (output['項目分析']['修正I-T相関']<0).any():
        result['warnings'].append('修正I-T相関が負の項目があります。項目の内容と得点の向きを確認してください。')
    _append_graphs(result['graphs'],_visualizer_plots(ScaleVisualizer(analyzer),color))
    return result


def _analyze_correlation(data, schema, config):
    from statistical_extension_display import correlation_notes
    from stats_program.correlation_analyzer import CorrelationAnalyzer
    from stats_program.correlation_visualizer import CorrelationVisualizer, PartialCorrelationVisualizer
    from stats_program.partial_correlation_analyzer import PartialCorrelationAnalyzer
    from stats_program.statistical_dataset import StatisticalDataset

    result, _, names, color = _analysis_parts(data, schema, config)
    method, controls = config.get('correlation_type', 'pearson'), config.get('controls', [])
    if method in ('mixed','polychoric'):
        from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer
        from stats_program.scale_visualizer import ScaleVisualizer
        analyzer = ScaleMatrixAnalyzer(StatisticalDataset(data,x=names))
        analysis = analyzer.analyze(method=method,ordinal=_matrix_settings(schema,names,method,result)).results
        result['tables'].extend([_table('相関係数行列',analysis['matrix']),_table('組み合わせ別の相関係数の種類',analysis['types'])])
        result['tables'][0]['note']='係数のみを推定します。偏相関とp値は算出しません。'
        if np.linalg.eigvalsh(analysis['matrix'])[0]<-1e-7:
            result['warnings'].append('組み合わせごとに推定した相関行列が半正定値ではありません。主成分分析・因子分析に使う場合は項目を見直してください。')
        _append_graphs(result['graphs'],_visualizer_plots(ScaleVisualizer(analyzer),color))
        return result
    title = {'pearson': 'Pearson', 'spearman': 'Spearman', 'kendall': 'Kendall τ-b'}.get(method)
    analyzer = CorrelationAnalyzer(StatisticalDataset(data, x=names))
    analysis = analyzer.analyze(method).results
    coefficients, pvalues, sizes = analysis['coefficients'], analysis['pvalues'], analysis['sample_sizes']
    result['warnings'].extend(correlation_notes(analysis['diagnostics']))
    result['usage_text'] = '通常の相関はペアワイズ除外です。有効標本サイズは組み合わせごとの行列を確認してください。欠損・無限値はペアごとに除外します。'
    result['warnings'].append('相関・偏相関は因果関係を意味しません。各p値に多重比較補正は行っていません。')
    result['preprocessing'].extend([result['usage_text'], '相関・偏相関は因果関係を意味しません。各p値に多重比較補正は行っていません。対角の相関係数は表示上1、p値は空欄です。'])
    result['tables'].extend([_correlation_table(f'{title}相関係数行列', coefficients, pvalues), _table('相関のp値行列（多重比較補正なし）', pvalues), _table('相関の有効標本サイズ行列', sizes)])

    visualizer = CorrelationVisualizer(analyzer, title=f'{title}相関係数')
    _append_graphs(result['graphs'], _visualizer_plots(visualizer, color))
    if controls:
        dataset = StatisticalDataset(data, x=names + controls)
        partial_analyzer = PartialCorrelationAnalyzer(dataset)
        adjusted = partial_analyzer.analyze(method, controls=controls).results
        partial, partial_p = adjusted['coefficients'], adjusted['pvalues']
        n, df, excluded = adjusted['n'], adjusted['df'], adjusted['excluded']
        result['warnings'].extend(correlation_notes(adjusted['diagnostics']))
        description = '順位変換に基づくSpearman偏相関' if method == 'spearman' else 'Pearson偏相関（線形回帰の残差法）'
        result['preprocessing'].append(f'{description}：分析対象・統御変数すべてに共通の完全ケースを使用。n={n}、除外={excluded}、統御変数k={len(controls)}、t検定の自由度n−k−2={df}。統御変数：' + '、'.join(controls))
        if method == 'spearman':
            result['preprocessing'].append('Spearman偏相関は共通の完全ケース内で全対象・統御変数を平均順位に変換してから残差法を適用します。p値は順位変換後の近似的なt検定です。')
        result['tables'].extend([_table('偏相関の分析条件', {'方法': description, '使用標本サイズ': n, '除外行数': excluded, '統御変数': '、'.join(controls), '統御変数数k': len(controls), '自由度': df}), _correlation_table('偏相関係数行列', partial, partial_p), _table('偏相関のp値行列（多重比較補正なし）', partial_p)])

        visualizer = PartialCorrelationVisualizer(partial_analyzer, title=description)
        _append_graphs(result['graphs'], _visualizer_plots(visualizer, color))
    elif method == 'kendall':
        result['preprocessing'].append('Kendall τ-bは通常の相関のみ対応し、偏相関には対応していません。')
    return result


# 独立群・対応のあるデータのノンパラメトリック検定

def _analyze_nonparametric_group(data, schema, config):
    from statistical_extension_display import DESCRIPTIVE_LABELS, display_dunn, display_test, test_notes
    from stats_program.brunner_munzel_analyzer import BrunnerMunzelAnalyzer
    from stats_program.kruskal_wallis_analyzer import KruskalWallisAnalyzer
    from stats_program.mann_whitney_analyzer import MannWhitneyAnalyzer
    from stats_program.nonparametric_visualizer import NonparametricGroupVisualizer
    from stats_program.statistical_dataset import StatisticalDataset

    result, target, predictors, color = _analysis_parts(data, schema, config)
    group_name = predictors[0]
    test = config['group_test']
    dataset = StatisticalDataset(data, y=target, x=group_name)
    if test == 'brunner_munzel':
        analyzer = BrunnerMunzelAnalyzer(dataset)
        analysis = analyzer.analyze().results
        title, kind = 'Brunner–Munzel検定', 'two_sample'
    elif test == 'mann_whitney':
        analyzer = MannWhitneyAnalyzer(dataset)
        analysis = analyzer.analyze().results
        title, kind = 'Mann–Whitney U検定', 'two_sample'
    else:
        analyzer = KruskalWallisAnalyzer(dataset)
        analysis = analyzer.analyze(dunn=config.get('dunn', True)).results
        title, kind = 'Kruskal–Wallis検定', 'kruskal'
    descriptive = analysis['descriptive'].rename(columns=DESCRIPTIVE_LABELS)
    result['tables'].append(_table('群別記述統計', descriptive))
    result['tables'].append(_table(title, display_test(kind, analysis['test'])))
    result['warnings'].extend(test_notes(kind, analysis['diagnostics']))
    result['preprocessing'].append('目的変数・群分け変数の欠損・無限値の行を除外します。検定を正規性検定の結果から自動選択することはありません。')
    comparisons = analysis.get('comparisons')
    if comparisons is not None:
        comparison_table = _table('Dunnの多重比較（Holm補正・有意水準5%）', display_dunn(comparisons))
        comparison_table['highlight_rows'] = (comparisons['decision'] == 'significant').tolist()
        result['tables'].append(comparison_table)
        result['preprocessing'].append('Dunn検定：全群を合わせた平均順位と同順位補正を使用。zの向きは群A−群B。全組み合わせの両側p値をHolm法で補正します。全体検定の有意性によらず実行します。')

    _append_graphs(result['graphs'], _visualizer_plots(NonparametricGroupVisualizer(analyzer), color))
    return result


def _analyze_paired(data, schema, config):
    from statistical_extension_display import DESCRIPTIVE_LABELS, display_test, test_notes
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.wilcoxon_signed_rank_analyzer import WilcoxonSignedRankAnalyzer
    from stats_program.nonparametric_visualizer import WilcoxonSignedRankVisualizer

    result, first, predictors, color = _analysis_parts(data, schema, config)
    method = config.get('paired_test', 'wilcoxon')
    if method != 'wilcoxon':
        from stats_program.ordinal_tests import PairedRankAnalyzer
        from stats_program.nonparametric_visualizer import TransitionVisualizer
        analyzer = PairedRankAnalyzer(StatisticalDataset(data, y=first, x=predictors))
        output = analyzer.analyze(method, config.get('posthoc', True)).results
        result['tables'].extend(_table(k, v) for k, v in output.items())
        result['preprocessing'].append('全選択項目に回答した行を使用。上昇は第2変数が第1変数より大きい場合です。符号検定では同値を除き、全て同値ならp値は算出しません。')
        if method == 'sign':
            if '推移表（行＝第1変数、列＝第2変数）' in output:
                _append_graphs(result['graphs'], _visualizer_plots(TransitionVisualizer(analyzer), color))
            else:
                result['warnings'].append('50段階を超えるため推移表とグラフは省略しました。')
        elif len(data) <= 10 or len(data.columns) <= 6:
            result['warnings'].append('Friedman検定は標本数や項目数が少ないとχ²近似の精度が低くなる場合があります。')
        return result
    second = predictors[0]
    decimals = config.get('difference_decimals')
    decimals = None if decimals in (None, '') else _integer(decimals, '差の丸め桁数', 0, 12)
    dataset = StatisticalDataset(data, y=first, x=second)
    analyzer = WilcoxonSignedRankAnalyzer(dataset)
    analysis = analyzer.analyze(decimals=decimals).results
    result['warnings'].extend(test_notes('paired', analysis['diagnostics'], decimals))
    descriptive_table = analysis['descriptive'].rename(columns=DESCRIPTIVE_LABELS)
    descriptive_table = descriptive_table.set_axis([first, second, f'差（{second}−{first}）'])
    result['tables'].extend([_table('対応のある2変数と差の記述統計', descriptive_table), _table('Wilcoxon符号付順位検定', display_test('paired', analysis['test']))])
    visualizer = WilcoxonSignedRankVisualizer(analyzer)
    if len(analysis['pairs']) > visualizer.max_line_pairs:
        result['preprocessing'].append('個体の変化の線は固定シード42で抽出した200ペアのみ表示します。検定・記述統計・箱ひげ図には全有効ペアを使用します。')
    _append_graphs(result['graphs'], _visualizer_plots(visualizer, color))
    return result


# 探索的因子分析・主成分分析の表、グラフ、解説

def _analyze_sem(data, schema, config):
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.sem_analyzer import SEMAnalyzer
    from stats_program.sem_visualizer import SEMVisualizer
    result, _, names, color = _analysis_parts(data, schema, config)
    analyzer = SEMAnalyzer(StatisticalDataset(data, x=names))
    args = {k:config[k] for k in ('assignments','paths','bootstrap','seed','compare','loadings') if k in config}
    ordinal = _ordinal_names(schema,names)
    estimator = config.get('estimator','auto')
    if estimator=='auto':
        estimator = 'dwls' if ordinal else 'ml'
    tables = analyzer.analyze(**args,ordinal=ordinal,estimator=estimator).results
    notes = result['preprocessing']
    notes.append('完全ケース・平均構造なし。各因子の先頭負荷量は1、未指定の共分散は0。95%区間は非標準化推定値。Bootstrapはパーセンタイル95%区間。')
    if estimator=='ml':
        notes.append('正規最尤法（ML、共分散の分母 N）。標準誤差は期待情報行列。RMSEAには90%区間を併記。')
    else:
        if ordinal:
            _matrix_settings(schema,names,'polychoric' if len(ordinal)==len(names) else 'mixed',result)
            notes.append('順序項目は分散1の潜在連続変数として扱います。閾値は周辺度数から推定し、量的変数は元の単位を使用します。')
        notes.append('非加重最小二乗法（ULS）' if estimator=='uls' else '対角重み付き最小二乗法（DWLS）。各標本統計量の漸近分散の逆数で重み付けします。')
        notes.append('標準誤差はサンドイッチ推定。χ²は平均・分散による近似補正、CFI・TLI・RMSEAも補正値に基づきます。WLSMVとは仕様が異なります。')
        if args.get('compare') is not None:
            notes.append('モデル比較では除外する係数が0という仮説を指定モデルのWald検定で評価します。')
    result['warnings'].extend(analyzer.warnings)
    for title, frame in tables.items():
        result['tables'].append(_table(title, frame))
    _append_graphs(result['graphs'], _visualizer_plots(SEMVisualizer(analyzer), color))
    return result


def _analyze_cfa(data, schema, config):
    from stats_program.statistical_dataset import StatisticalDataset
    from stats_program.cfa_analyzer import CFAAnalyzer
    from stats_program.cfa_visualizer import CFAVisualizer

    result, _, names, color = _analysis_parts(data, schema, config)
    analyzer = CFAAnalyzer(StatisticalDataset(data, x=names))
    ordinal = _ordinal_names(schema, names)
    if ordinal:
        _matrix_settings(schema, names, 'polychoric' if len(ordinal) == len(names) else 'mixed', result)
        result['preprocessing'].append('非加重最小二乗法（ULS）。順序項目の負荷量・R²・誤差分散は潜在連続変数に対する値です。')
        result['preprocessing'].append('χ²は平均・分散補正（ULSMV型）の近似値です。p値とRMSEAは補正χ²、CFI・TLIは対象モデルと独立モデルの補正χ²から算出します。')
    tables = analyzer.analyze(assignments=config.get('assignments'), ordinal=ordinal,
                              correlated=config.get('correlated', True)).results
    for title, frame in tables.items():
        result['tables'].append(_table(title, frame))
    fit = tables['モデル適合度'].iloc[0]
    if not fit['自由度']:
        result['warnings'].append('自由度が0のため、モデル全体の適合度を検定できません。')
    elif ordinal and pd.isna(fit['χ²']):
        result['warnings'].append('相関の境界値や推定情報の不足によりχ²を補正できません。SRMRと残差相関を確認してください。')
    elif pd.isna(fit['CFI']):
        result['warnings'].append('独立モデルのχ²が自由度以下のため、CFI・TLIを算出できません。')
    _append_graphs(result['graphs'], _visualizer_plots(CFAVisualizer(analyzer), color))
    return result


def _analyze_efa(data, schema, config):
    from efa import max_factors
    from stats_program.factor_analyzer import FactorAnalyzer
    from stats_program.factor_visualizer import FactorVisualizer
    from stats_program.statistical_dataset import StatisticalDataset

    result, _, names, color = _analysis_parts(data, schema, config)
    mode = config.get('factor_mode', 'auto')
    factors = _integer(config.get('factors'), '因子数', 1, max_factors(len(names))) if mode == 'manual' else None
    dataset = StatisticalDataset(data, x=names)
    analyzer = FactorAnalyzer(dataset)
    matrix_method = config.get('matrix_method','pearson')
    ordinal = _matrix_settings(schema,names,matrix_method,result)
    rotation = config.get('rotation', 'promax')
    analysis = analyzer.analyze(mode=mode, factors=factors, rotation=rotation, matrix_method=matrix_method,ordinal=ordinal).results
    recommended, limit, count = analysis['recommended'], analysis['factor_limit'], analysis['requested']
    fit = analysis['solution']
    notes = result['warnings']
    diagnostic_messages = {
        'low_kmo': 'KMOが0.60未満です。変数の組み合わせが共通因子にまとまるか慎重に解釈してください。',
        'weak_correlations': '変数間に絶対値0.30以上の相関がありません。共通構造が弱い可能性があります。',
        'high_correlation': '絶対値0.95以上の相関を持つ変数があります。内容の重複を確認してください。',
        'small_sample': '有効標本数が比較的少なく、推定が不安定になり得ます。標本数だけで妥当性は判断できません。',
    }
    notes.extend(diagnostic_messages[code] for code in analysis['diagnostics'])
    if recommended > limit:
        notes.append(f'推奨は{recommended}因子ですが、モデルの自由度を確保できる上限は{limit}因子です。手動で1〜{limit}因子を指定できます。')
    if recommended == 0:
        notes.append('平行分析では0因子が推奨されました。共通構造が弱い可能性があります。手動指定で再分析できます。')
    if analysis['extraction_error'] is not None:
        notes.append(f"因子を抽出できませんでした。{analysis['extraction_error']}")
    result['tables'].append(_table('分析結果の概要', {
        '変数数': analysis['p'], '有効標本数': analysis['n'], '欠損・無限値による除外行数': result['excluded'],
        '推奨因子数（目安）': recommended, '抽出した因子数': count if fit else '抽出なし',
        '決定方法': '自動（平行分析）' if mode == 'auto' else f'手動（{count}因子）',
        '因子抽出法': '主因子法（PAF）',
        '回転法': (rotation.capitalize() if count > 1 else '回転なし（1因子）') if fit else '未実施',
        'KMO': analysis['kmo'],
    }))
    if fit:
        labels = [f'因子{i+1}' for i in range(count)]
        _efa_loading_tables(result['tables'], names, labels, fit, rotation)
    parallel = analysis['parallel_analysis']
    components = parallel.index.to_numpy()
    eigenvalues, reference = parallel['eigenvalue'].to_numpy(), parallel['reference'].to_numpy()

    table = _table('平行分析', pd.DataFrame({
        '成分番号': components, '実データの固有値': eigenvalues, 'ランダム基準値': reference,
    }))
    repetitions = analysis['parallel_repetitions']
    table['note'] = f'推奨は{recommended}因子です。独立な乱数データ{repetitions}回の95パーセンタイルを上回った成分を数えました。通常のPearson相関行列の固有値で、抽出後の寄与率とは異なります。推奨値は目安です。'
    result['tables'].append(table)
    _append_graphs(result['graphs'], _visualizer_plots(FactorVisualizer(analyzer), color))
    result['graph_after_table'] = len(result['tables']) - 1
    if fit:
        table = _table('共通性', pd.DataFrame({
            '変数': names, '共通性': fit['communalities'].to_numpy(),
            '注意': ['説明される分散が少ない（0.20未満）' if low else '' for low in fit['low_communality']],
        }))
        table['note'] = '共通性は因子で説明される各変数の分散の割合です。' + ('Promaxでは因子間相関も考慮します。' if count > 1 and rotation == 'promax' else '')
        result['tables'].append(table)
        if count > 1:
            table = _table('因子間相関', fit['factor_correlations'].set_axis(labels).set_axis(labels, axis=1))
            table['note'] = 'Varimaxは直交回転のため、因子間相関は0に固定されます。' if rotation == 'varimax' else 'Promax回転では因子間の相関を認めています。因子同士が関連している場合、完全に独立した特徴とは限りません。'
            result['tables'].append(table)
            if fit['high_factor_correlation']:
                notes.append('絶対値0.85以上の因子間相関があります。因子を分けて解釈できるか確認してください。')
    if matrix_method!='pearson':
        result['tables'][result['graph_after_table']]['note']=f'各列を独立に並べ替え、選択した相関行列で{repetitions}回計算した固有値の95パーセンタイルを基準にしています。'
        result['tables'].append(_table('分析に使用した相関行列',analysis['correlation']))
    notes.append('変数選択や因子数で結果は変わります。因子の符号を一括反転しても同じ構造を表せます。')
    result['interpretation'] = ('各因子で負荷量が大きい項目を読み、共通する特徴を考えて名前を付けてみましょう。因子はデータから推定したもので、特徴の実在を証明するものではありません。'
                                if fit else '平行分析の実データとランダム基準を比べ、変数の組み合わせや因子数を検討できます。')
    return result


def _efa_loading_tables(tables, names, labels, fit, rotation='promax'):
    pattern = fit['pattern'].to_numpy()
    membership, salient, order = fit['primary_factor'], fit['salient'], fit['item_order']
    for factor, label in enumerate(labels):
        items = [i for i in order if membership[i] == factor + 1 and salient[i, factor]]
        table = _table(label, pd.DataFrame({
            '変数': [names[i] for i in items], '因子負荷量': pattern[items, factor],
        }))
        if not items:
            table['note'] = 'この因子を主な所属先とする絶対負荷量0.30以上の項目はありません。'
        table['decimals'] = 3
        tables.append(table)
    weak = [names[i] for i in range(len(names)) if not salient[i].any()]
    if weak:
        tables.append(_table('関連の弱い項目', pd.DataFrame({'変数': weak})))
    cross = [(names[i], '、'.join(f'{labels[j]} ({pattern[i,j]:.3f})' for j in np.flatnonzero(salient[i])))
             for i in range(len(names)) if np.count_nonzero(salient[i]) > 1]
    if cross:
        table = _table('複数因子に関連する項目', pd.DataFrame(cross, columns=['変数', '関連する因子']))
        table['note'] = '絶対負荷量0.30以上の因子を表示しています。因子別一覧では絶対負荷量が最大の因子に載せています。'
        tables.append(table)
    table = _table('因子負荷量行列（パターン行列）', pd.DataFrame(
        pattern[order], index=[names[i] for i in order], columns=labels))
    table['loading_matrix'] = True
    table['decimals'] = 3
    table['note_after'] = '因子負荷量は各変数と因子との関連の強さを表します。絶対値が大きいほど関連が強く、負の値は逆方向を表します。絶対値0.30以上は着色し、0.40以上は太字で表示します。' + ('Promaxのパターン負荷量は単純な相関係数とは異なります。' if len(labels) > 1 and rotation == 'promax' else '')
    tables.append(table)


def _analyze_pca(data, schema, config):
    from stats_program.pca_analyzer import PCAAnalyzer
    from stats_program.pca_visualizer import PCAVisualizer
    from stats_program.statistical_dataset import StatisticalDataset

    result, _, names, color = _analysis_parts(data, schema, config)
    dataset = StatisticalDataset(data, x=names)
    analyzer = PCAAnalyzer(dataset)
    method = config.get('matrix_method','pearson')
    analysis = analyzer.analyze(matrix_method=method,ordinal=_matrix_settings(schema,names,method,result)).results
    rank = analysis['rank']
    spectrum = analysis['spectrum']
    eigenvalues = spectrum['eigenvalue'].to_numpy()
    contribution = spectrum['contribution'].to_numpy()
    cumulative = spectrum['cumulative'].to_numpy()
    components = spectrum.index.to_numpy()
    labels = [f'主成分{i+1}' for i in range(rank)]
    scores = analysis['scores']

    tables = result['tables']
    tables.append(_table('寄与率と累積寄与率', pd.DataFrame({
        '主成分': [f'主成分{i}' for i in components], '固有値': eigenvalues,
        '寄与率（%）': contribution * 100, '累積寄与率（%）': cumulative * 100,
    })))
    loadings = _table('主成分負荷量', analysis['loadings'].set_axis(labels, axis=1))
    loadings['decimals'] = 3
    loadings['note_after'] = '各セルは元の変数と主成分得点の相関です。絶対値が大きいほど、その変数は主成分と強く関連します。'
    tables.append(loadings)
    coefficients = _table('主成分係数', analysis['coefficients'].set_axis(labels, axis=1))
    coefficients['decimals'] = 3
    coefficients['note_after'] = '各変数を平均0・標本標準偏差1に標準化し、この係数を掛けて合計すると主成分得点になります。係数は相関行列の固有ベクトルです。'
    tables.append(coefficients)
    score_frame = scores.set_axis(labels, axis=1).reset_index(drop=True)
    score_frame.insert(0, 'CSV行番号', scores.index + 2)
    tables.append(_row_table(config, '主成分得点', score_frame))
    if method!='pearson':
        tables.append(_table('分析に使用した相関行列',analysis['matrix']))
        loadings['note_after']='選択した相関行列の固有ベクトルに固有値の平方根を掛けています。'
        coefficients['note_after']='平均順位の標準化得点に係数を掛けます。' if method=='spearman' else '順序尺度は各段階の潜在正規変数の条件付き平均に変換し、各列の標準化後に投影した近似得点です。'

    _append_graphs(result['graphs'], _visualizer_plots(PCAVisualizer(analyzer), color))
    result['graph_after_table'] = 0
    if rank < len(names):
        result['warnings'].append(f'分散がある主成分は{rank}個です。分散が0の成分は負荷量・係数・得点の表から省いています。')
    result['interpretation'] = '寄与率は、標準化したデータ全体のばらつきのうち、各主成分が表す割合です。負荷量が大きい変数を見て軸の意味を考え、得点の散布図で観測同士の位置関係を確認できます。主成分の符号を一括で反転しても、表す軸は同じです。'
    return result


# 分析の入口。手法の振り分け、警告の収集、結果表・学習済みモデルの登録を行う。

ANALYZERS = {'glm': _analyze_glm, 'sem': _analyze_sem, 'cfa': _analyze_cfa, 'reliability': _analyze_reliability, 'multinomial_logit': _analyze_categorical_logit, 'ordinal_logit': _analyze_categorical_logit, 'pca': _analyze_pca, 'efa': _analyze_efa, 'descriptive': _analyze_descriptive, 'correlation': _analyze_correlation, 'paired': _analyze_paired, 'group': _analyze_group, 'ca': _analyze_ca, 'cross': _analyze_cross, 'contingency': _analyze_contingency, 'ols': _analyze_ols, 'binary_logit': _analyze_binary_logit, 'regression': _analyze_regression, 'classification': _analyze_classification, 'cluster': _analyze_cluster}

def analyze(config):
    # Worker requests run serially. Keep the registered dataset and its row indices intact.
    global _working, _source
    scope = config.get('dashboard_rows')
    if scope is None:
        return _analyze_frame(config)
    rows = scope.get('indices')
    if (_working is None or scope.get('dataset_id') != _dataset_id or scope.get('total') != len(_working)
            or not isinstance(rows, list) or not rows
            or any(type(i) is not int or i < 0 or i >= len(_working) for i in rows)
            or any(a >= b for a, b in zip(rows, rows[1:]))):
        raise ValueError('抽出対象が現在のデータと一致しません。データの観察で条件を確認してください。')
    working, source = _working, _source
    try:
        _working, _source = working.iloc[rows].copy(), source.iloc[rows].copy()
        return _analyze_frame({k: v for k, v in config.items() if k != 'dashboard_rows'})
    finally:
        _working, _source = working, source


def _analyze_frame(config):
    handler = ANALYZERS.get(config.get('method'))
    if handler is None:
        raise ValueError('分析方法が正しくありません。')
    data, schema = _frame(config)
    exports, notes = ({}, [])
    export_token = _active_exports.set(exports)
    warning_token = _active_warnings.set(notes)
    plot_token = _active_plot_budget.set({'count':0,'bytes':0})
    try:
        with warnings.catch_warnings(record=True) as recorded:
            warnings.simplefilter('always')
            # Pyodide同梱のthreadpoolctlが出すプロキシAPIの非推奨警告は表示対象から外す。
            warnings.filterwarnings('ignore', message=r'^JsProxy\.as_object_map\(\) is deprecated\.',
                                    category=RuntimeWarning, module=r'^threadpoolctl$')
            result = handler(data, schema, config)
            if config['method'] in ('glm', 'ols', 'binary_logit', 'multinomial_logit', 'ordinal_logit'):
                result['ordinal_levels'] = {name: sorted(int(v) for v in data[name].unique())
                    for name, mode in config.get('ordinal_modes', {}).items() if mode != 'numeric'}
            for warning in recorded:
                text = str(warning.message)
                if text not in notes:
                    notes.append(text)
        # 他のCSVの結果表も含め、今回の結果を登録した後の合計セル数を確認する。
        other_exports = [item['exports'] for key, item in _datasets.items() if key != _dataset_id]
        retained = [tables for owner in other_exports for tables in owner.values()]
        retained += list(_result_exports.values())[-(MAX_RESULTS - 1):]
        total_cells = sum(frame.size for tables in retained + [exports] for _, frame in tables.values())
        if total_cells > MAX_TOTAL_RESULT_CELLS:
            raise ValueError('保持中の結果表が合計200万セルを超えます。不要なCSVを閉じてから再実行してください。')
        record = result.pop('_prediction_record', None)
        if record is not None:
            if config['method'] in ('regression', 'classification'):
                from stats_program.model_summary import training_summary
                training_summary(record, result, config)
                for table in result['tables']:
                    if table['title'] == 'テストデータの予測結果' and '予測値' in table['columns']:
                        table['predictionColumn'] = table['columns'].index('予測値')
            model_id = uuid.uuid4().hex
            record['metadata']['id'] = model_id
            result['prediction_model'] = record['metadata']
        result_id = uuid.uuid4().hex
        result['result_id'] = result_id
        answer = _clean(result)
        if record is not None:
            for expired, owner in list(_model_order.items()):
                if expired not in owner:
                    _model_order.pop(expired)
            _prediction_models[model_id] = record
            _model_order[model_id] = _prediction_models
            while len(_model_order) > MAX_MODELS:
                expired, owner = _model_order.popitem(last=False)
                owner.pop(expired, None)
        _result_exports[result_id] = exports
        while len(_result_exports) > MAX_RESULTS:
            _result_exports.popitem(last=False)
        answer['available_model_ids'] = list(_model_order)
        return answer
    finally:
        _active_exports.reset(export_token)
        _active_warnings.reset(warning_token)
        _active_plot_budget.reset(plot_token)

# worker.jsからの操作を振り分け、結果をJSONで返す。

def _target_profiles(dataset_id):
    """Summarize configured columns independently, before feature selection."""
    if _working is None or dataset_id != _dataset_id:
        raise ValueError('観察対象のデータが切り替わりました。')
    profiles = []
    for variable in _schema:
        column = _working[variable['name']].dropna()
        kind = variable['type']
        if kind != 'category':
            column = column[np.isfinite(column)]
        n = len(column)
        summary = dict(n=n, missing=len(_working)-n)
        if kind != 'numeric':
            counts = column.value_counts(sort=False)
            if kind == 'ordinal':
                counts = counts.sort_index()
                if n:
                    mean, median = column.mean(), column.median()
                    summary.update(mean=mean, median=median, rmse=np.sqrt(((column-mean)**2).mean()),
                                   mae=(column-median).abs().mean())
            summary['levels'] = list(counts.items())
        elif n:
            x = column.to_numpy(dtype=float)
            lo, hi = x.min(), x.max()
            q1, median, q3 = np.quantile(x, [.25, .5, .75])
            margin = 1.5 * (q3-q1)
            inside = x[(x >= q1-margin) & (x <= q3+margin)]
            integer = bool(np.all(x == np.trunc(x)))
            discrete = integer and hi-lo < 16
            k = int(hi-lo)+1 if discrete else min(16, math.ceil(math.log2(n))+1)
            edges = np.linspace(lo, hi, k+1) if not discrete else lo+np.arange(k+1)
            bins = np.bincount(np.searchsorted(edges[1:-1], x, side='right'), minlength=k)
            mean = x.mean()
            summary.update(integer=integer, unique=int(column.nunique()), min=lo, max=hi, mean=mean, median=median,
                           q1=q1, q3=q3, sd=column.std(), variance=column.var(),
                           whiskers=[inside.min(), inside.max()], outliers=n-len(inside),
                           skew=column.skew() if n >= 3 and hi > lo else None,
                           rmse=np.sqrt(np.mean((x-mean)**2)), mae=np.abs(x-median).mean(),
                           bins=bins, edges=edges)
        profiles.append(summary)
    return profiles


def _feature_profiles(dataset_id, target):
    """Return exclusions and pairwise warning signals, without fitting a model."""
    if _working is None or dataset_id != _dataset_id:
        raise ValueError('観察対象のデータが切り替わりました。')
    types = {v['name']: v['type'] for v in _analysis_variables()}
    if target not in types:
        raise ValueError('目的変数を選び直してください。')
    def finite(name):
        x = _working[name]
        return x if types[name] == 'category' else x.where(np.isfinite(x))

    y = finite(target)
    valid = y.notna()
    features = {}
    for name in types:
        if name == target:
            continue
        x = finite(name)
        common = valid & x.notna()
        n = int(common.sum())
        info = dict(excluded=np.flatnonzero(valid & x.isna()), common=n)
        if n:
            a, b = x[common], y[common]
            if (types[name] == 'category') != (types[target] == 'category'):
                a, b = a.map(str), b.map(str)
                numeric = types[name] != 'category'
                if numeric:
                    a = x[common].map(lambda v: str(int(v)) if float(v).is_integer() else str(v))
                else:
                    b = y[common].map(lambda v: str(int(v)) if float(v).is_integer() else str(v))
            info['agreement'] = (a == b).mean()
            if n >= 20 and types[target] == types[name] == 'numeric' and a.nunique()>1 and b.nunique()>1:
                info['correlation'] = a.corr(b)
        features[name] = info
    return features


def dispatch(action, payload):
    global _imported_model
    if action == 'load':
        answer = load_csv(payload['content'], payload['filename'], payload.get('keep_existing', False))
    elif action == 'clean_csv':
        if not _dataset_id or payload['dataset_id'] != _dataset_id:
            raise ValueError('対象のCSVを確認してください。')
        answer = load_csv(payload['csv'].encode('utf-8'), _filename, True, True)
    elif action == 'predict_csv':
        answer = predict_csv(payload['content'], payload['model_id'])
    elif action == 'switch_dataset':
        answer = switch_dataset(payload.get('dataset_id'))
    elif action == 'close_dataset':
        answer = close_dataset(payload.get('dataset_id'))
    elif action == 'transform':
        answer = transform_variable(payload['name'], payload['method'])
    elif action == 'configure':
        answer = configure(payload['schema'])
    elif action == 'target_profiles':
        answer = _target_profiles(payload['dataset_id'])
    elif action == 'feature_profiles':
        answer = _feature_profiles(payload['dataset_id'], payload['target'])
    elif action == 'split_preview':
        answer = _split_preview(payload)
    elif action == 'analyze':
        answer = analyze(payload)
    elif action == 'close_model':
        _imported_model = None
        answer = {}
    elif action == 'predict':
        answer = predict_new(payload)
    elif action == 'summary':
        answer = summary()
    elif action == 'export_dataset':
        raw = _datasets[_dataset_id]['raw']
        # 元列の先頭ゼロや欠損記号を保ち、加工列も現在の列順で出力する。
        # クリーニング履歴には元の記号を残し、利用者向けのCSVだけNAに統一する。
        exported = pd.DataFrame({n: raw[n] if n in raw else _source[n] for n in _source})
        if payload.get('explicit_na'):
            exported = exported.mask(_source.isna(), 'NA')
        answer = exported.to_csv(index=False)
    elif action == 'export':
        answer = export_table(payload.get('table_id'))
    else:
        raise ValueError('未対応の操作です。')
    return json.dumps(_clean(answer), ensure_ascii=False, allow_nan=False)
