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
    isHurtFlash: false,
    rigPhysics: null,
    severeLowPerf: false
  };

  // 预创建可复用的渐变对象与离屏高清图章
  var vignetteGradient = null;
  var vignetteCanvas = null;
  var frameUltraDensity = false;
  var stageMistGradients = null;
  var warmCatAuraGradient = null;
  var heroBackdropGradient = null;
  var haloGradient = null;
  var tierAuraGradients = null;
  var expGemSprites = null;
  var potionSprite = null;
  var driedFishSprite = null;
  var chestSprite = null;
  var vfxSprites = null;
  var mapTileCache = Object.create(null);
  var stageDecorAtlas = null;
  var stageDecorEvictions = 0;
  var lastDecorDrawnProps = 0;
  var lastDecorSkippedByPerf = 0;
  var lastDecorPerfTier = 0;
  var lastDecorKeepRatio = 1;

  // v1.9.1 单帧 lighter 硬预算与地面 DoT 贴图防叠绘状态（零 GC 复用缓冲）
  var frameLighterCalls = 0;
  var frameLighterBudget = 9999;
  var frameHighDensity = false;
  var frameGroundZoneTextures = 0;
  var frameIsMobile = false;
  var frameIsLowPerf = false;
  var frameSevereLowPerf = false;
  var frameCriticalLowPerf = false;
  var frameHasDangerTelegraph = false;
  var frameActiveZoneCount = 0;
  var frameVfxOpacityMult = 1;
  var frameHasShake = false;
  var frameShakeX = 0;
  var frameShakeY = 0;
  var lastRenderError = '';
  var renderErrorCount = 0;

  // 模块级零分配异常隔离工具（避免在每帧 render() 内创建 10+ 个闭包触发 GC 抖动）
  function resetWorldTransform() {
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    if (frameHasShake) {
      ctx.translate(frameShakeX, frameShakeY);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function runIsolatedPass(passName, fn, c, state, resetAfter) {
    try {
      fn(c, state);
    } catch (err) {
      lastRenderError = passName + ': ' + (err && err.message ? err.message : String(err));
      renderErrorCount += 1;
      if (state && state.perf) {
        state.perf.renderErrorCount = (state.perf.renderErrorCount || 0) + 1;
        state.perf.lastRenderError = lastRenderError;
      }
      if (typeof console !== 'undefined' && console.error && (renderErrorCount <= 5 || renderErrorCount % 60 === 0)) {
        console.error('[Renderer] isolated error in ' + passName + ':', err);
      }
      if (resetAfter) {
        resetWorldTransform();
      } else {
        ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  function renderLayer5SkillsBundle(c, state) {
    renderOrbitSwordsHalf(c, state, true);
    renderUltimateLaserBeam(c, state);
    renderLayer6TopEffects(c, state);
  }
  var drawnZoneX = new Float32Array(16);
  var drawnZoneY = new Float32Array(16);
  var sortedZoneIndices = new Int32Array(16);

  function setLighterWithBudget(c) {
    if (frameLighterCalls < frameLighterBudget) {
      frameLighterCalls += 1;
      c.globalCompositeOperation = 'lighter';
      return true;
    }
    c.globalCompositeOperation = 'source-over';
    return false;
  }

  function isOuterGlowSkipped(state) {
    var cfg = Game.CONFIG;
    var lowSkip = !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.SKIP_OUTER_GLOW_PASS);
    return lowSkip || frameHighDensity;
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
      (function (slot, assetPath) {
        slot.retryCount = 0;
        slot.img.onload = function () {
          if (slot.img.naturalWidth > 0 && slot.img.naturalHeight > 0) {
            slot.loaded = true;
          }
        };
        slot.img.onerror = function () {
          if (slot.retryCount < 2) {
            slot.retryCount += 1;
            var retryUrl = assetPath + (assetPath.indexOf('?') >= 0 ? '&r=' : '?r=') + slot.retryCount;
            window.setTimeout(function () {
              if (!slot.loaded && !slot.failed && slot.img) {
                slot.img.src = retryUrl;
              }
            }, 700 * slot.retryCount);
            return;
          }
          slot.failed = true;
        };
      })(entry, assets[key]);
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

  var activeMapTilePath = '';
  var mapTileEvictions = 0;

  function releaseMapTileEntry(entry) {
    if (!entry) {
      return;
    }
    if (entry.img) {
      entry.img.onload = null;
      entry.img.onerror = null;
      try {
        entry.img.src = '';
      } catch (err) {
        // ignore
      }
      entry.img = null;
    }
    entry.pattern = null;
    entry.patternCtx = null;
    entry.loaded = false;
    entry.failed = false;
  }

  function evictUnusedMapTiles(keepTilePath) {
    var keys = Object.keys(mapTileCache);
    var evictedAny = false;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k !== keepTilePath) {
        releaseMapTileEntry(mapTileCache[k]);
        delete mapTileCache[k];
        evictedAny = true;
      }
    }
    if (evictedAny) {
      mapTileEvictions += 1;
    }
  }

  // ---- v2.26 全 10 关程序化场景装饰离屏图章烘焙器（零新增位图、零 shadowBlur、切关立即回收） ----
  function releaseStageDecorAtlas() {
    if (!stageDecorAtlas) {
      return;
    }
    var props = stageDecorAtlas.props;
    if (props) {
      var pKeys = Object.keys(props);
      for (var i = 0; i < pKeys.length; i++) {
        var cv = props[pKeys[i]];
        if (cv) {
          try {
            cv.width = 0;
            cv.height = 0;
          } catch (errD) {
            // ignore
          }
        }
      }
    }
    stageDecorAtlas = null;
    stageDecorEvictions += 1;
  }

  function createDecorSurface(w, h) {
    var cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    var sc = cv.getContext('2d');
    return { canvas: cv, ctx: sc, w: w, h: h };
  }

  function drawSoftShadow(sc, cx, cy, rx, ry, alpha) {
    sc.save();
    sc.fillStyle = 'rgba(4, 6, 12, ' + (alpha !== undefined ? alpha : 0.34) + ')';
    sc.beginPath();
    sc.ellipse(cx, cy, rx, ry, 0, 0, TWO_PI);
    sc.fill();
    sc.restore();
  }

  function drawPoly(sc, pts, fillCol, strokeCol, lw) {
    if (!pts || pts.length < 3) return;
    sc.beginPath();
    sc.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) {
      sc.lineTo(pts[i][0], pts[i][1]);
    }
    sc.closePath();
    if (fillCol) {
      sc.fillStyle = fillCol;
      sc.fill();
    }
    if (strokeCol) {
      sc.strokeStyle = strokeCol;
      sc.lineWidth = lw || 1.4;
      sc.stroke();
    }
  }

  function bakeGroundDecalA(p) {
    var s = createDecorSurface(144, 108);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    var st = p.groundStyle || 'arena_stone';
    var cx = 72;
    var cy = 54;
    if (st === 'arena_stone') {
      drawPoly(sc, [[22, 46], [56, 26], [96, 32], [86, 62], [38, 68]], p.stoneDark, p.stoneLight, 1.2);
      drawPoly(sc, [[78, 52], [116, 40], [128, 68], [94, 82], [70, 72]], p.stoneBase, p.stoneLight, 1.1);
      drawPoly(sc, [[34, 68], [66, 64], [74, 86], [42, 88]], p.stoneBase, p.stoneDark, 1.0);
      sc.strokeStyle = 'rgba(10, 14, 22, 0.58)';
      sc.lineWidth = 1.5;
      sc.beginPath();
      sc.moveTo(46, 38); sc.lineTo(64, 48); sc.lineTo(58, 61);
      sc.moveTo(92, 54); sc.lineTo(108, 64);
      sc.stroke();
      sc.fillStyle = p.foliageMain;
      sc.globalAlpha = 0.65;
      sc.beginPath(); sc.ellipse(42, 65, 11, 6, -0.2, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.ellipse(84, 52, 9, 5, 0.3, 0, TWO_PI); sc.fill();
    } else if (st === 'corridor_slab') {
      sc.fillStyle = p.stoneDark;
      sc.strokeStyle = p.stoneLight;
      sc.lineWidth = 1.1;
      sc.fillRect(18, 28, 48, 24); sc.strokeRect(18, 28, 48, 24);
      sc.fillRect(70, 28, 52, 24); sc.strokeRect(70, 28, 52, 24);
      sc.fillRect(32, 56, 56, 24); sc.strokeRect(32, 56, 56, 24);
      sc.fillStyle = p.accentWarm;
      sc.globalAlpha = 0.62;
      var leaves = [[36, 44, -0.4], [86, 42, 0.5], [64, 68, -0.3], [108, 66, 0.7], [48, 72, 0.2]];
      for (var li = 0; li < leaves.length; li++) {
        sc.beginPath();
        sc.ellipse(leaves[li][0], leaves[li][1], 6, 2.6, leaves[li][2], 0, TWO_PI);
        sc.fill();
      }
    } else if (st === 'colosseum_sand') {
      sc.fillStyle = p.stoneBase;
      sc.globalAlpha = 0.55;
      sc.beginPath(); sc.ellipse(cx, cy, 56, 34, -0.1, 0, TWO_PI); sc.fill();
      sc.globalAlpha = 0.85;
      sc.strokeStyle = p.stoneDark;
      sc.lineWidth = 3.2;
      sc.beginPath();
      sc.moveTo(16, 44); sc.quadraticCurveTo(72, 34, 128, 48);
      sc.moveTo(18, 62); sc.quadraticCurveTo(72, 52, 126, 66);
      sc.stroke();
      sc.strokeStyle = p.stoneLight;
      sc.lineWidth = 1.2;
      sc.beginPath();
      sc.moveTo(22, 42); sc.quadraticCurveTo(72, 32, 122, 46);
      sc.moveTo(50, 34); sc.lineTo(62, 50); sc.lineTo(54, 72);
      sc.stroke();
    } else if (st === 'crypt_bog') {
      sc.fillStyle = p.stoneDark;
      sc.beginPath(); sc.ellipse(cx, cy, 54, 34, 0.1, 0, TWO_PI); sc.fill();
      sc.fillStyle = p.foliageDark;
      sc.beginPath(); sc.ellipse(cx + 2, cy + 2, 42, 24, 0.08, 0, TWO_PI); sc.fill();
      sc.strokeStyle = p.foliageLight;
      sc.lineWidth = 1.3;
      sc.globalAlpha = 0.72;
      sc.beginPath(); sc.ellipse(cx - 8, cy - 2, 18, 10, 0, 0, TWO_PI); sc.stroke();
      sc.beginPath(); sc.arc(cx + 16, cy + 6, 4.5, 0, TWO_PI); sc.stroke();
      sc.beginPath(); sc.arc(cx + 24, cy - 4, 2.8, 0, TWO_PI); sc.stroke();
    } else if (st === 'tundra_snow') {
      sc.fillStyle = p.stoneLight;
      sc.globalAlpha = 0.52;
      sc.beginPath(); sc.ellipse(cx - 6, cy + 4, 54, 28, -0.15, 0, TWO_PI); sc.fill();
      sc.fillStyle = '#DCEFF8';
      sc.globalAlpha = 0.44;
      sc.beginPath(); sc.ellipse(cx - 12, cy - 2, 36, 16, -0.18, 0, TWO_PI); sc.fill();
      sc.globalAlpha = 0.75;
      sc.strokeStyle = p.stoneDark;
      sc.lineWidth = 1.5;
      sc.beginPath();
      sc.moveTo(46, 36); sc.lineTo(74, 52); sc.lineTo(110, 44);
      sc.moveTo(74, 52); sc.lineTo(88, 76);
      sc.stroke();
    } else if (st === 'ice_mosaic') {
      sc.strokeStyle = p.stoneLight;
      sc.fillStyle = p.stoneDark;
      sc.lineWidth = 1.4;
      sc.globalAlpha = 0.58;
      sc.beginPath(); sc.ellipse(cx, cy, 48, 36, 0, 0, TWO_PI); sc.fill(); sc.stroke();
      sc.globalAlpha = 0.82;
      sc.beginPath(); sc.ellipse(cx, cy, 28, 21, 0, 0, TWO_PI); sc.stroke();
      for (var ia = 0; ia < 8; ia++) {
        var iAng = (ia * Math.PI) / 4;
        sc.beginPath();
        sc.moveTo(cx + Math.cos(iAng) * 10, cy + Math.sin(iAng) * 7.5);
        sc.lineTo(cx + Math.cos(iAng) * 44, cy + Math.sin(iAng) * 33);
        sc.stroke();
      }
    } else if (st === 'volcano_basalt') {
      drawPoly(sc, [[30, 42], [52, 24], [82, 28], [88, 52], [60, 64], [34, 58]], p.stoneDark, p.stoneLight, 1.1);
      drawPoly(sc, [[76, 50], [108, 42], [124, 62], [102, 82], [72, 74]], p.stoneDark, p.stoneLight, 1.1);
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 2.0;
      sc.globalAlpha = 0.78;
      sc.beginPath();
      sc.moveTo(26, 54); sc.lineTo(54, 48); sc.lineTo(78, 60); sc.lineTo(116, 56);
      sc.moveTo(54, 48); sc.lineTo(66, 28);
      sc.moveTo(78, 60); sc.lineTo(86, 82);
      sc.stroke();
    } else if (st === 'furnace_grate') {
      sc.fillStyle = p.stoneDark;
      sc.strokeStyle = p.stoneLight;
      sc.lineWidth = 1.6;
      sc.fillRect(24, 24, 96, 60);
      sc.strokeRect(24, 24, 96, 60);
      sc.fillStyle = p.accentWarm;
      sc.globalAlpha = 0.36;
      sc.fillRect(30, 30, 84, 48);
      sc.globalAlpha = 0.92;
      sc.fillStyle = p.stoneBase;
      for (var gi = 0; gi < 5; gi++) {
        sc.fillRect(34 + gi * 17, 26, 7, 56);
      }
      sc.fillStyle = p.stoneLight;
      var rv = [[28, 28], [116, 28], [28, 80], [116, 80]];
      for (var ri = 0; ri < rv.length; ri++) {
        sc.beginPath(); sc.arc(rv[ri][0], rv[ri][1], 2.5, 0, TWO_PI); sc.fill();
      }
    } else if (st === 'astral_circle') {
      sc.strokeStyle = p.stoneLight;
      sc.lineWidth = 1.4;
      sc.globalAlpha = 0.78;
      sc.beginPath(); sc.ellipse(cx, cy, 52, 37, 0, 0, TWO_PI); sc.stroke();
      sc.beginPath(); sc.ellipse(cx, cy, 34, 24, 0, 0, TWO_PI); sc.stroke();
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 1.2;
      sc.beginPath();
      sc.moveTo(36, 48); sc.lineTo(64, 34); sc.lineTo(100, 44); sc.lineTo(84, 70); sc.lineTo(48, 66); sc.closePath();
      sc.stroke();
      sc.fillStyle = p.accentWarm;
      var stars = [[36, 48], [64, 34], [100, 44], [84, 70], [48, 66], [72, 54]];
      for (var si = 0; si < stars.length; si++) {
        sc.beginPath(); sc.arc(stars[si][0], stars[si][1], 2.8, 0, TWO_PI); sc.fill();
      }
    } else {
      // cat_sanctuary: 终焉猫神殿鎏金猫爪石阵拼花
      sc.fillStyle = p.stoneDark;
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 1.8;
      sc.beginPath(); sc.ellipse(cx, cy, 52, 38, 0, 0, TWO_PI); sc.fill(); sc.stroke();
      sc.lineWidth = 1.1;
      sc.beginPath(); sc.ellipse(cx, cy, 42, 30, 0, 0, TWO_PI); sc.stroke();
      sc.fillStyle = p.accentWarm;
      sc.globalAlpha = 0.65;
      sc.beginPath(); sc.ellipse(cx, cy + 7, 15, 11, 0, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.ellipse(cx - 17, cy - 6, 5.5, 6.5, -0.3, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.ellipse(cx - 6, cy - 13, 5.5, 7, -0.1, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.ellipse(cx + 6, cy - 13, 5.5, 7, 0.1, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.ellipse(cx + 17, cy - 6, 5.5, 6.5, 0.3, 0, TWO_PI); sc.fill();
    }
    return s.canvas;
  }

  function bakeGroundDecalB(p) {
    var s = createDecorSurface(118, 90);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    drawPoly(sc, [[24, 34], [62, 20], [94, 38], [82, 66], [36, 70]], p.stoneDark, p.stoneLight, 1.15);
    drawPoly(sc, [[34, 38], [58, 28], [82, 42], [72, 58], [42, 60]], p.stoneBase, null, 0);
    sc.strokeStyle = p.accentWarm;
    sc.lineWidth = 1.25;
    sc.globalAlpha = 0.68;
    sc.beginPath();
    sc.moveTo(46, 44); sc.lineTo(59, 36); sc.lineTo(72, 44); sc.lineTo(59, 53); sc.closePath();
    sc.stroke();
    sc.fillStyle = p.foliageMain;
    sc.globalAlpha = 0.52;
    sc.beginPath(); sc.ellipse(32, 62, 10, 5.5, 0.25, 0, TWO_PI); sc.fill();
    sc.beginPath(); sc.ellipse(86, 54, 8, 4.5, -0.3, 0, TWO_PI); sc.fill();
    return s.canvas;
  }

  function bakeFoliageProp(p) {
    var s = createDecorSurface(82, 80);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    var st = p.foliageStyle || 'wild_grass';
    drawSoftShadow(sc, 41, 61, 24, 10, 0.34);
    if (st === 'ice_crystal') {
      drawPoly(sc, [[28, 60], [20, 32], [29, 22], [38, 34], [36, 60]], p.foliageMain, p.foliageLight, 1.3);
      drawPoly(sc, [[36, 62], [38, 16], [46, 12], [53, 24], [49, 62]], p.foliageLight, '#FFFFFF', 1.3);
      drawPoly(sc, [[48, 60], [56, 30], [64, 34], [58, 60]], p.foliageDark, p.foliageLight, 1.2);
      return s.canvas;
    }
    if (st === 'slag_scrap') {
      drawPoly(sc, [[20, 62], [28, 42], [44, 38], [56, 46], [62, 62]], p.stoneDark, p.stoneLight, 1.3);
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 4.2;
      sc.lineCap = 'round';
      sc.beginPath(); sc.moveTo(26, 46); sc.lineTo(44, 32); sc.lineTo(58, 38); sc.stroke();
      sc.strokeStyle = p.stoneDark;
      sc.lineWidth = 1.4;
      sc.beginPath(); sc.arc(48, 52, 9, 0, TWO_PI); sc.stroke();
      return s.canvas;
    }
    if (st === 'gold_bonsai') {
      drawPoly(sc, [[24, 52], [58, 52], [52, 66], [30, 66]], p.stoneLight, p.accentWarm, 1.5);
      var bBlobs = [[30, 44, 12], [42, 36, 14], [53, 44, 11], [41, 46, 12]];
      for (var bi = 0; bi < bBlobs.length; bi++) {
        sc.fillStyle = bi === 1 ? p.foliageLight : p.foliageMain;
        sc.beginPath(); sc.arc(bBlobs[bi][0], bBlobs[bi][1], bBlobs[bi][2], 0, TWO_PI); sc.fill();
      }
      return s.canvas;
    }
    // 通用多层次草丛/蕨类/霜草/荆棘/星草
    var blades = [
      [-16, -22, -6], [-10, -30, -3], [-2, -34, 0], [6, -32, 3], [14, -26, 6],
      [-20, -14, -10], [18, -16, 10], [-6, -24, -2], [8, -24, 2]
    ];
    for (var i = 0; i < blades.length; i++) {
      var bx = 41 + blades[i][2];
      var by = 60;
      var tx = 41 + blades[i][0];
      var ty = 60 + blades[i][1];
      sc.fillStyle = i < 5 ? p.foliageDark : (i < 7 ? p.foliageMain : p.foliageLight);
      sc.beginPath();
      sc.moveTo(bx - 4, by);
      sc.quadraticCurveTo((bx + tx) * 0.5 - 3, (by + ty) * 0.5, tx, ty);
      sc.quadraticCurveTo((bx + tx) * 0.5 + 3, (by + ty) * 0.5 + 2, bx + 4, by);
      sc.closePath();
      sc.fill();
    }
    if (st === 'poison_fern') {
      // 碧藓小蘑菇
      sc.fillStyle = '#D8F2E6';
      sc.fillRect(28, 52, 4, 8);
      sc.fillRect(50, 54, 3.5, 7);
      sc.fillStyle = p.foliageLight;
      sc.beginPath(); sc.arc(30, 52, 7.5, Math.PI, 0); sc.fill();
      sc.beginPath(); sc.arc(52, 54, 6, Math.PI, 0); sc.fill();
    } else if (st === 'wild_grass' || st === 'star_flora') {
      sc.fillStyle = p.accentWarm;
      sc.beginPath(); sc.arc(31, 37, 2.6, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.arc(49, 34, 2.4, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.arc(42, 43, 2.2, 0, TWO_PI); sc.fill();
    } else if (st === 'frost_tuft') {
      sc.fillStyle = '#E6F8FF';
      sc.beginPath(); sc.arc(31, 32, 3, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.arc(45, 29, 3.2, 0, TWO_PI); sc.fill();
    } else if (st === 'char_thorn') {
      sc.fillStyle = p.accentWarm;
      sc.beginPath(); sc.arc(36, 56, 3.2, 0, TWO_PI); sc.fill();
      sc.beginPath(); sc.arc(50, 58, 2.5, 0, TWO_PI); sc.fill();
    }
    return s.canvas;
  }

  function bakeRockProp(p) {
    var s = createDecorSurface(92, 78);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    var isFloat = p.rockStyle === 'float_astral_rock';
    var yOff = isFloat ? -9 : 0;
    drawSoftShadow(sc, 46, isFloat ? 66 : 58, isFloat ? 26 : 32, isFloat ? 8 : 11, isFloat ? 0.28 : 0.38);
    // 主岩块
    drawPoly(sc, [[20, 56 + yOff], [26, 28 + yOff], [46, 18 + yOff], [66, 28 + yOff], [72, 54 + yOff], [46, 62 + yOff]], p.stoneBase, 'rgba(10,12,20,0.58)', 1.5);
    // 受光切面
    drawPoly(sc, [[26, 28 + yOff], [46, 18 + yOff], [56, 32 + yOff], [36, 40 + yOff]], p.stoneLight, null, 0);
    // 背光暗面
    drawPoly(sc, [[56, 32 + yOff], [66, 28 + yOff], [72, 54 + yOff], [46, 62 + yOff], [50, 44 + yOff]], p.stoneDark, null, 0);
    // 副岩块
    drawPoly(sc, [[12, 58 + yOff], [16, 44 + yOff], [30, 42 + yOff], [34, 58 + yOff]], p.stoneDark, 'rgba(10,12,20,0.52)', 1.2);
    drawPoly(sc, [[58, 60 + yOff], [66, 46 + yOff], [80, 50 + yOff], [76, 62 + yOff]], p.stoneBase, 'rgba(10,12,20,0.52)', 1.2);
    // 主题细节（苔藓 / 积雪 / 熔脉 / 金边 / 星纹）
    if (p.rockStyle === 'moss_boulder' || p.rockStyle === 'moss_crypt_rock') {
      sc.fillStyle = p.foliageMain;
      sc.beginPath(); sc.ellipse(41, 27 + yOff, 14, 6.5, -0.15, 0, TWO_PI); sc.fill();
      sc.fillStyle = p.foliageLight;
      sc.beginPath(); sc.ellipse(38, 25 + yOff, 8, 3.5, -0.15, 0, TWO_PI); sc.fill();
    } else if (p.rockStyle === 'snow_boulder' || p.rockStyle === 'jade_ice_rock') {
      drawPoly(sc, [[27, 29 + yOff], [46, 19 + yOff], [62, 29 + yOff], [48, 34 + yOff], [35, 34 + yOff]], '#DDF5FF', null, 0);
    } else if (p.rockStyle === 'obsidian_rock' || p.rockStyle === 'slag_boulder') {
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 1.6;
      sc.beginPath(); sc.moveTo(34, 34 + yOff); sc.lineTo(48, 42 + yOff); sc.lineTo(54, 56 + yOff); sc.stroke();
    } else if (p.rockStyle === 'marble_gold_rock' || isFloat) {
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 1.5;
      sc.beginPath(); sc.moveTo(38, 32 + yOff); sc.lineTo(46, 26 + yOff); sc.lineTo(54, 32 + yOff); sc.lineTo(46, 39 + yOff); sc.closePath(); sc.stroke();
    }
    return s.canvas;
  }

  function bakeTreeProp(p) {
    var s = createDecorSurface(116, 124);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    var st = p.treeStyle || 'gnarled_bush';
    drawSoftShadow(sc, 58, 102, 34, 12, 0.36);

    if (st === 'bamboo_grove') {
      var stalks = [[36, 98, 26, 24], [52, 102, 50, 14], [68, 100, 74, 22], [82, 96, 90, 36]];
      for (var bi = 0; bi < stalks.length; bi++) {
        var sk = stalks[bi];
        sc.strokeStyle = bi % 2 === 0 ? p.foliageDark : p.foliageMain;
        sc.lineWidth = bi === 1 ? 6 : 4.8;
        sc.lineCap = 'round';
        sc.beginPath(); sc.moveTo(sk[0], sk[1]); sc.lineTo(sk[2], sk[3]); sc.stroke();
        sc.strokeStyle = p.foliageLight;
        sc.lineWidth = 1.5;
        for (var nj = 1; nj <= 3; nj++) {
          var t = nj * 0.25;
          var nx = sk[0] + (sk[2] - sk[0]) * t;
          var ny = sk[1] + (sk[3] - sk[1]) * t;
          sc.beginPath(); sc.moveTo(nx - 3.5, ny); sc.lineTo(nx + 3.5, ny); sc.stroke();
        }
      }
      var lGroups = [[30, 32], [50, 22], [72, 28], [86, 44], [42, 46]];
      for (var li = 0; li < lGroups.length; li++) {
        var lx = lGroups[li][0];
        var ly = lGroups[li][1];
        sc.fillStyle = li % 2 === 0 ? p.foliageMain : p.foliageLight;
        for (var la = -2; la <= 2; la++) {
          sc.beginPath();
          sc.ellipse(lx + la * 6, ly + Math.abs(la) * 2.5, 9, 2.8, la * 0.42, 0, TWO_PI);
          sc.fill();
        }
      }
      return s.canvas;
    }

    if (st === 'snow_pine') {
      sc.fillStyle = p.woodMain;
      sc.fillRect(52, 82, 12, 22);
      var tiers = [[58, 76, 38, 28], [58, 56, 31, 26], [58, 36, 22, 24]];
      for (var ti = 0; ti < tiers.length; ti++) {
        var tc = tiers[ti];
        drawPoly(sc, [[tc[0], tc[1] - tc[3]], [tc[0] + tc[2], tc[1] + 8], [tc[0] - tc[2], tc[1] + 8]], p.foliageDark, 'rgba(10,16,26,0.55)', 1.4);
        drawPoly(sc, [[tc[0], tc[1] - tc[3]], [tc[0] + tc[2] * 0.72, tc[1] - 2], [tc[0], tc[1] + 2], [tc[0] - tc[2] * 0.72, tc[1] - 2]], '#DDF5FF', null, 0);
      }
      return s.canvas;
    }

    if (st === 'forge_chain') {
      // 炼狱熔炉铁柱 + 悬链 + 铜制烟罩
      drawPoly(sc, [[46, 102], [48, 24], [66, 24], [68, 102]], p.stoneBase, 'rgba(10,10,16,0.65)', 1.6);
      drawPoly(sc, [[34, 24], [82, 24], [74, 14], [42, 14]], p.woodMain, p.accentWarm, 1.4);
      sc.strokeStyle = p.stoneLight;
      sc.lineWidth = 2.2;
      for (var ci = 0; ci < 5; ci++) {
        sc.beginPath(); sc.ellipse(38, 34 + ci * 11, 4, 5.5, 0, 0, TWO_PI); sc.stroke();
        sc.beginPath(); sc.ellipse(78, 36 + ci * 10, 3.8, 5, 0, 0, TWO_PI); sc.stroke();
      }
      sc.fillStyle = p.accentWarm;
      sc.fillRect(52, 46, 10, 6);
      sc.fillRect(52, 72, 10, 6);
      return s.canvas;
    }

    // 树干基础（枯木 / 古墓藤树 / 冰晶树 / 火山焦木 / 星木 / 金叶神松 / 荒野灌木）
    drawPoly(sc, [[48, 102], [51, 56], [65, 56], [68, 102], [58, 105]], p.woodMain, 'rgba(10,10,16,0.58)', 1.5);
    sc.strokeStyle = p.woodDark;
    sc.lineWidth = 4.5;
    sc.lineCap = 'round';
    sc.beginPath();
    sc.moveTo(56, 66); sc.lineTo(34, 42); sc.moveTo(42, 50); sc.lineTo(28, 32);
    sc.moveTo(60, 62); sc.lineTo(84, 38); sc.moveTo(74, 48); sc.lineTo(88, 28);
    sc.moveTo(58, 58); sc.lineTo(58, 24);
    sc.stroke();

    if (st === 'dead_oak' || st === 'char_tree') {
      if (st === 'char_tree') {
        sc.strokeStyle = p.accentWarm;
        sc.lineWidth = 1.6;
        sc.beginPath(); sc.moveTo(56, 94); sc.lineTo(58, 66); sc.lineTo(68, 48); sc.stroke();
      }
      return s.canvas;
    }

    // 树冠层
    var crowns = [[36, 46, 20], [58, 32, 24], [80, 46, 19], [58, 52, 22]];
    for (var k = 0; k < crowns.length; k++) {
      var cr = crowns[k];
      sc.fillStyle = k === 3 ? p.foliageDark : (k === 1 ? p.foliageLight : p.foliageMain);
      sc.beginPath(); sc.arc(cr[0], cr[1], cr[2], 0, TWO_PI); sc.fill();
      sc.strokeStyle = 'rgba(10,12,20,0.36)';
      sc.lineWidth = 1.2;
      sc.stroke();
    }
    if (st === 'crypt_tree') {
      sc.strokeStyle = p.foliageLight;
      sc.lineWidth = 2.0;
      sc.beginPath();
      sc.moveTo(30, 56); sc.quadraticCurveTo(26, 72, 32, 86);
      sc.moveTo(44, 62); sc.quadraticCurveTo(42, 76, 46, 88);
      sc.moveTo(78, 58); sc.quadraticCurveTo(82, 72, 76, 86);
      sc.stroke();
    } else if (st === 'crystal_tree' || st === 'star_tree' || st === 'golden_pine') {
      sc.fillStyle = p.accentWarm;
      var dots = [[42, 34], [58, 22], [74, 38], [52, 44], [66, 30]];
      for (var di = 0; di < dots.length; di++) {
        sc.beginPath(); sc.arc(dots[di][0], dots[di][1], 2.5, 0, TWO_PI); sc.fill();
      }
    }
    return s.canvas;
  }

  function bakeRuinProp(p) {
    var s = createDecorSurface(124, 112);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    var st = p.ruinStyle || 'broken_column';
    drawSoftShadow(sc, 62, 92, 42, 13, 0.38);

    if (st === 'crypt_tomb') {
      // 倾斜青苔墓碑 + 裂开石棺
      sc.save();
      sc.translate(46, 84);
      sc.rotate(-0.10);
      drawPoly(sc, [[-18, 4], [-18, -42], [-10, -54], [10, -54], [18, -42], [18, 4]], p.stoneBase, 'rgba(10,14,18,0.62)', 1.6);
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 1.6;
      sc.beginPath(); sc.moveTo(0, -40); sc.lineTo(0, -14); sc.moveTo(-8, -30); sc.lineTo(8, -30); sc.stroke();
      sc.restore();
      drawPoly(sc, [[64, 88], [72, 66], [104, 68], [98, 92]], p.stoneDark, p.stoneLight, 1.3);
      sc.fillStyle = p.foliageMain;
      sc.beginPath(); sc.ellipse(42, 36, 13, 5, -0.1, 0, TWO_PI); sc.fill();
      return s.canvas;
    }

    if (st === 'forge_anvil') {
      // 锻造石台 + 巨型铁砧
      drawPoly(sc, [[22, 92], [28, 72], [96, 72], [102, 92]], p.stoneDark, p.stoneLight, 1.4);
      drawPoly(sc, [[34, 72], [40, 50], [84, 50], [90, 72]], p.stoneBase, 'rgba(10,10,16,0.65)', 1.5);
      drawPoly(sc, [[24, 50], [42, 38], [88, 38], [102, 46], [84, 54], [38, 54]], p.stoneLight, 'rgba(10,10,16,0.68)', 1.6);
      sc.fillStyle = p.accentWarm;
      sc.beginPath(); sc.ellipse(62, 45, 14, 4, 0, 0, TWO_PI); sc.fill();
      return s.canvas;
    }

    if (st === 'cat_statue_ruin') {
      // 终焉猫神殿：鎏金猫耳圣殿残碑 + 断柱
      drawPoly(sc, [[24, 92], [30, 74], [94, 74], [100, 92]], p.stoneDark, p.accentWarm, 1.6);
      drawPoly(sc, [[40, 74], [42, 36], [82, 36], [84, 74]], p.stoneBase, p.stoneLight, 1.4);
      // 雕刻猫耳圣像首部
      drawPoly(sc, [[44, 38], [46, 16], [56, 26], [68, 26], [78, 16], [80, 38]], p.stoneLight, p.accentWarm, 1.5);
      sc.fillStyle = p.accentWarm;
      sc.beginPath(); sc.arc(54, 33, 2.5, 0, TWO_PI); sc.arc(70, 33, 2.5, 0, TWO_PI); sc.fill();
      drawPoly(sc, [[86, 86], [96, 66], [112, 72], [104, 92]], p.stoneBase, p.accentWarm, 1.2);
      return s.canvas;
    }

    if (st === 'arena_arch' || st === 'corridor_arch' || st === 'astral_ruin') {
      // 残破拱门/回廊双柱与横梁
      drawPoly(sc, [[24, 92], [26, 36], [44, 32], [44, 92]], p.stoneBase, 'rgba(10,12,20,0.6)', 1.5);
      drawPoly(sc, [[76, 92], [76, 44], [94, 52], [96, 92]], p.stoneDark, 'rgba(10,12,20,0.6)', 1.5);
      drawPoly(sc, [[18, 36], [72, 24], [76, 38], [22, 46]], p.stoneLight, 'rgba(10,12,20,0.58)', 1.5);
      if (st === 'arena_arch') {
        // 斜靠古铜圆盾
        sc.fillStyle = p.accentWarm;
        sc.strokeStyle = p.stoneDark;
        sc.lineWidth = 2;
        sc.beginPath(); sc.ellipse(62, 82, 13, 10, -0.25, 0, TWO_PI); sc.fill(); sc.stroke();
      } else if (st === 'astral_ruin') {
        // 悬浮星界方尖碑尖端
        drawPoly(sc, [[60, 12], [70, 28], [60, 44], [50, 28]], p.stoneLight, p.accentWarm, 1.4);
      } else {
        sc.strokeStyle = p.accentWarm;
        sc.lineWidth = 1.4;
        sc.beginPath(); sc.moveTo(28, 38); sc.lineTo(64, 31); sc.stroke();
      }
      return s.canvas;
    }

    // 断裂石柱 + 滚落柱段 + 碎石（S1 / S5 / S6 / S7）
    drawPoly(sc, [[26, 92], [30, 82], [68, 82], [72, 92]], p.stoneDark, p.stoneLight, 1.3);
    drawPoly(sc, [[34, 82], [34, 30], [64, 42], [64, 82]], p.stoneBase, 'rgba(10,12,20,0.6)', 1.5);
    drawPoly(sc, [[34, 30], [49, 26], [64, 42], [49, 44]], p.stoneLight, null, 0);
    sc.strokeStyle = p.stoneDark;
    sc.lineWidth = 1.2;
    sc.beginPath(); sc.moveTo(42, 42); sc.lineTo(42, 80); sc.moveTo(54, 44); sc.lineTo(54, 80); sc.stroke();
    // 倒地石柱圆段
    drawPoly(sc, [[72, 88], [76, 68], [104, 72], [100, 92]], p.stoneBase, 'rgba(10,12,20,0.58)', 1.4);
    sc.fillStyle = p.stoneLight;
    sc.beginPath(); sc.ellipse(76, 78, 5, 10, 0.15, 0, TWO_PI); sc.fill();
    if (st === 'frost_outpost' || st === 'ice_pillar') {
      drawPoly(sc, [[34, 30], [49, 26], [62, 39], [46, 40]], '#DFF6FF', null, 0);
    } else if (st === 'volcano_altar') {
      sc.strokeStyle = p.accentWarm;
      sc.lineWidth = 1.8;
      sc.beginPath(); sc.moveTo(36, 76); sc.lineTo(62, 76); sc.stroke();
    }
    return s.canvas;
  }

  function bakeLanternProp(p) {
    var s = createDecorSurface(80, 102);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    var st = p.lanternStyle || 'stone_lantern';
    var cx = 40;
    // 柔和暖光光池（无 shadowBlur，纯径向渐变烘焙）
    var glowY = st === 'bronze_brazier' ? 66 : 54;
    var grad = sc.createRadialGradient(cx, glowY, 3, cx, glowY, 34);
    grad.addColorStop(0, p.lanternGlow);
    grad.addColorStop(0.55, 'rgba(255, 224, 148, 0.14)');
    grad.addColorStop(1, 'rgba(255, 224, 148, 0)');
    sc.save();
    sc.globalAlpha = 0.52;
    sc.fillStyle = grad;
    sc.beginPath(); sc.arc(cx, glowY, 34, 0, TWO_PI); sc.fill();
    sc.restore();

    drawSoftShadow(sc, cx, 86, 20, 8, 0.36);

    if (st === 'bronze_brazier') {
      // 三足青铜火盆
      sc.strokeStyle = p.woodDark;
      sc.lineWidth = 3.2;
      sc.beginPath(); sc.moveTo(28, 70); sc.lineTo(24, 86); sc.moveTo(52, 70); sc.lineTo(56, 86); sc.moveTo(40, 72); sc.lineTo(40, 88); sc.stroke();
      drawPoly(sc, [[20, 56], [60, 56], [52, 74], [28, 74]], p.woodMain, p.accentWarm, 1.5);
      sc.fillStyle = p.lanternGlow;
      sc.beginPath(); sc.moveTo(28, 56); sc.quadraticCurveTo(40, 32, 52, 56); sc.closePath(); sc.fill();
      sc.fillStyle = p.lanternCore;
      sc.beginPath(); sc.moveTo(33, 56); sc.quadraticCurveTo(40, 40, 47, 56); sc.closePath(); sc.fill();
      return s.canvas;
    }

    // 石灯笼 / 吊灯 / 雪灯 / 冰晶灯 / 铁笼火把 / 鎏金宫灯
    drawPoly(sc, [[28, 86], [32, 76], [48, 76], [52, 86]], p.stoneDark, p.stoneLight, 1.2);
    sc.fillStyle = p.stoneBase;
    sc.fillRect(36, 48, 8, 30);
    // 灯芯盒
    drawPoly(sc, [[29, 34], [51, 34], [49, 52], [31, 52]], p.lanternGlow, p.stoneDark, 1.5);
    sc.fillStyle = p.lanternCore;
    sc.fillRect(34, 37, 12, 12);
    // 飞檐顶盖
    drawPoly(sc, [[20, 36], [40, 20], [60, 36], [52, 38], [28, 38]], st === 'royal_lantern' ? p.accentWarm : p.stoneLight, 'rgba(10,12,20,0.6)', 1.4);
    if (st === 'snow_lantern') {
      drawPoly(sc, [[24, 33], [40, 21], [56, 33]], '#E8F9FF', null, 0);
    } else if (st === 'star_pillar' || st === 'ice_sconce') {
      sc.fillStyle = p.lanternCore;
      sc.beginPath(); sc.moveTo(40, 14); sc.lineTo(44, 24); sc.lineTo(54, 28); sc.lineTo(44, 32); sc.lineTo(40, 42); sc.lineTo(36, 32); sc.lineTo(26, 28); sc.lineTo(36, 24); sc.closePath(); sc.fill();
    }
    return s.canvas;
  }

  function bakeBannerProp(p) {
    var s = createDecorSurface(84, 110);
    var sc = s.ctx;
    if (!sc) return s.canvas;
    drawSoftShadow(sc, 36, 94, 22, 8, 0.34);
    // 底座
    drawPoly(sc, [[22, 94], [26, 84], [44, 84], [48, 94]], p.stoneDark, p.stoneLight, 1.2);
    // 旗杆与横梁
    sc.fillStyle = p.woodMain;
    sc.fillRect(33, 18, 4.5, 68);
    sc.fillStyle = p.bannerTrim;
    sc.fillRect(28, 25, 36, 3.5);
    // 杆顶矛尖/猫耳装饰
    drawPoly(sc, [[35, 8], [39, 19], [31, 19]], p.bannerTrim, 'rgba(10,12,20,0.5)', 1.0);
    // 旗面（燕尾战旗）
    drawPoly(sc, [[36, 29], [62, 29], [62, 74], [49, 66], [36, 76]], p.bannerCloth, p.bannerTrim, 1.6);
    // 旗面中纹章
    sc.fillStyle = p.bannerTrim;
    sc.beginPath();
    sc.moveTo(49, 38); sc.lineTo(56, 48); sc.lineTo(49, 58); sc.lineTo(42, 48); sc.closePath();
    sc.fill();
    return s.canvas;
  }

  function ensureStageDecorAtlas(stageEntry) {
    if (!stageEntry || !stageEntry.decorProfile) {
      return null;
    }
    var stageNum = stageEntry.stage || 1;
    var p = stageEntry.decorProfile;
    if (stageDecorAtlas && stageDecorAtlas.stage === stageNum && stageDecorAtlas.biomeId === p.biomeId) {
      return stageDecorAtlas;
    }
    releaseStageDecorAtlas();
    stageDecorAtlas = {
      stage: stageNum,
      biomeId: p.biomeId || ('stage_' + stageNum),
      profile: p,
      props: {
        groundA: bakeGroundDecalA(p),
        groundB: bakeGroundDecalB(p),
        foliage: bakeFoliageProp(p),
        rock: bakeRockProp(p),
        tree: bakeTreeProp(p),
        ruin: bakeRuinProp(p),
        lantern: bakeLanternProp(p),
        banner: bakeBannerProp(p)
      }
    };
    return stageDecorAtlas;
  }

  var DECOR_PROP_SLOTS = [
    'ruin', 'ruin',
    'tree', 'tree',
    'lantern', 'lantern',
    'banner', 'banner',
    'rock', 'rock',
    'foliage', 'foliage'
  ];

  function renderStageDecorLayer(c, state, stageEntry, viewLeft, viewTop, w, h) {
    var cfg = Game.CONFIG;
    var gcCfg = cfg.ARENA && cfg.ARENA.GROUND_CONTRAST;
    var sdCfg = gcCfg && gcCfg.STAGE_DECOR;
    if (!sdCfg || !sdCfg.ENABLED || !stageEntry || !stageEntry.decorProfile) {
      lastDecorDrawnProps = 0;
      lastDecorSkippedByPerf = 0;
      return;
    }
    var atlas = ensureStageDecorAtlas(stageEntry);
    if (!atlas || !atlas.props) {
      return;
    }
    var perfTier = frameCriticalLowPerf ? 3 : (frameSevereLowPerf ? 2 : (frameIsLowPerf ? 1 : 0));
    var tiers = sdCfg.PERF_TIERS || [];
    var tierCfg = tiers[perfTier] || tiers[0] || { keepRatio: 1, groundDecals: true, secondary: true, liveAccents: true, ambientMotes: true };
    lastDecorPerfTier = perfTier;
    lastDecorKeepRatio = tierCfg.keepRatio;

    var cellSz = sdCfg.CELL_SIZE || 212;
    var cMinX = Math.floor((viewLeft - cellSz) / cellSz);
    var cMaxX = Math.ceil((viewLeft + w + cellSz) / cellSz);
    var cMinY = Math.floor((viewTop - cellSz) / cellSz);
    var cMaxY = Math.ceil((viewTop + h + cellSz) / cellSz);
    var curStageN = stageEntry.stage || 1;
    var spawnClearR = sdCfg.SPAWN_CLEAR_RADIUS || 96;
    var spawnClearR2 = spawnClearR * spawnClearR;
    var dimMult = 1.0;
    if (frameHasDangerTelegraph) {
      dimMult *= (sdCfg.TELEGRAPH_DIM_MULT || 0.80);
    }
    if (state && state.boss && state.boss.active && !state.boss.defeated) {
      dimMult *= (sdCfg.BOSS_DIM_MULT || 0.88);
    }
    var decalAlpha = (sdCfg.GROUND_DECAL_ALPHA || 0.60) * dimMult;
    var propAlpha = (sdCfg.PROP_ALPHA || 0.80) * dimMult;
    var groundMod = sdCfg.GROUND_CHANCE_MOD || 6;
    var primaryMod = sdCfg.PRIMARY_CHANCE_MOD || 8;
    var secondaryMod = sdCfg.SECONDARY_CHANCE_MOD || 5;
    var nowAmb = (state && state.elapsedTime) || 0;
    var liveFreq = sdCfg.LIVE_ACCENT_FREQ || 2.6;
    var swayPx = sdCfg.BANNER_SWAY_PX || 4.5;
    var haloAlpha = (sdCfg.LANTERN_HALO_ALPHA || 0.22) * dimMult;
    var props = atlas.props;
    var prof = atlas.profile;

    var drawn = 0;
    var skippedPerf = 0;

    c.save();
    // Pass 1: 地面主题纹理贴花（铺在全部立体道具之下）
    if (tierCfg.groundDecals) {
      c.globalAlpha = decalAlpha;
      for (var gy = cMinY; gy <= cMaxY; gy++) {
        for (var gx = cMinX; gx <= cMaxX; gx++) {
          var gh = (((gx * 73856093) ^ (gy * 19349663) ^ (curStageN * 26544357)) >>> 0);
          if ((gh % 10) >= groundMod) continue;
          var gwx = (gx + 0.25 + ((gh >> 5) & 7) * 0.07) * cellSz;
          var gwy = (gy + 0.25 + ((gh >> 9) & 7) * 0.07) * cellSz;
          var gsx = gwx - viewLeft;
          var gsy = gwy - viewTop;
          if (gsx < -120 || gsx > w + 120 || gsy < -110 || gsy > h + 110) continue;
          var gImg = ((gh >> 13) & 1) === 0 ? props.groundA : props.groundB;
          if (gImg) {
            c.drawImage(gImg, gsx - gImg.width * 0.5, gsy - gImg.height * 0.5);
            drawn += 1;
          }
        }
      }
    }

    // Pass 2: 主题立体场景道具（草丛/岩石/树木/建筑残骸/灯笼/旗帜，3 档密度可控降载）
    c.globalAlpha = propAlpha;
    for (var pyi = cMinY; pyi <= cMaxY; pyi++) {
      for (var pxi = cMinX; pxi <= cMaxX; pxi++) {
        var ph = (((pxi * 73856093) ^ (pyi * 19349663) ^ (curStageN * 83492791)) >>> 0);
        if ((ph % 10) >= primaryMod) continue;
        var keepBucket = ((ph >> 4) % 100) / 100;
        if (keepBucket >= tierCfg.keepRatio) {
          skippedPerf += 1;
          continue;
        }
        var pwx = (pxi + 0.20 + ((ph >> 7) & 7) * 0.085) * cellSz;
        var pwy = (pyi + 0.20 + ((ph >> 11) & 7) * 0.085) * cellSz;
        var psx = pwx - viewLeft;
        var psy = pwy - viewTop;
        if (psx < -110 || psx > w + 110 || psy < -120 || psy > h + 120) continue;

        var slotKey = DECOR_PROP_SLOTS[(ph >> 15) % DECOR_PROP_SLOTS.length];
        if ((pwx * pwx + pwy * pwy) < spawnClearR2) {
          // 出生点核心区禁放大型高耸道具，保障开局主角清晰辨识
          if (slotKey !== 'foliage') continue;
        }
        var pImg = props[slotKey];
        if (pImg) {
          var drawX = psx - pImg.width * 0.5;
          var drawY = psy - pImg.height * 0.72;
          c.drawImage(pImg, drawX, drawY);
          drawn += 1;

          // 60fps 0 档轻动态呼吸：灯笼柔光脉动 / 旗帜末梢微风轻摆（无 shadowBlur）
          if (tierCfg.liveAccents) {
            if (slotKey === 'lantern') {
              var pulseL = 0.84 + 0.16 * Math.sin(nowAmb * liveFreq + (ph & 31));
              c.save();
              c.globalAlpha = haloAlpha * pulseL;
              c.fillStyle = prof.lanternGlow;
              c.beginPath();
              c.arc(psx, drawY + 46, 20 * pulseL, 0, TWO_PI);
              c.fill();
              c.restore();
            } else if (slotKey === 'banner') {
              var sway = Math.sin(nowAmb * liveFreq + (ph & 31)) * swayPx;
              c.save();
              c.globalAlpha = propAlpha * 0.86;
              c.strokeStyle = prof.bannerTrim;
              c.lineWidth = 1.8;
              c.lineCap = 'round';
              c.beginPath();
              c.moveTo(drawX + 62, drawY + 27);
              c.quadraticCurveTo(drawX + 70 + sway * 0.6, drawY + 38, drawX + 67 + sway, drawY + 51);
              c.stroke();
              c.restore();
            }
          }
        }

        // 0 档小型陪衬道具（草丛/碎石紧邻残骸或树木，形成自然群落层次）
        if (tierCfg.secondary && ((ph >> 19) % 10) < secondaryMod) {
          var subKey = ((ph >> 22) & 1) === 0 ? 'foliage' : 'rock';
          var subImg = props[subKey];
          if (subImg) {
            var dirSign = ((ph >> 23) & 1) === 0 ? 1 : -1;
            var sx2 = psx + dirSign * 54;
            var sy2 = psy + 22;
            if (sx2 > -80 && sx2 < w + 80 && sy2 > -80 && sy2 < h + 80) {
              c.drawImage(subImg, sx2 - subImg.width * 0.5, sy2 - subImg.height * 0.72);
              drawn += 1;
            }
          }
        }
      }
    }

    // 0 档桌面微光氛围浮尘（移动端与降载自动关闭）
    var dpCfg = gcCfg.DECOR_PATCHES;
    if (tierCfg.ambientMotes && !frameIsMobile && dpCfg) {
      var moteCnt = dpCfg.AMBIENT_MOTE_COUNT || 10;
      c.fillStyle = prof.lanternGlow || '#FFE09A';
      for (var mi = 0; mi < moteCnt; mi++) {
        var mSeed = mi * 137.5;
        var mx = (((mSeed * 19.3 - state.camera.x * 0.35 + nowAmb * (10 + (mi % 3) * 5)) % w) + w) % w;
        var my = (((mSeed * 31.7 - state.camera.y * 0.35 - nowAmb * (14 + (mi % 4) * 4)) % h) + h) % h;
        var mPulse = 0.55 + 0.45 * Math.sin(nowAmb * 2.6 + mi * 1.7);
        c.globalAlpha = (dpCfg.AMBIENT_MOTE_ALPHA || 0.34) * mPulse * dimMult;
        c.beginPath();
        c.arc(mx, my, 1.8 + (mi % 2) * 0.9, 0, TWO_PI);
        c.fill();
      }
    }

    c.restore();
    lastDecorDrawnProps = drawn;
    lastDecorSkippedByPerf = skippedPerf;
  }

  /**
   * 按当前关卡懒加载单张无缝地砖并缓存 CanvasPattern（切关时立即释放旧地砖缓存，防内存堆积）
   */
  function getMapTileEntry(tilePath, targetCtx) {
    if (!tilePath) {
      return null;
    }
    if (activeMapTilePath && activeMapTilePath !== tilePath) {
      evictUnusedMapTiles(tilePath);
    }
    activeMapTilePath = tilePath;

    var entry = mapTileCache[tilePath];
    if (!entry) {
      entry = {
        path: tilePath,
        img: new Image(),
        loaded: false,
        failed: false,
        retryCount: 0,
        bakedCanvas: null,
        pattern: null,
        patternCtx: null
      };
      (function (slot) {
        function buildMottledTileCanvas(img) {
          // v2.6 一次性离屏烘焙 2x2 场地明暗斑块（零每帧开销，消除纯平铺单调感）
          try {
            var tw = img.naturalWidth || 256;
            var th = img.naturalHeight || 256;
            var bw = tw * 2;
            var bh = th * 2;
            var bc = document.createElement('canvas');
            bc.width = bw;
            bc.height = bh;
            var bctx = bc.getContext('2d');
            if (!bctx) return img;
            bctx.drawImage(img, 0, 0, tw, th);
            bctx.drawImage(img, tw, 0, tw, th);
            bctx.drawImage(img, 0, th, tw, th);
            bctx.drawImage(img, tw, th, tw, th);
            // 柔和暗影斑块与暖微光石板斑块（低频环境层次，不影响主角/红线对比度）
            var darkGrad = bctx.createRadialGradient(bw * 0.28, bh * 0.30, 8, bw * 0.28, bh * 0.30, tw * 0.72);
            darkGrad.addColorStop(0, 'rgba(4, 6, 12, 0.22)');
            darkGrad.addColorStop(1, 'rgba(4, 6, 12, 0)');
            bctx.fillStyle = darkGrad;
            bctx.fillRect(0, 0, bw, bh);
            var lightGrad = bctx.createRadialGradient(bw * 0.76, bh * 0.72, 6, bw * 0.76, bh * 0.72, tw * 0.65);
            lightGrad.addColorStop(0, 'rgba(255, 236, 200, 0.065)');
            lightGrad.addColorStop(1, 'rgba(255, 236, 200, 0)');
            bctx.fillStyle = lightGrad;
            bctx.fillRect(0, 0, bw, bh);
            return bc;
          } catch (errM) {
            return img;
          }
        }
        slot.img.onload = function () {
          if (mapTileCache[slot.path] !== slot) {
            return;
          }
          if (slot.img && slot.img.naturalWidth > 0 && slot.img.naturalHeight > 0) {
            slot.loaded = true;
            slot.bakedCanvas = buildMottledTileCanvas(slot.img);
            if (ctx && ctx.createPattern) {
              slot.pattern = ctx.createPattern(slot.bakedCanvas || slot.img, 'repeat');
              slot.patternCtx = ctx;
            }
            if (Game.Main && Game.Main.requestRedraw) {
              Game.Main.requestRedraw();
            }
          }
        };
        slot.img.onerror = function () {
          if (mapTileCache[slot.path] !== slot) {
            return;
          }
          if (slot.retryCount < 2) {
            slot.retryCount += 1;
            var retryPath = slot.path + (slot.path.indexOf('?') >= 0 ? '&r=' : '?r=') + slot.retryCount;
            window.setTimeout(function () {
              if (mapTileCache[slot.path] === slot && !slot.loaded && !slot.failed && slot.img) {
                slot.img.src = retryPath;
              }
            }, 700 * slot.retryCount);
            return;
          }
          slot.failed = true;
        };
      })(entry);
      entry.img.src = tilePath;
      mapTileCache[tilePath] = entry;
    }

    if (entry.loaded && !entry.failed && targetCtx && targetCtx.createPattern && (!entry.pattern || entry.patternCtx !== targetCtx)) {
      entry.pattern = targetCtx.createPattern(entry.bakedCanvas || entry.img, 'repeat');
      entry.patternCtx = targetCtx;
    }
    return entry;
  }

  function prepareStageMapTile(stageNum) {
    var stages = (Game.CONFIG && Game.CONFIG.STAGES) || [];
    var idx = (stageNum || 1) - 1;
    if (idx < 0) idx = 0;
    if (idx >= stages.length) idx = stages.length - 1;
    var stageEntry = stages[idx];
    var tilePath = stageEntry && stageEntry.mapTile;
    if (!tilePath) {
      evictUnusedMapTiles('');
      activeMapTilePath = '';
      return null;
    }
    evictUnusedMapTiles(tilePath);
    ensureStageDecorAtlas(stageEntry);
    return getMapTileEntry(tilePath, ctx);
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

    // 一次性离屏预烘焙暗角层（半分辨率平滑拉伸，消除每帧全屏径向渐变逐像素计算开销）
    vignetteCanvas = null;
    try {
      var vigW = Math.max(1, Math.round(w * 0.5));
      var vigH = Math.max(1, Math.round(h * 0.5));
      var vOff = document.createElement('canvas');
      vOff.width = vigW;
      vOff.height = vigH;
      var vc = vOff.getContext('2d');
      var vcx = vigW * 0.5;
      var vcy = vigH * 0.5;
      var vMaxR = Math.hypot(vcx, vcy);
      var vg = vc.createRadialGradient(
        vcx, vcy, vMaxR * arena.VIGNETTE_INNER_RATIO,
        vcx, vcy, vMaxR * arena.VIGNETTE_OUTER_RATIO
      );
      vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vg.addColorStop(1, arena.VIGNETTE_EDGE_COLOR);
      vc.fillStyle = vg;
      vc.fillRect(0, 0, vigW, vigH);
      vignetteCanvas = vOff;
    } catch (err) {
      vignetteCanvas = null;
    }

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
    warmCatAuraGradient.addColorStop(1, 'rgba(255, 198, 86, 0)');

    // v2.23 P1-3：Lv.10/Lv.15 战神终阶高对比深色衬底盘（绘于第 7 层主角背后、第 4~6 层怪潮与技能之上，瞬间将终阶主角从怪海中托出）
    heroBackdropGradient = ctx.createRadialGradient(0, 0, 0.14, 0, 0, 1);
    heroBackdropGradient.addColorStop(0, 'rgba(8, 10, 22, 0.56)');
    heroBackdropGradient.addColorStop(0.62, 'rgba(10, 12, 26, 0.30)');
    heroBackdropGradient.addColorStop(1, 'rgba(8, 10, 22, 0)');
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

  function buildDriedFishSprite() {
    var fishCfg = Game.CONFIG.POTION && Game.CONFIG.POTION.LOW_HP_FISH_DROP;
    var fv = fishCfg && fishCfg.VISUAL ? fishCfg.VISUAL : {
      WIDTH: 22,
      HEIGHT: 13,
      SPRITE_SCALE: 2,
      BODY_COLOR: '#FFAD42',
      HIGHLIGHT_COLOR: '#FFF1B8',
      RIM_COLOR: '#6E3208',
      TAIL_COLOR: '#F07E26',
      EYE_COLOR: '#24120A',
      GLOW_COLOR: 'rgba(255, 206, 98, 0.44)'
    };
    var scale = fv.SPRITE_SCALE || 2;
    var logicalSize = Math.ceil(Math.max(fv.WIDTH, fv.HEIGHT) + 18);
    var off = document.createElement('canvas');
    off.width = Math.ceil(logicalSize * scale);
    off.height = Math.ceil(logicalSize * scale);
    var c = off.getContext('2d');
    c.scale(scale, scale);

    var cx = logicalSize * 0.5;
    var cy = logicalSize * 0.5;
    var rx = fv.WIDTH * 0.38;
    var ry = fv.HEIGHT * 0.44;

    // 柔和暖金外光晕（零 shadowBlur）
    c.fillStyle = fv.GLOW_COLOR;
    c.beginPath();
    c.arc(cx, cy, fv.WIDTH * 0.64, 0, TWO_PI);
    c.fill();

    // 鱼尾（左侧分叉小尾鳍）
    c.fillStyle = fv.TAIL_COLOR;
    c.strokeStyle = fv.RIM_COLOR;
    c.lineWidth = 1.6;
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(cx - rx * 0.65, cy);
    c.lineTo(cx - rx * 1.48, cy - ry * 0.85);
    c.lineTo(cx - rx * 1.18, cy);
    c.lineTo(cx - rx * 1.48, cy + ry * 0.85);
    c.closePath();
    c.fill();
    c.stroke();

    // 圆润金黄烤小鱼干身体
    c.fillStyle = fv.BODY_COLOR;
    c.beginPath();
    c.ellipse(cx + 1.5, cy, rx, ry, 0, 0, TWO_PI);
    c.fill();
    c.stroke();

    // 鱼背金白高光与烤纹
    c.fillStyle = fv.HIGHLIGHT_COLOR;
    c.beginPath();
    c.ellipse(cx + 1.2, cy - ry * 0.34, rx * 0.56, ry * 0.24, -0.1, 0, TWO_PI);
    c.fill();

    // 小鱼眼
    c.fillStyle = fv.EYE_COLOR;
    c.beginPath();
    c.arc(cx + rx * 0.58, cy - ry * 0.14, 1.4, 0, TWO_PI);
    c.fill();

    driedFishSprite = {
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

  function isMobileTouchDevice() {
    if (typeof window === 'undefined') {
      return false;
    }
    var cfg = Game.CONFIG.CANVAS;
    var shortEdgeMax = (cfg && cfg.MOBILE_MAX_SHORT_EDGE) || 900;
    var coarse = false;
    try {
      coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    } catch (err) {
      coarse = false;
    }
    var hasTouch = 'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
    var shortEdge = Math.min(window.innerWidth || 9999, window.innerHeight || 9999);
    return coarse || (hasTouch && shortEdge <= shortEdgeMax);
  }

  function resizeCanvas() {
    if (!canvas) {
      return;
    }
    var cfg = Game.CONFIG.CANVAS;
    var designW = cfg.DESIGN_WIDTH;
    var designH = cfg.DESIGN_HEIGHT;
    var targetAspect = designW / designH;

    var vv = window.visualViewport;
    var winW = (vv && vv.width > 0) ? Math.floor(vv.width) : window.innerWidth;
    var winH = (vv && vv.height > 0) ? Math.floor(vv.height) : window.innerHeight;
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

    var baseMaxCap = isMobileTouchDevice() && cfg.MOBILE_MAX_DPR ? cfg.MOBILE_MAX_DPR : (cfg.MAX_DPR || 1.5);
    var effectiveCap = dprCapOverride !== null ? Math.min(baseMaxCap, dprCapOverride) : baseMaxCap;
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

  function getActiveStageEntry(state) {
    var stages = Game.CONFIG.STAGES;
    if (stages && stages.length > 0 && state && state.meta) {
      var idx = (state.meta.currentStage || 1) - 1;
      if (idx < 0) idx = 0;
      if (idx >= stages.length) idx = stages.length - 1;
      return stages[idx] || null;
    }
    return stages && stages.length > 0 ? stages[0] : null;
  }

  function getActiveArenaTheme(state) {
    var cfg = Game.CONFIG;
    var stageEntry = getActiveStageEntry(state);
    if (stageEntry && stageEntry.theme) {
      return stageEntry.theme;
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

  // ---- 第 1 层：当前关卡无缝地砖懒加载平铺（加载完成前用深色竞技场网格无缝兜底） ----
  function renderLayer1Background(c, state) {
    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var arena = cfg.ARENA;
    var stageEntry = getActiveStageEntry(state);
    var theme = getActiveArenaTheme(state);
    var tilePath = stageEntry && stageEntry.mapTile;
    var tileEntry = tilePath ? getMapTileEntry(tilePath, c) : null;

    if (tileEntry && tileEntry.loaded && !tileEntry.failed && tileEntry.pattern) {
      var tileW = tileEntry.img.naturalWidth || arena.MAP_TILE_SIZE || 256;
      var tileH = tileEntry.img.naturalHeight || arena.MAP_TILE_SIZE || 256;
      var pad = arena.MAP_TILE_BLEED_PADDING || 32;
      var viewLeftP = state.camera.x - w * 0.5;
      var viewTopP = state.camera.y - h * 0.5;
      var offX = -(((viewLeftP % tileW) + tileW) % tileW);
      var offY = -(((viewTopP % tileH) + tileH) % tileH);

      c.save();
      c.translate(offX, offY);
      if (arena.MAP_TILE_ALPHA !== undefined && arena.MAP_TILE_ALPHA < 1) {
        c.globalAlpha = arena.MAP_TILE_ALPHA;
      }
      c.fillStyle = tileEntry.pattern;
      c.fillRect(-pad - offX, -pad - offY, w + pad * 2, h + pad * 2);
      c.restore();

      // v2.24 P2-3：全 10 关专属地面关卡色调（floorTone 逐关区分）+ 雕纹石阵/微光火盆/氛围光尘（零 shadowBlur）
      var gcCfg = arena.GROUND_CONTRAST;
      var curStageN = (stageEntry && stageEntry.stage) || (state && state.meta && state.meta.currentStage) || 1;
      var enemyThemeKey = (stageEntry && stageEntry.enemyTheme) || 'shadow';
      var stageTone = (stageEntry && stageEntry.floorTone) || null;
      if (gcCfg) {
        var isFurnace = gcCfg.FURNACE_STAGES && gcCfg.FURNACE_STAGES.indexOf(curStageN) !== -1;
        var liftColor = (stageTone && stageTone.liftColor) || gcCfg.VEIL_COLOR;
        if (!stageTone) {
          if (isFurnace && gcCfg.FURNACE_LIFT_COLOR) {
            liftColor = gcCfg.FURNACE_LIFT_COLOR;
          } else if (enemyThemeKey === 'poison' && gcCfg.POISON_LIFT_COLOR) {
            liftColor = gcCfg.POISON_LIFT_COLOR;
          } else if (enemyThemeKey === 'crimson' && gcCfg.CRIMSON_LIFT_COLOR) {
            liftColor = gcCfg.CRIMSON_LIFT_COLOR;
          } else if (enemyThemeKey === 'frost' && gcCfg.FROST_LIFT_COLOR) {
            liftColor = gcCfg.FROST_LIFT_COLOR;
          } else if (enemyThemeKey === 'void' && gcCfg.VOID_LIFT_COLOR) {
            liftColor = gcCfg.VOID_LIFT_COLOR;
          }
        }
        if (liftColor) {
          c.fillStyle = liftColor;
          c.fillRect(-pad, -pad, w + pad * 2, h + pad * 2);
        }

        // v2.26 全 10 关主题程序化场景装饰（地面纹理/草丛/岩石/树木/建筑残骸/灯笼/旗帜，离屏图章缓存 + 3 档性能降载）
        renderStageDecorLayer(c, state, stageEntry, viewLeftP, viewTopP, w, h);
      }

      var skipVig = !!(
        state &&
        state.perf &&
        (state.perf.lowPerfMode || state.perf.ultraDensityMode || (state.perf.isMobile && state.perf.highDensityMode))
      );
      if (!skipVig) {
        if (vignetteCanvas) {
          c.drawImage(vignetteCanvas, 0, 0, w, h);
        } else if (vignetteGradient) {
          c.fillStyle = vignetteGradient;
          c.fillRect(0, 0, w, h);
        }
      }
      return;
    }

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

    // 兜底网格背景上同样渲染当前关卡主题程序化装饰
    renderStageDecorLayer(c, state, stageEntry, viewLeft, viewTop, w, h);

    if (!(state && state.perf && (state.perf.lowPerfMode || state.perf.ultraDensityMode))) {
      if (vignetteCanvas) {
        c.drawImage(vignetteCanvas, 0, 0, w, h);
      } else if (vignetteGradient) {
        c.fillStyle = vignetteGradient;
        c.fillRect(0, 0, w, h);
      }
    }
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

    // 2a-2. 地面回血药与低血回血小鱼干掉落（走对象池，带轻微漂浮呼吸效果）
    var potionPool = Game.Combat.getPotionPool ? Game.Combat.getPotionPool() : null;
    if (potionPool && potionPool.activeCount > 0 && potionSprite) {
      var pBobAmp = cfg.POTION.BOB_AMP;
      var pItems = potionPool.items;
      var pCount = potionPool.activeCount;

      for (var pIdx = 0; pIdx < pCount; pIdx++) {
        var ptn = pItems[pIdx];
        var px = ptn.x - viewLeft;
        var py = ptn.y - viewTop;
        if (px < -32 || px > w + 32 || py < -32 || py > h + 32) {
          continue;
        }
        var pDrawY = ptn.magnetState === 0 ? py - Math.sin(ptn.bobPhase) * pBobAmp : py;
        var spriteObj = ptn.kind === 'fish' && driedFishSprite ? driedFishSprite : potionSprite;
        var sHalf = spriteObj.size * 0.5;
        c.drawImage(spriteObj.canvas, px - sHalf, pDrawY - sHalf, spriteObj.size, spriteObj.size);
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

        // 脚底金色脉动指引光环（武器强化应急宝箱额外叠加橙红双圈醒目提示）
        var isRescueChest = ch.kind === 'weapon_rescue';
        c.strokeStyle = isRescueChest ? 'rgba(255, 138, 42, 0.96)' : cCfg.VISUAL.RING_COLOR;
        c.lineWidth = isRescueChest ? 3.0 : 2.2;
        c.beginPath();
        c.ellipse(cx, cy + 12, (isRescueChest ? 26 : 22) * pulse, (isRescueChest ? 12 : 10) * pulse, 0, 0, TWO_PI);
        c.stroke();
        if (isRescueChest) {
          c.strokeStyle = 'rgba(255, 232, 128, 0.88)';
          c.lineWidth = 1.6;
          c.beginPath();
          c.ellipse(cx, cy + 12, 33 * pulse, 15 * pulse, 0, 0, TWO_PI);
          c.stroke();
        }

        var sq = (hop - 0.5) * 0.12;
        var drawW = chestSprite.size * (1 - sq);
        var drawH = chestSprite.size * (1 + sq);
        c.drawImage(chestSprite.canvas, cx - drawW * 0.5, cDrawY - drawH * 0.5, drawW, drawH);
      }
      c.restore();
    }
  }

  // ---- 辅助：第 3 层持久地面区域池渲染（Lv.4~5 满级地面 DoT 压低至 0.35~0.42 + 靠近 Boss 自动降透明防遮挡） ----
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

    var baseFrostArrAlpha = zoneVis.FROST_ARRAY_ALPHA || 0.42;
    var baseFrostSpikeAlpha = zoneVis.FROST_SPIKE_ALPHA || 0.45;
    var baseLavaCraterAlpha = zoneVis.LAVA_CRATER_ALPHA || 0.44;
    var baseFireBlazeAlpha = zoneVis.FIRE_BLAZE_ALPHA || 0.41;
    var baseLightCraterAlpha = zoneVis.LIGHTNING_CRATER_ALPHA || 0.44;
    var baseElecRingAlpha = zoneVis.ELECTRIC_RING_ALPHA || 0.42;

    var highFrostArrAlpha = zoneVis.HIGH_LV_FROST_ARRAY_ALPHA || 0.37;
    var highFrostSpikeAlpha = zoneVis.HIGH_LV_FROST_SPIKE_ALPHA || 0.42;
    var highLavaCraterAlpha = zoneVis.HIGH_LV_LAVA_CRATER_ALPHA || 0.40;
    var highFireBlazeAlpha = zoneVis.HIGH_LV_FIRE_BLAZE_ALPHA || 0.36;
    var highLightCraterAlpha = zoneVis.HIGH_LV_LIGHTNING_CRATER_ALPHA || 0.40;
    var highElecRingAlpha = zoneVis.HIGH_LV_ELECTRIC_RING_ALPHA || 0.38;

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
    var hdCfg = cfg.HIGH_DENSITY_GUARD || {};
    var skipZoneLighter = !!(
      hdCfg.MOBILE_SKIP_ZONE_LIGHTER &&
      (frameIsMobile || frameIsLowPerf || frameSevereLowPerf)
    );
    var maxVisibleTex = frameSevereLowPerf
      ? (hdCfg.SEVERE_GROUND_ZONE_MAX_VISIBLE || 3)
      : (frameUltraDensity
        ? (hdCfg.ULTRA_GROUND_ZONE_MAX_VISIBLE || 5)
        : (frameHighDensity ? (hdCfg.GROUND_ZONE_MAX_VISIBLE || 6) : 9999));
    if (frameIsMobile && (frameHighDensity || frameIsLowPerf) && hdCfg.MOBILE_GROUND_ZONE_MAX_VISIBLE > 0) {
      maxVisibleTex = Math.min(maxVisibleTex, hdCfg.MOBILE_GROUND_ZONE_MAX_VISIBLE);
    }
    // v2.18.1：全性能档位（含 <30 FPS 3 档流畅降载）均保留冰锥/冰阵/火焰/电圈/青莲实图质感（3 档仅减冰锥至 4 簇并走 source-over 省填充率）
    var useLightweightZone = false;
    var highDensitySpikeCap = (zoneVis && zoneVis.HIGH_DENSITY_ICE_SPIKE_CAP) || 7;
    var compactSpikeCap = (zoneVis && zoneVis.COMPACT_ICE_SPIKE_CAP) || 5;
    var criticalSpikeCap = (zoneVis && zoneVis.CRITICAL_ICE_SPIKE_CAP) || 4;

    // 按最新生成顺序排序，并优先保证每种已激活元素（冰/火/雷/青莲）至少展示 1 个主区域
    var orderLen = count < sortedZoneIndices.length ? count : sortedZoneIndices.length;
    for (var oi = 0; oi < orderLen; oi++) {
      sortedZoneIndices[oi] = oi;
    }
    if (orderLen > 1) {
      for (var si = 1; si < orderLen; si++) {
        var keyIdx = sortedZoneIndices[si];
        var keyOrder = items[keyIdx].spawnOrder || 0;
        var sj = si - 1;
        while (sj >= 0 && (items[sortedZoneIndices[sj]].spawnOrder || 0) < keyOrder) {
          sortedZoneIndices[sj + 1] = sortedZoneIndices[sj];
          sj -= 1;
        }
        sortedZoneIndices[sj + 1] = keyIdx;
      }
      // 跨元素公平优先：把每种元素的最新 1 个区域提到队列最前，防止某一元素多发把冰锥/电圈挤出可见上限
      if (orderLen > maxVisibleTex) {
        var seenFrost = false;
        var seenFire = false;
        var seenElec = false;
        var seenLotus = false;
        var writePos = 0;
        for (var pk = 0; pk < orderLen; pk++) {
          var candIdx = sortedZoneIndices[pk];
          var ck = items[candIdx].kind;
          var isFirstOfKind = false;
          if (ck === 'frost' && !seenFrost) { seenFrost = true; isFirstOfKind = true; }
          else if (ck === 'fire' && !seenFire) { seenFire = true; isFirstOfKind = true; }
          else if (ck === 'electric' && !seenElec) { seenElec = true; isFirstOfKind = true; }
          else if (ck === 'lotus' && !seenLotus) { seenLotus = true; isFirstOfKind = true; }
          if (isFirstOfKind && pk > writePos) {
            for (var sh = pk; sh > writePos; sh--) {
              sortedZoneIndices[sh] = sortedZoneIndices[sh - 1];
            }
            sortedZoneIndices[writePos] = candIdx;
            writePos += 1;
          } else if (isFirstOfKind) {
            writePos += 1;
          }
        }
      }
    }

    c.save();
    for (var i = 0; i < orderLen; i++) {
      if (frameGroundZoneTextures >= maxVisibleTex) {
        break;
      }
      var z = items[sortedZoneIndices[i]];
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

      var isHighLv = (z.level || 3) >= 4;
      var dotDenseMult = ((frameUltraDensity || (state && state.perf && state.perf.lowPerfMode))
        ? ((zoneVis && zoneVis.ULTRA_ALPHA_MULT) || 0.84)
        : 1.0) * frameVfxOpacityMult;
      var frostArrAlpha = (isHighLv ? highFrostArrAlpha : baseFrostArrAlpha) * dotDenseMult;
      var frostSpikeAlpha = (isHighLv ? highFrostSpikeAlpha : baseFrostSpikeAlpha) * dotDenseMult;
      var lavaCraterAlpha = (isHighLv ? highLavaCraterAlpha : baseLavaCraterAlpha) * dotDenseMult;
      var fireBlazeAlpha = (isHighLv ? highFireBlazeAlpha : baseFireBlazeAlpha) * dotDenseMult;
      var lightCraterAlpha = (isHighLv ? highLightCraterAlpha : baseLightCraterAlpha) * dotDenseMult;
      var elecRingAlpha = (isHighLv ? highElecRingAlpha : baseElecRingAlpha) * dotDenseMult;

      // 地面特效位于 Boss 碰撞半径附近时温和降透明，兼顾 Boss 清晰轮廓与技能地面视觉反馈
      if (activeBoss) {
        var bdx = z.x - activeBoss.x;
        var bdy = z.y - activeBoss.y;
        var nearDist = bossDimRadiusBase + r * 0.45;
        if (bdx * bdx + bdy * bdy <= nearDist * nearDist) {
          alpha *= bossDimAlphaMult;
        }
      }

      if (z.kind === 'frost') {
        // 1. 发光极寒霜裂法阵地表（v2.18：常态/移动端/1~2 档全保留实图法阵，仅 <30 FPS 3 档极速降载绘高清矢量冰环）
        var arrSize = r * 2.12;
        if (imgFrostArr && !useLightweightZone) {
          c.save();
          if (skipZoneLighter) { c.globalCompositeOperation = 'source-over'; } else { setLighterWithBudget(c); }
          c.globalAlpha = alpha * frostArrAlpha;
          c.translate(sx, sy);
          c.rotate(z.rot);
          c.drawImage(imgFrostArr, -arrSize * 0.5, -arrSize * 0.5, arrSize, arrSize);
          c.restore();
        } else {
          c.save();
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = alpha * 0.26;
          c.fillStyle = '#48C8FF';
          c.beginPath();
          c.arc(sx, sy, r * 0.96, 0, TWO_PI);
          c.fill();
          c.globalAlpha = alpha * 0.72;
          c.strokeStyle = frostCfg.maxArrayMidColor;
          c.lineWidth = 3.0;
          c.beginPath();
          c.arc(sx, sy, r * 0.96, 0, TWO_PI);
          c.stroke();
          c.restore();
        }

        // 2. 密集立体冰锥簇破土而出（v2.18.1：即便 3 档降载也均匀抽样保 4 簇，绝不整批清零）
        var rawSpikeCount = z.iceSpikeCount || 0;
        var spCap = frameCriticalLowPerf
          ? criticalSpikeCap
          : ((frameIsMobile || frameUltraDensity || frameIsLowPerf || frameSevereLowPerf)
            ? compactSpikeCap
            : (frameHighDensity ? highDensitySpikeCap : rawSpikeCount));
        var spDrawCount = rawSpikeCount < spCap ? rawSpikeCount : spCap;
        if (spDrawCount > 0 && (imgIce1 || imgIce2)) {
          c.save();
          c.globalCompositeOperation = 'source-over';
          for (var s = 0; s < spDrawCount; s++) {
            var spIdx = spDrawCount < rawSpikeCount ? Math.floor((s * rawSpikeCount) / spDrawCount) : s;
            var sk = z.iceSpikes[spIdx];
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
        frameGroundZoneTextures += 1;
      } else if (z.kind === 'fire') {
        // 1. 熔岩焦黑凹坑（非 3 档极限降载时作为火海底层铺底，且不重复消耗主区域贴图配额）
        if (!frameCriticalLowPerf && (!frameUltraDensity || !imgFireBlaze)) {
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
        }

        // 2. 烈焰灼烧火海（v2.18：常态/移动端/1~2 档全保留实图翻滚火海，仅 <30 FPS 3 档极速降载绘高清红橙火环）
        if (imgFireBlaze && !useLightweightZone) {
          var flicker = 1 + Math.sin(z.timer * 16 + z.seed) * 0.065;
          var swayX = Math.sin(z.timer * 11 + z.seed * 0.7) * 3.2;
          var blazeW = r * 2.04 * (0.96 + 0.06 * flicker);
          var blazeH = blazeW * (imgFireBlaze.naturalHeight / imgFireBlaze.naturalWidth) * flicker;
          c.save();
          if (skipZoneLighter) { c.globalCompositeOperation = 'source-over'; } else { setLighterWithBudget(c); }
          c.globalAlpha = alpha * fireBlazeAlpha * (0.90 + 0.10 * Math.sin(z.timer * 21 + z.seed));
          c.translate(sx + swayX, sy + r * 0.28);
          c.drawImage(imgFireBlaze, -blazeW * 0.5, -blazeH * 0.78, blazeW, blazeH);
          c.restore();
        } else {
          c.save();
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = alpha * 0.26;
          c.fillStyle = '#FF6224';
          c.beginPath();
          c.arc(sx, sy, r * 0.92, 0, TWO_PI);
          c.fill();
          c.globalAlpha = alpha * 0.72;
          c.strokeStyle = '#FF9A3C';
          c.lineWidth = 3.0;
          c.beginPath();
          c.arc(sx, sy, r * 0.92, 0, TWO_PI);
          c.stroke();
          c.restore();
        }
        frameGroundZoneTextures += 1;
      } else if (z.kind === 'electric') {
        // 1. 雷击焦黑凹坑（非 3 档极限降载时作为电圈底层铺底，且不重复消耗主区域贴图配额）
        if (!frameCriticalLowPerf && (!frameUltraDensity || !imgElecRing)) {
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
        }

        // 2. 感电雷纹电网（v2.18：常态/移动端/1~2 档全保留实图电圈，仅 <30 FPS 3 档极速降载绘高清电环）
        if (imgElecRing && !useLightweightZone) {
          var elecPulse = 0.85 + 0.15 * Math.sin(z.timer * 38 + z.seed);
          var ringW = r * 2.18 * (0.97 + 0.04 * elecPulse);
          var ringH = ringW * (imgElecRing.naturalHeight / imgElecRing.naturalWidth);
          c.save();
          if (skipZoneLighter) { c.globalCompositeOperation = 'source-over'; } else { setLighterWithBudget(c); }
          c.globalAlpha = alpha * elecRingAlpha * elecPulse;
          c.translate(sx, sy);
          c.rotate(z.rot);
          c.drawImage(imgElecRing, -ringW * 0.5, -ringH * 0.5, ringW, ringH);
          c.restore();
        } else {
          c.save();
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = alpha * 0.24;
          c.fillStyle = '#56C8FF';
          c.beginPath();
          c.arc(sx, sy, r * 0.94, 0, TWO_PI);
          c.fill();
          c.globalAlpha = alpha * 0.74;
          c.strokeStyle = '#8CF2FF';
          c.lineWidth = 2.8;
          c.beginPath();
          c.arc(sx, sy, r * 0.94, 0, TWO_PI);
          c.stroke();
          c.restore();
        }
        frameGroundZoneTextures += 1;
      } else if (z.kind === 'lotus') {
        // v2.24 幽冥青莲阵：分层透明翡翠金边仙莲玄阵（让位于敌方与预警线）
        var lCfg = cfg.WEAPONS.jadeLotus || {};
        var lotusBaseA = z.isMax ? ((zoneVis && zoneVis.LOTUS_MAX_ALPHA) || 0.46) : ((zoneVis && zoneVis.LOTUS_ALPHA) || 0.40);
        c.save();
        if (skipZoneLighter) { c.globalCompositeOperation = 'source-over'; } else { setLighterWithBudget(c); }
        c.globalAlpha = alpha * lotusBaseA * dotDenseMult;
        c.translate(sx, sy);
        c.rotate(z.rot || 0);
        if (useLightweightZone) {
          c.strokeStyle = lCfg.petalStroke || '#7CFFD0';
          c.lineWidth = 2.8;
          c.beginPath();
          c.arc(0, 0, r * 0.92, 0, TWO_PI);
          c.stroke();
        } else {
          c.fillStyle = lCfg.petalColor || 'rgba(54, 232, 162, 0.46)';
          c.strokeStyle = lCfg.petalStroke || 'rgba(186, 255, 224, 0.88)';
          c.lineWidth = z.isMax ? 2.1 : 1.6;
          var petals = z.isMax ? 8 : 6;
          for (var lp = 0; lp < petals; lp++) {
            var pa = (TWO_PI * lp) / petals;
            c.save();
            c.rotate(pa);
            c.beginPath();
            c.moveTo(0, -r * 0.14);
            c.quadraticCurveTo(r * 0.36, -r * 0.56, 0, -r * 0.96);
            c.quadraticCurveTo(-r * 0.36, -r * 0.56, 0, -r * 0.14);
            c.closePath();
            c.fill();
            c.stroke();
            c.restore();
          }
          c.strokeStyle = lCfg.goldTrimColor || 'rgba(255, 224, 118, 0.86)';
          c.lineWidth = 2.0;
          c.beginPath();
          c.arc(0, 0, r * 0.95, 0, TWO_PI);
          c.stroke();
          c.beginPath();
          c.arc(0, 0, r * 0.34, 0, TWO_PI);
          c.stroke();
        }
        c.restore();
        frameGroundZoneTextures += 1;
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
    var skipOuterGlow = isOuterGlowSkipped(state);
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

        var effAlpha = invT * (g.kind === 'bossAuraBurst' ? 1 : frameVfxOpacityMult);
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

          // 2. 切换 lighter 叠光渲染极寒法阵与薄环（受单帧 lighter 预算约束）
          setLighterWithBudget(c);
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
        } else if (g.kind === 'lotusBlast') {
          var lProg = Math.min(1, g.timer / Math.max(0.01, g.duration));
          var lRad = g.maxRadius * (0.28 + 0.72 * lProg);
          c.save();
          setLighterWithBudget(c);
          c.globalAlpha = (1 - lProg) * (g.isMax ? 0.82 : 0.68);
          c.strokeStyle = '#6EFFC4';
          c.lineWidth = g.isMax ? 4.2 : 3.0;
          c.beginPath();
          c.arc(sx, sy, lRad, 0, TWO_PI);
          c.stroke();
          c.strokeStyle = '#FFE278';
          c.lineWidth = 1.6;
          c.beginPath();
          c.arc(sx, sy, lRad * 0.74, 0, TWO_PI);
          c.stroke();
          c.restore();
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
          setLighterWithBudget(c);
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
          setLighterWithBudget(c);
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
          setLighterWithBudget(c);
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
          setLighterWithBudget(c);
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
          setLighterWithBudget(c);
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
          setLighterWithBudget(c);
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
          // v2.20 皮肤专属大招清波升级：高清建模武器齐射 + Lv.15 战神终阶神芒/双环阵图（通透不遮挡 22px 受击圈与敌方预警，零 shadowBlur）
          var uStyle = g.ultStyle || 'default';
          var uSkinId = g.skinId || 'default';
          var uStage = g.heroStage || 0;
          var isLv15Ult = uStage >= 3;
          var uWpnTier = uStage >= 3 ? 2 : (uStage === 2 ? 1 : 0);
          var uVariants = ultCfg.SKIN_VARIANTS || {};
          var vSpec = uVariants[uStyle] || uVariants.default || {
            glow: ultCfg.WAVE_GLOW_COLOR,
            outer: ultCfg.WAVE_OUTER_COLOR,
            inner: ultCfg.WAVE_INNER_COLOR,
            core: ultCfg.WAVE_WHITE_EDGE_COLOR,
            fill: 'rgba(255, 208, 86, 0.10)',
            rayColor: 'rgba(255, 224, 118, 0.24)',
            lv15Accent: '#78ECFF'
          };
          var volleyCfg = ultCfg.WEAPON_VOLLEY || {};
          var lv15Cfg = ultCfg.LV15_ENHANCE || {};
          var waveR = g.maxRadius * ease;

          // 0. 极通透范围底晕（v2.24 P1-2：按特效透明度分层限幅，绝不遮挡敌方剪影与预警红线）
          var vfxLayerCfgU = cfg.VFX_LAYER_OPACITY || {};
          var ultFillCap = vfxLayerCfgU.ULT_FILL_ALPHA_CAP || 0.50;
          var ultRayCap = vfxLayerCfgU.ULT_RAY_ALPHA_CAP || 0.56;
          var ultArrCap = vfxLayerCfgU.ULT_ARRAY_ALPHA_CAP || 0.74;
          if (!frameSevereLowPerf && vSpec.fill) {
            c.save();
            c.globalCompositeOperation = 'source-over';
            c.globalAlpha = invT * ultFillCap * frameVfxOpacityMult;
            c.fillStyle = vSpec.fill;
            c.beginPath();
            c.arc(sx, sy, waveR, 0, TWO_PI);
            c.fill();
            c.restore();
          }

          setLighterWithBudget(c);

          var arrayExpand = t < 0.25 ? t / 0.25 : 1;
          var arrEase = 1 - (1 - arrayExpand) * (1 - arrayExpand);
          var arrR = (ultCfg.ARRAY_MAX_RADIUS || 165) * (0.28 + 0.72 * arrEase) * (isLv15Ult ? 1.12 : 1.0);
          var arrRot = t * (ultCfg.ARRAY_ROT_SPEED || 3.1);

          // 0b. Lv.15 战神终阶专属：12 道破晓神芒放射光束 + 外围神纹光环（通透空心，不遮中心 22px 受击圈）
          if (isLv15Ult && !frameSevereLowPerf) {
            var rayCount = lv15Cfg.SUNBURST_RAY_COUNT || 12;
            var rayInnerR = Math.max(46, arrR * 0.44);
            var rayOuterR = Math.max(rayInnerR + 24, waveR * 1.03);
            c.save();
            c.translate(sx, sy);
            c.globalAlpha = invT * ultRayCap * frameVfxOpacityMult;
            c.fillStyle = vSpec.rayColor || vSpec.glow;
            for (var rbi = 0; rbi < rayCount; rbi++) {
              var rbA = arrRot * 0.28 + (TWO_PI * rbi) / rayCount;
              var halfSpread = (rbi & 1) === 0 ? 0.055 : 0.032;
              c.beginPath();
              c.moveTo(Math.cos(rbA - halfSpread * 0.5) * rayInnerR, Math.sin(rbA - halfSpread * 0.5) * rayInnerR);
              c.lineTo(Math.cos(rbA - halfSpread) * rayOuterR, Math.sin(rbA - halfSpread) * rayOuterR);
              c.lineTo(Math.cos(rbA + halfSpread) * rayOuterR, Math.sin(rbA + halfSpread) * rayOuterR);
              c.lineTo(Math.cos(rbA + halfSpread * 0.5) * rayInnerR, Math.sin(rbA + halfSpread * 0.5) * rayInnerR);
              c.closePath();
              c.fill();
            }
            // Lv.15 外围逆旋神纹铭刻环
            c.strokeStyle = vSpec.lv15Accent || vSpec.outer;
            c.lineWidth = 2.6;
            c.setLineDash([14, 10]);
            c.save();
            c.rotate(-arrRot * 0.45);
            c.beginPath();
            c.arc(0, 0, Math.max(42, waveR * 0.93), 0, TWO_PI);
            c.stroke();
            c.restore();
            c.setLineDash([]);
            c.restore();
          }

          // 1. 中心/扩散皮肤专属阵图与意象（2档强降载仅保留主环+少量武器稳帧）
          if (!frameSevereLowPerf) {
            c.save();
            c.translate(sx, sy);
            c.globalAlpha = invT * ultArrCap * frameVfxOpacityMult;

            if (uStyle === 'assassin') {
              // 黑猫刺客「暗影血月」：血月魔环 + 暗红弧形斩击波（Lv.15 双重血月魔阵 + 8 道赤刃弯月斩）
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 3.8 : 2.8;
              c.beginPath();
              c.arc(0, 0, arrR * 0.92, 0, TWO_PI);
              c.stroke();
              if (isLv15Ult) {
                c.strokeStyle = vSpec.lv15Accent || vSpec.core;
                c.lineWidth = 2.4;
                c.beginPath();
                c.arc(0, 0, arrR * 0.64, arrRot * 0.9, arrRot * 0.9 + Math.PI * 1.45);
                c.stroke();
              }
              var slashR = Math.max(44, waveR * 0.80);
              var slashCount = isLv15Ult ? 8 : 4;
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 5.2 : 3.6;
              for (var aks = 0; aks < slashCount; aks++) {
                var aksA = arrRot * 0.72 + (TWO_PI * aks) / slashCount;
                c.beginPath();
                c.arc(0, 0, slashR, aksA - 0.19, aksA + 0.19);
                c.stroke();
              }
            } else if (uStyle === 'chef') {
              // 奶牛猫厨师「御厨沸波」：通透蒸汽白雾团 + 飞旋锅盖（Lv.15 火焰厨神加码烈焰火舌金环）
              c.globalCompositeOperation = 'source-over';
              c.fillStyle = 'rgba(240, 248, 255, 0.18)';
              var puffR = Math.max(30, waveR * 0.70);
              for (var cp = 0; cp < 10; cp++) {
                var cpA = arrRot * 0.35 + (TWO_PI * cp) / 10;
                c.beginPath();
                c.arc(Math.cos(cpA) * puffR, Math.sin(cpA) * puffR, 26 + (cp % 3) * 8, 0, TWO_PI);
                c.fill();
              }
              if (isLv15Ult) {
                // Lv.15 食神喵大帝：外圈烈焰御膳火环（12 簇金红厨神火舌）
                setLighterWithBudget(c);
                var flameRingR = Math.max(46, waveR * 0.76);
                for (var cf = 0; cf < 12; cf++) {
                  var cfA = -arrRot * 0.65 + (TWO_PI * cf) / 12;
                  c.save();
                  c.translate(Math.cos(cfA) * flameRingR, Math.sin(cfA) * flameRingR);
                  c.rotate(cfA);
                  c.fillStyle = vSpec.lv15Accent || '#FF9238';
                  c.beginPath();
                  c.moveTo(22, 0);
                  c.quadraticCurveTo(6, 11, -10, 6);
                  c.lineTo(-4, 0);
                  c.lineTo(-10, -6);
                  c.quadraticCurveTo(6, -11, 22, 0);
                  c.closePath();
                  c.fill();
                  c.fillStyle = '#FFF5C2';
                  c.beginPath();
                  c.moveTo(14, 0);
                  c.lineTo(0, 4.5);
                  c.lineTo(-4, 0);
                  c.lineTo(0, -4.5);
                  c.closePath();
                  c.fill();
                  c.restore();
                }
                c.globalCompositeOperation = 'source-over';
              }
              var lidR = Math.max(40, waveR * 0.68);
              var lidCount = isLv15Ult ? 8 : 6;
              for (var cl = 0; cl < lidCount; cl++) {
                var clA = -arrRot * 1.15 + (TWO_PI * cl) / lidCount;
                var lx = Math.cos(clA) * lidR;
                var ly = Math.sin(clA) * lidR;
                c.save();
                c.translate(lx, ly);
                c.rotate(clA + t * 9);
                c.fillStyle = isLv15Ult ? 'rgba(255, 226, 146, 0.80)' : 'rgba(226, 236, 248, 0.76)';
                c.strokeStyle = isLv15Ult ? '#B86214' : '#6B7D92';
                c.lineWidth = 1.8;
                c.beginPath();
                c.ellipse(0, 0, 14, 11, 0, 0, TWO_PI);
                c.fill();
                c.stroke();
                c.fillStyle = '#FFCE5C';
                c.beginPath();
                c.arc(0, 0, 3.6, 0, TWO_PI);
                c.fill();
                c.restore();
              }
            } else if (uStyle === 'fortune') {
              // 财神橘猫「招财金雨」：祥云金光圈 + 方孔铜钱金币雨（Lv.15 圣尊大财神双层祥云莲阵 + 20 枚金雨）
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 4.0 : 3.0;
              c.beginPath();
              c.arc(0, 0, arrR, 0, TWO_PI);
              c.stroke();
              if (isLv15Ult) {
                c.strokeStyle = vSpec.lv15Accent || '#FF5B3B';
                c.lineWidth = 2.6;
                c.beginPath();
                c.arc(0, 0, arrR * 0.72, 0, TWO_PI);
                c.stroke();
              }
              var coinCount = isLv15Ult ? 20 : 12;
              for (var fc = 0; fc < coinCount; fc++) {
                var fRing = (fc % 2 === 0) ? waveR * 0.76 : waveR * 0.50;
                var fcA = arrRot * (fc % 2 === 0 ? 0.55 : -0.75) + (TWO_PI * fc) / coinCount;
                var fx = Math.cos(fcA) * fRing;
                var fy = Math.sin(fcA) * fRing;
                c.save();
                c.translate(fx, fy);
                c.rotate(fcA + t * 6);
                c.fillStyle = '#FFD84D';
                c.strokeStyle = '#FFF7C2';
                c.lineWidth = 1.6;
                c.beginPath();
                c.arc(0, 0, isLv15Ult ? 9.5 : 8.5, 0, TWO_PI);
                c.fill();
                c.stroke();
                c.fillStyle = '#8C4308';
                c.fillRect(-2.6, -2.6, 5.2, 5.2);
                c.restore();
              }
            } else if (uStyle === 'astro') {
              // 宇航员猫「星环脉冲」：倾角璀璨星环扩散 + 星芒光点（Lv.15 银河星神三重星轨 + 16 颗星芒）
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 3.8 : 3.2;
              var ringCount = isLv15Ult ? 3 : 2;
              for (var ar = 0; ar < ringCount; ar++) {
                c.save();
                var rTilt = ar === 0 ? (0.42 + arrRot * 0.25) : (ar === 1 ? (-0.48 - arrRot * 0.22) : (1.55 + arrRot * 0.18));
                c.rotate(rTilt);
                if (ar === 2) {
                  c.strokeStyle = vSpec.lv15Accent || vSpec.inner;
                }
                c.beginPath();
                c.ellipse(0, 0, waveR * 0.94, waveR * (ar === 2 ? 0.52 : 0.42), 0, 0, TWO_PI);
                c.stroke();
                c.restore();
              }
              c.fillStyle = vSpec.core;
              var starCount = isLv15Ult ? 16 : 10;
              for (var as = 0; as < starCount; as++) {
                var asA = arrRot * 0.6 + (TWO_PI * as) / starCount;
                var sr = as % 2 === 0 ? waveR * 0.78 : waveR * 0.54;
                var sxp = Math.cos(asA) * sr;
                var syp = Math.sin(asA) * sr;
                var stSz = isLv15Ult ? 8.5 : 7;
                c.beginPath();
                c.moveTo(sxp, syp - stSz);
                c.lineTo(sxp + stSz * 0.36, syp - stSz * 0.36);
                c.lineTo(sxp + stSz, syp);
                c.lineTo(sxp + stSz * 0.36, syp + stSz * 0.36);
                c.lineTo(sxp, syp + stSz);
                c.lineTo(sxp - stSz * 0.36, syp + stSz * 0.36);
                c.lineTo(sxp - stSz, syp);
                c.lineTo(sxp - stSz * 0.36, syp - stSz * 0.36);
                c.closePath();
                c.fill();
              }
            } else if (uStyle === 'mecha') {
              // 机甲猫「电磁超载」：青色电磁脉冲六边形网格 + 高压电路射线（Lv.15 量子机神双层逆旋六边量子矩阵 + 12 道脉冲束）
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 3.4 : 2.6;
              c.beginPath();
              for (var mh = 0; mh < 6; mh++) {
                var mha = arrRot * 0.4 + (TWO_PI * mh) / 6;
                var mhx = Math.cos(mha) * waveR * 0.84;
                var mhy = Math.sin(mha) * waveR * 0.84;
                if (mh === 0) c.moveTo(mhx, mhy);
                else c.lineTo(mhx, mhy);
              }
              c.closePath();
              c.stroke();
              if (isLv15Ult) {
                c.strokeStyle = vSpec.lv15Accent || vSpec.core;
                c.lineWidth = 2.4;
                c.beginPath();
                for (var mh2 = 0; mh2 < 6; mh2++) {
                  var mha2 = -arrRot * 0.52 + (TWO_PI * mh2) / 6 + Math.PI / 6;
                  var mhx2 = Math.cos(mha2) * waveR * 0.62;
                  var mhy2 = Math.sin(mha2) * waveR * 0.62;
                  if (mh2 === 0) c.moveTo(mhx2, mhy2);
                  else c.lineTo(mhx2, mhy2);
                }
                c.closePath();
                c.stroke();
              }
              c.strokeStyle = vSpec.core;
              c.lineWidth = isLv15Ult ? 2.4 : 2.0;
              var beamRayCount = isLv15Ult ? 12 : 8;
              c.beginPath();
              for (var ms = 0; ms < beamRayCount; ms++) {
                var msa = -arrRot * 0.35 + (TWO_PI * ms) / beamRayCount;
                var mc = Math.cos(msa);
                var msn = Math.sin(msa);
                var midR = waveR * 0.56;
                c.moveTo(mc * arrR * 0.35, msn * arrR * 0.35);
                c.lineTo(mc * midR - msn * 12, msn * midR + mc * 12);
                c.lineTo(mc * waveR * 0.94, msn * waveR * 0.94);
              }
              c.stroke();
            } else if (uStyle === 'taoist') {
              // 道袍剑仙猫「太极剑阵」：旋转阴阳太极阵图 + 青白剑气弧（Lv.15 九霄剑圣加码外圈八卦卦象环 + 双重莲花剑气）
              var taijiR = arrR * 0.98;
              c.save();
              c.rotate(arrRot * 0.85);
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 4.0 : 3.4;
              c.beginPath();
              c.arc(0, 0, taijiR, 0, TWO_PI);
              c.stroke();
              // 太极 S 曲线与双鱼眼
              c.strokeStyle = vSpec.core;
              c.lineWidth = 2.4;
              c.beginPath();
              c.arc(0, -taijiR * 0.5, taijiR * 0.5, -Math.PI * 0.5, Math.PI * 0.5, false);
              c.arc(0, taijiR * 0.5, taijiR * 0.5, -Math.PI * 0.5, Math.PI * 0.5, true);
              c.stroke();
              c.fillStyle = vSpec.outer;
              c.beginPath();
              c.arc(0, -taijiR * 0.5, taijiR * 0.13, 0, TWO_PI);
              c.fill();
              c.fillStyle = vSpec.inner;
              c.beginPath();
              c.arc(0, taijiR * 0.5, taijiR * 0.13, 0, TWO_PI);
              c.fill();
              if (isLv15Ult) {
                // Lv.15 外围八卦卦象纹饰（8 组三爻符文，经典道家仙气）
                var baguaR = taijiR * 1.24;
                c.strokeStyle = vSpec.lv15Accent || '#FFE278';
                c.lineWidth = 2.2;
                for (var bg = 0; bg < 8; bg++) {
                  var bga = (TWO_PI * bg) / 8;
                  c.save();
                  c.rotate(bga);
                  for (var bgl = 0; bgl < 3; bgl++) {
                    var lyb = -baguaR - bgl * 5.2;
                    var isBroken = ((bg >> bgl) & 1) === 1;
                    c.beginPath();
                    if (isBroken) {
                      c.moveTo(-10, lyb);
                      c.lineTo(-2.5, lyb);
                      c.moveTo(2.5, lyb);
                      c.lineTo(10, lyb);
                    } else {
                      c.moveTo(-10, lyb);
                      c.lineTo(10, lyb);
                    }
                    c.stroke();
                  }
                  c.restore();
                }
              }
              c.restore();
              // 外斩青白剑气弧
              var qiR = Math.max(44, waveR * 0.84);
              var qiCount = isLv15Ult ? 12 : 8;
              c.strokeStyle = vSpec.outer;
              c.lineWidth = isLv15Ult ? 4.8 : 4.2;
              for (var tq = 0; tq < qiCount; tq++) {
                var tqa = arrRot * 0.5 + (TWO_PI * tq) / qiCount;
                c.beginPath();
                c.arc(0, 0, qiR, tqa - 0.15, tqa + 0.15);
                c.stroke();
              }
            } else {
              // 默认经典橘猫「哈气清波」：原版旋转金色八芒星大法阵（Lv.15 圣尊橘神加码青金仙剑虚影齐射）
              c.beginPath();
              c.arc(0, 0, arrR, 0, TWO_PI);
              c.moveTo(arrR * 0.72, 0);
              c.arc(0, 0, arrR * 0.72, 0, TWO_PI);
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

              if (isLv15Ult) {
                // Lv.15 圣尊橘神：8 柄青金仙剑虚影沿冲击波前齐射
                var defSwR = Math.max(48, waveR * 0.87);
                for (var ds = 0; ds < 8; ds++) {
                  var dsa = arrRot * 0.36 + (TWO_PI * ds) / 8;
                  c.save();
                  c.translate(Math.cos(dsa) * defSwR, Math.sin(dsa) * defSwR);
                  c.rotate(dsa);
                  c.fillStyle = vSpec.lv15Accent || '#78ECFF';
                  c.beginPath();
                  c.moveTo(28, 0);
                  c.lineTo(-4, 7);
                  c.lineTo(-14, 0);
                  c.lineTo(-4, -7);
                  c.closePath();
                  c.fill();
                  c.fillStyle = '#FFFFFF';
                  c.beginPath();
                  c.moveTo(22, 0);
                  c.lineTo(-2, 2.8);
                  c.lineTo(-8, 0);
                  c.lineTo(-2, -2.8);
                  c.closePath();
                  c.fill();
                  c.restore();
                }
              }
            }
            c.restore();
          }

          // 1b. v2.20 皮肤高清建模武器径向齐射（直接复用 3 阶专属 wpn_*.png 零新增包体；Lv.15 升级双环 10+6 战神齐射与神芒叠光）
          if (uSkinId !== 'default' && Game.CharacterRig && Game.CharacterRig.drawSkinOrbitWeapon) {
            var outerVolleyCount = frameSevereLowPerf
              ? (volleyCfg.SEVERE_LOW_PERF_COUNT || 4)
              : (isLv15Ult
                ? (volleyCfg.LV15_OUTER_COUNT || 10)
                : (uWpnTier >= 1 ? (volleyCfg.LV10_COUNT || 8) : (volleyCfg.BASE_COUNT || 6)));
            var outerWpnSize = isLv15Ult
              ? (volleyCfg.LV15_OUTER_SIZE || 58)
              : (uWpnTier >= 1 ? (volleyCfg.LV10_SIZE || 48) : (volleyCfg.BASE_SIZE || 40));
            var outerVolleyR = Math.max(46, waveR * (volleyCfg.OUTER_RADIUS_MULT || 0.89));
            var trailLen = Math.max(26, waveR * (volleyCfg.TRAIL_LEN_RATIO || 0.19));
            var wpnFade = t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1.0;

            c.save();
            c.translate(sx, sy);
            // 径向高速流光拖尾
            if (!frameSevereLowPerf) {
              setLighterWithBudget(c);
              c.globalAlpha = invT * 0.76;
              c.lineCap = 'round';
              for (var vt = 0; vt < outerVolleyCount; vt++) {
                var vtAng = arrRot * 0.34 + (TWO_PI * vt) / outerVolleyCount;
                var vtCos = Math.cos(vtAng);
                var vtSin = Math.sin(vtAng);
                var tailR = Math.max(26, outerVolleyR - trailLen);
                c.strokeStyle = vSpec.outer;
                c.lineWidth = isLv15Ult ? 6.4 : 4.4;
                c.beginPath();
                c.moveTo(vtCos * tailR, vtSin * tailR);
                c.lineTo(vtCos * outerVolleyR, vtSin * outerVolleyR);
                c.stroke();
                c.strokeStyle = vSpec.core;
                c.lineWidth = isLv15Ult ? 2.4 : 1.6;
                c.stroke();
              }
            }

            // 外环高清建模武器本体（与主角当前阶梯同步 1/2/3 阶外观）
            for (var vw = 0; vw < outerVolleyCount; vw++) {
              var vwAng = arrRot * 0.34 + (TWO_PI * vw) / outerVolleyCount;
              var vwx = Math.cos(vwAng) * outerVolleyR;
              var vwy = Math.sin(vwAng) * outerVolleyR;
              c.save();
              c.translate(vwx, vwy);
              c.rotate(vwAng);
              if (isLv15Ult && !frameSevereLowPerf) {
                setLighterWithBudget(c);
                c.globalAlpha = wpnFade * (volleyCfg.LV15_AURA_ALPHA || 0.42);
                Game.CharacterRig.drawSkinOrbitWeapon(
                  c, uSkinId, uWpnTier, outerWpnSize * (volleyCfg.LV15_AURA_SCALE || 1.20), true
                );
              }
              c.globalCompositeOperation = 'source-over';
              c.globalAlpha = wpnFade * 0.96;
              var drewOuterWpn = Game.CharacterRig.drawSkinOrbitWeapon(c, uSkinId, uWpnTier, outerWpnSize, false);
              if (!drewOuterWpn) {
                // 武器图尚未加载完毕时的清晰矢量化降级尖锋（绝不空屏）
                c.fillStyle = vSpec.outer;
                c.beginPath();
                c.moveTo(18, 0);
                c.lineTo(0, 6);
                c.lineTo(-10, 0);
                c.lineTo(0, -6);
                c.closePath();
                c.fill();
              }
              c.restore();
            }

            // Lv.15 战神终阶第二内环：逆旋 6 柄 3 阶高清建模武器齐飞（万剑归宗 / 满屏战神兵阵气场）
            if (isLv15Ult && !frameSevereLowPerf) {
              var innerVolleyCount = volleyCfg.LV15_INNER_COUNT || 6;
              var innerWpnSize = volleyCfg.LV15_INNER_SIZE || 44;
              var innerVolleyR = Math.max(38, waveR * (volleyCfg.INNER_RADIUS_MULT || 0.56));
              for (var iv = 0; iv < innerVolleyCount; iv++) {
                var ivAng = -arrRot * 0.58 + (TWO_PI * iv) / innerVolleyCount + Math.PI / innerVolleyCount;
                c.save();
                c.translate(Math.cos(ivAng) * innerVolleyR, Math.sin(ivAng) * innerVolleyR);
                c.rotate(ivAng);
                c.globalCompositeOperation = 'source-over';
                c.globalAlpha = wpnFade * 0.86;
                Game.CharacterRig.drawSkinOrbitWeapon(c, uSkinId, uWpnTier, innerWpnSize, false);
                c.restore();
              }
            }
            c.restore();
          }

          // 2. 外层极亮清波冲击环（跟随皮肤配色；Lv.15 战神终阶加宽主环 + 副折光环）
          setLighterWithBudget(c);
          var ringWMult = isLv15Ult ? (lv15Cfg.OUTER_RING_WIDTH_MULT || 1.28) : 1.0;
          c.globalAlpha = invT;
          c.beginPath();
          c.arc(sx, sy, waveR, 0, TWO_PI);
          c.strokeStyle = vSpec.glow;
          c.lineWidth = ultCfg.WAVE_OUTER_WIDTH * 1.35 * ringWMult * (0.4 + 0.6 * invT);
          c.stroke();

          c.strokeStyle = vSpec.outer;
          c.lineWidth = 5.2 * ringWMult * (0.45 + 0.55 * invT);
          c.stroke();

          c.strokeStyle = vSpec.core;
          c.lineWidth = 2.0 * (0.5 + 0.5 * invT);
          c.stroke();

          if (isLv15Ult && waveR > 36) {
            c.beginPath();
            c.arc(sx, sy, waveR * 0.91, 0, TWO_PI);
            c.strokeStyle = vSpec.lv15Accent || vSpec.outer;
            c.lineWidth = 3.0 * (0.45 + 0.55 * invT);
            c.stroke();
          }

          // 3. 内层跟随细边冲击环
          if (waveR > 28) {
            c.beginPath();
            c.arc(sx, sy, waveR * 0.78, 0, TWO_PI);
            c.strokeStyle = vSpec.glow;
            c.lineWidth = ultCfg.WAVE_INNER_WIDTH * 1.25 * (0.4 + 0.6 * invT);
            c.stroke();

            c.strokeStyle = vSpec.inner;
            c.lineWidth = 3.2 * (0.45 + 0.55 * invT);
            c.stroke();

            c.strokeStyle = vSpec.core;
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

  // ---- 第 4 层：怪物层（3 类动漫赛璐璐 1×4 序列帧小怪 + 关底 Boss「暗影猫王」） ----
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

    // Pass 4a：合并所有可见普通小怪阴影为单次填充（FPS < 30 极速降载 / 低帧 / 极限怪潮跳过阴影保帧）
    var shadowSkipThresh = (cfg.PERF_GUARD && cfg.PERF_GUARD.LOW_PERF_SKIP_ENEMY_SHADOW_THRESHOLD) || 36;
    var skipEnemyShadows = frameCriticalLowPerf || frameUltraDensity || (!!(state && state.perf && state.perf.lowPerfMode) && count > shadowSkipThresh);
    if (!skipEnemyShadows) {
      c.fillStyle = enemyCfg.SHADOW_COLOR;
      c.beginPath();
      for (var s = 0; s < count; s++) {
        var se = items[s];
        if (se.type === 'boss') {
          continue;
        }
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
    }

    // Pass 4a-2（v2.15 P0-3 批处理亮色光圈）：按怪种合并全部可见普通怪脚底高对比亮色光圈为最多 3 次批绘制（零卡顿 + 暗地清晰可读）
    var footColors = (cfg.ENEMIES && cfg.ENEMIES.FOOT_RING_COLORS) || {};
    var drawSwarmPlates = !frameSevereLowPerf;
    var hasSwarmPlate = false;
    if (drawSwarmPlates) {
      c.beginPath();
      for (var ps = 0; ps < count; ps++) {
        var pse = items[ps];
        if (pse.type !== 'swarm') continue;
        var pssx = pse.x - viewLeft;
        var pssy = pse.y - viewTop;
        var psr = pse.radius;
        if (pssx < -psr - cullPad || pssx > w + psr + cullPad || pssy < -psr - cullPad || pssy > h + psr + cullPad) continue;
        hasSwarmPlate = true;
        var psy = pssy + psr * 0.66;
        c.moveTo(pssx + psr * 1.02, psy);
        c.ellipse(pssx, psy, psr * 1.02, psr * 0.46, 0, 0, TWO_PI);
      }
      if (hasSwarmPlate) {
        c.fillStyle = footColors.swarmFill || 'rgba(196, 108, 248, 0.24)';
        c.fill();
        c.strokeStyle = footColors.swarmStroke || 'rgba(234, 174, 255, 0.74)';
        c.lineWidth = 1.35;
        c.stroke();
      }
    }
    var hasChargerPlate = false;
    c.beginPath();
    for (var pc = 0; pc < count; pc++) {
      var pce = items[pc];
      if (pce.type !== 'charger') continue;
      var pcsx = pce.x - viewLeft;
      var pcsy = pce.y - viewTop;
      var pcr = pce.radius;
      if (pcsx < -pcr - cullPad || pcsx > w + pcr + cullPad || pcsy < -pcr - cullPad || pcsy > h + pcr + cullPad) continue;
      hasChargerPlate = true;
      var pcy = pcsy + pcr * 0.66;
      c.moveTo(pcsx + pcr * 1.02, pcy);
      c.ellipse(pcsx, pcy, pcr * 1.02, pcr * 0.46, 0, 0, TWO_PI);
    }
    if (hasChargerPlate) {
      c.fillStyle = footColors.chargerFill || 'rgba(255, 96, 68, 0.28)';
      c.fill();
      c.strokeStyle = footColors.chargerStroke || 'rgba(255, 146, 102, 0.88)';
      c.lineWidth = 1.75;
      c.stroke();
    }
    var hasTankPlate = false;
    c.beginPath();
    for (var pt = 0; pt < count; pt++) {
      var pte = items[pt];
      if (pte.type !== 'tank') continue;
      var ptsx = pte.x - viewLeft;
      var ptsy = pte.y - viewTop;
      var ptr = pte.radius;
      if (ptsx < -ptr - cullPad || ptsx > w + ptr + cullPad || ptsy < -ptr - cullPad || ptsy > h + ptr + cullPad) continue;
      hasTankPlate = true;
      var pty = ptsy + ptr * 0.66;
      c.moveTo(ptsx + ptr * 1.02, pty);
      c.ellipse(ptsx, pty, ptr * 1.02, ptr * 0.46, 0, 0, TWO_PI);
    }
    if (hasTankPlate) {
      c.fillStyle = footColors.tankFill || 'rgba(255, 204, 78, 0.26)';
      c.fill();
      c.strokeStyle = footColors.tankStroke || 'rgba(255, 224, 118, 0.88)';
      c.lineWidth = 1.8;
      c.stroke();
    }

    // Pass 4b：绘制普通 3 种 1×4 序列帧小怪
    var rig = Game.CharacterRig;
    for (var i = 0; i < count; i++) {
      var e = items[i];
      if (e.type === 'boss') {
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

      // 精英领主脚底醒目金色脉冲识别环（零 shadowBlur）
      if (e.isElite) {
        var ePulse = 1 + Math.sin(e.animPhase * 1.4) * 0.08;
        c.strokeStyle = 'rgba(255, 214, 78, 0.88)';
        c.lineWidth = 2.4;
        c.beginPath();
        c.ellipse(drawX, drawY + r * 0.66, r * 1.18 * ePulse, r * 0.56 * ePulse, 0, 0, TWO_PI);
        c.stroke();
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
          isCrouchWindup,
          state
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
  }

  // ---- 第 6 层：关底 Boss + 精英领主置顶描边（严格压过所有地面 DoT、普通怪物与技能特效层，且位于主角之下） ----
  function renderLayer6Boss(c, state) {
    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var cullPad = cfg.ENEMIES.SEPARATION.VIEW_CULL_PADDING;

    // 6a. 精英领主置顶重绘高对比金/红描边环，确保满屏特效下精英不被遮挡
    var ePool = Game.Combat && Game.Combat.getEnemyPool ? Game.Combat.getEnemyPool() : null;
    if (ePool && ePool.activeCount > 0) {
      var eItems = ePool.items;
      var eCount = ePool.activeCount;
      var rigE = Game.CharacterRig;
      for (var ei = 0; ei < eCount; ei++) {
        var el = eItems[ei];
        if (!el.isElite || el.type === 'boss') continue;
        var ex = el.x - viewLeft;
        var ey = el.y - viewTop;
        var er = el.radius;
        if (ex < -er - cullPad || ex > w + er + cullPad || ey < -er - cullPad || ey > h + er + cullPad) continue;
        c.save();
        c.strokeStyle = el.affix === 'frenzy' ? 'rgba(255, 86, 118, 0.94)' : 'rgba(255, 218, 86, 0.94)';
        c.lineWidth = 2.8;
        c.beginPath();
        c.arc(ex, ey, er * 1.18, 0, TWO_PI);
        c.stroke();
        if (rigE && rigE.drawBakedMonster) {
          rigE.drawBakedMonster(c, el.type, ex, ey + er * 0.68, el.facingSign, el.animPhase, 1, 1, el.hitFlash > 0, false, state);
        }
        c.restore();
      }
    }

    if (!state || !state.boss || !state.boss.active || !state.boss.entity || !state.boss.entity.active) {
      return;
    }
    var bossToDraw = state.boss.entity;
    var bsx = bossToDraw.x - viewLeft;
    var bsy = bossToDraw.y - viewTop;
    var br = bossToDraw.radius;
    var bossPad = cullPad + br + 32;
    if (bsx < -bossPad || bsx > w + bossPad || bsy < -bossPad || bsy > h + bossPad) {
      return;
    }

    var rig = Game.CharacterRig;
    if (rig && rig.drawBoss) {
      rig.drawBoss(c, bossToDraw, bsx, bsy, state);
    }
    // v2.14 Boss 破防爆发窗口（金青脉冲环）与最后 12% 终结斩杀态（赤金破盾环）高辨识视觉提示
    if (state.boss.executeTriggered || bossToDraw.exposeTimer > 0) {
      var pulseB = 0.72 + 0.28 * Math.sin((state.elapsedTime || 0) * 10);
      c.save();
      c.strokeStyle = state.boss.executeTriggered
        ? 'rgba(255, 118, 72, ' + (0.90 * pulseB).toFixed(2) + ')'
        : 'rgba(116, 246, 255, ' + (0.88 * pulseB).toFixed(2) + ')';
      c.lineWidth = 3.2;
      c.setLineDash([8, 6]);
      c.beginPath();
      c.arc(bsx, bsy, br * (1.28 + 0.06 * pulseB), 0, TWO_PI);
      c.stroke();
      c.restore();
    }
    if (bossToDraw.slowTimer > 0 || bossToDraw.frostbiteTimer > 0) {
      drawFrozenCrystalShell(c, bsx, bsy, br * 0.96, bossToDraw.id, bossToDraw.slowIsMax || bossToDraw.frostbiteTimer > 0);
    }
    if (bossToDraw.burnTimer > 0 || bossToDraw.shockTimer > 0) {
      drawEnemyStatusVfx(c, bsx, bsy, br * 0.96, bossToDraw);
    }
  }

  // ---- 辅助：灼伤火晕与感电青紫跳动电弧（高密度下跳过小怪次级描边以保真机 55+ FPS，完整保留 Boss/坦克/冲锋） ----
  function drawEnemyStatusVfx(c, cx, cy, r, e) {
    if ((frameSevereLowPerf || (frameIsMobile && (frameHighDensity || frameIsLowPerf))) && r <= 30 && !(e && e.isElite)) {
      return;
    }
    if (frameHighDensity && r <= 13) {
      return;
    }
    if (frameUltraDensity && r <= 30 && (e.id & 1) === 1) {
      return;
    }
    c.save();
    if (!frameHighDensity || r > 30) {
      setLighterWithBudget(c);
    }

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

  // ---- 辅助：被冰霜新星减速/冻伤的怪物半透明冰蓝罩（v2.16 P1-3：彻底去掉纯白实心块，保留完整怪物贴图纹理） ----
  function drawFrozenCrystalShell(c, cx, cy, r, seedId, isMax) {
    if ((frameCriticalLowPerf || frameSevereLowPerf || (frameIsMobile && (frameHighDensity || frameIsLowPerf))) && r <= 30) {
      return;
    }
    if ((frameHighDensity || frameUltraDensity) && r <= 13) {
      return;
    }
    var frostCfg = Game.CONFIG.WEAPONS.frostNova;
    var rot = (seedId % 7) * 0.42;
    var sides = 6;
    var outerR = r * (isMax ? 1.24 : 1.14);

    var isBossShell = r > 30;
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    if (isBossShell) {
      c.globalAlpha = 0.45;
    }

    // 1. 半透明冰蓝多边形轻罩（低不透明度冰蓝 + 锋利冰蓝外棱，绝不用实心白块糊掉怪物贴图）
    c.fillStyle = isMax ? frostCfg.maxFrozenBlockFill : frostCfg.frozenShellFill;
    c.strokeStyle = isMax ? frostCfg.maxFrozenBlockStroke : frostCfg.frozenShellStroke;
    c.lineWidth = isMax ? (isBossShell ? 2.4 : 2.0) : (isBossShell ? 1.9 : 1.5);
    c.lineJoin = 'miter';
    c.beginPath();
    for (var i = 0; i < sides; i++) {
      var ang = (TWO_PI * i) / sides;
      var rad = outerR * ((i & 1) === 0 ? (isMax ? 1.12 : 1.05) : (isMax ? 0.88 : 0.92));
      var px = Math.cos(ang) * rad;
      var py = Math.sin(ang) * rad;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    if (!isBossShell) {
      c.fill();
    }
    c.stroke();

    // 2. 外缘点缀 2 处极小边角冰晶反光（严格避开中心角色面部与纹理，零 lighter 泛白）
    if (!frameHighDensity && !isBossShell) {
      c.strokeStyle = frostCfg.frozenShellHighlight;
      c.lineWidth = isMax ? 1.35 : 1.0;
      c.beginPath();
      c.moveTo(-outerR * 0.72, -outerR * 0.28);
      c.lineTo(-outerR * 0.42, -outerR * 0.64);
      c.moveTo(outerR * 0.44, outerR * 0.56);
      c.lineTo(outerR * 0.74, outerR * 0.18);
      c.stroke();
    }

    c.restore();
  }

  function getEquippedSkinSpec(state) {
    var skins = (Game.CONFIG && Game.CONFIG.SHOP && Game.CONFIG.SHOP.SKINS) || [];
    var skinId = (state && state.meta && state.meta.equippedSkin) || 'default';
    var fallback = skins[0] || null;
    for (var i = 0; i < skins.length; i++) {
      if (skins[i] && skins[i].id === skinId) {
        return skins[i];
      }
    }
    return fallback;
  }

  // ---- 辅助：绘制 4 阶脚底光圈 / 旋转法阵（支持 6 款猫尊皮肤专属脚底进化光环，零 shadowBlur） ----
  function renderFootMagicCircle(c, stageIdx, idleTime, isHurtFlash, skinSpec) {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
    var sa = pCfg.SPRITE_ANIM;
    var tiers = sa.TIERS;
    var idx = stageIdx < 0 ? 0 : (stageIdx >= tiers.length ? tiers.length - 1 : stageIdx);
    var tier = tiers[idx];

    var pulse = 1 + Math.sin(idleTime * 3.8) * 0.045;
    var r = tier.radius * pulse;
    var rot = idleTime * tier.rotSpeed;
    var auraStyle = (skinSpec && !skinSpec.isDefault && skinSpec.auraStyle) ? skinSpec.auraStyle : 'default';

    c.save();
    if (frameHasDangerTelegraph) {
      var footTelMult = (cfg.VFX_LAYER_OPACITY && cfg.VFX_LAYER_OPACITY.FOOT_CIRCLE_TELEGRAPH_MULT) || 0.62;
      c.globalAlpha *= footTelMult;
    }
    c.scale(1, sa.AURA_TILT_Y);

    if (auraStyle !== 'default') {
      var skinColor = isHurtFlash ? pCfg.HURT_RING_COLOR : (skinSpec.auraColor || tier.ringColor);
      var skinGlow = skinSpec.auraGlow || 'rgba(255, 210, 80, 0.28)';
      var innerR = (tier.innerRadius || (r * 0.72)) * pulse;

      // 柔和皮肤光晕底盘
      c.fillStyle = skinGlow;
      c.beginPath();
      c.arc(0, 0, r * 1.12, 0, TWO_PI);
      c.fill();

      // 主光环
      c.strokeStyle = skinColor;
      c.lineWidth = isHurtFlash ? tier.ringWidth + 1.4 : tier.ringWidth + 0.4;
      c.beginPath();
      c.arc(0, 0, r, 0, TWO_PI);
      c.stroke();

      if (idx >= 1) {
        c.strokeStyle = skinColor;
        c.globalAlpha = 0.72;
        c.lineWidth = 1.8;
        c.beginPath();
        c.arc(0, 0, innerR, 0, TWO_PI);
        c.stroke();
        c.globalAlpha = 1;
      }

      if (auraStyle === 'assassin') {
        // 黑猫刺客：暗红光环 + 旋转暗红尖刺节点
        var spCount = 4 + idx * 2;
        c.fillStyle = skinColor;
        for (var asI = 0; asI < spCount; asI++) {
          var asA = rot * 1.2 + (TWO_PI * asI) / spCount;
          var ax = Math.cos(asA) * r;
          var ay = Math.sin(asA) * r;
          c.beginPath();
          c.moveTo(Math.cos(asA) * (r + 6.5), Math.sin(asA) * (r + 6.5));
          c.lineTo(ax - Math.sin(asA) * 3.2, ay + Math.cos(asA) * 3.2);
          c.lineTo(ax + Math.sin(asA) * 3.2, ay - Math.cos(asA) * 3.2);
          c.closePath();
          c.fill();
        }
      } else if (auraStyle === 'chef') {
        // 奶牛猫厨师：柔和蒸汽白雾光环 + 绕转小蒸汽珠
        var stCount = 4 + idx;
        c.fillStyle = 'rgba(242, 248, 255, 0.62)';
        for (var chI = 0; chI < stCount; chI++) {
          var chA = rot * 0.85 + (TWO_PI * chI) / stCount;
          var pr = 3.2 + Math.sin(idleTime * 4 + chI) * 1.0;
          c.beginPath();
          c.arc(Math.cos(chA) * r, Math.sin(chA) * r, pr, 0, TWO_PI);
          c.fill();
        }
      } else if (auraStyle === 'fortune') {
        // 财神橘猫：金色光环 + 绕转方孔金币
        var cnCount = 4 + idx * 2;
        for (var foI = 0; foI < cnCount; foI++) {
          var foA = rot + (TWO_PI * foI) / cnCount;
          var fx = Math.cos(foA) * r;
          var fy = Math.sin(foA) * r;
          c.fillStyle = '#FFD84D';
          c.beginPath();
          c.arc(fx, fy, 4.2, 0, TWO_PI);
          c.fill();
          c.fillStyle = '#7A3806';
          c.fillRect(fx - 1.4, fy - 1.4, 2.8, 2.8);
        }
      } else if (auraStyle === 'astro') {
        // 宇航员猫：双倾角星环 + 绕行小星球
        c.strokeStyle = '#C9ECFF';
        c.lineWidth = 1.6;
        c.beginPath();
        c.ellipse(0, 0, r * 1.15, r * 0.56, rot * 0.4, 0, TWO_PI);
        c.stroke();
        var plCount = 2 + idx;
        c.fillStyle = '#FFF5B8';
        for (var astI = 0; astI < plCount; astI++) {
          var astA = -rot * 1.1 + (TWO_PI * astI) / plCount;
          c.beginPath();
          c.arc(Math.cos(astA) * r, Math.sin(astA) * r, 3.0, 0, TWO_PI);
          c.fill();
        }
      } else if (auraStyle === 'mecha') {
        // 机甲猫：青色电路六边形节点 + 分段霓虹弧
        c.strokeStyle = '#9BF9FF';
        c.lineWidth = 1.8;
        c.beginPath();
        for (var mhI = 0; mhI < 6; mhI++) {
          var mhA = rot * 0.9 + (TWO_PI * mhI) / 6;
          var mx = Math.cos(mhA) * r * 0.90;
          var my = Math.sin(mhA) * r * 0.90;
          if (mhI === 0) c.moveTo(mx, my);
          else c.lineTo(mx, my);
        }
        c.closePath();
        c.stroke();
        c.fillStyle = '#E8FFFF';
        for (var mdI = 0; mdI < 6; mdI++) {
          var mdA = rot * 0.9 + (TWO_PI * mdI) / 6;
          c.fillRect(Math.cos(mdA) * r - 2.2, Math.sin(mdA) * r - 2.2, 4.4, 4.4);
        }
      } else if (auraStyle === 'taoist') {
        // 道袍剑仙猫：旋转太极阴阳纹 + 八卦短刻
        c.save();
        c.rotate(rot * 0.9);
        c.strokeStyle = '#E8FFF8';
        c.lineWidth = 1.8;
        var tr = r * 0.72;
        c.beginPath();
        c.arc(0, -tr * 0.5, tr * 0.5, -Math.PI * 0.5, Math.PI * 0.5, false);
        c.arc(0, tr * 0.5, tr * 0.5, -Math.PI * 0.5, Math.PI * 0.5, true);
        c.stroke();
        c.fillStyle = '#E8FFF8';
        c.beginPath();
        c.arc(0, -tr * 0.5, 2.5, 0, TWO_PI);
        c.fill();
        c.fillStyle = '#155D50';
        c.beginPath();
        c.arc(0, tr * 0.5, 2.5, 0, TWO_PI);
        c.fill();
        c.restore();
      }
      c.restore();
      return;
    }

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

  // ---- 第 5 层：4 阶脚底法阵 + 动漫赛璐璐 1×4 序列帧橘猫主角 + 血条 ----
  function renderLayer5Player(c, state) {
    var cfg = Game.CONFIG;
    var pCfg = cfg.PLAYER;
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

    var skinSpec = getEquippedSkinSpec(state);
    var isCustomSkin = !!(skinSpec && !skinSpec.isDefault);
    var isLv15Hover = stageIdx >= 3;
    var rpHero = p.rigPhysics || null;
    var rpCfgR = sa.RIG_PHYSICS || {};
    var hoverLift = (isLv15Hover && rpHero)
      ? (Math.sin(rpHero.hoverPhase || 0) * (rpCfgR.HOVER_BOB_AMP || 4.4) + Math.sin((rpHero.hoverPhase || 0) * 0.53) * ((rpCfgR.HOVER_BOB_AMP || 4.4) * 0.35))
      : 0;
    // 5a. 脚底 4 阶旋转法阵 + 动态接地阴影（随跳跃与 Lv.15 悬空高度动态缩放，把角色牢牢“踩/悬”在地面投影上）
    var maxHop = sa.WALK_HOP_Y * (isCustomSkin ? (sa.SKIN_WALK_HOP_MULT || 1.38) : 1.0) * (isLv15Hover ? 0.28 : 1.0);
    var hopY = walkBounce * maxHop * blend + (isLv15Hover ? (4.5 + hoverLift) : 0);
    var hopRatio = maxHop > 0.001 ? Math.max(0, Math.min(1.2, hopY / Math.max(8, maxHop))) : 0;
    var shadowScale = 1 - hopRatio * sa.SHADOW_HOP_SHRINK;
    var shadowRx = stageSpec.renderHeight * 0.28;
    var shadowRy = stageSpec.renderHeight * 0.11;

    c.save();
    c.translate(screenX - hurtShakeX, footY);
    renderFootMagicCircle(c, stageIdx, p.idleTime, isHurtFlash, skinSpec);

    if (!frameCriticalLowPerf) {
      c.globalAlpha = 1 - hopRatio * 0.22;
      c.fillStyle = sa.SHADOW_OUTER_COLOR;
      c.beginPath();
      c.ellipse(0, 1.5, shadowRx * shadowScale * 1.18, shadowRy * shadowScale * 1.18, 0, 0, TWO_PI);
      c.fill();

      c.fillStyle = sa.SHADOW_CORE_COLOR;
      c.beginPath();
      c.ellipse(0, 1.0, shadowRx * shadowScale * 0.78, shadowRy * shadowScale * 0.78, 0, 0, TWO_PI);
      c.fill();
    }

    // v2.16 P1-5 主角高对比强化光环（暗描边垫底 + 亮金暖白双环，熔炉暗地与满级特效下一眼锁定主角）
    if (sa.LOCATOR_HALO_ENABLED) {
      var haloMult = sa.LOCATOR_HALO_RADIUS_MULT || 1.24;
      var haloRx = Math.max(25, shadowRx * haloMult);
      var haloRy = Math.max(11.5, shadowRy * haloMult * 1.10);
      var haloLw = sa.LOCATOR_HALO_LINE_WIDTH || 2.3;
      var pulseH = 0.95 + Math.sin(p.idleTime * 5.2) * 0.05;

      c.globalAlpha = 0.96;
      c.strokeStyle = sa.LOCATOR_HALO_OUTER_STROKE || 'rgba(8, 10, 20, 0.92)';
      c.lineWidth = haloLw + 2.6;
      c.beginPath();
      c.ellipse(0, 0.5, haloRx * pulseH, haloRy * pulseH, 0, 0, TWO_PI);
      c.stroke();

      c.strokeStyle = sa.LOCATOR_HALO_GOLD_COLOR || 'rgba(255, 222, 88, 0.96)';
      c.lineWidth = haloLw + 0.6;
      c.beginPath();
      c.ellipse(0, 0.5, haloRx * pulseH, haloRy * pulseH, 0, 0, TWO_PI);
      c.stroke();

      c.strokeStyle = sa.LOCATOR_HALO_RING_COLOR || 'rgba(255, 252, 224, 0.98)';
      c.lineWidth = Math.max(1.2, haloLw * 0.62);
      c.beginPath();
      c.ellipse(0, 0.5, haloRx * pulseH * 0.92, haloRy * pulseH * 0.92, 0, 0, TWO_PI);
      c.stroke();
    }
    c.restore();

    // v2.16 P1-4 真实受击盒透明圈（精确锚定碰撞圆心与 PLAYER.RADIUS=22，与进化大体型立绘视觉解耦）
    var hbRing = sa.HURTBOX_RING;
    if (hbRing && hbRing.ENABLED && !frameCriticalLowPerf) {
      var hbR = pCfg.RADIUS || 22;
      c.save();
      c.translate(screenX - hurtShakeX, screenY);
      c.fillStyle = hbRing.FILL_COLOR || 'rgba(255, 244, 186, 0.10)';
      c.beginPath();
      c.arc(0, 0, hbR, 0, TWO_PI);
      c.fill();
      c.strokeStyle = hbRing.DARK_BACKING || 'rgba(8, 10, 20, 0.88)';
      c.lineWidth = (hbRing.LINE_WIDTH || 1.8) + 1.8;
      c.setLineDash([6, 4]);
      c.stroke();
      c.strokeStyle = isHurtFlash ? pCfg.HURT_RING_COLOR : (hbRing.STROKE_COLOR || 'rgba(255, 248, 202, 0.92)');
      c.lineWidth = hbRing.LINE_WIDTH || 1.8;
      c.stroke();
      c.restore();
    }

    // 5b. 动漫赛璐璐 1×4 序列帧 4 阶橘猫绘制（脚底中心对齐锚点，向左移动水平镜像，受击使用同轮廓红光条带）
    var drawH = stageSpec.renderHeight;
    var viewLeft = state.camera.x - cfg.CANVAS.DESIGN_WIDTH * 0.5;
    var viewTop = state.camera.y - cfg.CANVAS.DESIGN_HEIGHT * 0.5;
    var rigAnim = heroRigAnim;
    rigAnim.walkPhase = p.walkPhase;
    rigAnim.idleTime = p.idleTime;
    rigAnim.moveBlend = blend;
    rigAnim.facingSign = p.facingSign;
    rigAnim.isHurtFlash = false;
    rigAnim.rigPhysics = rpHero;
    rigAnim.severeLowPerf = true; // 残影使用极速单次绘制保帧

    // v2.23 P1-3：Lv.10/Lv.15 战神终阶高对比深底衬盘 + 威压金环（绘于第 7 层本体正下方，强力压过第 4~6 层怪海与炫光，绝不被怪潮吞没）
    if (stageIdx >= 2 && heroBackdropGradient && !frameCriticalLowPerf) {
      var backR = drawH * (stageIdx >= 3 ? 0.66 : 0.54);
      c.save();
      c.globalAlpha = stageIdx >= 3 ? 0.96 : 0.62;
      c.translate(screenX - hurtShakeX, footY - hopY - drawH * 0.44);
      c.scale(backR * 1.06, backR * 0.96);
      c.fillStyle = heroBackdropGradient;
      c.beginPath();
      c.arc(0, 0, 1, 0, TWO_PI);
      c.fill();
      c.restore();

      if (stageIdx >= 3 && !frameSevereLowPerf) {
        var majPulse = 0.96 + Math.sin(p.idleTime * 4.4) * 0.04;
        var majCol = (skinSpec && skinSpec.accentColor) || '#FFE070';
        c.save();
        c.globalAlpha = 0.42;
        c.strokeStyle = majCol;
        c.lineWidth = 2.0;
        c.beginPath();
        c.ellipse(screenX - hurtShakeX, footY + 1, drawH * 0.48 * majPulse, drawH * 0.22 * majPulse, 0, 0, TWO_PI);
        c.stroke();
        c.restore();
      }
    }

    if (warmCatAuraGradient && !frameIsMobile && !frameIsLowPerf && !frameSevereLowPerf) {
      var auraR = drawH * 0.52;
      c.save();
      setLighterWithBudget(c);
      c.translate(screenX, footY - hopY - drawH * 0.44);
      c.scale(auraR * 1.08, auraR * 0.96);
      c.fillStyle = warmCatAuraGradient;
      c.beginPath();
      c.arc(0, 0, 1, 0, TWO_PI);
      c.fill();
      c.restore();
    }

    // Lv.10 霸王猫与 Lv.15 圣尊橘神移动时的 2~3 层低透明度金色运动残影（低帧降质或高密度模式自动关闭）
    var disableTrails = frameHighDensity || !!(state.perf && state.perf.lowPerfMode && cfg.PERF_GUARD && cfg.PERF_GUARD.DISABLE_TRAILS);
    if (!disableTrails && stageIdx >= sa.TRAIL_MIN_STAGE_INDEX && p.trails && p.trails.length > 0 && Game.CharacterRig) {
      c.save();
      setLighterWithBudget(c);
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
        Game.CharacterRig.drawHero(c, stageIdx, rigAnim);
        c.restore();
      }
      c.restore();
    }

    // 弹性跑动步态 + 起跳微拉伸 / 落地微压扁 + 水平前倾错切 + Lv.15 悬空压弯倾角 + 0.25s 弹性回弹
    var hoverBankTilt = (isLv15Hover && rpHero) ? (rpHero.hoverBank || 0) : 0;
    var tilt = walkSin * sa.MAX_TILT_RAD * (isLv15Hover ? 0.25 : 0.55) * (isCustomSkin ? (sa.SKIN_WALK_TILT_MULT || 1.45) : 1.0) * blend + hoverBankTilt;
    var breathe = Math.sin(p.idleTime * sa.BREATHE_FREQ) * sa.BREATHE_AMP * 0.55 * (1 - blend);
    var squash = (walkBounce - 0.42) * (isLv15Hover ? 0.35 : 1.2) * sa.SQUASH_AMP * (isCustomSkin ? (sa.SKIN_WALK_SQUASH_MULT || 1.28) : 1.0) * blend;
    var actionPopScale = 1;
    if (p.actionPopTimer > 0 && p.actionPopDuration > 0) {
      var popProgress = 1 - p.actionPopTimer / p.actionPopDuration;
      if (popProgress < 0) popProgress = 0;
      if (popProgress > 1) popProgress = 1;
      actionPopScale = 1 + Math.sin(popProgress * Math.PI * 2.5) * Math.exp(-popProgress * 3.8) * sa.ACTION_POP_AMP;
    }
    var sxScale = (1 - squash - breathe * 0.45) * actionPopScale * (p.facingSign < 0 ? -1 : 1);
    var syScale = (1 + squash + breathe) * actionPopScale;

    rigAnim.isHurtFlash = isHurtFlash;
    rigAnim.severeLowPerf = !!(frameSevereLowPerf || frameCriticalLowPerf);

    var baseHeroAlpha = 1;
    if (isInvuln && !isHurtFlash) {
      var blinkSprite = Math.sin(p.invulnTimer * pCfg.INVULN_BLINK_FREQ) > 0;
      baseHeroAlpha = blinkSprite ? 1 : pCfg.INVULN_MIN_ALPHA;
    } else if (isHurtFlash) {
      baseHeroAlpha = 0.92;
    }

    var evoState = state.evolution;
    var evoTransTimer = (evoState && evoState.transitionTimer) || 0;
    var evoTransDur = (evoState && evoState.transitionDuration) || 0;

    if (evoTransTimer > 0 && evoTransDur > 0 && Game.CharacterRig) {
      // v2.19.2 变身平滑缩放+叠影飞升过渡（防止 Lv.10 二头身到 Lv.15 3.5 头身战神终阶单帧突兀跳变）
      var evoCfg = cfg.EVOLUTION || {};
      var evoProg = 1 - evoTransTimer / evoTransDur;
      if (evoProg < 0) evoProg = 0;
      if (evoProg > 1) evoProg = 1;
      var isLv15Ascend = stageIdx >= 3;
      var startSc = isLv15Ascend ? (evoCfg.LV15_START_SCALE || 0.72) : (evoCfg.MID_START_SCALE || 0.84);
      var invU = 1 - evoProg;
      var easeCubic = 1 - invU * invU * invU;
      var overShoot = Math.sin(evoProg * Math.PI) * (isLv15Ascend ? 0.08 : 0.05);
      var morphScale = startSc + (1 - startSc) * easeCubic + overShoot;
      var ascendLift = isLv15Ascend ? ((1 - easeCubic) * (evoCfg.ASCEND_LIFT_PX || 10)) : 0;
      var fadeEnd = evoCfg.PREV_FADE_END_RATIO || 0.46;
      var prevIdxRender = (evoState.prevStageIndex !== undefined && evoState.prevStageIndex < stageIdx)
        ? evoState.prevStageIndex
        : Math.max(0, stageIdx - 1);

      // 1) 前一阶形态柔光微扩渐隐（前 46% 窗口内丝滑退场，零单帧硬切）
      if (evoProg < fadeEnd) {
        var prevRatio = evoProg / fadeEnd;
        var prevGrow = 1 + prevRatio * 0.08;
        c.save();
        c.globalAlpha = baseHeroAlpha * (1 - prevRatio) * 0.86;
        c.translate(screenX, footY - hopY);
        c.transform(1, 0, -(p.leanSkew || 0), 1, 0, 0);
        c.rotate(tilt);
        c.scale(sxScale * prevGrow, syScale * prevGrow);
        Game.CharacterRig.drawHero(c, prevIdxRender, rigAnim);
        c.restore();
      }

      // 2) 飞升光环罩（遮罩二头身向 3.5 头身战神骨骼拔高的衔接瞬间，零 shadowBlur）
      if (evoProg < 0.74 && !frameSevereLowPerf) {
        var glowAlpha = Math.sin((evoProg / 0.74) * Math.PI) * (evoCfg.ASCEND_GLOW_ALPHA || 0.34);
        var glowR = drawH * (0.42 + easeCubic * 0.34);
        c.save();
        c.globalAlpha = glowAlpha;
        c.fillStyle = (skinSpec && skinSpec.auraGlow) || 'rgba(255, 224, 112, 0.36)';
        c.beginPath();
        c.ellipse(screenX, footY - hopY - drawH * 0.48 + ascendLift, glowR * 0.92, glowR * 1.06, 0, 0, TWO_PI);
        c.fill();
        c.strokeStyle = (skinSpec && skinSpec.accentColor) || '#FFE680';
        c.lineWidth = 2.4;
        c.stroke();
        c.restore();
      }

      // 3) 新阶形态从前一阶视觉高度平滑拔高放大并凌空浮起
      var newAlpha = evoProg < 0.24 ? (0.36 + (evoProg / 0.24) * 0.64) : 1;
      c.save();
      c.globalAlpha = baseHeroAlpha * newAlpha;
      c.translate(screenX, footY - hopY + ascendLift);
      c.transform(1, 0, -(p.leanSkew || 0), 1, 0, 0);
      c.rotate(tilt);
      c.scale(sxScale * morphScale, syScale * morphScale);
      Game.CharacterRig.drawHero(c, stageIdx, rigAnim);
      c.restore();
    } else {
      c.save();
      c.globalAlpha = baseHeroAlpha;
      c.translate(screenX, footY - hopY);
      c.transform(1, 0, -(p.leanSkew || 0), 1, 0, 0);
      c.rotate(tilt);
      c.scale(sxScale, syScale);
      if (Game.CharacterRig) {
        Game.CharacterRig.drawHero(c, stageIdx, rigAnim);
      }
      c.restore();
    }

    // v2.6 常驻高对比头顶橘猫定位标（▼亮金箭头 + 深色粗描边，Lv.6+ 满屏特效下 0.1 秒锁定猫身中心）
    var markerBob = Math.sin(p.idleTime * 6.2) * 2.4;
    var markerY = footY - hopY - drawH * 0.96 - 10 + markerBob;
    var markerX = screenX - hurtShakeX;
    c.save();
    c.translate(markerX, markerY);
    c.beginPath();
    c.moveTo(0, 7);
    c.lineTo(-7, -3);
    c.lineTo(0, -0.5);
    c.lineTo(7, -3);
    c.closePath();
    c.strokeStyle = 'rgba(20, 10, 26, 0.95)';
    c.lineWidth = 3.2;
    c.lineJoin = 'round';
    c.stroke();
    c.fillStyle = '#FFE066';
    c.fill();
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
  }

  // ---- 辅助：绘制径向放射状环绕飞剑阵（剑柄在 -X 指向主角中心，剑尖在 +X 垂直圆周朝外刺出，旋转角严格等于 angle） ----
  function drawCometArcRibbon(c, cx, cy, rOuter, rInnerBase, headAngle, arcSpan, segs, fillStyle) {
    // 绘制沿公转反方向由宽到尖收束的彗星弧形流光带（零内存分配）
    c.fillStyle = fillStyle;
    c.beginPath();
    for (var i = 0; i <= segs; i++) {
      var u = i / segs; // 0 = 剑刃后缘起点, 1 = 尖尾末端
      var a = headAngle - arcSpan * u;
      var outerR = rOuter - (rOuter - rInnerBase) * 0.14 * u * u;
      var px = cx + Math.cos(a) * outerR;
      var py = cy + Math.sin(a) * outerR;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    for (var j = segs - 1; j >= 0; j--) {
      var u2 = j / segs;
      var a2 = headAngle - arcSpan * u2;
      var widthFrac = (1 - u2) * (1 - u2 * 0.42);
      var outerR2 = rOuter - (rOuter - rInnerBase) * 0.14 * u2 * u2;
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
    var lenMult = swordCfg.bladeVisualLengthMult || 1.20;
    var maxGlowMult = swordCfg.maxGlowWidthMult || 0.85;
    var skipOuterGlow = isOuterGlowSkipped(state);
    var skinSpec = getEquippedSkinSpec(state);
    var orbitStyle = (skinSpec && skinSpec.orbitStyle) || 'default';
    var skinAccent = (skinSpec && skinSpec.accentColor) || '#74E0FF';
    var skinAuraGlow = (skinSpec && skinSpec.auraGlow) || 'rgba(116, 224, 255, 0.36)';
    var heroStageIdx = (state.evolution && state.evolution.stageIndex) || 0;
    var wpnTierIdx = heroStageIdx >= 3 ? 2 : (heroStageIdx === 2 ? 1 : 0);
    var wpnSheetCfg = swordCfg.skinWeaponSheet || {};
    var isModeledSkinWpn = !!(orbitStyle !== 'default' && skinSpec && skinSpec.weaponSheetPath);
    var tierTrailWMult = isModeledSkinWpn && wpnSheetCfg.tierTrailWidthMults
      ? (wpnSheetCfg.tierTrailWidthMults[wpnTierIdx] || 1)
      : 1;
    var tierTrailArcMult = isModeledSkinWpn && wpnSheetCfg.tierTrailArcMults
      ? (wpnSheetCfg.tierTrailArcMults[wpnTierIdx] || 1)
      : 1;

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'miter';

    for (var s = 0; s < swordCount; s++) {
      var sw = swords[s];
      var angle = sw.angle;
      var sinA = Math.sin(angle);
      var swordIsBack = sinA < 0;
      if (swordIsBack !== isBackHalf) {
        continue;
      }

      var orbitR = sw.orbitRadius || swordCfg.orbitRadiusBase;
      var sx = pScreenX + Math.cos(angle) * orbitR;
      var sy = pScreenY + sinA * orbitR;
      var sc = sw.scale || swordCfg.visualScaleBase;
      var isMax = !!sw.isMax;

      // 纯视觉长度放大 20%（适配新序列帧角色尺寸，不改变碰撞数值）
      var visHalfLen = (sw.length * 0.5) * lenMult;
      var trailArc = (isMax ? swordCfg.maxTrailArcRad : swordCfg.trailArcRad) * tierTrailArcMult;
      var trailSegs = isMax ? swordCfg.maxTrailSegments : swordCfg.trailSegments;
      var trailWMult = (isMax ? (swordCfg.maxTrailWidthMult || 1.12) : 1) * tierTrailWMult;

      // 局部坐标系尺寸（严格规范：剑柄在 -X、护手在 -X 近原点、剑身与剑尖沿 +X 朝外刺出）
      var hiltEndX = -visHalfLen * 0.56;
      var guardX = -visHalfLen * 0.16;
      var bladeMidX = visHalfLen * 0.36;
      var bladeTipX = visHalfLen * 0.96;
      var bladeHalfW = 3.4 * sc;
      var baseHalfW = 2.2 * sc;
      var guardHalfW = 5.6 * sc;

      // 1. 剑气弧形拖尾：2档强降载跳过；移动端/1档高密度改走单次 arc 细弧快通道（砍掉 80% Skia 多边形计算）
      if (!frameSevereLowPerf) {
      var fastArcTrail = frameIsMobile || frameIsLowPerf || frameUltraDensity;
      var compactTrail = fastArcTrail || frameHighDensity;
      var effTrailSegs = compactTrail
        ? Math.min(trailSegs, (cfg.PERF_GUARD && cfg.PERF_GUARD.COMPACT_SWORD_TRAIL_SEGS) || 8)
        : trailSegs;
      var trailInnerR = Math.max(18, orbitR + guardX + visHalfLen * 0.10);
      var trailOuterR = orbitR + bladeTipX * 0.78;
      var trailBand = Math.max(10, (trailOuterR - trailInnerR) * (isMax ? 0.94 : 0.96));
      var trailMidR = (trailInnerR + trailOuterR) * 0.5;
      var trailHeadAngle = angle - 0.025;

      c.save();
      if (fastArcTrail) {
        c.globalCompositeOperation = 'source-over';
        c.strokeStyle = orbitStyle !== 'default'
          ? ((isMax || wpnTierIdx >= 1) ? skinAccent : skinAuraGlow)
          : (isMax ? 'rgba(255, 214, 92, 0.52)' : 'rgba(116, 224, 255, 0.48)');
        c.lineWidth = (isMax ? 7.5 : 5.5) * tierTrailWMult;
        c.lineCap = 'round';
        c.beginPath();
        c.arc(pScreenX, pScreenY, trailMidR, trailHeadAngle - trailArc * 0.72, trailHeadAngle);
        c.stroke();
        if (isModeledSkinWpn && wpnTierIdx >= 2) {
          c.strokeStyle = '#FFFBE6';
          c.lineWidth = 2.4;
          c.beginPath();
          c.arc(pScreenX, pScreenY, trailMidR, trailHeadAngle - trailArc * 0.46, trailHeadAngle);
          c.stroke();
        }
      } else {
      if (!compactTrail) {
        // 1a. 极浅深蓝/暗棕轮廓垫底（仅桌面非高密度绘制）
        c.globalCompositeOperation = 'source-over';
        drawCometArcRibbon(
          c, pScreenX, pScreenY,
          trailMidR + trailBand * 0.48,
          trailMidR - trailBand * 0.48,
          trailHeadAngle,
          trailArc * 0.72,
          Math.max(6, effTrailSegs - 2),
          isMax ? 'rgba(60, 20, 4, 0.30)' : 'rgba(6, 22, 54, 0.34)'
        );
      }

      // 1b. lighter 发光剑气扫带（lowPerfMode / 高密度战斗跳过最外层多余宽辉光，受单帧 lighter 预算约束）
      setLighterWithBudget(c);
      if (!skipOuterGlow && !compactTrail) {
        drawCometArcRibbon(
          c, pScreenX, pScreenY,
          trailMidR + trailBand * (isMax ? 0.50 : 0.56) * trailWMult,
          trailMidR - trailBand * (isMax ? 0.44 : 0.50) * trailWMult,
          trailHeadAngle,
          trailArc,
          effTrailSegs,
          orbitStyle !== 'default' ? skinAuraGlow : (isMax ? swordCfg.maxTrailGlowColor : swordCfg.trailGlowColor)
        );
      }
      drawCometArcRibbon(
        c, pScreenX, pScreenY,
        trailMidR + trailBand * (isMax ? 0.34 : 0.38),
        trailMidR - trailBand * (isMax ? 0.30 : 0.34),
        trailHeadAngle,
        trailArc * 0.80,
        effTrailSegs,
        orbitStyle !== 'default' ? skinAccent : (isMax ? swordCfg.maxTrailMidColor : swordCfg.trailMidColor)
      );
      drawCometArcRibbon(
        c, pScreenX, pScreenY,
        trailMidR + trailBand * 0.15,
        trailMidR - trailBand * 0.13,
        trailHeadAngle,
        trailArc * 0.54,
        Math.max(5, effTrailSegs - 2),
        isMax ? swordCfg.maxTrailCoreColor : swordCfg.trailCoreColor
      );
      }
      c.restore();
      }

      // 2. 径向放射状环绕武器本体（默认皮肤保持原仙侠飞剑；6 款皮肤优先绘制 3 阶专属建模透明图，随 Lv.1/Lv.10/Lv.15 升级体积与光效，零数值判定改动）
      c.save();
      c.translate(sx, sy);
      c.rotate(angle);

      if (isModeledSkinWpn && Game.CharacterRig && Game.CharacterRig.drawSkinOrbitWeapon) {
        var tierScMult = (wpnSheetCfg.tierScaleMults && wpnSheetCfg.tierScaleMults[wpnTierIdx]) || 1.0;
        var wpnDrawSz = sw.length * (wpnSheetCfg.baseDrawMult || 1.48) * tierScMult * (isMax ? 1.08 : 1.0);
        if (wpnTierIdx >= 2 && !skipOuterGlow) {
          // Lv.15 战神终阶武器华丽化：受预算约束的 lighter 能量神芒光环 + 叠光外廓（零 shadowBlur）
          c.save();
          setLighterWithBudget(c);
          c.globalAlpha = wpnSheetCfg.lv15AuraAlpha || 0.38;
          var auraSz = wpnDrawSz * (wpnSheetCfg.lv15AuraScale || 1.15);
          Game.CharacterRig.drawSkinOrbitWeapon(c, skinSpec.id, wpnTierIdx, auraSz, true);
          c.strokeStyle = skinAccent;
          c.lineWidth = 2.0;
          c.beginPath();
          c.ellipse(wpnDrawSz * 0.04, 0, wpnDrawSz * 0.46, wpnDrawSz * 0.22, 0, 0, TWO_PI);
          c.stroke();
          c.restore();
        } else if (wpnTierIdx === 1 && !skipOuterGlow) {
          c.save();
          setLighterWithBudget(c);
          c.globalAlpha = 0.22;
          Game.CharacterRig.drawSkinOrbitWeapon(c, skinSpec.id, wpnTierIdx, wpnDrawSz * 1.08, true);
          c.restore();
        }
        c.globalCompositeOperation = 'source-over';
        if (Game.CharacterRig.drawSkinOrbitWeapon(c, skinSpec.id, wpnTierIdx, wpnDrawSz, false)) {
          c.restore();
          continue;
        }
      }

      if (orbitStyle === 'kunai') {
        // 黑猫刺客：暗红苦无 / 飞镖（径向朝外刺出）
        c.globalCompositeOperation = 'source-over';
        c.beginPath();
        c.moveTo(bladeTipX, 0);
        c.lineTo(bladeMidX * 0.65, bladeHalfW * 1.45);
        c.lineTo(guardX, baseHalfW * 0.55);
        c.lineTo(guardX, -baseHalfW * 0.55);
        c.lineTo(bladeMidX * 0.65, -bladeHalfW * 1.45);
        c.closePath();
        c.strokeStyle = '#2B070D';
        c.lineWidth = isMax ? 4.2 : 3.6;
        c.stroke();
        c.fillStyle = isMax ? '#54121E' : '#2C1820';
        c.fill();
        c.strokeStyle = isMax ? '#FF7080' : '#FF3B4E';
        c.lineWidth = isMax ? 2.2 : 1.7;
        c.stroke();
        // 暗红刃心高光
        c.fillStyle = '#FFD1D7';
        c.beginPath();
        c.moveTo(bladeTipX * 0.88, 0);
        c.lineTo(bladeMidX * 0.6, bladeHalfW * 0.48);
        c.lineTo(guardX + 2, 0);
        c.lineTo(bladeMidX * 0.6, -bladeHalfW * 0.48);
        c.closePath();
        c.fill();
        // 苦无红绳柄与尾环
        c.strokeStyle = '#D92638';
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(guardX, 0);
        c.lineTo(hiltEndX + 3, 0);
        c.stroke();
        c.strokeStyle = '#FFB8C0';
        c.lineWidth = 1.9;
        c.beginPath();
        c.arc(hiltEndX, 0, 3.6 * sc, 0, TWO_PI);
        c.stroke();
        c.restore();
        continue;
      } else if (orbitStyle === 'chef') {
        // 奶牛猫厨师：菜刀与平底锅交替环绕
        c.globalCompositeOperation = 'source-over';
        if ((s & 1) === 0) {
          // 亮银中华菜刀
          c.fillStyle = isMax ? '#FFF6DB' : '#E4EEF8';
          c.strokeStyle = '#253140';
          c.lineWidth = 2.6;
          c.beginPath();
          c.moveTo(guardX, -bladeHalfW * 1.15);
          c.lineTo(bladeTipX * 0.88, -bladeHalfW * 1.25);
          c.lineTo(bladeTipX * 0.94, bladeHalfW * 1.75);
          c.lineTo(guardX, bladeHalfW * 1.65);
          c.closePath();
          c.fill();
          c.stroke();
          // 锋利刀口高光与挂孔
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 1.6;
          c.beginPath();
          c.moveTo(guardX + 2, bladeHalfW * 1.45);
          c.lineTo(bladeTipX * 0.90, bladeHalfW * 1.55);
          c.stroke();
          c.fillStyle = '#334255';
          c.beginPath();
          c.arc(bladeTipX * 0.72, -bladeHalfW * 0.6, 1.8 * sc, 0, TWO_PI);
          c.fill();
          // 木质刀柄
          c.strokeStyle = '#5E3214';
          c.lineWidth = 4.6;
          c.beginPath();
          c.moveTo(guardX, -bladeHalfW * 0.55);
          c.lineTo(hiltEndX, -bladeHalfW * 0.55);
          c.stroke();
          c.strokeStyle = '#C67B3E';
          c.lineWidth = 2.2;
          c.stroke();
        } else {
          // 铁艺平底锅（锅柄指向主角，锅面朝外）
          var panCx = bladeMidX * 0.78;
          var panR = 9.2 * sc;
          c.strokeStyle = '#3A2112';
          c.lineWidth = 4.4;
          c.beginPath();
          c.moveTo(panCx - panR + 1, 0);
          c.lineTo(hiltEndX, 0);
          c.stroke();
          c.strokeStyle = '#B86E35';
          c.lineWidth = 2.0;
          c.stroke();
          c.fillStyle = '#3A4250';
          c.strokeStyle = isMax ? '#FFD666' : '#DCE7F5';
          c.lineWidth = 2.2;
          c.beginPath();
          c.arc(panCx, 0, panR, 0, TWO_PI);
          c.fill();
          c.stroke();
          // 煎蛋暖金高光小点
          c.fillStyle = '#FFFDF5';
          c.beginPath();
          c.arc(panCx + 1, 0, panR * 0.52, 0, TWO_PI);
          c.fill();
          c.fillStyle = '#FFB82E';
          c.beginPath();
          c.arc(panCx + 1.5, 0, panR * 0.28, 0, TWO_PI);
          c.fill();
        }
        c.restore();
        continue;
      } else if (orbitStyle === 'fortune') {
        // 财神橘猫：金元宝与方孔铜钱交替环绕
        c.globalCompositeOperation = 'source-over';
        if ((s & 1) === 0) {
          // 金元宝
          var igX = bladeMidX * 0.45;
          c.fillStyle = '#FFD43B';
          c.strokeStyle = '#6E3204';
          c.lineWidth = 2.4;
          c.beginPath();
          c.arc(igX, 0, 6.2 * sc, -Math.PI * 0.5, Math.PI * 0.5);
          c.fill();
          c.stroke();
          c.beginPath();
          c.moveTo(igX + 4.5 * sc, -11 * sc);
          c.quadraticCurveTo(igX + 1.5 * sc, 0, igX + 4.5 * sc, 11 * sc);
          c.lineTo(igX - 5.5 * sc, 7.5 * sc);
          c.lineTo(igX - 5.5 * sc, -7.5 * sc);
          c.closePath();
          c.fillStyle = isMax ? '#FFE875' : '#FFCA28';
          c.fill();
          c.stroke();
          c.fillStyle = '#FFF9D4';
          c.beginPath();
          c.ellipse(igX + 2.5 * sc, 0, 2.0 * sc, 4.8 * sc, 0, 0, TWO_PI);
          c.fill();
        } else {
          // 方孔铜钱 + 红穗
          var cnX = bladeMidX * 0.55;
          var cnR = 8.4 * sc;
          c.strokeStyle = '#E63946';
          c.lineWidth = 2.2;
          c.beginPath();
          c.moveTo(cnX - cnR, 0);
          c.lineTo(hiltEndX, -2.5 * sc);
          c.moveTo(cnX - cnR, 0);
          c.lineTo(hiltEndX, 2.5 * sc);
          c.stroke();
          c.fillStyle = isMax ? '#FFE36E' : '#F6BD2E';
          c.strokeStyle = '#6E3204';
          c.lineWidth = 2.2;
          c.beginPath();
          c.arc(cnX, 0, cnR, 0, TWO_PI);
          c.fill();
          c.stroke();
          c.fillStyle = '#6E3204';
          c.fillRect(cnX - 2.6 * sc, -2.6 * sc, 5.2 * sc, 5.2 * sc);
        }
        c.restore();
        continue;
      } else if (orbitStyle === 'astro') {
        // 宇航员猫：小卫星与光环星球交替环绕
        c.globalCompositeOperation = 'source-over';
        var ax = bladeMidX * 0.52;
        if ((s & 1) === 0) {
          // 宇航小卫星（太阳翼+白银舱体+青光天线）
          c.fillStyle = '#2B7DE9';
          c.strokeStyle = '#D6F3FF';
          c.lineWidth = 1.4;
          c.fillRect(ax - 3.6 * sc, -13 * sc, 7.2 * sc, 26 * sc);
          c.strokeRect(ax - 3.6 * sc, -13 * sc, 7.2 * sc, 26 * sc);
          c.fillStyle = '#F2F7FF';
          c.strokeStyle = '#1E3A5F';
          c.lineWidth = 2.0;
          c.fillRect(ax - 5.2 * sc, -4.8 * sc, 10.4 * sc, 9.6 * sc);
          c.strokeRect(ax - 5.2 * sc, -4.8 * sc, 10.4 * sc, 9.6 * sc);
          c.strokeStyle = '#8CE8FF';
          c.lineWidth = 2.0;
          c.beginPath();
          c.moveTo(ax + 5.2 * sc, 0);
          c.lineTo(bladeTipX * 0.88, 0);
          c.stroke();
          c.fillStyle = isMax ? '#FFF29C' : '#7BF5FF';
          c.beginPath();
          c.arc(bladeTipX * 0.88, 0, 2.5 * sc, 0, TWO_PI);
          c.fill();
        } else {
          // 环状小星球
          var plR = 7.4 * sc;
          c.fillStyle = isMax ? '#8A7CFF' : '#4CC9F0';
          c.strokeStyle = '#17294D';
          c.lineWidth = 2.0;
          c.beginPath();
          c.arc(ax, 0, plR, 0, TWO_PI);
          c.fill();
          c.stroke();
          c.strokeStyle = '#FFE48F';
          c.lineWidth = 2.2;
          c.beginPath();
          c.ellipse(ax, 0, plR * 1.65, plR * 0.55, 0.35, 0, TWO_PI);
          c.stroke();
          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.arc(ax + 2.2 * sc, -2.2 * sc, 2.0 * sc, 0, TWO_PI);
          c.fill();
        }
        c.restore();
        continue;
      } else if (orbitStyle === 'mecha') {
        // 机甲猫：浮游炮本体 + 青色高频激光刃
        c.globalCompositeOperation = 'source-over';
        // 浮游炮银灰尾舱
        c.fillStyle = '#9AA9BE';
        c.strokeStyle = '#132638';
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(guardX + 4 * sc, -guardHalfW * 0.95);
        c.lineTo(hiltEndX, -baseHalfW * 1.25);
        c.lineTo(hiltEndX - 3 * sc, 0);
        c.lineTo(hiltEndX, baseHalfW * 1.25);
        c.lineTo(guardX + 4 * sc, guardHalfW * 0.95);
        c.closePath();
        c.fill();
        c.stroke();
        // 高能青色光刃（外青晕 + 亮青刃 + 纯白芯）
        c.beginPath();
        c.moveTo(bladeTipX * 1.02, 0);
        c.lineTo(bladeMidX, bladeHalfW * 1.15);
        c.lineTo(guardX + 2 * sc, baseHalfW * 0.95);
        c.lineTo(guardX + 2 * sc, -baseHalfW * 0.95);
        c.lineTo(bladeMidX, -bladeHalfW * 1.15);
        c.closePath();
        c.strokeStyle = '#0D4659';
        c.lineWidth = 3.4;
        c.stroke();
        if (!skipOuterGlow) {
          setLighterWithBudget(c);
          c.strokeStyle = isMax ? 'rgba(136, 255, 255, 0.72)' : 'rgba(42, 232, 255, 0.62)';
          c.lineWidth = isMax ? 7.6 : 6.0;
          c.stroke();
        }
        c.fillStyle = isMax ? '#78FFFF' : '#3DF5FF';
        c.fill();
        c.fillStyle = '#FFFFFF';
        c.beginPath();
        c.moveTo(bladeTipX * 0.94, 0);
        c.lineTo(bladeMidX, bladeHalfW * 0.45);
        c.lineTo(guardX + 3 * sc, 0);
        c.lineTo(bladeMidX, -bladeHalfW * 0.45);
        c.closePath();
        c.fill();
        c.restore();
        continue;
      } else if (orbitStyle === 'taoist') {
        // 道袍剑仙猫：青白小飞剑（莲纹剑格 + 青玉剑身 + 飘逸剑穗）
        c.globalCompositeOperation = 'source-over';
        c.beginPath();
        c.moveTo(bladeTipX * 1.02, 0);
        c.lineTo(bladeMidX, bladeHalfW * 0.92);
        c.lineTo(guardX, baseHalfW * 0.88);
        c.lineTo(guardX, -baseHalfW * 0.88);
        c.lineTo(bladeMidX, -bladeHalfW * 0.92);
        c.closePath();
        c.strokeStyle = '#0E4239';
        c.lineWidth = 3.6;
        c.stroke();
        if (!skipOuterGlow) {
          setLighterWithBudget(c);
          c.strokeStyle = isMax ? 'rgba(148, 255, 224, 0.72)' : 'rgba(84, 240, 206, 0.56)';
          c.lineWidth = isMax ? 7.4 : 5.8;
          c.stroke();
        }
        c.fillStyle = isMax ? '#A8FFE8' : '#7BF2D6';
        c.strokeStyle = '#EFFFFB';
        c.lineWidth = 1.6;
        c.fill();
        c.stroke();
        c.fillStyle = '#FFFFFF';
        c.beginPath();
        c.moveTo(bladeTipX * 0.92, 0);
        c.lineTo(bladeMidX, bladeHalfW * 0.34);
        c.lineTo(guardX + 2, 0);
        c.lineTo(bladeMidX, -bladeHalfW * 0.34);
        c.closePath();
        c.fill();
        // 金玉剑格与青白剑柄
        c.globalCompositeOperation = 'source-over';
        c.strokeStyle = '#FFD970';
        c.lineWidth = 2.8;
        c.beginPath();
        c.moveTo(guardX + 1.5 * sc, -guardHalfW * 0.95);
        c.lineTo(guardX - 1.5 * sc, 0);
        c.lineTo(guardX + 1.5 * sc, guardHalfW * 0.95);
        c.moveTo(guardX, 0);
        c.lineTo(hiltEndX, 0);
        c.stroke();
        c.restore();
        continue;
      }

      var glowCol = isMax ? swordCfg.maxBladeGlowColor : swordCfg.bladeGlowColor;
      var outlineCol = isMax ? swordCfg.maxBladeOutlineColor : swordCfg.bladeOutlineColor;
      var bladeFill = isMax ? swordCfg.maxBladeColor : swordCfg.bladeColor;
      var bladeEdge = isMax ? swordCfg.maxBladeEdgeColor : swordCfg.bladeEdgeColor;
      var bladeCore = isMax ? swordCfg.maxBladeCoreColor : swordCfg.bladeCoreColor;
      var hiltCol = isMax ? swordCfg.maxHiltColor : swordCfg.hiltColor;

      // 2a. 深色赛璐璐外描边垫底（压在冰环/亮光效上依然层次分明）
      c.globalCompositeOperation = 'source-over';
      c.beginPath();
      c.moveTo(bladeTipX, 0);
      c.lineTo(bladeMidX, bladeHalfW);
      c.lineTo(guardX, baseHalfW);
      c.lineTo(guardX, -baseHalfW);
      c.lineTo(bladeMidX, -bladeHalfW);
      c.closePath();

      c.strokeStyle = outlineCol;
      c.lineWidth = isMax ? 4.2 : 3.8;
      c.stroke();

      // 2b. 外层宽光晕（lowPerfMode / 高密度战斗跳过多余 lighter 外晕；满级辉光收敛 15%）
      if (!skipOuterGlow) {
        setLighterWithBudget(c);
        c.strokeStyle = glowCol;
        c.lineWidth = isMax ? 9.4 * maxGlowMult : 6.8;
        c.stroke();
      }

      // 2c. 中层高饱和剑身与锋利亮边
      c.fillStyle = bladeFill;
      c.strokeStyle = bladeEdge;
      c.lineWidth = isMax ? 2.1 : 1.7;
      c.fill();
      c.stroke();

      // 2d. 内层纯白细芯（沿 +X 延伸至剑尖的白热剑脊）
      c.fillStyle = bladeCore;
      c.beginPath();
      c.moveTo(bladeTipX * 0.94, 0);
      c.lineTo(bladeMidX, bladeHalfW * 0.42);
      c.lineTo(guardX + 1.5, baseHalfW * 0.36);
      c.lineTo(guardX + 1.5, -baseHalfW * 0.36);
      c.lineTo(bladeMidX, -bladeHalfW * 0.42);
      c.closePath();
      c.fill();

      // 2e. 护手（位于 guardX ≈ -4 附近）与剑柄（沿 -X 指向主角中心）
      c.globalCompositeOperation = 'source-over';
      c.strokeStyle = outlineCol;
      c.lineWidth = isMax ? 5.0 : 4.2;
      c.beginPath();
      c.moveTo(guardX + 2.2 * sc, -guardHalfW);
      c.lineTo(guardX - 1.2 * sc, 0);
      c.lineTo(guardX + 2.2 * sc, guardHalfW);
      c.moveTo(guardX - 0.5 * sc, 0);
      c.lineTo(hiltEndX, 0);
      c.stroke();

      c.strokeStyle = hiltCol;
      c.lineWidth = isMax ? 2.9 : 2.4;
      c.stroke();

      // 剑柄尾端配重小圆珠（-X 端）
      c.fillStyle = hiltCol;
      c.beginPath();
      c.arc(hiltEndX, 0, isMax ? 2.6 : 2.1, 0, TWO_PI);
      c.fill();

      // 护手中心高亮宝石菱晶
      if (!skipOuterGlow) {
        setLighterWithBudget(c);
      }
      c.fillStyle = '#FFFFFF';
      var gemR = isMax ? 4.0 : 2.8;
      c.beginPath();
      c.moveTo(guardX + gemR, 0);
      c.lineTo(guardX, gemR * 0.85);
      c.lineTo(guardX - gemR, 0);
      c.lineTo(guardX, -gemR * 0.85);
      c.closePath();
      c.fill();

      c.restore();
    }
    c.restore();
  }

  // ---- 辅助：屏外奇遇宝箱与关底 Boss 边缘指向箭头 ----
  function renderOffscreenChestArrows(c, state) {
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

    // 1. v2.24 P1-1 关底 Boss 离屏/贴边醒目猩红方向箭头（越过安全 HUD 边距即亮起，显示 BOSS + HP% + 脉冲指向箭头）
    var activeBoss = state && state.boss && state.boss.active && state.boss.entity && state.boss.entity.active
      ? state.boss.entity
      : null;
    if (state && state.boss) {
      state.boss.edgeArrowVisible = false;
    }
    if (activeBoss) {
      var bsx = activeBoss.x - viewLeft;
      var bsy = activeBoss.y - viewTop;
      var bossCfgA = cfg.BOSS || {};
      var edgeX = bossCfgA.EDGE_ARROW_MARGIN_X || 44;
      var edgeTop = bossCfgA.EDGE_ARROW_MARGIN_TOP || 92;
      var edgeBot = bossCfgA.EDGE_ARROW_MARGIN_BOTTOM || 84;
      if (bsx < edgeX || bsx > w - edgeX || bsy < edgeTop || bsy > h - edgeBot) {
        if (state && state.boss) {
          state.boss.edgeArrowVisible = true;
          state.boss.edgeArrowFrames = (state.boss.edgeArrowFrames || 0) + 1;
        }
        var bAng = Math.atan2(bsy - cyCenter, bsx - cxCenter);
        var bCos = Math.cos(bAng);
        var bSin = Math.sin(bAng);
        var btX = bCos > 0.0001 ? (maxX - cxCenter) / bCos : (bCos < -0.0001 ? (minX - cxCenter) / bCos : 1e9);
        var btY = bSin > 0.0001 ? (maxY - cyCenter) / bSin : (bSin < -0.0001 ? (minY - cyCenter) / bSin : 1e9);
        var btHit = btX < btY ? btX : btY;
        var bax = Math.max(minX, Math.min(maxX, cxCenter + bCos * btHit));
        var bay = Math.max(minY, Math.min(maxY, cyCenter + bSin * btHit));
        var bPulse = 1 + Math.sin(((state && state.elapsedTime) || 0) * 9.5) * 0.08;
        var br = (ea.RADIUS + 4) * bPulse;
        var bHpPct = activeBoss.maxHp > 0 ? Math.max(1, Math.ceil((activeBoss.hp / activeBoss.maxHp) * 100)) : 0;
        c.save();
        c.fillStyle = 'rgba(38, 6, 16, 0.96)';
        c.strokeStyle = '#FFD866';
        c.lineWidth = 3.2;
        c.beginPath();
        c.arc(bax, bay, br + 1.2, 0, TWO_PI);
        c.fill();
        c.stroke();
        c.strokeStyle = '#FF3E68';
        c.lineWidth = 2.2;
        c.beginPath();
        c.arc(bax, bay, br - 1.2, 0, TWO_PI);
        c.stroke();
        c.fillStyle = '#FFE48C';
        c.font = '900 9px system-ui, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('BOSS', bax, bay - 4.5);
        c.fillStyle = '#FFFFFF';
        c.font = '800 8.5px ui-monospace, monospace';
        c.fillText(bHpPct + '%', bax, bay + 6);
        var bTip = br + ea.ARROW_SIZE + 4;
        var bBase = br + 2.5;
        var bSide = ea.ARROW_SIZE * 0.78;
        c.fillStyle = '#FF3E68';
        c.strokeStyle = '#FFE89E';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(bax + bCos * bTip, bay + bSin * bTip);
        c.lineTo(bax + bCos * bBase - bSin * bSide, bay + bSin * bBase + bCos * bSide);
        c.lineTo(bax + bCos * bBase + bSin * bSide, bay + bSin * bBase - bCos * bSide);
        c.closePath();
        c.fill();
        c.stroke();
        c.restore();
      }
    }

    if (!Game.Combat || !Game.Combat.getChestPool) {
      return;
    }
    var cPool = Game.Combat.getChestPool();
    if (!cPool || cPool.activeCount === 0) {
      return;
    }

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
    setLighterWithBudget(c);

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
    var skipOuterGlowLaser = isOuterGlowSkipped(state);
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
    var skipOuterGlow = isOuterGlowSkipped(state);
    var items = tsPool.items;
    var count = tsPool.activeCount;

    c.save();
    setLighterWithBudget(c);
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

      setLighterWithBudget(c);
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
      setLighterWithBudget(c);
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
    var skipOuterGlow = isOuterGlowSkipped(state);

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
      setLighterWithBudget(c);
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
      setLighterWithBudget(c);
      for (var f = 0; f < pCount; f++) {
        var proj = pItems[f];
        var fx = proj.x - viewLeft;
        var fy = proj.y - viewTop;
        var pr = proj.radius;
        if (fx < -pr * 7 || fx > w + pr * 7 || fy < -pr * 7 || fy > h + pr * 7) {
          continue;
        }

        if (proj.kind === 'chakram') {
          var chCfg = cfg.WEAPONS.goldChakram || {};
          var isMaxCh = !!proj.isMax;
          c.save();
          c.translate(fx, fy);
          c.rotate(proj.spinAngle || 0);
          c.strokeStyle = isMaxCh ? (chCfg.maxOuterColor || 'rgba(214, 96, 255, 0.50)') : (chCfg.outerColor || 'rgba(255, 146, 32, 0.44)');
          c.lineWidth = isMaxCh ? 7.5 : 5.5;
          c.beginPath();
          c.arc(0, 0, pr * 0.92, 0, TWO_PI);
          c.stroke();
          c.fillStyle = isMaxCh ? (chCfg.maxMidColor || '#FFE266') : (chCfg.midColor || '#FFCE45');
          for (var cb = 0; cb < 4; cb++) {
            c.save();
            c.rotate((TWO_PI * cb) / 4);
            c.beginPath();
            c.moveTo(pr * 0.45, -pr * 0.24);
            c.quadraticCurveTo(pr * 1.18, -pr * 0.42, pr * 1.24, pr * 0.16);
            c.quadraticCurveTo(pr * 0.88, pr * 0.12, pr * 0.45, pr * 0.24);
            c.closePath();
            c.fill();
            c.restore();
          }
          c.strokeStyle = chCfg.coreColor || '#FFFCE6';
          c.lineWidth = 2.4;
          c.beginPath();
          c.arc(0, 0, pr * 0.62, 0, TWO_PI);
          c.stroke();
          c.restore();
          continue;
        }

        if (proj.kind === 'talisman') {
          var talCfg = cfg.WEAPONS.starTalisman || {};
          var isMaxTal = !!proj.isMax;
          var tAng = Math.atan2(proj.vy, proj.vx);
          c.save();
          c.translate(fx, fy);
          c.rotate(tAng);
          c.fillStyle = isMaxTal ? (talCfg.maxOuterColor || 'rgba(196, 108, 255, 0.52)') : (talCfg.outerColor || 'rgba(156, 84, 255, 0.45)');
          c.beginPath();
          c.moveTo(pr * 1.6, 0);
          c.lineTo(-pr * 2.8, -pr * 0.72);
          c.lineTo(-pr * 1.8, 0);
          c.lineTo(-pr * 2.8, pr * 0.72);
          c.closePath();
          c.fill();
          c.fillStyle = isMaxTal ? (talCfg.maxMidColor || '#FFE07A') : (talCfg.midColor || '#D49CFF');
          c.beginPath();
          c.moveTo(pr * 1.45, 0);
          c.lineTo(0, -pr * 0.56);
          c.lineTo(-pr * 1.25, 0);
          c.lineTo(0, pr * 0.56);
          c.closePath();
          c.fill();
          c.fillStyle = talCfg.coreColor || '#FFFFFF';
          c.beginPath();
          c.moveTo(pr * 0.95, 0);
          c.lineTo(-pr * 0.45, -pr * 0.24);
          c.lineTo(-pr * 0.45, pr * 0.24);
          c.closePath();
          c.fill();
          c.restore();
          continue;
        }

        var isMaxFire = !!proj.isMax;
        var speed = Math.hypot(proj.vx, proj.vy);
        var backX = speed > 0.01 ? -proj.vx / speed : 0;
        var backY = speed > 0.01 ? -proj.vy / speed : 0;
        var sideX = -backY;
        var sideY = backX;

        // 1. 外层超长橙红流焰拖尾锥（高密度/低帧/移动端精简外层遍数降填充开销）
        if (!frameHighDensity && !frameIsLowPerf) {
          var outerTailLen = isMaxFire ? pr * 5.8 : pr * 3.6;
          var outerHalfW = isMaxFire ? pr * 1.48 : pr * 1.24;
          c.fillStyle = isMaxFire ? fireCfg.maxTailGlowColor : fireCfg.tailGlowColor;
          c.beginPath();
          c.moveTo(fx - backX * pr * 0.45, fy - backY * pr * 0.45);
          c.quadraticCurveTo(fx + sideX * outerHalfW, fy + sideY * outerHalfW, fx + backX * outerTailLen, fy + backY * outerTailLen);
          c.quadraticCurveTo(fx - sideX * outerHalfW, fy - sideY * outerHalfW, fx - backX * pr * 0.45, fy - backY * pr * 0.45);
          c.closePath();
          c.fill();
        }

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

      // Pass 1：脚步扬尘微粒（极端低帧跳过扬尘微粒，保真机流畅）
      if (!frameSevereLowPerf) {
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
      }

      // Pass 2：全部战斗发光粒子（lighter 叠光，零 shadowBlur，受单帧 lighter 预算约束；移动/高密度启用快速矩形火花）
      var fastSparkRect = !!(
        cfg.PERF_GUARD &&
        cfg.PERF_GUARD.FAST_SPARK_RECT_ON_DENSE &&
        (frameHighDensity || frameIsLowPerf || frameIsMobile)
      );
      c.save();
      setLighterWithBudget(c);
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
          var er = pt.radius * (0.45 + 0.60 * ratio);
          if (fastSparkRect) {
            c.fillRect(ptx - er, pty - er, er * 2.2, er * 2.2);
          } else {
            // 带阻力衰减的发光溅射火星（沿速度方向拉出高光火丝）
            var spdE = Math.hypot(pt.vx, pt.vy);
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
          }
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
          if (fastSparkRect) {
            c.fillRect(ptx - cr, pty - cr, cr * 2, cr * 2);
          } else {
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
      }
      c.restore();
    }
  }

  // ---- 第 9 层：精简伤害飘字（24 上限，优先暴击/Boss/大招/回血）与屏外宝箱箭头 ----
  function renderLayer9FloatingTextAndArrows(c, state) {
    if (!Game.Combat) {
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;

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
        } else if (ft.kind === 'boss') {
          style = dtCfg.BOSS_NORMAL || dtCfg.NORMAL;
          popScale = progress < 0.14 ? 0.90 + (progress / 0.14) * 0.16 : 1;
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
        c.fillStyle = style.color;

        // v2.4 真机/高密度减负：普通小额跳伤跳过 Skia 最耗时的 strokeText 路径描边（每帧省 3~5ms），高优暴击/Boss/大招/回血保留描边
        var skipNormalStroke = !!(
          ft.kind === 'normal' &&
          cfg.PERF_GUARD &&
          cfg.PERF_GUARD.SIMPLIFY_TEXT_STROKE_ON_DENSE &&
          (frameHighDensity || frameIsLowPerf || frameIsMobile)
        );
        if (!skipNormalStroke) {
          c.strokeStyle = style.stroke;
          c.lineWidth = style.strokeWidth;
        }

        if (popScale !== 1) {
          c.save();
          c.translate(ftx, fty);
          c.scale(popScale, popScale);
          if (!skipNormalStroke) {
            c.strokeText(ft.text, 0, 0);
          }
          c.fillText(ft.text, 0, 0);
          c.restore();
        } else {
          if (!skipNormalStroke) {
            c.strokeText(ft.text, ftx, fty);
          }
          c.fillText(ft.text, ftx, fty);
        }
      }
      c.restore();
    }

    // 屏外奇遇宝箱边缘金色指向箭头（防漏捡宝箱）
    renderOffscreenChestArrows(c, state);
  }

  // ---- 第 10 层：动态虚拟摇杆（半透明外环 + 实心拖动手柄 + 单一方向指示小箭头，彻底消除双三角残影） ----
  function renderLayer7Joystick(c) {
    var joy = Game.Input.getJoystickState();
    if (joy.alpha <= 0.005) {
      return;
    }
    var cfg = Game.CONFIG.JOYSTICK;

    c.save();
    c.globalAlpha = joy.alpha;

    // 1. 干净简洁的半透明外环
    c.fillStyle = cfg.BASE_FILL;
    c.strokeStyle = cfg.BASE_STROKE;
    c.lineWidth = cfg.BASE_STROKE_WIDTH;
    c.beginPath();
    c.arc(joy.originX, joy.originY, cfg.BASE_RADIUS, 0, TWO_PI);
    c.fill();
    c.stroke();

    // 2. 实心拖动手柄（无多余中心连线/残影）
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
      cfg.KNOB_RADIUS * 0.32,
      0,
      TWO_PI
    );
    c.fill();

    // 3. 指向当前移动方向的单一清晰小箭头（位于外环与手柄外缘，绝无叠加双三角残影或被手柄遮挡）
    var dx = joy.knobX - joy.originX;
    var dy = joy.knobY - joy.originY;
    var dragDist = Math.hypot(dx, dy);
    if (dragDist > cfg.DEADZONE) {
      var dirAngle = Math.atan2(dy, dx);
      var arrowTipR = cfg.BASE_RADIUS + (cfg.ARROW_OFFSET || 22);
      var arrowLen = cfg.ARROW_LENGTH || 11;
      var arrowHalfW = cfg.ARROW_HALF_WIDTH || 7;

      c.save();
      c.translate(joy.originX, joy.originY);
      c.rotate(dirAngle);
      c.fillStyle = cfg.ARROW_COLOR || 'rgba(255, 240, 186, 0.94)';
      c.strokeStyle = cfg.ARROW_STROKE || 'rgba(22, 16, 10, 0.72)';
      c.lineWidth = 1.6;
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(arrowTipR, 0);
      c.lineTo(arrowTipR - arrowLen, -arrowHalfW);
      c.lineTo(arrowTipR - arrowLen * 0.72, 0);
      c.lineTo(arrowTipR - arrowLen, arrowHalfW);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }

    c.restore();
  }

  // ---- 第 6.5 层（最高战斗预警层）：所有敌方危险预警严格绘制在全部武器特效之上（火海/冰阵/电网/飞剑/闪电/大招激光） ----
  function renderLayer6bEnemyDangerTelegraphs(c, state) {
    if (!Game.Combat) {
      return;
    }
    // v2.25 P0-2：Boss 斩杀后（defeated=true）严格零红色预警/零冲锋红线/零 Boss 弹幕残留
    if (state && state.boss && state.boss.defeated) {
      state.boss.lastFrameTelegraphCount = 0;
      return;
    }
    var pool = Game.Combat.getEnemyPool();
    if (!pool || pool.activeCount === 0) {
      if (state && state.boss) state.boss.lastFrameTelegraphCount = 0;
      return;
    }

    var cfg = Game.CONFIG;
    var w = cfg.CANVAS.DESIGN_WIDTH;
    var h = cfg.CANVAS.DESIGN_HEIGHT;
    var viewLeft = state.camera.x - w * 0.5;
    var viewTop = state.camera.y - h * 0.5;
    var chargerCfg = cfg.ENEMIES.CHARGER;
    var bossCfg = cfg.BOSS;
    var bossChargeCfg = bossCfg.CHARGE;
    var bossVis = bossCfg.VISUAL;
    var windupState = Game.Combat.AI_STATE.WINDUP;
    var ringNovaState = Game.Combat.AI_STATE.RING_NOVA_WINDUP;
    var skipOuterGlow = isOuterGlowSkipped(state);
    var t = (state && state.elapsedTime) || 0;
    var drawnTelegraphs = 0;

    var items = pool.items;
    var count = pool.activeCount;

    // 1. 关底 Boss 脚底常驻高对比脉冲危险红圈（严格置顶压过满级火海/冰阵/电网/飞剑，确保任何特效下位置与判定清晰）
    var activeBoss = state.boss && state.boss.active && !state.boss.defeated && state.boss.entity && state.boss.entity.active && state.boss.entity.hp > 0
      ? state.boss.entity
      : null;
    if (activeBoss) {
      var bsx = activeBoss.x - viewLeft;
      var bsy = activeBoss.y - viewTop;
      var br = activeBoss.radius;
      if (bsx >= -br * 2.5 && bsx <= w + br * 2.5 && bsy >= -br * 2.5 && bsy <= h + br * 2.5) {
        var isP2 = activeBoss.bossPhase >= 2 || state.boss.phase >= 2;
        var ringPulse = 1 + Math.sin(t * bossVis.DANGER_RING_PULSE_FREQ) * 0.07;
        var ringR = br * bossVis.DANGER_RING_RADIUS_MULT * ringPulse;
        c.save();
        c.translate(bsx, bsy + br * 0.68);
        c.fillStyle = bossVis.DANGER_RING_FILL;
        c.beginPath();
        c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
        c.fill();

        if (!skipOuterGlow) {
          c.save();
          setLighterWithBudget(c);
          c.strokeStyle = 'rgba(255, 42, 78, 0.44)';
          c.lineWidth = isP2 ? 7.0 : 5.6;
          c.beginPath();
          c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
          c.stroke();
          c.restore();
        }

        c.strokeStyle = isP2 ? bossVis.OUTLINE_P2 : bossVis.OUTLINE_P1;
        c.lineWidth = isP2 ? 3.8 : 3.2;
        c.beginPath();
        c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
        c.stroke();

        c.strokeStyle = bossVis.DANGER_RING_GOLD;
        c.lineWidth = 1.6;
        c.beginPath();
        c.ellipse(0, 0, ringR * 0.82, ringR * 0.36, 0, 0, TWO_PI);
        c.stroke();
        c.restore();

        // 1b. v2.25 P0-3：Boss 二阶段专属「暗影环爆」圆形蓄力红圈预警（死亡瞬清，零 shadowBlur）
        if (activeBoss.aiState === ringNovaState && bossCfg.RING_NOVA) {
          var rnCfg = bossCfg.RING_NOVA;
          var rnRad = activeBoss.ringNovaRadius || rnCfg.RADIUS || 146;
          var rnProg = Math.max(0, Math.min(1, activeBoss.ringNovaProgress || 0));
          var rnDark = (cfg.VFX_LAYER_OPACITY && cfg.VFX_LAYER_OPACITY.TELEGRAPH_OUTLINE_DARK) || 'rgba(14, 4, 10, 0.88)';
          drawnTelegraphs += 1;
          c.save();
          c.fillStyle = rnCfg.FILL_COLOR || 'rgba(255, 26, 70, 0.16)';
          c.beginPath();
          c.arc(bsx, bsy, rnRad, 0, TWO_PI);
          c.fill();
          if (rnProg > 0.02) {
            c.fillStyle = rnCfg.CHARGE_COLOR || 'rgba(255, 42, 86, 0.36)';
            c.beginPath();
            c.arc(bsx, bsy, rnRad * rnProg, 0, TWO_PI);
            c.fill();
          }
          c.strokeStyle = rnDark;
          c.lineWidth = 5.4;
          c.beginPath();
          c.arc(bsx, bsy, rnRad, 0, TWO_PI);
          c.stroke();
          c.strokeStyle = rnProg > 0.78 && Math.sin(rnProg * 44) > 0 ? '#FFF2F6' : (rnCfg.BORDER_COLOR || 'rgba(255, 92, 128, 0.98)');
          c.lineWidth = 2.8;
          c.beginPath();
          c.arc(bsx, bsy, rnRad, 0, TWO_PI);
          c.stroke();
          c.strokeStyle = 'rgba(255, 232, 142, 0.94)';
          c.lineWidth = 2.0;
          c.setLineDash([8, 6]);
          c.beginPath();
          c.arc(bsx, bsy, rnRad * Math.max(0.18, rnProg), 0, TWO_PI);
          c.stroke();
          c.restore();
        }
      }
    }

    // 2. 冲锋怪与关底 Boss「充能红框危险带」（v2.3：贴合碰撞宽度 + 降噪透明；多条重叠时仅高亮最近/最危急一条）
    var px = state.player ? state.player.x : state.camera.x;
    var py = state.player ? state.player.y : state.camera.y;
    var primaryIndex = -1;
    var primaryScore = Infinity;
    for (var pi = 0; pi < count; pi++) {
      var pe = items[pi];
      if ((pe.type !== 'charger' && pe.type !== 'boss') || pe.aiState !== windupState) {
        continue;
      }
      if (pe.type === 'boss') {
        primaryIndex = pi;
        primaryScore = -1;
        break;
      }
      var pdx = pe.x - px;
      var pdy = pe.y - py;
      var pDist = Math.hypot(pdx, pdy);
      var pProg = pe.telegraphProgress > 0 ? pe.telegraphProgress : 0;
      var score = pDist * (1.15 - Math.min(1, pProg) * 0.35);
      if (score < primaryScore) {
        primaryScore = score;
        primaryIndex = pi;
      }
    }
    var secondaryAlpha = chargerCfg.TELEGRAPH_SECONDARY_ALPHA !== undefined ? chargerCfg.TELEGRAPH_SECONDARY_ALPHA : 0.36;

    for (var i = 0; i < count; i++) {
      var e = items[i];
      if ((e.type !== 'charger' && e.type !== 'boss') || e.aiState !== windupState) {
        continue;
      }
      if (e.type === 'boss' && (!e.active || e.hp <= 0 || !activeBoss)) {
        continue;
      }
      drawnTelegraphs += 1;

      var isBossLine = e.type === 'boss';
      var isPrimary = isBossLine || i === primaryIndex;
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
      var pulseFlash = isPrimary && prog > 0.78 && Math.sin(prog * 44) > 0;

      c.save();
      if (!isPrimary) {
        c.globalAlpha = secondaryAlpha;
      }
      c.translate(sx, sy);
      c.rotate(ang);

      // 2a. 危险带半透明红底（清晰标示完整冲锋碰撞矩形）
      c.fillStyle = lineCfg.TELEGRAPH_BG_COLOR;
      c.fillRect(0, -halfW, len, zoneW);

      // 2b. 蓄力内部充能红光：从怪物脚下按进度向前填满整条矩形带
      if (fillLen > 0.5) {
        c.fillStyle = lineCfg.TELEGRAPH_CHARGE_COLOR;
        c.fillRect(0, -halfW, fillLen, zoneW);
      }

      // 2c. 内部方向指引箭头刻度（仅主危险带绘制，次级预警条省去箭头避免遮挡怪群与经验豆）
      if (isPrimary) {
        var chevStep = isBossLine ? 66 : 52;
        var chevSize = halfW * 0.48;
        c.strokeStyle = 'rgba(255, 132, 152, 0.36)';
        c.lineWidth = isBossLine ? 2.2 : 1.4;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        for (var cxPos = chevStep * 0.7; cxPos < len - chevSize; cxPos += chevStep) {
          c.moveTo(cxPos - chevSize * 0.55, -chevSize * 0.65);
          c.lineTo(cxPos + chevSize * 0.45, 0);
          c.lineTo(cxPos - chevSize * 0.55, chevSize * 0.65);
        }
        c.stroke();
      }

      // 2d. v2.24 P1-2：先衬一层深黑高对比外描边，再绘高亮红框（哪怕重叠在亮青极寒法阵/金大招上也一秒清晰可辨）
      var darkKeyline = (cfg.VFX_LAYER_OPACITY && cfg.VFX_LAYER_OPACITY.TELEGRAPH_OUTLINE_DARK) || 'rgba(14, 4, 10, 0.88)';
      c.strokeStyle = darkKeyline;
      c.lineWidth = (isPrimary ? lineCfg.TELEGRAPH_BORDER_WIDTH : 1.2) + 2.6;
      c.strokeRect(0, -halfW, len, zoneW);

      if (isPrimary) {
        setLighterWithBudget(c);
        if (!skipOuterGlow) {
          c.strokeStyle = lineCfg.TELEGRAPH_BORDER_GLOW;
          c.lineWidth = lineCfg.TELEGRAPH_BORDER_WIDTH * 2.2;
          c.strokeRect(0, -halfW, len, zoneW);
        }
      }

      c.strokeStyle = pulseFlash ? lineCfg.TELEGRAPH_PULSE_COLOR : lineCfg.TELEGRAPH_BORDER_COLOR;
      c.lineWidth = isPrimary ? lineCfg.TELEGRAPH_BORDER_WIDTH : 1.2;
      c.strokeRect(0, -halfW, len, zoneW);

      // 2e. 蓄力推进前沿高亮充能线（配深底衬确保在亮光法阵上绝不融合）
      if (fillLen > 1 && fillLen < len) {
        c.globalCompositeOperation = 'source-over';
        c.strokeStyle = darkKeyline;
        c.lineWidth = (isBossLine ? 3.2 : (isPrimary ? 2.2 : 1.4)) + 2.0;
        c.beginPath();
        c.moveTo(fillLen, -halfW);
        c.lineTo(fillLen, halfW);
        c.stroke();
        c.strokeStyle = lineCfg.TELEGRAPH_FRONT_COLOR;
        c.lineWidth = isBossLine ? 3.2 : (isPrimary ? 2.2 : 1.4);
        c.beginPath();
        c.moveTo(fillLen, -halfW);
        c.lineTo(fillLen, halfW);
        c.stroke();
      }

      c.restore();

      // 2f. 脚底蓄力收缩锁定环
      var ringR2 = e.radius * (1.32 - prog * 0.32);
      c.save();
      if (!isPrimary) {
        c.globalAlpha = secondaryAlpha + 0.14;
      }
      c.strokeStyle = lineCfg.TELEGRAPH_RING_COLOR;
      c.lineWidth = isBossLine ? 2.8 : (isPrimary ? 1.9 : 1.3);
      c.beginPath();
      c.ellipse(sx, sy + e.radius * 0.55, ringR2, ringR2 * 0.52, 0, 0, TWO_PI);
      c.stroke();
      c.restore();
    }

    // 3. v2.16 P1-2：Boss 远程暗影弹幕球（高对比亮边 + 中心炽白核，置顶于预警层确保弹幕清晰可躲）
    var bpPool = Game.Combat && Game.Combat.getBossProjectilePool ? Game.Combat.getBossProjectilePool() : null;
    if (bpPool && bpPool.activeCount > 0) {
      var bpCfgR = (bossCfg && bossCfg.PROJECTILES) || {};
      var bpItems = bpPool.items;
      var bpCnt = bpPool.activeCount;
      for (var bi = 0; bi < bpCnt; bi++) {
        var bp = bpItems[bi];
        var bsxP = bp.x - viewLeft;
        var bsyP = bp.y - viewTop;
        var bpr = bp.radius || 9.5;
        if (bsxP < -bpr * 2 || bsxP > w + bpr * 2 || bsyP < -bpr * 2 || bsyP > h + bpr * 2) continue;
        c.save();
        c.fillStyle = 'rgba(18, 6, 26, 0.92)';
        c.beginPath();
        c.arc(bsxP, bsyP, bpr + 2.6, 0, TWO_PI);
        c.fill();
        c.fillStyle = bp.isHoming ? (bpCfgR.HOMING_COLOR || '#C86CFF') : (bpCfgR.MID_COLOR || '#FF4B8B');
        c.beginPath();
        c.arc(bsxP, bsyP, bpr + 0.6, 0, TWO_PI);
        c.fill();
        c.strokeStyle = bp.isHoming ? '#FFF2A6' : (bpCfgR.RING_COLOR || '#FFD866');
        c.lineWidth = 1.8;
        c.stroke();
        c.fillStyle = bpCfgR.CORE_COLOR || '#FFF2F8';
        c.beginPath();
        c.arc(bsxP, bsyP, bpr * 0.48, 0, TWO_PI);
        c.fill();
        c.restore();
      }
    }

    if (state && state.boss) {
      state.boss.lastFrameTelegraphCount = drawnTelegraphs;
      if (state.boss.defeated && drawnTelegraphs > 0) {
        state.boss.postDeathRedTelegraphFrames = (state.boss.postDeathRedTelegraphFrames || 0) + 1;
      }
    }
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
      buildDriedFishSprite();
      buildChestSprite();
      loadVfxSprites();
      // 仅清空旧 context 绑定的 pattern，保留图片缓存；实际地砖按当前关卡首次渲染时懒加载
      var tileKeys = Object.keys(mapTileCache);
      for (var tk = 0; tk < tileKeys.length; tk++) {
        mapTileCache[tileKeys[tk]].pattern = null;
        mapTileCache[tileKeys[tk]].patternCtx = null;
      }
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

    isMobileDevice: function () {
      return isMobileTouchDevice();
    },

    useLighterIfBudget: function (targetCtx) {
      return setLighterWithBudget(targetCtx || ctx);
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

    prepareStage: function (stageNum) {
      return prepareStageMapTile(stageNum);
    },

    getMapTileCacheStats: function () {
      var keys = Object.keys(mapTileCache);
      var loaded = 0;
      for (var i = 0; i < keys.length; i++) {
        if (mapTileCache[keys[i]].loaded) loaded += 1;
      }
      return {
        requested: keys.length,
        loaded: loaded,
        activeTilePath: activeMapTilePath,
        evictions: mapTileEvictions,
        keys: keys
      };
    },

    getSceneDecorStats: function () {
      return {
        stage: stageDecorAtlas ? stageDecorAtlas.stage : 0,
        biomeId: stageDecorAtlas ? stageDecorAtlas.biomeId : '',
        bakedPropCount: stageDecorAtlas && stageDecorAtlas.props ? Object.keys(stageDecorAtlas.props).length : 0,
        lastFrameDrawnProps: lastDecorDrawnProps,
        lastFrameSkippedByPerf: lastDecorSkippedByPerf,
        perfTier: lastDecorPerfTier,
        currentDensityRatio: lastDecorKeepRatio,
        cacheEvictions: stageDecorEvictions
      };
    },

    getLastRenderError: function () {
      return { count: renderErrorCount, lastError: lastRenderError };
    },

    /**
     * 严格遵循渲染层级规范：敌方危险预警（红线/红框/Boss危险红圈）独立置顶于全部武器特效之上
     * v2.4：模块级零闭包单层异常隔离（零每帧堆分配 GC）
     */
    render: function (state) {
      if (!ctx) {
        return;
      }

      var cfg = Game.CONFIG;
      var hdCfg = cfg.HIGH_DENSITY_GUARD || {};
      var isLowPerf = !!(state && state.perf && state.perf.lowPerfMode);
      frameIsLowPerf = isLowPerf;
      frameSevereLowPerf = !!(state && state.perf && state.perf.severeLowFpsMode);
      frameCriticalLowPerf = !!(state && state.perf && state.perf.criticalLowFpsMode);
      frameIsMobile = !!(state && state.perf && state.perf.isMobile);
      frameHighDensity = !!(state && state.perf && state.perf.highDensityMode);
      frameUltraDensity = !!(state && state.perf && state.perf.ultraDensityMode);
      frameLighterCalls = 0;
      frameGroundZoneTextures = 0;
      // v2.24 P1-2：每帧零分配扫描是否有冲锋/Boss 预警带与多法阵叠加，动态调节法阵层透明度让位于敌人与预警线
      frameHasDangerTelegraph = false;
      frameActiveZoneCount = 0;
      if (Game.Combat) {
        var zPoolScan = Game.Combat.getGroundZonePool ? Game.Combat.getGroundZonePool() : null;
        if (zPoolScan) frameActiveZoneCount = zPoolScan.activeCount || 0;
        var ePoolScan = Game.Combat.getEnemyPool ? Game.Combat.getEnemyPool() : null;
        var windupScan = Game.Combat.AI_STATE ? Game.Combat.AI_STATE.WINDUP : 1;
        var ringScan = Game.Combat.AI_STATE && Game.Combat.AI_STATE.RING_NOVA_WINDUP !== undefined ? Game.Combat.AI_STATE.RING_NOVA_WINDUP : 3;
        var bossDeadScan = !!(state && state.boss && state.boss.defeated);
        if (!bossDeadScan && ePoolScan && ePoolScan.activeCount > 0) {
          var eArrScan = ePoolScan.items;
          var eLenScan = ePoolScan.activeCount;
          for (var es = 0; es < eLenScan; es++) {
            var ee = eArrScan[es];
            if ((ee.type === 'charger' || ee.type === 'boss') && (ee.aiState === windupScan || ee.aiState === ringScan)) {
              frameHasDangerTelegraph = true;
              break;
            }
          }
        }
      }
      var vfxLayerCfg = cfg.VFX_LAYER_OPACITY || {};
      frameVfxOpacityMult = 1.0;
      if (frameActiveZoneCount >= 2) {
        frameVfxOpacityMult *= (vfxLayerCfg.MULTI_ZONE_OVERLAP_MULT || 0.78);
      }
      if (frameHasDangerTelegraph) {
        frameVfxOpacityMult *= (vfxLayerCfg.TELEGRAPH_ACTIVE_VFX_MULT || 0.56);
      }
      frameLighterBudget = frameSevereLowPerf
        ? (hdCfg.SEVERE_MAX_LIGHTER_CALLS !== undefined ? hdCfg.SEVERE_MAX_LIGHTER_CALLS : 0)
        : (frameUltraDensity && hdCfg.ULTRA_MAX_LIGHTER_CALLS > 0
          ? hdCfg.ULTRA_MAX_LIGHTER_CALLS
          : ((frameHighDensity || isLowPerf) && hdCfg.MAX_LIGHTER_CALLS_PER_FRAME > 0
            ? hdCfg.MAX_LIGHTER_CALLS_PER_FRAME
            : 9999));
      if (frameIsMobile && hdCfg.MOBILE_MAX_LIGHTER_CALLS !== undefined && frameLighterBudget > hdCfg.MOBILE_MAX_LIGHTER_CALLS) {
        frameLighterBudget = hdCfg.MOBILE_MAX_LIGHTER_CALLS;
      }

      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      var cam = state.camera;
      frameHasShake = !!(cam && cam.shakeTimer > 0 && cam.shakeDuration > 0 && cam.shakeIntensity > 0);
      frameShakeX = 0;
      frameShakeY = 0;
      if (frameHasShake) {
        var shakeRatio = cam.shakeTimer / cam.shakeDuration;
        var amp = cam.shakeIntensity * shakeRatio * shakeRatio;
        var freq = Game.CONFIG.CAMERA.SHAKE.FREQUENCY;
        var phase = (cam.shakeDuration - cam.shakeTimer) * freq + (cam.shakeSeed || 0);
        frameShakeX = Math.sin(phase * 1.13) * amp;
        frameShakeY = Math.cos(phase * 1.47) * amp;
      }

      ctx.save();
      if (frameHasShake) {
        ctx.translate(frameShakeX, frameShakeY);
      }

      // (1) 深色竞技场网格背景（随关卡切换配色）
      runIsolatedPass('Layer1Background', renderLayer1Background, ctx, state, true);
      // (2) 地面掉落物（经验豆 + 回血药 + 奇遇宝箱）
      runIsolatedPass('Layer2Drops', renderLayer2GroundAndDrops, ctx, state, true);
      // (3) 地面 DoT 区（冰霜法阵+冰锥簇 / 熔岩焦坑+火海 / 雷击焦坑+感电电网）与底层范围特效
      runIsolatedPass('Layer3BottomEffects', renderLayer3BottomEffects, ctx, state, true);
      // (4) 普通怪物层（3 类 1×4 序列帧小怪及异常状态）
      runIsolatedPass('Layer4Enemies', renderLayer4Enemies, ctx, state, true);
      // (5) 技能特效层（完整径向飞剑阵 + 扫射激光 + 天雷 + 天降陨石 + 连锁闪电 + 火球 + 粒子，全部置于 Boss 与主角之下）
      runIsolatedPass('Layer5Skills', renderLayer5SkillsBundle, ctx, state, true);
      // (6) 关底 Boss「暗影猫王」（压过全部技能特效层，避免被满级冰雷火海遮蔽）
      runIsolatedPass('Layer6Boss', renderLayer6Boss, ctx, state, true);
      // (7) 主角橘猫层（脚底法阵 + 高对比亮金/暖白识别光环 + 橘猫本体 + 残影 + 血条，永不被特效或怪物遮挡）
      runIsolatedPass('Layer7Player', renderLayer5Player, ctx, state, true);
      // (8) 最高战斗危险预警层（敌方冲锋红框危险带 + Boss 冲锋预警带 + Boss 脚底脉冲危险红圈）
      runIsolatedPass('Layer8Telegraphs', renderLayer6bEnemyDangerTelegraphs, ctx, state, true);
      // (9) 精简伤害飘字（24 上限，优先暴击/Boss/大招）与屏外宝箱箭头
      runIsolatedPass('Layer9FloatingText', renderLayer9FloatingTextAndArrows, ctx, state, true);

      ctx.restore();
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      // (10) 干净简洁的虚拟摇杆（半透明外环 + 实心手柄 + 单一方向指示小箭头）
      runIsolatedPass('Layer10Joystick', renderLayer7Joystick, ctx, state, false);

      if (state && state.perf) {
        state.perf.lastLighterCalls = frameLighterCalls;
        state.perf.lastGroundZoneTextures = frameGroundZoneTextures;
      }
    }
  };
})(window.Game = window.Game || {});
