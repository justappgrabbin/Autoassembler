import type {
  LearnedSolution,
  PersistedWorkspaceSnapshot,
  SavedGalleryApp,
} from '../types/automind';

const DB_NAME = 'automind_studio_workspace_v1';
const STORE_NAME = 'snapshots';
const GALLERY_STORE_NAME = 'gallery';
const LEARNED_STORE_NAME = 'learned_solutions';
const ACTIVE_KEY = 'active_workspace';
const DB_VERSION = 3;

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
      if (!db.objectStoreNames.contains(GALLERY_STORE_NAME)) {
        db.createObjectStore(GALLERY_STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LEARNED_STORE_NAME)) {
        db.createObjectStore(LEARNED_STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open local workspace database.'));
  });
}

/**
 * Persists the active workspace snapshot in IndexedDB so large projects survive refreshes.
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

/**
 * Saves or updates a named app entry in the persistent local App Gallery.
 */
export async function saveGalleryApp(entry: SavedGalleryApp): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GALLERY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(GALLERY_STORE_NAME);
    store.put(entry);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save app to gallery.'));
    };
  });
}

/**
 * Loads all saved apps in the local Gallery, sorted newest-updated first.
 */
export async function listGalleryApps(): Promise<SavedGalleryApp[]> {
  try {
    const db = await openWorkspaceDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(GALLERY_STORE_NAME, 'readonly');
      const store = tx.objectStore(GALLERY_STORE_NAME);
      const req = store.getAll();

      req.onsuccess = () => {
        db.close();
        const items = (req.result as SavedGalleryApp[]) ?? [];
        items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to load gallery apps.'));
      };
    });
  } catch {
    return [];
  }
}

/**
 * Removes a single saved app from the Gallery.
 */
export async function deleteGalleryApp(id: string): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GALLERY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(GALLERY_STORE_NAME);
    store.delete(id);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete app from gallery.'));
    };
  });
}

/**
 * Removes multiple saved apps from the Gallery in one transaction.
 */
export async function deleteGalleryAppsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GALLERY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(GALLERY_STORE_NAME);
    for (const id of ids) {
      store.delete(id);
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete selected apps from gallery.'));
    };
  });
}

/**
 * Saves or updates a verified solution pattern in the persistent Learned Memory store.
 */
export async function saveLearnedSolution(solution: LearnedSolution): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LEARNED_STORE_NAME, 'readwrite');
    const store = tx.objectStore(LEARNED_STORE_NAME);
    store.put(solution);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save learned solution.'));
    };
  });
}

/**
 * Loads all retained learned solutions sorted by most recently created/used.
 */
export async function listLearnedSolutions(): Promise<LearnedSolution[]> {
  try {
    const db = await openWorkspaceDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(LEARNED_STORE_NAME, 'readonly');
      const store = tx.objectStore(LEARNED_STORE_NAME);
      const req = store.getAll();

      req.onsuccess = () => {
        db.close();
        const items = (req.result as LearnedSolution[]) ?? [];
        items.sort((a, b) => (b.lastUsedAt || b.createdAt || '').localeCompare(a.lastUsedAt || a.createdAt || ''));
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to load learned solutions.'));
      };
    });
  } catch {
    return [];
  }
}

/**
 * Deletes a single learned solution from IndexedDB.
 */
export async function deleteLearnedSolution(id: string): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LEARNED_STORE_NAME, 'readwrite');
    const store = tx.objectStore(LEARNED_STORE_NAME);
    store.delete(id);

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete learned solution.'));
    };
  });
}

/**
 * Increments the reuse counter and updates lastUsedAt for learned solutions applied on a run.
 */
export async function recordLearnedSolutionReuse(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openWorkspaceDb();
  const now = new Date().toISOString();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LEARNED_STORE_NAME, 'readwrite');
    const store = tx.objectStore(LEARNED_STORE_NAME);

    for (const id of ids) {
      const req = store.get(id);
      req.onsuccess = () => {
        const existing = req.result as LearnedSolution | undefined;
        if (existing) {
          store.put({
            ...existing,
            timesReused: (existing.timesReused || 0) + 1,
            lastUsedAt: now,
          });
        }
      };
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to update learned solution reuse counts.'));
    };
  });
}

