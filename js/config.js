(function (Game) {
  'use strict';

  /**
   * 全局集中配置表：所有可调数值统一放于此，逻辑与渲染代码中禁止写死魔法数字。
   */
  Game.CONFIG = {
    // 9:16 逻辑画布与高 DPI 缩放配置
    CANVAS: {
      DESIGN_WIDTH: 540,
      DESIGN_HEIGHT: 960,
      MAX_DPR: 3
    },

    // 主循环与帧率采样配置
    LOOP: {
      MAX_DT: 0.05, // 最大帧间隔 50ms，防止切后台瞬移
      FPS_SAMPLE_INTERVAL: 0.25, // FPS 文本刷新周期（秒）
      INITIAL_FPS: 60
    },

    // 镜头跟随配置
    CAMERA: {
      SMOOTH_FOLLOW: false, // false 时主角严格锁定画面正中心，零拖影
      FOLLOW_LERP_SPEED: 14
    },

    // 全部高频战斗实体对象池预分配配置
    POOL: {
      ENEMY_INITIAL_CAPACITY: 350,
      PROJECTILE_INITIAL_CAPACITY: 64,
      GROUND_EFFECT_INITIAL_CAPACITY: 40,
      LIGHTNING_INITIAL_CAPACITY: 24,
      PARTICLE_INITIAL_CAPACITY: 260,
      EXP_GEM_INITIAL_CAPACITY: 280
    },

    // 空间哈希网格配置
    GRID: {
      CELL_SIZE: 72, // 与地砖尺度一致，适配怪群体型与索敌半径
      TABLE_SIZE: 1024, // 必须为 2 的幂，用于快速位掩码哈希
      QUERY_BUFFER_CAPACITY: 256,
      HASH_PRIME_X: 73856093,
      HASH_PRIME_Y: 19349663
    },

    // 第 1 层：深色竞技场网格地砖背景配置
    ARENA: {
      BG_COLOR: '#121622',
      TILE_SIZE: 72,
      MAJOR_GRID_EVERY: 4,
      TILE_ALT_COLOR: 'rgba(255, 255, 255, 0.018)',
      GRID_LINE_COLOR: 'rgba(130, 155, 210, 0.10)',
      GRID_LINE_WIDTH: 1,
      MAJOR_GRID_LINE_COLOR: 'rgba(155, 185, 245, 0.20)',
      MAJOR_GRID_LINE_WIDTH: 1.5,
      INTERSECTION_DOT_RADIUS: 2,
      INTERSECTION_DOT_COLOR: 'rgba(180, 205, 255, 0.26)',
      ORIGIN_RING_RADIUS: 108,
      ORIGIN_RING_INNER_RADIUS: 64,
      ORIGIN_CROSS_SIZE: 16,
      ORIGIN_COLOR: 'rgba(255, 214, 130, 0.14)',
      ORIGIN_LINE_WIDTH: 2,
      VIGNETTE_INNER_RATIO: 0.42,
      VIGNETTE_OUTER_RATIO: 0.88,
      VIGNETTE_EDGE_COLOR: 'rgba(5, 7, 14, 0.50)'
    },

    // 第 5 层：主角（Q 版橘猫）基础属性、受击反馈与矢量绘制配置
    PLAYER: {
      START_X: 0,
      START_Y: 0,
      MOVE_SPEED: 220, // 基础移速（逻辑像素/秒）
      RADIUS: 22,
      MAX_HP: 100,
      PICKUP_RADIUS: 92, // 基础经验豆磁吸半径
      // 受击闪红与无敌帧参数
      HURT_RADIUS_MARGIN: 3, // 略微宽容的受击判定缓冲，提升走位手感
      INVULN_DURATION: 0.5, // 受击后 0.5 秒无敌帧，防止被怪堆瞬秒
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
      }
    },

    // 经验豆掉落、磁吸拾取、自动合并与升级曲线配置
    EXP: {
      START_LEVEL: 1,
      // 严格调低前 2 级经验，保证正常游玩前 20~30 秒内必触发首次升级
      LEVEL_THRESHOLDS: [5, 10, 16, 24, 34, 46, 60, 76, 94, 115, 138, 164],
      GROWTH_BASE_INCREMENT: 28,
      GROWTH_EXTRA_PER_LEVEL: 5,

      // 地面经验豆数量上限与自动合豆参数（保 300 怪流畅帧率）
      MAX_GROUND_GEMS: 250,
      MERGE_BATCH_SIZE: 6, // 超上限时将最旧的 6 颗未吸取小豆子合并为 1 颗高经验大豆子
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

      // 3 档视觉外观（普通小豆 / 中等经验豆 / 合并高经验大豆）
      SPRITE_SCALE: 2,
      MEDIUM_VALUE_THRESHOLD: 3,
      LARGE_VALUE_THRESHOLD: 8,
      TIERS: [
        {
          radius: 5.5,
          fillColor: '#4EE89E',
          coreColor: '#E8FFF4',
          glowColor: 'rgba(78, 232, 158, 0.34)',
          rimColor: '#13573B'
        },
        {
          radius: 7.2,
          fillColor: '#4DCBFF',
          coreColor: '#EEFBFF',
          glowColor: 'rgba(77, 203, 255, 0.40)',
          rimColor: '#12466B'
        },
        {
          radius: 9.8,
          fillColor: '#FFD054',
          coreColor: '#FFF9E2',
          glowColor: 'rgba(255, 196, 72, 0.48)',
          rimColor: '#7A3E0A'
        }
      ]
    },

    // 三选一升级弹窗与 4 种通用被动构筑配置
    UPGRADE: {
      CHOICE_COUNT: 3,
      FALLBACK_HEAL_AMOUNT: 30,
      FALLBACK_CARD: {
        id: 'fallback_heal',
        name: '美味小鱼干',
        desc: '恢复 30 点生命值',
        accentColor: '#63E69A',
        badgeText: '应急补给'
      }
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
        perLevelPct: 12, // 每级移动速度 +12%
        descTemplate: '移动速度 +{pct}%'
      },
      pickupRange: {
        key: 'pickupRange',
        name: '引力猫铃',
        shortName: '磁吸',
        accentColor: '#69D5FF',
        badgeBg: 'rgba(105, 213, 255, 0.16)',
        perLevelPct: 30, // 每级经验磁吸范围 +30%
        descTemplate: '经验磁吸范围 +{pct}%'
      },
      maxHp: {
        key: 'maxHp',
        name: '丰腴猫粮',
        shortName: '生命',
        accentColor: '#FF7B8E',
        badgeBg: 'rgba(255, 123, 142, 0.18)',
        perLevelFlat: 25, // 每级生命上限 +25 并立刻回复 25 HP
        descTemplate: '生命上限 +{val} 并回复等量生命'
      },
      attackSpeed: {
        key: 'attackSpeed',
        name: '疾风猫爪',
        shortName: '攻速',
        accentColor: '#FFD666',
        badgeBg: 'rgba(255, 214, 102, 0.18)',
        perLevelPct: 14, // 每级全局攻速 +14%（缩短冷却并加快飞剑转速）
        descTemplate: '全部武器攻速与冷却效率 +{pct}%'
      }
    },

    // 4 种自动武器配置（初始默认 1 级环绕飞剑，每把武器预设 1~5 级成长数值）
    WEAPONS: {
      MAX_LEVEL: 5,
      ORDER: ['orbitSword', 'chainLightning', 'frostNova', 'fireball'],
      INITIAL_LEVELS: {
        orbitSword: 1,
        chainLightning: 0,
        frostNova: 0,
        fireball: 0
      },

      // 1. 环绕飞剑（第 6 层渲染，带单目标独立受击冷却）
      orbitSword: {
        key: 'orbitSword',
        name: '环绕飞剑',
        shortName: '飞剑',
        unlockDesc: '召唤 2 把飞剑环绕护体并持续切割近敌',
        accentColor: '#72F5FF',
        badgeBg: 'rgba(56, 212, 240, 0.18)',
        bladeHitRadius: 15,
        knockbackSpeed: 120,
        trailArcRad: 0.42,
        bladeColor: '#BFFBFF',
        bladeEdgeColor: '#3BD8F6',
        hiltColor: '#FFD670',
        trailColor: 'rgba(84, 234, 255, 0.28)',
        sparkColor: '#8DF7FF',
        levels: [
          { count: 2, damage: 16, radius: 78, angularSpeed: 3.1, bladeLength: 28, hitInterval: 0.28, upgradeDesc: '召唤 2 把飞剑环绕切割' },
          { count: 3, damage: 21, radius: 86, angularSpeed: 3.35, bladeLength: 30, hitInterval: 0.26, upgradeDesc: '飞剑 +1（共 3 把），半径与伤害提升' },
          { count: 4, damage: 27, radius: 95, angularSpeed: 3.6, bladeLength: 32, hitInterval: 0.24, upgradeDesc: '飞剑 +1（共 4 把），伤害与转速提升' },
          { count: 5, damage: 34, radius: 104, angularSpeed: 3.9, bladeLength: 34, hitInterval: 0.22, upgradeDesc: '飞剑 +1（共 5 把），大范围高速绞杀' },
          { count: 6, damage: 44, radius: 114, angularSpeed: 4.25, bladeLength: 36, hitInterval: 0.20, upgradeDesc: '满级 6 剑剑阵，伤害与护体半径拉满' }
        ]
      },

      // 2. 连锁闪电（第 6 层锐利折线弹射）
      chainLightning: {
        key: 'chainLightning',
        name: '连锁闪电',
        shortName: '闪电',
        unlockDesc: '周期劈向近敌并在 3 名敌人间链式弹射',
        accentColor: '#FFE066',
        badgeBg: 'rgba(255, 224, 102, 0.18)',
        boltDuration: 0.24,
        skyDropOffsetY: 115, // 首道闪电从首目标上方劈下，绝不横穿主角身体
        jaggedSegments: 4,
        jaggedAmplitude: 11,
        outerColor: 'rgba(105, 225, 255, 0.72)',
        coreColor: '#FFFDF0',
        outerWidth: 5.5,
        coreWidth: 2.2,
        nodeRadius: 5,
        knockbackSpeed: 75,
        sparkColor: '#B8F3FF',
        levels: [
          { cooldown: 2.1, damage: 24, chainCount: 3, searchRange: 250, jumpRange: 135, upgradeDesc: '落雷连锁 3 名敌人' },
          { cooldown: 1.85, damage: 32, chainCount: 4, searchRange: 270, jumpRange: 145, upgradeDesc: '弹射增至 4 目标，伤害与频率提升' },
          { cooldown: 1.6, damage: 42, chainCount: 5, searchRange: 290, jumpRange: 155, upgradeDesc: '弹射增至 5 目标，伤害大幅提升' },
          { cooldown: 1.38, damage: 54, chainCount: 7, searchRange: 310, jumpRange: 165, upgradeDesc: '弹射增至 7 目标，冷却显著缩短' },
          { cooldown: 1.15, damage: 70, chainCount: 9, searchRange: 335, jumpRange: 178, upgradeDesc: '满级 9 连雷链，高频清扫怪潮' }
        ]
      },

      // 3. 冰霜新星（第 3 层低透明度底层冰环，绝不遮挡主角，附带范围减速）
      frostNova: {
        key: 'frostNova',
        name: '冰霜新星',
        shortName: '冰环',
        unlockDesc: '周期爆发范围寒冰光环，造成伤害并减速怪群',
        accentColor: '#76C9FF',
        badgeBg: 'rgba(118, 201, 255, 0.18)',
        ringDuration: 0.56,
        fillColor: 'rgba(116, 212, 255, 0.13)',
        strokeColor: 'rgba(166, 234, 255, 0.52)',
        innerRingColor: 'rgba(210, 245, 255, 0.32)',
        strokeWidth: 3.2,
        spokeCount: 8,
        chillRingColor: 'rgba(130, 220, 255, 0.58)',
        knockbackSpeed: 95,
        sparkColor: '#A6E6FF',
        levels: [
          { cooldown: 3.8, damage: 14, radius: 118, slowFactor: 0.55, slowDuration: 2.2, upgradeDesc: '爆发冰环并减速敌人 45%' },
          { cooldown: 3.4, damage: 20, radius: 136, slowFactor: 0.50, slowDuration: 2.6, upgradeDesc: '冰环半径扩大，减速效果增至 50%' },
          { cooldown: 3.0, damage: 28, radius: 156, slowFactor: 0.45, slowDuration: 3.0, upgradeDesc: '冷却缩短，伤害与冰冻范围提升' },
          { cooldown: 2.6, damage: 38, radius: 178, slowFactor: 0.40, slowDuration: 3.4, upgradeDesc: '大范围寒潮，减速 60% 持续更久' },
          { cooldown: 2.2, damage: 52, radius: 204, slowFactor: 0.35, slowDuration: 4.0, upgradeDesc: '满级极寒新星，全场强控高伤' }
        ]
      },

      // 4. 火球（自动索敌最近怪，命中后空间网格范围爆炸 AOE）
      fireball: {
        key: 'fireball',
        name: '烈焰火球',
        shortName: '火球',
        unlockDesc: '自动索敌发射爆裂火球，命中引发范围爆炸',
        accentColor: '#FF8442',
        badgeBg: 'rgba(255, 132, 66, 0.20)',
        projectileRadius: 9,
        maxTravelTime: 1.45,
        spreadRad: 0.18,
        spawnOffset: 24, // 从主角身前稍外侧生成，不遮挡猫脸
        coreColor: '#FFF0B8',
        midColor: '#FF8F33',
        outerColor: 'rgba(255, 76, 36, 0.55)',
        blastDuration: 0.36,
        blastFillColor: 'rgba(255, 108, 42, 0.20)',
        blastStrokeColor: 'rgba(255, 184, 92, 0.62)',
        knockbackSpeed: 195,
        sparkColor: '#FFAC4B',
        trailSpawnInterval: 0.032,
        levels: [
          { cooldown: 1.9, damage: 30, explosionRadius: 68, speed: 385, projectileCount: 1, searchRange: 340, upgradeDesc: '发射 1 颗爆裂火球造成范围伤害' },
          { cooldown: 1.7, damage: 40, explosionRadius: 78, speed: 405, projectileCount: 1, searchRange: 360, upgradeDesc: '爆炸半径与火球伤害显著提升' },
          { cooldown: 1.5, damage: 52, explosionRadius: 88, speed: 425, projectileCount: 2, searchRange: 380, upgradeDesc: '齐射增至 2 颗火球，爆破范围扩大' },
          { cooldown: 1.3, damage: 66, explosionRadius: 98, speed: 445, projectileCount: 2, searchRange: 400, upgradeDesc: '高速双发烈焰，高额范围清怪' },
          { cooldown: 1.1, damage: 86, explosionRadius: 112, speed: 470, projectileCount: 3, searchRange: 420, upgradeDesc: '满级三连爆裂火球，超广域轰炸' }
        ]
      }
    },

    // 手动大招「哈气清波」（20 秒冷却，全屏环形冲击波 + 高额伤害 + 强力向外击退）
    ULTIMATE: {
      NAME: '哈气清波',
      COOLDOWN: 20, // 秒
      DAMAGE: 115,
      KNOCKBACK_SPEED: 780,
      SCREEN_HIT_PADDING: 32,
      WAVE_DURATION: 0.68,
      WAVE_MAX_RADIUS: 640, // 覆盖 540x960 全屏四角
      WAVE_FILL_COLOR: 'rgba(255, 206, 94, 0.12)',
      WAVE_OUTER_COLOR: 'rgba(255, 232, 146, 0.72)',
      WAVE_INNER_COLOR: 'rgba(255, 166, 62, 0.44)',
      WAVE_OUTER_WIDTH: 10,
      WAVE_INNER_WIDTH: 4.5,
      BURST_PARTICLE_COUNT: 28,
      PARTICLE_COLOR: '#FFE694',
      PARTICLE_SPEED_MIN: 260,
      PARTICLE_SPEED_MAX: 540
    },

    // 粒子特效与受击反馈通用配置
    EFFECTS: {
      ENEMY_HIT_FLASH_DURATION: 0.07, // 70ms（控制在 60~80ms 以内，防大招全屏命中刺眼）
      KNOCKBACK_DAMPING: 7.5, // 击退速度指数衰减系数
      HIT_SPARK_COUNT: 3,
      DEATH_SPARK_COUNT: 6,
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

    // 第 2 层与第 4 层：3 种怪物（小影子团子）数值、AI 与防重叠配置
    ENEMIES: {
      SPRITE_SCALE: 2, // 离屏矢量精灵烘焙倍率，兼顾高 DPI 清晰度与 350 怪 60 FPS 渲染性能
      SPRITE_PADDING: 10, // 离屏图章四周留白（容纳角/冠/描边）
      HIT_FLASH_COLOR: '#F2E9DA',

      // 怪群柔和防重叠推力参数（由空间哈希网格驱动）
      SEPARATION: {
        PADDING: 3.5, // 怪之间预留微缝隙，避免 300 只怪糊成一团
        STRENGTH: 360, // 柔和推离速度（逻辑像素/秒）
        MAX_PUSH: 2.6, // 单帧最大归一化推力，兼顾抗挤压与顺滑度
        MAX_NEIGHBORS: 16, // 单只怪每帧最多结算的近邻数，稳住帧率
        WINDUP_RESIST_SCALE: 0.35, // 冲锋怪停顿蓄力时的抗推系数
        DASH_RESIST_SCALE: 0.2, // 冲锋怪高速冲刺时的抗推系数
        PLAYER_PADDING: 4,
        PLAYER_PUSH_STRENGTH: 360,
        VIEW_CULL_PADDING: 36
      },

      // 冲锋怪专用蓄力预警与冲刺配置
      CHARGER: {
        MAX_CONCURRENT_WINDUP: 4, // 最多同时 4 只冲锋怪蓄力画红线，防止后期屏幕被红线封死
        MIN_TRIGGER_RANGE: 58,
        TRIGGER_RANGE: 235,
        VIEW_TRIGGER_MARGIN: 16, // 尽量在可见区域内发起蓄力，确保玩家能看清预警红线
        WINDUP_DURATION: 0.82, // 停顿蓄力时长（秒）
        DASH_SPEED: 465, // 高速直线冲刺速度（逻辑像素/秒）
        DASH_DURATION: 0.54, // 冲刺时长（秒）
        COOLDOWN_DURATION: 2.4, // 冲刺结束后冷却时间（秒）
        INITIAL_COOLDOWN_MIN: 0.4,
        INITIAL_COOLDOWN_MAX: 1.4,
        WINDUP_SHAKE_AMP: 2.2,
        WINDUP_SHAKE_FREQ: 48,
        DASH_STRETCH_X: 1.28,
        DASH_SQUASH_Y: 0.78,
        // 第 2 层地面红色直线预警外观
        TELEGRAPH_BEAM_WIDTH: 16,
        TELEGRAPH_CORE_WIDTH: 3.6,
        TELEGRAPH_ARROW_SIZE: 10,
        TELEGRAPH_BEAM_COLOR: 'rgba(255, 56, 86, 0.19)',
        TELEGRAPH_FILL_COLOR: 'rgba(255, 62, 92, 0.36)',
        TELEGRAPH_CORE_COLOR: 'rgba(255, 92, 114, 0.94)',
        TELEGRAPH_PULSE_COLOR: 'rgba(255, 224, 230, 0.96)',
        TELEGRAPH_RING_COLOR: 'rgba(255, 76, 102, 0.78)'
      },

      // 通用阴影颜色
      SHADOW_COLOR: 'rgba(5, 7, 14, 0.46)',

      // 3 种小影子团子基础属性与配色
      TYPES: {
        swarm: {
          key: 'swarm',
          name: '小怪',
          maxHp: 24,
          speed: 132,
          radius: 11,
          contactDamage: 6,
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
          maxHp: 185,
          speed: 66,
          radius: 23,
          contactDamage: 16,
          expValue: 4,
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
          maxHp: 68,
          speed: 104,
          radius: 15,
          contactDamage: 12,
          expValue: 3,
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
        }
      }
    },

    // 3 分钟刷怪曲线配置（同屏目标数 20 -> 300，硬上限 350）
    SPAWN: {
      MATCH_DURATION: 180, // 3 分钟时间轴（秒）
      START_TARGET_COUNT: 20,
      END_TARGET_COUNT: 300,
      HARD_CAP: 350, // 同屏怪物绝对硬上限
      SPAWN_MARGIN_MIN: 46, // 视野外最近刷出距离
      SPAWN_MARGIN_MAX: 118, // 视野外最远刷出距离
      MAX_SPAWN_PER_FRAME: 12, // 单帧常规刷怪数量上限，平滑帧时间
      CATCHUP_MULTIPLIER: 2.4, // 低于目标数量过多时的加速补刷倍率
      REPOSITION_DISTANCE: 860, // 掉队过远时重新环绕刷回视野外，保持高密度追击
      // 3 分钟关键帧刷怪波次曲线（在关键帧之间平滑线性插值）
      TIMELINE: [
        {
          time: 0,
          targetCount: 20,
          spawnRate: 5.5,
          weights: { swarm: 0.80, tank: 0.12, charger: 0.08 }
        },
        {
          time: 30,
          targetCount: 55,
          spawnRate: 9.0,
          weights: { swarm: 0.72, tank: 0.15, charger: 0.13 }
        },
        {
          time: 60,
          targetCount: 110,
          spawnRate: 14.0,
          weights: { swarm: 0.66, tank: 0.18, charger: 0.16 }
        },
        {
          time: 120,
          targetCount: 210,
          spawnRate: 22.0,
          weights: { swarm: 0.60, tank: 0.22, charger: 0.18 }
        },
        {
          time: 180,
          targetCount: 300,
          spawnRate: 32.0,
          weights: { swarm: 0.56, tank: 0.24, charger: 0.20 }
        }
      ]
    },

    // 第 7 层：动态虚拟摇杆配置
    JOYSTICK: {
      BASE_RADIUS: 58,
      KNOB_RADIUS: 24,
      MAX_DISTANCE: 50,
      DEADZONE: 6,
      FADE_OUT_DURATION: 0.16,
      BASE_FILL: 'rgba(255, 255, 255, 0.08)',
      BASE_STROKE: 'rgba(255, 240, 190, 0.44)',
      BASE_STROKE_WIDTH: 2.5,
      TICK_DISTANCE: 42,
      TICK_RADIUS: 2.5,
      TICK_COLOR: 'rgba(255, 240, 190, 0.28)',
      LINK_COLOR: 'rgba(255, 232, 165, 0.34)',
      LINK_WIDTH: 3,
      KNOB_FILL: 'rgba(255, 224, 145, 0.78)',
      KNOB_INNER_HIGHLIGHT: 'rgba(255, 252, 235, 0.45)',
      KNOB_STROKE: 'rgba(255, 252, 235, 0.95)',
      KNOB_STROKE_WIDTH: 2.4
    },

    // 局内基础 HUD 与可开关小巧 FPS 提示配置
    HUD: {
      DEFAULT_SHOW_FPS: true,
      TIMER_URGENT_SECONDS: 30,
      UI_REFRESH_INTERVAL: 0.1
    }
  };
})(window.Game = window.Game || {});
