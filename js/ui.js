(function (Game) {
  'use strict';

  /**
   * 局内 HUD 与弹窗交互模块（Step 5）：
   * - 顶部通栏经验条
   * - 左上角主角血条 + 当前等级
   * - 右上角击杀计数 + 3:00 倒计时 + 可开关小巧 FPS + 暂停按钮
   * - 顶部居中关底 Boss 大血条 + Boss 出场/二阶段醒目提示横幅
   * - 底部左侧武器技能栏（含紧凑被动小标）+ 右下角「哈气清波」大招冷却按钮
   * - 三选一升级弹窗 + 极简暂停遮罩 + 模拟看广告复活弹窗 + 局终结算弹窗
   * - 所有 UI 容器与按钮均阻止事件冒泡，杜绝误触发画布虚拟摇杆
   */
  var expFillEl = null;
  var levelEl = null;
  var hpFillEl = null;
  var hpTextEl = null;
  var killsTextEl = null;
  var timerEl = null;
  var fpsBtnEl = null;
  var muteBtnEl = null;
  var hudFullscreenBtnEl = null;
  var pauseBtnEl = null;
  var stageBadgeEl = null;
  var subHudEl = null;
  var nextEvoBadgeEl = null;
  var atkBonusEl = null;

  var bossHudEl = null;
  var bossNameEl = null;
  var bossPhaseBadgeEl = null;
  var bossStar3HintEl = null;
  var bossHpTextEl = null;
  var bossHpFillEl = null;
  var bossBannerEl = null;
  var bossBannerTitleEl = null;
  var bossBannerSubEl = null;

  var evoBannerEl = null;
  var evoBannerTitleEl = null;
  var evoBannerSubEl = null;

  var onboardingMoveEl = null;
  var onboardingUltEl = null;
  var onboardingLaserEl = null;
  var stageBufferBannerEl = null;
  var perfToastEl = null;
  var lastPerfToastKey = '';
  var pendingRewardBtnEl = null;
  var lastPendingRewardSig = '';
  var autoFullscreenAttempted = false;

  var readyModalEl = null;
  var readyPrevBtnEl = null;
  var readyNextBtnEl = null;
  var readyStageNameEl = null;
  var readyStageStarsEl = null;
  var readyAtkBonusEl = null;
  var readyStarPerkEl = null;
  var readyStarPerkFillEl = null;
  var readyStarPerkTextEl = null;
  var readyCheckInBtnEl = null;
  var readyRecordsBtnEl = null;
  var readyQuestsWrapEl = null;
  var readyFullscreenBtnEl = null;
  var readyBlessingBadgeEl = null;
  var readyStartBtnEl = null;
  var lobbyHeroFormTagEl = null;
  var lobbyStageThumbEl = null;
  var lobbyStageBossEl = null;
  var lobbyStageProgressEl = null;
  var lobbyCheckInDotEl = null;
  var lobbyCheckInLabelEl = null;
  var lobbyCheckInSubEl = null;
  var lobbyRecordsSubEl = null;
  var lobbyQuestsDotEl = null;
  var lobbyQuestsSubEl = null;
  var openStageSelectBtnEl = null;
  var openShopBtnEl = null;
  var lobbyShopDotEl = null;
  var lobbyShopSubEl = null;
  var openQuestsBtnEl = null;
  var openSettingsBtnEl = null;
  var lobbyVersionTagEl = null;
  var lobbySubtitleEl = null;
  var onboardingMoveTextEl = null;
  var settingsVersionTagEl = null;
  var qaAccelBarEl = null;
  var qaModeEnabled = false;

  var lobbyCatAuraEl = null;
  var lobbyCatSpriteEl = null;
  var lobbyOrbitPreviewEl = null;
  var shopModalEl = null;
  var shopScrollBodyEl = null;
  var shopGoldBalanceEl = null;
  var shopTabSkillsEl = null;
  var shopTabSkinsEl = null;
  var shopPaneSkillsEl = null;
  var shopPaneSkinsEl = null;
  var shopSkillsListEl = null;
  var shopItemsListEl = null;
  var shopSkillsSkinTeaserEl = null;
  var shopSkinShowcaseEl = null;
  var shopSkinsListEl = null;
  var shopFeedbackEl = null;
  var shopCloseBtnEl = null;
  var skinZoomModalEl = null;
  var skinZoomTitleEl = null;
  var skinZoomBodyEl = null;
  var skinZoomCloseBtnEl = null;
  var skinZoomOpen = false;
  var activeShopTab = 'skills';
  var inspectedSkinId = '';
  var inspectedSkinStageIdx = 3; // 默认展示 Lv.15 终阶大图

  var stageSelectModalEl = null;
  var stageSelectProgressEl = null;
  var stageSelectGridEl = null;
  var stageSelectCloseBtnEl = null;

  var questsModalEl = null;
  var questsCloseBtnEl = null;

  var settingsModalEl = null;
  var setAudioBtnEl = null;
  var setBgmBtnEl = null;
  var setFpsBtnEl = null;
  var setShakeBtnEl = null;
  var setPerfBtnEl = null;
  var setFullscreenBtnEl = null;
  var settingsCloseBtnEl = null;

  var pauseLobbyBtnEl = null;
  var pauseFullscreenBtnEl = null;
  var resultLobbyBtnEl = null;

  var recordsModalEl = null;
  var recordsTotalStarsEl = null;
  var recordsMilestonesEl = null;
  var recordsCodexBarEl = null;
  var recordsSynergiesEl = null;
  var recordsStarsGridEl = null;
  var lobbyStageTraitsEl = null;
  var recordsBoardListEl = null;
  var recordsCloseBtnEl = null;

  var posterModalEl = null;
  var posterPreviewCanvasEl = null;
  var posterTipEl = null;
  var posterDownloadBtnEl = null;
  var posterCloseBtnEl = null;
  var resultShareBtnEl = null;
  var lastPosterDataUrl = '';
  var lastUiStateRef = null;

  var skillBarEl = null;
  var passiveBarEl = null;
  var ultBtnEl = null;
  var ultIconEl = null;
  var ultTitleEl = null;
  var ultMaskEl = null;
  var ultCdRingFgEl = null;
  var ultCdTextEl = null;
  var ultHintEl = null;

  var upgradeModalEl = null;
  var upgradeQueueBadgeEl = null;
  var upgradeKickerEl = null;
  var upgradeTitleEl = null;
  var upgradeSynergyBarEl = null;
  var upgradeCardsEl = null;
  var chestRerollBtnEl = null;

  var pauseModalEl = null;
  var pauseSummaryEl = null;
  var pauseAtkEl = null;
  var pauseSynergyWrapEl = null;
  var resumeBtnEl = null;

  var reviveModalEl = null;
  var reviveDescEl = null;
  var reviveBtnEl = null;
  var reviveSkipBtnEl = null;
  var reviveInputGuardUntil = 0;
  var reviveInputGuardTimerId = 0;
  var pauseLobbyConfirmArmed = false;
  var pauseLobbyConfirmTimerId = 0;

  var resultModalEl = null;
  var resultBadgeEl = null;
  var resultStarsWrapEl = null;
  var resultStarsRowEl = null;
  var resultStarHintEl = null;
  var resultTitleEl = null;
  var resultSubtitleEl = null;
  var resultRewardEl = null;
  var resultAtkEl = null;
  var resultTimeEl = null;
  var resultKillsEl = null;
  var resultLevelEl = null;
  var resultWeaponsWrapEl = null;
  var resultCodexBadgeEl = null;
  var resultProgressHintEl = null;
  var resultAdviceTipEl = null;
  var resultNextUnlockEl = null;
  var resultQuestsWrapEl = null;
  var resultDoubleBtnEl = null;
  var resultBlessingBtnEl = null;
  var resultBlessingStatusEl = null;
  var nextStageBtnEl = null;
  var restartBtnEl = null;

  var showFps = false;
  var activeChoices = null;
  var activeUpgradeSource = 'levelup';
  var onSelectUpgradeCb = null;
  var onChestRerollCb = null;
  var onClaimBlessingCb = null;
  var onClaimDailyCheckInCb = null;
  var onClaimDailyQuestCb = null;
  var onBuyShopSkillCb = null;
  var onBuyShopItemCb = null;
  var onBuyShopSkinCb = null;
  var onEquipShopSkinCb = null;
  var onReadyStartCb = null;
  var onReadySwitchStageCb = null;
  var onReadySelectStageCb = null;
  var onReturnToLobbyCb = null;
  var onUpdateSettingsCb = null;
  var reviveLoading = false;
  var reviveTimerId = 0;
  var rerollLoading = false;
  var rerollTimerId = 0;
  var blessingLoading = false;
  var blessingTimerId = 0;
  var upgradeInputGuardUntil = 0;
  var upgradeInputGuardTimerId = 0;
  var resultInputGuardUntil = 0;
  var resultInputGuardTimerId = 0;
  var ULT_RING_CIRCUMFERENCE = 201.06;

  function detectAndMarkTouchDevice() {
    try {
      var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      var hasTouch = 'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
      var shortEdge = Math.min(window.innerWidth || 9999, window.innerHeight || 9999);
      if (coarse || (hasTouch && shortEdge <= 900)) {
        document.documentElement.classList.add('is-touch-device');
      }
      window.addEventListener('touchstart', function onFirstTouch() {
        document.documentElement.classList.add('is-touch-device');
        window.removeEventListener('touchstart', onFirstTouch);
      }, { passive: true });
    } catch (err) {
      // ignore
    }
  }

  function clearResultInputGuard() {
    resultInputGuardUntil = 0;
    if (resultInputGuardTimerId) {
      window.clearTimeout(resultInputGuardTimerId);
      resultInputGuardTimerId = 0;
    }
    if (resultModalEl) {
      resultModalEl.classList.remove('is-result-guarded');
    }
  }

  function isResultInputGuarded() {
    return resultInputGuardUntil > 0 && Date.now() < resultInputGuardUntil;
  }

  // 脏检查缓存，避免无变化时频繁操作 DOM
  var lastExpPct = -1;
  var lastLevel = -1;
  var lastHpText = '';
  var lastHpPct = -1;
  var lastHpTier = '';
  var lastKills = -1;
  var lastTimerText = '';
  var lastTimerUrgent = null;
  var lastTimerDuel = null;
  var lastStageText = '';
  var lastNextEvoText = '';
  var lastNextEvoIsSynergy = null;
  var lastSubHudCollapsed = null;
  var lastAtkBonusText = '';
  var lastFpsText = '';
  var lastSkillSig = '';
  var lastPassiveSig = '';
  var lastUltReady = null;
  var lastUltText = '';
  var lastUltPct = -1;
  var lastUltSkinSig = '';
  var lastBossVisible = null;
  var lastBossName = '';
  var lastBossPhase = -1;
  var lastBossStar3Text = '';
  var lastBossHpPct = -1;
  var lastBossHpText = '';
  var lastBannerVisible = null;
  var lastBannerKey = '';
  var lastEvoBannerVisible = null;
  var lastEvoBannerKey = '';
  var lastOnbMoveVisible = null;
  var lastOnbUltVisible = null;
  var lastOnbLaserVisible = null;
  var lastStageBufferVisible = null;
  var lastStageBufferText = '';
  var hudRefreshTimer = 0;

  // 武器与被动极简矢量图标 SVG（零外部依赖）
  var ICONS = {
    orbitSword:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 4.5L14 14.5L9.5 10L19.5 4.5Z" fill="currentColor"/><path d="M7.5 11.5L12.5 16.5M5 19L9.8 14.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    chainLightning:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2.5L5.5 13H11.5L10 21.5L18.5 10.5H12.5L13.5 2.5Z" fill="currentColor"/></svg>',
    frostNova:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3V21M4.2 7.5L19.8 16.5M19.8 7.5L4.2 16.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>',
    fireball:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.8 3C13.8 6.4 17.5 8.5 17.5 13.2C17.5 16.8 15 19.5 12 19.5C9 19.5 6.5 16.8 6.5 13.5C6.5 10.5 8.2 8.2 10 6.8C9.8 8.8 10.7 10 11.6 10.4C11.1 7.8 11.7 5.2 12.8 3Z" fill="currentColor"/></svg>',
    goldChakram:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 2.5C15.8 3.2 17.2 6.2 15.6 8.2M21.5 12C20.8 15.8 17.8 17.2 15.8 15.6M12 21.5C8.2 20.8 6.8 17.8 8.4 15.8M2.5 12C3.2 8.2 6.2 6.8 8.2 8.4" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>',
    starTalisman:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5L16.2 9.2L21.5 12L16.2 14.8L12 21.5L7.8 14.8L2.5 12L7.8 9.2L12 2.5Z" fill="currentColor"/><circle cx="12" cy="12" r="2.6" fill="#1a1228"/></svg>',
    jadeLotus:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5C14.5 7 15 11.5 12 15C9 11.5 9.5 7 12 3.5Z" fill="currentColor"/><path d="M4.5 11C8.2 10.6 11 12.8 12 16C8.2 16.5 5.4 14.5 4.5 11ZM19.5 11C15.8 10.6 13 12.8 12 16C15.8 16.5 18.6 14.5 19.5 11Z" fill="currentColor" opacity="0.88"/><path d="M7 18.2H17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    moveSpeed:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15H13L11 18.5H15L20 12L15 5.5H11L13 9H4V15Z" fill="currentColor"/></svg>',
    pickupRange:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5V12C6 15.3 8.7 18 12 18C15.3 18 18 15.3 18 12V5H14.6V12C14.6 13.4 13.4 14.6 12 14.6C10.6 14.6 9.4 13.4 9.4 12V5H6Z" fill="currentColor"/></svg>',
    maxHp:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5L10.6 19.2C5.6 14.7 2.5 11.9 2.5 8.4C2.5 5.6 4.7 3.5 7.5 3.5C9.1 3.5 10.7 4.3 12 5.6C13.3 4.3 14.9 3.5 16.5 3.5C19.3 3.5 21.5 5.6 21.5 8.4C21.5 11.9 18.4 14.7 13.4 19.2L12 20.5Z" fill="currentColor"/></svg>',
    attackSpeed:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17L10.5 7L12.5 11L19.5 5L14 16L11.5 12.2L4 17Z" fill="currentColor"/></svg>',
    fallback_heal:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H14V10H20V14H14V20H10V14H4V10H10V4Z" fill="currentColor"/></svg>',
    endgame_fury:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19L11 5L14 11L19 4L15.5 19L12 14L5 19Z" fill="currentColor"/></svg>',
    endgame_haste:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12L12 5V9.5L21 5L15 19V14.5L3 12Z" fill="currentColor"/></svg>',
    endgame_feast:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 12C15.5 8.5 11.2 7.2 7.5 9.2L4 6.8V17.2L7.5 14.8C11.2 16.8 15.5 15.5 18 12ZM19.5 12L21.5 10.5V13.5L19.5 12Z" fill="currentColor"/></svg>'
  };

  function stopPointerPropagation(e) {
    e.stopPropagation();
  }

  function clearActiveSelection() {
    try {
      if (typeof window !== 'undefined' && window.getSelection) {
        var sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          sel.removeAllRanges();
        }
      }
    } catch (err) {
      // ignore
    }
  }

  function preventLongPressAndSelect(e) {
    if (e && e.cancelable !== false && e.preventDefault) {
      e.preventDefault();
    }
    clearActiveSelection();
  }

  function blockHudPassthrough(el, blockTouchDefault) {
    if (!el) {
      return;
    }
    el.addEventListener('pointerdown', stopPointerPropagation);
    el.addEventListener('mousedown', stopPointerPropagation);
    el.addEventListener('click', stopPointerPropagation);
    el.addEventListener('contextmenu', preventLongPressAndSelect, { passive: false, capture: true });
    el.addEventListener('selectstart', preventLongPressAndSelect, { passive: false, capture: true });
    el.addEventListener('dragstart', preventLongPressAndSelect, { passive: false, capture: true });
    if (blockTouchDefault) {
      el.addEventListener('touchstart', function (e) {
        e.stopPropagation();
        clearActiveSelection();
        if (e.cancelable) {
          e.preventDefault();
        }
      }, { passive: false });
    } else {
      el.addEventListener('touchstart', function (e) {
        e.stopPropagation();
        clearActiveSelection();
      }, { passive: true });
    }
  }

  function formatCountdown(remainingSeconds) {
    var sec = Math.ceil(Math.max(0, remainingSeconds));
    var mins = Math.floor(sec / 60);
    var rem = sec % 60;
    return (mins < 10 ? '0' : '') + mins + ':' + (rem < 10 ? '0' : '') + rem;
  }

  function formatElapsed(seconds) {
    var sec = Math.floor(Math.max(0, seconds));
    var mins = Math.floor(sec / 60);
    var rem = sec % 60;
    return (mins < 10 ? '0' : '') + mins + ':' + (rem < 10 ? '0' : '') + rem;
  }

  function clearReviveInputGuard() {
    if (reviveInputGuardTimerId) {
      window.clearTimeout(reviveInputGuardTimerId);
      reviveInputGuardTimerId = 0;
    }
    reviveInputGuardUntil = 0;
    if (reviveModalEl) {
      reviveModalEl.classList.remove('is-input-guard');
    }
  }

  function isReviveInputGuarded() {
    return reviveInputGuardUntil > 0 && Date.now() < reviveInputGuardUntil;
  }

  function resetPauseLobbyConfirm() {
    if (pauseLobbyConfirmTimerId) {
      window.clearTimeout(pauseLobbyConfirmTimerId);
      pauseLobbyConfirmTimerId = 0;
    }
    pauseLobbyConfirmArmed = false;
    if (pauseLobbyBtnEl) {
      pauseLobbyBtnEl.classList.remove('is-confirm-warn');
      pauseLobbyBtnEl.textContent = '返回大厅';
    }
  }

  function isAdSdkActive() {
    var fw = Game.CONFIG && Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_FRAMEWORK;
    return !!(fw && fw.ENABLED === true && fw.SDK_CONNECTED === true);
  }

  function cancelReviveTimer() {
    if (reviveTimerId) {
      window.clearTimeout(reviveTimerId);
      reviveTimerId = 0;
    }
    reviveLoading = false;
    clearReviveInputGuard();
    if (reviveBtnEl) {
      reviveBtnEl.disabled = false;
      reviveBtnEl.classList.remove('is-loading');
      reviveBtnEl.textContent = isAdSdkActive()
        ? '看广告复活（50%血 + 清怪 + 3秒无敌）'
        : '免费庇佑复活（50%血 + 清怪 + 3秒无敌）';
    }
    if (reviveSkipBtnEl) {
      reviveSkipBtnEl.disabled = false;
    }
  }

  function getAtkBonusPct(state) {
    var cfg = Game.CONFIG;
    var clears = state && state.meta ? state.meta.clearedStageCount : 0;
    var dailyPct = state && state.meta ? (state.meta.dailyBonusAtkPct || 0) : 0;
    var capPct = cfg.META_ATTACK_CAP_PCT !== undefined ? cfg.META_ATTACK_CAP_PCT : 24;
    var raw = Math.round(clears * (cfg.PERMA_ATK_BONUS_PER_CLEAR || 0) * 100) + dailyPct;
    return raw > capPct ? capPct : raw;
  }

  function isAtkAtCap(state) {
    var cfg = Game.CONFIG;
    var clears = state && state.meta ? state.meta.clearedStageCount : 0;
    var dailyPct = state && state.meta ? (state.meta.dailyBonusAtkPct || 0) : 0;
    var capPct = cfg.META_ATTACK_CAP_PCT !== undefined ? cfg.META_ATTACK_CAP_PCT : 24;
    return (Math.round(clears * (cfg.PERMA_ATK_BONUS_PER_CLEAR || 0) * 100) + dailyPct) >= capPct;
  }

  function buildSynergyTrackerHtml(state) {
    var synCfg = Game.CONFIG.SYNERGIES;
    var wCfg = Game.CONFIG.WEAPONS || {};
    if (!synCfg || !synCfg.ENABLED || !synCfg.ORDER) {
      return '';
    }
    var weapons = (state && state.weapons) || {};
    var activeSyns = (state && state.synergies) || {};
    var unlockedShop = (state && state.meta && state.meta.unlockedSkills) || [];
    var actSynCount = Game.Combat && Game.Combat.countActiveSynergies
      ? Game.Combat.countActiveSynergies(state)
      : 0;
    var secWinOpen = Game.Combat && Game.Combat.isSecondSynergyWindowOpen
      ? Game.Combat.isSecondSynergyWindowOpen(state)
      : true;
    var html = '';
    for (var i = 0; i < synCfg.ORDER.length; i++) {
      var key = synCfg.ORDER[i];
      var spec = synCfg[key];
      if (!spec || !spec.weapons || spec.weapons.length < 2) continue;
      if (spec.isShopSynergy) {
        var hasShopPart = false;
        for (var swi = 0; swi < spec.weapons.length; swi++) {
          var swk = spec.weapons[swi];
          if (wCfg[swk] && wCfg[swk].isShopSkill && unlockedShop.indexOf(swk) !== -1) {
            hasShopPart = true;
            break;
          }
        }
        if (!hasShopPart && !activeSyns[key]) continue;
      }
      var wA = spec.weapons[0];
      var wB = spec.weapons[1];
      var lvA = weapons[wA] || 0;
      var lvB = weapons[wB] || 0;
      var isAct = !!activeSyns[key];
      var isSecondGate = !isAct && actSynCount >= 1;
      var req = isSecondGate
        ? Math.max(spec.minLevel || 3, synCfg.SECOND_MIN_LEVEL || 4)
        : (spec.minLevel || 3);
      var nameA = (wCfg[wA] && (wCfg[wA].name || wCfg[wA].shortName)) || wA;
      var nameB = (wCfg[wB] && (wCfg[wB].name || wCfg[wB].shortName)) || wB;
      var statusText = '';
      if (isAct) {
        statusText = '已共鸣';
      } else if (lvA >= req && lvB >= req && isSecondGate && !secWinOpen) {
        statusText = '配方已齐 · Boss前(最后45s)解锁';
      } else {
        var missingParts = [];
        if (lvA < req) {
          missingParts.push(nameA + (lvA === 0 ? '(未解锁)' : ('(' + lvA + '/' + req + ')')));
        }
        if (lvB < req) {
          missingParts.push(nameB + (lvB === 0 ? '(未解锁)' : ('(' + lvB + '/' + req + ')')));
        }
        statusText = '差：' + missingParts.join(' + ') + (isSecondGate ? ' · Boss前解锁' : '');
      }
      html +=
        '<span class="upgrade-synergy-pill' + (isAct ? ' is-active' : '') + '">' +
        '<strong>' + (spec.badgeText || spec.name) + '</strong>' +
        '<span>' + statusText + '</span>' +
        '</span>';
    }
    return html;
  }

  function getStageMetaInfo(state) {
    var stages = Game.CONFIG.STAGES;
    var stageNum = state && state.meta ? state.meta.currentStage : 1;
    var idx = stageNum - 1;
    if (idx < 0) idx = 0;
    if (idx >= stages.length) idx = stages.length - 1;
    return stages[idx];
  }

  function buildDailyQuestsHtml(retSum, titleLabel) {
    if (!retSum || !retSum.quests || retSum.quests.length === 0) {
      return '';
    }
    var doneCnt = 0;
    for (var di = 0; di < retSum.quests.length; di++) {
      if (retSum.quests[di].done) doneCnt += 1;
    }
    var headerRight = retSum.claimableQuestCount > 0
      ? ('可领奖 ' + retSum.claimableQuestCount + ' 项')
      : ('已完成 ' + doneCnt + '/' + retSum.quests.length);
    var html = '<div class="dq-header"><span>' + (titleLabel || '今日挑战') + '</span><span>' + headerRight + '</span></div>';
    for (var i = 0; i < retSum.quests.length; i++) {
      var q = retSum.quests[i];
      var pct = q.target > 0 ? Math.min(100, Math.round((q.current / q.target) * 100)) : 0;
      var claimable = q.done && !q.claimed;
      var rightHtml;
      if (q.claimed) {
        rightHtml = '<span class="dq-done-tag">已领取</span>';
      } else if (claimable) {
        rightHtml = '<button class="dq-claim-btn" type="button" data-quest-id="' + q.id + '">' + q.rewardLabel + '</button>';
      } else {
        rightHtml = '<span class="dq-meta">' + q.current + '/' + q.target + '</span>';
      }
      html +=
        '<div class="dq-row' + (claimable ? ' is-claimable' : '') + '">' +
        '<div class="dq-info">' +
        '<div class="dq-title">' + q.title + '</div>' +
        '<div class="dq-bar-wrap"><div class="dq-bar-fill" style="width:' + pct + '%"></div></div>' +
        '</div>' +
        rightHtml +
        '</div>';
    }
    return html;
  }

  function resetDirtyCaches() {
    lastExpPct = -1;
    lastLevel = -1;
    lastHpText = '';
    lastHpPct = -1;
    lastHpTier = '';
    lastKills = -1;
    lastTimerText = '';
    lastTimerUrgent = null;
    lastTimerDuel = null;
    lastStageText = '';
    lastNextEvoText = '';
    lastNextEvoIsSynergy = null;
    lastAtkBonusText = '';
    lastFpsText = '';
    lastSkillSig = '';
    lastPassiveSig = '';
    lastUltReady = null;
    lastUltText = '';
    lastUltPct = -1;
    lastUltSkinSig = '';
    lastBossVisible = null;
    lastBossName = '';
    lastBossPhase = -1;
    lastBossHpPct = -1;
    lastBossHpText = '';
    lastBannerVisible = null;
    lastBannerKey = '';
    lastEvoBannerVisible = null;
    lastEvoBannerKey = '';
    lastOnbMoveVisible = null;
    lastOnbUltVisible = null;
    lastOnbLaserVisible = null;
    lastStageBufferVisible = null;
    lastStageBufferText = '';
    lastPendingRewardSig = '';
    hudRefreshTimer = 0;
  }

  function renderTopHud(state) {
    var cfg = Game.CONFIG;
    var prog = state.progression;
    var p = state.player;
    var c = state.combat;

    // 1. 顶部通栏经验条
    var expRatio = prog.expToNext > 0 ? Math.min(1, prog.exp / prog.expToNext) : 0;
    var expPct = Math.round(expRatio * 1000) / 10;
    if (expPct !== lastExpPct) {
      lastExpPct = expPct;
      if (expFillEl) {
        expFillEl.style.width = expPct + '%';
      }
    }

    // 2. 左上角等级
    if (prog.level !== lastLevel) {
      lastLevel = prog.level;
      if (levelEl) {
        levelEl.textContent = 'Lv.' + prog.level;
      }
    }

    // 3. 左上角主角血条
    var curHp = Math.ceil(Math.max(0, p.hp));
    var maxHp = Math.ceil(Math.max(1, p.maxHp));
    var hpRatio = Math.min(1, Math.max(0, p.hp / p.maxHp));
    var hpPct = Math.round(hpRatio * 1000) / 10;
    if (hpPct !== lastHpPct) {
      lastHpPct = hpPct;
      if (hpFillEl) {
        hpFillEl.style.width = hpPct + '%';
      }
    }

    var hpCfg = cfg.PLAYER.HP_BAR;
    var hpTier = hpRatio <= hpCfg.LOW_THRESHOLD ? 'low' : (hpRatio <= hpCfg.MID_THRESHOLD ? 'mid' : 'high');
    if (hpTier !== lastHpTier) {
      lastHpTier = hpTier;
      if (hpFillEl) {
        hpFillEl.classList.toggle('is-mid', hpTier === 'mid');
        hpFillEl.classList.toggle('is-low', hpTier === 'low');
      }
    }

    var hpStr = curHp + '/' + maxHp;
    if (hpStr !== lastHpText) {
      lastHpText = hpStr;
      if (hpTextEl) {
        hpTextEl.textContent = hpStr;
      }
    }

    // 3b. 关卡徽章（含历史最高星级）与永久基础攻击加成；v2.6.1 战斗 4s 后与结算态保持折叠释放顶部视野
    var collapseSubHud = (!state.paused || state.pauseReason === 'result') && (state.elapsedTime || 0) >= 4.0;
    if (collapseSubHud !== lastSubHudCollapsed) {
      lastSubHudCollapsed = collapseSubHud;
      if (subHudEl) {
        subHudEl.classList.toggle('is-combat-collapsed', collapseSubHud);
      }
      if (bossHudEl) {
        bossHudEl.classList.toggle('is-compact-top', collapseSubHud);
      }
    }
    var stageInfo = getStageMetaInfo(state);
    var stageStarsMap = state && state.meta && state.meta.stageStars;
    var bestStageStars = stageStarsMap ? (stageStarsMap[String(stageInfo.stage)] || 0) : 0;
    var starSuffix = '';
    if (bestStageStars > 0) {
      starSuffix = ' ' + '★'.repeat(bestStageStars) + '☆'.repeat(Math.max(0, 3 - bestStageStars));
    }
    var stageStr = '第' + stageInfo.stage + '关 · ' + stageInfo.arenaName + starSuffix;
    if (stageStr !== lastStageText) {
      lastStageText = stageStr;
      if (stageBadgeEl) {
        stageBadgeEl.textContent = stageStr;
      }
    }

    var atkPct = getAtkBonusPct(state);
    var atkStr = '永久攻击 +' + atkPct + '%';
    if (atkStr !== lastAtkBonusText) {
      lastAtkBonusText = atkStr;
      if (atkBonusEl) {
        atkBonusEl.textContent = atkStr;
      }
    }

    // 3c. 局内下一进化里程碑 / 已激活羁绊徽标（零每帧 DOM 抖动，仅文本变更时写入）
    if (nextEvoBadgeEl) {
      var synTags = [];
      var synCfg = Game.CONFIG.SYNERGIES;
      if (state.synergies && synCfg) {
        if (state.synergies.stormFlame && synCfg.stormFlame) synTags.push(synCfg.stormFlame.badgeText);
        if (state.synergies.frostBlade && synCfg.frostBlade) synTags.push(synCfg.frostBlade.badgeText);
      }
      var hasSyn = synTags.length > 0;
      var evoText = '';
      if (hasSyn) {
        evoText = synTags.join(' ');
      } else {
        var curLvHud = state.progression ? state.progression.level : 1;
        var evoList = Game.CONFIG.EVOLUTION_STAGES || [];
        var eqSkinHud = getEquippedSkinSpecUi(state);
        var nextEvoHud = null;
        var nextEvoIdx = -1;
        for (var eh = 0; eh < evoList.length; eh++) {
          if (evoList[eh].level > curLvHud) {
            nextEvoHud = evoList[eh];
            nextEvoIdx = eh;
            break;
          }
        }
        var nextTierTitle = (nextEvoHud && eqSkinHud && eqSkinHud.tierNames && eqSkinHud.tierNames[nextEvoIdx])
          ? eqSkinHud.tierNames[nextEvoIdx]
          : (nextEvoHud ? nextEvoHud.name : '');
        var apexTierTitle = (eqSkinHud && eqSkinHud.tierNames && eqSkinHud.tierNames[evoList.length - 1])
          ? eqSkinHud.tierNames[evoList.length - 1]
          : '圣尊橘神';
        evoText = nextEvoHud
          ? ('距' + nextTierTitle + '差' + (nextEvoHud.level - curLvHud) + '级')
          : (apexTierTitle + '已觉醒');
      }
      if (evoText !== lastNextEvoText || hasSyn !== lastNextEvoIsSynergy) {
        lastNextEvoText = evoText;
        lastNextEvoIsSynergy = hasSyn;
        nextEvoBadgeEl.textContent = evoText;
        nextEvoBadgeEl.classList.toggle('is-synergy', hasSyn);
      }
    }

    // 4. 右上角击杀数
    if (c.killCount !== lastKills) {
      lastKills = c.killCount;
      if (killsTextEl) {
        killsTextEl.textContent = String(c.killCount);
      }
    }

    // 5. 右上角 3:00 倒计时（倒计时归零且 Boss 存活时切换醒目红字「BOSS 决战」）
    var isBossDuel = !!(state.boss && state.boss.duelMode && !state.boss.defeated);
    var remaining = Math.max(0, cfg.SPAWN.MATCH_DURATION - state.elapsedTime);
    var timerText = isBossDuel ? 'BOSS 决战' : formatCountdown(remaining);
    if (timerText !== lastTimerText) {
      lastTimerText = timerText;
      if (timerEl) {
        timerEl.textContent = timerText;
      }
    }
    var isUrgent = !isBossDuel && remaining <= cfg.HUD.TIMER_URGENT_SECONDS;
    if (isUrgent !== lastTimerUrgent || isBossDuel !== lastTimerDuel) {
      lastTimerUrgent = isUrgent;
      lastTimerDuel = isBossDuel;
      if (timerEl) {
        timerEl.classList.toggle('is-urgent', isUrgent);
        timerEl.classList.toggle('is-boss-duel', isBossDuel);
      }
    }

    // 6. v2.16 P1-7 玩家版默认隐藏 FPS，仅在设置中手动开启时显示（口径与 PerfGuard 完全统一）
    var unifiedFpsVal = (Game.Main && Game.Main.getFpsMetrics)
      ? Game.Main.getFpsMetrics().fps
      : state.debug.fps;
    var fpsText = showFps ? 'FPS ' + unifiedFpsVal : '';
    if (fpsBtnEl) {
      fpsBtnEl.classList.toggle('is-hidden', !showFps);
      fpsBtnEl.classList.toggle('is-off', !showFps);
    }
    if (fpsText !== lastFpsText) {
      lastFpsText = fpsText;
      if (fpsBtnEl && showFps) {
        fpsBtnEl.textContent = fpsText;
      }
    }

    // 7. v2.16 P1-6 低帧(<30 FPS)极速降载轻提示（非阻塞自动淡出）
    if (perfToastEl) {
      var pToastVisible = !!(state.perf && state.perf.criticalToastTimer > 0 && state.perf.criticalToastText);
      var pToastKey = pToastVisible ? state.perf.criticalToastText : '';
      if (pToastKey !== lastPerfToastKey) {
        lastPerfToastKey = pToastKey;
        perfToastEl.classList.toggle('is-hidden', !pToastVisible);
        if (pToastVisible) {
          perfToastEl.textContent = state.perf.criticalToastText;
        }
      }
    }

    // 8. v2.22 待选升级/宝箱非阻塞提示胶囊（v2.25.1 Boss 战下移至 92px，v2.25.2 顶部横幅显示时切 .has-top-banner 下移至 134px，横幅消失自动恢复）
    if (pendingRewardBtnEl) {
      var pChests = (state.chest && ((state.chest.pendingOpens || 0) + (state.chest.weaponRescuePendingOpens || 0))) || 0;
      var pLvs = (state.progression && state.progression.pendingLevelUps) || 0;
      var pTotal = pChests + pLvs;
      var showPendingBtn = !!(pTotal > 0 && !state.paused && !(state.result && state.result.finished));
      var hasBossBarPending = !!(state.boss && state.boss.active && !state.boss.defeated);
      var hasTopBannerPending = !!(
        (state.stageBufferTimer > 0 && !state.paused) ||
        (state.evolution && state.evolution.bannerTimer > 0 && state.evolution.bannerTitle) ||
        (state.boss && state.boss.bannerTimer > 0 && state.boss.bannerTitle)
      );
      var pLabel = '';
      if (showPendingBtn) {
        var lockRem = (state.uiPacing && state.uiPacing.postReviveLockTimer) || 0;
        var lvCdRem = (state.uiPacing && state.uiPacing.levelUpCooldown) || 0;
        if (lockRem > 0.1) {
          pLabel = '🎁 待选×' + pTotal + ' · 保护 ' + Math.ceil(lockRem) + 's（点此立开）';
        } else if (pChests > 0) {
          pLabel = '🎁 奇遇宝箱待开×' + pChests + '（点此立开）';
        } else if (lvCdRem > 0.1) {
          pLabel = '✨ 升级蓄力×' + pLvs + ' · ' + Math.ceil(lvCdRem) + 's（点此立选）';
        } else {
          pLabel = '✨ 强化待选×' + pTotal + '（点此立选）';
        }
      }
      var pStateTag = (hasBossBarPending ? 'B' : 'N') + (hasTopBannerPending ? 'T' : 'F');
      var pSig = showPendingBtn ? (pStateTag + ':' + pLabel) : ('H' + pStateTag);
      if (pSig !== lastPendingRewardSig) {
        lastPendingRewardSig = pSig;
        pendingRewardBtnEl.classList.toggle('has-boss-hud', hasBossBarPending);
        pendingRewardBtnEl.classList.toggle('has-top-banner', hasTopBannerPending);
        pendingRewardBtnEl.classList.toggle('is-hidden', !showPendingBtn);
        if (showPendingBtn) {
          pendingRewardBtnEl.textContent = pLabel;
        }
      }
      if (qaAccelBarEl && qaModeEnabled) {
        qaAccelBarEl.classList.toggle('is-avoid-pending', !!(showPendingBtn && hasTopBannerPending));
      }
    }
  }

  function renderBossHud(state) {
    var boss = state.boss;
    var visible = !!(boss && boss.active && !boss.defeated);

    if (visible !== lastBossVisible) {
      lastBossVisible = visible;
      if (bossHudEl) {
        bossHudEl.classList.toggle('is-hidden', !visible);
      }
      if (pendingRewardBtnEl) {
        pendingRewardBtnEl.classList.toggle('has-boss-hud', visible);
      }
    }

    if (visible) {
      var curBossName = boss.name || Game.CONFIG.BOSS.NAME;
      if (curBossName !== lastBossName) {
        lastBossName = curBossName;
        if (bossNameEl) {
          bossNameEl.textContent = curBossName;
        }
      }

      if (boss.phase !== lastBossPhase) {
        lastBossPhase = boss.phase;
        var isP2 = boss.phase >= 2;
        if (bossHudEl) {
          bossHudEl.classList.toggle('is-phase2', isP2);
        }
        if (bossPhaseBadgeEl) {
          bossPhaseBadgeEl.classList.toggle('is-hidden', !isP2);
        }
      }

      var maxHp = Math.max(1, boss.maxHp);
      var curHp = Math.max(0, Math.ceil(boss.hp));
      var ratio = Math.min(1, Math.max(0, boss.hp / maxHp));
      var pct = Math.round(ratio * 1000) / 10;
      if (pct !== lastBossHpPct) {
        lastBossHpPct = pct;
        if (bossHpFillEl) {
          bossHpFillEl.style.width = pct + '%';
        }
      }

      var hpStr = curHp + ' / ' + Math.ceil(maxHp);
      if (hpStr !== lastBossHpText) {
        lastBossHpText = hpStr;
        if (bossHpTextEl) {
          bossHpTextEl.textContent = hpStr;
        }
      }

      // P2：局内三星条件实时提示（终局血 >= 40% 且未用复活）
      if (bossStar3HintEl) {
        var noRev = !state.revive || state.revive.usedCount === 0;
        var pHpRatio = state.player && state.player.maxHp > 0 ? state.player.hp / state.player.maxHp : 0;
        var s3Min = (Game.CONFIG.RESULT_INCENTIVE && Game.CONFIG.RESULT_INCENTIVE.STAR_3_MIN_HP_RATIO) || 0.40;
        var s3Ok = noRev && pHpRatio >= s3Min;
        var s3Text = !noRev ? '★1 已复活' : (s3Ok ? '★3 达标(血≥40%)' : '★2 (★3需血≥40%)');
        if (s3Text !== lastBossStar3Text) {
          lastBossStar3Text = s3Text;
          bossStar3HintEl.textContent = s3Text;
          bossStar3HintEl.classList.toggle('is-ok', s3Ok);
        }
      }
    }

    // v2.25 P1-1：顶部横幅严格单条互斥（开局缓冲 > 进化/Boss 统一单槽，绝不叠两层）
    var stageBufOn = !!(state && state.stageBufferTimer > 0 && !state.paused);
    var evoActiveNow = !!(state && state.evolution && state.evolution.bannerTimer > 0 && state.evolution.bannerTitle);
    var hasBossBar = !!(boss && boss.active && !boss.defeated);
    var bannerVisible = !stageBufOn && !evoActiveNow && !!(boss && boss.bannerTimer > 0 && boss.bannerTitle);
    if (bossBannerEl) {
      bossBannerEl.classList.toggle('has-boss-hud', hasBossBar);
    }
    if (bannerVisible !== lastBannerVisible) {
      lastBannerVisible = bannerVisible;
      if (bossBannerEl) {
        bossBannerEl.classList.toggle('is-hidden', !bannerVisible);
      }
      if (pendingRewardBtnEl) {
        pendingRewardBtnEl.classList.toggle('has-top-banner', !!(stageBufOn || evoActiveNow || bannerVisible));
      }
    }

    if (bannerVisible) {
      var bannerKey = boss.bannerTone + '|' + boss.bannerTitle + '|' + boss.bannerSubtitle;
      if (bannerKey !== lastBannerKey) {
        lastBannerKey = bannerKey;
        if (bossBannerEl) {
          bossBannerEl.classList.toggle('is-phase2', boss.bannerTone === 'phase2');
          bossBannerEl.classList.toggle('is-warning', boss.bannerTone === 'warning');
        }
        if (bossBannerTitleEl) {
          bossBannerTitleEl.textContent = boss.bannerTitle;
        }
        if (bossBannerSubEl) {
          bossBannerSubEl.textContent = boss.bannerSubtitle;
        }
      }
    }
  }

  function renderEvolutionBanner(state) {
    var evo = state.evolution;
    var stageBufOnE = !!(state && state.stageBufferTimer > 0 && !state.paused);
    var hasBossBarE = !!(state && state.boss && state.boss.active && !state.boss.defeated);
    if (evoBannerEl) {
      evoBannerEl.classList.toggle('has-boss-hud', hasBossBarE);
    }
    var visible = !stageBufOnE && !!(evo && evo.bannerTimer > 0 && evo.bannerTitle);
    if (visible !== lastEvoBannerVisible) {
      lastEvoBannerVisible = visible;
      if (evoBannerEl) {
        evoBannerEl.classList.toggle('is-hidden', !visible);
      }
      if (pendingRewardBtnEl) {
        var bossBanOnE = !!(state && state.boss && state.boss.bannerTimer > 0 && state.boss.bannerTitle);
        pendingRewardBtnEl.classList.toggle('has-top-banner', !!(stageBufOnE || visible || bossBanOnE));
      }
    }
    if (visible) {
      var key = evo.bannerTitle + '|' + evo.bannerSubtitle;
      if (key !== lastEvoBannerKey) {
        lastEvoBannerKey = key;
        if (evoBannerTitleEl) {
          evoBannerTitleEl.textContent = evo.bannerTitle;
        }
        if (evoBannerSubEl) {
          evoBannerSubEl.textContent = evo.bannerSubtitle;
        }
      }
    }
  }

  function renderSkillBar(state) {
    if (!skillBarEl) {
      return;
    }

    var wCfg = Game.CONFIG.WEAPONS;
    var maxWeaponLv = wCfg.MAX_LEVEL;
    var order = wCfg.ORDER;
    var weapons = state.weapons;

    var sig = '';
    for (var i = 0; i < order.length; i++) {
      sig += (weapons[order[i]] || 0) + ',';
    }
    if (sig !== lastSkillSig) {
      lastSkillSig = sig;
      var html = '';
      for (var j = 0; j < order.length; j++) {
        var key = order[j];
        var lv = weapons[key] || 0;
        if (lv <= 0) {
          continue;
        }
        var spec = wCfg[key];
        var iconSvg = ICONS[key] || '';
        var isMax = lv >= maxWeaponLv;
        html +=
          '<div class="skill-slot' + (isMax ? ' is-max' : '') + '" style="border-color:' + (isMax ? '#FFD859' : spec.accentColor) + ';background:' + spec.badgeBg + '">' +
          '<div class="skill-icon" style="color:' + (isMax ? '#FFE57F' : spec.accentColor) + '">' + iconSvg + '</div>' +
          '<div class="skill-meta">' +
          '<span class="skill-name">' + spec.shortName + '</span>' +
          '<span class="skill-lv' + (isMax ? ' is-max' : '') + '">' + (isMax ? 'MAX' : 'Lv.' + lv) + '</span>' +
          '</div>' +
          '</div>';
      }
      skillBarEl.innerHTML = html;
    }

    if (passiveBarEl) {
      var pCfg = Game.CONFIG.PASSIVES;
      var pOrder = pCfg.ORDER;
      var passives = state.passives;
      var pSig = '';
      for (var m = 0; m < pOrder.length; m++) {
        pSig += (passives[pOrder[m]] || 0) + ',';
      }
      var synStates = state.synergies || {};
      pSig += '|' + (synStates.stormFlame ? '1' : '0') + (synStates.frostBlade ? '1' : '0');
      if (pSig !== lastPassiveSig) {
        lastPassiveSig = pSig;
        var pHtml = '';
        var synCfgBar = Game.CONFIG.SYNERGIES;
        if (synCfgBar && synCfgBar.ENABLED) {
          if (synStates.stormFlame && synCfgBar.stormFlame) {
            pHtml += '<span class="passive-chip is-synergy">' + synCfgBar.stormFlame.badgeText + '</span>';
          }
          if (synStates.frostBlade && synCfgBar.frostBlade) {
            pHtml += '<span class="passive-chip is-synergy">' + synCfgBar.frostBlade.badgeText + '</span>';
          }
        }
        for (var n = 0; n < pOrder.length; n++) {
          var pKey = pOrder[n];
          var pLv = passives[pKey] || 0;
          if (pLv <= 0) {
            continue;
          }
          var pSpec = pCfg[pKey];
          pHtml +=
            '<span class="passive-chip" style="border-color:' + pSpec.accentColor + '">' +
            pSpec.shortName + ' <b>Lv.' + pLv + '</b>' +
            '</span>';
        }
        passiveBarEl.innerHTML = pHtml;
      }
    }
  }

  function buildUltimateIconSvg(ultStyle) {
    if (ultStyle === 'assassin') {
      return '<svg viewBox="0 0 24 24"><path d="M15.8 3.6A8.6 8.6 0 1 0 20.4 16a6.8 6.8 0 1 1-4.6-12.4Z" fill="currentColor" opacity="0.9"/><path d="M12 6.5l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6Z" fill="#ffffff"/></svg>';
    }
    if (ultStyle === 'chef') {
      return '<svg viewBox="0 0 24 24"><path d="M7.5 8.5c0-1.6 1.2-2.6 2-3.4M12 7.5c0-1.8 1.2-2.8 2-3.8M16.5 8.5c0-1.6 1-2.4 1.8-3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.5 14.5h15a7.5 7.5 0 0 0-15 0Z" fill="currentColor" opacity="0.92"/><rect x="9.6" y="9.2" width="4.8" height="2" rx="1" fill="#ffffff"/><path d="M3.5 17.5h17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    }
    if (ultStyle === 'fortune') {
      return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="12" cy="12" r="6.2" fill="currentColor" opacity="0.28"/><rect x="9.3" y="9.3" width="5.4" height="5.4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
    }
    if (ultStyle === 'astro') {
      return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.6" fill="currentColor"/><ellipse cx="12" cy="12" rx="10.2" ry="4.2" transform="rotate(-24 12 12)" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="18.5" cy="6.2" r="1.4" fill="#ffffff"/></svg>';
    }
    if (ultStyle === 'mecha') {
      return '<svg viewBox="0 0 24 24"><polygon points="12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M13.2 6.8 8.8 12.6h3.2L10.8 17.4l4.6-6h-3.2Z" fill="currentColor"/></svg>';
    }
    if (ultStyle === 'taoist') {
      return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 2.6a4.7 4.7 0 0 1 0 9.4 4.7 4.7 0 0 0 0 9.4A9.4 9.4 0 0 1 12 2.6Z" fill="currentColor" opacity="0.9"/><circle cx="12" cy="7.3" r="1.5" fill="#0e3b36"/><circle cx="12" cy="16.7" r="1.5" fill="currentColor"/></svg>';
    }
    return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="4 3"/><circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  }

  function renderUltimateButton(state) {
    if (!ultBtnEl) {
      return;
    }

    var ultCfg = Game.CONFIG.ULTIMATE;
    var skin = getEquippedSkinSpecUi(state);
    var uStyle = (skin && skin.ultStyle) || 'default';
    var uName = (skin && skin.ultName) || ultCfg.NAME || '哈气清波';
    var heroStage = (state.evolution && state.evolution.stageIndex) || 0;
    var isLv15 = heroStage >= 3;
    var skinSig = (skin ? skin.id : 'default') + '|' + uStyle + '|' + (isLv15 ? '15' : '0');

    if (skinSig !== lastUltSkinSig) {
      lastUltSkinSig = skinSig;
      var variantMap = ultCfg.SKIN_VARIANTS || {};
      var vSpec = variantMap[uStyle] || variantMap.default || {};
      if (ultTitleEl) {
        ultTitleEl.textContent = uName;
      }
      if (ultIconEl) {
        ultIconEl.innerHTML = buildUltimateIconSvg(uStyle);
      }
      if (ultBtnEl.setAttribute) {
        ultBtnEl.setAttribute('aria-label', uName);
        ultBtnEl.setAttribute('data-ult-style', uStyle);
        ultBtnEl.setAttribute('data-skin-id', skin ? skin.id : 'default');
      }
      ultBtnEl.classList.toggle('is-lv15', isLv15);
      if (ultBtnEl.style && ultBtnEl.style.setProperty) {
        if (vSpec.btnBorder) ultBtnEl.style.setProperty('--ult-border', vSpec.btnBorder);
        if (vSpec.btnBg) ultBtnEl.style.setProperty('--ult-bg', vSpec.btnBg);
        if (vSpec.btnGlow) ultBtnEl.style.setProperty('--ult-glow', vSpec.btnGlow);
        if (vSpec.btnGlowStrong) ultBtnEl.style.setProperty('--ult-glow-strong', vSpec.btnGlowStrong);
        if (vSpec.btnText) ultBtnEl.style.setProperty('--ult-text', vSpec.btnText);
        if (vSpec.btnIcon) ultBtnEl.style.setProperty('--ult-icon', vSpec.btnIcon);
        if (vSpec.btnRing) ultBtnEl.style.setProperty('--ult-ring', vSpec.btnRing);
        if (vSpec.cdStroke) ultBtnEl.style.setProperty('--ult-cd-stroke', vSpec.cdStroke);
      }
      if (onboardingUltEl) {
        var onbUltSpan = onboardingUltEl.querySelector ? onboardingUltEl.querySelector('span') : null;
        var tipText = '点此释放「' + uName + '」· 范围清怪击退 + 1.85 秒无敌！';
        if (onbUltSpan) {
          onbUltSpan.textContent = tipText;
        } else {
          onboardingUltEl.textContent = tipText;
        }
      }
    }

    var cd = state.ultimate.cooldownTimer;
    var isReady = cd <= 0;

    if (isReady !== lastUltReady) {
      lastUltReady = isReady;
      if (isReady) {
        ultBtnEl.classList.add('is-ready');
        ultBtnEl.classList.remove('is-cooldown');
      } else {
        ultBtnEl.classList.remove('is-ready');
        ultBtnEl.classList.add('is-cooldown');
      }
    }

    var ratio = isReady ? 0 : Math.min(1, cd / ultCfg.COOLDOWN);
    var pct = Math.round(ratio * 1000) / 10;
    if (pct !== lastUltPct) {
      lastUltPct = pct;
      if (ultMaskEl) {
        ultMaskEl.style.height = pct + '%';
      }
      if (ultCdRingFgEl) {
        // 环形冷却进度圈：随着冷却流逝顺时针逐步充满，就绪前完整可视化
        var progress = 1 - ratio;
        var dashOffset = ULT_RING_CIRCUMFERENCE * (1 - progress);
        ultCdRingFgEl.style.strokeDashoffset = dashOffset.toFixed(2);
      }
    }

    var cdText = '';
    if (!isReady) {
      cdText = cd >= 3 ? String(Math.ceil(cd)) : cd.toFixed(1);
    }
    if (cdText !== lastUltText) {
      lastUltText = cdText;
      if (ultCdTextEl) {
        ultCdTextEl.textContent = cdText;
      }
    }

    if (ultHintEl) {
      ultHintEl.style.opacity = isReady ? '1' : '0';
    }
  }

  function renderStageBuffer(state) {
    if (!stageBufferBannerEl) {
      return;
    }
    var show = !!(state && state.stageBufferTimer > 0 && !state.paused);
    if (show !== lastStageBufferVisible) {
      lastStageBufferVisible = show;
      stageBufferBannerEl.classList.toggle('is-hidden', !show);
    }
    if (show) {
      var stageInfo = getStageMetaInfo(state);
      var txt = '第 ' + stageInfo.stage + ' 关 · ' + stageInfo.arenaName + ' · 准备迎战！';
      if (txt !== lastStageBufferText) {
        lastStageBufferText = txt;
        stageBufferBannerEl.textContent = txt;
      }
    }
  }

  function renderOnboarding(state) {
    var onb = state && state.onboarding;
    var ult = state && state.ultimate;
    var isPaused = !!(state && state.paused);

    var showMove = !!(onb && onb.moveTipActive && !isPaused);
    if (showMove !== lastOnbMoveVisible) {
      lastOnbMoveVisible = showMove;
      if (onboardingMoveEl) {
        onboardingMoveEl.classList.toggle('is-hidden', !showMove);
      }
    }

    var isCastingLaser = !!(ult && (ult.phase === 'charge' || ult.phase === 'beam'));
    var ultReady = !!(ult && ult.cooldownTimer <= 0 && ult.phase === 'idle');
    var showUltBubble = !!(onb && !onb.ultDone && !onb.moveTipActive && ultReady && !isPaused && !isCastingLaser);
    if (showUltBubble !== lastOnbUltVisible) {
      lastOnbUltVisible = showUltBubble;
      if (onboardingUltEl) {
        onboardingUltEl.classList.toggle('is-hidden', !showUltBubble);
      }
    }

    var showLaserHint = !!(onb && onb.laserHintActive && isCastingLaser && !isPaused);
    if (showLaserHint !== lastOnbLaserVisible) {
      lastOnbLaserVisible = showLaserHint;
      if (onboardingLaserEl) {
        onboardingLaserEl.classList.toggle('is-hidden', !showLaserHint);
      }
    }
  }

  function clearUpgradeInputGuard() {
    if (upgradeInputGuardTimerId) {
      window.clearTimeout(upgradeInputGuardTimerId);
      upgradeInputGuardTimerId = 0;
    }
    upgradeInputGuardUntil = 0;
    if (upgradeModalEl) {
      upgradeModalEl.classList.remove('is-input-guard');
    }
  }

  function selectUpgradeByIndex(index) {
    if (upgradeInputGuardUntil > 0 && performance.now() < upgradeInputGuardUntil) {
      return;
    }
    if (!activeChoices || index < 0 || index >= activeChoices.length) {
      return;
    }
    var chosen = activeChoices[index];
    activeChoices = null;
    clearUpgradeInputGuard();
    if (onSelectUpgradeCb) {
      onSelectUpgradeCb(chosen);
    }
  }

  function getEquippedSkinSpecUi(st) {
    var skins = (Game.CONFIG && Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
    var skinId = (st && st.meta && st.meta.equippedSkin) || 'default';
    var fallback = skins[0] || {
      id: 'default',
      name: '经典橘猫',
      isDefault: true,
      previewPath: 'assets/sprites/cat_lv1.png',
      auraGlow: 'rgba(255, 206, 86, 0.34)',
      auraColor: '#FFCE45',
      orbitStyle: 'default'
    };
    for (var i = 0; i < skins.length; i++) {
      if (skins[i] && skins[i].id === skinId) return skins[i];
    }
    return fallback;
  }

  function buildOrbitWeaponSvg(orbitStyle, idx) {
    if (orbitStyle === 'kunai') {
      return '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M24 14 13 8 9 14l4 6 11-6Z" fill="#321820" stroke="#ff465a" stroke-width="2"/><path d="M21 14 13 11l-1 3 1 3 8-3Z" fill="#ffd4da"/><path d="M9 14H5" stroke="#e63946" stroke-width="2.4"/><circle cx="3.5" cy="14" r="2.2" fill="none" stroke="#ffc0c8" stroke-width="1.6"/></svg>';
    }
    if (orbitStyle === 'chef') {
      return (idx & 1) === 0
        ? '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="10" y="7" width="14" height="12" rx="1.5" fill="#e8f1fb" stroke="#253140" stroke-width="1.8"/><circle cx="20" cy="10" r="1.4" fill="#253140"/><rect x="3" y="9" width="7" height="3.6" rx="1" fill="#c67b3e" stroke="#4a260d" stroke-width="1.3"/></svg>'
        : '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 14h8" stroke="#c67b3e" stroke-width="3.2" stroke-linecap="round"/><circle cx="17" cy="14" r="7.5" fill="#3b4352" stroke="#e2edf8" stroke-width="1.8"/><circle cx="17.5" cy="14" r="3.8" fill="#fffdf5"/><circle cx="18" cy="14" r="2" fill="#ffb82e"/></svg>';
    }
    if (orbitStyle === 'fortune') {
      return (idx & 1) === 0
        ? '<svg viewBox="0 0 28 28" aria-hidden="true"><ellipse cx="14" cy="11.5" rx="5.5" ry="4" fill="#ffe066" stroke="#6e3204" stroke-width="1.6"/><path d="M4 12.5c3 6.5 17 6.5 20 0l-3 7.5H7l-3-7.5Z" fill="#ffd23f" stroke="#6e3204" stroke-width="1.8" stroke-linejoin="round"/></svg>'
        : '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="8.5" fill="#ffd447" stroke="#6e3204" stroke-width="1.8"/><rect x="11.2" y="11.2" width="5.6" height="5.6" fill="#6e3204"/></svg>';
    }
    if (orbitStyle === 'astro') {
      return (idx & 1) === 0
        ? '<svg viewBox="0 0 28 28" aria-hidden="true"><rect x="11" y="3" width="6" height="22" rx="1" fill="#2b7de9" stroke="#d8f4ff" stroke-width="1.3"/><rect x="9" y="10" width="10" height="8" rx="1.6" fill="#f2f8ff" stroke="#1e3a5f" stroke-width="1.6"/><path d="M19 14h5" stroke="#8ce8ff" stroke-width="2"/><circle cx="24.5" cy="14" r="1.8" fill="#7bf5ff"/></svg>'
        : '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="6.2" fill="#4cc9f0" stroke="#17294d" stroke-width="1.7"/><ellipse cx="14" cy="14" rx="11.2" ry="4" transform="rotate(-18 14 14)" fill="none" stroke="#ffe48f" stroke-width="2"/></svg>';
    }
    if (orbitStyle === 'mecha') {
      return '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 10l7 1.5v5L3 18l2-4-2-4Z" fill="#9aa9be" stroke="#132638" stroke-width="1.5"/><path d="M26 14 13 9.5l-3 2v5l3 2L26 14Z" fill="#3df5ff" stroke="#0d4659" stroke-width="1.6"/><path d="M23 14 13 12v4l10-2Z" fill="#ffffff"/></svg>';
    }
    if (orbitStyle === 'taoist') {
      return '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M25 14 13 10.5l-3 1.5v4l3 1.5L25 14Z" fill="#7bf2d6" stroke="#0e4239" stroke-width="1.6"/><path d="M22 14 13 12.6v2.8L22 14Z" fill="#ffffff"/><path d="M10 9.5v9M10 14H4" stroke="#ffd970" stroke-width="2.2" stroke-linecap="round"/></svg>';
    }
    return '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M25 14 13 10l-3 2v4l3 2 12-4Z" fill="#63e0ff" stroke="#0d3559" stroke-width="1.6"/><path d="M22 14 13 12.4v3.2L22 14Z" fill="#ffffff"/><path d="M10 9v10M10 14H4" stroke="#ffd452" stroke-width="2.2" stroke-linecap="round"/></svg>';
  }

  function syncLobbySkinPedestal(st) {
    var skin = getEquippedSkinSpecUi(st);
    if (lobbyCatSpriteEl && skin.previewPath) {
      if (lobbyCatSpriteEl.style) {
        lobbyCatSpriteEl.style.backgroundImage = 'url("' + skin.previewPath + '")';
      }
      if (lobbyCatSpriteEl.setAttribute) {
        lobbyCatSpriteEl.setAttribute('data-skin-id', skin.id);
      }
    }
    if (lobbyCatAuraEl && skin.auraGlow && lobbyCatAuraEl.style) {
      lobbyCatAuraEl.style.background =
        'radial-gradient(circle, ' + skin.auraGlow + ' 0%, rgba(255, 255, 255, 0.08) 54%, rgba(0, 0, 0, 0) 74%)';
    }
    if (lobbyOrbitPreviewEl) {
      var orbStyle = skin.orbitStyle || 'default';
      var wpnPath = skin.weaponSheetPath || '';
      var cacheKey = orbStyle + '|' + wpnPath;
      var prevStyle = lobbyOrbitPreviewEl._orbitCacheKey;
      if (prevStyle !== cacheKey) {
        lobbyOrbitPreviewEl._orbitCacheKey = cacheKey;
        if (lobbyOrbitPreviewEl.setAttribute) {
          lobbyOrbitPreviewEl.setAttribute('data-orbit-style', orbStyle);
        }
        if (wpnPath) {
          var wpnNodeHtml = '<span class="lobby-orbit-wpn-sprite" style="background-image:url(\'' + wpnPath + '\')"></span>';
          lobbyOrbitPreviewEl.innerHTML =
            '<span class="lobby-orbit-node is-node-a">' + wpnNodeHtml + '</span>' +
            '<span class="lobby-orbit-node is-node-b">' + wpnNodeHtml + '</span>';
        } else {
          lobbyOrbitPreviewEl.innerHTML =
            '<span class="lobby-orbit-node is-node-a">' + buildOrbitWeaponSvg(orbStyle, 0) + '</span>' +
            '<span class="lobby-orbit-node is-node-b">' + buildOrbitWeaponSvg(orbStyle, 1) + '</span>';
        }
      }
    }
  }

  Game.UI = {
    init: function (state, callbacks) {
      var cbs = callbacks || {};
      onSelectUpgradeCb = cbs.onSelectUpgrade || null;
      onChestRerollCb = cbs.onChestReroll || null;
      onClaimBlessingCb = cbs.onClaimBlessing || null;
      onClaimDailyCheckInCb = cbs.onClaimDailyCheckIn || null;
      onClaimDailyQuestCb = cbs.onClaimDailyQuest || null;
      onBuyShopSkillCb = cbs.onBuyShopSkill || null;
      onBuyShopItemCb = cbs.onBuyShopItem || null;
      onBuyShopSkinCb = cbs.onBuyShopSkin || null;
      onEquipShopSkinCb = cbs.onEquipShopSkin || null;
      onReadyStartCb = cbs.onReadyStart || null;
      onReadySwitchStageCb = cbs.onReadySwitchStage || null;
      onReadySelectStageCb = cbs.onReadySelectStage || null;
      onReturnToLobbyCb = cbs.onReturnToLobby || null;
      onUpdateSettingsCb = cbs.onUpdateSettings || null;
      lastUiStateRef = state;
      showFps = state && state.settings ? state.settings.showFps === true : !!(Game.CONFIG.HUD && Game.CONFIG.HUD.DEFAULT_SHOW_FPS);
      if (state && state.settings && state.settings.muted && Game.Audio && !Game.Audio.isMuted()) {
        Game.Audio.toggleMuted();
      }

      expFillEl = document.getElementById('exp-bar-fill');
      levelEl = document.getElementById('hud-level');
      hpFillEl = document.getElementById('hud-hp-fill');
      hpTextEl = document.getElementById('hud-hp-text');
      killsTextEl = document.getElementById('hud-kills-text');
      timerEl = document.getElementById('hud-timer');
      fpsBtnEl = document.getElementById('btn-fps-toggle');
      muteBtnEl = document.getElementById('btn-mute');
      hudFullscreenBtnEl = document.getElementById('btn-hud-fullscreen');
      pauseBtnEl = document.getElementById('btn-pause');
      stageBadgeEl = document.getElementById('hud-stage');
      subHudEl = document.getElementById('sub-hud');
      nextEvoBadgeEl = document.getElementById('hud-next-evo');
      atkBonusEl = document.getElementById('hud-atk-bonus');

      bossHudEl = document.getElementById('boss-hud');
      bossNameEl = document.getElementById('boss-name');
      bossPhaseBadgeEl = document.getElementById('boss-phase-badge');
      bossStar3HintEl = document.getElementById('boss-star3-hint');
      bossHpTextEl = document.getElementById('boss-hp-text');
      bossHpFillEl = document.getElementById('boss-hp-fill');
      bossBannerEl = document.getElementById('boss-banner');
      bossBannerTitleEl = document.getElementById('boss-banner-title');
      bossBannerSubEl = document.getElementById('boss-banner-sub');

      evoBannerEl = document.getElementById('evolution-banner');
      evoBannerTitleEl = document.getElementById('evo-banner-title');
      evoBannerSubEl = document.getElementById('evo-banner-sub');

      onboardingMoveEl = document.getElementById('onboarding-move-tip');
      onboardingUltEl = document.getElementById('onboarding-ult-bubble');
      onboardingLaserEl = document.getElementById('onboarding-laser-hint');
      stageBufferBannerEl = document.getElementById('stage-buffer-banner');
      perfToastEl = document.getElementById('perf-toast');
      pendingRewardBtnEl = document.getElementById('hud-pending-reward-btn');
      var onbCfg = Game.CONFIG.ONBOARDING;
      if (onbCfg) {
        if (onboardingMoveEl && onbCfg.MOVE_TIP_TEXT) {
          var moveTextEl = onboardingMoveEl.querySelector('.onboarding-move-text');
          if (moveTextEl) {
            moveTextEl.textContent = onbCfg.MOVE_TIP_TEXT;
          }
        }
        if (onboardingUltEl && onbCfg.ULT_READY_TIP_TEXT) {
          var ultSpan = onboardingUltEl.querySelector('span');
          if (ultSpan) {
            ultSpan.textContent = onbCfg.ULT_READY_TIP_TEXT;
          } else {
            onboardingUltEl.textContent = onbCfg.ULT_READY_TIP_TEXT;
          }
        }
        if (onboardingLaserEl && onbCfg.LASER_SWEEP_TIP_TEXT) {
          onboardingLaserEl.textContent = onbCfg.LASER_SWEEP_TIP_TEXT;
        }
      }

      readyModalEl = document.getElementById('ready-modal');
      readyPrevBtnEl = document.getElementById('btn-ready-prev');
      readyNextBtnEl = document.getElementById('btn-ready-next');
      readyStageNameEl = document.getElementById('ready-stage-name');
      readyStageStarsEl = document.getElementById('ready-stage-stars');
      readyAtkBonusEl = document.getElementById('ready-atk-bonus');
      readyStarPerkEl = document.getElementById('ready-star-perk');
      readyStarPerkFillEl = document.getElementById('ready-star-perk-fill');
      readyStarPerkTextEl = document.getElementById('ready-star-perk-text');
      readyCheckInBtnEl = document.getElementById('btn-ready-checkin');
      readyRecordsBtnEl = document.getElementById('btn-ready-records');
      readyQuestsWrapEl = document.getElementById('ready-quests-wrap');
      readyFullscreenBtnEl = document.getElementById('btn-ready-fullscreen');
      readyBlessingBadgeEl = document.getElementById('ready-blessing-badge');
      readyStartBtnEl = document.getElementById('btn-ready-start');
      lobbyHeroFormTagEl = document.getElementById('lobby-hero-form-tag');
      lobbyCatAuraEl = document.getElementById('lobby-cat-aura');
      lobbyCatSpriteEl = document.getElementById('lobby-cat-sprite');
      lobbyOrbitPreviewEl = document.getElementById('lobby-orbit-preview');
      lobbyStageThumbEl = document.getElementById('lobby-stage-thumb');
      lobbyStageBossEl = document.getElementById('lobby-stage-boss');
      lobbyStageTraitsEl = document.getElementById('lobby-stage-traits');
      lobbyStageProgressEl = document.getElementById('lobby-stage-progress');
      lobbyCheckInDotEl = document.getElementById('lobby-checkin-dot');
      lobbyCheckInLabelEl = document.getElementById('lobby-checkin-label');
      lobbyCheckInSubEl = document.getElementById('lobby-checkin-sub');
      lobbyRecordsSubEl = document.getElementById('lobby-records-sub');
      lobbyQuestsDotEl = document.getElementById('lobby-quests-dot');
      lobbyQuestsSubEl = document.getElementById('lobby-quests-sub');
      openStageSelectBtnEl = document.getElementById('btn-open-stage-select');
      openShopBtnEl = document.getElementById('btn-open-shop');
      lobbyShopDotEl = document.getElementById('lobby-shop-dot');
      lobbyShopSubEl = document.getElementById('lobby-shop-sub');
      openQuestsBtnEl = document.getElementById('btn-open-quests');
      openSettingsBtnEl = document.getElementById('btn-open-settings');
      lobbyVersionTagEl = document.getElementById('lobby-version-tag');
      lobbySubtitleEl = document.getElementById('lobby-subtitle');
      onboardingMoveTextEl = document.getElementById('onboarding-move-text');
      settingsVersionTagEl = document.getElementById('settings-version-tag');
      var fullVerStr = (Game.CONFIG && Game.CONFIG.FULL_VERSION) || ('v' + (Game.VERSION || '2.24'));
      var shortVerStr = (Game.CONFIG && Game.CONFIG.VERSION) || Game.VERSION || '2.24';
      var frameNodeInit = document.getElementById('game-frame');
      if (frameNodeInit && frameNodeInit.setAttribute) {
        frameNodeInit.setAttribute('data-version', shortVerStr);
        frameNodeInit.setAttribute('data-full-version', fullVerStr);
      }
      if (lobbyVersionTagEl) lobbyVersionTagEl.textContent = fullVerStr;
      if (settingsVersionTagEl) settingsVersionTagEl.textContent = fullVerStr + ' · 本地保存';
      if (lobbySubtitleEl && Game.CONFIG && Game.CONFIG.UI_COPY && Game.CONFIG.UI_COPY.LOBBY_SUBTITLE) {
        lobbySubtitleEl.textContent = Game.CONFIG.UI_COPY.LOBBY_SUBTITLE;
      }

      // v2.16 P1-1：按浏览器地址栏/底栏高度（visualViewport）动态重排 HUD 与安全区偏移
      function syncViewportSafeInsets() {
        var frameNode = document.getElementById('game-frame');
        if (!frameNode || !frameNode.style || typeof frameNode.style.setProperty !== 'function') return;
        var vv = window.visualViewport;
        var topGap = 0;
        var botGap = 0;
        if (vv && vv.height > 0) {
          topGap = Math.max(0, Math.round(vv.offsetTop || 0));
          botGap = Math.max(0, Math.round((window.innerHeight || vv.height) - vv.height - (vv.offsetTop || 0)));
          if (botGap > 96) botGap = 0; // 忽略虚拟键盘高度，仅补偿浏览器底栏/手势区
        }
        frameNode.style.setProperty('--vv-top-offset', topGap + 'px');
        frameNode.style.setProperty('--vv-bottom-offset', botGap + 'px');
      }
      if (Game.CONFIG && Game.CONFIG.DISPLAY && Game.CONFIG.DISPLAY.SYNC_VISUAL_VIEWPORT !== false) {
        syncViewportSafeInsets();
        if (window.visualViewport && window.visualViewport.addEventListener) {
          window.visualViewport.addEventListener('resize', syncViewportSafeInsets);
          window.visualViewport.addEventListener('scroll', syncViewportSafeInsets);
        }
        window.addEventListener('resize', syncViewportSafeInsets);
        window.addEventListener('orientationchange', syncViewportSafeInsets);
      }

      shopModalEl = document.getElementById('shop-modal');
      shopScrollBodyEl = document.getElementById('shop-scroll-body');
      shopGoldBalanceEl = document.getElementById('shop-gold-balance');
      shopTabSkillsEl = document.getElementById('shop-tab-skills');
      shopTabSkinsEl = document.getElementById('shop-tab-skins');
      shopPaneSkillsEl = document.getElementById('shop-pane-skills');
      shopPaneSkinsEl = document.getElementById('shop-pane-skins');
      shopSkillsListEl = document.getElementById('shop-skills-list');
      shopItemsListEl = document.getElementById('shop-items-list');
      shopSkillsSkinTeaserEl = document.getElementById('shop-skills-skin-teaser');
      shopSkinShowcaseEl = document.getElementById('shop-skin-showcase');
      shopSkinsListEl = document.getElementById('shop-skins-list');
      shopFeedbackEl = document.getElementById('shop-feedback');
      shopCloseBtnEl = document.getElementById('btn-shop-close');
      skinZoomModalEl = document.getElementById('skin-zoom-modal');
      skinZoomTitleEl = document.getElementById('skin-zoom-title');
      skinZoomBodyEl = document.getElementById('skin-zoom-body');
      skinZoomCloseBtnEl = document.getElementById('btn-skin-zoom-close');

      stageSelectModalEl = document.getElementById('stage-select-modal');
      stageSelectProgressEl = document.getElementById('stage-select-progress');
      stageSelectGridEl = document.getElementById('stage-select-grid');
      stageSelectCloseBtnEl = document.getElementById('btn-stage-select-close');

      questsModalEl = document.getElementById('quests-modal');
      questsCloseBtnEl = document.getElementById('btn-quests-close');

      settingsModalEl = document.getElementById('settings-modal');
      setAudioBtnEl = document.getElementById('btn-set-audio');
      setBgmBtnEl = document.getElementById('btn-set-bgm');
      setFpsBtnEl = document.getElementById('btn-set-fps');
      setShakeBtnEl = document.getElementById('btn-set-shake');
      setPerfBtnEl = document.getElementById('btn-set-perf');
      setFullscreenBtnEl = document.getElementById('btn-set-fullscreen');
      settingsCloseBtnEl = document.getElementById('btn-settings-close');

      pauseLobbyBtnEl = document.getElementById('btn-pause-lobby');
      pauseFullscreenBtnEl = document.getElementById('btn-pause-fullscreen');
      resultLobbyBtnEl = document.getElementById('btn-result-lobby');

      recordsModalEl = document.getElementById('records-modal');
      recordsTotalStarsEl = document.getElementById('records-total-stars');
      recordsMilestonesEl = document.getElementById('records-milestones');
      recordsCodexBarEl = document.getElementById('records-codex-bar');
      recordsSynergiesEl = document.getElementById('records-synergies-list');
      recordsStarsGridEl = document.getElementById('records-stars-grid');
      recordsBoardListEl = document.getElementById('records-board-list');
      recordsCloseBtnEl = document.getElementById('btn-records-close');

      posterModalEl = document.getElementById('poster-modal');
      posterPreviewCanvasEl = document.getElementById('poster-preview-canvas');
      posterTipEl = document.getElementById('poster-tip');
      posterDownloadBtnEl = document.getElementById('btn-poster-download');
      posterCloseBtnEl = document.getElementById('btn-poster-close');
      resultShareBtnEl = document.getElementById('btn-result-share');

      // 仅在 URL 显式携带 ?qa=1 测试参数时展示本地测试加速条（正常玩家版默认完全隐藏，大厅页同样自动避让）
      qaAccelBarEl = document.getElementById('qa-accel-bar');
      qaModeEnabled = !!(qaAccelBarEl && window.location && typeof window.location.search === 'string' && window.location.search.indexOf('qa=1') !== -1);
      if (qaModeEnabled) {
        qaAccelBarEl.addEventListener('pointerdown', stopPointerPropagation);
        qaAccelBarEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var targetBtn = e.target;
          while (targetBtn && targetBtn !== qaAccelBarEl) {
            if (targetBtn.getAttribute) {
              var qaAct = targetBtn.getAttribute('data-qa-act');
              if (qaAct && Game.Main && Game.Main.runQaAction) {
                var qaRes = Game.Main.runQaAction(qaAct);
                syncLobbySkinPedestal(lastUiStateRef || state);
                if (shopModalEl && !shopModalEl.classList.contains('is-hidden')) {
                  renderShopModal(lastUiStateRef || state, qaRes && qaRes.msg ? qaRes.msg : '');
                }
                return;
              }
            }
            targetBtn = targetBtn.parentNode;
          }
        });
      }

      skillBarEl = document.getElementById('skill-bar');
      passiveBarEl = document.getElementById('passive-bar');
      ultBtnEl = document.getElementById('btn-ultimate');
      ultIconEl = document.getElementById('ult-icon');
      ultTitleEl = document.getElementById('ult-title');
      ultMaskEl = document.getElementById('ult-cd-mask');
      ultCdRingFgEl = document.getElementById('ult-cd-ring-fg');
      ultCdTextEl = document.getElementById('ult-cd-text');
      ultHintEl = document.getElementById('ult-key-hint');

      upgradeModalEl = document.getElementById('upgrade-modal');
      upgradeQueueBadgeEl = document.getElementById('upgrade-queue-badge');
      upgradeKickerEl = document.getElementById('upgrade-kicker');
      upgradeTitleEl = document.getElementById('upgrade-title');
      upgradeSynergyBarEl = document.getElementById('upgrade-synergy-bar');
      upgradeCardsEl = document.getElementById('upgrade-cards');
      chestRerollBtnEl = document.getElementById('btn-chest-reroll');

      pauseModalEl = document.getElementById('pause-modal');
      pauseSummaryEl = document.getElementById('pause-summary');
      pauseAtkEl = document.getElementById('pause-atk-bonus');
      pauseSynergyWrapEl = document.getElementById('pause-synergy-wrap');
      resumeBtnEl = document.getElementById('btn-resume');

      reviveModalEl = document.getElementById('revive-modal');
      reviveDescEl = document.getElementById('revive-desc');
      reviveBtnEl = document.getElementById('btn-revive-ad');
      reviveSkipBtnEl = document.getElementById('btn-revive-skip');

      resultModalEl = document.getElementById('result-modal');
      resultBadgeEl = document.getElementById('result-badge');
      resultStarsWrapEl = document.getElementById('result-stars-wrap');
      resultStarsRowEl = document.getElementById('result-stars-row');
      resultStarHintEl = document.getElementById('result-star-hint');
      resultTitleEl = document.getElementById('result-title');
      resultSubtitleEl = document.getElementById('result-subtitle');
      resultRewardEl = document.getElementById('result-reward-banner');
      resultAtkEl = document.getElementById('result-atk-line');
      resultTimeEl = document.getElementById('result-time');
      resultKillsEl = document.getElementById('result-kills');
      resultLevelEl = document.getElementById('result-level');
      resultWeaponsWrapEl = document.getElementById('result-weapons-wrap');
      resultCodexBadgeEl = document.getElementById('result-codex-badge');
      resultProgressHintEl = document.getElementById('result-progress-hint');
      resultAdviceTipEl = document.getElementById('result-advice-tip');
      resultNextUnlockEl = document.getElementById('result-next-unlock');
      resultQuestsWrapEl = document.getElementById('result-quests-wrap');
      resultDoubleBtnEl = document.getElementById('btn-result-double');
      resultBlessingBtnEl = document.getElementById('btn-result-blessing');
      resultBlessingStatusEl = document.getElementById('result-blessing-status');
      nextStageBtnEl = document.getElementById('btn-next-stage');
      restartBtnEl = document.getElementById('btn-restart');

      // v2.13 全局捕获阶段 + 选区清空：彻底根治移动端/桌面端长按或滑动弹窗子元素弹出复制/全选/上下文菜单
      function preventSystemLongPressMenu(e) {
        preventLongPressAndSelect(e);
      }
      document.addEventListener('contextmenu', preventSystemLongPressMenu, { passive: false, capture: true });
      document.addEventListener('selectstart', preventSystemLongPressMenu, { passive: false, capture: true });
      document.addEventListener('dragstart', preventSystemLongPressMenu, { passive: false, capture: true });
      document.addEventListener('copy', preventSystemLongPressMenu, { passive: false, capture: true });
      document.addEventListener('selectionchange', clearActiveSelection);
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('contextmenu', preventSystemLongPressMenu, { passive: false, capture: true });
        window.addEventListener('selectstart', preventSystemLongPressMenu, { passive: false, capture: true });
      }

      // 所有 HUD 展示块、按钮区与弹窗遮罩一律阻止冒泡，绝不穿透触发画布摇杆
      blockHudPassthrough(document.getElementById('exp-bar-wrap'), true);
      blockHudPassthrough(document.getElementById('hud-left'), true);
      blockHudPassthrough(document.getElementById('hud-right'), false);
      blockHudPassthrough(document.getElementById('sub-hud'), true);
      blockHudPassthrough(bossHudEl, true);
      blockHudPassthrough(skillBarEl, true);
      blockHudPassthrough(passiveBarEl, true);
      blockHudPassthrough(readyModalEl, false);
      blockHudPassthrough(upgradeModalEl, false);
      blockHudPassthrough(pauseModalEl, false);
      blockHudPassthrough(reviveModalEl, false);
      blockHudPassthrough(resultModalEl, false);
      blockHudPassthrough(recordsModalEl, false);
      blockHudPassthrough(posterModalEl, false);
      blockHudPassthrough(stageSelectModalEl, false);
      blockHudPassthrough(shopModalEl, false);
      blockHudPassthrough(skinZoomModalEl, false);
      blockHudPassthrough(questsModalEl, false);
      blockHudPassthrough(settingsModalEl, false);

      function getTodayKeyLocal() {
        var d = new Date();
        var m = d.getMonth() + 1;
        var day = d.getDate();
        return d.getFullYear() + '-' + (m < 10 ? '0' + m : String(m)) + '-' + (day < 10 ? '0' + day : String(day));
      }

      function computeTotalStars(metaObj) {
        var map = (metaObj && metaObj.stageStars) || {};
        var total = 0;
        var stages = Game.CONFIG.STAGES || [];
        for (var i = 1; i <= stages.length; i++) {
          total += Math.max(0, Math.min(3, map[String(i)] || 0));
        }
        return total;
      }

      function openRecordsModal(st) {
        if (!recordsModalEl) return;
        var meta = (st && st.meta) || {};
        var stages = Game.CONFIG.STAGES || [];
        var starsMap = meta.stageStars || {};
        var totalStars = computeTotalStars(meta);
        var maxStars = stages.length * 3;
        if (recordsTotalStarsEl) {
          recordsTotalStarsEl.textContent = '总星级 ★ ' + totalStars + ' / ' + maxStars;
        }
        if (recordsMilestonesEl) {
          var msList = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.STAR_MILESTONES) || [];
          var msHtml = '';
          for (var mi = 0; mi < msList.length; mi++) {
            var ms = msList[mi];
            var unl = totalStars >= ms.stars;
            msHtml +=
              '<div class="milestone-chip' + (unl ? ' is-unlocked' : '') + '">' +
              '★' + ms.stars + ' ' + ms.title + '（' + ms.desc + '）' +
              '</div>';
          }
          recordsMilestonesEl.innerHTML = msHtml;
        }
        if (recordsCodexBarEl && Game.Main && Game.Main.getRetentionSummary) {
          var rSum = Game.Main.getRetentionSummary();
          var cx = rSum.codex;
          recordsCodexBarEl.textContent =
            '收藏图鉴：形态 ' + cx.forms + '/' + cx.formsTotal +
            ' · 觉醒武器 ' + cx.maxWeapons + '/' + cx.maxWeaponsTotal +
            ' · 关底 Boss ' + cx.bosses + '/' + cx.bossesTotal;
        }
        // v2.25 P1-3：图鉴明示全 4 条武器共鸣配方及距共鸣具体差哪张卡
        if (recordsSynergiesEl) {
          var synCfgR = Game.CONFIG.SYNERGIES || {};
          var wCfgR = Game.CONFIG.WEAPONS || {};
          var wStateR = (st && st.weapons) || {};
          var synStateR = (st && st.synergies) || {};
          var unlockedShopR = Array.isArray(meta.unlockedSkills) ? meta.unlockedSkills : [];
          var synOrderR = synCfgR.ORDER || [];
          var synHtmlR = '';
          for (var sri = 0; sri < synOrderR.length; sri++) {
            var srk = synOrderR[sri];
            var srSpec = synCfgR[srk];
            if (!srSpec || !srSpec.weapons || srSpec.weapons.length < 2) continue;
            var rwA = srSpec.weapons[0];
            var rwB = srSpec.weapons[1];
            var rSpecA = wCfgR[rwA] || {};
            var rSpecB = wCfgR[rwB] || {};
            var rNameA = rSpecA.name || rwA;
            var rNameB = rSpecB.name || rwB;
            var rLvA = wStateR[rwA] || 0;
            var rLvB = wStateR[rwB] || 0;
            var rReq = srSpec.minLevel || 3;
            var rAct = !!synStateR[srk];
            var rShopLocked = [];
            if (rSpecA.isShopSkill && unlockedShopR.indexOf(rwA) === -1) rShopLocked.push(rNameA);
            if (rSpecB.isShopSkill && unlockedShopR.indexOf(rwB) === -1) rShopLocked.push(rNameB);
            var rStatus = '';
            if (rAct) {
              rStatus = '⚡ 本局已激活';
            } else if (rShopLocked.length > 0) {
              rStatus = '差商城解锁：【' + rShopLocked.join('】【') + '】';
            } else {
              var missR = [];
              if (rLvA < rReq) missR.push('【' + rNameA + '】' + (rLvA === 0 ? '未获取' : (rLvA + '/' + rReq)));
              if (rLvB < rReq) missR.push('【' + rNameB + '】' + (rLvB === 0 ? '未获取' : (rLvB + '/' + rReq)));
              rStatus = missR.length > 0 ? ('距成型差：' + missR.join(' + ')) : '已达标（局内自动激活）';
            }
            synHtmlR +=
              '<div class="codex-syn-card' + (rAct ? ' is-active' : '') + '" style="border-color:' + (srSpec.accentColor || '#ffd859') + '">' +
                '<div class="codex-syn-top">' +
                  '<strong class="codex-syn-name">' + (srSpec.badgeText || srSpec.name) + '</strong>' +
                  '<span class="codex-syn-recipe">' + rNameA + ' + ' + rNameB + '</span>' +
                '</div>' +
                '<div class="codex-syn-status">' + rStatus + '</div>' +
                '<div class="codex-syn-desc">' + (srSpec.desc || '') + '</div>' +
              '</div>';
          }
          recordsSynergiesEl.innerHTML = synHtmlR;
        }
        if (recordsStarsGridEl) {
          var gHtml = '';
          var maxUnl = Math.max(1, meta.maxUnlockedStage || 1);
          for (var si = 0; si < stages.length; si++) {
            var sp = stages[si];
            var stN = sp.stage;
            var got = starsMap[String(stN)] || 0;
            var unlocked = stN <= maxUnl;
            gHtml +=
              '<div class="records-stage-cell' + (unlocked ? '' : ' is-locked') + (got >= 3 ? ' is-perfect' : '') + '">' +
              '<div class="records-stage-num">第' + stN + '关</div>' +
              '<div class="records-stage-name">' + sp.arenaName + '</div>' +
              '<div class="records-stage-stars">' + (got > 0 ? '★'.repeat(got) + '☆'.repeat(3 - got) : (unlocked ? '☆☆☆' : '未解锁')) + '</div>' +
              '</div>';
          }
          recordsStarsGridEl.innerHTML = gHtml;
        }
        if (recordsBoardListEl) {
          var recs = (meta.bestRecords && meta.bestRecords.length) ? meta.bestRecords : [];
          if (recs.length === 0) {
            recordsBoardListEl.innerHTML = '<div class="records-empty">暂无战绩记录，完成一局即可上榜！</div>';
          } else {
            var bHtml = '';
            for (var ri = 0; ri < recs.length; ri++) {
              var rec = recs[ri];
              var statusTag = rec.victory ? ('★'.repeat(Math.max(1, rec.stars || 1))) : '挑战';
              bHtml +=
                '<div class="records-board-item">' +
                '<span class="records-rank">#' + (ri + 1) + '</span>' +
                '<span class="records-meta">第' + rec.stage + '关 · ' + statusTag + '</span>' +
                '<span class="records-score">击杀 ' + rec.kills + ' · Lv.' + rec.level + '</span>' +
                '</div>';
            }
            recordsBoardListEl.innerHTML = bHtml;
          }
        }
        recordsModalEl.classList.remove('is-hidden');
      }

      function renderSharePosterToCanvas(st, targetCanvas) {
        var retCfg = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.POSTER) || {};
        var pw = retCfg.WIDTH || 540;
        var ph = retCfg.HEIGHT || 720;
        var cvs = targetCanvas || document.createElement('canvas');
        if (cvs.width !== pw) cvs.width = pw;
        if (cvs.height !== ph) cvs.height = ph;
        var c = cvs.getContext('2d');
        if (!c) return cvs;
        var stageInfo = getStageMetaInfo(st);
        var res = (st && st.result) || {};
        var isVic = !!res.victory;
        var stars = res.starsEarned || 0;

        // 1. 暖橘暗夜渐层猫神战报底板
        var bg = c.createLinearGradient(0, 0, 0, ph);
        bg.addColorStop(0, isVic ? '#2a1d3a' : '#2d1626');
        bg.addColorStop(0.55, '#131326');
        bg.addColorStop(1, '#090b15');
        c.fillStyle = bg;
        c.fillRect(0, 0, pw, ph);

        // 2. 金橘战报外框与猫耳徽章装饰
        c.strokeStyle = isVic ? '#ffbe55' : '#ff6b85';
        c.lineWidth = 4;
        c.strokeRect(18, 18, pw - 36, ph - 36);
        c.strokeStyle = 'rgba(255, 214, 130, 0.22)';
        c.lineWidth = 1;
        c.strokeRect(26, 26, pw - 52, ph - 52);

        // 3. 顶部标题与关卡徽章
        c.textAlign = 'center';
        c.fillStyle = '#ffbe55';
        c.font = '800 18px system-ui, -apple-system, sans-serif';
        c.fillText('🐾 ' + (retCfg.TITLE || '橘猫割草 · 战绩战报'), pw / 2, 68);

        c.fillStyle = '#ffffff';
        c.font = '900 34px system-ui, -apple-system, sans-serif';
        c.fillText(isVic ? ('第 ' + stageInfo.stage + ' 关 · 通关成功！') : ('第 ' + stageInfo.stage + ' 关 · 激战战报'), pw / 2, 120);

        c.fillStyle = '#ffd999';
        c.font = '700 20px system-ui, -apple-system, sans-serif';
        c.fillText(stageInfo.arenaName + ' · 关底 ' + stageInfo.bossName, pw / 2, 154);

        // 4. 星级大徽章
        c.font = '900 54px system-ui, -apple-system, sans-serif';
        var starStr = isVic ? ('★'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars))) : '⚔ 浴血奋战';
        c.fillStyle = isVic ? '#ffd85c' : '#ff8ca2';
        c.fillText(starStr, pw / 2, 232);

        // 5. 核心战绩 3 宫格卡片
        var statCards = [
          { label: '击杀怪物', val: String((st && st.combat && st.combat.killCount) || 0) },
          { label: '存活时长', val: formatElapsed((st && st.elapsedTime) || 0) },
          { label: '最终等级', val: 'Lv.' + ((st && st.progression && st.progression.level) || 1) }
        ];
        for (var sc = 0; sc < statCards.length; sc++) {
          var bx = 42 + sc * 156;
          var by = 278;
          c.fillStyle = 'rgba(28, 22, 44, 0.94)';
          c.fillRect(bx, by, 144, 108);
          c.strokeStyle = 'rgba(255, 198, 102, 0.36)';
          c.lineWidth = 1.5;
          c.strokeRect(bx, by, 144, 108);
          c.fillStyle = 'rgba(245, 224, 192, 0.80)';
          c.font = '600 15px system-ui, -apple-system, sans-serif';
          c.fillText(statCards[sc].label, bx + 72, by + 38);
          c.fillStyle = '#ffffff';
          c.font = '900 28px ui-monospace, Menlo, monospace';
          c.fillText(statCards[sc].val, bx + 72, by + 82);
        }

        // 6. 已成型武器构筑区
        c.fillStyle = '#ffe599';
        c.font = '700 18px system-ui, -apple-system, sans-serif';
        c.fillText('本局核心武器构筑', pw / 2, 438);
        var wCfg = Game.CONFIG.WEAPONS || {};
        var wOrder = wCfg.ORDER || [];
        var maxWLv = wCfg.MAX_LEVEL || 5;
        var built = [];
        for (var wi = 0; wi < wOrder.length; wi++) {
          var wk = wOrder[wi];
          var wl = (st && st.weapons && st.weapons[wk]) || 0;
          if (wl > 0) {
            var ws = wCfg[wk] || {};
            built.push((ws.shortName || ws.name || wk) + ' ' + (wl >= maxWLv ? 'MAX' : 'Lv.' + wl));
          }
        }
        c.fillStyle = '#fff3dc';
        c.font = '700 20px system-ui, -apple-system, sans-serif';
        c.fillText(built.length > 0 ? built.join('  ·  ') : '初出茅庐橘猫', pw / 2, 476);

        // 7. 总星级、形态、皮肤、Boss 速通/残血与永久攻击进度
        var totalSt = computeTotalStars(st && st.meta);
        var evoName = (st && st.evolution && st.evolution.stageName) || '橘小侠';
        var eqSkinSpecP = getEquippedSkinSpecUi(st);
        var skinLabelP = (eqSkinSpecP && eqSkinSpecP.name) ? eqSkinSpecP.name : '原皮橘猫';
        var bossTimeNote = '';
        if (isVic && st && st.boss && st.boss.killDuration > 0) {
          bossTimeNote = '  ·  斩杀 Boss ' + st.boss.killDuration.toFixed(1) + 's';
        } else if (!isVic && st && st.boss && st.boss.active && st.boss.maxHp > 0) {
          var remP = Math.max(1, Math.ceil((st.boss.hp / st.boss.maxHp) * 100));
          bossTimeNote = '  ·  Boss 剩余 ' + remP + '%';
        }
        var posterSyns = [];
        var pSynCfg = Game.CONFIG.SYNERGIES;
        if (st && st.synergies && pSynCfg && pSynCfg.ORDER) {
          for (var psi = 0; psi < pSynCfg.ORDER.length; psi++) {
            var psk = pSynCfg.ORDER[psi];
            if (st.synergies[psk] && pSynCfg[psk]) posterSyns.push(pSynCfg[psk].name);
          }
        }
        c.fillStyle = '#9be8ba';
        c.font = '700 15.5px system-ui, -apple-system, sans-serif';
        c.fillText(
          skinLabelP + '（' + evoName + '）' + bossTimeNote,
          pw / 2,
          504
        );
        if (posterSyns.length > 0) {
          c.fillStyle = '#ffd999';
          c.font = '600 14px system-ui, -apple-system, sans-serif';
          c.fillText('激活羁绊：' + posterSyns.join(' / '), pw / 2, 524);
        }

        c.fillStyle = 'rgba(255, 196, 86, 0.16)';
        c.fillRect(58, 536, pw - 116, 58);
        c.strokeStyle = 'rgba(255, 196, 86, 0.55)';
        c.strokeRect(58, 536, pw - 116, 58);
        c.fillStyle = '#ffe8a8';
        c.font = '700 18px system-ui, -apple-system, sans-serif';
        c.fillText('累计总星级 ★ ' + totalSt + '/30   |   攻击 +' + getAtkBonusPct(st) + '%', pw / 2, 571);

        // 8. 底部宣传语与动态版本号（读取 Game.CONFIG.FULL_VERSION）
        var verPoster = (Game.CONFIG && Game.CONFIG.FULL_VERSION) || ('v' + (Game.VERSION || '2.24'));
        c.fillStyle = 'rgba(240, 224, 200, 0.80)';
        c.font = '600 15.5px system-ui, -apple-system, sans-serif';
        c.fillText(retCfg.TAGLINE || '约 3 分钟一局竖屏割草 · 来挑战你的最高星级！', pw / 2, 642);
        c.fillStyle = 'rgba(182, 202, 232, 0.62)';
        c.font = '700 13px ui-monospace, Menlo, monospace';
        c.fillText('ORANGE CAT SURVIVOR · ' + verPoster, pw / 2, 672);

        return cvs;
      }

      function bindDailyQuestDelegate(containerEl) {
        if (!containerEl) return;
        containerEl.addEventListener('pointerdown', stopPointerPropagation);
        containerEl.addEventListener('mousedown', stopPointerPropagation);
        containerEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        containerEl.addEventListener('click', function (e) {
          var target = e.target;
          while (target && target !== containerEl) {
            if (target.getAttribute && target.getAttribute('data-quest-id')) {
              e.stopPropagation();
              var qid = target.getAttribute('data-quest-id');
              if (onClaimDailyQuestCb) {
                onClaimDailyQuestCb(qid);
              }
              return;
            }
            target = target.parentNode;
          }
        });
      }
      bindDailyQuestDelegate(readyQuestsWrapEl);
      bindDailyQuestDelegate(resultQuestsWrapEl);

      if (readyCheckInBtnEl) {
        readyCheckInBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        readyCheckInBtnEl.addEventListener('mousedown', stopPointerPropagation);
        readyCheckInBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        readyCheckInBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          readyCheckInBtnEl.blur();
          if (onClaimDailyCheckInCb) {
            onClaimDailyCheckInCb();
          }
        });
      }

      if (readyRecordsBtnEl) {
        readyRecordsBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        readyRecordsBtnEl.addEventListener('mousedown', stopPointerPropagation);
        readyRecordsBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        readyRecordsBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          readyRecordsBtnEl.blur();
          openRecordsModal(lastUiStateRef || state);
        });
      }

      if (recordsCloseBtnEl) {
        recordsCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        recordsCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (recordsModalEl) recordsModalEl.classList.add('is-hidden');
        });
      }
      if (recordsModalEl) {
        recordsModalEl.addEventListener('click', function (e) {
          if (e.target === recordsModalEl) {
            recordsModalEl.classList.add('is-hidden');
          }
        });
      }

      function requestFullscreenToggle(triggerBtn, isIconOnly) {
        var docEl = document.documentElement;
        function onUnsupported() {
          if (!triggerBtn) return;
          if (isIconOnly) {
            triggerBtn.title = '浏览器不支持全屏，可添加至主屏幕';
          } else {
            triggerBtn.textContent = '可加主屏';
          }
        }
        try {
          if (!document.fullscreenElement && docEl.requestFullscreen) {
            var p = docEl.requestFullscreen();
            if (p && p.catch) {
              p.catch(onUnsupported);
            }
          } else if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen();
          } else {
            onUnsupported();
          }
        } catch (err) {
          onUnsupported();
        }
      }

      function closeTopOverlayModal() {
        if (skinZoomOpen && skinZoomModalEl && !skinZoomModalEl.classList.contains('is-hidden')) {
          skinZoomModalEl.classList.add('is-hidden');
          skinZoomOpen = false;
          return true;
        }
        var overlays = [posterModalEl, shopModalEl, settingsModalEl, questsModalEl, stageSelectModalEl, recordsModalEl];
        for (var oi = 0; oi < overlays.length; oi++) {
          if (overlays[oi] && !overlays[oi].classList.contains('is-hidden')) {
            overlays[oi].classList.add('is-hidden');
            return true;
          }
        }
        return false;
      }

      function setShopTab(tabName, st) {
        activeShopTab = tabName === 'skins' ? 'skins' : 'skills';
        if (shopTabSkillsEl) {
          var isSk = activeShopTab === 'skills';
          shopTabSkillsEl.classList.toggle('is-active', isSk);
          shopTabSkillsEl.setAttribute('aria-selected', isSk ? 'true' : 'false');
        }
        if (shopTabSkinsEl) {
          var isSn = activeShopTab === 'skins';
          shopTabSkinsEl.classList.toggle('is-active', isSn);
          shopTabSkinsEl.setAttribute('aria-selected', isSn ? 'true' : 'false');
        }
        if (shopPaneSkillsEl) shopPaneSkillsEl.classList.toggle('is-hidden', activeShopTab !== 'skills');
        if (shopPaneSkinsEl) shopPaneSkinsEl.classList.toggle('is-hidden', activeShopTab !== 'skins');
        if (shopScrollBodyEl) shopScrollBodyEl.scrollTop = 0;
        renderShopModal(st || lastUiStateRef || state, '');
      }

      function openSkinZoomModal(skin, stageIdx) {
        if (!skinZoomModalEl || !skin) return;
        var sIdx = Math.max(0, Math.min(3, stageIdx !== undefined ? stageIdx : 3));
        var lvLabels = ['Lv.1 初阶', 'Lv.5 进阶', 'Lv.10 宗师', 'Lv.15 终阶战神'];
        var stagePaths = skin.stagePaths || [skin.previewPath];
        var imgUrl = stagePaths[sIdx] || stagePaths[stagePaths.length - 1] || skin.previewPath;
        var tierName = (skin.tierNames && skin.tierNames[sIdx]) || skin.name;
        if (skinZoomTitleEl) {
          skinZoomTitleEl.textContent = skin.name + ' · ' + lvLabels[sIdx];
        }
        if (skinZoomBodyEl) {
          var wpnZoom = skin.weaponSheetPath
            ? ('<div class="shop-skin-wpn-row" style="width:100%"><span class="shop-wpn-label">⚔ 3阶武器(基础→10→15)：</span><span class="shop-wpn-strip" style="background-image:url(\'' + skin.weaponSheetPath + '\')"></span></div>')
            : '';
          skinZoomBodyEl.innerHTML =
            '<div class="skin-zoom-stage" style="border-color:' + skin.accentColor + '">' +
              '<div class="skin-zoom-sprite" style="background-image:url(\'' + imgUrl + '\')"></div>' +
            '</div>' +
            '<div class="skin-zoom-caption" style="color:' + skin.accentColor + '">形态：' + tierName + '（' + lvLabels[sIdx] + '）</div>' +
            wpnZoom +
            '<div class="shop-skin-ult-line">✨ 专属大招：' + (skin.ultLabel || '哈气清波 · 金色八芒星清波') + '</div>';
        }
        skinZoomModalEl.classList.remove('is-hidden');
        skinZoomOpen = true;
      }

      function renderShopModal(st, feedbackMsg) {
        var s = st || lastUiStateRef || state;
        var meta = (s && s.meta) || {};
        var goldNow = meta.gold || 0;
        var ownedList = Array.isArray(meta.unlockedSkills) ? meta.unlockedSkills : [];
        var ownedSkins = Array.isArray(meta.unlockedSkins) ? meta.unlockedSkins : [];
        var equippedSkin = meta.equippedSkin || 'default';
        var shopCfg = Game.CONFIG.SHOP || {};
        var skills = shopCfg.SKILLS || [];
        var items = shopCfg.ITEMS || [];
        var skins = shopCfg.SKINS || [];
        var maxBless = (Game.CONFIG && Game.CONFIG.MAX_OPENING_BLESSINGS) || 1;
        var hasBless = !!(meta.pendingNextRunBlessing || (meta.pendingBlessingCount || 0) >= maxBless);

        if (shopGoldBalanceEl) {
          shopGoldBalanceEl.textContent = '🪙 ' + goldNow + ' 喵币';
        }
        if (shopFeedbackEl) {
          if (feedbackMsg) {
            shopFeedbackEl.textContent = feedbackMsg;
            shopFeedbackEl.classList.remove('is-hidden');
          } else {
            shopFeedbackEl.classList.add('is-hidden');
          }
        }
        if (activeShopTab === 'skills') {
          if (shopSkillsListEl) {
            var sHtml = '';
            for (var i = 0; i < skills.length; i++) {
              var sk = skills[i];
              var owned = ownedList.indexOf(sk.key) !== -1;
              var canBuy = !owned && goldNow >= sk.price;
              var iconSvg = ICONS[sk.key] || ICONS.orbitSword;
              var tierCls = sk.styleClass || 'is-style-chakram';
              var btnHtml = owned
                ? '<button class="shop-buy-btn is-owned" type="button" disabled>已解锁</button>'
                : ('<button class="shop-buy-btn' + (canBuy ? ' is-ready' : '') + '" type="button" data-buy-skill="' + sk.key + '"' + (canBuy ? '' : ' disabled') + '>🪙 ' + sk.price + '</button>');
              // v2.25 P2-2：流派卡紧凑两行 + 标签化（第1行：名称/流派徽章/定位标签/按钮；第2行：核心机制与满级共鸣摘要）
              sHtml +=
                '<div class="shop-skill-card is-compact-2line' + (owned ? ' is-owned' : '') + '" style="border-color:' + (owned ? 'rgba(116,245,180,0.62)' : sk.accentColor) + '">' +
                  '<div class="shop-skill-head">' +
                    '<span class="shop-skill-icon" style="color:' + sk.accentColor + '">' + iconSvg + '</span>' +
                    '<div class="shop-skill-meta">' +
                      '<div class="shop-skill-title-row"><strong>' + sk.name + '</strong><span class="shop-tier-badge ' + tierCls + '">' + sk.tier + '</span><span class="shop-role-pill">' + sk.roleTag.split('·')[0].trim() + '</span></div>' +
                      '<div class="shop-skill-summary-2line">' + sk.compareNote + ' · ' + sk.awakeningNote + '</div>' +
                    '</div>' +
                    btnHtml +
                  '</div>' +
                '</div>';
            }
            shopSkillsListEl.innerHTML = sHtml;
          }
          if (shopItemsListEl) {
            var iHtml = '';
            for (var j = 0; j < items.length; j++) {
              var it = items[j];
              var blockedBless = !!(it.blessing > 0 && hasBless);
              var canBuyIt = !blockedBless && goldNow >= it.price;
              var btnLabel = blockedBless ? '已激活' : ('🪙 ' + it.price);
              iHtml +=
                '<div class="shop-item-card">' +
                  '<div class="shop-item-name" style="color:' + it.accentColor + '">' + it.name + '</div>' +
                  '<div class="shop-item-desc">' + it.desc + '</div>' +
                  '<button class="shop-buy-btn shop-item-btn' + (canBuyIt ? ' is-ready' : '') + (blockedBless ? ' is-owned' : '') + '" type="button" data-buy-item="' + it.id + '"' + (canBuyIt ? '' : ' disabled') + '>' + btnLabel + '</button>' +
                '</div>';
            }
            shopItemsListEl.innerHTML = iHtml;
          }
          // v2.25 P2-2：流派页底部补猫尊皮肤 Lv.15 精选速览卡，消除留白并一键直达皮肤展台
          if (shopSkillsSkinTeaserEl) {
            var teaserSkins = [];
            for (var tsi = 0; tsi < skins.length && teaserSkins.length < 4; tsi++) {
              if (skins[tsi] && !skins[tsi].isDefault) teaserSkins.push(skins[tsi]);
            }
            var tHtml =
              '<div class="shop-teaser-head">' +
                '<span class="shop-teaser-title">🐱 猫尊皮肤精选 · 武器+清波特效</span>' +
                '<button class="shop-teaser-jump-btn" type="button" data-jump-skins="1">全部皮肤 →</button>' +
              '</div>' +
              '<div class="shop-teaser-grid">';
            for (var ti = 0; ti < teaserSkins.length; ti++) {
              var ts = teaserSkins[ti];
              var tsLv15 = (ts.stagePaths && ts.stagePaths[3]) || ts.previewPath;
              var tsOwned = ownedSkins.indexOf(ts.id) !== -1;
              tHtml +=
                '<button class="shop-teaser-card" type="button" data-jump-skin-id="' + ts.id + '" style="border-color:' + ts.accentColor + '">' +
                  '<span class="shop-teaser-sprite"><img class="shop-teaser-img" src="' + tsLv15 + '" alt=""></span>' +
                  '<span class="shop-teaser-name">' + ts.name + '</span>' +
                  '<span class="shop-teaser-price">' + (tsOwned ? '已拥有' : ('🪙' + ts.price)) + '</span>' +
                '</button>';
            }
            tHtml += '</div>';
            shopSkillsSkinTeaserEl.innerHTML = tHtml;
          }
        } else if (shopSkinsListEl) {
          // v2.23 P1-2：仅切换至「猫尊皮肤」页签时按需渲染；顶部增设 136px 4 阶大展台（默认展示 Lv.15 终阶大图 + 放大预览）
          var selectedSkin = null;
          for (var fsi = 0; fsi < skins.length; fsi++) {
            if (skins[fsi] && skins[fsi].id === inspectedSkinId) {
              selectedSkin = skins[fsi];
              break;
            }
          }
          if (!selectedSkin) {
            for (var fei = 0; fei < skins.length; fei++) {
              if (skins[fei] && skins[fei].id === equippedSkin) {
                selectedSkin = skins[fei];
                break;
              }
            }
            if (!selectedSkin || selectedSkin.isDefault) {
              selectedSkin = skins[1] || skins[0] || null;
            }
            if (selectedSkin) inspectedSkinId = selectedSkin.id;
          }

          if (shopSkinShowcaseEl && selectedSkin) {
            var stageIdxShow = Math.max(0, Math.min(3, inspectedSkinStageIdx));
            var showPaths = selectedSkin.stagePaths || [selectedSkin.previewPath];
            var showImgUrl = showPaths[stageIdxShow] || showPaths[showPaths.length - 1] || selectedSkin.previewPath;
            var showStageLabels = ['Lv.1 初阶', 'Lv.5 进阶', 'Lv.10 宗师', 'Lv.15 终阶'];
            var showTierName = (selectedSkin.tierNames && selectedSkin.tierNames[stageIdxShow]) || selectedSkin.name;
            var selOwned = !!selectedSkin.isDefault || ownedSkins.indexOf(selectedSkin.id) !== -1;
            var selEq = equippedSkin === selectedSkin.id;
            var selCanBuy = !selOwned && goldNow >= selectedSkin.price;
            var selCtaHtml = selEq
              ? '<button class="shop-buy-btn is-owned is-equipped" type="button" disabled>已穿戴</button>'
              : (selOwned
                ? '<button class="shop-buy-btn is-equip" type="button" data-equip-skin="' + selectedSkin.id + '">立即穿戴</button>'
                : ('<button class="shop-buy-btn' + (selCanBuy ? ' is-ready' : '') + '" type="button" data-buy-skin="' + selectedSkin.id + '"' + (selCanBuy ? '' : ' disabled') + '>🪙 ' + selectedSkin.price + ' 解锁</button>'));
            var stagePillsHtml = '';
            for (var spi = 0; spi < 4; spi++) {
              stagePillsHtml += '<button class="shop-stage-pill' + (spi === stageIdxShow ? ' is-active' : '') + '" type="button" data-skin-stage="' + spi + '">' + showStageLabels[spi] + '</button>';
            }
            shopSkinShowcaseEl.style.borderColor = selectedSkin.accentColor;
            shopSkinShowcaseEl.innerHTML =
              '<div class="shop-showcase-top">' +
                '<span class="shop-showcase-title">' + selectedSkin.name + ' · ' + showTierName + '</span>' +
                '<span class="shop-showcase-tier-pill" style="border-color:' + selectedSkin.accentColor + ';color:' + selectedSkin.accentColor + '">' + showStageLabels[stageIdxShow] + '</span>' +
              '</div>' +
              '<div class="shop-showcase-stage" style="border-color:' + selectedSkin.accentColor + '">' +
                '<div class="shop-showcase-sprite" style="background-image:url(\'' + showImgUrl + '\')"></div>' +
                '<button class="shop-showcase-zoom-btn" type="button" data-zoom-skin="' + selectedSkin.id + '">🔍 放大</button>' +
              '</div>' +
              '<div class="shop-showcase-stages-row">' + stagePillsHtml + '</div>' +
              '<div class="shop-showcase-foot">' +
                '<div class="shop-showcase-info">⚔ ' + (selectedSkin.orbitLabel || '光剑') + ' · ✨ ' + (selectedSkin.ultName || '哈气清波') + '</div>' +
                selCtaHtml +
              '</div>';
          }

          var skHtml = '';
          for (var k = 0; k < skins.length; k++) {
            var skin = skins[k];
            var isOwnedSkin = !!skin.isDefault || ownedSkins.indexOf(skin.id) !== -1;
            var isEq = equippedSkin === skin.id;
            var isInsp = selectedSkin && selectedSkin.id === skin.id;
            var canBuySkin = !isOwnedSkin && goldNow >= skin.price;
            var skinBtnHtml = '';
            if (isEq) {
              skinBtnHtml = '<button class="shop-buy-btn is-owned is-equipped" type="button" disabled>已穿戴</button>';
            } else if (isOwnedSkin) {
              skinBtnHtml = '<button class="shop-buy-btn is-equip" type="button" data-equip-skin="' + skin.id + '">立即穿戴</button>';
            } else {
              skinBtnHtml = '<button class="shop-buy-btn' + (canBuySkin ? ' is-ready' : '') + '" type="button" data-buy-skin="' + skin.id + '"' + (canBuySkin ? '' : ' disabled') + '>🪙 ' + skin.price + ' 解锁</button>';
            }
            var lv15Path = (skin.stagePaths && skin.stagePaths[3]) || skin.previewPath;
            var tierChainText = (skin.tierNames && skin.tierNames.length >= 4)
              ? skin.tierNames.join(' → ')
              : '灵猫 → 剑侠猫 → 霸王猫 → 圣尊橘神';
            var wpnPreviewRow = skin.weaponSheetPath
              ? ('<div class="shop-skin-wpn-row"><span class="shop-wpn-label">⚔ 3阶武器(基础→10→15)：</span><span class="shop-wpn-strip" style="background-image:url(\'' + skin.weaponSheetPath + '\')"></span></div>')
              : '';
            skHtml +=
              '<div class="shop-skin-card' + (isEq ? ' is-equipped' : (isOwnedSkin ? ' is-owned' : '')) + (isInsp ? ' is-inspected' : '') + '" data-inspect-skin="' + skin.id + '" style="border-color:' + (isEq ? '#7cf5bd' : skin.accentColor) + '">' +
                '<div class="shop-skin-head">' +
                  '<div class="shop-skin-dual-preview" aria-hidden="true">' +
                    '<span class="shop-skin-thumb" style="background-image:url(\'' + skin.previewPath + '\');border-color:' + skin.accentColor + '"></span>' +
                    '<span class="shop-skin-arrow">→</span>' +
                    '<span class="shop-skin-lv15-thumb" style="background-image:url(\'' + lv15Path + '\');border-color:' + skin.accentColor + '"><span class="shop-skin-lv15-tag">Lv.15</span></span>' +
                  '</div>' +
                  '<div class="shop-skin-meta">' +
                    '<div class="shop-skill-title-row"><strong>' + skin.name + '</strong><span class="shop-skin-tier" style="color:' + skin.accentColor + '">' + (skin.tierLabel || '外观') + '</span></div>' +
                    '<div class="shop-skin-badges">' +
                      '<span class="shop-skin-tag">纯外观</span>' +
                      '<span class="shop-skin-tag">环绕:' + (skin.orbitLabel || '光剑') + '</span>' +
                    '</div>' +
                  '</div>' +
                  skinBtnHtml +
                '</div>' +
                '<div class="shop-skin-evo-line">🔥 4阶成长：' + tierChainText + '</div>' +
                wpnPreviewRow +
                '<div class="shop-skin-ult-line">✨ 专属大招：' + (skin.ultLabel || '哈气清波 · 金色八芒星清波') + ' · Lv.15加华</div>' +
              '</div>';
          }
          shopSkinsListEl.innerHTML = skHtml;
        }
      }

      function openShopModal(st, feedbackMsg) {
        if (!shopModalEl) return;
        renderShopModal(st, feedbackMsg);
        shopModalEl.classList.remove('is-hidden');
      }

      function openStageSelectModal(st) {
        if (!stageSelectModalEl) return;
        var s = st || lastUiStateRef || state;
        var meta = (s && s.meta) || {};
        var stages = Game.CONFIG.STAGES || [];
        var curStage = meta.currentStage || 1;
        var maxUnlocked = Math.min(stages.length, Math.max(1, meta.maxUnlockedStage || 1));
        var starsMap = meta.stageStars || {};
        if (stageSelectProgressEl) {
          stageSelectProgressEl.textContent = '已解锁 ' + maxUnlocked + ' / ' + stages.length + ' 关';
        }
        if (stageSelectGridEl) {
          var gHtml = '';
          for (var si = 0; si < stages.length; si++) {
            var stItem = stages[si];
            var stNum = stItem.stage;
            var unlocked = stNum <= maxUnlocked;
            var isCur = stNum === curStage;
            var stStars = starsMap[String(stNum)] || 0;
            var starLine = unlocked
              ? (stStars > 0 ? ('★'.repeat(stStars) + '☆'.repeat(3 - stStars)) : '未通关')
              : ('🔒 过第' + (stNum - 1) + '关');
            var pUrl = stItem.bossPortrait || stItem.mapTile || '';
            var pCol = stItem.portraitAccent || '#ffd16b';
            var traitTxt = stItem.enemyTrait || '';
            var recTxt = stItem.recommendedBuild || '';
            gHtml +=
              '<button class="stage-card-btn' + (isCur ? ' is-selected' : '') + (unlocked ? '' : ' is-locked') + '" type="button" data-stage="' + stNum + '"' + (unlocked ? '' : ' disabled') + '>' +
              '<div class="stage-card-top"><span class="stage-card-num">第' + stNum + '关</span><span class="stage-card-stars">' + starLine + '</span></div>' +
              '<div class="stage-card-body">' +
                '<span class="stage-card-avatar" style="background-image:url(\'' + pUrl + '\');border-color:' + pCol + '"></span>' +
                '<div class="stage-card-text"><div class="stage-card-name">' + stItem.arenaName + '</div><div class="stage-card-boss">' + stItem.bossName + '</div></div>' +
              '</div>' +
              (traitTxt || recTxt
                ? ('<div class="stage-card-tags">' +
                    (traitTxt ? '<span class="stage-trait-tag">⚔ ' + traitTxt + '</span>' : '') +
                    (recTxt ? '<span class="stage-rec-tag">✨ ' + recTxt + '</span>' : '') +
                  '</div>')
                : '') +
              '</button>';
          }
          stageSelectGridEl.innerHTML = gHtml;
        }
        stageSelectModalEl.classList.remove('is-hidden');
      }

      function syncSettingsModal(st) {
        var s = st || lastUiStateRef || state;
        var cfgS = (s && s.settings) || { muted: false, bgmEnabled: true, showFps: false, screenShake: true, perfMode: 'auto' };
        var isMutedNow = Game.Audio ? Game.Audio.isMuted() : !!cfgS.muted;
        if (setAudioBtnEl) {
          setAudioBtnEl.textContent = isMutedNow ? '已静音' : '开启';
          setAudioBtnEl.classList.toggle('is-on', !isMutedNow);
        }
        if (setBgmBtnEl) {
          var bgmOn = Game.Audio && Game.Audio.isBgmEnabled ? Game.Audio.isBgmEnabled() : (cfgS.bgmEnabled !== false);
          setBgmBtnEl.textContent = bgmOn ? '开启' : '关闭';
          setBgmBtnEl.classList.toggle('is-on', !!bgmOn);
        }
        if (setFpsBtnEl) {
          setFpsBtnEl.textContent = showFps ? '开启' : '隐藏';
          setFpsBtnEl.classList.toggle('is-on', !!showFps);
        }
        if (setShakeBtnEl) {
          var shakeOn = cfgS.screenShake !== false;
          setShakeBtnEl.textContent = shakeOn ? '开启' : '关闭';
          setShakeBtnEl.classList.toggle('is-on', shakeOn);
        }
        if (setPerfBtnEl) {
          var isEco = cfgS.perfMode === 'eco';
          setPerfBtnEl.textContent = isEco ? '极致省电' : '自动降载';
          setPerfBtnEl.classList.toggle('is-on', !isEco);
        }
      }

      function openSettingsModal(st) {
        if (!settingsModalEl) return;
        syncSettingsModal(st);
        settingsModalEl.classList.remove('is-hidden');
      }

      function openQuestsModal(st) {
        if (!questsModalEl) return;
        if (readyQuestsWrapEl && Game.Main && Game.Main.getRetentionSummary) {
          readyQuestsWrapEl.innerHTML = buildDailyQuestsHtml(Game.Main.getRetentionSummary(), '今日挑战');
        }
        questsModalEl.classList.remove('is-hidden');
      }

      if (openStageSelectBtnEl) {
        openStageSelectBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        openStageSelectBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          openStageSelectModal(lastUiStateRef || state);
        });
      }
      if (openShopBtnEl) {
        openShopBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        openShopBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          openShopModal(lastUiStateRef || state);
        });
      }
      if (shopCloseBtnEl) {
        shopCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        shopCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (shopModalEl) shopModalEl.classList.add('is-hidden');
        });
      }
      if (shopTabSkillsEl) {
        shopTabSkillsEl.addEventListener('pointerdown', stopPointerPropagation);
        shopTabSkillsEl.addEventListener('click', function (e) {
          e.stopPropagation();
          setShopTab('skills', lastUiStateRef || state);
        });
      }
      if (shopTabSkinsEl) {
        shopTabSkinsEl.addEventListener('pointerdown', stopPointerPropagation);
        shopTabSkinsEl.addEventListener('click', function (e) {
          e.stopPropagation();
          setShopTab('skins', lastUiStateRef || state);
        });
      }
      if (shopModalEl) {
        var shopTouchStartX = 0;
        var shopTouchStartY = 0;
        var shopTouchSwiped = false;
        shopModalEl.addEventListener('touchstart', function (e) {
          if (e.touches && e.touches[0]) {
            shopTouchStartX = e.touches[0].clientX;
            shopTouchStartY = e.touches[0].clientY;
            shopTouchSwiped = false;
          }
        }, { passive: true });
        shopModalEl.addEventListener('touchmove', function (e) {
          if (e.touches && e.touches[0]) {
            var sdx = e.touches[0].clientX - shopTouchStartX;
            var sdy = e.touches[0].clientY - shopTouchStartY;
            if (sdx * sdx + sdy * sdy > 100) {
              shopTouchSwiped = true;
            }
          }
        }, { passive: true });

        shopModalEl.addEventListener('click', function (e) {
          if (shopTouchSwiped) {
            shopTouchSwiped = false;
            return;
          }
          if (e.target === shopModalEl) {
            shopModalEl.classList.add('is-hidden');
            return;
          }
          var t = e.target;
          while (t && t !== shopModalEl) {
            if (t.getAttribute) {
              var zoomSkinId = t.getAttribute('data-zoom-skin');
              if (zoomSkinId) {
                e.stopPropagation();
                var zSkins = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
                for (var zi = 0; zi < zSkins.length; zi++) {
                  if (zSkins[zi] && zSkins[zi].id === zoomSkinId) {
                    openSkinZoomModal(zSkins[zi], inspectedSkinStageIdx);
                    break;
                  }
                }
                return;
              }
              var jumpSkinId = t.getAttribute('data-jump-skin-id');
              if (jumpSkinId || t.getAttribute('data-jump-skins')) {
                e.stopPropagation();
                if (jumpSkinId) {
                  inspectedSkinId = jumpSkinId;
                  inspectedSkinStageIdx = 3;
                }
                setShopTab('skins', lastUiStateRef || state);
                return;
              }
              var stageAttr = t.getAttribute('data-skin-stage');
              if (stageAttr !== null && stageAttr !== '') {
                e.stopPropagation();
                var parsedStage = parseInt(stageAttr, 10);
                if (!isNaN(parsedStage) && parsedStage >= 0 && parsedStage <= 3) {
                  inspectedSkinStageIdx = parsedStage;
                  renderShopModal(lastUiStateRef || state, '');
                }
                return;
              }
              var bSkill = t.getAttribute('data-buy-skill');
              if (bSkill) {
                e.stopPropagation();
                if (onBuyShopSkillCb) {
                  var resS = onBuyShopSkillCb(bSkill);
                  renderShopModal(lastUiStateRef || state, resS && resS.ok ? ('✨ 已解锁流派【' + resS.skill.name + '】，下局升级与宝箱即可刷出！') : '');
                }
                return;
              }
              var bItem = t.getAttribute('data-buy-item');
              if (bItem) {
                e.stopPropagation();
                if (onBuyShopItemCb) {
                  var resI = onBuyShopItemCb(bItem);
                  renderShopModal(lastUiStateRef || state, resI && resI.ok ? ('✨ 已购买【' + resI.item.name + '】！') : '');
                }
                return;
              }
              var bSkin = t.getAttribute('data-buy-skin');
              if (bSkin) {
                e.stopPropagation();
                if (onBuyShopSkinCb) {
                  var resSk = onBuyShopSkinCb(bSkin);
                  inspectedSkinId = bSkin;
                  syncLobbySkinPedestal(lastUiStateRef || state);
                  renderShopModal(lastUiStateRef || state, resSk && resSk.ok ? ('✨ 已解锁并穿戴【' + resSk.skin.name + '】！环绕武器与清波特效已同步切换！') : '');
                }
                return;
              }
              var eSkin = t.getAttribute('data-equip-skin');
              if (eSkin) {
                e.stopPropagation();
                if (onEquipShopSkinCb) {
                  var resEq = onEquipShopSkinCb(eSkin);
                  inspectedSkinId = eSkin;
                  syncLobbySkinPedestal(lastUiStateRef || state);
                  renderShopModal(lastUiStateRef || state, resEq && resEq.ok ? ('🐱 已穿戴【' + resEq.skin.name + '】！大厅神坛与局内外观已同步！') : '');
                }
                return;
              }
              var inspSkin = t.getAttribute('data-inspect-skin');
              if (inspSkin) {
                e.stopPropagation();
                inspectedSkinId = inspSkin;
                inspectedSkinStageIdx = 3; // 切换皮肤默认展示 Lv.15 终阶大图
                renderShopModal(lastUiStateRef || state, '');
                if (shopScrollBodyEl && shopScrollBodyEl.scrollTop > 120) {
                  shopScrollBodyEl.scrollTop = 0;
                }
                return;
              }
            }
            t = t.parentNode;
          }
        });
      }
      if (skinZoomCloseBtnEl) {
        skinZoomCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        skinZoomCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (skinZoomModalEl) skinZoomModalEl.classList.add('is-hidden');
          skinZoomOpen = false;
        });
      }
      if (skinZoomModalEl) {
        skinZoomModalEl.addEventListener('click', function (e) {
          if (e.target === skinZoomModalEl) {
            skinZoomModalEl.classList.add('is-hidden');
            skinZoomOpen = false;
          }
        });
      }
      if (typeof document.querySelectorAll === 'function') {
        var xCloseBtns = document.querySelectorAll('.modal-x-close');
        for (var xc = 0; xc < xCloseBtns.length; xc++) {
          (function (btnEl) {
            btnEl.addEventListener('pointerdown', stopPointerPropagation);
            btnEl.addEventListener('click', function (e) {
              e.stopPropagation();
              var tid = btnEl.getAttribute && btnEl.getAttribute('data-close-modal');
              var modalTarget = tid ? document.getElementById(tid) : null;
              if (modalTarget) modalTarget.classList.add('is-hidden');
            });
          })(xCloseBtns[xc]);
        }
      }
      if (stageSelectGridEl) {
        stageSelectGridEl.addEventListener('pointerdown', stopPointerPropagation);
        stageSelectGridEl.addEventListener('click', function (e) {
          var t = e.target;
          while (t && t !== stageSelectGridEl) {
            if (t.getAttribute && t.getAttribute('data-stage')) {
              e.stopPropagation();
              var num = parseInt(t.getAttribute('data-stage'), 10);
              if (!isNaN(num) && onReadySelectStageCb) {
                onReadySelectStageCb(num);
              }
              if (stageSelectModalEl) stageSelectModalEl.classList.add('is-hidden');
              return;
            }
            t = t.parentNode;
          }
        });
      }
      if (stageSelectCloseBtnEl) {
        stageSelectCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        stageSelectCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (stageSelectModalEl) stageSelectModalEl.classList.add('is-hidden');
        });
      }
      if (stageSelectModalEl) {
        stageSelectModalEl.addEventListener('click', function (e) {
          if (e.target === stageSelectModalEl) stageSelectModalEl.classList.add('is-hidden');
        });
      }

      if (openQuestsBtnEl) {
        openQuestsBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        openQuestsBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          openQuestsModal(lastUiStateRef || state);
        });
      }
      if (questsCloseBtnEl) {
        questsCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        questsCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (questsModalEl) questsModalEl.classList.add('is-hidden');
        });
      }
      if (questsModalEl) {
        questsModalEl.addEventListener('click', function (e) {
          if (e.target === questsModalEl) questsModalEl.classList.add('is-hidden');
        });
      }

      if (openSettingsBtnEl) {
        openSettingsBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        openSettingsBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          openSettingsModal(lastUiStateRef || state);
        });
      }
      if (setAudioBtnEl) {
        setAudioBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        setAudioBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var nextMuted = Game.Audio ? !Game.Audio.isMuted() : true;
          if (onUpdateSettingsCb) onUpdateSettingsCb({ muted: nextMuted });
          syncMuteButton();
          syncSettingsModal(lastUiStateRef || state);
        });
      }
      if (setBgmBtnEl) {
        setBgmBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        setBgmBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var curBgm = Game.Audio && Game.Audio.isBgmEnabled ? Game.Audio.isBgmEnabled() : true;
          if (onUpdateSettingsCb) {
            onUpdateSettingsCb({ bgmEnabled: !curBgm });
          } else if (Game.Audio && Game.Audio.setBgmEnabled) {
            Game.Audio.setBgmEnabled(!curBgm);
          }
          syncSettingsModal(lastUiStateRef || state);
        });
      }
      if (setFpsBtnEl) {
        setFpsBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        setFpsBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          showFps = !showFps;
          lastFpsText = '';
          if (onUpdateSettingsCb) onUpdateSettingsCb({ showFps: showFps });
          renderTopHud(lastUiStateRef || state);
          syncSettingsModal(lastUiStateRef || state);
        });
      }
      if (setShakeBtnEl) {
        setShakeBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        setShakeBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var curS = (lastUiStateRef && lastUiStateRef.settings) || (state && state.settings) || {};
          if (onUpdateSettingsCb) onUpdateSettingsCb({ screenShake: curS.screenShake === false });
          syncSettingsModal(lastUiStateRef || state);
        });
      }
      if (setPerfBtnEl) {
        setPerfBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        setPerfBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var curS2 = (lastUiStateRef && lastUiStateRef.settings) || (state && state.settings) || {};
          var nextMode = curS2.perfMode === 'eco' ? 'auto' : 'eco';
          if (onUpdateSettingsCb) onUpdateSettingsCb({ perfMode: nextMode });
          syncSettingsModal(lastUiStateRef || state);
        });
      }
      if (setFullscreenBtnEl) {
        setFullscreenBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        setFullscreenBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          requestFullscreenToggle(setFullscreenBtnEl);
        });
      }
      if (settingsCloseBtnEl) {
        settingsCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        settingsCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (settingsModalEl) settingsModalEl.classList.add('is-hidden');
        });
      }
      if (settingsModalEl) {
        settingsModalEl.addEventListener('click', function (e) {
          if (e.target === settingsModalEl) settingsModalEl.classList.add('is-hidden');
        });
      }

      if (pauseLobbyBtnEl) {
        pauseLobbyBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        pauseLobbyBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          pauseLobbyBtnEl.blur();
          // v2.23 P2 防误触：暂停界面「返回大厅」二次点击确认（3 秒内再点确认退出本局）
          if (!pauseLobbyConfirmArmed) {
            pauseLobbyConfirmArmed = true;
            pauseLobbyBtnEl.classList.add('is-confirm-warn');
            pauseLobbyBtnEl.textContent = '再次点击确认返回大厅';
            if (pauseLobbyConfirmTimerId) window.clearTimeout(pauseLobbyConfirmTimerId);
            pauseLobbyConfirmTimerId = window.setTimeout(resetPauseLobbyConfirm, 3000);
            return;
          }
          resetPauseLobbyConfirm();
          if (onReturnToLobbyCb) onReturnToLobbyCb();
        });
      }
      if (resultLobbyBtnEl) {
        resultLobbyBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        resultLobbyBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          resultLobbyBtnEl.blur();
          if (isResultInputGuarded()) return;
          if (onReturnToLobbyCb) onReturnToLobbyCb();
        });
      }

      if (hudFullscreenBtnEl) {
        hudFullscreenBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        hudFullscreenBtnEl.addEventListener('mousedown', stopPointerPropagation);
        hudFullscreenBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        hudFullscreenBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          hudFullscreenBtnEl.blur();
          requestFullscreenToggle(hudFullscreenBtnEl, true);
        });
      }
      if (pauseFullscreenBtnEl) {
        pauseFullscreenBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        pauseFullscreenBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          pauseFullscreenBtnEl.blur();
          requestFullscreenToggle(pauseFullscreenBtnEl, false);
        });
      }
      if (readyFullscreenBtnEl) {
        readyFullscreenBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        readyFullscreenBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          readyFullscreenBtnEl.blur();
          requestFullscreenToggle(readyFullscreenBtnEl, false);
        });
      }

      if (resultShareBtnEl) {
        resultShareBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        resultShareBtnEl.addEventListener('mousedown', stopPointerPropagation);
        resultShareBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        resultShareBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          resultShareBtnEl.blur();
          if (isResultInputGuarded()) return;
          try {
            // v2.24 P2-5：一键生成高清战报图（实时同步 Canvas 预览，支持原生一键分享与 PNG 下载兜底）
            lastPosterDataUrl = '';
            renderSharePosterToCanvas(lastUiStateRef || state, posterPreviewCanvasEl);
            if (posterTipEl) {
              posterTipEl.textContent = '实时高清预览 · 点击下方按钮一键分享或保存 PNG';
            }
            if (posterModalEl) posterModalEl.classList.remove('is-hidden');
          } catch (err) {
            // ignore
          }
        });
      }

      if (posterDownloadBtnEl) {
        posterDownloadBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        posterDownloadBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          var fileName = 'orange-cat-report-' + getTodayKeyLocal() + '.png';
          function fallbackDownloadPng() {
            try {
              if (!lastPosterDataUrl && posterPreviewCanvasEl && posterPreviewCanvasEl.toDataURL) {
                lastPosterDataUrl = posterPreviewCanvasEl.toDataURL('image/png');
              }
              if (!lastPosterDataUrl) return;
              var a = document.createElement('a');
              a.href = lastPosterDataUrl;
              a.download = fileName;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              if (posterTipEl) {
                posterTipEl.textContent = '✅ 战报图已导出保存！也可长按预览图转发好友';
              }
            } catch (dlErr) {
              // ignore
            }
          }
          try {
            if (
              posterPreviewCanvasEl &&
              typeof posterPreviewCanvasEl.toBlob === 'function' &&
              typeof navigator !== 'undefined' &&
              typeof navigator.share === 'function' &&
              typeof window.File === 'function'
            ) {
              posterPreviewCanvasEl.toBlob(function (blob) {
                if (!blob) {
                  fallbackDownloadPng();
                  return;
                }
                try {
                  var shareFile = new window.File([blob], fileName, { type: 'image/png' });
                  var sharePayload = {
                    title: '橘猫割草 · 战绩战报',
                    text: '刚打完一局《橘猫割草》，快来挑战我的战绩！',
                    files: [shareFile]
                  };
                  if (typeof navigator.canShare === 'function' && navigator.canShare(sharePayload)) {
                    navigator.share(sharePayload).then(function () {
                      if (posterTipEl) posterTipEl.textContent = '✅ 已唤起系统分享战报图！';
                    }).catch(function () {
                      fallbackDownloadPng();
                    });
                    return;
                  }
                } catch (shErr) {
                  // fallback below
                }
                fallbackDownloadPng();
              }, 'image/png');
              return;
            }
          } catch (err) {
            // fallback below
          }
          fallbackDownloadPng();
        });
      }

      if (posterCloseBtnEl) {
        posterCloseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        posterCloseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          if (posterModalEl) posterModalEl.classList.add('is-hidden');
        });
      }
      if (posterModalEl) {
        posterModalEl.addEventListener('click', function (e) {
          if (e.target === posterModalEl) {
            posterModalEl.classList.add('is-hidden');
          }
        });
      }
      var gameStageEl = document.getElementById('game-stage');
      if (gameStageEl) {
        gameStageEl.addEventListener('click', function (e) {
          if (e.target !== gameStageEl) return;
          closeTopOverlayModal();
        });
      }
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          closeTopOverlayModal();
        }
      });

      if (readyPrevBtnEl) {
        readyPrevBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        readyPrevBtnEl.addEventListener('mousedown', stopPointerPropagation);
        readyPrevBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        readyPrevBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          readyPrevBtnEl.blur();
          if (onReadySwitchStageCb) {
            onReadySwitchStageCb(-1);
          }
        });
      }

      if (readyNextBtnEl) {
        readyNextBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        readyNextBtnEl.addEventListener('mousedown', stopPointerPropagation);
        readyNextBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        readyNextBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          readyNextBtnEl.blur();
          if (onReadySwitchStageCb) {
            onReadySwitchStageCb(1);
          }
        });
      }

      if (readyStartBtnEl) {
        readyStartBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        readyStartBtnEl.addEventListener('mousedown', stopPointerPropagation);
        readyStartBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        readyStartBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          readyStartBtnEl.blur();
          if (onReadyStartCb) {
            onReadyStartCb();
          }
        });
      }

      function syncMuteButton() {
        if (!muteBtnEl) {
          return;
        }
        var isMuted = Game.Audio ? Game.Audio.isMuted() : false;
        muteBtnEl.classList.toggle('is-muted', isMuted);
        muteBtnEl.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
        muteBtnEl.title = isMuted ? '已静音（点击开启音效）' : '点击静音';
      }

      if (fpsBtnEl) {
        fpsBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        fpsBtnEl.addEventListener('mousedown', stopPointerPropagation);
        fpsBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        fpsBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          fpsBtnEl.blur();
          showFps = !showFps;
          lastFpsText = '';
          renderTopHud(state);
        });
      }

      if (muteBtnEl) {
        muteBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        muteBtnEl.addEventListener('mousedown', stopPointerPropagation);
        muteBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        muteBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          muteBtnEl.blur();
          var nextMutedHud = Game.Audio ? !Game.Audio.isMuted() : true;
          if (onUpdateSettingsCb) {
            onUpdateSettingsCb({ muted: nextMutedHud });
          } else if (Game.Audio) {
            Game.Audio.toggleMuted();
          }
          syncMuteButton();
        });
        syncMuteButton();
      }

      if (pauseBtnEl) {
        pauseBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        pauseBtnEl.addEventListener('mousedown', stopPointerPropagation);
        pauseBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        pauseBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          pauseBtnEl.blur();
          if (cbs.onTogglePause) {
            cbs.onTogglePause();
          }
        });
      }

      if (resumeBtnEl) {
        resumeBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        resumeBtnEl.addEventListener('mousedown', stopPointerPropagation);
        resumeBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        resumeBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          resumeBtnEl.blur();
          if (cbs.onResume) {
            cbs.onResume();
          }
        });
      }

      if (chestRerollBtnEl) {
        chestRerollBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        chestRerollBtnEl.addEventListener('mousedown', stopPointerPropagation);
        chestRerollBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        chestRerollBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          chestRerollBtnEl.blur();
          if (rerollLoading || activeUpgradeSource !== 'chest') {
            return;
          }
          rerollLoading = true;
          chestRerollBtnEl.disabled = true;
          chestRerollBtnEl.classList.add('is-loading');
          var adOn = isAdSdkActive();
          var copyCfgR = (Game.CONFIG && Game.CONFIG.UI_COPY) || {};
          chestRerollBtnEl.textContent = adOn
            ? (copyCfgR.CHEST_REROLL_AD_LOADING || '广告加载中...')
            : (copyCfgR.CHEST_REROLL_FREE_LOADING || '正在刷新奖励...');
          var adDur = adOn ? ((Game.CONFIG.CHEST && Game.CONFIG.CHEST.REROLL_AD_DURATION) || 0.5) : 0.14;
          var loadMs = Math.max(0, Math.round(adDur * 1000));
          var snapshotChoices = activeChoices ? activeChoices.slice() : [];
          rerollTimerId = window.setTimeout(function () {
            rerollTimerId = 0;
            rerollLoading = false;
            if (onChestRerollCb) {
              onChestRerollCb(snapshotChoices);
            }
          }, loadMs);
        });
      }

      if (resultBlessingBtnEl) {
        resultBlessingBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        resultBlessingBtnEl.addEventListener('mousedown', stopPointerPropagation);
        resultBlessingBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        resultBlessingBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          resultBlessingBtnEl.blur();
          if (blessingLoading || isResultInputGuarded()) {
            return;
          }
          blessingLoading = true;
          resultBlessingBtnEl.disabled = true;
          resultBlessingBtnEl.classList.add('is-loading');
          var adOnB = isAdSdkActive();
          var copyCfgB = (Game.CONFIG && Game.CONFIG.UI_COPY) || {};
          resultBlessingBtnEl.textContent = adOnB
            ? (copyCfgB.BLESSING_AD_LOADING || '广告加载中...')
            : (copyCfgB.BLESSING_FREE_LOADING || '赐福激活中...');
          var adDur = adOnB ? ((Game.CONFIG.RESULT_INCENTIVE && Game.CONFIG.RESULT_INCENTIVE.BLESSING_AD_DURATION) || 0.5) : 0.14;
          var loadMs = Math.max(0, Math.round(adDur * 1000));
          blessingTimerId = window.setTimeout(function () {
            blessingTimerId = 0;
            blessingLoading = false;
            if (onClaimBlessingCb) {
              onClaimBlessingCb();
            }
          }, loadMs);
        });
      }

      if (reviveBtnEl) {
        reviveBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        reviveBtnEl.addEventListener('mousedown', stopPointerPropagation);
        reviveBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        reviveBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          reviveBtnEl.blur();
          if (reviveLoading || isReviveInputGuarded()) {
            return;
          }
          reviveLoading = true;
          reviveBtnEl.disabled = true;
          reviveBtnEl.classList.add('is-loading');
          var adOnRev = isAdSdkActive();
          var copyCfgRev = (Game.CONFIG && Game.CONFIG.UI_COPY) || {};
          reviveBtnEl.textContent = adOnRev
            ? (copyCfgRev.REVIVE_AD_LOADING || '广告加载中...')
            : (copyCfgRev.REVIVE_FREE_LOADING || '猫神庇佑激活中...');
          if (reviveSkipBtnEl) {
            reviveSkipBtnEl.disabled = true;
          }
          var loadMs = Math.max(0, Math.round((adOnRev ? Game.CONFIG.REVIVE.AD_LOAD_DURATION : 0.18) * 1000));
          reviveTimerId = window.setTimeout(function () {
            reviveTimerId = 0;
            reviveLoading = false;
            if (cbs.onConfirmRevive) {
              cbs.onConfirmRevive();
            }
          }, loadMs);
        });
      }

      if (reviveSkipBtnEl) {
        reviveSkipBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        reviveSkipBtnEl.addEventListener('mousedown', stopPointerPropagation);
        reviveSkipBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        reviveSkipBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          reviveSkipBtnEl.blur();
          if (reviveLoading || isReviveInputGuarded()) {
            return;
          }
          if (cbs.onDeclineRevive) {
            cbs.onDeclineRevive();
          }
        });
      }

      if (nextStageBtnEl) {
        nextStageBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        nextStageBtnEl.addEventListener('mousedown', stopPointerPropagation);
        nextStageBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        nextStageBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          nextStageBtnEl.blur();
          if (blessingLoading || isResultInputGuarded()) {
            return;
          }
          if (cbs.onNextStage) {
            cbs.onNextStage();
          }
        });
      }

      if (restartBtnEl) {
        restartBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        restartBtnEl.addEventListener('mousedown', stopPointerPropagation);
        restartBtnEl.addEventListener('touchstart', stopPointerPropagation, { passive: true });
        restartBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          restartBtnEl.blur();
          if (blessingLoading || isResultInputGuarded()) {
            return;
          }
          if (cbs.onRestart) {
            cbs.onRestart();
          }
        });
      }

      detectAndMarkTouchDevice();

      if (pendingRewardBtnEl) {
        var prTouchStartX = 0;
        var prTouchStartY = 0;
        var prLastTouchFireMs = 0;
        pendingRewardBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        pendingRewardBtnEl.addEventListener('mousedown', stopPointerPropagation);
        pendingRewardBtnEl.addEventListener('touchstart', function (e) {
          e.stopPropagation();
          if (e.touches && e.touches[0]) {
            prTouchStartX = e.touches[0].clientX;
            prTouchStartY = e.touches[0].clientY;
          }
        }, { passive: true });
        pendingRewardBtnEl.addEventListener('touchend', function (e) {
          e.stopPropagation();
          var ct = e.changedTouches && e.changedTouches[0];
          if (ct) {
            var pdx = ct.clientX - prTouchStartX;
            var pdy = ct.clientY - prTouchStartY;
            if (pdx * pdx + pdy * pdy > 324) return;
          }
          if (e.cancelable) e.preventDefault();
          prLastTouchFireMs = Date.now();
          if (cbs.onOpenPendingReward) {
            cbs.onOpenPendingReward();
          }
        }, { passive: false });
        pendingRewardBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          pendingRewardBtnEl.blur();
          if (Date.now() - prLastTouchFireMs < 450) return;
          if (cbs.onOpenPendingReward) {
            cbs.onOpenPendingReward();
          }
        });
      }

      if (ultBtnEl) {
        // v2.23 P2 防误触：大招改为轻触抬手确认（滑动位移 > 18px 不误触大招），防右下角拖动摇杆擦边空放大招
        var ultTouchStartX = 0;
        var ultTouchStartY = 0;
        var ultLastTouchFireMs = 0;
        ultBtnEl.addEventListener('pointerdown', stopPointerPropagation);
        ultBtnEl.addEventListener('mousedown', stopPointerPropagation);
        ultBtnEl.addEventListener('touchstart', function (e) {
          e.stopPropagation();
          if (e.touches && e.touches[0]) {
            ultTouchStartX = e.touches[0].clientX;
            ultTouchStartY = e.touches[0].clientY;
          }
        }, { passive: true });
        ultBtnEl.addEventListener('touchend', function (e) {
          e.stopPropagation();
          var uct = e.changedTouches && e.changedTouches[0];
          if (uct) {
            var udx = uct.clientX - ultTouchStartX;
            var udy = uct.clientY - ultTouchStartY;
            if (udx * udx + udy * udy > 324) return;
          }
          if (e.cancelable) e.preventDefault();
          ultLastTouchFireMs = Date.now();
          if (cbs.onUltimate) {
            cbs.onUltimate();
          }
        }, { passive: false });
        ultBtnEl.addEventListener('click', function (e) {
          e.stopPropagation();
          ultBtnEl.blur();
          if (Date.now() - ultLastTouchFireMs < 450) return;
          if (cbs.onUltimate) {
            cbs.onUltimate();
          }
        });
      }

      // 升级卡牌事件委托：点击任意卡牌立刻应用属性；滑动选卡期间禁止文本选中与系统复制菜单，大距离滑动不误选
      if (upgradeCardsEl) {
        var cardTouchStartX = 0;
        var cardTouchStartY = 0;
        var cardTouchSwiped = false;
        upgradeCardsEl.addEventListener('pointerdown', function (e) {
          stopPointerPropagation(e);
          clearActiveSelection();
          cardTouchStartX = e.clientX || 0;
          cardTouchStartY = e.clientY || 0;
          cardTouchSwiped = false;
        });
        upgradeCardsEl.addEventListener('pointermove', function (e) {
          if (e.buttons || e.pointerType === 'touch') {
            var dxm = (e.clientX || 0) - cardTouchStartX;
            var dym = (e.clientY || 0) - cardTouchStartY;
            if (dxm * dxm + dym * dym > 324) {
              cardTouchSwiped = true;
            }
            clearActiveSelection();
          }
        });
        upgradeCardsEl.addEventListener('touchstart', function (e) {
          e.stopPropagation();
          clearActiveSelection();
          if (e.touches && e.touches[0]) {
            cardTouchStartX = e.touches[0].clientX;
            cardTouchStartY = e.touches[0].clientY;
            cardTouchSwiped = false;
          }
        }, { passive: true });
        upgradeCardsEl.addEventListener('touchmove', function (e) {
          e.stopPropagation();
          if (e.touches && e.touches[0]) {
            var dxt = e.touches[0].clientX - cardTouchStartX;
            var dyt = e.touches[0].clientY - cardTouchStartY;
            if (dxt * dxt + dyt * dyt > 324) {
              cardTouchSwiped = true;
            }
          }
          clearActiveSelection();
        }, { passive: true });
        upgradeCardsEl.addEventListener('mousedown', stopPointerPropagation);
        upgradeCardsEl.addEventListener('contextmenu', preventLongPressAndSelect, { passive: false, capture: true });
        upgradeCardsEl.addEventListener('selectstart', preventLongPressAndSelect, { passive: false, capture: true });
        upgradeCardsEl.addEventListener('click', function (e) {
          e.stopPropagation();
          clearActiveSelection();
          if (cardTouchSwiped) {
            cardTouchSwiped = false;
            return;
          }
          var btn = e.target.closest ? e.target.closest('.upgrade-card') : null;
          if (!btn) {
            return;
          }
          var idx = parseInt(btn.getAttribute('data-idx'), 10);
          if (!isNaN(idx)) {
            selectUpgradeByIndex(idx);
          }
        });
      }

      cancelReviveTimer();
      resetDirtyCaches();
      this.forceRefresh(state);
    },

    update: function (dt, state) {
      // v2.8 移动端/低帧 15Hz DOM 节流（血量变动即时穿透），避免 60Hz DOM 布局重排拖垮真机 HUD 帧率
      var isMobThrottle = !!(state && !state.paused && state.perf && (state.perf.isMobile || state.perf.lowPerfMode));
      if (isMobThrottle) {
        var curHpStrNow = state.player ? (Math.ceil(state.player.hp) + '/' + Math.ceil(state.player.maxHp)) : '';
        var hpChangedNow = curHpStrNow !== lastHpText;
        hudRefreshTimer += (dt || 0.016);
        if (!hpChangedNow && hudRefreshTimer < 0.065) {
          return;
        }
        hudRefreshTimer = 0;
      }
      renderTopHud(state);
      renderBossHud(state);
      renderEvolutionBanner(state);
      renderStageBuffer(state);
      renderOnboarding(state);
      renderSkillBar(state);
      renderUltimateButton(state);
    },

    forceRefresh: function (state) {
      renderTopHud(state);
      renderBossHud(state);
      renderEvolutionBanner(state);
      renderStageBuffer(state);
      renderOnboarding(state);
      renderSkillBar(state);
      renderUltimateButton(state);
    },

    forceSyncHp: function (state) {
      // v2.23 P1-4：复活/重置时绕过脏缓存强制写入左上角血条百分比、色档与精确整数文本
      lastHpText = '';
      lastHpPct = -1;
      lastHpTier = '';
      if (state) {
        renderTopHud(state);
      }
    },

    reset: function (state) {
      activeChoices = null;
      activeUpgradeSource = 'levelup';
      cancelReviveTimer();
      clearUpgradeInputGuard();
      if (rerollTimerId) {
        window.clearTimeout(rerollTimerId);
        rerollTimerId = 0;
      }
      rerollLoading = false;
      if (blessingTimerId) {
        window.clearTimeout(blessingTimerId);
        blessingTimerId = 0;
      }
      blessingLoading = false;
      this.hideReadyModal();
      this.hideUpgradeModal();
      this.hidePauseModal();
      this.hideReviveModal();
      this.hideResultModal();
      resetDirtyCaches();
      this.forceRefresh(state);
    },

    showReadyModal: function (state) {
      if (!readyModalEl) {
        return;
      }
      lastUiStateRef = state;
      var stageInfo = getStageMetaInfo(state);
      var meta = state && state.meta ? state.meta : {};
      var curStage = stageInfo.stage;
      var totalStages = Game.CONFIG.STAGES.length;
      var maxUnlocked = Math.min(totalStages, Math.max(1, meta.maxUnlockedStage || 1));
      var starsMap = meta.stageStars || {};
      var bestStars = starsMap[String(curStage)] || 0;
      var atkPct = getAtkBonusPct(state);
      var dailyAtkPct = meta.dailyBonusAtkPct || 0;
      var clears = meta.clearedStageCount || 0;
      var blessingCnt = Math.max(
        (meta.pendingNextRunBlessing ? 1 : 0),
        meta.pendingBlessingCount || 0,
        (state && state.chest && state.chest.blessingPendingOpens) || 0
      );
      var hasBlessing = blessingCnt > 0;

      var totalStars = 0;
      for (var stI = 1; stI <= totalStages; stI++) {
        totalStars += Math.max(0, Math.min(3, starsMap[String(stI)] || 0));
      }

      var nowD = new Date();
      var todayStr = nowD.getFullYear() + '-' + (nowD.getMonth() + 1 < 10 ? '0' + (nowD.getMonth() + 1) : String(nowD.getMonth() + 1)) + '-' + (nowD.getDate() < 10 ? '0' + nowD.getDate() : String(nowD.getDate()));
      var checkedToday = meta.lastCheckInDate === todayStr;

      if (readyStageNameEl) {
        readyStageNameEl.textContent = '第 ' + curStage + ' 关 · ' + stageInfo.arenaName;
      }
      if (lobbyStageBossEl) {
        lobbyStageBossEl.textContent = 'Boss · ' + (stageInfo.bossName || '暗影猫王');
      }
      if (lobbyStageTraitsEl) {
        var traitPart = stageInfo.enemyTrait || '';
        var recPart = stageInfo.recommendedBuild || '';
        lobbyStageTraitsEl.textContent = traitPart && recPart
          ? (traitPart + ' · ' + recPart)
          : (traitPart || recPart);
      }
      if (lobbyStageThumbEl) {
        var portraitSrc = stageInfo.bossPortrait || stageInfo.mapTile;
        if (portraitSrc) {
          lobbyStageThumbEl.style.backgroundImage = 'url("' + portraitSrc + '")';
        }
        if (stageInfo.portraitAccent && lobbyStageThumbEl.style) {
          lobbyStageThumbEl.style.borderColor = stageInfo.portraitAccent;
        }
      }
      if (lobbyStageProgressEl) {
        lobbyStageProgressEl.textContent = maxUnlocked + '/' + totalStages;
      }
      var shopSkillsCfg = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKILLS) || [];
      var shopSkinsCfg = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
      var ownedSkillsArr = Array.isArray(meta.unlockedSkills) ? meta.unlockedSkills : [];
      var ownedSkinsArr = Array.isArray(meta.unlockedSkins) ? meta.unlockedSkins : [];
      var goldBal = meta.gold || 0;
      var canAffordNewSkill = false;
      for (var asIdx = 0; asIdx < shopSkillsCfg.length; asIdx++) {
        if (ownedSkillsArr.indexOf(shopSkillsCfg[asIdx].key) === -1 && goldBal >= shopSkillsCfg[asIdx].price) {
          canAffordNewSkill = true;
          break;
        }
      }
      var canAffordNewSkin = false;
      for (var askIdx = 0; askIdx < shopSkinsCfg.length; askIdx++) {
        var sck = shopSkinsCfg[askIdx];
        if (sck && !sck.isDefault && ownedSkinsArr.indexOf(sck.id) === -1 && goldBal >= sck.price) {
          canAffordNewSkin = true;
          break;
        }
      }
      // v2.13 首关未通前不强弹商城红点与促销强提示，通关第 1 关后再温和展示可选新流派/皮肤
      var allowShopNudge = clears >= 1 && (canAffordNewSkill || canAffordNewSkin);
      if (lobbyShopDotEl) {
        lobbyShopDotEl.classList.toggle('is-hidden', !allowShopNudge);
      }
      if (openShopBtnEl) {
        openShopBtnEl.classList.toggle('is-claimable', allowShopNudge);
      }
      if (lobbyShopSubEl) {
        lobbyShopSubEl.textContent = allowShopNudge
          ? (canAffordNewSkin ? '新皮肤' : '新流派')
          : (ownedSkinsArr.length + '/' + Math.max(0, shopSkinsCfg.length - 1) + '皮肤');
      }
      syncLobbySkinPedestal(state);
      if (lobbyHeroFormTagEl) {
        var eqSkinSpec = getEquippedSkinSpecUi(state);
        var unlockedForms = (meta.codex && meta.codex.forms && meta.codex.forms.length) ? meta.codex.forms : [0];
        var highestFormIdx = 0;
        for (var hf = 0; hf < unlockedForms.length; hf++) {
          if (unlockedForms[hf] > highestFormIdx) highestFormIdx = unlockedForms[hf];
        }
        var evoListL = Game.CONFIG.EVOLUTION_STAGES || [];
        var formNameL = (eqSkinSpec && !eqSkinSpec.isDefault && eqSkinSpec.name)
          ? eqSkinSpec.name
          : ((evoListL[highestFormIdx] && evoListL[highestFormIdx].name) || '橘小侠');
        var tagPrefix = (eqSkinSpec && !eqSkinSpec.isDefault) ? '当前皮肤 · ' : '最高形态 · ';
        lobbyHeroFormTagEl.innerHTML =
          '<svg class="lobby-tag-crown" viewBox="0 0 18 14" aria-hidden="true"><path d="M2 11.5 1 3.5l4.4 3.4L9 1.5l3.6 5.4L17 3.5l-1 8H2Z" fill="#ffd84d" stroke="#5a2804" stroke-width="1.3" stroke-linejoin="round"/></svg>' +
          '<span>' + tagPrefix + formNameL + '</span>';
      }
      if (readyStageStarsEl) {
        readyStageStarsEl.textContent = bestStars > 0
          ? '★'.repeat(bestStars) + '☆'.repeat(Math.max(0, 3 - bestStars)) + '  已通关'
          : (curStage <= clears ? '已通关 · 待刷新星级' : '尚未通关 · 首通永久加攻');
      }
      if (readyPrevBtnEl) {
        readyPrevBtnEl.disabled = curStage <= 1;
      }
      if (readyNextBtnEl) {
        readyNextBtnEl.disabled = curStage >= maxUnlocked;
      }
      if (readyAtkBonusEl) {
        var capPctReady = (Game.CONFIG && Game.CONFIG.META_ATTACK_CAP_PCT) || 24;
        var atkLabel = isAtkAtCap(state) ? ('+' + atkPct + '%满') : ('+' + atkPct + '%');
        var shardsNow = meta.catShards || 0;
        var goldNowTop = meta.gold || 0;
        var chipsHtml =
          '<span class="lobby-res-chip is-gold">' +
            '<svg class="lobby-res-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="#ffd447" stroke="#8a4406" stroke-width="1.3"/><circle cx="8" cy="8" r="3.8" fill="none" stroke="#fff4b8" stroke-width="1.1"/></svg>' +
            '<span>' + goldNowTop + '</span>' +
          '</span>' +
          '<span class="lobby-res-chip is-atk">' +
            '<svg class="lobby-res-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M13 2 7.5 7.5 5 6l-1.5 1.5 2 2-3.5 3.5 1 1 3.5-3.5 2 2L10 11l-1.5-2.5L14 3V2h-1Z" fill="#ffcf4d"/></svg>' +
            '<span>' + atkLabel + '/' + capPctReady + '%</span>' +
          '</span>';
        if (shardsNow > 0) {
          chipsHtml +=
            '<span class="lobby-res-chip is-shard">' +
              '<svg class="lobby-res-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="5" cy="5.5" r="1.6" fill="#ffad42"/><circle cx="8" cy="4.2" r="1.7" fill="#ffad42"/><circle cx="11" cy="5.5" r="1.6" fill="#ffad42"/><path d="M4.2 10.6c0-1.9 1.7-3.3 3.8-3.3s3.8 1.4 3.8 3.3c0 1.3-1 2.2-2.2 2.2-.7 0-1.1-.3-1.6-.3s-.9.3-1.6.3c-1.2 0-2.2-.9-2.2-2.2Z" fill="#ffad42"/></svg>' +
              '<span>' + shardsNow + '</span>' +
            '</span>';
        }
        readyAtkBonusEl.innerHTML = chipsHtml;
      }
      if (readyCheckInBtnEl) {
        readyCheckInBtnEl.disabled = checkedToday;
        readyCheckInBtnEl.classList.toggle('is-accent', !checkedToday);
      }
      if (lobbyCheckInDotEl) {
        lobbyCheckInDotEl.classList.toggle('is-hidden', checkedToday);
      }
      if (lobbyCheckInLabelEl) {
        lobbyCheckInLabelEl.textContent = checkedToday ? '已签到' : '签到';
      }
      if (lobbyCheckInSubEl) {
        lobbyCheckInSubEl.textContent = checkedToday ? ('连签' + (meta.checkInStreak || 1) + '天') : '领赐福';
      }
      if (lobbyRecordsSubEl) {
        lobbyRecordsSubEl.textContent = '★ ' + totalStars + '/' + (totalStages * 3);
      }
      if (Game.Main && Game.Main.getRetentionSummary) {
        var retSum = Game.Main.getRetentionSummary();
        if (readyStarPerkEl) {
          var stInfo = retSum.stars;
          var perkText = '';
          var perkPct = 100;
          if (stInfo.nextMilestone) {
            var diffSt = Math.max(1, stInfo.nextMilestone.stars - stInfo.totalStars);
            perkPct = Math.max(4, Math.min(100, Math.round((stInfo.totalStars / Math.max(1, stInfo.nextMilestone.stars)) * 100)));
            perkText = '★ 下一天赋【' + stInfo.nextMilestone.title + '】还差 ' + diffSt + '★ (' + stInfo.totalStars + '/' + stInfo.nextMilestone.stars + ')';
          } else {
            perkText = '★ 猫神殿 30 星级天赋已全部解锁！';
          }
          if (readyStarPerkFillEl && readyStarPerkFillEl.style) {
            readyStarPerkFillEl.style.width = perkPct + '%';
          }
          if (readyStarPerkTextEl) {
            readyStarPerkTextEl.textContent = perkText;
          } else {
            readyStarPerkEl.textContent = perkText;
          }
        }
        if (lobbyQuestsDotEl) {
          lobbyQuestsDotEl.classList.toggle('is-hidden', !(retSum.claimableQuestCount > 0));
        }
        if (openQuestsBtnEl) {
          openQuestsBtnEl.classList.toggle('is-claimable', retSum.claimableQuestCount > 0);
        }
        if (lobbyQuestsSubEl) {
          var doneQ = 0;
          for (var qi = 0; qi < retSum.quests.length; qi++) {
            if (retSum.quests[qi].done) doneQ += 1;
          }
          lobbyQuestsSubEl.textContent = retSum.claimableQuestCount > 0
            ? ('可领 ' + retSum.claimableQuestCount)
            : (doneQ + '/' + retSum.quests.length);
        }
        if (readyQuestsWrapEl) {
          readyQuestsWrapEl.innerHTML = buildDailyQuestsHtml(retSum, '今日挑战');
        }
      }
      if (readyBlessingBadgeEl) {
        readyBlessingBadgeEl.classList.toggle('is-hidden', !hasBlessing);
        if (hasBlessing) {
          readyBlessingBadgeEl.textContent = '开局赐福已激活 · 进场免费三选一';
        }
      }
      if (lobbyVersionTagEl) {
        lobbyVersionTagEl.textContent = (Game.CONFIG && Game.CONFIG.FULL_VERSION) || ('v' + (Game.VERSION || '2.24'));
      }
      if (lobbySubtitleEl && Game.CONFIG && Game.CONFIG.UI_COPY && Game.CONFIG.UI_COPY.LOBBY_SUBTITLE) {
        lobbySubtitleEl.textContent = Game.CONFIG.UI_COPY.LOBBY_SUBTITLE;
      }
      if (onboardingMoveTextEl) {
        var tplMove = (Game.CONFIG && Game.CONFIG.UI_COPY && Game.CONFIG.UI_COPY.MOVE_TIP_TEMPLATE) || '拖动屏幕移动 · 最后 40 秒迎战{bossName}，击杀通关';
        onboardingMoveTextEl.textContent = tplMove.replace('{bossName}', stageInfo.bossName || '暗影猫王');
      }
      if (qaAccelBarEl && qaModeEnabled) {
        qaAccelBarEl.classList.add('is-hidden');
      }
      if (readyStartBtnEl) {
        readyStartBtnEl.textContent = '开始第 ' + curStage + ' 关';
      }
      readyModalEl.classList.remove('is-hidden');
    },

    hideReadyModal: function () {
      if (readyModalEl) readyModalEl.classList.add('is-hidden');
      if (stageSelectModalEl) stageSelectModalEl.classList.add('is-hidden');
      if (shopModalEl) shopModalEl.classList.add('is-hidden');
      if (questsModalEl) questsModalEl.classList.add('is-hidden');
      if (settingsModalEl) settingsModalEl.classList.add('is-hidden');
      if (recordsModalEl) recordsModalEl.classList.add('is-hidden');
      if (qaAccelBarEl && qaModeEnabled) {
        qaAccelBarEl.classList.remove('is-hidden');
      }
    },

    showUpgradeModal: function (state, choices, source, options) {
      var opts = options || {};
      activeChoices = choices;
      activeUpgradeSource = source || 'levelup';
      clearUpgradeInputGuard();
      if (rerollTimerId) {
        window.clearTimeout(rerollTimerId);
        rerollTimerId = 0;
      }
      rerollLoading = false;

      var isChest = activeUpgradeSource === 'chest';
      var isBlessing = activeUpgradeSource === 'blessing';
      var isRescue = activeUpgradeSource === 'weapon_rescue';
      var remainingQueue = opts.remainingQueue || 0;
      var inputGuardSec = opts.inputGuardSeconds || 0;
      var mergedCount = opts.mergedCount || 1;

      if (upgradeModalEl) {
        upgradeModalEl.classList.toggle('is-chest', isChest || isBlessing || isRescue);
      }
      if (upgradeQueueBadgeEl) {
        var showQueue = remainingQueue > 0 || mergedCount > 1;
        upgradeQueueBadgeEl.classList.toggle('is-hidden', !showQueue);
        if (mergedCount > 1) {
          upgradeQueueBadgeEl.textContent = '合并连升 ×' + mergedCount + (remainingQueue > 0 ? (' · 待领 +' + remainingQueue) : '');
        } else if (showQueue) {
          upgradeQueueBadgeEl.textContent = '待领奖励 +' + remainingQueue;
        }
      }
      if (upgradeKickerEl) {
        upgradeKickerEl.textContent = isRescue
          ? 'WEAPON RESCUE!'
          : (isBlessing ? 'OPENING BLESSING!' : (isChest ? 'TREASURE CHEST!' : (mergedCount > 1 ? 'MERGED LEVEL UP!' : 'LEVEL UP!')));
      }
      if (upgradeTitleEl) {
        upgradeTitleEl.textContent = isRescue
          ? '武器强化应急宝箱 · 必出核心输出'
          : (isBlessing
            ? '开局赐福 · 免费三选一'
            : (isChest
              ? '宝箱奇遇 · 免费三选一'
              : (mergedCount > 1
                ? ('连升 ' + mergedCount + ' 级合并强化 · 选 1 项并自动升主力')
                : ('升级至 Lv.' + state.progression.level + ' · 选择一项强化'))));
      }
      if (upgradeSynergyBarEl) {
        var synBarHtml = buildSynergyTrackerHtml(state);
        upgradeSynergyBarEl.innerHTML = synBarHtml;
        upgradeSynergyBarEl.classList.toggle('is-hidden', !synBarHtml);
      }
      if (upgradeCardsEl) {
        var html = '';
        for (var i = 0; i < choices.length; i++) {
          var ch = choices[i];
          var iconSvg = ICONS[ch.key] || ICONS.fallback_heal;
          var roleCls = ch.roleType === 'dps'
            ? 'is-dps'
            : (ch.roleType === 'dps_assist' ? 'is-assist' : 'is-utility');
          var roleHtml = ch.roleTag
            ? '<div class="upgrade-role-tag ' + roleCls + '">' + ch.roleTag + '</div>'
            : '';
          var synHtml = ch.synergyTag
            ? '<div class="upgrade-card-synergy' + (ch.synergyReady ? ' is-ready' : '') + '">' + ch.synergyTag + '</div>'
            : '';
          html +=
            '<button class="upgrade-card' + (ch.synergyReady ? ' is-synergy-ready' : '') + '" type="button" data-idx="' + i + '" style="border-color:' + ch.accentColor + '">' +
            '<div class="upgrade-card-icon" style="color:' + ch.accentColor + ';background:' + ch.badgeBg + '">' + iconSvg + '</div>' +
            '<div class="upgrade-card-body">' +
            '<div class="upgrade-card-top">' +
            '<div class="upgrade-card-title">' +
            '<span class="upgrade-card-name">' + ch.name + '</span>' +
            '<span class="upgrade-card-badge" style="color:' + ch.accentColor + ';background:' + ch.badgeBg + '">' + ch.badgeText + '</span>' +
            '</div>' +
            '<span class="upgrade-card-lv">' + ch.levelText + '</span>' +
            '</div>' +
            '<div class="upgrade-card-desc">' + ch.desc + '</div>' +
            synHtml +
            roleHtml +
            '</div>' +
            '<span class="upgrade-card-key">' + (i + 1) + '</span>' +
            '</button>';
        }
        upgradeCardsEl.innerHTML = html;
      }

      if (chestRerollBtnEl) {
        var maxRerolls = (Game.CONFIG.CHEST && Game.CONFIG.CHEST.MAX_REROLLS_PER_RUN) || 1;
        var usedRerolls = (state && state.chest && state.chest.rerollUsed) || 0;
        var freeTickets = (state && state.meta && state.meta.bonusRerolls) || 0;
        var adSdkOn = isAdSdkActive();
        var maxRewarded = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_POLICY && Game.CONFIG.RETENTION.AD_POLICY.MAX_REWARDED_PER_RUN) || 2;
        var adUsedRun = (state && state.combat && state.combat.rewardedAdsUsed) || 0;
        var remRunRerolls = (!adSdkOn || adUsedRun < maxRewarded) ? Math.max(0, maxRerolls - usedRerolls) : 0;
        var showReroll = isChest && (freeTickets > 0 || remRunRerolls > 0);
        chestRerollBtnEl.classList.toggle('is-hidden', !showReroll);
        chestRerollBtnEl.classList.remove('is-loading');
        chestRerollBtnEl.disabled = !showReroll;
        if (showReroll) {
          var copyU = (Game.CONFIG && Game.CONFIG.UI_COPY) || {};
          if (freeTickets > 0) {
            chestRerollBtnEl.textContent = (copyU.CHEST_REROLL_TICKET_FMT || '免费刷新奖励（刷新券剩余 {rem} 张）').replace('{rem}', String(freeTickets));
          } else if (adSdkOn) {
            chestRerollBtnEl.textContent = (copyU.CHEST_REROLL_AD_FMT || '看广告刷新奖励（本局剩余 {rem} 次）').replace('{rem}', String(remRunRerolls));
          } else {
            // v2.25 P0-1：广告 SDK 未接（ENABLED=false）严禁出现「看广告刷新奖励」文案，改用纯免费刷新
            chestRerollBtnEl.textContent = (copyU.CHEST_REROLL_FREE_FMT || '免费刷新奖励（本局剩余 {rem} 次）').replace('{rem}', String(remRunRerolls));
          }
        }
      }

      if (upgradeModalEl) {
        upgradeModalEl.classList.remove('is-hidden');
        if (inputGuardSec > 0) {
          var guardMs = Math.round(inputGuardSec * 1000);
          upgradeInputGuardUntil = performance.now() + guardMs;
          upgradeModalEl.classList.add('is-input-guard');
          upgradeInputGuardTimerId = window.setTimeout(function () {
            clearUpgradeInputGuard();
          }, guardMs);
        }
      }
    },

    hideUpgradeModal: function () {
      activeChoices = null;
      activeUpgradeSource = 'levelup';
      clearUpgradeInputGuard();
      if (rerollTimerId) {
        window.clearTimeout(rerollTimerId);
        rerollTimerId = 0;
      }
      rerollLoading = false;
      if (upgradeQueueBadgeEl) {
        upgradeQueueBadgeEl.classList.add('is-hidden');
      }
      if (chestRerollBtnEl) {
        chestRerollBtnEl.classList.add('is-hidden');
        chestRerollBtnEl.classList.remove('is-loading');
        chestRerollBtnEl.disabled = false;
      }
      if (upgradeModalEl) {
        upgradeModalEl.classList.add('is-hidden');
        upgradeModalEl.classList.remove('is-chest');
      }
    },

    selectUpgradeByIndex: selectUpgradeByIndex,
    getActiveChoices: function () {
      return activeChoices ? activeChoices.slice() : [];
    },
    tryAutoFullscreen: function () {
      if (autoFullscreenAttempted) return false;
      autoFullscreenAttempted = true;
      try {
        var docEl = document.documentElement;
        if (!document.fullscreenElement && docEl && docEl.requestFullscreen) {
          var p = docEl.requestFullscreen();
          if (p && p.catch) p.catch(function () {});
          return true;
        }
      } catch (err) {
        // 静默降级至动态安全区重排
      }
      return false;
    },

    showPauseModal: function (state) {
      var stageInfo = getStageMetaInfo(state);
      var isDuel = !!(state.boss && state.boss.duelMode && !state.boss.defeated);
      var starsMap = state && state.meta && state.meta.stageStars;
      var bestStars = starsMap ? (starsMap[String(stageInfo.stage)] || 0) : 0;
      if (pauseSummaryEl) {
        var rem = Math.max(0, Game.CONFIG.SPAWN.MATCH_DURATION - state.elapsedTime);
        var timeLabel = isDuel ? 'BOSS 决战' : '剩余 ' + formatCountdown(rem);
        var starPart = bestStars > 0 ? ' · 最高 ' + '★'.repeat(bestStars) + '☆'.repeat(3 - bestStars) : '';
        pauseSummaryEl.textContent = '第 ' + stageInfo.stage + ' 关 · ' + timeLabel + ' · 已击杀 ' + state.combat.killCount + starPart;
      }
      if (pauseAtkEl) {
        var pCapHint = isAtkAtCap(state) ? '（已达封顶）' : '';
        pauseAtkEl.textContent = '攻击加成：+' + getAtkBonusPct(state) + '%' + pCapHint;
      }
      if (pauseSynergyWrapEl) {
        var pSynHtml = buildSynergyTrackerHtml(state);
        pauseSynergyWrapEl.innerHTML = pSynHtml;
        pauseSynergyWrapEl.classList.toggle('is-hidden', !pSynHtml);
      }
      if (pauseModalEl) {
        pauseModalEl.classList.remove('is-hidden');
      }
    },

    hidePauseModal: function () {
      resetPauseLobbyConfirm();
      if (pauseModalEl) {
        pauseModalEl.classList.add('is-hidden');
      }
    },

    showReviveModal: function (state) {
      cancelReviveTimer();
      var p = state && state.player;
      var maxHpVal = Math.max(1, Math.round((p && p.maxHp) || 100));
      var restoreRatio = (Game.CONFIG.REVIVE && Game.CONFIG.REVIVE.HP_RESTORE_RATIO > 0) ? Game.CONFIG.REVIVE.HP_RESTORE_RATIO : 0.50;
      var restorePct = Math.round(restoreRatio * 100);
      var restoredHpVal = Math.max(1, Math.min(maxHpVal, Math.round(maxHpVal * restoreRatio)));
      var adSdkRev = isAdSdkActive();
      var copyRev = (Game.CONFIG && Game.CONFIG.UI_COPY) || {};
      if (reviveDescEl) {
        var revDescTpl = adSdkRev
          ? (copyRev.REVIVE_AD_DESC_FMT || '观看激励广告即可恢复 {pct}% 生命（{cur}/{max} HP），清空周围小怪与全场冲锋预警/影卫，获得 3 秒无敌保护')
          : (copyRev.REVIVE_FREE_DESC_FMT || '激活猫神庇佑即可免费恢复 {pct}% 生命（{cur}/{max} HP），清空周围小怪与全场冲锋预警/影卫，获得 3 秒无敌保护');
        reviveDescEl.textContent = revDescTpl
          .replace('{pct}', String(restorePct))
          .replace('{cur}', String(restoredHpVal))
          .replace('{max}', String(maxHpVal));
      }
      if (reviveBtnEl) {
        var revBtnTpl = adSdkRev
          ? (copyRev.REVIVE_AD_BTN_FMT || '看广告复活（恢复至 {cur}/{max} HP + 3秒无敌）')
          : (copyRev.REVIVE_FREE_BTN_FMT || '免费庇佑复活（恢复至 {cur}/{max} HP + 3秒无敌）');
        reviveBtnEl.textContent = revBtnTpl
          .replace('{cur}', String(restoredHpVal))
          .replace('{max}', String(maxHpVal));
      }
      if (state) {
        lastHpText = '';
        lastHpPct = -1;
        lastHpTier = '';
        renderTopHud(state);
      }
      if (reviveModalEl) {
        reviveModalEl.classList.remove('is-hidden');
        var revGuardSec = (Game.CONFIG.REVIVE && Game.CONFIG.REVIVE.INPUT_GUARD_SECONDS) || 0.50;
        if (revGuardSec > 0) {
          var revGuardMs = Math.round(revGuardSec * 1000);
          reviveInputGuardUntil = Date.now() + revGuardMs;
          reviveModalEl.classList.add('is-input-guard');
          reviveInputGuardTimerId = window.setTimeout(clearReviveInputGuard, revGuardMs);
        }
      }
    },

    hideReviveModal: function () {
      cancelReviveTimer();
      if (reviveModalEl) {
        reviveModalEl.classList.add('is-hidden');
      }
    },

    showResultModal: function (state) {
      lastUiStateRef = state;
      if (blessingTimerId) {
        window.clearTimeout(blessingTimerId);
        blessingTimerId = 0;
      }
      blessingLoading = false;

      var res = state.result;
      var isVictory = !!(res && res.victory);
      var stageInfo = getStageMetaInfo(state);
      var totalStages = Game.CONFIG.STAGES.length;
      var curStage = stageInfo.stage;
      var bossName = (state.boss && state.boss.name) || stageInfo.bossName || Game.CONFIG.BOSS.NAME;
      var atkPct = getAtkBonusPct(state);
      var perClearPct = Math.round((Game.CONFIG.PERMA_ATK_BONUS_PER_CLEAR || 0.08) * 100);
      var starsEarned = (res && res.starsEarned) || 0;
      var bestStars = (res && res.bestStars) || 0;

      if (resultModalEl) {
        resultModalEl.classList.toggle('is-victory', isVictory);
        resultModalEl.classList.toggle('is-defeat', !isVictory);
        var moreDrawerEl = document.getElementById('result-more-drawer');
        if (moreDrawerEl) {
          moreDrawerEl.open = false;
        }
      }
      if (resultBadgeEl) {
        resultBadgeEl.textContent = isVictory
          ? 'STAGE ' + curStage + ' · 通关'
          : 'STAGE ' + curStage + ' · 失败';
      }

      // 通关三星评级展示（1★击败Boss / 2★未用复活 / 3★未用复活且终局血量>=40%）
      if (resultStarsWrapEl) {
        resultStarsWrapEl.classList.toggle('is-hidden', !isVictory);
        if (isVictory) {
          if (resultStarsRowEl) {
            var starEls = resultStarsRowEl.querySelectorAll('.result-star');
            for (var si = 0; si < starEls.length; si++) {
              starEls[si].classList.toggle('is-earned', si < starsEarned);
            }
          }
          if (resultStarHintEl) {
            var bestLabel = '历史最高 ' + '★'.repeat(bestStars) + '☆'.repeat(Math.max(0, 3 - bestStars));
            if (starsEarned >= 3) {
              resultStarHintEl.textContent = '三星完美通关！' + bestLabel;
            } else if (starsEarned === 2) {
              resultStarHintEl.textContent = bestLabel + ' · 终局血量 ≥40% 可获三星';
            } else {
              resultStarHintEl.textContent = bestLabel + ' · 未使用复活可获二星';
            }
          }
        }
      }

      if (resultTitleEl) {
        resultTitleEl.textContent = isVictory ? '第 ' + curStage + ' 关 通关成功！' : '第 ' + curStage + ' 关 挑战失败';
      }
      if (resultSubtitleEl) {
        if (isVictory) {
          resultSubtitleEl.textContent = '亲手斩杀关底 Boss「' + bossName + '」！';
        } else {
          resultSubtitleEl.textContent = '橘猫在「' + stageInfo.arenaName + '」影潮围攻中力竭倒下';
        }
      }
      if (resultRewardEl) {
        var showReward = isVictory && !!res.isFirstClear;
        resultRewardEl.classList.toggle('is-hidden', !showReward);
        if (showReward) {
          resultRewardEl.textContent = '首通奖励：永久基础攻击 +' + perClearPct + '%！';
        }
      }
      if (resultAtkEl) {
        var capStrR = isAtkAtCap(state)
          ? '<span class="nowrap-token">（已封顶·溢出转碎片）</span>'
          : '<span class="nowrap-token">（已首通 ' + (state.meta ? state.meta.clearedStageCount : 0) + ' 关）</span>';
        var runShardsEarned = (res && res.shardsEarned) || 0;
        var shardPartR = runShardsEarned > 0
          ? ' · <span class="nowrap-token">战利品 +' + runShardsEarned + ' 碎片</span>'
          : '';
        resultAtkEl.innerHTML = '<span class="nowrap-token">攻击加成 +' + atkPct + '%</span>' + capStrR + shardPartR;
      }
      if (resultTimeEl) {
        resultTimeEl.textContent = formatElapsed(state.elapsedTime);
      }
      if (resultKillsEl) {
        resultKillsEl.textContent = String(state.combat.killCount);
      }
      if (resultLevelEl) {
        resultLevelEl.textContent = 'Lv.' + state.progression.level;
      }
      var wCfg = Game.CONFIG.WEAPONS || {};
      var wOrder = wCfg.ORDER || [];
      var maxWLv = wCfg.MAX_LEVEL || 5;
      var highestWeaponLv = 0;

      if (resultWeaponsWrapEl) {
        var chipsHtml = '<span class="result-weapons-label">' + (isVictory ? '通关构筑' : '已成型武器') + '</span>';
        var unlockedCount = 0;
        for (var wi = 0; wi < wOrder.length; wi++) {
          var wKey = wOrder[wi];
          var wLv = state.weapons ? (state.weapons[wKey] || 0) : 0;
          if (wLv > highestWeaponLv) {
            highestWeaponLv = wLv;
          }
          if (wLv <= 0) {
            continue;
          }
          unlockedCount += 1;
          var wSpec = wCfg[wKey] || {};
          var isMaxW = wLv >= maxWLv;
          var lvStr = isMaxW ? 'MAX' : 'Lv.' + wLv;
          var borderCol = isMaxW ? '#FFD859' : (wSpec.accentColor || '#8AEBFF');
          chipsHtml +=
            '<span class="result-weapon-chip' + (isMaxW ? ' is-max' : '') + '" style="border-color:' + borderCol + '">' +
            (wSpec.shortName || wSpec.name || wKey) + ' <strong>' + lvStr + '</strong></span>';
        }
        var resSynCfg = Game.CONFIG.SYNERGIES;
        if (state.synergies && resSynCfg && resSynCfg.ORDER) {
          for (var rsi = 0; rsi < resSynCfg.ORDER.length; rsi++) {
            var rsk = resSynCfg.ORDER[rsi];
            if (state.synergies[rsk] && resSynCfg[rsk]) {
              chipsHtml += '<span class="result-weapon-chip is-synergy">' + resSynCfg[rsk].badgeText + '</span>';
            }
          }
        }
        resultWeaponsWrapEl.innerHTML = unlockedCount > 0 ? chipsHtml : '';
        resultWeaponsWrapEl.classList.toggle('is-hidden', unlockedCount === 0);
      }

      if (resultCodexBadgeEl) {
        var newEntries = (res && res.newCodexEntries && res.newCodexEntries.length) ? res.newCodexEntries : [];
        if (newEntries.length > 0) {
          var suffix = newEntries.length > 3 ? (' 等 ' + newEntries.length + ' 项') : '';
          resultCodexBadgeEl.textContent = '✨ 新图鉴点亮：' + newEntries.slice(0, 3).join(' · ') + suffix;
          resultCodexBadgeEl.classList.remove('is-hidden');
        } else {
          resultCodexBadgeEl.textContent = '';
          resultCodexBadgeEl.classList.add('is-hidden');
        }
      }

      if (resultQuestsWrapEl && Game.Main && Game.Main.getRetentionSummary) {
        var resRetSum = Game.Main.getRetentionSummary();
        resultQuestsWrapEl.innerHTML = buildDailyQuestsHtml(resRetSum, '今日挑战进度');
        resultQuestsWrapEl.classList.remove('is-hidden');
      }

      var bossActiveOnDefeat = !isVictory && !!(state.boss && state.boss.active && !state.boss.defeated);
      var bossRemPct = bossActiveOnDefeat
        ? Math.max(1, Math.ceil((state.boss.hp / Math.max(1, state.boss.maxHp)) * 100))
        : 0;
      var buildDiag = Game.Combat && Game.Combat.getBuildDiagnostics ? Game.Combat.getBuildDiagnostics(state) : null;
      var hasFormedBuild = !!(
        (buildDiag && (buildDiag.highTierWeaponCount >= 2 || buildDiag.totalWeaponLv >= 12)) ||
        highestWeaponLv >= 5
      );

      if (resultProgressHintEl) {
        if (isVictory) {
          resultProgressHintEl.classList.add('is-hidden');
          resultProgressHintEl.textContent = '';
        } else {
          var hintText = '';
          var curLv = state.progression ? state.progression.level : 1;
          var evoStages = Game.CONFIG.EVOLUTION_STAGES || [];
          var nextEvo = null;
          for (var ei = 0; ei < evoStages.length; ei++) {
            if (evoStages[ei].level > curLv) {
              nextEvo = evoStages[ei];
              break;
            }
          }
          if (bossActiveOnDefeat) {
            var phaseLabel = state.boss.phase >= 2 ? '二阶段' : '一阶段';
            var bossDealtPct = Math.max(0, 100 - bossRemPct);
            var nearKillPct = (Game.CONFIG.RESULT_REVIEW && Game.CONFIG.RESULT_REVIEW.BOSS_NEAR_KILL_PCT) || 20;
            var phase2Pct = (Game.CONFIG.RESULT_REVIEW && Game.CONFIG.RESULT_REVIEW.BOSS_PHASE2_PCT) || 50;
            if (bossRemPct <= nearKillPct) {
              hintText = '关底 Boss 仅剩 ' + bossRemPct + '% 血量（' + phaseLabel + '），只差最后一口气！';
            } else if (bossRemPct <= phase2Pct) {
              hintText = '已打掉 Boss ' + bossDealtPct + '% 血量（' + phaseLabel + '，剩余 ' + bossRemPct + '%），补强主力输出即可拿下！';
            } else if (hasFormedBuild) {
              hintText = '已消耗 Boss ' + bossDealtPct + '% 血量（剩余 ' + bossRemPct + '%），火力已成型，注意走位躲避冲锋！';
            } else {
              hintText = '已消耗 Boss ' + bossDealtPct + '% 血量（剩余 ' + bossRemPct + '%），主力武器等级不足。';
            }
          } else if (nextEvo) {
            hintText = '再升 ' + (nextEvo.level - curLv) + ' 级即可解锁【' + nextEvo.name + '】';
          } else if (state.boss && !state.boss.spawned) {
            var bossSpawnAt = Game.CONFIG.SPAWN.MATCH_DURATION - Game.CONFIG.BOSS.TRIGGER_REMAINING_SECONDS;
            var secsLeft = Math.max(1, Math.ceil(bossSpawnAt - state.elapsedTime));
            hintText = '距关底 Boss 登场仅差 ' + secsLeft + ' 秒';
          }
          resultProgressHintEl.textContent = hintText;
          resultProgressHintEl.classList.toggle('is-hidden', !hintText);
        }
      }

      if (resultAdviceTipEl) {
        if (isVictory) {
          resultAdviceTipEl.classList.add('is-hidden');
          resultAdviceTipEl.textContent = '';
        } else {
          var revCfg = Game.CONFIG.RESULT_REVIEW || {};
          var tips = revCfg.TIPS || {};
          var isPassiveTrap = !!(buildDiag && buildDiag.utilityPassiveLv >= Math.max(4, buildDiag.totalWeaponLv - 1));
          var adviceText = '';
          if (bossActiveOnDefeat) {
            if (bossRemPct <= (revCfg.BOSS_NEAR_KILL_PCT || 20)) {
              adviceText = tips.BOSS_NEAR_KILL || '';
            } else if (bossRemPct <= (revCfg.BOSS_PHASE2_PCT || 50)) {
              adviceText = tips.BOSS_PHASE2 || '';
            } else if (hasFormedBuild && tips.BOSS_PHASE1_SURVIVE) {
              adviceText = tips.BOSS_PHASE1_SURVIVE;
            } else if (isPassiveTrap && tips.PASSIVE_TRAP) {
              adviceText = tips.PASSIVE_TRAP;
            } else {
              adviceText = tips.BOSS_PHASE1 || '';
            }
          } else if ((state.elapsedTime || 0) < (revCfg.EARLY_DEFEAT_SECONDS || 60)) {
            adviceText = tips.EARLY_SWARM || '';
          } else if (isPassiveTrap && tips.PASSIVE_TRAP) {
            adviceText = tips.PASSIVE_TRAP;
          } else if (highestWeaponLv < (revCfg.LOW_WEAPON_MAX_LV || 3)) {
            adviceText = tips.UNFOCUSED_BUILD || '';
          } else {
            adviceText = tips.PRE_BOSS_SURVIVE || '';
          }
          resultAdviceTipEl.textContent = adviceText ? '复盘建议：' + adviceText : '';
          resultAdviceTipEl.classList.toggle('is-hidden', !adviceText);
        }
      }

      // v2.11 结算明示本局喵金币 + 商城绝学提示 + 保底天赋币 + 进度条
      if (resultNextUnlockEl && Game.Main && Game.Main.getRetentionSummary) {
        var nuSum = Game.Main.getRetentionSummary();
        var nuLines = [];
        var earnedGold = (res && res.goldEarned) || 0;
        var totalGoldRes = (state.meta && state.meta.gold) || 0;
        if (earnedGold > 0) {
          var shopSkillsRes = (Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKILLS) || [];
          var ownedRes = (state.meta && Array.isArray(state.meta.unlockedSkills)) ? state.meta.unlockedSkills : [];
          var nextBuyable = null;
          // v2.14 失败局绝不首推商城，仅通关第 2 关及以上时在次级抽屉温和提示
          if (isVictory && curStage >= 2) {
            for (var sbi = 0; sbi < shopSkillsRes.length; sbi++) {
              if (ownedRes.indexOf(shopSkillsRes[sbi].key) === -1 && totalGoldRes >= shopSkillsRes[sbi].price) {
                nextBuyable = shopSkillsRes[sbi];
                break;
              }
            }
          }
          var shopTipHtml = nextBuyable
            ? (' · <span class="nowrap-token">大厅商城可探索新流派</span>')
            : ('（余额 ' + totalGoldRes + '）');
          nuLines.push(
            '<div class="result-gold-gain">💰 本局获得 <span class="nowrap-token">+' + earnedGold + ' 喵金币</span>' + shopTipHtml + '</div>'
          );
        }
        var earnedCoins = (res && res.talentCoinsEarned) || 0;
        if (earnedCoins > 0) {
          var coinNote = isVictory ? '通关结算' : '失败局保底照发';
          nuLines.push(
            '<div class="result-talent-gain">🪙 本局获得 <span class="nowrap-token">+' + earnedCoins + ' 天赋币</span>（' + coinNote + '）</div>'
          );
        }
        if (nuSum.talents && nuSum.talents.nextMilestone) {
          var tm = nuSum.talents.nextMilestone;
          var coinDiff = Math.max(1, tm.coins - nuSum.talents.totalCoins);
          var tPct = Math.min(100, Math.round((nuSum.talents.totalCoins / Math.max(1, tm.coins)) * 100));
          nuLines.push(
            '<div class="next-unlock-row"><span>🪙 下一天赋<span class="nowrap-token">【' + tm.title + '】</span></span><strong class="nowrap-token">还差 ' + coinDiff + ' 币（' + nuSum.talents.totalCoins + '/' + tm.coins + '）</strong></div>' +
            '<div class="next-unlock-track"><div class="next-unlock-fill is-talent" style="width:' + tPct + '%"></div></div>'
          );
        } else if (nuSum.talents && nuSum.talents.totalCount > 0) {
          nuLines.push('<div class="next-unlock-row"><span>🪙 猫爪天赋树</span><strong class="nowrap-token">已全解锁（' + nuSum.talents.totalCoins + ' 币）</strong></div>');
        }
        var barPct = 0;
        if (nuSum.stars && nuSum.stars.nextMilestone) {
          var nm = nuSum.stars.nextMilestone;
          var starDiff = Math.max(1, nm.stars - nuSum.stars.totalStars);
          barPct = Math.min(100, Math.round((nuSum.stars.totalStars / Math.max(1, nm.stars)) * 100));
          nuLines.push(
            '<div class="next-unlock-row"><span>★ 下一天赋<span class="nowrap-token">【' + nm.title + '】</span></span><strong class="nowrap-token">还差 ' + starDiff + '★（' + nuSum.stars.totalStars + '/' + nm.stars + '）</strong></div>' +
            '<div class="next-unlock-track"><div class="next-unlock-fill" style="width:' + barPct + '%"></div></div>'
          );
        } else if (nuSum.stars) {
          nuLines.push('<div class="next-unlock-row"><span>★ 猫神殿星级天赋</span><strong class="nowrap-token">已全解锁 ' + nuSum.stars.totalStars + '/30★</strong></div>');
        }
        var nextStageNum = (stageInfo.stage || 1) + 1;
        var allStages = Game.CONFIG.STAGES || [];
        if (nextStageNum <= allStages.length) {
          var nextStSpec = allStages[nextStageNum - 1];
          var unlockedNext = state.meta && state.meta.maxUnlockedStage >= nextStageNum;
          nuLines.push(
            '<div class="next-unlock-sub">🔓 ' + (unlockedNext ? '已解锁下一关：' : '通关本关解锁：') +
            '<span class="nowrap-token">第 ' + nextStageNum + ' 关·' + (nextStSpec ? nextStSpec.arenaName : '') + '</span></div>'
          );
        }
        if (nuSum.nextSkinMilestone) {
          var sk = nuSum.nextSkinMilestone;
          var shardDiff = Math.max(1, sk.shards - (nuSum.catShards || 0));
          nuLines.push(
            '<div class="next-unlock-sub">🐾 外观【' + sk.title + '】：<span class="nowrap-token">还差 <strong>' + shardDiff + '</strong> 碎片（' + (nuSum.catShards || 0) + '/' + sk.shards + '）</span></div>'
          );
        }
        if (nuSum.codex) {
          var cNow = nuSum.codex.forms + nuSum.codex.maxWeapons + nuSum.codex.bosses;
          var cTot = nuSum.codex.formsTotal + nuSum.codex.maxWeaponsTotal + nuSum.codex.bossesTotal;
          var cRem = Math.max(0, cTot - cNow);
          if (cRem > 0) {
            nuLines.push('<div class="next-unlock-sub">📖 图鉴收藏：<span class="nowrap-token">' + cNow + '/' + cTot + '（还差 <strong>' + cRem + '</strong> 项）</span></div>');
          }
        }
        resultNextUnlockEl.innerHTML = nuLines.join('');
        resultNextUnlockEl.classList.toggle('is-hidden', nuLines.length === 0);
      }

      // v2.15 P2：结算翻倍激励位预留（默认关，严禁在未开启时显示）
      var doubleRewardEnabled = !!(Game.CONFIG.RESULT_INCENTIVE && Game.CONFIG.RESULT_INCENTIVE.DOUBLE_REWARD_ENABLED === true);
      if (resultDoubleBtnEl) {
        resultDoubleBtnEl.classList.toggle('is-hidden', !doubleRewardEnabled);
        resultDoubleBtnEl.disabled = !doubleRewardEnabled;
      }

      // 结算页可选赐福（v2.27 P0-1：开局赐福仅限每日前 3 局；未接广告 SDK 时展示纯免费领取文案，零广告字样）
      var hasBlessing = !!(res && res.blessingClaimed) || !!(state.meta && state.meta.pendingNextRunBlessing);
      var adSdkRes = isAdSdkActive();
      var copyRes = (Game.CONFIG && Game.CONFIG.UI_COPY) || {};
      var adFwRew = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_FRAMEWORK && Game.CONFIG.RETENTION.AD_FRAMEWORK.REWARDED) || {};
      var maxAdPerRun = (Game.CONFIG.RETENTION && Game.CONFIG.RETENTION.AD_POLICY && Game.CONFIG.RETENTION.AD_POLICY.MAX_REWARDED_PER_RUN) || 2;
      var adUsedNow = (state && state.combat && state.combat.rewardedAdsUsed) || 0;
      var dailyBlessMax = adFwRew.OPENING_BLESSING_DAILY_MAX_RUNS || 3;
      var monBless = (Game.Main && Game.Main.getMonetizationStatus) ? Game.Main.getMonetizationStatus() : null;
      var dailyRunsNow = monBless ? (monBless.dailyRunsCount || 0) : ((state && state.meta && state.meta.dailyRunsCount) || 0);
      var blessDailyOk = dailyRunsNow <= dailyBlessMax;
      var canShowBlessingAd = !hasBlessing && blessDailyOk && (!adSdkRes || adUsedNow < maxAdPerRun);
      if (resultBlessingBtnEl) {
        resultBlessingBtnEl.classList.toggle('is-hidden', !canShowBlessingAd);
        resultBlessingBtnEl.classList.remove('is-loading');
        resultBlessingBtnEl.disabled = !canShowBlessingAd;
        resultBlessingBtnEl.textContent = adSdkRes
          ? (copyRes.BLESSING_AD_BTN || '看广告领下局赐福：下局开局免费三选一')
          : (copyRes.BLESSING_FREE_BTN || '免费领下局赐福：下局开局免费三选一');
      }
      if (resultBlessingStatusEl) {
        resultBlessingStatusEl.classList.toggle('is-hidden', !hasBlessing);
      }
      // v2.25 P1-4：结算与战报弹窗期间自动隐藏 ?qa=1 测试加速条，绝不遮挡结算/分享界面
      if (qaAccelBarEl && qaModeEnabled) {
        qaAccelBarEl.classList.add('is-hidden');
      }

      if (nextStageBtnEl && restartBtnEl) {
        if (isVictory) {
          nextStageBtnEl.classList.remove('is-hidden');
          if (curStage < totalStages) {
            nextStageBtnEl.textContent = '进入下一关（第 ' + (curStage + 1) + ' 关）';
          } else {
            nextStageBtnEl.textContent = '重返第 1 关（全部 10 关已通关）';
          }
          restartBtnEl.className = 'secondary-btn';
          restartBtnEl.textContent = '重玩本关';
        } else {
          nextStageBtnEl.classList.add('is-hidden');
          restartBtnEl.className = 'primary-btn';
          restartBtnEl.textContent = '免费重试 · 一键再战';
        }
      }

      if (resultModalEl) {
        resultModalEl.classList.remove('is-hidden');
      }

      // 结算页 0.65s 防连点保护：杜绝连续点击瞬间跳过通关星级与失败复盘提示
      clearResultInputGuard();
      var resGuardSec = (Game.CONFIG.UI_QUEUE && Game.CONFIG.UI_QUEUE.RESULT_INPUT_GUARD_SECONDS) || 0.65;
      if (resGuardSec > 0) {
        resultInputGuardUntil = Date.now() + Math.round(resGuardSec * 1000);
        if (resultModalEl) {
          resultModalEl.classList.add('is-result-guarded');
        }
        resultInputGuardTimerId = window.setTimeout(function () {
          clearResultInputGuard();
        }, Math.round(resGuardSec * 1000));
      }
    },

    refreshResultQuests: function (state) {
      lastUiStateRef = state;
      if (resultQuestsWrapEl && Game.Main && Game.Main.getRetentionSummary) {
        var resRetSum = Game.Main.getRetentionSummary();
        resultQuestsWrapEl.innerHTML = buildDailyQuestsHtml(resRetSum, '今日挑战进度');
      }
      if (resultAtkEl) {
        var atkPctR = getAtkBonusPct(state);
        var capStrQ = isAtkAtCap(state)
          ? '<span class="nowrap-token">（已封顶·溢出转碎片）</span>'
          : '<span class="nowrap-token">（已首通 ' + (state.meta ? state.meta.clearedStageCount : 0) + ' 关）</span>';
        var resShardsQ = (state && state.result && state.result.shardsEarned) || 0;
        var shardPartQ = resShardsQ > 0
          ? ' · <span class="nowrap-token">战利品 +' + resShardsQ + ' 碎片</span>'
          : '';
        resultAtkEl.innerHTML = '<span class="nowrap-token">攻击加成 +' + atkPctR + '%</span>' + capStrQ + shardPartQ;
      }
      var res = state && state.result;
      var hasBlessing = !!(res && res.blessingClaimed) || !!(state && state.meta && state.meta.pendingNextRunBlessing);
      if (resultBlessingBtnEl) {
        resultBlessingBtnEl.classList.toggle('is-hidden', hasBlessing);
        resultBlessingBtnEl.disabled = hasBlessing;
      }
      if (resultBlessingStatusEl) {
        resultBlessingStatusEl.classList.toggle('is-hidden', !hasBlessing);
      }
    },

    hideResultModal: function () {
      clearResultInputGuard();
      if (blessingTimerId) {
        window.clearTimeout(blessingTimerId);
        blessingTimerId = 0;
      }
      blessingLoading = false;
      if (resultModalEl) {
        resultModalEl.classList.add('is-hidden');
      }
      if (qaAccelBarEl && qaModeEnabled && readyModalEl && readyModalEl.classList.contains('is-hidden')) {
        qaAccelBarEl.classList.remove('is-hidden');
      }
    }
  };
})(window.Game = window.Game || {});
