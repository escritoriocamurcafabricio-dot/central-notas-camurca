
-- CENTRAL DE NOTAS CAMURÇA
-- Migração inicial para o D1 de PREVIEW
-- Compatível com as consultas identificadas no Worker 1.4.4

-- 1. Cadastro de lojas
CREATE TABLE IF NOT EXISTS lojas (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    ativa INTEGER NOT NULL DEFAULT 1
);

-- Cadastro inicial necessário para o Worker atual
INSERT OR IGNORE INTO lojas (id, nome, ativa)
VALUES ('loja1', 'Loja 1', 1);


-- 2. Notas fiscais
CREATE TABLE IF NOT EXISTS notas_fiscais (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loja_id TEXT NOT NULL,
    row_id_nfemail TEXT,
    cod_nfemail TEXT,
    cod_nsu TEXT,
    chave_acesso TEXT NOT NULL,
    cnpj_emitente TEXT,
    nome_emitente TEXT,
    razao_social_emitente TEXT,
    numero_nota TEXT,
    status TEXT,
    valor_total REAL,
    data_emissao TEXT,
    data_autorizacao TEXT,
    data_recebimento TEXT,
    data_cancelamento TEXT,
    primeiro_vencimento TEXT,
    dados_originais TEXT,

    FOREIGN KEY (loja_id) REFERENCES lojas(id),
    UNIQUE (loja_id, chave_acesso)
);

CREATE INDEX IF NOT EXISTS idx_notas_fiscais_loja
ON notas_fiscais (loja_id);

CREATE INDEX IF NOT EXISTS idx_notas_fiscais_emissao
ON notas_fiscais (data_emissao);


-- 3. Notificações
CREATE TABLE IF NOT EXISTS notificacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loja_id TEXT NOT NULL,
    nota_id INTEGER NOT NULL,
    tipo TEXT NOT NULL,
    titulo TEXT NOT NULL,
    mensagem TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (loja_id) REFERENCES lojas(id),
    FOREIGN KEY (nota_id) REFERENCES notas_fiscais(id)
);

CREATE INDEX IF NOT EXISTS idx_notificacoes_loja
ON notificacoes (loja_id, criado_em);


-- 4. Fila de processamento NFEmail
CREATE TABLE IF NOT EXISTS nfemail_fila_pendente (
    id TEXT PRIMARY KEY,
    chave_acesso TEXT,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente',
    tentativas INTEGER NOT NULL DEFAULT 0,
    ultimo_erro TEXT,
    criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_nfemail_fila_pendente_status
ON nfemail_fila_pendente (status, criado_em);
