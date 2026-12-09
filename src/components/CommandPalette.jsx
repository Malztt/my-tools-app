import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, X, ArrowUpRight, CornerDownLeft } from 'lucide-react';
import { ALL_TOOLS } from '../tools/toolRegistry';

const CommandPalette = ({ open, onClose, onSelectTool }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_TOOLS;
    const terms = q.split(/\s+/).filter(Boolean);
    return ALL_TOOLS.filter((tool) => {
      const haystack = [
        tool.label,
        tool.description,
        tool.groupLabel || '',
        ...(tool.keywords || []),
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 10);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredTools.length > 0 ? (prev + 1) % filteredTools.length : 0
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredTools.length > 0
            ? (prev - 1 + filteredTools.length) % filteredTools.length
            : 0
        );
      } else if (e.key === 'Enter' && filteredTools[activeIndex]) {
        e.preventDefault();
        onSelectTool(filteredTools[activeIndex].id);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filteredTools, activeIndex, onClose, onSelectTool]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-index="${activeIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] sm:pt-[14vh] px-4 bg-black/50 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="ค้นหาเครื่องมือ"
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden flex flex-col max-h-[72vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Search Input */}
        <div className="p-4 border-b border-gray-100 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-gray-900">ค้นหาเครื่องมือ</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างค้นหา"
              className="p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <X size={17} />
            </button>
          </div>

          <div className="relative">
            <Search
              size={17}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="พิมพ์ชื่อเครื่องมือ หรือสิ่งที่อยากทำ (เช่น ย่อรูป, ลบพื้นหลัง, รวม pdf)..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border-2 border-indigo-400/70 focus:border-indigo-500 text-sm outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Live Count */}
        <div
          aria-live="polite"
          className="px-4 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between text-[11px] text-gray-500"
        >
          <span>พบ {filteredTools.length} เครื่องมือ</span>
          <span className="hidden sm:inline-flex items-center gap-2">
            <span>↑↓ เลือก</span>
            <span>•</span>
            <span className="inline-flex items-center gap-0.5">
              <CornerDownLeft size={11} /> เปิด
            </span>
            <span>•</span>
            <span>Esc ปิด</span>
          </span>
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto p-2 space-y-1 flex-1">
          {filteredTools.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <p className="text-sm font-semibold text-gray-700">ไม่พบเครื่องมือที่ตรงกับ &ldquo;{query}&rdquo;</p>
              <p className="text-xs text-gray-400">ลองใช้คำค้นสั้นๆ เช่น pdf, รูป, เบลอ, ocr, โฟลเดอร์</p>
            </div>
          ) : (
            filteredTools.map((tool, index) => {
              const Icon = tool.icon;
              const isSelected = index === activeIndex;

              return (
                <button
                  key={tool.id}
                  data-index={index}
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => {
                    onSelectTool(tool.id);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                    isSelected
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'hover:bg-gray-50 text-gray-800'
                  }`}
                >
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${tool.tileClass}`}>
                    <Icon size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold truncate">{tool.label}</span>
                      {tool.groupLabel && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-500 font-medium shrink-0">
                          {tool.groupLabel}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 truncate mt-0.5">{tool.description}</p>
                  </div>
                  <ArrowUpRight
                    size={15}
                    className={`shrink-0 transition-transform ${
                      isSelected ? 'text-indigo-600 translate-x-0.5 -translate-y-0.5' : 'text-gray-400'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
