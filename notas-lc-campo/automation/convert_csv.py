#!/usr/bin/env python3
import csv,gzip,json,sys,datetime,re,unicodedata,hashlib
from pathlib import Path

src,dest=map(Path,sys.argv[1:3])
POLICY=json.loads(Path(__file__).with_name("coordination-policy.json").read_text())

# O nome e assunto do e-mail nao fazem parte da verificacao de identidade do relatorio.
# Exigimos o formato detalhado das notas LC, para nao confundir com AMV, OS ou analises parciais.
REQUIRED=(
    'Centro para centro de trabalho responsável',
    'Tipo de atividade de manutenção',
    'Número da nota',
    'Texto referente à prioridade',
    'Data da nota',
    'Local de instalação TPLNR',
    'Texto breve',
    'Codificação 1',
    'Texto breve para o código',
    'Marcador para o ponto de partida',
    'Market Dist Start 2',
    'Marcador para o ponto final',
    'Maker Dist End 1',
)
def normalize_header(value):
    plain=''.join(ch for ch in unicodedata.normalize('NFKD',str(value or ''))
                  if not unicodedata.combining(ch))
    return re.sub(r'[^a-z0-9]', '', plain.casefold())

with src.open(encoding='utf-8-sig',newline='') as f:
    first=f.readline();f.seek(0);reader=csv.DictReader(f,delimiter=';' if first.count(';')>first.count(',') else ',',strict=True)
    names={normalize_header(h):h for h in (reader.fieldnames or []) if h is not None}
    if len(names)!=len(reader.fieldnames or []):
        raise SystemExit("REJEITADO: colunas duplicadas ou vazias")
    missing=[h for h in REQUIRED if normalize_header(h) not in names]
    if missing:
        raise SystemExit('REJEITADO: anexo nao e a base completa Notas LC. Faltam colunas: '+', '.join(missing))
    rows=list(reader)
    if any(None in r or any(v is None for v in r.values()) for r in rows):
        raise SystemExit("REJEITADO: registros com colunas incompatíveis")
    if not rows:
        raise SystemExit('CSV vazio')

def get(r,key):
    return (r.get(names[normalize_header(key)]) or '').strip()

def get_optional(r,key):
    name=names.get(normalize_header(key))
    return (r.get(name) or '').strip() if name else ''

# A validacao final em build.py tambem exige de 500 a 250000 registros, sem
# duplicidades, e bloqueia queda/aumento anormal da base (>35%) e criticidade inesperada.
# Para volumes de producao, acrescentamos verificacao do perfil ferroviario.
if len(rows)>=500:
    total=len(rows)
    invalid_ids=sum(not re.fullmatch(r'\d{7,15}',get(r,'Número da nota')) for r in rows)
    lc_centers=sum(get(r,'Centro para centro de trabalho responsável').upper() in POLICY['centers'] for r in rows)
    def known_asset(r):
        route=get(r,'Local de instalação TPLNR').upper().split('-')
        return len(route)>2 and route[0]=='MF' and route[1] in POLICY['centers'].get(get(r,'Centro para centro de trabalho responsável').upper(),[])
    lc_assets=sum(known_asset(r) for r in rows)
    for center in POLICY['centers']:
        group=[r for r in rows if get(r,'Centro para centro de trabalho responsável').upper()==center]
        if group and sum(known_asset(r) for r in group)/len(group)<.75:
            raise SystemExit('REJEITADO: perfil de ativos divergente na coordenação '+center)
    dates=sum(bool(re.fullmatch(r'\d{2}/\d{2}/20\d{2}',get(r,'Data da nota')))
              for r in rows)
    if invalid_ids or lc_centers!=total or lc_assets/total<.75 or dates/total<.80:
        raise SystemExit('REJEITADO: perfil divergente do relatorio de notas LC; '
                         f'IDs invalidos={invalid_ids}, centros LC={lc_centers}/{total}, '
                         f'ativos LC={lc_assets}/{total}, datas={dates}/{total}')
long_text_column = 'Texto longo da nota'
has_long_text = normalize_header(long_text_column) in names
out=[]
for r in rows:
    nota=get(r,'Número da nota')
    if not nota: raise SystemExit('Nota sem número')
    rawprio=get(r,'Texto referente à prioridade')
    # Preserve a classificacao original. Converter '3-Média' em 'P3'
    # muda o significado e quebra filtros/cores do aplicativo.
    priority=rawprio
    raw_center=get(r,'Centro para centro de trabalho responsável').upper()
    if raw_center not in POLICY['centers']: raise SystemExit('REJEITADO: coordenação desconhecida '+raw_center)
    centro=raw_center.removeprefix('C')
    row = [
      centro,get(r,'Tipo de atividade de manutenção'),nota,priority,
      get(r,'Data da nota'),get(r,'Local de instalação TPLNR'),
      get(r,'Texto breve'),get(r,'Codificação 1'),get(r,'Texto breve para o código'),
      get(r,'Marcador para o ponto de partida').replace('KM','KM '),
      get(r,'Market Dist Start 2'),get(r,'Marcador para o ponto final').replace('KM','KM '),
      get(r,'Maker Dist End 1'),get_optional(r,'Campo de ordenação'),
      get_optional(r,'Centro de trabalho responsável')
    ]
    if has_long_text:
        row.append(get_optional(r, long_text_column))
    out.append(row)
columns=['Coordenação','TAM','Número da Nota','Prioridade','Data da Nota','Ativo','Descrição','Código anomalia','Anomalia','Marcador inic.','Distância inic.','Marcador final','Distância final','Campo de ordenação','Centro de trabalho responsável']
if has_long_text:
    columns.append(long_text_column)
data={'source_sha256':hashlib.sha256(src.read_bytes()).hexdigest(),'versao_base':datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).strftime('%Y-%m-%d'),'abas':[{'colunas':columns,'linhas':out},{'colunas':['TAM','Descrição'],'linhas':[]}]}
with gzip.open(dest,'wt',encoding='utf-8',compresslevel=9) as f: json.dump(data,f,ensure_ascii=False,separators=(',',':'))
print('Notas convertidas:',len(out))


