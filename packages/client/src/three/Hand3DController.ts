import * as THREE from 'three';
import type { TileVM } from '../types/viewModel';
import type { CardBackId } from '../utils/themePrefs';
import {
  createFlatFaceTileGeometry,
  TILE_LENGTH,
  TILE_THICKNESS,
  TILE_WIDTH,
} from './tileGeometry';
import { getTileAtlasUvOffset, type TileTextureCache } from './tileTextures';
import type { Hand3DDragState } from './types';

// Physical single-upright jade hand tile dimensions (1:1.32 ratio, world units in foreground handScene)
const HAND_TILE_W = 0.72;
const HAND_TILE_H = 0.95;
const HAND_TILE_D = 0.14;
// Generous inter-column breathing channel (>= 4px daylight across 4..12 cols on 844x390 / 667x375 / 1280x800!)
const COL_GAP = 0.125;
// Exposes 77.9% of every stacked card (0.74/0.95) -> 100% of every character & medallion unobstructed (1字 = 1张牌!)
const STACK_STEP_Y = 0.74;
// Strictly > HAND_TILE_D + overlap * tan(0.10) (~0.16) so bottom tile sits cleanly in front with ZERO Z-fighting!
const STACK_STEP_Z = 0.24;
const MAX_HAND_TILES = 24;
const MAX_KAN_COLUMNS = 6;
const MAX_KAN_BADGES = 6;
const MAX_TING_BADGES = 24;
const MAX_HAND_CONTACT_SHADOWS = 32;

const BASE_SX = HAND_TILE_W / TILE_WIDTH;
const BASE_SY = HAND_TILE_D / TILE_THICKNESS;
const BASE_SZ = HAND_TILE_H / TILE_LENGTH;

const HAND_CAM_Y = 1.55;
const HAND_CAM_Z = 13.0;
const HAND_CAM_FOV = 30;
const DISCARD_SCREEN_Y_THRESHOLD = 0.56;

const INTERACTIVE_DOM_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [role="dialog"], .wood-panel, .modal-backdrop, .game-hud-plaque, .game-orb-btn, .game-seal-3d';

interface HandTileSlot {
  tile: TileVM;
  colIdx: number;
  rowIdx: number;
  colLen: number;
  isKan: boolean;
  isTing: boolean;
  isSelected: boolean;
  isLinked: boolean;
  instanceIndex: number;
  targetPos: THREE.Vector3;
  targetRot: THREE.Euler;
  targetScale: THREE.Vector3;
  curPos: THREE.Vector3;
  curRot: THREE.Euler;
  curScale: THREE.Vector3;
  renderPos: THREE.Vector3;
  renderRot: THREE.Euler;
  renderScale: THREE.Vector3;
  initialized: boolean;
}

interface ActiveDrag {
  pointerId: number;
  tile: TileVM;
  srcColIdx: number;
  isKan: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  smoothVx: number;
  dragging: boolean;
  overDiscardZone: boolean;
  targetCol: number | null;
  insertIdx: number | null;
}

interface Hand3DControllerOptions {
  container: HTMLElement;
  flatFaceGeometry: THREE.BufferGeometry;
  textures: TileTextureCache;
  envMap: THREE.Texture | null;
  tileBack?: CardBackId;
  reducedMotion: boolean;
  onSelectTile?: (tileId: number | null) => void;
  onDiscard?: (tileId: number) => void;
  onMoveTileToColumn?: (tileId: number, targetCol: number) => void;
  onSplitTileToNewColumn?: (tileId: number, insertIdx: number) => void;
  onDragStateChange?: (drag: Hand3DDragState) => void;
}

