import React, { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  Key,
  Eye,
  EyeOff,
  Check,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Zap,
  Sun,
  Moon,
  Keyboard,
  FolderOpen,
  HardDrive,
  Download,
  Loader2,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import { getCustomDownloadDir, setCustomDownloadDir } from '../downloadManager';
import {
  getAiCacheSummary,
  preloadAllBgAiModels,
  clearAllAiModelCaches,
} from './samEngine';
import { formatSize } from './formatUtils';

const SHORTCUTS = [
  { keys: 'Ctrl + K', desc: 'ค้นหาและเปิดเครื่องมือ' },
  { keys: 'Ctrl + B', desc: 'พับ/ขยายแถบด้านข้าง' },
  { keys: 'Ctrl + 0', desc: 'กลับหน้าหลัก' },
  { keys: 'Ctrl + 1–9', desc: 'สลับแท็บตามลำดับ' },
  { keys: 'Ctrl + Tab', desc: 'วนแท็บถัดไป (+Shift ย้อนกลับ)' },
  { keys: 'Ctrl + W', desc: 'ปิดแท็บปัจจุบัน' },
  { keys: 'Ctrl + Shift + T', desc: 'เปิดแท็บที่เพิ่งปิด' },
];

export default function SettingsPanel({
  geminiApiKey,
  onSaveGeminiApiKey,
  darkMode,
  onToggleDarkMode,
  prefs,
  onUpdatePrefs,
}) {
  const isDesktop = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
  const isTauriDesktop = typeof window !== 'undefined' && Boolean(window.electronAPI?.saveDownloadFile);

  // Gemini API Key
  const [inputKey, setInputKey] = useState(geminiApiKey || '');
  const [showKeyText, setShowKeyText] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const hasKey = Boolean(geminiApiKey && geminiApiKey.trim());

  // Desktop Global Snip Hotkey
  const [hotkey, setHotkey] = useState('');
  const [hotkeyInput, setHotkeyInput] = useState('');
  const [hotkeyMsg, setHotkeyMsg] = useState('');

  // Desktop Download Folder
  const [downloadDir, setDownloadDir] = useState(() => getCustomDownloadDir());
  const [defaultDir, setDefaultDir] = useState('');

  // AI Model Cache Manager
  const [cacheInfo, setCacheInfo] = useState({
    supported: true,
    totalBytes: 0,
    fileCount: 0,
    details: [],
    isCached: false,
  });
  const [loadingCache, setLoadingCache] = useState(false);
  const [preloadingAi, setPreloadingAi] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState({ percent: 0, text: '' });
  const [cacheMsg, setCacheMsg] = useState('');

  const refreshCacheInfo = useCallback(async () => {
    setLoadingCache(true);
    try {
      const summary = await getAiCacheSummary();
      setCacheInfo(summary);
    } finally {
      setLoadingCache(false);
    }
  }, []);

  useEffect(() => {
    setInputKey(geminiApiKey || '');
  }, [geminiApiKey]);

  useEffect(() => {
    refreshCacheInfo();
    if (isDesktop && window.electronAPI?.getHotkey) {
      window.electronAPI
        .getHotkey()
        .then((hk) => {
          if (hk) {
            setHotkey(hk);
            setHotkeyInput(hk);
          }
        })
        .catch(() => {});
    }
    if (isTauriDesktop && window.electronAPI?.getDownloadDir) {
      window.electronAPI
        .getDownloadDir()
        .then((dir) => {
          if (dir) setDefaultDir(dir);
        })
        .catch(() => {});
    }
  }, [isDesktop, isTauriDesktop, refreshCacheInfo]);

  const handleSaveKey = (e) => {
    e.preventDefault();
    onSaveGeminiApiKey(inputKey.trim());
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleClearKey = () => {
    setInputKey('');
    onSaveGeminiApiKey('');
    setSavedNotice(false);
  };

  const handleSaveHotkey = async (e) => {
    e.preventDefault();
    if (!hotkeyInput.trim() || !window.electronAPI?.setHotkey) return;
    setHotkeyMsg('');
    try {
      const res = await window.electronAPI.setHotkey(hotkeyInput.trim());
      if (res?.success) {
        setHotkey(hotkeyInput.trim());
        setHotkeyMsg('บันทึกคีย์ลัดแคปหน้าจอเรียบร้อย');
      } else {
        setHotkeyMsg(res?.error || 'ตั้งคีย์ลัดไม่สำเร็จ (ลองรูปแบบเช่น Alt+Shift+S)');
      }
    } catch (err) {
      setHotkeyMsg(err?.message || 'ตั้งคีย์ลัดไม่สำเร็จ');
    }
  };

  const handleChooseDownloadDir = async () => {
    if (!window.electronAPI?.chooseDownloadDir) return;
    try {
      const res = await window.electronAPI.chooseDownloadDir();
      if (res?.success && res.dirPath) {
        setCustomDownloadDir(res.dirPath);
        setDownloadDir(res.dirPath);
      }
    } catch {
      // ignore
    }
  };

  const handleResetDownloadDir = () => {
    setCustomDownloadDir('');
    setDownloadDir('');
  };

  const handlePreloadAiModels = async () => {
    if (preloadingAi) return;
    setPreloadingAi(true);
    setCacheMsg('');
    setPreloadProgress({ percent: 2, text: 'กำลังเริ่มดาวน์โหลดโมเดล AI เก็บลงแคชเครื่อง...' });
    try {
      await preloadAllBgAiModels((p) => {
        setPreloadProgress({ percent: p.percent || 0, text: p.text || '' });
      });
      await refreshCacheInfo();
      setCacheMsg('โหลดและเก็บโมเดล AI ลงแคชเรียบร้อย พร้อมใช้งานออฟไลน์ 100%');
    } catch (err) {
      setCacheMsg(`ดาวน์โหลดไม่สำเร็จ: ${err?.message || 'กรุณาตรวจสอบอินเทอร์เน็ต'}`);
    } finally {
      setPreloadingAi(false);
    }
  };

  const handleClearAiCache = async () => {
    if (preloadingAi) return;
    setCacheMsg('');
    await clearAllAiModelCaches();
    await refreshCacheInfo();
    setCacheMsg('ล้างแคชโมเดล AI ทั้งหมดเรียบร้อยแล้ว');
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-8 animate-fade-in">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-2.5">
          <Settings className="text-indigo-600" size={26} />
          <span>ตั้งค่า</span>
        </h2>
      </div>

      {/* 1. Gemini API Key Card */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Key size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">Gemini API Key</h3>
              <p className="text-xs text-gray-500">gemini-2.5-flash สำหรับ OCR</p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              hasKey
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            {hasKey ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
            <span>{hasKey ? 'ตั้งค่าแล้ว (พร้อมใช้งาน)' : 'ยังไม่มี API Key'}</span>
          </span>
        </div>

        <form onSubmit={handleSaveKey} className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-gray-700">กรอก Gemini API Key</label>
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-indigo-600 hover:underline flex items-center gap-1 font-medium"
            >
              <span>ขอรับฟรีที่ Google AI Studio</span>
              <ExternalLink size={12} />
            </a>
          </div>

          <div className="relative">
            <input
              type={showKeyText ? 'text' : 'password'}
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="วาง Gemini API Key ของคุณที่นี่ (AIzaSy...)"
              className="w-full pl-4 pr-11 py-2.5 text-sm rounded-xl border border-gray-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none font-mono"
            />
            <button
              type="button"
              onClick={() => setShowKeyText((v) => !v)}
              title={showKeyText ? 'ซ่อน Key' : 'แสดง Key'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              {showKeyText ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-all flex items-center gap-1.5"
            >
              {savedNotice ? <Check size={15} /> : <Key size={15} />}
              <span>{savedNotice ? 'บันทึกเรียบร้อยแล้ว' : 'บันทึก API Key'}</span>
            </button>

            {hasKey && (
              <button
                type="button"
                onClick={handleClearKey}
                className="px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold transition-all flex items-center gap-1.5"
              >
                <Trash2 size={14} />
                <span>ลบ Key ออก</span>
              </button>
            )}
          </div>
        </form>

        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-600">
          <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
          <span>
            บันทึกไว้เฉพาะในเครื่อง (<code className="font-mono">localStorage</code>)
          </span>
        </div>

        <div className="pt-2 border-t border-gray-100 space-y-2">
          <p className="text-xs font-semibold text-gray-700">เครื่องมือที่ใช้ Gemini API Key นี้:</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-gray-50 border border-gray-200 text-xs">
              <Zap size={15} className="text-indigo-600 shrink-0" />
              <span className="font-medium text-gray-800">ดึงข้อความ OCR</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Appearance & Instant Launch Preferences */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-violet flex items-center justify-center shrink-0">
            <Sparkles size={20} />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900">หน้าตาและการเปิดแอป</h3>
          </div>
        </div>

        <div className="divide-y divide-gray-100">
          {/* Dark Mode */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div className="text-sm font-semibold text-gray-800">ธีมสี</div>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="px-3.5 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-semibold text-gray-700 flex items-center gap-2 shrink-0"
            >
              {darkMode ? <Sun size={15} className="text-amber-400" /> : <Moon size={15} className="text-indigo-600" />}
              <span>{darkMode ? 'โหมดสว่าง' : 'โหมดมืด'}</span>
            </button>
          </div>

          {/* SteelDoorIntro Toggle */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-gray-800">แอนิเมชันเปิดประตูตอนเข้าแอป</div>
              <div className="text-xs text-gray-500">ปิดไว้เพื่อเข้าหน้าหลักทันที</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(prefs?.showIntro)}
              onClick={() => onUpdatePrefs?.({ showIntro: !prefs?.showIntro })}
              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                prefs?.showIntro ? 'bg-indigo-600' : 'bg-gray-300'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow transform transition-transform ${
                  prefs?.showIntro ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Mascot Toggle */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div className="text-sm font-semibold text-gray-800">มาสคอตมุมขวาล่าง</div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(prefs?.showMascot)}
              onClick={() => onUpdatePrefs?.({ showMascot: !prefs?.showMascot })}
              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                prefs?.showMascot ? 'bg-indigo-600' : 'bg-gray-300'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow transform transition-transform ${
                  prefs?.showMascot ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Sidebar Collapse Toggle */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-gray-800">พับแถบด้านข้างเป็นไอคอน</div>
              <div className="text-xs text-gray-500">
                สลับด้วย <code className="font-mono">Ctrl+B</code>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(prefs?.sidebarCollapsed)}
              onClick={() => onUpdatePrefs?.({ sidebarCollapsed: !prefs?.sidebarCollapsed })}
              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                prefs?.sidebarCollapsed ? 'bg-indigo-600' : 'bg-gray-300'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow transform transition-transform ${
                  prefs?.sidebarCollapsed ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* 3. Offline AI Model Cache Manager */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl tool-tile-sky flex items-center justify-center shrink-0">
              <HardDrive size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">แคชโมเดล AI</h3>
              <p className="text-xs text-gray-500">ISNet / SlimSAM (เก็บในเครื่อง)</p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-mono font-semibold bg-gray-100 text-gray-700">
            {loadingCache ? 'กำลังคำนวณ...' : `${formatSize(cacheInfo.totalBytes)} • ${cacheInfo.fileCount} ไฟล์`}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-600 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-gray-700">PDF Engine (pdf.worker)</span>
            <span className="text-emerald-600 font-semibold flex items-center gap-1">
              <CheckCircle2 size={13} /> ฝังในโปรแกรม (ออฟไลน์ 100% ทันที)
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-gray-700">AI ลบพื้นหลัง (ISNet + SlimSAM)</span>
            <span
              className={`font-semibold flex items-center gap-1 ${
                cacheInfo.isCached ? 'text-emerald-600' : 'text-amber-600'
              }`}
            >
              {cacheInfo.isCached ? (
                <>
                  <CheckCircle2 size={13} /> เก็บในแคชแล้ว
                </>
              ) : (
                <>
                  <AlertCircle size={13} /> โหลดอัตโนมัติเมื่อใช้งานครั้งแรก
                </>
              )}
            </span>
          </div>
        </div>

        {preloadingAi && (
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-indigo-800">
              <span>{preloadProgress.text || 'กำลังดาวน์โหลด...'}</span>
              <span className="font-mono">{preloadProgress.percent}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-indigo-100 overflow-hidden">
              <div
                className="h-full bg-indigo-600 rounded-full transition-all duration-200"
                style={{ width: `${Math.max(4, preloadProgress.percent)}%` }}
              />
            </div>
          </div>
        )}

        {cacheMsg && (
          <p className="text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-3 py-2">
            {cacheMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={preloadingAi}
            onClick={handlePreloadAiModels}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
          >
            {preloadingAi ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>{preloadingAi ? 'กำลังโหลดเก็บลงแคช...' : 'โหลดโมเดล AI เก็บล่วงหน้า (Offline)'}</span>
          </button>

          {cacheInfo.fileCount > 0 && (
            <button
              type="button"
              disabled={preloadingAi}
              onClick={handleClearAiCache}
              className="px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 text-xs font-semibold flex items-center gap-1.5 transition-all"
            >
              <Trash2 size={14} />
              <span>ล้างแคชทั้งหมด</span>
            </button>
          )}
        </div>
      </section>

      {/* 4. Desktop Download Folder (Tauri) */}
      {isTauriDesktop && (
        <section className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl tool-tile-orange flex items-center justify-center shrink-0">
              <FolderOpen size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">โฟลเดอร์ดาวน์โหลด</h3>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 font-mono text-xs text-gray-700 break-all">
            {downloadDir || defaultDir || 'โฟลเดอร์ Downloads ของระบบ (ค่าเริ่มต้น)'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleChooseDownloadDir}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <FolderOpen size={14} />
              <span>เปลี่ยนโฟลเดอร์ปลายทาง</span>
            </button>
            {downloadDir && (
              <button
                type="button"
                onClick={handleResetDownloadDir}
                className="px-4 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <RotateCcw size={13} />
                <span>ใช้ค่าเริ่มต้นของระบบ</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* 5. Keyboard Shortcuts & Desktop Global Hotkey */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl tool-tile-slate flex items-center justify-center shrink-0">
            <Keyboard size={20} />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900">คีย์ลัด</h3>
          </div>
        </div>

        {isDesktop && (
          <form onSubmit={handleSaveHotkey} className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 space-y-2.5">
            <div className="text-xs font-bold text-gray-700">
              คีย์ลัดแคปหน้าจอ OCR ทั่วระบบ (Global Hotkey)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={hotkeyInput}
                onChange={(e) => setHotkeyInput(e.target.value)}
                placeholder="เช่น Alt+Shift+S"
                className="flex-1 min-w-[180px] px-3 py-2 text-xs font-mono rounded-lg border border-gray-200 bg-white outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                บันทึกคีย์ลัด
              </button>
            </div>
            {hotkey && (
              <div className="text-[11px] text-gray-500">
                คีย์ลัดปัจจุบัน: <code className="font-mono font-semibold text-gray-800">{hotkey}</code>
              </div>
            )}
            {hotkeyMsg && <div className="text-xs font-medium text-indigo-700">{hotkeyMsg}</div>}
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SHORTCUTS.map((s) => (
            <div
              key={s.keys}
              className="p-2.5 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-between gap-2 text-xs"
            >
              <span className="text-gray-600">{s.desc}</span>
              <kbd className="px-2 py-0.5 rounded-md bg-white border border-gray-200 font-mono text-[11px] font-semibold text-gray-800 shrink-0">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
