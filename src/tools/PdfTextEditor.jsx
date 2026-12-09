import React, { useState, useEffect, useRef } from 'react';
import { rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist';
import { loadEditablePdfDoc } from './pdfSafeLoad';
import {
  FileEdit,
  Upload,
  Download,
  Trash2,
  ChevronLeft,
  ChevronRight,
  MousePointerClick,
  Square,
  Type,
  Loader2,
  Check,
  Pipette,
  Eye,
  EyeOff,
  Move,
  Eraser,
  X,
  RotateCcw,
} from 'lucide-react';
import { downloadBlob as saveAs } from '../downloadManager';

const EDITOR_FONTS = [
  {
    id: 'sarabun',
    label: 'TH Sarabun PSK (เอกสารราชการ)',
    family: '"THSarabunPSK", system-ui, -apple-system, sans-serif',
  },
  {
    id: 'sans',
    label: 'Sans-Serif (ทันสมัย)',
    family: '"Sarabun", "Noto Sans Thai", system-ui, -apple-system, sans-serif',
  },
  {
    id: 'serif',
    label: 'Serif (มีหัว / ทางการ)',
    family: '"Angsana New", "Cordia New", Georgia, "Times New Roman", serif',
  },
  {
    id: 'mono',
    label: 'Monospace (ตัวเลข / โค้ด)',
    family: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
];

const formatSize = (bytes) => {
  if (!bytes) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

const hexToRgb01 = (hex) => {
  const clean = String(hex || '#ffffff').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, 'f');
  const num = parseInt(full, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
};

// Sample median border color around a normalized rect on the rendered page canvas
const sampleBgColorFromCanvas = (canvas, normRect) => {
  if (!canvas) return '#ffffff';
  const ctx = canvas.getContext('2d');
  const cw = canvas.width;
  const ch = canvas.height;
  const x0 = Math.max(0, Math.min(cw - 1, Math.round(normRect.x * cw)));
  const y0 = Math.max(0, Math.min(ch - 1, Math.round(normRect.y * ch)));
  const x1 = Math.max(0, Math.min(cw - 1, Math.round((normRect.x + normRect.w) * cw)));
  const y1 = Math.max(0, Math.min(ch - 1, Math.round((normRect.y + normRect.h) * ch)));

  const pts = [
    [Math.max(0, x0 - 3), Math.max(0, y0 - 3)],
    [Math.min(cw - 1, x1 + 3), Math.max(0, y0 - 3)],
    [Math.max(0, x0 - 3), Math.min(ch - 1, y1 + 3)],
    [Math.min(cw - 1, x1 + 3), Math.min(ch - 1, y1 + 3)],
    [Math.round((x0 + x1) / 2), Math.max(0, y0 - 3)],
    [Math.round((x0 + x1) / 2), Math.min(ch - 1, y1 + 3)],
  ];

  let bestHex = '#ffffff';
  let bestLum = -1;
  for (const [px, py] of pts) {
    try {
      const d = ctx.getImageData(px, py, 1, 1).data;
      const lum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
      // Pick the lightest pixel around the border (avoids sampling dark text ink)
      if (lum > bestLum) {
        bestLum = lum;
        bestHex =
          '#' +
          [d[0], d[1], d[2]]
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('');
      }
    } catch {
      // ignore
    }
  }
  return bestHex;
};

// Render replacement text into a crisp 3x DPI PNG
const renderEditTextPng = (text, { color, fontSizePt, fontFamily, bold, italic }) => {
  const scale = 3;
  const pxSize = Math.max(7, Number(fontSizePt) || 14) * scale;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${pxSize}px ${fontFamily}`;
  ctx.font = font;
  const lines = String(text || '').split('\n');
  const lineH = Math.round(pxSize * 1.24);
  const maxW = Math.max(16 * scale, ...lines.map((l) => Math.ceil(ctx.measureText(l).width)));
  const padX = 2 * scale;
  const padY = 2 * scale;

  canvas.width = maxW + padX * 2;
  canvas.height = lines.length * lineH + padY * 2;

  ctx.font = font;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;
  lines.forEach((line, idx) => {
    ctx.fillText(line, padX, padY + idx * lineH);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    ptWidth: canvas.width / scale,
    ptHeight: canvas.height / scale,
  };
};

// Group adjacent pdf.js text runs on the same horizontal line into clickable text boxes
const extractClickableTextBoxes = (textContent, baseViewport) => {
  const pageW = baseViewport.width;
  const pageH = baseViewport.height;
  const raw = [];

  for (const item of textContent.items || []) {
    const str = item.str;
    if (!str || !str.trim()) continue;
    const tx = pdfjs.Util.transform(baseViewport.transform, item.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 12;
    const x = tx[4];
    const baselineY = tx[5];
    const y = baselineY - fontHeight * 0.88;
    const w = Math.max(6, (item.width || str.length * fontHeight * 0.45) * baseViewport.scale);
    const h = fontHeight * 1.18;

    raw.push({
      str,
      x,
      y,
      w,
      h,
      baselineY,
      fontSizePt: Math.round(Math.max(8, Math.min(48, fontHeight))),
    });
  }

  // Sort top-to-bottom then left-to-right
  raw.sort((a, b) => {
    if (Math.abs(a.baselineY - b.baselineY) <= Math.max(a.h, b.h) * 0.35) {
      return a.x - b.x;
    }
    return a.baselineY - b.baselineY;
  });

  // Merge fragments that sit right next to each other on the same line
  const merged = [];
  for (const cur of raw) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.baselineY - cur.baselineY) <= Math.max(prev.h, cur.h) * 0.35 &&
      cur.x - (prev.x + prev.w) < Math.max(prev.fontSizePt * 1.1, 12) &&
      cur.x >= prev.x - 4
    ) {
      const gap = cur.x - (prev.x + prev.w);
      const joiner = gap > prev.fontSizePt * 0.22 ? ' ' : '';
      prev.str = prev.str + joiner + cur.str;
      const newRight = Math.max(prev.x + prev.w, cur.x + cur.w);
      const newTop = Math.min(prev.y, cur.y);
      const newBottom = Math.max(prev.y + prev.h, cur.y + cur.h);
      prev.x = Math.min(prev.x, cur.x);
      prev.y = newTop;
      prev.w = newRight - prev.x;
      prev.h = newBottom - newTop;
    } else {
      merged.push({ ...cur });
    }
  }

  return merged.map((b, idx) => {
    const padX = 2;
    const padY = 1.5;
    const nx = Math.max(0, (b.x - padX) / pageW);
    const ny = Math.max(0, (b.y - padY) / pageH);
    const nw = Math.min(1 - nx, (b.w + padX * 2) / pageW);
    const nh = Math.min(1 - ny, (b.h + padY * 2) / pageH);
    return {
      id: `tb_${idx}`,
      text: b.str,
      x: nx,
      y: ny,
      w: nw,
      h: nh,
      fontSizePt: b.fontSizePt,
    };
  });
};

const PdfTextEditor = () => {
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfBytes, setPdfBytes] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pagePreviewUrl, setPagePreviewUrl] = useState('');
  const [pageDims, setPageDims] = useState({ w: 595, h: 842 });
  const [detectedBoxes, setDetectedBoxes] = useState([]);
  const [loadingPage, setLoadingPage] = useState(false);

  // Tool mode: 'edit_existing' | 'cover_draw' | 'add_text'
  const [toolMode, setToolMode] = useState('edit_existing');
  const [showDetectedOutlines, setShowDetectedOutlines] = useState(true);

  // User edits: { id, page, x, y, w, h, originCover?: { x, y, w, h }, text, fontId, fontSizePt, color, bold, italic, coverBg }
  const [edits, setEdits] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [dragState, setDragState] = useState(null);
  const [drawRect, setDrawRect] = useState(null);

  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const pdfProxyRef = useRef(null);
  const pageCanvasRef = useRef(null);
  const stageRef = useRef(null);
  const fileInputRef = useRef(null);

  const renderPage = async (pdfProxy, pageNum) => {
    if (!pdfProxy) return;
    setLoadingPage(true);
    try {
      const page = await pdfProxy.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const hiResViewport = page.getViewport({ scale: 2.0 });
      setPageDims({ w: baseViewport.width, h: baseViewport.height });

      const canvas = document.createElement('canvas');
      canvas.width = hiResViewport.width;
      canvas.height = hiResViewport.height;
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport: hiResViewport }).promise;
      pageCanvasRef.current = canvas;
      setPagePreviewUrl(canvas.toDataURL('image/png'));

      const textContent = await page.getTextContent();
      const boxes = extractClickableTextBoxes(textContent, baseViewport);
      setDetectedBoxes(boxes);
      if (boxes.length === 0) {
        setToolMode('cover_draw');
      }
    } catch (err) {
      setStatusMsg('โหลดหน้า PDF ไม่สำเร็จ: ' + err.message);
    } finally {
      setLoadingPage(false);
    }
  };

  const handlePdfUpload = async (file) => {
    if (!file) return;
    setStatusMsg('');
    try {
      const buf = await file.arrayBuffer();
      const proxy = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
      pdfProxyRef.current = proxy;
      setPdfFile(file);
      setPdfBytes(new Uint8Array(buf));
      setPageCount(proxy.numPages);
      setCurrentPage(1);
      setEdits([]);
      setSelectedId(null);
      setToolMode('edit_existing');
      await renderPage(proxy, 1);
    } catch (err) {
      if (err?.name === 'PasswordException') {
        setStatusMsg('ไฟล์ PDF นี้ล็อกรหัสผ่านไว้ กรุณาใช้เครื่องมือ "ล็อก/ปลดล็อก PDF" เพื่อปลดล็อกก่อนครับ');
      } else {
        setStatusMsg('เปิดไฟล์ PDF ไม่ได้: ' + err.message);
      }
    }
  };

  useEffect(() => {
    if (pdfProxyRef.current && currentPage >= 1 && currentPage <= pageCount) {
      renderPage(pdfProxyRef.current, currentPage);
    }
  }, [currentPage, pageCount]);

  // Keyboard shortcuts: Delete/Backspace to remove selected box, Arrow keys to nudge position
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!selectedId) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setEdits((prev) => {
          const target = prev.find((it) => it.id === selectedId);
          if (!target) return prev;
          if (target.originCover && target.text.trim()) {
            return prev.map((it) => (it.id === selectedId ? { ...it, text: '' } : it));
          }
          return prev.filter((it) => it.id !== selectedId);
        });
        setSelectedId(null);
        return;
      }
      const step = e.shiftKey ? 0.01 : 0.0025;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        setEdits((prev) =>
          prev.map((it) => {
            if (it.id !== selectedId) return it;
            let nx = it.x;
            let ny = it.y;
            if (e.key === 'ArrowLeft') nx = Math.max(0, it.x - step);
            if (e.key === 'ArrowRight') nx = Math.min(1 - it.w, it.x + step);
            if (e.key === 'ArrowUp') ny = Math.max(0, it.y - step);
            if (e.key === 'ArrowDown') ny = Math.min(1 - it.h, it.y + step);
            return { ...it, x: nx, y: ny };
          })
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId]);

  const getNormPt = (e) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const createEditBox = ({
    x,
    y,
    w,
    h,
    originCover = null,
    sourceBoxId = null,
    text = '',
    fontSizePt = 16,
    coverBg = '#ffffff',
  }) => {
    const id = `edit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const next = {
      id,
      page: currentPage,
      x,
      y,
      w,
      h,
      originCover,
      sourceBoxId,
      text,
      fontId: 'sarabun',
      fontSizePt,
      color: '#111827',
      bold: false,
      italic: false,
      coverBg,
    };
    setEdits((prev) => [...prev, next]);
    setSelectedId(id);
  };

  const handleClickDetectedBox = (e, box) => {
    e.stopPropagation();
    const bgHex = sampleBgColorFromCanvas(pageCanvasRef.current, box);
    const boxW = Math.max(box.w, 0.06);
    const boxH = Math.max(box.h, 0.022);
    createEditBox({
      x: box.x,
      y: box.y,
      w: boxW,
      h: boxH,
      originCover: { x: box.x, y: box.y, w: boxW, h: boxH },
      sourceBoxId: box.id,
      text: box.text,
      fontSizePt: box.fontSizePt || 16,
      coverBg: bgHex,
    });
  };

  const handleStagePointerDown = (e) => {
    if (toolMode === 'add_text') {
      const pt = getNormPt(e);
      createEditBox({
        x: Math.min(0.75, pt.x),
        y: Math.min(0.94, pt.y),
        w: 0.24,
        h: 0.032,
        text: 'ข้อความใหม่',
        fontSizePt: 16,
        coverBg: 'transparent',
      });
      return;
    }

    if (toolMode === 'cover_draw') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormPt(e);
      setDrawRect({ startX: pt.x, startY: pt.y, x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    setSelectedId(null);
  };

  const startEditDrag = (e, edit, mode) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedId(edit.id);
    setDragState({
      id: edit.id,
      mode,
      startPt: getNormPt(e),
      startEdit: { ...edit },
    });
  };

  const handleStagePointerMove = (e) => {
    if (drawRect) {
      e.preventDefault();
      const pt = getNormPt(e);
      const x = Math.min(drawRect.startX, pt.x);
      const y = Math.min(drawRect.startY, pt.y);
      const w = Math.abs(pt.x - drawRect.startX);
      const h = Math.abs(pt.y - drawRect.startY);
      setDrawRect((prev) => (prev ? { ...prev, x, y, w, h } : null));
      return;
    }

    if (!dragState) return;
    e.preventDefault();
    const pt = getNormPt(e);
    const dx = pt.x - dragState.startPt.x;
    const dy = pt.y - dragState.startPt.y;
    const se = dragState.startEdit;

    setEdits((prev) =>
      prev.map((item) => {
        if (item.id !== dragState.id) return item;
        if (dragState.mode === 'move') {
          return {
            ...item,
            x: Math.min(1 - se.w, Math.max(0, se.x + dx)),
            y: Math.min(1 - se.h, Math.max(0, se.y + dy)),
          };
        }
        return {
          ...item,
          w: Math.min(1 - se.x, Math.max(0.03, se.w + dx)),
          h: Math.min(1 - se.y, Math.max(0.018, se.h + dy)),
        };
      })
    );
  };

  const handleStagePointerUp = () => {
    if (drawRect) {
      if (drawRect.w > 0.015 && drawRect.h > 0.01) {
        const bgHex = sampleBgColorFromCanvas(pageCanvasRef.current, drawRect);
        const estPt = Math.round(Math.max(10, Math.min(36, drawRect.h * pageDims.h * 0.72)));
        createEditBox({
          x: drawRect.x,
          y: drawRect.y,
          w: drawRect.w,
          h: drawRect.h,
          text: '',
          fontSizePt: estPt,
          coverBg: bgHex,
        });
      }
      setDrawRect(null);
    }
    setDragState(null);
  };

  const updateSelected = (patch) => {
    if (!selectedId) return;
    setEdits((prev) => prev.map((it) => (it.id === selectedId ? { ...it, ...patch } : it)));
  };

  const removeEdit = (id) => {
    setEdits((prev) => prev.filter((it) => it.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  // Delete the box/text cleanly:
  // - For existing PDF text: erase the text & keep the background cover pinned, then deselect so it disappears immediately.
  // - For newly added text or whiteout boxes: remove the edit completely.
  const deleteOrEraseEdit = (ed) => {
    if (!ed) return;
    if (ed.originCover && ed.text.trim()) {
      setEdits((prev) => prev.map((it) => (it.id === ed.id ? { ...it, text: '' } : it)));
      setSelectedId(null);
    } else {
      removeEdit(ed.id);
    }
  };

  const handleExportPdf = async () => {
    if (!pdfBytes || edits.length === 0) return;
    setExporting(true);
    setStatusMsg('');
    try {
      const { pdfDoc, usedFallback } = await loadEditablePdfDoc(pdfBytes, pdfProxyRef.current);
      const pages = pdfDoc.getPages();

      for (const ed of edits) {
        const page = pages[ed.page - 1];
        if (!page) continue;
        const { width, height } = page.getSize();
        const rectX = ed.x * width;
        const rectW = ed.w * width;
        const rectH = ed.h * height;
        const rectY = height - (ed.y + ed.h) * height;

        // 1. Cover original text at its original location (originCover) or current box
        if (ed.coverBg && ed.coverBg !== 'transparent') {
          const c = hexToRgb01(ed.coverBg);
          const cov = ed.originCover || { x: ed.x, y: ed.y, w: ed.w, h: ed.h };
          page.drawRectangle({
            x: cov.x * width,
            y: height - (cov.y + cov.h) * height,
            width: cov.w * width,
            height: cov.h * height,
            color: rgb(c.r, c.g, c.b),
          });
        }

        // 2. Embed crisp 3x DPI text PNG at current (possibly moved) box position
        if (ed.text && ed.text.trim()) {
          const fontObj = EDITOR_FONTS.find((f) => f.id === ed.fontId) || EDITOR_FONTS[0];
          const { dataUrl, ptWidth, ptHeight } = renderEditTextPng(ed.text, {
            color: ed.color,
            fontSizePt: ed.fontSizePt,
            fontFamily: fontObj.family,
            bold: ed.bold,
            italic: ed.italic,
          });
          const imgBytes = await fetch(dataUrl).then((r) => r.arrayBuffer());
          const pngImg = await pdfDoc.embedPng(imgBytes);
          const textTopY = height - ed.y * height;
          page.drawImage(pngImg, {
            x: rectX,
            y: textTopY - ptHeight,
            width: ptWidth,
            height: ptHeight,
          });
        }
      }

      const outBytes = await pdfDoc.save();
      const baseName = (pdfFile?.name || 'document').replace(/\.pdf$/i, '');
      saveAs(new Blob([outBytes], { type: 'application/pdf' }), `${baseName}-edited.pdf`);
      setStatusMsg(
        usedFallback
          ? 'บันทึกไฟล์ PDF เรียบร้อย (แปลงโครงสร้างไฟล์ที่เข้ารหัส/หมุนหน้าให้อัตโนมัติ)'
          : 'บันทึกไฟล์ PDF ที่แก้ไขแล้วเรียบร้อย!'
      );
    } catch (err) {
      setStatusMsg('ส่งออก PDF ไม่สำเร็จ: ' + err.message);
    } finally {
      setExporting(false);
    }
  };

  const currentPageEdits = edits.filter((e) => e.page === currentPage);
  const editedSourceBoxIds = new Set(currentPageEdits.map((e) => e.sourceBoxId).filter(Boolean));
  const selectedEdit = edits.find((e) => e.id === selectedId) || null;
  const stageScale = stageRef.current ? stageRef.current.getBoundingClientRect().width / Math.max(1, pageDims.w) : 1;

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-rose flex items-center justify-center shrink-0">
            <FileEdit size={21} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">แก้ไขข้อความ PDF (PDF Text Editor)</h2>
            <p className="text-xs text-gray-500">
              คลิกที่ข้อความเดิมเพื่อปิดทับและพิมพ์แก้ใหม่, ลากกรอบปิดทับ (Whiteout), หรือเพิ่มข้อความกรอกฟอร์มลง PDF ได้ทันที
            </p>
          </div>
        </div>

        {pdfFile && (
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting || edits.length === 0}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold shadow-sm flex items-center gap-2 transition-all self-start sm:self-auto"
          >
            {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span>ดาวน์โหลด PDF ({edits.length} จุด)</span>
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        onChange={(e) => {
          if (e.target.files?.[0]) handlePdfUpload(e.target.files[0]);
          e.target.value = '';
        }}
        className="hidden"
      />

      {!pdfFile ? (
        <div className="space-y-3">
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) handlePdfUpload(f);
            }}
            className="bg-white p-12 rounded-2xl shadow-sm border-2 border-dashed border-gray-300 hover:border-indigo-400 hover:bg-gray-50/60 transition-all cursor-pointer text-center space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl tool-tile-rose mx-auto flex items-center justify-center">
              <Upload size={30} />
            </div>
            <div>
              <p className="font-semibold text-gray-800 text-base">คลิกเลือกไฟล์ PDF หรือลากไฟล์มาวางที่นี่</p>
              <p className="text-xs text-gray-500 mt-1">ระบบจะตรวจจับกล่องข้อความบนหน้า PDF ให้คลิกแก้ได้ทันที</p>
            </div>
          </div>
          {statusMsg && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs text-center">
              {statusMsg}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: PDF Stage (8 cols) */}
          <div className="lg:col-span-8 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            {/* Mode & Page Toolbar */}
            <div className="p-3 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1 flex-wrap">
                {[
                  { id: 'edit_existing', label: 'คลิกแก้ข้อความเดิม', icon: MousePointerClick },
                  { id: 'cover_draw', label: 'ลากกรอบปิดทับ', icon: Square },
                  { id: 'add_text', label: 'เพิ่มข้อความใหม่', icon: Type },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setToolMode(m.id)}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-all ${
                        toolMode === m.id
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      <Icon size={13} />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                {toolMode === 'edit_existing' && (
                  <button
                    type="button"
                    onClick={() => setShowDetectedOutlines((v) => !v)}
                    title="แสดง/ซ่อนกรอบข้อความที่ตรวจพบ"
                    className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-gray-600"
                  >
                    {showDetectedOutlines ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                )}
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="px-1.5 font-mono font-semibold text-gray-700">
                  {currentPage}/{pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= pageCount}
                  onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                  className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40"
                >
                  <ChevronRight size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-gray-600 font-medium"
                >
                  เปลี่ยนไฟล์
                </button>
              </div>
            </div>

            {/* Interactive Stage */}
            <div className="p-4 bg-slate-800 min-h-[480px] flex flex-col items-center justify-center select-none">
              {loadingPage && !pagePreviewUrl ? (
                <div className="text-slate-300 text-xs flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" /> กำลังโหลดหน้า PDF...
                </div>
              ) : (
                <div
                  ref={stageRef}
                  onPointerDown={handleStagePointerDown}
                  onPointerMove={handleStagePointerMove}
                  onPointerUp={handleStagePointerUp}
                  onPointerCancel={handleStagePointerUp}
                  className={`relative inline-block max-w-full shadow-2xl bg-white touch-none ${
                    toolMode === 'cover_draw'
                      ? 'cursor-crosshair'
                      : toolMode === 'add_text'
                      ? 'cursor-text'
                      : 'cursor-default'
                  }`}
                >
                  <img
                    src={pagePreviewUrl}
                    alt={`Page ${currentPage}`}
                    draggable={false}
                    className="block max-h-[640px] w-auto max-w-full pointer-events-none"
                  />

                  {/* Clickable Detected Text Boxes (hide boxes already being edited/erased) */}
                  {toolMode === 'edit_existing' &&
                    detectedBoxes
                      .filter((box) => !editedSourceBoxIds.has(box.id))
                      .map((box) => (
                        <div
                          key={box.id}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => handleClickDetectedBox(e, box)}
                          title={`คลิกเพื่อแก้: ${box.text}`}
                          style={{
                            left: `${box.x * 100}%`,
                            top: `${box.y * 100}%`,
                            width: `${box.w * 100}%`,
                            height: `${box.h * 100}%`,
                          }}
                          className={`absolute cursor-pointer transition-colors ${
                            showDetectedOutlines
                              ? 'border border-dashed border-sky-400/50 hover:border-indigo-500 hover:bg-indigo-500/15'
                              : 'hover:border hover:border-indigo-500 hover:bg-indigo-500/15'
                          }`}
                        />
                      ))}

                  {/* Drawing Cover Box Preview */}
                  {drawRect && (
                    <div
                      style={{
                        left: `${drawRect.x * 100}%`,
                        top: `${drawRect.y * 100}%`,
                        width: `${drawRect.w * 100}%`,
                        height: `${drawRect.h * 100}%`,
                      }}
                      className="absolute border-2 border-indigo-500 bg-white/80 pointer-events-none"
                    />
                  )}

                  {/* Pinned Origin Cover Rectangles (keeps original text cleanly erased even after moving the text box!) */}
                  {currentPageEdits.map((ed) => {
                    if (!ed.originCover || ed.coverBg === 'transparent') return null;
                    return (
                      <div
                        key={`cov_${ed.id}`}
                        style={{
                          left: `${ed.originCover.x * 100}%`,
                          top: `${ed.originCover.y * 100}%`,
                          width: `${ed.originCover.w * 100}%`,
                          height: `${ed.originCover.h * 100}%`,
                          backgroundColor: ed.coverBg,
                        }}
                        className="absolute pointer-events-none z-[12]"
                      />
                    );
                  })}

                  {/* User Edit Overlays (Movable & Deletable) */}
                  {currentPageEdits.map((ed) => {
                    const isSel = selectedId === ed.id;
                    const isErasedOnly = Boolean(ed.originCover && !ed.text.trim());
                    // Hide empty erased-only boxes unless explicitly selected from the sidebar list
                    if (isErasedOnly && !isSel) return null;
                    const fontObj = EDITOR_FONTS.find((f) => f.id === ed.fontId) || EDITOR_FONTS[0];
                    const showBoxBg = !ed.originCover && ed.coverBg !== 'transparent';
                    return (
                      <div
                        key={ed.id}
                        onPointerDown={(e) => startEditDrag(e, ed, 'move')}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(ed.id);
                        }}
                        style={{
                          left: `${ed.x * 100}%`,
                          top: `${ed.y * 100}%`,
                          width: `${ed.w * 100}%`,
                          height: `${ed.h * 100}%`,
                          backgroundColor: showBoxBg ? ed.coverBg : 'transparent',
                        }}
                        className={`absolute cursor-move ${
                          isSel
                            ? 'ring-2 ring-indigo-500 z-30'
                            : 'hover:ring-1 hover:ring-indigo-400 z-20'
                        }`}
                      >
                        <div
                          className="whitespace-pre leading-[1.24] pointer-events-none"
                          style={{
                            fontFamily: fontObj.family,
                            fontSize: `${Math.max(8, ed.fontSizePt * stageScale)}px`,
                            fontWeight: ed.bold ? 'bold' : 'normal',
                            fontStyle: ed.italic ? 'italic' : 'normal',
                            color: ed.color,
                            padding: '1px 2px',
                          }}
                        >
                          {ed.text}
                        </div>

                        {isSel && (
                          <>
                            {/* Floating Mini Action Bar above selected box */}
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              className="absolute -top-8 left-0 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-900 text-white shadow-lg text-[10px] whitespace-nowrap z-40"
                            >
                              <span
                                onPointerDown={(e) => startEditDrag(e, ed, 'move')}
                                className="flex items-center gap-0.5 px-1 cursor-move text-slate-300 hover:text-white"
                                title="ลากเพื่อย้ายตำแหน่ง"
                              >
                                <Move size={11} /> ย้าย
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteOrEraseEdit(ed);
                                }}
                                title={ed.originCover ? 'ลบข้อความนี้ออกจาก PDF' : 'ลบกล่องนี้'}
                                className="px-1.5 py-0.5 rounded bg-red-500/30 text-red-200 hover:bg-red-500/50 flex items-center gap-0.5"
                              >
                                <Trash2 size={10} /> ลบออก
                              </button>
                              {ed.originCover && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeEdit(ed.id);
                                  }}
                                  title="คืนข้อความต้นฉบับกลับมา"
                                  className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 hover:bg-slate-600 flex items-center gap-0.5"
                                >
                                  <RotateCcw size={10} /> คืนเดิม
                                </button>
                              )}
                            </div>

                            <div
                              onPointerDown={(e) => startEditDrag(e, ed, 'resize')}
                              title="ลากเพื่อปรับขนาดกรอบ"
                              className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-sm bg-white border-2 border-indigo-600 cursor-nwse-resize shadow"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-300 mt-3">
                {toolMode === 'edit_existing'
                  ? `ตรวจพบข้อความ ${detectedBoxes.length} จุดในหน้านี้ — คลิกที่ข้อความใดก็ได้เพื่อแก้ไขทันที (หากเป็นไฟล์สแกน ใช้โหมด "ลากกรอบปิดทับ")`
                  : toolMode === 'cover_draw'
                  ? 'ลากกรอบสี่เหลี่ยมคลุมข้อความเดิมที่ต้องการปิดทับ แล้วพิมพ์ข้อความใหม่ทางขวามือ'
                  : 'คลิกตรงพื้นที่ว่างบนหน้า PDF เพื่อวางกล่องข้อความใหม่'}
              </p>
            </div>
          </div>

          {/* Right: Edit Inspector (4 cols) */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-gray-800">
                  {selectedEdit ? 'แก้ไขข้อความที่เลือก' : 'รายละเอียดจุดแก้ไข'}
                </h3>
                {pdfFile && (
                  <span className="text-[11px] font-mono text-gray-400">{formatSize(pdfFile.size)}</span>
                )}
              </div>

              {!selectedEdit ? (
                <div className="py-8 text-center space-y-2 text-xs text-gray-400">
                  <MousePointerClick size={24} className="mx-auto text-indigo-300" />
                  <p>คลิกที่ข้อความบนหน้า PDF ด้านซ้ายเพื่อเริ่มแก้ไข</p>
                </div>
              ) : (
                <div className="space-y-3.5 animate-fade-in">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                      ข้อความใหม่ (ลบให้ว่างหากต้องการปิดทับอย่างเดียว)
                    </label>
                    <textarea
                      rows={3}
                      value={selectedEdit.text}
                      onChange={(e) => updateSelected({ text: e.target.value })}
                      placeholder="พิมพ์ข้อความใหม่..."
                      className="w-full p-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">แบบอักษร</label>
                    <select
                      value={selectedEdit.fontId}
                      onChange={(e) => updateSelected({ fontId: e.target.value })}
                      className="w-full p-2 rounded-xl border border-gray-200 bg-white text-xs font-medium outline-none focus:border-indigo-500"
                    >
                      {EDITOR_FONTS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-gray-600">ขนาดตัวอักษร (pt)</label>
                      <div className="flex items-center gap-1">
                        {[12, 14, 16, 18, 22].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => updateSelected({ fontSizePt: sz })}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                              selectedEdit.fontSizePt === sz
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-gray-600 border-gray-200'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                        <input
                          type="number"
                          min="7"
                          max="72"
                          value={selectedEdit.fontSizePt}
                          onChange={(e) =>
                            updateSelected({
                              fontSizePt: Math.max(7, Math.min(72, Number(e.target.value) || 14)),
                            })
                          }
                          className="w-11 px-1 py-0.5 rounded border border-gray-200 text-xs font-mono text-center"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateSelected({ bold: !selectedEdit.bold })}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
                          selectedEdit.bold
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                            : 'border-gray-200 text-gray-600'
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelected({ italic: !selectedEdit.italic })}
                        className={`px-2.5 py-1 rounded-lg border text-xs italic font-medium ${
                          selectedEdit.italic
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                            : 'border-gray-200 text-gray-600'
                        }`}
                      >
                        I
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-500">สีข้อความ</span>
                      {['#111827', '#1d4ed8', '#dc2626'].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => updateSelected({ color: c })}
                          style={{ backgroundColor: c }}
                          className={`w-5 h-5 rounded-full border-2 ${
                            selectedEdit.color === c ? 'border-indigo-400 scale-110' : 'border-white shadow-sm'
                          }`}
                        />
                      ))}
                      <input
                        type="color"
                        value={selectedEdit.color}
                        onChange={(e) => updateSelected({ color: e.target.value })}
                        className="w-6 h-6 rounded border border-gray-200 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Cover Background Control */}
                  <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-gray-600">
                      <span>สีพื้นหลังปิดทับข้อความเดิม</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected({
                            coverBg: sampleBgColorFromCanvas(pageCanvasRef.current, selectedEdit),
                          })
                        }
                        className="text-indigo-600 hover:underline flex items-center gap-1"
                      >
                        <Pipette size={11} /> ดูดสีอัตโนมัติ
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateSelected({ coverBg: '#ffffff' })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                          selectedEdit.coverBg === '#ffffff'
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                            : 'bg-white border-gray-200 text-gray-600'
                        }`}
                      >
                        สีขาว
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelected({ coverBg: 'transparent' })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                          selectedEdit.coverBg === 'transparent'
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                            : 'bg-white border-gray-200 text-gray-600'
                        }`}
                      >
                        โปร่งใส
                      </button>
                      <input
                        type="color"
                        value={selectedEdit.coverBg === 'transparent' ? '#ffffff' : selectedEdit.coverBg}
                        onChange={(e) => updateSelected({ coverBg: e.target.value })}
                        className="w-7 h-7 rounded border border-gray-200 cursor-pointer ml-auto"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => deleteOrEraseEdit(selectedEdit)}
                      className="flex-1 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Trash2 size={13} /> {selectedEdit.originCover ? 'ลบข้อความออก' : 'ลบกล่องนี้'}
                    </button>
                    {selectedEdit.originCover && (
                      <button
                        type="button"
                        onClick={() => removeEdit(selectedEdit.id)}
                        className="px-3 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-100 text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <RotateCcw size={13} /> คืนเดิม
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* List of Edits */}
            {edits.length > 0 && (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-700">รายการที่แก้ไข ({edits.length})</h3>
                  <button
                    type="button"
                    onClick={() => {
                      setEdits([]);
                      setSelectedId(null);
                    }}
                    className="text-[11px] text-red-600 hover:underline"
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1">
                  {edits.map((ed, idx) => (
                    <div
                      key={ed.id}
                      onClick={() => {
                        setCurrentPage(ed.page);
                        setSelectedId(ed.id);
                      }}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                        selectedId === ed.id
                          ? 'bg-indigo-50 text-indigo-700 font-semibold'
                          : 'hover:bg-gray-50 text-gray-700'
                      }`}
                    >
                      <span className="truncate">
                        #{idx + 1} (หน้า {ed.page}): {ed.text.trim() || '[ปิดทับพื้นหลัง]'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeEdit(ed.id);
                        }}
                        className="text-gray-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {statusMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2">
                <Check size={15} className="shrink-0" />
                <span>{statusMsg}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfTextEditor;
