# 《橘猫割草》项目交接文档（v2.23.0）

> **更新时间**：2027-01-02  
> **当前线上版本**：`v2.23.0`（`Game.VERSION = '2.23'`）  
> **最新分支**：`main`（GitHub Pages 自动部署）  
> **GitHub 仓库**：https://github.com/wwh789/wx-game  
> **GitHub Pages 在线试玩**：https://wwh789.github.io/wx-game/（`status: built`，已生效）

---

## 一、项目概况与合规红线

- **产品定位**：9:16 竖屏 HTML5 割草肉鸽小游戏，零构建工具链，纯原生 HTML/CSS/JS，双击 `index.html`（`file://`）即可游玩。
- **本地工作区**：`d:\workers\game-橘猫割草`（**无本地 `.git` 目录**，推送统一通过官方 GitHub 插件 `gh.cmd` 调用 Git Data API 完成）。
- **核心运行包体**（`index.html` + `style.css` + `js/` + `assets/`，不含 `raw_assets/`、`scripts/`、`flow_images/`、`.md`）：
  - **当前精确体积**：**`3.11 MB`（`3,263,226 B`）**，严格控制在 **`≤ 3.45 MB`** 目标线与 **`≤ 3.50 MB`** 红线内（零新增位图，剩余约 **`340 KB`** 安全余量，稳进微信小游戏 4 MB 主包）。
  - 其中全部 **24 张皮肤序列帧**（Lv.1/5/10 为 `512×128`，6 款 Lv.15 战神终阶升级为与原皮 `cat_lv15` 一致的 `640×160` 3.5 头身凌空战神规格）合计 **`458.3 KB`**；**6 张 3 阶专属建模环绕武器图**（`wpn_*.png`，`288×96` 3×`96×96`）合计仅 **`24.3 KB`**。
  - 已完成历史瘦身：移除零引用旧根目录副本 `assets/cat_lv{1,5,10,15}.png`（`-310 KB`，备份于 `raw_assets/legacy_root_cats/`），量化 `assets/sprites/boss_crimson.png` 与 `boss_phantom.png`（`-278 KB`），并量化 6 张 32-bit 地面特效图 `assets/vfx_{frost_array,ice_cluster_1,ice_cluster_2,meteor,fire_blaze,electric_ring}.png`（`-489.8 KB`，原图备份于 `raw_assets/vfx_backup/`）。
- **微信小游戏备用记录**（仅静态记录在 `js/config.js` `WECHAT_BACKUP_META`，**严禁擅自启用**）：
  - 账号名称：`哈基米割草`
  - AppID：`wx147656f24898abb2`
  - 云开发环境：`hajimi-ge-cao-d7g9tjka182bcf3f8`
- **合规铁律（备案路线未定前绝对不可触碰）**：
  - 禁止接入云排行榜（`CLOUD_LEADERBOARD_ENABLED: false`）；
  - 禁止开启任何真实付费或按量付费开关（`PAY_ENABLED: false`，商城绝学与皮肤均为免费喵币解锁）；
  - 禁止接真实广告 SDK、禁止 Banner 广告（`AD_FRAMEWORK.ENABLED: false`、`SDK_CONNECTED: false`、`BANNER_ENABLED: false`）。

---

## 二、核心架构、性能与视觉铁律

1. **零构建 / ES5 严格兼容**：
   - 全局命名空间 `window.Game`，传统 `<script>` 按序加载：`config.js -> pool_grid.js -> audio.js -> input.js -> combat.js -> character_rig.js -> renderer.js -> ui.js -> main.js`。
   - `js/*.js` 统一使用 ES5（`var`、`function`），确保 `audit_undeclared.mjs` 扫描输出 **`TOTAL SUSPECTS: 0`**。
   - 每次发布必须同步更新 `index.html` 中 `style.css` 与 9 个 `js/*.js` 的 `?v=x.y.z` 防缓存参数（若替换单个已上线贴图，同步在 `js/config.js` 路径后追加 `?v=x.y.z` 防 GitHub Pages CDN 缓存）。
