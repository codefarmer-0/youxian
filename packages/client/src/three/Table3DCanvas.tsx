import React, { useEffect, useRef } from 'react';
import { Table3DEngine } from './Table3DEngine';
import {
  normalizeQualityTier,
  normalizeTableTheme,
  type Hand3DDragState,
  type Table3DCanvasProps,
} from './types';

import { detectWebGLSupport } from '../utils/webglSupport';
export { detectWebGLSupport };

/**
 * React wrapper for the Full-Evolution Three.js 3D Tabletop Engine (Phases 1-4):
 * - Phase 1: True 3D tabletop, 2-column deck, 4-seat melds/discards, 3D flips & throws
 * - Phase 2: Foreground Raycaster 3D interactive hand & 3D physical drag-arrange
 * - Phase 3: Teahouse 3D ambient architecture, 3D social props & golden dragon Hu VFX
 * - Phase 4: PMREM warm tea-house IBL, jade clearcoat PBR & Auto-LOD quality tiers
 *
 * Automatically probes WebGL & handles `webglcontextlost`, firing `onWebGLFallback()`
 * with zero black screen, and exposes `window.__YOUXIAN_3D_DEBUG__`.
 */
export const Table3DCanvas = React.memo<Table3DCanvasProps>(({
  state,
  tableTheme = 'jade',
  tileBack,
  cardBack,
  cameraPreset = 'classic3d',
  qualityTier = 'auto',
  highlightKind = null,
  actionLinkedTileIds = [],
  actionFx,
  reducedMotion = false,
  paused = false,
  hand3DEnabled = false,
  handColumns,
  selectedTileId = null,
  canDiscard = false,
  discardableTileIds = null,
  discardTingIds,
  protectedKanKinds,
  sortWaveSeq = 0,
  activePropEvent = null,
  huEffectEvent = null,
  onSelectTile,
  onDiscard,
  onMoveTileToColumn,
  onSplitTileToNewColumn,
  onDragStateChange,
  onWebGLFallback,
  className,
  style,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Table3DEngine | null>(null);

  // Latest callback refs so engine never tears down when React re-renders callbacks
  const fallbackRef = useRef(onWebGLFallback);
  fallbackRef.current = onWebGLFallback;
  const selectTileRef = useRef(onSelectTile);
  selectTileRef.current = onSelectTile;
  const discardRef = useRef(onDiscard);
  discardRef.current = onDiscard;
  const moveColRef = useRef(onMoveTileToColumn);
  moveColRef.current = onMoveTileToColumn;
  const splitColRef = useRef(onSplitTileToNewColumn);
  splitColRef.current = onSplitTileToNewColumn;
  const dragChangeRef = useRef(onDragStateChange);
  dragChangeRef.current = onDragStateChange;

  const resolvedBack = tileBack ?? cardBack ?? 'brocade';
  const resolvedTheme = normalizeTableTheme(tableTheme);
  const resolvedQuality = normalizeQualityTier(qualityTier);

  // Mount / unmount Three.js engine once per <Table3DCanvas /> lifecycle
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (!detectWebGLSupport()) {
      if (typeof window !== 'undefined') {
        window.__YOUXIAN_3D_DEBUG__ = {
          active: false,
          renderer: 'fallback',
          tileMeshes: 0,
          hand3DCount: 0,
          cameraPreset,
          tableTheme: resolvedTheme,
          tileBack: resolvedBack,
          qualityTier: resolvedQuality,
          effectiveQuality: 'low',
          effectiveDpr: 0,
          pbrClearcoat: false,
          iblActive: false,
          teahouseEnv: false,
          hand3DActive: false,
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
      qualityTier: resolvedQuality,
      reducedMotion,
      hand3DEnabled,
      onWebGLFallback: (reason) => fallbackRef.current?.(reason),
      onSelectTile: (tileId) => selectTileRef.current?.(tileId),
      onDiscard: (tileId) => discardRef.current?.(tileId),
      onMoveTileToColumn: (tileId, targetCol) => moveColRef.current?.(tileId, targetCol),
      onSplitTileToNewColumn: (tileId, insertIdx) => splitColRef.current?.(tileId, insertIdx),
      onDragStateChange: (drag: Hand3DDragState) => dragChangeRef.current?.(drag),
    });
    engineRef.current = engine;

    if (engine.isActive()) {
      engine.setHighlightKind(highlightKind);
      engine.syncState(state);
      if (handColumns) {
        engine.syncHand3D({
          columns: handColumns,
          selectedTileId,
          canDiscard,
          discardableTileIds,
          discardTingIds,
          protectedKanKinds,
          sortWaveSeq,
          actionLinkedTileIds,
        });
      }
      if (actionFx) engine.syncActionFx(actionFx);
      if (activePropEvent) engine.triggerPropEvent(activePropEvent);
      if (huEffectEvent) engine.triggerHuEffectEvent(huEffectEvent);
      engine.renderNow();
      if (paused) engine.setPaused(true);
    }

    const handleResize = () => {
      if (!el || !engineRef.current) return;
      engineRef.current.resize(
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
      engine.dispose();
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
    };
  }, []);

  // Sync visual & quality preferences without recreating WebGL context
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
    engineRef.current?.setQualityTier(resolvedQuality);
  }, [resolvedQuality]);

  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    engineRef.current?.setHighlightKind(highlightKind);
  }, [highlightKind]);

  useEffect(() => {
    engineRef.current?.setHand3DEnabled(hand3DEnabled);
  }, [hand3DEnabled]);

  // Sync Phase 2 3D interactive hand columns & hints
  useEffect(() => {
    if (!engineRef.current) return;
    engineRef.current.syncHand3D({
      columns: handColumns ?? [],
      selectedTileId,
      canDiscard,
      discardableTileIds,
      discardTingIds,
      protectedKanKinds,
      sortWaveSeq,
      actionLinkedTileIds,
    });
  }, [
    handColumns,
    selectedTileId,
    canDiscard,
    discardableTileIds,
    discardTingIds,
    protectedKanKinds,
    sortWaveSeq,
    actionLinkedTileIds,
  ]);

  // Sync tabletop state
  useEffect(() => {
    engineRef.current?.syncState(state);
  }, [state]);

  // Sync heavy action FX
  useEffect(() => {
    if (actionFx && actionFx.length > 0) {
      engineRef.current?.syncActionFx(actionFx);
    }
  }, [actionFx]);

  // Sync Phase 3 interactive social 3D prop projectiles
  useEffect(() => {
    if (activePropEvent) {
      engineRef.current?.triggerPropEvent(activePropEvent);
    }
  }, [activePropEvent]);

  // Sync Phase 3 epic Hu 3D golden dragon & auspicious cloud celebration
  useEffect(() => {
    if (huEffectEvent) {
      engineRef.current?.triggerHuEffectEvent(huEffectEvent);
    }
  }, [huEffectEvent]);

  return (
    <div
      ref={containerRef}
      className={className}
      aria-hidden={hand3DEnabled ? undefined : 'true'}
      data-testid="table-3d-canvas"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 0,
        overflow: 'hidden',
        pointerEvents: hand3DEnabled ? 'auto' : 'none',
        touchAction: hand3DEnabled ? 'none' : undefined,
        backgroundColor: '#120905',
        ...style,
      }}
    >
      {state.phase === 'playing' && state.deckRemaining > 0 && (
        <div
          data-testid="table-3d-deck-count"
          aria-label={`牌墩余牌 ${state.deckRemaining}`}
          style={{
          position: 'absolute',
          left: '50%',
          top: '56%',
          transform: 'translate(-50%, 0)',
          zIndex: 2,
          padding: '3px 9px',
          borderRadius: 999,
          border: '1px solid rgba(253,224,71,0.42)',
          background: 'rgba(28, 12, 7, 0.68)',
          color: '#fde68a',
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: 0.5,
          pointerEvents: 'none',
          textShadow: '0 1px 3px rgba(0,0,0,0.8)',
          }}
        >
          余 {Math.max(0, state.deckRemaining)}
        </div>
      )}
    </div>
  );
});

Table3DCanvas.displayName = 'Table3DCanvas';
