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
  var canvasNeedsRedraw = true;
  var renderFrameAccum = 0;
  var fpsRingCap = 64;
  var fpsRingBuf = new Float32Array(fpsRingCap);
  var fpsSortScratch = new Float32Array(fpsRingCap);
  var fpsRingHead = 0;
  var fpsRingCount = 0;
  var fpsRingSum = 0;
  var fpsResumeGraceFrames = 0;
  var watchdogTimerId = 0;
  var lastRenderHeartbeatMs = 0;
  var lastRecoveryNoticeMs = 0;

  function nowMs() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function resetFpsWindow(graceFrames, resetDisplay) {
    var defaultGrace = (Game.CONFIG && Game.CONFIG.LOOP && Game.CONFIG.LOOP.FPS_RESUME_GRACE_FRAMES !== undefined)
      ? Game.CONFIG.LOOP.FPS_RESUME_GRACE_FRAMES
      : 2;
    fpsRingHead = 0;
    fpsRingCount = 0;
    fpsRingSum = 0;
    renderFrameAccum = 0;
    fpsResumeGraceFrames = graceFrames !== undefined ? graceFrames : defaultGrace;
    if (typeof state !== 'undefined' && state) {
      if (state.debug) {
        state.debug.sampleTimer = 0;
        state.debug.frameCount = 0;
        if (resetDisplay) {
          var initFps = (Game.CONFIG && Game.CONFIG.LOOP && Game.CONFIG.LOOP.INITIAL_FPS) || 60;
          state.debug.fps = initFps;
          state.debug.fpsText = 'FPS: ' + initFps;
          state.debug.p95FrameMs = 16.7;
          if (state.perf) {
            state.perf.currentFps = initFps;
          }
        }
      }
    }
  }

  function sanitizeStageStars(rawStars) {
    var out = {};
    if (!rawStars || typeof rawStars !== 'object') {
      return out;
    }
    var keys = Object.keys(rawStars);
    for (var i = 0; i < keys.length; i++) {
      var k = String(keys[i]);
      var v = parseInt(rawStars[k], 10);
      if (!isNaN(v) && v >= 1) {
        out[k] = v > 3 ? 3 : v;
      }
    }
    return out;
  }

  function getTodayDateKey() {
    var d = new Date();
    var y = d.getFullYear();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return y + '-' + (m < 10 ? '0' + m : String(m)) + '-' + (day < 10 ? '0' + day : String(day));
  }

  function sanitizeBestRecords(rawList) {
    if (!Array.isArray(rawList)) {
      return [];
    }
    var out = [];
    for (var i = 0; i < rawList.length; i++) {
      var r = rawList[i];
      if (!r || typeof r !== 'object') continue;
      out.push({
        stage: Math.max(1, parseInt(r.stage, 10) || 1),
        arenaName: String(r.arenaName || ''),
        victory: !!r.victory,
        stars: Math.max(0, Math.min(3, parseInt(r.stars, 10) || 0)),
        kills: Math.max(0, parseInt(r.kills, 10) || 0),
        timeSec: Math.max(0, Math.round(Number(r.timeSec) || 0)),
        level: Math.max(1, parseInt(r.level, 10) || 1),
        date: String(r.date || '')
      });
    }
    return out;
  }

  function sanitizeCodex(rawCodex, clearedCount) {
    var forms = [0];
    var maxWeapons = [];
    var bosses = [];
    var stages = (Game.CONFIG && Game.CONFIG.STAGES) || [];
    if (rawCodex && typeof rawCodex === 'object') {
      if (Array.isArray(rawCodex.forms)) {
        for (var fi = 0; fi < rawCodex.forms.length; fi++) {
          var fv = parseInt(rawCodex.forms[fi], 10);
          if (!isNaN(fv) && fv >= 0 && fv <= 3 && forms.indexOf(fv) === -1) forms.push(fv);
        }
      }
      if (Array.isArray(rawCodex.maxWeapons)) {
        for (var wi = 0; wi < rawCodex.maxWeapons.length; wi++) {
          var wv = String(rawCodex.maxWeapons[wi] || '');
          if (wv && maxWeapons.indexOf(wv) === -1) maxWeapons.push(wv);
        }
      }
      if (Array.isArray(rawCodex.bosses)) {
        for (var bi = 0; bi < rawCodex.bosses.length; bi++) {
          var bv = String(rawCodex.bosses[bi] || '');
          if (bv && bosses.indexOf(bv) === -1) bosses.push(bv);
        }
      }
    }
    var clr = Math.max(0, parseInt(clearedCount, 10) || 0);
    for (var s = 0; s < clr && s < stages.length; s++) {
      var bn = stages[s] && stages[s].bossName;
      if (bn && bosses.indexOf(bn) === -1) bosses.push(bn);
    }
    return { forms: forms, maxWeapons: maxWeapons, bosses: bosses };
  }

  function createEmptyDailyQuestState(todayKey) {
    return {
      date: todayKey,
      progress: { kills: 0, powerRun: 0, bossKills: 0 },
      claimed: {}
    };
  }

  function sanitizeDailyQuestState(rawDate, rawProgress, rawClaimed) {
    var todayKey = getTodayDateKey();
    if (rawDate !== todayKey) {
      return createEmptyDailyQuestState(todayKey);
    }
    var prog = rawProgress && typeof rawProgress === 'object' ? rawProgress : {};
    var clm = rawClaimed && typeof rawClaimed === 'object' ? rawClaimed : {};
    var cleanClaimed = {};
    var cKeys = Object.keys(clm);
    for (var i = 0; i < cKeys.length; i++) {
      if (clm[cKeys[i]]) cleanClaimed[cKeys[i]] = true;
    }
    return {
      date: todayKey,
      progress: {
        kills: Math.max(0, parseInt(prog.kills, 10) || 0),
        powerRun: Math.max(0, parseInt(prog.powerRun, 10) || 0),
        bossKills: Math.max(0, parseInt(prog.bossKills, 10) || 0)
      },
      claimed: cleanClaimed
    };
  }

  function loadMetaProgress() {
    var cfg = Game.CONFIG;
    var totalStages = cfg.STAGES ? cfg.STAGES.length : 10;
    var defStage = (cfg.META && cfg.META.DEFAULT_STAGE) || 1;
    var initDq = createEmptyDailyQuestState(getTodayDateKey());
    var result = {
      maxUnlockedStage: defStage,
      clearedStageCount: 0,
      stageStars: {},
      pendingNextRunBlessing: false,
      pendingBlessingCount: 0,
      dailyBonusAtkPct: 0,
      dailyBonusDate: '',
      lastCheckInDate: '',
      checkInStreak: 0,
      dailyFirstClearDate: '',
      totalRuns: 0,
      dailyRunsDate: '',
      dailyRunsCount: 0,
      bestRecords: [],
      dailyQuestDate: initDq.date,
      dailyQuestProgress: initDq.progress,
      dailyQuestClaimed: initDq.claimed,
      codex: sanitizeCodex(null, 0),
      bonusRerolls: 0,
      catShards: 0,
      talentCoins: 0,
      gold: 0,
      unlockedSkills: [],
      unlockedSkins: [],
      equippedSkin: 'default'
    };

    // v2.25.1 QA-only：?qa=1&fresh=1 或 ?qa=1&stage=N 仅内存态启动，不读写玩家本地存档，方便线上新存档与 1~10 关逐关验收
    var qaSearch = (window.location && typeof window.location.search === 'string') ? window.location.search : '';
    var isQaMode = qaSearch.indexOf('qa=1') !== -1;
    var isQaFreshBoot = isQaMode && qaSearch.indexOf('fresh=1') !== -1;
    var qaStageRe = new RegExp('[?&]stage=(\\d+)');
    var qaStageMatch = isQaMode ? qaStageRe.exec(qaSearch) : null;
    var qaTargetStage = qaStageMatch ? Math.min(totalStages, Math.max(1, parseInt(qaStageMatch[1], 10) || 1)) : 0;
    if (isQaFreshBoot) {
      if (qaTargetStage > 0) {
        result.maxUnlockedStage = totalStages;
        result.qaInitialStage = qaTargetStage;
      }
      return result;
    }
    if (qaTargetStage > 0) {
      result.maxUnlockedStage = totalStages;
      result.qaInitialStage = qaTargetStage;
      return result;
    }

    try {
      var key = cfg.META && cfg.META.STORAGE_KEY;
      if (key && window.localStorage) {
        var raw = window.localStorage.getItem(key);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            var unlocked = parseInt(parsed.maxUnlockedStage, 10);
            var cleared = parseInt(parsed.clearedStageCount, 10);
            if (!isNaN(unlocked) && unlocked >= 1) {
              result.maxUnlockedStage = Math.min(totalStages, unlocked);
            }
            if (!isNaN(cleared) && cleared >= 0) {
              result.clearedStageCount = Math.min(totalStages, cleared);
            }
            result.stageStars = sanitizeStageStars(parsed.stageStars);
            // 兼容旧版存档：已首通关卡若尚未记录星级则按最低 1★ 补齐，避免出现「已首通 4 关」却显示「第 1 关尚未通关」矛盾
            for (var bs = 1; bs <= result.clearedStageCount; bs++) {
              var bKey = String(bs);
              if (!result.stageStars[bKey] || result.stageStars[bKey] < 1) {
                result.stageStars[bKey] = 1;
              }
            }
            result.pendingNextRunBlessing = !!parsed.pendingNextRunBlessing;
            result.pendingBlessingCount = Math.max(
              result.pendingNextRunBlessing ? 1 : 0,
              parseInt(parsed.pendingBlessingCount, 10) || 0
            );
            result.dailyBonusAtkPct = Math.max(0, parseInt(parsed.dailyBonusAtkPct, 10) || 0);
            result.dailyBonusDate = typeof parsed.dailyBonusDate === 'string' ? parsed.dailyBonusDate : '';
            result.lastCheckInDate = typeof parsed.lastCheckInDate === 'string' ? parsed.lastCheckInDate : '';
            result.checkInStreak = Math.max(0, parseInt(parsed.checkInStreak, 10) || 0);
            result.dailyFirstClearDate = typeof parsed.dailyFirstClearDate === 'string' ? parsed.dailyFirstClearDate : '';
            result.totalRuns = Math.max(0, parseInt(parsed.totalRuns, 10) || 0);
            var todayRunsKey = getTodayDateKey();
            result.dailyRunsDate = typeof parsed.dailyRunsDate === 'string' ? parsed.dailyRunsDate : '';
            result.dailyRunsCount = result.dailyRunsDate === todayRunsKey
              ? Math.max(0, parseInt(parsed.dailyRunsCount, 10) || 0)
              : 0;
            result.bestRecords = sanitizeBestRecords(parsed.bestRecords);
            var dqLoaded = sanitizeDailyQuestState(parsed.dailyQuestDate, parsed.dailyQuestProgress, parsed.dailyQuestClaimed);
            result.dailyQuestDate = dqLoaded.date;
            result.dailyQuestProgress = dqLoaded.progress;
            result.dailyQuestClaimed = dqLoaded.claimed;
            result.codex = sanitizeCodex(parsed.codex, result.clearedStageCount);
            result.bonusRerolls = Math.max(0, parseInt(parsed.bonusRerolls, 10) || 0);
            result.catShards = Math.max(0, parseInt(parsed.catShards, 10) || 0);
            result.talentCoins = Math.max(0, parseInt(parsed.talentCoins, 10) || 0);
            if (parsed.gold !== undefined && parsed.gold !== null && !isNaN(parseInt(parsed.gold, 10))) {
              result.gold = Math.max(0, parseInt(parsed.gold, 10) || 0);
            } else if (result.clearedStageCount > 0) {
              var retroPer = (cfg.SHOP && cfg.SHOP.GOLD_REWARDS && cfg.SHOP.GOLD_REWARDS.RETROACTIVE_GOLD_PER_CLEAR) || 120;
              result.gold = result.clearedStageCount * retroPer;
            }
            if (Array.isArray(parsed.unlockedSkills)) {
              var validShop = (cfg.WEAPONS && cfg.WEAPONS.SHOP_ORDER) || [];
              var cleanSkills = [];
              for (var us = 0; us < parsed.unlockedSkills.length; us++) {
                var skName = String(parsed.unlockedSkills[us]);
                if (validShop.indexOf(skName) !== -1 && cleanSkills.indexOf(skName) === -1) {
                  cleanSkills.push(skName);
                }
              }
              result.unlockedSkills = cleanSkills;
            }
            var validSkinsCfg = (cfg.SHOP && cfg.SHOP.SKINS) || [];
            var validSkinIds = [];
            for (var vsk = 0; vsk < validSkinsCfg.length; vsk++) {
              if (validSkinsCfg[vsk] && !validSkinsCfg[vsk].isDefault) {
                validSkinIds.push(validSkinsCfg[vsk].id);
              }
            }
            if (Array.isArray(parsed.unlockedSkins)) {
              var cleanSkins = [];
              for (var usk = 0; usk < parsed.unlockedSkins.length; usk++) {
                var sId = String(parsed.unlockedSkins[usk]);
                if (validSkinIds.indexOf(sId) !== -1 && cleanSkins.indexOf(sId) === -1) {
                  cleanSkins.push(sId);
                }
              }
              result.unlockedSkins = cleanSkins;
            }
            if (typeof parsed.equippedSkin === 'string') {
              var eq = parsed.equippedSkin;
              result.equippedSkin = (eq === 'default' || result.unlockedSkins.indexOf(eq) !== -1) ? eq : 'default';
            }
          }
        }
      }
    } catch (err) {
      // 忽略受限环境（隐私模式/沙箱）的 localStorage 异常
    }
    return result;
  }

  function saveMetaProgress(meta) {
    if (!meta) {
      return;
    }
    var qaSearchSave = (window.location && typeof window.location.search === 'string') ? window.location.search : '';
    if (qaSearchSave.indexOf('qa=1') !== -1 && (qaSearchSave.indexOf('fresh=1') !== -1 || new RegExp('[?&]stage=\\d+').test(qaSearchSave))) {
      return;
    }
    try {
      var key = Game.CONFIG.META && Game.CONFIG.META.STORAGE_KEY;
      if (key && window.localStorage) {
        var dqClean = sanitizeDailyQuestState(meta.dailyQuestDate, meta.dailyQuestProgress, meta.dailyQuestClaimed);
        window.localStorage.setItem(
          key,
          JSON.stringify({
            maxUnlockedStage: meta.maxUnlockedStage,
            clearedStageCount: meta.clearedStageCount,
            stageStars: sanitizeStageStars(meta.stageStars),
            pendingNextRunBlessing: !!(meta.pendingNextRunBlessing || (meta.pendingBlessingCount > 0)),
            pendingBlessingCount: Math.max(0, parseInt(meta.pendingBlessingCount, 10) || 0),
            dailyBonusAtkPct: Math.max(0, parseInt(meta.dailyBonusAtkPct, 10) || 0),
            dailyBonusDate: meta.dailyBonusDate || '',
            lastCheckInDate: meta.lastCheckInDate || '',
            checkInStreak: Math.max(0, parseInt(meta.checkInStreak, 10) || 0),
            dailyFirstClearDate: meta.dailyFirstClearDate || '',
            totalRuns: Math.max(0, parseInt(meta.totalRuns, 10) || 0),
            dailyRunsDate: meta.dailyRunsDate || getTodayDateKey(),
            dailyRunsCount: Math.max(0, parseInt(meta.dailyRunsCount, 10) || 0),
            bestRecords: sanitizeBestRecords(meta.bestRecords),
            dailyQuestDate: dqClean.date,
            dailyQuestProgress: dqClean.progress,
            dailyQuestClaimed: dqClean.claimed,
            codex: sanitizeCodex(meta.codex, meta.clearedStageCount),
            bonusRerolls: Math.max(0, parseInt(meta.bonusRerolls, 10) || 0),
            catShards: Math.max(0, parseInt(meta.catShards, 10) || 0),
            talentCoins: Math.max(0, parseInt(meta.talentCoins, 10) || 0),
            gold: Math.max(0, parseInt(meta.gold, 10) || 0),
            unlockedSkills: Array.isArray(meta.unlockedSkills) ? meta.unlockedSkills.slice() : [],
            unlockedSkins: Array.isArray(meta.unlockedSkins) ? meta.unlockedSkins.slice() : [],
            equippedSkin: typeof meta.equippedSkin === 'string' ? meta.equippedSkin : 'default'
          })
        );
      }
    } catch (err) {
      // 忽略写入受限异常
    }
  }

  function loadSettings() {
    var sCfg = Game.CONFIG.SETTINGS || {};
    var def = sCfg.DEFAULTS || { muted: false, bgmEnabled: true, showFps: false, screenShake: true, perfMode: 'auto' };
    var out = {
      muted: !!def.muted,
      bgmEnabled: def.bgmEnabled !== false,
      showFps: def.showFps !== false,
      screenShake: def.screenShake !== false,
      perfMode: def.perfMode === 'eco' ? 'eco' : 'auto'
    };
    try {
      var key = sCfg.STORAGE_KEY;
      if (key && window.localStorage) {
        var raw = window.localStorage.getItem(key);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            if (typeof parsed.muted === 'boolean') out.muted = parsed.muted;
            if (typeof parsed.bgmEnabled === 'boolean') out.bgmEnabled = parsed.bgmEnabled;
            if (typeof parsed.showFps === 'boolean') out.showFps = parsed.showFps;
            if (typeof parsed.screenShake === 'boolean') out.screenShake = parsed.screenShake;
            if (parsed.perfMode === 'eco' || parsed.perfMode === 'auto') out.perfMode = parsed.perfMode;
          }
        }
      }
    } catch (err) {
      // ignore
    }
    return out;
  }

  function saveSettings(settings) {
    if (!settings) return;
    try {
      var key = Game.CONFIG.SETTINGS && Game.CONFIG.SETTINGS.STORAGE_KEY;
      if (key && window.localStorage) {
        window.localStorage.setItem(key, JSON.stringify({
          muted: !!settings.muted,
          bgmEnabled: settings.bgmEnabled !== false,
          showFps: settings.showFps !== false,
          screenShake: settings.screenShake !== false,
          perfMode: settings.perfMode === 'eco' ? 'eco' : 'auto'
        }));
      }
    } catch (err) {
      // ignore
    }
  }

  function loadOnboardingProgress() {
    var result = {
      moveDone: false,
      ultDone: false
    };
    try {
      var key = Game.CONFIG.ONBOARDING && Game.CONFIG.ONBOARDING.STORAGE_KEY;
      if (key && window.localStorage) {
        var raw = window.localStorage.getItem(key);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            result.moveDone = !!parsed.moveDone;
            result.ultDone = !!parsed.ultDone;
          }
        }
      }
    } catch (err) {
      // 忽略受限环境异常
    }
    return result;
  }

  function saveOnboardingProgress(onb) {
    if (!onb) {
      return;
    }
    try {
      var key = Game.CONFIG.ONBOARDING && Game.CONFIG.ONBOARDING.STORAGE_KEY;
      if (key && window.localStorage) {
        window.localStorage.setItem(
          key,
          JSON.stringify({
            moveDone: !!onb.moveDone,
            ultDone: !!onb.ultDone
          })
        );
      }
    } catch (err) {
      // 忽略写入受限异常
    }
  }

  function getStageSpecByNum(stageNum) {
    var stages = Game.CONFIG.STAGES;
    var idx = (stageNum || 1) - 1;
    if (idx < 0) idx = 0;
    if (idx >= stages.length) idx = stages.length - 1;
    return stages[idx];
  }

  function createInitialState(existingMeta, targetStage, existingOnboarding) {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
    var wInit = cfg.WEAPONS.INITIAL_LEVELS;
    var startLv = cfg.EXP.START_LEVEL;
    var initialFps = cfg.LOOP.INITIAL_FPS;
    var firstThreshold = cfg.EXP.LEVEL_THRESHOLDS[0];
    var totalStages = cfg.STAGES.length;
    var onbCfg = cfg.ONBOARDING || { MOVE_TIP_DURATION: 4.0, ULT_READY_TIP_DURATION: 8.0 };

    var loaded = existingMeta || loadMetaProgress();
    var onbSaved = existingOnboarding || loadOnboardingProgress();
    var savedSettings = loadSettings();
    var maxUnlocked = Math.min(totalStages, Math.max(1, loaded.maxUnlockedStage || 1));
    var clearedCount = Math.min(totalStages, Math.max(0, loaded.clearedStageCount || 0));
    var stageStars = sanitizeStageStars(loaded.stageStars);
    var pendingBlessing = !!(loaded.pendingNextRunBlessing || (loaded.pendingBlessingCount > 0));
    var pendingBlessingCount = Math.max(pendingBlessing ? 1 : 0, loaded.pendingBlessingCount || 0);
    var todayKey = getTodayDateKey();
    var dailyAtkPct = loaded.dailyBonusDate === todayKey ? (loaded.dailyBonusAtkPct || 0) : 0;
    var curStage = targetStage !== undefined
      ? Math.min(totalStages, Math.max(1, targetStage))
      : (loaded.qaInitialStage ? Math.min(totalStages, Math.max(1, loaded.qaInitialStage)) : maxUnlocked);
    var stageSpec = getStageSpecByNum(curStage);
    var atkCapRatio = ((cfg.META_ATTACK_CAP_PCT || 24) / 100);
    var rawMetaAtk = clearedCount * (cfg.PERMA_ATK_BONUS_PER_CLEAR || 0) + (dailyAtkPct / 100);
    var atkMult = 1 + Math.min(atkCapRatio, rawMetaAtk);
    var scaledBossHp = Math.round(cfg.BOSS.MAX_HP * (stageSpec ? stageSpec.bossHpMult : 1));
    var shouldShowMoveTip = !onbSaved.moveDone && curStage === 1;

    return {
      elapsedTime: 0,
      stageBufferTimer: 0,
      paused: false,
      pauseReason: '', // '' | 'ready' | 'manual' | 'levelup' | 'revive' | 'result'
      meta: {
        currentStage: curStage,
        maxUnlockedStage: maxUnlocked,
        clearedStageCount: clearedCount,
        stageStars: stageStars,
        pendingNextRunBlessing: pendingBlessing,
        pendingBlessingCount: pendingBlessingCount,
        dailyBonusAtkPct: dailyAtkPct,
        dailyBonusDate: loaded.dailyBonusDate || '',
        lastCheckInDate: loaded.lastCheckInDate || '',
        checkInStreak: loaded.checkInStreak || 0,
        dailyFirstClearDate: loaded.dailyFirstClearDate || '',
        totalRuns: loaded.totalRuns || 0,
        dailyRunsDate: loaded.dailyRunsDate || getTodayDateKey(),
        dailyRunsCount: loaded.dailyRunsDate === getTodayDateKey() ? (loaded.dailyRunsCount || 0) : 0,
        bestRecords: sanitizeBestRecords(loaded.bestRecords),
        dailyQuestDate: sanitizeDailyQuestState(loaded.dailyQuestDate, loaded.dailyQuestProgress, loaded.dailyQuestClaimed).date,
        dailyQuestProgress: sanitizeDailyQuestState(loaded.dailyQuestDate, loaded.dailyQuestProgress, loaded.dailyQuestClaimed).progress,
        dailyQuestClaimed: sanitizeDailyQuestState(loaded.dailyQuestDate, loaded.dailyQuestProgress, loaded.dailyQuestClaimed).claimed,
        codex: sanitizeCodex(loaded.codex, clearedCount),
        bonusRerolls: Math.max(0, parseInt(loaded.bonusRerolls, 10) || 0),
        catShards: Math.max(0, parseInt(loaded.catShards, 10) || 0),
        talentCoins: Math.max(0, parseInt(loaded.talentCoins, 10) || 0),
        gold: Math.max(0, parseInt(loaded.gold, 10) || 0),
        unlockedSkills: Array.isArray(loaded.unlockedSkills) ? loaded.unlockedSkills.slice() : [],
        unlockedSkins: Array.isArray(loaded.unlockedSkins) ? loaded.unlockedSkins.slice() : [],
        equippedSkin: typeof loaded.equippedSkin === 'string' ? loaded.equippedSkin : 'default'
      },
      onboarding: {
        moveDone: !!onbSaved.moveDone,
        ultDone: !!onbSaved.ultDone,
        moveTipActive: shouldShowMoveTip,
        moveTipTimer: shouldShowMoveTip ? (onbCfg.MOVE_TIP_DURATION || 4.0) : 0,
        ultTipShown: false,
        ultTipTimer: 0,
        laserHintActive: false
      },
      perf: {
        lowPerfMode: savedSettings.perfMode === 'eco',
        severeLowFpsMode: false,
        criticalLowFpsMode: false,
        highDensityMode: false,
        ultraDensityMode: false,
        isMobile: !!(Game.Renderer && Game.Renderer.isMobileDevice && Game.Renderer.isMobileDevice()),
        expCompMult: 1.0,
        lastLighterCalls: 0,
        lastGroundZoneTextures: 0,
        lowFpsAccum: 0,
        severeFpsAccum: 0,
        criticalFpsAccum: 0,
        recoverFpsAccum: 0,
        consecutiveLowFrames: 0,
        consecutiveSevereFrames: 0,
        consecutiveCriticalFrames: 0,
        activePlaySeconds: 0,
        degradeTier: savedSettings.perfMode === 'eco' ? 1 : 0,
        degradeReason: savedSettings.perfMode === 'eco' ? 'manual_eco' : 'none',
        degradeHistory: [],
        criticalToastTimer: 0,
        criticalToastText: '',
        criticalToastShown: false,
        avgFrameMs: 16.67,
        p95FrameMs: 16.67,
        loopErrorCount: 0,
        consecutiveLoopErrors: 0,
        renderErrorCount: 0,
        lastRenderError: '',
        watchdogRecoveries: 0
      },
      settings: savedSettings,
      buildWarn: {
        firstChecked: false,
        secondChecked: false,
        triggeredCount: 0,
        rescueChestSpawned: false,
        lastEstKillSec: 0
      },
      uiPacing: {
        levelUpCooldown: 0,
        chestCooldown: 0,
        postReviveLockTimer: 0,
        lastModalSource: '',
        pendingMergedExtraLevels: 0
      },
      uiStats: {
        totalModals: 0,
        levelUpModals: 0,
        mergedLevelsApplied: 0,
        chestModals: 0,
        chestImmediateOpens: 0,
        pendingCapsuleOpens: 0,
        rescueModals: 0,
        blessingModals: 0,
        chainedPrevented: 0,
        autoResolvedOverBudget: 0,
        postReviveModalsBlocked: 0,
        lastReviveElapsed: -1,
        modalLog: []
      },
      endgameBuffs: {
        damagePct: 0,
        atkSpeedPct: 0,
        maxHpFlat: 0
      },
      player: {
        x: pCfg.START_X,
        y: pCfg.START_Y,
        vx: 0,
        vy: 0,
        speed: pCfg.MOVE_SPEED,
        pickupRadius: pCfg.PICKUP_RADIUS,
        attackSpeedMult: 1,
        atkMult: atkMult,
        radius: pCfg.RADIUS,
        hp: pCfg.MAX_HP,
        maxHp: pCfg.MAX_HP,
        invulnTimer: 0,
        hitFlashTimer: 0,
        facingSign: 1,
        aimAngle: 0,
        lookX: 0,
        lookY: 0,
        walkPhase: 0,
        lastStepIndex: 0,
        tailPhase: 0,
        idleTime: 0,
        moveBlend: 0,
        leanSkew: 0,
        // v2.21 预分配零 GC 二阶弹簧惯性物理态（驱动披风/头巾/围巾/羽翼/光环与悬空滑翔）
        rigPhysics: {
          velLagX: 0,
          velLagY: 0,
          velLagVx: 0,
          velLagVy: 0,
          turnWhip: 0,
          turnWhipVel: 0,
          breathPhase: 0,
          clothWavePhase: 0,
          wingPhase: 0,
          haloPhase: 0,
          hoverPhase: 0,
          hoverBank: 0
        },
        actionPopTimer: 0,
        actionPopDuration: pCfg.SPRITE_ANIM.ACTION_POP_DURATION,
        trailSampleTimer: 0,
        trails: (function () {
          var slots = pCfg.SPRITE_ANIM.TRAIL_SLOTS || 3;
          var arr = [];
          for (var t = 0; t < slots; t++) {
            arr.push({
              active: false,
              x: pCfg.START_X,
              y: pCfg.START_Y,
              facingSign: 1,
              hopY: 0,
              leanSkew: 0,
              alpha: 0
            });
          }
          return arr;
        })(),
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
        pendingLevelUps: 0,
        grantedCardKeys: Object.create(null),
        upgradeAuditLog: [],
        upgradeAuditViolations: 0
      },
      chest: {
        timer: 0,
        ready: false,
        pendingOpens: 0,
        rerollUsed: 0,
        blessingPendingOpens: 0
      },
      weapons: {
        orbitSword: wInit.orbitSword || 0,
        chainLightning: wInit.chainLightning || 0,
        frostNova: wInit.frostNova || 0,
        fireball: wInit.fireball || 0,
        goldChakram: wInit.goldChakram || 0,
        starTalisman: wInit.starTalisman || 0,
        jadeLotus: wInit.jadeLotus || 0
      },
      synergies: {
        stormFlame: false,
        frostBlade: false,
        bladeChakram: false,
        starLotus: false
      },
      eliteWaves: {
        triggeredMask: 0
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
        fireballTimer: 0.55,
        chakramTimer: 0.35,
        talismanTimer: 0.30,
        lotusTimer: 0.40
      },
      ultimate: {
        cooldownTimer: 0,
        phase: 'idle', // 'idle' | 'charge' | 'beam'
        timer: 0,
        duration: 0,
        angle: 0,
        targetAngle: 0,
        angularVel: 0,
        tickTimer: 0,
        sparkAccum: 0,
        historyAngles: new Float32Array((cfg.ULTIMATE.TRAIL_HISTORY_SIZE || 10) + 2),
        historyCount: 0,
        lastClearMetrics: null
      },
      evolution: {
        prevStageIndex: 0,
        stageIndex: 0,
        stageName: (function () {
          var eqId = typeof loaded.equippedSkin === 'string' ? loaded.equippedSkin : 'default';
          var skList = (cfg.SHOP && cfg.SHOP.SKINS) || [];
          for (var si = 0; si < skList.length; si++) {
            if (skList[si] && skList[si].id === eqId && skList[si].tierNames && skList[si].tierNames[0]) {
              return skList[si].tierNames[0];
            }
          }
          return cfg.EVOLUTION_STAGES[0].name;
        })(),
        bannerTitle: '',
        bannerSubtitle: '',
        bannerTimer: 0,
        transitionDuration: 0,
        transitionTimer: 0
      },
      boss: {
        name: stageSpec ? stageSpec.bossName : cfg.BOSS.NAME,
        active: false,
        warned: false,
        spawned: false,
        defeated: false,
        duelMode: false,
        victoryDelayTimer: 0,
        entity: null,
        phase: 1,
        hp: scaledBossHp,
        maxHp: scaledBossHp,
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
        reason: '', // 'boss_killed' | 'defeat'
        isFirstClear: false,
        starsEarned: 0,
        bestStars: stageStars[String(curStage)] || 0,
        blessingClaimed: false,
        newCodexEntries: []
      },
      combat: {
        activeEnemyCount: 0,
        activeGemCount: 0,
        targetEnemyCount: cfg.SPAWN.START_TARGET_COUNT,
        hardCap: cfg.SPAWN.HARD_CAP,
        killCount: 0,
        nextKillMilestoneIdx: 0,
        eliteKills: 0,
        shardsEarned: 0,
        goldEarned: 0,
        eliteFrenzyTimer: 0,
        rewardedAdsUsed: 0,
        lastRewardedAdElapsed: -999,
        ambientEliteTimer: 0,
        playerHitTimes: []
      },
      debug: {
        fps: initialFps,
        fpsText: 'FPS: ' + initialFps,
        p95FrameMs: 16.7,
        lowPerfMode: false,
        frameCount: 0,
        sampleTimer: 0
      }
    };
  }

  function resetStateInPlace(target, stageNum) {
    var keepMeta = {
      maxUnlockedStage: target.meta.maxUnlockedStage,
      clearedStageCount: target.meta.clearedStageCount,
      stageStars: target.meta.stageStars,
      pendingNextRunBlessing: target.meta.pendingNextRunBlessing,
      pendingBlessingCount: target.meta.pendingBlessingCount,
      dailyBonusAtkPct: target.meta.dailyBonusAtkPct,
      dailyBonusDate: target.meta.dailyBonusDate,
      lastCheckInDate: target.meta.lastCheckInDate,
      checkInStreak: target.meta.checkInStreak,
      dailyFirstClearDate: target.meta.dailyFirstClearDate,
      totalRuns: target.meta.totalRuns,
      dailyRunsDate: target.meta.dailyRunsDate,
      dailyRunsCount: target.meta.dailyRunsCount,
      bestRecords: target.meta.bestRecords,
      dailyQuestDate: target.meta.dailyQuestDate,
      dailyQuestProgress: target.meta.dailyQuestProgress,
      dailyQuestClaimed: target.meta.dailyQuestClaimed,
      codex: target.meta.codex,
      bonusRerolls: target.meta.bonusRerolls || 0,
      catShards: target.meta.catShards || 0,
      talentCoins: target.meta.talentCoins || 0,
      gold: target.meta.gold || 0,
      unlockedSkills: Array.isArray(target.meta.unlockedSkills) ? target.meta.unlockedSkills.slice() : [],
      unlockedSkins: Array.isArray(target.meta.unlockedSkins) ? target.meta.unlockedSkins.slice() : [],
      equippedSkin: typeof target.meta.equippedSkin === 'string' ? target.meta.equippedSkin : 'default'
    };
    var keepOnb = target.onboarding
      ? { moveDone: target.onboarding.moveDone, ultDone: target.onboarding.ultDone }
      : loadOnboardingProgress();
    var nextStage = stageNum !== undefined ? stageNum : target.meta.currentStage;
    var fresh = createInitialState(keepMeta, nextStage, keepOnb);

    target.elapsedTime = fresh.elapsedTime;
    target.stageBufferTimer = fresh.stageBufferTimer;
    target.paused = fresh.paused;
    target.pauseReason = fresh.pauseReason;
    target.meta = fresh.meta;
    target.onboarding = fresh.onboarding;
    target.perf = fresh.perf;
    target.buildWarn = fresh.buildWarn;
    target.uiPacing = fresh.uiPacing;
    target.uiStats = fresh.uiStats;
    target.endgameBuffs = fresh.endgameBuffs;
    target.player = fresh.player;
    target.camera = fresh.camera;
    target.progression = fresh.progression;
    target.chest = fresh.chest;
    target.weapons = fresh.weapons;
    target.synergies = fresh.synergies;
    target.eliteWaves = fresh.eliteWaves;
    target.passives = fresh.passives;
    target.weaponState = fresh.weaponState;
    target.ultimate = fresh.ultimate;
    target.evolution = fresh.evolution;
    target.boss = fresh.boss;
    target.revive = fresh.revive;
    target.result = fresh.result;
    target.combat = fresh.combat;
    target.debug.lowPerfMode = false;
    target.debug.frameCount = 0;
    target.debug.sampleTimer = 0;
  }

  var state = createInitialState();

  function consumePendingBlessingIfAny() {
    if (state.meta && (state.meta.pendingNextRunBlessing || state.meta.pendingBlessingCount > 0)) {
      var maxBless = (Game.CONFIG && Game.CONFIG.MAX_OPENING_BLESSINGS) || 1;
      var count = Math.min(maxBless, Math.max(1, state.meta.pendingBlessingCount || 1));
      state.meta.pendingNextRunBlessing = false;
      state.meta.pendingBlessingCount = 0;
      saveMetaProgress(state.meta);
      if (state.chest) {
        state.chest.blessingPendingOpens = count;
      }
    }
  }

  function handleClaimDailyCheckIn() {
    if (!state.meta) {
      return null;
    }
    var today = getTodayDateKey();
    if (state.meta.lastCheckInDate === today) {
      return null;
    }
    var retCfg = Game.CONFIG.RETENTION || {};
    var table = retCfg.DAILY_CHECKIN_REWARDS || [{ day: 1, title: '免费开局三选一赐福', blessingOpens: 1, bonusAtkPct: 0 }];
    var nextStreak = ((state.meta.checkInStreak || 0) % table.length) + 1;
    var reward = table[nextStreak - 1] || table[0];

    var maxBlessCap = (Game.CONFIG && Game.CONFIG.MAX_OPENING_BLESSINGS) || 1;
    var atkCapPct = (Game.CONFIG && Game.CONFIG.META_ATTACK_CAP_PCT) || 24;
    var permaPctNow = Math.round((state.meta.clearedStageCount || 0) * (Game.CONFIG.PERMA_ATK_BONUS_PER_CLEAR || 0) * 100);
    var alreadyHadBlessing = !!(state.meta.pendingNextRunBlessing || (state.meta.pendingBlessingCount || 0) >= maxBlessCap);
    state.meta.lastCheckInDate = today;
    state.meta.checkInStreak = nextStreak;
    state.meta.pendingNextRunBlessing = true;
    state.meta.pendingBlessingCount = Math.min(maxBlessCap, Math.max(state.meta.pendingBlessingCount || 0, reward.blessingOpens || 1));
    if (alreadyHadBlessing) {
      // 开局赐福已封顶 1 次：溢出部分自动转为非输出向碎片 + 刷新券
      state.meta.catShards = (state.meta.catShards || 0) + 15;
    }
    if (reward.shards > 0) {
      state.meta.catShards = (state.meta.catShards || 0) + reward.shards;
    }
    if (reward.bonusRerolls > 0) {
      state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + reward.bonusRerolls;
    }
    var checkInGold = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.GOLD_REWARDS && Game.CONFIG.SHOP.GOLD_REWARDS.CHECKIN_BONUS) || 50;
    state.meta.gold = (state.meta.gold || 0) + checkInGold;
    if (reward.bonusAtkPct > 0) {
      if (permaPctNow + (state.meta.dailyBonusAtkPct || 0) >= atkCapPct) {
        // 攻击加成已触顶 24%：溢出转为非输出向奖励（刷新券 + 猫神碎片）
        state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + 1;
        state.meta.catShards = (state.meta.catShards || 0) + 20;
      } else {
        state.meta.dailyBonusAtkPct = Math.max(state.meta.dailyBonusAtkPct || 0, reward.bonusAtkPct);
        state.meta.dailyBonusDate = today;
      }
    }
    saveMetaProgress(state.meta);
    if (Game.Combat && Game.Combat.recalcPlayerStats) {
      Game.Combat.recalcPlayerStats(state, 0);
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      if (state.pauseReason === 'ready') {
        Game.UI.showReadyModal(state);
      }
    }
    return reward;
  }

  function ensureTodayDailyQuests(meta) {
    var dq = sanitizeDailyQuestState(meta.dailyQuestDate, meta.dailyQuestProgress, meta.dailyQuestClaimed);
    meta.dailyQuestDate = dq.date;
    meta.dailyQuestProgress = dq.progress;
    meta.dailyQuestClaimed = dq.claimed;
  }

  function handleClaimDailyQuest(questId) {
    if (!state.meta || !questId) {
      return null;
    }
    ensureTodayDailyQuests(state.meta);
    var quests = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.DAILY_QUESTS) || [];
    var spec = null;
    for (var i = 0; i < quests.length; i++) {
      if (quests[i].id === questId) {
        spec = quests[i];
        break;
      }
    }
    if (!spec) {
      return null;
    }
    if (state.meta.dailyQuestClaimed[questId]) {
      return null;
    }
    var curVal = (state.meta.dailyQuestProgress && state.meta.dailyQuestProgress[spec.metric]) || 0;
    if (curVal < spec.target) {
      return null;
    }

    var maxBlessQ = (Game.CONFIG && Game.CONFIG.MAX_OPENING_BLESSINGS) || 1;
    var atkCapQ = (Game.CONFIG && Game.CONFIG.META_ATTACK_CAP_PCT) || 24;
    var permaPctQ = Math.round((state.meta.clearedStageCount || 0) * (Game.CONFIG.PERMA_ATK_BONUS_PER_CLEAR || 0) * 100);
    state.meta.dailyQuestClaimed[questId] = true;
    var questGold = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.GOLD_REWARDS && Game.CONFIG.SHOP.GOLD_REWARDS.QUEST_BONUS) || 45;
    state.meta.gold = (state.meta.gold || 0) + questGold;
    if (spec.rewardType === 'blessing') {
      var hadBlessQ = !!(state.meta.pendingNextRunBlessing || (state.meta.pendingBlessingCount || 0) >= maxBlessQ);
      state.meta.pendingNextRunBlessing = true;
      state.meta.pendingBlessingCount = Math.min(
        maxBlessQ,
        Math.max(state.meta.pendingBlessingCount || 0, spec.rewardAmount || 1)
      );
      if (hadBlessQ) {
        state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + 1;
        state.meta.catShards = (state.meta.catShards || 0) + 15;
      }
    } else if (spec.rewardType === 'reroll_shards') {
      state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + (spec.rewardAmount || 1);
      state.meta.catShards = (state.meta.catShards || 0) + (spec.shardsAmount || 30);
    } else if (spec.rewardType === 'dailyAtk') {
      var todayKey = getTodayDateKey();
      var baseDaily = state.meta.dailyBonusDate === todayKey ? (state.meta.dailyBonusAtkPct || 0) : 0;
      if (permaPctQ + baseDaily >= atkCapQ) {
        state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + 1;
        state.meta.catShards = (state.meta.catShards || 0) + 20;
      } else {
        state.meta.dailyBonusDate = todayKey;
        state.meta.dailyBonusAtkPct = Math.max(baseDaily, spec.rewardAmount || 6);
      }
    }
    saveMetaProgress(state.meta);
    if (Game.Combat && Game.Combat.recalcPlayerStats) {
      Game.Combat.recalcPlayerStats(state, 0);
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      if (state.pauseReason === 'ready') {
        Game.UI.showReadyModal(state);
      } else if (state.pauseReason === 'result') {
        if (Game.UI.refreshResultQuests) {
          Game.UI.refreshResultQuests(state);
        } else {
          Game.UI.showResultModal(state);
        }
      }
    }
    return spec;
  }

  function updateDailyQuestsAndCodexOnFinish(victory) {
    var newlyUnlocked = [];
    if (!state.meta) {
      return newlyUnlocked;
    }
    ensureTodayDailyQuests(state.meta);
    var prog = state.meta.dailyQuestProgress;
    var runKills = (state.combat && state.combat.killCount) || 0;
    prog.kills = (prog.kills || 0) + runKills;

    var wCfg = Game.CONFIG.WEAPONS || {};
    var maxLv = wCfg.MAX_LEVEL || 5;
    var wOrder = wCfg.ORDER || [];
    var hasMaxW = false;
    state.meta.codex = sanitizeCodex(state.meta.codex, state.meta.clearedStageCount);
    var codex = state.meta.codex;

    for (var wi = 0; wi < wOrder.length; wi++) {
      var wk = wOrder[wi];
      if (state.weapons && (state.weapons[wk] || 0) >= maxLv) {
        hasMaxW = true;
        if (codex.maxWeapons.indexOf(wk) === -1) {
          codex.maxWeapons.push(wk);
          var wSpec = wCfg[wk];
          newlyUnlocked.push('觉醒武器·' + ((wSpec && (wSpec.shortName || wSpec.name)) || wk));
        }
      }
    }
    if (((state.progression && state.progression.level) || 1) >= 10 || hasMaxW) {
      prog.powerRun = Math.max(prog.powerRun || 0, 1);
    }
    if (victory) {
      prog.bossKills = (prog.bossKills || 0) + 1;
      var stageSpec = getStageSpecByNum(state.meta.currentStage);
      var bossName = (state.boss && state.boss.name) || (stageSpec && stageSpec.bossName) || '';
      if (bossName && codex.bosses.indexOf(bossName) === -1) {
        codex.bosses.push(bossName);
        newlyUnlocked.push('首克 Boss·' + bossName);
      }
    }
    var evoIdx = (state.evolution && state.evolution.stageIndex) || 0;
    var evoStages = Game.CONFIG.EVOLUTION_STAGES || [];
    for (var ei = 0; ei <= evoIdx && ei < evoStages.length; ei++) {
      if (codex.forms.indexOf(ei) === -1) {
        codex.forms.push(ei);
        newlyUnlocked.push('进化形态·' + (evoStages[ei].name || ('形态' + ei)));
      }
    }
    return newlyUnlocked;
  }

  function getRetentionSummary() {
    var meta = state.meta || {};
    ensureTodayDailyQuests(meta);
    var starInfo = Game.Combat && Game.Combat.getStarMilestoneBonuses
      ? Game.Combat.getStarMilestoneBonuses(state)
      : { totalStars: 0, unlockedCount: 0, totalCount: 0, nextMilestone: null };
    var talentInfo = Game.Combat && Game.Combat.getTalentMilestoneBonuses
      ? Game.Combat.getTalentMilestoneBonuses(state)
      : { totalCoins: meta.talentCoins || 0, unlockedCount: 0, totalCount: 0, nextMilestone: null };
    var qDefs = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.DAILY_QUESTS) || [];
    var quests = [];
    var claimableCount = 0;
    for (var i = 0; i < qDefs.length; i++) {
      var q = qDefs[i];
      var cur = (meta.dailyQuestProgress && meta.dailyQuestProgress[q.metric]) || 0;
      var done = cur >= q.target;
      var claimed = !!(meta.dailyQuestClaimed && meta.dailyQuestClaimed[q.id]);
      if (done && !claimed) claimableCount += 1;
      quests.push({
        id: q.id,
        title: q.title,
        current: Math.min(q.target, cur),
        target: q.target,
        done: done,
        claimed: claimed,
        rewardLabel: q.rewardLabel
      });
    }
    var codex = sanitizeCodex(meta.codex, meta.clearedStageCount);
    var bossCatalog = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.CODEX && Game.CONFIG.RETENTION.CODEX.BOSS_NAMES) || [];
    var skinList = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.CAT_SKIN_MILESTONES) || [];
    var curShards = Math.max(0, meta.catShards || 0);
    var nextSkin = null;
    for (var sm = 0; sm < skinList.length; sm++) {
      if (curShards < skinList[sm].shards) {
        nextSkin = skinList[sm];
        break;
      }
    }
    return {
      stars: starInfo,
      talents: talentInfo,
      quests: quests,
      claimableQuestCount: claimableCount,
      catShards: curShards,
      bonusRerolls: Math.max(0, meta.bonusRerolls || 0),
      nextSkinMilestone: nextSkin,
      codex: {
        forms: codex.forms.length,
        formsTotal: (Game.CONFIG.EVOLUTION_STAGES && Game.CONFIG.EVOLUTION_STAGES.length) || 4,
        maxWeapons: codex.maxWeapons.length,
        maxWeaponsTotal: (Game.CONFIG.WEAPONS && Game.CONFIG.WEAPONS.ORDER && Game.CONFIG.WEAPONS.ORDER.length) || 4,
        bosses: codex.bosses.length,
        bossesTotal: bossCatalog.length || 7
      }
    };
  }

  function recordRunToLeaderboard(victory, starsEarned) {
    if (!state.meta) {
      return;
    }
    var stageSpec = getStageSpecByNum(state.meta.currentStage);
    var retCfg = Game.CONFIG.RETENTION || {};
    var maxN = retCfg.MAX_LEADERBOARD_ENTRIES || 5;
    var list = sanitizeBestRecords(state.meta.bestRecords);
    list.push({
      stage: state.meta.currentStage || 1,
      arenaName: stageSpec ? stageSpec.arenaName : ('第' + (state.meta.currentStage || 1) + '关'),
      victory: !!victory,
      stars: starsEarned || 0,
      kills: (state.combat && state.combat.killCount) || 0,
      timeSec: Math.round(state.elapsedTime || 0),
      level: (state.progression && state.progression.level) || 1,
      date: getTodayDateKey()
    });
    list.sort(function (a, b) {
      if (a.victory !== b.victory) return a.victory ? -1 : 1;
      if (a.stage !== b.stage) return b.stage - a.stage;
      if (a.stars !== b.stars) return b.stars - a.stars;
      return b.kills - a.kills;
    });
    state.meta.bestRecords = list.slice(0, maxN);
    state.meta.totalRuns = (state.meta.totalRuns || 0) + 1;
    var todayRunK = getTodayDateKey();
    if (state.meta.dailyRunsDate !== todayRunK) {
      state.meta.dailyRunsDate = todayRunK;
      state.meta.dailyRunsCount = 1;
    } else {
      state.meta.dailyRunsCount = (state.meta.dailyRunsCount || 0) + 1;
    }
  }

  function syncAudioBgmState() {
    if (!Game.Audio || !Game.Audio.setBgmMode) {
      return;
    }
    var reason = state.pauseReason;
    if (state.paused) {
      if (reason === 'ready') {
        if (Game.Audio.setBgmPaused) Game.Audio.setBgmPaused(false);
        if (Game.Audio.setBgmDucked) Game.Audio.setBgmDucked(false);
        Game.Audio.setBgmMode('lobby');
      } else if (reason === 'levelup' || reason === 'revive') {
        if (Game.Audio.setBgmPaused) Game.Audio.setBgmPaused(false);
        if (Game.Audio.setBgmDucked) Game.Audio.setBgmDucked(true);
        Game.Audio.setBgmMode(state.boss && state.boss.active ? 'boss' : 'battle');
      } else if (reason === 'result') {
        if (Game.Audio.setBgmPaused) Game.Audio.setBgmPaused(true);
        if (Game.Audio.setBgmDucked) Game.Audio.setBgmDucked(false);
        Game.Audio.setBgmMode('none');
      } else {
        if (Game.Audio.setBgmPaused) Game.Audio.setBgmPaused(true);
      }
    } else {
      if (Game.Audio.setBgmPaused) Game.Audio.setBgmPaused(false);
      if (Game.Audio.setBgmDucked) Game.Audio.setBgmDucked(false);
      if (state.boss && state.boss.defeated) {
        Game.Audio.setBgmMode('none');
      } else {
        Game.Audio.setBgmMode(state.boss && state.boss.active ? 'boss' : 'battle');
      }
    }
  }

  function setPauseState(isPaused, reason) {
    state.paused = isPaused;
    state.pauseReason = isPaused ? reason : '';
    canvasNeedsRedraw = true;
    if (Game.Input) {
      Game.Input.setPaused(isPaused);
    }
    syncAudioBgmState();
    if (!isPaused) {
      // v2.9 恢复战斗时重置帧率窗口与轻量宽限期（默认 2 帧），迅速反映真实 FPS
      lastTimestamp = 0;
      renderFrameAccum = 0;
      resetFpsWindow();
      if (state && state.debug) {
        state.debug.sampleTimer = 0;
        state.debug.frameCount = 0;
      }
      if (state && state.perf) {
        state.perf.lowFpsAccum = 0;
        state.perf.recoverFpsAccum = 0;
      }
    }
  }

  function enterResult(isVictory, reason) {
    var victory = !!isVictory;
    var isFirstClear = false;
    var starsEarned = 0;
    var bestStars = 0;

    if (state.meta) {
      var totalStages = Game.CONFIG.STAGES.length;
      var curStage = state.meta.currentStage;
      var stageKey = String(curStage);
      if (!state.meta.stageStars) {
        state.meta.stageStars = {};
      }
      bestStars = state.meta.stageStars[stageKey] || 0;

      if (victory) {
        // 1★: 击败 Boss 通关；2★: 未用复活；3★: 未用复活且终局血量 >= 40%
        starsEarned = 1;
        var noRevive = !state.revive || state.revive.usedCount === 0;
        var hpRatio = state.player && state.player.maxHp > 0 ? (state.player.hp / state.player.maxHp) : 0;
        var star3Ratio = (Game.CONFIG.RESULT_INCENTIVE && Game.CONFIG.RESULT_INCENTIVE.STAR_3_MIN_HP_RATIO) || 0.40;
        if (noRevive) {
          starsEarned = hpRatio >= star3Ratio ? 3 : 2;
        }
        var metaChanged = false;
        if (starsEarned > bestStars) {
          bestStars = starsEarned;
          state.meta.stageStars[stageKey] = bestStars;
          metaChanged = true;
        }
        // 仅首次通关该关卡时累加永久基础攻击加成与解锁下一关，防止重复刷低关无限叠攻
        if (curStage > state.meta.clearedStageCount) {
          isFirstClear = true;
          state.meta.clearedStageCount = Math.min(totalStages, curStage);
          state.meta.maxUnlockedStage = Math.min(totalStages, Math.max(state.meta.maxUnlockedStage, curStage + 1));
          metaChanged = true;
          if (Game.Combat) {
            Game.Combat.recalcPlayerStats(state, 0);
          }
        }
        if (victory && state.meta.dailyFirstClearDate !== getTodayDateKey()) {
          state.meta.dailyFirstClearDate = getTodayDateKey();
          state.meta.pendingNextRunBlessing = true;
          state.meta.pendingBlessingCount = Math.max(1, state.meta.pendingBlessingCount || 0);
          metaChanged = true;
        }
        if (metaChanged) {
          saveMetaProgress(state.meta);
        }
      }
      var runShards = (state.combat && state.combat.shardsEarned) || 0;
      if (runShards > 0) {
        state.meta.catShards = (state.meta.catShards || 0) + runShards;
      }
      // v2.8 失败局保底天赋币结算：无论胜负均按存活秒数 + 击杀数 + Boss 削血发放天赋币
      var tcCfg = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.TALENT_COINS) || {};
      var bossDealtPctCalc = 0;
      if (victory) {
        bossDealtPctCalc = 100;
      } else if (state.boss && state.boss.spawned && state.boss.maxHp > 0) {
        bossDealtPctCalc = Math.max(0, Math.min(100, Math.round((1 - state.boss.hp / state.boss.maxHp) * 100)));
      }
      var runTalentCoins = Math.max(
        tcCfg.MIN_PER_RUN || 10,
        Math.floor((state.elapsedTime || 0) / (tcCfg.SEC_DIVISOR || 6)) +
        Math.floor(((state.combat && state.combat.killCount) || 0) / (tcCfg.KILLS_DIVISOR || 25)) +
        (victory ? (tcCfg.VICTORY_BONUS || 30) : Math.floor(bossDealtPctCalc * (tcCfg.BOSS_DEALT_PCT_MULT || 0.25)))
      );
      state.meta.talentCoins = (state.meta.talentCoins || 0) + runTalentCoins;
      // v2.11 通用货币「喵金币」结算：首通丰厚奖励 + 常规通关递增 + 失败局保底 + 局内精英/Boss 掉落
      var grCfg = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.GOLD_REWARDS) || {};
      var inRunGold = (state.combat && state.combat.goldEarned) || 0;
      var runGoldEarned = 0;
      if (victory) {
        if (isFirstClear) {
          runGoldEarned = (grCfg.FIRST_CLEAR_BASE || 160) + Math.max(0, curStage - 1) * (grCfg.FIRST_CLEAR_PER_STAGE || 20) + inRunGold;
        } else {
          runGoldEarned = (grCfg.CLEAR_BASE || 95) + Math.max(0, curStage - 1) * (grCfg.CLEAR_PER_STAGE || 15) + inRunGold;
        }
      } else {
        runGoldEarned = Math.max(
          grCfg.DEFEAT_MIN || 25,
          Math.floor((state.elapsedTime || 0) / (grCfg.DEFEAT_SEC_DIVISOR || 5)) +
          Math.floor(((state.combat && state.combat.killCount) || 0) / (grCfg.DEFEAT_KILLS_DIVISOR || 20)) +
          inRunGold
        );
      }
      state.meta.gold = (state.meta.gold || 0) + runGoldEarned;
      recordRunToLeaderboard(victory, starsEarned);
      var newCodex = updateDailyQuestsAndCodexOnFinish(victory);
      saveMetaProgress(state.meta);
    }

    state.result.finished = true;
    state.result.victory = victory;
    state.result.reason = reason || (victory ? 'boss_killed' : 'defeat');
    state.result.isFirstClear = isFirstClear;
    state.result.starsEarned = starsEarned;
    state.result.bestStars = bestStars;
    state.result.blessingClaimed = false;
    state.result.shardsEarned = (state.combat && state.combat.shardsEarned) || 0;
    state.result.talentCoinsEarned = typeof runTalentCoins === 'number' ? runTalentCoins : 0;
    state.result.goldEarned = typeof runGoldEarned === 'number' ? runGoldEarned : 0;
    state.result.newCodexEntries = newCodex || [];

    setPauseState(true, 'result');
    if (Game.Audio) {
      if (victory && Game.Audio.playVictory) {
        Game.Audio.playVictory();
      } else if (!victory && Game.Audio.playDefeat) {
        Game.Audio.playDefeat();
      }
    }
    if (Game.UI) {
      Game.UI.hideUpgradeModal();
      Game.UI.hidePauseModal();
      Game.UI.hideReviveModal();
      Game.UI.forceRefresh(state);
      Game.UI.showResultModal(state);
    }
  }

  function getTotalPendingRewards() {
    var rescue = (state.chest && state.chest.weaponRescuePendingOpens) || 0;
    var bless = (state.chest && state.chest.blessingPendingOpens) || 0;
    var chest = (state.chest && state.chest.pendingOpens) || 0;
    var lvup = (state.progression && state.progression.pendingLevelUps) || 0;
    return rescue + bless + chest + lvup;
  }

  function recordModalEvent(source) {
    if (!state || !state.uiStats) {
      return;
    }
    var lastRev = state.uiStats.lastReviveElapsed;
    var postRevDelta = (lastRev !== undefined && lastRev >= 0)
      ? Math.round((state.elapsedTime - lastRev) * 100) / 100
      : null;
    if (!Array.isArray(state.uiStats.modalLog)) {
      state.uiStats.modalLog = [];
    }
    state.uiStats.modalLog.push({
      time: Math.round((state.elapsedTime || 0) * 100) / 100,
      level: (state.progression && state.progression.level) || 1,
      source: source,
      postReviveDelta: postRevDelta
    });
  }

  function resolvePendingOverModalBudget() {
    if (!Game.Combat || !Game.Combat.applyBudgetAutoReward) {
      return false;
    }
    var resolved = 0;
    // v2.22：超额预算自动结算仅处理常规升级，绝不吞掉主动拾取的奇遇宝箱/应急箱/开局赐福
    if (state.progression && state.progression.pendingLevelUps > 0) {
      var lc = state.progression.pendingLevelUps;
      state.progression.pendingLevelUps = 0;
      var autoApplied = Game.Combat.applyBudgetAutoReward(state, lc, 'levelup');
      resolved += lc;
      if (state.perf && autoApplied && autoApplied.length > 0) {
        state.perf.criticalToastText = '⚡ 满额自动强化：' + autoApplied[0] + (autoApplied.length > 1 ? (' 等 ' + autoApplied.length + ' 项') : '');
        state.perf.criticalToastTimer = 2.6;
      }
    }
    if (resolved > 0 && state.uiStats) {
      state.uiStats.autoResolvedOverBudget = (state.uiStats.autoResolvedOverBudget || 0) + resolved;
    }
    return resolved > 0;
  }

  function openNextUpgradeIfPending(isChained, forceOpenNow) {
    if (state.result.finished) {
      return false;
    }

    var uiQueueCfg = Game.CONFIG.UI_QUEUE || {};
    // 复活后 5 秒保护期（保护期结束自动弹出；若玩家主动点击左上角待选胶囊则立即响应）
    if (!forceOpenNow && state.uiPacing && (state.uiPacing.postReviveLockTimer || 0) > 0) {
      if (state.uiStats) {
        state.uiStats.postReviveModalsBlocked = (state.uiStats.postReviveModalsBlocked || 0) + 1;
      }
      return false;
    }

    var openGuardSec = uiQueueCfg.MODAL_OPEN_INPUT_GUARD_SECONDS !== undefined ? uiQueueCfg.MODAL_OPEN_INPUT_GUARD_SECONDS : 0.45;
    var guardSec = forceOpenNow ? 0 : (isChained ? (uiQueueCfg.CHAIN_INPUT_GUARD_SECONDS || 0.45) : openGuardSec);

    // -1. 最高优：Boss 前输出预警空投的【武器强化应急宝箱】（100% 必弹，不受预算封顶）
    if (state.chest && state.chest.weaponRescuePendingOpens > 0) {
      state.chest.weaponRescuePendingOpens -= 1;
      if (state.uiPacing) {
        state.uiPacing.lastModalSource = 'weapon_rescue';
        state.uiPacing.pendingMergedExtraLevels = 0;
      }
      if (state.uiStats) {
        state.uiStats.totalModals += 1;
        state.uiStats.rescueModals += 1;
        recordModalEvent('weapon_rescue');
      }
      setPauseState(true, 'levelup');
      var rescueChoices = Game.Combat.rollUpgradeChoices(state, { source: 'weapon_rescue' });
      if (Game.UI) {
        Game.UI.forceRefresh(state);
        Game.UI.showUpgradeModal(state, rescueChoices, 'weapon_rescue', {
          remainingQueue: getTotalPendingRewards(),
          inputGuardSeconds: guardSec
        });
      }
      return true;
    }

    // 0. 开局赐福免费三选一（100% 必弹，不受预算封顶）
    if (state.chest && state.chest.blessingPendingOpens > 0) {
      state.chest.blessingPendingOpens -= 1;
      if (state.uiPacing) {
        state.uiPacing.lastModalSource = 'blessing';
        state.uiPacing.pendingMergedExtraLevels = 0;
      }
      if (state.uiStats) {
        state.uiStats.totalModals += 1;
        state.uiStats.blessingModals += 1;
        recordModalEvent('blessing');
      }
      setPauseState(true, 'levelup');
      var blessingChoices = Game.Combat.rollUpgradeChoices(state, { source: 'blessing' });
      if (Game.UI) {
        Game.UI.forceRefresh(state);
        Game.UI.showUpgradeModal(state, blessingChoices, 'blessing', {
          remainingQueue: getTotalPendingRewards(),
          inputGuardSeconds: guardSec
        });
      }
      return true;
    }

    // 1. 奇遇宝箱：v2.23 主动拾取即吃即开（CHEST_BYPASS_MODAL_BUDGET 确保 100% 弹三选一，绝不被升级冷却或预算吞没）
    var chestBypassBudget = uiQueueCfg.CHEST_BYPASS_MODAL_BUDGET !== false;
    var chestImmediate = uiQueueCfg.CHEST_IMMEDIATE_ON_PICKUP !== false;
    var chestCooldownOk = forceOpenNow || !state.uiPacing || (state.uiPacing.chestCooldown || 0) <= 0;
    var maxModals = uiQueueCfg.MAX_MODALS_PER_RUN || 6;
    var chestBudgetOk = chestBypassBudget || !state.uiStats || (state.uiStats.totalModals || 0) < maxModals;
    if (state.chest && state.chest.pendingOpens > 0 && (chestCooldownOk || chestImmediate && (state.uiPacing.chestCooldown || 0) <= 0)) {
      if (chestBudgetOk) {
        state.chest.pendingOpens -= 1;
        if (state.uiPacing) {
          state.uiPacing.lastModalSource = 'chest';
          state.uiPacing.pendingMergedExtraLevels = 0;
        }
        if (state.uiStats) {
          state.uiStats.totalModals += 1;
          state.uiStats.chestModals += 1;
          state.uiStats.chestImmediateOpens = (state.uiStats.chestImmediateOpens || 0) + 1;
          recordModalEvent('chest');
        }
        setPauseState(true, 'levelup');
        var chestChoices = Game.Combat.rollUpgradeChoices(state, { source: 'chest' });
        if (Game.UI) {
          Game.UI.forceRefresh(state);
          Game.UI.showUpgradeModal(state, chestChoices, 'chest', {
            remainingQueue: getTotalPendingRewards(),
            inputGuardSeconds: guardSec
          });
        }
        return true;
      }
    }

    // 2. 常规升级三选一（独立升级预算 <= 22 次；Lv.5~9 间隔 4.0s，Lv.10+ 间隔 6.5s，等待期左上角胶囊一键立开）
    if (state.progression.pendingLevelUps > 0) {
      if (state.uiStats && (state.uiStats.levelUpModals || 0) >= maxModals) {
        resolvePendingOverModalBudget();
        return false;
      }
      var lvCooldownOk = forceOpenNow || !state.uiPacing || (state.uiPacing.levelUpCooldown || 0) <= 0;
      var bossBurstTh = uiQueueCfg.BOSS_PENDING_BURST_THRESHOLD || 3;
      var canOpenLv = lvCooldownOk || (state.boss && state.boss.active && state.progression.pendingLevelUps >= bossBurstTh);
      if (canOpenLv) {
        var mergeStartLv = uiQueueCfg.MID_MERGE_START_LEVEL || uiQueueCfg.LATE_MERGE_START_LEVEL || 5;
        var maxMerge = uiQueueCfg.LATE_MAX_MERGE_LEVELS || 3;
        var takeCount = 1;
        if (state.progression.level >= mergeStartLv && state.progression.pendingLevelUps >= 2) {
          takeCount = Math.min(maxMerge, state.progression.pendingLevelUps);
        }
        state.progression.pendingLevelUps -= takeCount;
        if (state.uiPacing) {
          state.uiPacing.lastModalSource = 'levelup';
          state.uiPacing.pendingMergedExtraLevels = takeCount - 1;
        }
        if (state.uiStats) {
          state.uiStats.totalModals += 1;
          state.uiStats.levelUpModals += 1;
          recordModalEvent('levelup');
        }
        setPauseState(true, 'levelup');
        if (Game.Audio) {
          Game.Audio.playLevelUp();
        }
        var choices = Game.Combat.rollUpgradeChoices(state, { source: 'levelup' });
        if (Game.UI) {
          Game.UI.forceRefresh(state);
          Game.UI.showUpgradeModal(state, choices, 'levelup', {
            remainingQueue: getTotalPendingRewards(),
            inputGuardSeconds: guardSec,
            mergedCount: takeCount
          });
        }
        return true;
      }
    }

    return false;
  }

  function handleOpenPendingReward() {
    if (!state || state.paused || (state.result && state.result.finished)) {
      return false;
    }
    if (state.uiPacing) {
      state.uiPacing.levelUpCooldown = 0;
      state.uiPacing.chestCooldown = 0;
      state.uiPacing.postReviveLockTimer = 0;
    }
    var opened = openNextUpgradeIfPending(false, true);
    if (opened && state.uiStats) {
      state.uiStats.pendingCapsuleOpens = (state.uiStats.pendingCapsuleOpens || 0) + 1;
    }
    return opened;
  }

  function handleChestReroll(currentChoices) {
    if (state.pauseReason !== 'levelup' || !state.chest) {
      return null;
    }
    var maxRerolls = (Game.CONFIG.CHEST && Game.CONFIG.CHEST.MAX_REROLLS_PER_RUN) || 1;
    var hasFreeTicket = !!(state.meta && state.meta.bonusRerolls > 0);
    var maxAdCap = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_POLICY && Game.CONFIG.RETENTION.AD_POLICY.MAX_REWARDED_PER_RUN) || 2;
    if (!hasFreeTicket && (state.chest.rerollUsed >= maxRerolls || (state.combat && state.combat.rewardedAdsUsed >= maxAdCap))) {
      return null;
    }
    if (hasFreeTicket) {
      state.meta.bonusRerolls = Math.max(0, (state.meta.bonusRerolls || 0) - 1);
      saveMetaProgress(state.meta);
    } else {
      state.chest.rerollUsed += 1;
      var adFwR = Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_FRAMEWORK;
      if (state.combat && adFwR && adFwR.ENABLED && adFwR.SDK_CONNECTED) {
        state.combat.rewardedAdsUsed = (state.combat.rewardedAdsUsed || 0) + 1;
      }
    }
    var excludeIds = [];
    if (currentChoices && currentChoices.length) {
      for (var i = 0; i < currentChoices.length; i++) {
        if (currentChoices[i] && currentChoices[i].id) {
          excludeIds.push(currentChoices[i].id);
        }
      }
    }
    var nextChoices = Game.Combat.rollUpgradeChoices(state, {
      source: 'chest',
      excludeIds: excludeIds,
      preferHighTier: true
    });
    if (Game.UI) {
      Game.UI.showUpgradeModal(state, nextChoices, 'chest', {
        remainingQueue: getTotalPendingRewards(),
        inputGuardSeconds: 0
      });
    }
    return nextChoices;
  }

  function handleClaimNextRunBlessing() {
    if (state.pauseReason !== 'result' || !state.result || !state.meta) {
      return false;
    }
    if (state.result.blessingClaimed) {
      return false;
    }
    var maxBlessRes = (Game.CONFIG && Game.CONFIG.MAX_OPENING_BLESSINGS) || 1;
    var maxAdCapB = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_POLICY && Game.CONFIG.RETENTION.AD_POLICY.MAX_REWARDED_PER_RUN) || 2;
    if (state.combat && (state.combat.rewardedAdsUsed || 0) >= maxAdCapB) {
      return false;
    }
    if (state.combat) {
      var adFwCheck = Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_FRAMEWORK;
      if (adFwCheck && adFwCheck.ENABLED && adFwCheck.SDK_CONNECTED) {
        state.combat.rewardedAdsUsed = (state.combat.rewardedAdsUsed || 0) + 1;
      }
    }
    var hadBlessRes = !!(state.meta.pendingNextRunBlessing || (state.meta.pendingBlessingCount || 0) >= maxBlessRes);
    state.result.blessingClaimed = true;
    state.meta.pendingNextRunBlessing = true;
    state.meta.pendingBlessingCount = maxBlessRes;
    if (hadBlessRes) {
      state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + 1;
      state.meta.catShards = (state.meta.catShards || 0) + 15;
    }
    saveMetaProgress(state.meta);
    if (Game.UI) {
      Game.UI.showResultModal(state);
    }
    return true;
  }

  function handleSelectUpgrade(choice) {
    if (state.pauseReason !== 'levelup') {
      return;
    }
    Game.Combat.applyUpgradeChoice(state, choice);
    var extraMerged = (state.uiPacing && state.uiPacing.pendingMergedExtraLevels) || 0;
    if (extraMerged > 0) {
      state.uiPacing.pendingMergedExtraLevels = 0;
      if (Game.Combat && Game.Combat.applyMergedBonusLevels) {
        Game.Combat.applyMergedBonusLevels(state, extraMerged);
      }
      if (state.uiStats) {
        state.uiStats.mergedLevelsApplied += extraMerged;
      }
    }
    var sa = Game.CONFIG.PLAYER.SPRITE_ANIM;
    if (state.player && sa) {
      state.player.actionPopDuration = sa.ACTION_POP_DURATION;
      state.player.actionPopTimer = sa.ACTION_POP_DURATION;
    }
    if (Game.UI) {
      Game.UI.hideUpgradeModal();
      Game.UI.forceRefresh(state);
    }

    var uiQueueCfg = Game.CONFIG.UI_QUEUE || {};
    var lastSrc = (state.uiPacing && state.uiPacing.lastModalSource) || '';
    var noChain = uiQueueCfg.NO_CHAIN_CHEST_AND_LEVELUP !== false;
    var sharedCdEnabled = !!uiQueueCfg.SHARED_CHEST_LEVELUP_COOLDOWN;
    var postCd = uiQueueCfg.POST_MODAL_COOLDOWN_SECONDS || 4.0;
    var postChestGap = uiQueueCfg.POST_CHEST_MIN_GAP_SECONDS || 0.45;
    var pacingStartLv = uiQueueCfg.LEVELUP_PACING_START_LEVEL || 4;
    var lateMergeLv = uiQueueCfg.LATE_MERGE_START_LEVEL || 10;
    var curLvNow = (state.progression && state.progression.level) || 1;
    var tierCooldown = curLvNow >= lateMergeLv
      ? (uiQueueCfg.LATE_LEVELUP_MIN_INTERVAL_SECONDS || 21.0)
      : (curLvNow >= pacingStartLv ? (uiQueueCfg.LEVELUP_MIN_INTERVAL_SECONDS || 14.5) : 0);

    // v2.22：解绑奇遇宝箱与升级长冷却（吃宝箱即吃即开），仅保 0.35s 防同帧连撞与 2.5s~6.5s 轻缓升级节奏
    if (noChain && state.uiPacing) {
      if (lastSrc === 'chest' || lastSrc === 'weapon_rescue') {
        state.uiPacing.chestCooldown = Math.max(state.uiPacing.chestCooldown || 0, postChestGap);
        var appliedCdC = sharedCdEnabled ? Math.max(postCd, tierCooldown) : postCd;
        state.uiPacing.levelUpCooldown = Math.max(state.uiPacing.levelUpCooldown || 0, appliedCdC);
        if (state.progression && state.progression.pendingLevelUps > 0 && state.uiStats) {
          state.uiStats.chainedPrevented += 1;
        }
      } else if (lastSrc === 'levelup') {
        var appliedChestCd = sharedCdEnabled ? Math.max(postCd, tierCooldown) : postChestGap;
        state.uiPacing.chestCooldown = Math.max(state.uiPacing.chestCooldown || 0, appliedChestCd);
        if (state.chest && state.chest.pendingOpens > 0 && state.uiStats) {
          state.uiStats.chainedPrevented += 1;
        }
        if (tierCooldown > 0) {
          state.uiPacing.levelUpCooldown = Math.max(state.uiPacing.levelUpCooldown || 0, tierCooldown);
        }
      }
    }

    var shouldChainNext = !noChain || lastSrc === 'blessing';
    if (!shouldChainNext || !openNextUpgradeIfPending(true)) {
      var resumeInvuln = uiQueueCfg.RESUME_INVULN_SECONDS || 0.50;
      if (state.player) {
        state.player.invulnTimer = Math.max(state.player.invulnTimer, resumeInvuln);
      }
      if (!noChain && state.uiPacing && curLvNow >= pacingStartLv) {
        state.uiPacing.levelUpCooldown = uiQueueCfg.LEVELUP_MIN_INTERVAL_SECONDS || 12.0;
      }
      if (Game.Input) {
        Game.Input.reset();
      }
      setPauseState(false, '');
    }
  }

  function handleConfirmRevive() {
    if (state.pauseReason !== 'revive') {
      return;
    }
    var maxRev = (Game.CONFIG.REVIVE && Game.CONFIG.REVIVE.MAX_USES) || 1;
    if (state.revive && state.revive.usedCount >= maxRev) {
      if (Game.UI) Game.UI.hideReviveModal();
      enterResult(false, 'defeat');
      return;
    }
    if (state.combat) {
      var adFwCheck = Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_FRAMEWORK;
      if (adFwCheck && adFwCheck.ENABLED && adFwCheck.SDK_CONNECTED) {
        state.combat.rewardedAdsUsed = (state.combat.rewardedAdsUsed || 0) + 1;
      }
    }
    if (Game.Combat) {
      Game.Combat.revivePlayer(state);
    }
    // v2.23 P1-4：先恢复状态再同步 HUD 血条（强制绕过脏缓存）并立刻重绘 Canvas 脚底血条，彻底根治复活 HP 显示滞后/错乱
    var uiQueueCfgR = Game.CONFIG.UI_QUEUE || {};
    var revLockSec = uiQueueCfgR.POST_REVIVE_MODAL_LOCK_SECONDS ||
      (Game.CONFIG.REVIVE && Game.CONFIG.REVIVE.POST_REVIVE_MODAL_LOCK_SECONDS) ||
      5.0;
    if (state.uiPacing) {
      state.uiPacing.postReviveLockTimer = revLockSec;
      state.uiPacing.levelUpCooldown = Math.max(state.uiPacing.levelUpCooldown || 0, revLockSec);
      state.uiPacing.chestCooldown = Math.max(state.uiPacing.chestCooldown || 0, revLockSec);
    }
    if (state.uiStats) {
      state.uiStats.lastReviveElapsed = state.elapsedTime || 0;
    }
    if (Game.Input) {
      Game.Input.reset();
    }
    setPauseState(false, '');
    if (Game.UI) {
      Game.UI.hideReviveModal();
      if (Game.UI.forceSyncHp) {
        Game.UI.forceSyncHp(state);
      }
      Game.UI.forceRefresh(state);
    }
    if (Game.Renderer && Game.Renderer.render) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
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

  function prepareStageAssets(stageNum) {
    var targetStage = stageNum || (state.meta ? state.meta.currentStage : 1);
    if (Game.CharacterRig && Game.CharacterRig.setEquippedSkin && state && state.meta) {
      Game.CharacterRig.setEquippedSkin(state.meta.equippedSkin || 'default');
    }
    if (Game.Renderer && Game.Renderer.prepareStage) {
      Game.Renderer.prepareStage(targetStage);
    }
    if (Game.CharacterRig && Game.CharacterRig.prepareStage) {
      Game.CharacterRig.prepareStage(targetStage);
    }
  }

  function requestRedraw() {
    canvasNeedsRedraw = true;
  }

  function applyReadyStageSelection(nextStage) {
    if (!state.meta) return;
    var totalStages = Game.CONFIG.STAGES.length;
    var maxUnlocked = Math.min(totalStages, Math.max(1, state.meta.maxUnlockedStage || 1));
    if (nextStage < 1) nextStage = 1;
    if (nextStage > maxUnlocked) nextStage = maxUnlocked;
    if (nextStage === state.meta.currentStage) {
      return;
    }
    state.meta.currentStage = nextStage;
    prepareStageAssets(nextStage);
    if (Game.Combat) {
      Game.Combat.reset(state);
      state.progression.expToNext = Game.Combat.getExpForLevel(state.progression.level);
      Game.Combat.recalcPlayerStats(state, 0);
    }
    canvasNeedsRedraw = true;
    if (Game.Renderer) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      Game.UI.showReadyModal(state);
    }
  }

  function handleReadySwitchStage(delta) {
    if (state.pauseReason !== 'ready' || !state.meta) {
      return;
    }
    applyReadyStageSelection(state.meta.currentStage + (delta || 0));
  }

  function handleReadySelectStage(stageNum) {
    if (state.pauseReason !== 'ready' || !state.meta) {
      return;
    }
    applyReadyStageSelection(stageNum);
  }

  function handleReturnToLobby() {
    var keepStage = state.meta ? state.meta.currentStage : 1;
    resetStateInPlace(state, keepStage);
    resetFpsWindow(undefined, true);
    prepareStageAssets(state.meta ? state.meta.currentStage : keepStage);
    if (Game.Combat) {
      Game.Combat.reset(state);
      state.progression.expToNext = Game.Combat.getExpForLevel(state.progression.level);
      Game.Combat.recalcPlayerStats(state, 0);
    }
    setPauseState(true, 'ready');
    if (Game.Input) {
      Game.Input.reset();
    }
    if (Game.UI) {
      Game.UI.reset(state);
      Game.UI.showReadyModal(state);
    }
    if (Game.Renderer) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
    }
  }

  function handleUpdateSettings(patch) {
    if (!patch || !state.settings) return state.settings;
    if (typeof patch.muted === 'boolean') {
      state.settings.muted = patch.muted;
      if (Game.Audio && Game.Audio.setMuted) {
        Game.Audio.setMuted(patch.muted);
      } else if (Game.Audio && Game.Audio.isMuted && Game.Audio.isMuted() !== patch.muted) {
        Game.Audio.toggleMuted();
      }
    }
    if (typeof patch.bgmEnabled === 'boolean') {
      state.settings.bgmEnabled = patch.bgmEnabled;
      if (Game.Audio && Game.Audio.setBgmEnabled) {
        Game.Audio.setBgmEnabled(patch.bgmEnabled);
      }
    }
    if (typeof patch.showFps === 'boolean') {
      state.settings.showFps = patch.showFps;
    }
    if (typeof patch.screenShake === 'boolean') {
      state.settings.screenShake = patch.screenShake;
    }
    if (patch.perfMode === 'eco' || patch.perfMode === 'auto') {
      state.settings.perfMode = patch.perfMode;
      if (state.perf) {
        if (patch.perfMode === 'eco') {
          state.perf.lowPerfMode = true;
          state.perf.degradeTier = Math.max(state.perf.degradeTier || 0, 1);
          state.perf.degradeReason = 'manual_eco';
          if (state.debug) state.debug.lowPerfMode = true;
        } else {
          state.perf.lowPerfMode = false;
          state.perf.severeLowFpsMode = false;
          state.perf.criticalLowFpsMode = false;
          state.perf.degradeTier = 0;
          state.perf.degradeReason = 'none';
          state.perf.consecutiveLowFrames = 0;
          state.perf.consecutiveSevereFrames = 0;
          state.perf.consecutiveCriticalFrames = 0;
          if (state.debug) state.debug.lowPerfMode = false;
        }
      }
    }
    saveSettings(state.settings);
    if (Game.UI) {
      Game.UI.forceRefresh(state);
    }
    return state.settings;
  }

  function handleReadyStart() {
    if (state.pauseReason !== 'ready') {
      return;
    }
    if (Game.Audio && Game.Audio.unlock) {
      Game.Audio.unlock();
    }
    // v2.16 P1-1：真机/移动端首屏点击开始（有效用户手势）自动尝试进入全屏，拒绝时静默降级至动态安全区重排
    var dispCfg = Game.CONFIG.DISPLAY || {};
    if (state.perf && state.perf.isMobile && dispCfg.AUTO_FULLSCREEN_ON_MOBILE_START && Game.UI && Game.UI.tryAutoFullscreen) {
      Game.UI.tryAutoFullscreen();
    }
    if (Game.UI) {
      Game.UI.hideReadyModal();
    }
    prepareStageAssets(state.meta ? state.meta.currentStage : 1);
    if (Game.Combat && Game.Combat.getStarMilestoneBonuses) {
      var readySb = Game.Combat.getStarMilestoneBonuses(state);
      if (state.weapons && readySb.startSwordLv > (state.weapons.orbitSword || 0)) {
        state.weapons.orbitSword = readySb.startSwordLv;
      }
      Game.Combat.recalcPlayerStats(state, 0);
      if (state.player) {
        state.player.hp = state.player.maxHp;
      }
    }
    consumePendingBlessingIfAny();
    resetFpsWindow(undefined, true);
    if (Game.Input) {
      Game.Input.reset();
    }
    if (!openNextUpgradeIfPending(false)) {
      setPauseState(false, '');
    }
    if (Game.CharacterRig && Game.CharacterRig.scheduleStageBossLazyLoad) {
      Game.CharacterRig.scheduleStageBossLazyLoad();
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
    }
  }

  function startStage(stageNum, options) {
    var opts = options || {};
    var uiQueueCfg = Game.CONFIG.UI_QUEUE || {};
    resetStateInPlace(state, stageNum);
    prepareStageAssets(state.meta ? state.meta.currentStage : stageNum);
    if (opts.withBuffer) {
      state.stageBufferTimer = uiQueueCfg.STAGE_ENTRY_BUFFER_SECONDS || 1.0;
    }
    resetFpsWindow(undefined, true);
    if (Game.Renderer && Game.Renderer.setDprCap) {
      var startDprCap = (state.perf && state.perf.isMobile && Game.CONFIG.CANVAS.MOBILE_MAX_DPR)
        ? Game.CONFIG.CANVAS.MOBILE_MAX_DPR
        : Game.CONFIG.CANVAS.MAX_DPR;
      Game.Renderer.setDprCap(startDprCap);
    }
    if (Game.Combat) {
      Game.Combat.reset(state);
      state.progression.expToNext = Game.Combat.getExpForLevel(state.progression.level);
      Game.Combat.recalcPlayerStats(state, 0);
    }
    consumePendingBlessingIfAny();
    if (Game.Input) {
      Game.Input.reset();
    }
    setPauseState(false, '');
    if (Game.CharacterRig && Game.CharacterRig.scheduleStageBossLazyLoad) {
      Game.CharacterRig.scheduleStageBossLazyLoad();
    }
    if (Game.UI) {
      Game.UI.reset(state);
    }
    if (Game.Renderer) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
    }
  }

  function handleRestart() {
    startStage(state.meta ? state.meta.currentStage : 1, { withBuffer: true });
  }

  function handleNextStage() {
    var totalStages = Game.CONFIG.STAGES.length;
    var curStage = state.meta ? state.meta.currentStage : 1;
    var targetStage = curStage < totalStages ? curStage + 1 : 1;
    startStage(targetStage, { withBuffer: true });
  }

  function handleTogglePause() {
    // 准备确认层、升级选卡、复活确认、局终结算期间不允许用手动暂停覆盖
    if (
      state.pauseReason === 'ready' ||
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

  function dismissMoveOnboarding() {
    var onb = state.onboarding;
    if (!onb || !onb.moveTipActive) {
      return;
    }
    onb.moveTipActive = false;
    onb.moveTipTimer = 0;
    if (!onb.moveDone) {
      onb.moveDone = true;
      saveOnboardingProgress(onb);
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
    }
  }

  function dismissUltOnboarding() {
    var onb = state.onboarding;
    if (!onb || onb.ultDone) {
      return;
    }
    onb.ultDone = true;
    onb.ultTipTimer = 0;
    saveOnboardingProgress(onb);
    if (Game.UI) {
      Game.UI.forceRefresh(state);
    }
  }

  function handleUltimate() {
    if (state.paused) {
      return;
    }
    dismissMoveOnboarding();
    if (Game.Combat && Game.Combat.triggerUltimate(state)) {
      if (state.onboarding && !state.onboarding.ultDone) {
        state.onboarding.ultDone = true;
        state.onboarding.ultTipTimer = 0;
        state.onboarding.laserHintActive = true;
        saveOnboardingProgress(state.onboarding);
      }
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

  function updateFps(stepDt) {
    if (stepDt <= 0) {
      return;
    }
    if (fpsResumeGraceFrames > 0) {
      fpsResumeGraceFrames -= 1;
      return;
    }
    var cfg = Game.CONFIG;
    var loopCfg = cfg.LOOP;
    var guardCfg = cfg.PERF_GUARD;
    var dbg = state.debug;
    var windowSec = loopCfg.FPS_WINDOW_SECONDS || 0.5;
    var minWindowSec = loopCfg.FPS_MIN_WINDOW_SECONDS || 0.20;
    var displayCap = loopCfg.FPS_DISPLAY_CAP || loopCfg.TARGET_FPS || 60;
    var maxSampleDt = loopCfg.FPS_MAX_SAMPLE_DT || 0.5;

    // v2.13 修复阻塞污染：主线程长卡顿/切后台恢复（stepDt > 0.5s）时直接重置窗口，避免单个离群帧把滑动 FPS 拉低成虚假个位数
    if (stepDt > maxSampleDt) {
      resetFpsWindow(2, false);
      return;
    }
    var sampleDt = stepDt;

    // 0.5 秒时间窗滑动平均帧率（零 GC 环形缓冲），HUD 显示、PerfGuard 与遥测全链路共享唯一统一口径
    if (fpsRingCount >= fpsRingCap) {
      fpsRingSum -= fpsRingBuf[fpsRingHead];
      fpsRingHead = (fpsRingHead + 1) % fpsRingCap;
      fpsRingCount -= 1;
    }
    var tailIdx = (fpsRingHead + fpsRingCount) % fpsRingCap;
    fpsRingBuf[tailIdx] = sampleDt;
    fpsRingSum += sampleDt;
    fpsRingCount += 1;

    while (fpsRingCount > 2 && fpsRingSum - fpsRingBuf[fpsRingHead] >= windowSec) {
      fpsRingSum -= fpsRingBuf[fpsRingHead];
      fpsRingHead = (fpsRingHead + 1) % fpsRingCap;
      fpsRingCount -= 1;
    }

    var rawSlidingFps = fpsRingSum > 0.0001 ? fpsRingCount / fpsRingSum : loopCfg.INITIAL_FPS;
    var unifiedFps = rawSlidingFps > displayCap ? displayCap : rawSlidingFps;
    var unifiedFpsRounded = Math.round(unifiedFps);

    // 计算零 GC 帧时间统计（EMA 均值 + 滑动窗口 p95 帧时间，供真机按帧时间门槛触发降载）
    var curFrameMs = sampleDt * 1000;
    var emaAlpha = (guardCfg && guardCfg.FRAME_TIME_EMA_ALPHA) || 0.18;
    var p95Ms = curFrameMs;
    if (fpsRingCount >= 4) {
      for (var fi = 0; fi < fpsRingCount; fi++) {
        fpsSortScratch[fi] = fpsRingBuf[(fpsRingHead + fi) % fpsRingCap] * 1000;
      }
      // 小数组（<=64）原位插入排序，零堆分配
      for (var si = 1; si < fpsRingCount; si++) {
        var keyVal = fpsSortScratch[si];
        var sj = si - 1;
        while (sj >= 0 && fpsSortScratch[sj] > keyVal) {
          fpsSortScratch[sj + 1] = fpsSortScratch[sj];
          sj -= 1;
        }
        fpsSortScratch[sj + 1] = keyVal;
      }
      var p95Idx = Math.min(fpsRingCount - 1, Math.floor((fpsRingCount - 1) * 0.95));
      p95Ms = fpsSortScratch[p95Idx];
    }
    if (state.perf) {
      var prevAvg = state.perf.avgFrameMs > 0 ? state.perf.avgFrameMs : curFrameMs;
      state.perf.avgFrameMs = prevAvg + (curFrameMs - prevAvg) * emaAlpha;
      state.perf.p95FrameMs = p95Ms;
      state.perf.currentFps = unifiedFpsRounded;
    }
    dbg.p95FrameMs = Math.round(p95Ms * 10) / 10;

    dbg.frameCount += 1;
    dbg.sampleTimer += sampleDt;

    if (dbg.sampleTimer >= loopCfg.FPS_SAMPLE_INTERVAL && fpsRingSum >= minWindowSec && fpsRingCount >= 4) {
      dbg.fps = unifiedFpsRounded;
      dbg.fpsText = 'FPS: ' + dbg.fps + (state.perf && state.perf.lowPerfMode ? ' [LP]' : '');
      dbg.frameCount = 0;
      dbg.sampleTimer = 0;
    }

    // v2.25 P1-2：自动降载必须满足「开局宽限期后 + 连续掉帧帧数门控 + 持续时长」才触发，桌面开局绝不误降并完整记录降载原因
    function recordDegradeTransition(fromTier, toTier, reason, consecFrames) {
      if (!state.perf) return;
      state.perf.degradeTier = toTier;
      state.perf.degradeReason = reason;
      if (!Array.isArray(state.perf.degradeHistory)) {
        state.perf.degradeHistory = [];
      }
      state.perf.degradeHistory.push({
        time: Math.round((state.elapsedTime || 0) * 10) / 10,
        fromTier: fromTier,
        toTier: toTier,
        reason: reason,
        fps: unifiedFpsRounded,
        p95Ms: Math.round(p95Ms * 10) / 10,
        avgMs: Math.round((state.perf.avgFrameMs || curFrameMs) * 10) / 10,
        consecutiveFrames: consecFrames || 0,
        isMobile: !!state.perf.isMobile
      });
      if (state.perf.degradeHistory.length > 16) {
        state.perf.degradeHistory.shift();
      }
    }

    if (state.perf && !state.paused) {
      state.perf.activePlaySeconds = (state.perf.activePlaySeconds || 0) + sampleDt;
    }

    if (guardCfg && state.perf && !state.paused && fpsRingSum >= minWindowSec && fpsRingCount >= 6) {
      var isMobP = !!state.perf.isMobile;
      var isManualEco = !!(state.settings && state.settings.perfMode === 'eco');
      var graceSec = isMobP
        ? (guardCfg.STARTUP_GRACE_SECONDS_MOBILE !== undefined ? guardCfg.STARTUP_GRACE_SECONDS_MOBILE : 1.5)
        : (guardCfg.STARTUP_GRACE_SECONDS_DESKTOP !== undefined ? guardCfg.STARTUP_GRACE_SECONDS_DESKTOP : 3.5);
      var inStartupGrace = (state.perf.activePlaySeconds || 0) < graceSec;

      if (inStartupGrace) {
        state.perf.lowFpsAccum = 0;
        state.perf.severeFpsAccum = 0;
        state.perf.criticalFpsAccum = 0;
        state.perf.consecutiveLowFrames = 0;
        state.perf.consecutiveSevereFrames = 0;
        state.perf.consecutiveCriticalFrames = 0;
        dbg.lowPerfMode = !!state.perf.lowPerfMode;
        return;
      }

      var lowThresh = isMobP
        ? (guardCfg.MOBILE_T1_FPS_THRESHOLD || guardCfg.LOW_FPS_THRESHOLD || 54)
        : (guardCfg.DESKTOP_LOW_FPS_THRESHOLD || 48);
      var severeThresh = isMobP
        ? (guardCfg.MOBILE_T2_FPS_THRESHOLD || guardCfg.SEVERE_LOW_FPS_THRESHOLD || 48)
        : (guardCfg.SEVERE_LOW_FPS_THRESHOLD || 44);
      var critThresh = isMobP
        ? (guardCfg.MOBILE_T3_FPS_THRESHOLD || guardCfg.CRITICAL_LOW_FPS_THRESHOLD || 42)
        : (guardCfg.CRITICAL_LOW_FPS_THRESHOLD || 30);
      var critDur = isMobP
        ? (guardCfg.MOBILE_T3_TRIGGER_DURATION || 0.45)
        : (guardCfg.CRITICAL_LOW_FPS_TRIGGER_DURATION || 0.60);
      var severeDur = isMobP
        ? (guardCfg.MOBILE_T2_TRIGGER_DURATION || 0.40)
        : 0.55;
      var budgetMs = isMobP ? (guardCfg.FRAME_TIME_BUDGET_MS || 18.0) : (guardCfg.DESKTOP_FRAME_TIME_BUDGET_MS || 22.5);
      var warnMs = isMobP ? (guardCfg.FRAME_TIME_WARN_MS || 17.2) : (guardCfg.DESKTOP_FRAME_TIME_WARN_MS || 21.0);
      var severeMs = isMobP ? (guardCfg.MOBILE_T2_FRAME_TIME_MS || 20.5) : 26.0;
      var critMs = isMobP ? (guardCfg.MOBILE_T3_FRAME_TIME_MS || 23.5) : 30.0;
      var recoverMs = guardCfg.FRAME_TIME_RECOVER_MS || 16.8;
      var minConsecT1 = isMobP ? (guardCfg.MOBILE_MIN_CONSEC_T1 || 10) : (guardCfg.MIN_CONSECUTIVE_LOW_FRAMES_T1 || 12);
      var minConsecT2 = isMobP ? (guardCfg.MOBILE_MIN_CONSEC_T2 || 12) : (guardCfg.MIN_CONSECUTIVE_LOW_FRAMES_T2 || 15);
      var minConsecT3 = isMobP ? (guardCfg.MOBILE_MIN_CONSEC_T3 || 14) : (guardCfg.MIN_CONSECUTIVE_LOW_FRAMES_T3 || 18);

      var curFrameSlowT1 = curFrameMs >= budgetMs || unifiedFps < lowThresh;
      var frameTimeExceeded = isMobP
        ? (p95Ms >= budgetMs || state.perf.avgFrameMs >= warnMs)
        : (p95Ms >= budgetMs && state.perf.avgFrameMs >= warnMs);
      var isLowFps = unifiedFps < lowThresh;

      if (curFrameSlowT1 && (isLowFps || frameTimeExceeded)) {
        state.perf.consecutiveLowFrames = (state.perf.consecutiveLowFrames || 0) + 1;
        state.perf.lowFpsAccum += sampleDt;
        state.perf.recoverFpsAccum = 0;
      } else {
        state.perf.consecutiveLowFrames = 0;
        state.perf.lowFpsAccum = 0;
      }

      var isSevereFrame = unifiedFps < severeThresh || (isMobP && curFrameMs >= severeMs && p95Ms >= severeMs);
      if (isSevereFrame) {
        state.perf.consecutiveSevereFrames = (state.perf.consecutiveSevereFrames || 0) + 1;
        state.perf.severeFpsAccum = (state.perf.severeFpsAccum || 0) + sampleDt;
      } else {
        state.perf.consecutiveSevereFrames = 0;
        state.perf.severeFpsAccum = 0;
      }

      if (unifiedFps < critThresh && curFrameMs >= critMs) {
        state.perf.consecutiveCriticalFrames = (state.perf.consecutiveCriticalFrames || 0) + 1;
        state.perf.criticalFpsAccum = (state.perf.criticalFpsAccum || 0) + sampleDt;
      } else {
        state.perf.consecutiveCriticalFrames = 0;
        state.perf.criticalFpsAccum = Math.max(0, (state.perf.criticalFpsAccum || 0) - sampleDt);
      }

      // 3 档极速降载（移动端 <42 FPS 提前兜底保 >=45，桌面维持 <30 FPS 连续 18 帧防误判）
      if (
        !state.perf.criticalLowFpsMode &&
        state.perf.consecutiveCriticalFrames >= minConsecT3 &&
        state.perf.criticalFpsAccum >= critDur
      ) {
        var prevT3 = state.perf.degradeTier || 0;
        state.perf.criticalLowFpsMode = true;
        state.perf.severeLowFpsMode = true;
        state.perf.lowPerfMode = true;
        dbg.lowPerfMode = true;
        recordDegradeTransition(prevT3, 3, 'sustained_critical_fps_t3', state.perf.consecutiveCriticalFrames);
        if (Game.Renderer && Game.Renderer.setDprCap) {
          Game.Renderer.setDprCap((cfg.CANVAS && cfg.CANVAS.CRITICAL_LOW_FPS_DPR) || 0.85);
        }
        if (!state.perf.criticalToastShown) {
          state.perf.criticalToastShown = true;
          state.perf.criticalToastText = guardCfg.CRITICAL_TOAST_TEXT || '⚡ 已自动开启流畅降载（关阴影/减粒子/降分辨率保帧）';
          state.perf.criticalToastTimer = 3.2;
        }
      } else if (state.perf.criticalLowFpsMode && unifiedFps >= severeThresh) {
        state.perf.criticalRecoverAccum = (state.perf.criticalRecoverAccum || 0) + sampleDt;
        if (state.perf.criticalRecoverAccum >= (guardCfg.RECOVER_DURATION || 4.0)) {
          state.perf.criticalLowFpsMode = false;
          state.perf.criticalRecoverAccum = 0;
          recordDegradeTransition(3, state.perf.severeLowFpsMode ? 2 : 1, 'recovered_from_critical_t3', 0);
          if (Game.Renderer && Game.Renderer.setDprCap) {
            var restoredCap = (state.perf.isMobile && cfg.CANVAS && cfg.CANVAS.MOBILE_MAX_DPR)
              ? (state.perf.severeLowFpsMode ? (cfg.CANVAS.MOBILE_SEVERE_DPR || 0.90) : cfg.CANVAS.MOBILE_MAX_DPR)
              : (cfg.CANVAS ? cfg.CANVAS.MAX_DPR : 1.5);
            Game.Renderer.setDprCap(restoredCap);
          }
        }
      }

      // 2 档强力降载（移动端 <48 FPS 主动介入降特效 + 温和降 DPR 至 0.90，防掉破 45 FPS）
      if (
        !state.perf.severeLowFpsMode &&
        state.perf.consecutiveSevereFrames >= minConsecT2 &&
        state.perf.severeFpsAccum >= severeDur
      ) {
        var prevT2 = state.perf.degradeTier || 0;
        state.perf.severeLowFpsMode = true;
        state.perf.lowPerfMode = true;
        dbg.lowPerfMode = true;
        recordDegradeTransition(prevT2, 2, 'sustained_severe_fps_t2', state.perf.consecutiveSevereFrames);
        if (isMobP && Game.Renderer && Game.Renderer.setDprCap && cfg.CANVAS && cfg.CANVAS.MOBILE_SEVERE_DPR) {
          Game.Renderer.setDprCap(cfg.CANVAS.MOBILE_SEVERE_DPR);
        }
      } else if (state.perf.severeLowFpsMode && !state.perf.criticalLowFpsMode && unifiedFps >= lowThresh) {
        state.perf.severeLowFpsMode = false;
        recordDegradeTransition(2, state.perf.lowPerfMode ? 1 : 0, 'recovered_from_severe_t2', 0);
        if (isMobP && Game.Renderer && Game.Renderer.setDprCap && cfg.CANVAS && cfg.CANVAS.MOBILE_MAX_DPR) {
          Game.Renderer.setDprCap(cfg.CANVAS.MOBILE_MAX_DPR);
        }
      }

      // 1 档轻量降载（移动端 <54 FPS 提前减粒子与辉光冲刺 >=55 均帧，桌面维持 48 FPS / 0.90s 防误判）
      var triggerDur = isMobP
        ? (guardCfg.MOBILE_T1_TRIGGER_DURATION || (frameTimeExceeded ? (guardCfg.FRAME_TIME_TRIGGER_DURATION || 0.45) : (guardCfg.LOW_FPS_TRIGGER_DURATION || 0.60)))
        : (guardCfg.DESKTOP_TRIGGER_DURATION || 0.90);

      if (
        !state.perf.lowPerfMode &&
        state.perf.consecutiveLowFrames >= minConsecT1 &&
        state.perf.lowFpsAccum >= triggerDur
      ) {
        state.perf.lowPerfMode = true;
        dbg.lowPerfMode = true;
        dbg.fps = unifiedFpsRounded;
        dbg.fpsText = 'FPS: ' + dbg.fps + ' [LP]';
        var reasonT1 = isLowFps ? 'sustained_low_fps_t1' : 'sustained_frame_time_t1';
        recordDegradeTransition(0, 1, reasonT1, state.perf.consecutiveLowFrames);
        var skipMidResize = !!(state.perf.isMobile && cfg.CANVAS && cfg.CANVAS.DISABLE_MID_COMBAT_DPR_RESIZE);
        if (!skipMidResize && Game.Renderer && Game.Renderer.setDprCap) {
          Game.Renderer.setDprCap(cfg.CANVAS.LOW_PERF_DPR || 1.0);
        }
        if (typeof console !== 'undefined' && console.info) {
          console.info(
            '[PerfGuard] lowPerfMode ON reason=' + reasonT1 +
            ' (unifiedFps=' + unifiedFpsRounded + ', consec=' + state.perf.consecutiveLowFrames +
            ', p95Ms=' + p95Ms.toFixed(1) + ', avgMs=' + state.perf.avgFrameMs.toFixed(1) + ')'
          );
        }
      } else if (!isManualEco && unifiedFps >= guardCfg.RECOVER_FPS_THRESHOLD && p95Ms < recoverMs) {
        if (state.perf.lowPerfMode && !state.perf.criticalLowFpsMode) {
          state.perf.recoverFpsAccum += sampleDt;
          var recoverDur = guardCfg.RECOVER_DURATION || 4.0;
          if (state.perf.recoverFpsAccum >= recoverDur) {
            var prevTRec = state.perf.degradeTier || 1;
            state.perf.lowPerfMode = false;
            state.perf.severeLowFpsMode = false;
            dbg.lowPerfMode = false;
            state.perf.recoverFpsAccum = 0;
            recordDegradeTransition(prevTRec, 0, 'recovered_normal', 0);
            dbg.fps = unifiedFpsRounded;
            dbg.fpsText = 'FPS: ' + dbg.fps;
            var skipMidRecoverResize = !!(state.perf.isMobile && cfg.CANVAS && cfg.CANVAS.DISABLE_MID_COMBAT_DPR_RESIZE);
            if (!skipMidRecoverResize && Game.Renderer && Game.Renderer.setDprCap) {
              Game.Renderer.setDprCap(cfg.CANVAS.MAX_DPR);
            }
            if (typeof console !== 'undefined' && console.info) {
              console.info('[PerfGuard] lowPerfMode OFF (unifiedFps=' + unifiedFpsRounded + ', p95Ms=' + p95Ms.toFixed(1) + ')');
            }
          }
        }
      }
      dbg.lowPerfMode = !!state.perf.lowPerfMode;
    }
  }

  function updatePlayer(dt) {
    var p = state.player;
    var pCfg = Game.CONFIG.PLAYER;
    var v = pCfg.VISUAL;
    var sa = pCfg.SPRITE_ANIM;
    var guardCfg = Game.CONFIG.PERF_GUARD;
    var isLowPerf = !!(state.perf && state.perf.lowPerfMode);
    var dir = Game.Input.getDirection();
    var moving = Game.Input.isMoving();
    var ult = state.ultimate;
    var isChannelingLaser = ult && (ult.phase === 'charge' || ult.phase === 'beam');

    if (moving && state.onboarding && state.onboarding.moveTipActive) {
      dismissMoveOnboarding();
    }

    var prevFacing = p.facingSign;

    if (isChannelingLaser) {
      // v1.6 激光扫射期间支持边走位边扫射（0.8 倍移速保留蓄力后坐力手感，同时维持霸体）
      var ultMoveMult = (Game.CONFIG.ULTIMATE && Game.CONFIG.ULTIMATE.MOVE_SPEED_MULTIPLIER) || 0.8;
      var moveSpeed = p.speed * ultMoveMult;
      p.isMoving = moving;
      p.vx = moving ? dir.x * moveSpeed : 0;
      p.vy = moving ? dir.y * moveSpeed : 0;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.invulnTimer = Math.max(p.invulnTimer, 0.15);

      if (moving) {
        ult.targetAngle = Math.atan2(dir.y, dir.x);
      }
      var cosBeam = Math.cos(ult.angle);
      if (cosBeam > 0.08) {
        p.facingSign = 1;
      } else if (cosBeam < -0.08) {
        p.facingSign = -1;
      }
      p.aimAngle = ult.angle;
    } else {
      var frenzySpdMult = 1;
      if (state.combat && state.combat.eliteFrenzyTimer > 0) {
        var fBonus = (Game.CONFIG.ELITE_WAVES && Game.CONFIG.ELITE_WAVES.KILL_REWARD && Game.CONFIG.ELITE_WAVES.KILL_REWARD.FRENZY_MOVE_BONUS) || 0.14;
        frenzySpdMult = 1 + fBonus;
      }
      p.isMoving = moving;
      p.vx = dir.x * p.speed * frenzySpdMult;
      p.vy = dir.y * p.speed * frenzySpdMult;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (moving) {
        p.aimAngle = Math.atan2(dir.y, dir.x);
        if (dir.x > v.FACING_DEADZONE) {
          p.facingSign = 1;
        } else if (dir.x < -v.FACING_DEADZONE) {
          p.facingSign = -1;
        }
      }
    }

    var targetLookX = moving ? dir.x * v.LOOK_OFFSET_X : 0;
    var targetLookY = moving ? dir.y * v.LOOK_OFFSET_Y : 0;
    var lookAlpha = 1 - Math.exp(-v.LOOK_SMOOTH_SPEED * dt);
    p.lookX += (targetLookX - p.lookX) * lookAlpha;
    p.lookY += (targetLookY - p.lookY) * lookAlpha;

    // 水平移动轻微前倾错切（skew）平滑过渡
    var targetLean = moving ? dir.x * sa.LEAN_SKEW_MAX : 0;
    var leanAlpha = 1 - Math.exp(-sa.LEAN_SMOOTH_SPEED * dt);
    p.leanSkew += (targetLean - p.leanSkew) * leanAlpha;
    if (!moving && Math.abs(p.leanSkew) < 0.001) {
      p.leanSkew = 0;
    }

    var targetBlend = moving ? 1 : 0;
    var blendAlpha = 1 - Math.exp(-v.MOVE_BLEND_SPEED * dt);
    p.moveBlend += (targetBlend - p.moveBlend) * blendAlpha;
    if (p.moveBlend < 0.001 && !moving) {
      p.moveBlend = 0;
    }

    if (p.actionPopTimer > 0) {
      p.actionPopTimer -= dt;
      if (p.actionPopTimer < 0) {
        p.actionPopTimer = 0;
      }
    }

    p.idleTime += dt;
    var disableDust = isLowPerf && guardCfg && guardCfg.DISABLE_FOOTSTEP_DUST;
    if (p.moveBlend > 0.01) {
      p.walkPhase += dt * v.WALK_FREQ;
      // 每半个步频（落地踩步瞬间）在脚后跟生成 1~2 颗淡色扬尘微粒（低帧降质模式自动关闭）
      var stepIdx = Math.floor(p.walkPhase / Math.PI);
      if (moving && stepIdx !== p.lastStepIndex) {
        p.lastStepIndex = stepIdx;
        if (!disableDust && Game.Combat && Game.Combat.spawnFootstepDust) {
          Game.Combat.spawnFootstepDust(p.x, p.y + sa.FOOT_ANCHOR_OFFSET_Y, dir.x, dir.y);
        }
      }
    } else {
      p.walkPhase = 0;
      p.lastStepIndex = 0;
    }

    // Lv.10 霸王猫与 Lv.15 圣尊橘神移动金色残影（零 GC 复用预分配 3 槽；低帧降质模式自动关闭）
    var trails = p.trails;
    var disableTrails = isLowPerf && guardCfg && guardCfg.DISABLE_TRAILS;
    if (trails && trails.length > 0) {
      var fadeStep = sa.TRAIL_FADE_SPEED * dt;
      for (var ti = 0; ti < trails.length; ti++) {
        if (disableTrails) {
          trails[ti].active = false;
          trails[ti].alpha = 0;
        } else if (trails[ti].active) {
          trails[ti].alpha -= fadeStep;
          if (trails[ti].alpha <= 0.01) {
            trails[ti].active = false;
            trails[ti].alpha = 0;
          }
        }
      }
      var stageIdx = state.evolution ? state.evolution.stageIndex : 0;
      if (!disableTrails && stageIdx >= sa.TRAIL_MIN_STAGE_INDEX && moving && p.moveBlend > 0.25) {
        p.trailSampleTimer += dt;
        if (p.trailSampleTimer >= sa.TRAIL_SAMPLE_INTERVAL) {
          p.trailSampleTimer -= sa.TRAIL_SAMPLE_INTERVAL;
          for (var si = trails.length - 1; si > 0; si--) {
            var dst = trails[si];
            var src = trails[si - 1];
            dst.active = src.active;
            dst.x = src.x;
            dst.y = src.y;
            dst.facingSign = src.facingSign;
            dst.hopY = src.hopY;
            dst.leanSkew = src.leanSkew;
            dst.alpha = src.alpha;
          }
          var head = trails[0];
          head.active = true;
          head.x = p.x;
          head.y = p.y;
          head.facingSign = p.facingSign;
          head.hopY = Math.abs(Math.sin(p.walkPhase)) * sa.WALK_HOP_Y * p.moveBlend;
          head.leanSkew = p.leanSkew;
          head.alpha = 1;
        }
      } else {
        p.trailSampleTimer = 0;
      }
    }

    var tailFreq = v.TAIL_IDLE_FREQ + (v.TAIL_WALK_FREQ - v.TAIL_IDLE_FREQ) * p.moveBlend;
    p.tailPhase += dt * tailFreq;

    // v2.21 二阶弹簧惯性物理更新（零 GC，待机时仍保持微风飘带/呼吸/浮空光环与羽翼律动）
    var rp = p.rigPhysics;
    if (rp) {
      var rpCfg = sa.RIG_PHYSICS || {};
      var rDt = dt > 0.05 ? 0.05 : dt;
      var normVx = p.speed > 1 ? (p.vx / p.speed) : 0;
      var normVy = p.speed > 1 ? (p.vy / p.speed) : 0;
      if (normVx > 1.3) normVx = 1.3;
      if (normVx < -1.3) normVx = -1.3;
      if (normVy > 1.3) normVy = 1.3;
      if (normVy < -1.3) normVy = -1.3;

      if (p.facingSign !== prevFacing) {
        var whipImp = rpCfg.TURN_WHIP_IMPULSE || 1.35;
        rp.turnWhipVel += (p.facingSign - prevFacing) * whipImp * 7.2;
      }

      var kLag = rpCfg.VEL_LAG_STIFFNESS || 52;
      var dLag = rpCfg.VEL_LAG_DAMPING || 9.4;
      var lagMax = rpCfg.VEL_LAG_MAX || 1.05;
      var tLagX = -normVx;
      var tLagY = -normVy;
      rp.velLagVx += ((tLagX - rp.velLagX) * kLag - rp.velLagVx * dLag) * rDt;
      rp.velLagVy += ((tLagY - rp.velLagY) * kLag - rp.velLagVy * dLag) * rDt;
      rp.velLagX += rp.velLagVx * rDt;
      rp.velLagY += rp.velLagVy * rDt;
      if (rp.velLagX > lagMax) rp.velLagX = lagMax;
      if (rp.velLagX < -lagMax) rp.velLagX = -lagMax;
      if (rp.velLagY > lagMax) rp.velLagY = lagMax;
      if (rp.velLagY < -lagMax) rp.velLagY = -lagMax;

      var kWhip = rpCfg.TURN_WHIP_STIFFNESS || 64;
      var dWhip = rpCfg.TURN_WHIP_DAMPING || 7.2;
      var whipMax = rpCfg.TURN_WHIP_MAX || 1.6;
      rp.turnWhipVel += (-rp.turnWhip * kWhip - rp.turnWhipVel * dWhip) * rDt;
      rp.turnWhip += rp.turnWhipVel * rDt;
      if (rp.turnWhip > whipMax) rp.turnWhip = whipMax;
      if (rp.turnWhip < -whipMax) rp.turnWhip = -whipMax;

      var blendNow = p.moveBlend || 0;
      rp.breathPhase += rDt * (rpCfg.BREATH_FREQ || 3.3);
      var clothF = (rpCfg.CLOTH_WAVE_IDLE_FREQ || 4.4) + ((rpCfg.CLOTH_WAVE_MOVE_FREQ || 11.8) - (rpCfg.CLOTH_WAVE_IDLE_FREQ || 4.4)) * blendNow;
      rp.clothWavePhase += rDt * clothF;
      var wingF = (rpCfg.WING_FLAP_IDLE_FREQ || 5.5) + ((rpCfg.WING_FLAP_MOVE_FREQ || 9.2) - (rpCfg.WING_FLAP_IDLE_FREQ || 5.5)) * blendNow;
      rp.wingPhase += rDt * wingF;
      rp.haloPhase += rDt * (rpCfg.HALO_BOB_FREQ || 3.1);
      rp.hoverPhase += rDt * (3.2 + blendNow * 1.4);

      var targetBank = normVx * (rpCfg.HOVER_BANK_MAX || 0.105);
      rp.hoverBank += (targetBank - rp.hoverBank) * (1 - Math.exp(-10 * rDt));
    }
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

    // 重开/进下一关 1 秒非阻塞缓冲：主角可自由热身走位，倒计时与刷怪 1 秒后启动
    if (state.stageBufferTimer > 0) {
      state.stageBufferTimer -= dt;
      if (state.stageBufferTimer < 0) {
        state.stageBufferTimer = 0;
      }
    } else {
      // 开局顶部悬浮小横条提示（<=48px 不挡走位，拖动摇杆或满 4s 自动淡出；0~5s 温和刷怪同时进行）
      if (state.onboarding && state.onboarding.moveTipActive) {
        state.onboarding.moveTipTimer -= dt;
        if (state.onboarding.moveTipTimer <= 0) {
          dismissMoveOnboarding();
        }
      }
      state.elapsedTime += dt;
    }

    if (state.perf && state.perf.criticalToastTimer > 0) {
      state.perf.criticalToastTimer = Math.max(0, state.perf.criticalToastTimer - dt);
    }

    Game.Input.update(dt);
    updatePlayer(dt);
    updateCamera(dt);

    if (Game.Combat) {
      Game.Combat.update(dt, state);
    }

    if (state.onboarding && state.onboarding.laserHintActive && state.ultimate && state.ultimate.phase === 'idle') {
      state.onboarding.laserHintActive = false;
    }

    // 大招首次就绪气泡：弹出后 8 秒自动淡出并永久关闭（期间玩家点击释放大招同样立刻关闭）
    if (state.onboarding && !state.onboarding.ultDone && !state.onboarding.moveTipActive) {
      var ultState = state.ultimate;
      var ultBubbleActive = !!(ultState && ultState.cooldownTimer <= 0 && ultState.phase === 'idle');
      if (ultBubbleActive) {
        if (!state.onboarding.ultTipShown) {
          var onbCfg = Game.CONFIG.ONBOARDING;
          state.onboarding.ultTipShown = true;
          state.onboarding.ultTipTimer = (onbCfg && onbCfg.ULT_READY_TIP_DURATION) || 8.0;
        }
        state.onboarding.ultTipTimer -= dt;
        if (state.onboarding.ultTipTimer <= 0) {
          dismissUltOnboarding();
        }
      }
    }

    // 1. 优先判定主角血量归零（Boss 已击杀处于 0.6s 庆祝演出期间除外）
    if (state.player.hp <= 0 && !state.boss.defeated) {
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

    // 2. 真实通关判定：必须亲手击杀关底 Boss，且播完 0.6 秒击杀震屏/粒子大爆发演出后弹出通关结算
    if (state.boss.defeated) {
      if (state.boss.victoryDelayTimer <= 0) {
        enterResult(true, 'boss_killed');
      } else if (Game.UI) {
        Game.UI.update(dt, state);
      }
      return;
    }

    if (state.uiPacing) {
      if (state.uiPacing.postReviveLockTimer > 0) {
        state.uiPacing.postReviveLockTimer = Math.max(0, state.uiPacing.postReviveLockTimer - dt);
      }
      if (state.uiPacing.levelUpCooldown > 0) {
        state.uiPacing.levelUpCooldown = Math.max(0, state.uiPacing.levelUpCooldown - dt);
      }
      if (state.uiPacing.chestCooldown > 0) {
        state.uiPacing.chestCooldown = Math.max(0, state.uiPacing.chestCooldown - dt);
      }
    }

    // 3. 检测应急宝箱/赐福、常规宝箱（共享冷却）或升级三选一（复活后 5 秒禁弹 + 总预算 <= 15）
    var inPostReviveLock = !!(state.uiPacing && state.uiPacing.postReviveLockTimer > 0);
    var hasCriticalReward = !!(
      state.chest &&
      (state.chest.weaponRescuePendingOpens > 0 || state.chest.blessingPendingOpens > 0)
    );
    var hasChestReady = !!(
      state.chest &&
      state.chest.pendingOpens > 0 &&
      (!state.uiPacing || (state.uiPacing.chestCooldown || 0) <= 0)
    );
    var hasLevelUp = state.progression.pendingLevelUps > 0;
    var uiQueueCfg = Game.CONFIG.UI_QUEUE || {};
    var bossBurstThreshold = uiQueueCfg.BOSS_PENDING_BURST_THRESHOLD || 4;
    var levelUpReady = hasLevelUp && (
      !state.uiPacing ||
      state.uiPacing.levelUpCooldown <= 0 ||
      (state.boss && state.boss.active && state.progression.pendingLevelUps >= bossBurstThreshold)
    );
    if (!inPostReviveLock && (hasCriticalReward || hasChestReady || levelUpReady)) {
      openNextUpgradeIfPending(false);
      return;
    }

    if (Game.UI) {
      Game.UI.update(dt, state);
    }
  }

  function triggerVisualRecovery(reason, err) {
    var wdCfg = (Game.CONFIG.LOOP && Game.CONFIG.LOOP.WATCHDOG) || {};
    if (state.player && state.camera) {
      state.camera.x = state.player.x;
      state.camera.y = state.player.y;
    }
    lastTimestamp = 0;
    renderFrameAccum = 0;
    canvasNeedsRedraw = true;
    if (Game.Renderer && Game.Renderer.resize) {
      try {
        Game.Renderer.resize();
      } catch (resizeErr) {
        // 忽略恢复阶段的二次 resize 异常
      }
    }
    var curMs = nowMs();
    if (curMs - lastRecoveryNoticeMs >= 4000) {
      lastRecoveryNoticeMs = curMs;
      if (Game.Combat && Game.Combat.enqueueTopBanner) {
        Game.Combat.enqueueTopBanner(state, {
          kind: 'boss',
          title: wdCfg.RECOVERY_TITLE || '画面已自动恢复',
          subtitle: wdCfg.RECOVERY_SUBTITLE || '检测到短暂渲染波动，已重新同步镜头与画布',
          tone: 'warning',
          duration: wdCfg.RECOVERY_BANNER_DURATION || 2.6,
          priority: 1
        });
      } else if (state.boss && state.boss.bannerTimer <= 0) {
        state.boss.bannerTitle = wdCfg.RECOVERY_TITLE || '画面已自动恢复';
        state.boss.bannerSubtitle = wdCfg.RECOVERY_SUBTITLE || '检测到短暂渲染波动，已重新同步镜头与画布';
        state.boss.bannerTone = 'warning';
        state.boss.bannerTimer = wdCfg.RECOVERY_BANNER_DURATION || 2.6;
      }
      if (Game.UI && Game.UI.forceRefresh) {
        try {
          Game.UI.forceRefresh(state);
        } catch (uiErr) {
          // 忽略 UI 恢复刷新异常
        }
      }
    }
    if (typeof console !== 'undefined' && console.error) {
      console.error('[FrameLoop] auto-recovered (' + reason + '):', err || '');
    }
  }

  function startRenderWatchdog() {
    var wdCfg = (Game.CONFIG.LOOP && Game.CONFIG.LOOP.WATCHDOG) || {};
    if (wdCfg.ENABLED === false || typeof window.setInterval !== 'function') {
      return;
    }
    if (watchdogTimerId && typeof window.clearInterval === 'function') {
      window.clearInterval(watchdogTimerId);
      watchdogTimerId = 0;
    }
    var checkMs = wdCfg.CHECK_INTERVAL_MS || 1000;
    var stallMs = wdCfg.STALL_THRESHOLD_MS || 2000;
    watchdogTimerId = window.setInterval(function () {
      if (!running || state.paused || (typeof document !== 'undefined' && document.hidden)) {
        lastRenderHeartbeatMs = nowMs();
        return;
      }
      var curMs = nowMs();
      if (lastRenderHeartbeatMs > 0 && curMs - lastRenderHeartbeatMs >= stallMs) {
        if (state.perf) {
          state.perf.watchdogRecoveries = (state.perf.watchdogRecoveries || 0) + 1;
        }
        triggerVisualRecovery('render_stall_' + Math.round(curMs - lastRenderHeartbeatMs) + 'ms');
        if (rafId && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
        }
        try {
          if (Game.Renderer && Game.Renderer.render) {
            Game.Renderer.render(state);
          }
        } catch (renderErr) {
          if (state.perf) {
            state.perf.loopErrorCount = (state.perf.loopErrorCount || 0) + 1;
          }
        }
        lastRenderHeartbeatMs = nowMs();
        rafId = window.requestAnimationFrame(frameLoop);
      }
    }, checkMs);
  }

  function frameLoop(timestamp) {
    if (!running) {
      return;
    }

    try {
      if (lastTimestamp === 0) {
        lastTimestamp = timestamp;
      }

      var rawDt = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;
      if (rawDt < 0) {
        rawDt = 0;
      }
      if (rawDt > 1) {
        rawDt = 1;
      }

      // 暂停/准备/选卡/宝箱/复活/结算期间：底层 Canvas 停在静止帧，杜绝每帧重复全量重绘（保弹窗 60 FPS 与省电）
      if (state.paused) {
        if (canvasNeedsRedraw) {
          Game.Renderer.render(state);
          canvasNeedsRedraw = false;
        }
        renderFrameAccum = 0;
        lastRenderHeartbeatMs = nowMs();
        return;
      }

      // 60 FPS 稳步渲染步进：<=60Hz 设备全帧直通（消除慢帧尾数累积导致的周期性 33ms 跳帧），90/120Hz 高刷屏精准限帧至 60 FPS
      var loopCfg = Game.CONFIG.LOOP;
      var targetFps = loopCfg.TARGET_FPS || 60;
      var frameBudget = 1 / targetFps;
      var tol = loopCfg.FRAME_PACING_TOLERANCE !== undefined ? loopCfg.FRAME_PACING_TOLERANCE : 0.0015;

      renderFrameAccum += rawDt;
      if (renderFrameAccum < frameBudget - tol) {
        return;
      }

      var stepRawDt;
      if (rawDt >= frameBudget - tol || renderFrameAccum >= frameBudget * 1.95) {
        stepRawDt = renderFrameAccum;
        renderFrameAccum = 0;
      } else if (renderFrameAccum > frameBudget) {
        stepRawDt = frameBudget;
        renderFrameAccum -= frameBudget;
      } else {
        stepRawDt = renderFrameAccum;
        renderFrameAccum = 0;
      }

      var maxDt = loopCfg.MAX_DT || 0.05;
      var maxRealDt = loopCfg.MAX_FRAME_REAL_DT || 0.25;
      var maxSubsteps = loopCfg.MAX_SUBSTEPS || 4;
      var clampedRealDt = stepRawDt > maxRealDt ? maxRealDt : stepRawDt;

      updateFps(stepRawDt);

      // 真实时钟校准子步进：低帧率弱机/无头环境下按 <=50ms 拆分多步逻辑（最多 4 步），杜绝游戏内计时被拉长 35% 与武器攻速腰斩
      var steps = clampedRealDt > maxDt ? Math.min(maxSubsteps, Math.ceil(clampedRealDt / maxDt)) : 1;
      var subDt = clampedRealDt / steps;
      for (var sub = 0; sub < steps; sub++) {
        if (state.paused) {
          break;
        }
        update(subDt);
      }
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
      lastRenderHeartbeatMs = nowMs();
      if (state.perf) {
        state.perf.consecutiveLoopErrors = 0;
      }
    } catch (err) {
      if (state.perf) {
        state.perf.loopErrorCount = (state.perf.loopErrorCount || 0) + 1;
        state.perf.consecutiveLoopErrors = (state.perf.consecutiveLoopErrors || 0) + 1;
      }
      triggerVisualRecovery('frame_exception', err);
    } finally {
      if (running) {
        rafId = window.requestAnimationFrame(frameLoop);
      }
    }
  }

  function onResize() {
    Game.Renderer.resize();
    canvasNeedsRedraw = true;
    if (state.paused && Game.Renderer) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
    }
  }

  function onVisibilityChange() {
    if (Game.Audio && Game.Audio.setHidden) {
      Game.Audio.setHidden(!!document.hidden);
    }
    if (!document.hidden) {
      lastTimestamp = 0;
      renderFrameAccum = 0;
      resetFpsWindow();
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
      if (state.settings) {
        if (Game.Audio.setMuted) Game.Audio.setMuted(!!state.settings.muted);
        if (Game.Audio.setBgmEnabled) Game.Audio.setBgmEnabled(state.settings.bgmEnabled !== false);
      }
    }
    Game.Renderer.init(canvas, frameEl);
    Game.Input.init(canvas);
    Game.Input.setUltimateHandler(handleUltimate);
    Game.Input.setPauseHandler(handleTogglePause);
    Game.Input.setChoiceKeyHandler(handleChoiceKey);

    // 点击/触摸画布任意位置立即淡出开局新手引导并开战
    canvas.addEventListener('pointerdown', dismissMoveOnboarding, { passive: true });
    canvas.addEventListener('touchstart', dismissMoveOnboarding, { passive: true });

    if (Game.Combat) {
      Game.Combat.init();
      state.progression.expToNext = Game.Combat.getExpForLevel(state.progression.level);
      Game.Combat.recalcPlayerStats(state, 0);
    }
    if (Game.UI) {
      Game.UI.init(state, {
        onUltimate: handleUltimate,
        onOpenPendingReward: handleOpenPendingReward,
        onTogglePause: handleTogglePause,
        onResume: handleResume,
        onSelectUpgrade: handleSelectUpgrade,
        onChestReroll: handleChestReroll,
        onClaimBlessing: handleClaimNextRunBlessing,
        onClaimDailyCheckIn: handleClaimDailyCheckIn,
        onClaimDailyQuest: handleClaimDailyQuest,
        onBuyShopSkill: handleBuyShopSkill,
        onBuyShopItem: handleBuyShopItem,
        onBuyShopSkin: handleBuyShopSkin,
        onEquipShopSkin: handleEquipShopSkin,
        onReadyStart: handleReadyStart,
        onReadySwitchStage: handleReadySwitchStage,
        onReadySelectStage: handleReadySelectStage,
        onReturnToLobby: handleReturnToLobby,
        onUpdateSettings: handleUpdateSettings,
        onConfirmRevive: handleConfirmRevive,
        onDeclineRevive: handleDeclineRevive,
        onNextStage: handleNextStage,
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

    if (Game.Renderer && Game.Renderer.isMobileDevice && state.perf) {
      state.perf.isMobile = Game.Renderer.isMobileDevice();
    }

    // 进入准备页时仅按当前关卡预加载「该关地砖 + 该关 3 种小怪」，不预载 Boss 或其他生态贴图
    prepareStageAssets(state.meta ? state.meta.currentStage : 1);

    // 页面加载完成后先停在轻量「关卡准备确认层」，不提前刷怪也不开始倒计时，玩家点击「开始第 X 关」再正式开战
    setPauseState(true, 'ready');
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      Game.UI.showReadyModal(state);
    }

    Game.Renderer.render(state);
    canvasNeedsRedraw = false;
    running = true;
    lastTimestamp = 0;
    lastRenderHeartbeatMs = nowMs();
    startRenderWatchdog();
    rafId = window.requestAnimationFrame(frameLoop);
  }

  function stop() {
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (watchdogTimerId && typeof window.clearInterval === 'function') {
      window.clearInterval(watchdogTimerId);
      watchdogTimerId = 0;
    }
    if (Game.Audio && Game.Audio.setBgmPaused) {
      Game.Audio.setBgmPaused(true);
    }
  }

  function handleBuyShopSkill(skillKey) {
    if (!state.meta || !skillKey) return { ok: false, reason: 'invalid' };
    var shopSkills = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKILLS) || [];
    var spec = null;
    for (var i = 0; i < shopSkills.length; i++) {
      if (shopSkills[i].key === skillKey) { spec = shopSkills[i]; break; }
    }
    if (!spec) return { ok: false, reason: 'not_found' };
    if (!Array.isArray(state.meta.unlockedSkills)) state.meta.unlockedSkills = [];
    if (state.meta.unlockedSkills.indexOf(skillKey) !== -1) return { ok: false, reason: 'owned' };
    var curGold = state.meta.gold || 0;
    if (curGold < spec.price) return { ok: false, reason: 'insufficient_gold' };
    state.meta.gold = curGold - spec.price;
    state.meta.unlockedSkills.push(skillKey);
    saveMetaProgress(state.meta);
    if (Game.Audio && Game.Audio.playLevelUp) {
      Game.Audio.playLevelUp();
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      if (state.pauseReason === 'ready') Game.UI.showReadyModal(state);
    }
    return { ok: true, skill: spec };
  }

  function handleBuyShopItem(itemId) {
    if (!state.meta || !itemId) return { ok: false, reason: 'invalid' };
    var shopItems = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.ITEMS) || [];
    var spec = null;
    for (var i = 0; i < shopItems.length; i++) {
      if (shopItems[i].id === itemId) { spec = shopItems[i]; break; }
    }
    if (!spec) return { ok: false, reason: 'not_found' };
    var maxBless = (Game.CONFIG && Game.CONFIG.MAX_OPENING_BLESSINGS) || 1;
    if (spec.blessing > 0 && (state.meta.pendingNextRunBlessing || (state.meta.pendingBlessingCount || 0) >= maxBless)) {
      return { ok: false, reason: 'blessing_full' };
    }
    var curGold = state.meta.gold || 0;
    if (curGold < spec.price) return { ok: false, reason: 'insufficient_gold' };
    state.meta.gold = curGold - spec.price;
    if (spec.rerolls > 0) {
      state.meta.bonusRerolls = (state.meta.bonusRerolls || 0) + spec.rerolls;
    }
    if (spec.blessing > 0) {
      state.meta.pendingNextRunBlessing = true;
      state.meta.pendingBlessingCount = Math.min(maxBless, Math.max(state.meta.pendingBlessingCount || 0, spec.blessing));
    }
    saveMetaProgress(state.meta);
    if (Game.Audio && Game.Audio.playLevelUp) {
      Game.Audio.playLevelUp();
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      if (state.pauseReason === 'ready') Game.UI.showReadyModal(state);
    }
    return { ok: true, item: spec };
  }

  function findShopSkinSpec(skinId) {
    var list = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === skinId) {
        return list[i];
      }
    }
    return null;
  }

  function handleBuyShopSkin(skinId) {
    if (!state.meta || !skinId) return { ok: false, reason: 'invalid' };
    var spec = findShopSkinSpec(skinId);
    if (!spec) return { ok: false, reason: 'not_found' };
    if (spec.isDefault) {
      return handleEquipShopSkin('default');
    }
    if (!Array.isArray(state.meta.unlockedSkins)) state.meta.unlockedSkins = [];
    if (state.meta.unlockedSkins.indexOf(skinId) !== -1) {
      return handleEquipShopSkin(skinId);
    }
    var curGold = state.meta.gold || 0;
    if (curGold < spec.price) return { ok: false, reason: 'insufficient_gold' };
    state.meta.gold = curGold - spec.price;
    state.meta.unlockedSkins.push(skinId);
    state.meta.equippedSkin = skinId;
    saveMetaProgress(state.meta);
    if (Game.CharacterRig && Game.CharacterRig.setEquippedSkin) {
      Game.CharacterRig.setEquippedSkin(skinId);
    }
    if (state.evolution && spec.tierNames && spec.tierNames[state.evolution.stageIndex || 0]) {
      state.evolution.stageName = spec.tierNames[state.evolution.stageIndex || 0];
    }
    if (Game.Audio && Game.Audio.playLevelUp) {
      Game.Audio.playLevelUp();
    }
    canvasNeedsRedraw = true;
    if (Game.Renderer) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      if (state.pauseReason === 'ready') Game.UI.showReadyModal(state);
    }
    return { ok: true, skin: spec, action: 'bought_and_equipped' };
  }

  function handleEquipShopSkin(skinId) {
    if (!state.meta || !skinId) return { ok: false, reason: 'invalid' };
    var spec = findShopSkinSpec(skinId);
    if (!spec) return { ok: false, reason: 'not_found' };
    var unlocked = Array.isArray(state.meta.unlockedSkins) ? state.meta.unlockedSkins : [];
    if (!spec.isDefault && unlocked.indexOf(skinId) === -1) {
      return { ok: false, reason: 'not_owned' };
    }
    state.meta.equippedSkin = spec.isDefault ? 'default' : skinId;
    saveMetaProgress(state.meta);
    if (Game.CharacterRig && Game.CharacterRig.setEquippedSkin) {
      Game.CharacterRig.setEquippedSkin(state.meta.equippedSkin);
    }
    if (state.evolution && spec.tierNames && spec.tierNames[state.evolution.stageIndex || 0]) {
      state.evolution.stageName = spec.tierNames[state.evolution.stageIndex || 0];
    }
    if (Game.Audio && Game.Audio.playExpPickup) {
      Game.Audio.playExpPickup();
    }
    canvasNeedsRedraw = true;
    if (Game.Renderer) {
      Game.Renderer.render(state);
      canvasNeedsRedraw = false;
    }
    if (Game.UI) {
      Game.UI.forceRefresh(state);
      if (state.pauseReason === 'ready') Game.UI.showReadyModal(state);
    }
    return { ok: true, skin: spec, action: 'equipped' };
  }

  function runQaAction(action) {
    if (!state || !state.meta) return { ok: false };
    var skins = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
    if (action === 'gold') {
      state.meta.gold = (state.meta.gold || 0) + 2500;
      saveMetaProgress(state.meta);
      if (Game.UI) {
        Game.UI.forceRefresh(state);
        if (state.pauseReason === 'ready') Game.UI.showReadyModal(state);
      }
      return { ok: true, gold: state.meta.gold, msg: '🧪 测试已注入 +2500 喵币' };
    }
    if (action === 'next_skin') {
      var paidIds = [];
      for (var i = 0; i < skins.length; i++) {
        if (skins[i] && !skins[i].isDefault) {
          paidIds.push(skins[i].id);
          if (state.meta.unlockedSkins.indexOf(skins[i].id) === -1) {
            state.meta.unlockedSkins.push(skins[i].id);
          }
        }
      }
      var curIdx = paidIds.indexOf(state.meta.equippedSkin);
      var nextId = paidIds[(curIdx + 1) % paidIds.length] || 'default';
      handleEquipShopSkin(nextId);
      if (state.ultimate) {
        state.ultimate.cooldownTimer = 0;
      }
      if (Game.CharacterRig && Game.CharacterRig.ensureSkinTierLoaded) {
        Game.CharacterRig.ensureSkinTierLoaded(nextId, 2);
        Game.CharacterRig.ensureSkinTierLoaded(nextId, 3);
      }
      if (Game.UI) Game.UI.forceRefresh(state);
      return { ok: true, skinId: nextId };
    }
    if (action === 'lv10') {
      state.progression.level = 10;
      state.evolution.stageIndex = 1;
      state.player.hp = state.player.maxHp;
      if (state.ultimate) {
        state.ultimate.cooldownTimer = 0;
      }
      if (Game.CharacterRig && Game.CharacterRig.ensureSkinTierLoaded && state.meta.equippedSkin !== 'default') {
        Game.CharacterRig.ensureSkinTierLoaded(state.meta.equippedSkin, 2);
        Game.CharacterRig.ensureSkinTierLoaded(state.meta.equippedSkin, 3);
      }
      if (Game.Combat && Game.Combat.checkAndTriggerEvolution) {
        Game.Combat.checkAndTriggerEvolution(state);
      }
      requestRedraw();
      if (Game.UI) Game.UI.forceRefresh(state);
      return { ok: true, level: 10, stageIndex: state.evolution.stageIndex };
    }
    if (action === 'lv15') {
      state.progression.level = 15;
      if (state.evolution.stageIndex >= 3) {
        state.evolution.stageIndex = 2;
      }
      state.player.hp = state.player.maxHp;
      state.player.invulnTimer = Math.max(state.player.invulnTimer || 0, 4.0);
      if (state.ultimate) {
        state.ultimate.cooldownTimer = 0;
      }
      if (Game.CharacterRig && Game.CharacterRig.ensureSkinTierLoaded && state.meta.equippedSkin !== 'default') {
        Game.CharacterRig.ensureSkinTierLoaded(state.meta.equippedSkin, 2);
        Game.CharacterRig.ensureSkinTierLoaded(state.meta.equippedSkin, 3);
      }
      if (Game.Combat && Game.Combat.checkAndTriggerEvolution) {
        Game.Combat.checkAndTriggerEvolution(state);
      }
      requestRedraw();
      if (Game.UI) Game.UI.forceRefresh(state);
      return { ok: true, level: 15, stageIndex: state.evolution.stageIndex };
    }
    if (action === 'boss') {
      if (state.paused && state.pauseReason === 'ready') {
        return { ok: false };
      }
      var bossTrigRem = (Game.CONFIG.BOSS && Game.CONFIG.BOSS.TRIGGER_REMAINING_SECONDS) || 40;
      var matchDurQ = (Game.CONFIG.SPAWN && Game.CONFIG.SPAWN.MATCH_DURATION) || 180;
      var targetBossT = Math.max(state.elapsedTime || 0, matchDurQ - bossTrigRem);
      state.elapsedTime = targetBossT;
      if (state.progression.level < 12) {
        state.progression.level = 12;
      }
      state.weapons.orbitSword = Math.max(state.weapons.orbitSword || 1, 5);
      state.weapons.chainLightning = Math.max(state.weapons.chainLightning || 0, 5);
      state.weapons.frostNova = Math.max(state.weapons.frostNova || 0, 4);
      state.weapons.fireball = Math.max(state.weapons.fireball || 0, 4);
      state.player.hp = state.player.maxHp;
      if (Game.Combat && Game.Combat.checkAndTriggerEvolution) {
        Game.Combat.checkAndTriggerEvolution(state);
      }
      requestRedraw();
      if (Game.UI) Game.UI.forceRefresh(state);
      return { ok: true, elapsedTime: state.elapsedTime };
    }
    if (action === 'chest') {
      if (state.paused && state.pauseReason === 'ready') {
        return { ok: false };
      }
      if (state.chest) {
        state.chest.pendingOpens = (state.chest.pendingOpens || 0) + 1;
      }
      if (state.uiPacing) {
        state.uiPacing.chestCooldown = Math.max(state.uiPacing.chestCooldown || 0, 8.0);
      }
      requestRedraw();
      if (Game.UI) Game.UI.forceRefresh(state);
      return { ok: true, pendingOpens: state.chest ? state.chest.pendingOpens : 0 };
    }
    if (action === 'next_stage') {
      var totalS = Game.CONFIG.STAGES ? Game.CONFIG.STAGES.length : 10;
      var curS = (state.meta && state.meta.currentStage) || 1;
      var nextS = curS < totalS ? (curS + 1) : 1;
      state.meta.maxUnlockedStage = totalS;
      if (state.paused && state.pauseReason === 'ready') {
        applyReadyStageSelection(nextS);
      } else {
        startStage(nextS, { withBuffer: false });
      }
      return { ok: true, stage: nextS };
    }
    return { ok: false };
  }

  function getFpsMetrics() {
    var fpsVal = (state && state.debug && state.debug.fps !== undefined) ? state.debug.fps : 60;
    var p95Val = (state && state.debug && state.debug.p95FrameMs !== undefined)
      ? state.debug.p95FrameMs
      : ((state && state.perf && state.perf.p95FrameMs) ? Math.round(state.perf.p95FrameMs * 10) / 10 : 16.7);
    var p = (state && state.perf) || {};
    return {
      fps: fpsVal,
      p95FrameMs: p95Val,
      lowPerfMode: !!p.lowPerfMode,
      severeLowFpsMode: !!p.severeLowFpsMode,
      criticalLowFpsMode: !!p.criticalLowFpsMode,
      degradeTier: p.degradeTier || 0,
      degradeReason: p.degradeReason || 'none',
      consecutiveLowFrames: p.consecutiveLowFrames || 0,
      activePlaySeconds: Math.round((p.activePlaySeconds || 0) * 100) / 100,
      isMobile: !!p.isMobile,
      mobileTargets: {
        avgFps: (Game.CONFIG.PERF_GUARD && Game.CONFIG.PERF_GUARD.MOBILE_TARGET_AVG_FPS) || 55,
        minFps: (Game.CONFIG.PERF_GUARD && Game.CONFIG.PERF_GUARD.MOBILE_TARGET_MIN_FPS) || 45,
        t1Fps: (Game.CONFIG.PERF_GUARD && Game.CONFIG.PERF_GUARD.MOBILE_T1_FPS_THRESHOLD) || 54,
        t2Fps: (Game.CONFIG.PERF_GUARD && Game.CONFIG.PERF_GUARD.MOBILE_T2_FPS_THRESHOLD) || 48,
        t3Fps: (Game.CONFIG.PERF_GUARD && Game.CONFIG.PERF_GUARD.MOBILE_T3_FPS_THRESHOLD) || 42
      },
      degradeHistory: Array.isArray(p.degradeHistory) ? p.degradeHistory.slice() : [],
      windowSeconds: (Game.CONFIG && Game.CONFIG.LOOP && Game.CONFIG.LOOP.FPS_WINDOW_SECONDS) || 0.5
    };
  }

  function getSpawnTelemetry() {
    var tel = state && state.combat && state.combat.spawnTelemetry;
    if (!tel) {
      return { samples: [], summary: {} };
    }
    var summary = {};
    var keys = Object.keys(tel.buckets || {});
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var b = tel.buckets[k];
      summary[k] = {
        samples: b.samples,
        avgTarget: b.samples > 0 ? Math.round((b.targetSum / b.samples) * 10) / 10 : 0,
        avgAlive: b.samples > 0 ? Math.round((b.aliveSum / b.samples) * 10) / 10 : 0,
        minAlive: b.samples > 0 ? b.minAlive : 0,
        maxAlive: b.samples > 0 ? b.maxAlive : 0
      };
    }
    return {
      samples: tel.samples.slice(),
      summary: summary
    };
  }

  function getUiStats() {
    var u = (state && state.uiStats) || {};
    var uiQueueCfg = (Game.CONFIG && Game.CONFIG.UI_QUEUE) || {};
    return {
      totalModals: u.totalModals || 0,
      maxModalsBudget: uiQueueCfg.MAX_MODALS_PER_RUN || 6,
      levelUpModals: u.levelUpModals || 0,
      mergedLevelsApplied: u.mergedLevelsApplied || 0,
      chestModals: u.chestModals || 0,
      chestImmediateOpens: u.chestImmediateOpens || 0,
      pendingCapsuleOpens: u.pendingCapsuleOpens || 0,
      rescueModals: u.rescueModals || 0,
      blessingModals: u.blessingModals || 0,
      chainedPrevented: u.chainedPrevented || 0,
      autoResolvedOverBudget: u.autoResolvedOverBudget || 0,
      postReviveModalsBlocked: u.postReviveModalsBlocked || 0,
      lastReviveElapsed: u.lastReviveElapsed !== undefined ? u.lastReviveElapsed : -1,
      modalLog: Array.isArray(u.modalLog) ? u.modalLog.slice() : []
    };
  }

  function getBossDebugLog() {
    var b = (state && state.boss) || {};
    return {
      name: b.name || '',
      baseMaxHp: b.baseMaxHp || Game.CONFIG.BOSS.MAX_HP,
      maxHp: b.maxHp || 0,
      hpCap: b.hpCap || Game.CONFIG.BOSS.BASE_MAX_HP_CAP,
      hp: b.hp || 0,
      phase: b.phase || 1,
      exposeTimer: b.exposeTimer || 0,
      executeTriggered: !!b.executeTriggered,
      spawnElapsed: b.spawnElapsed || 0,
      killDuration: b.killDuration || 0,
      visibleFrames: b.visibleFrames || 0,
      totalFrames: b.totalFrames || 0,
      visibleRatio: b.visibleRatio !== undefined ? b.visibleRatio : 1,
      edgeArrowVisible: !!b.edgeArrowVisible,
      edgeArrowFrames: b.edgeArrowFrames || 0,
      p1Charges: b.p1Charges || 0,
      p1Barrages: b.p1Barrages || 0,
      p2Charges: b.p2Charges || 0,
      p2Barrages: b.p2Barrages || 0,
      p2RingNovas: b.p2RingNovas || 0,
      p1SkillCycles: b.p1SkillCycles || 0,
      p2SkillCycles: b.p2SkillCycles || 0,
      telegraphsClearedAtDeath: !!b.telegraphsClearedAtDeath,
      postDeathRedTelegraphFrames: b.postDeathRedTelegraphFrames || 0,
      lastFrameTelegraphCount: b.lastFrameTelegraphCount || 0,
      playerDamageTaken: b.playerDamageTaken || 0,
      maxSingleHitRatio: b.maxSingleHitRatio || 0,
      maxBurstInWindowRatio: b.maxBurstInWindowRatio || 0,
      phaseLog: Array.isArray(b.phaseLog) ? b.phaseLog.slice() : [],
      antiKiteTriggers: b.antiKiteTriggers || 0,
      phase2RampDuration: (Game.CONFIG.BOSS && Game.CONFIG.BOSS.PHASE2 && Game.CONFIG.BOSS.PHASE2.TRANSITION_RAMP_SECONDS) || 0
    };
  }

  function getMonetizationStatus() {
    var adPol = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_POLICY) || {};
    var adFw = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_FRAMEWORK) || {};
    var rewCfg = adFw.REWARDED || {};
    var totalRuns = (state && state.meta && state.meta.totalRuns) || 0;
    var todayKeyM = getTodayDateKey();
    var dailyRuns = (state && state.meta && state.meta.dailyRunsDate === todayKeyM) ? (state.meta.dailyRunsCount || 0) : 0;
    var dailyBlessMax = rewCfg.OPENING_BLESSING_DAILY_MAX_RUNS || 3;
    var newbieFree = adPol.NEWBIE_FREE_RUNS || 3;
    return {
      revivesUsed: (state && state.revive && state.revive.usedCount) || 0,
      maxRevivesPerRun: rewCfg.REVIVE_MAX_PER_RUN || (Game.CONFIG.REVIVE && Game.CONFIG.REVIVE.MAX_USES) || 1,
      resultDoubleMaxPerRun: rewCfg.RESULT_DOUBLE_MAX_PER_RUN || 1,
      rewardedAdsUsed: (state && state.combat && state.combat.rewardedAdsUsed) || 0,
      maxRewardedPerRun: adPol.MAX_REWARDED_PER_RUN || 2,
      rewardedMinIntervalSec: adPol.REWARDED_MIN_INTERVAL_SEC || 90,
      totalRuns: totalRuns,
      dailyRunsCount: dailyRuns,
      openingBlessingDailyMaxRuns: dailyBlessMax,
      openingBlessingDailyRemaining: Math.max(0, dailyBlessMax - dailyRuns),
      openingBlessingEligibleToday: dailyRuns < dailyBlessMax,
      newbieFreeRuns: newbieFree,
      canShowInterstitial: totalRuns > newbieFree,
      resultDoubleRewardEnabled: !!(Game.CONFIG.RESULT_INCENTIVE && Game.CONFIG.RESULT_INCENTIVE.DOUBLE_REWARD_ENABLED === true),
      adFramework: {
        enabled: !!adFw.ENABLED,
        sdkConnected: !!adFw.SDK_CONNECTED,
        bannerEnabled: !!adFw.BANNER_ENABLED,
        inCombatAdModalAllowed: !!adFw.IN_COMBAT_AD_MODAL_ALLOWED,
        inUpgradeModalAllowed: !!adFw.IN_UPGRADE_MODAL_ALLOWED,
        inBossFightAllowed: !!adFw.IN_BOSS_FIGHT_ALLOWED,
        rewarded: rewCfg,
        interstitial: adFw.INTERSTITIAL || null
      }
    };
  }

  Game.state = state;
  Game.Main = {
    version: (Game.CONFIG && Game.CONFIG.VERSION) || Game.VERSION || '2.25',
    getVersion: function () { return (Game.CONFIG && Game.CONFIG.VERSION) || Game.VERSION || '2.25'; },
    getFullVersion: function () { return (Game.CONFIG && Game.CONFIG.FULL_VERSION) || ('v' + ((Game.CONFIG && Game.CONFIG.VERSION) || Game.VERSION || '2.25')); },
    stepFpsSampleForTest: function (stepDt) { return updateFps(stepDt); },
    getAudioStats: function () { return Game.Audio && Game.Audio.getDebugStats ? Game.Audio.getDebugStats() : null; },
    start: start,
    stop: stop,
    restart: handleRestart,
    nextStage: handleNextStage,
    startStage: startStage,
    confirmReady: handleReadyStart,
    switchReadyStage: handleReadySwitchStage,
    selectReadyStage: handleReadySelectStage,
    returnToLobby: handleReturnToLobby,
    updateSettings: handleUpdateSettings,
    claimDailyCheckIn: handleClaimDailyCheckIn,
    claimDailyQuest: handleClaimDailyQuest,
    buyShopSkill: handleBuyShopSkill,
    buyShopItem: handleBuyShopItem,
    buyShopSkin: handleBuyShopSkin,
    equipShopSkin: handleEquipShopSkin,
    runQaAction: runQaAction,
    openPendingRewardNow: handleOpenPendingReward,
    getEquippedSkin: function () { return (state && state.meta && state.meta.equippedSkin) || 'default'; },
    getUltimateTelemetry: function () { return (state && state.ultimate && state.ultimate.lastClearMetrics) || null; },
    getRetentionSummary: getRetentionSummary,
    getFpsMetrics: getFpsMetrics,
    getSpawnTelemetry: getSpawnTelemetry,
    getUiStats: getUiStats,
    getBossDebugLog: getBossDebugLog,
    getMonetizationStatus: getMonetizationStatus,
    requestRedraw: requestRedraw,
    exportSaveSnapshot: function () {
      return JSON.stringify({
        version: 24,
        meta: state.meta,
        onboarding: state.onboarding
      });
    },
    importSaveSnapshot: function (jsonStr) {
      try {
        var data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
        if (!data || !data.meta) return false;
        saveMetaProgress(data.meta);
        var reloaded = loadMetaProgress();
        state.meta.maxUnlockedStage = reloaded.maxUnlockedStage;
        state.meta.clearedStageCount = reloaded.clearedStageCount;
        state.meta.stageStars = reloaded.stageStars;
        state.meta.pendingNextRunBlessing = reloaded.pendingNextRunBlessing;
        state.meta.pendingBlessingCount = reloaded.pendingBlessingCount;
        state.meta.dailyBonusAtkPct = reloaded.dailyBonusAtkPct;
        state.meta.dailyBonusDate = reloaded.dailyBonusDate;
        state.meta.lastCheckInDate = reloaded.lastCheckInDate;
        state.meta.checkInStreak = reloaded.checkInStreak;
        state.meta.bestRecords = reloaded.bestRecords;
        state.meta.dailyQuestDate = reloaded.dailyQuestDate;
        state.meta.dailyQuestProgress = reloaded.dailyQuestProgress;
        state.meta.dailyQuestClaimed = reloaded.dailyQuestClaimed;
        state.meta.codex = reloaded.codex;
        state.meta.bonusRerolls = reloaded.bonusRerolls || 0;
        state.meta.catShards = reloaded.catShards || 0;
        state.meta.talentCoins = reloaded.talentCoins || 0;
        state.meta.gold = reloaded.gold || 0;
        state.meta.unlockedSkills = Array.isArray(reloaded.unlockedSkills) ? reloaded.unlockedSkills.slice() : [];
        state.meta.unlockedSkins = Array.isArray(reloaded.unlockedSkins) ? reloaded.unlockedSkins.slice() : [];
        state.meta.equippedSkin = reloaded.equippedSkin || 'default';
        if (Game.CharacterRig && Game.CharacterRig.setEquippedSkin) {
          Game.CharacterRig.setEquippedSkin(state.meta.equippedSkin);
        }
        if (Game.Combat && Game.Combat.recalcPlayerStats) {
          Game.Combat.recalcPlayerStats(state, 0);
        }
        if (Game.UI) Game.UI.forceRefresh(state);
        return true;
      } catch (err) {
        return false;
      }
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window.Game = window.Game || {});
