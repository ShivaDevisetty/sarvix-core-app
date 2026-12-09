/**
 * Key-value storage for data the browser keeps for offline use
 * (docs/adr/0006). Values are JSON text.
 */
export interface LocalStore {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  /** Removes everything, including the encryption key. */
  clear(): Promise<void>;
  size(): Promise<number>;
}

export class MemoryStore implements LocalStore {
  readonly values = new Map<string, string>();
  async read(key: string) {
    return this.values.get(key) ?? null;
  }
  async write(key: string, value: string) {
    this.values.set(key, value);
  }
  async delete(key: string) {
    this.values.delete(key);
  }
  async keys(prefix: string) {
    return [...this.values.keys()].filter((k) => k.startsWith(prefix));
  }
  async clear() {
    this.values.clear();
  }
  async size() {
    let n = 0;
    for (const [k, v] of this.values) n += k.length + v.length;
    return n;
  }
}

const DB = "sarvix-offline";
const DATA = "data";
const KEYS = "keys";

function request<T>(r: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * IndexedDB with every value encrypted by AES-256-GCM. The key is a
 * non-extractable WebCrypto key: script on this site can use it but never
 * read its bytes, and it lives only in this browser profile. This protects
 * against reading the profile's files, not against code running in the page
 * (see docs/adr/0006).
 */
export class EncryptedIdbStore implements LocalStore {
  private db: Promise<IDBDatabase> | null = null;
  private key: Promise<CryptoKey> | null = null;

  private open() {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore(DATA);
        r.result.createObjectStore(KEYS);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return this.db;
  }

  private async tx(store: string, mode: IDBTransactionMode) {
    return (await this.open()).transaction(store, mode).objectStore(store);
  }

  private cryptoKey() {
    this.key ??= (async () => {
      const existing = await request<CryptoKey | undefined>((await this.tx(KEYS, "readonly")).get("main"));
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await request((await this.tx(KEYS, "readwrite")).put(key, "main"));
      return key;
    })();
    return this.key;
  }

  async read(key: string) {
    const box = await request<{ iv: Uint8Array; data: ArrayBuffer } | undefined>((await this.tx(DATA, "readonly")).get(key));
    if (!box) return null;
    try {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv as BufferSource }, await this.cryptoKey(), box.data);
      return new TextDecoder().decode(plain);
    } catch {
      return null; // written under an older key
    }
  }

  async write(key: string, value: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await this.cryptoKey(), new TextEncoder().encode(value));
    await request((await this.tx(DATA, "readwrite")).put({ iv, data }, key));
  }

  async delete(key: string) {
    await request((await this.tx(DATA, "readwrite")).delete(key));
  }

  async keys(prefix: string) {
    const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
    return (await request((await this.tx(DATA, "readonly")).getAllKeys(range))) as string[];
  }

  async clear() {
    const db = await this.open();
    db.close();
    this.db = null;
    this.key = null;
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(DB);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
  }

  async size() {
    const all = (await request((await this.tx(DATA, "readonly")).getAll())) as Array<{ data: ArrayBuffer }>;
    return all.reduce((n, v) => n + v.data.byteLength, 0);
  }
}
