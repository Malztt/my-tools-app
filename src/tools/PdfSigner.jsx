import React, { useState, useEffect, useRef } from 'react';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjs from 'pdfjs-dist';
import { loadEditablePdfDoc } from './pdfSafeLoad';
import {
  PenTool,
  Upload,
  Download,
  Trash2,
  Plus,
  ChevronLeft,
  ChevronRight,
  Type,
  Image as ImageIcon,
  Calendar,
  Save,
  RotateCcw,
  Check,
  Stamp,
  Loader2,
  Layers,
  BookmarkPlus,
  Ungroup,
} from 'lucide-react';
import { downloadBlob as saveAs } from '../downloadManager';

const SAVED_SIGS_KEY = 'worktools_saved_signatures_v1';
const SAVED_PRESETS_KEY = 'worktools_signer_group_presets_v1';

const formatSize = (bytes) => {
  if (!bytes) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

// Remove white/near-white background from an uploaded signature photo
const cleanSignatureImage = (dataUrl, threshold = 215) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;

      let minX = canvas.width;
      let minY = canvas.height;
      let maxX = 0;
      let maxY = 0;

      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const idx = (y * canvas.width + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > threshold) {
            data[idx + 3] = 0;
          } else {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      ctx.putImageData(imageData, 0, 0);

      if (maxX > minX && maxY > minY) {
        const pad = 8;
        const sx = Math.max(0, minX - pad);
        const sy = Math.max(0, minY - pad);
        const sw = Math.min(canvas.width - sx, maxX - minX + pad * 2);
        const sh = Math.min(canvas.height - sy, maxY - minY + pad * 2);
        const cropped = document.createElement('canvas');
        cropped.width = sw;
        cropped.height = sh;
        cropped.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
        resolve(cropped.toDataURL('image/png'));
      } else {
        resolve(canvas.toDataURL('image/png'));
      }
    };
    img.onerror = reject;
    img.src = dataUrl;
  });

const SIGNER_FONTS = [
  {
    id: 'sarabun',
    label: 'TH Sarabun PSK (เอกสารราชการ)',
    family: '"THSarabunPSK", system-ui, -apple-system, sans-serif',
  },
  {
    id: 'sans',
    label: 'Sans-Serif (ทันสมัย / สะอาดตา)',
    family: '"Sarabun", "Noto Sans Thai", system-ui, -apple-system, sans-serif',
  },
  {
    id: 'serif',
    label: 'Serif (ทางการ / มีหัว)',
    family: '"Angsana New", "Cordia New", Georgia, "Times New Roman", serif',
  },
  {
    id: 'cursive',
    label: 'ลายมือ / ลายเซ็น (Cursive)',
    family: '"Brush Script MT", "Segoe Script", "Snell Roundhand", "Apple Chancery", cursive',
  },
  {
    id: 'mono',
    label: 'Monospace (รหัส / ตัวเลข)',
    family: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
];

// Render Thai/Unicode text or stamp to a crisp 3x DPI transparent PNG for reliable PDF embedding
const renderTextStampPng = (
  text,
  {
    color = '#1e293b',
    fontSizePt = 16,
    fontFamily = SIGNER_FONTS[0].family,
    bold = false,
    italic = false,
    isStamp = false,
  } = {}
) => {
  const scale = 3; // 3x DPI for crisp text on PDF
  const pxSize = Math.max(8, Number(fontSizePt) || 16) * scale;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const weight = bold || isStamp ? 'bold ' : '';
  const style = italic ? 'italic ' : '';
  const font = `${style}${weight}${pxSize}px ${fontFamily}`;
  ctx.font = font;
  const lines = String(text || '').split('\n');
  const lineH = Math.round(pxSize * 1.28);
  const maxW = Math.max(40 * scale, ...lines.map((l) => Math.ceil(ctx.measureText(l).width)));
  const padX = (isStamp ? 12 : 6) * scale;
  const padY = (isStamp ? 8 : 4) * scale;

  canvas.width = maxW + padX * 2;
  canvas.height = lines.length * lineH + padY * 2;

  ctx.font = font;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;

  if (isStamp) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, Math.round(1.6 * scale));
    const inset = ctx.lineWidth;
    ctx.strokeRect(inset, inset, canvas.width - inset * 2, canvas.height - inset * 2);
  }

  lines.forEach((line, idx) => {
    const w = ctx.measureText(line).width;
    const x = isStamp ? (canvas.width - w) / 2 : padX;
    ctx.fillText(line, x, padY + idx * lineH);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspect: canvas.width / canvas.height,
    ptWidth: canvas.width / scale,
    ptHeight: canvas.height / scale,
  };
};

