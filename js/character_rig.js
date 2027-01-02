(function (Game) {
  'use strict';

  /**
   * 动漫赛璐璐 1×4 横向序列帧渲染模块（全 10 关生态映射 + 按关懒加载 + 切换释放离屏缓存）：
   * - 启动仅预加载主角 Lv.1（cat_lv1）；进入关卡准备页或切关时，仅加载当前关 3 种小怪（严禁启动全量加载 20 张怪物图）
   * - 当前关 Boss 与主角高阶形态（cat_lv5 / cat_lv10 / cat_lv15）在正式进入战斗后后台异步错峰加载
   * - 切换不同生态/变体关卡时，立即释放上一关的离屏受击剪影与变体着色画布（防低端真机内存堆积）
   * - 第 3 关（猩红斗兽场）零新增包体：复用 shadow 套系并在 onload 时一次性离屏烘焙猩红暖色调变体（零 ctx.filter / 零 getImageData）
   * - 第 2 关（幽影回廊）零新增包体：叠加轻量暗紫精英外光晕（高密度/lowPerfMode 下自动省略保 60 FPS）
   */
  var TWO_PI = Math.PI * 2;
  var HERO_KEYS = ['cat_lv1', 'cat_lv5', 'cat_lv10', 'cat_lv15'];
  var HERO_LAZY_ORDER = ['cat_lv5', 'cat_lv10', 'cat_lv15'];
  var MOB_KEYS = ['swarm', 'charger', 'tank'];
  var ENEMY_KEYS = ['swarm', 'charger', 'tank', 'boss'];

  var heroSlots = null;
  var enemySlots = null;
  var skinSlots = {};
  var skinWeaponSlots = {};
  var skinLazyScheduled = {};
  var equippedSkinId = 'default';
  var initialized = false;
  var heroLazyScheduled = false;
  var activeStageNum = 0;
  var activeThemeKey = '';
  var activeVariantKey = null;
  var activeCacheKey = '';
  var stageLoadGeneration = 0;
  var bossLazyTimerId = 0;
  var evictionsCount = 0;

  function getSheetCfg() {
    return Game.CONFIG.SPRITE_SHEETS;
  }

  function getSkinSpecById(skinId) {
    if (!skinId || skinId === 'default') {
      return null;
    }
    var skins = (Game.CONFIG && Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
    for (var i = 0; i < skins.length; i++) {
      if (skins[i] && skins[i].id === skinId && !skins[i].isDefault) {
        return skins[i];
      }
    }
    return null;
  }

  function ensureSkinSlots(skinId) {
    var skinSpec = getSkinSpecById(skinId);
    if (!skinSpec) {
      return null;
    }
    if (skinSlots[skinId]) {
      return skinSlots[skinId];
    }
    var cfg = getSheetCfg();
    var assets = (cfg && cfg.ASSETS) || {};
    var paths = skinSpec.stagePaths || [];
    var arr = [];
    for (var i = 0; i < HERO_KEYS.length; i++) {
      var baseSpec = assets[HERO_KEYS[i]] || assets.cat_lv1;
      var tierPath = paths[i] || paths[0] || skinSpec.previewPath || (baseSpec ? baseSpec.path : '');
      arr.push({
        key: skinId + '_lv' + i,
        skinId: skinId,
        tierIdx: i,
        isSkinSlot: true,
        path: tierPath,
        spec: baseSpec,
        variantKey: null,
        lazy: i > 0,
        img: null,
        loading: false,
        loaded: false,
        failed: false,
        flashCanvas: null,
        tintedCanvas: null,
        outlineCanvas: null,
        frameW: 0,
        frameH: 0,
        flashBytes: 0,
        tintedBytes: 0,
        outlineBytes: 0
      });
    }
    skinSlots[skinId] = arr;
    return arr;
  }

  function ensureSkinTierLoaded(skinId, stageIdx) {
    var arr = ensureSkinSlots(skinId);
    if (!arr) {
      return null;
    }
    var idx = stageIdx < 0 ? 0 : (stageIdx >= arr.length ? arr.length - 1 : stageIdx);
    var slot = arr[idx];
    if (slot && !slot.loaded && !slot.loading && !slot.failed) {
      startLoadSlot(slot);
    }
    return slot;
  }

  function ensureSkinWeaponLoaded(skinId) {
    var skinSpec = getSkinSpecById(skinId);
    if (!skinSpec || !skinSpec.weaponSheetPath) {
      return null;
    }
    var wSlot = skinWeaponSlots[skinId];
    if (!wSlot) {
      wSlot = {
        skinId: skinId,
        path: skinSpec.weaponSheetPath,
        img: null,
        outlineCanvas: null,
        loading: false,
        loaded: false,
        failed: false,
        retryCount: 0,
        frameW: 96,
        frameH: 96
      };
      skinWeaponSlots[skinId] = wSlot;
    }
    if (wSlot.loaded || wSlot.loading || wSlot.failed) {
      return wSlot;
    }
    wSlot.loading = true;
    var wImg = new Image();
    wSlot.img = wImg;
    wImg.onload = function () {
      if (wImg.naturalWidth > 0 && wImg.naturalHeight > 0) {
        wSlot.frameW = Math.floor(wImg.naturalWidth / 3);
        wSlot.frameH = wImg.naturalHeight;
        // onload 一次性离屏烘焙亮边衬底（零每帧 ctx.filter / 零 shadowBlur），深浅地形均清晰锐利
        try {
          var ww = wImg.naturalWidth;
          var wh = wImg.naturalHeight;
          var woc = document.createElement('canvas');
          woc.width = ww;
          woc.height = wh;
          var woctx = woc.getContext('2d');
          if (woctx) {
            var wsil = document.createElement('canvas');
            wsil.width = ww;
            wsil.height = wh;
            var wsctx = wsil.getContext('2d');
            if (wsctx) {
              wsctx.drawImage(wImg, 0, 0);
              wsctx.globalCompositeOperation = 'source-in';
              wsctx.fillStyle = '#FFF7D4';
              wsctx.fillRect(0, 0, ww, wh);
              var wDirs = [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]];
              for (var wdi = 0; wdi < wDirs.length; wdi++) {
                woctx.drawImage(wsil, wDirs[wdi][0], wDirs[wdi][1]);
              }
              woctx.drawImage(wImg, 0, 0);
              wSlot.outlineCanvas = woc;
            }
          }
        } catch (errWpn) {
          wSlot.outlineCanvas = null;
        }
        wSlot.loaded = true;
        wSlot.loading = false;
        notifyRedraw();
      }
    };
    wImg.onerror = function () {
      wSlot.loading = false;
      wSlot.failed = true;
    };
    wImg.src = wSlot.path;
    return wSlot;
  }

  function drawSkinOrbitWeapon(c, skinId, wpnTierIdx, drawSize, useRawImg) {
    var wSlot = ensureSkinWeaponLoaded(skinId);
    if (!wSlot || !wSlot.loaded) {
      return false;
    }
    var src = useRawImg ? (wSlot.img || wSlot.outlineCanvas) : (wSlot.outlineCanvas || wSlot.img);
    if (!src) {
      return false;
    }
    var tier = wpnTierIdx < 0 ? 0 : (wpnTierIdx > 2 ? 2 : wpnTierIdx);
    var fw = wSlot.frameW || 96;
    var fh = wSlot.frameH || 96;
    // 局部 -X 为刀柄端（朝向主角）、+X 为刀尖端（径向朝外刺出）
    c.drawImage(
      src,
      tier * fw, 0, fw, fh,
      -drawSize * 0.46, -drawSize * 0.5, drawSize, drawSize
    );
    return true;
  }

  function setEquippedSkin(skinId) {
    var resolved = getSkinSpecById(skinId) ? skinId : 'default';
    equippedSkinId = resolved;
    if (resolved !== 'default') {
      // 未穿戴皮肤零预加载；仅穿戴后懒加载该皮肤 1 阶与专属 3 阶环绕武器图（高阶在开战/变身时再加载）
      ensureSkinTierLoaded(resolved, 0);
      ensureSkinWeaponLoaded(resolved);
    }
    notifyRedraw();
    return equippedSkinId;
  }

  function getStageEntry(stageNum) {
    var stages = (Game.CONFIG && Game.CONFIG.STAGES) || [];
    var idx = (stageNum || 1) - 1;
    if (idx < 0) idx = 0;
    if (idx >= stages.length) idx = stages.length - 1;
    return stages[idx] || null;
  }

  function getVariantSpec(variantKey) {
    var cfg = getSheetCfg();
    if (!variantKey || !cfg || !cfg.STAGE_VARIANTS) {
      return null;
    }
    return cfg.STAGE_VARIANTS[variantKey] || null;
  }

  function notifyRedraw() {
    if (Game.Main && Game.Main.requestRedraw) {
      Game.Main.requestRedraw();
    }
  }

  /**
   * 仅在单张贴图 onload 时执行一次：预烘焙与原图等大的紧凑受击闪光剪影条（source-atop，零 getImageData）
   */
  function bakeFlashSilhouetteStrip(img, hitTint) {
    var w = img.naturalWidth;
    var h = img.naturalHeight;
    var flashCanvas = document.createElement('canvas');
    flashCanvas.width = w;
    flashCanvas.height = h;
    var fc = flashCanvas.getContext('2d');
    fc.drawImage(img, 0, 0, w, h);
    fc.globalCompositeOperation = 'source-atop';
    fc.fillStyle = hitTint;
    fc.fillRect(0, 0, w, h);
    fc.globalCompositeOperation = 'source-over';
    return {
      flashCanvas: flashCanvas,
      bytes: w * h * 4
    };
  }

  /**
   * 仅在 onload 时执行一次：为第 3 关（猩红斗兽场）烘焙零新增包体的偏猩红暖色调变体（零 ctx.filter / 零 getImageData）
   */
  function bakeTintedSpriteStrip(img, variantSpec) {
    var w = img.naturalWidth;
    var h = img.naturalHeight;
    var tintCanvas = document.createElement('canvas');
    tintCanvas.width = w;
    tintCanvas.height = h;
    var tc = tintCanvas.getContext('2d');
    tc.drawImage(img, 0, 0, w, h);
    tc.globalCompositeOperation = 'source-atop';
    if (variantSpec.tintColor) {
      tc.fillStyle = variantSpec.tintColor;
      tc.fillRect(0, 0, w, h);
    }
    if (variantSpec.rimHighlightColor) {
      tc.fillStyle = variantSpec.rimHighlightColor;
      tc.fillRect(0, 0, w, h);
    }
    tc.globalCompositeOperation = 'source-over';
    return {
      tintedCanvas: tintCanvas,
      bytes: w * h * 4
    };
  }

  function releaseSlotResources(slot) {
    if (!slot) {
      return;
    }
    if (slot.img) {
      slot.img.onload = null;
      slot.img.onerror = null;
      try {
        slot.img.src = '';
      } catch (err) {
        // ignore
      }
      slot.img = null;
    }
    if (slot.flashCanvas) {
      slot.flashCanvas.width = 0;
      slot.flashCanvas.height = 0;
      slot.flashCanvas = null;
    }
    if (slot.tintedCanvas) {
      slot.tintedCanvas.width = 0;
      slot.tintedCanvas.height = 0;
      slot.tintedCanvas = null;
    }
    if (slot.outlineCanvas) {
      slot.outlineCanvas.width = 0;
      slot.outlineCanvas.height = 0;
      slot.outlineCanvas = null;
    }
    slot.flashBytes = 0;
    slot.tintedBytes = 0;
    slot.outlineBytes = 0;
    slot.loading = false;
    slot.loaded = false;
    slot.failed = false;
  }

  function clearBossLazyTimer() {
    if (bossLazyTimerId) {
      window.clearTimeout(bossLazyTimerId);
      bossLazyTimerId = 0;
    }
  }

  function releaseEnemyStageCache() {
    clearBossLazyTimer();
    stageLoadGeneration += 1;
    if (!enemySlots) {
      return;
    }
    var hadAllocated = false;
    for (var i = 0; i < ENEMY_KEYS.length; i++) {
      var k = ENEMY_KEYS[i];
      if (enemySlots[k]) {
        if (enemySlots[k].img || enemySlots[k].flashCanvas || enemySlots[k].tintedCanvas) {
          hadAllocated = true;
        }
        releaseSlotResources(enemySlots[k]);
      }
    }
    enemySlots = null;
    activeThemeKey = '';
    activeVariantKey = null;
    activeCacheKey = '';
    if (hadAllocated) {
      evictionsCount += 1;
    }
  }

  function startLoadSlot(slot, expectedGen) {
    if (!slot || slot.loading || slot.loaded || slot.failed || !slot.path) {
      return;
    }
    var cfg = getSheetCfg();
    var frameCount = cfg.FRAME_COUNT || 4;
    var hitTint = slot.spec.isHero ? cfg.HERO_HIT_FLASH_TINT : cfg.MONSTER_HIT_FLASH_TINT;
    var variantSpec = !slot.spec.isHero ? getVariantSpec(slot.variantKey) : null;

    slot.loading = true;
    slot.retryCount = slot.retryCount || 0;
    var img = new Image();
    slot.img = img;

    img.onload = function () {
      if (expectedGen !== undefined && expectedGen !== stageLoadGeneration) {
        return;
      }
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        slot.frameW = Math.floor(img.naturalWidth / frameCount);
        slot.frameH = img.naturalHeight;
        try {
          var baked = bakeFlashSilhouetteStrip(img, hitTint);
          slot.flashCanvas = baked.flashCanvas;
          slot.flashBytes = baked.bytes;
        } catch (err) {
          slot.flashCanvas = null;
          slot.flashBytes = 0;
        }
        // v2.6 主角一次性离屏预烘焙双层高对比亮金外描边（零每帧 ctx.filter / 零 shadowBlur），满屏 Lv.6+ 一眼辨识猫身
        if (slot.spec && slot.spec.isHero) {
          try {
            var ow = img.naturalWidth;
            var oh = img.naturalHeight;
            var oc = document.createElement('canvas');
            oc.width = ow;
            oc.height = oh;
            var octx = oc.getContext('2d');
            if (octx) {
              var silC = document.createElement('canvas');
              silC.width = ow;
              silC.height = oh;
              var sctx = silC.getContext('2d');
              if (sctx) {
                sctx.drawImage(img, 0, 0);
                sctx.globalCompositeOperation = 'source-in';
                sctx.fillStyle = '#FFF6CE';
                sctx.fillRect(0, 0, ow, oh);
                var off = Math.max(2, Math.round(slot.frameW * 0.032));
                var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]];
                for (var di = 0; di < dirs.length; di++) {
                  octx.drawImage(silC, dirs[di][0] * off, dirs[di][1] * off);
                }
                octx.drawImage(img, 0, 0);
                slot.outlineCanvas = oc;
              }
            }
          } catch (errHero) {
            slot.outlineCanvas = null;
          }
        }
        if (variantSpec && variantSpec.mode === 'offscreen_tint') {
          try {
            var tinted = bakeTintedSpriteStrip(img, variantSpec);
            slot.tintedCanvas = tinted.tintedCanvas;
            slot.tintedBytes = tinted.bytes;
          } catch (err2) {
            slot.tintedCanvas = null;
            slot.tintedBytes = 0;
          }
        }
        // v2.16 P1-5：小怪 onload 一次性离屏烘焙高亮度外描边（熔岩/虚空暗地专属提亮描边色，零每帧 ctx.filter）
        var themeOverrides = cfg.THEME_ENEMY_OUTLINE_OVERRIDES && activeThemeKey ? cfg.THEME_ENEMY_OUTLINE_OVERRIDES[activeThemeKey] : null;
        var enemyOutlineCol = (themeOverrides && themeOverrides[slot.key]) || (cfg.ENEMY_OUTLINE_COLORS && cfg.ENEMY_OUTLINE_COLORS[slot.key]);
        if (slot.spec && !slot.spec.isHero && cfg.ENEMY_OUTLINE_ENABLED !== false && enemyOutlineCol) {
          try {
            var baseSrcE = slot.tintedCanvas || img;
            var eow = img.naturalWidth;
            var eoh = img.naturalHeight;
            var eoc = document.createElement('canvas');
            eoc.width = eow;
            eoc.height = eoh;
            var eoctx = eoc.getContext('2d');
            if (eoctx) {
              var esil = document.createElement('canvas');
              esil.width = eow;
              esil.height = eoh;
              var esctx = esil.getContext('2d');
              if (esctx) {
                esctx.drawImage(baseSrcE, 0, 0);
                esctx.globalCompositeOperation = 'source-in';
                esctx.fillStyle = enemyOutlineCol;
                esctx.fillRect(0, 0, eow, eoh);
                var eOff = Math.max(2, Math.round(slot.frameW * (cfg.ENEMY_OUTLINE_OFFSET_RATIO || 0.032)));
                var eDirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]];
                for (var edi = 0; edi < eDirs.length; edi++) {
                  eoctx.drawImage(esil, eDirs[edi][0] * eOff, eDirs[edi][1] * eOff);
                }
                eoctx.drawImage(baseSrcE, 0, 0);
                slot.outlineCanvas = eoc;
                slot.outlineBytes = eow * eoh * 4;
              }
            }
          } catch (errEnemyOut) {
            slot.outlineCanvas = null;
            slot.outlineBytes = 0;
          }
        }
        slot.loaded = true;
        slot.loading = false;
        if (slot.key === 'cat_lv1' || (slot.isSkinSlot && slot.tierIdx === 0)) {
          notifyRedraw();
        }
      }
    };

    img.onerror = function () {
      if (expectedGen !== undefined && expectedGen !== stageLoadGeneration) {
        return;
      }
      slot.loading = false;
      if ((slot.retryCount || 0) < 2) {
        slot.retryCount = (slot.retryCount || 0) + 1;
        var retryDelay = 700 * slot.retryCount;
        window.setTimeout(function () {
          if (expectedGen !== undefined && expectedGen !== stageLoadGeneration) {
            return;
          }
          if (!slot.loaded && !slot.failed) {
            startLoadSlot(slot, expectedGen);
          }
        }, retryDelay);
        return;
      }
      slot.failed = true;
    };

    var suffix = slot.retryCount > 0 ? ((slot.path.indexOf('?') >= 0 ? '&r=' : '?r=') + slot.retryCount) : '';
    img.src = slot.path + suffix;
  }

  function initSpriteRegistry() {
    if (initialized && heroSlots) {
      return heroSlots;
    }
    initialized = true;
    heroSlots = {};

    var cfg = getSheetCfg();
    var assets = cfg.ASSETS;

    // 启动仅注册并预加载主角 cat_lv1；高阶主角进战后懒加载；怪物全部交由 prepareStage 按当前关懒加载
    for (var i = 0; i < HERO_KEYS.length; i++) {
      var key = HERO_KEYS[i];
      var spec = assets[key];
      if (!spec) {
        continue;
      }
      var slot = {
        key: key,
        path: spec.path,
        spec: spec,
        variantKey: null,
        lazy: !!spec.lazy,
        img: null,
        loading: false,
        loaded: false,
        failed: false,
        flashCanvas: null,
        tintedCanvas: null,
        frameW: 0,
        frameH: 0,
        flashBytes: 0,
        tintedBytes: 0
      };
      heroSlots[key] = slot;

      if (!slot.lazy) {
        startLoadSlot(slot);
      }
    }

    return heroSlots;
  }

  /**
   * 关卡准备页/切关时调用：释放上一关敌人离屏缓存，并仅加载当前关 3 种小怪（不提前加载 Boss）
   */
  function prepareStage(stageNum) {
    if (!heroSlots) {
      initSpriteRegistry();
    }
    var stageEntry = getStageEntry(stageNum);
    var resolvedStage = stageEntry ? stageEntry.stage : (stageNum || 1);
    var themeKey = (stageEntry && stageEntry.enemyTheme) || 'shadow';
    var variantKey = (stageEntry && stageEntry.enemyVariant) || null;
    var nextCacheKey = themeKey + '|' + (variantKey || '');

    activeStageNum = resolvedStage;

    if (enemySlots && activeCacheKey === nextCacheKey) {
      // 同套系/同变体直接复用已加载小怪缓存，仅确保 3 种小怪处于加载态（不提前触发 Boss）
      for (var mi = 0; mi < MOB_KEYS.length; mi++) {
        var existingMob = enemySlots[MOB_KEYS[mi]];
        if (existingMob && !existingMob.loaded && !existingMob.loading && !existingMob.failed) {
          startLoadSlot(existingMob, stageLoadGeneration);
        }
      }
      return;
    }

    releaseEnemyStageCache();

    var cfg = getSheetCfg();
    var baseAssets = cfg.ASSETS;
    var themes = cfg.ENEMY_THEMES || {};
    var themePaths = themes[themeKey] || themes.shadow || {};

    activeThemeKey = themeKey;
    activeVariantKey = variantKey;
    activeCacheKey = nextCacheKey;
    enemySlots = {};

    var gen = stageLoadGeneration;
    for (var i = 0; i < ENEMY_KEYS.length; i++) {
      var eKey = ENEMY_KEYS[i];
      var baseSpec = baseAssets[eKey];
      var path = themePaths[eKey] || (baseSpec ? baseSpec.path : '');
      enemySlots[eKey] = {
        key: eKey,
        path: path,
        spec: baseSpec,
        variantKey: (eKey === 'boss' && (themeKey === 'crimson' || themeKey === 'phantom')) ? null : variantKey,
        lazy: eKey === 'boss',
        img: null,
        loading: false,
        loaded: false,
        failed: false,
        flashCanvas: null,
        tintedCanvas: null,
        frameW: 0,
        frameH: 0,
        flashBytes: 0,
        tintedBytes: 0
      };
    }

    // 准备页/进关瞬间仅加载该关 3 种小怪；Boss 留待正式开战后后台异步加载
    for (var m = 0; m < MOB_KEYS.length; m++) {
      startLoadSlot(enemySlots[MOB_KEYS[m]], gen);
    }
  }

  /**
   * 正式进入战斗后后台错峰加载主角高阶形态（默认 cat_lv5/10/15，或已穿戴皮肤的 2~4 阶变身图）
   */
  function scheduleHeroLazyLoads() {
    if (!heroSlots) {
      initSpriteRegistry();
    }
    var cfg = getSheetCfg();
    var baseDelay = cfg.LAZY_LOAD_START_DELAY_MS !== undefined ? cfg.LAZY_LOAD_START_DELAY_MS : 800;
    var stagger = cfg.LAZY_LOAD_STAGGER_MS !== undefined ? cfg.LAZY_LOAD_STAGGER_MS : 450;

    if (equippedSkinId && equippedSkinId !== 'default') {
      if (!skinLazyScheduled[equippedSkinId]) {
        skinLazyScheduled[equippedSkinId] = true;
        var activeSkin = equippedSkinId;
        ensureSkinSlots(activeSkin);
        for (var si = 1; si < HERO_KEYS.length; si++) {
          (function (sId, tIdx, delayMs) {
            var triggerSkin = function () {
              ensureSkinTierLoaded(sId, tIdx);
            };
            window.setTimeout(function () {
              if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(triggerSkin, { timeout: 1000 });
              } else {
                triggerSkin();
              }
            }, delayMs);
          })(activeSkin, si, baseDelay + (si - 1) * stagger);
        }
      }
      return;
    }

    if (heroLazyScheduled) {
      return;
    }
    heroLazyScheduled = true;

    for (var i = 0; i < HERO_LAZY_ORDER.length; i++) {
      (function (assetKey, delayMs) {
        var trigger = function () {
          var s = heroSlots && heroSlots[assetKey];
          if (s && !s.loaded && !s.loading && !s.failed) {
            startLoadSlot(s);
          }
        };
        window.setTimeout(function () {
          if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(trigger, { timeout: 1000 });
          } else {
            trigger();
          }
        }, delayMs);
      })(HERO_LAZY_ORDER[i], baseDelay + i * stagger);
    }
  }

  /**
   * 正式进入战斗后后台异步加载当前关 Boss 贴图（同时确保高阶主角已排队）
   */
  function scheduleStageBossLazyLoad() {
    scheduleHeroLazyLoads();
    if (!enemySlots) {
      prepareStage(activeStageNum || 1);
    }
    clearBossLazyTimer();
    var bossSlot = enemySlots && enemySlots.boss;
    if (!bossSlot || bossSlot.loaded || bossSlot.loading || bossSlot.failed) {
      return;
    }

    var cfg = getSheetCfg();
    var delayMs = cfg.BOSS_LAZY_LOAD_DELAY_MS !== undefined ? cfg.BOSS_LAZY_LOAD_DELAY_MS : 1200;
    var gen = stageLoadGeneration;

    bossLazyTimerId = window.setTimeout(function () {
      bossLazyTimerId = 0;
      var trigger = function () {
        if (gen !== stageLoadGeneration || !enemySlots || !enemySlots.boss) {
          return;
        }
        var b = enemySlots.boss;
        if (!b.loaded && !b.loading && !b.failed) {
          startLoadSlot(b, gen);
        }
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(trigger, { timeout: 1000 });
      } else {
        trigger();
      }
    }, delayMs);
  }

  function ensureHeroSlotLoading(key) {
    if (!heroSlots) {
      initSpriteRegistry();
    }
    var slot = heroSlots[key];
    if (slot && !slot.loaded && !slot.loading && !slot.failed) {
      startLoadSlot(slot);
    }
    return slot;
  }

  function ensureEnemySlotLoading(key) {
    if (!enemySlots) {
      prepareStage(activeStageNum || 1);
    }
    var slot = enemySlots && enemySlots[key];
    if (slot && !slot.loaded && !slot.loading && !slot.failed) {
      startLoadSlot(slot, stageLoadGeneration);
    }
    return slot;
  }

  /**
   * 通用单帧裁剪绘制：anchor 位于 (0, 0)，水平居中、脚底对齐 anchorY
   */
  function drawSpriteFrame(c, slot, frameIdx, drawW, drawH, useFlash) {
    if (!slot || !slot.loaded) {
      return false;
    }
    var src = useFlash
      ? (slot.flashCanvas || slot.outlineCanvas || slot.tintedCanvas || slot.img)
      : (slot.outlineCanvas || slot.tintedCanvas || slot.img);
    if (!src) {
      return false;
    }
    var fw = slot.frameW;
    var fh = slot.frameH;
    var anchorY = slot.spec.anchorY || 0.90;

    c.drawImage(
      src,
      frameIdx * fw, 0, fw, fh,
      -drawW * 0.5, -drawH * anchorY, drawW, drawH
    );
    return true;
  }

  /**
   * 主角 4 阶橘猫（或穿戴皮肤 4 阶形态）序列帧绘制：
   * 若高阶贴图仍在后台解码或尚未部署，平滑回退至同款皮肤最近已加载低阶并按目标阶体型尺寸绘制，杜绝隐身帧或串皮
   */
  function drawHero(c, stageIdx, animState) {
    if (!heroSlots) {
      initSpriteRegistry();
    }
    var cfg = getSheetCfg();
    var idx = stageIdx < 0 ? 0 : (stageIdx >= HERO_KEYS.length ? HERO_KEYS.length - 1 : stageIdx);
    var targetSpec = (cfg && cfg.ASSETS && cfg.ASSETS[HERO_KEYS[idx]]) || (cfg && cfg.ASSETS && cfg.ASSETS.cat_lv1);
    var slot = null;

    if (equippedSkinId && equippedSkinId !== 'default') {
      var sArr = ensureSkinSlots(equippedSkinId);
      if (sArr) {
        slot = ensureSkinTierLoaded(equippedSkinId, idx);
        if (!slot || !slot.loaded) {
          for (var sfb = idx - 1; sfb >= 0; sfb--) {
            var skinFallback = sArr[sfb];
            if (skinFallback && skinFallback.loaded) {
              slot = skinFallback;
              break;
            }
          }
        }
      }
    }

    if (!slot || !slot.loaded) {
      slot = ensureHeroSlotLoading(HERO_KEYS[idx]);
      if (!slot || !slot.loaded) {
        for (var fb = idx - 1; fb >= 0; fb--) {
          var fallbackSlot = heroSlots[HERO_KEYS[fb]];
          if (fallbackSlot && fallbackSlot.loaded) {
            slot = fallbackSlot;
            break;
          }
        }
      }
    }

    if (!slot || !slot.loaded) {
        // v2.8 缺图矢量兜底：即使贴图首屏未加载完或弱网失败，也必须绘出清晰粗描边橘猫轮廓，绝不出现「只剩光圈」
        var fbScale = 1 + idx * 0.14;
        var fbHurt = !!(animState && animState.isHurtFlash);
        c.save();
        c.scale(fbScale, fbScale);
        // 高对比亮金外描边轮廓
        c.strokeStyle = fbHurt ? '#FF6B7B' : '#FFF6CE';
        c.lineWidth = 4.5;
        c.fillStyle = fbHurt ? '#FF8A96' : '#F49833';
        // 身体
        c.beginPath();
        c.ellipse(0, -18, 15, 13, 0, 0, TWO_PI);
        c.stroke();
        c.fill();
        // 头部 + 双猫耳
        c.beginPath();
        c.moveTo(-14, -36);
        c.lineTo(-16, -52);
        c.lineTo(-4, -42);
        c.lineTo(4, -42);
        c.lineTo(16, -52);
        c.lineTo(14, -36);
        c.closePath();
        c.stroke();
        c.fill();
        c.beginPath();
        c.ellipse(0, -33, 17, 14, 0, 0, TWO_PI);
        c.stroke();
        c.fill();
        // 奶油肚皮与双眼
        c.fillStyle = '#FFF2D6';
        c.beginPath();
        c.ellipse(0, -16, 9, 7, 0, 0, TWO_PI);
        c.fill();
        c.fillStyle = '#24140D';
        c.beginPath();
        c.arc(-6, -34, 2.6, 0, TWO_PI);
        c.arc(6, -34, 2.6, 0, TWO_PI);
        c.fill();
        c.restore();
        return;
    }

    var spec = targetSpec || slot.spec;
    var frameCount = cfg.FRAME_COUNT || 4;
    var frameIdx;
    var isCustomSkin = !!(equippedSkinId && equippedSkinId !== 'default');
    var skinSpecCur = isCustomSkin ? getSkinSpecById(equippedSkinId) : null;

    if (animState && animState.moveBlend > 0.08) {
      var phaseFactor = (cfg.HERO_WALK_PHASE_TO_FRAME || 0.92) * (isCustomSkin ? (cfg.SKIN_WALK_PHASE_MULT || 1.32) : 1.0);
      frameIdx = Math.floor(Math.abs(animState.walkPhase) * phaseFactor) % frameCount;
    } else if (spec.alwaysAnimate && animState) {
      frameIdx = Math.floor(Math.abs(animState.idleTime) * (cfg.HERO_FLY_IDLE_FPS || 5.2)) % frameCount;
    } else {
      frameIdx = spec.idleFrame !== undefined ? spec.idleFrame : 0;
    }

    var drawSize = (skinSpecCur && skinSpecCur.stageDrawSizes && skinSpecCur.stageDrawSizes[idx])
      ? skinSpecCur.stageDrawSizes[idx]
      : spec.drawSize;
    var isHurt = !!(animState && animState.isHurtFlash);
    drawSpriteFrame(c, slot, frameIdx, drawSize, drawSize, isHurt);
  }

  /**
   * 3 类小怪原生 drawImage 极速切帧绘制（自动按当前关生态套系 + 变体绘制）
   * - 严禁每帧使用 ctx.filter 或临时 canvas：受击切换预烘焙纯白剪影条，第 3 关切换一次性烘焙猩红条
   */
  function drawBakedMonster(c, typeKey, x, y, facingSign, animPhase, scaleW, scaleH, isHitFlash, isCrouchWindup, state) {
    if (!enemySlots) {
      prepareStage(activeStageNum || 1);
    }
    var slot = enemySlots && enemySlots[typeKey];
    if (!slot || !slot.loaded) {
      // v2.8 敌人缺图矢量兜底轮廓（按小怪/冲锋/坦克配色区分）
      var fbR = typeKey === 'tank' ? 20 : (typeKey === 'charger' ? 16 : 12);
      c.save();
      c.translate(x, y - fbR * 0.9);
      c.scale(facingSign < 0 ? -scaleW : scaleW, scaleH);
      c.fillStyle = isHitFlash ? '#FFFFFF' : (typeKey === 'tank' ? '#7E6B42' : (typeKey === 'charger' ? '#B93E3E' : '#583A7A'));
      c.strokeStyle = '#181022';
      c.lineWidth = 2.4;
      c.beginPath();
      c.arc(0, 0, fbR, 0, TWO_PI);
      c.fill();
      c.stroke();
      c.fillStyle = '#FFE066';
      c.beginPath();
      c.arc(fbR * 0.25, -fbR * 0.15, Math.max(2, fbR * 0.18), 0, TWO_PI);
      c.fill();
      c.restore();
      return;
    }

    var cfg = getSheetCfg();
    var spec = slot.spec;
    var frameCount = cfg.FRAME_COUNT || 4;
    var frameIdx;

    if (typeKey === 'charger' && isCrouchWindup) {
      frameIdx = 1;
    } else {
      var phaseScale = spec.phaseScale || 1.0;
      frameIdx = Math.floor(Math.abs(animPhase) * phaseScale) % frameCount;
    }

    var drawW = spec.drawSize * scaleW;
    var drawH = spec.drawSize * scaleH;

    // 第 2 关（幽影回廊）零包体暗紫精英外光晕（高密度/lowPerfMode 下跳过保 60 FPS，零 shadowBlur）
    var variantSpec = getVariantSpec(slot.variantKey);
    if (variantSpec && variantSpec.mode === 'elite_aura' && !isHitFlash) {
      var perf = state && state.perf;
      var skipAura = !!(
        perf &&
        (perf.highDensityMode ||
          (perf.lowPerfMode && Game.CONFIG.PERF_GUARD && Game.CONFIG.PERF_GUARD.SKIP_OUTER_GLOW_PASS))
      );
      if (!skipAura) {
        var ax = drawW * (variantSpec.auraScaleX || 0.42);
        var ay = drawH * (variantSpec.auraScaleY || 0.22);
        var aCy = y + drawH * (variantSpec.auraOffsetY !== undefined ? variantSpec.auraOffsetY : -0.10);
        c.fillStyle = variantSpec.auraFill;
        c.beginPath();
        c.ellipse(x, aCy, ax, ay, 0, 0, TWO_PI);
        c.fill();
        if (variantSpec.auraStroke) {
          c.strokeStyle = variantSpec.auraStroke;
          c.lineWidth = 1.4;
          c.stroke();
        }
      }
    }

    var src = isHitFlash
      ? (slot.flashCanvas || slot.outlineCanvas || slot.tintedCanvas || slot.img)
      : (slot.outlineCanvas || slot.tintedCanvas || slot.img);
    if (!src) {
      return;
    }

    var fw = slot.frameW;
    var fh = slot.frameH;
    var anchorY = spec.anchorY || 0.88;

    if (facingSign < 0) {
      c.save();
      c.translate(x, y);
      c.scale(-1, 1);
      c.drawImage(
        src,
        frameIdx * fw, 0, fw, fh,
        -drawW * 0.5, -drawH * anchorY, drawW, drawH
      );
      c.restore();
    } else {
      c.drawImage(
        src,
        frameIdx * fw, 0, fw, fh,
        x - drawW * 0.5, y - drawH * anchorY, drawW, drawH
      );
    }
  }

  /**
   * 关底 BOSS 序列帧绘制（按当前关生态套系绘制，含脚底接地影、气焰与二阶段减伤护盾）
   */
  function drawBoss(c, e, sx, sy, state) {
    var slot = ensureEnemySlotLoading('boss');
    var bossCfg = Game.CONFIG.BOSS;
    var chargeCfg = bossCfg.CHARGE;
    var vis = bossCfg.VISUAL;
    var aiState = Game.Combat ? Game.Combat.AI_STATE : { CHASE: 0, WINDUP: 1, DASH: 2 };

    var isPhase2 = e.bossPhase >= 2 || !!(state && state.boss && state.boss.phase >= 2);
    var isWindup = e.aiState === aiState.WINDUP;
    var isDash = e.aiState === aiState.DASH;
    var isFlash = e.hitFlash > 0;
    var r = e.radius;
    var t = (state && state.elapsedTime) || 0;
    var hop = Math.abs(Math.sin(e.animPhase));
    var skipOuterGlow = !!(
      state &&
      state.perf &&
      state.perf.lowPerfMode &&
      Game.CONFIG.PERF_GUARD &&
      Game.CONFIG.PERF_GUARD.SKIP_OUTER_GLOW_PASS
    );

    var drawX = sx;
    var drawY = sy - hop * bossCfg.BOB_AMP * 0.5;
    var scaleX = 1 - (hop - 0.5) * 2 * bossCfg.SQUASH_AMP * 0.65;
    var scaleY = 1 + (hop - 0.5) * 2 * bossCfg.SQUASH_AMP * 0.65;

    if (isWindup) {
      drawX += Math.sin(e.telegraphProgress * chargeCfg.WINDUP_SHAKE_FREQ) * chargeCfg.WINDUP_SHAKE_AMP;
      drawY = sy + 2.5;
      scaleX = 1.10 + e.telegraphProgress * 0.08;
      scaleY = 0.90 - e.telegraphProgress * 0.05;
    } else if (isDash) {
      drawY = sy;
      scaleX = chargeCfg.DASH_STRETCH_X * 0.94;
      scaleY = chargeCfg.DASH_SQUASH_Y * 1.06;
    }

    var footY = drawY + r * 0.68;

    // 1. 脚底接地阴影（v2.16 P1-6：FPS < 30 极速降载关全部阴影）
    if (!(state && state.perf && state.perf.criticalLowFpsMode)) {
      c.save();
      c.fillStyle = 'rgba(4, 6, 14, 0.54)';
      c.beginPath();
      c.ellipse(sx, sy + r * 0.68, r * 1.06, r * 0.42, 0, 0, TWO_PI);
      c.fill();
      c.restore();
    }

    // 第 2 关（幽影回廊）暗紫精英外光晕
    var hideDecorAura = skipOuterGlow || !!(state && state.perf && state.perf.highDensityMode);
    var variantSpec = slot ? getVariantSpec(slot.variantKey) : null;
    if (!hideDecorAura && variantSpec && variantSpec.mode === 'elite_aura') {
      c.save();
      c.fillStyle = variantSpec.bossAuraFill || variantSpec.auraFill;
      c.strokeStyle = variantSpec.bossAuraStroke || variantSpec.auraStroke;
      c.lineWidth = 2.2;
      c.beginPath();
      c.ellipse(drawX, drawY - r * 0.12, r * 1.24, r * 0.96, 0, 0, TWO_PI);
      c.fill();
      c.stroke();
      c.restore();
    }

    // 2. 周身暗紫红气焰（lowPerfMode / 高密度保护下跳过多余装饰外晕，仅保留冲刺残影）
    if (!hideDecorAura || isDash) {
      c.save();
      if (Game.Renderer && Game.Renderer.useLighterIfBudget) {
        Game.Renderer.useLighterIfBudget(c);
      } else {
        c.globalCompositeOperation = 'lighter';
      }
      if (!hideDecorAura) {
        var flameCount = isPhase2 ? 6 : 4;
        for (var fi = 0; fi < flameCount; fi++) {
          var fAng = t * (isPhase2 ? 2.6 : 1.5) + (TWO_PI * fi) / flameCount;
          var fx = drawX + Math.cos(fAng) * (r * 1.02);
          var fy = drawY - 12 + Math.sin(fAng) * (r * 0.58) - ((t * 28 + fi * 17) % 18);
          var fSize = (isPhase2 ? 11 : 8) + Math.sin(t * 7 + fi) * 2.2;
          c.fillStyle = isPhase2 ? vis.AURA_P2 : vis.AURA_P1;
          c.beginPath();
          c.moveTo(fx, fy - fSize);
          c.lineTo(fx + fSize * 0.55, fy);
          c.lineTo(fx, fy + fSize * 0.7);
          c.lineTo(fx - fSize * 0.55, fy);
          c.closePath();
          c.fill();
        }
      }

      if (isDash) {
        c.fillStyle = vis.DASH_TRAIL;
        c.beginPath();
        c.ellipse(drawX - e.chargeDirX * r * 0.9, drawY - e.chargeDirY * r * 0.9, r * 1.08, r * 0.82, 0, 0, TWO_PI);
        c.fill();
      }
      c.restore();
    }

    // 3. 绘制当前关 Boss 高对比轮廓光环 + 4 帧序列帧（缺图时绘带王冠暗影猫王兜底轮廓）
    c.save();
    c.strokeStyle = isPhase2 ? 'rgba(255, 76, 132, 0.92)' : 'rgba(255, 206, 84, 0.86)';
    c.lineWidth = isPhase2 ? 3.2 : 2.6;
    c.beginPath();
    c.ellipse(drawX, drawY, r * 1.18, r * 1.12, 0, 0, TWO_PI);
    c.stroke();
    c.restore();

    if (!slot || !slot.loaded) {
      c.save();
      c.translate(drawX, drawY);
      c.fillStyle = isFlash ? '#FFFFFF' : (isPhase2 ? '#6E1E4A' : '#3C2358');
      c.strokeStyle = '#FFD859';
      c.lineWidth = 3.2;
      c.beginPath();
      c.arc(0, 0, r * 0.95, 0, TWO_PI);
      c.fill();
      c.stroke();
      c.fillStyle = '#FF5277';
      c.beginPath();
      c.arc(-r * 0.28, -r * 0.12, r * 0.15, 0, TWO_PI);
      c.arc(r * 0.28, -r * 0.12, r * 0.15, 0, TWO_PI);
      c.fill();
      c.restore();
      return;
    }

    var cfg = getSheetCfg();
    var spec = slot.spec;
    var frameCount = cfg.FRAME_COUNT || 4;
    var frameIdx = Math.floor(Math.abs(e.animPhase) * (spec.phaseScale || 0.95)) % frameCount;
    var facing = e.facingSign < 0 ? -1 : 1;
    var drawSize = spec.drawSize;

    c.save();
    c.translate(drawX, footY);
    c.scale(facing * scaleX, scaleY);
    drawSpriteFrame(c, slot, frameIdx, drawSize, drawSize, isFlash);
    c.restore();

    // 4. 二阶段减伤护盾微光（暗紫红能量护盾环，零 shadowBlur，不遮挡 Boss 本体轮廓）
    if (isPhase2) {
      var p2 = bossCfg.PHASE2;
      var shieldPulse = 0.86 + Math.sin(t * 6.8) * 0.14;
      var shieldR = r * 1.32;
      var shieldCy = drawY - r * 0.24;
      c.save();
      c.translate(drawX, shieldCy);
      if (Game.Renderer && Game.Renderer.useLighterIfBudget) {
        Game.Renderer.useLighterIfBudget(c);
      } else {
        c.globalCompositeOperation = 'lighter';
      }
      c.globalAlpha = 0.72 * shieldPulse;

      c.strokeStyle = (p2 && p2.SHIELD_COLOR) || 'rgba(182, 54, 148, 0.34)';
      c.lineWidth = skipOuterGlow ? 3.0 : 6.2;
      c.beginPath();
      c.ellipse(0, 0, shieldR, shieldR * 1.06, 0, 0, TWO_PI);
      c.stroke();

      c.strokeStyle = (p2 && p2.SHIELD_RIM_COLOR) || 'rgba(255, 92, 168, 0.78)';
      c.lineWidth = 2.2;
      var rot = t * 1.45;
      for (var arc = 0; arc < 4; arc++) {
        var a0 = rot + (TWO_PI * arc) / 4;
        c.beginPath();
        c.ellipse(0, 0, shieldR, shieldR * 1.06, 0, a0, a0 + 0.92);
        c.stroke();
      }

      if (!skipOuterGlow) {
        c.strokeStyle = (p2 && p2.SHIELD_CORE_COLOR) || 'rgba(255, 184, 224, 0.55)';
        c.lineWidth = 1.1;
        c.beginPath();
        c.ellipse(0, 0, shieldR * 0.94, shieldR * 1.0, 0, -rot, -rot + 1.25);
        c.stroke();
      }
      c.restore();
    }
  }

  Game.CharacterRig = {
    init: function () {
      initSpriteRegistry();
    },

    prepareStage: prepareStage,
    setEquippedSkin: setEquippedSkin,
    getEquippedSkin: function () { return equippedSkinId; },
    ensureSkinTierLoaded: ensureSkinTierLoaded,
    ensureSkinWeaponLoaded: ensureSkinWeaponLoaded,
    drawSkinOrbitWeapon: drawSkinOrbitWeapon,
    releaseEnemyStageCache: releaseEnemyStageCache,
    scheduleStageBossLazyLoad: scheduleStageBossLazyLoad,
    scheduleLazyLoads: function () {
      scheduleStageBossLazyLoad();
    },

    preloadAllNow: function () {
      if (!heroSlots) {
        initSpriteRegistry();
      }
      for (var i = 0; i < HERO_KEYS.length; i++) {
        if (heroSlots[HERO_KEYS[i]]) {
          startLoadSlot(heroSlots[HERO_KEYS[i]]);
        }
      }
      if (!enemySlots) {
        prepareStage(activeStageNum || 1);
      }
      for (var j = 0; j < ENEMY_KEYS.length; j++) {
        if (enemySlots && enemySlots[ENEMY_KEYS[j]]) {
          startLoadSlot(enemySlots[ENEMY_KEYS[j]], stageLoadGeneration);
        }
      }
    },

    drawHero: drawHero,
    drawBakedMonster: drawBakedMonster,
    drawBoss: drawBoss,

    getSpriteStats: function () {
      if (!heroSlots) {
        initSpriteRegistry();
      }
      var loadedCount = 0;
      var eagerLoaded = 0;
      var lazyLoaded = 0;
      var enemyRequested = 0;
      var enemyLoaded = 0;
      var totalFlashBytes = 0;
      var totalTintedBytes = 0;
      var details = {};
      var allGroups = [
        { map: heroSlots, keys: HERO_KEYS },
        { map: enemySlots || {}, keys: ENEMY_KEYS }
      ];

      for (var g = 0; g < allGroups.length; g++) {
        var grp = allGroups[g];
        for (var i = 0; i < grp.keys.length; i++) {
          var k = grp.keys[i];
          var s = grp.map[k];
          if (!s) continue;
          if (g === 1) {
            if (s.loading || s.loaded || s.failed) enemyRequested += 1;
            if (s.loaded) enemyLoaded += 1;
          }
          if (s.loaded) {
            loadedCount += 1;
            if (s.lazy) lazyLoaded += 1;
            else eagerLoaded += 1;
          }
          totalFlashBytes += s.flashBytes || 0;
          totalTintedBytes += s.tintedBytes || 0;
          details[k] = {
            path: s.path,
            variant: s.variantKey,
            lazy: s.lazy,
            loading: s.loading,
            loaded: s.loaded,
            failed: s.failed,
            hasTintCache: !!s.tintedCanvas,
            framePixels: s.frameW + 'x' + s.frameH,
            drawSize: s.spec ? s.spec.drawSize : 0,
            flashMemoryKB: Math.round(((s.flashBytes || 0) / 1024) * 10) / 10,
            tintedMemoryKB: Math.round(((s.tintedBytes || 0) / 1024) * 10) / 10
          };
        }
      }

      var skinRequested = 0;
      var skinLoaded = 0;
      var skinStats = {};
      var skinIds = Object.keys(skinSlots);
      for (var skI = 0; skI < skinIds.length; skI++) {
        var sKey = skinIds[skI];
        var sArr = skinSlots[sKey] || [];
        var sMeta = [];
        for (var st = 0; st < sArr.length; st++) {
          var sItem = sArr[st];
          if (!sItem) continue;
          if (sItem.loading || sItem.loaded || sItem.failed) skinRequested += 1;
          if (sItem.loaded) skinLoaded += 1;
          sMeta.push({
            tier: st,
            path: sItem.path,
            loading: sItem.loading,
            loaded: sItem.loaded,
            failed: sItem.failed
          });
        }
        skinStats[sKey] = sMeta;
      }

      var weaponRequested = 0;
      var weaponLoaded = 0;
      var wKeys = Object.keys(skinWeaponSlots);
      for (var wk = 0; wk < wKeys.length; wk++) {
        var ws = skinWeaponSlots[wKeys[wk]];
        if (!ws) continue;
        if (ws.loading || ws.loaded || ws.failed) weaponRequested += 1;
        if (ws.loaded) weaponLoaded += 1;
      }

      var bossSlot = enemySlots && enemySlots.boss;
      return {
        activeStage: activeStageNum,
        activeTheme: activeThemeKey,
        activeVariant: activeVariantKey,
        equippedSkin: equippedSkinId,
        skinRequested: skinRequested,
        skinLoaded: skinLoaded,
        weaponRequested: weaponRequested,
        weaponLoaded: weaponLoaded,
        skins: skinStats,
        totalSheets: Object.keys(details).length,
        loadedSheets: loadedCount,
        eagerLoaded: eagerLoaded,
        lazyLoaded: lazyLoaded,
        enemyRequested: enemyRequested,
        enemyLoaded: enemyLoaded,
        bossLoading: !!(bossSlot && bossSlot.loading),
        bossLoaded: !!(bossSlot && bossSlot.loaded),
        evictions: evictionsCount,
        totalFlashMB: Math.round((totalFlashBytes / (1024 * 1024)) * 100) / 100,
        totalTintedMB: Math.round((totalTintedBytes / (1024 * 1024)) * 100) / 100,
        details: details
      };
    }
  };
})(window.Game = window.Game || {});
