// Synthetic notes exclusively for regression tests. No publication or daily SAP dependency.
const columns=['Coordenação','TAM','Número da Nota','Prioridade','Data da Nota','Ativo','Descrição','Código anomalia','Anomalia','Marcador inic.','Distância inic.','Marcador final','Distância final','Campo de ordenação','Centro de trabalho responsável','Texto longo da nota'];
function row(center,id,asset,department,start='KM530',offset='0',end=start,endOffset=offset){
 return [center,'M23',id,'3-Média','2026-10-26',asset,'Descrição de teste','AM42','Dormente de teste',start,offset,end,endOffset,'',department+'TESTE',''];
}
export function fixtureBase(){
 return {versao_base:'2026-10-26',abas:[
  {colunas:[...columns],linhas:[
   row('FBC','000090000001','MF-TST-TEST_FBC-L000001','V','KM100'),
   row('FBJ','000090000002','MF-LC1-TEST_FBJ-L000001','E','KM200'),
   row('FFB','000090000003','MF-LC1-TEST_FFB-L000001','V','KM300'),
   row('FCL','000090000004','MF-LC2-TEST_FCL-L000001','I','KM400'),
   row('FBR','000090000005','MF-VPB-FBV_FBV-L000001-FILAESQ','I','KM529','0.900','KM530','0.100'),
   row('FBR','000090000006','MF-VPB-TESTE_FBR-L000001','V'),
   row('FBV','000090000007','MF-VPB-FBV_FBV-L000001','E'),
   row('FBV','000090000008','MF-VPB-TESTE_FBV-L000001','I'),
   row('FBR','000090000009','MF-VPB-TESTE_FBR-L000001','E','KM545'),
   row('FBV','000090000010','MF-VPB-TESTE_FBV-L000001','V','','','',''),
   row('FBV','000090000011','MF-VPB-TESTE_FBV-L000001','V','KM0','-1')
  ]},
  {colunas:['TAM','Descrição'],linhas:[['M23','Teste'],['YAG','ATGMS']]}
 ]};
}
