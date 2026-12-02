import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react';
import Sidebar from './components/Sidebar';
import FinancialNavTabs from './components/FinancialNavTabs';
import LoginScreen from './components/LoginScreen';
import SyncStatusBadge from './components/SyncStatusBadge';
import { useLocalStorage } from './lib/useLocalStorage';
import { Bell } from 'lucide-react';
import { readSheetData, writeSheetData } from './lib/googleSheetsApi';
import { applyTransactionToAccounts, splitPartialPayment } from './lib/transactionEngine';
import { deriveCardLimits } from './lib/creditCardEngine';
import {
  countCategoryTransactionReferences,
  countTransactionReferences,
  remapAccountReferences,
  renameCategoryReferences,
} from './lib/relationshipEngine';
import { findImportedDuplicates, prepareImportedTransactions } from './lib/importEngine';
import { mergePendingChanges, pendingChangesConfirmed, stableStringify } from './lib/syncMerge';
import { getSyncRetryDelay, hasUnsavedSyncChanges } from './lib/syncPolicy';
import { createRecordId } from './lib/idGenerator';
import { CONFIG } from './config';

const DEFAULT_ACCOUNTS = [];
const DEFAULT_CARDS = [];
const Dashline = lazy(() => import('./components/Dashline'));
const CardsModule = lazy(() => import('./components/CardsModule'));
const PreenchimentoModule = lazy(() => import('./components/PreenchimentoModule'));
const SimulacaoModule = lazy(() => import('./components/SimulacaoModule'));
const ControlCenterModule = lazy(() => import('./components/ControlCenterModule'));
const CentralNexModule = lazy(() => import('./components/CentralNexModule'));

const DEFAULT_CATEGORIES = [
  // Despesas
  { id: 'cat-1', name: 'Alimentação', value: 'Alimentação', label: 'Alimentação', type: 'expense', emoji: '🍔' },
  { id: 'cat-2', name: 'Habitação', value: 'Habitação', label: 'Habitação', type: 'expense', emoji: '🏠' },
  { id: 'cat-3', name: 'Lazer', value: 'Lazer', label: 'Lazer', type: 'expense', emoji: '🎮' },
  { id: 'cat-4', name: 'Saúde', value: 'Saúde', label: 'Saúde', type: 'expense', emoji: '🏥' },
  { id: 'cat-5', name: 'Transporte', value: 'Transporte', label: 'Transporte', type: 'expense', emoji: '🚗' },
  { id: 'cat-6', name: 'Outros', value: 'Outros', label: 'Outras Despesas', type: 'expense', emoji: '🏷️' },
  // Receitas
  { id: 'cat-7', name: 'Salário', value: 'Salário', label: 'Salário / Renda', type: 'income', emoji: '💼' },
  { id: 'cat-8', name: 'Investimentos', value: 'Investimentos', label: 'Investimentos / Rendimentos', type: 'income', emoji: '📈' },
  { id: 'cat-9', name: 'Outros', value: 'Outros', label: 'Outras Receitas', type: 'income', emoji: '🟢' },
];

const DEFAULT_RECURRING = [];
const MOCK_TRANSACTIONS = [];

function toSheetSnapshot({ bankAccounts, cards, transactions, recurringItems, categories }) {
  const snapshot = {
    accounts: bankAccounts,
    cards,
    transactions,
    subscriptions: recurringItems,
    categories,
  };
  return JSON.parse(JSON.stringify(snapshot));
}

