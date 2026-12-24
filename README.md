# A-Pet 1.0

Windows x64 上的 3D 桌面伙伴和动作编辑器。选一位伙伴陪你工作，也可以让恶魔狼、火神和冥古龙同时出现在桌面。每位伙伴都有自己的配色、情景、剪辑、声音和物理设置。

**[下载 Windows x64 运行版](https://github.com/12138szbj/A-Pet/releases/download/v1.0/A-Pet-1.0-Windows-x64.exe)**　·　[1.0 发行页](https://github.com/12138szbj/A-Pet/releases/tag/v1.0)　·　[核对 SHA-256](https://github.com/12138szbj/A-Pet/releases/download/v1.0/SHA256SUMS)　·　[动作与声音清单](public/packs/demon-wolf/recordings.json)

![伙伴首页](docs/home.png)

## 第一次使用

1. Windows 10 / 11 x64 需要 Microsoft Edge WebView2 运行时和支持 WebGL 2 的显卡。直接运行下载的 EXE，模型、缩略图与声音已内置。
2. 点卡片边缘的「启动伙伴」让它从左边入场，再点「收起伙伴」可以单独收回。单击卡片编辑名字、色板和背景，双击进入对应工作台。左上角的伙伴名可返回首页。
3. 「首页设置」管理今日安排、时钟、天气、背景流动和待机时间。天气默认城市为北京，可改为自己的城市或关闭。天气查询使用 [Open-Meteo](https://open-meteo.com/)，仅在查询时向天气服务发送所填城市和查询坐标。
4. 桌面右键打开工作室、暂停或恢复活动、退出。中心 × 收起菜单。普通拖动提起伙伴，按住 Ctrl 拖动可捏捏不同部位。

## 编辑与保存

- 「动作剪辑」选择动作，拖动入点和出点，调整倍率或插入速度关键帧。另存选段保留源动作。
- 「动作情景」把动作、动作夹、台词和子情景拖入画布。拖端口连线，点百分比调权重，Ctrl 点线断开。滚轮缩放，中键平移。试播通过后点「同步到桌宠」。
- 「镜头与外观」切换火神原生与陪伴阿布形态，也可切换狼的形态和异色。火神两个外观共用一份行为档案。
- 「声音」按伙伴匹配随包录音，可试听、单独改配或静音。没有对应录音时默认静音。所有叫声与动作音效都来自提供的 WAV 清单。
- 「方案」一次导出或恢复所有伙伴，包括首页、快捷键、情景、GIF 与已加入的动作模块。分享方案前检查日程和自定义图片。导入后请先检查，再同步到桌宠。
- 工作台默认闲置 180 秒进入空间动作场，设置为 0 可关闭。滚轮或方向键换动作，双击中心或按 Enter 剪辑，Esc 返回。

![空间动作场](docs/field.png)

## 从源码运行

在 Windows 安装 Node.js、Rust MSVC 工具链、Visual Studio C++ 构建工具及 WebView2。在仓库根目录执行以下命令。

```powershell
npm ci
npm run tauri dev
```

生成单文件运行版可执行以下命令。输出在 `src-tauri/target/release/petv2.exe`。

```powershell
npx tsc --noEmit
npm run tauri build -- --no-bundle
```

`src/shared` 负责角色、动画、录音和情景图，`src/studio` 是首页、动作场和剪辑工作台，`src/pet` 负责桌面交互，`src-tauri` 负责原生窗口和输入。资源已在 `public`，常规构建无需重新执行原始模型整理脚本。可从「导入 GIF / GLB」加载 [动作示例](docs/wave.petmotion.json)。该示例按狼的骨架设计。

## 1.0 版本记录

首次以 A-Pet 名义发布。新增独立伙伴首页、三种待机布局和跨伙伴方案。修正火神火焰材质与叠加姿势、冥古龙根骨偏移和动作库跳顶。取消桌宠炫彩粒子。

本项目使用提供的角色模型及录音。素材权利归各自权利人，仓库未附第三方素材的再授权。
