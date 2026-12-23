import React, { useState, useEffect, useRef, useMemo, useCallback, Suspense, lazy } from 'react';
import {
  Menu,
  X,
  Search,
  ExternalLink,
  ChevronDown,
  Sun,
  Moon,
  RefreshCw,
  FolderOpen,
  ArrowRight,
  History,
  CheckCircle2,
  Home,
  Settings,
  Download,
  Loader2,
  Pin,
  PanelLeftOpen,
  PanelLeftClose,
} from 'lucide-react';
import {
  setCurrentDownloadSource,
  subscribeDownloads,
  initGlobalDownloadInterceptor,
} from './downloadManager';
import SteelDoorIntro from './components/SteelDoorIntro';
import HomeHub from './components/HomeHub';
import CommandPalette from './components/CommandPalette';
import TabBar from './components/TabBar';
import ToolErrorBoundary from './components/ToolErrorBoundary';
import { TOOL_GROUPS, ALL_TOOLS } from './tools/toolRegistry';
import { formatSize } from './tools/formatUtils';
import {
  loadPrefs,
  savePrefs,
  loadTabSession,
  saveTabSession,
} from './tools/settingsStore';

// Lazy-loaded tools (code-split so initial launch loads in <200ms)
const ImageStudio = lazy(() => import('./tools/ImageStudio'));
const PdfOptimizer = lazy(() => import('./tools/PdfOptimizer'));
const QRCodeGenerator = lazy(() => import('./tools/QRCodeGenerator'));
const GeminiOCR = lazy(() => import('./tools/GeminiOCR'));
const PdfConverter = lazy(() => import('./tools/PdfConverter'));
const ExcelConverter = lazy(() => import('./tools/ExcelConverter'));
const PdfMerger = lazy(() => import('./tools/PdfMerger'));
const PdfSplitter = lazy(() => import('./tools/PdfSplitter'));
const PdfOrganizer = lazy(() => import('./tools/PdfOrganizer'));
const PdfProtect = lazy(() => import('./tools/PdfProtect'));
const PdfSearchable = lazy(() => import('./tools/PdfSearchable'));
const PdfTextEditor = lazy(() => import('./tools/PdfTextEditor'));
const PdfSigner = lazy(() => import('./tools/PdfSigner'));
const BackgroundRemover = lazy(() => import('./tools/BackgroundRemover'));
const ImageStitcherA4 = lazy(() => import('./tools/ImageStitcherA4'));
const PrivacyBlur = lazy(() => import('./tools/PrivacyBlur'));
const TextDiff = lazy(() => import('./tools/TextDiff'));
const BulkRenamer = lazy(() => import('./tools/BulkRenamer'));
const BulkFolderCreator = lazy(() => import('./tools/BulkFolderCreator'));
const DuplicateFinder = lazy(() => import('./tools/DuplicateFinder'));
const DownloadHistory = lazy(() => import('./tools/DownloadHistory'));
const SettingsPanel = lazy(() => import('./tools/SettingsPanel'));

const VALID_TOOL_IDS = ALL_TOOLS.map((t) => t.id);

const ToolLoadingFallback = ({ label }) => (
  <div className="min-h-[340px] flex flex-col items-center justify-center gap-3 text-gray-400 animate-fade-in">
    <Loader2 size={28} className="animate-spin text-indigo-500" />
    <p className="text-xs font-medium text-gray-500">
      กำลังเปิดเครื่องมือ {label ? `"${label}"` : ''}...
    </p>
  </div>
);