function normalizeSheetSnapshot(data = {}) {
  return {
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    cards: Array.isArray(data.cards) ? data.cards : [],
    transactions: Array.isArray(data.transactions) ? data.transactions : [],
    subscriptions: Array.isArray(data.subscriptions) ? data.subscriptions : [],
    categories: Array.isArray(data.categories) ? data.categories : [],
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState('central-nex');
  const [activeSubTab, setActiveSubTab] = useState('dashline');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // ─── Sessão Google OAuth (GIS + HMAC-SHA256) ───────────────────────────────
  const [session, setSession] = useLocalStorage('nexus_session', null);
  const isAuthenticated = Boolean(
    session?.sessionToken &&
    session?.expiresAt &&
    session.expiresAt > Date.now()
  );

  // ─── Estado Financeiro Persistido no Navegador (Cache Offline) ───────────────
  const [bankAccounts, setBankAccounts] = useLocalStorage('nexus_bank_accounts', DEFAULT_ACCOUNTS);
  const [transactions, setTransactions] = useLocalStorage('nexus_transactions', MOCK_TRANSACTIONS);
  const [cards, setCards] = useLocalStorage('nexus_cards', DEFAULT_CARDS);
  const [categories, setCategories] = useLocalStorage('nexus_categories', DEFAULT_CATEGORIES);
  const [recurringItems, setRecurringItems] = useLocalStorage('nexus_recurring', DEFAULT_RECURRING);

  // ─── Estado de Sincronização com a Planilha Google ─────────────────────────
  const [syncedSnapshot, setSyncedSnapshot] = useLocalStorage('nexus_google_sheets_snapshot', null);
  const [lastSavedAt, setLastSavedAt] = useLocalStorage('nexus_last_saved_at', null);
  const [syncStatus, setSyncStatus] = useState('pending'); // 'saved' | 'saving' | 'pending' | 'offline' | 'error'
  const [syncError, setSyncError] = useState('');
  const [syncRevision, setSyncRevision] = useState(0);
  const [remoteLoaded, setRemoteLoaded] = useState(false);

  const writingRef = useRef(false);
  const loadingRef = useRef(false);
  const retryCountRef = useRef(0);
  const retryTimeoutRef = useRef(null);

  const syncedSnapshotRef = useRef(syncedSnapshot);
  syncedSnapshotRef.current = syncedSnapshot;
  const localDataRef = useRef(null);
  localDataRef.current = { bankAccounts, cards, transactions, recurringItems, categories };
  const authenticatedRef = useRef(isAuthenticated);
  authenticatedRef.current = isAuthenticated;
  const remoteLoadedRef = useRef(remoteLoaded);
  remoteLoadedRef.current = remoteLoaded;

  // ─── Ações de Autenticação ─────────────────────────────────────────────────
  const handleLoginSuccess = useCallback((sessionData) => {
    setSession(sessionData);
    setSyncError('');
    setSyncStatus('pending');
    setRemoteLoaded(false);
    setSyncRevision(v => v + 1);
  }, [setSession]);

  const handleLogout = useCallback(() => {
    setSession(null);
    setSyncError('');
  }, [setSession]);

  // ─── Leitura em Segundo Plano ──────────────────────────────────────────────
  const loadRemoteData = useCallback(async () => {
    if (!isAuthenticated || !CONFIG.sheetsUrl) return;
    if (writingRef.current || loadingRef.current || document.visibilityState === 'hidden') return;

    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }

    loadingRef.current = true;
    try {
      const data = await readSheetData(CONFIG.sheetsUrl, session.sessionToken);
      const remote = normalizeSheetSnapshot(data);
      const local = toSheetSnapshot(localDataRef.current);
      const previousBaseline = syncedSnapshotRef.current;
      const merged = mergePendingChanges(previousBaseline, local, remote);

      syncedSnapshotRef.current = remote;
      if (stableStringify(previousBaseline) !== stableStringify(remote)) {
        setSyncedSnapshot(remote);
      }

      if (stableStringify(local.accounts) !== stableStringify(merged.accounts)) setBankAccounts(merged.accounts);
      if (stableStringify(local.cards) !== stableStringify(merged.cards)) setCards(merged.cards);
      if (stableStringify(local.transactions) !== stableStringify(merged.transactions)) setTransactions(merged.transactions);
      if (stableStringify(local.subscriptions) !== stableStringify(merged.subscriptions)) setRecurringItems(merged.subscriptions);
      if (stableStringify(local.categories) !== stableStringify(merged.categories)) setCategories(merged.categories);

      const hasPendingChanges = stableStringify(merged) !== stableStringify(remote);
      setRemoteLoaded(true);
      setSyncError('');
      retryCountRef.current = 0;
      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = null;
      }

      if (hasPendingChanges) {
        setSyncStatus('pending');
        setSyncRevision(v => v + 1);
      } else {
        setSyncStatus('saved');
        if (!lastSavedAt) {
          setLastSavedAt(new Date().toISOString());
        }
      }
    } catch (error) {
      console.error('Falha ao ler dados da planilha:', error);
      if (error?.isAuthError) {
        setSession(null); // Retorna à tela de login sem perder dados locais
        return;
      }

      if (!navigator.onLine) {
        setSyncStatus('offline');
      } else {
        setSyncError(error instanceof Error ? error.message : String(error));
        setSyncStatus('error');
        const count = retryCountRef.current;
        const delay = getSyncRetryDelay(count);
        retryCountRef.current = count + 1;
        if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = setTimeout(() => {
          retryTimeoutRef.current = null;
          loadRemoteData();
        }, delay);
      }
    } finally {
      loadingRef.current = false;
    }
  }, [isAuthenticated, session?.sessionToken, setBankAccounts, setCards, setTransactions, setRecurringItems, setCategories, setSession, setSyncedSnapshot, lastSavedAt, setLastSavedAt]);

  // ─── Tentativa Manual de Sincronização ─────────────────────────────────────
  const handleManualRetry = useCallback(() => {
    if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
    retryCountRef.current = 0;
    setSyncError('');
    if (remoteLoaded) {
      setSyncRevision(v => v + 1);
    } else {
      loadRemoteData();
    }
  }, [remoteLoaded, loadRemoteData]);

  // ─── Polling Periódico (15 segundos) ───────────────────────────────────────
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    loadRemoteData();
    const interval = window.setInterval(loadRemoteData, 15000);
    return () => window.clearInterval(interval);
  }, [isAuthenticated, loadRemoteData]);

  // ─── Eventos de Rede e Foco na Aba ─────────────────────────────────────────
  useEffect(() => {
    const handleOnline = () => {
      setSyncError('');
      retryCountRef.current = 0;
      loadRemoteData();
      setSyncRevision(v => v + 1);
    };

    const handleOffline = () => {
      setSyncStatus('offline');
    };

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        loadRemoteData();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [loadRemoteData]);

  // ─── Aviso beforeunload ao Fechar com Alterações Não Salvas ─────────────────
  useEffect(() => {
    const handleBeforeUnload = (event) => {
      const currentSnapshot = toSheetSnapshot(localDataRef.current);
      const baseline = syncedSnapshotRef.current;
      const hasUnsavedChanges = hasUnsavedSyncChanges(currentSnapshot, baseline, {
        authenticated: authenticatedRef.current,
        remoteLoaded: remoteLoadedRef.current,
        writing: writingRef.current,
      });
      if (hasUnsavedChanges) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // ─── Gravação sob Demanda com Debounce e Confirmação do Servidor ───────────
  useEffect(() => {
    if (!isAuthenticated || !CONFIG.sheetsUrl || !remoteLoaded) return undefined;

    const currentSnapshot = toSheetSnapshot({ bankAccounts, cards, transactions, recurringItems, categories });
    const baseline = syncedSnapshotRef.current;

    // Se os dados locais coincidem com a base sincronizada, está tudo salvo
    if (baseline && stableStringify(currentSnapshot) === stableStringify(baseline)) {
      if (syncStatus === 'pending' || syncStatus === 'saving') {
        setSyncStatus('saved');
      }
      return undefined;
    }

    if (!navigator.onLine) {
      setSyncStatus('offline');
      return undefined;
    }

    setSyncStatus('pending');

    const timeout = window.setTimeout(async () => {
      if (writingRef.current) return;
      const snapshot = toSheetSnapshot(localDataRef.current);
      const base = syncedSnapshotRef.current;
      if (!base) {
        setSyncStatus('pending');
        return;
      }
      if (stableStringify(snapshot) === stableStringify(base)) {
        setSyncStatus('saved');
        return;
      }

      setSyncStatus('saving');
      writingRef.current = true;

      try {
        const data = await writeSheetData(CONFIG.sheetsUrl, session.sessionToken, snapshot, base);
        const remote = normalizeSheetSnapshot(data);
        if (!pendingChangesConfirmed(base, snapshot, remote)) {
          throw new Error('A planilha não confirmou todas as alterações enviadas.');
        }

        const latestLocal = toSheetSnapshot(localDataRef.current);
        const settled = mergePendingChanges(snapshot, latestLocal, remote);
        syncedSnapshotRef.current = remote;
        setSyncedSnapshot(remote);

        if (stableStringify(latestLocal.accounts) !== stableStringify(settled.accounts)) setBankAccounts(settled.accounts);
        if (stableStringify(latestLocal.cards) !== stableStringify(settled.cards)) setCards(settled.cards);
        if (stableStringify(latestLocal.transactions) !== stableStringify(settled.transactions)) setTransactions(settled.transactions);
        if (stableStringify(latestLocal.subscriptions) !== stableStringify(settled.subscriptions)) setRecurringItems(settled.subscriptions);
        if (stableStringify(latestLocal.categories) !== stableStringify(settled.categories)) setCategories(settled.categories);

        const now = new Date();
        setLastSavedAt(now.toISOString());
        setSyncStatus('saved');
        setSyncError('');
        retryCountRef.current = 0;
      } catch (error) {
        console.error('Falha ao sincronizar com Google Sheets:', error);
        if (error?.isAuthError) {
          setSession(null);
          return;
        }

        if (!navigator.onLine) {
          setSyncStatus('offline');
        } else {
          setSyncError(error instanceof Error ? error.message : String(error));
          setSyncStatus('error');

          // Backoff exponencial para nova tentativa
          const count = retryCountRef.current;
          const delay = getSyncRetryDelay(count);
          retryCountRef.current = count + 1;
          if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
          retryTimeoutRef.current = setTimeout(() => {
            setSyncRevision(v => v + 1);
          }, delay);
        }
      } finally {
        writingRef.current = false;
      }
    }, 400);

    return () => window.clearTimeout(timeout);
  }, [bankAccounts, cards, transactions, recurringItems, categories, remoteLoaded, isAuthenticated, session?.sessionToken, syncRevision, setSyncedSnapshot, setBankAccounts, setCards, setTransactions, setRecurringItems, setCategories, setSession, setLastSavedAt, syncStatus]);

  // ─── Central de Controle ─ CRUD Handlers ────────────────────────────────────────

  // Cartões
  const handleAddCard = (card) => setCards(prev => [...prev, card]);
  const handleEditCard = (updated) => setCards(prev => prev.map(c => c.id === updated.id ? updated : c));
  const handleDeleteCard = (id) => {
    const linkedCount = countTransactionReferences(id, transactions, 'card');
    if (linkedCount > 0) {
      return { ok: false, message: `Não é possível excluir: ${linkedCount} lançamento(ões) está(ão) vinculado(s) a este cartão.` };
    }
    setCards(prev => prev.filter(c => c.id !== id));
    return { ok: true };
  };

  // Contas Bancárias
  const handleAddAccount = (acc) => setBankAccounts(prev => [...prev, acc]);
  const handleEditAccount = (updated, oldAccount) => {
    setBankAccounts(prev => prev.map(a => a.id === oldAccount?.id ? updated : a));
    if (oldAccount && oldAccount.id !== updated.id) {
      setTransactions(prev => remapAccountReferences(prev, oldAccount.id, updated.id));
    }
  };
  const handleDeleteAccount = (id) => {
    const linkedCount = countTransactionReferences(id, transactions);
    if (linkedCount > 0) {
      return { ok: false, message: `Não é possível excluir: ${linkedCount} lançamento(ões) está(ão) vinculado(s) a esta conta.` };
    }
    setBankAccounts(prev => prev.filter(a => a.id !== id));
    return { ok: true };
  };

  // Categorias (com propagação imediata para todo o extrato)
  const handleAddCategory = (cat) => setCategories(prev => [...prev, cat]);
  const handleEditCategory = updated => {
    const result = renameCategoryReferences(categories, transactions, updated);
    if (!result.changed) return { ok: false, message: 'A categoria não foi encontrada.' };
    setCategories(result.categories);
    if (result.transactions !== transactions) setTransactions(result.transactions);
    return { ok: true };
  };
  const handleDeleteCategory = id => {
    const category = categories.find(c => c.id === id);
    if (!category) return { ok: false, message: 'A categoria não foi encontrada.' };
    const linkedCount = countCategoryTransactionReferences(category, transactions);
    if (linkedCount > 0) {
      return { ok: false, message: `Não é possível excluir: ${linkedCount} lançamento(ões) está(ão) vinculado(s) a esta categoria.` };
    }
    setCategories(prev => prev.filter(c => c.id !== id));
    return { ok: true };
  };

  // Itens Recorrentes
  const handleAddRecurring = (item) => setRecurringItems(prev => [...prev, item]);
  const handleEditRecurring = (updated) => setRecurringItems(prev => prev.map(i => i.id === updated.id ? updated : i));
  const handleDeleteRecurring = (id) => setRecurringItems(prev => prev.filter(i => i.id !== id));

  const executeLocalAdd = (preparedTx) => {
    setTransactions(prev => [preparedTx, ...prev]);
    setBankAccounts(prev => applyTransactionToAccounts(prev, preparedTx));
  };

  // Adicionar Lançamento
  const handleAddTransaction = async (newTx) => {
    const uniqueId = createRecordId('t');
    executeLocalAdd({ id: uniqueId, origin: 'manual', ...newTx });
  };

  // Adicionar Compra Parcelada no Cartão de Crédito
  const handleAddCardPurchase = ({ installments }) => {
    if (!installments || installments.length === 0) return;

    setTransactions(prev => [...installments, ...prev]);
  };

  // Excluir Compra Completa no Cartão (Todas as parcelas)
  const handleDeleteCardPurchase = (purchaseId) => {
    const txsToDelete = transactions.filter(t => t.purchaseId === purchaseId);
    if (txsToDelete.length === 0) return;

    setTransactions(prev => prev.filter(t => t.purchaseId !== purchaseId));
  };

  // Atualizar Status do Lançamento (ex: Marcar como Pago ou Pendente)
  const handleUpdateStatus = (id, newStatus) => {
    const targetTx = transactions.find(t => t.id === id);
    if (!targetTx) return;
    const oldStatus = targetTx.status;

    setTransactions(prev => prev.map(t => {
      if (t.id === id) {
        return { ...t, status: newStatus };
      }
      return t;
    }));

    if (oldStatus !== newStatus) {
      setBankAccounts(prevAccounts => {
        let accounts = prevAccounts;
        if (oldStatus === 'paid') accounts = applyTransactionToAccounts(accounts, targetTx, -1);
        if (newStatus === 'paid') {
          accounts = applyTransactionToAccounts(accounts, { ...targetTx, status: 'paid' });
        }
        return accounts;
      });
    }
  };

  // Atualizar Categoria do Lançamento
  const handleUpdateCategory = (id, newCategory) => {
    setTransactions(prev => prev.map(t => {
      if (t.id === id) {
        return { ...t, category: newCategory };
      }
      return t;
    }));
  };

  // Editar Lançamento Completo
  const handleEditTransaction = async (updatedTx) => executeLocalEdit(updatedTx);

  const executeLocalEdit = (updatedTx) => {
    const oldTx = transactions.find(t => t.id === updatedTx.id);
    setTransactions(prev => prev.map(t => t.id === updatedTx.id ? updatedTx : t));

    if (oldTx) {
      setBankAccounts(prevAccounts => {
        let accounts = prevAccounts;
        if (oldTx.status === 'paid') accounts = applyTransactionToAccounts(accounts, oldTx, -1);
        if (updatedTx.status === 'paid') accounts = applyTransactionToAccounts(accounts, updatedTx);
        return accounts;
      });
    }
  };

  // Confirmar Pagamento de Lembrete (Total vs Parcial)
  const handleConfirmPayment = async (reminderTx, { paymentDate, paidValue, accountId }) => {
    const paidCents = Math.round(Number(paidValue) * 100);
    const dueCents = Math.round(Number(reminderTx.value) * 100);
    if (!Number.isFinite(paidCents) || paidCents <= 0 || paidCents > dueCents) {
      window.alert('Informe um valor maior que zero e igual ou menor que o valor devido.');
      return false;
    }

    if (paidCents === dueCents) {
      const updatedTx = {
        ...reminderTx,
        date: paymentDate,
        accountId: accountId || reminderTx.accountId,
        status: 'paid'
      };
      await handleEditTransaction(updatedTx);
      return true;
    } else {
      const { pending, paid } = splitPartialPayment(reminderTx, paidCents / 100, {
        accountId: accountId || reminderTx.accountId,
        paymentDate,
        paymentId: createRecordId('t-pay'),
      });
      executeLocalPartialPayment(pending, paid);
      return true;
    }
  };

  const executeLocalPartialPayment = (updatedPendingTx, paidTx) => {
    setTransactions(prev => [
      paidTx,
      ...prev.map(t => t.id === updatedPendingTx.id ? updatedPendingTx : t)
    ]);

    setBankAccounts(prevAccounts => applyTransactionToAccounts(prevAccounts, paidTx));
  };

  // Excluir Lançamento
  const handleDeleteTransaction = async (id) => {
    const txToDelete = transactions.find(t => t.id === id);
    if (!txToDelete) return;

    executeLocalDelete(id, txToDelete);
  };

  const executeLocalDelete = (id, tx) => {
    setTransactions(prev => prev.filter(t => t.id !== id));
    if (tx.status === 'paid') {
      setBankAccounts(prevAccounts => applyTransactionToAccounts(prevAccounts, tx, -1));
    }
  };

  // Adicionar Lançamentos em Lote (Importação de Extrato)
  const handleAddBatchTransactions = (newTxs, accountId, { includeDuplicates = false } = {}) => {
    const prepared = prepareImportedTransactions(newTxs, {
      accountId,
      accounts: bankAccounts,
      existingTransactions: transactions,
    });
    if (prepared.errors.length > 0) {
      return { ok: false, errors: prepared.errors };
    }

    const duplicates = findImportedDuplicates(prepared.transactions, transactions);
    if (duplicates.length > 0 && !includeDuplicates) {
      return { ok: false, duplicates };
    }
    if (prepared.transactions.length === 0) {
      return { ok: false, errors: [{ reason: 'empty_import', message: 'Nenhum lançamento válido para importar.' }] };
    }

    setTransactions(prev => [...prepared.transactions, ...prev]);
    setBankAccounts(prev => prepared.transactions.reduce(
      (accounts, transaction) => applyTransactionToAccounts(accounts, transaction),
      prev
    ));
    return { ok: true, imported: prepared.transactions.length };
  };

  const cardsWithDerivedLimits = deriveCardLimits(cards, transactions);

  if (!isAuthenticated) {
    return (
      <LoginScreen
        onLoginSuccess={handleLoginSuccess}
        sheetsUrl={CONFIG.sheetsUrl}
        googleClientId={CONFIG.googleClientId}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg-dark)] flex">
      {/* Sidebar Lateral Colapsável */}
      <Sidebar 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        isCollapsed={isSidebarCollapsed}
        setIsCollapsed={setIsSidebarCollapsed}
      />

      {/* Área de Conteúdo Principal */}
      <main className={`flex-1 flex flex-col min-h-screen overflow-y-auto overflow-x-hidden transition-all duration-300 ${
        isSidebarCollapsed ? 'md:pl-20' : 'md:pl-64'
      }`}>
        {/* Header Superior */}
        <header className="h-20 border-b border-[#192234] px-4 md:px-8 flex items-center justify-between bg-[#06090e]/90 backdrop-blur-md sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <h2 className="font-display font-extrabold text-xl text-white tracking-tight">
              {activeTab === 'central-nex' ? 'Central NEX' : 'Módulo Financeiro'}
            </h2>
            {activeTab === 'financas' && (
              <SyncStatusBadge
                status={syncStatus}
                lastSavedAt={lastSavedAt}
                error={syncError}
                onRetry={handleManualRetry}
              />
            )}
          </div>

          <div className="flex items-center gap-4">
            <span className="text-xs text-[#475569] font-mono hidden md:inline-block">
              {new Date().toLocaleDateString('pt-BR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </span>
            <div className="relative">
              <button className="p-2 rounded-xl bg-[#0d1320] border border-[#192234] text-[#94a3b8] hover:text-[#00ff87] transition-colors cursor-pointer">
                <Bell size={16} />
              </button>
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#00ff87] animate-ping"></span>
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#00ff87]"></span>
            </div>
          </div>
        </header>

        {/* Sub-menu / Abas de Navegação Interna */}
        {activeTab === 'financas' && (
          <FinancialNavTabs activeSubTab={activeSubTab} setActiveSubTab={setActiveSubTab} />
        )}

        {/* Visualização de Conteúdo Dinâmico */}
        <div className="flex-1 p-4 md:p-8 space-y-8 min-w-0">
          <Suspense fallback={<div role="status" className="text-sm text-slate-400">Carregando módulo...</div>}>
            {activeTab === 'central-nex' && <CentralNexModule />}
            {activeTab === 'financas' && (
              <>
              {/* ABA 1: DASHLINE (Painel Analítico) */}
              {activeSubTab === 'dashline' && (
                <Dashline 
                  bankAccounts={bankAccounts}
                  transactions={transactions}
                  cards={cardsWithDerivedLimits}
                  recurringItems={recurringItems}
                  categories={categories}
                  onAddTransaction={handleAddTransaction}
                  onEditAccount={handleEditAccount}
                />
              )}

              {/* ABA 2: CARTÕES (Gestão Integrada de Faturas) */}
              {activeSubTab === 'cartoes' && (
                <CardsModule 
                  cards={cardsWithDerivedLimits}
                  bankAccounts={bankAccounts}
                  transactions={transactions}
                />
              )}

              {/* ABA 3: PREENCHIMENTO (Refatorado com Extrato Bancário & Extrato de Cartões) */}
              {activeSubTab === 'preenchimento' && (
                <PreenchimentoModule
                  transactions={transactions}
                  bankAccounts={bankAccounts}
                  cards={cardsWithDerivedLimits}
                  categories={categories}
                  onAddTransaction={handleAddTransaction}
                  onAddCardPurchase={handleAddCardPurchase}
                  onAddBatchTransactions={handleAddBatchTransactions}
                  onDeleteTransaction={handleDeleteTransaction}
                  onDeleteCardPurchase={handleDeleteCardPurchase}
                  onEditTransaction={handleEditTransaction}
                  onConfirmPayment={handleConfirmPayment}
                  onUpdateStatus={handleUpdateStatus}
                  onUpdateCategory={handleUpdateCategory}
                />
              )}

              {/* ABA 4: SIMULAÇÕES (Simulador de Impacto de Compras) */}
              {activeSubTab === 'simulacoes' && (
                <SimulacaoModule
                  transactions={transactions}
                  bankAccounts={bankAccounts}
                  cards={cardsWithDerivedLimits}
                  recurringItems={recurringItems}
                />
              )}

              {/* ABA 5: CENTRAL DE CONTROLE */}
              {activeSubTab === 'centraldecontrole' && (
                <ControlCenterModule
                  cards={cardsWithDerivedLimits}
                  onAddCard={handleAddCard}
                  onEditCard={handleEditCard}
                  onDeleteCard={handleDeleteCard}
                  bankAccounts={bankAccounts}
                  onAddAccount={handleAddAccount}
                  onEditAccount={handleEditAccount}
                  onDeleteAccount={handleDeleteAccount}
                  categories={categories}
                  onAddCategory={handleAddCategory}
                  onEditCategory={handleEditCategory}
                  onDeleteCategory={handleDeleteCategory}
                  recurringItems={recurringItems}
                  onAddRecurring={handleAddRecurring}
                  onEditRecurring={handleEditRecurring}
                  onDeleteRecurring={handleDeleteRecurring}
                  session={session}
                  onLogout={handleLogout}
                  syncStatus={syncStatus}
                  syncError={syncError}
                  lastSavedAt={lastSavedAt}
                  onTriggerSync={handleManualRetry}
                />
              )}
              </>
            )}
          </Suspense>
        </div>
      </main>
    </div>
  );
}
