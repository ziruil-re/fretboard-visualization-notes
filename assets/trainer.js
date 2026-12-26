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
      if (onBeat) onBeat(beatIdx, beatsPerPrompt);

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
    let mode = "zone";
    let singleStr = 0;
    let zoneSet = 0;
    let zoneStart = 1;
    let revealed = false; // ALWAYS hidden when a new prompt appears!
    let countDone = 0;
    let sessionSecs = 300;
    let sessionEnd = 0;
    let timerIv = null;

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

    const pacer = createBeatPacer(el, {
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
    hearBtn && hearBtn.addEventListener("click", () => playMidiTone(52 + ((targetPc - 4 + 12) % 12)));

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

    let presetKey = "26-2";
    let chords = PRESETS["26-2"].split(/\s+/).map(parseChordSymbol).filter(Boolean);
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

    function currentChord() {
      return formatChord(chords[idx] || { rootPc: 0, quality: "maj7" }, transpose);
    }

    const pacer = createBeatPacer(el, {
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
      const cur = currentChord();
      playMidiTone(45 + ((cur.rootPc - 9 + 12) % 12));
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
    const contextEl = el.querySelector("[data-role='context']");
    const cueEl = el.querySelector("[data-role='cue']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");

    const ivSel = el.querySelector("[data-role='interval']");
    const rootSel = el.querySelector("[data-role='root-note']");
    const drillSel = el.querySelector("[data-role='drill-mode']");
    const findRootSel = el.querySelector("[data-role='find-root']");
    const hintCompChk = el.querySelector("[data-role='hint-comp']");
    const actionBtn = el.querySelector("[data-role='action']");
    const prevBtn = el.querySelector("[data-role='prev']");
    const hearBtn = el.querySelector("[data-role='hear']");
    const randRootBtn = el.querySelector("[data-role='rand-root']");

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
      phase = findRootFirst ? "root" : "interval";
    }

    function currentStep() {
      if (!steps.length) buildSteps();
      return steps[stepIdx % steps.length];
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
      phase = findRootFirst ? "root" : "interval";
      render();
    }

    function goPrev() {
      stepIdx = (stepIdx - 1 + steps.length) % steps.length;
      phase = findRootFirst ? "root" : "interval";
      render();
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
      const compText = t.compensated
        ? ` · 需跨 G–B 补偿（${t.comp > 0 ? "往琴桥 +1 品" : "往琴头 -1 品"}）`
        : " · 未跨 G–B（原型形状）";

      contextEl && (contextEl.textContent =
        `当前弦：${strLabel} 弦 · 根音：${rootName} · 第 ${stepIdx + 1} / ${steps.length} 步` +
        (drillMode === "ordered" ? "（Core Drill 六弦顺序）" : "（随机抽题）")
      );

      if (rootBadge) {
        if (!findRootFirst) {
          rootBadge.style.display = "none";
        } else {
          rootBadge.style.display = "";
          rootBadge.innerHTML = `1<small>${phase === "root" ? "找根音 " + rootName : "锚点 R"}</small>`;
          rootBadge.className = "solo-badge " + (phase === "root" ? "active" : "done");
        }
      }

      if (ivBadge) {
        ivBadge.innerHTML = `${intervalKey}<small>${phase === "done" ? targetNoteName + " 揭晓" : t.label.split(" ")[0]}</small>`;
        ivBadge.className = "solo-badge " + (phase === "done" ? "hit" : phase === "interval" ? "active" : "pending");
      }

      if (cueEl) {
        if (phase === "root") {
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
        else if (phase === "interval") actionBtn.textContent = "显示目标音核对答案（空格）→";
        else actionBtn.textContent = "下一个形状（空格）→";
      }

      if (statsEl) {
        statsEl.textContent = `本轮已完成：${completed} 个形状 · 快捷键：空格键推进`;
      }

      // STRICT NO-SPOILER markers
      const markers = [];
      const lines = [];
      if (phase === "interval" || phase === "done") {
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

      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        showGBBand: true,
        // Subtle string highlight in Step 1 so user knows which string to search WITHOUT giving away fret!
        zone: phase === "root" ? { strMin: st.rStr, strMax: st.rStr, fretMin: 0, fretMax: 15 } : null,
        markers,
        lines,
      });
    }

    actionBtn && actionBtn.addEventListener("click", advanceByUser);
    prevBtn && prevBtn.addEventListener("click", () => { goPrev(); if (pacer.isRunning()) pacer.restartCycle(); });
    ivSel && ivSel.addEventListener("change", () => { intervalKey = ivSel.value; buildSteps(); render(); });
    rootSel && rootSel.addEventListener("change", () => { rootPc = Number(rootSel.value); buildSteps(); render(); });
    randRootBtn && randRootBtn.addEventListener("click", () => {
      rootPc = Math.floor(Math.random() * 12);
      if (rootSel) rootSel.value = String(rootPc);
      buildSteps();
      render();
    });
    drillSel && drillSel.addEventListener("change", () => { drillMode = drillSel.value; stepIdx = 0; phase = findRootFirst ? "root" : "interval"; render(); });
    findRootSel && findRootSel.addEventListener("change", () => { findRootFirst = findRootSel.value === "on"; phase = findRootFirst ? "root" : "interval"; render(); });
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

  global.SoloWebTrainer = {
    initWebNotesTrainer,
    initWebChangesTrainer,
    initWebIntervalsTrainer,
  };
})(window);
