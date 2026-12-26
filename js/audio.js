(function (Game) {
  'use strict';

  /**
   * WebAudio 纯代码程序化音效合成模块（Step 6）：
   * - 零外部音频文件，纯振荡器 + 预生成复用噪声缓冲合成
   * - 4 类核心音效：击杀短促打击音、拾取经验豆递增音高音、升级和弦提示音、大招低频冲击波（附回血轻铃）
   * - 内置同类音效并发节流（CONFIG.AUDIO.THROTTLE_MS，默认 50ms）与最大并发声部上限，防止瞬间炸死几十只怪爆音卡顿
   * - 首次用户点击/触摸/按键自动解锁 AudioContext，并提供右上角静音开关
   */
  var audioCtx = null;
  var masterGain = null;
  var noiseBuffer = null;
  var muted = false;
  var unlocked = false;

  var activeVoices = 0;
  var lastPlayTimes = {
    kill: 0,
    exp: 0,
    potion: 0,
    chest: 0,
    levelup: 0,
    ultimate: 0
  };

  var expComboCount = 0;
  var lastExpPickupMs = 0;

  function nowMs() {
    if (typeof performance !== 'undefined' && performance.now) {
      return performance.now();
    }
    return Date.now();
  }

  function ensureContext() {
    if (audioCtx) {
      return audioCtx;
    }
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    try {
      audioCtx = new Ctor();
      masterGain = audioCtx.createGain();
      var cfg = Game.CONFIG.AUDIO;
      masterGain.gain.value = muted ? 0 : cfg.MASTER_GAIN;
      masterGain.connect(audioCtx.destination);
      buildReusableNoiseBuffer();
    } catch (err) {
      audioCtx = null;
      masterGain = null;
      return null;
    }
    return audioCtx;
  }

  function buildReusableNoiseBuffer() {
    if (!audioCtx || noiseBuffer) {
      return;
    }
    var length = Math.floor(audioCtx.sampleRate * 0.6);
    var buf = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
  }

  function unlockContext() {
    var ctx = ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var res = ctx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(function () {});
        }
      } catch (err) {
        // 忽略受限环境下的解锁异常
      }
    }
    if (ctx.state === 'running') {
      unlocked = true;
    }
  }

  function canTrigger(channel, throttleMs) {
    if (muted) {
      return false;
    }
    var ctx = ensureContext();
    if (!ctx || !masterGain) {
      return false;
    }
    if (ctx.state === 'suspended') {
      unlockContext();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    var cfg = Game.CONFIG.AUDIO;
    var t = nowMs();
    var minGap = throttleMs !== undefined ? throttleMs : cfg.THROTTLE_MS;
    if (t - (lastPlayTimes[channel] || 0) < minGap) {
      return false;
    }
    if (activeVoices >= cfg.MAX_CONCURRENT_VOICES) {
      return false;
    }

    lastPlayTimes[channel] = t;
    return true;
  }

  function trackVoice(node) {
    activeVoices += 1;
    node.onended = function () {
      activeVoices -= 1;
      if (activeVoices < 0) {
        activeVoices = 0;
      }
    };
  }

  function playKill() {
    var kCfg = Game.CONFIG.AUDIO.KILL;
    if (!canTrigger('kill', kCfg.throttleMs)) {
      return false;
    }
    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var dur = kCfg.duration;

    // 低中频短促打击体
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(kCfg.startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(kCfg.endFreq, t0 + dur);

    gain.gain.setValueAtTime(kCfg.gain, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

    osc.connect(gain);
    gain.connect(masterGain);
    trackVoice(osc);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);

    // 高频脆点缀，增强割草打击感
    var clickOsc = ctx.createOscillator();
    var clickGain = ctx.createGain();
    clickOsc.type = 'sine';
    clickOsc.frequency.setValueAtTime(kCfg.clickFreq, t0);
    clickOsc.frequency.exponentialRampToValueAtTime(kCfg.clickFreq * 0.45, t0 + dur * 0.55);

    clickGain.gain.setValueAtTime(kCfg.clickGain, t0);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur * 0.55);

    clickOsc.connect(clickGain);
    clickGain.connect(masterGain);
    trackVoice(clickOsc);
    clickOsc.start(t0);
    clickOsc.stop(t0 + dur * 0.6);
    return true;
  }

  function playExpPickup() {
    var eCfg = Game.CONFIG.AUDIO.EXP;
    if (!canTrigger('exp', eCfg.throttleMs)) {
      return false;
    }

    var tNow = nowMs();
    if (tNow - lastExpPickupMs <= eCfg.comboResetMs) {
      if (expComboCount < eCfg.maxComboSteps) {
        expComboCount += 1;
      }
    } else {
      expComboCount = 0;
    }
    lastExpPickupMs = tNow;

    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var dur = eCfg.duration;
    var semitones = expComboCount * eCfg.pitchStepSemitones;
    var freq = eCfg.baseFreq * Math.pow(2, semitones / 12);

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t0 + dur * 0.55);

    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(eCfg.gain, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

    osc.connect(gain);
    gain.connect(masterGain);
    trackVoice(osc);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
    return true;
  }

  function playHealPickup() {
    var pCfg = Game.CONFIG.AUDIO.POTION;
    if (!canTrigger('potion', pCfg.throttleMs)) {
      return false;
    }

    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var dur = pCfg.duration;
    var freqs = [pCfg.freq1, pCfg.freq2];

    for (var i = 0; i < freqs.length; i++) {
      var start = t0 + i * 0.055;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(pCfg.gain, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

      osc.connect(gain);
      gain.connect(masterGain);
      trackVoice(osc);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    }
    return true;
  }

  function playChestPickup() {
    var cCfg = Game.CONFIG.AUDIO.CHEST;
    if (!cCfg || !canTrigger('chest', cCfg.throttleMs)) {
      return false;
    }

    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var notes = cCfg.notes;
    var step = cCfg.stepDelay;
    var nDur = cCfg.noteDuration;

    for (var i = 0; i < notes.length; i++) {
      var start = t0 + i * step;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = i >= notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(notes[i], start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(cCfg.gain, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + nDur);

      osc.connect(gain);
      gain.connect(masterGain);
      trackVoice(osc);
      osc.start(start);
      osc.stop(start + nDur + 0.02);
    }
    return true;
  }

  function playLevelUp() {
    var lCfg = Game.CONFIG.AUDIO.LEVEL_UP;
    if (!canTrigger('levelup', lCfg.throttleMs)) {
      return false;
    }

    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var notes = lCfg.notes;
    var step = lCfg.stepDelay;
    var nDur = lCfg.noteDuration;

    for (var i = 0; i < notes.length; i++) {
      var start = t0 + i * step;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(notes[i], start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(lCfg.gain, start + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.001, start + nDur);

      osc.connect(gain);
      gain.connect(masterGain);
      trackVoice(osc);
      osc.start(start);
      osc.stop(start + nDur + 0.02);
    }
    return true;
  }

  function playUltimate() {
    var uCfg = Game.CONFIG.AUDIO.ULTIMATE;
    if (!canTrigger('ultimate', uCfg.throttleMs)) {
      return false;
    }

    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    // 1. 低频冲击波下潜（Sub-bass sweep）
    var subOsc = ctx.createOscillator();
    var subFilter = ctx.createBiquadFilter();
    var subGain = ctx.createGain();
    subOsc.type = 'sawtooth';
    subOsc.frequency.setValueAtTime(uCfg.subStartFreq, t0);
    subOsc.frequency.exponentialRampToValueAtTime(uCfg.subEndFreq, t0 + uCfg.duration);

    subFilter.type = 'lowpass';
    subFilter.frequency.setValueAtTime(280, t0);
    subFilter.frequency.exponentialRampToValueAtTime(65, t0 + uCfg.duration);
    subFilter.Q.value = 3.2;

    subGain.gain.setValueAtTime(0.001, t0);
    subGain.gain.linearRampToValueAtTime(uCfg.subGain, t0 + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.001, t0 + uCfg.duration);

    subOsc.connect(subFilter);
    subFilter.connect(subGain);
    subGain.connect(masterGain);
    trackVoice(subOsc);
    subOsc.start(t0);
    subOsc.stop(t0 + uCfg.duration + 0.02);

    // 2. 滤波白噪气浪冲击（复用启动时预生成的 noiseBuffer）
    if (noiseBuffer) {
      var noise = ctx.createBufferSource();
      var nFilter = ctx.createBiquadFilter();
      var nGain = ctx.createGain();
      noise.buffer = noiseBuffer;

      nFilter.type = 'bandpass';
      nFilter.frequency.setValueAtTime(uCfg.noiseFilterStart, t0);
      nFilter.frequency.exponentialRampToValueAtTime(uCfg.noiseFilterEnd, t0 + uCfg.noiseDuration);
      nFilter.Q.value = 1.4;

      nGain.gain.setValueAtTime(0.001, t0);
      nGain.gain.linearRampToValueAtTime(uCfg.noiseGain, t0 + 0.015);
      nGain.gain.exponentialRampToValueAtTime(0.001, t0 + uCfg.noiseDuration);

      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(masterGain);
      trackVoice(noise);
      noise.start(t0);
      noise.stop(t0 + uCfg.noiseDuration + 0.02);
    }
    return true;
  }

  // 2 秒扫射激光动态音调节点引用（随摇杆甩动角速度实时调制激光啸叫）
  var activeLaserShriekOsc = null;
  var activeLaserEndTime = 0;

  function playUltimateLaser() {
    var uCfg = Game.CONFIG.AUDIO.ULTIMATE;
    if (!canTrigger('ultimate', uCfg.throttleMs)) {
      return false;
    }

    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var chargeDur = uCfg.chargeDuration || 0.12;
    var beamDur = uCfg.beamDuration || 2.0;
    var totalDur = chargeDur + beamDur;
    activeLaserEndTime = t0 + totalDur;

    // 1. 0.12s 聚光星芒蓄力高频拉升音
    var chOsc = ctx.createOscillator();
    var chGain = ctx.createGain();
    chOsc.type = 'triangle';
    chOsc.frequency.setValueAtTime(uCfg.chargeStartFreq || 320, t0);
    chOsc.frequency.exponentialRampToValueAtTime(uCfg.chargeEndFreq || 1180, t0 + chargeDur);

    chGain.gain.setValueAtTime(0.001, t0);
    chGain.gain.linearRampToValueAtTime(uCfg.chargeGain || 0.24, t0 + chargeDur * 0.85);
    chGain.gain.exponentialRampToValueAtTime(0.001, t0 + chargeDur + 0.04);

    chOsc.connect(chGain);
    chGain.connect(masterGain);
    trackVoice(chOsc);
    chOsc.start(t0);
    chOsc.stop(t0 + chargeDur + 0.05);

    // 2. 2.0s 低频能量轰鸣（锯齿波低通震鸣）
    var tBeam = t0 + chargeDur;
    var roarOsc = ctx.createOscillator();
    var roarFilter = ctx.createBiquadFilter();
    var roarGain = ctx.createGain();
    roarOsc.type = 'sawtooth';
    roarOsc.frequency.setValueAtTime((uCfg.roarFreq || 78) * 1.35, tBeam);
    roarOsc.frequency.exponentialRampToValueAtTime(uCfg.roarFreq || 78, tBeam + 0.18);
    roarOsc.frequency.setValueAtTime(uCfg.roarFreq || 78, tBeam + beamDur - 0.22);
    roarOsc.frequency.exponentialRampToValueAtTime(42, tBeam + beamDur);

    roarFilter.type = 'lowpass';
    roarFilter.frequency.setValueAtTime(420, tBeam);
    roarFilter.frequency.linearRampToValueAtTime(260, tBeam + beamDur);
    roarFilter.Q.value = 3.6;

    roarGain.gain.setValueAtTime(0.001, tBeam);
    roarGain.gain.linearRampToValueAtTime(uCfg.roarGain || 0.34, tBeam + 0.06);
    roarGain.gain.setValueAtTime((uCfg.roarGain || 0.34) * 0.88, tBeam + beamDur - 0.18);
    roarGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);

    roarOsc.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(masterGain);
    trackVoice(roarOsc);
    roarOsc.start(tBeam);
    roarOsc.stop(tBeam + beamDur + 0.02);

    // 3. 2.0s 高能激光扫射啸叫（随摇杆旋转速度实时抬高音调）
    var shriekOsc = ctx.createOscillator();
    var shriekFilter = ctx.createBiquadFilter();
    var shriekGain = ctx.createGain();
    shriekOsc.type = 'sawtooth';
    shriekOsc.frequency.setValueAtTime(uCfg.shriekBaseFreq || 540, tBeam);

    shriekFilter.type = 'bandpass';
    shriekFilter.frequency.setValueAtTime(1150, tBeam);
    shriekFilter.Q.value = 2.4;

    shriekGain.gain.setValueAtTime(0.001, tBeam);
    shriekGain.gain.linearRampToValueAtTime(uCfg.shriekGain || 0.15, tBeam + 0.07);
    shriekGain.gain.setValueAtTime((uCfg.shriekGain || 0.15) * 0.85, tBeam + beamDur - 0.20);
    shriekGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);

    shriekOsc.connect(shriekFilter);
    shriekFilter.connect(shriekGain);
    shriekGain.connect(masterGain);
    activeLaserShriekOsc = shriekOsc;
    trackVoice(shriekOsc);
    shriekOsc.onended = function () {
      if (activeLaserShriekOsc === shriekOsc) {
        activeLaserShriekOsc = null;
      }
      activeVoices -= 1;
      if (activeVoices < 0) activeVoices = 0;
    };
    shriekOsc.start(tBeam);
    shriekOsc.stop(tBeam + beamDur + 0.02);

    // 4. 持续气浪白噪喷流（循环复用 noiseBuffer）
    if (noiseBuffer) {
      var noise = ctx.createBufferSource();
      var nFilter = ctx.createBiquadFilter();
      var nGain = ctx.createGain();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      nFilter.type = 'bandpass';
      nFilter.frequency.setValueAtTime(uCfg.noiseFilterFreq || 1050, tBeam);
      nFilter.Q.value = 1.2;

      nGain.gain.setValueAtTime(0.001, tBeam);
      nGain.gain.linearRampToValueAtTime(uCfg.noiseGain || 0.22, tBeam + 0.06);
      nGain.gain.setValueAtTime((uCfg.noiseGain || 0.22) * 0.80, tBeam + beamDur - 0.20);
      nGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);

      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(masterGain);
      trackVoice(noise);
      noise.start(tBeam);
      noise.stop(tBeam + beamDur + 0.02);
    }

    return true;
  }

  function modulateUltimateLaser(absAngularVel) {
    if (!audioCtx || !activeLaserShriekOsc || audioCtx.currentTime >= activeLaserEndTime) {
      return;
    }
    var baseF = Game.CONFIG.AUDIO.ULTIMATE.shriekBaseFreq || 540;
    var boost = Math.min(340, absAngularVel * 46);
    try {
      activeLaserShriekOsc.frequency.setTargetAtTime(baseF + boost, audioCtx.currentTime, 0.03);
    } catch (err) {
      // 忽略已结束节点的调度异常
    }
  }

  function applyMasterMute() {
    if (!audioCtx || !masterGain) {
      return;
    }
    var target = muted ? 0 : Game.CONFIG.AUDIO.MASTER_GAIN;
    try {
      masterGain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.015);
    } catch (err) {
      masterGain.gain.value = target;
    }
  }

  function onFirstUserGesture() {
    unlockContext();
  }

  Game.Audio = {
    init: function () {
      muted = !!Game.CONFIG.AUDIO.DEFAULT_MUTED;
      activeVoices = 0;
      expComboCount = 0;
      lastExpPickupMs = 0;

      // 首次用户点击/触摸/按键自动解锁 AudioContext（兼容桌面与移动端策略）
      window.addEventListener('pointerdown', onFirstUserGesture, { passive: true });
      window.addEventListener('touchstart', onFirstUserGesture, { passive: true });
      window.addEventListener('mousedown', onFirstUserGesture, { passive: true });
      window.addEventListener('keydown', onFirstUserGesture, { passive: true });
    },

    unlock: unlockContext,

    setMuted: function (isMuted) {
      muted = !!isMuted;
      if (!muted) {
        unlockContext();
      }
      applyMasterMute();
      return muted;
    },

    toggleMuted: function () {
      return this.setMuted(!muted);
    },

    isMuted: function () {
      return muted;
    },

    isUnlocked: function () {
      return unlocked || (audioCtx !== null && audioCtx.state === 'running');
    },

    resetCombo: function () {
      expComboCount = 0;
      lastExpPickupMs = 0;
    },

    getExpComboCount: function () {
      return expComboCount;
    },

    playKill: playKill,
    playExpPickup: playExpPickup,
    playHealPickup: playHealPickup,
    playChestPickup: playChestPickup,
    playLevelUp: playLevelUp,
    playUltimate: playUltimate,
    playUltimateLaser: playUltimateLaser,
    modulateUltimateLaser: modulateUltimateLaser
  };
})(window.Game = window.Game || {});
