import React, { useEffect, useRef } from 'react';
import { soundEngine } from '../utils/audio';
import { useViewport } from '../utils/fullscreen';
import { BronzeCornerClasps } from './GuofengIcons';

type ModalStackEntry = { onClose: React.MutableRefObject<() => void>; hideClose: React.MutableRefObject<boolean> };
const modalStack: ModalStackEntry[] = [];

/** Close exactly one top-most dismissible modal for native back and accessibility bridges. */
export function closeTopModal(): boolean {
  const top = modalStack[modalStack.length - 1];
  if (!top || top.hideClose.current) return false;
  top.onClose.current();
  return true;
}

export const RuyiCloudEndSVG: React.FC<{ flip?: boolean }> = ({ flip = false }) => (
  <svg
    aria-hidden="true"
    width="18"
    height="12"
    viewBox="0 0 18 12"
    fill="none"
    style={{
      flexShrink: 0,
      transform: flip ? 'scaleX(-1)' : undefined,
      opacity: 0.9,
    }}
  >
    <path
      d="M17 6 H7.5 C5.8 6 5.2 4.2 6.4 3 C7.6 1.8 9.6 2.8 9.2 4.4 M14 6 C11 6 9.5 8.8 7 8.8 C4.5 8.8 3.2 7.2 3.2 5.6 C3.2 3.6 5.2 2 7.5 2"
      stroke="#fde047"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
    <circle cx="2" cy="6" r="1.4" fill="#fef08a" />
  </svg>
);

