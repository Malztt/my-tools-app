import React, { useState, useEffect, useRef } from 'react';
import {
  Home,
  X,
  Pin,
  PinOff,
  RotateCcw,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Undo2,
  XCircle,
} from 'lucide-react';

const TabBar = ({
  openTabs,
  pinnedTabs,
  activeTab,
  toolsById,
  canReopenClosed,
  sidebarCollapsed,
  onSelectTab,
  onCloseTab,
  onTogglePinTab,
  onResetTab,
  onCloseOtherTabs,
  onCloseAllTabs,
  onReopenClosedTab,
  onToggleSidebar,
  onOpenSearch,
}) => {
  const [contextMenu, setContextMenu] = useState(null); // { tabId, x, y }
  const tabListRef = useRef(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  // Keep active tab scrolled into view inside horizontal tab strip
  useEffect(() => {
    if (!tabListRef.current || activeTab === 'home') return;
    const activeEl = tabListRef.current.querySelector(`[data-tab-id="${activeTab}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [activeTab]);

  const handleContextMenu = (e, tabId) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 210;
    const menuHeight = 190;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ tabId, x: Math.max(8, x), y: Math.max(8, y) });
  };

  const contextIsPinned = contextMenu ? pinnedTabs.includes(contextMenu.tabId) : false;

  return (
    <div className="hidden md:flex items-center h-11 bg-white border-b border-gray-200 px-2 gap-1.5 select-none shrink-0 z-10">
      {/* Sidebar Toggle (Ctrl+B) */}
      <button
        type="button"
        onClick={onToggleSidebar}
        title={sidebarCollapsed ? 'ขยายแถบด้านข้าง (Ctrl+B)' : 'พับแถบด้านข้าง (Ctrl+B)'}
        className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-colors shrink-0"
      >
        {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
      </button>

      {/* Permanent Pinned Home Icon Tab (Ctrl+0) */}
      <button
        type="button"
        onClick={() => onSelectTab('home')}
        title="หน้าหลัก (Ctrl+0)"
        className={`h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold transition-all shrink-0 border ${
          activeTab === 'home'
            ? 'bg-indigo-50 text-indigo-700 border-indigo-200 shadow-sm'
            : 'border-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        }`}
      >
        <Home size={15} />
      </button>

      <div className="h-5 w-px bg-gray-200 shrink-0" />

      {/* Open Tool Tabs Strip */}
      <div
        ref={tabListRef}
        className="flex-1 flex items-center gap-1 overflow-x-auto min-w-0 py-1 no-scrollbar"
      >
        {openTabs.length === 0 ? (
          <span className="text-[11px] text-gray-400 px-2 truncate">
            กด <kbd className="font-mono px-1 py-0.5 rounded bg-gray-100 text-gray-500">Ctrl+K</kbd> ค้นหาและเปิดแท็บ
          </span>
        ) : (
          openTabs.map((tabId, idx) => {
            const tool = toolsById.get(tabId);
            if (!tool) return null;
            const Icon = tool.icon;
            const isActive = activeTab === tabId;
            const isPinned = pinnedTabs.includes(tabId);
            const shortcutHint = idx < 9 ? ` • Ctrl+${idx + 1}` : '';

            return (
              <div
                key={tabId}
                data-tab-id={tabId}
                onClick={() => onSelectTab(tabId)}
                onMouseDown={(e) => {
                  // Middle-click closes unpinned tab immediately like Chrome/VS Code
                  if (e.button === 1) {
                    e.preventDefault();
                    if (!isPinned) onCloseTab(tabId);
                  }
                }}
                onContextMenu={(e) => handleContextMenu(e, tabId)}
                title={`${tool.label}${isPinned ? ' (ปักหมุด)' : ''}${shortcutHint} • คลิกขวาเพื่อจัดการแท็บ`}
                className={`group relative h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-all shrink-0 max-w-[200px] border ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold shadow-sm'
                    : 'border-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                    tool.tileClass || 'tool-tile-slate'
                  }`}
                >
                  <Icon size={12} />
                </span>
                <span className="truncate">{tool.label}</span>

                {isPinned ? (
                  <Pin
                    size={11}
                    className="shrink-0 text-indigo-500 ml-0.5"
                    aria-label="ปักหมุดแล้ว"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tabId);
                    }}
                    title="ปิดแท็บ (Ctrl+W)"
                    className={`p-0.5 rounded hover:bg-gray-200/80 text-gray-400 hover:text-gray-700 transition-opacity shrink-0 ${
                      isActive ? 'opacity-80 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Right Quick Power-User Actions */}
      <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-gray-200">
        {canReopenClosed && (
          <button
            type="button"
            onClick={onReopenClosedTab}
            title="เปิดแท็บล่าสุดที่เพิ่งปิด (Ctrl+Shift+T)"
            className="p-1.5 rounded-lg text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
          >
            <Undo2 size={14} />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSearch}
          title="ค้นหาและเปิดเครื่องมือ (Ctrl+K)"
          className="px-2 py-1 rounded-lg text-xs text-gray-500 hover:text-indigo-700 hover:bg-indigo-50 flex items-center gap-1.5 transition-colors"
        >
          <Search size={13} />
          <kbd className="text-[10px] font-mono text-gray-400">Ctrl+K</kbd>
        </button>

        {openTabs.length > 0 && (
          <span
            title={`กำลังเปิดค้างไว้ ${openTabs.length} แท็บ (Keep-Alive)`}
            className="px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-500 text-[10px] font-mono font-semibold"
          >
            {openTabs.length}
          </span>
        )}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 bg-white rounded-xl border border-gray-200 shadow-xl py-1.5 text-xs animate-fade-in"
        >
          <button
            type="button"
            onClick={() => {
              onTogglePinTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left hover:bg-gray-50 text-gray-700 flex items-center gap-2"
          >
            {contextIsPinned ? <PinOff size={13} className="text-gray-500" /> : <Pin size={13} className="text-indigo-600" />}
            <span>{contextIsPinned ? 'เลิกปักหมุดแท็บ' : 'ปักหมุดแท็บนี้'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onResetTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left hover:bg-gray-50 text-gray-700 flex items-center gap-2"
          >
            <RotateCcw size={13} className="text-amber-600" />
            <span>รีเซ็ตแท็บนี้</span>
          </button>

          <div className="my-1 border-t border-gray-100" />

          {!contextIsPinned && (
            <button
              type="button"
              onClick={() => {
                onCloseTab(contextMenu.tabId);
                setContextMenu(null);
              }}
              className="w-full px-3 py-2 text-left hover:bg-gray-50 text-gray-700 flex items-center gap-2"
            >
              <X size={13} className="text-gray-500" />
              <span>ปิดแท็บนี้</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onCloseOtherTabs(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left hover:bg-gray-50 text-gray-700 flex items-center gap-2"
          >
            <XCircle size={13} className="text-gray-500" />
            <span>ปิดแท็บอื่น</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onCloseAllTabs();
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left hover:bg-red-50 text-red-600 flex items-center gap-2"
          >
            <XCircle size={13} />
            <span>ปิดแท็บทั้งหมด</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default TabBar;
