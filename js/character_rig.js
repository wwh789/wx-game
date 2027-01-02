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

  function getHeroRigProfile(skinId, tierIdx) {
    var sa = Game.CONFIG && Game.CONFIG.PLAYER && Game.CONFIG.PLAYER.SPRITE_ANIM;
    var map = sa && sa.HERO_RIG_PROFILES;
    if (!map) {
      return null;
    }
    var arr = map[skinId || 'default'] || map.default;
    if (!arr || !arr.length) {
      return null;
    }
    var ti = tierIdx < 0 ? 0 : (tierIdx >= arr.length ? arr.length - 1 : tierIdx);
    return arr[ti] || null;
  }

  function matchClothMaskColor(r, g, b, mode) {
    if (mode === 'red') {
      // 精准匹配猩红/暗红头巾与披风，同时严格排除橘猫橘黄毛色（橘毛 g-b >= 45）
      return r > 62 && (r - g) > 24 && (r - b) > 16 && g < 102 && (g - b) < 32;
    }
    if (mode === 'indigo') {
      var isIndigo = (b > r + 10) && b > 42 && r < 120 && g < 140;
      var isDarkCape = r < 75 && g < 85 && b < 130;
      var isStar = r > 180 && g > 155 && b < 150;
      return isIndigo || isDarkCape || isStar;
    }
    if (mode === 'cyan_cloth') {
      return b > 110 && g > 110 && b >= r - 5;
    }
    return true;
  }

  /**
   * v2.21 onload 一次性离屏静态布料清除：
   * - 仅对配置了 clothMasks 的 7 个突出披风/头带/围巾形态生效，在烘焙亮边与受击红光之前擦除静态布料
   * - HTTP/HTTPS 走像素级色域精准掩码 + 2px 深描边外扩清除；file:// 跨源降级走安全 clearRect，杜绝双披风/双头巾重影且零报错
   */
  function bakeClothMaskedStrip(img, masks, frameCount) {
    if (!img || !masks || !masks.length) {
      return null;
    }
    var ow = img.naturalWidth || img.width;
    var oh = img.naturalHeight || img.height;
    if (!ow || !oh) {
      return null;
    }
    var fc = frameCount || 4;
    var fw = Math.floor(ow / fc);
    var fh = oh;
    var mc = document.createElement('canvas');
    mc.width = ow;
    mc.height = oh;
    var mctx = mc.getContext('2d');
    if (!mctx) {
      return null;
    }
    mctx.drawImage(img, 0, 0);

    var pixelOk = false;
    if (typeof mctx.getImageData === 'function' && typeof mctx.putImageData === 'function') {
      try {
        var imgData = mctx.getImageData(0, 0, ow, oh);
        var data = imgData && imgData.data;
        if (data && data.length >= ow * oh * 4) {
          for (var fi = 0; fi < fc; fi++) {
            var fx0 = fi * fw;
            for (var mi = 0; mi < masks.length; mi++) {
              var mk = masks[mi];
              var ix0 = Math.max(0, Math.floor(fw * mk.x0));
              var iy0 = Math.max(0, Math.floor(fh * mk.y0));
              var ix1 = Math.min(fw, Math.ceil(fw * mk.x1));
              var iy1 = Math.min(fh, Math.ceil(fh * mk.y1));
              var bw = ix1 - ix0;
              var bh = iy1 - iy0;
              if (bw <= 0 || bh <= 0) {
                continue;
              }
              var flags = new Uint8Array(bw * bh);
              var darks = new Uint8Array(bw * bh);
              for (var by = 0; by < bh; by++) {
                var py = iy0 + by;
                for (var bx = 0; bx < bw; bx++) {
                  var px = fx0 + ix0 + bx;
                  var off = (py * ow + px) * 4;
                  var alpha = data[off + 3];
                  if (alpha <= 10) {
                    continue;
                  }
                  var r = data[off];
                  var g = data[off + 1];
                  var b = data[off + 2];
                  var li = by * bw + bx;
                  if (matchClothMaskColor(r, g, b, mk.mode)) {
                    flags[li] = 1;
                  } else if (r < 105 && g < 105 && b < 115) {
                    darks[li] = 1;
                  }
                }
              }
              // 2 遍仅向相邻深色描边像素膨胀，彻底清除残留黑壳而不伤猫身
              for (var pass = 0; pass < 2; pass++) {
                var nextF = new Uint8Array(flags);
                for (var dy = 0; dy < bh; dy++) {
                  for (var dx = 0; dx < bw; dx++) {
                    var idxF = dy * bw + dx;
                    if (!darks[idxF] || flags[idxF]) {
                      continue;
                    }
                    if (
                      (dx > 0 && flags[idxF - 1]) ||
                      (dx + 1 < bw && flags[idxF + 1]) ||
                      (dy > 0 && flags[idxF - bw]) ||
                      (dy + 1 < bh && flags[idxF + bw])
                    ) {
                      nextF[idxF] = 1;
                    }
                  }
                }
                flags = nextF;
              }
              for (var ey = 0; ey < bh; ey++) {
                var epy = iy0 + ey;
                for (var ex = 0; ex < bw; ex++) {
                  if (flags[ey * bw + ex]) {
                    var eOff = (epy * ow + (fx0 + ix0 + ex)) * 4;
                    data[eOff + 3] = 0;
                  }
                }
              }
            }
          }
          mctx.putImageData(imgData, 0, 0);
          pixelOk = true;
        }
      } catch (errMask) {
        pixelOk = false;
      }
    }

    if (!pixelOk) {
      // file:// 跨源降级：仅清理安全突出子矩形，绝不触发 SecurityError 且仍避免双披风/双头巾
      for (var ffi = 0; ffi < fc; ffi++) {
        var ffx0 = ffi * fw;
        for (var fmi = 0; fmi < masks.length; fmi++) {
          var fb = masks[fmi].fallbackRect;
          if (fb && fb.length === 4) {
            mctx.clearRect(
              ffx0 + Math.floor(fw * fb[0]),
              Math.floor(fh * fb[1]),
              Math.ceil(fw * (fb[2] - fb[0])),
              Math.ceil(fh * (fb[3] - fb[1]))
            );
          }
        }
      }
    }

    return {
      canvas: mc,
      applied: true
    };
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
        var baseHeroSource = img;
        slot.maskedCanvas = null;
        slot.clothMaskApplied = false;
        if (slot.spec && slot.spec.isHero) {
          var rigProfLoad = getHeroRigProfile(slot.skinId || 'default', slot.tierIdx || 0);
          if (rigProfLoad && rigProfLoad.clothMasks && rigProfLoad.clothMasks.length) {
            try {
              var maskedRes = bakeClothMaskedStrip(img, rigProfLoad.clothMasks, frameCount);
              if (maskedRes && maskedRes.canvas) {
                slot.maskedCanvas = maskedRes.canvas;
                slot.clothMaskApplied = !!maskedRes.applied;
                baseHeroSource = maskedRes.canvas;
              }
            } catch (errClothBake) {
              slot.maskedCanvas = null;
              slot.clothMaskApplied = false;
            }
          }
        }
        try {
          var baked = bakeFlashSilhouetteStrip(baseHeroSource, hitTint);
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
                var isLv15Slot = (slot.tierIdx || 0) >= 3 || slot.key === 'cat_lv15';
                var off = Math.max(2, Math.round(slot.frameW * (isLv15Slot ? 0.036 : 0.032)));
                var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]];
                // v2.23 P1-3：Lv.15 终阶额外烘焙一层深色高对比外框 + 亮金内边，无论怪潮多密或技能多亮都一秒立现
                if (isLv15Slot) {
                  var darkOff = off + 2;
                  sctx.drawImage(baseHeroSource, 0, 0);
                  sctx.globalCompositeOperation = 'source-in';
                  sctx.fillStyle = '#12091E';
                  sctx.fillRect(0, 0, ow, oh);
                  for (var ddi = 0; ddi < dirs.length; ddi++) {
                    octx.drawImage(silC, dirs[ddi][0] * darkOff, dirs[ddi][1] * darkOff);
                  }
                  sctx.globalCompositeOperation = 'source-over';
                  sctx.clearRect(0, 0, ow, oh);
                }
                sctx.drawImage(baseHeroSource, 0, 0);
                sctx.globalCompositeOperation = 'source-in';
                sctx.fillStyle = '#FFF6CE';
                sctx.fillRect(0, 0, ow, oh);
                for (var di = 0; di < dirs.length; di++) {
                  octx.drawImage(silC, dirs[di][0] * off, dirs[di][1] * off);
                }
                octx.drawImage(baseHeroSource, 0, 0);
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
        skinId: 'default',
        tierIdx: i,
        path: spec.path,
        spec: spec,
        variantKey: null,
        lazy: !!spec.lazy,
        img: null,
        loading: false,
        loaded: false,
        failed: false,
        maskedCanvas: null,
        clothMaskApplied: false,
        flashCanvas: null,
        tintedCanvas: null,
        outlineCanvas: null,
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
      ? (slot.flashCanvas || slot.outlineCanvas || slot.maskedCanvas || slot.tintedCanvas || slot.img)
      : (slot.outlineCanvas || slot.maskedCanvas || slot.tintedCanvas || slot.img);
    if (!src) {
      return false;
    }
    var srcW = src.naturalWidth !== undefined ? src.naturalWidth : (src.width || 0);
    var srcH = src.naturalHeight !== undefined ? src.naturalHeight : (src.height || 0);
    var fw = slot.frameW;
    var fh = slot.frameH;
    if (srcW <= 0 || srcH <= 0 || fw <= 0 || fh <= 0) {
      return false;
    }
    var anchorY = slot.spec.anchorY || 0.90;
    var sx0 = frameIdx * fw;
    if (sx0 < 0 || sx0 + fw > srcW) {
      sx0 = Math.max(0, Math.min(srcW - fw, sx0));
    }

    c.drawImage(
      src,
      sx0, 0, Math.min(fw, srcW), Math.min(fh, srcH),
      -drawW * 0.5, -drawH * anchorY, drawW, drawH
    );
    return true;
  }

  function drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, u0, v0, u1, v1) {
    if (!src || fw <= 0 || fh <= 0) {
      return;
    }
    var srcW = src.naturalWidth !== undefined ? src.naturalWidth : (src.width || 0);
    var srcH = src.naturalHeight !== undefined ? src.naturalHeight : (src.height || 0);
    if (srcW <= 0 || srcH <= 0) {
      return;
    }
    var cu0 = u0 < 0 ? 0 : (u0 > 1 ? 1 : u0);
    var cv0 = v0 < 0 ? 0 : (v0 > 1 ? 1 : v0);
    var cu1 = u1 < 0 ? 0 : (u1 > 1 ? 1 : u1);
    var cv1 = v1 < 0 ? 0 : (v1 > 1 ? 1 : v1);
    if (cu1 <= cu0 + 0.002 || cv1 <= cv0 + 0.002) {
      return;
    }
    var sx = frameX + cu0 * fw;
    var sy = cv0 * fh;
    var sw = (cu1 - cu0) * fw;
    var sh = (cv1 - cv0) * fh;
    if (sx < 0) {
      sw += sx;
      sx = 0;
    }
    if (sy < 0) {
      sh += sy;
      sy = 0;
    }
    if (sx + sw > srcW) {
      sw = srcW - sx;
    }
    if (sy + sh > srcH) {
      sh = srcH - sy;
    }
    if (sw <= 0.5 || sh <= 0.5) {
      return;
    }
    var dx = (cu0 - 0.5) * drawW;
    var dy = (cv0 - anchorY) * drawH;
    var dw = (cu1 - cu0) * drawW;
    var dh = (cv1 - cv0) * drawH;
    c.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  // v2.21 预分配零 GC 布料波浪节点缓冲（最大 7 节点）
  var clothTopX = [0, 0, 0, 0, 0, 0, 0];
  var clothTopY = [0, 0, 0, 0, 0, 0, 0];
  var clothBotX = [0, 0, 0, 0, 0, 0, 0];
  var clothBotY = [0, 0, 0, 0, 0, 0, 0];

  function drawHeroClothReplacements(c, profile, drawSize, anchorY, rig, facingSign, moveBlend, isHurt) {
    var list = profile && profile.clothReplacements;
    if (!list || !list.length) {
      return;
    }
    var localLagX = (rig.velLagX || 0) * (facingSign || 1);
    var localLagY = rig.velLagY || 0;
    var localWhip = (rig.turnWhip || 0) * (facingSign || 1);
    var windMag = Math.min(1.35, 0.32 + Math.abs(localLagX) * 0.85 + moveBlend * 0.45);
    var phaseBase = rig.clothWavePhase || 0;

    c.save();
    for (var i = 0; i < list.length; i++) {
      var cr = list[i];
      var ax = (cr.anchorX - 0.5) * drawSize;
      var ay = (cr.anchorY - anchorY) * drawSize;
      var segs = 5;
      var ph = phaseBase + (cr.phaseOff || 0);

      if (cr.type === 'ribbon') {
        var rLen = drawSize * (cr.len || 0.34);
        var rW = drawSize * (cr.width || 0.056);
        var droop = drawSize * (cr.droop || 0.05);
        // 运动越快拉得越平直，急转时激发弹性收紧与上扬甩尾波浪（始终稳居脑后/颈后，绝不倒插面前）
        var whipSurge = Math.min(1.0, Math.abs(localWhip) * 0.75);
        var stretchX = 0.78 + windMag * 0.34 - whipSurge * 0.14;
        var waveAmp = drawSize * (0.042 + 0.036 * windMag + whipSurge * 0.046);
        for (var s = 0; s <= segs; s++) {
          var t = s / segs;
          var t2 = t * t;
          var waveY = Math.sin(ph - t * 3.8) * waveAmp * t;
          var waveX = Math.cos(ph - t * 2.8) * drawSize * (0.016 + whipSurge * 0.014) * t;
          var dirShift = -rLen * t * stretchX;
          var cx = ax + dirShift + waveX;
          var cy = ay + droop * t2 * (1.25 - moveBlend * 0.65) - whipSurge * drawSize * 0.085 * t2 + localLagY * drawSize * 0.07 * t + waveY;
          var halfW = rW * (0.62 - 0.30 * t);
          clothTopX[s] = cx;
          clothTopY[s] = cy - halfW;
          clothBotX[s] = cx;
          clothBotY[s] = cy + halfW;
        }
        c.beginPath();
        c.moveTo(clothTopX[0], clothTopY[0]);
        for (var st = 1; st <= segs; st++) c.lineTo(clothTopX[st], clothTopY[st]);
        // 飘带燕尾微叉
        var tipX = (clothTopX[segs] + clothBotX[segs]) * 0.5 + drawSize * 0.035;
        var tipY = (clothTopY[segs] + clothBotY[segs]) * 0.5;
        c.lineTo(tipX, tipY);
        for (var sb = segs; sb >= 0; sb--) c.lineTo(clothBotX[sb], clothBotY[sb]);
        c.closePath();

        // 与主角 outlineCanvas 同款亮金外描边（融合成同一张手绘立绘）
        c.lineJoin = 'round';
        c.lineCap = 'round';
        if (!isHurt && cr.rim) {
          c.strokeStyle = cr.rim;
          c.lineWidth = Math.max(3.6, drawSize * 0.052);
          c.stroke();
        }
        c.fillStyle = isHurt ? '#FF6B7B' : cr.fill;
        c.fill();
        c.strokeStyle = isHurt ? '#7A1624' : (cr.stroke || '#3A0A0D');
        c.lineWidth = Math.max(1.6, drawSize * 0.022);
        c.stroke();

        // 中脊高光亮带
        if (!isHurt && cr.hi) {
          c.beginPath();
          c.moveTo(clothTopX[0], (clothTopY[0] + clothBotY[0]) * 0.5);
          for (var sh = 1; sh < segs; sh++) {
            c.lineTo(clothTopX[sh], clothTopY[sh] + (clothBotY[sh] - clothTopY[sh]) * 0.34);
          }
          c.strokeStyle = cr.hi;
          c.lineWidth = Math.max(1.2, rW * 0.28);
          c.stroke();
        }
      } else if (cr.type === 'cape') {
        var cLen = drawSize * (cr.len || 0.34);
        var cH = drawSize * (cr.height || 0.30);
        var drape = cr.drape !== undefined ? cr.drape : 0.38;
        // 动漫斗篷自然剪影：肩部弧形垂坠 + 飘逸后掠尖角 + 内收弧形下摆（彻底告别矩形硬旗感）
        var whipSurgeC = Math.min(1.0, Math.abs(localWhip) * 0.65);
        var stretchC = 0.66 + windMag * 0.42 - whipSurgeC * 0.10;
        var liftMove = 1 - moveBlend * 0.32;
        for (var k = 0; k <= segs; k++) {
          var kt = k / segs;
          var kt2 = kt * kt;
          var billow = Math.sin(ph - kt * 3.4) * drawSize * (0.034 + 0.030 * windMag + whipSurgeC * 0.030) * kt;
          var rippleBot = Math.sin(ph * 1.15 - kt * 4.2 + 0.9) * drawSize * (0.040 + 0.034 * windMag + whipSurgeC * 0.034) * kt;
          var baseShift = -cLen * kt * stretchC;
          // 上缘沿肩背柔弧后掠至披风后角尖端
          clothTopX[k] = ax + baseShift;
          clothTopY[k] = ay + cH * (drape * (0.42 * kt + 0.68 * kt2) * liftMove) - whipSurgeC * drawSize * 0.05 * kt2 + localLagY * drawSize * 0.04 * kt + billow * 0.72;
          // 下缘从后角斜向内收至腰臀后方，形成流线型斜角斗篷轮廓（无垂直平切边）
          var backInset = kt === segs ? 0.24 : (0.14 * kt);
          clothBotX[k] = ax + baseShift * (1 - backInset) + drawSize * 0.05 * (1 - kt);
          var hemHeight = cH * (0.46 + 0.54 * Math.sin(kt * Math.PI * 0.62 + 0.28));
          clothBotY[k] = ay + hemHeight + cH * (drape * 0.30 * kt2 * liftMove) - whipSurgeC * drawSize * 0.03 * kt2 + localLagY * drawSize * 0.08 * kt + rippleBot;
        }
        // 后缘优雅斜切收尖控制点（连接 clothTop[segs] 到 clothBot[segs]）
        var tipScallopX = (clothTopX[segs] + clothBotX[segs]) * 0.5 + cLen * 0.12;
        var tipScallopY = (clothTopY[segs] + clothBotY[segs]) * 0.54;

        c.beginPath();
        c.moveTo(clothTopX[0], clothTopY[0]);
        for (var ct = 1; ct <= segs; ct++) c.lineTo(clothTopX[ct], clothTopY[ct]);
        c.quadraticCurveTo(tipScallopX, tipScallopY, clothBotX[segs], clothBotY[segs]);
        for (var cb = segs - 1; cb >= 0; cb--) c.lineTo(clothBotX[cb], clothBotY[cb]);
        c.closePath();

        c.lineJoin = 'round';
        if (!isHurt && cr.rim) {
          c.strokeStyle = 'rgba(255, 246, 206, 0.80)';
          c.lineWidth = Math.max(2.4, drawSize * 0.030);
          c.stroke();
        }
        c.fillStyle = isHurt ? '#FF6B7B' : cr.fill;
        c.fill();

        // 下摆暗部折皱层（立体赛璐璐质感）
        if (!isHurt && cr.inner) {
          c.beginPath();
          c.moveTo(clothTopX[1], (clothTopY[1] + clothBotY[1]) * 0.56);
          for (var ci = 2; ci <= segs; ci++) {
            c.lineTo(clothTopX[ci], (clothTopY[ci] + clothBotY[ci]) * 0.58);
          }
          c.quadraticCurveTo(tipScallopX, tipScallopY, clothBotX[segs], clothBotY[segs]);
          for (var cib = segs - 1; cib >= 1; cib--) {
            c.lineTo(clothBotX[cib], clothBotY[cib]);
          }
          c.closePath();
          c.fillStyle = cr.inner;
          c.fill();
        }

        // 星空披风金星点缀
        if (!isHurt && cr.starry) {
          c.fillStyle = '#FFF2B2';
          for (var stI = 1; stI <= 4; stI++) {
            var sxp = (clothTopX[stI] + clothBotX[stI]) * 0.52;
            var syp = clothTopY[stI] + (clothBotY[stI] - clothTopY[stI]) * (stI % 2 === 0 ? 0.36 : 0.66);
            c.beginPath();
            c.arc(sxp, syp, 1.35, 0, TWO_PI);
            c.fill();
          }
        }

        // 下摆滚边（金边/赤边）
        if (!isHurt && cr.trim) {
          c.beginPath();
          c.moveTo(clothBotX[1], clothBotY[1]);
          for (var ctr = 2; ctr <= segs; ctr++) c.lineTo(clothBotX[ctr], clothBotY[ctr]);
          c.strokeStyle = cr.trim;
          c.lineWidth = Math.max(1.5, drawSize * 0.020);
          c.stroke();
        }

        // 赛璐璐深色外描边
        c.beginPath();
        c.moveTo(clothTopX[0], clothTopY[0]);
        for (var co = 1; co <= segs; co++) c.lineTo(clothTopX[co], clothTopY[co]);
        c.quadraticCurveTo(tipScallopX, tipScallopY, clothBotX[segs], clothBotY[segs]);
        for (var cob = segs - 1; cob >= 0; cob--) c.lineTo(clothBotX[cob], clothBotY[cob]);
        c.closePath();
        c.strokeStyle = isHurt ? '#7A1624' : (cr.stroke || '#32080B');
        c.lineWidth = Math.max(1.5, drawSize * 0.019);
        c.stroke();
      }
    }
    c.restore();
  }

  function drawHeroEnergyFX(c, profile, drawSize, anchorY, rig, moveBlend) {
    var fx = profile && profile.energyFX;
    if (!fx) {
      return;
    }
    var ph = rig.clothWavePhase || 0;
    c.save();
    if (fx.type === 'jetpack' || fx.type === 'thruster') {
      var ax = ((fx.anchorX || 0.25) - 0.5) * drawSize;
      var ay = ((fx.anchorY || 0.62) - anchorY) * drawSize;
      var flicker = 0.78 + Math.sin(ph * 2.4) * 0.22;
      var len = drawSize * (0.14 + moveBlend * 0.14) * flicker;
      var wJet = drawSize * (0.048 + moveBlend * 0.022);
      c.fillStyle = fx.color || 'rgba(84, 210, 255, 0.78)';
      c.beginPath();
      c.moveTo(ax, ay - wJet * 0.7);
      c.lineTo(ax - len, ay + len * 0.35);
      c.lineTo(ax + wJet * 0.4, ay + wJet * 0.9);
      c.closePath();
      c.fill();
      c.fillStyle = fx.core || '#F0FFFF';
      c.beginPath();
      c.moveTo(ax, ay - wJet * 0.35);
      c.lineTo(ax - len * 0.58, ay + len * 0.20);
      c.lineTo(ax + wJet * 0.2, ay + wJet * 0.42);
      c.closePath();
      c.fill();
    } else if (fx.type === 'steam') {
      c.fillStyle = fx.color || 'rgba(244, 250, 255, 0.56)';
      for (var si = 0; si < 3; si++) {
        var cyc = ((ph * 0.18 + si * 0.333) % 1 + 1) % 1;
        var sxp = -drawSize * (0.16 + cyc * 0.14) + Math.sin(ph * 0.6 + si * 2.1) * 3.2;
        var syp = (0.34 - anchorY) * drawSize - cyc * drawSize * 0.22;
        c.globalAlpha = Math.sin(cyc * Math.PI) * 0.52;
        c.beginPath();
        c.arc(sxp, syp, 2.2 + cyc * 3.4, 0, TWO_PI);
        c.fill();
      }
    } else if (fx.type === 'flame_embers' || fx.type === 'shadow_wisps') {
      for (var ei = 0; ei < 4; ei++) {
        var eCyc = ((ph * 0.24 + ei * 0.25) % 1 + 1) % 1;
        var side = (ei & 1) === 0 ? -1 : 1;
        var exp = side * drawSize * (0.24 + (ei > 1 ? 0.10 : 0.04)) + Math.sin(ph + ei * 1.7) * 3.0;
        var eyp = (0.44 - anchorY) * drawSize - eCyc * drawSize * 0.28;
        c.globalAlpha = Math.sin(eCyc * Math.PI) * 0.78;
        c.fillStyle = fx.color;
        c.beginPath();
        c.arc(exp, eyp, 2.6 * (1 - eCyc * 0.4), 0, TWO_PI);
        c.fill();
        c.fillStyle = fx.core || '#FFFFFF';
        c.beginPath();
        c.arc(exp, eyp, 1.2 * (1 - eCyc * 0.4), 0, TWO_PI);
        c.fill();
      }
    }
    c.restore();
  }

  /**
   * v2.21 骨骼式非重叠分区变形绘制（零双翼/零双光环/零双飘带重影，脚底基线严锁 y=0）：
   * - 独立分层：脚底腿段 | 躯干呼吸布料段 | 头部/帽饰延迟回弹段 | 左右肩关节翼面扇动 | 侧边原图飘带/披风波浪 | 顶层浮空光环/仙剑
   */
  function drawHeroSkeletalFrame(c, slot, frameIdx, drawW, drawH, useFlash, profile, animState) {
    if (!slot || !slot.loaded) {
      return false;
    }
    var src = useFlash
      ? (slot.flashCanvas || slot.outlineCanvas || slot.maskedCanvas || slot.tintedCanvas || slot.img)
      : (slot.outlineCanvas || slot.maskedCanvas || slot.tintedCanvas || slot.img);
    if (!src) {
      return false;
    }
    var rig = animState && animState.rigPhysics;
    if (!profile || !rig || (animState && animState.severeLowPerf)) {
      return drawSpriteFrame(c, slot, frameIdx, drawW, drawH, useFlash);
    }

    var fw = slot.frameW;
    var fh = slot.frameH;
    var frameX = frameIdx * fw;
    var anchorY = slot.spec.anchorY || 0.90;
    var facingSign = (animState && animState.facingSign) || 1;
    var moveBlend = (animState && animState.moveBlend) || 0;
    var walkPhase = (animState && animState.walkPhase) || 0;

    var localLagX = (rig.velLagX || 0) * facingSign;
    var localWhip = (rig.turnWhip || 0) * facingSign;
    var localDrag = Math.max(-1.4, Math.min(1.4, localLagX + localWhip * 0.45));
    var breathSin = Math.sin(rig.breathPhase || 0);
    var clothSin = Math.sin(rig.clothWavePhase || 0);
    var wingSin = Math.sin(rig.wingPhase || 0);
    var haloSin = Math.sin(rig.haloPhase || 0);
    var haloCos = Math.cos((rig.haloPhase || 0) * 0.85);

    var legSplitY = profile.legSplitY || 0.72;
    var headSplitY = profile.headSplitY || 0.44;
    var wings = profile.wings || null;
    var sr = profile.sideRibbons || null;
    var halo = profile.haloZone || null;
    var ov = 0.015; // 1.5px 无缝拼接重叠防最大扇动裂隙

    // 1) 后置程序化替换布料（仅在 onload 成功清除原图静态布料后绘制，确保 100% 替换感、零双披风/双头巾）
    if (slot.clothMaskApplied && profile.clothReplacements && profile.clothReplacements.length) {
      drawHeroClothReplacements(c, profile, drawW, anchorY, rig, facingSign, moveBlend, useFlash);
    }

    // 2) 纯能量/大气背饰点缀（喷气尾焰/离子推进/烹饪微蒸汽，零实心布料重影）
    if (profile.energyFX) {
      drawHeroEnergyFX(c, profile, drawW, anchorY, rig, moveBlend);
    }

    // 3) 左右翼面 60FPS 肩关节独立铰链扇动（像素严格位于 [0..leftX1] 与 [rightX0..1]，核心躯干段自动避让零重叠）
    if (wings) {
      var flapAngle = wingSin * (wings.flapAmp || 0.16) + localDrag * 0.065;
      var flapStretch = 1 + Math.cos(rig.wingPhase || 0) * (wings.scaleAmp || 0.08);
      var flapScaleY = 1 - Math.cos(rig.wingPhase || 0) * (wings.scaleAmp || 0.08) * 0.42;
      var pivY = ((wings.y0 + wings.y1) * 0.52 - anchorY) * drawH;
      var lPivX = (wings.leftX1 - 0.5) * drawW;
      var rPivX = (wings.rightX0 - 0.5) * drawW;

      c.save();
      c.translate(lPivX, pivY);
      c.rotate(flapAngle);
      c.scale(flapStretch, flapScaleY);
      c.translate(-lPivX, -pivY);
      drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, 0, wings.y0, wings.leftX1 + ov, wings.y1);
      c.restore();

      c.save();
      c.translate(rPivX, pivY);
      c.rotate(-flapAngle);
      c.scale(flapStretch, flapScaleY);
      c.translate(-rPivX, -pivY);
      drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, wings.rightX0 - ov, wings.y0, 1.0, wings.y1);
      c.restore();
    }

    // 4) 原图贴身侧边披风/仙带/小卫星分区 S 波波动（同样与核心躯干严格非重叠，零重影）
    if (sr) {
      var srMidY = (sr.y0 + sr.y1) * 0.5;
      var srAmpX = sr.waveAmpX || 3.2;
      var srAmpY = sr.waveAmpY || 3.0;
      var srTilt = sr.tiltAmp || 0.11;
      var srScale = drawW / 96;

      // 左侧 2 段错相波浪（上半部跟随，下半部摆幅放大模拟真实布料传导）
      for (var ls = 0; ls < 2; ls++) {
        var sv0 = ls === 0 ? sr.y0 : (srMidY - ov);
        var sv1 = ls === 0 ? (srMidY + ov) : sr.y1;
        var lPh = (rig.clothWavePhase || 0) - ls * 1.05;
        var lMult = ls === 0 ? 0.65 : 1.15;
        var lDx = (Math.sin(lPh) * srAmpX * 0.55 + localDrag * srAmpX * 0.72) * lMult * srScale;
        var lDy = Math.cos(lPh) * srAmpY * 0.65 * lMult * srScale;
        var lPivX2 = (sr.leftX1 - 0.5) * drawW;
        var lPivY2 = (sv0 - anchorY) * drawH;
        c.save();
        c.translate(lPivX2 + lDx, lPivY2 + lDy);
        c.rotate(Math.sin(lPh) * srTilt * lMult + localDrag * 0.055 * lMult);
        c.translate(-lPivX2, -lPivY2);
        drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, 0, sv0, sr.leftX1 + ov, sv1);
        c.restore();
      }

      if (sr.rightX0 < 0.99) {
        for (var rs = 0; rs < 2; rs++) {
          var rv0 = rs === 0 ? sr.y0 : (srMidY - ov);
          var rv1 = rs === 0 ? (srMidY + ov) : sr.y1;
          var rPh = (rig.clothWavePhase || 0) + 1.25 - rs * 1.05;
          var rMult = rs === 0 ? 0.65 : 1.15;
          var rDx = (Math.sin(rPh) * srAmpX * 0.52 + localDrag * srAmpX * 0.55) * rMult * srScale;
          var rDy = Math.cos(rPh) * srAmpY * 0.65 * rMult * srScale;
          var rPivX2 = (sr.rightX0 - 0.5) * drawW;
          var rPivY2 = (rv0 - anchorY) * drawH;
          c.save();
          c.translate(rPivX2 + rDx, rPivY2 + rDy);
          c.rotate(-Math.sin(rPh) * srTilt * rMult + localDrag * 0.045 * rMult);
          c.translate(-rPivX2, -rPivY2);
          drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, sr.rightX0 - ov, rv0, 1.0, rv1);
          c.restore();
        }
      }
    }

    // 辅助函数：在某垂直切片 [v0..v1] 内，自动避让已绘制的 wings / sideRibbons / haloZone，确保每个像素只画一次
    function drawCoreBand(v0, v1) {
      if (v1 <= v0 + 0.002) {
        return;
      }
      // 收集本段内的水平分界点（按升序）
      var splits = [v0, v1];
      if (wings) {
        if (wings.y0 > v0 && wings.y0 < v1) splits.push(wings.y0);
        if (wings.y1 > v0 && wings.y1 < v1) splits.push(wings.y1);
      }
      if (sr) {
        if (sr.y0 > v0 && sr.y0 < v1) splits.push(sr.y0);
        if (sr.y1 > v0 && sr.y1 < v1) splits.push(sr.y1);
      }
      if (halo) {
        if (halo.y1 > v0 && halo.y1 < v1) splits.push(halo.y1);
      }
      splits.sort(function (a, b) { return a - b; });

      for (var si = 0; si < splits.length - 1; si++) {
        var svA = splits[si];
        var svB = splits[si + 1];
        if (svB - svA < 0.003) continue;
        var midV = (svA + svB) * 0.5;
        var uL = 0.0;
        var uR = 1.0;
        if (wings && midV >= wings.y0 && midV <= wings.y1) {
          if (wings.leftX1 > uL) uL = wings.leftX1;
          if (wings.rightX0 < uR) uR = wings.rightX0;
        }
        if (sr && midV >= sr.y0 && midV <= sr.y1) {
          if (sr.leftX1 > uL) uL = sr.leftX1;
          if (sr.rightX0 < uR) uR = sr.rightX0;
        }
        if (halo && midV < halo.y1) {
          // 顶部光环区间：仅绘光环左右两侧（若未落入翼区）
          if (halo.x0 > uL + 0.005) {
            drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, uL, svA, Math.min(uR, halo.x0), svB);
          }
          if (uR > halo.x1 + 0.005) {
            drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, Math.max(uL, halo.x1), svA, uR, svB);
          }
        } else {
          drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, uL, svA, uR, svB);
        }
      }
    }

    // 5) 下段：双腿与脚底（Lv.1~10 脚底锚定 y=0 蹬地错切；Lv.15 悬空形态以胯部为轴顺速度后曳）
    var hipY = (legSplitY - anchorY) * drawH;
    c.save();
    if (profile.isHover) {
      var legTrail = Math.max(-0.24, Math.min(0.22, -localDrag * (profile.legTrailAmp || 0.18) + clothSin * 0.035));
      c.translate(0, hipY);
      c.transform(1, 0, legTrail, 1, 0, 0);
      c.translate(0, -hipY);
    } else {
      var strideShear = Math.sin(walkPhase) * (profile.strideShearAmp || 0.11) * moveBlend;
      c.transform(1, 0, strideShear, 1, 0, 0);
    }
    drawCoreBand(legSplitY - ov, 1.0);
    c.restore();

    // 6) 中段：躯干/披风根部/围裙/袍袖（独立胸腔呼吸缩放 + 横向布料波浪错切）
    var torsoBreath = breathSin * (profile.torsoBreathAmp || 0.036);
    var torsoShear = (clothSin * 0.42 + localDrag * 0.45) * (profile.torsoClothSwayAmp || 0.06);
    var torsoShiftX = torsoShear * (legSplitY - headSplitY) * drawH * 0.55;
    c.save();
    c.translate(0, hipY);
    c.transform(1, 0, torsoShear, 1, 0, 0);
    c.scale(1 + torsoBreath, 1 - torsoBreath * 0.52);
    c.translate(0, -hipY);
    drawCoreBand(headSplitY - ov, legSplitY + ov);
    c.restore();

    // 7) 上段：头部/高厨师帽/官帽/头盔（延迟颈部回弹 + 软体弹性微压）
    var neckY = (headSplitY - anchorY) * drawH;
    var headNod = Math.sin(walkPhase - 0.55) * (profile.headNodAmp || 0.052) * moveBlend
      + Math.max(-0.08, Math.min(0.08, localWhip * 0.055))
      + Math.sin((rig.breathPhase || 0) - 0.45) * 0.022;
    var headSq = Math.sin(walkPhase * 2 - 0.5) * (profile.headSquashAmp || 0.028) * moveBlend
      + Math.sin((rig.breathPhase || 0) - 0.65) * (profile.headSquashAmp || 0.028) * 0.36;
    c.save();
    c.translate(torsoShiftX, neckY);
    c.rotate(headNod);
    c.scale(1 - headSq * 0.62, 1 + headSq);
    c.translate(0, -neckY);
    drawCoreBand(0.0, headSplitY + ov);
    c.restore();

    // 8) 顶层独立浮空光环 / 头顶太极与三剑（独立相位缓浮微倾，像素零重叠）
    if (halo) {
      var hCx = ((halo.x0 + halo.x1) * 0.5 - 0.5) * drawW;
      var hCy = (halo.y1 * 0.5 - anchorY) * drawH;
      var hBob = haloSin * (halo.bobAmp || 3.2) * (drawH / 96);
      var hTilt = haloCos * (halo.tiltAmp || 0.08) + localDrag * 0.045;
      c.save();
      c.translate(hCx + torsoShiftX * 0.6, hCy + hBob);
      c.rotate(hTilt);
      c.translate(-hCx, -hCy);
      drawHeroSubSlice(c, src, frameX, fw, fh, drawW, drawH, anchorY, halo.x0, 0.0, halo.x1, halo.y1 + ov);
      c.restore();
    }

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
    var rigProfile = getHeroRigProfile(slot.skinId || (isCustomSkin ? equippedSkinId : 'default'), slot.tierIdx !== undefined ? slot.tierIdx : idx);
    if (rigProfile && animState && animState.rigPhysics && !animState.severeLowPerf) {
      drawHeroSkeletalFrame(c, slot, frameIdx, drawSize, drawSize, isHurt, rigProfile, animState);
    } else {
      drawSpriteFrame(c, slot, frameIdx, drawSize, drawSize, isHurt);
    }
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
    getRigDebugInfo: function (skinId, stageIdx) {
      var sid = skinId || equippedSkinId || 'default';
      var idx = stageIdx < 0 ? 0 : (stageIdx >= HERO_KEYS.length ? HERO_KEYS.length - 1 : stageIdx);
      var prof = getHeroRigProfile(sid, idx);
      var slot = null;
      if (sid !== 'default' && skinSlots[sid]) {
        slot = skinSlots[sid][idx];
      } else if (heroSlots) {
        slot = heroSlots[HERO_KEYS[idx]];
      }
      return {
        skinId: sid,
        stageIdx: idx,
        hasProfile: !!prof,
        isHover: !!(prof && prof.isHover),
        hasClothMasks: !!(prof && prof.clothMasks && prof.clothMasks.length),
        clothMaskApplied: !!(slot && slot.clothMaskApplied),
        hasClothReplacements: !!(prof && prof.clothReplacements && prof.clothReplacements.length),
        hasWings: !!(prof && prof.wings),
        hasHalo: !!(prof && prof.haloZone),
        hasSideRibbons: !!(prof && prof.sideRibbons),
        hasEnergyFX: !!(prof && prof.energyFX)
      };
    },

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