const PdfSigner = () => {
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfBytes, setPdfBytes] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pagePreviewUrl, setPagePreviewUrl] = useState('');
  const [pageDims, setPageDims] = useState({ w: 595, h: 842 });
  const [loadingPage, setLoadingPage] = useState(false);

  // Saved signatures library (localStorage)
  const [savedSigs, setSavedSigs] = useState(() => {
    try {
      const raw = localStorage.getItem(SAVED_SIGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Saved group presets (localStorage)
  const [savedPresets, setSavedPresets] = useState(() => {
    try {
      const raw = localStorage.getItem(SAVED_PRESETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [presetName, setPresetName] = useState('');
  const [showPresetForm, setShowPresetForm] = useState(false);
  const [moveAsGroup, setMoveAsGroup] = useState(true);

  // Signature creator panel
  const [creatorTab, setCreatorTab] = useState('draw'); // draw, upload, text
  const [penColor, setPenColor] = useState('#1d4ed8'); // blue ink default
  const [penWidth, setPenWidth] = useState(3);
  const [hasDrawing, setHasDrawing] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [textColor, setTextColor] = useState('#1e293b');
  const [textFontId, setTextFontId] = useState('sarabun');
  const [textFontSize, setTextFontSize] = useState(16);
  const [textBold, setTextBold] = useState(false);
  const [textItalic, setTextItalic] = useState(false);
  const [isStampStyle, setIsStampStyle] = useState(false);

  // Placed items on PDF: { id, page, dataUrl, x, y, w, h } (normalized 0..1)
  const [placements, setPlacements] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [dragState, setDragState] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const drawCanvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const lastPtRef = useRef(null);
  const stageRef = useRef(null);
  const pdfDocProxyRef = useRef(null);
  const fileInputRef = useRef(null);
  const sigUploadRef = useRef(null);

  const persistSavedSigs = (next) => {
    setSavedSigs(next);
    try {
      localStorage.setItem(SAVED_SIGS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  };

  const persistSavedPresets = (next) => {
    setSavedPresets(next);
    try {
      localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  };

  const handleSaveGroupPreset = () => {
    const pageItems = placements.filter((p) => p.page === currentPage);
    if (pageItems.length === 0) return;

    const minX = Math.min(...pageItems.map((p) => p.x));
    const minY = Math.min(...pageItems.map((p) => p.y));
    const maxX = Math.max(...pageItems.map((p) => p.x + p.w));
    const maxY = Math.max(...pageItems.map((p) => p.y + p.h));

    const name = presetName.trim() || `ชุดพรีเซต #${savedPresets.length + 1}`;
    const preset = {
      id: `preset_${Date.now()}`,
      name,
      bboxW: Math.max(0.05, maxX - minX),
      bboxH: Math.max(0.05, maxY - minY),
      items: pageItems.map((p) => ({
        dataUrl: p.dataUrl,
        relX: p.x - minX,
        relY: p.y - minY,
        w: p.w,
        h: p.h,
        ...(p.textMeta ? { textMeta: p.textMeta } : {}),
      })),
    };

    persistSavedPresets([preset, ...savedPresets].slice(0, 12));
    setPresetName('');
    setShowPresetForm(false);
    setStatusMsg(`บันทึกชุดพรีเซต "${name}" (${pageItems.length} ชิ้น) เรียบร้อย!`);
  };

  const handleApplyGroupPreset = (preset) => {
    if (!preset?.items?.length) return;
    const groupId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const originX = Math.min(Math.max(0.04, 0.5 - (preset.bboxW || 0.25) / 2), Math.max(0.04, 0.96 - (preset.bboxW || 0.25)));
    const originY = Math.min(Math.max(0.04, 0.68 - (preset.bboxH || 0.2) / 2), Math.max(0.04, 0.96 - (preset.bboxH || 0.2)));

    const newItems = preset.items.map((it, idx) => ({
      id: `sig_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      page: currentPage,
      groupId,
      dataUrl: it.dataUrl,
      x: Math.min(1 - it.w, Math.max(0, originX + it.relX)),
      y: Math.min(1 - it.h, Math.max(0, originY + it.relY)),
      w: it.w,
      h: it.h,
      ...(it.textMeta ? { textMeta: { ...it.textMeta } } : {}),
    }));

    setPlacements((prev) => [...prev, ...newItems]);
    setSelectedId(newItems[0]?.id || null);
    setMoveAsGroup(true);
  };

  const handleUngroupSelected = (groupId) => {
    if (!groupId) return;
    setPlacements((prev) =>
      prev.map((p) => (p.groupId === groupId ? { ...p, groupId: undefined } : p))
    );
  };

  // Render active PDF page preview
  const renderPage = async (pdfProxy, pageNum) => {
    if (!pdfProxy) return;
    setLoadingPage(true);
    try {
      const page = await pdfProxy.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.5 });
      const baseViewport = page.getViewport({ scale: 1.0 });
      setPageDims({ w: baseViewport.width, h: baseViewport.height });

      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
      setPagePreviewUrl(canvas.toDataURL('image/png'));
    } catch (err) {
      setStatusMsg('แสดงหน้า PDF ไม่สำเร็จ: ' + err.message);
    } finally {
      setLoadingPage(false);
    }
  };

  const handlePdfUpload = async (file) => {
    if (!file) return;
    setStatusMsg('');
    try {
      const buf = await file.arrayBuffer();
      const copyForPdfJs = buf.slice(0);
      const pdfProxy = await pdfjs.getDocument({ data: copyForPdfJs }).promise;
      pdfDocProxyRef.current = pdfProxy;
      setPdfFile(file);
      setPdfBytes(new Uint8Array(buf));
      setPageCount(pdfProxy.numPages);
      setCurrentPage(1);
      setPlacements([]);
      setSelectedId(null);
      await renderPage(pdfProxy, 1);
    } catch (err) {
      if (err?.name === 'PasswordException') {
        setStatusMsg('ไฟล์ PDF นี้ล็อกรหัสผ่านไว้ กรุณาใช้เครื่องมือ "ล็อก/ปลดล็อก PDF" เพื่อปลดล็อกก่อนครับ');
      } else {
        setStatusMsg('เปิดไฟล์ PDF ไม่ได้: ' + err.message);
      }
    }
  };

  useEffect(() => {
    if (pdfDocProxyRef.current && currentPage >= 1 && currentPage <= pageCount) {
      renderPage(pdfDocProxyRef.current, currentPage);
    }
  }, [currentPage, pageCount]);

  // --- Drawing Pad Handlers ---
  const getCanvasCoords = (e) => {
    const canvas = drawCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCanvasCoords(e);
    lastPtRef.current = pt;
    const ctx = drawCanvasRef.current.getContext('2d');
    ctx.beginPath();
    ctx.fillStyle = penColor;
    ctx.arc(pt.x, pt.y, penWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    setHasDrawing(true);
  };

  const moveDraw = (e) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const pt = getCanvasCoords(e);
    const ctx = drawCanvasRef.current.getContext('2d');
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const endDraw = () => {
    isDrawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearDrawPad = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawing(false);
  };

  const exportDrawPadTrimmed = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return null;
    const pad = 10;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + pad * 2);
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return { dataUrl: out.toDataURL('image/png'), aspect: sw / sh };
  };

  const placeItemOnPage = (dataUrl, aspect = 2.4, defaultWidthRatio = 0.24, extra = {}) => {
    const pageAspect = pageDims.w / pageDims.h;
    const w = Math.min(0.85, Math.max(0.06, defaultWidthRatio));
    const h = Math.min(0.45, (w * pageAspect) / Math.max(0.25, aspect));
    const id = `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextItem = {
      id,
      page: currentPage,
      dataUrl,
      x: Math.max(0.05, 0.5 - w / 2),
      y: Math.max(0.05, 0.7 - h / 2),
      w,
      h,
      ...extra,
    };
    setPlacements((prev) => [...prev, nextItem]);
    setSelectedId(id);
    return nextItem;
  };

  const handleUseDrawnSig = (saveToLibrary = false) => {
    const trimmed = exportDrawPadTrimmed();
    if (!trimmed) return;
    if (saveToLibrary) {
      const next = [
        { id: `lib_${Date.now()}`, dataUrl: trimmed.dataUrl, aspect: trimmed.aspect },
        ...savedSigs,
      ].slice(0, 8);
      persistSavedSigs(next);
    }
    if (pdfFile) {
      placeItemOnPage(trimmed.dataUrl, trimmed.aspect);
    }
    clearDrawPad();
  };

  const handleUploadSigImage = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const cleaned = await cleanSignatureImage(ev.target.result);
        const img = new Image();
        img.onload = () => {
          const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
          const next = [
            { id: `lib_${Date.now()}`, dataUrl: cleaned, aspect },
            ...savedSigs,
          ].slice(0, 8);
          persistSavedSigs(next);
          if (pdfFile) placeItemOnPage(cleaned, aspect);
        };
        img.src = cleaned;
      } catch (err) {
        setStatusMsg('ประมวลผลรูปลายเซ็นไม่สำเร็จ: ' + err.message);
      }
    };
    reader.readAsDataURL(f);
  };

  const activeFont = SIGNER_FONTS.find((f) => f.id === textFontId) || SIGNER_FONTS[0];

  const syncTextControlsFromMeta = (meta) => {
    if (!meta) return;
    setTextInput(meta.text ?? '');
    setTextColor(meta.color ?? '#1e293b');
    setTextFontId(meta.fontId ?? 'sarabun');
    setTextFontSize(meta.fontSizePt ?? 16);
    setTextBold(Boolean(meta.bold));
    setTextItalic(Boolean(meta.italic));
    setIsStampStyle(Boolean(meta.isStamp));
  };

  const selectPlacement = (item) => {
    if (!item) {
      setSelectedId(null);
      return;
    }
    setSelectedId(item.id);
    if (item.textMeta) {
      setCreatorTab('text');
      syncTextControlsFromMeta(item.textMeta);
    }
  };

  const updateSelectedTextPlacement = (patch) => {
    if (!selectedId) return;
    setPlacements((prev) =>
      prev.map((item) => {
        if (item.id !== selectedId || !item.textMeta) return item;
        const nextMeta = { ...item.textMeta, ...patch };
        if (!String(nextMeta.text || '').trim()) {
          return { ...item, textMeta: nextMeta };
        }
        const fontObj = SIGNER_FONTS.find((f) => f.id === nextMeta.fontId) || SIGNER_FONTS[0];
        const { dataUrl, aspect, ptWidth } = renderTextStampPng(nextMeta.text, {
          color: nextMeta.color,
          fontSizePt: nextMeta.fontSizePt,
          fontFamily: fontObj.family,
          bold: nextMeta.bold,
          italic: nextMeta.italic,
          isStamp: nextMeta.isStamp,
        });

        const onlyColorChanged =
          Object.keys(patch).length === 1 && Object.prototype.hasOwnProperty.call(patch, 'color');

        if (onlyColorChanged) {
          return { ...item, dataUrl, textMeta: nextMeta };
        }

        const pageAspect = pageDims.w / Math.max(1, pageDims.h);
        const nextW = Math.min(0.85, Math.max(0.06, ptWidth / Math.max(100, pageDims.w)));
        const nextH = Math.min(0.45, (nextW * pageAspect) / Math.max(0.25, aspect));
        return {
          ...item,
          dataUrl,
          w: nextW,
          h: nextH,
          x: Math.min(1 - nextW, Math.max(0, item.x)),
          y: Math.min(1 - nextH, Math.max(0, item.y)),
          textMeta: nextMeta,
        };
      })
    );
  };

  const handleAddTextStamp = (customText = null, stamp = null) => {
    const txt = (customText ?? textInput).trim();
    if (!txt) return;
    const useStamp = stamp ?? isStampStyle;
    const textMeta = {
      text: txt,
      color: textColor,
      fontId: textFontId,
      fontSizePt: textFontSize,
      bold: textBold,
      italic: textItalic,
      isStamp: useStamp,
    };
    const { dataUrl, aspect, ptWidth } = renderTextStampPng(txt, {
      color: textMeta.color,
      fontSizePt: textMeta.fontSizePt,
      fontFamily: activeFont.family,
      bold: textMeta.bold,
      italic: textMeta.italic,
      isStamp: textMeta.isStamp,
    });
    const exactWidthRatio = Math.min(0.85, Math.max(0.06, ptWidth / Math.max(100, pageDims.w)));
    placeItemOnPage(dataUrl, aspect, exactWidthRatio, { textMeta });
    syncTextControlsFromMeta(textMeta);
  };

  const toThaiDigits = (str) =>
    String(str).replace(/[0-9]/g, (d) => '๐๑๒๓๔๕๖๗๘๙'[Number(d)]);

  const addTodayDate = () => {
    const thaiMonths = [
      'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
      'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
    ];
    const now = new Date();
    const day = toThaiDigits(now.getDate());
    const month = thaiMonths[now.getMonth()];
    const shortYear = toThaiDigits(String(now.getFullYear() + 543).slice(-2));
    handleAddTextStamp(`${day} ${month}${shortYear}`, false);
  };

  // --- Drag & Resize on PDF Stage ---
  const getNormStagePt = (e) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const startItemDrag = (e, item, mode) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    selectPlacement(item);

    const groupSnapshots =
      mode === 'move' && moveAsGroup && item.groupId
        ? placements
            .filter((p) => p.page === item.page && p.groupId === item.groupId)
            .map((p) => ({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h }))
        : null;

    setDragState({
      id: item.id,
      mode,
      startPt: getNormStagePt(e),
      startItem: { ...item },
      groupSnapshots,
    });
  };

  const onStagePointerMove = (e) => {
    if (!dragState) return;
    e.preventDefault();
    const pt = getNormStagePt(e);
    const dx = pt.x - dragState.startPt.x;
    const dy = pt.y - dragState.startPt.y;
    const si = dragState.startItem;

    if (dragState.mode === 'move' && dragState.groupSnapshots && dragState.groupSnapshots.length > 1) {
      const minX = Math.min(...dragState.groupSnapshots.map((g) => g.x));
      const minY = Math.min(...dragState.groupSnapshots.map((g) => g.y));
      const maxX = Math.max(...dragState.groupSnapshots.map((g) => g.x + g.w));
      const maxY = Math.max(...dragState.groupSnapshots.map((g) => g.y + g.h));

      const clampedDx = Math.min(1 - maxX, Math.max(-minX, dx));
      const clampedDy = Math.min(1 - maxY, Math.max(-minY, dy));
      const snapMap = new Map(dragState.groupSnapshots.map((g) => [g.id, g]));

      setPlacements((prev) =>
        prev.map((item) => {
          const snap = snapMap.get(item.id);
          if (!snap) return item;
          return {
            ...item,
            x: snap.x + clampedDx,
            y: snap.y + clampedDy,
          };
        })
      );
      return;
    }

    if (dragState.mode === 'resize' && si.textMeta) {
      const ratio = si.h / Math.max(0.01, si.w);
      const nextW = Math.min(1 - si.x, Math.max(0.05, si.w + dx));
      const nextH = Math.min(1 - si.y, nextW * ratio);
      const scaleFactor = nextW / Math.max(0.01, si.w);
      const nextFontSizePt = Math.max(8, Math.min(72, Math.round((si.textMeta.fontSizePt || 16) * scaleFactor)));
      setTextFontSize(nextFontSizePt);
      setPlacements((prev) =>
        prev.map((item) => {
          if (item.id !== dragState.id) return item;
          return {
            ...item,
            w: nextW,
            h: nextH,
            textMeta: item.textMeta ? { ...item.textMeta, fontSizePt: nextFontSizePt } : item.textMeta,
          };
        })
      );
      return;
    }

    setPlacements((prev) =>
      prev.map((item) => {
        if (item.id !== dragState.id) return item;
        if (dragState.mode === 'move') {
          return {
            ...item,
            x: Math.min(1 - si.w, Math.max(0, si.x + dx)),
            y: Math.min(1 - si.h, Math.max(0, si.y + dy)),
          };
        }
        // Proportional resize from bottom-right corner
        const ratio = si.h / Math.max(0.01, si.w);
        const nextW = Math.min(1 - si.x, Math.max(0.05, si.w + dx));
        const nextH = Math.min(1 - si.y, nextW * ratio);
        return { ...item, w: nextW, h: nextH };
      })
    );
  };

  const endItemDrag = () => {
    if (dragState?.mode === 'resize' && dragState.startItem?.textMeta) {
      const targetId = dragState.id;
      setPlacements((prev) =>
        prev.map((item) => {
          if (item.id !== targetId || !item.textMeta || !String(item.textMeta.text || '').trim()) {
            return item;
          }
          const fontObj = SIGNER_FONTS.find((f) => f.id === item.textMeta.fontId) || SIGNER_FONTS[0];
          const { dataUrl, aspect, ptWidth } = renderTextStampPng(item.textMeta.text, {
            color: item.textMeta.color,
            fontSizePt: item.textMeta.fontSizePt,
            fontFamily: fontObj.family,
            bold: item.textMeta.bold,
            italic: item.textMeta.italic,
            isStamp: item.textMeta.isStamp,
          });
          const pageAspect = pageDims.w / Math.max(1, pageDims.h);
          const exactW = Math.min(0.85, Math.max(0.05, ptWidth / Math.max(100, pageDims.w)));
          const exactH = Math.min(0.45, (exactW * pageAspect) / Math.max(0.25, aspect));
          return {
            ...item,
            dataUrl,
            w: exactW,
            h: exactH,
            x: Math.min(1 - exactW, Math.max(0, item.x)),
            y: Math.min(1 - exactH, Math.max(0, item.y)),
          };
        })
      );
    }
    setDragState(null);
  };

  const removePlacement = (id) => {
    setPlacements((prev) => prev.filter((p) => p.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  // --- Export Signed PDF ---
  const handleExportPdf = async () => {
    if (!pdfBytes || placements.length === 0) return;
    setExporting(true);
    setStatusMsg('');
    try {
      const { pdfDoc, usedFallback } = await loadEditablePdfDoc(pdfBytes, pdfDocProxyRef.current);
      pdfDoc.registerFontkit(fontkit);
      const pages = pdfDoc.getPages();

      for (const item of placements) {
        const page = pages[item.page - 1];
        if (!page) continue;
        const { width, height } = page.getSize();
        const imgBytes = await fetch(item.dataUrl).then((r) => r.arrayBuffer());
        const pngImage = await pdfDoc.embedPng(imgBytes);
        const drawW = item.w * width;
        const drawH = item.h * height;
        const drawX = item.x * width;
        const drawY = height - (item.y + item.h) * height;
        page.drawImage(pngImage, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });
      }

      const outBytes = await pdfDoc.save();
      const blob = new Blob([outBytes], { type: 'application/pdf' });
      const baseName = (pdfFile?.name || 'document').replace(/\.pdf$/i, '');
      saveAs(blob, `${baseName}-signed.pdf`);
      setStatusMsg(
        usedFallback
          ? 'บันทึกเอกสาร PDF ที่เซ็นแล้วเรียบร้อย (แปลงโครงสร้างไฟล์ที่เข้ารหัส/หมุนหน้าให้อัตโนมัติ)'
          : 'บันทึกเอกสาร PDF ที่เซ็นแล้วเรียบร้อย!'
      );
    } catch (err) {
      setStatusMsg('ส่งออก PDF ไม่สำเร็จ: ' + err.message);
    } finally {
      setExporting(false);
    }
  };

  const currentPagePlacements = placements.filter((p) => p.page === currentPage);
  const selectedItem = placements.find((p) => p.id === selectedId) || null;
  const selectedTextItem = selectedItem?.textMeta ? selectedItem : null;
  const selectedGroupId = selectedItem?.groupId || null;

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-rose flex items-center justify-center shrink-0">
            <PenTool size={21} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">เซ็นเอกสาร PDF (PDF Signer)</h2>
            <p className="text-xs text-gray-500">
              วาดลายเซ็น อัปโหลดรูปลายเซ็น (ตัดพื้นหลังขาวอัตโนมัติ) ใส่วันที่/ตราประทับ แล้วลากวางบนหน้า PDF ได้ทันที
            </p>
          </div>
        </div>

        {pdfFile && (
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting || placements.length === 0}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold shadow-sm flex items-center gap-2 transition-all self-start sm:self-auto"
          >
            {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span>ดาวน์โหลด PDF ({placements.length} จุด)</span>
          </button>
        )}
      </div>

      {/* Hidden PDF Input */}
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
              <p className="font-semibold text-gray-800 text-base">คลิกเพื่อเลือกไฟล์ PDF หรือลากไฟล์มาวางที่นี่</p>
              <p className="text-xs text-gray-500 mt-1">รองรับเอกสาร PDF ทุกขนาด สามารถวางลายเซ็นได้หลายหน้า</p>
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
          {/* Left: PDF Canvas Stage (7 cols) */}
          <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            {/* Page Toolbar */}
            <div className="p-3 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-gray-700 truncate max-w-[160px]">{pdfFile.name}</span>
                <span className="text-gray-400 font-mono">{formatSize(pdfFile.size)}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 disabled:opacity-40"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="px-2 font-mono font-semibold text-gray-700">
                  หน้า {currentPage} / {pageCount}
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
                  className="ml-1 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-gray-600 font-medium"
                >
                  เปลี่ยนไฟล์
                </button>
              </div>
            </div>

            {/* Interactive PDF Page */}
            <div
              className="p-4 bg-slate-800 min-h-[460px] flex flex-col items-center justify-center select-none"
              onClick={() => setSelectedId(null)}
            >
              {loadingPage && !pagePreviewUrl ? (
                <div className="text-slate-300 text-xs flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" /> กำลังโหลดหน้า PDF...
                </div>
              ) : (
                <div
                  ref={stageRef}
                  onPointerMove={onStagePointerMove}
                  onPointerUp={endItemDrag}
                  onPointerCancel={endItemDrag}
                  className="relative inline-block max-w-full shadow-2xl bg-white touch-none"
                >
                  <img
                    src={pagePreviewUrl}
                    alt={`Page ${currentPage}`}
                    draggable={false}
                    className="block max-h-[600px] w-auto max-w-full pointer-events-none"
                  />

                  {currentPagePlacements.map((item) => {
                    const isSel = selectedId === item.id;
                    const inSelectedGroup = Boolean(selectedGroupId && item.groupId === selectedGroupId);
                    return (
                      <div
                        key={item.id}
                        onPointerDown={(e) => startItemDrag(e, item, 'move')}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectPlacement(item);
                        }}
                        style={{
                          left: `${item.x * 100}%`,
                          top: `${item.y * 100}%`,
                          width: `${item.w * 100}%`,
                          height: `${item.h * 100}%`,
                        }}
                        className={`absolute cursor-move group ${
                          isSel
                            ? 'ring-2 ring-indigo-500 bg-indigo-500/5'
                            : inSelectedGroup && moveAsGroup
                            ? 'ring-1 ring-dashed ring-indigo-400 bg-indigo-500/5'
                            : 'hover:ring-1 hover:ring-indigo-400/70'
                        }`}
                      >
                        <img
                          src={item.dataUrl}
                          alt="Signature"
                          draggable={false}
                          className="w-full h-full object-contain pointer-events-none"
                        />

                        {isSel && (
                          <>
                            {item.textMeta && (
                              <div className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-mono font-semibold shadow whitespace-nowrap pointer-events-none">
                                {item.textMeta.fontSizePt} pt
                              </div>
                            )}
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                removePlacement(item.id);
                              }}
                              title="ลบรายการนี้"
                              className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center shadow hover:bg-red-700"
                            >
                              <Trash2 size={12} />
                            </button>
                            <div
                              onPointerDown={(e) => startItemDrag(e, item, 'resize')}
                              title="ลากเพื่อปรับขนาด"
                              className="absolute -bottom-2 -right-2 w-4 h-4 rounded-sm bg-white border-2 border-indigo-600 cursor-nwse-resize shadow"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                <p className="text-[11px] text-slate-300">
                  คลิกลายเซ็นเพื่อลากย้ายตำแหน่ง หรือดึงมุมขวาล่างเพื่อปรับขนาด
                </p>
                {selectedGroupId && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-700/90 border border-slate-600 text-[11px] text-slate-100"
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={moveAsGroup}
                        onChange={(e) => setMoveAsGroup(e.target.checked)}
                        className="accent-indigo-400"
                      />
                      <span>ย้ายทั้งกลุ่มพร้อมกัน</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleUngroupSelected(selectedGroupId)}
                      className="text-amber-300 hover:underline flex items-center gap-0.5 pl-1 border-l border-slate-500"
                    >
                      <Ungroup size={11} /> แยกกลุ่ม
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Signature Creator & Saved Library (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              {/* Tabs */}
              <div className="grid grid-cols-3 border-b border-gray-100">
                {[
                  { id: 'draw', label: 'วาดลายเซ็น', icon: PenTool },
                  { id: 'upload', label: 'อัปโหลดรูป', icon: ImageIcon },
                  { id: 'text', label: 'ข้อความ/วันที่', icon: Type },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCreatorTab(t.id)}
                      className={`py-3 px-2 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                        creatorTab === t.id
                          ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/50'
                          : 'text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      <Icon size={14} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-4 space-y-4">
                {creatorTab === 'draw' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {[
                          { color: '#1d4ed8', label: 'หมึกน้ำเงิน' },
                          { color: '#0f172a', label: 'หมึกดำ' },
                          { color: '#dc2626', label: 'หมึกแดง' },
                        ].map((c) => (
                          <button
                            key={c.color}
                            type="button"
                            onClick={() => setPenColor(c.color)}
                            title={c.label}
                            style={{ backgroundColor: c.color }}
                            className={`w-6 h-6 rounded-full border-2 transition-transform ${
                              penColor === c.color ? 'border-indigo-400 scale-110' : 'border-white shadow-sm'
                            }`}
                          />
                        ))}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <span>ความหนา</span>
                        <input
                          type="range"
                          min="1.5"
                          max="6"
                          step="0.5"
                          value={penWidth}
                          onChange={(e) => setPenWidth(Number(e.target.value))}
                          className="w-20 accent-indigo-600"
                        />
                      </div>
                    </div>

                    <div className="relative rounded-xl border-2 border-dashed border-gray-300 bg-white overflow-hidden">
                      <canvas
                        ref={drawCanvasRef}
                        width={520}
                        height={200}
                        onPointerDown={startDraw}
                        onPointerMove={moveDraw}
                        onPointerUp={endDraw}
                        onPointerCancel={endDraw}
                        className="w-full h-40 cursor-crosshair touch-none block"
                      />
                      {!hasDrawing && (
                        <span className="absolute inset-0 flex items-center justify-center text-xs text-gray-400 pointer-events-none">
                          เซ็นชื่อในกรอบนี้ด้วยเมาส์หรือ Trackpad
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={clearDrawPad}
                        className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-gray-600 flex items-center gap-1"
                      >
                        <RotateCcw size={13} /> ล้าง
                      </button>
                      <button
                        type="button"
                        disabled={!hasDrawing}
                        onClick={() => handleUseDrawnSig(true)}
                        className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Save size={13} /> วางลง PDF + บันทึกไว้ใช้ซ้ำ
                      </button>
                    </div>
                  </div>
                )}

                {creatorTab === 'upload' && (
                  <div className="space-y-3">
                    <input
                      ref={sigUploadRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadSigImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => sigUploadRef.current?.click()}
                      className="w-full py-8 px-4 rounded-xl border-2 border-dashed border-gray-300 hover:border-indigo-400 hover:bg-gray-50 text-center space-y-2 transition-all"
                    >
                      <Upload size={24} className="mx-auto text-indigo-500" />
                      <div className="text-xs font-semibold text-gray-700">
                        เลือกรูปลายเซ็น (ถ่ายจากกระดาษขาวหรือ PNG)
                      </div>
                      <p className="text-[11px] text-gray-400">
                        ระบบจะตัดพื้นหลังสีขาวออกให้เหลือแต่เส้นลายเซ็นโปร่งใสอัตโนมัติ
                      </p>
                    </button>
                  </div>
                )}

                {creatorTab === 'text' && (
                  <div className="space-y-3">
                    {selectedTextItem && (
                      <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-indigo-700">
                          กำลังแก้ไขข้อความที่เลือกบน PDF (ปรับแล้วเปลี่ยนทันที)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(null);
                            setTextInput('');
                          }}
                          className="px-2 py-0.5 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-700 shrink-0"
                        >
                          + เพิ่มอันใหม่
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={addTodayDate}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-indigo-50 hover:text-indigo-700 text-xs font-medium text-gray-700 flex items-center gap-1"
                      >
                        <Calendar size={12} /> ใส่วันที่วันนี้ (พ.ศ.)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddTextStamp('สำเนาถูกต้อง', false)}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-indigo-50 hover:text-indigo-700 text-xs font-medium text-gray-700 flex items-center gap-1"
                      >
                        <Stamp size={12} /> สำเนาถูกต้อง
                      </button>
                    </div>

                    <textarea
                      rows={2}
                      value={textInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTextInput(val);
                        if (selectedTextItem) updateSelectedTextPlacement({ text: val });
                      }}
                      placeholder="พิมพ์ชื่อในวงเล็บ เช่น (นายสมชาย ใจดี) หรือข้อความที่ต้องการ..."
                      className="w-full p-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:border-indigo-500"
                    />

                    {/* Font Family & Font Size Controls */}
                    <div className="space-y-2.5 p-3 rounded-xl bg-gray-50 border border-gray-200">
                      <div>
                        <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                          แบบอักษร (Font)
                        </label>
                        <select
                          value={textFontId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTextFontId(val);
                            if (selectedTextItem) updateSelectedTextPlacement({ fontId: val });
                          }}
                          className="w-full p-2 rounded-lg border border-gray-200 bg-white text-xs font-medium outline-none focus:border-indigo-500"
                        >
                          {SIGNER_FONTS.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-gray-600">
                            ขนาดตัวอักษร (pt)
                          </label>
                          <div className="flex items-center gap-1">
                            {[12, 14, 16, 20, 28].map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => {
                                  setTextFontSize(sz);
                                  if (selectedTextItem) updateSelectedTextPlacement({ fontSizePt: sz });
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors ${
                                  textFontSize === sz
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                                }`}
                              >
                                {sz}
                              </button>
                            ))}
                            <input
                              type="number"
                              min="8"
                              max="72"
                              value={textFontSize}
                              onChange={(e) => {
                                const sz = Math.max(8, Math.min(72, Number(e.target.value) || 16));
                                setTextFontSize(sz);
                                if (selectedTextItem) updateSelectedTextPlacement({ fontSizePt: sz });
                              }}
                              className="w-12 px-1.5 py-0.5 rounded border border-gray-200 bg-white text-xs font-mono text-center outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>
                        <input
                          type="range"
                          min="8"
                          max="48"
                          value={Math.min(48, textFontSize)}
                          onChange={(e) => {
                            const sz = Number(e.target.value);
                            setTextFontSize(sz);
                            if (selectedTextItem) updateSelectedTextPlacement({ fontSizePt: sz });
                          }}
                          className="w-full accent-indigo-600"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const next = !textBold;
                              setTextBold(next);
                              if (selectedTextItem) updateSelectedTextPlacement({ bold: next });
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors ${
                              textBold
                                ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                                : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-100'
                            }`}
                          >
                            B ตัวหนา
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !textItalic;
                              setTextItalic(next);
                              if (selectedTextItem) updateSelectedTextPlacement({ italic: next });
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-xs italic font-medium transition-colors ${
                              textItalic
                                ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                                : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-100'
                            }`}
                          >
                            I ตัวเอียง
                          </button>
                        </div>

                        <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isStampStyle}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setIsStampStyle(next);
                              if (selectedTextItem) updateSelectedTextPlacement({ isStamp: next });
                            }}
                            className="accent-indigo-600"
                          />
                          <span>กรอบตราประทับ</span>
                        </label>
                      </div>
                    </div>

                    {/* Live Font Preview */}
                    <div className="p-3 rounded-xl border border-dashed border-gray-300 bg-white min-h-[48px] flex items-center justify-center overflow-hidden">
                      <span
                        className={`whitespace-pre-wrap text-center leading-tight ${
                          isStampStyle ? 'px-3 py-1 border-2' : ''
                        }`}
                        style={{
                          fontFamily: activeFont.family,
                          fontSize: `${Math.min(36, Math.max(12, textFontSize))}px`,
                          fontWeight: textBold || isStampStyle ? 'bold' : 'normal',
                          fontStyle: textItalic ? 'italic' : 'normal',
                          color: textColor,
                          borderColor: textColor,
                        }}
                      >
                        {textInput.trim() || '(ตัวอย่างข้อความ / ลายเซ็น)'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {['#1e293b', '#1d4ed8', '#dc2626'].map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              setTextColor(c);
                              if (selectedTextItem) updateSelectedTextPlacement({ color: c });
                            }}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded-full border-2 ${
                              textColor === c ? 'border-indigo-400 scale-110' : 'border-white shadow-sm'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          value={textColor}
                          title="เลือกสีข้อความเพิ่มเติม"
                          onChange={(e) => {
                            const c = e.target.value;
                            setTextColor(c);
                            if (selectedTextItem) updateSelectedTextPlacement({ color: c });
                          }}
                          className="w-6 h-6 rounded-full cursor-pointer border border-gray-200 bg-transparent p-0"
                        />
                      </div>

                      {selectedTextItem ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!textInput.trim()}
                            onClick={() => handleAddTextStamp()}
                            className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40 text-indigo-700 text-xs font-semibold flex items-center gap-1"
                          >
                            <Plus size={13} /> วางซ้ำเป็นอันใหม่
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(null);
                              setTextInput('');
                            }}
                            className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                          >
                            เสร็จสิ้น
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!textInput.trim()}
                          onClick={() => handleAddTextStamp()}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Plus size={14} /> วางลง PDF
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Custom Group Presets Library */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                  <Layers size={14} className="text-indigo-600" />
                  <span>ชุดพรีเซตของฉัน ({savedPresets.length})</span>
                </h3>
                <button
                  type="button"
                  disabled={currentPagePlacements.length === 0}
                  onClick={() => setShowPresetForm((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40 text-indigo-700 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                >
                  <BookmarkPlus size={12} />
                  <span>บันทึกหน้านี้ ({currentPagePlacements.length} ชิ้น)</span>
                </button>
              </div>

              {showPresetForm && currentPagePlacements.length > 0 && (
                <div className="p-2.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex items-center gap-2 animate-fade-in">
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveGroupPreset();
                    }}
                    placeholder="ตั้งชื่อชุด เช่น ชุดเซ็นสำเนาถูกต้อง..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveGroupPreset}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
                  >
                    บันทึก
                  </button>
                </div>
              )}

              {savedPresets.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-3">
                  จัดวางลายเซ็น + ชื่อ + วันที่ บนหน้า PDF ให้เรียบร้อย แล้วกด &ldquo;บันทึกหน้านี้&rdquo; เพื่อเก็บไว้กดวางทั้งชุดในคลิกเดียว
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {savedPresets.map((preset) => (
                    <div
                      key={preset.id}
                      onClick={() => handleApplyGroupPreset(preset)}
                      className="group flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-gray-200 hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer transition-all"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg tool-tile-violet flex items-center justify-center shrink-0">
                          <Layers size={15} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-gray-800 truncate group-hover:text-indigo-700">
                            {preset.name}
                          </div>
                          <div className="text-[10px] text-gray-400">
                            {preset.items.length} ชิ้น • คลิกเพื่อวางทั้งชุดลงหน้านี้
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          persistSavedPresets(savedPresets.filter((p) => p.id !== preset.id));
                        }}
                        title="ลบพรีเซตนี้"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 opacity-70 group-hover:opacity-100 transition-all shrink-0"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Saved Signatures Library */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-gray-700">ลายเซ็นที่บันทึกไว้ ({savedSigs.length})</h3>
                <span className="text-[11px] text-gray-400">คลิกเพื่อวางลงหน้าปัจจุบัน</span>
              </div>

              {savedSigs.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4">
                  ยังไม่มีลายเซ็นที่บันทึกไว้ ลองวาดหรืออัปโหลดด้านบนเพื่อเก็บไว้ใช้ครั้งถัดไป
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {savedSigs.map((sig) => (
                    <div
                      key={sig.id}
                      className="group relative rounded-xl border border-gray-200 hover:border-indigo-400 bg-gray-50/70 p-2 flex items-center justify-center h-16 cursor-pointer transition-all"
                      onClick={() => placeItemOnPage(sig.dataUrl, sig.aspect || 2.4)}
                    >
                      <img src={sig.dataUrl} alt="Saved signature" className="max-h-full max-w-full object-contain" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          persistSavedSigs(savedSigs.filter((s) => s.id !== sig.id));
                        }}
                        title="ลบลายเซ็นนี้"
                        className="absolute top-1 right-1 p-1 rounded-md bg-white/90 text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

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

export default PdfSigner;
