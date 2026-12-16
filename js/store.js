/* On-device storage: jobs (reports and work requests) and blobs (photos, attachments, PDFs).
   Everything stays on the device in IndexedDB until it is sent and cleaned up. */
WO.store = (function () {
  const DB_NAME = 'wo-evidence';
  const DB_VERSION = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('jobs')) db.createObjectStore('jobs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(storeName, mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(storeName, mode);
      const store = t.objectStore(storeName);
      let result;
      Promise.resolve(fn(store)).then(r => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function reqP(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function uid(prefix) {
    return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  return {
    uid,
    saveJob(job) {
      job.updated = new Date().toISOString();
      return tx('jobs', 'readwrite', s => reqP(s.put(job)));
    },
    getJob(id) { return tx('jobs', 'readonly', s => reqP(s.get(id))); },
    allJobs() { return tx('jobs', 'readonly', s => reqP(s.getAll())); },
    deleteJob(id) { return tx('jobs', 'readwrite', s => reqP(s.delete(id))); },

    putBlob(blob, id) {
      const rec = { id: id || uid('b_'), blob, size: blob.size, type: blob.type };
      return tx('blobs', 'readwrite', s => reqP(s.put(rec))).then(() => rec.id);
    },
    getBlob(id) {
      return tx('blobs', 'readonly', s => reqP(s.get(id))).then(r => (r ? r.blob : null));
    },
    deleteBlob(id) { return tx('blobs', 'readwrite', s => reqP(s.delete(id))); },
    allBlobIds() { return tx('blobs', 'readonly', s => reqP(s.getAllKeys())); },

    // Remove blobs no longer referenced by any job.
    async collectGarbage() {
      const jobs = await this.allJobs();
      const used = new Set();
      jobs.forEach(j => {
        (j.photos || []).forEach(p => used.add(p.blobId));
        (j.attachments || []).forEach(a => used.add(a.blobId));
        (j.outputs || []).forEach(o => used.add(o.blobId));
      });
      const ids = await this.allBlobIds();
      for (const id of ids) if (!used.has(id)) await this.deleteBlob(id);
    },

    // Delete jobs that were sent/uploaded more than N days ago.
    async cleanup(days) {
      const cutoff = Date.now() - days * 86400000;
      const jobs = await this.allJobs();
      let removed = 0;
      for (const j of jobs) {
        const done = j.sentAt || j.uploadedMarkedAt;
        if (done && new Date(done).getTime() < cutoff) { await this.deleteJob(j.id); removed++; }
      }
      if (removed) await this.collectGarbage();
      return removed;
    },

    // Small settings kept in localStorage.
    getSettings() {
      try { return Object.assign({ crew: [], defaultName: '', lastSite: '' }, JSON.parse(localStorage.getItem('wo-settings') || '{}')); }
      catch (e) { return { crew: [], defaultName: '', lastSite: '' }; }
    },
    saveSettings(s) { localStorage.setItem('wo-settings', JSON.stringify(s)); }
  };
})();
