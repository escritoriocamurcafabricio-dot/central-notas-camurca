import { getDocumentProxy, extractText, inspectPages } from "unpdf";

/**
 * CENTRAL DE NOTAS CAMURÇA — Worker 1.7.4
 * Cinco lojas por Secrets; validação cruzada pelo CNPJ do destinatário no DANFE.
 * Persistência de documentos no R2 pelo processamento controlado.
 *
 * Campos de negócio são extraídos do TEXTO DO DANFE (PDF).
 * PDF/XML são persistidos no R2 após validação; somente o PDF alimenta os sete campos.
 * PDFs com texto insuficiente ou campos não reconhecidos podem passar pelo
 * Workers AI toMarkdown; todos os campos continuam sujeitos à validação existente.
 *
 * Segurança: segredos somente no ambiente Cloudflare.
 * Rotas /api/* exigem X-Admin-Token.
 * NFEmail: somente GET; nenhuma emissão, cancelamento ou exclusão.
 */

const VERSION = "1.7.4";
const ADMIN_TOKEN_MIN_LENGTH = 32;
const NFEMAIL_BASE = "https://api.nfemail.com.br/api/";
const STORE_IDS = ["loja1", "loja2", "loja3", "loja4", "loja5"];

function storeSecretNames(storeId) {
  const suffix = String(storeId).toUpperCase();
  return {
    keySecret: `NFEMAIL_API_KEY_${suffix}`,
    cnpjSecret: `NFEMAIL_CNPJ_${suffix}`,
  };
}
function storeCredentials(env, storeId) {
  if (!STORE_IDS.includes(storeId)) throw new Error("Loja inválida. Use loja1 até loja5.");
  const names = storeSecretNames(storeId);
  const key = String(env[names.keySecret] || "").trim();
  const cnpj = digits(env[names.cnpjSecret]);
  if (!key || cnpj.length !== 14) throw new Error(`Secrets da ${storeId} ausentes ou inválidos.`);
  return { key, cnpj };
}
async function loadStores(env, { activeOnly = false, requireCredentials = false } = {}) {
  if (!env.DB_NOTAS) throw new Error("Binding DB_NOTAS não encontrado.");
  const result = await env.DB_NOTAS.prepare("SELECT id, nome, ativa FROM lojas ORDER BY id").all();
  const rows = result.results || [];
  const stores = [];
  for (const id of STORE_IDS) {
    const row = rows.find(item => item.id === id);
    if (!row || (activeOnly && Number(row.ativa) !== 1)) continue;
    const names = storeSecretNames(id);
    const keyPresent = Boolean(String(env[names.keySecret] || "").trim());
    const cnpj = digits(env[names.cnpjSecret]);
    const cnpjValid = cnpj.length === 14;
    const configured = keyPresent && cnpjValid;
    stores.push({
      id, nome: row.nome, ativa: Number(row.ativa) === 1,
      keyPresent, cnpjValid, configured,
      cnpj, cnpjMascarado: cnpjValid ? `***.***.***-${cnpj.slice(-2)}` : null,
    });
  }
  const byCnpj = new Map();
  for (const store of stores.filter(item => item.configured)) {
    byCnpj.set(store.cnpj, [...(byCnpj.get(store.cnpj) || []), store.id]);
  }
  for (const store of stores) store.cnpjDuplicado = store.configured && (byCnpj.get(store.cnpj)?.length > 1);
  if (requireCredentials) {
    const invalid = stores.filter(item => item.ativa && !item.configured);
    if (invalid.length) throw new Error(`Credenciais incompletas para: ${invalid.map(x => x.nome).join(", ")}.`);
    const duplicates = stores.filter(item => item.ativa && item.cnpjDuplicado);
    if (duplicates.length) throw new Error(`Há CNPJs duplicados entre lojas ativas: ${duplicates.map(x => x.nome).join(", ")}.`);
  }
  return stores;
}
async function getStore(env, storeId, { requireActive = true } = {}) {
  const stores = await loadStores(env);
  const store = stores.find(item => item.id === storeId);
  if (!store) throw new Error(`Cadastro de ${storeId} não encontrado na tabela lojas.`);
  if (requireActive && !store.ativa) throw new Error(`${store.nome} está inativa no cadastro D1.`);
  if (!store.configured) throw new Error(`Secrets incompletos para ${store.nome}.`);
  if (store.cnpjDuplicado) throw new Error(`CNPJ duplicado no cadastro de lojas: ${store.nome}.`);
  return { ...store, ...storeCredentials(env, storeId) };
}
async function identifyStoreByDestinationCnpj(env, rawCnpj, expectedStoreId = null) {
  const cnpj = digits(rawCnpj);
  if (cnpj.length !== 14) throw new Error("Não foi possível ler um CNPJ de destinatário válido no DANFE.");
  const stores = await loadStores(env);
  const matches = stores.filter(item => item.configured && item.cnpj === cnpj);
  if (matches.length !== 1) {
    throw new Error(matches.length === 0
      ? "O CNPJ do destinatário não corresponde a nenhuma das cinco lojas configuradas. Nota não gravada."
      : "O CNPJ do destinatário está duplicado em mais de uma loja. Nota não gravada.");
  }
  const store = matches[0];
  if (!store.ativa) throw new Error(`O CNPJ corresponde a ${store.nome}, mas essa loja está inativa. Nota não gravada.`);
  if (expectedStoreId && store.id !== expectedStoreId) {
    throw new Error(`A nota veio pela API de ${expectedStoreId}, mas o CNPJ do DANFE corresponde a ${store.nome}. Nota não gravada.`);
  }
  return store;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,X-Admin-Token",
  "Access-Control-Max-Age": "86400",
};

