(function (Game) {
  'use strict';

  /**
   * 全局集中配置表：所有可调数值统一放于此，逻辑与渲染代码中禁止写死魔法数字。
   */
  Game.VERSION = '2.26';
  Game.CONFIG = {
    VERSION: '2.26',
    FULL_VERSION: 'v2.26.0',
    // v2.25 集中动态文案（版本标识、Boss 登场口径与未接广告 SDK 时的纯免费替代文案，禁止模板写死）
    UI_COPY: {
      LOBBY_SUBTITLE: '约 3 分钟一局 · 最后 40 秒迎战关底 Boss',
      MOVE_TIP_TEMPLATE: '拖动屏幕移动 · 最后 40 秒迎战{bossName}，击杀通关',
      BOSS_WINDOW_LABEL: '最后 40 秒',
      CHEST_REROLL_FREE_FMT: '免费刷新奖励（本局剩余 {rem} 次）',
      CHEST_REROLL_TICKET_FMT: '免费刷新奖励（刷新券剩余 {rem} 张）',
      CHEST_REROLL_AD_FMT: '看广告刷新奖励（本局剩余 {rem} 次）',
      CHEST_REROLL_FREE_LOADING: '正在刷新奖励...',
      CHEST_REROLL_AD_LOADING: '广告加载中...',
      REVIVE_FREE_DESC_FMT: '激活猫神庇佑即可免费恢复 {pct}% 生命（{cur}/{max} HP），清空周围小怪与全场冲锋预警/影卫，获得 3 秒无敌保护',
      REVIVE_AD_DESC_FMT: '观看激励广告即可恢复 {pct}% 生命（{cur}/{max} HP），清空周围小怪与全场冲锋预警/影卫，获得 3 秒无敌保护',
      REVIVE_FREE_BTN_FMT: '免费庇佑复活（恢复至 {cur}/{max} HP + 3秒无敌）',
      REVIVE_AD_BTN_FMT: '看广告复活（恢复至 {cur}/{max} HP + 3秒无敌）',
      REVIVE_FREE_LOADING: '猫神庇佑激活中...',
      REVIVE_AD_LOADING: '广告加载中...',
      BLESSING_FREE_BTN: '免费领下局赐福：下局开局免费三选一',
      BLESSING_AD_BTN: '看广告领下局赐福：下局开局免费三选一',
      BLESSING_FREE_LOADING: '赐福激活中...',
      BLESSING_AD_LOADING: '广告加载中...'
    },
    // 微信小游戏账号备案前仅记录备用信息（严禁开启云排行榜或任何付费/按量付费开关）
    WECHAT_BACKUP_META: {
      GAME_NAME: '哈基米割草',
      APP_ID: 'wx147656f24898abb2',
      CLOUD_ENV_ID: 'hajimi-ge-cao-d7g9tjka182bcf3f8',
      CLOUD_LEADERBOARD_ENABLED: false,
      PAY_ENABLED: false
    },
    // P1-1 真机/小程序全屏与动态浏览器栏高度适配配置
    DISPLAY: {
      AUTO_FULLSCREEN_ON_MOBILE_START: true,
      SYNC_VISUAL_VIEWPORT: true
    },
    // 局外轻继承：每首通 1 关永久增加基础攻击力比例（0.08 = +8%），叠加封顶 +24%（防满叠加开局碾压裸开局 >20%）
    PERMA_ATK_BONUS_PER_CLEAR: 0.08,
    META_ATTACK_CAP_PCT: 24, // 永久攻击 + 签到/每日攻击加成总上限 24%，超额奖励转为非输出向（额外刷新券/猫神碎片）
    MAX_OPENING_BLESSINGS: 1, // 开局免费赐福上限 1 次，防叠加 2~3 次开局三选一拉大裸开局差距

    // 局外持久化存档配置（localStorage）
    META: {
      STORAGE_KEY: 'orange_cat_survivor_meta_v12',
      DEFAULT_STAGE: 1
    },

    // v2.17 前台设置持久化配置（默认隐藏 FPS、默认开启总声音与背景 BGM，可在设置中随时切换）
    SETTINGS: {
      STORAGE_KEY: 'orange_cat_survivor_settings_v27',
      DEFAULTS: {
        muted: false,
        bgmEnabled: true,
        showFps: false,
        screenShake: true,
        perfMode: 'auto' // 'auto' | 'eco'
      }
    },

    // 9:16 逻辑画布与高 DPI 缩放配置（v2.16：常规不重建缓冲，FPS < 30 极速降载档一次性降 DPR 至 0.85 保帧）
    CANVAS: {
      DESIGN_WIDTH: 540,
      DESIGN_HEIGHT: 960,
      MAX_DPR: 1.5,
      MOBILE_MAX_DPR: 1.0,
      MOBILE_MAX_SHORT_EDGE: 900,
      LOW_PERF_DPR: 1.0,
      CRITICAL_LOW_FPS_DPR: 0.85,
      DISABLE_MID_COMBAT_DPR_RESIZE: true
    },

    // 主循环与帧率采样配置（v2.2：<=60Hz 真实时钟子步进防弱机拉长单局 + 0.5s 滑动平均帧率统计）
    LOOP: {
      MAX_DT: 0.05, // 单物理子步上限 50ms
      MAX_FRAME_REAL_DT: 0.25, // 单次 rAF 最多补齐 250ms 真实耗时（防切后台瞬移，同时保证 10~20 FPS 弱机计时误差 < 1%）
      MAX_SUBSTEPS: 4, // 低帧时每渲染帧最多执行 4 个物理子步，防止低帧武器攻速与计时变慢
      TARGET_FPS: 60, // 统一逻辑与渲染帧步进上限（60Hz 全帧同步，90/120Hz 稳控 60 FPS）
      FRAME_PACING_TOLERANCE: 0.0015, // 1.5ms 容差，保证 60Hz 屏幕不因微小抖动漏帧
      FPS_WINDOW_SECONDS: 0.5, // 0.5 秒真实滑动平均帧率窗口
      FPS_MIN_WINDOW_SECONDS: 0.20, // 冷启动最小累计时长，消除开局前几帧虚高尖峰
      FPS_SAMPLE_INTERVAL: 0.25, // v2.9：0.25s 实时同步 HUD 真实 FPS
      FPS_MAX_SAMPLE_DT: 0.5, // 仅防切后台超时，不人为抬高低帧 FPS
      FPS_RESUME_GRACE_FRAMES: 2, // 弹窗关闭仅跳过首 2 帧布局抖动，迅速反映真实帧率
      FPS_DISPLAY_CAP: 60,
      INITIAL_FPS: 60,
      // v2.3 主循环异常保活与渲染停滞看门狗（>2s 未完成有效帧自动重同步镜头/画布并弹轻量恢复提示）
      WATCHDOG: {
        ENABLED: true,
        CHECK_INTERVAL_MS: 1000,
        STALL_THRESHOLD_MS: 2000,
        RECOVERY_BANNER_DURATION: 2.6,
        RECOVERY_TITLE: '画面已自动恢复',
        RECOVERY_SUBTITLE: '检测到短暂渲染波动，已重新同步镜头与画布'
      }
    },

    // v2.23 选卡队列节奏重校准：单局常规升级弹窗精简至 <=7 次（总含奇遇宝箱稳控 7~9 次，治 13 次切碎局），
    // 同时保持主动拾取奇遇宝箱 100% 即吃即开 + 多级连升自动合并强化 + 左上角待选胶囊一键立开 + 0.45s 通用防误触
    UI_QUEUE: {
      MAX_MODALS_PER_RUN: 8, // v2.25：常规升级弹窗预算 8 次（配 2 箱总弹窗稳控 9~11 次 <=12，保留选卡差异化）
      CHEST_IMMEDIATE_ON_PICKUP: true, // 主动拾取奇遇宝箱立即弹出三选一，绝不被普通升级冷却锁死
      CHEST_BYPASS_MODAL_BUDGET: true, // 奇遇宝箱始终触发选卡，绝不被常规升级上限静默吞掉
      POST_CHEST_MIN_GAP_SECONDS: 0.45, // 同帧连吃两箱时的极短防重入保护（0.45s）
      STAGE_ENTRY_BUFFER_SECONDS: 1.0, // 重开或进入下一关时的 1 秒非阻塞开局缓冲
      MODAL_OPEN_INPUT_GUARD_SECONDS: 0.45, // v2.23 P2：任意升级/宝箱弹窗弹出前 0.45s 禁误触，防拖动摇杆误点选卡
      CHAIN_INPUT_GUARD_SECONDS: 0.45, // 连续弹窗切入下一张选卡时前 0.45s 禁误触
      RESULT_INPUT_GUARD_SECONDS: 0.65, // 结算页弹出前 0.65s 禁误触，防连点跳过星级与复盘信息
      LEVELUP_MIN_INTERVAL_SECONDS: 12.0, // Lv.4~9 常规升级最小战斗间隔 12.0s（期间连升自动合并，胶囊可点立开）
      LEVELUP_PACING_START_LEVEL: 4, // Lv.2~3 前 25s 立即弹出保爽感，Lv.4 起合并节流防切碎局
      MID_MERGE_START_LEVEL: 4, // Lv.4+ 战斗流窗口内多级合并为单次高价值强化（手选 1 项 + 自动升主力）
      LATE_MERGE_START_LEVEL: 10, // Lv.10+ 战斗流间隔 17.5s，保留中后期完整割草心流
      LATE_LEVELUP_MIN_INTERVAL_SECONDS: 17.5, // Lv.10+ 常规升级最小间隔 17.5s（胶囊随时可点立开）
      LATE_MAX_MERGE_LEVELS: 3, // 单次弹窗最多合并 3 级（手选 1 项 + 自动追随已投资项 ×2，零丢级）
      NO_CHAIN_CHEST_AND_LEVELUP: true, // 刚关完宝箱不与普通升级同帧连弹（留 4.0s 喘息）
      SHARED_CHEST_LEVELUP_COOLDOWN: false, // 解除宝箱被普通升级冷却锁死的问题
      POST_MODAL_COOLDOWN_SECONDS: 4.0, // 关完宝箱后给普通升级 4.0s 战斗喘息
      POST_REVIVE_MODAL_LOCK_SECONDS: 5.0, // 复活后 5.0 秒安全保护期（显示待选胶囊，保护结束自动弹出或点击立开）
      BOSS_PENDING_BURST_THRESHOLD: 4, // Boss 战期间积攒 >=4 级才提前打断，保护 Boss 决战心流
      RESUME_INVULN_SECONDS: 0.55 // 关闭升级/宝箱弹窗回归战斗时的 0.55s 短暂无敌保护
    },

    // 镜头跟随与震屏配置
    CAMERA: {
      SMOOTH_FOLLOW: false, // false 时主角严格锁定画面正中心，零拖影
      FOLLOW_LERP_SPEED: 14,
      SHAKE: {
        ULTIMATE_INTENSITY: 11,
        ULTIMATE_DURATION: 0.34,
        LASER_HUM_INTENSITY: 2.8, // 激光扫射期间持续微幅高频震动
        METEOR_IMPACT_INTENSITY: 7.8,
        METEOR_IMPACT_DURATION: 0.24,
        THUNDER_STRIKE_INTENSITY: 5.4,
        THUNDER_STRIKE_DURATION: 0.18,
        BOSS_DEATH_INTENSITY: 18,
        BOSS_DEATH_DURATION: 0.60,
        BOSS_PHASE2_INTENSITY: 7,
        BOSS_PHASE2_DURATION: 0.28,
        FIREBALL_MAX_INTENSITY: 4.4,
        FIREBALL_MAX_DURATION: 0.16,
        FREQUENCY: 48
      }
    },

    // v1.4 独立切图透明 PNG 资产路径表（全部由 raw_assets/vfx_skills_sheet.png 预处理切出，file:// 直接加载）
    VFX_ASSETS: {
      iceCluster1: 'assets/vfx_ice_cluster_1.png',
      iceCluster2: 'assets/vfx_ice_cluster_2.png',
      meteor: 'assets/vfx_meteor.png',
      lavaCrater: 'assets/vfx_lava_crater.png',
      lightningCrater: 'assets/vfx_lightning_crater.png',
      frostArray: 'assets/vfx_frost_array.png',
      fireBlaze: 'assets/vfx_fire_blaze.png',
      electricRing: 'assets/vfx_electric_ring.png',
      starlightCore: 'assets/vfx_starlight_core.png'
    },

    // 全部高频战斗实体对象池硬预算配置（v1.5：性能收口防过曝与降帧）
    POOL: {
      ENEMY_INITIAL_CAPACITY: 256,
      PROJECTILE_INITIAL_CAPACITY: 96,
      BOSS_PROJECTILE_INITIAL_CAPACITY: 28, // v2.16 P1-2：Boss 远程暗影弹幕独立零 GC 对象池
      GROUND_EFFECT_INITIAL_CAPACITY: 64,
      GROUND_ZONE_MAX_CAPACITY: 10, // 硬上限 10 个（冰/火/雷每种最多 4 个），同位 65px 内自动合并刷新
      GROUND_ZONE_MAX_PER_KIND: 4,
      GROUND_ZONE_MERGE_RADIUS: 65,
      GROUND_ZONE_MERGE_GROW_RATIO: 1.07,
      GROUND_ZONE_MAX_RADIUS_MULT: 1.30,
      METEOR_INITIAL_CAPACITY: 20,
      THUNDER_STRIKE_INITIAL_CAPACITY: 20,
      LIGHTNING_INITIAL_CAPACITY: 28,
      PARTICLE_INITIAL_CAPACITY: 140,
      PARTICLE_HARD_CAP: 140,
      EXP_GEM_INITIAL_CAPACITY: 130,
      POTION_INITIAL_CAPACITY: 20,
      CHEST_INITIAL_CAPACITY: 4,
      FLOATING_TEXT_INITIAL_CAPACITY: 24,
      FLOATING_TEXT_HARD_CAP: 24
    },

    // 动态帧率保护与弱机防死亡螺旋兜底配置（v2.2：真机 55+ / p95<20ms + 降怪等效经验补偿 + 极端低帧输出保底）
    PERF_GUARD: {
      SLIDING_WINDOW_SIZE: 24,
      LOW_FPS_THRESHOLD: 52, // v2.15 P1：低于 52 FPS 提前启 1 档降载，保真机决战 >= 50 FPS
      LOW_FPS_TRIGGER_DURATION: 0.6,
      RECOVER_FPS_THRESHOLD: 57,
      RECOVER_DURATION: 5.0,
      DECOR_PARTICLE_KEEP_RATIO: 0.30,
      DISABLE_TRAILS: true,
      DISABLE_FOOTSTEP_DUST: true,
      SKIP_OUTER_GLOW_PASS: true,
      MOBILE_TARGET_ENEMY_CAP: 52, // v2.13：移动端稳保中后期同屏密度 40+（由 GPU 特效预算控帧而非阉割怪海）
      LOW_PERF_TARGET_ENEMY_CAP: 44, // 1 档降载仍保持 40+ 割草同屏密度，靠砍粒子/辉光/地面区稳帧
      SEVERE_LOW_FPS_ENEMY_CAP: 36, // v2.15 P0-3：极端 2 档仍保峰值 >= 35 可读怪潮
      ACTIVE_CULL_PER_FRAME: 4, // 低帧降载每帧最多裁剪最远端非精英普通怪数量（等额折算进经验补偿）
      DENSE_SWARM_SPARK_COUNT: 1, // 移动端/高密度/低帧下普通小怪阵亡精简为 1 颗火花，大幅降低 Skia 绘制峰值
      MOBILE_GEM_VACUUM_TRIGGER: 24, // v2.8 移动端经验豆超 24 颗即合并飞吸，省去满屏经验豆 drawImage 开销
      MOBILE_BOSS_AUTO_TIER1: true, // 移动端进 Boss 战立即预启用 1 档降载，保真机 Boss 段 >= 50 FPS
      LOW_FPS_EXP_COMP_MAX_MULT: 2.8, // v2.9：降怪时单怪经验最高补偿 2.8x，保证进 Boss 仍稳达 Lv.12~14
      SEVERE_LOW_FPS_THRESHOLD: 44, // v2.15：低于 44 FPS 即提前进入 2 档强力降载，防止真机掉下 50 FPS 门槛
      CRITICAL_LOW_FPS_THRESHOLD: 30, // v2.16 P1-6：FPS < 30 持续 0.55s 触发 3 档极速降载（关全部阴影/粒子<=6/降 DPR 并轻提示）
      CRITICAL_LOW_FPS_TRIGGER_DURATION: 0.55,
      CRITICAL_TOAST_TEXT: '⚡ 已自动开启流畅降载（关阴影/减粒子/降分辨率保帧）',
      SEVERE_LOW_FPS_DPS_BONUS: 0.14, // 极端弱机 +14% 伤害补偿，杜绝帧率决定胜负
      // v2.25 P1-2：连续掉帧门控 + 开局宽限期 + 桌面宽松门槛，彻底杜绝桌面开局抖动误降载并完整记录降载原因
      STARTUP_GRACE_SECONDS_DESKTOP: 3.5,
      STARTUP_GRACE_SECONDS_MOBILE: 1.5,
      MIN_CONSECUTIVE_LOW_FRAMES_T1: 12,
      MIN_CONSECUTIVE_LOW_FRAMES_T2: 15,
      MIN_CONSECUTIVE_LOW_FRAMES_T3: 18,
      DESKTOP_LOW_FPS_THRESHOLD: 48,
      DESKTOP_FRAME_TIME_BUDGET_MS: 22.5,
      DESKTOP_FRAME_TIME_WARN_MS: 21.0,
      DESKTOP_TRIGGER_DURATION: 0.90,
      // v2.15 真机帧时间门槛：更早介入保护，冲击真机决战 >= 50 FPS
      FRAME_TIME_BUDGET_MS: 18.0, // 移动端 p95 单帧耗时 >= 18ms 即视为超预算
      FRAME_TIME_WARN_MS: 17.2, // 移动端滑动平均单帧耗时 >= 17.2ms 计入降载触发
      FRAME_TIME_TRIGGER_DURATION: 0.45, // 帧时间连续超标且满足连续帧门控才启降载
      FRAME_TIME_RECOVER_MS: 16.8, // p95 稳定回落到 16.8ms 以内才恢复高档
      FRAME_TIME_EMA_ALPHA: 0.18,
      LOW_PERF_SKIP_ENEMY_SHADOW_THRESHOLD: 36, // 低帧降质且同屏怪 > 36 时跳过普通怪脚底椭圆阴影批绘制
      // v2.4 真机 Skia 热点减负开关（砍掉普通飘字 strokeText、精简飞剑多边形与火星粒子 arc 遍数）
      SIMPLIFY_TEXT_STROKE_ON_DENSE: true,
      FAST_SPARK_RECT_ON_DENSE: true,
      COMPACT_SWORD_TRAIL_SEGS: 8
    },

    // v2.15 后期与 Boss 段分级高密度战斗渲染保护（真机决战 >= 50 FPS + 严格粒子硬上限）
    HIGH_DENSITY_GUARD: {
      ENABLED: true,
      ENEMY_COUNT_THRESHOLD: 40, // 同屏存活怪物 > 40 即启动高密度渲染保护（兼容真机中段稳帧）
      ULTRA_DENSITY_THRESHOLD: 80, // 同屏 > 80 怪启用极限渲染预算
      ACTIVATE_ON_BOSS: true, // Boss 在场时自动启用
      FLOATING_TEXT_HARD_CAP: 16, // 高密度战斗飘字硬上限压低至 16（优先保暴击/Boss/大招/回血）
      NORMAL_TEXT_SOFT_CAP: 10, // 普通小额飘字软上限收紧至 10，预留至少 6 槽给高优伤害
      ULTRA_FLOATING_TEXT_HARD_CAP: 10, // 极限高密度飘字硬上限 10
      ULTRA_NORMAL_TEXT_SOFT_CAP: 5, // 极限高密度普通小额飘字软上限 5
      SEVERE_FLOATING_TEXT_HARD_CAP: 6, // 2 档强降载飘字硬上限 6（优先保暴击/Boss/大招）
      SEVERE_NORMAL_TEXT_SOFT_CAP: 2, // 2 档强降载普通飘字软上限 2
      MOBILE_FLOATING_TEXT_HARD_CAP: 6, // 移动端密怪/低帧飘字硬上限 6，优先保暴击/Boss/大招
      MOBILE_NORMAL_TEXT_SOFT_CAP: 2, // 移动端密怪/低帧普通飘字软上限 2
      SAME_FRAME_MERGE_RADIUS: 64, // 相邻 64px 同帧同类型跳伤强力合并为 1 条
      SEVERE_MERGE_RADIUS: 88, // 2 档强降载扩大同帧合并半径至 88px
      PARTICLE_HARD_CAP: 58, // v2.15：高密度粒子硬上限收紧至 58
      ULTRA_PARTICLE_HARD_CAP: 24, // 1 档/极限高密度粒子硬上限收紧至 24
      SEVERE_PARTICLE_HARD_CAP: 10, // 2 档强降载粒子硬上限 10
      CRITICAL_PARTICLE_HARD_CAP: 6, // v2.16 P1-6：FPS < 30 3 档极速降载粒子硬上限 6
      MOBILE_PARTICLE_HARD_CAP: 12, // v2.15：移动端密怪/低帧粒子硬上限 12
      BOSS_MOBILE_PARTICLE_CAP: 10, // v2.15：移动端 Boss 决战期粒子硬上限 10，确保 >= 50 FPS
      DISABLE_DOT_SECONDARY_PARTICLES: true, // 关闭满级地面 DoT 区域相关的次级零星火星/冰屑/电弧粒子
      MOBILE_SKIP_ZONE_LIGHTER: true, // 移动端/降载档地面 DoT 改走低透明 source-over，省下 Mali/华为 GPU 高开销 lighter 填充率
      MOBILE_MAX_LIGHTER_CALLS: 4, // v2.8 移动端单帧 lighter 上限 4 次，大幅降低 Android Skia 渲染通道刷新
      MAX_LIGHTER_CALLS_PER_FRAME: 16, // 单帧 globalCompositeOperation = 'lighter' 严格上限
      ULTRA_MAX_LIGHTER_CALLS: 8, // 1 档/极限高密度单帧 lighter 上限 8
      SEVERE_MAX_LIGHTER_CALLS: 0, // v2.8 2 档强降载零 lighter 刷新，全走高亮 source-over 保真机 >=50 FPS
      GROUND_ZONE_MAX_VISIBLE: 6, // v2.18：同屏地面 DoT 贴图上限 6 张（严格 <=8，保证冰/火/雷/青莲并存）
      ULTRA_GROUND_ZONE_MAX_VISIBLE: 5, // 1 档/极限高密度地面 DoT 上限 5 张
      SEVERE_GROUND_ZONE_MAX_VISIBLE: 3, // 2 档强降载仍保 3 张（冰/火/雷各一）
      MOBILE_GROUND_ZONE_MAX_VISIBLE: 4, // v2.18：移动端高密度保 4 张，冰锥/火焰/电圈/青莲可同屏清晰展示
      GROUND_ZONE_NO_OVERLAP_RADIUS: 65 // 仅用于同类型合并半径，不再误删其他元素地面特效
    },

    // v2.24 P1-2：特效透明度分层配置（法阵与持续地面区域让位于敌方剪影与红线预警，零 shadowBlur）
    GROUND_ZONE_VISUAL: {
      BASE_ALPHA: 0.50,
      FROST_ARRAY_ALPHA: 0.44,
      FROST_SPIKE_ALPHA: 0.72,
      LAVA_CRATER_ALPHA: 0.46,
      FIRE_BLAZE_ALPHA: 0.48,
      LIGHTNING_CRATER_ALPHA: 0.44,
      ELECTRIC_RING_ALPHA: 0.50,
      LOTUS_ALPHA: 0.40,
      LOTUS_MAX_ALPHA: 0.46,
      // Lv.4~5 高阶地面 DoT 贴图透明度（保持层次清透，绝不盖住敌方与预警线）
      HIGH_LV_FROST_ARRAY_ALPHA: 0.36,
      HIGH_LV_FROST_SPIKE_ALPHA: 0.64,
      HIGH_LV_LAVA_CRATER_ALPHA: 0.40,
      HIGH_LV_FIRE_BLAZE_ALPHA: 0.40,
      HIGH_LV_LIGHTNING_CRATER_ALPHA: 0.38,
      HIGH_LV_ELECTRIC_RING_ALPHA: 0.42,
      ULTRA_ALPHA_MULT: 0.84, // 高密度/低帧仅温和微调 16%，绝不压至隐形
      HIGH_DENSITY_ICE_SPIKE_CAP: 7, // 高密度战斗仍保 7 簇均匀破土立体冰锥
      COMPACT_ICE_SPIKE_CAP: 5, // 移动端/1~2 档降载仍保 5 簇立体冰锥
      CRITICAL_ICE_SPIKE_CAP: 4 // v2.18.1：即便 <30 FPS 3 档降载也保 4 簇立体冰锥与火焰/电圈实图（source-over 低开销）
    },

    // v2.24 P1-2：特效透明度分层动态联动（预警线出现或多法阵叠加时自动压低法阵层透明度，保障敌人与预警线一眼可辨）
    VFX_LAYER_OPACITY: {
      TELEGRAPH_ACTIVE_VFX_MULT: 0.56, // 同屏出现冲锋/Boss 预警带时，底层法阵与大招范围晕自动让渡至 56%
      MULTI_ZONE_OVERLAP_MULT: 0.78, // >=2 个持续地面法阵同时在场时柔和抑光，防止 lighter 叠加过曝发白
      FOOT_CIRCLE_TELEGRAPH_MULT: 0.62, // 预警期主角脚底法阵同步减淡，清晰露出受击圈与敌方红线
      ULT_FILL_ALPHA_CAP: 0.50,
      ULT_RAY_ALPHA_CAP: 0.56,
      ULT_ARRAY_ALPHA_CAP: 0.74,
      TELEGRAPH_OUTLINE_DARK: 'rgba(14, 4, 10, 0.88)' // 预警线深色底衬外框，任何亮色法阵上皆高对比清晰
    },

    // v2.2 构筑陷阱防护（防被动堆叠白打 3 分钟）：选卡权重纠偏 + Boss 前输出预警 + 空投武器强化应急宝箱
    BUILD_CHECK: {
      ENABLED: true,
      FIRST_CHECK_ELAPSED: 115, // 约 01:55（Boss 登场前 35 秒）首次检测构筑输出
      SECOND_CHECK_ELAPSED: 140, // 02:20（Boss 10 秒预警）若仍偏弱再补发预警
      MIN_SAFE_TOTAL_WEAPON_LV: 7, // Boss 前安全武器总等级基线
      MIN_SAFE_HIGHEST_WEAPON_LV: 3, // Boss 前至少拥有 1 把 Lv.3+ 主力武器
      MAX_SAFE_BOSS_KILL_SECONDS: 54, // 估算击杀当前关 Boss 耗时超过 54s 判定为输出偏弱
      DEFICIT_WEAPON_WEIGHT_MULT: 3.2, // 武器落后时选卡武器权重倍率
      DEFICIT_MIN_WEAPON_CARDS: 2, // 武器落后时三选一保底至少出现 2 张武器卡
      NORMAL_MIN_WEAPON_CARDS: 1, // 常规三选一保底至少 1 张武器卡（只要还有可升武器），杜绝纯被动连刷陷阱
      EARLY_DEFICIT_ELAPSED: 55, // 55s 起若最高武器仍 < Lv.3 即提前进入武器追赶保护
      FOCUS_MAIN_WEAPON_OWNED_THRESHOLD: 2, // 已有 >=2 把武器且尚未有 Lv.3 主力武器时，下调新武器权重、优先推升主力至 Lv.3+
      FOCUS_MAIN_WEAPON_TARGET_LV: 3,
      OWNED_UPGRADE_PRIORITY_BONUS: 24,
      NEW_WEAPON_DILUTION_PENALTY: 22,
      RESCUE_CHEST_OFFSET_DIST: 108, // 应急武器强化宝箱在主角身侧 108px 处空投
      WARNING_TITLE: '输出预警：主力武器等级偏低！',
      WARNING_SUBTITLE: '已空投【武器强化宝箱】· 速捡并将核心武器冲至 Lv.4~5！',
      WARNING_DURATION: 3.8,
      EST_WEAPON_DPS: {
        orbitSword: [26, 40, 58, 80, 114],
        chainLightning: [24, 38, 54, 76, 108],
        frostNova: [20, 32, 48, 68, 94],
        fireball: [26, 42, 62, 86, 120],
        goldChakram: [25, 40, 58, 82, 115],
        starTalisman: [25, 40, 58, 80, 112],
        jadeLotus: [24, 38, 56, 78, 110]
      }
    },

    // v2.2 轻量留存钩子（每日签到赐福 / 全 10 关三星总览 / 本地战绩榜 / 战报分享图 / 广告频控口径配置）
    RETENTION: {
      MAX_LEADERBOARD_ENTRIES: 5,
      DAILY_CHECKIN_REWARDS: [
        { day: 1, title: '开局赐福 ×1 + 刷新券 ×1', blessingOpens: 1, bonusRerolls: 1, bonusAtkPct: 0, shards: 10 },
        { day: 2, title: '开局赐福 ×1 + 猫神碎片 ×15', blessingOpens: 1, bonusRerolls: 1, bonusAtkPct: 4, shards: 15 },
        { day: 3, title: '开局赐福 ×1 + 额外刷新 ×2', blessingOpens: 1, bonusRerolls: 2, bonusAtkPct: 4, shards: 20 },
        { day: 4, title: '开局赐福 ×1 + 猫神碎片 ×20', blessingOpens: 1, bonusRerolls: 1, bonusAtkPct: 6, shards: 20 },
        { day: 5, title: '开局赐福 ×1 + 额外刷新 ×2', blessingOpens: 1, bonusRerolls: 2, bonusAtkPct: 6, shards: 25 },
        { day: 6, title: '开局赐福 ×1 + 猫神碎片 ×30', blessingOpens: 1, bonusRerolls: 2, bonusAtkPct: 8, shards: 30 },
        { day: 7, title: '七日大礼：赐福 + 刷新 ×2 + 碎片 ×50', blessingOpens: 1, bonusRerolls: 2, bonusAtkPct: 8, shards: 50 }
      ],
      AD_POLICY: {
        MAX_REWARDED_PER_RUN: 2,
        REWARDED_MIN_INTERVAL_SEC: 90,
        INTERSTITIAL_EVERY_N_RUNS: 3,
        INTERSTITIAL_MIN_INTERVAL_SEC: 180,
        NEWBIE_FREE_RUNS: 3
      },
      // v2.25 个人主体纯 IAA 广告框架策略预留（默认全部关闭、严禁接真实 SDK、严禁 Banner、选卡/Boss 战绝不插广告；未接 SDK 时前端零广告文案）
      AD_FRAMEWORK: {
        ENABLED: false,
        SDK_CONNECTED: false,
        FREE_COPY_WHEN_DISABLED: true,
        BANNER_ENABLED: false,
        IN_UPGRADE_MODAL_ALLOWED: false,
        IN_BOSS_FIGHT_ALLOWED: false,
        REWARDED: {
          PLACEMENTS: ['revive', 'chest_reroll', 'result_double'],
          REVIVE_MAX_PER_RUN: 1,
          RESULT_DOUBLE_GOLD_ENABLED: false,
          RESULT_DOUBLE_GOLD_ONLY: true,
          CHEST_REROLL_MAX_PER_RUN: 1,
          MAX_PER_RUN: 2,
          MIN_INTERVAL_SECONDS: 90,
          MAX_PER_10_MIN: 6,
          WINDOW_SECONDS: 600
        },
        INTERSTITIAL: {
          ENABLED: false,
          ONLY_ON_RESULT_TO_LOBBY: true,
          EVERY_N_RUNS: 3,
          MIN_INTERVAL_SECONDS: 180,
          NEWBIE_FREE_RUNS: 3
        }
      },
      POSTER: {
        WIDTH: 540,
        HEIGHT: 720,
        TITLE: '橘猫割草 · 战绩战报',
        TAGLINE: '约 3 分钟一局竖屏割草 · 来挑战你的最高星级！'
      },
      // v2.4 猫神殿 30 星级里程碑永久天赋（按全 10 关累计星级自动激活，给 1★/2★ 玩家明确复刷三星动力）
      STAR_MILESTONES: [
        { stars: 3, id: 'hp_10', title: '橘猫健体', desc: '初始生命 +10', maxHpFlat: 10 },
        { stars: 6, id: 'pickup_15', title: '灵猫磁吸', desc: '经验拾取半径 +15%', pickupPct: 15 },
        { stars: 10, id: 'crit_5', title: '利爪会心', desc: '全局暴击率 +5%', critPct: 5 },
        { stars: 15, id: 'ult_cd_10', title: '蓄威猫吼', desc: '大招冷却 -10%', ultCdPct: 10 },
        { stars: 21, id: 'start_sword_2', title: '剑心觉醒', desc: '开局自带 Lv.2 飞剑', startSwordLv: 2 }
      ],
      // v2.4 每日 3 条轻量挑战任务（跨局自动累计，准备页/结算页一键领奖，纯本地+云快照兼容）
      DAILY_QUESTS: [
        {
          id: 'daily_kills_500',
          title: '今日割草 500 怪',
          metric: 'kills',
          target: 500,
          rewardType: 'blessing',
          rewardAmount: 1,
          rewardLabel: '领免费赐福'
        },
        {
          id: 'daily_power_run',
          title: '单局 Lv.10 或满级武器',
          metric: 'powerRun',
          target: 1,
          rewardType: 'dailyAtk',
          rewardAmount: 6,
          rewardLabel: '领今日攻击+6%'
        },
        {
          id: 'daily_boss_kill',
          title: '今日击败任意 Boss',
          metric: 'bossKills',
          target: 1,
          rewardType: 'reroll_shards',
          rewardAmount: 1,
          shardsAmount: 30,
          rewardLabel: '领刷新券+30碎片'
        }
      ],
      // v2.4 收藏图鉴目录（4 阶猫形态 + 4 把满级觉醒武器 + 7 位关底 Boss，共 15 项）
      CODEX: {
        BOSS_NAMES: ['暗影猫王', '幽影猫王', '猩红影尊', '翠毒魔喵', '霜翼猫皇', '炼狱炎魔猫', '终焉虚空猫神']
      },
      // v2.5 非输出向猫神外观碎片收集里程碑（溢出奖励与精英/Boss战利品统一沉淀到非输出向收藏）
      CAT_SKIN_MILESTONES: [
        { shards: 100, id: 'golden_bell', title: '金铃招财猫外观' },
        { shards: 250, id: 'shadow_cloak', title: '暗影锦衣猫外观' },
        { shards: 500, id: 'astral_cat_god', title: '星界猫神外观' }
      ],
      // v2.8 失败局保底天赋币与生存向天赋里程碑（不叠加攻击力，防破坏裸开局差距 <=20%）
      TALENT_COINS: {
        MIN_PER_RUN: 10,
        SEC_DIVISOR: 6,
        KILLS_DIVISOR: 25,
        VICTORY_BONUS: 30,
        BOSS_DEALT_PCT_MULT: 0.25
      },
      TALENT_MILESTONES: [
        { coins: 80, id: 'soft_paw', title: '软垫猫爪', desc: '受击无敌 +0.08s', invulnBonus: 0.08 },
        { coins: 180, id: 'lucky_pouch', title: '招财猫袋', desc: '经验磁吸半径 +10%', pickupPct: 10 },
        { coins: 320, id: 'vital_fish', title: '元气鱼干', desc: '小鱼干回复 +4 HP', fishHealBonus: 4 },
        { coins: 500, id: 'guard_bell', title: '护主金铃', desc: '初始生命上限 +15', maxHpFlat: 15 },
        { coins: 750, id: 'cat_blessing', title: '猫神眷顾', desc: '宝箱低血回复 +10 HP', chestHealBonus: 10 }
      ]
    },

    // v2.25 武器羁绊共鸣（首共鸣双 Lv.3 即激活；第二共鸣需双 Lv.4 配方凑齐且 Boss 前最后 45s 才解锁，压住首局双共鸣通胀）
    SYNERGIES: {
      ENABLED: true,
      ORDER: ['stormFlame', 'frostBlade', 'bladeChakram', 'starLotus'],
      BANNER_DURATION: 2.8,
      FIRST_MIN_LEVEL: 3,
      SECOND_REQUIRE_PREBOSS: true,
      SECOND_MIN_LEVEL: 5,
      SECOND_UNLOCK_REMAINING_SECONDS: 45, // 倒计时 <= 45s（即 t >= 135s，Boss 登场前 5 秒）且双武器满级才解锁第二共鸣
      stormFlame: {
        id: 'stormFlame',
        name: '雷火共鸣',
        badgeText: '⚡🔥 雷火共鸣',
        weapons: ['chainLightning', 'fireball'],
        minLevel: 3,
        critBonusChance: 0.25,
        blastDamageRatio: 0.38,
        blastRadius: 72,
        accentColor: '#FFB85C',
        desc: '闪电命中灼伤目标暴击率+25%并触发范围电爆！'
      },
      frostBlade: {
        id: 'frostBlade',
        name: '冰剑共鸣',
        badgeText: '❄⚔ 冰剑共鸣',
        weapons: ['orbitSword', 'frostNova'],
        minLevel: 3,
        damageBonusMult: 0.22,
        accentColor: '#8CF4FF',
        desc: '环绕飞剑对减速/冻伤目标伤害+22%！'
      },
      bladeChakram: {
        id: 'bladeChakram',
        name: '金轮剑阵',
        badgeText: '🌀⚔ 金轮剑阵',
        weapons: ['orbitSword', 'goldChakram'],
        minLevel: 3,
        isShopSynergy: true,
        bonusDamageMult: 1.18,
        critBonusChance: 0.08,
        accentColor: '#FFD859',
        desc: '飞剑与斩月金轮伤害+18%且暴击率+8%！'
      },
      starLotus: {
        id: 'starLotus',
        name: '星莲破界',
        badgeText: '✨🪷 星莲破界',
        weapons: ['starTalisman', 'jadeLotus'],
        minLevel: 3,
        isShopSynergy: true,
        bonusDamageMult: 1.18,
        extraVulnBonus: 0.04,
        accentColor: '#6EFFC4',
        desc: '追魂符与青莲阵伤害+18%且蚀魂易伤再+4%！'
      }
    },

    // v2.13 通用货币「喵金币」与横向机制流派商城配置（与免费 4 武器处于同一强度档位，提供差异化玩法与羁绊组合）
    SHOP: {
      GOLD_REWARDS: {
        FIRST_CLEAR_BASE: 160,
        FIRST_CLEAR_PER_STAGE: 20,
        CLEAR_BASE: 95,
        CLEAR_PER_STAGE: 15,
        DEFEAT_MIN: 25,
        DEFEAT_SEC_DIVISOR: 5,
        DEFEAT_KILLS_DIVISOR: 20,
        CHECKIN_BONUS: 50,
        QUEST_BONUS: 45,
        ELITE_KILL_GOLD: 8,
        BOSS_KILL_GOLD: 30,
        RETROACTIVE_GOLD_PER_CLEAR: 120
      },
      SKILLS: [
        {
          key: 'goldChakram',
          name: '斩月金轮',
          tier: '回旋流',
          styleClass: 'is-style-chakram',
          price: 150,
          roleTag: '穿透回旋 · 直线拉扯流派',
          compareNote: '去程贯通 + 顶点旋切 + 折返二次打击，擅长纵向清线与绕圈拉扯',
          awakeningNote: '满级【天轮斩月】：3 枚金轮往返旋切，与飞剑激活【金轮剑阵】',
          accentColor: '#FFD452'
        },
        {
          key: 'starTalisman',
          name: '九霄追魂符',
          tier: '追踪流',
          styleClass: 'is-style-talisman',
          price: 320,
          roleTag: '自动索敌 · 精准破甲流派',
          compareNote: '全自动追踪不挑站位，擅长点杀冲锋怪并在 Lv.3+ 附加破甲易伤',
          awakeningNote: '满级【九霄万符阵】：6 枚星符齐射破甲，与青莲激活【星莲破界】',
          accentColor: '#C58BFF'
        },
        {
          key: 'jadeLotus',
          name: '幽冥青莲阵',
          tier: '阵法流',
          styleClass: 'is-style-lotus',
          price: 550,
          roleTag: '法阵控场 · 延迟绽爆流派',
          compareNote: '在怪群绽放减速毒阵并伴随终结绽爆，适合阵地控场与怪潮压制',
          awakeningNote: '满级【万劫青莲阵】：双莲连绽控场易伤，与星符激活【星莲破界】',
          accentColor: '#56F2B4'
        }
      ],
      ITEMS: [
        {
          id: 'shop_reroll_pack',
          name: '奇遇刷新券 ×2',
          price: 80,
          desc: '局内宝箱/三选一免费刷新次数 +2（永久累计）',
          rerolls: 2,
          accentColor: '#7BE0FF'
        },
        {
          id: 'shop_blessing_scroll',
          name: '开局赐福卷轴',
          price: 120,
          desc: '下局进场免费触发三选一赐福（上限 1 份）',
          blessing: 1,
          accentColor: '#7CF5BD'
        }
      ],
      // v2.19 猫尊皮肤商城配置（纯免费喵币 180/360/600 三档，纯外观零数值，随等级变身切换 4 阶形态 + 专属环绕武器 + 大招特效音效变体）
      SKINS: [
        {
          id: 'default',
          name: '经典橘猫',
          price: 0,
          tierLabel: '初始经典',
          isDefault: true,
          accentColor: '#FFD670',
          auraStyle: 'default',
          auraColor: '#FFCE45',
          auraGlow: 'rgba(255, 206, 72, 0.34)',
          orbitStyle: 'default',
          orbitLabel: '仙侠光剑',
          ultStyle: 'default',
          ultName: '哈气清波',
          ultLabel: '哈气清波 · 金色八芒星清波',
          desc: '原版仙侠橘猫，4 阶形态随等级觉醒，配经典光剑与金色哈气清波',
          previewPath: 'assets/sprites/cat_lv1.png',
          stagePaths: [
            'assets/sprites/cat_lv1.png',
            'assets/sprites/cat_lv5.png',
            'assets/sprites/cat_lv10.png',
            'assets/sprites/cat_lv15.png'
          ],
          tierNames: ['灵猫', '剑侠猫', '霸王猫', '圣尊橘神']
        },
        {
          id: 'skin_shadow_assassin',
          name: '黑猫刺客',
          price: 180,
          tierLabel: '精品 · 180',
          accentColor: '#FF4D5E',
          auraStyle: 'assassin',
          auraColor: '#E63946',
          auraGlow: 'rgba(230, 57, 70, 0.36)',
          orbitStyle: 'kunai',
          orbitLabel: '魔刃飞镖',
          weaponSheetPath: 'assets/sprites/wpn_shadow_assassin.png?v=2.19.2',
          ultStyle: 'assassin',
          ultName: '暗影血月',
          ultLabel: '暗影血月 · 血月冲击波+魔刃飞镖齐射',
          desc: '纯黑短毛配红围巾与背刃；环绕苦无暗红刃光、脚底暗红光环、暗红清波',
          previewPath: 'assets/sprites/skin_shadow_assassin_lv1.png',
          stagePaths: [
            'assets/sprites/skin_shadow_assassin_lv1.png',
            'assets/sprites/skin_shadow_assassin_lv5.png',
            'assets/sprites/skin_shadow_assassin_lv10.png',
            'assets/sprites/skin_shadow_assassin_lv15.png?v=2.19.2'
          ],
          tierNames: ['黑猫刺客', '暗影忍猫', '血月影皇', '幽冥暗尊']
        },
        {
          id: 'skin_cow_chef',
          name: '奶牛猫厨师',
          price: 180,
          tierLabel: '精品 · 180',
          accentColor: '#FFE8B6',
          auraStyle: 'chef',
          auraColor: '#E8F2FF',
          auraGlow: 'rgba(226, 240, 255, 0.34)',
          orbitStyle: 'chef',
          orbitLabel: '火焰锅铲菜刀',
          weaponSheetPath: 'assets/sprites/wpn_cow_chef.png?v=2.19.2',
          ultStyle: 'chef',
          ultName: '御厨沸波',
          ultLabel: '御厨沸波 · 蒸汽白雾+火焰锅铲菜刀齐飞',
          desc: '黑白奶牛纹配厨师帽与围裙；环绕菜刀与平底锅、脚底蒸汽环、蒸汽锅盖清波',
          previewPath: 'assets/sprites/skin_cow_chef_lv1.png',
          stagePaths: [
            'assets/sprites/skin_cow_chef_lv1.png',
            'assets/sprites/skin_cow_chef_lv5.png',
            'assets/sprites/skin_cow_chef_lv10.png',
            'assets/sprites/skin_cow_chef_lv15.png?v=2.19.2'
          ],
          tierNames: ['奶牛猫厨师', '中华小厨猫', '御膳大厨猫', '食神喵大帝']
        },
        {
          id: 'skin_fortune_cat',
          name: '财神橘猫',
          price: 360,
          tierLabel: '典藏 · 360',
          accentColor: '#FFD84D',
          auraStyle: 'fortune',
          auraColor: '#FFD23F',
          auraGlow: 'rgba(255, 210, 63, 0.38)',
          orbitStyle: 'fortune',
          orbitLabel: '金元宝铜钱',
          weaponSheetPath: 'assets/sprites/wpn_fortune_cat.png?v=2.19.2',
          ultStyle: 'fortune',
          ultName: '招财金雨',
          ultLabel: '招财金雨 · 祥云金光圈+元宝铜钱狂潮',
          desc: '橘猫戴财神帽抱金元宝；环绕金元宝与铜钱、脚底金币光环、金币雨清波',
          previewPath: 'assets/sprites/skin_fortune_cat_lv1.png',
          stagePaths: [
            'assets/sprites/skin_fortune_cat_lv1.png',
            'assets/sprites/skin_fortune_cat_lv5.png',
            'assets/sprites/skin_fortune_cat_lv10.png',
            'assets/sprites/skin_fortune_cat_lv15.png?v=2.19.2'
          ],
          tierNames: ['财神橘猫', '招财橘掌柜', '金玉财王猫', '圣尊大财神']
        },
        {
          id: 'skin_astronaut_cat',
          name: '宇航员猫',
          price: 360,
          tierLabel: '典藏 · 360',
          accentColor: '#8ED4FF',
          auraStyle: 'astro',
          auraColor: '#7CC6FF',
          auraGlow: 'rgba(124, 198, 255, 0.36)',
          orbitStyle: 'astro',
          orbitLabel: '星际小卫星',
          weaponSheetPath: 'assets/sprites/wpn_astronaut_cat.png?v=2.19.2',
          ultStyle: 'astro',
          ultName: '星环脉冲',
          ultLabel: '星环脉冲 · 银河星环+星际卫星齐射',
          desc: '橘猫透明头盔配白色宇航服；环绕小卫星与星球、脚底星环光环、星环扩散清波',
          previewPath: 'assets/sprites/skin_astronaut_cat_lv1.png',
          stagePaths: [
            'assets/sprites/skin_astronaut_cat_lv1.png',
            'assets/sprites/skin_astronaut_cat_lv5.png',
            'assets/sprites/skin_astronaut_cat_lv10.png',
            'assets/sprites/skin_astronaut_cat_lv15.png?v=2.19.2'
          ],
          tierNames: ['宇航员猫', '星际探险猫', '星舰指挥猫', '银河星神猫']
        },
        {
          id: 'skin_mecha_cat',
          name: '机甲猫',
          price: 600,
          tierLabel: '传说 · 600',
          accentColor: '#56F4FF',
          auraStyle: 'mecha',
          auraColor: '#3DF5FF',
          auraGlow: 'rgba(61, 245, 255, 0.38)',
          orbitStyle: 'mecha',
          orbitLabel: '浮游激光刃',
          weaponSheetPath: 'assets/sprites/wpn_mecha_cat.png?v=2.19.2',
          ultStyle: 'mecha',
          ultName: '电磁超载',
          ultLabel: '电磁超载 · 六边形电磁阵+浮游激光齐射',
          desc: '银灰机甲外壳配青色发光眼与机械尾；环绕激光刃与浮游炮、电路光环、电磁脉冲',
          previewPath: 'assets/sprites/skin_mecha_cat_lv1.png',
          stagePaths: [
            'assets/sprites/skin_mecha_cat_lv1.png',
            'assets/sprites/skin_mecha_cat_lv5.png',
            'assets/sprites/skin_mecha_cat_lv10.png',
            'assets/sprites/skin_mecha_cat_lv15.png?v=2.19.2'
          ],
          tierNames: ['机甲猫', '脉冲机甲猫', '钛金重装猫', '量子机神猫']
        },
        {
          id: 'skin_taoist_sword',
          name: '道袍剑仙猫',
          price: 600,
          tierLabel: '传说 · 600',
          accentColor: '#72F7D6',
          auraStyle: 'taoist',
          auraColor: '#5EF0CC',
          auraGlow: 'rgba(94, 240, 204, 0.38)',
          orbitStyle: 'taoist',
          orbitLabel: '太极仙剑',
          weaponSheetPath: 'assets/sprites/wpn_taoist_sword.png?v=2.19.2',
          ultStyle: 'taoist',
          ultName: '太极剑阵',
          ultLabel: '太极剑阵 · 阴阳八卦阵+太极仙剑齐发',
          desc: '雪白仙猫青色道袍背小飞剑；环绕青白小飞剑、脚底太极光环、太极剑气清波',
          previewPath: 'assets/sprites/skin_taoist_sword_lv1.png',
          stagePaths: [
            'assets/sprites/skin_taoist_sword_lv1.png',
            'assets/sprites/skin_taoist_sword_lv5.png',
            'assets/sprites/skin_taoist_sword_lv10.png',
            'assets/sprites/skin_taoist_sword_lv15.png?v=2.19.2'
          ],
          stageDrawSizes: [80, 78, 98, 106],
          tierNames: ['道袍剑仙猫', '青袍剑道猫', '太极剑尊猫', '九霄剑圣猫']
        }
      ]
    },

    // v2.5.1 局内连杀爽感里程碑（纯正反馈横幅 + 星芒粒子，不影响数值平衡）
    KILL_MILESTONES: [
      { kills: 150, title: '🔥 150 连斩！', sub: '橘猫热身完毕，割草渐入佳境！' },
      { kills: 400, title: '⚡ 400 连斩！', sub: '横扫千军，全屏清场爽感拉满！' },
      { kills: 800, title: '👑 800 斩狂潮！', sub: '割草大师降临，战意沸腾！' },
      { kills: 1200, title: '🌟 1200 斩无双！', sub: '终极橘猫战神无人可挡！' }
    ],

    // v2.5 局内三幕式精英突袭节点（60s / 110s，强化精英击破战利品与 4 秒狩猎振奋爽点）
    ELITE_WAVES: {
      ENABLED: true,
      BANNER_DURATION: 2.4,
      FISH_DROP_HP_THRESHOLD: 0.55,
      KILL_REWARD: {
        BURST_GOLD_GEM_COUNT: 3, // 精英阵亡环爆 3 颗高值金晶（磁吸直飞）
        FRENZY_BUFF_DURATION: 4.0, // 击杀精英获得 4 秒「狩猎振奋」爽感加速
        FRENZY_MOVE_BONUS: 0.14,
        FRENZY_ATK_SPEED_BONUS: 0.15,
        SHARDS_PER_ELITE: 5, // 非输出向猫神外观碎片奖励
        BONUS_CHEST_ON_ELITE: true, // 精英阵亡且场上未达上限时掉 1 个黄金奇遇宝箱（单局精英掉箱上限 1 个，单局总弹窗稳控 7~9 次）
        MAX_ELITE_CHESTS_PER_RUN: 1,
        KILL_BANNER_TITLE: '👑 精英领主击破！',
        KILL_BANNER_SUB: '金晶爆发 + 奇遇宝箱 + 4秒狩猎振奋（+5 猫神碎片）'
      },
      WAVES: [
        {
          id: 1,
          triggerTime: 60,
          title: '精英突袭 · 第一波！',
          subtitle: '击败金色精英领主必掉高价值金晶与续航补给',
          eliteCount: 1,
          escortChargers: 2,
          hpMult: 1.55,
          speedMult: 1.08,
          dmgMult: 1.10,
          expValue: 18
        },
        {
          id: 2,
          triggerTime: 112,
          title: '决战前哨 · 狂暴精英！',
          subtitle: '【狂暴词缀】移速提升！击败必掉金晶与续航补给！',
          affix: 'frenzy',
          eliteCount: 1,
          escortChargers: 3,
          hpMult: 1.55,
          speedMult: 1.10,
          dmgMult: 1.06,
          expValue: 24
        },
        {
          id: 3,
          triggerTime: 128,
          title: '决战前夜 · 裂隙领主！',
          subtitle: 'Boss 降临前最后精英攻坚！击破必掉金晶与奇遇宝箱！',
          affix: 'iron',
          eliteCount: 1,
          escortChargers: 3,
          hpMult: 1.58,
          speedMult: 1.08,
          dmgMult: 1.06,
          expValue: 26
        }
      ],
      BOSS_ESCORT_ELITE: {
        ENABLED: true,
        TRIGGER_TIME: 146,
        MIN_BOSS_HP_RATIO: 0.45,
        HP_MULT: 1.28,
        EXP_VALUE: 22,
        TITLE: '精英先锋驰援 Boss！',
        SUBTITLE: '击破外围精英领主可爆金晶与续航小鱼干！'
      },
      MID_WAVE_SUPPLY_TIME: 96, // 96s 压平 90~110s 承伤尖峰
      MID_WAVE_SUPPLY_HP_THRESHOLD: 0.72,
      MID_WAVE_SUPPLY_SHIELD_SECONDS: 1.5,
      LATE_MID_SUPPLY_TIME: 122, // v2.14：110~140s 分段兜底补给，杜绝 87%->27% 血量悬崖
      LATE_MID_SUPPLY_HP_THRESHOLD: 0.62,
      LATE_MID_SUPPLY_SHIELD_SECONDS: 1.4,
      // v2.16 P0：第 6~8 关 Boss 前固定回复点（80s / 110s / 134s 必刷坦克小鱼干，确保真机复活后稳见 Boss）
      HIGH_STAGE_FIXED_SUPPLIES: {
        ENABLED: true,
        START_STAGE: 6,
        HP_THRESHOLD: 0.80,
        FISH_COUNT: 2,
        FISH_HEAL_AMOUNT: 26,
        SHIELD_SECONDS: 1.4,
        TIMES: [80, 110, 134]
      }
    },

    // 一次性新手引导配置（localStorage 持久化，顶部偏下 <=48px 小横条；大招提示气泡 8s 自动淡出销毁）
    ONBOARDING: {
      STORAGE_KEY: 'orange_cat_survivor_onboarding_v15',
      MOVE_TIP_DURATION: 4.0,
      MOVE_TIP_TEXT: '拖动屏幕移动 · 最后 40 秒迎战暗影猫王，击杀通关',
      ULT_READY_TIP_DURATION: 8.0, // 首次大招就绪弹出气泡后 8 秒自动淡出并永久关闭
      ULT_READY_TIP_TEXT: '点此释放大招 · 范围清怪击退 + 1.85 秒无敌！',
      LASER_SWEEP_TIP_TEXT: '边走位边扫射，推开周围怪群！'
    },

    // 空间哈希网格配置
    GRID: {
      CELL_SIZE: 72, // 与地砖尺度一致，适配怪群体型与索敌半径
      TABLE_SIZE: 1024, // 必须为 2 的幂，用于快速位掩码哈希
      QUERY_BUFFER_CAPACITY: 256,
      HASH_PRIME_X: 73856093,
      HASH_PRIME_Y: 19349663
    },

    // 第 1 层：深青黑暗雾仙侠竞技场网格地砖背景配置（压暗网格透明度约 30%，衬托 lighter 霓虹光效）
    ARENA: {
      BG_COLOR: '#090E14',
      MIST_CENTER_COLOR: 'rgba(18, 42, 54, 0.24)',
      MIST_MID_COLOR: 'rgba(10, 22, 32, 0.08)',
      TILE_SIZE: 72,
      MAJOR_GRID_EVERY: 4,
      TILE_ALT_COLOR: 'rgba(130, 210, 235, 0.012)',
      GRID_LINE_COLOR: 'rgba(102, 162, 198, 0.068)',
      GRID_LINE_WIDTH: 1,
      MAJOR_GRID_LINE_COLOR: 'rgba(128, 192, 228, 0.138)',
      MAJOR_GRID_LINE_WIDTH: 1.4,
      INTERSECTION_DOT_RADIUS: 1.8,
      INTERSECTION_DOT_COLOR: 'rgba(148, 212, 242, 0.18)',
      ORIGIN_RING_RADIUS: 108,
      ORIGIN_RING_INNER_RADIUS: 64,
      ORIGIN_CROSS_SIZE: 16,
      ORIGIN_COLOR: 'rgba(255, 214, 130, 0.10)',
      ORIGIN_LINE_WIDTH: 1.8,
      VIGNETTE_INNER_RATIO: 0.60,
      VIGNETTE_OUTER_RATIO: 1.00,
      VIGNETTE_EDGE_COLOR: 'rgba(5, 10, 18, 0.16)',
      MAP_TILE_SIZE: 256,
      MAP_TILE_ALPHA: 1.0,
      MAP_TILE_BLEED_PADDING: 32,
      // v2.23 P2 场景提亮与世界地标层次：去压黑幕布改为柔光抬亮 + 雕纹石阵/微光火盆地标/氛围光尘（零新增包体、零 shadowBlur）
      GROUND_CONTRAST: {
        MODE: 'warm_ambient_lift', // 柔光提亮替代暗幕，彻底改善真机强光下场景发暗发空
        VEIL_COLOR: 'rgba(42, 54, 78, 0.15)',
        POISON_LIFT_COLOR: 'rgba(34, 68, 62, 0.16)',
        CRIMSON_LIFT_COLOR: 'rgba(66, 42, 54, 0.18)',
        FROST_LIFT_COLOR: 'rgba(42, 66, 92, 0.16)',
        VOID_LIFT_COLOR: 'rgba(52, 46, 84, 0.17)',
        FURNACE_STAGES: [7, 8], // 熔岩/炼狱熔炉暗黑地板暖灰提亮降噪，避免黑怪融地
        FURNACE_LIFT_COLOR: 'rgba(72, 54, 58, 0.24)',
        FURNACE_GRID_COLOR: 'rgba(255, 186, 128, 0.085)',
        SUBTLE_GRID_COLOR: 'rgba(182, 218, 248, 0.065)',
        SUBTLE_GRID_STEP: 96,
        DECOR_PATCHES: {
          ENABLED: true,
          CELL_SIZE: 248,
          PATCH_ALPHA: 0.165,
          SPOT_ALPHA: 0.185,
          LANDMARK_ALPHA: 0.27,
          BRAZIER_GLOW_ALPHA: 0.23,
          PILLAR_ALPHA: 0.24,
          AMBIENT_MOTE_COUNT: 12,
          AMBIENT_MOTE_ALPHA: 0.38
        },
        // v2.26 全 10 关程序化场景地图装饰与离屏图章缓存配置（严格 Layer 1，零新增位图、零 shadowBlur、3 档性能密度降载）
        STAGE_DECOR: {
          ENABLED: true,
          CELL_SIZE: 212,
          SPAWN_CLEAR_RADIUS: 96,
          GROUND_DECAL_ALPHA: 0.60,
          PROP_ALPHA: 0.80,
          TELEGRAPH_DIM_MULT: 0.80,
          BOSS_DIM_MULT: 0.88,
          GROUND_CHANCE_MOD: 6, // 6/10 格子绘制地面纹理贴花
          PRIMARY_CHANCE_MOD: 8, // 8/10 格子绘制 1 件主题装饰（石/草/树/残骸/灯笼/旗帜）
          SECONDARY_CHANCE_MOD: 5, // 5/10 格子补充 1 件小型陪衬（仅 60fps 0 档启用）
          LIVE_ACCENT_FREQ: 2.6,
          BANNER_SWAY_PX: 4.5,
          LANTERN_HALO_ALPHA: 0.22,
          PERF_TIERS: [
            { keepRatio: 1.00, groundDecals: true, secondary: true, liveAccents: true, ambientMotes: true },
            { keepRatio: 0.68, groundDecals: true, secondary: false, liveAccents: false, ambientMotes: false },
            { keepRatio: 0.42, groundDecals: false, secondary: false, liveAccents: false, ambientMotes: false },
            { keepRatio: 0.20, groundDecals: false, secondary: false, liveAccents: false, ambientMotes: false }
          ]
        }
      }
    },

    // 第 5 层：主角（Q 版橘猫）基础属性、受击反馈与矢量绘制配置
    PLAYER: {
      START_X: 0,
      START_Y: 0,
      MOVE_SPEED: 220, // 基础移速（逻辑像素/秒）
      RADIUS: 22,
      MAX_HP: 100,
      PICKUP_RADIUS: 178, // v2.23 P0-3：经验豆基础磁吸半径增至 178，降低走位风筝漏豆敏感度
      // 受击闪红与无敌帧参数
      HURT_RADIUS_MARGIN: 3, // 略微宽容的受击判定缓冲，提升走位手感
      INVULN_DURATION: 1.20, // 普通怪受击无敌帧 1.20s
      BOSS_HIT_INVULN_DURATION: 1.55, // v2.23 P0-2：Boss 受击无敌帧 1.55s，防止冲锋+弹幕连段瞬秒
      MAX_SINGLE_HIT_HP_RATIO: 0.16, // 普通怪单次接触伤害上限 16% 最大生命
      MAX_BOSS_FIGHT_MOB_HIT_HP_RATIO: 0.12, // v2.23 P0-2：Boss 战期间小怪接触伤害封顶 12%，杜绝杂兵单次伤害高于 Boss
      MAX_BOSS_HIT_HP_RATIO: 0.18, // v2.25 P0-3：Boss 接触/冲锋/环爆单次伤害封顶 18%（未躲红圈/红线有真实威慑，随机躺赢不再稳三星）
      MAX_BOSS_PROJECTILE_HP_RATIO: 0.13, // v2.25 P0-3：Boss 远程暗影弹幕单发上限 13% 最大生命
      HIT_FLASH_DURATION: 0.18, // 短暂闪红时长（秒）
      INVULN_BLINK_FREQ: 34, // 无敌帧闪烁频率
      INVULN_MIN_ALPHA: 0.46,
      HURT_SHAKE_AMP: 3.5,
      HURT_RING_COLOR: 'rgba(255, 72, 92, 0.88)',
      HIT_TINT_COLOR: 'rgba(255, 58, 76, 0.52)',
      // 脚底简洁血条
      HP_BAR: {
        WIDTH: 46,
        HEIGHT: 5,
        OFFSET_Y: 36,
        BG_COLOR: 'rgba(8, 11, 20, 0.78)',
        BORDER_COLOR: 'rgba(255, 245, 210, 0.35)',
        HIGH_COLOR: '#5CE68A',
        MID_COLOR: '#FFCA4B',
        LOW_COLOR: '#FF5768',
        MID_THRESHOLD: 0.55,
        LOW_THRESHOLD: 0.28
      },
      VISUAL: {
        SCALE: 1.0,
        // 走路晃动与待机呼吸参数
        WALK_FREQ: 13.5,
        WALK_BOB_Y: 3.8,
        WALK_WOBBLE_RAD: 0.115,
        WALK_SQUASH_AMP: 0.055,
        MOVE_BLEND_SPEED: 12,
        IDLE_BREATHE_FREQ: 3.2,
        IDLE_BREATHE_AMP: 0.028,
        TAIL_IDLE_FREQ: 4.0,
        TAIL_WALK_FREQ: 10.5,
        TAIL_IDLE_AMP: 0.16,
        TAIL_WALK_AMP: 0.34,
        LOOK_OFFSET_X: 3.2,
        LOOK_OFFSET_Y: 2.2,
        LOOK_SMOOTH_SPEED: 14,
        FACING_DEADZONE: 0.08,

        // 脚底半透明高亮光圈与接触阴影
        HALO_OFFSET_Y: 20,
        HALO_RADIUS_X: 33,
        HALO_RADIUS_Y: 17,
        HALO_PULSE_FREQ: 3.6,
        HALO_PULSE_AMP: 0.065,
        HALO_INNER_COLOR: 'rgba(255, 236, 165, 0.42)',
        HALO_MID_COLOR: 'rgba(255, 206, 92, 0.16)',
        HALO_OUTER_COLOR: 'rgba(255, 190, 70, 0)',
        HALO_RING_COLOR: 'rgba(255, 245, 195, 0.78)',
        HALO_RING_WIDTH: 2,
        SHADOW_OFFSET_Y: 19,
        SHADOW_RADIUS_X: 18,
        SHADOW_RADIUS_Y: 8.5,
        SHADOW_COLOR: 'rgba(6, 8, 16, 0.48)',

        // 身体外圈高对比度白色/浅金色描边
        OUTLINE_COLOR: '#FFF7DA',
        OUTLINE_HURT_COLOR: '#FF6B7B',
        OUTLINE_WIDTH: 4.5,
        OUTLINE_GLOW_COLOR: 'rgba(255, 238, 175, 0.48)',
        OUTLINE_GLOW_BLUR: 10,

        // 橘猫配色
        FUR_PRIMARY: '#F49833',
        FUR_HIGHLIGHT: '#FFBE68',
        FUR_SHADOW: '#DE7C1E',
        FUR_CREAM: '#FFF2D6',
        STRIPE_COLOR: '#C55B14',
        EAR_INNER_COLOR: '#FFA4A0',
        INNER_STROKE: '#4D260C',
        INNER_STROKE_WIDTH: 1.8,
        EYE_COLOR: '#24140D',
        EYE_SHINE_COLOR: '#FFFFFF',
        NOSE_COLOR: '#F26B7E',
        CHEEK_COLOR: 'rgba(255, 118, 128, 0.44)',
        WHISKER_COLOR: 'rgba(77, 38, 12, 0.72)',

        // Q 版橘猫各部位几何尺寸（相对主角中心）
        BODY_OFFSET_Y: 8,
        BODY_RX: 15,
        BODY_RY: 12.5,
        BELLY_OFFSET_Y: 11,
        BELLY_RX: 9.2,
        BELLY_RY: 7.5,
        HEAD_OFFSET_Y: -9,
        HEAD_RX: 19.5,
        HEAD_RY: 16.5,
        MUZZLE_OFFSET_Y: -3.2,
        MUZZLE_RX: 9.5,
        MUZZLE_RY: 5.8,
        EAR_OUTER_X: 16.5,
        EAR_INNER_X: 4.5,
        EAR_BASE_Y: -18,
        EAR_TIP_X: 14.5,
        EAR_TIP_Y: -32,
        PAW_OFFSET_X: 8.2,
        PAW_BASE_Y: 18.5,
        PAW_SWING_Y: 3.0,
        PAW_RX: 4.8,
        PAW_RY: 3.6,
        TAIL_BASE_X: -12,
        TAIL_BASE_Y: 11,
        TAIL_LENGTH: 16,
        TAIL_WIDTH: 6.2,
        EYE_OFFSET_X: 7.2,
        EYE_OFFSET_Y: -8.5,
        EYE_RADIUS: 3.1,
        EYE_SHINE_RADIUS: 1.15,
        CHEEK_OFFSET_X: 11.8,
        CHEEK_OFFSET_Y: -4.2,
        CHEEK_RX: 3.4,
        CHEEK_RY: 2.1,
        NOSE_OFFSET_Y: -5.4,
        NOSE_SIZE: 2.4,
        MOUTH_OFFSET_Y: -3.2,
        MOUTH_WIDTH: 3.4,
        WHISKER_START_X: 13.5,
        WHISKER_LEN: 7.5,
        WHISKER_Y_TOP: -5.2,
        WHISKER_Y_BOT: -2.2
      },

      // 真实 PNG 立绘程序化动画与 4 阶脚底光圈/法阵配置（受击半径始终锁死 PLAYER.RADIUS）
      SPRITE_ANIM: {
        FOOT_ANCHOR_OFFSET_Y: 20, // 脚底中心锚点相对碰撞圆心的 Y 偏移
        MAX_TILT_RAD: 0.085, // 跑动轻微摇摆倾角
        LEAN_SKEW_MAX: 0.11, // 水平移动前倾错切（skew）最大幅度
        LEAN_SMOOTH_SPEED: 14, // 前倾平滑过渡速度
        SQUASH_AMP: 0.092, // 起跳微拉伸、落地微压扁（Squash & Stretch）幅度
        BREATHE_FREQ: 3.1, // 待机柔和呼吸频率
        BREATHE_AMP: 0.032, // 待机呼吸幅度
        WALK_HOP_Y: 7.5, // 明快的弹跳起伏高度（hop = |sin(walkPhase)|）
        SKIN_WALK_HOP_MULT: 1.38, // v2.19 皮肤帧间腿幅偏小，用更灵动的上下浮动与摇摆补足动感（不改受击半径 22）
        SKIN_WALK_TILT_MULT: 1.45,
        SKIN_WALK_SQUASH_MULT: 1.28,
        // v2.21 二阶弹簧惯性物理与骨骼分段变形全局参数（纯外观程序化动态，零新位图、锁死脚底基线与 22px 受击盒）
        RIG_PHYSICS: {
          VEL_LAG_STIFFNESS: 52,
          VEL_LAG_DAMPING: 9.4,
          VEL_LAG_MAX: 1.05,
          TURN_WHIP_IMPULSE: 1.35,
          TURN_WHIP_STIFFNESS: 64,
          TURN_WHIP_DAMPING: 7.2,
          TURN_WHIP_MAX: 1.6,
          BREATH_FREQ: 3.3,
          CLOTH_WAVE_IDLE_FREQ: 4.4,
          CLOTH_WAVE_MOVE_FREQ: 11.8,
          WING_FLAP_IDLE_FREQ: 5.5,
          WING_FLAP_MOVE_FREQ: 9.2,
          HALO_BOB_FREQ: 3.1,
          HOVER_BOB_AMP: 4.4,
          HOVER_BANK_MAX: 0.105
        },
        // v2.21 全 7 款皮肤 × 4 阶（28 形态）骨骼分区、onload 静布清除掩码、程序化替换布料与能量点缀配置
        HERO_RIG_PROFILES: {
          default: [
            // Lv.1 灵猫
            {
              legSplitY: 0.72, headSplitY: 0.44, strideShearAmp: 0.11, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.055, headNodAmp: 0.055, headSquashAmp: 0.032,
              sideRibbons: { leftX1: 0.34, rightX0: 1.0, y0: 0.50, y1: 0.80, waveAmpX: 2.2, waveAmpY: 2.4, tiltAmp: 0.11 }
            },
            // Lv.5 剑侠猫（onload 清除静态红头带飘尾 -> 程序化双飘带无缝替换，零双头巾重影）
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.11, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.06, headNodAmp: 0.058, headSquashAmp: 0.030,
              clothMasks: [{ x0: 0.02, y0: 0.16, x1: 0.43, y1: 0.48, mode: 'red', fallbackRect: [0.02, 0.17, 0.36, 0.44] }],
              clothReplacements: [
                { type: 'ribbon', anchorX: 0.42, anchorY: 0.28, len: 0.38, width: 0.062, phaseOff: 0.0, droop: 0.05, fill: '#E63946', hi: '#FF7D88', stroke: '#4A0D10', rim: '#FFF6CE' },
                { type: 'ribbon', anchorX: 0.41, anchorY: 0.32, len: 0.31, width: 0.052, phaseOff: 1.35, droop: 0.10, fill: '#C82232', hi: '#FF6674', stroke: '#4A0D10', rim: '#FFF6CE' }
              ]
            },
            // Lv.10 霸王猫（onload 清除静态红披风外翼 -> 程序化自然垂坠波浪红金披风无缝替换，零双披风重影）
            {
              legSplitY: 0.72, headSplitY: 0.38, strideShearAmp: 0.095, torsoBreathAmp: 0.038, torsoClothSwayAmp: 0.07, headNodAmp: 0.05, headSquashAmp: 0.024,
              clothMasks: [{ x0: 0.01, y0: 0.34, x1: 0.35, y1: 0.72, mode: 'red', fallbackRect: [0.01, 0.35, 0.32, 0.58] }],
              clothReplacements: [
                { type: 'cape', anchorX: 0.43, anchorY: 0.39, len: 0.34, height: 0.31, drape: 0.34, fill: '#CE2434', inner: '#8C1220', trim: '#FFD866', stroke: '#420A10', rim: '#FFF6CE' }
              ]
            },
            // Lv.15 圣尊橘神（独立浮空光环 + 60FPS 双金翼肩关节扇动 + 悬空腿后曳）
            {
              isHover: true, legSplitY: 0.68, headSplitY: 0.42, legTrailAmp: 0.18, torsoBreathAmp: 0.034, torsoClothSwayAmp: 0.048, headNodAmp: 0.042, headSquashAmp: 0.022,
              haloZone: { x0: 0.44, x1: 0.70, y1: 0.19, bobAmp: 3.2, tiltAmp: 0.08 },
              wings: { leftX1: 0.44, rightX0: 0.70, y0: 0.06, y1: 0.56, flapAmp: 0.16, scaleAmp: 0.08 }
            }
          ],
          skin_shadow_assassin: [
            // Lv.1 黑猫刺客（onload 清除静态红围巾尾 -> 动态飘扬红围巾替换）
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.125, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.065, headNodAmp: 0.058, headSquashAmp: 0.028,
              clothMasks: [{ x0: 0.03, y0: 0.44, x1: 0.33, y1: 0.59, mode: 'red', fallbackRect: [0.03, 0.47, 0.27, 0.58] }],
              clothReplacements: [
                { type: 'ribbon', anchorX: 0.34, anchorY: 0.51, len: 0.34, width: 0.068, phaseOff: 0.2, droop: 0.04, fill: '#D92638', hi: '#FF6B7A', stroke: '#2B060B', rim: '#FFF6CE' }
              ]
            },
            // Lv.5 暗影忍猫（onload 清除静态红头带尾 + 红围巾尾 -> 双头带+围巾动态替换）
            {
              legSplitY: 0.72, headSplitY: 0.45, strideShearAmp: 0.125, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.070, headNodAmp: 0.060, headSquashAmp: 0.028,
              clothMasks: [
                { x0: 0.04, y0: 0.15, x1: 0.40, y1: 0.38, mode: 'red', fallbackRect: [0.04, 0.16, 0.34, 0.36] },
                { x0: 0.03, y0: 0.43, x1: 0.36, y1: 0.65, mode: 'red', fallbackRect: [0.03, 0.46, 0.30, 0.63] }
              ],
              clothReplacements: [
                { type: 'ribbon', anchorX: 0.40, anchorY: 0.24, len: 0.34, width: 0.056, phaseOff: 0.0, droop: 0.04, fill: '#E0283C', hi: '#FF7080', stroke: '#2B060B', rim: '#FFF6CE' },
                { type: 'ribbon', anchorX: 0.39, anchorY: 0.28, len: 0.27, width: 0.046, phaseOff: 1.4, droop: 0.09, fill: '#B61A2C', hi: '#F05264', stroke: '#2B060B', rim: '#FFF6CE' },
                { type: 'ribbon', anchorX: 0.36, anchorY: 0.52, len: 0.34, width: 0.066, phaseOff: 0.7, droop: 0.06, fill: '#D42236', hi: '#FF6678', stroke: '#2B060B', rim: '#FFF6CE' }
              ]
            },
            // Lv.10 血月影皇（onload 清除静态暗红披风 -> 自然垂坠波浪暗红刺客披风替换）
            {
              legSplitY: 0.72, headSplitY: 0.44, strideShearAmp: 0.125, torsoBreathAmp: 0.038, torsoClothSwayAmp: 0.072, headNodAmp: 0.056, headSquashAmp: 0.026,
              clothMasks: [{ x0: 0.02, y0: 0.43, x1: 0.36, y1: 0.70, mode: 'red', fallbackRect: [0.02, 0.46, 0.31, 0.69] }],
              clothReplacements: [
                { type: 'cape', anchorX: 0.43, anchorY: 0.45, len: 0.33, height: 0.28, drape: 0.34, fill: '#B01B2E', inner: '#680D1B', trim: '#FF5468', stroke: '#24050A', rim: '#FFF6CE' }
              ]
            },
            // Lv.15 幽冥暗尊（60FPS 恶魔蝠翼肩关节大扇动 + 悬空腿后曳 + 幽冥赤芒）
            {
              isHover: true, legSplitY: 0.68, headSplitY: 0.44, legTrailAmp: 0.20, torsoBreathAmp: 0.038, torsoClothSwayAmp: 0.055, headNodAmp: 0.045, headSquashAmp: 0.024,
              wings: { leftX1: 0.42, rightX0: 0.64, y0: 0.10, y1: 0.60, flapAmp: 0.18, scaleAmp: 0.09 },
              energyFX: { type: 'shadow_wisps', color: 'rgba(255, 72, 96, 0.55)', core: '#FFD2D8' }
            }
          ],
          skin_cow_chef: [
            // Lv.1 奶牛猫厨师（高厨师帽软体弹跳 + 围裙摆动 + 柔和蒸汽）
            {
              legSplitY: 0.72, headSplitY: 0.48, strideShearAmp: 0.125, torsoBreathAmp: 0.040, torsoClothSwayAmp: 0.072, headNodAmp: 0.072, headSquashAmp: 0.068,
              energyFX: { type: 'steam', color: 'rgba(244, 250, 255, 0.56)' }
            },
            // Lv.5 中华小厨猫
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.125, torsoBreathAmp: 0.040, torsoClothSwayAmp: 0.076, headNodAmp: 0.072, headSquashAmp: 0.068,
              energyFX: { type: 'steam', color: 'rgba(244, 250, 255, 0.60)' }
            },
            // Lv.10 御膳大厨猫（袍摆左右微动 + 高厨师帽弹跳 + 蒸汽）
            {
              legSplitY: 0.72, headSplitY: 0.45, strideShearAmp: 0.125, torsoBreathAmp: 0.042, torsoClothSwayAmp: 0.082, headNodAmp: 0.068, headSquashAmp: 0.065,
              energyFX: { type: 'steam', color: 'rgba(255, 246, 224, 0.62)' }
            },
            // Lv.15 食神喵大帝（厨师高帽软体弹跳 + 60FPS 烈焰火翼脉动，严避菜刀/锅铲手臂区 + 升腾火星 + 悬空滑翔）
            {
              isHover: true, legSplitY: 0.68, headSplitY: 0.42, legTrailAmp: 0.18, torsoBreathAmp: 0.038, torsoClothSwayAmp: 0.058, headNodAmp: 0.054, headSquashAmp: 0.056,
              wings: { leftX1: 0.36, rightX0: 0.64, y0: 0.16, y1: 0.44, flapAmp: 0.12, scaleAmp: 0.09 },
              energyFX: { type: 'flame_embers', color: 'rgba(255, 148, 42, 0.74)', core: '#FFF0A6' }
            }
          ],
          skin_fortune_cat: [
            // Lv.1 财神橘猫（帽翅弹簧微颤 + 丰满弹跳步态）
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.125, torsoBreathAmp: 0.042, torsoClothSwayAmp: 0.068, headNodAmp: 0.070, headSquashAmp: 0.055
            },
            // Lv.5 招财橘掌柜（宽袖大袍波浪摆动 + 帽翅微颤）
            {
              legSplitY: 0.72, headSplitY: 0.45, strideShearAmp: 0.120, torsoBreathAmp: 0.042, torsoClothSwayAmp: 0.082, headNodAmp: 0.068, headSquashAmp: 0.054
            },
            // Lv.10 金玉财王猫（原图贴身红金披风原位分区波浪变形，零双披风重影 + 帽翅回弹）
            {
              legSplitY: 0.72, headSplitY: 0.44, strideShearAmp: 0.125, torsoBreathAmp: 0.042, torsoClothSwayAmp: 0.085, headNodAmp: 0.068, headSquashAmp: 0.052,
              sideRibbons: { leftX1: 0.42, rightX0: 1.0, y0: 0.54, y1: 0.88, waveAmpX: 4.2, waveAmpY: 3.0, tiltAmp: 0.13 }
            },
            // Lv.15 圣尊大财神（原图环绕金绸双仙带原位 S 波起伏 + 顶部金光轮独立浮摇，零双飘带/双光轮重影）
            {
              isHover: true, legSplitY: 0.69, headSplitY: 0.42, legTrailAmp: 0.18, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.054, headNodAmp: 0.045, headSquashAmp: 0.034,
              haloZone: { x0: 0.27, x1: 0.71, y1: 0.20, bobAmp: 3.0, tiltAmp: 0.075 },
              sideRibbons: { leftX1: 0.34, rightX0: 0.67, y0: 0.20, y1: 0.74, waveAmpX: 2.6, waveAmpY: 3.2, tiltAmp: 0.085 }
            }
          ],
          skin_astronaut_cat: [
            // Lv.1 宇航员猫（低重力轻盈步态 + 头盔前倾稳定）
            {
              legSplitY: 0.72, headSplitY: 0.47, strideShearAmp: 0.115, torsoBreathAmp: 0.032, torsoClothSwayAmp: 0.052, headNodAmp: 0.052, headSquashAmp: 0.025
            },
            // Lv.5 星际探险猫（速度感应蓝色喷气背包尾焰）
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.115, torsoBreathAmp: 0.032, torsoClothSwayAmp: 0.055, headNodAmp: 0.052, headSquashAmp: 0.024,
              energyFX: { type: 'jetpack', anchorX: 0.26, anchorY: 0.66, color: 'rgba(84, 198, 255, 0.76)', core: '#ECFAFF' }
            },
            // Lv.10 星舰指挥猫（原图左上小卫星分区独立绕浮 + 喷气尾焰，零双卫星重影）
            {
              legSplitY: 0.72, headSplitY: 0.48, strideShearAmp: 0.115, torsoBreathAmp: 0.032, torsoClothSwayAmp: 0.056, headNodAmp: 0.050, headSquashAmp: 0.024,
              sideRibbons: { leftX1: 0.35, rightX0: 1.0, y0: 0.31, y1: 0.48, waveAmpX: 2.6, waveAmpY: 4.0, tiltAmp: 0.14 },
              energyFX: { type: 'jetpack', anchorX: 0.24, anchorY: 0.66, color: 'rgba(92, 214, 255, 0.80)', core: '#F0FBFF' }
            },
            // Lv.15 银河星神猫（onload 清除静态星空披风 -> 自然垂坠星空斗篷替换 + 60FPS 星翼扇动 + 行星光环独立浮动）
            {
              isHover: true, legSplitY: 0.68, headSplitY: 0.44, legTrailAmp: 0.20, torsoBreathAmp: 0.032, torsoClothSwayAmp: 0.052, headNodAmp: 0.044, headSquashAmp: 0.022,
              haloZone: { x0: 0.33, x1: 0.75, y1: 0.18, bobAmp: 3.2, tiltAmp: 0.095 },
              wings: { leftX1: 0.40, rightX0: 0.66, y0: 0.18, y1: 0.56, flapAmp: 0.16, scaleAmp: 0.085 },
              clothMasks: [{ x0: 0.11, y0: 0.54, x1: 0.38, y1: 0.82, mode: 'indigo', fallbackRect: [0.12, 0.55, 0.35, 0.81] }],
              clothReplacements: [
                { type: 'cape', anchorX: 0.45, anchorY: 0.49, len: 0.27, height: 0.33, drape: 0.52, fill: '#2B357A', inner: '#181F4E', trim: '#FFE394', stroke: '#121738', rim: '#FFF6CE', starry: true }
              ]
            }
          ],
          skin_mecha_cat: [
            // Lv.1 机甲猫（机械步态减震 + 摆动尾巴分区微弹）
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.118, torsoBreathAmp: 0.028, torsoClothSwayAmp: 0.048, headNodAmp: 0.048, headSquashAmp: 0.020,
              sideRibbons: { leftX1: 0.33, rightX0: 1.0, y0: 0.60, y1: 0.84, waveAmpX: 2.2, waveAmpY: 2.8, tiltAmp: 0.12 }
            },
            // Lv.5 脉冲机甲猫（速度感应肩/背推进青焰 + 机械尾摆动）
            {
              legSplitY: 0.72, headSplitY: 0.45, strideShearAmp: 0.118, torsoBreathAmp: 0.028, torsoClothSwayAmp: 0.052, headNodAmp: 0.048, headSquashAmp: 0.020,
              energyFX: { type: 'thruster', anchorX: 0.25, anchorY: 0.54, color: 'rgba(68, 242, 255, 0.82)', core: '#ECFFFF' }
            },
            // Lv.10 钛金重装猫（60FPS 背部青色能量翼刃独立开合呼吸 + 推进青焰）
            {
              legSplitY: 0.72, headSplitY: 0.44, strideShearAmp: 0.115, torsoBreathAmp: 0.028, torsoClothSwayAmp: 0.050, headNodAmp: 0.045, headSquashAmp: 0.020,
              wings: { leftX1: 0.39, rightX0: 0.71, y0: 0.30, y1: 0.55, flapAmp: 0.14, scaleAmp: 0.09 },
              energyFX: { type: 'thruster', anchorX: 0.22, anchorY: 0.56, color: 'rgba(68, 246, 255, 0.85)', core: '#F0FFFF' }
            },
            // Lv.15 量子机神猫（60FPS 多片青色机甲光翼连续开合扇动 + 离子推进流 + 悬空压弯）
            {
              isHover: true, legSplitY: 0.68, headSplitY: 0.43, legTrailAmp: 0.19, torsoBreathAmp: 0.028, torsoClothSwayAmp: 0.045, headNodAmp: 0.040, headSquashAmp: 0.018,
              wings: { leftX1: 0.42, rightX0: 0.60, y0: 0.07, y1: 0.52, flapAmp: 0.18, scaleAmp: 0.10 },
              energyFX: { type: 'thruster', anchorX: 0.32, anchorY: 0.84, color: 'rgba(66, 248, 255, 0.86)', core: '#F2FFFF' }
            }
          ],
          skin_taoist_sword: [
            // Lv.1 道袍剑仙猫（onload 清除静态左腰飘带 -> 动态青白道袍飘带替换）
            {
              legSplitY: 0.72, headSplitY: 0.46, strideShearAmp: 0.115, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.076, headNodAmp: 0.055, headSquashAmp: 0.028,
              clothMasks: [{ x0: 0.09, y0: 0.55, x1: 0.28, y1: 0.73, mode: 'cyan_cloth', fallbackRect: [0.09, 0.56, 0.26, 0.72] }],
              clothReplacements: [
                { type: 'ribbon', anchorX: 0.29, anchorY: 0.62, len: 0.30, width: 0.056, phaseOff: 0.4, droop: 0.08, fill: '#75D6CA', hi: '#E0FFF9', stroke: '#1D4D4A', rim: '#FFF6CE' }
              ]
            },
            // Lv.5 青袍剑道猫（宽袖道袍布料波浪 + 腰摆微扬）
            {
              legSplitY: 0.72, headSplitY: 0.45, strideShearAmp: 0.115, torsoBreathAmp: 0.038, torsoClothSwayAmp: 0.084, headNodAmp: 0.054, headSquashAmp: 0.028,
              sideRibbons: { leftX1: 0.33, rightX0: 1.0, y0: 0.52, y1: 0.85, waveAmpX: 3.4, waveAmpY: 2.6, tiltAmp: 0.11 }
            },
            // Lv.10 太极剑尊猫（原图头顶太极环+三柄飞剑分区独立悬浮波动 + 环肩青白仙绫左右波浪，零双太极/双仙绫重影）
            {
              legSplitY: 0.74, headSplitY: 0.54, strideShearAmp: 0.110, torsoBreathAmp: 0.036, torsoClothSwayAmp: 0.072, headNodAmp: 0.048, headSquashAmp: 0.024,
              haloZone: { x0: 0.20, x1: 0.82, y1: 0.44, bobAmp: 4.0, tiltAmp: 0.065 },
              sideRibbons: { leftX1: 0.34, rightX0: 0.68, y0: 0.46, y1: 0.76, waveAmpX: 3.6, waveAmpY: 3.6, tiltAmp: 0.13 }
            },
            // Lv.15 九霄剑圣猫（60FPS 剑阵光翼连续展合 + 脑后太极法环独立浮摇 + 仙绫悬空滑翔）
            {
              isHover: true, legSplitY: 0.69, headSplitY: 0.44, legTrailAmp: 0.19, torsoBreathAmp: 0.034, torsoClothSwayAmp: 0.058, headNodAmp: 0.042, headSquashAmp: 0.022,
              haloZone: { x0: 0.41, x1: 0.65, y1: 0.23, bobAmp: 3.2, tiltAmp: 0.08 },
              wings: { leftX1: 0.41, rightX0: 0.65, y0: 0.07, y1: 0.62, flapAmp: 0.16, scaleAmp: 0.09 }
            }
          ]
        },
        HURT_TINT_ALPHA: 0.45,
        HURT_FLASH_RING_RADIUS: 34,
        // 动态接地阴影（随跳跃高度动态缩放，把角色牢牢“踩”在地面上）
        SHADOW_RX_RATIO: 0.36,
        SHADOW_RY_RATIO: 0.145,
        SHADOW_HOP_SHRINK: 0.28,
        SHADOW_OUTER_COLOR: 'rgba(2, 5, 10, 0.34)',
        SHADOW_CORE_COLOR: 'rgba(2, 4, 8, 0.62)',
        // 脚步扬尘微粒（每半个步频在脚后跟生成 1~2 颗淡色小微尘，复用粒子池）
        DUST_COUNT_MIN: 1,
        DUST_COUNT_MAX: 2,
        DUST_COLOR: 'rgba(205, 224, 238, 0.64)',
        DUST_RADIUS_MIN: 2.8,
        DUST_RADIUS_MAX: 4.8,
        DUST_LIFE_MIN: 0.22,
        DUST_LIFE_MAX: 0.36,
        DUST_SPEED_MIN: 22,
        DUST_SPEED_MAX: 54,
        // 大招或升级进化时的 0.25s 弹性缩放回弹
        ACTION_POP_DURATION: 0.25,
        ACTION_POP_AMP: 0.24,
        // Lv.10 霸王猫与 Lv.15 圣尊橘神移动金色残影（Motion Trail）
        TRAIL_MIN_STAGE_INDEX: 2,
        TRAIL_SLOTS: 3,
        TRAIL_SAMPLE_INTERVAL: 0.045,
        TRAIL_FADE_SPEED: 4.2,
        TRAIL_ALPHAS: [0.22, 0.13, 0.06],
        TRAIL_TINT_COLOR: 'rgba(255, 206, 84, 0.22)',
        // 背景底色与橘猫之间的淡暖色环境光圈（消除抠图纸片感）
        WARM_AURA_RADIUS_RATIO: 0.68,
        WARM_AURA_INNER: 'rgba(255, 186, 86, 0.24)',
        WARM_AURA_MID: 'rgba(255, 148, 52, 0.09)',
        WARM_AURA_OUTER: 'rgba(255, 130, 40, 0)',
        AURA_TILT_Y: 0.48, // 脚底法阵透视压扁比例
        // v2.16 P1-4 & P1-5 主角高对比强化光环 + 真实 22px 受击圈（与进化立绘视觉解耦）
        LOCATOR_HALO_ENABLED: true,
        LOCATOR_HALO_OUTER_STROKE: 'rgba(8, 10, 20, 0.92)',
        LOCATOR_HALO_RING_COLOR: 'rgba(255, 252, 224, 0.98)',
        LOCATOR_HALO_GOLD_COLOR: 'rgba(255, 222, 88, 0.96)',
        LOCATOR_HALO_LINE_WIDTH: 2.3,
        LOCATOR_HALO_RADIUS_MULT: 1.24,
        HURTBOX_RING: {
          ENABLED: true,
          FILL_COLOR: 'rgba(255, 244, 186, 0.10)',
          STROKE_COLOR: 'rgba(255, 248, 202, 0.92)',
          DARK_BACKING: 'rgba(8, 10, 20, 0.88)',
          LINE_WIDTH: 1.8
        },
        TIERS: [
          // 1阶：白金单圈
          {
            radius: 32,
            rotSpeed: 0.65,
            glowInner: 'rgba(255, 245, 210, 0.24)',
            glowOuter: 'rgba(255, 224, 140, 0)',
            ringColor: 'rgba(255, 247, 218, 0.84)',
            ringWidth: 2.2,
            accentColor: 'rgba(255, 234, 166, 0.65)'
          },
          // 2阶：青金透明双圈（v2.16 P1-4 同步缩紧并提高透明度，清晰露出 22px 受击核）
          {
            radius: 33,
            innerRadius: 23,
            rotSpeed: 1.05,
            glowInner: 'rgba(110, 236, 255, 0.20)',
            glowOuter: 'rgba(72, 210, 245, 0)',
            ringColor: 'rgba(122, 242, 255, 0.80)',
            innerRingColor: 'rgba(255, 226, 134, 0.74)',
            ringWidth: 2.0,
            accentColor: '#FFE58F'
          },
          // 3阶：暗金透明符文阵
          {
            radius: 37,
            innerRadius: 25,
            rotSpeed: 1.25,
            glowInner: 'rgba(255, 164, 58, 0.20)',
            glowOuter: 'rgba(186, 52, 28, 0)',
            ringColor: 'rgba(255, 198, 92, 0.82)',
            innerRingColor: 'rgba(224, 92, 58, 0.72)',
            runeColor: 'rgba(255, 226, 142, 0.66)',
            ringWidth: 2.1
          },
          // 4阶：通透金色星阵
          {
            radius: 41,
            innerRadius: 28,
            rotSpeed: 1.55,
            glowInner: 'rgba(255, 228, 118, 0.24)',
            glowOuter: 'rgba(255, 186, 48, 0)',
            ringColor: 'rgba(255, 242, 168, 0.86)',
            innerRingColor: 'rgba(255, 196, 66, 0.78)',
            starColor: 'rgba(255, 248, 206, 0.72)',
            ringWidth: 2.2
          }
        ]
      }
    },

    // 4 阶橘猫形态进化配置（v2.16 P1-4：高阶进化形态进一步精简体型 + 脚下 22px 透明受击圈解耦，绝不挡弹幕与怪群）
    EVOLUTION_STAGES: [
      {
        stage: 1,
        level: 1,
        name: '灵猫',
        spriteKey: 'cat_lv1',
        renderHeight: 68,
        bannerSubtitle: '灵巧身姿，初入暗影战场'
      },
      {
        stage: 2,
        level: 5,
        name: '剑侠猫',
        spriteKey: 'cat_lv5',
        renderHeight: 66,
        bannerSubtitle: '形态跃升！红巾飘扬，拳剑生风'
      },
      {
        stage: 3,
        level: 10,
        name: '霸王猫',
        spriteKey: 'cat_lv10',
        renderHeight: 78,
        bannerSubtitle: '王者觉醒！披风猎猎，横扫影潮'
      },
      {
        stage: 4,
        level: 15,
        name: '圣尊橘神',
        spriteKey: 'cat_lv15',
        renderHeight: 106,
        bannerSubtitle: '终极形态降临！金翼神光震慑全场'
      }
    ],

    // v1.7 8 张 1×4 压缩高清序列帧配置（首屏仅加载 cat_lv1 + 3 类小怪，其余入局后后台懒加载；onload 一次性预烘焙纯白/红光/亮边剪影）
    SPRITE_SHEETS: {
      FRAME_COUNT: 4,
      HERO_WALK_PHASE_TO_FRAME: 0.92, // walkPhase 驱动 0->1->2->3->0 平滑步频系数
      SKIN_WALK_PHASE_MULT: 1.32, // v2.19 皮肤 4 帧步频微提速，补足腿部摆动观感
      HERO_FLY_IDLE_FPS: 5.2, // Lv.15 圣尊橘神待机羽翼扇动帧率
      LAZY_LOAD_START_DELAY_MS: 800, // 进入战斗后延迟启动高阶主角后台懒加载
      LAZY_LOAD_STAGGER_MS: 450, // 每张懒加载资产错峰间隔
      BOSS_LAZY_LOAD_DELAY_MS: 1200, // 进入战斗后后台异步加载当前关 Boss 贴图
      HERO_HIT_FLASH_TINT: 'rgba(255, 72, 92, 0.56)',
      MONSTER_HIT_FLASH_TINT: 'rgba(255, 255, 255, 0.90)',
      // v2.25 P2-1：全生态深色怪 onload 一次性离屏烘焙高亮外描边（加宽至 4.0% 显著拉高与暗色地砖对比度，零每帧 ctx.filter）
      ENEMY_OUTLINE_ENABLED: true,
      ENEMY_OUTLINE_OFFSET_RATIO: 0.040,
      ENEMY_OUTLINE_COLORS: {
        swarm: '#F8E4FF',
        charger: '#FFC8A2',
        tank: '#FFF7BA'
      },
      THEME_ENEMY_OUTLINE_OVERRIDES: {
        shadow: {
          swarm: '#E8DCFF',
          charger: '#FFBA94',
          tank: '#FFF3A8'
        },
        phantom: {
          swarm: '#D6F5FF',
          charger: '#FFBE9E',
          tank: '#FFF4B2'
        },
        crimson: {
          swarm: '#B8F6FF',
          charger: '#FFE494',
          tank: '#FFF8C4'
        },
        poison: {
          swarm: '#F2DCFF',
          charger: '#FFCE96',
          tank: '#FFF5B6'
        },
        frost: {
          swarm: '#FFE4B8',
          charger: '#FFA6B8',
          tank: '#FFF6BA'
        },
        lava: {
          swarm: '#FFE99E',
          charger: '#A6F7FF',
          tank: '#FFF8C6'
        },
        void: {
          swarm: '#A8F6FF',
          charger: '#FFDA86',
          tank: '#FFF6BE'
        }
      },
      // 5 大生态敌人贴图套系（按关懒加载，严禁启动时全量加载）
      ENEMY_THEMES: {
        shadow: {
          swarm: 'assets/sprites/mob_swarm.png',
          charger: 'assets/sprites/mob_charger.png',
          tank: 'assets/sprites/mob_tank.png',
          boss: 'assets/sprites/boss_cat.png'
        },
        phantom: {
          swarm: 'assets/sprites/mob_swarm.png',
          charger: 'assets/sprites/mob_charger.png',
          tank: 'assets/sprites/mob_tank.png',
          boss: 'assets/sprites/boss_phantom.png'
        },
        crimson: {
          swarm: 'assets/sprites/mob_swarm.png',
          charger: 'assets/sprites/mob_charger.png',
          tank: 'assets/sprites/mob_tank.png',
          boss: 'assets/sprites/boss_crimson.png'
        },
        poison: {
          swarm: 'assets/sprites/mob_poison_swarm.png',
          charger: 'assets/sprites/mob_poison_charger.png',
          tank: 'assets/sprites/mob_poison_tank.png',
          boss: 'assets/sprites/boss_poison.png'
        },
        frost: {
          swarm: 'assets/sprites/mob_frost_swarm.png',
          charger: 'assets/sprites/mob_frost_charger.png',
          tank: 'assets/sprites/mob_frost_tank.png',
          boss: 'assets/sprites/boss_frost.png'
        },
        lava: {
          swarm: 'assets/sprites/mob_lava_swarm.png',
          charger: 'assets/sprites/mob_lava_charger.png',
          tank: 'assets/sprites/mob_lava_tank.png',
          boss: 'assets/sprites/boss_lava.png'
        },
        void: {
          swarm: 'assets/sprites/mob_void_swarm.png',
          charger: 'assets/sprites/mob_void_charger.png',
          tank: 'assets/sprites/mob_void_tank.png',
          boss: 'assets/sprites/boss_void.png'
        }
      },
      // 零新增包体关卡变体配置（第2关暗紫精英光晕 / 第3关离屏一次性猩红暖色烘焙）
      STAGE_VARIANTS: {
        shadow_elite: {
          mode: 'elite_aura',
          auraFill: 'rgba(138, 62, 232, 0.24)',
          auraStroke: 'rgba(196, 128, 255, 0.42)',
          auraScaleX: 0.42,
          auraScaleY: 0.22,
          auraOffsetY: -0.10,
          bossAuraFill: 'rgba(164, 72, 255, 0.26)',
          bossAuraStroke: 'rgba(216, 148, 255, 0.48)'
        },
        crimson_tint: {
          mode: 'offscreen_tint',
          tintColor: 'rgba(208, 34, 52, 0.36)',
          rimHighlightColor: 'rgba(255, 118, 86, 0.16)'
        }
      },
      ASSETS: {
        cat_lv1: {
          path: 'assets/sprites/cat_lv1.png',
          drawSize: 80, // v2.6 视觉放大 +18% 提升满屏辨识度（Hurtbox 仍严格锁死 PLAYER.RADIUS = 22）
          anchorY: 0.92,
          bakeFrameSize: 128,
          idleFrame: 3,
          lazy: false,
          isHero: true
        },
        cat_lv5: {
          path: 'assets/sprites/cat_lv5.png',
          drawSize: 76, // v2.16 P1-4：进化形态进一步收紧并配合 22px 透明受击圈解耦
          anchorY: 0.92,
          bakeFrameSize: 128,
          idleFrame: 3,
          lazy: true,
          isHero: true
        },
        cat_lv10: {
          path: 'assets/sprites/cat_lv10.png',
          drawSize: 90, // v2.16 P1-4：霸王猫收紧至 90，视野通透
          anchorY: 0.93,
          bakeFrameSize: 160,
          idleFrame: 0,
          lazy: true,
          isHero: true
        },
        cat_lv15: {
          path: 'assets/sprites/cat_lv15.png',
          drawSize: 118, // v2.23 P1-3：Lv.15 战神终阶立绘增至 118 + 暗底光晕垫层防怪潮压制（受击盒仍严锁 22px）
          anchorY: 0.92,
          bakeFrameSize: 160,
          idleFrame: 0,
          alwaysAnimate: true,
          lazy: true,
          isHero: true
        },
        swarm: {
          path: 'assets/sprites/mob_swarm.png',
          drawSize: 44, // 对应碰撞半径 11px（~3.0x 视觉实高）
          anchorY: 0.88,
          bakeFrameSize: 96,
          lazy: true,
          phaseScale: 1.05
        },
        charger: {
          path: 'assets/sprites/mob_charger.png',
          drawSize: 76, // 对应碰撞半径 15px（修长四足恶兽）
          anchorY: 0.80,
          bakeFrameSize: 112,
          lazy: true,
          phaseScale: 1.25
        },
        tank: {
          path: 'assets/sprites/mob_tank.png',
          drawSize: 78, // 对应碰撞半径 23px（厚重魁梧石魔）
          anchorY: 0.93,
          bakeFrameSize: 128,
          lazy: true,
          phaseScale: 0.85
        },
        boss: {
          path: 'assets/sprites/boss_cat.png',
          drawSize: 138, // 对应 Boss 碰撞半径 42px（威严放大并附带脚底危险红环）
          anchorY: 0.94,
          bakeFrameSize: 224,
          lazy: true,
          phaseScale: 0.95
        }
      }
    },

    // 进化演出配置（金色爆发冲击波 + 轻击退周边贴脸小怪 + 轻震屏 + 顶部金色横幅）
    EVOLUTION: {
      WAVE_RADIUS: 240,
      WAVE_DURATION: 0.62,
      WAVE_FILL_COLOR: 'rgba(255, 220, 98, 0.16)',
      WAVE_OUTER_COLOR: 'rgba(255, 238, 152, 0.90)',
      WAVE_INNER_COLOR: 'rgba(255, 192, 68, 0.62)',
      KNOCKBACK_RADIUS: 210,
      KNOCKBACK_SPEED: 460,
      SHAKE_INTENSITY: 6.5,
      SHAKE_DURATION: 0.28,
      SPARK_COUNT: 26,
      SPARK_COLOR: '#FFE680',
      BANNER_DURATION: 2.4,
      // v2.19.2 形态进化平滑缩放+叠影过渡（消除 Lv.10 二头身到 Lv.15 3.5 头身战神终阶体型跳变突兀感）
      TRANSITION_DURATION: 0.64,
      LV15_START_SCALE: 0.72,
      MID_START_SCALE: 0.84,
      PREV_FADE_END_RATIO: 0.46,
      ASCEND_LIFT_PX: 10,
      ASCEND_GLOW_ALPHA: 0.34
    },

    // v2.25 P0-3：首局经验曲线收紧（新存档第 1 关 Boss 前稳进 Lv.15，局终收敛至 Lv.16~18 / 2~3 武器 MAX / 最多 1 次共鸣）
    EXP: {
      START_LEVEL: 1,
      // 累计门槛：Lv.5=130 / Lv.10=1136 / Lv.15=3686(~118~136s 进终阶) / Lv.16=5236 / Lv.17=8036 / Lv.18=12236（稳控首局 Lv.16~18 与 2~3 武器 MAX）
      LEVEL_THRESHOLDS: [10, 22, 38, 60, 96, 138, 186, 240, 300, 365, 435, 510, 590, 696, 1550, 2800, 4200, 5800],
      GROWTH_BASE_INCREMENT: 1100,
      GROWTH_EXTRA_PER_LEVEL: 220,

      // 地面经验豆硬上限、超 26 颗批量合并飞吸 + 每 34s 全图磁吸清扫 + Boss 前追赶，确保强/弱手 100% 进 Lv.15 且不超冲 Lv.20
      MAX_GROUND_GEMS: 120,
      AUTO_VACUUM_TRIGGER_COUNT: 26, // 地面豆子超 26 颗即触发远端批量合豆飞吸
      AUTO_VACUUM_MERGE_BATCH: 14, // 单次将最远的 14 颗经验豆合并为 1 颗高价值大金晶直接飞向主角
      AUTO_VACUUM_COOLDOWN: 0.22,
      PERIODIC_SWEEP_INTERVAL: 34, // 每 34 秒全图自动磁吸清扫一次散落经验豆，防走位风筝漏经验
      PREBOSS_CATCHUP: {
        ENABLED: true,
        START_ELAPSED: 108, // 108s 起若仍未达 Lv.15，开启温和经验追赶，确保每局 Boss 战前稳进终阶
        TARGET_LEVEL: 15,
        EXP_MULT: 1.42
      },
      // 时间进度托底经验稳态（仅落后当前时间段目标等级时触发，绝不推高强手超冲 Lv.19+）
      PACE_FLOOR: {
        ENABLED: true,
        CHECK_INTERVAL: 12.0,
        CRYSTAL_EXP_RATIO: 0.48,
        BEHIND_GEM_MULT_PER_LV: 0.26,
        MAX_BEHIND_GEM_MULT: 2.20,
        MILESTONES: [
          { time: 30, level: 4 },
          { time: 52, level: 6 },
          { time: 76, level: 9 },
          { time: 100, level: 12 },
          { time: 120, level: 14 },
          { time: 134, level: 15 }
        ]
      },
      MERGE_TRIGGER_COUNT: 75,
      MERGE_BATCH_SIZE: 5,
      DROP_SCATTER_RADIUS: 10,

      // 磁吸两阶段动画：先轻微回弹，再加速飞向主角
      RECOIL_DURATION: 0.11,
      RECOIL_SPEED: 145,
      PULL_INITIAL_SPEED: 250,
      PULL_ACCELERATION: 1750,
      PULL_MAX_SPEED: 940,
      COLLECT_RADIUS: 22,
      BOB_FREQ: 4.5,
      BOB_AMP: 1.8,
      COLLECT_SPARK_COUNT: 2,
      COLLECT_SPARK_COLOR: '#8CF7FF',

      // 4 档视觉外观（小怪绿豆 / 冲锋怪蓝紫豆 / 坦克高价值紫金豆 / 合豆超级金晶）
      SPRITE_SCALE: 2,
      CHARGER_VALUE_THRESHOLD: 4,
      TANK_VALUE_THRESHOLD: 8,
      SUPER_VALUE_THRESHOLD: 18,
      TIERS: [
        {
          radius: 6.0,
          fillColor: '#5CFFAC',
          coreColor: '#F2FFF8',
          glowColor: 'rgba(92, 255, 172, 0.48)',
          rimColor: '#156A46'
        },
        {
          radius: 8.2,
          fillColor: '#9C8CFF',
          coreColor: '#FAF7FF',
          glowColor: 'rgba(164, 144, 255, 0.54)',
          rimColor: '#322078'
        },
        {
          radius: 10.0,
          fillColor: '#E282FF',
          coreColor: '#FFF7B8',
          glowColor: 'rgba(240, 168, 255, 0.58)',
          rimColor: '#661E7A'
        },
        {
          radius: 11.4,
          fillColor: '#FFD054',
          coreColor: '#FFFBE6',
          glowColor: 'rgba(255, 206, 78, 0.58)',
          rimColor: '#7A3E0A'
        }
      ]
    },

    // 周期性掉落奇遇宝箱（每 DROP_INTERVAL 秒就绪，击杀下一只怪原地掉落，靠近拾取免费三选一；支持每局 1 次模拟广告刷新）
    CHEST: {
      DROP_INTERVAL: 88, // v2.25 P0-3：宝箱就绪间隔 88s（配精英掉箱上限 1 个，单局稳控 2 箱，总弹窗 <=11 次且首局收口在 2~3 把满级武器）
      BONUS_EXP_RATIO: 0.18, // 拾取奇遇宝箱附赠当前升级门槛 18% 经验，助力稳定冲击 Lv.15 终阶
      MAX_ACTIVE_CHESTS: 2, // 同屏最多同时存在 2 个未拾取宝箱
      MAX_REROLLS_PER_RUN: 1, // 每局限 1 次模拟激励刷新宝箱三选一
      REROLL_AD_DURATION: 0.5, // 模拟广告加载耗时（秒）
      MAGNET_RADIUS: 118, // 靠近自动吸取半径（实际取 Math.max(player.pickupRadius, MAGNET_RADIUS)）
      COLLECT_RADIUS: 28,
      RECOIL_DURATION: 0.10,
      RECOIL_SPEED: 110,
      PULL_INITIAL_SPEED: 260,
      PULL_ACCELERATION: 1750,
      PULL_MAX_SPEED: 880,
      BOB_FREQ: 5.6,
      BOB_AMP: 4.2,
      PULSE_FREQ: 4.8,
      SPARK_COUNT: 22,
      SPARK_COLOR: '#FFE672',
      WAVE_RADIUS: 165,
      WAVE_DURATION: 0.46,
      WAVE_FILL_COLOR: 'rgba(255, 214, 78, 0.16)',
      WAVE_STROKE_COLOR: 'rgba(255, 236, 138, 0.88)',
      VISUAL: {
        WIDTH: 28,
        HEIGHT: 23,
        SPRITE_SCALE: 2,
        BODY_COLOR: '#D6831E',
        LID_COLOR: '#F5AD2F',
        TRIM_COLOR: '#FFE98A',
        RIM_COLOR: '#4D2207',
        GEM_COLOR: '#5EF2FF',
        GLOW_INNER: 'rgba(255, 224, 92, 0.52)',
        GLOW_OUTER: 'rgba(255, 190, 48, 0)',
        RING_COLOR: 'rgba(255, 232, 128, 0.78)'
      },
      EDGE_ARROW: {
        MARGIN_X: 28,
        MARGIN_TOP: 92,
        MARGIN_BOTTOM: 104,
        RADIUS: 15,
        ARROW_SIZE: 10,
        BG_COLOR: 'rgba(42, 26, 8, 0.88)',
        BORDER_COLOR: '#FFE066',
        ARROW_COLOR: '#FFF2A8'
      },
      // v1.9.1 低血量宝箱三选一保底回复/生命卡（血量 < 45% 时保底包含 1 张高性价比回复或生命卡）
      LOW_HP_GUARANTEE: {
        ENABLED: true,
        HP_RATIO_THRESHOLD: 0.45,
        HEAL_CARD: {
          id: 'chest_low_hp_fish_feast',
          key: 'fallback_heal',
          name: '秘制小鱼干大餐',
          badgeText: '低血保底',
          desc: '回复 35% 最大生命（至少 40 HP）并提升 +10 最大生命',
          accentColor: '#63E69A',
          badgeBg: 'rgba(99, 230, 154, 0.20)',
          healRatio: 0.35,
          minHealFlat: 40,
          maxHpFlat: 10
        }
      }
    },

    // 三选一升级弹窗、4 种通用被动构筑与满级终局增益卡配置（严格按 cardId 去重，满血不刷废卡）
    UPGRADE: {
      CHOICE_COUNT: 3,
      FALLBACK_HEAL_AMOUNT: 30,
      FALLBACK_CARD: {
        id: 'fallback_heal',
        name: '美味小鱼干',
        desc: '恢复 30 点生命值',
        accentColor: '#63E69A',
        badgeText: '应急补给'
      },
      ENDGAME_CARDS: [
        {
          id: 'endgame_fury',
          key: 'endgame_fury',
          name: '狂暴猫爪',
          desc: '本局全伤害 +10%（可叠加）',
          accentColor: '#FF7B54',
          badgeText: '终局强化',
          damagePct: 10
        },
        {
          id: 'endgame_haste',
          key: 'endgame_haste',
          name: '疾风步',
          desc: '本局全局攻速 +8%（可叠加）',
          accentColor: '#FFD666',
          badgeText: '终局强化',
          atkSpeedPct: 8
        },
        {
          id: 'endgame_feast',
          key: 'endgame_feast',
          name: '金鱼干储备',
          desc: '最大生命 +25 并回满生命（可叠加）',
          accentColor: '#63E69A',
          badgeText: '终局强化',
          maxHpFlat: 25,
          fullHeal: true
        }
      ]
    },

    PASSIVES: {
      MAX_LEVEL: 5,
      ORDER: ['moveSpeed', 'pickupRange', 'maxHp', 'attackSpeed'],
      moveSpeed: {
        key: 'moveSpeed',
        name: '迅捷猫步',
        shortName: '移速',
        accentColor: '#5EEB9B',
        badgeBg: 'rgba(94, 235, 155, 0.16)',
        perLevelPct: 12,
        descTemplate: '移动速度 +{pct}%',
        roleType: 'utility',
        roleTag: '走位机动 · 生存辅助'
      },
      pickupRange: {
        key: 'pickupRange',
        name: '引力猫铃',
        shortName: '磁吸',
        accentColor: '#69D5FF',
        badgeBg: 'rgba(105, 213, 255, 0.16)',
        perLevelPct: 30,
        descTemplate: '经验磁吸范围 +{pct}%',
        roleType: 'utility',
        roleTag: '全屏吸豆 · 发育辅助'
      },
      maxHp: {
        key: 'maxHp',
        name: '丰腴猫粮',
        shortName: '生命',
        accentColor: '#FF7B8E',
        badgeBg: 'rgba(255, 123, 142, 0.18)',
        perLevelFlat: 15,
        descTemplate: '生命上限 +{val} 并回复等量生命',
        roleType: 'survive',
        roleTag: '承伤续航 · 生存辅助'
      },
      attackSpeed: {
        key: 'attackSpeed',
        name: '疾风猫爪',
        shortName: '攻速',
        accentColor: '#FFD666',
        badgeBg: 'rgba(255, 214, 102, 0.18)',
        perLevelPct: 14,
        descTemplate: '全部武器攻速与冷却效率 +{pct}%',
        roleType: 'dps_assist',
        roleTag: '攻速增幅 · 输出辅助'
      }
    },

    // 4 种基础免费武器 + 3 种商城横向机制流派武器（同强度梯队，局内 4 武器槽防卡池稀释，稳冲满级觉醒）
    WEAPONS: {
      MAX_LEVEL: 5,
      MAX_ACTIVE_SLOTS: 4, // 局内主动武器上限 4 槽（防购买多把新技能后稀释卡池、升不满 Lv.5）
      SHOP_DISCOVERY_PRIORITY_BONUS: 6, // v2.13：横向流派自然融入卡池，不挤压免费武器权重
      HITBOX_SCALE: 1.18, // 宽容碰撞铁律：实际碰撞半径 = 视觉半径 × 1.18
      FREE_ORDER: ['orbitSword', 'chainLightning', 'frostNova', 'fireball'],
      SHOP_ORDER: ['goldChakram', 'starTalisman', 'jadeLotus'],
      ORDER: ['orbitSword', 'chainLightning', 'frostNova', 'fireball', 'goldChakram', 'starTalisman', 'jadeLotus'],
      INITIAL_LEVELS: {
        orbitSword: 1,
        chainLightning: 0,
        frostNova: 0,
        fireball: 0,
        goldChakram: 0,
        starTalisman: 0,
        jadeLotus: 0
      },

      orbitSword: {
        key: 'orbitSword',
        name: '环绕飞剑',
        shortName: '飞剑',
        unlockDesc: '召唤 2 把径向仙侠光剑紧身环绕，剑尖朝外横扫近敌',
        accentColor: '#72F5FF',
        badgeBg: 'rgba(56, 212, 240, 0.18)',
        // 护身安全输出轨道半径（70px 确保绕圈 70~95px 稳定命中；高阶形态平滑外扩）
        orbitRadiusBase: 70,
        stageRadiusOffsets: [0, 6, 14, 22], // 主角 1~4 阶体型变大时的轨道小幅自适应外扩
        visualScaleBase: 1.45, // 修长锐利仙侠光剑基准缩放（保持原碰撞口径不变）
        bladeVisualLengthMult: 1.20, // 纯视觉长度放大 20%，匹配新序列帧角色尺寸，不影响判定半径
        levelScaleStep: 0.08, // 每升 1 级尺寸递增 8%
        bladeVisualRadius: 18, // 基准视觉判定半径（配合宽幅彗星流光带消除剑间漏怪空隙）
        knockbackSpeed: 135,
        knockbackPushDistance: 14, // 命中普通小怪/冲锋怪时施加 14px 向外瞬时推开，强化护身击退手感
        trailArcRad: (46 * Math.PI) / 180, // 普通级尖尾彗星弧形流光带（46°）
        trailSegments: 10,
        trailWidthBase: 13,
        bladeGlowColor: 'rgba(42, 218, 255, 0.42)',
        bladeOutlineColor: 'rgba(8, 24, 52, 0.86)',
        bladeColor: '#5EEBFF',
        bladeEdgeColor: '#D4FCFF',
        bladeCoreColor: '#FFFFFF',
        hiltColor: '#FFD670',
        trailGlowColor: 'rgba(28, 172, 255, 0.34)',
        trailMidColor: 'rgba(110, 242, 255, 0.68)',
        trailCoreColor: 'rgba(246, 254, 255, 0.94)',
        sparkColor: '#8DF7FF',
        // 满级（Lv.5）万剑金轮：炽金白芯流光飞剑 + 65° 彗星金色光轮（辉光半径收敛约 15% 防糊屏）
        maxBladeGlowColor: 'rgba(255, 168, 36, 0.42)',
        maxBladeOutlineColor: 'rgba(54, 18, 4, 0.88)',
        maxBladeColor: '#FFCE45',
        maxBladeEdgeColor: '#FFF6BF',
        maxBladeCoreColor: '#FFFFFF',
        maxHiltColor: '#66F6FF',
        maxTrailArcRad: (65 * Math.PI) / 180, // 满级拖尾拉长至 65° 形成锐利高速金色光轮
        maxTrailSegments: 14,
        maxTrailWidthMult: 1.12, // 较旧版 1.32 收敛约 15%
        maxGlowWidthMult: 0.85, // 外层辉光描边同步收敛 15%
        maxTrailGlowColor: 'rgba(255, 138, 24, 0.30)',
        maxTrailMidColor: 'rgba(255, 218, 78, 0.68)',
        maxTrailCoreColor: 'rgba(255, 253, 232, 0.92)',
        maxStarSparkCount: 2,
        maxStarSparkColor: '#FFE066',
        // v2.19.2 6 款皮肤专属 1×3 三阶建模环绕武器（基础阶 Lv.1~9 -> 加强阶 Lv.10~14 -> 战神华丽终阶 Lv.15+，纯外观零数值改动）
        skinWeaponSheet: {
          frameCount: 3,
          baseDrawMult: 1.48,
          tierScaleMults: [1.00, 1.15, 1.32],
          tierTrailWidthMults: [1.00, 1.18, 1.42],
          tierTrailArcMults: [1.00, 1.12, 1.28],
          lv15AuraScale: 1.15,
          lv15AuraAlpha: 0.38
        },
        levels: [
          { count: 2, damage: 28, radiusOffset: 0, angularSpeed: 3.15, bladeLength: 32, hitInterval: 0.27, upgradeDesc: '召唤 2 把径向仙侠光剑剑尖朝外护体击退' },
          { count: 3, damage: 34, radiusOffset: 2, angularSpeed: 3.45, bladeLength: 33, hitInterval: 0.25, upgradeDesc: '飞剑 +1（共 3 把），剑身更修长、伤害提升' },
          { count: 4, damage: 40, radiusOffset: 4, angularSpeed: 3.75, bladeLength: 34, hitInterval: 0.23, upgradeDesc: '飞剑 +1（共 4 把），彗星剑气提速横扫' },
          { count: 5, damage: 48, radiusOffset: 6, angularSpeed: 4.10, bladeLength: 35, hitInterval: 0.21, upgradeDesc: '飞剑 +1（共 5 把），高速流光护体剑阵' },
          { count: 6, damage: 58, radiusOffset: 8, angularSpeed: 4.75, bladeLength: 37, hitInterval: 0.19, upgradeDesc: '【万剑金轮】6 把炽金白芯光剑连成 65° 金色光轮，命中爆十字星芒' }
        ]
      },

      chainLightning: {
        key: 'chainLightning',
        name: '连锁闪电',
        shortName: '闪电',
        unlockDesc: '周期劈向近敌并在 3 名敌人间链式弹射',
        accentColor: '#FFE066',
        badgeBg: 'rgba(255, 224, 102, 0.18)',
        boltDuration: 0.24,
        skyDropOffsetY: 126,
        jaggedSegments: 6,
        jaggedAmplitude: 13,
        glowColor: 'rgba(64, 186, 255, 0.28)',
        outerColor: 'rgba(110, 238, 255, 0.88)',
        coreColor: '#FFFFFF',
        glowWidth: 8.5,
        outerWidth: 3.4,
        coreWidth: 1.3,
        impactStarRadius: 11,
        knockbackSpeed: 75,
        sparkColor: '#B8F3FF',
        // v1.4 Lv.3~5 质变：垂直天雷落坑（vfx_lightning_crater + vfx_electric_ring）+ 感电状态持续雷击
        skyStrikeDuration: 0.34,
        skyStrikeStagger: 0.11,
        skyStrikeGlowWidth: 26,
        skyStrikeOuterWidth: 11,
        skyStrikeCoreWidth: 4.2,
        skyStrikeGlowColor: 'rgba(142, 72, 255, 0.44)',
        skyStrikeOuterColor: 'rgba(84, 240, 255, 0.94)',
        skyStrikeCoreColor: '#FFFFFF',
        shockDotInterval: 0.40, // 感电持续雷击间隔
        shockSparkColor: '#B89EFF',
        shockArcColor: '#76F4FF',
        zoneFadeOutDuration: 0.45,
        zoneRotSpeed: 0.85,
        // 满级/高阶雷弧叠光参数
        maxBoltDuration: 0.28,
        maxGlowColor: 'rgba(132, 82, 255, 0.36)',
        maxOuterColor: 'rgba(92, 240, 255, 0.94)',
        maxCoreColor: '#FFFFFF',
        maxGlowWidth: 10,
        maxOuterWidth: 4,
        maxCoreWidth: 1.5,
        maxSubGlowColor: 'rgba(148, 96, 255, 0.34)',
        maxSubMidColor: 'rgba(116, 244, 255, 0.82)',
        maxSubCoreColor: '#FFFFFF',
        maxImpactRingRadius: 22,
        maxImpactStarRadius: 16,
        maxForkCountPerHop: 2, // 每段主弧旁分叉出 2 条细碎副电丝
        maxForkLengthMin: 22,
        maxForkLengthMax: 42,
        maxSigilChance: 0.48,
        maxSigilDuration: 0.25,
        maxSigilRadius: 24,
        maxSigilGlowColor: 'rgba(154, 98, 255, 0.42)',
        maxSigilMidColor: 'rgba(116, 242, 255, 0.88)',
        maxSigilCoreColor: '#FFFFFF',
        maxSparkColor: '#A8EEFF',
        maxNormalMobDamageMult: 0.90, // v1.9 满级天雷对普通小怪溢出伤害收紧 10%（Boss 伤害不变）
        levels: [
          { cooldown: 1.85, damage: 30, chainCount: 3, searchRange: 255, jumpRange: 140, strikeCount: 0, zoneRadius: 0, zoneDuration: 0, shockDuration: 0, shockDamage: 0, upgradeDesc: '落雷连锁 3 名敌人' },
          { cooldown: 1.65, damage: 38, chainCount: 4, searchRange: 275, jumpRange: 150, strikeCount: 0, zoneRadius: 0, zoneDuration: 0, shockDuration: 0, shockDamage: 0, upgradeDesc: '弹射增至 4 目标，伤害与频率提升' },
          { cooldown: 1.95, damage: 52, chainCount: 5, searchRange: 305, jumpRange: 165, strikeCount: 1, zoneRadius: 88, zoneDuration: 3.0, shockDuration: 3.0, shockDamage: 14, upgradeDesc: '【质变】粗壮天雷垂落砸出雷坑与感电电网（3s 感电持续雷击 + 5 链弹射）' },
          { cooldown: 1.78, damage: 66, chainCount: 7, searchRange: 335, jumpRange: 178, strikeCount: 3, zoneRadius: 102, zoneDuration: 4.0, shockDuration: 4.0, shockDamage: 18, upgradeDesc: '3 道天雷齐劈，雷坑电网与感电延长至 4s，连锁 7 目标' },
          { cooldown: 1.60, damage: 82, chainCount: 10, searchRange: 365, jumpRange: 195, strikeCount: 5, zoneRadius: 118, zoneDuration: 5.0, shockDuration: 5.0, shockDamage: 24, upgradeDesc: '【九霄雷劫】5 道天雷狂轰滥炸，铺满 5s 感电雷网 + 10 链紫青雷弧' }
        ]
      },

      frostNova: {
        key: 'frostNova',
        name: '冰霜新星',
        shortName: '冰环',
        unlockDesc: '周期爆发极寒雪花冰环，冰冻减速并重创怪群',
        accentColor: '#76C9FF',
        badgeBg: 'rgba(118, 201, 255, 0.18)',
        ringDuration: 0.62,
        mistFillColor: 'rgba(84, 196, 255, 0.10)',
        mistCoreColor: 'rgba(156, 232, 255, 0.08)',
        ringGlowColor: 'rgba(64, 186, 255, 0.34)',
        strokeColor: 'rgba(142, 236, 255, 0.84)',
        coreWhiteColor: 'rgba(242, 253, 255, 0.94)',
        snowflakeColor: 'rgba(182, 242, 255, 0.68)',
        innerHexColor: 'rgba(124, 220, 255, 0.44)',
        strokeWidth: 2.6,
        snowflakeArms: 6,
        snowflakeRotSpeed: 0.85,
        spikeCount: 24,
        spikeDepthRatio: 0.11,
        shardTriggerProgress: 0.64,
        shardCountMin: 12,
        shardCountMax: 16,
        lv2RimSparkCount: 10, // Lv.2 冰环外缘微加闪烁碎冰颗粒
        shardColor: '#9CEBFF',
        shardHighlightColor: '#FFFFFF',
        chillRingColor: 'rgba(116, 224, 255, 0.50)',
        frozenShellFill: 'rgba(72, 206, 255, 0.16)', // v2.16 P1-3：通透冰蓝轻罩保留完整怪物纹理
        frozenShellStroke: 'rgba(136, 236, 255, 0.88)',
        frozenShellHighlight: 'rgba(208, 248, 255, 0.58)',
        // v1.4 Lv.3~5 质变：立体冰锥簇破土（vfx_ice_cluster_1/2 scaleY 弹性破土）+ 发光极寒阵地（vfx_frost_array）+ 冻伤 DoT
        spikeGrowDuration: 0.22,
        spikeBaseHeight: 74,
        frostDotInterval: 0.50, // 每 0.5s 持续冻伤扣血
        frostSlowFactor: 0.50, // 冻伤移速降低 50%
        frostTrailInterval: 0.26, // 冻伤怪物移动时脚底碎冰拖尾间隔
        zoneFadeOutDuration: 0.45,
        zoneRotSpeed: 0.35,
        maxRingDuration: 0.76,
        maxRotSpeed: 2.25,
        maxArrayGlowColor: 'rgba(54, 178, 255, 0.34)',
        maxArrayMidColor: 'rgba(132, 242, 255, 0.86)',
        maxArrayCoreColor: 'rgba(245, 254, 255, 0.96)',
        maxVortexGlowColor: 'rgba(72, 198, 255, 0.30)',
        maxVortexMidColor: 'rgba(164, 246, 255, 0.78)',
        maxShardCountMin: 24,
        maxShardCountMax: 24,
        maxFrozenBlockFill: 'rgba(84, 214, 255, 0.22)', // v2.16 P1-3：半透明冰蓝罩彻底替换纯白块，保留贴图细节
        maxFrozenBlockStroke: 'rgba(166, 244, 255, 0.94)',
        maxFrozenBevelColor: 'rgba(160, 236, 255, 0.24)',
        knockbackSpeed: 95,
        sparkColor: '#A6E6FF',
        maxNormalMobDamageMult: 0.90, // v1.9 满级极寒法阵对普通小怪溢出伤害收紧 10%（Boss 伤害不变）
        levels: [
          { cooldown: 3.15, damage: 26, radius: 132, slowFactor: 0.55, slowDuration: 2.2, iceSpikeCount: 0, spikeScale: 0, zoneDuration: 0, frostbiteDuration: 0, frostbiteDamage: 0, upgradeDesc: '爆发极寒雪花冰环并减速敌人 45%' },
          { cooldown: 2.90, damage: 36, radius: 150, slowFactor: 0.50, slowDuration: 2.6, iceSpikeCount: 0, spikeScale: 0, zoneDuration: 0, frostbiteDuration: 0, frostbiteDamage: 0, upgradeDesc: '冰环扩大并绽放外缘碎冰颗粒，减速 50%' },
          { cooldown: 2.95, damage: 44, radius: 174, slowFactor: 0.50, slowDuration: 3.0, iceSpikeCount: 7, spikeScale: 0.86, zoneDuration: 3.0, frostbiteDuration: 3.0, frostbiteDamage: 12, upgradeDesc: '【质变】破土刺出立体冰锥簇 + 铺开 3s 极寒法阵，触发 3s 冻伤减速与持续扣血' },
          { cooldown: 2.75, damage: 56, radius: 204, slowFactor: 0.50, slowDuration: 4.0, iceSpikeCount: 10, spikeScale: 1.06, zoneDuration: 4.0, frostbiteDuration: 4.0, frostbiteDamage: 16, upgradeDesc: '冰锥增至 10 簇且体型变粗，冰霜阵地与冻伤延长至 4s' },
          { cooldown: 2.55, damage: 70, radius: 238, slowFactor: 0.50, slowDuration: 5.0, iceSpikeCount: 13, spikeScale: 1.28, zoneDuration: 5.0, frostbiteDuration: 5.0, frostbiteDamage: 22, upgradeDesc: '【极寒法阵】13 簇巨型冰锥破土丛生 + 5s 超大极寒冻伤阵地 + 24 冰锥爆射' }
        ]
      },

      fireball: {
        key: 'fireball',
        name: '烈焰火球',
        shortName: '火球',
        unlockDesc: '自动索敌发射爆裂火球，命中引发范围爆炸',
        accentColor: '#FF8442',
        badgeBg: 'rgba(255, 132, 66, 0.20)',
        visualScale: 1.5,
        maxVisualScale: 1.75,
        baseProjectileRadius: 9,
        maxTravelTime: 1.45,
        spreadRad: 0.19,
        spawnOffset: 26,
        coreColor: '#FFF9DF',
        midColor: '#FF9838',
        outerColor: 'rgba(255, 86, 24, 0.46)',
        tailGlowColor: 'rgba(255, 118, 30, 0.34)',
        maxCoreColor: '#FFFFFF',
        maxMidColor: '#FFB63A',
        maxOuterColor: 'rgba(255, 92, 22, 0.48)',
        maxTailGlowColor: 'rgba(255, 136, 32, 0.36)',
        maxTailMidColor: 'rgba(255, 206, 84, 0.72)',
        maxTailCoreColor: 'rgba(255, 252, 232, 0.92)',
        blastDuration: 0.38,
        maxBlastDuration: 0.50,
        lv2ScorchDuration: 1.25, // Lv.2 爆炸在地面留小幅微弱焦印，自然衔接
        // v1.4 Lv.3~5 质变：高空天降熔岩陨石（vfx_meteor）-> 焦黑凹坑（vfx_lava_crater）+ 翻滚火海（vfx_fire_blaze）+ 灼伤 DoT
        meteorFallDuration: 0.34,
        meteorStagger: 0.14,
        meteorSpawnOffsetX: 165, // 从右上方高空斜向砸向敌群中心，贴合 vfx_meteor.png 左下俯冲角度
        meteorSpawnOffsetY: -320,
        meteorTrailSpawnInterval: 0.018,
        burnDotInterval: 0.35, // 灼伤高频扣血间隔
        burnFlameInterval: 0.20, // 灼伤怪物持续冒小火苗间隔
        burnFlameColor: '#FF9234',
        zoneFadeOutDuration: 0.48,
        scorchColor: 'rgba(42, 8, 8, 0.42)',
        scorchRimColor: 'rgba(138, 28, 16, 0.34)',
        blastGlowColor: 'rgba(255, 90, 24, 0.38)',
        blastMidColor: 'rgba(255, 178, 56, 0.86)',
        blastWhiteEdgeColor: 'rgba(255, 252, 238, 0.96)',
        maxWhiteFlashDuration: 0.08,
        maxBlastGlowColor: 'rgba(255, 76, 18, 0.42)',
        maxBlastMidColor: 'rgba(255, 184, 48, 0.94)',
        maxBlastWhiteCore: '#FFFFFF',
        maxExplosionSparkMin: 20,
        maxExplosionSparkMax: 20,
        knockbackSpeed: 195,
        sparkColor: '#FFB24A',
        maxSparkColor: '#FFD65C',
        trailSpawnInterval: 0.028,
        maxTrailSpawnInterval: 0.016,
        levels: [
          { cooldown: 1.70, damage: 36, explosionRadius: 78, speed: 390, projectileCount: 1, searchRange: 345, meteorCount: 0, meteorSize: 0, zoneDuration: 0, burnDuration: 0, burnDamage: 0, upgradeDesc: '发射 1 颗爆裂火球引发能量冲击环' },
          { cooldown: 1.55, damage: 48, explosionRadius: 90, speed: 410, projectileCount: 1, searchRange: 365, meteorCount: 0, meteorSize: 0, zoneDuration: 0, burnDuration: 0, burnDamage: 0, upgradeDesc: '爆炸半径与伤害提升，并在地面留下焦印' },
          { cooldown: 2.15, damage: 72, explosionRadius: 100, speed: 0, projectileCount: 0, searchRange: 385, meteorCount: 1, meteorSize: 88, zoneDuration: 3.0, burnDuration: 3.0, burnDamage: 13, upgradeDesc: '【质变】高空天降熔岩陨石砸出焦坑与 3s 灼烧火海，附带 3s 高频灼伤' },
          { cooldown: 2.00, damage: 88, explosionRadius: 114, speed: 0, projectileCount: 0, searchRange: 405, meteorCount: 3, meteorSize: 98, zoneDuration: 4.0, burnDuration: 4.0, burnDamage: 17, upgradeDesc: '3 颗熔岩陨石连砸，交叠焦坑与火海灼伤延长至 4s' },
          { cooldown: 1.85, damage: 108, explosionRadius: 130, speed: 0, projectileCount: 0, searchRange: 435, meteorCount: 5, meteorSize: 108, zoneDuration: 5.0, burnDuration: 5.0, burnDamage: 24, upgradeDesc: '【天火陨星】5 颗流星雨连续砸击，引爆大片 5s 烈焰焦坑火海' }
        ]
      },

      // v2.13 商城横向流派 1：斩月金轮（穿透回旋流，与免费武器同强度梯队，主打直线双段切割手感）
      goldChakram: {
        key: 'goldChakram',
        name: '斩月金轮',
        shortName: '金轮',
        isShopSkill: true,
        tierBadge: '流派·回旋',
        unlockDesc: '掷出炽金斩月轮穿透敌群，顶点旋切后自动折返二次打击',
        accentColor: '#FFD452',
        badgeBg: 'rgba(255, 212, 82, 0.24)',
        knockbackSpeed: 90,
        sparkColor: '#FFE678',
        maxSparkColor: '#FFF3B0',
        coreColor: '#FFFCE6',
        midColor: '#FFCE45',
        outerColor: 'rgba(255, 146, 32, 0.44)',
        maxOuterColor: 'rgba(214, 96, 255, 0.46)',
        maxMidColor: '#FFE266',
        levels: [
          { cooldown: 2.05, damage: 26, count: 1, radius: 21, speed: 455, outTime: 0.45, hoverTime: 0.20, hitInterval: 0.24, spreadRad: 0.26, searchRange: 375, upgradeDesc: '掷出 1 枚穿透斩月金轮，去程+回程双段切割' },
          { cooldown: 1.92, damage: 34, count: 1, radius: 24, speed: 485, outTime: 0.47, hoverTime: 0.24, hitInterval: 0.22, spreadRad: 0.26, searchRange: 395, upgradeDesc: '金轮扩大、飞斩提速，顶点旋切伤害提升' },
          { cooldown: 1.85, damage: 42, count: 2, radius: 26, speed: 510, outTime: 0.49, hoverTime: 0.26, hitInterval: 0.20, spreadRad: 0.34, searchRange: 415, upgradeDesc: '【质变】双月金轮扇形齐斩，双线往返清线' },
          { cooldown: 1.72, damage: 52, count: 2, radius: 28, speed: 535, outTime: 0.50, hoverTime: 0.28, hitInterval: 0.18, spreadRad: 0.34, searchRange: 435, upgradeDesc: '月轮高速旋切，滞留旋风多段斩伤提升' },
          { cooldown: 1.60, damage: 64, count: 3, radius: 31, speed: 565, outTime: 0.52, hoverTime: 0.32, hitInterval: 0.16, spreadRad: 0.40, searchRange: 455, upgradeDesc: '【天轮斩月】3 枚紫金巨轮往返贯通 + 顶点旋风切割！' }
        ]
      },

      // v2.13 商城横向流派 2：九霄追魂符（自动索敌流，与免费武器同强度梯队，主打不挑站位精准点杀与轻破甲）
      starTalisman: {
        key: 'starTalisman',
        name: '九霄追魂符',
        shortName: '星符',
        isShopSkill: true,
        tierBadge: '流派·追踪',
        unlockDesc: '召唤紫金仙侠星灵剑符自动追踪索敌，精准点杀机动目标',
        accentColor: '#C58BFF',
        badgeBg: 'rgba(197, 139, 255, 0.24)',
        knockbackSpeed: 70,
        sparkColor: '#E2B8FF',
        coreColor: '#FFFFFF',
        midColor: '#D49CFF',
        outerColor: 'rgba(156, 84, 255, 0.45)',
        maxMidColor: '#FFE07A',
        maxOuterColor: 'rgba(196, 108, 255, 0.52)',
        levels: [
          { cooldown: 1.75, damage: 15, count: 3, speed: 450, radius: 10, burstRadius: 32, turnRate: 9.5, searchRange: 420, vulnDuration: 0, vulnMult: 1.0, upgradeDesc: '齐射 3 枚自动追踪星灵符，精准点杀近敌' },
          { cooldown: 1.65, damage: 20, count: 4, speed: 480, radius: 11, burstRadius: 38, turnRate: 10.5, searchRange: 440, vulnDuration: 0, vulnMult: 1.0, upgradeDesc: '星符增至 4 枚，追踪转向与灵爆范围提升' },
          { cooldown: 1.58, damage: 25, count: 5, speed: 510, radius: 12, burstRadius: 44, turnRate: 11.5, searchRange: 460, vulnDuration: 2.5, vulnMult: 1.08, upgradeDesc: '【质变】5 枚星符优先锁敌精英/Boss，命中附带 8% 破甲易伤（2.5s）' },
          { cooldown: 1.48, damage: 31, count: 5, speed: 535, radius: 12, burstRadius: 50, turnRate: 12.5, searchRange: 480, vulnDuration: 2.8, vulnMult: 1.10, upgradeDesc: '炽光追魂符高频连发，易伤增至 +10%' },
          { cooldown: 1.38, damage: 38, count: 6, speed: 560, radius: 13, burstRadius: 56, turnRate: 13.5, searchRange: 510, vulnDuration: 3.0, vulnMult: 1.12, upgradeDesc: '【九霄万符阵】6 枚紫金星符齐射追踪 + 12% 破甲易伤！' }
        ]
      },

      // v2.13 商城横向流派 3：幽冥青莲阵（阵法控场流，与免费武器同强度梯队，主打减速法阵与延迟绽爆）
      jadeLotus: {
        key: 'jadeLotus',
        name: '幽冥青莲阵',
        shortName: '青莲',
        isShopSkill: true,
        tierBadge: '流派·阵法',
        unlockDesc: '在敌群中绽放旋转翡翠青莲法阵，持续毒伤减速并在结束时绽爆',
        accentColor: '#56F2B4',
        badgeBg: 'rgba(86, 242, 180, 0.24)',
        zoneRotSpeed: 0.95,
        zoneFadeOutDuration: 0.42,
        dotInterval: 0.45,
        knockbackSpeed: 120,
        sparkColor: '#6EFFC4',
        petalColor: 'rgba(54, 232, 162, 0.46)',
        petalStroke: 'rgba(186, 255, 224, 0.88)',
        goldTrimColor: 'rgba(255, 224, 118, 0.86)',
        levels: [
          { cooldown: 2.95, zoneCount: 1, radius: 96, zoneDuration: 2.8, dotDamage: 9, bloomDamage: 28, slowFactor: 0.78, vulnMult: 1.06, statusDuration: 2.4, searchRange: 370, upgradeDesc: '在怪群绽放翡翠青莲阵，2.8s 毒伤减速 + 6% 易伤 + 结束绽爆' },
          { cooldown: 2.80, zoneCount: 1, radius: 110, zoneDuration: 3.1, dotDamage: 13, bloomDamage: 40, slowFactor: 0.75, vulnMult: 1.08, statusDuration: 2.8, searchRange: 390, upgradeDesc: '青莲阵扩大、毒伤与绽爆提升，蚀魂易伤升至 +8%' },
          { cooldown: 2.70, zoneCount: 2, radius: 118, zoneDuration: 3.3, dotDamage: 17, bloomDamage: 54, slowFactor: 0.72, vulnMult: 1.09, statusDuration: 3.0, searchRange: 410, upgradeDesc: '【质变】双朵翡翠青莲齐绽，双阵控场易伤 +9% 与终结爆裂' },
          { cooldown: 2.55, zoneCount: 2, radius: 130, zoneDuration: 3.6, dotDamage: 22, bloomDamage: 72, slowFactor: 0.70, vulnMult: 1.10, statusDuration: 3.3, searchRange: 430, upgradeDesc: '双莲玄阵覆盖扩大，减速 30% + 持续毒伤提升' },
          { cooldown: 2.40, zoneCount: 2, radius: 144, zoneDuration: 4.0, dotDamage: 29, bloomDamage: 96, slowFactor: 0.68, vulnMult: 1.12, statusDuration: 3.6, searchRange: 450, upgradeDesc: '【万劫青莲阵】双朵金边仙莲连绽控场 + 12% 易伤 + 终结绽爆！' }
        ]
      }
    },

    // 手动大招「哈气清波」（v1.6 升级为边走位边扫射激光 + 命中轻微击退推开怪群）
    ULTIMATE: {
      NAME: '哈气清波',
      COOLDOWN: 20, // 秒
      SMART_AUTO_AIM_ON_CAST: true, // 释放瞬间自动锁定 Boss 或最密怪群方向，解耦后撤逃跑时扫空气痛点
      SMART_AIM_SEARCH_RANGE: 420,
      CHARGE_DURATION: 0.12, // 嘴/胸前聚光星芒收缩蓄力 0.12s
      BEAM_DURATION: 2.0, // 高能能量光束扫射持续 2.0s
      MOVE_SPEED_MULTIPLIER: 0.8, // 激光扫射期间主角移速倍率（自由移动走位 + 蓄力后坐力手感）
      BEAM_LENGTH: 780, // 贯穿全屏
      BEAM_ORIGIN_OFFSET_Y: -12, // 相对主角逻辑中心的发射口偏移（猫嘴/胸前）
      BEAM_ORIGIN_FORWARD: 20,
      BEAM_HIT_HALF_WIDTH: 46, // 宽容伤害判定半宽
      BEAM_OUTER_WIDTH: 82, // 青金外辉光宽度
      BEAM_MID_WIDTH: 46, // 炽金主光束宽度
      BEAM_CORE_WIDTH: 18, // 纯白高亮核宽度
      DAMAGE_PER_TICK: 44, // 每 0.1s 伤害（2s 共 20 次高额输出）
      TICK_INTERVAL: 0.10,
      DAMAGE: 115, // 兼容保留字段
      KNOCKBACK_FORCE: 18, // 每次激光 tick 沿激光方向施加的轻微击退位移（像素；普通/冲锋怪 100%）
      KNOCKBACK_TANK_MULT: 0.50, // 坦克怪承受 50% 激光击退
      KNOCKBACK_BOSS_MULT: 0.18, // Boss 承受 18% 轻微推阻（避免被推出屏幕）
      KNOCKBACK_SPEED: 165, // 配合击退位移的柔和惯性速度
      TURN_SPEED: 8.2, // 摇杆/WASD 控制扫射角速度（rad/s）
      TRAIL_HISTORY_SIZE: 10, // 记录最近 10 帧角度轨迹绘制宽幅扇形残影幕
      BEND_LAG_FACTOR: 0.085, // 高速旋转时中远端反向弧度弯曲滞后系数
      BEND_MAX_RAD: 0.30, // 最大弯曲滞后角
      STARLIGHT_CHARGE_SIZE: 138, // 蓄力瞬间星芒最大尺寸
      STARLIGHT_BEAM_SIZE: 94, // 发射口持续旋转聚光星芒尺寸
      SWEEP_SPARK_RATE: 145, // 扫射时向切线反方向狂甩的高亮火星粒子/秒
      FAN_GLOW_COLOR: 'rgba(84, 232, 255, 0.26)',
      FAN_MID_COLOR: 'rgba(255, 208, 74, 0.40)',
      BEAM_OUTER_COLOR: 'rgba(84, 228, 255, 0.38)',
      BEAM_MID_COLOR: 'rgba(255, 198, 56, 0.90)',
      BEAM_CORE_COLOR: '#FFFFFF',
      MUZZLE_RING_COLOR: 'rgba(255, 236, 138, 0.88)',
      PARTICLE_COLOR: '#FFE684',
      PARTICLE_SPEED_MIN: 240,
      PARTICLE_SPEED_MAX: 620,
      // 保留旧波纹配色供兼容
      SCREEN_HIT_PADDING: 32,
      // v2.19 大招「哈气清波」定位升级：近全屏大范围清屏 AOE（秒前期小怪、Boss 受限占比防秒杀、强击退+1.85s无敌保命、通透不挡 22px 走位判定）
      MODE: 'clear_wave',
      CLEAR_RADIUS: 495, // 覆盖 540×960 可视屏绝大部分面积（>=94% 视野清屏）
      CLEAR_BASE_DAMAGE: 138, // 乘以 atkMult，足以一发清掉第 1~3 关前期怪潮小怪与冲锋怪
      CLEAR_ELITE_MULT: 0.52, // 精英怪承受 52% 清波伤害
      CLEAR_BOSS_MULT: 0.42, // Boss 仅受部分伤害
      CLEAR_BOSS_MAX_HP_CAP_RATIO: 0.055, // 单发对 Boss 上限 <= 5.5% 最大血量，严防秒 Boss
      CLEAR_INVULN_DURATION: 1.85, // 释放附带 1.85s 无敌保命窗口
      CLEAR_KNOCKBACK_SPEED: 340, // 全方向强力击退保命
      CLEAR_KNOCKBACK_PUSH_DIST: 54,
      CLEAR_KNOCKBACK_TANK_MULT: 0.55,
      CLEAR_KNOCKBACK_BOSS_MULT: 0.14,
      WAVE_DURATION: 0.72,
      WAVE_MAX_RADIUS: 495,
      ARRAY_MAX_RADIUS: 165,
      ARRAY_ROT_SPEED: 3.1,
      ARRAY_GLOW_COLOR: 'rgba(255, 178, 42, 0.34)',
      ARRAY_MID_COLOR: 'rgba(255, 224, 112, 0.88)',
      ARRAY_CORE_COLOR: 'rgba(255, 253, 236, 0.94)',
      WAVE_GLOW_COLOR: 'rgba(255, 168, 38, 0.34)',
      WAVE_OUTER_COLOR: 'rgba(255, 226, 122, 0.92)',
      WAVE_WHITE_EDGE_COLOR: '#FFFFFF',
      WAVE_INNER_COLOR: 'rgba(255, 206, 94, 0.82)',
      WAVE_OUTER_WIDTH: 14,
      WAVE_INNER_WIDTH: 7.5,
      BURST_PARTICLE_COUNT: 26,
      // v2.20 大招高清建模武器齐射与 Lv.15 战神终阶华丽加码配置（纯视觉演出，零数值/判定改动）
      WEAPON_VOLLEY: {
        BASE_COUNT: 6,
        LV10_COUNT: 8,
        LV15_OUTER_COUNT: 10,
        LV15_INNER_COUNT: 6,
        SEVERE_LOW_PERF_COUNT: 4,
        BASE_SIZE: 40,
        LV10_SIZE: 48,
        LV15_OUTER_SIZE: 58,
        LV15_INNER_SIZE: 44,
        OUTER_RADIUS_MULT: 0.89,
        INNER_RADIUS_MULT: 0.56,
        TRAIL_LEN_RATIO: 0.19,
        LV15_AURA_SCALE: 1.20,
        LV15_AURA_ALPHA: 0.42
      },
      LV15_ENHANCE: {
        WAVE_DURATION_LV15: 0.88,
        SUNBURST_RAY_COUNT: 12,
        OUTER_RING_WIDTH_MULT: 1.28,
        BURST_PARTICLE_COUNT_LV15: 36
      },
      // v2.20 7 套皮肤大招视觉配色 + 大招按钮皮肤主题（只换视觉、按钮主题与音色，绝不改变任何数值/半径/冷却）
      SKIN_VARIANTS: {
        default: {
          glow: 'rgba(255, 168, 38, 0.32)',
          outer: 'rgba(255, 226, 122, 0.92)',
          inner: 'rgba(255, 206, 94, 0.82)',
          core: '#FFFCE6',
          fill: 'rgba(255, 208, 86, 0.10)',
          spark: '#FFE684',
          rayColor: 'rgba(255, 224, 118, 0.24)',
          lv15Accent: '#78ECFF',
          btnBorder: 'rgba(255, 224, 134, 0.92)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(255, 198, 92, 0.58) 0%, rgba(196, 86, 22, 0.84) 72%, rgba(84, 30, 14, 0.94) 100%)',
          btnGlow: 'rgba(255, 186, 72, 0.48)',
          btnGlowStrong: 'rgba(255, 220, 118, 0.80)',
          btnText: '#fff8e2',
          btnIcon: '#fff4c6',
          btnRing: 'rgba(255, 246, 206, 0.48)',
          cdStroke: '#ffd36b'
        },
        assassin: {
          glow: 'rgba(208, 28, 48, 0.34)',
          outer: 'rgba(255, 76, 98, 0.94)',
          inner: 'rgba(182, 24, 48, 0.86)',
          core: '#FFD6DC',
          fill: 'rgba(180, 22, 46, 0.12)',
          spark: '#FF5468',
          rayColor: 'rgba(255, 62, 88, 0.26)',
          lv15Accent: '#FF98A6',
          btnBorder: 'rgba(255, 92, 112, 0.94)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(232, 46, 74, 0.62) 0%, rgba(132, 18, 38, 0.88) 70%, rgba(44, 8, 18, 0.96) 100%)',
          btnGlow: 'rgba(236, 48, 76, 0.54)',
          btnGlowStrong: 'rgba(255, 94, 116, 0.84)',
          btnText: '#ffe8ec',
          btnIcon: '#ffc2cc',
          btnRing: 'rgba(255, 152, 168, 0.54)',
          cdStroke: '#ff6b7f'
        },
        chef: {
          glow: 'rgba(218, 236, 255, 0.30)',
          outer: 'rgba(244, 250, 255, 0.92)',
          inner: 'rgba(255, 202, 112, 0.86)',
          core: '#FFFFFF',
          fill: 'rgba(232, 244, 255, 0.13)',
          spark: '#FFE5B2',
          rayColor: 'rgba(255, 198, 92, 0.26)',
          lv15Accent: '#FF9238',
          btnBorder: 'rgba(255, 232, 174, 0.94)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(246, 212, 148, 0.62) 0%, rgba(188, 102, 34, 0.86) 72%, rgba(76, 36, 16, 0.95) 100%)',
          btnGlow: 'rgba(255, 216, 144, 0.50)',
          btnGlowStrong: 'rgba(255, 240, 196, 0.82)',
          btnText: '#fffaf0',
          btnIcon: '#fff3d4',
          btnRing: 'rgba(255, 244, 218, 0.56)',
          cdStroke: '#ffcf74'
        },
        fortune: {
          glow: 'rgba(255, 188, 32, 0.36)',
          outer: 'rgba(255, 224, 72, 0.96)',
          inner: 'rgba(255, 118, 42, 0.86)',
          core: '#FFFBE0',
          fill: 'rgba(255, 212, 64, 0.12)',
          spark: '#FFD84D',
          rayColor: 'rgba(255, 216, 68, 0.28)',
          lv15Accent: '#FF5B3B',
          btnBorder: 'rgba(255, 226, 92, 0.96)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(255, 214, 72, 0.68) 0%, rgba(204, 52, 24, 0.88) 70%, rgba(92, 18, 10, 0.96) 100%)',
          btnGlow: 'rgba(255, 202, 54, 0.56)',
          btnGlowStrong: 'rgba(255, 232, 110, 0.88)',
          btnText: '#fffbe2',
          btnIcon: '#ffe878',
          btnRing: 'rgba(255, 238, 152, 0.60)',
          cdStroke: '#ffe052'
        },
        astro: {
          glow: 'rgba(84, 158, 255, 0.34)',
          outer: 'rgba(142, 216, 255, 0.94)',
          inner: 'rgba(182, 138, 255, 0.86)',
          core: '#EFF8FF',
          fill: 'rgba(98, 164, 255, 0.11)',
          spark: '#9EE4FF',
          rayColor: 'rgba(146, 204, 255, 0.26)',
          lv15Accent: '#C998FF',
          btnBorder: 'rgba(146, 222, 255, 0.94)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(108, 192, 255, 0.60) 0%, rgba(56, 74, 178, 0.88) 70%, rgba(22, 24, 74, 0.96) 100%)',
          btnGlow: 'rgba(112, 186, 255, 0.54)',
          btnGlowStrong: 'rgba(168, 224, 255, 0.86)',
          btnText: '#eef9ff',
          btnIcon: '#b8ecff',
          btnRing: 'rgba(176, 228, 255, 0.54)',
          cdStroke: '#8ed8ff'
        },
        mecha: {
          glow: 'rgba(32, 226, 255, 0.34)',
          outer: 'rgba(86, 248, 255, 0.96)',
          inner: 'rgba(42, 168, 255, 0.88)',
          core: '#E8FFFF',
          fill: 'rgba(48, 232, 255, 0.11)',
          spark: '#66F7FF',
          rayColor: 'rgba(72, 244, 255, 0.26)',
          lv15Accent: '#A6FFFF',
          btnBorder: 'rgba(88, 248, 255, 0.94)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(54, 232, 255, 0.60) 0%, rgba(16, 108, 152, 0.88) 70%, rgba(8, 34, 58, 0.96) 100%)',
          btnGlow: 'rgba(48, 234, 255, 0.54)',
          btnGlowStrong: 'rgba(114, 252, 255, 0.88)',
          btnText: '#e8ffff',
          btnIcon: '#8efcff',
          btnRing: 'rgba(136, 252, 255, 0.58)',
          cdStroke: '#52f5ff'
        },
        taoist: {
          glow: 'rgba(64, 232, 192, 0.34)',
          outer: 'rgba(136, 252, 222, 0.94)',
          inner: 'rgba(255, 232, 148, 0.84)',
          core: '#F4FFFC',
          fill: 'rgba(72, 234, 196, 0.11)',
          spark: '#94FFE4',
          rayColor: 'rgba(126, 248, 216, 0.26)',
          lv15Accent: '#FFE278',
          btnBorder: 'rgba(124, 248, 218, 0.94)',
          btnBg: 'radial-gradient(circle at 35% 30%, rgba(82, 228, 192, 0.58) 0%, rgba(20, 126, 108, 0.88) 70%, rgba(10, 46, 44, 0.96) 100%)',
          btnGlow: 'rgba(78, 236, 198, 0.52)',
          btnGlowStrong: 'rgba(146, 255, 228, 0.84)',
          btnText: '#f0fffb',
          btnIcon: '#b2ffea',
          btnRing: 'rgba(170, 255, 232, 0.54)',
          cdStroke: '#72f7d6'
        }
      }
    },

    // 关底 Boss 基础配置（v2.4.1：按玩家总武器等级动态缩放 + 每秒承伤软封顶 + 二阶段护盾，确保全 MAX 构筑下 Boss 存活 30~42s 且完整放出二阶段技能，单局仍 <= 3 分钟）
    BOSS: {
      NAME: '暗影猫王',
      WARNING_REMAINING_SECONDS: 50, // 02:10（Boss 登场前 10 秒）弹出暗红预警横幅
      TRIGGER_REMAINING_SECONDS: 40, // 02:20（倒计时最后 40 秒）登场，与大厅「最后 40 秒」口径 100% 一致
      SPAWN_OFFSET_Y: -190, // 避开顶部 0~120px HUD 与 Boss 血条区，登场瞬间主体与冲锋起手完整可见
      REPOSITION_DISTANCE: 340, // v2.24 P1-1：收紧视野防脱屏上限，确保 Boss 主体可见率 >= 95%
      REPOSITION_OFFSET: 195,
      MAX_ARENA_RADIUS_X: 205, // v2.24 P1-1：Boss 水平决战软半径（540px 宽画布内紧锁可视区）
      MAX_ARENA_RADIUS_Y: 315, // v2.24 P1-1：Boss 垂直决战软半径（避开顶底 HUD）
      HARD_CLAMP_X: 240, // v2.24 P1-1：Boss 镜头硬约束水平边距（保留 42px 半径完整主体在屏内，冲锋/拉扯不脱屏）
      HARD_CLAMP_Y_TOP: 335, // v2.24 P1-1：Boss 镜头硬约束顶部边界（紧贴 Boss 血条下方）
      HARD_CLAMP_Y_BOTTOM: 355, // v2.24 P1-1：Boss 镜头硬约束底部边界（避开底栏武器与大招按钮）
      ARENA_TETHER_PULL_SPEED: 320, // 超过决战软半径时的平滑回拉速度
      MAX_DASH_END_DIST_FROM_PLAYER: 265, // 限制冲锋终点在可见视口边缘收招，不冲出屏幕外
      EDGE_ARROW_MARGIN_X: 56, // v2.24 P1-1：Boss 贴近或越过安全视口边距时自动亮起猩红离屏/边缘指引箭头
      EDGE_ARROW_MARGIN_TOP: 96,
      EDGE_ARROW_MARGIN_BOTTOM: 88,
      MAX_NORMAL_MOBS_DURING_BOSS_LOW_PERF: 16, // v2.13：移动端/1档 Boss 战保持 16 只持续小怪压力（由 VFX 预算稳帧）
      MAX_NORMAL_MOBS_DURING_BOSS_SEVERE: 10, // v2.13：2 档强降载 Boss 战仍保留 10 只小怪，绝不空场
      REINFORCE_INTERVAL_P1: 9.0, // v2.13：Boss 一阶段每 9s 检查外围补援，杜绝小怪清光空场
      REINFORCE_INTERVAL_P2: 7.5, // Boss 二阶段每 7.5s 检查外围补援
      REINFORCE_MIN_RATIO: 0.65, // 场上小怪低于上限 65% 时触发外围补援小队
      REINFORCE_BATCH_P1: 4,
      REINFORCE_BATCH_P2: 5,
      REINFORCE_RADIUS_MIN: 210,
      REINFORCE_RADIUS_MAX: 285,
      SPAWN_PLAYER_HEAL_RATIO: 0.22, // v2.25：Boss 登场低血温和托底 22%（上限 72%，既防残血暴毙又避免随机流免费满血躺赢）
      SPAWN_PLAYER_HEAL_MAX_RATIO: 0.72,
      SPAWN_PLAYER_SHIELD_SECONDS: 2.0, // Boss 登场清场同步赋予 2.0 秒护盾无敌保护
      KILL_SHARDS_REWARD: 20, // 斩杀关底 Boss 固定战利品：+20 猫神外观碎片
      KILL_BANNER_TITLE: '👑 关底 Boss 斩杀！',
      KILL_BANNER_SUB: '「{bossName}」轰然倒下！获得 +20 猫神碎片战利品！',
      MAX_HP: 4800, // v2.8：基础血量 4800（配温和武器等级缩放与漏桶，成型构筑 >=30s 决战，弱构筑明显更久且承压更高）
      BASE_MAX_HP_CAP: 6000, // v2.9：第 1 关 Boss 缩放封顶 <= 6000（后续关卡按 bossHpMult 等比缩放）
      DYNAMIC_HP_START_LEVEL: 14,
      DYNAMIC_HP_PER_LEVEL: 0.06,
      WEAPON_LV_HP_START: 12, // 总武器等级超过 12 级起每级 +6%（让高构筑显著拉开与随机散装的击杀耗时差）
      WEAPON_LV_HP_PER_LV: 0.06,
      WEAPON_LV_HP_MAX_MULT: 1.65,
      MAX_DPS_RATIO_PER_SEC: 0.0245, // v2.25：成型构筑 31~35s 斩杀（>=30s），随机散装拖慢吃更多机制轮次
      OVERFLOW_DAMAGE_MULT: 0.08,
      GROUND_DOT_DAMAGE_RESIST: 0.30, // 对冰霜/火海/雷电网地面 DoT 具备 30% 减伤抗性
      VFX_DIM_RADIUS_MULT: 2.15, // 靠近 Boss 碰撞区时的地面特效降透明检测半径倍率
      VFX_DIM_ALPHA_MULT: 0.58, // v2.18：Boss 位于第 6 层天然压过地面特效，温和降至 0.58 兼顾清晰度与 Boss 轮廓
      RADIUS: 42,
      SPEED_P1: 90,
      SPEED_P2: 108,
      CONTACT_DAMAGE: 16,
      EXP_VALUE: 25,
      // v2.23 P0-2：Boss 战滑动窗口爆发伤害保护（3.6s 内掉血超 24% 后减伤 50%、硬封顶 34%，受击同步清 78px 重叠弹幕防连段瞬秒）
      BURST_DAMAGE_GUARD: {
        ENABLED: true,
        WINDOW_SECONDS: 3.6,
        SOFT_CAP_HP_RATIO: 0.24,
        HARD_CAP_HP_RATIO: 0.34,
        SOFT_MITIGATION_MULT: 0.50,
        HIT_PROJECTILE_CLEAR_RADIUS: 78
      },
      KNOCKBACK_RESIST: 0.14,
      ANIM_FREQ: 5.2,
      BOB_AMP: 3.4,
      SQUASH_AMP: 0.055,
      VICTORY_DELAY: 0.60, // 击杀 Boss 后 0.6 秒震屏/粒子大爆发演出再弹出结算
      SPAWN_CLEAR_RADIUS: 250, // Boss 登场瞬间清空主角周围 250px 贴脸小怪
      SPAWN_KNOCKBACK_RADIUS: 420, // Boss 登场瞬间将 250~420px 内残余小怪强力震退
      SPAWN_KNOCKBACK_DIST: 135,
      MAX_NORMAL_MOBS_DURING_BOSS: 24, // Boss 战期间场上存量普通小怪上限 24 只，持续压迫又不遮挡 Boss
      BOSS_FIGHT_SPAWN_RATE_MULT: 0.60, // v2.13：Boss 战期间持续稳定补刷，防止清光空场
      DUEL_SPAWN_RATE_MULT: 0.50, // 进入 BOSS 决战后仍保持持续小怪流动
      DUEL_TARGET_COUNT_CAP: 24, // BOSS 决战阶段普通小怪同屏上限与 Boss 战一致（24 只）
      DEATH_SPARK_COUNT: 48,
      DEATH_SPARK_COLOR: '#FF84B2',
      DEATH_GOLD_SPARK_COLOR: '#FFE678',

      // Boss 周期性蓄力充能红框危险带高速冲锋（v1.9：二阶段冲锋频率降 15%，蓄力预警增加 0.15s 提升手动走位容错）
      CHARGE: {
        INITIAL_COOLDOWN: 2.0,
        COOLDOWN_P1: 4.0,
        COOLDOWN_P2: 3.65, // v2.23 P0-2：二阶段冲锋节奏略放缓至 3.65s，避免连环冲锋伤害尖峰
        MIN_TRIGGER_RANGE: 55,
        TRIGGER_RANGE: 440,
        WINDUP_DURATION: 1.10, // 原 0.95s -> 1.10s（红线冲锋蓄力预警时长 +0.15s）
        TRACK_PLAYER_UNTIL_PROGRESS: 0.34, // v2.16 P1-2：蓄力前 34% 追踪微调方向，后 66% 锁死保证可走位躲避
        DASH_SPEED: 545,
        DASH_DURATION: 0.62,
        WINDUP_SHAKE_AMP: 3.6,
        WINDUP_SHAKE_FREQ: 52,
        DASH_STRETCH_X: 1.24,
        DASH_SQUASH_Y: 0.80,
        TELEGRAPH_ZONE_WIDTH: 68, // 收窄贴合 Boss 有效冲锋走廊，避免铺满屏幕遮挡走位信息
        TELEGRAPH_BORDER_WIDTH: 2.8,
        TELEGRAPH_BG_COLOR: 'rgba(255, 22, 60, 0.18)',
        TELEGRAPH_CHARGE_COLOR: 'rgba(255, 34, 72, 0.40)',
        TELEGRAPH_FRONT_COLOR: 'rgba(255, 226, 232, 1.0)',
        TELEGRAPH_BORDER_GLOW: 'rgba(255, 42, 82, 0.52)',
        TELEGRAPH_BORDER_COLOR: 'rgba(255, 96, 126, 1.0)',
        TELEGRAPH_PULSE_COLOR: 'rgba(255, 242, 245, 1.0)',
        TELEGRAPH_RING_COLOR: 'rgba(255, 72, 104, 0.95)'
      },

      // v2.25 P0-3：关底 Boss 远程暗影弹幕（可清晰走位闪避；提高单发威慑让走位/构筑深度真正拉开 3★ 差距）
      PROJECTILES: {
        ENABLED: true,
        INITIAL_COOLDOWN: 2.5,
        COOLDOWN_P1: 4.0,
        COOLDOWN_P2: 3.5,
        VOLLEY_COUNT_P1: 3,
        VOLLEY_COUNT_P2: 5,
        FAN_SPREAD_RAD: 0.37,
        SPEED_P1: 210,
        SPEED_P2: 235,
        HOMING_TURN_RATE: 1.12,
        HOMING_DURATION: 1.05,
        RADIUS: 9.2,
        LIFE_SECONDS: 3.6,
        BASE_DAMAGE: 9,
        STAGE_DAMAGE_STEP: 0.03,
        CORE_COLOR: '#FFF2F8',
        MID_COLOR: '#FF4B8B',
        RING_COLOR: '#FFD866',
        HOMING_COLOR: '#C86CFF'
      },

      // v2.25 P0-3：Boss 二阶段专属记忆点技能「暗影环爆」（1.05s 红圈蓄力预警 -> 范围冲击 + 8 向慢速环弹，完全可走位躲避，死亡瞬清）
      RING_NOVA: {
        ENABLED: true,
        INITIAL_COOLDOWN: 1.8,
        COOLDOWN: 6.4,
        WINDUP_DURATION: 1.05,
        RADIUS: 150,
        DAMAGE: 18,
        ORB_COUNT: 8,
        ORB_SPEED: 188,
        ORB_DAMAGE: 10,
        ORB_RADIUS: 8.8,
        ORB_LIFE: 3.2,
        FILL_COLOR: 'rgba(255, 26, 70, 0.16)',
        CHARGE_COLOR: 'rgba(255, 42, 86, 0.36)',
        BORDER_COLOR: 'rgba(255, 92, 128, 0.98)'
      },

      // 血量降至 50% 以下触发二阶段：激活 28% 减伤护盾 + 冲锋收招 2.2s 破防爆发窗口 + 最后 12% 终结斩杀提速（绝不磨 60s）
      PHASE2: {
        HP_RATIO_THRESHOLD: 0.5,
        DAMAGE_REDUCTION: 0.28,
        HIGH_STAGE_DAMAGE_START: 6, // v2.15 P0-2：第 6 关起 Boss 二阶段接触伤害下调 10%
        HIGH_STAGE_DAMAGE_MULT: 0.90,
        ROAR_ARMOR_DURATION: 2.6,
        ROAR_ARMOR_REDUCTION: 0.48,
        BURST_WINDOW: {
          ENABLED: true,
          DURATION: 2.2,
          DAMAGE_MULT: 1.30,
          BUCKET_CAP_MULT: 1.45,
          FLOAT_TEXT: '⚡ 破防 +30%！'
        },
        SHIELD_COLOR: 'rgba(182, 54, 148, 0.34)',
        SHIELD_RIM_COLOR: 'rgba(255, 92, 168, 0.80)',
        SHIELD_CORE_COLOR: 'rgba(255, 184, 224, 0.56)',
        SUMMON_COUNT: 8, // 原 10 -> 8（二阶段单次召唤影卫下调）
        MAX_NORMAL_MOBS: 21, // 原 25 -> 21（二阶段场上影卫上限下调 16%）
        SUMMON_RADIUS_MIN: 76,
        SUMMON_RADIUS_MAX: 132,
        CHARGER_RATIO: 0.25,
        BURST_WAVE_RADIUS: 210,
        BURST_WAVE_DURATION: 0.58,
        BURST_SPARK_COUNT: 22,
        BURST_SPARK_COLOR: '#FF5C8D'
      },

      // v2.25 P0-3：第 1 关 Boss 记忆点节奏校准（成型构筑击杀稳控 31~35s >= 30s，随机散装显著拖慢吃更多机制）
      STAGE1_PACE: {
        ENABLED: true,
        DPS_BUCKET_MULT: 0.98,
        PHASE2_DAMAGE_REDUCTION: 0.24,
        ROAR_ARMOR_DURATION: 1.9,
        EXECUTE_HP_RATIO: 0.16,
        EXECUTE_DAMAGE_MULT: 1.40,
        EXECUTE_BUCKET_MULT: 1.78
      },

      // v2.24 最后 18% 残血终结斩杀段（第 1 关提前至 28%）：破盾 + 漏桶放宽 2.1x + 伤害 1.42x，爽快收尾绝不拖磨
      EXECUTE_SURGE: {
        ENABLED: true,
        HP_RATIO_THRESHOLD: 0.18,
        DAMAGE_MULT: 1.42,
        BUCKET_CAP_MULT: 2.10,
        BANNER_TITLE: '🔥 终结斩杀时刻！',
        BANNER_SUBTITLE: '{bossName} 护盾破碎！全力集火一举斩杀！'
      },

      // 10 秒倒计时预警、出场与二阶段醒目提示横幅（支持 {bossName} 替换当前关卡 Boss 称号）
      BANNER: {
        DURATION: 2.8,
        WARNING_DURATION: 2.5,
        WARNING_TITLE: '警告：{bossName} 10 秒后降临！',
        WARNING_SUBTITLE: '准备走位清场，击败关底 Boss 即可通关！',
        SPAWN_TITLE: '关底 Boss 降临',
        SPAWN_SUBTITLE: '「{bossName}」现身！亲手击败它方可通关！',
        PHASE2_TITLE: '{bossName} · 狂暴二阶段',
        PHASE2_SUBTITLE: '暗影护盾开启（减伤 28%），小心高频红线冲锋！',
        DUEL_TITLE: 'BOSS 最终决战',
        DUEL_SUBTITLE: '倒计时归零，全力斩杀「{bossName}」赢取通关！'
      },

      // 底层暗影波纹与独立高对比造型配色（常驻亮红/金外描边 + 脚下脉冲危险红圈）
      WAVE_FILL_COLOR: 'rgba(182, 42, 92, 0.16)',
      WAVE_STROKE_COLOR: 'rgba(255, 92, 138, 0.72)',
      VISUAL: {
        OUTLINE_P1: '#FF6B7B',
        OUTLINE_P2: '#FF2E54',
        OUTLINE_GOLD_RIM: '#FFE270',
        OUTLINE_WIDTH: 4.4,
        DANGER_RING_COLOR: 'rgba(255, 58, 88, 0.92)',
        DANGER_RING_GOLD: 'rgba(255, 224, 104, 0.84)',
        DANGER_RING_FILL: 'rgba(255, 36, 72, 0.16)',
        DANGER_RING_RADIUS_MULT: 1.38,
        DANGER_RING_PULSE_FREQ: 6.2,
        FUR_DARK: '#1A1128',
        FUR_MID: '#2C1B44',
        FUR_HIGHLIGHT: '#472D6B',
        EAR_INNER: '#9C2756',
        CROWN_GOLD: '#FFD35C',
        CROWN_SHADOW: '#B87616',
        CROWN_GEM: '#FF3E68',
        EYE_P1: '#FFCA4B',
        EYE_P2: '#FF365E',
        PUPIL_COLOR: '#15081F',
        STRIPE_COLOR: '#120A1E',
        WHISKER_COLOR: 'rgba(218, 178, 255, 0.62)',
        AURA_P1: 'rgba(255, 76, 118, 0.36)',
        AURA_P2: 'rgba(255, 42, 86, 0.56)',
        DASH_TRAIL: 'rgba(255, 58, 102, 0.34)'
      }
    },

    // 停顿点模拟激励与关卡通关三星评级配置（不打扰局内战斗心流）
    RESULT_INCENTIVE: {
      STAR_3_MIN_HP_RATIO: 0.40, // 3 星条件：通关 + 未使用复活 + 终局血量 >= 40%
      MAX_BLESSING_PER_RUN: 1, // 结算页每局限领 1 次下局赐福（下局开局免费三选一）
      BLESSING_AD_DURATION: 0.5,
      DOUBLE_REWARD_ENABLED: false // v2.15 P2：结算翻倍激励位预留开关，默认关闭零额外广告打扰
    },

    // v2.2 失败结算页针对性复盘提示配置（Boss 剩余 > 50% 禁用「仅剩/下次一定」并给出被动陷阱诊断）
    RESULT_REVIEW: {
      BOSS_NEAR_KILL_PCT: 20, // Boss 剩余 <= 20% 时才允许用「仅剩 / 只差最后一口气」
      BOSS_PHASE2_PCT: 50, // Boss 剩余 <= 50%（已进二阶段）
      EARLY_DEFEAT_SECONDS: 60, // 开局前 60 秒内阵亡提示
      LOW_WEAPON_MAX_LV: 3, // 最高武器等级 < 3 时提示集中升级
      TIPS: {
        BOSS_NEAR_KILL: '只差最后一口气！优先升级核心输出或留大招斩杀二阶段',
        BOSS_PHASE2: '已打进二阶段！留意红线冲锋走位，把大招留到护盾期集中爆发',
        BOSS_PHASE1: '主力武器输出成型偏慢：优先把 2 把核心武器冲至 Lv.4~5 满级觉醒',
        BOSS_PHASE1_SURVIVE: '主力火力已成型！留意 Boss 红线冲锋节奏，把大招留作危急保命与爆发',
        PASSIVE_TRAP: '本局非输出被动占比偏高：升级优先拿武器与攻速卡，再补磁吸/生命',
        EARLY_SWARM: '前期承压偏高：开局先绕圈拾取经验豆，优先强化飞剑或冰霜保命',
        UNFOCUSED_BUILD: '火力偏分散：升级优先把 1~2 把核心武器拉到 Lv.4~5 质变',
        PRE_BOSS_SURVIVE: '即将迎来关底 Boss！低血时留意坦克小鱼干与宝箱回复，留好大招进场'
      }
    },

    // 死亡模拟看广告复活配置（v2.15 P0-2：50%血 + 3秒无敌 + 清怪/预警/影卫，且复活后 5 秒禁弹）
    REVIVE: {
      MAX_USES: 1,
      HP_RESTORE_RATIO: 0.50, // P0-2：复活恢复 50% 最大生命（选清怪+3s无敌，不做无脑满血重置）
      INPUT_GUARD_SECONDS: 0.50, // v2.23 P2：复活弹窗弹出前 0.50s 禁误触，防残血操作瞬间误点放弃复活
      CLEAR_MOBS_ENABLED: true,
      POST_REVIVE_MODAL_LOCK_SECONDS: 5.0, // P0-1：复活后 5 秒内禁止弹出任何宝箱/升级窗
      AD_LOAD_DURATION: 0.5, // 点击后模拟 0.5 秒加载
      INVULN_DURATION: 3.0, // 复活后 3.0 秒无敌保护
      CLEAR_RADIUS: 245, // 清空主角周围小怪范围
      BOSS_SAFE_DISTANCE: 220, // 复活时将贴身 Boss 推至安全距离外（不清空 Boss）
      CLEAR_ALL_CHARGER_TELEGRAPHS: true, // 复活瞬间彻底清除全屏敌方冲锋预警与冲锋态
      CLEAR_BOSS_SUMMONED_MINIONS: true, // 复活瞬间彻底清除全屏 Boss 召唤影卫
      INTERRUPT_BOSS_CHARGE: true, // 复活瞬间无论距离均打断 Boss 当前冲锋预警/冲锋
      BOSS_POST_REVIVE_CHARGE_COOLDOWN: 2.4, // 复活后 Boss 短暂暂缓下一次冲锋，避免二次被秒
      WAVE_RADIUS: 260,
      WAVE_DURATION: 0.58,
      WAVE_FILL_COLOR: 'rgba(94, 242, 168, 0.16)',
      WAVE_STROKE_COLOR: 'rgba(148, 255, 198, 0.78)',
      SPARK_COUNT: 22,
      SPARK_COLOR: '#8EFFC4'
    },

    // 回血药与低血小鱼干掉落配置（v2.14：血量 >=68% 时不刷多余血瓶防全程满血，低血 <55% 仍保底小鱼干稳保 40~70% 健康终局血量）
    POTION: {
      DROP_CHANCE: 0.015,
      DROP_MAX_HP_RATIO: 0.68, // 玩家血量 >=68% 时普通怪不再额外掉落血瓶，消除 90%+ 满血无压感
      DROP_BOSS_MULT: 0.08, // v2.25：Boss 战期间大幅收敛杂兵血瓶掉率（8%），杜绝随机硬吃机制靠刷血瓶满血拿三星
      MAX_GROUND_POTIONS: 20,
      HEAL_AMOUNT: 25,
      DROP_SCATTER_RADIUS: 14,
      RECOIL_DURATION: 0.11,
      RECOIL_SPEED: 135,
      PULL_INITIAL_SPEED: 240,
      PULL_ACCELERATION: 1680,
      PULL_MAX_SPEED: 900,
      COLLECT_RADIUS: 24,
      BOB_FREQ: 4.2,
      BOB_AMP: 2.4,
      SPARK_COUNT: 8,
      SPARK_COLOR: '#6EFFA8',
      // v2.25 低血续航：前 48s 保 37s 血量 >= 60% 参考线（24s 起血 < 65% 触发小鱼干兜底），常规血 < 55% 杀坦克/精英 22% 掉小鱼干
      LOW_HP_FISH_DROP: {
        ENABLED: true,
        HP_RATIO_THRESHOLD: 0.55,
        DROP_CHANCE: 0.22,
        HEAL_AMOUNT: 22,
        ELIGIBLE_ENEMY_TYPES: ['tank', 'elite'],
        PITY_ENABLED: true,
        PITY_START_ELAPSED: 24,
        EARLY_PITY_END_ELAPSED: 48,
        EARLY_PITY_HP_RATIO_THRESHOLD: 0.68,
        PITY_HP_RATIO_THRESHOLD: 0.55,
        PITY_KILLS_REQUIRED: 22,
        PITY_COOLDOWN_SECONDS: 11,
        SPARK_COLOR: '#FFD57A',
        VISUAL: {
          WIDTH: 22,
          HEIGHT: 13,
          SPRITE_SCALE: 2,
          BODY_COLOR: '#FFAD42',
          HIGHLIGHT_COLOR: '#FFF1B8',
          RIM_COLOR: '#6E3208',
          TAIL_COLOR: '#F07E26',
          EYE_COLOR: '#24120A',
          GLOW_COLOR: 'rgba(255, 206, 98, 0.44)'
        }
      },
      VISUAL: {
        RADIUS: 10,
        SPRITE_SCALE: 2,
        BODY_COLOR: '#2BD978',
        HIGHLIGHT_COLOR: '#A8FFD0',
        RIM_COLOR: '#0E4E2B',
        CROSS_COLOR: '#FFFFFF',
        GLOW_COLOR: 'rgba(84, 245, 152, 0.38)',
        CORK_COLOR: '#F2C17A'
      }
    },

    // 第 6 层：偏移伤害飘字与回血绿字配置（全走对象池，绝不遮挡主角）
    DAMAGE_TEXT: {
      CRIT_CHANCE: 0.16,
      CRIT_MULTIPLIER: 1.6,
      LIFETIME: 0.62,
      CRIT_LIFETIME: 0.78,
      ULT_LIFETIME: 0.84,
      HEAL_LIFETIME: 0.82,
      DRIFT_VX_MIN: 18,
      DRIFT_VX_MAX: 44,
      RISE_SPEED: 62,
      CRIT_RISE_SPEED: 78,
      HEAL_RISE_SPEED: 54,
      GRAVITY: 54,
      OFFSET_Y: -16,
      SAFE_PLAYER_OFFSET_X: 28,
      SAFE_PLAYER_OFFSET_Y: -36,
      MAX_ULT_TEXTS_PER_CAST: 18,
      NORMAL_TEXT_SOFT_CAP: 14, // 普通小额飘字软上限，池内预留至少 10 槽给暴击/Boss/大招/回血
      FONT_FAMILY: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      NORMAL: { size: 15, color: '#FFF7E6', stroke: '#191426', strokeWidth: 3.2 },
      BOSS_NORMAL: { size: 18, color: '#FFE8B6', stroke: '#3B1018', strokeWidth: 3.8 },
      CRIT: { size: 26, color: '#FFD84D', stroke: '#4A1908', strokeWidth: 4.8 },
      ULTIMATE: { size: 26, color: '#FF9F45', stroke: '#3D0F10', strokeWidth: 4.8 },
      HEAL: { size: 19, color: '#6EFFA8', stroke: '#0C3B22', strokeWidth: 3.8 }
    },

    // WebAudio 程序化音效合成（v2.17：7 套主动技能 + 哈气清波专属三段式音效 + 战斗反馈 + 国风五声程序化 BGM；0 KB 外链）
    AUDIO: {
      DEFAULT_MUTED: false,
      DEFAULT_BGM_ENABLED: true,
      MASTER_GAIN: 0.38,
      SFX_GAIN: 1.0,
      BGM_GAIN: 0.30, // 背景音乐相对主音量比例，轻快耐听不盖技能打击音
      BGM_DUCK_MULT: 0.32, // 升级选卡/复活弹窗期间 BGM 柔降比例
      BGM_LOBBY_MULT: 0.56, // 大厅轻柔五声律动比例
      BGM_BOSS_MULT: 1.12, // Boss 战高燃模式微提亮
      BGM_FADE_SEC: 0.14,
      THROTTLE_MS: 50,
      MAX_CONCURRENT_VOICES: 18, // 独立追踪 SFX 声部上限（BGM 不与技能抢声道）
      COMPRESSOR: {
        threshold: -14,
        knee: 16,
        ratio: 4.5,
        attack: 0.006,
        release: 0.16
      },
      KILL: {
        throttleMs: 50,
        duration: 0.068,
        startFreq: 260,
        endFreq: 88,
        gain: 0.24,
        clickFreq: 980,
        clickGain: 0.09
      },
      EXP: {
        throttleMs: 50,
        duration: 0.085,
        baseFreq: 660,
        pitchStepSemitones: 1.0,
        maxComboSteps: 14,
        comboResetMs: 480,
        gain: 0.18
      },
      POTION: {
        throttleMs: 60,
        duration: 0.16,
        freq1: 587.33,
        freq2: 880,
        gain: 0.20
      },
      CHEST: {
        throttleMs: 120,
        notes: [659.25, 880.0, 1174.66, 1567.98],
        stepDelay: 0.055,
        noteDuration: 0.24,
        gain: 0.23
      },
      LEVEL_UP: {
        throttleMs: 120,
        notes: [523.25, 659.25, 783.99, 1046.5],
        stepDelay: 0.065,
        noteDuration: 0.26,
        gain: 0.22
      },
      VICTORY: {
        throttleMs: 300,
        notes: [587.33, 739.99, 880.0, 1174.66, 1479.98],
        stepDelay: 0.085,
        noteDuration: 0.36,
        gain: 0.24
      },
      DEFEAT: {
        throttleMs: 300,
        notes: [440.0, 392.0, 329.63, 293.66],
        stepDelay: 0.13,
        noteDuration: 0.34,
        gain: 0.20
      },
      // v2.18 重做「哈气清波」三段式仙侠元气光波音效（去刺耳白噪与电钻锯齿：清澈双声聚能 -> 厚实低频+金光五声和弦爆冲 -> 温润脉动圣光流扫射）
      ULTIMATE: {
        throttleMs: 150,
        chargeDuration: 0.13,
        beamDuration: 2.0,
        // 阶段1：清亮五度双声聚能滑音 + 极轻柔呼气风声
        breathDuration: 0.12,
        breathFilterStart: 1550,
        breathFilterEnd: 2350,
        breathQ: 1.0,
        breathGain: 0.10,
        chargeLowStart: 392.0,
        chargeLowEnd: 783.99,
        chargeHighStart: 587.33,
        chargeHighEnd: 1174.66,
        chargeGain: 0.17,
        // 阶段2：清波喷发饱满低频冲波 + 仙侠金光五声和弦绽放
        burstSubStart: 175,
        burstSubEnd: 50,
        burstSubDuration: 0.28,
        burstSubGain: 0.34,
        burstChordNotes: [587.33, 880.0, 1174.66],
        burstChordStep: 0.016,
        burstChordDuration: 0.34,
        burstChordGain: 0.15,
        // 阶段3：2.0s 温润双失谐和声光柱（低通柔化）+ 丝滑纯正弦扫射流光 + 柔和微风气浪
        beamRootFreq: 146.83, // D3
        beamOctaveFreq: 293.66, // D4
        beamDetuneFreq: 296.8, // +3.14Hz 产生温润澎湃的能量呼吸脉动
        beamLowpassFreq: 720,
        beamRootGain: 0.20,
        beamHarmonicGain: 0.11,
        sweepBaseFreq: 587.33, // D5 丝滑纯正弦扫射光流
        sweepGain: 0.085,
        sweepBoostCap: 293, // 甩动最快时丝滑滑升至 A5 (880Hz)
        sweepFactor: 42,
        windLowpassFreq: 1350,
        windGain: 0.075,
        // 兼容旧版 Boss 死亡低频冲击音（playUltimate）
        duration: 0.52,
        subStartFreq: 135,
        subEndFreq: 34,
        subGain: 0.42,
        noiseDuration: 0.38,
        noiseFilterStart: 620,
        noiseFilterEnd: 110,
        noiseGain: 0.20,
        // v2.19 6 款皮肤大招清波音色变体（全纯 sine/triangle 柔和合成，零刺耳锯齿波）
        SKIN_AUDIO: {
          default: { subStart: 175, subEnd: 50, chord: [587.33, 880.0, 1174.66], chordStep: 0.022, noiseFreq: 1850, noiseGain: 0.12 },
          assassin: { subStart: 155, subEnd: 42, chord: [440.0, 659.25, 1318.51], chordStep: 0.015, noiseFreq: 2650, noiseGain: 0.14 },
          chef: { subStart: 165, subEnd: 56, chord: [523.25, 783.99, 1046.5], chordStep: 0.028, noiseFreq: 2100, noiseGain: 0.17 },
          fortune: { subStart: 185, subEnd: 54, chord: [659.25, 880.0, 1174.66, 1567.98], chordStep: 0.020, noiseFreq: 1600, noiseGain: 0.09 },
          astro: { subStart: 145, subEnd: 46, chord: [493.88, 739.99, 1108.73, 1479.98], chordStep: 0.024, noiseFreq: 1350, noiseGain: 0.10 },
          mecha: { subStart: 190, subEnd: 38, chord: [392.0, 783.99, 1174.66], chordStep: 0.014, noiseFreq: 2400, noiseGain: 0.13 },
          taoist: { subStart: 160, subEnd: 48, chord: [587.33, 739.99, 880.0, 1318.51], chordStep: 0.024, noiseFreq: 1750, noiseGain: 0.10 }
        }
      },
      // 7 套主动技能专属 WebAudio 音效配置
      SKILLS: {
        orbitSword: {
          throttleMs: 135,
          duration: 0.082,
          startFreq: 1380,
          endFreq: 860,
          overtoneMult: 1.98,
          maxOvertoneMult: 2.5,
          gain: 0.13,
          overtoneGain: 0.075,
          maxBonusGain: 0.06,
          slashDuration: 0.048,
          slashFilterFreq: 2900,
          slashQ: 2.2,
          slashGain: 0.075
        },
        chainLightning: {
          throttleMs: 95,
          arcDuration: 0.115,
          arcFreqs: [1920, 740, 1580, 460],
          arcGain: 0.15,
          crackleDuration: 0.095,
          crackleFilterFreq: 3600,
          crackleQ: 1.5,
          crackleGain: 0.14,
          thunderDuration: 0.28,
          thunderStartFreq: 150,
          thunderEndFreq: 42,
          thunderFilterStart: 540,
          thunderFilterEnd: 110,
          thunderGain: 0.28,
          thunderNoiseDur: 0.24,
          thunderNoiseGain: 0.20
        },
        frostNova: {
          throttleMs: 160,
          chimeNotes: [1567.98, 2093.0, 2637.02],
          chimeStep: 0.022,
          chimeDuration: 0.24,
          chimeGain: 0.14,
          shatterDuration: 0.20,
          shatterFilterStart: 4200,
          shatterFilterEnd: 1850,
          shatterQ: 1.8,
          shatterGain: 0.13,
          spikeStartFreq: 420,
          spikeEndFreq: 165,
          spikeDuration: 0.14,
          spikeGain: 0.16
        },
        fireball: {
          castThrottleMs: 110,
          castDuration: 0.095,
          castStartFreq: 290,
          castEndFreq: 540,
          castGain: 0.12,
          castNoiseFreqStart: 680,
          castNoiseFreqEnd: 1520,
          castNoiseGain: 0.11,
          explodeThrottleMs: 95,
          explodeDuration: 0.21,
          explodeStartFreq: 175,
          explodeEndFreq: 48,
          explodeGain: 0.22,
          explodeNoiseDur: 0.22,
          explodeNoiseStart: 980,
          explodeNoiseEnd: 210,
          explodeNoiseGain: 0.17,
          meteorThrottleMs: 110,
          meteorDuration: 0.32,
          meteorStartFreq: 132,
          meteorEndFreq: 34,
          meteorGain: 0.30,
          meteorNoiseDur: 0.30,
          meteorNoiseStart: 1200,
          meteorNoiseEnd: 160,
          meteorNoiseGain: 0.23
        },
        goldChakram: {
          throttleMs: 140,
          duration: 0.23,
          startFreq: 490,
          peakFreq: 860,
          endFreq: 540,
          gain: 0.15,
          maxRingFreq: 1568,
          maxRingGain: 0.08,
          whooshFilterStart: 920,
          whooshFilterPeak: 2350,
          whooshFilterEnd: 1150,
          whooshQ: 2.3,
          whooshGain: 0.13
        },
        starTalisman: {
          castThrottleMs: 120,
          castNotes: [987.77, 1318.51, 1567.98],
          castStep: 0.030,
          castDuration: 0.12,
          castGain: 0.13,
          hitThrottleMs: 110,
          hitDuration: 0.10,
          hitStartFreq: 920,
          hitEndFreq: 1480,
          hitPopFreqStart: 390,
          hitPopFreqEnd: 170,
          hitGain: 0.12
        },
        jadeLotus: {
          castThrottleMs: 160,
          castNotes: [587.33, 880.0, 1174.66],
          castStep: 0.036,
          castDuration: 0.30,
          castGain: 0.14,
          bloomThrottleMs: 140,
          bloomSubStart: 220,
          bloomSubEnd: 74,
          bloomSubDur: 0.23,
          bloomSubGain: 0.20,
          bloomNotes: [659.25, 987.77, 1318.51],
          bloomStep: 0.026,
          bloomNoteDur: 0.24,
          bloomGain: 0.15
        }
      },
      // 纯 WebAudio 国风五声程序化 BGM 调度器配置（大厅 / 战斗 / Boss 战三态自动无缝切换）
      BGM: {
        SCHEDULER_INTERVAL_MS: 55,
        LOOKAHEAD_SEC: 0.14,
        LEAD_LPF_FREQ: 2650,
        BOSS_LEAD_LPF_FREQ: 2150,
        BASS_LPF_FREQ: 460,
        KICK_START_FREQ: 124,
        KICK_END_FREQ: 44,
        KICK_DUR: 0.085,
        HAT_HPF_FREQ: 6400,
        CLAP_BPF_FREQ: 1850,
        LOBBY: {
          bpm: 86,
          leadGain: 0.15,
          bassGain: 0.13,
          arpGain: 0.06,
          percGain: 0.0,
          leadWave: 'triangle',
          leadDecay: 0.34,
          lead: [
            74, 0, 0, 78, 81, 0, 78, 0,  76, 0, 74, 0, 69, 0, 0, 0,
            71, 0, 74, 0, 76, 0, 78, 0,  81, 0, 78, 0, 74, 0, 0, 0
          ],
          bass: [
            50, 0, 0, 0, 0, 0, 57, 0,    45, 0, 0, 0, 0, 0, 52, 0,
            47, 0, 0, 0, 0, 0, 54, 0,    50, 0, 0, 0, 57, 0, 0, 0
          ],
          arp: [
            62, 0, 66, 0, 69, 0, 66, 0,  57, 0, 64, 0, 69, 0, 64, 0,
            59, 0, 62, 0, 66, 0, 62, 0,  62, 0, 66, 0, 69, 0, 66, 0
          ],
          kick: [],
          hat: []
        },
        BATTLE: {
          bpm: 124,
          leadGain: 0.21,
          bassGain: 0.22,
          arpGain: 0.085,
          percGain: 0.14,
          leadWave: 'triangle',
          leadDecay: 0.20,
          lead: [
            74, 0, 78, 0, 81, 0, 78, 76,  74, 0, 71, 0, 74, 0, 0, 0,
            76, 0, 78, 0, 81, 0, 83, 0,   81, 0, 78, 76, 78, 0, 0, 0,
            86, 0, 83, 0, 81, 0, 78, 0,   81, 0, 78, 76, 74, 0, 71, 0,
            74, 0, 76, 0, 78, 0, 81, 0,   78, 0, 76, 0, 74, 0, 0, 0
          ],
          bass: [
            50, 0, 0, 50, 57, 0, 50, 0,   50, 0, 0, 50, 57, 0, 50, 0,
            43, 0, 0, 43, 50, 0, 43, 0,   45, 0, 0, 45, 52, 0, 45, 0,
            47, 0, 0, 47, 54, 0, 47, 0,   42, 0, 0, 42, 49, 0, 42, 0,
            43, 0, 45, 0, 47, 0, 45, 0,   50, 0, 57, 0, 50, 0, 0, 0
          ],
          arp: [
            62, 0, 66, 0, 69, 0, 66, 0,   62, 0, 69, 0, 66, 0, 69, 0,
            59, 0, 62, 0, 67, 0, 62, 0,   61, 0, 64, 0, 69, 0, 64, 0,
            59, 0, 62, 0, 66, 0, 62, 0,   57, 0, 61, 0, 66, 0, 61, 0,
            59, 0, 62, 0, 64, 0, 69, 0,   62, 0, 66, 0, 69, 0, 0, 0
          ],
          kick: [
            1, 0, 0, 0, 0, 0, 1, 0,       1, 0, 0, 0, 0, 0, 0, 0,
            1, 0, 0, 0, 0, 0, 1, 0,       1, 0, 0, 0, 0, 0, 1, 0,
            1, 0, 0, 0, 0, 0, 1, 0,       1, 0, 0, 0, 0, 0, 0, 0,
            1, 0, 0, 0, 1, 0, 0, 0,       1, 0, 0, 0, 1, 0, 1, 0
          ],
          hat: [
            0, 0, 1, 0, 2, 0, 1, 0,       0, 0, 1, 0, 2, 0, 1, 1,
            0, 0, 1, 0, 2, 0, 1, 0,       0, 0, 1, 0, 2, 0, 1, 0,
            0, 0, 1, 0, 2, 0, 1, 0,       0, 0, 1, 0, 2, 0, 1, 1,
            0, 0, 1, 0, 2, 0, 1, 0,       0, 0, 1, 0, 2, 1, 0, 1
          ]
        },
        BOSS: {
          bpm: 142,
          leadGain: 0.23,
          bassGain: 0.26,
          arpGain: 0.095,
          percGain: 0.19,
          leadWave: 'sawtooth',
          leadDecay: 0.16,
          lead: [
            74, 0, 77, 74, 81, 0, 79, 0,  77, 0, 74, 72, 74, 0, 0, 0,
            70, 0, 74, 0, 77, 0, 79, 0,   81, 0, 79, 77, 79, 0, 0, 0,
            86, 0, 84, 81, 86, 0, 84, 0,  81, 0, 79, 77, 81, 0, 0, 0,
            79, 0, 77, 0, 76, 0, 79, 0,   81, 0, 76, 77, 74, 0, 0, 0
          ],
          bass: [
            50, 50, 0, 50, 50, 0, 57, 0,  50, 50, 0, 50, 53, 0, 55, 0,
            46, 46, 0, 46, 46, 0, 53, 0,  48, 48, 0, 48, 55, 0, 52, 0,
            50, 50, 0, 50, 57, 0, 50, 0,  48, 48, 0, 48, 55, 0, 48, 0,
            46, 46, 0, 46, 45, 45, 0, 45, 45, 0, 49, 0, 50, 0, 0, 0
          ],
          arp: [
            62, 65, 69, 65, 62, 65, 69, 65, 62, 65, 69, 65, 62, 65, 69, 65,
            58, 62, 65, 62, 58, 62, 65, 62, 60, 64, 67, 64, 60, 64, 67, 64,
            62, 65, 69, 65, 62, 65, 69, 65, 60, 64, 67, 64, 60, 64, 67, 64,
            58, 62, 65, 62, 57, 61, 64, 69, 57, 61, 64, 69, 62, 0, 0, 0
          ],
          kick: [
            1, 0, 1, 0, 0, 0, 1, 0,       1, 0, 0, 1, 0, 0, 1, 0,
            1, 0, 1, 0, 0, 0, 1, 0,       1, 0, 0, 1, 0, 0, 1, 0,
            1, 0, 1, 0, 0, 0, 1, 0,       1, 0, 0, 1, 0, 0, 1, 0,
            1, 0, 1, 0, 1, 0, 1, 0,       1, 0, 1, 0, 1, 0, 0, 0
          ],
          hat: [
            1, 1, 2, 1, 1, 1, 2, 1,       1, 1, 2, 1, 1, 1, 2, 1,
            1, 1, 2, 1, 1, 1, 2, 1,       1, 1, 2, 1, 1, 1, 2, 1,
            1, 1, 2, 1, 1, 1, 2, 1,       1, 1, 2, 1, 1, 1, 2, 1,
            1, 1, 2, 1, 1, 1, 2, 1,       2, 1, 2, 1, 2, 0, 0, 0
          ]
        }
      }
    },

    // 粒子特效与受击反馈通用配置
    EFFECTS: {
      ENEMY_HIT_FLASH_DURATION: 0.07, // 70ms（控制在 60~80ms 以内，防大招全屏命中刺眼）
      KNOCKBACK_DAMPING: 7.5,
      HIT_SPARK_COUNT: 3,
      DEATH_SPARK_COUNT_MIN: 4, // 普通怪死亡爆散 4~6 颗简洁粒子
      DEATH_SPARK_COUNT_MAX: 6,
      EXPLOSION_SPARK_COUNT: 10,
      PARTICLE_LIFE_MIN: 0.16,
      PARTICLE_LIFE_MAX: 0.34,
      PARTICLE_SPEED_MIN: 70,
      PARTICLE_SPEED_MAX: 210,
      PARTICLE_RADIUS_MIN: 2.2,
      PARTICLE_RADIUS_MAX: 4.6,
      PARTICLE_DRAG: 5.5,
      PLAYER_HURT_SPARK_COUNT: 8,
      PLAYER_HURT_SPARK_COLOR: '#FF6B7B'
    },

    // v1.9 动态等级难度系数 + 跨关前 45s 平滑过渡（第 2 关及以后开局从上一关温和水平起步，0~45s 线性升至本关完整倍率）
    DYNAMIC_DIFFICULTY: {
      HP_START_LEVEL: 5, // Lv.6 起生效：1 + Math.max(0, playerLevel - 5) * 0.08
      HP_PER_LEVEL: 0.08,
      DAMAGE_START_LEVEL: 5, // Lv.6 起生效：1 + Math.max(0, playerLevel - 5) * 0.03
      DAMAGE_PER_LEVEL: 0.03,
      STAGE_DAMAGE_STEP: 0.06, // v2.13：每高 1 关 +6% 接触伤害（第 8 关 1.42x，保留高压同时确保纯免费构筑可通）
      SPEED_START_LEVEL: 7, // Lv.8 起生效：1 + Math.min(0.18, Math.max(0, playerLevel - 7) * 0.015)
      SPEED_PER_LEVEL: 0.015,
      SPEED_MAX_BONUS: 0.18,
      // v2.25 第 1 关首局平滑减压（0~48s 接触伤 0.52x 稳守 37s 血量 >= 60% 参考线，48~85s 0.78x，85s+ 回归 1.0x 拉开选卡实力差）
      STAGE1_OPENING_EASE: {
        ENABLED: true,
        DURATION: 85,
        EARLY_DAMAGE_END: 48,
        EARLY_DAMAGE_MULT: 0.52,
        MID_DAMAGE_MULT: 0.78,
        DENSITY_MULT: 0.84,
        DENSITY_EASE_END: 45,
        DENSITY_FULL_AT: 60
      },
      // 跨关开局平滑曲线（v2.3：0~75s 线性平滑过渡到本关完整倍率，彻底消除第 4~5 关 60~70s 硬跳涨）
      CROSS_STAGE_RAMP_ENABLED: true,
      CROSS_STAGE_RAMP_DURATION: 75, // 0~75 秒线性平滑过渡到本关完整倍率
      CROSS_STAGE_OPENING_DENSITY_FACTOR: 0.82, // 开局刷怪密度起跳：max(1.0, prevStage.spawnDensityMult * 0.82)
      CROSS_STAGE_OPENING_DAMAGE_FACTOR: 0.78, // 开局怪物伤害起跳：max(1.0, prevStageDmgMult * 0.78)
      CROSS_STAGE_OPENING_HP_FACTOR: 0.78, // 开局怪物血量起跳：max(1.0, prevStage.enemyHpMult * 0.78)
      // v2.3 第 4 关起前 75 秒渐进保护（0s 起 0.84x 密度 / 0.82x 伤害，随时间线性平滑过渡回 1.00x，无 60s 硬阶跃）
      LATE_STAGE_OPENING_START_STAGE: 4,
      LATE_STAGE_OPENING_DURATION: 75,
      LATE_STAGE_OPENING_DENSITY_MULT: 0.84,
      LATE_STAGE_OPENING_DAMAGE_MULT: 0.82,
      // v2.24 P0-2：第 6~10 关 Boss 前分段承伤平滑 + 复活后 16s 承伤过渡（覆盖终局第 9~10 关）
      HIGH_STAGE_PREBOSS_CURVE: {
        ENABLED: true,
        START_STAGE: 6,
        END_STAGE: 10,
        MID_START_SEC: 75,
        MID_DAMAGE_MULT: 0.86,
        LATE_START_SEC: 115,
        LATE_DAMAGE_MULT: 0.78,
        POST_REVIVE_BRIDGE_SECONDS: 16.0,
        POST_REVIVE_BRIDGE_DAMAGE_MULT: 0.76
      },
      // 随时间波次平滑抬升中后期压力（0~35s 严格保持 1.00 不改前期手感，60~90s 缓坡承压防暴毙，120s+ 保留后期张力）
      TIME_HP_TIMELINE: [
        { time: 0, hpMult: 1.00 },
        { time: 30, hpMult: 1.04 },
        { time: 60, hpMult: 1.24 },
        { time: 90, hpMult: 1.56 },
        { time: 120, hpMult: 1.98 },
        { time: 180, hpMult: 2.45 }
      ],
      TIME_DAMAGE_TIMELINE: [
        { time: 0, dmgMult: 1.00 },
        { time: 35, dmgMult: 1.00 },
        { time: 60, dmgMult: 1.05 },
        { time: 90, dmgMult: 1.12 },
        { time: 110, dmgMult: 1.17 },
        { time: 125, dmgMult: 1.22 },
        { time: 140, dmgMult: 1.27 },
        { time: 165, dmgMult: 1.35 }
      ],
      TIME_SPEED_TIMELINE: [
        { time: 0, speedMult: 1.00 },
        { time: 35, speedMult: 1.00 },
        { time: 60, speedMult: 1.04 },
        { time: 90, speedMult: 1.08 },
        { time: 110, speedMult: 1.11 },
        { time: 125, speedMult: 1.14 },
        { time: 140, speedMult: 1.16 },
        { time: 165, speedMult: 1.20 }
      ]
    },

    // 第 2 层与第 4 层：3 种普通怪 + 关底 Boss 基础配置（v1.7 减压校准：小怪 28HP/3伤、冲锋 95HP/8伤、坦克 240HP/10伤、Boss 3200HP/20伤）
    ENEMIES: {
      SPRITE_SCALE: 2,
      SPRITE_PADDING: 10,
      HIT_FLASH_COLOR: '#F2E9DA',

      SEPARATION: {
        PADDING: 3.5,
        STRENGTH: 360,
        MAX_PUSH: 2.6,
        MAX_NEIGHBORS: 16,
        WINDUP_RESIST_SCALE: 0.35,
        DASH_RESIST_SCALE: 0.2,
        BOSS_RESIST_SCALE: 0.18,
        PLAYER_PADDING: 4,
        PLAYER_PUSH_STRENGTH: 360,
        VIEW_CULL_PADDING: 48
      },

      CHARGER: {
        MAX_CONCURRENT_WINDUP: 3, // v2.14：最多同时 3 只普通冲锋怪蓄力画红线，杜绝 110~140s 四面封路悬崖掉血
        MIN_TRIGGER_RANGE: 58,
        TRIGGER_RANGE: 235,
        VIEW_TRIGGER_MARGIN: 16,
        WINDUP_DURATION: 0.82,
        DASH_SPEED: 465,
        DASH_DURATION: 0.54,
        COOLDOWN_DURATION: 2.4,
        INITIAL_COOLDOWN_MIN: 0.4,
        INITIAL_COOLDOWN_MAX: 1.4,
        WINDUP_SHAKE_AMP: 2.2,
        WINDUP_SHAKE_FREQ: 48,
        DASH_STRETCH_X: 1.28,
        DASH_SQUASH_Y: 0.78,
        TELEGRAPH_ZONE_WIDTH: 24, // 收窄贴合冲锋怪碰撞宽度（防宽红条遮挡怪群与经验豆）
        TELEGRAPH_BORDER_WIDTH: 1.9,
        TELEGRAPH_BG_COLOR: 'rgba(255, 28, 64, 0.15)',
        TELEGRAPH_CHARGE_COLOR: 'rgba(255, 42, 78, 0.34)',
        TELEGRAPH_SECONDARY_ALPHA: 0.42, // 多条预警重叠时次级预警条保持 42% 可辨，主预警 100% 高亮
        TELEGRAPH_FRONT_COLOR: 'rgba(255, 224, 230, 0.98)',
        TELEGRAPH_BORDER_GLOW: 'rgba(255, 46, 84, 0.44)',
        TELEGRAPH_BORDER_COLOR: 'rgba(255, 96, 124, 0.98)',
        TELEGRAPH_PULSE_COLOR: 'rgba(255, 238, 244, 1.0)',
        TELEGRAPH_RING_COLOR: 'rgba(255, 76, 102, 0.86)'
      },

      SHADOW_COLOR: 'rgba(5, 7, 14, 0.46)',
      // v2.15 P0-3：3 类普通怪脚底高对比亮色光圈配置（批量绘制零卡顿，暗色地面高可读）
      FOOT_RING_COLORS: {
        swarmFill: 'rgba(196, 108, 248, 0.24)',
        swarmStroke: 'rgba(234, 174, 255, 0.74)',
        chargerFill: 'rgba(255, 96, 68, 0.28)',
        chargerStroke: 'rgba(255, 146, 102, 0.88)',
        tankFill: 'rgba(255, 204, 78, 0.26)',
        tankStroke: 'rgba(255, 224, 118, 0.88)'
      },

      TYPES: {
        swarm: {
          key: 'swarm',
          name: '小怪',
          maxHp: 28,
          speed: 115,
          radius: 11,
          contactDamage: 4,
          expValue: 1,
          knockbackResist: 1.0,
          animFreq: 11.5,
          bobAmp: 2.6,
          squashAmp: 0.08,
          bodyColor: '#2B3354',
          highlightColor: '#485586',
          rimColor: '#131728',
          rimWidth: 2,
          eyeColor: '#8AEBFF',
          deathSparkColor: '#7CA4FF',
          eyeRadius: 2.0,
          eyeOffsetX: 3.6,
          eyeOffsetY: -1.6
        },
        tank: {
          key: 'tank',
          name: '坦克',
          maxHp: 240,
          speed: 66,
          radius: 23,
          contactDamage: 12,
          expValue: 9,
          knockbackResist: 0.52,
          animFreq: 5.4,
          bobAmp: 2.0,
          squashAmp: 0.055,
          bodyColor: '#33264A',
          highlightColor: '#56417A',
          crestColor: '#231936',
          rimColor: '#150E24',
          rimWidth: 3,
          eyeColor: '#FFB44C',
          deathSparkColor: '#B58CFF',
          eyeRadius: 3.1,
          eyeOffsetX: 7.4,
          eyeOffsetY: -3.2
        },
        charger: {
          key: 'charger',
          name: '冲锋怪',
          maxHp: 95,
          speed: 104,
          radius: 15,
          contactDamage: 10,
          expValue: 5,
          knockbackResist: 0.82,
          animFreq: 9.2,
          bobAmp: 2.4,
          squashAmp: 0.075,
          bodyColor: '#4C1F34',
          highlightColor: '#7D3254',
          hornColor: '#9E385D',
          rimColor: '#1F0A15',
          rimWidth: 2.4,
          eyeColor: '#FF4F72',
          deathSparkColor: '#FF708D',
          windupEyeColor: '#FFE3EC',
          windupAuraColor: 'rgba(255, 68, 98, 0.55)',
          dashTrailColor: 'rgba(255, 64, 100, 0.28)',
          eyeRadius: 2.5,
          eyeOffsetX: 4.9,
          eyeOffsetY: -2.0
        },
        boss: {
          key: 'boss',
          name: '暗影猫王',
          maxHp: 3960,
          speed: 90,
          radius: 42,
          contactDamage: 20,
          expValue: 25,
          knockbackResist: 0.14,
          animFreq: 5.2,
          bobAmp: 3.4,
          squashAmp: 0.055,
          deathSparkColor: '#FF84B2'
        }
      }
    },

    // 3 分钟刷怪曲线配置（v2.13：前 30s 顺畅保首升，60s+ 稳稳维持 40+ 同屏存活，110~150s 怪潮配精英波无空窗）
    SPAWN: {
      MATCH_DURATION: 180,
      START_TARGET_COUNT: 10,
      END_TARGET_COUNT: 140,
      HARD_CAP: 240,
      SPAWN_MARGIN_MIN: 46,
      SPAWN_MARGIN_MAX: 118,
      MAX_SPAWN_PER_FRAME: 10,
      OPENING_BREATHER_SECONDS: 4, // 0~4s 温和开局，4s 后即时补足怪量保前 30s 首升
      CATCHUP_RATIO_THRESHOLD: 0.82, // 存活低于目标 82% 即启动补刷，防止强构筑把屏清秃
      CATCHUP_RATE_MULT: 2.4, // 常规缺怪补刷提速 2.4 倍
      MIDLATE_FLOOR_START: 55, // 55s 起启用中后期 40+ 同屏存活托底补刷
      MIDLATE_FLOOR_COUNT: 42,
      MIDLATE_FLOOR_RATE_MULT: 3.2,
      BOSS_CATCHUP_RATIO_THRESHOLD: 0.72, // Boss 战小怪低于目标 72% 即加速补刷，杜绝空场
      BOSS_CATCHUP_RATE_MULT: 1.9,
      REPOSITION_DISTANCE: 860,
      // v2.25 P0-3：经验豆掉率温和收紧（100% -> 74% -> 56% -> 38%），稳控第 1 关局终 Lv.16~18
      SWARM_GEM_DROP_TIMELINE: [
        { time: 0, chance: 1.00 },
        { time: 50, chance: 0.74 },
        { time: 100, chance: 0.56 },
        { time: 140, chance: 0.38 }
      ],
      // v2.24 P0-2：中段 Lv.10+ 精英与冲锋怪占比抬升 + 精英暗影矢与重甲冲锋（消除 38s 零承压割草空窗，保留走位互动张力）
      MID_LV10_PRESSURE: {
        ENABLED: true,
        MIN_LEVEL: 10,
        CHARGER_WEIGHT_BONUS: 0.18,
        MIN_SWARM_WEIGHT: 0.24,
        AMBIENT_ELITE_MAX_CONCURRENT: 2,
        AMBIENT_ELITE_COOLDOWN: 13.0,
        AMBIENT_ELITE_ESCORT_CHARGERS: 2,
        AMBIENT_ELITE_HP_MULT: 1.55,
        AMBIENT_ELITE_SPEED_MULT: 1.24,
        CHARGER_HP_MULT: 1.55,
        CHARGER_WINDUP_MULT: 0.78,
        CHARGER_TRACK_UNTIL_PROGRESS: 0.30,
        CHARGER_COOLDOWN_MULT: 0.65,
        CHARGER_TRIGGER_RANGE_MULT: 1.32,
        CHARGER_SPEED_MULT: 1.16,
        MAX_CONCURRENT_WINDUP: 4,
        ELITE_BOLT: {
          ENABLED: true,
          INITIAL_COOLDOWN: 1.2,
          COOLDOWN: 2.8,
          SPEED: 255,
          DAMAGE: 7,
          RADIUS: 8.2,
          LIFE_SECONDS: 3.2,
          HOMING_DURATION: 0.72
        }
      },
      TIMELINE: [
        { time: 0, targetCount: 10, spawnRate: 2.6, weights: { swarm: 0.96, tank: 0.02, charger: 0.02 } },
        { time: 4.99, targetCount: 11, spawnRate: 2.8, weights: { swarm: 0.92, tank: 0.04, charger: 0.04 } },
        { time: 5, targetCount: 15, spawnRate: 3.8, weights: { swarm: 0.86, tank: 0.08, charger: 0.06 } },
        { time: 30, targetCount: 30, spawnRate: 7.2, weights: { swarm: 0.76, tank: 0.13, charger: 0.11 } },
        { time: 60, targetCount: 54, spawnRate: 13.5, weights: { swarm: 0.70, tank: 0.16, charger: 0.14 } },
        { time: 90, targetCount: 74, spawnRate: 18.5, weights: { swarm: 0.62, tank: 0.19, charger: 0.19 } },
        { time: 110, targetCount: 92, spawnRate: 21.5, weights: { swarm: 0.57, tank: 0.22, charger: 0.21 } },
        { time: 120, targetCount: 104, spawnRate: 24.0, weights: { swarm: 0.54, tank: 0.23, charger: 0.23 } },
        { time: 150, targetCount: 122, spawnRate: 26.5, weights: { swarm: 0.52, tank: 0.24, charger: 0.24 } },
        { time: 180, targetCount: 138, spawnRate: 28.5, weights: { swarm: 0.50, tank: 0.25, charger: 0.25 } }
      ]
    },

    // 1~10 关递进配置（v2.25：全 10 关提亮地面色调 floorTone + 选关敌人特性 enemyTrait / 推荐流派 recommendedBuild）
    STAGES: [
      {
        stage: 1,
        arenaName: '暗影竞技场',
        bossName: '暗影猫王',
        enemyTrait: '暗影冲锋 · 扇形弹幕',
        recommendedBuild: '推荐：冰剑共鸣 / 飞剑优先',
        bossPortrait: 'assets/portraits/boss_shadow.jpg',
        portraitAccent: '#ffc95c',
        enemyTheme: 'shadow',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv1.png',
        enemyHpMult: 1.00,
        bossHpMult: 1.02,
        spawnDensityMult: 1.00,
        floorTone: { liftColor: 'rgba(58, 76, 104, 0.22)', patchColor: '#86D2FF', brazierColor: '#FFE5A6', landmarkColor: '#FFDE88' },
        decorProfile: {
          biomeId: 'shadow_arena',
          groundStyle: 'arena_stone',
          foliageStyle: 'wild_grass',
          rockStyle: 'moss_boulder',
          treeStyle: 'gnarled_bush',
          ruinStyle: 'broken_column',
          lanternStyle: 'stone_lantern',
          bannerStyle: 'arena_banner',
          stoneBase: '#637589',
          stoneLight: '#8EA5BA',
          stoneDark: '#364454',
          foliageMain: '#4F7A66',
          foliageLight: '#7EAE8E',
          foliageDark: '#2C493F',
          woodMain: '#63534A',
          woodDark: '#3A2E2A',
          accentWarm: '#F2C97D',
          lanternCore: '#FFF2C2',
          lanternGlow: '#FFD980',
          bannerCloth: '#3B5C78',
          bannerTrim: '#E2BD6B'
        },
        theme: {
          bgColor: '#090E14',
          mistCenterColor: 'rgba(18, 42, 54, 0.24)',
          tileAltColor: 'rgba(130, 210, 235, 0.012)',
          gridLineColor: 'rgba(102, 162, 198, 0.068)',
          majorGridLineColor: 'rgba(128, 192, 228, 0.138)',
          intersectionDotColor: 'rgba(148, 212, 242, 0.18)',
          originColor: 'rgba(255, 214, 130, 0.10)'
        }
      },
      {
        stage: 2,
        arenaName: '幽影回廊',
        bossName: '幽影猫王',
        enemyTrait: '幽影精英 · 高速影潮',
        recommendedBuild: '推荐：雷火共鸣 / 连锁清潮',
        bossPortrait: 'assets/portraits/boss_shadow_elite.jpg',
        portraitAccent: '#c985ff',
        enemyTheme: 'phantom',
        enemyVariant: 'shadow_elite',
        mapTile: 'assets/maps/tile_lv2.png',
        enemyHpMult: 1.14,
        bossHpMult: 1.16,
        spawnDensityMult: 1.05,
        floorTone: { liftColor: 'rgba(76, 58, 114, 0.23)', patchColor: '#CE9CFF', brazierColor: '#ECD0FF', landmarkColor: '#DFB6FF' },
        decorProfile: {
          biomeId: 'phantom_corridor',
          groundStyle: 'corridor_slab',
          foliageStyle: 'spirit_moss',
          rockStyle: 'courtyard_rock',
          treeStyle: 'bamboo_grove',
          ruinStyle: 'corridor_arch',
          lanternStyle: 'temple_lamp',
          bannerStyle: 'temple_scroll',
          stoneBase: '#6B6387',
          stoneLight: '#9A90BA',
          stoneDark: '#3D3654',
          foliageMain: '#547B78',
          foliageLight: '#87B5AD',
          foliageDark: '#2E4A4B',
          woodMain: '#5E4B6B',
          woodDark: '#372B42',
          accentWarm: '#DFB8FF',
          lanternCore: '#F6E8FF',
          lanternGlow: '#CE9CFF',
          bannerCloth: '#5A4482',
          bannerTrim: '#DFC17A'
        },
        theme: {
          bgColor: '#0C0B16',
          mistCenterColor: 'rgba(40, 26, 68, 0.24)',
          tileAltColor: 'rgba(176, 138, 245, 0.014)',
          gridLineColor: 'rgba(150, 122, 214, 0.075)',
          majorGridLineColor: 'rgba(178, 146, 245, 0.15)',
          intersectionDotColor: 'rgba(202, 174, 255, 0.19)',
          originColor: 'rgba(218, 158, 255, 0.11)'
        }
      },
      {
        stage: 3,
        arenaName: '猩红斗兽场',
        bossName: '猩红影尊',
        enemyTrait: '狂暴冲锋 · 密集红线',
        recommendedBuild: '推荐：冰霜控场 / 迅捷移速',
        bossPortrait: 'assets/portraits/boss_crimson.jpg',
        portraitAccent: '#ff5c72',
        enemyTheme: 'crimson',
        enemyVariant: 'crimson_tint',
        mapTile: 'assets/maps/tile_lv3.png',
        enemyHpMult: 1.28,
        bossHpMult: 1.32,
        spawnDensityMult: 1.10,
        floorTone: { liftColor: 'rgba(92, 54, 68, 0.24)', patchColor: '#FF889C', brazierColor: '#FFC294', landmarkColor: '#FFA0B0' },
        decorProfile: {
          biomeId: 'crimson_colosseum',
          groundStyle: 'colosseum_sand',
          foliageStyle: 'dry_bramble',
          rockStyle: 'ochre_rock',
          treeStyle: 'dead_oak',
          ruinStyle: 'arena_arch',
          lanternStyle: 'bronze_brazier',
          bannerStyle: 'gladiator_banner',
          stoneBase: '#836463',
          stoneLight: '#B08D86',
          stoneDark: '#4D3638',
          foliageMain: '#8A7452',
          foliageLight: '#BA9F74',
          foliageDark: '#52422E',
          woodMain: '#6E5042',
          woodDark: '#402B24',
          accentWarm: '#E8B372',
          lanternCore: '#FFF0C2',
          lanternGlow: '#F0AE62',
          bannerCloth: '#7D4756',
          bannerTrim: '#DFB468'
        },
        theme: {
          bgColor: '#120A10',
          mistCenterColor: 'rgba(62, 22, 34, 0.22)',
          tileAltColor: 'rgba(245, 112, 132, 0.014)',
          gridLineColor: 'rgba(212, 108, 128, 0.075)',
          majorGridLineColor: 'rgba(242, 132, 152, 0.15)',
          intersectionDotColor: 'rgba(255, 162, 178, 0.19)',
          originColor: 'rgba(255, 146, 128, 0.11)'
        }
      },
      {
        stage: 4,
        arenaName: '翠毒古墓',
        bossName: '翠毒魔喵',
        enemyTrait: '厚血毒坦 · 群体围压',
        recommendedBuild: '推荐：烈焰火球 / 范围爆破',
        bossPortrait: 'assets/portraits/boss_poison.jpg',
        portraitAccent: '#56f2a6',
        enemyTheme: 'poison',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv4.png',
        enemyHpMult: 1.42,
        bossHpMult: 1.48,
        spawnDensityMult: 1.15,
        floorTone: { liftColor: 'rgba(46, 86, 76, 0.23)', patchColor: '#66F6B2', brazierColor: '#AEFFE6', landmarkColor: '#90FFCE' },
        decorProfile: {
          biomeId: 'poison_crypt',
          groundStyle: 'crypt_bog',
          foliageStyle: 'poison_fern',
          rockStyle: 'moss_crypt_rock',
          treeStyle: 'crypt_tree',
          ruinStyle: 'crypt_tomb',
          lanternStyle: 'ghost_lamp',
          bannerStyle: 'crypt_pennant',
          stoneBase: '#54736A',
          stoneLight: '#80A69A',
          stoneDark: '#2E453F',
          foliageMain: '#3D8468',
          foliageLight: '#76C99E',
          foliageDark: '#204F3E',
          woodMain: '#4F5A4F',
          woodDark: '#2C342E',
          accentWarm: '#8EF2C6',
          lanternCore: '#E6FFF4',
          lanternGlow: '#7AF2BE',
          bannerCloth: '#316457',
          bannerTrim: '#A4DEBA'
        },
        theme: {
          bgColor: '#081211',
          mistCenterColor: 'rgba(18, 52, 46, 0.24)',
          tileAltColor: 'rgba(94, 228, 180, 0.013)',
          gridLineColor: 'rgba(90, 192, 162, 0.074)',
          majorGridLineColor: 'rgba(112, 228, 192, 0.145)',
          intersectionDotColor: 'rgba(154, 242, 212, 0.18)',
          originColor: 'rgba(148, 245, 188, 0.11)'
        }
      },
      {
        stage: 5,
        arenaName: '霜裂冻原',
        bossName: '霜翼猫皇',
        enemyTrait: '冰原重甲 · 远程追击',
        recommendedBuild: '推荐：雷火共鸣 / 疾风攻速',
        bossPortrait: 'assets/portraits/boss_frost.jpg',
        portraitAccent: '#74d8ff',
        enemyTheme: 'frost',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv5.png',
        enemyHpMult: 1.56,
        bossHpMult: 1.64,
        spawnDensityMult: 1.20,
        floorTone: { liftColor: 'rgba(54, 86, 118, 0.23)', patchColor: '#88E2FF', brazierColor: '#C6F5FF', landmarkColor: '#A8ECFF' },
        decorProfile: {
          biomeId: 'frost_tundra',
          groundStyle: 'tundra_snow',
          foliageStyle: 'frost_tuft',
          rockStyle: 'snow_boulder',
          treeStyle: 'snow_pine',
          ruinStyle: 'frost_outpost',
          lanternStyle: 'snow_lantern',
          bannerStyle: 'frost_banner',
          stoneBase: '#698399',
          stoneLight: '#A8CBE0',
          stoneDark: '#3A4F63',
          foliageMain: '#477684',
          foliageLight: '#B4E2F2',
          foliageDark: '#284957',
          woodMain: '#6A5B54',
          woodDark: '#3F3532',
          accentWarm: '#FFD68A',
          lanternCore: '#FFF5D0',
          lanternGlow: '#FFC978',
          bannerCloth: '#3D6C94',
          bannerTrim: '#C9ECFF'
        },
        theme: {
          bgColor: '#09111A',
          mistCenterColor: 'rgba(22, 48, 72, 0.24)',
          tileAltColor: 'rgba(118, 206, 246, 0.014)',
          gridLineColor: 'rgba(104, 178, 220, 0.075)',
          majorGridLineColor: 'rgba(134, 210, 248, 0.15)',
          intersectionDotColor: 'rgba(176, 232, 255, 0.19)',
          originColor: 'rgba(154, 228, 255, 0.12)'
        }
      },
      {
        stage: 6,
        arenaName: '寒冰圣殿',
        bossName: '霜翼猫皇',
        enemyTrait: '高密度潮 · 双线弹幕',
        recommendedBuild: '推荐：金轮剑阵 / 冰剑护体',
        bossPortrait: 'assets/portraits/boss_frost.jpg',
        portraitAccent: '#74d8ff',
        enemyTheme: 'frost',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv6.png',
        enemyHpMult: 1.70,
        bossHpMult: 1.62,
        spawnDensityMult: 1.24,
        floorTone: { liftColor: 'rgba(60, 78, 126, 0.24)', patchColor: '#A0D2FF', brazierColor: '#D8F2FF', landmarkColor: '#B4E0FF' },
        decorProfile: {
          biomeId: 'ice_sanctum',
          groundStyle: 'ice_mosaic',
          foliageStyle: 'ice_crystal',
          rockStyle: 'jade_ice_rock',
          treeStyle: 'crystal_tree',
          ruinStyle: 'ice_pillar',
          lanternStyle: 'ice_sconce',
          bannerStyle: 'sanctum_banner',
          stoneBase: '#6C84AB',
          stoneLight: '#B8D8FA',
          stoneDark: '#3C4E70',
          foliageMain: '#62A8D8',
          foliageLight: '#D0F2FF',
          foliageDark: '#35668F',
          woodMain: '#7C98B8',
          woodDark: '#475F7D',
          accentWarm: '#B8EEFF',
          lanternCore: '#F0FCFF',
          lanternGlow: '#94E0FF',
          bannerCloth: '#41659C',
          bannerTrim: '#D6F0FF'
        },
        theme: {
          bgColor: '#081018',
          mistCenterColor: 'rgba(18, 44, 68, 0.24)',
          tileAltColor: 'rgba(112, 208, 248, 0.014)',
          gridLineColor: 'rgba(100, 176, 222, 0.075)',
          majorGridLineColor: 'rgba(130, 208, 248, 0.15)',
          intersectionDotColor: 'rgba(172, 228, 255, 0.19)',
          originColor: 'rgba(148, 226, 255, 0.12)'
        }
      },
      {
        stage: 7,
        arenaName: '黑曜火山',
        bossName: '炼狱炎魔猫',
        enemyTrait: '熔岩突袭 · 高压精英',
        recommendedBuild: '推荐：冰剑共鸣 / 追魂破甲',
        bossPortrait: 'assets/portraits/boss_lava.jpg',
        portraitAccent: '#ff8a42',
        enemyTheme: 'lava',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv7.png',
        enemyHpMult: 1.84,
        bossHpMult: 1.76,
        spawnDensityMult: 1.28,
        floorTone: { liftColor: 'rgba(92, 66, 60, 0.26)', patchColor: '#FFA662', brazierColor: '#FFCE84', landmarkColor: '#FFB878' },
        decorProfile: {
          biomeId: 'obsidian_volcano',
          groundStyle: 'volcano_basalt',
          foliageStyle: 'char_thorn',
          rockStyle: 'obsidian_rock',
          treeStyle: 'char_tree',
          ruinStyle: 'volcano_altar',
          lanternStyle: 'iron_torch',
          bannerStyle: 'volcano_banner',
          stoneBase: '#786862',
          stoneLight: '#A8948A',
          stoneDark: '#443835',
          foliageMain: '#7C6456',
          foliageLight: '#C9986E',
          foliageDark: '#47362D',
          woodMain: '#5C4A42',
          woodDark: '#362A25',
          accentWarm: '#F0B268',
          lanternCore: '#FFF1C6',
          lanternGlow: '#F5B562',
          bannerCloth: '#7A5442',
          bannerTrim: '#EAB86E'
        },
        theme: {
          bgColor: '#120B09',
          mistCenterColor: 'rgba(58, 28, 16, 0.24)',
          tileAltColor: 'rgba(248, 146, 86, 0.014)',
          gridLineColor: 'rgba(216, 128, 78, 0.075)',
          majorGridLineColor: 'rgba(248, 152, 92, 0.15)',
          intersectionDotColor: 'rgba(255, 186, 128, 0.19)',
          originColor: 'rgba(255, 168, 94, 0.12)'
        }
      },
      {
        stage: 8,
        arenaName: '炼狱熔炉',
        bossName: '炼狱炎魔猫',
        enemyTrait: '熔炉围攻 · 连续冲锋',
        recommendedBuild: '推荐：冰剑共鸣 / 生命续航',
        bossPortrait: 'assets/portraits/boss_lava.jpg',
        portraitAccent: '#ff8a42',
        enemyTheme: 'lava',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv8.png',
        enemyHpMult: 1.96,
        bossHpMult: 1.88,
        spawnDensityMult: 1.32,
        floorTone: { liftColor: 'rgba(98, 68, 70, 0.27)', patchColor: '#FF9668', brazierColor: '#FFD894', landmarkColor: '#FFAD7E' },
        decorProfile: {
          biomeId: 'inferno_furnace',
          groundStyle: 'furnace_grate',
          foliageStyle: 'slag_scrap',
          rockStyle: 'slag_boulder',
          treeStyle: 'forge_chain',
          ruinStyle: 'forge_anvil',
          lanternStyle: 'forge_lamp',
          bannerStyle: 'forge_banner',
          stoneBase: '#827172',
          stoneLight: '#B49FA0',
          stoneDark: '#4C3F41',
          foliageMain: '#8E7462',
          foliageLight: '#CFA67C',
          foliageDark: '#524036',
          woodMain: '#786158',
          woodDark: '#453631',
          accentWarm: '#F5C474',
          lanternCore: '#FFF4CC',
          lanternGlow: '#F7C26A',
          bannerCloth: '#754D4A',
          bannerTrim: '#F0C470'
        },
        theme: {
          bgColor: '#110B0A',
          mistCenterColor: 'rgba(62, 24, 22, 0.22)',
          tileAltColor: 'rgba(244, 134, 92, 0.014)',
          gridLineColor: 'rgba(208, 118, 86, 0.075)',
          majorGridLineColor: 'rgba(242, 142, 102, 0.15)',
          intersectionDotColor: 'rgba(255, 178, 138, 0.19)',
          originColor: 'rgba(255, 176, 108, 0.12)'
        }
      },
      {
        stage: 9,
        arenaName: '星界废墟',
        bossName: '终焉虚空猫神',
        enemyTrait: '虚空追踪矢 · 精英群',
        recommendedBuild: '推荐：星莲破界 / 雷火爆发',
        bossPortrait: 'assets/portraits/boss_void.jpg',
        portraitAccent: '#d69cff',
        enemyTheme: 'void',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv9.png',
        enemyHpMult: 2.06,
        bossHpMult: 1.92,
        spawnDensityMult: 1.28,
        bossSiegeDensityMult: 0.90,
        floorTone: { liftColor: 'rgba(68, 66, 114, 0.24)', patchColor: '#C4AAFF', brazierColor: '#EEDCFF', landmarkColor: '#DEC4FF' },
        decorProfile: {
          biomeId: 'astral_ruins',
          groundStyle: 'astral_circle',
          foliageStyle: 'star_flora',
          rockStyle: 'float_astral_rock',
          treeStyle: 'star_tree',
          ruinStyle: 'astral_ruin',
          lanternStyle: 'star_pillar',
          bannerStyle: 'astral_banner',
          stoneBase: '#7274A4',
          stoneLight: '#B4B6E0',
          stoneDark: '#3F4269',
          foliageMain: '#6A7BB8',
          foliageLight: '#C8D0FA',
          foliageDark: '#3C4678',
          woodMain: '#7D7AA8',
          woodDark: '#49476E',
          accentWarm: '#E6D08E',
          lanternCore: '#FBF2FF',
          lanternGlow: '#D4BEFF',
          bannerCloth: '#4D4D8C',
          bannerTrim: '#EAD28C'
        },
        theme: {
          bgColor: '#0A0B18',
          mistCenterColor: 'rgba(28, 30, 70, 0.24)',
          tileAltColor: 'rgba(154, 162, 246, 0.015)',
          gridLineColor: 'rgba(132, 142, 224, 0.08)',
          majorGridLineColor: 'rgba(182, 172, 248, 0.16)',
          intersectionDotColor: 'rgba(232, 208, 154, 0.20)',
          originColor: 'rgba(238, 202, 126, 0.12)'
        }
      },
      {
        stage: 10,
        arenaName: '终焉猫神殿',
        bossName: '终焉虚空猫神',
        enemyTrait: '终焉环爆 · 全机制大考',
        recommendedBuild: '推荐：双满核心 + 攻速续航',
        bossPortrait: 'assets/portraits/boss_void.jpg',
        portraitAccent: '#ffd86b',
        enemyTheme: 'void',
        enemyVariant: null,
        mapTile: 'assets/maps/tile_lv10.png',
        enemyHpMult: 2.15,
        bossHpMult: 1.82, // v2.24 P0-2：较 2.22 下调 18.0%，配合围攻密度 -18%，让终局 Boss 紧张但可通或残血 <20%
        spawnDensityMult: 1.15, // v2.24 P0-2：较 1.40 下调 17.9%
        bossSiegeDensityMult: 0.82, // v2.24 P0-2：第 10 关 Boss 围攻小怪上限/补援/二阶段影卫同步下调 18%
        floorTone: { liftColor: 'rgba(84, 68, 92, 0.25)', patchColor: '#FFDE84', brazierColor: '#FFEDAE', landmarkColor: '#FFE594' },
        decorProfile: {
          biomeId: 'cat_god_temple',
          groundStyle: 'cat_sanctuary',
          foliageStyle: 'gold_bonsai',
          rockStyle: 'marble_gold_rock',
          treeStyle: 'golden_pine',
          ruinStyle: 'cat_statue_ruin',
          lanternStyle: 'royal_lantern',
          bannerStyle: 'royal_cat_banner',
          stoneBase: '#8A7E94',
          stoneLight: '#CCC0D4',
          stoneDark: '#52475C',
          foliageMain: '#B5964E',
          foliageLight: '#F2DA8A',
          foliageDark: '#6B5528',
          woodMain: '#755B4E',
          woodDark: '#45332B',
          accentWarm: '#FFE084',
          lanternCore: '#FFF8D6',
          lanternGlow: '#FFE082',
          bannerCloth: '#6B4878',
          bannerTrim: '#F7D778'
        },
        theme: {
          bgColor: '#0E0A14',
          mistCenterColor: 'rgba(54, 34, 66, 0.24)',
          tileAltColor: 'rgba(248, 210, 108, 0.016)',
          gridLineColor: 'rgba(216, 176, 88, 0.082)',
          majorGridLineColor: 'rgba(248, 206, 110, 0.17)',
          intersectionDotColor: 'rgba(255, 228, 158, 0.22)',
          originColor: 'rgba(255, 220, 118, 0.15)'
        }
      }
    ],

    // 第 10 层：动态虚拟摇杆配置（半透明外环 + 实心手柄 + 单一方向指示小箭头，零双三角残影）
    JOYSTICK: {
      BASE_RADIUS: 58,
      KNOB_RADIUS: 24,
      MAX_DISTANCE: 50,
      DEADZONE: 6,
      FADE_OUT_DURATION: 0.16,
      BASE_FILL: 'rgba(255, 255, 255, 0.08)',
      BASE_STROKE: 'rgba(255, 240, 190, 0.48)',
      BASE_STROKE_WIDTH: 2.4,
      KNOB_FILL: 'rgba(255, 224, 145, 0.84)',
      KNOB_INNER_HIGHLIGHT: 'rgba(255, 252, 235, 0.45)',
      KNOB_STROKE: 'rgba(255, 252, 235, 0.95)',
      KNOB_STROKE_WIDTH: 2.4,
      ARROW_OFFSET: 22,
      ARROW_LENGTH: 11,
      ARROW_HALF_WIDTH: 7,
      ARROW_COLOR: 'rgba(255, 240, 186, 0.94)',
      ARROW_STROKE: 'rgba(22, 16, 10, 0.72)'
    },

    // 局内基础 HUD 与可开关小巧 FPS 提示配置（v2.16 P1-7：玩家版默认隐藏 FPS，可在设置中手动开启）
    HUD: {
      DEFAULT_SHOW_FPS: false,
      TIMER_URGENT_SECONDS: 30,
      UI_REFRESH_INTERVAL: 0.1
    }
  };
})(window.Game = window.Game || {});
