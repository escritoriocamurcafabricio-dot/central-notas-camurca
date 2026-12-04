# Central de Notas Camurça

Aplicação pessoal para consultar e organizar notas fiscais recebidas pela NFEmail, começando exclusivamente pela **Loja 1 (loja principal)**.

## Estado atual do projeto

- **Worker Cloudflare:** `central-notas-camurca`
- **Versão funcional validada:** 1.3.1
- **Banco D1:** `central-notas-camurca-db`
- **Binding D1:** `DB_NOTAS`
- **Binding Workers AI:** `AI`
- **Repositório:** `escritoriocamurcafabricio-dot/central-notas-camurca`
- **Branch de produção:** `main`

O teste isolado de leitura de PDF foi concluído com sucesso. Os sete campos previstos foram identificados corretamente:

1. Empresa emissora
2. Número da nota
3. Chave de acesso
4. CNPJ do destinatário
5. Data de emissão
6. Primeiro vencimento do boleto
7. Valor total

**Importante:** o teste de PDF não consultou a fila da NFEmail e não gravou dados no D1.

## Estrutura do projeto

```text
central-notas-camurca/
├── docs/
│   └── PLANO-DE-TESTES.md
├── src/
│   └── worker.js
├── .gitignore
├── CHANGELOG.md
├── LEIA-ME.txt
├── README.md
├── package.json
├── package-lock.json
└── wrangler.jsonc
```

## Tecnologias

- Cloudflare Workers: aplicação e API.
- Cloudflare D1: banco de dados.
- Cloudflare Workers AI: processamento de PDFs.
- NFEmail API: futura integração para recebimento das notas.
- Node.js, npm e Wrangler: desenvolvimento e validação.

## Preparar o ambiente

Abra o terminal na pasta do projeto e execute:

```cmd
npm ci
```

## Validar antes de enviar alterações

Verificar a sintaxe:

```cmd
node --check .\src\worker.js
```

Verificar a configuração de publicação:

```cmd
npx.cmd wrangler deploy --dry-run
```

## Integração GitHub e Cloudflare

O repositório está conectado ao Cloudflare Workers Builds.

- Repositório: `central-notas-camurca`
- Branch de produção: `main`
- Publicação automática: habilitada e testada.
- Um `git push` para `main` pode iniciar um build e publicar uma nova versão.

**Atenção:** revise e valide as alterações antes de enviar para `main`, pois o envio pode publicar automaticamente na produção.

## Secrets e credenciais

Os seguintes secrets são configurados diretamente no Cloudflare:

- `NFEMAIL_API_KEY_LOJA1`
- `NFEMAIL_CNPJ_LOJA1`
- `ADMIN_TOKEN`

Nunca coloque tokens, chaves de API ou credenciais no GitHub.

Não compartilhe esses valores em mensagens, documentos ou arquivos de configuração públicos.

## Regras de segurança e operação

1. Trabalhar exclusivamente com os dados da Loja 1.
2. Não emitir, cancelar ou excluir documentos fiscais.
3. Não consultar a fila NFEmail sem autorização explícita.
4. Não ativar sincronização automática antes da conclusão dos testes manuais.
5. Não gravar dados reais no D1 durante testes isolados.
6. Não executar gravações no D1 sem autorização específica.
7. Revisar o código e validar a publicação antes de cada envio para produção.

## Próximas etapas

- Consolidar e testar a integração com a NFEmail.
- Validar a recuperação de XML e PDF.
- Implementar o armazenamento dos documentos.
- Testar a gravação controlada no D1, somente após autorização.
- Construir a interface de consulta das notas.
- Planejar notificações de novas notas no computador.

---

**Projeto:** Central de Notas Camurça