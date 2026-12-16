/* Sending: the share menu (works now) and automatic upload to the user's OneDrive
   (switches on once WaterNSW IT registers the app; see config.m365).
   A Power Automate flow watching that OneDrive folder posts the Teams message and files a copy in SharePoint. */
WO.send = (function () {

  // ---- Share menu (iPhone / iPad / Windows) ----
  async function share(files, title) {
    const fileObjs = files.map(f => new File([f.blob], f.name, { type: 'application/pdf' }));
    if (navigator.canShare && navigator.canShare({ files: fileObjs })) {
      await navigator.share({ files: fileObjs, title, text: title });
      return 'shared';
    }
    // Fallback (older desktop browsers): save each file to Downloads.
    for (const f of fileObjs) download(f);
    return 'downloaded';
  }

  function download(file) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // ---- Automatic upload (Microsoft 365) ----
  function autoSendReady() {
    const c = WO.config.m365;
    return !!(c.enabled && c.clientId && WO.auth && WO.auth.isSignedIn && WO.auth.isSignedIn());
  }

  // Upload one file to /me/drive/root:/<folder>/<YYYY-MM>/<name>
  async function uploadToOneDrive(token, folder, name, blob) {
    const path = encodeURI(`${folder}/${name}`).replace(/#/g, '%23');
    const base = `https://graph.microsoft.com/v1.0/me/drive/root:/${path}`;
    if (blob.size < 4 * 1024 * 1024) {
      const r = await fetch(`${base}:/content?@microsoft.graph.conflictBehavior=replace`, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/pdf' }, body: blob
      });
      if (!r.ok) throw new Error(`Upload failed (${r.status})`);
      return r.json();
    }
    // large file: upload session in 3.75 MB chunks (multiple of 320 KB)
    const s = await fetch(`${base}:/createUploadSession`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } })
    });
    if (!s.ok) throw new Error(`Upload session failed (${s.status})`);
    const { uploadUrl } = await s.json();
    const CHUNK = 320 * 1024 * 12;
    let res;
    for (let start = 0; start < blob.size; start += CHUNK) {
      const end = Math.min(start + CHUNK, blob.size);
      res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${start}-${end - 1}/${blob.size}` },
        body: blob.slice(start, end)
      });
      if (!res.ok && res.status !== 202) throw new Error(`Upload chunk failed (${res.status})`);
    }
    return res.json();
  }

  // Send every built-but-unsent job. Quiet retries; returns a summary.
  async function processQueue(onChange) {
    if (!navigator.onLine || !autoSendReady()) return { sent: 0, skipped: true };
    const jobs = (await WO.store.allJobs()).filter(j => j.status === 'built' && !j.sentAt && !j.parentId);
    let sent = 0;
    for (const job of jobs) {
      try {
        const token = await WO.auth.getToken();
        const month = (job.builtAt || new Date().toISOString()).slice(0, 7);
        const folder = `${WO.config.m365.oneDriveFolder}/${month}`;
        const all = [job, ...(await childJobs(job))];
        for (const j of all) for (const o of (j.outputs || [])) {
          if (o.sentAt) continue;
          await uploadToOneDrive(token, folder, o.name, await WO.store.getBlob(o.blobId));
          o.sentAt = new Date().toISOString();
          await WO.store.saveJob(j);
        }
        const now = new Date().toISOString();
        for (const j of all) { j.sentAt = now; j.status = 'sent'; j.sendErrors = 0; await WO.store.saveJob(j); }
        sent++;
      } catch (e) {
        job.sendErrors = (job.sendErrors || 0) + 1;
        job.lastSendError = String(e.message || e);
        await WO.store.saveJob(job);
      }
      if (onChange) onChange();
    }
    return { sent };
  }

  async function childJobs(job) {
    const ids = job.followUpIds || [];
    const out = [];
    for (const id of ids) { const j = await WO.store.getJob(id); if (j) out.push(j); }
    // only follow-ups that were actually built belong with the report's files
    return job.status === 'draft' ? out : out.filter(j => j.status !== 'draft');
  }

  return { share, download, autoSendReady, processQueue, childJobs };
})();

/* Sign-in placeholder. When IT registers the app, this is replaced by Microsoft's
   sign-in library (MSAL) bundled with the app, using config.m365.clientId and tenantId. */
WO.auth = WO.auth || {
  isSignedIn: () => false,
  getToken: async () => { throw new Error('Microsoft 365 sign-in is not set up yet.'); }
};
