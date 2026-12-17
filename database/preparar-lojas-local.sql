-- SOMENTE para D1 LOCAL do Wrangler (não executar em Production).
-- Prepara as cinco linhas para o teste local de identificação.

INSERT INTO lojas (id, nome, ativa) VALUES
  ('loja1', 'Loja 1', 1),
  ('loja2', 'Loja 2', 1),
  ('loja3', 'Loja 3', 1),
  ('loja4', 'Loja 4', 1),
  ('loja5', 'Loja 5', 1)
ON CONFLICT(id) DO UPDATE SET
  nome = excluded.nome,
  ativa = 1;

SELECT id, nome, ativa
FROM lojas
WHERE id IN ('loja1', 'loja2', 'loja3', 'loja4', 'loja5')
ORDER BY id;
