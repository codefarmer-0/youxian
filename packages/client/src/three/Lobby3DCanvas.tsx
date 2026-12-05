import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { CardBackId } from '../utils/themePrefs';
import { Lobby3DScene, type Lobby3DDebugState } from './Lobby3DScene';
import type { QualityTier } from './types';

export interface Lobby3DCanvasHandle {
  /** Smooth 320ms 3D camera forward dive (Δz = -2.4) seamlessly into the teahouse card table */
  triggerEnterDive: () => Promise<void>;
  /** Resets the dive camera back to the roaming lobby vantage point */
  resetDive: () => void;
  /** Returns live read-only 3D lobby telemetry */
  getDebugState: () => Lobby3DDebugState | null;
}

export interface Lobby3DCanvasProps {
  qualityTier?: QualityTier;
  reducedMotion?: boolean;
  /** Declarative trigger for the 320ms forward camera dive into the card table */
  enteringTable?: boolean;
  /** Card back skin shown on the backs of the 3 floating 贰/柒/拾 jade tiles */
  cardBack?: CardBackId;
  /** Called once the 320ms enteringTable dive completes */
  onEnterDiveComplete?: () => void;
  /** Fired if WebGL is unsupported or encounters webglcontextlost (falls back to 2D lobby_bg.webp) */
  onWebGLFallback?: (reason?: string) => void;
  className?: string;
  style?: React.CSSProperties;
}

/** Lightweight pre-flight WebGL probe releasing its temporary context immediately */
function detectLobbyWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    if (!gl) return false;
    const loseExt = (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context');
    loseExt?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * React wrapper for the Phase 3 Live 3D Hunan Teahouse Roaming Lobby Scene.
 * - Strictly < 28 drawCalls, dpr <= 2, pointer-events: none so foreground UI stays effortless to tap.
 * - Probes WebGL & listens for webglcontextlost -> calls onWebGLFallback() with zero black screen.
 * - Supports both declarative `enteringTable` prop and imperative `ref.current.triggerEnterDive()`.
 * - Exposes `window.__YOUXIAN_LOBBY_3D_DEBUG__` and releases 100% of GPU memory on unmount.
 */
export const Lobby3DCanvas = forwardRef<Lobby3DCanvasHandle, Lobby3DCanvasProps>(
  (
    {
      qualityTier = 'auto',
      reducedMotion = false,
      enteringTable = false,
      cardBack = 'brocade',
      onEnterDiveComplete,
      onWebGLFallback,
      className,
      style,
    },
    ref,
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const sceneRef = useRef<Lobby3DScene | null>(null);
    const fallbackRef = useRef(onWebGLFallback);
    fallbackRef.current = onWebGLFallback;
    const diveCompleteRef = useRef(onEnterDiveComplete);
    diveCompleteRef.current = onEnterDiveComplete;

    useImperativeHandle(
      ref,
      () => ({
        triggerEnterDive: () => {
          const inst = sceneRef.current;
          if (!inst || !inst.isActive()) {
            return Promise.resolve();
          }
          return inst.triggerEnterDive();
        },
        resetDive: () => {
          sceneRef.current?.resetDive();
        },
        getDebugState: () => sceneRef.current?.getDebugState() ?? null,
      }),
      [],
    );

    // Mount / unmount Three.js lobby scene once per lifecycle
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      if (!detectLobbyWebGLSupport()) {
        if (typeof window !== 'undefined') {
          window.__YOUXIAN_LOBBY_3D_DEBUG__ = {
            active: false,
            renderer: 'fallback',
            drawCalls: 0,
            triangles: 0,
            disposed: false,
            qualityTier: qualityTier === 'low' || qualityTier === 'medium' ? qualityTier : 'high',
            enteringTable: Boolean(enteringTable),
            fps: 0,
          };
        }
        fallbackRef.current?.('webgl-unsupported');
        return;
      }

      const lobbyScene = new Lobby3DScene({
        container: el,
        qualityTier,
        reducedMotion,
        cardBack,
        onWebGLFallback: (reason) => {
          fallbackRef.current?.(reason);
        },
      });
      sceneRef.current = lobbyScene;

      if (enteringTable && lobbyScene.isActive()) {
        lobbyScene.triggerEnterDive().then(() => {
          diveCompleteRef.current?.();
        });
      }

      const handleResize = () => {
        if (!el || !sceneRef.current) return;
        sceneRef.current.resize(
          el.clientWidth || window.innerWidth,
          el.clientHeight || window.innerHeight,
        );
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
        lobbyScene.dispose();
        if (sceneRef.current === lobbyScene) {
          sceneRef.current = null;
        }
      };
    }, []);

    // Sync runtime preferences without recreating WebGL context
    useEffect(() => {
      sceneRef.current?.setQualityTier(qualityTier);
    }, [qualityTier]);

    useEffect(() => {
      sceneRef.current?.setReducedMotion(reducedMotion);
    }, [reducedMotion]);

    useEffect(() => {
      sceneRef.current?.setCardBack(cardBack);
    }, [cardBack]);

    // Sync declarative enteringTable dive trigger
    useEffect(() => {
      const inst = sceneRef.current;
      if (!inst) return;
      if (enteringTable) {
        let cancelled = false;
        inst.triggerEnterDive().then(() => {
          if (!cancelled) {
            diveCompleteRef.current?.();
          }
        });
        return () => {
          cancelled = true;
        };
      }
      inst.resetDive();
      return undefined;
    }, [enteringTable]);

    return (
      <div
        ref={containerRef}
        className={className}
        aria-hidden="true"
        data-testid="lobby-3d-canvas"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 0,
          overflow: 'hidden',
          pointerEvents: 'none',
          backgroundColor: '#160906',
          ...style,
        }}
      />
    );
  },
);

Lobby3DCanvas.displayName = 'Lobby3DCanvas';
