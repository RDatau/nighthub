import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Globe, X, Play, Download, Search, ExternalLink, ShieldCheck, ShieldAlert, AlertCircle, Copy, Check, ArrowLeft, ArrowRight, RefreshCw, Home, Smartphone, Monitor, Plus, ListVideo, ChevronDown, Star, Bookmark as BookmarkIcon, Trash2, MoreVertical, FileDown, FileUp, Folder, FolderPlus, Clock, List, Edit2, History, Settings, Key, Eye, EyeOff } from 'lucide-react';
import { TitleBar } from './TitleBar';
import { BookmarkTreeItem, sortBookmarks } from './BookmarkTreeItem';
import { dbService, Bookmark, SavedCredential } from '../services/db';
import { DownloadManagerSidebar } from './DownloadManagerSidebar';
import { t, Language } from '../services/i18n';
import { BrowserSettingsTab } from './BrowserSettingsTab';
import { getLocalDateString, resolveBrowserDownloadName } from '../services/fileUtils';

interface YouTubeQualityOption {
  formatId: string;
  label: string;
  qualityLabel: string;
  height: number;
  fps?: number;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  hasAudio?: boolean;
  videoUrl: string;
  audioUrl?: string;
  filesize?: number;
  sizeText?: string;
}

interface DetectedVideo {
  url: string;
  type: string;
  timestamp: number;
  size?: string;
  title?: string;
  audioUrl?: string;
  isPreview?: boolean;
  duration?: number;
  sizeBytes?: number;
  qualities?: YouTubeQualityOption[];
  selectedQualityId?: string;
  hasCombinedAudio?: boolean;
  sourcePageUrl?: string;
}

interface AdblockLibraryInfo {
  exists: boolean;
  lastUpdated: number | null;
  sizeBytes: number;
  filterListsCount: number;
  isUpdating: boolean;
  engineLoaded: boolean;
  isFresh: boolean;
}

const isMouseOverPreview = (video: DetectedVideo): boolean => {
  if (!video || !video.url) return false;
  if ((video.qualities && video.qualities.length > 0) || video.type?.startsWith('YOUTUBE')) {
    return false;
  }
  if (video.isPreview) return true;
  if (typeof video.duration === 'number' && video.duration > 0 && video.duration <= 25) {
    return true;
  }
  const u = video.url.toLowerCase();
  if (
    /(?:^|[\/_.-])(preview|hover|teaser|thumb(?:nail)?_?vid|trailer_?mini|mediabook|mini_?preview|animated_?thumb|video_?preview|gif_?mp4)(?:[\/_.-]|\?|$)/i.test(u) ||
    /\/thumbs?\/.*\.(mp4|webm|m3u8)/i.test(u)
  ) {
    return true;
  }
  if (
    typeof video.sizeBytes === 'number' &&
    video.sizeBytes > 0 &&
    video.sizeBytes < 3 * 1024 * 1024 &&
    /\.(mp4|webm|m4v|mov)(\?|$)/i.test(u) &&
    !u.includes('.m3u8') &&
    !u.includes('googlevideo.com')
  ) {
    return true;
  }
  return false;
};

const formatSpeed = (bytesPerSec?: number) => {
  if (!bytesPerSec || bytesPerSec === 0) return '';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
};

const getHostname = (urlString: string) => {
  if (!urlString) return '';
  let cleanUrl = urlString.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    cleanUrl = 'http://' + cleanUrl;
  }
  try {
    const parsed = new URL(cleanUrl);
    return parsed.hostname;
  } catch (e) {
    return urlString;
  }
};

const isMatchingHostname = (h1: string, h2: string) => {
  if (!h1 || !h2) return false;
  const cleanHost1 = h1.toLowerCase().replace(/^www\./, '');
  const cleanHost2 = h2.toLowerCase().replace(/^www\./, '');
  if (cleanHost1 === cleanHost2) return true;

  // helper to get apex/registrable domain
  const getApex = (h: string) => {
    const parts = h.split('.');
    if (parts.length > 2) {
      // Check if it has a common two-part TLD (e.g. co.uk, com.br, etc)
      const secondLevelDomains = ['com', 'co', 'net', 'org', 'gov', 'edu', 'mil', 'ac', 'or', 'sch', 'web', 'my'];
      if (secondLevelDomains.includes(parts[parts.length - 2]) && parts.length > 3) {
        return parts.slice(-3).join('.');
      }
      return parts.slice(-2).join('.');
    }
    return h;
  };

  const apex1 = getApex(cleanHost1);
  const apex2 = getApex(cleanHost2);
  return apex1 === apex2;
};

const settingsFavicon = "data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PSIwIDAgMjQgMjQiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgc3Ryb2tlPSIjZjU5ZTBiIiBzdHJva2Utd2lkdGg9IjAuMDAwMjQwMDAwMDAwMDAwMDAwMDMiPjxnIGlkPSJTVkdSZXBvX2JnQ2FycmllciIgc3Ryb2tlLXdpZHRoPSIwIj48L2c+PGcgaWQ9IlNWR1JlcG9fdHJhY2VyQ2FycmllciIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2U9IiNDQ0NDQ0MiIHN0cm9rZS13aWR0aD0iMS40ODgiPjwvZz48ZyBpZD0iU1ZHUmVwb19pY29uQ2FycmllciI+IDxwYXRoIGZpbGwtcnVsZT0iZXZlbm9kZCIgY2xpcC1ydWxlPSJldmVub2RkIiBkPSJNMTAuNjUgM0w5LjkzMTYzIDMuNTM0NDlMOS4zMjc1NCA1LjU0ODEyTDcuNDc2NTEgNC41NTE0MUw2LjU5MDYgNC42ODE0M0w0LjY4MTQxIDYuNTkwNjJMNC41NTEzOSA3LjQ3NjUyTDUuNTQ4MSA5LjMyNzU1TDMuNTM0NDkgOS45MzE2M0wzIDEwLjY1VjEzLjM1TDMuNTM0NDkgMTQuMDY4NEw1LjU0ODExIDE0LjY3MjVMNC41NTE0MiAxNi41MjM1TDQuNjgxNDQgMTcuNDA5NEw2LjU5MDYzIDE5LjMxODZMNy40NzY1MyAxOS40NDg2TDkuMzI3NTQgMTguNDUxOUw5LjkzMTYzIDIwLjQ2NTVMMTAuNjUgMjFIMTMuMzVMMTQuMDY4NCAyMC40NjU1TDE0LjY3MjUgMTguNDUxOUwxNi41MjM1IDE5LjQ0ODZMMTcuNDA5NCAxOS4zMTg1TDE5LjMxODYgMTcuNDA5NEwxOS40NDg2IDE2LjUyMzVMMTguNDUxOSAxNC42NzI0TDIwLjQ2NTUgMTQuMDY4NEwyMSAxMy4zNVYxMC42NUwyMC40NjU1IDkuOTMxNjNMMTguNDUxOSA5LjMyNzU0TDE5LjQ0ODYgNy40NzY1NEwxOS4zMTg2IDYuNTkwNjNMMTcuNDA5NCA0LjY4MTQ0TDE2LjUyMzUgNC41NTE0MkwxNC42NzI1IDUuNTQ4MTJMMTQuMDY4NCAzLjUzNDQ5TDEzLjM1IDNIMTAuNjVaTTEwLjQ2OTIgNi45NjI4NEwxMS4yMDggNC41SDEyLjc5MkwxMy41MzA4IDYuOTYyODRMMTMuODc1MyA3LjA5NDZDMTMuOTY1NCA3LjEyOTA4IDE0LjA1NDMgNy4xNjU5NyAxNC4xNDIgNy4yMDUyTDE0LjQ3ODkgNy4zNTU5OEwxNi43NDMzIDYuMTM2NjhMMTcuODYzMyA3LjI1NjcxTDE2LjY0NCA5LjUyMTExTDE2Ljc5NDggOS44NTgwM0MxNi44MzQgOS45NDU3IDE2Ljg3MDkgMTAuMDM0NiAxNi45MDU0IDEwLjEyNDdMMTcuMDM3MiAxMC40NjkyTDE5LjUgMTEuMjA4VjEyLjc5MkwxNy4wMzcyIDEzLjUzMDhMMTYuOTA1NCAxMy44NzUzQzE2Ljg3MDkgMTMuOTY1NCAxNi44MzQgMTQuMDU0MyAxNi43OTQ4IDE0LjE0MTlMMTYuNjQ0IDE0LjQ3ODlMMTcuODYzMyAxNi43NDMzTDE2Ljc0MzMgMTcuODYzM0wxNC40Nzg5IDE2LjY0NEwxNC4xNDIgMTYuNzk0OEMxNC4wNTQzIDE2LjgzNCAxMy45NjU0IDE2Ljg3MDkgMTMuODc1MyAxNi45MDU0TDEzLjUzMDggMTcuMDM3MkwxMi43OTIgMTkuNUgxMS4yMDhMMTAuNDY5MiAxNy4wMzcyTDEwLjEyNDcgMTYuOTA1NEMxMC4wMzQ2IDE2Ljg3MDkgOS45NDU2OSAxNi44MzQgOS44NTgwMyAxNi43OTQ4TDkuNTIxMTEgMTYuNjQ0TDcuMjU2NzEgMTcuODYzM0w2LjEzNjY4IDE2Ljc0MzNMNy4zNTU5NyAxNC40Nzg5TDcuMjA1MiAxNC4xNDJDNy4xNjU5NyAxNC4wNTQzIDcuMTI5MDggMTMuOTY1NCA3LjA5NDYgMTMuODc1M0w2Ljk2Mjg0IDEzLjUzMDhMNC41IDEyLjc5Mkw0LjUgMTEuMjA4TDYuOTYyODQgMTAuNDY5Mkw3LjA5NDYgMTAuMTI0N0M3LjEyOTA3IDEwLjAzNDYgNy4xNjU5NiA5Ljk0NTcxIDcuMjA1MTkgOS44NTgwNUw3LjM1NTk2IDkuNTIxMTNMNi4xMzY2NiA3LjI1NjdMNy4yNTY2OCA2LjEzNjY3TDkuNTIxMSA3LjM1NTk4TDkuODU4MDMgNy4yMDUyQzkuOTQ1NyA3LjE2NTk3IDEwLjAzNDYgNy4xMjkwOCAxMC4xMjQ3IDcuMDk0NkwxMC40NjkyIDYuOTYyODRaTTE0LjI1IDEyQzE0LjI1IDEzLjI0MjYgMTMuMjQyNiAxNC4yNSAxMiAxNC4yNUMxMC43NTc0IDE0LjI1IDkuNzUgMTMuMjQyNiA5Ljc1IDEyQzkuNzUgMTAuNzU3NCAxMC43NTc0IDkuNzUgMTIgOS43NUMxMy4yNDI2IDkuNzUgMTQuMjUgMTAuNzU3NCAxNC4yNSAxMlpNMTUuNzUgMTJDMTUuNzUgMTQuMDcxMSAxNC4wNzExIDE1Ljc1IDEyIDE1Ljc1QzkuOTI4OTMgMTUuNzUgOC4yNSAxNC4wNzExIDguMjUgMTJDOC4yNSA5LjkyODkzIDkuOTI4OTMgOC4yNSAxMiA4LjI1QzE0LjA3MTEgOC4yNSAxNS43NSA5LjkyODkzIDE1Ljc1IDEyWiIgZmlsbD0iI2Y1OWUwYiI+PC9wYXRoPiA8L2c+PC9zdmc+";
const nighthubFavicon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA1MTIgNTEyIj4KICA8ZGVmcz4KICAgIDxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwJSIgeTE9IjAlIiB4Mj0iMTAwJSIgeTI9IjEwMCUiPgogICAgICA8c3RvcCBvZmZzZXQ9IjAlIiBzdG9wLWNvbG9yPSIjNDUxYTAzIiAvPgogICAgICA8c3RvcCBvZmZzZXQ9IjEwMCUiIHN0b3AtY29sb3I9IiM3YzJkMTIiIC8+CiAgICA8L2xpbmVhckdyYWRpZW50PgogICAgPGZpbHRlciBpZD0iZ2xvdyIgeD0iLTIwJSIgeT0iLTIwJSIgd2lkdGg9IjE0MCUiIGhlaWdodD0iMTQwJSI+CiAgICAgIDxmZUdhdXNzaWFuQmx1ciBzdGREZXZpYXRpb249IjIwIiByZXN1bHQ9ImJsdXIiIC8+CiAgICAgIDxmZUNvbXBvc2l0ZSBpbj0iU291cmNlR3JhcGhpYyIgaW4yPSJibHVyIiBvcGVyYXRvcj0ib3ZlciIgLz4KICAgIDwvZmlsdGVyPgogIDwvZGVmcz4KICA8cmVjdCB3aWR0aD0iNTEyIiBoZWlnaHQ9IjUxMiIgcng9IjEyOCIgZmlsbD0idXJsKCNiZykiIC8+CiAgPGNpcmNsZSBjeD0iMjU2IiBjeT0iMjU2IiByPSIxNjAiIGZpbGw9IiMwNTAwMDIiIHN0cm9rZT0iI2Y1OWUwYiIgc3Ryb2tlLXdpZHRoPSI4IiBmaWx0ZXI9InVybCgjZ2xvdykiIC8+CiAgPHBhdGggZD0iTTIxNiAxNzYgTDM0NCAyNTYgTDIxNiAzMzYgWiIgZmlsbD0iI2ZiYmYyNCIgZmlsdGVyPSJ1cmwoI2dsb3cpIiAvPgo8L3N2Zz4K";

