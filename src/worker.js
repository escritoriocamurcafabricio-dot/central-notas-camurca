import { getDocumentProxy, extractText, inspectPages } from "unpdf";

/**
 * CENTRAL DE NOTAS CAMURÇA — Worker 1.3.2
 * Loja 1 somente. Consulta uma nota por chamada de teste.
 *
 * Campos de negócio são extraídos do TEXTO DO DANFE (PDF).
 * O XML é baixado separadamente, mas NÃO é usado para preencher os sete campos.
 * PDFs com texto insuficiente ou campos não reconhecidos podem passar pelo
 * Workers AI toMarkdown; todos os campos continuam sujeitos à validação existente.
 *
 * Segurança: segredos somente no ambiente Cloudflare.
 * Rotas /api/* exigem X-Admin-Token.
 * NFEmail: somente GET; nenhuma emissão, cancelamento ou exclusão.
 */

const VERSION = "1.3.2";
const NFEMAIL_BASE = "https://api.nfemail.com.br/api/";
const STORE = {
  id: "loja1",
  label: "Loja 1",
  keySecret: "NFEMAIL_API_KEY_LOJA1",
  cnpjSecret: "NFEMAIL_CNPJ_LOJA1",
};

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
  if (expected.length < 32) return { ok: false, status: 503, message: "ADMIN_TOKEN ausente ou inválido no Worker." };
  if (request.headers.get("X-Admin-Token") !== expected) return { ok: false, status: 401, message: "Não autorizado." };
  return { ok: true };
}
function credentials(env) {
  const key = String(env[STORE.keySecret] || "").trim();
  const cnpj = digits(env[STORE.cnpjSecret]);
  if (!key || cnpj.length !== 14) throw new Error("Secrets NFEMAIL_API_KEY_LOJA1 e NFEMAIL_CNPJ_LOJA1 precisam estar configurados.");
  return { key, cnpj };
}
async function nfGet(env, endpoint, params = {}) {
  const { key, cnpj } = credentials(env);
  const url = new URL(endpoint, NFEMAIL_BASE);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Basic ${b64(`${cnpj}:${key}`)}`,
      Accept: "application/json, application/xml, text/xml, application/pdf, */*",
    },
  });
  if (!res.ok) {
    const message = res.status === 401 ? "NFEmail recusou as credenciais (401)." :
      res.status === 429 ? "Limite de chamadas NFEmail atingido (429)." : `NFEmail respondeu HTTP ${res.status}.`;
    throw new Error(message);
  }
  return { bytes: await res.arrayBuffer(), contentType: res.headers.get("content-type") || "" };
}
function parseReceivedList(text, contentType) {
  if (contentType.includes("json") || /^[\s]*[\[{]/.test(text)) {
    const data = JSON.parse(text);
    const root = data?.NFRecebidas?.ListaRecebida?.NFRecebida
      ?? data?.nfRecebidas?.listaRecebida?.nfRecebida;
    const arr = Array.isArray(root) ? root : (root ? [root] : []);
    return arr.map(x => ({
      cod_nfemail: x.cod_nfemail ?? x.CodNfemail ?? null,
      cod_nsu: x.cod_nsu ?? x.CodNsu ?? null,
      dat_emissao: x.dat_emissao ?? x.DatEmissao ?? null,
      dat_autorizacao: x.dat_autorizacao ?? null,
      dat_recebimento: x.dat_recebimento ?? null,
      dat_cancelamento: x.dat_cancelamento ?? null,
      nfe_chave: x.nfe_chave ?? x.NfeChave ?? null,
      nom_fantasia: x.nom_fantasia ?? null,
      num_cnpj: x.num_cnpj ?? null,
      row_id: x.row_id ?? null,
    }));
  }
  // XML de resposta da fila: trata namespace e elemento repetido.
  const blocks = [...text.matchAll(/<(?:(?:\w+):)?NFRecebida\b[^>]*>([\s\S]*?)<\/(?:(?:\w+):)?NFRecebida>/gi)];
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
function extractDanfeFields(pdfText) {
  const text = cleanText(pdfText);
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
    /N[º°o]\s*[:.]?\s*([0-9][0-9.\-/]*)/i,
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
  // Primeiro vencimento listado na área Fatura/Duplicata.
  let primeiroVencimento = null;
  const fatIdx = upper.indexOf("FATURA");
  const fatText = fatIdx >= 0 ? text.slice(fatIdx, fatIdx + 1400) : text;
  primeiroVencimento = findFirst(fatText, [
    /VENCIMENTO[\s:]*([0-9]{2}\/[0-9]{2}\/[0-9]{4})/i,
    /DUPLICATA[\s\S]{0,180}?([0-9]{2}\/[0-9]{2}\/[0-9]{4})/i,
  ]);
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
  const missing = Object.entries(fields).filter(([k, v]) => v === null || v === "" || (k === "chave_acesso" && v.length !== 44)).map(([k]) => k);
  return { fields, missing, text_sample: text.slice(0, 2200) };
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

async function ensureStoreAndSave(env, fields, received) {
  const db = env.DB_NOTAS;
  if (!db) throw new Error("Binding DB_NOTAS não encontrado.");
  const destCnpj = fields.cnpj_destinatario;
  if (!destCnpj || destCnpj.length !== 14) throw new Error("Não foi possível ler o CNPJ do destinatário no PDF.");
  const storeRow = await db.prepare("SELECT id, nome, ativa FROM lojas WHERE id = ? LIMIT 1").bind("loja1").first();
  if (!storeRow || Number(storeRow.ativa) !== 1) throw new Error("Loja 1 não está ativa no cadastro D1.");
  const configuredCnpj = digits(env.NFEMAIL_CNPJ_LOJA1);
  if (configuredCnpj !== destCnpj) {
    throw new Error("O CNPJ do destinatário no DANFE não corresponde ao CNPJ configurado para a Loja 1. Nota não gravada.");
  }
  const key = fields.chave_acesso;
  if (!key || key.length !== 44) throw new Error("Chave de acesso inválida ou não identificada no PDF.");

  const existing = await db.prepare("SELECT id FROM notas_fiscais WHERE loja_id = ? AND chave_acesso = ? LIMIT 1")
    .bind("loja1", key).first();

  const sql = `
    INSERT INTO notas_fiscais (
      loja_id, row_id_nfemail, cod_nfemail, cod_nsu, chave_acesso,
      cnpj_emitente, nome_emitente, razao_social_emitente, numero_nota,
      status, valor_total, data_emissao, data_autorizacao, data_recebimento,
      data_cancelamento, primeiro_vencimento, dados_originais
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(loja_id, chave_acesso) DO UPDATE SET
      row_id_nfemail=excluded.row_id_nfemail,
      cod_nfemail=excluded.cod_nfemail,
      cod_nsu=excluded.cod_nsu,
      cnpj_emitente=excluded.cnpj_emitente,
      nome_emitente=excluded.nome_emitente,
      razao_social_emitente=excluded.razao_social_emitente,
      numero_nota=excluded.numero_nota,
      valor_total=excluded.valor_total,
      data_emissao=excluded.data_emissao,
      data_autorizacao=excluded.data_autorizacao,
      data_recebimento=excluded.data_recebimento,
      data_cancelamento=excluded.data_cancelamento,
      primeiro_vencimento=excluded.primeiro_vencimento,
      dados_originais=excluded.dados_originais
  `;
  const data = {
    fonte_campos: "DANFE_PDF",
    leitura_pdf: fields,
    registro_nfemail: received,
    observacao: "XML baixado separadamente; não utilizado para preencher os sete campos.",
  };
  await db.prepare(sql).bind(
    "loja1",
    received.row_id == null ? null : String(received.row_id),
    received.cod_nfemail == null ? null : String(received.cod_nfemail),
    received.cod_nsu == null ? null : String(received.cod_nsu),
    key,
    null, // CNPJ emitente não é um dos sete campos solicitados
    fields.empresa,
    fields.empresa,
    fields.numero_nota,
    null,
    fields.valor_total,
    fields.data_emissao,
    received.dat_autorizacao || null,
    received.dat_recebimento || null,
    received.dat_cancelamento || null,
    fields.primeiro_vencimento,
    JSON.stringify(data),
  ).run();

  if (!existing) {
    await db.prepare(`
      INSERT INTO notificacoes (loja_id, nota_id, tipo, titulo, mensagem)
      SELECT 'loja1', id, 'nova_nota', ?, ?
      FROM notas_fiscais WHERE loja_id='loja1' AND chave_acesso=?
    `).bind(
      `Nova nota ${fields.numero_nota || ""}`.trim(),
      `${fields.empresa || "Fornecedor"} — R$ ${Number(fields.valor_total).toFixed(2)}`,
      key,
    ).run();
  }
  return { loja: storeRow.nome, registro: existing ? "atualizado" : "inserido" };
}
async function runOneNoteTest(env) {
  // Pré-validações antes da chamada que retira a nota da fila normal da NFEmail.
  if (!env.DB_NOTAS) throw new Error("Binding DB_NOTAS ausente.");
  credentials(env);
  const active = await env.DB_NOTAS.prepare("SELECT id FROM lojas WHERE id='loja1' AND ativa=1").first();
  if (!active) throw new Error("Loja 1 não está ativa no D1.");

  // ATENÇÃO: a fila normal retorna notas ainda não consultadas; esta chamada consome até uma.
  const queue = await nfGet(env, "NFeRecebidas", { limit: 1 });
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
    nfGet(env, "DANFe", { chave: key }),
    nfGet(env, "ArquivoXML", { chave: key }),
  ]);
  if (!pdf.contentType.includes("pdf") && !new Uint8Array(pdf.bytes).slice(0, 4).every((v, i) => v === [0x25,0x50,0x44,0x46][i])) {
    throw new Error(`O endpoint DANFe não retornou PDF. Content-Type: ${pdf.contentType || "não informado"}.`);
  }
  let extracted = null;
  let parsed = null;
  let metodoLeitura = "unpdf_texto";
  let erroConversaoIA = null;
  try {
    extracted = await extractPdf(pdf.bytes);
    parsed = extractDanfeFields(extracted.text);
  } catch (error) {
    erroConversaoIA = String(error?.message || error);
    extracted = { text: "", pages: null, visibleTextLength: 0 };
  }

  // Aciona a conversão por IA somente se o texto estiver ausente ou faltar campo.
  if ((extracted.visibleTextLength < 20 || parsed?.missing?.length) && env.AI?.toMarkdown) {
    try {
      const markdown = await convertPdfWithAI(env, pdf.bytes);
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
  const saved = await ensureStoreAndSave(env, parsed.fields, received);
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
    if (url.pathname === "/" && request.method === "GET") {
      return reply({ app: "Central de Notas Camurça", status: "online", versao: VERSION });
    }
    if (!url.pathname.startsWith("/api/")) return reply({ sucesso: false, erro: "Rota não encontrada." }, 404);
    const authorization = auth(request, env);
    if (!authorization.ok) return reply({ sucesso: false, erro: authorization.message }, authorization.status);

    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        const rows = await env.DB_NOTAS.prepare("SELECT id, nome, ativa FROM lojas ORDER BY id").all();
        return reply({
          sucesso: true, versao: VERSION, banco_conectado: true,
          modo: "teste individual; somente Loja 1",
          lojas: rows.results,
          pdf: "unpdf com fallback para Workers AI toMarkdown quando faltar texto ou campos",
          teste_ocr: "POST /api/teste-ocr com application/pdf; não consulta NFEmail nem grava no D1",
        });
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
        const history = await nfGet(env, "NFeRecebidas", { dataInicial, dataFinal, limit });
        const historyText = new TextDecoder().decode(history.bytes);
        const receivedList = parseReceivedList(historyText, history.contentType);

        return reply({
          sucesso: true,
          etapa: "consulta_historica_somente_leitura",
          versao_worker: VERSION,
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
        if (url.searchParams.get("limit") && url.searchParams.get("limit") !== "1") {
          return reply({ sucesso: false, erro: "Este teste aceita somente limit=1." }, 400);
        }
        const result = await runOneNoteTest(env);
        return reply(result, result.sucesso ? 200 : 422);
      }
      if (url.pathname === "/api/notas" && request.method === "GET") {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
        const rows = await env.DB_NOTAS.prepare(`
          SELECT l.nome AS loja, n.nome_emitente AS empresa, n.numero_nota,
                 n.chave_acesso, n.data_emissao, n.primeiro_vencimento, n.valor_total
          FROM notas_fiscais n
          LEFT JOIN lojas l ON l.id=n.loja_id
          WHERE n.loja_id='loja1'
          ORDER BY n.id DESC LIMIT ?
        `).bind(limit).all();
        return reply({ sucesso: true, total: rows.results.length, notas: rows.results });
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
