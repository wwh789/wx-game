(function (Game) {
  'use strict';

  /**
   * 统一美术风格矢量骨骼与小怪离屏预烘焙模块（v1.6）：
   * - 统一粗描边赛璐璐卡通风（#1B1218 2px~2.5px 外描边 + 主色/暗部阴影/亮高光，零 shadowBlur）
   * - 主角 4 阶橘猫（灵猫 / 剑侠猫 / 霸王猫 / 圣尊橘神）实时分部件骨骼动画，弃用静态 PNG
   * - 关底 BOSS（暗影猫王）实时分部件骨骼动画 + 常驻高对比暗金/亮红外描边与脚下红环
   * - 3 类小怪（影魔小兽 / 狂暴红角魔 / 重铠影魔）初始化时离屏预烘焙 6 帧动画图集（含普通态 + 受击闪白态；冲锋怪额外含第 7 帧低伏蓄力态）
   */
  var TWO_PI = Math.PI * 2;
  var monsterAtlases = null;
  var atlasStats = null;

  function getCfg() {
    return Game.CONFIG.CHARACTER_RIG;
  }

  // ---- 赛璐璐通用绘制辅助 ----
  function drawCelEllipse(c, cx, cy, rx, ry, rot, fill, shadow, highlight, outlineColor, lineW, isFlash) {
    c.save();
    c.translate(cx, cy);
    if (rot) c.rotate(rot);

    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, TWO_PI);
    c.fill();

    if (!isFlash && shadow) {
      c.save();
      c.clip();
      c.fillStyle = shadow;
      c.beginPath();
      c.ellipse(rx * 0.16, ry * 0.34, rx * 1.02, ry * 0.86, 0, 0, TWO_PI);
      c.fill();
      if (highlight) {
        c.fillStyle = highlight;
        c.beginPath();
        c.ellipse(-rx * 0.24, -ry * 0.38, rx * 0.46, ry * 0.26, -0.22, 0, TWO_PI);
        c.fill();
      }
      c.restore();
    }

    if (lineW > 0) {
      c.strokeStyle = outlineColor;
      c.lineWidth = lineW;
      c.beginPath();
      c.ellipse(0, 0, rx, ry, 0, 0, TWO_PI);
      c.stroke();
    }
    c.restore();
  }

  function drawRoundedLimb(c, x1, y1, x2, y2, thickness, fill, outlineColor, lineW) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (lineW > 0) {
      c.strokeStyle = outlineColor;
      c.lineWidth = thickness + lineW * 2;
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    }
    c.strokeStyle = fill;
    c.lineWidth = thickness;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }

  function drawCurvedTail(c, x0, y0, cx1, cy1, x1, y1, thickness, fill, stripeColor, outlineColor, lineW, isFlash) {
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (lineW > 0) {
      c.strokeStyle = outlineColor;
      c.lineWidth = thickness + lineW * 2;
      c.beginPath();
      c.moveTo(x0, y0);
      c.quadraticCurveTo(cx1, cy1, x1, y1);
      c.stroke();
    }
    c.strokeStyle = fill;
    c.lineWidth = thickness;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(cx1, cy1, x1, y1);
    c.stroke();

    if (!isFlash && stripeColor) {
      c.strokeStyle = stripeColor;
      c.lineWidth = Math.max(1.5, thickness * 0.42);
      c.setLineDash([2.8, 3.6]);
      c.beginPath();
      c.moveTo(x0, y0);
      c.quadraticCurveTo(cx1, cy1, x1, y1);
      c.stroke();
      c.setLineDash([]);
    }
    c.restore();
  }

  function drawCatEars(c, headX, headY, headRx, headRy, furMain, furShadow, earInner, outlineColor, lineW, isFlash) {
    var sides = [-1, 1];
    for (var i = 0; i < 2; i++) {
      var s = sides[i];
      var bx1 = headX + s * (headRx * 0.24);
      var by1 = headY - headRy * 0.72;
      var tipX = headX + s * (headRx * 0.78);
      var tipY = headY - headRy * 1.44;
      var bx2 = headX + s * (headRx * 0.90);
      var by2 = headY - headRy * 0.24;

      c.fillStyle = furMain;
      c.strokeStyle = outlineColor;
      c.lineWidth = lineW;
      c.beginPath();
      c.moveTo(bx1, by1);
      c.quadraticCurveTo(headX + s * headRx * 0.56, headY - headRy * 1.36, tipX, tipY);
      c.quadraticCurveTo(headX + s * headRx * 0.96, headY - headRy * 0.88, bx2, by2);
      c.closePath();
      c.fill();

      if (!isFlash) {
        // 耳内粉色三角
        c.fillStyle = earInner;
        c.beginPath();
        c.moveTo(headX + s * (headRx * 0.36), headY - headRy * 0.68);
        c.lineTo(headX + s * (headRx * 0.70), headY - headRy * 1.18);
        c.lineTo(headX + s * (headRx * 0.74), headY - headRy * 0.42);
        c.closePath();
        c.fill();
      }

      c.beginPath();
      c.moveTo(bx1, by1);
      c.quadraticCurveTo(headX + s * headRx * 0.56, headY - headRy * 1.36, tipX, tipY);
      c.quadraticCurveTo(headX + s * headRx * 0.96, headY - headRy * 0.88, bx2, by2);
      c.closePath();
      c.stroke();
    }
  }

  function drawForeheadStripes(c, headX, headY, headRx, headRy, stripeColor) {
    c.save();
    c.strokeStyle = stripeColor;
    c.lineWidth = Math.max(1.8, headRx * 0.14);
    c.lineCap = 'round';
    var topY = headY - headRy * 0.90;
    c.beginPath();
    c.moveTo(headX + 0.5, topY);
    c.lineTo(headX + 0.5, topY + headRy * 0.38);
    c.moveTo(headX - headRx * 0.24, topY + 1.2);
    c.lineTo(headX - headRx * 0.16, topY + headRy * 0.34);
    c.moveTo(headX + headRx * 0.28, topY + 1.2);
    c.lineTo(headX + headRx * 0.20, topY + headRy * 0.34);
    c.stroke();
    c.restore();
  }

  function isBlinkingNow(idleTime) {
    var cfg = getCfg();
    var period = cfg.BLINK_PERIOD || 3.6;
    var dur = cfg.BLINK_DURATION || 0.13;
    var t = idleTime % period;
    return t > period - dur;
  }

  // ============================================================================
  // 一、主角 4 阶橘猫实时分部件骨骼动画（锚点在脚底中心 (0, 0)，向上为 -Y，默认朝右 +X）
  // ============================================================================

  function drawHeroStage1(c, p, anim, outline, lw) {
    // Lv.1 灵猫：圆润萌橘猫，红项圈+晃动小金铃铛，四肢小短腿奔跑，弯曲橘尾巴摇摆
    var walk = Math.sin(anim.walkPhase) * anim.moveBlend;
    var opp = -walk;
    var breathe = Math.sin(anim.idleTime * 3.4) * 1.0 * (1 - anim.moveBlend);
    var tailWave = Math.sin(anim.idleTime * 5.2 + anim.walkPhase * 0.7);
    var blink = isBlinkingNow(anim.idleTime);

    // 1. 弯曲橘尾巴（后层）
    drawCurvedTail(
      c, -10, -14,
      -22, -16 + tailWave * 4.5,
      -21 + tailWave * 2.5, -28 + tailWave * 3.0,
      5.4, p.FUR_MAIN, p.STRIPE, outline, lw, false
    );

    // 2. 后腿与前腿交替奔跑
    var legSwing = walk * 6.5;
    var oppSwing = opp * 6.5;
    drawRoundedLimb(c, -6, -10, -7 - legSwing, -2.5 - Math.max(0, -walk) * 2.5, 6.2, p.FUR_SHADOW, outline, lw);
    drawRoundedLimb(c, 5, -10, 6 + legSwing, -2.5 - Math.max(0, walk) * 2.5, 6.2, p.FUR_MAIN, outline, lw);

    // 3. 圆润身体 + 米白小肚皮
    var bodyY = -17 + breathe * 0.5;
    drawCelEllipse(c, 0, bodyY, 13.5, 11.5, 0, p.FUR_MAIN, p.FUR_SHADOW, p.FUR_LIGHT, outline, lw, false);
    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(2.2, bodyY + 1.8, 7.6, 7.2, 0, 0, TWO_PI);
    c.fill();

    // 4. 小前爪（左右交替摆动）
    drawRoundedLimb(c, -4, -17, -6 + oppSwing * 0.7, -9.5 - Math.max(0, opp) * 2, 5.2, p.FUR_MAIN, outline, lw);
    drawRoundedLimb(c, 7, -17, 9 - oppSwing * 0.7, -9.5 - Math.max(0, walk) * 2, 5.2, p.CREAM_MAIN, outline, lw);

    // 5. 红项圈 + 随跑动晃动的小金铃铛
    var collarY = -25.5 + breathe * 0.6;
    c.strokeStyle = outline;
    c.lineWidth = 6.2;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-10, collarY);
    c.quadraticCurveTo(1, collarY + 3.8, 10.5, collarY);
    c.stroke();

    c.strokeStyle = p.COLLAR_RED;
    c.lineWidth = 3.2;
    c.beginPath();
    c.moveTo(-10, collarY);
    c.quadraticCurveTo(1, collarY + 3.8, 10.5, collarY);
    c.stroke();

    var bellSwing = -walk * 2.6 + Math.sin(anim.idleTime * 4.2) * 0.8;
    var bellX = 2.5 + bellSwing;
    var bellY = collarY + 4.8;
    drawCelEllipse(c, bellX, bellY, 3.6, 3.6, 0, p.GOLD_MAIN, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, 1.8, false);
    c.fillStyle = outline;
    c.beginPath();
    c.arc(bellX + 0.5, bellY + 0.8, 0.9, 0, TWO_PI);
    c.fill();

    // 6. 大萌圆头 + 双耳 + 额头虎斑纹
    var headX = 1.0;
    var headY = -36.5 + breathe;
    drawCatEars(c, headX, headY, 15.5, 13.2, p.FUR_MAIN, p.FUR_SHADOW, p.EAR_INNER, outline, lw, false);
    drawCelEllipse(c, headX, headY, 15.8, 13.4, 0, p.FUR_MAIN, p.FUR_SHADOW, p.FUR_LIGHT, outline, lw, false);
    drawForeheadStripes(c, headX, headY, 15.8, 13.4, p.STRIPE);

    // 脸颊米白嘴套
    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(headX + 2.4, headY + 4.8, 8.2, 5.2, 0, 0, TWO_PI);
    c.fill();

    // 腮红
    c.fillStyle = p.CHEEK;
    c.beginPath();
    c.ellipse(headX - 6.8, headY + 3.2, 3.0, 1.8, 0, 0, TWO_PI);
    c.ellipse(headX + 10.2, headY + 3.2, 2.8, 1.8, 0, 0, TWO_PI);
    c.fill();

    // 灵动大眼（带偶发眨眼）
    var eyeY = headY + 0.2;
    if (blink) {
      c.strokeStyle = p.EYE_DARK;
      c.lineWidth = 2.1;
      c.beginPath();
      c.moveTo(headX - 6.8, eyeY);
      c.quadraticCurveTo(headX - 4.2, eyeY - 2.0, headX - 1.6, eyeY);
      c.moveTo(headX + 4.4, eyeY);
      c.quadraticCurveTo(headX + 6.8, eyeY - 2.0, headX + 9.2, eyeY);
      c.stroke();
    } else {
      c.fillStyle = p.EYE_DARK;
      c.beginPath();
      c.arc(headX - 4.2, eyeY, 2.9, 0, TWO_PI);
      c.arc(headX + 6.8, eyeY, 2.9, 0, TWO_PI);
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.arc(headX - 5.0, eyeY - 1.0, 1.1, 0, TWO_PI);
      c.arc(headX + 6.0, eyeY - 1.0, 1.1, 0, TWO_PI);
      c.fill();
    }

    // 小粉鼻 + 笑嘴
    c.fillStyle = p.NOSE;
    c.beginPath();
    c.moveTo(headX + 1.0, headY + 2.6);
    c.lineTo(headX + 3.6, headY + 2.6);
    c.lineTo(headX + 2.3, headY + 4.4);
    c.closePath();
    c.fill();

    c.strokeStyle = outline;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(headX - 0.6, headY + 5.2);
    c.quadraticCurveTo(headX + 1.0, headY + 7.2, headX + 2.3, headY + 5.0);
    c.quadraticCurveTo(headX + 3.6, headY + 7.2, headX + 5.2, headY + 5.2);
    c.stroke();
  }

  function drawHeroStage2(c, p, anim, outline, lw) {
    // Lv.5 剑侠猫：修长敏捷、双股物理飘动红色武道额带、双前臂与双脚踝白色绷带、锐利眼神大步跨跑
    var walk = Math.sin(anim.walkPhase) * anim.moveBlend;
    var opp = -walk;
    var breathe = Math.sin(anim.idleTime * 3.5) * 1.1 * (1 - anim.moveBlend);
    var waveT = anim.idleTime * 9.5 + anim.walkPhase * 0.9;
    var blink = isBlinkingNow(anim.idleTime);

    // 1. 灵活橘尾巴
    drawCurvedTail(
      c, -10, -21,
      -25, -24 + Math.sin(waveT * 0.7) * 5,
      -26, -37 + Math.cos(waveT * 0.7) * 4,
      5.2, p.FUR_MAIN, p.STRIPE, outline, lw, false
    );

    // 2. 双股物理飘动红色武道额带（后层飘带，随移动反向波浪摆动）
    var ribStrength = 0.45 + anim.moveBlend * 0.95;
    for (var rb = 0; rb < 2; rb++) {
      var phaseOff = rb * 1.35;
      var baseY = -49 + rb * 3.2 + breathe;
      var len = rb === 0 ? 25 : 20;
      var midX = -13 - len * 0.45 * ribStrength;
      var midY = baseY + 2 + Math.sin(waveT + phaseOff) * (3.5 + anim.moveBlend * 3.0);
      var endX = -13 - len * ribStrength;
      var endY = baseY + 5 + Math.sin(waveT - 1.1 + phaseOff) * (5.2 + anim.moveBlend * 3.6);

      c.lineCap = 'round';
      c.strokeStyle = outline;
      c.lineWidth = (rb === 0 ? 5.2 : 4.2) + lw * 1.6;
      c.beginPath();
      c.moveTo(-11, baseY);
      c.quadraticCurveTo(midX, midY, endX, endY);
      c.stroke();

      c.strokeStyle = rb === 0 ? p.HEADBAND_RED : p.HEADBAND_SHADOW;
      c.lineWidth = rb === 0 ? 4.6 : 3.6;
      c.beginPath();
      c.moveTo(-11, baseY);
      c.quadraticCurveTo(midX, midY, endX, endY);
      c.stroke();
    }

    // 3. 大步跨跑双腿 + 脚踝白色武道缠布绷带
    var lFootX = -6 - walk * 10.5;
    var lFootY = -3 - Math.max(0, -walk) * 4.5;
    var rFootX = 6 + walk * 10.5;
    var rFootY = -3 - Math.max(0, walk) * 4.5;

    // 后腿
    drawRoundedLimb(c, -4, -18, lFootX, lFootY, 7.0, p.FUR_SHADOW, outline, lw);
    drawRoundedLimb(c, lFootX * 0.72 - 1.2, -9.5, lFootX, lFootY - 1, 7.2, p.BANDAGE_SHADOW, outline, 1.8);
    // 前腿
    drawRoundedLimb(c, 4, -18, rFootX, rFootY, 7.2, p.FUR_MAIN, outline, lw);
    drawRoundedLimb(c, rFootX * 0.72 + 1.2, -9.5, rFootX, rFootY - 1, 7.4, p.BANDAGE_MAIN, outline, 1.8);

    // 4. 后臂（带白绷带）
    var bHandX = -10 + opp * 9;
    var bHandY = -24 + Math.abs(opp) * 2;
    drawRoundedLimb(c, -8, -32, bHandX, bHandY, 6.2, p.FUR_SHADOW, outline, lw);
    drawRoundedLimb(c, -8 + (bHandX + 8) * 0.48, -32 + (bHandY + 32) * 0.48, bHandX, bHandY, 6.4, p.BANDAGE_MAIN, outline, 1.8);

    // 5. 修长敏捷躯干 + 胸毛 + 武道麻绳腰带
    var torsoY = -28 + breathe * 0.5;
    drawCelEllipse(c, 0, torsoY, 12.2, 13.5, 0, p.FUR_MAIN, p.FUR_SHADOW, p.FUR_LIGHT, outline, lw, false);
    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(2.5, torsoY - 1, 6.6, 8.2, 0, 0, TWO_PI);
    c.fill();

    // 武道腰带与下垂绳结
    c.fillStyle = p.BELT_BROWN;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.roundRect(-11.5, torsoY + 6.5, 23, 5.2, 2.2);
    c.fill();
    c.stroke();
    // 腰带垂端
    var knotSway = -walk * 3.5;
    drawRoundedLimb(c, 2, torsoY + 11, 4 + knotSway, torsoY + 18.5, 3.2, p.BELT_BROWN, outline, 1.6);

    // 6. 前臂（挥臂跑动 + 白色武道缠布绷带 + 紧握拳头）
    var fHandX = 11 - opp * 10;
    var fHandY = -25 - Math.max(0, walk) * 3;
    drawRoundedLimb(c, 8, -32, fHandX, fHandY, 6.4, p.FUR_MAIN, outline, lw);
    drawRoundedLimb(c, 8 + (fHandX - 8) * 0.42, -32 + (fHandY + 32) * 0.42, fHandX, fHandY, 6.8, p.BANDAGE_MAIN, outline, 1.8);
    // 绷带交叉纹
    c.strokeStyle = p.BANDAGE_SHADOW;
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(fHandX - 2, fHandY - 2);
    c.lineTo(fHandX + 2, fHandY + 2);
    c.stroke();

    // 7. 锐利猫头 + 红色武道额带
    var headX = 1.5;
    var headY = -46.5 + breathe;
    drawCatEars(c, headX, headY, 15.0, 12.6, p.FUR_MAIN, p.FUR_SHADOW, p.EAR_INNER, outline, lw, false);
    drawCelEllipse(c, headX, headY, 15.2, 12.6, 0, p.FUR_MAIN, p.FUR_SHADOW, p.FUR_LIGHT, outline, lw, false);
    drawForeheadStripes(c, headX, headY, 15.2, 12.6, p.STRIPE);

    // 额头红巾主带
    c.fillStyle = p.HEADBAND_RED;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.roundRect(headX - 15.2, headY - 7.4, 30.4, 5.4, 2.2);
    c.fill();
    c.stroke();

    // 嘴套
    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(headX + 2.8, headY + 4.4, 7.8, 4.6, 0, 0, TWO_PI);
    c.fill();

    // 锐利干劲眼神 + 倾斜浓眉
    var eyeY = headY + 0.6;
    if (blink) {
      c.strokeStyle = p.EYE_DARK;
      c.lineWidth = 2.1;
      c.beginPath();
      c.moveTo(headX - 6.2, eyeY);
      c.lineTo(headX - 1.6, eyeY);
      c.moveTo(headX + 4.4, eyeY);
      c.lineTo(headX + 9.0, eyeY);
      c.stroke();
    } else {
      c.fillStyle = p.EYE_DARK;
      c.beginPath();
      c.ellipse(headX - 3.6, eyeY, 2.6, 2.8, 0, 0, TWO_PI);
      c.ellipse(headX + 6.8, eyeY, 2.6, 2.8, 0, 0, TWO_PI);
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.arc(headX - 4.3, eyeY - 0.9, 0.95, 0, TWO_PI);
      c.arc(headX + 6.1, eyeY - 0.9, 0.95, 0, TWO_PI);
      c.fill();
    }
    // 锐利剑眉
    c.strokeStyle = outline;
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(headX - 7.0, eyeY - 4.2);
    c.lineTo(headX - 0.8, eyeY - 2.2);
    c.moveTo(headX + 9.8, eyeY - 4.2);
    c.lineTo(headX + 3.8, eyeY - 2.2);
    c.stroke();

    // 鼻与自信笑嘴
    c.fillStyle = p.NOSE;
    c.beginPath();
    c.arc(headX + 2.5, headY + 3.4, 1.7, 0, TWO_PI);
    c.fill();
    c.strokeStyle = outline;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(headX - 0.5, headY + 5.6);
    c.quadraticCurveTo(headX + 3.2, headY + 7.2, headX + 6.6, headY + 4.8);
    c.stroke();
  }

  function drawHeroStage3(c, p, anim, outline, lw) {
    // Lv.10 霸王猫：宽肩倒三角肌肉猛男猫、小金冠、多段波浪深红披风、古铜护腕与腰甲
    var walk = Math.sin(anim.walkPhase) * anim.moveBlend;
    var opp = -walk;
    var breathe = Math.sin(anim.idleTime * 3.0) * 1.4 * (1 - anim.moveBlend);
    var capeT = anim.idleTime * 7.2 + anim.walkPhase * 0.85;
    var blink = isBlinkingNow(anim.idleTime);

    // 1. 多段波浪飘动深红霸王披风（最底层）
    var flare = 1 + anim.moveBlend * 0.55;
    var w1 = Math.sin(capeT) * (3.5 + anim.moveBlend * 3.5);
    var w2 = Math.sin(capeT - 1.2) * (5.2 + anim.moveBlend * 4.5);
    c.save();
    c.fillStyle = p.CAPE_RED;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-14, -52 + breathe);
    c.quadraticCurveTo(-28 * flare, -36 + w1, -30 * flare, -12 + w2);
    c.quadraticCurveTo(-12, -8 + w1 * 0.6, 15, -13 + w2 * 0.35);
    c.quadraticCurveTo(18, -34, 14, -52 + breathe);
    c.closePath();
    c.fill();

    // 披风暗部内折阴影
    c.fillStyle = p.CAPE_SHADOW;
    c.beginPath();
    c.moveTo(-12, -48 + breathe);
    c.quadraticCurveTo(-22 * flare, -30 + w1, -22 * flare, -12 + w2);
    c.lineTo(-4, -10 + w1 * 0.5);
    c.quadraticCurveTo(-6, -32, -4, -48 + breathe);
    c.closePath();
    c.fill();

    // 披风金色下摆滚边
    c.strokeStyle = p.CAPE_TRIM;
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(-29 * flare, -13 + w2);
    c.quadraticCurveTo(-11, -9 + w1 * 0.6, 14, -14 + w2 * 0.35);
    c.stroke();

    // 披风外描边重绘保证闭合利落
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-14, -52 + breathe);
    c.quadraticCurveTo(-28 * flare, -36 + w1, -30 * flare, -12 + w2);
    c.quadraticCurveTo(-12, -8 + w1 * 0.6, 15, -13 + w2 * 0.35);
    c.quadraticCurveTo(18, -34, 14, -52 + breathe);
    c.closePath();
    c.stroke();
    c.restore();

    // 2. 强壮橘尾
    drawCurvedTail(
      c, -11, -22,
      -26, -18 + Math.sin(capeT * 0.8) * 4,
      -31, -28 + Math.cos(capeT * 0.8) * 4,
      6.0, p.FUR_MAIN, p.STRIPE, outline, lw, false
    );

    // 3. 强壮迈步双腿
    var lLegX = -8 - walk * 9.5;
    var lLegY = -3.5 - Math.max(0, -walk) * 3.8;
    var rLegX = 8 + walk * 9.5;
    var rLegY = -3.5 - Math.max(0, walk) * 3.8;
    drawRoundedLimb(c, -7, -23, lLegX, lLegY, 10.2, p.FUR_SHADOW, outline, lw);
    drawRoundedLimb(c, 7, -23, rLegX, rLegY, 10.6, p.FUR_MAIN, outline, lw);

    // 4. 后肌肉手臂 + 古铜护腕
    var bElbowX = -20 + opp * 4;
    var bElbowY = -41;
    var bFistX = -21 + opp * 8.5;
    var bFistY = -28;
    drawRoundedLimb(c, -15, -49 + breathe, bElbowX, bElbowY, 9.6, p.FUR_SHADOW, outline, lw);
    drawRoundedLimb(c, bElbowX, bElbowY, bFistX, bFistY, 8.6, p.BRONZE_SHADOW, outline, lw);
    drawCelEllipse(c, bFistX, bFistY + 2, 5.2, 4.8, 0, p.FUR_SHADOW, p.FUR_SHADOW, null, outline, lw, false);

    // 5. 宽肩倒三角肌肉躯干（胸肌 + 腹肌赛璐璐线条）
    var chestY = -42 + breathe * 0.6;
    c.fillStyle = p.FUR_MAIN;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-17, chestY - 10);
    c.quadraticCurveTo(0, chestY - 14, 17, chestY - 10);
    c.lineTo(12, chestY + 18);
    c.lineTo(-12, chestY + 18);
    c.closePath();
    c.fill();

    // 躯干暗部阴影
    c.fillStyle = p.FUR_SHADOW;
    c.beginPath();
    c.moveTo(-16, chestY - 9);
    c.lineTo(-11, chestY + 17);
    c.lineTo(-3, chestY + 17);
    c.lineTo(-7, chestY - 10);
    c.closePath();
    c.fill();

    // 胸肌与腹肌米白区块
    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(-4.5, chestY - 1.5, 6.2, 5.2, 0, 0, TWO_PI);
    c.ellipse(6.0, chestY - 1.5, 6.2, 5.2, 0, 0, TWO_PI);
    c.ellipse(0.8, chestY + 8.5, 7.6, 6.8, 0, 0, TWO_PI);
    c.fill();

    // 胸肌腹肌清晰赛璐璐分界线
    c.strokeStyle = p.FUR_SHADOW;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-10, chestY + 2.5);
    c.quadraticCurveTo(-4, chestY + 4.8, 0.8, chestY + 2.0);
    c.quadraticCurveTo(6, chestY + 4.8, 11, chestY + 2.5);
    c.moveTo(0.8, chestY - 4);
    c.lineTo(0.8, chestY + 14);
    c.moveTo(-4.5, chestY + 8.2);
    c.lineTo(6.0, chestY + 8.2);
    c.stroke();

    // 斜挎古铜皮带
    c.strokeStyle = outline;
    c.lineWidth = 7.4;
    c.beginPath();
    c.moveTo(-14, chestY - 10);
    c.lineTo(11, chestY + 14);
    c.stroke();
    c.strokeStyle = p.BRONZE_MAIN;
    c.lineWidth = 4.2;
    c.beginPath();
    c.moveTo(-14, chestY - 10);
    c.lineTo(11, chestY + 14);
    c.stroke();

    // 躯干外描边
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-17, chestY - 10);
    c.quadraticCurveTo(0, chestY - 14, 17, chestY - 10);
    c.lineTo(12, chestY + 18);
    c.lineTo(-12, chestY + 18);
    c.closePath();
    c.stroke();

    // 古铜腰甲 + 前摆战裙
    c.fillStyle = p.BRONZE_MAIN;
    c.beginPath();
    c.roundRect(-13, chestY + 14, 26, 6.4, 2.5);
    c.fill();
    c.stroke();
    // 中央金色腰扣
    drawCelEllipse(c, 0.5, chestY + 17.2, 4.2, 3.6, 0, p.GOLD_MAIN, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, 1.8, false);
    // 战裙前摆
    c.fillStyle = p.BRONZE_SHADOW;
    c.beginPath();
    c.moveTo(-8, chestY + 20);
    c.lineTo(8, chestY + 20);
    c.lineTo(6.5 + walk * 2.5, chestY + 31);
    c.lineTo(-6.5 + walk * 2.5, chestY + 31);
    c.closePath();
    c.fill();
    c.stroke();

    // 6. 披风领扣（左右金扣）
    drawCelEllipse(c, -13, chestY - 9, 3.4, 3.4, 0, p.GOLD_MAIN, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, 1.8, false);
    drawCelEllipse(c, 13, chestY - 9, 3.4, 3.4, 0, p.GOLD_MAIN, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, 1.8, false);

    // 7. 前肌肉巨臂 + 古铜护腕 + 紧握铁拳
    var fElbowX = 21 - opp * 4;
    var fElbowY = -41;
    var fFistX = 22 - opp * 8.5;
    var fFistY = -28;
    drawRoundedLimb(c, 15, -49 + breathe, fElbowX, fElbowY, 10.2, p.FUR_MAIN, outline, lw);
    drawRoundedLimb(c, fElbowX, fElbowY, fFistX, fFistY, 9.2, p.BRONZE_LIGHT, outline, lw);
    drawCelEllipse(c, fFistX, fFistY + 2, 5.6, 5.0, 0, p.FUR_MAIN, p.FUR_SHADOW, p.FUR_LIGHT, outline, lw, false);

    // 8. 霸王猫头 + 自信威严表情 + 头顶小金冠
    var headX = 1.0;
    var headY = -62 + breathe;
    drawCatEars(c, headX, headY, 14.8, 12.2, p.FUR_MAIN, p.FUR_SHADOW, p.EAR_INNER, outline, lw, false);
    drawCelEllipse(c, headX, headY, 15.0, 12.2, 0, p.FUR_MAIN, p.FUR_SHADOW, p.FUR_LIGHT, outline, lw, false);
    drawForeheadStripes(c, headX, headY, 15.0, 12.2, p.STRIPE);

    // 嘴套
    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(headX + 2.2, headY + 4.2, 7.6, 4.4, 0, 0, TWO_PI);
    c.fill();

    // 自信锐利眼神
    var eyeY = headY + 0.2;
    if (blink) {
      c.strokeStyle = p.EYE_DARK;
      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(headX - 6.4, eyeY);
      c.lineTo(headX - 1.6, eyeY);
      c.moveTo(headX + 4.0, eyeY);
      c.lineTo(headX + 8.8, eyeY);
      c.stroke();
    } else {
      c.fillStyle = p.EYE_DARK;
      c.beginPath();
      c.arc(headX - 3.8, eyeY, 2.6, 0, TWO_PI);
      c.arc(headX + 6.4, eyeY, 2.6, 0, TWO_PI);
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.arc(headX - 4.4, eyeY - 0.9, 0.95, 0, TWO_PI);
      c.arc(headX + 5.8, eyeY - 0.9, 0.95, 0, TWO_PI);
      c.fill();
    }
    // 霸气浓眉
    c.strokeStyle = outline;
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(headX - 7.2, eyeY - 4.4);
    c.lineTo(headX - 0.8, eyeY - 2.0);
    c.moveTo(headX + 9.6, eyeY - 4.4);
    c.lineTo(headX + 3.4, eyeY - 2.0);
    c.stroke();

    // 鼻 + 自信歪嘴笑
    c.fillStyle = p.NOSE;
    c.beginPath();
    c.arc(headX + 2.0, headY + 3.0, 1.7, 0, TWO_PI);
    c.fill();
    c.strokeStyle = outline;
    c.lineWidth = 1.7;
    c.beginPath();
    c.moveTo(headX - 1.2, headY + 5.6);
    c.quadraticCurveTo(headX + 2.8, headY + 6.6, headX + 6.2, headY + 4.4);
    c.stroke();

    // 头顶小金冠
    var crownY = headY - 12.2;
    c.fillStyle = p.GOLD_MAIN;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(headX - 7.5, crownY + 1);
    c.lineTo(headX - 9.0, crownY - 8.5);
    c.lineTo(headX - 3.2, crownY - 3.6);
    c.lineTo(headX, crownY - 10.5);
    c.lineTo(headX + 3.2, crownY - 3.6);
    c.lineTo(headX + 9.0, crownY - 8.5);
    c.lineTo(headX + 7.5, crownY + 1);
    c.closePath();
    c.fill();
    c.stroke();

    c.fillStyle = p.CAPE_RED;
    c.beginPath();
    c.arc(headX, crownY - 2.6, 1.8, 0, TWO_PI);
    c.fill();
  }

  function drawHeroStage4(c, p, anim, outline, lw) {
    // Lv.15 圣尊橘神：白金神圣胸甲与腿甲、脑后独立悬浮发光金环、左右双层金色天使羽翼、悬浮滑行步态
    var walk = Math.sin(anim.walkPhase) * anim.moveBlend;
    var hoverY = -4.5 + Math.sin(anim.idleTime * 4.0) * 3.0;
    var wingFlap = Math.sin(anim.idleTime * 5.6 + anim.walkPhase * 0.45);
    var haloBob = Math.sin(anim.idleTime * 3.8 + 0.8) * 2.2;

    c.save();
    c.translate(0, hoverY);

    // 1. 背后左右独立流畅扇动的双层金色天使羽翼（无 shadowBlur，靠叠层提亮）
    var wingSides = [-1, 1];
    for (var ws = 0; ws < 2; ws++) {
      var s = wingSides[ws];
      var rotAngle = s * (-0.18 + wingFlap * 0.24 + anim.moveBlend * 0.08);
      c.save();
      c.translate(s * 10, -52);
      c.rotate(rotAngle);

      // 外层金色大羽翼（3 片层次羽刃）
      c.fillStyle = p.WING_OUTER;
      c.strokeStyle = outline;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(s * 24, -22, s * 42, -26);
      c.quadraticCurveTo(s * 36, -12, s * 28, -9);
      c.quadraticCurveTo(s * 38, -6, s * 36, 2);
      c.quadraticCurveTo(s * 26, 4, s * 20, 3);
      c.quadraticCurveTo(s * 28, 9, s * 24, 15);
      c.quadraticCurveTo(s * 12, 14, 0, 8);
      c.closePath();
      c.fill();
      c.stroke();

      // 内层亮白金羽毛
      c.fillStyle = p.WING_INNER;
      c.beginPath();
      c.moveTo(s * 2, 1);
      c.quadraticCurveTo(s * 18, -12, s * 31, -15);
      c.quadraticCurveTo(s * 22, -3, s * 14, 1);
      c.quadraticCurveTo(s * 20, 4, s * 16, 9);
      c.quadraticCurveTo(s * 8, 8, s * 2, 5);
      c.closePath();
      c.fill();

      c.restore();
    }

    // 2. 神光长尾
    drawCurvedTail(
      c, -9, -24,
      -25, -20 + Math.sin(anim.idleTime * 5) * 4,
      -29, -31 + Math.cos(anim.idleTime * 5) * 4,
      5.8, p.FUR_LIGHT, p.FUR_MAIN, outline, lw, false
    );

    // 3. 悬浮微曲双腿 + 白金神圣腿甲
    var legGlide = walk * 5.0;
    drawRoundedLimb(c, -7, -24, -9 - legGlide, -5, 9.6, p.FUR_SHADOW, outline, lw);
    drawRoundedLimb(c, -8 - legGlide * 0.6, -14, -9 - legGlide, -4.5, 9.8, p.DIVINE_WHITE, outline, 2.0);
    drawRoundedLimb(c, 7, -24, 9 + legGlide, -5, 10.0, p.FUR_MAIN, outline, lw);
    drawRoundedLimb(c, 8 + legGlide * 0.6, -14, 9 + legGlide, -4.5, 10.2, p.DIVINE_WHITE, outline, 2.0);
    // 膝甲金饰
    drawCelEllipse(c, -8 - legGlide * 0.6, -14.5, 3.6, 3.0, 0, p.DIVINE_GOLD, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, 1.5, false);
    drawCelEllipse(c, 8 + legGlide * 0.6, -14.5, 3.6, 3.0, 0, p.DIVINE_GOLD, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, 1.5, false);

    // 4. 后战神手臂 + 白金护臂
    var bArmY = -36 + Math.sin(anim.idleTime * 4) * 2;
    drawRoundedLimb(c, -16, -53, -24, bArmY, 9.8, p.FUR_MAIN, outline, lw);
    drawRoundedLimb(c, -21, -43, -24, bArmY + 6, 9.4, p.DIVINE_GOLD, outline, lw);
    drawCelEllipse(c, -24, bArmY + 8, 5.2, 4.8, 0, p.FUR_LIGHT, p.FUR_MAIN, null, outline, lw, false);

    // 5. 战神肌肉躯干 + 白金神圣胸甲（带金色能量符纹）
    var chestY = -46;
    c.fillStyle = p.FUR_MAIN;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-17.5, chestY - 11);
    c.quadraticCurveTo(0, chestY - 15, 17.5, chestY - 11);
    c.lineTo(12, chestY + 20);
    c.lineTo(-12, chestY + 20);
    c.closePath();
    c.fill();
    c.stroke();

    // 白金神圣胸甲（V 形神甲）
    c.fillStyle = p.DIVINE_WHITE;
    c.beginPath();
    c.moveTo(-16, chestY - 10);
    c.quadraticCurveTo(0, chestY - 13, 16, chestY - 10);
    c.lineTo(12, chestY + 6);
    c.lineTo(0, chestY + 13);
    c.lineTo(-12, chestY + 6);
    c.closePath();
    c.fill();
    c.stroke();

    // 胸甲金色符纹与中央能量菱晶
    c.strokeStyle = p.DIVINE_GOLD;
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(-11, chestY - 6);
    c.lineTo(0, chestY + 4);
    c.lineTo(11, chestY - 6);
    c.stroke();
    c.fillStyle = p.GOLD_LIGHT;
    c.strokeStyle = outline;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(0, chestY - 5);
    c.lineTo(4.2, chestY);
    c.lineTo(0, chestY + 5);
    c.lineTo(-4.2, chestY);
    c.closePath();
    c.fill();
    c.stroke();

    // 神圣白金腰带与飘逸白绸战裙
    c.fillStyle = p.DIVINE_GOLD;
    c.beginPath();
    c.roundRect(-13, chestY + 15, 26, 6.2, 2.5);
    c.fill();
    c.stroke();
    c.fillStyle = p.DIVINE_WHITE;
    c.beginPath();
    c.moveTo(-7.5, chestY + 21);
    c.lineTo(7.5, chestY + 21);
    c.lineTo(5.5 - walk * 3, chestY + 34);
    c.lineTo(0 - walk * 3, chestY + 37);
    c.lineTo(-5.5 - walk * 3, chestY + 34);
    c.closePath();
    c.fill();
    c.stroke();

    // 左右金色神圣肩甲
    drawCelEllipse(c, -16, chestY - 9, 7.6, 5.4, -0.35, p.DIVINE_GOLD, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, lw, false);
    drawCelEllipse(c, 16, chestY - 9, 7.6, 5.4, 0.35, p.DIVINE_GOLD, p.GOLD_SHADOW, p.GOLD_LIGHT, outline, lw, false);

    // 6. 前战神手臂 + 金色神甲护腕
    var fArmY = -36 - Math.sin(anim.idleTime * 4) * 2;
    drawRoundedLimb(c, 16, -53, 24, fArmY, 10.0, p.FUR_LIGHT, outline, lw);
    drawRoundedLimb(c, 21, -43, 24, fArmY + 6, 9.6, p.DIVINE_GOLD, outline, lw);
    drawCelEllipse(c, 24, fArmY + 8, 5.4, 5.0, 0, p.FUR_LIGHT, p.FUR_MAIN, null, outline, lw, false);

    // 7. 圣尊猫头 + 发光金色神眼
    var headX = 0.5;
    var headY = -67;
    drawCatEars(c, headX, headY, 15.0, 12.4, p.FUR_LIGHT, p.FUR_MAIN, p.EAR_INNER, outline, lw, false);
    drawCelEllipse(c, headX, headY, 15.2, 12.4, 0, p.FUR_LIGHT, p.FUR_MAIN, p.CREAM_MAIN, outline, lw, false);
    drawForeheadStripes(c, headX, headY, 15.2, 12.4, p.STRIPE);

    c.fillStyle = p.CREAM_MAIN;
    c.beginPath();
    c.ellipse(headX + 2.0, headY + 4.2, 7.4, 4.4, 0, 0, TWO_PI);
    c.fill();

    // 发光金色神眼
    var eyeY = headY + 0.2;
    c.fillStyle = outline;
    c.beginPath();
    c.ellipse(headX - 4.0, eyeY, 3.6, 2.9, -0.12, 0, TWO_PI);
    c.ellipse(headX + 6.2, eyeY, 3.6, 2.9, 0.12, 0, TWO_PI);
    c.fill();
    c.fillStyle = p.EYE_GOLD;
    c.beginPath();
    c.ellipse(headX - 4.0, eyeY, 2.6, 2.0, -0.12, 0, TWO_PI);
    c.ellipse(headX + 6.2, eyeY, 2.6, 2.0, 0.12, 0, TWO_PI);
    c.fill();
    c.fillStyle = '#FFFFFF';
    c.beginPath();
    c.arc(headX - 4.4, eyeY - 0.5, 0.9, 0, TWO_PI);
    c.arc(headX + 5.8, eyeY - 0.5, 0.9, 0, TWO_PI);
    c.fill();

    c.fillStyle = p.NOSE;
    c.beginPath();
    c.arc(headX + 1.5, headY + 3.0, 1.6, 0, TWO_PI);
    c.fill();
    c.strokeStyle = outline;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(headX - 1.2, headY + 5.4);
    c.quadraticCurveTo(headX + 2.2, headY + 6.8, headX + 5.6, headY + 4.8);
    c.stroke();

    // 8. 脑后/头顶独立悬浮起伏的发光金环（lighter 叠光）
    var haloY = headY - 20.5 + haloBob;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = p.DIVINE_GLOW;
    c.lineWidth = 6.5;
    c.beginPath();
    c.ellipse(headX, haloY, 15.5, 4.4, 0, 0, TWO_PI);
    c.stroke();

    c.strokeStyle = p.GOLD_LIGHT;
    c.lineWidth = 2.6;
    c.beginPath();
    c.ellipse(headX, haloY, 15.5, 4.4, 0, 0, TWO_PI);
    c.stroke();
    c.restore();

    c.restore();
  }

  /**
   * 实时绘制 4 阶橘猫主角（锚点固定在脚底 (0, 0)，不修改 Hurtbox）
   */
  function drawHero(c, stageIdx, animState) {
    var cfg = getCfg();
    var p = cfg.HERO_PALETTE;
    var outline = cfg.OUTLINE_COLOR;
    var lw = stageIdx >= 2 ? cfg.OUTLINE_THICK_WIDTH : cfg.OUTLINE_WIDTH;

    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';

    if (stageIdx <= 0) {
      drawHeroStage1(c, p, animState, outline, lw);
    } else if (stageIdx === 1) {
      drawHeroStage2(c, p, animState, outline, lw);
    } else if (stageIdx === 2) {
      drawHeroStage3(c, p, animState, outline, lw);
    } else {
      drawHeroStage4(c, p, animState, outline, lw);
    }

    c.restore();
  }

  // ============================================================================
  // 二、3 类小怪单帧绘制函数（仅供初始化离屏烘焙 6 帧图集使用，运行期零矢量重绘）
  // ============================================================================

  function drawImpFrame(c, frameIdx, totalFrames, isFlash) {
    // 小怪 · 影魔小兽：暗紫圆身小恶魔、小弯角、亮黄俏皮眼与锯齿笑嘴、小蝠翼微振、高频蹦跳、尖刺小尾巴
    var cfg = getCfg();
    var m = cfg.MONSTER_PALETTE;
    var outline = isFlash ? cfg.HIT_FLASH_COLOR : cfg.OUTLINE_COLOR;
    var lw = 2.1;
    var phase = (frameIdx / totalFrames) * TWO_PI;
    var hop = Math.abs(Math.sin(phase));
    var swing = Math.sin(phase);
    var wingFlap = Math.sin(phase * 2) * 0.32;

    var fillBody = isFlash ? cfg.HIT_FLASH_COLOR : m.IMP_BODY;
    var fillShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.IMP_SHADOW;
    var fillLight = isFlash ? cfg.HIT_FLASH_COLOR : m.IMP_LIGHT;
    var fillWing = isFlash ? cfg.HIT_FLASH_COLOR : m.IMP_WING;
    var fillHorn = isFlash ? cfg.HIT_FLASH_COLOR : m.IMP_HORN;

    c.save();
    c.translate(0, -hop * 3.5);
    c.lineJoin = 'round';
    c.lineCap = 'round';

    // 1. 尖刺小恶魔尾巴甩动
    var tailTipX = -15 + Math.cos(phase) * 2.5;
    var tailTipY = -12 + Math.sin(phase) * 4.5;
    c.strokeStyle = outline;
    c.lineWidth = 4.6;
    c.beginPath();
    c.moveTo(-6, -8);
    c.quadraticCurveTo(-13, -6, tailTipX, tailTipY);
    c.stroke();
    c.strokeStyle = fillBody;
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-6, -8);
    c.quadraticCurveTo(-13, -6, tailTipX, tailTipY);
    c.stroke();
    // 尖刺尾尖
    c.fillStyle = fillHorn;
    c.strokeStyle = outline;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(tailTipX - 3.5, tailTipY - 2.5);
    c.lineTo(tailTipX + 1.5, tailTipY - 1.5);
    c.lineTo(tailTipX - 1.0, tailTipY + 3.0);
    c.closePath();
    c.fill();
    c.stroke();

    // 2. 小蝠翼微振（左右）
    var sides = [-1, 1];
    for (var i = 0; i < 2; i++) {
      var s = sides[i];
      c.save();
      c.translate(s * 6, -15);
      c.rotate(s * (-0.2 + wingFlap));
      c.fillStyle = fillWing;
      c.strokeStyle = outline;
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(s * 10.5, -6.5);
      c.quadraticCurveTo(s * 8, -1, s * 10, 2.5);
      c.quadraticCurveTo(s * 5, 1.5, 0, 4.5);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }

    // 3. 高频蹦跳小短腿
    drawRoundedLimb(c, -4, -7, -6 - swing * 4.5, -1.5 - Math.max(0, -swing) * 2.5, 4.4, fillShadow, outline, 1.8);
    drawRoundedLimb(c, 4, -7, 6 + swing * 4.5, -1.5 - Math.max(0, swing) * 2.5, 4.4, fillBody, outline, 1.8);

    // 4. 小巧暗紫圆身
    drawCelEllipse(c, 0, -14.5, 10.5, 9.8, 0, fillBody, fillShadow, fillLight, outline, lw, isFlash);

    // 5. 挥动小爪
    drawRoundedLimb(c, -7, -14, -12 + swing * 3, -10.5, 3.6, fillShadow, outline, 1.6);
    drawRoundedLimb(c, 7, -14, 12 - swing * 3, -10.5, 3.6, fillBody, outline, 1.6);

    // 6. 头顶一对小弯角
    for (var h = 0; h < 2; h++) {
      var hs = sides[h];
      c.fillStyle = fillHorn;
      c.strokeStyle = outline;
      c.lineWidth = 1.9;
      c.beginPath();
      c.moveTo(hs * 4.5, -22);
      c.quadraticCurveTo(hs * 9.5, -26, hs * 7.2, -31.5);
      c.quadraticCurveTo(hs * 4.2, -27, hs * 1.8, -23.5);
      c.closePath();
      c.fill();
      c.stroke();
    }

    if (!isFlash) {
      // 发光亮黄俏皮眼睛
      c.fillStyle = m.IMP_EYE;
      c.strokeStyle = outline;
      c.lineWidth = 1.2;
      c.beginPath();
      c.ellipse(-2.6, -15.5, 2.7, 2.1, 0.25, 0, TWO_PI);
      c.ellipse(4.8, -15.5, 2.7, 2.1, -0.25, 0, TWO_PI);
      c.fill();
      c.stroke();

      // 锯齿笑嘴
      c.fillStyle = m.IMP_MOUTH;
      c.beginPath();
      c.moveTo(-3.2, -10.6);
      c.quadraticCurveTo(1.6, -6.4, 6.6, -10.6);
      c.closePath();
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.moveTo(-1.2, -10.4);
      c.lineTo(-0.2, -8.6);
      c.lineTo(0.8, -10.4);
      c.moveTo(2.4, -10.4);
      c.lineTo(3.4, -8.6);
      c.lineTo(4.4, -10.4);
      c.fill();
    }

    c.restore();
  }

  function drawChargerFrame(c, frameIdx, totalFrames, isFlash, isCrouchWindup) {
    // 冲锋怪 · 狂暴红角魔：修长暗黑四足恶兽、发光猩红尖角、背脊红纹与暗红鬃毛、四足飞奔 + 低伏蓄力姿态
    var cfg = getCfg();
    var m = cfg.MONSTER_PALETTE;
    var outline = isFlash ? cfg.HIT_FLASH_COLOR : cfg.OUTLINE_COLOR;
    var lw = 2.2;
    var phase = (frameIdx / totalFrames) * TWO_PI;
    var gallop = isCrouchWindup ? 0 : Math.sin(phase);
    var gallopOpp = isCrouchWindup ? 0 : Math.cos(phase);

    var fillBody = isFlash ? cfg.HIT_FLASH_COLOR : m.HOUND_BODY;
    var fillShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.HOUND_SHADOW;
    var fillLight = isFlash ? cfg.HIT_FLASH_COLOR : m.HOUND_LIGHT;
    var fillMane = isFlash ? cfg.HIT_FLASH_COLOR : m.HOUND_MANE;
    var fillHorn = isFlash ? cfg.HIT_FLASH_COLOR : m.HOUND_HORN;

    var bodyY = isCrouchWindup ? -12.5 : (-16.5 - Math.abs(gallop) * 2.5);
    var bodyTilt = isCrouchWindup ? 0.14 : (gallop * 0.10);

    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';

    // 1. 甩动长鞭恶魔尾
    var tailWave = isCrouchWindup ? 2.5 : Math.sin(phase) * 5;
    c.strokeStyle = outline;
    c.lineWidth = 5.2;
    c.beginPath();
    c.moveTo(-15, bodyY + 1);
    c.quadraticCurveTo(-25, bodyY - 4 + tailWave, -30, bodyY - 10 + tailWave * 0.7);
    c.stroke();
    c.strokeStyle = fillBody;
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(-15, bodyY + 1);
    c.quadraticCurveTo(-25, bodyY - 4 + tailWave, -30, bodyY - 10 + tailWave * 0.7);
    c.stroke();
    // 暗红焰尾尖
    c.fillStyle = fillHorn;
    c.strokeStyle = outline;
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(-30, bodyY - 10 + tailWave * 0.7, 3.0, 0, TWO_PI);
    c.fill();
    c.stroke();

    // 2. 远侧前后腿（四足大幅交错飞奔 / 低伏蓄力）
    var backLeg1X = isCrouchWindup ? -17 : (-12 - gallop * 11);
    var backLeg1Y = isCrouchWindup ? -2.5 : (-2.5 - Math.max(0, -gallop) * 4.5);
    var frontLeg1X = isCrouchWindup ? 13 : (11 + gallop * 11);
    var frontLeg1Y = isCrouchWindup ? -2.5 : (-2.5 - Math.max(0, gallop) * 4.5);
    drawRoundedLimb(c, -11, bodyY + 4, backLeg1X, backLeg1Y, 5.2, fillShadow, outline, 1.8);
    drawRoundedLimb(c, 10, bodyY + 4, frontLeg1X, frontLeg1Y, 5.2, fillShadow, outline, 1.8);

    // 3. 修长兽躯干 + 暗红背脊鬃毛尖刺
    c.save();
    c.translate(0, bodyY);
    c.rotate(bodyTilt);

    // 背脊锯齿暗红鬃毛
    c.fillStyle = fillMane;
    c.strokeStyle = outline;
    c.lineWidth = 1.9;
    c.beginPath();
    c.moveTo(-14, -4);
    c.lineTo(-11, -12.5);
    c.lineTo(-5, -6.5);
    c.lineTo(-1, -14.5);
    c.lineTo(4, -7);
    c.lineTo(9, -13.5);
    c.lineTo(13, -5);
    c.closePath();
    c.fill();
    c.stroke();

    // 躯干本体
    drawCelEllipse(c, 0, 0, 17.5, 8.2, 0, fillBody, fillShadow, fillLight, outline, lw, isFlash);

    // 发光猩红魔纹
    if (!isFlash) {
      c.strokeStyle = m.HOUND_RUNE;
      c.lineWidth = isCrouchWindup ? 2.4 : 1.8;
      c.beginPath();
      c.moveTo(-10, -1);
      c.lineTo(-5, 2.2);
      c.lineTo(0, -1.5);
      c.lineTo(6, 2.0);
      c.stroke();
    }
    c.restore();

    // 4. 近侧前后腿
    var backLeg2X = isCrouchWindup ? -13 : (-10 + gallopOpp * 10);
    var backLeg2Y = isCrouchWindup ? -2.5 : (-2.5 - Math.max(0, gallopOpp) * 4.5);
    var frontLeg2X = isCrouchWindup ? 17 : (12 - gallopOpp * 10);
    var frontLeg2Y = isCrouchWindup ? -2.5 : (-2.5 - Math.max(0, -gallopOpp) * 4.5);
    drawRoundedLimb(c, -9, bodyY + 5, backLeg2X, backLeg2Y, 5.8, fillBody, outline, 1.9);
    drawRoundedLimb(c, 11, bodyY + 5, frontLeg2X, frontLeg2Y, 5.8, fillBody, outline, 1.9);

    // 5. 凶恶兽头 + 双发光猩红尖角
    var headX = isCrouchWindup ? 20 : 18.5;
    var headY = isCrouchWindup ? (bodyY + 3.5) : (bodyY - 4.5);
    drawCelEllipse(c, headX, headY, 9.2, 7.6, isCrouchWindup ? 0.18 : 0.05, fillBody, fillShadow, fillLight, outline, lw, isFlash);

    // 发光猩红尖角（前倾锐利）
    c.fillStyle = fillHorn;
    c.strokeStyle = outline;
    c.lineWidth = 2.0;
    c.beginPath();
    c.moveTo(headX - 3, headY - 5.5);
    c.quadraticCurveTo(headX + 3, headY - 16, headX + 10.5, headY - 14.5);
    c.quadraticCurveTo(headX + 4, headY - 9, headX + 2.5, headY - 4.5);
    c.closePath();
    c.fill();
    c.stroke();

    // 后侧小副角
    c.beginPath();
    c.moveTo(headX - 6.5, headY - 4);
    c.lineTo(headX - 2, headY - 13.5);
    c.lineTo(headX - 1.5, headY - 5);
    c.closePath();
    c.fill();
    c.stroke();

    if (!isFlash) {
      // 尖角亮白红高光
      c.strokeStyle = m.HOUND_HORN_TIP;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(headX + 1, headY - 10);
      c.lineTo(headX + 8.5, headY - 13.5);
      c.stroke();

      // 凶恶红眼（低伏蓄力时发亮白红光）
      c.fillStyle = isCrouchWindup ? m.HOUND_WINDUP_EYE : m.HOUND_EYE;
      c.beginPath();
      c.ellipse(headX + 3.8, headY - 1.2, isCrouchWindup ? 3.2 : 2.6, 1.8, -0.25, 0, TWO_PI);
      c.fill();

      // 獠牙巨口
      c.fillStyle = '#14080E';
      c.beginPath();
      c.moveTo(headX + 2, headY + 3.2);
      c.lineTo(headX + 9.2, headY + 2.2);
      c.lineTo(headX + 6.5, headY + 6.2);
      c.closePath();
      c.fill();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.moveTo(headX + 4.2, headY + 3.0);
      c.lineTo(headX + 5.0, headY + 5.0);
      c.lineTo(headX + 6.0, headY + 2.8);
      c.fill();
    }

    c.restore();
  }

  function drawTankFrame(c, frameIdx, totalFrames, isFlash) {
    // 坦克怪 · 重铠影魔：深灰岩石重甲魔像、带尖刺巨型肩甲、粗壮岩石双臂、头盔缝隙暗紫微光与橙眼、沉重践踏迈步
    var cfg = getCfg();
    var m = cfg.MONSTER_PALETTE;
    var outline = isFlash ? cfg.HIT_FLASH_COLOR : cfg.OUTLINE_COLOR;
    var lw = 2.4;
    var phase = (frameIdx / totalFrames) * TWO_PI;
    var sway = Math.sin(phase);
    var stomp = Math.abs(Math.sin(phase));

    var fillStone = isFlash ? cfg.HIT_FLASH_COLOR : m.GOLEM_STONE;
    var fillLight = isFlash ? cfg.HIT_FLASH_COLOR : m.GOLEM_LIGHT;
    var fillShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.GOLEM_SHADOW;
    var fillTrim = isFlash ? cfg.HIT_FLASH_COLOR : m.GOLEM_TRIM;
    var fillSpike = isFlash ? cfg.HIT_FLASH_COLOR : m.GOLEM_SPIKE;

    c.save();
    c.translate(sway * 1.8, -stomp * 2.2);
    c.rotate(sway * 0.055);
    c.lineJoin = 'round';
    c.lineCap = 'round';

    // 1. 粗壮重步双腿
    var lLegY = -4 - Math.max(0, -sway) * 4.2;
    var rLegY = -4 - Math.max(0, sway) * 4.2;
    drawRoundedLimb(c, -10, -18, -12, lLegY, 12.5, fillShadow, outline, lw);
    drawRoundedLimb(c, 10, -18, 12, rLegY, 12.5, fillStone, outline, lw);

    // 2. 粗壮岩石重甲双臂（随践踏沉重摆动）
    var lArmY = -12 + sway * 5.0;
    var rArmY = -12 - sway * 5.0;
    drawRoundedLimb(c, -21, -34, -25, lArmY, 12.5, fillShadow, outline, lw);
    drawRoundedLimb(c, 21, -34, 25, rArmY, 13.0, fillStone, outline, lw);
    // 岩石重拳
    drawCelEllipse(c, -25, lArmY + 3, 7.2, 6.2, 0, fillShadow, fillTrim, null, outline, lw, isFlash);
    drawCelEllipse(c, 25, rArmY + 3, 7.6, 6.4, 0, fillStone, fillShadow, fillLight, outline, lw, isFlash);

    // 3. 厚重魁梧石甲躯干
    c.fillStyle = fillStone;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-21, -42);
    c.lineTo(21, -42);
    c.lineTo(17, -15);
    c.lineTo(-17, -15);
    c.closePath();
    c.fill();

    if (!isFlash) {
      // 暗部阴影 + 岩石甲块缝隙
      c.fillStyle = fillShadow;
      c.beginPath();
      c.moveTo(-20, -41);
      c.lineTo(-4, -41);
      c.lineTo(-7, -16);
      c.lineTo(-16, -16);
      c.closePath();
      c.fill();

      // 胸甲斜裂纹与暗紫微光核
      c.strokeStyle = fillTrim;
      c.lineWidth = 2.0;
      c.beginPath();
      c.moveTo(-15, -30);
      c.lineTo(0, -24);
      c.lineTo(15, -30);
      c.stroke();

      c.fillStyle = m.GOLEM_GLOW;
      c.beginPath();
      c.moveTo(0, -34);
      c.lineTo(3.5, -29);
      c.lineTo(0, -24);
      c.lineTo(-3.5, -29);
      c.closePath();
      c.fill();
    }

    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-21, -42);
    c.lineTo(21, -42);
    c.lineTo(17, -15);
    c.lineTo(-17, -15);
    c.closePath();
    c.stroke();

    // 4. 带尖刺的巨型左右肩甲
    var sides = [-1, 1];
    for (var i = 0; i < 2; i++) {
      var s = sides[i];
      drawCelEllipse(c, s * 20, -39, 11.2, 9.4, s * 0.22, fillStone, fillShadow, fillLight, outline, lw, isFlash);
      // 肩甲尖刺
      c.fillStyle = fillSpike;
      c.strokeStyle = outline;
      c.lineWidth = 2.0;
      c.beginPath();
      c.moveTo(s * 17, -46);
      c.lineTo(s * 23, -55);
      c.lineTo(s * 26, -45);
      c.closePath();
      c.fill();
      c.stroke();
    }

    // 5. 厚重头盔 + 缝隙暗紫微光与凶狠橙眼
    c.fillStyle = fillStone;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-11, -40);
    c.lineTo(-9.5, -54);
    c.lineTo(0, -57);
    c.lineTo(9.5, -54);
    c.lineTo(11, -40);
    c.closePath();
    c.fill();
    c.stroke();

    if (!isFlash) {
      // 头盔面甲黑缝
      c.fillStyle = m.GOLEM_VISOR;
      c.beginPath();
      c.roundRect(-7.5, -49.5, 15, 5.2, 2.0);
      c.fill();

      // 暗紫缝隙微光 + 橙亮双眼
      c.fillStyle = m.GOLEM_GLOW;
      c.fillRect(-6, -47.5, 12, 1.8);
      c.fillStyle = m.GOLEM_EYE;
      c.beginPath();
      c.arc(-3.5, -46.8, 2.1, 0, TWO_PI);
      c.arc(4.0, -46.8, 2.1, 0, TWO_PI);
      c.fill();
    }

    c.restore();
  }

  // ---- 初始化离屏预烘焙 3 类小怪 6 帧动画图集（含受击闪白图集） ----
  function bakeOneAtlas(typeKey, frameCount, isFlash) {
    var cfg = getCfg();
    var atlasCfg = cfg.MONSTER_ATLAS;
    var pxScale = atlasCfg.PIXEL_SCALE || 2;
    var spec = atlasCfg.FRAME_SIZE[typeKey];
    var fw = spec.w;
    var fh = spec.h;
    var anchorY = spec.anchorY;

    var off = document.createElement('canvas');
    off.width = Math.ceil(fw * frameCount * pxScale);
    off.height = Math.ceil(fh * pxScale);
    var c = off.getContext('2d');
    c.scale(pxScale, pxScale);

    for (var f = 0; f < frameCount; f++) {
      c.save();
      c.translate(f * fw + fw * 0.5, fh * anchorY);
      if (typeKey === 'swarm') {
        drawImpFrame(c, f, 6, isFlash);
      } else if (typeKey === 'charger') {
        var isCrouch = f === 6;
        drawChargerFrame(c, isCrouch ? 0 : f, 6, isFlash, isCrouch);
      } else {
        drawTankFrame(c, f, 6, isFlash);
      }
      c.restore();
    }

    return {
      canvas: off,
      frameCount: frameCount,
      frameW: fw,
      frameH: fh,
      pixelW: Math.ceil(fw * pxScale),
      pixelH: Math.ceil(fh * pxScale),
      anchorY: anchorY,
      bytes: off.width * off.height * 4
    };
  }

  function initMonsterAtlases() {
    if (monsterAtlases) {
      return monsterAtlases;
    }
    var cfg = getCfg();
    var baseFrames = cfg.MONSTER_ATLAS.FRAMES || 6;

    monsterAtlases = {
      swarm: {
        normal: bakeOneAtlas('swarm', baseFrames, false),
        flash: bakeOneAtlas('swarm', baseFrames, true)
      },
      charger: {
        normal: bakeOneAtlas('charger', baseFrames + 1, false), // 6 帧狂奔 + 第 7 帧低伏蓄力
        flash: bakeOneAtlas('charger', baseFrames + 1, true)
      },
      tank: {
        normal: bakeOneAtlas('tank', baseFrames, false),
        flash: bakeOneAtlas('tank', baseFrames, true)
      }
    };

    var totalBytes = 0;
    var keys = ['swarm', 'charger', 'tank'];
    var details = {};
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var n = monsterAtlases[k].normal;
      var fl = monsterAtlases[k].flash;
      totalBytes += n.bytes + fl.bytes;
      details[k] = {
        frames: n.frameCount,
        logicalFrame: n.frameW + 'x' + n.frameH,
        pixelFrame: n.pixelW + 'x' + n.pixelH,
        stripPixels: n.canvas.width + 'x' + n.canvas.height,
        memoryKB: Math.round(((n.bytes + fl.bytes) / 1024) * 10) / 10
      };
    }

    atlasStats = {
      totalBytes: totalBytes,
      totalMB: Math.round((totalBytes / (1024 * 1024)) * 100) / 100,
      details: details
    };

    return monsterAtlases;
  }

  /**
   * 运行期单次 drawImage 切帧绘制小怪（严禁逐帧重绘矢量路径，保 300 怪 60 FPS）
   */
  function drawBakedMonster(c, typeKey, x, y, facingSign, animPhase, scaleW, scaleH, isHitFlash, isCrouchWindup) {
    if (!monsterAtlases) {
      initMonsterAtlases();
    }
    var group = monsterAtlases[typeKey];
    if (!group) {
      return;
    }
    var sheet = isHitFlash ? group.flash : group.normal;
    var frameIdx;
    if (typeKey === 'charger' && isCrouchWindup) {
      frameIdx = 6;
    } else {
      var raw = Math.floor(Math.abs(animPhase) * 1.45) % 6;
      frameIdx = raw < 0 ? 0 : raw;
    }

    var drawW = sheet.frameW * scaleW;
    var drawH = sheet.frameH * scaleH;
    var srcX = frameIdx * sheet.pixelW;

    c.save();
    c.translate(x, y);
    if (facingSign < 0) {
      c.scale(-1, 1);
    }
    c.drawImage(
      sheet.canvas,
      srcX, 0, sheet.pixelW, sheet.pixelH,
      -drawW * 0.5, -drawH * sheet.anchorY, drawW, drawH
    );
    c.restore();
  }

  // ============================================================================
  // 三、关底 BOSS · 暗影猫王实时分部件骨骼绘制（同屏仅 1 只，高对比防遮挡）
  // ============================================================================

  function drawBoss(c, e, sx, sy, state) {
    var cfg = getCfg();
    var m = cfg.MONSTER_PALETTE;
    var bossCfg = Game.CONFIG.BOSS;
    var chargeCfg = bossCfg.CHARGE;
    var aiState = Game.Combat ? Game.Combat.AI_STATE : { CHASE: 0, WINDUP: 1, DASH: 2 };

    var isPhase2 = e.bossPhase >= 2;
    var isWindup = e.aiState === aiState.WINDUP;
    var isDash = e.aiState === aiState.DASH;
    var isFlash = e.hitFlash > 0;
    var r = e.radius;
    var t = (state && state.elapsedTime) || 0;
    var walk = Math.sin(e.animPhase);
    var hop = Math.abs(walk);

    var drawX = sx;
    var drawY = sy - hop * bossCfg.BOB_AMP;
    var scaleX = 1 - (hop - 0.5) * 2 * bossCfg.SQUASH_AMP;
    var scaleY = 1 + (hop - 0.5) * 2 * bossCfg.SQUASH_AMP;

    if (isWindup) {
      drawX += Math.sin(e.telegraphProgress * chargeCfg.WINDUP_SHAKE_FREQ) * chargeCfg.WINDUP_SHAKE_AMP;
      drawY = sy + 2.5;
      scaleX = 1.12 + e.telegraphProgress * 0.08;
      scaleY = 0.88 - e.telegraphProgress * 0.06;
    } else if (isDash) {
      drawY = sy;
      scaleX = chargeCfg.DASH_STRETCH_X;
      scaleY = chargeCfg.DASH_SQUASH_Y;
    }

    var outline = isFlash ? cfg.HIT_FLASH_COLOR : cfg.OUTLINE_COLOR;
    var lw = 2.6;
    var furMain = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_FUR;
    var furLight = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_FUR_LIGHT;
    var furShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_FUR_SHADOW;
    var armorMain = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_ARMOR;
    var armorLight = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_ARMOR_LIGHT;
    var armorShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_ARMOR_SHADOW;
    var goldMain = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_GOLD;
    var goldLight = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_GOLD_LIGHT;
    var goldShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_GOLD_SHADOW;
    var capeMain = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_CAPE;
    var capeShadow = isFlash ? cfg.HIT_FLASH_COLOR : m.BOSS_CAPE_SHADOW;

    // 1. 脚下常驻高对比脉冲危险红环（确保满屏满级特效下 Boss 位置一眼锁定）
    var ringPulse = 1 + Math.sin(t * bossCfg.VISUAL.DANGER_RING_PULSE_FREQ) * 0.07;
    var ringR = r * bossCfg.VISUAL.DANGER_RING_RADIUS_MULT * ringPulse;
    c.save();
    c.translate(sx, sy + r * 0.62);
    c.fillStyle = bossCfg.VISUAL.DANGER_RING_FILL;
    c.beginPath();
    c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
    c.fill();

    c.strokeStyle = isPhase2 ? m.BOSS_RIM_P2 : m.BOSS_RIM_P1;
    c.lineWidth = isPhase2 ? 3.8 : 3.0;
    c.beginPath();
    c.ellipse(0, 0, ringR, ringR * 0.44, 0, 0, TWO_PI);
    c.stroke();

    c.strokeStyle = m.BOSS_RIM_GOLD;
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(0, 0, ringR * 0.82, ringR * 0.36, 0, 0, TWO_PI);
    c.stroke();
    c.restore();

    // 2. 周身暗紫红气焰（二阶段大幅加剧，使用 lighter 零 shadowBlur）
    c.save();
    c.globalCompositeOperation = 'lighter';
    var flameCount = isPhase2 ? 7 : 4;
    for (var fi = 0; fi < flameCount; fi++) {
      var fAng = t * (isPhase2 ? 2.6 : 1.5) + (TWO_PI * fi) / flameCount;
      var fx = drawX + Math.cos(fAng) * (r * 0.95);
      var fy = drawY - 10 + Math.sin(fAng) * (r * 0.55) - (t * 28 + fi * 17) % 18;
      var fSize = (isPhase2 ? 12 : 8) + Math.sin(t * 7 + fi) * 2.5;
      c.fillStyle = isPhase2 ? m.BOSS_AURA_P2 : m.BOSS_AURA_P1;
      c.beginPath();
      c.moveTo(fx, fy - fSize);
      c.lineTo(fx + fSize * 0.55, fy);
      c.lineTo(fx, fy + fSize * 0.7);
      c.lineTo(fx - fSize * 0.55, fy);
      c.closePath();
      c.fill();
    }
    c.restore();

    // 冲刺残影
    if (isDash) {
      c.save();
      c.fillStyle = bossCfg.VISUAL.DASH_TRAIL;
      c.beginPath();
      c.ellipse(drawX - e.chargeDirX * r * 0.9, drawY - e.chargeDirY * r * 0.9, r * 1.05, r * 0.78, 0, 0, TWO_PI);
      c.fill();
      c.restore();
    }

    // 3. 暗影猫王实时骨骼主体（脚底锚点在 drawY + r * 0.62）
    var footY = drawY + r * 0.62;
    var facing = e.facingSign < 0 ? -1 : 1;
    var capeWave1 = Math.sin(t * (isPhase2 ? 10 : 6.5)) * (isPhase2 ? 9 : 6);
    var capeWave2 = Math.cos(t * (isPhase2 ? 9 : 5.8)) * (isPhase2 ? 11 : 7);

    c.save();
    c.translate(drawX, footY);
    c.scale(facing * scaleX, scaleY);
    c.lineJoin = 'round';
    c.lineCap = 'round';

    // 3a. 常驻高对比亮红/金外轮廓光晕垫底（防满屏技能遮挡）
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = isPhase2 ? m.BOSS_RIM_P2 : m.BOSS_RIM_P1;
    c.lineWidth = 4.6;
    c.beginPath();
    c.ellipse(0, -48, 36, 46, 0, 0, TWO_PI);
    c.stroke();
    c.restore();

    // 3b. 破损暗红披风随动作狂舞
    c.fillStyle = capeMain;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-18, -68);
    c.quadraticCurveTo(-44, -46 + capeWave1, -46, -12 + capeWave2);
    c.lineTo(-34, -18 + capeWave1 * 0.7);
    c.lineTo(-26, -6 + capeWave2 * 0.6);
    c.lineTo(-10, -14 + capeWave1 * 0.5);
    c.lineTo(14, -8 + capeWave2 * 0.3);
    c.lineTo(24, -16);
    c.quadraticCurveTo(26, -44, 18, -68);
    c.closePath();
    c.fill();
    c.fillStyle = capeShadow;
    c.beginPath();
    c.moveTo(-16, -64);
    c.quadraticCurveTo(-36, -42 + capeWave1, -35, -14 + capeWave2);
    c.lineTo(-14, -12 + capeWave1 * 0.5);
    c.closePath();
    c.fill();
    c.stroke();

    // 3c. 暗影长尾狂甩
    drawCurvedTail(
      c, -14, -26,
      -34, -22 + capeWave1 * 0.6,
      -42, -36 + capeWave2 * 0.6,
      7.2, furMain, furShadow, outline, lw, isFlash
    );

    // 3d. 肌肉暗黑猫王双腿 + 利爪脚掌
    var lLegX = -12 - walk * 11;
    var rLegX = 12 + walk * 11;
    drawRoundedLimb(c, -11, -28, lLegX, -5 - Math.max(0, -walk) * 5, 13.5, furShadow, outline, lw);
    drawRoundedLimb(c, 11, -28, rLegX, -5 - Math.max(0, walk) * 5, 14.0, furMain, outline, lw);

    // 3e. 后臂 + 尖刺战甲护臂 + 利爪
    var bArmY = -42 + walk * 7;
    drawRoundedLimb(c, -22, -62, -32, bArmY, 13.0, furShadow, outline, lw);
    drawRoundedLimb(c, -28, -50, -33, bArmY + 8, 12.2, armorShadow, outline, lw);
    drawCelEllipse(c, -33, bArmY + 12, 7.2, 6.4, 0, furShadow, furShadow, null, outline, lw, isFlash);

    // 3f. 高大肌肉暗黑重甲躯干
    c.fillStyle = armorMain;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(-24, -68);
    c.quadraticCurveTo(0, -73, 24, -68);
    c.lineTo(17, -26);
    c.lineTo(-17, -26);
    c.closePath();
    c.fill();
    c.fillStyle = armorShadow;
    c.beginPath();
    c.moveTo(-23, -67);
    c.lineTo(-4, -67);
    c.lineTo(-7, -27);
    c.lineTo(-16, -27);
    c.closePath();
    c.fill();
    c.stroke();

    // 胸甲暗金 V 纹 + 猩红魔核
    if (!isFlash) {
      c.strokeStyle = goldMain;
      c.lineWidth = 3.0;
      c.beginPath();
      c.moveTo(-16, -60);
      c.lineTo(0, -47);
      c.lineTo(16, -60);
      c.stroke();
      c.fillStyle = isPhase2 ? m.BOSS_EYE_P2 : m.BOSS_EYE_P1;
      c.beginPath();
      c.moveTo(0, -56);
      c.lineTo(5, -50);
      c.lineTo(0, -44);
      c.lineTo(-5, -50);
      c.closePath();
      c.fill();
    }

    // 暗金腰甲 + 破损红战裙
    c.fillStyle = goldShadow;
    c.beginPath();
    c.roundRect(-18, -32, 36, 7.5, 3);
    c.fill();
    c.stroke();
    c.fillStyle = capeMain;
    c.beginPath();
    c.moveTo(-11, -24.5);
    c.lineTo(11, -24.5);
    c.lineTo(8, -10);
    c.lineTo(0, -14);
    c.lineTo(-9, -9);
    c.closePath();
    c.fill();
    c.stroke();

    // 带尖刺的巨型左右肩甲
    var sides = [-1, 1];
    for (var si = 0; si < 2; si++) {
      var s = sides[si];
      drawCelEllipse(c, s * 23, -65, 13.5, 9.6, s * 0.25, armorMain, armorShadow, armorLight, outline, lw, isFlash);
      c.fillStyle = goldMain;
      c.strokeStyle = outline;
      c.lineWidth = 2.0;
      c.beginPath();
      c.moveTo(s * 20, -73);
      c.lineTo(s * 27, -84);
      c.lineTo(s * 30, -71);
      c.closePath();
      c.fill();
      c.stroke();
    }

    // 3g. 前臂 + 尖刺战甲护臂 + 张开利爪
    var fArmY = -42 - walk * 7;
    drawRoundedLimb(c, 22, -62, 33, fArmY, 13.5, furMain, outline, lw);
    drawRoundedLimb(c, 29, -50, 34, fArmY + 8, 12.8, armorLight, outline, lw);
    drawCelEllipse(c, 34, fArmY + 12, 7.6, 6.6, 0, furMain, furShadow, furLight, outline, lw, isFlash);
    // 利爪尖刺
    if (!isFlash) {
      c.fillStyle = goldLight;
      c.strokeStyle = outline;
      c.lineWidth = 1.5;
      for (var cl = -1; cl <= 1; cl++) {
        c.beginPath();
        c.moveTo(35 + cl * 3, fArmY + 16);
        c.lineTo(38 + cl * 4, fArmY + 23);
        c.lineTo(32 + cl * 3, fArmY + 18);
        c.closePath();
        c.fill();
        c.stroke();
      }
    }

    // 3h. 暗影猫王头颅 + 暗金尖角王冠 + 燃烧橙金凶恶双眼 + 咆哮锯齿嘴
    var headX = 1;
    var headY = -83;
    drawCatEars(c, headX, headY, 19.5, 16.0, furMain, furShadow, capeMain, outline, lw, isFlash);
    drawCelEllipse(c, headX, headY, 19.8, 16.0, 0, furMain, furShadow, furLight, outline, lw, isFlash);

    // 暗金尖角王冠（带弯曲恶魔双角）
    c.fillStyle = goldMain;
    c.strokeStyle = outline;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(headX - 11, headY - 14);
    c.lineTo(headX - 13, headY - 24);
    c.lineTo(headX - 5, headY - 19);
    c.lineTo(headX, headY - 28);
    c.lineTo(headX + 5, headY - 19);
    c.lineTo(headX + 13, headY - 24);
    c.lineTo(headX + 11, headY - 14);
    c.closePath();
    c.fill();
    c.stroke();

    // 弯曲燃烧魔角（左右）
    for (var ch = 0; ch < 2; ch++) {
      var hs = sides[ch];
      c.fillStyle = isFlash ? cfg.HIT_FLASH_COLOR : (isPhase2 ? m.BOSS_EYE_P2 : m.BOSS_GOLD);
      c.beginPath();
      c.moveTo(headX + hs * 10, headY - 13);
      c.quadraticCurveTo(headX + hs * 22, headY - 24, headX + hs * 16, headY - 37);
      c.quadraticCurveTo(headX + hs * 14, headY - 24, headX + hs * 6, headY - 16);
      c.closePath();
      c.fill();
      c.stroke();
    }

    if (!isFlash) {
      // 燃烧橙金/猩红凶恶双眼
      var eyeCol = isPhase2 ? m.BOSS_EYE_P2 : m.BOSS_EYE_P1;
      c.fillStyle = eyeCol;
      c.strokeStyle = outline;
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(headX - 11, headY - 4.5);
      c.lineTo(headX - 2, headY - 1.0);
      c.lineTo(headX - 8.5, headY + 2.2);
      c.closePath();
      c.fill();
      c.stroke();

      c.beginPath();
      c.moveTo(headX + 12.5, headY - 4.5);
      c.lineTo(headX + 3.5, headY - 1.0);
      c.lineTo(headX + 10.0, headY + 2.2);
      c.closePath();
      c.fill();
      c.stroke();

      // 咆哮锯齿大嘴
      c.fillStyle = '#120612';
      c.beginPath();
      c.moveTo(headX - 8, headY + 6.2);
      c.quadraticCurveTo(headX + 1, headY + 3.8, headX + 10, headY + 6.2);
      c.quadraticCurveTo(headX + 1, headY + 14.2, headX - 8, headY + 6.2);
      c.closePath();
      c.fill();
      c.stroke();

      // 锋利白獠牙
      c.fillStyle = '#FFF3CC';
      c.beginPath();
      c.moveTo(headX - 5.5, headY + 6.0);
      c.lineTo(headX - 3.8, headY + 10.2);
      c.lineTo(headX - 2.0, headY + 5.8);
      c.moveTo(headX + 3.2, headY + 5.8);
      c.lineTo(headX + 5.0, headY + 10.2);
      c.lineTo(headX + 6.8, headY + 6.0);
      c.fill();
    }

    c.restore();
  }

  Game.CharacterRig = {
    init: function () {
      initMonsterAtlases();
    },

    drawHero: drawHero,
    drawBakedMonster: drawBakedMonster,
    drawBoss: drawBoss,

    getAtlasStats: function () {
      if (!atlasStats) {
        initMonsterAtlases();
      }
      return atlasStats;
    }
  };
})(window.Game = window.Game || {});
