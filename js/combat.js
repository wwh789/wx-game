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
    DASH: 2
  };

  var GEM_STATE = {
    IDLE: 0,
    RECOIL: 1,
    PULL: 2
  };

  var MAX_LIGHTNING_NODES = 12;
  var MAX_ORBIT_SWORDS = 8;

  // 对象池与空间哈希网格
  var enemyPool = null;
  var projectilePool = null;
  var groundEffectPool = null;
  var lightningPool = null;
  var particlePool = null;
  var expGemPool = null;
  var potionPool = null;
  var floatingTextPool = null;
  var enemyGrid = null;

  var nextEnemyId = 1;
  var nextGemOrder = 1;
  var nextPotionOrder = 1;
  var lightningVisitStamp = 1;
  var spawnAccumulator = 0;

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

  // 预分配环绕飞剑实时世界坐标（供第 6 层渲染直接读取）
  var orbitSwords = [];
  for (var sw = 0; sw < MAX_ORBIT_SWORDS; sw++) {
    orbitSwords.push({ active: false, x: 0, y: 0, angle: 0, length: 28, orbitRadius: 84, scale: 1.7 });
  }
  var activeOrbitSwordCount = 0;

  // ---- 经验曲线与等级辅助 ----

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
    if (value >= expCfg.LARGE_VALUE_THRESHOLD) {
      return 2;
    }
    if (value >= expCfg.MEDIUM_VALUE_THRESHOLD) {
      return 1;
    }
    return 0;
  }

  // ---- 对象池工厂与重置函数 ----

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
      aiState: AI_STATE.CHASE,
      aiTimer: 0,
      chargeCooldown: 0,
      chargeDirX: 0,
      chargeDirY: 0,
      telegraphStartX: 0,
      telegraphStartY: 0,
      telegraphEndX: 0,
      telegraphEndY: 0,
      telegraphProgress: 0
    };
  }

  function resetEnemy(e) {
    e._gridQueryStamp = 0;
    e._lightningStamp = 0;
    e.id = nextEnemyId++;
    e.vx = 0;
    e.vy = 0;
    e.knockVx = 0;
    e.knockVy = 0;
    e.facingSign = 1;
    e.hitFlash = 0;
    e.swordHitTimer = 0;
    e.slowTimer = 0;
    e.slowFactor = 1;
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
      trailTimer: 0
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
      shardsSpawned: false
    };
  }

  function resetGroundEffect(g) {
    g.timer = 0;
    g.shardsSpawned = false;
  }

  function createLightningBolt() {
    return {
      active: false,
      _poolIndex: -1,
      nodesX: new Float32Array(MAX_LIGHTNING_NODES),
      nodesY: new Float32Array(MAX_LIGHTNING_NODES),
      nodeCount: 0,
      timer: 0,
      duration: 0.24,
      seed: 0
    };
  }

  function resetLightningBolt(b) {
    b.nodeCount = 0;
    b.timer = 0;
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
      shape: 'circle', // 'circle' | 'diamond'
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
    ptn.vx = 0;
    ptn.vy = 0;
    ptn.healAmount = Game.CONFIG.POTION.HEAL_AMOUNT;
    ptn.spawnOrder = nextPotionOrder++;
    ptn.bobPhase = Math.random() * TWO_PI;
    ptn.magnetState = GEM_STATE.IDLE;
    ptn.magnetTimer = 0;
    ptn.pullSpeed = 0;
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
      kind: 'normal', // 'normal' | 'crit' | 'ultimate' | 'heal'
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
    ft.life = 0;
    ft.maxLife = Game.CONFIG.DAMAGE_TEXT.LIFETIME;
  }

  // ---- 震屏、对象池飘字与回血药生成 ----

  function triggerScreenShake(state, intensity, duration) {
    if (!state || !state.camera) {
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

  function spawnFloatingText(x, y, text, kind, sideSign) {
    if (!floatingTextPool) {
      return null;
    }
    var dtCfg = Game.CONFIG.DAMAGE_TEXT;
    var maxCap = Game.CONFIG.POOL.FLOATING_TEXT_INITIAL_CAPACITY;
    if (floatingTextPool.activeCount >= maxCap) {
      // 满池时复用最旧一条，杜绝每帧 new 对象
      floatingTextPool.release(floatingTextPool.items[0]);
    }

    var ft = floatingTextPool.acquire();
    var k = kind || 'normal';
    var dirX = sideSign ? (sideSign > 0 ? 1 : -1) : (Math.random() < 0.5 ? -1 : 1);
    var driftSpeed = dtCfg.DRIFT_VX_MIN + Math.random() * (dtCfg.DRIFT_VX_MAX - dtCfg.DRIFT_VX_MIN);

    ft.x = x + dirX * (4 + Math.random() * 6);
    ft.y = y;
    ft.vx = dirX * driftSpeed;
    ft.text = text;
    ft.kind = k;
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

  function spawnPotion(x, y) {
    if (!potionPool) {
      return null;
    }
    var pCfg = Game.CONFIG.POTION;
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
    ptn.healAmount = pCfg.HEAL_AMOUNT;
    return ptn;
  }

  // ---- 粒子与底层特效生成 ----

  function spawnSparkBurst(x, y, count, color, speedMin, speedMax) {
    var fxCfg = Game.CONFIG.EFFECTS;
    var maxCap = Game.CONFIG.POOL.PARTICLE_INITIAL_CAPACITY;
    var sMin = speedMin !== undefined ? speedMin : fxCfg.PARTICLE_SPEED_MIN;
    var sMax = speedMax !== undefined ? speedMax : fxCfg.PARTICLE_SPEED_MAX;

    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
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

  function spawnGroundEffect(kind, x, y, maxRadius, duration) {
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
    return g;
  }

  // ---- 经验豆掉落、自动合豆与两阶段磁吸拾取 ----

  /**
   * 地面经验豆超出 MAX_GROUND_GEMS 上限时，挑选最旧的若干颗未吸取小豆子合并为 1 颗高经验大豆子（无 GC）
   */
  function mergeOldestExpGems(extraExpValue) {
    var expCfg = Game.CONFIG.EXP;
    var batchSize = expCfg.MERGE_BATCH_SIZE;
    var items = expGemPool.items;
    var count = expGemPool.activeCount;

    mergePickBuf.length = 0;

    // 扫描找最旧（spawnOrder 最小）且尚未进入磁吸的豆子（尽量优先合并普通/中等小豆子）
    for (var i = 0; i < count; i++) {
      var gem = items[i];
      if (gem.magnetState !== GEM_STATE.IDLE) {
        continue;
      }
      var score = gem.spawnOrder + (gem.tier >= 2 ? 1000000 : 0);
      if (mergePickBuf.length < batchSize) {
        mergePickBuf.push(gem);
      } else {
        // 找到当前选中列表里最“新”的那个，若当前 gem 更旧则替换
        var newestIdx = 0;
        var newestScore = mergePickBuf[0].spawnOrder + (mergePickBuf[0].tier >= 2 ? 1000000 : 0);
        for (var j = 1; j < batchSize; j++) {
          var s = mergePickBuf[j].spawnOrder + (mergePickBuf[j].tier >= 2 ? 1000000 : 0);
          if (s > newestScore) {
            newestScore = s;
            newestIdx = j;
          }
        }
        if (score < newestScore) {
          mergePickBuf[newestIdx] = gem;
        }
      }
    }

    var pickedCount = mergePickBuf.length;
    if (pickedCount === 0) {
      // 极端情况：全屏豆子都在磁吸飞行中，直接并入第 0 颗不丢经验
      if (count > 0) {
        var first = items[0];
        first.value += extraExpValue;
        first.tier = resolveGemTier(first.value);
      }
      return;
    }

    // 保留第 0 颗作为合并后的高经验大豆，其余全部回收到对象池
    var anchor = mergePickBuf[0];
    var totalVal = anchor.value + extraExpValue;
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
  }

  function spawnExpGem(x, y, value) {
    var expCfg = Game.CONFIG.EXP;
    var gemVal = value > 0 ? value : 1;

    if (expGemPool.activeCount >= expCfg.MAX_GROUND_GEMS) {
      mergeOldestExpGems(gemVal);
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

  function spawnFrostShards(x, y, ringRadius) {
    if (!particlePool) {
      return;
    }
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var maxCap = Game.CONFIG.POOL.PARTICLE_INITIAL_CAPACITY;
    var minC = frostCfg.shardCountMin;
    var maxC = frostCfg.shardCountMax;
    var count = minC + Math.floor(Math.random() * (maxC - minC + 1));

    for (var i = 0; i < count; i++) {
      if (particlePool.activeCount >= maxCap) {
        return;
      }
      var pt = particlePool.acquire();
      var ang = (TWO_PI * i) / count + (Math.random() - 0.5) * 0.22;
      var cosA = Math.cos(ang);
      var sinA = Math.sin(ang);
      var spawnR = ringRadius * (0.82 + Math.random() * 0.20);
      var spd = 75 + Math.random() * 115;

      pt.x = x + cosA * spawnR;
      pt.y = y + sinA * spawnR;
      pt.vx = cosA * spd;
      pt.vy = sinA * spd;
      pt.radius = 4.2 + Math.random() * 2.8;
      pt.life = 0;
      pt.maxLife = 0.28 + Math.random() * 0.16;
      pt.color = (i & 1) === 0 ? frostCfg.shardColor : frostCfg.shardHighlightColor;
      pt.shape = 'diamond';
      pt.rot = ang;
      pt.spin = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 5);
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
    var stageSpec = cfg.EVOLUTION_STAGES[targetIdx];
    var player = state.player;

    state.evolution.stageIndex = targetIdx;
    state.evolution.stageName = stageSpec.name;
    state.evolution.bannerTitle = '形态进化 · ' + stageSpec.name;
    state.evolution.bannerSubtitle = stageSpec.bannerSubtitle || ('已达到 Lv.' + state.progression.level);
    state.evolution.bannerTimer = evoCfg.BANNER_DURATION;

    // 锁死受击盒：绝不随贴图变大而修改 player.radius
    player.radius = cfg.PLAYER.RADIUS;

    // 进化演出：金色爆发冲击波 + 轻微震屏 + 金色光粒 + 轻微击退周边贴脸小怪
    spawnGroundEffect('evolutionWave', player.x, player.y, evoCfg.WAVE_RADIUS, evoCfg.WAVE_DURATION);
    spawnSparkBurst(player.x, player.y, evoCfg.SPARK_COUNT, evoCfg.SPARK_COLOR, 140, 340);
    triggerScreenShake(state, evoCfg.SHAKE_INTENSITY, evoCfg.SHAKE_DURATION);

    var kbRSq = evoCfg.KNOCKBACK_RADIUS * evoCfg.KNOCKBACK_RADIUS;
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
        var impulse = evoCfg.KNOCKBACK_SPEED * e.knockbackResist;
        e.knockVx += outX * impulse;
        e.knockVy += outY * impulse;
      }
    }

    if (Game.Audio) {
      Game.Audio.playLevelUp();
    }
    return true;
  }

  function grantPlayerExp(amount, state) {
    var prog = state.progression;
    prog.exp += amount;

    while (prog.exp >= prog.expToNext) {
      prog.exp -= prog.expToNext;
      prog.level += 1;
      prog.expToNext = getExpForLevel(prog.level);
      prog.pendingLevelUps += 1;
      checkAndTriggerEvolution(state);
    }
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

    state.combat.activeGemCount = expGemPool.activeCount;
  }

  function applyPotionPickup(healAmount, state) {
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
    spawnSparkBurst(player.x, player.y, pCfg.SPARK_COUNT, pCfg.SPARK_COLOR, 65, 150);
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
          potionPool.release(ptn);
          applyPotionPickup(healVal, state);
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
          potionPool.release(ptn);
          applyPotionPickup(healFast, state);
          continue;
        }

        ptn.x += (dx / d) * stepDist;
        ptn.y += (dy / d) * stepDist;
      }
    }
  }

  // ---- 关底 Boss 登场、二阶段召唤与死亡结算辅助 ----

  function setBossBanner(state, title, subtitle, tone) {
    var boss = state.boss;
    if (!boss) {
      return;
    }
    boss.bannerTitle = title;
    boss.bannerSubtitle = subtitle;
    boss.bannerTone = tone || 'spawn';
    boss.bannerTimer = Game.CONFIG.BOSS.BANNER.DURATION;
  }

  function releaseFarthestNormalEnemy(playerX, playerY) {
    var items = enemyPool.items;
    var count = enemyPool.activeCount;
    var farthest = null;
    var bestDistSq = -1;
    for (var i = 0; i < count; i++) {
      var e = items[i];
      if (!e.active || e.type === 'boss') {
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

  function summonBossPhase2Minions(bossEntity, state) {
    var bossCfg = Game.CONFIG.BOSS;
    var p2 = bossCfg.PHASE2;
    var spawnCfg = Game.CONFIG.SPAWN;
    var count = p2.SUMMON_COUNT;
    var rMin = p2.SUMMON_RADIUS_MIN;
    var rMax = p2.SUMMON_RADIUS_MAX;

    for (var i = 0; i < count; i++) {
      if (enemyPool.activeCount >= spawnCfg.HARD_CAP) {
        if (!releaseFarthestNormalEnemy(state.player.x, state.player.y)) {
          break;
        }
      }
      var typeKey = Math.random() < p2.CHARGER_RATIO ? 'charger' : 'swarm';
      var minion = enemyPool.acquire();
      configureEnemyByType(minion, typeKey);
      var ang = (TWO_PI * i) / count + (Math.random() - 0.5) * 0.25;
      var dist = rMin + Math.random() * (rMax - rMin);
      minion.x = bossEntity.x + Math.cos(ang) * dist;
      minion.y = bossEntity.y + Math.sin(ang) * dist;
    }
  }

  function triggerBossPhase2(bossEntity, state) {
    var bossCfg = Game.CONFIG.BOSS;
    var p2 = bossCfg.PHASE2;
    var shakeCfg = Game.CONFIG.CAMERA.SHAKE;
    state.boss.phase = 2;
    bossEntity.speed = bossCfg.SPEED_P2;
    if (bossEntity.chargeCooldown > bossCfg.CHARGE.COOLDOWN_P2 * 0.5) {
      bossEntity.chargeCooldown = bossCfg.CHARGE.COOLDOWN_P2 * 0.45;
    }

    triggerScreenShake(state, shakeCfg.BOSS_PHASE2_INTENSITY, shakeCfg.BOSS_PHASE2_DURATION);
    spawnGroundEffect('bossAuraBurst', bossEntity.x, bossEntity.y, p2.BURST_WAVE_RADIUS, p2.BURST_WAVE_DURATION);
    spawnSparkBurst(bossEntity.x, bossEntity.y, p2.BURST_SPARK_COUNT, p2.BURST_SPARK_COLOR, 140, 320);
    summonBossPhase2Minions(bossEntity, state);
    setBossBanner(state, bossCfg.BANNER.PHASE2_TITLE, bossCfg.BANNER.PHASE2_SUBTITLE, 'phase2');
  }

  function spawnBoss(state) {
    var bossCfg = Game.CONFIG.BOSS;
    var spawnCfg = Game.CONFIG.SPAWN;

    if (enemyPool.activeCount >= spawnCfg.HARD_CAP) {
      releaseFarthestNormalEnemy(state.player.x, state.player.y);
    }

    var bossEntity = enemyPool.acquire();
    configureEnemyByType(bossEntity, 'boss');
    bossEntity.x = state.player.x;
    bossEntity.y = state.player.y + bossCfg.SPAWN_OFFSET_Y;

    state.boss.active = true;
    state.boss.spawned = true;
    state.boss.defeated = false;
    state.boss.entity = bossEntity;
    state.boss.phase = 1;
    state.boss.hp = bossEntity.hp;
    state.boss.maxHp = bossEntity.maxHp;

    spawnGroundEffect('bossAuraBurst', bossEntity.x, bossEntity.y, bossCfg.PHASE2.BURST_WAVE_RADIUS, bossCfg.PHASE2.BURST_WAVE_DURATION);
    spawnSparkBurst(bossEntity.x, bossEntity.y, bossCfg.PHASE2.BURST_SPARK_COUNT, bossCfg.DEATH_SPARK_COLOR, 120, 280);
    setBossBanner(state, bossCfg.BANNER.SPAWN_TITLE, bossCfg.BANNER.SPAWN_SUBTITLE, 'spawn');
    return bossEntity;
  }

  // ---- 伤害结算、受击闪白、伤害飘字、击退与死亡掉落 ----

  function damageEnemy(enemy, damage, knockDirX, knockDirY, knockSpeed, sparkColor, state, hitStyle) {
    if (!enemy || !enemy.active) {
      return false;
    }

    var cfg = Game.CONFIG;
    var fxCfg = cfg.EFFECTS;
    var dtCfg = cfg.DAMAGE_TEXT;
    var spec = cfg.ENEMIES.TYPES[enemy.type];

    var finalDamage = damage;
    var textKind = 'normal';
    var showText = hitStyle !== 'silent_text';

    if (hitStyle === 'ultimate') {
      textKind = 'ultimate';
    } else if (hitStyle !== 'silent_text' && Math.random() < dtCfg.CRIT_CHANCE) {
      finalDamage = Math.round(damage * dtCfg.CRIT_MULTIPLIER);
      textKind = 'crit';
    } else {
      finalDamage = Math.round(damage);
    }

    enemy.hp -= finalDamage;
    enemy.hitFlash = fxCfg.ENEMY_HIT_FLASH_DURATION;

    if (showText && finalDamage > 0) {
      // 飘字向远离主角中心的斜上方轻飘，保证绝不遮挡第 5 层橘猫
      var relX = enemy.x - state.player.x;
      var sideSign = relX >= 0 ? 1 : -1;
      var textY = enemy.y - enemy.radius + dtCfg.OFFSET_Y;
      var label = textKind === 'crit' ? finalDamage + '!' : String(finalDamage);
      spawnFloatingText(enemy.x, textY, label, textKind, sideSign);
    }

    if (knockSpeed > 0) {
      var impulse = knockSpeed * enemy.knockbackResist;
      enemy.knockVx += knockDirX * impulse;
      enemy.knockVy += knockDirY * impulse;
    }

    // 关底 Boss 实时血量追踪与二阶段触发（血量降至 50% 以下）
    if (enemy.type === 'boss' && state.boss) {
      state.boss.hp = enemy.hp > 0 ? enemy.hp : 0;
      if (
        enemy.hp > 0 &&
        state.boss.phase === 1 &&
        enemy.hp <= enemy.maxHp * cfg.BOSS.PHASE2.HP_RATIO_THRESHOLD
      ) {
        triggerBossPhase2(enemy, state);
      }
    }

    if (enemy.hp <= 0) {
      var deathX = enemy.x;
      var deathY = enemy.y;
      var dropExp = enemy.expValue;
      var isBoss = enemy.type === 'boss';
      state.combat.killCount += 1;

      if (isBoss) {
        var bossCfg = cfg.BOSS;
        var shakeCfg = cfg.CAMERA.SHAKE;
        triggerScreenShake(state, shakeCfg.BOSS_DEATH_INTENSITY, shakeCfg.BOSS_DEATH_DURATION);
        spawnGroundEffect('bossAuraBurst', deathX, deathY, bossCfg.PHASE2.BURST_WAVE_RADIUS * 1.25, bossCfg.PHASE2.BURST_WAVE_DURATION);
        spawnSparkBurst(deathX, deathY, bossCfg.DEATH_SPARK_COUNT, bossCfg.DEATH_SPARK_COLOR, 140, 360);
        if (Game.Audio) {
          Game.Audio.playUltimate();
        }
        if (state.boss) {
          state.boss.active = false;
          state.boss.defeated = true;
          state.boss.entity = null;
          state.boss.hp = 0;
        }
      } else {
        // 普通怪死亡爆散 4~6 颗简洁粒子
        var minSparks = fxCfg.DEATH_SPARK_COUNT_MIN;
        var maxSparks = fxCfg.DEATH_SPARK_COUNT_MAX;
        var sparkCount = minSparks + Math.floor(Math.random() * (maxSparks - minSparks + 1));
        spawnSparkBurst(deathX, deathY, sparkCount, spec.deathSparkColor);
        if (Game.Audio) {
          Game.Audio.playKill();
        }
      }

      enemyPool.release(enemy);
      spawnExpGem(deathX, deathY, dropExp);

      // 低概率掉落回血药
      if (!isBoss && Math.random() < cfg.POTION.DROP_CHANCE) {
        spawnPotion(deathX, deathY);
      }
      return true;
    }

    spawnSparkBurst(enemy.x, enemy.y, fxCfg.HIT_SPARK_COUNT, sparkColor);
    return false;
  }

  // ---- 3 分钟时间轴视野外刷怪器 ----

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

  function configureEnemyByType(enemy, typeKey) {
    var types = Game.CONFIG.ENEMIES.TYPES;
    var spec = types[typeKey] || types.swarm;
    var chargerCfg = Game.CONFIG.ENEMIES.CHARGER;
    var bossCfg = Game.CONFIG.BOSS;

    enemy.type = spec.key;
    enemy.radius = spec.radius;
    enemy.speed = spec.speed;
    enemy.hp = spec.maxHp;
    enemy.maxHp = spec.maxHp;
    enemy.contactDamage = spec.contactDamage;
    enemy.expValue = spec.expValue;
    enemy.knockbackResist = spec.knockbackResist;
    enemy.animPhase = Math.random() * TWO_PI;

    if (spec.key === 'charger') {
      enemy.chargeCooldown =
        chargerCfg.INITIAL_COOLDOWN_MIN +
        Math.random() * (chargerCfg.INITIAL_COOLDOWN_MAX - chargerCfg.INITIAL_COOLDOWN_MIN);
    } else if (spec.key === 'boss') {
      enemy.radius = bossCfg.RADIUS;
      enemy.speed = bossCfg.SPEED_P1;
      enemy.hp = bossCfg.MAX_HP;
      enemy.maxHp = bossCfg.MAX_HP;
      enemy.contactDamage = bossCfg.CONTACT_DAMAGE;
      enemy.expValue = bossCfg.EXP_VALUE;
      enemy.knockbackResist = bossCfg.KNOCKBACK_RESIST;
      enemy.chargeCooldown = bossCfg.CHARGE.INITIAL_COOLDOWN;
    } else {
      enemy.chargeCooldown = 0;
    }
  }

  function spawnEnemy(typeKey, camX, camY, marginMin, marginMax) {
    if (enemyPool.activeCount >= Game.CONFIG.SPAWN.HARD_CAP) {
      return null;
    }

    var enemy = enemyPool.acquire();
    configureEnemyByType(enemy, typeKey);
    pickOffscreenPoint(camX, camY, marginMin, marginMax, spawnPos);
    enemy.x = spawnPos.x;
    enemy.y = spawnPos.y;
    return enemy;
  }

  function updateSpawner(dt, state) {
    var spawnCfg = Game.CONFIG.SPAWN;
    var bossCfg = Game.CONFIG.BOSS;

    // 倒计时剩余 30 秒时触发关底 Boss「暗影猫王」登场
    var remainingTime = spawnCfg.MATCH_DURATION - state.elapsedTime;
    if (state.boss && !state.boss.spawned && remainingTime <= bossCfg.TRIGGER_REMAINING_SECONDS) {
      spawnBoss(state);
    }

    sampleSpawnWave(state.elapsedTime, waveSample);

    var target = waveSample.targetCount;
    if (target > spawnCfg.HARD_CAP) {
      target = spawnCfg.HARD_CAP;
    }
    state.combat.targetEnemyCount = target;

    var active = enemyPool.activeCount;
    if (active >= target || active >= spawnCfg.HARD_CAP) {
      spawnAccumulator = 0;
      return;
    }

    var deficitRatio = (target - active) / (target > 0 ? target : 1);
    var rate = waveSample.spawnRate * (1 + deficitRatio * (spawnCfg.CATCHUP_MULTIPLIER - 1));
    spawnAccumulator += rate * dt;

    var spawnedThisFrame = 0;
    var maxPerFrame = spawnCfg.MAX_SPAWN_PER_FRAME;
    var camX = state.camera.x;
    var camY = state.camera.y;

    while (
      spawnAccumulator >= 1 &&
      spawnedThisFrame < maxPerFrame &&
      enemyPool.activeCount < target &&
      enemyPool.activeCount < spawnCfg.HARD_CAP
    ) {
      var typeKey = pickEnemyType(waveSample);
      spawnEnemy(typeKey, camX, camY, spawnCfg.SPAWN_MARGIN_MIN, spawnCfg.SPAWN_MARGIN_MAX);
      spawnAccumulator -= 1;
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
    var ws = state.weaponState;

    ws.orbitAngle = (ws.orbitAngle + lvSpec.angularSpeed * atkSpd * dt) % TWO_PI;

    var count = lvSpec.count > MAX_ORBIT_SWORDS ? MAX_ORBIT_SWORDS : lvSpec.count;
    activeOrbitSwordCount = count;

    // 剑身整体放大至 1.7 倍，且每升 1 级再递增 8%
    var swordScale = swordCfg.visualScaleBase * (1 + (lv - 1) * swordCfg.levelScaleStep);
    var visualHitR = swordCfg.bladeVisualRadius * swordScale;
    var hitR = visualHitR * hitboxScale;
    var kb = swordCfg.knockbackSpeed;
    var sparkColor = swordCfg.sparkColor;
    var hitInterval = lvSpec.hitInterval / atkSpd;

    for (var s = 0; s < count; s++) {
      var angle = ws.orbitAngle + (TWO_PI * s) / count;
      var sx = player.x + Math.cos(angle) * lvSpec.radius;
      var sy = player.y + Math.sin(angle) * lvSpec.radius;

      var slot = orbitSwords[s];
      slot.active = true;
      slot.x = sx;
      slot.y = sy;
      slot.angle = angle;
      slot.length = lvSpec.bladeLength * swordScale;
      slot.orbitRadius = lvSpec.radius;
      slot.scale = swordScale;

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

        damageEnemy(e, lvSpec.damage, outX, outY, kb, sparkColor, state);
      }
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

    var first = findNearestEnemy(player.x, player.y, lvSpec.searchRange * hitboxScale, 0, weaponQueryBuf);
    if (!first) {
      ws.lightningTimer = 0.12;
      return;
    }

    ws.lightningTimer = lvSpec.cooldown / player.attackSpeedMult;
    lightningVisitStamp += 1;
    if (lightningVisitStamp >= 0x3fffffff) {
      lightningVisitStamp = 1;
    }
    var visitStamp = lightningVisitStamp;

    var bolt = null;
    if (lightningPool.activeCount < Game.CONFIG.POOL.LIGHTNING_INITIAL_CAPACITY) {
      bolt = lightningPool.acquire();
      bolt.duration = lightCfg.boltDuration;
      bolt.timer = 0;
      bolt.seed = Math.random() * 1000;
      bolt.nodesX[0] = first.x + (Math.random() - 0.5) * 26;
      bolt.nodesY[0] = first.y - lightCfg.skyDropOffsetY;
      bolt.nodeCount = 1;
    }

    var cur = first;
    var maxChains = lvSpec.chainCount;
    var jumpRange = lvSpec.jumpRange * hitboxScale;
    var kb = lightCfg.knockbackSpeed;
    var sparkColor = lightCfg.sparkColor;

    for (var hop = 0; hop < maxChains && cur; hop++) {
      cur._lightningStamp = visitStamp;
      var curX = cur.x;
      var curY = cur.y;

      if (bolt && bolt.nodeCount < MAX_LIGHTNING_NODES) {
        bolt.nodesX[bolt.nodeCount] = curX;
        bolt.nodesY[bolt.nodeCount] = curY;
        bolt.nodeCount += 1;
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

      damageEnemy(cur, lvSpec.damage, outX, outY, kb, sparkColor, state);
      cur = nextTarget;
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
    var hitRadius = lvSpec.radius * wCfg.HITBOX_SCALE;

    ws.frostTimer = lvSpec.cooldown / player.attackSpeedMult;
    spawnGroundEffect('frostNova', player.x, player.y, lvSpec.radius, frostCfg.ringDuration);

    var hits = enemyGrid.queryRadius(player.x, player.y, hitRadius, weaponQueryBuf);
    var hLen = hits.length;
    var kb = frostCfg.knockbackSpeed;
    var sparkColor = frostCfg.sparkColor;

    for (var i = 0; i < hLen; i++) {
      var e = hits[i];
      if (!e.active) {
        continue;
      }

      if (lvSpec.slowDuration > e.slowTimer) {
        e.slowTimer = lvSpec.slowDuration;
      }
      if (lvSpec.slowFactor < e.slowFactor) {
        e.slowFactor = lvSpec.slowFactor;
      }

      var dx = e.x - player.x;
      var dy = e.y - player.y;
      var dist = Math.hypot(dx, dy);
      var outX = dist > 0.001 ? dx / dist : Math.cos(e.id * GOLDEN_ANGLE);
      var outY = dist > 0.001 ? dy / dist : Math.sin(e.id * GOLDEN_ANGLE);

      damageEnemy(e, lvSpec.damage, outX, outY, kb, sparkColor, state);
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
      proj.damage = lvSpec.damage;
      proj.explosionRadius = lvSpec.explosionRadius;
      proj.maxLife = fireCfg.maxTravelTime;
      proj.life = 0;
      proj.trailTimer = 0;
    }
  }

  function explodeFireball(proj, state) {
    var wCfg = Game.CONFIG.WEAPONS;
    var fireCfg = wCfg.fireball;
    var fxCfg = Game.CONFIG.EFFECTS;
    var aoeHitRadius = proj.explosionRadius * wCfg.HITBOX_SCALE;

    spawnGroundEffect('fireBlast', proj.x, proj.y, proj.explosionRadius, fireCfg.blastDuration);
    spawnSparkBurst(proj.x, proj.y, fxCfg.EXPLOSION_SPARK_COUNT, fireCfg.sparkColor);

    var aoeHits = enemyGrid.queryRadius(proj.x, proj.y, aoeHitRadius, aoeQueryBuf);
    var len = aoeHits.length;
    var kb = fireCfg.knockbackSpeed;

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

      damageEnemy(e, proj.damage, outX, outY, kb, fireCfg.sparkColor, state);
    }
  }

  function updateProjectiles(dt, state) {
    var wCfg = Game.CONFIG.WEAPONS;
    var fireCfg = wCfg.fireball;
    var hitboxScale = wCfg.HITBOX_SCALE;
    var items = projectilePool.items;

    for (var i = projectilePool.activeCount - 1; i >= 0; i--) {
      var p = items[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        projectilePool.release(p);
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      p.trailTimer += dt;
      if (p.trailTimer >= fireCfg.trailSpawnInterval) {
        p.trailTimer = 0;
        spawnSparkBurst(p.x, p.y, 1, fireCfg.sparkColor, 22, 68);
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

  function updateWeapons(dt, state) {
    updateOrbitSword(dt, state);
    updateChainLightning(dt, state);
    updateFrostNova(dt, state);
    updateFireballLauncher(dt, state);
    updateProjectiles(dt, state);
  }

  // ---- 手动大招「哈气清波」 ----

  function triggerUltimate(state) {
    if (state.paused) {
      return false;
    }
    var ult = state.ultimate;
    if (ult.cooldownTimer > 0) {
      return false;
    }

    var cfg = Game.CONFIG;
    var ultCfg = cfg.ULTIMATE;
    var shakeCfg = cfg.CAMERA.SHAKE;
    var maxUltTexts = cfg.DAMAGE_TEXT.MAX_ULT_TEXTS_PER_CAST;
    var player = state.player;
    var cam = state.camera;

    ult.cooldownTimer = ultCfg.COOLDOWN;

    triggerScreenShake(state, shakeCfg.ULTIMATE_INTENSITY, shakeCfg.ULTIMATE_DURATION);
    if (Game.Audio) {
      Game.Audio.playUltimate();
    }

    spawnGroundEffect('ultimateWave', player.x, player.y, ultCfg.WAVE_MAX_RADIUS, ultCfg.WAVE_DURATION);

    var pCount = ultCfg.BURST_PARTICLE_COUNT;
    var maxCap = cfg.POOL.PARTICLE_INITIAL_CAPACITY;
    var fxCfg = cfg.EFFECTS;
    for (var p = 0; p < pCount; p++) {
      if (particlePool.activeCount >= maxCap) {
        break;
      }
      var pt = particlePool.acquire();
      var ang = (TWO_PI * p) / pCount + (Math.random() - 0.5) * 0.14;
      var cosA = Math.cos(ang);
      var sinA = Math.sin(ang);
      var spd = ultCfg.PARTICLE_SPEED_MIN + Math.random() * (ultCfg.PARTICLE_SPEED_MAX - ultCfg.PARTICLE_SPEED_MIN);
      pt.x = player.x + cosA * (player.radius + 10);
      pt.y = player.y + sinA * (player.radius + 10);
      pt.vx = cosA * spd;
      pt.vy = sinA * spd;
      pt.radius = fxCfg.PARTICLE_RADIUS_MAX;
      pt.maxLife = 0.42;
      pt.life = 0;
      pt.color = ultCfg.PARTICLE_COLOR;
    }

    var halfW = cfg.CANVAS.DESIGN_WIDTH * 0.5 + ultCfg.SCREEN_HIT_PADDING;
    var halfH = cfg.CANVAS.DESIGN_HEIGHT * 0.5 + ultCfg.SCREEN_HIT_PADDING;
    var items = enemyPool.items;
    var ultTextCount = 0;

    for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
      var e = items[i];
      if (Math.abs(e.x - cam.x) > halfW || Math.abs(e.y - cam.y) > halfH) {
        continue;
      }

      var dx = e.x - player.x;
      var dy = e.y - player.y;
      var dist = Math.hypot(dx, dy);
      var outX = dist > 0.001 ? dx / dist : Math.cos(e.id * GOLDEN_ANGLE);
      var outY = dist > 0.001 ? dy / dist : Math.sin(e.id * GOLDEN_ANGLE);

      if (e.type === 'charger') {
        e.aiState = AI_STATE.CHASE;
        e.aiTimer = 0;
        e.telegraphProgress = 0;
      }

      var hitStyle = (e.type === 'boss' || ultTextCount < maxUltTexts) ? 'ultimate' : 'silent_text';
      if (hitStyle === 'ultimate') {
        ultTextCount += 1;
      }
      damageEnemy(e, ultCfg.DAMAGE, outX, outY, ultCfg.KNOCKBACK_SPEED, ultCfg.PARTICLE_COLOR, state, hitStyle);
    }

    state.combat.activeEnemyCount = enemyPool.activeCount;
    state.combat.activeGemCount = expGemPool.activeCount;
    return true;
  }

  // ---- 怪群 AI（含冲锋怪并发蓄力上限）、减速、击退、防重叠与主角受击结算 ----

  function applyPlayerDamage(damage, state) {
    var player = state.player;
    var pCfg = Game.CONFIG.PLAYER;
    var fxCfg = Game.CONFIG.EFFECTS;

    if (player.invulnTimer > 0) {
      return false;
    }

    player.hp -= damage;
    if (player.hp < 0) {
      player.hp = 0;
    }
    player.invulnTimer = pCfg.INVULN_DURATION;
    player.hitFlashTimer = pCfg.HIT_FLASH_DURATION;

    spawnSparkBurst(
      player.x,
      player.y,
      fxCfg.PLAYER_HURT_SPARK_COUNT,
      fxCfg.PLAYER_HURT_SPARK_COLOR,
      90,
      195
    );
    return true;
  }

  function revivePlayer(state) {
    var revCfg = Game.CONFIG.REVIVE;
    var player = state.player;

    if (state.revive) {
      state.revive.usedCount += 1;
    }

    player.hp = player.maxHp;
    player.invulnTimer = revCfg.INVULN_DURATION;
    player.hitFlashTimer = 0;

    // 播放复活净场扩散波纹与光粒
    spawnGroundEffect('reviveWave', player.x, player.y, revCfg.WAVE_RADIUS, revCfg.WAVE_DURATION);
    spawnSparkBurst(player.x, player.y, revCfg.SPARK_COUNT, revCfg.SPARK_COLOR, 160, 380);

    // 清空主角周围小怪，若 Boss 贴脸则温和推至安全距离外并打断蓄力
    var clearRSq = revCfg.CLEAR_RADIUS * revCfg.CLEAR_RADIUS;
    var bossSafeDist = revCfg.BOSS_SAFE_DISTANCE;
    var items = enemyPool.items;

    for (var i = enemyPool.activeCount - 1; i >= 0; i--) {
      var e = items[i];
      var dx = e.x - player.x;
      var dy = e.y - player.y;
      var distSq = dx * dx + dy * dy;

      if (e.type === 'boss') {
        if (distSq < bossSafeDist * bossSafeDist) {
          var dist = distSq > 0.0001 ? Math.sqrt(distSq) : 0;
          var awayX = dist > 0 ? dx / dist : 0;
          var awayY = dist > 0 ? dy / dist : -1;
          e.x = player.x + awayX * bossSafeDist;
          e.y = player.y + awayY * bossSafeDist;
          e.knockVx = 0;
          e.knockVy = 0;
          e.aiState = AI_STATE.CHASE;
          e.aiTimer = 0;
          e.telegraphProgress = 0;
        }
        continue;
      }

      if (distSq <= clearRSq) {
        var spec = Game.CONFIG.ENEMIES.TYPES[e.type];
        spawnSparkBurst(e.x, e.y, 4, spec ? spec.deathSparkColor : revCfg.SPARK_COLOR, 80, 190);
        enemyPool.release(e);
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
    var dashTotalDist = chargerCfg.DASH_SPEED * chargerCfg.DASH_DURATION;
    var bossDashTotalDist = bossChargeCfg.DASH_SPEED * bossChargeCfg.DASH_DURATION;
    var triggerMinSq = chargerCfg.MIN_TRIGGER_RANGE * chargerCfg.MIN_TRIGGER_RANGE;
    var triggerMaxSq = chargerCfg.TRIGGER_RANGE * chargerCfg.TRIGGER_RANGE;
    var bossTriggerMinSq = bossChargeCfg.MIN_TRIGGER_RANGE * bossChargeCfg.MIN_TRIGGER_RANGE;
    var bossTriggerMaxSq = bossChargeCfg.TRIGGER_RANGE * bossChargeCfg.TRIGGER_RANGE;
    var viewMargin = chargerCfg.VIEW_TRIGGER_MARGIN;
    var maxConcurrentWindup = chargerCfg.MAX_CONCURRENT_WINDUP;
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
        // Boss 极端拉远时平滑传送到主角行进方向视野外，保持决战压迫
        if (distSqP > bossRepositionDistSq) {
          var farDist = Math.sqrt(distSqP);
          e.x = player.x - (dxP / farDist) * bossCfg.REPOSITION_OFFSET;
          e.y = player.y - (dyP / farDist) * bossCfg.REPOSITION_OFFSET;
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
        applyPlayerDamage(e.contactDamage, state);
      }

      var moveVx = 0;
      var moveVy = 0;
      var sepResist = isBoss ? sepCfg.BOSS_RESIST_SCALE : 1;

      if (isBoss) {
        // 关底 Boss「暗影猫王」AI：稳步追击 + 周期性蓄力画宽阔红线高速冲锋
        if (e.aiState === AI_STATE.CHASE) {
          moveVx = dirPX * e.speed * speedMult;
          moveVy = dirPY * e.speed * speedMult;

          if (e.chargeCooldown > 0) {
            e.chargeCooldown -= dt;
          }

          if (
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
        } else if (e.aiState === AI_STATE.WINDUP) {
          e.aiTimer -= dt;
          var bWindupDur = bossChargeCfg.WINDUP_DURATION;
          e.telegraphProgress = bWindupDur > 0 ? Math.min(1, 1 - Math.max(0, e.aiTimer) / bWindupDur) : 1;
          e.telegraphStartX = e.x;
          e.telegraphStartY = e.y;
          e.telegraphEndX = e.x + e.chargeDirX * bossDashTotalDist;
          e.telegraphEndY = e.y + e.chargeDirY * bossDashTotalDist;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.DASH;
            e.aiTimer = bossChargeCfg.DASH_DURATION;
            e.telegraphProgress = 0;
          }
        } else {
          e.aiTimer -= dt;
          moveVx = e.chargeDirX * bossChargeCfg.DASH_SPEED * speedMult;
          moveVy = e.chargeDirY * bossChargeCfg.DASH_SPEED * speedMult;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.CHASE;
            e.aiTimer = 0;
            e.chargeCooldown =
              state.boss && state.boss.phase >= 2
                ? bossChargeCfg.COOLDOWN_P2
                : bossChargeCfg.COOLDOWN_P1;
          }
        }
      } else if (e.type === 'charger') {
        if (e.aiState === AI_STATE.CHASE) {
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
            e.aiTimer = chargerCfg.WINDUP_DURATION;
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
          var windupDur = chargerCfg.WINDUP_DURATION;
          e.telegraphProgress = windupDur > 0 ? Math.min(1, 1 - Math.max(0, e.aiTimer) / windupDur) : 1;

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
          moveVx = e.chargeDirX * chargerCfg.DASH_SPEED * speedMult;
          moveVy = e.chargeDirY * chargerCfg.DASH_SPEED * speedMult;
          sepResist = sepCfg.DASH_RESIST_SCALE;

          if (e.aiTimer <= 0) {
            e.aiState = AI_STATE.CHASE;
            e.aiTimer = 0;
            e.chargeCooldown = chargerCfg.COOLDOWN_DURATION;
          }
        }
      } else {
        moveVx = dirPX * e.speed * speedMult;
        moveVy = dirPY * e.speed * speedMult;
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

      var minPlayerDist = e.radius + player.radius + sepCfg.PLAYER_PADDING;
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
        spawnFrostShards(ge.x, ge.y, ge.maxRadius);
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

    if (state.boss && state.boss.bannerTimer > 0) {
      state.boss.bannerTimer -= dt;
      if (state.boss.bannerTimer < 0) state.boss.bannerTimer = 0;
    }

    if (state.evolution && state.evolution.bannerTimer > 0) {
      state.evolution.bannerTimer -= dt;
      if (state.evolution.bannerTimer < 0) state.evolution.bannerTimer = 0;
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

  // ---- 三选一升级卡池与被动属性重算 ----

  function recalcPlayerStats(state, healDelta) {
    var pCfg = Game.CONFIG.PLAYER;
    var pasCfg = Game.CONFIG.PASSIVES;
    var pas = state.passives;
    var player = state.player;

    var speedLv = pas.moveSpeed || 0;
    var pickupLv = pas.pickupRange || 0;
    var hpLv = pas.maxHp || 0;
    var atkLv = pas.attackSpeed || 0;

    player.speed = pCfg.MOVE_SPEED * (1 + (speedLv * pasCfg.moveSpeed.perLevelPct) / 100);
    player.pickupRadius = pCfg.PICKUP_RADIUS * (1 + (pickupLv * pasCfg.pickupRange.perLevelPct) / 100);
    player.attackSpeedMult = 1 + (atkLv * pasCfg.attackSpeed.perLevelPct) / 100;

    var newMaxHp = pCfg.MAX_HP + hpLv * pasCfg.maxHp.perLevelFlat;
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

  function rollUpgradeChoices(state) {
    var cfg = Game.CONFIG;
    var wCfg = cfg.WEAPONS;
    var pCfg = cfg.PASSIVES;
    var upgCfg = cfg.UPGRADE;
    var candidates = [];

    var wOrder = wCfg.ORDER;
    for (var i = 0; i < wOrder.length; i++) {
      var wKey = wOrder[i];
      var curLv = state.weapons[wKey] || 0;
      if (curLv >= wCfg.MAX_LEVEL) {
        continue;
      }
      var wSpec = wCfg[wKey];
      var nextLv = curLv + 1;
      var isUnlock = curLv === 0;
      var lvInfo = wSpec.levels[nextLv - 1];

      candidates.push({
        id: 'weapon_' + wKey,
        category: isUnlock ? 'weapon_unlock' : 'weapon_upgrade',
        key: wKey,
        name: wSpec.name,
        badgeText: isUnlock ? '新武器' : '武器升级',
        levelText: isUnlock ? 'Lv.1' : 'Lv.' + curLv + ' → Lv.' + nextLv,
        desc: isUnlock ? wSpec.unlockDesc : lvInfo.upgradeDesc,
        accentColor: wSpec.accentColor,
        badgeBg: wSpec.badgeBg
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

      candidates.push({
        id: 'passive_' + pKey,
        category: 'passive',
        key: pKey,
        name: pSpec.name,
        badgeText: '通用被动',
        levelText: pCurLv === 0 ? 'Lv.1' : 'Lv.' + pCurLv + ' → Lv.' + pNextLv,
        desc: buildPassiveDesc(pSpec),
        accentColor: pSpec.accentColor,
        badgeBg: pSpec.badgeBg
      });
    }

    for (var k = candidates.length - 1; k > 0; k--) {
      var r = Math.floor(Math.random() * (k + 1));
      var tmp = candidates[k];
      candidates[k] = candidates[r];
      candidates[r] = tmp;
    }

    var choiceCount = upgCfg.CHOICE_COUNT;
    var selected = candidates.slice(0, choiceCount);

    while (selected.length < choiceCount) {
      var fb = upgCfg.FALLBACK_CARD;
      selected.push({
        id: fb.id + '_' + selected.length,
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

    return selected;
  }

  function applyUpgradeChoice(state, choice) {
    if (!choice) {
      return;
    }

    if (choice.category === 'weapon_unlock' || choice.category === 'weapon_upgrade') {
      Game.Combat.upgradeWeapon(state, choice.key);
    } else if (choice.category === 'passive') {
      var pCfg = Game.CONFIG.PASSIVES;
      var cur = state.passives[choice.key] || 0;
      if (cur < pCfg.MAX_LEVEL) {
        state.passives[choice.key] = cur + 1;
        var healDelta = choice.key === 'maxHp' ? pCfg.maxHp.perLevelFlat : 0;
        recalcPlayerStats(state, healDelta);
      }
    } else if (choice.category === 'fallback_heal') {
      var heal = Game.CONFIG.UPGRADE.FALLBACK_HEAL_AMOUNT;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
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
      groundEffectPool = new Game.ObjectPool(createGroundEffect, resetGroundEffect, poolCfg.GROUND_EFFECT_INITIAL_CAPACITY);
      lightningPool = new Game.ObjectPool(createLightningBolt, resetLightningBolt, poolCfg.LIGHTNING_INITIAL_CAPACITY);
      particlePool = new Game.ObjectPool(createParticle, resetParticle, poolCfg.PARTICLE_INITIAL_CAPACITY);
      expGemPool = new Game.ObjectPool(createExpGem, resetExpGem, poolCfg.EXP_GEM_INITIAL_CAPACITY);
      potionPool = new Game.ObjectPool(createPotion, resetPotion, poolCfg.POTION_INITIAL_CAPACITY);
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
      lightningVisitStamp = 1;
      spawnAccumulator = 0;
      activeOrbitSwordCount = 0;
    },

    reset: function (state) {
      if (enemyPool) enemyPool.releaseAll();
      if (projectilePool) projectilePool.releaseAll();
      if (groundEffectPool) groundEffectPool.releaseAll();
      if (lightningPool) lightningPool.releaseAll();
      if (particlePool) particlePool.releaseAll();
      if (expGemPool) expGemPool.releaseAll();
      if (potionPool) potionPool.releaseAll();
      if (floatingTextPool) floatingTextPool.releaseAll();
      if (enemyGrid) enemyGrid.clear();
      nextEnemyId = 1;
      nextGemOrder = 1;
      nextPotionOrder = 1;
      spawnAccumulator = 0;
      activeOrbitSwordCount = 0;

      if (Game.Audio) {
        Game.Audio.resetCombo();
      }

      if (state) {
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
        if (state.ultimate) {
          state.ultimate.cooldownTimer = 0;
        }
        if (state.progression) {
          state.progression.level = Game.CONFIG.EXP.START_LEVEL;
          state.progression.exp = 0;
          state.progression.expToNext = getExpForLevel(Game.CONFIG.EXP.START_LEVEL);
          state.progression.pendingLevelUps = 0;
        }
        if (state.boss) {
          state.boss.active = false;
          state.boss.spawned = false;
          state.boss.defeated = false;
          state.boss.entity = null;
          state.boss.phase = 1;
          state.boss.hp = Game.CONFIG.BOSS.MAX_HP;
          state.boss.maxHp = Game.CONFIG.BOSS.MAX_HP;
          state.boss.bannerTitle = '';
          state.boss.bannerSubtitle = '';
          state.boss.bannerTimer = 0;
          state.boss.bannerTone = 'spawn';
        }
        if (state.revive) {
          state.revive.usedCount = 0;
        }
        if (state.evolution) {
          var firstStage = Game.CONFIG.EVOLUTION_STAGES[0];
          state.evolution.stageIndex = 0;
          state.evolution.stageName = firstStage ? firstStage.name : '';
          state.evolution.bannerTitle = '';
          state.evolution.bannerSubtitle = '';
          state.evolution.bannerTimer = 0;
        }
        recalcPlayerStats(state, 0);
      }
    },

    update: function (dt, state) {
      updateTimers(dt, state);
      updateSpawner(dt, state);
      rebuildEnemyGrid();
      updateWeapons(dt, state);
      updateEnemies(dt, state);
      updateExpGems(dt, state);
      updatePotions(dt, state);
      updateEffects(dt);
      state.combat.activeEnemyCount = enemyPool.activeCount;
      state.combat.activeGemCount = expGemPool.activeCount;
    },

    triggerUltimate: triggerUltimate,
    triggerScreenShake: triggerScreenShake,
    revivePlayer: revivePlayer,
    spawnBoss: spawnBoss,
    damageEnemy: damageEnemy,
    getExpForLevel: getExpForLevel,
    grantPlayerExp: grantPlayerExp,
    resolveEvolutionStageIndex: resolveEvolutionStageIndex,
    checkAndTriggerEvolution: checkAndTriggerEvolution,
    spawnExpGem: spawnExpGem,
    spawnPotion: spawnPotion,
    spawnFloatingText: spawnFloatingText,
    recalcPlayerStats: recalcPlayerStats,
    rollUpgradeChoices: rollUpgradeChoices,
    applyUpgradeChoice: applyUpgradeChoice,

    upgradeWeapon: function (state, weaponKey) {
      var maxLv = Game.CONFIG.WEAPONS.MAX_LEVEL;
      var cur = state.weapons[weaponKey] || 0;
      if (cur < maxLv) {
        state.weapons[weaponKey] = cur + 1;
        if (cur === 0) {
          if (weaponKey === 'chainLightning') state.weaponState.lightningTimer = 0.2;
          if (weaponKey === 'frostNova') state.weaponState.frostTimer = 0.25;
          if (weaponKey === 'fireball') state.weaponState.fireballTimer = 0.2;
        }
      }
      return state.weapons[weaponKey];
    },

    getEnemyPool: function () { return enemyPool; },
    getProjectilePool: function () { return projectilePool; },
    getGroundEffectPool: function () { return groundEffectPool; },
    getLightningPool: function () { return lightningPool; },
    getParticlePool: function () { return particlePool; },
    getExpGemPool: function () { return expGemPool; },
    getPotionPool: function () { return potionPool; },
    getFloatingTextPool: function () { return floatingTextPool; },
    getEnemyGrid: function () { return enemyGrid; },
    getOrbitSwords: function () { return orbitSwords; },
    getActiveOrbitSwordCount: function () { return activeOrbitSwordCount; },
    getActiveEnemyCount: function () { return enemyPool ? enemyPool.activeCount : 0; }
  };
})(window.Game = window.Game || {});
