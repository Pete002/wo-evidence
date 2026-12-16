/* PDF builder: Work Order Report and Maintenance Work Request PDFs, built fully on the device.
   Rules: max 25 photos and max 10 MB per PDF; photos are compressed step by step (never below 1600 px)
   and the job is split into Part 1 of N when needed. Small attachments go inside, big ones go separate. */
WO.pdf = (function () {
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFHexString } = PDFLib;
  const A4 = [595.28, 841.89];
  const M = 36;
  const BLUE = rgb(0, 0.42, 0.71);
  const GREY = rgb(0.86, 0.86, 0.86);
  const DARK = rgb(0.15, 0.15, 0.15);
  const MID = rgb(0.45, 0.45, 0.45);
  const LINE = rgb(0.55, 0.55, 0.55);

  // ---------- helpers ----------
  const CP1252 = 'â‚¬â€šÆ’â€žâ€¦â€ â€¡Ë†â€°Å â€¹Å’Å½â€˜â€™â€œâ€â€¢â€“â€”Ëœâ„¢Å¡â€ºÅ“Å¾Å¸';
  function clean(s) {
    s = (s == null ? '' : String(s)).replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
    let out = '';
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (ch === '\n' || (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || CP1252.includes(ch)) out += ch;
      else if (ch === 'âœ“' || ch === 'âœ”') out += 'Yes';
      else out += '?';
    }
    return out;
  }
  const pad2 = n => String(n).padStart(2, '0');
  function fmtDate(iso, withTime) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    const s = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
    return withTime ? `${s} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : s;
  }
  function fmtYmd(ymd) { // 2026-12-14 -> 14/12/2026
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    return m ? `${m[3]}/${m[2]}/${m[1]}` : (ymd || '');
  }
  function mb(bytes) { return (bytes / 1048576).toFixed(1) + ' MB'; }
  function safe(s) { return String(s || '').trim().replace(/[^A-Za-z0-9-]+/g, '').toUpperCase(); }

  function siteOf(job) {
    if (job.site === 'OTHER') return { code: safe(job.siteOtherCode) || 'OTHER', name: job.siteOtherName || 'Other site', folder: '' };
    return WO.config.sites.find(s => s.code === job.site) || { code: job.site || 'SITE', name: job.site || '', folder: '' };
  }

  // ---------- naming ----------
  function names(job, parent) {
    const src = parent || job;
    const site = siteOf(src.type === 'report' ? src : job).code;
    const date = (parent ? parent.dateCompleted : job.dateCompleted) || new Date().toISOString().slice(0, 10);
    if (job.type === 'report') {
      const wo = 'WO' + safe(job.woNumber).replace(/^WO/, '');
      const base = `${wo}_${site}_${date}`;
      return { wo, site, date, base, ref: wo, kind: 'Report' };
    }
    // work request
    if (parent) {
      const wo = 'WO' + safe(parent.woNumber).replace(/^WO/, '');
      const ref = `${wo}-FU${job.fuIndex}`;
      return { wo, site, date, base: `${ref}_${site}_${date}`, ref, kind: 'WorkRequest' };
    }
    const ref = `WR_${site}_${date}_${pad2(job.wrSeq || 1)}`;
    const wo = job.originalWO ? 'WO' + safe(job.originalWO).replace(/^WO/, '') : '';
    return { wo, site, date, base: ref, ref, kind: 'WorkRequest' };
  }
  function photoName(base, idx, tag) {
    return `${base}_P${pad2(idx + 1)}${tag ? '_' + tag : ''}`;
  }

  // ---------- text layout ----------
  function wrap(text, font, size, maxW) {
    const out = [];
    clean(text).split('\n').forEach(para => {
      if (!para.trim()) { out.push(''); return; }
      let line = '';
      para.split(/ +/).forEach(word => {
        while (font.widthOfTextAtSize(word, size) > maxW) { // very long word: hard split
          let cut = word.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > maxW) cut--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, cut)); word = word.slice(cut);
        }
        const test = line ? line + ' ' + word : word;
        if (font.widthOfTextAtSize(test, size) <= maxW) line = test;
        else { if (line) out.push(line); line = word; }
      });
      out.push(line);
    });
    while (out.length > 1 && out[out.length - 1] === '') out.pop();
    return out;
  }

  class Layout {
    constructor(pdf, fonts, title, subtitle) {
      this.pdf = pdf; this.f = fonts; this.title = title; this.subtitle = subtitle || '';
      this.W = A4[0]; this.H = A4[1]; this.cw = this.W - 2 * M;
      this.page = null; this.y = 0;
    }
    newPage(title) {
      this.page = this.pdf.addPage(A4);
      const p = this.page, f = this.f;
      if (f.logo) {
        const h = 32, w = h * f.logo.width / f.logo.height;
        p.drawImage(f.logo, { x: this.W - M - w, y: this.H - M - 28, width: w, height: h });
      } else p.drawText(clean(WO.config.orgName), { x: this.W - M - f.bold.widthOfTextAtSize(WO.config.orgName, 20), y: this.H - M - 18, size: 20, font: f.bold, color: BLUE });
      p.drawText(clean(title || this.title), { x: M, y: this.H - M - 20, size: 18, font: f.bold, color: DARK });
      if (this.subtitle) {
        // keep clear of the logo: shorten a long description with "..."
        const maxW = this.cw - (f.logo ? 32 * f.logo.width / f.logo.height + 12 : 0);
        let s = clean(this.subtitle);
        if (f.bold.widthOfTextAtSize(s, 10) > maxW) {
          while (s.length > 4 && f.bold.widthOfTextAtSize(s + '...', 10) > maxW) s = s.slice(0, -1);
          s = s.trimEnd() + '...';
        }
        p.drawText(s, { x: M, y: this.H - M - 36, size: 10, font: f.bold, color: MID });
      }
      p.drawLine({ start: { x: M, y: this.H - M - 44 }, end: { x: this.W - M, y: this.H - M - 44 }, thickness: 1, color: BLUE });
      this.y = this.H - M - 56;
      return p;
    }
    get bottom() { return M + 26; }
    ensure(h) { if (!this.page || this.y - h < this.bottom) this.newPage(); }
    section(text) {
      this.ensure(40);
      this.y -= 4;
      this.page.drawRectangle({ x: M, y: this.y - 16, width: this.cw, height: 18, color: GREY });
      this.page.drawText(clean(text), { x: M + 5, y: this.y - 12, size: 11, font: this.f.bold, color: DARK });
      this.y -= 24;
    }
    // label | value row; long values flow across pages
    row(label, value, labelW) {
      labelW = labelW || 150;
      const size = 10, lh = 12.5;
      const lines = wrap(value || '-', this.f.reg, size, this.cw - labelW - 10);
      const lLines = wrap(label, this.f.bold, 9, labelW - 8);
      let i = 0, first = true;
      while (i < lines.length || first) {
        this.ensure(Math.min(lines.length - i, 3) * lh + 8);
        const avail = Math.floor((this.y - this.bottom - 6) / lh);
        const take = Math.max(1, Math.min(lines.length - i, avail));
        const h = Math.max(first ? lLines.length * 11 + 7 : 0, take * lh + 7, 19);
        const p = this.page, top = this.y;
        p.drawRectangle({ x: M, y: top - h, width: labelW, height: h, color: GREY, borderColor: LINE, borderWidth: 0.6 });
        p.drawRectangle({ x: M + labelW, y: top - h, width: this.cw - labelW, height: h, borderColor: LINE, borderWidth: 0.6 });
        if (first) lLines.forEach((t, k) => p.drawText(t, { x: M + 4, y: top - 12 - k * 11, size: 9, font: this.f.bold, color: DARK }));
        for (let k = 0; k < take; k++) p.drawText(lines[i + k], { x: M + labelW + 5, y: top - 13 - k * lh, size, font: this.f.reg, color: DARK });
        i += take; first = false;
        this.y = top - h;
        if (lines.length === 0) break;
      }
    }
    // full-width text box with a small heading line
    para(text, emptyText) {
      const size = 10, lh = 12.5;
      const lines = wrap(text || emptyText || '-', this.f.reg, size, this.cw - 10);
      let i = 0;
      while (i < lines.length) {
        this.ensure(Math.min(lines.length - i, 3) * lh + 8);
        const avail = Math.floor((this.y - this.bottom - 6) / lh);
        const take = Math.max(1, Math.min(lines.length - i, avail));
        const h = take * lh + 8, top = this.y;
        this.page.drawRectangle({ x: M, y: top - h, width: this.cw, height: h, borderColor: LINE, borderWidth: 0.6 });
        for (let k = 0; k < take; k++) this.page.drawText(lines[i + k], { x: M + 5, y: top - 13 - k * lh, size, font: this.f.reg, color: DARK });
        i += take; this.y = top - h;
      }
      this.y -= 4;
    }
    table(cols, rows, emptyText) {
      const size = 9.5, lh = 12;
      const widths = cols.map(c => c.w * this.cw);
      const drawHeader = () => {
        this.ensure(40);
        let x = M; const top = this.y;
        cols.forEach((c, k) => {
          this.page.drawRectangle({ x, y: top - 17, width: widths[k], height: 17, color: GREY, borderColor: LINE, borderWidth: 0.6 });
          this.page.drawText(clean(c.title), { x: x + 4, y: top - 12, size: 9, font: this.f.bold, color: DARK });
          x += widths[k];
        });
        this.y = top - 17;
      };
      drawHeader();
      if (!rows.length) rows = [[emptyText || 'None recorded'].concat(cols.slice(1).map(() => ''))];
      rows.forEach(r => {
        const cells = r.map((v, k) => wrap(v == null || v === '' ? '' : String(v), this.f.reg, size, widths[k] - 8));
        const h = Math.max(17, Math.max(...cells.map(c => c.length)) * lh + 6);
        if (this.y - h < this.bottom) { this.newPage(); drawHeader(); }
        let x = M; const top = this.y;
        cells.forEach((c, k) => {
          this.page.drawRectangle({ x, y: top - h, width: widths[k], height: h, borderColor: LINE, borderWidth: 0.6 });
          c.forEach((t, j) => this.page.drawText(t, { x: x + 4, y: top - 12 - j * lh, size, font: this.f.reg, color: DARK }));
          x += widths[k];
        });
        this.y = top - h;
      });
      this.y -= 6;
    }
    note(text, color) {
      const lines = wrap(text, this.f.reg, 9, this.cw);
      this.ensure(lines.length * 11 + 4);
      lines.forEach(t => { this.page.drawText(t, { x: M, y: this.y - 10, size: 9, font: this.f.reg, color: color || MID }); this.y -= 11; });
      this.y -= 4;
    }
  }

  async function newDoc() {
    const pdf = await PDFDocument.create();
    const fonts = { reg: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
    const logo = await logoBytes();
    if (logo) { try { fonts.logo = await pdf.embedPng(logo); } catch (e) { /* fall back to text */ } }
    return { pdf, fonts };
  }

  // Organisation logo for the page header (kept offline by the service worker).
  let _logo;
  async function logoBytes() {
    if (_logo === undefined) {
      try { const r = await fetch(WO.config.logo || 'icons/logo-waternsw.png'); _logo = r.ok ? new Uint8Array(await r.arrayBuffer()) : null; }
      catch (e) { _logo = null; }
    }
    return _logo;
  }

  function addFooters(pdf, fonts, text) {
    const pages = pdf.getPages();
    pages.forEach((p, i) => {
      const t = clean(`${text}   |   Page ${i + 1} of ${pages.length}`);
      p.drawText(t, { x: M, y: M - 12, size: 7.5, font: fonts.reg, color: MID });
    });
  }

  function setMeta(pdf, title, index) {
    pdf.setTitle(clean(title));
    pdf.setAuthor(clean(index.completedBy || ''));
    pdf.setCreator(`${WO.config.appName} ${WO.config.version}`);
    pdf.setProducer(`${WO.config.appName} (pdf-lib)`);
    pdf.setSubject(clean(`${index.kind} ${index.ref} - ${index.siteName} - ${index.date}`));
    pdf.setKeywords((index.photos || []).map(p => p.name));
    try {
      const info = pdf.getInfoDict();
      info.set(PDFName.of('WOEvidenceIndex'), PDFHexString.fromText(JSON.stringify(index)));
    } catch (e) { /* keywords still carry the photo names */ }
  }

  // ---------- photo + attachment pages ----------
  async function addPhotoPage(lay, title, ph, bytes, extraLine) {
    const p = lay.newPage(title);
    const img = await lay.pdf.embedJpg(bytes);
    const capLines = [];
    const tagLabel = ph.tag ? WO.config.photoTagLabels[ph.tag] || ph.tag : '';
    const head = [ph.label, tagLabel, ph.taken ? `Taken ${fmtDate(ph.taken, true)}${ph.takenSource === 'file date' ? ' (file date)' : ''}` : 'Time taken not available'].filter(Boolean).join('   |   ');
    const capText = wrap(ph.caption || '', lay.f.reg, 10.5, lay.cw);
    const meta = [ph.name + '.jpg', ph.gps ? `GPS ${ph.gps.lat}, ${ph.gps.lon}` : '', extraLine || ''].filter(Boolean).join('   |   ');
    const metaLines = wrap(meta, lay.f.reg, 8.5, lay.cw);
    const capH = 18 + (ph.caption ? capText.length * 13 : 0) + metaLines.length * 10.5 + 8;
    const boxTop = lay.y, boxBottom = lay.bottom + capH;
    const boxH = boxTop - boxBottom, boxW = lay.cw;
    const s = Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * s, h = img.height * s;
    const x = M + (boxW - w) / 2, y = boxTop - h;
    p.drawImage(img, { x, y, width: w, height: h });
    p.drawRectangle({ x, y, width: w, height: h, borderColor: LINE, borderWidth: 0.5 });
    let cy = y - 15;
    p.drawText(clean(head), { x: M, y: cy, size: 11, font: lay.f.bold, color: DARK }); cy -= 15;
    if (ph.caption) capText.forEach(t => { p.drawText(t, { x: M, y: cy, size: 10.5, font: lay.f.reg, color: DARK }); cy -= 13; });
    metaLines.forEach(t => { p.drawText(t, { x: M, y: cy, size: 8.5, font: lay.f.reg, color: MID }); cy -= 10.5; });
    return capLines;
  }

  async function addDivider(lay, title, a) {
    lay.newPage(title);
    lay.y -= 120;
    const p = lay.page;
    p.drawText(clean(a.label), { x: M, y: lay.y, size: 26, font: lay.f.bold, color: BLUE });
    lay.y -= 30;
    wrap(a.title || a.name, lay.f.bold, 15, lay.cw).forEach(t => { p.drawText(t, { x: M, y: lay.y, size: 15, font: lay.f.bold, color: DARK }); lay.y -= 19; });
    lay.y -= 6;
    [`File: ${a.fileName}`, `Original file: ${a.name}`, `Pages: ${a.pages}`, a.note ? `Note: ${a.note}` : '']
      .filter(Boolean).forEach(t => wrap(t, lay.f.reg, 11, lay.cw).forEach(l => { p.drawText(l, { x: M, y: lay.y, size: 11, font: lay.f.reg, color: DARK }); lay.y -= 15; }));
  }

  async function appendAttachment(lay, title, att) {
    await addDivider(lay, title, att);
    if (att.kind === 'pdf') {
      const src = await PDFDocument.load(await (await WO.store.getBlob(att.blobId)).arrayBuffer());
      const pages = await lay.pdf.copyPages(src, src.getPageIndices());
      pages.forEach(pg => lay.pdf.addPage(pg));
    } else { // scan pages
      for (let i = 0; i < att.scanPages.length; i++) {
        const sp = att.scanPages[i];
        const bytes = new Uint8Array(await (await WO.store.getBlob(sp.blobId)).arrayBuffer());
        const img = await lay.pdf.embedJpg(bytes);
        const p = lay.pdf.addPage(A4);
        const s = Math.min((A4[0] - 2 * M) / img.width, (A4[1] - 2 * M - 20) / img.height);
        p.drawImage(img, { x: (A4[0] - img.width * s) / 2, y: A4[1] - M - img.height * s, width: img.width * s, height: img.height * s });
      }
    }
  }

  async function standaloneScanPdf(att) {
    const { pdf } = await newDoc();
    for (const sp of att.scanPages) {
      const bytes = new Uint8Array(await (await WO.store.getBlob(sp.blobId)).arrayBuffer());
      const img = await pdf.embedJpg(bytes);
      const p = pdf.addPage(A4);
      const s = Math.min((A4[0] - 2 * M) / img.width, (A4[1] - 2 * M) / img.height);
      p.drawImage(img, { x: (A4[0] - img.width * s) / 2, y: A4[1] - M - img.height * s, width: img.width * s, height: img.height * s });
    }
    pdf.setTitle(clean(att.fileName));
    return new Blob([await pdf.save()], { type: 'application/pdf' });
  }

  // ---------- size planning ----------
  function makeSizer(progress) {
    const cache = new Map();
    let done = 0;
    return async function bytesAt(ph, li) {
      const key = ph.blobId + ':' + li;
      if (cache.has(key)) return cache.get(key);
      const base = await WO.store.getBlob(ph.blobId);
      let blob = base;
      if (li > 0) {
        blob = await WO.images.reencode(base, WO.config.photoLevels[li]);
        if (blob.size > base.size) blob = base; // never make it bigger
        done++; if (progress) progress(`Compressing photos to fit 10 MB (${done})...`);
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      cache.set(key, bytes);
      return bytes;
    };
  }

  async function planParts(photos, bytesAt, firstOverhead) {
    const L = WO.config.limits, levels = WO.config.photoLevels;
    const parts = [];
    let s = 0;
    if (!photos.length) return [{ start: 0, count: 0, li: 0 }];
    while (s < photos.length) {
      const cap = L.planBytes - (parts.length === 0 ? firstOverhead : 40000);
      const target = Math.min(L.maxPhotosPerPdf, photos.length - s);
      let best = { count: 0, li: 0 };
      for (let li = 0; li < levels.length; li++) {
        let count = 0, total = 0;
        for (let i = s; i < s + target; i++) {
          const b = (await bytesAt(photos[i], li)).length;
          if (total + b > cap) break;
          total += b; count++;
        }
        if (count > best.count) best = { count, li };
        if (count === target) break;
      }
      if (best.count === 0) best = { count: 1, li: levels.length - 1 };
      parts.push({ start: s, count: best.count, li: best.li });
      s += best.count;
    }
    return parts;
  }

  // ---------- page content ----------
  function drawReportBody(lay, job, ctx) {
    const site = siteOf(job);
    lay.row('Work Order Number', ctx.n.wo);
    lay.row('Work Order Description', job.woDescription);
    lay.row('Site', `${site.code} - ${site.name}`);
    lay.row('Date completed', fmtYmd(job.dateCompleted));
    lay.row('Completed by', job.completedBy);

    lay.section('Work Completion Details');
    lay.row('All tasks completed as per the Job Instruction?', job.tasksComplete === 'no' ? 'No' : 'Yes', 230);
    if (job.tasksComplete === 'no') lay.row('Reason not completed', job.notCompleteReason, 230);
    lay.note('Actual Work Done:', DARK);
    lay.para(job.workDone);

    lay.section('Outstanding / Additional Work Required');
    lay.table([{ title: 'Description', w: 0.72 }, { title: 'Work Request Ref', w: 0.28 }],
      ctx.followUps.map(f => [f.title || firstLine(f.scope), f.ref]), 'No follow-up work identified');
    if (job.outstandingNotes) lay.para(job.outstandingNotes);

    if (job.reviewWhat || job.reviewWho) {
      lay.section('Review Required?');
      lay.row('What needs to be reviewed', job.reviewWhat);
      lay.row('By whom', job.reviewWho);
    }

    lay.section('Actual Labour Used');
    lay.table([{ title: 'Name', w: 0.5 }, { title: 'Employee / Contractor', w: 0.3 }, { title: 'Actual Hours', w: 0.2 }],
      (job.labour || []).filter(l => l.name).map(l => [l.name, l.kind === 'C' ? 'Contractor' : 'Employee', l.hours]));

    lay.section('Actual Material Used');
    lay.table([{ title: 'Description', w: 0.8 }, { title: 'Quantity', w: 0.2 }],
      (job.materials || []).filter(m => m.desc).map(m => [m.desc, m.qty]));

    lay.section('Other Plant, Equipment or Tools Used');
    lay.table([{ title: 'Description', w: 0.58 }, { title: 'Quantity', w: 0.14 }, { title: 'Hours', w: 0.14 }, { title: 'Hired?', w: 0.14 }],
      (job.plant || []).filter(p => p.desc).map(p => [p.desc, p.qty, p.hours, p.hired ? 'Yes' : 'No']));
  }

  function drawEvidenceSummary(lay, ctx) {
    lay.section('Photos & Attachments');
    lay.row('Photos', ctx.photoSummary);
    if (ctx.attachments.length) {
      lay.table([{ title: 'Ref', w: 0.16 }, { title: 'Document', w: 0.44 }, { title: 'Pages', w: 0.1 }, { title: 'Where', w: 0.3 }],
        ctx.attachments.map(a => [a.label, a.title || a.name, a.pages, a.where]));
    }
  }

  function drawDeclaration(lay, job, builtAt) {
    lay.ensure(110); // keep the declaration block together on one page
    lay.section('Declaration');
    lay.para(`[${job.declaration ? 'X' : ' '}] I confirm this report and these photos are a true record of the work completed.`);
    lay.row('Name', job.completedBy);
    lay.row('Date', fmtDate(builtAt, true));
  }

  function firstLine(s) { return (s || '').split('\n')[0].slice(0, 140); }

  function drawWrBody(lay, job, n, parent) {
    const site = siteOf(parent || job);
    lay.row('Work Request Ref', n.ref);
    lay.row('Original WO', parent ? `${n.wo} (raised from this work order)` : (n.wo || 'Not linked to a work order'));
    lay.row('Work Description', job.title || firstLine(job.scope));
    lay.row('Site', `${site.code} - ${site.name}`);
    lay.row('Object / Asset', job.object);
    lay.row('Resource Required', (job.trades || []).join(', '));
    lay.row('People Required', job.people);
    lay.row('Time Required', job.timeReq);
    lay.row('Priority', job.priority);
    lay.row('Submitted by', job.submittedBy || (parent && parent.completedBy));
    lay.row('Date raised', fmtYmd(n.date));

    lay.section('1.0  Context & Purpose of Work - what needs to be done and why');
    lay.para(job.scope);
    lay.section('Location on site');
    lay.para(job.location);
    lay.section('3.0  Isolations');
    lay.row('Isolation type', job.isolation || 'Not specified');
    lay.section('6.0  Spares & Materials likely required');
    lay.table([{ title: 'Qty', w: 0.12 }, { title: 'Description', w: 0.58 }, { title: 'Notes', w: 0.3 }],
      (job.spares || []).filter(s => s.desc).map(s => [s.qty, s.desc, s.notes]));
    if (job.notes) { lay.section('Other notes'); lay.para(job.notes); }
  }

  // ---------- main builders ----------
  // Build one job (report or work request) into output files.
  async function buildDocs(job, opts) {
    const progress = opts.progress || (() => {});
    const parent = opts.parent || null;
    const n = names(job, parent);
    const isReport = job.type === 'report';
    const title = isReport ? 'Work Order Completion Report' : 'Maintenance Work Request';
    const builtAt = opts.builtAt || new Date().toISOString();
    const site = siteOf(parent || job);
    const photos = (job.photos || []).map((p, i) => Object.assign({}, p, {
      label: `P${pad2(i + 1)}`, name: photoName(n.base, i, p.tag)
    }));

    const bytesAt = makeSizer(progress);
    progress('Planning photo pages...');
    const parts = await planParts(photos, bytesAt, 150000);
    const totalParts = parts.length;
    const partName = k => `${n.base}_${n.kind}${totalParts > 1 ? `_Part${k + 1}of${totalParts}` : ''}.pdf`;

    // attachments: decide inside vs separate
    const atts = (job.attachments || []).map((a, i) => Object.assign({}, a, {
      label: `Attachment ${i + 1}`, fileName: `${n.base}_Attachment${i + 1}.pdf`
    }));

    const outputs = [];
    let guard = 0;
    // build loop with hard-limit guard
    let k = 0;
    // Attachments go inside the last part only while they fit the size plan; never at the cost of photos.
    const inside = new Set();
    {
      const last = parts[parts.length - 1];
      let used = parts.length === 1 ? 150000 : 40000;
      for (let i = last.start; i < last.start + last.count; i++) used += (await bytesAt(photos[i], last.li)).length;
      for (const a of atts) {
        if (a.encrypted) continue;
        const size = (a.size || 0) + 20000;
        if (used + size <= WO.config.limits.planBytes) { inside.add(a.id); used += size; }
      }
    }
    while (k < parts.length) {
      if (++guard > 60) throw new Error('Could not fit the PDF under 10 MB.');
      const part = parts[k];
      const isLast = k === parts.length - 1;
      const { pdf, fonts } = await newDoc();
      // Subtitle under the heading on every page: "WO99001 - Inspect and service generator - Part 1 of 2"
      const desc = String((isReport ? job.woDescription : job.title) || '').trim().replace(/\s+/g, ' ');
      const sub = [n.ref, desc, totalParts > 1 ? `Part ${k + 1} of ${totalParts}` : ''].filter(Boolean).join('  -  ');
      const lay = new Layout(pdf, fonts, title, sub);
      const partPhotos = photos.slice(part.start, part.start + part.count);
      // attachments placed inside the last part only
      const partAtts = isLast ? atts.filter(a => inside.has(a.id)) : [];
      atts.forEach(a => { a.where = inside.has(a.id) ? `Inside ${partName(parts.length - 1)}` : `Separate file: ${a.fileName}`; });

      const ctx = {
        n,
        followUps: opts.followUps || [],
        attachments: atts,
        photoSummary: photos.length
          ? `${photos.length} photo${photos.length > 1 ? 's' : ''}` + (totalParts > 1
            ? ' in ' + totalParts + ' parts: ' + parts.map((p, i) => `Part ${i + 1} ${photos[p.start].label}-${photos[p.start + p.count - 1].label}`).join(', ')
            : ` (${photos[0].label}-${photos[photos.length - 1].label})`)
          : 'No photos attached'
      };

      // first pages
      lay.newPage();
      if (k === 0) {
        if (isReport) drawReportBody(lay, job, ctx); else drawWrBody(lay, job, n, parent);
        drawEvidenceSummary(lay, ctx);
        if (isReport) drawDeclaration(lay, job, builtAt);
      } else {
        lay.row(isReport ? 'Work Order Number' : 'Work Request Ref', isReport ? n.wo : n.ref);
        lay.row('Site', `${site.code} - ${site.name}`);
        lay.row('Date', fmtYmd(n.date));
        lay.row('This part', `Part ${k + 1} of ${totalParts}: photos ${partPhotos[0].label}-${partPhotos[partPhotos.length - 1].label}. Report details are in ${partName(0)}.`);
        if (partAtts.length) lay.row('Attachments in this part', partAtts.map(a => a.label).join(', '));
      }

      // photo pages
      const photoIndex = [];
      for (let i = 0; i < partPhotos.length; i++) {
        progress(`Adding photo ${part.start + i + 1} of ${photos.length}${totalParts > 1 ? ` (part ${k + 1})` : ''}...`);
        const ph = partPhotos[i];
        const bytes = await bytesAt(ph, part.li);
        await addPhotoPage(lay, `${title} - Photos`, ph, bytes, ph.alsoIn || '');
        photoIndex.push({ n: ph.label, name: ph.name, tag: ph.tag || '', caption: ph.caption || '', taken: ph.taken || '', takenSource: ph.takenSource || '', gps: ph.gps || null, page: pdf.getPageCount(), quality: WO.config.photoLevels[part.li] });
      }

      for (const a of partAtts) {
        progress(`Adding ${a.label}...`);
        await appendAttachment(lay, `${title} - ${a.label}`, a);
      }

      const footer = `${partName(k).replace(/\.pdf$/, '')}   |   Generated ${fmtDate(builtAt, true)}   |   ${WO.config.appName} v${WO.config.version}`;
      addFooters(pdf, fonts, footer);
      setMeta(pdf, partName(k), {
        schema: 'wo-evidence/1', kind: isReport ? 'report' : 'workRequest', ref: n.ref, wo: n.wo,
        site: site.code, siteName: site.name, siteFolder: site.folder, date: n.date,
        part: k + 1, parts: totalParts, completedBy: job.completedBy || job.submittedBy || '',
        photos: photoIndex, attachments: partAtts.map(a => ({ label: a.label, name: a.name, file: a.fileName })),
        followUps: (opts.followUps || []).map(f => f.ref), generated: builtAt, app: WO.config.version
      });
      progress('Saving PDF...');
      const bytes = await pdf.save();

      if (bytes.length > WO.config.limits.hardBytes) {
        // too big: first move attachments out, then push the last photo to the next part
        const movable = partAtts.filter(a => inside.has(a.id));
        if (movable.length) { inside.delete(movable[movable.length - 1].id); continue; }
        if (part.count > 1) {
          part.count -= 1;
          if (k + 1 < parts.length) { parts[k + 1].start -= 1; parts[k + 1].count += 1; }
          else parts.push({ start: part.start + part.count, count: 1, li: part.li });
          outputs.length = 0; k = 0; continue; // part numbering changed: rebuild all parts
        }
        // a single photo on its own over 10 MB is not realistic, accept it
      }
      outputs.push({ name: partName(k), blob: new Blob([bytes], { type: 'application/pdf' }), kind: isReport ? 'report' : 'wr', ref: n.ref, part: k + 1, parts: totalParts });
      k++;
    }

    // separate attachment files
    for (const a of atts.filter(a => !inside.has(a.id))) {
      progress(`Preparing ${a.label} as a separate file...`);
      let blob;
      if (a.kind === 'pdf') blob = await WO.store.getBlob(a.blobId);
      else blob = await standaloneScanPdf(a);
      outputs.push({ name: a.fileName, blob: new Blob([blob], { type: 'application/pdf' }), kind: 'attachment', ref: n.ref, oversize: blob.size > WO.config.limits.hardBytes });
    }
    return { outputs, names: n, photoNames: photos.map(p => p.name) };
  }

  // Inspect an attached PDF: page count + whether it is locked.
  async function inspectPdf(blob) {
    try {
      const doc = await PDFDocument.load(await blob.arrayBuffer());
      return { pages: doc.getPageCount(), encrypted: false };
    } catch (e) {
      try {
        const doc = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
        return { pages: doc.getPageCount(), encrypted: true };
      } catch (e2) { return { pages: '?', encrypted: true }; }
    }
  }

  return { buildDocs, names, photoName, inspectPdf, siteOf, fmtDate, fmtYmd, mb };
})();
