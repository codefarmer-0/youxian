import * as THREE from 'three';

/**
 * Dual-harmonic organic candle-flame flicker in [-1, 1] for teahouse lanterns & warm lamps.
 * Restraint-tuned to avoid strobing while giving living warmth to wooden interiors.
 */
export function candleFlicker(t: number, phase = 0): number {
  return 0.62 * Math.sin(t * 2.15 + phase) + 0.38 * Math.sin(t * 5.3 + phase * 1.73);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Merges an array of static BufferGeometries into a single non-indexed BufferGeometry
 * (1 Draw Call) while preserving positions, normals, and UVs. Disposes input geometries.
 */
export function mergeStaticGeometries(inputs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexedList = inputs.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexedList) {
    const pos = g.getAttribute('position');
    if (pos) totalVerts += pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of nonIndexedList) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;
      positions[i3] = pos.getX(i);
      positions[i3 + 1] = pos.getY(i);
      positions[i3 + 2] = pos.getZ(i);
      normals[i3] = norm.getX(i);
      normals[i3 + 1] = norm.getY(i);
      normals[i3 + 2] = norm.getZ(i);
      if (uv) {
        uvs[i2] = uv.getX(i);
        uvs[i2 + 1] = uv.getY(i);
      }
    }
    offset += count;
  }

  for (let i = 0; i < inputs.length; i++) {
    if (nonIndexedList[i] !== inputs[i]) {
      nonIndexedList[i].dispose();
    }
    inputs[i].dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

export interface TaperedTubeOptions {
  /** Positive tangent offset on upper edge of tip ring for oblique ceramic spout bevel */
  obliqueTipCut?: number;
  capStart?: boolean;
  capEnd?: boolean;
}

/**
 * Hand-crafted variable-radius sculpted tube geometry along a 3D curve.
 * Eliminates uniform pipe stiffness for authentic Song teapot spouts, tripod hoof legs,
 * upturned censer ears, and tapered 3D dragon bodies.
 */
export function createTaperedTubeGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  tubularSegments: number,
  radialSegments: number,
  radiusFn: (t: number) => number,
  options?: TaperedTubeOptions,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const oblique = options?.obliqueTipCut ?? 0;

  const ringCols = radialSegments + 1;
  const vertCount = (tubularSegments + 1) * ringCols;
  const positions: number[] = new Array(vertCount * 3);
  const normals: number[] = new Array(vertCount * 3);
  const uvs: number[] = new Array(vertCount * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const radialDir = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, pt);
    const r = Math.max(0.001, radiusFn(t));
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const T = frames.tangents[i];

    for (let j = 0; j <= radialSegments; j++) {
      const uFrac = j / radialSegments;
      const theta = uFrac * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      radialDir
        .set(
          cosT * N.x + sinT * B.x,
          cosT * N.y + sinT * B.y,
          cosT * N.z + sinT * B.z,
        )
        .normalize();

      // Apply authentic slanted pouring-lip cut near the tip when requested
      const bevelShift = oblique > 0 && t > 0.82 ? ((t - 0.82) / 0.18) * oblique * radialDir.y : 0;

      const idx = i * ringCols + j;
      positions[idx * 3] = pt.x + radialDir.x * r + T.x * bevelShift;
      positions[idx * 3 + 1] = pt.y + radialDir.y * r + T.y * bevelShift;
      positions[idx * 3 + 2] = pt.z + radialDir.z * r + T.z * bevelShift;

      normals[idx * 3] = radialDir.x;
      normals[idx * 3 + 1] = radialDir.y;
      normals[idx * 3 + 2] = radialDir.z;

      uvs[idx * 2] = t;
      uvs[idx * 2 + 1] = uFrac;
    }
  }

  // Outward counter-clockwise winding for right-handed (T, N, B) Frenet frame
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringCols + j;
      const b = (i + 1) * ringCols + j;
      const c = (i + 1) * ringCols + (j + 1);
      const d = i * ringCols + (j + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  // Optional clean end caps (for tripod feet or tapered stems)
  if (options?.capStart) {
    curve.getPointAt(0, pt);
    const T0 = frames.tangents[0];
    const centerIdx = positions.length / 3;
    positions.push(pt.x, pt.y, pt.z);
    normals.push(-T0.x, -T0.y, -T0.z);
    uvs.push(0, 0.5);
    for (let j = 0; j < radialSegments; j++) {
      indices.push(centerIdx, j, j + 1);
    }
  }

  if (options?.capEnd) {
    curve.getPointAt(1, pt);
    const T1 = frames.tangents[tubularSegments];
    const centerIdx = positions.length / 3;
    positions.push(pt.x, pt.y, pt.z);
    normals.push(T1.x, T1.y, T1.z);
    uvs.push(1, 0.5);
    const base = tubularSegments * ringCols;
    for (let j = 0; j < radialSegments; j++) {
      indices.push(centerIdx, base + j + 1, base + j);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

// =============================================================================
// 1. SONG LONGQUAN CELADON TEA VESSELS (Teapot, Covered General Tea Caddy, Cup)
// =============================================================================

/**
 * Song-Dynasty Longquan Celadon Teapot (merged 1 BufferGeometry = 1 DrawCall).
 * - LatheGeometry(32) pear-shaped belly + high ring foot + inlaid domed lid + lotus bud knob
 * - Variable-radius tapered S-curve spout (r: 0.056 -> 0.024) with oblique ceramic lip bevel
 * - Refined 20x12 tapering ergonomic C-curve ear handle
 */
export function createLongquanTeapotGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Pear-shaped Song body + tall sculpted foot ring + inset lid + lotus bud knob
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.168, 0.018),
    new THREE.Vector2(0.158, 0.042), // sculpted waist above iron foot ring
    new THREE.Vector2(0.228, 0.095),
    new THREE.Vector2(0.296, 0.165),
    new THREE.Vector2(0.328, 0.245), // plump pear belly widest contour
    new THREE.Vector2(0.312, 0.320),
    new THREE.Vector2(0.256, 0.382),
    new THREE.Vector2(0.188, 0.422), // shoulder narrowing to mouth collar
    new THREE.Vector2(0.172, 0.436),
    new THREE.Vector2(0.184, 0.452), // crisp raised rim collar
    new THREE.Vector2(0.164, 0.460), // inlaid lid groove
    new THREE.Vector2(0.158, 0.478),
    new THREE.Vector2(0.118, 0.514), // arched celadon lid dome
    new THREE.Vector2(0.055, 0.534),
    new THREE.Vector2(0.036, 0.546), // finial neck
    new THREE.Vector2(0.062, 0.576), // lotus bud pearl knob
    new THREE.Vector2(0.046, 0.606),
    new THREE.Vector2(0.015, 0.624),
    new THREE.Vector2(0.0, 0.628),
  ];
  parts.push(new THREE.LatheGeometry(profile, 32));

  // 2. Sculpted variable-radius tapered S-curve pouring spout (r: 0.056 -> 0.024 + oblique tip)
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.25, 0.19, 0),
    new THREE.Vector3(0.38, 0.22, 0),
    new THREE.Vector3(0.465, 0.345, 0),
    new THREE.Vector3(0.545, 0.445, 0),
    new THREE.Vector3(0.585, 0.472, 0),
  ]);
  const spout = createTaperedTubeGeometry(
    spoutCurve,
    20,
    12,
    (t) => 0.056 * (1 - t) + 0.024 * t + Math.sin(t * Math.PI) * 0.004,
    { obliqueTipCut: 0.022, capEnd: false },
  );
  parts.push(spout);

  // 3. Sculpted 20x12 ergonomic C-curve ear handle with gentle thumb taper
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.39, 0),
    new THREE.Vector3(-0.37, 0.425, 0),
    new THREE.Vector3(-0.465, 0.335, 0),
    new THREE.Vector3(-0.455, 0.205, 0),
    new THREE.Vector3(-0.34, 0.125, 0),
    new THREE.Vector3(-0.255, 0.115, 0),
  ]);
  const handle = createTaperedTubeGeometry(
    handleCurve,
    20,
    12,
    (t) => 0.036 - 0.008 * Math.sin(t * Math.PI),
  );
  parts.push(handle);

  return mergeStaticGeometries(parts);
}

