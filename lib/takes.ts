export type Take = { id: string; song: string; time: number; audio: Blob };
async function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open("okos-rehearsals", 1);
    db.onupgradeneeded = () =>
      db.result
        .createObjectStore("takes", { keyPath: "id" })
        .createIndex("song", "song");
    db.onsuccess = () => resolve(db.result);
    db.onerror = () => reject(db.error);
  });
}
export async function takesFor(song: string): Promise<Take[]> {
  const db = await openStore();
  try {
    return await new Promise<Take[]>((resolve, reject) => {
      const request = db
        .transaction("takes")
        .objectStore("takes")
        .index("song")
        .getAll(song);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
export async function writeTake(take: Take | string) {
  const db = await openStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("takes", "readwrite");
      const store = tx.objectStore("takes");
      if (typeof take === "string") store.delete(take);
      else store.put(take);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
