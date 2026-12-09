import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  ArrowUpRight,
  Clock,
  Sparkles,
  Upload,
  FileText,
  FileImage,
  FileSpreadsheet,
  File as FileIcon,
  X,
} from 'lucide-react';
import {
  TOOL_GROUPS,
  ALL_TOOLS,
  QUICK_ACTIONS,
} from '../tools/toolRegistry';

const formatFileSize = (bytes) => {
  if (!bytes) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

const detectFileCategory = (files) => {
  if (!files || files.length === 0) return null;
  const first = files[0];
  const name = (first.name || '').toLowerCase();
  const type = (first.type || '').toLowerCase();

  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/.test(name)) return 'image';
  if (
    type.includes('spreadsheet') ||
    type.includes('excel') ||
    type === 'text/csv' ||
    /\.(xlsx|xls|csv)$/.test(name)
  ) {
    return 'spreadsheet';
  }
  return 'other';
};

const SUGGESTED_TOOLS_BY_TYPE = {
  pdf: [
    'pdf_text_editor',
    'pdf_signer',
    'pdf_ai_summary',
    'pdf_merge',
    'compress_pdf',
    'pdf_split',
    'pdf_organize',
    'pdf_watermark',
    'pdf_searchable',
    'pdf_protect',
    'pdf_conv',
    'privacy_blur',
  ],
  image: [
    'compress_img',
    'image_stitcher',
    'bg_remover',
    'ocr',
    'privacy_blur',
    'pdf_conv',
  ],
  spreadsheet: ['xls_conv', 'bulk_folders'],
  other: ['text_diff', 'bulk_rename', 'duplicate_finder'],
};

const CATEGORY_META = {
  pdf: { label: 'ไฟล์ PDF', icon: FileText, tileClass: 'tool-tile-rose' },
  image: { label: 'รูปภาพ', icon: FileImage, tileClass: 'tool-tile-sage' },
  spreadsheet: { label: 'ไฟล์ตาราง Excel / CSV', icon: FileSpreadsheet, tileClass: 'tool-tile-sage' },
  other: { label: 'ไฟล์ทั่วไป', icon: FileIcon, tileClass: 'tool-tile-orange' },
};