/**
 * Dedicated Covered Song/Ming General Tea Caddy (带盖将军茶叶罐, LatheGeometry(28)).
 * Permanently replaces the scaled-up open teacup ("green bucket" artifact).
 */
export function createTeaCaddyGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.135, 0.0), // iron foot ring
    new THREE.Vector2(0.148, 0.022),
    new THREE.Vector2(0.140, 0.044),
    new THREE.Vector2(0.195, 0.13), // slender lower body rising to broad shoulder
    new THREE.Vector2(0.245, 0.255),
    new THREE.Vector2(0.262, 0.345), // majestic broad General-Jar shoulder
    new THREE.Vector2(0.236, 0.415),
    new THREE.Vector2(0.172, 0.455), // tapered neck
    new THREE.Vector2(0.162, 0.472),
    new THREE.Vector2(0.196, 0.482), // overhanging fitted dome lid lip (clearly sealed!)
    new THREE.Vector2(0.192, 0.506),
    new THREE.Vector2(0.155, 0.555), // graceful arched general-helmet dome lid
    new THREE.Vector2(0.088, 0.592),
    new THREE.Vector2(0.036, 0.608), // finial stem
    new THREE.Vector2(0.058, 0.642), // treasure-pearl finial knob (宝珠钮)
    new THREE.Vector2(0.042, 0.676),
    new THREE.Vector2(0.012, 0.695),
    new THREE.Vector2(0.0, 0.698),
  ];
  return new THREE.LatheGeometry(profile, 28);
}

/** Refined Song Celadon Teacup (LatheGeometry(24)) with delicate foot & flared lip */
export function createCeladonCupGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.068, 0.0),
    new THREE.Vector2(0.074, 0.018),
    new THREE.Vector2(0.070, 0.032),
    new THREE.Vector2(0.108, 0.078),
    new THREE.Vector2(0.138, 0.138),
    new THREE.Vector2(0.156, 0.186), // delicately flared tea-tasting rim
    new THREE.Vector2(0.148, 0.192),
    new THREE.Vector2(0.136, 0.155),
    new THREE.Vector2(0.106, 0.088),
    new THREE.Vector2(0.068, 0.046),
    new THREE.Vector2(0.0, 0.042),
  ];
  return new THREE.LatheGeometry(profile, 24);
}

