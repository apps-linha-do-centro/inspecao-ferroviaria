# Notas LC — duas entradas independentes (V3, 27/10/2026)

Gmail pessoal → Apps Script `atualizarNotasLC` (gatilho existente de 15 minutos) → branch `notas-lc-inbox` → workflow `atualizar-notas-lc.yml` → `main` → GitHub Pages.

## Entradas

- Base completa de notas: `automation/incoming.csv`, com as 13 colunas obrigatórias do relatório LC. O campo opcional `Campo de ordenação` também é preservado quando presente. Mantém as validações de remetente, estrutura, identificadores, criticidade, perfil ferroviário e variação máxima de 35% do volume.
- Tratativas: `automation/tratativas/<sha256>.csv`. Cada anexo distinto fica preservado; novos arquivos não substituem os anteriores. São exigidas as colunas Colaborador, Início conferência, Número da Nota, Tratativa e Texto livre, com os nomes completos do consolidado.
- Os arquivos podem chegar juntos, separados, em horários distintos e com nomes/assuntos diferentes. A classificação usa as colunas. PDFs, imagens, Excel e relatórios sem o contrato são ignorados.
- O Apps Script consulta os últimos sete dias para recuperar atrasos. Não altera leitura, marcadores ou conteúdo dos e-mails.
- Dois CSVs completos de notas no mesmo e-mail são ambíguos: a parte de notas é bloqueada para revisão, mas os consolidadores de conferências ainda são processados.

## Idempotência e publicação

`processed-inputs.json` registra o SHA-256 da base de notas e dos anexos de tratativas aceitos. Não depende do SHA global da branch de entrada. Reenvios idênticos não geram nova conferência ou publicação. A marcação só é gravada no mesmo commit que os dados validados.

O workflow usa scripts da própria `main`, sem depender da antiga branch de ferramentas. Cada arquivo é validado separadamente; uma entrada rejeitada mantém a última base dessa categoria, sem impedir a outra categoria válida. Ao final, erros ficam visíveis no Actions. O agendamento também recupera entradas não processadas de dias anteriores.

## Números das notas

- Telas, CSV e PDF exibem números sem zeros à esquerda (ex.: `000014001617` → `14001617`). A transformação é textual, sem conversão para número.
- Os IDs originais da base e das inspeções continuam salvos para manter o vínculo com avaliações anteriores. A importação continua validando duplicidades após normalizar zeros.

## Conferida 60d

- O importador e a interface associam IDs numéricos como texto, removendo apenas zeros à esquerda. Os identificadores originais das notas e das inspeções locais são preservados.
- Apenas `Manter` produz confirmação de existência. A aplicação mostra um círculo verde com dias decorridos e permite abrir responsável e data. As outras tratativas não são reclassificadas pelo importador.
- Cada confirmação mantém sua data original. O CSV atual informa o início da conferência, sem horário; essa limitação aparece nos detalhes. O recebimento do e-mail e a reimportação não renovam o prazo.
- O indicador vale enquanto a diferença de dias civis em `America/Sao_Paulo` for 0 a 59. Ao completar 60 dias, desaparece. Outro `Manter` recente renova a confirmação.
- Notas confirmadas são excluídas do filtro Não avaliadas durante a validade. O filtro `Conferida 60d` seleciona essas notas. As seleções simultâneas usam união.
- `audit-data.js` armazena apenas ID normalizado, nome, dia e origem. Texto livre não é publicado nesse recurso. O histórico é mesclado sem apagar confirmações porque uma nota está temporariamente fora da base.
- O service worker inclui os recursos de conferência, e o cache muda com alterações da base, código ou conferências. Não limpa IndexedDB nem histórico de inspeções.

## Atualização opcional no aparelho

