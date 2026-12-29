(function (Game) {
  'use strict';

  /**
   * 操控系统模块：
   * - 摇杆仅在直接点击/触摸 Canvas 空白区域并拖拽时激活并显示图形，绝不响应 HUD 区域点击
   * - 支持 WASD 与方向键移动，键盘移动时绝不显示虚拟摇杆图形
   * - 支持 Space 释放大招、Esc/P 暂停、数字键 1/2/3 在升级弹窗快捷选卡
   * - 统一输出预分配的归一化移动方向向量，避免每帧对象分配
   */
  var canvas = null;
  var activeTouchId = null;
  var lastTouchEndMs = 0;
  var mouseActive = false;
  var pointerX = 0;
  var pointerY = 0;
  var paused = false;

  var ultimateCallback = null;
  var pauseCallback = null;
  var choiceKeyCallback = null;

  var keys = {
    KeyW: false,
    ArrowUp: false,
    KeyS: false,
    ArrowDown: false,
    KeyA: false,
    ArrowLeft: false,
    KeyD: false,
    ArrowRight: false
  };

  var dir = { x: 0, y: 0 };
  var moving = false;

  // 虚拟摇杆状态（仅触摸或鼠标拖拽画布时 active=true 且 alpha>0）
  var joystick = {
    active: false,
    alpha: 0,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    ratio: 0
  };

  var mappedPos = { x: 0, y: 0 };

  function mapClientToLogical(clientX, clientY, out) {
    var cfg = Game.CONFIG.CANVAS;
    var rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      out.x = 0;
      out.y = 0;
      return out;
    }
    out.x = ((clientX - rect.left) / rect.width) * cfg.DESIGN_WIDTH;
    out.y = ((clientY - rect.top) / rect.height) * cfg.DESIGN_HEIGHT;
    return out;
  }

  function resolveKeyCode(e) {
    if (e.code && Object.prototype.hasOwnProperty.call(keys, e.code)) {
      return e.code;
    }
    var key = e.key;
    if (key === 'w' || key === 'W') return 'KeyW';
    if (key === 's' || key === 'S') return 'KeyS';
    if (key === 'a' || key === 'A') return 'KeyA';
    if (key === 'd' || key === 'D') return 'KeyD';
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      return key;
    }
    return null;
  }

  function recomputeDirection() {
    var joyCfg = Game.CONFIG.JOYSTICK;

    if (joystick.active) {
      var dx = pointerX - joystick.originX;
      var dy = pointerY - joystick.originY;
      var dist = Math.hypot(dx, dy);

      if (dist > 0) {
        var maxDist = joyCfg.MAX_DISTANCE;
        var nx = dx / dist;
        var ny = dy / dist;

        // v2.6.1 真机浮动摇杆跟手：手指拖出最大半径后，圆心平滑跟随大拇指，反方向急转弯零迟滞
        if (dist > maxDist) {
          var cfgCanvas = Game.CONFIG.CANVAS;
          var pad = 24;
          var nextOx = pointerX - nx * maxDist;
          var nextOy = pointerY - ny * maxDist;
          if (nextOx < pad) nextOx = pad;
          if (nextOx > cfgCanvas.DESIGN_WIDTH - pad) nextOx = cfgCanvas.DESIGN_WIDTH - pad;
          if (nextOy < pad) nextOy = pad;
          if (nextOy > cfgCanvas.DESIGN_HEIGHT - pad) nextOy = cfgCanvas.DESIGN_HEIGHT - pad;
          joystick.originX = nextOx;
          joystick.originY = nextOy;
          dx = pointerX - joystick.originX;
          dy = pointerY - joystick.originY;
          dist = Math.hypot(dx, dy);
          if (dist > 0) {
            nx = dx / dist;
            ny = dy / dist;
          }
        }
        var clampedDist = dist > maxDist ? maxDist : dist;

        joystick.knobX = joystick.originX + nx * clampedDist;
        joystick.knobY = joystick.originY + ny * clampedDist;
        joystick.ratio = clampedDist / maxDist;

        if (dist >= joyCfg.DEADZONE) {
          dir.x = nx;
          dir.y = ny;
          moving = true;
          return;
        }
      } else {
        joystick.knobX = joystick.originX;
        joystick.knobY = joystick.originY;
        joystick.ratio = 0;
      }
    }

    // 键盘移动：绝不激活或显示虚拟摇杆图形
    var kx = ((keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0);
    var ky = ((keys.KeyS || keys.ArrowDown) ? 1 : 0) - ((keys.KeyW || keys.ArrowUp) ? 1 : 0);

    if (kx !== 0 || ky !== 0) {
      var invLen = 1 / Math.hypot(kx, ky);
      dir.x = kx * invLen;
      dir.y = ky * invLen;
      moving = true;
      if (!joystick.active) {
        joystick.alpha = 0;
      }
    } else {
      dir.x = 0;
      dir.y = 0;
      moving = false;
    }
  }

  function startJoystick(clientX, clientY) {
    mapClientToLogical(clientX, clientY, mappedPos);
    joystick.active = true;
    joystick.alpha = 1;
    joystick.originX = mappedPos.x;
    joystick.originY = mappedPos.y;
    joystick.knobX = mappedPos.x;
    joystick.knobY = mappedPos.y;
    joystick.ratio = 0;
    pointerX = mappedPos.x;
    pointerY = mappedPos.y;
    recomputeDirection();
  }

  function moveJoystick(clientX, clientY) {
    mapClientToLogical(clientX, clientY, mappedPos);
    pointerX = mappedPos.x;
    pointerY = mappedPos.y;
    recomputeDirection();
  }

  function endJoystick() {
    joystick.active = false;
    joystick.ratio = 0;
    recomputeDirection();
  }

  function resetAllInputs() {
    activeTouchId = null;
    mouseActive = false;
    joystick.active = false;
    joystick.alpha = 0;
    joystick.ratio = 0;

    keys.KeyW = false;
    keys.ArrowUp = false;
    keys.KeyS = false;
    keys.ArrowDown = false;
    keys.KeyA = false;
    keys.ArrowLeft = false;
    keys.KeyD = false;
    keys.ArrowRight = false;

    dir.x = 0;
    dir.y = 0;
    moving = false;
  }

  // ---- 事件回调 ----

  function onTouchStart(e) {
    // 摇杆仅在未暂停且直接触摸 Canvas 空白区域时激活
    if (paused || e.target !== canvas) {
      return;
    }
    if (e.cancelable) {
      e.preventDefault();
    }
    if (mouseActive || activeTouchId !== null) {
      return;
    }
    if (e.changedTouches && e.changedTouches.length > 0) {
      var touch = e.changedTouches[0];
      activeTouchId = touch.identifier;
      startJoystick(touch.clientX, touch.clientY);
    }
  }

  function onTouchMove(e) {
    if (activeTouchId === null) {
      return;
    }
    var touches = e.changedTouches;
    for (var i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        if (e.cancelable) {
          e.preventDefault();
        }
        moveJoystick(touches[i].clientX, touches[i].clientY);
        return;
      }
    }
  }

  function onTouchEnd(e) {
    if (activeTouchId === null) {
      return;
    }
    var touches = e.changedTouches;
    for (var i = 0; i < touches.length; i++) {
      if (touches[i].identifier === activeTouchId) {
        activeTouchId = null;
        lastTouchEndMs = Date.now();
        endJoystick();
        return;
      }
    }
  }

  function onMouseDown(e) {
    // 摇杆仅在未暂停且直接左键点击 Canvas 空白区域时激活；忽略触屏后 500ms 内的合成鼠标事件防闪跳
    if (paused || e.target !== canvas || e.button !== 0 || activeTouchId !== null) {
      return;
    }
    if (lastTouchEndMs > 0 && Date.now() - lastTouchEndMs < 500) {
      return;
    }
    e.preventDefault();
    if (canvas && canvas.focus) {
      canvas.focus({ preventScroll: true });
    }
    mouseActive = true;
    startJoystick(e.clientX, e.clientY);
  }

  function onMouseMove(e) {
    if (!mouseActive) {
      return;
    }
    moveJoystick(e.clientX, e.clientY);
  }

  function onMouseUp(e) {
    if (!mouseActive || e.button !== 0) {
      return;
    }
    mouseActive = false;
    endJoystick();
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  function onKeyDown(e) {
    // 升级弹窗快捷选卡（数字键 1 / 2 / 3）
    if (paused && !e.repeat && choiceKeyCallback) {
      if (e.key === '1' || e.code === 'Digit1') {
        e.preventDefault();
        choiceKeyCallback(0);
        return;
      }
      if (e.key === '2' || e.code === 'Digit2') {
        e.preventDefault();
        choiceKeyCallback(1);
        return;
      }
      if (e.key === '3' || e.code === 'Digit3') {
        e.preventDefault();
        choiceKeyCallback(2);
        return;
      }
    }

    // Esc 或 P 键切换手动暂停
    if ((e.code === 'Escape' || e.code === 'KeyP' || e.key === 'Escape') && !e.repeat) {
      if (pauseCallback) {
        e.preventDefault();
        pauseCallback();
        return;
      }
    }

    if (paused) {
      return;
    }

    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat && ultimateCallback) {
        ultimateCallback();
      }
      return;
    }

    var code = resolveKeyCode(e);
    if (!code) {
      return;
    }
    if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      e.preventDefault();
    }
    if (!keys[code]) {
      keys[code] = true;
      recomputeDirection();
    }
  }

  function onKeyUp(e) {
    var code = resolveKeyCode(e);
    if (!code) {
      return;
    }
    if (keys[code]) {
      keys[code] = false;
      recomputeDirection();
    }
  }

  function onWindowBlur() {
    resetAllInputs();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      resetAllInputs();
    }
  }

  Game.Input = {
    init: function (targetCanvas) {
      canvas = targetCanvas;

      canvas.addEventListener('touchstart', onTouchStart, { passive: false });
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd, { passive: true });
      window.addEventListener('touchcancel', onTouchEnd, { passive: true });

      canvas.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
      canvas.addEventListener('contextmenu', onContextMenu);

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onWindowBlur);
      document.addEventListener('visibilitychange', onVisibilityChange);
    },

    update: function (dt) {
      var fadeDuration = Game.CONFIG.JOYSTICK.FADE_OUT_DURATION;
      if (joystick.active) {
        joystick.alpha = 1;
      } else if (joystick.alpha > 0) {
        var step = fadeDuration > 0 ? dt / fadeDuration : 1;
        joystick.alpha -= step;
        if (joystick.alpha < 0) {
          joystick.alpha = 0;
        }
        var returnRate = Math.min(1, step * 2);
        joystick.knobX += (joystick.originX - joystick.knobX) * returnRate;
        joystick.knobY += (joystick.originY - joystick.knobY) * returnRate;
      }
    },

    setPaused: function (isPaused) {
      paused = !!isPaused;
      if (paused) {
        resetAllInputs();
      }
    },

    getDirection: function () {
      return dir;
    },

    isMoving: function () {
      return moving;
    },

    getJoystickState: function () {
      return joystick;
    },

    setUltimateHandler: function (fn) {
      ultimateCallback = typeof fn === 'function' ? fn : null;
    },

    setPauseHandler: function (fn) {
      pauseCallback = typeof fn === 'function' ? fn : null;
    },

    setChoiceKeyHandler: function (fn) {
      choiceKeyCallback = typeof fn === 'function' ? fn : null;
    },

    reset: resetAllInputs
  };
})(window.Game = window.Game || {});
