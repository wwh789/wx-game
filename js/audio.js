(function (Game) {
  'use strict';

  /**
   * WebAudio 纯代码程序化音效与国风五声 BGM 合成模块（v2.17）：
   * - 零外部音频文件（0 KB 包体增长，file:// 双击与移动端 WebView 100% 兼容）
   * - 7 套主动技能差异化音效：环绕飞剑、连锁闪电/天雷、冰霜新星、烈焰火球/陨石、斩月金轮、九霄追魂符、幽冥青莲阵
   * - 专属三段式「哈气清波」大招音效：双共振峰猫咪哈气嘶鸣蓄力 + 清波爆心冲击 + 2.0s 动态角速度激光扫射
   * - 国风五声程序化 BGM 调度器：大厅舒缓 / 战斗元气五声 / Boss 高燃变奏三态自动切换，弹窗柔降音、切后台零调度
   * - SFX 与 BGM 独立总线 + 动态压缩限幅器 + 分通道并发节流，高密度割草绝不爆音不卡顿
   */
  var audioCtx = null;
  var masterGain = null;
  var sfxGain = null;
  var bgmGain = null;
  var bgmLeadFilter = null;
  var bgmBassFilter = null;
  var compressorNode = null;
  var noiseBuffer = null;

  var muted = false;
  var bgmEnabled = true;
  var unlocked = false;
  var isPageHidden = false;

  var activeVoices = 0;
  var lastPlayTimes = {
    kill: 0,
    exp: 0,
    potion: 0,
    chest: 0,
    levelup: 0,
    victory: 0,
    defeat: 0,
    ultimate: 0,
    orbitSword: 0,
    chainLightning: 0,
    frostNova: 0,
    fireballCast: 0,
    fireballExplode: 0,
    fireballMeteor: 0,
    goldChakram: 0,
    starTalismanCast: 0,
    starTalismanHit: 0,
    jadeLotusCast: 0,
    jadeLotusBloom: 0
  };

  var playCounts = {
    kill: 0,
    exp: 0,
    potion: 0,
    chest: 0,
    levelup: 0,
    victory: 0,
    defeat: 0,
    ultimate: 0,
    ultimateLaser: 0,
    ultimateClearWave: 0,
    orbitSword: 0,
    chainLightning: 0,
    frostNova: 0,
    fireball: 0,
    goldChakram: 0,
    starTalisman: 0,
    jadeLotus: 0
  };

  var expComboCount = 0;
  var lastExpPickupMs = 0;

  // 2 秒扫射激光动态音调节点引用（随摇杆甩动角速度实时调制激光啸叫）
  var activeLaserShriekOsc = null;
  var activeLaserEndTime = 0;

  // BGM 调度器状态
  var bgmMode = 'none'; // 'none' | 'lobby' | 'battle' | 'boss'
  var bgmPaused = false;
  var bgmDucked = false;
  var bgmPlaying = false;
  var bgmTimerId = 0;
  var bgmStep = 0;
  var bgmNextNoteTime = 0;

  function nowMs() {
    if (typeof performance !== 'undefined' && performance.now) {
      return performance.now();
    }
    return Date.now();
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function getAudioCfg() {
    return (Game.CONFIG && Game.CONFIG.AUDIO) || {};
  }

  function buildReusableNoiseBuffer() {
    if (!audioCtx || noiseBuffer) {
      return;
    }
    var length = Math.floor(audioCtx.sampleRate * 0.7);
    var buf = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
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
      var cfg = getAudioCfg();
      audioCtx = new Ctor();
      masterGain = audioCtx.createGain();
      sfxGain = audioCtx.createGain();
      bgmGain = audioCtx.createGain();

      masterGain.gain.value = muted ? 0 : (cfg.MASTER_GAIN || 0.38);
      sfxGain.gain.value = cfg.SFX_GAIN !== undefined ? cfg.SFX_GAIN : 1.0;
      bgmGain.gain.value = 0;

      // 柔和动态压缩限幅器，防止多技能叠加 + 哈气清波 + BGM 同时触发时削波爆音
      if (typeof audioCtx.createDynamicsCompressor === 'function' && cfg.COMPRESSOR) {
        var compCfg = cfg.COMPRESSOR;
        compressorNode = audioCtx.createDynamicsCompressor();
        try {
          compressorNode.threshold.value = compCfg.threshold;
          compressorNode.knee.value = compCfg.knee;
          compressorNode.ratio.value = compCfg.ratio;
          compressorNode.attack.value = compCfg.attack;
          compressorNode.release.value = compCfg.release;
        } catch (compErr) {
          // 忽略部分旧浏览器只读属性异常
        }
        masterGain.connect(compressorNode);
        compressorNode.connect(audioCtx.destination);
      } else {
        masterGain.connect(audioCtx.destination);
      }

      sfxGain.connect(masterGain);
      bgmGain.connect(masterGain);

      // 共享 BGM 滤波器（避免每拍新建节点，保持柔和不刺耳与低 GC）
      var bgmCfg = cfg.BGM || {};
      bgmLeadFilter = audioCtx.createBiquadFilter();
      bgmLeadFilter.type = 'lowpass';
      bgmLeadFilter.frequency.value = bgmCfg.LEAD_LPF_FREQ || 2650;
      bgmLeadFilter.Q.value = 0.8;
      bgmLeadFilter.connect(bgmGain);

      bgmBassFilter = audioCtx.createBiquadFilter();
      bgmBassFilter.type = 'lowpass';
      bgmBassFilter.frequency.value = bgmCfg.BASS_LPF_FREQ || 460;
      bgmBassFilter.Q.value = 0.9;
      bgmBassFilter.connect(bgmGain);

      buildReusableNoiseBuffer();
    } catch (err) {
      audioCtx = null;
      masterGain = null;
      sfxGain = null;
      bgmGain = null;
      bgmLeadFilter = null;
      bgmBassFilter = null;
      compressorNode = null;
      return null;
    }
    return audioCtx;
  }

  function computeTargetBgmGain() {
    if (muted || !bgmEnabled || isPageHidden || bgmPaused || bgmMode === 'none') {
      return 0;
    }
    var cfg = getAudioCfg();
    var base = cfg.BGM_GAIN !== undefined ? cfg.BGM_GAIN : 0.30;
    if (bgmMode === 'lobby') {
      base *= (cfg.BGM_LOBBY_MULT !== undefined ? cfg.BGM_LOBBY_MULT : 0.56);
    } else if (bgmMode === 'boss') {
      base *= (cfg.BGM_BOSS_MULT !== undefined ? cfg.BGM_BOSS_MULT : 1.12);
    }
    if (bgmDucked) {
      base *= (cfg.BGM_DUCK_MULT !== undefined ? cfg.BGM_DUCK_MULT : 0.32);
    }
    return base;
  }

  function applyBgmGain(immediate) {
    if (!audioCtx || !bgmGain) {
      return;
    }
    var cfg = getAudioCfg();
    var target = computeTargetBgmGain();
    var fadeSec = cfg.BGM_FADE_SEC || 0.14;
    try {
      if (immediate || typeof bgmGain.gain.setTargetAtTime !== 'function') {
        bgmGain.gain.value = target;
      } else {
        bgmGain.gain.setTargetAtTime(target, audioCtx.currentTime, fadeSec * 0.45);
      }
    } catch (err) {
      bgmGain.gain.value = target;
    }
  }

  function applyMasterMute() {
    if (!audioCtx || !masterGain) {
      return;
    }
    var cfg = getAudioCfg();
    var target = muted ? 0 : (cfg.MASTER_GAIN || 0.38);
    try {
      if (typeof masterGain.gain.setTargetAtTime === 'function') {
        masterGain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.015);
      } else {
        masterGain.gain.value = target;
      }
    } catch (err) {
      masterGain.gain.value = target;
    }
    applyBgmGain(false);
  }

  function getActiveBgmTrack() {
    var bgmCfg = getAudioCfg().BGM;
    if (!bgmCfg) return null;
    if (bgmMode === 'lobby') return bgmCfg.LOBBY || null;
    if (bgmMode === 'battle') return bgmCfg.BATTLE || null;
    if (bgmMode === 'boss') return bgmCfg.BOSS || null;
    return null;
  }

  function stopBgmScheduler() {
    if (bgmTimerId) {
      clearInterval(bgmTimerId);
      bgmTimerId = 0;
    }
    bgmPlaying = false;
  }

  function scheduleBgmStep(track, stepIdx, time) {
    if (!audioCtx || !bgmGain || !track) {
      return;
    }
    var bgmCfg = getAudioCfg().BGM || {};
    var stepDur = 60 / (track.bpm || 120) / 4; // 十六分音符时长
    var leadArr = track.lead || [];
    var bassArr = track.bass || [];
    var arpArr = track.arp || [];
    var kickArr = track.kick || [];
    var hatArr = track.hat || [];

    // 1. 主旋律（古风弹拨：主波 + 轻泛音，经共享低通柔化）
    var leadMidi = stepIdx < leadArr.length ? leadArr[stepIdx] : 0;
    if (leadMidi > 0 && bgmLeadFilter) {
      var lFreq = midiToFreq(leadMidi);
      var lDecay = track.leadDecay || 0.20;
      var lGainVal = track.leadGain || 0.20;

      var lOsc = audioCtx.createOscillator();
      var lGain = audioCtx.createGain();
      lOsc.type = track.leadWave || 'triangle';
      lOsc.frequency.setValueAtTime(lFreq, time);

      lGain.gain.setValueAtTime(0.0008, time);
      lGain.gain.linearRampToValueAtTime(lGainVal, time + 0.008);
      lGain.gain.exponentialRampToValueAtTime(0.0008, time + lDecay);

      lOsc.connect(lGain);
      lGain.connect(bgmLeadFilter);
      lOsc.start(time);
      lOsc.stop(time + lDecay + 0.015);

      // 战斗/大厅叠一丝清亮高八度古筝泛音（Boss 锯齿波本身泛音足，无需额外叠）
      if (track.leadWave !== 'sawtooth') {
        var oOsc = audioCtx.createOscillator();
        var oGain = audioCtx.createGain();
        oOsc.type = 'sine';
        oOsc.frequency.setValueAtTime(lFreq * 2, time);
        oGain.gain.setValueAtTime(0.0008, time);
        oGain.gain.linearRampToValueAtTime(lGainVal * 0.24, time + 0.006);
        oGain.gain.exponentialRampToValueAtTime(0.0008, time + lDecay * 0.65);
        oOsc.connect(oGain);
        oGain.connect(bgmLeadFilter);
        oOsc.start(time);
        oOsc.stop(time + lDecay * 0.7);
      }
    }

    // 2. 弹性低音 Bassline
    var bassMidi = stepIdx < bassArr.length ? bassArr[stepIdx] : 0;
    if (bassMidi > 0 && bgmBassFilter) {
      var bFreq = midiToFreq(bassMidi);
      var bDur = Math.max(0.11, stepDur * 1.65);
      var bGainVal = track.bassGain || 0.20;
      var bOsc = audioCtx.createOscillator();
      var bGain = audioCtx.createGain();
      bOsc.type = bgmMode === 'lobby' ? 'sine' : 'triangle';
      bOsc.frequency.setValueAtTime(bFreq, time);

      bGain.gain.setValueAtTime(0.0008, time);
      bGain.gain.linearRampToValueAtTime(bGainVal, time + 0.010);
      bGain.gain.exponentialRampToValueAtTime(0.0008, time + bDur);

      bOsc.connect(bGain);
      bGain.connect(bgmBassFilter);
      bOsc.start(time);
      bOsc.stop(time + bDur + 0.015);
    }

    // 3. 柔和和声琶音铺底
    var arpMidi = stepIdx < arpArr.length ? arpArr[stepIdx] : 0;
    if (arpMidi > 0 && track.arpGain > 0) {
      var aFreq = midiToFreq(arpMidi);
      var aDur = Math.max(0.09, stepDur * 1.25);
      var aOsc = audioCtx.createOscillator();
      var aGain = audioCtx.createGain();
      aOsc.type = 'sine';
      aOsc.frequency.setValueAtTime(aFreq, time);

      aGain.gain.setValueAtTime(0.0008, time);
      aGain.gain.linearRampToValueAtTime(track.arpGain, time + 0.007);
      aGain.gain.exponentialRampToValueAtTime(0.0008, time + aDur);

      aOsc.connect(aGain);
      aGain.connect(bgmGain);
      aOsc.start(time);
      aOsc.stop(time + aDur + 0.012);
    }

    // 4. 轻快鼓点（底鼓 + 轻沙锤/木鱼拍点）
    var percGain = track.percGain || 0;
    if (percGain > 0) {
      var kickHit = stepIdx < kickArr.length ? kickArr[stepIdx] : 0;
      if (kickHit > 0) {
        var kDur = bgmCfg.KICK_DUR || 0.085;
        var kOsc = audioCtx.createOscillator();
        var kGain = audioCtx.createGain();
        kOsc.type = 'sine';
        kOsc.frequency.setValueAtTime(bgmCfg.KICK_START_FREQ || 124, time);
        kOsc.frequency.exponentialRampToValueAtTime(bgmCfg.KICK_END_FREQ || 44, time + kDur);

        kGain.gain.setValueAtTime(percGain * 1.15, time);
        kGain.gain.exponentialRampToValueAtTime(0.001, time + kDur);

        kOsc.connect(kGain);
        kGain.connect(bgmGain);
        kOsc.start(time);
        kOsc.stop(time + kDur + 0.012);
      }

      var hatHit = stepIdx < hatArr.length ? hatArr[stepIdx] : 0;
      if (hatHit > 0 && noiseBuffer) {
        var isClap = hatHit >= 2;
        var hDur = isClap ? 0.055 : 0.026;
        var hSrc = audioCtx.createBufferSource();
        var hFilter = audioCtx.createBiquadFilter();
        var hGain = audioCtx.createGain();
        hSrc.buffer = noiseBuffer;
        hFilter.type = isClap ? 'bandpass' : 'highpass';
        hFilter.frequency.setValueAtTime(
          isClap ? (bgmCfg.CLAP_BPF_FREQ || 1850) : (bgmCfg.HAT_HPF_FREQ || 6400),
          time
        );
        if (isClap) {
          hFilter.Q.value = 1.6;
        }
        hGain.gain.setValueAtTime(percGain * (isClap ? 0.56 : 0.28), time);
        hGain.gain.exponentialRampToValueAtTime(0.001, time + hDur);

        hSrc.connect(hFilter);
        hFilter.connect(hGain);
        hGain.connect(bgmGain);
        hSrc.start(time);
        hSrc.stop(time + hDur + 0.01);
      }
    }
  }

  function pumpBgmScheduler() {
    if (!audioCtx || audioCtx.state !== 'running') {
      return;
    }
    if (muted || !bgmEnabled || isPageHidden || bgmPaused || bgmMode === 'none') {
      stopBgmScheduler();
      applyBgmGain(false);
      return;
    }
    var track = getActiveBgmTrack();
    if (!track || !track.lead || track.lead.length === 0) {
      stopBgmScheduler();
      return;
    }
    var bgmCfg = getAudioCfg().BGM || {};
    var lookahead = bgmCfg.LOOKAHEAD_SEC || 0.14;
    var stepDur = 60 / (track.bpm || 120) / 4;
    var totalSteps = track.lead.length;
    var now = audioCtx.currentTime;

    // 切后台或长卡顿后自动对齐时钟，绝不连发补偿音符
    if (bgmNextNoteTime < now - 0.18 || bgmNextNoteTime <= 0) {
      bgmNextNoteTime = now + 0.03;
    }

    var guard = 0;
    while (bgmNextNoteTime < now + lookahead && guard < 6) {
      scheduleBgmStep(track, bgmStep % totalSteps, bgmNextNoteTime);
      bgmNextNoteTime += stepDur;
      bgmStep = (bgmStep + 1) % totalSteps;
      guard += 1;
    }
  }

  function syncBgmPlayback() {
    var shouldRun = !muted && bgmEnabled && !isPageHidden && !bgmPaused && bgmMode !== 'none';
    if (!shouldRun) {
      stopBgmScheduler();
      applyBgmGain(false);
      return;
    }
    if (!audioCtx || audioCtx.state !== 'running') {
      return;
    }
    var bgmCfg = getAudioCfg().BGM || {};
    if (bgmLeadFilter) {
      var lpf = bgmMode === 'boss'
        ? (bgmCfg.BOSS_LEAD_LPF_FREQ || 2150)
        : (bgmCfg.LEAD_LPF_FREQ || 2650);
      try {
        bgmLeadFilter.frequency.setTargetAtTime(lpf, audioCtx.currentTime, 0.06);
      } catch (err) {
        bgmLeadFilter.frequency.value = lpf;
      }
    }
    applyBgmGain(false);
    if (!bgmTimerId) {
      bgmNextNoteTime = audioCtx.currentTime + 0.035;
      bgmPlaying = true;
      pumpBgmScheduler();
      bgmTimerId = setInterval(pumpBgmScheduler, bgmCfg.SCHEDULER_INTERVAL_MS || 55);
    }
  }

  function unlockContext() {
    var ctx = ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var res = ctx.resume();
        if (res && typeof res.then === 'function') {
          res.then(function () {
            if (audioCtx && audioCtx.state === 'running') {
              unlocked = true;
              syncBgmPlayback();
            }
          });
        }
        if (res && typeof res.catch === 'function') {
          res.catch(function () {});
        }
      } catch (err) {
        // 忽略受限环境下的解锁异常
      }
    }
    if (ctx.state === 'running') {
      unlocked = true;
      syncBgmPlayback();
    }
  }

  function canTrigger(channel, throttleMs) {
    if (muted) {
      return false;
    }
    var ctx = ensureContext();
    if (!ctx || !sfxGain) {
      return false;
    }
    if (ctx.state === 'suspended') {
      unlockContext();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    var cfg = getAudioCfg();
    var t = nowMs();
    var minGap = throttleMs !== undefined ? throttleMs : (cfg.THROTTLE_MS || 50);
    if (t - (lastPlayTimes[channel] || 0) < minGap) {
      return false;
    }
    if (activeVoices >= (cfg.MAX_CONCURRENT_VOICES || 18)) {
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

  function incCount(key) {
    if (playCounts[key] === undefined) {
      playCounts[key] = 0;
    }
    playCounts[key] += 1;
  }

  function playNoteSequence(notes, stepDelay, noteDuration, gainVal, lastWave) {
    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    for (var i = 0; i < notes.length; i++) {
      var start = t0 + i * stepDelay;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = (i === notes.length - 1 && lastWave) ? lastWave : 'sine';
      osc.frequency.setValueAtTime(notes[i], start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(gainVal, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + noteDuration);

      osc.connect(gain);
      gain.connect(sfxGain);
      trackVoice(osc);
      osc.start(start);
      osc.stop(start + noteDuration + 0.02);
    }
  }

  // ---- 基础反馈音效（击杀 / 经验连击 / 回血 / 宝箱 / 升级 / 胜负结算） ----

  function playKill() {
    var kCfg = getAudioCfg().KILL;
    if (!kCfg || !canTrigger('kill', kCfg.throttleMs)) {
      return false;
    }
    incCount('kill');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var dur = kCfg.duration;

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(kCfg.startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(kCfg.endFreq, t0 + dur);

    gain.gain.setValueAtTime(kCfg.gain, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

    osc.connect(gain);
    gain.connect(sfxGain);
    trackVoice(osc);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);

    var clickOsc = ctx.createOscillator();
    var clickGain = ctx.createGain();
    clickOsc.type = 'sine';
    clickOsc.frequency.setValueAtTime(kCfg.clickFreq, t0);
    clickOsc.frequency.exponentialRampToValueAtTime(kCfg.clickFreq * 0.45, t0 + dur * 0.55);

    clickGain.gain.setValueAtTime(kCfg.clickGain, t0);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur * 0.55);

    clickOsc.connect(clickGain);
    clickGain.connect(sfxGain);
    trackVoice(clickOsc);
    clickOsc.start(t0);
    clickOsc.stop(t0 + dur * 0.6);
    return true;
  }

  function playExpPickup() {
    var eCfg = getAudioCfg().EXP;
    if (!eCfg || !canTrigger('exp', eCfg.throttleMs)) {
      return false;
    }
    incCount('exp');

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
    gain.connect(sfxGain);
    trackVoice(osc);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
    return true;
  }

  function playHealPickup() {
    var pCfg = getAudioCfg().POTION;
    if (!pCfg || !canTrigger('potion', pCfg.throttleMs)) {
      return false;
    }
    incCount('potion');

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
      gain.connect(sfxGain);
      trackVoice(osc);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    }
    return true;
  }

  function playChestPickup() {
    var cCfg = getAudioCfg().CHEST;
    if (!cCfg || !canTrigger('chest', cCfg.throttleMs)) {
      return false;
    }
    incCount('chest');
    playNoteSequence(cCfg.notes, cCfg.stepDelay, cCfg.noteDuration, cCfg.gain, 'triangle');
    return true;
  }

  function playLevelUp() {
    var lCfg = getAudioCfg().LEVEL_UP;
    if (!lCfg || !canTrigger('levelup', lCfg.throttleMs)) {
      return false;
    }
    incCount('levelup');
    playNoteSequence(lCfg.notes, lCfg.stepDelay, lCfg.noteDuration, lCfg.gain, 'triangle');
    return true;
  }

  function playVictory() {
    var vCfg = getAudioCfg().VICTORY;
    if (!vCfg || !canTrigger('victory', vCfg.throttleMs)) {
      return false;
    }
    incCount('victory');
    playNoteSequence(vCfg.notes, vCfg.stepDelay, vCfg.noteDuration, vCfg.gain, 'triangle');
    return true;
  }

  function playDefeat() {
    var dCfg = getAudioCfg().DEFEAT;
    if (!dCfg || !canTrigger('defeat', dCfg.throttleMs)) {
      return false;
    }
    incCount('defeat');
    playNoteSequence(dCfg.notes, dCfg.stepDelay, dCfg.noteDuration, dCfg.gain, 'triangle');
    return true;
  }

  // ---- 7 套主动技能专属 WebAudio 音效 ----

  // 1. 环绕飞剑（剑鸣清斩 + 划风气劲；Lv.5 万剑金轮叠亮金铃泛音）
  function playSkillOrbitSword(isMax) {
    var sCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.orbitSword;
    if (!sCfg || !canTrigger('orbitSword', sCfg.throttleMs)) {
      return false;
    }
    incCount('orbitSword');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var dur = sCfg.duration;
    var pitchJitter = 0.94 + Math.random() * 0.12;
    var fStart = sCfg.startFreq * pitchJitter;
    var fEnd = sCfg.endFreq * pitchJitter;

    var bladeOsc = ctx.createOscillator();
    var bladeGain = ctx.createGain();
    bladeOsc.type = 'triangle';
    bladeOsc.frequency.setValueAtTime(fStart, t0);
    bladeOsc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
    bladeGain.gain.setValueAtTime(0.001, t0);
    bladeGain.gain.linearRampToValueAtTime(sCfg.gain, t0 + 0.005);
    bladeGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    bladeOsc.connect(bladeGain);
    bladeGain.connect(sfxGain);
    trackVoice(bladeOsc);
    bladeOsc.start(t0);
    bladeOsc.stop(t0 + dur + 0.01);

    var ringOsc = ctx.createOscillator();
    var ringGain = ctx.createGain();
    var mult = isMax ? sCfg.maxOvertoneMult : sCfg.overtoneMult;
    ringOsc.type = 'sine';
    ringOsc.frequency.setValueAtTime(fStart * mult, t0);
    ringOsc.frequency.exponentialRampToValueAtTime(fEnd * mult * 0.9, t0 + dur * 1.15);
    ringGain.gain.setValueAtTime(0.001, t0);
    ringGain.gain.linearRampToValueAtTime(sCfg.overtoneGain + (isMax ? sCfg.maxBonusGain : 0), t0 + 0.004);
    ringGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur * 1.15);
    ringOsc.connect(ringGain);
    ringGain.connect(sfxGain);
    trackVoice(ringOsc);
    ringOsc.start(t0);
    ringOsc.stop(t0 + dur * 1.2);

    if (noiseBuffer) {
      var slash = ctx.createBufferSource();
      var sFilter = ctx.createBiquadFilter();
      var sGain = ctx.createGain();
      slash.buffer = noiseBuffer;
      sFilter.type = 'bandpass';
      sFilter.frequency.setValueAtTime(sCfg.slashFilterFreq, t0);
      sFilter.Q.value = sCfg.slashQ;
      sGain.gain.setValueAtTime(sCfg.slashGain, t0);
      sGain.gain.exponentialRampToValueAtTime(0.001, t0 + sCfg.slashDuration);
      slash.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(sfxGain);
      trackVoice(slash);
      slash.start(t0);
      slash.stop(t0 + sCfg.slashDuration + 0.01);
    }
    return true;
  }

  // 2. 连锁闪电 / 九霄天雷（电弧折线噼啪；Lv.3+ 天雷砸坑附加低频雷震）
  function playSkillLightning(isThunderStrike) {
    var lCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.chainLightning;
    if (!lCfg || !canTrigger('chainLightning', lCfg.throttleMs)) {
      return false;
    }
    incCount('chainLightning');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    // 锯齿高频跳跃电弧
    var arcOsc = ctx.createOscillator();
    var arcGain = ctx.createGain();
    var freqs = lCfg.arcFreqs;
    var arcDur = lCfg.arcDuration;
    arcOsc.type = 'sawtooth';
    for (var i = 0; i < freqs.length; i++) {
      var segT = t0 + (arcDur * i) / freqs.length;
      arcOsc.frequency.setValueAtTime(freqs[i] * (0.92 + Math.random() * 0.16), segT);
    }
    arcGain.gain.setValueAtTime(0.001, t0);
    arcGain.gain.linearRampToValueAtTime(lCfg.arcGain, t0 + 0.006);
    arcGain.gain.exponentialRampToValueAtTime(0.001, t0 + arcDur);
    arcOsc.connect(arcGain);
    arcGain.connect(sfxGain);
    trackVoice(arcOsc);
    arcOsc.start(t0);
    arcOsc.stop(t0 + arcDur + 0.01);

    // 脆裂高压电火花噪声
    if (noiseBuffer) {
      var crack = ctx.createBufferSource();
      var cFilter = ctx.createBiquadFilter();
      var cGain = ctx.createGain();
      var cDur = isThunderStrike ? lCfg.thunderNoiseDur : lCfg.crackleDuration;
      crack.buffer = noiseBuffer;
      cFilter.type = 'bandpass';
      cFilter.frequency.setValueAtTime(lCfg.crackleFilterFreq, t0);
      cFilter.frequency.exponentialRampToValueAtTime(isThunderStrike ? 620 : 1400, t0 + cDur);
      cFilter.Q.value = lCfg.crackleQ;
      cGain.gain.setValueAtTime(isThunderStrike ? lCfg.thunderNoiseGain : lCfg.crackleGain, t0);
      cGain.gain.exponentialRampToValueAtTime(0.001, t0 + cDur);
      crack.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(sfxGain);
      trackVoice(crack);
      crack.start(t0);
      crack.stop(t0 + cDur + 0.01);
    }

    // Lv.3~5 垂直天雷落坑低频滚雷冲击
    if (isThunderStrike) {
      var tOsc = ctx.createOscillator();
      var tFilter = ctx.createBiquadFilter();
      var tGain = ctx.createGain();
      tOsc.type = 'sawtooth';
      tOsc.frequency.setValueAtTime(lCfg.thunderStartFreq, t0);
      tOsc.frequency.exponentialRampToValueAtTime(lCfg.thunderEndFreq, t0 + lCfg.thunderDuration);
      tFilter.type = 'lowpass';
      tFilter.frequency.setValueAtTime(lCfg.thunderFilterStart, t0);
      tFilter.frequency.exponentialRampToValueAtTime(lCfg.thunderFilterEnd, t0 + lCfg.thunderDuration);
      tGain.gain.setValueAtTime(0.001, t0);
      tGain.gain.linearRampToValueAtTime(lCfg.thunderGain, t0 + 0.012);
      tGain.gain.exponentialRampToValueAtTime(0.001, t0 + lCfg.thunderDuration);
      tOsc.connect(tFilter);
      tFilter.connect(tGain);
      tGain.connect(sfxGain);
      trackVoice(tOsc);
      tOsc.start(t0);
      tOsc.stop(t0 + lCfg.thunderDuration + 0.015);
    }
    return true;
  }

  // 3. 冰霜新星（晶莹三音冰风铃 + 碎冰沙沙；Lv.3+ 叠冰锥破土重响）
  function playSkillFrostNova(isHighTier) {
    var fCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.frostNova;
    if (!fCfg || !canTrigger('frostNova', fCfg.throttleMs)) {
      return false;
    }
    incCount('frostNova');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    playNoteSequence(fCfg.chimeNotes, fCfg.chimeStep, fCfg.chimeDuration, fCfg.chimeGain, 'sine');

    if (noiseBuffer) {
      var shSrc = ctx.createBufferSource();
      var shFilter = ctx.createBiquadFilter();
      var shGain = ctx.createGain();
      shSrc.buffer = noiseBuffer;
      shFilter.type = 'bandpass';
      shFilter.frequency.setValueAtTime(fCfg.shatterFilterStart, t0);
      shFilter.frequency.exponentialRampToValueAtTime(fCfg.shatterFilterEnd, t0 + fCfg.shatterDuration);
      shFilter.Q.value = fCfg.shatterQ;
      shGain.gain.setValueAtTime(0.001, t0);
      shGain.gain.linearRampToValueAtTime(fCfg.shatterGain, t0 + 0.014);
      shGain.gain.exponentialRampToValueAtTime(0.001, t0 + fCfg.shatterDuration);
      shSrc.connect(shFilter);
      shFilter.connect(shGain);
      shGain.connect(sfxGain);
      trackVoice(shSrc);
      shSrc.start(t0);
      shSrc.stop(t0 + fCfg.shatterDuration + 0.015);
    }

    if (isHighTier) {
      var spOsc = ctx.createOscillator();
      var spGain = ctx.createGain();
      spOsc.type = 'triangle';
      spOsc.frequency.setValueAtTime(fCfg.spikeStartFreq, t0);
      spOsc.frequency.exponentialRampToValueAtTime(fCfg.spikeEndFreq, t0 + fCfg.spikeDuration);
      spGain.gain.setValueAtTime(0.001, t0);
      spGain.gain.linearRampToValueAtTime(fCfg.spikeGain, t0 + 0.008);
      spGain.gain.exponentialRampToValueAtTime(0.001, t0 + fCfg.spikeDuration);
      spOsc.connect(spGain);
      spGain.connect(sfxGain);
      trackVoice(spOsc);
      spOsc.start(t0);
      spOsc.stop(t0 + fCfg.spikeDuration + 0.012);
    }
    return true;
  }

  // 4. 烈焰火球 / 熔岩陨石（cast 发射火舌 / explode 烈焰爆破 / meteor 天火陨星砸击）
  function playSkillFireball(mode) {
    var fCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.fireball;
    if (!fCfg) {
      return false;
    }
    var m = mode || 'explode';
    var ch = m === 'cast' ? 'fireballCast' : (m === 'meteor' ? 'fireballMeteor' : 'fireballExplode');
    var th = m === 'cast' ? fCfg.castThrottleMs : (m === 'meteor' ? fCfg.meteorThrottleMs : fCfg.explodeThrottleMs);
    if (!canTrigger(ch, th)) {
      return false;
    }
    incCount('fireball');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    if (m === 'cast') {
      var cOsc = ctx.createOscillator();
      var cGain = ctx.createGain();
      cOsc.type = 'triangle';
      cOsc.frequency.setValueAtTime(fCfg.castStartFreq, t0);
      cOsc.frequency.exponentialRampToValueAtTime(fCfg.castEndFreq, t0 + fCfg.castDuration);
      cGain.gain.setValueAtTime(0.001, t0);
      cGain.gain.linearRampToValueAtTime(fCfg.castGain, t0 + 0.012);
      cGain.gain.exponentialRampToValueAtTime(0.001, t0 + fCfg.castDuration);
      cOsc.connect(cGain);
      cGain.connect(sfxGain);
      trackVoice(cOsc);
      cOsc.start(t0);
      cOsc.stop(t0 + fCfg.castDuration + 0.01);

      if (noiseBuffer) {
        var cn = ctx.createBufferSource();
        var cf = ctx.createBiquadFilter();
        var cg = ctx.createGain();
        cn.buffer = noiseBuffer;
        cf.type = 'bandpass';
        cf.frequency.setValueAtTime(fCfg.castNoiseFreqStart, t0);
        cf.frequency.exponentialRampToValueAtTime(fCfg.castNoiseFreqEnd, t0 + fCfg.castDuration);
        cf.Q.value = 1.4;
        cg.gain.setValueAtTime(fCfg.castNoiseGain, t0);
        cg.gain.exponentialRampToValueAtTime(0.001, t0 + fCfg.castDuration);
        cn.connect(cf);
        cf.connect(cg);
        cg.connect(sfxGain);
        trackVoice(cn);
        cn.start(t0);
        cn.stop(t0 + fCfg.castDuration + 0.01);
      }
      return true;
    }

    var isMeteor = m === 'meteor';
    var dur = isMeteor ? fCfg.meteorDuration : fCfg.explodeDuration;
    var osc = ctx.createOscillator();
    var filter = ctx.createBiquadFilter();
    var gain = ctx.createGain();
    osc.type = isMeteor ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isMeteor ? fCfg.meteorStartFreq : fCfg.explodeStartFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(isMeteor ? fCfg.meteorEndFreq : fCfg.explodeEndFreq, t0 + dur);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isMeteor ? 360 : 480, t0);
    filter.frequency.exponentialRampToValueAtTime(90, t0 + dur);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(isMeteor ? fCfg.meteorGain : fCfg.explodeGain, t0 + 0.010);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(sfxGain);
    trackVoice(osc);
    osc.start(t0);
    osc.stop(t0 + dur + 0.015);

    if (noiseBuffer) {
      var nDur = isMeteor ? fCfg.meteorNoiseDur : fCfg.explodeNoiseDur;
      var nSrc = ctx.createBufferSource();
      var nFilter = ctx.createBiquadFilter();
      var nGain = ctx.createGain();
      nSrc.buffer = noiseBuffer;
      nFilter.type = 'lowpass';
      nFilter.frequency.setValueAtTime(isMeteor ? fCfg.meteorNoiseStart : fCfg.explodeNoiseStart, t0);
      nFilter.frequency.exponentialRampToValueAtTime(isMeteor ? fCfg.meteorNoiseEnd : fCfg.explodeNoiseEnd, t0 + nDur);
      nGain.gain.setValueAtTime(isMeteor ? fCfg.meteorNoiseGain : fCfg.explodeNoiseGain, t0);
      nGain.gain.exponentialRampToValueAtTime(0.001, t0 + nDur);
      nSrc.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(sfxGain);
      trackVoice(nSrc);
      nSrc.start(t0);
      nSrc.stop(t0 + nDur + 0.015);
    }
    return true;
  }

  // 5. 斩月金轮（回旋金属风轮双峰呼啸 + 满级天轮金铜共鸣）
  function playSkillChakram(isMax) {
    var cCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.goldChakram;
    if (!cCfg || !canTrigger('goldChakram', cCfg.throttleMs)) {
      return false;
    }
    incCount('goldChakram');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var dur = cCfg.duration;
    var midT = t0 + dur * 0.45;

    var spinOsc = ctx.createOscillator();
    var spinGain = ctx.createGain();
    spinOsc.type = 'triangle';
    spinOsc.frequency.setValueAtTime(cCfg.startFreq, t0);
    spinOsc.frequency.exponentialRampToValueAtTime(cCfg.peakFreq, midT);
    spinOsc.frequency.exponentialRampToValueAtTime(cCfg.endFreq, t0 + dur);
    spinGain.gain.setValueAtTime(0.001, t0);
    spinGain.gain.linearRampToValueAtTime(cCfg.gain, t0 + 0.025);
    spinGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    spinOsc.connect(spinGain);
    spinGain.connect(sfxGain);
    trackVoice(spinOsc);
    spinOsc.start(t0);
    spinOsc.stop(t0 + dur + 0.015);

    if (isMax) {
      var ringOsc = ctx.createOscillator();
      var ringGain = ctx.createGain();
      ringOsc.type = 'sine';
      ringOsc.frequency.setValueAtTime(cCfg.maxRingFreq, t0);
      ringOsc.frequency.exponentialRampToValueAtTime(cCfg.maxRingFreq * 0.78, t0 + dur);
      ringGain.gain.setValueAtTime(0.001, t0);
      ringGain.gain.linearRampToValueAtTime(cCfg.maxRingGain, t0 + 0.015);
      ringGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      ringOsc.connect(ringGain);
      ringGain.connect(sfxGain);
      trackVoice(ringOsc);
      ringOsc.start(t0);
      ringOsc.stop(t0 + dur + 0.015);
    }

    if (noiseBuffer) {
      var wSrc = ctx.createBufferSource();
      var wFilter = ctx.createBiquadFilter();
      var wGain = ctx.createGain();
      wSrc.buffer = noiseBuffer;
      wFilter.type = 'bandpass';
      wFilter.frequency.setValueAtTime(cCfg.whooshFilterStart, t0);
      wFilter.frequency.exponentialRampToValueAtTime(cCfg.whooshFilterPeak, midT);
      wFilter.frequency.exponentialRampToValueAtTime(cCfg.whooshFilterEnd, t0 + dur);
      wFilter.Q.value = cCfg.whooshQ;
      wGain.gain.setValueAtTime(0.001, t0);
      wGain.gain.linearRampToValueAtTime(cCfg.whooshGain, t0 + 0.03);
      wGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      wSrc.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(sfxGain);
      trackVoice(wSrc);
      wSrc.start(t0);
      wSrc.stop(t0 + dur + 0.015);
    }
    return true;
  }

  // 6. 九霄追魂符（cast 三连星铃齐射 / hit 紫金灵符爆裂破甲）
  function playSkillTalisman(mode) {
    var tCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.starTalisman;
    if (!tCfg) {
      return false;
    }
    var isHit = mode === 'hit';
    var ch = isHit ? 'starTalismanHit' : 'starTalismanCast';
    var th = isHit ? tCfg.hitThrottleMs : tCfg.castThrottleMs;
    if (!canTrigger(ch, th)) {
      return false;
    }
    incCount('starTalisman');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    if (!isHit) {
      playNoteSequence(tCfg.castNotes, tCfg.castStep, tCfg.castDuration, tCfg.castGain, 'sine');
      return true;
    }

    var dur = tCfg.hitDuration;
    var chimeOsc = ctx.createOscillator();
    var chimeGain = ctx.createGain();
    chimeOsc.type = 'triangle';
    chimeOsc.frequency.setValueAtTime(tCfg.hitStartFreq, t0);
    chimeOsc.frequency.exponentialRampToValueAtTime(tCfg.hitEndFreq, t0 + dur);
    chimeGain.gain.setValueAtTime(0.001, t0);
    chimeGain.gain.linearRampToValueAtTime(tCfg.hitGain, t0 + 0.008);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    chimeOsc.connect(chimeGain);
    chimeGain.connect(sfxGain);
    trackVoice(chimeOsc);
    chimeOsc.start(t0);
    chimeOsc.stop(t0 + dur + 0.01);

    var popOsc = ctx.createOscillator();
    var popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(tCfg.hitPopFreqStart, t0);
    popOsc.frequency.exponentialRampToValueAtTime(tCfg.hitPopFreqEnd, t0 + dur * 0.85);
    popGain.gain.setValueAtTime(tCfg.hitGain * 0.85, t0);
    popGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur * 0.85);
    popOsc.connect(popGain);
    popGain.connect(sfxGain);
    trackVoice(popOsc);
    popOsc.start(t0);
    popOsc.stop(t0 + dur);
    return true;
  }

  // 7. 幽冥青莲阵（cast 翡翠玉磬空灵成阵 / bloom 终结青莲绽爆）
  function playSkillLotus(mode) {
    var lCfg = getAudioCfg().SKILLS && getAudioCfg().SKILLS.jadeLotus;
    if (!lCfg) {
      return false;
    }
    var isBloom = mode === 'bloom';
    var ch = isBloom ? 'jadeLotusBloom' : 'jadeLotusCast';
    var th = isBloom ? lCfg.bloomThrottleMs : lCfg.castThrottleMs;
    if (!canTrigger(ch, th)) {
      return false;
    }
    incCount('jadeLotus');
    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    if (!isBloom) {
      playNoteSequence(lCfg.castNotes, lCfg.castStep, lCfg.castDuration, lCfg.castGain, 'sine');
      return true;
    }

    var subOsc = ctx.createOscillator();
    var subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(lCfg.bloomSubStart, t0);
    subOsc.frequency.exponentialRampToValueAtTime(lCfg.bloomSubEnd, t0 + lCfg.bloomSubDur);
    subGain.gain.setValueAtTime(0.001, t0);
    subGain.gain.linearRampToValueAtTime(lCfg.bloomSubGain, t0 + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.001, t0 + lCfg.bloomSubDur);
    subOsc.connect(subGain);
    subGain.connect(sfxGain);
    trackVoice(subOsc);
    subOsc.start(t0);
    subOsc.stop(t0 + lCfg.bloomSubDur + 0.015);

    playNoteSequence(lCfg.bloomNotes, lCfg.bloomStep, lCfg.bloomNoteDur, lCfg.bloomGain, 'triangle');
    return true;
  }

  // ---- Boss 击杀低频冲击波 & 手动大招「哈气清波」三段式专属音效 ----

  function playUltimate() {
    var uCfg = getAudioCfg().ULTIMATE;
    if (!uCfg || !canTrigger('ultimate', uCfg.throttleMs)) {
      return false;
    }
    incCount('ultimate');

    var ctx = audioCtx;
    var t0 = ctx.currentTime;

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
    subGain.connect(sfxGain);
    trackVoice(subOsc);
    subOsc.start(t0);
    subOsc.stop(t0 + uCfg.duration + 0.02);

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
      nGain.connect(sfxGain);
      trackVoice(noise);
      noise.start(t0);
      noise.stop(t0 + uCfg.noiseDuration + 0.02);
    }
    return true;
  }

  function playUltimateLaser() {
    var uCfg = getAudioCfg().ULTIMATE;
    if (!uCfg || !canTrigger('ultimate', uCfg.throttleMs)) {
      return false;
    }
    incCount('ultimateLaser');

    var ctx = audioCtx;
    var t0 = ctx.currentTime;
    var chargeDur = uCfg.chargeDuration || 0.13;
    var beamDur = uCfg.beamDuration || 2.0;
    var totalDur = chargeDur + beamDur;
    activeLaserEndTime = t0 + totalDur;

    // 阶段 1：清澈五度双声仙气聚能滑音 + 极轻柔和气声（完全去刺耳高频白噪与裸锯齿波）
    var chLowOsc = ctx.createOscillator();
    var chLowGain = ctx.createGain();
    chLowOsc.type = 'sine';
    chLowOsc.frequency.setValueAtTime(uCfg.chargeLowStart || 392.0, t0);
    chLowOsc.frequency.exponentialRampToValueAtTime(uCfg.chargeLowEnd || 783.99, t0 + chargeDur);
    chLowGain.gain.setValueAtTime(0.001, t0);
    chLowGain.gain.linearRampToValueAtTime(uCfg.chargeGain || 0.17, t0 + chargeDur * 0.8);
    chLowGain.gain.exponentialRampToValueAtTime(0.001, t0 + chargeDur + 0.045);
    chLowOsc.connect(chLowGain);
    chLowGain.connect(sfxGain);
    trackVoice(chLowOsc);
    chLowOsc.start(t0);
    chLowOsc.stop(t0 + chargeDur + 0.055);

    var chHighOsc = ctx.createOscillator();
    var chHighGain = ctx.createGain();
    chHighOsc.type = 'triangle';
    chHighOsc.frequency.setValueAtTime(uCfg.chargeHighStart || 587.33, t0);
    chHighOsc.frequency.exponentialRampToValueAtTime(uCfg.chargeHighEnd || 1174.66, t0 + chargeDur);
    chHighGain.gain.setValueAtTime(0.001, t0);
    chHighGain.gain.linearRampToValueAtTime((uCfg.chargeGain || 0.17) * 0.65, t0 + chargeDur * 0.8);
    chHighGain.gain.exponentialRampToValueAtTime(0.001, t0 + chargeDur + 0.045);
    chHighOsc.connect(chHighGain);
    chHighGain.connect(sfxGain);
    trackVoice(chHighOsc);
    chHighOsc.start(t0);
    chHighOsc.stop(t0 + chargeDur + 0.055);

    if (noiseBuffer) {
      var bDur = uCfg.breathDuration || 0.12;
      var bSrc = ctx.createBufferSource();
      var bFilter = ctx.createBiquadFilter();
      var bGain = ctx.createGain();
      bSrc.buffer = noiseBuffer;
      bFilter.type = 'bandpass';
      bFilter.frequency.setValueAtTime(uCfg.breathFilterStart || 1550, t0);
      bFilter.frequency.exponentialRampToValueAtTime(uCfg.breathFilterEnd || 2350, t0 + bDur);
      bFilter.Q.value = uCfg.breathQ || 1.0;
      bGain.gain.setValueAtTime(0.001, t0);
      bGain.gain.linearRampToValueAtTime(uCfg.breathGain || 0.10, t0 + bDur * 0.45);
      bGain.gain.exponentialRampToValueAtTime(0.001, t0 + bDur);
      bSrc.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(sfxGain);
      trackVoice(bSrc);
      bSrc.start(t0);
      bSrc.stop(t0 + bDur + 0.015);
    }

    // 阶段 2：清波喷发饱满低频冲波 + 仙侠金光五声和弦绽放（D5-A5-D6）
    var tBeam = t0 + chargeDur;
    var burstSub = ctx.createOscillator();
    var burstSubGain = ctx.createGain();
    var burstDur = uCfg.burstSubDuration || 0.28;
    burstSub.type = 'sine';
    burstSub.frequency.setValueAtTime(uCfg.burstSubStart || 175, tBeam);
    burstSub.frequency.exponentialRampToValueAtTime(uCfg.burstSubEnd || 50, tBeam + burstDur);
    burstSubGain.gain.setValueAtTime(0.001, tBeam);
    burstSubGain.gain.linearRampToValueAtTime(uCfg.burstSubGain || 0.34, tBeam + 0.012);
    burstSubGain.gain.exponentialRampToValueAtTime(0.001, tBeam + burstDur);
    burstSub.connect(burstSubGain);
    burstSubGain.connect(sfxGain);
    trackVoice(burstSub);
    burstSub.start(tBeam);
    burstSub.stop(tBeam + burstDur + 0.02);

    var chordNotes = uCfg.burstChordNotes || [587.33, 880.0, 1174.66];
    var chordStep = uCfg.burstChordStep || 0.016;
    var chordDur = uCfg.burstChordDuration || 0.34;
    var chordGainVal = uCfg.burstChordGain || 0.15;
    for (var ci = 0; ci < chordNotes.length; ci++) {
      var cStart = tBeam + ci * chordStep;
      var cOsc = ctx.createOscillator();
      var cGain = ctx.createGain();
      cOsc.type = ci === chordNotes.length - 1 ? 'triangle' : 'sine';
      cOsc.frequency.setValueAtTime(chordNotes[ci], cStart);
      cGain.gain.setValueAtTime(0.001, cStart);
      cGain.gain.linearRampToValueAtTime(chordGainVal * (ci === 0 ? 1.0 : 0.78), cStart + 0.012);
      cGain.gain.exponentialRampToValueAtTime(0.001, cStart + chordDur);
      cOsc.connect(cGain);
      cGain.connect(sfxGain);
      trackVoice(cOsc);
      cOsc.start(cStart);
      cOsc.stop(cStart + chordDur + 0.02);
    }

    // 阶段 3A：2.0s 温润双失谐和声光柱（低通柔化，澎湃梦幻圣光流，绝无电钻锯齿感）
    var beamLpf = ctx.createBiquadFilter();
    beamLpf.type = 'lowpass';
    beamLpf.frequency.setValueAtTime(uCfg.beamLowpassFreq || 720, tBeam);
    beamLpf.frequency.linearRampToValueAtTime(420, tBeam + beamDur);
    beamLpf.Q.value = 1.0;
    beamLpf.connect(sfxGain);

    var rootFreq = uCfg.beamRootFreq || 146.83;
    var rootOsc = ctx.createOscillator();
    var rootGain = ctx.createGain();
    rootOsc.type = 'triangle';
    rootOsc.frequency.setValueAtTime(rootFreq, tBeam);
    rootOsc.frequency.setValueAtTime(rootFreq, tBeam + beamDur - 0.28);
    rootOsc.frequency.exponentialRampToValueAtTime(rootFreq * 0.78, tBeam + beamDur);
    rootGain.gain.setValueAtTime(0.001, tBeam);
    rootGain.gain.linearRampToValueAtTime(uCfg.beamRootGain || 0.20, tBeam + 0.07);
    rootGain.gain.setValueAtTime((uCfg.beamRootGain || 0.20) * 0.88, tBeam + beamDur - 0.26);
    rootGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);
    rootOsc.connect(rootGain);
    rootGain.connect(beamLpf);
    trackVoice(rootOsc);
    rootOsc.start(tBeam);
    rootOsc.stop(tBeam + beamDur + 0.02);

    var harmFreqs = [uCfg.beamOctaveFreq || 293.66, uCfg.beamDetuneFreq || 296.8];
    var harmGainVal = uCfg.beamHarmonicGain || 0.11;
    for (var hi = 0; hi < harmFreqs.length; hi++) {
      var hOsc = ctx.createOscillator();
      var hGain = ctx.createGain();
      hOsc.type = 'sine';
      hOsc.frequency.setValueAtTime(harmFreqs[hi], tBeam);
      hOsc.frequency.setValueAtTime(harmFreqs[hi], tBeam + beamDur - 0.28);
      hOsc.frequency.exponentialRampToValueAtTime(harmFreqs[hi] * 0.82, tBeam + beamDur);
      hGain.gain.setValueAtTime(0.001, tBeam);
      hGain.gain.linearRampToValueAtTime(harmGainVal, tBeam + 0.08);
      hGain.gain.setValueAtTime(harmGainVal * 0.85, tBeam + beamDur - 0.26);
      hGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);
      hOsc.connect(hGain);
      hGain.connect(beamLpf);
      trackVoice(hOsc);
      hOsc.start(tBeam);
      hOsc.stop(tBeam + beamDur + 0.02);
    }

    // 阶段 3B：2.0s 丝滑纯正弦扫射流光（随摇杆甩动角速度优雅滑升）
    var sweepOsc = ctx.createOscillator();
    var sweepGain = ctx.createGain();
    sweepOsc.type = 'sine';
    sweepOsc.frequency.setValueAtTime(uCfg.sweepBaseFreq || 587.33, tBeam);
    sweepGain.gain.setValueAtTime(0.001, tBeam);
    sweepGain.gain.linearRampToValueAtTime(uCfg.sweepGain || 0.085, tBeam + 0.08);
    sweepGain.gain.setValueAtTime((uCfg.sweepGain || 0.085) * 0.85, tBeam + beamDur - 0.26);
    sweepGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);
    sweepOsc.connect(sweepGain);
    sweepGain.connect(sfxGain);
    activeLaserShriekOsc = sweepOsc;
    activeVoices += 1;
    sweepOsc.onended = function () {
      if (activeLaserShriekOsc === sweepOsc) {
        activeLaserShriekOsc = null;
      }
      activeVoices -= 1;
      if (activeVoices < 0) activeVoices = 0;
    };
    sweepOsc.start(tBeam);
    sweepOsc.stop(tBeam + beamDur + 0.02);

    // 阶段 3C：极轻柔低通微风气浪衬托光束流动感
    if (noiseBuffer) {
      var wind = ctx.createBufferSource();
      var wFilter = ctx.createBiquadFilter();
      var wGain = ctx.createGain();
      wind.buffer = noiseBuffer;
      wind.loop = true;

      wFilter.type = 'lowpass';
      wFilter.frequency.setValueAtTime(uCfg.windLowpassFreq || 1350, tBeam);
      wFilter.Q.value = 0.7;

      wGain.gain.setValueAtTime(0.001, tBeam);
      wGain.gain.linearRampToValueAtTime(uCfg.windGain || 0.075, tBeam + 0.08);
      wGain.gain.setValueAtTime((uCfg.windGain || 0.075) * 0.80, tBeam + beamDur - 0.26);
      wGain.gain.exponentialRampToValueAtTime(0.001, tBeam + beamDur);

      wind.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(sfxGain);
      trackVoice(wind);
      wind.start(tBeam);
      wind.stop(tBeam + beamDur + 0.02);
    }

    return true;
  }

  // v2.20 大招近全屏清屏波 + 7 套皮肤专属柔润音效变体 + Lv.15 战神高频泛音共鸣（全 sine/triangle，零锯齿波）
  function playUltimateClearWave(ultStyle, heroStage) {
    var uCfg = getAudioCfg().ULTIMATE;
    if (!uCfg || !canTrigger('ultimate', uCfg.throttleMs)) {
      return false;
    }
    incCount('ultimateLaser');
    incCount('ultimateClearWave');

    var styleKey = ultStyle || 'default';
    var skinMap = uCfg.SKIN_AUDIO || {};
    var vCfg = skinMap[styleKey] || skinMap.default || {
      subStart: 175,
      subEnd: 50,
      chord: [587.33, 880.0, 1174.66],
      chordStep: 0.022,
      noiseFreq: 1850,
      noiseGain: 0.12
    };

    var ctx = audioCtx;
    var t0 = ctx.currentTime;

    // 1. 瞬发清澈低频清波脉冲（饱满圆润不破音）
    var subOsc = ctx.createOscillator();
    var subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(vCfg.subStart || 175, t0);
    subOsc.frequency.exponentialRampToValueAtTime(vCfg.subEnd || 48, t0 + 0.36);
    subGain.gain.setValueAtTime(0.001, t0);
    subGain.gain.linearRampToValueAtTime(0.32, t0 + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
    subOsc.connect(subGain);
    subGain.connect(sfxGain);
    trackVoice(subOsc);
    subOsc.start(t0);
    subOsc.stop(t0 + 0.40);

    // 2. 皮肤专属和声琶音（刺客寒刃 / 厨师锅鸣 / 财神金币 / 宇航星环 / 机甲电磁 / 剑仙道钟 / 经典五声）
    var chord = vCfg.chord || [587.33, 880.0, 1174.66];
    var step = vCfg.chordStep || 0.022;
    var noteDur = styleKey === 'fortune' || styleKey === 'astro' ? 0.44 : 0.34;
    for (var i = 0; i < chord.length; i++) {
      var nt = t0 + 0.018 + i * step;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = (i === chord.length - 1 || styleKey === 'mecha' || styleKey === 'assassin') ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chord[i], nt);
      if (styleKey === 'mecha') {
        osc.frequency.exponentialRampToValueAtTime(chord[i] * 0.72, nt + noteDur);
      } else if (styleKey === 'astro') {
        osc.frequency.exponentialRampToValueAtTime(chord[i] * 1.06, nt + noteDur);
      }
      g.gain.setValueAtTime(0.001, nt);
      g.gain.linearRampToValueAtTime(0.15 * (i === 0 ? 1.0 : 0.82), nt + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, nt + noteDur);
      osc.connect(g);
      g.connect(sfxGain);
      trackVoice(osc);
      osc.start(nt);
      osc.stop(nt + noteDur + 0.02);
    }

    // 2b. Lv.15 战神终阶清澈八度天籁泛音共鸣（纯 sine 柔和叠加，绝不刺耳）
    if ((heroStage || 0) >= 3 && chord.length > 0) {
      var topFreq = chord[chord.length - 1] || 1174.66;
      var shimmerFreqs = [topFreq * 1.5, Math.min(3520, topFreq * 2.0)];
      for (var si = 0; si < shimmerFreqs.length; si++) {
        var st0 = t0 + 0.055 + si * 0.038;
        var sOsc = ctx.createOscillator();
        var sGain = ctx.createGain();
        sOsc.type = 'sine';
        sOsc.frequency.setValueAtTime(shimmerFreqs[si], st0);
        sGain.gain.setValueAtTime(0.001, st0);
        sGain.gain.linearRampToValueAtTime(0.072 * (si === 0 ? 1.0 : 0.78), st0 + 0.022);
        sGain.gain.exponentialRampToValueAtTime(0.001, st0 + 0.48);
        sOsc.connect(sGain);
        sGain.connect(sfxGain);
        trackVoice(sOsc);
        sOsc.start(st0);
        sOsc.stop(st0 + 0.50);
      }
    }

    // 3. 柔和扩散气浪尾音（带通平滑滤波）
    if (noiseBuffer) {
      var nSrc = ctx.createBufferSource();
      var nFilt = ctx.createBiquadFilter();
      var nGain = ctx.createGain();
      nSrc.buffer = noiseBuffer;
      nFilt.type = 'bandpass';
      var fStart = vCfg.noiseFreq || 1850;
      nFilt.frequency.setValueAtTime(fStart, t0);
      nFilt.frequency.exponentialRampToValueAtTime(Math.max(380, fStart * 0.36), t0 + 0.42);
      nFilt.Q.value = styleKey === 'chef' ? 0.75 : 1.15;
      nGain.gain.setValueAtTime(0.001, t0);
      nGain.gain.linearRampToValueAtTime(vCfg.noiseGain || 0.12, t0 + 0.03);
      nGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.44);
      nSrc.connect(nFilt);
      nFilt.connect(nGain);
      nGain.connect(sfxGain);
      trackVoice(nSrc);
      nSrc.start(t0);
      nSrc.stop(t0 + 0.46);
    }

    return true;
  }

  function modulateUltimateLaser(absAngularVel) {
    if (!audioCtx || !activeLaserShriekOsc || audioCtx.currentTime >= activeLaserEndTime) {
      return;
    }
    var uCfg = getAudioCfg().ULTIMATE || {};
    var baseF = uCfg.sweepBaseFreq || 587.33;
    var boostCap = uCfg.sweepBoostCap || 293;
    var sweepFactor = uCfg.sweepFactor || 42;
    var boost = Math.min(boostCap, absAngularVel * sweepFactor);
    try {
      activeLaserShriekOsc.frequency.setTargetAtTime(baseF + boost, audioCtx.currentTime, 0.04);
    } catch (err) {
      // 忽略已结束节点的调度异常
    }
  }

  function onFirstUserGesture() {
    unlockContext();
  }

  Game.Audio = {
    init: function () {
      var cfg = getAudioCfg();
      muted = !!cfg.DEFAULT_MUTED;
      bgmEnabled = cfg.DEFAULT_BGM_ENABLED !== false;
      activeVoices = 0;
      expComboCount = 0;
      lastExpPickupMs = 0;
      bgmStep = 0;
      bgmNextNoteTime = 0;
      stopBgmScheduler();

      // 首次用户点击/触摸/按键自动解锁 AudioContext 并拉起对应场景 BGM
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
      syncBgmPlayback();
      return muted;
    },

    toggleMuted: function () {
      return this.setMuted(!muted);
    },

    isMuted: function () {
      return muted;
    },

    setBgmEnabled: function (enabled) {
      bgmEnabled = !!enabled;
      if (bgmEnabled && !muted) {
        unlockContext();
      }
      syncBgmPlayback();
      return bgmEnabled;
    },

    toggleBgmEnabled: function () {
      return this.setBgmEnabled(!bgmEnabled);
    },

    isBgmEnabled: function () {
      return bgmEnabled;
    },

    setBgmMode: function (mode) {
      var next = (mode === 'lobby' || mode === 'battle' || mode === 'boss') ? mode : 'none';
      if (next !== bgmMode) {
        bgmMode = next;
        bgmStep = 0;
        if (audioCtx) {
          bgmNextNoteTime = audioCtx.currentTime + 0.04;
        }
      }
      syncBgmPlayback();
      return bgmMode;
    },

    setBgmPaused: function (paused) {
      bgmPaused = !!paused;
      syncBgmPlayback();
    },

    setBgmDucked: function (ducked) {
      bgmDucked = !!ducked;
      applyBgmGain(false);
    },

    setHidden: function (hidden) {
      isPageHidden = !!hidden;
      if (isPageHidden) {
        stopBgmScheduler();
        applyBgmGain(true);
      } else {
        syncBgmPlayback();
      }
    },

    getBgmMode: function () {
      return bgmMode;
    },

    isBgmPlaying: function () {
      return bgmPlaying;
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

    getDebugStats: function () {
      var copy = {};
      var keys = Object.keys(playCounts);
      for (var i = 0; i < keys.length; i++) {
        copy[keys[i]] = playCounts[keys[i]];
      }
      return {
        unlocked: this.isUnlocked(),
        muted: muted,
        bgmEnabled: bgmEnabled,
        bgmMode: bgmMode,
        bgmPlaying: bgmPlaying,
        bgmPaused: bgmPaused,
        bgmDucked: bgmDucked,
        bgmStep: bgmStep,
        activeVoices: activeVoices,
        playCounts: copy
      };
    },

    playKill: playKill,
    playExpPickup: playExpPickup,
    playHealPickup: playHealPickup,
    playChestPickup: playChestPickup,
    playLevelUp: playLevelUp,
    playVictory: playVictory,
    playDefeat: playDefeat,
    playUltimate: playUltimate,
    playUltimateLaser: playUltimateLaser,
    playUltimateClearWave: playUltimateClearWave,
    modulateUltimateLaser: modulateUltimateLaser,
    playSkillOrbitSword: playSkillOrbitSword,
    playSkillLightning: playSkillLightning,
    playSkillFrostNova: playSkillFrostNova,
    playSkillFireball: playSkillFireball,
    playSkillChakram: playSkillChakram,
    playSkillTalisman: playSkillTalisman,
    playSkillLotus: playSkillLotus
  };
})(window.Game = window.Game || {});
