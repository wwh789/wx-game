# wx-game

基于 **TypeScript + 原生 Canvas 2D + esbuild** 的微信小游戏开发脚手架。

## 目录结构

```text
wx-game/
├── assets/                 # 静态资源（图片、音频、字体等），构建时自动复制到 dist/assets/
├── scripts/
│   └── build.mjs           # esbuild 构建与监听脚本
├── src/
│   ├── core/
│   │   ├── input.ts        # 触摸事件封装（wx.onTouchStart/Move/End/Cancel）
│   │   ├── loop.ts         # 游戏主循环（requestAnimationFrame + 前后台自动暂停/恢复）
│   │   ├── scene.ts        # 轻量场景管理器
│   │   └── screen.ts       # 主屏 Canvas 管理、DPR 高清适配、安全区与窗口变化监听
│   ├── scenes/
│   │   └── mainScene.ts    # 可运行的 Canvas 交互示例场景
│   ├── types/
│   │   └── env.d.ts        # 全局类型补充（__DEV__、CanvasRenderingContext2D 重载）
│   └── game.ts             # 小游戏入口文件
├── game.json               # 微信小游戏全局配置（屏幕方向、超时等），构建时复制到 dist/
├── project.config.json     # 微信开发者工具项目配置（miniprogramRoot 指向 dist/）
├── tsconfig.json           # TypeScript 严格类型检查配置
└── package.json
```

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 开发模式（自动编译并监听文件变化）

```bash
npm run dev
```

或在提交/调试前执行单次构建（含 `tsc` 类型检查）：

```bash
npm run build
```

生产发布构建（压缩代码且不生成 sourcemap）：

```bash
npm run build:prod
```

### 3. 在微信开发者工具中打开

1. 打开 **微信开发者工具**，选择 **导入项目**。
2. 项目目录直接选择本仓库根目录（`wx-game/`）。
3. `project.config.json` 已将 `compileType` 设为 `game`、`miniprogramRoot` 设为 `dist/`，默认使用游客模式 `touristappid`；后续可在微信开发者工具或 `project.config.json` 中替换为正式小游戏 AppID。
4. 先运行一次 `npm run build` 或保持 `npm run dev` 运行，即可在模拟器中实时预览和调试。

## 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 监听 `src/`、`game.json`、`assets/` 并实时构建到 `dist/` |
| `npm run build` | 执行 TypeScript 类型检查并生成开发版 `dist/`（含 sourcemap） |
| `npm run build:prod` | 执行 TypeScript 类型检查并生成压缩后的发布版 `dist/` |
| `npm run typecheck` | 仅运行 `tsc --noEmit` 进行类型检查 |
| `npm run clean` | 清理 `dist/` 构建产物 |
