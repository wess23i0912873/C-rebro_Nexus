/**
 * QA Tests — mergeLogic.test.js
 * Testando: mergePendingChanges e pendingChangesConfirmed
 * Testa o mesmo merge usado pelo App e pelo servidor mock.
 * Dados 100% fictícios
 */

import { describe, it, expect } from 'vitest';
import {
  mergePendingChanges,
  pendingChangesConfirmed,
  stableStringify,
} from '../../src/lib/syncMerge.js';

// ─────────────────────────── Helpers de Fixture ───────────────────────────

function makeState(txs = [], accounts = []) {
  return { transactions: txs, accounts };
}

const TX_A = { id: 'tx-001', value: 100, description: 'Receita A', status: 'paid' };
const TX_B = { id: 'tx-002', value: 200, description: 'Despesa B', status: 'pending' };
const TX_C = { id: 'tx-003', value: 50, description: 'Transferência C', status: 'paid' };
const ACC_1 = { id: 'acc-001', name: 'Conta Corrente Fictícia', balance: 1000 };

// ─────────────────────────── mergePendingChanges ───────────────────────────
describe('mergePendingChanges', () => {

  it('novo registro LOCAL não existente no remoto → aparece no merged', () => {
    // base e remote só têm TX_A; local tem TX_A + TX_B (novo)
    const base = makeState([TX_A], [ACC_1]);
    const local = makeState([TX_A, TX_B], [ACC_1]);
    const remote = makeState([TX_A], [ACC_1]);

    const merged = mergePendingChanges(base, local, remote);
    const ids = merged.transactions.map(t => t.id);
    expect(ids).toContain('tx-001');
    expect(ids).toContain('tx-002'); // TX_B deve aparecer
  });

  it('registro DELETADO localmente (ausente no local, presente no base) → some do merged', () => {
    // base e remote têm TX_A e TX_B; local deletou TX_B
    const base = makeState([TX_A, TX_B], [ACC_1]);
    const local = makeState([TX_A], [ACC_1]);
    const remote = makeState([TX_A, TX_B], [ACC_1]);

    const merged = mergePendingChanges(base, local, remote);
    const ids = merged.transactions.map(t => t.id);
    expect(ids).toContain('tx-001');
    expect(ids).not.toContain('tx-002'); // TX_B deve ter sido deletado
  });

  it('registro EDITADO localmente → merged usa versão local', () => {
    const TX_A_editado = { ...TX_A, description: 'Receita A Editada Localmente', value: 150 };
    const base = makeState([TX_A], [ACC_1]);
    const local = makeState([TX_A_editado], [ACC_1]);
    const remote = makeState([TX_A], [ACC_1]);

    const merged = mergePendingChanges(base, local, remote);
    const found = merged.transactions.find(t => t.id === 'tx-001');
    expect(found.description).toBe('Receita A Editada Localmente');
    expect(found.value).toBe(150);
  });

  it('registro EDITADO remotamente (local == base, remoto diferente) → merged usa versão remota', () => {
    const TX_A_remoto = { ...TX_A, description: 'Receita A Editada Remotamente', value: 999 };
    const base = makeState([TX_A], [ACC_1]);
    const local = makeState([TX_A], [ACC_1]); // local = base → sem mudança local
    const remote = makeState([TX_A_remoto], [ACC_1]);

    const merged = mergePendingChanges(base, local, remote);
    const found = merged.transactions.find(t => t.id === 'tx-001');
    // local == base → stableStringify(local) == stableStringify(base) → não substitui remoto
    expect(found.description).toBe('Receita A Editada Remotamente');
    expect(found.value).toBe(999);
  });

  it('CONFLITO (local E remoto diferentes do base) → merged usa versão local', () => {
    const TX_A_local = { ...TX_A, description: 'Versão Local Conflito', value: 300 };
    const TX_A_remoto = { ...TX_A, description: 'Versão Remota Conflito', value: 400 };
    const base = makeState([TX_A], [ACC_1]);
    const local = makeState([TX_A_local], [ACC_1]);
    const remote = makeState([TX_A_remoto], [ACC_1]);

    const merged = mergePendingChanges(base, local, remote);
    const found = merged.transactions.find(t => t.id === 'tx-001');
    // Conflito: local diferente do base → remoteById.set(id, localRecord) → local vence
    expect(found.description).toBe('Versão Local Conflito');
    expect(found.value).toBe(300);
  });

  it('base=null: local é adicionado ao remoto sem deletar nada', () => {
    // Com base=null, não usa lógica de deleção
    const local = makeState([TX_A, TX_B], [ACC_1]);
    const remote = makeState([TX_C], []);

    const merged = mergePendingChanges(null, local, remote);
    const ids = merged.transactions.map(t => t.id);
    // remote começa com TX_C; local acrescenta TX_A e TX_B (que não existem no remoto)
    expect(ids).toContain('tx-003'); // TX_C remoto
    expect(ids).toContain('tx-001'); // TX_A do local
    expect(ids).toContain('tx-002'); // TX_B do local
  });

  it('base=null: NÃO deleta registros remotos ausentes no local', () => {
    // base=null → sem deleção de registros remotos
    const local = makeState([], []); // local vazio
    const remote = makeState([TX_A, TX_B], [ACC_1]); // remoto tem 2 transações

    const merged = mergePendingChanges(null, local, remote);
    const ids = merged.transactions.map(t => t.id);
    // local não tem TX_A e TX_B, mas sem base não há deleção
    expect(ids).toContain('tx-001');
    expect(ids).toContain('tx-002');
  });

  it('sem mudanças: merged = remote', () => {
    const base = makeState([TX_A, TX_B], [ACC_1]);
    const local = makeState([TX_A, TX_B], [ACC_1]);
    const remote = makeState([TX_A, TX_B], [ACC_1]);

    const merged = mergePendingChanges(base, local, remote);
    expect(merged.transactions.length).toBe(2);
    // Deve bater com remoto
    expect(stableStringify(merged.transactions.sort((a,b) => a.id > b.id ? 1 : -1)))
      .toBe(stableStringify([TX_A, TX_B].sort((a,b) => a.id > b.id ? 1 : -1)));
  });
});

