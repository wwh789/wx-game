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
  var dprCapOverride = null;
  var lastCssW = 0;
  var lastCssH = 0;
  var lastAppliedDpr = 0;
  var heroRigAnim = {
    walkPhase: 0,
    idleTime: 0,
    moveBlend: 0,
    facingSign: 1,
    isHurtFlash: false
  };

  // 预创建可复用的渐变对象与离屏高清图章
  var vignetteGradient = null;
  var stageMistGradients = null;
  var warmCatAuraGradient = null;
  var haloGradient = null;
  var tierAuraGradients = null;
  var headFurGradient = null;
  var bodyFurGradient = null;
  var enemySprites = null;
  var expGemSprites = null;
  var potionSprite = null;
  var chestSprite = null;
  var evolutionSprites = null;
  var vfxSprites = null;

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

  function loadVfxSprites() {
    var assets = Game.CONFIG.VFX_ASSETS || {};
    var keys = Object.keys(assets);
    vfxSprites = {};
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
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
      entry.img.src = assets[key];
      vfxSprites[key] = entry;
    }
  }

  function getVfxImg(key) {
    if (!vfxSprites || !vfxSprites[key]) {
      return null;
    }
    var slot = vfxSprites[key];
    return slot.loaded && !slot.failed && slot.img.naturalWidth > 0 ? slot.img : null;
  }

  function buildCachedGradients() {
    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var arena = cfg.ARENA;
    var v = cfg.PLAYER.VISUAL;
    var sa = cfg.PLAYER.SPRITE_ANIM;

    var cx = w * 0.5;
    var cy = h * 0.5;
    var maxR = Math.hypot(cx, cy);
    vignetteGradient = ctx.createRadialGradient(
      cx, cy, maxR * arena.VIGNETTE_INNER_RATIO,
      cx, cy, maxR * arena.VIGNETTE_OUTER_RATIO
    );
    vignetteGradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignetteGradient.addColorStop(1, arena.VIGNETTE_EDGE_COLOR);

    // 预创建 10 关暗雾深空中心氛围渐变（每帧零新建对象）
    stageMistGradients = [];
    var stages = cfg.STAGES || [];
    for (var si = 0; si < stages.length; si++) {
      var stTheme = stages[si] && stages[si].theme;
      var mistCol = (stTheme && stTheme.mistCenterColor) || arena.MIST_CENTER_COLOR;
      var mg = ctx.createRadialGradient(cx, cy * 0.92, 24, cx, cy * 0.92, maxR * 0.72);
      mg.addColorStop(0, mistCol);
      mg.addColorStop(0.55, arena.MIST_MID_COLOR);
      mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      stageMistGradients.push(mg);
    }

    // 预创建背景与橘猫之间的淡暖色环境融合光圈
    warmCatAuraGradient = ctx.createRadialGradient(0, 0, 0.06, 0, 0, 1);
    warmCatAuraGradient.addColorStop(0, sa.WARM_AURA_INNER);
    warmCatAuraGradient.addColorStop(0.55, sa.WARM_AURA_MID);
    warmCatAuraGradient.addColorStop(1, sa.WARM_AURA_OUTER);

    haloGradient = ctx.createRadialGradient(0, 0, 0.12, 0, 0, 1);
    haloGradient.addColorStop(0, v.HALO_INNER_COLOR);
    haloGradient.addColorStop(0.55, v.HALO_MID_COLOR);
    haloGradient.addColorStop(1, v.HALO_OUTER_COLOR);

    // 预创建 4 阶脚底法阵柔和中心光晕渐变（每帧零新建渐变）
    var tiers = sa.TIERS;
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

  function buildChestSprite() {
    var cv = Game.CONFIG.CHEST.VISUAL;
    var w = cv.WIDTH;
    var h = cv.HEIGHT;
    var scale = cv.SPRITE_SCALE;
    var logicalSize = Math.ceil(Math.max(w, h) + 28);
    var off = document.createElement('canvas');
    off.width = Math.ceil(logicalSize * scale);
    off.height = Math.ceil(logicalSize * scale);
    var c = off.getContext('2d');
    c.scale(scale, scale);

    var cx = logicalSize * 0.5;
    var cy = logicalSize * 0.5 + 1;

    // 柔和金光底晕
    var glow = c.createRadialGradient(cx, cy, 4, cx, cy, logicalSize * 0.46);
    glow.addColorStop(0, cv.GLOW_INNER);
    glow.addColorStop(1, cv.GLOW_OUTER);
    c.fillStyle = glow;
    c.beginPath();
    c.arc(cx, cy, logicalSize * 0.46, 0, TWO_PI);
    c.fill();

    var left = cx - w * 0.5;
    var top = cy - h * 0.5;
    var lidH = h * 0.44;

    c.lineJoin = 'round';
    c.lineCap = 'round';

    // 宝箱下箱体
    c.fillStyle = cv.BODY_COLOR;
    c.strokeStyle = cv.RIM_COLOR;
    c.lineWidth = 2;
    c.beginPath();
    c.rect(left, top + lidH - 1, w, h - lidH + 1);
    c.fill();
    c.stroke();

    // 宝箱圆拱顶盖
    c.fillStyle = cv.LID_COLOR;
    c.beginPath();
    c.moveTo(left - 1, top + lidH);
    c.lineTo(left - 1, top + 4);
    c.quadraticCurveTo(cx, top - 4, left + w + 1, top + 4);
    c.lineTo(left + w + 1, top + lidH);
    c.closePath();
    c.fill();
    c.stroke();

    // 亮金包边与纵梁
    c.fillStyle = cv.TRIM_COLOR;
    c.fillRect(left + 3, top + 2, 3.2, h - 3);
    c.fillRect(left + w - 6.2, top + 2, 3.2, h - 3);
    c.fillRect(left - 1, top + lidH - 2, w + 2, 3.2);

    // 中央锁扣 + 青金宝石
    c.fillStyle = cv.TRIM_COLOR;
    c.strokeStyle = cv.RIM_COLOR;
    c.lineWidth = 1.4;
    c.beginPath();
    c.rect(cx - 4.2, top + lidH - 3.5, 8.4, 8.4);
    c.fill();
    c.stroke();

    c.fillStyle = cv.GEM_COLOR;
    c.beginPath();
    c.arc(cx, top + lidH + 0.7, 2.2, 0, TWO_PI);
    c.fill();

    // 顶部亮闪反光
    c.fillStyle = '#FFFCE0';
    c.beginPath();
    c.ellipse(cx - 4, top + 3.2, 5.2, 1.8, -0.1, 0, TWO_PI);
    c.fill();

    chestSprite = {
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

    var maxCap = cfg.MAX_DPR || 1.5;
    var effectiveCap = dprCapOverride !== null ? Math.min(maxCap, dprCapOverride) : maxCap;
    var nextDpr = Math.min(window.devicePixelRatio || 1, effectiveCap);

    if (
      cssW === lastCssW &&
      cssH === lastCssH &&
      nextDpr === lastAppliedDpr &&
      canvas.width > 0 &&
      canvas.height > 0
    ) {
      return;
    }

    currentDpr = nextDpr;
    lastCssW = cssW;
    lastCssH = cssH;
    lastAppliedDpr = nextDpr;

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

  function getActiveArenaTheme(state) {
    var cfg = Game.CONFIG;
    var stages = cfg.STAGES;
    if (stages && stages.length > 0 && state && state.meta) {
      var idx = (state.meta.currentStage || 1) - 1;
      if (idx < 0) idx = 0;
      if (idx >= stages.length) idx = stages.length - 1;
      if (stages[idx] && stages[idx].theme) {
        return stages[idx].theme;
      }
    }
    var arena = cfg.ARENA;
    return {
      bgColor: arena.BG_COLOR,
      tileAltColor: arena.TILE_ALT_COLOR,
      gridLineColor: arena.GRID_LINE_COLOR,
      majorGridLineColor: arena.MAJOR_GRID_LINE_COLOR,
      intersectionDotColor: arena.INTERSECTION_DOT_COLOR,
      originColor: arena.ORIGIN_COLOR
    };
  }

  // ---- 第 1 层：深色竞技场网格背景（随关卡切换不同深色系底色与网格配色） ----
  function renderLayer1Background(c, state) {
    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var arena = cfg.ARENA;
    var theme = getActiveArenaTheme(state);
    var tileSize = arena.TILE_SIZE;
    var majorEvery = arena.MAJOR_GRID_EVERY;

    // 略微外扩背景填充，确保震屏偏移时不露黑边
    c.fillStyle = theme.bgColor;
    c.fillRect(-28, -28, w + 56, h + 56);

    // 深青黑暗雾仙侠氛围中心微光层次
    if (stageMistGradients && stageMistGradients.length > 0) {
      var stIdx = state && state.meta ? (state.meta.currentStage || 1) - 1 : 0;
      if (stIdx < 0) stIdx = 0;
      if (stIdx >= stageMistGradients.length) stIdx = stageMistGradients.length - 1;
      c.fillStyle = stageMistGradients[stIdx];
      c.fillRect(0, 0, w, h);
    }

    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var viewRight = viewLeft + w;
    var viewBottom = viewTop + h;

    var startCol = Math.floor(viewLeft / tileSize);
    var endCol = Math.ceil(viewRight / tileSize);
    var startRow = Math.floor(viewTop / tileSize);
    var endRow = Math.ceil(viewBottom / tileSize);

    c.fillStyle = theme.tileAltColor;
    for (var row = startRow; row <= endRow; row++) {
      var tileScreenY = row * tileSize - viewTop;
      for (var col = startCol; col <= endCol; col++) {
        if (((row + col) & 1) === 0) {
          c.fillRect(col * tileSize - viewLeft, tileScreenY, tileSize, tileSize);
        }
      }
    }

    c.beginPath();
    c.strokeStyle = theme.gridLineColor;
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
    c.strokeStyle = theme.majorGridLineColor;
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
    c.fillStyle = theme.intersectionDotColor;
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
      c.strokeStyle = theme.originColor;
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

  // ---- 第 2 层：地面掉落物（经验豆 / 回血药 / 奇遇宝箱）与充能红框危险带预警 ----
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

    // 2a-3. 发光跳动奇遇宝箱（走对象池，脚底脉动金环 + 欢快弹性跳动）
    var cPool = Game.Combat.getChestPool ? Game.Combat.getChestPool() : null;
    if (cPool && cPool.activeCount > 0 && chestSprite) {
      var cCfg = cfg.CHEST;
      var cItems = cPool.items;
      var cCount = cPool.activeCount;

      c.save();
      for (var cIdx = 0; cIdx < cCount; cIdx++) {
        var ch = cItems[cIdx];
        var cx = ch.x - viewLeft;
        var cy = ch.y - viewTop;
        if (cx < -44 || cx > w + 44 || cy < -44 || cy > h + 44) {
          continue;
        }
        var hop = Math.abs(Math.sin(ch.bobPhase));
        var pulse = 0.88 + Math.sin(ch.bobPhase * 1.4) * 0.16;
        var cDrawY = ch.magnetState === 0 ? cy - hop * cCfg.BOB_AMP : cy;

        // 脚底金色脉动指引光环
        c.strokeStyle = cCfg.VISUAL.RING_COLOR;
        c.lineWidth = 2.2;
        c.beginPath();
        c.ellipse(cx, cy + 12, 22 * pulse, 10 * pulse, 0, 0, TWO_PI);
        c.stroke();

        var sq = (hop - 0.5) * 0.12;
        var drawW = chestSprite.size * (1 - sq);
        var drawH = chestSprite.size * (1 + sq);
        c.drawImage(chestSprite.canvas, cx - drawW * 0.5, cDrawY - drawH * 0.5, drawW, drawH);
      }
      c.restore();
    }

    // 2b. 冲锋怪与关底 Boss「充能红框危险带」（精确碰撞宽度矩形 + 由脚下向前充能填满 + 高亮红框）
    var pool = Game.Combat.getEnemyPool();
    if (!pool || pool.activeCount === 0) {
      return;
    }

    var chargerCfg = cfg.ENEMIES.CHARGER;
    var bossChargeCfg = cfg.BOSS.CHARGE;
    var windupState = Game.Combat.AI_STATE.WINDUP;
    var items = pool.items;
    var count = pool.activeCount;

    for (var i = 0; i < count; i++) {
      var e = items[i];
      if ((e.type !== 'charger' && e.type !== 'boss') || e.aiState !== windupState) {
        continue;
      }

      var isBossLine = e.type === 'boss';
      var lineCfg = isBossLine ? bossChargeCfg : chargerCfg;
      var zoneW = lineCfg.TELEGRAPH_ZONE_WIDTH;
      var halfW = zoneW * 0.5;

      var sx = e.telegraphStartX - viewLeft;
      var sy = e.telegraphStartY - viewTop;
      var ex = e.telegraphEndX - viewLeft;
      var ey = e.telegraphEndY - viewTop;

      var minX = sx < ex ? sx : ex;
      var maxX = sx > ex ? sx : ex;
      var minY = sy < ey ? sy : ey;
      var maxY = sy > ey ? sy : ey;
      if (maxX < -zoneW || minX > w + zoneW || maxY < -zoneW || minY > h + zoneW) {
        continue;
      }

      var prog = e.telegraphProgress;
      if (prog < 0) prog = 0;
      if (prog > 1) prog = 1;
      var dx = ex - sx;
      var dy = ey - sy;
      var len = Math.hypot(dx, dy);
      if (len < 1) {
        continue;
      }
      var ang = Math.atan2(dy, dx);
      var fillLen = len * prog;
      var pulseFlash = prog > 0.78 && Math.sin(prog * 44) > 0;

      c.save();
      c.translate(sx, sy);
      c.rotate(ang);

      // 1. 危险带半透明红底（清晰标示完整冲锋碰撞矩形）
      c.fillStyle = lineCfg.TELEGRAPH_BG_COLOR;
      c.fillRect(0, -halfW, len, zoneW);

      // 2. 蓄力内部充能红光：从怪物脚下按进度向前填满整条矩形带
      if (fillLen > 0.5) {
        c.fillStyle = lineCfg.TELEGRAPH_CHARGE_COLOR;
        c.fillRect(0, -halfW, fillLen, zoneW);
      }

      // 3. 内部方向指引箭头刻度（提示冲刺走向）
      var chevStep = isBossLine ? 66 : 48;
      var chevSize = halfW * 0.52;
      c.strokeStyle = 'rgba(255, 132, 152, 0.34)';
      c.lineWidth = isBossLine ? 2.4 : 1.6;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      for (var cxPos = chevStep * 0.7; cxPos < len - chevSize; cxPos += chevStep) {
        c.moveTo(cxPos - chevSize * 0.55, -chevSize * 0.65);
        c.lineTo(cxPos + chevSize * 0.45, 0);
        c.lineTo(cxPos - chevSize * 0.55, chevSize * 0.65);
      }
      c.stroke();

      // 4. 外框高亮红线（lighter 叠光外晕 + 清晰内框线，临近满槽闪烁高亮）
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = lineCfg.TELEGRAPH_BORDER_GLOW;
      c.lineWidth = lineCfg.TELEGRAPH_BORDER_WIDTH * 2.5;
      c.strokeRect(0, -halfW, len, zoneW);

      c.strokeStyle = pulseFlash ? lineCfg.TELEGRAPH_PULSE_COLOR : lineCfg.TELEGRAPH_BORDER_COLOR;
      c.lineWidth = lineCfg.TELEGRAPH_BORDER_WIDTH;
      c.strokeRect(0, -halfW, len, zoneW);

      // 5. 蓄力推进前沿高亮充能线
      if (fillLen > 1 && fillLen < len) {
        c.strokeStyle = lineCfg.TELEGRAPH_FRONT_COLOR;
        c.lineWidth = isBossLine ? 3.2 : 2.2;
        c.beginPath();
        c.moveTo(fillLen, -halfW);
        c.lineTo(fillLen, halfW);
        c.stroke();
      }

      c.restore();

      // 6. 脚底蓄力收缩锁定环
      var ringR = e.radius * (1.32 - prog * 0.32);
      c.strokeStyle = lineCfg.TELEGRAPH_RING_COLOR;
      c.lineWidth = isBossLine ? 3.0 : 2.0;
      c.beginPath();
      c.ellipse(sx, sy + e.radius * 0.55, ringR, ringR * 0.52, 0, 0, TWO_PI);
      c.stroke();
    }
  }

  // ---- 辅助：第 3 层持久地面区域池渲染（v1.5 降噪透明度 0.45~0.55 + 靠近 Boss 自动降透明防遮挡） ----
  function renderGroundZones(c, state) {
    if (!Game.Combat || !Game.Combat.getGroundZonePool) {
      return;
    }
    var zPool = Game.Combat.getGroundZonePool();
    if (!zPool || zPool.activeCount === 0) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var frostCfg = cfg.WEAPONS.frostNova;
    var zoneVis = cfg.GROUND_ZONE_VISUAL || {};
    var bossCfg = cfg.BOSS;
    var spikeGrowDur = frostCfg.spikeGrowDuration || 0.22;
    var spikeBaseH = frostCfg.spikeBaseHeight || 74;

    var frostArrAlpha = zoneVis.FROST_ARRAY_ALPHA || 0.48;
    var frostSpikeAlpha = zoneVis.FROST_SPIKE_ALPHA || 0.55;
    var lavaCraterAlpha = zoneVis.LAVA_CRATER_ALPHA || 0.52;
    var fireBlazeAlpha = zoneVis.FIRE_BLAZE_ALPHA || 0.46;
    var lightCraterAlpha = zoneVis.LIGHTNING_CRATER_ALPHA || 0.52;
    var elecRingAlpha = zoneVis.ELECTRIC_RING_ALPHA || 0.50;

    var activeBoss = state.boss && state.boss.active && state.boss.entity && state.boss.entity.active
      ? state.boss.entity
      : null;
    var bossDimRadiusBase = activeBoss ? activeBoss.radius * (bossCfg.VFX_DIM_RADIUS_MULT || 2.15) : 0;
    var bossDimAlphaMult = bossCfg.VFX_DIM_ALPHA_MULT || 0.36;

    var imgFrostArr = getVfxImg('frostArray');
    var imgIce1 = getVfxImg('iceCluster1');
    var imgIce2 = getVfxImg('iceCluster2');
    var imgLavaCrater = getVfxImg('lavaCrater');
    var imgFireBlaze = getVfxImg('fireBlaze');
    var imgLightCrater = getVfxImg('lightningCrater');
    var imgElecRing = getVfxImg('electricRing');

    var items = zPool.items;
    var count = zPool.activeCount;

    c.save();
    for (var i = 0; i < count; i++) {
      var z = items[i];
      var sx = z.x - viewLeft;
      var sy = z.y - viewTop;
      var r = z.radius;
      if (sx + r * 1.4 < -36 || sx - r * 1.4 > w + 36 || sy + r * 1.4 < -36 || sy - r * 1.4 > h + 36) {
        continue;
      }

      var remain = z.duration - z.timer;
      var fadeIn = z.timer < 0.14 ? z.timer / 0.14 : 1;
      var fadeOut = remain < z.fadeOutDuration ? Math.max(0, remain / (z.fadeOutDuration || 0.45)) : 1;
      var alpha = fadeIn * fadeOut;
      if (alpha <= 0.01) {
        continue;
      }

      // 地面特效位于 Boss 碰撞半径附近时进一步降低绘制透明度，保证 Boss 本体与冲锋动作清晰可见
      if (activeBoss) {
        var bdx = z.x - activeBoss.x;
        var bdy = z.y - activeBoss.y;
        var nearDist = bossDimRadiusBase + r * 0.45;
        if (bdx * bdx + bdy * bdy <= nearDist * nearDist) {
          alpha *= bossDimAlphaMult;
        }
      }

      if (z.kind === 'frost') {
        // 1. 发光极寒霜裂法阵地表（vfx_frost_array.png，降噪透明度 ~0.48）
        var arrSize = r * 2.12;
        if (imgFrostArr) {
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = alpha * frostArrAlpha;
          c.translate(sx, sy);
          c.rotate(z.rot);
          c.drawImage(imgFrostArr, -arrSize * 0.5, -arrSize * 0.5, arrSize, arrSize);
          c.restore();
        } else {
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = alpha * frostArrAlpha;
          c.strokeStyle = frostCfg.maxArrayMidColor;
          c.lineWidth = 3;
          c.beginPath();
          c.arc(sx, sy, r, 0, TWO_PI);
          c.stroke();
          c.restore();
        }

        // 2. 密集立体冰锥簇破土而出（vfx_ice_cluster_1/2，底部中心对齐 + scaleY 快速弹性破土缩放）
        var spCount = z.iceSpikeCount;
        if (spCount > 0 && (imgIce1 || imgIce2)) {
          c.save();
          c.globalCompositeOperation = 'source-over';
          for (var s = 0; s < spCount; s++) {
            var sk = z.iceSpikes[s];
            var age = z.timer - sk.delay;
            if (age <= 0) {
              continue;
            }
            var growT = age < spikeGrowDur ? age / spikeGrowDur : 1;
            var syScale;
            if (growT < 0.65) {
              var u = growT / 0.65;
              syScale = (1 - (1 - u) * (1 - u)) * 1.18;
            } else {
              var u2 = (growT - 0.65) / 0.35;
              syScale = 1.18 - 0.18 * u2;
            }
            var sxScale = (0.72 + 0.28 * Math.min(1, growT * 1.4)) * sk.flipX;
            var imgSp = (sk.variant === 0 ? imgIce1 : imgIce2) || imgIce1 || imgIce2;
            var drawH = spikeBaseH * sk.scale;
            var drawW = drawH * (imgSp.naturalWidth / imgSp.naturalHeight);

            c.save();
            c.globalAlpha = alpha * Math.min(1, growT * 2.2) * frostSpikeAlpha;
            c.translate(sx + sk.dx, sy + sk.dy);
            c.rotate(sk.rot);
            c.scale(sxScale, syScale);
            c.drawImage(imgSp, -drawW * 0.5, -drawH * 0.88, drawW, drawH);
            c.restore();
          }
          c.restore();
        }
      } else if (z.kind === 'fire') {
        // 1. 熔岩焦黑凹坑（vfx_lava_crater.png，降噪透明度 ~0.52）
        var craterW = r * 2.10;
        var craterH = imgLavaCrater ? craterW * (imgLavaCrater.naturalHeight / imgLavaCrater.naturalWidth) : r * 1.60;
        c.save();
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = alpha * lavaCraterAlpha;
        c.translate(sx, sy);
        c.rotate(z.rot);
        if (imgLavaCrater) {
          c.drawImage(imgLavaCrater, -craterW * 0.5, -craterH * 0.5, craterW, craterH);
        } else {
          c.fillStyle = cfg.WEAPONS.fireball.scorchColor;
          c.beginPath();
          c.ellipse(0, 0, r * 0.9, r * 0.68, 0, 0, TWO_PI);
          c.fill();
        }
        c.restore();

        // 2. 烈焰灼烧火海（vfx_fire_blaze.png，降噪透明度 ~0.46，避免过曝糊成一团）
        if (imgFireBlaze) {
          var flicker = 1 + Math.sin(z.timer * 16 + z.seed) * 0.065;
          var swayX = Math.sin(z.timer * 11 + z.seed * 0.7) * 3.2;
          var blazeW = r * 2.02 * (0.96 + 0.06 * flicker);
          var blazeH = blazeW * (imgFireBlaze.naturalHeight / imgFireBlaze.naturalWidth) * flicker;
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = alpha * fireBlazeAlpha * (0.90 + 0.10 * Math.sin(z.timer * 21 + z.seed));
          c.translate(sx + swayX, sy + r * 0.28);
          c.drawImage(imgFireBlaze, -blazeW * 0.5, -blazeH * 0.78, blazeW, blazeH);
          c.restore();
        }
      } else if (z.kind === 'electric') {
        // 1. 雷击焦黑凹坑（vfx_lightning_crater.png，降噪透明度 ~0.52）
        var lCraterW = r * 1.98;
        var lCraterH = imgLightCrater ? lCraterW * (imgLightCrater.naturalHeight / imgLightCrater.naturalWidth) : r * 1.48;
        c.save();
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = alpha * lightCraterAlpha;
        c.translate(sx, sy);
        if (imgLightCrater) {
          c.drawImage(imgLightCrater, -lCraterW * 0.5, -lCraterH * 0.5, lCraterW, lCraterH);
        }
        c.restore();

        // 2. 感电雷纹电网（vfx_electric_ring.png，降噪透明度 ~0.50）
        if (imgElecRing) {
          var elecPulse = 0.85 + 0.15 * Math.sin(z.timer * 38 + z.seed);
          var ringW = r * 2.18 * (0.97 + 0.04 * elecPulse);
          var ringH = ringW * (imgElecRing.naturalHeight / imgElecRing.naturalWidth);
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = alpha * elecRingAlpha * elecPulse;
          c.translate(sx, sy);
          c.rotate(z.rot);
          c.drawImage(imgElecRing, -ringW * 0.5, -ringH * 0.5, ringW, ringH);
          c.restore();
        }
      }
    }
    c.restore();
  }

  // ---- 第 3 层：低透明度底层范围特效（持久地面阵地 + 冰霜新星、火球爆波、哈气清波、宝箱/进化/Boss/复活波纹、冰冻脚环） ----
  function renderLayer3BottomEffects(c, state) {
    if (!Game.Combat) {
      return;
    }

    // 3-0. 持久地面区域池（冰霜法阵+破土冰锥簇 / 熔岩焦坑+火海 / 雷击焦坑+感电电网），全部在怪物/Boss 与主角下方
    renderGroundZones(c, state);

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
    var chestCfg = cfg.CHEST;
    var skipOuterGlow = !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.SKIP_OUTER_GLOW_PASS);
    var activeBoss = state.boss && state.boss.active && state.boss.entity && state.boss.entity.active
      ? state.boss.entity
      : null;
    var bossDimR = activeBoss ? activeBoss.radius * (bossCfg.VFX_DIM_RADIUS_MULT || 2.15) : 0;
    var bossDimMult = bossCfg.VFX_DIM_ALPHA_MULT || 0.36;

    // 3a. 池化底层范围波纹（全部在怪物层与主角层之下，绝不遮挡主角；全面使用 lighter 多层叠光，零 shadowBlur）
    var gPool = Game.Combat.getGroundEffectPool();
    if (gPool && gPool.activeCount > 0) {
      var gItems = gPool.items;
      var gCount = gPool.activeCount;
      var lightCfg = cfg.WEAPONS.chainLightning;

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

        if (sx + curR < -32 || sx - curR > w + 32 || sy + curR < -32 || sy - curR > h + 32) {
          continue;
        }

        var effAlpha = invT;
        if (activeBoss && g.kind !== 'bossAuraBurst') {
          var gdx = g.x - activeBoss.x;
          var gdy = g.y - activeBoss.y;
          var nearR = bossDimR + g.maxRadius * 0.4;
          if (gdx * gdx + gdy * gdy <= nearR * nearR) {
            effAlpha *= Math.max(0.45, bossDimMult);
          }
        }

        c.globalAlpha = effAlpha;
        c.globalCompositeOperation = 'source-over';

        if (g.kind === 'frostNova') {
          var isMaxFrost = !!g.isMax;
          // 1. 极淡底层霜雾（保持通透，不产生浑浊色块）
          c.fillStyle = frostCfg.mistFillColor;
          c.beginPath();
          c.arc(sx, sy, curR * 0.96, 0, TWO_PI);
          c.fill();

          // 2. 切换 lighter 叠光渲染极寒法阵与薄环
          c.globalCompositeOperation = 'lighter';
          c.lineCap = 'round';
          c.lineJoin = 'miter';

          if (isMaxFrost) {
            // 满级【极寒法阵】：双层高速反向发光青白六角符文法阵 + 极亮青白寒气薄环 + 旋涡状冰蓝流光弧线
            var rot1 = t * frostCfg.maxRotSpeed;
            var rot2 = -rot1 * 1.38 + Math.PI / 6;
            var arrR = curR * 0.88;

            // 2a. 外扩极亮青白寒气薄环（外层宽青晕 -> 中层亮青 -> 内层纯白细边）
            c.beginPath();
            c.arc(sx, sy, curR, 0, TWO_PI);
            if (!skipOuterGlow) {
              c.strokeStyle = frostCfg.maxArrayGlowColor;
              c.lineWidth = 10 * (0.45 + 0.55 * invT);
              c.stroke();
            }

            c.strokeStyle = frostCfg.maxArrayMidColor;
            c.lineWidth = 3.6 * (0.5 + 0.5 * invT);
            c.stroke();

            c.strokeStyle = frostCfg.maxArrayCoreColor;
            c.lineWidth = 1.4;
            c.stroke();

            // 2b. 旋涡状冰蓝流光弧线（6 道顺时针旋转弧流）
            c.beginPath();
            for (var vw = 0; vw < 6; vw++) {
              var vStart = rot1 * 1.45 + (TWO_PI * vw) / 6;
              var vR1 = curR * 0.78;
              var vR2 = curR * 0.52;
              c.moveTo(sx + Math.cos(vStart) * vR1, sy + Math.sin(vStart) * vR1);
              c.arc(sx, sy, vR1, vStart, vStart + 0.62);
              var vStart2 = rot2 * 1.15 + (TWO_PI * vw) / 6;
              c.moveTo(sx + Math.cos(vStart2) * vR2, sy + Math.sin(vStart2) * vR2);
              c.arc(sx, sy, vR2, vStart2, vStart2 + 0.55);
            }
            if (!skipOuterGlow) {
              c.strokeStyle = frostCfg.maxVortexGlowColor;
              c.lineWidth = 7.5 * (0.5 + 0.5 * invT);
              c.stroke();
            }

            c.strokeStyle = frostCfg.maxVortexMidColor;
            c.lineWidth = 2.4;
            c.stroke();

            // 2c. 外层顺时针旋转六角符文法阵（双交错正三角六芒星 + 外符文六边形 + 6 道雪花主轴）
            c.beginPath();
            for (var tri = 0; tri < 2; tri++) {
              for (var v = 0; v < 3; v++) {
                var tAng = rot1 + (TWO_PI * v) / 3 + (tri === 1 ? Math.PI / 3 : 0);
                var tx = sx + Math.cos(tAng) * arrR;
                var ty = sy + Math.sin(tAng) * arrR;
                if (v === 0) c.moveTo(tx, ty);
                else c.lineTo(tx, ty);
              }
              c.closePath();
            }
            for (var hxO = 0; hxO < 6; hxO++) {
              var hoAng = rot1 + (TWO_PI * hxO) / 6;
              var hox = sx + Math.cos(hoAng) * arrR;
              var hoy = sy + Math.sin(hoAng) * arrR;
              if (hxO === 0) c.moveTo(hox, hoy);
              else c.lineTo(hox, hoy);
            }
            c.closePath();

            // 6 道雪花放射符文轴与外缘小菱形符印
            for (var sp = 0; sp < 6; sp++) {
              var spAng = rot1 + (TWO_PI * sp) / 6;
              var ca = Math.cos(spAng);
              var sa = Math.sin(spAng);
              c.moveTo(sx + ca * (curR * 0.22), sy + sa * (curR * 0.22));
              c.lineTo(sx + ca * (curR * 0.98), sy + sa * (curR * 0.98));
              // 雪花侧枝
              var br = curR * 0.66;
              var bl = curR * 0.16;
              var bx = sx + ca * br;
              var by = sy + sa * br;
              c.moveTo(bx + Math.cos(spAng + 0.62) * bl, by + Math.sin(spAng + 0.62) * bl);
              c.lineTo(bx, by);
              c.lineTo(bx + Math.cos(spAng - 0.62) * bl, by + Math.sin(spAng - 0.62) * bl);
            }

            if (!skipOuterGlow) {
              c.strokeStyle = frostCfg.maxArrayGlowColor;
              c.lineWidth = 6.5 * (0.55 + 0.45 * invT);
              c.stroke();
            }

            c.strokeStyle = frostCfg.maxArrayMidColor;
            c.lineWidth = 2.4;
            c.stroke();

            c.strokeStyle = frostCfg.maxArrayCoreColor;
            c.lineWidth = 1.05;
            c.stroke();

            // 2d. 内层高速逆时针旋转六角符阵 + 符文短刻度
            var innerR = curR * 0.56;
            c.beginPath();
            for (var rh = 0; rh < 6; rh++) {
              var rhAng = rot2 + (TWO_PI * rh) / 6;
              var rxH = sx + Math.cos(rhAng) * innerR;
              var ryH = sy + Math.sin(rhAng) * innerR;
              if (rh === 0) c.moveTo(rxH, ryH);
              else c.lineTo(rxH, ryH);
            }
            c.closePath();
            for (var rt = 0; rt < 12; rt++) {
              var rtAng = rot2 + (TWO_PI * rt) / 12;
              var cRt = Math.cos(rtAng);
              var sRt = Math.sin(rtAng);
              c.moveTo(sx + cRt * (innerR * 0.78), sy + sRt * (innerR * 0.78));
              c.lineTo(sx + cRt * (innerR * 1.08), sy + sRt * (innerR * 1.08));
            }
            if (!skipOuterGlow) {
              c.strokeStyle = frostCfg.maxArrayGlowColor;
              c.lineWidth = 5.0;
              c.stroke();
            }

            c.strokeStyle = frostCfg.maxArrayMidColor;
            c.lineWidth = 1.9;
            c.stroke();

            c.strokeStyle = frostCfg.maxArrayCoreColor;
            c.lineWidth = 0.9;
            c.stroke();
          } else {
            // 普通级（Lv.1~4）冰霜新星：三层叠光冰环 + 旋转六角雪花骨架 + 内六边形
            var rotBase = t * frostCfg.snowflakeRotSpeed;
            c.beginPath();
            c.arc(sx, sy, curR, 0, TWO_PI);
            if (!skipOuterGlow) {
              c.strokeStyle = frostCfg.ringGlowColor;
              c.lineWidth = 8.0 * (0.5 + 0.5 * invT);
              c.stroke();
            }

            c.strokeStyle = frostCfg.strokeColor;
            c.lineWidth = frostCfg.strokeWidth * (0.55 + 0.45 * invT);
            c.stroke();

            c.strokeStyle = frostCfg.coreWhiteColor;
            c.lineWidth = 1.1;
            c.stroke();

            var arms = frostCfg.snowflakeArms;
            c.beginPath();
            for (var a = 0; a < arms; a++) {
              var armAng = (TWO_PI * a) / arms + rotBase;
              var ca0 = Math.cos(armAng);
              var sa0 = Math.sin(armAng);
              c.moveTo(sx + ca0 * (curR * 0.16), sy + sa0 * (curR * 0.16));
              c.lineTo(sx + ca0 * (curR * 0.94), sy + sa0 * (curR * 0.94));

              var b1R = curR * 0.56;
              var b1Len = curR * 0.21;
              var b1x = sx + ca0 * b1R;
              var b1y = sy + sa0 * b1R;
              c.moveTo(b1x + Math.cos(armAng + 0.62) * b1Len, b1y + Math.sin(armAng + 0.62) * b1Len);
              c.lineTo(b1x, b1y);
              c.lineTo(b1x + Math.cos(armAng - 0.62) * b1Len, b1y + Math.sin(armAng - 0.62) * b1Len);
            }
            for (var hx = 0; hx < arms; hx++) {
              var hAng = (TWO_PI * hx) / arms + rotBase;
              var hxX = sx + Math.cos(hAng) * (curR * 0.44);
              var hxY = sy + Math.sin(hAng) * (curR * 0.44);
              if (hx === 0) c.moveTo(hxX, hxY);
              else c.lineTo(hxX, hxY);
            }
            c.closePath();

            if (!skipOuterGlow) {
              c.strokeStyle = frostCfg.ringGlowColor;
              c.lineWidth = 4.6;
              c.stroke();
            }

            c.strokeStyle = frostCfg.snowflakeColor;
            c.lineWidth = 1.8;
            c.stroke();
          }
        } else if (g.kind === 'fireBlast') {
          var isMaxFire = !!g.isMax;
          // 1. 地面短暂暗红焦痕（先在 source-over 绘制，严禁浑浊实心红圆）
          var scorchR = g.maxRadius * (isMaxFire ? 0.62 : 0.48);
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = effAlpha * (isMaxFire ? 0.72 : 0.55);
          c.fillStyle = fireCfg.scorchColor;
          c.beginPath();
          c.arc(sx, sy, scorchR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = fireCfg.scorchRimColor;
          c.lineWidth = isMaxFire ? 2.6 : 1.8;
          c.beginPath();
          c.arc(sx, sy, scorchR * 0.92, 0, TWO_PI);
          c.stroke();

          // 2. lighter 极亮细边金橙色能量冲击环（外晕橙红 -> 中层炽橙金 -> 内边纯白）
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = effAlpha;
          var ringR = g.maxRadius * (0.20 + 0.80 * ease);

          c.beginPath();
          c.arc(sx, sy, ringR, 0, TWO_PI);
          if (!skipOuterGlow) {
            c.strokeStyle = isMaxFire ? fireCfg.maxBlastGlowColor : fireCfg.blastGlowColor;
            c.lineWidth = (isMaxFire ? 15.0 : 10.5) * (0.35 + 0.65 * invT);
            c.stroke();
          }

          c.strokeStyle = isMaxFire ? fireCfg.maxBlastMidColor : fireCfg.blastMidColor;
          c.lineWidth = (isMaxFire ? 5.2 : 3.8) * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = isMaxFire ? fireCfg.maxBlastWhiteCore : fireCfg.blastWhiteEdgeColor;
          c.lineWidth = (isMaxFire ? 2.0 : 1.4) * (0.45 + 0.55 * invT);
          c.stroke();

          // 满级【天火陨星】：次级内扩细环 + 0.08s 瞬闪纯白核心
          if (isMaxFire) {
            if (ringR > 18) {
              c.beginPath();
              c.arc(sx, sy, ringR * 0.72, 0, TWO_PI);
              if (!skipOuterGlow) {
                c.strokeStyle = fireCfg.maxBlastGlowColor;
                c.lineWidth = 6.0 * invT;
                c.stroke();
              }

              c.strokeStyle = fireCfg.maxBlastMidColor;
              c.lineWidth = 2.0 * invT;
              c.stroke();
            }

            var flashDur = fireCfg.maxWhiteFlashDuration || 0.08;
            if (g.timer < flashDur) {
              var flashRatio = 1 - g.timer / flashDur;
              var flashR = g.maxRadius * (0.36 + 0.24 * (1 - flashRatio));
              c.globalAlpha = flashRatio * (effAlpha > 0 ? Math.min(0.95, effAlpha / Math.max(0.01, invT) * 0.95) : 0.95);
              if (!skipOuterGlow) {
                c.fillStyle = fireCfg.maxBlastGlowColor;
                c.beginPath();
                c.arc(sx, sy, flashR * 1.28, 0, TWO_PI);
                c.fill();
              }

              c.fillStyle = fireCfg.maxBlastWhiteCore;
              c.beginPath();
              c.arc(sx, sy, flashR * 0.68, 0, TWO_PI);
              c.fill();
            }
          }
        } else if (g.kind === 'lv2Scorch') {
          // 火球 Lv.2 地面微弱焦印，自然过渡衔接 Lv.3 熔岩焦坑
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = invT * 0.62;
          c.fillStyle = fireCfg.scorchColor;
          c.beginPath();
          c.ellipse(sx, sy, g.maxRadius, g.maxRadius * 0.72, 0, 0, TWO_PI);
          c.fill();

          c.strokeStyle = fireCfg.scorchRimColor;
          c.lineWidth = 1.6;
          c.beginPath();
          c.ellipse(sx, sy, g.maxRadius * 0.88, g.maxRadius * 0.62, 0, 0, TWO_PI);
          c.stroke();
        } else if (g.kind === 'lightningSigil') {
          // 满级【九霄雷劫】落点 0.25s 渐隐青紫色极简发光几何符印
          c.globalCompositeOperation = 'lighter';
          var sigR = g.maxRadius * (0.72 + 0.28 * ease);
          var sigRot = t * 1.2 + (g.x * 0.03);
          c.save();
          c.translate(sx, sy);
          c.rotate(sigRot);

          c.beginPath();
          // 外符环
          c.arc(0, 0, sigR, 0, TWO_PI);
          // 内接菱形
          c.moveTo(0, -sigR);
          c.lineTo(sigR, 0);
          c.lineTo(0, sigR);
          c.lineTo(-sigR, 0);
          c.closePath();
          // 错位内方阵
          var inS = sigR * 0.54;
          c.moveTo(-inS, -inS);
          c.lineTo(inS, -inS);
          c.lineTo(inS, inS);
          c.lineTo(-inS, inS);
          c.closePath();
          // 四向雷纹短刺
          for (var lr = 0; lr < 4; lr++) {
            var la = (TWO_PI * lr) / 4;
            var cl = Math.cos(la);
            var sl = Math.sin(la);
            c.moveTo(cl * sigR * 0.85, sl * sigR * 0.85);
            c.lineTo(cl * sigR * 1.26, sl * sigR * 1.26);
          }

          c.strokeStyle = lightCfg.maxSigilGlowColor;
          c.lineWidth = 5.6 * (0.5 + 0.5 * invT);
          c.stroke();

          c.strokeStyle = lightCfg.maxSigilMidColor;
          c.lineWidth = 2.0;
          c.stroke();

          c.strokeStyle = lightCfg.maxSigilCoreColor;
          c.lineWidth = 0.9;
          c.stroke();

          c.restore();
        } else if (g.kind === 'chestWave') {
          c.globalCompositeOperation = 'lighter';
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.strokeStyle = chestCfg.WAVE_FILL_COLOR;
          c.lineWidth = 12 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = chestCfg.WAVE_STROKE_COLOR;
          c.lineWidth = 4.2 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 1.4;
          c.stroke();
        } else if (g.kind === 'evolutionWave') {
          // 进化金色爆发冲击波（lighter 三层叠光）
          var evoCfg = cfg.EVOLUTION;
          c.globalCompositeOperation = 'lighter';
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.strokeStyle = evoCfg.WAVE_INNER_COLOR;
          c.lineWidth = 13 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = evoCfg.WAVE_OUTER_COLOR;
          c.lineWidth = 4.8 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 1.6;
          c.stroke();

          if (curR > 24) {
            c.beginPath();
            c.arc(sx, sy, curR * 0.74, 0, TWO_PI);
            c.strokeStyle = evoCfg.WAVE_OUTER_COLOR;
            c.lineWidth = 2.4 * (0.4 + 0.6 * invT);
            c.stroke();
          }
        } else if (g.kind === 'bossAuraBurst') {
          c.globalCompositeOperation = 'lighter';
          c.fillStyle = bossCfg.WAVE_FILL_COLOR;
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.fill();

          c.strokeStyle = bossCfg.WAVE_STROKE_COLOR;
          c.lineWidth = 6.0 * (0.4 + 0.6 * invT);
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.stroke();
        } else if (g.kind === 'reviveWave') {
          c.globalCompositeOperation = 'lighter';
          c.beginPath();
          c.arc(sx, sy, curR, 0, TWO_PI);
          c.strokeStyle = revCfg.WAVE_FILL_COLOR;
          c.lineWidth = 12 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = revCfg.WAVE_STROKE_COLOR;
          c.lineWidth = 4.5 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 1.4;
          c.stroke();
        } else {
          // 「哈气清波」同步提亮：脚底展开旋转金色大法阵 + 双层极亮白金细边冲击环
          c.globalCompositeOperation = 'lighter';
          var waveR = g.maxRadius * ease;

          // 1. 主角脚底旋转金色大法阵（快速展开并高速旋转后渐隐）
          var arrayExpand = t < 0.25 ? t / 0.25 : 1;
          var arrEase = 1 - (1 - arrayExpand) * (1 - arrayExpand);
          var arrR = ultCfg.ARRAY_MAX_RADIUS * (0.28 + 0.72 * arrEase);
          var arrRot = t * ultCfg.ARRAY_ROT_SPEED;

          c.save();
          c.translate(sx, sy);
          c.globalAlpha = invT * 0.96;
          c.beginPath();
          // 双层同心金环
          c.arc(0, 0, arrR, 0, TWO_PI);
          c.moveTo(arrR * 0.72, 0);
          c.arc(0, 0, arrR * 0.72, 0, TWO_PI);
          // 双交错旋转四角星芒（八芒星大法阵）
          for (var uPass = 0; uPass < 2; uPass++) {
            var uBaseA = uPass === 0 ? arrRot : -arrRot * 0.85 + Math.PI * 0.25;
            for (var up = 0; up < 8; up++) {
              var ua = uBaseA + (TWO_PI * up) / 8;
              var ur = (up & 1) === 0 ? arrR * 0.98 : arrR * 0.44;
              var ux = Math.cos(ua) * ur;
              var uy = Math.sin(ua) * ur;
              if (up === 0) c.moveTo(ux, uy);
              else c.lineTo(ux, uy);
            }
            c.closePath();
          }
          // 8 道外放射符文线
          for (var us = 0; us < 8; us++) {
            var usa = arrRot * 0.5 + (TWO_PI * us) / 8;
            var uc = Math.cos(usa);
            var usn = Math.sin(usa);
            c.moveTo(uc * arrR * 0.72, usn * arrR * 0.72);
            c.lineTo(uc * arrR * 1.12, usn * arrR * 1.12);
          }

          c.strokeStyle = ultCfg.ARRAY_GLOW_COLOR;
          c.lineWidth = 9.0 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = ultCfg.ARRAY_MID_COLOR;
          c.lineWidth = 3.0;
          c.stroke();

          c.strokeStyle = ultCfg.ARRAY_CORE_COLOR;
          c.lineWidth = 1.25;
          c.stroke();
          c.restore();

          // 2. 外层极亮白金细边冲击环（外金晕 -> 中亮金 -> 极亮纯白细边）
          c.globalAlpha = invT;
          c.beginPath();
          c.arc(sx, sy, waveR, 0, TWO_PI);
          c.strokeStyle = ultCfg.WAVE_GLOW_COLOR;
          c.lineWidth = ultCfg.WAVE_OUTER_WIDTH * 1.35 * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = ultCfg.WAVE_OUTER_COLOR;
          c.lineWidth = 5.2 * (0.45 + 0.55 * invT);
          c.stroke();

          c.strokeStyle = ultCfg.WAVE_WHITE_EDGE_COLOR;
          c.lineWidth = 2.0 * (0.5 + 0.5 * invT);
          c.stroke();

          // 3. 内层跟随白金细边冲击环
          if (waveR > 28) {
            c.beginPath();
            c.arc(sx, sy, waveR * 0.78, 0, TWO_PI);
            c.strokeStyle = ultCfg.WAVE_GLOW_COLOR;
            c.lineWidth = ultCfg.WAVE_INNER_WIDTH * 1.25 * (0.4 + 0.6 * invT);
            c.stroke();

            c.strokeStyle = ultCfg.WAVE_INNER_COLOR;
            c.lineWidth = 3.2 * (0.45 + 0.55 * invT);
            c.stroke();

            c.strokeStyle = ultCfg.WAVE_WHITE_EDGE_COLOR;
            c.lineWidth = 1.25;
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

    // 脚底常驻脉冲危险红圈（带金红双环与四向警示刻度，确保满级技能轰炸下 Boss 位置一眼锁定）
    var dangerPulse = 0.94 + Math.sin(e.animPhase * (bv.DANGER_RING_PULSE_FREQ || 6.2) * 0.25) * 0.08;
    var dangerRx = r * (bv.DANGER_RING_RADIUS_MULT || 1.38) * dangerPulse;
    var dangerRy = dangerRx * 0.50;
    var footY = sy + r * 0.68;

    c.fillStyle = bv.DANGER_RING_FILL || 'rgba(255, 36, 72, 0.16)';
    c.beginPath();
    c.ellipse(sx, footY, dangerRx, dangerRy, 0, 0, TWO_PI);
    c.fill();

    c.strokeStyle = bv.DANGER_RING_COLOR || 'rgba(255, 58, 88, 0.92)';
    c.lineWidth = isPhase2 ? 4.0 : 3.2;
    c.beginPath();
    c.ellipse(sx, footY, dangerRx, dangerRy, 0, 0, TWO_PI);
    c.stroke();

    c.strokeStyle = bv.DANGER_RING_GOLD || 'rgba(255, 224, 104, 0.84)';
    c.lineWidth = 1.8;
    c.beginPath();
    c.ellipse(sx, footY, dangerRx * 0.84, dangerRy * 0.84, 0, 0, TWO_PI);
    c.stroke();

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
    var goldRimColor = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : (bv.OUTLINE_GOLD_RIM || '#FFE270');
    var bodyFill = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : bv.FUR_MID;
    var darkFill = isFlash ? cfg.ENEMIES.HIT_FLASH_COLOR : bv.FUR_DARK;
    var tailDir = -e.facingSign;
    var tailWave = Math.sin(e.animPhase * 1.2) * 9;

    // 1. 飘逸巨型暗影长尾
    c.strokeStyle = outlineColor;
    c.lineWidth = 15;
    c.beginPath();
    c.moveTo(tailDir * (r * 0.55), r * 0.25);
    c.quadraticCurveTo(tailDir * (r * 1.25), r * 0.1 + tailWave, tailDir * (r * 1.15), -r * 0.55 + tailWave);
    c.stroke();

    c.strokeStyle = darkFill;
    c.lineWidth = 9;
    c.stroke();

    // 2. 威严尖耳（双锯齿暗影猫耳 + 亮红金双层高对比外描边）
    for (var side = -1; side <= 1; side += 2) {
      c.fillStyle = darkFill;
      c.beginPath();
      c.moveTo(side * (r * 0.82), -r * 0.28);
      c.lineTo(side * (r * 0.94), -r * 1.12);
      c.lineTo(side * (r * 0.50), -r * 0.82);
      c.lineTo(side * (r * 0.28), -r * 0.96);
      c.lineTo(side * (r * 0.22), -r * 0.58);
      c.closePath();
      c.strokeStyle = outlineColor;
      c.lineWidth = bv.OUTLINE_WIDTH + 2.6;
      c.stroke();
      c.fill();
      c.strokeStyle = goldRimColor;
      c.lineWidth = 1.6;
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

    // 3. 暗影猫王魁梧主体（常驻高对比度亮红外框 + 亮金细描边，绝不被背景与特效淹没）
    c.beginPath();
    c.ellipse(0, 0, r * 1.02, r * 0.92, 0, 0, TWO_PI);
    c.strokeStyle = outlineColor;
    c.lineWidth = bv.OUTLINE_WIDTH + 3.2;
    c.stroke();
    c.fillStyle = bodyFill;
    c.fill();
    c.strokeStyle = goldRimColor;
    c.lineWidth = 1.8;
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

    // Pass 4b：先绘普通 3 种离屏 6 帧预烘焙小怪，Boss 延迟到本层最后用实时骨骼绘制（压过小怪但绝不遮挡第 5 层主角）
    var rig = Game.CharacterRig;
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
      var bobY = hop * spec.bobAmp * 0.45;
      var sq = (hop - 0.5) * 2 * spec.squashAmp * 0.55;
      var scaleW = 1 - sq;
      var scaleH = 1 + sq;
      var drawX = sx;
      var drawY = sy - bobY;
      var isCrouchWindup = false;

      if (e.type === 'charger') {
        var isWindup = e.aiState === aiState.WINDUP;
        var isDash = e.aiState === aiState.DASH;

        if (isWindup) {
          isCrouchWindup = true;
          drawX += Math.sin(e.telegraphProgress * chargerCfg.WINDUP_SHAKE_FREQ) * chargerCfg.WINDUP_SHAKE_AMP;
          drawY = sy + 1.5;
          scaleW = 1.08 + e.telegraphProgress * 0.08;
          scaleH = 0.90 - e.telegraphProgress * 0.05;

          c.strokeStyle = spec.windupAuraColor;
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(drawX, drawY, r * (1.22 + Math.sin(e.telegraphProgress * 18) * 0.12), 0, TWO_PI);
          c.stroke();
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

          scaleW = chargerCfg.DASH_STRETCH_X * 0.92;
          scaleH = chargerCfg.DASH_SQUASH_Y * 1.08;
        }
      }

      if (rig) {
        rig.drawBakedMonster(
          c,
          e.type,
          drawX,
          drawY + r * 0.68,
          e.facingSign,
          e.animPhase,
          scaleW,
          scaleH,
          e.hitFlash > 0,
          isCrouchWindup
        );
      }

      // 被冰霜新星减速/冻伤的怪物：表面叠加通透冰晶外壳
      if (e.slowTimer > 0 || e.frostbiteTimer > 0) {
        drawFrozenCrystalShell(c, drawX, drawY, r, e.id, e.slowIsMax || e.frostbiteTimer > 0);
      }
      // 灼伤火光与感电跳动青紫电弧
      if (e.burnTimer > 0 || e.shockTimer > 0) {
        drawEnemyStatusVfx(c, drawX, drawY, r, e);
      }
    }

    if (bossToDraw) {
      var bsx = bossToDraw.x - viewLeft;
      var bsy = bossToDraw.y - viewTop;
      var br = bossToDraw.radius;
      var bossPad = cullPad + br + 32;
      if (bsx >= -bossPad && bsx <= w + bossPad && bsy >= -bossPad && bsy <= h + bossPad) {
        if (rig && rig.drawBoss) {
          rig.drawBoss(c, bossToDraw, bsx, bsy, state);
        } else {
          renderBossEntity(c, bossToDraw, bsx, bsy, state);
        }
        if (bossToDraw.slowTimer > 0 || bossToDraw.frostbiteTimer > 0) {
          drawFrozenCrystalShell(c, bsx, bsy, br * 0.96, bossToDraw.id, bossToDraw.slowIsMax || bossToDraw.frostbiteTimer > 0);
        }
        if (bossToDraw.burnTimer > 0 || bossToDraw.shockTimer > 0) {
          drawEnemyStatusVfx(c, bsx, bsy, br * 0.96, bossToDraw);
        }
      }
    }
  }

  // ---- 辅助：灼伤火晕与感电青紫跳动电弧（lighter 零 shadowBlur） ----
  function drawEnemyStatusVfx(c, cx, cy, r, e) {
    c.save();
    c.globalCompositeOperation = 'lighter';

    if (e.burnTimer > 0) {
      var flick = 0.72 + 0.28 * Math.sin(e.animPhase * 2.8 + e.id);
      c.strokeStyle = 'rgba(255, 132, 34, ' + (0.62 * flick).toFixed(2) + ')';
      c.lineWidth = r > 28 ? 3.4 : 2.2;
      c.beginPath();
      c.arc(cx, cy, r * (1.02 + 0.06 * flick), 0, TWO_PI);
      c.stroke();
    }

    if (e.shockTimer > 0) {
      var ph = e.shockArcPhase || 0;
      var arcR = r * 1.12;
      var a1 = ph * 0.65 + (e.id % 5);
      var a2 = a1 + 2.3;
      var x1 = cx + Math.cos(a1) * arcR;
      var y1 = cy + Math.sin(a1) * arcR;
      var x2 = cx + Math.cos(a2) * arcR;
      var y2 = cy + Math.sin(a2) * arcR;
      var mx = (x1 + x2) * 0.5 + Math.sin(ph * 1.9) * (r * 0.45);
      var my = (y1 + y2) * 0.5 + Math.cos(ph * 2.1) * (r * 0.45);

      c.lineCap = 'round';
      c.lineJoin = 'miter';
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(mx, my);
      c.lineTo(x2, y2);
      c.strokeStyle = 'rgba(156, 98, 255, 0.75)';
      c.lineWidth = r > 28 ? 5.2 : 3.4;
      c.stroke();

      c.strokeStyle = '#9BF6FF';
      c.lineWidth = r > 28 ? 2.0 : 1.4;
      c.stroke();
    }

    c.restore();
  }

  // ---- 辅助：被冰霜新星减速的怪物通透冰晶外壳 + 白色高光斜切面（无 shadowBlur） ----
  function drawFrozenCrystalShell(c, cx, cy, r, seedId, isMax) {
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var rot = (seedId % 7) * 0.42;
    var sides = 6;
    var outerR = r * (isMax ? 1.28 : 1.16);

    var isBossShell = r > 30;
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    if (isBossShell) {
      c.globalAlpha = 0.42;
    }

    // 1. 通透冰蓝多边形冰壳本体（Boss 体型仅保留极薄透壳与冰晶棱边，绝不遮挡面部与王冠）
    c.fillStyle = isMax ? frostCfg.maxFrozenBlockFill : frostCfg.frozenShellFill;
    c.strokeStyle = isMax ? frostCfg.maxFrozenBlockStroke : frostCfg.frozenShellStroke;
    c.lineWidth = isMax ? (isBossShell ? 2.4 : 1.9) : (isBossShell ? 2.0 : 1.4);
    c.lineJoin = 'miter';
    c.beginPath();
    for (var i = 0; i < sides; i++) {
      var ang = (TWO_PI * i) / sides;
      var rad = outerR * ((i & 1) === 0 ? (isMax ? 1.14 : 1.06) : (isMax ? 0.85 : 0.90));
      var px = Math.cos(ang) * rad;
      var py = Math.sin(ang) * rad;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    if (!isBossShell) {
      c.fill();
    }

    // 2. 白色高光斜切面（普通小怪展示完整冰块反光；Boss 跳过中心反光块，保本体辨识度）
    if (!isBossShell) {
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = frostCfg.maxFrozenBevelColor;
      c.beginPath();
      c.moveTo(-outerR * 0.62, -outerR * 0.42);
      c.lineTo(outerR * 0.24, -outerR * 0.88);
      c.lineTo(outerR * 0.44, -outerR * 0.46);
      c.lineTo(-outerR * 0.36, outerR * 0.08);
      c.closePath();
      c.fill();

      if (isMax) {
        c.beginPath();
        c.moveTo(-outerR * 0.22, outerR * 0.26);
        c.lineTo(outerR * 0.56, -outerR * 0.16);
        c.lineTo(outerR * 0.64, outerR * 0.08);
        c.lineTo(-outerR * 0.08, outerR * 0.50);
        c.closePath();
        c.fill();
      }
    }

    // 3. 锋利亮白冰壳外沿 + 内部折射棱线
    c.globalCompositeOperation = 'source-over';
    c.beginPath();
    for (var j = 0; j < sides; j++) {
      var ang2 = (TWO_PI * j) / sides;
      var rad2 = outerR * ((j & 1) === 0 ? (isMax ? 1.14 : 1.06) : (isMax ? 0.85 : 0.90));
      var px2 = Math.cos(ang2) * rad2;
      var py2 = Math.sin(ang2) * rad2;
      if (j === 0) c.moveTo(px2, py2);
      else c.lineTo(px2, py2);
    }
    c.closePath();
    c.stroke();

    if (!isBossShell) {
      c.strokeStyle = frostCfg.frozenShellHighlight;
      c.lineWidth = isMax ? 1.45 : 1.1;
      c.beginPath();
      c.moveTo(-outerR * 0.44, -outerR * 0.54);
      c.lineTo(0, -outerR * 0.14);
      c.lineTo(outerR * 0.48, -outerR * 0.40);
      c.moveTo(0, -outerR * 0.14);
      c.lineTo(-outerR * 0.16, outerR * 0.58);
      if (isMax) {
        c.moveTo(0, -outerR * 0.14);
        c.lineTo(outerR * 0.42, outerR * 0.36);
      }
      c.stroke();
    }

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

    // 5a. 脚底 4 阶旋转法阵 + 动态接地阴影（随跳跃高度动态缩放，把角色牢牢“踩”在地面上）
    var useRig = !!(Game.CharacterRig && Game.CharacterRig.drawHero);
    var maxHop = useRig ? sa.WALK_HOP_Y : v.WALK_BOB_Y;
    var hopY = walkBounce * maxHop * blend;
    var hopRatio = maxHop > 0.001 ? hopY / maxHop : 0;
    var shadowScale = 1 - hopRatio * (useRig ? sa.SHADOW_HOP_SHRINK : 0.14);
    var shadowRx = useRig ? stageSpec.renderHeight * sa.SHADOW_RX_RATIO : v.SHADOW_RADIUS_X;
    var shadowRy = useRig ? stageSpec.renderHeight * sa.SHADOW_RY_RATIO : v.SHADOW_RADIUS_Y;

    c.save();
    c.translate(screenX - hurtShakeX, footY);
    renderFootMagicCircle(c, stageIdx, p.idleTime, isHurtFlash);

    // 柔和双层动态接地阴影（外层柔和扩散影 + 内层紧贴脚底核心影）
    c.globalAlpha = 1 - hopRatio * 0.22;
    c.fillStyle = useRig ? sa.SHADOW_OUTER_COLOR : v.SHADOW_COLOR;
    c.beginPath();
    c.ellipse(0, 1.5, shadowRx * shadowScale * 1.18, shadowRy * shadowScale * 1.18, 0, 0, TWO_PI);
    c.fill();

    if (useRig) {
      c.fillStyle = sa.SHADOW_CORE_COLOR;
      c.beginPath();
      c.ellipse(0, 1.0, shadowRx * shadowScale * 0.78, shadowRy * shadowScale * 0.78, 0, 0, TWO_PI);
      c.fill();
    }
    c.restore();

    // 5b. 统一赛璐璐矢量骨骼 4 阶橘猫实时绘制（脚底中心对齐锚点，变身绝不跳动，受击半径锁死 Lv.1）
    if (useRig) {
      var drawH = stageSpec.renderHeight;
      var drawW = drawH * 0.82;
      var viewLeft = state.camera.x - cfg.CANVAS.DESIGN_WIDTH * 0.5;
      var viewTop = state.camera.y - cfg.CANVAS.DESIGN_HEIGHT * 0.5;
      var rigAnim = heroRigAnim;
      rigAnim.walkPhase = p.walkPhase;
      rigAnim.idleTime = p.idleTime;
      rigAnim.moveBlend = blend;
      rigAnim.facingSign = p.facingSign;
      rigAnim.isHurtFlash = isHurtFlash;

      // 背景底色与橘猫之间的淡暖色环境融合光圈（自然融入暗色战场）
      if (warmCatAuraGradient) {
        var auraR = drawH * sa.WARM_AURA_RADIUS_RATIO;
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.translate(screenX, footY - hopY - drawH * 0.46);
        c.scale(auraR * 1.08, auraR * 0.96);
        c.fillStyle = warmCatAuraGradient;
        c.beginPath();
        c.arc(0, 0, 1, 0, TWO_PI);
        c.fill();
        c.restore();
      }

      // Lv.10 霸王猫与 Lv.15 圣尊橘神移动时的 2~3 层低透明度金色运动残影（低帧降质模式自动关闭）
      var disableTrails = !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.DISABLE_TRAILS);
      if (!disableTrails && stageIdx >= sa.TRAIL_MIN_STAGE_INDEX && p.trails && p.trails.length > 0) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        var trailAlphas = sa.TRAIL_ALPHAS;
        for (var ti = p.trails.length - 1; ti >= 0; ti--) {
          var tr = p.trails[ti];
          if (!tr.active || tr.alpha <= 0.01) {
            continue;
          }
          var tsx = tr.x - viewLeft;
          var tsy = tr.y - viewTop + sa.FOOT_ANCHOR_OFFSET_Y - tr.hopY;
          var slotMult = trailAlphas[ti] !== undefined ? trailAlphas[ti] : 0.08;
          var tAlpha = tr.alpha * slotMult;
          if (tAlpha <= 0.008) {
            continue;
          }
          c.save();
          c.globalAlpha = tAlpha;
          c.translate(tsx, tsy);
          c.transform(1, 0, -(tr.leanSkew || 0), 1, 0, 0);
          c.scale(tr.facingSign < 0 ? -1 : 1, 1);
          c.fillStyle = sa.TRAIL_TINT_COLOR;
          c.beginPath();
          c.ellipse(0, -drawH * 0.48, drawW * 0.42, drawH * 0.44, 0, 0, TWO_PI);
          c.fill();
          Game.CharacterRig.drawHero(c, stageIdx, rigAnim);
          c.restore();
        }
        c.restore();
      }

      // 弹性跑动步态 + 起跳微拉伸 / 落地微压扁（Squash & Stretch）+ 水平前倾错切（skew）+ 0.25s 弹性回弹
      var tilt = walkSin * sa.MAX_TILT_RAD * 0.65 * blend;
      var breathe = Math.sin(p.idleTime * sa.BREATHE_FREQ) * sa.BREATHE_AMP * 0.6 * (1 - blend);
      var squash = (walkBounce - 0.42) * 1.45 * sa.SQUASH_AMP * blend;
      var actionPopScale = 1;
      if (p.actionPopTimer > 0 && p.actionPopDuration > 0) {
        var popProgress = 1 - p.actionPopTimer / p.actionPopDuration;
        if (popProgress < 0) popProgress = 0;
        if (popProgress > 1) popProgress = 1;
        actionPopScale = 1 + Math.sin(popProgress * Math.PI * 2.5) * Math.exp(-popProgress * 3.8) * sa.ACTION_POP_AMP;
      }
      var sxScale = (1 - squash - breathe * 0.45) * actionPopScale * (p.facingSign < 0 ? -1 : 1);
      var syScale = (1 + squash + breathe) * actionPopScale;

      c.save();
      if (isInvuln && !isHurtFlash) {
        var blinkSprite = Math.sin(p.invulnTimer * pCfg.INVULN_BLINK_FREQ) > 0;
        c.globalAlpha = blinkSprite ? 1 : pCfg.INVULN_MIN_ALPHA;
      } else if (isHurtFlash) {
        c.globalAlpha = 0.88;
      }

      // 锚点锁死在脚底中心 (screenX, footY - hopY)；负号 skew 使向右跑时头顶向右前倾、脚底钉牢
      c.translate(screenX, footY - hopY);
      c.transform(1, 0, -(p.leanSkew || 0), 1, 0, 0);
      c.rotate(tilt);
      c.scale(sxScale, syScale);
      Game.CharacterRig.drawHero(c, stageIdx, rigAnim);

      // 受击瞬间叠加简洁红色警示光晕
      if (isHurtFlash) {
        c.fillStyle = pCfg.HIT_TINT_COLOR;
        c.beginPath();
        c.ellipse(0, -drawH * 0.48, drawW * 0.44, drawH * 0.46, 0, 0, TWO_PI);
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

  // ---- 辅助：绘制径向朝外仙侠光剑阵（剑柄向内、剑尖径向朝外：local -Y 旋转角 = angle + Math.PI / 2；lighter 叠光彗星尾） ----
  function drawCometArcRibbon(c, cx, cy, rOuter, rInnerBase, headAngle, arcSpan, segs, fillStyle) {
    // 绘制沿公转反方向由宽到尖收束的彗星弧形流光带（零内存分配）
    c.fillStyle = fillStyle;
    c.beginPath();
    for (var i = 0; i <= segs; i++) {
      var u = i / segs; // 0 = 剑尖前沿, 1 = 尖尾末端
      var a = headAngle - arcSpan * u;
      var outerR = rOuter - (rOuter - rInnerBase) * 0.18 * u * u;
      var px = cx + Math.cos(a) * outerR;
      var py = cy + Math.sin(a) * outerR;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    for (var j = segs - 1; j >= 0; j--) {
      var u2 = j / segs;
      var a2 = headAngle - arcSpan * u2;
      var widthFrac = (1 - u2) * (1 - u2 * 0.45);
      var outerR2 = rOuter - (rOuter - rInnerBase) * 0.18 * u2 * u2;
      var innerR2 = outerR2 - (rOuter - rInnerBase) * widthFrac;
      c.lineTo(cx + Math.cos(a2) * innerR2, cy + Math.sin(a2) * innerR2);
    }
    c.closePath();
    c.fill();
  }

  function renderOrbitSwordsHalf(c, state, isBackHalf) {
    if (!Game.Combat) {
      return;
    }
    var swordCount = Game.Combat.getActiveOrbitSwordCount();
    if (swordCount <= 0) {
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
    var swordCfg = cfg.WEAPONS.orbitSword;
    var swords = Game.Combat.getOrbitSwords();

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'miter';

    for (var s = 0; s < swordCount; s++) {
      var sw = swords[s];
      var sinA = Math.sin(sw.angle);
      var swordIsBack = sinA < 0;
      if (swordIsBack !== isBackHalf) {
        continue;
      }

      var sx = sw.x - viewLeft;
      var sy = sw.y - viewTop;
      var sc = sw.scale || swordCfg.visualScaleBase;
      var isMax = !!sw.isMax;
      var halfLen = sw.length * 0.5;
      var trailArc = isMax ? swordCfg.maxTrailArcRad : swordCfg.trailArcRad;
      var trailSegs = isMax ? swordCfg.maxTrailSegments : swordCfg.trailSegments;
      var trailW = swordCfg.trailWidthBase * (sc / swordCfg.visualScaleBase) * (isMax ? swordCfg.maxTrailWidthMult : 1);

      // 1. 沿剑刃外缘逆公转方向拖出由亮到暗渐隐的尖尾彗星流光带（lighter 三层叠光）
      var tipOrbitR = sw.orbitRadius + halfLen * 0.92;
      c.save();
      c.globalCompositeOperation = 'lighter';
      drawCometArcRibbon(
        c, pScreenX, pScreenY,
        tipOrbitR + trailW * 0.16,
        tipOrbitR - trailW * 1.45,
        sw.angle,
        trailArc,
        trailSegs,
        isMax ? swordCfg.maxTrailGlowColor : swordCfg.trailGlowColor
      );
      drawCometArcRibbon(
        c, pScreenX, pScreenY,
        tipOrbitR,
        tipOrbitR - trailW * 0.85,
        sw.angle,
        trailArc * 0.78,
        trailSegs,
        isMax ? swordCfg.maxTrailMidColor : swordCfg.trailMidColor
      );
      drawCometArcRibbon(
        c, pScreenX, pScreenY,
        tipOrbitR,
        tipOrbitR - trailW * 0.34,
        sw.angle,
        trailArc * 0.46,
        Math.max(6, trailSegs - 4),
        isMax ? swordCfg.maxTrailCoreColor : swordCfg.trailCoreColor
      );
      c.restore();

      // 2. 修长锐利仙侠光剑：局部坐标系剑尖朝 -Y、剑柄朝 +Y，旋转角严格等于 sw.angle + Math.PI / 2
      //    确保 4 个象限中剑柄永远指向主角中心、剑尖永远径向朝外：
      //    rotate(angle + PI/2) 将局部 (0, -1) 映射至 (cos(angle), sin(angle))
      var bladeTipY = -halfLen * 1.12;
      var bladeMidY = -halfLen * 0.16;
      var guardY = halfLen * 0.56;
      var hiltEndY = halfLen * 0.96;
      var bladeHalfW = 3.2 * sc;
      var baseHalfW = 2.0 * sc;
      var guardHalfW = 5.4 * sc;

      var glowCol = isMax ? swordCfg.maxBladeGlowColor : swordCfg.bladeGlowColor;
      var bladeFill = isMax ? swordCfg.maxBladeColor : swordCfg.bladeColor;
      var bladeEdge = isMax ? swordCfg.maxBladeEdgeColor : swordCfg.bladeEdgeColor;
      var bladeCore = isMax ? swordCfg.maxBladeCoreColor : swordCfg.bladeCoreColor;
      var hiltCol = isMax ? swordCfg.maxHiltColor : swordCfg.hiltColor;

      c.save();
      c.translate(sx, sy);
      c.rotate(sw.angle + Math.PI * 0.5);

      // 2a. 外层宽光晕（lighter 叠光）
      c.globalCompositeOperation = 'lighter';
      c.beginPath();
      c.moveTo(0, bladeTipY);
      c.lineTo(bladeHalfW, bladeMidY);
      c.lineTo(baseHalfW, guardY);
      c.lineTo(-baseHalfW, guardY);
      c.lineTo(-bladeHalfW, bladeMidY);
      c.closePath();

      c.strokeStyle = glowCol;
      c.lineWidth = isMax ? 8.8 : 6.4;
      c.stroke();

      // 2b. 中层高饱和剑身与锋利亮边
      c.fillStyle = bladeFill;
      c.strokeStyle = bladeEdge;
      c.lineWidth = isMax ? 2.0 : 1.6;
      c.fill();
      c.stroke();

      // 2c. 内层纯白细芯（修长针形白热剑脊）
      c.fillStyle = bladeCore;
      c.beginPath();
      c.moveTo(0, bladeTipY * 0.94);
      c.lineTo(bladeHalfW * 0.42, bladeMidY);
      c.lineTo(baseHalfW * 0.38, guardY * 0.92);
      c.lineTo(-baseHalfW * 0.38, guardY * 0.92);
      c.lineTo(-bladeHalfW * 0.42, bladeMidY);
      c.closePath();
      c.fill();

      // 2d. 仙侠飞翼剑格与剑柄（指向圆心内侧）
      c.globalCompositeOperation = 'source-over';
      c.strokeStyle = hiltCol;
      c.lineWidth = isMax ? 2.8 : 2.3;
      c.beginPath();
      c.moveTo(-guardHalfW, guardY - 2.2 * sc);
      c.lineTo(0, guardY + 1.4 * sc);
      c.lineTo(guardHalfW, guardY - 2.2 * sc);
      c.moveTo(0, guardY + 0.6 * sc);
      c.lineTo(0, hiltEndY);
      c.stroke();

      // 剑格中心高亮宝石菱晶
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = '#FFFFFF';
      var gemR = isMax ? 3.8 : 2.6;
      c.beginPath();
      c.moveTo(0, guardY - gemR);
      c.lineTo(gemR * 0.85, guardY);
      c.lineTo(0, guardY + gemR);
      c.lineTo(-gemR * 0.85, guardY);
      c.closePath();
      c.fill();

      c.restore();
    }
    c.restore();
  }

  // ---- 辅助：屏外奇遇宝箱边缘金色指向箭头 ----
  function renderOffscreenChestArrows(c, state) {
    if (!Game.Combat || !Game.Combat.getChestPool) {
      return;
    }
    var cPool = Game.Combat.getChestPool();
    if (!cPool || cPool.activeCount === 0) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var ea = cfg.CHEST.EDGE_ARROW;
    var cxCenter = w * 0.5;
    var cyCenter = h * 0.5;
    var minX = ea.MARGIN_X;
    var maxX = w - ea.MARGIN_X;
    var minY = ea.MARGIN_TOP;
    var maxY = h - ea.MARGIN_BOTTOM;

    var items = cPool.items;
    var count = cPool.activeCount;

    c.save();
    for (var i = 0; i < count; i++) {
      var ch = items[i];
      var sx = ch.x - viewLeft;
      var sy = ch.y - viewTop;
      // 宝箱在视野内时无需箭头
      if (sx >= 14 && sx <= w - 14 && sy >= 14 && sy <= h - 14) {
        continue;
      }

      var dx = sx - cxCenter;
      var dy = sy - cyCenter;
      var ang = Math.atan2(dy, dx);
      var cosA = Math.cos(ang);
      var sinA = Math.sin(ang);

      // 射线与安全内框求交
      var tX = cosA > 0.0001 ? (maxX - cxCenter) / cosA : (cosA < -0.0001 ? (minX - cxCenter) / cosA : 1e9);
      var tY = sinA > 0.0001 ? (maxY - cyCenter) / sinA : (sinA < -0.0001 ? (minY - cyCenter) / sinA : 1e9);
      var tHit = tX < tY ? tX : tY;
      var ax = cxCenter + cosA * tHit;
      var ay = cyCenter + sinA * tHit;
      if (ax < minX) ax = minX;
      if (ax > maxX) ax = maxX;
      if (ay < minY) ay = minY;
      if (ay > maxY) ay = maxY;

      var pulse = 1 + Math.sin(ch.bobPhase * 1.6) * 0.10;
      var r = ea.RADIUS * pulse;

      // 外圈金色圆形指示徽章
      c.fillStyle = ea.BG_COLOR;
      c.strokeStyle = ea.BORDER_COLOR;
      c.lineWidth = 2.2;
      c.beginPath();
      c.arc(ax, ay, r, 0, TWO_PI);
      c.fill();
      c.stroke();

      // 徽章内迷你金宝箱图标
      c.fillStyle = '#F5AD2F';
      c.fillRect(ax - 5.5, ay - 3.5, 11, 7.5);
      c.fillStyle = '#FFE98A';
      c.fillRect(ax - 5.5, ay - 0.5, 11, 2);
      c.fillStyle = '#5EF2FF';
      c.fillRect(ax - 1.4, ay - 1.2, 2.8, 3.2);

      // 指向宝箱方向的金色外尖角箭头
      var tipDist = r + ea.ARROW_SIZE;
      var baseDist = r + 1.5;
      var sideSpan = ea.ARROW_SIZE * 0.62;
      var perpX = -sinA;
      var perpY = cosA;

      c.fillStyle = ea.ARROW_COLOR;
      c.strokeStyle = '#4D2207';
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(ax + cosA * tipDist, ay + sinA * tipDist);
      c.lineTo(ax + cosA * baseDist + perpX * sideSpan, ay + sinA * baseDist + perpY * sideSpan);
      c.lineTo(ax + cosA * baseDist - perpX * sideSpan, ay + sinA * baseDist - perpY * sideSpan);
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.restore();
  }

  // ---- 辅助：大招「哈气清波」龟派气功式可控扫射激光（绘于第 4.5 层：压过怪物但绝不遮挡第 5 层橘猫主角） ----
  function renderUltimateLaserBeam(c, state) {
    var ult = state.ultimate;
    if (!ult || ult.phase === 'idle') {
      return;
    }

    var cfg = Game.CONFIG;
    var ultCfg = cfg.ULTIMATE;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var p = state.player;

    var cosA = Math.cos(ult.angle);
    var sinA = Math.sin(ult.angle);
    var ox = p.x - viewLeft + cosA * ultCfg.BEAM_ORIGIN_FORWARD;
    var oy = p.y - viewTop + ultCfg.BEAM_ORIGIN_OFFSET_Y + sinA * ultCfg.BEAM_ORIGIN_FORWARD;
    var starImg = getVfxImg('starlightCore');

    c.save();
    c.globalCompositeOperation = 'lighter';

    if (ult.phase === 'charge') {
      // 0.12s 聚光星芒（vfx_starlight_core.png）旋转收缩蓄力
      var ct = ult.duration > 0 ? Math.min(1, ult.timer / ult.duration) : 1;
      var easeIn = ct * ct;
      var starSize = ultCfg.STARLIGHT_CHARGE_SIZE * (1.18 - 0.64 * easeIn);
      var spin = ct * 5.2;

      // 收缩聚光外环
      c.strokeStyle = ultCfg.MUZZLE_RING_COLOR;
      c.lineWidth = 3.2 * (1 - ct * 0.4);
      c.globalAlpha = 0.85;
      c.beginPath();
      c.arc(ox, oy, Math.max(12, (1 - ct) * 76 + 14), 0, TWO_PI);
      c.stroke();

      c.translate(ox, oy);
      c.rotate(spin);
      c.globalAlpha = 0.96;
      if (starImg) {
        c.drawImage(starImg, -starSize * 0.5, -starSize * 0.5, starSize, starSize);
      } else {
        c.fillStyle = '#FFFFFF';
        c.beginPath();
        c.arc(0, 0, starSize * 0.28, 0, TWO_PI);
        c.fill();
      }
      c.restore();
      return;
    }

    // ---- 'beam' 阶段：2.0s 贯穿全屏高能光束 + 高速扫射扇形发光残影幕 + 弯曲滞后贝塞尔曲线 ----
    var bt = ult.duration > 0 ? Math.min(1, ult.timer / ult.duration) : 1;
    var remainFade = bt > 0.88 ? Math.max(0, (1 - bt) / 0.12) : 1;
    var launchBoost = bt < 0.08 ? 0.55 + (bt / 0.08) * 0.45 : 1;
    var pulse = 1 + Math.sin(ult.timer * 46) * 0.09;
    var beamLen = ultCfg.BEAM_LENGTH;

    // 1. 高速扫射扇形残影幕（基于最近 8~10 帧角度轨迹，甩动摇杆越快扇面越宽，由亮渐隐）
    var histCount = ult.historyCount || 0;
    if (histCount >= 2) {
      var hist = ult.historyAngles;
      for (var hi = histCount - 1; hi >= 1; hi--) {
        var aNew = hist[hi - 1];
        var aOld = hist[hi];
        var dAng = aNew - aOld;
        while (dAng > Math.PI) dAng -= TWO_PI;
        while (dAng < -Math.PI) dAng += TWO_PI;
        if (Math.abs(dAng) < 0.003) {
          continue;
        }
        var frac = 1 - (hi - 1) / histCount; // 越靠近最新帧越亮
        var sliceAlpha = (0.18 + 0.82 * frac * frac) * remainFade;
        var sliceLen = beamLen * (0.76 + 0.24 * frac);

        // 外层青金宽扇幕
        c.globalAlpha = sliceAlpha * 0.85;
        c.fillStyle = ultCfg.FAN_GLOW_COLOR;
        c.beginPath();
        c.moveTo(ox, oy);
        c.lineTo(ox + Math.cos(aOld) * sliceLen, oy + Math.sin(aOld) * sliceLen);
        c.lineTo(ox + Math.cos(aNew) * sliceLen, oy + Math.sin(aNew) * sliceLen);
        c.closePath();
        c.fill();

        // 近端炽金高亮内扇幕
        if (hi <= 5) {
          c.globalAlpha = sliceAlpha * 0.92;
          c.fillStyle = ultCfg.FAN_MID_COLOR;
          c.beginPath();
          c.moveTo(ox, oy);
          c.lineTo(ox + Math.cos(aOld) * (sliceLen * 0.82), oy + Math.sin(aOld) * (sliceLen * 0.82));
          c.lineTo(ox + Math.cos(aNew) * (sliceLen * 0.82), oy + Math.sin(aNew) * (sliceLen * 0.82));
          c.closePath();
          c.fill();
        }
      }
    }

    // 2. 微弱弯曲滞后（高速旋转时中远端产生反向角速度弧度弯曲，消除死板直棍感）
    var bendAng = -(ult.angularVel || 0) * ultCfg.BEND_LAG_FACTOR;
    if (bendAng > ultCfg.BEND_MAX_RAD) bendAng = ultCfg.BEND_MAX_RAD;
    if (bendAng < -ultCfg.BEND_MAX_RAD) bendAng = -ultCfg.BEND_MAX_RAD;

    var ctrlX = ox + cosA * (beamLen * 0.46);
    var ctrlY = oy + sinA * (beamLen * 0.46);
    var endAng = ult.angle + bendAng;
    var endX = ox + Math.cos(endAng) * beamLen;
    var endY = oy + Math.sin(endAng) * beamLen;

    // 3. 三层 lighter 叠光巨型能量光束：青金外辉光 -> 炽金主光束 -> 纯白高亮核
    var skipOuterGlowLaser = !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.SKIP_OUTER_GLOW_PASS);
    c.lineCap = 'round';
    c.globalAlpha = remainFade;
    c.beginPath();
    c.moveTo(ox, oy);
    c.quadraticCurveTo(ctrlX, ctrlY, endX, endY);

    if (!skipOuterGlowLaser) {
      c.strokeStyle = ultCfg.BEAM_OUTER_COLOR;
      c.lineWidth = ultCfg.BEAM_OUTER_WIDTH * pulse * launchBoost * (0.35 + 0.65 * remainFade);
      c.stroke();
    }

    c.strokeStyle = ultCfg.BEAM_MID_COLOR;
    c.lineWidth = ultCfg.BEAM_MID_WIDTH * pulse * launchBoost * (0.35 + 0.65 * remainFade);
    c.stroke();

    c.strokeStyle = ultCfg.BEAM_CORE_COLOR;
    c.lineWidth = ultCfg.BEAM_CORE_WIDTH * (0.94 + 0.12 * pulse) * launchBoost * (0.3 + 0.7 * remainFade);
    c.stroke();

    // 4. 发射口根部能量爆发环（2 道垂直光束轴的脉动椭圆冲击环）+ 旋转聚光星芒（vfx_starlight_core）
    c.save();
    c.translate(ox, oy);
    c.rotate(ult.angle);
    for (var rk = 0; rk < 2; rk++) {
      var rPhase = (ult.timer * 7.5 + rk * 0.5) % 1;
      var rOffX = 8 + rPhase * 42;
      var rRadY = (24 + rPhase * 34) * launchBoost;
      var rRadX = 8 + rPhase * 6;
      c.globalAlpha = (1 - rPhase) * 0.86 * remainFade;
      c.strokeStyle = rk === 0 ? ultCfg.BEAM_CORE_COLOR : ultCfg.MUZZLE_RING_COLOR;
      c.lineWidth = 3.2 * (1 - rPhase) + 1.0;
      c.beginPath();
      c.ellipse(rOffX, 0, rRadX, rRadY, 0, 0, TWO_PI);
      c.stroke();
    }
    c.restore();

    if (starImg) {
      var muzzleSize = ultCfg.STARLIGHT_BEAM_SIZE * pulse * launchBoost;
      c.save();
      c.globalAlpha = 0.94 * remainFade;
      c.translate(ox, oy);
      c.rotate(ult.timer * 7.2);
      c.drawImage(starImg, -muzzleSize * 0.5, -muzzleSize * 0.5, muzzleSize, muzzleSize);
      c.restore();
    }

    c.restore();
  }

  // ---- 辅助：第 6 层垂直天雷劈落渲染（Lv.3~5 连锁闪电质变，lighter 三层宽紫/亮青/纯白雷柱） ----
  function renderThunderStrikes(c, state) {
    if (!Game.Combat || !Game.Combat.getThunderStrikePool) {
      return;
    }
    var tsPool = Game.Combat.getThunderStrikePool();
    if (!tsPool || tsPool.activeCount === 0) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var lightCfg = cfg.WEAPONS.chainLightning;
    var skipOuterGlow = !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.SKIP_OUTER_GLOW_PASS);
    var items = tsPool.items;
    var count = tsPool.activeCount;

    c.save();
    c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round';
    c.lineJoin = 'miter';

    for (var i = 0; i < count; i++) {
      var ts = items[i];
      if (ts.delay > 0 || !ts.impacted) {
        continue;
      }
      var t = ts.duration > 0 ? ts.timer / ts.duration : 1;
      var alpha = 1 - t;
      if (alpha <= 0.01) {
        continue;
      }
      var sx = ts.x - viewLeft;
      var sy = ts.y - viewTop;
      if (sx < -80 || sx > w + 80 || sy < -80 || sy > h + 160) {
        continue;
      }

      var topY = -24;
      var segs = 10;
      var dyTotal = sy - topY;
      var widthScale = 0.45 + 0.55 * alpha;

      c.globalAlpha = alpha;
      c.beginPath();
      c.moveTo(sx + Math.sin(ts.seed) * 14, topY);
      for (var sg = 1; sg < segs; sg++) {
        var frac = sg / segs;
        var jitterX = Math.sin(ts.seed + sg * 13.7) * 20 * (1 - frac * 0.35);
        c.lineTo(sx + jitterX, topY + dyTotal * frac);
      }
      c.lineTo(sx, sy);

      // 1. 宽紫电弧外辉光 -> 2. 亮青主弧 -> 3. 纯白炽芯
      if (!skipOuterGlow) {
        c.strokeStyle = lightCfg.skyStrikeGlowColor;
        c.lineWidth = lightCfg.skyStrikeGlowWidth * widthScale;
        c.stroke();
      }

      c.strokeStyle = lightCfg.skyStrikeOuterColor;
      c.lineWidth = lightCfg.skyStrikeOuterWidth * widthScale;
      c.stroke();

      c.strokeStyle = lightCfg.skyStrikeCoreColor;
      c.lineWidth = lightCfg.skyStrikeCoreWidth * widthScale;
      c.stroke();

      // 雷柱中段分叉副电丝
      if (!skipOuterGlow) {
        c.beginPath();
        for (var fk = 0; fk < 2; fk++) {
          var side = fk === 0 ? -1 : 1;
          var fFrac = 0.42 + fk * 0.24;
          var fy0 = topY + dyTotal * fFrac;
          var fx0 = sx + Math.sin(ts.seed + (fk + 4) * 13.7) * 14;
          var fx1 = fx0 + side * (26 + fk * 12);
          var fy1 = fy0 + 34;
          var fx2 = fx1 + side * 22;
          var fy2 = fy1 + 38;
          c.moveTo(fx0, fy0);
          c.lineTo(fx1, fy1);
          c.lineTo(fx2, fy2);
        }
        c.strokeStyle = lightCfg.skyStrikeGlowColor;
        c.lineWidth = 7.5 * widthScale;
        c.stroke();
        c.strokeStyle = lightCfg.skyStrikeOuterColor;
        c.lineWidth = 2.6 * widthScale;
        c.stroke();
        c.strokeStyle = lightCfg.skyStrikeCoreColor;
        c.lineWidth = 1.1;
        c.stroke();
      }

      // 落地瞬闪爆发星芒
      if (t < 0.45) {
        var flashA = 1 - t / 0.45;
        var fRad = ts.zoneRadius * (0.42 + 0.38 * (1 - flashA));
        c.globalAlpha = flashA * 0.85;
        if (!skipOuterGlow) {
          c.fillStyle = lightCfg.skyStrikeGlowColor;
          c.beginPath();
          c.arc(sx, sy, fRad, 0, TWO_PI);
          c.fill();
        }

        c.fillStyle = '#FFFFFF';
        c.beginPath();
        c.arc(sx, sy, fRad * 0.42, 0, TWO_PI);
        c.fill();
      }
    }
    c.restore();
  }

  // ---- 辅助：第 6 层高空天降熔岩陨石渲染（Lv.3~5 火球质变，vfx_meteor.png + 斜向长火尾 + 落点预警） ----
  function renderSkyMeteors(c, state) {
    if (!Game.Combat || !Game.Combat.getMeteorPool) {
      return;
    }
    var mPool = Game.Combat.getMeteorPool();
    if (!mPool || mPool.activeCount === 0) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var fireCfg = cfg.WEAPONS.fireball;
    var meteorImg = getVfxImg('meteor');
    var items = mPool.items;
    var count = mPool.activeCount;

    c.save();
    for (var i = 0; i < count; i++) {
      var m = items[i];
      if (m.delay > 0) {
        continue;
      }
      var t = m.duration > 0 ? Math.min(1, m.timer / m.duration) : 1;
      var sx = m.x - viewLeft;
      var sy = m.y - viewTop;
      var tsx = m.targetX - viewLeft;
      var tsy = m.targetY - viewTop;

      // 1. 地面落点收缩阴影与炙热预警环
      c.save();
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 0.25 + 0.45 * t;
      c.fillStyle = 'rgba(18, 6, 4, 0.58)';
      var shR = m.explosionRadius * (0.28 + 0.48 * t);
      c.beginPath();
      c.ellipse(tsx, tsy, shR, shR * 0.68, 0, 0, TWO_PI);
      c.fill();

      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = fireCfg.maxBlastMidColor;
      c.lineWidth = 2.4;
      c.beginPath();
      c.ellipse(tsx, tsy, m.explosionRadius * (1.05 - 0.30 * t), m.explosionRadius * 0.72 * (1.05 - 0.30 * t), 0, 0, TWO_PI);
      c.stroke();
      c.restore();

      // 2. 斜向柔光流焰尾迹（曲线收束自然衔接 vfx_meteor.png 手绘火焰，消除硬三角边缘）
      var vx = m.targetX - m.startX;
      var vy = m.targetY - m.startY;
      var vLen = Math.hypot(vx, vy) || 1;
      var backX = -vx / vLen;
      var backY = -vy / vLen;
      var sideX = -backY;
      var sideY = backX;
      var sz = m.size * (0.82 + 0.28 * t);

      c.save();
      c.globalCompositeOperation = 'lighter';
      var tailLen = sz * 2.05;
      var halfW = sz * 0.34;
      c.globalAlpha = 0.42;
      c.fillStyle = fireCfg.maxTailGlowColor;
      c.beginPath();
      c.moveTo(sx - backX * (sz * 0.14), sy - backY * (sz * 0.14));
      c.quadraticCurveTo(sx + sideX * halfW + backX * (sz * 0.32), sy + sideY * halfW + backY * (sz * 0.32), sx + backX * tailLen, sy + backY * tailLen);
      c.quadraticCurveTo(sx - sideX * halfW + backX * (sz * 0.32), sy - sideY * halfW + backY * (sz * 0.32), sx - backX * (sz * 0.14), sy - backY * (sz * 0.14));
      c.closePath();
      c.fill();

      c.globalAlpha = 0.32;
      c.fillStyle = fireCfg.maxTailMidColor;
      c.beginPath();
      c.moveTo(sx, sy);
      c.quadraticCurveTo(sx + sideX * (halfW * 0.52) + backX * (sz * 0.22), sy + sideY * (halfW * 0.52) + backY * (sz * 0.22), sx + backX * (tailLen * 0.72), sy + backY * (tailLen * 0.72));
      c.quadraticCurveTo(sx - sideX * (halfW * 0.52) + backX * (sz * 0.22), sy - sideY * (halfW * 0.52) + backY * (sz * 0.22), sx, sy);
      c.closePath();
      c.fill();
      c.restore();

      // 3. 熔岩陨石本体贴图（vfx_meteor.png 默认左下俯冲角 3π/4，按实际俯冲角自动对齐）
      var diveAngle = Math.atan2(vy, vx);
      c.save();
      c.translate(sx, sy);
      c.rotate(diveAngle - Math.PI * 0.75);
      if (meteorImg) {
        var drawH = sz;
        var drawW = drawH * (meteorImg.naturalWidth / meteorImg.naturalHeight);
        c.drawImage(meteorImg, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
      } else {
        c.fillStyle = fireCfg.maxMidColor;
        c.beginPath();
        c.arc(0, 0, sz * 0.35, 0, TWO_PI);
        c.fill();
      }
      c.restore();
    }
    c.restore();
  }

  // ---- 第 6 层：前半环径向飞剑 / 闪电 / 天雷 / 火球 / 天降陨石 / 粒子 / 偏移飘字 / 屏外宝箱箭头 ----
  function renderLayer6TopEffects(c, state) {
    if (!Game.Combat) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var skipOuterGlow = !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.SKIP_OUTER_GLOW_PASS);

    // 6a. 前半环径向飞剑（sin(angle) >= 0，绕至主角前下方，绝不挡脸）
    renderOrbitSwordsHalf(c, state, false);

    // 6a2. Lv.3~5 垂直天雷柱与高空天降熔岩陨石
    renderThunderStrikes(c, state);
    renderSkyMeteors(c, state);

    // 6b. 连锁闪电（全部 lighter 三层叠光，去除生硬大圆点；满级【九霄雷劫】10px 紫蓝辉光 -> 4px 亮青主弧 -> 1.5px 纯白芯 + 2 副电丝 + 小星芒电环）
    var lPool = Game.Combat.getLightningPool();
    if (lPool && lPool.activeCount > 0) {
      var lightCfg = cfg.WEAPONS.chainLightning;
      var lItems = lPool.items;
      var lCount = lPool.activeCount;
      var segs = lightCfg.jaggedSegments;
      var amp = lightCfg.jaggedAmplitude;

      c.save();
      c.globalCompositeOperation = 'lighter';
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
        var isMaxBolt = !!bolt.isMax;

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
            var jitter = Math.sin(bolt.seed + n * 17.3 + sg * 11.7) * (isMaxBolt ? amp * 1.15 : amp);
            c.lineTo(x1 + dx * frac + perpX * jitter, y1 + dy * frac + perpY * jitter);
          }
          c.lineTo(x2, y2);
        }

        if (isMaxBolt) {
          // 满级【九霄雷劫】三层叠加锯齿雷弧：10px 低透明紫蓝辉光 -> 4px 亮青主弧 -> 1.5px 纯白高亮芯
          if (!skipOuterGlow) {
            c.strokeStyle = lightCfg.maxGlowColor;
            c.lineWidth = lightCfg.maxGlowWidth * (0.65 + 0.35 * alpha);
            c.stroke();
          }

          c.strokeStyle = lightCfg.maxOuterColor;
          c.lineWidth = lightCfg.maxOuterWidth * (0.7 + 0.3 * alpha);
          c.stroke();

          c.strokeStyle = lightCfg.maxCoreColor;
          c.lineWidth = lightCfg.maxCoreWidth;
          c.stroke();

          // 每段主弧旁分叉出的 2 条细碎副电丝（低帧率保护时跳过多余外层叠画）
          if (!skipOuterGlow && bolt.forkCount > 0) {
            c.beginPath();
            for (var fk = 0; fk < bolt.forkCount; fk++) {
              var fsx = bolt.forkStartX[fk] - viewLeft;
              var fsy = bolt.forkStartY[fk] - viewTop;
              var fex = bolt.forkEndX[fk] - viewLeft;
              var fey = bolt.forkEndY[fk] - viewTop;
              var fdx = fex - fsx;
              var fdy = fey - fsy;
              var jSign = Math.sin(bolt.seed + fk * 9.1);
              var fmx1 = fsx + fdx * 0.38 + (-fdy) * 0.22 * jSign;
              var fmy1 = fsy + fdy * 0.38 + fdx * 0.22 * jSign;
              var fmx2 = fsx + fdx * 0.72 - (-fdy) * 0.16 * jSign;
              var fmy2 = fsy + fdy * 0.72 - fdx * 0.16 * jSign;
              c.moveTo(fsx, fsy);
              c.lineTo(fmx1, fmy1);
              c.lineTo(fmx2, fmy2);
              c.lineTo(fex, fey);
            }
            c.strokeStyle = lightCfg.maxSubGlowColor;
            c.lineWidth = 4.6 * alpha + 0.8;
            c.stroke();

            c.strokeStyle = lightCfg.maxSubMidColor;
            c.lineWidth = 1.8 * alpha + 0.5;
            c.stroke();

            c.strokeStyle = lightCfg.maxSubCoreColor;
            c.lineWidth = 0.85;
            c.stroke();
          }

          // 满级落点瞬时小星芒电环（取代生硬大圆点）
          var ringR = lightCfg.maxImpactRingRadius * (0.30 + 0.78 * t);
          c.beginPath();
          for (var rn = 1; rn < bolt.nodeCount; rn++) {
            var rnx = bolt.nodesX[rn] - viewLeft;
            var rny = bolt.nodesY[rn] - viewTop;
            c.moveTo(rnx + ringR, rny);
            c.arc(rnx, rny, ringR, 0, TWO_PI);
          }
          if (!skipOuterGlow) {
            c.strokeStyle = lightCfg.maxGlowColor;
            c.lineWidth = 5.4 * alpha + 1.0;
            c.stroke();
          }

          c.strokeStyle = lightCfg.maxOuterColor;
          c.lineWidth = 1.9 * alpha + 0.5;
          c.stroke();

          c.strokeStyle = lightCfg.maxCoreColor;
          c.lineWidth = 0.85;
          c.stroke();
        } else {
          // 普通级三层 lighter 叠光：宽青辉 -> 亮青弧 -> 纯白芯
          if (!skipOuterGlow) {
            c.strokeStyle = lightCfg.glowColor;
            c.lineWidth = lightCfg.glowWidth * (0.65 + 0.35 * alpha);
            c.stroke();
          }

          c.strokeStyle = lightCfg.outerColor;
          c.lineWidth = lightCfg.outerWidth * (0.65 + 0.35 * alpha);
          c.stroke();

          c.strokeStyle = lightCfg.coreColor;
          c.lineWidth = lightCfg.coreWidth;
          c.stroke();
        }

        // 所有命中落点绘制锐利细长十字星芒电花（彻底去除生硬大圆点）
        var starR = (isMaxBolt ? lightCfg.maxImpactStarRadius : lightCfg.impactStarRadius) * (0.45 + 0.70 * alpha);
        var diagR = starR * 0.52;
        c.beginPath();
        for (var nd = 1; nd < bolt.nodeCount; nd++) {
          var nx = bolt.nodesX[nd] - viewLeft;
          var ny = bolt.nodesY[nd] - viewTop;
          c.moveTo(nx - starR, ny);
          c.lineTo(nx + starR, ny);
          c.moveTo(nx, ny - starR);
          c.lineTo(nx, ny + starR);
          if (isMaxBolt) {
            c.moveTo(nx - diagR, ny - diagR);
            c.lineTo(nx + diagR, ny + diagR);
            c.moveTo(nx + diagR, ny - diagR);
            c.lineTo(nx - diagR, ny + diagR);
          }
        }
        c.strokeStyle = isMaxBolt ? lightCfg.maxOuterColor : lightCfg.outerColor;
        c.lineWidth = isMaxBolt ? 3.2 * alpha + 0.6 : 2.4 * alpha + 0.5;
        c.stroke();

        c.strokeStyle = isMaxBolt ? lightCfg.maxCoreColor : lightCfg.coreColor;
        c.lineWidth = isMaxBolt ? 1.35 : 1.05;
        c.stroke();
      }
      c.restore();
    }

    // 6c. 火球弹道（lighter 叠光：炽白核心 + 超长橙金流焰拖尾）
    var pPool = Game.Combat.getProjectilePool();
    if (pPool && pPool.activeCount > 0) {
      var fireCfg = cfg.WEAPONS.fireball;
      var pItems = pPool.items;
      var pCount = pPool.activeCount;

      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var f = 0; f < pCount; f++) {
        var proj = pItems[f];
        var fx = proj.x - viewLeft;
        var fy = proj.y - viewTop;
        var pr = proj.radius;
        if (fx < -pr * 7 || fx > w + pr * 7 || fy < -pr * 7 || fy > h + pr * 7) {
          continue;
        }

        var isMaxFire = !!proj.isMax;
        var speed = Math.hypot(proj.vx, proj.vy);
        var backX = speed > 0.01 ? -proj.vx / speed : 0;
        var backY = speed > 0.01 ? -proj.vy / speed : 0;
        var sideX = -backY;
        var sideY = backX;

        // 1. 外层超长橙红流焰拖尾锥
        var outerTailLen = isMaxFire ? pr * 5.8 : pr * 3.6;
        var outerHalfW = isMaxFire ? pr * 1.48 : pr * 1.24;
        c.fillStyle = isMaxFire ? fireCfg.maxTailGlowColor : fireCfg.tailGlowColor;
        c.beginPath();
        c.moveTo(fx - backX * pr * 0.45, fy - backY * pr * 0.45);
        c.quadraticCurveTo(fx + sideX * outerHalfW, fy + sideY * outerHalfW, fx + backX * outerTailLen, fy + backY * outerTailLen);
        c.quadraticCurveTo(fx - sideX * outerHalfW, fy - sideY * outerHalfW, fx - backX * pr * 0.45, fy - backY * pr * 0.45);
        c.closePath();
        c.fill();

        // 2. 中层高饱和炽金流焰尾迹
        var midTailLen = isMaxFire ? pr * 4.2 : pr * 2.4;
        var midHalfW = isMaxFire ? pr * 0.96 : pr * 0.80;
        c.fillStyle = isMaxFire ? fireCfg.maxTailMidColor : fireCfg.midColor;
        c.beginPath();
        c.moveTo(fx - backX * pr * 0.30, fy - backY * pr * 0.30);
        c.quadraticCurveTo(fx + sideX * midHalfW, fy + sideY * midHalfW, fx + backX * midTailLen, fy + backY * midTailLen);
        c.quadraticCurveTo(fx - sideX * midHalfW, fy - sideY * midHalfW, fx - backX * pr * 0.30, fy - backY * pr * 0.30);
        c.closePath();
        c.fill();

        // 3. 满级专属：内层炽白流焰细尾
        if (isMaxFire) {
          var coreTailLen = pr * 2.55;
          var coreHalfW = pr * 0.48;
          c.fillStyle = fireCfg.maxTailCoreColor;
          c.beginPath();
          c.moveTo(fx - backX * pr * 0.16, fy - backY * pr * 0.16);
          c.lineTo(fx + sideX * coreHalfW + backX * pr * 0.2, fy + sideY * coreHalfW + backY * pr * 0.2);
          c.lineTo(fx + backX * coreTailLen, fy + backY * coreTailLen);
          c.lineTo(fx - sideX * coreHalfW + backX * pr * 0.2, fy - sideY * coreHalfW + backY * pr * 0.2);
          c.closePath();
          c.fill();
        }

        // 4. 弹体三层叠光核心（外晕 -> 炽橙金中层 -> 炽白内核）
        c.fillStyle = isMaxFire ? fireCfg.maxOuterColor : fireCfg.outerColor;
        c.beginPath();
        c.arc(fx, fy, pr * (isMaxFire ? 1.56 : 1.38), 0, TWO_PI);
        c.fill();

        c.fillStyle = isMaxFire ? fireCfg.maxMidColor : fireCfg.midColor;
        c.beginPath();
        c.arc(fx, fy, pr * (isMaxFire ? 1.06 : 0.96), 0, TWO_PI);
        c.fill();

        c.fillStyle = isMaxFire ? fireCfg.maxCoreColor : fireCfg.coreColor;
        c.beginPath();
        c.arc(fx - backX * (pr * 0.14), fy - backY * (pr * 0.14), pr * (isMaxFire ? 0.68 : 0.54), 0, TWO_PI);
        c.fill();
      }
      c.restore();
    }

    // 6d. 对象池粒子（分 2 遍零 shadowBlur 绘制：Pass 1 source-over 脚步微尘，Pass 2 lighter 发光溅射火星/细长冰锥/十字斩击星芒/金屑）
    var ptPool = Game.Combat.getParticlePool();
    if (ptPool && ptPool.activeCount > 0) {
      var ptItems = ptPool.items;
      var ptCount = ptPool.activeCount;
      var hasDust = false;

      // Pass 1：脚步扬尘微粒（自然柔和淡尘，使用 source-over）
      c.save();
      c.globalCompositeOperation = 'source-over';
      for (var d = 0; d < ptCount; d++) {
        var dpt = ptItems[d];
        if (dpt.shape !== 'dust') {
          continue;
        }
        hasDust = true;
        var dxp = dpt.x - viewLeft;
        var dyp = dpt.y - viewTop;
        if (dxp < -20 || dxp > w + 20 || dyp < -20 || dyp > h + 20) {
          continue;
        }
        var dRatio = dpt.maxLife > 0 ? 1 - dpt.life / dpt.maxLife : 0;
        if (dRatio <= 0.01) {
          continue;
        }
        c.globalAlpha = dRatio * 0.68;
        c.fillStyle = dpt.color;
        var dustR = dpt.radius * (1.28 - 0.35 * dRatio);
        c.beginPath();
        c.arc(dxp, dyp, dustR, 0, TWO_PI);
        c.fill();
      }
      c.restore();

      // Pass 2：全部战斗发光粒子（lighter 叠光，零 shadowBlur）
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var k = 0; k < ptCount; k++) {
        var pt = ptItems[k];
        if (hasDust && pt.shape === 'dust') {
          continue;
        }
        var ptx = pt.x - viewLeft;
        var pty = pt.y - viewTop;
        if (ptx < -28 || ptx > w + 28 || pty < -28 || pty > h + 28) {
          continue;
        }
        var ratio = pt.maxLife > 0 ? 1 - pt.life / pt.maxLife : 0;
        if (ratio <= 0.01) {
          continue;
        }
        c.globalAlpha = ratio;
        c.fillStyle = pt.color;

        if (pt.shape === 'slashStar') {
          // 满级【万剑金轮】细长明亮十字星芒斩击光效
          var srS = pt.radius * (0.55 + 0.72 * ratio);
          var longArm = srS * 1.48;
          var crossArm = srS * 0.92;
          var thinW = srS * 0.14;
          c.save();
          c.translate(ptx, pty);
          c.rotate(pt.rot);
          c.beginPath();
          c.moveTo(0, -longArm);
          c.lineTo(thinW, -thinW);
          c.lineTo(crossArm, 0);
          c.lineTo(thinW, thinW);
          c.lineTo(0, longArm);
          c.lineTo(-thinW, thinW);
          c.lineTo(-crossArm, 0);
          c.lineTo(-thinW, -thinW);
          c.closePath();
          c.fill();

          // 纯白极亮细芯十字
          c.fillStyle = '#FFFFFF';
          var coreThin = thinW * 0.55;
          c.beginPath();
          c.moveTo(0, -longArm * 0.76);
          c.lineTo(coreThin, -coreThin);
          c.lineTo(crossArm * 0.72, 0);
          c.lineTo(coreThin, coreThin);
          c.lineTo(0, longArm * 0.76);
          c.lineTo(-coreThin, coreThin);
          c.lineTo(-crossArm * 0.72, 0);
          c.lineTo(-coreThin, -coreThin);
          c.closePath();
          c.fill();
          c.restore();
        } else if (pt.shape === 'icicle') {
          // 满级【极寒法阵】发光细长棱形冰锥粒子
          var ir = pt.radius * (0.50 + 0.65 * ratio);
          var cosI = Math.cos(pt.rot);
          var sinI = Math.sin(pt.rot);
          var ilx = cosI * ir * 2.15;
          var ily = sinI * ir * 2.15;
          var isx = -sinI * ir * 0.44;
          var isy = cosI * ir * 0.44;
          c.beginPath();
          c.moveTo(ptx + ilx, pty + ily);
          c.lineTo(ptx + isx, pty + isy);
          c.lineTo(ptx - ilx * 0.72, pty - ily * 0.72);
          c.lineTo(ptx - isx, pty - isy);
          c.closePath();
          c.fill();

          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.moveTo(ptx + ilx * 0.68, pty + ily * 0.68);
          c.lineTo(ptx + isx * 0.48, pty + isy * 0.48);
          c.lineTo(ptx - ilx * 0.42, pty - ily * 0.42);
          c.lineTo(ptx - isx * 0.48, pty - isy * 0.48);
          c.closePath();
          c.fill();
        } else if (pt.shape === 'ember') {
          // 带阻力衰减的发光溅射火星（沿速度方向拉出高光火丝）
          var spdE = Math.hypot(pt.vx, pt.vy);
          var er = pt.radius * (0.45 + 0.60 * ratio);
          var streakLen = Math.min(18, Math.max(er * 1.8, spdE * 0.042));
          var dirX = spdE > 1 ? pt.vx / spdE : Math.cos(pt.rot);
          var dirY = spdE > 1 ? pt.vy / spdE : Math.sin(pt.rot);
          var pxE = -dirY * er * 0.55;
          var pyE = dirX * er * 0.55;

          c.beginPath();
          c.moveTo(ptx + dirX * er * 1.1, pty + dirY * er * 1.1);
          c.lineTo(ptx + pxE, pty + pyE);
          c.lineTo(ptx - dirX * streakLen, pty - dirY * streakLen);
          c.lineTo(ptx - pxE, pty - pyE);
          c.closePath();
          c.fill();

          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.arc(ptx + dirX * er * 0.35, pty + dirY * er * 0.35, er * 0.48, 0, TWO_PI);
          c.fill();
        } else if (pt.shape === 'star') {
          var sr = pt.radius * (0.55 + 0.65 * ratio);
          var swStar = sr * 0.24;
          c.save();
          c.translate(ptx, pty);
          c.rotate(pt.rot);
          c.beginPath();
          c.moveTo(0, -sr);
          c.lineTo(swStar, -swStar);
          c.lineTo(sr, 0);
          c.lineTo(swStar, swStar);
          c.lineTo(0, sr);
          c.lineTo(-swStar, swStar);
          c.lineTo(-sr, 0);
          c.lineTo(-swStar, -swStar);
          c.closePath();
          c.fill();

          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.arc(0, 0, swStar * 0.9, 0, TWO_PI);
          c.fill();
          c.restore();
        } else if (pt.shape === 'diamond') {
          var dr = pt.radius * (0.45 + 0.55 * ratio);
          var cosR = Math.cos(pt.rot);
          var sinR = Math.sin(pt.rot);
          var lx = cosR * dr * 1.45;
          var ly = sinR * dr * 1.45;
          var sxD = -sinR * dr * 0.58;
          var syD = cosR * dr * 0.58;
          c.beginPath();
          c.moveTo(ptx + lx, pty + ly);
          c.lineTo(ptx + sxD, pty + syD);
          c.lineTo(ptx - lx, pty - ly);
          c.lineTo(ptx - sxD, pty - syD);
          c.closePath();
          c.fill();
        } else {
          var cr = pt.radius * (0.4 + 0.6 * ratio);
          c.beginPath();
          c.arc(ptx, pty, cr, 0, TWO_PI);
          c.fill();

          if (cr > 2.2) {
            c.fillStyle = '#FFFFFF';
            c.beginPath();
            c.arc(ptx, pty, cr * 0.45, 0, TWO_PI);
            c.fill();
          }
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

    // 6f. 屏外奇遇宝箱边缘金色指向箭头（防漏捡宝箱）
    renderOffscreenChestArrows(c, state);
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
      dprCapOverride = null;
      lastCssW = 0;
      lastCssH = 0;
      lastAppliedDpr = 0;
      resizeCanvas();
      buildCachedGradients();
      if (Game.CharacterRig && Game.CharacterRig.init) {
        Game.CharacterRig.init();
      }
      buildExpGemSprites();
      buildPotionSprite();
      buildChestSprite();
      loadVfxSprites();
    },

    resize: function () {
      resizeCanvas();
    },

    setDprCap: function (cap) {
      var nextOverride = typeof cap === 'number' && cap > 0 ? cap : null;
      if (nextOverride === dprCapOverride) {
        return;
      }
      dprCapOverride = nextOverride;
      resizeCanvas();
    },

    getDpr: function () {
      return currentDpr;
    },

    getVfxSpritesLoadedCount: function () {
      if (!vfxSprites) return 0;
      var keys = Object.keys(vfxSprites);
      var loaded = 0;
      for (var i = 0; i < keys.length; i++) {
        if (vfxSprites[keys[i]].loaded) loaded += 1;
      }
      return loaded;
    },

    /**
     * 严格遵循 7 层渲染铁律从底到顶绘制（震屏仅作用于 1~6 世界层，不震动第 7 层摇杆；后半环飞剑与激光光束绘于主角下方杜绝遮挡）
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

      // (1) 深色竞技场网格背景（随关卡切换配色）
      renderLayer1Background(ctx, state);
      // (2) 地面掉落物（经验豆 + 回血药 + 奇遇宝箱）与充能红框危险带
      renderLayer2GroundAndDrops(ctx, state);
      // (3) 持久地面阵地（冰霜法阵+冰锥簇 / 熔岩焦坑+火海 / 雷击焦坑+感电电网）与底层范围特效
      renderLayer3BottomEffects(ctx, state);
      // (4) 怪物层（含冻伤冰晶、灼伤火光、感电跳动电弧）
      renderLayer4Enemies(ctx, state);
      // (4.5) 后半环径向飞剑 + 龟派气功扫射激光（压过怪物但绝不遮挡第 5 层主角本体）
      renderOrbitSwordsHalf(ctx, state, true);
      renderUltimateLaserBeam(ctx, state);
      // (5) 主角脚底法阵 + 橘猫本体 + 动态融合与残影
      renderLayer5Player(ctx, state);
      // (6) 前半环径向飞剑 / 天雷 / 天降陨石 / 闪电 / 火球 / 粒子 / 偏移飘字 / 屏外宝箱箭头
      renderLayer6TopEffects(ctx, state);

      ctx.restore();

      // (7) 虚拟摇杆
      renderLayer7Joystick(ctx, state);
    }
  };
})(window.Game = window.Game || {});
