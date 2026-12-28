import web_core as wc
import json
first = wc.load_csv(b'x,y\n1,001\n2,002\n', 'a.csv')
other = wc.load_csv(b'a,b\n3,4\n', 'b.csv', True)
key = first['dataset_id']
wc.switch_dataset(key)
new = '"x","y"\r\n"4","001"\r\n"6","002"'
out = json.loads(wc.dispatch('clean_csv',dict(dataset_id=key,csv=new)))
assert out['dataset_id']==key and out['preview'][0][0]==4
meta=dict(confirmed=False,variables=wc._schema,labels={},transforms=[],cleaning=dict(base='x,y\n1,001\n2,002\n',steps=[],at=0))
blob=wc.save_project(new.encode(),meta)
assert wc.switch_dataset(other['dataset_id'])['filename']=='b.csv'
assert wc.switch_dataset(key)['rows']==2
assert '001' in json.loads(wc.dispatch('export_dataset',{}))
raw, text=wc.open_project(blob)
assert json.loads(text)['metadata']['cleaning']['base']==meta['cleaning']['base']
assert raw==new.encode()
print('clean_csv project and switch OK')
