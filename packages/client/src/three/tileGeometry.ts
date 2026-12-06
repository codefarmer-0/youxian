import * as THREE from 'three';

/**
 * Physical 3D Hunan Zipai jade-bone tile dimensions (world units).
 * Commercial single-upright portrait golden ratio 1 : 1.33 (0.64 x 0.85) so every tile
 * displays ONE huge crystal-clear upright character ("1字 = 1张牌") with unmistakable stack counting.
 */
export const TILE_WIDTH = 0.64;
export const TILE_LENGTH = 0.85;
export const TILE_THICKNESS = 0.14;

const BEVEL_SIZE = 0.022;
const BEVEL_THICKNESS = 0.022;
const CORNER_RADIUS = 0.072;

interface PartitionedTileData {
  sidePos: number[];
  sideNorm: number[];
  sideUv: number[];
  topPos: number[];
  topNorm: number[];
  topUv: number[];
  botPos: number[];
  botNorm: number[];
  botUv: number[];
}

function buildPartitionedTileData(
  curveSegments: number,
  bevelSegments: number,
): PartitionedTileData {
  const innerW = TILE_WIDTH - BEVEL_SIZE * 2;
  const innerL = TILE_LENGTH - BEVEL_SIZE * 2;
  const hw = innerW / 2;
  const hl = innerL / 2;
  const r = Math.min(CORNER_RADIUS, hw * 0.45, hl * 0.25);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hl);
  shape.lineTo(hw - r, -hl);
  shape.quadraticCurveTo(hw, -hl, hw, -hl + r);
  shape.lineTo(hw, hl - r);
  shape.quadraticCurveTo(hw, hl, hw - r, hl);
  shape.lineTo(-hw + r, hl);
  shape.quadraticCurveTo(-hw, hl, -hw, hl - r);
  shape.lineTo(-hw, -hl + r);
  shape.quadraticCurveTo(-hw, -hl, -hw + r, -hl);

  const depth = Math.max(0.01, TILE_THICKNESS - BEVEL_THICKNESS * 2);
  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: BEVEL_THICKNESS,
    bevelSize: BEVEL_SIZE,
    bevelSegments,
    curveSegments,
    steps: 1,
  });

  // Center along extrusion axis Z, then rotate -90 deg around X so caps face +Y and -Y
  extruded.translate(0, 0, -depth / 2);
  extruded.rotateX(-Math.PI / 2);

  const nonIndexed = extruded.index ? extruded.toNonIndexed() : extruded;
  if (nonIndexed !== extruded) {
    extruded.dispose();
  }
  nonIndexed.computeVertexNormals();

  const posAttr = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = nonIndexed.getAttribute('normal') as THREE.BufferAttribute;

  const triCount = posAttr.count / 3;
  const sidePos: number[] = [];
  const sideNorm: number[] = [];
  const sideUv: number[] = [];

  const topPos: number[] = [];
  const topNorm: number[] = [];
  const topUv: number[] = [];

  const botPos: number[] = [];
  const botNorm: number[] = [];
  const botUv: number[] = [];

  const halfH = TILE_THICKNESS / 2;

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;

    const ny = (normAttr.getY(i0) + normAttr.getY(i1) + normAttr.getY(i2)) / 3;
    const avgY = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3;

    if (ny > 0.92 && avgY > halfH - 0.012) {
      for (let k = 0; k < 3; k++) {
        const idx = i0 + k;
        const x = posAttr.getX(idx);
        const y = posAttr.getY(idx);
        const z = posAttr.getZ(idx);
        topPos.push(x, y, z);
        topNorm.push(0, 1, 0);
        const u = THREE.MathUtils.clamp((x + hw) / innerW, 0, 1);
        const v = THREE.MathUtils.clamp(1 - (z + hl) / innerL, 0, 1);
        topUv.push(u, v);
      }
    } else if (ny < -0.92 && avgY < -halfH + 0.012) {
      for (let k = 0; k < 3; k++) {
        const idx = i0 + k;
        const x = posAttr.getX(idx);
        const y = posAttr.getY(idx);
        const z = posAttr.getZ(idx);
        botPos.push(x, y, z);
        botNorm.push(0, -1, 0);
        const u = THREE.MathUtils.clamp(1 - (x + hw) / innerW, 0, 1);
        const v = THREE.MathUtils.clamp(1 - (z + hl) / innerL, 0, 1);
        botUv.push(u, v);
      }
    } else {
      // Laminated bamboo-bone sandwich UV mapping for sides & chamfered bevels:
      //   u wraps smoothly around the tile perimeter (for fine bamboo fiber grain)
      //   v maps strictly from 0 (-Y back lacquer) -> 0.5 (middle gold/lacquer core seam) -> 1 (+Y Xuan-paper face)
      for (let k = 0; k < 3; k++) {
        const idx = i0 + k;
        const x = posAttr.getX(idx);
        const y = posAttr.getY(idx);
        const z = posAttr.getZ(idx);
        sidePos.push(x, y, z);
        sideNorm.push(normAttr.getX(idx), normAttr.getY(idx), normAttr.getZ(idx));
        const u = THREE.MathUtils.clamp((x + z + hw + hl) / (innerW + innerL + 0.01), 0, 1);
        const v = THREE.MathUtils.clamp((y + halfH) / TILE_THICKNESS, 0, 1);
        sideUv.push(u, v);
      }
    }
  }

  nonIndexed.dispose();

  return { sidePos, sideNorm, sideUv, topPos, topNorm, topUv, botPos, botNorm, botUv };
}

