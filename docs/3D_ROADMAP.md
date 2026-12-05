# 正宗湖南攸县碰胡 — 全流程 3D 化技术路线图（3D Roadmap）

本文档记录《正宗湖南攸县碰胡》从 2.5D 国风棋牌全面演进至**商业旗舰级全 3D WebGL 立体棋牌引擎（`v2.0.0 / Build 7`）**的完整四阶段架构、落地状态与实测性能遥测。

> **里程碑总览**：Phase 1 ~ Phase 4 已于 **`v2.0.0 (Build 7)`** 全部**✅ 已完成交付**并通过设计师全维实拍验收（`[full-3d-v2-approved]`），完整保留 2D/3D、3D 手牌、3D 茶楼大厅一键切换与无 WebGL 自动无黑屏降级通道。

---

## 实测最终性能遥测（`v2.0.0 / Build 7` · WebGL2）

| 场景 / 模式 | 实测 `drawCalls` | 实测 `triangles` | 性能红线 | 状态 |
| --- | --- | --- | --- | --- |
| **Phase 3 · 3D 实景茶楼大厅**（月门 + 宫灯 + 茶桌茶具 + 檀烟 + PBR 悬浮 `贰/柒/拾`） | **24** | ~18,000 | `< 28` | ✅ 达标 |
| **Phase 1+2+3+4 · 全开 3D 牌桌**（全开 PBR 和田玉清漆 + PMREM IBL + 茶楼外景 + 15 张 3D 射线手牌 + 双列牌墩 + 三家立牌） | **26**（开局）~ **~100**（中局满桌明牌/弃牌河） | **24,754** | `<= 130` | ✅ 达标 |
| **无 WebGL / `webglcontextlost` 降级** | 自动平滑回退 2D 经典手绘 | 0 崩溃 / 0 黑屏 | 无黑屏 | ✅ 达标 |
| **离桌 / 切 2D / 切大厅显存释放** | `disposed: true` 全量释放 Geometry / Material / Texture / InstancedMesh / PMREM | 0 GPU 显存泄漏 | 零泄漏 | ✅ 达标 |

---

## 总体架构与工程原则

1. **真 3D 渲染与规则完全解耦**：所有 Three.js 场景、几何体、程序化纹理、PBR/IBL 材质、前景射线拾取与特效均内聚于 `packages/client/src/three/`，通过只读 `TableStateVM` 与轻量回调与 React 业务层通信，零侵入 `@youxian/shared` 核心规则引擎。
2. **零泄密安全渲染**：他家暗扫（`SAO`）、脱敏牌（`id < 0` / `code === 'HIDDEN'` / `faceDown === true`）与对手立牌全部合批入 `backShadowInstanced`（仅绑定背面材质，绝不关联真实字面纹理），彻底杜绝视觉与显存侧泄密。
3. **移动端 60fps 红线 + 四档画质 Auto-LOD + 无黑屏降级**：
   - 全面采用 `THREE.InstancedMesh` 合批渲染（红木桌沿、古铜角饰、对手立牌、双列牌墩、明牌托条、平铺柔和接触地影、胡牌旋转金币），全开 PBR + IBL + 茶楼外景 + 3D 手牌开局仅 **`26 drawCalls`**；
   - 四档画质自适应引擎（`auto / high / medium / low`），`auto` 档在可见状态下连续低帧（`3.5s < 26fps`）自动平滑降档防抖动；
   - 预探测 WebGL 并监听 `webglcontextlost`，异常时立即触发 `onWebGLFallback()` 平滑切换 2D 经典手绘牌桌与大厅；所有 GPU 资源在 `dispose()` 中 100% 释放。

---

## Phase 1：真 3D 牌桌与实体字牌引擎 — ✅ 已完成交付（`v1.1.0 / Build 6` → `v2.0.0 / Build 7`）

- **核心模块**：`tileGeometry.ts`、`tileTextures.ts`、`Table3DEngine.ts`、`Table3DCanvas.tsx`
- **交付特性**：
  - 高 DPI（`256×512`，`anisotropy = 4`）懒加载程序化纹理缓存：全部 20 张正宗湖南字牌（温润象牙玉底、+12% 强化大字、双细金内框、大字古典圆环印章、二七十/贰柒拾朱砂红、黑字松烟墨）、朱红描金宋锦「湘」/ 青玉祥云「攸」双牌背、翡翠/紫檀/青花三套 `1024×768` 织纹绒布（内置淡金「攸县碰胡」水印）。
  - 实体圆润倒角 3D 骨牌、湘派低矮并排双列 3D 牌墩、三家立体立牌排、四家 3D 明牌区与弃牌河、摸牌真 3D 180° 空间翻转亮牌、出牌 3D 抛物线带旋俯冲、极细暖金 `AdditiveBlending` 冲击环、`classic3d` / `top3d` 双视角 `450ms easeOutCubic` 丝滑切换。

---

## Phase 2：全 3D 射线拾取手牌与 3D 物理拖拽理牌 — ✅ 已完成交付（`v2.0.0 / Build 7`）

