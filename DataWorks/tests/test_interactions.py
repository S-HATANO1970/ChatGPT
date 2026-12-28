"""OLS interaction regression tests in the application's actual Pyodide."""
import json
import unittest
from unittest.mock import patch
import numpy as np
import pandas as pd
import web_core as core


class InteractionTests(unittest.TestCase):
    def setUp(self):
        rng=np.random.default_rng(113)
        n=180
        x,z=rng.normal(size=(2,n))
        g=np.array(['A','B','C']*60)
        h=np.array(['東','西']*90)
        y=1+2*x-3*z+4*x*z+2*(g=='B')-1*(g=='C')+3*(h=='西')+5*x*(g=='B')-2*x*(g=='C')+6*(g=='B')*(h=='西')+rng.normal(scale=.2,size=n)
        self.frame=pd.DataFrame({'年齢':x,'時間':z,'所属':g,'地域':h,'収入':y})
        self.frame.loc[0,'収入']=np.nan
        self.frame.loc[1,'年齢']=np.nan
        self.load(self.frame)

    def load(self,frame):
        core.load_csv(frame.to_csv(index=False).encode(),'交互作用.csv')

    def run_ols(self,interactions):
        r=core.analyze(dict(method='ols',target='収入',predictors=['年齢','時間','所属','地域'],interactions=interactions))
        json.dumps(r,allow_nan=False)
        return r

    def coefficients(self,r):
        return {row[0]:row for row in next(t for t in r['tables'] if t['title']=='回帰係数')['rows']}

    def test_numeric_interaction_known_model_and_new_prediction(self):
        rng=np.random.default_rng(3);x,z=rng.normal(size=(2,80))
        self.load(pd.DataFrame({'年齢':x,'時間':z,'収入':1+2*x+3*z+4*x*z}))
        r=core.analyze(dict(method='ols',target='収入',predictors=['年齢','時間'],interactions=[['年齢','時間']]))
        coefs=self.coefficients(r)
        for name,value in [('const',1),('年齢',2),('時間',3),('(年齢) × (時間)',4)]:self.assertAlmostEqual(coefs[name][1],value,places=10)
        prediction=core.predict_new({'model_id':r['prediction_model']['id'],'values':{'年齢':2,'時間':3}})
        self.assertAlmostEqual(prediction['prediction'],38,places=10)
        self.assertTrue(any('交互作用項' in note for note in prediction['warnings']))
        self.assertEqual(r['prediction_model']['interactions'],[['年齢','時間']])

    def test_mixed_and_categorical_interactions_match_formula_api(self):
        import statsmodels.formula.api as smf
        pairs=[['年齢','時間'],['年齢','所属'],['所属','地域']]
        r=self.run_ols(pairs)
        renamed=self.frame.dropna().rename(columns={'年齢':'x','時間':'z','所属':'g','地域':'h','収入':'y'})
        formula='y ~ x+z+C(g)+C(h)+x:z+x:C(g)+C(g):C(h)'
        reference=smf.ols(formula,renamed).fit()
        coefs=self.coefficients(r)
        for actual,expected in [('(年齢) × (時間)','x:z'),('(年齢) × (所属_B)','x:C(g)[T.B]'),('(所属_B) × (地域_西)','C(g)[T.B]:C(h)[T.西]')]:
            self.assertAlmostEqual(coefs[actual][1],reference.params[expected],places=10)
            self.assertAlmostEqual(coefs[actual][5],reference.pvalues[expected],places=10)
        self.assertEqual(r['n'],178)
        model=core._prediction_models[r['prediction_model']['id']]['model'].fitted
        np.testing.assert_allclose(model.fittedvalues,reference.fittedvalues,rtol=1e-10,atol=1e-10)
        self.assertEqual(model.df_model,reference.df_model)
        self.assertEqual(model.df_resid,reference.df_resid)
        table=next(t for t in r['tables'] if t['title']=='交互作用項の同時F検定')
        for row,reduced in zip(table['rows'],['y ~ x+z+C(g)+C(h)+x:C(g)+C(g):C(h)', 'y ~ x+z+C(g)+C(h)+x:z+C(g):C(h)', 'y ~ x+z+C(g)+C(h)+x:z+x:C(g)']):
            f,p,df=reference.compare_f_test(smf.ols(reduced,renamed).fit())
            self.assertAlmostEqual(row[2],f,places=7)
            self.assertAlmostEqual(row[5],p,places=10)
            self.assertEqual(row[3],df)
        new=pd.DataFrame({'x':[.4],'z':[-.7],'g':['C'],'h':['西']})
        expected=reference.get_prediction(new).summary_frame().iloc[0]
        predicted=core.predict_new({'model_id':r['prediction_model']['id'],'values':{'年齢':.4,'時間':-.7,'所属':'C','地域':'西'}})
        self.assertAlmostEqual(predicted['prediction'],expected['mean'],places=10)
        self.assertAlmostEqual(predicted['prediction_interval']['lower'],expected['obs_ci_lower'],places=10)
        self.assertAlmostEqual(predicted['prediction_interval']['upper'],expected['obs_ci_upper'],places=10)

    def test_quadratic_model_uses_training_means_for_prediction(self):
        rng = np.random.default_rng(12)
        x = rng.normal(12, 2, 80)
        z = rng.normal(20, 3, 80)
        y = 7 + 2*x + z + .5*x*x + .25*x*z
        frame = pd.DataFrame({'年齢': x, '時間': z, '収入': y})
        frame.loc[0, '収入'] = np.nan
        self.load(frame)
        for centered in (False, True):
            result = core.analyze(dict(method='ols', target='収入', predictors=['年齢','時間'],
                                       interactions=[['年齢','時間']], squares=['年齢'],
                                       center_numeric=centered))
            coefficients = self.coefficients(result)
            self.assertAlmostEqual(coefficients['(年齢)²'][1], .5)
            self.assertAlmostEqual(coefficients['(年齢) × (時間)'][1], .25)
            expected_slope = 2 + x[1:].mean() + .25*z[1:].mean() if centered else 2
            self.assertAlmostEqual(coefficients['年齢'][1], expected_slope)
            prediction = core.predict_new({'model_id': result['prediction_model']['id'],
                                           'values': {'年齢': 10, '時間': 18}})
            self.assertAlmostEqual(prediction['prediction'], 140)

    def test_polynomial_degrees_match_formula_and_prediction(self):
        import statsmodels.formula.api as smf
        for centered in (False, True):
            with self.subTest(centered=centered):
                clean = self.frame.dropna().copy()
                new = pd.DataFrame({'年齢': [.4], '時間': [-.7], '所属': ['B']})
                if centered:
                    means = clean[['年齢','時間']].mean()
                    clean[['年齢','時間']] -= means
                    new[['年齢','時間']] -= means
                reference = smf.ols(
                    '収入 ~ 年齢 + 時間 + C(所属) + 年齢:時間 + I(年齢**2) + I(年齢**3) + I(年齢**4) + I(年齢**5) + I(時間**2)',
                    data=clean).fit()
                result = core.analyze(dict(
                    method='ols', target='収入', predictors=['年齢','時間','所属'],
                    degrees={'年齢': 5, '時間': 2}, interactions=[['年齢','時間']],
                    center_numeric=centered))
                rows = self.coefficients(result)
                for exponent, suffix in [(2,'²'),(3,'³'),(4,'⁴'),(5,'⁵')]:
                    self.assertAlmostEqual(rows[f'(年齢){suffix}'][1],
                                           reference.params[f'I(年齢 ** {exponent})'], places=9)
                fitted = next(t for t in result['tables'] if t['title']=='予測・残差')
                np.testing.assert_allclose([r[fitted['columns'].index('予測値')] for r in fitted['rows']], reference.fittedvalues, atol=1e-9)
                prediction = core.predict_new(dict(model_id=result['prediction_model']['id'],
                                                   values={'年齢': .4, '時間': -.7, '所属': 'B'}))
                self.assertAlmostEqual(prediction['prediction'], reference.predict(new).iloc[0], places=9)
                self.assertEqual(result['n'], len(clean))

    def test_polynomial_validation_and_expansion_guard(self):
        base = dict(method='ols', target='収入', predictors=['年齢','時間','所属'])
        for degrees in [None, [], {'年齢': 0}, {'年齢': 6}, {'年齢': 2.5},
                        {'所属': 3}, {'未選択': 2}]:
            with self.subTest(degrees=degrees), self.assertRaises(ValueError):
                core.analyze(dict(base, degrees=degrees))
        with patch('stats_program.ols_analyzer.MAX_OLS_FEATURES', 3), self.assertRaisesRegex(ValueError, '3列'):
            core.analyze(dict(base, predictors=['年齢','時間'], degrees={'年齢': 5}))
        self.load(pd.DataFrame({'年齢': [1e100, 2e100], '収入': [1., 2.]}))
        with self.assertRaisesRegex(ValueError, '数値の範囲'):
            core.analyze(dict(base, predictors=['年齢'], degrees={'年齢': 5}))

    def test_explicit_first_degree_overrides_legacy_square(self):
        result = core.analyze(dict(method='ols', target='収入', predictors=['年齢','時間'],
                                   squares=['年齢'], degrees={'年齢': 1}))
        self.assertNotIn('(年齢)²', self.coefficients(result))
        predicted = core.predict_new(dict(model_id=result['prediction_model']['id'],
                                          values={'年齢': .4, '時間': -.7}))
        self.assertTrue(np.isfinite(predicted['prediction']))

    def test_interaction_validation(self):
        for pairs in [None,'年齢×時間',[['年齢']], [['年齢','年齢']], [['年齢','収入']], [['年齢','未選択']], [['年齢','時間'],['時間','年齢']], [['年齢','時間','所属']], [[{},'時間']]]:
            with self.subTest(pairs=pairs),self.assertRaisesRegex(ValueError,'交互作用'):self.run_ols(pairs)

    def test_no_interaction_preserves_previous_model(self):
        a=core.analyze(dict(method='ols',target='収入',predictors=['年齢','時間','所属','地域']))
        b=self.run_ols([])
        self.assertEqual(self.coefficients(a),self.coefficients(b))
        self.assertFalse(any(t['title']=='交互作用項の同時F検定' for t in a['tables']))
        old=core.predict_new({'model_id':a['prediction_model']['id'],'values':{'年齢':1,'時間':2,'所属':'B','地域':'西'}})
        new=core.predict_new({'model_id':b['prediction_model']['id'],'values':{'年齢':1,'時間':2,'所属':'B','地域':'西'}})
        self.assertEqual(old['prediction'],new['prediction'])

    def test_expansion_guard_precedes_dummy_allocation(self):
        frame=pd.DataFrame({'a':np.tile([f'A{i}' for i in range(5)],30),'b':np.repeat([f'B{i}' for i in range(5)],30),'y':np.arange(150.)})
        self.load(frame)
        with patch('pandas.get_dummies',side_effect=AssertionError('must guard first')):
            with self.assertRaisesRegex(ValueError,'20列'):core.analyze(dict(method='ols',target='y',predictors=['a','b'],interactions=[['a','b']]))

    def test_constant_interaction_rank_deficiency_and_missing_cells(self):
        frame=pd.DataFrame({'x':np.tile([-1.,1.],10),'z':np.tile([1.,-1.],10),'y':np.arange(20.)})
        self.load(frame)
        with self.assertRaisesRegex(ValueError,'一定'):core.analyze(dict(method='ols',target='y',predictors=['x','z'],interactions=[['x','z']]))
        self.load(pd.DataFrame({'a':['A']*12+['B']*12,'b':['東']*12+['西']*12,'y':np.arange(24.)}))
        with self.assertRaisesRegex(ValueError,'一定|線形従属'):core.analyze(dict(method='ols',target='y',predictors=['a','b'],interactions=[['a','b']]))
        self.load(pd.DataFrame({'a':['A']*12,'x':np.arange(12.),'y':np.arange(12.)}))
        with self.assertRaisesRegex(ValueError,'2種類以上'):core.analyze(dict(method='ols',target='y',predictors=['a','x'],interactions=[['a','x']]))

    def test_prediction_history_retains_interaction_specification(self):
        first=self.run_ols([['年齢','時間']])
        values={'年齢':.5,'時間':-.7,'所属':'A','地域':'東'}
        before=core.predict_new({'model_id':first['prediction_model']['id'],'values':values})
        self.run_ols([['年齢','所属']])
        after=core.predict_new({'model_id':first['prediction_model']['id'],'values':values})
        self.assertEqual(before['prediction'],after['prediction'])


outcome=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(InteractionTests))
if not outcome.wasSuccessful():raise RuntimeError('Interaction tests failed')
