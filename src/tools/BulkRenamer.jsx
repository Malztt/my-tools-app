import React, { useState, useRef, useMemo } from 'react';
import JSZip from 'jszip';
import { downloadBlob as saveAs } from '../downloadManager';
import { FileText, Copy, Check, Upload, AlertCircle, Files, Folder, FolderOpen, ArrowRight, Undo2 } from 'lucide-react';

const BulkRenamer = () => {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);

  const [folderPath, setFolderPath] = useState('');
  const [items, setItems] = useState([]); // [{ id, name, baseName, ext, isDirectory, fullPath, parentDir, fileObj?, selected }]
  const [targetFilter, setTargetFilter] = useState('all'); // all, files, folders

  // Rename Rules
  const [renameMode, setRenameMode] = useState('modify'); // modify (prefix/suffix/replace), sequence (new pattern + numbering)
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [patternBase, setPatternBase] = useState('เอกสาร_');
  const [startNum, setStartNum] = useState(1);
  const [padDigits, setPadDigits] = useState(3);
  const [addDatePrefix, setAddDatePrefix] = useState(false);
  const [caseMode, setCaseMode] = useState('keep'); // keep, lower, upper
  const [replaceSpaces, setReplaceSpaces] = useState(false);

  // Execution & Undo state
  const [isRenaming, setIsRenaming] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [undoOps, setUndoOps] = useState(null);

  const webFileInputRef = useRef(null);

  const handleSelectFolderElectron = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!isElectron || !window.electronAPI?.selectFolderForRename) return;
    const res = await window.electronAPI.selectFolderForRename();
    if (res?.canceled) return;
    if (res?.error) {
      setErrorMsg(res.error);
      return;
    }
    setFolderPath(res.folderPath || '');
    setItems((res.items || []).map((it) => ({ ...it, selected: true })));
    setUndoOps(null);
  };

  const handleSelectFilesElectron = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!isElectron || !window.electronAPI?.selectFilesForRename) return;
    const res = await window.electronAPI.selectFilesForRename();
    if (res?.canceled) return;
    setFolderPath(res.folderPath || '');
    setItems((res.items || []).map((it) => ({ ...it, selected: true })));
    setUndoOps(null);
  };

  const handleSelectFilesWeb = (e) => {
    const fileList = Array.from(e.target.files || []);
    if (!fileList.length) return;
    setErrorMsg('');
    setStatusMsg('');
    const mapped = fileList
      .map((f, idx) => {
        const dotIdx = f.name.lastIndexOf('.');
        const ext = dotIdx > 0 ? f.name.slice(dotIdx) : '';
        const baseName = dotIdx > 0 ? f.name.slice(0, dotIdx) : f.name;
        return {
          id: `web-${idx}-${f.name}`,
          name: f.name,
          baseName,
          ext,
          isDirectory: false,
          fullPath: f.name,
          parentDir: '',
          fileObj: f,
          selected: true
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    setItems(mapped);
    setFolderPath('โหมดเว็บเบราว์เซอร์ (ดาวน์โหลดไฟล์ที่เปลี่ยนชื่อแล้วเป็น ZIP)');
    e.target.value = '';
  };

  const visibleItems = useMemo(() => {
    return items.filter((it) => {
      if (targetFilter === 'files') return !it.isDirectory;
      if (targetFilter === 'folders') return it.isDirectory;
      return true;
    });
  }, [items, targetFilter]);

  const toggleItemSelected = (id) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it)));
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = new Set(visibleItems.map((it) => it.id));
    const allSelected = visibleItems.every((it) => it.selected);
    setItems((prev) =>
      prev.map((it) => (visibleIds.has(it.id) ? { ...it, selected: !allSelected } : it))
    );
  };

  // Compute live preview of new names
  const previewRows = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    let seqCounter = parseInt(startNum, 10) || 1;
    const digits = Math.max(1, Math.min(6, parseInt(padDigits, 10) || 1));

    const rows = visibleItems.map((it) => {
      if (!it.selected) {
        return { ...it, newName: it.name, changed: false };
      }

      let nextBase = it.baseName;

      if (renameMode === 'sequence') {
        const numStr = String(seqCounter).padStart(digits, '0');
        seqCounter++;
        nextBase = `${patternBase}${numStr}`;
      } else {
        if (findText) {
          nextBase = nextBase.split(findText).join(replaceText);
        }
        nextBase = `${prefix}${nextBase}${suffix}`;
      }

      if (addDatePrefix) {
        nextBase = `${todayStr}_${nextBase}`;
      }
      if (replaceSpaces) {
        nextBase = nextBase.replace(/\s+/g, '_');
      }
      if (caseMode === 'lower') nextBase = nextBase.toLowerCase();
      if (caseMode === 'upper') nextBase = nextBase.toUpperCase();

      // Strip illegal Windows filename chars
      nextBase = nextBase.replace(/[\\/:*?"<>|]/g, '').trim() || it.baseName;

      const newName = `${nextBase}${it.ext}`;
      return {
        ...it,
        newName,
        changed: newName !== it.name
      };
    });

    // Detect duplicate new names within the same parentDir
    const nameCounts = {};
    rows.forEach((r) => {
      const key = `${r.parentDir}::${r.newName.toLowerCase()}`;
      nameCounts[key] = (nameCounts[key] || 0) + 1;
    });

    return rows.map((r) => {
      const key = `${r.parentDir}::${r.newName.toLowerCase()}`;
      return { ...r, hasConflict: r.selected && nameCounts[key] > 1 };
    });
  }, [
    visibleItems, renameMode, prefix, suffix, findText, replaceText,
    patternBase, startNum, padDigits, addDatePrefix, caseMode, replaceSpaces
  ]);

  const changedCount = previewRows.filter((r) => r.selected && r.changed).length;
  const hasAnyConflict = previewRows.some((r) => r.hasConflict);

  const handleExecuteRename = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (hasAnyConflict) {
      setErrorMsg('พบชื่อซ้ำกันในรายการ กรุณาปรับรูปแบบชื่อ (เช่น เพิ่มเลขลำดับ) ก่อนดำเนินการ');
      return;
    }
    const toRename = previewRows.filter((r) => r.selected && r.changed);
    if (toRename.length === 0) {
      setErrorMsg('ยังไม่มีรายการที่ชื่อเปลี่ยนแปลง');
      return;
    }

    setIsRenaming(true);
    try {
      if (isElectron && window.electronAPI?.executeBulkRename) {
        const sep = folderPath.includes('\\') ? '\\' : '/';
        const operations = toRename.map((r) => ({
          oldPath: r.fullPath,
          newPath: `${r.parentDir}${r.parentDir.endsWith(sep) ? '' : sep}${r.newName}`
        }));

        const res = await window.electronAPI.executeBulkRename(operations);
        if (!res?.success) {
          setErrorMsg(res?.error || 'เปลี่ยนชื่อไม่สำเร็จ');
          return;
        }

        // Update local list with new names & paths
        const opMap = new Map(toRename.map((r, i) => [r.id, { newName: r.newName, newPath: operations[i].newPath }]));
        setItems((prev) =>
          prev.map((it) => {
            const updated = opMap.get(it.id);
            if (!updated) return it;
            const ext = it.isDirectory ? '' : it.ext;
            const baseName = it.isDirectory ? updated.newName : updated.newName.slice(0, updated.newName.length - ext.length);
            return {
              ...it,
              id: updated.newPath,
              name: updated.newName,
              baseName,
              fullPath: updated.newPath
            };
          })
        );
        setUndoOps(res.undoOperations || null);
        setStatusMsg(`เปลี่ยนชื่อเรียบร้อยแล้ว ${res.renamedCount} รายการ!`);
      } else {
        // Web Fallback: Package renamed files into ZIP
        const zip = new JSZip();
        for (const r of previewRows) {
          if (r.fileObj) {
            zip.file(r.newName, r.fileObj);
          }
        }
        const blob = await zip.generateAsync({ type: 'blob' });
        saveAs(blob, `renamed-files-${new Date().toISOString().slice(0, 10)}.zip`);
        setStatusMsg(`สร้างไฟล์ ZIP ที่เปลี่ยนชื่อแล้ว ${toRename.length} ไฟล์เรียบร้อย!`);
      }
    } catch (err) {
      setErrorMsg('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setIsRenaming(false);
    }
  };

  const handleUndoRename = async () => {
    if (!undoOps || !isElectron || !window.electronAPI?.executeBulkRename) return;
    setIsRenaming(true);
    setErrorMsg('');
    try {
      const res = await window.electronAPI.executeBulkRename(undoOps);
      if (!res?.success) {
        setErrorMsg(res?.error || 'ย้อนกลับไม่สำเร็จ');
        return;
      }
      const reverseMap = new Map(undoOps.map((op) => [op.oldPath, op.newPath]));
      setItems((prev) =>
        prev.map((it) => {
          const restoredPath = reverseMap.get(it.fullPath);
          if (!restoredPath) return it;
          const parts = restoredPath.split(/[/\\]/);
          const restoredName = parts[parts.length - 1];
          const ext = it.isDirectory ? '' : it.ext;
          const baseName = it.isDirectory ? restoredName : restoredName.slice(0, restoredName.length - ext.length);
          return {
            ...it,
            id: restoredPath,
            name: restoredName,
            baseName,
            fullPath: restoredPath
          };
        })
      );
      setUndoOps(null);
      setStatusMsg('ย้อนกลับเป็นชื่อเดิมเรียบร้อยแล้ว!');
    } finally {
      setIsRenaming(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <FolderOpen size={22} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">เปลี่ยนชื่อไฟล์ & โฟลเดอร์ทีละเยอะๆ</h2>
            <p className="text-xs text-gray-500">
              {isElectron
                ? 'เลือกโฟลเดอร์หรือไฟล์บนเครื่อง Windows แล้วตั้งชื่อใหม่พร้อมกันได้ทันที (มีตัวอย่างก่อนเปลี่ยน + ปุ่มย้อนกลับ)'
                : 'รองรับการเปลี่ยนชื่อหลายไฟล์พร้อมกัน (บนโปรแกรม Windows .exe จะเปลี่ยนชื่อไฟล์และโฟลเดอร์ในเครื่องได้โดยตรง)'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {isElectron ? (
            <>
              <button
                type="button"
                onClick={handleSelectFolderElectron}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl shadow-sm flex items-center gap-1.5"
              >
                <FolderOpen size={15} /> เลือกโฟลเดอร์
              </button>
              <button
                type="button"
                onClick={handleSelectFilesElectron}
                className="px-3.5 py-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 text-xs font-semibold rounded-xl flex items-center gap-1.5"
              >
                <Files size={15} /> เลือกเฉพาะไฟล์
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => webFileInputRef.current?.click()}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl shadow-sm flex items-center gap-1.5"
              >
                <Upload size={15} /> เลือกไฟล์หลายไฟล์
              </button>
              <input ref={webFileInputRef} type="file" multiple onChange={handleSelectFilesWeb} className="hidden" />
            </>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div
          onClick={() => (isElectron ? handleSelectFolderElectron() : webFileInputRef.current?.click())}
          className="bg-white p-12 rounded-2xl shadow-sm border-2 border-dashed border-gray-300 hover:border-indigo-400 hover:bg-gray-50/60 transition-all cursor-pointer text-center space-y-3"
        >
          <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto">
            <FolderOpen size={32} />
          </div>
          <p className="font-semibold text-gray-800 text-base">
            {isElectron ? 'คลิกเพื่อเลือกโฟลเดอร์ที่มีไฟล์หรือโฟลเดอร์ย่อยที่ต้องการเปลี่ยนชื่อ' : 'คลิกเพื่อเลือกไฟล์ที่ต้องการเปลี่ยนชื่อพร้อมกัน'}
          </p>
          <p className="text-xs text-gray-500">
            รองรับการเพิ่มคำนำหน้า/ต่อท้าย, ค้นหาและแทนที่คำ, รันเลขลำดับ (001, 002...) และย้อนกลับได้ในคลิกเดียว
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Rename Rules (5 cols) */}
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-5">
            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRenameMode('modify')}
                className={`py-2.5 px-3 rounded-xl border-2 text-xs font-semibold transition-all ${
                  renameMode === 'modify' ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-gray-200 text-gray-600'
                }`}
              >
                ✏️ แก้ไข / เติมคำ
              </button>
              <button
                type="button"
                onClick={() => setRenameMode('sequence')}
                className={`py-2.5 px-3 rounded-xl border-2 text-xs font-semibold transition-all ${
                  renameMode === 'sequence' ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-gray-200 text-gray-600'
                }`}
              >
                🔢 ตั้งชื่อใหม่ + รันเลข
              </button>
            </div>

            {renameMode === 'modify' ? (
              <div className="space-y-3.5 animate-fade-in">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">คำนำหน้า (Prefix)</label>
                    <input
                      type="text"
                      value={prefix}
                      onChange={(e) => setPrefix(e.target.value)}
                      placeholder="เช่น 2569_"
                      className="w-full p-2.5 text-sm rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">คำต่อท้าย (Suffix)</label>
                    <input
                      type="text"
                      value={suffix}
                      onChange={(e) => setSuffix(e.target.value)}
                      placeholder="เช่น _final"
                      className="w-full p-2.5 text-sm rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">ค้นหาคำเดิม (Find)</label>
                    <input
                      type="text"
                      value={findText}
                      onChange={(e) => setFindText(e.target.value)}
                      placeholder="เช่น Copy of "
                      className="w-full p-2.5 text-sm rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">แทนที่ด้วย (Replace)</label>
                    <input
                      type="text"
                      value={replaceText}
                      onChange={(e) => setReplaceText(e.target.value)}
                      placeholder="(เว้นว่าง = ลบออก)"
                      className="w-full p-2.5 text-sm rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 animate-fade-in">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">ชื่อหลัก (Base Name)</label>
                  <input
                    type="text"
                    value={patternBase}
                    onChange={(e) => setPatternBase(e.target.value)}
                    placeholder="เช่น เอกสาร_, IMG_, โฟลเดอร์ชุด_"
                    className="w-full p-2.5 text-sm rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">เริ่มนับจากเลข</label>
                    <input
                      type="number"
                      min="0"
                      value={startNum}
                      onChange={(e) => setStartNum(e.target.value)}
                      className="w-full p-2.5 text-sm font-mono rounded-xl border border-gray-200 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">จำนวนหลัก (เช่น 3 = 001)</label>
                    <select
                      value={padDigits}
                      onChange={(e) => setPadDigits(Number(e.target.value))}
                      className="w-full p-2.5 text-sm rounded-xl border border-gray-200 bg-white outline-none"
                    >
                      <option value={1}>1 หลัก (1, 2, 3)</option>
                      <option value={2}>2 หลัก (01, 02, 03)</option>
                      <option value={3}>3 หลัก (001, 002, 003)</option>
                      <option value={4}>4 หลัก (0001, 0002)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            <hr className="border-gray-100" />

            {/* Extra Formatting Options */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-gray-700">ตัวพิมพ์ภาษาอังกฤษ</span>
                <select value={caseMode} onChange={(e) => setCaseMode(e.target.value)} className="p-1.5 rounded-lg border border-gray-200 bg-white text-xs">
                  <option value="keep">คงเดิม</option>
                  <option value="lower">ตัวเล็กทั้งหมด (abc)</option>
                  <option value="upper">ตัวใหญ่ทั้งหมด (ABC)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-gray-700 cursor-pointer">
                <input type="checkbox" checked={addDatePrefix} onChange={(e) => setAddDatePrefix(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
                <span>เติมวันที่วันนี้ข้างหน้าอัตโนมัติ ({new Date().toISOString().slice(0, 10)}_)</span>
              </label>
              <label className="flex items-center gap-2 text-gray-700 cursor-pointer">
                <input type="checkbox" checked={replaceSpaces} onChange={(e) => setReplaceSpaces(e.target.checked)} className="rounded accent-indigo-600 w-4 h-4" />
                <span>เปลี่ยนช่องว่างทั้งหมดเป็นขีดล่าง (_)</span>
              </label>
            </div>

            {errorMsg && (
              <div className="p-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-xs flex items-center gap-2">
                <AlertCircle size={16} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {statusMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs font-semibold flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5"><Check size={16} /> {statusMsg}</span>
                {undoOps && (
                  <button
                    type="button"
                    onClick={handleUndoRename}
                    className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[11px] font-bold flex items-center gap-1"
                  >
                    <Undo2 size={12} /> ย้อนกลับ
                  </button>
                )}
              </div>
            )}

            {/* Execute Button */}
            <button
              type="button"
              onClick={handleExecuteRename}
              disabled={isRenaming || changedCount === 0 || hasAnyConflict}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-sm rounded-xl shadow-lg shadow-indigo-100 transition-all flex items-center justify-center gap-2"
            >
              <Check size={18} />
              <span>
                {isRenaming
                  ? 'กำลังเปลี่ยนชื่อ...'
                  : isElectron
                  ? `ยืนยันเปลี่ยนชื่อ (${changedCount} รายการ)`
                  : `เปลี่ยนชื่อและดาวน์โหลด ZIP (${changedCount} ไฟล์)`}
              </span>
            </button>
          </div>

          {/* Right: Live Before -> After Preview Table (7 cols) */}
          <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col">
            <div className="p-3.5 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-gray-700 truncate max-w-[260px]" title={folderPath}>
                📂 {folderPath || 'รายการไฟล์'}
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                {[
                  { id: 'all', label: 'ทั้งหมด' },
                  { id: 'files', label: 'เฉพาะไฟล์' },
                  { id: 'folders', label: 'เฉพาะโฟลเดอร์' }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTargetFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                      targetFilter === f.id ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-4 py-2 bg-white border-b border-gray-100 flex items-center justify-between text-xs text-gray-500">
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={visibleItems.length > 0 && visibleItems.every((it) => it.selected)}
                  onChange={toggleSelectAllVisible}
                  className="rounded accent-indigo-600"
                />
                <span>เลือกทั้งหมด ({visibleItems.filter((it) => it.selected).length} / {visibleItems.length})</span>
              </label>
              <span className="text-indigo-600 font-semibold">จะเปลี่ยนชื่อ {changedCount} รายการ</span>
            </div>

            <div className="max-h-[520px] overflow-y-auto divide-y divide-gray-100">
              {previewRows.length === 0 ? (
                <div className="p-10 text-center text-xs text-gray-400">ไม่พบรายการในตัวกรองนี้</div>
              ) : (
                previewRows.map((row) => (
                  <div
                    key={row.id}
                    onClick={() => toggleItemSelected(row.id)}
                    className={`px-4 py-2.5 flex items-center gap-3 text-xs cursor-pointer transition-colors ${
                      row.hasConflict
                        ? 'bg-red-50'
                        : row.selected && row.changed
                        ? 'bg-indigo-50/35 hover:bg-indigo-50/60'
                        : 'hover:bg-gray-50 opacity-65'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={row.selected}
                      onChange={() => {}}
                      className="rounded accent-indigo-600 shrink-0"
                    />
                    {row.isDirectory ? (
                      <Folder size={16} className="text-amber-500 shrink-0" />
                    ) : (
                      <FileText size={16} className="text-gray-400 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-11 gap-1 items-center">
                      <span className="sm:col-span-5 truncate text-gray-600 font-mono" title={row.name}>
                        {row.name}
                      </span>
                      <span className="hidden sm:flex sm:col-span-1 justify-center text-gray-400">
                        <ArrowRight size={13} />
                      </span>
                      <span
                        className={`sm:col-span-5 truncate font-mono font-semibold ${
                          row.hasConflict
                            ? 'text-red-600'
                            : row.changed
                            ? 'text-indigo-700'
                            : 'text-gray-400'
                        }`}
                        title={row.newName}
                      >
                        {row.newName}
                        {row.hasConflict ? ' (ชื่อซ้ำ!)' : ''}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BulkRenamer;
