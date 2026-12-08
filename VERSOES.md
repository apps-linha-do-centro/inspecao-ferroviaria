# Histórico de publicações

## V27 — km durante a inspeção de trem

O km ferroviário aparece junto ao status do GPS e acompanha a posição. Nos novos apontamentos, LC1 e LC2 são preenchidos apenas na FCL. A base ferroviária é a mesma da V26.

## V26 — base ferroviária corrigida

A [Inspeção Ferroviária V26](https://inspecao-ferroviaria-via.felipe-lemos090191.chatgpt.site/) usa uma base de 453.166 segmentos, com 4.399 ligações recuperadas dos pontos originais e 7 interpolações curtas.

A cópia [railway-segments-v3.bin.gz](railway-segments-v3.bin.gz) contém o mesmo arquivo binário usado pelo aplicativo. Após descompactar, o SHA-256 de `railway-segments-v3.bin` é `3384dfdccc8caefd765b32dc25a955c5b5d7200258e8825373ea6bed28ff108c`.

## V25 — GPS durante a inspeção de trem

Mapa com base ferroviária local, posição em movimento, sentido de deslocamento, precisão e idade da última leitura. A inspeção usa a posição medida perto do momento do apontamento e mantém o KM manual como alternativa.

O navegador prepara os arquivos da nova versão mantendo ativa a versão usada pelas telas já abertas. A atualização mantém o cache imediatamente anterior e não altera a base local de inspeções, fotos, rascunhos e histórico. Esta distribuição mantém o endereço e o manifesto da V24.

## V24 — 27/11/2026

Inspeção a pé com foto opcional da anomalia, rodapé com KM, coordenadas e horário do registro, e inclusão no PDF. O mesmo aplicativo é compilado para Sites e GitHub Pages. O comando pnpm build:pages gera a distribuição em github-pages/dist/.

Para voltar à V23, consulte a branch inspecao-v23-retorno. No repositório público, restaure somente index.html, sw.js e os demais arquivos da aplicação referenciados pela publicação V23. Preserve notas-lc-campo e os dados locais do navegador. As fotos da V24 voltam a ser exibidas ao retornar à V24.

## V23 — referência recuperável

Código do Sites e7bfa7a17ac57211a00e53ec3ab08f0167bea9a7, com adaptação de caminhos e cache para GitHub Pages. A base IndexedDB permanece na versão 2. Para recompilar a distribuição estática, execute pnpm build:pages a partir da raiz.

## V16 — 08/10/2026

Atualização a partir do Sites, origem ffce6bf5ba19632ae7efa92386343aa222e4fd4c.

- Brita descarregada dentro de Lastro.
- Taludes e Aterros com três opções; mantidos 10 botões.
- Falta de canaleta de crista em Drenagem.
- KM manual para precisão acima de 100 m ou localização ferroviária indisponível, preservando GPS original.
- Teclado numérico, sinal + automático, instruções curtas e precisão com uma casa decimal.

Compilação e 21 cenários simulados aprovados. Validação real em iPhone/Android permanece pendente, conforme autorizado. Dados locais e aplicativo Notas LC preservados.

O histórico de commits mantém as versões anteriores. Para reverter, restaure os arquivos da inspeção em um novo commit, preservando notas-lc-campo/.