// =============================================================================
// 2. TRIPOD TWIN-EAR BOSHAN BRASS INCENSE BURNER (博山香炉)
// =============================================================================

/**
 * Sculpted Antique Bronze Tripod Twin-Ear Boshan Incense Burner (1 DrawCall).
 * - LatheGeometry(28) three-stage bulging belly + stepped collar + lotus-petal mountain lid + pearl finial
 * - 3 curved animal-hoof tripod legs (三弯蹄足) via createTaperedTubeGeometry
 * - 2 skyward arched ear handles (冲天双耳) via createTaperedTubeGeometry
 */
export function createBoshanCenserGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Bulging censer vessel + stepped neck + sculpted lotus Boshan lid (elevated on tripod legs y >= 0.09)
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.085),
    new THREE.Vector2(0.095, 0.092),
    new THREE.Vector2(0.168, 0.125),
    new THREE.Vector2(0.205, 0.175), // lush bulging bronze belly
    new THREE.Vector2(0.200, 0.222),
    new THREE.Vector2(0.162, 0.258), // pinched neck waist
    new THREE.Vector2(0.192, 0.282), // rolled bronze rim flange
    new THREE.Vector2(0.180, 0.296),
    new THREE.Vector2(0.152, 0.300), // lid seat
    new THREE.Vector2(0.146, 0.326), // lower lotus petal ring
    new THREE.Vector2(0.124, 0.352),
    new THREE.Vector2(0.104, 0.365), // second Boshan mountain tier
    new THREE.Vector2(0.072, 0.398),
    new THREE.Vector2(0.032, 0.415),
    new THREE.Vector2(0.046, 0.442), // treasure-pearl finial
    new THREE.Vector2(0.028, 0.468),
    new THREE.Vector2(0.0, 0.478),
  ];
  parts.push(new THREE.LatheGeometry(profile, 28));

  // 2. Three curved animal-hoof tripod legs (三弯蹄足 at 0, 120, 240 deg)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cosA * 0.135, 0.135, sinA * 0.135),
      new THREE.Vector3(cosA * 0.178, 0.085, sinA * 0.178),
      new THREE.Vector3(cosA * 0.155, 0.034, sinA * 0.155),
      new THREE.Vector3(cosA * 0.172, 0.004, sinA * 0.172),
    ]);
    const leg = createTaperedTubeGeometry(
      legCurve,
      12,
      8,
      (t) => (t < 0.72 ? 0.038 * (1 - t * 0.42) : 0.022 + (t - 0.72) * 0.036),
      { capEnd: true },
    );
    parts.push(leg);
  }

  // 3. Two upturned skyward ear handles (冲天双耳 on +-X shoulders)
  for (const sx of [-1, 1]) {
    const earCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.165, 0.235, 0),
      new THREE.Vector3(sx * 0.238, 0.275, 0),
      new THREE.Vector3(sx * 0.242, 0.352, 0),
      new THREE.Vector3(sx * 0.198, 0.376, 0),
      new THREE.Vector3(sx * 0.170, 0.312, 0),
    ]);
    const ear = createTaperedTubeGeometry(
      earCurve,
      14,
      8,
      (t) => 0.022 - 0.005 * Math.sin(t * Math.PI),
    );
    parts.push(ear);
  }

  return mergeStaticGeometries(parts);
}

// =============================================================================
// 3. OCTAGONAL UPTURNED-EAVES PALACE LANTERN & SILK TASSEL (八角飞檐宫灯)
// =============================================================================

/** Smoothly curved Palace Lantern silk body (LatheGeometry(28), height ~1.06) */
export function createPalaceLanternSilkGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.18, -0.52),
    new THREE.Vector2(0.28, -0.45),
    new THREE.Vector2(0.39, -0.28),
    new THREE.Vector2(0.445, -0.08),
    new THREE.Vector2(0.455, 0.02),
    new THREE.Vector2(0.44, 0.16),
    new THREE.Vector2(0.375, 0.34),
    new THREE.Vector2(0.26, 0.47),
    new THREE.Vector2(0.18, 0.52),
  ];
  return new THREE.LatheGeometry(profile, 28);
}

