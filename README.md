<<<<<<< HEAD
# Central de Notas Camurça

Aplicação pessoal para consultar e organizar notas fiscais recebidas pela NFEmail, começando pela Loja 1.

## Estado atual

- Worker Cloudflare: `central-notas-camurca`
- Versão publicada: `1.3.1`
- Banco D1: `central-notas-camurca-db`
- Binding D1: `DB_NOTAS`
- Binding Workers AI: `AI`
- Teste isolado de PDF concluído: os sete campos foram identificados corretamente.
- O teste isolado não consultou a fila NFEmail e não gravou dados no D1.

## Estrutura

```text
src/worker.js
docs/PLANO-DE-TESTES.md
package.json
package-lock.json
wrangler.jsonc
README.md
CHANGELOG.md
.gitignore
```

## Requisitos

- Node.js e npm
- Conta Cloudflare com acesso ao Worker e ao D1
- Wrangler instalado como dependência do projeto

## Preparar o ambiente

Na pasta do projeto:

```powershell
npm ci
```

Validar sintaxe e configuração antes de qualquer publicação:

```powershell
node --check .\src\worker.js
npx.cmd wrangler deploy --dry-run
```

A publicação deve ser feita manualmente e somente após revisão e autorização:

```powershell
npx.cmd wrangler deploy
```

## Secrets e configurações privadas

Os seguintes secrets são configurados diretamente no Cloudflare e **não devem ser colocados no GitHub**:

- `NFEMAIL_API_KEY_LOJA1`
- `NFEMAIL_CNPJ_LOJA1`
- `ADMIN_TOKEN`

Não compartilhe valores de tokens, chaves ou credenciais. O arquivo `wrangler.jsonc` pode conter nomes de bindings e identificadores de recursos, mas nunca valores secretos.

## Regras de segurança do projeto

- Não emitir, cancelar ou excluir documentos fiscais.
- Não executar consultas à fila NFEmail sem autorização explícita.
- Não ativar sincronização automática antes da conclusão dos testes manuais.
- Não gravar dados reais no D1 durante testes que foram definidos como isolados.
- Revisar alterações e executar `--dry-run` antes de publicar.
=======
# central-notas-camurca
>>>>>>> 84ef8c7c1a8aa54b099fa558262a3af1dbb6cbf3
