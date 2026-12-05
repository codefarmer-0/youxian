import * as THREE from 'three';

export interface EpicHuOptions {
  isSelf: boolean;
  huLabel: string;
  isSpecial: boolean;
}

export interface Props3DEffectsOptions {
  reducedMotion?: boolean;
}

type PropKind = 'p_flower' | 'p_tea' | 'p_firework' | 'p_egg' | 'p_tomato' | 'p_slipper';

function normalizePropId(propId: string): PropKind {
  switch (propId) {
    case 'p_tea':
    case 'p_firework':
    case 'p_egg':
    case 'p_tomato':
    case 'p_slipper':
    case 'p_flower':
      return propId;
    default:
      return 'p_flower';
  }
}

function easeOutCubic(t: number): number {
  const c = 1 - Math.max(0, Math.min(1, t));
  return 1 - c * c * c;
}

function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function createRadialSoftTexture(
  inner: string,
  mid: string,
  outer: string,
  size = 64,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, inner);
  g.addColorStop(0.42, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Flowing golden dragon-scale & auspicious cloud stream texture for twin helix ribbons */
function createDragonRibbonTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Vertical luminous golden core -> warm amber edge gradient
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0, 'rgba(218, 92, 16, 0.08)');
  vGrad.addColorStop(0.22, 'rgba(252, 184, 46, 0.72)');
  vGrad.addColorStop(0.5, 'rgba(255, 248, 198, 1.0)');
  vGrad.addColorStop(0.78, 'rgba(252, 184, 46, 0.72)');
  vGrad.addColorStop(1, 'rgba(218, 92, 16, 0.08)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Scalloped golden dragon-scale arcs & flowing cloud streaks
  ctx.strokeStyle = 'rgba(255, 232, 148, 0.65)';
  ctx.lineWidth = 2.2;
  const cols = 12;
  const cellW = w / cols;
  for (let row = 0; row < 3; row++) {
    const cy = h * (0.26 + row * 0.24);
    const offset = row % 2 === 0 ? 0 : cellW * 0.5;
    for (let col = -1; col <= cols; col++) {
      const cx = col * cellW + offset;
      ctx.beginPath();
      ctx.arc(cx, cy, cellW * 0.48, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
    }
  }

  // Luminous golden energy filaments
  ctx.strokeStyle = 'rgba(255, 252, 224, 0.82)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 8) {
    const y = h * 0.5 + Math.sin((x / w) * Math.PI * 4) * 7;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3.5, 1);
  tex.needsUpdate = true;
  return tex;
}

/** Classical golden lotus-cloud auspicious mandala texture for Hu table halo */
function createMandalaHaloTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  const rad = ctx.createRadialGradient(c, c, size * 0.14, c, c, size * 0.49);
  rad.addColorStop(0, 'rgba(255, 232, 142, 0.0)');
  rad.addColorStop(0.42, 'rgba(255, 212, 92, 0.24)');
  rad.addColorStop(0.76, 'rgba(255, 190, 58, 0.62)');
  rad.addColorStop(0.90, 'rgba(255, 238, 170, 0.85)');
  rad.addColorStop(1, 'rgba(255, 170, 40, 0.0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Double engraved auspicious rings
  ctx.strokeStyle = 'rgba(255, 244, 186, 0.92)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.41, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(252, 204, 88, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.35, 0, Math.PI * 2);
  ctx.stroke();

  // 12 decorative cloud petals around the perimeter
  ctx.strokeStyle = 'rgba(255, 236, 152, 0.84)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const px = c + Math.cos(a) * size * 0.38;
    const py = c + Math.sin(a) * size * 0.38;
    ctx.beginPath();
    ctx.arc(px, py, 10, a - 1.1, a + 1.1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tapered ascending 3D helix curve for golden dragon ribbons */
function createDragonHelixCurve(phaseOffset: number): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const steps = 44;
  const turns = 2.25;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = phaseOffset + t * Math.PI * 2 * turns;
    // Graceful waist-then-crown amphora radius profile
    const radius = 2.65 - 0.75 * Math.sin(t * Math.PI) + 0.55 * t * t;
    const y = 0.22 + t * 4.45 + Math.sin(t * Math.PI * 3) * 0.08;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  return new THREE.CatmullRomCurve3(pts);
}

/** Authentic 3D ovoid egg silhouette via LatheGeometry */
function createEggGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI;
    // Taper top slightly narrower than bottom
    const y = -Math.cos(t) * 0.34;
    const taper = 1 - 0.18 * Math.max(0, y / 0.34);
    const r = Math.sin(t) * 0.24 * taper;
    pts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  return new THREE.LatheGeometry(pts, 14);
}

/** Graceful Song celadon teacup for p_tea prop */
function createPropCupGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.14, 0),
    new THREE.Vector2(0.16, 0.05),
    new THREE.Vector2(0.24, 0.19),
    new THREE.Vector2(0.28, 0.34),
    new THREE.Vector2(0.26, 0.35),
    new THREE.Vector2(0.22, 0.22),
    new THREE.Vector2(0.14, 0.07),
    new THREE.Vector2(0.001, 0.06),
  ];
  return new THREE.LatheGeometry(pts, 14);
}

interface BurstParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
  bounceFloor: boolean;
  age: number;
  life: number;
  alignVelocity: boolean;
}

interface ActivePropSlot {
  active: boolean;
  kind: PropKind;
  from: THREE.Vector3;
  to: THREE.Vector3;
  peakY: number;
  elapsed: number;
  flightDuration: number;
  impactDuration: number;
  impacted: boolean;
  root: THREE.Group;
  modelGroup: THREE.Group;
  impactGroup: THREE.Group;
  impactRingMesh: THREE.Mesh;
  impactRingMat: THREE.MeshBasicMaterial;
  impactRing2Mesh: THREE.Mesh;
  impactRing2Mat: THREE.MeshBasicMaterial;
  splatMesh: THREE.Mesh;
  splatMat: THREE.MeshStandardMaterial;
  yolkMesh: THREE.Mesh;
  yolkMat: THREE.MeshStandardMaterial;
  reboundPos: THREE.Vector3;
  reboundVel: THREE.Vector3;
  reboundRotVel: THREE.Vector3;
  trailTimer: number;
}

interface SteamBurstParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  tint: THREE.Color;
}

const MAX_CONCURRENT_PROPS = 5;
const MAX_BURST_PARTICLES = 140;
const MAX_STEAM_PARTICLES = 44;
const DRAGON_TUBULAR_SEGS = 72;
const DRAGON_RADIAL_SEGS = 8;
const DRAGON_SCALES_COUNT = 48;
const CLOUD_MEDALLIONS_COUNT = 24;
const HU_EMBERS_COUNT = 44;

/**
 * 3D Interactive Social Props & Epic Hu Golden Dragon Auspicious Clouds Engine.
 *
 * - 0 drawCalls when idle (all pools hidden until triggered).
 * - 6 sculpted 3D parabolic props (550ms high-arc flight peakY=2.6 + spinning + 380ms+ 3D burst):
 *   p_flower, p_tea, p_firework, p_egg, p_tomato, p_slipper.
 * - triggerEpicHu(): Twin ascending 3D helical golden dragon ribbons + 48 instanced gold scales
 *   + sculpted 3D golden cloud rings + lotus mandala halo + rising auspicious ember stream.
 * - Zero runtime geometry/material allocations; complete airtight GPU disposal.
 */
export class Props3DEffectsManager {
  public readonly group = new THREE.Group();