/* ===== Reusable Native Mobile Game Chinese Scroll Plaque Modal Shell ===== */
export const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  hideClose?: boolean;
  width?: number;
  ornament?: 'imperial';
  className?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, onClose, hideClose = false, width = 560, ornament, className, footer, children }) => {
  const vp = useViewport();
  const isShort = vp.height <= 430;
  const isNarrowW = vp.width <= 430;
  const restoreFocusRef = useRef<HTMLElement | null>(
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  const onCloseRef = useRef(onClose);
  const hideCloseRef = useRef(hideClose);

  useEffect(() => {
    onCloseRef.current = onClose;
    hideCloseRef.current = hideClose;
  }, [hideClose, onClose]);

  useEffect(() => {
    const stackEntry: ModalStackEntry = { onClose: onCloseRef, hideClose: hideCloseRef };
    modalStack.push(stackEntry);
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== stackEntry || hideCloseRef.current || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const index = modalStack.indexOf(stackEntry);
      if (index >= 0) modalStack.splice(index, 1);
    };
  }, []);

  useEffect(() => () => {
    const previous = restoreFocusRef.current;
    if (previous?.isConnected) {
      const restore = () => {
        if (previous.isConnected) previous.focus({ preventScroll: true });
      };
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(restore);
      else window.setTimeout(restore, 0);
    }
  }, []);

  return (
    <div
      className="modal-backdrop"
      onClick={hideClose ? undefined : onClose}
      style={{ padding: isShort ? '14px 10px 8px' : 12 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`wood-panel animate-pop${className ? ` ${className}` : ''}`}
        style={{
          position: 'relative',
          width: `min(${width}px, 92vw)`,
          maxHeight: isShort ? 'calc(100dvh - 24px)' : '88dvh',
          marginTop: isShort ? 8 : ornament === 'imperial' ? 20 : 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'visible',
          border: '2px solid rgba(245, 203, 92, 0.8)',
          boxShadow:
            '0 22px 54px rgba(0, 0, 0, 0.86), 0 0 0 1px #0b0402, 0 0 0 3.5px rgba(48, 18, 9, 0.92), inset 0 1.5px 0 rgba(255, 248, 214, 0.5)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 4 Equal-Aspect Gilded Key-Fret Corner Clasps */}
        <BronzeCornerClasps color="#f5cb5c" size={18} inset={5} opacity={0.76} />

        {/* Optional Imperial Auspicious Cloud Crest atop Flagship Commercial Modals (auto-hidden on short screens to keep 0 top clip) */}
        {ornament === 'imperial' && !isShort && (
          <img
            src="./art/ui_climax_cloud_crest.webp"
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            loading="lazy"
            style={{
              position: 'absolute',
              top: -42,
              left: '50%',
              transform: 'translateX(-50%)',
              height: 30,
              width: 'auto',
              pointerEvents: 'none',
              zIndex: 4,
              filter: 'drop-shadow(0 3px 8px rgba(0, 0, 0, 0.7))',
            }}
          />
        )}

        {/* Protruding Sculpted Gilded Top Title Plaque with Twin 6px Bronze Studs & Ruyi Cloud End Trims */}
        <div
          style={{
            position: 'relative',
            alignSelf: 'center',
            marginTop: isShort ? -16 : -20,
            marginBottom: subtitle ? 1 : 2,
            padding: isNarrowW ? '4px 12px' : isShort ? '3px 18px' : '5px 24px',
            maxWidth: isNarrowW ? 'calc(100% - 76px)' : 'calc(100% - 84px)',
            borderRadius: 999,
            background: 'linear-gradient(180deg, #b81d18 0%, #7f1010 60%, #4d0808 100%)',
            border: '2px solid #fde047',
            boxShadow:
              '0 4px 0 #380505, 0 8px 18px rgba(0,0,0,0.68), inset 0 1px 2px rgba(255,248,210,0.58)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: isNarrowW ? 5 : 8,
            flexShrink: 0,
            zIndex: 5,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 35% 30%, #fffbeb, #eab949 58%, #78350f)',
              boxShadow: '0 1px 2px rgba(0,0,0,0.75)',
              flexShrink: 0,
            }}
          />
          {!isNarrowW && <RuyiCloudEndSVG />}
          <div
            className="gold-text"
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: isNarrowW ? 14 : isShort ? 16 : 19,
              fontWeight: 900,
              letterSpacing: isNarrowW ? 0.8 : 2.2,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
            }}
          >
            {title}
          </div>
          {!isNarrowW && <RuyiCloudEndSVG flip />}
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 35% 30%, #fffbeb, #eab949 58%, #78350f)',
              boxShadow: '0 1px 2px rgba(0,0,0,0.75)',
              flexShrink: 0,
            }}
          />
        </div>

        {subtitle && (
          <div
            style={{
              textAlign: 'center',
              fontSize: isShort ? 10 : 11,
              fontVariantNumeric: 'tabular-nums',
              color: '#e6cfa0',
              paddingBottom: isShort ? 3 : 6,
              borderBottom: '1px solid rgba(245, 203, 92, 0.24)',
              margin: '0 52px 0 16px',
              paddingLeft: isNarrowW ? 4 : 12,
              paddingRight: isNarrowW ? 4 : 12,
              overflowWrap: 'anywhere',
              flexShrink: 0,
            }}
          >
            {subtitle}
          </div>
        )}

        {/* Protruding Circular 3D Cinnabar Close Orb (stays cleanly inside dialog right edge on <=430px portrait for 0px overflow!) */}
        {!hideClose && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onClose();
            }}
            aria-label="关闭"
            className="btn-red modal-shell-close"
            style={{
              position: 'absolute',
              top: isNarrowW ? -10 : -11,
              right: isNarrowW ? 2 : -11,
              zIndex: 6,
              width: 36,
              height: 36,
              borderRadius: '50%',
              fontSize: isShort || isNarrowW ? 14 : 15,
              fontWeight: 900,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 3px 0 #4a0707, 0 6px 14px rgba(0,0,0,0.68)',
            }}
          >
            ✕
          </button>
        )}

        {/* Scrollable Body with Symmetrical Top & Bottom Subtle Fade Cues + overscroll contain */}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 6,
              right: 6,
              top: 0,
              height: 12,
              pointerEvents: 'none',
              zIndex: 2,
              background: 'linear-gradient(180deg, rgba(44, 18, 9, 0.56) 0%, rgba(44, 18, 9, 0) 100%)',
            }}
          />
          <div
            data-modal-scroll=""
            style={{
              padding: subtitle
                ? isShort
                  ? '8px 14px 12px'
                  : '12px 16px 14px'
                : !hideClose
                  ? isShort
                    ? '28px 14px 12px'
                    : '28px 16px 14px'
                  : isShort
                    ? '8px 14px 12px'
                    : '12px 16px 14px',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              WebkitOverflowScrolling: 'touch',
              flex: 1,
              minHeight: 0,
            }}
          >
            {children}
          </div>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 6,
              right: 6,
              bottom: 0,
              height: 14,
              pointerEvents: 'none',
              zIndex: 2,
              background: 'linear-gradient(180deg, rgba(26, 10, 6, 0) 0%, rgba(26, 10, 6, 0.72) 100%)',
              borderRadius: footer ? 0 : '0 0 12px 12px',
            }}
          />
        </div>

        {/* Sticky Non-Scrolling Footer Action Bar (never cropped on short screens!) */}
        {footer && (
          <div
            style={{
              flexShrink: 0,
              padding: isShort ? '6px 14px 8px' : '9px 16px 12px',
              borderTop: '1px solid rgba(245, 203, 92, 0.3)',
              background: 'linear-gradient(180deg, rgba(36, 14, 7, 0.92), rgba(20, 8, 4, 0.98))',
              borderRadius: '0 0 14px 14px',
              position: 'relative',
              zIndex: 5,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