/** Helper to build an octagonal pagoda canopy / collar with upturned eaves corners */
function createOctagonShape(radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

/**
 * Carved Octagonal Upturned-Eaves Palace Lantern Canopy, Lower Base, 8 Corner Struts & Hanging Bail
 * Merged into 1 BufferGeometry (works with InstancedMesh -> 1 DrawCall for all lanterns!).
 */
export function createOctagonalLanternFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1. Upper octagonal tiered pagoda roof canopy
  const topEaves = new THREE.ExtrudeGeometry(createOctagonShape(0.36), {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.028,
    bevelSegments: 2,
  });
  topEaves.rotateX(-Math.PI / 2);
  topEaves.translate(0, 0.50, 0);
  parts.push(topEaves);

  const upperCrown = new THREE.ExtrudeGeometry(createOctagonShape(0.22), {
    depth: 0.075,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  upperCrown.rotateX(-Math.PI / 2);
  upperCrown.translate(0, 0.57, 0);
  parts.push(upperCrown);

  // 2. Lower octagonal carved collar base
  const botCollar = new THREE.ExtrudeGeometry(createOctagonShape(0.31), {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.022,
    bevelSegments: 2,
  });
  botCollar.rotateX(-Math.PI / 2);
  botCollar.translate(0, -0.56, 0);
  parts.push(botCollar);

  // 3. 8 upturned flying eaves corner finials (八角翘角飞檐) + 8 slender carved corner struts
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);

    // Upturned flying eave horn at top corner
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cosA * 0.33, 0.525, sinA * 0.33),
      new THREE.Vector3(cosA * 0.43, 0.545, sinA * 0.43),
      new THREE.Vector3(cosA * 0.48, 0.605, sinA * 0.48),
    ]);
    parts.push(
      createTaperedTubeGeometry(hornCurve, 6, 5, (t) => 0.024 * (1 - t * 0.65), { capEnd: true }),
    );

    // Subtle lower corner upturned bracket
    const botHorn = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cosA * 0.28, -0.53, sinA * 0.28),
      new THREE.Vector3(cosA * 0.38, -0.545, sinA * 0.38),
      new THREE.Vector3(cosA * 0.42, -0.51, sinA * 0.42),
    ]);
    parts.push(
      createTaperedTubeGeometry(botHorn, 5, 5, (t) => 0.018 * (1 - t * 0.6), { capEnd: true }),
    );

    // Bowed vertical palace lantern rib hugging outside the silk body
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cosA * 0.27, 0.50, sinA * 0.27),
      new THREE.Vector3(cosA * 0.455, 0.16, sinA * 0.455),
      new THREE.Vector3(cosA * 0.468, 0.0, sinA * 0.468),
      new THREE.Vector3(cosA * 0.445, -0.22, sinA * 0.445),
      new THREE.Vector3(cosA * 0.25, -0.51, sinA * 0.25),
    ]);
    parts.push(createTaperedTubeGeometry(ribCurve, 10, 5, () => 0.014));
  }

  // 4. Top bronze hanging loop & slender suspension cord up to overhead beam
  const bail = new THREE.TorusGeometry(0.065, 0.015, 6, 12);
  bail.translate(0, 0.70, 0);
  parts.push(bail);

  const cord = new THREE.CylinderGeometry(0.013, 0.013, 1.05, 6);
  cord.translate(0, 1.24, 0);
  parts.push(cord);

  return mergeStaticGeometries(parts);
}

/**
 * Sculpted Jade-Bead Chinese Knot + Flared Draped Silk Tassel (pivot at top y = 0).
 * Replaces thick yellow cylinder sticks; swings with delayed secondary phase (phase - 0.55).
 */
export function createSilkTasselGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.016, -0.02), // attachment cord
    new THREE.Vector2(0.056, -0.065), // luminous Hetian jade bead (玉珠)
    new THREE.Vector2(0.056, -0.105),
    new THREE.Vector2(0.022, -0.135),
    new THREE.Vector2(0.072, -0.175), // auspicious Chinese knot disk (中国结)
    new THREE.Vector2(0.028, -0.215),
    new THREE.Vector2(0.052, -0.245), // gold-wrapped tassel bell cap
    new THREE.Vector2(0.044, -0.275),
    new THREE.Vector2(0.068, -0.39), // flowing silk tassel strands flaring smoothly
    new THREE.Vector2(0.092, -0.54),
    new THREE.Vector2(0.104, -0.64),
    new THREE.Vector2(0.082, -0.66),
    new THREE.Vector2(0.0, -0.63),
  ];
  return new THREE.LatheGeometry(profile, 18);
}

// =============================================================================
// 4. PROCEDURAL HIGH-CRAFT PBR TEXTURES (512x512 Crackle Glaze, Bronze, Lantern, Tea, Smoke)
// =============================================================================

export interface CeladonTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose(): void;
}

/**
 * Procedural 512x512 Song Longquan Celadon Ice-Crackle Glaze (冰裂开片纹 + 紫口铁足)
 * with synchronized Color, Bump, and Roughness maps.
 */
