import { useCallback, useEffect, useState } from 'react';
import { isNativeCapacitorApp } from '../services/serverConfig';

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function isFullscreenAvailable(): boolean {
  if (typeof document === 'undefined' || isNativeCapacitorApp()) return false;
  const doc = document as FullscreenDoc;
  const el = document.documentElement as FullscreenEl;
  return Boolean(
    doc.fullscreenEnabled ||
      doc.webkitFullscreenEnabled ||
      el.requestFullscreen ||
      el.webkitRequestFullscreen,
  );
}

export function getIsFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDoc;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function enterFullscreenLandscape(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FullscreenEl;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    }
  } catch {
    return false;
  }
  try {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    await orient?.lock?.('landscape');
  } catch {
    // Orientation lock is optional and unsupported on desktop / some iOS browsers
  }
  return getIsFullscreen();
}

export async function exitFullscreenMode(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as FullscreenDoc;
  try {
    if (doc.exitFullscreen && doc.fullscreenElement) {
      await doc.exitFullscreen();
    } else if (doc.webkitExitFullscreen && doc.webkitFullscreenElement) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore
  }
  try {
    screen.orientation?.unlock?.();
  } catch {
    // ignore
  }
}

export function useFullscreen() {
  const [supported] = useState(() => isFullscreenAvailable());
  const [isFullscreen, setIsFullscreen] = useState(() => getIsFullscreen());

  useEffect(() => {
    const sync = () => setIsFullscreen(getIsFullscreen());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (getIsFullscreen()) {
      await exitFullscreenMode();
    } else {
      await enterFullscreenLandscape();
    }
    setIsFullscreen(getIsFullscreen());
  }, []);

  const enterLandscape = useCallback(async () => {
    await enterFullscreenLandscape();
    setIsFullscreen(getIsFullscreen());
  }, []);

  return { supported, isFullscreen, toggleFullscreen, enterLandscape };
}

export interface ViewportMetrics {
  width: number;
  height: number;
  isPortrait: boolean;
  isNarrowPortrait: boolean;
  isShortLandscape: boolean;
  isUltraShort: boolean;
}

function readViewport(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 800,
      isPortrait: false,
      isNarrowPortrait: false,
      isShortLandscape: false,
      isUltraShort: false,
    };
  }
  const vv = window.visualViewport;
  const width = Math.round(vv?.width || window.innerWidth);
  const height = Math.round(vv?.height || window.innerHeight);
  const isPortrait = height > width;
  return {
    width,
    height,
    isPortrait,
    isNarrowPortrait: isPortrait && width < 640,
    isShortLandscape: !isPortrait && height <= 460,
    isUltraShort: !isPortrait && height <= 385,
  };
}

export function useViewport(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => readViewport());

  useEffect(() => {
    const update = () => setMetrics(readViewport());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  return metrics;
}
