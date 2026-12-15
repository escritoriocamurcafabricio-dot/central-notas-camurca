-- Central de Notas Camurça — ativação controlada das cinco lojas
-- Execute no D1: central-notas-camurca-db (Production).
-- Não contém nem altera Secrets/API Keys/CNPJs.

SELECT id, nome, ativa
FROM lojas
WHERE id IN ('loja1', 'loja2', 'loja3', 'loja4', 'loja5')
ORDER BY id;

UPDATE lojas
SET ativa = 1
WHERE id IN ('loja1', 'loja2', 'loja3', 'loja4', 'loja5');

SELECT id, nome, ativa
FROM lojas
WHERE id IN ('loja1', 'loja2', 'loja3', 'loja4', 'loja5')
ORDER BY id;
