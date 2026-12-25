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

  // 预创建可复用的渐变对象与怪物离屏高清图章
  var vignetteGradient = null;
  var haloGradient = null;
  var headFurGradient = null;
  var bodyFurGradient = null;
  var enemySprites = null;
  var expGemSprites = null;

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
    haloGradient.addColorStop(0.58, v.HALO_MID_COLOR);
    haloGradient.addColorStop(1, v.HALO_OUTER_COLOR);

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

    c.fillStyle = arena.BG_COLOR;
    c.fillRect(0, 0, w, h);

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

    // 2b. 冲锋怪地面红线预警
    var pool = Game.Combat.getEnemyPool();
    if (!pool || pool.activeCount === 0) {
      return;
    }

    var chargerCfg = cfg.ENEMIES.CHARGER;
    var windupState = Game.Combat.AI_STATE.WINDUP;
    var items = pool.items;
    var count = pool.activeCount;
    var pad = chargerCfg.TELEGRAPH_BEAM_WIDTH;

    c.lineCap = 'round';
    c.lineJoin = 'round';

    for (var i = 0; i < count; i++) {
      var e = items[i];
      if (e.type !== 'charger' || e.aiState !== windupState) {
        continue;
      }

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

      c.strokeStyle = chargerCfg.TELEGRAPH_BEAM_COLOR;
      c.lineWidth = chargerCfg.TELEGRAPH_BEAM_WIDTH;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(ex, ey);
      c.stroke();

      var fillEndX = sx + (ex - sx) * prog;
      var fillEndY = sy + (ey - sy) * prog;
      c.strokeStyle = chargerCfg.TELEGRAPH_FILL_COLOR;
      c.lineWidth = chargerCfg.TELEGRAPH_BEAM_WIDTH * 0.62;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(fillEndX, fillEndY);
      c.stroke();

      var pulseFlash = prog > 0.72 && Math.sin(prog * 38) > 0;
      c.strokeStyle = pulseFlash ? chargerCfg.TELEGRAPH_PULSE_COLOR : chargerCfg.TELEGRAPH_CORE_COLOR;
      c.lineWidth = chargerCfg.TELEGRAPH_CORE_WIDTH;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(ex, ey);
      c.stroke();

      var arrow = chargerCfg.TELEGRAPH_ARROW_SIZE;
      var backX = ex - dirX * arrow;
      var backY = ey - dirY * arrow;
      c.beginPath();
      c.moveTo(backX + perpX * (arrow * 0.65), backY + perpY * (arrow * 0.65));
      c.lineTo(ex, ey);
      c.lineTo(backX - perpX * (arrow * 0.65), backY - perpY * (arrow * 0.65));
      c.stroke();

      var ringR = e.radius * (1.35 - prog * 0.35);
      c.strokeStyle = chargerCfg.TELEGRAPH_RING_COLOR;
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(sx, sy + e.radius * 0.55, ringR, ringR * 0.55, 0, 0, TWO_PI);
      c.stroke();
    }
  }

  // ---- 第 3 层：低透明度底层范围特效（冰霜新星、火球爆波、哈气清波冲击波、冰冻脚环） ----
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
          // 低透明度冰环 + 冰晶辐射纹
          c.fillStyle = frostCfg.fillColor;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = frostCfg.strokeColor;
          c.lineWidth = frostCfg.strokeWidth;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.stroke();

          c.strokeStyle = frostCfg.innerRingColor;
          c.lineWidth = 1.6;
          c.beginPath();
          c.arc(sx, sy, curR * 0.68, 0, TWO_PI);
          var spokes = frostCfg.spokeCount;
          for (var sp = 0; sp < spokes; sp++) {
            var ang = (TWO_PI * sp) / spokes + t * 0.35;
            var ca = Math.cos(ang);
            var sa = Math.sin(ang);
            c.moveTo(sx + ca * (curR * 0.35), sy + sa * (curR * 0.35));
            c.lineTo(sx + ca * curR, sy + sa * curR);
          }
          c.stroke();
        } else if (g.kind === 'fireBlast') {
          // 火球爆炸底层热浪
          c.fillStyle = fireCfg.blastFillColor;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = fireCfg.blastStrokeColor;
          c.lineWidth = 3 * invT + 1;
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

  // ---- 第 4 层：怪物层（3 种不同体型与配色的小影子团子 + 受击闪白） ----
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

    // Pass 4b：离屏预烘焙矢量图章绘制（受击闪白直接切换 flash 图章）
    for (var i = 0; i < count; i++) {
      var e = items[i];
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
    }
  }

  // ---- 辅助：绘制单只圆润猫耳路径 ----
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

  // ---- 辅助：绘制摇摆尾巴路径 ----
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

  // ---- 第 5 层：主角脚底光圈 + Q 版橘猫本体 + 高对比外描边 + 受击闪红/无敌帧 ----
  function renderLayer5Player(c, state) {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
    var v = pCfg.VISUAL;
    var p = state.player;

    var isHurtFlash = p.hitFlashTimer > 0;
    var isInvuln = p.invulnTimer > 0;
    var hurtShakeX = isHurtFlash ? Math.sin(p.hitFlashTimer * 120) * pCfg.HURT_SHAKE_AMP : 0;

    var screenX = cfg.CANVAS.DESIGN_WIDTH * 0.5 + (p.x - state.camera.x) + hurtShakeX;
    var screenY = cfg.CANVAS.DESIGN_HEIGHT * 0.5 + (p.y - state.camera.y);

    var blend = p.moveBlend;
    var walkSin = Math.sin(p.walkPhase);
    var walkBounce = Math.abs(walkSin);
    var bobY = walkBounce * v.WALK_BOB_Y * blend;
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

    // 5a. 脚底半透明高亮光圈 + 接地阴影
    c.save();
    c.translate(screenX - hurtShakeX, screenY);

    var haloPulse = 1 + Math.sin(p.idleTime * v.HALO_PULSE_FREQ) * v.HALO_PULSE_AMP;
    var haloRx = v.HALO_RADIUS_X * haloPulse;
    var haloRy = v.HALO_RADIUS_Y * haloPulse;

    c.save();
    c.translate(0, v.HALO_OFFSET_Y);
    c.scale(haloRx, haloRy);
    c.fillStyle = haloGradient;
    c.beginPath();
    c.arc(0, 0, 1, 0, TWO_PI);
    c.fill();
    c.restore();

    c.strokeStyle = isHurtFlash ? pCfg.HURT_RING_COLOR : v.HALO_RING_COLOR;
    c.lineWidth = isHurtFlash ? v.HALO_RING_WIDTH + 1.2 : v.HALO_RING_WIDTH;
    c.beginPath();
    c.ellipse(0, v.HALO_OFFSET_Y, haloRx * 0.84, haloRy * 0.84, 0, 0, TWO_PI);
    c.stroke();

    var shadowScale = 1 - (bobY / (v.WALK_BOB_Y + 0.001)) * 0.14;
    c.fillStyle = v.SHADOW_COLOR;
    c.beginPath();
    c.ellipse(
      0,
      v.SHADOW_OFFSET_Y,
      v.SHADOW_RADIUS_X * shadowScale,
      v.SHADOW_RADIUS_Y * shadowScale,
      0,
      0,
      TWO_PI
    );
    c.fill();
    c.restore();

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

    // 6a. 环绕飞剑（外圈轨迹弧 + 菱形玉色飞剑）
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

        // 尾迹亮弧
        c.strokeStyle = swordCfg.trailColor;
        c.lineWidth = 5;
        c.beginPath();
        c.arc(pScreenX, pScreenY, sw.orbitRadius, sw.angle - swordCfg.trailArcRad, sw.angle);
        c.stroke();

        // 飞剑剑身（沿切线方向飞行）
        var halfLen = sw.length * 0.5;
        c.save();
        c.translate(sx, sy);
        c.rotate(sw.angle + Math.PI * 0.5);

        c.fillStyle = swordCfg.bladeColor;
        c.strokeStyle = swordCfg.bladeEdgeColor;
        c.lineWidth = 1.8;
        c.beginPath();
        c.moveTo(halfLen, 0);
        c.lineTo(2, -4.6);
        c.lineTo(-halfLen * 0.65, -2.6);
        c.lineTo(-halfLen * 0.65, 2.6);
        c.lineTo(2, 4.6);
        c.closePath();
        c.fill();
        c.stroke();

        // 剑格与金色剑柄
        c.strokeStyle = swordCfg.hiltColor;
        c.lineWidth = 2.4;
        c.beginPath();
        c.moveTo(-halfLen * 0.62, -5.2);
        c.lineTo(-halfLen * 0.62, 5.2);
        c.moveTo(-halfLen * 0.62, 0);
        c.lineTo(-halfLen, 0);
        c.stroke();

        c.restore();
      }
      c.restore();
    }

    // 6b. 连锁闪电（锐利折线 + 节点电光）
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

        // 外层青白电弧光晕
        c.strokeStyle = lightCfg.outerColor;
        c.lineWidth = lightCfg.outerWidth * (0.6 + 0.4 * alpha);
        c.stroke();

        // 核心锐利白金雷电折线
        c.strokeStyle = lightCfg.coreColor;
        c.lineWidth = lightCfg.coreWidth;
        c.stroke();

        // 命中节点电花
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

    // 6c. 火球弹道（炽热火球核心 + 拖尾焰影）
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
        if (fx < -pr * 3 || fx > w + pr * 3 || fy < -pr * 3 || fy > h + pr * 3) {
          continue;
        }

        var speed = Math.hypot(proj.vx, proj.vy);
        var backX = speed > 0.01 ? -proj.vx / speed : 0;
        var backY = speed > 0.01 ? -proj.vy / speed : 0;

        // 外层烈焰尾迹
        c.fillStyle = fireCfg.outerColor;
        c.beginPath();
        c.arc(fx + backX * (pr * 0.75), fy + backY * (pr * 0.75), pr * 1.15, 0, TWO_PI);
        c.arc(fx, fy, pr * 1.38, 0, TWO_PI);
        c.fill();

        // 中层橘红火球
        c.fillStyle = fireCfg.midColor;
        c.beginPath();
        c.arc(fx, fy, pr, 0, TWO_PI);
        c.fill();

        // 炽白金核心
        c.fillStyle = fireCfg.coreColor;
        c.beginPath();
        c.arc(fx - backX * (pr * 0.18), fy - backY * (pr * 0.18), pr * 0.52, 0, TWO_PI);
        c.fill();
      }
    }

    // 6d. 对象池受击/击杀/爆炸火花粒子
    var ptPool = Game.Combat.getParticlePool();
    if (ptPool && ptPool.activeCount > 0) {
      var ptItems = ptPool.items;
      var ptCount = ptPool.activeCount;

      c.save();
      for (var k = 0; k < ptCount; k++) {
        var pt = ptItems[k];
        var ptx = pt.x - viewLeft;
        var pty = pt.y - viewTop;
        if (ptx < -12 || ptx > w + 12 || pty < -12 || pty > h + 12) {
          continue;
        }
        var ratio = pt.maxLife > 0 ? 1 - pt.life / pt.maxLife : 0;
        if (ratio <= 0.01) {
          continue;
        }
        c.globalAlpha = ratio;
        c.fillStyle = pt.color;
        c.beginPath();
        c.arc(ptx, pty, pt.radius * (0.4 + 0.6 * ratio), 0, TWO_PI);
        c.fill();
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
    },

    resize: function () {
      resizeCanvas();
    },

    getDpr: function () {
      return currentDpr;
    },

    /**
     * 严格遵循 7 层渲染铁律从底到顶绘制
     */
    render: function (state) {
      if (!ctx) {
        return;
      }

      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

      // (1) 深色竞技场网格背景
      renderLayer1Background(ctx, state);
      // (2) 地面掉落物（经验豆）与红线预警
      renderLayer2GroundAndDrops(ctx, state);
      // (3) 低透明度底层范围特效
      renderLayer3BottomEffects(ctx, state);
      // (4) 怪物层
      renderLayer4Enemies(ctx, state);
      // (5) 主角脚底光圈 + 橘猫本体 + 高对比外描边
      renderLayer5Player(ctx, state);
      // (6) 飞剑 / 闪电 / 火球 / 粒子
      renderLayer6TopEffects(ctx, state);
      // (7) 虚拟摇杆
      renderLayer7Joystick(ctx, state);
    }
  };
})(window.Game = window.Game || {});
