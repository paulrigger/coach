// Minimaler IndexedDB-Wrapper: `kv` (Cache, Login-Status) und `sessions` (Trainings, keyPath uuid).
import type { SessionRecord } from './sessions.ts';

const NAME = 'coach';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'uuid' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export const kv = {
  get: <T>(key: string) => run<T | undefined>('kv', 'readonly', (s) => s.get(key)),
  set: (key: string, value: unknown) => run('kv', 'readwrite', (s) => s.put(value, key)),
};

export const sessions = {
  all: () => run<SessionRecord[]>('sessions', 'readonly', (s) => s.getAll()),
  get: (uuid: string) => run<SessionRecord | undefined>('sessions', 'readonly', (s) => s.get(uuid)),
  put: (rec: SessionRecord) => run('sessions', 'readwrite', (s) => s.put(rec)),
  delete: (uuid: string) => run('sessions', 'readwrite', (s) => s.delete(uuid)),
};
