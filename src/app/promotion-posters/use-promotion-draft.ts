'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { batchIdPattern, productTransferKey, type PromotionRow } from '@/lib/promotions/validation';

const recoveryKey = 'mieszko.promotion-draft.v1';
type Batch = { id: string; revision: string | null; rows: PromotionRow[] };
type Status = 'Saving' | 'Saved' | 'Unsaved changes' | 'Save failed';

export function usePromotionDraft() {
  const [rows, setRows] = useState<PromotionRow[]>([]);
  const [batchId, setBatchId] = useState('');
  const [revision, setRevision] = useState<string | null>(null);
  const [savedRows, setSavedRows] = useState<PromotionRow[]>(rows);
  const [status, setStatus] = useState<Status>('Saved');
  const [error, setError] = useState('');
  const [recovering, setRecovering] = useState(true);
  const [localRecoveryFailed, setLocalRecoveryFailed] = useState(false);
  const inFlight = useRef<Promise<string | null> | null>(null);
  const dirty = rows !== savedRows;

  const openDraft = useCallback((batch: Batch) => {
    setBatchId(batch.id);
    setRevision(batch.revision);
    setRows(batch.rows);
    setSavedRows(batch.rows);
    setStatus('Saved');
    setError('');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function restore() {
      try {
        const explicitId = new URLSearchParams(window.location.search).get('batch');
        const stored = explicitId && batchIdPattern.test(explicitId)
          ? JSON.stringify({ id: explicitId, revision: null })
          : sessionStorage.getItem(recoveryKey);
        if (!stored) return;
        const batch = JSON.parse(stored) as { id: string; revision: string | null; rows?: PromotionRow[] };
        if (batch.rows) {
          openDraft({ ...batch, rows: [] });
          setRows(batch.rows);
          setStatus('Unsaved changes');
          return;
        }
        const response = await fetch('/api/promotion-posters?batch=' + encodeURIComponent(batch.id), { signal: controller.signal });
        if (!response.ok) throw new Error('Unable to restore the draft. Open it from History.');
        const data = await response.json();
        openDraft({ id: batch.id, revision: data.revision ?? null, rows: data.payload });
        if (explicitId) {
          const url = new URL(window.location.href);
          url.searchParams.delete('batch');
          window.history.replaceState(window.history.state, '', url);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setStatus('Save failed');
          setError(error instanceof Error ? error.message : 'Draft recovery failed');
        }
      } finally {
        if (!controller.signal.aborted) setRecovering(false);
      }
    }
    void restore();
    return () => controller.abort();
  }, [openDraft]);

  useEffect(() => {
    if (recovering) return;
    try {
      if (batchId) sessionStorage.setItem(recoveryKey, JSON.stringify({ id: batchId, revision, rows: dirty ? rows : undefined }));
      else sessionStorage.removeItem(recoveryKey);
      setLocalRecoveryFailed(false);
    } catch {
      setLocalRecoveryFailed(true);
    }
  }, [recovering, batchId, revision, dirty, rows]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    if (recovering || !batchId) return Promise.resolve(null);
    if (!dirty && revision) return Promise.resolve(revision);
    setStatus('Saving');
    setError('');
    const task = (async () => {
      try {
        const response = await fetch('/api/promotion-posters', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: batchId, revision, rows }),
          signal: AbortSignal.timeout(60_000),
        });
        const data = await response.json();
        if (!response.ok) throw new Error((data.errors ?? [data.error ?? 'Save failed']).join('\n'));
        setRevision(data.revision);
        setSavedRows(rows);
        setStatus('Saved');
        return data.revision as string;
      } catch (error) {
        setStatus('Save failed');
        setError(error instanceof Error ? error.message : 'Unable to save. Retry Save Data.');
        return null;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = task;
    return task;
  }, [batchId, dirty, recovering, revision, rows]);

  useEffect(() => {
    if (recovering || !dirty || status === 'Saving' || status === 'Save failed') return;
    const timer = window.setTimeout(() => void save(), 1500);
    return () => window.clearTimeout(timer);
  }, [dirty, recovering, save, status]);

  const editRows = useCallback((update: (previous: PromotionRow[]) => PromotionRow[]) => {
    setBatchId(previous => previous || crypto.randomUUID());
    setStatus(previous => previous === 'Saving' ? previous : 'Unsaved changes');
    setRows(update);
  }, []);

  useEffect(() => {
    if (recovering) return;
    try {
      const transferred = sessionStorage.getItem(productTransferKey);
      if (!transferred) return;
      const items = JSON.parse(transferred) as PromotionRow[];
      if (Array.isArray(items) && items.length) editRows(previous => [...previous, ...items]);
      sessionStorage.removeItem(productTransferKey);
    } catch {
      setError('Unable to restore the selected products');
    }
  }, [editRows, recovering]);

  return {
    rows, batchId, dirty, recovering, editRows, save, openDraft,
    status: status === 'Saved' && dirty ? 'Unsaved changes' : status,
    error, lastSaved: revision ? new Date(revision) : null, localRecoveryFailed,
  };
}
