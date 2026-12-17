/* Work Order Evidence app - screens and behaviour. */
(function () {
  const C = WO.config, L = C.limits;
  const ICLOUD_TIP = 'No signal: only photos stored on this device can be added. Photos kept in iCloud (older photos, if "Optimise iPhone Storage" is on) will not come through until you have signal. Photos you took on this device today will work.';
  const $app = document.getElementById('app');
  const S = { screen: 'home', job: null, parent: null, jobs: [], busy: null, errors: [], recording: null };
  const urlCache = new Map();
  let saveTimer = null;

  // ---------- utils ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const settings = () => WO.store.getSettings();
  function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
  function setPath(o, p, v) { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; }
  function toast(msg, ms) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms || 3500);
  }
  function busy(msg) { S.busy = msg; const b = document.getElementById('busy'); b.querySelector('.msg').textContent = msg || ''; b.classList.toggle('show', !!msg); }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }
  async function saveNow() {
    clearTimeout(saveTimer);
    if (S.job) await WO.store.saveJob(S.job);
  }
  async function blobUrl(blobId) {
    if (urlCache.has(blobId)) return urlCache.get(blobId);
    const b = await WO.store.getBlob(blobId);
    const u = b ? URL.createObjectURL(b) : '';
    urlCache.set(blobId, u);
    return u;
  }
  const siteName = code => (C.sites.find(s => s.code === code) || {}).name || '';
  const mb = b => (b / 1048576).toFixed(1) + ' MB';

  // ---------- new jobs ----------
  function newReport() {
    const st = settings();
    return {
      id: WO.store.uid('j_'), type: 'report', status: 'draft', created: new Date().toISOString(),
      woNumber: '', woDescription: '', site: st.lastSite || '', siteOtherCode: '', siteOtherName: '',
      dateCompleted: today(), completedBy: st.defaultName || '',
      tasksComplete: 'yes', notCompleteReason: '', workDone: '',
      labour: [{ name: st.defaultName || '', kind: 'E', hours: '' }],
      materials: [{ desc: '', qty: '' }], plant: [{ desc: '', qty: '', hours: '', hired: false }],
      reviewWhat: '', reviewWho: '', outstandingNotes: '',
      photos: [], attachments: [], followUpNeeded: 'no', followUpIds: [], declaration: false, checklist: {}
    };
  }
  function newWR(parent) {
    const st = settings();
    return {
      id: WO.store.uid('j_'), type: 'wr', status: 'draft', created: new Date().toISOString(),
      parentId: parent ? parent.id : null, fuIndex: parent ? (parent.followUpIds.length + 1) : null,
      site: parent ? parent.site : (st.lastSite || ''), siteOtherCode: '', siteOtherName: '',
      dateCompleted: parent ? parent.dateCompleted : today(), originalWO: '',
      title: '', scope: '', location: '', object: '', priority: '', trades: [], people: '', timeReq: '', isolation: 'None',
      spares: [{ qty: '', desc: '', notes: '' }], notes: '',
      submittedBy: parent ? parent.completedBy : (st.defaultName || ''),
      photos: [], attachments: [], realWrNumber: '', checklist: {}
    };
  }

  // ---------- navigation ----------
  async function go(screen, job, parent) {
    await saveNow();
    S.screen = screen; S.job = job || null; S.parent = parent || null; S.errors = [];
    if (screen === 'home') S.jobs = await WO.store.allJobs();
    await render();
    window.scrollTo(0, 0);
  }

  // ---------- render ----------
  async function render() {
    const keepScroll = window.scrollY;
    let html = '';
    if (S.screen === 'home') html = renderHome();
    else if (S.screen === 'report') html = await renderReport();
    else if (S.screen === 'wr') html = await renderWR();
    else if (S.screen === 'outputs') html = await renderOutputs();
    else if (S.screen === 'settings') html = await renderSettings();
    $app.innerHTML = renderTopbar() + `<main>${html}</main>`;
    window.scrollTo(0, keepScroll);
    document.querySelectorAll('textarea').forEach(autoGrow);
  }

  function renderTopbar() {
    const online = navigator.onLine;
    const back = S.screen !== 'home'
      ? `<button class="tb-btn" data-act="back" aria-label="Back">&larr; ${S.screen === 'wr' && S.parent ? 'Report' : 'Home'}</button>` : `<span class="brand">${esc(C.appName)}</span>`;
    return `<header class="topbar">${back}
      <span class="chip ${online ? 'ok' : 'off'}">${online ? 'Online' : 'No signal'}</span>
      ${S.screen === 'home' ? '<button class="tb-btn" data-act="settings" aria-label="Settings">Settings</button>' : '<span></span>'}
    </header>`;
  }

  // Message text for the share menu / Teams,
  // e.g. "WO99002 - Inspect and service generator - Work Order Completion Report (Part 1 of 2)".
  function shareTitle(fileName, desc) {
    const n = fileName.replace(/\.pdf$/i, '');
    const ref = n.startsWith('WR_') ? n.replace(/_WorkRequest.*$/, '') : n.split('_')[0];
    const d = desc ? ` - ${desc}` : '';
    const part = (n.match(/_Part(\d+)of(\d+)$/) || []);
    const partTxt = part.length ? ` (Part ${part[1]} of ${part[2]})` : '';
    if (/_Report(_Part\d+of\d+)?$/.test(n)) return `${ref}${d} - Work Order Completion Report${partTxt}`;
    if (/_WorkRequest(_Part\d+of\d+)?$/.test(n)) return `${ref}${d} - Work Request${partTxt}`;
    const att = n.match(/_Attachment(\d+)$/);
    if (att) return `${ref}${d} - Attachment ${att[1]}`;
    return n;
  }

  // In-app PDF viewer. iPhone/iPad home-screen apps can't open a PDF in a new tab, and their built-in
  // PDF display only shows page 1, so every page is drawn here with pdf.js (bundled, works offline).
  let _pdfjs;
  async function loadPdfjs() {
    if (!_pdfjs) {
      _pdfjs = await import(new URL('vendor/pdf.min.mjs', location.href).href);
      _pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href;
    }
    return _pdfjs;
  }

  async function showViewer(file) {
    const v = document.createElement('div');
    v.className = 'viewer';
    v.innerHTML = `<div class="viewer-bar"><button type="button" class="tb-btn" data-v="close">&larr; Close</button>
      <span class="viewer-name">${esc(shareTitle(file.name, file.desc))}<small class="viewer-count"></small></span>
      <button type="button" class="tb-btn" data-v="share">Share</button></div>
      <div class="viewer-pages"><p class="viewer-msg">Opening...</p></div>`;
    document.body.appendChild(v);
    const box = v.querySelector('.viewer-pages'), count = v.querySelector('.viewer-count');
    let doc = null, obs = null, url = null;
    v.addEventListener('click', async e => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      if (b.dataset.v === 'close') {
        if (obs) obs.disconnect();
        if (doc) doc.destroy();
        if (url) URL.revokeObjectURL(url);
        v.remove();
      } else { try { await WO.send.share([file], shareTitle(file.name, file.desc)); } catch (err) { if (err && err.name !== 'AbortError') toast('Share failed: ' + err.message, 6000); } }
    });
    try {
      const pdfjs = await loadPdfjs();
      doc = await pdfjs.getDocument({ data: new Uint8Array(await file.blob.arrayBuffer()), isEvalSupported: false }).promise;
      box.innerHTML = '';
      const cssW = Math.min(box.clientWidth - 16, 900);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const slots = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = cssW / vp1.width;
        const slot = document.createElement('div');
        slot.className = 'viewer-page'; slot.dataset.n = i;
        slot.style.width = cssW + 'px'; slot.style.height = Math.round(vp1.height * scale) + 'px';
        box.appendChild(slot);
        slots.push({ slot, page, scale, drawn: false, task: null });
      }
      count.textContent = ` Â· ${doc.numPages} page${doc.numPages > 1 ? 's' : ''}`;
      const draw = async s => {
        if (s.drawn) return; s.drawn = true;
        const vp = s.page.getViewport({ scale: s.scale * dpr });
        const c = document.createElement('canvas');
        c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        c.style.width = '100%'; c.style.height = '100%';
        s.task = s.page.render({ canvasContext: c.getContext('2d'), viewport: vp });
        try { await s.task.promise; s.slot.replaceChildren(c); } catch (err) { s.drawn = false; }
      };
      const release = s => { // free memory for pages far off screen (iPhones have little canvas memory)
        if (!s.drawn) return;
        if (s.task) s.task.cancel();
        const c = s.slot.querySelector('canvas'); if (c) { c.width = c.height = 0; }
        s.slot.replaceChildren(); s.drawn = false;
      };
      obs = new IntersectionObserver(entries => entries.forEach(en => {
        const s = slots[+en.target.dataset.n - 1];
        if (en.isIntersecting) draw(s); else release(s);
      }), { root: box, rootMargin: '1500px 0px' });
      slots.forEach(s => obs.observe(s.slot));
    } catch (err) {
      // fallback: the device's own PDF display (may show page 1 only on iPhone)
      url = URL.createObjectURL(file.blob);
      box.innerHTML = `<p class="viewer-msg">Could not draw the pages here (${esc(err && err.message || 'error')}). Use Share to open it in another app.</p><iframe title="PDF preview" src="${url}"></iframe>`;
    }
  }

  // What the job is for: the Work Order Description (report) or the Work Description (work request).
  function jobDesc(j) {
    return String((j.type === 'report' ? j.woDescription : j.title) || '').trim().replace(/\s+/g, ' ');
  }

  function jobTitle(j) {
    if (j.type === 'report') return (j.woNumber ? 'WO' + String(j.woNumber).replace(/^WO/i, '') : 'Report (no WO no.)');
    return j.title || 'Work Request';
  }

  function renderHome() {
    const top = S.jobs.filter(j => !j.parentId).sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
    const drafts = top.filter(j => j.status === 'draft');
    const ready = top.filter(j => j.status === 'built');
    const sent = top.filter(j => j.status === 'sent');
    const card = j => {
      const site = j.site === 'OTHER' ? (j.siteOtherCode || 'Other') : (j.site || 'No site');
      const kind = j.type === 'report' ? 'Report' : 'Work Request';
      const when = j.status === 'sent' ? `Sent ${WO.pdf.fmtDate(j.sentAt, true)}` : j.status === 'built' ? `Built ${WO.pdf.fmtDate(j.builtAt, true)}` : `Edited ${WO.pdf.fmtDate(j.updated, true)}`;
      return `<button class="job-card" data-act="open" data-id="${j.id}">
        <span class="jc-title">${esc(jobTitle(j))}${j.type === 'report' && jobDesc(j) ? ` <span class="jc-desc">&ndash; ${esc(jobDesc(j))}</span>` : ''}</span>
        <span class="jc-sub">${kind} &middot; ${esc(site)} &middot; ${(j.photos || []).length} photos</span>
        <span class="jc-when">${esc(when)}</span></button>`;
    };
    const list = (title, arr, empty) => `<h2>${title}</h2>${arr.length ? `<div class="cards">${arr.map(card).join('')}</div>` : `<p class="muted">${empty}</p>`}`;
    return `
      <div class="start">
        <button class="big primary" data-act="new-report"><span class="big-ico">&#128203;</span>Work Order Completion Report</button>
        <button class="big" data-act="new-wr"><span class="big-ico">&#128295;</span>Work Request only</button>
      </div>
      ${ready.length ? `<div class="banner warn">${ready.length} job${ready.length > 1 ? 's' : ''} built and waiting to be sent or shared.</div>` : ''}
      ${list('Drafts', drafts, 'No drafts.')}
      ${list('Ready to send / share', ready, 'Nothing waiting.')}
      ${list('Sent (kept ' + L.cleanupDays + ' days)', sent, 'Nothing sent yet.')}`;
  }

  // ----- shared editor pieces -----
  function field(label, path, opts) {
    opts = opts || {};
    const v = getPath(S.job, path) || '';
    const req = opts.required ? ' <span class="req">*</span>' : '';
    if (opts.area) {
      return `<label class="fld"><span class="lbl">${label}${req}</span>
        <div class="area-wrap"><textarea data-bind="${path}" rows="${opts.rows || 3}" placeholder="${esc(opts.ph || '')}">${esc(v)}</textarea>
        <button type="button" class="mic ${S.recording === path ? 'rec' : ''}" data-act="mic" data-path="${path}" aria-label="Dictate">${S.recording === path ? '&#9632;' : '&#127908;'}</button></div></label>`;
    }
    const input = `<input data-bind="${path}" type="${opts.type || 'text'}" value="${esc(opts.prefix ? stripPrefix(v, opts.prefix) : v)}" placeholder="${esc(opts.ph || '')}" ${opts.list ? `list="${opts.list}"` : ''} ${opts.mode ? `inputmode="${opts.mode}"` : ''} ${opts.prefix ? `data-prefix="${opts.prefix}"` : ''} autocomplete="off">`;
    return `<label class="fld"><span class="lbl">${label}${req}</span>
      ${opts.prefix ? `<span class="pfx-wrap"><span class="pfx">${opts.prefix}</span>${input}</span>` : input}</label>`;
  }
  // The WO is shown fixed in front of the box, so only the number is stored.
  // If someone types "WO 12345" anyway, the extra WO is dropped.
  function stripPrefix(v, prefix) {
    return String(v || '').replace(new RegExp('^\\s*' + prefix + '[\\s\\-:#]*', 'i'), '').trim();
  }
  function chips(path, options, opts) {
    opts = opts || {};
    const cur = getPath(S.job, path);
    return `<div class="chips">${options.map(o => {
      const val = typeof o === 'object' ? o.v : o, lab = typeof o === 'object' ? o.l : o;
      const on = opts.multi ? (cur || []).includes(val) : cur === val;
      return `<button type="button" class="chipbtn ${on ? 'on' : ''}" data-act="${opts.multi ? 'toggle' : 'set'}" data-path="${path}" data-value="${esc(val)}">${esc(lab)}</button>`;
    }).join('')}</div>`;
  }
  function siteTiles() {
    const cur = S.job.site;
    return `<div class="tiles">${C.sites.map(s => `<button type="button" class="tile ${cur === s.code ? 'on' : ''}" data-act="set" data-path="site" data-value="${s.code}">
        <b>${s.code}</b><span>${esc(s.name)}</span></button>`).join('')}
      <button type="button" class="tile ${cur === 'OTHER' ? 'on' : ''}" data-act="set" data-path="site" data-value="OTHER"><b>OTHER</b><span>Type a site</span></button></div>
      ${cur === 'OTHER' ? `<div class="row2">${field('Site code (short, capitals)', 'siteOtherCode', { required: true })}${field('Site name', 'siteOtherName')}</div>` : ''}`;
  }
  function crewList() {
    return `<datalist id="crew">${settings().crew.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  }
  function rows(path, cols, template) {
    const arr = getPath(S.job, path) || [];
    return `<div class="rows">${arr.map((r, i) => `<div class="rowline">${cols.map(c => {
      if (c.type === 'ec') return chipsInline(`${path}.${i}.${c.key}`, [{ v: 'E', l: 'Employee' }, { v: 'C', l: 'Contractor' }]);
      if (c.type === 'bool') return `<label class="chk"><input type="checkbox" data-bind="${path}.${i}.${c.key}" ${r[c.key] ? 'checked' : ''}> ${c.label}</label>`;
      return `<input class="${c.cls || ''}" data-bind="${path}.${i}.${c.key}" value="${esc(r[c.key])}" placeholder="${esc(c.label)}" ${c.list ? `list="${c.list}"` : ''} ${c.mode ? `inputmode="${c.mode}"` : ''} autocomplete="off">`;
    }).join('')}<button type="button" class="x" data-act="row-del" data-path="${path}" data-i="${i}" aria-label="Remove">&times;</button></div>`).join('')}
      <button type="button" class="link" data-act="row-add" data-path="${path}" data-tpl='${esc(JSON.stringify(template))}'>+ Add line</button></div>`;
  }
  function chipsInline(path, options) {
    const cur = getPath(S.job, path);
    return `<span class="chips inline">${options.map(o => `<button type="button" class="chipbtn sm ${cur === o.v ? 'on' : ''}" data-act="set" data-path="${path}" data-value="${o.v}">${o.l}</button>`).join('')}</span>`;
  }

  async function photoSection(isWR) {
    const ph = S.job.photos;
    const total = ph.reduce((a, p) => a + (p.size || 0), 0);
    const parts = Math.max(1, Math.ceil(ph.length / L.maxPhotosPerPdf));
    let info = `${ph.length} photo${ph.length === 1 ? '' : 's'} &middot; about ${mb(total)}`;
    if (!isWR && ph.length > L.maxPhotosPerPdf) info += ` &middot; will be split into ${parts}+ PDFs (25 photos / 10 MB each)`;
    if (!isWR && ph.length && ph.length < L.reportMinPhotosHint) info += ` &middot; aim for at least ${L.reportMinPhotosHint}`;
    const cards = [];
    for (let i = 0; i < ph.length; i++) {
      const p = ph[i];
      const url = await blobUrl(p.blobId);
      cards.push(`<div class="pcard">
        <img src="${url}" alt="Photo ${i + 1}" loading="lazy">
        <div class="pbody">
          <div class="phead"><b>P${String(i + 1).padStart(2, '0')}</b>
            <span class="muted sm">${p.taken ? WO.pdf.fmtDate(p.taken, true) + (p.takenSource === 'file date' ? ' (file date)' : '') : 'no time'}${p.gps ? ' &middot; GPS' : ''}${p.fromParentPhotoId ? ' &middot; from report' : ''}</span></div>
          <div class="chips">${C.photoTags.map(t => `<button type="button" class="chipbtn sm ${p.tag === t ? 'on' : ''}" data-act="ptag" data-i="${i}" data-value="${t}">${C.photoTagLabels[t]}</button>`).join('')}</div>
          <input data-bind="photos.${i}.caption" value="${esc(p.caption)}" placeholder="Caption (optional) e.g. corroded bracket, east wall">
          <div class="pctl"><button type="button" data-act="pup" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">&uarr;</button>
            <button type="button" data-act="pdown" data-i="${i}" ${i === ph.length - 1 ? 'disabled' : ''} aria-label="Move down">&darr;</button>
            <button type="button" class="danger" data-act="pdel" data-i="${i}">Remove</button></div>
        </div></div>`);
    }
    let fromParent = '';
    if (isWR && S.parent && S.parent.photos.length) {
      const chosen = new Set(ph.map(p => p.fromParentPhotoId).filter(Boolean));
      const thumbs = [];
      for (let i = 0; i < S.parent.photos.length; i++) {
        const pp = S.parent.photos[i];
        thumbs.push(`<button type="button" class="thumb ${chosen.has(pp.id) ? 'on' : ''}" data-act="from-parent" data-i="${i}">
          <img src="${await blobUrl(pp.blobId)}" alt=""><span>P${String(i + 1).padStart(2, '0')}${pp.tag ? ' ' + C.photoTagLabels[pp.tag] : ''}</span></button>`);
      }
      fromParent = `<details ${chosen.size ? '' : 'open'}><summary>Use photos from the report (tap to add or remove)</summary><div class="thumbs">${thumbs.join('')}</div></details>`;
    }
    return `<section class="card"><h3>Photos</h3>
      ${isWR ? `<p class="hint">At least ${L.wrMinPhotos} photos: one <b>wide shot</b> showing where it is, and one <b>close-up</b> of the problem. Up to ${L.wrMaxPhotos}.</p>` :
        `<p class="hint">Pick the photos from your gallery. Tag each one. They are sorted by the time they were taken; use the arrows to change the order.</p>`}
      ${fromParent}
      <div class="btnrow"><button type="button" class="btn primary" data-act="pick" data-input="in-photos">+ Add photos from gallery</button>
        ${ph.length > 1 ? '<button type="button" class="btn" data-act="psort">Sort by time taken</button>' : ''}</div>
      ${navigator.onLine ? '' : `<p class="warn sm">${ICLOUD_TIP}</p>`}
      <p class="muted sm">${info}</p>
      <div class="pgrid">${cards.join('')}</div></section>`;
  }

  function attachSection() {
    const at = S.job.attachments;
    return `<section class="card"><h3>Attach documents <span class="muted sm">(optional)</span></h3>
      <p class="hint">Contractor reports, test certificates, service sheets. PDFs or photos/scans of paper pages. Word and Excel files: ask for a PDF.</p>
      <div class="btnrow">
        <button type="button" class="btn" data-act="pick" data-input="in-pdf">+ Add PDF</button>
        <button type="button" class="btn" data-act="pick" data-input="in-scan-cam">Scan paper (camera)</button>
        <button type="button" class="btn" data-act="pick" data-input="in-scan-gal">Pages from gallery</button>
      </div>
      ${at.map((a, i) => `<div class="att"><div><b>Attachment ${i + 1}</b> &middot; ${esc(a.name)}<br>
        <span class="muted sm">${a.kind === 'pdf' ? 'PDF' : 'Scanned'} &middot; ${a.pages} page${a.pages === 1 ? '' : 's'} &middot; ${mb(a.size)}${a.encrypted ? ' &middot; locked PDF: will be sent as a separate file' : ''}</span>
        <input data-bind="attachments.${i}.title" value="${esc(a.title)}" placeholder="Describe it, e.g. ABC Electrical test report"></div>
        <button type="button" class="x" data-act="adel" data-i="${i}" aria-label="Remove">&times;</button></div>`).join('')}
    </section>`;
  }

  function errorsBox() {
    return S.errors.length ? `<div class="banner err"><b>Before building, please fix:</b><ul>${S.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '';
  }

  // ----- report editor -----
  async function renderReport() {
    const j = S.job;
    const fus = [];
    for (const id of j.followUpIds) { const f = await WO.store.getJob(id); if (f) fus.push(f); }
    const fuCards = fus.map((f, i) => {
      const ok = wrProblems(f).length === 0;
      return `<div class="fu"><button type="button" class="job-card" data-act="open-fu" data-id="${f.id}">
        <span class="jc-title">FU${i + 1}: ${esc(f.title || (f.scope || '').split('\n')[0] || 'New work request')}</span>
        <span class="jc-sub">${(f.photos || []).length} photos &middot; ${ok ? 'Ready' : 'Needs scope, location and 2+ photos'}</span></button>
        <button type="button" class="x" data-act="del-fu" data-id="${f.id}" aria-label="Delete">&times;</button></div>`;
    }).join('');
    return `${crewList()}
      <h1>Work Order Completion Report</h1>
      ${errorsBox()}
      <section class="card"><h3>Job</h3>
        <div class="row2">${field('Work Order No.', 'woNumber', { required: true, ph: '99001', mode: 'numeric', prefix: 'WO' })}${field('Date completed', 'dateCompleted', { type: 'date' })}</div>
        ${field('Work Order Description', 'woDescription', { ph: 'As shown on the work order' })}
        ${field('Completed by', 'completedBy', { list: 'crew', required: true })}
      </section>
      <section class="card"><h3>Site <span class="req">*</span></h3>${siteTiles()}</section>
      <section class="card"><h3>Work completion</h3>
        <span class="lbl">All tasks completed as per the job instruction?</span>
        ${chips('tasksComplete', [{ v: 'yes', l: 'Yes' }, { v: 'no', l: 'No' }])}
        ${j.tasksComplete === 'no' ? field('Reason not completed', 'notCompleteReason', { area: true, rows: 2 }) : ''}
        ${field('Actual work done', 'workDone', { area: true, rows: 5, required: true, ph: 'What was done, what was found, readings, condition...' })}
      </section>
      <section class="card"><h3>Labour</h3>${rows('labour', [{ key: 'name', label: 'Name', list: 'crew' }, { key: 'kind', type: 'ec' }, { key: 'hours', label: 'Hours', mode: 'decimal', cls: 'short' }], { name: '', kind: 'E', hours: '' })}</section>
      <section class="card"><h3>Materials used</h3>${rows('materials', [{ key: 'desc', label: 'Description' }, { key: 'qty', label: 'Qty', cls: 'short' }], { desc: '', qty: '' })}</section>
      <section class="card"><h3>Plant, equipment & tools worth noting</h3>${rows('plant', [{ key: 'desc', label: 'Description' }, { key: 'qty', label: 'Qty', cls: 'short' }, { key: 'hours', label: 'Hours', cls: 'short', mode: 'decimal' }, { key: 'hired', type: 'bool', label: 'Hired' }], { desc: '', qty: '', hours: '', hired: false })}</section>
      ${await photoSection(false)}
      ${attachSection()}
      <section class="card"><h3>Follow-up work</h3>
        <span class="lbl">Follow-up work identified?</span>
        ${chips('followUpNeeded', [{ v: 'no', l: 'No' }, { v: 'yes', l: 'Yes' }])}
        ${j.followUpNeeded === 'yes' ? `<p class="hint">Each follow-up becomes its own Work Request PDF with photos, linked to this report (WO-FU1, FU2...). You raise it in Dynaway and attach the PDF.</p>
          ${fuCards}<button type="button" class="btn primary" data-act="add-fu">+ Add work request</button>` : ''}
        ${field('Other outstanding notes (optional)', 'outstandingNotes', { area: true, rows: 2 })}
        <details ${j.reviewWhat || j.reviewWho ? 'open' : ''}><summary>Review required? (optional)</summary>
          ${field('What needs to be reviewed', 'reviewWhat', { area: true, rows: 2 })}${field('By whom', 'reviewWho')}</details>
      </section>
      <section class="card"><h3>Sign-off</h3>
        <label class="chk big"><input type="checkbox" data-bind="declaration" ${j.declaration ? 'checked' : ''}> I confirm this report and these photos are a true record of the work completed.</label>
      </section>
      <button type="button" class="big primary build" data-act="build">Build PDF${j.followUpIds.length ? 's' : ''}</button>
      <p class="muted sm center">Works with no signal. Files are kept on this device until sent.</p>
      <button type="button" class="link danger center-block" data-act="delete-job">Delete this draft</button>`;
  }

  // ----- work request editor -----
  async function renderWR() {
    const j = S.job, p = S.parent;
    return `${crewList()}
      <h1>${p ? `Follow-up Work Request FU${j.fuIndex}` : 'Work Request'}</h1>
      ${p ? `<p class="muted">Raised from WO${esc(String(p.woNumber || '?').replace(/^WO/i, ''))} &middot; ${esc(p.site === 'OTHER' ? p.siteOtherCode : p.site)} ${esc(siteName(p.site))}</p>` : ''}
      ${errorsBox()}
      <section class="card"><h3>What and where</h3>
        ${field('Short title', 'title', { ph: 'e.g. Replace corroded handrail at valve house' })}
        ${field('Scope: what needs to be done and why', 'scope', { area: true, rows: 5, required: true, ph: 'Describe the problem, what work is needed, and why it matters' })}
        ${field('Location on site', 'location', { area: true, rows: 2, required: true, ph: 'e.g. Valve house east wall, beside the 240V GPO' })}
        ${field('Object / asset (if known)', 'object')}
        ${p ? '' : `<div class="row2">${field('Original WO (optional)', 'originalWO', { mode: 'numeric', prefix: 'WO' })}${field('Date raised', 'dateCompleted', { type: 'date' })}</div>`}
      </section>
      ${p ? '' : `<section class="card"><h3>Site <span class="req">*</span></h3>${siteTiles()}</section>`}
      <section class="card"><h3>Planning details</h3>
        <span class="lbl">Priority</span>${chips('priority', ['1', '2', '3', '4'])}
        <span class="lbl">Trades needed</span>${chips('trades', C.trades, { multi: true })}
        <span class="lbl">People needed</span>${chips('people', ['1', '2', '3', '4'])}
        <span class="lbl">Time estimate</span>${chips('timeReq', C.timeOptions)}
        <span class="lbl">Isolation</span>${chips('isolation', C.isolationOptions)}
      </section>
      <section class="card"><h3>Spares & materials likely needed</h3>${rows('spares', [{ key: 'qty', label: 'Qty', cls: 'short' }, { key: 'desc', label: 'Description' }, { key: 'notes', label: 'Notes' }], { qty: '', desc: '', notes: '' })}</section>
      ${await photoSection(true)}
      ${attachSection()}
      <section class="card"><h3>Notes & submitter</h3>
        ${field('Other notes (optional)', 'notes', { area: true, rows: 2 })}
        ${field('Submitted by', 'submittedBy', { list: 'crew' })}
      </section>
      ${p ? `<button type="button" class="big primary" data-act="back">Done - back to report</button>
             <p class="muted sm center">This request is built together with the report.</p>`
          : `<button type="button" class="big primary build" data-act="build">Build Work Request PDF</button>
             <button type="button" class="link danger center-block" data-act="delete-job">Delete this draft</button>`}`;
  }

  // ----- outputs -----
  async function renderOutputs() {
    const j = S.job;
    const kids = await WO.send.childJobs(j);
    const files = [...(j.outputs || []), ...kids.flatMap(k => k.outputs || [])];
    const auto = WO.send.autoSendReady();
    const status = j.status === 'sent'
      ? `<div class="banner ok">Sent ${esc(WO.pdf.fmtDate(j.sentAt, true))}. A Teams message with the files is on its way to you.</div>`
      : auto ? `<div class="banner warn">Waiting for signal. These files send automatically when you are back in reception with the app open.</div>`
        : `<div class="banner warn">Automatic sending is not set up yet (needs WaterNSW IT). Use <b>Share all</b> to send them to your Teams chat, Files or email.</div>`;
    const checks = [];
    if (j.type === 'report') checks.push({ k: 'note', t: `Attach the report to WO${String(j.woNumber).replace(/^WO/i, '')} as a Note in Dynaway` });
    kids.forEach(k => checks.push({ k: 'wr' + k.fuIndex, t: `Raise WO${String(j.woNumber).replace(/^WO/i, '')}-FU${k.fuIndex} as a Work Request in Dynaway and attach its PDF` }));
    if (j.type === 'wr') checks.push({ k: 'wr', t: 'Raise this Work Request in Dynaway and attach the PDF' });
    return `<h1>Ready</h1>${status}
      <section class="card"><h3>Files (${files.length})</h3>
        ${files.map((f, i) => `<div class="file"><div><b>${esc(f.name)}</b><br><span class="muted sm">${mb(f.size)}${f.size > L.hardBytes ? ' &middot; over 10 MB (original attachment)' : ''}</span></div>
          <div class="btnrow tight"><button type="button" class="btn sm" data-act="open-file" data-i="${i}">Open</button><button type="button" class="btn sm" data-act="share-one" data-i="${i}">Share</button></div></div>`).join('')}
        <button type="button" class="big primary" data-act="share-all">Share all</button>
      </section>
      <section class="card"><h3>Back in reception</h3>
        ${checks.map(c => `<label class="chk"><input type="checkbox" data-bind="checklist.${c.k}" ${j.checklist && j.checklist[c.k] ? 'checked' : ''}> ${esc(c.t)}</label>`).join('')}
        ${kids.map(k => `<label class="fld"><span class="lbl">Dynaway Work Request no. for FU${k.fuIndex} (optional)</span>
          <input data-kid="${k.id}" value="${esc(k.realWrNumber)}" inputmode="numeric"></label>`).join('')}
        ${j.status !== 'sent' ? '<button type="button" class="btn" data-act="mark-uploaded">Mark as uploaded</button>' : ''}
      </section>
      <button type="button" class="link center-block" data-act="rebuild">Edit and rebuild</button>`;
  }

  async function renderSettings() {
    const st = settings();
    let est = '';
    try { const e = await navigator.storage.estimate(); est = `${mb(e.usage || 0)} used on this device`; } catch (e) { /* not supported */ }
    return `<h1>Settings</h1>
      <section class="card"><h3>Me</h3>
        <label class="fld"><span class="lbl">My name (fills in "Completed by")</span><input id="set-name" value="${esc(st.defaultName)}"></label></section>
      <section class="card"><h3>Crew list</h3><p class="hint">One name per line. Used for quick picking.</p>
        <textarea id="set-crew" rows="6">${esc(st.crew.join('\n'))}</textarea></section>
      <button type="button" class="big primary" data-act="save-settings">Save settings</button>
      <section class="card"><h3>About</h3>
        <p>${esc(C.appName)} v${esc(C.version)} &middot; ${esc(est)}</p>
        <p class="muted sm">Automatic sending: ${C.m365.enabled ? 'configured' : 'not set up yet (needs WaterNSW IT)'}.<br>
        Limits: ${L.maxPhotosPerPdf} photos and 10 MB per PDF. Sent jobs are removed after ${L.cleanupDays} days.</p></section>`;
  }

  // ---------- validation ----------
  function reportProblems(j) {
    const p = [];
    if (!String(j.woNumber).trim()) p.push('Work Order No. is missing');
    if (!j.site) p.push('Pick a site');
    if (j.site === 'OTHER' && !String(j.siteOtherCode).trim()) p.push('Type a site code for "Other"');
    if (!String(j.workDone).trim()) p.push('Actual work done is empty');
    if (!String(j.completedBy).trim()) p.push('Completed by is empty');
    if (j.tasksComplete === 'no' && !String(j.notCompleteReason).trim()) p.push('Give the reason tasks were not completed');
    if (!j.declaration) p.push('Tick the declaration');
    return p;
  }
  function wrProblems(j) {
    const p = [];
    if (!String(j.scope).trim()) p.push('Scope is empty');
    if (!String(j.location).trim()) p.push('Location on site is empty');
    if ((j.photos || []).length < L.wrMinPhotos) p.push(`Add at least ${L.wrMinPhotos} photos (wide shot + close-up)`);
    if (!j.parentId && !j.site) p.push('Pick a site');
    if (!j.parentId && j.site === 'OTHER' && !String(j.siteOtherCode).trim()) p.push('Type a site code for "Other"');
    return p;
  }

  // ---------- building ----------
  async function storeOutputs(job, outputs) {
    for (const o of (job.outputs || [])) await WO.store.deleteBlob(o.blobId);
    job.outputs = [];
    for (const o of outputs) {
      const blobId = await WO.store.putBlob(o.blob);
      job.outputs.push({ name: o.name, blobId, size: o.blob.size, kind: o.kind });
    }
  }

  async function build() {
    await saveNow();
    const j = S.job;
    const builtAt = new Date().toISOString();
    try {
      if (j.type === 'report') {
        const kids = await WO.send.childJobs(j);
        const probs = reportProblems(j);
        if (j.followUpNeeded === 'yes') kids.forEach((k, i) => wrProblems(k).forEach(e => probs.push(`FU${i + 1}: ${e}`)));
        S.errors = probs;
        if (probs.length) { await render(); window.scrollTo(0, 0); return; }
        const activeKids = j.followUpNeeded === 'yes' ? kids : [];
        activeKids.forEach((k, i) => { k.fuIndex = i + 1; k.site = j.site; k.siteOtherCode = j.siteOtherCode; k.siteOtherName = j.siteOtherName; k.dateCompleted = j.dateCompleted; });
        const fuInfo = activeKids.map(k => ({ ref: WO.pdf.names(k, j).ref, title: k.title, scope: k.scope }));
        const progress = m => busy(m);
        busy('Building report...');
        const rep = await WO.pdf.buildDocs(j, { progress, followUps: fuInfo, builtAt });
        await storeOutputs(j, rep.outputs);
        for (const k of activeKids) {
          busy(`Building work request FU${k.fuIndex}...`);
          const withRefs = Object.assign({}, k, { photos: k.photos.map(p => {
            const idx = j.photos.findIndex(pp => pp.id === p.fromParentPhotoId);
            return idx >= 0 ? Object.assign({}, p, { alsoIn: `also Report P${String(idx + 1).padStart(2, '0')}` }) : p;
          }) });
          const wr = await WO.pdf.buildDocs(withRefs, { progress, parent: j, builtAt });
          await storeOutputs(k, wr.outputs);
          k.status = 'built'; k.builtAt = builtAt;
          await WO.store.saveJob(k);
        }
        // follow-ups left as drafts when "No" is selected are kept but not built or sent
        for (const k of kids) if (!activeKids.includes(k)) { k.status = 'draft'; k.outputs = []; await WO.store.saveJob(k); }
      } else {
        const probs = wrProblems(j);
        S.errors = probs;
        if (probs.length) { await render(); window.scrollTo(0, 0); return; }
        if (!j.wrSeq) {
          const same = (await WO.store.allJobs()).filter(x => x.type === 'wr' && !x.parentId && x.id !== j.id && x.wrSeq && x.site === j.site && x.dateCompleted === j.dateCompleted);
          j.wrSeq = same.reduce((m, x) => Math.max(m, x.wrSeq), 0) + 1;
        }
        busy('Building work request...');
        const wr = await WO.pdf.buildDocs(j, { progress: m => busy(m), builtAt });
        await storeOutputs(j, wr.outputs);
      }
      j.status = 'built'; j.builtAt = builtAt; j.sentAt = null;
      const st = settings(); st.lastSite = j.site; if (!st.defaultName && (j.completedBy || j.submittedBy)) st.defaultName = j.completedBy || j.submittedBy; WO.store.saveSettings(st);
      await WO.store.saveJob(j);
      busy(null);
      await go('outputs', j);
      runQueue();
    } catch (e) {
      busy(null);
      console.error(e);
      toast('Could not build the PDF: ' + (e.message || e), 8000);
    }
  }

  async function runQueue() {
    const r = await WO.send.processQueue(() => { if (S.screen === 'home' || S.screen === 'outputs') refresh(); });
    if (r.sent) toast(`${r.sent} job${r.sent > 1 ? 's' : ''} sent to OneDrive / Teams`);
  }
  async function refresh() {
    if (S.job) S.job = await WO.store.getJob(S.job.id) || S.job;
    if (S.screen === 'home') S.jobs = await WO.store.allJobs();
    render();
  }

  // ---------- file pickers ----------
  async function addPhotos(files) {
    const isWR = S.job.type === 'wr';
    let list = Array.from(files);
    if (isWR && S.job.photos.length + list.length > L.wrMaxPhotos) {
      toast(`Work requests take up to ${L.wrMaxPhotos} photos. Only the first ${Math.max(0, L.wrMaxPhotos - S.job.photos.length)} were added.`, 5000);
      list = list.slice(0, Math.max(0, L.wrMaxPhotos - S.job.photos.length));
    }
    const failed = [];
    for (let i = 0; i < list.length; i++) {
      busy(`Processing photo ${i + 1} of ${list.length}...`);
      try {
        const r = await WO.images.processPhoto(list[i]);
        const blobId = await WO.store.putBlob(r.blob);
        S.job.photos.push({ id: WO.store.uid('p_'), blobId, size: r.blob.size, w: r.width, h: r.height, taken: r.taken, takenSource: r.takenSource, gps: r.gps, tag: '', caption: '', originalName: r.originalName, pickOrder: Date.now() + i });
      } catch (e) { failed.push(`${list[i].name || 'photo ' + (i + 1)} [${list[i].type || 'unknown type'}: ${e && e.message || e}]`); }
    }
    if (!S.job.manualOrder) sortByTime();
    busy(null);
    await saveNow();
    if (failed.length) toast(`${list.length - failed.length} of ${list.length} photos added. Could not read: ${failed.join('; ')}`, 10000);
    render();
  }
  function sortByTime() {
    S.job.photos.sort((a, b) => {
      if (a.taken && b.taken) return a.taken.localeCompare(b.taken);
      if (a.taken) return -1; if (b.taken) return 1;
      return (a.pickOrder || 0) - (b.pickOrder || 0);
    });
  }
  async function addPdf(files) {
    for (const f of Array.from(files)) {
      busy(`Checking ${f.name}...`);
      if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { toast(`${f.name} is not a PDF. Ask for a PDF, or attach it in Dynaway separately.`, 6000); continue; }
      const info = await WO.pdf.inspectPdf(f);
      const blobId = await WO.store.putBlob(f);
      S.job.attachments.push({ id: WO.store.uid('a_'), kind: 'pdf', blobId, name: f.name, title: f.name.replace(/\.pdf$/i, ''), pages: info.pages, encrypted: info.encrypted, size: f.size });
    }
    busy(null); await saveNow(); render();
  }
  async function addScan(files) {
    const list = Array.from(files);
    if (!list.length) return;
    const pages = [];
    let size = 0;
    for (let i = 0; i < list.length; i++) {
      busy(`Scanning page ${i + 1} of ${list.length}...`);
      try {
        const r = await WO.images.processScan(list[i]);
        const blobId = await WO.store.putBlob(r.blob);
        pages.push({ blobId, w: r.width, h: r.height }); size += r.blob.size;
      } catch (e) { toast(e.message, 5000); }
    }
    busy(null);
    if (!pages.length) return;
    const last = S.job.attachments[S.job.attachments.length - 1];
    const n = S.job.attachments.length;
    if (last && last.kind === 'scan' && confirm(`Add ${pages.length > 1 ? 'these pages' : 'this page'} to Attachment ${n} (${last.title || 'scanned document'})?\n\nOK = add to it, Cancel = start a new document`)) {
      last.scanPages.push(...pages); last.pages += pages.length; last.size += size;
    } else S.job.attachments.push({ id: WO.store.uid('a_'), kind: 'scan', scanPages: pages, name: 'Scanned document', title: '', pages: pages.length, size, encrypted: false });
    await saveNow(); render();
    toast('Scanned. Add a description so planners know what it is.');
  }

  // ---------- dictation ----------
  function mic(path) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (S.recording) { if (S._rec) S._rec.stop(); return; }
    if (!SR || !navigator.onLine) {
      toast(navigator.onLine ? 'Dictation button not supported here. Tap the microphone on the keyboard instead.' : 'No signal: tap the microphone on the keyboard to dictate instead.', 6000);
      const el = document.querySelector(`[data-bind="${path}"]`); if (el) el.focus();
      return;
    }
    const rec = new SR();
    rec.lang = 'en-AU'; rec.continuous = true; rec.interimResults = false;
    rec.onresult = ev => {
      let text = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) text += ev.results[i][0].transcript;
      if (!text) return;
      const cur = getPath(S.job, path) || '';
      const val = cur + (cur && !/\s$/.test(cur) ? ' ' : '') + text.trim();
      setPath(S.job, path, val);
      const el = document.querySelector(`[data-bind="${path}"]`);
      if (el) { el.value = val; autoGrow(el); }
      saveSoon();
    };
    rec.onerror = ev => { toast(ev.error === 'not-allowed' ? 'Microphone access is blocked. Use the keyboard microphone instead.' : 'Dictation stopped: ' + ev.error, 5000); };
    rec.onend = () => { S.recording = null; S._rec = null; render(); };
    S._rec = rec; S.recording = path;
    try { rec.start(); render(); } catch (e) { S.recording = null; toast('Could not start dictation.'); }
  }

  function autoGrow(el) { if (el.tagName !== 'TEXTAREA') return; el.style.height = 'auto'; el.style.height = Math.max(el.scrollHeight + 2, 60) + 'px'; }

  // ---------- events ----------
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.bind && S.job) {
      if (el.dataset.prefix) { const clean = stripPrefix(el.value, el.dataset.prefix); if (clean !== el.value) el.value = clean; }
      setPath(S.job, el.dataset.bind, el.type === 'checkbox' ? el.checked : el.value);
      if (el.tagName === 'TEXTAREA') autoGrow(el);
      saveSoon();
    }
    if (el.dataset.kid) {
      WO.store.getJob(el.dataset.kid).then(k => { if (k) { k.realWrNumber = el.value; WO.store.saveJob(k); } });
    }
  });
  document.addEventListener('change', async e => {
    const el = e.target;
    if (el.type === 'checkbox' && el.dataset.bind && S.job) { setPath(S.job, el.dataset.bind, el.checked); saveSoon(); }
    if (el.type === 'file' && el.files && el.files.length) {
      // iPhone/iPad: gallery picks are temporary files that can vanish once the picker is reset,
      // so copy each one into memory first and only clear the picker afterwards.
      const picked = Array.from(el.files);
      busy(`Reading ${picked.length} file${picked.length > 1 ? 's' : ''}...`);
      const files = [], unread = [];
      for (const f of picked) {
        try { files.push(new File([await f.arrayBuffer()], f.name || 'photo.jpg', { type: f.type, lastModified: f.lastModified })); }
        catch (err) { unread.push((f.name || 'file') + ' (' + (err && err.name || 'error') + ')'); }
      }
      busy(null);
      el.value = '';
      if (unread.length) toast(`Could not open: ${unread.join(', ')}`, 8000);
      if (!files.length) return;
      if (el.id === 'in-photos') await addPhotos(files);
      else if (el.id === 'in-pdf') await addPdf(files);
      else await addScan(files);
    }
  });

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, d = b.dataset, j = S.job;
    switch (act) {
      case 'back':
        if (S.screen === 'wr' && S.parent) { await saveNow(); const p = await WO.store.getJob(S.parent.id); await go('report', p); }
        else await go('home');
        break;
      case 'settings': await go('settings'); break;
      case 'new-report': { const r = newReport(); await WO.store.saveJob(r); await go('report', r); break; }
      case 'new-wr': { const w = newWR(null); await WO.store.saveJob(w); await go('wr', w); break; }
      case 'open': {
        const job = await WO.store.getJob(d.id);
        if (!job) break;
        if (job.status === 'draft') await go(job.type === 'report' ? 'report' : 'wr', job);
        else await go('outputs', job);
        break;
      }
      case 'set': setPath(j, d.path, d.value); if (d.path === 'site') toast(`${d.value === 'OTHER' ? 'Other site' : d.value + ' - ' + siteName(d.value)}`, 1500); saveSoon(); render(); break;
      case 'toggle': { const arr = getPath(j, d.path) || []; const i = arr.indexOf(d.value); if (i >= 0) arr.splice(i, 1); else arr.push(d.value); setPath(j, d.path, arr); saveSoon(); render(); break; }
      case 'row-add': getPath(j, d.path).push(JSON.parse(d.tpl)); saveSoon(); render(); break;
      case 'row-del': getPath(j, d.path).splice(+d.i, 1); saveSoon(); render(); break;
      case 'ptag': { const p = j.photos[+d.i]; p.tag = p.tag === d.value ? '' : d.value; saveSoon(); render(); break; }
      case 'pup': case 'pdown': {
        const i = +d.i, k = act === 'pup' ? i - 1 : i + 1;
        [j.photos[i], j.photos[k]] = [j.photos[k], j.photos[i]]; j.manualOrder = true; saveSoon(); render(); break;
      }
      case 'pdel': {
        const p = j.photos[+d.i];
        if (!confirm(`Remove photo P${String(+d.i + 1).padStart(2, '0')}?`)) break;
        j.photos.splice(+d.i, 1);
        if (!p.fromParentPhotoId) await deleteBlobIfUnused(p.blobId, j);
        saveSoon(); render(); break;
      }
      case 'psort': sortByTime(); j.manualOrder = false; saveSoon(); render(); break;
      case 'from-parent': {
        const pp = S.parent.photos[+d.i];
        const idx = j.photos.findIndex(p => p.fromParentPhotoId === pp.id);
        if (idx >= 0) j.photos.splice(idx, 1);
        else {
          if (j.photos.length >= L.wrMaxPhotos) { toast(`Up to ${L.wrMaxPhotos} photos per work request.`); break; }
          j.photos.push(Object.assign({}, pp, { id: WO.store.uid('p_'), fromParentPhotoId: pp.id }));
        }
        saveSoon(); render(); break;
      }
      case 'pick': document.getElementById(d.input).click(); break;
      case 'adel': {
        const a = j.attachments[+d.i];
        if (!confirm('Remove this attachment?')) break;
        j.attachments.splice(+d.i, 1);
        if (a.kind === 'pdf') await WO.store.deleteBlob(a.blobId); else for (const sp of a.scanPages) await WO.store.deleteBlob(sp.blobId);
        saveSoon(); render(); break;
      }
      case 'add-fu': {
        await saveNow();
        const w = newWR(j); j.followUpIds.push(w.id);
        await WO.store.saveJob(w); await WO.store.saveJob(j);
        await go('wr', w, j); break;
      }
      case 'open-fu': { await saveNow(); const w = await WO.store.getJob(d.id); await go('wr', w, j); break; }
      case 'del-fu': {
        if (!confirm('Delete this follow-up work request?')) break;
        j.followUpIds = j.followUpIds.filter(id => id !== d.id);
        await WO.store.deleteJob(d.id); await WO.store.saveJob(j); await WO.store.collectGarbage(); render(); break;
      }
      case 'mic': mic(d.path); break;
      case 'build': await build(); break;
      case 'delete-job': {
        if (!confirm('Delete this draft and its photos from this device?')) break;
        for (const id of (j.followUpIds || [])) await WO.store.deleteJob(id);
        await WO.store.deleteJob(j.id); await WO.store.collectGarbage();
        S.job = null; await go('home'); break;
      }
      case 'share-all': case 'share-one': case 'open-file': {
        const kids = await WO.send.childJobs(j);
        const metas = [...(j.outputs || []).map(o => ({ ...o, desc: jobDesc(j) })), ...kids.flatMap(k => (k.outputs || []).map(o => ({ ...o, desc: jobDesc(k) })))];
        const chosen = act === 'share-all' ? metas : [metas[+d.i]];
        const files = [];
        for (const m of chosen) files.push({ name: m.name, desc: m.desc, blob: await WO.store.getBlob(m.blobId) });
        if (act === 'open-file') { showViewer(files[0]); break; }
        try {
          const r = await WO.send.share(files, files.map(f => shareTitle(f.name, f.desc)).join('\n'));
          if (r === 'downloaded') toast('Saved to your Downloads folder.');
        } catch (err) { if (err && err.name !== 'AbortError') toast('Share failed: ' + err.message, 6000); }
        break;
      }
      case 'mark-uploaded': {
        const now = new Date().toISOString();
        j.uploadedMarkedAt = now; j.sentAt = j.sentAt || now; j.status = 'sent';
        for (const k of await WO.send.childJobs(j)) { k.status = 'sent'; k.sentAt = now; await WO.store.saveJob(k); }
        await WO.store.saveJob(j); toast(`Marked as uploaded. Removed from this device after ${L.cleanupDays} days.`); render(); break;
      }
      case 'rebuild': {
        if (!confirm('Go back to editing? You will need to build and send the PDFs again.')) break;
        j.status = 'draft'; j.sentAt = null; j.uploadedMarkedAt = null;
        for (const k of await WO.send.childJobs(j)) { k.status = 'draft'; k.sentAt = null; await WO.store.saveJob(k); }
        await WO.store.saveJob(j); await go(j.type === 'report' ? 'report' : 'wr', j); break;
      }
      case 'save-settings': {
        const st = settings();
        st.defaultName = document.getElementById('set-name').value.trim();
        st.crew = document.getElementById('set-crew').value.split('\n').map(s => s.trim()).filter(Boolean);
        WO.store.saveSettings(st); toast('Settings saved'); await go('home'); break;
      }
    }
  });

  async function deleteBlobIfUnused(blobId, job) {
    const jobs = await WO.store.allJobs();
    const used = jobs.some(x => x.id !== job.id && (x.photos || []).some(p => p.blobId === blobId)) || job.photos.some(p => p.blobId === blobId);
    if (!used) await WO.store.deleteBlob(blobId);
  }

  // iPhone/iPad with "Optimise iPhone Storage": photos kept only in iCloud can't be fetched with no signal,
  // and the picker then returns nothing (no error). Tell the tech why instead of failing silently.
  document.addEventListener('cancel', e => {
    const el = e.target;
    if (el && el.type === 'file' && /^in-(photos|scan-gal)$/.test(el.id) && !navigator.onLine) toast(ICLOUD_TIP, 9000);
  }, true);
  window.addEventListener('online', () => { render(); runQueue(); });
  window.addEventListener('offline', () => render());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); else runQueue(); });

  // ---------- start ----------
  (async function start() {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ignore */ }
    await WO.store.cleanup(L.cleanupDays);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(err => console.warn('Offline mode unavailable', err));
    }
    await go('home');
    runQueue();
  })();

  WO.app = { state: S, render, go };
})();