function reply(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}
function digits(v) { return String(v ?? "").replace(/\D/g, ""); }
function b64(v) { return btoa(unescape(encodeURIComponent(v))); }
function cleanText(v) {
  return String(v ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\r/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
function decodeEntities(s) {
  return String(s ?? "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
function auth(request, env) {
  const expected = String(env.ADMIN_TOKEN || "");
  if (expected.length < ADMIN_TOKEN_MIN_LENGTH) return { ok: false, status: 503, message: `ADMIN_TOKEN ausente ou inválido no Worker. O mínimo é ${ADMIN_TOKEN_MIN_LENGTH} caracteres.` };
  if (request.headers.get("X-Admin-Token") !== expected) return { ok: false, status: 401, message: "Não autorizado." };
  return { ok: true };
}
async function nfGet(env, endpoint, params = {}, store) {
  if (!store?.key || !store?.cnpj || !store?.id) throw new Error("Loja/credenciais não informadas para a chamada NFEmail.");
  const { key, cnpj } = store;
  const url = new URL(endpoint, NFEMAIL_BASE);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }

  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Basic ${b64(`${cnpj}:${key}`)}`,
      Accept: "application/json, application/xml, text/xml, application/pdf, */*",
    },
  });

  const contentType = res.headers.get("content-type") || "";
  const bytes = await res.arrayBuffer();

  if (!res.ok) {
    const responseText = new TextDecoder().decode(bytes);
    const normalized = responseText
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    // A NFEmail documenta HTTP 400 + "Registros NAO encontrados"
    // como fila/histÃ³rico sem registros, nÃ£o como falha de autenticaÃ§Ã£o.
    if (
      endpoint.toLowerCase() === "nferecebidas" &&
      res.status === 400 &&
      normalized.includes("registros nao encontrados")
    ) {
      return {
        bytes: new TextEncoder().encode('{"ListaRecebida":[]}').buffer,
        contentType: "application/json",
      };
    }

    const message = res.status === 401
      ? "NFEmail recusou as credenciais (401)."
      : res.status === 429
        ? `Limite de chamadas NFEmail atingido (429). Retry-After: ${res.headers.get("retry-after") || "nÃ£o informado"}.`
        : `NFEmail respondeu HTTP ${res.status}.`;
    throw new Error(message);
  }

  return { bytes, contentType };
}
function parseReceivedList(text, contentType) {
  const body = String(text ?? "").trim();
  if (!body) throw new Error("NFEmail retornou uma resposta vazia; formato da fila nÃ£o confirmado.");

  if (contentType.toLowerCase().includes("json") || /^[\s]*[\[{]/.test(body)) {
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      throw new Error("NFEmail retornou conteÃºdo indicado como JSON, mas a resposta nÃ£o Ã© um JSON vÃ¡lido.");
    }

    // Formato atual documentado: { "ListaRecebida": [ ... ], "Paginacao": { ... } }.
    // Mantemos tambÃ©m compatibilidade com o envelope antigo NFRecebidas/ListaRecebida/NFRecebida.
    let listValue;
    if (Array.isArray(data)) {
      listValue = data;
    } else {
      listValue =
        data?.ListaRecebida ??
        data?.listaRecebida ??
        data?.NFRecebidas?.ListaRecebida ??
        data?.NFRecebidas?.listaRecebida ??
        data?.nfRecebidas?.ListaRecebida ??
        data?.nfRecebidas?.listaRecebida;
    }

    if (listValue === undefined) {
      throw new Error("Formato JSON inesperado do NFEmail: nÃ£o foi encontrada ListaRecebida na raiz nem dentro de NFRecebidas.");
    }
    if (listValue === null) return [];

    let root;
    if (Array.isArray(listValue)) {
      root = listValue;
    } else if (typeof listValue === "object") {
      const nestedItems = listValue.NFRecebida ?? listValue.nfRecebida;
      if (nestedItems !== undefined) {
        root = nestedItems == null
          ? []
          : Array.isArray(nestedItems)
            ? nestedItems
            : [nestedItems];
      } else if (listValue.nfe_chave || listValue.NfeChave) {
        // Compatibilidade com retorno contendo um Ãºnico registro em ListaRecebida.
        root = [listValue];
      } else {
        throw new Error("Formato JSON inesperado do NFEmail: ListaRecebida nÃ£o contÃ©m uma lista ou registro reconhecÃ­vel.");
      }
    } else {
      throw new Error("Formato JSON inesperado do NFEmail: ListaRecebida possui tipo invÃ¡lido.");
    }

    if (root.some(x => !x || typeof x !== "object" || Array.isArray(x))) {
      throw new Error("NFEmail retornou um item de fila em formato invÃ¡lido.");
    }

    return root.map(x => ({
      cod_nfemail: x.cod_nfemail ?? x.CodNfemail ?? null,
      cod_nsu: x.cod_nsu ?? x.CodNsu ?? null,
      dat_emissao: x.dat_emissao ?? x.DatEmissao ?? null,
      dat_autorizacao: x.dat_autorizacao ?? x.DatAutorizacao ?? null,
      dat_recebimento: x.dat_recebimento ?? x.DatRecebimento ?? null,
      dat_cancelamento: x.dat_cancelamento ?? x.DatCancelamento ?? null,
      nfe_chave: x.nfe_chave ?? x.NfeChave ?? null,
      nom_fantasia: x.nom_fantasia ?? x.NomFantasia ?? null,
      num_cnpj: x.num_cnpj ?? x.NumCnpj ?? null,
      row_id: x.row_id ?? x.RowId ?? null,
    }));
  }

  // XML documentado pelo NFEmail: NFRecebidas > ListaRecebida > NFRecebida.
  const hasEnvelope = /<(?:\w+:)?NFRecebidas\b[^>]*>/i.test(body);
  const hasList = /<(?:\w+:)?ListaRecebida\b[^>]*>/i.test(body);
  if (!hasEnvelope || !hasList) {
    throw new Error("Formato XML inesperado do NFEmail: nÃ£o foi encontrada a estrutura NFRecebidas/ListaRecebida. A fila nÃ£o serÃ¡ considerada vazia.");
  }

  const blocks = [...body.matchAll(/<(?:(?:\w+):)?NFRecebida\b[^>]*>([\s\S]*?)<\/(?:(?:\w+):)?NFRecebida>/gi)];
  const tag = (s, name) => {
    const m = s.match(new RegExp(`<(?:(?:\\w+):)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:(?:\\w+):)?${name}>`, "i"));
    return m ? decodeEntities(m[1].replace(/<[^>]*>/g, "").trim()) : null;
  };
  return blocks.map(m => ({
    cod_nfemail: tag(m[1], "cod_nfemail"),
    cod_nsu: tag(m[1], "cod_nsu"),
    dat_emissao: tag(m[1], "dat_emissao"),
    dat_autorizacao: tag(m[1], "dat_autorizacao"),
    dat_recebimento: tag(m[1], "dat_recebimento"),
    dat_cancelamento: tag(m[1], "dat_cancelamento"),
    nfe_chave: tag(m[1], "nfe_chave"),
    nom_fantasia: tag(m[1], "nom_fantasia"),
    num_cnpj: tag(m[1], "num_cnpj"),
    row_id: tag(m[1], "row_id"),
  }));
}
function findFirst(text, patterns) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return cleanText(m[1]);
  }
  return null;
}
function normalizeDate(value) {
  if (!value) return null;
  const s = String(value).trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return s;
}
function moneyNumber(value) {
  if (!value) return null;
  const s = String(value).replace(/[^\d,.-]/g, "").trim();
  if (!s) return null;
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}
function limitDanfeToHeader(pdfText) {
  const source = cleanText(pdfText);
  // O cabeçalho termina antes da tabela de itens. Não usamos a primeira página
  // inteira porque alguns DANFEs iniciam a tabela de produtos ainda na página 1.
  const productSection = /DADOS\s+DOS\s+PRODUTOS\s*\/\s*SERVI[ÇC]OS/i;
  const marker = productSection.exec(source);
  if (!marker) {
    // Falha fechada: sem encontrar o limite, não permitimos que datas/valores
    // da tabela de produtos contaminem os campos fiscais.
    return { text: "", found: false };
  }
  return { text: source.slice(0, marker.index).trim(), found: true };
}

function extractDanfeFields(pdfText) {
  const bounded = limitDanfeToHeader(pdfText);
  const text = bounded.text;
  const lines = text.split("\n").map(x => x.trim()).filter(Boolean);
  const upper = text.toLocaleUpperCase("pt-BR");

  // Emitente: prioriza a primeira razão social impressa no cabeçalho do DANFE:
  // "RECEBEMOS DE [EMITENTE] OS PRODUTOS...". Isso evita capturar endereço/CEP
  // quando o conversor junta o título IDENTIFICAÇÃO DO EMITENTE à linha seguinte.
  let empresa = findFirst(text, [
    /RECEBEMOS\s+DE\s+(.+?)\s+OS\s+PRODUTOS/i,
  ]);
  if (!empresa) {
    // Fallback para o bloco do emitente quando o cabeçalho de recebimento não existe.
    const emitenteMatch = text.match(/IDENTIFICA[ÇC][ÃA]O\s+DO\s+EMITENTE\s*([\s\S]{0,220})/i);
    if (emitenteMatch?.[1]) {
      const bloco = emitenteMatch[1];
      const antesDoEndereco = bloco.split(/(?:AVENIDA|AV\.|RUA|RODOVIA|ESTRADA|PRAÇA|PRA[CÇ]A)\b/i)[0];
      const candidato = cleanText(antesDoEndereco)
        .replace(/^(?:DANFE|DOCUMENTO AUXILIAR|NOTA FISCAL ELETR[ÔO]NICA)\s*/i, "")
        .trim();
      if (candidato && !/^(?:0\s*-\s*ENTRADA|1\s*-\s*SA[IÍ]DA)/i.test(candidato)) empresa = candidato;
    }
  }
  if (!empresa) {
    const emitIdx = lines.findIndex(x => /IDENTIFICA[ÇC][ÃA]O DO EMITENTE/i.test(x));
    if (emitIdx >= 0) {
      for (let i = emitIdx + 1; i < Math.min(lines.length, emitIdx + 8); i++) {
        const candidate = lines[i].trim();
        if (candidate && !/DANFE|DOCUMENTO AUXILIAR|NOTA FISCAL ELETR[ÔO]NICA|0\s*-\s*ENTRADA|1\s*-\s*SA[IÍ]DA/i.test(candidate)) {
          empresa = candidate;
          break;
        }
      }
    }
  }

  const numero = findFirst(text, [
    /N[º°o]\s*[:.]*\s*([0-9][0-9.\-/]*)/i,
    /N[ÚU]MERO\s+DA\s+NOTA[\s:]*([0-9][0-9.\-/]*)/i,
  ]);
  const chave = findFirst(text, [
    /CHAVE DE ACESSO[\s:]*([0-9\s]{44,})/i,
    /(\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\s?\d{4})/,
  ]);
  // CNPJ do DESTINATÁRIO/REMETENTE, não o CNPJ do emitente.
  let cnpjDest = null;
  const destIdx = upper.indexOf("DESTINATÁRIO");
  const destText = destIdx >= 0 ? text.slice(destIdx, destIdx + 1800) : text;
  cnpjDest = findFirst(destText, [
    /CNPJ\s*\/?\s*CPF[\s:]*([0-9./-]{14,18})/i,
    /CNPJ[\s:]*([0-9./-]{14,18})/i,
  ]);
  const dataEmissao = findFirst(text, [
    /DATA\s+(?:DE|DA)\s+EMISS[ÃA]O[\s:]*([0-9]{2}\/[0-9]{2}\/[0-9]{4})/i,
    /EMISS[ÃA]O[\s:]+([0-9]{2}\/[0-9]{2}\/[0-9]{4})/i,
  ]);
  // Primeiro vencimento: ler somente o pequeno bloco FATURA/DUPLICATA.
  // Nunca procurar datas em milhares de caracteres, pois isso alcança validade
  // de produtos e outras datas sem relação com o pagamento.
  let primeiroVencimento = null;
  const fatIdx = upper.indexOf("FATURA");
  if (fatIdx >= 0) {
    let fatText = text.slice(fatIdx, fatIdx + 700);
    const fimFatura = fatText.search(/TOTAL\s+DOS\s+PRODUTOS|C[ÁA]LCULO\s+DO\s+IMPOSTO|TRANSPORTADOR|DADOS\s+DOS\s+PRODUTOS/i);
    if (fimFatura >= 0) fatText = fatText.slice(0, fimFatura);
    const vencimentoMatch = fatText.match(
      /\bVENC(?:IMENTO)?\s*\.?\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i
    );
    if (vencimentoMatch?.[1]) {
      primeiroVencimento = vencimentoMatch[1];
    } else {
      const duplicataMatch = fatText.match(
        /DUPLICATA[\s\S]{0,180}?(\d{2}\/\d{2}\/\d{4})/i
      );
      if (duplicataMatch?.[1]) primeiroVencimento = duplicataMatch[1];
    }
  }
  const valor = findFirst(text, [
    /VALOR TOTAL DA NOTA[\s\S]{0,100}?R?\$?\s*([0-9.]+,[0-9]{2})/i,
    /VALOR TOTAL DA NOTA[\s:]*R?\$?\s*([0-9.]+,[0-9]{2})/i,
  ]);

  const fields = {
    empresa: empresa?.replace(/\s{2,}/g, " ").trim() || null,
    numero_nota: numero?.replace(/\s/g, "") || null,
    chave_acesso: digits(chave).slice(0, 44),
    cnpj_destinatario: digits(cnpjDest),
    data_emissao: normalizeDate(dataEmissao),
    primeiro_vencimento: normalizeDate(primeiroVencimento),
    valor_total: moneyNumber(valor),
  };
  // Primeiro vencimento é opcional: notas de bonificação ou sem cobrança
  // podem não apresentar duplicata/fatura. Não inventamos datas.
  const missing = !bounded.found
    ? ["area_cabecalho_nao_identificada", "empresa", "numero_nota", "chave_acesso", "cnpj_destinatario", "data_emissao", "valor_total"]
    : Object.entries(fields)
      .filter(([k, v]) => k !== "primeiro_vencimento" &&
        (v === null || v === "" || (k === "chave_acesso" && v.length !== 44)))
      .map(([k]) => k);
  return {
    fields, missing, area_leitura_identificada: bounded.found,
    limite_leitura: bounded.found ? "antes_dos_dados_dos_produtos" : "nao_identificado",
    text_sample: text.slice(0, 2200),
  };
}
async function extractPdf(pdfBytes) {
  const bytes = new Uint8Array(pdfBytes);
  const pdf = await getDocumentProxy(bytes, { useSystemFonts: true, maxImageSize: 16_777_216 });
  if (pdf.numPages > 5) throw new Error(`DANFE inesperado: ${pdf.numPages} páginas. Limite de segurança: 5.`);
  const result = await extractText(pdf, { mergePages: true });
  const text = typeof result.text === "string" ? result.text : result.text.join("\n");
  const inspection = await inspectPages(pdf);
  const visibleTextLength = (inspection.pages || []).reduce((n, p) => n + Math.max(0, p.textLength - p.invisibleTextLength), 0);
  return { text, pages: pdf.numPages, visibleTextLength };
}
async function convertPdfWithAI(env, pdfBytes) {
  if (!env.AI || typeof env.AI.toMarkdown !== "function") {
    throw new Error("Binding Workers AI ausente ou sem suporte a toMarkdown.");
  }
  const result = await env.AI.toMarkdown({
    name: "danfe.pdf",
    blob: new Blob([pdfBytes], { type: "application/pdf" }),
  });
  const item = Array.isArray(result) ? result[0] : result;
  if (!item) throw new Error("Workers AI não retornou resultado para o PDF.");
  if (item.format === "error" || item.error) throw new Error(`Workers AI: ${String(item.error || "falha na conversão")}`);
  const markdown = typeof item.data === "string"
    ? item.data
    : typeof item.markdown === "string"
      ? item.markdown
      : "";
  if (!cleanText(markdown)) throw new Error("Workers AI não encontrou texto no PDF.");
  return markdown;
}
function pdfMagicIsValid(bytes) {
  const head = new Uint8Array(bytes).slice(0, 4);
  return head.length === 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
}

// Teste isolado do R2: grava um objeto temporário, lê, compara e remove.
// Não consulta NFEmail e não altera o D1.
async function testR2Binding(env) {
  const bucket = env.R2_NOTAS;
  if (!bucket || typeof bucket.put !== "function" || typeof bucket.get !== "function" ||
      typeof bucket.delete !== "function" || typeof bucket.head !== "function") {
    throw new Error("Binding R2_NOTAS ausente ou incompatível. Confira o wrangler.jsonc e o deploy.");
  }

  const key = `__testes/conexao-${crypto.randomUUID()}.txt`;
  const expected = `Central de Notas Camurça — teste R2 — ${new Date().toISOString()}`;
  let gravou = false;
  let leituraCorreta = false;
  let excluiu = false;
  let erro = null;

  try {
    await bucket.put(key, expected, {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
    });
    gravou = true;

    const object = await bucket.get(key);
    if (!object) throw new Error("O objeto foi gravado, mas não foi encontrado na leitura do R2.");
    const actual = await object.text();
    leituraCorreta = actual === expected;
    if (!leituraCorreta) throw new Error("O conteúdo lido do R2 não corresponde ao conteúdo gravado.");
  } catch (error) {
    erro = String(error?.message || error);
  } finally {
    if (gravou) {
      try {
        await bucket.delete(key);
        excluiu = (await bucket.head(key)) === null;
        if (!excluiu && !erro) erro = "O objeto de teste foi solicitado para exclusão, mas ainda aparece no R2.";
      } catch (deleteError) {
        erro = `${erro ? erro + " | " : ""}Falha ao excluir objeto temporário: ${String(deleteError?.message || deleteError)}`;
      }
    }
  }

  return {
    sucesso: gravou && leituraCorreta && excluiu && !erro,
    etapa: "teste_r2_gravar_ler_excluir",
    versao_worker: VERSION,
    binding: "R2_NOTAS",
    gravou,
    leitura_correspondente: leituraCorreta,
    excluiu_e_confirmou: excluiu,
    objeto_temporario: key,
    nfemail_consultada: false,
    fila_normal_consultada: false,
    gravou_no_d1: false,
    erro,
    observacao: "O teste usa somente um pequeno arquivo TXT temporário no bucket R2 e tenta removê-lo ao final. Nenhuma nota fiscal foi consultada ou armazenada.",
  };
}

// Teste individual e somente leitura: não consulta a fila nem grava no D1/R2.
async function testFilesByAccessKey(env, rawKey, storeId) {
  const key = digits(rawKey);
  if (key.length !== 44) {
    throw new Error("Informe uma chave de acesso com exatamente 44 dígitos.");
  }

  const store = await getStore(env, storeId);
  const [pdf, xml] = await Promise.all([
    nfGet(env, "DANFe", { chave: key }, store),
    nfGet(env, "ArquivoXML", { chave: key }, store),
  ]);

  const pdfValid = pdfMagicIsValid(pdf.bytes);
  const xmlBytes = new Uint8Array(xml.bytes);
  const xmlStart = new TextDecoder().decode(xmlBytes.slice(0, Math.min(256, xmlBytes.length))).trimStart();
  const xmlLooksLikeMarkup = xmlStart.startsWith("<");

  return {
    sucesso: pdfValid && xmlBytes.length > 0 && xmlLooksLikeMarkup,
    etapa: "teste_download_arquivos_somente_leitura",
    versao_worker: VERSION,
    loja_configurada: store.nome,
    chave_acesso: key,
    pdf: {
      baixado: pdfBytesLength(pdf.bytes) > 0,
      valido: pdfValid,
      bytes: pdfBytesLength(pdf.bytes),
      content_type: pdf.contentType || null,
    },
    xml: {
      baixado: xmlBytes.length > 0,
      parece_xml: xmlLooksLikeMarkup,
      bytes: xmlBytes.length,
      content_type: xml.contentType || null,
    },
    fila_normal_consultada: false,
    gravou_no_d1: false,
    gravou_no_r2: false,
    observacao: "Os arquivos foram baixados apenas em memória para validação. O conteúdo dos documentos não é retornado nesta resposta nem armazenado.",
  };
}

function pdfBytesLength(bytes) {
  return bytes ? bytes.byteLength : 0;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}

function r2Bucket(env) {
  const bucket = env.R2_NOTAS;
  if (!bucket || typeof bucket.put !== "function" || typeof bucket.head !== "function") {
    throw new Error("Binding R2_NOTAS ausente ou incompatível. Nenhum registro foi marcado como processado.");
  }
  return bucket;
}

// Grava com chave determinística: reprocessamentos sobrescrevem o mesmo objeto,
// em vez de criar cópias. O HEAD confere tamanho e hash antes de avançar ao D1.
async function putVerifiedInvoiceFile(bucket, objectKey, bytes, contentType, metadata) {
  const body = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!body.byteLength) throw new Error(`Arquivo vazio: ${objectKey}`);
  const hash = await sha256Hex(body);
  await bucket.put(objectKey, body, {
    httpMetadata: { contentType },
    customMetadata: { ...metadata, sha256: hash },
  });
  const stored = await bucket.head(objectKey);
  if (!stored) throw new Error(`R2 não confirmou o objeto após a gravação: ${objectKey}`);
  if (Number(stored.size) !== body.byteLength) {
    throw new Error(`Tamanho divergente após gravar no R2: ${objectKey}`);
  }
  if (stored.customMetadata?.sha256 !== hash) {
    throw new Error(`Hash não confirmado após gravar no R2: ${objectKey}`);
  }
  return { key: objectKey, bytes: body.byteLength, sha256: hash };
}

async function saveInvoiceFilesToR2(env, accessKey, pdfBytes, xmlBytes, store) {
  const key = digits(accessKey);
  if (key.length !== 44) throw new Error("Chave inválida para formar os caminhos dos arquivos no R2.");
  if (!pdfMagicIsValid(pdfBytes)) throw new Error("PDF inválido; gravação no R2 cancelada.");
  const xmlStart = new TextDecoder().decode(new Uint8Array(xmlBytes).slice(0, 512)).trimStart();
  if (!xmlStart.startsWith("<")) throw new Error("O arquivo XML não parece conter marcação XML; gravação no R2 cancelada.");

  const bucket = r2Bucket(env);
  const base = `lojas/${store.id}/notas/${key}`;
  const metadata = { loja_id: store.id, chave_acesso: key };
  const pdf = await putVerifiedInvoiceFile(bucket, `${base}/danfe.pdf`, pdfBytes, "application/pdf", metadata);
  const xml = await putVerifiedInvoiceFile(bucket, `${base}/nota.xml`, xmlBytes, "application/xml; charset=utf-8", metadata);
  return {
    pdf_r2_key: pdf.key,
    xml_r2_key: xml.key,
    pdf_bytes: pdf.bytes,
    xml_bytes: xml.bytes,
    arquivos_salvos_em: new Date().toISOString(),
  };
}

async function validateStoreForFields(env, fields, expectedStoreId = null) {
  const store = await identifyStoreByDestinationCnpj(env, fields.cnpj_destinatario, expectedStoreId);
  return { id: store.id, nome: store.nome, ativa: store.ativa };
}

async function ensureStoreAndSave(env, fields, received, storedFiles = null, storeId = null) {
  const db = env.DB_NOTAS;
  const storeRow = await validateStoreForFields(env, fields, storeId);
  const store = await getStore(env, storeRow.id);
  const key = fields.chave_acesso;
  if (!key || key.length !== 44) throw new Error("Chave de acesso inválida ou não identificada no PDF.");

  const existing = await db.prepare("SELECT id FROM notas_fiscais WHERE loja_id = ? AND chave_acesso = ? LIMIT 1")
    .bind(store.id, key).first();

  const sql = `
    INSERT INTO notas_fiscais (
      loja_id, row_id_nfemail, cod_nfemail, cod_nsu, chave_acesso,
      cnpj_emitente, nome_emitente, razao_social_emitente, numero_nota,
      status, valor_total, data_emissao, data_autorizacao, data_recebimento,
      data_cancelamento, primeiro_vencimento, dados_originais,
      pdf_r2_key, xml_r2_key, pdf_bytes, xml_bytes, arquivos_salvos_em
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(loja_id, chave_acesso) DO UPDATE SET
      row_id_nfemail=excluded.row_id_nfemail, cod_nfemail=excluded.cod_nfemail,
      cod_nsu=excluded.cod_nsu, cnpj_emitente=excluded.cnpj_emitente,
      nome_emitente=excluded.nome_emitente, razao_social_emitente=excluded.razao_social_emitente,
      numero_nota=excluded.numero_nota, valor_total=excluded.valor_total,
      data_emissao=excluded.data_emissao, data_autorizacao=excluded.data_autorizacao,
      data_recebimento=excluded.data_recebimento, data_cancelamento=excluded.data_cancelamento,
      primeiro_vencimento=excluded.primeiro_vencimento, dados_originais=excluded.dados_originais,
      pdf_r2_key=COALESCE(excluded.pdf_r2_key, notas_fiscais.pdf_r2_key),
      xml_r2_key=COALESCE(excluded.xml_r2_key, notas_fiscais.xml_r2_key),
      pdf_bytes=COALESCE(excluded.pdf_bytes, notas_fiscais.pdf_bytes),
      xml_bytes=COALESCE(excluded.xml_bytes, notas_fiscais.xml_bytes),
      arquivos_salvos_em=COALESCE(excluded.arquivos_salvos_em, notas_fiscais.arquivos_salvos_em)
  `;
  const data = {
    fonte_campos: "DANFE_PDF", leitura_pdf: fields, registro_nfemail: received,
    observacao: "XML baixado separadamente; não utilizado para preencher os sete campos.",
    loja_identificada_por: "CNPJ_DESTINATARIO_DANFE", loja_id: store.id,
  };
  const upsert = db.prepare(sql).bind(
    store.id,
    received.row_id == null ? null : String(received.row_id),
    received.cod_nfemail == null ? null : String(received.cod_nfemail),
    received.cod_nsu == null ? null : String(received.cod_nsu),
    key, null, fields.empresa, fields.empresa, fields.numero_nota, null,
    fields.valor_total, fields.data_emissao, received.dat_autorizacao || null,
    received.dat_recebimento || null, received.dat_cancelamento || null,
    fields.primeiro_vencimento, JSON.stringify(data),
    storedFiles?.pdf_r2_key || null, storedFiles?.xml_r2_key || null,
    storedFiles?.pdf_bytes ?? null, storedFiles?.xml_bytes ?? null,
    storedFiles?.arquivos_salvos_em || null,
  );
  const notification = db.prepare(`
    INSERT INTO notificacoes (loja_id, nota_id, tipo, titulo, mensagem)
    SELECT ?, n.id, 'nova_nota', ?, ? FROM notas_fiscais n
    WHERE n.loja_id = ? AND n.chave_acesso = ?
      AND NOT EXISTS (SELECT 1 FROM notificacoes aviso
        WHERE aviso.loja_id = ? AND aviso.nota_id = n.id AND aviso.tipo = 'nova_nota')
  `).bind(
    store.id,
    `Nova nota ${fields.numero_nota || ""}`.trim(),
    `${fields.empresa || "Fornecedor"} — R$ ${Number(fields.valor_total).toFixed(2)}`,
    store.id, key, store.id,
  );
  await db.batch([upsert, notification]);
  return { loja: storeRow.nome, loja_id: store.id, registro: existing ? "atualizado" : "inserido" };
}

// Fila de segurança: registra TODO o lote NFEmail no D1 antes de baixar arquivos.
async function ensurePendingQueueTable(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS nfemail_fila_pendente (
    id TEXT PRIMARY KEY,
    chave_acesso TEXT,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente',
    tentativas INTEGER NOT NULL DEFAULT 0,
    ultimo_erro TEXT,
    criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_nfemail_fila_pendente_status
    ON nfemail_fila_pendente(status, criado_em)`).run();
}

async function stableQueueId(item, storeId) {
  const key = digits(item?.nfe_chave);
  if (key.length === 44) return `${storeId}:${key}`;
  const raw = JSON.stringify(item ?? {});
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${storeId}:sem-chave-${hex}`;
}

async function stageReceivedBatch(db, receivedList, store) {
  if (!receivedList.length) return 0;
  const statements = [];
  for (const item of receivedList) {
    const id = await stableQueueId(item, store.id);
    const key = digits(item?.nfe_chave);
    const payload = { ...item, __loja_id: store.id };
    statements.push(db.prepare(`INSERT OR IGNORE INTO nfemail_fila_pendente
      (id, chave_acesso, payload_json, status, tentativas, criado_em, atualizado_em)
      VALUES (?, ?, ?, 'pendente', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .bind(id, key.length === 44 ? key : null, JSON.stringify(payload)));
  }
  // D1 batch aplica os INSERTs em uma única operação transacional.
  // Conta somente os registros realmente inseridos (INSERT OR IGNORE pode ignorar duplicados).
  const results = await db.batch(statements);
  return results.reduce((total, result) => total + Number(result?.meta?.changes || 0), 0);
}

async function queueStatus(db) {
  const result = await db.prepare(`SELECT status, COUNT(*) AS total
    FROM nfemail_fila_pendente GROUP BY status`).all();
  const counts = { pendente: 0, processado: 0, erro_validacao: 0, erro_temporario: 0 };
  for (const row of (result.results || [])) counts[row.status] = Number(row.total || 0);
  return counts;
}

async function processPendingItem(env, row) {
  const db = env.DB_NOTAS;
  let received;
  try {
    received = JSON.parse(row.payload_json);
    const storeId = STORE_IDS.includes(received?.__loja_id) ? received.__loja_id : "loja1";
    const store = await getStore(env, storeId);
    const key = digits(received?.nfe_chave);
    if (key.length !== 44) {
      await db.prepare(`UPDATE nfemail_fila_pendente SET status='erro_validacao',
        tentativas=tentativas+1, ultimo_erro=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`)
        .bind("Registro NFEmail sem chave de acesso válida de 44 dígitos.", row.id).run();
      return { id: row.id, status: "erro_validacao", erro: "Chave de acesso inválida." };
    }

    // PDF/XML são preservados em cópias independentes para leitura e gravação no R2.
    const [pdf, xml] = await Promise.all([
      nfGet(env, "DANFe", { chave: key }, store),
      nfGet(env, "ArquivoXML", { chave: key }, store),
    ]);
    if (!pdfMagicIsValid(pdf.bytes)) throw new Error(`DANFe não retornou PDF válido (Content-Type: ${pdf.contentType || "não informado"}).`);
    if (!xml.bytes || xml.bytes.byteLength === 0) throw new Error("NFEmail retornou XML vazio.");

    // Cópias independentes para persistência. unpdf/PDF.js pode transferir
    // e destacar (detach) o ArrayBuffer recebido durante a leitura do PDF.
    // Nunca reutilizar o mesmo buffer que será entregue ao parser.
    const pdfBytesForStorage = new Uint8Array(pdf.bytes).slice();
    const xmlBytesForStorage = new Uint8Array(xml.bytes).slice();

    let extracted = null;
    let parsed = null;
    let metodoLeitura = "unpdf_texto";
    let erroConversaoIA = null;
    try {
      extracted = await extractPdf(pdfBytesForStorage.slice());
      parsed = extractDanfeFields(extracted.text);
    } catch (error) {
      erroConversaoIA = String(error?.message || error);
      extracted = { text: "", pages: null, visibleTextLength: 0 };
    }

    if ((extracted.visibleTextLength < 20 || parsed?.missing?.length) && env.AI?.toMarkdown) {
      try {
        const markdown = await convertPdfWithAI(env, pdfBytesForStorage.slice());
        const aiParsed = extractDanfeFields(markdown);
        if (!parsed || aiParsed.missing.length < parsed.missing.length) {
          parsed = aiParsed;
          extracted.text = markdown;
          metodoLeitura = "workers_ai_toMarkdown";
        }
      } catch (error) {
        erroConversaoIA = String(error?.message || error);
      }
    }

    if (!parsed || parsed.missing.length) {
      const missing = parsed?.missing || ["texto_pdf"];
      const detail = `Campos ausentes no DANFE: ${missing.join(", ")}. ${erroConversaoIA || ""}`.trim();
      await db.prepare(`UPDATE nfemail_fila_pendente SET status='erro_validacao',
        tentativas=tentativas+1, ultimo_erro=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`)
        .bind(detail.slice(0, 1500), row.id).run();
      return { id: row.id, status: "erro_validacao", campos_faltantes: missing, metodo_leitura: metodoLeitura };
    }

    // Valida loja/CNPJ antes de gravar documentos. O R2 recebe os arquivos
    // antes do D1; se o D1 falhar, o reprocessamento reutiliza as mesmas chaves.
    await validateStoreForFields(env, parsed.fields, store.id);
    const storedFiles = await saveInvoiceFilesToR2(env, key, pdfBytesForStorage, xmlBytesForStorage, store);
    const saved = await ensureStoreAndSave(env, parsed.fields, received, storedFiles, store.id);
    await db.prepare(`UPDATE nfemail_fila_pendente SET status='processado',
      tentativas=tentativas+1, ultimo_erro=NULL, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`)
      .bind(row.id).run();
    return {
      id: row.id,
      status: "processado",
      registro_d1: saved.registro,
      loja: saved.loja,
      numero_nota: parsed.fields.numero_nota,
      chave_acesso: parsed.fields.chave_acesso,
      xml_baixado: true,
      pdf_baixado: true,
      arquivos_salvos_r2: true,
      pdf_bytes_r2: storedFiles.pdf_bytes,
      xml_bytes_r2: storedFiles.xml_bytes,
      metodo_leitura: metodoLeitura,
    };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 1500);
    await db.prepare(`UPDATE nfemail_fila_pendente SET status='erro_temporario',
      tentativas=tentativas+1, ultimo_erro=?, atualizado_em=CURRENT_TIMESTAMP WHERE id=?`)
      .bind(message, row.id).run();
    return { id: row.id, status: "erro_temporario", erro: message };
  }
}