// ─────────────────────────── pendingChangesConfirmed ───────────────────────────
describe('pendingChangesConfirmed', () => {

  it('retorna true quando remoto bate com local (nenhuma mudança local pendente)', () => {
    const base = makeState([TX_A, TX_B], [ACC_1]);
    const local = makeState([TX_A, TX_B], [ACC_1]);
    const remote = makeState([TX_A, TX_B], [ACC_1]); // remoto = local

    expect(pendingChangesConfirmed(base, local, remote)).toBe(true);
  });

  it('retorna false quando local editou e remoto ainda tem versão antiga', () => {
    const TX_A_editado = { ...TX_A, value: 999 };
    const base = makeState([TX_A], []);
    const local = makeState([TX_A_editado], []);
    const remote = makeState([TX_A], []); // remoto ainda tem versão antiga

    expect(pendingChangesConfirmed(base, local, remote)).toBe(false);
  });

  it('retorna false quando local deletou e remoto ainda tem o registro', () => {
    const base = makeState([TX_A, TX_B], []);
    const local = makeState([TX_A], []); // deletou TX_B
    const remote = makeState([TX_A, TX_B], []); // remoto ainda tem TX_B

    expect(pendingChangesConfirmed(base, local, remote)).toBe(false);
  });

  it('retorna true quando local deletou e remoto também não tem mais', () => {
    const base = makeState([TX_A, TX_B], []);
    const local = makeState([TX_A], []);    // deletou TX_B
    const remote = makeState([TX_A], []);   // remoto também não tem TX_B

    expect(pendingChangesConfirmed(base, local, remote)).toBe(true);
  });

  it('retorna false quando local adicionou novo registro e remoto ainda não confirmou', () => {
    const base = makeState([TX_A], []);
    const local = makeState([TX_A, TX_C], []); // adicionou TX_C
    const remote = makeState([TX_A], []);       // remoto não tem TX_C ainda

    expect(pendingChangesConfirmed(base, local, remote)).toBe(false);
  });

  it('retorna true quando local adicionou e remoto confirmou', () => {
    const base = makeState([TX_A], []);
    const local = makeState([TX_A, TX_C], []);
    const remote = makeState([TX_A, TX_C], []); // remoto tem TX_C

    expect(pendingChangesConfirmed(base, local, remote)).toBe(true);
  });
});
