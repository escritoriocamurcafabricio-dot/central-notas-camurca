# Estado do Projeto — Central de Notas Camurça

Atualizado em: 08/12/2026

## Objetivo
Aplicação pessoal para consultar notas fiscais recebidas pela NFEmail, com suporte planejado a cinco lojas. Cada loja deverá ter seus dados, credenciais e documentos isolados.

## Marco de infraestrutura confirmado pelo usuário
- Worker `central-notas-camurca` implantado na Cloudflare.
- D1 `central-notas-camurca-db`, binding `DB_NOTAS`.
- Bucket R2 privado `central-notas-camurca-arquivos`, binding `R2_NOTAS`.
- Teste temporário de R2 gravar/ler/excluir retornou sucesso; objeto de teste excluído.
- Workers AI binding `AI`.
- Teste de R2 não consultou NFEmail nem gravou no D1.
- Volume esperado: aproximadamente 15–20 notas por dia no total, somando as cinco lojas.

## Atenção: divergência entre produção/local e GitHub
A inspeção do repositório GitHub `escritoriocamurcafabricio-dot/central-notas-camurca`, branch `main`, em 08/12/2026 encontrou:
- `src/worker.js` declara `VERSION = "1.3.1"`.
- `wrangler.jsonc` consultado no GitHub não contém binding R2.
- `README.md` ainda descreve apenas Loja 1 e versão 1.3.1.

Isso diverge do estado mais recente relatado pelo usuário (Worker 1.4.4 com binding R2 e teste concluído). Não substituir o Worker nem publicar para `main` até reconciliar a versão local com o GitHub. A versão local 1.4.4 e o teste R2 são registrados como confirmação do usuário, não como conteúdo atualmente confirmado no GitHub.

## Estado da interface
- `web/` é a nova aplicação React + Vite.
- Versão inicial 0.1.0, somente interface demonstrativa.
- Os dados exibidos são fictícios.
- Não há integração API, D1, R2 ou NFEmail nesta etapa.
- A navegação visual prevê cinco lojas; nomes reais e credenciais das lojas ainda não foram inseridos.

## Segurança e operação
- Nunca colocar `ADMIN_TOKEN`, chave NFEmail ou CNPJ secreto no frontend ou no GitHub.
- Não consultar a fila normal NFEmail sem autorização explícita.
- Não iniciar sincronização automática antes de concluir testes controlados.
- Não gravar dados reais no D1 sem autorização específica.
- Não habilitar cobrança ou assinatura paga sem autorização informada do usuário.
- Enviar primeiro as mudanças de interface para branch separada; não publicar diretamente em `main`, pois o branch de produção está conectado ao Cloudflare Workers Builds.

## Próximo passo
Extrair os arquivos `web/` e os documentos de continuidade na cópia local correta do repositório; instalar dependências e executar `npm run build` dentro de `web/`. Depois enviar os arquivos em branch separada via CMD.
