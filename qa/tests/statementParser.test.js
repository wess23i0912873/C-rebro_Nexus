/**
 * QA Tests — statementParser.js
 * Testando: parseBRLAmount, parseDate, checkInternalTransfer,
 *           checkOwnerReview, parseOFXContent, parseCSVContent, detectBankFromFile
 * Dados 100% fictícios
 */

import { describe, it, expect } from 'vitest';
import {
  parseBRLAmount,
  parseDate,
  checkInternalTransfer,
  checkOwnerReview,
  parseOFXContent,
  parseCSVContent,
  detectBankFromFile,
  decodeStatementBytes,
} from '../../src/lib/statementParser.js';

// ─────────────────────────── parseBRLAmount ───────────────────────────
describe('parseBRLAmount', () => {
  it('"1.234,56" → 1234.56', () => {
    expect(parseBRLAmount('1.234,56')).toBe(1234.56);
  });

  it('"-1.234,56" → -1234.56', () => {
    expect(parseBRLAmount('-1.234,56')).toBe(-1234.56);
  });

  it('"R$ 1.234,56" → 1234.56', () => {
    expect(parseBRLAmount('R$ 1.234,56')).toBe(1234.56);
  });

  it('"1234.56" → 1234.56 (ponto decimal padrão EN)', () => {
    expect(parseBRLAmount('1234.56')).toBe(1234.56);
  });

  it('"(123,45)" → -123.45 (formato contábil)', () => {
    expect(parseBRLAmount('(123,45)')).toBe(-123.45);
    expect(parseBRLAmount('(R$ 1.234,56)')).toBe(-1234.56);
  });

  it('"" → null', () => {
    expect(parseBRLAmount('')).toBeNull();
  });

  it('null/undefined → null', () => {
    expect(parseBRLAmount(null)).toBeNull();
    expect(parseBRLAmount(undefined)).toBeNull();
  });

  it('"abc" → null', () => {
    expect(parseBRLAmount('abc')).toBeNull();
  });

  it('número float passado diretamente → mesmo valor', () => {
    expect(parseBRLAmount(500.75)).toBe(500.75);
  });

  it('valor acima de 100.000.000 → null', () => {
    expect(parseBRLAmount(200000000)).toBeNull();
  });

  it('"0,00" → 0', () => {
    expect(parseBRLAmount('0,00')).toBe(0);
  });

  it('"-R$ 500,00" → -500', () => {
    expect(parseBRLAmount('-R$ 500,00')).toBe(-500);
  });
});

// ─────────────────────────── parseDate ───────────────────────────
describe('parseDate', () => {
  it('"15/01/2025" → { formatted: "15/01/2025", dateObj: Date }', () => {
    const result = parseDate('15/01/2025');
    expect(result).not.toBeNull();
    expect(result.formatted).toBe('15/01/2025');
    expect(result.dateObj).toBeInstanceOf(Date);
    expect(result.dateObj.getFullYear()).toBe(2025);
    expect(result.dateObj.getMonth()).toBe(0); // janeiro = 0
    expect(result.dateObj.getDate()).toBe(15);
  });

  it('"2025-01-15" (ISO) → { formatted: "15/01/2025" }', () => {
    const result = parseDate('2025-01-15');
    expect(result).not.toBeNull();
    expect(result.formatted).toBe('15/01/2025');
  });

  it('"20250115" (OFX compact) → { formatted: "15/01/2025" }', () => {
    const result = parseDate('20250115');
    expect(result).not.toBeNull();
    expect(result.formatted).toBe('15/01/2025');
  });

  it('"15-01-25" (curto com ano de 2 dígitos) → { formatted: "15/01/2025" }', () => {
    const result = parseDate('15-01-25');
    expect(result).not.toBeNull();
    expect(result.formatted).toBe('15/01/2025');
    expect(result.dateObj.getFullYear()).toBe(2025);
  });

  it('"01/13/2025" (mês 13 = inválido) → null', () => {
    // matchBR tenta day=1, month=13 → month > 12 → falha
    // matchISO tenta year=2025, month=1, day=13 → válido? Mas string "01/13/2025" não bate com matchISO
    // matchISO: /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/ → não bate porque começa com "01"
    // matchBR: day=1, month=13 → inválido → null
    expect(parseDate('01/13/2025')).toBeNull();
  });

  it('rejeita dias impossíveis e aceita 29 de fevereiro somente em ano bissexto', () => {
    expect(parseDate('31/02/2025')).toBeNull();
    expect(parseDate('29/02/2025')).toBeNull();
    expect(parseDate('29/02/2024')?.formatted).toBe('29/02/2024');
    expect(parseDate('00/01/2025')).toBeNull();
    expect(parseDate('2025-13-01')).toBeNull();
  });

  it('null/undefined/"" → null', () => {
    expect(parseDate(null)).toBeNull();
    expect(parseDate(undefined)).toBeNull();
    expect(parseDate('')).toBeNull();
  });

  it('"31/12/2025" (último dia do ano) → válido', () => {
    const result = parseDate('31/12/2025');
    expect(result).not.toBeNull();
    expect(result.formatted).toBe('31/12/2025');
  });
});