async function runBatchSync(env, url) {
  const db = env.DB_NOTAS;
  if (!db) throw new Error("Binding DB_NOTAS não encontrado.");
  const buscarFila = url.searchParams.get("buscarFila") === "1";
  const reprocessarErros = url.searchParams.get("reprocessarErros") === "1";
  if (buscarFila && reprocessarErros) throw new Error("Use buscarFila=1 ou reprocessarErros=1, nunca os dois na mesma chamada.");
  await ensurePendingQueueTable(db);
  let filaConsultada = false;
  let loteRecebido = 0;
  let storeConsultada = null;
  let status = await queueStatus(db);

  if (reprocessarErros) {
    await db.prepare(`UPDATE nfemail_fila_pendente SET status='pendente', atualizado_em=CURRENT_TIMESTAMP
      WHERE status IN ('erro_temporario', 'erro_validacao')`).run();
    status = await queueStatus(db);
  }
  if (buscarFila) {
    const storeId = url.searchParams.get("loja") || "";
    if (!STORE_IDS.includes(storeId)) throw new Error("Para consultar a fila, informe uma loja específica: loja=loja1 até loja5. Isso evita consultar as cinco filas por engano.");
    if (status.pendente > 0 || status.erro_temporario > 0 || status.erro_validacao > 0) {
      return { sucesso: false, etapa: "fila_temporaria_precisa_ser_resolvida",
        mensagem: "Há registros pendentes ou com erro. Processe/revise esses registros antes de consultar outra fila NFEmail.",
        fila_nfemail_consultada: false, status_fila: status };
    }
    const store = await getStore(env, storeId);
    const limitRaw = url.searchParams.get("limit") || "30";
    const limit = Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 30) throw new Error("O limite da consulta deve ser um inteiro entre 1 e 30.");
    const queue = await nfGet(env, "NFeRecebidas", { limit }, store);
    const receivedList = parseReceivedList(new TextDecoder().decode(queue.bytes), queue.contentType);
    if (receivedList.length > limit) throw new Error(`NFEmail retornou ${receivedList.length} registros, acima do limite solicitado (${limit}). Lote não foi processado.`);
    await stageReceivedBatch(db, receivedList, store);
    loteRecebido = receivedList.length;
    filaConsultada = true;
    storeConsultada = store.nome;
    status = await queueStatus(db);
  }
  const rows = await db.prepare(`SELECT id, payload_json FROM nfemail_fila_pendente
    WHERE status='pendente' ORDER BY criado_em, id LIMIT 5`).all();
  const resultados = [];
  for (const row of (rows.results || [])) resultados.push(await processPendingItem(env, row));
  status = await queueStatus(db);
  return {
    sucesso: status.erro_temporario === 0 && status.erro_validacao === 0,
    etapa: "processamento_lote_controlado", versao_worker: VERSION,
    loja_consultada: storeConsultada, fila_nfemail_consultada: filaConsultada,
    total_recebido_nesta_consulta: loteRecebido,
    processados_nesta_chamada: resultados.filter(x => x.status === "processado").length,
    erros_validacao_nesta_chamada: resultados.filter(x => x.status === "erro_validacao").length,
    erros_temporarios_nesta_chamada: resultados.filter(x => x.status === "erro_temporario").length,
    resultados, status_fila: status,
    arquivos: "PDF e XML gravados no R2 com chaves por loja e referências registradas no D1.",
    proxima_acao: status.pendente > 0
      ? "Chame novamente /api/sincronizar-lote sem buscarFila=1 para continuar o lote já armazenado no D1."
      : status.erro_temporario > 0 || status.erro_validacao > 0
        ? "Há erro para revisar antes de consultar outra fila."
        : "Lote atual sem itens pendentes. Nenhuma outra fila NFEmail foi consultada.",
  };
}

