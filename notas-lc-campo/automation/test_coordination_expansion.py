import copy,gzip,hashlib,json,shutil,tempfile,unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch
import build

ROOT=Path(__file__).resolve().parents[2]
class ExpansionTest(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)
  shutil.copytree(ROOT/'notas-lc-campo',self.root/'notas-lc-campo')
  self.app=self.root/'notas-lc-campo'
  # Synthetic, balanced baseline: each coordination has 150 notes. Never use the daily extraction.
  centers=['FBC','FBJ','FBR','FBV','FCL','FFB']
  rows=[[center,'M23',str(91000000+i),'3-Média','2026-10-26','MF-'+('VPB' if center in ('FBR','FBV') else 'LC1')+'-TESTE-L000001','Teste','AM42','Teste','KM530','0','KM530','0'] for i,center in enumerate(centers*150)]
  self.data={'versao_base':'2026-11-16','source_sha256':'fixture-source','abas':[{'colunas':build.COLUNAS,'linhas':rows},{'colunas':['TAM','Descrição'],'linhas':[]}]}
  self.input=self.root/'new.gz'
  self.prior(self.data)
 def tearDown(self):self.tmp.cleanup()
 def prior(self, data):
  with gzip.open(self.app/'notes.json.gz','wt',encoding='utf-8') as f:json.dump(data,f,ensure_ascii=False)
  (self.app/'base-status.json').write_text(json.dumps({'total':len(data['abas'][0]['linhas']),'version':data['versao_base']}))
 def write(self):
  with gzip.open(self.input,'wt',encoding='utf-8') as f:json.dump(self.data,f,ensure_ascii=False,separators=(',',':'))
 def reject(self, reason):
  self.write();before=(self.app/'notes.json.gz').read_bytes()
  with self.assertRaisesRegex(ValueError,reason):build.processar(self.input,self.root)
  self.assertEqual(before,(self.app/'notes.json.gz').read_bytes())
 def test_missing_coordination_rejected_below_global_threshold(self):
  rows=self.data['abas'][0]['linhas']
  self.data['abas'][0]['linhas']=[r for r in rows if r[0]!='FBR'];self.reject('Relatório parcial ou coordenações desconhecidas')
 def test_partial_coordination_rejected(self):
  rows=self.data['abas'][0]['linhas'];kept=False;new=[]
  for r in rows:
   if r[0]!='FBR' or not kept:new.append(r)
   if r[0]=='FBR':kept=True
  self.data['abas'][0]['linhas']=new;self.reject('queda superior a 35% na coordenação FBR')
 def test_unknown_center_rejected(self):
  self.data['abas'][0]['linhas'][0][0]='OUTRO';self.reject('coordenações desconhecidas')
 def test_normalized_duplicate_rejected(self):
  rows=self.data['abas'][0]['linhas'];rows[1][2]='0'+rows[0][2];self.reject('duplicadas apos remover zeros')
 def test_expansion_only_exact_snapshot(self):
  # Exercise the exact-snapshot exception using an isolated policy fixture, not
  # today's notes or the real historical authorization. Production policy stays unchanged.
  policy_path=Path(build.__file__).with_name('coordination-policy.json')
  policy=json.loads(policy_path.read_text())
  rows=self.data['abas'][0]['linhas']
  old=copy.deepcopy(self.data);old['abas'][0]['linhas']=[r for r in rows if r[0] not in ('FBR','FBV')]
  self.prior(old)
  policy['expansion']={'date':self.data['versao_base'],'previous_total':len(old['abas'][0]['linhas']),
      'counts':dict(Counter(r[0] for r in rows)),'source_sha256':self.data['source_sha256'],
      'rows_sha256':hashlib.sha256(json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()}
  original_read=Path.read_text
  def read_text(path,*args,**kwargs):
   return json.dumps(policy) if path==policy_path else original_read(path,*args,**kwargs)
  with patch.object(Path,'read_text',read_text):
   self.write();build.processar(self.input,self.root)
   self.assertTrue(json.loads((self.app/'base-status.json').read_text())['expansion_applied'])
   # Same totals and date cannot authorize a changed note.
   self.prior(old);self.data['abas'][0]['linhas'][0][6]+=' tampered'
   self.reject('Aprovação manual necessária')
 def test_future_large_growth_still_rejected(self):
  rows=self.data['abas'][0]['linhas']
  extra=copy.deepcopy(rows[:len(rows)//2])
  for i,r in enumerate(extra):r[2]=str(900000000+i)
  rows.extend(extra);self.reject('Aprovação manual necessária')
 def test_legitimate_reduction_accepted(self):
  # A normal closing of 25% of FBR notes is allowed and does not erase other centers.
  rows=self.data['abas'][0]['linhas'];removed=0;new=[]
  for r in rows:
   if r[0]=='FBR' and removed<37:removed+=1;continue
   new.append(r)
  self.data['abas'][0]['linhas']=new
  self.write();build.processar(self.input,self.root)
  status=json.loads((self.app/'base-status.json').read_text())
  self.assertEqual(status['total'],863);self.assertEqual(status['coordination_counts']['FBR'],113)
  self.assertFalse(status['expansion_applied'])

class OfflineResourcesTest(unittest.TestCase):
 def test_html_resources_are_precached_with_exact_version(self):
  import ast,re
  from html.parser import HTMLParser
  app=ROOT/'notas-lc-campo'
  files=ast.literal_eval(re.search(r"FILES=(\[.*?\]);",(app/'sw.js').read_text()).group(1))
  resources=[]
  class Parser(HTMLParser):
   def handle_starttag(self,tag,attrs):
    a=dict(attrs)
    if tag=='script' and a.get('src'):resources.append(a['src'])
    if tag=='link' and a.get('rel') in ('stylesheet','manifest'):resources.append(a['href'])
  Parser().feed((app/'index.html').read_text())
  self.assertTrue(resources)
  for resource in resources:self.assertIn(resource,files)