describe('decodeStatementBytes', () => {
  it('decodifica CSV UTF-8 com BOM sem deixar o BOM no cabeçalho', () => {
    const body = 'data;valor;descrição\n01/01/2026;1,00;Mercado Fictício';
    const bytes = new TextEncoder().encode(`\uFEFF${body}`);

    expect(decodeStatementBytes(bytes)).toBe(body);
  });

  it('decodifica UTF-8 válido sem corromper acentos', () => {
    const body = 'Mercado Fictício';
    expect(decodeStatementBytes(new TextEncoder().encode(body))).toBe(body);
  });

  it('usa Windows-1252 quando os bytes não formam UTF-8 válido', () => {
    expect(decodeStatementBytes(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
  });
});

// ─────────────────────────── checkInternalTransfer ───────────────────────────
describe('checkInternalTransfer', () => {
  it('"rendimentos" → true (match exato)', () => {
    expect(checkInternalTransfer('rendimentos')).toBe(true);
  });

  it('"rendimento do mês" → true (startsWith "rendimento")', () => {
    expect(checkInternalTransfer('rendimento do mês')).toBe(true);
  });

  it('"rendimento" → true (match exato com keyword "rendimento")', () => {
    expect(checkInternalTransfer('rendimento')).toBe(true);
  });

  it('"compra supermercado" → false', () => {
    expect(checkInternalTransfer('compra supermercado')).toBe(false);
  });

  it('"" → false', () => {
    expect(checkInternalTransfer('')).toBe(false);
  });

  it('null → false', () => {
    expect(checkInternalTransfer(null)).toBe(false);
  });

  it('"saldo inicial" → true', () => {
    expect(checkInternalTransfer('saldo inicial')).toBe(true);
  });

  it('"dinheiro reservado para viagem" → true (startsWith)', () => {
    expect(checkInternalTransfer('dinheiro reservado para viagem')).toBe(true);
  });

  it('"RENDIMENTOS" (maiúsculas) → true (case-insensitive)', () => {
    expect(checkInternalTransfer('RENDIMENTOS')).toBe(true);
  });

  it('"minha conta poupança" → false', () => {
    expect(checkInternalTransfer('minha conta poupança')).toBe(false);
  });
});

// ─────────────────────────── checkOwnerReview ───────────────────────────
describe('checkOwnerReview', () => {
  it('"Wesley Duarte Barbosa" → { requiresOwnerReview: true, autoPreselectedReal: false }', () => {
    const result = checkOwnerReview('Wesley Duarte Barbosa');
    expect(result.requiresOwnerReview).toBe(true);
    expect(result.autoPreselectedReal).toBe(false);
  });

  it('"João Silva" → { requiresOwnerReview: false, autoPreselectedReal: false }', () => {
    const result = checkOwnerReview('João Silva');
    expect(result.requiresOwnerReview).toBe(false);
    expect(result.autoPreselectedReal).toBe(false);
  });

  it('"Salário Wesley Duarte" → { requiresOwnerReview: true, autoPreselectedReal: true }', () => {
    const result = checkOwnerReview('Salário Wesley Duarte');
    expect(result.requiresOwnerReview).toBe(true);
    expect(result.autoPreselectedReal).toBe(true);
  });

  it('"Stefany André da Silva" → { requiresOwnerReview: true }', () => {
    const result = checkOwnerReview('Stefany André da Silva');
    expect(result.requiresOwnerReview).toBe(true);
  });

  it('"renda mensal WESLEY DUARTE" (maiúsculas) → true + autoPreselectedReal=true', () => {
    const result = checkOwnerReview('renda mensal WESLEY DUARTE');
    expect(result.requiresOwnerReview).toBe(true);
    expect(result.autoPreselectedReal).toBe(true);
  });

  it('null/undefined → { requiresOwnerReview: false, autoPreselectedReal: false }', () => {
    expect(checkOwnerReview(null)).toEqual({ requiresOwnerReview: false, autoPreselectedReal: false });
    expect(checkOwnerReview(undefined)).toEqual({ requiresOwnerReview: false, autoPreselectedReal: false });
  });

  it('"" → { requiresOwnerReview: false, autoPreselectedReal: false }', () => {
    expect(checkOwnerReview('')).toEqual({ requiresOwnerReview: false, autoPreselectedReal: false });
  });
});

// ─────────────────────────── parseOFXContent ───────────────────────────
describe('parseOFXContent', () => {
  const fakeOFX = `
OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
<SIGNONMSGSRSV1>
<SONRS>
<STATUS><CODE>0<SEVERITY>INFO</STATUS>
<DTSERVER>20250115120000[-3:BRT]
<LANGUAGE>POR
</SONRS>
</SIGNONMSGSRSV1>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM>
<BANKID>260
<ACCTID>12345678
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20250110
<TRNAMT>-150.00
<FITID>nubank-tx-001
<MEMO>Supermercado Fictício</MEMO>
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20250112
<TRNAMT>3500.00
<FITID>nubank-tx-002
<NAME>Salário Empresa Fictícia
<MEMO>Salário Janeiro 2025</MEMO>
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20250115
<TRNAMT>-89.90
<FITID>nubank-tx-003
<MEMO>Netflix Assinatura</MEMO>
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>
`.trim();

  it('parseia OFX fictício com 3 transações', () => {
    const result = parseOFXContent(fakeOFX, 'extrato_ficticio.ofx');
    expect(result.transactions).toHaveLength(3);
  });

  it('identifica corretamente débito e crédito', () => {
    const result = parseOFXContent(fakeOFX, 'extrato_ficticio.ofx');
    const txs = result.transactions;
    const debit = txs.find(t => t.id === 'nubank-tx-001');
    const credit = txs.find(t => t.id === 'nubank-tx-002');
    expect(debit.type).toBe('despesa');
    expect(credit.type).toBe('receita');
  });

  it('valor é sempre positivo (Math.abs)', () => {
    const result = parseOFXContent(fakeOFX, 'extrato_ficticio.ofx');
    result.transactions.forEach(t => expect(t.value).toBeGreaterThan(0));
  });

  it('datas formatadas corretamente', () => {
    const result = parseOFXContent(fakeOFX, 'extrato_ficticio.ofx');
    const txs = result.transactions;
    expect(txs[0].date).toBe('10/01/2025');
    expect(txs[1].date).toBe('12/01/2025');
    expect(txs[2].date).toBe('15/01/2025');
  });

  it('fileName é propagado no resultado', () => {
    const result = parseOFXContent(fakeOFX, 'extrato_ficticio.ofx');
    expect(result.fileName).toBe('extrato_ficticio.ofx');
  });

  it('conteúdo vazio/inválido → throw', () => {
    expect(() => parseOFXContent('', 'vazio.ofx')).toThrow();
    expect(() => parseOFXContent(null, 'nulo.ofx')).toThrow();
  });

  it('OFX sem transações válidas → throw', () => {
    const emptyOFX = '<OFX><BANKMSGSRSV1></BANKMSGSRSV1></OFX>';
    expect(() => parseOFXContent(emptyOFX, 'sem-tx.ofx')).toThrow('Nenhuma transação válida');
  });

  it('totalIncomes e totalExpenses calculados corretamente', () => {
    const result = parseOFXContent(fakeOFX, 'extrato_ficticio.ofx');
    expect(result.totalIncomes).toBeCloseTo(3500, 2);
    expect(result.totalExpenses).toBeCloseTo(150 + 89.90, 2);
  });
});

// ─────────────────────────── parseCSVContent ───────────────────────────
describe('parseCSVContent', () => {
  const fakeCSV = `data;valor;descricao
15/01/2025;-150,00;Supermercado Fictício
20/01/2025;3500,00;Salário Empresa Fictícia
25/01/2025;-89,90;Netflix
`;

  it('parseia CSV fictício Nubank com 3 linhas', () => {
    const result = parseCSVContent(fakeCSV, 'extrato_nubank.csv');
    expect(result.transactions).toHaveLength(3);
  });

  it('identifica receita e despesa pelo valor', () => {
    const result = parseCSVContent(fakeCSV, 'extrato_nubank.csv');
    const txs = result.transactions;
    expect(txs[0].type).toBe('despesa');   // -150
    expect(txs[1].type).toBe('receita');   // 3500
    expect(txs[2].type).toBe('despesa');   // -89.90
  });

  it('CSV vazio → throw', () => {
    expect(() => parseCSVContent('', 'vazio.csv')).toThrow();
  });

  it('CSV só com cabeçalho sem dados válidos → throw', () => {
    expect(() => parseCSVContent('data;valor;descricao\n', 'head-only.csv')).toThrow();
  });

  it('CSV com separador vírgula', () => {
    const csvComma = `date,amount,description\n15/01/2025,100.00,Recebimento Fictício\n`;
    const result = parseCSVContent(csvComma, 'extrato_comma.csv');
    expect(result.transactions.length).toBeGreaterThanOrEqual(1);
  });

  it('fileName é propagado', () => {
    const result = parseCSVContent(fakeCSV, 'extrato_nubank.csv');
    expect(result.fileName).toBe('extrato_nubank.csv');
  });

  it('transações são ordenadas por data', () => {
    const csvDesordenado = `data;valor;descricao
25/01/2025;-89,90;Netflix
15/01/2025;-150,00;Supermercado Fictício
20/01/2025;3500,00;Salário Empresa Fictícia
`;
    const result = parseCSVContent(csvDesordenado, 'desordenado.csv');
    const dates = result.transactions.map(t => t.dateObj.getTime());
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i]).toBeGreaterThanOrEqual(dates[i - 1]);
    }
  });
});

