import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const cnpjs = [
  '20711409000123',
  '11111111000111',
  '22222222000122',
  '33333333000133',
  '44444444000144',
];
const rows = cnpjs.map((_, i) => ({ id: `loja${i + 1}`, nome: `Loja ${i + 1}`, ativa: 1 }));

function makeEnv({ duplicate = false, inactive = false, missingKey = null } = {}) {
  const tableColumns = {
    lojas: ['id', 'nome', 'ativa'],
    notas_fiscais: ['id', 'loja_id', 'chave_acesso'],
    notificacoes: ['id', 'loja_id', 'nota_id', 'tipo', 'titulo', 'mensagem'],
    nfemail_fila_pendente: ['id', 'chave_acesso', 'payload_json', 'status', 'tentativas', 'ultimo_erro', 'criado_em', 'atualizado_em'],
  };
  const env = {
    ADMIN_TOKEN: 't'.repeat(40),
    DB_NOTAS: {
      prepare(sql) {
        return {
          all: async () => {
            const pragma = sql.match(/PRAGMA table_info\('(\w+)'\)/i);
            if (pragma) return { results: (tableColumns[pragma[1]] || []).map((name, i) => ({ name, type: 'TEXT', notnull: 0, pk: i === 0 ? 1 : 0 })) };
            if (sql.includes('SELECT id, nome, ativa FROM lojas')) return { results: rows };
            return { results: [] };
          },
        };
      },
    },
  };
  cnpjs.forEach((cnpj, i) => {
    const n = i + 1;
    env[`NFEMAIL_API_KEY_LOJA${n}`] = missingKey === n ? '' : `fake-key-${n}`;
    env[`NFEMAIL_CNPJ_LOJA${n}`] = duplicate && n === 2 ? cnpjs[0] : cnpj;
  });
  if (inactive) rows[2].ativa = 0;
  else rows[2].ativa = 1;
  return env;
}

async function call(path, env, { method = 'GET', body = null, token = true } = {}) {
  const headers = {};
  if (token) headers['X-Admin-Token'] = env.ADMIN_TOKEN;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const response = await worker.fetch(new Request(`https://local.test${path}`, {
    method, headers, body: body === null ? undefined : JSON.stringify(body),
  }), env);
  return { response, data: await response.json() };
}

test('lista as cinco lojas sem revelar os CNPJs completos', async () => {
  const env = makeEnv();
  const { response, data } = await call('/api/lojas', env);
  assert.equal(response.status, 200);
  assert.equal(data.total, 5);
  assert.equal(data.lojas.filter(x => x.configured).length, 5);
  assert.equal(JSON.stringify(data).includes(cnpjs[0]), false);
});

test('health informa as cinco lojas sem expor CNPJs completos', async () => {
  const { response, data } = await call('/api/health', makeEnv());
  assert.equal(response.status, 200);
  assert.equal(data.versao, '1.7.1');
  assert.equal(data.lojas.length, 5);
  assert.equal(JSON.stringify(data.lojas).includes(cnpjs[0]), false);
});

test('identifica corretamente cada um dos cinco CNPJs', async () => {
  const env = makeEnv();
  for (let i = 0; i < 5; i++) {
    const { response, data } = await call('/api/teste-identificacao-lojas', env, {
      method: 'POST', body: { cnpj_destinatario: cnpjs[i] },
    });
    assert.equal(response.status, 200);
    assert.equal(data.identificada, true);
    assert.equal(data.loja.id, `loja${i + 1}`);
    assert.equal(data.consumiu_fila_nfemail, false);
    assert.equal(data.gravou_no_d1, false);
    assert.equal(data.gravou_no_r2, false);
  }
});

test('rejeita CNPJ que não pertence a nenhuma loja', async () => {
  const { response, data } = await call('/api/teste-identificacao-lojas', makeEnv(), {
    method: 'POST', body: { cnpj_destinatario: '99999999000199' },
  });
  assert.equal(response.status, 422);
  assert.equal(data.identificada, false);
});

test('rejeita CNPJ duplicado em duas lojas', async () => {
  const { response, data } = await call('/api/teste-identificacao-lojas', makeEnv({ duplicate: true }), {
    method: 'POST', body: { cnpj_destinatario: cnpjs[0] },
  });
  assert.equal(response.status, 422);
  assert.equal(data.quantidade_correspondencias, 2);
});

test('identifica mas bloqueia uma loja inativa', async () => {
  const { response, data } = await call('/api/teste-identificacao-lojas', makeEnv({ inactive: true }), {
    method: 'POST', body: { cnpj_destinatario: cnpjs[2] },
  });
  assert.equal(response.status, 422);
  assert.equal(data.identificada, true);
  assert.equal(data.sucesso, false);
});

test('não considera uma loja configurada se faltar a API Key', async () => {
  const { response, data } = await call('/api/teste-identificacao-lojas', makeEnv({ missingKey: 4 }), {
    method: 'POST', body: { cnpj_destinatario: cnpjs[3] },
  });
  assert.equal(response.status, 422);
  assert.equal(data.identificada, false);
});

test('exige token administrativo', async () => {
  const { response } = await call('/api/lojas', makeEnv(), { token: false });
  assert.equal(response.status, 401);
});


test('valida token administrativo e informa o mínimo esperado', async () => {
  const env = makeEnv();
  const { response, data } = await call('/api/auth/check', env);
  assert.equal(response.status, 200);
  assert.equal(data.autenticado, true);
  assert.equal(data.minimo_caracteres_token, 32);
  assert.equal(JSON.stringify(data).includes(env.ADMIN_TOKEN), false);
});

test('rejeita token administrativo incorreto na rota de verificação', async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request('https://local.test/api/auth/check', {
    headers: { 'X-Admin-Token': 'x'.repeat(40) },
  }), env);
  assert.equal(response.status, 401);
});

test('informa quando o ADMIN_TOKEN do Worker tem menos de 32 caracteres', async () => {
  const env = makeEnv();
  env.ADMIN_TOKEN = 'curto';
  const { response, data } = await call('/api/auth/check', env);
  assert.equal(response.status, 503);
  assert.match(data.erro, /32 caracteres/);
});