- Ao abrir, voltar ao aplicativo ou recuperar a conexão, a interface consulta `base-status.json` pela rede sem usar o cache do service worker. Só oferece **Atualizar base** quando a versão publicada é diferente da carregada.
- A base baixada é validada e salva em IndexedDB separado antes de substituir a base em uso. A inspeção e o histórico são preservados; um formulário de avaliação aberto termina antes da troca em memória.
- Sem sinal ou se o download falhar, a base anterior continua disponível. Quando a versão carregada coincide com a publicada, há apenas um pequeno indicador verde ao lado da data. A verificação manual fica no rodapé.
- O importador preserva `Campo de ordenação` do CSV, inclusive na publicação atual. Se um relatório não trouxer a coluna, a interface indica que ela não foi informada.

## Apps Script

O arquivo `apps-script-v3-extension.gs` usa os auxiliares da V2 e a propriedade existente `GITHUB_TOKEN`, sem reproduzir ou mudar o segredo. Antes da instalação, preservar o código V2; renomear a função antiga para `atualizarNotasLC_V2_DESATIVADA` e acrescentar a extensão V3. Não reinstalar o gatilho: o nome ativo continua `atualizarNotasLC`.

## Verificação e recuperação

Rodar os testes Python `test_*.py`, `test-audit-ui.mjs` e `test-apps-script.mjs`. Cobrem CSVs juntos/separados, repetição, falha isolada, IDs com zeros, auditor/data, prazo e recursos offline.

Backup do GitHub anterior: branch `backup/notas-lc-antes-conferencias-20261027`, commit `07b9c1b5ff698bb86767abeffad44bef0956ca44`. O Apps Script conserva a V2 em `BackupV2_20261027.html`, como texto sem execução. A versão Sites usada para ensaio é independente do GitHub e não recebe sincronização automática.


## Ampliação de 16/11/2026 — FBR e FBV

`coordination-policy.json` define explicitamente seis centros autorizados e seus ramais observados na extração. A inclusão de novos códigos exige alteração revisada dessa política. O conversor preserva o contrato detalhado e os limiares de perfil ferroviário (75%) e datas (80%), exigindo 100% dos centros reconhecidos. O build exige as seis coordenações e bloqueia reduções superiores a 35% por coordenação, além da variação global de 35%.

A única exceção nova exige data 16/11/2026, base anterior de 1.651 notas, contagem exata de cada coordenação, SHA-256 do CSV sanitizado e das linhas convertidas, e retenção de todos os IDs anteriores. Depois da expansão para 4.632, essa exceção não se aplica novamente. Não há flag para ignorar validações.

### Instalação pendente no Apps Script externo

1. No projeto Google que já executa `atualizarNotasLC`, preserve uma cópia do código atual.
2. Substitua **integralmente a extensão V3** pelo conteúdo atualizado de `apps-script-v3-extension.gs`. Não cole uma segunda cópia das mesmas funções/constantes.
3. Preserve os auxiliares V2 (`normalizarColuna_`, `extrairEmail_`, `requisicaoGitHub_`, `lerConteudoGitHub_`, `bytesIguais_`, `dispatchAtualizacao_`), `CONFIG`, a propriedade secreta `GITHUB_TOKEN` e o gatilho de `atualizarNotasLC`. A V4 não chama mais o validador restrito aos quatro centros da V2.
4. Confira `CONFIG.remetentes` com o endereço verificado `gilberto.viana@mrs.com.br`, destinatário pessoal já configurado, repositório `apps-linha-do-centro/inspecao-ferroviaria`, branch `notas-lc-inbox`, caminho `notas-lc-campo/automation/incoming.csv`, fuso `America/Sao_Paulo` e limite de anexo de pelo menos 999136 bytes. Não acrescente remetentes sem autorização.
5. Salve e execute `atualizarNotasLC` uma vez. Confira o log e o workflow no GitHub. O fluxo deve reconhecer todas as seis coordenações; anexos parciais são rejeitados. Não recrie nem altere o horário do gatilho existente.

A extensão sanitiza o CSV de notas antes de enviá-lo ao repositório público, conservando as 13 colunas obrigatórias e os dois campos opcionais utilizados. Autores, responsáveis nominais e ordens do SAP não são enviados nessa entrada nova. Não há alteração dos arquivos de tratativas já existentes. Essa minimização não comprova autorização corporativa para publicação dos dados operacionais ou das conferências: a política interna da MRS não foi fornecida.

