# 《橘猫割草》项目交接文档（v2.25.0）

> **更新时间**：2027-01-02  
> **当前线上版本**：`v2.25.0`（`Game.VERSION = '2.25'`）  
> **最新分支**：`main`（GitHub Pages 自动部署）  
> **GitHub 仓库**：https://github.com/wwh789/wx-game  
> **GitHub Pages 在线试玩**：https://wwh789.github.io/wx-game/（`status: built`，已生效）

---

## 一、项目概况与合规红线

- **产品定位**：9:16 竖屏 HTML5 割草肉鸽小游戏，零构建工具链，纯原生 HTML/CSS/JS，双击 `index.html`（`file://`）即可游玩。
- **本地工作区**：`d:\workers\game-橘猫割草`（**无本地 `.git` 目录**，推送统一通过官方 GitHub 插件 `gh.cmd` 调用 Git Data API 完成）。
- **核心运行包体**（`index.html` + `style.css` + `js/` + `assets/`，不含 `raw_assets/`、`scripts/`、`flow_images/`、`.md`）：
  - **当前精确体积**：**`3.151 MB`（`3,304,372 B`）**，严格控制在 **`≤ 3.45 MB`** 目标线与 **`≤ 3.50 MB`** 红线内（零新增位图，剩余约 **`358 KB`** 安全余量，稳进微信小游戏 4 MB 主包）。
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

## 七、v2.25.0 最新修复摘要（小策指引 #71 / 交叉 #61 + v2.24 自测 P2 合并攻坚）

- **P0 全面修复**：
  1. **广告未接 SDK 零广告文案（P0-1）**：`AD_FRAMEWORK.ENABLED=false` / `SDK_CONNECTED=false` 时，宝箱刷新改纯免费文案（`免费刷新奖励（本局剩余 1 次）` / `正在刷新奖励...`），复活与结算赐福同步隐藏广告字样；频控与合规开关原样保留（激励 ≤2/局、间隔 ≥90s、新手前 3 局免、选卡/Boss 战不插、禁 Banner、`PAY_ENABLED=false`、`CLOUD_LEADERBOARD_ENABLED=false`）。
  2. **Boss 斩杀瞬清全预警（P0-2）**：`clearAllBossDangerOnDeath` 在 `hp<=0` 瞬间清空 Boss 冲锋红线、二阶段环爆红圈、全场 Boss 弹幕与召唤影卫红线预警；`renderer.js` 在 `state.boss.defeated` 期间 0 帧绘制红色预警，自动化断言死亡后 1.0s（20 帧）残留 = 0。
  3. **首局曲线收紧 + Boss 记忆点与分化（P0-3）**：首局经验曲线收敛至 **Lv.16–17（目标 16–18）**、**2–3 武器 MAX**、**常规 ≤1 次共鸣**（第二共鸣需双 Lv.5 配方凑齐且 Boss 前最后 45s 才解锁）；0–48s 减压与早鱼干保底稳守 **37s 血量 ≥90%（参考线 ≥60%）**；Boss 二阶段新增可走位躲避的「暗影环爆」（1.05s 红圈预警 + 8 向环弹），成型构筑击杀稳控 **`32.25–33.60s`（≥30s）** 且两阶段各 ≥5–6 轮可躲技能；10 局熟练选卡 **10/10 胜、7/10 三星**，10 局随机选卡 **2/10 三星（不再稳定三星）**。
- **P1 全面修复**：
  4. **顶部统一单槽横幅队列 + 零截断（P1-1）**：进化、Boss、精英、共鸣、连斩横幅并入 `state.bannerSlot` 优先级单槽 FIFO 队列，顶部严格只留 1 条（75s 三事件并发测试全程 ≤1 条），移除 `nowrap`/`ellipsis`/`max-height:44px` 杜绝 360px 截断。
  5. **连续掉帧门控与桌面防误降（P1-2）**：新增开局宽限期（桌面 3.5s / 移动 1.5s）+ 连续低帧数门控（T1≥12 / T2≥15 / T3≥18 帧）+ 桌面宽松帧时间预算（22.5ms），`getFpsMetrics()` 记录完整 `degradeTier` / `degradeReason` / `degradeHistory`。
  6. **选卡与图鉴明示距共鸣差哪张（P1-3）**：升级卡、顶部共鸣追踪条及 `#records-modal` 新增「武器共鸣配方图鉴」卡片，逐条写明距共鸣具体差哪张卡/差几级及第二共鸣 Boss 前解锁规则。
  7. **v2.24 自测 P2 顺手修（P1-4）**：`?qa=1` 加速条 `z-index` 降至 `18` 并在结算/战报弹窗自动隐藏；360px `.passive-chip` 放宽内边距与溢出保护。
- **P2 体验打磨**：
  8. **地面提亮 + 区域符文残碑装饰 + 深色怪 4.0% 高亮外描边（P2-1）**；**商城流派卡两行+标签化 + 底部猫尊皮肤精选速览（P2-2）**；**结算核心战果（星级/时长/击杀/等级）`position: sticky` 锁首屏（P2-3）**；**全 10 关大厅卡片与选关弹窗标注敌人特性与推荐流派（P2-4）**。
- **历史已落地版本**：`v2.24.0`（合并弹窗三路径/第10关-18%/Boss镜头约束+离屏箭头/法阵分层/一键战报）、`v2.23.0`、`v2.22.0`、`v2.21.0`、`v2.20.0`。

---

## 八、运行时调试接口速查

```js
Game.VERSION                          // '2.25'
Game.Main.getVersion()                // '2.25'
Game.Main.getFullVersion()            // 'v2.25.0'
Game.CONFIG.FULL_VERSION              // 'v2.25.0'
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
