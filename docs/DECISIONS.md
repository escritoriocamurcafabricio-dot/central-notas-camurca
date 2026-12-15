# Decisões Técnicas — Central de Notas Camurça

## DEC-001 — Frontend separado do Worker
**Decisão:** manter o Worker na raiz do repositório e criar o frontend React + Vite dentro de `web/`.
**Motivo:** evita misturar dependências e comandos do frontend com o deploy do Worker.
**Impacto:** instalar dependências e executar build dentro de `web/`.

## DEC-002 — Credenciais somente no servidor
**Decisão:** chaves NFEmail, CNPJs secretos e `ADMIN_TOKEN` permanecem nos secrets do Cloudflare Worker.
**Motivo:** variáveis `VITE_*` são incorporadas ao bundle público do navegador.

## DEC-003 — Interface demonstrativa antes da integração
**Decisão:** a primeira tela usa dados fictícios e não chama NFEmail, D1 ou R2.
**Motivo:** construir e validar navegação sem consumir fila nem gravar dados reais.

## DEC-004 — Preparação para cinco lojas
**Decisão:** UI e arquitetura devem prever cinco lojas com isolamento por identificador.
**Estado:** somente Loja 1 está configurada no Worker segundo os registros disponíveis; cadastro das demais ainda pendente.

## DEC-005 — Publicação segura
**Decisão:** mudanças da interface devem ser enviadas inicialmente para branch separada.
**Motivo:** o branch `main` está associado ao Cloudflare Workers Builds; o GitHub consultado ainda contém Worker 1.3.1 sem binding R2, divergindo do Worker 1.4.4 informado como implantado.
