import React, { useState } from 'react';
import { Download, Edit3, CheckCircle2, Scale, Landmark, CreditCard } from 'lucide-react';
import ImportStatementFlow from './ImportStatementFlow';
import SummaryCards from './SummaryCards';
import TransactionForm from './TransactionForm';
import TransactionTable from './TransactionTable';
import CreditCardForm from './CreditCardForm';
import CreditCardTransactionTable from './CreditCardTransactionTable';
import PaymentReminders from './PaymentReminders';
import ReconciliationModal from './ReconciliationModal';
import { assignStatementAccount } from './remediationRules';

export default function PreenchimentoModule({ 
  transactions = [], 
  bankAccounts = [], 
  cards = [],
  categories = [],
  onAddTransaction, 
  onAddCardPurchase,
  onAddBatchTransactions, 
  onDeleteTransaction,
  onDeleteCardPurchase,
  onEditTransaction,
  onConfirmPayment,
  onUpdateStatus,
  onUpdateCategory
}) {
  // Sub-aba interna do Preenchimento: 'importar' (Padrão) vs 'manual'
  const [fillMode, setFillMode] = useState('importar');
  const [manualFormType, setManualFormType] = useState('bank'); // 'bank' | 'card'
  const [importNotification, setImportNotification] = useState(null);
  const [isReconcileOpen, setIsReconcileOpen] = useState(false);

  const handleImportSuccess = async (newTransactions, bank, bankAccount, options = {}) => {
    if (!bankAccount?.id) return;
    let callbackResult;
    if (onAddBatchTransactions) {
      callbackResult = await onAddBatchTransactions(newTransactions, bankAccount.id, options);
    } else if (onAddTransaction) {
      assignStatementAccount(newTransactions, bankAccount.id).forEach(item => onAddTransaction(item));
    }

    const reportedImportedCount = typeof callbackResult?.imported === 'number'
      ? callbackResult.imported
      : Array.isArray(callbackResult?.imported)
        ? callbackResult.imported.length
        : null;
    if (callbackResult?.ok !== false || reportedImportedCount > 0) {
      const importedCount = reportedImportedCount !== null
        ? reportedImportedCount
        : newTransactions.length;
      setImportNotification({
        count: importedCount,
        bankName: bank?.name || 'Banco',
        isPartial: callbackResult?.ok === false
      });
    }

    setTimeout(() => {
      setImportNotification(null);
    }, 6000);
    return callbackResult;
  };

  return (
    <div className="space-y-8">
      
      {/* SUB-MENU SUPERIOR CENTRALIZADO (ESTILO PÍLULA NEON) */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 my-2">
        <div className="inline-flex items-center gap-3 bg-[#080c14] p-2 rounded-2xl border border-[#192234] shadow-[0_0_25px_rgba(0,0,0,0.5)] max-w-full overflow-x-auto custom-scrollbar">
          <button
            onClick={() => setFillMode('importar')}
            className={`flex items-center gap-2 sm:gap-3 px-4 sm:px-8 py-3.5 rounded-xl text-sm sm:text-base font-bold transition-all duration-300 cursor-pointer whitespace-nowrap ${
              fillMode === 'importar'
                ? 'bg-[#00ff87] text-black shadow-[0_0_25px_rgba(0,255,135,0.45)] scale-[1.02]'
                : 'text-[#94a3b8] hover:text-white hover:bg-[#101625]'
            }`}
          >
            <Download size={18} />
            <span>Preenchimento por extrato</span>
          </button>

          <button
            onClick={() => setFillMode('manual')}
            className={`flex items-center gap-2 sm:gap-3 px-4 sm:px-8 py-3.5 rounded-xl text-sm sm:text-base font-bold transition-all duration-300 cursor-pointer whitespace-nowrap ${
              fillMode === 'manual'
                ? 'bg-[#00ff87] text-black shadow-[0_0_25px_rgba(0,255,135,0.45)] scale-[1.02]'
                : 'text-[#94a3b8] hover:text-white hover:bg-[#101625]'
            }`}
          >
            <Edit3 size={18} />
            <span>Preenchimento Manual</span>
          </button>
        </div>

        {/* Botão de Conciliação Rápida */}
        <button
          type="button"
          onClick={() => setIsReconcileOpen(true)}
          className="flex items-center gap-2 px-4 py-3.5 rounded-2xl bg-[#00ff87]/15 border border-[#00ff87]/40 text-[#00ff87] font-bold text-xs hover:bg-[#00ff87]/25 hover:shadow-[0_0_20px_rgba(0,255,135,0.3)] transition-all cursor-pointer whitespace-nowrap group"
        >
          <Scale size={16} className="group-hover:rotate-12 transition-transform" />
          <span>Conciliar Saldos</span>
          <span className="w-2 h-2 rounded-full bg-[#00ff87] animate-pulse" />
        </button>
      </div>

      {/* BANNER NOTIFICAÇÃO DE SUCESSO NA IMPORTAÇÃO */}
      {importNotification && (
        <div className="p-4 rounded-2xl bg-[#00ff87]/10 border border-[#00ff87]/40 text-[#00ff87] flex items-center justify-between shadow-[0_0_30px_rgba(0,255,135,0.15)] animate-fade-in">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#00ff87] text-black flex items-center justify-center font-bold">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white">
                {importNotification.isPartial ? 'Importação parcial concluída' : 'Importação Concluída com Sucesso!'}
              </h4>
              <p className="text-xs text-[#00ff87]">
                {importNotification.count} lançamentos do extrato do <strong>{importNotification.bankName}</strong> foram armazenados no sistema.
              </p>
            </div>
          </div>
          <button
            onClick={() => setImportNotification(null)}
            className="text-xs text-[#94a3b8] hover:text-white underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* CONTEÚDO DINÂMICO CONFORME A SUB-ABA SELECIONADA */}
      {fillMode === 'importar' ? (
        <ImportStatementFlow bankAccounts={bankAccounts} onImportSuccess={handleImportSuccess} />
      ) : (
        <div className="space-y-8 animate-fade-in w-full">
          
          {/* 1. Summary Cards no topo do modo manual */}
          <SummaryCards transactions={transactions} bankAccounts={bankAccounts} />

          {/* 2. SELETOR DE ABA DO FORMULÁRIO: CONTA BANCÁRIA VS CARTÃO DE CRÉDITO */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setManualFormType('bank')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  manualFormType === 'bank'
                    ? 'bg-[#00ff87] text-black shadow-[0_0_15px_rgba(0,255,135,0.3)]'
                    : 'bg-[#121927] text-[#94a3b8] hover:text-white border border-[#192234]'
                }`}
              >
                <Landmark size={14} />
                <span>🏛️ Lançamento Bancário (Conta / Débito / Pix)</span>
              </button>

              <button
                type="button"
                onClick={() => setManualFormType('card')}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  manualFormType === 'card'
                    ? 'bg-purple-600 text-white shadow-[0_0_15px_rgba(168,85,247,0.35)]'
                    : 'bg-[#121927] text-[#94a3b8] hover:text-white border border-[#192234]'
                }`}
              >
                <CreditCard size={14} />
                <span>💳 Lançamento no Cartão (Parcelamentos)</span>
              </button>
            </div>

            {/* Renderização do Formulário Selecionado */}
            <div className="w-full relative z-30">
              {manualFormType === 'bank' ? (
                <TransactionForm 
                  bankAccounts={bankAccounts} 
                  categories={categories}
                  onSubmit={onAddTransaction} 
                />
              ) : (
                <CreditCardForm 
                  cards={cards}
                  categories={categories}
                  onSubmit={onAddCardPurchase}
                />
              )}
            </div>
          </div>

          {/* 3. QUADRO 1: EXTRATO GERAL DO MÊS (CONTAS BANCÁRIAS) + LEMBRETES */}
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start w-full relative z-10">
            {/* Coluna Esquerda: Extrato Geral do Mês (75% da largura) */}
            <div className="lg:col-span-3 w-full">
              <TransactionTable 
                transactions={transactions} 
                bankAccounts={bankAccounts} 
                categories={categories}
                onDelete={onDeleteTransaction}
                onEdit={onEditTransaction}
                onUpdateStatus={onUpdateStatus}
                onUpdateCategory={onUpdateCategory}
              />
            </div>

            {/* Coluna Direita: Lembretes de Pagamento (25% da largura) */}
            <div className="lg:col-span-1 w-full">
              <PaymentReminders 
                transactions={transactions} 
                bankAccounts={bankAccounts}
                onUpdateStatus={onUpdateStatus}
                onConfirmPayment={onConfirmPayment}
              />
            </div>
          </div>

          {/* 4. QUADRO 2: EXTRATO GERAL DO MÊS - CARTÕES DE CRÉDITO (Faturas & Parcelamentos) */}
          <div className="w-full relative z-10">
            <CreditCardTransactionTable 
              transactions={transactions}
              cards={cards}
              categories={categories}
              onDeleteInstallment={onDeleteTransaction}
              onDeletePurchase={onDeleteCardPurchase}
              onUpdateStatus={onUpdateStatus}
            />
          </div>

        </div>
      )}

      {/* MODAL DE CONCILIAÇÃO BANCÁRIA */}
      <ReconciliationModal
        isOpen={isReconcileOpen}
        onClose={() => setIsReconcileOpen(false)}
        bankAccounts={bankAccounts}
        onAddTransaction={onAddTransaction}
      />

    </div>
  );
}
