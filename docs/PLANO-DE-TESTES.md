# Plano de testes — Central de Notas Camurça

## Etapa 1 — Leitura isolada de PDF

**Estado: concluída na versão 1.3.1.**

Campos conferidos:

1. Nome do emitente
2. Número da nota
3. Chave de acesso
4. CNPJ do destinatário
5. Data de emissão
6. Primeiro vencimento
7. Valor total

O endpoint de teste isolado deve continuar sem consultar a fila NFEmail e sem gravar no D1.

## Etapa 2 — Persistência controlada no D1

- Definir e revisar quais campos serão gravados.
- Confirmar identificação da loja pelo CNPJ destinatário.
- Testar duplicidade e integridade dos registros.
- Fazer o teste somente com autorização explícita para gravar dados.

## Etapa 3 — Integração controlada com NFEmail

- Revisar a documentação e o comportamento do endpoint.
- Confirmar como a fila é consumida ou marcada como consultada.
- Fazer uma chamada de teste somente com autorização explícita.
- Não ativar sincronização automática nesta etapa.

## Etapa 4 — Arquivos XML e PDF

- Validar obtenção dos dois arquivos.
- Definir armazenamento e vínculo com o registro da nota.
- Verificar acesso e recuperação dos arquivos.

## Etapa 5 — Interface e notificações

- Criar a tela de consulta.
- Exibir os dados e permitir visualizar/baixar os arquivos.
- Planejar notificações do Windows.
- Definir uma frequência de atualização que não sobrecarregue o serviço.

## Critérios antes de cada publicação

- Revisar o código alterado.
- Executar `node --check .\src\worker.js`.
- Executar `npx.cmd wrangler deploy --dry-run`.
- Confirmar os bindings `DB_NOTAS` e `AI`.
- Publicar somente após autorização explícita.