/** Merges colored BufferGeometries cleanly into 1 non-indexed vertex-colored BufferGeometry (0 extra DrawCalls!) */
function mergeColoredGeometries(
  parts: { geom: THREE.BufferGeometry; colorHex: number }[],
): THREE.BufferGeometry {
  const prepared = parts.map((p) => {
    const g = p.geom.index ? p.geom.toNonIndexed() : p.geom;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    return { geom: g, owned: g !== p.geom, color: new THREE.Color(p.colorHex) };
  });

  let totalVerts = 0;
  for (const p of prepared) {
    const pos = p.geom.getAttribute('position');
    if (pos) totalVerts += pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const p of prepared) {
    const pos = p.geom.getAttribute('position') as THREE.BufferAttribute;
    const norm = p.geom.getAttribute('normal') as THREE.BufferAttribute;
    const count = pos.count;
    for (let i = 0; i < count; i++) {
      const i3 = (offset + i) * 3;
      positions[i3] = pos.getX(i);
      positions[i3 + 1] = pos.getY(i);
      positions[i3 + 2] = pos.getZ(i);
      normals[i3] = norm.getX(i);
      normals[i3 + 1] = norm.getY(i);
      normals[i3 + 2] = norm.getZ(i);
      colors[i3] = p.color.r;
      colors[i3 + 1] = p.color.g;
      colors[i3 + 2] = p.color.b;
    }
    offset += count;
    if (p.owned) p.geom.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * Phase 2 True 3D Raycaster Interactive Hand & Physical 3D Drag-Arrange Controller.
 * Renders in an independent foreground pass (`handScene` + `handCamera`, depth cleared)
 * sharing the exact same PMREM IBL & warm tea-house lights as the 3D tabletop.
 */
export class Hand3DController {
  private readonly container: HTMLElement;
  private readonly textures: TileTextureCache;

  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly onSelectTile?: (tileId: number | null) => void;
  private readonly onDiscard?: (tileId: number) => void;
  private readonly onMoveTileToColumn?: (tileId: number, targetCol: number) => void;
  private readonly onSplitTileToNewColumn?: (tileId: number, insertIdx: number) => void;
  private readonly onDragStateChange?: (drag: Hand3DDragState) => void;

  private readonly tileGroup = new THREE.Group();
  private readonly badgeGroup = new THREE.Group();
  private readonly helperGroup = new THREE.Group();

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private readonly tileSlots = new Map<number, HandTileSlot>();
  private instanceSlotOrder: HandTileSlot[] = [];
  private kanBadgeSlots: HandTileSlot[] = [];
  private tingBadgeSlots: HandTileSlot[] = [];

  private handTileGeometry!: THREE.BufferGeometry;
  private handAtlasAttr!: THREE.InstancedBufferAttribute;
  private handTilesInstanced!: THREE.InstancedMesh;
  private kanBadgeInstanced!: THREE.InstancedMesh;
  private tingBadgeInstanced!: THREE.InstancedMesh;

  private insertPillarMesh!: THREE.Mesh;
  private insertPillarMat!: THREE.MeshBasicMaterial;
  private discardGuideMesh!: THREE.Mesh;
  private discardGuideMat!: THREE.MeshBasicMaterial;
  private dragShadowMesh!: THREE.Mesh;
  private dragShadowMat!: THREE.MeshBasicMaterial;
  private selectionFrameMesh!: THREE.Mesh;
  private selectionFrameMat!: THREE.MeshBasicMaterial;
  private selectionAuraMesh!: THREE.Mesh;
  private selectionAuraMat!: THREE.MeshBasicMaterial;
  private selectionShadowMesh!: THREE.Mesh;
  private selectionShadowMat!: THREE.MeshBasicMaterial;

  private kanPlinthInstanced!: THREE.InstancedMesh;
  private kanPlinthMat!: THREE.MeshStandardMaterial;
  private kanLockAuraInstanced!: THREE.InstancedMesh;
  private kanLockAuraMat!: THREE.MeshBasicMaterial;
  private handContactShadowInstanced!: THREE.InstancedMesh;
  private handContactShadowMat!: THREE.MeshBasicMaterial;
  private badgeGeom!: THREE.PlaneGeometry;

  private readonly raycaster = new THREE.Raycaster();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.58);
  private readonly dummyObj = new THREE.Object3D();
  private readonly tempVec2 = new THREE.Vector2();
  private readonly tempVec3 = new THREE.Vector3();
  private readonly dragWorldPosScratch = new THREE.Vector3();

  // Dirty-flag GPU upload guards (zero matrix upload on static idle frames!)
  private matricesDirty = true;
  private shadowsDirty = true;
  private badgesDirty = true;

  // State inputs
  private enabled = false;
  private tileBack: CardBackId;
  private reducedMotion: boolean;
  private columns: TileVM[][] = [];
  private selectedTileId: number | null = null;
  private canDiscard = false;
  private discardableSet: Set<number> | null = null;
  private tingIdSet = new Set<number>();
  private kanKindSet = new Set<number>();
  private actionLinkedIdSet = new Set<number>();
  private lastSortWaveSeq = 0;

  // Layout metrics (cached containerRect eliminates 120-180 forced layout reflows/sec during 3D drag!)
  private viewportW = 844;
  private viewportH = 390;
  private aspect = 844 / 390;
  private containerRect: DOMRect | null = null;
  private layoutScale = 1.0;
  private colCenterXs: number[] = [];
  private colWorldW = HAND_TILE_W;
  private bottomBaseY = -1.80;

  // Animation & interaction state
  private activeDrag: ActiveDrag | null = null;
  private lastTapInfo: { tileId: number; timeMs: number } | null = null;
  private waveElapsed = -1;
  private dropSpringMap = new Map<number, number>();
  private lastDiscardLaunch: { tileId: number; ndcX: number; ndcY: number; atMs: number } | null = null;
  private elapsedSec = 0;
  private disposed = false;

  // Bound event listeners
  private readonly boundPointerDown = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly boundPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly boundPointerUp = (e: PointerEvent) => this.handlePointerUp(e);

  constructor(opts: Hand3DControllerOptions) {
    this.container = opts.container;
    this.textures = opts.textures;
    this.tileBack = opts.tileBack ?? 'brocade';
    this.reducedMotion = opts.reducedMotion;
    this.onSelectTile = opts.onSelectTile;
    this.onDiscard = opts.onDiscard;
    this.onMoveTileToColumn = opts.onMoveTileToColumn;
    this.onSplitTileToNewColumn = opts.onSplitTileToNewColumn;
    this.onDragStateChange = opts.onDragStateChange;

    this.scene = new THREE.Scene();
    this.scene.environment = opts.envMap;

    this.viewportW = Math.max(1, this.container.clientWidth || window.innerWidth || 844);
    this.viewportH = Math.max(1, this.container.clientHeight || window.innerHeight || 390);
    this.aspect = this.viewportW / this.viewportH;
    this.containerRect = this.container.getBoundingClientRect();

    this.camera = new THREE.PerspectiveCamera(HAND_CAM_FOV, this.aspect, 0.5, 40);
    this.camera.position.set(0, HAND_CAM_Y, HAND_CAM_Z);
    this.camera.lookAt(0, HAND_CAM_Y, 0);

    this.buildLights();
    this.buildInstancedHandLayer();
    this.buildHelpers();

    this.scene.add(this.helperGroup);
    this.scene.add(this.tileGroup);
    this.scene.add(this.badgeGroup);

    window.addEventListener('pointerdown', this.boundPointerDown, { passive: false });
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xfff6e3, 0x4d220e, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffefd2, 1.25);
    key.position.set(2.4, 8.5, 9.5);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0xffcf7a, 0.52);
    rim.position.set(-5.0, 3.0, 5.5);
    this.scene.add(rim);
  }

  private buildInstancedHandLayer(): void {
    // Dedicated geometry with per-instance vec4 aTileAtlas (u, v, highlight, sideStyle):
    // renders ALL 15-20 foreground 3D hand tiles in 1 InstancedMesh (strictly 2 DrawCalls total!)
    this.handTileGeometry = createFlatFaceTileGeometry();
    this.handAtlasAttr = new THREE.InstancedBufferAttribute(
      new Float32Array(MAX_HAND_TILES * 4),
      4,
    );
    this.handAtlasAttr.setUsage(THREE.DynamicDrawUsage);
    this.handTileGeometry.setAttribute('aTileAtlas', this.handAtlasAttr);
    this.ownedGeometries.push(this.handTileGeometry);

    this.handTilesInstanced = new THREE.InstancedMesh(
      this.handTileGeometry,
      this.textures.getInstancedFlatFaceMaterials(this.tileBack),
      MAX_HAND_TILES,
    );
    this.handTilesInstanced.count = 0;
    this.handTilesInstanced.visible = false;
    this.handTilesInstanced.frustumCulled = false;
    this.tileGroup.add(this.handTilesInstanced);
  }

  private buildHelpers(): void {
    // 1. Batched Sculpted Ming Rosewood Scroll Cradle inlaid with Matte-Gold Bronze Clasp Bands (1 DrawCall!)
    const cradleShape = new THREE.Shape();
    cradleShape.moveTo(-0.56, 0.092);
    cradleShape.quadraticCurveTo(-0.54, -0.025, -0.44, -0.046);
    cradleShape.lineTo(0.44, -0.046);
    cradleShape.quadraticCurveTo(0.54, -0.025, 0.56, 0.092);
    cradleShape.quadraticCurveTo(0.51, 0.098, 0.46, 0.034);
    cradleShape.quadraticCurveTo(0.41, 0.008, 0.34, 0.010);
    cradleShape.lineTo(-0.34, 0.010);
    cradleShape.quadraticCurveTo(-0.41, 0.008, -0.46, 0.034);
    cradleShape.quadraticCurveTo(-0.51, 0.098, -0.56, 0.092);
    cradleShape.closePath();

    const cradleDepth = 0.24;
    const cradleBody = new THREE.ExtrudeGeometry(cradleShape, {
      depth: cradleDepth,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.010,
      bevelSegments: 3,
      curveSegments: 8,
      steps: 1,
    });
    cradleBody.translate(0, 0, -cradleDepth / 2);

    // Pair of 0.034-wide matte antique-gold bronze clasp bands ("哑金铜箍嵌条") + scroll-tip rim inlays
    const bandLeft = new THREE.BoxGeometry(0.034, 0.086, cradleDepth + 0.034);
    bandLeft.translate(-0.425, -0.008, 0);
    const bandRight = new THREE.BoxGeometry(0.034, 0.086, cradleDepth + 0.034);
    bandRight.translate(0.425, -0.008, 0);

    const tipLeft = new THREE.BoxGeometry(0.046, 0.022, cradleDepth + 0.028);
    tipLeft.rotateZ(-0.22);
    tipLeft.translate(-0.532, 0.084, 0);
    const tipRight = new THREE.BoxGeometry(0.046, 0.022, cradleDepth + 0.028);
    tipRight.rotateZ(0.22);
    tipRight.translate(0.532, 0.084, 0);

    const cradleGeom = mergeColoredGeometries([
      { geom: cradleBody, colorHex: 0x7a3110 },
      { geom: bandLeft, colorHex: 0xecc666 },
      { geom: bandRight, colorHex: 0xecc666 },
      { geom: tipLeft, colorHex: 0xf4d680 },
      { geom: tipRight, colorHex: 0xf4d680 },
    ]);
    cradleBody.dispose();
    bandLeft.dispose();
    bandRight.dispose();
    tipLeft.dispose();
    tipRight.dispose();

    this.kanPlinthMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x3f2106,
      emissiveIntensity: 0.36,
      roughness: 0.30,
      metalness: 0.38,
    });
    this.ownedGeometries.push(cradleGeom);
    this.ownedMaterials.push(this.kanPlinthMat);
    this.kanPlinthInstanced = new THREE.InstancedMesh(cradleGeom, this.kanPlinthMat, MAX_KAN_COLUMNS);
    this.kanPlinthInstanced.count = 0;
    this.kanPlinthInstanced.visible = false;
    this.kanPlinthInstanced.frustumCulled = false;
    this.helperGroup.add(this.kanPlinthInstanced);

    // 2. Batched Golden Lock-Edge Column Aura framing protected Kan stacks (1 DrawCall total!)
    const kanAuraGeom = new THREE.PlaneGeometry(1, 1);
    this.kanLockAuraMat = new THREE.MeshBasicMaterial({
      map: this.textures.kanLockAuraTex,
      color: 0xffdf72,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeometries.push(kanAuraGeom);
    this.ownedMaterials.push(this.kanLockAuraMat);
    this.kanLockAuraInstanced = new THREE.InstancedMesh(
      kanAuraGeom,
      this.kanLockAuraMat,
      MAX_KAN_COLUMNS,
    );
    this.kanLockAuraInstanced.count = 0;
    this.kanLockAuraInstanced.visible = false;
    this.kanLockAuraInstanced.frustumCulled = false;
    this.helperGroup.add(this.kanLockAuraInstanced);

    // 2b. Batched Inter-Layer & Grounded Base Contact Shadows for 3D Hand Stacks (1 DrawCall total!)
    const handShadowGeom = new THREE.PlaneGeometry(HAND_TILE_W * 1.12, HAND_TILE_H * 1.06);
    this.handContactShadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadowMaterial.map,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.ownedGeometries.push(handShadowGeom);
    this.ownedMaterials.push(this.handContactShadowMat);
    this.handContactShadowInstanced = new THREE.InstancedMesh(
      handShadowGeom,
      this.handContactShadowMat,
      MAX_HAND_CONTACT_SHADOWS,
    );
    this.handContactShadowInstanced.count = 0;
    this.handContactShadowInstanced.visible = false;
    this.handContactShadowInstanced.frustumCulled = false;
    this.helperGroup.add(this.handContactShadowInstanced);

    // Batched floating 3D imperial jade-gold clasp badges ('坎' = 1 DC, '听' = 1 DC when visible!)
    this.badgeGeom = new THREE.PlaneGeometry(0.28, 0.28);
    this.ownedGeometries.push(this.badgeGeom);

    this.kanBadgeInstanced = new THREE.InstancedMesh(
      this.badgeGeom,
      this.textures.kanBadgeMaterial,
      MAX_KAN_BADGES,
    );
    this.kanBadgeInstanced.count = 0;
    this.kanBadgeInstanced.visible = false;
    this.kanBadgeInstanced.frustumCulled = false;
    this.badgeGroup.add(this.kanBadgeInstanced);

    this.tingBadgeInstanced = new THREE.InstancedMesh(
      this.badgeGeom,
      this.textures.tingBadgeMaterial,
      MAX_TING_BADGES,
    );
    this.tingBadgeInstanced.count = 0;
    this.tingBadgeInstanced.visible = false;
    this.tingBadgeInstanced.frustumCulled = false;
    this.badgeGroup.add(this.tingBadgeInstanced);

    // Feathered Gilded Jade-Hairpin Column Insert Beam ("纵向羽化鎏金玉簪光柱", replaces hard box, +0 DC!)
    const pillarGeom = new THREE.PlaneGeometry(0.26, 1.55);
    this.insertPillarMat = new THREE.MeshBasicMaterial({
      map: this.textures.insertPillarTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeometries.push(pillarGeom);
    this.ownedMaterials.push(this.insertPillarMat);
    this.insertPillarMesh = new THREE.Mesh(pillarGeom, this.insertPillarMat);
    this.insertPillarMesh.visible = false;
    this.helperGroup.add(this.insertPillarMesh);

    // Fading Golden Cloud-Arc Discard Ribbon (NormalBlending: 0% lime-green cast on emerald felt!)
    const guideGeom = new THREE.PlaneGeometry(9.2, 0.52);
    this.discardGuideMat = new THREE.MeshBasicMaterial({
      map: this.textures.discardRibbonTex,
      color: 0xffc45a,
      transparent: true,
      opacity: 0.0,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    this.ownedGeometries.push(guideGeom);
    this.ownedMaterials.push(this.discardGuideMat);
    this.discardGuideMesh = new THREE.Mesh(guideGeom, this.discardGuideMat);
    this.discardGuideMesh.visible = false;
    this.helperGroup.add(this.discardGuideMesh);

    // Dynamic Soft Drop Shadow tracking dragged tile
    const shadowGeom = new THREE.PlaneGeometry(HAND_TILE_W * 1.35, HAND_TILE_H * 1.2);
    this.dragShadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadowMaterial.map,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.ownedGeometries.push(shadowGeom);
    this.ownedMaterials.push(this.dragShadowMat);
    this.dragShadowMesh = new THREE.Mesh(shadowGeom, this.dragShadowMat);
    this.dragShadowMesh.visible = false;
    this.helperGroup.add(this.dragShadowMesh);

    // Soft Warm Drop Shadow behind selected floating tile for unmistakable physical levitation depth
    const selShadowGeom = new THREE.PlaneGeometry(HAND_TILE_W * 1.32, HAND_TILE_H * 1.18);
    this.selectionShadowMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadowMaterial.map,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.ownedGeometries.push(selShadowGeom);
    this.ownedMaterials.push(this.selectionShadowMat);
    this.selectionShadowMesh = new THREE.Mesh(selShadowGeom, this.selectionShadowMat);
    this.selectionShadowMesh.rotation.order = 'YXZ';
    this.selectionShadowMesh.visible = false;
    this.helperGroup.add(this.selectionShadowMesh);

    // Sculpted Rounded-Corner 3D Selection Frame (exact match to rounded jade tile silhouette!)
    const fw = HAND_TILE_W + 0.088;
    const fh = HAND_TILE_H + 0.088;
    const fr = 0.095;
    const iw = HAND_TILE_W - 0.010;
    const ih = HAND_TILE_H - 0.010;
    const ir = 0.068;

    const frameShape = new THREE.Shape();
    frameShape.moveTo(-fw / 2 + fr, -fh / 2);
    frameShape.lineTo(fw / 2 - fr, -fh / 2);
    frameShape.quadraticCurveTo(fw / 2, -fh / 2, fw / 2, -fh / 2 + fr);
    frameShape.lineTo(fw / 2, fh / 2 - fr);
    frameShape.quadraticCurveTo(fw / 2, fh / 2, fw / 2 - fr, fh / 2);
    frameShape.lineTo(-fw / 2 + fr, fh / 2);
    frameShape.quadraticCurveTo(-fw / 2, fh / 2, -fw / 2, fh / 2 - fr);
    frameShape.lineTo(-fw / 2, -fh / 2 + fr);
    frameShape.quadraticCurveTo(-fw / 2, -fh / 2, -fw / 2 + fr, -fh / 2);
    frameShape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(-iw / 2 + ir, -ih / 2);
    hole.lineTo(iw / 2 - ir, -ih / 2);
    hole.quadraticCurveTo(iw / 2, -ih / 2, iw / 2, -ih / 2 + ir);
    hole.lineTo(iw / 2, ih / 2 - ir);
    hole.quadraticCurveTo(iw / 2, ih / 2, iw / 2 - ir, ih / 2);
    hole.lineTo(-iw / 2 + ir, ih / 2);
    hole.quadraticCurveTo(-iw / 2, ih / 2, -iw / 2, ih / 2 - ir);
    hole.lineTo(-iw / 2, -ih / 2 + ir);
    hole.quadraticCurveTo(-iw / 2, -ih / 2, -iw / 2 + ir, -ih / 2);
    hole.closePath();
    frameShape.holes.push(hole);

    const selFrameGeom = new THREE.ShapeGeometry(frameShape, 10);
    this.selectionFrameMat = new THREE.MeshBasicMaterial({
      color: 0xffeb7a,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(selFrameGeom);
    this.ownedMaterials.push(this.selectionFrameMat);
    this.selectionFrameMesh = new THREE.Mesh(selFrameGeom, this.selectionFrameMat);
    this.selectionFrameMesh.rotation.order = 'YXZ';
    this.selectionFrameMesh.visible = false;
    this.badgeGroup.add(this.selectionFrameMesh);

    // Feathered Rounded-Rect Radial Golden Glow Aura (zero solid rectangular yellow block!)
    const selAuraGeom = new THREE.PlaneGeometry(HAND_TILE_W + 0.42, HAND_TILE_H + 0.46);
    this.selectionAuraMat = new THREE.MeshBasicMaterial({
      map: this.textures.handSelectionAuraTex,
      color: 0xffdc66,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeometries.push(selAuraGeom);
    this.ownedMaterials.push(this.selectionAuraMat);
    this.selectionAuraMesh = new THREE.Mesh(selAuraGeom, this.selectionAuraMat);
    this.selectionAuraMesh.rotation.order = 'YXZ';
    this.selectionAuraMesh.visible = false;
    this.helperGroup.add(this.selectionAuraMesh);
  }

  private markTransformsDirty(): void {
    this.matricesDirty = true;
    this.shadowsDirty = true;
    this.badgesDirty = true;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancelDrag();
      this.containerRect = null;
    } else {
      this.markTransformsDirty();
    }
  }

  public isEnabled(): boolean {
    return this.enabled && !this.disposed;
  }

  public getActiveCount(): number {
    return this.enabled ? this.tileSlots.size : 0;
  }

  public setEnvMap(envMap: THREE.Texture | null): void {
    this.scene.environment = envMap;
  }

  public setTileBack(backId: CardBackId): void {
    const resolved: CardBackId = backId === 'celadon' ? 'celadon' : 'brocade';
    if (resolved === this.tileBack) return;
    this.tileBack = resolved;
    this.refreshMaterials();
  }

  public setReducedMotion(reduced: boolean): void {
    if (this.reducedMotion === reduced) return;
    this.reducedMotion = reduced;
    this.markTransformsDirty();
  }

  public resize(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.aspect = this.viewportW / this.viewportH;
    this.containerRect = this.container.getBoundingClientRect();
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.recomputeTargets();
  }

  /** Re-applies updated quality-tier / back-style / drag-highlight materials to batched 3D hand */
  public refreshMaterials(): void {
    if (this.disposed) return;
    if (this.handTilesInstanced) {
      this.handTilesInstanced.material = this.textures.getInstancedFlatFaceMaterials(this.tileBack);
    }
    this.syncAtlasAttributes();
  }

  private syncAtlasAttributes(): void {
    const count = this.instanceSlotOrder.length;
    if (count === 0) return;
    const isDragging = Boolean(this.activeDrag?.dragging);
    const mergeCol = isDragging ? this.activeDrag?.targetCol ?? null : null;

    for (let i = 0; i < count; i++) {
      const slot = this.instanceSlotOrder[i];
      const highlight = slot.isSelected || slot.isLinked || mergeCol === slot.colIdx;
      // Linked action tiles keep the gold face glow while their exposed side
      // receives the jade tint. Selected tiles remain the dominant gold state.
      const sideStyle = slot.isSelected || mergeCol === slot.colIdx
        ? 0.0
        : slot.isLinked
          ? 2.0
          : slot.isKan
            ? 1.0
            : slot.isTing
              ? 2.0
              : 0.0;
      const uv = getTileAtlasUvOffset(slot.tile.value, slot.tile.isBig);
      this.handAtlasAttr.setXYZW(i, uv.u, uv.v, highlight ? 1.0 : 0.0, sideStyle);
    }
    this.handAtlasAttr.needsUpdate = true;
  }

  private flushHandInstanceMatrices(): void {
    const count = this.instanceSlotOrder.length;
    this.handTilesInstanced.count = count;
    this.handTilesInstanced.visible = count > 0;
    if (count === 0) return;
    for (let i = 0; i < count; i++) {
      const slot = this.instanceSlotOrder[i];
      this.dummyObj.position.copy(slot.renderPos);
      this.dummyObj.rotation.copy(slot.renderRot);
      this.dummyObj.scale.copy(slot.renderScale);
      this.dummyObj.updateMatrix();
      this.handTilesInstanced.setMatrixAt(i, this.dummyObj.matrix);
    }
    this.handTilesInstanced.instanceMatrix.needsUpdate = true;
  }

  private flushBadgeMatrices(withBob: boolean, updateKan = true, updateTing = true): void {
    const s = this.layoutScale;
    const kanScale = s * 1.06;
    const tingScale = s * 0.96;
    const offsetX = this.colWorldW * 0.35;
    const offsetY = HAND_TILE_H * s * 0.42;
    const offsetZ = HAND_TILE_D * s * 0.58 + 0.055;

    if (updateKan) {
      const kanCount = Math.min(MAX_KAN_BADGES, this.kanBadgeSlots.length);
      for (let i = 0; i < kanCount; i++) {
        const slot = this.kanBadgeSlots[i];
        this.dummyObj.position.set(
          slot.renderPos.x + offsetX,
          slot.renderPos.y + offsetY,
          slot.renderPos.z + offsetZ,
        );
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.setScalar(kanScale);
        this.dummyObj.updateMatrix();
        this.kanBadgeInstanced.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.kanBadgeInstanced.count = kanCount;
      this.kanBadgeInstanced.visible = kanCount > 0;
      if (kanCount > 0) this.kanBadgeInstanced.instanceMatrix.needsUpdate = true;
    }

    if (updateTing) {
      const tingBob =
        withBob && !this.reducedMotion ? Math.sin(this.elapsedSec * 5.0) * 0.025 : 0;
      const tingCount = Math.min(MAX_TING_BADGES, this.tingBadgeSlots.length);
      for (let i = 0; i < tingCount; i++) {
        const slot = this.tingBadgeSlots[i];
        this.dummyObj.position.set(
          slot.renderPos.x + offsetX,
          slot.renderPos.y + offsetY + tingBob,
          slot.renderPos.z + offsetZ,
        );
        this.dummyObj.rotation.set(0, 0, 0);
        this.dummyObj.scale.setScalar(tingScale);
        this.dummyObj.updateMatrix();
        this.tingBadgeInstanced.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.tingBadgeInstanced.count = tingCount;
      this.tingBadgeInstanced.visible = tingCount > 0;
      if (tingCount > 0) this.tingBadgeInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  /** Consumes exact screen NDC of a just-discarded 3D hand tile for zero-jump table throw */
  public consumeDiscardLaunchNdc(tileId: number): { ndcX: number; ndcY: number } | null {
    if (!this.lastDiscardLaunch) return null;
    const age = performance.now() - this.lastDiscardLaunch.atMs;
    if (age > 1200) {
      this.lastDiscardLaunch = null;
      return null;
    }
    if (this.lastDiscardLaunch.tileId === tileId || age < 600) {
      const res = { ndcX: this.lastDiscardLaunch.ndcX, ndcY: this.lastDiscardLaunch.ndcY };
      this.lastDiscardLaunch = null;
      return res;
    }
    return null;
  }

  public syncHand(params: {
    columns: TileVM[][];
    selectedTileId: number | null;
    canDiscard: boolean;
    discardableTileIds?: number[] | null;
    discardTingIds?: number[];
    protectedKanKinds?: number[];
    sortWaveSeq?: number;
    actionLinkedTileIds?: number[];
  }): void {
    const prevCount = this.tileSlots.size;
    this.columns = params.columns || [];
    this.selectedTileId = params.selectedTileId;
    if (this.canDiscard !== params.canDiscard) {
      this.lastTapInfo = null;
      this.cancelDrag();
    }
    this.canDiscard = params.canDiscard;
    this.discardableSet =
      params.discardableTileIds && params.discardableTileIds.length > 0
        ? new Set(params.discardableTileIds)
        : null;
    this.tingIdSet = new Set(params.discardTingIds || []);
    this.kanKindSet = new Set(params.protectedKanKinds || []);
    this.actionLinkedIdSet = new Set(params.actionLinkedTileIds || []);

    const nextIds = new Set<number>();
    for (const col of this.columns) {
      for (const t of col) nextIds.add(t.id);
    }

    // Remove slots for discarded / melded tiles
    for (const id of Array.from(this.tileSlots.keys())) {
      if (!nextIds.has(id)) {
        this.tileSlots.delete(id);
      }
    }

    // Create or update slots for every tile in columns & assign deterministic InstancedMesh indices
    const addedIds: number[] = [];
    const nextOrder: HandTileSlot[] = [];
    for (let colIdx = 0; colIdx < this.columns.length; colIdx++) {
      const col = this.columns[colIdx];
      for (let rowIdx = 0; rowIdx < col.length; rowIdx++) {
        if (nextOrder.length >= MAX_HAND_TILES) break;
        const tile = col[rowIdx];
        const tileKind = (tile.isBig ? 10 : 0) + tile.value;
        const isKan = this.kanKindSet.has(tileKind);
        const isTing = this.canDiscard && !isKan && this.tingIdSet.has(tile.id);
        const isSelected = this.selectedTileId === tile.id;
        const isLinked = this.actionLinkedIdSet.has(tile.id);
        const instIdx = nextOrder.length;

        let slot = this.tileSlots.get(tile.id);
        if (!slot) {
          addedIds.push(tile.id);
          slot = {
            tile,
            colIdx,
            rowIdx,
            colLen: col.length,
            isKan,
            isTing,
            isSelected,
            isLinked,
            instanceIndex: instIdx,
            targetPos: new THREE.Vector3(),
            targetRot: new THREE.Euler(0, 0, 0, 'YXZ'),
            targetScale: new THREE.Vector3(1, 1, 1),
            curPos: new THREE.Vector3(),
            curRot: new THREE.Euler(0, 0, 0, 'YXZ'),
            curScale: new THREE.Vector3(1, 1, 1),
            renderPos: new THREE.Vector3(),
            renderRot: new THREE.Euler(0, 0, 0, 'YXZ'),
            renderScale: new THREE.Vector3(1, 1, 1),
            initialized: false,
          };
          this.tileSlots.set(tile.id, slot);
        } else {
          slot.tile = tile;
          slot.colIdx = colIdx;
          slot.rowIdx = rowIdx;
          slot.colLen = col.length;
          slot.isKan = isKan;
          slot.isTing = isTing;
          slot.isSelected = isSelected;
          slot.isLinked = isLinked;
          slot.instanceIndex = instIdx;
        }
        nextOrder.push(slot);
      }
    }
    this.instanceSlotOrder = nextOrder;
    this.handTilesInstanced.count = nextOrder.length;
    this.handTilesInstanced.visible = nextOrder.length > 0;
    this.syncAtlasAttributes();

    // Trigger 3D wave animation on fresh deal (0 -> N) or explicit sortWaveSeq increment
    const seq = params.sortWaveSeq ?? 0;
    const isFreshDeal = prevCount === 0 && this.tileSlots.size > 0;
    if ((isFreshDeal || (seq > 0 && seq !== this.lastSortWaveSeq)) && !this.reducedMotion) {
      this.waveElapsed = 0;
    }
    this.lastSortWaveSeq = seq;

    // Mid-game newly drawn 1-2 tiles glide smoothly downward into their slot instead of popping
    const slideInIds =
      !this.reducedMotion && prevCount > 0 && addedIds.length > 0 && addedIds.length <= 2
        ? new Set(addedIds)
        : null;

    this.recomputeTargets(slideInIds);
  }

  private canPlayTile(tileId: number): boolean {
    if (!this.canDiscard) return false;
    if (this.discardableSet && !this.discardableSet.has(tileId)) return false;
    const slot = this.tileSlots.get(tileId);
    if (slot?.isKan && this.discardableSet === null) {
      // Allow server/game rule check if discardableSet wasn't explicitly passed
      return true;
    }
    return true;
  }

  private recomputeTargets(slideInIds?: Set<number> | null): void {
    this.markTransformsDirty();
    const colCount = this.columns.length;
    if (colCount === 0) {
      this.colCenterXs = [];
      this.kanBadgeSlots = [];
      this.tingBadgeSlots = [];
      this.handTilesInstanced.count = 0;
      this.handTilesInstanced.visible = false;
      this.kanPlinthInstanced.count = 0;
      this.kanPlinthInstanced.visible = false;
      this.kanLockAuraInstanced.count = 0;
      this.kanLockAuraInstanced.visible = false;
      this.handContactShadowInstanced.count = 0;
      this.handContactShadowInstanced.visible = false;
      this.kanBadgeInstanced.count = 0;
      this.kanBadgeInstanced.visible = false;
      this.tingBadgeInstanced.count = 0;
      this.tingBadgeInstanced.visible = false;
      return;
    }

    let maxColLen = 1;
    for (const c of this.columns) {
      if (c.length > maxColLen) maxColLen = c.length;
    }

    const halfH = HAND_CAM_Z * Math.tan(THREE.MathUtils.degToRad(HAND_CAM_FOV / 2));
    const halfW = halfH * this.aspect;

    // Landscape safe zone: strictly clear of bottom-left avatar & right-thumb action buttons!
    // Portrait safe zone: screenX in [4%, 96%]
    const safeSpanRatio = this.aspect < 1.0 ? 0.92 : this.aspect >= 1.9 ? 0.62 : 0.63;
    const maxWorldW = halfW * 2 * safeSpanRatio;
    const rawW = colCount * HAND_TILE_W + Math.max(0, colCount - 1) * COL_GAP;
    const scaleW = rawW > 0 ? maxWorldW / rawW : 1;

    // Vertical safe band:
    // - Bottom bevel anchored cleanly at screenY ~96.5% (or ~95.3% on ultra-short <=400px screens like 667x375 for 4-card Kan cradle breathing margin!)
    // - 3-tile stack top stops cleanly around screenY ~62%, 4-tile stack around screenY ~56%
    const bottomYRatio = this.viewportH <= 400 ? 0.906 : 0.922;
    const bottomY = HAND_CAM_Y - halfH * bottomYRatio;
    const maxTopScreenY = maxColLen >= 4 ? 0.56 : 0.62;
    const maxTopY = HAND_CAM_Y + (1 - 2 * maxTopScreenY) * halfH;
    const maxWorldH = Math.max(1.6, maxTopY - bottomY);
    const rawH = HAND_TILE_H + Math.max(0, maxColLen - 1) * STACK_STEP_Y;
    const scaleH = rawH > 0 ? maxWorldH / rawH : 1;

    const s = Math.min(0.90, scaleW, scaleH);
    this.layoutScale = s;
    this.bottomBaseY = bottomY;

    const tileW = HAND_TILE_W * s;
    const tileH = HAND_TILE_H * s;
    const gap = COL_GAP * s;
    const pitch = tileW + gap;
    const totalW = colCount * tileW + Math.max(0, colCount - 1) * gap;
    const startX = -totalW / 2 + tileW / 2;

    this.colWorldW = tileW;
    this.colCenterXs = [];
    for (let c = 0; c < colCount; c++) {
      this.colCenterXs.push(startX + c * pitch);
    }

    // Reposition horizontal golden discard guide at screenY = 56%
    const discardLineY = HAND_CAM_Y + (1 - 2 * DISCARD_SCREEN_Y_THRESHOLD) * halfH;
    this.discardGuideMesh.position.set(0, discardLineY, 0.3);
    this.discardGuideMesh.scale.set(Math.max(0.6, (halfW * 1.15) / 9.0), 1, 1);

    let usedKans = 0;
    this.kanBadgeSlots = [];
    this.tingBadgeSlots = [];

    for (let colIdx = 0; colIdx < colCount; colIdx++) {
      const col = this.columns[colIdx];
      const centerOffset = colIdx - (colCount - 1) / 2;
      // Gentle fan curve keeping every side wall strictly inside its column channel (ZERO neighbor occlusion!)
      const arcRotY = this.reducedMotion
        ? 0
        : THREE.MathUtils.clamp(-centerOffset * 0.014, -0.070, 0.070);
      const arcDropY = this.reducedMotion ? 0 : -Math.abs(centerOffset) * 0.014 * s;

      // Spring parting offset when dragging over a column gap or merge target
      let dragPartOffsetX = 0;
      if (this.activeDrag?.dragging && !this.activeDrag.overDiscardZone) {
        if (this.activeDrag.insertIdx !== null) {
          dragPartOffsetX = colIdx < this.activeDrag.insertIdx ? -0.14 * s : 0.14 * s;
        } else if (this.activeDrag.targetCol !== null && colIdx !== this.activeDrag.targetCol) {
          if (colIdx === this.activeDrag.targetCol - 1) dragPartOffsetX = -0.10 * s;
          if (colIdx === this.activeDrag.targetCol + 1) dragPartOffsetX = 0.10 * s;
        }
      }

      const colX = this.colCenterXs[colIdx] + dragPartOffsetX;
      let colHasKan = false;

      for (let rowIdx = 0; rowIdx < col.length; rowIdx++) {
        const tile = col[rowIdx];
        const slot = this.tileSlots.get(tile.id);
        if (!slot) continue;

        if (slot.isKan) colHasKan = true;

        // Authentic Hunan Zipai stacking with EXACT perspective parallax X-compensation:
        // rowIdx=col.length-1 (fromBottomIdx=0) is BOTTOM & CLOSEST to camera (z=0).
        // Each upper tile rises by STACK_STEP_Y, steps cleanly backward by STACK_STEP_Z, AND scales its X by
        // (HAND_CAM_Z - baseZ) / HAND_CAM_Z so stacked cards project 100% vertically plumb with ZERO drift into neighbor gaps!
        const fromBottomIdx = col.length - 1 - rowIdx;
        const baseZ = -fromBottomIdx * STACK_STEP_Z * s;
        const parallaxXFactor = (HAND_CAM_Z - baseZ) / HAND_CAM_Z;
        const baseX = colX * parallaxXFactor;
        const baseY = bottomY + tileH * 0.5 + fromBottomIdx * STACK_STEP_Y * s + arcDropY;

        const linked = slot.isLinked && !slot.isSelected;
        const selY = slot.isSelected ? 0.24 * s : linked ? 0.14 * s : 0;
        // Linked action tiles lift slightly for a readable gold cue while the selected tile remains dominant.
        const targetZ = slot.isSelected ? 0.34 : linked ? baseZ + 0.12 : baseZ;
        const targetX = slot.isSelected
          ? colX * ((HAND_CAM_Z - targetZ) / HAND_CAM_Z)
          : linked
            ? colX * ((HAND_CAM_Z - targetZ) / HAND_CAM_Z)
            : baseX;
        const selScale = slot.isSelected ? 1.045 : linked ? 1.032 : 1.0;
        const baseRotX = Math.PI / 2 - (slot.isSelected ? 0.025 : linked ? 0.035 : 0.10);

        slot.targetPos.set(targetX, baseY + selY, targetZ);
        slot.targetRot.set(baseRotX, arcRotY, 0, 'YXZ');
        slot.targetScale.set(
          BASE_SX * s * selScale,
          BASE_SY * s * selScale,
          BASE_SZ * s * selScale,
        );

        if (!slot.initialized) {
          slot.initialized = true;
          if (slideInIds?.has(tile.id)) {
            slot.curPos.set(
              slot.targetPos.x,
              slot.targetPos.y + 0.52 * s,
              slot.targetPos.z + 0.24,
            );
            slot.curRot.set(
              slot.targetRot.x - 0.14,
              slot.targetRot.y,
              slot.targetRot.z,
              'YXZ',
            );
            slot.curScale.copy(slot.targetScale);
            this.dropSpringMap.set(tile.id, 0);
          } else {
            slot.curPos.copy(slot.targetPos);
            slot.curRot.copy(slot.targetRot);
            slot.curScale.copy(slot.targetScale);
          }
          slot.renderPos.copy(slot.curPos);
          slot.renderRot.copy(slot.curRot);
          slot.renderScale.copy(slot.curScale);
        } else if (this.reducedMotion) {
          slot.curPos.copy(slot.targetPos);
          slot.curRot.copy(slot.targetRot);
          slot.curScale.copy(slot.targetScale);
          slot.renderPos.copy(slot.curPos);
          slot.renderRot.copy(slot.curRot);
          slot.renderScale.copy(slot.curScale);
        }

        // Batched 3D Imperial Clasp Badges ('坎' on top card of Kan column, or '听' on Ting-capable tile)
        const showKanBadge = slot.isKan && rowIdx === 0;
        const showTingBadge = !showKanBadge && slot.isTing;
        if (showKanBadge) {
          this.kanBadgeSlots.push(slot);
        } else if (showTingBadge) {
          this.tingBadgeSlots.push(slot);
        }
      }

      // Batched carved rosewood-gold pedestal cradle + vertical golden lock-edge aura for protected Kan columns
      if (colHasKan && usedKans < MAX_KAN_COLUMNS) {
        const kanIdx = usedKans++;
        const colTotalH = tileH + Math.max(0, col.length - 1) * STACK_STEP_Y * s;
        const colMidY = bottomY + colTotalH * 0.5 + arcDropY;
        const backZ = -(col.length - 1) * STACK_STEP_Z * s - HAND_TILE_D * s * 0.72 - 0.04;
        const backParallax = (HAND_CAM_Z - backZ) / HAND_CAM_Z;

        // 1) Carved upturned scroll cradle beneath the Kan stack
        this.dummyObj.position.set(colX, bottomY - 0.018 * s + arcDropY, 0.04);
        this.dummyObj.rotation.order = 'YXZ';
        this.dummyObj.rotation.set(0, arcRotY, 0);
        this.dummyObj.scale.set(tileW * 1.10, s * 1.06, s);
        this.dummyObj.updateMatrix();
        this.kanPlinthInstanced.setMatrixAt(kanIdx, this.dummyObj.matrix);

        // 2) Vertical feathered golden lock-edge shimmer framing the Kan stack
        this.dummyObj.position.set(colX * backParallax, colMidY, backZ);
        this.dummyObj.rotation.set(-0.08, arcRotY, 0);
        this.dummyObj.scale.set(tileW * 1.38, colTotalH + 0.28 * s, 1);
        this.dummyObj.updateMatrix();
        this.kanLockAuraInstanced.setMatrixAt(kanIdx, this.dummyObj.matrix);
      }
    }

    this.kanPlinthInstanced.count = usedKans;
    this.kanPlinthInstanced.visible = usedKans > 0;
    if (usedKans > 0) this.kanPlinthInstanced.instanceMatrix.needsUpdate = true;

    this.kanLockAuraInstanced.count = usedKans;
    this.kanLockAuraInstanced.visible = usedKans > 0;
    if (usedKans > 0) this.kanLockAuraInstanced.instanceMatrix.needsUpdate = true;

    // Immediately flush instance matrices so frame-0 picking & rendering are exact before the next RAF tick
    this.flushHandInstanceMatrices();
    this.flushBadgeMatrices(false);
  }

  // ===== Raycaster Pointer Picking & Physical 3D Dragging =====

  private refreshContainerRect(): DOMRect | null {
    if (this.disposed) return null;
    this.containerRect = this.container.getBoundingClientRect();
    return this.containerRect;
  }

  private clientToNdc(clientX: number, clientY: number): { ndcX: number; ndcY: number; inside: boolean; screenYRatio: number } {
    const rect = this.containerRect ?? this.refreshContainerRect();
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    const w = Math.max(1, rect ? rect.width : this.viewportW);
    const h = Math.max(1, rect ? rect.height : this.viewportH);
    const rx = (clientX - left) / w;
    const ry = (clientY - top) / h;
    return {
      ndcX: rx * 2 - 1,
      ndcY: -(ry * 2 - 1),
      inside: rx >= 0 && rx <= 1 && ry >= 0 && ry <= 1,
      screenYRatio: ry,
    };
  }

  private isBlockedByOverlayUI(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest(INTERACTIVE_DOM_SELECTOR));
  }

  private handlePointerDown(e: PointerEvent): void {
    if (!this.enabled || this.disposed || this.activeDrag || this.tileSlots.size === 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.isBlockedByOverlayUI(e.target)) return;

    // Refresh cached DOMRect once on pointerdown so entire pointermove / update drag loop stays 0-Reflow!
    this.refreshContainerRect();
    const { ndcX, ndcY, inside } = this.clientToNdc(e.clientX, e.clientY);
    if (!inside) return;

    this.tempVec2.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.tempVec2, this.camera);

    if (this.handTilesInstanced.count === 0 || !this.handTilesInstanced.visible) return;
    // Recompute InstancedMesh boundingSphere on pointerDown so resize/count changes NEVER drop clicks!
    this.handTilesInstanced.updateMatrixWorld(true);
    this.handTilesInstanced.computeBoundingSphere();

    const hits = this.raycaster.intersectObject(this.handTilesInstanced, false);
    if (hits.length === 0) {
      // Tapping empty felt outside hand tiles cleanly clears selection
      if (this.selectedTileId !== null) {
        this.onSelectTile?.(null);
      }
      return;
    }

    const instId = hits[0].instanceId;
    if (instId === undefined || instId < 0 || instId >= this.instanceSlotOrder.length) return;
    const slot = this.instanceSlotOrder[instId];
    if (!slot) return;

    if (e.cancelable) e.preventDefault();

    this.activeDrag = {
      pointerId: e.pointerId,
      tile: slot.tile,
      srcColIdx: slot.colIdx,
      isKan: slot.isKan,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      smoothVx: 0,
      dragging: false,
      overDiscardZone: false,
      targetCol: null,
      insertIdx: null,
    };
  }

  private handlePointerMove(e: PointerEvent): void {
    const drag = this.activeDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const stepVx = e.clientX - drag.curX;
    drag.smoothVx = THREE.MathUtils.clamp(drag.smoothVx * 0.62 + stepVx * 0.38, -28, 28);
    drag.curX = e.clientX;
    drag.curY = e.clientY;

    const wasDragging = drag.dragging;
    if (!drag.dragging && Math.hypot(dx, dy) >= 10) {
      drag.dragging = true;
    }
    if (!drag.dragging) return;

    const { ndcX, ndcY, screenYRatio } = this.clientToNdc(e.clientX, e.clientY);
    const playable = this.canPlayTile(drag.tile.id);

    const prevOverDiscard = drag.overDiscardZone;
    const prevTargetCol = drag.targetCol;
    const prevInsertIdx = drag.insertIdx;

    if (playable && screenYRatio < DISCARD_SCREEN_Y_THRESHOLD) {
      drag.overDiscardZone = true;
      drag.targetCol = null;
      drag.insertIdx = null;
    } else {
      drag.overDiscardZone = false;
      // Compute world X on drag plane to determine merge targetCol vs insertIdx
      this.tempVec2.set(ndcX, ndcY);
      this.raycaster.setFromCamera(this.tempVec2, this.camera);
      this.raycaster.ray.intersectPlane(this.dragPlane, this.tempVec3);
      const worldX = this.tempVec3.x;
      this.resolveColumnDropTarget(worldX, drag);
    }

    if (
      !wasDragging ||
      prevOverDiscard !== drag.overDiscardZone ||
      prevTargetCol !== drag.targetCol ||
      prevInsertIdx !== drag.insertIdx
    ) {
      this.recomputeTargets();
      this.refreshMaterials();
      this.onDragStateChange?.({
        dragging: true,
        tileId: drag.tile.id,
        overDiscardZone: drag.overDiscardZone,
        targetCol: drag.targetCol,
        insertIdx: drag.insertIdx,
      });
    }
  }

  private resolveColumnDropTarget(worldX: number, drag: ActiveDrag): void {
    const colCount = this.colCenterXs.length;
    if (colCount === 0) {
      drag.targetCol = null;
      drag.insertIdx = null;
      return;
    }

    const halfCol = this.colWorldW * 0.5;
    const mergeHalf = halfCol * 0.62;

    if (worldX < this.colCenterXs[0] - halfCol) {
      drag.targetCol = null;
      drag.insertIdx = 0;
      return;
    }
    if (worldX > this.colCenterXs[colCount - 1] + halfCol) {
      drag.targetCol = null;
      drag.insertIdx = colCount;
      return;
    }

    for (let i = 0; i < colCount; i++) {
      const cx = this.colCenterXs[i];
      if (Math.abs(worldX - cx) <= mergeHalf) {
        if (i !== drag.srcColIdx) {
          drag.targetCol = i;
          drag.insertIdx = null;
        } else {
          drag.targetCol = null;
          drag.insertIdx = null;
        }
        return;
      }
      if (worldX < cx - mergeHalf) {
        drag.targetCol = null;
        drag.insertIdx = i;
        return;
      }
    }

    drag.targetCol = null;
    drag.insertIdx = colCount;
  }

  private handlePointerUp(e: PointerEvent): void {
    const drag = this.activeDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (e.type === 'pointercancel') {
      this.lastTapInfo = null;
      this.cancelDrag();
      return;
    }
    this.handlePointerMove(e);
    this.activeDrag = null;

    const { ndcX, ndcY } = this.clientToNdc(e.clientX, e.clientY);

    if (!drag.dragging) {
      // Tap or double-tap
      const now = performance.now();
      const isDoubleTap =
        this.lastTapInfo !== null &&
        this.lastTapInfo.tileId === drag.tile.id &&
        now - this.lastTapInfo.timeMs <= 340;
      this.lastTapInfo = { tileId: drag.tile.id, timeMs: now };

      if (this.selectedTileId === drag.tile.id || isDoubleTap) {
        if (this.canPlayTile(drag.tile.id)) {
          this.lastDiscardLaunch = { tileId: drag.tile.id, ndcX, ndcY, atMs: now };
          this.onDiscard?.(drag.tile.id);
          this.onSelectTile?.(null);
        } else {
          this.onSelectTile?.(null);
        }
      } else {
        this.onSelectTile?.(drag.tile.id);
      }
      return;
    }

    // Finish 3D Drag Operation
    this.insertPillarMesh.visible = false;
    this.discardGuideMesh.visible = false;
    this.dragShadowMesh.visible = false;
    this.onDragStateChange?.({
      dragging: false,
      tileId: null,
      overDiscardZone: false,
      targetCol: null,
      insertIdx: null,
    });

    if (drag.overDiscardZone && this.canPlayTile(drag.tile.id)) {
      this.lastDiscardLaunch = {
        tileId: drag.tile.id,
        ndcX,
        ndcY,
        atMs: performance.now(),
      };
      this.onDiscard?.(drag.tile.id);
      this.onSelectTile?.(null);
    } else if (drag.targetCol !== null) {
      this.triggerDropSpring(drag.tile.id, drag.isKan ? drag.srcColIdx : -1);
      this.onMoveTileToColumn?.(drag.tile.id, drag.targetCol);
      this.onSelectTile?.(drag.tile.id);
    } else if (drag.insertIdx !== null) {
      this.triggerDropSpring(drag.tile.id, drag.isKan ? drag.srcColIdx : -1);
      this.onSplitTileToNewColumn?.(drag.tile.id, drag.insertIdx);
      this.onSelectTile?.(drag.tile.id);
    }

    this.recomputeTargets();
    this.refreshMaterials();
  }

  private triggerDropSpring(tileId: number, kanColIdx: number): void {
    if (this.reducedMotion) return;
    if (kanColIdx >= 0 && this.columns[kanColIdx]) {
      for (const t of this.columns[kanColIdx]) {
        this.dropSpringMap.set(t.id, 0);
      }
    } else {
      this.dropSpringMap.set(tileId, 0);
    }
  }

  private cancelDrag(): void {
    if (!this.activeDrag) return;
    const wasDragging = this.activeDrag.dragging;
    this.activeDrag = null;
    this.insertPillarMesh.visible = false;
    this.discardGuideMesh.visible = false;
    this.dragShadowMesh.visible = false;
    if (wasDragging) {
      this.markTransformsDirty();
      this.onDragStateChange?.({
        dragging: false,
        tileId: null,
        overDiscardZone: false,
        targetCol: null,
        insertIdx: null,
      });
    }
  }

  // ===== 60fps Frame Update (Dirty-Flag Zero-Upload on Idle Frames, 0 Per-Frame GC!) =====

  public update(dt: number): void {
    if (!this.enabled || this.disposed) return;
    this.elapsedSec += dt;

    // Advance 3D deal / sort cascade wave
    if (this.waveElapsed >= 0) {
      this.waveElapsed += dt;
      if (this.waveElapsed > 0.95) {
        this.waveElapsed = -1;
        // Force 1 final resting matrix flush so every tile settles cleanly to exact target pose
        this.markTransformsDirty();
      }
    }

    // Advance per-tile spring drop animations (direct Map iteration = 0 array allocation!)
    if (this.dropSpringMap.size > 0) {
      for (const [id, age] of this.dropSpringMap) {
        const nextAge = age + dt;
        if (nextAge >= 0.28) this.dropSpringMap.delete(id);
        else this.dropSpringMap.set(id, nextAge);
      }
      if (this.dropSpringMap.size === 0) {
        this.markTransformsDirty();
      }
    }

    const drag = this.activeDrag;
    const isDragging = Boolean(drag?.dragging);
    let dragWorldPos: THREE.Vector3 | null = null;

    if (isDragging && drag) {
      const { ndcX, ndcY } = this.clientToNdc(drag.curX, drag.curY);
      this.tempVec2.set(ndcX, ndcY);
      this.raycaster.setFromCamera(this.tempVec2, this.camera);
      this.raycaster.ray.intersectPlane(this.dragPlane, this.tempVec3);
      this.dragWorldPosScratch.copy(this.tempVec3);
      dragWorldPos = this.dragWorldPosScratch;

      const playable = this.canPlayTile(drag.tile.id);
      const poisedToDiscard = playable && drag.overDiscardZone;

      // Update feathered gilded jade-hairpin vertical insert beam
      if (!drag.overDiscardZone && drag.insertIdx !== null && this.colCenterXs.length > 0) {
        const idx = drag.insertIdx;
        const halfCol = this.colWorldW * 0.5;
        let px = 0;
        if (idx <= 0) {
          px = this.colCenterXs[0] - halfCol - COL_GAP * this.layoutScale * 0.6;
        } else if (idx >= this.colCenterXs.length) {
          px = this.colCenterXs[this.colCenterXs.length - 1] + halfCol + COL_GAP * this.layoutScale * 0.6;
        } else {
          px = (this.colCenterXs[idx - 1] + this.colCenterXs[idx]) * 0.5;
        }
        this.insertPillarMesh.position.set(px, this.bottomBaseY + 1.0 * this.layoutScale, 0.22);
        this.insertPillarMesh.scale.set(1, this.layoutScale, 1);
        this.insertPillarMat.opacity = this.reducedMotion
          ? 0.86
          : 0.78 + 0.18 * Math.sin(this.elapsedSec * 7.5);
        this.insertPillarMesh.visible = true;
      } else {
        this.insertPillarMesh.visible = false;
      }

      // Update horizontal golden discard guide ribbon (NormalBlending: pure warm gold -> crimson-gold 0xff9c3a!)
      if (playable) {
        this.discardGuideMesh.visible = true;
        this.discardGuideMat.color.setHex(poisedToDiscard ? 0xff9c3a : 0xffc45a);
        this.discardGuideMat.opacity = poisedToDiscard
          ? 0.80
          : this.reducedMotion
            ? 0.42
            : 0.42 + 0.12 * Math.sin(this.elapsedSec * 6);
      } else {
        this.discardGuideMesh.visible = false;
      }

      // Height-dispersed dynamic drop shadow following lifted dragged tile
      const liftRatio = THREE.MathUtils.clamp((dragWorldPos.y - this.bottomBaseY) / 3.2, 0, 1);
      this.dragShadowMesh.visible = true;
      if (poisedToDiscard) {
        this.dragShadowMesh.position.set(dragWorldPos.x + 0.10, dragWorldPos.y - 0.18, -0.22);
        this.dragShadowMesh.scale.setScalar(this.layoutScale * 1.08);
        this.dragShadowMat.opacity = 0.34;
      } else {
        this.dragShadowMesh.position.set(dragWorldPos.x + 0.08, dragWorldPos.y - 0.14, -0.18);
        this.dragShadowMesh.scale.setScalar(this.layoutScale * (0.94 + liftRatio * 0.10));
        this.dragShadowMat.opacity = 0.52 - liftRatio * 0.14;
      }
    } else if (
      this.insertPillarMesh.visible ||
      this.discardGuideMesh.visible ||
      this.dragShadowMesh.visible
    ) {
      this.insertPillarMesh.visible = false;
      this.discardGuideMesh.visible = false;
      this.dragShadowMesh.visible = false;
    }

    // Subtle breathing shimmer on protected Kan column lock-edge auras (cheap uniform update only)
    if (this.kanLockAuraInstanced.visible) {
      this.kanLockAuraMat.opacity = this.reducedMotion
        ? 0.62
        : 0.54 + 0.18 * Math.sin(this.elapsedSec * 3.2);
    }

    const activeCount = this.instanceSlotOrder.length;
    if (activeCount === 0) {
      if (this.matricesDirty) {
        this.handTilesInstanced.count = 0;
        this.handTilesInstanced.visible = false;
        this.handContactShadowInstanced.count = 0;
        this.handContactShadowInstanced.visible = false;
        this.selectionFrameMesh.visible = false;
        this.selectionAuraMesh.visible = false;
        this.selectionShadowMesh.visible = false;
        this.kanBadgeInstanced.count = 0;
        this.kanBadgeInstanced.visible = false;
        this.tingBadgeInstanced.count = 0;
        this.tingBadgeInstanced.visible = false;
        this.matricesDirty = false;
        this.shadowsDirty = false;
        this.badgesDirty = false;
      }
      return;
    }

    const selectedSlot =
      this.selectedTileId !== null && !isDragging
        ? this.tileSlots.get(this.selectedTileId) ?? null
        : null;
    const hasWave = this.waveElapsed >= 0;
    const hasDropSprings = this.dropSpringMap.size > 0;
    const hasSelectedBreath = Boolean(selectedSlot && !this.reducedMotion);
    const hasTingBob = this.tingBadgeSlots.length > 0 && !this.reducedMotion;
    const needTileStep =
      this.matricesDirty || isDragging || hasWave || hasDropSprings || hasSelectedBreath;

    // 1. Update batched 3D hand tile matrices ONLY when dirty / animating (0 GPU uploads on static frames!)
    if (needTileStep) {
      const lerpFactor = this.reducedMotion ? 1 : Math.min(1, dt * 24);
      let anyTileMoved = false;

      for (let i = 0; i < activeCount; i++) {
        const slot = this.instanceSlotOrder[i];
        const draggedThisTile =
          isDragging &&
          drag !== null &&
          (drag.tile.id === slot.tile.id || (drag.isKan && drag.srcColIdx === slot.colIdx));

        if (draggedThisTile && drag && dragWorldPos) {
          anyTileMoved = true;
          const fromBottomIdx = slot.colLen - 1 - slot.rowIdx;
          const kanRowOffset = drag.isKan
            ? (fromBottomIdx - (slot.colLen - 1) * 0.5) * STACK_STEP_Y * this.layoutScale * 0.85
            : 0;
          const kanZOffset = drag.isKan ? -fromBottomIdx * STACK_STEP_Z * this.layoutScale : 0;
          const rotZ = this.reducedMotion
            ? 0
            : THREE.MathUtils.clamp(-drag.smoothVx * 0.013, -0.22, 0.22);
          const rotY = this.reducedMotion
            ? 0
            : THREE.MathUtils.clamp(drag.smoothVx * 0.020, -0.32, 0.32);

          this.tempVec3.set(dragWorldPos.x, dragWorldPos.y + kanRowOffset, 0.68 + kanZOffset);
          slot.curPos.lerp(this.tempVec3, Math.min(1, dt * 32));
          const targetDragRotX =
            drag.overDiscardZone && this.canPlayTile(drag.tile.id) && !this.reducedMotion
              ? Math.PI / 2 - 0.15
              : Math.PI / 2 - 0.03;
          slot.curRot.x = THREE.MathUtils.lerp(slot.curRot.x, targetDragRotX, Math.min(1, dt * 24));
          slot.curRot.y = THREE.MathUtils.lerp(slot.curRot.y, rotY, Math.min(1, dt * 20));
          slot.curRot.z = THREE.MathUtils.lerp(slot.curRot.z, rotZ, Math.min(1, dt * 20));
          const boost = drag.overDiscardZone ? 1.12 : 1.07;
          slot.curScale.set(
            slot.targetScale.x * boost,
            slot.targetScale.y * boost,
            slot.targetScale.z * boost,
          );
        } else {
          const posDelta =
            Math.abs(slot.curPos.x - slot.targetPos.x) +
            Math.abs(slot.curPos.y - slot.targetPos.y) +
            Math.abs(slot.curPos.z - slot.targetPos.z);
          const rotDelta =
            Math.abs(slot.curRot.x - slot.targetRot.x) +
            Math.abs(slot.curRot.y - slot.targetRot.y) +
            Math.abs(slot.curRot.z - slot.targetRot.z);
          const scaleDelta =
            Math.abs(slot.curScale.x - slot.targetScale.x) +
            Math.abs(slot.curScale.y - slot.targetScale.y) +
            Math.abs(slot.curScale.z - slot.targetScale.z);

          if (lerpFactor >= 1 || (posDelta <= 1e-4 && rotDelta <= 1e-4 && scaleDelta <= 1e-4)) {
            slot.curPos.copy(slot.targetPos);
            slot.curRot.copy(slot.targetRot);
            slot.curScale.copy(slot.targetScale);
          } else {
            anyTileMoved = true;
            slot.curPos.lerp(slot.targetPos, lerpFactor);
            slot.curRot.x = THREE.MathUtils.lerp(slot.curRot.x, slot.targetRot.x, lerpFactor);
            slot.curRot.y = THREE.MathUtils.lerp(slot.curRot.y, slot.targetRot.y, lerpFactor);
            slot.curRot.z = THREE.MathUtils.lerp(slot.curRot.z, slot.targetRot.z, lerpFactor);
            slot.curScale.lerp(slot.targetScale, lerpFactor);
          }
        }

        slot.renderPos.copy(slot.curPos);
        slot.renderRot.copy(slot.curRot);
        slot.renderScale.copy(slot.curScale);

        // Smooth forward Z-hop + gentle follow yaw when a tile glides across columns during Peng/re-sort (ZERO Z-clipping!)
        if (!draggedThisTile && !slot.isSelected && !this.reducedMotion) {
          const horizDist = Math.abs(slot.curPos.x - slot.targetPos.x);
          if (horizDist > this.colWorldW * 0.42) {
            slot.renderPos.z += Math.min(0.24, (horizDist / (this.colWorldW * 2.2)) * 0.24);
            slot.renderRot.z += THREE.MathUtils.clamp(
              (slot.targetPos.x - slot.curPos.x) * 0.055,
              -0.055,
              0.055,
            );
          }
        }

        // Gentle breathing levitation & subtle golden sheen tilt on the selected 3D hand tile
        if (slot.isSelected && !draggedThisTile && !this.reducedMotion) {
          slot.renderPos.y += Math.sin(this.elapsedSec * 3.4) * 0.020 * this.layoutScale;
          slot.renderRot.y += Math.sin(this.elapsedSec * 2.2) * 0.024;
        }

        // Upward column- & row-staggered golden ripple wave on deal / one-click sort (ZERO negative Y crop!)
        if (hasWave && !draggedThisTile) {
          const delay = slot.colIdx * 0.028 + slot.rowIdx * 0.011;
          const localT = (this.waveElapsed - delay) / 0.30;
          if (localT >= 0 && localT < 1) {
            const arc = Math.sin(localT * Math.PI);
            slot.renderPos.y += arc * 0.12 * this.layoutScale;
            slot.renderPos.z += arc * 0.032;
            slot.renderRot.y += arc * 0.082;
          }
        }

        // Apply crisp spring slam on newly dropped / drawn tiles
        if (hasDropSprings && !draggedThisTile) {
          const dropAge = this.dropSpringMap.get(slot.tile.id);
          if (dropAge !== undefined) {
            const p = dropAge / 0.28;
            const damp = Math.sin(p * Math.PI) * (1 - p);
            slot.renderPos.z += damp * 0.16;
            slot.renderPos.y += damp * 0.10 * this.layoutScale;
          }
        }

        this.dummyObj.position.copy(slot.renderPos);
        this.dummyObj.rotation.copy(slot.renderRot);
        this.dummyObj.scale.copy(slot.renderScale);
        this.dummyObj.updateMatrix();
        this.handTilesInstanced.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.handTilesInstanced.count = activeCount;
      this.handTilesInstanced.visible = true;
      this.handTilesInstanced.instanceMatrix.needsUpdate = true;

      // Persist dirty only while motion continues; once settled, subsequent static frames perform 0 uploads!
      const nonSelectionMotion = anyTileMoved || isDragging || hasWave || hasDropSprings;
      this.matricesDirty = nonSelectionMotion;
      if (nonSelectionMotion) {
        this.shadowsDirty = true;
      }
      this.badgesDirty = true;
    }

    // 2. Update batched inter-layer & bottom-edge grounded Contact AO shadows ONLY when dirty (0 uploads when static!)
    if (this.shadowsDirty) {
      let shadowCount = 0;
      const s = this.layoutScale;
      for (let i = 0; i < activeCount; i++) {
        const slot = this.instanceSlotOrder[i];
        if (slot.isSelected) continue;
        const draggedThisTile =
          isDragging &&
          drag !== null &&
          (drag.tile.id === slot.tile.id || (drag.isKan && drag.srcColIdx === slot.colIdx));
        if (draggedThisTile) continue;

        const tiltX = slot.renderRot.x - Math.PI / 2;

        // 1) Inter-layer stacked step shadow along the top seam of each front card (rowIdx > 0),
        //    reinforcing physical card-edge stair-stepping so 1/2/3/4 stacked cards count at a glance!
        if (slot.colLen >= 2 && slot.rowIdx > 0 && shadowCount < MAX_HAND_CONTACT_SHADOWS) {
          this.dummyObj.position.set(
            slot.renderPos.x,
            slot.renderPos.y + 0.08 * s,
            slot.renderPos.z - 0.105 * s,
          );
          this.dummyObj.rotation.order = 'YXZ';
          this.dummyObj.rotation.set(tiltX, slot.renderRot.y, slot.renderRot.z);
          this.dummyObj.scale.set(s * 0.98, s * 0.94, 1);
          this.dummyObj.updateMatrix();
          this.handContactShadowInstanced.setMatrixAt(shadowCount++, this.dummyObj.matrix);
        }

        // 2) Grounded bottom-bevel base shadow strip tracking each column's fan-arc drop & wave lift
        if (slot.rowIdx === slot.colLen - 1 && shadowCount < MAX_HAND_CONTACT_SHADOWS) {
          const groundedY = slot.targetPos.y - HAND_TILE_H * s * 0.5 - 0.012 * s;
          const liftAboveRest = Math.max(0, slot.renderPos.y - slot.targetPos.y);
          const liftShrink = THREE.MathUtils.clamp(1 - liftAboveRest * 1.45, 0.68, 1.0);
          this.dummyObj.position.set(
            slot.renderPos.x,
            groundedY,
            slot.renderPos.z - 0.04 * s,
          );
          this.dummyObj.rotation.order = 'YXZ';
          this.dummyObj.rotation.set(0, slot.renderRot.y, 0);
          this.dummyObj.scale.set(s * 1.06 * liftShrink, s * 0.22 * liftShrink, 1);
          this.dummyObj.updateMatrix();
          this.handContactShadowInstanced.setMatrixAt(shadowCount++, this.dummyObj.matrix);
        }
      }
      this.handContactShadowInstanced.count = shadowCount;
      this.handContactShadowInstanced.visible = shadowCount > 0;
      if (shadowCount > 0) {
        this.handContactShadowInstanced.instanceMatrix.needsUpdate = true;
      }
      this.shadowsDirty = false;
    }

    // 3. Update unmistakable 3D golden selection border frame, feathered glow aura & floating drop-shadow
    if (selectedSlot) {
      const sxRatio = selectedSlot.renderScale.x / BASE_SX;
      const pulse = this.reducedMotion ? 1 : 0.88 + 0.12 * Math.sin(this.elapsedSec * 7.2);
      const tiltX = selectedSlot.renderRot.x - Math.PI / 2;

      this.selectionFrameMesh.visible = true;
      this.selectionFrameMesh.position.set(
        selectedSlot.renderPos.x,
        selectedSlot.renderPos.y,
        selectedSlot.renderPos.z + HAND_TILE_D * sxRatio * 0.52 + 0.015,
      );
      this.selectionFrameMesh.rotation.set(tiltX, selectedSlot.renderRot.y, selectedSlot.renderRot.z, 'YXZ');
      this.selectionFrameMesh.scale.setScalar(sxRatio);
      this.selectionFrameMat.opacity = 0.88 + 0.12 * pulse;

      this.selectionAuraMesh.visible = true;
      this.selectionAuraMesh.position.set(
        selectedSlot.renderPos.x,
        selectedSlot.renderPos.y,
        selectedSlot.renderPos.z - HAND_TILE_D * sxRatio * 0.54 - 0.016,
      );
      this.selectionAuraMesh.rotation.set(tiltX, selectedSlot.renderRot.y, selectedSlot.renderRot.z, 'YXZ');
      this.selectionAuraMesh.scale.setScalar(sxRatio * (1.0 + (pulse - 0.88) * 0.30));
      this.selectionAuraMat.opacity = 0.46 + 0.24 * pulse;

      this.selectionShadowMesh.visible = true;
      this.selectionShadowMesh.position.set(
        selectedSlot.renderPos.x + 0.045 * sxRatio,
        selectedSlot.renderPos.y - 0.075 * sxRatio,
        selectedSlot.renderPos.z - HAND_TILE_D * sxRatio * 0.65 - 0.08,
      );
      this.selectionShadowMesh.rotation.set(tiltX, selectedSlot.renderRot.y, selectedSlot.renderRot.z, 'YXZ');
      this.selectionShadowMesh.scale.setScalar(sxRatio * 0.96);
    } else if (
      this.selectionFrameMesh.visible ||
      this.selectionAuraMesh.visible ||
      this.selectionShadowMesh.visible
    ) {
      this.selectionFrameMesh.visible = false;
      this.selectionAuraMesh.visible = false;
      this.selectionShadowMesh.visible = false;
    }

    // 4. Batched floating 3D '坎' & '听' clasp badges (dirty-gated: 0 uploads on static idle frames!)
    if (this.badgesDirty || hasTingBob) {
      this.flushBadgeMatrices(true, this.badgesDirty, this.badgesDirty || hasTingBob);
      this.badgesDirty = false;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;

    window.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);

    this.cancelDrag();
    this.containerRect = null;

    this.handTilesInstanced?.dispose();
    this.kanBadgeInstanced?.dispose();
    this.tingBadgeInstanced?.dispose();
    this.kanPlinthInstanced?.dispose();
    this.kanLockAuraInstanced?.dispose();
    this.handContactShadowInstanced?.dispose();

    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries.length = 0;

    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;

    this.tileSlots.clear();
    this.instanceSlotOrder.length = 0;
    this.kanBadgeSlots.length = 0;
    this.tingBadgeSlots.length = 0;
    this.dropSpringMap.clear();
  }
}