// ─────────────────────────── detectBankFromFile ───────────────────────────
describe('detectBankFromFile', () => {
  it('conteúdo com "nubank" → { id: "nubank" }', () => {
    const result = detectBankFromFile('extrato gerado por nubank pagamentos SA');
    expect(result).not.toBeNull();
    expect(result.id).toBe('nubank');
  });

  it('conteúdo com "<BANKID>260" → { id: "nubank" }', () => {
    const result = detectBankFromFile('<BANKID>260 NU PAGAMENTOS');
    expect(result).not.toBeNull();
    expect(result.id).toBe('nubank');
  });

  it('conteúdo com "banco inter" → { id: "inter" }', () => {
    const result = detectBankFromFile('banco inter extrato mensal');
    expect(result).not.toBeNull();
    expect(result.id).toBe('inter');
  });

  it('conteúdo com "itau" → { id: "itau" }', () => {
    const result = detectBankFromFile('extrato itau unibanco');
    expect(result).not.toBeNull();
    expect(result.id).toBe('itau');
  });

  it('conteúdo com "mercado pago" → { id: "mercadopago" }', () => {
    const result = detectBankFromFile('pagamento mercado pago sa');
    expect(result).not.toBeNull();
    expect(result.id).toBe('mercadopago');
  });

  it('sem identificação de banco → null', () => {
    expect(detectBankFromFile('extrato bancario generico sem identificacao')).toBeNull();
  });

  it('null/undefined → null', () => {
    expect(detectBankFromFile(null)).toBeNull();
    expect(detectBankFromFile(undefined)).toBeNull();
  });

  it('string vazia → null', () => {
    expect(detectBankFromFile('')).toBeNull();
  });

  it('conteúdo com "picpay" → { id: "picpay" }', () => {
    const result = detectBankFromFile('extrato picpay financeira');
    expect(result).not.toBeNull();
    expect(result.id).toBe('picpay');
  });

  it.each([
    ['Banco do Brasil', '<BANKID>001', 'bb'],
    ['Caixa Econômica', '<BANKID>104', 'caixa'],
    ['Sicredi', '<BANKID>748', 'sicredi'],
    ['Banco Inter', '<BANKID>077', 'inter'],
    ['Itaú', '<BANKID>341', 'itau'],
    ['Nubank', '<BANKID>260', 'nubank'],
    ['Mercado Pago', 'Mercado Pago', 'mercadopago'],
    ['PicPay', 'PicPay', 'picpay'],
  ])('detecta banco suportado a partir de conteúdo fictício: %s', (_name, content, id) => {
    expect(detectBankFromFile(content)).toMatchObject({ id });
  });
});
