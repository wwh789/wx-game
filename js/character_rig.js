(function (Game) {
  'use strict';

  /**
   * 动漫赛璐璐 1×4 横向序列帧渲染模块（v1.7 懒加载与轻量受击闪白优化）：
   * - 首屏仅立即预加载 cat_lv1 与 3 类小怪（mob_swarm / mob_charger / mob_tank）；
   *   cat_lv5 / cat_lv10 / cat_lv15 与 boss_cat 在进入游戏后后台异步懒加载，缩短首屏等待时间
   * - 8 张序列帧已离线压缩至 1:1 紧凑高清尺寸（384×96 ~ 896×224），运行期直接复用原生 Image
   *   做 drawImage 矩形裁剪；仅在 img.onload 时一次性离屏预烘焙 1 张对应纯白/红光剪影条用于受击闪白，
   *   严禁在每帧绘制循环中使用 ctx.filter 或新建临时 canvas（100% 兼容 file://）
   * - 所有素材原生朝右，向左移动时使用 ctx.scale(-1, 1) 水平镜像翻转
   */
  var TWO_PI = Math.PI * 2;
  var HERO_KEYS = ['cat_lv1', 'cat_lv5', 'cat_lv10', 'cat_lv15'];
  var LAZY_ORDER = ['cat_lv5', 'cat_lv10', 'cat_lv15', 'boss'];

  var spriteSlots = null;
  var initialized = false;
  var lazyScheduled = false;

  function getSheetCfg() {
    return Game.CONFIG.SPRITE_SHEETS;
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

  function startLoadSlot(slot) {
    if (!slot || slot.loading || slot.loaded || slot.failed) {
      return;
    }
    var cfg = getSheetCfg();
    var frameCount = cfg.FRAME_COUNT || 4;
    var hitTint = slot.spec.isHero ? cfg.HERO_HIT_FLASH_TINT : cfg.MONSTER_HIT_FLASH_TINT;

    slot.loading = true;
    var img = new Image();
    slot.img = img;

    img.onload = function () {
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
        slot.loaded = true;
        slot.loading = false;
      }
    };

    img.onerror = function () {
      slot.failed = true;
      slot.loading = false;
    };

    img.src = slot.spec.path;
  }

  function initSpriteRegistry() {
    if (initialized && spriteSlots) {
      return spriteSlots;
    }
    initialized = true;
    spriteSlots = {};

    var cfg = getSheetCfg();
    var assets = cfg.ASSETS;
    var keys = Object.keys(assets);

    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var spec = assets[key];
      var slot = {
        key: key,
        spec: spec,
        lazy: !!spec.lazy,
        img: null,
        loading: false,
        loaded: false,
        failed: false,
        flashCanvas: null,
        frameW: 0,
        frameH: 0,
        flashBytes: 0
      };
      spriteSlots[key] = slot;

      // 首屏仅立即加载非懒加载资产（cat_lv1 + 3 类小怪）
      if (!slot.lazy) {
        startLoadSlot(slot);
      }
    }

    return spriteSlots;
  }

  /**
   * 进入游戏后在后台错峰异步加载 cat_lv5 / cat_lv10 / cat_lv15 / boss_cat
   */
  function scheduleLazyLoads() {
    if (!spriteSlots) {
      initSpriteRegistry();
    }
    if (lazyScheduled) {
      return;
    }
    lazyScheduled = true;

    var cfg = getSheetCfg();
    var baseDelay = cfg.LAZY_LOAD_START_DELAY_MS !== undefined ? cfg.LAZY_LOAD_START_DELAY_MS : 800;
    var stagger = cfg.LAZY_LOAD_STAGGER_MS !== undefined ? cfg.LAZY_LOAD_STAGGER_MS : 450;

    for (var i = 0; i < LAZY_ORDER.length; i++) {
      (function (assetKey, delayMs) {
        var trigger = function () {
          var s = spriteSlots && spriteSlots[assetKey];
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
      })(LAZY_ORDER[i], baseDelay + i * stagger);
    }
  }

  function ensureSlotLoading(key) {
    if (!spriteSlots) {
      initSpriteRegistry();
    }
    var slot = spriteSlots[key];
    if (slot && !slot.loaded && !slot.loading && !slot.failed) {
      startLoadSlot(slot);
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
      ? (slot.flashCanvas || slot.img)
      : slot.img;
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
   * 主角 4 阶橘猫序列帧绘制（若高阶贴图仍在后台解码则平滑回退至最近已加载低阶，杜绝隐身帧）
   */
  function drawHero(c, stageIdx, animState) {
    if (!spriteSlots) {
      initSpriteRegistry();
    }
    var idx = stageIdx < 0 ? 0 : (stageIdx >= HERO_KEYS.length ? HERO_KEYS.length - 1 : stageIdx);
    var slot = ensureSlotLoading(HERO_KEYS[idx]);
    if (!slot || !slot.loaded) {
      for (var fb = idx - 1; fb >= 0; fb--) {
        var fallbackSlot = spriteSlots[HERO_KEYS[fb]];
        if (fallbackSlot && fallbackSlot.loaded) {
          slot = fallbackSlot;
          break;
        }
      }
      if (!slot || !slot.loaded) {
        return;
      }
    }

    var cfg = getSheetCfg();
    var spec = slot.spec;
    var frameCount = cfg.FRAME_COUNT || 4;
    var frameIdx;

    if (animState && animState.moveBlend > 0.08) {
      frameIdx = Math.floor(Math.abs(animState.walkPhase) * (cfg.HERO_WALK_PHASE_TO_FRAME || 0.92)) % frameCount;
    } else if (spec.alwaysAnimate && animState) {
      frameIdx = Math.floor(Math.abs(animState.idleTime) * (cfg.HERO_FLY_IDLE_FPS || 5.2)) % frameCount;
    } else {
      frameIdx = spec.idleFrame !== undefined ? spec.idleFrame : 0;
    }

    var drawSize = spec.drawSize;
    var isHurt = !!(animState && animState.isHurtFlash);
    drawSpriteFrame(c, slot, frameIdx, drawSize, drawSize, isHurt);
  }

  /**
   * 3 类小怪（影魔小兽 / 狂暴红角魔 / 重铠影魔）原生 drawImage 极速切帧绘制
   * - 严禁每帧使用 ctx.filter 或临时 canvas：受击直接切至一次性预烘焙纯白剪影条
   */
  function drawBakedMonster(c, typeKey, x, y, facingSign, animPhase, scaleW, scaleH, isHitFlash, isCrouchWindup) {
    if (!spriteSlots) {
      initSpriteRegistry();
    }
    var slot = spriteSlots[typeKey];
    if (!slot || !slot.loaded) {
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
    var src = isHitFlash ? (slot.flashCanvas || slot.img) : slot.img;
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
   * 关底 BOSS · 暗影猫王序列帧绘制（放大体积 + 脚底常驻高对比脉冲危险红环 + 二阶段气焰）
   */
  function drawBoss(c, e, sx, sy, state) {
    if (!spriteSlots) {
      initSpriteRegistry();
    }
    var slot = ensureSlotLoading('boss');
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

    // 1. 脚底接地阴影（高对比脉冲危险红圈移至最高战斗危险层 renderLayer6bEnemyDangerTelegraphs，确保压过所有武器特效）
    c.save();
    c.fillStyle = 'rgba(4, 6, 14, 0.54)';
    c.beginPath();
    c.ellipse(sx, sy + r * 0.68, r * 1.06, r * 0.42, 0, 0, TWO_PI);
    c.fill();
    c.restore();

    // 2. 周身暗紫红气焰（lowPerfMode 下跳过多余装饰外晕，仅保留冲刺残影）
    if (!skipOuterGlow || isDash) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      if (!skipOuterGlow) {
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

    // 3. 绘制 boss_cat.png 4 帧序列帧（向左移动水平镜像，受击切换预烘焙纯白剪影）
    if (!slot || !slot.loaded) {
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

    // 4. 二阶段 20% 全体减伤护盾微光（暗紫红能量护盾环，零 shadowBlur，不遮挡 Boss 本体轮廓）
    if (isPhase2) {
      var p2 = bossCfg.PHASE2;
      var shieldPulse = 0.86 + Math.sin(t * 6.8) * 0.14;
      var shieldR = r * 1.32;
      var shieldCy = drawY - r * 0.24;
      c.save();
      c.translate(drawX, shieldCy);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.72 * shieldPulse;

      // 柔和暗紫红球形能量微光边
      c.strokeStyle = (p2 && p2.SHIELD_COLOR) || 'rgba(182, 54, 148, 0.34)';
      c.lineWidth = skipOuterGlow ? 3.0 : 6.2;
      c.beginPath();
      c.ellipse(0, 0, shieldR, shieldR * 1.06, 0, 0, TWO_PI);
      c.stroke();

      // 旋转分段护盾弧线（清晰传达减伤护盾激活态）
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

    scheduleLazyLoads: scheduleLazyLoads,

    preloadAllNow: function () {
      if (!spriteSlots) {
        initSpriteRegistry();
      }
      var keys = Object.keys(spriteSlots);
      for (var i = 0; i < keys.length; i++) {
        startLoadSlot(spriteSlots[keys[i]]);
      }
    },

    drawHero: drawHero,
    drawBakedMonster: drawBakedMonster,
    drawBoss: drawBoss,

    getSpriteStats: function () {
      if (!spriteSlots) {
        initSpriteRegistry();
      }
      var keys = Object.keys(spriteSlots);
      var loadedCount = 0;
      var eagerLoaded = 0;
      var lazyLoaded = 0;
      var totalFlashBytes = 0;
      var details = {};
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var s = spriteSlots[k];
        if (s.loaded) {
          loadedCount += 1;
          if (s.lazy) lazyLoaded += 1;
          else eagerLoaded += 1;
        }
        totalFlashBytes += s.flashBytes || 0;
        details[k] = {
          lazy: s.lazy,
          loading: s.loading,
          loaded: s.loaded,
          failed: s.failed,
          framePixels: s.frameW + 'x' + s.frameH,
          drawSize: s.spec.drawSize,
          flashMemoryKB: Math.round(((s.flashBytes || 0) / 1024) * 10) / 10
        };
      }
      return {
        totalSheets: keys.length,
        loadedSheets: loadedCount,
        eagerLoaded: eagerLoaded,
        lazyLoaded: lazyLoaded,
        totalFlashMB: Math.round((totalFlashBytes / (1024 * 1024)) * 100) / 100,
        details: details
      };
    }
  };
})(window.Game = window.Game || {});
