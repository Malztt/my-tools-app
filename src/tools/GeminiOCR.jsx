import React, { useState, useEffect, useRef } from 'react';
import * as pdfjs from 'pdfjs-dist';
import { downloadBlob as saveAs } from '../downloadManager';
import { Copy, Check, Upload, Download, X, Key, AlertCircle, Trash2, Type, Monitor, Camera, Clipboard, Crop, Share2, RotateCcw, Sparkles, Plus, ChevronLeft, ChevronRight, History, CheckCircle2 } from 'lucide-react';

const GeminiOCR = ({ pendingSnip, onClearPendingSnip, apiKey = '', onOpenApiKeySettings }) => {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
  const hasApiKey = Boolean(apiKey && apiKey.trim());

  // Desktop App Global Hotkey state
  const [hotkey, setHotkey] = useState(() => localStorage.getItem('ocr_global_hotkey') || 'CommandOrControl+Shift+X');
  const [hotkeyStatus, setHotkeyStatus] = useState('');

  // Source image / PDF state
  const [image, setImage] = useState(null); // Full image DataURL
  const [sourceLabel, setSourceLabel] = useState('');
  const [pdfPages, setPdfPages] = useState([]); // Array of rendered page DataURLs if PDF
  const [currentPdfPage, setCurrentPdfPage] = useState(0);
  const [pdfLoading, setPdfLoading] = useState(false);

  // Interactive crop state (normalized 0..1 relative to image element)
  const [cropRect, setCropRect] = useState(null); // { x, y, w, h }
  const [isSelecting, setIsSelecting] = useState(false);
  const [dragStart, setDragStart] = useState(null);
  const [croppedPreview, setCroppedPreview] = useState(null); // DataURL of cropped region
  const [croppedPixelSize, setCroppedPixelSize] = useState(null); // { w, h }

  // OCR Options & Output state
  const [ocrMode, setOcrMode] = useState('standard'); // standard, table, summary, translate_th
  const [appendMode, setAppendMode] = useState(false);
  const [autoOcrOnCrop, setAutoOcrOnCrop] = useState(false);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [autoCopiedNotice, setAutoCopiedNotice] = useState(false);
  const [history, setHistory] = useState([]); // [{ id, preview, text, time }]

  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const imgRef = useRef(null);
  const containerRef = useRef(null);

  const ocrPrompts = {
    standard: 'Extract all text from this image accurately. Preserve the original language (Thai/English), line breaks, and formatting. Output ONLY the extracted text without markdown code fences or extra commentary.',
    table: 'Extract all text and tabular data from this image. Format tables clearly using Markdown table syntax or structured columns, preserving Thai/English text accurately.',
    summary: 'Extract the text from this image and provide: 1) The exact extracted text, and 2) A concise bullet-point summary in Thai.',
    translate_th: 'Extract all text from this image and translate it naturally into Thai. Show both the original text and the Thai translation.'
  };

  // Sync saved hotkey with Electron main process on mount
  useEffect(() => {
    if (!isElectron) return;
    const saved = localStorage.getItem('ocr_global_hotkey');
    if (saved) {
      window.electronAPI.setHotkey(saved).then((res) => {
        if (res?.success) setHotkey(res.hotkey);
      });
    } else {
      window.electronAPI.getHotkey().then((hk) => {
        if (hk) setHotkey(hk);
      });
    }
  }, [isElectron]);

  const handleChangeHotkey = async (newHk) => {
    setHotkey(newHk);
    localStorage.setItem('ocr_global_hotkey', newHk);
    if (isElectron) {
      const res = await window.electronAPI.setHotkey(newHk);
      if (res?.success) {
        setHotkeyStatus('บันทึกคีย์ลัดแล้ว');
        setTimeout(() => setHotkeyStatus(''), 2000);
      } else if (res?.error) {
        setError(res.error);
      }
    }
  };

  const formatHotkeyLabel = (hk) =>
    hk.replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + ');

  // Load a DataURL image into the workspace
  const loadWorkspaceImage = (dataUrl, label = 'รูปภาพ') => {
    setImage(dataUrl);
    setSourceLabel(label);
    setCropRect(null);
    setCroppedPreview(null);
    setCroppedPixelSize(null);
    setError('');
  };

  // Handle incoming snip from Electron fullscreen Snipping Overlay (Global Hotkey or button)
  useEffect(() => {
    if (!pendingSnip) return;
    const { croppedDataUrl, fullDataUrl, pixelSize, normalizedRect } = pendingSnip;
    setPdfPages([]);
    setImage(fullDataUrl || croppedDataUrl);
    setSourceLabel('แคปหน้าือด่วน (Snipping Tool)');
    if (normalizedRect) setCropRect(normalizedRect);
    if (pixelSize) setCroppedPixelSize(pixelSize);
    setCroppedPreview(croppedDataUrl);
    onClearPendingSnip?.();

    if (croppedDataUrl) {
      handleExtractText(croppedDataUrl, true);
    }
  }, [pendingSnip]);

  // Load File (Image or PDF)
  const processFile = async (file, labelPrefix = 'อัปโหลด') => {
    if (!file) return;
    setError('');

    if (file.type === 'application/pdf') {
      setPdfLoading(true);
      try {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
        const renderedPages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvasContext: ctx, viewport }).promise;
          renderedPages.push(canvas.toDataURL('image/jpeg', 0.92));
        }
        setPdfPages(renderedPages);
        setCurrentPdfPage(0);
        if (renderedPages.length > 0) {
          loadWorkspaceImage(renderedPages[0], `${file.name} (หน้า 1/${renderedPages.length})`);
        }
      } catch (err) {
        setError('ไม่สามารถอ่านไฟล์ PDF ได้: ' + err.message);
      } finally {
        setPdfLoading(false);
      }
      return;
    }

    if (file.type.startsWith('image/')) {
      setPdfPages([]);
      const reader = new FileReader();
      reader.onloadend = () => {
        loadWorkspaceImage(reader.result, `${labelPrefix}: ${file.name || 'ภาพถ่าย'}`);
      };
      reader.readAsDataURL(file);
    } else {
      setError('รองรับเฉพาะไฟล์รูปภาพ (PNG, JPG, WEBP) หรือ PDF เท่านั้น');
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) processFile(file, 'ไฟล์');
    e.target.value = '';
  };

  // 1. Desktop Screen Capture (Native Electron Snipping Tool OR Browser getDisplayMedia)
  const handleScreenCapture = async () => {
    setError('');
    if (isElectron) {
      await window.electronAPI.startSnip();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setError('เบราว์เซอร์บนอุปกรณ์นี้ไม่รองรับการแคปหน้าจอโดยตรง (บนมือถือแนะนำให้แคปหน้าจอแล้วกดปุ่ม "วางรูป" หรือ "เลือกรูป/ถ่ายภาพ")');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'never' },
        audio: false
      });

      const track = stream.getVideoTracks()[0];
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      await new Promise((resolve) => setTimeout(resolve, 150));

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      track.stop();
      stream.getTracks().forEach((t) => t.stop());

      const dataUrl = canvas.toDataURL('image/png');
      setPdfPages([]);
      loadWorkspaceImage(dataUrl, 'แคปหน้าจอ (ลากคลุมส่วนที่ต้องการดึงข้อความ)');
    } catch (err) {
      if (err.name !== 'NotAllowedError') {
        setError('ไม่สามารถแคปหน้าจอได้: ' + err.message);
      }
    }
  };

  // 2. Paste from Clipboard button (Mobile & Desktop)
  const handleClipboardButton = async () => {
    setError('');
    if (!navigator.clipboard || !navigator.clipboard.read) {
      setError('กรุณากด Ctrl+V (หรือแตะค้างแล้ววาง) เพื่อวางรูปจากคลิปบอร์ด');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], 'clipboard-image.png', { type: imageType });
          processFile(file, 'วางจากคลิปบอร์ด');
          return;
        }
      }
      setError('ไม่พบรูปภาพในคลิปบอร์ด (ลองแคปหน้าจอหรือคัดลอกรูปภาพก่อน)');
    } catch {
      setError('เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ดอัตโนมัติ กรุณากด Ctrl+V (หรือ Cmd+V) บนหน้าจอนี้ได้เลย');
    }
  };

  // Global Paste Event Listener (Ctrl+V / Cmd+V anywhere)
  useEffect(() => {
    const handleGlobalPaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            processFile(file, 'วางจากคลิปบอร์ด (Ctrl+V)');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, []);

  // Switch PDF page
  const changePdfPage = (newIndex) => {
    if (newIndex < 0 || newIndex >= pdfPages.length) return;
    setCurrentPdfPage(newIndex);
    loadWorkspaceImage(pdfPages[newIndex], `PDF (หน้า ${newIndex + 1}/${pdfPages.length})`);
  };

  // Compute cropped DataURL from normalized rect { x, y, w, h }
  const generateCroppedImage = (rect) => {
    const imgEl = imgRef.current;
    if (!imgEl || !rect || rect.w < 0.01 || rect.h < 0.01) {
      setCroppedPreview(null);
      setCroppedPixelSize(null);
      return null;
    }
    const natW = imgEl.naturalWidth;
    const natH = imgEl.naturalHeight;
    const sx = Math.max(0, Math.round(rect.x * natW));
    const sy = Math.max(0, Math.round(rect.y * natH));
    const sw = Math.min(natW - sx, Math.max(1, Math.round(rect.w * natW)));
    const sh = Math.min(natH - sy, Math.max(1, Math.round(rect.h * natH)));

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, sw, sh);
    const croppedUrl = canvas.toDataURL('image/png');
    setCroppedPreview(croppedUrl);
    setCroppedPixelSize({ w: sw, h: sh });
    return croppedUrl;
  };

  // Pointer coordinates normalized (0..1) relative to rendered image
  const getNormalizedCoords = (e) => {
    const imgEl = imgRef.current;
    if (!imgEl) return { x: 0, y: 0 };
    const bounds = imgEl.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - bounds.left) / bounds.width));
    const y = Math.min(1, Math.max(0, (e.clientY - bounds.top) / bounds.height));
    return { x, y };
  };

  const handlePointerDown = (e) => {
    if (!image || loading) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const coords = getNormalizedCoords(e);
    setIsSelecting(true);
    setDragStart(coords);
    setCropRect({ x: coords.x, y: coords.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e) => {
    if (!isSelecting || !dragStart) return;
    e.preventDefault();
    const coords = getNormalizedCoords(e);
    const x = Math.min(dragStart.x, coords.x);
    const y = Math.min(dragStart.y, coords.y);
    const w = Math.abs(coords.x - dragStart.x);
    const h = Math.abs(coords.y - dragStart.y);
    setCropRect({ x, y, w, h });
  };

  const handlePointerUp = (e) => {
    if (!isSelecting) return;
    setIsSelecting(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }
    if (!cropRect || cropRect.w < 0.015 || cropRect.h < 0.015) {
      setCropRect(null);
      setCroppedPreview(null);
      setCroppedPixelSize(null);
      return;
    }
    const croppedUrl = generateCroppedImage(cropRect);
    if (autoOcrOnCrop && croppedUrl) {
      handleExtractText(croppedUrl, true);
    }
  };

  const clearSelection = () => {
    setCropRect(null);
    setCroppedPreview(null);
    setCroppedPixelSize(null);
  };

  const copyStringToSystemClipboard = (str) => {
    if (!str) return;
    if (isElectron && window.electronAPI?.copyToClipboard) {
      window.electronAPI.copyToClipboard(str);
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(str).catch(() => {});
    }
  };

  // Run Gemini OCR on either cropped region or full image
  const handleExtractText = async (overrideDataUrl = null, autoCopyResult = false) => {
    if (!hasApiKey) {
      setError('ยังไม่มี Gemini API Key กรุณาไปตั้งค่าที่เมนู "ตั้งค่า API Key" ด้านซ้ายก่อนเริ่มดึงข้อความ');
      return;
    }
    const targetDataUrl = overrideDataUrl || croppedPreview || image;
    if (!targetDataUrl) return;

    setLoading(true);
    setError('');
    setAutoCopiedNotice(false);
    if (!appendMode) setText('');

    try {
      const base64Data = targetDataUrl.replace(/^data:.+;base64,/, '');
      const detectedMime = targetDataUrl.match(/^data:([^;]+);/)?.[1] || 'image/png';

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: ocrPrompts[ocrMode] || ocrPrompts.standard },
                  { inline_data: { mime_type: detectedMime, data: base64Data } }
                ]
              }
            ]
          })
        }
      );

      const data = await response.json();
      if (data.error) throw new Error(data.error.message);

      const extracted = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
      if (!extracted) {
        throw new Error('ไม่พบข้อความในบริเวณที่เลือก ลองลากคลุมพื้นที่ให้กว้างขึ้น');
      }

      const finalOutput = appendMode && text ? `${text}\n\n---\n${extracted}` : extracted;
      setText(finalOutput);

      if (autoCopyResult || isElectron) {
        copyStringToSystemClipboard(finalOutput);
        setAutoCopiedNotice(true);
        setTimeout(() => setAutoCopiedNotice(false), 4000);
      }

      // Save to session history
      setHistory((prev) => [
        {
          id: Date.now(),
          preview: targetDataUrl,
          text: extracted,
          isCropped: Boolean(overrideDataUrl || croppedPreview),
          time: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        },
        ...prev.slice(0, 9)
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyText = () => {
    if (!text) return;
    copyStringToSystemClipboard(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShareText = async () => {
    if (!text) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'ข้อความจาก OCR', text });
      } catch {
        // user cancelled share
      }
    } else {
      handleCopyText();
    }
  };

  const handleDownloadTxt = () => {
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    saveAs(blob, `ocr-text-${new Date().toISOString().slice(0, 10)}.txt`);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header, Hotkey Setting & API Key Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Crop size={20} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 flex-wrap">
                <span>ดึงข้อความ OCR</span>
                <span className="text-xs bg-indigo-50 text-indigo-600 px-2.5 py-0.5 rounded-full font-medium">
                  {isElectron ? 'Windows Desktop App' : 'PC & มือถือ'}
                </span>
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {isElectron
                  ? `กดคีย์ลัด ${formatHotkeyLabel(hotkey)} จากหน้าจอไหนก็ได้เพื่อลากคลุมดึงข้อความเหมือน Snipping Tool`
                  : 'แคปหน้าจอ วางรูป (Ctrl+V) หรือถ่ายภาพ แล้วลากคลุมเฉพาะกรอบข้อความที่ต้องการนำออกไปใช้'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {/* Global Hotkey Selector (Active in Windows Electron App & previewable on Web) */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs">
            <span className="text-slate-500 font-medium">คีย์ลัดแคปจอ:</span>
            <select
              value={hotkey}
              onChange={(e) => handleChangeHotkey(e.target.value)}
              className="bg-transparent font-semibold text-indigo-700 outline-none cursor-pointer"
            >
              <option value="CommandOrControl+Shift+X">Ctrl + Shift + X</option>
              <option value="Alt+Shift+S">Alt + Shift + S</option>
              <option value="CommandOrControl+Shift+A">Ctrl + Shift + A</option>
              <option value="F8">ปุ่ม F8</option>
              <option value="F9">ปุ่ม F9</option>
            </select>
            {hotkeyStatus && <span className="text-emerald-600 text-[11px] font-medium">✓</span>}
          </div>

          <button
            type="button"
            onClick={() => onOpenApiKeySettings && onOpenApiKeySettings()}
            title={hasApiKey ? 'คลิกเพื่อจัดการ API Key' : 'คลิกเพื่อไปตั้งค่า API Key'}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
              hasApiKey
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
            }`}
          >
            {hasApiKey ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{hasApiKey ? 'มี API Key แล้ว' : 'ยังไม่มี API Key'}</span>
          </button>
        </div>
      </div>

      {/* Action Bar: 4 Capture / Input Methods */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* 1. Screen Capture / Snipping Tool (PC) */}
        <button
          type="button"
          onClick={handleScreenCapture}
          className="flex flex-col items-center justify-center gap-2 p-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl shadow-sm shadow-indigo-100 transition-all group"
        >
          <Monitor size={24} className="group-hover:scale-110 transition-transform" />
          <div className="text-center">
            <div className="text-sm font-semibold">
              {isElectron ? 'ลากคลุมหน้าจอ (Snip)' : 'แคปหน้าจอทันที'}
            </div>
            <div className="text-[11px] text-indigo-100">
              {isElectron ? `หรือกด ${formatHotkeyLabel(hotkey)}` : 'เลือกหน้าต่าง/แท็บ (บนคอม)'}
            </div>
          </div>
        </button>

        {/* 2. Paste from Clipboard (PC & Mobile) */}
        <button
          type="button"
          onClick={handleClipboardButton}
          className="flex flex-col items-center justify-center gap-2 p-4 bg-white hover:bg-indigo-50/60 text-gray-800 rounded-2xl shadow-sm border border-gray-200 hover:border-indigo-300 transition-all group"
        >
          <Clipboard size={24} className="text-indigo-600 group-hover:scale-110 transition-transform" />
          <div className="text-center">
            <div className="text-sm font-semibold">วางรูปจากคลิปบอร์ด</div>
            <div className="text-[11px] text-gray-500">หรือกด Ctrl+V / วางบนมือถือ</div>
          </div>
        </button>

        {/* 3. Mobile Camera Capture */}
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-2 p-4 bg-white hover:bg-indigo-50/60 text-gray-800 rounded-2xl shadow-sm border border-gray-200 hover:border-indigo-300 transition-all group"
        >
          <Camera size={24} className="text-indigo-600 group-hover:scale-110 transition-transform" />
          <div className="text-center">
            <div className="text-sm font-semibold">ถ่ายภาพ / สแกน</div>
            <div className="text-[11px] text-gray-500">เปิดกล้องมือถือถ่ายแล้วเลือกส่วน</div>
          </div>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileUpload}
            className="hidden"
          />
        </button>

        {/* 4. Upload Image or PDF */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-2 p-4 bg-white hover:bg-indigo-50/60 text-gray-800 rounded-2xl shadow-sm border border-gray-200 hover:border-indigo-300 transition-all group"
        >
          <Upload size={24} className="text-indigo-600 group-hover:scale-110 transition-transform" />
          <div className="text-center">
            <div className="text-sm font-semibold">เลือกรูป / PDF</div>
            <div className="text-[11px] text-gray-500">คลังภาพมือถือ หรือไฟล์ในเครื่อง</div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            onChange={handleFileUpload}
            className="hidden"
          />
        </button>
      </div>

      {/* Main Two-Column Workspace: Left = Interactive Crop Canvas, Right = Extracted Text */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Image / Screen Crop Workspace (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col">
          {/* Workspace Toolbar */}
          <div className="p-3.5 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
                <Crop size={15} className="text-indigo-600" />
                {image ? sourceLabel || 'ลากคลุมส่วนที่ต้องการบนภาพ' : 'พื้นที่เลือกส่วนภาพ (Region Crop)'}
              </span>
              {croppedPixelSize && (
                <span className="text-[11px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-mono">
                  {croppedPixelSize.w} × {croppedPixelSize.h} px
                </span>
              )}
            </div>

            {image && (
              <div className="flex items-center gap-2">
                {cropRect && (
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="text-xs px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-100 flex items-center gap-1"
                  >
                    <RotateCcw size={12} />
                    <span>ใช้ทั้งภาพ</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setImage(null);
                    setCropRect(null);
                    setCroppedPreview(null);
                    setPdfPages([]);
                  }}
                  className="text-xs px-2.5 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 flex items-center gap-1"
                >
                  <Trash2 size={12} />
                  <span>ล้างรูป</span>
                </button>
              </div>
            )}
          </div>

          {/* PDF Page Switcher if PDF loaded */}
          {pdfPages.length > 1 && (
            <div className="px-4 py-2 bg-indigo-50/70 border-b border-indigo-100 flex items-center justify-between text-xs">
              <span className="font-medium text-indigo-800">
                เอกสาร PDF ({pdfPages.length} หน้า) — เลือกหน้าแล้วลากคลุมจุดที่ต้องการได้
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => changePdfPage(currentPdfPage - 1)}
                  disabled={currentPdfPage === 0}
                  className="p-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 disabled:opacity-40"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="px-2 font-semibold text-indigo-900">
                  หน้า {currentPdfPage + 1} / {pdfPages.length}
                </span>
                <button
                  type="button"
                  onClick={() => changePdfPage(currentPdfPage + 1)}
                  disabled={currentPdfPage === pdfPages.length - 1}
                  className="p-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 disabled:opacity-40"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* Interactive Canvas Container */}
          <div className="p-4 flex flex-col items-center justify-center min-h-[340px] bg-slate-900/95 relative">
            {pdfLoading ? (
              <div className="text-center text-white space-y-3 py-12">
                <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-indigo-400 mx-auto"></div>
                <p className="text-sm text-slate-300">กำลังแปลงหน้า PDF เป็นภาพความละเอียดสูง...</p>
              </div>
            ) : !image ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) processFile(file, 'ลากวางไฟล์');
                }}
                className="w-full h-72 border-2 border-dashed border-slate-700 hover:border-indigo-400 rounded-xl flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-colors"
              >
                <Crop size={42} className="text-indigo-400 mb-3" />
                <p className="text-white font-medium text-sm">
                  {isElectron ? (
                    <>
                      กดคีย์ลัด <kbd className="px-2 py-0.5 bg-indigo-600 text-white rounded text-xs">{formatHotkeyLabel(hotkey)}</kbd> จากหน้าจอไหนก็ได้เพื่อลากคลุมดึงข้อความทันที
                    </>
                  ) : (
                    <>
                      กดปุ่ม &ldquo;แคปหน้าจอทันที&rdquo; ด้านบน หรือกด <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-600 rounded text-xs">Ctrl+V</kbd> เพื่อวางภาพ
                    </>
                  )}
                </p>
                <p className="text-slate-400 text-xs mt-1.5 max-w-md">
                  หรือลากไฟล์รูปภาพ / PDF มาวางในกรอบนี้ แล้วใช้เมาส์หรือนิ้วลากคลุมเฉพาะข้อความที่ต้องการ
                </p>
              </div>
            ) : (
              <div className="w-full flex flex-col items-center space-y-3">
                {/* Instruction banner above image */}
                <div className="w-full flex items-center justify-between text-xs text-slate-300 bg-slate-800/90 px-3 py-1.5 rounded-lg">
                  <span>💡 ใช้เมาส์หรือนิ้วลากคลุมกรอบข้อความใหม่บนภาพได้ตลอดเวลา</span>
                  <label className="flex items-center gap-1.5 cursor-pointer select-none text-indigo-300 font-medium">
                    <input
                      type="checkbox"
                      checked={autoOcrOnCrop}
                      onChange={(e) => setAutoOcrOnCrop(e.target.checked)}
                      className="rounded accent-indigo-500"
                    />
                    <span>ลากปุ๊บอ่านปั๊บ (Auto)</span>
                  </label>
                </div>

                {/* Touch & Mouse Interactive Wrapper */}
                <div
                  ref={containerRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="relative inline-block max-w-full overflow-hidden rounded-lg select-none touch-none cursor-crosshair border border-slate-700"
                >
                  <img
                    ref={imgRef}
                    src={image}
                    alt="OCR Workspace"
                    draggable={false}
                    className="block max-h-[480px] w-auto max-w-full object-contain pointer-events-none select-none"
                  />

                  {/* Selection Box Overlay */}
                  {cropRect && cropRect.w > 0.005 && cropRect.h > 0.005 && (
                    <div
                      className="absolute border-2 border-indigo-400 pointer-events-none"
                      style={{
                        left: `${cropRect.x * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.w * 100}%`,
                        height: `${cropRect.h * 100}%`,
                        boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)'
                      }}
                    >
                      <div className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm" />
                      <div className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm" />
                      <div className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm" />
                      <div className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-sm" />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Controls of Left Column: Cropped Preview + Mode + Trigger Button */}
          {image && (
            <div className="p-4 bg-white border-t border-gray-100 space-y-4">
              {croppedPreview && (
                <div className="flex items-center gap-3 p-2.5 bg-indigo-50/60 border border-indigo-100 rounded-xl">
                  <img
                    src={croppedPreview}
                    alt="Cropped region"
                    className="h-14 max-w-[140px] object-contain rounded border border-indigo-200 bg-white"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-indigo-900">
                      เลือกเฉพาะส่วนแล้ว {croppedPixelSize ? `(${croppedPixelSize.w} × ${croppedPixelSize.h} px)` : ''}
                    </div>
                    <div className="text-[11px] text-indigo-600">
                      ระบบจะส่งเฉพาะกรอบที่เลือกนี้ไปดึงข้อความ ทำให้เร็วและแม่นยำขึ้น
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">รูปแบบการดึงข้อมูล</label>
                  <select
                    value={ocrMode}
                    onChange={(e) => setOcrMode(e.target.value)}
                    className="w-full p-2.5 text-sm rounded-xl border border-gray-200 bg-white focus:border-indigo-500 outline-none"
                  >
                    <option value="standard">ข้อความทั่วไป (คงรูปแบบเดิม)</option>
                    <option value="table">ตาราง / แยกคอลัมน์</option>
                    <option value="summary">ดึงข้อความ + สรุปใจความสำคัญ</option>
                    <option value="translate_th">ดึงข้อความ + แปลเป็นภาษาไทย</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  <label className="flex items-center gap-2 p-2.5 rounded-xl border border-gray-200 cursor-pointer hover:bg-gray-50 text-xs font-medium text-gray-700 h-[42px]">
                    <input
                      type="checkbox"
                      checked={appendMode}
                      onChange={(e) => setAppendMode(e.target.checked)}
                      className="rounded accent-indigo-600 w-4 h-4"
                    />
                    <span>นำข้อความไปต่อท้ายผลลัพธ์เดิม (Append)</span>
                  </label>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleExtractText()}
                disabled={loading}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold py-3.5 rounded-xl shadow-lg shadow-indigo-100 transition-all flex justify-center items-center gap-2"
              >
                {loading ? (
                  <>
                    <span className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></span>
                    <span>กำลังดึงข้อความด้วย Gemini AI...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={19} />
                    <span>
                      {croppedPreview ? 'ดึงข้อความจากส่วนที่เลือก' : 'ดึงข้อความจากทั้งภาพ'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Extracted Text & Export Tools (5 cols) */}
        <div className="lg:col-span-5 bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-gray-800 text-base">ข้อความที่ดึงได้ (แก้ไขต่อได้)</h3>
              <p className="text-xs text-gray-400">
                {text ? `${text.length} ตัวอักษร • ${text.split('\n').length} บรรทัด` : 'พร้อมนำไปคัดลอก แชร์ หรือดาวน์โหลด'}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyText}
                disabled={!text}
                className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-all"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? 'คัดลอกแล้ว!' : 'คัดลอก'}</span>
              </button>

              <button
                type="button"
                onClick={handleShareText}
                disabled={!text}
                title="แชร์ไปยังแอปอื่น (เช่น LINE, Notes)"
                className="p-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-40 text-xs transition-all"
              >
                <Share2 size={15} />
              </button>

              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={!text}
                title="ดาวน์โหลดไฟล์ .txt"
                className="p-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-40 text-xs transition-all"
              >
                <Download size={15} />
              </button>

              {text && (
                <button
                  type="button"
                  onClick={() => setText('')}
                  title="ล้างข้อความ"
                  className="p-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs transition-all"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>

          {autoCopiedNotice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs font-medium flex items-center gap-2 animate-fade-in">
              <Check size={16} className="shrink-0" />
              <span>คัดลอกข้อความเข้า Clipboard อัตโนมัติแล้ว! กด Ctrl+V วางใช้งานได้เลย</span>
            </div>
          )}

          {error && (
            <div className="p-3.5 bg-red-50 border border-red-100 rounded-xl text-red-600 text-xs flex items-start gap-2.5">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div className="flex-1">{error}</div>
            </div>
          )}

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="ข้อความที่ดึงจากส่วนที่เลือกจะแสดงที่นี่... (สามารถพิมพ์แก้ไขเพิ่มเติมก่อนนำไปใช้ได้เลย)"
            className="w-full p-4 bg-gray-50 focus:bg-white rounded-xl border border-gray-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none resize-y min-h-[290px] text-sm leading-relaxed transition-all"
          />

          {/* Recent Extractions History */}
          {history.length > 0 && (
            <div className="pt-2 border-t border-gray-100 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-500">
                  ประวัติที่ดึงล่าสุด ({history.length})
                </span>
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[11px] text-gray-400 hover:text-red-500"
                >
                  ล้างประวัติ
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl bg-gray-50 hover:bg-indigo-50/50 border border-gray-100 text-xs group"
                  >
                    <img
                      src={item.preview}
                      alt="thumb"
                      className="w-10 h-10 object-cover rounded border border-gray-200 bg-white shrink-0"
                    />
                    <div
                      onClick={() => setText(item.text)}
                      className="flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="truncate font-medium text-gray-700">{item.text}</div>
                      <div className="text-[10px] text-gray-400">
                        {item.time} • {item.isCropped ? 'เฉพาะส่วน' : 'ทั้งภาพ'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setText((prev) => (prev ? `${prev}\n${item.text}` : item.text))}
                      title="นำข้อความนี้ไปต่อท้าย"
                      className="p-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:text-indigo-600 hover:border-indigo-200"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default GeminiOCR;
