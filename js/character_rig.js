(function (Game) {
  'use strict';

  /**
   * 动漫赛璐璐 1×4 横向序列帧渲染模块（v1.6）：
   * - 彻底弃用几何简笔画 Canvas 角色代码，全量预加载 assets/sprites/ 下的 8 张 1×4 横向序列帧 PNG
   * - 加载完成后自动一次性缩样预烘焙至紧凑离屏条带（普通态 + 受击半透明红/白滤镜覆盖态），
   *   释放原始 4096×1024 巨图内存并确保 200+ 怪原生 drawImage 裁剪稳跑 60 FPS
   * - 所有素材原生朝右，向左移动时通过 ctx.scale(-1, 1) 水平镜像翻转
   */
  var TWO_PI = Math.PI * 2;
  var HERO_KEYS = ['cat_lv1', 'cat_lv5', 'cat_lv10', 'cat_lv15'];

  var spriteSlots = null;
  var initialized = false;

  function getSheetCfg() {
    return Game.CONFIG.SPRITE_SHEETS;
  }

  function bakeCompactStrip(img, spec, frameCount, hitTint) {
    var bakeSize = spec.bakeFrameSize || 128;
    var stripW = bakeSize * frameCount;
    var stripH = bakeSize;

    // 1. 高质量预滤波缩样条带（将 4096×1024 一次性降采样至紧凑 2x 条带，运行期 drawImage 极速且无锯齿）
    var normalCanvas = document.createElement('canvas');
    normalCanvas.width = stripW;
    normalCanvas.height = stripH;
    var nc = normalCanvas.getContext('2d');
    nc.imageSmoothingEnabled = true;
    if (typeof nc.imageSmoothingQuality === 'string') {
      nc.imageSmoothingQuality = 'high';
    }
    nc.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, 0, 0, stripW, stripH);

    // 2. 受击半透明白光/红光覆盖条带（仅合成 source-atop，不调用 getImageData，100% 兼容 file://）
    var flashCanvas = document.createElement('canvas');
    flashCanvas.width = stripW;
    flashCanvas.height = stripH;
    var fc = flashCanvas.getContext('2d');
    fc.drawImage(normalCanvas, 0, 0);
    fc.globalCompositeOperation = 'source-atop';
    fc.fillStyle = hitTint;
    fc.fillRect(0, 0, stripW, stripH);
    fc.globalCompositeOperation = 'source-over';

    return {
      normalCanvas: normalCanvas,
      flashCanvas: flashCanvas,
      frameW: bakeSize,
      frameH: bakeSize,
      bytes: stripW * stripH * 4 * 2
    };
  }

  function loadAllSpriteSheets() {
    if (initialized && spriteSlots) {
      return spriteSlots;
    }
    initialized = true;
    spriteSlots = {};

    var cfg = getSheetCfg();
    var assets = cfg.ASSETS;
    var frameCount = cfg.FRAME_COUNT || 4;
    var keys = Object.keys(assets);

    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var spec = assets[key];
      var hitTint = spec.isHero ? cfg.HERO_HIT_FLASH_TINT : cfg.MONSTER_HIT_FLASH_TINT;
      var slot = {
        key: key,
        spec: spec,
        img: new Image(),
        loaded: false,
        failed: false,
        normalCanvas: null,
        flashCanvas: null,
        frameW: 0,
        frameH: 0,
        bytes: 0
      };

      (function (s, sp, tint) {
        s.img.onload = function () {
          if (s.img.naturalWidth > 0 && s.img.naturalHeight > 0) {
            try {
              var baked = bakeCompactStrip(s.img, sp, frameCount, tint);
              s.normalCanvas = baked.normalCanvas;
              s.flashCanvas = baked.flashCanvas;
              s.frameW = baked.frameW;
              s.frameH = baked.frameH;
              s.bytes = baked.bytes;
              s.loaded = true;
              // 烘焙完成后释放原始 4096px 大图引用以节省内存
              s.img = null;
            } catch (err) {
              // 极端环境回退至直接裁剪原图
              s.frameW = Math.floor(s.img.naturalWidth / frameCount);
              s.frameH = s.img.naturalHeight;
              s.loaded = true;
            }
          }
        };
        s.img.onerror = function () {
          s.failed = true;
        };
      })(slot, spec, hitTint);

      slot.img.src = spec.path;
      spriteSlots[key] = slot;
    }

    return spriteSlots;
  }

  /**
   * 通用单帧裁剪绘制：anchor 位于 (0, 0)，水平居中、脚底对齐 anchorY
   */
  function drawSpriteFrame(c, slot, frameIdx, drawW, drawH, useFlash) {
    if (!slot || !slot.loaded) {
      return false;
    }
    var src = useFlash
      ? (slot.flashCanvas || slot.normalCanvas || slot.img)
      : (slot.normalCanvas || slot.img);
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
   * 主角 4 阶橘猫序列帧绘制（调用方已完成脚底锚点平移与 facingSign 镜像翻转）
   */
  function drawHero(c, stageIdx, animState) {
    if (!spriteSlots) {
      loadAllSpriteSheets();
    }
    var idx = stageIdx < 0 ? 0 : (stageIdx >= HERO_KEYS.length ? HERO_KEYS.length - 1 : stageIdx);
    var slot = spriteSlots[HERO_KEYS[idx]];
    if (!slot || !slot.loaded) {
      return;
    }

    var cfg = getSheetCfg();
    var spec = slot.spec;
    var frameCount = cfg.FRAME_COUNT || 4;
    var frameIdx;

    if (animState && animState.moveBlend > 0.08) {
      // 跑动时按 walkPhase 流畅循环 0 -> 1 -> 2 -> 3 -> 0
      frameIdx = Math.floor(Math.abs(animState.walkPhase) * (cfg.HERO_WALK_PHASE_TO_FRAME || 0.92)) % frameCount;
    } else if (spec.alwaysAnimate && animState) {
      // Lv.15 圣尊橘神待机保持金翼扇动循环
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
   */
  function drawBakedMonster(c, typeKey, x, y, facingSign, animPhase, scaleW, scaleH, isHitFlash, isCrouchWindup) {
    if (!spriteSlots) {
      loadAllSpriteSheets();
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
      // 狂暴红角魔蓄力时切至第 2 帧低伏蓄势姿态
      frameIdx = 1;
    } else {
      var phaseScale = spec.phaseScale || 1.0;
      frameIdx = Math.floor(Math.abs(animPhase) * phaseScale) % frameCount;
    }

    var drawW = spec.drawSize * scaleW;
    var drawH = spec.drawSize * scaleH;
    var src = isHitFlash ? (slot.flashCanvas || slot.normalCanvas || slot.img) : (slot.normalCanvas || slot.img);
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
      loadAllSpriteSheets();
    }
    var slot = spriteSlots.boss;
    var bossCfg = Game.CONFIG.BOSS;
    var chargeCfg = bossCfg.CHARGE;
    var vis = bossCfg.VISUAL;
    var aiState = Game.Combat ? Game.Combat.AI_STATE : { CHASE: 0, WINDUP: 1, DASH: 2 };

    var isPhase2 = e.bossPhase >= 2;
    var isWindup = e.aiState === aiState.WINDUP;
    var isDash = e.aiState === aiState.DASH;
    var isFlash = e.hitFlash > 0;
    var r = e.radius;
    var t = (state && state.elapsedTime) || 0;
    var hop = Math.abs(Math.sin(e.animPhase));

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

    // 1. 脚底常驻高对比脉冲危险红环（确保满屏满级技能下 Boss 位置清晰锁定）
    var ringPulse = 1 + Math.sin(t * vis.DANGER_RING_PULSE_FREQ) * 0.07;
    var ringR = r * vis.DANGER_RING_RADIUS_MULT * ringPulse;
    c.save();
    c.translate(sx, sy + r * 0.68);
    c.fillStyle = vis.DANGER_RING_FILL;
    c.beginPath();
    c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
    c.fill();

    c.strokeStyle = isPhase2 ? vis.OUTLINE_P2 : vis.OUTLINE_P1;
    c.lineWidth = isPhase2 ? 3.8 : 3.0;
    c.beginPath();
    c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
    c.stroke();

    c.strokeStyle = vis.DANGER_RING_GOLD;
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(0, 0, ringR * 0.82, ringR * 0.36, 0, 0, TWO_PI);
    c.stroke();
    c.restore();

    // 2. 周身暗紫红气焰（二阶段显著加剧，lighter 零 shadowBlur）
    c.save();
    c.globalCompositeOperation = 'lighter';
    var flameCount = isPhase2 ? 7 : 4;
    for (var fi = 0; fi < flameCount; fi++) {
      var fAng = t * (isPhase2 ? 2.6 : 1.5) + (TWO_PI * fi) / flameCount;
      var fx = drawX + Math.cos(fAng) * (r * 1.02);
      var fy = drawY - 12 + Math.sin(fAng) * (r * 0.58) - ((t * 28 + fi * 17) % 18);
      var fSize = (isPhase2 ? 12 : 8) + Math.sin(t * 7 + fi) * 2.5;
      c.fillStyle = isPhase2 ? vis.AURA_P2 : vis.AURA_P1;
      c.beginPath();
      c.moveTo(fx, fy - fSize);
      c.lineTo(fx + fSize * 0.55, fy);
      c.lineTo(fx, fy + fSize * 0.7);
      c.lineTo(fx - fSize * 0.55, fy);
      c.closePath();
      c.fill();
    }

    // 冲刺残影
    if (isDash) {
      c.fillStyle = vis.DASH_TRAIL;
      c.beginPath();
      c.ellipse(drawX - e.chargeDirX * r * 0.9, drawY - e.chargeDirY * r * 0.9, r * 1.08, r * 0.82, 0, 0, TWO_PI);
      c.fill();
    }
    c.restore();

    // 3. 绘制 boss_cat.png 4 帧序列帧（向左移动水平镜像，受击叠加白光滤镜，动作不中断）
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
  }

  Game.CharacterRig = {
    init: function () {
      loadAllSpriteSheets();
    },

    drawHero: drawHero,
    drawBakedMonster: drawBakedMonster,
    drawBoss: drawBoss,

    getSpriteStats: function () {
      if (!spriteSlots) {
        loadAllSpriteSheets();
      }
      var keys = Object.keys(spriteSlots);
      var loadedCount = 0;
      var totalBytes = 0;
      var details = {};
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var s = spriteSlots[k];
        if (s.loaded) loadedCount += 1;
        totalBytes += s.bytes || 0;
        details[k] = {
          loaded: s.loaded,
          failed: s.failed,
          framePixels: s.frameW + 'x' + s.frameH,
          drawSize: s.spec.drawSize,
          memoryKB: Math.round(((s.bytes || 0) / 1024) * 10) / 10
        };
      }
      return {
        totalSheets: keys.length,
        loadedSheets: loadedCount,
        totalMB: Math.round((totalBytes / (1024 * 1024)) * 100) / 100,
        details: details
      };
    }
  };
})(window.Game = window.Game || {});
