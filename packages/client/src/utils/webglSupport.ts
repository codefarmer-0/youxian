let cachedWebGLSupport: boolean | null = null;

/** Lightweight zero-Three.js WebGL support detector (cached so no extra contexts are created) */
export function detectWebGLSupport(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    if (gl) {
      const loseExt = (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context');
      loseExt?.loseContext?.();
      cachedWebGLSupport = true;
      return true;
    }
  } catch {
    // ignore
  }
  cachedWebGLSupport = false;
  return false;
}