2. **数值全集中**：
   - 所有数值、阈值、配色、时长、开关、皮肤配置、音效参数一律集中于 [js/config.js](file:///d:/workers/game-橘猫割草/js/config.js)，禁止在逻辑或渲染层写死魔法数字。
3. **性能红线**：
   - 全项目（含注释）**零 `backdrop-filter` / `-webkit-backdrop-filter`**；
   - 怪物/技能/粒子循环内**严禁 `ctx.shadowBlur` 和每帧 `ctx.filter`**（发光走受预算限制的 `lighter`，受击闪白与高亮描边全部在 `onload` 一次性离屏预烘焙）；
   - 暂停/弹窗期间底层 Canvas 停止重复重绘；
   - DPR 上限：移动端 `1.0`、桌面 `1.5`；3 档动态降载（FPS `<52` 1 档、`<44` 2 档、`<30` 持续 `0.55s` 启 3 档极速降载：关全部阴影、粒子 `≤6`、DPR 降至 `0.85` 并弹非阻塞 `#perf-toast`，恢复后自动解除）；
   - 按关懒加载：准备页仅加载当前关地砖 + 3 小怪；Boss 与主角/已穿戴皮肤高阶形态进战后后台错峰加载；**未穿戴皮肤启动请求数 = 0**；切关立即释放旧离屏缓存。
4. **视觉与受击铁律**：
   - 主角逻辑受击盒**永久锁死 `PLAYER.RADIUS = 22`**（进化大体型立绘与 22px 透明虚线受击圈解耦）；
   - 严格 10 层渲染顺序：背景/地砖/层次光斑 → 掉落物 → 地面 DoT/清波特效（Layer 3）→ 普通怪物 → 全部技能特效 → Boss/精英置顶 → 主角橘猫（光环 + 22px 受击圈）→ 敌方危险预警带 + Boss 远程弹幕 → 精简飘字 → 单箭头虚拟摇杆；
   - 环绕武器严格径向朝外 `c.rotate(angle)`；
   - 运行代码/HTML/CSS **零 `raw_assets/` 路径引用**。

---

## 三、核心文件索引

| 文件 | 大小 | 核心职责 |
| :--- | :---: | :--- |
| [index.html](file:///d:/workers/game-橘猫割草/index.html) | 36.7 KB | HUD、大厅神坛（含 `#lobby-orbit-preview`）、双页签商城（`#shop-tab-skills`/`#shop-tab-skins`）、选关/图鉴/任务/设置/升级/复活/结算弹窗、9 脚本顺序加载 |
| [style.css](file:///d:/workers/game-橘猫割草/style.css) | 104.5 KB | 9:16 移动端/桌面响应式样式、动态 `visualViewport` 安全区、双页签商城与皮肤卡、大厅环绕预览动画、零毛玻璃 |
| [js/config.js](file:///d:/workers/game-橘猫割草/js/config.js) | 143.4 KB | 版本号、`WECHAT_BACKUP_META`、10 关生态与 Boss、`SHOP.SKINS`（7 款皮肤全配置）、`ULTIMATE` 清波参数与 7 套皮肤变体、`AUDIO` 7 技能+BGM+清波音色 |
| [js/pool_grid.js](file:///d:/workers/game-橘猫割草/js/pool_grid.js) | 13.5 KB | 零 GC 对象池（`ObjectPool`）与空间哈希网格（`SpatialHashGrid`） |
| [js/audio.js](file:///d:/workers/game-橘猫割草/js/audio.js) | 57.2 KB | 纯 WebAudio 程序化音效：7 主动技能音效、3 态国风五声 BGM、`playUltimateClearWave(ultStyle)` 7 套皮肤柔润清波音色（全 `sine/triangle`，零锯齿波） |
| [js/input.js](file:///d:/workers/game-橘猫割草/js/input.js) | 11.4 KB | 虚拟摇杆 + WASD/方向键 + 空格大招 + 弹窗禁选防长按 |
| [js/combat.js](file:///d:/workers/game-橘猫割草/js/combat.js) | 256.3 KB | 刷怪/精英/Boss AI（软半径/弹幕/二阶段破防窗/12% 终结斩杀）、7 主动武器+羁绊、进化触发（同步皮肤阶名与高阶懒加载）、`triggerUltimate` 近全屏清波与 Boss 限伤遥测 |
| [js/character_rig.js](file:///d:/workers/game-橘猫割草/js/character_rig.js) | 39.5 KB | 1×4 序列帧加载器、皮肤懒加载槽位（`setEquippedSkin` / `ensureSkinTierLoaded`）、`stageDrawSizes` 视觉补偿、皮肤步频补偿、离屏闪白/外描边/猩红变体预烘焙 |
| [js/renderer.js](file:///d:/workers/game-橘猫割草/js/renderer.js) | 200.4 KB | 10 层 Canvas 渲染、6 款皮肤脚底进化光环、6 款专属程序化环绕武器（含 Lv.5 MAX 觉醒态）、Layer 3 6 款皮肤清波特效、皮肤上下浮动/摇摆步态补偿 |
| [js/ui.js](file:///d:/workers/game-橘猫割草/js/ui.js) | 153.5 KB | HUD/弹窗状态机、商城双页签切换与按需渲染、大厅神坛与环绕武器 SVG 同步、3 档性能提示、结算首屏免滚动抽屉 |
| [js/main.js](file:///d:/workers/game-橘猫割草/js/main.js) | 115.6 KB | 主循环、FPS/p95 统一口径、`localStorage` 持久化（含 `unlockedSkins` / `equippedSkin`）、商城皮肤购买与穿戴 API、调试接口导出 |

---

## 四、近期版本演进（v2.16 → v2.19.1）

| 版本 | Commit | 核心内容 |
| :--- | :---: | :--- |
| `v2.16.0` | `9ac41cdd` | 6–8 关 Boss 前分段承伤平滑 + 复活 16s 桥接；`visualViewport` 安全区；Boss 远程弹幕；进化猫缩体 + 22px 透明虚线受击圈；FPS `<30` 3 档降载；玩家版默认隐藏 FPS；`AD_FRAMEWORK` 预留框架 |
| `v2.17.0` | `a18b575d` | 纯 WebAudio 7 套主动技能专属音效 + 3 态国风五声 BGM + 设置页 BGM 开关持久化；修复 v2.16 窄屏 3 项 UI 问题（`#lobby-subtitle`、`.skill-lv.is-max`、`#evolution-banner`） |
| `v2.18.2` | `e6e12785` | 修复高密度/移动端/Boss/3 档低帧下地面特效消失（冰锥/火海/电圈纹理与 `GroundZonePool` 跨类型驱逐）+ 3 档低帧自动恢复；重做「哈气清波」柔润和声；`index.html` 加 `?v=` 防缓存 |
| `v2.19.0` | `75c2ad4a` | 双页签商城（绝学流派 / 猫尊皮肤）；首批 6 款皮肤 × 4 阶变身（共 24 张 `512×128` 序列帧，纯外观零数值，180/360/600 喵币）；大厅+局内环绕武器皮肤同步；大招「哈气清波」重定位为近全屏清屏 AOE + 6 款免费皮肤特效/音效变体 |
| `v2.19.1` | `e9f1a662` | 重生并替换 **奶牛猫厨师 Lv.15（`食神喵大帝`）**，保留高顶白厨师帽/白围裙/奶牛纹/发光金锅铲/蒸汽光环，纯外围泛洪+不透明调色板量化杜绝白毛透底与 4 帧闪烁；加 `?v=2.19.1` 防缓存 |
| `v2.19.2` | `main最新` | 6 款皮肤 Lv.15 终阶全面升级为与原皮 `圣尊橘神` 同风格的 **3.5 头身成年猛虎战神/仙神体格 + 凌空振翼 4 帧动态（`640×160`）**；新增 **6 款 3 阶专属建模环绕武器图（`wpn_*.png`，`288×96`，随基础/Lv.10/Lv.15 同步升级建模、体积、光效与拖尾，默认皮肤保持原光剑）**；新增 `0.64s` 变身平滑缩放+叠影飞升过渡；修复 `#hud-next-evo` 与商城皮肤卡 4 阶阶名+3 阶武器预览同步；量化 6 张旧版大尺寸 VFX 贴图释放 `489.8 KB`（总包降至 `3.00 MB`） |

---

## 五、v2.19 皮肤系统与「哈气清波」完整配置表

### 1. 7 套角色皮肤（纯外观零数值，随 Lv.1 / Lv.5 / Lv.10 / Lv.15 变身）

| Skin ID | 名称 | 喵币 | 4 阶进化名 | 环绕武器外观 | 脚底光环 | 大招清波变体 | 备注 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| `default` | 经典橘猫 | 免费 | 灵猫 / 剑侠猫 / 霸王猫 / 圣尊橘神 | 原版仙侠光剑 | 4 阶经典法阵 | 金色哈气清波 | 复用 `cat_lv{1,5,10,15}.png` |
| `skin_shadow_assassin` | 黑猫刺客 | 180 | 黑猫刺客 / 暗影忍猫 / 血月影皇 / 幽冥暗尊 | 暗红飞镖/苦无 | 暗红尖刺光环 | 暗红冲击波+飞镖残影 | Lv.15 四帧双红翼一致 |
| `skin_cow_chef` | 奶牛猫厨师 | 180 | 奶牛猫厨师 / 中华小厨猫 / 御膳大厨猫 / 食神喵大帝 | 菜刀/煎蛋平底锅 | 蒸汽白雾光环 | 蒸汽白雾+锅盖飞旋 | Lv.15 已于 v2.19.1 重生保留白厨师帽（带 `?v=2.19.1`） |
| `skin_fortune_cat` | 财神橘猫 | 360 | 财神橘猫 / 招财橘掌柜 / 金玉财王猫 / 圣尊大财神 | 金元宝/方孔铜钱 | 金币光环 | 金币雨+金色光圈 | — |
| `skin_astronaut_cat` | 宇航员猫 | 360 | 宇航员猫 / 星际探险猫 / 星舰指挥猫 / 银河星神猫 | 小卫星/环状星球 | 双倾角星环 | 星环扩散 | 头盔深蓝描边，`white_edge=0` |
| `skin_mecha_cat` | 机甲猫 | 600 | 机甲猫 / 脉冲机甲猫 / 钛金重装猫 / 量子机神猫 | 青色激光刃/浮游炮 | 青色六边电路环 | 青色电磁脉冲 | — |
| `skin_taoist_sword` | 道袍剑仙猫 | 600 | 道袍剑仙猫 / 青袍剑道猫 / 太极剑尊猫 / 九霄剑圣猫 | 青白小飞剑 | 旋转太极光环 | 太极阵图+青白剑气 | 配置 `stageDrawSizes: [80, 78, 108, 120]` 对齐猫身比例 |

- **步态动态补偿**（`js/config.js`）：`SKIN_WALK_PHASE_MULT = 1.32`、`SKIN_WALK_HOP_MULT = 1.38`、`SKIN_WALK_TILT_MULT = 1.45`、`SKIN_WALK_SQUASH_MULT = 1.28`。

### 2. 大招「哈气清波」清屏 AOE 参数与验收遥测
- **核心参数**（`ULTIMATE.MODE = 'clear_wave'`）：半径 `495px`、基础伤 `138 × atkMult`、冷却 `20s`、无敌 `1.85s`、全向击退 `340` + 推距 `54px`（坦克 `0.55x` / Boss `0.14x`）、精英 `0.52x`、Boss `0.42x` 且**单发硬封顶 `≤ 5.5%` 最大血量**。
- **实测数据（`verify_v219.mjs` + 线上 `360×800`）**：
  - **清屏视野覆盖率**（`540×960`）：**`96.8%`**；
  - **前期第 1 关一发清怪比例**：30s 实战 **`84.0%–95.2%`**、45s 满血关武器 **`91.4%`**、60s 实战 **`81.6%–82.2%`**；
  - **Boss 单发伤害占比**：本地仿真 第 1/5/8 关 **`1.2% / 0.7% / 0.6%`**；线上实战第 1 关 Boss（含被动跳伤）**`2.25%`**（均严控 `≤ 5.5%`）；
  - **性能与音色**：无头渲染增量 `+0.037~0.045 ms/f`（60 FPS 预算 `16.67 ms`）；7 套皮肤清波音色全为 `[sine, triangle]`（零锯齿波）。

---

## 六、工作流、工具链与避坑指南

1. **Windows 推送 GitHub `main`（无本地 `.git`）**：
   - 必须直接调用 `& "C:\Users\31144\.gemini\config\plugins\github\skills\github\scripts\gh.cmd"`（不要套子 `powershell -File`）。
   - 用 PowerShell 写 JSON 给 `gh api --input` 时，必须用 `[System.IO.File]::WriteAllText($file, $json, [System.Text.UTF8Encoding]::new($false))` 写**无 BOM UTF-8**（`Set-Content -Encoding UTF8` 带 BOM 会触发 HTTP 400）。
   - 通过 `git/blobs -> git/trees (base_tree) -> git/commits -> PATCH git/refs/heads/main` 原子提交；删远端旧文件在 tree 条目传 `sha = $null`。
   - 推送后轮询 `repos/wwh789/wx-game/pages/builds/latest` 直至 `status: "built"`，再派 `browser` 子代理（默认 `Model: "flash"`）以 `360×800` 实玩 `https://wwh789.github.io/wx-game/?nocache=xxxx`。
2. **Python + Pillow 图像处理环境（Windows）**：
   - 系统 `python` 指向应用商店空桩，统一使用：
     ```powershell
     $env:PYTHONPATH = 'D:\AI\ComfyUI\.venv\Lib\site-packages'
     & 'D:\AI\python\cpython-3.12.12-windows-x86_64-none\python.exe' <script.py>
     ```
   - 皮肤批处理脚本：[scripts/process_skin_sheets.py](file:///d:/workers/game-橘猫割草/scripts/process_skin_sheets.py)（依赖 [scripts/process_enemy_sheets.py](file:///d:/workers/game-橘猫割草/scripts/process_enemy_sheets.py)）。
   - **重要避坑（白毛/浅色角色去白底与量化）**：
     - 含纯白脸颊/白围裙/白帽的角色（如奶牛猫、白猫），**不要启用封闭纯白孔洞清理器**（容易把黑斑/描边内的白毛误判为背景孔洞挖空），应仅做**外围 4 连通 BFS 泛洪去底**；
     - 用 Pillow `FASTOCTREE + FLOYDSTEINBERG` 直接量化 RGBA 图时，透明 `(0,0,0,0)` 容易向深黑像素扩散半透明误差，应改为**独立 255 色前景 RGB 量化（`dither=NONE`）+ 保留索引 0 为纯透明**（参考本次会话 `scratch/fix_chef_lv15_solid.py`）。
3. **生图原图与离线验收脚本存档位置**：
   - **皮肤原图**：`d:\workers\game-橘猫割草\flow_images\skins\`（6 张 Lv.1 原图 + `evo_processed/` 18 张高阶成品）、`C:\Users\31144\flow-mcp-out\OrangeCat-Skins-Batch1-NoRef\`、`OrangeCat-Skins-Evo-BatchA\`、`OrangeCat-Skins-Evo-NB\`。
   - **v2.19 验收与处理脚本**：`C:\Users\31144\.gemini\antigravity\brain\f67ac3d2-f13d-4fa5-b349-b2abb6b11821\scratch\`（含 `verify_v219.mjs`、`process_nb10_evo.py`、`audit_and_install_skins.py`、`fix_chef_lv15_solid.py`）。
   - **历史回归脚本链**：`C:\Users\31144\.gemini\antigravity\brain\242dfb53-7dbe-4bf8-9b55-eb93bb2feb00\scratch\`（`audit_undeclared.mjs`、`verify_v241.mjs`、`verify_v26.mjs`、`verify_v27.mjs`、`verify_v213.mjs`、`verify_v215.mjs`、`verify_v216.mjs`；`verify_v219.mjs` 会串联调用 `audit_undeclared` 与 `verify_v213` 整条链）。
   - **Flow MCP 状态备忘**：本轮会话中 `flow-mcp_flow` 插件曾出现 `exit status 0xc0000005` 崩溃，后续若需继续使用 Google Flow 零点数生图，先在 Antigravity 插件页开关重载 `flow-mcp` 后再调用 `flow_status`。

---

## 七、v2.23.0 最新修复摘要（小策指引 #68 / 交叉 #58 专项攻坚）

- **P0 全面修复**：
  1. **真机皮肤商城滑不动**：移除 `html, body` 全局 `touch-action: none`（仅 `#game-canvas` 保留 `touch-action: none`），将 `#shop-modal` 重构为固定头/尾 + 独立滚动区 `#shop-scroll-body`（`flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; touch-action: pan-y`），所有商城/选关/战绩子元素显式允许 `pan-y`，移除弹窗 `touchmove` 干扰并加 `>10px` 滑动防误点。
  2. **Boss 伤害尖峰**：Boss 接触/冲锋单次上限由 `22%` 降至 **`14%`**（基础伤 `17→13`）、Boss 远程暗影弹幕独立封顶 **`10%`**（基础伤 `9→7`）、Boss 战杂兵接触封顶 **`12%`**、Boss 受击无敌帧延至 **`1.55s`** 并清除主角 `78px` 内重叠弹幕、新增 **`3.6s` 滑动窗口爆发伤害保护**（`24%` 软上限后减伤 `50%`，硬封顶 `34%`），彻底消除 Boss 连段瞬秒尖峰。
  3. **Lv.15 终阶两局到不了（经验曲线太敏感）**：Lv.15 累计经验门槛由 `5,350` 精准校准至 **`2,550`**，磁吸半径 `155→178`，中后期小怪掉豆率回调至 `85%/78%`，每 `34s` + 精英击杀 + Boss 登场触发全图自动收豆，修复精英金晶与补给小鱼干无效 `magnetized` 字段，并新增**时间进度稳态托底 (`EXP.PACE_FLOOR`)**：强手零溢出，弱手/大风筝手（仅 315 杀）亦在 **`130.8s`** 稳进 Lv.15，5 档全真仿真 100% 于 `97~131s` 化身终阶战神。
- **P1 全面修复**：
  4. **弹窗 13 次切碎局**：常规升级弹窗预算收口至 **`6`** 次（Lv.2~3 即弹、Lv.4~9 间隔 `14.5s`、Lv.10+ 间隔 `21.0s`、最多 `4` 级合并强化），奇遇宝箱间隔 `72s` + 精英掉箱上限 `1` 个且**主动拾取 100% 即吃即开绝不吞卡**，配左上角 `#hud-pending-reward-btn` 随时一键立选 + 满额自动强化 Toast，单局总弹窗稳控 **`8~9` 次**。
  5. **皮肤展示太小无终阶大图**：猫尊皮肤页签顶部新增 **`136×136px` 4 阶动态大展台（默认直显 Lv.15 终阶战神）** + `Lv.1/5/10/15` 一键切换 + **`208×208px` 放大浮窗 `#skin-zoom-modal`**；下方每张皮肤卡升级为 **`Lv.1 → Lv.15` 双预览**，纯复用已有贴图零包体增长。
  6. **终阶局内被怪潮压住**：Lv.15 战神立绘增至 `118px`（`PLAYER.RADIUS = 22` 受击盒与 22px 虚线圈严格锁死）+ `onload` 预烘焙**深色外框+亮金内边双层高对比描边** + Layer 7 本体下方**高对比暗底衬盘与威压环** + 普通/暴击伤害飘字自动避让主角脸部安全区 + Lv.15 进化冲击波扩大 `1.35x`。
  7. **复活 HP 显示 bug**：修复致死同帧继续拾取药水导致僵尸回血竞态；`revivePlayer` 精确整数恢复 50% 血并弹 `+XX 复活回血` 飘字；`showReviveModal(state)` 动态显示精确恢复血量；`handleConfirmRevive` 先解除暂停再绕过脏缓存 `forceSyncHp(state)` 并立刻重绘 Canvas 脚底血条，实现 HUD 与画布血条帧级同步。
- **P2 全面修复**：
  8. **防误触**：全部升级/宝箱弹窗增加 **`0.45s` 防误触保护**（不再仅限连弹）；复活弹窗增加 **`0.50s` 防误触**防误点放弃；暂停「返回大厅」改**二次点击确认**；大招与待选胶囊改抬手位移 `<18px` 确认防拖摇杆误触；商城滑动 `>10px` 屏蔽误点；`?qa=1` 条下移至 `top: 108px` 彻底消除与进化横幅 `0.9px` 贴边。
  9. **场景空暗**：去除常规关 `20%` 黑幕，改为按 5 大生态柔和提亮 + 暗角收柔至 `0.16`，新增世界坐标**古代雕纹石阵、微光火盆光池、区域暖色光斑与漂浮氛围光尘**（低帧/重度降载自动省略保 60 FPS）。
- **历史已落地版本**：`v2.22.0`（宝箱即吃即开+待选胶囊+边界夹紧）、`v2.21.0`（28 形态二阶弹簧骨骼/翼面/光环+无双披风替换）、`v2.20.0`（大招按钮皮肤同步+建模武器双环齐射+Lv.15 大招加华）。

---

## 八、运行时调试接口速查

```js
Game.VERSION                          // '2.23'
Game.Main.getVersion()                // '2.23'
Game.CONFIG.FULL_VERSION              // 'v2.23.0'
Game.UI.forceSyncHp(Game.state)       // 强制绕过脏缓存立即刷新左上角 HP 显示
Game.Main.openPendingRewardNow()      // 立即打开当前排队待选的升级/宝箱三选一
Game.CharacterRig.getRigDebugInfo(skinId, stageIdx) // 28 形态骨骼/掩码/布料替换调试状态
Game.Main.getEquippedSkin()           // 当前穿戴皮肤 ID
Game.Main.buyShopSkin(skinId)         // 购买并穿戴皮肤
Game.Main.equipShopSkin(skinId)       // 切换穿戴皮肤
Game.Main.getUltimateTelemetry()      // 最近一次「哈气清波」清屏覆盖率/清怪率/Boss 伤害占比
Game.Main.getUiStats()                // 弹窗预算、合并升级与复活禁弹统计
Game.Main.getMonetizationStatus()     // 广告框架与合规开关状态
Game.Main.getBossDebugLog()           // Boss 血量缩放口径、伤害尖峰遥测与阶段日志
Game.Main.getSpawnTelemetry()         // 分时段同屏刷怪密度遥测
Game.Main.getFpsMetrics()             // 实时 FPS / p95 / 3 档降载状态
Game.Main.getAudioStats()             // WebAudio 解锁/BGM 模式/各技能与清波触发次数
Game.CharacterRig.getSpriteStats()    // 主角/敌人/皮肤懒加载与离屏缓存统计
Game.Combat.getUpgradePoolAudit(Game.state) // 卡池去重与单调递增审计
Game.Renderer.getDpr()                // 当前渲染 DPR
```