Os scripts de produção continuam vindo de `main`; não se deve mesclar a branch antiga `notas-lc-inbox` sobre `main`. Ela contém versões antigas da interface e serve somente de caixa de entrada.

### Geografia

A revisão de 16/11/2026 recuperou a planilha original `Eixo_Pontos_unificado_4326_5M 5.xlsx`, no Drive, pasta `1 - Quilometragem e georreferência`. O binário raiz já continha FBR/FBV, porém codificava os ramais desses centros como vazios. A planilha original contém `LocalInst`, `Deno`, `Linha`, `Coord`, `Ramal`, `LocInstSup`, `KM`, `Latitude` e `Longitude` e permite incorporar os trechos sem inventar relações.

`import_geography.py` acrescentou 39 referências FBR (19.426 segmentos) e 34 FBV (17.383 segmentos). As 238 referências e os 111.296 segmentos anteriores foram preservados, com os mesmos índices e bytes. `geography-source.json` registra SHA-256 do Excel, regras, contagens e hashes para auditoria. Não foi publicada a planilha completa. O importador requer Python com openpyxl para ler o Excel e só precisa ser executado quando a geografia original for atualizada.

O agrupamento usa os campos originais de coordenação, ramal, ativo, ativo superior, linha e denominação. Isso mantém separados registros cujo LocalInst é igual, mas o LocInstSup difere na origem. Segmentos com lacuna física ou de KM superior a 30 m são excluídos. Não há extrapolação fora dos segmentos existentes.

O GPS passa a usar VPB/TOD de FBR e VPB/ACL de FBV disponíveis na origem. A busca manual continua oferecendo referências das notas quando uma linha não consta dessa tabela. Não se declara cobertura total de todos os ativos das novas coordenações: por exemplo, não foram encontrados pontos originais FBR/LHO nesta planilha. Nesses casos a consulta manual permanece disponível e não recebe coordenadas fictícias.

Nos detalhes da nota, o ativo e o KM são cruzados com a linha de referência para calcular a coordenada inicial/final e oferecer Ver no mapa. Essa coordenada é identificada como tabela ferroviária e não substitui o GPS real do clique de avaliação. Se houver mais de uma linha ou posições divergentes, a aplicação informa a ambiguidade e não escolhe uma coordenada arbitrária. O GPS e a tabela mantêm suas origens distintas.

Uma nota pode estar atribuída no SAP a FBR e usar um ativo que a tabela territorial cadastra como FBV. A associação física só atravessa essa diferença quando o ramal e o ativo superior coincidem com a geometria original validada. O centro original da nota e o centro da tabela não são modificados. Isso recupera as 50 notas da faixa do km 530 na referência geográfica de Belo Vale, incluindo as cinco atribuídas a FBR.

URLs e cache acompanham código e geografia. Atualizações normais de notas não substituem `tracks.json` nem `rail.bin.gz`.


### Recuperação

Backup: branch `backup/notas-lc-antes-ampliacao-20261116`, commit `45dae4ed2614bc3f3a7de5359d14ee8d42ac65eb`. Para reverter, restaurar somente os arquivos desta alteração em um novo commit, mantendo alterações posteriores e históricos. Não forçar o ponteiro de `main`. Reverter o Apps Script externo a partir da cópia preservada no Google quando necessário.


### Consulta manual corrigida no km 530 (16/11/2026)

A lista manual usa a união de referências geométricas na tolerância informada e ativos distintos com notas válidas nessa mesma faixa. Referências extraídas das notas são identificadas como `Base de notas · sem geometria GPS`, mantendo ativo, coordenação e ramal originais. Não se amplia o intervalo entre notas esparsas nem se criam coordenadas ou segmentos. A consulta continua isolada por coordenação e ramal; a escolha de uma linha de referência não restringe as demais linhas/AMVs/ativos da mesma coordenação/ramal na faixa. Referências manuais são preservadas no histórico por seu próprio cadastro, sem índice fictício na geometria de GPS.

