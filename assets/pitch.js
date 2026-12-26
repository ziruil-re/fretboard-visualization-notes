/**
 * Lightweight YIN-based monophonic guitar pitch detector using Web Audio API.
 * Designed for standard-tuning guitar fundamentals (~70 Hz - 1350 Hz).
 */
(function (global) {
  const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function freqToNoteInfo(freq) {
    const midiFloat = 69 + 12 * Math.log2(freq / 440);
    const midi = Math.round(midiFloat);
    const cents = Math.round((midiFloat - midi) * 100);
    const pc = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    return {
      freq,
      midi,
      cents,
      pitchClass: pc,
      noteName: NOTE_NAMES[pc],
      octave,
      label: `${NOTE_NAMES[pc]}${octave}`,
    };
  }

  /**
   * YIN pitch detection on a Float32Array time-domain buffer.
   * Returns frequency in Hz, or -1 if unvoiced / below confidence threshold.
   */
  function detectPitchYIN(buf, sampleRate, minFreq = 70, maxFreq = 1350, threshold = 0.14) {
    const n = buf.length;
    const minLag = Math.max(2, Math.floor(sampleRate / maxFreq));
    const maxLag = Math.min(Math.floor(n / 2), Math.floor(sampleRate / minFreq));
    if (maxLag <= minLag) return -1;

    const yin = new Float32Array(maxLag + 1);
    let runningSum = 0;
    yin[0] = 1;

    // Difference function + cumulative mean normalized difference (CMNDF)
    for (let tau = 1; tau <= maxLag; tau++) {
      let diff = 0;
      const limit = n - maxLag;
      for (let i = 0; i < limit; i++) {
        const d = buf[i] - buf[i + tau];
        diff += d * d;
      }
      runningSum += diff;
      yin[tau] = runningSum > 0 ? (diff * tau) / runningSum : 1;
    }

    // Find first local minimum below threshold
    let tauEstimate = -1;
    for (let tau = minLag; tau < maxLag; tau++) {
      if (yin[tau] < threshold) {
        while (tau + 1 < maxLag && yin[tau + 1] < yin[tau]) {
          tau++;
        }
        tauEstimate = tau;
        break;
      }
    }

    if (tauEstimate === -1) return -1;

    // Parabolic interpolation for sub-sample precision
    let betterTau = tauEstimate;
    if (tauEstimate > 0 && tauEstimate < maxLag) {
      const s0 = yin[tauEstimate - 1];
      const s1 = yin[tauEstimate];
      const s2 = yin[tauEstimate + 1];
      const denom = 2 * (2 * s1 - s2 - s0);
      if (Math.abs(denom) > 1e-6) {
        betterTau = tauEstimate + (s2 - s0) / denom;
      }
    }

    const freq = sampleRate / betterTau;
    if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) return -1;
    return freq;
  }

  function calcRMS(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / buf.length);
  }

  class MicPitchEngine {
    constructor(opts = {}) {
      this.noiseGate = opts.noiseGate ?? 0.015;
      this.centsTolerance = opts.centsTolerance ?? 38;
      this.holdMs = opts.holdMs ?? 170;
      this.onUpdate = opts.onUpdate || (() => {});
      this.onStableNote = opts.onStableNote || (() => {});
      this.onError = opts.onError || (() => {});

      this.ctx = null;
      this.analyser = null;
      this.stream = null;
      this.buf = null;
      this.rafId = null;
      this.running = false;

      this.candidatePc = -1;
      this.candidateSince = 0;
      this.lastEmitKey = "";
      this.lastEmitTime = 0;
    }

    async start() {
      if (this.running) return true;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.onError("当前浏览器不支持麦克风采集（请使用 HTTPS 页面下的 Chrome / Safari / Edge）。");
        return false;
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        if (this.ctx.state === "suspended") await this.ctx.resume();
        const src = this.ctx.createMediaStreamSource(this.stream);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 4096;
        this.buf = new Float32Array(this.analyser.fftSize);
        src.connect(this.analyser);
        this.running = true;
        this._tick();
        return true;
      } catch (err) {
        this.onError("未能获取麦克风权限：" + (err && err.message ? err.message : "请检查浏览器权限设置"));
        this.stop();
        return false;
      }
    }

    stop() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      if (this.ctx) {
        try { this.ctx.close(); } catch {}
        this.ctx = null;
      }
      this.analyser = null;
      this.candidatePc = -1;
      this.candidateSince = 0;
      this.onUpdate({ rms: 0, note: null, active: false });
    }

    resetHold() {
      this.candidatePc = -1;
      this.candidateSince = 0;
      this.lastEmitKey = "";
      this.lastEmitTime = 0;
    }

    _tick() {
      if (!this.running || !this.analyser) return;
      this.analyser.getFloatTimeDomainData(this.buf);
      const rms = calcRMS(this.buf);
      const now = performance.now();

      if (rms < this.noiseGate) {
        this.candidatePc = -1;
        this.candidateSince = 0;
        this.onUpdate({ rms, note: null, active: true });
      } else {
        const freq = detectPitchYIN(this.buf, this.ctx.sampleRate);
        if (freq > 0) {
          const info = freqToNoteInfo(freq);
          this.onUpdate({ rms, note: info, active: true });
          if (Math.abs(info.cents) <= this.centsTolerance) {
            if (info.pitchClass !== this.candidatePc) {
              this.candidatePc = info.pitchClass;
              this.candidateSince = now;
            } else if (now - this.candidateSince >= this.holdMs) {
              const key = `${info.pitchClass}`;
              if (key !== this.lastEmitKey || now - this.lastEmitTime > 900) {
                this.lastEmitKey = key;
                this.lastEmitTime = now;
                this.onStableNote(info);
              }
            }
          }
        } else {
          this.onUpdate({ rms, note: null, active: true });
        }
      }

      this.rafId = requestAnimationFrame(() => this._tick());
    }
  }

  /**
   * Subtle guitar-like reference tone ping (no external audio files)
   */
  let sharedAudioCtx = null;
  function playMidiTone(midi, delaySec = 0, durSec = 0.65) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!sharedAudioCtx) sharedAudioCtx = new AC();
      if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume();
      const t0 = sharedAudioCtx.currentTime + delaySec;
      const osc = sharedAudioCtx.createOscillator();
      const osc2 = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      const freq = midiToFreq(midi);
      osc.type = "triangle";
      osc2.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      osc2.frequency.setValueAtTime(freq * 2, t0);
      const g2 = sharedAudioCtx.createGain();
      g2.gain.value = 0.16;
      osc.connect(gain);
      osc2.connect(g2);
      g2.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
      osc.start(t0);
      osc2.start(t0);
      osc.stop(t0 + durSec + 0.05);
      osc2.stop(t0 + durSec + 0.05);
    } catch {}
  }

  global.PitchTools = {
    NOTE_NAMES,
    midiToFreq,
    freqToNoteInfo,
    detectPitchYIN,
    MicPitchEngine,
    playMidiTone,
  };
})(window);
