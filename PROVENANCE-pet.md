# 资源来源

桌宠资源已并入本插件；下表中的 `assets/...` 路径对应本仓库的 `assets/pet/...`。

| 资源 | 来源 |
| --- | --- |
| `assets/model/QingxiaoIdlePrototype.*` | 源自项目确认的基础形态透明三视图，经 AI 辅助制作、拆层和绑定。使用 Live2D Agent Kit `354d95800b7d498246dfb658e0e2ee379c29caa4` 和 psd2live `5526f2e16b57e5f83d34f33730d6fa26d8bc8695` 本地导出。Alpha.12 为三个形态补充了抬头和低头变形。MOC SHA-256 为 `d999515aa7f2eb8546b66769de051685b0f7673bf429d102eb43a74d1c051438`。 |
| `assets/model/QingxiaoHeartDemon.*` | 取自确认的心魔 V01 三视图，使用变体原画的紫瞳、额印、眼下面纹和飘带重新导出。闭眼肤底经三处局部修整，半闭睫毛和虹膜裁切共用重新校准的开合进度。MOC SHA-256 为 `c1bc8eecc44d23910b3454a05fc49656f452dfabdd5ef018230230d6a710f79c`。 |
| `assets/model/QingxiaoEphemeral.*` | 取自确认的昙体仙身 V01 三视图，使用变体原画的银白发、淡紫阴影和剑影重新导出。MOC SHA-256 为 `1f6af396c27e84f1fcb3c0852180be4e7fade16bc4e1e26cbf26c58b882bfffb`。 |
| `assets/model/v2/ephemeral/*` | 以 2026-11-22 用户确认的昙体仙身 V03 正面图与三视图为准，头发采用薰衣草蓝到浅青的现行配色，替换早期偏蓝白发色。三视图源文件 SHA-256 为 `f9ab4a0e519354bec7d96dc1b9004913dd3f7e9edf36934cd2e0333d97ecb902`。由 41 层 PSD 经 PSD2Live 3.8.4 本地导出，1024×1024 单纹理、32 参数、5,596 三角形。MOC3 SHA-256 为 `1612da42646fa4e49af271fe14888b4170e22e83086554b1dc6ae825cf6a24a6`。 |
| `assets/model/v2/*/motion-{Greeting,Thinking,Complete}.motion3.json` | 依据确认的清宵“外冷内热”人设编写的轻量参数曲线。Greeting 为轻微欠身和眼神放柔，Thinking 为偏头、抬眼和不对称眉形，Complete 为轻点头与克制浅笑。全部首尾回到基准姿势，头部旋转保持在已接受的 ±10° 安全工作区内。 |
| `assets/model/v2/*/expression-*.exp3.json` | 七组基础表情。三个形态共享稳定英文标识，`smile` 按人设分别使用基础形态温和、心魔克制、昙体仙身柔和三档数值。表情参数均通过 CDI/MOC3 范围检查与 WebGL 实际参数回读。 |
| `assets/model/v2/*/*` 头部背层 | `topwear head-backing` 原包含整张人物的模糊副本，虹膜移动时会露出底层眼睛。2026-11-23 从眼白与虹膜区域向外扩张 8 px 后清除背层眼区，再重新导入 PSD2Live，其他图和 UV 保持不变。 |
| `assets/model/v2/{base,heart-demon,ephemeral}/33-eyewhite-l.png`、`34-eyewhite-r.png` | 眼白内部原带有完整虹膜和金色星芒，导致眼球跟随出现双层。眼白内部已重建为静态浅色，虹膜由独立 `irides` 图层提供。 |
| `assets/model/v2/*/motion-{Idle,Blink,Nod,Shake}.motion3.json` | Idle 仅使用呼吸和同步眨眼。Blink 的左右眼开合曲线完全一致。Nod 与 Shake 保持约 7.5° 以内的可见动作幅度，避免身体与手臂网格分离。 |
| `assets/model/QingxiaoShared.4096.png` | 合并三种运行模型各自的贴图区域，保留各自 UV。Alpha.12 局部加宽和加深了嘴线。SHA-256 为 `de5d789eebd1b4f67253777325f77a8bd8161a3c4760444f89401046d1552fca`。 |
| `assets/actions/*.webm` | 由 `E:\视频制作\qingxiao-muse-actions-20261121\out\*-alpha.webm` 的 121 帧 RGBA 母版派生。为兼容 Chromium 的普通视频解码，拆为 RGB 与灰度遮罩两个 VP8 WebM，并由页内 WebGL 实时合成透明画面。运行文件为 360×640、24 fps。当前只随包基础形态与昙体仙身共 6 条。心魔第一批 3 条因眼周白色尖刺未通过视觉质检，继续使用 Live2D。母版与派生文件的 SHA-256 及验收状态见 `assets/actions/README.md`。 |
| PixiJS、pixi-live2d-display | 本地打包的 `pixi.js@6.5.10`、`pixi-live2d-display@0.4.0` npm 发行文件，许可随包。 |
| Cubism Core Web `5.1.0` | Live2D 提供的 [官方 Core 文件](https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js)。SHA-256 为 `25ae938cb4fe282ce189b357bcc97e603d1e1f7ec78bf04150d401c23cdc792f`。 |


## V4 本地来源补记

- 额饰、发束、脚底和肩的摇头修复是对当前 Live2D 网格的运行期投影；本轮未替换 MOC3、贴图、原画、Cubism Core 或原有 motion3.json。
- 玉饰点按命中区、动态落花、控件九点图与原生下拉外观由本项目源码定义；没有从同类桌宠、官方 PV 或游戏文件复制图像、音频与模型。清宵角色归其原权利人；本项目非官方同人。
- 设置页继续使用 V3 独立编写的 Canvas 山居、梅枝、倒影和月相。界面字体由系统选择，未随项目分发字体文件。
- 官方设计参考为[库洛角色档案](https://wutheringwaves.kurogames.com/m/jp/main/news/detail/5301)和[《修行》](https://mc.kurogames.com/main/news/detail/5320)。仅作为角色气质设计参考，不构成商业或公开分发许可。
- 工具和工程参考包括 [Electron](https://www.electronjs.org/docs/latest/)、[W3C Pointer Events](https://www.w3.org/TR/pointerevents3/)、[PixiJS 6.5.10](https://github.com/pixijs/pixijs/releases/tag/v6.5.10)和 [pixi-live2d-display v0.4.0](https://github.com/guansss/pixi-live2d-display/tree/v0.4.0)。实际分发仍须分别核验第三方资源授权。
