# Roadmap — Central de Notas Camurça

Estados: BACKLOG, READY, IN_PROGRESS, BLOCKED, VALIDATING, DONE.

| ID | Estado | Tarefa | Critério de aceite |
|---|---|---|---|
| INF-001 | DONE | Criar Worker e D1 | Recursos identificados e Worker implantado (estado informado pelo usuário) |
| INF-002 | DONE | Criar bucket R2 privado e binding | Binding `R2_NOTAS` presente no ambiente implantado (informado pelo usuário) |
| TEST-001 | DONE | Testar R2 gravar/ler/excluir | Resposta 200; conteúdo correspondente; objeto temporário excluído |
| UI-001 | IN_PROGRESS | Criar esqueleto visual React + Vite | Interface inicia localmente e build de produção conclui |
| UI-002 | BACKLOG | Ajustar identidade visual e dados reais das lojas | Nomes/identificadores confirmados e filtros revisados |
| API-001 | BLOCKED | Reconciliar Worker 1.4.4 local com GitHub | Código local atual e branch remota comparados; configuração R2 preservada |
| ARC-001 | READY | Modelar cadastro multi-loja | Cinco lojas isoladas por ID/CNPJ; credenciais mantidas em secrets |
| DB-001 | BACKLOG | Definir esquema D1 multi-loja | Migração revisada, sem gravar dados reais antes de autorização |
| API-002 | BACKLOG | Criar endpoints de leitura para a interface | Respostas paginadas/autenticadas; nenhuma consulta de fila normal |
| DOC-001 | BACKLOG | Persistir PDF/XML no R2 | Teste controlado aprovado e objetos consultáveis por loja |
| NF-001 | BLOCKED | Definir recuperação histórica segura | Semântica de filtros/paginação da NFEmail confirmada |
| NF-002 | BACKLOG | Sincronização de novas notas | Frequência definida; idempotência e limites validados |
| UI-003 | BACKLOG | Conectar lista e detalhes à API | Filtros, campos, PDF e XML funcionando com dados reais |
| OPS-001 | BACKLOG | Notificações no computador | Notificação testada sem polling excessivo |

## Próximo passo único
Executar `npm install` e `npm run build` dentro de `web/`. Só depois fazer commit e push da interface em branch separada, nunca diretamente em `main` nesta etapa.
