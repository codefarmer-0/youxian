import * as THREE from 'three';

export interface TeahouseEnvMapHandle {
  readonly texture: THREE.Texture;
  readonly renderTarget: THREE.WebGLRenderTarget;
  dispose(): void;
}

/**
 * Procedurally synthesizes a lightweight warm Hunan tea-house indoor PMREM IBL environment map
 * using THREE.PMREMGenerator (zero external HDRI files, < 8ms build time).
 *
 * Designed specifically for:
 * - Warm jade-ivory clearcoat reflections on 3D Zipai tiles (MeshPhysicalMaterial)
 * - Soft satin lacquer specular sheen on carved mahogany table rails
 * - Authentic warm-gold glints on brushed antique bronze corner mounts & Hu coins
 * - Reusable by both Table3DEngine and Lobby3DScene, with airtight GPU disposal.
 */
export function createTeahouseEnvMap(renderer: THREE.WebGLRenderer): TeahouseEnvMapHandle {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1c0e07);

  const tempGeoms: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  const addPanel = (
    w: number,
    h: number,
    pos: [number, number, number],
    lookAt: [number, number, number],
    colorHex: number,
    intensity: number,
  ) => {
    const geom = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    tempGeoms.push(geom);
    tempMats.push(mat);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Warm interior timber dome shell
  const shellGeom = new THREE.SphereGeometry(22, 16, 12);
  const shellMat = new THREE.MeshBasicMaterial({
    color: 0x261309,
    side: THREE.BackSide,
  });
  tempGeoms.push(shellGeom);
  tempMats.push(shellMat);
  envScene.add(new THREE.Mesh(shellGeom, shellMat));

  // 1. Primary overhead silk pendant chandelier softbox (warm jade sky #fff6e3 -> silky clearcoat highlight)
  addPanel(9.5, 6.5, [0, 11.5, 0.5], [0, 0, 0], 0xfff6e3, 2.25);

  // 2. Front-top soft warm skylight strip (illuminates upright 3D hand tiles with mutton-fat jade sheen)
  addPanel(12.0, 4.2, [0, 8.2, 10.5], [0, 0, 0], 0xfff2d8, 1.38);

  // 3. Flanking warm palace lantern panels lowered to y=3.6 (#ffcf7a / #ffb74d -> rich antique lacquer rail reflections)
  addPanel(5.2, 6.0, [-11.5, 3.6, -3.5], [0, 0, 0], 0xffcf7a, 1.72);
  addPanel(5.2, 6.0, [11.5, 3.6, -3.5], [0, 0, 0], 0xffb74d, 1.72);

  // 4. Far carved lattice window warm tea-mist backlight
  addPanel(10.0, 4.5, [0, 4.2, -12.0], [0, 0, 0], 0xffd596, 1.05);

  // 5. Subtle warm mahogany & emerald tabletop upward bounce (eliminates cold gray undersides)
  addPanel(16.0, 12.0, [0, -9.0, 0], [0, 0, 0], 0x2c140b, 0.85);
  addPanel(8.5, 6.0, [0, -8.2, 0], [0, 0, 0], 0x164c34, 0.55);

  const renderTarget = pmrem.fromScene(envScene, 0.045);

  // Dispose temporary scene resources & generator immediately; keep only the PMREM texture
  for (const g of tempGeoms) g.dispose();
  for (const m of tempMats) m.dispose();
  pmrem.dispose();

  let disposed = false;
  return {
    texture: renderTarget.texture,
    renderTarget,
    dispose() {
      if (disposed) return;
      disposed = true;
      renderTarget.texture.dispose();
      renderTarget.dispose();
    },
  };
}