const HomeHub = ({ onSelectTool, onOpenToolWithFiles, onOpenSearch, recentToolIds = [] }) => {
  // Universal Dropzone state
  const [droppedFiles, setDroppedFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const fileInputRef = useRef(null);

  const fileCategory = useMemo(() => detectFileCategory(droppedFiles), [droppedFiles]);

  const suggestedTools = useMemo(() => {
    if (!fileCategory) return [];
    const ids = SUGGESTED_TOOLS_BY_TYPE[fileCategory] || [];
    return ids.map((id) => ALL_TOOLS.find((t) => t.id === id)).filter(Boolean);
  }, [fileCategory]);

  // Generate thumbnail preview if first dropped file is an image
  useEffect(() => {
    if (fileCategory === 'image' && droppedFiles[0]) {
      const url = URL.createObjectURL(droppedFiles[0]);
      setImagePreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setImagePreviewUrl(null);
  }, [fileCategory, droppedFiles]);

  // Support Ctrl+V paste directly on Home page
  useEffect(() => {
    const onPaste = (e) => {
      const target = e.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const f = items[i].getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        setDroppedFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const handleIncomingFiles = (fileList) => {
    const arr = Array.from(fileList || []);
    if (arr.length > 0) {
      setDroppedFiles(arr);
    }
  };

  const handleLaunchWithFiles = (toolId) => {
    if (onOpenToolWithFiles && droppedFiles.length > 0) {
      onOpenToolWithFiles(toolId, droppedFiles);
    } else {
      onSelectTool(toolId);
    }
  };

  const recentTools = recentToolIds
    .map((id) => ALL_TOOLS.find((t) => t.id === id))
    .filter((t) => t && t.id !== 'downloads' && t.id !== 'api_keys')
    .slice(0, 4);

  const totalDroppedSize = droppedFiles.reduce((sum, f) => sum + (f.size || 0), 0);
  const catMeta = fileCategory ? CATEGORY_META[fileCategory] : null;
  const CatIcon = catMeta?.icon || FileIcon;

  return (
    <div className="space-y-8 pb-8 animate-fade-in">
      {/* 2-Column Hero Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Headline + CTAs */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-7 sm:p-8 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold">
              <Sparkles size={13} />
              <span>รวม {TOOL_GROUPS.reduce((sum, g) => sum + g.items.length, 0)} เครื่องมือพร้อมใช้งาน</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-gray-900 leading-[1.18]">
              เครื่องมือทำงานประจำวัน.
              <span className="block text-indigo-600 mt-1">ครบจบในที่เดียว.</span>
            </h1>

            <p className="text-sm sm:text-base text-gray-600 max-w-lg leading-relaxed">
              จัดการไฟล์ PDF, แต่งและย่อขนาดรูปภาพ, ดึงข้อความ OCR, ลบพื้นหลัง และจัดการโฟลเดอร์เป็นชุดได้ทันทีแบบไม่ต้องสลับหลายโปรแกรม
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-6">
            <button
              type="button"
              onClick={onOpenSearch}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-all flex items-center gap-2.5 shadow-sm"
            >
              <Search size={15} />
              <span>ค้นหาเครื่องมือ</span>
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold text-indigo-100 bg-indigo-500/70 rounded border border-indigo-400/50">
                Ctrl K
              </kbd>
            </button>
          </div>
        </div>

        {/* Right: Quick Actions Card */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                งานที่ใช้บ่อย (Quick Actions)
              </h2>
            </div>

            <div className="space-y-1.5">
              {QUICK_ACTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTool(item.id)}
                    className="group w-full flex items-center gap-3.5 p-2.5 rounded-xl border border-transparent hover:border-gray-200 hover:bg-gray-50 text-left transition-all"
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.tileClass}`}>
                      <Icon size={19} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-gray-900 truncate group-hover:text-indigo-600 transition-colors">
                        {item.actionTitle}
                      </div>
                      <div className="text-xs text-gray-500 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                    <ArrowUpRight
                      size={16}
                      className="text-gray-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Universal File Dropzone */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={(e) => {
            handleIncomingFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />

        {droppedFiles.length === 0 ? (
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleIncomingFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-7 sm:p-9 text-center cursor-pointer transition-all ${
              isDragging
                ? 'border-indigo-500 bg-indigo-50/60 scale-[1.005]'
                : 'border-gray-300 bg-gray-50/50 hover:border-indigo-400 hover:bg-indigo-50/30'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl tool-tile-violet mx-auto flex items-center justify-center mb-3">
              <Upload size={22} />
            </div>
            <h2 className="text-base font-bold text-gray-900">
              ลากไฟล์มาวางที่นี่ เพื่อเริ่มทำงานทันที
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              รองรับ PDF, รูปภาพ (JPG, PNG, WEBP), Excel/CSV หรือกด <kbd className="px-1.5 py-0.5 rounded bg-white border border-gray-200 font-mono text-[10px]">Ctrl+V</kbd> เพื่อวางรูปจากคลิปบอร์ด
            </p>
            <div className="mt-4">
              <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors">
                <Upload size={14} />
                <span>เลือกไฟล์จากเครื่อง</span>
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-4 animate-fade-in">
            {/* Dropped File Summary Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-gray-50 border border-gray-200">
              <div className="flex items-center gap-3 min-w-0">
                {imagePreviewUrl ? (
                  <img
                    src={imagePreviewUrl}
                    alt={droppedFiles[0].name}
                    className="w-11 h-11 rounded-lg object-cover border border-gray-200 shrink-0"
                  />
                ) : (
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${catMeta?.tileClass || 'tool-tile-slate'}`}>
                    <CatIcon size={20} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-gray-900 truncate max-w-[260px] sm:max-w-md">
                      {droppedFiles.length === 1
                        ? droppedFiles[0].name
                        : `${droppedFiles[0].name} และอีก ${droppedFiles.length - 1} ไฟล์`}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-semibold shrink-0">
                      {catMeta?.label}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {droppedFiles.length} ไฟล์ • {formatFileSize(totalDroppedSize)} — เลือกเครื่องมือด้านล่างเพื่อส่งไฟล์เข้าไปทำต่อทันที
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-xs font-semibold text-gray-700 transition-colors"
                >
                  เปลี่ยนไฟล์
                </button>
                <button
                  type="button"
                  onClick={() => setDroppedFiles([])}
                  title="ล้างไฟล์"
                  className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-gray-500 transition-colors"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Suggested Tools Grid */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-gray-600 px-0.5">
                เครื่องมือที่แนะนำสำหรับไฟล์นี้:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {suggestedTools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => handleLaunchWithFiles(tool.id)}
                      className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-left transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${tool.tileClass}`}>
                          <Icon size={17} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-gray-900 truncate group-hover:text-indigo-600 transition-colors">
                            {tool.label}
                          </div>
                          <div className="text-[11px] text-gray-500 truncate">
                            {tool.description}
                          </div>
                        </div>
                      </div>
                      <ArrowUpRight
                        size={15}
                        className="text-gray-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0 transition-all"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Recently Used Tools (if any) */}
      {recentTools.length > 0 && (
        <section className="space-y-3.5">
          <div className="flex items-center gap-2 px-0.5">
            <Clock size={15} className="text-gray-400" />
            <h2 className="text-sm font-bold text-gray-800">ใช้งานล่าสุด</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {recentTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTool(tool.id)}
                  className="group bg-white rounded-xl border border-gray-200 hover:border-indigo-300 p-3.5 text-left transition-all flex items-center gap-3"
                >
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${tool.tileClass}`}>
                    <Icon size={17} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-gray-900 truncate group-hover:text-indigo-600 transition-colors">
                      {tool.label}
                    </div>
                    <div className="text-[11px] text-gray-400 truncate">{tool.groupLabel}</div>
                  </div>
                  <ArrowUpRight
                    size={15}
                    className="text-gray-400 group-hover:text-indigo-600 shrink-0 transition-colors"
                  />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

export default HomeHub;
