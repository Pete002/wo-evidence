/* Photo handling: read EXIF time/GPS, resize to sensible JPEGs, scan mode for paper documents. */
WO.images = (function () {

  // ---- Minimal EXIF reader (JPEG only): DateTimeOriginal + GPS ----
  async function readExif(file) {
    try {
      const buf = await file.slice(0, 256 * 1024).arrayBuffer();
      const v = new DataView(buf);
      if (v.getUint16(0) !== 0xFFD8) return null;
      let off = 2;
      while (off + 4 < v.byteLength) {
        const marker = v.getUint16(off);
        const len = v.getUint16(off + 2);
        if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) { // "Exif"
          return parseTiff(v, off + 10);
        }
        if ((marker & 0xFF00) !== 0xFF00) break;
        off += 2 + len;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function parseTiff(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = o => v.getUint16(t + o, le);
    const u32 = o => v.getUint32(t + o, le);
    const readIfd = (o) => {
      const n = u16(o); const tags = {};
      for (let i = 0; i < n; i++) {
        const e = o + 2 + i * 12;
        tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), valOff: e + 8 };
      }
      return tags;
    };
    const ascii = (tag) => {
      const off = tag.count > 4 ? u32(tag.valOff) : tag.valOff;
      let s = '';
      for (let i = 0; i < tag.count - 1; i++) s += String.fromCharCode(v.getUint8(t + off + i));
      return s;
    };
    const rationals = (tag) => {
      const off = u32(tag.valOff); const out = [];
      for (let i = 0; i < tag.count; i++) {
        const den = u32(off + i * 8 + 4);
        out.push(den ? u32(off + i * 8) / den : 0);
      }
      return out;
    };
    const result = {};
    const ifd0 = readIfd(u32(4));
    if (ifd0[0x8769]) {
      const exif = readIfd(u32(ifd0[0x8769].valOff));
      const dt = exif[0x9003] || exif[0x9004];
      if (dt) {
        const m = ascii(dt).match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (m) result.taken = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString();
      }
    }
    if (ifd0[0x8825]) {
      const g = readIfd(u32(ifd0[0x8825].valOff));
      if (g[2] && g[4]) {
        const toDeg = a => a[0] + a[1] / 60 + a[2] / 3600;
        let lat = toDeg(rationals(g[2])), lon = toDeg(rationals(g[4]));
        if (g[1] && ascii({ ...g[1], count: 2 }) === 'S') lat = -lat;
        if (g[3] && ascii({ ...g[3], count: 2 }) === 'W') lon = -lon;
        if (lat || lon) result.gps = { lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
      }
    }
    return result;
  }

  // ---- Decode + resize ----
  function loadImage(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This photo type cannot be read on this device (often HEIC on a PC). Save it as JPEG and try again.')); };
      img.src = url;
    });
  }

  function canvasToJpeg(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create JPEG'))), 'image/jpeg', quality);
    });
  }

  // Decode with <img> first (respects photo rotation); fall back to createImageBitmap.
  async function decode(blob) {
    try { const { img, url } = await loadImage(blob); return { img, w0: img.naturalWidth, h0: img.naturalHeight, done: () => URL.revokeObjectURL(url) }; }
    catch (e) {
      if (!self.createImageBitmap) throw e;
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => { throw e; });
      return { img: bmp, w0: bmp.width, h0: bmp.height, done: () => bmp.close && bmp.close() };
    }
  }

  async function resize(blob, maxEdge, quality, opts) {
    const d = await decode(blob);
    const img = d.img;
    try {
      const w0 = d.w0, h0 = d.h0;
      const scale = Math.min(1, maxEdge / Math.max(w0, h0));
      const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      if (opts && opts.scan) ctx.filter = 'grayscale(1) contrast(1.35) brightness(1.08)';
      ctx.drawImage(img, 0, 0, w, h);
      const out = await canvasToJpeg(c, quality);
      c.width = c.height = 0; // free memory on iOS
      return { blob: out, width: w, height: h };
    } finally { d.done(); }
  }

  // Process a picked photo: returns stored-ready info (top quality level).
  async function processPhoto(file) {
    const exif = (await readExif(file)) || {};
    const lvl = WO.config.photoLevels[0];
    const r = await resize(file, lvl.maxEdge, lvl.quality);
    let takenSource = 'photo';
    let taken = exif.taken || null;
    if (!taken && file.lastModified) { taken = new Date(file.lastModified).toISOString(); takenSource = 'file date'; }
    return {
      blob: r.blob, width: r.width, height: r.height,
      taken, takenSource, gps: exif.gps || null,
      originalName: file.name || ''
    };
  }

  async function processScan(file) {
    const l = WO.config.scanLevel;
    const r = await resize(file, l.maxEdge, l.quality, { scan: true });
    return { blob: r.blob, width: r.width, height: r.height, originalName: file.name || '' };
  }

  // Re-encode an already-processed photo at a lower level for size control.
  async function reencode(blob, level) {
    return (await resize(blob, level.maxEdge, level.quality)).blob;
  }

  return { readExif, processPhoto, processScan, reencode };
})();
