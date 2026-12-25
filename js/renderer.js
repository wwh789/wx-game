(function (Game) {
  'use strict';

  /**
   * 渲染器模块：
   * - 管理 9:16 竖屏自适应与高 DPI（devicePixelRatio）缩放
   * - 严格按 7 层渲染顺序从底到顶绘制，确保任何特效绝不遮挡主角
   * - 复用预创建渐变对象与离屏怪物图章，保证 350 怪 + 4 武器 + 大招流畅运行
   */
  var TWO_PI = Math.PI * 2;

  var canvas = null;
  var frameEl = null;
  var ctx = null;
  var scaleX = 1;
  var scaleY = 1;
  var currentDpr = 1;

  // 预创建可复用的渐变对象与离屏高清图章
  var vignetteGradient = null;
  var haloGradient = null;
  var tierAuraGradients = null;
  var headFurGradient = null;
  var bodyFurGradient = null;
  var enemySprites = null;
  var expGemSprites = null;
  var potionSprite = null;
  var evolutionSprites = null;

  function loadEvolutionSprites() {
    var stages = Game.CONFIG.EVOLUTION_STAGES;
    evolutionSprites = [];
    for (var i = 0; i < stages.length; i++) {
      var entry = {
        img: new Image(),
        loaded: false,
        failed: false
      };
      (function (slot) {
        slot.img.onload = function () {
          if (slot.img.naturalWidth > 0 && slot.img.naturalHeight > 0) {
            slot.loaded = true;
          }
        };
        slot.img.onerror = function () {
          slot.failed = true;
        };
      })(entry);
      entry.img.src = stages[i].imagePath;
      evolutionSprites.push(entry);
    }
  }

  function buildCachedGradients() {
    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var arena = cfg.ARENA;
    var v = cfg.PLAYER.VISUAL;

    var cx = w * 0.5;
    var cy = h * 0.5;
    var maxR = Math.hypot(cx, cy);
    vignetteGradient = ctx.createRadialGradient(
      cx, cy, maxR * arena.VIGNETTE_INNER_RATIO,
      cx, cy, maxR * arena.VIGNETTE_OUTER_RATIO
    );
    vignetteGradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignetteGradient.addColorStop(1, arena.VIGNETTE_EDGE_COLOR);

    haloGradient = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1);
    haloGradient.addColorStop(0, v.HALO_INNER_COLOR);
    haloGradient.addColorStop(0.55, v.HALO_MID_COLOR);
    haloGradient.addColorStop(1, v.HALO_OUTER_COLOR);

    // 预创建 4 阶脚底法阵柔和中心光晕渐变（每帧零新建渐变）
    var tiers = cfg.PLAYER.SPRITE_ANIM.TIERS;
    tierAuraGradients = [];
    for (var ti = 0; ti < tiers.length; ti++) {
      var tg = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
      tg.addColorStop(0, tiers[ti].glowInner);
      tg.addColorStop(1, tiers[ti].glowOuter);
      tierAuraGradients.push(tg);
    }

    headFurGradient = ctx.createLinearGradient(
      0, v.HEAD_OFFSET_Y - v.HEAD_RY,
      0, v.HEAD_OFFSET_Y + v.HEAD_RY
    );
    headFurGradient.addColorStop(0, v.FUR_HIGHLIGHT);
    headFurGradient.addColorStop(0.55, v.FUR_PRIMARY);
    headFurGradient.addColorStop(1, v.FUR_SHADOW);

    bodyFurGradient = ctx.createLinearGradient(
      0, v.BODY_OFFSET_Y - v.BODY_RY,
      0, v.BODY_OFFSET_Y + v.BODY_RY
    );
    bodyFurGradient.addColorStop(0, v.FUR_PRIMARY);
    bodyFurGradient.addColorStop(1, v.FUR_SHADOW);
  }

  /**
   * 离屏烘焙 3 种小影子团子的矢量精灵图章（含受击闪白图章），运行时单次 drawImage
   */
  function createEnemySpriteStamp(typeKey, facingSign, windupEyes, isHitFlash) {
    var enemyCfg = Game.CONFIG.ENEMIES;
    var spec = enemyCfg.TYPES[typeKey];
    var scale = enemyCfg.SPRITE_SCALE;
    var pad = enemyCfg.SPRITE_PADDING;
    var r = spec.radius;
    var logicalSize = Math.ceil((r * 1.4 + pad) * 2);

    var off = document.createElement('canvas');
    off.width = Math.ceil(logicalSize * scale);
    off.height = Math.ceil(logicalSize * scale);
    var c = off.getContext('2d');
    c.scale(scale, scale);

    var cx = logicalSize * 0.5;
    var cy = logicalSize * 0.5;
    var rx = r * 1.04;
    var ry = r * 0.96;
    var eyeLookX = facingSign * (r * 0.14);

    c.lineJoin = 'round';
    c.lineCap = 'round';

    var flashColor = enemyCfg.HIT_FLASH_COLOR;

    if (typeKey === 'swarm') {
      c.fillStyle = isHitFlash ? flashColor : spec.bodyColor;
      c.strokeStyle = isHitFlash ? flashColor : spec.rimColor;
      c.lineWidth = spec.rimWidth;
      c.beginPath();
      c.ellipse(cx, cy, rx, ry, 0, 0, TWO_PI);
      c.fill();
      c.stroke();

      if (!isHitFlash) {
        c.fillStyle = spec.highlightColor;
        c.beginPath();
        c.ellipse(cx - rx * 0.16, cy - ry * 0.34, rx * 0.52, ry * 0.28, -0.2, 0, TWO_PI);
        c.fill();

        var sEyeY = cy + spec.eyeOffsetY;
        c.fillStyle = spec.eyeColor;
        c.beginPath();
        c.arc(cx - spec.eyeOffsetX + eyeLookX, sEyeY, spec.eyeRadius, 0, TWO_PI);
        c.arc(cx + spec.eyeOffsetX + eyeLookX, sEyeY, spec.eyeRadius, 0, TWO_PI);
        c.fill();
      }
    } else if (typeKey === 'tank') {
      c.fillStyle = isHitFlash ? flashColor : spec.crestColor;
      c.strokeStyle = isHitFlash ? flashColor : spec.rimColor;
      c.lineWidth = spec.rimWidth;
      c.beginPath();
      c.moveTo(cx - rx * 0.62, cy - ry * 0.55);
      c.lineTo(cx - rx * 0.42, cy - ry * 1.15);
      c.lineTo(cx - rx * 0.08, cy - ry * 0.78);
      c.lineTo(cx + rx * 0.08, cy - ry * 0.78);
      c.lineTo(cx + rx * 0.42, cy - ry * 1.15);
      c.lineTo(cx + rx * 0.62, cy - ry * 0.55);
      c.closePath();
      c.fill();
      c.stroke();

      c.fillStyle = isHitFlash ? flashColor : spec.bodyColor;
      c.beginPath();
      c.ellipse(cx, cy, rx * 1.02, ry * 0.96, 0, 0, TWO_PI);
      c.fill();
      c.stroke();

      if (!isHitFlash) {
        c.fillStyle = spec.highlightColor;
        c.beginPath();
        c.ellipse(cx, cy - ry * 0.36, rx * 0.64, ry * 0.30, 0, 0, TWO_PI);
        c.fill();

        var tEyeY = cy + spec.eyeOffsetY;
        var tEyeDX = spec.eyeOffsetX;
        c.fillStyle = spec.eyeColor;
        c.beginPath();
        c.arc(cx - tEyeDX + eyeLookX, tEyeY, spec.eyeRadius, 0, TWO_PI);
        c.arc(cx + tEyeDX + eyeLookX, tEyeY, spec.eyeRadius, 0, TWO_PI);
        c.fill();

        c.strokeStyle = spec.rimColor;
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(cx - tEyeDX - 4 + eyeLookX, tEyeY - 4.2);
        c.lineTo(cx - tEyeDX + 4 + eyeLookX, tEyeY - 1.6);
        c.moveTo(cx + tEyeDX + 4 + eyeLookX, tEyeY - 4.2);
        c.lineTo(cx + tEyeDX - 4 + eyeLookX, tEyeY - 1.6);
        c.stroke();
      }
    } else {
      c.fillStyle = isHitFlash ? flashColor : spec.hornColor;
      c.strokeStyle = isHitFlash ? flashColor : spec.rimColor;
      c.lineWidth = spec.rimWidth;
      c.beginPath();
      c.moveTo(cx - rx * 0.72, cy - ry * 0.35);
      c.lineTo(cx - rx * 0.92, cy - ry * 1.24);
      c.lineTo(cx - rx * 0.22, cy - ry * 0.72);
      c.closePath();
      c.fill();
      c.stroke();

      c.beginPath();
      c.moveTo(cx + rx * 0.72, cy - ry * 0.35);
      c.lineTo(cx + rx * 0.92, cy - ry * 1.24);
      c.lineTo(cx + rx * 0.22, cy - ry * 0.72);
      c.closePath();
      c.fill();
      c.stroke();

      c.fillStyle = isHitFlash ? flashColor : spec.bodyColor;
      c.beginPath();
      c.ellipse(cx, cy, rx, ry, 0, 0, TWO_PI);
      c.fill();
      c.stroke();

      if (!isHitFlash) {
        c.fillStyle = spec.highlightColor;
        c.beginPath();
        c.ellipse(cx, cy - ry * 0.34, rx * 0.56, ry * 0.28, 0, 0, TWO_PI);
        c.fill();

        var cEyeY = cy + spec.eyeOffsetY;
        var cEyeDX = spec.eyeOffsetX;
        var cEyeR = windupEyes ? spec.eyeRadius * 1.18 : spec.eyeRadius;
        c.fillStyle = windupEyes ? spec.windupEyeColor : spec.eyeColor;
        c.beginPath();
        c.arc(cx - cEyeDX + eyeLookX, cEyeY, cEyeR, 0, TWO_PI);
        c.arc(cx + cEyeDX + eyeLookX, cEyeY, cEyeR, 0, TWO_PI);
        c.fill();
      }
    }

    return {
      canvas: off,
      size: logicalSize
    };
  }

  function buildEnemySprites() {
    enemySprites = {
      swarm: {
        left: createEnemySpriteStamp('swarm', -1, false, false),
        right: createEnemySpriteStamp('swarm', 1, false, false),
        flash: createEnemySpriteStamp('swarm', 1, false, true)
      },
      tank: {
        left: createEnemySpriteStamp('tank', -1, false, false),
        right: createEnemySpriteStamp('tank', 1, false, false),
        flash: createEnemySpriteStamp('tank', 1, false, true)
      },
      charger: {
        left: createEnemySpriteStamp('charger', -1, false, false),
        right: createEnemySpriteStamp('charger', 1, false, false),
        windupLeft: createEnemySpriteStamp('charger', -1, true, false),
        windupRight: createEnemySpriteStamp('charger', 1, true, false),
        flash: createEnemySpriteStamp('charger', 1, false, true)
      }
    };
  }

  /**
   * 离屏预烘焙 3 档经验豆图章（普通绿豆 / 中等青豆 / 合并高经验金豆），保 250 豆流畅渲染
   */
  function createExpGemStamp(tierSpec, scale) {
    var r = tierSpec.radius;
    var logicalSize = Math.ceil((r * 2.2 + 6) * 2);
    var off = document.createElement('canvas');
    off.width = Math.ceil(logicalSize * scale);
    off.height = Math.ceil(logicalSize * scale);
    var c = off.getContext('2d');
    c.scale(scale, scale);

    var cx = logicalSize * 0.5;
    var cy = logicalSize * 0.5;

    // 柔和外发光晕
    var glowGrad = c.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 1.9);
    glowGrad.addColorStop(0, tierSpec.glowColor);
    glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = glowGrad;
    c.beginPath();
    c.arc(cx, cy, r * 1.9, 0, TWO_PI);
    c.fill();

    // 菱形经验晶石本体
    var rx = r * 0.84;
    var ry = r * 1.18;
    c.fillStyle = tierSpec.fillColor;
    c.strokeStyle = tierSpec.rimColor;
    c.lineWidth = 1.6;
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(cx, cy - ry);
    c.lineTo(cx + rx, cy);
    c.lineTo(cx, cy + ry);
    c.lineTo(cx - rx, cy);
    c.closePath();
    c.fill();
    c.stroke();

    // 顶部高光切面
    c.fillStyle = tierSpec.coreColor;
    c.beginPath();
    c.moveTo(cx, cy - ry * 0.65);
    c.lineTo(cx + rx * 0.42, cy - ry * 0.06);
    c.lineTo(cx, cy + ry * 0.14);
    c.lineTo(cx - rx * 0.42, cy - ry * 0.06);
    c.closePath();
    c.fill();

    return {
      canvas: off,
      size: logicalSize
    };
  }

  function buildExpGemSprites() {
    var expCfg = Game.CONFIG.EXP;
    var tiers = expCfg.TIERS;
    var scale = expCfg.SPRITE_SCALE;
    expGemSprites = [];
    for (var i = 0; i < tiers.length; i++) {
      expGemSprites.push(createExpGemStamp(tiers[i], scale));
    }
  }

  function buildPotionSprite() {
    var pv = Game.CONFIG.POTION.VISUAL;
    var r = pv.RADIUS;
    var scale = pv.SPRITE_SCALE;
    var logicalSize = Math.ceil((r + 9) * 2);
    var off = document.createElement('canvas');
    off.width = Math.ceil(logicalSize * scale);
    off.height = Math.ceil(logicalSize * scale);
    var c = off.getContext('2d');
    c.scale(scale, scale);

    var cx = logicalSize * 0.5;
    var cy = logicalSize * 0.5 + 1;

    // 柔和翠绿外光晕
    c.fillStyle = pv.GLOW_COLOR;
    c.beginPath();
    c.arc(cx, cy, r * 1.48, 0, TWO_PI);
    c.fill();

    // 瓶口木塞
    c.fillStyle = pv.CORK_COLOR;
    c.strokeStyle = pv.RIM_COLOR;
    c.lineWidth = 1.4;
    c.beginPath();
    c.rect(cx - 3.6, cy - r - 3.2, 7.2, 4.4);
    c.fill();
    c.stroke();

    // 圆润回血药瓶身
    c.fillStyle = pv.BODY_COLOR;
    c.strokeStyle = pv.RIM_COLOR;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, cy + 1, r, 0, TWO_PI);
    c.fill();
    c.stroke();

    // 左上高光弧
    c.fillStyle = pv.HIGHLIGHT_COLOR;
    c.beginPath();
    c.ellipse(cx - r * 0.34, cy - r * 0.24, r * 0.30, r * 0.16, -0.55, 0, TWO_PI);
    c.fill();

    // 清晰白色急救十字
    c.fillStyle = pv.CROSS_COLOR;
    c.fillRect(cx - 1.7, cy - 3.6, 3.4, 9.2);
    c.fillRect(cx - 4.6, cy - 0.7, 9.2, 3.4);

    potionSprite = {
      canvas: off,
      size: logicalSize
    };
  }

  function resizeCanvas() {
    if (!canvas) {
      return;
    }
    var cfg = Game.CONFIG.CANVAS;
    var designW = cfg.DESIGN_WIDTH;
    var designH = cfg.DESIGN_HEIGHT;
    var targetAspect = designW / designH;

    var winW = window.innerWidth;
    var winH = window.innerHeight;
    var cssW;
    var cssH;

    if (winW / winH > targetAspect) {
      cssH = winH;
      cssW = Math.floor(cssH * targetAspect);
    } else {
      cssW = winW;
      cssH = Math.floor(cssW / targetAspect);
    }

    if (cssW < 1) cssW = 1;
    if (cssH < 1) cssH = 1;

    currentDpr = Math.min(window.devicePixelRatio || 1, cfg.MAX_DPR);

    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    if (frameEl) {
      frameEl.style.width = cssW + 'px';
      frameEl.style.height = cssH + 'px';
    }

    var backingW = Math.round(cssW * currentDpr);
    var backingH = Math.round(cssH * currentDpr);
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    scaleX = canvas.width / designW;
    scaleY = canvas.height / designH;
  }

  // ---- 第 1 层：深色竞技场网格背景 ----
  function renderLayer1Background(c, state) {
    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var arena = cfg.ARENA;
    var tileSize = arena.TILE_SIZE;
    var majorEvery = arena.MAJOR_GRID_EVERY;

    // 略微外扩背景填充，确保震屏偏移时不露黑边
    c.fillStyle = arena.BG_COLOR;
    c.fillRect(-28, -28, w + 56, h + 56);

    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var viewRight = viewLeft + w;
    var viewBottom = viewTop + h;

    var startCol = Math.floor(viewLeft / tileSize);
    var endCol = Math.ceil(viewRight / tileSize);
    var startRow = Math.floor(viewTop / tileSize);
    var endRow = Math.ceil(viewBottom / tileSize);

    c.fillStyle = arena.TILE_ALT_COLOR;
    for (var row = startRow; row <= endRow; row++) {
      var tileScreenY = row * tileSize - viewTop;
      for (var col = startCol; col <= endCol; col++) {
        if (((row + col) & 1) === 0) {
          c.fillRect(col * tileSize - viewLeft, tileScreenY, tileSize, tileSize);
        }
      }
    }

    c.beginPath();
    c.strokeStyle = arena.GRID_LINE_COLOR;
    c.lineWidth = arena.GRID_LINE_WIDTH;
    for (var gx = startCol; gx <= endCol; gx++) {
      if (gx % majorEvery === 0) continue;
      var sx = gx * tileSize - viewLeft;
      c.moveTo(sx, 0);
      c.lineTo(sx, h);
    }
    for (var gy = startRow; gy <= endRow; gy++) {
      if (gy % majorEvery === 0) continue;
      var sy = gy * tileSize - viewTop;
      c.moveTo(0, sy);
      c.lineTo(w, sy);
    }
    c.stroke();

    c.beginPath();
    c.strokeStyle = arena.MAJOR_GRID_LINE_COLOR;
    c.lineWidth = arena.MAJOR_GRID_LINE_WIDTH;
    for (var mgx = startCol; mgx <= endCol; mgx++) {
      if (mgx % majorEvery !== 0) continue;
      var msx = mgx * tileSize - viewLeft;
      c.moveTo(msx, 0);
      c.lineTo(msx, h);
    }
    for (var mgy = startRow; mgy <= endRow; mgy++) {
      if (mgy % majorEvery !== 0) continue;
      var msy = mgy * tileSize - viewTop;
      c.moveTo(0, msy);
      c.lineTo(w, msy);
    }
    c.stroke();

    var dotR = arena.INTERSECTION_DOT_RADIUS;
    c.fillStyle = arena.INTERSECTION_DOT_COLOR;
    c.beginPath();
    for (var dy = startRow; dy <= endRow; dy++) {
      if (dy % majorEvery !== 0) continue;
      var dotY = dy * tileSize - viewTop;
      for (var dx = startCol; dx <= endCol; dx++) {
        if (dx % majorEvery !== 0) continue;
        var dotX = dx * tileSize - viewLeft;
        c.moveTo(dotX + dotR, dotY);
        c.arc(dotX, dotY, dotR, 0, TWO_PI);
      }
    }
    c.fill();

    var originScreenX = -viewLeft;
    var originScreenY = -viewTop;
    var outerR = arena.ORIGIN_RING_RADIUS;
    if (
      originScreenX + outerR >= 0 &&
      originScreenX - outerR <= w &&
      originScreenY + outerR >= 0 &&
      originScreenY - outerR <= h
    ) {
      c.save();
      c.strokeStyle = arena.ORIGIN_COLOR;
      c.lineWidth = arena.ORIGIN_LINE_WIDTH;
      c.beginPath();
      c.arc(originScreenX, originScreenY, outerR, 0, TWO_PI);
      c.stroke();

      c.beginPath();
      c.arc(originScreenX, originScreenY, arena.ORIGIN_RING_INNER_RADIUS, 0, TWO_PI);
      c.stroke();

      var cross = arena.ORIGIN_CROSS_SIZE;
      c.beginPath();
      c.moveTo(originScreenX - cross, originScreenY);
      c.lineTo(originScreenX + cross, originScreenY);
      c.moveTo(originScreenX, originScreenY - cross);
      c.lineTo(originScreenX, originScreenY + cross);
      c.stroke();
      c.restore();
    }

    c.fillStyle = vignetteGradient;
    c.fillRect(0, 0, w, h);
  }

  // ---- 第 2 层：地面掉落物（经验豆）与红线预警 ----
  function renderLayer2GroundAndDrops(c, state) {
    if (!Game.Combat) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;

    // 2a. 经验豆掉落物（走对象池 + 离屏预烘焙图章）
    var gemPool = Game.Combat.getExpGemPool();
    if (gemPool && gemPool.activeCount > 0 && expGemSprites) {
      var expCfg = cfg.EXP;
      var bobAmp = expCfg.BOB_AMP;
      var gItems = gemPool.items;
      var gCount = gemPool.activeCount;
      var maxTierIdx = expGemSprites.length - 1;

      for (var gIdx = 0; gIdx < gCount; gIdx++) {
        var gem = gItems[gIdx];
        var gx = gem.x - viewLeft;
        var gy = gem.y - viewTop;
        if (gx < -28 || gx > w + 28 || gy < -28 || gy > h + 28) {
          continue;
        }
        var tierIdx = gem.tier > maxTierIdx ? maxTierIdx : (gem.tier < 0 ? 0 : gem.tier);
        var stamp = expGemSprites[tierIdx];
        var drawY = gem.magnetState === 0 ? gy - Math.sin(gem.bobPhase) * bobAmp : gy;
        var halfSize = stamp.size * 0.5;
        c.drawImage(stamp.canvas, gx - halfSize, drawY - halfSize, stamp.size, stamp.size);
      }
    }

    // 2a-2. 地面回血药掉落（走对象池，带轻微漂浮呼吸效果）
    var potionPool = Game.Combat.getPotionPool ? Game.Combat.getPotionPool() : null;
    if (potionPool && potionPool.activeCount > 0 && potionSprite) {
      var pBobAmp = cfg.POTION.BOB_AMP;
      var pItems = potionPool.items;
      var pCount = potionPool.activeCount;
      var pHalf = potionSprite.size * 0.5;

      for (var pIdx = 0; pIdx < pCount; pIdx++) {
        var ptn = pItems[pIdx];
        var px = ptn.x - viewLeft;
        var py = ptn.y - viewTop;
        if (px < -32 || px > w + 32 || py < -32 || py > h + 32) {
          continue;
        }
        var pDrawY = ptn.magnetState === 0 ? py - Math.sin(ptn.bobPhase) * pBobAmp : py;
        c.drawImage(potionSprite.canvas, px - pHalf, pDrawY - pHalf, potionSprite.size, potionSprite.size);
      }
    }

    // 2b. 冲锋怪与关底 Boss 地面红线预警
    var pool = Game.Combat.getEnemyPool();
    if (!pool || pool.activeCount === 0) {
      return;
    }

    var chargerCfg = cfg.ENEMIES.CHARGER;
    var bossChargeCfg = cfg.BOSS.CHARGE;
    var windupState = Game.Combat.AI_STATE.WINDUP;
    var items = pool.items;
    var count = pool.activeCount;

    c.lineCap = 'round';
    c.lineJoin = 'round';

    for (var i = 0; i < count; i++) {
      var e = items[i];
      if ((e.type !== 'charger' && e.type !== 'boss') || e.aiState !== windupState) {
        continue;
      }

      var isBossLine = e.type === 'boss';
      var lineCfg = isBossLine ? bossChargeCfg : chargerCfg;
      var pad = lineCfg.TELEGRAPH_BEAM_WIDTH;

      var sx = e.telegraphStartX - viewLeft;
      var sy = e.telegraphStartY - viewTop;
      var ex = e.telegraphEndX - viewLeft;
      var ey = e.telegraphEndY - viewTop;

      var minX = sx < ex ? sx : ex;
      var maxX = sx > ex ? sx : ex;
      var minY = sy < ey ? sy : ey;
      var maxY = sy > ey ? sy : ey;
      if (maxX < -pad || minX > w + pad || maxY < -pad || minY > h + pad) {
        continue;
      }

      var prog = e.telegraphProgress;
      var dirX = e.chargeDirX;
      var dirY = e.chargeDirY;
      var perpX = -dirY;
      var perpY = dirX;

      c.strokeStyle = lineCfg.TELEGRAPH_BEAM_COLOR;
      c.lineWidth = lineCfg.TELEGRAPH_BEAM_WIDTH;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(ex, ey);
      c.stroke();

      var fillEndX = sx + (ex - sx) * prog;
      var fillEndY = sy + (ey - sy) * prog;
      c.strokeStyle = lineCfg.TELEGRAPH_FILL_COLOR;
      c.lineWidth = lineCfg.TELEGRAPH_BEAM_WIDTH * 0.62;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(fillEndX, fillEndY);
      c.stroke();

      var pulseFlash = prog > 0.72 && Math.sin(prog * 38) > 0;
      c.strokeStyle = pulseFlash ? lineCfg.TELEGRAPH_PULSE_COLOR : lineCfg.TELEGRAPH_CORE_COLOR;
      c.lineWidth = lineCfg.TELEGRAPH_CORE_WIDTH;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(ex, ey);
      c.stroke();

      var arrow = lineCfg.TELEGRAPH_ARROW_SIZE;
      var backX = ex - dirX * arrow;
      var backY = ey - dirY * arrow;
      c.beginPath();
      c.moveTo(backX + perpX * (arrow * 0.65), backY + perpY * (arrow * 0.65));
      c.lineTo(ex, ey);
      c.lineTo(backX - perpX * (arrow * 0.65), backY - perpY * (arrow * 0.65));
      c.stroke();

      var ringR = e.radius * (1.35 - prog * 0.35);
      c.strokeStyle = lineCfg.TELEGRAPH_RING_COLOR;
      c.lineWidth = isBossLine ? 3.2 : 2;
      c.beginPath();
      c.ellipse(sx, sy + e.radius * 0.55, ringR, ringR * 0.55, 0, 0, TWO_PI);
      c.stroke();
    }
  }

  // ---- 第 3 层：低透明度底层范围特效（冰霜新星、火球爆波、哈气清波、Boss/复活波纹、冰冻脚环） ----
  function renderLayer3BottomEffects(c, state) {
    if (!Game.Combat) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var frostCfg = cfg.WEAPONS.frostNova;
    var fireCfg = cfg.WEAPONS.fireball;
    var ultCfg = cfg.ULTIMATE;
    var bossCfg = cfg.BOSS;
    var revCfg = cfg.REVIVE;

    // 3a. 池化底层范围波纹（全部在怪物层与主角层之下，绝不遮挡主角）
    var gPool = Game.Combat.getGroundEffectPool();
    if (gPool && gPool.activeCount > 0) {
      var gItems = gPool.items;
      var gCount = gPool.activeCount;

      c.save();
      for (var i = 0; i < gCount; i++) {
        var g = gItems[i];
        var t = g.duration > 0 ? g.timer / g.duration : 1;
        if (t < 0) t = 0;
        if (t > 1) t = 1;

        var invT = 1 - t;
        var ease = 1 - invT * invT * invT;
        var curR = g.maxRadius * (0.18 + 0.82 * ease);
        var sx = g.x - viewLeft;
        var sy = g.y - viewTop;

        if (sx + curR < -20 || sx - curR > w + 20 || sy + curR < -20 || sy - curR > h + 20) {
          continue;
        }

        c.globalAlpha = invT;

        if (g.kind === 'frostNova') {
          // 1. 淡冰蓝霜雾底面
          c.fillStyle = frostCfg.mistFillColor;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.fillStyle = frostCfg.mistCoreColor;
          c.beginPath();
          c.arc(sx, sy, curR * 0.56, 0, TWO_PI);
          c.fill();

          // 2. 外缘尖刺冰晶轮廓（交替尖刺多边形，零 shadowBlur）
          var spikes = frostCfg.spikeCount;
          var spikeDepth = curR * frostCfg.spikeDepthRatio;
          var rotBase = t * frostCfg.snowflakeRotSpeed;
          c.strokeStyle = frostCfg.strokeColor;
          c.lineWidth = frostCfg.strokeWidth * (0.55 + 0.45 * invT);
          c.lineJoin = 'miter';
          c.beginPath();
          for (var sk = 0; sk < spikes * 2; sk++) {
            var sAng = (TWO_PI * sk) / (spikes * 2) + rotBase * 0.5;
            var sRad = (sk & 1) === 0 ? curR + spikeDepth * (0.5 + 0.5 * invT) : curR - spikeDepth * 0.32;
            var px = sx + Math.cos(sAng) * sRad;
            var py = sy + Math.sin(sAng) * sRad;
            if (sk === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.closePath();
          c.stroke();

          // 3. 旋转六角雪花几何放射骨架（6 主轴 + 双层冰晶分叉 + 内六边形）
          var arms = frostCfg.snowflakeArms;
          c.strokeStyle = frostCfg.snowflakeColor;
          c.lineWidth = 2.0;
          c.beginPath();
          for (var a = 0; a < arms; a++) {
            var armAng = (TWO_PI * a) / arms + rotBase;
            var ca = Math.cos(armAng);
            var sa = Math.sin(armAng);
            c.moveTo(sx + ca * (curR * 0.14), sy + sa * (curR * 0.14));
            c.lineTo(sx + ca * (curR * 0.96), sy + sa * (curR * 0.96));

            // 两条 V 型结晶分叉
            var b1R = curR * 0.54;
            var b1Len = curR * 0.22;
            var b1x = sx + ca * b1R;
            var b1y = sy + sa * b1R;
            c.moveTo(b1x + Math.cos(armAng + 0.62) * b1Len, b1y + Math.sin(armAng + 0.62) * b1Len);
            c.lineTo(b1x, b1y);
            c.lineTo(b1x + Math.cos(armAng - 0.62) * b1Len, b1y + Math.sin(armAng - 0.62) * b1Len);

            var b2R = curR * 0.78;
            var b2Len = curR * 0.15;
            var b2x = sx + ca * b2R;
            var b2y = sy + sa * b2R;
            c.moveTo(b2x + Math.cos(armAng + 0.65) * b2Len, b2y + Math.sin(armAng + 0.65) * b2Len);
            c.lineTo(b2x, b2y);
            c.lineTo(b2x + Math.cos(armAng - 0.65) * b2Len, b2y + Math.sin(armAng - 0.65) * b2Len);
          }
          c.stroke();

          // 内层六边形冰纹
          c.strokeStyle = frostCfg.innerHexColor;
          c.lineWidth = 1.6;
          c.beginPath();
          for (var hx = 0; hx < arms; hx++) {
            var hAng = (TWO_PI * hx) / arms + rotBase;
            var hxX = sx + Math.cos(hAng) * (curR * 0.42);
            var hxY = sy + Math.sin(hAng) * (curR * 0.42);
            if (hx === 0) c.moveTo(hxX, hxY);
            else c.lineTo(hxX, hxY);
          }
          c.closePath();
          c.stroke();
        } else if (g.kind === 'fireBlast') {
          // 强化烈焰爆炸冲击波层次：外层烈焰面 + 中层爆燃环 + 内层白热闪波
          c.fillStyle = fireCfg.blastFillColor;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.fillStyle = fireCfg.blastMidColor;
          c.beginPath();
          c.arc(sx, sy, curR * (0.64 * invT + 0.18), 0, TWO_PI);
          c.fill();

          c.strokeStyle = fireCfg.blastStrokeColor;
          c.lineWidth = 4.6 * invT + 1.4;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.stroke();

          if (curR > 20) {
            c.strokeStyle = fireCfg.blastInnerStrokeColor;
            c.lineWidth = 2.4 * invT + 0.8;
            c.beginPath();
            c.arc(sx, sy, curR * 0.72, 0, TWO_PI);
            c.stroke();
          }
        } else if (g.kind === 'evolutionWave') {
          // 进化金色爆发冲击波
          var evoCfg = cfg.EVOLUTION;
          c.fillStyle = evoCfg.WAVE_FILL_COLOR;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = evoCfg.WAVE_OUTER_COLOR;
          c.lineWidth = 7.5 * (0.4 + 0.6 * invT);
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.stroke();

          if (curR > 24) {
            c.strokeStyle = evoCfg.WAVE_INNER_COLOR;
            c.lineWidth = 3.2 * (0.4 + 0.6 * invT);
            c.beginPath();
            c.arc(sx, sy, curR * 0.74, 0, TWO_PI);
            c.stroke();
          }
        } else if (g.kind === 'bossAuraBurst') {
          c.fillStyle = bossCfg.WAVE_FILL_COLOR;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = bossCfg.WAVE_STROKE_COLOR;
          c.lineWidth = 5.5 * (0.4 + 0.6 * invT);
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.stroke();
        } else if (g.kind === 'reviveWave') {
          c.fillStyle = revCfg.WAVE_FILL_COLOR;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = revCfg.WAVE_STROKE_COLOR;
          c.lineWidth = 6 * (0.4 + 0.6 * invT);
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.stroke();
        } else {
          // 「哈气清波」全屏扩散双层金色冲击波
          var waveR = g.maxRadius * ease;
          c.fillStyle = ultCfg.WAVE_FILL_COLOR;
          c.beginPath();
          c.arc(sx, sy, waveR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = ultCfg.WAVE_OUTER_COLOR;
          c.lineWidth = ultCfg.WAVE_OUTER_WIDTH * (0.45 + 0.55 * invT);
          c.beginPath();
          c.arc(sx, sy, waveR, 0, TWO_PI);
          c.stroke();

          if (waveR > 28) {
            c.strokeStyle = ultCfg.WAVE_INNER_COLOR;
            c.lineWidth = ultCfg.WAVE_INNER_WIDTH;
            c.beginPath();
            c.arc(sx, sy, waveR * 0.78, 0, TWO_PI);
            c.stroke();
          }
        }
      }
      c.restore();
    }

    // 3b. 被冰霜新星减速的怪物脚底冰霜提示环（单次批处理绘制）
    var ePool = Game.Combat.getEnemyPool();
    if (ePool && ePool.activeCount > 0) {
      var eItems = ePool.items;
      var eCount = ePool.activeCount;
      var pad = cfg.ENEMIES.SEPARATION.VIEW_CULL_PADDING;
      var hasSlowed = false;

      c.beginPath();
      for (var k = 0; k < eCount; k++) {
        var e = eItems[k];
        if (e.slowTimer <= 0) {
          continue;
        }
        var esx = e.x - viewLeft;
        var esy = e.y - viewTop;
        var er = e.radius;
        if (esx < -er - pad || esx > w + er + pad || esy < -er - pad || esy > h + er + pad) {
          continue;
        }
        hasSlowed = true;
        var ry = er * 0.58;
        var cyPos = esy + er * 0.66;
        c.moveTo(esx + er * 1.08, cyPos);
        c.ellipse(esx, cyPos, er * 1.08, ry, 0, 0, TWO_PI);
      }

      if (hasSlowed) {
        c.strokeStyle = frostCfg.chillRingColor;
        c.lineWidth = 2;
        c.stroke();
      }
    }
  }

  // ---- 辅助：独立绘制关底 Boss「暗影猫王」（大体型暗影巨猫 + 金色王冠 + 二阶段狂暴光环） ----
  function renderBossEntity(c, e, sx, sy, state) {
    var cfg = Game.CONFIG;
    var bossCfg = cfg.BOSS;
    var bv = bossCfg.VISUAL;
    var bCharge = bossCfg.CHARGE;
    var aiState = Game.Combat.AI_STATE;

    var isPhase2 = state.boss && state.boss.phase >= 2;
    var isWindup = e.aiState === aiState.WINDUP;
    var isDash = e.aiState === aiState.DASH;
    var isFlash = e.hitFlash > 0;
    var r = e.radius;

    var hop = Math.abs(Math.sin(e.animPhase));
    var bobY = isWindup || isDash ? 0 : hop * bossCfg.BOB_AMP;
    var sq = (hop - 0.5) * 2 * bossCfg.SQUASH_AMP;
    var scaleW = 1 - sq;
    var scaleH = 1 + sq;
    var drawX = sx;
    var drawY = sy - bobY;

    if (isWindup) {
      drawX += Math.sin(e.telegraphProgress * bCharge.WINDUP_SHAKE_FREQ) * bCharge.WINDUP_SHAKE_AMP;
      drawY = sy + 2;
      scaleW = 1.08 + e.telegraphProgress * 0.08;
      scaleH = 0.90 - e.telegraphProgress * 0.06;
    } else if (isDash) {
      scaleW = bCharge.DASH_STRETCH_X;
      scaleH = bCharge.DASH_SQUASH_Y;
    }

    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';

    // 脚底帝王暗影光环（二阶段脉动红金双环）
    var pulse = 1 + Math.sin(e.animPhase * 1.4) * 0.07;
    c.strokeStyle = isPhase2 ? bv.AURA_P2 : bv.AURA_P1;
    c.lineWidth = isPhase2 ? 3.5 : 2.4;
    c.beginPath();
    c.ellipse(sx, sy + r * 0.68, r * 1.18 * pulse, r * 0.56 * pulse, 0, 0, TWO_PI);
    c.stroke();

    if (isPhase2) {
      c.strokeStyle = bv.OUTLINE_P2;
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(sx, sy + r * 0.68, r * 1.38 * (2 - pulse), r * 0.64 * (2 - pulse), 0, 0, TWO_PI);
      c.stroke();
    }

    // 冲刺残影
    if (isDash) {
      c.fillStyle = bv.DASH_TRAIL;
      c.beginPath();
      c.ellipse(drawX - e.chargeDirX * r * 0.72, drawY - e.chargeDirY * r * 0.72, r * 0.96, r * 0.82, 0, 0, TWO_PI);
      c.fill();
    }

    c.translate(drawX, drawY);
    c.scale(scaleW, scaleH);

    var outlineColor = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : (isPhase2 ? bv.OUTLINE_P2 : bv.OUTLINE_P1);
    var bodyFill = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : bv.FUR_MID;
    var darkFill = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : bv.FUR_DARK;
    var tailDir = -e.facingSign;
    var tailWave = Math.sin(e.animPhase * 1.2) * 9;

    // 1. 飘逸巨型暗影长尾
    c.strokeStyle = outlineColor;
    c.lineWidth = 14;
    c.beginPath();
    c.moveTo(tailDir * (r * 0.55), r * 0.25);
    c.quadraticCurveTo(tailDir * (r * 1.25), r * 0.1 + tailWave, tailDir * (r * 1.15), -r * 0.55 + tailWave);
    c.stroke();

    c.strokeStyle = darkFill;
    c.lineWidth = 9;
    c.stroke();

    // 2. 威严尖耳（双锯齿暗影猫耳）
    for (var side = -1; side <= 1; side += 2) {
      c.fillStyle = darkFill;
      c.strokeStyle = outlineColor;
      c.lineWidth = bv.OUTLINE_WIDTH;
      c.beginPath();
      c.moveTo(side * (r * 0.82), -r * 0.28);
      c.lineTo(side * (r * 0.94), -r * 1.12);
      c.lineTo(side * (r * 0.50), -r * 0.82);
      c.lineTo(side * (r * 0.28), -r * 0.96);
      c.lineTo(side * (r * 0.22), -r * 0.58);
      c.closePath();
      c.fill();
      c.stroke();

      if (!isFlash) {
        c.fillStyle = bv.EAR_INNER;
        c.beginPath();
        c.moveTo(side * (r * 0.72), -r * 0.42);
        c.lineTo(side * (r * 0.80), -r * 0.92);
        c.lineTo(side * (r * 0.40), -r * 0.62);
        c.closePath();
        c.fill();
      }
    }

    // 3. 暗影猫王魁梧主体
    c.fillStyle = bodyFill;
    c.strokeStyle = outlineColor;
    c.lineWidth = bv.OUTLINE_WIDTH;
    c.beginPath();
    c.ellipse(0, 0, r * 1.02, r * 0.92, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    if (!isFlash) {
      // 顶部暗紫高光 + 胸前暗影鬃毛
      c.fillStyle = bv.FUR_HIGHLIGHT;
      c.beginPath();
      c.ellipse(0, -r * 0.34, r * 0.62, r * 0.30, 0, 0, TWO_PI);
      c.fill();

      c.fillStyle = bv.FUR_DARK;
      c.beginPath();
      c.moveTo(-r * 0.42, r * 0.28);
      c.lineTo(-r * 0.18, r * 0.62);
      c.lineTo(0, r * 0.44);
      c.lineTo(r * 0.18, r * 0.62);
      c.lineTo(r * 0.42, r * 0.28);
      c.closePath();
      c.fill();

      // 额头霸气“王”字暗纹
      c.strokeStyle = bv.STRIPE_COLOR;
      c.lineWidth = 3.2;
      c.beginPath();
      c.moveTo(0, -r * 0.74);
      c.lineTo(0, -r * 0.36);
      c.moveTo(-r * 0.22, -r * 0.68);
      c.lineTo(-r * 0.14, -r * 0.40);
      c.moveTo(r * 0.22, -r * 0.68);
      c.lineTo(r * 0.14, -r * 0.40);
      c.stroke();
    }

    // 4. 金色锯齿猫王冠 + 猩红王冠宝石
    c.fillStyle = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : bv.CROWN_GOLD;
    c.strokeStyle = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : bv.CROWN_SHADOW;
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-r * 0.40, -r * 0.78);
    c.lineTo(-r * 0.48, -r * 1.24);
    c.lineTo(-r * 0.18, -r * 1.00);
    c.lineTo(0, -r * 1.34);
    c.lineTo(r * 0.18, -r * 1.00);
    c.lineTo(r * 0.48, -r * 1.24);
    c.lineTo(r * 0.40, -r * 0.78);
    c.closePath();
    c.fill();
    c.stroke();

    if (!isFlash) {
      c.fillStyle = bv.CROWN_GEM;
      c.beginPath();
      c.arc(0, -r * 0.94, 4.2, 0, TWO_PI);
      c.fill();

      // 5. 锐利凶悍发光猫眼 + 竖瞳
      var eyeLookX = e.facingSign * 4;
      var eyeY = -r * 0.08;
      var eyeDX = r * 0.34;
      var eyeCol = isPhase2 || isWindup ? bv.EYE_P2 : bv.EYE_P1;

      c.fillStyle = eyeCol;
      c.beginPath();
      c.ellipse(-eyeDX + eyeLookX, eyeY, 7.6, 5.4, 0.22, 0, TWO_PI);
      c.ellipse(eyeDX + eyeLookX, eyeY, 7.6, 5.4, -0.22, 0, TWO_PI);
      c.fill();

      c.fillStyle = bv.PUPIL_COLOR;
      c.beginPath();
      c.ellipse(-eyeDX + eyeLookX, eyeY, 2.2, 4.8, 0, 0, TWO_PI);
      c.ellipse(eyeDX + eyeLookX, eyeY, 2.2, 4.8, 0, 0, TWO_PI);
      c.fill();

      // 邪气尖牙冷笑与长胡须
      c.strokeStyle = bv.OUTLINE_P1;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-11 + eyeLookX * 0.6, r * 0.18);
      c.quadraticCurveTo(eyeLookX * 0.6, r * 0.30, 11 + eyeLookX * 0.6, r * 0.18);
      c.stroke();

      c.fillStyle = '#FFF5F8';
      c.beginPath();
      c.moveTo(-7 + eyeLookX * 0.6, r * 0.21);
      c.lineTo(-5 + eyeLookX * 0.6, r * 0.33);
      c.lineTo(-2.5 + eyeLookX * 0.6, r * 0.22);
      c.moveTo(7 + eyeLookX * 0.6, r * 0.21);
      c.lineTo(5 + eyeLookX * 0.6, r * 0.33);
      c.lineTo(2.5 + eyeLookX * 0.6, r * 0.22);
      c.fill();

      c.strokeStyle = bv.WHISKER_COLOR;
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(-r * 0.62, r * 0.04);
      c.lineTo(-r * 1.02, -r * 0.04);
      c.moveTo(-r * 0.62, r * 0.18);
      c.lineTo(-r * 1.00, r * 0.22);
      c.moveTo(r * 0.62, r * 0.04);
      c.lineTo(r * 1.02, -r * 0.04);
      c.moveTo(r * 0.62, r * 0.18);
      c.lineTo(r * 1.00, r * 0.22);
      c.stroke();
    }

    c.restore();
  }

  // ---- 第 4 层：怪物层（3 种小影子团子 + 关底 Boss「暗影猫王」） ----
  function renderLayer4Enemies(c, state) {
    if (!Game.Combat) {
      return;
    }
    var pool = Game.Combat.getEnemyPool();
    if (!pool || pool.activeCount === 0) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var enemyCfg = cfg.ENEMIES;
    var types = enemyCfg.TYPES;
    var chargerCfg = enemyCfg.CHARGER;
    var cullPad = enemyCfg.SEPARATION.VIEW_CULL_PADDING;
    var aiState = Game.Combat.AI_STATE;

    var items = pool.items;
    var count = pool.activeCount;
    var bossToDraw = null;

    // Pass 4a：合并所有可见怪物阴影为单次填充
    c.fillStyle = enemyCfg.SHADOW_COLOR;
    c.beginPath();
    for (var s = 0; s < count; s++) {
      var se = items[s];
      var ssx = se.x - viewLeft;
      var ssy = se.y - viewTop;
      var sr = se.radius;
      if (ssx < -sr - cullPad || ssx > w + sr + cullPad || ssy < -sr - cullPad || ssy > h + sr + cullPad) {
        continue;
      }
      var shadowY = ssy + sr * 0.72;
      c.moveTo(ssx + sr * 0.86, shadowY);
      c.ellipse(ssx, shadowY, sr * 0.86, sr * 0.40, 0, 0, TWO_PI);
    }
    c.fill();

    // Pass 4b：先绘普通 3 种小影子团子，Boss 延迟到本层最后绘制（压过小怪但绝不遮挡第 5 层主角）
    for (var i = 0; i < count; i++) {
      var e = items[i];
      if (e.type === 'boss') {
        bossToDraw = e;
        continue;
      }
      var sx = e.x - viewLeft;
      var sy = e.y - viewTop;
      var r = e.radius;
      if (sx < -r - cullPad || sx > w + r + cullPad || sy < -r - cullPad || sy > h + r + cullPad) {
        continue;
      }

      var spec = types[e.type];
      var hop = Math.abs(Math.sin(e.animPhase));
      var bobY = hop * spec.bobAmp;
      var sq = (hop - 0.5) * 2 * spec.squashAmp;
      var scaleW = 1 - sq;
      var scaleH = 1 + sq;
      var drawX = sx;
      var drawY = sy - bobY;

      var spriteGroup = enemySprites[e.type];
      var stamp;

      if (e.type === 'charger') {
        var isWindup = e.aiState === aiState.WINDUP;
        var isDash = e.aiState === aiState.DASH;

        if (isWindup) {
          drawX += Math.sin(e.telegraphProgress * chargerCfg.WINDUP_SHAKE_FREQ) * chargerCfg.WINDUP_SHAKE_AMP;
          drawY = sy + 1.5;
          scaleW = 1.12 + e.telegraphProgress * 0.08;
          scaleH = 0.86 - e.telegraphProgress * 0.06;

          c.strokeStyle = spec.windupAuraColor;
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(drawX, drawY, r * (1.22 + Math.sin(e.telegraphProgress * 18) * 0.12), 0, TWO_PI);
          c.stroke();

          if (e.hitFlash > 0) {
            stamp = spriteGroup.flash;
          } else if (e.telegraphProgress > 0.65) {
            stamp = e.facingSign < 0 ? spriteGroup.windupLeft : spriteGroup.windupRight;
          } else {
            stamp = e.facingSign < 0 ? spriteGroup.left : spriteGroup.right;
          }
        } else if (isDash) {
          drawY = sy;
          c.fillStyle = spec.dashTrailColor;
          c.beginPath();
          c.ellipse(
            drawX - e.chargeDirX * r * 0.85,
            drawY - e.chargeDirY * r * 0.85,
            r * 0.92,
            r * 0.72,
            0,
            0,
            TWO_PI
          );
          c.fill();

          scaleW = chargerCfg.DASH_STRETCH_X;
          scaleH = chargerCfg.DASH_SQUASH_Y;
          stamp = e.hitFlash > 0 ? spriteGroup.flash : (e.facingSign < 0 ? spriteGroup.left : spriteGroup.right);
        } else {
          stamp = e.hitFlash > 0 ? spriteGroup.flash : (e.facingSign < 0 ? spriteGroup.left : spriteGroup.right);
        }
      } else {
        stamp = e.hitFlash > 0 ? spriteGroup.flash : (e.facingSign < 0 ? spriteGroup.left : spriteGroup.right);
      }

      var drawW = stamp.size * scaleW;
      var drawH = stamp.size * scaleH;
      c.drawImage(stamp.canvas, drawX - drawW * 0.5, drawY - drawH * 0.5, drawW, drawH);

      // 被冰霜新星减速的怪物：表面叠加半透明冰蓝多边形霜晶外壳
      if (e.slowTimer > 0) {
        drawFrozenCrystalShell(c, drawX, drawY, r, e.id);
      }
    }

    if (bossToDraw) {
      var bsx = bossToDraw.x - viewLeft;
      var bsy = bossToDraw.y - viewTop;
      var br = bossToDraw.radius;
      var bossPad = cullPad + br;
      if (bsx >= -bossPad && bsx <= w + bossPad && bsy >= -bossPad && bsy <= h + bossPad) {
        renderBossEntity(c, bossToDraw, bsx, bsy, state);
        if (bossToDraw.slowTimer > 0) {
          drawFrozenCrystalShell(c, bsx, bsy, br * 0.96, bossToDraw.id);
        }
      }
    }
  }

  // ---- 辅助：被冰霜新星减速的怪物半透明冰蓝多边形霜晶外壳（无 shadowBlur） ----
  function drawFrozenCrystalShell(c, cx, cy, r, seedId) {
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var rot = (seedId % 7) * 0.42;
    var sides = 6;
    var outerR = r * 1.16;

    c.save();
    c.translate(cx, cy);
    c.rotate(rot);

    // 半透明多边形冰壳本体
    c.fillStyle = frostCfg.frozenShellFill;
    c.strokeStyle = frostCfg.frozenShellStroke;
    c.lineWidth = r > 28 ? 2.2 : 1.5;
    c.lineJoin = 'miter';
    c.beginPath();
    for (var i = 0; i < sides; i++) {
      var ang = (TWO_PI * i) / sides;
      var rad = outerR * ((i & 1) === 0 ? 1.06 : 0.90);
      var px = Math.cos(ang) * rad;
      var py = Math.sin(ang) * rad;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
    c.stroke();

    // 冰晶切面反光棱线
    c.strokeStyle = frostCfg.frozenShellHighlight;
    c.lineWidth = 1.15;
    c.beginPath();
    c.moveTo(-outerR * 0.42, -outerR * 0.52);
    c.lineTo(0, -outerR * 0.14);
    c.lineTo(outerR * 0.46, -outerR * 0.40);
    c.moveTo(0, -outerR * 0.14);
    c.lineTo(-outerR * 0.16, outerR * 0.56);
    c.stroke();

    c.restore();
  }

  // ---- 辅助：绘制单只圆润猫耳路径（Canvas 矢量兜底） ----
  function traceEarPath(c, v, side) {
    c.beginPath();
    c.moveTo(side * v.EAR_OUTER_X, v.EAR_BASE_Y + 3);
    c.quadraticCurveTo(
      side * (v.EAR_OUTER_X + 1.5), v.EAR_TIP_Y + 5,
      side * v.EAR_TIP_X, v.EAR_TIP_Y
    );
    c.quadraticCurveTo(
      side * (v.EAR_INNER_X + 4.5), v.EAR_TIP_Y + 2.5,
      side * v.EAR_INNER_X, v.EAR_BASE_Y - 4
    );
    c.closePath();
  }

  // ---- 辅助：绘制摇摆尾巴路径（Canvas 矢量兜底） ----
  function traceTailPath(c, v, tailDir, tailSway) {
    var baseX = tailDir * Math.abs(v.TAIL_BASE_X);
    var baseY = v.TAIL_BASE_Y;
    var len = v.TAIL_LENGTH;
    var cpX = baseX + tailDir * (len * 0.75);
    var cpY = baseY + 3 + Math.sin(tailSway) * 5;
    var tipX = baseX + tailDir * (len * (0.9 + Math.cos(tailSway) * 0.14));
    var tipY = baseY - len * 0.62 + Math.sin(tailSway) * 6.5;

    c.beginPath();
    c.moveTo(baseX, baseY);
    c.quadraticCurveTo(cpX, cpY, tipX, tipY);
  }

  // ---- 辅助：绘制 4 阶脚底光圈 / 旋转法阵（1阶白金单圈 → 2阶青金双圈 → 3阶暗金符文阵 → 4阶璀璨金色星阵） ----
  function renderFootMagicCircle(c, stageIdx, idleTime, isHurtFlash) {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
    var sa = pCfg.SPRITE_ANIM;
    var tiers = sa.TIERS;
    var idx = stageIdx < 0 ? 0 : (stageIdx >= tiers.length ? tiers.length - 1 : stageIdx);
    var tier = tiers[idx];

    var pulse = 1 + Math.sin(idleTime * 3.8) * 0.045;
    var r = tier.radius * pulse;
    var rot = idleTime * tier.rotSpeed;

    c.save();
    c.scale(1, sa.AURA_TILT_Y);

    // 柔和中心光晕底盘
    if (tierAuraGradients && tierAuraGradients[idx]) {
      c.save();
      c.scale(r * 1.16, r * 1.16);
      c.fillStyle = tierAuraGradients[idx];
      c.beginPath();
      c.arc(0, 0, 1, 0, TWO_PI);
      c.fill();
      c.restore();
    }

    var primaryRing = isHurtFlash ? pCfg.HURT_RING_COLOR : tier.ringColor;

    // 外主圈
    c.strokeStyle = primaryRing;
    c.lineWidth = isHurtFlash ? tier.ringWidth + 1.4 : tier.ringWidth;
    c.beginPath();
    c.arc(0, 0, r, 0, TWO_PI);
    c.stroke();

    if (idx === 0) {
      // 1阶：白金单圈 + 2 颗缓慢绕转微光刻度
      c.fillStyle = tier.accentColor;
      c.beginPath();
      for (var t1 = 0; t1 < 2; t1++) {
        var a1 = rot + t1 * Math.PI;
        var x1 = Math.cos(a1) * r;
        var y1 = Math.sin(a1) * r;
        c.moveTo(x1 + 2.8, y1);
        c.arc(x1, y1, 2.8, 0, TWO_PI);
      }
      c.fill();
    } else if (idx === 1) {
      // 2阶：青金双圈（内外反向旋转 + 4 点剑芒节点）
      var ir2 = tier.innerRadius * pulse;
      c.strokeStyle = isHurtFlash ? pCfg.HURT_RING_COLOR : tier.innerRingColor;
      c.lineWidth = 2.0;
      c.beginPath();
      c.arc(0, 0, ir2, 0, TWO_PI);
      c.stroke();

      c.fillStyle = tier.accentColor;
      c.strokeStyle = primaryRing;
      c.lineWidth = 1.6;
      c.beginPath();
      for (var t2 = 0; t2 < 4; t2++) {
        var a2 = rot + (TWO_PI * t2) / 4;
        var ca2 = Math.cos(a2);
        var sa2 = Math.sin(a2);
        c.moveTo(ca2 * ir2, sa2 * ir2);
        c.lineTo(ca2 * (r + 3.5), sa2 * (r + 3.5));
      }
      c.stroke();

      c.beginPath();
      for (var d2 = 0; d2 < 4; d2++) {
        var ad2 = -rot * 1.15 + (TWO_PI * d2) / 4;
        var dx2 = Math.cos(ad2) * ir2;
        var dy2 = Math.sin(ad2) * ir2;
        c.moveTo(dx2 + 2.6, dy2);
        c.arc(dx2, dy2, 2.6, 0, TWO_PI);
      }
      c.fill();
    } else if (idx === 2) {
      // 3阶：暗金符文阵（双环 + 旋转六芒几何框 + 8 道符文刻度）
      var ir3 = tier.innerRadius * pulse;
      c.strokeStyle = isHurtFlash ? pCfg.HURT_RING_COLOR : tier.innerRingColor;
      c.lineWidth = 2.4;
      c.beginPath();
      c.arc(0, 0, ir3, 0, TWO_PI);
      c.stroke();

      // 旋转六边形符文框架
      c.strokeStyle = tier.runeColor;
      c.lineWidth = 1.8;
      c.beginPath();
      for (var h3 = 0; h3 < 6; h3++) {
        var ah3 = rot + (TWO_PI * h3) / 6;
        var hx3 = Math.cos(ah3) * r * 0.94;
        var hy3 = Math.sin(ah3) * r * 0.94;
        if (h3 === 0) c.moveTo(hx3, hy3);
        else c.lineTo(hx3, hy3);
      }
      c.closePath();
      c.stroke();

      // 反向 8 道符文短刻线
      c.beginPath();
      for (var r3 = 0; r3 < 8; r3++) {
        var ar3 = -rot * 0.8 + (TWO_PI * r3) / 8;
        var c3 = Math.cos(ar3);
        var s3 = Math.sin(ar3);
        c.moveTo(c3 * (ir3 - 4), s3 * (ir3 - 4));
        c.lineTo(c3 * (r + 2), s3 * (r + 2));
      }
      c.stroke();
    } else {
      // 4阶：璀璨金色星阵（双层旋转四角星芒 + 外轨虚环 + 8 颗金星节点）
      var ir4 = tier.innerRadius * pulse;
      c.strokeStyle = isHurtFlash ? pCfg.HURT_RING_COLOR : tier.innerRingColor;
      c.lineWidth = 2.4;
      c.beginPath();
      c.arc(0, 0, ir4, 0, TWO_PI);
      c.stroke();

      // 旋转双交错四角星阵（八芒星芒）
      c.strokeStyle = tier.starColor;
      c.lineWidth = 2.0;
      for (var pass = 0; pass < 2; pass++) {
        var baseA = pass === 0 ? rot : -rot * 0.85 + Math.PI * 0.25;
        c.beginPath();
        for (var pt = 0; pt < 8; pt++) {
          var a4 = baseA + (TWO_PI * pt) / 8;
          var rad4 = (pt & 1) === 0 ? r * 0.98 : ir4 * 0.56;
          var x4 = Math.cos(a4) * rad4;
          var y4 = Math.sin(a4) * rad4;
          if (pt === 0) c.moveTo(x4, y4);
          else c.lineTo(x4, y4);
        }
        c.closePath();
        c.stroke();
      }

      // 8 颗金星光点
      c.fillStyle = tier.starColor;
      c.beginPath();
      for (var st = 0; st < 8; st++) {
        var as4 = rot * 0.6 + (TWO_PI * st) / 8;
        var sx4 = Math.cos(as4) * r;
        var sy4 = Math.sin(as4) * r;
        c.moveTo(sx4 + 3.0, sy4);
        c.arc(sx4, sy4, 3.0, 0, TWO_PI);
      }
      c.fill();
    }

    c.restore();
  }

  // ---- 第 5 层：4 阶脚底法阵 + 真实 PNG 橘猫立绘（加载前自动矢量兜底）+ 血条 ----
  function renderLayer5Player(c, state) {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
    var v = pCfg.VISUAL;
    var sa = pCfg.SPRITE_ANIM;
    var p = state.player;
    var stageIdx = state.evolution ? state.evolution.stageIndex : 0;
    var stages = cfg.EVOLUTION_STAGES;
    if (stageIdx < 0) stageIdx = 0;
    if (stageIdx >= stages.length) stageIdx = stages.length - 1;
    var stageSpec = stages[stageIdx];

    var isHurtFlash = p.hitFlashTimer > 0;
    var isInvuln = p.invulnTimer > 0;
    var hurtShakeX = isHurtFlash ? Math.sin(p.hitFlashTimer * 120) * pCfg.HURT_SHAKE_AMP : 0;

    var screenX = cfg.CANVAS.DESIGN_WIDTH * 0.5 + (p.x - state.camera.x) + hurtShakeX;
    var screenY = cfg.CANVAS.DESIGN_HEIGHT * 0.5 + (p.y - state.camera.y);
    var footY = screenY + sa.FOOT_ANCHOR_OFFSET_Y;

    var blend = p.moveBlend;
    var walkSin = Math.sin(p.walkPhase);
    var walkBounce = Math.abs(walkSin);

    // 5a. 脚底 4 阶旋转法阵 + 接地阴影
    c.save();
    c.translate(screenX - hurtShakeX, footY);
    renderFootMagicCircle(c, stageIdx, p.idleTime, isHurtFlash);

    var spriteSlot = evolutionSprites && evolutionSprites[stageIdx];
    var useSprite = !!(spriteSlot && spriteSlot.loaded && !spriteSlot.failed && spriteSlot.img.naturalHeight > 0);
    var hopY = walkBounce * (useSprite ? sa.WALK_HOP_Y : v.WALK_BOB_Y) * blend;
    var shadowScale = 1 - (hopY / ((useSprite ? sa.WALK_HOP_Y : v.WALK_BOB_Y) + 0.001)) * 0.14;
    var shadowRx = useSprite ? stageSpec.renderHeight * sa.SHADOW_RX_RATIO : v.SHADOW_RADIUS_X;
    var shadowRy = useSprite ? stageSpec.renderHeight * sa.SHADOW_RY_RATIO : v.SHADOW_RADIUS_Y;

    c.fillStyle = v.SHADOW_COLOR;
    c.beginPath();
    c.ellipse(0, 1, shadowRx * shadowScale, shadowRy * shadowScale, 0, 0, TWO_PI);
    c.fill();
    c.restore();

    // 5b. 优先使用真实透明 PNG 立绘（脚底中心对齐锚点，变身绝不跳动）
    if (useSprite) {
      var img = spriteSlot.img;
      var drawH = stageSpec.renderHeight;
      var drawW = drawH * (img.naturalWidth / img.naturalHeight);

      var tilt = walkSin * sa.MAX_TILT_RAD * blend;
      var breathe = Math.sin(p.idleTime * sa.BREATHE_FREQ) * sa.BREATHE_AMP * (1 - blend);
      var squash = (walkBounce - 0.5) * 2 * sa.SQUASH_AMP * blend;
      var sxScale = (1 - squash - breathe * 0.45) * (p.facingSign < 0 ? -1 : 1);
      var syScale = 1 + squash + breathe;

      c.save();
      if (isInvuln && !isHurtFlash) {
        var blinkSprite = Math.sin(p.invulnTimer * pCfg.INVULN_BLINK_FREQ) > 0;
        c.globalAlpha = blinkSprite ? 1 : pCfg.INVULN_MIN_ALPHA;
      } else if (isHurtFlash) {
        c.globalAlpha = 0.86;
      }

      // 锚点锁死在脚底中心 (screenX, footY - hopY)
      c.translate(screenX, footY - hopY);
      c.rotate(tilt);
      c.scale(sxScale, syScale);
      c.drawImage(img, -drawW * 0.5, -drawH, drawW, drawH);

      // 受击瞬间叠加简洁红色警示光环与红晕（绝不使用 getImageData，确保 file:// 零跨域报错）
      if (isHurtFlash) {
        c.fillStyle = pCfg.HIT_TINT_COLOR;
        c.beginPath();
        c.ellipse(0, -drawH * 0.48, drawW * 0.38, drawH * 0.42, 0, 0, TWO_PI);
        c.fill();
      }
      c.restore();

      // 5d. 脚底简洁血条
      var hpBarS = pCfg.HP_BAR;
      var hpRatioS = p.maxHp > 0 ? p.hp / p.maxHp : 0;
      if (hpRatioS < 0) hpRatioS = 0;
      if (hpRatioS > 1) hpRatioS = 1;

      var bxs = screenX - hurtShakeX - hpBarS.WIDTH * 0.5;
      var bys = screenY + hpBarS.OFFSET_Y;
      c.fillStyle = hpBarS.BG_COLOR;
      c.fillRect(bxs - 1, bys - 1, hpBarS.WIDTH + 2, hpBarS.HEIGHT + 2);

      var fillColS = hpBarS.HIGH_COLOR;
      if (hpRatioS <= hpBarS.LOW_THRESHOLD) {
        fillColS = hpBarS.LOW_COLOR;
      } else if (hpRatioS <= hpBarS.MID_THRESHOLD) {
        fillColS = hpBarS.MID_COLOR;
      }
      if (hpRatioS > 0) {
        c.fillStyle = fillColS;
        c.fillRect(bxs, bys, hpBarS.WIDTH * hpRatioS, hpBarS.HEIGHT);
      }

      c.strokeStyle = hpBarS.BORDER_COLOR;
      c.lineWidth = 1;
      c.strokeRect(bxs - 0.5, bys - 0.5, hpBarS.WIDTH + 1, hpBarS.HEIGHT + 1);
      return;
    }

    // ---- Canvas 矢量兜底绘制（贴图加载完成前或加载失败时自动启用） ----
    var bobY = hopY;
    var wobble = walkSin * v.WALK_WOBBLE_RAD * blend;

    var idleBreath = Math.sin(p.idleTime * v.IDLE_BREATHE_FREQ) * v.IDLE_BREATHE_AMP * (1 - blend);
    var walkSquash = (walkBounce - 0.5) * 2 * v.WALK_SQUASH_AMP * blend;
    var scaleX = v.SCALE * (1 - walkSquash - idleBreath * 0.5);
    var scaleY = v.SCALE * (1 + walkSquash + idleBreath);

    var tailDir = -p.facingSign;
    var tailAmp = v.TAIL_IDLE_AMP + (v.TAIL_WALK_AMP - v.TAIL_IDLE_AMP) * blend;
    var tailSway = Math.sin(p.tailPhase) * tailAmp * Math.PI;

    var pawLeftY = v.PAW_BASE_Y + walkSin * v.PAW_SWING_Y * blend;
    var pawRightY = v.PAW_BASE_Y - walkSin * v.PAW_SWING_Y * blend;

    // 5b & 5c. 橘猫主体（无敌帧期间闪烁透明度，受击瞬间闪红）
    c.save();
    if (isInvuln && !isHurtFlash) {
      var blink = Math.sin(p.invulnTimer * pCfg.INVULN_BLINK_FREQ) > 0;
      c.globalAlpha = blink ? 1 : pCfg.INVULN_MIN_ALPHA;
    }

    c.translate(screenX, screenY - bobY);
    c.rotate(wobble);
    c.scale(scaleX, scaleY);

    // Pass 1：统一高对比白色/浅金色外描边轮廓（受击瞬间切换警示红）
    c.save();
    var outlineColor = isHurtFlash ? v.OUTLINE_HURT_COLOR : v.OUTLINE_COLOR;
    c.fillStyle = outlineColor;
    c.strokeStyle = outlineColor;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.shadowColor = isHurtFlash ? pCfg.HURT_RING_COLOR : v.OUTLINE_GLOW_COLOR;
    c.shadowBlur = v.OUTLINE_GLOW_BLUR;

    traceTailPath(c, v, tailDir, tailSway);
    c.lineWidth = v.TAIL_WIDTH + v.OUTLINE_WIDTH * 2;
    c.stroke();

    c.lineWidth = v.OUTLINE_WIDTH * 2;

    c.beginPath();
    c.ellipse(-v.PAW_OFFSET_X, pawLeftY, v.PAW_RX, v.PAW_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.beginPath();
    c.ellipse(v.PAW_OFFSET_X, pawRightY, v.PAW_RX, v.PAW_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.beginPath();
    c.ellipse(0, v.BODY_OFFSET_Y, v.BODY_RX, v.BODY_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    traceEarPath(c, v, -1);
    c.fill();
    c.stroke();

    traceEarPath(c, v, 1);
    c.fill();
    c.stroke();

    c.beginPath();
    c.ellipse(0, v.HEAD_OFFSET_Y, v.HEAD_RX, v.HEAD_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();
    c.restore();

    // Pass 2：Q 版橘猫本体分层上色与条纹细节
    c.lineJoin = 'round';
    c.lineCap = 'round';

    traceTailPath(c, v, tailDir, tailSway);
    c.strokeStyle = v.INNER_STROKE;
    c.lineWidth = v.TAIL_WIDTH + v.INNER_STROKE_WIDTH;
    c.stroke();

    traceTailPath(c, v, tailDir, tailSway);
    c.strokeStyle = v.FUR_PRIMARY;
    c.lineWidth = v.TAIL_WIDTH;
    c.stroke();

    var tailBaseX = tailDir * Math.abs(v.TAIL_BASE_X);
    var tailTipX = tailBaseX + tailDir * (v.TAIL_LENGTH * (0.9 + Math.cos(tailSway) * 0.14));
    var tailTipY = v.TAIL_BASE_Y - v.TAIL_LENGTH * 0.62 + Math.sin(tailSway) * 6.5;
    c.fillStyle = v.FUR_CREAM;
    c.beginPath();
    c.arc(tailTipX, tailTipY, v.TAIL_WIDTH * 0.48, 0, TWO_PI);
    c.fill();

    c.fillStyle = v.FUR_CREAM;
    c.strokeStyle = v.INNER_STROKE;
    c.lineWidth = v.INNER_STROKE_WIDTH;

    c.beginPath();
    c.ellipse(-v.PAW_OFFSET_X, pawLeftY, v.PAW_RX, v.PAW_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.beginPath();
    c.ellipse(v.PAW_OFFSET_X, pawRightY, v.PAW_RX, v.PAW_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.fillStyle = bodyFurGradient;
    c.strokeStyle = v.INNER_STROKE;
    c.lineWidth = v.INNER_STROKE_WIDTH;
    c.beginPath();
    c.ellipse(0, v.BODY_OFFSET_Y, v.BODY_RX, v.BODY_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.fillStyle = v.FUR_CREAM;
    c.beginPath();
    c.ellipse(0, v.BELLY_OFFSET_Y, v.BELLY_RX, v.BELLY_RY, 0, 0, TWO_PI);
    c.fill();

    c.strokeStyle = v.STRIPE_COLOR;
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(-v.BODY_RX + 1.5, v.BODY_OFFSET_Y - 1);
    c.lineTo(-v.BODY_RX + 6.5, v.BODY_OFFSET_Y);
    c.moveTo(-v.BODY_RX + 2.5, v.BODY_OFFSET_Y + 3.5);
    c.lineTo(-v.BODY_RX + 6.5, v.BODY_OFFSET_Y + 4);
    c.moveTo(v.BODY_RX - 1.5, v.BODY_OFFSET_Y - 1);
    c.lineTo(v.BODY_RX - 6.5, v.BODY_OFFSET_Y);
    c.moveTo(v.BODY_RX - 2.5, v.BODY_OFFSET_Y + 3.5);
    c.lineTo(v.BODY_RX - 6.5, v.BODY_OFFSET_Y + 4);
    c.stroke();

    for (var earSide = -1; earSide <= 1; earSide += 2) {
      traceEarPath(c, v, earSide);
      c.fillStyle = v.FUR_PRIMARY;
      c.fill();
      c.strokeStyle = v.INNER_STROKE;
      c.lineWidth = v.INNER_STROKE_WIDTH;
      c.stroke();

      c.beginPath();
      c.moveTo(earSide * (v.EAR_OUTER_X - 3.6), v.EAR_BASE_Y + 0.5);
      c.lineTo(earSide * (v.EAR_TIP_X - 1.0), v.EAR_TIP_Y + 5.2);
      c.lineTo(earSide * (v.EAR_INNER_X + 2.6), v.EAR_BASE_Y - 2.4);
      c.closePath();
      c.fillStyle = v.EAR_INNER_COLOR;
      c.fill();
    }

    c.fillStyle = headFurGradient;
    c.strokeStyle = v.INNER_STROKE;
    c.lineWidth = v.INNER_STROKE_WIDTH;
    c.beginPath();
    c.ellipse(0, v.HEAD_OFFSET_Y, v.HEAD_RX, v.HEAD_RY, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.strokeStyle = v.STRIPE_COLOR;
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(0, v.HEAD_OFFSET_Y - v.HEAD_RY + 2.0);
    c.lineTo(0, v.HEAD_OFFSET_Y - 7.5);
    c.moveTo(-5.2, v.HEAD_OFFSET_Y - v.HEAD_RY + 3.0);
    c.lineTo(-4.0, v.HEAD_OFFSET_Y - 9.2);
    c.moveTo(5.2, v.HEAD_OFFSET_Y - v.HEAD_RY + 3.0);
    c.lineTo(4.0, v.HEAD_OFFSET_Y - 9.2);
    c.stroke();

    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-v.HEAD_RX + 1.4, v.HEAD_OFFSET_Y + 0.5);
    c.lineTo(-v.HEAD_RX + 6.0, v.HEAD_OFFSET_Y + 1.2);
    c.moveTo(-v.HEAD_RX + 2.2, v.HEAD_OFFSET_Y + 4.4);
    c.lineTo(-v.HEAD_RX + 6.4, v.HEAD_OFFSET_Y + 4.2);

    c.moveTo(v.HEAD_RX - 1.4, v.HEAD_OFFSET_Y + 0.5);
    c.lineTo(v.HEAD_RX - 6.0, v.HEAD_OFFSET_Y + 1.2);
    c.moveTo(v.HEAD_RX - 2.2, v.HEAD_OFFSET_Y + 4.4);
    c.lineTo(v.HEAD_RX - 6.4, v.HEAD_OFFSET_Y + 4.2);
    c.stroke();

    var lookX = p.lookX;
    var lookY = p.lookY;

    c.fillStyle = v.FUR_CREAM;
    c.beginPath();
    c.ellipse(lookX * 0.75, v.MUZZLE_OFFSET_Y + lookY * 0.55, v.MUZZLE_RX, v.MUZZLE_RY, 0, 0, TWO_PI);
    c.fill();

    c.fillStyle = v.CHEEK_COLOR;
    c.beginPath();
    c.ellipse(-v.CHEEK_OFFSET_X + lookX * 0.7, v.CHEEK_OFFSET_Y + lookY * 0.6, v.CHEEK_RX, v.CHEEK_RY, 0, 0, TWO_PI);
    c.ellipse(v.CHEEK_OFFSET_X + lookX * 0.7, v.CHEEK_OFFSET_Y + lookY * 0.6, v.CHEEK_RX, v.CHEEK_RY, 0, 0, TWO_PI);
    c.fill();

    var eyeLeftX = -v.EYE_OFFSET_X + lookX;
    var eyeRightX = v.EYE_OFFSET_X + lookX;
    var eyeY = v.EYE_OFFSET_Y + lookY;

    c.fillStyle = v.EYE_COLOR;
    c.beginPath();
    c.arc(eyeLeftX, eyeY, v.EYE_RADIUS, 0, TWO_PI);
    c.arc(eyeRightX, eyeY, v.EYE_RADIUS, 0, TWO_PI);
    c.fill();

    c.fillStyle = v.EYE_SHINE_COLOR;
    c.beginPath();
    c.arc(eyeLeftX - 1.0, eyeY - 1.1, v.EYE_SHINE_RADIUS, 0, TWO_PI);
    c.arc(eyeRightX - 1.0, eyeY - 1.1, v.EYE_SHINE_RADIUS, 0, TWO_PI);
    c.arc(eyeLeftX + 1.0, eyeY + 0.9, v.EYE_SHINE_RADIUS * 0.48, 0, TWO_PI);
    c.arc(eyeRightX + 1.0, eyeY + 0.9, v.EYE_SHINE_RADIUS * 0.48, 0, TWO_PI);
    c.fill();

    var noseX = lookX * 0.9;
    var noseY = v.NOSE_OFFSET_Y + lookY * 0.7;
    var ns = v.NOSE_SIZE;
    c.fillStyle = v.NOSE_COLOR;
    c.beginPath();
    c.moveTo(noseX - ns, noseY - ns * 0.45);
    c.lineTo(noseX + ns, noseY - ns * 0.45);
    c.lineTo(noseX, noseY + ns * 0.75);
    c.closePath();
    c.fill();

    var mouthY = v.MOUTH_OFFSET_Y + lookY * 0.7;
    var mw = v.MOUTH_WIDTH;
    c.strokeStyle = v.INNER_STROKE;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(noseX, noseY + ns * 0.65);
    c.lineTo(noseX, mouthY);
    c.moveTo(noseX - mw, mouthY + 0.6);
    c.quadraticCurveTo(noseX - mw * 0.5, mouthY + 3.0, noseX, mouthY);
    c.quadraticCurveTo(noseX + mw * 0.5, mouthY + 3.0, noseX + mw, mouthY + 0.6);
    c.stroke();

    c.strokeStyle = v.WHISKER_COLOR;
    c.lineWidth = 1.25;
    c.beginPath();
    c.moveTo(-v.WHISKER_START_X + lookX * 0.35, v.WHISKER_Y_TOP + lookY * 0.4);
    c.lineTo(-v.WHISKER_START_X - v.WHISKER_LEN + lookX * 0.35, v.WHISKER_Y_TOP - 1.4 + lookY * 0.4);
    c.moveTo(-v.WHISKER_START_X + lookX * 0.35, v.WHISKER_Y_BOT + lookY * 0.4);
    c.lineTo(-v.WHISKER_START_X - v.WHISKER_LEN + lookX * 0.35, v.WHISKER_Y_BOT + 1.0 + lookY * 0.4);

    c.moveTo(v.WHISKER_START_X + lookX * 0.35, v.WHISKER_Y_TOP + lookY * 0.4);
    c.lineTo(v.WHISKER_START_X + v.WHISKER_LEN + lookX * 0.35, v.WHISKER_Y_TOP - 1.4 + lookY * 0.4);
    c.moveTo(v.WHISKER_START_X + lookX * 0.35, v.WHISKER_Y_BOT + lookY * 0.4);
    c.lineTo(v.WHISKER_START_X + v.WHISKER_LEN + lookX * 0.35, v.WHISKER_Y_BOT + 1.0 + lookY * 0.4);
    c.stroke();

    // 受击瞬间叠加短暂红闪高光遮罩
    if (isHurtFlash) {
      c.fillStyle = pCfg.HIT_TINT_COLOR;
      c.beginPath();
      c.ellipse(0, v.BODY_OFFSET_Y, v.BODY_RX, v.BODY_RY, 0, 0, TWO_PI);
      c.ellipse(0, v.HEAD_OFFSET_Y, v.HEAD_RX, v.HEAD_RY, 0, 0, TWO_PI);
      c.fill();
    }

    c.restore();

    // 5d. 橘猫脚底简洁血条
    var hpBar = pCfg.HP_BAR;
    var hpRatio = p.maxHp > 0 ? p.hp / p.maxHp : 0;
    if (hpRatio < 0) hpRatio = 0;
    if (hpRatio > 1) hpRatio = 1;

    var bx = screenX - hurtShakeX - hpBar.WIDTH * 0.5;
    var by = screenY + hpBar.OFFSET_Y;
    c.fillStyle = hpBar.BG_COLOR;
    c.fillRect(bx - 1, by - 1, hpBar.WIDTH + 2, hpBar.HEIGHT + 2);

    var fillCol = hpBar.HIGH_COLOR;
    if (hpRatio <= hpBar.LOW_THRESHOLD) {
      fillCol = hpBar.LOW_COLOR;
    } else if (hpRatio <= hpBar.MID_THRESHOLD) {
      fillCol = hpBar.MID_COLOR;
    }
    if (hpRatio > 0) {
      c.fillStyle = fillCol;
      c.fillRect(bx, by, hpBar.WIDTH * hpRatio, hpBar.HEIGHT);
    }

    c.strokeStyle = hpBar.BORDER_COLOR;
    c.lineWidth = 1;
    c.strokeRect(bx - 0.5, by - 0.5, hpBar.WIDTH + 1, hpBar.HEIGHT + 1);
  }

  // ---- 第 6 层：飞剑 / 闪电 / 火球 / 粒子 ----
  function renderLayer6TopEffects(c, state) {
    if (!Game.Combat) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var p = state.player;
    var pScreenX = p.x - viewLeft;
    var pScreenY = p.y - viewTop;

    // 6a. 环绕飞剑（35° 青蓝剑气弧形拖尾 + 1.7x 起步每级 +8% 放大剑身）
    var swordCount = Game.Combat.getActiveOrbitSwordCount();
    if (swordCount > 0) {
      var swordCfg = cfg.WEAPONS.orbitSword;
      var swords = Game.Combat.getOrbitSwords();

      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';

      for (var s = 0; s < swordCount; s++) {
        var sw = swords[s];
        var sx = sw.x - viewLeft;
        var sy = sw.y - viewTop;
        var sc = sw.scale || swordCfg.visualScaleBase;
        var trailW = swordCfg.trailWidthBase * (sc / swordCfg.visualScaleBase);

        // 35° 半透明青蓝弧形剑气拖尾（外层宽剑气 + 内层亮锋）
        c.strokeStyle = swordCfg.trailOuterColor;
        c.lineWidth = trailW * 1.45;
        c.beginPath();
        c.arc(pScreenX, pScreenY, sw.orbitRadius, sw.angle - swordCfg.trailArcRad, sw.angle);
        c.stroke();

        c.strokeStyle = swordCfg.trailInnerColor;
        c.lineWidth = trailW * 0.58;
        c.beginPath();
        c.arc(pScreenX, pScreenY, sw.orbitRadius, sw.angle - swordCfg.trailArcRad * 0.72, sw.angle);
        c.stroke();

        // 飞剑剑身（沿切线方向飞行，整体按 sc 放大）
        var halfLen = sw.length * 0.5;
        var bladeHalfW = 4.6 * sc;
        var baseHalfW = 2.6 * sc;
        c.save();
        c.translate(sx, sy);
        c.rotate(sw.angle + Math.PI * 0.5);

        c.fillStyle = swordCfg.bladeColor;
        c.strokeStyle = swordCfg.bladeEdgeColor;
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(halfLen, 0);
        c.lineTo(halfLen * 0.08, -bladeHalfW);
        c.lineTo(-halfLen * 0.62, -baseHalfW);
        c.lineTo(-halfLen * 0.62, baseHalfW);
        c.lineTo(halfLen * 0.08, bladeHalfW);
        c.closePath();
        c.fill();
        c.stroke();

        // 剑脊高光线
        c.strokeStyle = swordCfg.bladeCoreColor;
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(halfLen * 0.82, 0);
        c.lineTo(-halfLen * 0.54, 0);
        c.stroke();

        // 剑格与金色剑柄
        c.strokeStyle = swordCfg.hiltColor;
        c.lineWidth = 2.8;
        c.beginPath();
        c.moveTo(-halfLen * 0.60, -5.4 * sc);
        c.lineTo(-halfLen * 0.60, 5.4 * sc);
        c.moveTo(-halfLen * 0.60, 0);
        c.lineTo(-halfLen, 0);
        c.stroke();

        c.restore();
      }
      c.restore();
    }

    // 6b. 连锁闪电（加粗折线 + 外层低透明电光描边 + 节点电光）
    var lPool = Game.Combat.getLightningPool();
    if (lPool && lPool.activeCount > 0) {
      var lightCfg = cfg.WEAPONS.chainLightning;
      var lItems = lPool.items;
      var lCount = lPool.activeCount;
      var segs = lightCfg.jaggedSegments;
      var amp = lightCfg.jaggedAmplitude;

      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'miter';

      for (var l = 0; l < lCount; l++) {
        var bolt = lItems[l];
        if (bolt.nodeCount < 2) {
          continue;
        }
        var t = bolt.duration > 0 ? bolt.timer / bolt.duration : 1;
        var alpha = 1 - t;
        if (alpha <= 0.01) {
          continue;
        }

        c.globalAlpha = alpha;
        c.beginPath();

        for (var n = 0; n < bolt.nodeCount - 1; n++) {
          var x1 = bolt.nodesX[n] - viewLeft;
          var y1 = bolt.nodesY[n] - viewTop;
          var x2 = bolt.nodesX[n + 1] - viewLeft;
          var y2 = bolt.nodesY[n + 1] - viewTop;

          var dx = x2 - x1;
          var dy = y2 - y1;
          var dist = Math.hypot(dx, dy);
          var perpX = dist > 0.01 ? -dy / dist : 0;
          var perpY = dist > 0.01 ? dx / dist : 1;

          c.moveTo(x1, y1);
          for (var sg = 1; sg < segs; sg++) {
            var frac = sg / segs;
            var jitter = Math.sin(bolt.seed + n * 17.3 + sg * 11.7) * amp;
            c.lineTo(x1 + dx * frac + perpX * jitter, y1 + dy * frac + perpY * jitter);
          }
          c.lineTo(x2, y2);
        }

        // 最外层低透明宽电光描边
        c.strokeStyle = lightCfg.glowColor;
        c.lineWidth = lightCfg.glowWidth * (0.65 + 0.35 * alpha);
        c.stroke();

        // 中层青白电弧光晕
        c.strokeStyle = lightCfg.outerColor;
        c.lineWidth = lightCfg.outerWidth * (0.65 + 0.35 * alpha);
        c.stroke();

        // 加粗锐利白金核心折线
        c.strokeStyle = lightCfg.coreColor;
        c.lineWidth = lightCfg.coreWidth;
        c.stroke();

        // 命中节点电花
        c.fillStyle = lightCfg.outerColor;
        c.beginPath();
        for (var nd0 = 1; nd0 < bolt.nodeCount; nd0++) {
          var nx0 = bolt.nodesX[nd0] - viewLeft;
          var ny0 = bolt.nodesY[nd0] - viewTop;
          var nr0 = lightCfg.nodeRadius * 1.45 * alpha;
          c.moveTo(nx0 + nr0, ny0);
          c.arc(nx0, ny0, nr0, 0, TWO_PI);
        }
        c.fill();

        c.fillStyle = lightCfg.coreColor;
        c.beginPath();
        for (var nd = 1; nd < bolt.nodeCount; nd++) {
          var nx = bolt.nodesX[nd] - viewLeft;
          var ny = bolt.nodesY[nd] - viewTop;
          var nr = lightCfg.nodeRadius * alpha;
          c.moveTo(nx + nr, ny);
          c.arc(nx, ny, nr, 0, TWO_PI);
        }
        c.fill();
      }
      c.restore();
    }

    // 6c. 火球弹道（1.5x 巨型弹体 + 多层流焰尾焰）
    var pPool = Game.Combat.getProjectilePool();
    if (pPool && pPool.activeCount > 0) {
      var fireCfg = cfg.WEAPONS.fireball;
      var pItems = pPool.items;
      var pCount = pPool.activeCount;

      for (var f = 0; f < pCount; f++) {
        var proj = pItems[f];
        var fx = proj.x - viewLeft;
        var fy = proj.y - viewTop;
        var pr = proj.radius;
        if (fx < -pr * 4 || fx > w + pr * 4 || fy < -pr * 4 || fy > h + pr * 4) {
          continue;
        }

        var speed = Math.hypot(proj.vx, proj.vy);
        var backX = speed > 0.01 ? -proj.vx / speed : 0;
        var backY = speed > 0.01 ? -proj.vy / speed : 0;
        var sideX = -backY;
        var sideY = backX;

        // 长拖尾烈焰流光锥
        c.fillStyle = fireCfg.tailGlowColor;
        c.beginPath();
        c.moveTo(fx + sideX * pr * 1.15, fy + sideY * pr * 1.15);
        c.lineTo(fx + backX * (pr * 2.95), fy + backY * (pr * 2.95));
        c.lineTo(fx - sideX * pr * 1.15, fy - sideY * pr * 1.15);
        c.closePath();
        c.fill();

        // 外层烈焰尾迹
        c.fillStyle = fireCfg.outerColor;
        c.beginPath();
        c.arc(fx + backX * (pr * 1.35), fy + backY * (pr * 1.35), pr * 0.92, 0, TWO_PI);
        c.arc(fx + backX * (pr * 0.68), fy + backY * (pr * 0.68), pr * 1.18, 0, TWO_PI);
        c.arc(fx, fy, pr * 1.36, 0, TWO_PI);
        c.fill();

        // 中层橘红火球主体
        c.fillStyle = fireCfg.midColor;
        c.beginPath();
        c.arc(fx + backX * (pr * 0.45), fy + backY * (pr * 0.45), pr * 0.78, 0, TWO_PI);
        c.arc(fx, fy, pr, 0, TWO_PI);
        c.fill();

        // 炽白金核心
        c.fillStyle = fireCfg.coreColor;
        c.beginPath();
        c.arc(fx - backX * (pr * 0.16), fy - backY * (pr * 0.16), pr * 0.56, 0, TWO_PI);
        c.fill();
      }
    }

    // 6d. 对象池受击/击杀/爆炸火花粒子 + 冰霜菱形冰屑粒子（无 shadowBlur）
    var ptPool = Game.Combat.getParticlePool();
    if (ptPool && ptPool.activeCount > 0) {
      var ptItems = ptPool.items;
      var ptCount = ptPool.activeCount;

      c.save();
      for (var k = 0; k < ptCount; k++) {
        var pt = ptItems[k];
        var ptx = pt.x - viewLeft;
        var pty = pt.y - viewTop;
        if (ptx < -16 || ptx > w + 16 || pty < -16 || pty > h + 16) {
          continue;
        }
        var ratio = pt.maxLife > 0 ? 1 - pt.life / pt.maxLife : 0;
        if (ratio <= 0.01) {
          continue;
        }
        c.globalAlpha = ratio;
        c.fillStyle = pt.color;

        if (pt.shape === 'diamond') {
          var dr = pt.radius * (0.45 + 0.55 * ratio);
          var cosR = Math.cos(pt.rot);
          var sinR = Math.sin(pt.rot);
          var lx = cosR * dr * 1.35;
          var ly = sinR * dr * 1.35;
          var sxD = -sinR * dr * 0.62;
          var syD = cosR * dr * 0.62;
          c.beginPath();
          c.moveTo(ptx + lx, pty + ly);
          c.lineTo(ptx + sxD, pty + syD);
          c.lineTo(ptx - lx, pty - ly);
          c.lineTo(ptx - sxD, pty - syD);
          c.closePath();
          c.fill();
        } else {
          c.beginPath();
          c.arc(ptx, pty, pt.radius * (0.4 + 0.6 * ratio), 0, TWO_PI);
          c.fill();
        }
      }
      c.restore();
    }

    // 6e. 对象池偏移伤害飘字（普通 / 暴击 / 大招 / 回血绿字，斜上方轻飘渐隐，绝不遮主角）
    var ftPool = Game.Combat.getFloatingTextPool ? Game.Combat.getFloatingTextPool() : null;
    if (ftPool && ftPool.activeCount > 0) {
      var dtCfg = cfg.DAMAGE_TEXT;
      var ftItems = ftPool.items;
      var ftCount = ftPool.activeCount;
      var fontFam = dtCfg.FONT_FAMILY;

      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      var lastFont = '';

      for (var t = 0; t < ftCount; t++) {
        var ft = ftItems[t];
        var ftx = ft.x - viewLeft;
        var fty = ft.y - viewTop;
        if (ftx < -48 || ftx > w + 48 || fty < -48 || fty > h + 48) {
          continue;
        }
        var progress = ft.maxLife > 0 ? ft.life / ft.maxLife : 1;
        if (progress >= 1) {
          continue;
        }
        // 前 55% 保持高清晰度，后 45% 平滑渐隐
        var alpha = progress < 0.55 ? 1 : (1 - progress) / 0.45;
        if (alpha <= 0.02) {
          continue;
        }

        var style;
        var popScale = 1;
        if (ft.kind === 'ultimate') {
          style = dtCfg.ULTIMATE;
          popScale = progress < 0.16 ? 0.85 + (progress / 0.16) * 0.35 : (progress < 0.32 ? 1.20 - ((progress - 0.16) / 0.16) * 0.20 : 1);
        } else if (ft.kind === 'crit') {
          style = dtCfg.CRIT;
          popScale = progress < 0.15 ? 0.82 + (progress / 0.15) * 0.34 : (progress < 0.30 ? 1.16 - ((progress - 0.15) / 0.15) * 0.16 : 1);
        } else if (ft.kind === 'heal') {
          style = dtCfg.HEAL;
          popScale = progress < 0.16 ? 0.86 + (progress / 0.16) * 0.22 : 1;
        } else {
          style = dtCfg.NORMAL;
        }

        var fontStr = '800 ' + style.size + 'px ' + fontFam;
        if (fontStr !== lastFont) {
          c.font = fontStr;
          lastFont = fontStr;
        }

        c.globalAlpha = alpha;
        c.strokeStyle = style.stroke;
        c.lineWidth = style.strokeWidth;
        c.fillStyle = style.color;

        if (popScale !== 1) {
          c.save();
          c.translate(ftx, fty);
          c.scale(popScale, popScale);
          c.strokeText(ft.text, 0, 0);
          c.fillText(ft.text, 0, 0);
          c.restore();
        } else {
          c.strokeText(ft.text, ftx, fty);
          c.fillText(ft.text, ftx, fty);
        }
      }
      c.restore();
    }
  }

  // ---- 第 7 层：动态虚拟摇杆（最顶层） ----
  function renderLayer7Joystick(c) {
    var joy = Game.Input.getJoystickState();
    if (joy.alpha <= 0.005) {
      return;
    }
    var cfg = Game.CONFIG.JOYSTICK;

    c.save();
    c.globalAlpha = joy.alpha;

    c.fillStyle = cfg.BASE_FILL;
    c.strokeStyle = cfg.BASE_STROKE;
    c.lineWidth = cfg.BASE_STROKE_WIDTH;
    c.beginPath();
    c.arc(joy.originX, joy.originY, cfg.BASE_RADIUS, 0, TWO_PI);
    c.fill();
    c.stroke();

    var td = cfg.TICK_DISTANCE;
    var tr = cfg.TICK_RADIUS;
    c.fillStyle = cfg.TICK_COLOR;
    c.beginPath();
    c.arc(joy.originX, joy.originY - td, tr, 0, TWO_PI);
    c.arc(joy.originX, joy.originY + td, tr, 0, TWO_PI);
    c.arc(joy.originX - td, joy.originY, tr, 0, TWO_PI);
    c.arc(joy.originX + td, joy.originY, tr, 0, TWO_PI);
    c.fill();

    c.strokeStyle = cfg.LINK_COLOR;
    c.lineWidth = cfg.LINK_WIDTH;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(joy.originX, joy.originY);
    c.lineTo(joy.knobX, joy.knobY);
    c.stroke();

    c.fillStyle = cfg.KNOB_FILL;
    c.strokeStyle = cfg.KNOB_STROKE;
    c.lineWidth = cfg.KNOB_STROKE_WIDTH;
    c.beginPath();
    c.arc(joy.knobX, joy.knobY, cfg.KNOB_RADIUS, 0, TWO_PI);
    c.fill();
    c.stroke();

    c.fillStyle = cfg.KNOB_INNER_HIGHLIGHT;
    c.beginPath();
    c.arc(
      joy.knobX - cfg.KNOB_RADIUS * 0.24,
      joy.knobY - cfg.KNOB_RADIUS * 0.24,
      cfg.KNOB_RADIUS * 0.34,
      0,
      TWO_PI
    );
    c.fill();

    c.restore();
  }

  Game.Renderer = {
    init: function (targetCanvas, targetFrame) {
      canvas = targetCanvas;
      frameEl = targetFrame || null;
      ctx = canvas.getContext('2d', { alpha: false });
      resizeCanvas();
      buildCachedGradients();
      buildEnemySprites();
      buildExpGemSprites();
      buildPotionSprite();
      loadEvolutionSprites();
    },

    resize: function () {
      resizeCanvas();
    },

    getDpr: function () {
      return currentDpr;
    },

    /**
     * 严格遵循 7 层渲染铁律从底到顶绘制（震屏仅作用于 1~6 世界层，不震动第 7 层摇杆）
     */
    render: function (state) {
      if (!ctx) {
        return;
      }

      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

      var cam = state.camera;
      var hasShake = cam && cam.shakeTimer > 0 && cam.shakeDuration > 0 && cam.shakeIntensity > 0;
      var shakeX = 0;
      var shakeY = 0;
      if (hasShake) {
        var shakeRatio = cam.shakeTimer / cam.shakeDuration;
        var amp = cam.shakeIntensity * shakeRatio * shakeRatio;
        var freq = Game.CONFIG.CAMERA.SHAKE.FREQUENCY;
        var phase = (cam.shakeDuration - cam.shakeTimer) * freq + (cam.shakeSeed || 0);
        shakeX = Math.sin(phase * 1.13) * amp;
        shakeY = Math.cos(phase * 1.47) * amp;
      }

      ctx.save();
      if (hasShake) {
        ctx.translate(shakeX, shakeY);
      }

      // (1) 深色竞技场网格背景
      renderLayer1Background(ctx, state);
      // (2) 地面掉落物（经验豆 + 回血药）与红线预警
      renderLayer2GroundAndDrops(ctx, state);
      // (3) 低透明度底层范围特效
      renderLayer3BottomEffects(ctx, state);
      // (4) 怪物层
      renderLayer4Enemies(ctx, state);
      // (5) 主角脚底光圈 + 橘猫本体 + 高对比外描边
      renderLayer5Player(ctx, state);
      // (6) 飞剑 / 闪电 / 火球 / 粒子 / 偏移飘字
      renderLayer6TopEffects(ctx, state);

      ctx.restore();

      // (7) 虚拟摇杆
      renderLayer7Joystick(ctx, state);
    }
  };
})(window.Game = window.Game || {});
