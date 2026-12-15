# Mapa do Projeto — Central de Notas Camurça

```text
Central de Notas Camurça
|
+-- Interface web (React + Vite) [UI]
|   +-- Visão geral / indicadores
|   +-- Lista e busca de notas
|   +-- Filtro por loja (5 lojas)
|   +-- Área de lojas
|   +-- Futuro: abrir/baixar PDF e XML
|   +-- Futuro: alertas no computador
|
+-- Cloudflare Worker [API]
|   +-- Autenticação administrativa
|   +-- Integração NFEmail (Basic Auth no servidor)
|   +-- Rotas de consulta e processamento
|   +-- Futuro: contexto/credencial por loja
|
+-- Cloudflare D1 [METADADOS]
|   +-- Cadastro das lojas
|   +-- Metadados das notas
|   +-- Chave de acesso de 44 dígitos como chave de deduplicação
|
+-- Cloudflare R2 privado [ARQUIVOS]
|   +-- XML original
|   +-- PDF/DANFE original
|
+-- NFEmail [ORIGEM]
    +-- Loja 1 configurada atualmente
    +-- Lojas 2–5 pendentes
    +-- Fila normal protegida: não consultar sem autorização
```

## Fluxo-alvo
NFEmail -> Worker (credenciais no servidor) -> validação/deduplicação -> D1 (metadados) + R2 (XML/PDF) -> Interface web.

## Princípios
- Isolamento por loja/CNPJ.
- Preservar datas originais da nota.
- Deduplicar pela chave de acesso.
- Não expor segredos no navegador.
- Interface pode evoluir com dados fictícios antes da integração.
- Sincronização e notificações só depois de validação e autorização.