Caso verificado: km 530+000 ±500 m possui 29 referências únicas na extração atual, 45 notas FBV e 5 FBR. A lista antes mostrava zero porque dependia exclusivamente de `rail.bin.gz`. Testes cobrem a origem das referências, intervalos, ausência de duplicidade, separação de ramais/coordenações, restauração e coordenadas nulas. Navegador confirmou 45 notas FBV e mesma referência após reabrir. `core.js` e `app.js` receberam URLs de versão correspondentes no HTML e no pré-cache para impedir mistura de versões.

Backup anterior à correção manual: branch `backup/notas-lc-antes-km530-20261116`, commit `2baa998ea94bcde90af3c0788318d6a3068c2916`. Base de notas, auditorias e arquivos geográficos não foram modificados.


### GPS e trabalho offline — revisão de 17/11/2026

- O GPS do navegador continua sendo solicitado mesmo sem internet. A disponibilidade física depende de permissão, aparelho e condições de recepção; a aplicação não pode garantir uma leitura do sistema operacional.
- Uma tentativa sem resposta tem prazo limitado e libera o botão. Em caso de indisponibilidade, pode-se confirmar uma leitura do próprio navegador de até 60 segundos; ela é identificada como GPS recente, conserva seu horário real e nunca é aplicada sem confirmação. Avaliações e fotos continuam solicitando uma leitura nova. Posições manuais não são convertidas em GPS.
- A base detalhada por ativos possui lacunas em trechos que já constam do arquivo original publicado no projeto, `railway-segments-v2.bin`. `build_gps_routes.py` recupera os segmentos originais por coordenação e ramal para uso apenas quando a geometria detalhada não encontra candidato. Não inventa ativo SAP nem linha, e exige confirmação do trecho. `gps-routes-source.json` registra os hashes e a procedência; a geometria detalhada existente permanece intacta.
- O preparo offline inclui o auxiliar GPS e as referências complementares, reutiliza o serviço já instalado quando está sem rede e tenta reparar somente arquivos ausentes. Uma falha na reparação não apaga os arquivos válidos. O cache acompanha também os novos recursos.
- Cada aparelho/navegador deve abrir o aplicativo com internet e concluir o preparo antes de ir ao campo. Se o sistema operacional tiver apagado o armazenamento ou o aparelho nunca tiver preparado a base, não há como baixar arquivos sem rede. Reabrir com internet prepara os arquivos sem apagar o histórico.
- Testes: leitura GPS sem rede, coordenada de campo, recusa de permissão, expiração do pedido, leitura recente/antiga, confirmação, retomada de posição, consulta manual, avaliações preservadas, cache completo, abertura por atalho sem rede e reparação após queda de conexão. O teste simula a API do GPS; não substitui um teste físico no iPhone do usuário.


### Georreferência completa das seis coordenações — 17/11/2026

A conferência integral com `Eixo_Pontos_unificado_4326_5M 5.xlsx` (SHA-256 `05dcbbc993c209f548e3e8a2e5d7a3f74eb19bd444e4d4d53b799136ee6bb6da`) encontrou 153.097 registros em FBC, FBJ, FBR, FBV, FCL e FFB, equivalentes a 153.093 referências únicas e quatro repetições exatas. A geometria anterior representava geograficamente 150.170 registros; faltavam 2.927. Algumas referências existentes eram apenas por ramal ou tinham associações incompletas de ativo/linha.

`complete_geography.py` preserva os 311 cadastros e os 148.105 segmentos existentes, com os mesmos índices e bytes, e acrescenta 6.910 pontos originais e 17 cadastros originais. A representação agora cobre todos os 153.097 registros, com coordenação, ramal, ativo, ativo superior, linha, denominação, KM e coordenadas da planilha. Os pontos repetidos não são duplicados. As outras coordenações da planilha não foram incorporadas ao escopo de notas da gerência.

Pontos isolados são codificados como registros de comprimento zero. `core.js` os reconhece na busca GPS, na consulta manual e na referência de KM. Não há novas ligações entre pontos, interpolação através de lacunas nem alteração de coordenadas. Uma posição baseada num ponto original exige confirmação no botão GPS. Posições diferentes com o mesmo ativo/KM permanecem distintas; consultas ambíguas não escolhem uma coordenada arbitrária. A restauração do histórico utiliza a identidade completa da referência, preservando os índices antigos.

