import React, { useState, useEffect, useRef } from 'react';
import { PDFDocument, rgb } from 'pdf-lib';
import {
  LayoutTemplate,
  Upload,
  Download,
  Trash2,
  ArrowUp,
  ArrowDown,
  Columns2,
  Rows2,
  FileText,
  Image as ImageIcon,
  Plus,
  Loader2,
  Copy,
  Check,
} from 'lucide-react';
import { downloadBlob as saveAs } from '../downloadManager';

const loadHtmlImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

const A4_LAYOUTS = [
  { id: '1', label: '1 รูป / หน้า', cols: 1, rows: 1 },
  { id: '2', label: '2 รูป / หน้า (บน-ล่าง)', cols: 1, rows: 2 },
  { id: '4', label: '4 รูป / หน้า (2×2)', cols: 2, rows: 2 },
  { id: '6', label: '6 รูป / หน้า (2×3)', cols: 2, rows: 3 },
];

const ImageStitcherA4 = () => {
  const [mode, setMode] = useState('stitch'); // stitch, a4
  const [items, setItems] = useState([]); // { id, name, url, w, h }

  // Stitch mode options
  const [direction, setDirection] = useState('vertical'); // vertical, horizontal
  const [gap, setGap] = useState(12);
  const [padding, setPadding] = useState(16);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [exportFormat, setExportFormat] = useState('image/png');
  const [stitchPreviewUrl, setStitchPreviewUrl] = useState('');
  const [stitchDims, setStitchDims] = useState({ w: 0, h: 0 });
  const [copied, setCopied] = useState(false);

  // A4 Layout options
  const [a4LayoutId, setA4LayoutId] = useState('2');
  const [a4Orientation, setA4Orientation] = useState('portrait'); // portrait, landscape
  const [a4MarginMm, setA4MarginMm] = useState(12);
  const [a4GapMm, setA4GapMm] = useState(8);
  const [a4FitMode, setA4FitMode] = useState('contain'); // contain, cover
  const [a4Border, setA4Border] = useState(true);

  const [processing, setProcessing] = useState(false);
  const fileInputRef = useRef(null);

  const addFiles = async (fileList) => {
    const arr = Array.from(fileList || []).filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name || '')
    );
    if (arr.length === 0) return;

    const loaded = [];
    for (const file of arr) {
      const url = URL.createObjectURL(file);
      try {
        const img = await loadHtmlImage(url);
        loaded.push({
          id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          url,
          w: img.naturalWidth,
          h: img.naturalHeight,
        });
      } catch {
        URL.revokeObjectURL(url);
      }
    }
    setItems((prev) => [...prev, ...loaded]);
  };

  // Support Ctrl+V paste to append images
  useEffect(() => {
    const onPaste = (e) => {
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const files = [];
      for (let i = 0; i < clipItems.length; i++) {
        if (clipItems[i].type.startsWith('image/')) {
          const f = clipItems[i].getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        addFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const moveItem = (idx, delta) => {
    setItems((prev) => {
      const next = [...prev];
      const target = idx + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const removeItem = (id) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.url) URL.revokeObjectURL(target.url);
      return prev.filter((i) => i.id !== id);
    });
  };

  const clearAll = () => {
    items.forEach((i) => i.url && URL.revokeObjectURL(i.url));
    setItems([]);
    setStitchPreviewUrl('');
  };

  // Render Stitch Canvas
  const renderStitchedCanvas = async (maxSide = 0) => {
    if (items.length === 0) return null;
    const loadedImgs = await Promise.all(items.map((it) => loadHtmlImage(it.url)));

    let totalW = 0;
    let totalH = 0;
    const drawList = [];

    if (direction === 'vertical') {
      const targetW = Math.min(2400, Math.max(...loadedImgs.map((im) => im.naturalWidth)));
      let y = padding;
      for (const im of loadedImgs) {
        const scale = targetW / im.naturalWidth;
        const dh = Math.round(im.naturalHeight * scale);
        drawList.push({ im, x: padding, y, w: targetW, h: dh });
        y += dh + gap;
      }
      totalW = targetW + padding * 2;
      totalH = y - gap + padding;
    } else {
      const targetH = Math.min(1800, Math.max(...loadedImgs.map((im) => im.naturalHeight)));
      let x = padding;
      for (const im of loadedImgs) {
        const scale = targetH / im.naturalHeight;
        const dw = Math.round(im.naturalWidth * scale);
        drawList.push({ im, x, y: padding, w: dw, h: targetH });
        x += dw + gap;
      }
      totalW = x - gap + padding;
      totalH = targetH + padding * 2;
    }

    let scaleOut = 1;
    if (maxSide > 0 && Math.max(totalW, totalH) > maxSide) {
      scaleOut = maxSide / Math.max(totalW, totalH);
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(totalW * scaleOut));
    canvas.height = Math.max(1, Math.round(totalH * scaleOut));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const d of drawList) {
      ctx.drawImage(
        d.im,
        Math.round(d.x * scaleOut),
        Math.round(d.y * scaleOut),
        Math.round(d.w * scaleOut),
        Math.round(d.h * scaleOut)
      );
    }

    return { canvas, fullW: totalW, fullH: totalH };
  };

  // Live preview for Stitch mode
  useEffect(() => {
    if (mode !== 'stitch' || items.length === 0) {
      setStitchPreviewUrl('');
      setStitchDims({ w: 0, h: 0 });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await renderStitchedCanvas(1400);
        if (!res || cancelled) return;
        setStitchDims({ w: res.fullW, h: res.fullH });
        setStitchPreviewUrl(res.canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        // ignore
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, items, direction, gap, padding, bgColor]);

  const handleDownloadStitch = async () => {
    if (items.length === 0) return;
    setProcessing(true);
    try {
      const res = await renderStitchedCanvas(0);
      if (!res) return;
      const ext = exportFormat === 'image/jpeg' ? 'jpg' : 'png';
      const blob = await new Promise((resolve) => res.canvas.toBlob(resolve, exportFormat, 0.92));
      if (blob) saveAs(blob, `stitched-${direction}-${items.length}imgs.${ext}`);
    } finally {
      setProcessing(false);
    }
  };

  const handleCopyStitch = async () => {
    if (items.length === 0) return;
    try {
      const res = await renderStitchedCanvas(0);
      if (!res) return;
      if (window.electronAPI?.copyImageToClipboard) {
        await window.electronAPI.copyImageToClipboard(res.canvas.toDataURL('image/png'));
      } else if (navigator.clipboard && window.ClipboardItem) {
        const blob = await new Promise((resolve) => res.canvas.toBlob(resolve, 'image/png'));
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  // Export A4 Printable PDF
  const handleExportA4Pdf = async () => {
    if (items.length === 0) return;
    setProcessing(true);
    try {
      const layout = A4_LAYOUTS.find((l) => l.id === a4LayoutId) || A4_LAYOUTS[1];
      const cols = a4Orientation === 'landscape' ? layout.rows : layout.cols;
      const rows = a4Orientation === 'landscape' ? layout.cols : layout.rows;
      const perPage = cols * rows;

      // A4 in PDF points (72 pt = 25.4 mm)
      const mmToPt = (mm) => (mm * 72) / 25.4;
      const pageW = a4Orientation === 'portrait' ? 595.28 : 841.89;
      const pageH = a4Orientation === 'portrait' ? 841.89 : 595.28;
      const marginPt = mmToPt(a4MarginMm);
      const gapPt = mmToPt(a4GapMm);

      const cellW = (pageW - marginPt * 2 - gapPt * (cols - 1)) / cols;
      const cellH = (pageH - marginPt * 2 - gapPt * (rows - 1)) / rows;

      const pdfDoc = await PDFDocument.create();
      const loadedImgs = await Promise.all(items.map((it) => loadHtmlImage(it.url)));

      for (let start = 0; start < loadedImgs.length; start += perPage) {
        const page = pdfDoc.addPage([pageW, pageH]);
        const chunk = loadedImgs.slice(start, start + perPage);

        for (let idx = 0; idx < chunk.length; idx++) {
          const im = chunk[idx];
          const col = idx % cols;
          const row = Math.floor(idx / cols);

          const cellX = marginPt + col * (cellW + gapPt);
          const cellYTop = marginPt + row * (cellH + gapPt);
          const cellYBottom = pageH - cellYTop - cellH;

          // Render high-res cell onto canvas (handles EXIF/WebP/cover crop cleanly)
          const dpiScale = 2.5;
          const cw = Math.max(100, Math.round(cellW * dpiScale));
          const ch = Math.max(100, Math.round(cellH * dpiScale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          if (a4FitMode === 'cover') {
            const scale = Math.max(cw / im.naturalWidth, ch / im.naturalHeight);
            const dw = im.naturalWidth * scale;
            const dh = im.naturalHeight * scale;
            ctx.drawImage(im, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
          } else {
            const scale = Math.min(cw / im.naturalWidth, ch / im.naturalHeight);
            const dw = im.naturalWidth * scale;
            const dh = im.naturalHeight * scale;
            ctx.drawImage(im, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
          }

          const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
          const jpgBytes = await fetch(jpegDataUrl).then((r) => r.arrayBuffer());
          const embedded = await pdfDoc.embedJpg(jpgBytes);

          page.drawImage(embedded, {
            x: cellX,
            y: cellYBottom,
            width: cellW,
            height: cellH,
          });

          if (a4Border) {
            page.drawRectangle({
              x: cellX,
              y: cellYBottom,
              width: cellW,
              height: cellH,
              borderColor: rgb(0.78, 0.8, 0.84),
              borderWidth: 0.75,
              borderDashArray: [4, 3],
            });
          }
        }
      }

      const outBytes = await pdfDoc.save();
      saveAs(
        new Blob([outBytes], { type: 'application/pdf' }),
        `a4-layout-${layout.id}per-page-${items.length}imgs.pdf`
      );
    } finally {
      setProcessing(false);
    }
  };

  const activeLayout = A4_LAYOUTS.find((l) => l.id === a4LayoutId) || A4_LAYOUTS[1];
  const previewCols = a4Orientation === 'landscape' ? activeLayout.rows : activeLayout.cols;
  const previewRows = a4Orientation === 'landscape' ? activeLayout.cols : activeLayout.rows;
  const perPage = previewCols * previewRows;
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header + Mode Switcher */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-sage flex items-center justify-center shrink-0">
            <LayoutTemplate size={21} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">ต่อรูปยาว & จัดรูปลงหน้า A4</h2>
            <p className="text-xs text-gray-500">
              รวมหลายรูปต่อกันเป็นใบเดียว (แนวตั้ง/แนวนอน) หรือจัดวาง 1–6 รูปลงกระดาษ A4 เพื่อพิมพ์เป็น PDF
            </p>
          </div>
        </div>

        <div className="flex bg-gray-100 p-1 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('stitch')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              mode === 'stitch' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <ImageIcon size={14} /> ต่อรูปยาว (Stitch)
          </button>
          <button
            type="button"
            onClick={() => setMode('a4')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              mode === 'a4' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <FileText size={14} /> จัดรูปลง A4 (PDF)
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {items.length === 0 ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
          className="bg-white p-12 rounded-2xl shadow-sm border-2 border-dashed border-gray-300 hover:border-indigo-400 hover:bg-gray-50/60 transition-all cursor-pointer text-center space-y-4"
        >
          <div className="w-16 h-16 rounded-2xl tool-tile-sage mx-auto flex items-center justify-center">
            <Upload size={30} />
          </div>
          <div>
            <p className="font-semibold text-gray-800 text-base">
              คลิกเลือกรูปหลายรูป ลากมาวาง หรือกด Ctrl+V เพื่อเพิ่มรูป
            </p>
            <p className="text-xs text-gray-500 mt-1">
              เหมาะสำหรับต่อแชทยาวๆ, รวมสลิป, หรือจัดรูปบัตรประชาชน 2 หน้าลงกระดาษ A4 แผ่นเดียว
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Image List + Controls (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {/* Image Queue */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-gray-700">ลำดับรูปภาพ ({items.length} รูป)</h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold flex items-center gap-1"
                  >
                    <Plus size={13} /> เพิ่มรูป
                  </button>
                  <button
                    type="button"
                    onClick={clearAll}
                    className="px-2 py-1 rounded-lg text-xs text-red-600 hover:bg-red-50"
                  >
                    ล้าง
                  </button>
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {items.map((it, idx) => (
                  <div
                    key={it.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl border border-gray-100 bg-gray-50/70"
                  >
                    <span className="text-[11px] font-mono text-gray-400 w-4 text-center">{idx + 1}</span>
                    <img src={it.url} alt={it.name} className="w-10 h-10 rounded-lg object-cover border border-gray-200 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-gray-800 truncate">{it.name}</div>
                      <div className="text-[10px] font-mono text-gray-400">{it.w}×{it.h}</div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        className="p-1 rounded hover:bg-gray-200 disabled:opacity-30 text-gray-600"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        className="p-1 rounded hover:bg-gray-200 disabled:opacity-30 text-gray-600"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(it.id)}
                        className="p-1 rounded hover:bg-red-50 text-gray-400 hover:text-red-600"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Settings Panel */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-4">
              {mode === 'stitch' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-2">ทิศทางการต่อภาพ</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDirection('vertical')}
                        className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                          direction === 'vertical'
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                            : 'border-gray-200 text-gray-600'
                        }`}
                      >
                        <Rows2 size={15} /> แนวตั้ง (บนลงล่าง)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDirection('horizontal')}
                        className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                          direction === 'horizontal'
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                            : 'border-gray-200 text-gray-600'
                        }`}
                      >
                        <Columns2 size={15} /> แนวนอน (ซ้ายไปขวา)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-xs text-gray-600 mb-1">
                        <span>ช่องว่างระหว่างรูป</span>
                        <span className="font-mono">{gap}px</span>
                      </div>
                      <input type="range" min="0" max="60" value={gap} onChange={(e) => setGap(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs text-gray-600 mb-1">
                        <span>ขอบรอบนอก</span>
                        <span className="font-mono">{padding}px</span>
                      </div>
                      <input type="range" min="0" max="60" value={padding} onChange={(e) => setPadding(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-gray-700">สีพื้นหลัง</span>
                      {['#ffffff', '#0f172a', '#f1f5f9'].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setBgColor(c)}
                          style={{ backgroundColor: c }}
                          className={`w-6 h-6 rounded-full border-2 ${
                            bgColor === c ? 'border-indigo-500 scale-110' : 'border-gray-300'
                          }`}
                        />
                      ))}
                    </div>

                    <select
                      value={exportFormat}
                      onChange={(e) => setExportFormat(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold"
                    >
                      <option value="image/png">PNG</option>
                      <option value="image/jpeg">JPG</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={handleCopyStitch}
                      className="py-2.5 px-3 rounded-xl border-2 border-indigo-600 text-indigo-600 hover:bg-indigo-50 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                      <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอกรูป'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={processing}
                      onClick={handleDownloadStitch}
                      className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      {processing ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                      <span>ดาวน์โหลดรูป</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-2">จำนวนรูปต่อ 1 หน้า A4</label>
                    <div className="grid grid-cols-2 gap-2">
                      {A4_LAYOUTS.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setA4LayoutId(l.id)}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition-all ${
                            a4LayoutId === l.id
                              ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                              : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5">แนวกระดาษ</label>
                      <select
                        value={a4Orientation}
                        onChange={(e) => setA4Orientation(e.target.value)}
                        className="w-full p-2 rounded-xl border border-gray-200 text-xs font-semibold"
                      >
                        <option value="portrait">แนวตั้ง (Portrait)</option>
                        <option value="landscape">แนวนอน (Landscape)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5">การจัดวางรูปในช่อง</label>
                      <select
                        value={a4FitMode}
                        onChange={(e) => setA4FitMode(e.target.value)}
                        className="w-full p-2 rounded-xl border border-gray-200 text-xs font-semibold"
                      >
                        <option value="contain">พอดีกรอบ (ไม่ตัดรูป)</option>
                        <option value="cover">เต็มกรอบ (ครอปพอดี)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-xs text-gray-600 mb-1">
                        <span>ขอบกระดาษ</span>
                        <span className="font-mono">{a4MarginMm}mm</span>
                      </div>
                      <input type="range" min="4" max="25" value={a4MarginMm} onChange={(e) => setA4MarginMm(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs text-gray-600 mb-1">
                        <span>ระยะห่างช่อง</span>
                        <span className="font-mono">{a4GapMm}mm</span>
                      </div>
                      <input type="range" min="0" max="20" value={a4GapMm} onChange={(e) => setA4GapMm(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={a4Border}
                      onChange={(e) => setA4Border(e.target.checked)}
                      className="accent-indigo-600 rounded"
                    />
                    <span>แสดงเส้นประรอบกรอบรูป (ช่วยตัดกระดาษ)</span>
                  </label>

                  <button
                    type="button"
                    disabled={processing}
                    onClick={handleExportA4Pdf}
                    className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-sm"
                  >
                    {processing ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                    <span>ดาวน์โหลด PDF พร้อมพิมพ์ ({totalPages} หน้า A4)</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right: Live Preview (7 cols) */}
          <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-3.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-700">
                {mode === 'stitch' ? 'ตัวอย่างภาพที่ต่อแล้ว' : `ตัวอย่างการจัดหน้า A4 (${totalPages} หน้า)`}
              </span>
              {mode === 'stitch' && stitchDims.w > 0 && (
                <span className="font-mono text-indigo-600 font-semibold">
                  {stitchDims.w} × {stitchDims.h} px
                </span>
              )}
            </div>

            <div className="p-5 bg-slate-900 min-h-[440px] max-h-[650px] overflow-auto flex flex-col items-center gap-5">
              {mode === 'stitch' ? (
                stitchPreviewUrl ? (
                  <img
                    src={stitchPreviewUrl}
                    alt="Stitched Preview"
                    className="max-w-full rounded-lg shadow-xl border border-slate-700"
                  />
                ) : (
                  <div className="text-slate-400 text-xs my-auto">กำลังสร้างตัวอย่าง...</div>
                )
              ) : (
                Array.from({ length: totalPages }).map((_, pageIdx) => {
                  const chunk = items.slice(pageIdx * perPage, (pageIdx + 1) * perPage);
                  return (
                    <div
                      key={pageIdx}
                      className="bg-white shadow-2xl rounded-sm relative shrink-0"
                      style={{
                        width: a4Orientation === 'portrait' ? '340px' : '460px',
                        aspectRatio: a4Orientation === 'portrait' ? '210 / 297' : '297 / 210',
                        padding: `${a4MarginMm * 1.1}px`,
                      }}
                    >
                      <div
                        className="w-full h-full grid"
                        style={{
                          gridTemplateColumns: `repeat(${previewCols}, minmax(0, 1fr))`,
                          gridTemplateRows: `repeat(${previewRows}, minmax(0, 1fr))`,
                          gap: `${a4GapMm * 1.1}px`,
                        }}
                      >
                        {chunk.map((it) => (
                          <div
                            key={it.id}
                            className={`overflow-hidden flex items-center justify-center bg-white ${
                              a4Border ? 'border border-dashed border-gray-300' : ''
                            }`}
                          >
                            <img
                              src={it.url}
                              alt={it.name}
                              className={`w-full h-full ${a4FitMode === 'cover' ? 'object-cover' : 'object-contain'}`}
                            />
                          </div>
                        ))}
                      </div>
                      <span className="absolute -bottom-5 right-0 text-[10px] font-mono text-slate-400">
                        หน้า {pageIdx + 1}/{totalPages}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageStitcherA4;