- **核心模块**：`Hand3DController.ts`（独立前景 3D 通道，共享 PMREM IBL 与暖光，`autoClear = false` 清深度叠加渲染）
- **交付特性**：
  - **正宗湘派底前上后 3D 叠放**：底牌锚定 `z = 0` 最靠镜头且底缘留安全呼吸缝（`screenY ≈ 96.5%` 零裁切），每往上一层严格退后 `STACK_STEP_Z = 0.25 * s` 根治 Z-Fighting 与穿模；按 `(aspect, colCount, maxColLen)` 动态缩放，在 `844×390` / `667×375` / `1280×800` 及竖屏下均稳锁于黄金安全热区，零遮挡中央提示条、左下头像与右拇指 `胡/碰/吃/过` 圆印；
  - **精准 `THREE.Raycaster` 交互与醒目选中光框**：单击弹簧前探至 `z = 0.32` + 抬升 `Δy = +0.26 * s` + 专属 3D 亮金描边框（`selectionFrameMesh`）与暖金呼吸外光晕，0.05 秒一眼锁定并同步联动全桌同牌高亮、听牌预览条与单手快捷理牌微控条；二次点击 / 双击 / 上拖越过 `56%` 金线后由松手坐标反投影至 3D 桌面，**零跳变直接衔接桌面 3D 抛物线出牌动画**；
  - **3D 物理拖拽理牌与波浪动画**：单牌或整列手坎（暖金底座托条 + 顶牌红金「坎」标；可听牌浮翠金「听」豆）离桌悬浮并随速度产生实时 3D 俯仰/滚转惯性与动态跟随软影；悬停目标列相邻列弹簧让位并列、悬停列缝升起 3D 垂直金光柱拆列，松手弹簧拍落；新局发牌与一键理牌触发列同步 3D 错峰波浪落位。

---

## Phase 3：3D 茶楼实景环境、3D 互动道具与实景漫游大厅 — ✅ 已完成交付（`v2.0.0 / Build 7`）

- **核心模块**：`Teahouse3DEnvironment.ts`、`Props3DEffects.ts`、`Lobby3DScene.ts`、`Lobby3DCanvas.tsx`
- **交付特性**：
  - **牌桌外围 3D 湘韵茶楼实景（`<= 11 drawCalls`）**：`y = -1.15` 暗红木地板+地毯纹、4 条雕花桌腿、远侧湘派木格窗与暖宣纸背光、远角轻摇暖琥珀红绸宫灯、左右角几青瓷茶壶/茶杯/香炉与合批 `Points` 袅袅茶烟、28 颗暖金微尘，镜头切换与胡牌推拉时呈现通透 3D 空间视差；
  - **6 款 3D 抛物线互动道具与胡牌金龙祥云（空闲 `0 drawCalls`）**：鲜花、敬茶、烟花、鸡蛋、番茄、拖鞋实体 3D 建模高弧自旋抛射与 3D 击中爆裂粒子；胡牌/五福/天胡释放双螺旋升腾 3D 金色祥云丝带、48 片实例化金鳞与双层反向旋转祥云环；
  - **3D 实景茶楼大厅漫游（实测 **`24 drawCalls`**）**：远景压暗山水画卷 + 3D 红木月门雕花框 + 4 盏轻摇宫灯 + 中景红木茶桌/青瓷茶具/香炉檀烟 + 中央悬浮慢旋 3 枚 PBR 和田玉大字牌（`贰` / `柒` / `拾`），支持阻尼视差漫游与点击开局时 `320ms` 镜头推进潜入牌桌转场动画，暴露 `window.__YOUXIAN_LOBBY_3D_DEBUG__`。

---

## Phase 4：影院级 PBR 和田玉清漆、PMREM IBL 与 Auto-LOD 分级画质 — ✅ 已完成交付（`v2.0.0 / Build 7`）

- **核心模块**：`pbrEnvironment.ts`、`tileTextures.ts`、`Table3DEngine.ts`
- **交付特性**：
  - **程序化茶室 PMREM IBL 环境反射**：`createTeahouseEnvMap(renderer)` 零外部资源一次性烘焙暖宫灯 + 暖玉天光 + 红木墙 + 翡翠桌底室内环境贴图，复用于牌桌、前景 3D 手牌与 3D 茶楼大厅；
  - **影院级 PBR 玉骨清漆材质**：`high` 档字牌采用 `MeshPhysicalMaterial`（温润象牙基底 `#faf3e3→#efe1c4` 防 ACES 过曝、`roughness: 0.30, clearcoat: 0.62, clearcoatRoughness: 0.22, envMapIntensity: 0.58`），红木桌沿呈现漆面微光泽（`clearcoat: 0.38`），绒布桌面配微纤维法线与粗糙度贴图（`roughness: 0.92, metalness: 0` 绝对零塑料反光），古铜角饰与胡牌金币随 IBL 呈现真实暖金金属光泽；
  - **四档画质与 Rolling FPS Auto-LOD**：设置页提供「自动优化 / 极高 PBR / 均衡 / 流畅省电」四段切换，`auto` 档在可见标签页连续 `3.5s < 26fps` 时平滑降档（`high → medium → low`），`low` 档切换超轻 `MeshLambertMaterial` 并关闭实时动态阴影与粒子特效，确保从旗舰机到中低端安卓 WebView 全线流畅；`window.__YOUXIAN_3D_DEBUG__` 首毫秒即同步输出完整 19 项实时遥测。