export const WebSnifferModal = ({
  show,
  initialUrl,
  onClearInitialUrl,
  onClose,
  onPlay,
  getIpcRenderer,
  logToMain,
  lang = 'id'
}: {
  show: boolean;
  initialUrl?: string | null;
  onClearInitialUrl?: () => void;
  onClose: () => void;
  onPlay: (url: string, referer?: string, title?: string, targetAudioUrl?: string) => void;
  getIpcRenderer: () => any;
  logToMain: (msg: string) => void;
  lang?: Language;
}) => {
  const [tabs, setTabs] = useState<any[]>([{ id: 'default', title: 'New Tab', url: '', favicon: null, canGoBack: false, canGoForward: false, isSniffing: false, isSleeping: false, isLoading: false }]);
  const [tabPreviews, setTabPreviews] = useState<Record<string, string>>({});
  const tabsRef = useRef<any[]>(tabs);
  const [activeTabId, setActiveTabId] = useState('default');
  const activeTabIdRef = useRef('default');
  const [url, setUrl] = useState('');
  const [pageTitle, setPageTitle] = useState('New Tab');
  const [pageFavicon, setPageFavicon] = useState<string | null>(null);
  const [failedFavicons, setFailedFavicons] = useState<Record<string, boolean>>({});
  const [detectedVideos, setDetectedVideos] = useState<DetectedVideo[]>([]);
  const [isSniffing, setIsSniffing] = useState(false);
  const [adBlockEnabled, setAdBlockEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('snifferAdBlockEnabled');
    return saved !== null ? saved === 'true' : true;
  });
  const [popupBlockEnabled, setPopupBlockEnabled] = useState(true);
  const [isMobileMode, setIsMobileMode] = useState(false);
  const [searchEngine, setSearchEngine] = useState<'google' | 'bing' | 'duckduckgo'>(() => {
    const saved = localStorage.getItem('snifferSearchEngine');
    return (saved === 'google' || saved === 'bing' || saved === 'duckduckgo') ? saved : 'google';
  });
  const [showSearchEngineDropdown, setShowSearchEngineDropdown] = useState(false);
  const [homeUrl, setHomeUrl] = useState<string>(() => localStorage.getItem('snifferHomeUrl') || 'https://google.com');
  const [showHomePrompt, setShowHomePrompt] = useState(false);
  const [homePromptInput, setHomePromptInput] = useState('');
  
  // Quick Access management states
  const [quickAccess, setQuickAccess] = useState<{ name: string, url: string }[]>(() => {
    const saved = localStorage.getItem('snifferQuickAccess');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    return [
      { name: 'Google', url: 'https://google.com' },
      { name: 'YouTube', url: 'https://youtube.com' },
      { name: 'Wikipedia', url: 'https://wikipedia.org' },
      { name: 'Archive.org', url: 'https://archive.org' },
      { name: 'Vimeo', url: 'https://vimeo.com' }
    ];
  });
  const [isQuickAccessEditMode, setIsQuickAccessEditMode] = useState(false);
  const [showQuickAccessModal, setShowQuickAccessModal] = useState(false);
  const [quickAccessModalMode, setQuickAccessModalMode] = useState<'add' | 'edit'>('add');
  const [quickAccessEditIndex, setQuickAccessEditIndex] = useState<number | null>(null);
  const [quickAccessName, setQuickAccessName] = useState('');
  const [quickAccessUrl, setQuickAccessUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Record<string, { status: string, percent: number, timemark?: string, error?: string, speed?: number }>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const progressInterval = useRef<NodeJS.Timeout | null>(null);
  const addressBarRef = useRef<HTMLInputElement>(null);
  const keyButtonRef = useRef<HTMLButtonElement>(null);
  const isUserEditingRef = useRef(false);
  const selectAllOnMouseUpRef = useRef(false);
  
  const browserContainerRef = useRef<HTMLDivElement>(null);
  const [sidebarWidth, setSidebarWidth] = useState(350);
  const [isResizing, setIsResizing] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [activeManualDownloads, setActiveManualDownloads] = useState<string[]>([]);
  const [isPulsing, setIsPulsing] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [showLeftSidebar, setShowLeftSidebar] = useState(false);
  const [showHistorySidebar, setShowHistorySidebar] = useState(false);
  const [historyTab, setHistoryTab] = useState<'web' | 'video'>('web');
  const [webHistory, setWebHistory] = useState<any[]>([]);
  const [videoHistory, setVideoHistory] = useState<any[]>([]);
  const [showDownloadSidebar, setShowDownloadSidebar] = useState(false);
  const [showAdblockSidebar, setShowAdblockSidebar] = useState(false);
  const [adblockStats, setAdblockStats] = useState<{ total: number; page: Record<string, number>; recent: any[] }>({ total: 0, page: {}, recent: [] });
  const [showUrlSuggestions, setShowUrlSuggestions] = useState(false);
  const urlSuggestionsRef = useRef<HTMLDivElement>(null);
  const [showBookmarkMenu, setShowBookmarkMenu] = useState(false);
  const [bookmarkContextMenu, setBookmarkContextMenu] = useState<{ x: number, y: number, bookmark: Bookmark } | null>(null);
  const [bookmarkBgContextMenu, setBookmarkBgContextMenu] = useState<{ x: number, y: number } | null>(null);
  const [bookmarkSort, setBookmarkSort] = useState<'a-z' | 'date' | 'manual'>('manual');
  const [folderPrompt, setFolderPrompt] = useState<{ show: boolean, mode: 'create' | 'rename', folderId?: string, initialName?: string, parentId?: string | null }>({ show: false, mode: 'create' });
  const [folderPromptInput, setFolderPromptInput] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<{ show: boolean, mode: 'all' | 'folder', folderId?: string, folderName?: string }>({ show: false, mode: 'all' });
  const [isExtractingYoutube, setIsExtractingYoutube] = useState(false);
  const [youtubeInput, setYoutubeInput] = useState('');
  const [youtubeExtractError, setYoutubeExtractError] = useState<string | null>(null);
  const [filterPreviewVideos, setFilterPreviewVideos] = useState<boolean>(() => {
    const saved = localStorage.getItem('snifferFilterPreviewVideos');
    return saved !== null ? saved === 'true' : true;
  });
  const filterPreviewVideosRef = useRef(filterPreviewVideos);
  useEffect(() => {
    filterPreviewVideosRef.current = filterPreviewVideos;
    localStorage.setItem('snifferFilterPreviewVideos', String(filterPreviewVideos));
  }, [filterPreviewVideos]);

  const [adblockLibInfo, setAdblockLibInfo] = useState<AdblockLibraryInfo | null>(null);
  const [adblockLibStatus, setAdblockLibStatus] = useState<{ status: 'idle' | 'checking' | 'updating' | 'updated' | 'up-to-date' | 'error' | 'cancelled'; message?: string }>({ status: 'idle' });

  const visibleDetectedVideos = useMemo(() => {
    if (!filterPreviewVideos) return detectedVideos;
    return detectedVideos.filter(v => !isMouseOverPreview(v));
  }, [detectedVideos, filterPreviewVideos]);

  const hiddenPreviewCount = useMemo(() => {
    if (!filterPreviewVideos) return 0;
    return detectedVideos.length - visibleDetectedVideos.length;
  }, [detectedVideos.length, visibleDetectedVideos.length, filterPreviewVideos]);

  const isYouTubeUrl = (urlStr?: string): boolean => {
    if (!urlStr) return false;
    return /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=|shorts\/)|youtu\.be\/)/i.test(urlStr);
  };

  const handleSelectYouTubeQuality = (cardKeyUrl: string, formatId: string) => {
    setDetectedVideos(prev => prev.map(v => {
      if (v.url !== cardKeyUrl || !v.qualities || v.qualities.length === 0) return v;
      const chosen = v.qualities.find(q => q.formatId === formatId);
      if (!chosen) return v;
      const sizeSummary = chosen.sizeText ? `${chosen.label} • ${chosen.sizeText}` : chosen.label;
      return {
        ...v,
        url: chosen.videoUrl,
        audioUrl: chosen.hasAudio ? '' : (chosen.audioUrl || ''),
        hasCombinedAudio: Boolean(chosen.hasAudio),
        selectedQualityId: chosen.formatId,
        type: `YOUTUBE [${chosen.label}]`,
        size: sizeSummary,
      };
    }));
  };

  const handleExtractYouTube = async (targetUrl?: string) => {
    const rawTarget = (targetUrl || youtubeInput || url).trim();
    if (!rawTarget) return;

    setYoutubeExtractError(null);
    setIsExtractingYoutube(true);
    try {
      const ipc = getIpcRenderer();
      let res: any = null;

      if (ipc) {
        try {
          res = await ipc.invoke('resolve-youtube-url', rawTarget);
        } catch (e) {
          console.warn('IPC resolve-youtube-url failed:', e);
        }
      }

      if (!res || !res.success) {
        try {
          const resp = await fetch('/api/resolve-youtube', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: rawTarget }),
          });
          res = await resp.json();
        } catch (e) {
          console.warn('Fetch /api/resolve-youtube failed:', e);
        }
      }

      if (res && res.success && (res.videoUrl || res.combinedUrl || (Array.isArray(res.formats) && res.formats.length > 0))) {
        const qualities: YouTubeQualityOption[] = Array.isArray(res.formats) ? res.formats : [];
        const defaultQuality = qualities[0] || null;
        const streamUrl = defaultQuality?.videoUrl || res.videoUrl || res.combinedUrl;
        const resolvedAudioUrl = defaultQuality
          ? (defaultQuality.hasAudio ? '' : (defaultQuality.audioUrl || ''))
          : (res.hasCombinedAudio ? '' : (res.audioUrl || ''));
        const hasCombinedAudio = defaultQuality ? Boolean(defaultQuality.hasAudio) : Boolean(res.hasCombinedAudio);
        const label = defaultQuality?.label || res.formatQuality || 'HD';
        const sizeLabel = defaultQuality?.sizeText ? `${label} • ${defaultQuality.sizeText}` : label;

        const newDetected: DetectedVideo = {
          url: streamUrl,
          type: `YOUTUBE [${label}]`,
          timestamp: Date.now(),
          size: sizeLabel,
          title: res.title || 'YouTube Video',
          audioUrl: resolvedAudioUrl,
          hasCombinedAudio,
          qualities,
          selectedQualityId: defaultQuality?.formatId,
          sourcePageUrl: rawTarget,
        };

        setDetectedVideos(prev => {
          const filtered = prev.filter(v => v.url !== streamUrl && v.url !== rawTarget && v.sourcePageUrl !== rawTarget);
          return [newDetected, ...filtered];
        });
        setShowSidebar(true);
        if (!targetUrl) setYoutubeInput('');
      } else {
        setYoutubeExtractError(res?.error || (lang === 'id' ? 'Tidak ada stream yang ditemukan.' : 'No stream found.'));
      }
    } catch (err: any) {
      console.error('Failed to extract YouTube stream:', err);
      setYoutubeExtractError(err?.message || (lang === 'id' ? 'Gagal mengekstrak video YouTube.' : 'Failed to extract YouTube stream.'));
    } finally {
      setIsExtractingYoutube(false);
    }
  };

  // Password Manager states
  const [credentials, setCredentials] = useState<SavedCredential[]>([]);
  const [pendingCredential, setPendingCredential] = useState<{ url: string; username: string; password: string } | null>(null);
  const [isUpdatePrompt, setIsUpdatePrompt] = useState(false);
  const [showPasswordsSidebar, setShowPasswordsSidebar] = useState(false);
  const [showPasswordsDropdown, setShowPasswordsDropdown] = useState(false);
  const [searchPasswordQuery, setSearchPasswordQuery] = useState('');
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});

  const currentSiteCredentials = useMemo(() => {
    const activeHostname = getHostname(url);
    if (!activeHostname) return [];
    return credentials.filter(c => isMatchingHostname(getHostname(c.url), activeHostname));
  }, [credentials, url]);

  const loadCredentials = useCallback(async () => {
    try {
      const list = await dbService.getCredentials();
      setCredentials(list);
    } catch (e) {
      console.error('Failed to load credentials:', e);
    }
  }, []);

  const handleExportPasswords = useCallback(async () => {
    try {
      const escapeCSVField = (val: string) => {
        if (!val) return '';
        const str = String(val);
        if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvRows = [
        'name,url,username,password,note',
        ...credentials.map(c => {
          const name = escapeCSVField(getHostname(c.url));
          const url = escapeCSVField(c.url);
          const username = escapeCSVField(c.username);
          const password = escapeCSVField(c.password);
          return `${name},${url},${username},${password},`;
        })
      ];

      const csvContent = '\ufeff' + csvRows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const localDate = getLocalDateString();
      const fileName = `nighthub_passwords_${localDate}.csv`;

      const isElectron = !!((window as any).electron || (window as any).require?.('electron'));
      const ipc = (window as any).electron?.ipcRenderer || (window as any).require?.('electron')?.ipcRenderer;

      if (isElectron && ipc && typeof ipc.invoke === 'function') {
        const arrayBuffer = await blob.arrayBuffer();
        let base64;
        if (typeof Buffer !== 'undefined') {
          base64 = Buffer.from(arrayBuffer).toString('base64');
        } else {
          base64 = btoa(new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), ''));
        }
        const res = await ipc.invoke('save-file', {
          fileName,
          data: base64,
          contentType: 'text/csv',
          options: {
            description: lang === 'id' ? 'Berkas CSV Kata Sandi' : 'CSV Passwords Backup',
            accept: { 'text/csv': ['.csv'] }
          }
        });
        if (res && res.success) {
          return;
        } else if (res && res.cancelled) {
          return;
        }
      }

      const webDownloadName = resolveBrowserDownloadName(fileName);
      const urlBlob = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', urlBlob);
      link.setAttribute('download', webDownloadName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(urlBlob);
    } catch (e) {
      console.error('Failed to export passwords:', e);
      alert(lang === 'id' ? 'Gagal mengekspor kata sandi.' : 'Failed to export passwords.');
    }
  }, [credentials, lang]);

  const handleImportPasswords = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv';
    input.onchange = async (e: Event) => {
      const target = e.target as HTMLInputElement;
      if (!target.files || target.files.length === 0) return;
      const file = target.files[0];
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const text = event.target?.result as string;
          if (!text) return;
          
          const parseCSV = (csvText: string) => {
            const lines = csvText.split(/\r?\n/);
            if (lines.length < 2) return [];
            
            const results = [];
            const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
            
            // Find column indices
            const nameIdx = headers.indexOf('name') !== -1 ? headers.indexOf('name') : 0;
            const urlIdx = headers.indexOf('url') !== -1 ? headers.indexOf('url') : 1;
            const userIdx = headers.indexOf('username') !== -1 ? headers.indexOf('username') : 2;
            const passIdx = headers.indexOf('password') !== -1 ? headers.indexOf('password') : 3;

            // Simple CSV line parser that handles quotes
            const parseLine = (line: string) => {
              const fields = [];
              let current = '';
              let inQuotes = false;
              for (let i = 0; i < line.length; i++) {
                const char = line[i];
                if (char === '"') {
                  inQuotes = !inQuotes;
                } else if (char === ',' && !inQuotes) {
                  fields.push(current);
                  current = '';
                } else {
                  current += char;
                }
              }
              fields.push(current);
              return fields.map(f => {
                let s = f.trim();
                if (s.startsWith('"') && s.endsWith('"')) {
                  s = s.slice(1, -1);
                }
                return s;
              });
            };

            for (let i = 1; i < lines.length; i++) {
              const line = lines[i].trim();
              if (!line) continue;
              const fields = parseLine(line);
              if (fields.length === 0) continue;

              const rawUrl = fields[urlIdx] || '';
              const username = fields[userIdx] || '';
              const password = fields[passIdx] || '';
              
              if (rawUrl && (username || password)) {
                results.push({ url: rawUrl, username, password });
              }
            }
            return results;
          };

          const parsed = parseCSV(text);
          if (parsed.length === 0) {
            alert(lang === 'id' ? 'Format CSV tidak valid atau tidak ada data yang bisa diimpor.' : 'Invalid CSV format or no data to import.');
            return;
          }

          // Import into dbService
          const allCreds = await dbService.getCredentials();
          let importedCount = 0;
          let updatedCount = 0;

          for (const item of parsed) {
            const hostname = getHostname(item.url);
            const existing = allCreds.find(c => getHostname(c.url) === hostname && c.username === item.username);
            const now = Date.now();
            
            const credToSave: SavedCredential = {
              id: existing ? existing.id : (Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)),
              url: item.url,
              username: item.username,
              password: item.password,
              createdAt: existing ? existing.createdAt : now,
              updatedAt: now
            };

            await dbService.saveCredential(credToSave);
            if (existing) {
              updatedCount++;
            } else {
              importedCount++;
            }
          }

          await loadCredentials();
          const ipc = getIpcRenderer();
          if (ipc) {
            ipc.send('notify-credentials-changed');
          }
          alert(
            lang === 'id' 
              ? `Berhasil mengimpor! ${importedCount} kata sandi baru ditambahkan, ${updatedCount} diperbarui.`
              : `Import successful! ${importedCount} new passwords added, ${updatedCount} updated.`
          );
        } catch (err) {
          console.error('Failed to parse CSV file:', err);
          alert(lang === 'id' ? 'Gagal menguraikan file CSV.' : 'Failed to parse CSV file.');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }, [loadCredentials, lang]);

  useEffect(() => {
    localStorage.setItem('snifferSearchEngine', searchEngine);
  }, [searchEngine]);

  useEffect(() => {
    if (show && initialUrl && typeof initialUrl === 'string') {
      const targetUrl = initialUrl;
      if (onClearInitialUrl) onClearInitialUrl();

      // Find if active tab is empty or New Tab
      const activeTab = tabsRef.current.find(t => t.id === activeTabIdRef.current);
      const isActiveEmpty = !activeTab || !activeTab.url || activeTab.url === 'nighthub://settings';

      if (isActiveEmpty) {
        setUrl(targetUrl);
        // Navigate current tab
        setTimeout(() => {
          startSniffing(targetUrl);
        }, 150);
      } else {
        // Create new tab with targetUrl and make it active
        handleTabAdd(targetUrl, false);
      }
    }
  }, [show, initialUrl, onClearInitialUrl]);

  const handleSaveHomeAddress = () => {
    if (homePromptInput) {
      let finalUrl = homePromptInput.trim();
      if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
        finalUrl = `https://${finalUrl}`;
      }
      setHomeUrl(finalUrl);
      localStorage.setItem('snifferHomeUrl', finalUrl);
    }
    setShowHomePrompt(false);
  };

  useEffect(() => {
    const loadBookmarksAndHistory = async () => {
      const savedBookmarks = await dbService.getBookmarks();
      setBookmarks(savedBookmarks);
      
      const savedWebHistory = await dbService.getWebHistory();
      setWebHistory(savedWebHistory.sort((a, b) => b.timestamp - a.timestamp));
      
      const savedVideoHistory = await dbService.getVideoHistory();
      setVideoHistory(savedVideoHistory.sort((a, b) => b.timestamp - a.timestamp));

      // Load saved credentials
      await loadCredentials();
    };
    loadBookmarksAndHistory();
  }, [loadCredentials]);

  useEffect(() => {
    const ipc = getIpcRenderer();
    if (ipc) {
      const handleStatsUpdate = (_event: any, stats: any) => {
        if (stats) {
          setAdblockStats(stats);
        }
      };
      const handleLibStatus = (_event: any, payload: any) => {
        if (!payload) return;
        if (payload.info) setAdblockLibInfo(payload.info);
        if (payload.status) {
          let message = '';
          if (payload.status === 'checking') message = lang === 'id' ? 'Memeriksa pembaruan daftar filter...' : 'Checking filter list updates...';
          else if (payload.status === 'updating') message = lang === 'id' ? 'Mengunduh & mengompilasi filter AdBlock terbaru...' : 'Downloading & compiling latest AdBlock filters...';
          else if (payload.status === 'updated') message = lang === 'id' ? 'Library AdBlock berhasil diperbarui.' : 'AdBlock library updated successfully.';
          else if (payload.status === 'up-to-date') message = lang === 'id' ? 'Library AdBlock sudah versi terbaru.' : 'AdBlock library is already up to date.';
          else if (payload.status === 'error') message = payload.error || (lang === 'id' ? 'Gagal memperbarui library AdBlock.' : 'Failed to update AdBlock library.');
          setAdblockLibStatus({ status: payload.status, message });
        }
      };

      ipc.on('adblock-stats-updated', handleStatsUpdate);
      ipc.on('adblock-library-status', handleLibStatus);

      // Fetch initial stats and library info
      ipc.invoke('get-adblock-stats').then((stats: any) => {
        if (stats) {
          setAdblockStats(stats);
        }
      }).catch((e: any) => console.error('Failed to load adblock stats:', e));

      ipc.invoke('get-adblock-library-info').then((info: any) => {
        if (info) setAdblockLibInfo(info);
      }).catch(() => {});

      return () => {
        ipc.off('adblock-stats-updated', handleStatsUpdate);
        ipc.off('adblock-library-status', handleLibStatus);
      };
    }
  }, [getIpcRenderer, lang]);

  const handleCheckAdblockUpdate = async () => {
    const ipc = getIpcRenderer();
    if (!ipc) return;
    setAdblockLibStatus({ status: 'checking', message: lang === 'id' ? 'Memeriksa pembaruan daftar filter...' : 'Checking for filter list updates...' });
    try {
      const res = await ipc.invoke('check-adblock-library-update');
      if (res?.info) setAdblockLibInfo(res.info);
      if (res?.updated) {
        setAdblockLibStatus({ status: 'updated', message: lang === 'id' ? 'Library AdBlock berhasil diperbarui ke versi terbaru!' : 'AdBlock library updated to latest version!' });
      } else if (res?.upToDate) {
        setAdblockLibStatus({ status: 'up-to-date', message: lang === 'id' ? 'Library AdBlock sudah menggunakan versi terbaru.' : 'AdBlock library is already up to date.' });
      } else if (res?.error) {
        setAdblockLibStatus({ status: 'error', message: res.error });
      }
    } catch (e: any) {
      setAdblockLibStatus({ status: 'error', message: e?.message || (lang === 'id' ? 'Gagal memeriksa pembaruan.' : 'Failed to check updates.') });
    }
  };

  const handleForceAdblockUpdate = async () => {
    const ipc = getIpcRenderer();
    if (!ipc) return;
    setAdblockLibStatus({ status: 'updating', message: lang === 'id' ? 'Mengunduh & memperbarui filter AdBlock...' : 'Downloading & updating AdBlock filters...' });
    try {
      const res = await ipc.invoke('update-adblock-library');
      if (res?.info) setAdblockLibInfo(res.info);
      if (res?.updated || res?.success) {
        setAdblockLibStatus({ status: 'updated', message: lang === 'id' ? 'Library AdBlock berhasil diperbarui!' : 'AdBlock library updated successfully!' });
      } else if (res?.error) {
        setAdblockLibStatus({ status: 'error', message: res.error });
      }
    } catch (e: any) {
      setAdblockLibStatus({ status: 'error', message: e?.message || (lang === 'id' ? 'Gagal memperbarui library.' : 'Failed to update library.') });
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      setBookmarkContextMenu(null);
      setBookmarkBgContextMenu(null);
      if (
        urlSuggestionsRef.current && 
        !urlSuggestionsRef.current.contains(event.target as Node) &&
        addressBarRef.current &&
        !addressBarRef.current.contains(event.target as Node)
      ) {
        setShowUrlSuggestions(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  const handleAddBookmark = useCallback(async () => {
    if (!url) return;
    
    // Resolve page title robustly
    let resolvedTitle = pageTitle;
    if (!resolvedTitle || resolvedTitle === 'New Tab' || resolvedTitle === 'Loading...') {
      const cleanUrl = (u: string) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '').toLowerCase();
      const targetClean = cleanUrl(url);
      const matchedTab = tabs.find(t => cleanUrl(t.url) === targetClean);
      if (matchedTab && matchedTab.title && matchedTab.title !== 'New Tab' && matchedTab.title !== 'Loading...') {
        resolvedTitle = matchedTab.title;
      } else {
        resolvedTitle = getHostname(url) || url;
      }
    }

    const newBookmark: Bookmark = {
      id: `bm-${Date.now()}`,
      title: resolvedTitle,
      url: url,
      type: 'link',
      parentId: null,
      createdAt: Date.now(),
      favicon: pageFavicon,
    };
    await dbService.saveBookmark(newBookmark);
    setBookmarks(prev => [...prev, newBookmark]);
  }, [url, pageTitle, pageFavicon, tabs]);

  const getAllUrlsInFolder = useCallback((folderId: string): string[] => {
    let urls: string[] = [];
    const children = bookmarks.filter(b => b.parentId === folderId);
    for (const child of children) {
      if (child.type === 'link' && child.url) {
        urls.push(child.url);
      } else if (child.type === 'folder') {
        urls = urls.concat(getAllUrlsInFolder(child.id));
      }
    }
    return urls;
  }, [bookmarks]);

  const handleDeleteBookmark = async (id: string) => {
    const idsToDelete = new Set<string>([id]);
    
    const collectDescendants = (parentId: string) => {
      const children = bookmarks.filter(b => b.parentId === parentId);
      for (const child of children) {
        idsToDelete.add(child.id);
        if (child.type === 'folder') {
          collectDescendants(child.id);
        }
      }
    };
    
    collectDescendants(id);
    
    for (const deleteId of idsToDelete) {
      await dbService.deleteBookmark(deleteId);
    }
    
    setBookmarks(prev => prev.filter(b => !idsToDelete.has(b.id)));
  };

  const handleCreateFolder = async () => {
    if (!folderPromptInput.trim()) return;
    const newFolder: Bookmark = {
      id: `bm-${Date.now()}`,
      title: folderPromptInput.trim(),
      type: 'folder',
      parentId: folderPrompt.parentId || null,
      createdAt: Date.now(),
    };
    await dbService.saveBookmark(newFolder);
    setBookmarks(prev => [...prev, newFolder]);
    setFolderPrompt({ show: false, mode: 'create' });
    setFolderPromptInput('');
  };

  const handleRenameFolder = async () => {
    if (!folderPromptInput.trim() || !folderPrompt.folderId) return;
    const bm = bookmarks.find(b => b.id === folderPrompt.folderId);
    if (bm) {
      const updated = { ...bm, title: folderPromptInput.trim() };
      await dbService.saveBookmark(updated);
      setBookmarks(prev => prev.map(b => b.id === folderPrompt.folderId ? updated : b));
    }
    setFolderPrompt({ show: false, mode: 'create' });
    setFolderPromptInput('');
  };

  const handleDeleteAllBookmarks = async () => {
    await dbService.clearBookmarks();
    setBookmarks([]);
    setDeleteConfirm({ show: false, mode: 'all' });
    setShowBookmarkMenu(false);
  };

  const handleDeleteFolder = async () => {
    if (!deleteConfirm.folderId) return;
    const allDeletedIds = new Set<string>();
    const collectDeletedIds = (parentId: string) => {
      const children = bookmarks.filter(b => b.parentId === parentId);
      for (const child of children) {
        allDeletedIds.add(child.id);
        if (child.type === 'folder') collectDeletedIds(child.id);
      }
    };
    collectDeletedIds(deleteConfirm.folderId);
    allDeletedIds.add(deleteConfirm.folderId);
    
    for (const id of allDeletedIds) {
      await dbService.deleteBookmark(id);
    }
    
    setBookmarks(prev => prev.filter(b => !allDeletedIds.has(b.id)));
    setDeleteConfirm({ show: false, mode: 'all' });
  };

  const handleReorder = async (draggedId: string, targetId: string, position: 'before' | 'after' | 'inside') => {
    const draggedBm = bookmarks.find(b => b.id === draggedId);
    const targetBm = bookmarks.find(b => b.id === targetId);
    if (!draggedBm || !targetBm) return;

    // RULE: If a link is dragged onto a folder, it is ALWAYS moved inside the folder!
    if (draggedBm.type !== 'folder' && targetBm.type === 'folder') {
      position = 'inside';
    }

    let newParentId = targetBm.parentId;
    if (position === 'inside') {
      if (targetBm.type !== 'folder') return;
      newParentId = targetBm.id;
    }

    let updatedBookmarks: Bookmark[] = [];

    if (draggedBm.type === 'folder') {
      // Folders only reorder among sibling folders
      const folderSiblings = bookmarks
        .filter(b => b.parentId === newParentId && b.id !== draggedId && b.type === 'folder')
        .sort((a, b) => {
          if (a.folderOrder !== undefined && b.folderOrder !== undefined && a.folderOrder !== b.folderOrder) {
            return a.folderOrder - b.folderOrder;
          }
          return a.title.localeCompare(b.title);
        });

      if (position === 'inside') {
        folderSiblings.push({ ...draggedBm, parentId: newParentId });
      } else {
        let targetIndex = folderSiblings.findIndex(b => b.id === targetId);
        if (targetIndex === -1) {
          targetIndex = folderSiblings.length;
        } else if (position === 'after') {
          targetIndex += 1;
        }
        folderSiblings.splice(targetIndex, 0, { ...draggedBm, parentId: newParentId });
      }

      updatedBookmarks = folderSiblings.map((bm, index) => ({
        ...bm,
        folderOrder: index
      }));
    } else {
      // Links only reorder among sibling links
      const linkSiblings = bookmarks
        .filter(b => b.parentId === newParentId && b.id !== draggedId && b.type !== 'folder')
        .sort((a, b) => (a.order ?? 999999) - (b.order ?? 999999) || b.createdAt - a.createdAt);

      if (position === 'inside') {
        linkSiblings.push({ ...draggedBm, parentId: newParentId });
      } else {
        let targetIndex = linkSiblings.findIndex(b => b.id === targetId);
        if (targetIndex === -1) {
          targetIndex = linkSiblings.length;
        } else if (position === 'after') {
          targetIndex += 1;
        }
        linkSiblings.splice(targetIndex, 0, { ...draggedBm, parentId: newParentId });
      }

      updatedBookmarks = linkSiblings.map((bm, index) => ({
        ...bm,
        order: index
      }));
    }

    setBookmarks(prev => {
      const next = [...prev];
      updatedBookmarks.forEach(ub => {
        const idx = next.findIndex(b => b.id === ub.id);
        if (idx !== -1) {
          next[idx] = ub;
        }
      });
      return next;
    });

    setBookmarkSort('manual');

    for (const ub of updatedBookmarks) {
      await dbService.saveBookmark(ub);
    }
  };

  const isDescendant = (folderId: string, potentialParentId: string): boolean => {
    if (folderId === potentialParentId) return true;
    const parent = bookmarks.find(b => b.id === potentialParentId);
    if (!parent || !parent.parentId) return false;
    return isDescendant(folderId, parent.parentId);
  };

  const handleExportBookmarks = () => {
    const renderFolder = (parentId: string | null = null, indent = '    '): string => {
      const items = bookmarks.filter(b => (b.parentId || null) === parentId);
      let html = '';
      for (const item of items) {
        if (item.type === 'folder') {
          html += `${indent}<DT><H3 ADD_DATE="${Math.floor(item.createdAt / 1000)}">${item.title}</H3>\n`;
          html += `${indent}<DL><p>\n`;
          html += renderFolder(item.id, indent + '    ');
          html += `${indent}</DL><p>\n`;
        } else {
          html += `${indent}<DT><A HREF="${item.url}" ADD_DATE="${Math.floor(item.createdAt / 1000)}">${item.title}</A>\n`;
        }
      }
      return html;
    };

    const htmlContent = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
${renderFolder(null)}</DL><p>`;
    const blob = new Blob([htmlContent], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'bookmarks.html';
    a.click();
    setShowBookmarkMenu(false);
  };

  const handleImportBookmarks = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.html';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const text = await file.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, 'text/html');
      
      const newBookmarks: Bookmark[] = [];
      
      const parseNode = (node: Element, parentId: string | null) => {
        const children = Array.from(node.children);
        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          if (child.tagName.toLowerCase() === 'dt') {
            const h3 = Array.from(child.children).find(c => c.tagName.toLowerCase() === 'h3');
            const a = Array.from(child.children).find(c => c.tagName.toLowerCase() === 'a');
            
            if (h3) {
              const folderId = `bm-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
              newBookmarks.push({
                id: folderId,
                title: h3.textContent || 'New Folder',
                type: 'folder',
                parentId,
                createdAt: parseInt(h3.getAttribute('ADD_DATE') || '0') * 1000 || Date.now()
              });
              
              // Find the next sibling that is a DL
              let nextSibling = child.nextElementSibling;
              let parsedDl = false;
              while (nextSibling && nextSibling.tagName.toLowerCase() !== 'dt') {
                if (nextSibling.tagName.toLowerCase() === 'dl') {
                  parseNode(nextSibling, folderId);
                  parsedDl = true;
                  break;
                }
                nextSibling = nextSibling.nextElementSibling;
              }
              
              if (!parsedDl) {
                // Sometimes DL is inside DT
                const innerDl = Array.from(child.children).find(c => c.tagName.toLowerCase() === 'dl');
                if (innerDl) {
                  parseNode(innerDl, folderId);
                }
              }
            } else if (a) {
              newBookmarks.push({
                id: `bm-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                title: a.textContent || a.getAttribute('href') || '',
                url: a.getAttribute('href') || '',
                type: 'link',
                parentId,
                createdAt: parseInt(a.getAttribute('ADD_DATE') || '0') * 1000 || Date.now()
              });
            }
          } else if (child.tagName.toLowerCase() === 'dl') {
             parseNode(child, parentId);
          }
        }
      };
      
      const rootDl = doc.querySelector('dl');
      if (rootDl) {
        parseNode(rootDl, null);
      }
      
      for (const bm of newBookmarks) {
        await dbService.saveBookmark(bm);
      }
      setBookmarks(prev => [...prev, ...newBookmarks]);
      setShowBookmarkMenu(false);
    };
    input.click();
  };

  useEffect(() => {
    activeTabIdRef.current = activeTabId;
    tabsRef.current = tabs;
  }, [activeTabId, tabs]);

  useEffect(() => {
    // Reset/restore progress bar loading state when active tab switches
    if (progressInterval.current) {
      clearInterval(progressInterval.current);
      progressInterval.current = null;
    }
    const activeTab = tabsRef.current.find(t => t.id === activeTabId);
    if (activeTab && activeTab.isLoading && activeTab.url !== 'nighthub://settings') {
      setIsLoading(true);
      setProgress(30);
      progressInterval.current = setInterval(() => {
        setProgress(prev => {
          if (prev >= 90) return prev;
          return prev + Math.random() * 10;
        });
      }, 500);
    } else {
      setIsLoading(false);
      setProgress(0);
    }
  }, [activeTabId]);

  const handleCopy = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 2000);
  };

  useEffect(() => {
    const ipc = getIpcRenderer();
    if (!ipc) return;

    const handleDetected = async (event: any, video: DetectedVideo) => {
      if (!video || !video.url) return;
      if (video.type?.includes('BLOCKED') || video.type?.includes('POPUP') || video.type?.includes('REDIRECT') || video.url === 'about:blank') {
        return;
      }
      setDetectedVideos(prev => {
        const existingIdx = prev.findIndex(v => v.url === video.url);
        if (existingIdx !== -1) {
          // Upgrade existing metadata if preview flag or sizeBytes/duration arrives later
          const existing = prev[existingIdx];
          if ((video.isPreview && !existing.isPreview) || (video.duration && !existing.duration) || (video.sizeBytes && !existing.sizeBytes)) {
            const copy = [...prev];
            copy[existingIdx] = {
              ...existing,
              isPreview: existing.isPreview || video.isPreview,
              duration: existing.duration || video.duration,
              sizeBytes: existing.sizeBytes || video.sizeBytes,
            };
            return copy;
          }
          return prev;
        }
        return [video, ...prev];
      });
      
      if (filterPreviewVideosRef.current && isMouseOverPreview(video)) {
        return;
      }

      const newVideoHistory = {
        id: `vh-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        url: video.url,
        type: video.type,
        title: video.title || pageTitle,
        pageUrl: url,
        timestamp: Date.now()
      };
      await dbService.saveVideoHistory(newVideoHistory);
      setVideoHistory(prev => [newVideoHistory, ...prev]);
    };

    const handleDownloadProgress = (event: any, data: any) => {
      setDownloads(prev => ({
        ...prev,
        [data.url]: data
      }));
    };

    const handleTabPreview = (event: any, data: { tabId: string, preview: string }) => {
      setTabPreviews(prev => ({
        ...prev,
        [data.tabId]: data.preview
      }));
    };

    const handleTitleUpdated = (event: any, data: { tabId: string, title: string }) => {
      const tab = tabsRef.current.find(t => t.id === data.tabId);
      if (tab && tab.url === 'nighthub://settings') return;
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, title: data.title } : t));
      if (activeTabIdRef.current === data.tabId) {
        setPageTitle(data.title);
      }
    };

    const handleFaviconUpdated = async (event: any, data: { tabId: string, favicon: string }) => {
      const tab = tabsRef.current.find(t => t.id === data.tabId);
      if (tab && tab.url === 'nighthub://settings') return;
      setTabs(prev => {
        const newTabs = prev.map(t => t.id === data.tabId ? { ...t, favicon: data.favicon } : t);
        
        // Find the tab to get its URL
        const matchedTab = newTabs.find(t => t.id === data.tabId);
        if (matchedTab && matchedTab.url) {
          // Update bookmark favicon if it exists
          setBookmarks(currentBookmarks => {
            let updated = false;
            const newBookmarks = currentBookmarks.map(bm => {
              if (bm.type === 'link' && bm.url === matchedTab.url && bm.favicon !== data.favicon) {
                updated = true;
                const updatedBm = { ...bm, favicon: data.favicon };
                dbService.saveBookmark(updatedBm).catch(console.error);
                return updatedBm;
              }
              return bm;
            });
            return updated ? newBookmarks : currentBookmarks;
          });
        }
        
        return newTabs;
      });
      
      if (activeTabIdRef.current === data.tabId) {
        setPageFavicon(data.favicon);
      }
    };

    const handleUrlUpdated = (event: any, data: { tabId: string, url: string }) => {
      const tab = tabsRef.current.find(t => t.id === data.tabId);
      if (tab && tab.url === 'nighthub://settings') return;
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, url: data.url } : t));
      if (activeTabIdRef.current === data.tabId) {
        if (document.activeElement !== addressBarRef.current && !isUserEditingRef.current) {
          setUrl(data.url);
        }
      }
    };

    const handleLoadingStart = (event: any, data: { tabId: string }) => {
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, isLoading: true } : t));
      if (activeTabIdRef.current !== data.tabId) return;
      const tab = tabsRef.current.find(t => t.id === data.tabId);
      if (tab && tab.url === 'nighthub://settings') return;
      setIsLoading(true);
      setProgress(10);
      if (progressInterval.current) clearInterval(progressInterval.current);
      progressInterval.current = setInterval(() => {
        setProgress(prev => {
          if (prev >= 90) return prev;
          return prev + Math.random() * 10;
        });
      }, 500);
    };

    const handleLoadingStop = async (event: any, data: { tabId: string }) => {
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, isLoading: false } : t));
      if (activeTabIdRef.current !== data.tabId) return;
      const tab = tabsRef.current.find(t => t.id === data.tabId);
      if (tab && tab.url === 'nighthub://settings') return;
      if (progressInterval.current) clearInterval(progressInterval.current);
      setProgress(100);
      setTimeout(() => {
        setIsLoading(false);
        setProgress(0);
      }, 500);

      // Save to web history
      if (tab && tab.url && tab.url !== 'about:blank' && !tab.url.startsWith('file://')) {
        // Check if URL already exists in history to update it instead of creating duplicate
        const existingIndex = webHistory.findIndex(h => h.url === tab.url);
        
        const newWebHistory = {
          id: existingIndex !== -1 ? webHistory[existingIndex].id : `wh-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          url: tab.url,
          title: tab.title || tab.url,
          favicon: tab.favicon,
          timestamp: Date.now()
        };
        
        await dbService.saveWebHistory(newWebHistory);
        
        setWebHistory(prev => {
          const filtered = prev.filter(h => h.url !== tab.url);
          return [newWebHistory, ...filtered];
        });
      }
    };

    const handleFullscreenChanged = (event: any, isFull: boolean) => {
      setIsFullscreen(isFull);
    };

    const handleManualDownloadProgress = (event: any, data: { id: string, state: string, receivedBytes: number, totalBytes: number }) => {
      setActiveManualDownloads(prev => {
        if (!prev.includes(data.id)) {
          setIsPulsing(true);
          setTimeout(() => setIsPulsing(false), 2000); // Pulse for 2 seconds
          return [...prev, data.id];
        }
        return prev;
      });
    };

    const handleManualDownloadDone = (event: any, data: { id: string, state: string }) => {
      setActiveManualDownloads(prev => prev.filter(id => id !== data.id));
    };

    const handleOpenNewTab = (event: any, data: any) => {
      const newUrl = typeof data === 'string' ? data : data.url;
      const background = typeof data === 'object' ? !!data.background : false;
      const newId = `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const newTab = { id: newId, title: 'Loading...', url: newUrl, favicon: null, isPlaying: false, isMuted: false, canGoBack: false, canGoForward: false, isSniffing: !!newUrl, isSleeping: false, isLoading: !!newUrl };
      setTabs(prev => {
        const activeIdx = prev.findIndex(t => t.id === activeTabIdRef.current);
        if (activeIdx === -1) {
          return [...prev, newTab];
        }
        const newTabs = [...prev];
        newTabs.splice(activeIdx + 1, 0, newTab);
        return newTabs;
      });

      if (!background) {
        setActiveTabId(newId);
        setUrl(newUrl);
        setPageTitle('Loading...');
        setPageFavicon(null);
        setIsSniffing(!!newUrl);
      }
      
      let bounds = null;
      if (browserContainerRef.current) {
        const rect = browserContainerRef.current.getBoundingClientRect();
        let zoomFactor = 1;
        try {
          const webFrame = (window as any).require('electron').webFrame;
          zoomFactor = webFrame.getZoomFactor();
        } catch (e) {}
        bounds = {
          x: Math.round(rect.x * zoomFactor),
          y: Math.round(rect.y * zoomFactor),
          width: Math.round(rect.width * zoomFactor),
          height: Math.round(rect.height * zoomFactor)
        };
      }
      if (!newUrl || background) {
        bounds = { x: -20000, y: -20000, width: 800, height: 600 };
      }
      ipc.send('open-sniffer-browser', newUrl, bounds, newId, background);
    };

    const handleCloseTabFromMenu = (event: any, tabIdToClose: string) => {
      setTabs(prev => {
        const newTabs = prev.filter(t => t.id !== tabIdToClose);
        if (newTabs.length === 0) {
          onClose();
          return prev;
        }
        if (activeTabIdRef.current === tabIdToClose) {
          const closedIndex = prev.findIndex(t => t.id === tabIdToClose);
          const nextTab = newTabs[Math.min(closedIndex, newTabs.length - 1)];
          setActiveTabId(nextTab.id);
          setUrl(nextTab.url);
          setPageTitle(nextTab.title);
          setPageFavicon(nextTab.favicon);
          setIsSniffing(nextTab.isSniffing || false);
          let bounds = null;
          if (!nextTab.isSniffing) {
            bounds = { x: 0, y: 0, width: 0, height: 0 };
          }
          ipc.send('open-sniffer-browser', nextTab.url, bounds, nextTab.id, false, true);
        }
        return newTabs;
      });
      ipc.send('close-sniffer-tab', tabIdToClose);
    };

    const handleCloseOtherTabs = (event: any, keepTabId: string) => {
      setTabs(prev => {
        const tabsToClose = prev.filter(t => t.id !== keepTabId);
        tabsToClose.forEach(t => ipc.send('close-sniffer-tab', t.id));
        
        const keepTab = prev.find(t => t.id === keepTabId);
        if (keepTab && activeTabIdRef.current !== keepTabId) {
          setActiveTabId(keepTab.id);
          setUrl(keepTab.url);
          setPageTitle(keepTab.title);
          setPageFavicon(keepTab.favicon);
          setIsSniffing(keepTab.isSniffing || false);
          let bounds = null;
          if (!keepTab.isSniffing) {
            bounds = { x: 0, y: 0, width: 0, height: 0 };
          }
          ipc.send('open-sniffer-browser', keepTab.url, bounds, keepTab.id, false, true);
        }
        return prev.filter(t => t.id === keepTabId);
      });
    };

    const handleCloseTabsRight = (event: any, targetTabId: string) => {
      setTabs(prev => {
        const targetIndex = prev.findIndex(t => t.id === targetTabId);
        if (targetIndex === -1) return prev;
        
        const tabsToClose = prev.slice(targetIndex + 1);
        tabsToClose.forEach(t => ipc.send('close-sniffer-tab', t.id));
        
        const newTabs = prev.slice(0, targetIndex + 1);
        
        // If active tab was closed, switch to the target tab
        if (tabsToClose.some(t => t.id === activeTabIdRef.current)) {
          const targetTab = prev[targetIndex];
          setActiveTabId(targetTab.id);
          setUrl(targetTab.url);
          setPageTitle(targetTab.title);
          setPageFavicon(targetTab.favicon);
          setIsSniffing(targetTab.isSniffing || false);
          let bounds = null;
          if (!targetTab.isSniffing) {
            bounds = { x: 0, y: 0, width: 0, height: 0 };
          }
          ipc.send('open-sniffer-browser', targetTab.url, bounds, targetTab.id, false, true);
        }
        return newTabs;
      });
    };

    const handleMediaPlaying = (event: any, data: { tabId: string, isPlaying: boolean }) => {
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, isPlaying: data.isPlaying } : t));
    };

    const handleMuteUpdated = (event: any, data: { tabId: string, isMuted: boolean }) => {
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, isMuted: data.isMuted } : t));
    };

    const handleTabSlept = (event: any, tabId: string) => {
      setTabs(prev => prev.map(t => t.id === tabId ? { ...t, isSleeping: true } : t));
    };

    const handleTabAwoken = (event: any, tabId: string) => {
      setTabs(prev => prev.map(t => t.id === tabId ? { ...t, isSleeping: false } : t));
    };

    const handleNavStateUpdated = (event: any, data: { tabId: string, canGoBack: boolean, canGoForward: boolean }) => {
      setTabs(prev => prev.map(t => t.id === data.tabId ? { ...t, canGoBack: data.canGoBack, canGoForward: data.canGoForward } : t));
    };

    const handleSetSearchEngine = (event: any, engine: 'google' | 'bing' | 'duckduckgo') => {
      setSearchEngine(engine);
    };

    const handleEditHomeAddress = () => {
      setHomePromptInput(homeUrl);
      setShowHomePrompt(true);
    };

    const handleResetHomeAddress = () => {
      setHomeUrl('https://pornhub.com');
      localStorage.setItem('snifferHomeUrl', 'https://pornhub.com');
    };

    const handleOpenPasswordsManager = () => {
      setShowPasswordsSidebar(true);
      setShowLeftSidebar(false);
      setShowSidebar(false);
      setShowDownloadSidebar(false);
      setShowHistorySidebar(false);
      setShowAdblockSidebar(false);
    };

    const handleCredentialsUpdated = () => {
      loadCredentials();
    };

    ipc.on('open-passwords-manager', handleOpenPasswordsManager);
    ipc.on('credentials-updated', handleCredentialsUpdated);
    ipc.on('video-detected', handleDetected);
    ipc.on('download-progress', handleDownloadProgress);
    ipc.on('sniffer-tab-preview', handleTabPreview);
    ipc.on('sniffer-title-updated', handleTitleUpdated);
    ipc.on('sniffer-favicon-updated', handleFaviconUpdated);
    ipc.on('sniffer-url-updated', handleUrlUpdated);
    ipc.on('sniffer-loading-start', handleLoadingStart);
    ipc.on('sniffer-loading-stop', handleLoadingStop);
    ipc.on('sniffer-fullscreen-changed', handleFullscreenChanged);
    ipc.on('manual-download-progress', handleManualDownloadProgress);
    ipc.on('manual-download-done', handleManualDownloadDone);
    ipc.on('open-new-tab', handleOpenNewTab);
    ipc.on('close-tab-from-menu', handleCloseTabFromMenu);
    ipc.on('close-other-tabs', handleCloseOtherTabs);
    ipc.on('close-tabs-right', handleCloseTabsRight);
    ipc.on('sniffer-media-playing', handleMediaPlaying);
    ipc.on('sniffer-mute-updated', handleMuteUpdated);
    ipc.on('sniffer-tab-slept', handleTabSlept);
    ipc.on('sniffer-tab-awoken', handleTabAwoken);
    ipc.on('sniffer-nav-state-updated', handleNavStateUpdated);
    ipc.on('set-search-engine', handleSetSearchEngine);
    ipc.on('edit-home-address', handleEditHomeAddress);
    ipc.on('reset-home-address', handleResetHomeAddress);
    
    return () => {
      if (progressInterval.current) clearInterval(progressInterval.current);
      ipc.removeListener('video-detected', handleDetected);
      ipc.removeListener('download-progress', handleDownloadProgress);
      ipc.removeListener('sniffer-tab-preview', handleTabPreview);
      ipc.removeListener('sniffer-title-updated', handleTitleUpdated);
      ipc.removeListener('sniffer-favicon-updated', handleFaviconUpdated);
      ipc.removeListener('sniffer-url-updated', handleUrlUpdated);
      ipc.removeListener('sniffer-loading-start', handleLoadingStart);
      ipc.removeListener('sniffer-loading-stop', handleLoadingStop);
      ipc.removeListener('sniffer-fullscreen-changed', handleFullscreenChanged);
      ipc.removeListener('manual-download-progress', handleManualDownloadProgress);
      ipc.removeListener('manual-download-done', handleManualDownloadDone);
      ipc.removeListener('open-new-tab', handleOpenNewTab);
      ipc.removeListener('close-tab-from-menu', handleCloseTabFromMenu);
      ipc.removeListener('close-other-tabs', handleCloseOtherTabs);
      ipc.removeListener('close-tabs-right', handleCloseTabsRight);
      ipc.removeListener('sniffer-media-playing', handleMediaPlaying);
      ipc.removeListener('sniffer-mute-updated', handleMuteUpdated);
      ipc.removeListener('sniffer-tab-slept', handleTabSlept);
      ipc.removeListener('sniffer-tab-awoken', handleTabAwoken);
      ipc.removeListener('sniffer-nav-state-updated', handleNavStateUpdated);
      ipc.removeListener('set-search-engine', handleSetSearchEngine);
      ipc.removeListener('edit-home-address', handleEditHomeAddress);
      ipc.removeListener('reset-home-address', handleResetHomeAddress);
      ipc.removeListener('open-passwords-manager', handleOpenPasswordsManager);
      ipc.removeListener('credentials-updated', handleCredentialsUpdated);
    };
  }, [getIpcRenderer, homeUrl, loadCredentials]);

  // Handle resizing sidebar
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const newWidth = Math.max(250, Math.min(window.innerWidth - e.clientX, 600));
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Reset fullscreen when modal visibility changes
  useEffect(() => {
    if (show) {
      setIsFullscreen(false);
    }
  }, [show]);

  // Update bounds when container resizes or sidebar resizes
  useEffect(() => {
    const ipc = getIpcRenderer();
    if (!ipc) return;

    if (!show) {
      // Hide the browser view when modal is closed
      ipc.send('update-sniffer-bounds', { x: 0, y: 0, width: 0, height: 0 }, true);
      setIsFullscreen(false);
      return;
    }
    
    if (showHomePrompt || folderPrompt.show || deleteConfirm.show || showQuickAccessModal || !isSniffing) {
      // Hide the browser view when home prompt is open, or not sniffing
      ipc.send('update-sniffer-bounds', { x: 0, y: 0, width: 0, height: 0 }, false);
      return;
    }
    
    const updateBounds = () => {
      if (browserContainerRef.current) {
        const rect = browserContainerRef.current.getBoundingClientRect();
        let zoomFactor = 1;
        try {
          const webFrame = (window as any).require('electron').webFrame;
          zoomFactor = webFrame.getZoomFactor();
        } catch (e) {
          console.error('Failed to get zoom factor', e);
        }
        
        let x = Math.round(rect.x * zoomFactor);
        let y = Math.round(rect.y * zoomFactor);
        let width = Math.round(rect.width * zoomFactor);
        let height = Math.round(rect.height * zoomFactor);
        
        if (isFullscreen) {
          x = 0;
          y = 0;
          width = Math.round(window.innerWidth * zoomFactor);
          height = Math.round(window.innerHeight * zoomFactor);
        } else {
          // Enforce safety floor for y position when not in fullscreen
          // to make absolutely sure the WebContentsView never overlaps the toolbar!
          const safetyYFloor = Math.round(100 * zoomFactor);
          if (y < safetyYFloor && width > 0 && height > 0) {
            const diff = safetyYFloor - y;
            y = safetyYFloor;
            height = Math.max(0, height - diff);
          }
        }
        
        // Use open-sniffer-browser instead of update-sniffer-bounds to recreate sleeping tabs
        const currentTab = tabsRef.current.find(t => t.id === activeTabIdRef.current);
        const tabUrl = currentTab?.url || 'about:blank';
        ipc.send('open-sniffer-browser', tabUrl, { x, y, width, height }, activeTabIdRef.current, false, true);
      }
    };

    updateBounds();
    // Schedule a small delay to make sure any CSS display transitions/layout calculations have fully settled
    const timeoutId = setTimeout(updateBounds, 50);
    window.addEventListener('resize', updateBounds);
    
    const resizeObserver = new ResizeObserver(updateBounds);
    if (browserContainerRef.current) {
      resizeObserver.observe(browserContainerRef.current);
    }

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('resize', updateBounds);
      resizeObserver.disconnect();
    };
  }, [isSniffing, show, sidebarWidth, isFullscreen, showHomePrompt, folderPrompt.show, deleteConfirm.show, showQuickAccessModal, activeTabId, showLeftSidebar, showDownloadSidebar, showHistorySidebar, showAdblockSidebar, showPasswordsSidebar]);

  // Sync AdBlock status to Electron whenever modal opens or setting changes
  useEffect(() => {
    if (show) {
      const ipc = getIpcRenderer();
      if (ipc) {
        ipc.send('set-adblock-enabled', adBlockEnabled);
      }
    }
  }, [show, adBlockEnabled, getIpcRenderer]);

  const toggleAdBlock = () => {
    const newVal = !adBlockEnabled;
    setAdBlockEnabled(newVal);
    localStorage.setItem('snifferAdBlockEnabled', String(newVal));
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('set-adblock-enabled', newVal);
  };

  const togglePopupBlock = () => {
    const newVal = !popupBlockEnabled;
    setPopupBlockEnabled(newVal);
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('set-popupblock-enabled', newVal);
  };

  const toggleMobileMode = () => {
    const newVal = !isMobileMode;
    setIsMobileMode(newVal);
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('set-sniffer-mode', newVal);
  };

  const startSniffing = (targetUrl?: string) => {
    const ipc = getIpcRenderer();
    if (!ipc) return;
    
    let finalUrl = (targetUrl || url).trim();
    if (!finalUrl) return;

    if (finalUrl === 'nighthub://settings') {
      setUrl(finalUrl);
      setIsSniffing(false);
      setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, url: finalUrl, title: lang === 'id' ? 'Pengaturan' : 'Settings', favicon: settingsFavicon, isSniffing: false, isLoading: false } : t));
      setPageTitle(lang === 'id' ? 'Pengaturan' : 'Settings');
      setPageFavicon(settingsFavicon);
      ipc.send('open-sniffer-browser', 'about:blank', { x: 0, y: 0, width: 0, height: 0 }, activeTabId);
      return;
    }

    // Cek apakah inputan itu URL atau cuma kata kunci pencarian
    const isUrl = (str: string) => {
      try {
        new URL(str);
        return true;
      } catch {
        const domainRegex = /^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(:\d+)?(\/.*)?$/;
        const ipRegex = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/;
        const localhostRegex = /^localhost(:\d+)?(\/.*)?$/;
        return domainRegex.test(str) || ipRegex.test(str) || localhostRegex.test(str);
      }
    };

    if (isUrl(finalUrl)) {
      if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
        finalUrl = `https://${finalUrl}`;
      }
    } else {
      // Kalau bukan URL, jadikan pencarian sesuai search engine yang dipilih
      const encodedQuery = encodeURIComponent(finalUrl);
      if (searchEngine === 'google') {
        finalUrl = `https://www.google.com/search?q=${encodedQuery}`;
      } else if (searchEngine === 'bing') {
        finalUrl = `https://www.bing.com/search?q=${encodedQuery}`;
      } else if (searchEngine === 'duckduckgo') {
        finalUrl = `https://duckduckgo.com/?q=${encodedQuery}`;
      }
    }

    setUrl(finalUrl);

    logToMain(`Starting sniffer browser for: ${finalUrl} (AdBlock: ${adBlockEnabled}, PopUpBlock: ${popupBlockEnabled}, MobileMode: ${isMobileMode})`);
    
    ipc.send('set-adblock-enabled', adBlockEnabled);
    ipc.send('set-popupblock-enabled', popupBlockEnabled);
    ipc.send('set-sniffer-mode', isMobileMode);
    
    let bounds = null;
    if (browserContainerRef.current) {
      const rect = browserContainerRef.current.getBoundingClientRect();
      let zoomFactor = 1;
      try {
        const webFrame = (window as any).require('electron').webFrame;
        zoomFactor = webFrame.getZoomFactor();
      } catch (e) {
        console.error('Failed to get zoom factor', e);
      }

      bounds = {
        x: Math.round(rect.x * zoomFactor),
        y: Math.round(rect.y * zoomFactor),
        width: Math.round(rect.width * zoomFactor),
        height: Math.round(rect.height * zoomFactor)
      };
    }

    ipc.send('open-sniffer-browser', finalUrl, bounds, activeTabId);
    setIsSniffing(true);
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, isSniffing: true, isLoading: true } : t));
  };

  const stopSniffing = () => {
    const ipc = getIpcRenderer();
    if (!ipc) return;
    
    ipc.send('close-sniffer-browser');
    setIsSniffing(false);
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, isSniffing: false, isLoading: false } : t));
  };

  const goBack = () => {
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('sniffer-go-back');
  };

  const goForward = () => {
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('sniffer-go-forward');
  };

  const reloadSniffer = (ignoreCache: boolean = false) => {
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('sniffer-reload', ignoreCache);
  };

  const handleDownload = (video: DetectedVideo) => {
    const ipc = getIpcRenderer();
    if (!ipc) return;
    
    // Bersihin judul dari karakter yang dilarang di nama file OS
    const rawTitle = video.title || pageTitle;
    let safeTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '_').trim();
    if (!safeTitle) safeTitle = 'Video';
    
    // Ambil resolusi dari tipe video kalau ada (misal: 1080p)
    const resMatch = video.type.match(/\[(.*?)\]/);
    const resolution = resMatch ? `_${resMatch[1]}` : '';
    
    // Tambahin 4 digit timestamp biar kalau ada banyak video di satu halaman namanya nggak bentrok
    const timeSuffix = new Date(video.timestamp).getTime().toString().slice(-4);
    
    const defaultName = `${safeTitle}${resolution}_${timeSuffix}.mp4`;
    
    // Ambil semua video m3u8 terdeteksi untuk dikirim ke backend
    const allDetectedM3u8s = detectedVideos
      .filter(v => v.url && v.url.includes('.m3u8'))
      .map(v => ({ url: v.url, timestamp: v.timestamp }));

    const audioArg = video.hasCombinedAudio ? '__COMBINED__' : video.audioUrl;
    ipc.send('download-hls', video.url, defaultName, url, activeTabId, allDetectedM3u8s, audioArg); // Pass current page url as referer, activeTabId, similar URLs, and audioUrl
  };

  const handleCancelDownload = (url: string) => {
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('cancel-download', url);
  };

  const handleClose = () => {
    onClose();
  };

  const handleTabClick = useCallback((id: string) => {
    activeTabIdRef.current = id;
    setActiveTabId(id);
    const tab = tabsRef.current.find(t => t.id === id);
    if (tab) {
      setUrl(tab.url);
      setPageTitle(tab.title);
      setPageFavicon(tab.favicon);
      setIsSniffing(tab.isSniffing || false);

      const isBlankTab = !tab.url || tab.url.trim() === '' || tab.url === 'about:blank';
      if (isBlankTab) {
        setTimeout(() => {
          addressBarRef.current?.focus();
          if (tab.url) {
            addressBarRef.current?.select();
          }
        }, 50);
      } else {
        if (addressBarRef.current) {
          addressBarRef.current.blur();
        }
        setShowUrlSuggestions(false);
      }

      const ipc = getIpcRenderer();
      if (ipc) {
        let bounds = null;
        if (browserContainerRef.current) {
          const rect = browserContainerRef.current.getBoundingClientRect();
          let zoomFactor = 1;
          try {
            const webFrame = (window as any).require('electron').webFrame;
            zoomFactor = webFrame.getZoomFactor();
          } catch (e) {}
          bounds = {
            x: Math.round(rect.x * zoomFactor),
            y: Math.round(rect.y * zoomFactor),
            width: Math.round(rect.width * zoomFactor),
            height: Math.round(rect.height * zoomFactor)
          };
        }
        if (!tab.isSniffing || isBlankTab) {
          bounds = { x: 0, y: 0, width: 0, height: 0 };
        }
        const targetUrlForIpc = tab.url === 'nighthub://settings' ? 'about:blank' : tab.url;
        ipc.send('open-sniffer-browser', targetUrlForIpc, bounds, id, false, true);
        if (isBlankTab) {
          ipc.send('focus-main-window');
        }
      }
    }
  }, [getIpcRenderer]);

  const handleTabClose = useCallback((id: string, e?: React.MouseEvent | KeyboardEvent) => {
    if (e) e.stopPropagation();
    const currentTabs = tabsRef.current;
    if (currentTabs.length <= 1) {
      handleClose();
      return;
    }
    
    const newTabs = currentTabs.filter(t => t.id !== id);
    setTabs(newTabs);
    
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('close-sniffer-tab', id);

    if (activeTabIdRef.current === id) {
      const remainingTabs = currentTabs.filter(t => t.id !== id);
      if (remainingTabs.length > 0) {
        handleTabClick(remainingTabs[remainingTabs.length - 1].id);
      }
    }
  }, [getIpcRenderer, handleClose, handleTabClick]);

  const handleTabMuteToggle = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const ipc = getIpcRenderer();
    if (ipc) ipc.send('toggle-sniffer-mute', id);
  };

  const handleTabReorder = (draggedId: string, targetId: string) => {
    setTabs(prev => {
      const draggedIndex = prev.findIndex(t => t.id === draggedId);
      const targetIndex = prev.findIndex(t => t.id === targetId);
      if (draggedIndex === -1 || targetIndex === -1) return prev;
      const newTabs = [...prev];
      const [draggedItem] = newTabs.splice(draggedIndex, 1);
      newTabs.splice(targetIndex, 0, draggedItem);
      return newTabs;
    });
  };

  const handleTabAdd = useCallback((url: string = '', background: boolean = false) => {
    const newId = `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const newTab = { id: newId, title: url ? 'Loading...' : 'New Tab', url: url, favicon: null, isPlaying: false, isMuted: false, isSniffing: !!url, isSleeping: false, isLoading: !!url };
    setTabs(prev => {
      const activeIdx = prev.findIndex(t => t.id === activeTabIdRef.current);
      if (activeIdx === -1) {
        return [...prev, newTab];
      }
      const newTabs = [...prev];
      newTabs.splice(activeIdx + 1, 0, newTab);
      return newTabs;
    });
    
    if (!background) {
      activeTabIdRef.current = newId;
      setActiveTabId(newId);
      setUrl(url);
      setPageTitle(url ? 'Loading...' : 'New Tab');
      setPageFavicon(null);
      setIsSniffing(!!url);
    }

    const ipc = getIpcRenderer();
    if (ipc) {
      let bounds = null;
      if (browserContainerRef.current) {
        const rect = browserContainerRef.current.getBoundingClientRect();
        let zoomFactor = 1;
        try {
          const webFrame = (window as any).require('electron').webFrame;
          zoomFactor = webFrame.getZoomFactor();
        } catch (e) {}
        bounds = {
          x: Math.round(rect.x * zoomFactor),
          y: Math.round(rect.y * zoomFactor),
          width: Math.round(rect.width * zoomFactor),
          height: Math.round(rect.height * zoomFactor)
        };
      }
      if (!url) {
        bounds = { x: 0, y: 0, width: 0, height: 0 };
      }
      const targetUrlForIpc = url === 'nighthub://settings' ? 'about:blank' : url;
      ipc.send('open-sniffer-browser', targetUrlForIpc, bounds, newId, background);
    }
    
    if (!background && !url) {
      setTimeout(() => {
        addressBarRef.current?.focus();
        addressBarRef.current?.select();
      }, 50);
      if (ipc) {
        ipc.send('focus-main-window');
      }
    } else {
      if (addressBarRef.current) {
        addressBarRef.current.blur();
      }
      setShowUrlSuggestions(false);
    }
  }, [getIpcRenderer]);

  const handleDuplicateTab = useCallback((targetId?: string, overrideUrl?: string) => {
    const tabToDuplicateId = targetId || activeTabIdRef.current;
    const tabToDuplicate = tabsRef.current.find(t => t.id === tabToDuplicateId);
    if (!tabToDuplicate) return;

    const dupUrl = overrideUrl !== undefined && overrideUrl !== '' ? overrideUrl : (tabToDuplicate.url || '');
    const newId = `tab-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const newTab = {
      id: newId,
      title: tabToDuplicate.title || (dupUrl ? 'Loading...' : 'New Tab'),
      url: dupUrl,
      favicon: tabToDuplicate.favicon || null,
      isPlaying: false,
      isMuted: false,
      canGoBack: false,
      canGoForward: false,
      isSniffing: tabToDuplicate.isSniffing || !!dupUrl,
      isSleeping: false,
      isLoading: !!dupUrl
    };

    setTabs(prev => {
      const activeIdx = prev.findIndex(t => t.id === tabToDuplicateId);
      if (activeIdx === -1) {
        return [...prev, newTab];
      }
      const newTabs = [...prev];
      newTabs.splice(activeIdx + 1, 0, newTab);
      return newTabs;
    });

    // Langsung menuju ke Tab hasil duplikat
    activeTabIdRef.current = newId;
    setActiveTabId(newId);
    setUrl(dupUrl);
    setPageTitle(newTab.title);
    setPageFavicon(newTab.favicon);
    setIsSniffing(newTab.isSniffing);
    const isBlank = !dupUrl || dupUrl.trim() === '' || dupUrl === 'about:blank';
    if (isBlank) {
      setTimeout(() => {
        addressBarRef.current?.focus();
        addressBarRef.current?.select();
      }, 50);
      const ipc = getIpcRenderer();
      if (ipc) {
        ipc.send('focus-main-window');
      }
    } else {
      if (addressBarRef.current) {
        addressBarRef.current.blur();
      }
      setShowUrlSuggestions(false);
    }

    const ipc = getIpcRenderer();
    if (ipc) {
      let bounds = null;
      if (browserContainerRef.current) {
        const rect = browserContainerRef.current.getBoundingClientRect();
        let zoomFactor = 1;
        try {
          const webFrame = (window as any).require('electron').webFrame;
          zoomFactor = webFrame.getZoomFactor();
        } catch (e) {}
        bounds = {
          x: Math.round(rect.x * zoomFactor),
          y: Math.round(rect.y * zoomFactor),
          width: Math.round(rect.width * zoomFactor),
          height: Math.round(rect.height * zoomFactor)
        };
      }
      if (!dupUrl || !newTab.isSniffing) {
        bounds = { x: 0, y: 0, width: 0, height: 0 };
      }
      const targetUrlForIpc = dupUrl === 'nighthub://settings' ? 'about:blank' : dupUrl;
      ipc.send('open-sniffer-browser', targetUrlForIpc, bounds, newId, false);
    }
  }, [getIpcRenderer]);

  const handleOpenSettingsTab = () => {
    // Check if settings tab is already open, if so just activate it
    const existingSettingsTab = tabs.find(t => t.url === 'nighthub://settings');
    if (existingSettingsTab) {
      handleTabClick(existingSettingsTab.id);
      return;
    }

    const newId = `tab-settings-${Date.now()}`;
    const newTab = { 
      id: newId, 
      title: lang === 'id' ? 'Pengaturan' : 'Settings', 
      url: 'nighthub://settings', 
      favicon: settingsFavicon, 
      isPlaying: false, 
      isMuted: false, 
      isSniffing: false, 
      isSleeping: false 
    };
    setTabs(prev => {
      const activeIdx = prev.findIndex(t => t.id === activeTabIdRef.current);
      if (activeIdx === -1) {
        return [...prev, newTab];
      }
      const newTabs = [...prev];
      newTabs.splice(activeIdx + 1, 0, newTab);
      return newTabs;
    });
    setActiveTabId(newId);
    setUrl('nighthub://settings');
    setPageTitle(lang === 'id' ? 'Pengaturan' : 'Settings');
    setPageFavicon(settingsFavicon);
    setIsSniffing(false);
    if (addressBarRef.current) {
      addressBarRef.current.blur();
    }
    setShowUrlSuggestions(false);

    const ipc = getIpcRenderer();
    if (ipc) {
      ipc.send('open-sniffer-browser', 'about:blank', { x: 0, y: 0, width: 0, height: 0 }, newId, false);
    }
  };

  // Synchronize suggestions with Electron transparent frameless window
  useEffect(() => {
    const ipc = getIpcRenderer();
    if (!ipc) return;

    const updateSuggestionsMenu = () => {
      // Microsoft Edge approach:
      // Suggestions are only shown when user actively types/edits, or when text differs from loaded URL, or when explicitly summoned.
      const currentTab = tabs.find(t => t.id === activeTabId);
      const isCleanTabUrl = currentTab?.url && currentTab.url !== 'about:blank' && url.trim() === currentTab.url.trim();
      const shouldShow = showUrlSuggestions && show && url.trim() !== '' && (!isCleanTabUrl || isUserEditingRef.current);

      if (shouldShow) {
        const addressBar = addressBarRef.current;
        if (addressBar) {
          const rect = addressBar.getBoundingClientRect();
          ipc.send('show-suggestions-menu', {
            bounds: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height
            },
            url,
            searchEngine,
            webHistory,
            lang
          });
        }
      } else {
        ipc.send('hide-suggestions-menu');
      }
    };

    updateSuggestionsMenu();

    window.addEventListener('resize', updateSuggestionsMenu);
    return () => {
      window.removeEventListener('resize', updateSuggestionsMenu);
    };
  }, [showUrlSuggestions, url, searchEngine, webHistory, lang, show, getIpcRenderer, activeTabId, tabs]);

  // Handle suggestion selection from the frameless suggestions window
  useEffect(() => {
    const ipc = getIpcRenderer();
    if (!ipc) return;

    const handleSelectSuggestion = (event: any, targetUrl: string) => {
      isUserEditingRef.current = false;
      setUrl(targetUrl);
      setShowUrlSuggestions(false);
      setTimeout(() => {
        startSniffing(targetUrl);
      }, 50);
    };

    ipc.on('select-suggestion', handleSelectSuggestion);
    return () => {
      ipc.off('select-suggestion', handleSelectSuggestion);
    };
  }, [getIpcRenderer, startSniffing]);

  // Listen for 'password-submitted' event from Electron main process
  useEffect(() => {
    const ipc = getIpcRenderer();
    if (!ipc) return;

    const handlePasswordSubmitted = async (_event: any, data: { url: string; username: string; password: string }) => {
      if (!data || !data.password) return;

      const hostname = getHostname(data.url);
      const allCreds = await dbService.getCredentials();
      const existing = allCreds.find(c => isMatchingHostname(getHostname(c.url), hostname) && c.username === data.username);

      if (existing) {
        setIsUpdatePrompt(true);
      } else {
        setIsUpdatePrompt(false);
      }

      setPendingCredential(data);
    };

    ipc.on('password-submitted', handlePasswordSubmitted);
    return () => {
      ipc.off('password-submitted', handlePasswordSubmitted);
    };
  }, [getIpcRenderer]);

  // Focus address bar whenever a blank tab is active or created
  useEffect(() => {
    if (!show) return;
    const currentActiveTab = tabsRef.current.find(t => t.id === activeTabId);
    const isBlank = !currentActiveTab || !currentActiveTab.url || currentActiveTab.url.trim() === '' || currentActiveTab.url === 'about:blank';

    if (isBlank) {
      const timer = setTimeout(() => {
        addressBarRef.current?.focus();
        if (currentActiveTab?.url) {
          addressBarRef.current?.select();
        }
      }, 50);

      const ipc = getIpcRenderer();
      if (ipc) {
        ipc.send('focus-main-window');
      }
      return () => clearTimeout(timer);
    } else {
      if (document.activeElement !== addressBarRef.current && !isUserEditingRef.current) {
        setShowUrlSuggestions(false);
      }
    }
  }, [show, activeTabId]);

  const handleNextTab = useCallback(() => {
    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0) return;
    const currentActiveId = activeTabIdRef.current;
    let currentIndex = currentTabs.findIndex(t => t.id === currentActiveId);
    if (currentIndex === -1) currentIndex = 0;
    const nextIndex = (currentIndex + 1) % currentTabs.length;
    handleTabClick(currentTabs[nextIndex].id);
  }, [handleTabClick]);

  const handlePrevTab = useCallback(() => {
    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0) return;
    const currentActiveId = activeTabIdRef.current;
    let currentIndex = currentTabs.findIndex(t => t.id === currentActiveId);
    if (currentIndex === -1) currentIndex = 0;
    const prevIndex = (currentIndex - 1 + currentTabs.length) % currentTabs.length;
    handleTabClick(currentTabs[prevIndex].id);
  }, [handleTabClick]);

  const tabShortcutsRef = useRef({
    handleNextTab,
    handlePrevTab,
    handleDuplicateTab,
    handleTabAdd,
    handleTabClose,
    handleAddBookmark,
    reloadSniffer,
    showHistorySidebar,
    setShowHistorySidebar,
    setShowLeftSidebar,
    setShowSidebar,
    setShowDownloadSidebar,
    setShowPasswordsSidebar,
  });

  useEffect(() => {
    tabShortcutsRef.current = {
      handleNextTab,
      handlePrevTab,
      handleDuplicateTab,
      handleTabAdd,
      handleTabClose,
      handleAddBookmark,
      reloadSniffer,
      showHistorySidebar,
      setShowHistorySidebar,
      setShowLeftSidebar,
      setShowSidebar,
      setShowDownloadSidebar,
      setShowPasswordsSidebar,
    };
  });

  // Keyboard shortcuts (Ctrl+T, Ctrl+W, Ctrl+Shift+K, Ctrl+Tab, etc.)
  useEffect(() => {
    if (!show) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Tab management shortcuts must ALWAYS work, even when cursor is active inside the Address bar or search inputs
      
      // 1. Shortcut Ctrl+Shift+K to duplicate active tab
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        tabShortcutsRef.current.handleDuplicateTab(activeTabIdRef.current);
        return;
      }

      // 2. Shortcut Ctrl+T to create new blank tab and focus Address bar
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        e.stopPropagation();
        tabShortcutsRef.current.handleTabAdd();
        return;
      }

      // 3. Shortcut Ctrl+W to close active tab
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        e.stopPropagation();
        tabShortcutsRef.current.handleTabClose(activeTabIdRef.current, e);
        return;
      }

      // 4. Shortcut Ctrl+Tab / Ctrl+Shift+Tab to switch tabs
      if ((e.ctrlKey || e.metaKey) && (e.key === 'Tab' || e.code === 'Tab')) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          tabShortcutsRef.current.handlePrevTab();
        } else {
          tabShortcutsRef.current.handleNextTab();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        const ipc = getIpcRenderer();
        if (ipc) {
          ipc.send('show-find-view');
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        tabShortcutsRef.current.handleAddBookmark();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        const newState = !tabShortcutsRef.current.showHistorySidebar;
        tabShortcutsRef.current.setShowHistorySidebar(newState);
        if (newState) {
          tabShortcutsRef.current.setShowLeftSidebar(false);
          tabShortcutsRef.current.setShowSidebar(false);
          tabShortcutsRef.current.setShowDownloadSidebar(false);
          tabShortcutsRef.current.setShowPasswordsSidebar(false);
        }
        return;
      }

      // Shortcut Ctrl+L or Alt+D to focus and select address bar
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') || (e.altKey && e.key.toLowerCase() === 'd')) {
        e.preventDefault();
        isUserEditingRef.current = false;
        setShowUrlSuggestions(false);
        addressBarRef.current?.focus();
        addressBarRef.current?.select();
        return;
      }

      // Shortcut F5 or Ctrl+R to reload active page (even when Address bar or search input is focused/selected)
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
        e.preventDefault();
        e.stopPropagation();
        const isHardReload = e.shiftKey || (e.ctrlKey && e.key === 'F5');
        tabShortcutsRef.current.reloadSniffer(isHardReload);
        return;
      }

      // Single-key shortcuts should NOT trigger when user is typing in inputs or textareas
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        const ipc = getIpcRenderer();
        if (ipc) {
          ipc.send('sniffer-toggle-video-fullscreen', activeTabIdRef.current);
        }
        return;
      }
    };
    
    window.addEventListener('keydown', handleKeyDown, true);
    
    const ipc = getIpcRenderer();
    
    const onIpcCloseTab = (e: any, tabId?: string) => {
      const targetId = tabId || activeTabIdRef.current;
      if (targetId) tabShortcutsRef.current.handleTabClose(targetId);
    };
    const onIpcNewTab = () => tabShortcutsRef.current.handleTabAdd();
    const onIpcDuplicateTab = (e: any, tabId?: string, overrideUrl?: string) => {
      const targetId = tabId || activeTabIdRef.current;
      tabShortcutsRef.current.handleDuplicateTab(targetId, overrideUrl);
    };
    const onIpcNextTab = () => tabShortcutsRef.current.handleNextTab();
    const onIpcPrevTab = () => tabShortcutsRef.current.handlePrevTab();
    const onIpcFocusAddressBar = () => {
      isUserEditingRef.current = false;
      setShowUrlSuggestions(false);
      addressBarRef.current?.focus();
      addressBarRef.current?.select();
    };

    if (ipc) {
      ipc.on('sniffer-shortcut-close-tab', onIpcCloseTab);
      ipc.on('sniffer-shortcut-new-tab', onIpcNewTab);
      ipc.on('sniffer-shortcut-duplicate-tab', onIpcDuplicateTab);
      ipc.on('sniffer-shortcut-next-tab', onIpcNextTab);
      ipc.on('sniffer-shortcut-prev-tab', onIpcPrevTab);
      ipc.on('sniffer-shortcut-focus-address-bar', onIpcFocusAddressBar);
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (ipc) {
        ipc.removeListener('sniffer-shortcut-close-tab', onIpcCloseTab);
        ipc.removeListener('sniffer-shortcut-new-tab', onIpcNewTab);
        ipc.removeListener('sniffer-shortcut-duplicate-tab', onIpcDuplicateTab);
        ipc.removeListener('sniffer-shortcut-next-tab', onIpcNextTab);
        ipc.removeListener('sniffer-shortcut-prev-tab', onIpcPrevTab);
        ipc.removeListener('sniffer-shortcut-focus-address-bar', onIpcFocusAddressBar);
      }
    };
  }, [show, getIpcRenderer]);

  const rootBookmarks = useMemo(() => {
    const rawRoots = bookmarks.filter(b => !b.parentId);
    return sortBookmarks(rawRoots, bookmarkSort);
  }, [bookmarks, bookmarkSort]);

  const activeTab = useMemo(() => tabs.find(t => t.id === activeTabId), [tabs, activeTabId]);
  const canGoBack = activeTab?.canGoBack || false;
  const canGoForward = activeTab?.canGoForward || false;

  return (
    <div className={`absolute inset-0 z-[100] bg-transparent dark:bg-transparent flex flex-col overflow-hidden ${isResizing ? 'select-none' : ''} ${!show ? 'hidden' : ''}`}>
      {!isFullscreen && (
        <div className="flex-none bg-transparent flex flex-col relative z-50">
          <TitleBar 
            isSnifferOpen={true}
            tabs={tabs}
            activeTabId={activeTabId}
            onTabClick={handleTabClick}
            onTabClose={handleTabClose}
            onTabAdd={handleTabAdd}
            onTabMuteToggle={handleTabMuteToggle}
            onTabReorder={handleTabReorder}
            onTabContextMenu={(id, isActive) => {
              const ipc = getIpcRenderer();
              if (ipc) ipc.send('show-tab-context-menu', { tabId: id, isActive });
            }}
            onTitleBarContextMenu={() => {
              const ipc = getIpcRenderer();
              if (ipc) ipc.send('show-titlebar-context-menu');
            }}
            tabPreviews={tabPreviews}
            lang={lang}
          />
          <div className="flex flex-col bg-white/60 dark:bg-zinc-700/40 backdrop-blur-md relative z-10">
            <div className="p-2 flex items-center gap-2 relative">

            {/* Progress Bar Removed */}
            
            <div className="flex items-center gap-1">
            <button 
              onClick={goBack}
              disabled={!isSniffing || !canGoBack}
              className="p-2 bg-transparent hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-20 disabled:hover:bg-transparent disabled:hover:text-zinc-700 dark:disabled:hover:text-zinc-300 disabled:cursor-default text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg transition-colors"
              title={lang === 'id' ? 'Kembali' : 'Back'}
            >
              <ArrowLeft size={16} />
            </button>
            <button 
              onClick={goForward}
              disabled={!isSniffing || !canGoForward}
              className="p-2 bg-transparent hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-20 disabled:hover:bg-transparent disabled:hover:text-zinc-700 dark:disabled:hover:text-zinc-300 disabled:cursor-default text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg transition-colors"
              title={lang === 'id' ? 'Maju' : 'Forward'}
            >
              <ArrowRight size={16} />
            </button>
            <button 
              onClick={() => reloadSniffer()}
              disabled={!isSniffing}
              className="p-2 bg-transparent hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg transition-colors"
              title={lang === 'id' ? 'Muat Ulang' : 'Reload'}
            >
              <RefreshCw size={16} />
            </button>
            <button
              onClick={(e) => {
                if (e.ctrlKey) {
                  handleTabAdd(homeUrl);
                } else {
                  startSniffing(homeUrl);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                const ipc = getIpcRenderer();
                if (ipc) {
                  ipc.send('show-home-context-menu');
                }
              }}
              className="p-2 bg-transparent hover:bg-black/10 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg transition-colors"
              title={lang === 'id' ? 'Beranda (Ctrl+Klik untuk tab baru)' : 'Home (Ctrl+Click to open in new tab)'}
            >
              <Home size={16} />
            </button>
          </div>

          <div className="flex-1 relative flex items-center">
            <div className="absolute left-4 text-zinc-500 pointer-events-none">
              {activeTab?.url === 'nighthub://settings' || pageFavicon === settingsFavicon ? (
                <img src={nighthubFavicon} alt="favicon" className="w-4.5 h-4.5 object-contain rounded-sm" />
              ) : (pageFavicon && !failedFavicons[pageFavicon]) ? (
                <img 
                  src={pageFavicon} 
                  alt="favicon" 
                  onError={() => {
                    if (pageFavicon) {
                      setFailedFavicons(prev => ({ ...prev, [pageFavicon]: true }));
                    }
                  }}
                  className="w-4 h-4 object-contain" 
                />
              ) : (
                <Globe size={14} />
              )}
            </div>
            <input 
              ref={addressBarRef}
              type="text" 
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                isUserEditingRef.current = true;
                setShowUrlSuggestions(true);
              }}
              onMouseDown={() => {
                const ipc = getIpcRenderer();
                if (ipc) {
                  ipc.send('focus-main-window');
                }
                if (document.activeElement !== addressBarRef.current) {
                  selectAllOnMouseUpRef.current = true;
                } else {
                  selectAllOnMouseUpRef.current = false;
                }
              }}
              onFocus={() => {
                const ipc = getIpcRenderer();
                if (ipc) {
                  ipc.send('focus-main-window');
                }
                isUserEditingRef.current = false;
                // Microsoft Edge approach: do NOT open suggestions on focus of existing URL
                setShowUrlSuggestions(false);
                if (selectAllOnMouseUpRef.current) {
                  setTimeout(() => {
                    if (document.activeElement === addressBarRef.current) {
                      addressBarRef.current?.select();
                    }
                  }, 0);
                }
              }}
              onClick={(e) => {
                if (selectAllOnMouseUpRef.current) {
                  e.currentTarget.select();
                  selectAllOnMouseUpRef.current = false;
                }
              }}
              onBlur={() => {
                selectAllOnMouseUpRef.current = false;
                setTimeout(() => {
                  if (document.activeElement !== addressBarRef.current) {
                    setShowUrlSuggestions(false);
                    const ipc = getIpcRenderer();
                    if (ipc) {
                      ipc.send('hide-suggestions-menu');
                    }
                    // Microsoft Edge approach: if user edited without navigating, restore tab's original URL
                    if (isUserEditingRef.current) {
                      isUserEditingRef.current = false;
                      const currentTab = tabs.find(t => t.id === activeTabId);
                      if (currentTab?.url && currentTab.url !== 'about:blank') {
                        setUrl(currentTab.url);
                      }
                    }
                  }
                }, 150);
              }}
              onKeyDown={(e) => {
                if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
                  e.preventDefault();
                  e.stopPropagation();
                  const isHardReload = e.shiftKey || (e.ctrlKey && e.key === 'F5');
                  reloadSniffer(isHardReload);
                  return;
                }
                if (e.key === 'ArrowDown') {
                  if (!showUrlSuggestions && url.trim() !== '') {
                    e.preventDefault();
                    setShowUrlSuggestions(true);
                  }
                } else if (e.key === 'Enter') {
                  setShowUrlSuggestions(false);
                  isUserEditingRef.current = false;
                  const ipc = getIpcRenderer();
                  if (ipc) {
                    ipc.send('hide-suggestions-menu');
                  }
                  addressBarRef.current?.blur();
                  if (e.ctrlKey) {
                    let formattedUrl = url.trim();
                    if (!formattedUrl.includes('.')) {
                      formattedUrl = `${formattedUrl}.com`;
                    }
                    startSniffing(formattedUrl);
                  } else {
                    startSniffing();
                  }
                } else if (e.key === 'Escape') {
                  const ipc = getIpcRenderer();
                  if (showUrlSuggestions) {
                    e.preventDefault();
                    setShowUrlSuggestions(false);
                    if (ipc) {
                      ipc.send('hide-suggestions-menu');
                    }
                    const currentTab = tabs.find(t => t.id === activeTabId);
                    if (currentTab?.url) {
                      setUrl(currentTab.url);
                    }
                    isUserEditingRef.current = false;
                    addressBarRef.current?.select();
                  } else {
                    addressBarRef.current?.blur();
                    if (ipc) {
                      ipc.send('focus-active-view');
                    }
                  }
                }
              }}
              placeholder={`Search ${searchEngine.charAt(0).toUpperCase() + searchEngine.slice(1)} or type a URL`}
              className="w-full bg-white dark:bg-zinc-700/50 text-zinc-700 dark:text-zinc-300 text-sm pl-10 pr-36 py-2 rounded-full border border-zinc-400/30 dark:border-white/5 focus:border-zinc-500/40 dark:focus:border-zinc-500/40 focus:outline-none transition-all cursor-text select-text"
            />
            
            <div className="absolute right-3 flex items-center gap-1">
              <div className="relative">
                <button
                  ref={keyButtonRef}
                  onClick={() => {
                    const ipc = getIpcRenderer();
                    if (ipc && keyButtonRef.current) {
                      const rect = keyButtonRef.current.getBoundingClientRect();
                      ipc.send('show-passwords-menu', {
                        bounds: {
                          x: rect.x,
                          y: rect.y,
                          width: rect.width,
                          height: rect.height
                        },
                        url,
                        lang
                      });
                    } else {
                      setShowPasswordsDropdown(!showPasswordsDropdown);
                    }
                  }}
                  className={`p-1 transition-colors ${currentSiteCredentials.length > 0 ? 'text-amber-500 hover:text-amber-600' : 'text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500'}`}
                  title={lang === 'id' ? 'Sandi Tersimpan di Situs Ini' : 'Saved Passwords on This Site'}
                >
                  <Key size={14} className={currentSiteCredentials.length > 0 ? 'fill-amber-500/20' : ''} />
                </button>
                {showPasswordsDropdown && (
                  <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl border border-black/10 dark:border-white/10 p-3 z-[2000] flex flex-col gap-2 text-left">
                    <div className="flex items-center justify-between border-b border-black/5 dark:border-white/5 pb-1.5">
                      <span className="text-xs font-extrabold text-zinc-900 dark:text-white flex items-center gap-1.5">
                        <Key size={12} className="text-amber-500" />
                        {lang === 'id' ? 'Sandi Situs Ini' : 'Saved Passwords'}
                      </span>
                      <button 
                        onClick={() => {
                          setShowPasswordsDropdown(false);
                          setShowPasswordsSidebar(true);
                          setShowLeftSidebar(false);
                          setShowSidebar(false);
                          setShowDownloadSidebar(false);
                          setShowHistorySidebar(false);
                          setShowAdblockSidebar(false);
                        }}
                        className="text-[10px] font-bold text-orange-500 dark:text-amber-500 hover:underline"
                      >
                        {lang === 'id' ? 'Kelola' : 'Manage'}
                      </button>
                    </div>
                    {currentSiteCredentials.length === 0 ? (
                      <div className="text-center py-4 text-xs text-zinc-500">
                        {lang === 'id' ? 'Tidak ada sandi tersimpan untuk situs ini.' : 'No saved passwords for this site.'}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 max-h-48 overflow-y-auto custom-scrollbar">
                        {currentSiteCredentials.map((cred) => (
                          <div key={cred.id} className="p-2 rounded-xl bg-black/5 dark:bg-white/5 flex flex-col gap-1 text-xs">
                            <div className="flex items-center justify-between font-medium text-zinc-800 dark:text-zinc-200">
                              <span className="truncate max-w-[120px]">{cred.username}</span>
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => {
                                    navigator.clipboard.writeText(cred.username);
                                  }}
                                  className="p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                                  title={lang === 'id' ? 'Salin Username' : 'Copy Username'}
                                >
                                  <Copy size={10} />
                                </button>
                                <button
                                  onClick={() => {
                                    navigator.clipboard.writeText(cred.password);
                                  }}
                                  className="p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                                  title={lang === 'id' ? 'Salin Sandi' : 'Copy Password'}
                                >
                                  <Copy size={10} />
                                </button>
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                const ipc = getIpcRenderer();
                                if (ipc) {
                                  ipc.send('sniffer-autofill', { username: cred.username, password: cred.password });
                                }
                                setShowPasswordsDropdown(false);
                              }}
                              className="w-full py-1 text-[10px] font-extrabold uppercase tracking-widest text-center bg-orange-500 hover:bg-orange-600 dark:bg-amber-500 dark:hover:bg-amber-500 text-white dark:text-black rounded-lg transition-colors"
                            >
                              {lang === 'id' ? 'Isi Otomatis' : 'Autofill'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <button 
                onClick={() => {
                  const isBookmarked = bookmarks.some(b => b.url === url);
                  if (isBookmarked) {
                    const bm = bookmarks.find(b => b.url === url);
                    if (bm) handleDeleteBookmark(bm.id);
                  } else {
                    handleAddBookmark();
                  }
                }}
                className="p-1 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 transition-colors"
                title={t('addBookmarkTooltip', lang)}
              >
                <Star size={14} className={bookmarks.some(b => b.url === url) ? 'fill-orange-500 text-orange-500 dark:fill-amber-500 dark:text-amber-500' : ''} />
              </button>
              <button 
                onClick={() => startSniffing()}
                className="p-1 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 transition-colors"
                title={lang === 'id' ? 'Cari / Buka URL' : 'Search / Go'}
              >
                <Search size={14} />
              </button>
            </div>

            {/* Overlay Update / Save Password */}
            {pendingCredential && (
              <div className="absolute right-0 top-full mt-2 z-[10000] bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-80 overflow-hidden border border-black/10 dark:border-white/10 animate-in fade-in slide-in-from-top-1 duration-150 text-left">
                <div className="p-3 border-b border-black/10 dark:border-white/10 flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-amber-500/15 flex items-center justify-center shrink-0">
                    <Key className="text-amber-500" size={14} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-zinc-900 dark:text-white">
                      {isUpdatePrompt 
                        ? (lang === 'id' ? 'Perbarui Sandi?' : 'Update Password?') 
                        : (lang === 'id' ? 'Simpan Sandi?' : 'Save Password?')}
                    </h3>
                    <p className="text-[10px] text-zinc-500">
                      NightHUB Password Manager
                    </p>
                  </div>
                </div>

                <div className="p-3 flex flex-col gap-2 text-xs">
                  {/* Domain */}
                  <div>
                    <label className="text-[9px] font-bold uppercase tracking-wider text-zinc-400 block mb-0.5">Situs</label>
                    <div className="px-2 py-1 bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-md text-[11px] text-zinc-500 select-all truncate font-medium">
                      {getHostname(pendingCredential.url)}
                    </div>
                  </div>

                  {/* Username */}
                  <div>
                    <label className="text-[9px] font-bold uppercase tracking-wider text-zinc-400 block mb-0.5">
                      {lang === 'id' ? 'Nama Pengguna' : 'Username'}
                    </label>
                    <input
                      type="text"
                      value={pendingCredential.username}
                      onChange={(e) => setPendingCredential(prev => prev ? { ...prev, username: e.target.value } : null)}
                      className="w-full px-2 py-1 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-md text-[11px] text-zinc-900 dark:text-white focus:outline-none focus:border-orange-500/50 dark:focus:border-amber-500/50 transition-colors font-medium"
                    />
                  </div>

                  {/* Password */}
                  <div>
                    <label className="text-[9px] font-bold uppercase tracking-wider text-zinc-400 block mb-0.5">
                      {lang === 'id' ? 'Kata Sandi' : 'Password'}
                    </label>
                    <div className="relative">
                      <input
                        type={visiblePasswords['pending'] ? 'text' : 'password'}
                        value={pendingCredential.password}
                        onChange={(e) => setPendingCredential(prev => prev ? { ...prev, password: e.target.value } : null)}
                        className="w-full pl-2 pr-8 py-1 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-md text-[11px] text-zinc-900 dark:text-white focus:outline-none focus:border-orange-500/50 dark:focus:border-amber-500/50 transition-colors font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setVisiblePasswords(prev => ({ ...prev, pending: !prev['pending'] }))}
                        className="absolute right-2 top-1 p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                      >
                        {visiblePasswords['pending'] ? <EyeOff size={12} /> : <Eye size={12} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="p-2 bg-black/5 dark:bg-white/5 flex justify-end gap-1.5 border-t border-black/5 dark:border-white/5">
                  <button
                    onClick={() => setPendingCredential(null)}
                    className="px-2.5 py-1 text-[10px] font-bold text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors uppercase tracking-wider"
                  >
                    {lang === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        const hostname = getHostname(pendingCredential.url);
                        const allCreds = await dbService.getCredentials();
                        const existing = allCreds.find(c => isMatchingHostname(getHostname(c.url), hostname) && c.username === pendingCredential.username);

                        const now = Date.now();
                        const credToSave: SavedCredential = {
                          id: existing ? existing.id : (Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)),
                          url: pendingCredential.url,
                          username: pendingCredential.username,
                          password: pendingCredential.password,
                          createdAt: existing ? existing.createdAt : now,
                          updatedAt: now
                        };

                        await dbService.saveCredential(credToSave);
                        await loadCredentials();
                        const ipc = getIpcRenderer();
                        if (ipc) {
                          ipc.send('notify-credentials-changed');
                        }
                        setPendingCredential(null);
                      } catch (err) {
                        console.error('Failed to save password:', err);
                      }
                    }}
                    className="px-2.5 py-1 text-[10px] font-bold bg-orange-500 hover:bg-orange-600 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-black rounded-md transition-colors uppercase tracking-wider"
                  >
                    {isUpdatePrompt ? (lang === 'id' ? 'Perbarui' : 'Update') : (lang === 'id' ? 'Simpan' : 'Save')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 relative">
            <button
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ipc = getIpcRenderer();
                if (ipc) {
                  ipc.send('show-search-engine-menu', { 
                    currentEngine: searchEngine, 
                    bounds: {
                      x: rect.x,
                      y: rect.y,
                      width: rect.width,
                      height: rect.height
                    }
                  });
                } else {
                  setShowSearchEngineDropdown(prev => !prev);
                }
              }}
              className="flex items-center justify-between w-[95px] p-1.5 px-2 bg-transparent hover:bg-black/10 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white rounded-lg transition-colors text-xs focus:outline-none"
              title={lang === 'id' ? 'Mesin Pencari' : 'Search Engine'}
            >
              <span className="capitalize truncate">{searchEngine}</span>
              <ChevronDown size={12} className="shrink-0" />
            </button>

            {showSearchEngineDropdown && (
              <div className="absolute top-full right-0 mt-1.5 w-32 bg-white dark:bg-zinc-900 border border-black/10 dark:border-white/10 rounded-xl shadow-xl p-1 z-[101] flex flex-col gap-0.5 animate-fade-in">
                <div className="px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400 opacity-60">
                  {lang === 'id' ? 'Mesin Pencari' : 'Search Engine'}
                </div>
                {[
                  { id: 'google', name: 'Google' },
                  { id: 'bing', name: 'Bing' },
                  { id: 'duckduckgo', name: 'DuckDuckGo' }
                ].map((engine) => (
                  <button
                    key={engine.id}
                    onClick={() => {
                      setSearchEngine(engine.id as any);
                      setShowSearchEngineDropdown(false);
                    }}
                    className={`flex items-center justify-between w-full px-2 py-1 rounded-lg transition-all duration-200 group text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 text-xs ${
                      searchEngine === engine.id ? 'bg-black/5 dark:bg-white/10 font-semibold' : ''
                    }`}
                  >
                    <span>{engine.name}</span>
                    {searchEngine === engine.id && (
                      <Check size={12} className="text-emerald-500" />
                    )}
                  </button>
                ))}
              </div>
            )}

            <button 
              onClick={toggleMobileMode}
              className="p-2 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white bg-transparent hover:bg-black/10 dark:hover:bg-white/10"
              title={isMobileMode ? (lang === 'id' ? 'Tampilan Seluler' : 'Mobile Mode') : (lang === 'id' ? 'Tampilan Desktop' : 'Desktop Mode')}
            >
              {isMobileMode ? <Smartphone size={16} /> : <Monitor size={16} />}
            </button>

            <div className="w-px h-4 bg-black/20 dark:bg-white/20 mx-1" />

            <button 
              onClick={() => {
                const newState = !showAdblockSidebar;
                setShowAdblockSidebar(newState);
                if (newState) {
                  setShowLeftSidebar(false);
                  setShowSidebar(false);
                  setShowDownloadSidebar(false);
                  setShowHistorySidebar(false);
                  setShowPasswordsSidebar(false);
                }
              }}
              className={`p-2 rounded-lg transition-colors relative text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${showAdblockSidebar ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Pelacak Adblock' : 'Adblock Tracker'}
            >
              <ShieldCheck size={16} className={adBlockEnabled ? 'text-emerald-500' : 'text-zinc-400'} />
              {adBlockEnabled && (adblockStats.page[activeTabId] || 0) > 0 && (
                <span className="absolute -top-1 -right-1 bg-emerald-500 text-white text-[8px] font-black px-1 min-w-4 h-4 rounded-full flex items-center justify-center border border-white dark:border-zinc-800">
                  {adblockStats.page[activeTabId]}
                </span>
              )}
            </button>

            <button 
              onClick={togglePopupBlock}
              className="p-2 rounded-lg transition-colors bg-transparent hover:bg-black/10 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
              title={popupBlockEnabled ? (lang === 'id' ? 'Pemblokir PopUp ON' : 'PopUp Block ON') : (lang === 'id' ? 'Pemblokir PopUp OFF' : 'PopUp Block OFF')}
            >
              <AlertCircle size={16} className={popupBlockEnabled ? 'text-green-500 dark:text-green-400' : ''} />
            </button>

            <div className="w-px h-4 bg-black/20 dark:bg-white/20 mx-1" />

            <button 
              onClick={() => {
                const newState = !showLeftSidebar;
                setShowLeftSidebar(newState);
                if (newState) {
                  setShowSidebar(false);
                  setShowDownloadSidebar(false);
                  setShowHistorySidebar(false);
                  setShowAdblockSidebar(false);
                  setShowPasswordsSidebar(false);
                }
              }}
              className={`p-2 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${showLeftSidebar ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Pengelola Bookmark' : 'Bookmark Manager'}
            >
              <BookmarkIcon size={16} />
            </button>

            <button 
              onClick={() => {
                const newState = !showHistorySidebar;
                setShowHistorySidebar(newState);
                if (newState) {
                  setShowLeftSidebar(false);
                  setShowSidebar(false);
                  setShowDownloadSidebar(false);
                  setShowAdblockSidebar(false);
                  setShowPasswordsSidebar(false);
                }
              }}
              className={`p-2 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${showHistorySidebar ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Riwayat Penjelajahan' : 'Browsing History'}
            >
              <History size={16} />
            </button>

            <button 
              onClick={() => {
                const newState = !showPasswordsSidebar;
                setShowPasswordsSidebar(newState);
                if (newState) {
                  setShowLeftSidebar(false);
                  setShowSidebar(false);
                  setShowDownloadSidebar(false);
                  setShowHistorySidebar(false);
                  setShowAdblockSidebar(false);
                }
              }}
              className={`p-2 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${showPasswordsSidebar ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Pengelola Kata Sandi' : 'Password Manager'}
            >
              <Key size={16} />
            </button>

            <button 
              onClick={() => {
                const newState = !showSidebar;
                setShowSidebar(newState);
                if (newState) {
                  setShowLeftSidebar(false);
                  setShowDownloadSidebar(false);
                  setShowHistorySidebar(false);
                  setShowAdblockSidebar(false);
                  setShowPasswordsSidebar(false);
                }
              }}
              className={`p-2 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${showSidebar ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Daftar Video Terdeteksi' : 'Detected Videos List'}
            >
              <ListVideo size={16} />
            </button>

            <button 
              onClick={() => {
                const newState = !showDownloadSidebar;
                setShowDownloadSidebar(newState);
                if (newState) {
                  setShowSidebar(false);
                  setShowLeftSidebar(false);
                  setShowHistorySidebar(false);
                  setShowAdblockSidebar(false);
                  setShowPasswordsSidebar(false);
                }
              }}
              className={`p-2 rounded-lg transition-colors relative text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${showDownloadSidebar || activeManualDownloads.length > 0 ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Pengelola Unduhan' : 'Download Manager'}
            >
              <Download size={16} className={isPulsing ? 'animate-bounce' : ''} />
              {activeManualDownloads.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-orange-500 dark:bg-amber-500 text-black text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                  {activeManualDownloads.length}
                </span>
              )}
            </button>

            <button 
              onClick={handleOpenSettingsTab}
              className={`p-2 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white ${activeTab?.url === 'nighthub://settings' ? 'bg-black/10 dark:bg-white/20' : 'bg-transparent hover:bg-black/10 dark:hover:bg-white/10'}`}
              title={lang === 'id' ? 'Pengaturan Browser' : 'Browser Settings'}
            >
              <Settings size={16} />
            </button>

            <div className="w-px h-4 bg-black/20 dark:bg-white/20 mx-1" />

            <button 
              onClick={handleClose}
              className="p-2 ml-1 rounded-lg transition-colors text-zinc-700 dark:text-zinc-300 hover:text-orange-600 dark:hover:text-amber-500 bg-transparent hover:bg-orange-500/10 dark:hover:bg-amber-500/10"
              title={lang === 'id' ? 'Tutup Web Sniffer' : 'Close Web Sniffer'}
            >
              <X size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
    )}

      <div className="flex-1 bg-transparent flex flex-col relative min-h-0">


      {/* Main Content Area (Split Screen) */}
      <div className={`flex-1 flex overflow-hidden relative min-h-0 bg-transparent ${isFullscreen ? 'p-0' : 'p-2'}`}>
        {/* Browser Container */}
        <div 
          ref={browserContainerRef}
          className={`flex-1 relative bg-white dark:bg-[#0a0502] overflow-hidden ${isFullscreen ? 'fixed inset-0 z-[9999] rounded-none border-none' : 'rounded-2xl border border-transparent dark:border-transparent shadow-sm'}`}
        >
          {!isSniffing && activeTab?.url === 'nighthub://settings' ? (
            <BrowserSettingsTab
              lang={lang}
              searchEngine={searchEngine}
              setSearchEngine={setSearchEngine}
              homeUrl={homeUrl}
              setHomeUrl={setHomeUrl}
              adBlockEnabled={adBlockEnabled}
              setAdBlockEnabled={setAdBlockEnabled}
              popupBlockEnabled={popupBlockEnabled}
              setPopupBlockEnabled={setPopupBlockEnabled}
              adblockStats={adblockStats}
              webHistoryCount={webHistory.length}
              onClearHistory={async () => {
                await dbService.clearWebHistory();
                setWebHistory([]);
              }}
              credentials={credentials}
              loadCredentials={loadCredentials}
              getIpcRenderer={getIpcRenderer}
            />
          ) : !isSniffing ? (
            <div className="absolute inset-0 flex flex-col items-center bg-white dark:bg-[#0a0502] p-8 overflow-y-auto">
              <div className="max-w-2xl w-full my-auto py-12 flex flex-col items-center gap-12 animate-in fade-in zoom-in duration-700">
                {/* Logo & Title */}
                <div className="flex flex-col items-center gap-4">
                  <div className="w-20 h-20 rounded-3xl bg-orange-500 dark:bg-amber-500 flex items-center justify-center shadow-2xl shadow-orange-500/20 dark:shadow-amber-500/20 rotate-3 hover:rotate-0 transition-transform duration-500">
                    <Globe size={40} className="text-black" />
                  </div>
                  <div className="text-center">
                    <h1 className="text-3xl font-bold text-zinc-900 dark:text-white tracking-tight">{t('welcomeToSniffer', lang)}</h1>
                    <p className="text-zinc-500 dark:text-zinc-400 mt-2">{t('snifferSubtitle', lang)}</p>
                  </div>
                </div>

                {/* Quick Actions / Features */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full">
                  <div className="p-4 rounded-2xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 flex flex-col gap-2 hover:bg-black/10 dark:hover:bg-white/10 transition-colors group">
                    <div className="w-8 h-8 rounded-lg bg-blue-500/20 flex items-center justify-center text-blue-500 group-hover:scale-110 transition-transform">
                      <Search size={18} />
                    </div>
                    <h3 className="font-semibold text-zinc-900 dark:text-white text-sm">{t('snifferCard1Title', lang)}</h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('snifferCard1Desc', lang)}</p>
                  </div>
                  
                  <div className="p-4 rounded-2xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 flex flex-col gap-2 hover:bg-black/10 dark:hover:bg-white/10 transition-colors group">
                    <div className="w-8 h-8 rounded-lg bg-green-500/20 flex items-center justify-center text-green-500 group-hover:scale-110 transition-transform">
                      <ListVideo size={18} />
                    </div>
                    <h3 className="font-semibold text-zinc-900 dark:text-white text-sm">{t('snifferCard2Title', lang)}</h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('snifferCard2Desc', lang)}</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 flex flex-col gap-2 hover:bg-black/10 dark:hover:bg-white/10 transition-colors group">
                    <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center text-purple-500 group-hover:scale-110 transition-transform">
                      <ShieldCheck size={18} />
                    </div>
                    <h3 className="font-semibold text-zinc-900 dark:text-white text-sm">{t('snifferCard3Title', lang)}</h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('snifferCard3Desc', lang)}</p>
                  </div>
                </div>

                {/* Quick Links */}
                <div className="flex flex-col items-center gap-4 w-full max-w-2xl px-4 py-3 bg-black/5 dark:bg-black/40 rounded-3xl border border-black/5 dark:border-white/5 shadow-inner">
                  <div className="flex items-center justify-between w-full border-b border-black/5 dark:border-white/5 pb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Globe size={13} className="text-orange-500 dark:text-amber-500" />
                      {t('quickAccessLabel', lang)}
                    </span>
                    <button
                      onClick={() => setIsQuickAccessEditMode(!isQuickAccessEditMode)}
                      className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 px-3 py-1.5 rounded-xl transition-all ${isQuickAccessEditMode ? 'bg-orange-500 dark:bg-amber-500 text-black shadow-lg shadow-orange-500/20' : 'bg-black/10 dark:bg-white/5 text-zinc-600 dark:text-zinc-400 hover:text-orange-500 dark:hover:text-amber-500 hover:bg-orange-500/10'}`}
                      title={t('quickAccessTitle', lang)}
                    >
                      {isQuickAccessEditMode ? (
                        <>
                          <Check size={12} /> {t('quickAccessDone', lang)}
                        </>
                      ) : (
                        <>
                          <Edit2 size={11} /> {t('quickAccessManage', lang)}
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap justify-center gap-3 w-full py-1">
                    {quickAccess.map((site, index) => (
                      <div key={site.name + index} className="relative">
                        <button
                          disabled={isQuickAccessEditMode}
                          onClick={() => startSniffing(site.url)}
                          className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${isQuickAccessEditMode ? 'bg-black/5 dark:bg-white/5 text-zinc-500 cursor-default opacity-80' : 'bg-black/5 dark:bg-white/5 hover:bg-orange-500 dark:hover:bg-amber-500 text-zinc-700 dark:text-zinc-300 hover:text-black hover:shadow-lg hover:shadow-orange-500/15 dark:hover:shadow-amber-500/15'}`}
                        >
                          {site.name}
                        </button>
                        
                        {isQuickAccessEditMode && (
                          <div className="absolute -top-1.5 -right-1.5 flex gap-1 z-10">
                            {/* Edit Button */}
                            <button
                              onClick={() => {
                                setQuickAccessModalMode('edit');
                                setQuickAccessEditIndex(index);
                                setQuickAccessName(site.name);
                                setQuickAccessUrl(site.url);
                                setShowQuickAccessModal(true);
                              }}
                              className="p-1 rounded-full bg-blue-500 hover:bg-blue-400 text-white shadow-lg transition-colors flex items-center justify-center"
                              title={t('editSite', lang)}
                            >
                              <Edit2 size={10} className="w-2.5 h-2.5" />
                            </button>
                            {/* Delete Button */}
                            <button
                              onClick={() => {
                                const updated = quickAccess.filter((_, i) => i !== index);
                                setQuickAccess(updated);
                                localStorage.setItem('snifferQuickAccess', JSON.stringify(updated));
                              }}
                              className="p-1 rounded-full bg-red-500 hover:bg-red-400 text-white shadow-lg transition-colors flex items-center justify-center"
                              title={t('deleteSite', lang)}
                            >
                              <Trash2 size={10} className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}

                    {isQuickAccessEditMode && (
                      <button
                        onClick={() => {
                          setQuickAccessModalMode('add');
                          setQuickAccessEditIndex(null);
                          setQuickAccessName('');
                          setQuickAccessUrl('');
                          setShowQuickAccessModal(true);
                        }}
                        className="px-4 py-2 rounded-full border border-dashed border-orange-500/40 dark:border-amber-500/40 text-orange-600 dark:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 text-xs font-bold flex items-center gap-1 transition-all"
                        title={t('addSite', lang)}
                      >
                        <Plus size={12} /> {t('addNew', lang)}
                      </button>
                    )}
                  </div>
                </div>

                {/* Footer Info */}
                <div className="flex items-center gap-6 text-[10px] font-mono uppercase tracking-[0.2em] text-zinc-500 opacity-50">
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                    System Ready
                  </div>
                  <div>v1.0.0</div>
                  <div className="flex items-center gap-2">
                    <Monitor size={10} />
                    Desktop Mode
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Resizer */}
        {(showSidebar || showLeftSidebar || showDownloadSidebar || showHistorySidebar || showAdblockSidebar || showPasswordsSidebar) && !isFullscreen && (
          <div 
            className="w-2 mx-1 hover:bg-orange-500/20 dark:hover:bg-amber-500/20 cursor-col-resize z-20 transition-colors rounded-full flex items-center justify-center"
            onMouseDown={() => setIsResizing(true)}
          >
            <div className="w-0.5 h-8 bg-black/20 dark:bg-white/20 rounded-full" />
          </div>
        )}

        {/* Left Sidebar (Bookmark Manager) */}
        {showLeftSidebar && !isFullscreen && (
          <div 
            style={{ width: sidebarWidth }}
            className="flex-none bg-white/5 dark:bg-black/40 backdrop-blur-md border border-transparent dark:border-transparent rounded-2xl flex flex-col z-10 h-full overflow-hidden shadow-sm"
          >
            <div className="flex items-center justify-between h-14 px-4 border-b border-black/10 dark:border-white/10 bg-zinc-200/5 dark:bg-white/5 flex-none">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <BookmarkIcon size={16} className="text-orange-500 dark:text-amber-500" />
                {lang === 'id' ? 'Pengelola Bookmark' : 'Bookmark Manager'}
              </h2>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <button 
                    onClick={() => setShowBookmarkMenu(!showBookmarkMenu)}
                    className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10 rounded-lg transition-colors"
                    title={lang === 'id' ? 'Opsi Lainnya' : 'More Options'}
                  >
                    <MoreVertical size={16} />
                  </button>
                  {showBookmarkMenu && (
                    <>
                      <div 
                        className="fixed inset-0 z-40" 
                        onClick={() => setShowBookmarkMenu(false)}
                      />
                      <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-[#1e1e1e] border border-black/10 dark:border-white/10 rounded-lg shadow-xl z-50 py-1 overflow-hidden">
                        <button
                          onClick={() => {
                            setBookmarkSort('manual');
                            setShowBookmarkMenu(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${bookmarkSort === 'manual' ? 'text-orange-600 dark:text-amber-500 bg-orange-50 dark:bg-amber-500/10' : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white'}`}
                        >
                          <ListVideo size={14} />
                          {t('sortByManual', lang)}
                        </button>
                        <button
                          onClick={() => {
                            setBookmarkSort('a-z');
                            setShowBookmarkMenu(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${bookmarkSort === 'a-z' ? 'text-orange-600 dark:text-amber-500 bg-orange-50 dark:bg-amber-500/10' : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white'}`}
                        >
                          <List size={14} />
                          {t('sortByAz', lang)}
                        </button>
                        <button
                          onClick={() => {
                            setBookmarkSort('date');
                            setShowBookmarkMenu(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${bookmarkSort === 'date' ? 'text-orange-600 dark:text-amber-500 bg-orange-50 dark:bg-amber-500/10' : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white'}`}
                        >
                          <Clock size={14} />
                          {t('sortByDateModified', lang)}
                        </button>
                        <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
                        <button
                          onClick={() => {
                            setFolderPrompt({ show: true, mode: 'create' });
                            setFolderPromptInput('');
                            setShowBookmarkMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white flex items-center gap-2 transition-colors"
                        >
                          <FolderPlus size={14} />
                          {t('newFolder', lang)}
                        </button>
                        <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
                        <button
                          onClick={() => {
                            handleExportBookmarks();
                            setShowBookmarkMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white flex items-center gap-2 transition-colors"
                        >
                          <FileDown size={14} />
                          {t('exportHtmlFile', lang)}
                        </button>
                        <button
                          onClick={() => {
                            handleImportBookmarks();
                            setShowBookmarkMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white flex items-center gap-2 transition-colors"
                        >
                          <FileUp size={14} />
                          {t('importHtmlFile', lang)}
                        </button>
                        <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
                        <button
                          onClick={() => {
                            setDeleteConfirm({ show: true, mode: 'all' });
                            setShowBookmarkMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-2 transition-colors"
                        >
                          <Trash2 size={14} />
                          {t('deleteAllBookmarks', lang)}
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <button 
                  onClick={() => setShowLeftSidebar(false)}
                  className="p-1.5 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 rounded-lg transition-colors"
                  title={lang === 'id' ? 'Tutup Pengelola Bookmark' : 'Close Bookmark Manager'}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            
            <div 
              className="flex-1 overflow-y-auto p-2 custom-scrollbar"
              onContextMenu={(e) => {
                e.preventDefault();
                setBookmarkBgContextMenu({ x: e.clientX, y: e.clientY });
              }}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={async (e) => {
                e.preventDefault();
                const data = e.dataTransfer.getData('application/json');
                if (data) {
                  try {
                    const droppedBm = JSON.parse(data) as Bookmark;
                    if (droppedBm.parentId !== null) {
                      const updatedBm = { ...droppedBm, parentId: null };
                      await dbService.saveBookmark(updatedBm);
                      setBookmarks(prev => prev.map(b => b.id === updatedBm.id ? updatedBm : b));
                    }
                    return;
                  } catch (err) {}
                }
                
                let droppedUrl = e.dataTransfer.getData('text/plain');
                if (droppedUrl) {
                  droppedUrl = droppedUrl.trim();
                  if (!droppedUrl.startsWith('http://') && !droppedUrl.startsWith('https://')) {
                    if (droppedUrl.includes('.')) {
                      droppedUrl = `https://${droppedUrl}`;
                    } else {
                      return;
                    }
                  }
                  
                  // Resolve title from tabs
                  let resolvedTitle = '';
                  const cleanUrl = (u: string) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '').toLowerCase();
                  const targetClean = cleanUrl(droppedUrl);
                  const matchedTab = tabs.find(t => cleanUrl(t.url) === targetClean);
                  if (matchedTab && matchedTab.title && matchedTab.title !== 'New Tab' && matchedTab.title !== 'Loading...') {
                    resolvedTitle = matchedTab.title;
                  } else {
                    resolvedTitle = getHostname(droppedUrl) || droppedUrl;
                  }

                  const newBm: Bookmark = {
                    id: `bm-${Date.now()}`,
                    title: resolvedTitle,
                    url: droppedUrl,
                    type: 'link',
                    parentId: null,
                    createdAt: Date.now()
                  };
                  await dbService.saveBookmark(newBm);
                  setBookmarks(prev => [...prev, newBm]);
                }
              }}
            >
              {rootBookmarks.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-32 text-zinc-500">
                  <BookmarkIcon size={32} className="mb-2 opacity-50" />
                  <p className="text-sm">Kosong.</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {rootBookmarks.map(bm => (
                    <BookmarkTreeItem
                      key={bm.id}
                      bookmark={bm}
                      bookmarks={bookmarks}
                      level={0}
                      sortBy={bookmarkSort}
                      tabs={tabs}
                      onNavigate={(url) => {
                        setUrl(url);
                        startSniffing(url);
                      }}
                      onOpenNewTab={(url, background) => {
                        handleTabAdd(url, background);
                      }}
                      onContextMenu={(e, bookmark) => {
                        setBookmarkContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          bookmark
                        });
                      }}
                      onUpdate={async (updatedBm) => {
                        await dbService.saveBookmark(updatedBm);
                        setBookmarks(prev => {
                          const exists = prev.some(b => b.id === updatedBm.id);
                          if (exists) {
                            return prev.map(b => b.id === updatedBm.id ? updatedBm : b);
                          } else {
                            return [...prev, updatedBm];
                          }
                        });
                      }}
                      onDelete={async (deletedId) => {
                        const allDeletedIds = new Set<string>();
                        const collectDeletedIds = (parentId: string) => {
                          const children = bookmarks.filter(b => b.parentId === parentId);
                          for (const child of children) {
                            allDeletedIds.add(child.id);
                            if (child.type === 'folder') collectDeletedIds(child.id);
                          }
                        };
                        collectDeletedIds(deletedId);
                        allDeletedIds.add(deletedId);
                        
                        for (const id of allDeletedIds) {
                          await dbService.deleteBookmark(id);
                        }
                        
                        setBookmarks(prev => prev.filter(b => !allDeletedIds.has(b.id)));
                      }}
                      onReorder={handleReorder}
                      isDescendant={isDescendant}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}


        {/* Sidebar (Video Terdeteksi) */}
        {showSidebar && !isFullscreen && (
          <div 
            style={{ width: sidebarWidth }}
            className="flex-none bg-white/5 dark:bg-black/40 backdrop-blur-md border border-transparent dark:border-transparent rounded-2xl flex flex-col z-10 h-full overflow-hidden shadow-sm"
          >
            <div className="flex items-center justify-between h-14 px-4 bg-zinc-200/5 dark:bg-white/5 border-b border-black/10 dark:border-white/10 flex-none">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <ListVideo size={16} className="text-orange-500 dark:text-amber-500" />
                {t('detectedVideosTitle', lang, { count: visibleDetectedVideos.length })}
              </h2>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => setDetectedVideos([])}
                  className="text-[10px] text-zinc-500 hover:text-red-400 transition-colors uppercase tracking-widest"
                >
                  {t('clear', lang)}
                </button>
                <button 
                  onClick={() => setShowSidebar(false)}
                  className="p-1.5 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 rounded-lg transition-colors"
                  title={lang === 'id' ? 'Tutup Daftar Video' : 'Close Video List'}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Filter Preview (Mouse Over) Bar */}
            <div className="px-4 py-2 bg-black/5 dark:bg-white/[0.03] border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2 flex-none">
              <button
                onClick={() => setFilterPreviewVideos(prev => !prev)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border ${
                  filterPreviewVideos
                    ? 'bg-orange-500/15 dark:bg-amber-500/15 text-orange-600 dark:text-amber-400 border-orange-500/30 dark:border-amber-500/30'
                    : 'bg-black/5 dark:bg-white/5 text-zinc-500 dark:text-zinc-400 border-black/10 dark:border-white/10 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
                title={lang === 'id' ? 'Sembunyikan video preview singkat saat mouse hover thumbnail' : 'Hide short thumbnail hover preview videos'}
              >
                {filterPreviewVideos ? <EyeOff size={12} /> : <Eye size={12} />}
                <span>{lang === 'id' ? 'Filter Preview (Mouse Over)' : 'Preview Filter (Hover)'}</span>
                <span className={`px-1 rounded text-[9px] font-bold uppercase ${filterPreviewVideos ? 'bg-orange-500 dark:bg-amber-500 text-black' : 'bg-zinc-500/20 text-zinc-500'}`}>
                  {filterPreviewVideos ? 'ON' : 'OFF'}
                </span>
              </button>
              {hiddenPreviewCount > 0 && (
                <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono">
                  {hiddenPreviewCount} {lang === 'id' ? 'disaring' : 'filtered'}
                </span>
              )}
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar min-h-0">
              {/* YouTube Stream Extraction Card */}
              <div className="bg-red-500/10 dark:bg-red-500/15 border border-red-500/20 rounded-xl p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5 uppercase tracking-wider">
                    <Play size={12} fill="currentColor" />
                    {lang === 'id' ? 'YouTube Extractor (yt-dlp)' : 'YouTube Extractor (yt-dlp)'}
                  </span>
                  {isExtractingYoutube && (
                    <RefreshCw size={12} className="animate-spin text-red-500" />
                  )}
                </div>

                {isYouTubeUrl(url) && (
                  <button
                    onClick={() => handleExtractYouTube(url)}
                    disabled={isExtractingYoutube}
                    className="w-full py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-all shadow-md flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Play size={13} fill="currentColor" />
                    <span>{isExtractingYoutube ? (lang === 'id' ? 'Mengambil Resolusi...' : 'Extracting Resolutions...') : (lang === 'id' ? 'Ambil Stream & Resolusi YouTube' : 'Extract YouTube Resolutions')}</span>
                  </button>
                )}

                <div className="flex gap-1.5 mt-0.5">
                  <input
                    type="text"
                    placeholder="https://youtube.com/watch?v=..."
                    value={youtubeInput}
                    onChange={(e) => setYoutubeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleExtractYouTube();
                    }}
                    className="flex-1 bg-white dark:bg-black/40 text-xs px-2.5 py-1.5 rounded-lg border border-black/10 dark:border-white/10 text-zinc-900 dark:text-white focus:outline-none focus:border-red-500"
                  />
                  <button
                    onClick={() => handleExtractYouTube()}
                    disabled={isExtractingYoutube || !youtubeInput.trim()}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-all shrink-0"
                  >
                    {lang === 'id' ? 'Ambil' : 'Extract'}
                  </button>
                </div>

                {youtubeExtractError && (
                  <div className="text-[10px] text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-2 py-1">
                    {youtubeExtractError}
                  </div>
                )}
              </div>

              {visibleDetectedVideos.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-zinc-700 dark:text-zinc-300 gap-4 opacity-50 py-8">
                  <Search size={48} strokeWidth={1} />
                  <p className="text-xs font-mono uppercase tracking-widest text-center px-4">
                    {hiddenPreviewCount > 0
                      ? (lang === 'id' ? `${hiddenPreviewCount} video preview mouse-over disembunyikan oleh filter` : `${hiddenPreviewCount} hover preview videos hidden by filter`)
                      : isSniffing
                      ? (lang === 'id' ? 'Memantau jaringan...' : 'Monitoring network...')
                      : (lang === 'id' ? 'Mulai jelajahi untuk menangkap video' : 'Browse to capture video streams')}
                  </p>
                </div>
              ) : (
                visibleDetectedVideos.map((video, idx) => (
                  <div 
                    key={`${video.sourcePageUrl || video.url}-${idx}`}
                    className="group bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/5 hover:border-orange-500/30 dark:hover:border-amber-500/30 dark:border-amber-500/30 rounded-xl p-3 transition-all duration-300 flex flex-col gap-2"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-1.5 py-0.5 bg-orange-500/20 dark:bg-amber-500/20 text-orange-600 dark:text-amber-500 text-[9px] font-bold rounded uppercase">
                        {video.type}
                      </span>
                      {video.size && (
                        <span className="px-1.5 py-0.5 bg-blue-500/20 text-blue-400 text-[9px] font-bold rounded uppercase">
                          {video.size}
                        </span>
                      )}
                      {isMouseOverPreview(video) && (
                        <span className="px-1.5 py-0.5 bg-zinc-500/20 text-zinc-400 text-[9px] font-bold rounded uppercase">
                          PREVIEW
                        </span>
                      )}
                      <span className="text-[9px] text-zinc-500 font-mono ml-auto">
                        {new Date(video.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h3 
                        className="text-zinc-900 dark:text-white text-xs font-medium truncate select-text cursor-pointer hover:text-orange-400 dark:hover:text-amber-400 transition-colors" 
                        title={video.title || video.url}
                        onClick={() => handleCopy(video.url)}
                      >
                        {video.title || video.url}
                      </h3>
                      {video.title && (
                        <span className="text-[10px] text-zinc-500 truncate select-text">
                          {video.url}
                        </span>
                      )}
                    </div>

                    {/* Multi-Resolution Selector for YouTube yt-dlp streams */}
                    {video.qualities && video.qualities.length > 0 && (
                      <div className="flex flex-col gap-1.5 bg-black/5 dark:bg-black/30 p-2 rounded-lg border border-black/10 dark:border-white/10">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                            {lang === 'id' ? 'Resolusi Video' : 'Video Resolution'}
                          </label>
                          <span className="text-[10px] font-mono text-emerald-500 font-semibold">
                            {video.qualities.length} {lang === 'id' ? 'opsi' : 'options'}
                          </span>
                        </div>
                        <select
                          value={video.selectedQualityId || video.qualities[0].formatId}
                          onChange={(e) => handleSelectYouTubeQuality(video.url, e.target.value)}
                          className="w-full bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-900 dark:text-white px-2.5 py-1.5 rounded-lg border border-black/15 dark:border-white/15 focus:outline-none focus:border-orange-500 dark:focus:border-amber-500"
                        >
                          {video.qualities.map((q) => (
                            <option key={q.formatId} value={q.formatId}>
                              {q.label}
                              {q.ext ? ` • ${q.ext.toUpperCase()}` : ''}
                              {q.sizeText ? ` • ${q.sizeText}` : ''}
                              {q.hasAudio ? ' (Video+Audio)' : ' (HD + Audio)'}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Quick Extract trigger for auto-detected YouTube watch URL */}
                    {(!video.qualities || video.qualities.length === 0) && isYouTubeUrl(video.url) && (
                      <button
                        onClick={() => handleExtractYouTube(video.url)}
                        disabled={isExtractingYoutube}
                        className="w-full py-1.5 bg-red-600/90 hover:bg-red-500 text-white rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={isExtractingYoutube ? 'animate-spin' : ''} />
                        <span>{isExtractingYoutube ? (lang === 'id' ? 'Mengambil Resolusi...' : 'Loading Resolutions...') : (lang === 'id' ? 'Pilih Resolusi (yt-dlp)' : 'Choose Resolution (yt-dlp)')}</span>
                      </button>
                    )}
                    
                    <div className="flex gap-2 mt-1">
                      <button 
                        onClick={() => handleCopy(video.url)}
                        className="flex-1 py-1.5 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-zinc-900 dark:text-white rounded-lg transition-all flex justify-center items-center"
                        title={t('copyUrl', lang)}
                      >
                        {copiedUrl === video.url ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                      </button>
                      <button 
                        onClick={() => onPlay(video.url, url, video.title || pageTitle, video.hasCombinedAudio ? undefined : video.audioUrl)}
                        className="flex-1 py-1.5 bg-orange-500/20 dark:bg-amber-500/20 hover:bg-orange-500/30 dark:hover:bg-amber-500/30 text-orange-600 dark:text-amber-500 rounded-lg transition-all flex justify-center items-center"
                        title={t('directPlay', lang)}
                      >
                        <Play size={14} fill="currentColor" />
                      </button>
                      <button 
                        onClick={() => handleDownload(video)}
                        className={`flex-1 py-1.5 rounded-lg transition-all flex justify-center items-center ${
                          downloads[video.url]?.status === 'downloading' || downloads[video.url]?.status === 'starting'
                            ? 'bg-blue-500/10 text-blue-300 cursor-not-allowed'
                            : downloads[video.url]?.status === 'completed'
                            ? 'bg-emerald-500/20 text-emerald-500'
                            : 'bg-blue-500/20 hover:bg-blue-500/30 text-blue-400'
                        }`}
                        title={t('downloadVideo', lang)}
                        disabled={downloads[video.url]?.status === 'downloading' || downloads[video.url]?.status === 'starting'}
                      >
                        {downloads[video.url]?.status === 'downloading' || downloads[video.url]?.status === 'starting' ? (
                          <RefreshCw size={14} className="animate-spin" />
                        ) : downloads[video.url]?.status === 'completed' ? (
                          <Check size={14} />
                        ) : (
                          <Download size={14} />
                        )}
                      </button>
                      <a 
                        href={video.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 py-1.5 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-zinc-900 dark:text-white rounded-lg transition-all flex justify-center items-center"
                        title={t('openInExternalBrowser', lang)}
                      >
                        <ExternalLink size={14} />
                      </a>
                    </div>

                    {/* Download Progress UI */}
                    {(downloads[video.url]?.status === 'downloading' || downloads[video.url]?.status === 'starting') && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex justify-between items-center text-[10px] font-mono">
                          <div className="flex items-center gap-2">
                            <span className="text-blue-400 uppercase tracking-widest">
                              {downloads[video.url]?.status === 'starting' ? t('downloadStarting', lang) : t('downloading', lang)}
                            </span>
                            {downloads[video.url]?.speed !== undefined ? (
                              <span className="text-emerald-500 font-medium">
                                {formatSpeed(downloads[video.url].speed)}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 text-zinc-700 dark:text-zinc-300">
                            {downloads[video.url]?.timemark && (
                              <span>{downloads[video.url].timemark}</span>
                            )}
                            {downloads[video.url]?.percent > 0 && (
                              <span className="text-blue-400 font-bold">{Math.round(downloads[video.url].percent)}%</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 bg-black/5 dark:bg-black/50 rounded-full overflow-hidden border border-black/5 dark:border-white/5">
                            <div 
                              className="h-full bg-gradient-to-r from-blue-600 to-blue-400 rounded-full transition-all duration-300 relative"
                              style={{ width: `${Math.max(5, downloads[video.url]?.percent || 0)}%` }}
                            >
                              <div className="absolute inset-0 bg-black/20 dark:bg-white/20 w-full animate-[shimmer_1s_infinite] -skew-x-12"></div>
                            </div>
                          </div>
                          <button
                            onClick={() => handleCancelDownload(video.url)}
                            className="text-zinc-500 hover:text-red-500 transition-colors p-1 rounded-md hover:bg-red-500/10 flex-shrink-0"
                            title={t('cancelDownload', lang)}
                          >
                            <X size={14} strokeWidth={3} />
                          </button>
                        </div>
                      </div>
                    )}

                    {downloads[video.url]?.status === 'error' && (
                      <div className="text-[10px] text-red-500 mt-1 bg-red-500/10 p-1.5 rounded border border-red-500/20">
                        {t('downloadFailed', lang)}: {downloads[video.url].error}
                      </div>
                    )}
                    
                    {downloads[video.url]?.status === 'cancelled' && (
                      <div className="text-[10px] text-orange-600 dark:text-amber-500 mt-1 bg-orange-500/10 dark:bg-amber-500/10 p-1.5 rounded border border-orange-500/20 dark:border-amber-500/20">
                        {t('downloadCancelled', lang)}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Download Manager Sidebar */}
        <DownloadManagerSidebar 
          show={showDownloadSidebar && !isFullscreen} 
          onClose={() => setShowDownloadSidebar(false)} 
          width={sidebarWidth} 
          lang={lang}
        />

        {/* History Sidebar */}
        {showHistorySidebar && !isFullscreen && (
          <div 
            style={{ width: sidebarWidth }}
            className="flex-none bg-white/5 dark:bg-black/40 backdrop-blur-md border border-transparent dark:border-transparent rounded-2xl flex flex-col z-10 h-full overflow-hidden shadow-sm"
          >
            <div className="flex items-center justify-between h-14 px-4 bg-zinc-200/5 dark:bg-white/5 border-b border-black/10 dark:border-white/10 flex-none">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <History size={16} className="text-orange-500 dark:text-amber-500" />
                {lang === 'id' ? 'Riwayat' : 'History'}
              </h2>
              <button 
                onClick={() => setShowHistorySidebar(false)}
                className="p-1.5 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 rounded-lg transition-colors"
                title={lang === 'id' ? 'Tutup Riwayat' : 'Close History'}
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="flex p-1 bg-black/5 dark:bg-white/5 mx-2 mt-2 rounded-xl border border-black/5 dark:border-white/5">
              <button
                onClick={() => setHistoryTab('web')}
                className={`flex-1 py-1.5 text-[11px] font-bold uppercase tracking-wider rounded-lg transition-all ${historyTab === 'web' ? 'bg-white dark:bg-zinc-800 text-orange-600 dark:text-amber-500 shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
              >
                {t('historyTabWeb', lang)}
              </button>
              <button
                onClick={() => setHistoryTab('video')}
                className={`flex-1 py-1.5 text-[11px] font-bold uppercase tracking-wider rounded-lg transition-all ${historyTab === 'video' ? 'bg-white dark:bg-zinc-800 text-orange-600 dark:text-amber-500 shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}
              >
                {t('historyTabVideo', lang)}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
              {historyTab === 'web' && (
                <>
                  <div className="flex justify-end mb-2">
                    <button
                      onClick={async () => {
                        await dbService.clearWebHistory();
                        setWebHistory([]);
                      }}
                      className="text-[10px] text-zinc-500 hover:text-red-400 transition-colors uppercase tracking-widest"
                    >
                      {t('clearAllWebHistory', lang)}
                    </button>
                  </div>
                  {webHistory.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-2 opacity-50">
                      <Globe size={32} />
                      <p className="text-sm">{t('noWebHistory', lang)}</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {webHistory.map((item) => (
                        <div key={item.id} className="group flex items-center gap-2 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors">
                          <div className="w-6 h-6 rounded-lg bg-black/5 dark:bg-white/5 flex items-center justify-center shrink-0">
                            {(item.favicon && !failedFavicons[item.favicon]) ? (
                              <img 
                                src={item.favicon} 
                                alt="" 
                                onError={() => {
                                  if (item.favicon) {
                                    setFailedFavicons(prev => ({ ...prev, [item.favicon]: true }));
                                  }
                                }}
                                className="w-4 h-4 object-contain" 
                              />
                            ) : (
                              <Globe size={12} className="text-zinc-500" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => startSniffing(item.url)}>
                            <div className="text-sm text-zinc-900 dark:text-white truncate font-medium">{item.title}</div>
                            <div className="text-[10px] text-zinc-500 truncate">{item.url}</div>
                          </div>
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              await dbService.deleteWebHistory(item.id);
                              setWebHistory(prev => prev.filter(h => h.id !== item.id));
                            }}
                            className="p-1.5 text-zinc-500 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                            title={t('delete', lang)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {historyTab === 'video' && (
                <>
                  <div className="flex justify-end mb-2">
                    <button
                      onClick={async () => {
                        await dbService.clearVideoHistory();
                        setVideoHistory([]);
                      }}
                      className="text-[10px] text-zinc-500 hover:text-red-400 transition-colors uppercase tracking-widest"
                    >
                      {t('clearAllVideoHistory', lang)}
                    </button>
                  </div>
                  {videoHistory.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-2 opacity-50">
                      <ListVideo size={32} />
                      <p className="text-sm">{t('noVideoHistory', lang)}</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {videoHistory.map((item) => (
                        <div key={item.id} className="group flex items-center gap-2 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors">
                          <div className="w-8 h-8 rounded-lg bg-orange-500/10 dark:bg-amber-500/10 flex items-center justify-center shrink-0">
                            <Play size={14} className="text-orange-500 dark:text-amber-500 ml-0.5" />
                          </div>
                          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => onPlay(item.url, item.pageUrl, item.title)}>
                            <div className="text-sm text-zinc-900 dark:text-white truncate font-medium">{item.title}</div>
                            <div className="text-[10px] text-zinc-500 truncate">{item.type}</div>
                          </div>
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              await dbService.deleteVideoHistory(item.id);
                              setVideoHistory(prev => prev.filter(h => h.id !== item.id));
                            }}
                            className="p-1.5 text-zinc-500 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                            title={t('delete', lang)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Adblock Tracker Sidebar */}
        {showAdblockSidebar && !isFullscreen && (
          <div 
            style={{ width: sidebarWidth }}
            className="flex-none bg-white/5 dark:bg-black/40 backdrop-blur-md border border-transparent dark:border-transparent rounded-2xl flex flex-col z-10 h-full overflow-hidden shadow-sm"
          >
            <div className="flex items-center justify-between h-14 px-4 bg-zinc-200/5 dark:bg-white/5 border-b border-black/10 dark:border-white/10 flex-none">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <ShieldCheck size={16} className="text-emerald-500" />
                <span>{lang === 'id' ? 'Pelacak Adblock' : 'Adblock Tracker'}</span>
              </h2>
              <button 
                onClick={() => setShowAdblockSidebar(false)}
                className="p-1.5 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 rounded-lg transition-colors"
                title={lang === 'id' ? 'Tutup Pelacak' : 'Close Tracker'}
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4 custom-scrollbar">
              {/* Adblocker Status Card */}
              <div className="bg-white dark:bg-zinc-900/50 p-4 rounded-2xl border border-black/10 dark:border-white/5 shadow-sm flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-zinc-500 uppercase tracking-wider">{lang === 'id' ? 'Status Pelindung' : 'Protection Status'}</div>
                  <div className="text-sm font-black mt-1 flex items-center gap-1.5">
                    <span className={`inline-block w-2.5 h-2.5 rounded-full ${adBlockEnabled ? 'bg-emerald-500' : 'bg-red-500'}`}></span>
                    <span className="text-zinc-900 dark:text-zinc-100">{adBlockEnabled ? (lang === 'id' ? 'Aktif' : 'Enabled') : (lang === 'id' ? 'Nonaktif' : 'Disabled')}</span>
                  </div>
                </div>
                <button
                  onClick={toggleAdBlock}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all ${adBlockEnabled ? 'bg-red-500/10 hover:bg-red-500/20 text-red-500' : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500'}`}
                >
                  {adBlockEnabled ? (lang === 'id' ? 'Matikan' : 'Disable') : (lang === 'id' ? 'Aktifkan' : 'Enable')}
                </button>
              </div>

              {/* Stats Counters */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white dark:bg-zinc-900/50 p-4 rounded-2xl border border-black/10 dark:border-white/5 shadow-sm flex flex-col justify-between h-28">
                  <div className="text-[10px] font-extrabold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest leading-normal">
                    {lang === 'id' ? 'Diblokir di Halaman Ini' : 'Blocked on This Page'}
                  </div>
                  <div className="text-4xl font-black text-orange-600 dark:text-amber-500 mt-2">
                    {adblockStats.page[activeTabId] || 0}
                  </div>
                </div>
                
                <div className="bg-white dark:bg-zinc-900/50 p-4 rounded-2xl border border-black/10 dark:border-white/5 shadow-sm flex flex-col justify-between h-28">
                  <div className="text-[10px] font-extrabold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest leading-normal">
                    {lang === 'id' ? 'Diblokir Sejak Install' : 'Blocked Since Install'}
                  </div>
                  <div className="text-4xl font-black text-zinc-900 dark:text-white mt-2">
                    {adblockStats.total}
                  </div>
                </div>
              </div>

              {/* AdBlock Library Update Card */}
              <div className="bg-white dark:bg-zinc-900/50 p-4 rounded-2xl border border-black/10 dark:border-white/5 shadow-sm flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                      {lang === 'id' ? 'Library Filter AdBlock' : 'AdBlock Filter Library'}
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 flex flex-col gap-0.5">
                      <span>
                        {adblockLibInfo
                          ? `${adblockLibInfo.filterListsCount} ${lang === 'id' ? 'daftar filter aktif' : 'active filter lists'}${adblockLibInfo.sizeBytes > 0 ? ` • ${(adblockLibInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : ''}`
                          : (lang === 'id' ? 'Memuat info library...' : 'Loading library info...')}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono">
                        {lang === 'id' ? 'Terakhir diperbarui:' : 'Last updated:'}{' '}
                        {adblockLibInfo?.lastUpdated
                          ? new Date(adblockLibInfo.lastUpdated).toLocaleString()
                          : (lang === 'id' ? 'Belum tercache' : 'Not cached yet')}
                      </span>
                    </div>
                  </div>
                  {(adblockLibStatus.status === 'checking' || adblockLibStatus.status === 'updating' || adblockLibInfo?.isUpdating) && (
                    <RefreshCw size={14} className="animate-spin text-emerald-500 shrink-0 mt-0.5" />
                  )}
                </div>

                {adblockLibStatus.message && (
                  <div className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
                    adblockLibStatus.status === 'error'
                      ? 'bg-red-500/10 text-red-500 border-red-500/20'
                      : adblockLibStatus.status === 'updated' || adblockLibStatus.status === 'up-to-date'
                      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                      : 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                  }`}>
                    {adblockLibStatus.message}
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    onClick={handleCheckAdblockUpdate}
                    disabled={adblockLibStatus.status === 'checking' || adblockLibStatus.status === 'updating' || Boolean(adblockLibInfo?.isUpdating)}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-zinc-800 dark:text-zinc-200 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <Search size={12} />
                    <span>{lang === 'id' ? 'Cek Pembaruan' : 'Check Updates'}</span>
                  </button>
                  <button
                    onClick={handleForceAdblockUpdate}
                    disabled={adblockLibStatus.status === 'checking' || adblockLibStatus.status === 'updating' || Boolean(adblockLibInfo?.isUpdating)}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <RefreshCw size={12} className={(adblockLibStatus.status === 'updating' || adblockLibInfo?.isUpdating) ? 'animate-spin' : ''} />
                    <span>{lang === 'id' ? 'Update Library' : 'Update Library'}</span>
                  </button>
                </div>
              </div>

              {/* Useful Info / Explainer */}
              <div className="bg-orange-500/5 dark:bg-amber-500/5 p-3.5 rounded-2xl border border-orange-500/10 dark:border-amber-500/10 text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                <span className="font-bold text-orange-600 dark:text-amber-500 uppercase tracking-wider block mb-1">{lang === 'id' ? 'Info Pemblokir' : 'Blocker Info'}</span>
                {lang === 'id' 
                  ? 'Pemblokir iklan kami didukung oleh engine Ghostery/uBlock Origin berkinerja tinggi yang secara otomatis memotong skrip pelacakan, pop-up, dan jaringan iklan di latar belakang untuk membuat pemutaran video lebih lancar.'
                  : 'Our ad blocker is powered by a high-performance Ghostery/uBlock Origin engine that automatically cuts down tracking scripts, pop-ups, and ad networks in the background to make video playback faster and smoother.'}
              </div>

              {/* Recent Logs Section */}
              <div className="flex flex-col flex-1 min-h-[250px]">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[10px] font-extrabold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest">
                    {lang === 'id' ? 'Permintaan Terblokir Baru' : 'Recent Blocked Requests'}
                  </h3>
                  {adblockStats.recent && adblockStats.recent.length > 0 && (
                    <button
                      onClick={() => setAdblockStats(prev => ({ ...prev, recent: [] }))}
                      className="text-[9px] font-bold text-zinc-500 hover:text-red-500 uppercase tracking-widest transition-colors"
                    >
                      {lang === 'id' ? 'Bersihkan' : 'Clear'}
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto max-h-[350px] flex flex-col gap-1.5 pr-1 custom-scrollbar">
                  {!adblockStats.recent || adblockStats.recent.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-zinc-400 dark:text-zinc-500 gap-2 opacity-50 text-center py-8">
                      <ShieldAlert size={28} />
                      <p className="text-[11px] font-bold">{lang === 'id' ? 'Belum ada elemen diblokir' : 'No blocked requests yet'}</p>
                    </div>
                  ) : (
                    adblockStats.recent.filter(item => item.tabId === activeTabId || item.tabId === 'main').map((item, index) => {
                      // resource type badge coloring
                      let typeColor = 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20';
                      if (item.type === 'script') typeColor = 'bg-amber-500/10 text-amber-500 border-amber-500/20';
                      else if (item.type === 'image') typeColor = 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20';
                      else if (item.type === 'media' || item.type === 'video' || item.type === 'audio') typeColor = 'bg-blue-500/10 text-blue-500 border-blue-500/20';
                      else if (item.type === 'xhr' || item.type === 'fetch') typeColor = 'bg-purple-500/10 text-purple-500 border-purple-500/20';
                      else if (item.type === 'stylesheet') typeColor = 'bg-cyan-500/10 text-cyan-500 border-cyan-500/20';

                      return (
                        <div key={index} className="p-2.5 rounded-xl bg-white dark:bg-zinc-900/40 border border-black/10 dark:border-white/5 flex flex-col gap-1 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded border ${typeColor}`}>
                              {item.type}
                            </span>
                            <span className="text-[9px] text-zinc-400 font-mono">
                              {new Date(item.timestamp).toLocaleTimeString()}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono font-bold text-zinc-700 dark:text-zinc-300 break-all select-all leading-normal">
                            {item.url}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

            </div>
          </div>
        )}

        {/* Password Manager Sidebar */}
        {showPasswordsSidebar && !isFullscreen && (
          <div 
            style={{ width: sidebarWidth }}
            className="flex-none bg-white/5 dark:bg-black/40 backdrop-blur-md border border-transparent dark:border-transparent rounded-2xl flex flex-col z-10 h-full overflow-hidden shadow-sm"
          >
            <div className="flex items-center justify-between h-14 px-4 bg-zinc-200/5 dark:bg-white/5 border-b border-black/10 dark:border-white/10 flex-none">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <Key size={16} className="text-orange-500 dark:text-amber-500" />
                <span>{lang === 'id' ? 'Pengelola Kata Sandi' : 'Password Manager'}</span>
              </h2>
              <button 
                onClick={() => setShowPasswordsSidebar(false)}
                className="p-1.5 text-zinc-500 hover:text-orange-600 dark:hover:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 rounded-lg transition-colors"
                title={lang === 'id' ? 'Tutup Pengelola Kata Sandi' : 'Close Passwords'}
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="p-3 border-b border-black/5 dark:border-white/5 flex-none flex flex-col gap-2">
              <div className="relative">
                <input
                  type="text"
                  placeholder={lang === 'id' ? 'Cari situs atau username...' : 'Search site or username...'}
                  value={searchPasswordQuery}
                  onChange={(e) => setSearchPasswordQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-black/10 dark:border-white/10 rounded-xl text-zinc-900 dark:text-white focus:outline-none focus:border-orange-500/50 dark:focus:border-amber-500/50 transition-colors"
                />
                <Search size={12} className="absolute left-2.5 top-2.5 text-zinc-400" />
                {searchPasswordQuery && (
                  <button 
                    onClick={() => setSearchPasswordQuery('')}
                    className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              
              <div className="flex gap-2">
                <button
                  onClick={handleImportPasswords}
                  className="flex-1 py-1.5 px-2 bg-white dark:bg-zinc-900/60 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 border border-black/10 dark:border-white/10 hover:border-orange-500/30 dark:hover:border-amber-500/30 rounded-xl text-[10px] font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 hover:text-orange-600 dark:hover:text-amber-500 flex items-center justify-center gap-1.5 transition-all shadow-sm"
                  title={lang === 'id' ? 'Impor Kata Sandi dari CSV' : 'Import Passwords from CSV'}
                >
                  <FileUp size={12} />
                  <span>{lang === 'id' ? 'Impor CSV' : 'Import CSV'}</span>
                </button>
                <button
                  onClick={handleExportPasswords}
                  className="flex-1 py-1.5 px-2 bg-white dark:bg-zinc-900/60 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 border border-black/10 dark:border-white/10 hover:border-orange-500/30 dark:hover:border-amber-500/30 rounded-xl text-[10px] font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 hover:text-orange-600 dark:hover:text-amber-500 flex items-center justify-center gap-1.5 transition-all shadow-sm"
                  title={lang === 'id' ? 'Ekspor Kata Sandi ke CSV' : 'Export Passwords to CSV'}
                >
                  <FileDown size={12} />
                  <span>{lang === 'id' ? 'Ekspor CSV' : 'Export CSV'}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 custom-scrollbar flex flex-col gap-2">
              {credentials.filter(c => {
                const q = searchPasswordQuery.toLowerCase();
                return getHostname(c.url).toLowerCase().includes(q) || c.username.toLowerCase().includes(q);
              }).length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-zinc-500 gap-2 opacity-50 py-12">
                  <Key size={32} />
                  <p className="text-sm">{lang === 'id' ? 'Belum ada kata sandi tersimpan' : 'No saved passwords yet'}</p>
                </div>
              ) : (
                credentials
                  .filter(c => {
                    const q = searchPasswordQuery.toLowerCase();
                    return getHostname(c.url).toLowerCase().includes(q) || c.username.toLowerCase().includes(q);
                  })
                  .map((cred) => {
                    const isVisible = visiblePasswords[cred.id] || false;
                    const hostname = getHostname(cred.url);
                    return (
                      <div key={cred.id} className="p-3 rounded-2xl bg-white dark:bg-zinc-900/40 border border-black/10 dark:border-white/5 shadow-sm flex flex-col gap-2 group transition-all hover:border-black/20 dark:hover:border-white/10">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Globe size={12} className="text-zinc-400 shrink-0" />
                            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate" title={cred.url}>
                              {hostname}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                const ipc = getIpcRenderer();
                                if (ipc) {
                                  const popupWidth = 320;
                                  const popupHeight = 380;
                                  const x = Math.max(50, Math.round(window.innerWidth / 2 - popupWidth / 2));
                                  const y = Math.max(50, Math.round(window.innerHeight / 2 - popupHeight / 2));
                                  
                                  ipc.send('trigger-edit-password', {
                                    credential: cred,
                                    bounds: { x, y, width: popupWidth, height: popupHeight }
                                  });
                                }
                              }}
                              className="p-1 text-zinc-400 hover:text-orange-500 dark:hover:text-amber-500 hover:bg-black/5 dark:hover:bg-white/5 rounded transition-colors"
                              title={lang === 'id' ? 'Edit' : 'Edit'}
                            >
                              <Edit2 size={12} />
                            </button>
                            <button
                              onClick={async () => {
                                if (confirm(lang === 'id' ? 'Hapus kata sandi ini?' : 'Delete this password?')) {
                                  await dbService.deleteCredential(cred.id);
                                  await loadCredentials();
                                  const ipc = getIpcRenderer();
                                  if (ipc) {
                                    ipc.send('notify-credentials-changed');
                                  }
                                }
                              }}
                              className="p-1 text-zinc-400 hover:text-red-500 hover:bg-red-500/10 rounded transition-colors"
                              title={lang === 'id' ? 'Hapus' : 'Delete'}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] bg-black/5 dark:bg-white/5 p-2 rounded-xl">
                          <div className="min-w-0">
                            <span className="text-[9px] text-zinc-400 block font-bold uppercase tracking-wider">{lang === 'id' ? 'Pengguna' : 'Username'}</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              <span className="text-zinc-800 dark:text-zinc-200 truncate font-medium">{cred.username}</span>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(cred.username);
                                }}
                                className="p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                                title={lang === 'id' ? 'Salin Username' : 'Copy Username'}
                              >
                                <Copy size={10} />
                              </button>
                            </div>
                          </div>
                          <div>
                            <span className="text-[9px] text-zinc-400 block font-bold uppercase tracking-wider">{lang === 'id' ? 'Sandi' : 'Password'}</span>
                            <div className="flex items-center gap-1 mt-0.5">
                              <span className="text-zinc-800 dark:text-zinc-200 font-mono font-medium">
                                {isVisible ? cred.password : '••••••••'}
                              </span>
                              <button
                                onClick={() => {
                                  setVisiblePasswords(prev => ({ ...prev, [cred.id]: !isVisible }));
                                }}
                                className="p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                              >
                                {isVisible ? <EyeOff size={10} /> : <Eye size={10} />}
                              </button>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(cred.password);
                                }}
                                className="p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                                title={lang === 'id' ? 'Salin Sandi' : 'Copy Password'}
                              >
                                <Copy size={10} />
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Autofill button */}
                        <button
                          onClick={() => {
                            const ipc = getIpcRenderer();
                            if (ipc) {
                              ipc.send('sniffer-autofill', { username: cred.username, password: cred.password });
                            }
                          }}
                          className="w-full py-1.5 text-[10px] font-bold uppercase tracking-wider text-center bg-orange-500/10 hover:bg-orange-500 dark:bg-amber-500/10 dark:hover:bg-amber-500 text-orange-600 hover:text-white dark:text-amber-500 dark:hover:text-black rounded-xl transition-all"
                        >
                          {lang === 'id' ? 'Isi Otomatis' : 'Autofill'}
                        </button>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        )}

      </div>
      </div>

      {bookmarkContextMenu && (
        <div 
          className="fixed z-[9999] bg-white dark:bg-[#1a1a1a] border border-black/10 dark:border-white/10 rounded-lg shadow-xl py-1 min-w-[160px]"
          style={{ 
            left: Math.min(bookmarkContextMenu.x, window.innerWidth - 160), 
            top: Math.min(bookmarkContextMenu.y, window.innerHeight - 100) 
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {bookmarkContextMenu.bookmark.type === 'link' ? (
            <button
              className="w-full text-left px-4 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-2"
              onClick={() => {
                if (bookmarkContextMenu.bookmark.url) {
                  handleTabAdd(bookmarkContextMenu.bookmark.url, true);
                }
                setBookmarkContextMenu(null);
              }}
            >
              <ExternalLink size={14} />
              {t('openInNewTab', lang)}
            </button>
          ) : (
            <>
              <button
                className="w-full text-left px-4 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-2"
                onClick={() => {
                  const urls = getAllUrlsInFolder(bookmarkContextMenu.bookmark.id);
                  urls.forEach(url => handleTabAdd(url, true));
                  setBookmarkContextMenu(null);
                }}
              >
                <ExternalLink size={14} />
                {t('openAllInNewTab', lang)}
              </button>
              <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
              <button
                className="w-full text-left px-4 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-2"
                onClick={() => {
                  setFolderPrompt({ show: true, mode: 'rename', folderId: bookmarkContextMenu.bookmark.id, initialName: bookmarkContextMenu.bookmark.title });
                  setFolderPromptInput(bookmarkContextMenu.bookmark.title);
                  setBookmarkContextMenu(null);
                }}
              >
                <Edit2 size={14} />
                {t('renameFolder', lang)}
              </button>
              <button
                className="w-full text-left px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2"
                onClick={() => {
                  setDeleteConfirm({ show: true, mode: 'folder', folderId: bookmarkContextMenu.bookmark.id, folderName: bookmarkContextMenu.bookmark.title });
                  setBookmarkContextMenu(null);
                }}
              >
                <Trash2 size={14} />
                {t('deleteFolder', lang)}
              </button>
            </>
          )}
        </div>
      )}

      {bookmarkBgContextMenu && (
        <div 
          className="fixed z-[9999] bg-white dark:bg-[#1e1e1e] border border-black/10 dark:border-white/10 rounded-lg shadow-xl py-1 min-w-[160px]"
          style={{ 
            left: Math.min(bookmarkBgContextMenu.x, window.innerWidth - 160), 
            top: Math.min(bookmarkBgContextMenu.y, window.innerHeight - 100) 
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              setBookmarkSort('manual');
              setBookmarkBgContextMenu(null);
            }}
            className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${bookmarkSort === 'manual' ? 'text-orange-600 dark:text-amber-500 bg-orange-50 dark:bg-amber-500/10' : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white'}`}
          >
            <ListVideo size={14} />
            {t('sortByManual', lang)}
          </button>
          <button
            onClick={() => {
              setBookmarkSort('a-z');
              setBookmarkBgContextMenu(null);
            }}
            className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${bookmarkSort === 'a-z' ? 'text-orange-600 dark:text-amber-500 bg-orange-50 dark:bg-amber-500/10' : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white'}`}
          >
            <List size={14} />
            {t('sortByAz', lang)}
          </button>
          <button
            onClick={() => {
              setBookmarkSort('date');
              setBookmarkBgContextMenu(null);
            }}
            className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${bookmarkSort === 'date' ? 'text-orange-600 dark:text-amber-500 bg-orange-50 dark:bg-amber-500/10' : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white'}`}
          >
            <Clock size={14} />
            {t('sortByDateModified', lang)}
          </button>
          <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
          <button
            onClick={() => {
              setFolderPrompt({ show: true, mode: 'create' });
              setFolderPromptInput('');
              setBookmarkBgContextMenu(null);
            }}
            className="w-full text-left px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white flex items-center gap-2 transition-colors"
          >
            <FolderPlus size={14} />
            {t('newFolder', lang)}
          </button>
          <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
          <button
            onClick={() => {
              handleExportBookmarks();
              setBookmarkBgContextMenu(null);
            }}
            className="w-full text-left px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white flex items-center gap-2 transition-colors"
          >
            <FileDown size={14} />
            {t('exportHtmlFile', lang)}
          </button>
          <button
            onClick={() => {
              handleImportBookmarks();
              setBookmarkBgContextMenu(null);
            }}
            className="w-full text-left px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 hover:text-zinc-900 dark:hover:text-white flex items-center gap-2 transition-colors"
          >
            <FileUp size={14} />
            {t('importHtmlFile', lang)}
          </button>
          <div className="h-px bg-black/10 dark:bg-white/10 my-1" />
          <button
            onClick={() => {
              setDeleteConfirm({ show: true, mode: 'all' });
              setBookmarkBgContextMenu(null);
            }}
            className="w-full text-left px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-2 transition-colors"
          >
            <Trash2 size={14} />
            {t('deleteAllBookmarks', lang)}
          </button>
        </div>
      )}



      {showHomePrompt && (
        <div className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-md overflow-hidden border border-black/10 dark:border-white/10">
            <div className="p-4 border-b border-black/10 dark:border-white/10">
              <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">{t('setHomeAddress', lang)}</h3>
            </div>
            <div className="p-4">
              <input
                type="text"
                value={homePromptInput}
                onChange={(e) => setHomePromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveHomeAddress();
                  if (e.key === 'Escape') setShowHomePrompt(false);
                }}
                className="w-full px-3 py-2 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-lg text-zinc-900 dark:text-white focus:outline-none focus:border-orange-500/50 dark:focus:border-amber-500/50 transition-colors"
                placeholder="https://example.com"
                autoFocus
              />
            </div>
            <div className="p-4 bg-black/5 dark:bg-white/5 flex justify-end gap-2">
              <button
                onClick={() => setShowHomePrompt(false)}
                className="px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors"
              >
                {t('cancel', lang)}
              </button>
              <button
                onClick={handleSaveHomeAddress}
                className="px-4 py-2 text-sm font-medium bg-orange-500 hover:bg-orange-600 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-black rounded-lg transition-colors"
              >
                {t('save', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {folderPrompt.show && (
        <div className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-md overflow-hidden border border-black/10 dark:border-white/10">
            <div className="p-4 border-b border-black/10 dark:border-white/10">
              <h3 className="text-lg font-semibold text-zinc-900 dark:text-white">
                {folderPrompt.mode === 'create' ? t('newFolderName', lang) : t('renameFolder', lang)}
              </h3>
            </div>
            <div className="p-4">
              <input
                type="text"
                value={folderPromptInput}
                onChange={(e) => setFolderPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (folderPrompt.mode === 'create') handleCreateFolder();
                    else handleRenameFolder();
                  }
                  if (e.key === 'Escape') setFolderPrompt({ show: false, mode: 'create' });
                }}
                className="w-full px-3 py-2 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-lg text-zinc-900 dark:text-white focus:outline-none focus:border-orange-500/50 dark:focus:border-amber-500/50 transition-colors"
                placeholder={t('folderNamePlaceholder', lang)}
                autoFocus
              />
            </div>
            <div className="p-4 bg-black/5 dark:bg-white/5 flex justify-end gap-2">
              <button
                onClick={() => setFolderPrompt({ show: false, mode: 'create' })}
                className="px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors"
              >
                {t('cancel', lang)}
              </button>
              <button
                onClick={() => {
                  if (folderPrompt.mode === 'create') handleCreateFolder();
                  else handleRenameFolder();
                }}
                className="px-4 py-2 text-sm font-medium bg-orange-500 hover:bg-orange-600 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-black rounded-lg transition-colors"
              >
                {t('save', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteConfirm.show && (
        <div className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-sm overflow-hidden border border-black/10 dark:border-white/10 text-center">
            <div className="p-6">
              <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-500 flex items-center justify-center mx-auto mb-4">
                <Trash2 size={24} />
              </div>
              <h3 className="text-lg font-semibold text-zinc-900 dark:text-white mb-2">
                {deleteConfirm.mode === 'all' 
                  ? t('deleteAllBookmarksConfirm', lang) 
                  : t('deleteFolderConfirm', lang, { name: deleteConfirm.folderName })}
              </h3>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                {deleteConfirm.mode === 'all' 
                  ? t('deleteAllBookmarksDesc', lang) 
                  : t('deleteFolderDesc', lang)}
              </p>
            </div>
            <div className="p-4 bg-black/5 dark:bg-white/5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteConfirm({ show: false, mode: 'all' })}
                className="flex-1 px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors"
              >
                {t('cancel', lang)}
              </button>
              <button
                onClick={() => {
                  if (deleteConfirm.mode === 'all') handleDeleteAllBookmarks();
                  else handleDeleteFolder();
                }}
                className="flex-1 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
              >
                {t('delete', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

      {showQuickAccessModal && (
        <div className="fixed inset-0 z-[10000] bg-black/55 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111111] border border-black/10 dark:border-white/10 rounded-2xl shadow-2xl w-full max-w-md p-6 flex flex-col gap-4">
            <div className="flex justify-between items-center border-b border-black/10 dark:border-white/10 pb-3">
              <h3 className="text-zinc-900 dark:text-zinc-100 font-bold text-sm tracking-wide uppercase flex items-center gap-2">
                <Globe size={16} className="text-orange-600 dark:text-amber-500 animate-pulse" />
                {quickAccessModalMode === 'add' ? t('quickAccessAddTitle', lang) : t('quickAccessEditTitle', lang)}
              </h3>
              <button
                onClick={() => setShowQuickAccessModal(false)}
                className="text-zinc-700 dark:text-zinc-300 hover:text-orange-600 dark:hover:text-amber-500 hover:bg-orange-500/10 dark:hover:bg-amber-500/10 p-1.5 rounded-full transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] uppercase font-bold tracking-wider text-zinc-500 dark:text-zinc-400">Nama Situs / Label</label>
                <input
                  type="text"
                  value={quickAccessName}
                  onChange={(e) => setQuickAccessName(e.target.value)}
                  className="w-full bg-black/5 dark:bg-black/50 text-zinc-900 dark:text-white text-sm p-3 rounded-xl border border-black/10 dark:border-white/10 focus:border-orange-500 dark:focus:border-amber-500 focus:outline-none font-medium"
                  placeholder={t('quickAccessNamePlaceholder', lang)}
                  autoFocus
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] uppercase font-bold tracking-wider text-zinc-500 dark:text-zinc-400">Alamat URL Situs</label>
                <input
                  type="text"
                  value={quickAccessUrl}
                  onChange={(e) => setQuickAccessUrl(e.target.value)}
                  className="w-full bg-black/5 dark:bg-black/50 text-zinc-900 dark:text-white text-sm p-3 rounded-xl border border-black/10 dark:border-white/10 focus:border-orange-500 dark:focus:border-amber-500 focus:outline-none font-bold"
                  placeholder="https://example.com"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-black/10 dark:border-white/10">
              <button
                onClick={() => setShowQuickAccessModal(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                {t('cancel', lang)}
              </button>
              <button
                onClick={() => {
                  if (!quickAccessName.trim() || !quickAccessUrl.trim()) {
                    alert(t('quickAccessRequiredAlert', lang));
                    return;
                  }
                  
                  let formattedUrl = quickAccessUrl.trim();
                  if (!formattedUrl.startsWith('http://') && !formattedUrl.startsWith('https://')) {
                    formattedUrl = `https://${formattedUrl}`;
                  }

                  let updated: { name: string, url: string }[] = [];
                  if (quickAccessModalMode === 'add') {
                    updated = [...quickAccess, { name: quickAccessName.trim(), url: formattedUrl }];
                  } else if (quickAccessModalMode === 'edit' && quickAccessEditIndex !== null) {
                    updated = quickAccess.map((item, idx) => 
                      idx === quickAccessEditIndex ? { name: quickAccessName.trim(), url: formattedUrl } : item
                    );
                  }

                  setQuickAccess(updated);
                  localStorage.setItem('snifferQuickAccess', JSON.stringify(updated));
                  setShowQuickAccessModal(false);
                }}
                className="bg-orange-500 dark:bg-amber-500 hover:bg-orange-400 dark:hover:bg-amber-400 text-black font-bold uppercase tracking-wider text-xs px-5 py-2.5 rounded-xl transition-colors shadow-lg shadow-orange-500/10 dark:shadow-amber-500/10"
              >
                {t('saveSite', lang)}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};


