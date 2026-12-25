(function (Game) {
  'use strict';

  /**
   * 游戏主控模块（Step 5）：
   * - 管理完整局内运行时状态（主角、4 武器、4 被动、经验与等级、大招冷却、Boss 战、复活与结算状态）
   * - 驱动 requestAnimationFrame 主循环并对 dt 做上限钳制
   * - 衔接升级三选一、最后 30 秒关底 Boss 战、死亡模拟广告复活、通关/失败结算与无残留重开闭环
   */
  var rafId = 0;
  var lastTimestamp = 0;
  var running = false;

  function createInitialState() {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
    var wInit = cfg.WEAPONS.INITIAL_LEVELS;
    var startLv = cfg.EXP.START_LEVEL;
    var initialFps = cfg.LOOP.INITIAL_FPS;
    var firstThreshold = cfg.EXP.LEVEL_THRESHOLDS[0];

    return {
      elapsedTime: 0,
      paused: false,
      pauseReason: '', // '' | 'manual' | 'levelup' | 'revive' | 'result'
      player: {
        x: pCfg.START_X,
        y: pCfg.START_Y,
        vx: 0,
        vy: 0,
        speed: pCfg.MOVE_SPEED,
        pickupRadius: pCfg.PICKUP_RADIUS,
        attackSpeedMult: 1,
        radius: pCfg.RADIUS,
        hp: pCfg.MAX_HP,
        maxHp: pCfg.MAX_HP,
        invulnTimer: 0,
        hitFlashTimer: 0,
        facingSign: 1,
        lookX: 0,
        lookY: 0,
        walkPhase: 0,
        tailPhase: 0,
        idleTime: 0,
        moveBlend: 0,
        isMoving: false
      },
      camera: {
        x: pCfg.START_X,
        y: pCfg.START_Y,
        shakeTimer: 0,
        shakeDuration: 0,
        shakeIntensity: 0,
        shakeSeed: 0
      },
      progression: {
        level: startLv,
        exp: 0,
        expToNext: firstThreshold,
        pendingLevelUps: 0
      },
      weapons: {
        orbitSword: wInit.orbitSword || 0,
        chainLightning: wInit.chainLightning || 0,
        frostNova: wInit.frostNova || 0,
        fireball: wInit.fireball || 0
      },
      passives: {
        moveSpeed: 0,
        pickupRange: 0,
        maxHp: 0,
        attackSpeed: 0
      },
      weaponState: {
        orbitAngle: 0,
        lightningTimer: 0.45,
        frostTimer: 0.65,
        fireballTimer: 0.55
      },
      ultimate: {
        cooldownTimer: 0
      },
      evolution: {
        stageIndex: 0,
        stageName: cfg.EVOLUTION_STAGES[0].name,
        bannerTitle: '',
        bannerSubtitle: '',
        bannerTimer: 0
      },
      boss: {
        active: false,
        spawned: false,
        defeated: false,
        entity: null,
        phase: 1,
        hp: cfg.BOSS.MAX_HP,
        maxHp: cfg.BOSS.MAX_HP,
        bannerTitle: '',
        bannerSubtitle: '',
        bannerTimer: 0,
        bannerTone: 'spawn'
      },
      revive: {
        usedCount: 0
      },
      result: {
        finished: false,
        victory: false,
        reason: '' // 'boss_killed' | 'survived' | 'defeat'
      },
      combat: {
        activeEnemyCount: 0,
        activeGemCount: 0,
        targetEnemyCount: cfg.SPAWN.START_TARGET_COUNT,
        hardCap: cfg.SPAWN.HARD_CAP,
        killCount: 0
      },
      debug: {
        fps: initialFps,
        fpsText: 'FPS: ' + initialFps,
        frameCount: 0,
        sampleTimer: 0
      }
    };
  }

  function resetStateInPlace(target) {
    var fresh = createInitialState();
    target.elapsedTime = fresh.elapsedTime;
    target.paused = fresh.paused;
    target.pauseReason = fresh.pauseReason;
    target.player = fresh.player;
    target.camera = fresh.camera;
    target.progression = fresh.progression;
    target.weapons = fresh.weapons;
    target.passives = fresh.passives;
    target.weaponState = fresh.weaponState;
    target.ultimate = fresh.ultimate;
    target.evolution = fresh.evolution;
    target.boss = fresh.boss;
    target.revive = fresh.revive;
    target.result = fresh.result;
    target.combat = fresh.combat;
    target.debug.frameCount = 0;
    target.debug.sampleTimer = 0;
  }

  var state = createInitialState();

  function setPauseState(isPaused, reason) {
    state.paused = isPaused;
    state.pauseReason = isPaused ? reason : '';
    if (Game.Input) {
      Game.Input.setPaused(isPaused);
    }
    if (!isPaused) {
      lastTimestamp = 0;
    }
  }

  function enterResult(isVictory, reason) {
    state.result.finished = true;
    state.result.victory = !!isVictory;
    state.result.reason = reason || (isVictory ? 'survived' : 'defeat');
    setPauseState(true, 'result');
    if (Game.UI) {
      Game.UI.hideUpgradeModal();
      Game.UI.hidePauseModal();
      Game.UI.hideReviveModal();
      Game.UI.forceRefresh(state);
      Game.UI.showResultModal(state);
    }
  }

  function openNextLevelUpIfPending() {
    if (state.progression.pendingLevelUps <= 0 || state.result.finished) {
      return false;
    }
    state.progression.pendingLevelUps -= 1;
    setPauseState(true, 'levelup');
    if (Game.Audio) {
      Game.Audio.playLevelUp();
    }
    var choices = Game.Combat.rollUpgradeChoices(state);
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      Game.UI.showUpgradeModal(state, choices);
    }
    return true;
  }

  function handleSelectUpgrade(choice) {
    if (state.pauseReason !== 'levelup') {
      return;
    }
    Game.Combat.applyUpgradeChoice(state, choice);
    if (Game.UI) {
      Game.UI.hideUpgradeModal();
      Game.UI.forceRefresh(state);
    }
    if (!openNextLevelUpIfPending()) {
      setPauseState(false, '');
    }
  }

  function handleConfirmRevive() {
    if (state.pauseReason !== 'revive') {
      return;
    }
    if (Game.Combat) {
      Game.Combat.revivePlayer(state);
    }
    if (Game.UI) {
      Game.UI.hideReviveModal();
      Game.UI.forceRefresh(state);
    }
    if (!openNextLevelUpIfPending()) {
      setPauseState(false, '');
    }
  }

  function handleDeclineRevive() {
    if (state.pauseReason !== 'revive') {
      return;
    }
    if (Game.UI) {
      Game.UI.hideReviveModal();
    }
    enterResult(false, 'defeat');
  }

  function handleRestart() {
    resetStateInPlace(state);
    if (Game.Combat) {
      Game.Combat.reset(state);
      state.progression.expToNext = Game.Combat.getExpForLevel(state.progression.level);
      Game.Combat.recalcPlayerStats(state, 0);
    }
    if (Game.Input) {
      Game.Input.reset();
    }
    setPauseState(false, '');
    if (Game.UI) {
      Game.UI.reset(state);
    }
    if (Game.Renderer) {
      Game.Renderer.render(state);
    }
  }

  function handleTogglePause() {
    // 升级选卡、复活确认、局终结算期间不允许用手动暂停覆盖
    if (
      state.pauseReason === 'levelup' ||
      state.pauseReason === 'revive' ||
      state.pauseReason === 'result'
    ) {
      return;
    }
    if (state.paused) {
      setPauseState(false, '');
      if (Game.UI) {
        Game.UI.hidePauseModal();
      }
    } else {
      setPauseState(true, 'manual');
      if (Game.UI) {
        Game.UI.showPauseModal(state);
      }
    }
  }

  function handleResume() {
    if (state.pauseReason === 'manual') {
      setPauseState(false, '');
      if (Game.UI) {
        Game.UI.hidePauseModal();
      }
    }
  }

  function handleUltimate() {
    if (state.paused) {
      return;
    }
    if (Game.Combat && Game.Combat.triggerUltimate(state)) {
      if (Game.UI) {
        Game.UI.forceRefresh(state);
      }
    }
  }

  function handleChoiceKey(index) {
    if (state.pauseReason === 'levelup' && Game.UI) {
      Game.UI.selectUpgradeByIndex(index);
    }
  }

  function updateFps(rawDt) {
    var loopCfg = Game.CONFIG.LOOP;
    var dbg = state.debug;
    dbg.frameCount += 1;
    dbg.sampleTimer += rawDt;

    if (dbg.sampleTimer >= loopCfg.FPS_SAMPLE_INTERVAL) {
      dbg.fps = Math.round(dbg.frameCount / dbg.sampleTimer);
      dbg.fpsText = 'FPS: ' + dbg.fps;
      dbg.frameCount = 0;
      dbg.sampleTimer = 0;
    }
  }

  function updatePlayer(dt) {
    var p = state.player;
    var v = Game.CONFIG.PLAYER.VISUAL;
    var dir = Game.Input.getDirection();
    var moving = Game.Input.isMoving();

    p.isMoving = moving;
    p.vx = dir.x * p.speed;
    p.vy = dir.y * p.speed;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    if (moving) {
      if (dir.x > v.FACING_DEADZONE) {
        p.facingSign = 1;
      } else if (dir.x < -v.FACING_DEADZONE) {
        p.facingSign = -1;
      }
    }

    var targetLookX = moving ? dir.x * v.LOOK_OFFSET_X : 0;
    var targetLookY = moving ? dir.y * v.LOOK_OFFSET_Y : 0;
    var lookAlpha = 1 - Math.exp(-v.LOOK_SMOOTH_SPEED * dt);
    p.lookX += (targetLookX - p.lookX) * lookAlpha;
    p.lookY += (targetLookY - p.lookY) * lookAlpha;

    var targetBlend = moving ? 1 : 0;
    var blendAlpha = 1 - Math.exp(-v.MOVE_BLEND_SPEED * dt);
    p.moveBlend += (targetBlend - p.moveBlend) * blendAlpha;
    if (p.moveBlend < 0.001 && !moving) {
      p.moveBlend = 0;
    }

    p.idleTime += dt;
    if (p.moveBlend > 0.01) {
      p.walkPhase += dt * v.WALK_FREQ;
    } else {
      p.walkPhase = 0;
    }

    var tailFreq = v.TAIL_IDLE_FREQ + (v.TAIL_WALK_FREQ - v.TAIL_IDLE_FREQ) * p.moveBlend;
    p.tailPhase += dt * tailFreq;
  }

  function updateCamera(dt) {
    var camCfg = Game.CONFIG.CAMERA;
    var p = state.player;
    var cam = state.camera;

    if (camCfg.SMOOTH_FOLLOW) {
      var alpha = 1 - Math.exp(-camCfg.FOLLOW_LERP_SPEED * dt);
      cam.x += (p.x - cam.x) * alpha;
      cam.y += (p.y - cam.y) * alpha;
    } else {
      cam.x = p.x;
      cam.y = p.y;
    }
  }

  function update(dt) {
    if (state.paused) {
      return;
    }

    state.elapsedTime += dt;
    Game.Input.update(dt);
    updatePlayer(dt);
    updateCamera(dt);

    if (Game.Combat) {
      Game.Combat.update(dt, state);
    }

    // 1. 优先判定主角血量归零：未用过复活则弹出模拟看广告复活，否则进入失败结算
    if (state.player.hp <= 0) {
      if (state.revive.usedCount < Game.CONFIG.REVIVE.MAX_USES) {
        setPauseState(true, 'revive');
        if (Game.UI) {
          Game.UI.forceRefresh(state);
          Game.UI.showReviveModal(state);
        }
      } else {
        enterResult(false, 'defeat');
      }
      return;
    }

    // 2. 判定通关条件：击杀关底 Boss 或撑完 3:00 倒计时均判定为通关
    if (state.boss.defeated) {
      enterResult(true, 'boss_killed');
      return;
    }
    if (state.elapsedTime >= Game.CONFIG.SPAWN.MATCH_DURATION) {
      state.elapsedTime = Game.CONFIG.SPAWN.MATCH_DURATION;
      enterResult(true, 'survived');
      return;
    }

    // 3. 检测是否触发升级：立刻暂停战斗并弹出三选一卡牌
    if (state.progression.pendingLevelUps > 0) {
      openNextLevelUpIfPending();
      return;
    }

    if (Game.UI) {
      Game.UI.update(dt, state);
    }
  }

  function frameLoop(timestamp) {
    if (!running) {
      return;
    }

    if (lastTimestamp === 0) {
      lastTimestamp = timestamp;
    }

    var rawDt = (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;

    if (rawDt < 0) {
      rawDt = 0;
    }
    var maxDt = Game.CONFIG.LOOP.MAX_DT;
    var dt = rawDt > maxDt ? maxDt : rawDt;

    updateFps(rawDt > 0 ? Math.min(rawDt, 1) : 0);
    update(dt);
    Game.Renderer.render(state);

    rafId = window.requestAnimationFrame(frameLoop);
  }

  function onResize() {
    Game.Renderer.resize();
  }

  function onVisibilityChange() {
    if (!document.hidden) {
      lastTimestamp = 0;
    }
  }

  function start() {
    var canvas = document.getElementById('game-canvas');
    var frameEl = document.getElementById('game-frame');
    if (!canvas) {
      return;
    }

    if (Game.Audio) {
      Game.Audio.init();
    }
    Game.Renderer.init(canvas, frameEl);
    Game.Input.init(canvas);
    Game.Input.setUltimateHandler(handleUltimate);
    Game.Input.setPauseHandler(handleTogglePause);
    Game.Input.setChoiceKeyHandler(handleChoiceKey);

    if (Game.Combat) {
      Game.Combat.init();
      state.progression.expToNext = Game.Combat.getExpForLevel(state.progression.level);
      Game.Combat.recalcPlayerStats(state, 0);
    }
    if (Game.UI) {
      Game.UI.init(state, {
        onUltimate: handleUltimate,
        onTogglePause: handleTogglePause,
        onResume: handleResume,
        onSelectUpgrade: handleSelectUpgrade,
        onConfirmRevive: handleConfirmRevive,
        onDeclineRevive: handleDeclineRevive,
        onRestart: handleRestart
      });
    }

    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (typeof window.ResizeObserver === 'function') {
      var ro = new window.ResizeObserver(onResize);
      ro.observe(document.documentElement);
    }

    Game.Renderer.render(state);
    running = true;
    lastTimestamp = 0;
    rafId = window.requestAnimationFrame(frameLoop);
  }

  function stop() {
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  Game.state = state;
  Game.Main = {
    start: start,
    stop: stop,
    restart: handleRestart
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window.Game = window.Game || {});
