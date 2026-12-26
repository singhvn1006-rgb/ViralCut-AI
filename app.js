
/* ViralCut AI - Main Application */

window.ViralCutAI = (() => {

  const DB_NAME = "ViralCutAI";
  const DB_VERSION = 1;
  const STORE_NAME = "videos";
  const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB

  // Open local video database
  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // Save selected video
  async function saveVideo(file) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");

      transaction.objectStore(STORE_NAME).put(file, "sourceVideo");

      transaction.oncomplete = () => {
        db.close();
        resolve(true);
      };

      transaction.onerror = () => {
        db.close();
        reject(transaction.error);
      };
    });
  }

  // Get saved video
  async function getVideo() {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get("sourceVideo");

      request.onsuccess = () => {
        db.close();
        resolve(request.result || null);
      };

      request.onerror = () => {
        db.close();
        reject(request.error);
      };
    });
  }

  // Save editing settings
  function saveSettings(settings) {
    sessionStorage.setItem(
      "clipSettings",
      JSON.stringify(settings)
    );
  }

  // Read editing settings
  function getSettings() {
    try {
      return JSON.parse(
        sessionStorage.getItem("clipSettings") || "null"
      );
    } catch (error) {
      return null;
    }
  }

  // Convert file size into readable format
  function formatBytes(bytes) {
    if (!bytes) return "0 Bytes";

    const units = ["Bytes", "KB", "MB", "GB", "TB"];
    const index = Math.floor(Math.log(bytes) / Math.log(1024));

    return (
      (bytes / Math.pow(1024, index)).toFixed(2) +
      " " +
      units[index]
    );
  }

  // Read a large video in small chunks
  async function* readChunks(file) {
    if (!file) {
      throw new Error("No video file selected.");
    }

    for (
      let start = 0;
      start < file.size;
      start += CHUNK_SIZE
    ) {
      const end = Math.min(start + CHUNK_SIZE, file.size);
      const chunk = file.slice(start, end);

      yield await chunk.arrayBuffer();
    }
  }

  return {
    openDB,
    saveVideo,
    getVideo,
    saveSettings,
    getSettings,
    formatBytes,
    readChunks,
    CHUNK_SIZE
  };

})();
