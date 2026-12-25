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

    // 镜头跟随与震屏配置
    CAMERA: {
      SMOOTH_FOLLOW: false, // false 时主角严格锁定画面正中心，零拖影
      FOLLOW_LERP_SPEED: 14,
      SHAKE: {
        ULTIMATE_INTENSITY: 11,
        ULTIMATE_DURATION: 0.34,
        BOSS_DEATH_INTENSITY: 16,
        BOSS_DEATH_DURATION: 0.56,
        BOSS_PHASE2_INTENSITY: 7,
        BOSS_PHASE2_DURATION: 0.28,
        FREQUENCY: 44
      }
    },

    // 全部高频战斗实体对象池预分配配置
    POOL: {
      ENEMY_INITIAL_CAPACITY: 350,
      PROJECTILE_INITIAL_CAPACITY: 64,
      GROUND_EFFECT_INITIAL_CAPACITY: 44,
      LIGHTNING_INITIAL_CAPACITY: 24,
      PARTICLE_INITIAL_CAPACITY: 280,
      EXP_GEM_INITIAL_CAPACITY: 280,
      POTION_INITIAL_CAPACITY: 24,
      FLOATING_TEXT_INITIAL_CAPACITY: 120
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
      },

      // 真实 PNG 立绘程序化动画与 4 阶脚底光圈/法阵配置（受击半径始终锁死 PLAYER.RADIUS）
      SPRITE_ANIM: {
        FOOT_ANCHOR_OFFSET_Y: 20, // 脚底中心锚点相对碰撞圆心的 Y 偏移
        MAX_TILT_RAD: 0.105, // ±6° 左右倾角摆动
        SQUASH_AMP: 0.068, // 移动 Q 弹压扁拉伸幅度
        BREATHE_FREQ: 3.1, // 待机极轻微呼吸频率
        BREATHE_AMP: 0.025, // 待机呼吸幅度
        WALK_HOP_Y: 4.0, // 移动轻弹跳幅度
        HURT_TINT_ALPHA: 0.45,
        HURT_FLASH_RING_RADIUS: 34,
        SHADOW_RX_RATIO: 0.34,
        SHADOW_RY_RATIO: 0.14,
        AURA_TILT_Y: 0.48, // 脚底法阵透视压扁比例
        TIERS: [
          // 1阶：白金单圈
          {
            radius: 34,
            rotSpeed: 0.65,
            glowInner: 'rgba(255, 245, 210, 0.34)',
            glowOuter: 'rgba(255, 224, 140, 0)',
            ringColor: 'rgba(255, 247, 218, 0.82)',
            ringWidth: 2.2,
            accentColor: 'rgba(255, 234, 166, 0.65)'
          },
          // 2阶：青金双圈
          {
            radius: 40,
            innerRadius: 29,
            rotSpeed: 1.05,
            glowInner: 'rgba(110, 236, 255, 0.32)',
            glowOuter: 'rgba(72, 210, 245, 0)',
            ringColor: 'rgba(122, 242, 255, 0.86)',
            innerRingColor: 'rgba(255, 226, 134, 0.82)',
            ringWidth: 2.3,
            accentColor: '#FFE58F'
          },
          // 3阶：暗金符文阵
          {
            radius: 47,
            innerRadius: 34,
            rotSpeed: 1.25,
            glowInner: 'rgba(255, 164, 58, 0.34)',
            glowOuter: 'rgba(186, 52, 28, 0)',
            ringColor: 'rgba(255, 198, 92, 0.90)',
            innerRingColor: 'rgba(224, 92, 58, 0.78)',
            runeColor: 'rgba(255, 226, 142, 0.76)',
            ringWidth: 2.6
          },
          // 4阶：璀璨金色星阵
          {
            radius: 54,
            innerRadius: 39,
            rotSpeed: 1.55,
            glowInner: 'rgba(255, 228, 118, 0.44)',
            glowOuter: 'rgba(255, 186, 48, 0)',
            ringColor: 'rgba(255, 242, 168, 0.96)',
            innerRingColor: 'rgba(255, 196, 66, 0.88)',
            starColor: 'rgba(255, 248, 206, 0.86)',
            ringWidth: 2.8
          }
        ]
      }
    },

    // 4 阶橘猫形态进化配置（每 5 级触发进化；Hurtbox 始终锁死在 PLAYER.RADIUS 不随体型放大）
    EVOLUTION_STAGES: [
      {
        stage: 1,
        level: 1,
        name: '灵猫',
        imagePath: 'assets/cat_lv1.png',
        renderHeight: 52,
        bannerSubtitle: '灵巧身姿，初入暗影战场'
      },
      {
        stage: 2,
        level: 5,
        name: '剑侠猫',
        imagePath: 'assets/cat_lv5.png',
        renderHeight: 64,
        bannerSubtitle: '形态跃升！红巾飘扬，拳剑生风'
      },
      {
        stage: 3,
        level: 10,
        name: '霸王猫',
        imagePath: 'assets/cat_lv10.png',
        renderHeight: 86,
        bannerSubtitle: '王者觉醒！披风猎猎，横扫影潮'
      },
      {
        stage: 4,
        level: 15,
        name: '圣尊橘神',
        imagePath: 'assets/cat_lv15.png',
        renderHeight: 106,
        bannerSubtitle: '终极形态降临！金翼神光震慑全场'
      }
    ],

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
      BANNER_DURATION: 2.4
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
        perLevelPct: 12,
        descTemplate: '移动速度 +{pct}%'
      },
      pickupRange: {
        key: 'pickupRange',
        name: '引力猫铃',
        shortName: '磁吸',
        accentColor: '#69D5FF',
        badgeBg: 'rgba(105, 213, 255, 0.16)',
        perLevelPct: 30,
        descTemplate: '经验磁吸范围 +{pct}%'
      },
      maxHp: {
        key: 'maxHp',
        name: '丰腴猫粮',
        shortName: '生命',
        accentColor: '#FF7B8E',
        badgeBg: 'rgba(255, 123, 142, 0.18)',
        perLevelFlat: 25,
        descTemplate: '生命上限 +{val} 并回复等量生命'
      },
      attackSpeed: {
        key: 'attackSpeed',
        name: '疾风猫爪',
        shortName: '攻速',
        accentColor: '#FFD666',
        badgeBg: 'rgba(255, 214, 102, 0.18)',
        perLevelPct: 14,
        descTemplate: '全部武器攻速与冷却效率 +{pct}%'
      }
    },

    // 4 种自动武器配置（v1.1：统一宽容碰撞 = 视觉半径 × HITBOX_SCALE，放大视觉辨识度与极寒表现）
    WEAPONS: {
      MAX_LEVEL: 5,
      HITBOX_SCALE: 1.18, // 宽容碰撞铁律：实际碰撞半径 = 视觉半径 × 1.18
      ORDER: ['orbitSword', 'chainLightning', 'frostNova', 'fireball'],
      INITIAL_LEVELS: {
        orbitSword: 1,
        chainLightning: 0,
        frostNova: 0,
        fireball: 0
      },

      orbitSword: {
        key: 'orbitSword',
        name: '环绕飞剑',
        shortName: '飞剑',
        unlockDesc: '召唤 2 把飞剑环绕护体并持续切割近敌',
        accentColor: '#72F5FF',
        badgeBg: 'rgba(56, 212, 240, 0.18)',
        visualScaleBase: 1.7, // 基础剑身整体放大至 1.7 倍
        levelScaleStep: 0.08, // 每升 1 级尺寸递增 8%
        bladeVisualRadius: 15, // 1.0 倍基准视觉判定半径（实际视觉半径 = bladeVisualRadius × 当前倍率）
        knockbackSpeed: 120,
        trailArcRad: (35 * Math.PI) / 180, // 随旋转方向拖出 35° 青蓝剑气弧形拖尾
        trailWidthBase: 9.5,
        bladeColor: '#D6FDFF',
        bladeEdgeColor: '#36D9F8',
        bladeCoreColor: '#FFFFFF',
        hiltColor: '#FFD670',
        trailOuterColor: 'rgba(64, 214, 255, 0.24)',
        trailInnerColor: 'rgba(150, 248, 255, 0.48)',
        sparkColor: '#8DF7FF',
        levels: [
          { count: 2, damage: 16, radius: 84, angularSpeed: 3.1, bladeLength: 28, hitInterval: 0.28, upgradeDesc: '召唤 2 把巨剑环绕切割' },
          { count: 3, damage: 21, radius: 92, angularSpeed: 3.35, bladeLength: 29, hitInterval: 0.26, upgradeDesc: '飞剑 +1（共 3 把），剑身更大、伤害提升' },
          { count: 4, damage: 27, radius: 102, angularSpeed: 3.6, bladeLength: 30, hitInterval: 0.24, upgradeDesc: '飞剑 +1（共 4 把），剑气范围与转速提升' },
          { count: 5, damage: 34, radius: 112, angularSpeed: 3.9, bladeLength: 31, hitInterval: 0.22, upgradeDesc: '飞剑 +1（共 5 把），大范围高速绞杀' },
          { count: 6, damage: 44, radius: 124, angularSpeed: 4.25, bladeLength: 32, hitInterval: 0.20, upgradeDesc: '满级 6 剑御剑阵，剑身与护体半径拉满' }
        ]
      },

      chainLightning: {
        key: 'chainLightning',
        name: '连锁闪电',
        shortName: '闪电',
        unlockDesc: '周期劈向近敌并在 3 名敌人间链式弹射',
        accentColor: '#FFE066',
        badgeBg: 'rgba(255, 224, 102, 0.18)',
        boltDuration: 0.26,
        skyDropOffsetY: 122,
        jaggedSegments: 5,
        jaggedAmplitude: 13,
        glowColor: 'rgba(72, 206, 255, 0.28)', // 外层低透明电光描边
        outerColor: 'rgba(120, 232, 255, 0.84)',
        coreColor: '#FFFDF4',
        glowWidth: 15.5,
        outerWidth: 8.2,
        coreWidth: 3.6,
        nodeRadius: 6.8,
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

      frostNova: {
        key: 'frostNova',
        name: '冰霜新星',
        shortName: '冰环',
        unlockDesc: '周期爆发极寒雪花冰环，冰冻减速并重创怪群',
        accentColor: '#76C9FF',
        badgeBg: 'rgba(118, 201, 255, 0.18)',
        ringDuration: 0.62,
        mistFillColor: 'rgba(116, 212, 255, 0.15)', // 淡冰蓝霜雾底面
        mistCoreColor: 'rgba(186, 240, 255, 0.12)',
        strokeColor: 'rgba(176, 238, 255, 0.72)', // 外缘尖刺冰晶轮廓
        snowflakeColor: 'rgba(218, 248, 255, 0.56)', // 旋转六角雪花骨架
        innerHexColor: 'rgba(154, 228, 255, 0.36)',
        strokeWidth: 2.8,
        snowflakeArms: 6,
        snowflakeRotSpeed: 0.72,
        spikeCount: 24,
        spikeDepthRatio: 0.13,
        shardTriggerProgress: 0.72, // 扩散末端触发 12~16 颗菱形冰屑粒子
        shardCountMin: 12,
        shardCountMax: 16,
        shardColor: '#BEEFFF',
        shardHighlightColor: '#F2FCFF',
        chillRingColor: 'rgba(130, 220, 255, 0.45)',
        frozenShellFill: 'rgba(126, 218, 255, 0.34)', // 被减速怪物表面半透明冰蓝多边形霜晶外壳
        frozenShellStroke: 'rgba(212, 246, 255, 0.86)',
        frozenShellHighlight: 'rgba(244, 252, 255, 0.62)',
        knockbackSpeed: 95,
        sparkColor: '#A6E6FF',
        levels: [
          { cooldown: 3.8, damage: 14, radius: 120, slowFactor: 0.55, slowDuration: 2.2, upgradeDesc: '爆发极寒雪花冰环并减速敌人 45%' },
          { cooldown: 3.4, damage: 20, radius: 138, slowFactor: 0.50, slowDuration: 2.6, upgradeDesc: '冰环半径扩大，减速效果增至 50%' },
          { cooldown: 3.0, damage: 28, radius: 158, slowFactor: 0.45, slowDuration: 3.0, upgradeDesc: '冷却缩短，伤害与冰冻范围提升' },
          { cooldown: 2.6, damage: 38, radius: 180, slowFactor: 0.40, slowDuration: 3.4, upgradeDesc: '大范围寒潮，减速 60% 持续更久' },
          { cooldown: 2.2, damage: 52, radius: 206, slowFactor: 0.35, slowDuration: 4.0, upgradeDesc: '满级极寒新星，全场强控高伤' }
        ]
      },

      fireball: {
        key: 'fireball',
        name: '烈焰火球',
        shortName: '火球',
        unlockDesc: '自动索敌发射爆裂火球，命中引发范围爆炸',
        accentColor: '#FF8442',
        badgeBg: 'rgba(255, 132, 66, 0.20)',
        visualScale: 1.5, // 火球弹体放大 1.5 倍
        baseProjectileRadius: 9,
        maxTravelTime: 1.45,
        spreadRad: 0.19,
        spawnOffset: 26,
        coreColor: '#FFF7D0',
        midColor: '#FF9234',
        outerColor: 'rgba(255, 72, 30, 0.62)',
        tailGlowColor: 'rgba(255, 128, 38, 0.34)',
        blastDuration: 0.42,
        blastFillColor: 'rgba(255, 102, 36, 0.22)',
        blastMidColor: 'rgba(255, 178, 68, 0.30)',
        blastStrokeColor: 'rgba(255, 206, 112, 0.82)',
        blastInnerStrokeColor: 'rgba(255, 244, 198, 0.72)',
        knockbackSpeed: 195,
        sparkColor: '#FFAC4B',
        trailSpawnInterval: 0.026,
        levels: [
          { cooldown: 1.9, damage: 30, explosionRadius: 72, speed: 385, projectileCount: 1, searchRange: 340, upgradeDesc: '发射 1 颗巨型爆裂火球造成范围伤害' },
          { cooldown: 1.7, damage: 40, explosionRadius: 82, speed: 405, projectileCount: 1, searchRange: 360, upgradeDesc: '爆炸半径与火球伤害显著提升' },
          { cooldown: 1.5, damage: 52, explosionRadius: 92, speed: 425, projectileCount: 2, searchRange: 380, upgradeDesc: '齐射增至 2 颗火球，爆破范围扩大' },
          { cooldown: 1.3, damage: 66, explosionRadius: 102, speed: 445, projectileCount: 2, searchRange: 400, upgradeDesc: '高速双发烈焰，高额范围清怪' },
          { cooldown: 1.1, damage: 86, explosionRadius: 116, speed: 470, projectileCount: 3, searchRange: 420, upgradeDesc: '满级三连爆裂火球，超广域轰炸' }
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
      WAVE_MAX_RADIUS: 640,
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

    // 关底 Boss「暗影猫王」（倒计时剩余 30 秒触发，含二阶段狂暴与伴生小怪召唤）
    BOSS: {
      NAME: '暗影猫王',
      TRIGGER_REMAINING_SECONDS: 30, // 倒计时剩余 30 秒时登场
      SPAWN_OFFSET_Y: -310,
      REPOSITION_DISTANCE: 820,
      REPOSITION_OFFSET: 340,
      MAX_HP: 2200,
      RADIUS: 42,
      SPEED_P1: 86,
      SPEED_P2: 108,
      CONTACT_DAMAGE: 24,
      EXP_VALUE: 25,
      KNOCKBACK_RESIST: 0.14,
      ANIM_FREQ: 5.2,
      BOB_AMP: 3.4,
      SQUASH_AMP: 0.055,
      DEATH_SPARK_COUNT: 28,
      DEATH_SPARK_COLOR: '#FF84B2',

      // Boss 周期性蓄力红线高速冲锋
      CHARGE: {
        INITIAL_COOLDOWN: 2.0,
        COOLDOWN_P1: 4.2,
        COOLDOWN_P2: 3.0,
        MIN_TRIGGER_RANGE: 55,
        TRIGGER_RANGE: 440,
        WINDUP_DURATION: 0.95,
        DASH_SPEED: 540,
        DASH_DURATION: 0.62,
        WINDUP_SHAKE_AMP: 3.6,
        WINDUP_SHAKE_FREQ: 52,
        DASH_STRETCH_X: 1.24,
        DASH_SQUASH_Y: 0.80,
        TELEGRAPH_BEAM_WIDTH: 44,
        TELEGRAPH_CORE_WIDTH: 5.0,
        TELEGRAPH_ARROW_SIZE: 16,
        TELEGRAPH_BEAM_COLOR: 'rgba(255, 36, 76, 0.22)',
        TELEGRAPH_FILL_COLOR: 'rgba(255, 42, 84, 0.42)',
        TELEGRAPH_CORE_COLOR: 'rgba(255, 108, 134, 0.96)',
        TELEGRAPH_PULSE_COLOR: 'rgba(255, 240, 206, 0.98)',
        TELEGRAPH_RING_COLOR: 'rgba(255, 72, 104, 0.88)'
      },

      // 血量降至 50% 以下触发二阶段并一次性召唤一批伴生小怪
      PHASE2: {
        HP_RATIO_THRESHOLD: 0.5,
        SUMMON_COUNT: 14,
        SUMMON_RADIUS_MIN: 76,
        SUMMON_RADIUS_MAX: 132,
        CHARGER_RATIO: 0.22,
        BURST_WAVE_RADIUS: 210,
        BURST_WAVE_DURATION: 0.58,
        BURST_SPARK_COUNT: 20,
        BURST_SPARK_COLOR: '#FF5C8D'
      },

      // 出场与二阶段醒目提示横幅
      BANNER: {
        DURATION: 2.8,
        SPAWN_TITLE: '关底 Boss 降临',
        SPAWN_SUBTITLE: '「暗影猫王」现身！击败它或撑过倒计时即可通关',
        PHASE2_TITLE: '暗影猫王 · 狂暴二阶段',
        PHASE2_SUBTITLE: '影卫倾巢而出，小心高频红线冲锋！'
      },

      // 底层暗影波纹与独立造型配色
      WAVE_FILL_COLOR: 'rgba(182, 42, 92, 0.16)',
      WAVE_STROKE_COLOR: 'rgba(255, 92, 138, 0.72)',
      VISUAL: {
        OUTLINE_P1: '#C57BFF',
        OUTLINE_P2: '#FF4E78',
        OUTLINE_WIDTH: 3.4,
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
        AURA_P1: 'rgba(170, 92, 255, 0.34)',
        AURA_P2: 'rgba(255, 58, 98, 0.52)',
        DASH_TRAIL: 'rgba(255, 58, 102, 0.30)'
      }
    },

    // 死亡模拟看广告复活配置（每局限 1 次）
    REVIVE: {
      MAX_USES: 1,
      AD_LOAD_DURATION: 0.5, // 点击后模拟 0.5 秒加载
      INVULN_DURATION: 2.0, // 复活后 2 秒无敌帧
      CLEAR_RADIUS: 245, // 清空主角周围小怪范围
      BOSS_SAFE_DISTANCE: 220, // 复活时将贴身 Boss 推至安全距离外（不清空 Boss）
      WAVE_RADIUS: 260,
      WAVE_DURATION: 0.58,
      WAVE_FILL_COLOR: 'rgba(94, 242, 168, 0.16)',
      WAVE_STROKE_COLOR: 'rgba(148, 255, 198, 0.78)',
      SPARK_COUNT: 22,
      SPARK_COLOR: '#8EFFC4'
    },

    // 回血药掉落与磁吸拾取配置（走对象池，低概率掉落，靠近磁吸回血并飘绿字）
    POTION: {
      DROP_CHANCE: 0.028, // 普通怪死亡 2.8% 低概率掉落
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
      MAX_ULT_TEXTS_PER_CAST: 24,
      FONT_FAMILY: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      NORMAL: { size: 15, color: '#FFF7E6', stroke: '#191426', strokeWidth: 3.2 },
      CRIT: { size: 22, color: '#FFD84D', stroke: '#4A1908', strokeWidth: 4.2 },
      ULTIMATE: { size: 24, color: '#FF9F45', stroke: '#3D0F10', strokeWidth: 4.6 },
      HEAL: { size: 19, color: '#6EFFA8', stroke: '#0C3B22', strokeWidth: 3.8 }
    },

    // WebAudio 程序化音效合成与 50ms 并发节流配置
    AUDIO: {
      DEFAULT_MUTED: false,
      MASTER_GAIN: 0.34,
      THROTTLE_MS: 50,
      MAX_CONCURRENT_VOICES: 12,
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
      LEVEL_UP: {
        throttleMs: 120,
        notes: [523.25, 659.25, 783.99, 1046.5],
        stepDelay: 0.065,
        noteDuration: 0.26,
        gain: 0.22
      },
      ULTIMATE: {
        throttleMs: 150,
        duration: 0.52,
        subStartFreq: 135,
        subEndFreq: 34,
        subGain: 0.42,
        noiseDuration: 0.38,
        noiseFilterStart: 620,
        noiseFilterEnd: 110,
        noiseGain: 0.26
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

    // 第 2 层与第 4 层：3 种普通怪 + 关底 Boss 基础配置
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
        MAX_CONCURRENT_WINDUP: 4, // 最多同时 4 只普通冲锋怪蓄力画红线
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
        TELEGRAPH_BEAM_WIDTH: 16,
        TELEGRAPH_CORE_WIDTH: 3.6,
        TELEGRAPH_ARROW_SIZE: 10,
        TELEGRAPH_BEAM_COLOR: 'rgba(255, 56, 86, 0.19)',
        TELEGRAPH_FILL_COLOR: 'rgba(255, 62, 92, 0.36)',
        TELEGRAPH_CORE_COLOR: 'rgba(255, 92, 114, 0.94)',
        TELEGRAPH_PULSE_COLOR: 'rgba(255, 224, 230, 0.96)',
        TELEGRAPH_RING_COLOR: 'rgba(255, 76, 102, 0.78)'
      },

      SHADOW_COLOR: 'rgba(5, 7, 14, 0.46)',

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
        },
        boss: {
          key: 'boss',
          name: '暗影猫王',
          maxHp: 2200,
          speed: 86,
          radius: 42,
          contactDamage: 24,
          expValue: 25,
          knockbackResist: 0.14,
          animFreq: 5.2,
          bobAmp: 3.4,
          squashAmp: 0.055,
          deathSparkColor: '#FF84B2'
        }
      }
    },

    // 3 分钟刷怪曲线配置（同屏目标数 20 -> 300，硬上限 350）
    SPAWN: {
      MATCH_DURATION: 180,
      START_TARGET_COUNT: 20,
      END_TARGET_COUNT: 300,
      HARD_CAP: 350,
      SPAWN_MARGIN_MIN: 46,
      SPAWN_MARGIN_MAX: 118,
      MAX_SPAWN_PER_FRAME: 12,
      CATCHUP_MULTIPLIER: 2.4,
      REPOSITION_DISTANCE: 860,
      TIMELINE: [
        { time: 0, targetCount: 20, spawnRate: 5.5, weights: { swarm: 0.80, tank: 0.12, charger: 0.08 } },
        { time: 30, targetCount: 55, spawnRate: 9.0, weights: { swarm: 0.72, tank: 0.15, charger: 0.13 } },
        { time: 60, targetCount: 110, spawnRate: 14.0, weights: { swarm: 0.66, tank: 0.18, charger: 0.16 } },
        { time: 120, targetCount: 210, spawnRate: 22.0, weights: { swarm: 0.60, tank: 0.22, charger: 0.18 } },
        { time: 180, targetCount: 300, spawnRate: 32.0, weights: { swarm: 0.56, tank: 0.24, charger: 0.20 } }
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
