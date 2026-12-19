// Le serveur vérifie à nouveau le titulaire, le PIN, le contenu et la clé.
// Seuls l'empreinte de la demande et un UUID aléatoire restent dans IndexedDB.
function pendingKey(slot: string, confirmed?: string) {
  return new Promise<string>((resolve, reject) => {
    const open = indexedDB.open("ibx-withdrawal-retries", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("attempts");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        // Le verrou d’écriture sérialise aussi les demandes dans deux onglets.
        const tx = db.transaction("attempts", "readwrite");
        const records = tx.objectStore("attempts");
        const read = records.get(slot);
        let key = "";
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(key);
        read.onsuccess = () => {
          if (confirmed) {
            if (read.result === confirmed) records.delete(slot);
          } else {
            key = read.result ?? crypto.randomUUID();
            if (!read.result) records.add(key, slot);
          }
        };
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}
export async function beginWithdrawal(
  walletId: string,
  amount: number,
  method: string,
  destination: string,
) {
  if (
    !walletId ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !destination.trim()
  )
    throw Error("invalid");
  const data = new TextEncoder().encode(
    JSON.stringify([walletId, amount, method, destination.trim()]),
  );
  const bytes = await crypto.subtle.digest("SHA-256", data);
  const slot = Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const key = await pendingKey(slot);
  return { key, confirm: () => pendingKey(slot, key) };
}
