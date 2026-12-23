// Centralized Power-User preferences & Multi-Tab session persistence (localStorage)

const PREFS_KEY = 'worktools_v2_prefs';
const TABS_KEY = 'worktools_v2_tabs';

export const DEFAULT_PREFS = {
  showIntro: false, // Instant Launch by default for Power Users (can re-enable in Settings)
  showMascot: true,
  sidebarCollapsed: false,
};

export const loadPrefs = () => {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    return {
      showIntro: typeof parsed.showIntro === 'boolean' ? parsed.showIntro : DEFAULT_PREFS.showIntro,
      showMascot: typeof parsed.showMascot === 'boolean' ? parsed.showMascot : DEFAULT_PREFS.showMascot,
      sidebarCollapsed:
        typeof parsed.sidebarCollapsed === 'boolean'
          ? parsed.sidebarCollapsed
          : DEFAULT_PREFS.sidebarCollapsed,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
};

export const savePrefs = (prefs) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
};

export const loadTabSession = (validToolIds) => {
  const fallback = { openTabs: [], pinnedTabs: [], activeTab: 'home' };
  try {
    const raw = localStorage.getItem(TABS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const validSet = new Set(validToolIds);

    const pinnedTabs = Array.isArray(parsed.pinnedTabs)
      ? [...new Set(parsed.pinnedTabs.filter((id) => validSet.has(id)))]
      : [];
    const rawOpen = Array.isArray(parsed.openTabs)
      ? parsed.openTabs.filter((id) => validSet.has(id))
      : [];
    // Ensure pinned tabs are always first in openTabs
    const unpinnedOpen = rawOpen.filter((id) => !pinnedTabs.includes(id));
    const openTabs = [...pinnedTabs, ...new Set(unpinnedOpen)];

    const activeTab =
      parsed.activeTab === 'home' || openTabs.includes(parsed.activeTab)
        ? parsed.activeTab
        : 'home';

    return { openTabs, pinnedTabs, activeTab };
  } catch {
    return fallback;
  }
};

export const saveTabSession = ({ openTabs, pinnedTabs, activeTab }) => {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify({ openTabs, pinnedTabs, activeTab }));
  } catch {
    // ignore storage errors
  }
};
