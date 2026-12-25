import type { Review } from "./practice";

export type Take = {
  id: string;
  song: string;
  time: number;
  audio: Blob;
  fileName?: string;
};
async function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open("okos-rehearsals", 2);
    db.onupgradeneeded = (event) => {
      if (event.oldVersion < 1)
        db.result
          .createObjectStore("takes", { keyPath: "id" })
          .createIndex("song", "song");
      db.result.createObjectStore("reviews");
    };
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
      const tx = db.transaction(["takes", "reviews"], "readwrite");
      const store = tx.objectStore("takes");
      if (typeof take === "string") {
        store.delete(take);
        tx.objectStore("reviews").delete(IDBKeyRange.bound([take], [take, []]));
      } else store.put(take);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
// One private report per member and recording on this device.
export async function readReview(
  id: string,
  user: string,
): Promise<Review | undefined> {
  const db = await openStore();
  try {
    return await new Promise<Review | undefined>((resolve, reject) => {
      const request = db
        .transaction("reviews")
        .objectStore("reviews")
        .get([id, user]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function saveReview(
  id: string,
  user: string,
  review: Review | null,
) {
  const db = await openStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("reviews", "readwrite");
      const store = tx.objectStore("reviews");
      if (review) store.put(review, [id, user]);
      else store.delete([id, user]);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
