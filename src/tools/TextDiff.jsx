import React, { useState, useMemo } from 'react';
import {
  GitCompare,
  ArrowLeftRight,
  Trash2,
  Upload,
} from 'lucide-react';

// Pure LCS line-level diff (runs 100% locally in browser)
function computeLineDiff(textA, textB, ignoreWhitespace = false) {
  const aLines = textA.replace(/\r\n/g, '\n').split('\n');
  const bLines = textB.replace(/\r\n/g, '\n').split('\n');

  const norm = (s) => (ignoreWhitespace ? s.trim().replace(/\s+/g, ' ') : s);
  const m = aLines.length;
  const n = bLines.length;

  // Guard for very large texts (> 2500 lines): fall back to fast index matching
  if (m * n > 4_000_000) {
    const out = [];
    const maxLen = Math.max(m, n);
    for (let i = 0; i < maxLen; i++) {
      const la = aLines[i];
      const lb = bLines[i];
      if (la !== undefined && lb !== undefined && norm(la) === norm(lb)) {
        out.push({ type: 'equal', aLine: i + 1, bLine: i + 1, aText: la, bText: lb });
      } else {
        if (la !== undefined) out.push({ type: 'removed', aLine: i + 1, bLine: null, aText: la, bText: '' });
        if (lb !== undefined) out.push({ type: 'added', aLine: null, bLine: i + 1, aText: '', bText: lb });
      }
    }
    return out;
  }

  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    const na = norm(aLines[i]);
    for (let j = n - 1; j >= 0; j--) {
      if (na === norm(bLines[j])) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const result = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (norm(aLines[i]) === norm(bLines[j])) {
      result.push({ type: 'equal', aLine: i + 1, bLine: j + 1, aText: aLines[i], bText: bLines[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'removed', aLine: i + 1, bLine: null, aText: aLines[i], bText: '' });
      i++;
    } else {
      result.push({ type: 'added', aLine: null, bLine: j + 1, aText: '', bText: bLines[j] });
      j++;
    }
  }
  while (i < m) {
    result.push({ type: 'removed', aLine: i + 1, bLine: null, aText: aLines[i], bText: '' });
    i++;
  }
  while (j < n) {
    result.push({ type: 'added', aLine: null, bLine: j + 1, aText: '', bText: bLines[j] });
    j++;
  }
  return result;
}

const TextDiff = () => {
  const [originalText, setOriginalText] = useState('');
  const [modifiedText, setModifiedText] = useState('');
  const [viewMode, setViewMode] = useState('unified'); // unified, split
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [onlyChanges, setOnlyChanges] = useState(false);

  const hasContent = originalText.length > 0 || modifiedText.length > 0;

  const diffRows = useMemo(() => {
    if (!hasContent) return [];
    return computeLineDiff(originalText, modifiedText, ignoreWhitespace);
  }, [originalText, modifiedText, ignoreWhitespace, hasContent]);

  const stats = useMemo(() => {
    let added = 0;
    let removed = 0;
    let equal = 0;
    for (const r of diffRows) {
      if (r.type === 'added') added++;
      else if (r.type === 'removed') removed++;
      else equal++;
    }
    return { added, removed, equal };
  }, [diffRows]);

  const visibleRows = useMemo(() => {
    if (!onlyChanges) return diffRows;
    return diffRows.filter((r) => r.type !== 'equal');
  }, [diffRows, onlyChanges]);

  const loadTextFile = (file, setter) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setter(String(ev.target.result || ''));
    reader.readAsText(file, 'UTF-8');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-teal flex items-center justify-center shrink-0">
            <GitCompare size={21} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">เปรียบเทียบข้อความ (Text Diff)</h2>
            <p className="text-xs text-gray-500">
              เทียบเอกสาร สัญญา หรือโค้ด 2 เวอร์ชันแบบบรรทัดต่อบรรทัด เห็นจุดเพิ่ม/ลบชัดเจนทันที
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              const tmp = originalText;
              setOriginalText(modifiedText);
              setModifiedText(tmp);
            }}
            className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-gray-700 flex items-center gap-1.5"
          >
            <ArrowLeftRight size={14} /> สลับฝั่ง
          </button>
          <button
            type="button"
            onClick={() => {
              setOriginalText('');
              setModifiedText('');
            }}
            className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-red-50 hover:text-red-600 text-xs font-semibold text-gray-600 flex items-center gap-1.5"
          >
            <Trash2 size={14} /> ล้างทั้งหมด
          </button>
        </div>
      </div>

      {/* Input Editors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-gray-700">ข้อความต้นฉบับ (เดิม)</label>
            <label className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer flex items-center gap-1">
              <Upload size={12} /> โหลดไฟล์ข้อความ
              <input
                type="file"
                accept=".txt,.md,.csv,.json,.js,.jsx,.ts,.tsx,.html,.css,.xml"
                onChange={(e) => {
                  loadTextFile(e.target.files?.[0], setOriginalText);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
          <textarea
            rows={9}
            value={originalText}
            onChange={(e) => setOriginalText(e.target.value)}
            placeholder="วางข้อความเวอร์ชันเดิมที่นี่..."
            className="w-full p-3 rounded-xl border border-gray-200 font-mono text-xs leading-relaxed outline-none focus:border-indigo-500 resize-y"
          />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-gray-700">ข้อความฉบับใหม่ (แก้ไขแล้ว)</label>
            <label className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer flex items-center gap-1">
              <Upload size={12} /> โหลดไฟล์ข้อความ
              <input
                type="file"
                accept=".txt,.md,.csv,.json,.js,.jsx,.ts,.tsx,.html,.css,.xml"
                onChange={(e) => {
                  loadTextFile(e.target.files?.[0], setModifiedText);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
          </div>
          <textarea
            rows={9}
            value={modifiedText}
            onChange={(e) => setModifiedText(e.target.value)}
            placeholder="วางข้อความเวอร์ชันใหม่ที่นี่..."
            className="w-full p-3 rounded-xl border border-gray-200 font-mono text-xs leading-relaxed outline-none focus:border-indigo-500 resize-y"
          />
        </div>
      </div>

      {/* Diff Controls & Results */}
      {hasContent && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-4 bg-gray-50 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
            {/* Stats */}
            <div className="flex items-center flex-wrap gap-2 text-xs font-semibold">
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700">
                + เพิ่ม {stats.added} บรรทัด
              </span>
              <span className="px-2.5 py-1 rounded-full bg-red-100 text-red-700">
                - ลบ {stats.removed} บรรทัด
              </span>
              <span className="px-2.5 py-1 rounded-full bg-gray-200 text-gray-700">
                เหมือนเดิม {stats.equal} บรรทัด
              </span>
            </div>

            {/* Options & AI Summary Button */}
            <div className="flex items-center flex-wrap gap-2.5">
              <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ignoreWhitespace}
                  onChange={(e) => setIgnoreWhitespace(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>ไม่สนช่องว่าง</span>
              </label>

              <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyChanges}
                  onChange={(e) => setOnlyChanges(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>แสดงเฉพาะจุดที่ต่าง</span>
              </label>

              <div className="flex bg-gray-200/70 p-0.5 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('unified')}
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    viewMode === 'unified' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-600'
                  }`}
                >
                  รวมหน้าเดียว
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    viewMode === 'split' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-600'
                  }`}
                >
                  ซ้าย-ขวา
                </button>
              </div>
            </div>
          </div>

          {/* Diff Viewer */}
          <div className="max-h-[480px] overflow-auto font-mono text-xs">
            {visibleRows.length === 0 ? (
              <div className="py-10 text-center text-gray-500 font-sans text-sm">
                ข้อความทั้งสองฝั่งเหมือนกันทุกประการ
              </div>
            ) : viewMode === 'unified' ? (
              <div className="divide-y divide-gray-100">
                {visibleRows.map((row, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start px-3 py-1.5 ${
                      row.type === 'added'
                        ? 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                        : row.type === 'removed'
                        ? 'bg-red-500/15 text-red-900 dark:text-red-200'
                        : 'text-gray-700'
                    }`}
                  >
                    <span className="w-9 text-right pr-2 text-gray-400 select-none shrink-0">
                      {row.aLine ?? ''}
                    </span>
                    <span className="w-9 text-right pr-2 text-gray-400 select-none shrink-0">
                      {row.bLine ?? ''}
                    </span>
                    <span className="w-5 font-bold select-none shrink-0">
                      {row.type === 'added' ? '+' : row.type === 'removed' ? '-' : ' '}
                    </span>
                    <span className="whitespace-pre-wrap break-all flex-1">
                      {row.type === 'added' ? row.bText : row.aText}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {visibleRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-2 divide-x divide-gray-200">
                    <div
                      className={`flex items-start px-3 py-1.5 ${
                        row.type === 'removed' ? 'bg-red-500/15' : ''
                      }`}
                    >
                      <span className="w-8 text-right pr-2 text-gray-400 select-none shrink-0">
                        {row.aLine ?? ''}
                      </span>
                      <span className="whitespace-pre-wrap break-all flex-1">
                        {row.type === 'added' ? '' : row.aText}
                      </span>
                    </div>
                    <div
                      className={`flex items-start px-3 py-1.5 ${
                        row.type === 'added' ? 'bg-emerald-500/15' : ''
                      }`}
                    >
                      <span className="w-8 text-right pr-2 text-gray-400 select-none shrink-0">
                        {row.bLine ?? ''}
                      </span>
                      <span className="whitespace-pre-wrap break-all flex-1">
                        {row.type === 'removed' ? '' : row.bText}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TextDiff;
