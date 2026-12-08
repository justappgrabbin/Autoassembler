import type {
  ComposedCapability,
  LearnedSolution,
  PersistedWorkspaceSnapshot,
  SavedGalleryApp,
  SolverCheckpoint,
} from '../types/automind';

const DB_NAME = 'automind_studio_workspace_v1';
const STORE_NAME = 'snapshots';
const GALLERY_STORE_NAME = 'gallery';
const LEARNED_STORE_NAME = 'learned_solutions';
const CAPABILITY_STORE_NAME = 'composed_capabilities';
const CHECKPOINT_STORE_NAME = 'solver_checkpoints';
const ACTIVE_KEY = 'active_workspace';
const ACTIVE_CHECKPOINT_KEY = 'active_solver_checkpoint';
const DB_VERSION = 4;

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
      if (!db.objectStoreNames.contains(CAPABILITY_STORE_NAME)) {
        db.createObjectStore(CAPABILITY_STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CHECKPOINT_STORE_NAME)) {
        db.createObjectStore(CHECKPOINT_STORE_NAME);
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

/**
 * Persists a Level 5 self-extended composed capability for future native runs.
 */
export async function saveComposedCapability(cap: ComposedCapability): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CAPABILITY_STORE_NAME, 'readwrite');
    tx.objectStore(CAPABILITY_STORE_NAME).put(cap);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save composed capability.'));
    };
  });
}

export async function listComposedCapabilities(): Promise<ComposedCapability[]> {
  try {
    const db = await openWorkspaceDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(CAPABILITY_STORE_NAME, 'readonly');
      const req = tx.objectStore(CAPABILITY_STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const items = (req.result as ComposedCapability[]) ?? [];
        items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to load composed capabilities.'));
      };
    });
  } catch {
    return [];
  }
}

export async function deleteComposedCapability(id: string): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CAPABILITY_STORE_NAME, 'readwrite');
    tx.objectStore(CAPABILITY_STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete composed capability.'));
    };
  });
}

/**
 * Saves an active assignment checkpoint so interrupted work can resume without losing verified progress.
 */
export async function saveSolverCheckpoint(checkpoint: SolverCheckpoint): Promise<void> {
  const db = await openWorkspaceDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readwrite');
    tx.objectStore(CHECKPOINT_STORE_NAME).put(checkpoint, ACTIVE_CHECKPOINT_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save solver checkpoint.'));
    };
  });
}

export async function loadSolverCheckpoint(): Promise<SolverCheckpoint | null> {
  try {
    const db = await openWorkspaceDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readonly');
      const req = tx.objectStore(CHECKPOINT_STORE_NAME).get(ACTIVE_CHECKPOINT_KEY);
      req.onsuccess = () => {
        db.close();
        const result = req.result as SolverCheckpoint | undefined;
        resolve(result && typeof result === 'object' ? result : null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read solver checkpoint.'));
      };
    });
  } catch {
    return null;
  }
}

export async function clearSolverCheckpoint(): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readwrite');
      tx.objectStore(CHECKPOINT_STORE_NAME).delete(ACTIVE_CHECKPOINT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to clear solver checkpoint.'));
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}


