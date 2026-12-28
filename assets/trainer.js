/**
 * Keyboard (Space) & Fixed-Tempo Auto-Pacing trainers for Chapters 2 & 3.
 * Zero microphone permissions required; optional metronome tick & reference tone via Web Audio API.
 * Strictly hides answers until the reveal step.
 */
(function (global) {
  const FB = global.FretboardApp;
  const NOTE_NAMES = FB.NOTE_NAMES;

  const NOTE_TO_PC = {
    C: 0, "B#": 0,
    "C#": 1, Db: 1,
    D: 2,
    "D#": 3, Eb: 3,
    E: 4, Fb: 4,
    F: 5, "E#": 5,
    "F#": 6, Gb: 6,
    G: 7,
    "G#": 8, Ab: 8,
    A: 9,
    "A#": 10, Bb: 10,
    B: 11, Cb: 11,
  };

  let audioCtx = null;
  function getCtx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function playClick(accent = false) {
    const ctx = getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(accent ? 1200 : 820, t0);
    osc.frequency.exponentialRampToValueAtTime(accent ? 480 : 340, t0 + 0.035);
    g.gain.setValueAtTime(accent ? 0.22 : 0.12, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.06);
  }

  function playMidiTone(midi, delaySec = 0, durSec = 0.65) {
    const ctx = getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delaySec;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const g2 = ctx.createGain();
    osc.type = "triangle";
    osc2.type = "sine";
    osc.frequency.setValueAtTime(freq, t0);
    osc2.frequency.setValueAtTime(freq * 2, t0);
    g2.gain.value = 0.14;
    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.2, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + durSec + 0.05);
    osc2.stop(t0 + durSec + 0.05);
  }

  let activeSustained = null;
  function stopSustainedTone() {
    if (!activeSustained) return;
    try {
      const { ctx, gain, osc, osc2 } = activeSustained;
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value || 0.0001), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      osc.stop(now + 0.03);
      osc2.stop(now + 0.03);
    } catch {}
    activeSustained = null;
  }

  /**
   * Plays a reference tone that smoothly sustains across one full beat (durSec),
   * ending cleanly right at the beat boundary without bleeding into beat 2.
   */
  function playSustainedTone(midi, durSec = 1.0) {
    stopSustainedTone();
    const ctx = getCtx();
    if (!ctx) return;
    const dur = Math.max(0.12, durSec);
    const t0 = ctx.currentTime;
    const attack = Math.min(0.018, dur * 0.1);
    const releaseStart = Math.max(attack + 0.02, dur * 0.90);
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const g2 = ctx.createGain();
    osc.type = "triangle";
    osc2.type = "sine";
    osc.frequency.setValueAtTime(freq, t0);
    osc2.frequency.setValueAtTime(freq * 2, t0);
    g2.gain.value = 0.14;
    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.22, t0 + attack);
    gain.gain.linearRampToValueAtTime(0.15, t0 + releaseStart);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + dur + 0.02);
    osc2.stop(t0 + dur + 0.02);
    const handle = { ctx, gain, osc, osc2 };
    activeSustained = handle;
    osc.onended = () => {
      if (activeSustained === handle) activeSustained = null;
    };
  }

  function findFirstMatchingMidi(bounds, targetPc, fallbackMidi) {
    for (let s = bounds.strMin; s <= bounds.strMax; s++) {
      for (let f = bounds.fretMin; f <= bounds.fretMax; f++) {
        const midi = FB.STRING_OPEN_MIDI[s] + f;
        if (midi % 12 === targetPc) return midi;
      }
    }
    return fallbackMidi;
  }

  function parseChordSymbol(sym) {
    const clean = sym.trim();
    const m = clean.match(/^([A-Ga-g])([#b]?)(.*)$/);
    if (!m) return null;
    const rootStr = m[1].toUpperCase() + (m[2] || "");
    const pc = NOTE_TO_PC[rootStr];
    if (pc === undefined) return null;
    return { raw: clean, rootPc: pc, quality: m[3] || "" };
  }

  function formatChord(chord, transposeSemis) {
    const pc = (chord.rootPc + transposeSemis + 120) % 12;
    return {
      label: NOTE_NAMES[pc] + chord.quality,
      rootPc: pc,
      rootName: NOTE_NAMES[pc],
    };
  }

  function formatTimer(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function makeZoneBounds(mode, singleStr, zoneSet, zoneStart) {
    const names = ["6E-5A-4D", "5A-4D-3G", "4D-3G-2B", "3G-2B-1e"];
    if (mode === "single") {
      return { strMin: singleStr, strMax: singleStr, fretMin: 1, fretMax: 12, label: `单弦：${FB.STRING_LABELS[singleStr]} 弦（1–12 品）` };
    }
    if (mode === "zone") {
      return { strMin: zoneSet, strMax: zoneSet + 2, fretMin: zoneStart, fretMax: zoneStart + 4, label: `限制区：${names[zoneSet]} 弦（${zoneStart}–${zoneStart + 4} 品）` };
    }
    return { strMin: 0, strMax: 5, fretMin: 0, fretMax: 15, label: "全指板（0–15 品）" };
  }

  /**
   * Reusable fixed-tempo beat pacer (drives auto-reveal + auto-advance with optional metronome tick)
   */
  function createBeatPacer(el, { onBeat, onCycleEnd, onRevealBeat }) {
    const toggleBtn = el.querySelector("[data-pace='toggle']");
    const bpmSel = el.querySelector("[data-pace='bpm']");
    const beatsSel = el.querySelector("[data-pace='beats']");
    const tickChk = el.querySelector("[data-pace='tick']");
    const autoRevealChk = el.querySelector("[data-pace='auto-reveal']");
    const dotsBox = el.querySelector("[data-pace='dots']");
    const barFill = el.querySelector("[data-pace='fill']");
    const summaryEl = el.querySelector("[data-pace='summary']");

    let running = false;
    let beatIdx = 0; // 0 .. beats-1
    let bpm = bpmSel ? Number(bpmSel.value) : 60;
    let beatsPerPrompt = beatsSel ? Number(beatsSel.value) : 4;
    let timerId = null;
    let rafId = null;
    let cycleStart = 0;

    function getCycleMs() {
      return (60000 / bpm) * beatsPerPrompt;
    }

    function renderDots(isRevealPhase) {
      if (!dotsBox) return;
      dotsBox.innerHTML = "";
      for (let i = 0; i < beatsPerPrompt; i++) {
        const d = document.createElement("span");
        let cls = "beat-dot";
        if (running && i === beatIdx) cls += isRevealPhase ? " reveal" : " on";
        d.className = cls;
        dotsBox.appendChild(d);
      }
      if (summaryEl) {
        const sec = (getCycleMs() / 1000).toFixed(1);
        summaryEl.textContent = `${bpm} BPM × ${beatsPerPrompt} 拍 = ${sec}s / 题`;
      }
    }

    function animLoop() {
      if (!running) return;
      const pct = Math.min(100, ((performance.now() - cycleStart) / getCycleMs()) * 100);
      if (barFill) barFill.style.width = pct + "%";
      rafId = requestAnimationFrame(animLoop);
    }

    function stepBeat() {
      if (!running) return;
      const isFirst = beatIdx === 0;
      const revealBeat = autoRevealChk && autoRevealChk.checked && beatsPerPrompt >= 2
        ? beatsPerPrompt - 1
        : -1;

      if (tickChk && tickChk.checked) playClick(isFirst);
      if (isFirst) cycleStart = performance.now();

      const isRevealPhase = revealBeat !== -1 && beatIdx >= revealBeat;
      renderDots(isRevealPhase);

      if (beatIdx === revealBeat && onRevealBeat) {
        onRevealBeat();
      }
      if (onBeat) onBeat(beatIdx, beatsPerPrompt, 60 / bpm);

      beatIdx++;
      if (beatIdx >= beatsPerPrompt) {
        beatIdx = 0;
        timerId = setTimeout(() => {
          if (!running) return;
          if (onCycleEnd) onCycleEnd();
          stepBeat();
        }, 60000 / bpm);
      } else {
        timerId = setTimeout(stepBeat, 60000 / bpm);
      }
    }

    function start() {
      if (running) return;
      running = true;
      beatIdx = 0;
      if (toggleBtn) {
        toggleBtn.textContent = "⏸ 暂停自动出题";
        toggleBtn.classList.add("ok");
      }
      cycleStart = performance.now();
      stepBeat();
      rafId = requestAnimationFrame(animLoop);
    }

    function stop() {
      running = false;
      clearTimeout(timerId);
      cancelAnimationFrame(rafId);
      stopSustainedTone();
      if (barFill) barFill.style.width = "0%";
      if (toggleBtn) {
        toggleBtn.textContent = "▶ 自动连续出题";
        toggleBtn.classList.remove("ok");
      }
      renderDots(false);
    }

    function restartCycle() {
      if (!running) return;
      clearTimeout(timerId);
      beatIdx = 0;
      cycleStart = performance.now();
      stepBeat();
    }

    toggleBtn && toggleBtn.addEventListener("click", () => (running ? stop() : start()));
    bpmSel && bpmSel.addEventListener("change", () => {
      bpm = Number(bpmSel.value);
      if (running) restartCycle();
      else renderDots(false);
    });
    beatsSel && beatsSel.addEventListener("change", () => {
      beatsPerPrompt = Number(beatsSel.value);
      if (running) restartCycle();
      else renderDots(false);
    });

    renderDots(false);
    return { start, stop, restartCycle, isRunning: () => running };
  }

  /* Track active trainer container for clean Space handling on multi-trainer pages */
  let activeTrainerEl = null;
  document.addEventListener("pointerdown", (e) => {
    const shell = e.target.closest(".trainer-shell");
    if (shell) activeTrainerEl = shell;
  });

  /* ------------------------------------------------------------------
   * 1. Web Notes Trainer (Chapter 2)
   * ------------------------------------------------------------------ */
  function initWebNotesTrainer(el) {
    if (!activeTrainerEl) activeTrainerEl = el;
    let targetPc = 7; // G
    let mode = "single"; // Start gently on Practice 1: Single String!
    let singleStr = 0; // 6E
    let zoneSet = 0;
    let zoneStart = 1;
    let revealed = false; // ALWAYS hidden when a new prompt appears!
    let countDone = 0;
    let sessionSecs = 300;
    let sessionEnd = 0;
    let timerIv = null;

    const presetBtns = el.querySelectorAll("[data-preset]");
    const badge = el.querySelector("[data-role='badge']");
    const scopeEl = el.querySelector("[data-role='scope']");
    const cueEl = el.querySelector("[data-role='cue']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");
    const actionBtn = el.querySelector("[data-role='action']");
    const skipBtn = el.querySelector("[data-role='next']");
    const hearBtn = el.querySelector("[data-role='hear']");
    const modeSel = el.querySelector("[data-role='mode']");
    const strSel = el.querySelector("[data-role='single-str']");
    const zoneSel = el.querySelector("[data-role='zone-set']");
    const fretSel = el.querySelector("[data-role='zone-fret']");
    const durSel = el.querySelector("[data-role='duration']");
    const timerBtn = el.querySelector("[data-role='timer-btn']");
    const timerOut = el.querySelector("[data-role='timer-out']");
    const refToneChk = el.querySelector("[data-pace='ref-tone']");

    function getRefMidi() {
      const z = makeZoneBounds(mode, singleStr, zoneSet, zoneStart);
      return findFirstMatchingMidi(z, targetPc, 52 + ((targetPc - 4 + 12) % 12));
    }

    const CH2_PRESETS = {
      "p1-low": { mode: "single", singleStr: 0 },
      "p1-mid": { mode: "single", singleStr: 3 },
      "p2-zone": { mode: "zone", zoneSet: 0, zoneStart: 1 },
    };

    function applyCh2Preset(key) {
      const cfg = CH2_PRESETS[key];
      if (!cfg) return;
      mode = cfg.mode;
      if (cfg.singleStr !== undefined) singleStr = cfg.singleStr;
      if (cfg.zoneSet !== undefined) zoneSet = cfg.zoneSet;
      if (cfg.zoneStart !== undefined) zoneStart = cfg.zoneStart;
      if (modeSel) modeSel.value = mode;
      if (strSel) strSel.value = String(singleStr);
      if (zoneSel) zoneSel.value = String(zoneSet);
      if (fretSel) fretSel.value = String(zoneStart);
      presetBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-preset") === key));
      revealed = false;
      render();
    }

    presetBtns.forEach((b) => b.addEventListener("click", () => applyCh2Preset(b.getAttribute("data-preset"))));

    const pacer = createBeatPacer(el, {
      onBeat: (beatIdx, _beats, beatSec) => {
        if (beatIdx === 0 && refToneChk && refToneChk.checked) {
          playSustainedTone(getRefMidi(), beatSec);
        }
      },
      onRevealBeat: () => {
        if (!revealed) {
          revealed = true;
          render();
        }
      },
      onCycleEnd: () => {
        nextPrompt();
      },
    });

    function nextPrompt() {
      let next = Math.floor(Math.random() * 12);
      if (next === targetPc) next = (next + 5) % 12;
      targetPc = next;
      revealed = false;
      countDone++;
      render();
    }

    function advanceByUser() {
      if (!revealed) {
        revealed = true;
        render();
      } else {
        nextPrompt();
        if (pacer.isRunning()) pacer.restartCycle();
      }
    }

    function render() {
      const z = makeZoneBounds(mode, singleStr, zoneSet, zoneStart);
      strSel && (strSel.style.display = mode === "single" ? "" : "none");
      zoneSel && (zoneSel.style.display = mode === "zone" ? "" : "none");
      fretSel && (fretSel.style.display = mode === "zone" ? "" : "none");
      scopeEl && (scopeEl.textContent = z.label);

      const targetName = NOTE_NAMES[targetPc];
      if (badge) {
        badge.innerHTML = `${targetName}<small>${revealed ? "答案已揭晓" : "找此音"}</small>`;
        badge.className = "solo-badge " + (revealed ? "hit" : "active");
      }

      const markers = [];
      let foundCount = 0;
      for (let s = z.strMin; s <= z.strMax; s++) {
        for (let f = z.fretMin; f <= z.fretMax; f++) {
          if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === targetPc) {
            foundCount++;
            if (revealed) {
              markers.push({ s, f, kind: "ok", label: targetName });
            }
          }
        }
      }

      if (cueEl) {
        cueEl.textContent = revealed
          ? `核对：当前范围内共有 ${foundCount} 个 ${targetName} 音。按空格 / 点击切换下一题。`
          : `在下方虚线窗口内找到并弹响 ${targetName} 音（答案已隐藏，按空格核对）。`;
      }
      if (actionBtn) {
        actionBtn.textContent = revealed ? "下一题（空格）→" : "显示答案核对（空格）";
      }
      if (statsEl) {
        statsEl.textContent = `已练习：${countDone} 题 · 点击此区域后可按空格键操作`;
      }

      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        zone: mode === "all" ? null : z,
        markers,
      });
    }

    function updateTimerText() {
      if (!timerOut) return;
      if (sessionSecs === 0) { timerOut.textContent = "∞"; return; }
      if (!sessionEnd) { timerOut.textContent = formatTimer(sessionSecs); return; }
      const rem = (sessionEnd - Date.now()) / 1000;
      if (rem <= 0) {
        clearInterval(timerIv);
        timerIv = null;
        sessionEnd = 0;
        pacer.stop();
        timerOut.textContent = "00:00（完成！）";
        timerBtn && (timerBtn.textContent = "重新计时");
        return;
      }
      timerOut.textContent = formatTimer(rem);
    }

    timerBtn && timerBtn.addEventListener("click", () => {
      if (timerIv) {
        clearInterval(timerIv);
        timerIv = null;
        sessionEnd = 0;
        timerBtn.textContent = "开始计时";
        updateTimerText();
        return;
      }
      if (sessionSecs === 0) return;
      sessionEnd = Date.now() + sessionSecs * 1000;
      timerBtn.textContent = "停止计时";
      updateTimerText();
      timerIv = setInterval(updateTimerText, 500);
    });

    durSel && durSel.addEventListener("change", () => {
      sessionSecs = Number(durSel.value);
      clearInterval(timerIv); timerIv = null; sessionEnd = 0;
      timerBtn && (timerBtn.textContent = "开始计时");
      updateTimerText();
    });

    modeSel && modeSel.addEventListener("change", () => { mode = modeSel.value; revealed = false; render(); });
    strSel && strSel.addEventListener("change", () => { singleStr = Number(strSel.value); revealed = false; render(); });
    zoneSel && zoneSel.addEventListener("change", () => { zoneSet = Number(zoneSel.value); revealed = false; render(); });
    fretSel && fretSel.addEventListener("change", () => { zoneStart = Number(fretSel.value); revealed = false; render(); });
    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    skipBtn && skipBtn.addEventListener("click", () => { nextPrompt(); if (pacer.isRunning()) pacer.restartCycle(); });
    hearBtn && hearBtn.addEventListener("click", () => playSustainedTone(getRefMidi(), 0.9));

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) {
        if (activeTrainerEl === el) {
          e.preventDefault();
          advanceByUser();
        }
      }
    });

    updateTimerText();
    render();
  }

  /* ------------------------------------------------------------------
   * 2. Web Changes Trainer — Root Mode (Chapter 2)
   * ------------------------------------------------------------------ */
  function initWebChangesTrainer(el) {
    const PRESETS = {
      "26-2": "Fmaj7 Ab7 Dbmaj7 E7 Amaj7 C7 Cm7 F7 Bbmaj7 Db7 Gbmaj7 A7 Dm7 G7 Gm7 C7",
      "ii-v-i": "Dm7 G7 Cmaj7 Cmaj7 Gm7 C7 Fmaj7 Fmaj7 Cm7 F7 Bbmaj7 Bbmaj7",
      blues: "A7 A7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7",
      custom: "Dm7 G7 Cmaj7 Am7 Dm7 G7 Cmaj7",
    };

    let presetKey = "ii-v-i";
    let chords = PRESETS["ii-v-i"].split(/\s+/).map(parseChordSymbol).filter(Boolean);
    let idx = 0;
    let transpose = 0;
    let mode = "zone";
    let singleStr = 0;
    let zoneSet = 0;
    let zoneStart = 1;
    let revealed = false;
    let rounds = 0;

    const stripEl = el.querySelector("[data-role='strip']");
    const chordNameEl = el.querySelector("[data-role='chord-name']");
    const cueEl = el.querySelector("[data-role='cue']");
    const boardEl = el.querySelector("[data-role='board']");
    const presetSel = el.querySelector("[data-role='preset']");
    const keySel = el.querySelector("[data-role='key-shift']");
    const customWrap = el.querySelector("[data-role='custom-wrap']");
    const customInput = el.querySelector("[data-role='custom-input']");
    const applyCustom = el.querySelector("[data-role='apply-custom']");
    const modeSel = el.querySelector("[data-role='mode']");
    const strSel = el.querySelector("[data-role='single-str']");
    const zoneSel = el.querySelector("[data-role='zone-set']");
    const fretSel = el.querySelector("[data-role='zone-fret']");
    const actionBtn = el.querySelector("[data-role='action']");
    const skipBtn = el.querySelector("[data-role='next']");
    const resetBtn = el.querySelector("[data-role='reset']");
    const hearBtn = el.querySelector("[data-role='hear']");
    const refToneChk = el.querySelector("[data-pace='ref-tone']");

    function currentChord() {
      return formatChord(chords[idx] || { rootPc: 0, quality: "maj7" }, transpose);
    }

    function getChordRootMidi() {
      const cur = currentChord();
      const z = makeZoneBounds(mode, singleStr, zoneSet, zoneStart);
      return findFirstMatchingMidi(z, cur.rootPc, 45 + ((cur.rootPc - 9 + 12) % 12));
    }

    const pacer = createBeatPacer(el, {
      onBeat: (beatIdx, _beats, beatSec) => {
        if (beatIdx === 0 && refToneChk && refToneChk.checked) {
          playSustainedTone(getChordRootMidi(), beatSec);
        }
      },
      onRevealBeat: () => {
        if (!revealed) {
          revealed = true;
          render();
        }
      },
      onCycleEnd: () => {
        stepNext();
      },
    });

    function stepNext() {
      idx++;
      if (idx >= chords.length) {
        idx = 0;
        rounds++;
      }
      revealed = false;
      render();
    }

    function advanceByUser() {
      if (!revealed) {
        revealed = true;
        render();
      } else {
        stepNext();
        if (pacer.isRunning()) pacer.restartCycle();
      }
    }

    function render() {
      const z = makeZoneBounds(mode, singleStr, zoneSet, zoneStart);
      strSel && (strSel.style.display = mode === "single" ? "" : "none");
      zoneSel && (zoneSel.style.display = mode === "zone" ? "" : "none");
      fretSel && (fretSel.style.display = mode === "zone" ? "" : "none");

      const cur = currentChord();
      chordNameEl && (chordNameEl.textContent = cur.label);

      if (stripEl) {
        stripEl.innerHTML = "";
        chords.forEach((c, i) => {
          const fc = formatChord(c, transpose);
          const sp = document.createElement("span");
          sp.className = "chord-chip" + (i === idx ? " current" : i < idx ? " done" : "");
          sp.textContent = fc.label;
          stripEl.appendChild(sp);
        });
      }

      const markers = [];
      let count = 0;
      for (let s = z.strMin; s <= z.strMax; s++) {
        for (let f = z.fretMin; f <= z.fretMax; f++) {
          if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === cur.rootPc) {
            count++;
            if (revealed) {
              markers.push({ s, f, kind: "ok", label: cur.rootName });
            }
          }
        }
      }

      cueEl && (cueEl.textContent = revealed
        ? `第 ${idx + 1}/${chords.length} 个和弦（已完成 ${rounds} 轮）· 核对：${cur.rootName} 在当前区域共 ${count} 个位置`
        : `第 ${idx + 1}/${chords.length} 个和弦（已完成 ${rounds} 轮）· ${z.label}（答案已隐藏）`);
      actionBtn && (actionBtn.textContent = revealed ? "下一个和弦（空格）→" : "显示根音位置（空格）");

      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        zone: mode === "all" ? null : z,
        markers,
      });
    }

    presetSel && presetSel.addEventListener("change", () => {
      presetKey = presetSel.value;
      if (customWrap) customWrap.style.display = presetKey === "custom" ? "flex" : "none";
      chords = PRESETS[presetKey].split(/\s+/).map(parseChordSymbol).filter(Boolean);
      idx = 0; revealed = false; render();
    });
    applyCustom && applyCustom.addEventListener("click", () => {
      const parsed = (customInput.value || "").split(/[\s|,]+/).map(parseChordSymbol).filter(Boolean);
      if (parsed.length) { chords = parsed; idx = 0; revealed = false; render(); }
    });
    keySel && keySel.addEventListener("change", () => { transpose = Number(keySel.value); revealed = false; render(); });
    modeSel && modeSel.addEventListener("change", () => { mode = modeSel.value; revealed = false; render(); });
    strSel && strSel.addEventListener("change", () => { singleStr = Number(strSel.value); revealed = false; render(); });
    zoneSel && zoneSel.addEventListener("change", () => { zoneSet = Number(zoneSel.value); revealed = false; render(); });
    fretSel && fretSel.addEventListener("change", () => { zoneStart = Number(fretSel.value); revealed = false; render(); });
    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    skipBtn && skipBtn.addEventListener("click", () => { stepNext(); if (pacer.isRunning()) pacer.restartCycle(); });
    resetBtn && resetBtn.addEventListener("click", () => { idx = 0; revealed = false; rounds = 0; render(); });
    hearBtn && hearBtn.addEventListener("click", () => {
      playSustainedTone(getChordRootMidi(), 0.9);
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) {
        if (activeTrainerEl === el) {
          e.preventDefault();
          advanceByUser();
        }
      }
    });

    render();
  }

  /* ------------------------------------------------------------------
   * 3. Web Intervals Trainer — Core Drill (Chapter 3)
   *    Strict NO-SPOILER progression:
   *      phase "root": hides BOTH root fret and target interval!
   *      phase "interval": shows root R as visual anchor, HIDES target dot & fret & (by default) compensation!
   *      phase "done": reveals R -> target line, fret, note name & compensation status!
   * ------------------------------------------------------------------ */
  function initWebIntervalsTrainer(el) {
    if (!activeTrainerEl) activeTrainerEl = el;
    let intervalKey = "3";
    let rootPc = 9; // A
    let findRootFirst = true;
    let drillMode = "ordered"; // "ordered" | "free"
    let hintComp = false; // default OFF so user thinks about G-B compensation themselves!

    let steps = [];
    let stepIdx = 0;
    let phase = "root"; // "root" | "interval" | "done"
    let completed = 0;

    const rootBadge = el.querySelector("[data-role='root-badge']");
    const ivBadge = el.querySelector("[data-role='iv-badge']");
    const badgesWrap = el.querySelector(".solo-badges");
    const comboPromptEl = el.querySelector("[data-role='combo-prompt']");
    const contextEl = el.querySelector("[data-role='context']");
    const cueEl = el.querySelector("[data-role='cue']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");

    const ivSel = el.querySelector("[data-role='interval']");
    const rootSel = el.querySelector("[data-role='root-note']");
    const drillSel = el.querySelector("[data-role='drill-mode']");
    const findRootSel = el.querySelector("[data-role='find-root']");
    const hintCompChk = el.querySelector("[data-role='hint-comp']");
    const refToneChk = el.querySelector("[data-pace='ref-tone']");
    const actionBtn = el.querySelector("[data-role='action']");
    const prevBtn = el.querySelector("[data-role='prev']");
    const resetBtn = el.querySelector("[data-role='reset']");
    const hearBtn = el.querySelector("[data-role='hear']");
    const randRootBtn = el.querySelector("[data-role='rand-root']");

    function initialPhase() {
      // Proficient ("free") mode is always 1-step (shows string+root & shape together in one glance!)
      if (drillMode === "free") return "interval";
      return findRootFirst ? "root" : "interval";
    }

    function shortDirNum(label) {
      return (label || "").replace(/\s*\(.*\)/, "").trim();
    }

    function buildSteps() {
      const list = [];
      for (let s = 0; s <= 5; s++) {
        let rFret = -1;
        for (const [lo, hi] of [[4, 10], [2, 12], [0, 15]]) {
          for (let f = lo; f <= hi; f++) {
            if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === rootPc) { rFret = f; break; }
          }
          if (rFret !== -1) break;
        }
        if (rFret === -1) continue;
        const targets = FB.computeShapeTargets(s, rFret, intervalKey, "all", 0, 15);
        targets.forEach((t) => {
          list.push({ rStr: s, rFret, target: t });
        });
      }
      steps = list;
      stepIdx = 0;
      phase = initialPhase();
    }

    function currentStep() {
      if (!steps.length) buildSteps();
      return steps[stepIdx % steps.length];
    }

    const pacer = createBeatPacer(el, {
      onBeat: (beatIdx, _beats, beatSec) => {
        if (beatIdx === 0 && refToneChk && refToneChk.checked) {
          const st = currentStep();
          if (!st) return;
          const midi = phase === "root"
            ? (FB.STRING_OPEN_MIDI[st.rStr] + st.rFret)
            : (FB.STRING_OPEN_MIDI[st.target.s] + st.target.f);
          playSustainedTone(midi, beatSec);
        }
      },
      onRevealBeat: () => {
        if (phase === "interval") {
          phase = "done";
          completed++;
          render();
        }
      },
      onCycleEnd: () => {
        if (phase === "root") {
          phase = "interval";
          render();
        } else {
          goNext();
        }
      },
    });

    function goNext() {
      if (drillMode === "ordered") {
        stepIdx = (stepIdx + 1) % steps.length;
      } else {
        let n = Math.floor(Math.random() * steps.length);
        if (steps.length > 1 && n === stepIdx) n = (n + 1) % steps.length;
        stepIdx = n;
      }
      phase = initialPhase();
      render();
    }

    function goPrev() {
      stepIdx = (stepIdx - 1 + steps.length) % steps.length;
      phase = initialPhase();
      render();
    }

    function resetDrill() {
      stepIdx = 0;
      completed = 0;
      phase = initialPhase();
      render();
      if (pacer.isRunning()) pacer.restartCycle();
    }

    function advanceByUser() {
      if (phase === "root") {
        phase = "interval";
        render();
      } else if (phase === "interval") {
        phase = "done";
        completed++;
        render();
      } else {
        goNext();
        if (pacer.isRunning()) pacer.restartCycle();
      }
    }

    function render() {
      const st = currentStep();
      if (!st) return;
      const t = st.target;
      const rootName = NOTE_NAMES[rootPc];
      const strLabel = FB.STRING_LABELS[st.rStr];
      const targetNoteName = FB.noteNameAt(t.s, t.f);
      const shapeShort = shortDirNum(t.label);
      const isFree = drillMode === "free";
      const compText = t.compensated
        ? ` · 需跨 2–3 弦补偿（${t.comp > 0 ? "往琴桥 +1 品" : "往琴头 -1 品"}）`
        : " · 未跨 2–3 弦（原型形状）";

      if (findRootSel) findRootSel.style.display = isFree ? "none" : "";

      contextEl && (contextEl.textContent = isFree
        ? `熟练巩固 · 随机抽弦抽形状（一步直出，一眼看完直接弹）`
        : `新手顺序 · 当前弦：${strLabel} 弦 · 根音：${rootName} · 第 ${stepIdx + 1} / ${steps.length} 步`
      );

      if (comboPromptEl && badgesWrap) {
        if (isFree) {
          badgesWrap.style.display = "none";
          comboPromptEl.style.display = "flex";
          const shapeCls = phase === "done" ? (t.compensated ? "combo-pill shape comp" : "combo-pill shape hit") : "combo-pill shape";
          const revealExtra = phase === "done" ? ` · ${FB.STRING_LABELS[t.s]}弦${t.f}品 (${targetNoteName})` : "";
          comboPromptEl.innerHTML =
            `<span class="combo-pill root">${strLabel} 弦 · 根音 ${rootName}</span>` +
            `<span class="combo-arrow">→</span>` +
            `<span class="${shapeCls}">${intervalKey} · ${shapeShort}${revealExtra}</span>`;
        } else {
          comboPromptEl.style.display = "none";
          badgesWrap.style.display = "flex";
        }
      }

      if (rootBadge) {
        if (!findRootFirst) {
          rootBadge.style.display = "none";
        } else {
          rootBadge.style.display = "";
          rootBadge.innerHTML = `${strLabel}<small>${phase === "root" ? "找根音 " + rootName : "锚点 R (" + rootName + ")"}</small>`;
          rootBadge.className = "solo-badge " + (phase === "root" ? "active" : "done");
        }
      }

      if (ivBadge) {
        ivBadge.innerHTML = `${intervalKey}<small>${phase === "done" ? targetNoteName + " · " + shapeShort : shapeShort}</small>`;
        ivBadge.className = "solo-badge " + (phase === "done" ? "hit" : phase === "interval" ? "active" : "pending");
      }

      if (cueEl) {
        if (isFree) {
          if (phase === "interval") {
            const hint = hintComp ? (t.compensated ? "（提示：需补偿）" : "（提示：不需补偿）") : "";
            cueEl.textContent = `在 ${strLabel} 弦定位根音 ${rootName}，直接弹出「${intervalKey} · ${shapeShort}」${hint}（答案已隐藏）`;
            cueEl.className = "solo-cue" + (hintComp && t.compensated ? " comp" : "");
          } else {
            cueEl.textContent = `核对：${strLabel} 弦 ${st.rFret} 品 (${rootName}) → ${FB.STRING_LABELS[t.s]} 弦 ${t.f} 品 (${targetNoteName})${compText}`;
            cueEl.className = "solo-cue" + (t.compensated ? " comp" : "");
          }
        } else if (phase === "root") {
          cueEl.textContent = `Step 1：先在 ${strLabel} 弦自己找到并弹响根音 ${rootName}（位置已隐藏）`;
          cueEl.className = "solo-cue";
        } else if (phase === "interval") {
          const hint = hintComp ? (t.compensated ? "（提示：需补偿）" : "（提示：不需补偿）") : "";
          cueEl.textContent = `Step 2：大声念出「${intervalKey}, ${t.label}」并在琴上弹响${hint}（答案已隐藏）`;
          cueEl.className = "solo-cue" + (hintComp && t.compensated ? " comp" : "");
        } else {
          cueEl.textContent = `核对：${t.label}${compText} → ${FB.STRING_LABELS[t.s]} 弦 ${t.f} 品（${targetNoteName}）`;
          cueEl.className = "solo-cue" + (t.compensated ? " comp" : "");
        }
      }

      if (actionBtn) {
        if (phase === "root") actionBtn.textContent = "显示根音并进入 Step 2（空格）→";
        else if (phase === "interval") actionBtn.textContent = "核对答案（空格）→";
        else actionBtn.textContent = "下一个形状（空格）→";
      }

      if (statsEl) {
        statsEl.textContent = `本轮已完成：${completed} 个形状 · 快捷键：空格键推进`;
      }

      // STRICT NO-SPOILER markers
      const markers = [];
      const lines = [];
      // In free mode, hide R fret until reveal too so both R and target reveal together cleanly
      if ((!isFree && (phase === "interval" || phase === "done")) || (isFree && phase === "done")) {
        markers.push({ s: st.rStr, f: st.rFret, kind: "root", label: "R" });
      }
      if (phase === "done") {
        markers.push({
          s: t.s,
          f: t.f,
          kind: t.compensated ? "comp" : "ok",
          label: intervalKey,
        });
        lines.push({ s1: st.rStr, f1: st.rFret, s2: t.s, f2: t.f, compensated: t.compensated });
      }

      const highlightAnchorString = phase === "root" || (isFree && phase === "interval");
      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        showGBBand: true,
        zone: highlightAnchorString ? { strMin: st.rStr, strMax: st.rStr, fretMin: 0, fretMax: 15 } : null,
        markers,
        lines,
      });
    }

    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    prevBtn && prevBtn.addEventListener("click", () => { goPrev(); if (pacer.isRunning()) pacer.restartCycle(); });
    resetBtn && resetBtn.addEventListener("click", resetDrill);
    ivSel && ivSel.addEventListener("change", () => { intervalKey = ivSel.value; buildSteps(); render(); });
    rootSel && rootSel.addEventListener("change", () => { rootPc = Number(rootSel.value); buildSteps(); render(); });
    randRootBtn && randRootBtn.addEventListener("click", () => {
      rootPc = Math.floor(Math.random() * 12);
      if (rootSel) rootSel.value = String(rootPc);
      buildSteps();
      render();
    });
    drillSel && drillSel.addEventListener("change", () => {
      drillMode = drillSel.value;
      stepIdx = drillMode === "free" ? Math.floor(Math.random() * Math.max(1, steps.length)) : 0;
      phase = initialPhase();
      render();
      if (pacer.isRunning()) pacer.restartCycle();
    });
    findRootSel && findRootSel.addEventListener("change", () => { findRootFirst = findRootSel.value === "on"; phase = initialPhase(); render(); });
    hintCompChk && hintCompChk.addEventListener("change", () => { hintComp = hintCompChk.checked; render(); });
    hearBtn && hearBtn.addEventListener("click", () => {
      const st = currentStep();
      if (!st) return;
      const rMidi = FB.STRING_OPEN_MIDI[st.rStr] + st.rFret;
      const tMidi = FB.STRING_OPEN_MIDI[st.target.s] + st.target.f;
      playMidiTone(rMidi, 0, 0.55);
      playMidiTone(tMidi, 0.52, 0.75);
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) {
        if (activeTrainerEl === el) {
          e.preventDefault();
          advanceByUser();
        }
      }
    });

    buildSteps();
    render();
  }

  /* ------------------------------------------------------------------
   * Shared chord-formula helper for Chapters 5 & 6
   * ------------------------------------------------------------------ */
  const CHORD_DEFS = {
    maj7: {
      suffix: "maj7",
      label: "Maj7",
      degrees: [
        { slot: "R", iv: "R", semis: 0 },
        { slot: "3", iv: "3", semis: 4 },
        { slot: "5", iv: "5", semis: 7 },
        { slot: "7", iv: "7", semis: 11 },
      ],
    },
    min7: {
      suffix: "m7",
      label: "Min7",
      degrees: [
        { slot: "R", iv: "R", semis: 0 },
        { slot: "3", iv: "b3", semis: 3 },
        { slot: "5", iv: "5", semis: 7 },
        { slot: "7", iv: "b7", semis: 10 },
      ],
    },
    dom7: {
      suffix: "7",
      label: "Dom7",
      degrees: [
        { slot: "R", iv: "R", semis: 0 },
        { slot: "3", iv: "3", semis: 4 },
        { slot: "5", iv: "5", semis: 7 },
        { slot: "7", iv: "b7", semis: 10 },
      ],
    },
    m7b5: {
      suffix: "m7b5",
      label: "m7b5",
      degrees: [
        { slot: "R", iv: "R", semis: 0 },
        { slot: "3", iv: "b3", semis: 3 },
        { slot: "5", iv: "b5", semis: 6 },
        { slot: "7", iv: "b7", semis: 10 },
      ],
    },
  };

  function detectChordType(quality) {
    const q = (quality || "").trim().toLowerCase();
    if (q.includes("m7b5") || q.includes("ø") || q.includes("-7b5") || q.includes("half")) return "m7b5";
    if (q.includes("maj") || q.includes("Δ") || q.includes("ma7")) return "maj7";
    if (q.startsWith("m") || q.startsWith("-") || q.includes("min")) return "min7";
    return "dom7";
  }

  function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function findRootFretOnString(s, rootPc, prefLo = 3, prefHi = 10) {
    for (const [lo, hi] of [[prefLo, prefHi], [1, 13], [0, 15]]) {
      for (let f = lo; f <= hi; f++) {
        if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === rootPc) return f;
      }
    }
    return -1;
  }

  const FINGERING_ROTATIONS = {
    "0,4": ["1 → 4"],
    "0,3": ["1 → 4", "1 → 3"],
    "0,-1": ["2 → 1", "3 → 2", "4 → 3"],
    "0,-2": ["3 → 1", "4 → 2"],
    "1,-1": ["2 → 1", "3 → 2", "4 → 3"],
    "1,-2": ["3 → 1", "4 → 2"],
    "1,0": ["1 → 1 滚指", "2 → 2 滚指", "3 → 3 滚指"],
    "1,2": ["1 → 3", "2 → 4"],
    "1,1": ["1 → 2", "2 → 3", "3 → 4"],
    "1,3": ["1 → 4"],
    "2,-3": ["4 → 1"],
    "2,-2": ["3 → 1", "4 → 2"],
    "2,1": ["1 → 2", "2 → 3", "3 → 4"],
    "2,2": ["1 → 3", "2 → 4"],
    "2,0": ["1 → 1 滚指", "2 → 2 滚指", "3 → 3 滚指"],
    "-1,-3": ["4 → 1"],
    "-1,-4": ["4 → 1（大跨度）"],
    "-1,0": ["1 → 1 滚指", "2 → 2 滚指", "3 → 3 滚指"],
    "-1,-1": ["2 → 1", "3 → 2", "4 → 3"],
    "-1,-2": ["3 → 1", "4 → 2"],
    "-1,4": ["1 → 4"],
    "-1,3": ["1 → 4", "1 → 3"],
    "-1,2": ["1 → 3", "2 → 4"],
    "-2,2": ["1 → 3", "2 → 4"],
    "-2,1": ["1 → 2", "2 → 3", "3 → 4"],
    "-2,0": ["1 → 1 滚指", "2 → 2 滚指", "3 → 3 滚指"],
  };

  function getFingeringSuggestion(target, rStr, rFret) {
    const rawKey = `${target.s - rStr},${target.f - rFret}`;
    const list = FINGERING_ROTATIONS[rawKey];
    if (list && list.length) return list;
    const df = target.f - rFret;
    if (df === 0) return ["1 → 1 滚指", "2 → 2 滚指", "3 → 3 滚指"];
    if (df === 1) return ["1 → 2", "2 → 3", "3 → 4"];
    if (df === 2) return ["1 → 3", "2 → 4"];
    if (df === -1) return ["2 → 1", "3 → 2", "4 → 3"];
    if (df === -2) return ["3 → 1", "4 → 2"];
    return df > 0 ? ["1 → 4"] : ["4 → 1"];
  }

  /* ------------------------------------------------------------------
   * 4. Multi-Interval & Internalization Trainer (Chapter 4)
   *    Strict NO-SPOILER. Truly integrates all 3 internalization techniques:
   *      1) Descending focus: 1e -> 6E reverse traversal + Desc shapes only
   *      2) Multi-fingering drill: locks SAME shape until all ergonomic fingerings are played
   *      3) Silent root anchor (no-root-first): HIDES both R fret and target fret until reveal!
   * ------------------------------------------------------------------ */
  const ENHARMONIC_ROOTS = [
    ["C"], ["C#", "Db"], ["D"], ["Eb", "D#"], ["E"], ["F"],
    ["F#", "Gb"], ["G"], ["Ab", "G#"], ["A"], ["Bb", "A#"], ["B"],
  ];

  function displayRootLabel(pc, allowEnharmonic) {
    const opts = ENHARMONIC_ROOTS[pc] || [NOTE_NAMES[pc]];
    if (!allowEnharmonic || opts.length === 1) return opts[0];
    return opts[Math.floor(Math.random() * opts.length)];
  }

  function initMultiIntervalsTrainer(el) {
    if (!activeTrainerEl) activeTrainerEl = el;
    let activePreset = "nat-fixed";
    let group = "nat"; // nat | flat | all6
    let rootMode = "fixed"; // fixed | random
    let rootPc = 9; // A
    let currentRootName = "A";
    let shapeConstraint = "all"; // all | asc | desc | asc1 | asc2 | desc1 | desc2
    let strOrder = "low2high"; // low2high | high2low | random
    let findRootMode = "on"; // "on" (find R then target) | "silent" (silently anchor R without plucking or seeing R fret!)
    let fingerDrill = false; // when true: cycle all ergonomic fingerings on the SAME shape before next prompt!
    let hintComp = false;
    let avoidOpen = true;

    let curPrompt = null;
    let stringSeqIdx = 0;
    let phase = "root"; // "root" | "interval" | "done" | "finger-cycle"
    let fingerIdx = 0;
    let completed = 0;

    const presetBtns = el.querySelectorAll("[data-preset]");
    const presetDescEl = el.querySelector("[data-role='preset-desc']");
    const groupSel = el.querySelector("[data-role='group']");
    const rootModeSel = el.querySelector("[data-role='root-mode']");
    const rootSel = el.querySelector("[data-role='root-note']");
    const shapeSel = el.querySelector("[data-role='shape-filter']");
    const strOrderSel = el.querySelector("[data-role='str-order']");
    const findRootSel = el.querySelector("[data-role='find-root']");
    const fingerDrillChk = el.querySelector("[data-role='finger-drill']");
    const hintCompChk = el.querySelector("[data-role='hint-comp']");
    const avoidOpenChk = el.querySelector("[data-role='avoid-open']");
    const randRootBtn = el.querySelector("[data-role='rand-root']");
    const actionBtn = el.querySelector("[data-role='action']");
    const skipBtn = el.querySelector("[data-role='next']");
    const hearBtn = el.querySelector("[data-role='hear']");

    const contextEl = el.querySelector("[data-role='context']");
    const rootBadge = el.querySelector("[data-role='root-badge']");
    const ivBadge = el.querySelector("[data-role='iv-badge']");
    const cueEl = el.querySelector("[data-role='cue']");
    const fingerEl = el.querySelector("[data-role='finger-tip']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");

    const PRESET_CONFIGS = {
      "nat-fixed": {
        group: "nat", rootMode: "fixed", shape: "all", strOrder: "low2high", findRoot: "on", fingerDrill: false,
        desc: "阶段 ①：固定 1 个根音，按 6E→1e 顺序混练大调自然组（3 / 5 / 7），开口念出「根音 + 形状名」。",
      },
      "nat-rand": {
        group: "nat", rootMode: "random", shape: "asc1", strOrder: "random", findRoot: "on", fingerDrill: false,
        desc: "阶段 ②：随机根音（含 A#/Bb 等音），单形状限定（先练仅 Asc 1，无第 2 形状自动回退；熟后在下方切 Asc 2 / Desc 1 / Desc 2）。",
      },
      "flat-mix": {
        group: "flat", rootMode: "fixed", shape: "all", strOrder: "low2high", findRoot: "on", fingerDrill: false,
        desc: "阶段 ③：固定根音混练降音组（b3 / b5 / b7），熟后在下方切换随机根音，重点留意跨 2–3 弦补偿。",
      },
      "all6-mix": {
        group: "all6", rootMode: "random", shape: "all", strOrder: "random", findRoot: "on", fingerDrill: false,
        desc: "阶段 ④：全部 6 个基础和弦音 + 随机根音综合测试，打通四大七和弦全部骨架音。",
      },
      "tech-desc": {
        group: "all6", rootMode: "fixed", shape: "desc", strOrder: "high2low", findRoot: "on", fingerDrill: false,
        desc: "🔥 内化专练 1（下行形状）：从最细的 1e 弦反向往 6E 弦遍历，锁定只练下行形状（Desc 1 / 2），打破“只会往上爬”的惯性。",
      },
      "tech-finger": {
        group: "all6", rootMode: "fixed", shape: "all", strOrder: "low2high", findRoot: "on", fingerDrill: true,
        desc: "🖐 内化专练 2（同形多指法）：专门筛选可换指的形状，核对后先不换题，强迫你用 2–3 组不同手指轮流弹完同一形状再下一题！",
      },
      "tech-noroot": {
        group: "all6", rootMode: "random", shape: "all", strOrder: "random", findRoot: "silent", fingerDrill: false,
        desc: "👁 内化专练 3（默锚 R 直接弹）：出题不标根音品格、也不准拨响根音！眼睛在目标弦上默找 R，直接弹响目标和弦音，按空格一并核对。",
      },
    };

    function syncControlsFromState() {
      if (groupSel) groupSel.value = group;
      if (rootModeSel) rootModeSel.value = rootMode;
      if (shapeSel) shapeSel.value = shapeConstraint;
      if (strOrderSel) strOrderSel.value = strOrder;
      if (findRootSel) findRootSel.value = findRootMode;
      if (fingerDrillChk) fingerDrillChk.checked = fingerDrill;
      presetBtns.forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-preset") === activePreset);
      });
      const singleBar = el.querySelector("[data-role='single-shape-bar']");
      if (singleBar) {
        singleBar.style.display = activePreset === "nat-rand" ? "flex" : "none";
        singleBar.querySelectorAll("[data-quick-shape]").forEach((qb) => {
          qb.classList.toggle("active", qb.getAttribute("data-quick-shape") === shapeConstraint);
        });
      }
      if (presetDescEl) {
        const cfg = PRESET_CONFIGS[activePreset];
        presetDescEl.textContent = cfg ? cfg.desc : "自定义参数模式：可随时点上方预设一键回到标准训练方案。";
      }
    }

    function applyPreset(key) {
      const cfg = PRESET_CONFIGS[key];
      if (!cfg) return;
      activePreset = key;
      group = cfg.group;
      rootMode = cfg.rootMode;
      shapeConstraint = cfg.shape;
      strOrder = cfg.strOrder;
      findRootMode = cfg.findRoot;
      fingerDrill = cfg.fingerDrill;
      stringSeqIdx = 0;
      syncControlsFromState();
      pickPrompt();
      render();
      if (pacer.isRunning()) pacer.restartCycle();
    }

    function getIntervalPool() {
      if (group === "nat") return ["3", "5", "7"];
      if (group === "flat") return ["b3", "b5", "b7"];
      return ["3", "5", "7", "b3", "b5", "b7"];
    }

    function filterTargetsForConstraint(allTargets) {
      if (!allTargets.length) return [];
      if (shapeConstraint === "all") return allTargets;
      if (shapeConstraint === "asc") return allTargets.filter((t) => t.dir === "asc");
      if (shapeConstraint === "desc") return allTargets.filter((t) => t.dir === "desc");
      const exact = allTargets.filter((t) => t.shapeId === shapeConstraint);
      if (exact.length) return exact;
      const dir = shapeConstraint.startsWith("asc") ? "asc" : "desc";
      const sameDir = allTargets.filter((t) => t.dir === dir);
      return sameDir.length ? sameDir : [];
    }

    function pickPrompt() {
      const pool = getIntervalPool();
      const strings = strOrder === "high2low" ? [5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5];

      for (let attempt = 0; attempt < 36; attempt++) {
        if (rootMode === "random") {
          let n = Math.floor(Math.random() * 12);
          if (n === rootPc) n = (n + 5) % 12;
          rootPc = n;
          currentRootName = displayRootLabel(rootPc, true);
        } else {
          currentRootName = NOTE_NAMES[rootPc];
        }

        const rStr = strOrder === "random"
          ? Math.floor(Math.random() * 6)
          : strings[stringSeqIdx % 6];
        if (strOrder !== "random") stringSeqIdx = (stringSeqIdx + 1) % 6;

        const minF = avoidOpen ? 1 : 0;
        const prefLo = avoidOpen ? 2 : 0;
        const rFret = findRootFretOnString(rStr, rootPc, prefLo, 11);
        if (rFret < minF) continue;

        const ivTries = shuffleArr(pool);
        for (const iv of ivTries) {
          const allT = FB.computeShapeTargets(rStr, rFret, iv, "all", minF, 15);
          let matched = filterTargetsForConstraint(allT);
          if (fingerDrill) {
            matched = matched.filter((t) => getFingeringSuggestion(t, rStr, rFret).length >= 2);
          }
          if (matched.length) {
            const target = matched[Math.floor(Math.random() * matched.length)];
            const fingers = getFingeringSuggestion(target, rStr, rFret);
            curPrompt = {
              rStr,
              rFret,
              rootPc,
              rootName: currentRootName,
              iv,
              target,
              fingers,
              fallbackUsed: Boolean(shapeConstraint.match(/^(asc|desc)[12]$/)) && target.shapeId !== shapeConstraint,
            };
            fingerIdx = 0;
            phase = findRootMode === "silent" ? "interval" : (fingerDrill ? "interval" : "root");
            return;
          }
        }
      }

      // Guaranteed fallback
      const rStr = 1;
      const rFret = findRootFretOnString(rStr, rootPc, 2, 11);
      const t = FB.computeShapeTargets(rStr, rFret, "3", "asc2", 1, 15)[0] || FB.computeShapeTargets(rStr, rFret, pool[0], "all", 1, 15)[0];
      curPrompt = {
        rStr,
        rFret,
        rootPc,
        rootName: currentRootName,
        iv: t.interval,
        target: t,
        fingers: getFingeringSuggestion(t, rStr, rFret),
        fallbackUsed: false,
      };
      fingerIdx = 0;
      phase = findRootMode === "silent" ? "interval" : (fingerDrill ? "interval" : "root");
    }

    const pacer = createBeatPacer(el, {
      onRevealBeat: () => {
        if (phase === "interval") {
          phase = "done";
          completed++;
          render();
        }
      },
      onCycleEnd: () => {
        if (phase === "root") {
          phase = "interval";
          render();
        } else if (phase === "done" && fingerDrill && curPrompt && fingerIdx + 1 < curPrompt.fingers.length) {
          fingerIdx++;
          completed++;
          render();
        } else {
          pickPrompt();
          render();
        }
      },
    });

    function advanceByUser() {
      if (phase === "root") {
        phase = "interval";
        render();
      } else if (phase === "interval") {
        phase = "done";
        completed++;
        render();
      } else if (phase === "done" && fingerDrill && curPrompt && fingerIdx + 1 < curPrompt.fingers.length) {
        fingerIdx++;
        completed++;
        render();
        if (pacer.isRunning()) pacer.restartCycle();
      } else {
        pickPrompt();
        render();
        if (pacer.isRunning()) pacer.restartCycle();
      }
    }

    function render() {
      if (!curPrompt) pickPrompt();
      const p = curPrompt;
      const t = p.target;
      const strLabel = FB.STRING_LABELS[p.rStr];
      const targetNote = FB.noteNameAt(t.s, t.f);
      const modeText = strOrder === "high2low" ? "1e→6E 反向" : strOrder === "low2high" ? "6E→1e 正序" : "随机弦";
      const rootText = rootMode === "random" ? `随机根音：${p.rootName}` : `固定根音：${p.rootName}`;

      if (rootSel) rootSel.style.display = rootMode === "fixed" ? "" : "none";
      if (randRootBtn) randRootBtn.style.display = rootMode === "fixed" ? "" : "none";

      contextEl && (contextEl.textContent = `${rootText} · 锚点弦：${strLabel} · ${modeText}`);

      if (rootBadge) {
        if (findRootMode === "silent") {
          rootBadge.innerHTML = `R<small>${phase === "done" ? p.rootName + " 默锚" : "默找 " + p.rootName + " · 不弹"}</small>`;
          rootBadge.className = "solo-badge " + (phase === "done" ? "done" : "pending");
        } else {
          rootBadge.innerHTML = `R<small>${phase === "root" ? "找根音 " + p.rootName : "锚点 R"}</small>`;
          rootBadge.className = "solo-badge " + (phase === "root" ? "active" : "done");
        }
      }

      if (ivBadge) {
        const shapeShort = (t.label || "").replace(/\s*\(.*\)/, "").trim();
        ivBadge.innerHTML = `${p.iv}<small>${phase === "done" ? targetNote + " · " + shapeShort : shapeShort}</small>`;
        ivBadge.className = "solo-badge " + (phase === "done" ? "hit" : phase === "interval" ? "active" : "pending");
      }

      if (cueEl) {
        const compMsg = t.compensated
          ? `跨 2–3 断层补偿（${t.comp > 0 ? "上行 +1 品" : "下行 -1 品"}）`
          : "原型无补偿";

        if (phase === "root") {
          cueEl.textContent = `Step 1：先在 ${strLabel} 弦找到并弹响根音 ${p.rootName}（位置已隐藏）`;
          cueEl.className = "solo-cue";
        } else if (phase === "interval") {
          const hint = hintComp ? (t.compensated ? "（提示：需跨 2–3 弦补偿）" : "（提示：不需补偿）") : "";
          const fbNote = p.fallbackUsed ? " · 本音程无第 2 形状，已回退唯一形状" : "";
          if (findRootMode === "silent") {
            cueEl.textContent = `默锚直出：眼睛在 ${strLabel} 弦默定位根音 ${p.rootName}（千万不要弹响它！），直接弹出「${p.iv} · ${t.label}」${hint}${fbNote}`;
          } else if (fingerDrill) {
            cueEl.textContent = `多指法第 1 遍：用【${p.fingers[0]} 指】弹响「${p.iv} · ${t.label}」${hint}（答案已隐藏）`;
          } else {
            cueEl.textContent = `Step 2：大声念出「${p.iv}, ${t.label}」并在琴上弹响${hint}${fbNote}（答案已隐藏）`;
          }
          cueEl.className = "solo-cue" + (hintComp && t.compensated ? " comp" : "");
        } else {
          if (fingerDrill && fingerIdx > 0) {
            cueEl.textContent = `保持同一形状！现在换用第 ${fingerIdx + 1}/${p.fingers.length} 组指法【${p.fingers[fingerIdx]} 指】再弹一遍（${FB.STRING_LABELS[t.s]}弦${t.f}品 · ${targetNote}）`;
          } else if (findRootMode === "silent") {
            cueEl.textContent = `核对：默锚点 ${p.rootName}（${strLabel}弦${p.rFret}品，只看不弹）→ ${p.iv}（${t.label}，${compMsg}）= ${FB.STRING_LABELS[t.s]}弦${t.f}品（${targetNote}）`;
          } else {
            cueEl.textContent = `核对：${p.rootName} 的 ${p.iv}（${t.label}，${compMsg}）→ ${FB.STRING_LABELS[t.s]} 弦 ${t.f} 品（${targetNote}）`;
          }
          cueEl.className = "solo-cue" + (t.compensated ? " comp" : "");
        }
      }

      if (fingerEl) {
        if (fingerDrill && p.fingers.length >= 2) {
          fingerEl.style.display = "block";
          const chips = p.fingers.map((fStr, idx) => {
            const isCur = idx === fingerIdx;
            const isDone = phase === "done" && idx < fingerIdx;
            const cls = isDone ? "chord-chip done" : isCur ? "chord-chip current" : "chord-chip";
            const prefix = isDone ? "✓ " : isCur ? "👉 " : "";
            return `<span class="${cls}">${prefix}指法 ${idx + 1}：${fStr}</span>`;
          }).join("");
          fingerEl.innerHTML =
            `<div style="font-size:12px; color:var(--text-muted); margin-bottom:6px;">左手编号：按根音 R 的手指 → 按目标音的手指（1食 / 2中 / 3无名 / 4小指）</div>` +
            `<div style="display:flex; justify-content:center; gap:8px; flex-wrap:wrap;">${chips}</div>`;
        } else {
          fingerEl.style.display = "none";
        }
      }

      if (actionBtn) {
        if (phase === "root") actionBtn.textContent = "显示锚点 R 并进入 Step 2（空格）→";
        else if (phase === "interval") actionBtn.textContent = "核对答案（空格）→";
        else if (fingerDrill && fingerIdx + 1 < p.fingers.length) actionBtn.textContent = `换下一组指法：${p.fingers[fingerIdx + 1]}（空格）→`;
        else actionBtn.textContent = "下一题（空格）→";
      }

      statsEl && (statsEl.textContent = `本轮已完成：${completed} 次 · 点击此区域后可按空格推进`);

      const markers = [];
      const lines = [];
      // STRICT NO-SPOILER:
      // - In "silent" mode, DO NOT show R until phase === "done"!
      // - In "on" mode, show R in phase "interval" and "done"
      if ((findRootMode !== "silent" && (phase === "interval" || phase === "done")) || (findRootMode === "silent" && phase === "done")) {
        markers.push({ s: p.rStr, f: p.rFret, kind: "root", label: "R" });
      }
      if (phase === "done") {
        markers.push({ s: t.s, f: t.f, kind: t.compensated ? "comp" : "ok", label: p.iv });
        lines.push({ s1: p.rStr, f1: p.rFret, s2: t.s, f2: t.f, compensated: t.compensated });
      }

      const showStringHintZone = phase === "root" || (findRootMode === "silent" && phase === "interval");
      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        showGBBand: true,
        zone: showStringHintZone ? { strMin: p.rStr, strMax: p.rStr, fretMin: avoidOpen ? 1 : 0, fretMax: 15 } : null,
        markers,
        lines,
      });
    }

    presetBtns.forEach((btn) => {
      btn.addEventListener("click", () => applyPreset(btn.getAttribute("data-preset")));
    });

    el.querySelectorAll("[data-quick-shape]").forEach((qb) => {
      qb.addEventListener("click", () => {
        shapeConstraint = qb.getAttribute("data-quick-shape");
        syncControlsFromState();
        pickPrompt();
        render();
        if (pacer.isRunning()) pacer.restartCycle();
      });
    });

    function markCustom() {
      activePreset = "custom";
      syncControlsFromState();
    }

    groupSel && groupSel.addEventListener("change", () => { group = groupSel.value; markCustom(); pickPrompt(); render(); });
    rootModeSel && rootModeSel.addEventListener("change", () => { rootMode = rootModeSel.value; markCustom(); pickPrompt(); render(); });
    rootSel && rootSel.addEventListener("change", () => { rootPc = Number(rootSel.value); pickPrompt(); render(); });
    shapeSel && shapeSel.addEventListener("change", () => { shapeConstraint = shapeSel.value; markCustom(); pickPrompt(); render(); });
    strOrderSel && strOrderSel.addEventListener("change", () => { strOrder = strOrderSel.value; stringSeqIdx = 0; markCustom(); pickPrompt(); render(); });
    findRootSel && findRootSel.addEventListener("change", () => {
      findRootMode = findRootSel.value;
      markCustom();
      phase = findRootMode === "silent" ? "interval" : (fingerDrill ? "interval" : "root");
      render();
    });
    fingerDrillChk && fingerDrillChk.addEventListener("change", () => {
      fingerDrill = fingerDrillChk.checked;
      markCustom();
      pickPrompt();
      render();
    });
    hintCompChk && hintCompChk.addEventListener("change", () => { hintComp = hintCompChk.checked; render(); });
    avoidOpenChk && avoidOpenChk.addEventListener("change", () => { avoidOpen = avoidOpenChk.checked; pickPrompt(); render(); });
    randRootBtn && randRootBtn.addEventListener("click", () => {
      rootPc = Math.floor(Math.random() * 12);
      if (rootSel) rootSel.value = String(rootPc);
      pickPrompt();
      render();
    });
    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    skipBtn && skipBtn.addEventListener("click", () => { pickPrompt(); render(); if (pacer.isRunning()) pacer.restartCycle(); });
    hearBtn && hearBtn.addEventListener("click", () => {
      if (!curPrompt) return;
      const rMidi = FB.STRING_OPEN_MIDI[curPrompt.rStr] + curPrompt.rFret;
      const tMidi = FB.STRING_OPEN_MIDI[curPrompt.target.s] + curPrompt.target.f;
      if (findRootMode === "silent") {
        playMidiTone(tMidi, 0, 0.75);
      } else {
        playMidiTone(rMidi, 0, 0.5);
        playMidiTone(tMidi, 0.48, 0.72);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) {
        if (activeTrainerEl === el) {
          e.preventDefault();
          advanceByUser();
        }
      }
    });

    syncControlsFromState();
    pickPrompt();
    render();
  }

  /* ------------------------------------------------------------------
   * 5. Real-Time Arpeggio Builder Trainer (Chapter 5)
   *    Two modes:
   *      - "chain": 1-octave arpeggio from R/3/5/7 (Forward/Reverse) & starting finger 1-4
   *      - "flex":  Pathway flexibility drill, exhausting Asc1/Asc2/Desc1/Desc2 from R
   *    Strict no-spoiler step-by-step reveal!
   * ------------------------------------------------------------------ */
  function initArpeggioTrainer(el) {
    if (!activeTrainerEl) activeTrainerEl = el;
    let mode = "chain"; // chain | flex
    let chordType = "maj7";
    let rootPc = 0; // C
    let startSlot = "R"; // R | 3 | 5 | 7
    let direction = "asc"; // asc | desc
    let startFinger = 1; // 1..4
    let showAllMap = false; // default FALSE (strict no-spoiler!)

    let seqSteps = []; // array of step objects
    let stepIdx = 0;
    let revealedCount = 0; // how many notes revealed in current sequence (chain mode)
    let flexRevealed = false;
    let anchorRoot = null;
    let completed = 0;

    const presetBtns = el.querySelectorAll("[data-preset]");
    const modeSel = el.querySelector("[data-role='arp-mode']");
    const chordSel = el.querySelector("[data-role='chord-type']");
    const rootSel = el.querySelector("[data-role='root-note']");
    const startSel = el.querySelector("[data-role='start-tone']");
    const dirSel = el.querySelector("[data-role='direction']");
    const fingerSel = el.querySelector("[data-role='start-finger']");
    const showAllChk = el.querySelector("[data-role='show-all']");
    const actionBtn = el.querySelector("[data-role='action']");
    const resetBtn = el.querySelector("[data-role='reset']");
    const hearBtn = el.querySelector("[data-role='hear']");

    const CH5_PRESETS = {
      "a1": { mode: "chain", chord: "maj7", root: 0, start: "R", dir: "asc", finger: 1 },
      "a2": { mode: "chain", chord: "maj7", root: 0, start: "R", dir: "asc", finger: 2 },
      "a3": { mode: "chain", chord: "maj7", root: 0, start: "3", dir: "asc", finger: 1 },
      "a4": { mode: "flex", chord: "maj7", root: 9, start: "R", dir: "asc", finger: 1 },
      "a5": { mode: "flex", chord: "maj7", root: 9, start: "R", dir: "desc", finger: 1 },
      "a6": { mode: "chain", chord: "min7", root: 0, start: "R", dir: "asc", finger: 1 },
    };

    function applyCh5Preset(key) {
      const cfg = CH5_PRESETS[key];
      if (!cfg) return;
      mode = cfg.mode;
      chordType = cfg.chord;
      rootPc = cfg.root;
      startSlot = cfg.start;
      direction = cfg.dir;
      startFinger = cfg.finger;
      if (modeSel) modeSel.value = mode;
      if (chordSel) chordSel.value = chordType;
      if (rootSel) rootSel.value = String(rootPc);
      if (startSel) startSel.value = startSlot;
      if (dirSel) dirSel.value = direction;
      if (fingerSel) fingerSel.value = String(startFinger);
      presetBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-preset") === key));
      rebuild();
      render();
      if (pacer.isRunning()) pacer.restartCycle();
    }

    presetBtns.forEach((b) => b.addEventListener("click", () => applyCh5Preset(b.getAttribute("data-preset"))));

    const contextEl = el.querySelector("[data-role='context']");
    const badgesEl = el.querySelector("[data-role='badges']");
    const cueEl = el.querySelector("[data-role='cue']");
    const tipEl = el.querySelector("[data-role='chain-tip']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");

    function findCandidatesForPc(pc, minFret = 1, maxFret = 15) {
      const list = [];
      for (let s = 0; s <= 5; s++) {
        for (let f = minFret; f <= maxFret; f++) {
          if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === pc) {
            list.push({ s, f, midi: FB.STRING_OPEN_MIDI[s] + f });
          }
        }
      }
      return list;
    }

    function pickBestNextPosition(prev, midi, preferLeft, preferRight, startFretRef) {
      let best = null;
      let bestScore = 1e9;
      for (let s = 0; s <= 5; s++) {
        const f = midi - FB.STRING_OPEN_MIDI[s];
        if (f < 1 || f > 15) continue;
        const df = f - prev.f;
        const ds = s - prev.s;
        // Stay comfortably anchored in the starting hand-position box (prevent horizontal drift!)
        let score = Math.abs(df) * 1.0 + Math.abs(f - startFretRef) * 1.35 + Math.abs(ds) * 1.6;
        if (Math.abs(ds) > 2) score += 20;
        if (Math.abs(df) > 4) score += 8 + (Math.abs(df) - 4) * 3;
        // 1st-finger start stays on or to the right of starting fret!
        if (preferRight && f < startFretRef) score += 12;
        if (preferLeft && f > startFretRef + 1) score += 10;
        if (s === prev.s && f === prev.f) score += 4;
        if (score < bestScore) {
          bestScore = score;
          best = { s, f, midi };
        }
      }
      return best;
    }

    function buildChainSequence() {
      const def = CHORD_DEFS[chordType];
      const degs = def.degrees;
      const sIdx = Math.max(0, degs.findIndex((d) => d.slot === startSlot));
      const isAsc = direction === "asc";

      // Determine starting root anchor position based on starting finger (mirrors #28-#33)
      // Pick low strings for asc, upper strings for desc
      let startStr = isAsc ? (startFinger <= 2 ? 0 : 1) : (startFinger <= 2 ? 4 : 5);
      let prefLo = startFinger === 1 ? 5 : startFinger === 2 ? 7 : startFinger === 3 ? 6 : 8;
      if (isAsc && rootPc === 0 && startSlot === "R") {
        // Classic C example from #28: 6E fret 8 (finger 2/4) or 5A fret 3 (finger 1)
        if (startFinger === 1) { startStr = 1; prefLo = 2; }
        else if (startFinger === 2) { startStr = 0; prefLo = 7; }
        else if (startFinger === 3) { startStr = 0; prefLo = 7; }
        else { startStr = 0; prefLo = 7; }
      }
      const startDeg = degs[sIdx];
      const startPc = (rootPc + startDeg.semis) % 12;
      let startFret = findRootFretOnString(startStr, startPc, prefLo, prefLo + 4);
      if (startFret < 1) startFret = findRootFretOnString(isAsc ? 1 : 4, startPc, 2, 12);
      const startPos = { s: startStr, f: startFret, midi: FB.STRING_OPEN_MIDI[startStr] + startFret };

      // Build ordered 5-note MIDI sequence across 1 octave
      const items = [];
      for (let k = 0; k < 5; k++) {
        const dIdx = isAsc ? (sIdx + k) % 4 : (sIdx - k + 8) % 4;
        const deg = degs[dIdx];
        let midi;
        if (k === 0) {
          midi = startPos.midi;
        } else {
          const prevMidi = items[k - 1].midi;
          let delta = (deg.semis - (prevMidi - rootPc + 120) % 12 + 12) % 12;
          if (isAsc) {
            midi = prevMidi + (delta === 0 ? 12 : delta);
          } else {
            const down = (12 - delta) % 12;
            midi = prevMidi - (down === 0 ? 12 : down);
          }
        }
        items.push({ deg, midi });
      }

      // Compute playable fret positions with finger-position bias
      const preferRight = startFinger === 1;
      const preferLeft = startFinger === 4;
      const placed = [];
      items.forEach((it, idx) => {
        if (idx === 0) {
          placed.push({ ...startPos, deg: it.deg });
        } else {
          const next = pickBestNextPosition(placed[idx - 1], it.midi, preferLeft, preferRight, startPos.f);
          if (next) placed.push({ ...next, deg: it.deg });
          else {
            // fallback octave shift
            const alt = findCandidatesForPc(it.midi % 12, 1, 15).sort((a, b) => Math.abs(a.f - placed[idx - 1].f) - Math.abs(b.f - placed[idx - 1].f))[0];
            placed.push({ ...alt, deg: it.deg });
          }
        }
      });

      // Pick primary visual Root anchor:
      // - For R->R, ALWAYS anchor on the STARTING root placed[0] (all 3/5/7 are asc or desc from it!)
      // - For 3->3 / 5->5 / 7->7, prefer the root nearest the starting notes
      const rootCands = findCandidatesForPc(rootPc, 1, 15);
      const midF = placed.reduce((sum, p) => sum + p.f, 0) / placed.length;
      const midS = placed.reduce((sum, p) => sum + p.s, 0) / placed.length;
      rootCands.sort((a, b) => (Math.abs(a.f - midF) + Math.abs(a.s - midS) * 1.5) - (Math.abs(b.f - midF) + Math.abs(b.s - midS) * 1.5));
      if (startSlot === "R") {
        anchorRoot = { s: placed[0].s, f: placed[0].f, midi: placed[0].midi };
      } else {
        const inSeqR = placed.find((p) => p.deg.iv === "R");
        anchorRoot = inSeqR ? { s: inSeqR.s, f: inSeqR.f, midi: inSeqR.midi } : rootCands[0];
      }

      // Annotate each note with shape relation, strictly prioritizing anchorRoot!
      const orderedRoots = [anchorRoot, ...rootCands.filter((r) => !(r.s === anchorRoot.s && r.f === anchorRoot.f))];
      seqSteps = placed.map((p, idx) => {
        if (p.deg.iv === "R") {
          return {
            ...p,
            idx,
            iv: "R",
            shapeLabel: idx === 0 ? `起点根音（${startFinger} 指起手）` : "到达新八度根音 R（切换锚点）",
            anchor: p,
            compensated: false,
            comp: 0,
          };
        }
        let bestRel = null;
        for (const r of orderedRoots) {
          const hits = FB.computeShapeTargets(r.s, r.f, p.deg.iv, "all", 0, 15);
          const match = hits.find((h) => h.s === p.s && h.f === p.f);
          if (match) {
            bestRel = { anchor: r, match };
            break;
          }
        }
        return {
          ...p,
          idx,
          iv: p.deg.iv,
          shapeLabel: bestRel ? bestRel.match.label : "就近连接",
          anchor: bestRel ? bestRel.anchor : anchorRoot,
          compensated: bestRel ? bestRel.match.compensated : false,
          comp: bestRel ? bestRel.match.comp : 0,
        };
      });

      // Keep the very first note's anchor as the displayed starting R if startSlot !== R
      revealedCount = 0;
      stepIdx = 0;
    }

    function buildFlexSequence() {
      const def = CHORD_DEFS[chordType];
      const ivs = direction === "asc"
        ? def.degrees.slice(1).map((d) => d.iv)
        : def.degrees.slice(1).reverse().map((d) => d.iv);

      // Anchor on low E (or high e for descending)
      const rStr = direction === "asc" ? 0 : 5;
      let rFret = findRootFretOnString(rStr, rootPc, 3, 11);
      if (rFret < 1) rFret = findRootFretOnString(direction === "asc" ? 1 : 4, rootPc, 3, 11);
      anchorRoot = { s: rStr, f: rFret, midi: FB.STRING_OPEN_MIDI[rStr] + rFret };

      const list = [];
      ivs.forEach((iv) => {
        const targets = FB.computeShapeTargets(anchorRoot.s, anchorRoot.f, iv, "all", 1, 15)
          .filter((t) => t.dir === direction);
        targets.forEach((t) => {
          list.push({
            s: t.s,
            f: t.f,
            midi: FB.STRING_OPEN_MIDI[t.s] + t.f,
            iv,
            shapeLabel: t.label,
            anchor: anchorRoot,
            compensated: t.compensated,
            comp: t.comp,
          });
        });
      });

      // If few shapes on chosen outer string, also add one octave-shifted root anchor so learner gets full flexibility set (#34)
      const nextStr = direction === "asc" ? 2 : 3;
      const rFret2 = findRootFretOnString(nextStr, rootPc, Math.max(1, rFret - 1), Math.min(13, rFret + 4));
      if (rFret2 >= 1) {
        const a2 = { s: nextStr, f: rFret2, midi: FB.STRING_OPEN_MIDI[nextStr] + rFret2 };
        ivs.forEach((iv) => {
          const targets = FB.computeShapeTargets(a2.s, a2.f, iv, "all", 1, 15).filter((t) => t.dir === direction);
          targets.forEach((t) => {
            list.push({
              s: t.s,
              f: t.f,
              midi: FB.STRING_OPEN_MIDI[t.s] + t.f,
              iv,
              shapeLabel: t.label,
              anchor: a2,
              compensated: t.compensated,
              comp: t.comp,
            });
          });
        });
      }

      seqSteps = list;
      stepIdx = 0;
      flexRevealed = false;
    }

    function rebuild() {
      if (mode === "chain") buildChainSequence();
      else buildFlexSequence();
    }

    const pacer = createBeatPacer(el, {
      onRevealBeat: () => {
        if (mode === "chain") {
          if (revealedCount < seqSteps.length) {
            revealedCount++;
            render();
          }
        } else if (!flexRevealed) {
          flexRevealed = true;
          completed++;
          render();
        }
      },
      onCycleEnd: () => {
        if (mode === "chain") {
          if (revealedCount >= seqSteps.length) {
            completed++;
            revealedCount = 1;
          } else {
            revealedCount = Math.min(seqSteps.length, revealedCount + 1);
          }
          render();
        } else {
          stepIdx = (stepIdx + 1) % seqSteps.length;
          flexRevealed = false;
          render();
        }
      },
    });

    function advanceByUser() {
      if (mode === "chain") {
        if (revealedCount < seqSteps.length) {
          revealedCount++;
          if (revealedCount === seqSteps.length) completed++;
          render();
        } else {
          revealedCount = 0;
          render();
        }
      } else {
        if (!flexRevealed) {
          flexRevealed = true;
          completed++;
          render();
        } else {
          stepIdx = (stepIdx + 1) % seqSteps.length;
          flexRevealed = false;
          render();
        }
      }
      if (pacer.isRunning()) pacer.restartCycle();
    }

    function render() {
      const def = CHORD_DEFS[chordType];
      const rootName = NOTE_NAMES[rootPc];
      const isChain = mode === "chain";

      if (startSel) startSel.style.display = isChain ? "" : "none";
      if (fingerSel) fingerSel.style.display = isChain ? "" : "none";

      if (isChain) {
        const dirText = direction === "asc" ? "Forward 上行" : "Reverse 下行";
        contextEl && (contextEl.textContent = `${rootName}${def.suffix} · ${startSlot}→${startSlot}（${dirText}）· ${startFinger} 指起手`);

        // Step badges
        if (badgesEl) {
          badgesEl.innerHTML = "";
          seqSteps.forEach((st, i) => {
            const b = document.createElement("div");
            let cls = "solo-badge ";
            if (showAllMap || i < revealedCount) cls += i === revealedCount - 1 && !showAllMap ? "hit" : "done";
            else if (i === revealedCount) cls += "active";
            else cls += "pending";
            b.className = cls;
            const sub = (showAllMap || i < revealedCount) ? `${FB.STRING_LABELS[st.s]}·${st.f}` : (i === revealedCount ? "找此音" : "待练");
            b.innerHTML = `${st.iv}<small>${sub}</small>`;
            badgesEl.appendChild(b);
          });
        }

        const nextStep = seqSteps[Math.min(revealedCount, seqSteps.length - 1)];
        const prevStep = revealedCount > 0 ? seqSteps[revealedCount - 1] : null;
        if (cueEl) {
          if (showAllMap) {
            cueEl.textContent = `路线总览：已显示 ${rootName}${def.suffix} 全部 5 音及参考锚点 R。关闭上方「查看完整路线图」即可防剧透考核。`;
            cueEl.className = "solo-cue";
          } else if (revealedCount === 0) {
            const rHint = startSlot === "R" ? `在 ${FB.STRING_LABELS[nextStep.s]} 弦附近找到根音 ${rootName}，准备 ${startFinger} 指起手` : `眼睛盯住蓝色锚点 R（不拨弦！），直接寻找起始音 ${nextStep.iv}（${nextStep.shapeLabel}）`;
            cueEl.textContent = `准备开始：${rHint}`;
            cueEl.className = "solo-cue";
          } else if (revealedCount < seqSteps.length) {
            const compTxt = prevStep.compensated ? ` · 需跨 2–3 弦补偿（${prevStep.comp > 0 ? "+1" : "-1"}）` : "";
            const shapeInfo = prevStep.iv === "R" ? prevStep.shapeLabel : `两点形状：${prevStep.shapeLabel}${compTxt}`;
            cueEl.textContent = `已揭晓第 ${revealedCount} 音：${prevStep.iv}（${FB.STRING_LABELS[prevStep.s]}弦${prevStep.f}品 · ${shapeInfo}）→ 下一步从锚点 R 找：${nextStep.iv}`;
            cueEl.className = "solo-cue" + (prevStep.compensated ? " comp" : "");
          } else {
            const last = seqSteps[seqSteps.length - 1];
            const compTxt = last.compensated ? ` · 跨 2–3 弦补偿` : "";
            cueEl.textContent = `✅ 末音 ${last.iv}（${FB.STRING_LABELS[last.s]}弦${last.f}品 · ${last.shapeLabel}${compTxt}）完成！按空格重新隐藏重练，或切换上方预设。`;
            cueEl.className = "solo-cue";
          }
        }

        if (tipEl) {
          const tips = {
            "R": "串联秘诀：1 指起步的 R→R 往往落在 2 指，紧接着无缝接 2 指起步的 R→R（落到 4 指）！始终锚定起步 R，不重复拨弦。",
            "3": "关键突破：这是第一次「不先弹根音」！心里钉住 R，到达末尾高八度 3 时，立刻把视觉锚点切换到上方新的 R。",
            "5": "多路线提示：因为 5 度有 2 个上行形状（Asc 1/2），每个手指都能衍生出 2 条不同指型路径，短练防脑累！",
            "7": "双重视角秘诀：大七度既能看作上方根音左侧 1 品（Desc 1），也能看作下方根音的 Asc 1！",
          };
          tipEl.textContent = tips[startSlot] || "";
        }

        if (actionBtn) {
          actionBtn.textContent = revealedCount >= seqSteps.length ? "隐藏并重练此条（空格）" : `揭晓第 ${revealedCount + 1} / ${seqSteps.length} 音（空格）→`;
        }

        // Markers: always show anchorRoot subtly when startSlot !== "R", plus revealed notes
        const markers = [];
        const lines = [];
        const limit = showAllMap ? seqSteps.length : revealedCount;
        if (anchorRoot && (startSlot !== "R" || limit === 0)) {
          markers.push({ s: anchorRoot.s, f: anchorRoot.f, kind: "root", label: "R" });
        }
        for (let i = 0; i < limit; i++) {
          const st = seqSteps[i];
          const isAnchor = st.iv === "R";
          markers.push({
            s: st.s,
            f: st.f,
            kind: isAnchor ? "root" : st.compensated ? "comp" : "ok",
            label: `${st.iv}`,
          });
          // Always draw the two-point sightline from anchor R to this note so the learner sees the shape!
          if (!isAnchor && st.anchor) {
            lines.push({ s1: st.anchor.s, f1: st.anchor.f, s2: st.s, f2: st.f, compensated: st.compensated });
          }
        }

        statsEl && (statsEl.textContent = `已完成完整琶音：${completed} 条 · 提醒：C/F/G 各练熟后切换 Min7 / Dom7 / m7b5`);

        FB.renderHorizontalFretboard(boardEl, {
          minFret: 0,
          maxFret: 15,
          showGBBand: true,
          markers,
          lines,
        });
      } else {
        // Flexibility mode
        const st = seqSteps[stepIdx % seqSteps.length];
        if (!st) return;
        const dirText = direction === "asc" ? "上行穷尽" : "下行穷尽";
        contextEl && (contextEl.textContent = `${rootName}${def.suffix} · 路径灵活性练习（${dirText}）· 第 ${(stepIdx % seqSteps.length) + 1} / ${seqSteps.length} 步`);

        if (badgesEl) {
          badgesEl.innerHTML = "";
          const b1 = document.createElement("div");
          b1.className = "solo-badge done";
          b1.innerHTML = `R<small>每次回 R</small>`;
          const b2 = document.createElement("div");
          b2.className = "solo-badge " + (flexRevealed ? "hit" : "active");
          b2.innerHTML = `${st.iv}<small>${(st.shapeLabel || "").replace(/\s*\(.*\)/, "").trim()}</small>`;
          badgesEl.appendChild(b1);
          badgesEl.appendChild(b2);
        }

        if (cueEl) {
          const isShown = showAllMap || flexRevealed;
          if (!isShown) {
            cueEl.textContent = `从蓝色锚点 R 出发，弹响「${st.iv} · ${st.shapeLabel}」（答案已隐藏，顺带听辨音程色彩！）`;
            cueEl.className = "solo-cue";
          } else {
            const compTxt = st.compensated ? ` · 跨 G–B 补偿（${st.comp > 0 ? "+1" : "-1"} 品）` : " · 无补偿";
            cueEl.textContent = `核对：${st.shapeLabel}${compTxt} → ${FB.STRING_LABELS[st.s]} 弦 ${st.f} 品（${FB.noteNameAt(st.s, st.f)}）`;
            cueEl.className = "solo-cue" + (st.compensated ? " comp" : "");
          }
        }
        if (tipEl) {
          tipEl.textContent = "训练重点：每次弹完必须回到根音 R，再去找下一个形状！把每个音程的 Asc 1/2 或 Desc 1/2 全部榨干。";
        }
        if (actionBtn) {
          actionBtn.textContent = flexRevealed ? "下一组形状（空格）→" : "显示目标位置核对（空格）→";
        }

        const markers = [{ s: st.anchor.s, f: st.anchor.f, kind: "root", label: "R" }];
        const lines = [];
        if (showAllMap || flexRevealed) {
          markers.push({ s: st.s, f: st.f, kind: st.compensated ? "comp" : "ok", label: st.iv });
          lines.push({ s1: st.anchor.s, f1: st.anchor.f, s2: st.s, f2: st.f, compensated: st.compensated });
        }

        statsEl && (statsEl.textContent = `已完成形状核对：${completed} 次`);

        FB.renderHorizontalFretboard(boardEl, {
          minFret: 0,
          maxFret: 15,
          showGBBand: true,
          markers,
          lines,
        });
      }
    }

    modeSel && modeSel.addEventListener("change", () => { mode = modeSel.value; rebuild(); render(); });
    chordSel && chordSel.addEventListener("change", () => { chordType = chordSel.value; rebuild(); render(); });
    rootSel && rootSel.addEventListener("change", () => { rootPc = Number(rootSel.value); rebuild(); render(); });
    startSel && startSel.addEventListener("change", () => { startSlot = startSel.value; rebuild(); render(); });
    dirSel && dirSel.addEventListener("change", () => { direction = dirSel.value; rebuild(); render(); });
    fingerSel && fingerSel.addEventListener("change", () => { startFinger = Number(fingerSel.value); rebuild(); render(); });
    showAllChk && showAllChk.addEventListener("change", () => { showAllMap = showAllChk.checked; render(); });
    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    resetBtn && resetBtn.addEventListener("click", () => { revealedCount = 0; stepIdx = 0; flexRevealed = false; render(); });
    hearBtn && hearBtn.addEventListener("click", () => {
      if (mode === "chain") {
        seqSteps.forEach((st, i) => playMidiTone(st.midi, i * 0.36, 0.45));
      } else {
        const st = seqSteps[stepIdx % seqSteps.length];
        if (!st) return;
        playMidiTone(st.anchor.midi, 0, 0.45);
        playMidiTone(st.midi, 0.42, 0.65);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) {
        if (activeTrainerEl === el) {
          e.preventDefault();
          advanceByUser();
        }
      }
    });

    rebuild();
    render();
  }

  /* ------------------------------------------------------------------
   * 6. Chord Changes Tone Trainer (Chapter 6)
   *    Mirrors Solo's Changes Trainer progression:
   *      - static chord type + random root (Randomize Key on Repeat: ON)
   *      - Autumn Leaves (G minor standard skeleton) / ii-V-I / custom
   *      - 1 / 2 / 3 / 4 chord tones + Forward / Reverse / Random order
   *      - 3-string x 5-fret zone limitation or full fretboard
   *      - Direction constraint (all descending / all ascending)
   *    STRICT NO-SPOILER before reveal!
   * ------------------------------------------------------------------ */
  function initChangesChordToneTrainer(el) {
    if (!activeTrainerEl) activeTrainerEl = el;

    const PROGRESSIONS = {
      autumn: "Cm7 F7 Bbmaj7 Ebmaj7 Am7b5 D7 Gm7 Gm7 Am7b5 D7 Gm7 G7 Cm7 F7 Bbmaj7 Ebmaj7 Am7b5 D7 Gm7 Gb7 Fm7 E7 Am7b5 D7 Gm7 Gm7",
      "ii-v-i": "Cm7 F7 Bbmaj7 Bbmaj7 Am7b5 D7 Gm7 Gm7 Dm7 G7 Cmaj7 Cmaj7",
      custom: "Cm7 F7 Bbmaj7 Ebmaj7 Am7b5 D7 Gm7",
    };

    const LEVEL_SLOTS = {
      "1-R": ["R"],
      "1-3": ["3"],
      "1-5": ["5"],
      "1-7": ["7"],
      "2-R3": ["R", "3"],
      "2-37": ["3", "7"],
      "2-R7": ["R", "7"],
      "2-57": ["5", "7"],
      "3-R35": ["R", "3", "5"],
      "3-357": ["3", "5", "7"],
      "4-all": ["R", "3", "5", "7"],
    };

    let source = "static-min7"; // static-maj7 | static-min7 | static-dom7 | static-m7b5 | autumn | ii-v-i | custom
    let levelKey = "2-37";
    let ivOrder = "rand"; // fwd | rev | rand
    let zoneMode = "zone"; // zone | wide | all
    let zoneSet = 0; // 0: EAD, 1: ADG, 2: DGB, 3: GBe
    let zoneStart = 3; // 3-7 frets
    let dirLimit = "any"; // any | asc | desc

    let chords = [];
    let chordIdx = 0;
    let currentChord = null;
    let currentDegrees = [];
    let revealed = false;
    let rounds = 0;

    const presetBtns = el.querySelectorAll("[data-preset]");
    const sourceSel = el.querySelector("[data-role='source']");
    const levelSel = el.querySelector("[data-role='level']");
    const orderSel = el.querySelector("[data-role='iv-order']");
    const zoneModeSel = el.querySelector("[data-role='zone-mode']");
    const zoneSetSel = el.querySelector("[data-role='zone-set']");
    const zoneFretSel = el.querySelector("[data-role='zone-fret']");
    const dirLimitSel = el.querySelector("[data-role='dir-limit']");
    const customWrap = el.querySelector("[data-role='custom-wrap']");
    const customInput = el.querySelector("[data-role='custom-input']");
    const applyCustomBtn = el.querySelector("[data-role='apply-custom']");
    const actionBtn = el.querySelector("[data-role='action']");
    const skipBtn = el.querySelector("[data-role='next']");
    const resetBtn = el.querySelector("[data-role='reset']");
    const hearBtn = el.querySelector("[data-role='hear']");

    const CH6_PRESETS = {
      "s1": { source: "static-min7", level: "1-3", order: "fwd", zoneMode: "zone", dirLimit: "any" },
      "s2": { source: "static-min7", level: "2-37", order: "rand", zoneMode: "zone", dirLimit: "any" },
      "s3": { source: "static-min7", level: "3-357", order: "rand", zoneMode: "zone", dirLimit: "any" },
      "s4": { source: "autumn", level: "4-all", order: "rand", zoneMode: "zone", dirLimit: "any" },
      "s5": { source: "autumn", level: "4-all", order: "rand", zoneMode: "all", dirLimit: "desc" },
    };

    function applyCh6Preset(key) {
      const cfg = CH6_PRESETS[key];
      if (!cfg) return;
      source = cfg.source;
      levelKey = cfg.level;
      ivOrder = cfg.order;
      zoneMode = cfg.zoneMode;
      dirLimit = cfg.dirLimit;
      chordIdx = 0; rounds = 0;
      chords = source.startsWith("static-") ? [] : (PROGRESSIONS[source] || PROGRESSIONS.autumn).split(/\s+/).map(parseChordSymbol).filter(Boolean);
      if (sourceSel) sourceSel.value = source;
      if (levelSel) levelSel.value = levelKey;
      if (orderSel) orderSel.value = ivOrder;
      if (zoneModeSel) zoneModeSel.value = zoneMode;
      if (dirLimitSel) dirLimitSel.value = dirLimit;
      presetBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-preset") === key));
      pickNextChord();
      render();
      if (pacer.isRunning()) pacer.restartCycle();
    }

    presetBtns.forEach((b) => b.addEventListener("click", () => applyCh6Preset(b.getAttribute("data-preset"))));

    const stripEl = el.querySelector("[data-role='strip']");
    const chordNameEl = el.querySelector("[data-role='chord-name']");
    const degBadgesEl = el.querySelector("[data-role='deg-badges']");
    const cueEl = el.querySelector("[data-role='cue']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");

    function getBounds() {
      const names = ["6E-5A-4D", "5A-4D-3G", "4D-3G-2B", "3G-2B-1e"];
      if (zoneMode === "zone") {
        return { strMin: zoneSet, strMax: zoneSet + 2, fretMin: zoneStart, fretMax: zoneStart + 4, label: `限制区：${names[zoneSet]} 弦（${zoneStart}–${zoneStart + 4} 品）` };
      }
      if (zoneMode === "wide") {
        return { strMin: 0, strMax: 5, fretMin: zoneStart, fretMax: zoneStart + 5, label: `全 6 弦窗口（${zoneStart}–${zoneStart + 5} 品）` };
      }
      return { strMin: 0, strMax: 5, fretMin: 0, fretMax: 15, label: "解除限制 · 全指板（0–15 品）" };
    }

    function pickNextChord() {
      if (source.startsWith("static-")) {
        const type = source.replace("static-", "");
        const prevPc = currentChord ? currentChord.rootPc : -1;
        let pc = Math.floor(Math.random() * 12);
        if (pc === prevPc) pc = (pc + 5) % 12;
        const rootName = displayRootLabel(pc, true);
        currentChord = {
          rootPc: pc,
          rootName,
          type,
          label: rootName + CHORD_DEFS[type].suffix,
        };
        rounds++;
      } else {
        if (!chords.length) {
          chords = (PROGRESSIONS[source] || PROGRESSIONS.autumn).split(/\s+/).map(parseChordSymbol).filter(Boolean);
        }
        const c = chords[chordIdx % chords.length];
        const type = detectChordType(c.quality);
        currentChord = {
          rootPc: c.rootPc,
          rootName: NOTE_NAMES[c.rootPc],
          type,
          label: c.raw,
        };
      }

      const slots = LEVEL_SLOTS[levelKey] || ["R", "3", "5", "7"];
      const def = CHORD_DEFS[currentChord.type];
      let list = slots.map((sl) => def.degrees.find((d) => d.slot === sl)).filter(Boolean);
      if (ivOrder === "rev") list = list.slice().reverse();
      else if (ivOrder === "rand" && list.length > 1) list = shuffleArr(list);
      currentDegrees = list;
      revealed = false;
    }

    function stepChord() {
      if (!source.startsWith("static-")) {
        chordIdx++;
        if (chordIdx >= chords.length) { chordIdx = 0; rounds++; }
      }
      pickNextChord();
      render();
    }

    const pacer = createBeatPacer(el, {
      onRevealBeat: () => {
        if (!revealed) { revealed = true; render(); }
      },
      onCycleEnd: () => {
        stepChord();
      },
    });

    function advanceByUser() {
      if (!revealed) {
        revealed = true;
        render();
      } else {
        stepChord();
        if (pacer.isRunning()) pacer.restartCycle();
      }
    }

    function solvePositions(bounds) {
      // Find root anchor(s) inside bounds, or nearest root outside bounds
      const rootHits = [];
      for (let s = 0; s <= 5; s++) {
        for (let f = 0; f <= 15; f++) {
          if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === currentChord.rootPc) {
            const inside = s >= bounds.strMin && s <= bounds.strMax && f >= bounds.fretMin && f <= bounds.fretMax;
            rootHits.push({ s, f, inside });
          }
        }
      }
      const cS = (bounds.strMin + bounds.strMax) / 2;
      const cF = (bounds.fretMin + bounds.fretMax) / 2;
      rootHits.sort((a, b) => {
        if (a.inside !== b.inside) return a.inside ? -1 : 1;
        return (Math.abs(a.s - cS) * 1.4 + Math.abs(a.f - cF)) - (Math.abs(b.s - cS) * 1.4 + Math.abs(b.f - cF));
      });
      const anchor = rootHits[0];

      // For each target degree, find playable target(s) in bounds matching dirLimit via two-point shape from anchor (or fallback inside bounds)
      const solved = [];
      currentDegrees.forEach((deg, i) => {
        if (deg.iv === "R") {
          solved.push({ s: anchor.s, f: anchor.f, iv: "R", label: "根音 R", order: i + 1, compensated: false, inZone: anchor.inside });
          return;
        }
        let chosen = null;
        for (const r of rootHits) {
          const hits = FB.computeShapeTargets(r.s, r.f, deg.iv, "all", bounds.fretMin, bounds.fretMax)
            .filter((h) => h.s >= bounds.strMin && h.s <= bounds.strMax)
            .filter((h) => dirLimit === "any" || h.dir === dirLimit);
          if (hits.length) {
            const h = hits[0];
            chosen = { s: h.s, f: h.f, iv: deg.iv, label: h.label, order: i + 1, compensated: h.compensated, comp: h.comp, fromAnchor: r, inZone: true };
            if (r.s === anchor.s && r.f === anchor.f) break;
          }
        }
        if (!chosen) {
          // Relax dirLimit only for display explanation if no note fits strict dir inside small box
          const pc = (currentChord.rootPc + deg.semis) % 12;
          for (let s = bounds.strMin; s <= bounds.strMax && !chosen; s++) {
            for (let f = bounds.fretMin; f <= bounds.fretMax && !chosen; f++) {
              if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === pc) {
                chosen = { s, f, iv: deg.iv, label: "区内最近音", order: i + 1, compensated: false, fromAnchor: anchor, inZone: true };
              }
            }
          }
        }
        if (chosen) solved.push(chosen);
      });

      // Also collect all alternative valid positions inside bounds so a learner playing another valid spot knows they are right!
      const altPositions = [];
      currentDegrees.forEach((deg) => {
        const pc = (currentChord.rootPc + deg.semis) % 12;
        for (let s = bounds.strMin; s <= bounds.strMax; s++) {
          for (let f = bounds.fretMin; f <= bounds.fretMax; f++) {
            if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === pc) {
              const alreadyPrimary = solved.some((x) => x.s === s && x.f === f);
              const alreadyAlt = altPositions.some((x) => x.s === s && x.f === f);
              if (!alreadyPrimary && !alreadyAlt) {
                altPositions.push({ s, f, iv: deg.iv });
              }
            }
          }
        }
      });

      return { anchor, solved, altPositions };
    }

    function render() {
      if (!currentChord) pickNextChord();
      const b = getBounds();
      const isStatic = source.startsWith("static-");
      if (zoneSetSel) zoneSetSel.style.display = zoneMode === "zone" ? "" : "none";
      if (zoneFretSel) zoneFretSel.style.display = zoneMode === "all" ? "none" : "";
      if (customWrap) customWrap.style.display = source === "custom" ? "flex" : "none";

      if (stripEl) {
        if (isStatic) {
          stripEl.style.display = "none";
        } else {
          stripEl.style.display = "flex";
          stripEl.innerHTML = "";
          chords.forEach((c, i) => {
            const sp = document.createElement("span");
            sp.className = "chord-chip" + (i === chordIdx ? " current" : i < chordIdx ? " done" : "");
            sp.textContent = c.raw;
            stripEl.appendChild(sp);
          });
        }
      }

      chordNameEl && (chordNameEl.textContent = currentChord.label);

      if (degBadgesEl) {
        degBadgesEl.innerHTML = "";
        currentDegrees.forEach((d, i) => {
          const sp = document.createElement("div");
          sp.className = "solo-badge " + (revealed ? "hit" : "active");
          sp.innerHTML = `${d.iv}<small>${revealed ? "已揭晓" : "第 " + (i + 1) + " 音"}</small>`;
          degBadgesEl.appendChild(sp);
        });
      }

      const markers = [];
      const lines = [];
      if (revealed) {
        const { anchor, solved, altPositions } = solvePositions(b);
        if (anchor && !solved.some((x) => x.iv === "R" && x.s === anchor.s && x.f === anchor.f)) {
          markers.push({ s: anchor.s, f: anchor.f, kind: "root", label: "R" });
        }
        // Render alternative valid positions in the zone first (subtle tone dots)
        altPositions.forEach((alt) => {
          if (!markers.some((m) => m.s === alt.s && m.f === alt.f)) {
            markers.push({ s: alt.s, f: alt.f, kind: "tone", label: alt.iv, r: 9.8 });
          }
        });
        solved.forEach((st) => {
          const existing = markers.find((m) => m.s === st.s && m.f === st.f);
          if (!existing) {
            markers.push({
              s: st.s,
              f: st.f,
              kind: st.iv === "R" ? "root" : st.compensated ? "comp" : "ok",
              label: st.iv,
            });
          }
          if (st.fromAnchor) {
            lines.push({ s1: st.fromAnchor.s, f1: st.fromAnchor.f, s2: st.s, f2: st.f, compensated: st.compensated });
          }
        });
        const detail = solved.map((st) => `${st.iv}(${FB.STRING_LABELS[st.s]}${st.f}品·${st.label}${st.compensated ? "·补偿" : ""})`).join(" → ");
        const altMsg = altPositions.length ? ` · 另有 ${altPositions.length} 个灰白圆点同为区内合法落点，弹中任一均正确` : "";
        cueEl && (cueEl.textContent = `主参考解（锚点 R：${FB.STRING_LABELS[anchor.s]}${anchor.f}品）：${detail}${altMsg}`);
        cueEl && (cueEl.className = "solo-cue" + (solved.some((x) => x.compensated) ? " comp" : ""));
      } else {
        const noPluck = !currentDegrees.some((d) => d.iv === "R") ? "不要弹响根音 R，只在脑中锚定它！" : "先锚定根音 R，再按顺序找出全部目标音！";
        const dirTxt = dirLimit === "asc" ? " · 限制：仅上行形状" : dirLimit === "desc" ? " · 限制：仅下行形状" : "";
        cueEl && (cueEl.textContent = `${b.label}${dirTxt} · ${noPluck}（答案已隐藏）`);
        cueEl && (cueEl.className = "solo-cue");
      }

      if (actionBtn) actionBtn.textContent = revealed ? "下一个和弦（空格）→" : "显示参考解（空格）";
      statsEl && (statsEl.textContent = isStatic ? `随机换根音模式 · 第 ${rounds} 题 · 建议自限 5–10 分钟` : `第 ${chordIdx + 1}/${chords.length} 小节 · 已完成 ${rounds} 遍`);

      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        zone: zoneMode === "all" ? null : b,
        showGBBand: true,
        markers,
        lines,
      });
    }

    sourceSel && sourceSel.addEventListener("change", () => {
      source = sourceSel.value;
      chordIdx = 0; rounds = 0;
      chords = source.startsWith("static-") ? [] : (PROGRESSIONS[source] || PROGRESSIONS.autumn).split(/\s+/).map(parseChordSymbol).filter(Boolean);
      pickNextChord();
      render();
    });
    levelSel && levelSel.addEventListener("change", () => { levelKey = levelSel.value; pickNextChord(); render(); });
    orderSel && orderSel.addEventListener("change", () => { ivOrder = orderSel.value; pickNextChord(); render(); });
    zoneModeSel && zoneModeSel.addEventListener("change", () => { zoneMode = zoneModeSel.value; revealed = false; render(); });
    zoneSetSel && zoneSetSel.addEventListener("change", () => { zoneSet = Number(zoneSetSel.value); revealed = false; render(); });
    zoneFretSel && zoneFretSel.addEventListener("change", () => { zoneStart = Number(zoneFretSel.value); revealed = false; render(); });
    dirLimitSel && dirLimitSel.addEventListener("change", () => { dirLimit = dirLimitSel.value; revealed = false; render(); });
    applyCustomBtn && applyCustomBtn.addEventListener("click", () => {
      const parsed = (customInput.value || "").split(/[\s|,]+/).map(parseChordSymbol).filter(Boolean);
      if (parsed.length) { chords = parsed; chordIdx = 0; rounds = 0; pickNextChord(); render(); }
    });
    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    skipBtn && skipBtn.addEventListener("click", () => { stepChord(); if (pacer.isRunning()) pacer.restartCycle(); });
    resetBtn && resetBtn.addEventListener("click", () => { chordIdx = 0; rounds = 0; pickNextChord(); render(); });
    hearBtn && hearBtn.addEventListener("click", () => {
      if (!currentChord) return;
      const baseMidi = 48 + ((currentChord.rootPc - 0 + 12) % 12);
      currentDegrees.forEach((d, i) => playMidiTone(baseMidi + d.semis, i * 0.28, 0.7));
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) {
        if (activeTrainerEl === el) {
          e.preventDefault();
          advanceByUser();
        }
      }
    });

    pickNextChord();
    render();
  }

  global.SoloWebTrainer = {
    initWebNotesTrainer,
    initWebChangesTrainer,
    initWebIntervalsTrainer,
    initMultiIntervalsTrainer,
    initArpeggioTrainer,
    initChangesChordToneTrainer,
  };
})(window);
