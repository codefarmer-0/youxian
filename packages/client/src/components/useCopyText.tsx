import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

function ManualCopy({ text, close }: { text: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    field.current?.select();
    return () => panel.close();
  }, []);

  return createPortal(
    <dialog
      className="wood-panel"
      aria-label="手动复制"
      ref={dialog}
      onClick={e => e.stopPropagation()}
      onCancel={close}
      onKeyDown={e => e.stopPropagation()}
      style={{ margin: 'auto', padding: 16, color: '#ffedbf', width: 'min(420px,90vw)' }}
    >
      <label>
        无法自动复制，请长按下方文字复制
        <textarea
          ref={field}
          readOnly
          value={text}
          onClick={e => e.currentTarget.select()}
          style={{ display: 'block', margin: '12px 0', width: '100%', height: text.length < 48 ? 56 : '36dvh',
            background: '#241510', color: '#fff4cd', padding: 8, fontSize: 15, borderRadius: 8,
            userSelect: 'text', WebkitUserSelect: 'text', touchAction: 'auto', resize: 'none' }}
        />
      </label>
      <button type="button" className="btn-gold" style={{ minHeight: 40, width: '100%' }} onClick={close}>关闭</button>
    </dialog>, document.body,
  );
}

export function useCopyText() {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState('');
  const request = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    request.current++;
    window.clearTimeout(timer.current);
  }, []);

  const copy = useCallback(async (text: string) => {
    const id = ++request.current;
    window.clearTimeout(timer.current);
    setCopied(false);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (request.current === id) setFallback(text);
      return false;
    }
    if (request.current !== id) return false;
    setCopied(true);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
    return true;
  }, []);

  const manualCopy = fallback ? <ManualCopy text={fallback} close={() => setFallback('')} /> : null;
  return { copied, copy, manualCopy };
}
