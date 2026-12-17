-- CENTRAL DE NOTAS CAMURÇA
-- Migração 0002: referências dos documentos armazenados no R2
-- Aplicar primeiro no banco Preview.

ALTER TABLE notas_fiscais ADD COLUMN pdf_r2_key TEXT;
ALTER TABLE notas_fiscais ADD COLUMN xml_r2_key TEXT;
ALTER TABLE notas_fiscais ADD COLUMN pdf_bytes INTEGER;
ALTER TABLE notas_fiscais ADD COLUMN xml_bytes INTEGER;
ALTER TABLE notas_fiscais ADD COLUMN arquivos_salvos_em TEXT;
