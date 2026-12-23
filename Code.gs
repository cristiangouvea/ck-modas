/**
 * C&K Modas — API da planilha (Etiquetas QR, Precificação e Vendas)
 *
 * Este script é o "cérebro": guarda tudo na planilha.
 * A tela do app (index.html) fica hospedada fora do Google (GitHub Pages)
 * para a câmera funcionar ao vivo, e conversa com este script pela internet.
 *
 * Abas criadas automaticamente: Peças, Vendas, Estornos, Condicionais, Fiado, Clientes, Usuários, Promoções, Config.
 *
 * Acesso por usuário e senha. Na primeira vez existe só o usuário "adm" com a senha 12345,
 * e o app obriga a trocar a senha no primeiro login. O login vale até o fim do dia.
 */

const ABA_PECAS = 'Peças';
const ABA_VENDAS = 'Vendas';
const ABA_CONFIG = 'Config';
const ABA_COND = 'Condicionais';
const ABA_FIADO = 'Fiado';
const ABA_ESTORNOS = 'Estornos';
const ABA_CLIENTES = 'Clientes';
const VERSAO = 10;                  // o app avisa quando este arquivo está desatualizado
const ABA_USUARIOS = 'Usuários';
const PREFIXO = 'CK';
const DIGITOS = 5;                 // CK00001 ... CK99999
const RE_CODIGO = /^CK\d{5}$/;

const CAB_PECAS = ['Código', 'Nome', 'Preço', 'Status', 'Cadastrada em', 'Atualizada em', 'Vendida em', 'ID Venda', 'Valor vendido', 'Custo', 'Condicional'];
const CAB_VENDAS = ['ID Venda', 'Data', 'Peças (códigos)', 'Qtd', 'Subtotal', 'Desconto', 'Total', 'Pagamento', 'Cliente', 'Status', 'Peças estornadas', 'Valor estornado', 'Vendido por', 'Promoção'];
const ABA_PROMO = 'Promoções';
const CAB_PROMO = ['Nome', 'Desconto (%)', 'Início', 'Fim', 'Criada em', 'Criada por'];
const ANIV_PCT = 10;               // desconto de aniversário: vale 1 vez no mês do aniversário (não vale no fiado)
const PROMO_ANIV = 'Aniversário';
const CAB_USUARIOS = ['Usuário', 'Nome', 'Perfil', 'Ativo', 'Trocar senha', 'Senha (embaralhada)', 'Sal', 'Criado em', 'Último acesso'];
const SENHA_INICIAL = '12345';
const PERFIL_ADM = 'Administrador', PERFIL_OP = 'Operador';
// O operador só vende, faz condicional, fiado e cadastro de clientes. Estas ações são só do administrador:
const SO_ADM = ['getResumo', 'diarioVendas', 'listarVendas', 'estornarVenda', 'salvarPeca', 'salvarMultiplicador',
  'reservarCodigos', 'codigosFaixa', 'listarUsuarios', 'salvarUsuario', 'resetarSenha', 'listarPromocoes', 'salvarPromocao', 'excluirPromocao'];
const MAX_TENTATIVAS = 5, BLOQUEIO_MIN = 15;
const CAB_CLIENTES = ['Nome', 'WhatsApp', 'Aniversário', 'Cadastrada em', 'Atualizada em'];
const CAB_ESTORNOS = ['ID', 'Data', 'ID Venda', 'Peças', 'Valor', 'Abatido do fiado', 'Devolvido à cliente', 'Forma da devolução', 'Cliente', 'Motivo', 'Feito por'];
const CAB_FIADO = ['ID', 'Data', 'Cliente', 'WhatsApp', 'Tipo', 'Valor', 'Data combinada', 'Forma', 'ID Venda', 'Obs'];
const CAB_COND = ['ID', 'Cliente', 'WhatsApp', 'Aberto em', 'Status', 'Peças (códigos)', 'Devolvidas', 'Vendidas', 'Fechado em', 'ID Venda'];

const STATUS_ESTOQUE = 'Em estoque';
const STATUS_VENDIDA = 'Vendida';
const STATUS_COND = 'Condicional';
const COND_ABERTO = 'Aberto';
const COND_FECHADO = 'Fechado';
const DIAS_AVISO = 7;              // avisa quando o condicional passa de 7 dias
const DIAS_FIADO = 30;             // data combinada sugerida para o fiado
const F_COMPRA = 'Compra', F_PAGTO = 'Pagamento', F_INICIAL = 'Saldo inicial', F_DATA = 'Nova data', F_ESTORNO = 'Estorno', F_DESCONTO = 'Desconto';
const V_ESTORNADA = 'Estornada', V_PARCIAL = 'Estorno parcial';
const FORMAS_CAIXA = ['Pix', 'Dinheiro', 'Débito', 'Crédito'];

/* ------------------------------------------------------------------ */
/* Porta de entrada da API                                             */
/* ------------------------------------------------------------------ */

function doGet() {
  return json_({ ok: true, msg: 'API C&K Modas funcionando. Use este link no app.' });
}