`geography-completion.json` contém a origem, a contagem por coordenação, hashes dos grupos originais, hashes dos arquivos publicados e a conferência de completude. Os testes verificam cobertura, integridade do prefixo, duplicidades, idempotência, pontos descontínuos, ambiguidades, GPS offline, consulta manual, caches e avaliações salvas. A nova leitura independente da planilha inteira confirmou zero registros ausentes nas seis coordenações. Essa completude é relativa à planilha conferida; ela não garante qualidade física de dados conflitantes na própria origem nem recepção de GPS em qualquer aparelho.

Reprodução: `python3 notas-lc-campo/automation/complete_geography.py --source /caminho/planilha-original.xlsx --app notas-lc-campo`. O arquivo original fica fora do repositório. Repetir a execução com a mesma planilha preserva a auditoria e os recursos já completos. Atualizações diárias de notas continuam independentes da geografia.

### Uso em campo e abertura — 17/11/2026

Ao aceitar uma nova posição GPS ou confirmar o km manual, a consulta volta para **Na faixa atual** e salva essa preferência. **Todas as notas** continua disponível em Configurações. A restauração do histórico não troca o modo de consulta.

A cobertura geográfica é calculada uma vez por conjunto de notas/trechos e invalidada quando a base ou os trechos são substituídos. O texto e a abrangência dos avisos permanecem iguais. O complemento GPS é carregado em segundo plano e não bloqueia a abertura dos dados essenciais. A identidade final do cache inclui `gps.js`, `gps-routes.json` e `gps-routes.bin.gz`.

Regressões: `test-field-usability.mjs` e `test_cache_resources.py`, executadas nos fluxos de auditoria/atualização.

### Ramal Nexa (RPB / FBF_FAW)

Fonte: `01. NEXA.zip`, SHA-256 e índices originais em `nexa-source.json`. O importador `import_nexa.py` conserva coordenadas WGS84 originais e seleciona pontos após aproximadamente 5 m percorridos, preservando os marcos e o fim. Os 17.296 registros resultam em 1.040 pontos e 1.039 segmentos. Nenhum segmento da base anterior é modificado.

A quilometragem é **aproximada**: a distância acumulada entre mudanças do campo KM original é escalada entre os marcos inteiros. O final usa 5 + 93,510 m do DBF do eixo (arredondado para 5+094 no aplicativo). Sample e SEQ não são tratados como metros. A associação ao ativo MF-RPB-FBF_FAW-L000001 foi fornecida pelo usuário. A referência identifica somente esse ativo-raiz, inclusive a nota alocada em FCL, sem estender a associação a outros ativos do RPB. O nome da referência sinaliza “km aproximado”.

Reprodução: `python3 notas-lc-campo/automation/import_nexa.py --source /caminho/01.\ NEXA.zip --app notas-lc-campo`. O ZIP não é publicado. Os testes verificam GPS e consulta manual no km 0+111, marcos, preservação do binário anterior e isolamento de ramal/ativo.

### Testes de regressão independentes da extração diária

Os testes de comportamento (filtros, KM manual, GPS, YAG, atualização e conferências) usam cenários sintéticos: `test-fixtures.mjs` e dados criados nos testes Python. Não devem exigir a presença de um número de nota, colaborador, quantidade ou ocorrência em um KM na base diária. Uma nota pode sair da base por baixa legítima. Os testes de KM exercitam tanto a presença quanto a ausência de notas (inclusive FBR no KM 530); referências geográficas oficiais continuam disponíveis independentemente das notas.

As verificações de integridade dos arquivos geográficos reais, de cache e do contrato de entrada do SAP continuam obrigatórias. A validação da base recebida (coordenações, limites de volume, duplicidades, formato e datas) não deve ser removida nem ignorada para contornar uma falha de regressão. Arquivos de teste jamais devem virar dados publicados em `notes.json.gz` ou `audit-data.js`.