function assembleGeometry(
  groups: { pos: number[]; norm: number[]; uv: number[]; matIndex: number }[],
): THREE.BufferGeometry {
  let totalVerts = 0;
  for (const g of groups) totalVerts += g.pos.length / 3;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  const geom = new THREE.BufferGeometry();
  geom.clearGroups();

  let vertOffset = 0;
  for (const g of groups) {
    const count = g.pos.length / 3;
    positions.set(g.pos, vertOffset * 3);
    normals.set(g.norm, vertOffset * 3);
    uvs.set(g.uv, vertOffset * 2);
    geom.addGroup(vertOffset, count, g.matIndex);
    vertOffset += count;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Full 3-group sculpted double-sided jade-bone 3D Zipai tile geometry
 * (curveSegments=8, bevelSegments=4 for silky close-up rounded corners):
 *   Group 0: Ivory bone sides & smooth chamfered bevel rims
 *   Group 1: Top face (+Y)
 *   Group 2: Bottom back (-Y)
 * Used for hero spotlight & 3D lobby showcase tiles.
 */
export function createZipaiTileGeometry(): THREE.BufferGeometry {
  const d = buildPartitionedTileData(8, 4);
  return assembleGeometry([
    { pos: d.sidePos, norm: d.sideNorm, uv: d.sideUv, matIndex: 0 },
    { pos: d.topPos, norm: d.topNorm, uv: d.topUv, matIndex: 1 },
    { pos: d.botPos, norm: d.botNorm, uv: d.botUv, matIndex: 2 },
  ]);
}

/**
 * 2-group back-only geometry for InstancedMesh batching of ALL face-down tiles
 * (3 opponent standing rows + 2-column deck stack + dark-SAO hidden meld tiles).
 * Uses curveSegments=5, bevelSegments=3 to balance sculpted silhouette with mobile triangle budget.
 *   Group 0: Ivory bone sides + hidden top cap
 *   Group 1: Brocade/celadon back cap (-Y)
 */
export function createBackOnlyTileGeometry(): THREE.BufferGeometry {
  const d = buildPartitionedTileData(5, 3);
  // Pin unseen front-cap UVs into the ivory-face strata (v=0.92) so oblique top angles never flash lacquer
  const ivoryTopUv = new Array<number>(d.topUv.length);
  for (let i = 0; i < d.topUv.length; i += 2) {
    ivoryTopUv[i] = d.topUv[i];
    ivoryTopUv[i + 1] = 0.92;
  }
  return assembleGeometry([
    {
      pos: [...d.sidePos, ...d.topPos],
      norm: [...d.sideNorm, ...d.topNorm],
      uv: [...d.sideUv, ...ivoryTopUv],
      matIndex: 0,
    },
    { pos: d.botPos, norm: d.botNorm, uv: d.botUv, matIndex: 1 },
  ]);
}

/**
 * 2-group sculpted face-up geometry (curveSegments=8, bevelSegments=4) for close-up
 * foreground 3D interactive hand tiles, melds & discard rivers (omits unseen -Y underside).
 *   Group 0: Ivory bone sides & smooth rounded bevel rims
 *   Group 1: Top face (+Y)
 */
export function createFlatFaceTileGeometry(): THREE.BufferGeometry {
  const d = buildPartitionedTileData(8, 4);
  return assembleGeometry([
    { pos: d.sidePos, norm: d.sideNorm, uv: d.sideUv, matIndex: 0 },
    { pos: d.topPos, norm: d.topNorm, uv: d.topUv, matIndex: 1 },
  ]);
}
