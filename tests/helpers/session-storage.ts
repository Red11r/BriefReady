export interface MockStorage {
  store: Map<string, string>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  setWindowStorage: (storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) => void;
}

/**
 * Temporarily stubs `globalThis.window.sessionStorage` with an in-memory Map
 * for node-environment tests and always restores the original `window`.
 */
export function withMockSessionStorage(fn: (mock: MockStorage) => void): void {
  const store = new Map<string, string>();
  const storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };

  const originalWindow = (globalThis as { window?: unknown }).window;
  const setWindowStorage = (next: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) => {
    (globalThis as { window?: unknown }).window = { sessionStorage: next };
  };
  setWindowStorage(storage);

  try {
    fn({ store, storage, setWindowStorage });
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
}