  private reducedMotion: boolean;
  private disposed = false;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstanced: THREE.InstancedMesh[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  // Shared prop templates & pooled active slots
  private readonly propSlots: ActivePropSlot[] = [];
  private readonly burstParticles: BurstParticle[] = [];
  private burstInstanced!: THREE.InstancedMesh;

  // Shared 3D steam/sparkle mist Points pool (for tea mist & prop trails)
  private readonly steamParticles: SteamBurstParticle[] = [];
  private steamPositions!: Float32Array;
  private steamColors!: Float32Array;
  private steamPosAttr!: THREE.BufferAttribute;
  private steamColAttr!: THREE.BufferAttribute;
  private steamPoints!: THREE.Points;

  // Shared sculpted materials for prop sub-models
  private matCrimsonPetal!: THREE.MeshStandardMaterial;
  private matRosePetal!: THREE.MeshStandardMaterial;
  private matGoldAccent!: THREE.MeshStandardMaterial;
  private matEmeraldLeaf!: THREE.MeshStandardMaterial;
  private matCeladonCup!: THREE.MeshStandardMaterial;
  private matAmberTea!: THREE.MeshStandardMaterial;
  private matFireworkBody!: THREE.MeshStandardMaterial;
  private matEggShell!: THREE.MeshStandardMaterial;
  private matTomatoSkin!: THREE.MeshStandardMaterial;
  private matSlipperSole!: THREE.MeshStandardMaterial;
  private matSlipperStrap!: THREE.MeshStandardMaterial;

  // Shared prop sub-geometries
  private geomPetal!: THREE.BufferGeometry;
  private geomSphereUnit!: THREE.BufferGeometry;
  private geomCup!: THREE.BufferGeometry;
  private geomTeaDisk!: THREE.BufferGeometry;
  private geomFireworkTube!: THREE.BufferGeometry;
  private geomFireworkCone!: THREE.BufferGeometry;
  private geomEgg!: THREE.BufferGeometry;
  private geomSole!: THREE.BufferGeometry;
  private geomStrap!: THREE.BufferGeometry;
  private geomBurstDiamond!: THREE.BufferGeometry;
  private geomRing!: THREE.BufferGeometry;
  private geomSplatDisk!: THREE.BufferGeometry;
  private geomYolkDome!: THREE.BufferGeometry;

  // Epic Hu Golden Dragon & Auspicious Cloud Ring subsystem
  private readonly huGroup = new THREE.Group();
  private huActive = false;
  private huElapsed = 0;
  private huDuration = 2.2;
  private huSpecial = false;
  private huCenter = new THREE.Vector3(0, 0, 0);

  private dragonTex!: THREE.CanvasTexture;
  private dragonCurveA!: THREE.CatmullRomCurve3;
  private dragonCurveB!: THREE.CatmullRomCurve3;
  private dragonGeomA!: THREE.TubeGeometry;
  private dragonGeomB!: THREE.TubeGeometry;
  private dragonMatA!: THREE.MeshBasicMaterial;
  private dragonMatB!: THREE.MeshBasicMaterial;
  private dragonMeshA!: THREE.Mesh;
  private dragonMeshB!: THREE.Mesh;
  private dragonScalesInstanced!: THREE.InstancedMesh;
  private dragonScalesMat!: THREE.MeshStandardMaterial;
  private cloudRingsInstanced!: THREE.InstancedMesh;
  private cloudRingsMat!: THREE.MeshStandardMaterial;
  private mandalaMesh!: THREE.Mesh;
  private mandalaMat!: THREE.MeshBasicMaterial;
  private huEmberPositions!: Float32Array;
  private huEmberColors!: Float32Array;
  private huEmberPosAttr!: THREE.BufferAttribute;
  private huEmberColAttr!: THREE.BufferAttribute;
  private huEmberPoints!: THREE.Points;
  private huEmberMat!: THREE.PointsMaterial;
  private readonly huEmberSeeds: { angle: number; radius: number; speedY: number; phase: number }[] = [];

  constructor(options?: Props3DEffectsOptions) {
    this.group.name = 'Props3DEffects';
    this.reducedMotion = Boolean(options?.reducedMotion);

    this.initSharedAssets();
    this.initPropPools();
    this.initBurstAndSteamPools();
    this.initEpicHuSystem();
  }

  private initSharedAssets(): void {
    this.matCrimsonPetal = new THREE.MeshStandardMaterial({
      color: 0xd91c34,
      emissive: 0x4a060e,
      emissiveIntensity: 0.35,
      roughness: 0.38,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    this.matRosePetal = new THREE.MeshStandardMaterial({
      color: 0xf46082,
      emissive: 0x420a18,
      emissiveIntensity: 0.28,
      roughness: 0.36,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    this.matGoldAccent = new THREE.MeshStandardMaterial({
      color: 0xffd564,
      emissive: 0x6b4306,
      emissiveIntensity: 0.42,
      roughness: 0.24,
      metalness: 0.58,
    });
    this.matEmeraldLeaf = new THREE.MeshStandardMaterial({
      color: 0x229954,
      emissive: 0x062b14,
      emissiveIntensity: 0.2,
      roughness: 0.48,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.matCeladonCup = new THREE.MeshStandardMaterial({
      color: 0x82bea6,
      emissive: 0x102820,
      emissiveIntensity: 0.22,
      roughness: 0.22,
      metalness: 0.06,
    });
    this.matAmberTea = new THREE.MeshStandardMaterial({
      color: 0xe29224,
      emissive: 0x6b3804,
      emissiveIntensity: 0.42,
      roughness: 0.16,
      metalness: 0.04,
    });
    this.matFireworkBody = new THREE.MeshStandardMaterial({
      color: 0xcc1d1d,
      emissive: 0x4d0905,
      emissiveIntensity: 0.38,
      roughness: 0.36,
      metalness: 0.16,
    });
    this.matEggShell = new THREE.MeshStandardMaterial({
      color: 0xf9efd8,
      emissive: 0x261d10,
      emissiveIntensity: 0.12,
      roughness: 0.34,
      metalness: 0.02,
    });
    this.matTomatoSkin = new THREE.MeshStandardMaterial({
      color: 0xe6291e,
      emissive: 0x400704,
      emissiveIntensity: 0.24,
      roughness: 0.22,
      metalness: 0.04,
    });
    this.matSlipperSole = new THREE.MeshStandardMaterial({
      color: 0x3b180e,
      emissive: 0x140602,
      emissiveIntensity: 0.18,
      roughness: 0.52,
      metalness: 0.08,
    });
    this.matSlipperStrap = new THREE.MeshStandardMaterial({
      color: 0xd42424,
      emissive: 0x3e0808,
      emissiveIntensity: 0.26,
      roughness: 0.36,
      metalness: 0.12,
    });

    this.ownedMaterials.push(
      this.matCrimsonPetal,
      this.matRosePetal,
      this.matGoldAccent,
      this.matEmeraldLeaf,
      this.matCeladonCup,
      this.matAmberTea,
      this.matFireworkBody,
      this.matEggShell,
      this.matTomatoSkin,
      this.matSlipperSole,
      this.matSlipperStrap,
    );

    // Sculpted cupped petal shape
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0);
    petalShape.quadraticCurveTo(0.16, 0.16, 0.10, 0.36);
    petalShape.quadraticCurveTo(0, 0.46, -0.10, 0.36);
    petalShape.quadraticCurveTo(-0.16, 0.16, 0, 0);
    this.geomPetal = new THREE.ShapeGeometry(petalShape, 5);
    this.geomSphereUnit = new THREE.SphereGeometry(1, 14, 12);
    this.geomCup = createPropCupGeometry();
    this.geomTeaDisk = new THREE.CircleGeometry(0.21, 12);
    this.geomTeaDisk.rotateX(-Math.PI / 2);
    this.geomFireworkTube = new THREE.CylinderGeometry(0.11, 0.11, 0.56, 12);
    this.geomFireworkCone = new THREE.ConeGeometry(0.125, 0.24, 12);
    this.geomEgg = createEggGeometry();

    // Slipper contoured sole + curved strap
    const soleShape = new THREE.Shape();
    soleShape.moveTo(-0.14, -0.38);
    soleShape.quadraticCurveTo(-0.20, 0.0, -0.17, 0.32);
    soleShape.quadraticCurveTo(0.0, 0.44, 0.17, 0.32);
    soleShape.quadraticCurveTo(0.20, 0.0, 0.14, -0.38);
    soleShape.quadraticCurveTo(0.0, -0.44, -0.14, -0.38);
    this.geomSole = new THREE.ExtrudeGeometry(soleShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    this.geomSole.rotateX(Math.PI / 2);
    this.geomStrap = new THREE.TorusGeometry(0.16, 0.042, 8, 14, Math.PI);

    this.geomBurstDiamond = new THREE.OctahedronGeometry(0.12, 0);
    this.geomRing = new THREE.RingGeometry(0.76, 1.0, 32);
    this.geomRing.rotateX(-Math.PI / 2);
    this.geomSplatDisk = new THREE.CylinderGeometry(0.46, 0.52, 0.035, 16);
    this.geomYolkDome = new THREE.SphereGeometry(0.18, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);

    this.ownedGeometries.push(
      this.geomPetal,
      this.geomSphereUnit,
      this.geomCup,
      this.geomTeaDisk,
      this.geomFireworkTube,
      this.geomFireworkCone,
      this.geomEgg,
      this.geomSole,
      this.geomStrap,
      this.geomBurstDiamond,
      this.geomRing,
      this.geomSplatDisk,
      this.geomYolkDome,
    );
  }

  private buildPropModel(kind: PropKind, container: THREE.Group): void {
    container.clear();

    if (kind === 'p_flower') {
      // Layered 3D crimson-gold lotus/rose flower
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const p = new THREE.Mesh(this.geomPetal, this.matCrimsonPetal);
        p.rotation.order = 'YXZ';
        p.rotation.y = a;
        p.rotation.x = 0.85;
        p.position.set(Math.sin(a) * 0.05, 0, Math.cos(a) * 0.05);
        container.add(p);
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.35;
        const p = new THREE.Mesh(this.geomPetal, this.matRosePetal);
        p.rotation.order = 'YXZ';
        p.rotation.y = a;
        p.rotation.x = 0.42;
        p.scale.setScalar(0.78);
        p.position.set(Math.sin(a) * 0.03, 0.05, Math.cos(a) * 0.03);
        container.add(p);
      }
      const core = new THREE.Mesh(this.geomSphereUnit, this.matGoldAccent);
      core.scale.set(0.11, 0.09, 0.11);
      core.position.y = 0.08;
      container.add(core);

      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const leaf = new THREE.Mesh(this.geomPetal, this.matEmeraldLeaf);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = a;
        leaf.rotation.x = 1.38;
        leaf.scale.set(0.8, 0.9, 0.8);
        leaf.position.y = -0.02;
        container.add(leaf);
      }
    } else if (kind === 'p_tea') {
      // Sculpted celadon teacup + gold rim + glowing amber tea
      const cup = new THREE.Mesh(this.geomCup, this.matCeladonCup);
      cup.position.y = -0.14;
      container.add(cup);

      const tea = new THREE.Mesh(this.geomTeaDisk, this.matAmberTea);
      tea.position.y = 0.12;
      container.add(tea);

      const rim = new THREE.Mesh(this.geomStrap, this.matGoldAccent);
      rim.rotation.x = Math.PI / 2;
      rim.scale.set(1.65, 1.65, 0.38);
      rim.position.y = 0.20;
      container.add(rim);
    } else if (kind === 'p_firework') {
      // Vermilion-and-gold lacquer firework rocket
      const body = new THREE.Mesh(this.geomFireworkTube, this.matFireworkBody);
      container.add(body);

      const nose = new THREE.Mesh(this.geomFireworkCone, this.matGoldAccent);
      nose.position.y = 0.40;
      container.add(nose);

      const collar = new THREE.Mesh(this.geomFireworkTube, this.matGoldAccent);
      collar.scale.set(1.12, 0.14, 1.12);
      collar.position.y = -0.22;
      container.add(collar);
    } else if (kind === 'p_egg') {
      const egg = new THREE.Mesh(this.geomEgg, this.matEggShell);
      container.add(egg);
    } else if (kind === 'p_tomato') {
      const body = new THREE.Mesh(this.geomSphereUnit, this.matTomatoSkin);
      body.scale.set(0.32, 0.25, 0.32);
      container.add(body);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const leaf = new THREE.Mesh(this.geomPetal, this.matEmeraldLeaf);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = a;
        leaf.rotation.x = 1.32;
        leaf.scale.set(0.45, 0.48, 0.45);
        leaf.position.y = 0.23;
        container.add(leaf);
      }
    } else {
      // p_slipper: contoured sole + arched strap + gold trim bar
      const sole = new THREE.Mesh(this.geomSole, this.matSlipperSole);
      container.add(sole);

      const strap = new THREE.Mesh(this.geomStrap, this.matSlipperStrap);
      strap.position.set(0, 0.02, 0.08);
      strap.scale.set(1.06, 0.86, 1.45);
      container.add(strap);

      const trim = new THREE.Mesh(this.geomStrap, this.matGoldAccent);
      trim.position.set(0, 0.03, 0.14);
      trim.scale.set(1.08, 0.88, 0.35);
      container.add(trim);
    }
  }

  private initPropPools(): void {
    for (let i = 0; i < MAX_CONCURRENT_PROPS; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const modelGroup = new THREE.Group();
      root.add(modelGroup);

      const impactGroup = new THREE.Group();
      impactGroup.visible = false;
      root.add(impactGroup);

      const impactRingMat = new THREE.MeshBasicMaterial({
        color: 0xffd564,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const impactRingMesh = new THREE.Mesh(this.geomRing, impactRingMat);
      impactRingMesh.position.y = 0.06;
      impactGroup.add(impactRingMesh);

      const impactRing2Mat = new THREE.MeshBasicMaterial({
        color: 0xffe89e,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const impactRing2Mesh = new THREE.Mesh(this.geomRing, impactRing2Mat);
      impactRing2Mesh.position.y = 0.065;
      impactGroup.add(impactRing2Mesh);

      const splatMat = new THREE.MeshStandardMaterial({
        color: 0xfbf5e6,
        roughness: 0.28,
        metalness: 0.04,
        transparent: true,
        opacity: 0,
      });
      const splatMesh = new THREE.Mesh(this.geomSplatDisk, splatMat);
      splatMesh.position.y = 0.04;
      splatMesh.visible = false;
      impactGroup.add(splatMesh);

      const yolkMat = new THREE.MeshStandardMaterial({
        color: 0xffb300,
        emissive: 0x6b3d00,
        emissiveIntensity: 0.32,
        roughness: 0.14,
        metalness: 0.04,
        transparent: true,
        opacity: 0,
      });
      const yolkMesh = new THREE.Mesh(this.geomYolkDome, yolkMat);
      yolkMesh.position.y = 0.05;
      yolkMesh.visible = false;
      impactGroup.add(yolkMesh);

      this.ownedMaterials.push(impactRingMat, impactRing2Mat, splatMat, yolkMat);
      this.group.add(root);

      this.propSlots.push({
        active: false,
        kind: 'p_flower',
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        peakY: 2.6,
        elapsed: 0,
        flightDuration: 0.55,
        impactDuration: 0.85,
        impacted: false,
        root,
        modelGroup,
        impactGroup,
        impactRingMesh,
        impactRingMat,
        impactRing2Mesh,
        impactRing2Mat,
        splatMesh,
        splatMat,
        yolkMesh,
        yolkMat,
        reboundPos: new THREE.Vector3(),
        reboundVel: new THREE.Vector3(),
        reboundRotVel: new THREE.Vector3(),
        trailTimer: 0,
      });
    }
  }

  private initBurstAndSteamPools(): void {
    // 1. Batched 3D impact burst particles (petals, firework streaks, eggshells, tomato drops, stars)
    const burstMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
    });
    this.ownedMaterials.push(burstMat);

    this.burstInstanced = new THREE.InstancedMesh(
      this.geomBurstDiamond,
      burstMat,
      MAX_BURST_PARTICLES,
    );
    this.burstInstanced.frustumCulled = false;
    this.burstInstanced.count = 0;
    this.burstInstanced.visible = false;
    const initColor = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_BURST_PARTICLES; i++) {
      this.burstInstanced.setColorAt(i, initColor);
      this.burstParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
        color: new THREE.Color(0xffffff),
        gravity: 9.8,
        drag: 0.98,
        bounceFloor: false,
        age: 0,
        life: 0.6,
        alignVelocity: false,
      });
    }
    if (this.burstInstanced.instanceColor) {
      this.burstInstanced.instanceColor.needsUpdate = true;
    }
    this.ownedInstanced.push(this.burstInstanced);
    this.group.add(this.burstInstanced);

    // 2. Soft mist / trail Points pool (tea mist + golden sparkle trails)
    const steamTex = createRadialSoftTexture(
      'rgba(255, 250, 232, 0.92)',
      'rgba(255, 224, 152, 0.42)',
      'rgba(255, 190, 92, 0)',
      64,
    );
    this.ownedTextures.push(steamTex);

    this.steamPositions = new Float32Array(MAX_STEAM_PARTICLES * 3);
    this.steamColors = new Float32Array(MAX_STEAM_PARTICLES * 3);
    const steamGeom = new THREE.BufferGeometry();
    this.steamPosAttr = new THREE.BufferAttribute(this.steamPositions, 3);
    this.steamColAttr = new THREE.BufferAttribute(this.steamColors, 3);
    this.steamPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.steamColAttr.setUsage(THREE.DynamicDrawUsage);
    steamGeom.setAttribute('position', this.steamPosAttr);
    steamGeom.setAttribute('color', this.steamColAttr);
    this.ownedGeometries.push(steamGeom);

    const steamMat = new THREE.PointsMaterial({
      map: steamTex,
      size: 0.68,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.68,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ownedMaterials.push(steamMat);

    this.steamPoints = new THREE.Points(steamGeom, steamMat);
    this.steamPoints.frustumCulled = false;
    this.steamPoints.visible = false;
    this.group.add(this.steamPoints);

    for (let i = 0; i < MAX_STEAM_PARTICLES; i++) {
      this.steamParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.8,
        tint: new THREE.Color(0xfff4d4),
      });
    }
  }

  private initEpicHuSystem(): void {
    this.huGroup.visible = false;
    this.group.add(this.huGroup);

    // 1. Twin helical 3D golden auspicious dragon stream tubes
    this.dragonTex = createDragonRibbonTexture();
    const mandalaTex = createMandalaHaloTexture();
    const emberTex = createRadialSoftTexture(
      'rgba(255, 252, 224, 1.0)',
      'rgba(255, 206, 78, 0.56)',
      'rgba(255, 148, 22, 0)',
      48,
    );
    this.ownedTextures.push(this.dragonTex, mandalaTex, emberTex);

    this.dragonCurveA = createDragonHelixCurve(0);
    this.dragonCurveB = createDragonHelixCurve(Math.PI);

    this.dragonGeomA = new THREE.TubeGeometry(
      this.dragonCurveA,
      DRAGON_TUBULAR_SEGS,
      0.135,
      DRAGON_RADIAL_SEGS,
      false,
    );
    this.dragonGeomB = new THREE.TubeGeometry(
      this.dragonCurveB,
      DRAGON_TUBULAR_SEGS,
      0.115,
      DRAGON_RADIAL_SEGS,
      false,
    );
    this.ownedGeometries.push(this.dragonGeomA, this.dragonGeomB);

    this.dragonMatA = new THREE.MeshBasicMaterial({
      map: this.dragonTex,
      color: new THREE.Color(0xffe074),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.dragonMatB = new THREE.MeshBasicMaterial({
      map: this.dragonTex,
      color: new THREE.Color(0xffb84d),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedMaterials.push(this.dragonMatA, this.dragonMatB);

    this.dragonMeshA = new THREE.Mesh(this.dragonGeomA, this.dragonMatA);
    this.dragonMeshB = new THREE.Mesh(this.dragonGeomB, this.dragonMatB);
    this.huGroup.add(this.dragonMeshA, this.dragonMeshB);

    // 2. 48 Instanced shimmering golden dragon scales orbiting the twin helix coils
    const scaleGeom = new THREE.OctahedronGeometry(0.11, 0);
    scaleGeom.scale(0.65, 0.35, 1.65);
    this.dragonScalesMat = new THREE.MeshStandardMaterial({
      color: 0xffdf6b,
      emissive: 0xd98a12,
      emissiveIntensity: 0.72,
      roughness: 0.22,
      metalness: 0.64,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(scaleGeom);
    this.ownedMaterials.push(this.dragonScalesMat);

    this.dragonScalesInstanced = new THREE.InstancedMesh(
      scaleGeom,
      this.dragonScalesMat,
      DRAGON_SCALES_COUNT,
    );
    this.dragonScalesInstanced.frustumCulled = false;
    this.dragonScalesInstanced.count = 0;
    this.ownedInstanced.push(this.dragonScalesInstanced);
    this.huGroup.add(this.dragonScalesInstanced);

    // 3. Sculpted 3D Golden Auspicious Cloud Rings (24 cloud medallions in 2 counter-rotating tiers)
    const cloudGeom = new THREE.TorusGeometry(0.24, 0.085, 8, 16);
    cloudGeom.scale(1.35, 0.75, 0.55);
    this.cloudRingsMat = new THREE.MeshStandardMaterial({
      color: 0xffd766,
      emissive: 0xb86d0a,
      emissiveIntensity: 0.62,
      roughness: 0.28,
      metalness: 0.54,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(cloudGeom);
    this.ownedMaterials.push(this.cloudRingsMat);

    this.cloudRingsInstanced = new THREE.InstancedMesh(
      cloudGeom,
      this.cloudRingsMat,
      CLOUD_MEDALLIONS_COUNT,
    );
    this.cloudRingsInstanced.frustumCulled = false;
    this.cloudRingsInstanced.count = 0;
    this.ownedInstanced.push(this.cloudRingsInstanced);
    this.huGroup.add(this.cloudRingsInstanced);

    // 4. Golden Lotus Mandala Tabletop Halo
    const mandalaGeom = new THREE.PlaneGeometry(5.6, 5.6);
    mandalaGeom.rotateX(-Math.PI / 2);
    this.mandalaMat = new THREE.MeshBasicMaterial({
      map: mandalaTex,
      color: new THREE.Color(0xffe178),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ownedGeometries.push(mandalaGeom);
    this.ownedMaterials.push(this.mandalaMat);

    this.mandalaMesh = new THREE.Mesh(mandalaGeom, this.mandalaMat);
    this.mandalaMesh.position.y = 0.05;
    this.huGroup.add(this.mandalaMesh);

    // 5. Rising Golden Auspicious Embers (Points)
    this.huEmberPositions = new Float32Array(HU_EMBERS_COUNT * 3);
    this.huEmberColors = new Float32Array(HU_EMBERS_COUNT * 3);
    const emberGeom = new THREE.BufferGeometry();
    this.huEmberPosAttr = new THREE.BufferAttribute(this.huEmberPositions, 3);
    this.huEmberColAttr = new THREE.BufferAttribute(this.huEmberColors, 3);
    this.huEmberPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.huEmberColAttr.setUsage(THREE.DynamicDrawUsage);
    emberGeom.setAttribute('position', this.huEmberPosAttr);
    emberGeom.setAttribute('color', this.huEmberColAttr);
    this.ownedGeometries.push(emberGeom);

    this.huEmberMat = new THREE.PointsMaterial({
      map: emberTex,
      size: 0.42,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ownedMaterials.push(this.huEmberMat);

    this.huEmberPoints = new THREE.Points(emberGeom, this.huEmberMat);
    this.huEmberPoints.frustumCulled = false;
    this.huGroup.add(this.huEmberPoints);

    for (let i = 0; i < HU_EMBERS_COUNT; i++) {
      this.huEmberSeeds.push({
        angle: (i / HU_EMBERS_COUNT) * Math.PI * 2 + (i % 5) * 0.19,
        radius: 1.0 + ((i * 37) % 100) / 36,
        speedY: 1.45 + ((i * 53) % 100) / 55,
        phase: (i * 1.618) % (Math.PI * 2),
      });
    }
  }

  private spawnBurstParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    scaleX: number,
    scaleY: number,
    scaleZ: number,
    life: number,
    gravity: number,
    drag: number,
    bounceFloor = false,
    alignVelocity = false,
  ): void {
    // Reuse first inactive particle slot
    let slot: BurstParticle | null = null;
    for (let i = 0; i < this.burstParticles.length; i++) {
      if (!this.burstParticles[i].active) {
        slot = this.burstParticles[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.pos.copy(pos);
    slot.vel.copy(vel);
    slot.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    slot.rotVel.set(
      (Math.random() - 0.5) * 12,
      (Math.random() - 0.5) * 12,
      (Math.random() - 0.5) * 12,
    );
    slot.scaleX = scaleX;
    slot.scaleY = scaleY;
    slot.scaleZ = scaleZ;
    slot.color.setHex(colorHex);
    slot.gravity = gravity;
    slot.drag = drag;
    slot.bounceFloor = bounceFloor;
    slot.age = 0;
    slot.life = life;
    slot.alignVelocity = alignVelocity;
  }

  private spawnSteamParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: number,
    life: number,
  ): void {
    let slot: SteamBurstParticle | null = null;
    for (let i = 0; i < this.steamParticles.length; i++) {
      if (!this.steamParticles[i].active) {
        slot = this.steamParticles[i];
        break;
      }
    }
    if (!slot) return;
    slot.active = true;
    slot.pos.copy(pos);
    slot.vel.copy(vel);
    slot.age = 0;
    slot.life = life;
    slot.tint.setHex(colorHex);
  }

  // ===== Public Trigger API =====

  public triggerProp(propId: string, fromWorld: THREE.Vector3, toWorld: THREE.Vector3): void {
    if (this.disposed) return;
    const kind = normalizePropId(propId);

    // Pick first inactive slot, or recycle oldest active slot
    let slot = this.propSlots.find((s) => !s.active);
    if (!slot) {
      slot = this.propSlots.reduce((oldest, cur) =>
        cur.elapsed > oldest.elapsed ? cur : oldest,
      );
    }

    slot.active = true;
    slot.kind = kind;
    slot.from.copy(fromWorld);
    slot.to.copy(toWorld);
    // Fireworks detonate slightly above the target seat for dramatic 3D aerial view
    if (kind === 'p_firework') {
      slot.to.y = Math.max(slot.to.y, 0.3) + 1.95;
      slot.peakY = 2.95;
    } else {
      slot.peakY = 2.6;
    }

    slot.elapsed = 0;
    slot.flightDuration = this.reducedMotion ? 0.22 : 0.55;
    slot.impactDuration = this.reducedMotion ? 0.35 : kind === 'p_firework' ? 0.95 : 0.78;
    slot.impacted = false;
    slot.trailTimer = 0;

    this.buildPropModel(kind, slot.modelGroup);
    slot.root.visible = true;
    slot.modelGroup.visible = true;
    slot.modelGroup.position.copy(slot.from);
    slot.modelGroup.rotation.set(0, 0, 0);
    slot.modelGroup.scale.setScalar(1.0);

    slot.impactGroup.visible = false;
    slot.impactGroup.position.set(slot.to.x, Math.max(0.02, slot.to.y), slot.to.z);
    slot.impactRingMesh.visible = true;
    slot.impactRing2Mesh.visible = false;
    slot.splatMesh.visible = false;
    slot.yolkMesh.visible = false;
  }

  public triggerEpicHu(winnerWorld: THREE.Vector3, opts: EpicHuOptions): void {
    if (this.disposed) return;

    this.huActive = true;
    this.huElapsed = 0;
    this.huSpecial = Boolean(opts.isSpecial);
    // Blend gently between table center and winner seat so twin dragons frame the whole table cleanly
    this.huCenter.set(winnerWorld.x * 0.24, 0, winnerWorld.z * 0.24);
    this.huGroup.position.set(this.huCenter.x, 0, this.huCenter.z);
    this.huGroup.visible = true;

    if (this.reducedMotion) {
      this.huDuration = 0.95;
      this.dragonMeshA.visible = false;
      this.dragonMeshB.visible = false;
      this.dragonScalesInstanced.visible = false;
      this.cloudRingsInstanced.visible = false;
      this.huEmberPoints.visible = false;
      this.mandalaMesh.visible = true;
      this.mandalaMat.color.setHex(this.huSpecial ? 0xffcb45 : 0xffe27a);
      return;
    }

    this.huDuration = this.huSpecial ? 2.55 : 2.05;
    this.dragonMeshA.visible = true;
    this.dragonMeshB.visible = true;
    this.dragonScalesInstanced.visible = true;
    this.cloudRingsInstanced.visible = true;
    this.huEmberPoints.visible = true;
    this.mandalaMesh.visible = true;

    // Special Hu (天胡/五福/十三红/跑双/提龙) receives richer imperial crimson-gold contrast
    this.dragonMatA.color.setHex(this.huSpecial ? 0xffe478 : 0xffdc6e);
    this.dragonMatB.color.setHex(this.huSpecial ? 0xff7b29 : 0xffbe52);
    this.mandalaMat.color.setHex(this.huSpecial ? 0xffcf48 : 0xffe178);
    this.cloudRingsMat.emissive.setHex(this.huSpecial ? 0xd96b08 : 0xb86d0a);
    this.dragonGeomA.setDrawRange(0, 0);
    this.dragonGeomB.setDrawRange(0, 0);
  }

  public setReducedMotion(v: boolean): void {
    this.reducedMotion = Boolean(v);
    if (this.reducedMotion && this.huActive) {
      this.dragonMeshA.visible = false;
      this.dragonMeshB.visible = false;
      this.dragonScalesInstanced.visible = false;
      this.cloudRingsInstanced.visible = false;
      this.huEmberPoints.visible = false;
    }
  }

  // ===== Impact Choreography per Prop =====

  private triggerPropImpact(slot: ActivePropSlot): void {
    slot.impacted = true;
    slot.impactGroup.visible = true;
    slot.impactGroup.position.set(slot.to.x, Math.max(0.02, slot.to.y), slot.to.z);

    const origin = this.tmpVec.set(slot.to.x, Math.max(0.18, slot.to.y + 0.14), slot.to.z);

    if (slot.kind === 'p_flower') {
      // 3D Blooming Lotus + Tumbling Crimson/Rose/Gold 3D Petal Shower
      slot.impactRingMat.color.setHex(0xff9eb8);
      slot.impactRing2Mesh.visible = true;
      slot.impactRing2Mat.color.setHex(0xffe07a);
      if (!this.reducedMotion) {
        const colors = [0xe82442, 0xf76b8a, 0xffb3c6, 0xffd564];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
          const spd = 1.0 + Math.random() * 2.1;
          this.tmpVec2.set(Math.cos(a) * spd, 2.0 + Math.random() * 2.3, Math.sin(a) * spd);
          this.spawnBurstParticle(
            origin,
            this.tmpVec2,
            colors[i % colors.length],
            1.25,
            0.22,
            0.85,
            0.82 + Math.random() * 0.32,
            3.8,
            0.94,
            false,
            false,
          );
        }
      }
    } else if (slot.kind === 'p_tea') {
      // Respectful Pouring Celadon Cup + Golden Tea Ripples + Rising Tea Aroma Mist
      slot.impactRingMat.color.setHex(0xffcc5c);
      slot.impactRing2Mesh.visible = true;
      slot.impactRing2Mat.color.setHex(0xffeaa6);
      if (!this.reducedMotion) {
        // Golden pouring tea droplets
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * Math.PI * 2;
          this.tmpVec2.set(Math.cos(a) * 0.65, 1.1 + Math.random() * 0.9, Math.sin(a) * 0.65);
          this.spawnBurstParticle(
            origin,
            this.tmpVec2,
            0xeaa030,
            0.55,
            0.55,
            0.55,
            0.48 + Math.random() * 0.22,
            7.8,
            0.97,
            false,
            false,
          );
        }
        // Billowing warm tea mist rising gracefully
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const r = 0.08 + Math.random() * 0.35;
          this.tmpVec.set(slot.to.x + Math.cos(a) * r, slot.to.y + 0.12, slot.to.z + Math.sin(a) * r);
          this.tmpVec2.set(Math.cos(a) * 0.38, 1.15 + Math.random() * 0.85, Math.sin(a) * 0.38);
          this.spawnSteamParticle(this.tmpVec, this.tmpVec2, 0xfff3d4, 0.78 + Math.random() * 0.32);
        }
      }
    } else if (slot.kind === 'p_firework') {
      // Hide rocket body -> Detonate Spherical 3D Golden-Crimson Starburst!
      slot.modelGroup.visible = false;
      slot.impactRingMat.color.setHex(0xffdf66);
      slot.impactRing2Mesh.visible = true;
      slot.impactRing2Mat.color.setHex(0xff5238);
      if (!this.reducedMotion) {
        const colors = [0xffe46b, 0xff9e2c, 0xff4238, 0xfff7c2];
        const count = 42;
        // Golden Fibonacci sphere burst for lush 3D symmetry
        const goldenAngle = Math.PI * (3 - Math.sqrt(5));
        for (let i = 0; i < count; i++) {
          const y = 1 - (i / (count - 1)) * 2;
          const rad = Math.sqrt(Math.max(0, 1 - y * y));
          const theta = goldenAngle * i;
          const spd = 2.8 + (i % 3) * 0.95 + Math.random() * 0.55;
          this.tmpVec2.set(Math.cos(theta) * rad * spd, y * spd + 0.55, Math.sin(theta) * rad * spd);
          this.spawnBurstParticle(
            slot.to,
            this.tmpVec2,
            colors[i % colors.length],
            0.34,
            1.95,
            0.34,
            0.68 + Math.random() * 0.32,
            4.2,
            0.93,
            false,
            true,
          );
        }
        // Central glowing warm flash mist
        for (let i = 0; i < 6; i++) {
          this.tmpVec2.set(
            (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.5) * 0.8,
          );
          this.spawnSteamParticle(slot.to, this.tmpVec2, 0xffe17a, 0.45);
        }
      }
    } else if (slot.kind === 'p_egg') {
      // Hide intact egg -> Yolk + Egg-white splat + Flying broken white eggshell shards
      slot.modelGroup.visible = false;
      slot.impactRingMat.color.setHex(0xffe07a);
      slot.splatMesh.visible = true;
      slot.splatMat.color.setHex(0xfbf4df);
      slot.splatMat.opacity = 0.92;
      slot.yolkMesh.visible = true;
      slot.yolkMat.opacity = 0.98;
      if (!this.reducedMotion) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
          const spd = 1.4 + Math.random() * 2.2;
          this.tmpVec2.set(Math.cos(a) * spd, 1.8 + Math.random() * 1.8, Math.sin(a) * spd);
          const isYolkDrop = i % 4 === 0;
          this.spawnBurstParticle(
            origin,
            this.tmpVec2,
            isYolkDrop ? 0xffb300 : 0xf7ecd2,
            isYolkDrop ? 0.6 : 0.95,
            isYolkDrop ? 0.6 : 0.32,
            isYolkDrop ? 0.6 : 0.72,
            0.62 + Math.random() * 0.25,
            10.5,
            0.97,
            true,
            false,
          );
        }
      }
    } else if (slot.kind === 'p_tomato') {
      // Squash tomato -> Crimson juice splat + Ruby splash droplets + Green calyx pop
      slot.modelGroup.visible = false;
      slot.impactRingMat.color.setHex(0xff3828);
      slot.splatMesh.visible = true;
      slot.splatMat.color.setHex(0xc91a14);
      slot.splatMat.opacity = 0.92;
      if (!this.reducedMotion) {
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2 + Math.random() * 0.25;
          const spd = 1.6 + Math.random() * 2.4;
          this.tmpVec2.set(Math.cos(a) * spd, 1.9 + Math.random() * 2.0, Math.sin(a) * spd);
          const isLeaf = i < 3;
          this.spawnBurstParticle(
            origin,
            this.tmpVec2,
            isLeaf ? 0x229954 : i % 2 === 0 ? 0xe62218 : 0xff5a42,
            isLeaf ? 0.9 : 0.68,
            isLeaf ? 0.25 : 0.68,
            isLeaf ? 0.65 : 0.68,
            0.58 + Math.random() * 0.26,
            11.0,
            0.97,
            true,
            false,
          );
        }
      }
    } else {
      // p_slipper: Crisp impact ring + Golden slap stars + Physical slipper rebound tumble!
      slot.impactRingMat.color.setHex(0xffd75e);
      slot.reboundPos.copy(slot.to);
      slot.reboundPos.y = Math.max(0.22, slot.to.y + 0.18);
      // Bounce back gently toward thrower
      const dirX = slot.from.x - slot.to.x;
      const dirZ = slot.from.z - slot.to.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      slot.reboundVel.set((dirX / len) * 2.4, 3.1, (dirZ / len) * 2.4);
      slot.reboundRotVel.set(11.5, 9.2, -13.0);

      if (!this.reducedMotion) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const spd = 1.8 + Math.random() * 1.5;
          this.tmpVec2.set(Math.cos(a) * spd, 1.6 + Math.random() * 1.4, Math.sin(a) * spd);
          this.spawnBurstParticle(
            origin,
            this.tmpVec2,
            i % 2 === 0 ? 0xffe46b : 0xff7043,
            0.85,
            0.85,
            0.35,
            0.46 + Math.random() * 0.2,
            8.5,
            0.96,
            false,
            false,
          );
        }
      }
    }
  }

  // ===== Frame Update Loop (Zero Allocations) =====

  public update(dt: number): void {
    if (this.disposed) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    if (safeDt <= 0) return;

    this.updateProps(safeDt);
    this.updateBurstParticles(safeDt);
    this.updateSteamParticles(safeDt);
    this.updateEpicHu(safeDt);
  }

  private updateProps(dt: number): void {
    for (let i = 0; i < this.propSlots.length; i++) {
      const slot = this.propSlots[i];
      if (!slot.active) continue;

      slot.elapsed += dt;
      const totalDur = slot.flightDuration + slot.impactDuration;

      if (slot.elapsed < slot.flightDuration) {
        // Phase 1: High-arc 3D parabolic trajectory (550ms, peakY = 2.6)
        const t = slot.elapsed / slot.flightDuration;
        const arcY = 4 * t * (1 - t) * slot.peakY;
        const px = THREE.MathUtils.lerp(slot.from.x, slot.to.x, t);
        const py = THREE.MathUtils.lerp(slot.from.y, slot.to.y, t) + arcY;
        const pz = THREE.MathUtils.lerp(slot.from.z, slot.to.z, t);
        slot.modelGroup.position.set(px, py, pz);

        if (slot.kind === 'p_firework') {
          // Point rocket nose smoothly along velocity tangent
          const nextT = Math.min(1, t + 0.04);
          const nextArcY = 4 * nextT * (1 - nextT) * slot.peakY;
          this.tmpVec.set(
            THREE.MathUtils.lerp(slot.from.x, slot.to.x, nextT) - px,
            THREE.MathUtils.lerp(slot.from.y, slot.to.y, nextT) + nextArcY - py,
            THREE.MathUtils.lerp(slot.from.z, slot.to.z, nextT) - pz,
          );
          if (this.tmpVec.lengthSq() > 1e-6) {
            this.tmpVec.normalize();
            this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec);
            slot.modelGroup.quaternion.copy(this.tmpQuat);
            slot.modelGroup.rotateY(slot.elapsed * 10);
          }
        } else if (slot.kind === 'p_tea') {
          slot.modelGroup.rotation.set(
            Math.sin(t * Math.PI) * 0.25,
            slot.elapsed * 5.2,
            Math.sin(t * Math.PI) * 0.18,
          );
        } else if (slot.kind === 'p_flower') {
          slot.modelGroup.rotation.set(
            0.35 * Math.sin(t * Math.PI * 2),
            slot.elapsed * 7.8,
            0.28 * Math.cos(t * Math.PI * 2),
          );
        } else if (slot.kind === 'p_slipper') {
          // Helicopter high-speed slap spin
          slot.modelGroup.rotation.set(0.35, slot.elapsed * 19.0, 0.22 * Math.sin(slot.elapsed * 12));
        } else {
          // Egg & tomato punchy tumbling spin
          slot.modelGroup.rotation.set(slot.elapsed * 13.5, slot.elapsed * 9.5, slot.elapsed * 7.2);
        }

        // Subtle golden flight trail for flower & firework
        if (!this.reducedMotion && (slot.kind === 'p_flower' || slot.kind === 'p_firework')) {
          slot.trailTimer += dt;
          if (slot.trailTimer >= 0.05) {
            slot.trailTimer = 0;
            this.tmpVec2.set(
              (Math.random() - 0.5) * 0.35,
              0.35 + Math.random() * 0.35,
              (Math.random() - 0.5) * 0.35,
            );
            this.spawnSteamParticle(
              slot.modelGroup.position,
              this.tmpVec2,
              slot.kind === 'p_firework' ? 0xffae38 : 0xffe488,
              0.32,
            );
          }
        }
      } else if (slot.elapsed < totalDur) {
        // Phase 2: 3D Impact & Choreographed Reaction
        if (!slot.impacted) {
          this.triggerPropImpact(slot);
        }

        const raw = (slot.elapsed - slot.flightDuration) / slot.impactDuration;
        const punchP = easeOutCubic(Math.min(1, raw * 1.9));
        const fadeOut = 1 - Math.max(0, (raw - 0.45) / 0.55);

        // Expanding primary impact ring
        const rScale = 0.35 + punchP * (slot.kind === 'p_firework' ? 2.15 : 1.55);
        slot.impactRingMesh.scale.set(rScale, rScale, 1);
        slot.impactRingMat.opacity = Math.max(0, (1 - raw) * (1 - raw) * 0.68);

        if (slot.impactRing2Mesh.visible) {
          const delayed = Math.max(0, raw - 0.14) / 0.86;
          const r2Scale = 0.28 + easeOutCubic(delayed) * 1.95;
          slot.impactRing2Mesh.scale.set(r2Scale, r2Scale, 1);
          slot.impactRing2Mat.opacity = Math.max(0, (1 - delayed) * (1 - delayed) * 0.52);
        }

        if (slot.kind === 'p_flower') {
          // Graceful blooming spin-hover then fade shrink
          slot.modelGroup.position.set(slot.to.x, slot.to.y + 0.24 + Math.sin(raw * Math.PI) * 0.28, slot.to.z);
          slot.modelGroup.rotation.y += dt * 4.2;
          const s = raw < 0.35 ? 1 + easeOutCubic(raw / 0.35) * 0.38 : Math.max(0.01, 1.38 * fadeOut);
          slot.modelGroup.scale.setScalar(s);
        } else if (slot.kind === 'p_tea') {
          // Teacup lifts and performs respectful pouring tilt
          const tilt = Math.sin(Math.min(1, raw * 1.4) * Math.PI) * 0.92;
          slot.modelGroup.position.set(slot.to.x, slot.to.y + 0.48 + Math.sin(raw * Math.PI) * 0.16, slot.to.z);
          slot.modelGroup.rotation.set(0.15, slot.elapsed * 1.4, -tilt);
          const s = raw > 0.65 ? Math.max(0.01, (1 - raw) / 0.35) : 1.05;
          slot.modelGroup.scale.setScalar(s);
        } else if (slot.kind === 'p_egg' || slot.kind === 'p_tomato') {
          // Elastic splat wobble then clean dissolve
          const wobble = 1 + Math.sin(raw * Math.PI * 4) * 0.08 * (1 - raw);
          const spScale = (0.65 + easeOutCubic(Math.min(1, raw * 3.0)) * 0.55) * wobble;
          slot.splatMesh.scale.set(spScale, 1, spScale);
          slot.splatMat.opacity = Math.max(0, fadeOut * 0.9);
          if (slot.yolkMesh.visible) {
            slot.yolkMesh.scale.set(wobble, 1 / wobble, wobble);
            slot.yolkMat.opacity = Math.max(0, fadeOut * 0.95);
          }
        } else if (slot.kind === 'p_slipper') {
          // Physical slipper bounce & tumble after slap
          slot.reboundVel.y -= 13.5 * dt;
          slot.reboundPos.addScaledVector(slot.reboundVel, dt);
          if (slot.reboundPos.y < 0.08) {
            slot.reboundPos.y = 0.08;
            slot.reboundVel.y = Math.abs(slot.reboundVel.y) * 0.45;
            slot.reboundVel.x *= 0.72;
            slot.reboundVel.z *= 0.72;
            slot.reboundRotVel.multiplyScalar(0.65);
          }
          slot.modelGroup.position.copy(slot.reboundPos);
          slot.modelGroup.rotation.x += slot.reboundRotVel.x * dt;
          slot.modelGroup.rotation.y += slot.reboundRotVel.y * dt;
          slot.modelGroup.rotation.z += slot.reboundRotVel.z * dt;
          const s = raw > 0.65 ? Math.max(0.01, (1 - raw) / 0.35) : 1.0;
          slot.modelGroup.scale.setScalar(s);
        }
      } else {
        slot.active = false;
        slot.root.visible = false;
        slot.impactGroup.visible = false;
      }
    }
  }

  private updateBurstParticles(dt: number): void {
    let activeCount = 0;
    for (let i = 0; i < this.burstParticles.length; i++) {
      const p = this.burstParticles[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }

      const dragStep = Math.pow(p.drag, dt * 60);
      p.vel.multiplyScalar(dragStep);
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);

      if (p.bounceFloor && p.pos.y < 0.05) {
        p.pos.y = 0.05;
        p.vel.y = Math.abs(p.vel.y) * 0.35;
        p.vel.x *= 0.76;
        p.vel.z *= 0.76;
      }

      const raw = p.age / p.life;
      const shrink = raw > 0.62 ? Math.max(0.01, (1 - raw) / 0.38) : 1.0;

      this.dummy.position.copy(p.pos);
      if (p.alignVelocity && p.vel.lengthSq() > 0.001) {
        this.tmpVec.copy(p.vel).normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec);
        this.dummy.quaternion.copy(this.tmpQuat);
      } else {
        p.rot.x += p.rotVel.x * dt;
        p.rot.y += p.rotVel.y * dt;
        p.rot.z += p.rotVel.z * dt;
        this.dummy.rotation.copy(p.rot);
      }
      this.dummy.scale.set(p.scaleX * shrink, p.scaleY * shrink, p.scaleZ * shrink);
      this.dummy.updateMatrix();
      this.burstInstanced.setMatrixAt(activeCount, this.dummy.matrix);
      this.burstInstanced.setColorAt(activeCount, p.color);
      activeCount++;
    }

    this.burstInstanced.count = activeCount;
    this.burstInstanced.visible = activeCount > 0;
    if (activeCount > 0) {
      this.burstInstanced.instanceMatrix.needsUpdate = true;
      if (this.burstInstanced.instanceColor) {
        this.burstInstanced.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateSteamParticles(dt: number): void {
    let activeCount = 0;
    for (let i = 0; i < this.steamParticles.length; i++) {
      const p = this.steamParticles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.x *= 0.96;
      p.vel.z *= 0.96;

      const t = p.age / p.life;
      const fade = Math.sin(Math.min(1, t) * Math.PI);
      const i3 = activeCount * 3;
      this.steamPositions[i3] = p.pos.x;
      this.steamPositions[i3 + 1] = p.pos.y;
      this.steamPositions[i3 + 2] = p.pos.z;
      this.steamColors[i3] = p.tint.r * fade;
      this.steamColors[i3 + 1] = p.tint.g * fade;
      this.steamColors[i3 + 2] = p.tint.b * fade;
      activeCount++;
    }

    this.steamPoints.visible = activeCount > 0;
    if (activeCount > 0) {
      this.steamPoints.geometry.setDrawRange(0, activeCount);
      this.steamPosAttr.needsUpdate = true;
      this.steamColAttr.needsUpdate = true;
    }
  }

  private updateEpicHu(dt: number): void {
    if (!this.huActive) return;

    this.huElapsed += dt;
    const raw = this.huElapsed / this.huDuration;
    if (raw >= 1) {
      this.huActive = false;
      this.huGroup.visible = false;
      return;
    }

    // Reduced-motion path: calm warm-gold mandala fade
    if (this.reducedMotion) {
      const fade = Math.sin(raw * Math.PI);
      this.mandalaMat.opacity = fade * 0.62;
      const s = 0.8 + easeOutCubic(raw) * 0.45;
      this.mandalaMesh.scale.set(s, 1, s);
      return;
    }

    // 1. Scroll dragon-scale golden energy texture along the twin ribbons
    this.dragonTex.offset.x -= dt * (this.huSpecial ? 1.85 : 1.45);

    // Progressive head-to-tail helix drawRange reveal (crescendo by 1.2s, graceful tail dissolve)
    const headFrac = Math.min(1, easeOutCubic(Math.min(1, raw * 1.75)));
    const tailFrac = Math.max(0, easeInOutQuad(Math.max(0, (raw - 0.34) / 0.66)));
    const startSeg = Math.floor(tailFrac * DRAGON_TUBULAR_SEGS);
    const endSeg = Math.max(startSeg, Math.ceil(headFrac * DRAGON_TUBULAR_SEGS));
    const idxPerSeg = DRAGON_RADIAL_SEGS * 6;
    const drawStart = startSeg * idxPerSeg;
    const drawCount = Math.max(0, (endSeg - startSeg) * idxPerSeg);

    this.dragonGeomA.setDrawRange(drawStart, drawCount);
    this.dragonGeomB.setDrawRange(drawStart, drawCount);

    const ribbonOpacity =
      raw < 0.14
        ? (raw / 0.14) * 0.95
        : raw > 0.72
          ? Math.max(0, (1 - raw) / 0.28) * 0.95
          : 0.95;
    this.dragonMatA.opacity = ribbonOpacity;
    this.dragonMatB.opacity = ribbonOpacity * 0.88;

    const spinAngle = this.huElapsed * (this.huSpecial ? 1.55 : 1.25);
    this.dragonMeshA.rotation.y = spinAngle;
    this.dragonMeshB.rotation.y = spinAngle;

    // 2. 48 Instanced shimmering golden dragon scales weaving along both twin helices
    const cosSpin = Math.cos(spinAngle);
    const sinSpin = Math.sin(spinAngle);
    let scaleCount = 0;
    const span = Math.max(0.02, headFrac - tailFrac);
    for (let i = 0; i < DRAGON_SCALES_COUNT; i++) {
      const frac = tailFrac + (i / DRAGON_SCALES_COUNT) * span;
      if (frac <= 0 || frac >= 1) continue;
      const curve = i % 2 === 0 ? this.dragonCurveA : this.dragonCurveB;
      curve.getPoint(frac, this.tmpVec);
      curve.getTangent(frac, this.tmpVec2);

      // Rotate by current dragon spin + slight radial scale shimmer
      const rx = this.tmpVec.x * cosSpin + this.tmpVec.z * sinSpin;
      const rz = -this.tmpVec.x * sinSpin + this.tmpVec.z * cosSpin;
      const flutter = Math.sin(this.huElapsed * 9.0 + i * 1.1) * 0.14;

      this.dummy.position.set(rx + flutter * 0.4, this.tmpVec.y + flutter * 0.25, rz - flutter * 0.4);
      const tx = this.tmpVec2.x * cosSpin + this.tmpVec2.z * sinSpin;
      const tz = -this.tmpVec2.x * sinSpin + this.tmpVec2.z * cosSpin;
      this.tmpVec2.set(tx, this.tmpVec2.y, tz).normalize();
      this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpVec2);
      this.dummy.quaternion.copy(this.tmpQuat);

      const leadBoost = 0.75 + 0.55 * (i / DRAGON_SCALES_COUNT);
      const specialScale = this.huSpecial ? 1.18 : 0.96;
      this.dummy.scale.setScalar(leadBoost * specialScale);
      this.dummy.updateMatrix();
      this.dragonScalesInstanced.setMatrixAt(scaleCount++, this.dummy.matrix);
    }
    this.dragonScalesInstanced.count = scaleCount;
    this.dragonScalesInstanced.instanceMatrix.needsUpdate = true;
    this.dragonScalesMat.opacity = ribbonOpacity;

    // 3. Sculpted 3D Golden Auspicious Cloud Rings (2 counter-rotating tiers ascending)
    const ringRise = easeOutCubic(Math.min(1, raw * 1.45));
    const ringOpacity =
      raw < 0.16
        ? (raw / 0.16) * 0.88
        : raw > 0.68
          ? Math.max(0, (1 - raw) / 0.32) * 0.88
          : 0.88;
    this.cloudRingsMat.opacity = ringOpacity;

    for (let i = 0; i < CLOUD_MEDALLIONS_COUNT; i++) {
      const upper = i >= CLOUD_MEDALLIONS_COUNT / 2;
      const idxInRing = upper ? i - CLOUD_MEDALLIONS_COUNT / 2 : i;
      const perRing = CLOUD_MEDALLIONS_COUNT / 2;
      const baseAngle = (idxInRing / perRing) * Math.PI * 2;
      const rotSpeed = upper ? -1.15 : 1.35;
      const a = baseAngle + this.huElapsed * rotSpeed;
      const radius = (upper ? 2.15 : 3.05) * (0.65 + ringRise * 0.45);
      const y = (upper ? 1.35 : 0.55) + ringRise * (upper ? 1.65 : 1.05) + Math.sin(a * 3 + this.huElapsed * 3) * 0.08;

      this.dummy.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
      this.dummy.rotation.set(0.25, -a + Math.PI / 2, 0.12 * Math.sin(this.huElapsed * 4 + i));
      const cScale = (upper ? 0.82 : 1.02) * (this.huSpecial ? 1.15 : 0.95);
      this.dummy.scale.setScalar(cScale);
      this.dummy.updateMatrix();
      this.cloudRingsInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.cloudRingsInstanced.count = CLOUD_MEDALLIONS_COUNT;
    this.cloudRingsInstanced.instanceMatrix.needsUpdate = true;

    // 4. Expanding Tabletop Golden Lotus Mandala Halo
    const mandalaScale = 0.45 + easeOutCubic(Math.min(1, raw * 1.6)) * (this.huSpecial ? 1.18 : 0.92);
    this.mandalaMesh.scale.set(mandalaScale, 1, mandalaScale);
    this.mandalaMesh.rotation.y = -this.huElapsed * 0.55;
    this.mandalaMat.opacity =
      raw < 0.15
        ? (raw / 0.15) * 0.78
        : raw > 0.65
          ? Math.max(0, (1 - raw) / 0.35) * 0.78
          : 0.78;

    // 5. Spiraling Rising Golden Embers
    this.huEmberMat.opacity = ribbonOpacity * 0.92;
    for (let i = 0; i < HU_EMBERS_COUNT; i++) {
      const s = this.huEmberSeeds[i];
      const a = s.angle + this.huElapsed * 1.4;
      const rad = s.radius * (0.85 + 0.35 * raw);
      const y = (0.18 + this.huElapsed * s.speedY) % 4.8;
      const i3 = i * 3;
      this.huEmberPositions[i3] = Math.cos(a) * rad;
      this.huEmberPositions[i3 + 1] = y;
      this.huEmberPositions[i3 + 2] = Math.sin(a) * rad;

      const twinkle = 0.65 + 0.35 * Math.sin(this.huElapsed * 7.5 + s.phase);
      this.huEmberColors[i3] = twinkle;
      this.huEmberColors[i3 + 1] = twinkle * (this.huSpecial && i % 4 === 0 ? 0.56 : 0.86);
      this.huEmberColors[i3 + 2] = twinkle * 0.32;
    }
    this.huEmberPosAttr.needsUpdate = true;
    this.huEmberColAttr.needsUpdate = true;
  }

  // ===== Complete Zero-Leak GPU Disposal =====

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.huActive = false;

    for (const im of this.ownedInstanced) im.dispose();
    this.ownedInstanced.length = 0;
    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries.length = 0;
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;

    for (const slot of this.propSlots) {
      slot.active = false;
      slot.modelGroup.clear();
      slot.impactGroup.clear();
      slot.root.clear();
    }
    this.propSlots.length = 0;
    this.huGroup.clear();
    this.group.clear();
  }
}