let SESSAO = null;   // usuário logado na requisição atual

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, erro: 'Requisição inválida.' });
  }
  const args = Array.isArray(req.args) ? req.args : [];

  try {
    garantirEstrutura_();

    // Ações liberadas sem login
    if (req.acao === 'versao') return json_({ ok: true, dados: { versao: VERSAO, login: true } });
    if (req.acao === 'login') return json_({ ok: true, dados: login.apply(null, args) });

    SESSAO = sessao_(req.token);
    if (!SESSAO) return json_({ ok: false, auth: false, login: true, erro: 'Faça o login para continuar.' });

    const sempre = { eu: eu, sair: sair, trocarSenha: trocarSenha };
    if (sempre[req.acao]) return json_({ ok: true, dados: sempre[req.acao].apply(null, args) });
    if (SESSAO.trocar) return json_({ ok: false, auth: false, login: true, trocar: true, erro: 'Troque a senha para continuar.' });

    const acoes = {
      ping: function () { return true; },
      catalogo: catalogo,
      buscarPeca: buscarPeca,
      salvarPeca: salvarPeca,
      finalizarVenda: finalizarVenda,
      getResumo: getResumo,
      config: config,
      salvarMultiplicador: salvarMultiplicador,
      reservarCodigos: reservarCodigos,
      abrirCondicional: abrirCondicional,
      listarCondicionais: listarCondicionais,
      devolverCondicional: devolverCondicional,
      listarFiado: listarFiado,
      extratoFiado: extratoFiado,
      receberFiado: receberFiado,
      novaDataFiado: novaDataFiado,
      saldoInicialFiado: saldoInicialFiado,
      codigosFaixa: codigosFaixa,
      listarVendas: listarVendas,
      estornarVenda: estornarVenda,
      diarioVendas: diarioVendas,
      listarClientes: listarClientes,
      salvarCliente: salvarCliente,
      historicoCliente: historicoCliente,
      listarUsuarios: listarUsuarios,
      salvarUsuario: salvarUsuario,
      resetarSenha: resetarSenha,
      listarPromocoes: listarPromocoes,
      salvarPromocao: salvarPromocao,
      excluirPromocao: excluirPromocao
    };
    const fn = acoes[req.acao];
    if (!fn) return json_({ ok: false, erro: 'Ação desconhecida: ' + req.acao });
    if (SO_ADM.indexOf(req.acao) >= 0 && !ehAdm_(SESSAO)) return json_({ ok: false, erro: 'Seu usuário não tem acesso a esta parte do sistema.' });
    return json_({ ok: true, dados: fn.apply(null, args) });
  } catch (err) {
    return json_({ ok: false, erro: err && err.message ? err.message : String(err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
const FUSO = 'America/Sao_Paulo';
function tz_() { return FUSO; }

/**
 * Converte o valor de uma célula em data, seja qual for o formato:
 * data de verdade, número de série da planilha ou texto ("16/10/2026 15:20", "2026-10-16", etc.).
 */
function paraData_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (Object.prototype.toString.call(v) === '[object Date]' || typeof v.getTime === 'function') {
    const t = v.getTime(); return isNaN(t) ? null : new Date(t);
  }
  if (typeof v === 'number') {                       // número de série (dias desde 30/12/1899)
    return new Date(Math.round((v - 25569) * 86400000) + 3 * 3600000);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const iso = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) + 'T' +
      ('0' + (m[4] || 12)).slice(-2) + ':' + (m[5] || '00') + ':' + (m[6] || '00') + '-03:00';
    const d = new Date(iso); return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
function fmtData_(v) { const d = paraData_(v); return d ? Utilities.formatDate(d, FUSO, 'dd/MM/yyyy HH:mm') : ''; }
function diaChave_(v) { const d = paraData_(v); return d ? Utilities.formatDate(d, FUSO, 'yyyyMMdd') : ''; }
function round2_(n) { return Math.round(n * 100) / 100; }
function normalizar_(c) { return String(c || '').trim().toUpperCase(); }
function formatarCodigo_(n) { return PREFIXO + String(n).padStart(DIGITOS, '0'); }

function validarCodigo_(c) {
  if (!RE_CODIGO.test(c)) throw new Error('Código inválido: ' + c);
}

function garantirEstrutura_() {
  const ss = ss_();

  if (!ss.getSheetByName(ABA_PECAS)) {
    const p = ss.insertSheet(ABA_PECAS);
    p.getRange(1, 1, 1, CAB_PECAS.length).setValues([CAB_PECAS]).setFontWeight('bold');
    p.setFrozenRows(1);
    p.getRange('A:A').setNumberFormat('@');
    p.getRange('C:C').setNumberFormat('R$ #,##0.00');
    p.getRange('I:I').setNumberFormat('R$ #,##0.00');
    p.getRange('E:G').setNumberFormat('dd/MM/yyyy HH:mm');
  }

  if (!ss.getSheetByName(ABA_VENDAS)) {
    const v = ss.insertSheet(ABA_VENDAS);
    v.getRange(1, 1, 1, CAB_VENDAS.length).setValues([CAB_VENDAS]).setFontWeight('bold');
    v.setFrozenRows(1);
    v.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm');
    v.getRange('E:G').setNumberFormat('R$ #,##0.00');
  }

  if (!ss.getSheetByName(ABA_CONFIG)) {
    const c = ss.insertSheet(ABA_CONFIG);
    c.getRange('A1:B1').setValues([['Próximo número de etiqueta', 1]]);
    c.getRange('A1').setFontWeight('bold');
  }

  // Atualizações de versões anteriores (coluna Custo e multiplicador)
  const p = ss.getSheetByName(ABA_PECAS);
  if (p.getRange(1, 10).getValue() !== 'Custo') {
    p.getRange(1, 10).setValue('Custo').setFontWeight('bold');
    p.getRange('J:J').setNumberFormat('R$ #,##0.00');
  }
  if (p.getRange(1, 11).getValue() !== 'Condicional') p.getRange(1, 11).setValue('Condicional').setFontWeight('bold');
  const v = ss.getSheetByName(ABA_VENDAS);
  if (v.getRange(1, 9).getValue() !== CAB_VENDAS[8]) v.getRange(1, 9).setValue(CAB_VENDAS[8]).setFontWeight('bold');
  if (v.getRange(1, 13).getValue() !== CAB_VENDAS[12]) v.getRange(1, 13).setValue(CAB_VENDAS[12]).setFontWeight('bold');
  if (v.getRange(1, 14).getValue() !== CAB_VENDAS[13]) v.getRange(1, 14).setValue(CAB_VENDAS[13]).setFontWeight('bold');
  if (!ss.getSheetByName(ABA_PROMO)) {
    const pr = ss.insertSheet(ABA_PROMO);
    pr.getRange(1, 1, 1, CAB_PROMO.length).setValues([CAB_PROMO]).setFontWeight('bold');
    pr.setFrozenRows(1);
    pr.getRange('C:D').setNumberFormat('dd/MM/yyyy');
    pr.getRange('E:E').setNumberFormat('dd/MM/yyyy HH:mm');
  }
  if (v.getRange(1, 10).getValue() !== CAB_VENDAS[9]) {
    v.getRange(1, 10, 1, 3).setValues([CAB_VENDAS.slice(9, 12)]).setFontWeight('bold');
    v.getRange('L:L').setNumberFormat('R$ #,##0.00');
  }
  if (!ss.getSheetByName(ABA_USUARIOS)) {
    const u = ss.insertSheet(ABA_USUARIOS);
    u.getRange(1, 1, 1, CAB_USUARIOS.length).setValues([CAB_USUARIOS]).setFontWeight('bold');
    u.setFrozenRows(1);
    u.getRange('H:I').setNumberFormat('dd/MM/yyyy HH:mm');
    const sal = Utilities.getUuid();
    u.appendRow(['adm', 'Administrador', 'Administrador', true, true, hashSenha_(SENHA_INICIAL, sal), sal, new Date(), '']);
  }
  if (!ss.getSheetByName(ABA_CLIENTES)) {
    const k = ss.insertSheet(ABA_CLIENTES);
    k.getRange(1, 1, 1, CAB_CLIENTES.length).setValues([CAB_CLIENTES]).setFontWeight('bold');
    k.setFrozenRows(1);
    k.getRange('B:C').setNumberFormat('@');
    k.getRange('D:E').setNumberFormat('dd/MM/yyyy HH:mm');
  }
  const est = ss.getSheetByName(ABA_ESTORNOS);
  if (est && est.getRange(1, 11).getValue() !== 'Feito por') est.getRange(1, 11).setValue('Feito por').setFontWeight('bold');
  if (!ss.getSheetByName(ABA_ESTORNOS)) {
    const e = ss.insertSheet(ABA_ESTORNOS);
    e.getRange(1, 1, 1, CAB_ESTORNOS.length).setValues([CAB_ESTORNOS]).setFontWeight('bold');
    e.setFrozenRows(1);
    e.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm');
    e.getRange('E:G').setNumberFormat('R$ #,##0.00');
  }
  if (!ss.getSheetByName(ABA_COND)) {
    const k = ss.insertSheet(ABA_COND);
    k.getRange(1, 1, 1, CAB_COND.length).setValues([CAB_COND]).setFontWeight('bold');
    k.setFrozenRows(1);
    k.getRange('C:C').setNumberFormat('@');
    k.getRange('D:D').setNumberFormat('dd/MM/yyyy HH:mm');
    k.getRange('I:I').setNumberFormat('dd/MM/yyyy HH:mm');
  }
  if (!ss.getSheetByName(ABA_FIADO)) {
    const f = ss.insertSheet(ABA_FIADO);
    f.getRange(1, 1, 1, CAB_FIADO.length).setValues([CAB_FIADO]).setFontWeight('bold');
    f.setFrozenRows(1);
    f.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm');
    f.getRange('D:D').setNumberFormat('@');
    f.getRange('F:F').setNumberFormat('R$ #,##0.00');
    f.getRange('G:G').setNumberFormat('dd/MM/yyyy');
  }
  const c = ss.getSheetByName(ABA_CONFIG);
  if (c.getRange('A2').getValue() !== 'Multiplicador de preço') {
    c.getRange('A2:B2').setValues([['Multiplicador de preço', 2.2]]);
    c.getRange('A2').setFontWeight('bold');
  }
}

function linhaDoCodigo_(sh, codigo) {
  const ultima = sh.getLastRow();
  if (ultima < 2) return 0;
  const achou = sh.getRange(2, 1, ultima - 1, 1)
    .createTextFinder(codigo).matchEntireCell(true).findNext();
  return achou ? achou.getRow() : 0;
}

function pecaDaLinha_(sh, linha) {
  const v = sh.getRange(linha, 1, 1, CAB_PECAS.length).getValues()[0];
  return {
    existe: true,
    codigo: String(v[0]),
    nome: String(v[1] || ''),
    preco: Number(v[2]) || 0,
    status: String(v[3] || ''),
    cadastradaEm: fmtData_(v[4]),
    atualizadaEm: fmtData_(v[5]),
    vendidaEm: fmtData_(v[6]),
    idVenda: String(v[7] || ''),
    valorVendido: Number(v[8]) || 0,
    custo: Number(v[9]) || 0,
    condicional: String(v[10] || '')
  };
}

/* ------------------------------------------------------------------ */
/* Catálogo (o app guarda uma cópia para ler as peças na hora)         */
/* ------------------------------------------------------------------ */

function catalogo() {
  const sh = ss_().getSheetByName(ABA_PECAS);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  return sh.getRange(2, 1, ultima - 1, CAB_PECAS.length).getValues()
    .filter(function (r) { return r[0]; })
    .map(function (r) { return [String(r[0]), String(r[1] || ''), Number(r[2]) || 0, String(r[3] || ''), Number(r[9]) || 0]; });
}

/* ------------------------------------------------------------------ */
/* Multiplicador de preço (sugestão = custo x multiplicador)           */
/* ------------------------------------------------------------------ */

function config() {
  const m = Number(ss_().getSheetByName(ABA_CONFIG).getRange('B2').getValue()) || 2.2;
  return { multiplicador: m, versao: VERSAO, perfil: SESSAO ? SESSAO.perfil : '', nome: SESSAO ? SESSAO.nome : '',
    anivPct: ANIV_PCT, promocoes: promocoesAtivas_() };
}

function salvarMultiplicador(m) {
  m = round2_(Number(m));
  if (!(m >= 1 && m <= 10)) throw new Error('O multiplicador deve ficar entre 1 e 10.');
  ss_().getSheetByName(ABA_CONFIG).getRange('B2').setValue(m);
  return m;
}

/* ------------------------------------------------------------------ */
/* Etiquetas                                                           */
/* ------------------------------------------------------------------ */

/** Reserva uma sequência nova de códigos (nunca repete). */
function reservarCodigos(qtd) {
  qtd = Math.floor(Number(qtd));
  if (!(qtd >= 1 && qtd <= 1000)) throw new Error('A quantidade deve ser entre 1 e 1000.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cfg = ss_().getSheetByName(ABA_CONFIG);
    const inicio = Number(cfg.getRange('B1').getValue()) || 1;
    if (inicio + qtd - 1 > 99999) throw new Error('Limite de códigos atingido.');
    const codigos = [];
    for (let i = 0; i < qtd; i++) codigos.push(formatarCodigo_(inicio + i));
    cfg.getRange('B1').setValue(inicio + qtd);
    return codigos;
  } finally {
    lock.releaseLock();
  }
}

/** Devolve códigos já gerados antes, para reimprimir (ex.: etiqueta estragou). */
function codigosFaixa(de, ate) {
  de = Math.floor(Number(de));
  ate = Math.floor(Number(ate));
  if (!(de >= 1 && ate >= de)) throw new Error('Faixa inválida.');
  if (ate - de + 1 > 1000) throw new Error('Reimprima no máximo 1000 de cada vez.');
  const proximo = Number(ss_().getSheetByName(ABA_CONFIG).getRange('B1').getValue()) || 1;
  if (ate >= proximo) throw new Error('Só dá para reimprimir códigos já gerados (até ' + formatarCodigo_(proximo - 1) + ').');
  const codigos = [];
  for (let n = de; n <= ate; n++) codigos.push(formatarCodigo_(n));
  return codigos;
}

/* ------------------------------------------------------------------ */
/* Precificação                                                        */
/* ------------------------------------------------------------------ */

function buscarPeca(codigo) {
  codigo = normalizar_(codigo);
  validarCodigo_(codigo);
  const sh = ss_().getSheetByName(ABA_PECAS);
  const linha = linhaDoCodigo_(sh, codigo);
  if (!linha) return { existe: false, codigo: codigo, nome: '', preco: 0, status: '' };
  return pecaDaLinha_(sh, linha);
}

function salvarPeca(codigo, nome, preco, custo) {
  codigo = normalizar_(codigo);
  validarCodigo_(codigo);
  nome = String(nome || '').trim();
  preco = round2_(Number(preco));
  if (!(preco > 0)) throw new Error('Informe um preço maior que zero.');
  custo = (custo === null || custo === undefined || custo === '') ? null : round2_(Number(custo));
  if (custo !== null && !(custo >= 0)) throw new Error('Custo inválido.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName(ABA_PECAS);
    const linha = linhaDoCodigo_(sh, codigo);
    const agora = new Date();

    if (linha) {
      const status = sh.getRange(linha, 4).getValue();
      if (status === STATUS_VENDIDA) throw new Error('A peça ' + codigo + ' já foi vendida.');
      sh.getRange(linha, 2, 1, 2).setValues([[nome, preco]]);
      sh.getRange(linha, 6).setValue(agora);
      if (custo !== null) sh.getRange(linha, 10).setValue(custo);
    } else {
      sh.appendRow([codigo, nome, preco, STATUS_ESTOQUE, agora, agora, '', '', '', custo === null ? '' : custo]);
    }
    return { codigo: codigo, nome: nome, preco: preco };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Vendas                                                              */
/* ------------------------------------------------------------------ */

function finalizarVenda(codigos, desconto, pagamento, idCond, fiado, cli, promo, partesPagto) {
  if (!Array.isArray(codigos) || !codigos.length) throw new Error('Nenhuma peça na venda.');
  const lista = [...new Set(codigos.map(normalizar_))];
  lista.forEach(validarCodigo_);
  desconto = round2_(Number(desconto) || 0);
  if (desconto < 0) throw new Error('Desconto inválido.');
  pagamento = String(pagamento || '').trim() || 'Não informado';
  idCond = String(idCond || '');
  const ehFiado = pagamento === 'Fiado';
  const ehBrinde = pagamento === 'Brinde';
  if (ehBrinde) {
    if (!ehAdm_(SESSAO)) throw new Error('Só o administrador pode dar peças como brinde.');
    if (!cli || !nomeCliente_(cli.nome)) throw new Error('Informe para quem é o brinde.');
  }
  if (ehFiado) {
    fiado = fiado || {};
    fiado.cliente = nomeCliente_(fiado.cliente);
    fiado.whats = soDigitos_(fiado.whats);
    fiado.venc = dataCombinada_(fiado.venc);
    fiado.entrada = round2_(Number(fiado.entrada) || 0);
    if (!fiado.cliente) throw new Error('Informe o nome da cliente do fiado.');
    if (fiado.whats.length < 10) throw new Error('Informe o WhatsApp da cliente com DDD.');
    if (!fiado.venc) throw new Error('Informe a data combinada para o pagamento.');
    if (fiado.entrada < 0) throw new Error('Entrada inválida.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName(ABA_PECAS);
    const itens = [];
    let subtotal = 0;

    lista.forEach(function (c) {
      const linha = linhaDoCodigo_(sh, c);
      if (!linha) throw new Error('A peça ' + c + ' ainda não foi precificada.');
      const p = pecaDaLinha_(sh, linha);
      if (p.status === STATUS_VENDIDA) throw new Error('A peça ' + c + ' já foi vendida em ' + p.vendidaEm + '.');
      if (p.status === STATUS_COND && p.condicional !== idCond) {
        const k = acharCond_(p.condicional);
        throw new Error('A peça ' + c + ' está em condicional' + (k ? ' com ' + k.cliente : '') + '. Feche pela aba Condicional.');
      }
      itens.push({ linha: linha, codigo: c, preco: p.preco });
      subtotal += p.preco;
    });

    subtotal = round2_(subtotal);
    // promoção (aniversário ou campanha): o servidor confere e calcula o desconto
    let promoTxt = '';
    if (promo && promo.tipo) {
      if (ehFiado || ehBrinde) throw new Error('Promoções não valem para venda no fiado nem para brinde.');
      const nomeCli = nomeCliente_((cli && cli.nome) || '');
      const pr = promocaoValida_(promo, nomeCli);
      desconto = round2_(subtotal * pr.pct / 100);
      promoTxt = pr.txt;
    }
    if (ehBrinde) desconto = subtotal;          // brinde/doação: a peça sai do estoque sem valor
    if (desconto > subtotal) throw new Error('O desconto é maior que o valor da venda.');
    const total = round2_(subtotal - desconto);
    if (ehFiado && fiado.entrada >= total) throw new Error('A entrada cobre o valor todo. Use outra forma de pagamento.');
    // pagamento dividido em 2 formas (ex.: R$ 100 no dinheiro + o resto no crédito)
    let partes = null;
    if (pagamento === 'Dividido') {
      const pi = Array.isArray(partesPagto) ? partesPagto : [];
      const f1 = String((pi[0] || {}).forma || ''), f2 = String((pi[1] || {}).forma || '');
      if (pi.length !== 2 || FORMAS_CAIXA.indexOf(f1) < 0 || FORMAS_CAIXA.indexOf(f2) < 0 || f1 === f2)
        throw new Error('Escolha duas formas de pagamento diferentes.');
      const v1 = round2_(Number(pi[0].valor) || 0);
      if (!(v1 > 0 && v1 < total)) throw new Error('O valor da primeira forma precisa ser maior que zero e menor que o total.');
      partes = [{ forma: f1, valor: v1 }, { forma: f2, valor: round2_(total - v1) }];
    }
    const agora = new Date();
    const id = 'V' + Utilities.formatDate(agora, tz_(), 'yyyyMMddHHmmss');

    // Distribui o desconto proporcionalmente no "Valor vendido" de cada peça
    let acumulado = 0;
    itens.forEach(function (it, i) {
      const valor = (i === itens.length - 1)
        ? round2_(total - acumulado)
        : round2_(subtotal ? it.preco * total / subtotal : 0);
      acumulado = round2_(acumulado + valor);
      sh.getRange(it.linha, 4).setValue(STATUS_VENDIDA);
      sh.getRange(it.linha, 6, 1, 4).setValues([[agora, agora, id, valor]]);
      sh.getRange(it.linha, 11).setValue('');
    });

    let cliente = '';
    if (idCond) {
      const k = acharCond_(idCond);
      if (k) {
        cliente = k.cliente;
        const vendidas = juntar_(k.vendidas, lista);
        k.sh.getRange(k.linha, 8).setValue(vendidas.join(', '));
        k.sh.getRange(k.linha, 10).setValue(k.idVenda ? k.idVenda + ', ' + id : id);
        fecharSeConcluido_(k.sh, k.linha);
      }
    }

    if (cli && nomeCliente_(cli.nome)) {
      cliente = nomeCliente_(cli.nome);
      upsertCliente_(cliente, cli.whats);
    }
    let pagtoTxt = pagamento;
    if (partes) pagtoTxt = textoPartes_(partes);
    if (ehFiado) {
      cliente = fiado.cliente;
      upsertCliente_(fiado.cliente, fiado.whats);
      const fsh = ss_().getSheetByName(ABA_FIADO);
      lancarFiado_(fsh, agora, fiado.cliente, fiado.whats, F_COMPRA, total, fiado.venc, '', id, lista.join(', '));
      if (fiado.entrada > 0) {
        const forma = String(fiado.formaEntrada || 'Pix');
        lancarFiado_(fsh, agora, fiado.cliente, fiado.whats, F_PAGTO, fiado.entrada, null, forma, id, 'Entrada');
        pagtoTxt = 'Fiado (entrada ' + forma + ')';
      }
    }
    const shV = ss_().getSheetByName(ABA_VENDAS);
    shV.appendRow([id, agora, lista.join(', '), lista.length, subtotal, desconto, total, pagtoTxt, cliente, '', '', '', SESSAO ? SESSAO.nome : '', promoTxt]);
    shV.getRange(shV.getLastRow(), 2).setNumberFormat('dd/MM/yyyy HH:mm').setValue(agora);

    return { id: id, qtd: lista.length, subtotal: subtotal, desconto: desconto, total: total, promo: promoTxt, pagamento: pagtoTxt,
      fiado: ehFiado ? { cliente: fiado.cliente, whats: fiado.whats, saldo: contaFiado_(fiado.cliente).saldo } : null };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Resumo                                                              */
/* ------------------------------------------------------------------ */

function getResumo() {
  const tz = tz_();
  const hoje = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  const mes = hoje.substring(0, 6);

  const pecas = ss_().getSheetByName(ABA_PECAS).getDataRange().getValues().slice(1);
  let estoqueQtd = 0, estoqueValor = 0, lucroMes = 0, pecasComCusto = 0, condQtd = 0, condValor = 0;
  pecas.forEach(function (r) {
    if (r[3] === STATUS_ESTOQUE) { estoqueQtd++; estoqueValor += Number(r[2]) || 0; }
    if (r[3] === STATUS_COND) { condQtd++; condValor += Number(r[2]) || 0; }
    const custo = Number(r[9]) || 0;
    if (r[3] === STATUS_VENDIDA && custo > 0 && diaChave_(r[6]).substring(0, 6) === mes) {
      pecasComCusto++;
      lucroMes += (Number(r[8]) || 0) - custo;
    }
  });

  const vendas = ss_().getSheetByName(ABA_VENDAS).getDataRange().getValues().slice(1);
  const caixa = resumoCaixa_(vendas, hoje, mes);

  const ultimas = vendas.filter(function (r) { return r[0]; }).slice(-10).reverse().map(function (r) {
    const estornado = Number(r[11]) || 0;
    return { id: String(r[0]), data: fmtData_(r[1]), qtd: Number(r[3]) || 0, total: round2_((Number(r[6]) || 0) - estornado),
      pagamento: String(r[7] || ''), cliente: String(r[8] || ''), status: String(r[9] || '') };
  });

  return {
    estoqueQtd: estoqueQtd, estoqueValor: round2_(estoqueValor),
    hoje: caixa.hoje, mes: caixa.mes,
    // compatibilidade com versões antigas do app
    hojeVendas: caixa.hoje.vendas, hojePecas: caixa.hoje.pecas, hojeTotal: caixa.hoje.vendido,
    mesPecas: caixa.mes.pecas, mesTotal: caixa.mes.vendido,
    lucroMes: round2_(lucroMes), pecasComCusto: pecasComCusto,
    condQtd: condQtd, condValor: round2_(condValor), condAtrasados: contarAtrasados_(),
    fiado: resumoFiado_(mes),
    ultimas: ultimas
  };
}

/**
 * Separa o que foi venda do que foi dinheiro de verdade entrando no caixa.
 *  vendido      = vendas do período (já descontados os estornos), à vista + fiado
 *  aVista       = vendas pagas na hora (Pix, dinheiro, cartão)
 *  fiadoVendido = parte das vendas que ficou na conta das clientes
 *  recebidoFiado= entradas e pagamentos de fiado recebidos no período
 *  devolvido    = dinheiro devolvido em estornos no período
 *  caixa        = aVista + recebidoFiado - devolvido
 */
function resumoCaixa_(vendas, hoje, mes) {
  function novo() {
    const f = {}; FORMAS_CAIXA.forEach(function (x) { f[x] = 0; });
    return { vendido: 0, vendas: 0, pecas: 0, aVista: 0, fiadoVendido: 0, recebidoFiado: 0, devolvido: 0, caixa: 0, porForma: f,
      brindes: 0, brindeValor: 0 };
  }
  const R = { hoje: novo(), mes: novo() };
  function somar(chave, fn) {
    if (!chave) return;
    if (chave === hoje) fn(R.hoje);
    if (chave.substring(0, 6) === mes) fn(R.mes);
  }
  function forma(f) { f = String(f || ''); return FORMAS_CAIXA.indexOf(f) >= 0 ? f : (f ? 'Outros' : 'Pix'); }
  function addForma(o, f, v) { f = forma(f); o.porForma[f] = (o.porForma[f] || 0) + v; }

  // entradas de fiado por venda (para saber quanto ficou na conta)
  const fiadoLinhas = lerFiado_();
  const entradaPorVenda = {};
  fiadoLinhas.forEach(function (l) {
    if (l.tipo === F_PAGTO && l.idVenda) entradaPorVenda[l.idVenda] = (entradaPorVenda[l.idVenda] || 0) + l.valor;
  });

  vendas.forEach(function (r) {
    if (!r[0]) return;
    const id = String(r[0]);
    const total = Number(r[6]) || 0, estornado = Number(r[11]) || 0;
    const liquido = Math.max(0, total - estornado);
    const qtd = (Number(r[3]) || 0) - separar_(r[10]).length;
    const pagto = String(r[7] || '');
    const ehFiado = pagto.indexOf('Fiado') === 0;
    const integral = String(r[9] || '') === V_ESTORNADA;
    if (pagto === 'Brinde') {
      somar(diaChave_(r[1]), function (o) {
        const n = Math.max(0, qtd);
        o.brindes += n;
        if (n) o.brindeValor += (Number(r[4]) || 0) * n / Math.max(1, Number(r[3]) || 1);
      });
      return;
    }
    somar(diaChave_(r[1]), function (o) {
      o.vendido += liquido;
      o.pecas += Math.max(0, qtd);
      if (!integral) o.vendas++;
      if (ehFiado) o.fiadoVendido += Math.max(0, liquido - (entradaPorVenda[id] || 0));
      else { o.aVista += total; partesPagto_(pagto, total).forEach(function (p) { addForma(o, p.forma, p.valor); }); }   // estornos entram como devolução no dia em que acontecem
    });
  });

  fiadoLinhas.forEach(function (l) {
    if (l.tipo !== F_PAGTO) return;
    somar(l.data ? Utilities.formatDate(l.data, FUSO, 'yyyyMMdd') : '', function (o) {
      o.recebidoFiado += l.valor; addForma(o, l.forma, l.valor);
    });
  });

  const sh = ss_().getSheetByName(ABA_ESTORNOS);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, CAB_ESTORNOS.length).getValues().forEach(function (r) {
      const dev = Number(r[6]) || 0;
      if (!r[0] || !dev) return;
      somar(diaChave_(r[1]), function (o) { o.devolvido += dev; addForma(o, r[7], -dev); });
    });
  }

  ['hoje', 'mes'].forEach(function (k) {
    const o = R[k];
    o.caixa = o.aVista + o.recebidoFiado - o.devolvido;
    ['vendido', 'aVista', 'fiadoVendido', 'recebidoFiado', 'devolvido', 'caixa', 'brindeValor'].forEach(function (x) { o[x] = round2_(o[x]); });
    Object.keys(o.porForma).forEach(function (f) { o.porForma[f] = round2_(o.porForma[f]); });
  });
  return R;
}

/* ------------------------------------------------------------------ */
/* Histórico de vendas e estorno                                       */
/* ------------------------------------------------------------------ */

function mapaPecas_() {
  const mapa = {};
  ss_().getSheetByName(ABA_PECAS).getDataRange().getValues().slice(1).forEach(function (p) {
    if (p[0]) mapa[String(p[0])] = { n: String(p[1] || ''), idVenda: String(p[7] || ''), v: Number(p[8]) || 0, preco: Number(p[2]) || 0 };
  });
  return mapa;
}

function vendaObj_(r, mapa) {
  const id = String(r[0]);
  const estornadas = separar_(r[10]);
  const itens = separar_(r[2]).map(function (c) {
    const m = mapa[c] || { n: '', idVenda: '', v: 0, preco: 0 };
    const est = estornadas.indexOf(c) >= 0;
    return { c: c, n: m.n, v: (!est && m.idVenda === id) ? m.v : 0, preco: m.preco, estornada: est };
  });
  return {
    id: id, data: fmtData_(r[1]), dia: diaChave_(r[1]),
    qtd: Number(r[3]) || 0, subtotal: Number(r[4]) || 0, desconto: Number(r[5]) || 0, total: Number(r[6]) || 0,
    estornado: Number(r[11]) || 0, liquido: round2_((Number(r[6]) || 0) - (Number(r[11]) || 0)),
    pagamento: String(r[7] || ''), cliente: String(r[8] || ''), status: String(r[9] || ''),
    fiado: String(r[7] || '').indexOf('Fiado') === 0, brinde: String(r[7] || '') === 'Brinde', itens: itens, por: String(r[12] || ''),
    promo: String(r[13] || '')
  };
}

function linhasVendas_() {
  const sh = ss_().getSheetByName(ABA_VENDAS);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  return sh.getRange(2, 1, ultima - 1, CAB_VENDAS.length).getValues().filter(function (r) { return r[0]; });
}

/** Lista as vendas mais recentes (de "inicio" em diante, contando do fim). */
function listarVendas(inicio, limite) {
  inicio = Math.max(0, Math.floor(Number(inicio) || 0));
  limite = Math.min(200, Math.max(1, Math.floor(Number(limite) || 40)));
  const linhas = linhasVendas_().reverse();
  const mapa = mapaPecas_();
  return {
    total: linhas.length,
    vendas: linhas.slice(inicio, inicio + limite).map(function (r) { return vendaObj_(r, mapa); })
  };
}

/** Diário: tudo o que aconteceu num dia (fechamento do caixa). */
function diarioVendas(dataIso) {
  const m = String(dataIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dia = m ? m[1] + m[2] + m[3] : Utilities.formatDate(new Date(), FUSO, 'yyyyMMdd');
  const todas = linhasVendas_();
  const mapa = mapaPecas_();
  const resumo = resumoCaixa_(todas, dia, dia.substring(0, 6)).hoje;
  const chave = function (d) { return d ? Utilities.formatDate(d, FUSO, 'yyyyMMdd') : ''; };
  const hora = function (d) { return d ? Utilities.formatDate(d, FUSO, 'HH:mm') : ''; };

  const fiado = lerFiado_().filter(function (l) { return chave(l.data) === dia; });
  const recebimentos = fiado.filter(function (l) { return l.tipo === F_PAGTO; })
    .map(function (l) { return { hora: hora(l.data), cliente: l.cliente, valor: l.valor, forma: l.forma || 'Pix', entrada: l.obs === 'Entrada' }; });
  const descontos = fiado.filter(function (l) { return l.tipo === F_DESCONTO; })
    .map(function (l) { return { hora: hora(l.data), cliente: l.cliente, valor: l.valor }; });

  const estornos = [];
  const shE = ss_().getSheetByName(ABA_ESTORNOS);
  if (shE && shE.getLastRow() > 1) {
    shE.getRange(2, 1, shE.getLastRow() - 1, CAB_ESTORNOS.length).getValues().forEach(function (r) {
      if (!r[0] || diaChave_(r[1]) !== dia) return;
      estornos.push({
        hora: hora(paraData_(r[1])), pecas: separar_(r[3]).map(function (c) { return (mapa[c] && mapa[c].n) || c; }),
        valor: Number(r[4]) || 0, abatido: Number(r[5]) || 0, devolvido: Number(r[6]) || 0, forma: String(r[7] || ''), cliente: String(r[8] || '')
      });
    });
  }

  return {
    iso: dia.substring(0, 4) + '-' + dia.substring(4, 6) + '-' + dia.substring(6, 8),
    data: dia.substring(6, 8) + '/' + dia.substring(4, 6) + '/' + dia.substring(0, 4),
    resumo: resumo,
    vendas: todas.filter(function (r) { return diaChave_(r[1]) === dia; }).reverse().map(function (r) { return vendaObj_(r, mapa); }),
    recebimentos: recebimentos, descontos: descontos, estornos: estornos
  };
}

/**
 * Estorna peças de uma venda (todas ou só algumas).
 * As peças voltam para o estoque. Se a venda foi no fiado, o valor sai da conta da cliente;
 * se ela já tinha pago, o que passar do saldo é devolvido em dinheiro.
 */
function estornarVenda(idVenda, codigos, formaDevolucao, motivo) {
  idVenda = String(idVenda || '');
  const lista = [...new Set((codigos || []).map(normalizar_))];
  if (!lista.length) throw new Error('Escolha as peças que voltaram.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const shV = ss_().getSheetByName(ABA_VENDAS);
    const ultima = shV.getLastRow();
    const achou = ultima > 1 ? shV.getRange(2, 1, ultima - 1, 1).createTextFinder(idVenda).matchEntireCell(true).findNext() : null;
    if (!achou) throw new Error('Venda não encontrada.');
    const lv = achou.getRow();
    const r = shV.getRange(lv, 1, 1, CAB_VENDAS.length).getValues()[0];
    const pecasVenda = separar_(r[2]), jaEstornadas = separar_(r[10]);
    const fora = lista.filter(function (c) { return pecasVenda.indexOf(c) < 0; });
    if (fora.length) throw new Error('Não é desta venda: ' + fora.join(', '));
    const repetidas = lista.filter(function (c) { return jaEstornadas.indexOf(c) >= 0; });
    if (repetidas.length) throw new Error('Já estornada: ' + repetidas.join(', '));

    const sh = ss_().getSheetByName(ABA_PECAS);
    const agora = new Date();
    let valor = 0;
    lista.forEach(function (c) {
      const linha = linhaDoCodigo_(sh, c);
      if (!linha) return;
      const p = pecaDaLinha_(sh, linha);
      if (p.idVenda === idVenda) {
        valor += p.valorVendido;
        sh.getRange(linha, 4).setValue(STATUS_ESTOQUE);
        sh.getRange(linha, 6, 1, 4).setValues([[agora, '', '', '']]);
      }
    });
    valor = round2_(valor);

    const todas = juntar_(jaEstornadas, lista);
    const totalEstornado = round2_((Number(r[11]) || 0) + valor);
    shV.getRange(lv, 10, 1, 3).setValues([[todas.length >= pecasVenda.length ? V_ESTORNADA : V_PARCIAL, todas.join(', '), totalEstornado]]);

    const cliente = String(r[8] || '');
    const ehFiado = String(r[7] || '').indexOf('Fiado') === 0;
    let abatido = 0, devolvido = valor;
    const forma0 = partesPagto_(r[7], 0)[0].forma;
    let forma = String(formaDevolucao || '') || (FORMAS_CAIXA.indexOf(forma0) >= 0 ? forma0 : 'Dinheiro');
    if (ehFiado && cliente) {
      const conta = contaFiado_(cliente);
      abatido = round2_(Math.min(valor, Math.max(0, conta ? conta.saldo : 0)));
      devolvido = round2_(valor - abatido);
      if (abatido > 0) {
        lancarFiado_(ss_().getSheetByName(ABA_FIADO), agora, conta.cliente, conta.whats, F_ESTORNO, abatido, null, '', idVenda,
          'Devolução de ' + lista.join(', '));
      }
      if (!formaDevolucao) forma = 'Dinheiro';
    }

    const shE = ss_().getSheetByName(ABA_ESTORNOS);
    shE.appendRow(['E' + Utilities.formatDate(agora, FUSO, 'yyyyMMddHHmmss'), agora, idVenda, lista.join(', '), valor, abatido, devolvido,
      devolvido > 0 ? forma : '', cliente, String(motivo || ''), SESSAO ? SESSAO.nome : '']);
    shE.getRange(shE.getLastRow(), 2).setNumberFormat('dd/MM/yyyy HH:mm').setValue(agora);

    return { id: idVenda, pecas: lista, valor: valor, abatidoFiado: abatido, devolvido: devolvido, forma: devolvido > 0 ? forma : '',
      cliente: cliente, integral: todas.length >= pecasVenda.length };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Condicional (peças que a cliente leva para experimentar em casa)    */
/* ------------------------------------------------------------------ */

function separar_(t) { return String(t || '').split(',').map(function (x) { return x.trim(); }).filter(String); }
function juntar_(a, b) { return separar_(Array.isArray(a) ? a.join(',') : a).concat(b).filter(function (x, i, arr) { return arr.indexOf(x) === i; }); }
function soDigitos_(t) { return String(t || '').replace(/\D/g, ''); }

function linhaCond_(r, linha, sh) {
  const pecas = separar_(r[5]), devolvidas = separar_(r[6]), vendidas = separar_(r[7]);
  const aberto = paraData_(r[3]);
  return {
    sh: sh, linha: linha,
    id: String(r[0]), cliente: String(r[1] || ''), whats: soDigitos_(r[2]),
    abertoEm: aberto, status: String(r[4] || ''),
    pecas: pecas, devolvidas: devolvidas, vendidas: vendidas,
    pendentes: pecas.filter(function (c) { return devolvidas.indexOf(c) < 0 && vendidas.indexOf(c) < 0; }),
    idVenda: String(r[9] || '')
  };
}

function acharCond_(id) {
  if (!id) return null;
  const sh = ss_().getSheetByName(ABA_COND);
  const ultima = sh.getLastRow();
  if (ultima < 2) return null;
  const achou = sh.getRange(2, 1, ultima - 1, 1).createTextFinder(String(id)).matchEntireCell(true).findNext();
  if (!achou) return null;
  const linha = achou.getRow();
  return linhaCond_(sh.getRange(linha, 1, 1, CAB_COND.length).getValues()[0], linha, sh);
}

function fecharSeConcluido_(sh, linha) {
  const k = linhaCond_(sh.getRange(linha, 1, 1, CAB_COND.length).getValues()[0], linha, sh);
  if (k.status === COND_ABERTO && !k.pendentes.length) {
    sh.getRange(linha, 5).setValue(COND_FECHADO);
    sh.getRange(linha, 9).setNumberFormat('dd/MM/yyyy HH:mm').setValue(new Date());
    return true;
  }
  return false;
}

function abrirCondicional(cliente, whats, codigos) {
  cliente = String(cliente || '').trim();
  whats = soDigitos_(whats);
  if (!cliente) throw new Error('Informe o nome da cliente.');
  if (whats.length < 10) throw new Error('Informe o WhatsApp com DDD.');
  if (!Array.isArray(codigos) || !codigos.length) throw new Error('Nenhuma peça no condicional.');
  const lista = [...new Set(codigos.map(normalizar_))];
  lista.forEach(validarCodigo_);

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName(ABA_PECAS);
    const linhas = lista.map(function (c) {
      const linha = linhaDoCodigo_(sh, c);
      if (!linha) throw new Error('A peça ' + c + ' ainda não foi precificada.');
      const p = pecaDaLinha_(sh, linha);
      if (p.status === STATUS_VENDIDA) throw new Error('A peça ' + c + ' já foi vendida.');
      if (p.status === STATUS_COND) {
        const k = acharCond_(p.condicional);
        throw new Error('A peça ' + c + ' já está em condicional' + (k ? ' com ' + k.cliente : '') + '.');
      }
      return linha;
    });
    const agora = new Date();
    const id = 'C' + Utilities.formatDate(agora, FUSO, 'yyyyMMddHHmmss');
    linhas.forEach(function (linha) {
      sh.getRange(linha, 4).setValue(STATUS_COND);
      sh.getRange(linha, 6).setValue(agora);
      sh.getRange(linha, 11).setValue(id);
    });
    const k = ss_().getSheetByName(ABA_COND);
    k.appendRow([id, cliente, whats, agora, COND_ABERTO, lista.join(', '), '', '', '', '']);
    upsertCliente_(cliente, whats);
    k.getRange(k.getLastRow(), 4).setNumberFormat('dd/MM/yyyy HH:mm').setValue(agora);
    return { id: id, cliente: cliente, whats: whats, qtd: lista.length };
  } finally {
    lock.releaseLock();
  }
}

function listarCondicionais() {
  const sh = ss_().getSheetByName(ABA_COND);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  const pecasSh = ss_().getSheetByName(ABA_PECAS).getDataRange().getValues().slice(1);
  const mapa = {};
  pecasSh.forEach(function (r) { if (r[0]) mapa[String(r[0])] = { n: String(r[1] || ''), p: Number(r[2]) || 0 }; });
  const agora = Date.now();

  return sh.getRange(2, 1, ultima - 1, CAB_COND.length).getValues()
    .map(function (r, i) { return linhaCond_(r, i + 2, sh); })
    .filter(function (k) { return k.id && k.status === COND_ABERTO && k.pendentes.length; })
    .map(function (k) {
      const itens = k.pendentes.map(function (c) { const m = mapa[c] || { n: '', p: 0 }; return { c: c, n: m.n, p: m.p }; });
      const dias = k.abertoEm ? Math.floor((agora - k.abertoEm.getTime()) / 86400000) : 0;
      return {
        id: k.id, cliente: k.cliente, whats: k.whats,
        abertoEm: fmtData_(k.abertoEm), dias: dias, atrasado: dias >= DIAS_AVISO,
        itens: itens, valor: round2_(itens.reduce(function (s, x) { return s + x.p; }, 0)),
        devolvidas: k.devolvidas.length, vendidas: k.vendidas.length
      };
    })
    .sort(function (a, b) { return b.dias - a.dias; });
}

function devolverCondicional(id, codigos) {
  const lista = [...new Set((codigos || []).map(normalizar_))];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const k = acharCond_(id);
    if (!k) throw new Error('Condicional não encontrado.');
    if (k.status !== COND_ABERTO) throw new Error('Este condicional já foi encerrado.');
    const fora = lista.filter(function (c) { return k.pendentes.indexOf(c) < 0; });
    if (fora.length) throw new Error('Não é deste condicional: ' + fora.join(', '));

    const sh = ss_().getSheetByName(ABA_PECAS);
    const agora = new Date();
    lista.forEach(function (c) {
      const linha = linhaDoCodigo_(sh, c);
      if (!linha) return;
      sh.getRange(linha, 4).setValue(STATUS_ESTOQUE);
      sh.getRange(linha, 6).setValue(agora);
      sh.getRange(linha, 11).setValue('');
    });
    if (lista.length) k.sh.getRange(k.linha, 7).setValue(juntar_(k.devolvidas, lista).join(', '));
    const fechado = fecharSeConcluido_(k.sh, k.linha);
    const restantes = k.pendentes.filter(function (c) { return lista.indexOf(c) < 0; });
    return { devolvidas: lista.length, restantes: restantes, fechado: fechado };
  } finally {
    lock.releaseLock();
  }
}

function contarAtrasados_() {
  const sh = ss_().getSheetByName(ABA_COND);
  const ultima = sh.getLastRow();
  if (ultima < 2) return 0;
  const agora = Date.now();
  return sh.getRange(2, 1, ultima - 1, CAB_COND.length).getValues().filter(function (r) {
    const k = linhaCond_(r, 0, sh);
    return k.status === COND_ABERTO && k.pendentes.length && k.abertoEm && (agora - k.abertoEm.getTime()) >= DIAS_AVISO * 86400000;
  }).length;
}

/* ------------------------------------------------------------------ */
/* Fiado (conta da cliente na loja)                                    */
/* ------------------------------------------------------------------ */

function nomeCliente_(n) { return String(n || '').trim().replace(/\s+/g, ' '); }
function chaveCliente_(n) { return nomeCliente_(n).toLowerCase(); }

/** Data combinada vinda do app ("2026-11-15") ou da planilha. Guarda ao meio-dia de São Paulo. */
function dataCombinada_(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T12:00:00-03:00');
  return paraData_(v);
}

function lancarFiado_(sh, data, cliente, whats, tipo, valor, venc, forma, idVenda, obs) {
  const id = 'F' + Utilities.formatDate(data, FUSO, 'yyyyMMddHHmmss') + '-' + (sh.getLastRow() + 1);
  sh.appendRow([id, data, cliente, whats, tipo, valor, venc || '', forma || '', idVenda || '', obs || '']);
  const l = sh.getLastRow();
  sh.getRange(l, 2).setNumberFormat('dd/MM/yyyy HH:mm').setValue(data);
  if (venc) sh.getRange(l, 7).setNumberFormat('dd/MM/yyyy').setValue(venc);
}

function lerFiado_() {
  const sh = ss_().getSheetByName(ABA_FIADO);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  return sh.getRange(2, 1, ultima - 1, CAB_FIADO.length).getValues()
    .filter(function (r) { return r[0] && r[2]; })
    .map(function (r) {
      return {
        id: String(r[0]), data: paraData_(r[1]), cliente: nomeCliente_(r[2]), chave: chaveCliente_(r[2]),
        whats: soDigitos_(r[3]), tipo: String(r[4] || ''), valor: Number(r[5]) || 0,
        venc: paraData_(r[6]), forma: String(r[7] || ''), idVenda: String(r[8] || ''), obs: String(r[9] || '')
      };
    });
}

/** Junta os lançamentos por cliente e calcula saldo e data combinada em aberto. */
function contasFiado_(linhas) {
  linhas = linhas || lerFiado_();
  const hoje = Utilities.formatDate(new Date(), FUSO, 'yyyyMMdd');
  const mapa = {};
  linhas.forEach(function (l) {
    const c = mapa[l.chave] || (mapa[l.chave] = { cliente: l.cliente, whats: '', linhas: [] });
    c.cliente = l.cliente;
    if (l.whats) c.whats = l.whats;
    c.linhas.push(l);
  });
  return Object.keys(mapa).map(function (k) {
    const c = mapa[k];
    c.linhas.sort(function (a, b) { return (a.data ? a.data.getTime() : 0) - (b.data ? b.data.getTime() : 0); });
    const dividas = c.linhas.filter(function (l) { return l.tipo === F_COMPRA || l.tipo === F_INICIAL; });
    const pagos = c.linhas.filter(function (l) { return l.tipo === F_PAGTO; });
    const abatimentos = c.linhas.filter(function (l) { return l.tipo === F_PAGTO || l.tipo === F_ESTORNO || l.tipo === F_DESCONTO; });
    const totalDivida = dividas.reduce(function (s, l) { return s + l.valor; }, 0);
    const totalPago = abatimentos.reduce(function (s, l) { return s + l.valor; }, 0);
    const saldo = round2_(totalDivida - totalPago);

    // Os pagamentos quitam primeiro as compras mais antigas
    let resto = totalPago, aberta = null;
    for (let i = 0; i < dividas.length; i++) {
      if (resto >= dividas[i].valor - 0.005) { resto -= dividas[i].valor; continue; }
      aberta = dividas[i]; break;
    }
    let venc = aberta ? aberta.venc : null;
    if (aberta) {   // uma "nova data" combinada depois dessa compra vale mais
      c.linhas.forEach(function (l) {
        if (l.tipo === F_DATA && l.venc && l.data && aberta.data && l.data.getTime() >= aberta.data.getTime()) venc = l.venc;
      });
    }
    const vencChave = venc ? Utilities.formatDate(venc, FUSO, 'yyyyMMdd') : '';
    const ultCompra = dividas.length ? dividas[dividas.length - 1].data : null;
    const ultPagto = pagos.length ? pagos[pagos.length - 1].data : null;
    return {
      cliente: c.cliente, whats: c.whats, saldo: saldo, linhas: c.linhas,
      venc: venc, vencido: saldo > 0.005 && !!vencChave && vencChave < hoje,
      diasAtraso: (saldo > 0.005 && venc) ? Math.max(0, Math.floor((Date.now() - venc.getTime()) / 86400000)) : 0,
      ultimaCompra: ultCompra, ultimoPagamento: ultPagto
    };
  });
}

function contaFiado_(cliente) {
  const k = chaveCliente_(cliente);
  return contasFiado_().filter(function (c) { return chaveCliente_(c.cliente) === k; })[0] || null;
}

function listarFiado() {
  return contasFiado_()
    .filter(function (c) { return c.saldo > 0.005; })
    .map(function (c) {
      return {
        cliente: c.cliente, whats: c.whats, saldo: c.saldo,
        venc: c.venc ? Utilities.formatDate(c.venc, FUSO, 'dd/MM/yyyy') : '',
        vencIso: c.venc ? Utilities.formatDate(c.venc, FUSO, 'yyyy-MM-dd') : '',
        vencido: c.vencido, diasAtraso: c.diasAtraso,
        ultimaCompra: c.ultimaCompra ? Utilities.formatDate(c.ultimaCompra, FUSO, 'dd/MM/yyyy') : '',
        ultimoPagamento: c.ultimoPagamento ? Utilities.formatDate(c.ultimoPagamento, FUSO, 'dd/MM/yyyy') : ''
      };
    })
    .sort(function (a, b) {
      if (a.vencido !== b.vencido) return a.vencido ? -1 : 1;
      if (a.vencido) return b.diasAtraso - a.diasAtraso;
      return (a.vencIso || '9') < (b.vencIso || '9') ? -1 : 1;
    });
}

function extratoFiado(cliente) {
  const c = contaFiado_(cliente);
  if (!c) throw new Error('Cliente não encontrada no fiado.');
  return {
    cliente: c.cliente, whats: c.whats, saldo: c.saldo, vencido: c.vencido, diasAtraso: c.diasAtraso,
    venc: c.venc ? Utilities.formatDate(c.venc, FUSO, 'dd/MM/yyyy') : '',
    vencIso: c.venc ? Utilities.formatDate(c.venc, FUSO, 'yyyy-MM-dd') : '',
    linhas: c.linhas.slice().reverse().map(function (l) {
      return {
        data: l.data ? Utilities.formatDate(l.data, FUSO, 'dd/MM/yyyy') : '', tipo: l.tipo, valor: l.valor,
        venc: l.venc ? Utilities.formatDate(l.venc, FUSO, 'dd/MM/yyyy') : '', forma: l.forma, obs: l.obs
      };
    })
  };
}

function receberFiado(cliente, valor, forma, novaData, desconto) {
  valor = round2_(Number(valor) || 0);
  desconto = round2_(Number(desconto) || 0);
  if (valor < 0 || desconto < 0) throw new Error('Valor inválido.');
  if (!(valor > 0) && !(desconto > 0)) throw new Error('Informe o valor recebido.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const c = contaFiado_(cliente);
    if (!c || c.saldo <= 0.005) throw new Error('Esta cliente não tem saldo em aberto.');
    if (valor + desconto > c.saldo + 0.005) throw new Error('O valor com o desconto passa do saldo (' + c.saldo.toFixed(2).replace('.', ',') + ').');
    const sh = ss_().getSheetByName(ABA_FIADO);
    const agora = new Date();
    if (desconto > 0) lancarFiado_(sh, agora, c.cliente, c.whats, F_DESCONTO, desconto, null, '', '', 'Desconto no pagamento');
    if (valor > 0) lancarFiado_(sh, new Date(agora.getTime() + 1000), c.cliente, c.whats, F_PAGTO, valor, null, String(forma || 'Pix'), '', '');
    const venc = dataCombinada_(novaData);
    const saldo = round2_(c.saldo - valor - desconto);
    if (venc && saldo > 0.005) lancarFiado_(sh, new Date(agora.getTime() + 2000), c.cliente, c.whats, F_DATA, 0, venc, '', '', 'Nova data combinada');
    return { cliente: c.cliente, whats: c.whats, recebido: valor, desconto: desconto, saldo: saldo };
  } finally {
    lock.releaseLock();
  }
}

function novaDataFiado(cliente, novaData) {
  const venc = dataCombinada_(novaData);
  if (!venc) throw new Error('Escolha a nova data.');
  const c = contaFiado_(cliente);
  if (!c || c.saldo <= 0.005) throw new Error('Esta cliente não tem saldo em aberto.');
  lancarFiado_(ss_().getSheetByName(ABA_FIADO), new Date(), c.cliente, c.whats, F_DATA, 0, venc, '', '', 'Nova data combinada');
  return true;
}

function saldoInicialFiado(cliente, whats, valor, venc, obs) {
  cliente = nomeCliente_(cliente);
  whats = soDigitos_(whats);
  valor = round2_(Number(valor));
  venc = dataCombinada_(venc);
  if (!cliente) throw new Error('Informe o nome da cliente.');
  if (whats.length < 10) throw new Error('Informe o WhatsApp com DDD.');
  if (!(valor > 0)) throw new Error('Informe o valor que ela deve.');
  if (!venc) throw new Error('Informe a data combinada.');
  lancarFiado_(ss_().getSheetByName(ABA_FIADO), new Date(), cliente, whats, F_INICIAL, valor, venc, '', '', String(obs || 'Saldo anterior (caderno)'));
  upsertCliente_(cliente, whats);
  return { cliente: cliente };
}

function resumoFiado_(mes) {
  const linhas = lerFiado_();
  let recebidoMes = 0;
  linhas.forEach(function (l) {
    if (l.tipo === F_PAGTO && l.data && Utilities.formatDate(l.data, FUSO, 'yyyyMM') === mes) recebidoMes += l.valor;
  });
  const contas = contasFiado_(linhas).filter(function (c) { return c.saldo > 0.005; });
  return {
    aReceber: round2_(contas.reduce(function (s, c) { return s + c.saldo; }, 0)),
    clientes: contas.length,
    vencidas: contas.filter(function (c) { return c.vencido; }).length,
    recebidoMes: round2_(recebidoMes)
  };
}
/* ------------------------------------------------------------------ */
/* Cadastro de clientes                                                */
/* ------------------------------------------------------------------ */

/** Aniversário guardado como "dd/MM" (sem ano). */
function aniv_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, FUSO, 'dd/MM');
  const m = String(v).match(/^(\d{1,2})\/(\d{1,2})/);
  if (!m) return '';
  const d = Number(m[1]), mes = Number(m[2]);
  if (!(d >= 1 && d <= 31 && mes >= 1 && mes <= 12)) return '';
  return ('0' + d).slice(-2) + '/' + ('0' + mes).slice(-2);
}

function lerClientes_() {
  const sh = ss_().getSheetByName(ABA_CLIENTES);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  return sh.getRange(2, 1, ultima - 1, CAB_CLIENTES.length).getValues()
    .map(function (r, i) {
      return { linha: i + 2, nome: nomeCliente_(r[0]), chave: chaveCliente_(r[0]), whats: soDigitos_(r[1]), aniversario: aniv_(r[2]) };
    })
    .filter(function (c) { return c.nome; });
}

function gravarCliente_(sh, linha, nome, whats, aniversario, nova) {
  const agora = new Date();
  sh.getRange(linha, 1).setValue(nome);
  sh.getRange(linha, 2, 1, 2).setNumberFormat('@').setValues([[whats || '', aniversario || '']]);
  if (nova) sh.getRange(linha, 4).setNumberFormat('dd/MM/yyyy HH:mm').setValue(agora);
  sh.getRange(linha, 5).setNumberFormat('dd/MM/yyyy HH:mm').setValue(agora);
}

/** Cadastra a cliente se ainda não existir; completa o WhatsApp se estiver faltando. */
function upsertCliente_(nome, whats) {
  nome = nomeCliente_(nome);
  whats = soDigitos_(whats);
  if (!nome) return;
  const sh = ss_().getSheetByName(ABA_CLIENTES);
  const k = chaveCliente_(nome);
  const c = lerClientes_().filter(function (x) { return x.chave === k; })[0];
  if (!c) { gravarCliente_(sh, sh.getLastRow() + 1, nome, whats, '', true); return; }
  if (whats && whats !== c.whats) gravarCliente_(sh, c.linha, c.nome, whats, c.aniversario, false);
}

/** Traz para o cadastro quem já aparece em fiado, condicional ou vendas. */
function sincronizarClientes_() {
  const existentes = {};
  lerClientes_().forEach(function (c) { existentes[c.chave] = true; });
  const novos = {};
  function ver(nome, whats) {
    nome = nomeCliente_(nome);
    const k = chaveCliente_(nome);
    if (!nome || existentes[k]) return;
    if (!novos[k]) novos[k] = { nome: nome, whats: '' };
    if (soDigitos_(whats)) novos[k].whats = soDigitos_(whats);
  }
  lerFiado_().forEach(function (l) { ver(l.cliente, l.whats); });
  const shC = ss_().getSheetByName(ABA_COND);
  if (shC.getLastRow() > 1) shC.getRange(2, 2, shC.getLastRow() - 1, 2).getValues().forEach(function (r) { ver(r[0], r[1]); });
  linhasVendas_().forEach(function (r) { ver(r[8], ''); });
  const sh = ss_().getSheetByName(ABA_CLIENTES);
  Object.keys(novos).forEach(function (k) { gravarCliente_(sh, sh.getLastRow() + 1, novos[k].nome, novos[k].whats, '', true); });
}

function listarClientes() {
  sincronizarClientes_();
  const stats = {};
  linhasVendas_().forEach(function (r) {
    const k = chaveCliente_(r[8]);
    if (!k) return;
    const s = stats[k] || (stats[k] = { total: 0, compras: 0, ultima: null });
    const liquido = (Number(r[6]) || 0) - (Number(r[11]) || 0);
    s.total += liquido;
    if (String(r[9] || '') !== V_ESTORNADA) s.compras++;
    const d = paraData_(r[1]);
    if (d && (!s.ultima || d.getTime() > s.ultima.getTime())) s.ultima = d;
  });
  const saldos = {};
  contasFiado_().forEach(function (c) { saldos[chaveCliente_(c.cliente)] = c.saldo; });
  const anivUsos = usosAniversario_();

  return lerClientes_().map(function (c) {
    const s = stats[c.chave] || { total: 0, compras: 0, ultima: null };
    return {
      nome: c.nome, whats: c.whats, aniversario: c.aniversario,
      total: round2_(s.total), compras: s.compras,
      ultima: s.ultima ? Utilities.formatDate(s.ultima, FUSO, 'dd/MM/yyyy') : '',
      fiado: round2_(Math.max(0, saldos[c.chave] || 0)),
      anivUsado: anivUsos[c.chave] || ''
    };
  }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
}

/** Troca o nome/WhatsApp da cliente também nas outras abas, para o histórico não se perder. */
function propagarCliente_(aba, colNome, colWhats, chaveAntiga, nomeNovo, whatsNovo) {
  const sh = ss_().getSheetByName(aba);
  const ultima = sh.getLastRow();
  if (ultima < 2) return;
  const nomes = sh.getRange(2, colNome, ultima - 1, 1).getValues();
  nomes.forEach(function (r, i) {
    if (chaveCliente_(r[0]) !== chaveAntiga) return;
    if (nomeCliente_(r[0]) !== nomeNovo) sh.getRange(i + 2, colNome).setValue(nomeNovo);
    if (colWhats && whatsNovo) sh.getRange(i + 2, colWhats).setNumberFormat('@').setValue(whatsNovo);
  });
}

function salvarCliente(original, nome, whats, aniversario) {
  nome = nomeCliente_(nome);
  whats = soDigitos_(whats);
  const anivTxt = String(aniversario || '').trim();
  const aniv = aniv_(anivTxt);
  if (!nome) throw new Error('Informe o nome da cliente.');
  if (whats && whats.length < 10) throw new Error('WhatsApp incompleto. Informe com DDD.');
  if (anivTxt && !aniv) throw new Error('Aniversário inválido. Use dia e mês.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ss_().getSheetByName(ABA_CLIENTES);
    const todos = lerClientes_();
    const kNovo = chaveCliente_(nome), kAntigo = chaveCliente_(original);
    const atual = kAntigo ? todos.filter(function (c) { return c.chave === kAntigo; })[0] : null;
    const outro = todos.filter(function (c) { return c.chave === kNovo; })[0];
    if (outro && (!atual || outro.linha !== atual.linha)) throw new Error('Já existe uma cliente com esse nome.');

    if (atual) {
      gravarCliente_(sh, atual.linha, nome, whats, aniv, false);
      propagarCliente_(ABA_FIADO, 3, 4, kAntigo, nome, whats);
      propagarCliente_(ABA_COND, 2, 3, kAntigo, nome, whats);
      propagarCliente_(ABA_VENDAS, 9, 0, kAntigo, nome, '');
      propagarCliente_(ABA_ESTORNOS, 9, 0, kAntigo, nome, '');
    } else {
      gravarCliente_(sh, sh.getLastRow() + 1, nome, whats, aniv, true);
    }
    return { nome: nome, whats: whats, aniversario: aniv };
  } finally {
    lock.releaseLock();
  }
}

/** Ficha da cliente: dados, totais e todas as compras. */
function historicoCliente(nome) {
  const k = chaveCliente_(nome);
  if (!k) throw new Error('Cliente não informada.');
  const c = lerClientes_().filter(function (x) { return x.chave === k; })[0] || { nome: nomeCliente_(nome), whats: '', aniversario: '' };
  const mapa = mapaPecas_();
  const vendas = linhasVendas_().filter(function (r) { return chaveCliente_(r[8]) === k; }).reverse()
    .map(function (r) { return vendaObj_(r, mapa); });
  const validas = vendas.filter(function (v) { return v.status !== V_ESTORNADA; });
  const conta = contaFiado_(c.nome);

  let condPecas = 0;
  const shC = ss_().getSheetByName(ABA_COND);
  if (shC.getLastRow() > 1) {
    shC.getRange(2, 1, shC.getLastRow() - 1, CAB_COND.length).getValues().forEach(function (r) {
      const x = linhaCond_(r, 0, shC);
      if (x.status === COND_ABERTO && chaveCliente_(x.cliente) === k) condPecas += x.pendentes.length;
    });
  }

  return {
    nome: c.nome, whats: c.whats || (conta ? conta.whats : ''), aniversario: c.aniversario,
    total: round2_(vendas.reduce(function (s, v) { return s + v.liquido; }, 0)),
    compras: validas.length,
    pecas: vendas.reduce(function (s, v) { return s + v.itens.filter(function (i) { return !i.estornada; }).length; }, 0),
    ultima: validas.length ? validas[0].data.split(' ')[0] : '',
    fiado: conta ? round2_(Math.max(0, conta.saldo)) : 0,
    fiadoVenc: conta && conta.saldo > 0.005 && conta.venc ? Utilities.formatDate(conta.venc, FUSO, 'dd/MM/yyyy') : '',
    fiadoVencido: !!(conta && conta.vencido),
    condPecas: condPecas,
    vendas: vendas
  };
}

/* ------------------------------------------------------------------ */
/* Usuários, senhas e sessões                                          */
/* ------------------------------------------------------------------ */

/** Senha nunca fica gravada: guardamos só uma versão embaralhada (SHA-256 repetido, com sal). */
function hashSenha_(senha, sal) {
  let h = String(sal) + ':' + String(senha);
  for (let i = 0; i < 200; i++) {
    h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8)
      .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  }
  return h;
}

function hojeChave_() { return Utilities.formatDate(new Date(), FUSO, 'yyyyMMdd'); }
function chaveUsuario_(u) { return String(u || '').trim().toLowerCase(); }

function lerUsuarios_() {
  const sh = ss_().getSheetByName(ABA_USUARIOS);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  return sh.getRange(2, 1, ultima - 1, CAB_USUARIOS.length).getValues()
    .map(function (r, i) {
      return {
        linha: i + 2, usuario: String(r[0] || '').trim(), chave: chaveUsuario_(r[0]), nome: String(r[1] || '') || String(r[0] || ''),
        perfil: String(r[2] || '') === PERFIL_ADM ? PERFIL_ADM : PERFIL_OP, ativo: r[3] === true || String(r[3]).toUpperCase() === 'TRUE',
        trocar: r[4] === true || String(r[4]).toUpperCase() === 'TRUE', hash: String(r[5] || ''), sal: String(r[6] || '')
      };
    })
    .filter(function (u) { return u.usuario; });
}
function acharUsuario_(u) {
  const k = chaveUsuario_(u);
  return lerUsuarios_().filter(function (x) { return x.chave === k; })[0] || null;
}
function ehAdm_(u) { return !!(u && u.perfil === PERFIL_ADM); }

/** Sessões ficam nas propriedades do script (não aparecem na planilha) e valem só no dia do login. */
function props_() { return PropertiesService.getScriptProperties(); }
function sessao_(token) {
  token = String(token || '');
  if (!/^[A-Za-z0-9-]{40,}$/.test(token)) return null;
  const raw = props_().getProperty('sess:' + token);
  if (!raw) return null;
  let s;
  try { s = JSON.parse(raw); } catch (e) { return null; }
  if (s.dia !== hojeChave_()) { props_().deleteProperty('sess:' + token); return null; }
  const u = acharUsuario_(s.u);
  if (!u || !u.ativo) { props_().deleteProperty('sess:' + token); return null; }
  return { token: token, usuario: u.usuario, nome: u.nome, perfil: u.perfil, trocar: u.trocar };
}
function limparSessoes_(filtro) {
  const p = props_(), hoje = hojeChave_();
  p.getKeys().forEach(function (k) {
    if (k.indexOf('sess:') !== 0) return;
    let s = null;
    try { s = JSON.parse(p.getProperty(k)); } catch (e) {}
    if (!s || s.dia !== hoje || (filtro && filtro(s))) p.deleteProperty(k);
  });
}

/** Bloqueio contra quem fica tentando adivinhar a senha. */
function tentativas_(chave) { return Number(CacheService.getScriptCache().get(chave) || 0); }
function falhou_(chave) { CacheService.getScriptCache().put(chave, String(tentativas_(chave) + 1), BLOQUEIO_MIN * 60); }

function login(usuario, senha) {
  const k = chaveUsuario_(usuario);
  if (!k || !senha) throw new Error('Informe usuário e senha.');
  const chaveFalha = 'falha:' + k;
  if (tentativas_(chaveFalha) >= MAX_TENTATIVAS || tentativas_('falha:*') >= 30) {
    throw new Error('Muitas tentativas erradas. Espere ' + BLOQUEIO_MIN + ' minutos e tente de novo.');
  }
  const u = acharUsuario_(k);
  if (!u || !u.ativo || hashSenha_(senha, u.sal) !== u.hash) {
    falhou_(chaveFalha); falhou_('falha:*');
    const resta = MAX_TENTATIVAS - tentativas_(chaveFalha);
    throw new Error('Usuário ou senha incorretos.' + (resta > 0 && resta <= 2 ? ' Mais ' + resta + (resta === 1 ? ' tentativa' : ' tentativas') + ' antes do bloqueio.' : ''));
  }
  CacheService.getScriptCache().remove(chaveFalha);
  limparSessoes_();
  const token = Utilities.getUuid() + Utilities.getUuid();
  const dia = hojeChave_();
  props_().setProperty('sess:' + token, JSON.stringify({ u: u.usuario, dia: dia }));
  ss_().getSheetByName(ABA_USUARIOS).getRange(u.linha, 9).setNumberFormat('dd/MM/yyyy HH:mm').setValue(new Date());
  return { token: token, dia: dia, usuario: u.usuario, nome: u.nome, perfil: u.perfil, trocar: u.trocar, versao: VERSAO };
}

function eu() { return { usuario: SESSAO.usuario, nome: SESSAO.nome, perfil: SESSAO.perfil, trocar: SESSAO.trocar, versao: VERSAO }; }

function sair() { props_().deleteProperty('sess:' + SESSAO.token); return true; }

function trocarSenha(atual, nova) {
  nova = String(nova || '');
  if (nova.length < 6) throw new Error('A nova senha precisa ter pelo menos 6 caracteres.');
  if (nova === SENHA_INICIAL) throw new Error('Escolha uma senha diferente da senha inicial.');
  const u = acharUsuario_(SESSAO.usuario);
  if (!u || hashSenha_(atual, u.sal) !== u.hash) throw new Error('A senha atual está errada.');
  if (nova === String(atual)) throw new Error('A nova senha precisa ser diferente da atual.');
  const sal = Utilities.getUuid();
  const sh = ss_().getSheetByName(ABA_USUARIOS);
  sh.getRange(u.linha, 5, 1, 3).setValues([[false, hashSenha_(nova, sal), sal]]);
  // desconecta os outros aparelhos desse usuário
  limparSessoes_(function (s) { return chaveUsuario_(s.u) === u.chave; });
  const dia = hojeChave_();
  props_().setProperty('sess:' + SESSAO.token, JSON.stringify({ u: u.usuario, dia: dia }));
  return true;
}

function exigirAdm_() { if (!ehAdm_(SESSAO)) throw new Error('Só o administrador pode mexer nos usuários.'); }

function listarUsuarios() {
  exigirAdm_();
  return lerUsuarios_().map(function (u) {
    return { usuario: u.usuario, nome: u.nome, perfil: u.perfil, ativo: u.ativo, trocar: u.trocar, voce: u.chave === chaveUsuario_(SESSAO.usuario) };
  });
}

/** Cria um usuário (com a senha inicial 12345) ou altera nome, perfil e ativo de um existente. */
function salvarUsuario(usuario, nome, ativo, novo, perfil) {
  exigirAdm_();
  usuario = String(usuario || '').trim().toLowerCase();
  nome = String(nome || '').trim();
  perfil = perfil === PERFIL_ADM ? PERFIL_ADM : (perfil === PERFIL_OP ? PERFIL_OP : '');
  if (!/^[a-z0-9._-]{2,30}$/.test(usuario)) throw new Error('Usuário inválido: use só letras sem acento, números, ponto ou traço.');
  const sh = ss_().getSheetByName(ABA_USUARIOS);
  const u = acharUsuario_(usuario);
  if (novo) {
    if (u) throw new Error('Já existe esse usuário.');
    const sal = Utilities.getUuid();
    sh.appendRow([usuario, nome || usuario, perfil || PERFIL_OP, true, true, hashSenha_(SENHA_INICIAL, sal), sal, new Date(), '']);
    return { usuario: usuario, senha: SENHA_INICIAL, perfil: perfil || PERFIL_OP };
  }
  if (!u) throw new Error('Usuário não encontrado.');
  const voce = u.chave === chaveUsuario_(SESSAO.usuario);
  if (voce && ativo === false) throw new Error('Você não pode desativar o seu próprio usuário.');
  if (voce && perfil && perfil !== u.perfil) throw new Error('Você não pode mudar o seu próprio perfil.');
  const ficaAtivo = ativo !== false, ficaPerfil = perfil || u.perfil;
  if (u.perfil === PERFIL_ADM && u.ativo && (!ficaAtivo || ficaPerfil !== PERFIL_ADM)) {
    const outrosAdm = lerUsuarios_().filter(function (x) { return x.perfil === PERFIL_ADM && x.ativo && x.chave !== u.chave; });
    if (!outrosAdm.length) throw new Error('Precisa existir pelo menos um administrador ativo.');
  }
  if (nome) sh.getRange(u.linha, 2).setValue(nome);
  sh.getRange(u.linha, 3).setValue(ficaPerfil);
  sh.getRange(u.linha, 4).setValue(ficaAtivo);
  if (!ficaAtivo) limparSessoes_(function (s) { return chaveUsuario_(s.u) === u.chave; });
  return { usuario: u.usuario, perfil: ficaPerfil, ativo: ficaAtivo };
}

/** Volta a senha para 12345 e obriga a trocar no próximo login. */
function resetarSenha(usuario) {
  exigirAdm_();
  const u = acharUsuario_(usuario);
  if (!u) throw new Error('Usuário não encontrado.');
  const sal = Utilities.getUuid();
  ss_().getSheetByName(ABA_USUARIOS).getRange(u.linha, 5, 1, 3).setValues([[true, hashSenha_(SENHA_INICIAL, sal), sal]]);
  limparSessoes_(function (s) { return chaveUsuario_(s.u) === u.chave; });
  return { usuario: u.usuario, senha: SENHA_INICIAL };
}

/* ------------------------------------------------------------------ */
/* Promoções: aniversário (1 vez no mês) e campanhas (Black Friday...) */
/* ------------------------------------------------------------------ */

function mesAtual_() { return Utilities.formatDate(new Date(), FUSO, 'yyyyMM'); }

/** Quem já usou o desconto de aniversário neste mês: { chave da cliente: 'dd/MM' } (venda estornada inteira não conta). */
function usosAniversario_() {
  const mes = mesAtual_(), usos = {};
  linhasVendas_().forEach(function (r) {
    if (String(r[13] || '').indexOf(PROMO_ANIV) !== 0) return;
    if (String(r[9] || '') === V_ESTORNADA) return;
    const d = paraData_(r[1]);
    if (!d || Utilities.formatDate(d, FUSO, 'yyyyMM') !== mes) return;
    usos[chaveCliente_(r[8])] = Utilities.formatDate(d, FUSO, 'dd/MM');
  });
  return usos;
}

function lerPromocoes_() {
  const sh = ss_().getSheetByName(ABA_PROMO);
  const ultima = sh.getLastRow();
  if (ultima < 2) return [];
  return sh.getRange(2, 1, ultima - 1, CAB_PROMO.length).getValues().map(function (r, i) {
    const ini = paraData_(r[2]), fim = paraData_(r[3]);
    return {
      linha: i + 2, nome: String(r[0] || '').trim(), pct: Number(r[1]) || 0,
      ini: ini ? Utilities.formatDate(ini, FUSO, 'yyyyMMdd') : '', fim: fim ? Utilities.formatDate(fim, FUSO, 'yyyyMMdd') : ''
    };
  }).filter(function (p) { return p.nome && p.pct > 0 && p.ini && p.fim; });
}
function promoObj_(p) {
  const br = function (k) { return k.substring(6, 8) + '/' + k.substring(4, 6) + '/' + k.substring(0, 4); };
  const hoje = Utilities.formatDate(new Date(), FUSO, 'yyyyMMdd');
  return { nome: p.nome, pct: p.pct, inicio: br(p.ini), fim: br(p.fim < p.ini ? p.ini : p.fim),
    situacao: hoje < p.ini ? 'agendada' : hoje > p.fim ? 'encerrada' : 'ativa' };
}
function promocoesAtivas_() {
  return lerPromocoes_().map(promoObj_).filter(function (p) { return p.situacao === 'ativa'; });
}
function listarPromocoes() {
  return lerPromocoes_().map(promoObj_).sort(function (a, b) {
    const ordem = { ativa: 0, agendada: 1, encerrada: 2 };
    return ordem[a.situacao] - ordem[b.situacao];
  });
}
function salvarPromocao(nome, pct, inicio, fim) {
  nome = String(nome || '').trim().replace(/\s+/g, ' ');
  pct = round2_(Number(String(pct).replace(',', '.')));
  const ini = paraData_(String(inicio || '') + 'T12:00:00-03:00'), f = paraData_(String(fim || '') + 'T12:00:00-03:00');
  if (!nome) throw new Error('Dê um nome para a promoção.');
  if (nome.toLowerCase().indexOf(PROMO_ANIV.toLowerCase()) === 0) throw new Error('Escolha outro nome: "Aniversário" já é o desconto das aniversariantes.');
  if (!(pct > 0 && pct <= 90)) throw new Error('O desconto deve ficar entre 1% e 90%.');
  if (!ini || !f) throw new Error('Escolha as datas de início e fim.');
  if (f.getTime() < ini.getTime()) throw new Error('A data de fim é antes do início.');
  if (lerPromocoes_().some(function (p) { return p.nome.toLowerCase() === nome.toLowerCase(); }))
    throw new Error('Já existe uma promoção com esse nome.');
  const sh = ss_().getSheetByName(ABA_PROMO);
  sh.appendRow([nome, pct, ini, f, new Date(), SESSAO ? SESSAO.nome : '']);
  return listarPromocoes();
}
function excluirPromocao(nome) {
  const p = lerPromocoes_().filter(function (x) { return x.nome === String(nome || ''); })[0];
  if (!p) throw new Error('Promoção não encontrada.');
  // não apaga a linha: só encerra ontem, para o histórico das vendas continuar fazendo sentido
  const ontem = new Date(Date.now() - 86400000);
  const sh = ss_().getSheetByName(ABA_PROMO);
  if (p.ini > Utilities.formatDate(new Date(), FUSO, 'yyyyMMdd')) sh.getRange(p.linha, 1, 1, CAB_PROMO.length).setValues([['', '', '', '', '', '']]);
  else sh.getRange(p.linha, 4).setValue(ontem);
  return listarPromocoes();
}

/** Confere se a promoção pedida vale agora para esta cliente. Devolve { pct, txt }. */
function promocaoValida_(promo, nomeCli) {
  if (promo.tipo === 'aniv') {
    if (!nomeCli) throw new Error('Informe a cliente para o desconto de aniversário.');
    const k = chaveCliente_(nomeCli);
    const c = lerClientes_().filter(function (x) { return x.chave === k; })[0];
    if (!c || !c.aniversario) throw new Error('A cliente não tem aniversário cadastrado.');
    if (c.aniversario.substring(3, 5) !== mesAtual_().substring(4, 6)) throw new Error('O desconto de aniversário vale só no mês do aniversário (' + c.aniversario + ').');
    const usou = usosAniversario_()[k];
    if (usou) throw new Error(c.nome + ' já usou o desconto de aniversário em ' + usou + '.');
    return { pct: ANIV_PCT, txt: PROMO_ANIV + ' ' + ANIV_PCT + '%' };
  }
  if (promo.tipo === 'camp') {
    const p = promocoesAtivas_().filter(function (x) { return x.nome === String(promo.nome || ''); })[0];
    if (!p) throw new Error('A promoção "' + (promo.nome || '') + '" não está valendo hoje.');
    return { pct: p.pct, txt: p.nome + ' ' + String(p.pct).replace('.', ',') + '%' };
  }
  throw new Error('Promoção inválida.');
}

/* ------------------------------------------------------------------ */
/* Pagamento dividido: "Dinheiro R$ 100,00 + Crédito R$ 200,00"         */
/* ------------------------------------------------------------------ */
function textoPartes_(partes) {
  return partes.map(function (p) { return p.forma + ' R$ ' + p.valor.toFixed(2).replace('.', ','); }).join(' + ');
}
/** Lê a coluna Pagamento e devolve as partes [{forma, valor}]. Pagamento simples vira uma parte só com o total. */
function partesPagto_(pagto, total) {
  pagto = String(pagto || '');
  if (pagto.indexOf(' + ') > 0) {
    const ps = pagto.split(' + ').map(function (t) {
      const m = t.trim().match(/^(.+?) R\$ ?([\d.]*\d(?:,\d{1,2})?)$/);
      return m ? { forma: m[1], valor: Number(m[2].replace(/\./g, '').replace(',', '.')) } : null;
    });
    if (ps.every(function (p) { return p; })) return ps;
  }
  return [{ forma: pagto, valor: total }];
}
