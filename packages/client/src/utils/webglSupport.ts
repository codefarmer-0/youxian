let cachedWebGLSupport: boolean | null = null;
let softwareRenderer = false;

/** Lightweight zero-Three.js WebGL support detector (cached so no extra contexts are created) */
export function detectWebGLSupport(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      try {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
        softwareRenderer = /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(renderer);
      } finally {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      cachedWebGLSupport = true;
      return true;
    }
  } catch {
    // ignore
  }
  cachedWebGLSupport = false;
  return false;
}

export function preferHardware3D(): boolean {
  return detectWebGLSupport() && !softwareRenderer;
}
