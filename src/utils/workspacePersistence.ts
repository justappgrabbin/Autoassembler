import type { PersistedWorkspaceSnapshot } from '../types/automind';

const DB_NAME = 'automind_studio_workspace_v1';
const STORE_NAME = 'snapshots';
const ACTIVE_KEY = 'active_workspace';
const DB_VERSION = 1;

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open local workspace database.'));
  });
}

/**
 * Persists the full workspace snapshot (imported ZIP/Drive pieces, layout customizations,
 * navigation links, and settings) in IndexedDB so large projects survive refreshes and return visits.
 * Note: OAuth access tokens are NEVER stored here.
 */
export async function saveWorkspaceSnapshot(
  snapshot: PersistedWorkspaceSnapshot
): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(snapshot, ACTIVE_KEY);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save workspace snapshot.'));
    };
  });
}

export async function loadWorkspaceSnapshot(): Promise<PersistedWorkspaceSnapshot | null> {
  try {
    const db = await openWorkspaceDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_KEY);

      req.onsuccess = () => {
        db.close();
        const result = req.result as PersistedWorkspaceSnapshot | undefined;
        if (result && typeof result === 'object' && Array.isArray(result.pieces)) {
          resolve(result);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read workspace snapshot.'));
      };
    });
  } catch {
    return null;
  }
}

export async function clearWorkspaceSnapshot(): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(ACTIVE_KEY);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to clear workspace snapshot.'));
      };
    });
  } catch {
    // Ignore storage cleanup errors
  }
}
