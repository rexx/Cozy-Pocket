import type { ReportHistory } from './services/transactionRevision';
import type { Credentials } from './services/syncCredentialsService';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Transaction } from './types';
import type { TransactionSyncInfo } from './components/AddTransactionModal';
import { formatReadableDateTime, toEpochSeconds } from './time';

type ReportContext = { history?: ReportHistory; config: Credentials };

export function useTransactionModal(transactions: Transaction[]) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalInstanceKey, setModalInstanceKey] = useState(0);
  const [edit, setEdit] = useState<{ tx: Transaction; report?: ReportContext } | null>(null);
  const editingTransaction = edit?.tx ?? null;
  const [prefilledTransaction, setPrefilledTransaction] = useState<Omit<Transaction, 'id'> | null>(null);
  const duplicateReopenTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (duplicateReopenTimerRef.current !== null) window.clearTimeout(duplicateReopenTimerRef.current);
  }, []);

  const closeTransactionModal = useCallback(() => {
    setIsModalOpen(false);
    setEdit(null);
    setPrefilledTransaction(null);
  }, []);

  const handleEditItem = (tx: Transaction, report?: ReportContext) => {
    if (duplicateReopenTimerRef.current !== null) {
      window.clearTimeout(duplicateReopenTimerRef.current);
      duplicateReopenTimerRef.current = null;
    }
    setPrefilledTransaction(null);
    setEdit({ tx, report });
    setModalInstanceKey((prev) => prev + 1);
    setIsModalOpen(true);
  };

  const handleDuplicateItem = useCallback((tx: Transaction) => {
    const timestamp = toEpochSeconds(Date.now());
    if (duplicateReopenTimerRef.current !== null) {
      window.clearTimeout(duplicateReopenTimerRef.current);
    }
    setIsModalOpen(false);
    setEdit(null);
    setPrefilledTransaction(null);
    duplicateReopenTimerRef.current = window.setTimeout(() => {
      setPrefilledTransaction({
        type: tx.type,
        amount: tx.amount,
        currency: tx.currency,
        categoryId: tx.categoryId,
        subCategoryId: tx.subCategoryId,
        name: tx.name,
        note: tx.note,
        merchant: tx.merchant,
        paymentMethod: tx.paymentMethod,
        timestamp,
        readableDateTime: formatReadableDateTime(timestamp),
        tags: tx.tags
      });
      setModalInstanceKey((prev) => prev + 1);
      setIsModalOpen(true);
      duplicateReopenTimerRef.current = null;
    }, 30);
  }, []);

  const openNewTransactionModal = useCallback(() => {
    if (duplicateReopenTimerRef.current !== null) {
      window.clearTimeout(duplicateReopenTimerRef.current);
      duplicateReopenTimerRef.current = null;
    }
    setEdit(null);
    setPrefilledTransaction(null);
    setModalInstanceKey((prev) => prev + 1);
    setIsModalOpen(true);
  }, []);

  const editingTransactionSyncInfo = useMemo<TransactionSyncInfo | null>(() => {
    if (!editingTransaction) return null;

    const latestTransaction = transactions.find((tx) => tx.id === editingTransaction.id);
    if (!latestTransaction) {
      return {
        id: editingTransaction.id,
        syncStatus: editingTransaction.syncStatus,
        lastSyncError: editingTransaction.lastSyncError,
        exists: false,
      };
    }

    return {
      id: latestTransaction.id,
      syncStatus: latestTransaction.syncStatus,
      lastSyncError: latestTransaction.lastSyncError,
      exists: true,
    };
  }, [editingTransaction, transactions]);

  const clearEditingTransaction = useCallback(() => setEdit(null), []);
  return {
    isModalOpen, modalInstanceKey, editingTransaction, reportContext: edit?.report, prefilledTransaction,
    closeTransactionModal, handleEditItem, handleDuplicateItem, openNewTransactionModal,
    editingTransactionSyncInfo, clearEditingTransaction,
  };
}
