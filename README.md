# Interactive 3D Christmas Tree

> 商业宣传片质感的可交互 3D 粒子圣诞树网页应用 — 基于 **Vite + TypeScript + Three.js + 自定义 GLSL Shader + 本地 MediaPipe 隔空手势识别**，轻薄本核显（Intel Arc 等）实测稳定 **60fps**。

![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-WebGL2-000000?logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6.x-646CFF?logo=vite&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Local_Hand_Tracking-0097A7)
![License](https://img.shields.io/badge/License-MIT-2ea44f)

---

## 核心亮点

- **全 GPU 粒子圣诞树（65,000 粒子 + 8,000 螺旋珍珠流光丝带 + 1,500 空气微尘）**
  - 多层螺旋叶簇 + 黄金角分布 + 幂次衰减，零生硬圆锥体，呈现「内密外疏、雪枝明暗层次」的空气感。
  - 所有粒子位移、3D Curl/Simplex 漂移、景深散景（Shader Bokeh）、空间排斥涟漪与极光换色波均在 GLSL 顶点/片元着色器中完成，CPU 每帧零粒子循环遍历。
- **60 切面光学水晶树顶星 & 186 颗珠宝挂饰**
  - 光学高折射铅晶五角星（`MeshPhysicalMaterial` 折射 + 色散 + 香槟星芯 + 360° 镜头朝向追踪），进入星河模式自动放大为宇宙锚点。
  - 118 颗皇冠饰球 + 68 颗 32 切面水滴钻饰，支持指针/手势物理阻尼摆动。
- **暗面微反射镜面湖 + 电影级后期管线**
  - `512×512` 平面实时反射 + 径向无缝暗场渐隐，流星坠湖触发瞬态液钻涟漪。
  - `ACESFilmicToneMapping` + 高阈值 Selective Bloom（`threshold 0.78`）+ 65mm 胶片光学润色（微弱暗角、色散与电影颗粒）。
- **摄像头隔空手势交互（100% 本地模型，零外网延迟）**
  - 自托管 `@mediapipe/tasks-vision` WASM 与 `hand_landmarker.task` 模型，按需懒加载，`320×240` 低负载流 + ~28fps 推理节流，保证 3D 场景满帧运行。
  - 支持右下角磨砂全息骨架小窗预览与指尖发光星尘光环。
- **25.8 秒导演级 420° 螺旋大片运镜 & 原生 60fps 视频直出**
  - 一键播放完整电影叙事：流星坠湖 → 星尘升腾聚树 → 极光流光换色与柳叶烟花 → 漫天星河与 3D 星座拼字/水晶爱心 → 高定海报定格。
  - 支持 Web Audio 程序化 D-Lydian 氛围配乐、拖拽本地 MP3/WAV 实现 BGM 毫秒级踩点律动，以及 `2.35:1` 宽银幕黑边与 60fps 合成视频录制。

---

## 隔空手势指南

点击底部控制栏 **`手势`** 按钮或按快捷键 **`H`** 开启摄像头隔空交互：

| 手势 | 效果 |
| :--- | :--- |
| ☝️ **指尖悬停 / 左右移动** | 指尖星尘光环隔空拂动粒子与水晶挂饰并触发竖琴泛音；移向左右边缘可平滑环绕旋转视角 |
| 🖐️ **五指张开（保持约 0.3s）** | 圣诞树星尘平滑舒展为环绕镜头的**漫天星河** |
| ✊ **握拳（保持约 0.3s）** | 漫天星尘重新收拢**聚合成圣诞树** |
| ✌️ **比耶（V 字手势）** | 在星河中召唤 / 收起 **3D 星座名字 + 立体水晶爱心** |
| 👌 **拇指食指捏合** | 触发全树由底至顶的**极光流光换色波 + 高空烟花** |

> 提示：按 `Shift + H` 或点击小窗右上角 `×` 可隐藏右下角骨架小窗，手势识别仍在后台持续生效，便于纯净全屏录屏。

---

## 快捷键与 URL 参数定制

### 常用快捷键

| 按键 | 功能 |
| :--- | :--- |
| `1` / `2` / `3` | 切换电影机位（全景 / 中景特写 / 俯视光环） |
| `Space` | 切换形态（圣树 ⇄ 漫天星河） |
| `P` | 一键播放 / 停止 25.8 秒导演大片运镜 |
| `V` | 开始 / 停止 60fps 高码率合成视频录制并自动下载 |
| `N` | 独立切换 3D 星座名字 + 立体水晶爱心 |
| `C` / `4`–`7` | 触发极光流光换色波 / 切换 4 套高定冷调配色 |
| `H` / `Shift + H` | 开关隔空手势 / 隐藏或显示右下角手势骨架小窗 |
| `B` | 切换高定海报构图与金色衬线祝福文案 |
| `L` | 切换 `2.35:1` 电影宽银幕黑边 |
| `A` / 拖入音频文件 | 选择或拖拽本地 MP3/WAV 开启音乐踩点律动 |
| `M` | 开关 Web Audio 氛围音景与晶石泛音 |
| `R` / `S` | 重播开场动画 / 导出当前画面高清 PNG 截图 |

### URL 参数零代码定制祝福

打开页面时直接在地址栏拼接查询参数即可生成专属版本（同时同步到 3D 星座拼字与海报文案）：

```text
http://127.0.0.1:5173/?title=Alex&sub=MERRY+CHRISTMAS&blessing=愿你岁岁平安·万事胜意&hue=0.48&mode=galaxy
```

- `title`：开场主标题、海报署名及 3D 星座拼字内容（默认 `Alex`）
- `sub`：开场副标题（默认 `MERRY CHRISTMAS · MMXXVI`）
- `headline` / `blessing`：海报模式主标题与中文祝福语
- `hue`：初始主题色相弧度（`-3.14` ~ `3.14`）
- `mode=galaxy` / `poster=1`：直达漫天星河或海报构图模式

---

## 快速开始

### 环境要求

- Node.js `>= 18`
- 现代支持 WebGL2 的桌面或移动端浏览器（隔空手势需要浏览器允许访问摄像头，需在 `localhost` / `127.0.0.1` 或 HTTPS 环境下运行）

### 安装与启动

```bash
# 1. 克隆仓库（GitHub 或 Gitee 任选其一）
git clone https://github.com/Alex-create88/Interactive-3D-Christmas-Tree.git
# 或国内加速镜像：
# git clone https://gitee.com/axel06/interactive-3-d-christmas-tree.git

cd Interactive-3D-Christmas-Tree

# 2. 安装依赖
npm install

# 3. 启动本地开发服务器
npm run dev
```

启动后访问终端提示的 `http://127.0.0.1:5173/` 即可体验。

### 生产构建

```bash
npm run build
npm run preview
```

---

## 目录结构

```text
├── public/mediapipe/              # 自托管本地 MediaPipe Hands 模型与 WASM
├── src/
│   ├── audio/
│   │   ├── AmbientAudioEngine.ts  # Web Audio 程序化空灵音景与竖琴泛音
│   │   └── MusicBeatAnalyzer.ts   # 本地 BGM 拖拽频谱分析与重拍检测
│   ├── interaction/
│   │   └── HandGestureController.ts # 本地 MediaPipe 21 点骨架追踪与 5 手势判定
│   ├── postprocessing/
│   │   └── CinemaFinishShader.ts  # 65mm 胶片暗角、微色散与柔和颗粒润色
│   ├── scene/
│   │   ├── TreeSceneApp.ts        # 主场景编排、导演运镜、自适应像素比守卫
│   │   ├── ParticleTree.ts        # 65,000 粒子圣诞树 + 3D 星座拼字与水晶爱心
│   │   ├── SpiralRibbons.ts       # 8,000 粒子螺旋珍珠流光丝带
│   │   ├── CrystalTopper.ts       # 60 切面折射色散水晶五角星
│   │   ├── CrystalOrnaments.ts    # 186 颗实例化皇冠饰球与钻石挂饰
│   │   ├── CelestialTheater.ts    # 360° 柳叶高空烟花与坠湖流星
│   │   ├── ReflectiveFloor.ts     # 512×512 暗面镜面湖倒影与液钻水波
│   │   ├── BackdropAtmosphere.ts  # C∞ 无缝极夜天穹与冷雾渐变
│   │   ├── VolumetricCoreAura.ts  # 树芯柔和体积星光辉光
│   │   └── AmbientDust.ts         # 1,500 颗景深空气星尘微粒
│   ├── shaders/                   # 树体与螺旋丝带自定义 GLSL 着色器
│   ├── ui/ControlDock.ts          # 极简自适应磨砂胶囊控制栏、海报与手势小窗
│   ├── video/CinemaRecorder.ts    # 原生 60fps Canvas+Audio 合成录屏导出
│   └── config.ts                  # 默认标题与 URL 参数解析
├── index.html
├── package.json
└── vite.config.ts
```

---

## 性能优化设计

- 渲染像素比严格封顶 `Math.min(window.devicePixelRatio, 1.5)`，并内置无感帧率自适应守卫（低帧率时平滑降至 `1.0`，裕量恢复时回升）。
- `AdditiveBlending` + `depthWrite: false` 粒子系统全部交由顶点着色器计算，零 CPU 逐粒子遍历。
- 镜面反射采用 `512×512` 离屏缓冲并隐藏背景天穹与环境微尘，避免双倍重绘开销。
- MediaPipe 依赖通过动态 `import()` 独立拆包，不阻塞首屏加载。

## License

本项目基于 [MIT License](./LICENSE) 开源，欢迎 Star、Fork 与二次创作。
