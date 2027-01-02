(function (Game) {
  'use strict';

  /**
   * 战斗与成长核心模块（Step 4）：
   * - 怪物、子弹、经验豆、底层范围特效、闪电折线、粒子全部走 ObjectPool 复用
   * - 碰撞、索敌、范围爆炸、怪群防重叠全部走 SpatialHashGrid，零 GC 复用数组
   * - 冲锋怪并发蓄力上限（CONFIG.ENEMIES.CHARGER.MAX_CONCURRENT_WINDUP）
   * - 经验豆掉落、超上限自动合豆、两阶段磁吸（先微回弹再加速飞向主角）
   * - 三选一随机不重复升级卡池（新武器解锁 / 武器升级 / 4 种通用被动）与全局攻速联动
   */
  var TWO_PI = Math.PI * 2;
  var GOLDEN_ANGLE = 2.399963229728653;

  var AI_STATE = {
    CHASE: 0,
    WINDUP: 1,
    DASH: 2,
    RING_NOVA_WINDUP: 3
  };

  var GEM_STATE = {
    IDLE: 0,
    RECOIL: 1,
    PULL: 2
  };

  var MAX_LIGHTNING_NODES = 12;
  var MAX_LIGHTNING_FORKS = 36;
  var MAX_ORBIT_SWORDS = 8;

  // 对象池与空间哈希网格
  var enemyPool = null;
  var projectilePool = null;
  var bossProjectilePool = null;
  var groundEffectPool = null;
  var groundZonePool = null;
  var meteorPool = null;
  var thunderStrikePool = null;
  var lightningPool = null;
  var particlePool = null;
  var expGemPool = null;
  var potionPool = null;
  var chestPool = null;
  var floatingTextPool = null;
  var enemyGrid = null;

  var nextEnemyId = 1;
  var nextGemOrder = 1;
  var nextPotionOrder = 1;
  var nextChestOrder = 1;
  var lightningVisitStamp = 1;
  var spawnAccumulator = 0;
  var lowPerfMode = false;
  var highDensityMode = false;
  var combatFrameId = 0;

  // v2.23 预分配零 GC 受击滑窗与定期收豆计时（防 Boss 伤害尖峰 + 稳定 Lv.15 经验获取 + 飘字避让主角脸部）
  var HURT_WINDOW_SLOTS = 8;
  var playerHurtTimes = new Float32Array(HURT_WINDOW_SLOTS);
  var playerHurtAmounts = new Float32Array(HURT_WINDOW_SLOTS);
  var playerHurtHead = 0;
  var gemPeriodicSweepTimer = 0;
  var paceFloorCheckTimer = 0;
  var lastFramePlayerX = 0;
  var lastFramePlayerY = 0;
  var lastFramePlayerStageIdx = 0;

  // 预分配复用缓冲，确保主循环零 GC 分配
  var waveSample = {
    targetCount: 20,
    spawnRate: 5,
    wSwarm: 0.8,
    wTank: 0.12,
    wCharger: 0.08
  };

  var spawnPos = { x: 0, y: 0 };
  var sepQueryBuf = [];
  var weaponQueryBuf = [];
  var aoeQueryBuf = [];
  var mergePickBuf = [];
  var clusterTargetX = new Float32Array(8);
  var clusterTargetY = new Float32Array(8);

  // 预分配环绕飞剑实时世界坐标（供第 6 层 / 第 4.5 层竖状剑阵渲染直接读取）
  var orbitSwords = [];
  for (var sw = 0; sw < MAX_ORBIT_SWORDS; sw++) {
    orbitSwords.push({
      active: false,
      x: 0,
      y: 0,
      angle: 0,
      length: 28,
      orbitRadius: 52,
      scale: 1.7,
      isMax: false
    });
  }
  var activeOrbitSwordCount = 0;

  // ---- 帧率保护、动态难度采样、关卡配置与经验曲线辅助 ----

  function shouldSkipDecorParticle() {
    if (!lowPerfMode) {
      return false;
    }
    var guard = Game.CONFIG.PERF_GUARD;
    var keepRatio = guard ? guard.DECOR_PARTICLE_KEEP_RATIO : 0.4;
    return Math.random() >= keepRatio;
  }

  function getEffectiveParticleCap() {
    var cfg = Game.CONFIG;
    var hdCfg = cfg.HIGH_DENSITY_GUARD;
    var cap = cfg.POOL.PARTICLE_HARD_CAP || cfg.POOL.PARTICLE_INITIAL_CAPACITY;
    if (criticalLowFpsMode && hdCfg && hdCfg.CRITICAL_PARTICLE_HARD_CAP > 0) {
      cap = Math.min(cap, hdCfg.CRITICAL_PARTICLE_HARD_CAP);
    } else if (severeLowFpsMode && hdCfg && hdCfg.SEVERE_PARTICLE_HARD_CAP > 0) {
      cap = Math.min(cap, hdCfg.SEVERE_PARTICLE_HARD_CAP);
    } else if (ultraDensityMode && hdCfg && hdCfg.ULTRA_PARTICLE_HARD_CAP > 0) {
      cap = Math.min(cap, hdCfg.ULTRA_PARTICLE_HARD_CAP);
    } else if (highDensityMode && hdCfg && hdCfg.PARTICLE_HARD_CAP > 0) {
      cap = Math.min(cap, hdCfg.PARTICLE_HARD_CAP);
    }
    if (mobilePerfMode && severeLowFpsMode && hdCfg && hdCfg.MOBILE_T2_PARTICLE_CAP > 0) {
      cap = Math.min(cap, hdCfg.MOBILE_T2_PARTICLE_CAP);
    } else if (mobilePerfMode && lowPerfMode && hdCfg && hdCfg.MOBILE_T1_PARTICLE_CAP > 0) {
      cap = Math.min(cap, hdCfg.MOBILE_T1_PARTICLE_CAP);
    } else if (mobilePerfMode && highDensityMode && hdCfg && hdCfg.MOBILE_PARTICLE_HARD_CAP > 0) {
      cap = Math.min(cap, hdCfg.MOBILE_PARTICLE_HARD_CAP);
    }
    if (mobilePerfMode && bossActiveMode && hdCfg && hdCfg.BOSS_MOBILE_PARTICLE_CAP > 0) {
      cap = Math.min(cap, hdCfg.BOSS_MOBILE_PARTICLE_CAP);
    }
    return cap;
  }

  function isDotSecondaryParticleSuppressed() {
    var hdCfg = Game.CONFIG.HIGH_DENSITY_GUARD;
    return !!(highDensityMode && hdCfg && hdCfg.DISABLE_DOT_SECONDARY_PARTICLES);
  }

  var ultraDensityMode = false;
  var severeLowFpsMode = false;
  var criticalLowFpsMode = false;
  var mobilePerfMode = false;
  var bossActiveMode = false;

  function updateHighDensityState(state) {
    var cfg = Game.CONFIG;
    var hdCfg = cfg.HIGH_DENSITY_GUARD;
    var activeEnemies = enemyPool ? enemyPool.activeCount : 0;
    var bossActive = !!(state && state.boss && state.boss.active && !state.boss.defeated);
    var isCritical = !!(state && state.perf && state.perf.criticalLowFpsMode);
    var isSevere = isCritical || !!(state && state.perf && state.perf.severeLowFpsMode);
    var isMob = !!(state && state.perf && state.perf.isMobile);
    var threshold = hdCfg && hdCfg.ENEMY_COUNT_THRESHOLD !== undefined ? hdCfg.ENEMY_COUNT_THRESHOLD : 40;
    var ultraThreshold = hdCfg && hdCfg.ULTRA_DENSITY_THRESHOLD !== undefined ? hdCfg.ULTRA_DENSITY_THRESHOLD : 80;
    var active = !!(
      hdCfg &&
      hdCfg.ENABLED &&
      (isSevere || (hdCfg.ACTIVATE_ON_BOSS && bossActive) || activeEnemies > threshold || (isMob && activeEnemies >= 22))
    );
    var ultra = !!(
      active &&
      (isSevere || activeEnemies > ultraThreshold || lowPerfMode || (isMob && activeEnemies >= 28))
    );
    highDensityMode = active;
    ultraDensityMode = ultra;
    severeLowFpsMode = isSevere;
    criticalLowFpsMode = isCritical;
    mobilePerfMode = isMob;
    bossActiveMode = bossActive;

    if (state && state.perf) {
      state.perf.highDensityMode = active;
      state.perf.ultraDensityMode = ultra;
    }

    if (groundZonePool && groundZonePool.setDynamicLimits) {
      if (isSevere || (isMob && (active || lowPerfMode))) {
        var mobZoneCap = isSevere
          ? ((hdCfg && hdCfg.SEVERE_GROUND_ZONE_MAX_VISIBLE) || 3)
          : ((hdCfg && hdCfg.MOBILE_GROUND_ZONE_MAX_VISIBLE) || 4);
        groundZonePool.setDynamicLimits(mobZoneCap, 0);
      } else if (ultra) {
        groundZonePool.setDynamicLimits(
          (hdCfg && hdCfg.ULTRA_GROUND_ZONE_MAX_VISIBLE) || 5,
          0
        );
      } else if (active) {
        groundZonePool.setDynamicLimits(
          (hdCfg && hdCfg.GROUND_ZONE_MAX_VISIBLE) || 6,
          0
        );
      } else {
        groundZonePool.setDynamicLimits(cfg.POOL.GROUND_ZONE_MAX_CAPACITY || 10, 0);
      }
    }

    if (active) {
      var ptCap = getEffectiveParticleCap();
      if (particlePool && particlePool.activeCount > ptCap) {
        while (particlePool.activeCount > ptCap) {
          particlePool.release(particlePool.items[0]);
        }
      }
      var ftCap = isSevere
        ? ((hdCfg && hdCfg.SEVERE_FLOATING_TEXT_HARD_CAP) || 6)
        : (ultra
          ? ((hdCfg && hdCfg.ULTRA_FLOATING_TEXT_HARD_CAP) || 10)
          : ((hdCfg && hdCfg.FLOATING_TEXT_HARD_CAP) || 16));
      if (isMob && (active || lowPerfMode) && hdCfg && hdCfg.MOBILE_FLOATING_TEXT_HARD_CAP > 0) {
        ftCap = Math.min(ftCap, hdCfg.MOBILE_FLOATING_TEXT_HARD_CAP);
      }
      if (floatingTextPool && floatingTextPool.activeCount > ftCap) {
        while (floatingTextPool.activeCount > ftCap) {
          var evictFt = floatingTextPool.items[0];
          for (var fi = 0; fi < floatingTextPool.activeCount; fi++) {
            if (floatingTextPool.items[fi].kind === 'normal') {
              evictFt = floatingTextPool.items[fi];
              break;
            }
          }
          floatingTextPool.release(evictFt);
        }
      }
    }
  }

  function sampleTimelineValue(timeline, elapsedTime, field) {
    if (!timeline || timeline.length === 0) {
      return 1;
    }
    var t = elapsedTime > 0 ? elapsedTime : 0;
    var len = timeline.length;
    if (t <= timeline[0].time) {
      return timeline[0][field];
    }
    if (t >= timeline[len - 1].time) {
      return timeline[len - 1][field];
    }
    for (var i = 0; i < len - 1; i++) {
      var prev = timeline[i];
      var next = timeline[i + 1];
      if (t >= prev.time && t <= next.time) {
        var span = next.time - prev.time;
        var ratio = span > 0 ? (t - prev.time) / span : 1;
        return prev[field] + (next[field] - prev[field]) * ratio;
      }
    }
    return timeline[len - 1][field];
  }

  function sampleTimeHpMult(elapsedTime) {
    var dyn = Game.CONFIG.DYNAMIC_DIFFICULTY;
    return sampleTimelineValue(dyn && dyn.TIME_HP_TIMELINE, elapsedTime, 'hpMult');
  }

  function sampleTimeDamageMult(elapsedTime) {
    var dyn = Game.CONFIG.DYNAMIC_DIFFICULTY;
    return sampleTimelineValue(dyn && dyn.TIME_DAMAGE_TIMELINE, elapsedTime, 'dmgMult');
  }

  function sampleTimeSpeedMult(elapsedTime) {
    var dyn = Game.CONFIG.DYNAMIC_DIFFICULTY;
    return sampleTimelineValue(dyn && dyn.TIME_SPEED_TIMELINE, elapsedTime, 'speedMult');
  }

  function sampleSwarmGemDropChance(elapsedTime) {
    var timeline = Game.CONFIG.SPAWN && Game.CONFIG.SPAWN.SWARM_GEM_DROP_TIMELINE;
    if (!timeline || timeline.length === 0) {
      return 1;
    }
    var t = elapsedTime > 0 ? elapsedTime : 0;
    var chance = timeline[0].chance;
    for (var i = 0; i < timeline.length; i++) {
      if (t >= timeline[i].time) {
        chance = timeline[i].chance;
      } else {
        break;
      }
    }
    return chance;
  }

  var stageScalerSample = { hpMult: 1, dmgMult: 1, densityMult: 1, rampProgress: 1 };

  function getStageConfig(state) {
    var stages = Game.CONFIG.STAGES;
    var stageNum = state && state.meta ? state.meta.currentStage : 1;
    var idx = stageNum - 1;
    if (idx < 0) idx = 0;
    if (idx >= stages.length) idx = stages.length - 1;
    return stages[idx];
  }

  /**
   * 跨关开局平滑倍率：第 2 关及以后开局前 30s 保持上一关温和起步水平，在 0~45s 内线性平滑过渡至本关完整难度倍率
   */
  function getEffectiveStageScalers(state, out) {
    var target = out || stageScalerSample;
    var cfg = Game.CONFIG;
    var stages = cfg.STAGES;
    var dynCfg = cfg.DYNAMIC_DIFFICULTY;
    var stageNum = state && state.meta ? state.meta.currentStage : 1;
    var idx = stageNum - 1;
    if (idx < 0) idx = 0;
    if (idx >= stages.length) idx = stages.length - 1;
    var stageCfg = stages[idx];

    var fullHp = stageCfg ? stageCfg.enemyHpMult : 1;
    var fullDensity = stageCfg ? stageCfg.spawnDensityMult : 1;
    var dmgStep = dynCfg ? (dynCfg.STAGE_DAMAGE_STEP || 0) : 0;
    var fullDmg = 1 + Math.max(0, stageNum - 1) * dmgStep;

    if (stageNum <= 1 || !dynCfg || !dynCfg.CROSS_STAGE_RAMP_ENABLED) {
      var s1Ease = dynCfg && dynCfg.STAGE1_OPENING_EASE;
      var s1Elapsed = state ? (state.elapsedTime || 0) : 0;
      var s1Dmg = fullDmg;
      var s1Den = fullDensity;
      if (stageNum <= 1 && s1Ease && s1Ease.ENABLED && s1Elapsed < (s1Ease.DURATION || 90)) {
        s1Dmg *= s1Elapsed < (s1Ease.EARLY_DAMAGE_END || 60)
          ? (s1Ease.EARLY_DAMAGE_MULT || 0.70)
          : (s1Ease.MID_DAMAGE_MULT || 0.85);
        var denEaseEnd = s1Ease.DENSITY_EASE_END !== undefined ? s1Ease.DENSITY_EASE_END : 45;
        var denFullAt = s1Ease.DENSITY_FULL_AT !== undefined ? s1Ease.DENSITY_FULL_AT : 60;
        var baseDenEase = s1Ease.DENSITY_MULT || 0.84;
        if (s1Elapsed <= denEaseEnd) {
          s1Den *= baseDenEase;
        } else if (s1Elapsed < denFullAt && denFullAt > denEaseEnd) {
          var denT = (s1Elapsed - denEaseEnd) / (denFullAt - denEaseEnd);
          s1Den *= baseDenEase + (1 - baseDenEase) * denT;
        }
      }
      target.hpMult = fullHp;
      target.dmgMult = s1Dmg;
      target.densityMult = s1Den;
      target.rampProgress = 1;
      return target;
    }

    var prevStageCfg = stages[Math.max(0, idx - 1)];
    var prevDmg = 1 + Math.max(0, stageNum - 2) * dmgStep;
    var densityFactor = dynCfg.CROSS_STAGE_OPENING_DENSITY_FACTOR || 0.90;
    var damageFactor = dynCfg.CROSS_STAGE_OPENING_DAMAGE_FACTOR || 0.85;
    var hpFactor = dynCfg.CROSS_STAGE_OPENING_HP_FACTOR || 0.85;

    var startDensity = Math.max(1.0, (prevStageCfg ? prevStageCfg.spawnDensityMult : 1) * densityFactor);
    var startDmg = Math.max(1.0, prevDmg * damageFactor);
    var startHp = Math.max(1.0, (prevStageCfg ? prevStageCfg.enemyHpMult : 1) * hpFactor);

    var rampDur = dynCfg.CROSS_STAGE_RAMP_DURATION || 45;
    var elapsed = state ? (state.elapsedTime || 0) : 0;
    var t = rampDur > 0 ? elapsed / rampDur : 1;
    if (t < 0) t = 0;
    if (t > 1) t = 1;

    target.hpMult = startHp + (fullHp - startHp) * t;
    target.dmgMult = startDmg + (fullDmg - startDmg) * t;
    target.densityMult = startDensity + (fullDensity - startDensity) * t;
    target.rampProgress = t;

    // v2.3：第 4 关起前 75 秒平滑减压保护（从 0.84x 密度 / 0.82x 伤害随时间线性淡出至 1.00x，彻底消除 60s 硬跳涨）
    var lateStartStage = dynCfg.LATE_STAGE_OPENING_START_STAGE || 4;
    var lateDur = dynCfg.LATE_STAGE_OPENING_DURATION || 75;
    if (stageNum >= lateStartStage && lateDur > 0 && elapsed < lateDur) {
      var lateT = elapsed / lateDur;
      if (lateT < 0) lateT = 0;
      if (lateT > 1) lateT = 1;
      var lateDensityBase = dynCfg.LATE_STAGE_OPENING_DENSITY_MULT || 0.84;
      var lateDamageBase = dynCfg.LATE_STAGE_OPENING_DAMAGE_MULT || 0.82;
      target.densityMult *= lateDensityBase + (1 - lateDensityBase) * lateT;
      target.dmgMult *= lateDamageBase + (1 - lateDamageBase) * lateT;
    }

    // v2.16 P0：第 6~8 关 Boss 前分段承伤平滑（75~115s 0.86x、115~150s 0.78x）+ 复活后 16s 过渡保护，确保复活必见 Boss
    var hsCurve = dynCfg && dynCfg.HIGH_STAGE_PREBOSS_CURVE;
    var bossSpawnedNow = !!(state && state.boss && state.boss.spawned);
    if (
      hsCurve &&
      hsCurve.ENABLED &&
      !bossSpawnedNow &&
      stageNum >= (hsCurve.START_STAGE || 6) &&
      stageNum <= (hsCurve.END_STAGE || 8)
    ) {
      if (elapsed >= (hsCurve.LATE_START_SEC || 115)) {
        target.dmgMult *= (hsCurve.LATE_DAMAGE_MULT || 0.78);
      } else if (elapsed >= (hsCurve.MID_START_SEC || 75)) {
        target.dmgMult *= (hsCurve.MID_DAMAGE_MULT || 0.86);
      }
      if (state && state.combat && (state.combat.postReviveBridgeTimer || 0) > 0) {
        target.dmgMult *= (hsCurve.POST_REVIVE_BRIDGE_DAMAGE_MULT || 0.76);
      }
    }

    return target;
  }

  function getPlayerAtkMult(state) {
    var cfg = Game.CONFIG;
    var bonusPerClear = cfg.PERMA_ATK_BONUS_PER_CLEAR || 0;
    var clears = state && state.meta ? state.meta.clearedStageCount : 0;
    if (clears < 0) clears = 0;
    var dailyPct = state && state.meta ? (state.meta.dailyBonusAtkPct || 0) : 0;
    var capPct = cfg.META_ATTACK_CAP_PCT !== undefined ? cfg.META_ATTACK_CAP_PCT : 24;
    var rawMetaBonusPct = clears * bonusPerClear * 100 + dailyPct;
    var cappedMetaBonusPct = rawMetaBonusPct > capPct ? capPct : rawMetaBonusPct;
    var permaMult = 1 + cappedMetaBonusPct / 100;
    var runPct = state && state.endgameBuffs ? (state.endgameBuffs.damagePct || 0) : 0;
    return permaMult * (1 + runPct / 100);
  }

  function getExpForLevel(level) {
    var expCfg = Game.CONFIG.EXP;
    var table = expCfg.LEVEL_THRESHOLDS;
    var idx = level - 1;
    if (idx < 0) idx = 0;
    if (idx < table.length) {
      return table[idx];
    }
    var extraLevels = idx - table.length + 1;
    var lastVal = table[table.length - 1];
    return (
      lastVal +
      extraLevels * expCfg.GROWTH_BASE_INCREMENT +
      Math.floor((extraLevels * (extraLevels - 1)) * 0.5) * expCfg.GROWTH_EXTRA_PER_LEVEL
    );
  }

  function resolveGemTier(value) {
    var expCfg = Game.CONFIG.EXP;
    if (value >= expCfg.SUPER_VALUE_THRESHOLD) {
      return 3;
    }
    if (value >= expCfg.TANK_VALUE_THRESHOLD) {
      return 2;
    }
    if (value >= expCfg.CHARGER_VALUE_THRESHOLD) {
      return 1;
    }
    return 0;
  }

  // ---- 对象池工厂与重置函数 ----

  function createBossProjectile() {
    return {
      active: false,
      _poolIndex: -1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      speed: 220,
      radius: 9.5,
      damage: 11,
      life: 0,
      maxLife: 3.8,
      isHoming: false,
      homingTimer: 0
    };
  }

  function resetBossProjectile(bp) {
    bp.x = 0;
    bp.y = 0;
    bp.vx = 0;
    bp.vy = 0;
    bp.speed = 220;
    bp.radius = 9.5;
    bp.damage = 11;
    bp.life = 0;
    bp.maxLife = 3.8;
    bp.isHoming = false;
    bp.homingTimer = 0;
  }

  function clearBossProjectiles() {
    if (!bossProjectilePool) return;
    bossProjectilePool.releaseAll();
  }

  function spawnBossVolley(bossEntity, state) {
    if (!bossProjectilePool || !bossEntity || !state || !state.player) return;
    var bpCfg = Game.CONFIG.BOSS && Game.CONFIG.BOSS.PROJECTILES;
    if (!bpCfg || !bpCfg.ENABLED) return;
    var isP2 = bossEntity.bossPhase >= 2 || !!(state.boss && state.boss.phase >= 2);
    var count = isP2 ? (bpCfg.VOLLEY_COUNT_P2 || 5) : (bpCfg.VOLLEY_COUNT_P1 || 3);
    var speed = isP2 ? (bpCfg.SPEED_P2 || 255) : (bpCfg.SPEED_P1 || 225);
    var spread = bpCfg.FAN_SPREAD_RAD || 0.34;
    var stageNum = (state.meta && state.meta.currentStage) || 1;
    var stageMult = 1 + Math.max(0, stageNum - 1) * (bpCfg.STAGE_DAMAGE_STEP || 0.04);
    var dmg = Math.max(1, Math.round((bpCfg.BASE_DAMAGE || 11) * stageMult));
    if (isP2 && stageNum >= 6 && Game.CONFIG.BOSS.PHASE2 && Game.CONFIG.BOSS.PHASE2.HIGH_STAGE_DAMAGE_MULT > 0) {
      dmg = Math.max(1, Math.round(dmg * Game.CONFIG.BOSS.PHASE2.HIGH_STAGE_DAMAGE_MULT));
    }

    var dx = state.player.x - bossEntity.x;
    var dy = state.player.y - bossEntity.y;
    // v2.27 P1-2：持续远距风筝时弹幕中心做轻度速度预判拦截，打破无脑直线贴边绕圈
    var akCfgV = Game.CONFIG.BOSS && Game.CONFIG.BOSS.ANTI_KITE;
    if (akCfgV && akCfgV.ENABLED && (bossEntity.kiteTimer || 0) >= (akCfgV.LEAD_MIN_KITE_SECONDS || 1.1)) {
      var leadSec = akCfgV.LEAD_PREDICT_SECONDS || 0.32;
      dx += (state.player.vx || 0) * leadSec;
      dy += (state.player.vy || 0) * leadSec;
    }
    var baseAng = Math.atan2(dy, dx);
    var midIdx = (count - 1) * 0.5;
    for (var i = 0; i < count; i++) {
      if (bossProjectilePool.activeCount >= (Game.CONFIG.POOL.BOSS_PROJECTILE_INITIAL_CAPACITY || 28)) {
        break;
      }
      var offsetIdx = i - midIdx;
      var ang = baseAng + offsetIdx * spread;
      var bp = bossProjectilePool.acquire();
      bp.x = bossEntity.x + Math.cos(ang) * (bossEntity.radius * 0.65);
      bp.y = bossEntity.y + Math.sin(ang) * (bossEntity.radius * 0.65);
      bp.speed = speed;
      bp.vx = Math.cos(ang) * speed;
      bp.vy = Math.sin(ang) * speed;
      bp.radius = bpCfg.RADIUS || 9.5;
      bp.damage = dmg;
      bp.life = bpCfg.LIFE_SECONDS || 3.8;
      bp.maxLife = bp.life;
      bp.isHoming = isP2 && Math.abs(offsetIdx) < 0.01;
      bp.homingTimer = bp.isHoming ? (bpCfg.HOMING_DURATION || 1.40) : 0;
      bp.fromElite = false;
    }
    spawnSparkBurst(bossEntity.x, bossEntity.y, 6, bpCfg.MID_COLOR || '#FF4B8B', 70, 170, true);
  }

  // v2.25 P0-3：Boss 二阶段专属记忆点技能「暗影环爆」释放 8 向慢速环弹 + 范围冲击（清晰可躲，死亡瞬清）
  function triggerBossRingNovaBurst(bossEntity, state) {
    if (!bossEntity || !state || !state.player) return;
    var bossCfg = Game.CONFIG.BOSS || {};
    var rnCfg = bossCfg.RING_NOVA || {};
    var bpCfg = bossCfg.PROJECTILES || {};
    var rad = rnCfg.RADIUS || 146;
    var p = state.player;
    var dx = p.x - bossEntity.x;
    var dy = p.y - bossEntity.y;
    var hitDist = rad + ((Game.CONFIG.PLAYER && Game.CONFIG.PLAYER.RADIUS) || 22) - 4;
    if (dx * dx + dy * dy <= hitDist * hitDist) {
      var dmgNova = rnCfg.DAMAGE || 15;
      var stageN = (state.meta && state.meta.currentStage) || 1;
      if (stageN >= 6 && bossCfg.PHASE2 && bossCfg.PHASE2.HIGH_STAGE_DAMAGE_MULT > 0) {
        dmgNova = Math.max(1, Math.round(dmgNova * bossCfg.PHASE2.HIGH_STAGE_DAMAGE_MULT));
      }
      var actualNova = applyPlayerDamage(dmgNova, state, 'boss');
      if (actualNova > 0 && state.boss) {
        state.boss.playerDamageTaken = (state.boss.playerDamageTaken || 0) + actualNova;
      }
    }
    spawnGroundEffect('bossAuraBurst', bossEntity.x, bossEntity.y, rad * 1.08, 0.48);
    spawnSparkBurst(bossEntity.x, bossEntity.y, 16, '#FF4B8B', 110, 260, true);
    if (bossProjectilePool && rnCfg.ORB_COUNT > 0) {
      var orbCnt = rnCfg.ORB_COUNT || 8;
      var orbSpd = rnCfg.ORB_SPEED || 184;
      var orbDmg = rnCfg.ORB_DAMAGE || 9;
      var orbRad = rnCfg.ORB_RADIUS || 8.6;
      var orbLife = rnCfg.ORB_LIFE || 3.2;
      var baseAng = Math.atan2(dy, dx) + (Math.PI / orbCnt);
      var poolCap = (Game.CONFIG.POOL && Game.CONFIG.POOL.BOSS_PROJECTILE_INITIAL_CAPACITY) || 28;
      for (var i = 0; i < orbCnt; i++) {
        if (bossProjectilePool.activeCount >= poolCap) break;
        var ang = baseAng + (TWO_PI * i) / orbCnt;
        var bp = bossProjectilePool.acquire();
        bp.x = bossEntity.x + Math.cos(ang) * (bossEntity.radius * 0.72);
        bp.y = bossEntity.y + Math.sin(ang) * (bossEntity.radius * 0.72);
        bp.speed = orbSpd;
        bp.vx = Math.cos(ang) * orbSpd;
        bp.vy = Math.sin(ang) * orbSpd;
        bp.radius = orbRad;
        bp.damage = orbDmg;
        bp.life = orbLife;
        bp.maxLife = orbLife;
        bp.isHoming = false;
        bp.homingTimer = 0;
        bp.fromElite = false;
      }
    }
    if (state.boss) {
      state.boss.p2RingNovas = (state.boss.p2RingNovas || 0) + 1;
      state.boss.p2SkillCycles = (state.boss.p2Charges || 0) + (state.boss.p2Barrages || 0) + (state.boss.p2RingNovas || 0);
      logBossPhase(state, 'p2_ring_nova', 'count=' + state.boss.p2RingNovas);
    }
  }

  function spawnEliteBolt(eliteEntity, state) {
    if (!bossProjectilePool || !eliteEntity || !state || !state.player) return;
    var midCfg = Game.CONFIG.SPAWN && Game.CONFIG.SPAWN.MID_LV10_PRESSURE;
    var ebCfg = midCfg && midCfg.ELITE_BOLT;
    if (!ebCfg || !ebCfg.ENABLED) return;
    if (bossProjectilePool.activeCount >= (Game.CONFIG.POOL.BOSS_PROJECTILE_INITIAL_CAPACITY || 28)) return;
    var dx = state.player.x - eliteEntity.x;
    var dy = state.player.y - eliteEntity.y;
    var ang = Math.atan2(dy, dx);
    var spd = ebCfg.SPEED || 255;
    var bp = bossProjectilePool.acquire();
    bp.x = eliteEntity.x + Math.cos(ang) * (eliteEntity.radius * 0.7);
    bp.y = eliteEntity.y + Math.sin(ang) * (eliteEntity.radius * 0.7);
    bp.speed = spd;
    bp.vx = Math.cos(ang) * spd;
    bp.vy = Math.sin(ang) * spd;
    bp.radius = ebCfg.RADIUS || 8.2;
    bp.damage = ebCfg.DAMAGE || 7;
    bp.life = ebCfg.LIFE_SECONDS || 3.2;
    bp.maxLife = bp.life;
    bp.isHoming = true;
    bp.homingTimer = ebCfg.HOMING_DURATION || 0.72;
    bp.fromElite = true;
  }

  function updateBossProjectiles(dt, state) {
    if (!bossProjectilePool || bossProjectilePool.activeCount === 0 || !state || !state.player) return;
    var bpCfg = (Game.CONFIG.BOSS && Game.CONFIG.BOSS.PROJECTILES) || {};
    var turnRate = bpCfg.HOMING_TURN_RATE || 1.35;
    var p = state.player;
    var hurtR = (Game.CONFIG.PLAYER.RADIUS || 22) - (Game.CONFIG.PLAYER.HURT_RADIUS_MARGIN || 3);
    var items = bossProjectilePool.items;
    for (var i = bossProjectilePool.activeCount - 1; i >= 0; i--) {
      var bp = items[i];
      bp.life -= dt;
      if (bp.life <= 0) {
        bossProjectilePool.release(bp);
        continue;
      }
      if (bp.isHoming && bp.homingTimer > 0) {
        bp.homingTimer -= dt;
        var curAng = Math.atan2(bp.vy, bp.vx);
        var tgtAng = Math.atan2(p.y - bp.y, p.x - bp.x);
        var diff = tgtAng - curAng;
        while (diff > Math.PI) diff -= TWO_PI;
        while (diff < -Math.PI) diff += TWO_PI;
        var maxTurn = turnRate * dt;
        if (diff > maxTurn) diff = maxTurn;
        else if (diff < -maxTurn) diff = -maxTurn;
        var nextAng = curAng + diff;
        bp.vx = Math.cos(nextAng) * bp.speed;
        bp.vy = Math.sin(nextAng) * bp.speed;
      }
      bp.x += bp.vx * dt;
      bp.y += bp.vy * dt;

      var dx = bp.x - p.x;
      var dy = bp.y - p.y;
      var hitR = hurtR + bp.radius;
      if (dx * dx + dy * dy <= hitR * hitR) {
        var actualProjDmg = applyPlayerDamage(bp.damage, state, bp.fromElite ? 'normal' : 'boss_projectile');
        if (actualProjDmg > 0 && !bp.fromElite && state.boss && state.boss.active) {
          state.boss.playerDamageTaken = (state.boss.playerDamageTaken || 0) + actualProjDmg;
        }
        spawnSparkBurst(bp.x, bp.y, 5, bpCfg.MID_COLOR || '#FF4B8B', 75, 175, true);
        bossProjectilePool.release(bp);
      }
    }
  }

  function createEnemy() {
    return {
      active: false,
      _poolIndex: -1,
      _gridQueryStamp: 0,
      _lightningStamp: 0,
      id: 0,
      type: 'swarm',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      knockVx: 0,
      knockVy: 0,
      radius: 11,
      speed: 100,
      hp: 20,
      maxHp: 20,
      contactDamage: 5,
      expValue: 1,
      knockbackResist: 1,
      facingSign: 1,
      animPhase: 0,
      hitFlash: 0,
      swordHitTimer: 0,
      slowTimer: 0,
      slowFactor: 1,
      slowIsMax: false,
      // v1.4 持续异常状态（冻伤 / 灼伤 / 感电）
      frostbiteTimer: 0,
      frostbiteTickTimer: 0,
      frostbiteDamage: 0,
      frostTrailTimer: 0,
      burnTimer: 0,
      burnTickTimer: 0,
      burnDamage: 0,
      burnFlameTimer: 0,
      shockTimer: 0,
      shockTickTimer: 0,
      shockDamage: 0,
      shockArcPhase: 0,
      vulnTimer: 0,
      vulnMult: 1.0,
      lotusPoisonTimer: 0,
      lotusPoisonTickTimer: 0,
      lotusPoisonDamage: 0,
      chakramHitTimer: 0,
      aiState: AI_STATE.CHASE,
      aiTimer: 0,
      chargeCooldown: 0,
      chargeDirX: 0,
      chargeDirY: 0,
      telegraphStartX: 0,
      telegraphStartY: 0,
      telegraphEndX: 0,
      telegraphEndY: 0,
      telegraphProgress: 0,
      ringNovaCooldown: 0,
      ringNovaProgress: 0,
      ringNovaRadius: 0,
      isBossMinion: false,
      isElite: false
    };
  }

  function resetEnemy(e) {
    e._gridQueryStamp = 0;
    e._lightningStamp = 0;
    e.id = nextEnemyId++;
    e.isBossMinion = false;
    e.isElite = false;
    e.vx = 0;
    e.vy = 0;
    e.knockVx = 0;
    e.knockVy = 0;
    e.facingSign = 1;
    e.hitFlash = 0;
    e.swordHitTimer = 0;
    e.slowTimer = 0;
    e.slowFactor = 1;
    e.slowIsMax = false;
    e.frostbiteTimer = 0;
    e.frostbiteTickTimer = 0;
    e.frostbiteDamage = 0;
    e.frostTrailTimer = 0;
    e.burnTimer = 0;
    e.burnTickTimer = 0;
    e.burnDamage = 0;
    e.burnFlameTimer = 0;
    e.shockTimer = 0;
    e.shockTickTimer = 0;
    e.shockDamage = 0;
    e.shockArcPhase = Math.random() * TWO_PI;
    e.vulnTimer = 0;
    e.vulnMult = 1.0;
    e.lotusPoisonTimer = 0;
    e.lotusPoisonTickTimer = 0;
    e.lotusPoisonDamage = 0;
    e.chakramHitTimer = 0;
    e.aiState = AI_STATE.CHASE;
    e.aiTimer = 0;
    e.chargeCooldown = 0;
    e.chargeDirX = 0;
    e.chargeDirY = 0;
    e.telegraphStartX = 0;
    e.telegraphStartY = 0;
    e.telegraphEndX = 0;
    e.telegraphEndY = 0;
    e.telegraphProgress = 0;
    e.ringNovaCooldown = 0;
    e.ringNovaProgress = 0;
    e.ringNovaRadius = 0;
  }

  function createProjectile() {
    return {
      active: false,
      _poolIndex: -1,
      kind: 'fireball',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 13.5,
      damage: 30,
      explosionRadius: 72,
      life: 0,
      maxLife: 1.4,
      trailTimer: 0,
      level: 1,
      isMax: false,
      phase: 0,
      outTime: 0.48,
      hoverTime: 0.24,
      spinAngle: 0,
      speed: 460,
      hitInterval: 0.2,
      turnRate: 10,
      targetId: 0,
      vulnDuration: 0,
      vulnMult: 1.0
    };
  }

  function resetProjectile(p) {
    p.kind = 'fireball';
    p.x = 0;
    p.y = 0;
    p.vx = 0;
    p.vy = 0;
    p.life = 0;
    p.trailTimer = 0;
    p.level = 1;
    p.isMax = false;
    p.phase = 0;
    p.outTime = 0.48;
    p.hoverTime = 0.24;
    p.spinAngle = 0;
    p.speed = 460;
    p.hitInterval = 0.2;
    p.turnRate = 10;
    p.targetId = 0;
    p.vulnDuration = 0;
    p.vulnMult = 1.0;
  }

  function createGroundEffect() {
    return {
      active: false,
      _poolIndex: -1,
      kind: 'frostNova',
      x: 0,
      y: 0,
      maxRadius: 100,
      timer: 0,
      duration: 0.5,
      shardsSpawned: false,
      isMax: false,
      ultStyle: 'default',
      skinId: 'default',
      heroStage: 0
    };
  }

  function resetGroundEffect(g) {
    g.timer = 0;
    g.shardsSpawned = false;
    g.isMax = false;
    g.ultStyle = 'default';
    g.skinId = 'default';
    g.heroStage = 0;
  }

  function createMeteor() {
    return {
      active: false,
      _poolIndex: -1,
      delay: 0,
      timer: 0,
      duration: 0.34,
      startX: 0,
      startY: 0,
      targetX: 0,
      targetY: 0,
      x: 0,
      y: 0,
      size: 86,
      damage: 64,
      explosionRadius: 96,
      zoneDuration: 3.0,
      burnDuration: 3.0,
      burnDamage: 11,
      level: 3,
      trailTimer: 0
    };
  }

  function resetMeteor(m) {
    m.delay = 0;
    m.timer = 0;
    m.duration = 0.34;
    m.trailTimer = 0;
    m.level = 3;
  }

  function createThunderStrike() {
    return {
      active: false,
      _poolIndex: -1,
      delay: 0,
      timer: 0,
      duration: 0.34,
      impacted: false,
      x: 0,
      y: 0,
      damage: 46,
      chainCount: 5,
      jumpRange: 160,
      zoneRadius: 88,
      zoneDuration: 3.0,
      shockDuration: 3.0,
      shockDamage: 12,
      level: 3,
      seed: 0
    };
  }

  function resetThunderStrike(ts) {
    ts.delay = 0;
    ts.timer = 0;
    ts.duration = 0.34;
    ts.impacted = false;
    ts.level = 3;
    ts.seed = Math.random() * 1000;
  }

  function createLightningBolt() {
    return {
      active: false,
      _poolIndex: -1,
      nodesX: new Float32Array(MAX_LIGHTNING_NODES),
      nodesY: new Float32Array(MAX_LIGHTNING_NODES),
      nodeCount: 0,
      forkStartX: new Float32Array(MAX_LIGHTNING_FORKS),
      forkStartY: new Float32Array(MAX_LIGHTNING_FORKS),
      forkEndX: new Float32Array(MAX_LIGHTNING_FORKS),
      forkEndY: new Float32Array(MAX_LIGHTNING_FORKS),
      forkCount: 0,
      timer: 0,
      duration: 0.24,
      seed: 0,
      isMax: false
    };
  }

  function resetLightningBolt(b) {
    b.nodeCount = 0;
    b.forkCount = 0;
    b.timer = 0;
    b.isMax = false;
  }

  function createParticle() {
    return {
      active: false,
      _poolIndex: -1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 3,
      life: 0,
      maxLife: 0.25,
      color: '#FFFFFF',
      shape: 'circle', // 'circle' | 'diamond' | 'star'
      rot: 0,
      spin: 0
    };
  }

  function resetParticle(pt) {
    pt.life = 0;
    pt.shape = 'circle';
    pt.rot = 0;
    pt.spin = 0;
  }

  function createExpGem() {
    return {
      active: false,
      _poolIndex: -1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      value: 1,
      tier: 0,
      spawnOrder: 0,
      bobPhase: 0,
      magnetState: GEM_STATE.IDLE,
      magnetTimer: 0,
      pullSpeed: 0
    };
  }

  function resetExpGem(g) {
    g.vx = 0;
    g.vy = 0;
    g.value = 1;
    g.tier = 0;
    g.spawnOrder = nextGemOrder++;
    g.bobPhase = Math.random() * TWO_PI;
    g.magnetState = GEM_STATE.IDLE;
    g.magnetTimer = 0;
    g.pullSpeed = 0;
  }

  function createPotion() {
    return {
      active: false,
      _poolIndex: -1,
      kind: 'potion', // 'potion' | 'fish'
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      healAmount: 25,
      spawnOrder: 0,
      bobPhase: 0,
      magnetState: GEM_STATE.IDLE,
      magnetTimer: 0,
      pullSpeed: 0
    };
  }

  function resetPotion(ptn) {
    ptn.kind = 'potion';
    ptn.vx = 0;
    ptn.vy = 0;
    ptn.healAmount = Game.CONFIG.POTION.HEAL_AMOUNT;
    ptn.spawnOrder = nextPotionOrder++;
    ptn.bobPhase = Math.random() * TWO_PI;
    ptn.magnetState = GEM_STATE.IDLE;
    ptn.magnetTimer = 0;
    ptn.pullSpeed = 0;
  }

  function createChest() {
    return {
      active: false,
      _poolIndex: -1,
      kind: 'normal', // 'normal' | 'weapon_rescue'
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      spawnOrder: 0,
      bobPhase: 0,
      magnetState: GEM_STATE.IDLE,
      magnetTimer: 0,
      pullSpeed: 0
    };
  }

  function resetChest(ch) {
    ch.kind = 'normal';
    ch.vx = 0;
    ch.vy = 0;
    ch.spawnOrder = nextChestOrder++;
    ch.bobPhase = Math.random() * TWO_PI;
    ch.magnetState = GEM_STATE.IDLE;
    ch.magnetTimer = 0;
    ch.pullSpeed = 0;
  }

  function createFloatingText() {
    return {
      active: false,
      _poolIndex: -1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      text: '',
      kind: 'normal', // 'normal' | 'boss' | 'crit' | 'ultimate' | 'heal'
      numericValue: 0,
      frameId: 0,
      life: 0,
      maxLife: 0.62
    };
  }

  function resetFloatingText(ft) {
    ft.x = 0;
    ft.y = 0;
    ft.vx = 0;
    ft.vy = 0;
    ft.text = '';
    ft.kind = 'normal';
    ft.numericValue = 0;
    ft.frameId = 0;
    ft.life = 0;
    ft.maxLife = Game.CONFIG.DAMAGE_TEXT.LIFETIME;
  }

  // ---- 震屏、对象池飘字与回血药生成 ----

  function triggerScreenShake(state, intensity, duration) {
    if (!state || !state.camera) {
      return;
    }
    if (state.settings && state.settings.screenShake === false) {
      return;
    }
    var cam = state.camera;
    var curRemainingStrength = cam.shakeDuration > 0 && cam.shakeTimer > 0
      ? cam.shakeIntensity * (cam.shakeTimer / cam.shakeDuration)
      : 0;
    if (intensity >= curRemainingStrength) {
      cam.shakeIntensity = intensity;
      cam.shakeDuration = duration;
      cam.shakeTimer = duration;
      cam.shakeSeed = Math.random() * 100;
    }
  }

  function spawnFloatingText(x, y, text, kind, sideSign, rawDamage) {
    if (!floatingTextPool) {
      return null;
    }
    var cfg = Game.CONFIG;
    var dtCfg = cfg.DAMAGE_TEXT;
    var hdCfg = cfg.HIGH_DENSITY_GUARD;
    var useHighDensity = !!(highDensityMode && hdCfg && hdCfg.ENABLED);
    var useUltra = !!(useHighDensity && ultraDensityMode);
    var useSevere = !!(useHighDensity && severeLowFpsMode);
    var maxCap = useSevere
      ? (hdCfg.SEVERE_FLOATING_TEXT_HARD_CAP || 6)
      : (useUltra
        ? (hdCfg.ULTRA_FLOATING_TEXT_HARD_CAP || 10)
        : (useHighDensity
          ? (hdCfg.FLOATING_TEXT_HARD_CAP || 16)
          : (cfg.POOL.FLOATING_TEXT_HARD_CAP || cfg.POOL.FLOATING_TEXT_INITIAL_CAPACITY)));
    var normalSoftCap = useSevere
      ? (hdCfg.SEVERE_NORMAL_TEXT_SOFT_CAP || 2)
      : (useUltra
        ? (hdCfg.ULTRA_NORMAL_TEXT_SOFT_CAP || 5)
        : (useHighDensity
          ? (hdCfg.NORMAL_TEXT_SOFT_CAP || 10)
          : (dtCfg.NORMAL_TEXT_SOFT_CAP || 14)));
    if (mobilePerfMode && (useHighDensity || lowPerfMode) && hdCfg) {
      if (hdCfg.MOBILE_FLOATING_TEXT_HARD_CAP > 0) {
        maxCap = Math.min(maxCap, hdCfg.MOBILE_FLOATING_TEXT_HARD_CAP);
      }
      if (hdCfg.MOBILE_NORMAL_TEXT_SOFT_CAP > 0) {
        normalSoftCap = Math.min(normalSoftCap, hdCfg.MOBILE_NORMAL_TEXT_SOFT_CAP);
      }
    }
    var k = kind || 'normal';
    var isNormal = k === 'normal';
    var dmgVal = rawDamage > 0 ? Math.round(rawDamage) : 0;

    // 高密度战斗保护：相邻 64~82px 同帧同类型跳伤合并为 1 条，减少同帧重叠与绘制开销
    if (useHighDensity && dmgVal > 0 && k !== 'heal') {
      var mergeR = useSevere ? (hdCfg.SEVERE_MERGE_RADIUS || 82) : (hdCfg.SAME_FRAME_MERGE_RADIUS || 64);
      var mergeRSq = mergeR * mergeR;
      var activeItems = floatingTextPool.items;
      var activeLen = floatingTextPool.activeCount;
      for (var mi = 0; mi < activeLen; mi++) {
        var existing = activeItems[mi];
        if (existing.frameId !== combatFrameId || existing.kind !== k || existing.numericValue <= 0) {
          continue;
        }
        var mdx = existing.x - x;
        var mdy = existing.y - y;
        if (mdx * mdx + mdy * mdy <= mergeRSq) {
          existing.numericValue += dmgVal;
          existing.text = k === 'crit' ? existing.numericValue + '!' : String(existing.numericValue);
          existing.x = (existing.x + x) * 0.5;
          existing.y = (existing.y + y) * 0.5;
          return existing;
        }
      }
    }

    // 普通小额伤害飘字超过软上限即让位，优先保留暴击 / Boss 伤害 / 大招激光 / 回血数字
    if (isNormal && floatingTextPool.activeCount >= normalSoftCap) {
      return null;
    }

    if (floatingTextPool.activeCount >= maxCap) {
      if (isNormal) {
        return null;
      }
      // 重要飘字满池时，优先淘汰最旧的普通小额飘字，避免挤掉暴击/Boss/大招数字
      var evictTarget = floatingTextPool.items[0];
      for (var ei = 0; ei < floatingTextPool.activeCount; ei++) {
        if (floatingTextPool.items[ei].kind === 'normal') {
          evictTarget = floatingTextPool.items[ei];
          break;
        }
      }
      floatingTextPool.release(evictTarget);
    }

    var ft = floatingTextPool.acquire();
    var dirX = sideSign ? (sideSign > 0 ? 1 : -1) : (Math.random() < 0.5 ? -1 : 1);
    var driftSpeed = dtCfg.DRIFT_VX_MIN + Math.random() * (dtCfg.DRIFT_VX_MAX - dtCfg.DRIFT_VX_MIN);

    var outX = x + dirX * (4 + Math.random() * 6);
    var outY = y;
    // v2.23 P1-3：普通/暴击伤害飘字避让主角立绘上半身安全区，防止跳字盖住 Lv.15 战神终阶本体
    if (k === 'normal' || k === 'crit') {
      var safeCenterY = lastFramePlayerY - (lastFramePlayerStageIdx >= 3 ? 34 : 24);
      var safeR = lastFramePlayerStageIdx >= 3 ? 62 : 44;
      var sdx = outX - lastFramePlayerX;
      var sdy = outY - safeCenterY;
      var sdSq = sdx * sdx + sdy * sdy;
      if (sdSq < safeR * safeR) {
        var sd = sdSq > 0.01 ? Math.sqrt(sdSq) : 1;
        var nxS = sdSq > 0.01 ? sdx / sd : dirX;
        var nyS = sdSq > 0.01 ? sdy / sd : -0.35;
        outX = lastFramePlayerX + nxS * (safeR + 4);
        outY = safeCenterY + nyS * (safeR + 4);
      }
    }
    ft.x = outX;
    ft.y = outY;
    ft.vx = dirX * driftSpeed;
    ft.text = text;
    ft.kind = k;
    ft.numericValue = dmgVal;
    ft.frameId = combatFrameId;
    ft.life = 0;

    if (k === 'ultimate') {
      ft.vy = -dtCfg.CRIT_RISE_SPEED * 1.08;
      ft.maxLife = dtCfg.ULT_LIFETIME;
    } else if (k === 'crit') {
      ft.vy = -dtCfg.CRIT_RISE_SPEED;
      ft.maxLife = dtCfg.CRIT_LIFETIME;
    } else if (k === 'heal') {
      ft.vy = -dtCfg.HEAL_RISE_SPEED;
      ft.maxLife = dtCfg.HEAL_LIFETIME;
    } else {
      ft.vy = -dtCfg.RISE_SPEED;
      ft.maxLife = dtCfg.LIFETIME;
    }
    return ft;
  }

  function spawnPotion(x, y, options) {
    if (!potionPool) {
      return null;
    }
    var pCfg = Game.CONFIG.POTION;
    var opts = options || null;
    if (potionPool.activeCount >= pCfg.MAX_GROUND_POTIONS) {
      // 超过地面回血药上限时回收最旧的一瓶空闲回血药
      var items = potionPool.items;
      var oldest = null;
      for (var i = 0; i < potionPool.activeCount; i++) {
        var cur = items[i];
        if (cur.magnetState !== GEM_STATE.IDLE) {
          continue;
        }
        if (!oldest || cur.spawnOrder < oldest.spawnOrder) {
          oldest = cur;
        }
      }
      if (oldest) {
        potionPool.release(oldest);
      } else {
        return null;
      }
    }

    var ptn = potionPool.acquire();
    var ang = Math.random() * TWO_PI;
    var dist = Math.random() * pCfg.DROP_SCATTER_RADIUS;
    ptn.x = x + Math.cos(ang) * dist;
    ptn.y = y + Math.sin(ang) * dist;
    ptn.kind = opts && opts.kind ? opts.kind : 'potion';
    ptn.healAmount = opts && opts.healAmount > 0 ? opts.healAmount : pCfg.HEAL_AMOUNT;
    return ptn;
  }

  // ---- 粒子与底层特效生成（常态 140 / 高密度 80 硬上限 + 低帧率保护减产装饰粒子） ----

  function spawnSparkBurst(x, y, count, color, speedMin, speedMax, isCore) {
    var fxCfg = Game.CONFIG.EFFECTS;
    var maxCap = getEffectiveParticleCap();
    var sMin = speedMin !== undefined ? speedMin : fxCfg.PARTICLE_SPEED_MIN;
    var sMax = speedMax !== undefined ? speedMax : fxCfg.PARTICLE_SPEED_MAX;

    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
      }
      if (!isCore && shouldSkipDecorParticle()) {
        continue;
      }
      var pt = particlePool.acquire();
      var ang = Math.random() * TWO_PI;
      var spd = sMin + Math.random() * (sMax - sMin);
      pt.x = x;
      pt.y = y;
      pt.vx = Math.cos(ang) * spd;
      pt.vy = Math.sin(ang) * spd;
      pt.radius = fxCfg.PARTICLE_RADIUS_MIN + Math.random() * (fxCfg.PARTICLE_RADIUS_MAX - fxCfg.PARTICLE_RADIUS_MIN);
      pt.maxLife = fxCfg.PARTICLE_LIFE_MIN + Math.random() * (fxCfg.PARTICLE_LIFE_MAX - fxCfg.PARTICLE_LIFE_MIN);
      pt.life = 0;
      pt.color = color;
    }
  }

  function spawnFootstepDust(footX, footY, dirX, dirY) {
    var guard = Game.CONFIG.PERF_GUARD;
    if (!particlePool || (lowPerfMode && guard && guard.DISABLE_FOOTSTEP_DUST) || shouldSkipDecorParticle()) {
      return;
    }
    var sa = Game.CONFIG.PLAYER.SPRITE_ANIM;
    var maxCap = getEffectiveParticleCap();
    var minC = sa.DUST_COUNT_MIN;
    var maxC = sa.DUST_COUNT_MAX;
    var count = minC + Math.floor(Math.random() * (maxC - minC + 1));
    var backX = -(dirX || 0);
    var backY = -(dirY || 0);

    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
      }
      var pt = particlePool.acquire();
      var spread = (Math.random() - 0.5) * 1.1;
      var cosS = Math.cos(spread);
      var sinS = Math.sin(spread);
      var vxDir = backX * cosS - backY * sinS;
      var vyDir = backX * sinS + backY * cosS;
      var spd = sa.DUST_SPEED_MIN + Math.random() * (sa.DUST_SPEED_MAX - sa.DUST_SPEED_MIN);
      pt.x = footX + backX * 8 + (Math.random() - 0.5) * 8;
      pt.y = footY - 1 + (Math.random() - 0.5) * 4;
      pt.vx = vxDir * spd;
      pt.vy = vyDir * spd - 14;
      pt.radius = sa.DUST_RADIUS_MIN + Math.random() * (sa.DUST_RADIUS_MAX - sa.DUST_RADIUS_MIN);
      pt.life = 0;
      pt.maxLife = sa.DUST_LIFE_MIN + Math.random() * (sa.DUST_LIFE_MAX - sa.DUST_LIFE_MIN);
      pt.color = sa.DUST_COLOR;
      pt.shape = 'dust';
      pt.rot = 0;
      pt.spin = 0;
    }
  }

  function spawnEmberBurst(x, y, count, color, speedMin, speedMax, radiusMin, radiusMax) {
    if (!particlePool) {
      return;
    }
    var maxCap = getEffectiveParticleCap();
    var sMin = speedMin !== undefined ? speedMin : 120;
    var sMax = speedMax !== undefined ? speedMax : 340;
    var rMin = radiusMin !== undefined ? radiusMin : 2.6;
    var rMax = radiusMax !== undefined ? radiusMax : 4.8;

    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
      }
      if (shouldSkipDecorParticle()) {
        continue;
      }
      var pt = particlePool.acquire();
      var ang = Math.random() * TWO_PI;
      var spd = sMin + Math.random() * (sMax - sMin);
      pt.x = x + (Math.random() - 0.5) * 8;
      pt.y = y + (Math.random() - 0.5) * 8;
      pt.vx = Math.cos(ang) * spd;
      pt.vy = Math.sin(ang) * spd;
      pt.radius = rMin + Math.random() * (rMax - rMin);
      pt.life = 0;
      pt.maxLife = 0.28 + Math.random() * 0.24;
      pt.color = color || '#FFD65C';
      pt.shape = 'ember';
      pt.rot = ang;
      pt.spin = 0;
    }
  }

  function spawnStarSparkBurst(x, y, count, color) {
    if (!particlePool) {
      return;
    }
    var maxCap = getEffectiveParticleCap();
    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
      }
      if (shouldSkipDecorParticle()) {
        continue;
      }
      var pt = particlePool.acquire();
      var ang = Math.random() * TWO_PI;
      var spd = 30 + Math.random() * 75;
      pt.x = x + (Math.random() - 0.5) * 8;
      pt.y = y + (Math.random() - 0.5) * 8;
      pt.vx = Math.cos(ang) * spd;
      pt.vy = Math.sin(ang) * spd;
      pt.radius = 12 + Math.random() * 7;
      pt.life = 0;
      pt.maxLife = 0.19 + Math.random() * 0.08;
      pt.color = color || '#FFE066';
      pt.shape = 'slashStar';
      pt.rot = (Math.random() - 0.5) * 0.85;
      pt.spin = (Math.random() < 0.5 ? -1 : 1) * 1.6;
    }
  }

  function spawnGroundEffect(kind, x, y, maxRadius, duration, isMax, ultStyle, skinId, heroStage) {
    if (groundEffectPool.activeCount >= Game.CONFIG.POOL.GROUND_EFFECT_INITIAL_CAPACITY) {
      return null;
    }
    var g = groundEffectPool.acquire();
    g.kind = kind;
    g.x = x;
    g.y = y;
    g.maxRadius = maxRadius;
    g.duration = duration;
    g.timer = 0;
    g.isMax = !!isMax;
    g.ultStyle = ultStyle || 'default';
    g.skinId = skinId || 'default';
    g.heroStage = heroStage || 0;
    return g;
  }

  // ---- 经验豆掉落、自动合豆与两阶段磁吸拾取（硬上限 120，超 90 颗自动五合一合并远处普通豆） ----

  /**
   * 地面经验豆超过 90 颗阈值或达到 120 硬上限时，优先挑选距离主角较远的若干颗未吸取普通经验豆
   * 合并为 1 颗高价值大晶石（零 GC 复用缓冲，杜绝地面铺满豆子与磁吸算力浪费）
   */
  function mergeDistantExpGems(extraExpValue, refX, refY) {
    var expCfg = Game.CONFIG.EXP;
    var batchSize = expCfg.MERGE_BATCH_SIZE || 5;
    var items = expGemPool.items;
    var count = expGemPool.activeCount;
    var px = refX || 0;
    var py = refY || 0;

    mergePickBuf.length = 0;

    // 评分越高越优先被合并：优先未磁吸的普通低阶豆 + 距离主角更远
    for (var i = 0; i < count; i++) {
      var gem = items[i];
      if (gem.magnetState !== GEM_STATE.IDLE) {
        continue;
      }
      var dx = gem.x - px;
      var dy = gem.y - py;
      var distSq = dx * dx + dy * dy;
      var tierPenalty = gem.tier >= 3 ? -8000000 : (gem.tier >= 2 ? -2500000 : 0);
      var score = distSq + tierPenalty;
      if (mergePickBuf.length < batchSize) {
        mergePickBuf.push(gem);
      } else {
        // 找到已选中列表里分数最低（最不该合并）的槽位，若当前 gem 更适合合并则替换
        var worstIdx = 0;
        var g0 = mergePickBuf[0];
        var d0x = g0.x - px;
        var d0y = g0.y - py;
        var worstScore = (d0x * d0x + d0y * d0y) + (g0.tier >= 3 ? -8000000 : (g0.tier >= 2 ? -2500000 : 0));
        for (var j = 1; j < batchSize; j++) {
          var gj = mergePickBuf[j];
          var djx = gj.x - px;
          var djy = gj.y - py;
          var sj = (djx * djx + djy * djy) + (gj.tier >= 3 ? -8000000 : (gj.tier >= 2 ? -2500000 : 0));
          if (sj < worstScore) {
            worstScore = sj;
            worstIdx = j;
          }
        }
        if (score > worstScore) {
          mergePickBuf[worstIdx] = gem;
        }
      }
    }

    var pickedCount = mergePickBuf.length;
    if (pickedCount < 2) {
      // 极端情况：几乎全部豆子都在磁吸飞行中，直接把额外经验并入第 0 颗不丢经验
      if (extraExpValue > 0 && count > 0) {
        var first = items[0];
        first.value += extraExpValue;
        first.tier = resolveGemTier(first.value);
      }
      return false;
    }

    // 保留第 0 颗作为合并后的高价值大晶石，其余全部回收到对象池
    var anchor = mergePickBuf[0];
    var totalVal = anchor.value + (extraExpValue || 0);
    var sumX = anchor.x;
    var sumY = anchor.y;

    for (var k = 1; k < pickedCount; k++) {
      var other = mergePickBuf[k];
      totalVal += other.value;
      sumX += other.x;
      sumY += other.y;
      expGemPool.release(other);
    }

    anchor.x = sumX / pickedCount;
    anchor.y = sumY / pickedCount;
    anchor.value = totalVal;
    anchor.tier = resolveGemTier(totalVal);
    anchor.spawnOrder = nextGemOrder++;
    return true;
  }

  function spawnExpGem(x, y, value, playerX, playerY) {
    var expCfg = Game.CONFIG.EXP;
    var gemVal = value > 0 ? value : 1;
    var refX = playerX !== undefined ? playerX : x;
    var refY = playerY !== undefined ? playerY : y;

    // 超过 90 颗即主动合并远处普通豆，避免逼近 120 硬上限
    if (expGemPool.activeCount >= expCfg.MERGE_TRIGGER_COUNT) {
      mergeDistantExpGems(0, refX, refY);
    }

    if (expGemPool.activeCount >= expCfg.MAX_GROUND_GEMS) {
      mergeDistantExpGems(gemVal, refX, refY);
      return null;
    }

    var gem = expGemPool.acquire();
    var ang = Math.random() * TWO_PI;
    var scatter = Math.random() * expCfg.DROP_SCATTER_RADIUS;
    gem.x = x + Math.cos(ang) * scatter;
    gem.y = y + Math.sin(ang) * scatter;
    gem.value = gemVal;
    gem.tier = resolveGemTier(gemVal);
    return gem;
  }

  function spawnFrostShards(x, y, ringRadius, isMax) {
    if (!particlePool) {
      return;
    }
    if (isMax && isDotSecondaryParticleSuppressed()) {
      return;
    }
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var maxCap = getEffectiveParticleCap();
    var minC = isMax ? frostCfg.maxShardCountMin : frostCfg.shardCountMin;
    var maxC = isMax ? frostCfg.maxShardCountMax : frostCfg.shardCountMax;
    var count = minC + Math.floor(Math.random() * (maxC - minC + 1));

    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
      }
      if (shouldSkipDecorParticle()) {
        continue;
      }
      var pt = particlePool.acquire();
      var ang = (TWO_PI * i) / count + (Math.random() - 0.5) * 0.16;
      var cosA = Math.cos(ang);
      var sinA = Math.sin(ang);
      var spawnR = ringRadius * (0.86 + Math.random() * 0.16);
      var spd = (isMax ? 145 : 85) + Math.random() * (isMax ? 165 : 115);

      pt.x = x + cosA * spawnR;
      pt.y = y + sinA * spawnR;
      pt.vx = cosA * spd;
      pt.vy = sinA * spd;
      pt.radius = (isMax ? 6.8 : 4.4) + Math.random() * (isMax ? 3.8 : 2.6);
      pt.life = 0;
      pt.maxLife = (isMax ? 0.36 : 0.28) + Math.random() * 0.16;
      pt.color = (i & 1) === 0 ? frostCfg.shardColor : frostCfg.shardHighlightColor;
      pt.shape = isMax ? 'icicle' : 'diamond';
      pt.rot = ang;
      pt.spin = isMax ? 0 : (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 4);
    }
  }

  function resolveEvolutionStageIndex(level) {
    var stages = Game.CONFIG.EVOLUTION_STAGES;
    var bestIdx = 0;
    for (var i = 0; i < stages.length; i++) {
      if (level >= stages[i].level) {
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function getEquippedSkinSpec(state) {
    var skins = (Game.CONFIG && Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
    var skinId = (state && state.meta && state.meta.equippedSkin) || 'default';
    var fallback = skins[0] || null;
    for (var i = 0; i < skins.length; i++) {
      if (skins[i] && skins[i].id === skinId) {
        return skins[i];
      }
    }
    return fallback;
  }

  function checkAndTriggerEvolution(state) {
    if (!state || !state.evolution || !state.progression) {
      return false;
    }
    var targetIdx = resolveEvolutionStageIndex(state.progression.level);
    if (targetIdx <= state.evolution.stageIndex) {
      return false;
    }

    var cfg = Game.CONFIG;
    var evoCfg = cfg.EVOLUTION;
    var sa = cfg.PLAYER.SPRITE_ANIM;
    var stageSpec = cfg.EVOLUTION_STAGES[targetIdx];
    var skinSpec = getEquippedSkinSpec(state);
    var formTitle = (skinSpec && skinSpec.tierNames && skinSpec.tierNames[targetIdx]) || stageSpec.name;
    var player = state.player;
    var prevIdx = state.evolution.stageIndex || 0;
    var transDur = evoCfg.TRANSITION_DURATION || 0.64;

    state.evolution.prevStageIndex = prevIdx;
    state.evolution.stageIndex = targetIdx;
    state.evolution.stageName = formTitle;
    state.evolution.transitionDuration = transDur;
    state.evolution.transitionTimer = transDur;
    // v2.25 P1-1：形态进化横幅并入统一顶部横幅队列（绝不与精英/共鸣/连斩横幅同屏重叠）
    enqueueTopBanner(state, {
      kind: 'evolution',
      title: '形态进化 · ' + formTitle,
      subtitle: stageSpec.bannerSubtitle || ('已达到 Lv.' + state.progression.level),
      tone: 'evolution',
      duration: evoCfg.BANNER_DURATION,
      priority: 2
    });

    if (Game.CharacterRig && Game.CharacterRig.ensureSkinTierLoaded && skinSpec && !skinSpec.isDefault) {
      Game.CharacterRig.ensureSkinTierLoaded(skinSpec.id, targetIdx);
    }

    // 锁死受击盒：绝不随贴图变大而修改 player.radius
    player.radius = cfg.PLAYER.RADIUS;
    // 进化瞬间触发 0.25s 弹性缩放回弹
    player.actionPopDuration = sa.ACTION_POP_DURATION;
    player.actionPopTimer = sa.ACTION_POP_DURATION;

    // 进化演出：金色爆发冲击波 + 轻微震屏 + 金色光粒 + 轻微击退周边贴脸小怪
    spawnGroundEffect('evolutionWave', player.x, player.y, evoCfg.WAVE_RADIUS, evoCfg.WAVE_DURATION);
    spawnSparkBurst(player.x, player.y, evoCfg.SPARK_COUNT, evoCfg.SPARK_COLOR, 140, 340);
    triggerScreenShake(state, evoCfg.SHAKE_INTENSITY, evoCfg.SHAKE_DURATION);

    var isLv15Evo = targetIdx >= 3;
    var evoKbR = evoCfg.KNOCKBACK_RADIUS * (isLv15Evo ? 1.35 : 1.0);
    var evoKbSpd = evoCfg.KNOCKBACK_SPEED * (isLv15Evo ? 1.25 : 1.0);
    var kbRSq = evoKbR * evoKbR;
    var items = enemyPool.items;
    for (var i = 0; i < enemyPool.activeCount; i++) {
      var e = items[i];
      if (!e.active || e.type === 'boss') {
        continue;
      }
      var dx = e.x - player.x;
      var dy = e.y - player.y;
      var dSq = dx * dx + dy * dy;
      if (dSq <= kbRSq) {
        var dist = dSq > 0.0001 ? Math.sqrt(dSq) : 0;
        var outX = dist > 0 ? dx / dist : Math.cos(e.id * GOLDEN_ANGLE);
        var outY = dist > 0 ? dy / dist : Math.sin(e.id * GOLDEN_ANGLE);
        var impulse = evoKbSpd * e.knockbackResist;
        e.knockVx += outX * impulse;
        e.knockVy += outY * impulse;
      }
    }

    if (Game.Audio) {
      Game.Audio.playLevelUp();
    }
    return true;
  }

  function getPaceFloorTargetLevel(elapsed) {
    var pf = Game.CONFIG.EXP && Game.CONFIG.EXP.PACE_FLOOR;
    if (!pf || !pf.ENABLED || !pf.MILESTONES || !pf.MILESTONES.length) {
      return 1;
    }
    var ms = pf.MILESTONES;
    var tgt = 1;
    for (var i = 0; i < ms.length; i++) {
      if (elapsed >= ms[i].time) {
        tgt = ms[i].level;
      } else {
        break;
      }
    }
    return tgt;
  }

  function grantPlayerExp(amount, state) {
    var prog = state.progression;
    var gain = amount;
    // v2.23 P0-3：时间进度稳态补偿（仅在落后当前时间段目标等级时温和加成，强手零溢出，弱手/风筝手稳进 Lv.15）
    var pf = Game.CONFIG.EXP && Game.CONFIG.EXP.PACE_FLOOR;
    var elapsedNow = (state && state.elapsedTime) || 0;
    if (pf && pf.ENABLED && gain > 0) {
      var targetLv = getPaceFloorTargetLevel(elapsedNow);
      if (prog.level < targetLv) {
        var behind = targetLv - prog.level;
        var pMult = Math.min(pf.MAX_BEHIND_GEM_MULT || 2.4, 1 + behind * (pf.BEHIND_GEM_MULT_PER_LV || 0.28));
        gain = Math.max(gain + 1, Math.round(gain * pMult));
      }
    }
    var catchup = Game.CONFIG.EXP && Game.CONFIG.EXP.PREBOSS_CATCHUP;
    if (
      catchup &&
      catchup.ENABLED &&
      gain > 0 &&
      elapsedNow >= (catchup.START_ELAPSED || 105) &&
      prog.level < (catchup.TARGET_LEVEL || 15)
    ) {
      gain = Math.max(gain + 1, Math.round(gain * (catchup.EXP_MULT || 1.45)));
    }
    prog.exp += gain;

    while (prog.exp >= prog.expToNext) {
      prog.exp -= prog.expToNext;
      prog.level += 1;
      prog.expToNext = getExpForLevel(prog.level);
      prog.pendingLevelUps += 1;
      checkAndTriggerEvolution(state);
    }
  }

  function triggerFullScreenGemSweep(playerX, playerY) {
    if (!expGemPool || expGemPool.activeCount === 0) {
      return 0;
    }
    var expCfg = Game.CONFIG.EXP;
    var items = expGemPool.items;
    var pulled = 0;
    var basePull = Math.max((expCfg && expCfg.PULL_INITIAL_SPEED) || 250, 480);
    for (var i = 0; i < expGemPool.activeCount; i++) {
      var g = items[i];
      if (!g.active || g.magnetState === GEM_STATE.PULL) {
        continue;
      }
      g.magnetState = GEM_STATE.PULL;
      g.magnetTimer = 0;
      g.pullSpeed = basePull;
      pulled += 1;
    }
    if (pulled > 0) {
      spawnSparkBurst(playerX, playerY, 6, '#FFE078', 55, 135);
    }
    return pulled;
  }

  var gemAutoVacuumCooldown = 0;
  var vacuumBatchBuf = [];

  function triggerDistantGemVacuum(playerX, playerY, expCfg) {
    var items = expGemPool.items;
    var count = expGemPool.activeCount;
    var batchSize = expCfg.AUTO_VACUUM_MERGE_BATCH || 15;

    // 挑选距离主角最远的最多 15 颗静置经验豆，合并为 1 颗高价值超级金晶并立即飞吸向主角
    vacuumBatchBuf.length = 0;
    for (var round = 0; round < batchSize; round++) {
      var farthest = null;
      var bestDistSq = -1;
      for (var j = 0; j < count; j++) {
        var g = items[j];
        if (!g.active || g.magnetState !== GEM_STATE.IDLE || g._vacuumPicked) {
          continue;
        }
        var dx = g.x - playerX;
        var dy = g.y - playerY;
        var dSq = dx * dx + dy * dy;
        if (dSq > bestDistSq) {
          bestDistSq = dSq;
          farthest = g;
        }
      }
      if (!farthest) {
        break;
      }
      farthest._vacuumPicked = true;
      vacuumBatchBuf.push(farthest);
    }

    var pickedLen = vacuumBatchBuf.length;
    if (pickedLen === 0) {
      return;
    }

    var totalValue = 0;
    var sumX = 0;
    var sumY = 0;
    for (var k = 0; k < pickedLen; k++) {
      var item = vacuumBatchBuf[k];
      item._vacuumPicked = false;
      totalValue += item.value;
      sumX += item.x;
      sumY += item.y;
    }

    var keeper = vacuumBatchBuf[0];
    for (var r = 1; r < pickedLen; r++) {
      expGemPool.release(vacuumBatchBuf[r]);
    }
    vacuumBatchBuf.length = 0;

    keeper.x = sumX / pickedLen;
    keeper.y = sumY / pickedLen;
    keeper.value = totalValue;
    // 合并后的高价值大晶石直接升为超级金晶外观（tier=3）并高速飞吸向主角
    keeper.tier = pickedLen >= 2 ? Math.max(3, resolveGemTier(totalValue)) : resolveGemTier(totalValue);
    keeper.magnetState = GEM_STATE.PULL;
    keeper.magnetTimer = 0;
    keeper.pullSpeed = Math.max(expCfg.PULL_INITIAL_SPEED, 460);
  }

  function updateExpGems(dt, state) {
    var expCfg = Game.CONFIG.EXP;
    var player = state.player;
    var pickupR = player.pickupRadius;
    var pickupRSq = pickupR * pickupR;
    var collectRSq = expCfg.COLLECT_RADIUS * expCfg.COLLECT_RADIUS;
    var bobFreq = expCfg.BOB_FREQ;
    var recoilDur = expCfg.RECOIL_DURATION;
    var pullAcc = expCfg.PULL_ACCELERATION;
    var pullMax = expCfg.PULL_MAX_SPEED;

    if (gemAutoVacuumCooldown > 0) {
      gemAutoVacuumCooldown -= dt;
    }

    var items = expGemPool.items;
    for (var i = expGemPool.activeCount - 1; i >= 0; i--) {
      var g = items[i];
      g.bobPhase += dt * bobFreq;

      var dx = player.x - g.x;
      var dy = player.y - g.y;
      var distSq = dx * dx + dy * dy;

      if (g.magnetState === GEM_STATE.IDLE) {
        if (distSq <= pickupRSq) {
          g.magnetState = GEM_STATE.RECOIL;
          g.magnetTimer = recoilDur;
          var dist = distSq > 0.0001 ? Math.sqrt(distSq) : 1;
          // 先沿远离主角方向轻微回弹
          g.vx = (-dx / dist) * expCfg.RECOIL_SPEED;
          g.vy = (-dy / dist) * expCfg.RECOIL_SPEED;
          g.pullSpeed = expCfg.PULL_INITIAL_SPEED;
        }
      } else if (g.magnetState === GEM_STATE.RECOIL) {
        g.magnetTimer -= dt;
        var damp = recoilDur > 0 ? Math.max(0, g.magnetTimer / recoilDur) : 0;
        g.x += g.vx * damp * dt;
        g.y += g.vy * damp * dt;

        if (g.magnetTimer <= 0) {
          g.magnetState = GEM_STATE.PULL;
          g.pullSpeed = expCfg.PULL_INITIAL_SPEED;
        }
      } else {
        // GEM_STATE.PULL：持续加速飞向主角位置
        if (distSq <= collectRSq) {
          var val = g.value;
          expGemPool.release(g);
          grantPlayerExp(val, state);
          spawnSparkBurst(player.x, player.y, expCfg.COLLECT_SPARK_COUNT, expCfg.COLLECT_SPARK_COLOR, 45, 115);
          if (Game.Audio) {
            Game.Audio.playExpPickup();
          }
          continue;
        }

        g.pullSpeed += pullAcc * dt;
        if (g.pullSpeed > pullMax) {
          g.pullSpeed = pullMax;
        }

        var d = Math.sqrt(distSq);
        var stepDist = g.pullSpeed * dt;
        if (stepDist >= d) {
          var valFast = g.value;
          expGemPool.release(g);
          grantPlayerExp(valFast, state);
          spawnSparkBurst(player.x, player.y, expCfg.COLLECT_SPARK_COUNT, expCfg.COLLECT_SPARK_COLOR, 45, 115);
          if (Game.Audio) {
            Game.Audio.playExpPickup();
          }
          continue;
        }

        g.x += (dx / d) * stepDist;
        g.y += (dy / d) * stepDist;
      }
    }

    // 地面经验豆超过 26 颗（移动端/低帧提前至 18 颗）时，批量合并最远 14 颗飞吸向主角，降低真机 drawImage 开销且杜绝风筝漏经验
    var guardExp = Game.CONFIG.PERF_GUARD || {};
    var isMobOrLowExp = !!(lowPerfMode || severeLowFpsMode || (state && state.perf && state.perf.isMobile));
    var vacuumTrigger = isMobOrLowExp
      ? Math.min(guardExp.MOBILE_GEM_VACUUM_TRIGGER || 24, 18)
      : (expCfg.AUTO_VACUUM_TRIGGER_COUNT || 26);
    if (expGemPool.activeCount > vacuumTrigger && gemAutoVacuumCooldown <= 0) {
      triggerDistantGemVacuum(player.x, player.y, expCfg);
      gemAutoVacuumCooldown = expCfg.AUTO_VACUUM_COOLDOWN || 0.22;
    }

    // v2.23 P0-3：每 34 秒全图自动磁吸清扫散落经验豆，彻底治风筝漏豆导致两局到不了 Lv.15
    var sweepInterval = expCfg.PERIODIC_SWEEP_INTERVAL || 34;
    if (sweepInterval > 0) {
      gemPeriodicSweepTimer += dt;
      if (gemPeriodicSweepTimer >= sweepInterval) {
        gemPeriodicSweepTimer -= sweepInterval;
        triggerFullScreenGemSweep(player.x, player.y);
      }
    }

    // v2.23 P0-3：落后时间进度表时定期从外围飞来一颗灵气金晶，消除低击杀/大风筝玩法的经验断崖（达标后不触发）
    var pfCfg = expCfg.PACE_FLOOR;
    if (pfCfg && pfCfg.ENABLED && state && state.progression && state.combat && state.combat.killCount > 0) {
      var pfInt = pfCfg.CHECK_INTERVAL || 11.5;
      paceFloorCheckTimer += dt;
      if (paceFloorCheckTimer >= pfInt) {
        paceFloorCheckTimer -= pfInt;
        var tgtLvNow = getPaceFloorTargetLevel(state.elapsedTime || 0);
        if (state.progression.level < tgtLvNow) {
          var crystalVal = Math.max(12, Math.round((state.progression.expToNext || 100) * (pfCfg.CRYSTAL_EXP_RATIO || 0.52)));
          var cAng = Math.random() * TWO_PI;
          var cGem = spawnExpGem(player.x + Math.cos(cAng) * 140, player.y + Math.sin(cAng) * 140, crystalVal, player.x, player.y);
          if (cGem) {
            cGem.tier = 3;
            cGem.magnetState = GEM_STATE.PULL;
            cGem.magnetTimer = 0;
            cGem.pullSpeed = 540;
          }
        }
      }
    }

    // 兜底保护：若极短时间内仍超过 75 颗，再合并 1 组远处普通豆
    if (expGemPool.activeCount > expCfg.MERGE_TRIGGER_COUNT) {
      mergeDistantExpGems(0, player.x, player.y);
    }

    state.combat.activeGemCount = expGemPool.activeCount;
  }

  function applyPotionPickup(healAmount, state, kind) {
    var player = state.player;
    var dtCfg = Game.CONFIG.DAMAGE_TEXT;
    var pCfg = Game.CONFIG.POTION;
    var beforeHp = player.hp;
    player.hp = Math.min(player.maxHp, player.hp + healAmount);
    var actualHealed = Math.ceil(player.hp - beforeHp);
    var label = actualHealed > 0 ? '+' + actualHealed : '+' + Math.ceil(healAmount);

    // 偏移到主角斜上方外侧，绝不遮挡橘猫本体
    var offsetSide = player.facingSign >= 0 ? 1 : -1;
    spawnFloatingText(
      player.x + offsetSide * dtCfg.SAFE_PLAYER_OFFSET_X,
      player.y + dtCfg.SAFE_PLAYER_OFFSET_Y,
      label,
      'heal',
      offsetSide
    );
    var sparkCol = kind === 'fish' && pCfg.LOW_HP_FISH_DROP
      ? pCfg.LOW_HP_FISH_DROP.SPARK_COLOR
      : pCfg.SPARK_COLOR;
    spawnSparkBurst(player.x, player.y, pCfg.SPARK_COUNT, sparkCol, 65, 150);
    if (Game.Audio) {
      Game.Audio.playHealPickup();
    }
  }

  function updatePotions(dt, state) {
    if (!potionPool || potionPool.activeCount === 0) {
      return;
    }

    var pCfg = Game.CONFIG.POTION;
    var player = state.player;
    var pickupR = player.pickupRadius;
    var pickupRSq = pickupR * pickupR;
    var collectRSq = pCfg.COLLECT_RADIUS * pCfg.COLLECT_RADIUS;
    var bobFreq = pCfg.BOB_FREQ;
    var recoilDur = pCfg.RECOIL_DURATION;
    var pullAcc = pCfg.PULL_ACCELERATION;
    var pullMax = pCfg.PULL_MAX_SPEED;

    var items = potionPool.items;
    for (var i = potionPool.activeCount - 1; i >= 0; i--) {
      var ptn = items[i];
      ptn.bobPhase += dt * bobFreq;

      var dx = player.x - ptn.x;
      var dy = player.y - ptn.y;
      var distSq = dx * dx + dy * dy;

      if (ptn.magnetState === GEM_STATE.IDLE) {
        if (distSq <= pickupRSq) {
          ptn.magnetState = GEM_STATE.RECOIL;
          ptn.magnetTimer = recoilDur;
          var dist = distSq > 0.0001 ? Math.sqrt(distSq) : 1;
          ptn.vx = (-dx / dist) * pCfg.RECOIL_SPEED;
          ptn.vy = (-dy / dist) * pCfg.RECOIL_SPEED;
          ptn.pullSpeed = pCfg.PULL_INITIAL_SPEED;
        }
      } else if (ptn.magnetState === GEM_STATE.RECOIL) {
        ptn.magnetTimer -= dt;
        var damp = recoilDur > 0 ? Math.max(0, ptn.magnetTimer / recoilDur) : 0;
        ptn.x += ptn.vx * damp * dt;
        ptn.y += ptn.vy * damp * dt;

        if (ptn.magnetTimer <= 0) {
          ptn.magnetState = GEM_STATE.PULL;
          ptn.pullSpeed = pCfg.PULL_INITIAL_SPEED;
        }
      } else {
        if (distSq <= collectRSq) {
          var healVal = ptn.healAmount;
          var healKind = ptn.kind;
          potionPool.release(ptn);
          applyPotionPickup(healVal, state, healKind);
          continue;
        }

        ptn.pullSpeed += pullAcc * dt;
        if (ptn.pullSpeed > pullMax) {
          ptn.pullSpeed = pullMax;
        }

        var d = Math.sqrt(distSq);
        var stepDist = ptn.pullSpeed * dt;
        if (stepDist >= d) {
          var healFast = ptn.healAmount;
          var healFastKind = ptn.kind;
          potionPool.release(ptn);
          applyPotionPickup(healFast, state, healFastKind);
          continue;
        }

        ptn.x += (dx / d) * stepDist;
        ptn.y += (dy / d) * stepDist;
      }
    }
  }

  // ---- 奇遇宝箱生成与自动吸取拾取（不消耗经验条，触发免费三选一） ----

  function spawnChest(x, y, kind) {
    if (!chestPool) {
      return null;
    }
    var cCfg = Game.CONFIG.CHEST;
    var isRescue = kind === 'weapon_rescue';
    if (!isRescue && chestPool.activeCount >= cCfg.MAX_ACTIVE_CHESTS) {
      return null;
    }
    if (isRescue && chestPool.activeCount >= cCfg.MAX_ACTIVE_CHESTS && chestPool.activeCount > 0) {
      chestPool.release(chestPool.items[0]);
    }
    var ch = chestPool.acquire();
    ch.kind = isRescue ? 'weapon_rescue' : 'normal';
    ch.x = x;
    ch.y = y;
    spawnSparkBurst(x, y, isRescue ? 18 : 12, isRescue ? '#FF9838' : cCfg.SPARK_COLOR, 75, 195);
    return ch;
  }

  function applyChestPickup(state, chestKind) {
    var cCfg = Game.CONFIG.CHEST;
    var player = state.player;
    spawnGroundEffect('chestWave', player.x, player.y, cCfg.WAVE_RADIUS, cCfg.WAVE_DURATION, true);
    spawnSparkBurst(player.x, player.y, cCfg.SPARK_COUNT, chestKind === 'weapon_rescue' ? '#FF9838' : cCfg.SPARK_COLOR, 110, 290);
    if (Game.Audio && Game.Audio.playChestPickup) {
      Game.Audio.playChestPickup();
    }
    if (cCfg && cCfg.BONUS_EXP_RATIO > 0 && state.progression && state.progression.expToNext > 0) {
      var bonusExp = Math.max(8, Math.round(state.progression.expToNext * cCfg.BONUS_EXP_RATIO));
      grantPlayerExp(bonusExp, state);
    }
    if (state.chest) {
      if (chestKind === 'weapon_rescue') {
        state.chest.weaponRescuePendingOpens = (state.chest.weaponRescuePendingOpens || 0) + 1;
      } else {
        state.chest.pendingOpens += 1;
      }
    }
  }

  function updateChests(dt, state) {
    if (!chestPool || chestPool.activeCount === 0) {
      return;
    }
    var cCfg = Game.CONFIG.CHEST;
    var player = state.player;
    var pickupR = Math.max(player.pickupRadius, cCfg.MAGNET_RADIUS);
    var pickupRSq = pickupR * pickupR;
    var collectRSq = cCfg.COLLECT_RADIUS * cCfg.COLLECT_RADIUS;
    var bobFreq = cCfg.BOB_FREQ;
    var recoilDur = cCfg.RECOIL_DURATION;
    var pullAcc = cCfg.PULL_ACCELERATION;
    var pullMax = cCfg.PULL_MAX_SPEED;

    var items = chestPool.items;
    for (var i = chestPool.activeCount - 1; i >= 0; i--) {
      var ch = items[i];
      ch.bobPhase += dt * bobFreq;

      var dx = player.x - ch.x;
      var dy = player.y - ch.y;
      var distSq = dx * dx + dy * dy;

      if (ch.magnetState === GEM_STATE.IDLE) {
        if (distSq <= pickupRSq) {
          ch.magnetState = GEM_STATE.RECOIL;
          ch.magnetTimer = recoilDur;
          var dist = distSq > 0.0001 ? Math.sqrt(distSq) : 1;
          ch.vx = (-dx / dist) * cCfg.RECOIL_SPEED;
          ch.vy = (-dy / dist) * cCfg.RECOIL_SPEED;
          ch.pullSpeed = cCfg.PULL_INITIAL_SPEED;
        }
      } else if (ch.magnetState === GEM_STATE.RECOIL) {
        ch.magnetTimer -= dt;
        var damp = recoilDur > 0 ? Math.max(0, ch.magnetTimer / recoilDur) : 0;
        ch.x += ch.vx * damp * dt;
        ch.y += ch.vy * damp * dt;

        if (ch.magnetTimer <= 0) {
          ch.magnetState = GEM_STATE.PULL;
          ch.pullSpeed = cCfg.PULL_INITIAL_SPEED;
        }
      } else {
        if (distSq <= collectRSq) {
          var pickedKind1 = ch.kind;
          chestPool.release(ch);
          applyChestPickup(state, pickedKind1);
          continue;
        }

        ch.pullSpeed += pullAcc * dt;
        if (ch.pullSpeed > pullMax) {
          ch.pullSpeed = pullMax;
        }

        var d = Math.sqrt(distSq);
        var stepDist = ch.pullSpeed * dt;
        if (stepDist >= d) {
          var pickedKind2 = ch.kind;
          chestPool.release(ch);
          applyChestPickup(state, pickedKind2);
          continue;
        }

        ch.x += (dx / d) * stepDist;
        ch.y += (dy / d) * stepDist;
      }
    }
  }

  // ---- 关底 Boss 登场、二阶段召唤、Boss 决战与死亡结算辅助 ----

  function formatBossText(template, bossName) {
    return String(template || '').replace(/\{bossName\}/g, bossName || Game.CONFIG.BOSS.NAME);
  }

  // ---- v2.25 P1-1 统一顶部横幅单槽队列（顶部严格只留 1 条，高优可抢占，同/低优排队不重叠不截断） ----
  function ensureBannerState(state) {
    if (!state) return null;
    if (!state.bannerSlot) {
      state.bannerSlot = { active: null, queue: [] };
    }
    if (!Array.isArray(state.bannerSlot.queue)) {
      state.bannerSlot.queue = [];
    }
    return state.bannerSlot;
  }

  function syncActiveBannerToLegacyFields(state) {
    var slot = ensureBannerState(state);
    if (!slot) return;
    var act = slot.active;
    if (act && act.timer > 0) {
      if (act.kind === 'evolution') {
        if (state.evolution) {
          state.evolution.bannerTitle = act.title;
          state.evolution.bannerSubtitle = act.subtitle;
          state.evolution.bannerTimer = act.timer;
        }
        if (state.boss) {
          state.boss.bannerTimer = 0;
        }
      } else {
        if (state.boss) {
          state.boss.bannerTitle = act.title;
          state.boss.bannerSubtitle = act.subtitle;
          state.boss.bannerTone = act.tone || 'spawn';
          state.boss.bannerTimer = act.timer;
        }
        if (state.evolution) {
          state.evolution.bannerTimer = 0;
        }
      }
    } else {
      if (state.boss) state.boss.bannerTimer = 0;
      if (state.evolution) state.evolution.bannerTimer = 0;
    }
  }

  function enqueueTopBanner(state, item) {
    if (!state || !item || !item.title) return;
    var slot = ensureBannerState(state);
    var entry = {
      kind: item.kind || 'boss',
      title: String(item.title),
      subtitle: String(item.subtitle || ''),
      tone: item.tone || 'spawn',
      timer: item.duration !== undefined ? item.duration : Game.CONFIG.BOSS.BANNER.DURATION,
      priority: item.priority !== undefined ? item.priority : 1
    };
    var act = slot.active;
    if (!act || act.timer <= 0) {
      slot.active = entry;
      syncActiveBannerToLegacyFields(state);
      return;
    }
    if (act.title === entry.title && act.kind === entry.kind) {
      act.subtitle = entry.subtitle;
      act.timer = Math.max(act.timer, entry.timer);
      syncActiveBannerToLegacyFields(state);
      return;
    }
    if (entry.priority > act.priority) {
      // 高优事件（如 Boss 降临 / 二阶段）立即抢占；若被抢占的是形态进化且仍有余时，推回队首顺延播放
      if (act.priority >= 2 && act.timer >= 0.6 && slot.queue.length < 3) {
        slot.queue.unshift(act);
      }
      slot.active = entry;
      syncActiveBannerToLegacyFields(state);
      return;
    }
    // 同级或低优事件：去重后入队（最多排队 3 条，顶部严格只显示当前 1 条）
    for (var qi = 0; qi < slot.queue.length; qi++) {
      if (slot.queue[qi].title === entry.title && slot.queue[qi].kind === entry.kind) {
        slot.queue[qi] = entry;
        return;
      }
    }
    if (slot.queue.length < 3) {
      slot.queue.push(entry);
    } else if (entry.priority > slot.queue[slot.queue.length - 1].priority) {
      slot.queue[slot.queue.length - 1] = entry;
    }
  }

  function tickTopBannerQueue(dt, state) {
    var slot = ensureBannerState(state);
    if (!slot) return;
    if (slot.active) {
      slot.active.timer -= dt;
      if (slot.active.timer <= 0) {
        slot.active = slot.queue.length > 0 ? slot.queue.shift() : null;
      }
    } else if (slot.queue.length > 0) {
      slot.active = slot.queue.shift();
    }
    syncActiveBannerToLegacyFields(state);
  }

  function setBossBanner(state, title, subtitle, tone, customDuration, customPriority) {
    var boss = state && state.boss;
    if (!boss) {
      return;
    }
    var prio = customPriority !== undefined
      ? customPriority
      : ((tone === 'spawn' || tone === 'phase2') ? 3 : 1);
    enqueueTopBanner(state, {
      kind: 'boss',
      title: title,
      subtitle: subtitle,
      tone: tone || 'spawn',
      duration: customDuration !== undefined ? customDuration : Game.CONFIG.BOSS.BANNER.DURATION,
      priority: prio
    });
  }

  // ---- v2.25 P0-2：Boss 斩杀瞬间彻底清空该 Boss 全部冲锋红线、环爆预警、弹幕与召唤影卫预警 ----
  function clearAllBossDangerOnDeath(bossEntity, state) {
    if (bossEntity) {
      bossEntity.aiState = AI_STATE.CHASE;
      bossEntity.aiTimer = 0;
      bossEntity.telegraphProgress = 0;
      bossEntity.telegraphStartX = 0;
      bossEntity.telegraphStartY = 0;
      bossEntity.telegraphEndX = 0;
      bossEntity.telegraphEndY = 0;
      bossEntity.ringNovaCooldown = 0;
      bossEntity.ringNovaProgress = 0;
      bossEntity.ringNovaRadius = 0;
    }
    clearBossProjectiles();
    if (enemyPool && enemyPool.activeCount > 0) {
      var eItems = enemyPool.items;
      for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
        var e = eItems[i];
        if (!e || !e.active || e === bossEntity) continue;
        if (e.isBossMinion) {
          spawnSparkBurst(e.x, e.y, 4, '#FF84B2', 70, 170);
          enemyPool.release(e);
          continue;
        }
        if (e.aiState === AI_STATE.WINDUP || e.aiState === AI_STATE.RING_NOVA_WINDUP || e.aiState === AI_STATE.DASH) {
          e.aiState = AI_STATE.CHASE;
          e.aiTimer = 0;
          e.telegraphProgress = 0;
          e.telegraphStartX = 0;
          e.telegraphStartY = 0;
          e.telegraphEndX = 0;
          e.telegraphEndY = 0;
          e.ringNovaProgress = 0;
        }
      }
    }
    if (state && state.boss) {
      state.boss.telegraphsClearedAtDeath = true;
      state.boss.deathElapsed = (state && state.elapsedTime) || 0;
      state.boss.postDeathRedTelegraphFrames = 0;
      state.boss.lastFrameTelegraphCount = 0;
    }
  }

  function countNormalEnemies() {
    var items = enemyPool.items;
    var count = enemyPool.activeCount;
    var normal = 0;
    for (var i = 0; i < count; i++) {
      var e = items[i];
      if (e.active && e.type !== 'boss') {
        normal += 1;
      }
    }
    return normal;
  }

  function releaseFarthestNormalEnemy(playerX, playerY, skipElite) {
    var items = enemyPool.items;
    var count = enemyPool.activeCount;
    var farthest = null;
    var bestDistSq = -1;
    for (var i = 0; i < count; i++) {
      var e = items[i];
      if (!e.active || e.type === 'boss') {
        continue;
      }
      if (skipElite && e.isElite) {
        continue;
      }
      var dx = e.x - playerX;
      var dy = e.y - playerY;
      var dSq = dx * dx + dy * dy;
      if (dSq > bestDistSq) {
        bestDistSq = dSq;
        farthest = e;
      }
    }
    if (farthest) {
      enemyPool.release(farthest);
      return true;
    }
    return false;
  }

  function applyBossEntranceCrowdControl(state) {
    var bossCfg = Game.CONFIG.BOSS;
    var px = state.player.x;
    var py = state.player.y;
    var clearR = bossCfg.SPAWN_CLEAR_RADIUS || 250;
    var clearRSq = clearR * clearR;
    var kbR = bossCfg.SPAWN_KNOCKBACK_RADIUS || 420;
    var kbRSq = kbR * kbR;
    var kbDist = bossCfg.SPAWN_KNOCKBACK_DIST || 135;
    var isMobileNow = !!(state && state.perf && state.perf.isMobile);
    var isSevereNow = !!(severeLowFpsMode || (state && state.perf && state.perf.severeLowFpsMode));
    var isLowOrMobile = !!(lowPerfMode || isMobileNow);
    var maxNormal = isSevereNow
      ? (bossCfg.MAX_NORMAL_MOBS_DURING_BOSS_SEVERE || 6)
      : (isLowOrMobile
        ? (bossCfg.MAX_NORMAL_MOBS_DURING_BOSS_LOW_PERF || 10)
        : (bossCfg.MAX_NORMAL_MOBS_DURING_BOSS || 25));

    var items = enemyPool.items;
    var clearedSparks = 0;
    // 1. 清空主角周围贴脸小怪并强力震退中圈杂兵，避免 Boss 登场瞬间玩家被怪堆围死
    for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
      var e = items[i];
      if (!e.active || e.type === 'boss') {
        continue;
      }
      var dx = e.x - px;
      var dy = e.y - py;
      var dSq = dx * dx + dy * dy;
      if (dSq <= clearRSq) {
        if (clearedSparks < 8) {
          spawnSparkBurst(e.x, e.y, 2, bossCfg.DEATH_SPARK_COLOR, 75, 190);
          clearedSparks += 1;
        }
        enemyPool.release(e);
      } else if (dSq <= kbRSq) {
        var d = Math.sqrt(dSq) || 1;
        e.x += (dx / d) * kbDist;
        e.y += (dy / d) * kbDist;
        e.kbVx = (dx / d) * 260;
        e.kbVy = (dy / d) * 260;
      }
    }

    // 2. 将场上剩余普通小怪裁减至硬上限 25 只以内（优先移除距离最远的杂兵）
    var normalCount = countNormalEnemies();
    while (normalCount > maxNormal) {
      if (!releaseFarthestNormalEnemy(px, py)) {
        break;
      }
      normalCount -= 1;
    }
  }

  function summonBossPhase2Minions(bossEntity, state) {
    var bossCfg = Game.CONFIG.BOSS;
    var p2 = bossCfg.PHASE2;
    var spawnCfg = Game.CONFIG.SPAWN;
    var stageCfgM = getStageConfig(state);
    var siegeMult = (stageCfgM && stageCfgM.bossSiegeDensityMult > 0) ? stageCfgM.bossSiegeDensityMult : 1;
    var maxNormal = Math.max(8, Math.round(((p2 && p2.MAX_NORMAL_MOBS) || bossCfg.MAX_NORMAL_MOBS_DURING_BOSS || 21) * siegeMult));
    var count = Math.max(3, Math.round(p2.SUMMON_COUNT * siegeMult));
    var rMin = p2.SUMMON_RADIUS_MIN;
    var rMax = p2.SUMMON_RADIUS_MAX;

    var normalCount = countNormalEnemies();
    for (var i = 0; i < count; i++) {
      while (normalCount >= maxNormal || enemyPool.activeCount >= spawnCfg.HARD_CAP) {
        if (!releaseFarthestNormalEnemy(state.player.x, state.player.y)) {
          break;
        }
        normalCount -= 1;
      }
      if (normalCount >= maxNormal || enemyPool.activeCount >= spawnCfg.HARD_CAP) {
        break;
      }
      var typeKey = Math.random() < p2.CHARGER_RATIO ? 'charger' : 'swarm';
      var minion = enemyPool.acquire();
      configureEnemyByType(minion, typeKey, state);
      minion.isBossMinion = true;
      var ang = (TWO_PI * i) / count + (Math.random() - 0.5) * 0.25;
      var dist = rMin + Math.random() * (rMax - rMin);
      minion.x = bossEntity.x + Math.cos(ang) * dist;
      minion.y = bossEntity.y + Math.sin(ang) * dist;
      normalCount += 1;
    }
  }

  function logBossPhase(state, tag, extra) {
    if (!state || !state.boss) {
      return;
    }
    if (!Array.isArray(state.boss.phaseLog)) {
      state.boss.phaseLog = [];
    }
    var b = state.boss;
    var p = state.player;
    var hpPct = b.maxHp > 0 ? Math.round((Math.max(0, b.hp) / b.maxHp) * 1000) / 10 : 0;
    var playerHpPct = p && p.maxHp > 0 ? Math.round((Math.max(0, p.hp) / p.maxHp) * 1000) / 10 : 0;
    var entry = {
      t: Math.round((state.elapsedTime || 0) * 10) / 10,
      tag: tag,
      phase: b.phase || 1,
      hp: Math.max(0, Math.round(b.hp || 0)),
      maxHp: Math.round(b.maxHp || 0),
      baseMaxHp: Math.round(b.baseMaxHp || Game.CONFIG.BOSS.MAX_HP || 4800),
      hpCap: Math.round(b.hpCap || Game.CONFIG.BOSS.BASE_MAX_HP_CAP || 6000),
      hpPct: hpPct,
      playerHpPct: playerHpPct,
      extra: extra || ''
    };
    b.phaseLog.push(entry);
    if (typeof console !== 'undefined' && console.info) {
      console.info(
        '[BossPhase] t=' + entry.t + 's tag=' + tag +
        ' P' + entry.phase + ' bossHP=' + entry.hp + '/' + entry.maxHp +
        ' (' + hpPct + '%, base=' + entry.baseMaxHp + ', cap=' + entry.hpCap + ')' +
        ' playerHP=' + playerHpPct + '%' + (extra ? ' ' + extra : '')
      );
    }
  }

  function triggerBossPhase2(bossEntity, state) {
    var bossCfg = Game.CONFIG.BOSS;
    var p2 = bossCfg.PHASE2;
    var s1PaceP2 = bossCfg.STAGE1_PACE;
    var curStageP2 = (state && state.meta && state.meta.currentStage) || 1;
    var shakeCfg = Game.CONFIG.CAMERA.SHAKE;
    var bossName = state.boss.name || getStageConfig(state).bossName || bossCfg.NAME;
    state.boss.phase = 2;
    bossEntity.bossPhase = 2;
    bossEntity.phase2ArmorTimer = (curStageP2 === 1 && s1PaceP2 && s1PaceP2.ENABLED && s1PaceP2.ROAR_ARMOR_DURATION !== undefined)
      ? s1PaceP2.ROAR_ARMOR_DURATION
      : ((p2 && p2.ROAR_ARMOR_DURATION) || 2.6);
    bossEntity.exposeTimer = 0;
    // v2.27 P1-2：二阶段平滑过渡（3.5s 内移速由 P1 线性升至 P2，起手预留 1.45s 读招空窗，避免转阶段瞬时尖峰）
    bossEntity.phase2RampTimer = (p2 && p2.TRANSITION_RAMP_SECONDS) || 3.5;
    bossEntity.speed = bossCfg.SPEED_P1;
    var p2ChargeBreather = (p2 && p2.TRANSITION_CHARGE_BREATHER) || 1.45;
    bossEntity.chargeCooldown = Math.max(bossEntity.chargeCooldown || 0, p2ChargeBreather);
    bossEntity.ringNovaCooldown = (bossCfg.RING_NOVA && bossCfg.RING_NOVA.INITIAL_COOLDOWN) || 2.3;
    bossEntity.ringNovaProgress = 0;
    logBossPhase(state, 'phase2_50pct', 'roarArmor=' + bossEntity.phase2ArmorTimer + 's ramp=' + bossEntity.phase2RampTimer + 's');

    triggerScreenShake(state, shakeCfg.BOSS_PHASE2_INTENSITY, shakeCfg.BOSS_PHASE2_DURATION);
    spawnGroundEffect('bossAuraBurst', bossEntity.x, bossEntity.y, p2.BURST_WAVE_RADIUS, p2.BURST_WAVE_DURATION);
    spawnSparkBurst(bossEntity.x, bossEntity.y, p2.BURST_SPARK_COUNT, p2.BURST_SPARK_COLOR, 140, 320);
    summonBossPhase2Minions(bossEntity, state);
    setBossBanner(
      state,
      formatBossText(bossCfg.BANNER.PHASE2_TITLE, bossName),
      formatBossText(bossCfg.BANNER.PHASE2_SUBTITLE, bossName),
      'phase2'
    );
  }

  function spawnBoss(state) {
    var bossCfg = Game.CONFIG.BOSS;
    var spawnCfg = Game.CONFIG.SPAWN;
    var stageCfg = getStageConfig(state);
    var bossName = stageCfg.bossName || bossCfg.NAME;

    // 登场瞬间先清场周边贴脸小怪并将场上普通怪压至上限以内；同步全图吸豆助力临门一脚晋升 Lv.15 战神
    applyBossEntranceCrowdControl(state);
    if (state.player) {
      triggerFullScreenGemSweep(state.player.x, state.player.y);
    }

    if (enemyPool.activeCount >= spawnCfg.HARD_CAP) {
      releaseFarthestNormalEnemy(state.player.x, state.player.y);
    }

    var bossEntity = enemyPool.acquire();
    configureEnemyByType(bossEntity, 'boss', state);
    bossEntity.bossPhase = 1;
    bossEntity.secDamageAccum = 0;
    bossEntity.phase2ArmorTimer = 0;
    bossEntity.phase2RampTimer = 0;
    bossEntity.kiteTimer = 0;
    bossEntity.kiteTriggeredFlag = false;
    bossEntity.exposeTimer = 0;
    bossEntity.barrageCooldown = (bossCfg.PROJECTILES && bossCfg.PROJECTILES.INITIAL_COOLDOWN) || 2.6;
    bossEntity.x = state.player.x;
    bossEntity.y = state.player.y + bossCfg.SPAWN_OFFSET_Y;

    var stageBossMultS = stageCfg ? stageCfg.bossHpMult : 1;
    state.boss.name = bossName;
    state.boss.active = true;
    state.boss.warned = true;
    state.boss.spawned = true;
    state.boss.defeated = false;
    state.boss.entity = bossEntity;
    state.boss.phase = 1;
    state.boss.antiKiteTriggers = 0;
    state.boss.hp = bossEntity.hp;
    state.boss.maxHp = bossEntity.maxHp;
    state.boss.baseMaxHp = Math.round(bossCfg.MAX_HP * stageBossMultS);
    state.boss.hpCap = Math.round((bossCfg.BASE_MAX_HP_CAP || 6000) * stageBossMultS);
    state.boss.exposeTimer = 0;
    state.boss.hp25Logged = false;
    state.boss.executeTriggered = false;
    state.boss.spawnElapsed = state.elapsedTime || 0;
    state.boss.killDuration = 0;
    state.boss.visibleFrames = 0;
    state.boss.totalFrames = 0;
    state.boss.visibleRatio = 1;
    state.boss.edgeArrowVisible = false;
    state.boss.edgeArrowFrames = 0;
    state.boss.p1Charges = 0;
    state.boss.p1Barrages = 0;
    state.boss.p2Charges = 0;
    state.boss.p2Barrages = 0;
    state.boss.p2RingNovas = 0;
    state.boss.p1SkillCycles = 0;
    state.boss.p2SkillCycles = 0;
    state.boss.telegraphsClearedAtDeath = false;
    state.boss.deathElapsed = -1;
    state.boss.postDeathRedTelegraphFrames = 0;
    state.boss.lastFrameTelegraphCount = 0;
    state.boss.phaseLog = [];
    logBossPhase(
      state,
      'spawn',
      'lv=' + ((state.progression && state.progression.level) || 1) +
      ' scale=' + state.boss.baseMaxHp + '->' + state.boss.maxHp + '(cap=' + state.boss.hpCap + ')'
    );

    // Boss 登场护航：移动端提前启用 1 档降载保帧（记录明确原因，桌面绝不误降），并对低血玩家温和托底
    var guardCfgB = Game.CONFIG.PERF_GUARD || {};
    if (state.perf && state.perf.isMobile && guardCfgB.MOBILE_BOSS_AUTO_TIER1) {
      if (!state.perf.lowPerfMode) {
        state.perf.lowPerfMode = true;
        state.perf.degradeTier = Math.max(state.perf.degradeTier || 0, 1);
        state.perf.degradeReason = 'mobile_boss_preload';
        if (Array.isArray(state.perf.degradeHistory)) {
          state.perf.degradeHistory.push({
            time: Math.round((state.elapsedTime || 0) * 10) / 10,
            fromTier: 0,
            toTier: 1,
            reason: 'mobile_boss_preload',
            fps: state.perf.currentFps || 60,
            p95Ms: Math.round((state.perf.p95FrameMs || 16.7) * 10) / 10,
            consecutiveFrames: 0,
            isMobile: true
          });
        }
      }
      lowPerfMode = true;
      if (state.debug) state.debug.lowPerfMode = true;
    }
    if (state.player) {
      var shieldSec = bossCfg.SPAWN_PLAYER_SHIELD_SECONDS || 2.2;
      state.player.invulnTimer = Math.max(state.player.invulnTimer, shieldSec);
      var healRatio = bossCfg.SPAWN_PLAYER_HEAL_RATIO || 0.28;
      var healMaxRatio = bossCfg.SPAWN_PLAYER_HEAL_MAX_RATIO !== undefined ? bossCfg.SPAWN_PLAYER_HEAL_MAX_RATIO : 0.78;
      var maxAllowedHp = Math.round(state.player.maxHp * healMaxRatio);
      if (healRatio > 0 && state.player.hp < maxAllowedHp) {
        var healAmt = Math.max(12, Math.round(state.player.maxHp * healRatio));
        var actualHeal = Math.min(maxAllowedHp - state.player.hp, healAmt);
        if (actualHeal > 0) {
          state.player.hp += actualHeal;
          spawnFloatingText(state.player.x, state.player.y - 34, '+' + actualHeal + ' 护盾回复', 'heal', 0, actualHeal);
        }
      }
    }

    spawnGroundEffect('bossAuraBurst', state.player.x, state.player.y, bossCfg.SPAWN_CLEAR_RADIUS || 250, 0.52);
    spawnGroundEffect('bossAuraBurst', bossEntity.x, bossEntity.y, bossCfg.PHASE2.BURST_WAVE_RADIUS, bossCfg.PHASE2.BURST_WAVE_DURATION);
    spawnSparkBurst(bossEntity.x, bossEntity.y, bossCfg.PHASE2.BURST_SPARK_COUNT, bossCfg.DEATH_SPARK_COLOR, 120, 280);
    setBossBanner(
      state,
      bossCfg.BANNER.SPAWN_TITLE,
      formatBossText(bossCfg.BANNER.SPAWN_SUBTITLE, bossName),
      'spawn'
    );
    if (Game.Audio && Game.Audio.setBgmMode) {
      Game.Audio.setBgmMode('boss');
    }
    return bossEntity;
  }

  // ---- 伤害结算、受击闪白、伤害飘字、击退与死亡掉落 ----

  function damageEnemy(enemy, damage, knockDirX, knockDirY, knockSpeed, sparkColor, state, hitStyle, extraCritBonus) {
    if (!enemy || !enemy.active) {
      return false;
    }

    var cfg = Game.CONFIG;
    var fxCfg = cfg.EFFECTS;
    var dtCfg = cfg.DAMAGE_TEXT;
    var spec = cfg.ENEMIES.TYPES[enemy.type];

    var isDot = hitStyle === 'dot';
    var effectiveDamage = damage;

    // v2.13 破甲/蚀魂易伤乘区（九霄追魂符 & 幽冥青莲阵流派机制；Boss 享 75% 易伤收益保节奏）
    if (enemy.vulnTimer > 0 && enemy.vulnMult > 1) {
      var vBonus = enemy.vulnMult - 1;
      effectiveDamage *= (1 + (enemy.type === 'boss' ? vBonus * 0.75 : vBonus));
    }

    // 极端低帧弱机兜底（持续 FPS < 26 时微补 +14% 输出，避免低帧卡死在 Boss 门前）
    if (state && state.perf && state.perf.severeLowFpsMode) {
      var dpsBonus = (cfg.PERF_GUARD && cfg.PERF_GUARD.SEVERE_LOW_FPS_DPS_BONUS) || 0.14;
      effectiveDamage *= (1 + dpsBonus);
    }

    // Boss 对地面持续区域伤害（冰霜/火海/雷电网 DoT）具备 25% 减伤抗性
    if (isDot && enemy.type === 'boss') {
      var resist = cfg.BOSS.GROUND_DOT_DAMAGE_RESIST || 0;
      effectiveDamage *= (1 - resist);
    }

    // Boss 二阶段减伤、冲锋收招破防爆发窗口（+30% & 放宽漏桶）与残血终结斩杀提速（v2.24：第 1 关缩短低血僵持，击杀 <= 30s）
    if (enemy.type === 'boss') {
      var p2Cfg = cfg.BOSS.PHASE2 || {};
      var burstCfg = p2Cfg.BURST_WINDOW || {};
      var execCfg = cfg.BOSS.EXECUTE_SURGE || {};
      var s1Pace = cfg.BOSS.STAGE1_PACE;
      var stageNumB = (state && state.meta && state.meta.currentStage) || 1;
      var isStage1Pace = !!(stageNumB === 1 && s1Pace && s1Pace.ENABLED);
      var bossHpRatioNow = enemy.maxHp > 0 ? enemy.hp / enemy.maxHp : 1;
      var execHpThresh = isStage1Pace && s1Pace.EXECUTE_HP_RATIO
        ? s1Pace.EXECUTE_HP_RATIO
        : (execCfg.HP_RATIO_THRESHOLD || 0.18);
      var inExecute = !!(execCfg.ENABLED && bossHpRatioNow <= execHpThresh);
      var inBurstWindow = !inExecute && !!(burstCfg.ENABLED && enemy.exposeTimer > 0);
      var bucketCapMult = isStage1Pace && s1Pace.DPS_BUCKET_MULT ? s1Pace.DPS_BUCKET_MULT : 1.0;

      if (inExecute) {
        effectiveDamage *= (isStage1Pace && s1Pace.EXECUTE_DAMAGE_MULT ? s1Pace.EXECUTE_DAMAGE_MULT : (execCfg.DAMAGE_MULT || 1.42));
        bucketCapMult = isStage1Pace && s1Pace.EXECUTE_BUCKET_MULT ? s1Pace.EXECUTE_BUCKET_MULT : (execCfg.BUCKET_CAP_MULT || 2.10);
      } else if (inBurstWindow) {
        effectiveDamage *= (burstCfg.DAMAGE_MULT || 1.30);
        bucketCapMult *= (burstCfg.BUCKET_CAP_MULT || 1.45);
      } else if (enemy.bossPhase >= 2 || (state.boss && state.boss.phase >= 2)) {
        var baseP2Red = isStage1Pace && s1Pace.PHASE2_DAMAGE_REDUCTION !== undefined
          ? s1Pace.PHASE2_DAMAGE_REDUCTION
          : (p2Cfg.DAMAGE_REDUCTION || 0);
        var p2Reduce = (enemy.phase2ArmorTimer > 0 && p2Cfg.ROAR_ARMOR_REDUCTION)
          ? (isStage1Pace ? Math.min(0.30, p2Cfg.ROAR_ARMOR_REDUCTION) : p2Cfg.ROAR_ARMOR_REDUCTION)
          : baseP2Red;
        if (p2Reduce > 0) {
          effectiveDamage *= (1 - p2Reduce);
        }
      }
      var maxDpsRatio = cfg.BOSS.MAX_DPS_RATIO_PER_SEC || 0;
      if (maxDpsRatio > 0 && enemy.maxHp > 0) {
        var bucketCap = enemy.maxHp * maxDpsRatio * bucketCapMult;
        var curBucket = enemy.secDamageAccum || 0;
        var avail = bucketCap - curBucket;
        if (avail <= 0) {
          effectiveDamage *= (cfg.BOSS.OVERFLOW_DAMAGE_MULT || 0.16);
        } else if (effectiveDamage > avail) {
          effectiveDamage = avail + (effectiveDamage - avail) * (cfg.BOSS.OVERFLOW_DAMAGE_MULT || 0.16);
        }
        enemy.secDamageAccum = Math.min(bucketCap * 1.4, curBucket + effectiveDamage);
      }
    }

    var finalDamage = effectiveDamage;
    var textKind = 'normal';
    // 地面 DoT 持续跳伤不每帧弹字，仅保留直伤、暴击和大招激光伤害飘字（35 硬上限）
    var showText = hitStyle !== 'silent_text' && !isDot;
    var starBonuses = getStarMilestoneBonuses(state);
    var critChance = dtCfg.CRIT_CHANCE + (starBonuses.critPct || 0) / 100 + (extraCritBonus || 0);

    if (hitStyle === 'ultimate') {
      finalDamage = Math.round(effectiveDamage);
      textKind = 'ultimate';
    } else if (showText && Math.random() < critChance) {
      finalDamage = Math.round(effectiveDamage * dtCfg.CRIT_MULTIPLIER);
      textKind = 'crit';
    } else {
      finalDamage = Math.round(effectiveDamage);
      if (enemy.type === 'boss') {
        textKind = 'boss';
      }
    }

    if (finalDamage < 1 && effectiveDamage > 0) {
      finalDamage = 1;
    }

    enemy.hp -= finalDamage;
    if (!isDot || enemy.hitFlash <= 0) {
      enemy.hitFlash = isDot ? fxCfg.ENEMY_HIT_FLASH_DURATION * 0.55 : fxCfg.ENEMY_HIT_FLASH_DURATION;
    }

    if (showText && finalDamage > 0) {
      // 飘字向远离主角中心的斜上方轻飘，保证绝不遮挡第 5 层橘猫
      var relX = enemy.x - state.player.x;
      var sideSign = relX >= 0 ? 1 : -1;
      var textY = enemy.y - enemy.radius + dtCfg.OFFSET_Y;
      var label = textKind === 'crit' ? finalDamage + '!' : String(finalDamage);
      spawnFloatingText(enemy.x, textY, label, textKind, sideSign, finalDamage);
    }

    if (knockSpeed > 0) {
      var impulse = knockSpeed * enemy.knockbackResist;
      enemy.knockVx += knockDirX * impulse;
      enemy.knockVy += knockDirY * impulse;
    }

    // 关底 Boss 实时血量追踪、二阶段（50%）、25% 血量日志与最后 12% 斩杀时刻触发
    if (enemy.type === 'boss' && state.boss) {
      state.boss.hp = enemy.hp > 0 ? enemy.hp : 0;
      var ratioAfter = enemy.maxHp > 0 ? state.boss.hp / enemy.maxHp : 0;
      if (
        enemy.hp > 0 &&
        state.boss.phase === 1 &&
        enemy.hp <= enemy.maxHp * cfg.BOSS.PHASE2.HP_RATIO_THRESHOLD
      ) {
        triggerBossPhase2(enemy, state);
      }
      if (enemy.hp > 0 && !state.boss.hp25Logged && ratioAfter <= 0.25) {
        state.boss.hp25Logged = true;
        logBossPhase(state, 'hp_25pct', 'phase2_push');
      }
      var execCfgHit = cfg.BOSS.EXECUTE_SURGE;
      var s1PaceHit = cfg.BOSS.STAGE1_PACE;
      var curStageHit = (state && state.meta && state.meta.currentStage) || 1;
      var execThreshHit = (curStageHit === 1 && s1PaceHit && s1PaceHit.ENABLED && s1PaceHit.EXECUTE_HP_RATIO)
        ? s1PaceHit.EXECUTE_HP_RATIO
        : ((execCfgHit && execCfgHit.HP_RATIO_THRESHOLD) || 0.18);
      if (
        enemy.hp > 0 &&
        execCfgHit &&
        execCfgHit.ENABLED &&
        !state.boss.executeTriggered &&
        ratioAfter <= execThreshHit
      ) {
        state.boss.executeTriggered = true;
        enemy.phase2ArmorTimer = 0;
        logBossPhase(state, 'execute_' + Math.round(execThreshHit * 100) + 'pct', 'shieldBroken=true');
        var execBossName = state.boss.name || getStageConfig(state).bossName || cfg.BOSS.NAME;
        setBossBanner(
          state,
          execCfgHit.BANNER_TITLE || '🔥 终结斩杀时刻！',
          formatBossText(execCfgHit.BANNER_SUBTITLE || '{bossName} 护盾破碎！全力集火一举斩杀！', execBossName),
          'phase2',
          2.2
        );
      }
    }

    if (enemy.hp <= 0) {
      var deathX = enemy.x;
      var deathY = enemy.y;
      var dropExp = enemy.expValue;
      var enemyType = enemy.type;
      var wasElite = !!enemy.isElite;
      var isBoss = enemyType === 'boss';
      state.combat.killCount += 1;

      // v2.5.1 同类割草连杀里程碑爽感反馈（不抢占 Boss/精英横幅）
      var kmList = cfg.KILL_MILESTONES;
      if (kmList && kmList.length > 0 && state.combat) {
        var kmIdx = state.combat.nextKillMilestoneIdx || 0;
        if (kmIdx < kmList.length && state.combat.killCount >= kmList[kmIdx].kills) {
          var kmSpec = kmList[kmIdx];
          state.combat.nextKillMilestoneIdx = kmIdx + 1;
          if (state.player && !severeLowFpsMode) {
            spawnStarSparkBurst(state.player.x, state.player.y, 6, '#FFD859');
          }
          if (state.boss && state.boss.bannerTimer <= 0 && !state.boss.active) {
            setBossBanner(state, kmSpec.title, kmSpec.sub, 'warning', 1.75);
          }
        }
      }

      if (isBoss) {
        // v2.25 P0-2：Boss hp<=0 瞬间立刻清除自身冲锋红线/环爆预警、全部 Boss 弹幕与召唤影卫预警（0 帧残留）
        clearAllBossDangerOnDeath(enemy, state);
        logBossPhase(state, 'defeated', 'kills=' + state.combat.killCount);
        var bossCfg = cfg.BOSS;
        var shakeCfg = cfg.CAMERA.SHAKE;
        triggerScreenShake(state, shakeCfg.BOSS_DEATH_INTENSITY, shakeCfg.BOSS_DEATH_DURATION);
        spawnGroundEffect('bossAuraBurst', deathX, deathY, bossCfg.PHASE2.BURST_WAVE_RADIUS * 1.45, bossCfg.VICTORY_DELAY);
        spawnGroundEffect('evolutionWave', deathX, deathY, bossCfg.PHASE2.BURST_WAVE_RADIUS * 1.15, bossCfg.VICTORY_DELAY * 0.92);
        var halfSparks = Math.floor(bossCfg.DEATH_SPARK_COUNT * 0.5);
        spawnSparkBurst(deathX, deathY, halfSparks, bossCfg.DEATH_SPARK_COLOR, 150, 420, true);
        spawnSparkBurst(deathX, deathY, bossCfg.DEATH_SPARK_COUNT - halfSparks, bossCfg.DEATH_GOLD_SPARK_COLOR, 120, 380, true);
        spawnStarSparkBurst(deathX, deathY, 8, bossCfg.DEATH_GOLD_SPARK_COLOR);
        if (Game.Audio) {
          Game.Audio.playUltimate();
          if (Game.Audio.setBgmMode) {
            Game.Audio.setBgmMode('none');
          }
        }
        if (state.boss) {
          var slainName = state.boss.name || bossCfg.NAME;
          state.boss.killDuration = Math.round(Math.max(0, (state.elapsedTime || 0) - (state.boss.spawnElapsed || 0)) * 100) / 100;
          state.boss.active = false;
          state.boss.defeated = true;
          state.boss.entity = null;
          state.boss.hp = 0;
          state.boss.edgeArrowVisible = false;
          state.boss.victoryDelayTimer = bossCfg.VICTORY_DELAY;
          setBossBanner(
            state,
            bossCfg.KILL_BANNER_TITLE || '👑 关底 Boss 斩杀！',
            formatBossText(bossCfg.KILL_BANNER_SUB || '「{bossName}」轰然倒下！获得 +20 猫神碎片战利品！', slainName),
            'spawn',
            bossCfg.VICTORY_DELAY + 0.4
          );
        }
        var bossShards = bossCfg.KILL_SHARDS_REWARD || 20;
        var bossGold = (cfg.SHOP && cfg.SHOP.GOLD_REWARDS && cfg.SHOP.GOLD_REWARDS.BOSS_KILL_GOLD) || 30;
        if (state.combat) {
          state.combat.shardsEarned = (state.combat.shardsEarned || 0) + bossShards;
          state.combat.goldEarned = (state.combat.goldEarned || 0) + bossGold;
        }
        spawnFloatingText(deathX, deathY - 34, '👑 +' + bossGold + '喵币 +' + bossShards + '碎片', 'boss', 0, 0);
        // 击杀演出期间主角无敌，避免演出中意外暴毙
        if (state.player) {
          state.player.invulnTimer = Math.max(state.player.invulnTimer, bossCfg.VICTORY_DELAY + 0.5);
        }
      } else if (wasElite) {
        // v2.5 精英领主击破爽点演出：金环爆发 + 4秒狩猎振奋 + 3颗环爆金晶 + 奇遇宝箱 + 猫神碎片
        var elRw = (cfg.ELITE_WAVES && cfg.ELITE_WAVES.KILL_REWARD) || {};
        triggerScreenShake(state, 5.5, 0.22);
        spawnGroundEffect('evolutionWave', deathX, deathY, 155, 0.46, true);
        spawnStarSparkBurst(deathX, deathY, 10, '#FFD859');
        spawnSparkBurst(deathX, deathY, 10, '#FFE799', 110, 290, true);
        if (Game.Audio && Game.Audio.playLevelUp) {
          Game.Audio.playLevelUp();
        }
        var eliteShards = elRw.SHARDS_PER_ELITE || 5;
        var eliteGold = (cfg.SHOP && cfg.SHOP.GOLD_REWARDS && cfg.SHOP.GOLD_REWARDS.ELITE_KILL_GOLD) || 8;
        if (state.combat) {
          state.combat.shardsEarned = (state.combat.shardsEarned || 0) + eliteShards;
          state.combat.goldEarned = (state.combat.goldEarned || 0) + eliteGold;
          state.combat.eliteKills = (state.combat.eliteKills || 0) + 1;
          state.combat.eliteFrenzyTimer = Math.max(
            state.combat.eliteFrenzyTimer || 0,
            elRw.FRENZY_BUFF_DURATION || 4.0
          );
        }
        spawnFloatingText(deathX, deathY - 26, '👑 精英 +' + eliteGold + '币 +' + eliteShards + '碎', 'boss', 0, 0);
        if (state.boss && state.boss.bannerTimer <= 0 && !state.boss.active) {
          setBossBanner(
            state,
            elRw.KILL_BANNER_TITLE || '👑 精英领主击破！',
            elRw.KILL_BANNER_SUB || '金晶爆发 + 奇遇宝箱 + 4秒狩猎振奋（+5 猫神碎片）',
            'warning',
            2.1
          );
        }
        var burstGemCnt = elRw.BURST_GOLD_GEM_COUNT || 3;
        var perBurstExp = Math.max(6, Math.round(dropExp / burstGemCnt));
        for (var bg = 0; bg < burstGemCnt; bg++) {
          var bgAng = (TWO_PI * bg) / burstGemCnt;
          var bgGem = spawnExpGem(
            deathX + Math.cos(bgAng) * 24,
            deathY + Math.sin(bgAng) * 24,
            perBurstExp,
            state.player.x,
            state.player.y
          );
          if (bgGem) {
            bgGem.magnetState = GEM_STATE.PULL;
            bgGem.magnetTimer = 0;
            bgGem.pullSpeed = 520;
          }
        }
        triggerFullScreenGemSweep(state.player.x, state.player.y);
        if (elRw.BONUS_CHEST_ON_ELITE && chestPool && chestPool.activeCount < cfg.CHEST.MAX_ACTIVE_CHESTS) {
          var maxElChests = elRw.MAX_ELITE_CHESTS_PER_RUN !== undefined ? elRw.MAX_ELITE_CHESTS_PER_RUN : 2;
          var curElChests = (state.combat && state.combat.eliteChestsDropped) || 0;
          if (curElChests < maxElChests) {
            if (spawnChest(deathX, deathY) && state.combat) {
              state.combat.eliteChestsDropped = curElChests + 1;
            }
          }
        }
      } else {
        // 普通怪死亡爆散粒子（v2.5.1 移动端/高密度/低帧下小怪精简为 1 颗火花降 Skia 绘制峰值）
        var isDenseSpark = !!(
          enemyType === 'swarm' &&
          (highDensityMode || lowPerfMode || severeLowFpsMode || (state && state.perf && state.perf.isMobile))
        );
        var sparkCount = isDenseSpark
          ? ((cfg.PERF_GUARD && cfg.PERF_GUARD.DENSE_SWARM_SPARK_COUNT) || 1)
          : (fxCfg.DEATH_SPARK_COUNT_MIN + Math.floor(Math.random() * (fxCfg.DEATH_SPARK_COUNT_MAX - fxCfg.DEATH_SPARK_COUNT_MIN + 1)));
        spawnSparkBurst(deathX, deathY, sparkCount, spec.deathSparkColor);
        if (Game.Audio) {
          Game.Audio.playKill();
        }
      }

      enemyPool.release(enemy);

      // 45s 后普通小怪经验豆掉率按波次降至 50%~60%；低帧/移动端降怪保护时按比例补偿经验，保证进 Boss 等级一致
      var expCompMult = (state && state.perf && state.perf.expCompMult > 1) ? state.perf.expCompMult : 1;
      var shouldDropGem = !wasElite;
      if (enemyType === 'swarm') {
        var swarmChance = sampleSwarmGemDropChance(state.elapsedTime);
        if (expCompMult > 1) {
          swarmChance = Math.min(1, swarmChance * expCompMult);
        }
        if (swarmChance < 1 && Math.random() >= swarmChance) {
          shouldDropGem = false;
        }
      }
      if (shouldDropGem) {
        var finalDropExp = dropExp;
        if (expCompMult > 1) {
          var exactExp = dropExp * expCompMult + expCompFracAccum;
          finalDropExp = Math.max(1, Math.floor(exactExp));
          expCompFracAccum = exactExp - finalDropExp;
        }
        spawnExpGem(deathX, deathY, finalDropExp, state.player.x, state.player.y);
      }

      // 奇遇宝箱就绪后，击杀下一只怪物必在原地掉落发光金宝箱
      if (
        !isBoss &&
        state.chest &&
        state.chest.ready &&
        chestPool &&
        chestPool.activeCount < cfg.CHEST.MAX_ACTIVE_CHESTS
      ) {
        spawnChest(deathX, deathY);
        state.chest.ready = false;
        state.chest.timer = 0;
      }

      // 低血续航：血量 < 45% 杀坦克/精英 15% 掉小鱼干 + 精英领主低血(<75%)必掉小鱼干 + 45s 后血量 < 55% 每 28 杀保底 1 个小鱼干
      var droppedHeal = false;
      var fishCfg = cfg.POTION && cfg.POTION.LOW_HP_FISH_DROP;
      var eliteWaveCfg = cfg.ELITE_WAVES || {};
      var playerHpRatio = state.player && state.player.maxHp > 0
        ? state.player.hp / state.player.maxHp
        : 1;
      var bossFightActiveHeal = !!(state.boss && state.boss.active && !state.boss.defeated);
      if (
        !isBoss &&
        !bossFightActiveHeal &&
        wasElite &&
        fishCfg &&
        fishCfg.ENABLED &&
        playerHpRatio < (eliteWaveCfg.FISH_DROP_HP_THRESHOLD || 0.75)
      ) {
        spawnPotion(deathX, deathY, { kind: 'fish', healAmount: fishCfg.HEAL_AMOUNT });
        droppedHeal = true;
        lowHpKillPity = 0;
        lowHpFishCooldown = fishCfg.PITY_COOLDOWN_SECONDS || 14;
      } else if (
        !isBoss &&
        !bossFightActiveHeal &&
        fishCfg &&
        fishCfg.ENABLED &&
        playerHpRatio < fishCfg.HP_RATIO_THRESHOLD &&
        (wasElite || (fishCfg.ELIGIBLE_ENEMY_TYPES && fishCfg.ELIGIBLE_ENEMY_TYPES.indexOf(enemyType) !== -1)) &&
        Math.random() < fishCfg.DROP_CHANCE
      ) {
        spawnPotion(deathX, deathY, { kind: 'fish', healAmount: fishCfg.HEAL_AMOUNT });
        droppedHeal = true;
        lowHpKillPity = 0;
        lowHpFishCooldown = fishCfg.PITY_COOLDOWN_SECONDS || 14;
      } else if (
        !isBoss &&
        !bossFightActiveHeal &&
        fishCfg &&
        fishCfg.ENABLED &&
        fishCfg.PITY_ENABLED &&
        state.elapsedTime >= (fishCfg.PITY_START_ELAPSED || 24) &&
        playerHpRatio < (
          state.elapsedTime < (fishCfg.EARLY_PITY_END_ELAPSED || 48)
            ? (fishCfg.EARLY_PITY_HP_RATIO_THRESHOLD || 0.68)
            : (fishCfg.PITY_HP_RATIO_THRESHOLD || 0.55)
        ) &&
        lowHpFishCooldown <= 0
      ) {
        lowHpKillPity += 1;
        var pityReq = state.elapsedTime < (fishCfg.EARLY_PITY_END_ELAPSED || 48)
          ? Math.max(10, Math.round((fishCfg.PITY_KILLS_REQUIRED || 22) * 0.6))
          : (fishCfg.PITY_KILLS_REQUIRED || 22);
        if (lowHpKillPity >= pityReq) {
          spawnPotion(deathX, deathY, { kind: 'fish', healAmount: fishCfg.HEAL_AMOUNT });
          droppedHeal = true;
          lowHpKillPity = 0;
          lowHpFishCooldown = fishCfg.PITY_COOLDOWN_SECONDS || 11;
        }
      }

      // 低概率掉落回血药（v2.14：血量 >=68% 不再溢出血瓶；Boss 战收敛至 35% 防全程满血）
      var maxPotionHpRatio = cfg.POTION.DROP_MAX_HP_RATIO !== undefined ? cfg.POTION.DROP_MAX_HP_RATIO : 0.68;
      var bossPotMult = (state.boss && state.boss.active && !state.boss.defeated && cfg.POTION.DROP_BOSS_MULT !== undefined)
        ? cfg.POTION.DROP_BOSS_MULT
        : 1.0;
      if (!isBoss && !droppedHeal && playerHpRatio < maxPotionHpRatio && Math.random() < cfg.POTION.DROP_CHANCE * bossPotMult) {
        spawnPotion(deathX, deathY);
      }
      return true;
    }

    if (!isDot) {
      spawnSparkBurst(enemy.x, enemy.y, fxCfg.HIT_SPARK_COUNT, sparkColor);
    }
    return false;
  }

  // ---- 3 分钟时间轴视野外刷怪器（含动态等级难度系数、缺怪 <65% 成组补压与 BOSS 决战降频） ----

  function sampleSpawnWave(elapsedTime, out) {
    var spawnCfg = Game.CONFIG.SPAWN;
    var timeline = spawnCfg.TIMELINE;
    var len = timeline.length;
    var t = elapsedTime;
    if (t < 0) t = 0;
    if (t > spawnCfg.MATCH_DURATION) t = spawnCfg.MATCH_DURATION;

    var prev = timeline[0];
    var next = timeline[len - 1];
    for (var i = 0; i < len - 1; i++) {
      if (t >= timeline[i].time && t <= timeline[i + 1].time) {
        prev = timeline[i];
        next = timeline[i + 1];
        break;
      }
    }

    var span = next.time - prev.time;
    var ratio = span > 0 ? (t - prev.time) / span : 1;

    out.targetCount = Math.round(prev.targetCount + (next.targetCount - prev.targetCount) * ratio);
    out.spawnRate = prev.spawnRate + (next.spawnRate - prev.spawnRate) * ratio;
    out.wSwarm = prev.weights.swarm + (next.weights.swarm - prev.weights.swarm) * ratio;
    out.wTank = prev.weights.tank + (next.weights.tank - prev.weights.tank) * ratio;
    out.wCharger = prev.weights.charger + (next.weights.charger - prev.weights.charger) * ratio;
    return out;
  }

  function pickEnemyType(sample) {
    var total = sample.wSwarm + sample.wTank + sample.wCharger;
    var roll = Math.random() * total;
    if (roll < sample.wSwarm) {
      return 'swarm';
    }
    if (roll < sample.wSwarm + sample.wTank) {
      return 'tank';
    }
    return 'charger';
  }

  function pickOffscreenPoint(camX, camY, marginMin, marginMax, out) {
    var canvasCfg = Game.CONFIG.CANVAS;
    var halfW = canvasCfg.DESIGN_WIDTH * 0.5;
    var halfH = canvasCfg.DESIGN_HEIGHT * 0.5;
    var margin = marginMin + Math.random() * (marginMax - marginMin);

    var wSpan = canvasCfg.DESIGN_WIDTH + margin * 2;
    var hSpan = canvasCfg.DESIGN_HEIGHT + margin * 2;
    var perimeter = (wSpan + hSpan) * 2;
    var pick = Math.random() * perimeter;

    if (pick < wSpan) {
      out.x = camX - halfW - margin + pick;
      out.y = camY - halfH - margin;
    } else if (pick < wSpan + hSpan) {
      out.x = camX + halfW + margin;
      out.y = camY - halfH - margin + (pick - wSpan);
    } else if (pick < wSpan * 2 + hSpan) {
      out.x = camX - halfW - margin + (pick - wSpan - hSpan);
      out.y = camY + halfH + margin;
    } else {
      out.x = camX - halfW - margin;
      out.y = camY - halfH - margin + (pick - wSpan * 2 - hSpan);
    }
    return out;
  }

  function configureEnemyByType(enemy, typeKey, state) {
    var cfg = Game.CONFIG;
    var types = cfg.ENEMIES.TYPES;
    var spec = types[typeKey] || types.swarm;
    var chargerCfg = cfg.ENEMIES.CHARGER;
    var bossCfg = cfg.BOSS;
    var dynCfg = cfg.DYNAMIC_DIFFICULTY;
    var stageCfg = getStageConfig(state);

    var playerLevel = state && state.progression ? state.progression.level : 1;
    var scalers = getEffectiveStageScalers(state, stageScalerSample);
    var stageHpMult = scalers.hpMult;
    var stageDmgMult = scalers.dmgMult;

    var hpStartLv = dynCfg && dynCfg.HP_START_LEVEL !== undefined ? dynCfg.HP_START_LEVEL : 3;
    var dmgStartLv = dynCfg && dynCfg.DAMAGE_START_LEVEL !== undefined ? dynCfg.DAMAGE_START_LEVEL : 5;
    var spdStartLv = dynCfg && dynCfg.SPEED_START_LEVEL !== undefined ? dynCfg.SPEED_START_LEVEL : 6;
    var levelHpMult = 1 + Math.max(0, playerLevel - hpStartLv) * (dynCfg ? dynCfg.HP_PER_LEVEL : 0);
    var levelDmgMult = 1 + Math.max(0, playerLevel - dmgStartLv) * (dynCfg ? dynCfg.DAMAGE_PER_LEVEL : 0);
    var speedBonus = Math.max(0, playerLevel - spdStartLv) * (dynCfg ? dynCfg.SPEED_PER_LEVEL : 0);
    var maxSpeedBonus = dynCfg ? dynCfg.SPEED_MAX_BONUS : 0.20;
    var levelSpeedMult = 1 + (speedBonus > maxSpeedBonus ? maxSpeedBonus : speedBonus);
    var elapsed = state ? state.elapsedTime : 0;
    var timeHpMult = sampleTimeHpMult(elapsed);
    var timeDmgMult = sampleTimeDamageMult(elapsed);
    var timeSpdMult = sampleTimeSpeedMult(elapsed);

    enemy.type = spec.key;
    enemy.radius = spec.radius;
    enemy.speed = spec.speed * levelSpeedMult * timeSpdMult;
    var scaledHp = Math.round(spec.maxHp * timeHpMult * stageHpMult * levelHpMult);
    enemy.hp = scaledHp;
    enemy.maxHp = scaledHp;
    enemy.contactDamage = Math.round(spec.contactDamage * stageDmgMult * levelDmgMult * timeDmgMult);
    enemy.expValue = spec.expValue;
    enemy.knockbackResist = spec.knockbackResist;
    enemy.animPhase = Math.random() * TWO_PI;

    if (spec.key === 'charger') {
      enemy.chargeCooldown =
        chargerCfg.INITIAL_COOLDOWN_MIN +
        Math.random() * (chargerCfg.INITIAL_COOLDOWN_MAX - chargerCfg.INITIAL_COOLDOWN_MIN);
    } else if (spec.key === 'boss') {
      var bossStartLv = bossCfg.DYNAMIC_HP_START_LEVEL !== undefined ? bossCfg.DYNAMIC_HP_START_LEVEL : 13;
      var bossLvPer = bossCfg.DYNAMIC_HP_PER_LEVEL !== undefined ? bossCfg.DYNAMIC_HP_PER_LEVEL : 0.08;
      var bossLevelHpMult = 1 + Math.max(0, playerLevel - bossStartLv) * bossLvPer;
      var totalWLv = 0;
      var wOrd = (cfg.WEAPONS && cfg.WEAPONS.ORDER) || [];
      for (var wi = 0; wi < wOrd.length; wi++) {
        totalWLv += (state && state.weapons && state.weapons[wOrd[wi]]) || 0;
      }
      var wStart = bossCfg.WEAPON_LV_HP_START !== undefined ? bossCfg.WEAPON_LV_HP_START : 10;
      var wPer = bossCfg.WEAPON_LV_HP_PER_LV !== undefined ? bossCfg.WEAPON_LV_HP_PER_LV : 0.11;
      var wMaxM = bossCfg.WEAPON_LV_HP_MAX_MULT !== undefined ? bossCfg.WEAPON_LV_HP_MAX_MULT : 2.25;
      var bossWeaponHpMult = Math.min(wMaxM, 1 + Math.max(0, totalWLv - wStart) * wPer);
      var stageBossMult = stageCfg ? stageCfg.bossHpMult : 1;
      var rawScaledBossHp = Math.round(bossCfg.MAX_HP * stageBossMult * bossLevelHpMult * bossWeaponHpMult);
      var stageBossHpCap = Math.round((bossCfg.BASE_MAX_HP_CAP || 6000) * stageBossMult);
      var scaledBossHp = Math.min(stageBossHpCap, rawScaledBossHp);
      enemy.radius = bossCfg.RADIUS;
      enemy.speed = bossCfg.SPEED_P1;
      enemy.hp = scaledBossHp;
      enemy.maxHp = scaledBossHp;
      enemy.secDamageAccum = 0;
      enemy.phase2ArmorTimer = 0;
      enemy.contactDamage = Math.round(bossCfg.CONTACT_DAMAGE * stageDmgMult * levelDmgMult);
      enemy.expValue = bossCfg.EXP_VALUE;
      enemy.knockbackResist = bossCfg.KNOCKBACK_RESIST;
      enemy.chargeCooldown = bossCfg.CHARGE.INITIAL_COOLDOWN;
    } else {
      enemy.chargeCooldown = 0;
    }
  }

  function spawnEnemyAt(typeKey, x, y, state) {
    if (enemyPool.activeCount >= Game.CONFIG.SPAWN.HARD_CAP) {
      return null;
    }
    var enemy = enemyPool.acquire();
    configureEnemyByType(enemy, typeKey, state);
    enemy.x = x;
    enemy.y = y;
    return enemy;
  }

  function spawnEnemy(typeKey, camX, camY, marginMin, marginMax, state) {
    if (enemyPool.activeCount >= Game.CONFIG.SPAWN.HARD_CAP) {
      return null;
    }

    pickOffscreenPoint(camX, camY, marginMin, marginMax, spawnPos);
    return spawnEnemyAt(typeKey, spawnPos.x, spawnPos.y, state);
  }

  var expCompFracAccum = 0;
  var lowHpKillPity = 0;
  var lowHpFishCooldown = 0;
  var ultSectorCounts = new Int32Array(8);
  var ultSectorSumX = new Float32Array(8);
  var ultSectorSumY = new Float32Array(8);

  // ---- v2.4 猫神殿 30 星级里程碑永久天赋汇总 ----
  function getTalentMilestoneBonuses(state) {
    var cfg = Game.CONFIG;
    var list = (cfg.RETENTION && cfg.RETENTION.TALENT_MILESTONES) || [];
    var coins = (state && state.meta && state.meta.talentCoins) || 0;
    var out = {
      totalCoins: coins,
      invulnBonus: 0,
      pickupPct: 0,
      fishHealBonus: 0,
      maxHpFlat: 0,
      chestHealBonus: 0,
      unlockedCount: 0,
      totalCount: list.length,
      nextMilestone: null
    };
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (coins >= m.coins) {
        out.unlockedCount += 1;
        if (m.invulnBonus) out.invulnBonus += m.invulnBonus;
        if (m.pickupPct) out.pickupPct += m.pickupPct;
        if (m.fishHealBonus) out.fishHealBonus += m.fishHealBonus;
        if (m.maxHpFlat) out.maxHpFlat += m.maxHpFlat;
        if (m.chestHealBonus) out.chestHealBonus += m.chestHealBonus;
      } else if (!out.nextMilestone) {
        out.nextMilestone = m;
      }
    }
    return out;
  }

  function getStarMilestoneBonuses(state) {
    var cfg = Game.CONFIG;
    var milestones = (cfg.RETENTION && cfg.RETENTION.STAR_MILESTONES) || [];
    var stages = cfg.STAGES || [];
    var starsMap = (state && state.meta && state.meta.stageStars) || {};
    var totalStars = 0;
    for (var s = 1; s <= stages.length; s++) {
      totalStars += Math.max(0, Math.min(3, starsMap[String(s)] || 0));
    }
    var out = {
      totalStars: totalStars,
      maxHpFlat: 0,
      pickupPct: 0,
      critPct: 0,
      ultCdPct: 0,
      startSwordLv: 1,
      unlockedCount: 0,
      totalCount: milestones.length,
      nextMilestone: null
    };
    for (var i = 0; i < milestones.length; i++) {
      var m = milestones[i];
      if (totalStars >= m.stars) {
        out.unlockedCount += 1;
        if (m.maxHpFlat) out.maxHpFlat += m.maxHpFlat;
        if (m.pickupPct) out.pickupPct += m.pickupPct;
        if (m.critPct) out.critPct += m.critPct;
        if (m.ultCdPct) out.ultCdPct += m.ultCdPct;
        if (m.startSwordLv && m.startSwordLv > out.startSwordLv) {
          out.startSwordLv = m.startSwordLv;
        }
      } else if (!out.nextMilestone) {
        out.nextMilestone = m;
      }
    }
    return out;
  }

  // ---- v2.25 武器羁绊共鸣检测与激活演出（首共鸣双 Lv.3 即激活；第二共鸣需双 Lv.4 配方凑齐且 Boss 前才解锁） ----
  function countActiveSynergies(state) {
    var synCfg = Game.CONFIG.SYNERGIES;
    if (!synCfg || !synCfg.ORDER || !state || !state.synergies) return 0;
    var cnt = 0;
    for (var i = 0; i < synCfg.ORDER.length; i++) {
      if (state.synergies[synCfg.ORDER[i]]) cnt += 1;
    }
    return cnt;
  }

  function isSecondSynergyWindowOpen(state) {
    var synCfg = Game.CONFIG.SYNERGIES || {};
    if (!synCfg.SECOND_REQUIRE_PREBOSS) return true;
    var matchDur = (Game.CONFIG.SPAWN && Game.CONFIG.SPAWN.MATCH_DURATION) || 180;
    var unlockRem = synCfg.SECOND_UNLOCK_REMAINING_SECONDS !== undefined ? synCfg.SECOND_UNLOCK_REMAINING_SECONDS : 45;
    var elapsed = (state && state.elapsedTime) || 0;
    var bossSpawned = !!(state && state.boss && state.boss.spawned);
    return bossSpawned || elapsed >= (matchDur - unlockRem);
  }

  function checkWeaponSynergies(state) {
    var synCfg = Game.CONFIG.SYNERGIES;
    if (!synCfg || !synCfg.ENABLED || !state || !state.weapons) {
      return;
    }
    if (!state.synergies) {
      state.synergies = { stormFlame: false, frostBlade: false, bladeChakram: false, starLotus: false };
    }
    var order = synCfg.ORDER || [];
    var activeCount = countActiveSynergies(state);
    var firstMinLv = synCfg.FIRST_MIN_LEVEL || 3;
    var secondMinLv = synCfg.SECOND_MIN_LEVEL || 4;
    var secondWindowOpen = isSecondSynergyWindowOpen(state);

    for (var i = 0; i < order.length; i++) {
      var key = order[i];
      if (state.synergies[key]) {
        continue;
      }
      var spec = synCfg[key];
      if (!spec || !spec.weapons) continue;
      // 已有 >=1 个共鸣时，第二共鸣必须配方双 Lv.4+ 凑齐且到达 Boss 前解锁窗口
      if (activeCount >= 1 && !secondWindowOpen) {
        continue;
      }
      var reqLv = activeCount >= 1 ? Math.max(spec.minLevel || firstMinLv, secondMinLv) : (spec.minLevel || firstMinLv);
      var met = true;
      for (var w = 0; w < spec.weapons.length; w++) {
        if ((state.weapons[spec.weapons[w]] || 0) < reqLv) {
          met = false;
          break;
        }
      }
      if (met) {
        state.synergies[key] = true;
        activeCount += 1;
        if (state.player) {
          spawnGroundEffect('evolutionWave', state.player.x, state.player.y, 175, 0.48, true);
          spawnStarSparkBurst(state.player.x, state.player.y, 12, spec.accentColor || '#FFD859');
        }
        if (Game.Audio && Game.Audio.playLevelUp) {
          Game.Audio.playLevelUp();
        }
        setBossBanner(
          state,
          (spec.badgeText || spec.name) + ' 已激活！',
          spec.desc || '',
          'warning',
          synCfg.BANNER_DURATION || 2.8,
          1
        );
      }
    }
  }

  // ---- v2.13 局内精英波次（60s / 112s / 129s + 146s Boss 先锋驰援，彻底填满 110~150s 节奏空窗） ----
  function updateEliteWaves(state) {
    var ewCfg = Game.CONFIG.ELITE_WAVES;
    if (!ewCfg || !ewCfg.ENABLED || !state) {
      return;
    }
    if (!state.eliteWaves) {
      state.eliteWaves = { triggeredMask: 0, bossEscortSpawned: false };
    }
    var elapsed = state.elapsedTime || 0;
    var spawnCfg = Game.CONFIG.SPAWN;
    var camX = state.camera ? state.camera.x : 0;
    var camY = state.camera ? state.camera.y : 0;

    // 146s Boss 早期阶段外围精英先锋驰援（填补 140~150s 节奏空窗并额外提供金晶与低血小鱼干）
    if (state.boss && state.boss.spawned) {
      var escortCfg = ewCfg.BOSS_ESCORT_ELITE;
      if (
        escortCfg &&
        escortCfg.ENABLED &&
        !state.eliteWaves.bossEscortSpawned &&
        state.boss.active &&
        !state.boss.defeated &&
        !severeLowFpsMode &&
        elapsed >= (escortCfg.TRIGGER_TIME || 146)
      ) {
        var bossRatioNow = state.boss.maxHp > 0 ? state.boss.hp / state.boss.maxHp : 0;
        if (bossRatioNow >= (escortCfg.MIN_BOSS_HP_RATIO || 0.45)) {
          state.eliteWaves.bossEscortSpawned = true;
          var vanguard = spawnEnemy('tank', camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, state);
          if (vanguard) {
            vanguard.isElite = true;
            vanguard.affix = 'frenzy';
            vanguard.hp = Math.round(vanguard.hp * (escortCfg.HP_MULT || 1.28));
            vanguard.maxHp = vanguard.hp;
            vanguard.expValue = escortCfg.EXP_VALUE || 22;
            vanguard.radius = Math.round(vanguard.radius * 1.12);
          }
          if (state.boss.bannerTimer <= 0) {
            setBossBanner(
              state,
              escortCfg.TITLE || '精英先锋驰援 Boss！',
              escortCfg.SUBTITLE || '击破外围精英领主可爆金晶与续航小鱼干！',
              'warning',
              ewCfg.BANNER_DURATION || 2.4
            );
          }
        }
      }
      return;
    }

    var waves = ewCfg.WAVES || [];

    // v2.8：96s 压平 90~110s 承伤尖峰；v2.14：122s 补充 110~140s 分段应急小鱼干，彻底消除 87%->27% 悬崖掉血
    var supplyTime = ewCfg.MID_WAVE_SUPPLY_TIME || 96;
    if (elapsed >= supplyTime && !state.eliteWaves.midSupplyDropped && state.player) {
      state.eliteWaves.midSupplyDropped = true;
      var curRatioS = state.player.maxHp > 0 ? state.player.hp / state.player.maxHp : 1;
      if (curRatioS < (ewCfg.MID_WAVE_SUPPLY_HP_THRESHOLD || 0.72)) {
        var fishCfgS = Game.CONFIG.POTION && Game.CONFIG.POTION.LOW_HP_FISH_DROP;
        var tBonS = getTalentMilestoneBonuses(state);
        var fAmt = ((fishCfgS && fishCfgS.HEAL_AMOUNT) || 22) + (tBonS.fishHealBonus || 0);
        var ptnS = spawnPotion(state.player.x + 22, state.player.y - 16, { kind: 'fish', healAmount: fAmt });
        if (ptnS) {
          ptnS.magnetState = GEM_STATE.PULL;
          ptnS.magnetTimer = 0;
          ptnS.pullSpeed = 480;
        }
        state.player.invulnTimer = Math.max(state.player.invulnTimer, ewCfg.MID_WAVE_SUPPLY_SHIELD_SECONDS || 1.5);
        spawnGroundEffect('reviveWave', state.player.x, state.player.y, 130, 0.36);
        spawnFloatingText(state.player.x, state.player.y - 30, '🐟 紧急补给空投！', 'heal', 0, 0);
      }
    }
    var lateSupplyTime = ewCfg.LATE_MID_SUPPLY_TIME || 122;
    if (elapsed >= lateSupplyTime && !state.eliteWaves.lateMidSupplyDropped && state.player) {
      var curRatioL = state.player.maxHp > 0 ? state.player.hp / state.player.maxHp : 1;
      if (curRatioL < (ewCfg.LATE_MID_SUPPLY_HP_THRESHOLD || 0.62)) {
        state.eliteWaves.lateMidSupplyDropped = true;
        var fishCfgL = Game.CONFIG.POTION && Game.CONFIG.POTION.LOW_HP_FISH_DROP;
        var tBonL = getTalentMilestoneBonuses(state);
        var fAmtL = ((fishCfgL && fishCfgL.HEAL_AMOUNT) || 22) + (tBonL.fishHealBonus || 0);
        var ptnL = spawnPotion(state.player.x - 20, state.player.y - 18, { kind: 'fish', healAmount: fAmtL });
        if (ptnL) {
          ptnL.magnetState = GEM_STATE.PULL;
          ptnL.magnetTimer = 0;
          ptnL.pullSpeed = 480;
        }
        state.player.invulnTimer = Math.max(state.player.invulnTimer, ewCfg.LATE_MID_SUPPLY_SHIELD_SECONDS || 1.4);
        spawnGroundEffect('reviveWave', state.player.x, state.player.y, 125, 0.34);
        spawnFloatingText(state.player.x, state.player.y - 30, '🐟 决战前续航补给！', 'heal', 0, 0);
      }
    }

    // v2.16 P0：第 6~8 关 Boss 前固定回复点（80s / 110s / 134s 必刷小鱼干与短护盾，治真机第 8 关 02:13 暴毙）
    var hsSup = ewCfg.HIGH_STAGE_FIXED_SUPPLIES;
    var curStageSup = (state && state.meta && state.meta.currentStage) || 1;
    if (hsSup && hsSup.ENABLED && curStageSup >= (hsSup.START_STAGE || 6) && state.player) {
      var hsTimes = hsSup.TIMES || [];
      if (!state.eliteWaves.hsSupplyMask) state.eliteWaves.hsSupplyMask = 0;
      for (var hsi = 0; hsi < hsTimes.length; hsi++) {
        var hsBit = 1 << hsi;
        if ((state.eliteWaves.hsSupplyMask & hsBit) !== 0) continue;
        if (elapsed >= hsTimes[hsi]) {
          state.eliteWaves.hsSupplyMask |= hsBit;
          var hsRatio = state.player.maxHp > 0 ? state.player.hp / state.player.maxHp : 1;
          if (hsRatio < (hsSup.HP_THRESHOLD || 0.80)) {
            var hsCnt = hsSup.FISH_COUNT || 2;
            var hsAmt = (hsSup.FISH_HEAL_AMOUNT || 26) + (getTalentMilestoneBonuses(state).fishHealBonus || 0);
            for (var hfi = 0; hfi < hsCnt; hfi++) {
              var hAng = hfi * Math.PI + 0.6;
              var hPtn = spawnPotion(state.player.x + Math.cos(hAng) * 28, state.player.y + Math.sin(hAng) * 24, { kind: 'fish', healAmount: hsAmt });
              if (hPtn) {
                hPtn.magnetState = GEM_STATE.PULL;
                hPtn.magnetTimer = 0;
                hPtn.pullSpeed = 480;
              }
            }
            state.player.invulnTimer = Math.max(state.player.invulnTimer, hsSup.SHIELD_SECONDS || 1.4);
            spawnGroundEffect('reviveWave', state.player.x, state.player.y, 145, 0.38);
            spawnFloatingText(state.player.x, state.player.y - 34, '🐟 高压补给 ×' + hsCnt + '！', 'heal', 0, 0);
          }
        }
      }
    }

    for (var i = 0; i < waves.length; i++) {
      var wv = waves[i];
      var bit = 1 << i;
      if ((state.eliteWaves.triggeredMask & bit) !== 0) {
        continue;
      }
      if (elapsed >= wv.triggerTime) {
        state.eliteWaves.triggeredMask |= bit;
        var eCount = wv.eliteCount || 1;
        for (var eIdx = 0; eIdx < eCount; eIdx++) {
          var elite = spawnEnemy('tank', camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, state);
          if (elite) {
            elite.isElite = true;
            elite.affix = wv.affix || '';
            var hpMul = wv.hpMult || 1.45;
            elite.hp = Math.round(elite.hp * hpMul);
            elite.maxHp = elite.hp;
            if (wv.speedMult) elite.speed *= wv.speedMult;
            if (wv.dmgMult) elite.contactDamage = Math.round(elite.contactDamage * wv.dmgMult);
            elite.expValue = wv.expValue || 18;
            elite.radius = Math.round(elite.radius * 1.12);
          }
        }
        var escCount = wv.escortChargers || 0;
        for (var cIdx = 0; cIdx < escCount; cIdx++) {
          spawnEnemy('charger', camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, state);
        }
        if (state.boss && state.boss.bannerTimer <= 0) {
          setBossBanner(
            state,
            wv.title || '精英突袭！',
            wv.subtitle || '击败金色精英领主必掉高价值金晶',
            'warning',
            ewCfg.BANNER_DURATION || 2.4
          );
        }
      }
    }
  }

  // ---- v2.2 构筑强度估算与 Boss 前构筑陷阱预警 ----

  function getBuildDiagnostics(state) {
    var cfg = Game.CONFIG;
    var wCfg = cfg.WEAPONS;
    var pCfg = cfg.PASSIVES;
    var bc = cfg.BUILD_CHECK || {};
    var estTable = bc.EST_WEAPON_DPS || {};
    var wOrder = wCfg.ORDER || [];
    var totalWeaponLv = 0;
    var highestWeaponLv = 0;
    var highTierWeaponCount = 0;
    var maxedWeaponCount = 0;
    var rawDps = 0;

    for (var i = 0; i < wOrder.length; i++) {
      var k = wOrder[i];
      var lv = (state && state.weapons && state.weapons[k]) || 0;
      totalWeaponLv += lv;
      if (lv > highestWeaponLv) {
        highestWeaponLv = lv;
      }
      if (lv >= 4) {
        highTierWeaponCount += 1;
      }
      if (lv >= (wCfg.MAX_LEVEL || 5)) {
        maxedWeaponCount += 1;
      }
      if (lv > 0) {
        var arr = estTable[k];
        if (arr && arr.length > 0) {
          rawDps += arr[Math.min(arr.length - 1, lv - 1)];
        } else {
          rawDps += lv * 18;
        }
      }
    }

    var utilityPassiveLv = 0;
    var totalPassiveLv = 0;
    var pOrder = (pCfg && pCfg.ORDER) || [];
    for (var j = 0; j < pOrder.length; j++) {
      var pk = pOrder[j];
      var plv = (state && state.passives && state.passives[pk]) || 0;
      totalPassiveLv += plv;
      var pSpec = pCfg[pk];
      if (pSpec && (pSpec.roleType === 'utility' || pSpec.roleType === 'survive')) {
        utilityPassiveLv += plv;
      }
    }

    var player = state && state.player;
    var atkMult = (player && player.atkMult) || 1;
    var spdMult = (player && player.attackSpeedMult) || 1;
    var estDps = Math.max(10, rawDps * atkMult * spdMult);

    var stageCfg = getStageConfig(state);
    var bossHp = Math.round(cfg.BOSS.MAX_HP * (stageCfg ? stageCfg.bossHpMult : 1));
    var estBossKillSec = bossHp / estDps;

    var playerLv = (state && state.progression && state.progression.level) || 1;
    var elapsed = (state && state.elapsedTime) || 0;
    var timeExpected = elapsed >= 115 ? 8 : (elapsed >= 80 ? 6 : (elapsed >= 45 ? 4 : 2));
    var lvExpected = Math.max(2, Math.floor(playerLv * 0.68));
    var expectedWeaponLv = Math.max(timeExpected, lvExpected);
    var weaponDeficit = Math.max(0, expectedWeaponLv - totalWeaponLv);

    var isWeakForBoss =
      totalWeaponLv < (bc.MIN_SAFE_TOTAL_WEAPON_LV || 7) ||
      highestWeaponLv < (bc.MIN_SAFE_HIGHEST_WEAPON_LV || 3) ||
      estBossKillSec > (bc.MAX_SAFE_BOSS_KILL_SECONDS || 54);

    return {
      totalWeaponLv: totalWeaponLv,
      highestWeaponLv: highestWeaponLv,
      highTierWeaponCount: highTierWeaponCount,
      maxedWeaponCount: maxedWeaponCount,
      totalPassiveLv: totalPassiveLv,
      utilityPassiveLv: utilityPassiveLv,
      expectedWeaponLv: expectedWeaponLv,
      weaponDeficit: weaponDeficit,
      estDps: Math.round(estDps),
      bossHp: bossHp,
      estBossKillSec: Math.round(estBossKillSec * 10) / 10,
      isWeakForBoss: isWeakForBoss
    };
  }

  function maybeTriggerBuildWarning(state) {
    var bc = Game.CONFIG.BUILD_CHECK;
    if (!bc || !bc.ENABLED || !state || !state.buildWarn || (state.boss && state.boss.spawned)) {
      return;
    }
    var elapsed = state.elapsedTime || 0;
    var bw = state.buildWarn;
    var shouldCheckFirst = !bw.firstChecked && elapsed >= (bc.FIRST_CHECK_ELAPSED || 115);
    var shouldCheckSecond = !bw.secondChecked && elapsed >= (bc.SECOND_CHECK_ELAPSED || 140);
    if (!shouldCheckFirst && !shouldCheckSecond) {
      return;
    }
    if (shouldCheckFirst) bw.firstChecked = true;
    if (shouldCheckSecond) bw.secondChecked = true;

    var diag = getBuildDiagnostics(state);
    bw.lastEstKillSec = diag.estBossKillSec;
    if (!diag.isWeakForBoss) {
      return;
    }

    bw.triggeredCount += 1;
    // 顶部醒目输出预警（不打断走位）+ 主角身侧空投武器强化应急宝箱（开箱必出 3 张主力武器升级卡）
    setBossBanner(
      state,
      bc.WARNING_TITLE || '输出预警：主力武器等级偏低！',
      bc.WARNING_SUBTITLE || '已空投【武器强化宝箱】· 速捡并将核心武器冲至 Lv.4~5！',
      'warning',
      bc.WARNING_DURATION || 3.8
    );
    if (!bw.rescueChestSpawned && state.player) {
      bw.rescueChestSpawned = true;
      var dist = bc.RESCUE_CHEST_OFFSET_DIST || 108;
      var ang = Math.atan2(state.player.vy || 0, state.player.vx || (state.player.facingSign || 1));
      spawnChest(state.player.x + Math.cos(ang) * dist, state.player.y + Math.sin(ang) * dist, 'weapon_rescue');
    }
  }

  function updateSpawner(dt, state) {
    var spawnCfg = Game.CONFIG.SPAWN;
    var bossCfg = Game.CONFIG.BOSS;
    var stageCfg = getStageConfig(state);
    var stageBossName = (state.boss && state.boss.name) || (stageCfg && stageCfg.bossName) || bossCfg.NAME;

    // Boss 已击杀进入 0.6s 庆祝演出，或重开/进下一关 1s 开局缓冲期内暂停刷怪
    if ((state.boss && state.boss.defeated) || (state.stageBufferTimer && state.stageBufferTimer > 0)) {
      spawnAccumulator = 0;
      return;
    }

    // v2.2 Boss 前构筑强度巡检（约 01:55 与 02:20）：被动堆叠输出不足时弹预警并空投武器强化应急宝箱
    maybeTriggerBuildWarning(state);
    // v2.4 局内三幕式精英突袭节点（60s / 110s）
    updateEliteWaves(state);

    var remainingTime = spawnCfg.MATCH_DURATION - state.elapsedTime;

    // 02:20（倒计时剩 00:40，即 Boss 登场前 10 秒）顶部弹出 2.5 秒醒目暗红预警横幅
    var warnRemaining = bossCfg.WARNING_REMAINING_SECONDS !== undefined ? bossCfg.WARNING_REMAINING_SECONDS : 40;
    if (
      state.boss &&
      !state.boss.warned &&
      !state.boss.spawned &&
      remainingTime <= warnRemaining &&
      remainingTime > bossCfg.TRIGGER_REMAINING_SECONDS
    ) {
      state.boss.warned = true;
      setBossBanner(
        state,
        formatBossText(bossCfg.BANNER.WARNING_TITLE, stageBossName),
        formatBossText(bossCfg.BANNER.WARNING_SUBTITLE, stageBossName),
        'warning',
        bossCfg.BANNER.WARNING_DURATION !== undefined ? bossCfg.BANNER.WARNING_DURATION : 2.5
      );
    }

    // 倒计时剩余 30 秒时触发关底 Boss 登场（含周边清场与 25 只小怪上限压制）
    if (state.boss && !state.boss.spawned && remainingTime <= bossCfg.TRIGGER_REMAINING_SECONDS) {
      spawnBoss(state);
    }

    // 倒计时归零且 Boss 仍存活：禁止强制判胜，转入「BOSS 决战」并大幅降低小怪刷新频率
    if (state.boss && remainingTime <= 0 && state.boss.active && !state.boss.duelMode) {
      state.boss.duelMode = true;
      setBossBanner(
        state,
        bossCfg.BANNER.DUEL_TITLE,
        formatBossText(bossCfg.BANNER.DUEL_SUBTITLE, stageBossName),
        'phase2'
      );
    }

    sampleSpawnWave(state.elapsedTime, waveSample);

    var stageScalers = getEffectiveStageScalers(state, stageScalerSample);
    var densityMult = stageScalers.densityMult;
    var rawTarget = Math.round(waveSample.targetCount * densityMult);
    var target = rawTarget;
    var baseRate = waveSample.spawnRate * densityMult;
    var bossActive = !!(state.boss && state.boss.active && !state.boss.defeated);
    var inDuel = !!(state.boss && state.boss.duelMode);
    var isBossP2 = !!(state.boss && state.boss.phase >= 2);
    var stageSiegeMult = (stageCfg && stageCfg.bossSiegeDensityMult > 0) ? stageCfg.bossSiegeDensityMult : 1;
    var maxNormalDuringBoss = Math.max(8, Math.round((isBossP2
      ? ((bossCfg.PHASE2 && bossCfg.PHASE2.MAX_NORMAL_MOBS) || 21)
      : (bossCfg.MAX_NORMAL_MOBS_DURING_BOSS || 25)) * stageSiegeMult));

    // v2.5 移动端/低帧/极端低帧动态同屏上限 + 存量超限主动裁剪 + 等效经验补偿（防真机 90s+ 掉帧）
    var guardCfg = Game.CONFIG.PERF_GUARD || {};
    var isMobile = !!(state && state.perf && state.perf.isMobile);
    var perfTargetCap = spawnCfg.HARD_CAP;
    if (severeLowFpsMode && guardCfg.SEVERE_LOW_FPS_ENEMY_CAP > 0) {
      perfTargetCap = Math.min(perfTargetCap, guardCfg.SEVERE_LOW_FPS_ENEMY_CAP);
    } else if (lowPerfMode && guardCfg.LOW_PERF_TARGET_ENEMY_CAP > 0) {
      perfTargetCap = Math.min(perfTargetCap, guardCfg.LOW_PERF_TARGET_ENEMY_CAP);
    } else if (isMobile && guardCfg.MOBILE_TARGET_ENEMY_CAP > 0) {
      perfTargetCap = Math.min(perfTargetCap, guardCfg.MOBILE_TARGET_ENEMY_CAP);
    }
    var expCompMult = 1.0;
    if (!bossActive && target > perfTargetCap) {
      var ratio = perfTargetCap / Math.max(1, target);
      target = perfTargetCap;
      baseRate *= Math.max(0.62, ratio);
      var maxComp = guardCfg.LOW_FPS_EXP_COMP_MAX_MULT || 1.85;
      expCompMult = Math.min(maxComp, rawTarget / Math.max(1, target));
    } else if ((lowPerfMode || severeLowFpsMode) && !bossActive) {
      expCompMult = 1.25;
    }
    if (state && state.perf) {
      state.perf.expCompMult = expCompMult;
    }

    if (bossActive) {
      // v2.24 Boss 战分级存量小怪硬上限 + 第 10 关围攻密度下调 18%（stageSiegeMult）
      var lowBossCap = severeLowFpsMode
        ? Math.max(6, Math.round((bossCfg.MAX_NORMAL_MOBS_DURING_BOSS_SEVERE || 6) * stageSiegeMult))
        : ((lowPerfMode || isMobile)
          ? Math.max(8, Math.round((bossCfg.MAX_NORMAL_MOBS_DURING_BOSS_LOW_PERF || 10) * stageSiegeMult))
          : maxNormalDuringBoss);
      var duelCap = Math.max(8, Math.round((bossCfg.DUEL_TARGET_COUNT_CAP || 25) * stageSiegeMult));
      var bossCap = inDuel ? Math.min(lowBossCap, duelCap) : lowBossCap;
      if (target > bossCap) {
        target = bossCap;
      }
      baseRate *= (inDuel ? bossCfg.DUEL_SPAWN_RATE_MULT : (bossCfg.BOSS_FIGHT_SPAWN_RATE_MULT || 0.28)) * stageSiegeMult;
    }

    if (target > spawnCfg.HARD_CAP) {
      target = spawnCfg.HARD_CAP;
    }
    state.combat.targetEnemyCount = target;

    var activeCompare = bossActive ? countNormalEnemies() : enemyPool.activeCount;
    // v2.13 Boss 战外围周期补援：确保 Boss 一/二阶段均有持续活跃小怪而不贴脸突袭
    if (bossActive && state.boss && state.boss.entity && state.boss.entity.active) {
      if (state.combat.bossReinforceTimer === undefined) {
        state.combat.bossReinforceTimer = isBossP2
          ? (bossCfg.REINFORCE_INTERVAL_P2 || 7.5)
          : (bossCfg.REINFORCE_INTERVAL_P1 || 9.0);
      }
      state.combat.bossReinforceTimer -= dt;
      var minRatioBoss = bossCfg.REINFORCE_MIN_RATIO || 0.65;
      if (state.combat.bossReinforceTimer <= 0) {
        state.combat.bossReinforceTimer = isBossP2
          ? (bossCfg.REINFORCE_INTERVAL_P2 || 7.5)
          : (bossCfg.REINFORCE_INTERVAL_P1 || 9.0);
        if (activeCompare < Math.floor(target * minRatioBoss)) {
          var batchN = Math.max(2, Math.round((isBossP2 ? (bossCfg.REINFORCE_BATCH_P2 || 5) : (bossCfg.REINFORCE_BATCH_P1 || 4)) * stageSiegeMult));
          var rMinB = bossCfg.REINFORCE_RADIUS_MIN || 210;
          var rMaxB = bossCfg.REINFORCE_RADIUS_MAX || 285;
          var baseAngB = Math.random() * TWO_PI;
          for (var rb = 0; rb < batchN && activeCompare < target && enemyPool.activeCount < spawnCfg.HARD_CAP; rb++) {
            var rType = Math.random() < 0.22 ? 'charger' : 'swarm';
            var angB = baseAngB + (TWO_PI * rb) / batchN + (Math.random() - 0.5) * 0.35;
            var distB = rMinB + Math.random() * (rMaxB - rMinB);
            var mobB = spawnEnemyAt(rType, state.player.x + Math.cos(angB) * distB, state.player.y + Math.sin(angB) * distB, state);
            if (mobB) {
              mobB.isBossMinion = true;
              activeCompare += 1;
            }
          }
        }
      }
    }

    // v2.5 主动存量裁剪：仅在真实降载触发且超上限时温和裁剪最远端非精英杂兵
    if ((lowPerfMode || severeLowFpsMode || (isMobile && highDensityMode)) && activeCompare > target) {
      var cullQuota = guardCfg.ACTIVE_CULL_PER_FRAME || 3;
      var toCull = Math.min(cullQuota, activeCompare - target);
      for (var ci = 0; ci < toCull; ci++) {
        if (!releaseFarthestNormalEnemy(state.player.x, state.player.y, true)) {
          break;
        }
        activeCompare -= 1;
      }
    }

    // v2.13 刷怪目标 vs 实际存活实时遥测（每秒记 1 帧并按阶段汇总，方便核验中后期 40+ 与 Boss 持续小怪）
    if (state.combat) {
      var tel = state.combat.spawnTelemetry;
      if (!tel) {
        tel = {
          nextSampleSec: 1,
          samples: [],
          buckets: {
            opening: { samples: 0, targetSum: 0, aliveSum: 0, minAlive: 999, maxAlive: 0 },
            early: { samples: 0, targetSum: 0, aliveSum: 0, minAlive: 999, maxAlive: 0 },
            midLate: { samples: 0, targetSum: 0, aliveSum: 0, minAlive: 999, maxAlive: 0 },
            latePreBoss: { samples: 0, targetSum: 0, aliveSum: 0, minAlive: 999, maxAlive: 0 },
            boss: { samples: 0, targetSum: 0, aliveSum: 0, minAlive: 999, maxAlive: 0 }
          }
        };
        state.combat.spawnTelemetry = tel;
      }
      if ((state.elapsedTime || 0) >= tel.nextSampleSec) {
        var curSec = Math.floor(state.elapsedTime || 0);
        tel.nextSampleSec = curSec + 1;
        var fpsNowTel = (state.perf && state.perf.currentFps) || (state.debug && state.debug.fps) || 60;
        if (tel.samples.length < 240) {
          var pHpPctTel = state.player && state.player.maxHp > 0
            ? Math.round((Math.max(0, state.player.hp) / state.player.maxHp) * 1000) / 10
            : 100;
          tel.samples.push({
            t: curSec,
            target: target,
            alive: activeCompare,
            totalAlive: enemyPool.activeCount,
            bossActive: bossActive,
            fps: fpsNowTel,
            playerHpPct: pHpPctTel
          });
        }
        var bKey = bossActive
          ? 'boss'
          : (curSec < 30 ? 'opening' : (curSec < 60 ? 'early' : (curSec < 110 ? 'midLate' : 'latePreBoss')));
        var bk = tel.buckets[bKey];
        if (bk) {
          bk.samples += 1;
          bk.targetSum += target;
          bk.aliveSum += activeCompare;
          if (activeCompare < bk.minAlive) bk.minAlive = activeCompare;
          if (activeCompare > bk.maxAlive) bk.maxAlive = activeCompare;
        }
      }
    }

    if (activeCompare >= target || enemyPool.activeCount >= spawnCfg.HARD_CAP) {
      spawnAccumulator = 0;
      return;
    }

    // v2.27 P1-1 缺怪补刷：0~55s 分段开局密度托底 + 55s+ 中后期 40+ 托底 + Boss 战持续补刷杜绝空场
    var breatherSec = spawnCfg.OPENING_BREATHER_SECONDS || 2.0;
    var catchupThreshold = spawnCfg.CATCHUP_RATIO_THRESHOLD || 0.82;
    var catchupMult = spawnCfg.CATCHUP_RATE_MULT || 2.4;
    var rate = baseRate;
    if (bossActive) {
      var bossCatchThresh = spawnCfg.BOSS_CATCHUP_RATIO_THRESHOLD || 0.72;
      if (target > 0 && activeCompare < target * bossCatchThresh) {
        rate = baseRate * (spawnCfg.BOSS_CATCHUP_RATE_MULT || 1.9);
      }
    } else if (state.elapsedTime >= breatherSec && target > 0) {
      var floorStart = spawnCfg.MIDLATE_FLOOR_START || 55;
      var floorCnt = Math.min(target, spawnCfg.MIDLATE_FLOOR_COUNT || 42);
      if (state.elapsedTime >= floorStart && activeCompare < floorCnt) {
        rate = baseRate * (spawnCfg.MIDLATE_FLOOR_RATE_MULT || 3.2);
      } else {
        var openFloorApplied = false;
        var openFloors = spawnCfg.OPENING_FLOOR;
        if (openFloors && openFloors.length > 0 && state.elapsedTime < floorStart) {
          for (var ofi = 0; ofi < openFloors.length; ofi++) {
            var ofSpec = openFloors[ofi];
            if (state.elapsedTime < ofSpec.until) {
              var oTarget = Math.min(target, ofSpec.floorCount || 14);
              if (activeCompare < oTarget) {
                rate = baseRate * (ofSpec.rateMult || 2.5);
                openFloorApplied = true;
              }
              break;
            }
          }
        }
        if (!openFloorApplied && activeCompare < target * catchupThreshold) {
          rate = baseRate * catchupMult;
        }
      }
    }
    spawnAccumulator += rate * dt;

    var spawnedThisFrame = 0;
    var maxPerFrame = spawnCfg.MAX_SPAWN_PER_FRAME;
    var camX = state.camera.x;
    var camY = state.camera.y;

    // v2.24 P0-2：中段 Lv.10+ 提高冲锋怪与周期游走精英占比，消除 38s 零承压割草空窗
    var midPres = spawnCfg.MID_LV10_PRESSURE;
    var curLvMid = (state.progression && state.progression.level) || 1;
    var midPressureActive = !!(midPres && midPres.ENABLED && !bossActive && curLvMid >= (midPres.MIN_LEVEL || 10));
    if (midPressureActive) {
      var chBoost = midPres.CHARGER_WEIGHT_BONUS || 0.14;
      var minSwarmW = midPres.MIN_SWARM_WEIGHT || 0.28;
      var takeFromSwarm = Math.min(chBoost, Math.max(0, waveSample.wSwarm - minSwarmW));
      waveSample.wSwarm -= takeFromSwarm;
      waveSample.wCharger += takeFromSwarm;
      if (state.combat) {
        var ambTimer = (state.combat.ambientEliteTimer || 0) - dt;
        state.combat.ambientEliteTimer = ambTimer > 0 ? ambTimer : 0;
      }
    }

    // v2.24 P0-2：中段 Lv.10+ 稳定刷出游走精英 + 重甲冲锋护卫，确保即使风筝高手每 38s 也有实质承压与躲避互动
    if (midPressureActive && state.combat && (state.combat.ambientEliteTimer || 0) <= 0 && enemyPool.activeCount < spawnCfg.HARD_CAP) {
      var curElites = 0;
      var eItemsEl = enemyPool.items;
      var eCntEl = enemyPool.activeCount;
      for (var eli = 0; eli < eCntEl; eli++) {
        if (eItemsEl[eli].isElite && eItemsEl[eli].type !== 'boss') curElites += 1;
      }
      if (curElites < (midPres.AMBIENT_ELITE_MAX_CONCURRENT || 2)) {
        var ambElite = spawnEnemy('tank', camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, state);
        if (ambElite) {
          ambElite.isElite = true;
          ambElite.affix = 'frenzy';
          ambElite.hp = Math.round(ambElite.hp * (midPres.AMBIENT_ELITE_HP_MULT || 1.55));
          ambElite.maxHp = ambElite.hp;
          ambElite.speed *= (midPres.AMBIENT_ELITE_SPEED_MULT || 1.24);
          ambElite.radius = Math.round(ambElite.radius * 1.10);
          ambElite.expValue = Math.max(ambElite.expValue, 14);
          ambElite.barrageCooldown = (midPres.ELITE_BOLT && midPres.ELITE_BOLT.INITIAL_COOLDOWN) || 1.2;
          state.combat.ambientEliteTimer = midPres.AMBIENT_ELITE_COOLDOWN || 13.0;
          activeCompare += 1;
          var escMidCnt = midPres.AMBIENT_ELITE_ESCORT_CHARGERS || 0;
          for (var emc = 0; emc < escMidCnt && enemyPool.activeCount < spawnCfg.HARD_CAP; emc++) {
            var escCh = spawnEnemy('charger', camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, state);
            if (escCh && midPres.CHARGER_HP_MULT > 1) {
              escCh.hp = Math.round(escCh.hp * midPres.CHARGER_HP_MULT);
              escCh.maxHp = escCh.hp;
              escCh.knockbackResist = Math.min(escCh.knockbackResist, 0.42);
            }
            activeCompare += 1;
          }
        }
      }
    }

    while (
      spawnAccumulator >= 1 &&
      spawnedThisFrame < maxPerFrame &&
      activeCompare < target &&
      enemyPool.activeCount < spawnCfg.HARD_CAP
    ) {
      spawnAccumulator -= 1;
      var typeKey = pickEnemyType(waveSample);
      var spawnedMob = spawnEnemy(typeKey, camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, state);
      if (spawnedMob && midPressureActive && typeKey === 'charger' && midPres.CHARGER_HP_MULT > 1) {
        spawnedMob.hp = Math.round(spawnedMob.hp * midPres.CHARGER_HP_MULT);
        spawnedMob.maxHp = spawnedMob.hp;
        spawnedMob.knockbackResist = Math.min(spawnedMob.knockbackResist, 0.42);
      }
      activeCompare += 1;
      spawnedThisFrame += 1;
    }
  }

  // ---- 4 种自动武器逻辑（联动全局攻速倍率） ----

  function findNearestEnemy(originX, originY, range, excludeLightningStamp, queryBuf) {
    var candidates = enemyGrid.queryRadius(originX, originY, range, queryBuf);
    var len = candidates.length;
    var best = null;
    var bestDistSq = Infinity;

    for (var i = 0; i < len; i++) {
      var e = candidates[i];
      if (!e.active) {
        continue;
      }
      if (excludeLightningStamp > 0 && e._lightningStamp === excludeLightningStamp) {
        continue;
      }
      var dx = e.x - originX;
      var dy = e.y - originY;
      var dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = e;
      }
    }
    return best;
  }

  function updateOrbitSword(dt, state) {
    var lv = state.weapons.orbitSword;
    if (lv <= 0) {
      activeOrbitSwordCount = 0;
      return;
    }

    var wCfg = Game.CONFIG.WEAPONS;
    var swordCfg = wCfg.orbitSword;
    var hitboxScale = wCfg.HITBOX_SCALE;
    var lvSpec = swordCfg.levels[lv - 1];
    var player = state.player;
    var atkSpd = player.attackSpeedMult;
    var atkMult = player.atkMult || 1;
    var ws = state.weaponState;
    var isMax = lv >= wCfg.MAX_LEVEL;

    ws.orbitAngle = (ws.orbitAngle + lvSpec.angularSpeed * atkSpd * dt) % TWO_PI;

    var count = lvSpec.count > MAX_ORBIT_SWORDS ? MAX_ORBIT_SWORDS : lvSpec.count;
    activeOrbitSwordCount = count;

    // 紧身竖状轨道半径：基础 52px + 等级微调 + 主角进化阶段小幅自适应外扩（0 / +6 / +14 / +22）
    var stageIdx = state.evolution ? state.evolution.stageIndex : 0;
    var stageOffsets = swordCfg.stageRadiusOffsets;
    var stageOffset = stageOffsets && stageIdx < stageOffsets.length ? stageOffsets[stageIdx] : 0;
    var orbitRadius = swordCfg.orbitRadiusBase + (lvSpec.radiusOffset || 0) + stageOffset;

    // 剑身整体放大至 1.7 倍，且每升 1 级再递增 8%
    var swordScale = swordCfg.visualScaleBase * (1 + (lv - 1) * swordCfg.levelScaleStep);
    var visualHitR = swordCfg.bladeVisualRadius * swordScale;
    var hitR = visualHitR * hitboxScale;
    var kb = swordCfg.knockbackSpeed;
    var pushDist = swordCfg.knockbackPushDistance || 14;
    var sparkColor = isMax ? swordCfg.maxStarSparkColor : swordCfg.sparkColor;
    var hitInterval = lvSpec.hitInterval / atkSpd;
    var scaledDamage = lvSpec.damage * atkMult;

    for (var s = 0; s < count; s++) {
      var angle = ws.orbitAngle + (TWO_PI * s) / count;
      var sx = player.x + Math.cos(angle) * orbitRadius;
      var sy = player.y + Math.sin(angle) * orbitRadius;

      var slot = orbitSwords[s];
      slot.active = true;
      slot.x = sx;
      slot.y = sy;
      slot.angle = angle;
      slot.length = lvSpec.bladeLength * swordScale;
      slot.orbitRadius = orbitRadius;
      slot.scale = swordScale;
      slot.isMax = isMax;

      var hits = enemyGrid.queryRadius(sx, sy, hitR, weaponQueryBuf);
      var hLen = hits.length;
      for (var i = 0; i < hLen; i++) {
        var e = hits[i];
        if (!e.active || e.swordHitTimer > 0) {
          continue;
        }
        e.swordHitTimer = hitInterval;

        var dx = e.x - player.x;
        var dy = e.y - player.y;
        var dist = Math.hypot(dx, dy);
        var outX = dist > 0.001 ? dx / dist : Math.cos(angle);
        var outY = dist > 0.001 ? dy / dist : Math.sin(angle);

        // 命中普通小怪/冲锋怪时施加极轻微向外瞬时推开（14px），强化护身击退感
        if (pushDist > 0 && (e.type === 'swarm' || e.type === 'charger')) {
          e.x += outX * pushDist;
          e.y += outY * pushDist;
        }

        if (isMax) {
          spawnStarSparkBurst(e.x, e.y, swordCfg.maxStarSparkCount, swordCfg.maxStarSparkColor);
        }
        var swordHitDmg = scaledDamage;
        var fbSyn = Game.CONFIG.SYNERGIES && Game.CONFIG.SYNERGIES.frostBlade;
        if (state.synergies && state.synergies.frostBlade && fbSyn && (e.slowTimer > 0 || e.frostbiteTimer > 0)) {
          swordHitDmg *= (1 + (fbSyn.damageBonusMult || 0.22));
        }
        damageEnemy(e, swordHitDmg, outX, outY, kb, sparkColor, state);
        if (Game.Audio && Game.Audio.playSkillOrbitSword) {
          Game.Audio.playSkillOrbitSword(isMax);
        }
      }
    }
  }

  // ---- v1.4 持续异常状态应用（冻伤 / 灼伤 / 感电）与目标簇零 GC 采样 ----

  function applyFrostbite(enemy, duration, dotDamage, slowFactor, isMax) {
    if (!enemy || !enemy.active) {
      return;
    }
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var sf = slowFactor !== undefined ? slowFactor : frostCfg.frostSlowFactor;
    if (duration > enemy.slowTimer) {
      enemy.slowTimer = duration;
    }
    if (sf < enemy.slowFactor) {
      enemy.slowFactor = sf;
    }
    if (isMax) {
      enemy.slowIsMax = true;
    }
    if (dotDamage > 0 && duration > 0) {
      if (enemy.frostbiteTimer <= 0) {
        enemy.frostbiteTickTimer = frostCfg.frostDotInterval;
        enemy.frostTrailTimer = Math.random() * frostCfg.frostTrailInterval;
      }
      if (duration > enemy.frostbiteTimer) {
        enemy.frostbiteTimer = duration;
      }
      if (dotDamage > enemy.frostbiteDamage) {
        enemy.frostbiteDamage = dotDamage;
      }
    }
  }

  function applyBurn(enemy, duration, dotDamage) {
    if (!enemy || !enemy.active || duration <= 0 || dotDamage <= 0) {
      return;
    }
    var fireCfg = Game.CONFIG.WEAPONS.fireball;
    if (enemy.burnTimer <= 0) {
      enemy.burnTickTimer = fireCfg.burnDotInterval * 0.5;
      enemy.burnFlameTimer = Math.random() * fireCfg.burnFlameInterval;
    }
    if (duration > enemy.burnTimer) {
      enemy.burnTimer = duration;
    }
    if (dotDamage > enemy.burnDamage) {
      enemy.burnDamage = dotDamage;
    }
  }

  function applyShock(enemy, duration, dotDamage) {
    if (!enemy || !enemy.active || duration <= 0 || dotDamage <= 0) {
      return;
    }
    var lightCfg = Game.CONFIG.WEAPONS.chainLightning;
    if (enemy.shockTimer <= 0) {
      enemy.shockTickTimer = lightCfg.shockDotInterval * 0.5;
    }
    if (duration > enemy.shockTimer) {
      enemy.shockTimer = duration;
    }
    if (dotDamage > enemy.shockDamage) {
      enemy.shockDamage = dotDamage;
    }
  }

  function pickClusterTargets(originX, originY, searchRange, count) {
    var candidates = enemyGrid.queryRadius(originX, originY, searchRange, weaponQueryBuf);
    var len = candidates.length;
    if (len === 0) {
      return 0;
    }
    var maxOut = count > clusterTargetX.length ? clusterTargetX.length : count;
    var picked = 0;

    // 优先锁定屏幕内靠中心/血厚目标，多发陨石/天雷分散落点覆盖敌群
    var minDistBetweenSq = 68 * 68;
    for (var pass = 0; pass < 2 && picked < maxOut; pass++) {
      var step = len > maxOut ? Math.max(1, Math.floor(len / maxOut)) : 1;
      var startOff = Math.floor(Math.random() * len);
      for (var idx = 0; idx < len && picked < maxOut; idx++) {
        var e = candidates[(startOff + idx * step) % len];
        if (!e || !e.active) {
          continue;
        }
        var tooClose = false;
        if (pass === 0) {
          for (var p = 0; p < picked; p++) {
            var ddx = e.x - clusterTargetX[p];
            var ddy = e.y - clusterTargetY[p];
            if (ddx * ddx + ddy * ddy < minDistBetweenSq) {
              tooClose = true;
              break;
            }
          }
        }
        if (tooClose) {
          continue;
        }
        clusterTargetX[picked] = e.x + (pass > 0 ? (Math.random() - 0.5) * 44 : 0);
        clusterTargetY[picked] = e.y + (pass > 0 ? (Math.random() - 0.5) * 44 : 0);
        picked += 1;
      }
    }

    // 敌人数量少于陨石/天雷道数时，在首目标周围微随机偏移补满轰炸感
    while (picked < maxOut && picked > 0) {
      var ang = Math.random() * TWO_PI;
      var rad = 36 + Math.random() * 68;
      clusterTargetX[picked] = clusterTargetX[0] + Math.cos(ang) * rad;
      clusterTargetY[picked] = clusterTargetY[0] + Math.sin(ang) * rad;
      picked += 1;
    }
    return picked;
  }

  function fireChainArcsFromTarget(first, startX, startY, lvSpec, lv, state, applyShockStatus) {
    var wCfg = Game.CONFIG.WEAPONS;
    var lightCfg = wCfg.chainLightning;
    var hitboxScale = wCfg.HITBOX_SCALE;
    var player = state.player;
    var atkMult = player.atkMult || 1;
    var isHighTier = lv >= 3;
    var isMax = lv >= wCfg.MAX_LEVEL;

    lightningVisitStamp += 1;
    if (lightningVisitStamp >= 0x3fffffff) {
      lightningVisitStamp = 1;
    }
    var visitStamp = lightningVisitStamp;

    var bolt = null;
    if (lightningPool.activeCount < Game.CONFIG.POOL.LIGHTNING_INITIAL_CAPACITY) {
      bolt = lightningPool.acquire();
      bolt.isMax = isHighTier;
      bolt.duration = isHighTier ? lightCfg.maxBoltDuration : lightCfg.boltDuration;
      bolt.timer = 0;
      bolt.seed = Math.random() * 1000;
      bolt.nodesX[0] = startX;
      bolt.nodesY[0] = startY;
      bolt.nodeCount = 1;
      bolt.forkCount = 0;
    }

    var cur = first;
    var maxChains = lvSpec.chainCount;
    var jumpRange = lvSpec.jumpRange * hitboxScale;
    var kb = lightCfg.knockbackSpeed;
    var sparkColor = isHighTier ? lightCfg.maxSparkColor : lightCfg.sparkColor;
    var scaledDamage = lvSpec.damage * atkMult * (applyShockStatus ? 0.68 : 1);
    var shockDot = (lvSpec.shockDamage || 0) * atkMult;

    for (var hop = 0; hop < maxChains && cur; hop++) {
      cur._lightningStamp = visitStamp;
      var curX = cur.x;
      var curY = cur.y;

      if (bolt && bolt.nodeCount < MAX_LIGHTNING_NODES) {
        var prevX = bolt.nodesX[bolt.nodeCount - 1];
        var prevY = bolt.nodesY[bolt.nodeCount - 1];
        bolt.nodesX[bolt.nodeCount] = curX;
        bolt.nodesY[bolt.nodeCount] = curY;
        bolt.nodeCount += 1;

        if (isHighTier) {
          var fCount = isMax ? (lightCfg.maxForkCountPerHop || 2) : 1;
          var fMin = lightCfg.maxForkLengthMin;
          var fMax = lightCfg.maxForkLengthMax;
          var segDx = curX - prevX;
          var segDy = curY - prevY;
          var segAng = Math.atan2(segDy, segDx);
          for (var fk = 0; fk < fCount && bolt.forkCount < MAX_LIGHTNING_FORKS; fk++) {
            var frac = 0.28 + 0.44 * ((fk + Math.random() * 0.6) / fCount);
            var side = (fk & 1) === 0 ? 1 : -1;
            var branchAng = segAng + side * (0.55 + Math.random() * 0.72);
            var fLen = fMin + Math.random() * (fMax - fMin);
            var fi = bolt.forkCount;
            var sxF = prevX + segDx * frac;
            var syF = prevY + segDy * frac;
            bolt.forkStartX[fi] = sxF;
            bolt.forkStartY[fi] = syF;
            bolt.forkEndX[fi] = sxF + Math.cos(branchAng) * fLen;
            bolt.forkEndY[fi] = syF + Math.sin(branchAng) * fLen;
            bolt.forkCount += 1;
          }

          if (isMax && Math.random() < lightCfg.maxSigilChance) {
            spawnGroundEffect(
              'lightningSigil',
              curX,
              curY,
              lightCfg.maxSigilRadius,
              lightCfg.maxSigilDuration,
              true
            );
          }
        }
      }

      var nextTarget = null;
      if (hop + 1 < maxChains) {
        nextTarget = findNearestEnemy(curX, curY, jumpRange, visitStamp, aoeQueryBuf);
      }

      var dx = curX - player.x;
      var dy = curY - player.y;
      var dist = Math.hypot(dx, dy);
      var outX = dist > 0.001 ? dx / dist : 1;
      var outY = dist > 0.001 ? dy / dist : 0;

      var mobTrim = (isMax && cur.type !== 'boss') ? (lightCfg.maxNormalMobDamageMult || 1) : 1;
      if (applyShockStatus && lvSpec.shockDuration > 0) {
        applyShock(cur, lvSpec.shockDuration, shockDot * mobTrim);
      }
      var sfSyn = Game.CONFIG.SYNERGIES && Game.CONFIG.SYNERGIES.stormFlame;
      var sfActive = !!(state.synergies && state.synergies.stormFlame && sfSyn && cur.burnTimer > 0);
      var hitDmg = scaledDamage * mobTrim;
      damageEnemy(cur, hitDmg, outX, outY, kb, sparkColor, state, undefined, sfActive ? (sfSyn.critBonusChance || 0.25) : 0);
      if (sfActive) {
        var blastR = sfSyn.blastRadius || 72;
        var blastDmg = hitDmg * (sfSyn.blastDamageRatio || 0.38);
        spawnGroundEffect('lightningSigil', curX, curY, blastR * 0.72, 0.22, false);
        var nearby = enemyGrid.queryRadius(curX, curY, blastR, sepQueryBuf);
        var bCap = nearby.length < 6 ? nearby.length : 6;
        for (var bi = 0; bi < bCap; bi++) {
          var be = nearby[bi];
          if (!be || !be.active || be === cur) continue;
          damageEnemy(be, blastDmg, outX, outY, 24, '#FFB85C', state, 'silent_text');
        }
      }
      cur = nextTarget;
    }
  }

  function updateChainLightning(dt, state) {
    var lv = state.weapons.chainLightning;
    if (lv <= 0) {
      return;
    }

    var ws = state.weaponState;
    ws.lightningTimer -= dt;
    if (ws.lightningTimer > 0) {
      return;
    }

    var wCfg = Game.CONFIG.WEAPONS;
    var lightCfg = wCfg.chainLightning;
    var hitboxScale = wCfg.HITBOX_SCALE;
    var lvSpec = lightCfg.levels[lv - 1];
    var player = state.player;
    var atkMult = player.atkMult || 1;

    // Lv.1 ~ Lv.2：完全保留现有连锁电弧跳跃效果
    if (lv < 3) {
      var first = findNearestEnemy(player.x, player.y, lvSpec.searchRange * hitboxScale, 0, weaponQueryBuf);
      if (!first) {
        ws.lightningTimer = 0.12;
        return;
      }
      ws.lightningTimer = lvSpec.cooldown / player.attackSpeedMult;
      fireChainArcsFromTarget(
        first,
        first.x + (Math.random() - 0.5) * 26,
        first.y - lightCfg.skyDropOffsetY,
        lvSpec,
        lv,
        state,
        false
      );
      if (Game.Audio && Game.Audio.playSkillLightning) {
        Game.Audio.playSkillLightning(false);
      }
      return;
    }

    // Lv.3 ~ Lv.5（质变）：粗壮天雷从屏幕顶端垂直劈落（Lv.3: 1道 -> Lv.4: 3道 -> Lv.5: 5道），落坑 + 感电雷纹电网 + 连锁弹射
    var strikeCount = lvSpec.strikeCount || 1;
    var picked = pickClusterTargets(player.x, player.y, lvSpec.searchRange * hitboxScale, strikeCount);
    if (picked <= 0) {
      ws.lightningTimer = 0.12;
      return;
    }

    ws.lightningTimer = lvSpec.cooldown / player.attackSpeedMult;
    var maxCap = Game.CONFIG.POOL.THUNDER_STRIKE_INITIAL_CAPACITY;
    var stagger = lightCfg.skyStrikeStagger || 0.11;

    for (var s = 0; s < picked; s++) {
      if (thunderStrikePool.activeCount >= maxCap) {
        break;
      }
      var ts = thunderStrikePool.acquire();
      ts.delay = s * stagger;
      ts.timer = 0;
      ts.duration = lightCfg.skyStrikeDuration;
      ts.impacted = false;
      ts.x = clusterTargetX[s];
      ts.y = clusterTargetY[s];
      ts.damage = lvSpec.damage * atkMult;
      ts.chainCount = lvSpec.chainCount;
      ts.jumpRange = lvSpec.jumpRange;
      ts.zoneRadius = lvSpec.zoneRadius;
      ts.zoneDuration = lvSpec.zoneDuration;
      ts.shockDuration = lvSpec.shockDuration;
      ts.shockDamage = lvSpec.shockDamage * atkMult;
      ts.level = lv;
    }
  }

  function triggerThunderStrikeImpact(ts, state) {
    var cfg = Game.CONFIG;
    var wCfg = cfg.WEAPONS;
    var lightCfg = wCfg.chainLightning;
    var lvSpec = lightCfg.levels[(ts.level || 3) - 1];
    var shakeCfg = cfg.CAMERA.SHAKE;

    // 1. 轻震屏 + 爆散青紫雷花 + 天雷落坑音效
    triggerScreenShake(state, shakeCfg.THUNDER_STRIKE_INTENSITY, shakeCfg.THUNDER_STRIKE_DURATION);
    spawnSparkBurst(ts.x, ts.y, 12, lightCfg.shockSparkColor, 110, 310);
    if (Game.Audio && Game.Audio.playSkillLightning) {
      Game.Audio.playSkillLightning(true);
    }

    // 2. 落雷处地面砸出雷击焦黑凹坑 + 铺开持久感电雷纹电网（走 GroundZonePool，上限 28）
    if (groundZonePool) {
      var zone = groundZonePool.acquire('electric', ts.x, ts.y, ts.zoneRadius, ts.zoneDuration);
      zone.fadeOutDuration = lightCfg.zoneFadeOutDuration;
      zone.level = ts.level;
      zone.isMax = ts.level >= wCfg.MAX_LEVEL;
      zone.dotDamage = ts.shockDamage;
      zone.dotInterval = lightCfg.shockDotInterval;
      zone.statusDuration = ts.shockDuration;
      zone.rot = Math.random() * TWO_PI;
      zone.seed = ts.seed;
    }

    // 3. 落雷范围伤害 + 施加感电状态
    var hitR = ts.zoneRadius * wCfg.HITBOX_SCALE;
    var hits = enemyGrid.queryRadius(ts.x, ts.y, hitR, aoeQueryBuf);
    var firstChainTarget = null;
    var bestDistSq = Infinity;
    for (var i = 0; i < hits.length; i++) {
      var e = hits[i];
      if (!e.active) {
        continue;
      }
      var dx = e.x - ts.x;
      var dy = e.y - ts.y;
      var dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        firstChainTarget = e;
      }
      var dist = dSq > 0.0001 ? Math.sqrt(dSq) : 1;
      var tsMobTrim = ((ts.level || 0) >= wCfg.MAX_LEVEL && e.type !== 'boss')
        ? (lightCfg.maxNormalMobDamageMult || 1)
        : 1;
      applyShock(e, ts.shockDuration, ts.shockDamage * tsMobTrim);
      damageEnemy(e, ts.damage * tsMobTrim, dx / dist, dy / dist, lightCfg.knockbackSpeed * 1.2, lightCfg.maxSparkColor, state);
    }

    // 4. 同时从落雷点向周围产生连锁弹射电弧
    var chainOrigin = firstChainTarget && firstChainTarget.active
      ? firstChainTarget
      : findNearestEnemy(ts.x, ts.y, ts.jumpRange * wCfg.HITBOX_SCALE, 0, aoeQueryBuf);
    if (chainOrigin) {
      fireChainArcsFromTarget(chainOrigin, ts.x, ts.y, lvSpec, ts.level, state, true);
    }
  }

  function updateThunderStrikes(dt, state) {
    if (!thunderStrikePool || thunderStrikePool.activeCount === 0) {
      return;
    }
    var items = thunderStrikePool.items;
    for (var i = thunderStrikePool.activeCount - 1; i >= 0; i--) {
      var ts = items[i];
      if (ts.delay > 0) {
        ts.delay -= dt;
        if (ts.delay > 0) {
          continue;
        }
      }
      if (!ts.impacted) {
        ts.impacted = true;
        triggerThunderStrikeImpact(ts, state);
      }
      ts.timer += dt;
      if (ts.timer >= ts.duration) {
        thunderStrikePool.release(ts);
      }
    }
  }

  function updateFrostNova(dt, state) {
    var lv = state.weapons.frostNova;
    if (lv <= 0) {
      return;
    }

    var ws = state.weaponState;
    ws.frostTimer -= dt;
    if (ws.frostTimer > 0) {
      return;
    }

    var wCfg = Game.CONFIG.WEAPONS;
    var frostCfg = wCfg.frostNova;
    var lvSpec = frostCfg.levels[lv - 1];
    var player = state.player;
    var atkMult = player.atkMult || 1;
    var isMax = lv >= wCfg.MAX_LEVEL;
    var hitRadius = lvSpec.radius * wCfg.HITBOX_SCALE;
    var scaledDamage = lvSpec.damage * atkMult;

    ws.frostTimer = lvSpec.cooldown / player.attackSpeedMult;
    if (Game.Audio && Game.Audio.playSkillFrostNova) {
      Game.Audio.playSkillFrostNova(lv >= 3);
    }
    spawnGroundEffect(
      'frostNova',
      player.x,
      player.y,
      lvSpec.radius,
      isMax ? frostCfg.maxRingDuration : frostCfg.ringDuration,
      isMax
    );

    // Lv.2：冰环外缘微加闪烁碎冰颗粒，平滑过渡
    if (lv === 2) {
      var rimCount = frostCfg.lv2RimSparkCount || 10;
      var maxCap = getEffectiveParticleCap();
      for (var rs = 0; rs < rimCount && particlePool.activeCount < maxCap; rs++) {
        var angR = (TWO_PI * rs) / rimCount + Math.random() * 0.25;
        var ptR = particlePool.acquire();
        ptR.x = player.x + Math.cos(angR) * (lvSpec.radius * 0.92);
        ptR.y = player.y + Math.sin(angR) * (lvSpec.radius * 0.92);
        ptR.vx = Math.cos(angR) * (45 + Math.random() * 55);
        ptR.vy = Math.sin(angR) * (45 + Math.random() * 55);
        ptR.radius = 3.2 + Math.random() * 2.2;
        ptR.life = 0;
        ptR.maxLife = 0.28 + Math.random() * 0.16;
        ptR.color = (rs & 1) === 0 ? '#FFFFFF' : frostCfg.shardColor;
        ptR.shape = 'diamond';
        ptR.rot = angR;
        ptR.spin = (Math.random() < 0.5 ? -1 : 1) * 5.0;
      }
    }

    // Lv.3 ~ Lv.5（质变）：铺开持久极寒法阵地表（vfx_frost_array）+ 密集立体冰锥簇破土（vfx_ice_cluster_1/2 scaleY 生长）
    var hasFrostZone = lv >= 3 && lvSpec.zoneDuration > 0 && groundZonePool;
    var frostDotDmg = (lvSpec.frostbiteDamage || 0) * atkMult;
    if (hasFrostZone) {
      var zone = groundZonePool.acquire('frost', player.x, player.y, lvSpec.radius, lvSpec.zoneDuration);
      zone.fadeOutDuration = frostCfg.zoneFadeOutDuration;
      zone.level = lv;
      zone.isMax = isMax;
      zone.dotDamage = frostDotDmg;
      zone.dotInterval = frostCfg.frostDotInterval;
      zone.statusDuration = lvSpec.frostbiteDuration;
      zone.slowFactor = lvSpec.slowFactor;
      zone.rot = Math.random() * TWO_PI;
      zone.seed = Math.random() * 1000;

      // 在 AOE 范围内呈内外双环错落布设密集立体冰锥簇（避开主角正中心 44px，绝不遮挡橘猫）
      var spikeCount = Math.min(zone.iceSpikes.length, lvSpec.iceSpikeCount || 7);
      zone.iceSpikeCount = spikeCount;
      var innerCount = Math.max(3, Math.floor(spikeCount * 0.42));
      var outerCount = spikeCount - innerCount;
      var baseScale = lvSpec.spikeScale || 0.86;
      var baseAngleOff = Math.random() * TWO_PI;

      for (var sp = 0; sp < spikeCount; sp++) {
        var sk = zone.iceSpikes[sp];
        var isInner = sp < innerCount;
        var ringIdx = isInner ? sp : sp - innerCount;
        var ringTotal = isInner ? innerCount : outerCount;
        var ang = baseAngleOff + (TWO_PI * ringIdx) / Math.max(1, ringTotal) + (isInner ? 0 : 0.35) + (Math.random() - 0.5) * 0.24;
        var distFrac = isInner ? (0.38 + Math.random() * 0.16) : (0.68 + Math.random() * 0.22);
        var distR = Math.max(46, lvSpec.radius * distFrac);
        sk.dx = Math.cos(ang) * distR;
        sk.dy = Math.sin(ang) * distR;
        sk.variant = (sp & 1);
        sk.scale = baseScale * (isInner ? (0.86 + Math.random() * 0.18) : (0.94 + Math.random() * 0.24));
        sk.delay = isInner ? (ringIdx * 0.018) : (0.045 + ringIdx * 0.016);
        sk.flipX = Math.cos(ang) < 0 ? -1 : 1;
        sk.rot = (Math.random() - 0.5) * 0.18;
      }
    }

    var hits = enemyGrid.queryRadius(player.x, player.y, hitRadius, weaponQueryBuf);
    var hLen = hits.length;
    var kb = frostCfg.knockbackSpeed;
    var sparkColor = frostCfg.sparkColor;

    for (var i = 0; i < hLen; i++) {
      var e = hits[i];
      if (!e.active) {
        continue;
      }

      var frostMobTrim = (isMax && e.type !== 'boss') ? (frostCfg.maxNormalMobDamageMult || 1) : 1;
      if (lv >= 3) {
        applyFrostbite(e, lvSpec.frostbiteDuration, frostDotDmg * frostMobTrim, lvSpec.slowFactor, isMax);
      } else {
        if (lvSpec.slowDuration > e.slowTimer) {
          e.slowTimer = lvSpec.slowDuration;
        }
        if (lvSpec.slowFactor < e.slowFactor) {
          e.slowFactor = lvSpec.slowFactor;
        }
      }

      var dx = e.x - player.x;
      var dy = e.y - player.y;
      var dist = Math.hypot(dx, dy);
      var outX = dist > 0.001 ? dx / dist : Math.cos(e.id * GOLDEN_ANGLE);
      var outY = dist > 0.001 ? dy / dist : Math.sin(e.id * GOLDEN_ANGLE);

      damageEnemy(e, scaledDamage * frostMobTrim, outX, outY, kb, sparkColor, state);
    }
  }

  function updateFireballLauncher(dt, state) {
    var lv = state.weapons.fireball;
    if (lv <= 0) {
      return;
    }

    var ws = state.weaponState;
    ws.fireballTimer -= dt;
    if (ws.fireballTimer > 0) {
      return;
    }

    var wCfg = Game.CONFIG.WEAPONS;
    var fireCfg = wCfg.fireball;
    var lvSpec = fireCfg.levels[lv - 1];
    var player = state.player;
    var atkMult = player.atkMult || 1;
    var scaledDamage = lvSpec.damage * atkMult;

    // Lv.1 ~ Lv.2：完全保留现有火球水平发射爆炸效果
    if (lv < 3) {
      var target = findNearestEnemy(player.x, player.y, lvSpec.searchRange, 0, weaponQueryBuf);
      if (!target) {
        ws.fireballTimer = 0.12;
        return;
      }

      ws.fireballTimer = lvSpec.cooldown / player.attackSpeedMult;

      var baseAngle = Math.atan2(target.y - player.y, target.x - player.x);
      var projCount = lvSpec.projectileCount;
      var spread = fireCfg.spreadRad;
      var maxCap = Game.CONFIG.POOL.PROJECTILE_INITIAL_CAPACITY;
      var visualRadius = fireCfg.baseProjectileRadius * fireCfg.visualScale;

      for (var i = 0; i < projCount; i++) {
        if (projectilePool.activeCount >= maxCap) {
          break;
        }
        var offsetIdx = i - (projCount - 1) * 0.5;
        var ang = baseAngle + offsetIdx * spread;
        var cosA = Math.cos(ang);
        var sinA = Math.sin(ang);

        var proj = projectilePool.acquire();
        proj.kind = 'fireball';
        proj.x = player.x + cosA * fireCfg.spawnOffset;
        proj.y = player.y + sinA * fireCfg.spawnOffset;
        proj.vx = cosA * lvSpec.speed;
        proj.vy = sinA * lvSpec.speed;
        proj.radius = visualRadius;
        proj.damage = scaledDamage;
        proj.explosionRadius = lvSpec.explosionRadius;
        proj.maxLife = fireCfg.maxTravelTime;
        proj.life = 0;
        proj.trailTimer = 0;
        proj.level = lv;
        proj.isMax = false;
      }
      if (Game.Audio && Game.Audio.playSkillFireball) {
        Game.Audio.playSkillFireball('cast');
      }
      return;
    }

    // Lv.3 ~ Lv.5（质变）：高空天降熔岩陨石（Lv.3: 1颗 -> Lv.4: 3颗连砸 -> Lv.5: 5颗流星雨）砸向敌群中心
    var meteorCount = lvSpec.meteorCount || 1;
    var picked = pickClusterTargets(player.x, player.y, lvSpec.searchRange, meteorCount);
    if (picked <= 0) {
      ws.fireballTimer = 0.12;
      return;
    }

    ws.fireballTimer = lvSpec.cooldown / player.attackSpeedMult;
    var maxMeteorCap = Game.CONFIG.POOL.METEOR_INITIAL_CAPACITY;
    var stagger = fireCfg.meteorStagger || 0.14;
    var fallDur = fireCfg.meteorFallDuration || 0.34;
    var burnDot = lvSpec.burnDamage * atkMult;

    for (var mIdx = 0; mIdx < picked; mIdx++) {
      if (meteorPool.activeCount >= maxMeteorCap) {
        break;
      }
      var m = meteorPool.acquire();
      var tx = clusterTargetX[mIdx];
      var ty = clusterTargetY[mIdx];
      m.delay = mIdx * stagger;
      m.timer = 0;
      m.duration = fallDur;
      m.targetX = tx;
      m.targetY = ty;
      m.startX = tx + fireCfg.meteorSpawnOffsetX + (Math.random() - 0.5) * 36;
      m.startY = ty + fireCfg.meteorSpawnOffsetY - Math.random() * 48;
      m.x = m.startX;
      m.y = m.startY;
      m.size = lvSpec.meteorSize || 86;
      m.damage = scaledDamage;
      m.explosionRadius = lvSpec.explosionRadius;
      m.zoneDuration = lvSpec.zoneDuration;
      m.burnDuration = lvSpec.burnDuration;
      m.burnDamage = burnDot;
      m.level = lv;
      m.trailTimer = 0;
    }
  }

  function impactMeteor(m, state) {
    var cfg = Game.CONFIG;
    var wCfg = cfg.WEAPONS;
    var fireCfg = wCfg.fireball;
    var shakeCfg = cfg.CAMERA.SHAKE;
    var isMax = m.level >= wCfg.MAX_LEVEL;
    var aoeHitRadius = m.explosionRadius * wCfg.HITBOX_SCALE;

    // 1. 落地瞬间引爆震屏 + 能量爆环 + 20 颗发光火星溅射
    triggerScreenShake(
      state,
      isMax ? shakeCfg.METEOR_IMPACT_INTENSITY * 1.15 : shakeCfg.METEOR_IMPACT_INTENSITY,
      shakeCfg.METEOR_IMPACT_DURATION
    );
    spawnGroundEffect('fireBlast', m.targetX, m.targetY, m.explosionRadius, fireCfg.maxBlastDuration, true);
    if (Game.Audio && Game.Audio.playSkillFireball) {
      Game.Audio.playSkillFireball('meteor');
    }
    if (!(isMax && isDotSecondaryParticleSuppressed())) {
      spawnEmberBurst(m.targetX, m.targetY, fireCfg.maxExplosionSparkMax, fireCfg.maxSparkColor, 140, 395, 2.8, 5.2);
    }

    // 2. 地面生成熔岩焦黑凹坑（vfx_lava_crater）+ 翻滚烈焰火海（vfx_fire_blaze），走 GroundZonePool 上限 28
    if (groundZonePool) {
      var zone = groundZonePool.acquire('fire', m.targetX, m.targetY, m.explosionRadius * 0.96, m.zoneDuration);
      zone.fadeOutDuration = fireCfg.zoneFadeOutDuration;
      zone.level = m.level;
      zone.isMax = isMax;
      zone.dotDamage = m.burnDamage;
      zone.dotInterval = fireCfg.burnDotInterval;
      zone.statusDuration = m.burnDuration;
      zone.rot = (Math.random() - 0.5) * 0.32;
      zone.seed = Math.random() * 1000;
    }

    // 3. 范围爆发伤害 + 强力击退 + 施加 3~5 秒灼伤状态
    var hits = enemyGrid.queryRadius(m.targetX, m.targetY, aoeHitRadius, aoeQueryBuf);
    var kb = fireCfg.knockbackSpeed * 1.18;
    for (var i = 0; i < hits.length; i++) {
      var e = hits[i];
      if (!e.active) {
        continue;
      }
      var dx = e.x - m.targetX;
      var dy = e.y - m.targetY;
      var dist = Math.hypot(dx, dy);
      var outX = dist > 0.001 ? dx / dist : Math.cos(e.id * GOLDEN_ANGLE);
      var outY = dist > 0.001 ? dy / dist : Math.sin(e.id * GOLDEN_ANGLE);

      applyBurn(e, m.burnDuration, m.burnDamage);
      damageEnemy(e, m.damage, outX, outY, kb, fireCfg.maxSparkColor, state);
    }
  }

  function updateMeteors(dt, state) {
    if (!meteorPool || meteorPool.activeCount === 0) {
      return;
    }
    var fireCfg = Game.CONFIG.WEAPONS.fireball;
    var trailGap = fireCfg.meteorTrailSpawnInterval || 0.018;
    var items = meteorPool.items;

    for (var i = meteorPool.activeCount - 1; i >= 0; i--) {
      var m = items[i];
      if (m.delay > 0) {
        m.delay -= dt;
        if (m.delay > 0) {
          continue;
        }
      }

      m.timer += dt;
      var t = m.duration > 0 ? m.timer / m.duration : 1;
      if (t >= 1) {
        m.x = m.targetX;
        m.y = m.targetY;
        impactMeteor(m, state);
        meteorPool.release(m);
        continue;
      }

      // 加速俯冲（二次加速曲线，呈现沉重极速砸落感）
      var ease = t * t * 0.65 + t * 0.35;
      m.x = m.startX + (m.targetX - m.startX) * ease;
      m.y = m.startY + (m.targetY - m.startY) * ease;

      // 沿途喷洒高亮火星粒子与斜向火尾（高密度保护下关闭满级次级火星）
      m.trailTimer += dt;
      if (m.trailTimer >= trailGap) {
        m.trailTimer = 0;
        if (!(m.level >= Game.CONFIG.WEAPONS.MAX_LEVEL && isDotSecondaryParticleSuppressed())) {
          spawnEmberBurst(m.x + 12, m.y - 14, 2, fireCfg.maxSparkColor, 35, 130, 2.2, 4.0);
        }
      }
    }
  }

  function explodeFireball(proj, state) {
    var cfg = Game.CONFIG;
    var wCfg = cfg.WEAPONS;
    var fireCfg = wCfg.fireball;
    var fxCfg = cfg.EFFECTS;
    var isMax = !!proj.isMax;
    var aoeHitRadius = proj.explosionRadius * wCfg.HITBOX_SCALE;

    spawnGroundEffect(
      'fireBlast',
      proj.x,
      proj.y,
      proj.explosionRadius,
      isMax ? fireCfg.maxBlastDuration : fireCfg.blastDuration,
      isMax
    );
    if (Game.Audio && Game.Audio.playSkillFireball) {
      Game.Audio.playSkillFireball('explode');
    }

    // Lv.2：爆炸在地面留小幅微弱焦印，自然衔接 Lv.3 熔岩焦坑
    if (proj.level === 2) {
      spawnGroundEffect('lv2Scorch', proj.x, proj.y, proj.explosionRadius * 0.56, fireCfg.lv2ScorchDuration, false);
    }

    spawnEmberBurst(proj.x, proj.y, fxCfg.EXPLOSION_SPARK_COUNT, fireCfg.sparkColor, 100, 250, 2.2, 3.8);

    var aoeHits = enemyGrid.queryRadius(proj.x, proj.y, aoeHitRadius, aoeQueryBuf);
    var len = aoeHits.length;
    var kb = fireCfg.knockbackSpeed;
    var sparkCol = fireCfg.sparkColor;

    for (var i = 0; i < len; i++) {
      var e = aoeHits[i];
      if (!e.active) {
        continue;
      }
      var dx = e.x - proj.x;
      var dy = e.y - proj.y;
      var dist = Math.hypot(dx, dy);
      var outX = dist > 0.001 ? dx / dist : Math.cos(e.id * GOLDEN_ANGLE);
      var outY = dist > 0.001 ? dy / dist : Math.sin(e.id * GOLDEN_ANGLE);

      damageEnemy(e, proj.damage, outX, outY, kb, sparkCol, state);
    }
  }

  function applyVulnerability(enemy, duration, mult) {
    if (!enemy || !enemy.active || duration <= 0 || mult <= 1) return;
    if (duration > enemy.vulnTimer) enemy.vulnTimer = duration;
    if (mult > enemy.vulnMult) enemy.vulnMult = mult;
  }

  function applyLotusPoison(enemy, duration, dotDamage, slowFactor, vulnMult) {
    if (!enemy || !enemy.active) return;
    if (duration > enemy.lotusPoisonTimer) enemy.lotusPoisonTimer = duration;
    if (dotDamage > enemy.lotusPoisonDamage) enemy.lotusPoisonDamage = dotDamage;
    if (enemy.lotusPoisonTickTimer <= 0) {
      enemy.lotusPoisonTickTimer = (Game.CONFIG.WEAPONS.jadeLotus && Game.CONFIG.WEAPONS.jadeLotus.dotInterval) || 0.40;
    }
    if (slowFactor > 0 && slowFactor < 1) {
      if (duration > enemy.slowTimer) enemy.slowTimer = duration;
      if (slowFactor < enemy.slowFactor) enemy.slowFactor = slowFactor;
    }
    applyVulnerability(enemy, duration, vulnMult);
  }

  function updateGoldChakram(dt, state) {
    var lv = (state.weapons && state.weapons.goldChakram) || 0;
    if (lv <= 0) return;
    var wCfg = Game.CONFIG.WEAPONS;
    var chCfg = wCfg.goldChakram;
    if (!chCfg) return;
    var spec = chCfg.levels[Math.min(lv, wCfg.MAX_LEVEL) - 1];
    state.weaponState.chakramTimer = (state.weaponState.chakramTimer || 0) - dt * state.player.attackSpeedMult;
    if (state.weaponState.chakramTimer > 0) return;
    state.weaponState.chakramTimer = spec.cooldown;

    var player = state.player;
    var hits = enemyGrid.queryRadius(player.x, player.y, spec.searchRange, weaponQueryBuf);
    var best = null;
    var bestScore = -1e9;
    for (var i = 0; i < hits.length; i++) {
      var e = hits[i];
      if (!e.active) continue;
      var d = Math.hypot(e.x - player.x, e.y - player.y);
      var sc = (e.type === 'boss' ? 400 : (e.isElite ? 220 : 0)) - d;
      if (sc > bestScore) { bestScore = sc; best = e; }
    }
    var baseAng = best ? Math.atan2(best.y - player.y, best.x - player.x) : (player.aimAngle || 0);
    var synMult = (state.synergies && state.synergies.bladeChakram && Game.CONFIG.SYNERGIES.bladeChakram.bonusDamageMult) || 1;
    var atkMult = getPlayerAtkMult(state);
    var dmg = Math.round(spec.damage * atkMult * synMult);
    var count = spec.count || 1;
    var isMax = lv >= wCfg.MAX_LEVEL;

    for (var k = 0; k < count; k++) {
      var offset = (k - (count - 1) * 0.5) * (spec.spreadRad || 0.30);
      var ang = baseAng + offset;
      var p = projectilePool.acquire();
      p.kind = 'chakram';
      p.x = player.x + Math.cos(ang) * 20;
      p.y = player.y + Math.sin(ang) * 20;
      p.vx = Math.cos(ang) * spec.speed;
      p.vy = Math.sin(ang) * spec.speed;
      p.radius = spec.radius;
      p.damage = dmg;
      p.life = 0;
      p.maxLife = spec.outTime + spec.hoverTime + 1.35;
      p.phase = 0;
      p.outTime = spec.outTime;
      p.hoverTime = spec.hoverTime;
      p.speed = spec.speed;
      p.hitInterval = spec.hitInterval;
      p.spinAngle = ang;
      p.level = lv;
      p.isMax = isMax;
    }
    if (Game.Audio && Game.Audio.playSkillChakram) {
      Game.Audio.playSkillChakram(isMax);
    }
  }

  function updateStarTalisman(dt, state) {
    var lv = (state.weapons && state.weapons.starTalisman) || 0;
    if (lv <= 0) return;
    var wCfg = Game.CONFIG.WEAPONS;
    var tCfg = wCfg.starTalisman;
    if (!tCfg) return;
    var spec = tCfg.levels[Math.min(lv, wCfg.MAX_LEVEL) - 1];
    state.weaponState.talismanTimer = (state.weaponState.talismanTimer || 0) - dt * state.player.attackSpeedMult;
    if (state.weaponState.talismanTimer > 0) return;

    var player = state.player;
    var near = enemyGrid.queryRadius(player.x, player.y, spec.searchRange, weaponQueryBuf);
    if (!near || near.length === 0) {
      state.weaponState.talismanTimer = 0.2;
      return;
    }
    state.weaponState.talismanTimer = spec.cooldown;

    var synCfg = Game.CONFIG.SYNERGIES && Game.CONFIG.SYNERGIES.starLotus;
    var hasSyn = !!(state.synergies && state.synergies.starLotus && synCfg);
    var synMult = hasSyn ? (synCfg.bonusDamageMult || 1.22) : 1;
    var atkMult = getPlayerAtkMult(state);
    var dmg = Math.round(spec.damage * atkMult * synMult);
    var vulnM = spec.vulnMult > 1 ? (spec.vulnMult + (hasSyn ? (synCfg.extraVulnBonus || 0.08) : 0)) : 1;
    var count = spec.count || 3;
    var isMax = lv >= wCfg.MAX_LEVEL;

    // 挑选高优目标（优先 Boss / 精英 / 近期冲锋怪）轮询分配
    var prioTarget = null;
    for (var pi = 0; pi < near.length; pi++) {
      var pe = near[pi];
      if (!pe.active) continue;
      if (pe.type === 'boss') { prioTarget = pe; break; }
      if (pe.isElite && !prioTarget) prioTarget = pe;
    }

    for (var k = 0; k < count; k++) {
      var tgt = (prioTarget && (k % 2 === 0)) ? prioTarget : near[k % near.length];
      if (!tgt || !tgt.active) tgt = near[0];
      var launchAng = (TWO_PI * k) / count + (state.elapsedTime || 0) * 1.3;
      var p = projectilePool.acquire();
      p.kind = 'talisman';
      p.x = player.x + Math.cos(launchAng) * 24;
      p.y = player.y + Math.sin(launchAng) * 24;
      p.vx = Math.cos(launchAng) * spec.speed;
      p.vy = Math.sin(launchAng) * spec.speed;
      p.radius = spec.radius;
      p.damage = dmg;
      p.explosionRadius = spec.burstRadius;
      p.speed = spec.speed;
      p.turnRate = spec.turnRate;
      p.targetId = tgt ? tgt.id : 0;
      p.vulnDuration = spec.vulnDuration || 0;
      p.vulnMult = vulnM;
      p.life = 0;
      p.maxLife = 2.0;
      p.level = lv;
      p.isMax = isMax;
    }
    if (Game.Audio && Game.Audio.playSkillTalisman) {
      Game.Audio.playSkillTalisman('cast');
    }
  }

  function updateJadeLotus(dt, state) {
    var lv = (state.weapons && state.weapons.jadeLotus) || 0;
    if (lv <= 0 || !groundZonePool) return;
    var wCfg = Game.CONFIG.WEAPONS;
    var lCfg = wCfg.jadeLotus;
    if (!lCfg) return;
    var spec = lCfg.levels[Math.min(lv, wCfg.MAX_LEVEL) - 1];
    state.weaponState.lotusTimer = (state.weaponState.lotusTimer || 0) - dt * state.player.attackSpeedMult;
    if (state.weaponState.lotusTimer > 0) return;

    var player = state.player;
    var near = enemyGrid.queryRadius(player.x, player.y, spec.searchRange, weaponQueryBuf);
    if (!near || near.length === 0) {
      state.weaponState.lotusTimer = 0.25;
      return;
    }
    state.weaponState.lotusTimer = spec.cooldown;

    var synCfg = Game.CONFIG.SYNERGIES && Game.CONFIG.SYNERGIES.starLotus;
    var hasSyn = !!(state.synergies && state.synergies.starLotus && synCfg);
    var synMult = hasSyn ? (synCfg.bonusDamageMult || 1.22) : 1;
    var atkMult = getPlayerAtkMult(state);
    var dotDmg = Math.round(spec.dotDamage * atkMult * synMult);
    var bloomDmg = Math.round(spec.bloomDamage * atkMult * synMult);
    var vulnM = spec.vulnMult + (hasSyn ? (synCfg.extraVulnBonus || 0.08) : 0);
    var zCount = spec.zoneCount || 1;
    var isMax = lv >= wCfg.MAX_LEVEL;

    for (var zi = 0; zi < zCount; zi++) {
      var pick = near[(zi * 5) % near.length];
      var tx = pick ? pick.x : (player.x + (Math.random() - 0.5) * 160);
      var ty = pick ? pick.y : (player.y + (Math.random() - 0.5) * 160);
      var z = groundZonePool.acquire('lotus', tx, ty, spec.radius, spec.zoneDuration);
      z.level = lv;
      z.isMax = isMax;
      z.dotDamage = dotDmg;
      z.bloomDamage = bloomDmg;
      z.statusDuration = spec.statusDuration;
      z.slowFactor = spec.slowFactor;
      z.vulnMult = vulnM;
      z.fadeOutDuration = lCfg.zoneFadeOutDuration || 0.42;
      z.rot = Math.random() * TWO_PI;
      z.seed = Math.random() * 100;
      spawnGroundEffect('lotusBlast', tx, ty, spec.radius * 0.72, 0.34, isMax);
    }
    if (Game.Audio && Game.Audio.playSkillLotus) {
      Game.Audio.playSkillLotus('cast');
    }
  }

  function updateProjectiles(dt, state) {
    var wCfg = Game.CONFIG.WEAPONS;
    var fireCfg = wCfg.fireball;
    var chCfg = wCfg.goldChakram;
    var talCfg = wCfg.starTalisman;
    var hitboxScale = wCfg.HITBOX_SCALE;
    var player = state.player;
    var items = projectilePool.items;

    for (var i = projectilePool.activeCount - 1; i >= 0; i--) {
      var p = items[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        projectilePool.release(p);
        continue;
      }

      if (p.kind === 'chakram') {
        p.spinAngle += dt * (p.isMax ? 22 : 16);
        if (p.phase === 0) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.life >= p.outTime) {
            p.phase = 1;
            p.vx *= 0.14;
            p.vy *= 0.14;
          }
        } else if (p.phase === 1) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.life >= p.outTime + p.hoverTime) {
            p.phase = 2;
          }
        } else {
          var rx = player.x - p.x;
          var ry = player.y - p.y;
          var rDist = Math.hypot(rx, ry);
          if (rDist <= 28) {
            projectilePool.release(p);
            continue;
          }
          var retSpd = p.speed * 1.18;
          p.vx = (rx / rDist) * retSpd;
          p.vy = (ry / rDist) * retSpd;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }

        var cHits = enemyGrid.queryRadius(p.x, p.y, p.radius * hitboxScale, weaponQueryBuf);
        var chCrit = (state.synergies && state.synergies.bladeChakram && Game.CONFIG.SYNERGIES.bladeChakram.critBonusChance) || 0;
        for (var ch = 0; ch < cHits.length; ch++) {
          var ce = cHits[ch];
          if (!ce.active || ce.chakramHitTimer > 0) continue;
          ce.chakramHitTimer = p.hitInterval || 0.2;
          var cLen = Math.hypot(p.vx, p.vy) || 1;
          damageEnemy(ce, p.damage, p.vx / cLen, p.vy / cLen, chCfg ? chCfg.knockbackSpeed : 95, chCfg ? chCfg.sparkColor : '#FFE678', state, 'normal', chCrit);
        }
        continue;
      }

      if (p.kind === 'talisman') {
        var lockTarget = null;
        var tScan = enemyGrid.queryRadius(p.x, p.y, 480, weaponQueryBuf);
        var bestDistSq = 1e12;
        for (var ts = 0; ts < tScan.length; ts++) {
          var te = tScan[ts];
          if (!te.active) continue;
          if (p.targetId && te.id === p.targetId) { lockTarget = te; break; }
          var tdx = te.x - p.x;
          var tdy = te.y - p.y;
          var tdSq = tdx * tdx + tdy * tdy;
          if (te.type === 'boss') tdSq *= 0.4;
          else if (te.isElite) tdSq *= 0.65;
          if (tdSq < bestDistSq) { bestDistSq = tdSq; lockTarget = te; }
        }
        if (lockTarget) {
          p.targetId = lockTarget.id;
          var curAng = Math.atan2(p.vy, p.vx);
          var desAng = Math.atan2(lockTarget.y - p.y, lockTarget.x - p.x);
          var diffA = normalizeAngleDelta(desAng - curAng);
          var maxTurn = (p.turnRate || 10) * dt;
          if (diffA > maxTurn) diffA = maxTurn;
          if (diffA < -maxTurn) diffA = -maxTurn;
          var newAng = curAng + diffA;
          p.vx = Math.cos(newAng) * p.speed;
          p.vy = Math.sin(newAng) * p.speed;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        var tHits = enemyGrid.queryRadius(p.x, p.y, p.radius * hitboxScale + 4, weaponQueryBuf);
        var tHitOne = null;
        for (var th = 0; th < tHits.length; th++) {
          if (tHits[th].active) { tHitOne = tHits[th]; break; }
        }
        if (tHitOne) {
          var burstR = (p.explosionRadius || 40) * hitboxScale;
          var bHits = enemyGrid.queryRadius(p.x, p.y, burstR, aoeQueryBuf);
          for (var bi = 0; bi < bHits.length; bi++) {
            var be = bHits[bi];
            if (!be.active) continue;
            if (p.vulnDuration > 0 && p.vulnMult > 1) {
              applyVulnerability(be, p.vulnDuration, p.vulnMult);
            }
            var bDmg = be === tHitOne ? p.damage : Math.round(p.damage * 0.62);
            damageEnemy(be, bDmg, 0, 0, talCfg ? talCfg.knockbackSpeed : 72, talCfg ? talCfg.sparkColor : '#E2B8FF', state);
          }
          spawnSparkBurst(p.x, p.y, p.isMax ? 5 : 3, talCfg ? talCfg.sparkColor : '#E2B8FF', 65, 165);
          if (Game.Audio && Game.Audio.playSkillTalisman) {
            Game.Audio.playSkillTalisman('hit');
          }
          projectilePool.release(p);
        }
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      p.trailTimer += dt;
      var trailGap = p.isMax ? fireCfg.maxTrailSpawnInterval : fireCfg.trailSpawnInterval;
      if (p.trailTimer >= trailGap) {
        p.trailTimer = 0;
        spawnEmberBurst(p.x, p.y, 1, fireCfg.sparkColor, 22, 68, 1.6, 2.6);
      }

      var hits = enemyGrid.queryRadius(p.x, p.y, p.radius * hitboxScale, weaponQueryBuf);
      var hitEnemy = false;
      for (var h = 0; h < hits.length; h++) {
        if (hits[h].active) {
          hitEnemy = true;
          break;
        }
      }

      if (hitEnemy) {
        explodeFireball(p, state);
        projectilePool.release(p);
      }
    }
  }

  // ---- 持久地面区域池更新（冰霜冻伤阵地 / 熔岩火海 / 感电雷纹电网） ----

  function updateGroundZones(dt, state) {
    if (!groundZonePool || groundZonePool.activeCount === 0) {
      return;
    }
    var wCfg = Game.CONFIG.WEAPONS;
    var frostCfg = wCfg.frostNova;
    var lightCfg = wCfg.chainLightning;
    var items = groundZonePool.items;

    for (var i = groundZonePool.activeCount - 1; i >= 0; i--) {
      var z = items[i];
      z.timer += dt;
      if (z.timer >= z.duration) {
        if (z.kind === 'lotus' && z.bloomDamage > 0) {
          var lotusCfg = wCfg.jadeLotus || {};
          spawnGroundEffect('lotusBlast', z.x, z.y, z.radius * 1.12, 0.42, !!z.isMax);
          spawnSparkBurst(z.x, z.y, z.isMax ? 10 : 6, lotusCfg.sparkColor || '#6EFFC4', 90, 220);
          if (Game.Audio && Game.Audio.playSkillLotus) {
            Game.Audio.playSkillLotus('bloom');
          }
          var bloomHits = enemyGrid.queryRadius(z.x, z.y, z.radius * (wCfg.HITBOX_SCALE || 1.18), aoeQueryBuf);
          for (var bl = 0; bl < bloomHits.length; bl++) {
            var ble = bloomHits[bl];
            if (!ble.active) continue;
            damageEnemy(ble, z.bloomDamage, 0, 0, lotusCfg.knockbackSpeed || 130, lotusCfg.sparkColor || '#6EFFC4', state);
          }
        }
        groundZonePool.release(z);
        continue;
      }

      if (z.kind === 'frost') {
        z.rot += dt * frostCfg.zoneRotSpeed;
      } else if (z.kind === 'electric') {
        z.rot += dt * lightCfg.zoneRotSpeed;
      } else if (z.kind === 'lotus') {
        z.rot += dt * ((wCfg.jadeLotus && wCfg.jadeLotus.zoneRotSpeed) || 0.95);
      }

      // 空间哈希网格查询踏入区域的敌人并刷新对应异常状态（零 GC）
      var hits = enemyGrid.queryRadius(z.x, z.y, z.radius, aoeQueryBuf);
      var len = hits.length;
      if (z.kind === 'frost') {
        var fZoneTrim = z.isMax ? (frostCfg.maxNormalMobDamageMult || 1) : 1;
        for (var f = 0; f < len; f++) {
          var fe = hits[f];
          var fDmg = fe.type !== 'boss' ? z.dotDamage * fZoneTrim : z.dotDamage;
          applyFrostbite(fe, z.statusDuration, fDmg, z.slowFactor, z.isMax);
        }
      } else if (z.kind === 'fire') {
        for (var fi = 0; fi < len; fi++) {
          applyBurn(hits[fi], z.statusDuration, z.dotDamage);
        }
      } else if (z.kind === 'electric') {
        var eZoneTrim = z.isMax ? (lightCfg.maxNormalMobDamageMult || 1) : 1;
        for (var ei = 0; ei < len; ei++) {
          var ee = hits[ei];
          var eDmg = ee.type !== 'boss' ? z.dotDamage * eZoneTrim : z.dotDamage;
          applyShock(ee, z.statusDuration, eDmg);
        }
      } else if (z.kind === 'lotus') {
        for (var li = 0; li < len; li++) {
          applyLotusPoison(hits[li], z.statusDuration || 2.6, z.dotDamage || 14, z.slowFactor || 0.7, z.vulnMult || 1.12);
        }
      }
    }
  }

  // ---- 敌人持续异常状态结算（倒序安全遍历，支持 DoT 击杀回收） ----

  function updateEnemyStatusEffects(dt, state) {
    if (!enemyPool || enemyPool.activeCount === 0) {
      return;
    }
    var cfg = Game.CONFIG;
    var frostCfg = cfg.WEAPONS.frostNova;
    var fireCfg = cfg.WEAPONS.fireball;
    var lightCfg = cfg.WEAPONS.chainLightning;
    var maxPtCap = getEffectiveParticleCap();
    var suppressDotParticles = isDotSecondaryParticleSuppressed();
    var items = enemyPool.items;

    for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
      var e = items[i];
      if (!e.active) {
        continue;
      }

      // 1. 冻伤状态：-50% 减速 + 每 0.5s 持续冻伤扣血（DoT 不每帧弹字，Boss 享 25% 抗性）+ 移动时脚底碎冰拖尾
      if (e.frostbiteTimer > 0) {
        e.frostbiteTimer -= dt;
        e.frostTrailTimer -= dt;
        if (!suppressDotParticles && e.frostTrailTimer <= 0 && particlePool.activeCount < maxPtCap) {
          e.frostTrailTimer = frostCfg.frostTrailInterval;
          if (!shouldSkipDecorParticle() && Math.hypot(e.vx, e.vy) > 12) {
            var fp = particlePool.acquire();
            fp.x = e.x + (Math.random() - 0.5) * e.radius;
            fp.y = e.y + e.radius * 0.55;
            fp.vx = (Math.random() - 0.5) * 28;
            fp.vy = (Math.random() - 0.5) * 24;
            fp.radius = 2.2 + Math.random() * 1.4;
            fp.life = 0;
            fp.maxLife = 0.24;
            fp.color = frostCfg.shardColor;
            fp.shape = 'diamond';
            fp.rot = Math.random() * TWO_PI;
            fp.spin = 4.0;
          }
        }
        e.frostbiteTickTimer -= dt;
        if (e.frostbiteTickTimer <= 0) {
          e.frostbiteTickTimer += frostCfg.frostDotInterval;
          var diedFrost = damageEnemy(e, e.frostbiteDamage, 0, 0, 0, frostCfg.sparkColor, state, 'dot');
          if (diedFrost || !e.active) {
            continue;
          }
        }
        if (e.frostbiteTimer <= 0) {
          e.frostbiteTimer = 0;
          e.frostbiteDamage = 0;
        }
      }

      // 2. 灼伤状态：高频灼烧扣血（DoT 不每帧弹字，Boss 享 25% 抗性）+ 身上持续冒小火苗
      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.burnFlameTimer -= dt;
        if (!suppressDotParticles && e.burnFlameTimer <= 0 && particlePool.activeCount < maxPtCap) {
          e.burnFlameTimer = fireCfg.burnFlameInterval;
          if (!shouldSkipDecorParticle()) {
            var bp = particlePool.acquire();
            bp.x = e.x + (Math.random() - 0.5) * (e.radius * 1.1);
            bp.y = e.y - e.radius * 0.2 + (Math.random() - 0.5) * 6;
            bp.vx = (Math.random() - 0.5) * 26;
            bp.vy = -52 - Math.random() * 44;
            bp.radius = 2.4 + Math.random() * 1.6;
            bp.life = 0;
            bp.maxLife = 0.22 + Math.random() * 0.12;
            bp.color = Math.random() < 0.4 ? '#FFE472' : fireCfg.burnFlameColor;
            bp.shape = 'ember';
            bp.rot = -Math.PI * 0.5;
            bp.spin = 0;
          }
        }
        e.burnTickTimer -= dt;
        if (e.burnTickTimer <= 0) {
          e.burnTickTimer += fireCfg.burnDotInterval;
          var diedBurn = damageEnemy(e, e.burnDamage, 0, 0, 0, fireCfg.maxSparkColor, state, 'dot');
          if (diedBurn || !e.active) {
            continue;
          }
        }
        if (e.burnTimer <= 0) {
          e.burnTimer = 0;
          e.burnDamage = 0;
        }
      }

      // 3. 感电状态：持续雷击扣血（DoT 不每帧弹字，Boss 享 25% 抗性）+ 身上跳动青紫电弧
      if (e.shockTimer > 0) {
        e.shockTimer -= dt;
        e.shockArcPhase += dt * 26;
        e.shockTickTimer -= dt;
        if (e.shockTickTimer <= 0) {
          e.shockTickTimer += lightCfg.shockDotInterval;
          if (!suppressDotParticles && particlePool.activeCount < maxPtCap && !shouldSkipDecorParticle()) {
            var spPt = particlePool.acquire();
            var sa = Math.random() * TWO_PI;
            spPt.x = e.x + Math.cos(sa) * e.radius * 0.7;
            spPt.y = e.y + Math.sin(sa) * e.radius * 0.7;
            spPt.vx = Math.cos(sa) * 95;
            spPt.vy = Math.sin(sa) * 95;
            spPt.radius = 2.4;
            spPt.life = 0;
            spPt.maxLife = 0.15;
            spPt.color = lightCfg.shockArcColor;
            spPt.shape = 'circle';
          }
          var diedShock = damageEnemy(e, e.shockDamage, 0, 0, 0, lightCfg.shockArcColor, state, 'dot');
          if (diedShock || !e.active) {
            continue;
          }
        }
        if (e.shockTimer <= 0) {
          e.shockTimer = 0;
          e.shockDamage = 0;
        }
      }

      // 4. 斩月轮受击间隔 & 易伤计时 & 青莲蚀骨毒伤
      if (e.chakramHitTimer > 0) {
        e.chakramHitTimer -= dt;
        if (e.chakramHitTimer < 0) e.chakramHitTimer = 0;
      }
      if (e.vulnTimer > 0) {
        e.vulnTimer -= dt;
        if (e.vulnTimer <= 0) {
          e.vulnTimer = 0;
          e.vulnMult = 1.0;
        }
      }
      if (e.lotusPoisonTimer > 0) {
        e.lotusPoisonTimer -= dt;
        e.lotusPoisonTickTimer -= dt;
        if (e.lotusPoisonTickTimer <= 0) {
          var lDotInt = (cfg.WEAPONS.jadeLotus && cfg.WEAPONS.jadeLotus.dotInterval) || 0.40;
          e.lotusPoisonTickTimer += lDotInt;
          var diedLotus = damageEnemy(e, e.lotusPoisonDamage, 0, 0, 0, (cfg.WEAPONS.jadeLotus && cfg.WEAPONS.jadeLotus.sparkColor) || '#6EFFC4', state, 'dot');
          if (diedLotus || !e.active) {
            continue;
          }
        }
        if (e.lotusPoisonTimer <= 0) {
          e.lotusPoisonTimer = 0;
          e.lotusPoisonDamage = 0;
        }
      }
    }
  }

  function updateWeapons(dt, state) {
    updateOrbitSword(dt, state);
    updateChainLightning(dt, state);
    updateThunderStrikes(dt, state);
    updateFrostNova(dt, state);
    updateFireballLauncher(dt, state);
    updateGoldChakram(dt, state);
    updateStarTalisman(dt, state);
    updateJadeLotus(dt, state);
    updateProjectiles(dt, state);
    updateMeteors(dt, state);
  }

  // ---- 手动大招「哈气清波」（v1.4 龟派气功式可控扫射激光：0.12s 星芒聚光蓄力 + 2.0s 高速扫射激光 + 扇形残影幕） ----

  function normalizeAngleDelta(delta) {
    while (delta > Math.PI) delta -= TWO_PI;
    while (delta < -Math.PI) delta += TWO_PI;
    return delta;
  }

  function computeClearWaveScreenCoverage(radius) {
    var canvasCfg = Game.CONFIG && Game.CONFIG.CANVAS;
    var halfW = ((canvasCfg && canvasCfg.DESIGN_WIDTH) || 540) * 0.5;
    var halfH = ((canvasCfg && canvasCfg.DESIGN_HEIGHT) || 960) * 0.5;
    var rSq = radius * radius;
    var grid = 20;
    var inside = 0;
    var total = grid * grid;
    for (var gy = 0; gy < grid; gy++) {
      var ny = ((gy + 0.5) / grid) * halfH;
      for (var gx = 0; gx < grid; gx++) {
        var nx = ((gx + 0.5) / grid) * halfW;
        if (nx * nx + ny * ny <= rSq) {
          inside += 1;
        }
      }
    }
    return Math.round((inside / total) * 1000) / 10;
  }

  function triggerUltimate(state) {
    if (state.paused) {
      return false;
    }
    var ult = state.ultimate;
    if (ult.cooldownTimer > 0 || ult.phase === 'charge' || ult.phase === 'beam') {
      return false;
    }

    var cfg = Game.CONFIG;
    var ultCfg = cfg.ULTIMATE;
    var sa = cfg.PLAYER.SPRITE_ANIM;
    var shakeCfg = cfg.CAMERA.SHAKE;
    var player = state.player;
    var starBonuses = getStarMilestoneBonuses(state);
    var cdMult = 1 - Math.min(0.4, (starBonuses.ultCdPct || 0) / 100);

    ult.cooldownTimer = Math.round(ultCfg.COOLDOWN * cdMult * 10) / 10;

    // v2.20 大招近全屏清屏 AOE 模式（秒前期怪潮、Boss 限伤防秒、强击退+无敌保命 + 皮肤高清武器齐射与 Lv.15 战神特效音效变体）
    if (ultCfg.MODE === 'clear_wave') {
      var skinSpec = getEquippedSkinSpec(state);
      var skinId = (skinSpec && skinSpec.id) || 'default';
      var ultStyle = (skinSpec && skinSpec.ultStyle) || 'default';
      var ultName = (skinSpec && skinSpec.ultName) || ultCfg.NAME || '哈气清波';
      var heroStage = (state.evolution && state.evolution.stageIndex) || 0;
      var isLv15Ult = heroStage >= 3;
      var variantMap = ultCfg.SKIN_VARIANTS || {};
      var variantCfg = variantMap[ultStyle] || variantMap.default || {};
      var sparkColor = variantCfg.spark || ultCfg.PARTICLE_COLOR;

      ult.phase = 'idle';
      ult.timer = 0;
      ult.duration = 0;
      ult.historyCount = 0;

      // 释放附带短暂无敌保命 + 弹性回弹 + 轻震屏
      player.invulnTimer = Math.max(player.invulnTimer, ultCfg.CLEAR_INVULN_DURATION || 1.85);
      if (sa) {
        player.actionPopDuration = sa.ACTION_POP_DURATION;
        player.actionPopTimer = sa.ACTION_POP_DURATION;
      }
      triggerScreenShake(state, shakeCfg.ULTIMATE_INTENSITY * 0.85, 0.24);

      var clearR = ultCfg.CLEAR_RADIUS || 495;
      var baseDmg = (ultCfg.CLEAR_BASE_DAMAGE || 138) * (player.atkMult || 1);
      var eliteMult = ultCfg.CLEAR_ELITE_MULT !== undefined ? ultCfg.CLEAR_ELITE_MULT : 0.52;
      var bossMult = ultCfg.CLEAR_BOSS_MULT !== undefined ? ultCfg.CLEAR_BOSS_MULT : 0.42;
      var bossCapRatio = ultCfg.CLEAR_BOSS_MAX_HP_CAP_RATIO !== undefined ? ultCfg.CLEAR_BOSS_MAX_HP_CAP_RATIO : 0.055;
      var kbSpeed = ultCfg.CLEAR_KNOCKBACK_SPEED || 340;
      var kbPush = ultCfg.CLEAR_KNOCKBACK_PUSH_DIST || 54;
      var kbTankMult = ultCfg.CLEAR_KNOCKBACK_TANK_MULT !== undefined ? ultCfg.CLEAR_KNOCKBACK_TANK_MULT : 0.55;
      var kbBossMult = ultCfg.CLEAR_KNOCKBACK_BOSS_MULT !== undefined ? ultCfg.CLEAR_KNOCKBACK_BOSS_MULT : 0.14;

      var items = enemyPool.items;
      var targetsHit = 0;
      var normalHit = 0;
      var normalKilled = 0;
      var bossHit = false;
      var bossDamagePct = 0;
      var maxTexts = 8;
      var textShown = 0;

      for (var ci = enemyPool.activeCount - 1; ci >= 0; ci--) {
        var ce = items[ci];
        if (!ce || !ce.active) continue;
        var dx = ce.x - player.x;
        var dy = ce.y - player.y;
        var maxDist = clearR + ce.radius;
        var dSq = dx * dx + dy * dy;
        if (dSq > maxDist * maxDist) continue;

        targetsHit += 1;
        if (ce.type === 'charger') {
          ce.aiState = AI_STATE.CHASE;
          ce.aiTimer = 0;
          ce.telegraphProgress = 0;
        }

        var dist = dSq > 0.0001 ? Math.sqrt(dSq) : 0;
        var outX = dist > 0 ? dx / dist : Math.cos(ce.id * GOLDEN_ANGLE);
        var outY = dist > 0 ? dy / dist : Math.sin(ce.id * GOLDEN_ANGLE);
        var typeKbMult = ce.type === 'boss' ? kbBossMult : (ce.type === 'tank' ? kbTankMult : 1.0);
        ce.x += outX * kbPush * typeKbMult;
        ce.y += outY * kbPush * typeKbMult;

        var hitStyle = (ce.type === 'boss' || textShown < maxTexts) ? 'ultimate' : 'silent_text';
        if (hitStyle === 'ultimate') textShown += 1;

        if (ce.type === 'boss') {
          bossHit = true;
          var bossHpBefore = ce.hp;
          var bossRaw = baseDmg * bossMult;
          var bossCap = Math.max(1, Math.round((ce.maxHp || cfg.BOSS.MAX_HP) * bossCapRatio));
          var bossFinalDmg = bossRaw > bossCap ? bossCap : bossRaw;
          damageEnemy(ce, bossFinalDmg, outX, outY, kbSpeed * typeKbMult, sparkColor, state, hitStyle);
          var dealt = Math.max(0, bossHpBefore - (ce.active ? ce.hp : 0));
          bossDamagePct = Math.round((dealt / Math.max(1, ce.maxHp)) * 1000) / 10;
        } else {
          normalHit += 1;
          var mobDmg = ce.isElite ? (baseDmg * eliteMult) : baseDmg;
          damageEnemy(ce, mobDmg, outX, outY, kbSpeed * typeKbMult, sparkColor, state, hitStyle);
          if (!ce.active) {
            normalKilled += 1;
          }
        }
      }

      var lv15Cfg = ultCfg.LV15_ENHANCE || {};
      var waveDur = (isLv15Ult && lv15Cfg.WAVE_DURATION_LV15) ? lv15Cfg.WAVE_DURATION_LV15 : (ultCfg.WAVE_DURATION || 0.72);
      var burstCount = (isLv15Ult && lv15Cfg.BURST_PARTICLE_COUNT_LV15)
        ? lv15Cfg.BURST_PARTICLE_COUNT_LV15
        : (ultCfg.BURST_PARTICLE_COUNT || 26);

      spawnGroundEffect('ultimateWave', player.x, player.y, clearR, waveDur, isLv15Ult, ultStyle, skinId, heroStage);
      spawnSparkBurst(player.x, player.y, Math.min(36, burstCount), sparkColor, 170, 480);

      ult.lastClearMetrics = {
        style: ultStyle,
        skinId: skinId,
        ultName: ultName,
        heroStage: heroStage,
        weaponTier: heroStage >= 3 ? 2 : (heroStage === 2 ? 1 : 0),
        isLv15Enhanced: isLv15Ult,
        radius: clearR,
        screenCoveragePct: computeClearWaveScreenCoverage(clearR),
        targetsHit: targetsHit,
        normalHit: normalHit,
        normalKilled: normalKilled,
        normalClearRatioPct: normalHit > 0 ? Math.round((normalKilled / normalHit) * 1000) / 10 : 100,
        bossHit: bossHit,
        bossDamagePct: bossDamagePct,
        invulnDuration: ultCfg.CLEAR_INVULN_DURATION || 1.85
      };

      if (Game.Audio && Game.Audio.playUltimateClearWave) {
        Game.Audio.playUltimateClearWave(ultStyle, heroStage);
      } else if (Game.Audio) {
        Game.Audio.playUltimate();
      }
      return true;
    }

    ult.phase = 'charge';
    ult.timer = 0;
    ult.duration = ultCfg.CHARGE_DURATION;

    // v2.4 智能锁敌起手：优先锁定 Boss 或 420px 内最密怪群方向（彻底解决后撤逃跑时激光扫空痛点），发射后仍可拖动摇杆自由扫射
    var initAngle = player.aimAngle !== undefined
      ? player.aimAngle
      : (player.facingSign < 0 ? Math.PI : 0);
    var lockedAuto = false;
    if (ultCfg.SMART_AUTO_AIM_ON_CAST) {
      var activeBoss = state.boss && state.boss.active && state.boss.entity && state.boss.entity.active
        ? state.boss.entity
        : null;
      if (activeBoss) {
        initAngle = Math.atan2(activeBoss.y - player.y, activeBoss.x - player.x);
        lockedAuto = true;
      } else if (enemyGrid) {
        var searchR = ultCfg.SMART_AIM_SEARCH_RANGE || 420;
        var nearList = enemyGrid.queryRadius(player.x, player.y, searchR, aoeQueryBuf);
        if (nearList && nearList.length > 0) {
          for (var si = 0; si < 8; si++) {
            ultSectorCounts[si] = 0;
            ultSectorSumX[si] = 0;
            ultSectorSumY[si] = 0;
          }
          for (var ni = 0; ni < nearList.length; ni++) {
            var ne = nearList[ni];
            if (!ne || !ne.active) continue;
            var ndx = ne.x - player.x;
            var ndy = ne.y - player.y;
            var nang = Math.atan2(ndy, ndx);
            if (nang < 0) nang += TWO_PI;
            var bin = Math.floor((nang / TWO_PI) * 8) & 7;
            var wWeight = ne.isElite ? 3 : (ne.type === 'tank' ? 2 : 1);
            ultSectorCounts[bin] += wWeight;
            ultSectorSumX[bin] += ndx * wWeight;
            ultSectorSumY[bin] += ndy * wWeight;
          }
          var bestBin = -1;
          var bestCount = 0;
          for (var bi = 0; bi < 8; bi++) {
            if (ultSectorCounts[bi] > bestCount) {
              bestCount = ultSectorCounts[bi];
              bestBin = bi;
            }
          }
          if (bestBin >= 0 && bestCount > 0) {
            initAngle = Math.atan2(ultSectorSumY[bestBin], ultSectorSumX[bestBin]);
            lockedAuto = true;
          }
        }
      }
    }
    if (!lockedAuto && Game.Input && Game.Input.isMoving()) {
      var inDir = Game.Input.getDirection();
      initAngle = Math.atan2(inDir.y, inDir.x);
    }
    ult.angle = initAngle;
    ult.targetAngle = initAngle;
    ult.angularVel = 0;
    ult.tickTimer = 0;
    ult.sparkAccum = 0;
    ult.historyCount = 0;

    // 蓄力与扫射全程霸体保护 + 0.25s 弹性回弹
    player.invulnTimer = Math.max(player.invulnTimer, ultCfg.CHARGE_DURATION + ultCfg.BEAM_DURATION + 0.25);
    if (sa) {
      player.actionPopDuration = sa.ACTION_POP_DURATION;
      player.actionPopTimer = sa.ACTION_POP_DURATION;
    }

    if (Game.Audio && Game.Audio.playUltimateLaser) {
      Game.Audio.playUltimateLaser();
    } else if (Game.Audio) {
      Game.Audio.playUltimate();
    }
    return true;
  }

  function updateUltimateLaser(dt, state) {
    var ult = state.ultimate;
    if (!ult || ult.phase === 'idle') {
      return;
    }

    var cfg = Game.CONFIG;
    var ultCfg = cfg.ULTIMATE;
    var shakeCfg = cfg.CAMERA.SHAKE;
    var player = state.player;
    ult.timer += dt;

    if (ult.phase === 'charge') {
      // 0.12s 嘴前/胸前聚光星芒高速旋转收缩蓄力
      var diffC = normalizeAngleDelta(ult.targetAngle - ult.angle);
      var maxTurnC = ultCfg.TURN_SPEED * 1.3 * dt;
      if (Math.abs(diffC) <= maxTurnC) {
        ult.angle = ult.targetAngle;
      } else {
        ult.angle += (diffC > 0 ? 1 : -1) * maxTurnC;
      }

      if (ult.timer >= ult.duration) {
        ult.phase = 'beam';
        ult.timer = 0;
        ult.duration = ultCfg.BEAM_DURATION;
        ult.tickTimer = 0; // 发射首帧立即造成一次爆裂伤害
        ult.historyCount = 1;
        ult.historyAngles[0] = ult.angle;

        triggerScreenShake(state, shakeCfg.ULTIMATE_INTENSITY * 0.85, 0.26);
        spawnGroundEffect('ultimateWave', player.x, player.y, ultCfg.WAVE_MAX_RADIUS, ultCfg.WAVE_DURATION, true);
      }
      return;
    }

    // ---- 'beam' 阶段：2.0s 贯穿全屏高能光束可控高速扫射 ----
    if (ult.timer >= ult.duration) {
      ult.phase = 'idle';
      ult.timer = 0;
      ult.angularVel = 0;
      ult.historyCount = 0;
      return;
    }

    // 1. 平滑角速度追踪摇杆/WASD 目标方向；不碰操控则稳稳锁定原方向输出
    var prevAngle = ult.angle;
    var diff = normalizeAngleDelta(ult.targetAngle - ult.angle);
    var maxStep = ultCfg.TURN_SPEED * dt;
    if (Math.abs(diff) <= maxStep) {
      ult.angle = ult.targetAngle;
    } else {
      ult.angle += (diff > 0 ? 1 : -1) * maxStep;
    }
    var instantVel = dt > 0.0001 ? normalizeAngleDelta(ult.angle - prevAngle) / dt : 0;
    ult.angularVel += (instantVel - ult.angularVel) * Math.min(1, dt * 16);

    // 2. 记录最近 10 帧角度轨迹（零 GC 移位写入 Float32Array），用于绘制高速扫射扇形发光残影幕
    var maxHist = ultCfg.TRAIL_HISTORY_SIZE || 10;
    if (ult.historyCount < maxHist) {
      ult.historyCount += 1;
    }
    for (var h = ult.historyCount - 1; h > 0; h--) {
      ult.historyAngles[h] = ult.historyAngles[h - 1];
    }
    ult.historyAngles[0] = ult.angle;

    // 3. 持续微幅高频震屏 + 激光啸叫音调随甩动角速度实时调制
    triggerScreenShake(state, shakeCfg.LASER_HUM_INTENSITY, 0.08);
    if (Game.Audio && Game.Audio.modulateUltimateLaser) {
      Game.Audio.modulateUltimateLaser(Math.abs(ult.angularVel));
    }

    var cosA = Math.cos(ult.angle);
    var sinA = Math.sin(ult.angle);
    var originX = player.x + cosA * ultCfg.BEAM_ORIGIN_FORWARD;
    var originY = player.y + ultCfg.BEAM_ORIGIN_OFFSET_Y + sinA * ultCfg.BEAM_ORIGIN_FORWARD;
    var beamLen = ultCfg.BEAM_LENGTH;

    // 4. 沿光束扫过处向切线反方向疯狂甩出高亮火星粒子（受 140 粒子硬上限与低帧率保护约束）
    var sweepSign = ult.angularVel >= 0 ? -1 : 1;
    var tangX = -sinA * sweepSign;
    var tangY = cosA * sweepSign;
    var sparkRate = ultCfg.SWEEP_SPARK_RATE * (0.65 + Math.min(1.6, Math.abs(ult.angularVel) * 0.25));
    ult.sparkAccum += sparkRate * dt;
    var maxPtCap = getEffectiveParticleCap();
    while (ult.sparkAccum >= 1) {
      ult.sparkAccum -= 1;
      if (particlePool.activeCount >= maxPtCap) {
        ult.sparkAccum = 0;
        break;
      }
      if (shouldSkipDecorParticle()) {
        continue;
      }
      var pt = particlePool.acquire();
      var along = 28 + Math.random() * (beamLen * 0.72);
      var perpOff = (Math.random() - 0.5) * ultCfg.BEAM_MID_WIDTH * 0.9;
      pt.x = originX + cosA * along - sinA * perpOff;
      pt.y = originY + sinA * along + cosA * perpOff;
      var spd = 160 + Math.random() * 280;
      pt.vx = tangX * spd + cosA * (90 + Math.random() * 140) + (Math.random() - 0.5) * 80;
      pt.vy = tangY * spd + sinA * (90 + Math.random() * 140) + (Math.random() - 0.5) * 80;
      pt.radius = 2.6 + Math.random() * 2.8;
      pt.life = 0;
      pt.maxLife = 0.18 + Math.random() * 0.16;
      pt.color = Math.random() < 0.35 ? '#FFFFFF' : (Math.random() < 0.65 ? '#FFE066' : '#7BF5FF');
      pt.shape = 'ember';
      pt.rot = Math.atan2(pt.vy, pt.vx);
      pt.spin = 0;
    }

    // 5. 每 0.10s 对光束沿线所有怪物造成高额持续伤害与强力沿线/切线击退
    ult.tickTimer -= dt;
    if (ult.tickTimer > 0) {
      return;
    }
    ult.tickTimer = ultCfg.TICK_INTERVAL;

    var tickDamage = ultCfg.DAMAGE_PER_TICK * (player.atkMult || 1);
    var halfWidth = ultCfg.BEAM_HIT_HALF_WIDTH;
    var kbForce = ultCfg.KNOCKBACK_FORCE || 18;
    var kbTankMult = ultCfg.KNOCKBACK_TANK_MULT !== undefined ? ultCfg.KNOCKBACK_TANK_MULT : 0.50;
    var kbBossMult = ultCfg.KNOCKBACK_BOSS_MULT !== undefined ? ultCfg.KNOCKBACK_BOSS_MULT : 0.18;
    var kbSpeed = ultCfg.KNOCKBACK_SPEED || 165;
    var maxTexts = 6;
    var textShown = 0;
    var items = enemyPool.items;

    for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
      var e = items[i];
      if (!e.active) {
        continue;
      }
      var rx = e.x - originX;
      var ry = e.y - originY;
      var proj = rx * cosA + ry * sinA;
      if (proj < -e.radius || proj > beamLen + e.radius) {
        continue;
      }
      var perp = Math.abs(-rx * sinA + ry * cosA);
      if (perp > halfWidth + e.radius) {
        continue;
      }

      if (e.type === 'charger') {
        e.aiState = AI_STATE.CHASE;
        e.aiTimer = 0;
        e.telegraphProgress = 0;
      }

      // v1.6 沿激光方向施加轻微击退位移（小怪/冲锋怪 100%，坦克怪 50%，Boss 18% 防止被推出屏幕）
      var typeKbMult = e.type === 'boss' ? kbBossMult : (e.type === 'tank' ? kbTankMult : 1.0);
      var pushDist = kbForce * typeKbMult;
      e.x += cosA * pushDist;
      e.y += sinA * pushDist;

      var hitStyle = (e.type === 'boss' || textShown < maxTexts) ? 'ultimate' : 'silent_text';
      if (hitStyle === 'ultimate') {
        textShown += 1;
      }
      damageEnemy(e, tickDamage, cosA, sinA, kbSpeed * typeKbMult, ultCfg.PARTICLE_COLOR, state, hitStyle);
    }
  }

  // ---- 怪群 AI（含冲锋怪并发蓄力上限）、减速、击退、防重叠与主角受击结算 ----

  function clearNearbyBossProjectiles(cx, cy, radius) {
    if (!bossProjectilePool || bossProjectilePool.activeCount === 0 || radius <= 0) {
      return;
    }
    var rSq = radius * radius;
    var items = bossProjectilePool.items;
    for (var i = bossProjectilePool.activeCount - 1; i >= 0; i--) {
      var bp = items[i];
      var dx = bp.x - cx;
      var dy = bp.y - cy;
      if (dx * dx + dy * dy <= rSq) {
        bossProjectilePool.release(bp);
      }
    }
  }

  function resetHurtWindowLog() {
    for (var i = 0; i < HURT_WINDOW_SLOTS; i++) {
      playerHurtTimes[i] = -999;
      playerHurtAmounts[i] = 0;
    }
    playerHurtHead = 0;
  }

  function applyPlayerDamage(damage, state, hitSource) {
    var player = state.player;
    var pCfg = Game.CONFIG.PLAYER;
    var fxCfg = Game.CONFIG.EFFECTS;

    if (!player || player.hp <= 0 || player.invulnTimer > 0) {
      return 0;
    }

    var isBossProj = hitSource === 'boss_projectile';
    var isBossHit = isBossProj || hitSource === 'boss' || hitSource === true;
    var bossActiveNow = !!(state.boss && state.boss.active && !state.boss.defeated);
    var maxHpNow = Math.max(1, player.maxHp || 100);

    // v2.23 P0-2：单次伤害分级硬上限（平时普通怪 <=16%、Boss 战杂兵 <=12%、Boss 接触/冲锋 <=14%、Boss 暗影弹幕 <=10%）
    var capRatio = isBossProj
      ? (pCfg.MAX_BOSS_PROJECTILE_HP_RATIO || 0.10)
      : (isBossHit
        ? (pCfg.MAX_BOSS_HIT_HP_RATIO || 0.14)
        : (bossActiveNow ? (pCfg.MAX_BOSS_FIGHT_MOB_HIT_HP_RATIO || 0.12) : (pCfg.MAX_SINGLE_HIT_HP_RATIO || 0.16)));
    var maxSingleHit = Math.max(1, Math.round(maxHpNow * capRatio));
    var finalDmg = Math.max(1, Math.round(damage > maxSingleHit ? maxSingleHit : damage));

    // v2.23 P0-2：Boss 战 3.6 秒滑动窗口爆发伤害保护（防止冲锋+弹幕+小怪连段造成血线尖峰暴毙）
    var burstCfg = Game.CONFIG.BOSS && Game.CONFIG.BOSS.BURST_DAMAGE_GUARD;
    var nowSec = (state && state.elapsedTime) || 0;
    if (bossActiveNow && burstCfg && burstCfg.ENABLED) {
      var winSec = burstCfg.WINDOW_SECONDS || 3.6;
      var recentDmg = 0;
      for (var hi = 0; hi < HURT_WINDOW_SLOTS; hi++) {
        if (nowSec - playerHurtTimes[hi] <= winSec && playerHurtTimes[hi] >= 0) {
          recentDmg += playerHurtAmounts[hi];
        }
      }
      var softCap = maxHpNow * (burstCfg.SOFT_CAP_HP_RATIO || 0.24);
      var hardCap = maxHpNow * (burstCfg.HARD_CAP_HP_RATIO || 0.34);
      if (recentDmg >= hardCap) {
        finalDmg = Math.max(1, Math.round(finalDmg * 0.25));
      } else if (recentDmg + finalDmg > softCap) {
        var mitMult = burstCfg.SOFT_MITIGATION_MULT || 0.50;
        var softDmg = Math.max(1, Math.round(finalDmg * mitMult));
        if (recentDmg + softDmg > hardCap) {
          softDmg = Math.max(1, Math.round(hardCap - recentDmg));
        }
        finalDmg = softDmg;
      }
      playerHurtTimes[playerHurtHead] = nowSec;
      playerHurtAmounts[playerHurtHead] = finalDmg;
      playerHurtHead = (playerHurtHead + 1) % HURT_WINDOW_SLOTS;

      var hitRatio = finalDmg / maxHpNow;
      var windowTotalRatio = (recentDmg + finalDmg) / maxHpNow;
      if (hitRatio > (state.boss.maxSingleHitRatio || 0)) {
        state.boss.maxSingleHitRatio = Math.round(hitRatio * 1000) / 1000;
      }
      if (windowTotalRatio > (state.boss.maxBurstInWindowRatio || 0)) {
        state.boss.maxBurstInWindowRatio = Math.round(windowTotalRatio * 1000) / 1000;
      }
    }

    player.hp = Math.max(0, Math.round(player.hp - finalDmg));
    if (state.combat) {
      if (!Array.isArray(state.combat.playerHitTimes)) {
        state.combat.playerHitTimes = [];
      }
      if (state.combat.playerHitTimes.length < 96) {
        state.combat.playerHitTimes.push(Math.round(nowSec * 100) / 100);
      }
    }
    var talentBon = getTalentMilestoneBonuses(state);
    var baseInvuln = (isBossHit && pCfg.BOSS_HIT_INVULN_DURATION > 0)
      ? pCfg.BOSS_HIT_INVULN_DURATION
      : pCfg.INVULN_DURATION;
    player.invulnTimer = baseInvuln + (talentBon.invulnBonus || 0);
    player.hitFlashTimer = pCfg.HIT_FLASH_DURATION;

    if (isBossHit && burstCfg && burstCfg.HIT_PROJECTILE_CLEAR_RADIUS > 0) {
      clearNearbyBossProjectiles(player.x, player.y, burstCfg.HIT_PROJECTILE_CLEAR_RADIUS);
    }

    spawnSparkBurst(
      player.x,
      player.y,
      fxCfg.PLAYER_HURT_SPARK_COUNT,
      fxCfg.PLAYER_HURT_SPARK_COLOR,
      90,
      195
    );
    return finalDmg;
  }

  function revivePlayer(state) {
    var revCfg = Game.CONFIG.REVIVE;
    var chargerCfg = Game.CONFIG.ENEMIES.CHARGER;
    var player = state.player;

    if (state.revive) {
      state.revive.usedCount += 1;
    }

    // v2.23 P1-4：精确整数恢复 50% 最大生命并重置受击滑窗，同步弹出回血飘字确保 HUD 与脚底血条实时对齐
    var restoreRatio = (revCfg.HP_RESTORE_RATIO > 0 && revCfg.HP_RESTORE_RATIO <= 1) ? revCfg.HP_RESTORE_RATIO : 0.50;
    var maxHpSafe = Math.max(1, Math.round(player.maxHp || 100));
    player.maxHp = maxHpSafe;
    var restoredHp = Math.max(1, Math.min(maxHpSafe, Math.round(maxHpSafe * restoreRatio)));
    player.hp = restoredHp;
    player.invulnTimer = Math.max(player.invulnTimer || 0, revCfg.INVULN_DURATION);
    player.hitFlashTimer = 0;
    resetHurtWindowLog();
    clearBossProjectiles();
    spawnFloatingText(player.x, player.y - 38, '+' + restoredHp + ' 复活回血', 'heal', 0, restoredHp);

    // v2.16 P0：第 6~8 关 Boss 前复活开启 16s 承伤平滑过渡 + 补 1 条磁吸小鱼干，确保复活后稳见 Boss
    var revStageNum = (state && state.meta && state.meta.currentStage) || 1;
    var hsCurveR = Game.CONFIG.DYNAMIC_DIFFICULTY && Game.CONFIG.DYNAMIC_DIFFICULTY.HIGH_STAGE_PREBOSS_CURVE;
    if (
      hsCurveR &&
      hsCurveR.ENABLED &&
      revStageNum >= (hsCurveR.START_STAGE || 6) &&
      !(state.boss && state.boss.spawned)
    ) {
      if (state.combat) {
        state.combat.postReviveBridgeTimer = hsCurveR.POST_REVIVE_BRIDGE_SECONDS || 16.0;
      }
      var revFish = spawnPotion(player.x + 26, player.y - 18, { kind: 'fish', healAmount: 26 });
      if (revFish) {
        revFish.magnetState = GEM_STATE.PULL;
        revFish.magnetTimer = 0;
        revFish.pullSpeed = 480;
      }
    }

    // 播放复活净场扩散波纹与光粒
    spawnGroundEffect('reviveWave', player.x, player.y, revCfg.WAVE_RADIUS, revCfg.WAVE_DURATION);
    spawnSparkBurst(player.x, player.y, revCfg.SPARK_COUNT, revCfg.SPARK_COLOR, 160, 380, true);

    // 复活瞬间：清空周围小怪 + 彻底清除全屏 Boss 召唤影卫 + 彻底打断全屏敌方与 Boss 冲锋预警/冲锋态
    var clearRSq = revCfg.CLEAR_RADIUS * revCfg.CLEAR_RADIUS;
    var bossSafeDist = revCfg.BOSS_SAFE_DISTANCE;
    var clearAllTelegraphs = revCfg.CLEAR_ALL_CHARGER_TELEGRAPHS !== false;
    var clearBossMinions = revCfg.CLEAR_BOSS_SUMMONED_MINIONS !== false;
    var interruptBossCharge = revCfg.INTERRUPT_BOSS_CHARGE !== false;
    var bossPostCd = revCfg.BOSS_POST_REVIVE_CHARGE_COOLDOWN || 2.4;
    var items = enemyPool.items;

    for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
      var e = items[i];
      var dx = e.x - player.x;
      var dy = e.y - player.y;
      var distSq = dx * dx + dy * dy;

      if (e.type === 'boss') {
        if (interruptBossCharge) {
          e.aiState = AI_STATE.CHASE;
          e.aiTimer = 0;
          e.telegraphProgress = 0;
          e.ringNovaProgress = 0;
          e.chargeCooldown = Math.max(e.chargeCooldown || 0, bossPostCd);
        }
        if (distSq < bossSafeDist * bossSafeDist) {
          var dist = distSq > 0.0001 ? Math.sqrt(distSq) : 0;
          var awayX = dist > 0 ? dx / dist : 0;
          var awayY = dist > 0 ? dy / dist : -1;
          e.x = player.x + awayX * bossSafeDist;
          e.y = player.y + awayY * bossSafeDist;
          e.knockVx = 0;
          e.knockVy = 0;
        }
        continue;
      }

      if ((clearBossMinions && e.isBossMinion) || distSq <= clearRSq) {
        var spec = Game.CONFIG.ENEMIES.TYPES[e.type];
        spawnSparkBurst(e.x, e.y, 4, spec ? spec.deathSparkColor : revCfg.SPARK_COLOR, 80, 190);
        enemyPool.release(e);
        continue;
      }

      if (clearAllTelegraphs && e.type === 'charger' && e.aiState !== AI_STATE.CHASE) {
        e.aiState = AI_STATE.CHASE;
        e.aiTimer = 0;
        e.telegraphProgress = 0;
        e.chargeCooldown = Math.max(e.chargeCooldown || 0, chargerCfg.COOLDOWN_DURATION);
      }
    }

    state.combat.activeEnemyCount = enemyPool.activeCount;
  }

  function updateEnemies(dt, state) {
    var cfg = Game.CONFIG;
    var enemyCfg = cfg.ENEMIES;
    var sepCfg = enemyCfg.SEPARATION;
    var chargerCfg = enemyCfg.CHARGER;
    var bossCfg = cfg.BOSS;
    var bossChargeCfg = bossCfg.CHARGE;
    var spawnCfg = cfg.SPAWN;
    var pCfg = cfg.PLAYER;
    var types = enemyCfg.TYPES;
    var player = state.player;
    var cam = state.camera;

    var halfW = cfg.CANVAS.DESIGN_WIDTH * 0.5;
    var halfH = cfg.CANVAS.DESIGN_HEIGHT * 0.5;
    var repositionDistSq = spawnCfg.REPOSITION_DISTANCE * spawnCfg.REPOSITION_DISTANCE;
    var bossRepositionDistSq = bossCfg.REPOSITION_DISTANCE * bossCfg.REPOSITION_DISTANCE;
    var midPresE = spawnCfg.MID_LV10_PRESSURE;
    var curLvE = (state.progression && state.progression.level) || 1;
    var bossActiveE = !!(state.boss && state.boss.active && !state.boss.defeated);
    var midChargerBoost = !!(midPresE && midPresE.ENABLED && !bossActiveE && curLvE >= (midPresE.MIN_LEVEL || 10));
    var effChargerRange = chargerCfg.TRIGGER_RANGE * (midChargerBoost ? (midPresE.CHARGER_TRIGGER_RANGE_MULT || 1.32) : 1);
    var effChargerDashSpd = chargerCfg.DASH_SPEED * (midChargerBoost ? (midPresE.CHARGER_SPEED_MULT || 1.16) : 1);
    var effChargerCd = chargerCfg.COOLDOWN_DURATION * (midChargerBoost ? (midPresE.CHARGER_COOLDOWN_MULT || 0.65) : 1);
    var effChargerWindup = chargerCfg.WINDUP_DURATION * (midChargerBoost ? (midPresE.CHARGER_WINDUP_MULT || 0.78) : 1);
    var effChargerTrackCut = midChargerBoost ? (midPresE.CHARGER_TRACK_UNTIL_PROGRESS || 0.30) : 0;
    var eliteBoltCfg = midChargerBoost && midPresE && midPresE.ELITE_BOLT && midPresE.ELITE_BOLT.ENABLED ? midPresE.ELITE_BOLT : null;
    var dashTotalDist = effChargerDashSpd * chargerCfg.DASH_DURATION;
    var bossDashTotalDist = bossChargeCfg.DASH_SPEED * bossChargeCfg.DASH_DURATION;
    var triggerMinSq = chargerCfg.MIN_TRIGGER_RANGE * chargerCfg.MIN_TRIGGER_RANGE;
    var triggerMaxSq = effChargerRange * effChargerRange;
    var bossTriggerMinSq = bossChargeCfg.MIN_TRIGGER_RANGE * bossChargeCfg.MIN_TRIGGER_RANGE;
    var bossTriggerMaxSq = bossChargeCfg.TRIGGER_RANGE * bossChargeCfg.TRIGGER_RANGE;
    var viewMargin = chargerCfg.VIEW_TRIGGER_MARGIN;
    var maxConcurrentWindup = midChargerBoost
      ? (midPresE.MAX_CONCURRENT_WINDUP || 4)
      : chargerCfg.MAX_CONCURRENT_WINDUP;
    var kbDamp = Math.exp(-cfg.EFFECTS.KNOCKBACK_DAMPING * dt);

    var items = enemyPool.items;
    var count = enemyPool.activeCount;

    // 统计当前正在蓄力画红线的普通冲锋怪数量，严格遵守并发上限
    var activeWindupCount = 0;
    for (var w = 0; w < count; w++) {
      var we = items[w];
      if (we.type === 'charger' && we.aiState === AI_STATE.WINDUP) {
        activeWindupCount += 1;
      }
    }

    for (var j = 0; j < count; j++) {
      var e = items[j];
      var spec = types[e.type];
      var isBoss = e.type === 'boss';

      if (e.hitFlash > 0) {
        e.hitFlash -= dt;
        if (e.hitFlash < 0) e.hitFlash = 0;
      }
      if (e.swordHitTimer > 0) {
        e.swordHitTimer -= dt;
        if (e.swordHitTimer < 0) e.swordHitTimer = 0;
      }

      var speedMult = 1;
      if (e.slowTimer > 0) {
        e.slowTimer -= dt;
        if (e.slowTimer <= 0) {
          e.slowTimer = 0;
          e.slowFactor = 1;
          e.slowIsMax = false;
        } else {
          // Boss 受减速影响略微衰减，保留压迫感
          speedMult = isBoss ? 1 - (1 - e.slowFactor) * 0.55 : e.slowFactor;
        }
      }

      e.animPhase += dt * spec.animFreq * speedMult;

      var dxP = player.x - e.x;
      var dyP = player.y - e.y;
      var distSqP = dxP * dxP + dyP * dyP;

      if (isBoss) {
        // v2.14 Boss 决战视野防脱屏：极端拉远瞬回安全边，常规冲锋/走位限制在 540x960 可见决战半径内
        if (distSqP > bossRepositionDistSq) {
          var farDist = Math.sqrt(distSqP);
          e.x = player.x - (dxP / farDist) * bossCfg.REPOSITION_OFFSET;
          var rawRepoY = player.y - (dyP / farDist) * bossCfg.REPOSITION_OFFSET;
          e.y = Math.max(player.y - 210, Math.min(player.y + 260, rawRepoY));
          e.aiState = AI_STATE.CHASE;
          e.aiTimer = 0;
          e.telegraphProgress = 0;
          continue;
        }
      } else if (distSqP > repositionDistSq) {
        if (e.type === 'charger' && e.aiState === AI_STATE.WINDUP) {
          activeWindupCount -= 1;
        }
        pickOffscreenPoint(cam.x, cam.y, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX, spawnPos);
        e.x = spawnPos.x;
        e.y = spawnPos.y;
        e.knockVx = 0;
        e.knockVy = 0;
        e.aiState = AI_STATE.CHASE;
        e.aiTimer = 0;
        e.telegraphProgress = 0;
        continue;
      }

      var distP = distSqP > 0.0001 ? Math.sqrt(distSqP) : 0;
      var dirPX = distP > 0 ? dxP / distP : 0;
      var dirPY = distP > 0 ? dyP / distP : 0;

      var hurtDist = player.radius + e.radius - pCfg.HURT_RADIUS_MARGIN;
      if (hurtDist > 0 && distSqP <= hurtDist * hurtDist) {
        var contactDmg = e.contactDamage;
        // v2.15 P0-2：第 6 关起 Boss 二阶段接触伤害下调 10%
        if (isBoss && (e.bossPhase >= 2 || (state.boss && state.boss.phase >= 2))) {
          var p2CfgD = bossCfg.PHASE2 || {};
          var stageNumD = (state && state.meta && state.meta.currentStage) || 1;
          if (stageNumD >= (p2CfgD.HIGH_STAGE_DAMAGE_START || 6) && p2CfgD.HIGH_STAGE_DAMAGE_MULT > 0) {
            contactDmg = Math.max(1, Math.round(contactDmg * p2CfgD.HIGH_STAGE_DAMAGE_MULT));
          }
        }
        var hitContactDmg = applyPlayerDamage(contactDmg, state, isBoss ? 'boss' : 'normal');
        if (hitContactDmg > 0 && isBoss && state.boss) {
          state.boss.playerDamageTaken = (state.boss.playerDamageTaken || 0) + hitContactDmg;
        }
      }

      var moveVx = 0;
      var moveVy = 0;
      var sepResist = isBoss ? sepCfg.BOSS_RESIST_SCALE : 1;

      if (isBoss) {
        // 关底 Boss AI：稳步追击 + 周期性远程暗影弹幕（P1 扇形 / P2 含轻追踪矢）+ 蓄力红线冲锋 + 二阶段暗影环爆
        var isP2BossAI = e.bossPhase >= 2 || !!(state.boss && state.boss.phase >= 2);
        var ringNovaCfg = bossCfg.RING_NOVA;
        if (e.aiState === AI_STATE.CHASE) {
          // v2.27 P1-2：Boss 二阶段移速 3.5s 平滑爬坡 + 远距反风筝追压（提速 + 加速技能回复）
          if (isP2BossAI) {
            var rampDurP2 = (bossCfg.PHASE2 && bossCfg.PHASE2.TRANSITION_RAMP_SECONDS) || 3.5;
            if ((e.phase2RampTimer || 0) > 0) {
              e.phase2RampTimer = Math.max(0, e.phase2RampTimer - dt);
              var rampProg = rampDurP2 > 0 ? (1 - e.phase2RampTimer / rampDurP2) : 1;
              e.speed = bossCfg.SPEED_P1 + (bossCfg.SPEED_P2 - bossCfg.SPEED_P1) * rampProg;
            } else {
              e.speed = bossCfg.SPEED_P2;
            }
          }
          var akCfg = bossCfg.ANTI_KITE;
          var kiteSpdMult = 1.0;
          var kiteCdMult = 1.0;
          if (akCfg && akCfg.ENABLED) {
            var akTrigDist = akCfg.TRIGGER_DIST || 215;
            var akBuildSec = akCfg.BUILDUP_SECONDS || 2.2;
            if (distP > akTrigDist) {
              e.kiteTimer = Math.min(akBuildSec, (e.kiteTimer || 0) + dt);
              if (!e.kiteTriggeredFlag && e.kiteTimer >= (akCfg.LEAD_MIN_KITE_SECONDS || 1.1)) {
                e.kiteTriggeredFlag = true;
                if (state.boss) state.boss.antiKiteTriggers = (state.boss.antiKiteTriggers || 0) + 1;
              }
            } else {
              e.kiteTimer = Math.max(0, (e.kiteTimer || 0) - dt * (akCfg.DECAY_RATE || 1.6));
              if (e.kiteTimer <= 0.1) e.kiteTriggeredFlag = false;
            }
            var akRatio = akBuildSec > 0 ? ((e.kiteTimer || 0) / akBuildSec) : 0;
            if (akRatio > 0) {
              kiteSpdMult = 1.0 + akRatio * (akCfg.MAX_SPEED_BONUS || 0.28);
              kiteCdMult = 1.0 + akRatio * ((akCfg.COOLDOWN_ACCEL_MULT || 1.55) - 1.0);
            }
          }
          moveVx = dirPX * e.speed * speedMult * kiteSpdMult;
          moveVy = dirPY * e.speed * speedMult * kiteSpdMult;

          if (e.chargeCooldown > 0) {
            e.chargeCooldown -= dt * kiteCdMult;
          }
          if (e.barrageCooldown === undefined) {
            e.barrageCooldown = (bossCfg.PROJECTILES && bossCfg.PROJECTILES.INITIAL_COOLDOWN) || 2.8;
          }
          if (e.barrageCooldown > 0) {
            e.barrageCooldown -= dt * kiteCdMult;
          }
          if (isP2BossAI && ringNovaCfg && ringNovaCfg.ENABLED) {
            if (e.ringNovaCooldown === undefined || e.ringNovaCooldown <= 0) {
              if (e.ringNovaCooldown === undefined) e.ringNovaCooldown = ringNovaCfg.INITIAL_COOLDOWN || 2.0;
            }
            if (e.ringNovaCooldown > 0) {
              e.ringNovaCooldown -= dt;
            }
          }
          if (e.barrageCooldown <= 0 && bossCfg.PROJECTILES && bossCfg.PROJECTILES.ENABLED) {
            spawnBossVolley(e, state);
            if (state.boss) {
              if (isP2BossAI) {
                state.boss.p2Barrages = (state.boss.p2Barrages || 0) + 1;
                state.boss.p2SkillCycles = (state.boss.p2Charges || 0) + (state.boss.p2Barrages || 0) + (state.boss.p2RingNovas || 0);
              } else {
                state.boss.p1Barrages = (state.boss.p1Barrages || 0) + 1;
                state.boss.p1SkillCycles = (state.boss.p1Charges || 0) + (state.boss.p1Barrages || 0);
              }
            }
            e.barrageCooldown = isP2BossAI
              ? (bossCfg.PROJECTILES.COOLDOWN_P2 || 3.6)
              : (bossCfg.PROJECTILES.COOLDOWN_P1 || 4.1);
          }

          if (isP2BossAI && ringNovaCfg && ringNovaCfg.ENABLED && e.ringNovaCooldown <= 0 && distP <= 320) {
            e.aiState = AI_STATE.RING_NOVA_WINDUP;
            e.aiTimer = ringNovaCfg.WINDUP_DURATION || 1.05;
            e.ringNovaProgress = 0;
            e.ringNovaRadius = ringNovaCfg.RADIUS || 146;
            e.telegraphProgress = 0;
            moveVx = 0;
            moveVy = 0;
          } else if (
            e.chargeCooldown <= 0 &&
            distSqP >= bossTriggerMinSq &&
            distSqP <= bossTriggerMaxSq &&
            distP > 0
          ) {
            e.aiState = AI_STATE.WINDUP;
            e.aiTimer = bossChargeCfg.WINDUP_DURATION;
            e.chargeDirX = dirPX;
            e.chargeDirY = dirPY;
            e.telegraphStartX = e.x;
            e.telegraphStartY = e.y;
            e.telegraphEndX = e.x + dirPX * bossDashTotalDist;
            e.telegraphEndY = e.y + dirPY * bossDashTotalDist;
            e.telegraphProgress = 0;
            moveVx = 0;
            moveVy = 0;
          }
        } else if (e.aiState === AI_STATE.RING_NOVA_WINDUP) {
          e.aiTimer -= dt;
          var rnDur = (ringNovaCfg && ringNovaCfg.WINDUP_DURATION) || 1.05;
          e.ringNovaProgress = rnDur > 0 ? Math.min(1, 1 - Math.max(0, e.aiTimer) / rnDur) : 1;
          e.telegraphProgress = e.ringNovaProgress;
          moveVx = 0;
          moveVy = 0;
          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.CHASE;
            e.aiTimer = 0;
            e.ringNovaProgress = 0;
            e.telegraphProgress = 0;
            e.ringNovaCooldown = (ringNovaCfg && ringNovaCfg.COOLDOWN) || 6.8;
            e.chargeCooldown = Math.max(e.chargeCooldown || 0, 1.4);
            triggerBossRingNovaBurst(e, state);
          }
        } else if (e.aiState === AI_STATE.WINDUP) {
          e.aiTimer -= dt;
          var bWindupDur = bossChargeCfg.WINDUP_DURATION;
          e.telegraphProgress = bWindupDur > 0 ? Math.min(1, 1 - Math.max(0, e.aiTimer) / bWindupDur) : 1;
          // v2.16 P1-2：蓄力前 34% 温和追踪主角位置，后 66% 锁定红线保留公平走位空间
          var trackCut = bossChargeCfg.TRACK_PLAYER_UNTIL_PROGRESS || 0.34;
          if (e.telegraphProgress < trackCut && distP > 10) {
            var trackBlend = Math.min(1, dt * 4.8);
            var nxD = e.chargeDirX + (dirPX - e.chargeDirX) * trackBlend;
            var nyD = e.chargeDirY + (dirPY - e.chargeDirY) * trackBlend;
            var nLenD = Math.hypot(nxD, nyD) || 1;
            e.chargeDirX = nxD / nLenD;
            e.chargeDirY = nyD / nLenD;
          }
          e.telegraphStartX = e.x;
          e.telegraphStartY = e.y;
          e.telegraphEndX = e.x + e.chargeDirX * bossDashTotalDist;
          e.telegraphEndY = e.y + e.chargeDirY * bossDashTotalDist;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.DASH;
            e.aiTimer = bossChargeCfg.DASH_DURATION;
            e.telegraphProgress = 0;
            if (state.boss) {
              if (isP2BossAI) {
                state.boss.p2Charges = (state.boss.p2Charges || 0) + 1;
                state.boss.p2SkillCycles = (state.boss.p2Charges || 0) + (state.boss.p2Barrages || 0) + (state.boss.p2RingNovas || 0);
              } else {
                state.boss.p1Charges = (state.boss.p1Charges || 0) + 1;
                state.boss.p1SkillCycles = (state.boss.p1Charges || 0) + (state.boss.p1Barrages || 0);
              }
            }
          }
        } else {
          e.aiTimer -= dt;
          moveVx = e.chargeDirX * bossChargeCfg.DASH_SPEED * speedMult;
          moveVy = e.chargeDirY * bossChargeCfg.DASH_SPEED * speedMult;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.CHASE;
            e.aiTimer = 0;
            var isP2Boss = !!(state.boss && state.boss.phase >= 2);
            e.chargeCooldown = isP2Boss
              ? bossChargeCfg.COOLDOWN_P2
              : bossChargeCfg.COOLDOWN_P1;
            // v2.14 Boss 二阶段冲锋收招破防爆发窗口（2.2s 破盾且 +30% 易伤，创造明确走位反打爽点）
            var p2Burst = bossCfg.PHASE2 && bossCfg.PHASE2.BURST_WINDOW;
            if (isP2Boss && p2Burst && p2Burst.ENABLED && !(state.boss && state.boss.executeTriggered)) {
              e.exposeTimer = p2Burst.DURATION || 2.2;
              if (state.boss) state.boss.exposeTimer = e.exposeTimer;
              logBossPhase(state, 'burst_window', 'duration=' + e.exposeTimer + 's');
              spawnFloatingText(e.x, e.y - e.radius - 14, p2Burst.FLOAT_TEXT || '⚡ 破防 +30%！', 'crit', 0, 0);
            }
          }
          // 冲锋期间若已冲过主角并接近视口安全边，提前收招防止 Boss 冲出视野
          var maxDashEndDist = bossCfg.MAX_DASH_END_DIST_FROM_PLAYER || 265;
          var hardClampDashX = bossCfg.HARD_CLAMP_X || 240;
          var hardClampDashTop = bossCfg.HARD_CLAMP_Y_TOP || 335;
          var hardClampDashBot = bossCfg.HARD_CLAMP_Y_BOTTOM || 355;
          var dotAhead = (e.x - player.x) * e.chargeDirX + (e.y - player.y) * e.chargeDirY;
          var hitEdgeBound = (e.x - cam.x > hardClampDashX - 8 && e.chargeDirX > 0) ||
            (e.x - cam.x < -hardClampDashX + 8 && e.chargeDirX < 0) ||
            (e.y - cam.y < -hardClampDashTop + 8 && e.chargeDirY < 0) ||
            (e.y - cam.y > hardClampDashBot - 8 && e.chargeDirY > 0);
          if (hitEdgeBound || (dotAhead > 110 && distSqP > maxDashEndDist * maxDashEndDist)) {
            e.aiTimer = Math.min(e.aiTimer, 0.01);
          }
        }
        // v2.24 P1-1 Boss 决战镜头软半径约束：追击/蓄力期越过软边界即平滑回拉入屏
        if (e.aiState === AI_STATE.CHASE || e.aiState === AI_STATE.WINDUP) {
          var maxRX = bossCfg.MAX_ARENA_RADIUS_X || 205;
          var maxRY = bossCfg.MAX_ARENA_RADIUS_Y || 315;
          var pullSpd = bossCfg.ARENA_TETHER_PULL_SPEED || 320;
          var relBX = e.x - cam.x;
          var relBY = e.y - cam.y;
          if (Math.abs(relBX) > maxRX) {
            moveVx += (relBX > 0 ? -1 : 1) * pullSpd;
          }
          if (Math.abs(relBY) > maxRY) {
            moveVy += (relBY > 0 ? -1 : 1) * pullSpd;
          }
        }
      } else if (e.type === 'charger') {
        if (state.boss && state.boss.defeated) {
          // v2.25 P0-2：Boss 斩杀庆祝期内彻底禁止任何冲锋怪发起或保留红线预警
          e.aiState = AI_STATE.CHASE;
          e.aiTimer = 0;
          e.telegraphProgress = 0;
          moveVx = dirPX * e.speed * speedMult * 0.4;
          moveVy = dirPY * e.speed * speedMult * 0.4;
        } else if (e.aiState === AI_STATE.CHASE) {
          moveVx = dirPX * e.speed * speedMult;
          moveVy = dirPY * e.speed * speedMult;

          if (e.chargeCooldown > 0) {
            e.chargeCooldown -= dt;
          }

          var inVisibleRange =
            Math.abs(e.x - cam.x) <= halfW - viewMargin &&
            Math.abs(e.y - cam.y) <= halfH - viewMargin;

          if (
            activeWindupCount < maxConcurrentWindup &&
            e.chargeCooldown <= 0 &&
            inVisibleRange &&
            distSqP >= triggerMinSq &&
            distSqP <= triggerMaxSq &&
            distP > 0
          ) {
            e.aiState = AI_STATE.WINDUP;
            e.aiTimer = effChargerWindup;
            e.chargeDirX = dirPX;
            e.chargeDirY = dirPY;
            e.telegraphStartX = e.x;
            e.telegraphStartY = e.y;
            e.telegraphEndX = e.x + dirPX * dashTotalDist;
            e.telegraphEndY = e.y + dirPY * dashTotalDist;
            e.telegraphProgress = 0;
            moveVx = 0;
            moveVy = 0;
            sepResist = sepCfg.WINDUP_RESIST_SCALE;
            activeWindupCount += 1;
          }
        } else if (e.aiState === AI_STATE.WINDUP) {
          e.aiTimer -= dt;
          var windupDur = effChargerWindup;
          e.telegraphProgress = windupDur > 0 ? Math.min(1, 1 - Math.max(0, e.aiTimer) / windupDur) : 1;
          if (effChargerTrackCut > 0 && e.telegraphProgress < effChargerTrackCut && distP > 10) {
            var chBlend = Math.min(1, dt * 4.5);
            var cnx = e.chargeDirX + (dirPX - e.chargeDirX) * chBlend;
            var cny = e.chargeDirY + (dirPY - e.chargeDirY) * chBlend;
            var cnLen = Math.hypot(cnx, cny) || 1;
            e.chargeDirX = cnx / cnLen;
            e.chargeDirY = cny / cnLen;
          }

          e.telegraphStartX = e.x;
          e.telegraphStartY = e.y;
          e.telegraphEndX = e.x + e.chargeDirX * dashTotalDist;
          e.telegraphEndY = e.y + e.chargeDirY * dashTotalDist;
          sepResist = sepCfg.WINDUP_RESIST_SCALE;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.DASH;
            e.aiTimer = chargerCfg.DASH_DURATION;
            e.telegraphProgress = 0;
            activeWindupCount -= 1;
          }
        } else {
          e.aiTimer -= dt;
          moveVx = e.chargeDirX * effChargerDashSpd * speedMult;
          moveVy = e.chargeDirY * effChargerDashSpd * speedMult;
          sepResist = sepCfg.DASH_RESIST_SCALE;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.CHASE;
            e.aiTimer = 0;
            e.chargeCooldown = effChargerCd;
          }
        }
      } else {
        moveVx = dirPX * e.speed * speedMult;
        moveVy = dirPY * e.speed * speedMult;
        // v2.24 P0-2：Lv.10+ 精英领主周期发射轻追踪暗影矢，让中段风筝走位始终保有操作与闪避感
        if (e.isElite && eliteBoltCfg) {
          if (e.barrageCooldown === undefined) {
            e.barrageCooldown = eliteBoltCfg.INITIAL_COOLDOWN || 1.2;
          }
          e.barrageCooldown -= dt;
          if (e.barrageCooldown <= 0 && distP < 420) {
            spawnEliteBolt(e, state);
            e.barrageCooldown = eliteBoltCfg.COOLDOWN || 2.8;
          }
        }
      }

      var neighbors = enemyGrid.queryRadius(e.x, e.y, e.radius + sepCfg.PADDING, sepQueryBuf);
      var nLen = neighbors.length;
      var pushX = 0;
      var pushY = 0;
      var resolved = 0;
      var maxNeighbors = sepCfg.MAX_NEIGHBORS;
      var pad = sepCfg.PADDING;

      for (var k = 0; k < nLen && resolved < maxNeighbors; k++) {
        var other = neighbors[k];
        if (other === e || !other.active) {
          continue;
        }
        var ndx = e.x - other.x;
        var ndy = e.y - other.y;
        var minDist = e.radius + other.radius + pad;
        var ndSq = ndx * ndx + ndy * ndy;

        if (ndSq < minDist * minDist) {
          var ux;
          var uy;
          var overlap;
          if (ndSq < 0.0001) {
            var fallbackAngle = e.id * GOLDEN_ANGLE;
            ux = Math.cos(fallbackAngle);
            uy = Math.sin(fallbackAngle);
            overlap = 1;
          } else {
            var nd = Math.sqrt(ndSq);
            ux = ndx / nd;
            uy = ndy / nd;
            overlap = (minDist - nd) / minDist;
          }

          var massWeight = other.radius / (e.radius + other.radius);
          pushX += ux * overlap * massWeight;
          pushY += uy * overlap * massWeight;
          resolved += 1;
        }
      }

      var pushLenSq = pushX * pushX + pushY * pushY;
      var maxPush = sepCfg.MAX_PUSH;
      if (pushLenSq > maxPush * maxPush) {
        var pushScale = maxPush / Math.sqrt(pushLenSq);
        pushX *= pushScale;
        pushY *= pushScale;
      }

      var sepVx = pushX * sepCfg.STRENGTH * sepResist;
      var sepVy = pushY * sepCfg.STRENGTH * sepResist;

      // v2.23 P1-3：Lv.15 战神终阶时给普通小怪略增 5px 防堆叠视觉间距（不改 hurtDist 受击判定），防小怪扎堆压住终阶立绘
      var lv15VisualPad = (!isBoss && lastFramePlayerStageIdx >= 3) ? 5 : 0;
      var minPlayerDist = e.radius + player.radius + sepCfg.PLAYER_PADDING + lv15VisualPad;
      if (e.aiState !== AI_STATE.DASH && distSqP < minPlayerDist * minPlayerDist) {
        var pOverlap = distP > 0 ? (minPlayerDist - distP) / minPlayerDist : 1;
        var awayX = distP > 0 ? -dirPX : Math.cos(e.id * GOLDEN_ANGLE);
        var awayY = distP > 0 ? -dirPY : Math.sin(e.id * GOLDEN_ANGLE);
        sepVx += awayX * pOverlap * sepCfg.PLAYER_PUSH_STRENGTH;
        sepVy += awayY * pOverlap * sepCfg.PLAYER_PUSH_STRENGTH;
      }

      e.vx = moveVx + sepVx + e.knockVx;
      e.vy = moveVy + sepVy + e.knockVy;
      e.x += e.vx * dt;
      e.y += e.vy * dt;

      // v2.24 P1-1：Boss 镜头硬约束 + 实时主体可见率遥测（保主体可见率 >= 95%，贴边时同步触发离屏/边缘箭头）
      if (isBoss) {
        var hcX = bossCfg.HARD_CLAMP_X || 240;
        var hcTop = bossCfg.HARD_CLAMP_Y_TOP || 335;
        var hcBot = bossCfg.HARD_CLAMP_Y_BOTTOM || 355;
        if (e.x < cam.x - hcX) e.x = cam.x - hcX;
        else if (e.x > cam.x + hcX) e.x = cam.x + hcX;
        if (e.y < cam.y - hcTop) e.y = cam.y - hcTop;
        else if (e.y > cam.y + hcBot) e.y = cam.y + hcBot;
        if (state.boss && state.boss.active) {
          state.boss.totalFrames = (state.boss.totalFrames || 0) + 1;
          var relVisX = Math.abs(e.x - cam.x);
          var relVisY = e.y - cam.y;
          var bodyVisible = relVisX <= (halfW - e.radius * 0.25) &&
            relVisY >= -(halfH - 56) &&
            relVisY <= (halfH - 36);
          if (bodyVisible) {
            state.boss.visibleFrames = (state.boss.visibleFrames || 0) + 1;
          }
          state.boss.visibleRatio = Math.round((state.boss.visibleFrames / Math.max(1, state.boss.totalFrames)) * 1000) / 1000;
        }
      }

      e.knockVx *= kbDamp;
      e.knockVy *= kbDamp;
      if (e.knockVx * e.knockVx + e.knockVy * e.knockVy < 4) {
        e.knockVx = 0;
        e.knockVy = 0;
      }

      if ((e.type === 'charger' || isBoss) && e.aiState !== AI_STATE.CHASE) {
        if (e.chargeDirX > 0.05) e.facingSign = 1;
        else if (e.chargeDirX < -0.05) e.facingSign = -1;
      } else if (dirPX > 0.05) {
        e.facingSign = 1;
      } else if (dirPX < -0.05) {
        e.facingSign = -1;
      }
    }
  }

  // ---- 特效生命周期推进 ----

  function updateEffects(dt) {
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var shardTrigger = frostCfg.shardTriggerProgress;
    var gItems = groundEffectPool.items;
    for (var g = groundEffectPool.activeCount - 1; g >= 0; g--) {
      var ge = gItems[g];
      ge.timer += dt;
      if (ge.kind === 'frostNova' && !ge.shardsSpawned && ge.duration > 0 && ge.timer / ge.duration >= shardTrigger) {
        ge.shardsSpawned = true;
        spawnFrostShards(ge.x, ge.y, ge.maxRadius, ge.isMax);
      }
      if (ge.timer >= ge.duration) {
        groundEffectPool.release(ge);
      }
    }

    var lItems = lightningPool.items;
    for (var l = lightningPool.activeCount - 1; l >= 0; l--) {
      var lb = lItems[l];
      lb.timer += dt;
      if (lb.timer >= lb.duration) {
        lightningPool.release(lb);
      }
    }

    var drag = Math.exp(-Game.CONFIG.EFFECTS.PARTICLE_DRAG * dt);
    var pItems = particlePool.items;
    for (var p = particlePool.activeCount - 1; p >= 0; p--) {
      var pt = pItems[p];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        particlePool.release(pt);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= drag;
      pt.vy *= drag;
      if (pt.spin !== 0) {
        pt.rot += pt.spin * dt;
      }
    }

    // 推进伤害飘字与回血绿字（斜上方轻飘 + 柔和重力减速）
    var ftGrav = Game.CONFIG.DAMAGE_TEXT.GRAVITY;
    var ftItems = floatingTextPool.items;
    for (var f = floatingTextPool.activeCount - 1; f >= 0; f--) {
      var ft = ftItems[f];
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        floatingTextPool.release(ft);
        continue;
      }
      ft.x += ft.vx * dt;
      ft.y += ft.vy * dt;
      ft.vy += ftGrav * dt;
      ft.vx *= 0.96;
    }
  }

  function updateTimers(dt, state) {
    var player = state.player;
    if (player.invulnTimer > 0) {
      player.invulnTimer -= dt;
      if (player.invulnTimer < 0) player.invulnTimer = 0;
    }
    if (player.hitFlashTimer > 0) {
      player.hitFlashTimer -= dt;
      if (player.hitFlashTimer < 0) player.hitFlashTimer = 0;
    }

    var ult = state.ultimate;
    if (ult.cooldownTimer > 0) {
      ult.cooldownTimer -= dt;
      if (ult.cooldownTimer < 0) ult.cooldownTimer = 0;
    }

    // 周期性奇遇宝箱计时（同屏上限 2 个未拾取，就绪后击杀下一只怪掉落）
    if (state.chest && !(state.boss && state.boss.defeated)) {
      var chestCfg = Game.CONFIG.CHEST;
      var activeChests = chestPool ? chestPool.activeCount : 0;
      if (!state.chest.ready && activeChests < chestCfg.MAX_ACTIVE_CHESTS) {
        state.chest.timer += dt;
        if (state.chest.timer >= chestCfg.DROP_INTERVAL) {
          state.chest.timer = 0;
          state.chest.ready = true;
        }
      }
    }

    // v2.25 P1-1：统一顶部单槽横幅队列步进（Boss / 进化 / 精英 / 共鸣 / 连斩严格互斥）
    tickTopBannerQueue(dt, state);
    if (state.boss && state.boss.defeated && state.boss.victoryDelayTimer > 0) {
      state.boss.victoryDelayTimer -= dt;
      if (state.boss.victoryDelayTimer < 0) state.boss.victoryDelayTimer = 0;
    }

    if (state.evolution) {
      if (state.evolution.transitionTimer > 0) {
        state.evolution.transitionTimer -= dt;
        if (state.evolution.transitionTimer < 0) state.evolution.transitionTimer = 0;
      }
    }

    // v2.25 P0-3：若玩家提前凑齐第二共鸣配方，进入 Boss 前解锁窗口时自动触发检测
    if (state && !state._secondSynWindowChecked && isSecondSynergyWindowOpen(state)) {
      state._secondSynWindowChecked = true;
      checkWeaponSynergies(state);
    }

    if (state.camera && state.camera.shakeTimer > 0) {
      state.camera.shakeTimer -= dt;
      if (state.camera.shakeTimer < 0) {
        state.camera.shakeTimer = 0;
        state.camera.shakeIntensity = 0;
      }
    }
  }

  function rebuildEnemyGrid() {
    enemyGrid.clear();
    var items = enemyPool.items;
    var count = enemyPool.activeCount;
    for (var i = 0; i < count; i++) {
      enemyGrid.insert(items[i]);
    }
  }

  // ---- 三选一升级卡池（严格按 cardId 去重、满血不刷废卡、终局提供可叠加增益卡）与被动属性重算 ----

  function recalcPlayerStats(state, healDelta) {
    var pCfg = Game.CONFIG.PLAYER;
    var pasCfg = Game.CONFIG.PASSIVES;
    var pas = state.passives;
    var player = state.player;
    var eg = state.endgameBuffs || { damagePct: 0, atkSpeedPct: 0, maxHpFlat: 0 };

    var speedLv = pas.moveSpeed || 0;
    var pickupLv = pas.pickupRange || 0;
    var hpLv = pas.maxHp || 0;
    var atkLv = pas.attackSpeed || 0;
    var starBonuses = getStarMilestoneBonuses(state);
    var talentBonuses = getTalentMilestoneBonuses(state);

    player.speed = pCfg.MOVE_SPEED * (1 + (speedLv * pasCfg.moveSpeed.perLevelPct) / 100);
    player.pickupRadius = pCfg.PICKUP_RADIUS * (1 + (pickupLv * pasCfg.pickupRange.perLevelPct + (starBonuses.pickupPct || 0) + (talentBonuses.pickupPct || 0)) / 100);
    player.attackSpeedMult = 1 + (atkLv * pasCfg.attackSpeed.perLevelPct + (eg.atkSpeedPct || 0)) / 100;
    player.atkMult = getPlayerAtkMult(state);

    var newMaxHp = pCfg.MAX_HP + hpLv * pasCfg.maxHp.perLevelFlat + (eg.maxHpFlat || 0) + (starBonuses.maxHpFlat || 0) + (talentBonuses.maxHpFlat || 0);
    player.maxHp = newMaxHp;
    if (healDelta > 0) {
      player.hp = Math.min(newMaxHp, player.hp + healDelta);
    } else if (player.hp > newMaxHp) {
      player.hp = newMaxHp;
    }
  }

  function buildPassiveDesc(spec) {
    if (spec.perLevelFlat !== undefined) {
      return spec.descTemplate.replace('{val}', String(spec.perLevelFlat));
    }
    return spec.descTemplate.replace('{pct}', String(spec.perLevelPct));
  }

  function shuffleArray(arr) {
    for (var k = arr.length - 1; k > 0; k--) {
      var r = Math.floor(Math.random() * (k + 1));
      var tmp = arr[k];
      arr[k] = arr[r];
      arr[r] = tmp;
    }
    return arr;
  }

  function ensureUpgradeAudit(state) {
    if (!state || !state.progression) {
      return null;
    }
    if (!state.progression.grantedCardKeys) {
      state.progression.grantedCardKeys = Object.create(null);
    }
    if (!Array.isArray(state.progression.upgradeAuditLog)) {
      state.progression.upgradeAuditLog = [];
    }
    if (typeof state.progression.upgradeAuditViolations !== 'number') {
      state.progression.upgradeAuditViolations = 0;
    }
    return state.progression;
  }

  function syncStartingGrantedCards(state) {
    var prog = ensureUpgradeAudit(state);
    if (!prog || !state.weapons) {
      return;
    }
    var wOrder = (Game.CONFIG.WEAPONS && Game.CONFIG.WEAPONS.ORDER) || [];
    for (var i = 0; i < wOrder.length; i++) {
      var wk = wOrder[i];
      var lv = state.weapons[wk] || 0;
      for (var l = 1; l <= lv; l++) {
        prog.grantedCardKeys['weapon:' + wk + ':lv' + l] = true;
      }
    }
    var pOrder = (Game.CONFIG.PASSIVES && Game.CONFIG.PASSIVES.ORDER) || [];
    for (var j = 0; j < pOrder.length; j++) {
      var pk = pOrder[j];
      var plv = (state.passives && state.passives[pk]) || 0;
      for (var pl = 1; pl <= plv; pl++) {
        prog.grantedCardKeys['passive:' + pk + ':lv' + pl] = true;
      }
    }
  }

  function rollUpgradeChoices(state, options) {
    var cfg = Game.CONFIG;
    var wCfg = cfg.WEAPONS;
    var pCfg = cfg.PASSIVES;
    var upgCfg = cfg.UPGRADE;
    var opts = options || {};
    var progAudit = ensureUpgradeAudit(state);
    var grantedKeys = (progAudit && progAudit.grantedCardKeys) || Object.create(null);
    var excludeMap = Object.create(null);
    if (opts.excludeIds && opts.excludeIds.length) {
      for (var ex = 0; ex < opts.excludeIds.length; ex++) {
        excludeMap[opts.excludeIds[ex]] = true;
      }
    }
    var preferHighTier = !!opts.preferHighTier;

    var candidates = [];
    var seenIds = Object.create(null);
    var seenGrantKeys = Object.create(null);

    function pushUnique(targetList, card) {
      if (!card || !card.id || seenIds[card.id]) {
        return false;
      }
      if (card.grantKey) {
        if (grantedKeys[card.grantKey] || seenGrantKeys[card.grantKey]) {
          return false;
        }
        seenGrantKeys[card.grantKey] = true;
      }
      seenIds[card.id] = true;
      targetList.push(card);
      return true;
    }

    var wOrder = wCfg.ORDER;
    var bcEarly = cfg.BUILD_CHECK || {};
    var ownedWeaponCount = 0;
    var highestOwnedWeaponLv = 0;
    for (var oi = 0; oi < wOrder.length; oi++) {
      var oLv = state.weapons[wOrder[oi]] || 0;
      if (oLv > 0) {
        ownedWeaponCount += 1;
        if (oLv > highestOwnedWeaponLv) {
          highestOwnedWeaponLv = oLv;
        }
      }
    }
    var needFocusMainWeapon = !!(
      bcEarly.ENABLED &&
      ownedWeaponCount >= (bcEarly.FOCUS_MAIN_WEAPON_OWNED_THRESHOLD || 2) &&
      highestOwnedWeaponLv < (bcEarly.FOCUS_MAIN_WEAPON_TARGET_LV || 3)
    );
    var ownedBonus = bcEarly.OWNED_UPGRADE_PRIORITY_BONUS || 24;
    var dilutionPenalty = bcEarly.NEW_WEAPON_DILUTION_PENALTY || 22;
    var maxActiveSlots = wCfg.MAX_ACTIVE_SLOTS || 4;
    var shopDiscoverBonus = wCfg.SHOP_DISCOVERY_PRIORITY_BONUS || 18;
    var unlockedShopList = (state && state.meta && state.meta.unlockedSkills) || [];

    for (var i = 0; i < wOrder.length; i++) {
      var wKey = wOrder[i];
      var curLv = state.weapons[wKey] || 0;
      if (curLv >= wCfg.MAX_LEVEL) {
        continue;
      }
      var wSpec = wCfg[wKey];
      if (!wSpec) {
        continue;
      }
      var isUnlock = curLv === 0;
      if (isUnlock) {
        if (wSpec.isShopSkill && unlockedShopList.indexOf(wKey) === -1) {
          continue;
        }
        if (ownedWeaponCount >= maxActiveSlots) {
          continue;
        }
      }
      var nextLv = curLv + 1;
      var isMaxNext = nextLv >= wCfg.MAX_LEVEL;
      var lvInfo = wSpec.levels[nextLv - 1];
      var basePriority = isMaxNext
        ? 64
        : (nextLv >= 3 ? (44 + nextLv * 4) : (isUnlock ? (28 + (wSpec.isShopSkill ? shopDiscoverBonus : 0)) : (34 + nextLv * 3)));
      if (needFocusMainWeapon && !(isUnlock && wSpec.isShopSkill)) {
        basePriority += isUnlock ? -dilutionPenalty : ownedBonus;
      }

      // v2.25 P1-3：在武器卡上明示距所属共鸣具体差哪张卡/差几级及第二共鸣 Boss 前解锁门槛
      var synTag = '';
      var synReady = false;
      var synCfg = cfg.SYNERGIES;
      if (synCfg && synCfg.ENABLED && synCfg.ORDER) {
        var actSynCntNow = countActiveSynergies(state);
        var secWinOpenNow = isSecondSynergyWindowOpen(state);
        for (var si = 0; si < synCfg.ORDER.length; si++) {
          var sKey = synCfg.ORDER[si];
          var sSpec = synCfg[sKey];
          if (!sSpec || !sSpec.weapons || sSpec.weapons.indexOf(wKey) === -1) continue;
          var partnerKey = sSpec.weapons[0] === wKey ? sSpec.weapons[1] : sSpec.weapons[0];
          var partnerSpec = wCfg[partnerKey] || {};
          var partnerName = partnerSpec.name || partnerSpec.shortName || partnerKey;
          var selfName = wSpec.name || wSpec.shortName || wKey;
          var partnerLv = (state.weapons && state.weapons[partnerKey]) || 0;
          var isSecondGate = actSynCntNow >= 1;
          var reqLv = isSecondGate
            ? Math.max(sSpec.minLevel || 3, synCfg.SECOND_MIN_LEVEL || 4)
            : (sSpec.minLevel || 3);
          var alreadyActive = !!(state.synergies && state.synergies[sKey]);
          if (alreadyActive) {
            synTag = '⚡ 【' + sSpec.name + '】已共鸣 · 协同增伤中';
          } else if (nextLv >= reqLv && partnerLv >= reqLv) {
            if (isSecondGate && !secWinOpenNow) {
              synTag = '⏳ 第二共鸣【' + sSpec.name + '】配方凑齐 · Boss前(最后45s)解锁';
            } else {
              synTag = '✨ 选此立即激活【' + sSpec.name + '】！';
              synReady = true;
              basePriority += 14;
            }
          } else if (partnerLv === 0) {
            synTag = '🔗 距【' + sSpec.name + '】差：【' + partnerName + '】(未解锁)' + (isSecondGate ? ' · 需双Lv.' + reqLv : '');
          } else if (nextLv < reqLv && partnerLv < reqLv) {
            synTag = '🔗 距【' + sSpec.name + '】差：【' + selfName + '】Lv.' + nextLv + '→' + reqLv + ' + 【' + partnerName + '】Lv.' + partnerLv + '→' + reqLv;
          } else if (nextLv < reqLv) {
            synTag = '🔗 距【' + sSpec.name + '】差：【' + selfName + '】再升 ' + (reqLv - nextLv) + ' 级(至Lv.' + reqLv + ')';
          } else {
            synTag = '🔗 距【' + sSpec.name + '】差：【' + partnerName + '】Lv.' + partnerLv + '→' + reqLv + (isSecondGate && !secWinOpenNow ? '(Boss前解锁)' : '');
          }
          break;
        }
      }

      pushUnique(candidates, {
        id: 'weapon_' + wKey,
        grantKey: 'weapon:' + wKey + ':lv' + nextLv,
        targetLevel: nextLv,
        category: isUnlock ? 'weapon_unlock' : 'weapon_upgrade',
        key: wKey,
        name: wSpec.name,
        badgeText: isUnlock ? (wSpec.tierBadge || '新武器') : (isMaxNext ? '满级觉醒' : (wSpec.isShopSkill ? '流派升阶' : '武器升级')),
        levelText: isUnlock ? 'Lv.1' : (isMaxNext ? 'Lv.' + curLv + ' → MAX' : 'Lv.' + curLv + ' → Lv.' + nextLv),
        desc: isUnlock ? wSpec.unlockDesc : lvInfo.upgradeDesc,
        roleType: 'dps',
        roleTag: isMaxNext ? '满级质变 · 核心输出' : (wSpec.isShopSkill ? '流派绝学 · 核心输出' : (isUnlock ? '新武器 · 核心输出' : '主力升阶 · 核心输出')),
        synergyTag: synTag,
        synergyReady: synReady,
        accentColor: isMaxNext ? '#FFD859' : wSpec.accentColor,
        badgeBg: isMaxNext ? 'rgba(255, 212, 82, 0.22)' : wSpec.badgeBg,
        _isWeapon: true,
        _isOwnedUpgrade: !isUnlock,
        _tierPriority: basePriority
      });
    }

    var pOrder = pCfg.ORDER;
    for (var j = 0; j < pOrder.length; j++) {
      var pKey = pOrder[j];
      var pCurLv = state.passives[pKey] || 0;
      if (pCurLv >= pCfg.MAX_LEVEL) {
        continue;
      }
      var pSpec = pCfg[pKey];
      var pNextLv = pCurLv + 1;

      pushUnique(candidates, {
        id: 'passive_' + pKey,
        grantKey: 'passive:' + pKey + ':lv' + pNextLv,
        targetLevel: pNextLv,
        category: 'passive',
        key: pKey,
        name: pSpec.name,
        badgeText: pSpec.roleType === 'dps_assist' ? '输出被动' : '功能被动',
        levelText: pCurLv === 0 ? 'Lv.1' : 'Lv.' + pCurLv + ' → Lv.' + pNextLv,
        desc: buildPassiveDesc(pSpec),
        roleType: pSpec.roleType || 'utility',
        roleTag: pSpec.roleTag || '',
        accentColor: pSpec.accentColor,
        badgeBg: pSpec.badgeBg,
        _isWeapon: false,
        _tierPriority: pSpec.roleType === 'dps_assist' ? (24 + pNextLv * 4) : (12 + pNextLv * 3)
      });
    }

    shuffleArray(candidates);

    var choiceCount = upgCfg.CHOICE_COUNT;
    var selected = [];
    var bc = cfg.BUILD_CHECK || {};
    var isRescueSource = opts.source === 'weapon_rescue';
    var diag = getBuildDiagnostics(state);
    var earlyDeficitSec = bc.EARLY_DEFICIT_ELAPSED || 55;
    var inWeaponDeficit = !!(bc.ENABLED && (diag.weaponDeficit >= 2 || (state.elapsedTime >= earlyDeficitSec && diag.highestWeaponLv < 3)));

    var ownedWeaponUpgradePool = [];
    var newWeaponPool = [];
    var weaponPool = [];
    var dpsAssistPool = [];
    var utilityPool = [];
    for (var kIdx = 0; kIdx < candidates.length; kIdx++) {
      var cand = candidates[kIdx];
      if (cand._isWeapon) {
        weaponPool.push(cand);
        if (cand._isOwnedUpgrade) {
          ownedWeaponUpgradePool.push(cand);
        } else {
          newWeaponPool.push(cand);
        }
      } else if (cand.roleType === 'dps_assist') {
        dpsAssistPool.push(cand);
      } else {
        utilityPool.push(cand);
      }
    }

    if (isRescueSource) {
      // 武器强化应急宝箱：严格优先给出 3 张高阶主力武器卡（优先推冲 Lv.4~5 质变），武器不足再用攻速被动补齐
      weaponPool.sort(function (a, b) {
        return (b._tierPriority || 0) - (a._tierPriority || 0);
      });
      selected = weaponPool.concat(dpsAssistPool).concat(utilityPool).slice(0, choiceCount);
    } else if (preferHighTier) {
      // 宝箱刷新激励：优先避开原 3 张卡，并按高阶武器/被动权重排序抽取
      var freshPool = [];
      var fallbackPool = [];
      for (var cIdx = 0; cIdx < candidates.length; cIdx++) {
        if (excludeMap[candidates[cIdx].id]) {
          fallbackPool.push(candidates[cIdx]);
        } else {
          freshPool.push(candidates[cIdx]);
        }
      }
      freshPool.sort(function (a, b) {
        return (b._tierPriority || 0) - (a._tierPriority || 0);
      });
      fallbackPool.sort(function (a, b) {
        return (b._tierPriority || 0) - (a._tierPriority || 0);
      });
      var ordered = freshPool.concat(fallbackPool);
      selected = ordered.slice(0, choiceCount);
    } else if (weaponPool.length > 0) {
      // v2.3 选卡权重纠偏：已有 >=2 把武器且未达 Lv.3 时优先保底主力武器升阶、抑制三把 Lv.1 摊薄；武器落后时保底 >=2 张武器卡
      var minWeapons = inWeaponDeficit
        ? Math.min(weaponPool.length, bc.DEFICIT_MIN_WEAPON_CARDS || 2)
        : Math.min(weaponPool.length, bc.NORMAL_MIN_WEAPON_CARDS || 1);
      if (inWeaponDeficit || needFocusMainWeapon) {
        ownedWeaponUpgradePool.sort(function (a, b) {
          return (b._tierPriority || 0) - (a._tierPriority || 0);
        });
        weaponPool.sort(function (a, b) {
          return (b._tierPriority || 0) - (a._tierPriority || 0);
        });
      }
      var pickedIds = Object.create(null);
      if (needFocusMainWeapon && ownedWeaponUpgradePool.length > 0) {
        var focusCount = Math.min(ownedWeaponUpgradePool.length, inWeaponDeficit ? 2 : 1);
        for (var fp = 0; fp < focusCount && selected.length < choiceCount; fp++) {
          selected.push(ownedWeaponUpgradePool[fp]);
          pickedIds[ownedWeaponUpgradePool[fp].id] = true;
        }
      }
      for (var wp = 0; wp < weaponPool.length && selected.length < minWeapons && selected.length < choiceCount; wp++) {
        if (!pickedIds[weaponPool[wp].id]) {
          selected.push(weaponPool[wp]);
          pickedIds[weaponPool[wp].id] = true;
        }
      }
      var restPool = [];
      var newUnlockInRest = 0;
      for (var wr = 0; wr < weaponPool.length; wr++) {
        if (pickedIds[weaponPool[wr].id]) continue;
        // 主力纠偏期间至多允许 1 张新武器解锁进入剩余池，避免挤掉升阶与攻速被动
        if (needFocusMainWeapon && !weaponPool[wr]._isOwnedUpgrade) {
          if (newUnlockInRest >= 1) continue;
          newUnlockInRest += 1;
        }
        restPool.push(weaponPool[wr]);
      }
      for (var dp = 0; dp < dpsAssistPool.length; dp++) {
        restPool.push(dpsAssistPool[dp]);
      }
      // 武器落后时至多允许 1 张功能/生存被动进入候选，避免纯被动连刷
      var utilLimit = inWeaponDeficit ? 1 : utilityPool.length;
      for (var up = 0; up < utilLimit && up < utilityPool.length; up++) {
        restPool.push(utilityPool[up]);
      }
      shuffleArray(restPool);
      for (var rp = 0; rp < restPool.length && selected.length < choiceCount; rp++) {
        selected.push(restPool[rp]);
        pickedIds[restPool[rp].id] = true;
      }
      // 兜底补齐（若剩余候选不足 3 张）
      for (var nr = 0; nr < newWeaponPool.length && selected.length < choiceCount; nr++) {
        if (!pickedIds[newWeaponPool[nr].id]) {
          selected.push(newWeaponPool[nr]);
          pickedIds[newWeaponPool[nr].id] = true;
        }
      }
      for (var up2 = utilLimit; up2 < utilityPool.length && selected.length < choiceCount; up2++) {
        selected.push(utilityPool[up2]);
      }
      shuffleArray(selected);
    } else {
      selected = candidates.slice(0, choiceCount);
    }

    // 候选不足 3 张时：仅在非满血状态下允许出现至多 1 张应急回血卡；其余空位用不重复的终局可叠加增益卡补齐
    if (selected.length < choiceCount) {
      var selectedIds = Object.create(null);
      for (var s = 0; s < selected.length; s++) {
        selectedIds[selected[s].id] = true;
      }

      var egSpecs = upgCfg.ENDGAME_CARDS ? upgCfg.ENDGAME_CARDS.slice() : [];
      shuffleArray(egSpecs);

      var player = state.player;
      var isDamaged = player && player.hp < player.maxHp - 0.5;
      var allCoreMaxed = candidates.length === 0;

      // 未全满级且掉血时，可补 1 张应急小鱼干；全满级或满血时，全部提供终局可叠加增益卡
      if (!allCoreMaxed && isDamaged && selected.length < choiceCount) {
        var fb = upgCfg.FALLBACK_CARD;
        if (!selectedIds[fb.id]) {
          selectedIds[fb.id] = true;
          selected.push({
            id: fb.id,
            category: 'fallback_heal',
            key: 'fallback_heal',
            name: fb.name,
            badgeText: fb.badgeText,
            levelText: '+' + upgCfg.FALLBACK_HEAL_AMOUNT + ' HP',
            desc: fb.desc,
            accentColor: fb.accentColor,
            badgeBg: 'rgba(99, 230, 154, 0.16)'
          });
        }
      }

      for (var eIdx = 0; eIdx < egSpecs.length && selected.length < choiceCount; eIdx++) {
        var eg = egSpecs[eIdx];
        if (selectedIds[eg.id]) {
          continue;
        }
        selectedIds[eg.id] = true;
        var levelLabel = eg.damagePct
          ? '全伤 +' + eg.damagePct + '%'
          : (eg.atkSpeedPct ? '攻速 +' + eg.atkSpeedPct + '%' : '生命 +' + eg.maxHpFlat);
        selected.push({
          id: eg.id,
          category: 'endgame_buff',
          key: eg.key,
          name: eg.name,
          badgeText: eg.badgeText || '终局强化',
          levelText: levelLabel,
          desc: eg.desc,
          accentColor: eg.accentColor,
          badgeBg: 'rgba(255, 198, 86, 0.18)',
          buffSpec: eg
        });
      }
    }

    // v1.9.1 低血量宝箱三选一保底：当玩家血量 < 45% 时，保底包含 1 张高性价比回复或生命卡
    var chestGuarantee = cfg.CHEST && cfg.CHEST.LOW_HP_GUARANTEE;
    var pRef = state && state.player;
    var hpRatio = pRef && pRef.maxHp > 0 ? pRef.hp / pRef.maxHp : 1;
    if (
      opts.source === 'chest' &&
      chestGuarantee &&
      chestGuarantee.ENABLED &&
      hpRatio < chestGuarantee.HP_RATIO_THRESHOLD &&
      selected.length > 0
    ) {
      var hasSustainCard = false;
      for (var sc = 0; sc < selected.length; sc++) {
        var sCard = selected[sc];
        if (
          sCard.id === 'passive_maxHp' ||
          sCard.id === 'endgame_feast' ||
          sCard.category === 'fallback_heal' ||
          sCard.category === 'chest_heal'
        ) {
          hasSustainCard = true;
          break;
        }
      }

      if (!hasSustainCard && chestGuarantee.HEAL_CARD) {
        var hc = chestGuarantee.HEAL_CARD;
        var tBonH = getTalentMilestoneBonuses(state);
        var estHeal = Math.max(hc.minHealFlat || 40, Math.round((pRef ? pRef.maxHp : 100) * (hc.healRatio || 0.35))) + (tBonH.chestHealBonus || 0);
        var extraMaxTxt = hc.maxHpFlat ? ('，且最大生命 +' + hc.maxHpFlat) : '';
        var sustainCard = {
          id: hc.id,
          category: 'chest_heal',
          key: hc.key || 'fallback_heal',
          name: hc.name,
          badgeText: hc.badgeText || '低血保底',
          levelText: '+' + estHeal + ' HP',
          desc: '立即回复 ' + estHeal + ' 生命' + extraMaxTxt + '，稳住续航状态',
          accentColor: hc.accentColor || '#63E69A',
          badgeBg: hc.badgeBg || 'rgba(99, 230, 154, 0.20)',
          healSpec: hc
        };
        if (selected.length >= choiceCount) {
          selected[choiceCount - 1] = sustainCard;
        } else {
          selected.push(sustainCard);
        }
      }
    }

    // P1 最终卡池去重闸门：确保单次三选一内零同 ID / 同 grantKey 重复，且绝不包含已发放过的同武器同等级
    var dedupSelected = [];
    var finalSeenId = Object.create(null);
    var finalSeenGrant = Object.create(null);
    for (var ds = 0; ds < selected.length; ds++) {
      var dc = selected[ds];
      if (!dc || !dc.id || finalSeenId[dc.id]) continue;
      if (dc.grantKey && (grantedKeys[dc.grantKey] || finalSeenGrant[dc.grantKey])) continue;
      finalSeenId[dc.id] = true;
      if (dc.grantKey) finalSeenGrant[dc.grantKey] = true;
      dedupSelected.push(dc);
    }
    return dedupSelected;
  }

  function applyUpgradeChoice(state, choice) {
    if (!choice) {
      return;
    }
    var progAudit = ensureUpgradeAudit(state);

    if (choice.category === 'weapon_unlock' || choice.category === 'weapon_upgrade') {
      var prevWLv = (state.weapons && state.weapons[choice.key]) || 0;
      var expectWLv = prevWLv + 1;
      var wGrantKey = 'weapon:' + choice.key + ':lv' + expectWLv;
      if (progAudit && progAudit.grantedCardKeys[wGrantKey]) {
        progAudit.upgradeAuditViolations += 1;
        return;
      }
      if (choice.targetLevel !== undefined && choice.targetLevel !== expectWLv) {
        // 防过期旧卡重复发放同武器同等级
        if (progAudit) progAudit.upgradeAuditViolations += 1;
        return;
      }
      var newWLv = Game.Combat.upgradeWeapon(state, choice.key);
      if (progAudit && newWLv === expectWLv) {
        progAudit.grantedCardKeys[wGrantKey] = true;
        progAudit.upgradeAuditLog.push({
          grantKey: wGrantKey,
          kind: 'weapon',
          key: choice.key,
          prevLv: prevWLv,
          nextLv: newWLv,
          time: Math.round(((state && state.elapsedTime) || 0) * 10) / 10
        });
      }
      checkWeaponSynergies(state);
    } else if (choice.category === 'passive') {
      var pCfg = Game.CONFIG.PASSIVES;
      var cur = state.passives[choice.key] || 0;
      var expectPLv = cur + 1;
      var pGrantKey = 'passive:' + choice.key + ':lv' + expectPLv;
      if (progAudit && progAudit.grantedCardKeys[pGrantKey]) {
        progAudit.upgradeAuditViolations += 1;
        return;
      }
      if (choice.targetLevel !== undefined && choice.targetLevel !== expectPLv) {
        if (progAudit) progAudit.upgradeAuditViolations += 1;
        return;
      }
      if (cur < pCfg.MAX_LEVEL) {
        state.passives[choice.key] = expectPLv;
        if (progAudit) {
          progAudit.grantedCardKeys[pGrantKey] = true;
          progAudit.upgradeAuditLog.push({
            grantKey: pGrantKey,
            kind: 'passive',
            key: choice.key,
            prevLv: cur,
            nextLv: expectPLv,
            time: Math.round(((state && state.elapsedTime) || 0) * 10) / 10
          });
        }
        var healDelta = choice.key === 'maxHp' ? pCfg.maxHp.perLevelFlat : 0;
        recalcPlayerStats(state, healDelta);
      }
    } else if (choice.category === 'fallback_heal') {
      var heal = Game.CONFIG.UPGRADE.FALLBACK_HEAL_AMOUNT;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
    } else if (choice.category === 'chest_heal') {
      var hcSpec = choice.healSpec || (Game.CONFIG.CHEST && Game.CONFIG.CHEST.LOW_HP_GUARANTEE && Game.CONFIG.CHEST.LOW_HP_GUARANTEE.HEAL_CARD);
      if (hcSpec) {
        if (hcSpec.maxHpFlat) {
          if (!state.endgameBuffs) {
            state.endgameBuffs = { damagePct: 0, atkSpeedPct: 0, maxHpFlat: 0 };
          }
          state.endgameBuffs.maxHpFlat += hcSpec.maxHpFlat;
          recalcPlayerStats(state, 0);
        }
        var healAmt = Math.max(
          hcSpec.minHealFlat || 40,
          Math.round(state.player.maxHp * (hcSpec.healRatio || 0.35))
        );
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + healAmt);
      }
    } else if (choice.category === 'endgame_buff') {
      if (!state.endgameBuffs) {
        state.endgameBuffs = { damagePct: 0, atkSpeedPct: 0, maxHpFlat: 0 };
      }
      var spec = choice.buffSpec;
      if (!spec) {
        var list = Game.CONFIG.UPGRADE.ENDGAME_CARDS || [];
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === choice.id || list[i].key === choice.key) {
            spec = list[i];
            break;
          }
        }
      }
      if (spec) {
        if (spec.damagePct) {
          state.endgameBuffs.damagePct += spec.damagePct;
        }
        if (spec.atkSpeedPct) {
          state.endgameBuffs.atkSpeedPct += spec.atkSpeedPct;
        }
        if (spec.maxHpFlat) {
          state.endgameBuffs.maxHpFlat += spec.maxHpFlat;
        }
        recalcPlayerStats(state, 0);
        if (spec.fullHeal) {
          state.player.hp = state.player.maxHp;
        }
      }
    }
  }

  Game.Combat = {
    AI_STATE: AI_STATE,
    GEM_STATE: GEM_STATE,

    init: function () {
      var cfg = Game.CONFIG;
      var poolCfg = cfg.POOL;
      var gridCfg = cfg.GRID;

      enemyPool = new Game.ObjectPool(createEnemy, resetEnemy, poolCfg.ENEMY_INITIAL_CAPACITY);
      projectilePool = new Game.ObjectPool(createProjectile, resetProjectile, poolCfg.PROJECTILE_INITIAL_CAPACITY);
      bossProjectilePool = new Game.ObjectPool(createBossProjectile, resetBossProjectile, poolCfg.BOSS_PROJECTILE_INITIAL_CAPACITY || 28);
      groundEffectPool = new Game.ObjectPool(createGroundEffect, resetGroundEffect, poolCfg.GROUND_EFFECT_INITIAL_CAPACITY);
      groundZonePool = new Game.GroundZonePool(poolCfg.GROUND_ZONE_MAX_CAPACITY);
      meteorPool = new Game.ObjectPool(createMeteor, resetMeteor, poolCfg.METEOR_INITIAL_CAPACITY);
      thunderStrikePool = new Game.ObjectPool(createThunderStrike, resetThunderStrike, poolCfg.THUNDER_STRIKE_INITIAL_CAPACITY);
      lightningPool = new Game.ObjectPool(createLightningBolt, resetLightningBolt, poolCfg.LIGHTNING_INITIAL_CAPACITY);
      particlePool = new Game.ObjectPool(createParticle, resetParticle, poolCfg.PARTICLE_INITIAL_CAPACITY);
      expGemPool = new Game.ObjectPool(createExpGem, resetExpGem, poolCfg.EXP_GEM_INITIAL_CAPACITY);
      potionPool = new Game.ObjectPool(createPotion, resetPotion, poolCfg.POTION_INITIAL_CAPACITY);
      chestPool = new Game.ObjectPool(createChest, resetChest, poolCfg.CHEST_INITIAL_CAPACITY);
      floatingTextPool = new Game.ObjectPool(createFloatingText, resetFloatingText, poolCfg.FLOATING_TEXT_INITIAL_CAPACITY);

      enemyGrid = new Game.SpatialHashGrid(
        gridCfg.CELL_SIZE,
        gridCfg.TABLE_SIZE,
        gridCfg.QUERY_BUFFER_CAPACITY
      );

      sepQueryBuf = new Array(gridCfg.QUERY_BUFFER_CAPACITY);
      sepQueryBuf.length = 0;
      weaponQueryBuf = new Array(gridCfg.QUERY_BUFFER_CAPACITY);
      weaponQueryBuf.length = 0;
      aoeQueryBuf = new Array(gridCfg.QUERY_BUFFER_CAPACITY);
      aoeQueryBuf.length = 0;
      mergePickBuf = new Array(cfg.EXP.MERGE_BATCH_SIZE);
      mergePickBuf.length = 0;

      nextEnemyId = 1;
      nextGemOrder = 1;
      nextPotionOrder = 1;
      nextChestOrder = 1;
      lightningVisitStamp = 1;
      spawnAccumulator = 0;
      activeOrbitSwordCount = 0;
      lowPerfMode = false;
    },

    reset: function (state) {
      if (enemyPool) enemyPool.releaseAll();
      if (projectilePool) projectilePool.releaseAll();
      if (groundEffectPool) groundEffectPool.releaseAll();
      if (groundZonePool) groundZonePool.releaseAll();
      if (meteorPool) meteorPool.releaseAll();
      if (thunderStrikePool) thunderStrikePool.releaseAll();
      if (lightningPool) lightningPool.releaseAll();
      if (particlePool) particlePool.releaseAll();
      if (expGemPool) expGemPool.releaseAll();
      if (potionPool) potionPool.releaseAll();
      if (chestPool) chestPool.releaseAll();
      if (floatingTextPool) floatingTextPool.releaseAll();
      if (enemyGrid) enemyGrid.clear();
      nextEnemyId = 1;
      nextGemOrder = 1;
      nextPotionOrder = 1;
      nextChestOrder = 1;
      spawnAccumulator = 0;
      activeOrbitSwordCount = 0;
      lowPerfMode = false;

      if (Game.Audio) {
        Game.Audio.resetCombo();
      }

      if (state) {
        var stageCfg = getStageConfig(state);
        if (state.camera) {
          state.camera.shakeTimer = 0;
          state.camera.shakeDuration = 0;
          state.camera.shakeIntensity = 0;
        }
        if (state.combat) {
          state.combat.activeEnemyCount = 0;
          state.combat.activeGemCount = 0;
          state.combat.targetEnemyCount = Game.CONFIG.SPAWN.START_TARGET_COUNT;
          state.combat.killCount = 0;
        }
        if (state.endgameBuffs) {
          state.endgameBuffs.damagePct = 0;
          state.endgameBuffs.atkSpeedPct = 0;
          state.endgameBuffs.maxHpFlat = 0;
        } else {
          state.endgameBuffs = { damagePct: 0, atkSpeedPct: 0, maxHpFlat: 0 };
        }
        if (state.ultimate) {
          state.ultimate.cooldownTimer = 0;
          state.ultimate.phase = 'idle';
          state.ultimate.timer = 0;
          state.ultimate.duration = 0;
          state.ultimate.angularVel = 0;
          state.ultimate.tickTimer = 0;
          state.ultimate.sparkAccum = 0;
          state.ultimate.historyCount = 0;
        }
        if (state.chest) {
          state.chest.timer = 0;
          state.chest.ready = false;
          state.chest.pendingOpens = 0;
          state.chest.weaponRescuePendingOpens = 0;
          state.chest.rerollUsed = 0;
        }
        expCompFracAccum = 0;
        lowHpKillPity = 0;
        lowHpFishCooldown = 0;
        if (state.progression) {
          state.progression.level = Game.CONFIG.EXP.START_LEVEL;
          state.progression.exp = 0;
          state.progression.expToNext = getExpForLevel(Game.CONFIG.EXP.START_LEVEL);
          state.progression.pendingLevelUps = 0;
          state.progression.grantedCardKeys = Object.create(null);
          state.progression.upgradeAuditLog = [];
          state.progression.upgradeAuditViolations = 0;
        }
        if (bossProjectilePool) bossProjectilePool.releaseAll();
        if (state.boss) {
          var scaledBossHp = Math.round(Game.CONFIG.BOSS.MAX_HP * (stageCfg ? stageCfg.bossHpMult : 1));
          state.boss.name = stageCfg ? stageCfg.bossName : Game.CONFIG.BOSS.NAME;
          state.boss.active = false;
          state.boss.warned = false;
          state.boss.spawned = false;
          state.boss.defeated = false;
          state.boss.duelMode = false;
          state.boss.victoryDelayTimer = 0;
          state.boss.entity = null;
          state.boss.phase = 1;
          state.boss.hp = scaledBossHp;
          state.boss.maxHp = scaledBossHp;
          state.boss.playerDamageTaken = 0;
          state.boss.maxSingleHitRatio = 0;
          state.boss.maxBurstInWindowRatio = 0;
          state.boss.bannerTitle = '';
          state.boss.bannerSubtitle = '';
          state.boss.bannerTimer = 0;
          state.boss.bannerTone = 'spawn';
        }
        resetHurtWindowLog();
        gemPeriodicSweepTimer = 0;
        paceFloorCheckTimer = 0;
        gemAutoVacuumCooldown = 0;
        highDensityMode = false;
        combatFrameId = 0;
        if (groundZonePool && groundZonePool.setDynamicLimits) {
          groundZonePool.setDynamicLimits(Game.CONFIG.POOL.GROUND_ZONE_MAX_CAPACITY || 10, 0);
        }
        if (state.perf) {
          state.perf.highDensityMode = false;
        }
        if (state.revive) {
          state.revive.usedCount = 0;
        }
        if (state.evolution) {
          var firstStage = Game.CONFIG.EVOLUTION_STAGES[0];
          var resetSkinSpec = getEquippedSkinSpec(state);
          var firstFormTitle = (resetSkinSpec && resetSkinSpec.tierNames && resetSkinSpec.tierNames[0]) || (firstStage ? firstStage.name : '');
          state.evolution.prevStageIndex = 0;
          state.evolution.stageIndex = 0;
          state.evolution.stageName = firstFormTitle;
          state.evolution.bannerTitle = '';
          state.evolution.bannerSubtitle = '';
          state.evolution.bannerTimer = 0;
          state.evolution.transitionDuration = 0;
          state.evolution.transitionTimer = 0;
        }
        state.synergies = { stormFlame: false, frostBlade: false, bladeChakram: false, starLotus: false };
        state._secondSynWindowChecked = false;
        state.bannerSlot = { active: null, queue: [] };
        state.eliteWaves = { triggeredMask: 0, bossEscortSpawned: false, hsSupplyMask: 0 };
        if (state.combat) {
          state.combat.bossReinforceTimer = undefined;
          state.combat.spawnTelemetry = null;
          state.combat.eliteChestsDropped = 0;
          state.combat.postReviveBridgeTimer = 0;
        }
        var sbReset = getStarMilestoneBonuses(state);
        if (state.weapons && sbReset.startSwordLv > (state.weapons.orbitSword || 0)) {
          state.weapons.orbitSword = sbReset.startSwordLv;
        }
        syncStartingGrantedCards(state);
        recalcPlayerStats(state, 0);
        if (state.player) {
          state.player.hp = state.player.maxHp;
        }
      }
    },

    update: function (dt, state) {
      combatFrameId += 1;
      if (state && state.player) {
        lastFramePlayerX = state.player.x;
        lastFramePlayerY = state.player.y;
        lastFramePlayerStageIdx = (state.evolution && state.evolution.stageIndex) || 0;
      }
      if (lowHpFishCooldown > 0) {
        lowHpFishCooldown -= dt;
        if (lowHpFishCooldown < 0) lowHpFishCooldown = 0;
      }
      if (state && state.combat && state.combat.postReviveBridgeTimer > 0) {
        state.combat.postReviveBridgeTimer = Math.max(0, state.combat.postReviveBridgeTimer - dt);
      }
      if (state && state.boss && state.boss.active && state.boss.entity && state.boss.entity.active) {
        var bEnt = state.boss.entity;
        var bossCfgU = Game.CONFIG.BOSS || {};
        var bMaxRatio = bossCfgU.MAX_DPS_RATIO_PER_SEC || 0.022;
        if (bEnt.secDamageAccum > 0) {
          var s1PaceU = bossCfgU.STAGE1_PACE;
          var execCfgU = bossCfgU.EXECUTE_SURGE || {};
          var burstCfgU = (bossCfgU.PHASE2 && bossCfgU.PHASE2.BURST_WINDOW) || {};
          var curStageU = (state.meta && state.meta.currentStage) || 1;
          var isS1U = !!(curStageU === 1 && s1PaceU && s1PaceU.ENABLED);
          var hpRatioU = bEnt.maxHp > 0 ? bEnt.hp / bEnt.maxHp : 1;
          var execThreshU = (isS1U && s1PaceU.EXECUTE_HP_RATIO) ? s1PaceU.EXECUTE_HP_RATIO : (execCfgU.HP_RATIO_THRESHOLD || 0.18);
          var drainMult = (isS1U && s1PaceU.DPS_BUCKET_MULT) ? s1PaceU.DPS_BUCKET_MULT : 1.0;
          if (execCfgU.ENABLED && hpRatioU <= execThreshU) {
            drainMult = (isS1U && s1PaceU.EXECUTE_BUCKET_MULT) ? s1PaceU.EXECUTE_BUCKET_MULT : (execCfgU.BUCKET_CAP_MULT || 2.10);
          } else if (burstCfgU.ENABLED && bEnt.exposeTimer > 0) {
            drainMult *= (burstCfgU.BUCKET_CAP_MULT || 1.45);
          }
          bEnt.secDamageAccum = Math.max(0, bEnt.secDamageAccum - bEnt.maxHp * bMaxRatio * drainMult * dt);
        }
        if (bEnt.phase2ArmorTimer > 0) {
          bEnt.phase2ArmorTimer = Math.max(0, bEnt.phase2ArmorTimer - dt);
        }
        if (bEnt.exposeTimer > 0) {
          bEnt.exposeTimer = Math.max(0, bEnt.exposeTimer - dt);
        }
        state.boss.exposeTimer = bEnt.exposeTimer || 0;
      }
      lowPerfMode = !!(state.perf && state.perf.lowPerfMode);
      updateHighDensityState(state);
      var weaponDt = dt;
      if (state.combat && state.combat.eliteFrenzyTimer > 0) {
        state.combat.eliteFrenzyTimer = Math.max(0, state.combat.eliteFrenzyTimer - dt);
        var frenzyAtk = (Game.CONFIG.ELITE_WAVES && Game.CONFIG.ELITE_WAVES.KILL_REWARD && Game.CONFIG.ELITE_WAVES.KILL_REWARD.FRENZY_ATK_SPEED_BONUS) || 0.15;
        weaponDt = dt * (1 + frenzyAtk);
      }
      updateTimers(dt, state);
      updateSpawner(dt, state);
      rebuildEnemyGrid();
      updateWeapons(weaponDt, state);
      updateUltimateLaser(dt, state);
      updateGroundZones(dt, state);
      updateEnemyStatusEffects(dt, state);
      updateEnemies(dt, state);
      updateBossProjectiles(dt, state);
      // v2.23 P1-4：若本帧已致死（hp <= 0），严禁同帧继续拾取药水/经验/宝箱导致「僵尸回血」或复活 HP 错乱
      if (state.player && state.player.hp > 0) {
        updateExpGems(dt, state);
        updatePotions(dt, state);
        updateChests(dt, state);
      }
      updateEffects(dt);
      updateHighDensityState(state);
      state.combat.activeEnemyCount = enemyPool.activeCount;
      state.combat.activeGemCount = expGemPool.activeCount;
    },

    triggerUltimate: triggerUltimate,
    triggerScreenShake: triggerScreenShake,
    revivePlayer: revivePlayer,
    spawnBoss: spawnBoss,
    damageEnemy: damageEnemy,
    getStageConfig: getStageConfig,
    getEffectiveStageScalers: getEffectiveStageScalers,
    getPlayerAtkMult: getPlayerAtkMult,
    getExpForLevel: getExpForLevel,
    grantPlayerExp: grantPlayerExp,
    resolveEvolutionStageIndex: resolveEvolutionStageIndex,
    checkAndTriggerEvolution: checkAndTriggerEvolution,
    spawnExpGem: spawnExpGem,
    spawnPotion: spawnPotion,
    spawnChest: spawnChest,
    spawnFootstepDust: spawnFootstepDust,
    spawnFloatingText: spawnFloatingText,
    recalcPlayerStats: recalcPlayerStats,
    rollUpgradeChoices: rollUpgradeChoices,
    applyUpgradeChoice: applyUpgradeChoice,
    applyMergedBonusLevels: function (state, extraLevels) {
      var applied = [];
      var count = Math.max(0, parseInt(extraLevels, 10) || 0);
      for (var i = 0; i < count; i++) {
        var picks = rollUpgradeChoices(state, { source: 'levelup' });
        if (!picks || picks.length === 0) break;
        // v2.25 P0-3：按玩家当前已投资方向顺延自动强化（不替随机流派代打成全满武器，保留构筑策略分化）
        var chosen = picks[0];
        var bestScore = -999;
        for (var pi = 0; pi < picks.length; pi++) {
          var cand = picks[pi];
          var curOwnedLv = cand._isWeapon
            ? ((state.weapons && state.weapons[cand.key]) || 0)
            : ((state.passives && state.passives[cand.key]) || 0);
          var score = curOwnedLv * 12 + (cand._isOwnedUpgrade ? 8 : 0) + Math.random() * 14;
          if (score > bestScore) {
            bestScore = score;
            chosen = cand;
          }
        }
        applyUpgradeChoice(state, chosen);
        applied.push(chosen.name || chosen.key);
      }
      if (applied.length > 0 && state && state.player) {
        spawnFloatingText(
          state.player.x,
          state.player.y - 44,
          '✨ 合并连升 +' + applied.length + ' 级',
          'crit',
          0,
          0
        );
      }
      return applied;
    },
    applyBudgetAutoReward: function (state, count, source) {
      var applied = [];
      var n = Math.max(1, parseInt(count, 10) || 1);
      var src = source || 'levelup';
      for (var i = 0; i < n; i++) {
        var picks = rollUpgradeChoices(state, { source: src });
        if (!picks || picks.length === 0) break;
        // 追随玩家当前投资偏好（不越俎代庖帮随机选卡强行拉满武器）
        var chosen = picks[0];
        var bestScore = -999;
        for (var pi = 0; pi < picks.length; pi++) {
          var cand = picks[pi];
          var curOwnedLv = cand._isWeapon
            ? ((state.weapons && state.weapons[cand.key]) || 0)
            : ((state.passives && state.passives[cand.key]) || 0);
          var score = curOwnedLv * 10 + Math.random() * 18;
          if (score > bestScore) {
            bestScore = score;
            chosen = cand;
          }
        }
        applyUpgradeChoice(state, chosen);
        applied.push((chosen.name || chosen.key) + (chosen.levelText ? ' ' + chosen.levelText : ''));
      }
      if (applied.length > 0 && state && state.player) {
        var label = applied.length === 1 ? ('⚡ 自动强化：' + applied[0]) : ('⚡ 自动连升 ×' + applied.length);
        spawnFloatingText(state.player.x, state.player.y - 46, label, 'crit', 0, 0);
      }
      return applied;
    },
    enqueueTopBanner: enqueueTopBanner,
    clearAllBossDangerOnDeath: clearAllBossDangerOnDeath,
    countActiveSynergies: countActiveSynergies,
    isSecondSynergyWindowOpen: isSecondSynergyWindowOpen,
    getUpgradePoolAudit: function (state) {
      var p = (state && state.progression) || {};
      return {
        grantedCount: p.grantedCardKeys ? Object.keys(p.grantedCardKeys).length : 0,
        grantedKeys: p.grantedCardKeys ? Object.keys(p.grantedCardKeys) : [],
        log: Array.isArray(p.upgradeAuditLog) ? p.upgradeAuditLog.slice() : [],
        violations: p.upgradeAuditViolations || 0
      };
    },
    getBuildDiagnostics: getBuildDiagnostics,
    getStarMilestoneBonuses: getStarMilestoneBonuses,
    getTalentMilestoneBonuses: getTalentMilestoneBonuses,
    checkWeaponSynergies: checkWeaponSynergies,

    upgradeWeapon: function (state, weaponKey) {
      var maxLv = Game.CONFIG.WEAPONS.MAX_LEVEL;
      var cur = state.weapons[weaponKey] || 0;
      if (cur < maxLv) {
        state.weapons[weaponKey] = cur + 1;
        if (cur === 0) {
          if (weaponKey === 'chainLightning') state.weaponState.lightningTimer = 0.2;
          if (weaponKey === 'frostNova') state.weaponState.frostTimer = 0.25;
          if (weaponKey === 'fireball') state.weaponState.fireballTimer = 0.2;
          if (weaponKey === 'goldChakram') state.weaponState.chakramTimer = 0.15;
          if (weaponKey === 'starTalisman') state.weaponState.talismanTimer = 0.15;
          if (weaponKey === 'jadeLotus') state.weaponState.lotusTimer = 0.20;
        }
      }
      return state.weapons[weaponKey];
    },

    getEnemyPool: function () { return enemyPool; },
    getProjectilePool: function () { return projectilePool; },
    getBossProjectilePool: function () { return bossProjectilePool; },
    getGroundEffectPool: function () { return groundEffectPool; },
    getGroundZonePool: function () { return groundZonePool; },
    getMeteorPool: function () { return meteorPool; },
    getThunderStrikePool: function () { return thunderStrikePool; },
    getLightningPool: function () { return lightningPool; },
    getParticlePool: function () { return particlePool; },
    getExpGemPool: function () { return expGemPool; },
    getPotionPool: function () { return potionPool; },
    getChestPool: function () { return chestPool; },
    getFloatingTextPool: function () { return floatingTextPool; },
    getEnemyGrid: function () { return enemyGrid; },
    getOrbitSwords: function () { return orbitSwords; },
    getActiveOrbitSwordCount: function () { return activeOrbitSwordCount; },
    getActiveEnemyCount: function () { return enemyPool ? enemyPool.activeCount : 0; }
  };
})(window.Game = window.Game || {});