const App = () => {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
  const isTauriDesktop = typeof window !== 'undefined' && Boolean(window.electronAPI?.saveDownloadFile);

  const toolsById = useMemo(() => {
    const map = new Map();
    ALL_TOOLS.forEach((t) => map.set(t.id, t));
    return map;
  }, []);

  // Power-User Preferences (Instant Launch, Mascot, Collapsible Sidebar)
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const updatePrefs = useCallback((patch) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  // Multi-Tab Keep-Alive Workspace State (persisted across launches)
  const initialSession = useMemo(() => loadTabSession(VALID_TOOL_IDS), []);
  const [openTabs, setOpenTabs] = useState(initialSession.openTabs);
  const [pinnedTabs, setPinnedTabs] = useState(initialSession.pinnedTabs);
  const [activeTab, setActiveTab] = useState(initialSession.activeTab);
  const [closedTabs, setClosedTabs] = useState([]); // Stack for Ctrl+Shift+T
  const [tabResetEpochs, setTabResetEpochs] = useState({}); // { [toolId]: number }

  const [sidebarOpen, setSidebarOpen] = useState(false); // mobile drawer
  const [commandOpen, setCommandOpen] = useState(false);
  const [pendingSnip, setPendingSnip] = useState(null);
  const [pendingDrop, setPendingDrop] = useState(null); // { toolId, files }
  const tabContainersRef = useRef({});
  const mainScrollRef = useRef(null);

  const [recentToolIds, setRecentToolIds] = useState(() => {
    try {
      const saved = localStorage.getItem('worktools_recent_tools');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Persist tab workspace whenever open/pinned/active changes
  useEffect(() => {
    saveTabSession({ openTabs, pinnedTabs, activeTab });
  }, [openTabs, pinnedTabs, activeTab]);

  // --- Tab Workspace Operations ---
  const openOrFocusTab = useCallback((tabId) => {
    if (tabId === 'home') {
      setActiveTab('home');
      return;
    }
    if (!toolsById.has(tabId)) return;
    setOpenTabs((prev) => (prev.includes(tabId) ? prev : [...prev, tabId]));
    setActiveTab(tabId);
  }, [toolsById]);

  const closeTab = useCallback(
    (tabId) => {
      if (tabId === 'home') return;
      if (pinnedTabs.includes(tabId)) return; // Pinned tabs are protected from accidental close

      setOpenTabs((prev) => {
        const idx = prev.indexOf(tabId);
        if (idx === -1) return prev;
        const next = prev.filter((id) => id !== tabId);

        setActiveTab((curr) => {
          if (curr !== tabId) return curr;
          if (next.length === 0) return 'home';
          return next[Math.min(idx, next.length - 1)];
        });
        return next;
      });

      setClosedTabs((prev) => [tabId, ...prev.filter((id) => id !== tabId)].slice(0, 15));
    },
    [pinnedTabs]
  );

  const reopenClosedTab = useCallback(() => {
    setClosedTabs((prev) => {
      if (prev.length === 0) return prev;
      const [latest, ...rest] = prev;
      if (toolsById.has(latest)) {
        setOpenTabs((curr) => (curr.includes(latest) ? curr : [...curr, latest]));
        setActiveTab(latest);
      }
      return rest;
    });
  }, [toolsById]);

  const togglePinTab = useCallback((tabId) => {
    if (tabId === 'home') return;
    setPinnedTabs((prevPinned) => {
      const willPin = !prevPinned.includes(tabId);
      const nextPinned = willPin
        ? [...prevPinned, tabId]
        : prevPinned.filter((id) => id !== tabId);

      // Re-order openTabs so pinned tabs always stay grouped on the left
      setOpenTabs((prevOpen) => {
        const present = prevOpen.includes(tabId) ? prevOpen : [...prevOpen, tabId];
        const pinnedOrder = nextPinned.filter((id) => present.includes(id));
        const unpinnedOrder = present.filter((id) => !nextPinned.includes(id));
        return [...pinnedOrder, ...unpinnedOrder];
      });

      return nextPinned;
    });
  }, []);

  const resetTab = useCallback((tabId) => {
    setTabResetEpochs((prev) => ({ ...prev, [tabId]: (prev[tabId] || 0) + 1 }));
  }, []);

  const closeOtherTabs = useCallback(
    (keepTabId) => {
      setOpenTabs((prev) => {
        const removed = prev.filter((id) => id !== keepTabId && !pinnedTabs.includes(id));
        if (removed.length > 0) {
          setClosedTabs((old) => [...removed, ...old.filter((id) => !removed.includes(id))].slice(0, 15));
        }
        return prev.filter((id) => id === keepTabId || pinnedTabs.includes(id));
      });
      setActiveTab(keepTabId);
    },
    [pinnedTabs]
  );

  const closeAllTabs = useCallback(() => {
    setOpenTabs((prev) => {
      const removed = prev.filter((id) => !pinnedTabs.includes(id));
      if (removed.length > 0) {
        setClosedTabs((old) => [...removed, ...old.filter((id) => !removed.includes(id))].slice(0, 15));
      }
      const remaining = prev.filter((id) => pinnedTabs.includes(id));
      setActiveTab((curr) => (remaining.includes(curr) ? curr : 'home'));
      return remaining;
    });
  }, [pinnedTabs]);

  // --- Power-User Global Keyboard Shortcuts ---
  useEffect(() => {
    const onKeyDown = (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();

      // Ctrl/Cmd + K -> Command Palette
      if (key === 'k' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }

      // Ctrl/Cmd + B -> Collapse / Expand Sidebar
      if (key === 'b' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed });
        return;
      }

      // Ctrl/Cmd + 0 -> Jump to Home Hub
      if (key === '0' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setActiveTab('home');
        return;
      }

      // Ctrl/Cmd + 1..9 -> Switch to tab by position
      if (/^[1-9]$/.test(key) && !e.shiftKey && !e.altKey) {
        const idx = parseInt(key, 10) - 1;
        if (openTabs.length > 0) {
          e.preventDefault();
          const targetIdx = key === '9' ? openTabs.length - 1 : idx;
          if (openTabs[targetIdx]) {
            setActiveTab(openTabs[targetIdx]);
          }
        }
        return;
      }

      // Ctrl + Tab / Ctrl + Shift + Tab -> Cycle open tabs + Home
      if (e.key === 'Tab' && e.ctrlKey) {
        const cycle = ['home', ...openTabs];
        if (cycle.length > 1) {
          e.preventDefault();
          const currIdx = Math.max(0, cycle.indexOf(activeTab));
          const delta = e.shiftKey ? -1 : 1;
          const nextIdx = (currIdx + delta + cycle.length) % cycle.length;
          setActiveTab(cycle[nextIdx]);
        }
        return;
      }

      // Ctrl/Cmd + Shift + T -> Reopen last closed tab
      if (key === 't' && e.shiftKey && !e.altKey) {
        if (closedTabs.length > 0) {
          e.preventDefault();
          reopenClosedTab();
        }
        return;
      }

      // Ctrl/Cmd + W -> Close current WorkTools tab immediately (if not home and not pinned)
      if (key === 'w' && !e.shiftKey && !e.altKey) {
        if (activeTab !== 'home' && openTabs.includes(activeTab)) {
          e.preventDefault();
          closeTab(activeTab);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    openTabs,
    closedTabs,
    prefs.sidebarCollapsed,
    updatePrefs,
    closeTab,
    reopenClosedTab,
  ]);

  // Route files dropped on Home Universal Dropzone into target tool's file input (with retry while lazy chunk mounts)
  useEffect(() => {
    if (!pendingDrop || activeTab !== pendingDrop.toolId) return;
    if (pendingDrop.toolId === 'compress_img') return; // handled directly via ImageStudio props

    let attempts = 0;
    let cancelled = false;

    const tryAssign = () => {
      if (cancelled) return;
      const container = tabContainersRef.current[pendingDrop.toolId];
      const inputs = container ? Array.from(container.querySelectorAll('input[type="file"]')) : [];

      if (inputs.length === 0) {
        attempts += 1;
        if (attempts < 20) {
          setTimeout(tryAssign, 80);
        } else {
          setPendingDrop(null);
        }
        return;
      }

      const firstFile = pendingDrop.files[0];
      const isPdf =
        firstFile?.type === 'application/pdf' || firstFile?.name?.toLowerCase().endsWith('.pdf');
      const targetInput =
        inputs.find((inp) => {
          const acc = (inp.getAttribute('accept') || '').toLowerCase();
          if (!acc) return true;
          if (isPdf) return acc.includes('pdf');
          if (firstFile?.type?.startsWith('image/')) return acc.includes('image');
          return true;
        }) || inputs[0];

      try {
        const dt = new DataTransfer();
        const filesToAssign = targetInput.multiple ? pendingDrop.files : [pendingDrop.files[0]];
        filesToAssign.forEach((f) => dt.items.add(f));
        targetInput.files = dt.files;
        targetInput.dispatchEvent(new Event('change', { bubbles: true }));
      } catch {
        // ignore DataTransfer errors
      } finally {
        setPendingDrop(null);
      }
    };

    const timer = setTimeout(tryAssign, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pendingDrop, activeTab]);

  // Centralized Gemini API Key
  const [geminiApiKey, setGeminiApiKey] = useState(() => {
    let key = localStorage.getItem('gemini_api_key');
    if (key === 'AIzaSyCtlgXxgZtDw3nC8j5k61ym2xknOg8Veyk') {
      localStorage.removeItem('gemini_api_key');
      key = null;
    }
    return key || import.meta.env.VITE_GEMINI_API_KEY || '';
  });

  const handleSaveGeminiApiKey = useCallback((newKey) => {
    const trimmed = String(newKey || '').trim();
    setGeminiApiKey(trimmed);
    if (trimmed) {
      localStorage.setItem('gemini_api_key', trimmed);
    } else {
      localStorage.removeItem('gemini_api_key');
    }
  }, []);

  // Download Toast, Unread Counter & Mascot Cycle
  const [downloadToast, setDownloadToast] = useState(null);
  const [unreadDownloads, setUnreadDownloads] = useState(0);
  const [mascotIdx, setMascotIdx] = useState(0);
  const mascotFrames = ['./mascot1.gif', './mascot2.gif', './mascot3.gif'];
  const toastTimerRef = useRef(null);

  useEffect(() => {
    if (!prefs.showMascot) return;
    const interval = setInterval(() => {
      setMascotIdx((prev) => (prev + 1) % 3);
    }, 20000);
    return () => clearInterval(interval);
  }, [prefs.showMascot]);

  // Dark / Light Mode
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('worktools_theme') === 'dark');

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('worktools_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('worktools_theme', 'light');
    }
  }, [darkMode]);

  // Auto-Update State (Portable & Desktop)
  const [appVersion, setAppVersion] = useState('2.0.0');
  const [updateInfo, setUpdateInfo] = useState(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingProgress, setUpdatingProgress] = useState(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState('');

  const isNewerVersion = (latest, current) => {
    const parse = (v) =>
      String(v || '')
        .trim()
        .replace(/^v/i, '')
        .split('.')
        .map((n) => parseInt(n, 10) || 0);
    const a = parse(latest);
    const b = parse(current);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const va = a[i] || 0;
      const vb = b[i] || 0;
      if (va > vb) return true;
      if (va < vb) return false;
    }
    return false;
  };

  const handleCheckUpdate = async (silent = false, overrideCurrentVer = null) => {
    if (!silent) {
      setCheckingUpdate(true);
      setUpdateStatusMsg('');
    }
    const maybeOpenPrompt = (info) => {
      if (!info?.hasUpdate) return;
      if (!silent) {
        setShowUpdateModal(true);
        return;
      }
      try {
        const skippedVer = localStorage.getItem('worktools_skipped_update_version');
        if (skippedVer && skippedVer === String(info.latestVersion || '')) return;
      } catch {
        // ignore
      }
      setShowUpdateModal(true);
    };

    try {
      let currentVer = overrideCurrentVer || appVersion;
      if (isElectron && window.electronAPI?.checkForUpdates) {
        const res = await window.electronAPI.checkForUpdates();
        if (res?.currentVersion) {
          currentVer = res.currentVersion;
          setAppVersion(res.currentVersion);
        }
        if (res?.success) {
          if (res.hasUpdate) {
            setUpdateInfo(res);
            setUpdateStatusMsg(`พบเวอร์ชันใหม่ v${res.latestVersion}`);
            maybeOpenPrompt(res);
          } else if (!silent) {
            setUpdateInfo(null);
            setUpdateStatusMsg(`เป็นเวอร์ชันล่าสุดแล้ว (v${currentVer})`);
            setTimeout(() => setUpdateStatusMsg(''), 3500);
          }
          return;
        }
      }

      const response = await fetch('https://api.github.com/repos/Malztt/my-tools-app/releases/latest', {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (response.ok) {
        const data = await response.json();
        const latestVer = String(data.tag_name || '').replace(/^v/i, '');
        const exeAsset = Array.isArray(data.assets)
          ? data.assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.exe'))
          : null;
        const downloadUrl = exeAsset?.browser_download_url || '';

        if (isElectron && latestVer && isNewerVersion(latestVer, currentVer) && downloadUrl) {
          const info = {
            success: true,
            currentVersion: currentVer,
            latestVersion: latestVer,
            hasUpdate: true,
            downloadUrl,
            releaseUrl: data.html_url || '',
            releaseNotes: String(data.body || '').trim(),
          };
          setUpdateInfo(info);
          setUpdateStatusMsg(`พบเวอร์ชันใหม่ v${latestVer}`);
          maybeOpenPrompt(info);
        } else if (!silent) {
          setUpdateInfo(null);
          setUpdateStatusMsg(
            latestVer ? `เป็นเวอร์ชันล่าสุดแล้ว (v${latestVer})` : 'เป็นเวอร์ชันล่าสุดแล้ว'
          );
          setTimeout(() => setUpdateStatusMsg(''), 3500);
        }
      } else if (!silent) {
        setUpdateStatusMsg(`เช็กอัปเดตไม่สำเร็จ (HTTP ${response.status})`);
      }
    } catch {
      if (!silent) {
        setUpdateStatusMsg('เชื่อมต่อ GitHub ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต');
      }
    } finally {
      if (!silent) setCheckingUpdate(false);
    }
  };

  const handleSkipThisVersion = () => {
    if (updateInfo?.latestVersion) {
      try {
        localStorage.setItem('worktools_skipped_update_version', String(updateInfo.latestVersion));
      } catch {
        // ignore
      }
    }
    setShowUpdateModal(false);
  };

  const handleStartAutoUpdate = async () => {
    if (!updateInfo?.downloadUrl || !isElectron) return;
    setUpdatingProgress({ percent: 1, status: 'downloading' });
    setUpdateStatusMsg('กำลังดาวน์โหลดอัปเดต...');
    const res = await window.electronAPI.downloadAndInstallUpdate(updateInfo.downloadUrl);
    if (!res?.success) {
      setUpdatingProgress(null);
      setUpdateStatusMsg(res?.error || 'อัปเดตไม่สำเร็จ');
    }
  };

  useEffect(() => {
    if (isElectron) {
      let cancelled = false;
      (async () => {
        let detectedVer = null;
        try {
          const info = await window.electronAPI.getAppInfo?.();
          if (!cancelled && info?.version) {
            detectedVer = info.version;
            setAppVersion(info.version);
          }
        } catch {
          // ignore
        }
        if (!cancelled) {
          handleCheckUpdate(true, detectedVer);
        }
      })();

      const unsubProgress = window.electronAPI.onUpdateProgress?.((data) => {
        setUpdatingProgress(data);
        if (data.status === 'restarting') {
          setUpdateStatusMsg('ติดตั้งสำเร็จ กำลังเปิดโปรแกรมใหม่...');
        }
      });

      const unsubSnip = window.electronAPI.onSnipCaptured?.((payload) => {
        openOrFocusTab('ocr');
        setPendingSnip(payload);
      });

      return () => {
        cancelled = true;
        if (typeof unsubProgress === 'function') unsubProgress();
        if (typeof unsubSnip === 'function') unsubSnip();
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isElectron]);

  const [openGroups, setOpenGroups] = useState({
    ai: false,
    pdf: false,
    media: false,
    files: false,
  });

  const toggleGroup = (groupId) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  // Global download interceptor & toast notification
  useEffect(() => {
    initGlobalDownloadInterceptor();
    const unsub = subscribeDownloads((evt) => {
      if (evt?.type === 'downloaded' && evt.item) {
        setDownloadToast(evt.item);
        setUnreadDownloads((prev) => prev + 1);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          setDownloadToast(null);
        }, 9000);
      }
    });
    return () => {
      unsub();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Track active tool label, recent history, auto-expand its group, & clear unread badge
  useEffect(() => {
    const found = toolsById.get(activeTab);
    if (found && found.id !== 'downloads' && found.id !== 'api_keys') {
      setCurrentDownloadSource(found.label);
      setRecentToolIds((prev) => {
        const next = [found.id, ...prev.filter((id) => id !== found.id)].slice(0, 6);
        try {
          localStorage.setItem('worktools_recent_tools', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
    if (activeTab === 'downloads') {
      setUnreadDownloads(0);
    }
    const parentGroup = TOOL_GROUPS.find((g) => g.items.some((i) => i.id === activeTab));
    if (parentGroup) {
      setOpenGroups((prev) => (prev[parentGroup.id] ? prev : { ...prev, [parentGroup.id]: true }));
    }
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [activeTab, toolsById]);

  const handleClearPendingDrop = useCallback(() => setPendingDrop(null), []);
  const handleClearPendingSnip = useCallback(() => setPendingSnip(null), []);
  const handleOpenSettings = useCallback(() => openOrFocusTab('api_keys'), [openOrFocusTab]);

  // Render an individual lazy-loaded tool by ID
  const renderToolContent = (tabId) => {
    switch (tabId) {
      case 'compress_img':
        return (
          <ImageStudio
            pendingFiles={pendingDrop?.toolId === 'compress_img' ? pendingDrop.files : null}
            onClearPendingFiles={handleClearPendingDrop}
          />
        );
      case 'compress_pdf':
        return <PdfOptimizer />;
      case 'qrcode':
        return <QRCodeGenerator />;
      case 'ocr':
        return (
          <GeminiOCR
            pendingSnip={pendingSnip}
            onClearPendingSnip={handleClearPendingSnip}
            apiKey={geminiApiKey}
            onOpenApiKeySettings={handleOpenSettings}
          />
        );
      case 'pdf_conv':
        return <PdfConverter />;
      case 'pdf_merge':
        return <PdfMerger />;
      case 'pdf_split':
        return <PdfSplitter />;
      case 'pdf_organize':
        return <PdfOrganizer />;
      case 'pdf_protect':
        return <PdfProtect />;
      case 'pdf_searchable':
        return <PdfSearchable />;
      case 'pdf_text_editor':
        return <PdfTextEditor />;
      case 'pdf_signer':
        return <PdfSigner />;
      case 'bg_remover':
        return <BackgroundRemover />;
      case 'image_stitcher':
        return <ImageStitcherA4 />;
      case 'privacy_blur':
        return <PrivacyBlur />;
      case 'text_diff':
        return <TextDiff />;
      case 'xls_conv':
        return <ExcelConverter />;
      case 'bulk_rename':
        return <BulkRenamer />;
      case 'bulk_folders':
        return <BulkFolderCreator />;
      case 'duplicate_finder':
        return <DuplicateFinder />;
      case 'downloads':
        return <DownloadHistory />;
      case 'api_keys':
        return (
          <SettingsPanel
            geminiApiKey={geminiApiKey}
            onSaveGeminiApiKey={handleSaveGeminiApiKey}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
          />
        );
      default:
        return null;
    }
  };

  const sidebarCollapsed = prefs.sidebarCollapsed;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-gray-900 flex transition-colors duration-200">
      {prefs.showIntro && <SteelDoorIntro />}

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-20 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Collapsible Sidebar (Desktop: w-64 expanded or w-16 icon rail via Ctrl+B; Mobile: slide-over drawer) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 h-screen bg-white border-r border-gray-200 transform transition-all duration-200 md:static md:translate-x-0 shrink-0 ${
          sidebarOpen ? 'translate-x-0 w-64' : `-translate-x-full ${sidebarCollapsed ? 'md:w-16' : 'md:w-64'}`
        }`}
      >
        {sidebarCollapsed && !sidebarOpen ? (
          /* Compact Icon-Only Rail on Desktop */
          <div className="hidden md:flex flex-col items-center justify-between h-full py-3 px-2">
            <div className="flex flex-col items-center gap-2 overflow-y-auto no-scrollbar w-full">
              <button
                type="button"
                onClick={() => setActiveTab('home')}
                title={`WorkTools v${appVersion} — หน้าหลัก (Ctrl+0)`}
                className="p-1.5 rounded-xl hover:bg-gray-100 transition-colors"
              >
                <img src="./anvil.webp" alt="WorkTools" className="w-8 h-8 object-contain select-none" />
              </button>

              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                title="ค้นหาเครื่องมือ (Ctrl+K)"
                className="w-10 h-10 rounded-xl border border-gray-200 hover:border-indigo-300 bg-gray-50 hover:bg-white text-gray-600 flex items-center justify-center transition-colors"
              >
                <Search size={17} />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('home')}
                title="หน้าหลัก (Ctrl+0)"
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
                  activeTab === 'home'
                    ? 'bg-indigo-50 text-indigo-600 shadow-sm'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <Home size={18} />
              </button>

              <div className="w-8 border-t border-gray-200 my-1" />

              {/* Pinned & Open Quick Icons */}
              {TOOL_GROUPS.flatMap((g) => g.items).map((tool) => {
                const Icon = tool.icon;
                const isActive = activeTab === tool.id;
                const isOpen = openTabs.includes(tool.id);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => openOrFocusTab(tool.id)}
                    title={tool.label}
                    className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-all shrink-0 ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-300 shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    <Icon size={17} />
                    {isOpen && (
                      <span
                        className={`absolute right-1 bottom-1 w-1.5 h-1.5 rounded-full ${
                          isActive ? 'bg-indigo-600' : 'bg-indigo-400'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col items-center gap-1.5 pt-2 border-t border-gray-100 w-full">
              <button
                type="button"
                onClick={() => openOrFocusTab('downloads')}
                title="ประวัติดาวน์โหลด"
                className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
                  activeTab === 'downloads'
                    ? 'bg-indigo-50 text-indigo-600'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <History size={17} />
                {unreadDownloads > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-indigo-600 text-white text-[9px] font-bold flex items-center justify-center">
                    {unreadDownloads > 9 ? '9+' : unreadDownloads}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => openOrFocusTab('api_keys')}
                title="ตั้งค่า WorkTools"
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
                  activeTab === 'api_keys'
                    ? 'bg-indigo-50 text-indigo-600'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <Settings size={17} />
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                title={darkMode ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
                className="w-10 h-10 rounded-xl border border-gray-200 hover:bg-gray-100 text-gray-600 flex items-center justify-center transition-colors"
              >
                {darkMode ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} />}
              </button>

              <button
                type="button"
                onClick={() => updatePrefs({ sidebarCollapsed: false })}
                title="ขยายแถบด้านข้าง (Ctrl+B)"
                className="w-10 h-8 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center transition-colors"
              >
                <PanelLeftOpen size={15} />
              </button>
            </div>
          </div>
        ) : (
          /* Expanded Sidebar */
          <div className="p-4 h-full flex flex-col justify-between">
            <div className="overflow-y-auto pr-1 flex-1">
              {/* Brand Header */}
              <div className="flex items-center justify-between gap-2 mb-4 px-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('home');
                    setSidebarOpen(false);
                  }}
                  className="flex items-center gap-2.5 text-left group min-w-0 flex-1"
                >
                  <img
                    src="./anvil.webp"
                    alt="WorkTools Icon"
                    className="w-8 h-8 object-contain drop-shadow-sm select-none group-hover:scale-105 transition-transform shrink-0"
                  />
                  <div className="min-w-0">
                    <h1 className="font-bold text-base leading-tight truncate group-hover:text-indigo-600 transition-colors">
                      WorkTools
                    </h1>
                    <p className="text-[11px] text-gray-400 font-mono truncate">
                      v{appVersion} {isElectron ? 'Portable' : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDarkMode((d) => !d)}
                    title={darkMode ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
                    className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-600 transition-all"
                  >
                    {darkMode ? <Sun size={15} className="text-amber-400" /> : <Moon size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePrefs({ sidebarCollapsed: true })}
                    title="พับแถบด้านข้าง (Ctrl+B)"
                    className="hidden md:flex p-1.5 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-500 transition-all"
                  >
                    <PanelLeftClose size={15} />
                  </button>
                </div>
              </div>

              {/* Quick Search Trigger (Ctrl+K) */}
              <button
                type="button"
                onClick={() => {
                  setCommandOpen(true);
                  setSidebarOpen(false);
                }}
                className="w-full mb-3 px-3 py-2 rounded-xl border border-gray-200 hover:border-indigo-300 bg-gray-50 hover:bg-white text-gray-500 text-xs font-medium flex items-center justify-between transition-all"
              >
                <span className="flex items-center gap-2">
                  <Search size={14} className="text-gray-400" />
                  <span>ค้นหาเครื่องมือ...</span>
                </span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-gray-500 bg-white rounded border border-gray-200">
                  Ctrl K
                </kbd>
              </button>

              {/* Home Button */}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('home');
                  setSidebarOpen(false);
                }}
                className={`w-full mb-3 flex items-center justify-between px-3 py-2 rounded-xl transition-all duration-150 ${
                  activeTab === 'home'
                    ? 'bg-indigo-50 text-indigo-600 shadow-sm'
                    : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg tool-tile-slate flex items-center justify-center shrink-0">
                    <Home size={15} />
                  </span>
                  <span className="font-semibold text-sm">หน้าหลัก</span>
                </span>
                <kbd className="hidden md:inline text-[10px] font-mono text-gray-400">Ctrl 0</kbd>
              </button>

              {/* Collapsible Category Menu */}
              <nav className="space-y-2">
                {TOOL_GROUPS.map((group) => {
                  const isOpen = Boolean(openGroups[group.id]);
                  const hasActiveItem = group.items.some((i) => i.id === activeTab);

                  return (
                    <div key={group.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.id)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-bold tracking-wide transition-colors ${
                          hasActiveItem && !isOpen
                            ? 'bg-indigo-50/70 text-indigo-700'
                            : 'text-gray-500 hover:bg-gray-100/80 hover:text-gray-800'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span>{group.label}</span>
                          <span className="text-[10px] font-normal text-gray-400">
                            ({group.items.length})
                          </span>
                        </span>
                        <ChevronDown
                          size={15}
                          className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {isOpen && (
                        <div className="space-y-0.5 pl-1">
                          {group.items.map((tool) => {
                            const isTabOpen = openTabs.includes(tool.id);
                            const isTabPinned = pinnedTabs.includes(tool.id);
                            return (
                              <button
                                key={tool.id}
                                onClick={() => {
                                  openOrFocusTab(tool.id);
                                  setSidebarOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl transition-all duration-150 ${
                                  activeTab === tool.id
                                    ? 'bg-indigo-50 text-indigo-600 shadow-sm'
                                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                      tool.tileClass || 'tool-tile-slate'
                                    }`}
                                  >
                                    <tool.icon size={15} />
                                  </span>
                                  <span className="font-medium text-sm truncate">{tool.label}</span>
                                </span>
                                {isTabPinned ? (
                                  <Pin size={11} className="text-indigo-500 shrink-0 ml-1" />
                                ) : isTabOpen ? (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0 ml-1"
                                    title="เปิดค้างไว้ในแท็บ"
                                  />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Standalone Utility Menus: Download History & Unified Settings */}
                <div className="pt-2 mt-2 border-t border-gray-100 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      openOrFocusTab('downloads');
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition-all duration-150 ${
                      activeTab === 'downloads'
                        ? 'bg-indigo-50 text-indigo-600 shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                  >
                    <span className="flex items-center space-x-2.5 min-w-0">
                      <History size={18} className="shrink-0" />
                      <span className="font-semibold text-sm truncate">ประวัติดาวน์โหลด</span>
                    </span>
                    {unreadDownloads > 0 && (
                      <span className="ml-2 px-2 py-0.5 text-[11px] font-bold rounded-full bg-indigo-600 text-white shrink-0">
                        {unreadDownloads > 99 ? '99+' : unreadDownloads}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      openOrFocusTab('api_keys');
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition-all duration-150 ${
                      activeTab === 'api_keys'
                        ? 'bg-indigo-50 text-indigo-600 shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                  >
                    <span className="flex items-center space-x-2.5 min-w-0">
                      <Settings size={18} className="shrink-0" />
                      <span className="font-semibold text-sm truncate">ตั้งค่า</span>
                    </span>
                    <span
                      className={`ml-2 px-2 py-0.5 text-[10px] font-bold rounded-full shrink-0 ${
                        geminiApiKey?.trim()
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {geminiApiKey?.trim() ? 'API พร้อม' : 'ตั้งค่า API'}
                    </span>
                  </button>
                </div>
              </nav>
            </div>

            {/* Sidebar Footer: Auto-Updater */}
            <div className="pt-3 border-t border-gray-100 space-y-2">
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500 font-medium">ระบบอัปเดตอัตโนมัติ</span>
                  <button
                    type="button"
                    onClick={() => handleCheckUpdate(false)}
                    disabled={checkingUpdate || Boolean(updatingProgress)}
                    className="text-indigo-600 hover:underline flex items-center gap-1 font-medium disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={checkingUpdate ? 'animate-spin' : ''} />
                    <span>{checkingUpdate ? 'กำลังเช็ก...' : 'เช็กอัปเดต'}</span>
                  </button>
                </div>

                {updateStatusMsg && (
                  <p className="text-[11px] text-indigo-600 font-medium">{updateStatusMsg}</p>
                )}

                {updatingProgress ? (
                  <div className="space-y-1">
                    <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 transition-all duration-200"
                        style={{ width: `${updatingProgress.percent}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-right text-gray-500 font-mono">
                      {updatingProgress.percent}%
                    </div>
                  </div>
                ) : updateInfo?.hasUpdate ? (
                  <button
                    type="button"
                    onClick={handleStartAutoUpdate}
                    className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-all flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw size={13} />
                    <span>อัปเดตเป็น v{updateInfo.latestVersion} ทันที</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Mobile Top Header */}
        <header className="bg-white border-b border-gray-200 p-3.5 flex items-center justify-between md:hidden shrink-0">
          <div className="flex items-center">
            <button onClick={() => setSidebarOpen(true)} className="p-2">
              <Menu size={24} />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="flex items-center ml-2"
            >
              <img src="./anvil.webp" alt="WorkTools" className="w-7 h-7 object-contain" />
              <span className="ml-2 font-bold">WorkTools</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              title="ค้นหาเครื่องมือ (Ctrl+K)"
              className="p-2 rounded-xl border border-gray-200 text-gray-600"
            >
              <Search size={18} />
            </button>
            <button
              type="button"
              onClick={() => openOrFocusTab('downloads')}
              title="ประวัติดาวน์โหลด"
              className="relative p-2 rounded-xl border border-gray-200 text-gray-600"
            >
              <History size={18} />
              {unreadDownloads > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadDownloads > 9 ? '9+' : unreadDownloads}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-xl border border-gray-200 text-gray-600"
            >
              {darkMode ? <Sun size={18} className="text-amber-400" /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        {/* Desktop VS Code / Browser-style Multi-Tab Bar */}
        <TabBar
          openTabs={openTabs}
          pinnedTabs={pinnedTabs}
          activeTab={activeTab}
          toolsById={toolsById}
          canReopenClosed={closedTabs.length > 0}
          sidebarCollapsed={sidebarCollapsed}
          onSelectTab={openOrFocusTab}
          onCloseTab={closeTab}
          onTogglePinTab={togglePinTab}
          onResetTab={resetTab}
          onCloseOtherTabs={closeOtherTabs}
          onCloseAllTabs={closeAllTabs}
          onReopenClosedTab={reopenClosedTab}
          onToggleSidebar={() => updatePrefs({ sidebarCollapsed: !sidebarCollapsed })}
          onOpenSearch={() => setCommandOpen(true)}
        />

        {/* Workspace Viewport: Keep-Alive panes hidden via CSS so switching tabs NEVER loses work */}
        <div ref={mainScrollRef} className="flex-1 overflow-y-auto p-4 md:p-7">
          <div className="max-w-5xl mx-auto">
            {/* Home Hub (kept alive too so dropped files / scroll stay intact) */}
            <div style={{ display: activeTab === 'home' ? 'block' : 'none' }}>
              <HomeHub
                onSelectTool={(id) => openOrFocusTab(id)}
                onOpenToolWithFiles={(toolId, files) => {
                  setPendingDrop({ toolId, files });
                  openOrFocusTab(toolId);
                }}
                onOpenSearch={() => setCommandOpen(true)}
                recentToolIds={recentToolIds}
              />
            </div>

            {/* Open Tool Panes (mounted lazily on first open, kept alive until closed or reset) */}
            {openTabs.map((tabId) => {
              const tool = toolsById.get(tabId);
              const epoch = tabResetEpochs[tabId] || 0;
              const isVisible = activeTab === tabId;

              return (
                <div
                  key={tabId}
                  ref={(el) => {
                    if (el) {
                      tabContainersRef.current[tabId] = el;
                    } else {
                      delete tabContainersRef.current[tabId];
                    }
                  }}
                  style={{ display: isVisible ? 'block' : 'none' }}
                >
                  <ToolErrorBoundary
                    key={`${tabId}_${epoch}`}
                    toolId={tabId}
                    toolLabel={tool?.label}
                    onResetTool={() => resetTab(tabId)}
                    onGoHome={() => setActiveTab('home')}
                  >
                    <Suspense fallback={<ToolLoadingFallback label={tool?.label} />}>
                      {renderToolContent(tabId)}
                    </Suspense>
                  </ToolErrorBoundary>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* Global Ctrl+K Command Palette */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelectTool={(id) => {
          openOrFocusTab(id);
          setSidebarOpen(false);
        }}
      />

      {/* Startup / Available App Update Confirmation Modal */}
      {showUpdateModal && updateInfo?.hasUpdate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px] animate-fade-in"
          role="dialog"
          aria-modal="true"
          aria-label="พบอัปเดตเวอร์ชันใหม่"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden">
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl tool-tile-violet flex items-center justify-center shrink-0">
                    <RefreshCw size={21} className={updatingProgress ? 'animate-spin' : ''} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">พบเวอร์ชันใหม่ของ WorkTools</h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      มีบิวด์ใหม่พร้อมให้ดาวน์โหลดและติดตั้งแล้ว
                    </p>
                  </div>
                </div>
                {!updatingProgress && (
                  <button
                    type="button"
                    onClick={() => setShowUpdateModal(false)}
                    className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                  >
                    <X size={17} />
                  </button>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-center gap-3 text-sm font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 font-semibold">
                  v{updateInfo.currentVersion || appVersion}
                </span>
                <ArrowRight size={16} className="text-indigo-500" />
                <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold shadow-sm">
                  v{updateInfo.latestVersion}
                </span>
              </div>

              {updateInfo.releaseNotes && (
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 max-h-32 overflow-y-auto text-xs text-gray-600 whitespace-pre-wrap leading-relaxed">
                  {updateInfo.releaseNotes}
                </div>
              )}

              {updatingProgress ? (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs font-medium text-indigo-700">
                    <span>{updateStatusMsg || 'กำลังดาวน์โหลดอัปเดต...'}</span>
                    <span className="font-mono font-bold">{updatingProgress.percent}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-200"
                      style={{ width: `${updatingProgress.percent}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1">
                  {updateStatusMsg && updateStatusMsg.includes('ไม่สำเร็จ') && (
                    <p className="text-xs text-red-600 text-center">{updateStatusMsg}</p>
                  )}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowUpdateModal(false)}
                      className="py-2.5 px-3 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs sm:text-sm font-semibold transition-all"
                    >
                      ไม่อัปเดต (ไว้ทีหลัง)
                    </button>
                    <button
                      type="button"
                      onClick={handleStartAutoUpdate}
                      className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-all flex items-center justify-center gap-1.5"
                    >
                      <Download size={15} />
                      <span>อัปเดตทันที</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-[11px]">
                    <button
                      type="button"
                      onClick={handleSkipThisVersion}
                      className="text-gray-400 hover:text-gray-600 hover:underline"
                    >
                      ข้ามเวอร์ชัน v{updateInfo.latestVersion} นี้
                    </button>
                    {updateInfo.releaseUrl && (
                      <a
                        href={updateInfo.releaseUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 hover:underline inline-flex items-center gap-1"
                      >
                        <span>ดูรายละเอียด</span>
                        <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Bottom-Right Mascot (toggleable in Settings) */}
      {prefs.showMascot && !downloadToast && (
        <div className="fixed bottom-3 right-3 z-40 group select-none">
          <button
            type="button"
            onClick={() => updatePrefs({ showMascot: false })}
            title="ซ่อนมาสคอต (เปิดกลับได้ในหน้าตั้งค่า)"
            className="absolute -top-1.5 -right-1.5 z-10 w-5 h-5 rounded-full bg-gray-800/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 shadow"
          >
            <X size={11} />
          </button>
          <img
            key={mascotFrames[mascotIdx]}
            src={mascotFrames[mascotIdx]}
            alt="WorkTools Mascot"
            draggable={false}
            className="w-16 h-16 sm:w-20 sm:h-20 object-contain drop-shadow-md pointer-events-none"
          />
        </div>
      )}

      {/* Global Download Completed Toast Notification */}
      {downloadToast && (
        <div className="fixed bottom-5 right-5 z-50 w-[calc(100%-2.5rem)] max-w-sm bg-white border border-gray-200 rounded-2xl shadow-2xl p-4 animate-fade-in">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
              <CheckCircle2 size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-700">ดาวน์โหลดเสร็จสิ้น</span>
                <button
                  type="button"
                  onClick={() => setDownloadToast(null)}
                  className="text-gray-400 hover:text-gray-600 p-0.5 rounded-md"
                >
                  <X size={15} />
                </button>
              </div>
              <p className="text-sm font-semibold text-gray-900 truncate mt-0.5" title={downloadToast.fileName}>
                {downloadToast.fileName}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {formatSize(downloadToast.size || 0)} • {downloadToast.sourceTool}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 mt-3">
                {isTauriDesktop && downloadToast.filePath && (
                  <>
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.openFilePath?.(downloadToast.filePath)}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1 transition-all"
                    >
                      <ExternalLink size={12} />
                      <span>เปิดไฟล์</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.showInFolder?.(downloadToast.filePath)}
                      className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold flex items-center gap-1 transition-all"
                    >
                      <FolderOpen size={12} />
                      <span>เปิดโฟลเดอร์</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    openOrFocusTab('downloads');
                    setDownloadToast(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold flex items-center gap-1 transition-all"
                >
                  <History size={12} />
                  <span>ดูประวัติ</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <style>{`@keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } } .animate-fade-in { animation: fadeIn 0.25s ease-out forwards; }`}</style>
    </div>
  );
};

export default App;