export function createCeladonGlazeTextures(): CeladonTextureBundle {
  const size = 512;
  const rand = mulberry32(77319);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // 1. Base celadon glaze vertical gradient (cool luminous jade body, subtle purple-rim & dark iron-brown foot!)
  // Note: LatheGeometry UV v=0 is bottom (foot), v=1 is top (rim/finial). Canvas y=0 is top (v=1), y=size is bottom (v=0).
  const glazeGrad = cCtx.createLinearGradient(0, 0, 0, size);
  glazeGrad.addColorStop(0.0, '#96c9b4'); // translucent jade rim highlight
  glazeGrad.addColorStop(0.07, '#7ebba2');
  glazeGrad.addColorStop(0.45, '#6fae95'); // authentic Longquan sea-green celadon
  glazeGrad.addColorStop(0.84, '#5a947d'); // thicker pooled glaze toward foot
  glazeGrad.addColorStop(0.92, '#4a3d33'); // kiln glaze stop transition
  glazeGrad.addColorStop(1.0, '#36271f'); // authentic unglazed dark iron foot (铁足)
  cCtx.fillStyle = glazeGrad;
  cCtx.fillRect(0, 0, size, size);

  // Subtle kiln glaze pooling mottle
  for (let i = 0; i < 48; i++) {
    const x = rand() * size;
    const y = rand() * size * 0.88;
    const rad = 28 + rand() * 58;
    const g = cCtx.createRadialGradient(x, y, 2, x, y, rad);
    const bright = rand() > 0.45;
    g.addColorStop(0, bright ? 'rgba(182, 232, 212, 0.14)' : 'rgba(54, 102, 86, 0.15)');
    g.addColorStop(1, 'rgba(110, 174, 150, 0)');
    cCtx.fillStyle = g;
    cCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Base smooth glazed ceramic bump & roughness (glossy glaze ~0.20, matte unglazed iron foot ~0.82)
  bCtx.fillStyle = '#868686';
  bCtx.fillRect(0, 0, size, size);

  const roughGrad = rCtx.createLinearGradient(0, 0, 0, size);
  roughGrad.addColorStop(0.0, '#343434'); // glossy porcelain glaze
  roughGrad.addColorStop(0.88, '#3c3c3c');
  roughGrad.addColorStop(0.93, '#c8c8c8'); // matte iron foot
  roughGrad.addColorStop(1.0, '#d8d8d8');
  rCtx.fillStyle = roughGrad;
  rCtx.fillRect(0, 0, size, size);

  // 2. Song Ice-Crackle Network (冰裂开片 · 金丝铁线) generated via wrapped cellular polyline web
  const cols = 7;
  const rows = 7;
  const pts: { x: number; y: number }[][] = [];
  for (let r = 0; r <= rows; r++) {
    const rowArr: { x: number; y: number }[] = [];
    for (let c = 0; c <= cols; c++) {
      // Periodic wrap horizontally so crackle seams wrap seamlessly around LatheGeometry!
      if (c === cols) {
        rowArr.push({ x: size + rowArr[0].x, y: rowArr[0].y });
      } else {
        const jx = (rand() - 0.5) * (size / cols) * 0.62;
        const jy = (rand() - 0.5) * (size / rows) * 0.62;
        rowArr.push({
          x: (c / cols) * size + jx,
          y: (r / rows) * size * 0.90 + jy,
        });
      }
    }
    pts.push(rowArr);
  }

  const strokeCrackle = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    isGoldThread: boolean,
  ) => {
    const mx = (x1 + x2) * 0.5 + (rand() - 0.5) * 14;
    const my = (y1 + y2) * 0.5 + (rand() - 0.5) * 14;

    cCtx.strokeStyle = isGoldThread
      ? 'rgba(184, 142, 74, 0.34)' // 金丝 (gold-stained micro-crackle)
      : 'rgba(42, 58, 52, 0.36)'; // 铁线 (iron-dark crackle)
    cCtx.lineWidth = isGoldThread ? 1.15 : 1.45;
    cCtx.beginPath();
    cCtx.moveTo(x1, y1);
    cCtx.quadraticCurveTo(mx, my, x2, y2);
    cCtx.stroke();

    // Fine incised micro-groove in bumpMap
    bCtx.strokeStyle = 'rgba(40, 40, 40, 0.68)';
    bCtx.lineWidth = isGoldThread ? 1.2 : 1.7;
    bCtx.beginPath();
    bCtx.moveTo(x1, y1);
    bCtx.quadraticCurveTo(mx, my, x2, y2);
    bCtx.stroke();

    // Slightly rougher inside crackle fissure
    rCtx.strokeStyle = 'rgba(130, 130, 130, 0.55)';
    rCtx.lineWidth = 1.6;
    rCtx.beginPath();
    rCtx.moveTo(x1, y1);
    rCtx.quadraticCurveTo(mx, my, x2, y2);
    rCtx.stroke();
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p0 = pts[r][c];
      const pRight = pts[r][c + 1];
      const pDown = pts[r + 1][c];
      const pDiag = pts[r + 1][c + 1];
      strokeCrackle(p0.x, p0.y, pRight.x, pRight.y, rand() > 0.55);
      strokeCrackle(p0.x, p0.y, pDown.x, pDown.y, rand() > 0.5);
      if (rand() > 0.48) {
        strokeCrackle(p0.x, p0.y, pDiag.x, pDiag.y, true);
      }
    }
  }

  // Subtle gilded rim trim accent on very top lip (v -> 1, y near 0)
  cCtx.fillStyle = 'rgba(226, 186, 102, 0.52)';
  cCtx.fillRect(0, 0, size, 5);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  return {
    map,
    bumpMap,
    roughnessMap,
    dispose() {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export interface BronzeTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose(): void;
}

/**
 * Procedural 512x512 Antique Oxidized Bronze with carved cloud band & patina recesses
 * for the Boshan incense burner and palace lantern bronze fittings.
 */
export function createAntiqueBronzeTextures(): BronzeTextureBundle {
  const size = 512;
  const rand = mulberry32(55109);

  const cCan = document.createElement('canvas');
  cCan.width = size;
  cCan.height = size;
  const cCtx = cCan.getContext('2d')!;

  const bCan = document.createElement('canvas');
  bCan.width = size;
  bCan.height = size;
  const bCtx = bCan.getContext('2d')!;

  const rCan = document.createElement('canvas');
  rCan.width = size;
  rCan.height = size;
  const rCtx = rCan.getContext('2d')!;

  const baseGrad = cCtx.createLinearGradient(0, 0, 0, size);
  baseGrad.addColorStop(0, '#c89b4b');
  baseGrad.addColorStop(0.35, '#a87b32');
  baseGrad.addColorStop(0.68, '#7e5922');
  baseGrad.addColorStop(1, '#583c18');
  cCtx.fillStyle = baseGrad;
  cCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 0, size, size);

  // Subtle oxidized dark bronze patina mottling
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 14 + rand() * 44;
    const g = cCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, rand() > 0.72 ? 'rgba(64, 88, 72, 0.22)' : 'rgba(38, 24, 10, 0.28)');
    g.addColorStop(1, 'rgba(38, 24, 10, 0)');
    cCtx.fillStyle = g;
    cCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    rCtx.fillStyle = 'rgba(175, 175, 175, 0.16)';
    rCtx.beginPath();
    rCtx.arc(x, y, rad * 0.65, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Relief engraved bronze key-fret & lotus-cloud decorative band around belly waist
  const bandY = size * 0.52;
  cCtx.strokeStyle = 'rgba(244, 206, 122, 0.55)';
  cCtx.lineWidth = 3;
  cCtx.beginPath();
  cCtx.moveTo(0, bandY - 26);
  cCtx.lineTo(size, bandY - 26);
  cCtx.moveTo(0, bandY + 26);
  cCtx.lineTo(size, bandY + 26);
  cCtx.stroke();

  bCtx.strokeStyle = '#d4d4d4';
  bCtx.lineWidth = 4;
  bCtx.beginPath();
  bCtx.moveTo(0, bandY - 26);
  bCtx.lineTo(size, bandY - 26);
  bCtx.moveTo(0, bandY + 26);
  bCtx.lineTo(size, bandY + 26);
  bCtx.stroke();

  const loops = 16;
  const step = size / loops;
  for (let i = 0; i < loops; i++) {
    const cx = i * step + step * 0.5;
    cCtx.strokeStyle = 'rgba(232, 188, 96, 0.45)';
    cCtx.lineWidth = 2.2;
    cCtx.beginPath();
    cCtx.arc(cx, bandY, step * 0.34, 0, Math.PI * 1.65);
    cCtx.stroke();

    bCtx.strokeStyle = '#c8c8c8';
    bCtx.lineWidth = 2.6;
    bCtx.beginPath();
    bCtx.arc(cx, bandY, step * 0.34, 0, Math.PI * 1.65);
    bCtx.stroke();
  }

  // Pierced dark smoke vents near upper lid tier (y ~ 0.25)
  for (let i = 0; i < 12; i++) {
    const vx = ((i + 0.5) / 12) * size;
    const vy = size * 0.24;
    cCtx.fillStyle = 'rgba(30, 12, 5, 0.72)';
    cCtx.beginPath();
    cCtx.ellipse(vx, vy, 9, 15, 0, 0, Math.PI * 2);
    cCtx.fill();

    bCtx.fillStyle = '#202020';
    bCtx.beginPath();
    bCtx.ellipse(vx, vy, 9, 15, 0, 0, Math.PI * 2);
    bCtx.fill();
  }

  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bCan);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rCan);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.needsUpdate = true;

  return {
    map,
    bumpMap,
    roughnessMap,
    dispose() {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/** Radial-gradient amber tea soup texture with deep tea core, glowing golden rim & delicate ripple sheen */
export function createAmberTeaTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  const grad = ctx.createRadialGradient(c * 0.94, c * 0.92, size * 0.04, c, c, c);
  grad.addColorStop(0.0, '#7c3206'); // deep oolong/black tea core
  grad.addColorStop(0.45, '#b85c10');
  grad.addColorStop(0.78, '#e69b28'); // luminous translucent golden meniscus
  grad.addColorStop(0.92, '#fad46b');
  grad.addColorStop(1.0, '#e8bc5c'); // gold-rimmed cup lip bounce
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric ripple specular arc
  ctx.strokeStyle = 'rgba(255, 244, 198, 0.36)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.30, -Math.PI * 0.72, -Math.PI * 0.16);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 248, 224, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(c - 8, c - 8, size * 0.14, -Math.PI * 0.8, -Math.PI * 0.25);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 512x256 Gilded Auspicious Cloud Crimson Silk Palace Lantern Texture + Candle-Core EmissiveMap.
 */
export function createPalaceLanternTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;

  const cCan = document.createElement('canvas');
  cCan.width = w;
  cCan.height = h;
  const ctx = cCan.getContext('2d')!;

  const eCan = document.createElement('canvas');
  eCan.width = w;
  eCan.height = h;
  const eCtx = eCan.getContext('2d')!;

  // Warm crimson-vermilion translucent silk base
  const silkGrad = ctx.createLinearGradient(0, 0, 0, h);
  silkGrad.addColorStop(0.0, '#6e0d08');
  silkGrad.addColorStop(0.16, '#b81e10');
  silkGrad.addColorStop(0.42, '#ea4d1c');
  silkGrad.addColorStop(0.54, '#f87826'); // bright candle heart
  silkGrad.addColorStop(0.82, '#b81e10');
  silkGrad.addColorStop(1.0, '#680b06');
  ctx.fillStyle = silkGrad;
  ctx.fillRect(0, 0, w, h);

  // Candle-core emissive map (bright golden belly, muted dark-red ribs & borders)
  const emGrad = eCtx.createLinearGradient(0, 0, 0, h);
  emGrad.addColorStop(0.0, '#2a0602');
  emGrad.addColorStop(0.22, '#a82d0c');
  emGrad.addColorStop(0.48, '#ff9a38');
  emGrad.addColorStop(0.58, '#ffba52');
  emGrad.addColorStop(0.80, '#a0280a');
  emGrad.addColorStop(1.0, '#220502');
  eCtx.fillStyle = emGrad;
  eCtx.fillRect(0, 0, w, h);

  // 8 subtle structural vertical bamboo ribs
  for (let i = 0; i < 8; i++) {
    const x = (i / 8) * w;
    ctx.fillStyle = 'rgba(58, 8, 4, 0.52)';
    ctx.fillRect(x - 2, 0, 4, h);
    eCtx.fillStyle = 'rgba(20, 4, 2, 0.72)';
    eCtx.fillRect(x - 2.5, 0, 5, h);
  }

  // Golden key-fret (回字纹) embroidered bands along top & bottom collar
  const drawKeyFretBand = (yTop: number) => {
    ctx.fillStyle = 'rgba(246, 200, 92, 0.85)';
    ctx.fillRect(0, yTop, w, 4);
    ctx.fillRect(0, yTop + 18, w, 4);
    ctx.strokeStyle = 'rgba(250, 212, 108, 0.82)';
    ctx.lineWidth = 2;
    for (let x = 0; x < w; x += 24) {
      ctx.strokeRect(x + 4, yTop + 6, 16, 10);
      ctx.strokeRect(x + 8, yTop + 9, 8, 4);
    }
  };
  drawKeyFretBand(12);
  drawKeyFretBand(h - 34);

  // Delicate gilded swirling auspicious cloud filigree painted across each panel
  ctx.strokeStyle = 'rgba(252, 214, 118, 0.54)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 8; i++) {
    const cx = ((i + 0.5) / 8) * w;
    const cy = h * 0.5;
    ctx.beginPath();
    ctx.arc(cx - 10, cy - 8, 12, Math.PI * 0.4, Math.PI * 1.9);
    ctx.arc(cx + 8, cy - 12, 10, Math.PI * 1.1, Math.PI * 0.25);
    ctx.arc(cx + 10, cy + 6, 11, -Math.PI * 0.2, Math.PI * 1.2);
    ctx.stroke();

    // Subtle gold medallion outline in center of each silk bay
    ctx.strokeStyle = 'rgba(255, 224, 134, 0.38)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(252, 214, 118, 0.54)';
    ctx.lineWidth = 2.4;
  }

  const map = new THREE.CanvasTexture(cCan);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(eCan);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

/** Jade bead + crimson knot + vertical silky thread texture for palace lantern tassels */
export function createSilkTasselTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // LatheGeometry v=1 (top y=0) maps to canvas y=0; v=0 (bottom y=-0.66) maps to canvas y=h
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#d8aa4c'); // gold cord
  grad.addColorStop(0.08, '#88d0b0'); // jade bead (玉珠)
  grad.addColorStop(0.20, '#5ea88a');
  grad.addColorStop(0.24, '#c41e18'); // Chinese crimson knot
  grad.addColorStop(0.36, '#e8b648'); // gold bell collar
  grad.addColorStop(0.43, '#b81a14'); // crimson silk tassel strands
  grad.addColorStop(0.86, '#d62e1e');
  grad.addColorStop(1.0, '#f4c054'); // delicate gold-dipped tips
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine vertical silk threads on lower tassel portion
  for (let x = 0; x < w; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(65, 8, 6, 0.35)' : 'rgba(255, 198, 128, 0.22)';
    ctx.fillRect(x, h * 0.42, 1.5, h * 0.58);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Multi-lobe organic curling wispy cloud-smoke texture (replaces circular "bubble" dots!).
 */
export function createWispySmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(19403);

  ctx.clearRect(0, 0, size, size);

  // Compose 7 overlapping soft asymmetrical cloud lobes for realistic visible wispy smoke curl
  const lobes = [
    { x: 0.48, y: 0.52, r: 0.30, a: 0.58 },
    { x: 0.62, y: 0.42, r: 0.24, a: 0.48 },
    { x: 0.36, y: 0.46, r: 0.22, a: 0.44 },
    { x: 0.52, y: 0.32, r: 0.20, a: 0.40 },
    { x: 0.42, y: 0.64, r: 0.21, a: 0.36 },
    { x: 0.65, y: 0.58, r: 0.18, a: 0.32 },
    { x: 0.32, y: 0.34, r: 0.16, a: 0.28 },
  ];

  for (const l of lobes) {
    const cx = (l.x + (rand() - 0.5) * 0.04) * size;
    const cy = (l.y + (rand() - 0.5) * 0.04) * size;
    const rad = l.r * size;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0.0, `rgba(255, 250, 238, ${l.a})`);
    g.addColorStop(0.48, `rgba(246, 236, 214, ${l.a * 0.48})`);
    g.addColorStop(1.0, 'rgba(235, 224, 200, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Custom lightweight ShaderMaterial for wispy curling tea steam & sandalwood incense smoke (+0 DC).
 * Upgraded in v2.4.0 with two-tone Gongbi wisp layering (warm-white core / soft celadon-mist rim),
 * secondary low-frequency vortex UV swirl, and per-particle kind support (0 = tea, 1 = incense).
 * Uses per-vertex attributes:
 *  - aLife (0..1): tight & concentrated at birth -> swirling expansion mid-rise -> airy fade at crest
 *  - aPhase: per-wisp slow UV rotation & vortex offset
 *  - aBaseSize: base world-scale size of each wisp
 *  - aKind: 0.0 = celadon tea steam, 1.0 = Boshan sandalwood incense
 */
export function createWispySmokeShaderMaterial(
  smokeTex: THREE.Texture,
  options?: {
    color?: number;
    opacity?: number;
    incenseOpacity?: number;
    swayAmp?: number;
    pixelRatio?: number;
  },
): THREE.ShaderMaterial {
  const col = new THREE.Color(options?.color ?? 0xfff5e2);
  const opacity = options?.opacity ?? 0.56;
  const incenseOpacity = options?.incenseOpacity ?? opacity;
  const swayAmp = options?.swayAmp ?? 0.055;
  const dpr = options?.pixelRatio ?? (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1);

  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: smokeTex },
      uColor: { value: col },
      uOpacity: { value: opacity },
      uIncenseOpacity: { value: incenseOpacity },
      uSwayAmp: { value: swayAmp },
      uTime: { value: 0 },
      uPixelRatio: { value: dpr },
    },
    vertexShader: /* glsl */ `
      attribute float aLife;
      attribute float aPhase;
      attribute float aBaseSize;
      attribute float aKind;
      varying float vAlpha;
      varying float vAngle;
      varying float vPhase;
      varying float vKind;
      uniform float uPixelRatio;

      void main() {
        float life = clamp(aLife, 0.0, 1.0);
        // Smooth rise fade-in then prolonged visible wispy curl before soft top dissolve
        float fadeIn = smoothstep(0.0, 0.14, life);
        float fadeOut = 1.0 - smoothstep(0.56, 1.0, life);
        vAlpha = fadeIn * fadeOut;
        vAngle = aPhase + life * 1.45;
        vPhase = aPhase;
        vKind = aKind;

        // Concentrate narrow ribbon at origin (0.42x), expand & billow upward (2.15x)
        float expand = mix(0.42, 2.15, pow(life, 0.78));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float dist = max(1.2, -mvPosition.z);
        gl_PointSize = clamp((aBaseSize * expand * 280.0 * uPixelRatio) / dist, 4.0, 140.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uIncenseOpacity;
      uniform float uSwayAmp;
      uniform float uTime;
      varying float vAlpha;
      varying float vAngle;
      varying float vPhase;
      varying float vKind;

      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float c = cos(vAngle);
        float s = sin(vAngle);
        vec2 rotUv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + vec2(0.5);

        // Low-frequency secondary Gongbi curl vortex inside each smoke wisp
        float swirlX = sin(rotUv.y * 5.2 - uTime * 1.15 + vPhase) * uSwayAmp;
        float swirlY = cos(rotUv.x * 4.4 - uTime * 0.85 + vPhase * 1.3) * (uSwayAmp * 0.42);
        vec2 sampleUv = clamp(rotUv + vec2(swirlX, swirlY), 0.01, 0.99);

        vec4 tex = texture2D(uMap, sampleUv);
        float kindOpacity = mix(uOpacity, uIncenseOpacity, vKind);
        float alpha = tex.a * vAlpha * kindOpacity;
        if (alpha <= 0.004) discard;

        // Two-tone Gongbi wisp layering: crisp cool celadon-gray edge vs luminous warm-ivory core
        vec3 teaTint = mix(vec3(0.76, 0.85, 0.92), vec3(1.0, 0.98, 0.93), smoothstep(0.16, 0.72, tex.a));
        vec3 incenseTint = mix(vec3(0.80, 0.81, 0.86), vec3(1.0, 0.95, 0.85), smoothstep(0.16, 0.72, tex.a));
        vec3 tint = mix(teaTint, incenseTint, vKind);

        gl_FragColor = vec4(uColor * tex.rgb * tint, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
}