// Processamento individual por chave: não consulta a fila NFEmail.
// É insert-only: se a chave já existir no D1, interrompe sem alterar D1/R2.
async function processIndividualNoteByAccessKey(env, rawKey, storeId) {
  const db = env.DB_NOTAS;
  if (!db) throw new Error("Binding DB_NOTAS não encontrado.");
  const key = digits(rawKey);
  if (key.length !== 44) throw new Error("Informe uma chave de acesso com exatamente 44 dígitos.");
  if (!STORE_IDS.includes(storeId)) throw new Error("Informe uma loja específica: loja1 até loja5.");

  const store = await getStore(env, storeId);
  const alreadyExists = await db.prepare(
    "SELECT id, loja_id FROM notas_fiscais WHERE chave_acesso = ? LIMIT 1"
  ).bind(key).first();
  if (alreadyExists) {
    return {
      sucesso: false, http_status: 409, etapa: "duplicidade_bloqueada",
      chave_acesso: key, registro_existente_id: alreadyExists.id,
      loja_id_existente: alreadyExists.loja_id,
      fila_nfemail_consultada: false, gravou_no_d1: false, gravou_no_r2: false,
      mensagem: "Esta chave já existe no D1. Nenhum arquivo foi baixado ou sobrescrito.",
    };
  }

  // Busca somente os dois arquivos da chave informada. Não chama NFeRecebidas.
  const [pdf, xml] = await Promise.all([
    nfGet(env, "DANFe", { chave: key }, store),
    nfGet(env, "ArquivoXML", { chave: key }, store),
  ]);
  if (!pdfMagicIsValid(pdf.bytes)) {
    throw new Error(\`NFEmail não retornou PDF válido (Content-Type: \${pdf.contentType || "não informado"}).\`);
  }
  const xmlBytes = new Uint8Array(xml.bytes).slice();
  const xmlStart = new TextDecoder().decode(xmlBytes.slice(0, 512)).trimStart();
  if (!xmlBytes.byteLength || !xmlStart.startsWith("<")) {
    throw new Error("NFEmail não retornou um XML válido. Nenhum dado foi gravado.");
  }
  const pdfBytes = new Uint8Array(pdf.bytes).slice();

  let extracted = null;
  let parsed = null;
  let metodoLeitura = "unpdf_texto";
  let erroConversaoIA = null;
  try {
    extracted = await extractPdf(pdfBytes.slice());
    parsed = extractDanfeFields(extracted.text);
  } catch (error) {
    erroConversaoIA = String(error?.message || error);
    extracted = { text: "", pages: null, visibleTextLength: 0 };
  }

  if ((extracted.visibleTextLength < 20 || parsed?.missing?.length) && env.AI?.toMarkdown) {
    try {
      const markdown = await convertPdfWithAI(env, pdfBytes.slice());
      const aiParsed = extractDanfeFields(markdown);
      if (!parsed || aiParsed.missing.length < parsed.missing.length) {
        parsed = aiParsed;
        extracted.text = markdown;
        metodoLeitura = "workers_ai_toMarkdown";
      }
    } catch (error) {
      erroConversaoIA = String(error?.message || error);
    }
  }

  if (!parsed || parsed.missing.length) {
    return {
      sucesso: false, http_status: 422, etapa: "validacao_campos_pdf",
      versao_worker: VERSION, chave_solicitada: key,
      campos_faltantes: parsed?.missing || ["texto_pdf"],
      campos_identificados: parsed?.fields || null,
      metodo_leitura: metodoLeitura,
      erro_conversao_ia: erroConversaoIA,
      fila_nfemail_consultada: false, gravou_no_d1: false, gravou_no_r2: false,
      mensagem: "A leitura não confirmou todos os campos obrigatórios. Nada foi gravado.",
    };
  }

  if (parsed.fields.chave_acesso !== key) {
    throw new Error("A chave identificada no DANFE não corresponde à chave solicitada. Gravação cancelada.");
  }
  const identifiedStore = await validateStoreForFields(env, parsed.fields, store.id);

  // Segunda checagem imediatamente antes da persistência; nunca usar UPSERT aqui.
  const duplicateBeforeWrite = await db.prepare(
    "SELECT id, loja_id FROM notas_fiscais WHERE chave_acesso = ? LIMIT 1"
  ).bind(key).first();
  if (duplicateBeforeWrite) {
    return {
      sucesso: false, http_status: 409, etapa: "duplicidade_bloqueada",
      chave_acesso: key, registro_existente_id: duplicateBeforeWrite.id,
      loja_id_existente: duplicateBeforeWrite.loja_id,
      fila_nfemail_consultada: false, gravou_no_d1: false, gravou_no_r2: false,
      mensagem: "A nota apareceu no D1 durante a validação. A gravação foi interrompida.",
    };
  }

  const storedFiles = await saveInvoiceFilesToR2(env, key, pdfBytes, xmlBytes, store);
  const dadosOriginais = {
    fonte_campos: "DANFE_PDF",
    leitura_pdf: parsed.fields,
    registro_nfemail: { nfe_chave: key, origem: "processamento_individual_por_chave" },
    observacao: "PDF usado para os sete campos; XML armazenado separadamente.",
    loja_identificada_por: "CNPJ_DESTINATARIO_DANFE",
    loja_id: identifiedStore.id,
  };

  // INSERT simples (sem ON CONFLICT/UPSERT): uma duplicidade nunca sobrescreve dados.
  const insertNota = db.prepare(\`
    INSERT INTO notas_fiscais (
      loja_id, row_id_nfemail, cod_nfemail, cod_nsu, chave_acesso,
      cnpj_emitente, nome_emitente, razao_social_emitente, numero_nota,
      status, valor_total, data_emissao, data_autorizacao, data_recebimento,
      data_cancelamento, primeiro_vencimento, dados_originais,
      pdf_r2_key, xml_r2_key, pdf_bytes, xml_bytes, arquivos_salvos_em
    ) VALUES (?, NULL, NULL, NULL, ?, NULL, ?, ?, ?, NULL, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)
  \`).bind(
    identifiedStore.id, key, parsed.fields.empresa, parsed.fields.empresa,
    parsed.fields.numero_nota, parsed.fields.valor_total, parsed.fields.data_emissao,
    parsed.fields.primeiro_vencimento, JSON.stringify(dadosOriginais),
    storedFiles.pdf_r2_key, storedFiles.xml_r2_key,
    storedFiles.pdf_bytes, storedFiles.xml_bytes, storedFiles.arquivos_salvos_em,
  );
  const insertNotification = db.prepare(\`
    INSERT INTO notificacoes (loja_id, nota_id, tipo, titulo, mensagem)
    SELECT ?, n.id, 'nova_nota', ?, ? FROM notas_fiscais n
    WHERE n.loja_id = ? AND n.chave_acesso = ?
      AND NOT EXISTS (
        SELECT 1 FROM notificacoes aviso
        WHERE aviso.loja_id = ? AND aviso.nota_id = n.id AND aviso.tipo = 'nova_nota'
      )
  \`).bind(
    identifiedStore.id,
    \`Nova nota \${parsed.fields.numero_nota || ""}\`.trim(),
    \`\${parsed.fields.empresa || "Fornecedor"} — R$ \${Number(parsed.fields.valor_total).toFixed(2)}\`,
    identifiedStore.id, key, identifiedStore.id,
  );
  await db.batch([insertNota, insertNotification]);

  return {
    sucesso: true, etapa: "nota_individual_gravada",
    versao_worker: VERSION, loja: identifiedStore.nome, loja_id: identifiedStore.id,
    chave_acesso: key, campos_extraidos_do_pdf: parsed.fields,
    metodo_leitura: metodoLeitura, paginas_pdf: extracted.pages,
    pdf_baixado: true, xml_baixado: true, arquivos_salvos_r2: true,
    pdf_r2_key: storedFiles.pdf_r2_key, xml_r2_key: storedFiles.xml_r2_key,
    pdf_bytes_r2: storedFiles.pdf_bytes, xml_bytes_r2: storedFiles.xml_bytes,
    registro_d1: "inserido",
    fila_nfemail_consultada: false,
    observacao: "Processamento individual por chave. A fila normal não foi consultada; a inserção no D1 não usa UPSERT.",
  };
}

async function runOneNoteTest(env, storeId = "loja1") {
  // Pré-validações antes da chamada que retira a nota da fila normal da NFEmail.
  if (!env.DB_NOTAS) throw new Error("Binding DB_NOTAS ausente.");
  const store = await getStore(env, storeId);

  // ATENÇÃO: a fila normal retorna notas ainda não consultadas; esta chamada consome até uma.
  const queue = await nfGet(env, "NFeRecebidas", { limit: 1 }, store);
  const queueText = new TextDecoder().decode(queue.bytes);
  const receivedList = parseReceivedList(queueText, queue.contentType);
  if (!receivedList.length) return {
    sucesso: true, nota_encontrada: false, consumiu_fila_nfemail: false,
    mensagem: "NFEmail não retornou nota nova para a Loja 1.",
  };
  const received = receivedList[0];
  const key = digits(received.nfe_chave);
  if (key.length !== 44) throw new Error("NFEmail retornou um registro sem chave de acesso válida. Verifique a resposta antes de continuar.");

  // Baixa os dois arquivos; somente o DANFE/PDF alimenta os campos.
  const [pdf, xml] = await Promise.all([
    nfGet(env, "DANFe", { chave: key }, store),
    nfGet(env, "ArquivoXML", { chave: key }, store),
  ]);
  // Mantém uma cópia independente do PDF para evitar buffer destacado pelo parser.
  const pdfBytesForStorage = new Uint8Array(pdf.bytes).slice();
  if (!pdf.contentType.includes("pdf") && !new Uint8Array(pdf.bytes).slice(0, 4).every((v, i) => v === [0x25,0x50,0x44,0x46][i])) {
    throw new Error(`O endpoint DANFe não retornou PDF. Content-Type: ${pdf.contentType || "não informado"}.`);
  }
  let extracted = null;
  let parsed = null;
  let metodoLeitura = "unpdf_texto";
  let erroConversaoIA = null;
  try {
    extracted = await extractPdf(pdfBytesForStorage.slice());
    parsed = extractDanfeFields(extracted.text);
  } catch (error) {
    erroConversaoIA = String(error?.message || error);
    extracted = { text: "", pages: null, visibleTextLength: 0 };
  }

  // Aciona a conversão por IA somente se o texto estiver ausente ou faltar campo.
  if ((extracted.visibleTextLength < 20 || parsed?.missing?.length) && env.AI?.toMarkdown) {
    try {
      const markdown = await convertPdfWithAI(env, pdfBytesForStorage.slice());
      const aiParsed = extractDanfeFields(markdown);
      if (!parsed || aiParsed.missing.length < parsed.missing.length) {
        parsed = aiParsed;
        extracted.text = markdown;
        metodoLeitura = "workers_ai_toMarkdown";
      }
    } catch (error) {
      erroConversaoIA = String(error?.message || error);
    }
  }

  if (!parsed || parsed.missing.length) {
    return {
      sucesso: false,
      etapa: "validacao_campos_pdf",
      codigo: extracted.visibleTextLength < 20 && metodoLeitura === "unpdf_texto" ? "OCR_NECESSARIO" : "CAMPOS_NAO_IDENTIFICADOS",
      consumiu_fila_nfemail: true,
      gravou_no_d1: false,
      xml_baixado: true,
      pdf_baixado: true,
      metodo_leitura: metodoLeitura,
      paginas_pdf: extracted.pages,
      campos_faltantes: parsed?.missing || ["texto_pdf"],
      campos_identificados: parsed?.fields || null,
      amostra_texto_pdf: parsed?.text_sample || null,
      erro_conversao_ia: erroConversaoIA,
      mensagem: "O PDF foi baixado, mas não foi possível confirmar todos os sete campos. Nenhuma nota foi gravada.",
    };
  }
  const saved = await ensureStoreAndSave(env, parsed.fields, received, null, store.id);
  return {
    sucesso: true,
    etapa: "concluida",
    versao_worker: VERSION,
    consumiu_fila_nfemail: true,
    xml_baixado: true,
    xml_usado_para_extracao: false,
    pdf_baixado: true,
    pdf_texto_extraido: true,
    metodo_leitura: metodoLeitura,
    paginas_pdf: extracted.pages,
    loja_identificada_por_cnpj_destinatario: saved.loja,
    registro_d1: saved.registro,
    campos_extraidos_do_pdf: parsed.fields,
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      if (url.pathname === "/" && request.method === "GET") {
        return reply({ app: "Central de Notas Camurça", status: "online", versao: VERSION });
      }
      return reply({ sucesso: false, erro: "Rota não encontrada." }, 404);
    }
    const authorization = auth(request, env);
    if (!authorization.ok) return reply({ sucesso: false, erro: authorization.message }, authorization.status);

    try {
      if (url.pathname === "/api/auth/check" && request.method === "GET") {
        return reply({ sucesso: true, autenticado: true, versao: VERSION, minimo_caracteres_token: ADMIN_TOKEN_MIN_LENGTH,
          observacao: "Token validado. O valor e o tamanho real do segredo não são retornados." });
      }
      if (url.pathname === "/api/health" && request.method === "GET") {
        if (!env.DB_NOTAS) throw new Error("Binding DB_NOTAS ausente.");

        // Primeiro inspeciona o schema. Não consulta lojas antes de confirmar
        // que a tabela/colunas existem, evitando o 500 que ocultava o diagnóstico.
        // Esta rota é estritamente somente leitura: não cria nem altera objetos D1.
        // Tabelas obrigatórias para as operações efetivamente usadas nesta versão.
        // As tabelas auxiliares ficam visíveis no diagnóstico, mas não bloqueiam
        // o Worker enquanto nenhuma rota operacional depender delas.
        const requiredTables = [
          "lojas", "notas_fiscais", "notificacoes", "nfemail_fila_pendente",
        ];
        const optionalTables = [
          "nota_vencimentos", "nota_arquivos", "sincronizacao_estado",
          "sincronizacao_execucoes",
        ];
        const inspectedTables = [...requiredTables, ...optionalTables];
        const tabelas = {};
        for (const table of inspectedTables) {
          const columns = await env.DB_NOTAS.prepare(`PRAGMA table_info('${table}')`).all();
          const columnRows = columns.results || [];
          tabelas[table] = {
            existe: columnRows.length > 0,
            colunas: columnRows.map(column => ({
              nome: column.name, tipo: column.type, obrigatorio: Boolean(column.notnull),
              chave_primaria: Boolean(column.pk),
            })),
          };
        }

        const tabelasAusentes = requiredTables.filter(table => !tabelas[table].existe);
        const tabelasOpcionaisAusentes = optionalTables.filter(table => !tabelas[table].existe);
        const lojasColumns = new Set(tabelas.lojas.colunas.map(column => column.nome));
        const lojasColumnsOk = ["id", "nome", "ativa"].every(column => lojasColumns.has(column));
        let lojas = [];
        let erroLeituraLojas = null;

        if (tabelas.lojas.existe && lojasColumnsOk) {
          try {
            const rows = await env.DB_NOTAS.prepare(
              "SELECT id, nome, ativa FROM lojas ORDER BY id"
            ).all();
            lojas = rows.results || [];
          } catch (error) {
            erroLeituraLojas = String(error?.message || error);
          }
        } else if (tabelas.lojas.existe) {
          erroLeituraLojas = "A tabela lojas existe, mas não contém todas as colunas necessárias: id, nome e ativa.";
        }

        const estruturaCompleta = tabelasAusentes.length === 0 && !erroLeituraLojas;
        return reply({
          sucesso: estruturaCompleta,
          versao: VERSION,
          banco_conectado: true,
          estrutura_completa: estruturaCompleta,
          tabelas_ausentes: tabelasAusentes,
          tabelas_obrigatorias: requiredTables,
          tabelas_opcionais: optionalTables,
          tabelas_opcionais_ausentes: tabelasOpcionaisAusentes,
          erro_leitura_lojas: erroLeituraLojas,
          verificacao_schema: "Leitura PRAGMA table_info; nenhuma tabela ou coluna é criada/alterada por /api/health.",
          tabelas,
          modo: "cinco lojas; identificação cruzada pelo CNPJ do destinatário no DANFE",
          teste_r2: "GET /api/teste-r2; grava, lê e exclui um TXT temporário no R2, sem NFEmail ou D1",
          teste_identificacao: "POST /api/teste-identificacao-lojas com {cnpj_destinatario}; somente compara Secrets e D1, sem NFEmail ou gravação",
          teste_arquivos: "GET /api/teste-arquivos?loja=loja1&chave=CHAVE_44_DIGITOS; baixa PDF/XML em memória, sem fila e sem gravação",
          lojas: (await loadStores(env)).map(({ cnpj, ...safe }) => safe),
          pdf: "unpdf com fallback para Workers AI toMarkdown quando faltar texto ou campos",
          teste_ocr: "POST /api/teste-ocr com application/pdf; não consulta NFEmail nem grava no D1",
          sincronizacao_lote: "GET /api/sincronizar-lote?buscarFila=1&loja=loja1&limit=30 consulta somente a fila da loja indicada; chamadas seguintes sem buscarFila processam o lote pendente em grupos de até 5",
        }, estruturaCompleta ? 200 : 503);
      }
      if (url.pathname === "/api/lojas" && request.method === "GET") {
        const stores = await loadStores(env);
        return reply({ sucesso: true, total: stores.length, lojas: stores.map(({ cnpj, ...safe }) => safe),
          observacao: "Somente leitura. Não consulta NFEmail e não altera o D1." });
      }
      if (url.pathname === "/api/teste-identificacao-lojas" && request.method === "POST") {
        const contentType = request.headers.get("Content-Type") || "";
        if (!contentType.toLowerCase().includes("application/json")) return reply({ sucesso: false, erro: "Envie application/json." }, 415);
        const body = await request.json();
        const rawCnpj = body?.cnpj_destinatario ?? body?.cnpj ?? "";
        const cnpj = digits(rawCnpj);
        if (cnpj.length !== 14) return reply({ sucesso: false, identificada: false, erro: "Informe um CNPJ com 14 dígitos." }, 400);
        const stores = await loadStores(env);
        const matches = stores.filter(item => item.configured && item.cnpj === cnpj);
        const identified = matches.length === 1 ? matches[0] : null;
        return reply({ sucesso: matches.length === 1 && identified.ativa && !identified.cnpjDuplicado,
          identificada: matches.length === 1, loja: identified ? { id: identified.id, nome: identified.nome, ativa: identified.ativa } : null,
          quantidade_correspondencias: matches.length,
          erro: matches.length === 0 ? "CNPJ não corresponde a nenhuma loja com Secrets válidos." : matches.length > 1 ? "CNPJ duplicado entre lojas." : identified && !identified.ativa ? "A loja correspondente está inativa." : null,
          consumiu_fila_nfemail: false, gravou_no_d1: false, gravou_no_r2: false,
          observacao: "Teste local de correspondência CNPJ/loja. Não consulta NFEmail e não grava dados." }, matches.length === 1 && identified.ativa && !identified.cnpjDuplicado ? 200 : 422);
      }
      if (url.pathname === "/api/teste-ocr" && request.method === "POST") {
        const contentType = request.headers.get("Content-Type") || "";
        if (!contentType.toLowerCase().includes("application/pdf")) {
          return reply({ sucesso: false, erro: "Envie o arquivo com Content-Type: application/pdf." }, 415);
        }
        const pdfBytes = await request.arrayBuffer();
        if (!pdfBytes.byteLength || pdfBytes.byteLength > 4 * 1024 * 1024) {
          return reply({ sucesso: false, erro: "PDF vazio ou maior que 4 MiB. Envie um DANFE de até 4 MiB." }, 413);
        }
        if (!pdfMagicIsValid(pdfBytes)) {
          return reply({ sucesso: false, erro: "O conteúdo enviado não parece ser um PDF válido." }, 400);
        }
        const markdown = await convertPdfWithAI(env, pdfBytes);
        const parsed = extractDanfeFields(markdown);
        return reply({
          sucesso: parsed.missing.length === 0,
          etapa: "teste_ocr_sem_nfemail",
          versao_worker: VERSION,
          consumiu_fila_nfemail: false,
          gravou_no_d1: false,
          metodo_leitura: "workers_ai_toMarkdown",
          campos_identificados: parsed.fields,
          campos_faltantes: parsed.missing,
          amostra_texto_extraido: markdown.slice(0, 3000),
          mensagem: parsed.missing.length
            ? "A conversão funcionou, mas o extrator ainda não identificou todos os sete campos. Nada foi gravado."
            : "Os sete campos foram identificados no teste isolado. Nada foi gravado.",
        }, parsed.missing.length ? 422 : 200);
      }
      if (url.pathname === "/api/sincronizar-lote" && request.method === "GET") {
        const result = await runBatchSync(env, url);
        return reply(result, result.sucesso ? 200 : 422);
      }
      if (url.pathname === "/api/teste-r2" && request.method === "GET") {
        const result = await testR2Binding(env);
        return reply(result, result.sucesso ? 200 : 500);
      }
      if (url.pathname === "/api/processar-nota-individual" && request.method === "POST") {
        const contentType = request.headers.get("Content-Type") || "";
        if (!contentType.toLowerCase().includes("application/json")) {
          return reply({ sucesso: false, erro: "Envie application/json." }, 415);
        }
        const body = await request.json();
        const result = await processIndividualNoteByAccessKey(
          env, body?.chave_acesso ?? body?.chave ?? "", body?.loja ?? ""
        );
        const status = result.http_status || (result.sucesso ? 200 : 422);
        delete result.http_status;
        return reply(result, status);
      }
      if (url.pathname === "/api/teste-arquivos" && request.method === "GET") {
        const key = url.searchParams.get("chave") || "";
        const storeId = url.searchParams.get("loja") || "";
        const result = await testFilesByAccessKey(env, key, storeId);
        return reply(result, result.sucesso ? 200 : 422);
      }
      if (url.pathname === "/api/recuperacao-historica" && request.method === "GET") {
        // Consulta somente o histórico NFEmail com as duas datas obrigatórias.
        // Não chama a fila sem filtros, não baixa XML/PDF e não grava no D1.
        const dataInicial = url.searchParams.get("dataInicial") || "";
        const dataFinal = url.searchParams.get("dataFinal") || "";
        const limitRaw = url.searchParams.get("limit") || "30";
        const isValidDate = (value) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
          const parsedDate = new Date(`${value}T00:00:00Z`);
          return Number.isFinite(parsedDate.getTime()) &&
            parsedDate.toISOString().slice(0, 10) === value;
        };

        if (!isValidDate(dataInicial) || !isValidDate(dataFinal)) {
          return reply({
            sucesso: false,
            erro: "Informe dataInicial e dataFinal no formato AAAA-MM-DD.",
            exemplo: "/api/recuperacao-historica?dataInicial=2026-12-01&dataFinal=2026-12-04&limit=30",
          }, 400);
        }
        if (dataInicial > dataFinal) {
          return reply({ sucesso: false, erro: "dataInicial não pode ser posterior a dataFinal." }, 400);
        }

        const limit = Number(limitRaw);
        if (!Number.isInteger(limit) || limit < 1 || limit > 30) {
          return reply({ sucesso: false, erro: "O limite deve ser um número inteiro entre 1 e 30." }, 400);
        }

        // As duas datas são obrigatórias para impedir chamada acidental à fila normal.
        const storeId = url.searchParams.get("loja") || "";
        if (!STORE_IDS.includes(storeId)) return reply({ sucesso: false, erro: "Informe loja=loja1 até loja5." }, 400);
        const store = await getStore(env, storeId);
        const history = await nfGet(env, "NFeRecebidas", { dataInicial, dataFinal, limit }, store);
        const historyText = new TextDecoder().decode(history.bytes);
        const receivedList = parseReceivedList(historyText, history.contentType);

        return reply({
          sucesso: true,
          etapa: "consulta_historica_somente_leitura",
          versao_worker: VERSION,
          loja: store.nome,
          periodo_consulta_api: { dataInicial, dataFinal },
          limite_solicitado: limit,
          total_retornado: receivedList.length,
          notas: receivedList.map((item) => ({
            cod_nfemail: item.cod_nfemail,
            cod_nsu: item.cod_nsu,
            data_emissao_nfemail: item.dat_emissao,
            data_autorizacao: item.dat_autorizacao,
            data_recebimento: item.dat_recebimento,
            chave_acesso: item.nfe_chave,
            row_id_nfemail: item.row_id,
          })),
          fila_normal_consultada: false,
          xml_baixado: false,
          pdf_baixado: false,
          gravou_no_d1: false,
          observacao: "Consulta histórica com dataInicial e dataFinal. As datas referem-se à consulta anterior via API, não à emissão da nota. Esta etapa apenas lista os registros retornados; não baixa arquivos nem grava no banco. A API limita cada resposta a até 30 registros.",
        });
      }
      if (url.pathname === "/api/teste-nfemail" && request.method === "GET") {
        return reply({
          sucesso: false,
          etapa: "rota_desativada_por_seguranca",
          versao_worker: VERSION,
          consumiu_fila_nfemail: false,
          gravou_no_d1: false,
          gravou_no_r2: false,
          mensagem: "Rota desativada. O teste anterior consultava a fila normal da NFEmail e podia registrar a nota no D1 sem salvar PDF/XML no R2. Use /api/teste-arquivos com uma chave conhecida para validar downloads sem consumir a fila, ou /api/teste-ocr para validar a leitura de um PDF já obtido.",
        }, 410);
      }
      if (url.pathname === "/api/notas" && request.method === "GET") {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
        const storeId = url.searchParams.get("loja") || null;
        if (storeId && !STORE_IDS.includes(storeId)) return reply({ sucesso: false, erro: "Loja inválida." }, 400);
        const rows = await env.DB_NOTAS.prepare(`
          SELECT l.id AS loja_id, l.nome AS loja, n.nome_emitente AS empresa, n.numero_nota,
                 n.chave_acesso, n.data_emissao, n.primeiro_vencimento, n.valor_total
          FROM notas_fiscais n
          LEFT JOIN lojas l ON l.id=n.loja_id
          WHERE (? IS NULL OR n.loja_id = ?)
          ORDER BY n.id DESC LIMIT ?
        `).bind(storeId, storeId, limit).all();
        const notas = rows.results.map((nota) => ({
          ...nota,
          // Ausência de extração não prova que a nota não tenha vencimento.
          // "Sem vencimento informado" ficará reservado à confirmação explícita.
          vencimento_status: nota.primeiro_vencimento ? "informado" : "nao_identificado",
          vencimento_label: nota.primeiro_vencimento || "Pendente de conferência",
        }));
        return reply({ sucesso: true, total: notas.length, filtro_loja: storeId || "todas", notas });
      }
      return reply({ sucesso: false, erro: "Rota não encontrada." }, 404);
    } catch (error) {
      return reply({
        sucesso: false,
        versao_worker: VERSION,
        erro: String(error?.message || error),
        observacao: "Se a chamada à fila NFEmail já ocorreu, a nota pode ter sido marcada como consultada. Não repita o teste sem conferir a resposta.",
      }, 500);
    }
  },
};
