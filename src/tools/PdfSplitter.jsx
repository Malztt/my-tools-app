import React, { useState, useMemo } from 'react';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist';
import JSZip from 'jszip';
import { downloadBlob as saveAs } from '../downloadManager';
import { Check, Download, Scissors, FileType, Trash2, Plus } from 'lucide-react';

const PdfSplitter = () => {
  const [file, setFile] = useState(null);
  const [pdfBuffer, setPdfBuffer] = useState(null);
  const [totalPages, setTotalPages] = useState(0);
  const [pages, setPages] = useState([]); // { index, pageNumber, imgData }
  const [splitMode, setSplitMode] = useState('sets'); // sets, single_extract

  // Single Extract Mode state
  const [selectedPages, setSelectedPages] = useState(new Set());
  const [rangeInput, setRangeInput] = useState('');

  // Multi-Set Grouping Mode state
  const [sets, setSets] = useState([]);
  const [activeSetId, setActiveSetId] = useState(null);
  const [nextCountInput, setNextCountInput] = useState(10);
  const [chunkSizeInput, setChunkSizeInput] = useState(10);

  // Processing & Result state
  const [isLoadingThumbnails, setIsLoadingThumbnails] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [resultPdf, setResultPdf] = useState(null);
  const [setResults, setSetResults] = useState([]); // [{ id, name, pageCount, url }]

  const setColors = [
    { bg: 'bg-indigo-600', light: 'bg-indigo-50', border: 'border-indigo-500', text: 'text-indigo-700' },
    { bg: 'bg-emerald-600', light: 'bg-emerald-50', border: 'border-emerald-500', text: 'text-emerald-700' },
    { bg: 'bg-amber-500', light: 'bg-amber-50', border: 'border-amber-500', text: 'text-amber-700' },
    { bg: 'bg-rose-600', light: 'bg-rose-50', border: 'border-rose-500', text: 'text-rose-700' },
    { bg: 'bg-purple-600', light: 'bg-purple-50', border: 'border-purple-500', text: 'text-purple-700' },
    { bg: 'bg-cyan-600', light: 'bg-cyan-50', border: 'border-cyan-500', text: 'text-cyan-700' }
  ];

  const parsePagesString = (str, maxP) => {
    const out = new Set();
    String(str || '').split(',').forEach((part) => {
      const t = part.trim();
      if (!t) return;
      if (t.includes('-')) {
        const [a, b] = t.split('-').map((n) => parseInt(n.trim(), 10));
        if (!isNaN(a) && !isNaN(b)) {
          const s = Math.max(1, Math.min(a, b));
          const e = Math.min(maxP, Math.max(a, b));
          for (let p = s; p <= e; p++) out.add(p);
        }
      } else {
        const p = parseInt(t, 10);
        if (!isNaN(p) && p >= 1 && p <= maxP) out.add(p);
      }
    });
    return Array.from(out).sort((a, b) => a - b);
  };

  const formatPagesRange = (pageList) => {
    if (!pageList || pageList.length === 0) return 'ยังไม่ได้เลือกหน้า';
    const sorted = [...pageList].sort((a, b) => a - b);
    const ranges = [];
    let start = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }
    ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
    return ranges.join(', ');
  };

  const assignedPagesSet = useMemo(() => {
    const s = new Set();
    sets.forEach((st) => st.pages.forEach((p) => s.add(p)));
    return s;
  }, [sets]);

  const remainingPages = useMemo(() => {
    const rem = [];
    for (let p = 1; p <= totalPages; p++) {
      if (!assignedPagesSet.has(p)) rem.push(p);
    }
    return rem;
  }, [totalPages, assignedPagesSet]);

  const handleFileChange = async (e) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const selectedFile = e.target.files[0];
    setFile(selectedFile);
    setPages([]);
    setSelectedPages(new Set());
    setSets([]);
    setActiveSetId(null);
    setResultPdf(null);
    setSetResults([]);
    setIsLoadingThumbnails(true);
    setStatusMsg('กำลังอ่านไฟล์ PDF...');

    try {
      const arrayBuffer = await selectedFile.arrayBuffer();
      setPdfBuffer(arrayBuffer);
      const pdf = await pdfjs.getDocument({ data: arrayBuffer.slice(0) }).promise;
      const numPages = pdf.numPages;
      setTotalPages(numPages);

      const newPages = [];
      for (let i = 1; i <= numPages; i++) {
        setStatusMsg(`กำลังโหลดตัวอย่างหน้า ${i} / ${numPages}...`);
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: numPages > 40 ? 0.2 : 0.28 });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        await page.render({ canvasContext: context, viewport }).promise;
        newPages.push({
          index: i - 1,
          pageNumber: i,
          imgData: canvas.toDataURL('image/jpeg', 0.72)
        });
        if (i % 10 === 0 || i === numPages) {
          setPages([...newPages]);
        }
      }
      setStatusMsg('');
    } catch (err) {
      console.error(err);
      setStatusMsg('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setIsLoadingThumbnails(false);
    }
    e.target.value = '';
  };

  const addSetByNextCount = () => {
    const count = Math.max(1, parseInt(nextCountInput, 10) || 1);
    if (remainingPages.length === 0) return;
    const picked = remainingPages.slice(0, count);
    const nextNum = sets.length + 1;
    const id = `set-${Date.now()}-${nextNum}`;
    setSets((prev) => [...prev, { id, name: `ชุดที่ ${nextNum}`, pages: picked }]);
    setActiveSetId(id);
    setSetResults([]);
  };

  const addRemainingAsFinalSet = () => {
    if (remainingPages.length === 0) return;
    const nextNum = sets.length + 1;
    const id = `set-${Date.now()}-${nextNum}`;
    setSets((prev) => [...prev, { id, name: `ชุดที่ ${nextNum} (ส่วนที่เหลือ)`, pages: [...remainingPages] }]);
    setActiveSetId(id);
    setSetResults([]);
  };

  const addEmptyCustomSet = () => {
    const nextNum = sets.length + 1;
    const id = `set-${Date.now()}-${nextNum}`;
    setSets((prev) => [...prev, { id, name: `ชุดที่ ${nextNum}`, pages: [] }]);
    setActiveSetId(id);
    setSetResults([]);
  };

  const autoSplitByChunkSize = () => {
    const size = Math.max(1, parseInt(chunkSizeInput, 10) || 1);
    if (totalPages === 0) return;
    const generated = [];
    let idx = 1;
    for (let start = 1; start <= totalPages; start += size) {
      const end = Math.min(totalPages, start + size - 1);
      const list = [];
      for (let p = start; p <= end; p++) list.push(p);
      generated.push({
        id: `set-chunk-${Date.now()}-${idx}`,
        name: `ชุดที่ ${idx} (หน้า ${start}-${end})`,
        pages: list
      });
      idx++;
    }
    setSets(generated);
    setActiveSetId(generated[0]?.id || null);
    setSetResults([]);
  };

  const updateSetName = (id, name) => {
    setSets((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)));
  };

  const updateSetPagesFromRange = (id, rangeStr) => {
    const parsed = parsePagesString(rangeStr, totalPages);
    setSets((prev) => prev.map((s) => (s.id === id ? { ...s, pages: parsed } : s)));
    setSetResults([]);
  };

  const deleteSet = (id) => {
    setSets((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeSetId === id) setActiveSetId(next[0]?.id || null);
      return next;
    });
    setSetResults([]);
  };

  const togglePageInActiveSet = (pageNumber) => {
    let targetId = activeSetId;
    if (!targetId) {
      const id = `set-${Date.now()}-1`;
      setSets([{ id, name: 'ชุดที่ 1', pages: [pageNumber] }]);
      setActiveSetId(id);
      setSetResults([]);
      return;
    }

    setSets((prev) =>
      prev.map((s) => {
        if (s.id !== targetId) {
          return s.pages.includes(pageNumber)
            ? { ...s, pages: s.pages.filter((p) => p !== pageNumber) }
            : s;
        }
        const exists = s.pages.includes(pageNumber);
        const nextPages = exists
          ? s.pages.filter((p) => p !== pageNumber)
          : [...s.pages, pageNumber].sort((a, b) => a - b);
        return { ...s, pages: nextPages };
      })
    );
    setSetResults([]);
  };

  const buildAllSets = async (downloadZipDirectly = false) => {
    const validSets = sets.filter((s) => s.pages.length > 0);
    if (!pdfBuffer || validSets.length === 0) return;

    setIsProcessing(true);
    setStatusMsg('กำลังแยกไฟล์ตามชุดที่จัดไว้...');
    setSetResults([]);

    try {
      const srcDoc = await PDFDocument.load(pdfBuffer.slice(0));
      const zip = new JSZip();
      const outputs = [];
      const baseFileName = (file?.name || 'document').replace(/\.pdf$/i, '');

      for (let i = 0; i < validSets.length; i++) {
        const st = validSets[i];
        setStatusMsg(`กำลังสร้าง ${st.name} (${i + 1}/${validSets.length})...`);
        const newDoc = await PDFDocument.create();
        const indices = st.pages.map((p) => p - 1);
        const copied = await newDoc.copyPages(srcDoc, indices);
        copied.forEach((p) => newDoc.addPage(p));
        const pdfBytes = await newDoc.save();
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const safeName = `${st.name.replace(/[\\/:*?"<>|]/g, '_')}.pdf`;

        zip.file(safeName, pdfBytes);
        outputs.push({
          id: st.id,
          name: st.name,
          fileName: safeName,
          pageCount: st.pages.length,
          rangeLabel: formatPagesRange(st.pages),
          url
        });
      }

      setSetResults(outputs);

      if (downloadZipDirectly) {
        setStatusMsg('กำลังบีบอัดเป็นไฟล์ ZIP...');
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        saveAs(zipBlob, `${baseFileName}-sets.zip`);
      }
      setStatusMsg('แยกชุดเรียบร้อยแล้ว!');
    } catch (err) {
      console.error(err);
      setStatusMsg('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const togglePage = (index) => {
    const newSelected = new Set(selectedPages);
    if (newSelected.has(index)) newSelected.delete(index);
    else newSelected.add(index);
    setSelectedPages(newSelected);
  };

  const selectAll = () => {
    if (selectedPages.size === totalPages) setSelectedPages(new Set());
    else {
      const all = new Set();
      for (let i = 0; i < totalPages; i++) all.add(i);
      setSelectedPages(all);
    }
  };

  const applyRangeToSingleExtract = () => {
    const parsed = parsePagesString(rangeInput, totalPages);
    setSelectedPages(new Set(parsed.map((p) => p - 1)));
  };

  const extractPages = async () => {
    if (selectedPages.size === 0 || !pdfBuffer) return;
    setIsProcessing(true);
    setStatusMsg('กำลังสร้างไฟล์ใหม่...');

    try {
      const srcDoc = await PDFDocument.load(pdfBuffer.slice(0));
      const newDoc = await PDFDocument.create();
      const sortedIndices = Array.from(selectedPages).sort((a, b) => a - b);
      const copiedPages = await newDoc.copyPages(srcDoc, sortedIndices);
      copiedPages.forEach((page) => newDoc.addPage(page));

      const pdfBytes = await newDoc.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      setResultPdf(URL.createObjectURL(blob));
      setStatusMsg('เสร็จสิ้น!');
    } catch (err) {
      console.error(err);
      setStatusMsg('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const getPageSetInfo = (pageNumber) => {
    for (let i = 0; i < sets.length; i++) {
      if (sets[i].pages.includes(pageNumber)) {
        return { setIndex: i, set: sets[i], color: setColors[i % setColors.length] };
      }
    }
    return null;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header + Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Scissors size={22} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">แยกไฟล์ PDF (จัดชุด / เลือกหน้า)</h2>
            <p className="text-xs text-gray-500">
              แบ่งเอกสารหลายร้อยหน้าออกเป็นชุดๆ ตามจำนวนหน้าที่ต้องการ (เช่น ชุด 1 = 10 หน้า, ชุด 2 = 15 หน้า, ที่เหลือชุด 3)
            </p>
          </div>
        </div>

        <div className="flex bg-gray-100 p-1 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSplitMode('sets')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              splitMode === 'sets' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            📦 แยกจัดเป็นหลายชุด (ZIP)
          </button>
          <button
            type="button"
            onClick={() => setSplitMode('single_extract')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
              splitMode === 'single_extract' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            ✂️ ดึงเฉพาะหน้าที่เลือก (1 ไฟล์)
          </button>
        </div>
      </div>

      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
        {!file ? (
          <div className="border-2 border-dashed border-gray-300 rounded-xl p-12 text-center hover:bg-gray-50 transition-colors relative cursor-pointer group">
            <input type="file" accept=".pdf" onChange={handleFileChange} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
            <div className="bg-indigo-50 text-indigo-600 rounded-2xl p-4 w-16 h-16 mx-auto mb-4 group-hover:scale-110 transition-transform flex items-center justify-center">
              <Scissors size={32} />
            </div>
            <p className="font-semibold text-gray-800">อัปโหลดไฟล์ PDF เพื่อแยกหน้า / จัดชุดเอกสาร</p>
            <p className="text-xs text-gray-500 mt-1">รองรับเอกสารขนาดใหญ่ 100+ หน้า แบ่งชุดและดาวน์โหลดเป็น ZIP ได้ทันที</p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-gray-50 rounded-xl border border-gray-200">
              <div className="flex items-center gap-3">
                <div className="bg-red-100 p-2 rounded-lg text-red-600"><FileType size={20} /></div>
                <div>
                  <p className="font-semibold text-gray-900 text-sm">{file.name}</p>
                  <p className="text-xs text-gray-500">
                    ทั้งหมด <span className="font-bold text-indigo-600">{totalPages} หน้า</span>
                    {isLoadingThumbnails && statusMsg ? ` • ${statusMsg}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setFile(null); setPdfBuffer(null); setPages([]); setSets([]); setSetResults([]); setResultPdf(null); }}
                className="px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-lg flex items-center gap-1"
              >
                <Trash2 size={14} /> เปลี่ยนไฟล์
              </button>
            </div>

            {splitMode === 'sets' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <div className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-100 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-900">เพิ่มชุดใหม่ตามจำนวนหน้า</span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200">
                        เหลือ {remainingPages.length} / {totalPages} หน้า
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <div className="flex-1 flex items-center bg-white border border-indigo-200 rounded-xl px-3">
                        <span className="text-xs text-gray-500 mr-2">จำนวน</span>
                        <input
                          type="number"
                          min="1"
                          max={Math.max(1, remainingPages.length)}
                          value={nextCountInput}
                          onChange={(e) => setNextCountInput(e.target.value)}
                          className="w-full py-2 text-sm font-bold text-indigo-700 outline-none bg-transparent"
                        />
                        <span className="text-xs text-gray-500 ml-1">หน้า</span>
                      </div>
                      <button
                        type="button"
                        onClick={addSetByNextCount}
                        disabled={remainingPages.length === 0}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl flex items-center gap-1 shadow-sm"
                      >
                        <Plus size={15} /> สร้างชุด
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={addRemainingAsFinalSet}
                        disabled={remainingPages.length === 0}
                        className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl transition-all"
                      >
                        + ที่เหลือทั้งหมด ({remainingPages.length} หน้า)
                      </button>
                      <button
                        type="button"
                        onClick={addEmptyCustomSet}
                        className="py-2 px-2.5 bg-white hover:bg-gray-50 text-indigo-700 border border-indigo-200 text-xs font-semibold rounded-xl transition-all"
                      >
                        + ชุดว่าง (จิ้มหน้าเอง)
                      </button>
                    </div>

                    <div className="pt-2.5 border-t border-indigo-100 flex items-center gap-2">
                      <span className="text-[11px] text-indigo-800 whitespace-nowrap">หรือแบ่งเท่าๆ กันทีละ</span>
                      <input
                        type="number"
                        min="1"
                        max={Math.max(1, totalPages)}
                        value={chunkSizeInput}
                        onChange={(e) => setChunkSizeInput(e.target.value)}
                        className="w-16 py-1 px-2 text-xs font-bold text-center rounded-lg border border-indigo-200 bg-white"
                      />
                      <span className="text-[11px] text-indigo-800">หน้า</span>
                      <button
                        type="button"
                        onClick={autoSplitByChunkSize}
                        className="ml-auto px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-semibold"
                      >
                        แบ่งอัตโนมัติ
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-700">รายการชุดที่จัดไว้ ({sets.length} ชุด)</span>
                      {sets.length > 0 && (
                        <button
                          type="button"
                          onClick={() => { setSets([]); setActiveSetId(null); setSetResults([]); }}
                          className="text-[11px] text-red-500 hover:underline"
                        >
                          ล้างทุกชุด
                        </button>
                      )}
                    </div>

                    {sets.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-dashed border-gray-200 text-xs text-gray-400">
                        ยังไม่มีชุดเอกสาร — ใส่จำนวนหน้าด้านบนแล้วกด &ldquo;สร้างชุด&rdquo; ได้เลย
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                        {sets.map((st, idx) => {
                          const color = setColors[idx % setColors.length];
                          const isActive = activeSetId === st.id;
                          return (
                            <div
                              key={st.id}
                              onClick={() => setActiveSetId(st.id)}
                              className={`p-3 rounded-xl border-2 cursor-pointer transition-all space-y-2 ${
                                isActive ? `${color.border} ${color.light}` : 'border-gray-200 bg-white hover:border-gray-300'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span className={`w-3 h-3 rounded-full shrink-0 ${color.bg}`} />
                                <input
                                  type="text"
                                  value={st.name}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => updateSetName(st.id, e.target.value)}
                                  className="flex-1 text-xs font-bold bg-transparent outline-none border-b border-transparent focus:border-indigo-400"
                                />
                                <span className="text-[11px] font-mono font-semibold text-gray-600 shrink-0">
                                  {st.pages.length} หน้า
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); deleteSet(st.id); }}
                                  className="p-1 text-gray-400 hover:text-red-500"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>

                              <div className="flex items-center gap-2">
                                <span className="text-[11px] text-gray-500 shrink-0">ช่วงหน้า:</span>
                                <input
                                  type="text"
                                  defaultValue={formatPagesRange(st.pages)}
                                  key={`${st.id}-${st.pages.join(',')}`}
                                  onClick={(e) => e.stopPropagation()}
                                  onBlur={(e) => updateSetPagesFromRange(st.id, e.target.value)}
                                  placeholder="เช่น 1-10, 15"
                                  className="flex-1 text-[11px] font-mono px-2 py-1 rounded-lg bg-white border border-gray-200 outline-none focus:border-indigo-400"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => buildAllSets(true)}
                      disabled={isProcessing || sets.filter((s) => s.pages.length > 0).length === 0}
                      className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm rounded-xl shadow-lg shadow-indigo-100 flex items-center justify-center gap-2 transition-all"
                    >
                      {isProcessing ? (
                        <><span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span><span>{statusMsg}</span></>
                      ) : (
                        <><Download size={18} /><span>แยกทั้งหมด ({sets.filter((s) => s.pages.length > 0).length} ชุด) และโหลด ZIP</span></>
                      )}
                    </button>
                  </div>

                  {setResults.length > 0 && (
                    <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2 animate-fade-in">
                      <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                        <Check size={15} /> ดาวน์โหลดแยกทีละชุดได้เช่นกัน:
                      </div>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {setResults.map((res) => (
                          <a
                            key={res.id}
                            href={res.url}
                            download={res.fileName}
                            className="flex items-center justify-between px-3 py-2 bg-white rounded-lg border border-emerald-100 hover:border-emerald-400 text-xs text-gray-800 transition-all"
                          >
                            <span className="truncate font-medium">
                              {res.name} <span className="text-gray-400">({res.pageCount} หน้า)</span>
                            </span>
                            <Download size={14} className="text-emerald-600 shrink-0 ml-2" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between text-xs text-gray-600">
                    <span>
                      💡 คลิกที่หน้ากระดาษเพื่อเพิ่ม/ลบเข้าชุดที่กำลังเลือกอยู่
                      {activeSetId && sets.find((s) => s.id === activeSetId)
                        ? ` (${sets.find((s) => s.id === activeSetId).name})`
                        : ''}
                    </span>
                    <span className="text-gray-400">แสดง {pages.length}/{totalPages} หน้า</span>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 max-h-[580px] overflow-y-auto p-2 bg-gray-50 rounded-xl border border-gray-100">
                    {pages.map((page) => {
                      const info = getPageSetInfo(page.pageNumber);
                      return (
                        <div
                          key={page.index}
                          onClick={() => togglePageInActiveSet(page.pageNumber)}
                          className={`relative group cursor-pointer border-2 rounded-lg overflow-hidden bg-white transition-all ${
                            info ? `${info.color.border} ring-2 ring-offset-1 ring-indigo-100` : 'border-gray-200 hover:border-indigo-300'
                          }`}
                        >
                          <div className="aspect-[3/4] bg-gray-100 relative">
                            <img src={page.imgData} alt={`Page ${page.pageNumber}`} className="w-full h-full object-contain" />
                          </div>
                          {info && (
                            <div className={`absolute top-1.5 left-1.5 right-1.5 ${info.color.bg} text-white text-[10px] font-bold px-1.5 py-0.5 rounded truncate text-center shadow`}>
                              ชุด {info.setIndex + 1}
                            </div>
                          )}
                          <div className="bg-white/95 text-center py-1 text-[11px] font-medium text-gray-600 border-t border-gray-100">
                            หน้า {page.pageNumber}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                    <input
                      type="text"
                      value={rangeInput}
                      onChange={(e) => setRangeInput(e.target.value)}
                      placeholder="พิมพ์ช่วงหน้า เช่น 1-5, 8, 12-20"
                      className="flex-1 px-3 py-2 text-xs rounded-xl border border-gray-200 font-mono outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={applyRangeToSingleExtract}
                      className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold rounded-xl"
                    >
                      เลือกตามช่วง
                    </button>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-gray-600">เลือกแล้ว {selectedPages.size} หน้า</span>
                    <button type="button" onClick={selectAll} className="text-xs text-indigo-600 hover:underline font-semibold">
                      {selectedPages.size === totalPages ? 'ยกเลิกทั้งหมด' : 'เลือกทั้งหมด'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 max-h-[480px] overflow-y-auto p-2 bg-gray-50 rounded-xl">
                  {pages.map((page) => (
                    <div
                      key={page.index}
                      onClick={() => togglePage(page.index)}
                      className={`relative group cursor-pointer border-2 rounded-lg overflow-hidden bg-white transition-all ${
                        selectedPages.has(page.index) ? 'border-indigo-600 ring-2 ring-indigo-100' : 'border-gray-200 hover:border-indigo-300'
                      }`}
                    >
                      <div className="aspect-[3/4] bg-gray-100 relative">
                        <img src={page.imgData} alt={`Page ${page.pageNumber}`} className="w-full h-full object-contain" />
                      </div>
                      <div className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center ${selectedPages.has(page.index) ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-transparent border border-gray-300'}`}>
                        <Check size={14} />
                      </div>
                      <div className="bg-white/90 text-center py-1 text-xs font-medium text-gray-600 border-t border-gray-100">
                        หน้า {page.pageNumber}
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={extractPages}
                  disabled={isProcessing || selectedPages.size === 0}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3.5 rounded-xl transition-all shadow-lg shadow-indigo-100 flex justify-center items-center gap-2 disabled:opacity-50"
                >
                  {isProcessing ? <><span className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></span><span>{statusMsg}</span></> : <><Scissors size={20} /><span>ดึง {selectedPages.size} หน้าที่เลือกเป็นไฟล์ PDF ใหม่</span></>}
                </button>

                {resultPdf && (
                  <div className="space-y-3 animate-fade-in">
                    <div className="p-3.5 bg-emerald-50 border border-emerald-100 rounded-xl flex items-center gap-2 font-bold text-emerald-700 text-sm">
                      <Check size={18} /> <span>สร้างไฟล์ PDF เรียบร้อย!</span>
                    </div>
                    <a href={resultPdf} download={`split-${file.name}`} className="block w-full bg-gray-900 text-white font-semibold py-3 rounded-xl hover:bg-gray-800 transition-all text-center text-sm">
                      ดาวน์โหลดไฟล์ใหม่
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PdfSplitter;
