import React, { useEffect, useRef } from 'react';
import { Table3DEngine } from './Table3DEngine';
import { normalizeTableTheme, type Table3DCanvasProps } from './types';

/** Fast pre-flight probe to avoid noisy WebGL errors on unsupported devices/WebViews */
export function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    if (!gl) return false;
    // Release probe context immediately so we don't consume a WebGL context slot
    const loseExt = (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context');
    loseExt?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * React wrapper for the Three.js True 3D Table Engine.
 * - Automatically probes WebGL & handles `webglcontextlost`, firing `onWebGLFallback()`
 *   so GameTableScreen seamlessly falls back to the 2D painted table with zero black screen.
 * - Exposes read-only telemetry on `window.__YOUXIAN_3D_DEBUG__`.
 * - Disposes all GPU geometries, materials, textures & WebGLRenderer cleanly on unmount.
 */
export const Table3DCanvas: React.FC<Table3DCanvasProps> = ({
  state,
  tableTheme = 'jade',
  tileBack,
  cardBack,
  cameraPreset = 'classic3d',
  highlightKind = null,
  actionFx,
  reducedMotion = false,
  onWebGLFallback,
  className,
  style,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Table3DEngine | null>(null);
  const fallbackRef = useRef(onWebGLFallback);
  fallbackRef.current = onWebGLFallback;

  const resolvedBack = tileBack ?? cardBack ?? 'brocade';
  const resolvedTheme = normalizeTableTheme(tableTheme);

  // Mount / unmount the Three.js engine once per <Table3DCanvas /> lifecycle
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (!detectWebGLSupport()) {
      if (typeof window !== 'undefined') {
        window.__YOUXIAN_3D_DEBUG__ = {
          active: false,
          renderer: 'fallback',
          tileMeshes: 0,
          cameraPreset,
          tableTheme: resolvedTheme,
          tileBack: resolvedBack,
          fps: 0,
          disposed: false,
          drawCalls: 0,
          triangles: 0,
          deckCount: 0,
          spotlightActive: false,
        };
      }
      fallbackRef.current?.('webgl-unsupported');
      return;
    }

    const engine = new Table3DEngine({
      container: el,
      tableTheme: resolvedTheme,
      tileBack: resolvedBack,
      cameraPreset,
      reducedMotion,
      onWebGLFallback: (reason) => {
        fallbackRef.current?.(reason);
      },
    });
    engineRef.current = engine;

    if (engine.isActive()) {
      engine.setHighlightKind(highlightKind);
      engine.syncState(state);
      if (actionFx) engine.syncActionFx(actionFx);
    }

    const handleResize = () => {
      if (!el || !engineRef.current) return;
      engineRef.current.resize(el.clientWidth || window.innerWidth, el.clientHeight || window.innerHeight);
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleResize);
      ro.observe(el);
    }
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      ro?.disconnect();
      engine.dispose();
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
    };
  }, []);

  // Sync visual preferences without tearing down the WebGL context
  useEffect(() => {
    engineRef.current?.setTableTheme(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    engineRef.current?.setTileBack(resolvedBack);
  }, [resolvedBack]);

  useEffect(() => {
    engineRef.current?.setCameraPreset(cameraPreset);
  }, [cameraPreset]);

  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    engineRef.current?.setHighlightKind(highlightKind);
  }, [highlightKind]);

  // Sync game table state (deck, opponent standing tiles, 4-seat melds & discards, spotlight)
  useEffect(() => {
    engineRef.current?.syncState(state);
  }, [state]);

  // Sync heavy action FX (shockwaves, camera micro-shake, Hu 3D gold coins)
  useEffect(() => {
    if (actionFx && actionFx.length > 0) {
      engineRef.current?.syncActionFx(actionFx);
    }
  }, [actionFx]);

  return (
    <div
      ref={containerRef}
      className={className}
      aria-hidden="true"
      data-testid="table-3d-canvas"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        backgroundColor: '#140b07',
        ...style,
      }}
    />
  );
};

Table3DCanvas.displayName = 'Table3DCanvas';
