type IndexedStore = {
  read: (key: string) => Promise<unknown>;
  write: (key: string, value: unknown) => Promise<void>;
};

export const createIndexedStore = (databaseName: string, storeName: string): IndexedStore => {
  let database: IDBDatabase | null = null;
  let opening: Promise<IDBDatabase> | null = null;

  const openDatabase = async (): Promise<IDBDatabase> => {
    try {
      return await new Promise<IDBDatabase>((resolve, reject) => {
        const request = globalThis.indexedDB.open(databaseName, 1);
        let blocked = false;
        request.addEventListener("blocked", () => {
          blocked = true;
          reject(new Error("Another tab is blocking browser storage."));
        });
        request.addEventListener("upgradeneeded", () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName);
          }
        });
        request.addEventListener("error", () => {
          reject(request.error ?? new Error("Could not open browser storage."));
        });
        request.addEventListener("success", () => {
          const opened = request.result;
          if (blocked) {
            opened.close();
            return;
          }
          const forget = (): void => {
            if (database === opened) {
              database = null;
            }
          };
          opened.addEventListener("close", forget);
          opened.addEventListener("versionchange", () => {
            opened.close();
            forget();
          });
          database = opened;
          resolve(opened);
        });
      });
    } finally {
      opening = null;
    }
  };

  const transact = async <Result>(
    mode: "readonly" | "readwrite",
    run: (store: IDBObjectStore) => IDBRequest<Result>,
  ): Promise<Result> => {
    // IndexedDB orders overlapping transactions by creation. Submit each on the
    // open connection so a pagehide write can commit even when JS stops running.
    const connection = database ?? (await (opening ??= openDatabase()));
    let transaction: IDBTransaction | null = null;
    try {
      transaction = connection.transaction(storeName, mode);
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "InvalidStateError") {
        throw error;
      }
      if (database === connection) {
        database = null;
      }
      connection.close();
      const reopened = database ?? (await (opening ??= openDatabase()));
      transaction = reopened.transaction(storeName, mode);
    }
    const request = run(transaction.objectStore(storeName));
    return await new Promise<Result>((resolve, reject) => {
      transaction.addEventListener("complete", () => {
        resolve(request.result);
      });
      transaction.addEventListener("abort", () => {
        reject(transaction.error ?? new Error("Browser storage transaction was aborted."));
      });
      if (mode === "readwrite") {
        // Start committing even if navigation prevents request events from being delivered.
        transaction.commit();
      }
    });
  };

  return {
    read: async (key: string): Promise<unknown> =>
      await transact<unknown>("readonly", (store) => store.get(key)),
    write: async (key: string, value: unknown): Promise<void> => {
      await transact("readwrite", (store) => store.put(value, key));
    },
  };
};

const state = createIndexedStore("slopemp", "state");

type Key =
  "asset-favorites" | "clipboard.instrument" | "clipboard.pattern" | "preferences" | "session";

export const readStoredValue = async (key: Key): Promise<unknown> => await state.read(key);

export const writeStoredValue = async (key: Key, value: Uint8Array): Promise<void> => {
  await state.write(key, value);
};
