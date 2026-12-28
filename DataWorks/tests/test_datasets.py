"""Multiple CSVs share one Pyodide runtime without copying data on switches."""
import json
import unittest
from unittest.mock import patch
import numpy as np
import web_core as core


class DatasetTests(unittest.TestCase):
    def setUp(self):
        self.csv = ('x,y,group\n' + ''.join(f'{i}.0,{2*i+3}.0,{"A" if i%2 else "B"}\n' for i in range(1, 31))).encode()
        self.first = core.load_csv(self.csv, '同名.csv')['dataset_id']

    def test_identifier_row_alignment(self):
        rows = ['ID,氏名,x,y,g']
        for i in range(40):
            rows.append(f'{i:03},人{i},{i%7},{"" if i==2 else i%11},{"A" if i%2 else "B"}')
        core.load_csv(('\n'.join(rows)).encode(), 'rows.csv')
        for method, target, predictors, title in [
                ('ols','y',['x'],'予測・残差'),
                ('regression','y',['x'],'テストデータの予測結果'),
                ('classification','g',['x','y'],'テストデータの予測結果'),
                ('pca','',['x','y'],'主成分得点'),
                ('cluster','',['x','y'],'クラスタ割当データ')]:
            with self.subTest(method=method), patch.object(core, '_render_graph', return_value=None):
                result = core.analyze(dict(method=method, target=target, predictors=predictors,
                                           show_identifiers=True, seed=42, clusters=3))
                table = next(t for t in result['tables'] if t['title']==title)
                self.assertEqual(table['columns'][:3], ['CSV行番号','ID','氏名'])
                for number, code, name, *_ in table['rows']:
                    self.assertNotEqual(number, 4)
                    self.assertEqual((code,name), (f'{number-2:03}', f'人{number-2}'))

    def test_identifiers(self):
        csv = '学生ID,氏名,学年,測定,欠損\n001,A,1,1.1,1\n002,B,1,2.2,NA\n003,C,2,3.3,3\n'
        d = core.load_csv(csv.encode(), 'ids.csv')
        schema = d['variables']
        self.assertEqual([v['isIdentifier'] for v in schema], [True, True, False, False, False])
        self.assertEqual([v['category_count'] for v in schema], [3,3,2,3,2])
        for cfg in [dict(method='descriptive', target='学生ID'),
                    dict(method='ols', target='測定', predictors=['氏名']),
                    dict(method='correlation', predictors=['学年','測定'], controls=['学生ID'])]:
            with self.assertRaisesRegex(ValueError, '除外'):
                core.analyze(cfg)
        schema[0]['isIdentifier'] = False
        schema[2].update(type='ordinal', isIdentifier=True)
        self.assertEqual(core.configure(schema)['preview'], d['preview'])
        self.assertEqual(json.loads(core.dispatch('export_dataset', {})).replace('\r\n','\n'), csv)
        core.transform_variable('測定','z')
        self.add()
        restored = core.switch_dataset(d['dataset_id'])['variables']
        self.assertEqual([v['isIdentifier'] for v in restored], [False,True,True,False,False,False])
        restored[2]['isIdentifier'] = False
        self.assertEqual(core.configure(restored)['variables'][2]['type'], 'ordinal')
        self.assertIn('学年', core._frame(dict(method='descriptive', target='学年'))[0])
        self.assertFalse(any(v['isIdentifier'] for v in core.load_csv(b'x,y\n1,A\n','one.csv')['variables']))

    def add(self, filename='同名.csv'):
        return core.load_csv(b'x,y\n1.0,20\n2.0,40\n3.0,60\n4.0,80\n', filename, keep_existing=True)

    def test_switch_preserves_schema_model_export_and_frame_identity(self):
        schema = [dict(v) for v in core._schema]
        schema[2]['use'] = False
        core.configure(schema)
        original_source, original_working = core._source, core._working
        result = core.analyze(dict(method='ols', target='y', predictors=['x'], degrees={'x':2}))
        model = result['prediction_model']['id']
        table = result['tables'][1]['id']
        before = core.export_table(table)['csv']
        second = self.add()['dataset_id']
        self.assertNotEqual(self.first, second)
        with self.assertRaises(ValueError):
            core.predict_new(dict(model_id=model, values={'x': 4}))
        core.switch_dataset(self.first)
        self.assertIs(core._source, original_source)
        self.assertIs(core._working, original_working)
        self.assertFalse(core.summary()['variables'][2]['use'])
        self.assertEqual(core.export_table(table)['csv'], before)
        self.assertAlmostEqual(core.predict_new(dict(model_id=model, values={'x': 4}))['prediction'], 11)
        core.switch_dataset(second)
        self.assertEqual(len(core._working), 4)

    def test_failed_load_and_switch_preserve_current_dataset(self):
        with self.assertRaises(ValueError):
            core.load_csv(b'x,x\n1,2\n', 'bad.csv', keep_existing=True)
        with self.assertRaises(ValueError):
            core.switch_dataset('missing')
        self.assertEqual(core.summary()['dataset_id'], self.first)
        self.assertEqual(len(core._datasets), 1)
        self.assertEqual(len(core._working), 30)

    def test_count_byte_and_cell_guards_are_atomic(self):
        for _ in range(core.MAX_DATASETS - 1):
            self.add()
        with self.assertRaisesRegex(ValueError, '5件'):
            self.add()
        self.assertEqual(len(core._datasets), 5)
        core.switch_dataset(self.first)
        core.close_dataset(next(key for key in core._datasets if key != self.first))
        with patch.object(core, 'MAX_TOTAL_FILE_BYTES', 1), self.assertRaisesRegex(ValueError, '20 MiB'):
            self.add()
        with patch.object(core, 'MAX_TOTAL_DATA_CELLS', 1), self.assertRaisesRegex(ValueError, 'セル'):
            self.add()
        self.assertEqual(core.summary()['dataset_id'], self.first)
        self.assertEqual(len(core._datasets), 4)

    def test_close_active_inactive_and_last_dataset(self):
        second = self.add()['dataset_id']
        core.close_dataset(self.first)
        self.assertEqual(core.summary()['dataset_id'], second)
        third = self.add()['dataset_id']
        restored = core.close_dataset(third)
        self.assertEqual(restored['dataset_id'], second)
        self.assertIsNone(core.close_dataset(second))
        self.assertIsNone(core._source)
        self.assertFalse(core._datasets)
        self.assertFalse(core._model_order)
        with self.assertRaises(ValueError):
            core.summary()
        self.assertIsNotNone(self.add()['dataset_id'])

    def test_prediction_models_are_bounded_across_all_csvs(self):
        first_model = None
        for index in range(4):
            if index:
                core.load_csv(self.csv, f'data{index}.csv', keep_existing=True)
            result = core.analyze(dict(method='ols', target='y', predictors=['x']))
            first_model = first_model or result['prediction_model']['id']
        self.assertEqual(len(core._model_order), 3)
        self.assertEqual(sum(len(r['models']) for r in core._datasets.values()), 3)
        core.switch_dataset(self.first)
        self.assertNotIn(first_model, core.summary()['available_model_ids'])
        with self.assertRaises(ValueError):
            core.predict_new(dict(model_id=first_model, values={'x': 4}))

    def test_total_result_budget_preserves_existing_exports(self):
        first_result = core.analyze(dict(method='descriptive', target='x', predictors=[]))
        table_id = first_result['tables'][0]['id']
        old_csv = core.export_table(table_id)['csv']
        self.add()
        with patch.object(core, 'MAX_TOTAL_RESULT_CELLS', 1), self.assertRaisesRegex(ValueError, '200万セル'):
            core.analyze(dict(method='descriptive', target='x', predictors=[]))
        self.assertFalse(core._result_exports)
        core.switch_dataset(self.first)
        self.assertEqual(core.export_table(table_id)['csv'], old_csv)

    def test_dispatch_dataset_actions(self):
        answer = json.loads(core.dispatch('load', dict(content=list(self.csv), filename='追加.csv', keep_existing=True)))
        self.assertNotEqual(answer['dataset_id'], self.first)
        switched = json.loads(core.dispatch('switch_dataset', dict(dataset_id=self.first)))
        self.assertEqual(switched['filename'], '同名.csv')
        closed = json.loads(core.dispatch('close_dataset', dict(dataset_id=self.first)))
        self.assertEqual(closed['dataset_id'], answer['dataset_id'])


    def test_transform(self):
        info = core.load_csv(b'x,y\n1,a\n10,b\n19,c\n,d\n', 'test.csv')
        self.assertTrue(info['variables'][0]['can_log'])
        for method in ['z', 'ln', 'log10']:
            data = json.loads(core.dispatch('transform', dict(name='x', method=method)))
            self.assertEqual(data['variables'][1]['name'], 'x_' + method)
        result = core.configure(core._schema)
        self.assertEqual(result['preview'][0], [1, 0, 0, -1, 'a'])
        self.assertFalse(result['variables'][1]['can_log'])
        np.testing.assert_allclose(result['preview'][1][:4], [10, 1, np.log(10), 0])
        self.assertEqual(result['preview'][3][:4], [None]*4)
        with self.assertRaises(ValueError):
            core.transform_variable('x', 'z')

    def test_nonpositive_blocks_logs(self):
        for value in (b'0', b'-1'):
            data = core.load_csv(b'x,y\n' + b'2,a\n' * 25 + value + b',b\n', 'test.csv')
            self.assertFalse(data['variables'][0]['can_log'])
            for method in ('ln', 'log10'):
                with self.assertRaises(ValueError):
                    core.transform_variable('x', method)
            self.assertEqual(core.transform_variable('x', 'z')['columns'], 3)


outcome = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(DatasetTests))
if not outcome.wasSuccessful():
    raise RuntimeError('Dataset tests failed')
