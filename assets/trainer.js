/**
 * Browser-based Solo-style trainers (Notes, Changes Root, Intervals Core Drill).
 * Supports real-time guitar microphone pitch detection via PitchTools + manual/Space fallback.
 */
(function (global) {
  const FB = global.FretboardApp;
  const PT = global.PitchTools;
  const NOTE_NAMES = PT.NOTE_NAMES;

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
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function createMicBar(el, onStableNote) {
    const btn = el.querySelector("[data-mic='toggle']");
    const dot = el.querySelector("[data-mic='dot']");
    const text = el.querySelector("[data-mic='text']");
    const meter = el.querySelector("[data-mic='meter']");
    const detected = el.querySelector("[data-mic='detected']");
    const gate = el.querySelector("[data-mic='gate']");
    const errBox = el.querySelector("[data-mic='error']");

    const engine = new PT.MicPitchEngine({
      noiseGate: gate ? Number(gate.value) : 0.015,
      onUpdate: ({ rms, note, active }) => {
        if (meter) meter.style.width = Math.min(100, Math.round(rms * 1100)) + "%";
        if (detected) {
          if (!active) detected.textContent = "未开启";
          else if (!note) detected.textContent = "—";
          else detected.textContent = `${note.label} ${note.cents >= 0 ? "+" : ""}${note.cents}c`;
        }
      },
      onStableNote,
      onError: (msg) => {
        if (errBox) errBox.textContent = msg;
        if (dot) dot.classList.remove("live");
        if (btn) btn.textContent = "🎙️ 开启麦克风拾音";
        if (text) text.textContent = "麦克风未连接（仍可用空格/按钮练）";
      },
    });

    if (gate) {
      gate.addEventListener("input", () => {
        engine.noiseGate = Number(gate.value);
      });
    }

    if (btn) {
      btn.addEventListener("click", async () => {
        if (errBox) errBox.textContent = "";
        if (engine.running) {
          engine.stop();
          dot && dot.classList.remove("live");
          btn.textContent = "🎙️ 开启麦克风拾音";
          btn.classList.remove("ok");
          text && (text.textContent = "已关闭麦克风");
        } else {
          text && (text.textContent = "正在请求麦克风权限…");
          const ok = await engine.start();
          if (ok) {
            dot && dot.classList.add("live");
            btn.textContent = "⏹ 停止拾音";
            btn.classList.add("ok");
            text && (text.textContent = "实时监听吉他音高中…直接弹琴即可");
          }
        }
      });
    }

    return engine;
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

  /* ------------------------------------------------------------------
   * 1. Web Notes Trainer (Chapter 2)
   * ------------------------------------------------------------------ */
  function initWebNotesTrainer(el) {
    let targetPc = 7; // G
    let mode = "zone";
    let singleStr = 0;
    let zoneSet = 0;
    let zoneStart = 1;
    let showBoard = true;
    let autoAdvance = true;
    let hit = false;
    let hitAt = 0;
    let promptStart = performance.now();
    let hits = 0;
    let totalMs = 0;
    let advTimer = null;
    let sessionSecs = 300;
    let sessionEnd = 0;
    let timerIv = null;

    const badge = el.querySelector("[data-role='badge']");
    const scopeEl = el.querySelector("[data-role='scope']");
    const cueEl = el.querySelector("[data-role='cue']");
    const boardEl = el.querySelector("[data-role='board']");
    const statsEl = el.querySelector("[data-role='stats']");
    const nextBtn = el.querySelector("[data-role='next']");
    const hitBtn = el.querySelector("[data-role='manual-hit']");
    const hearBtn = el.querySelector("[data-role='hear']");
    const modeSel = el.querySelector("[data-role='mode']");
    const strSel = el.querySelector("[data-role='single-str']");
    const zoneSel = el.querySelector("[data-role='zone-set']");
    const fretSel = el.querySelector("[data-role='zone-fret']");
    const showSel = el.querySelector("[data-role='show-board']");
    const advSel = el.querySelector("[data-role='advance']");
    const durSel = el.querySelector("[data-role='duration']");
    const timerBtn = el.querySelector("[data-role='timer-btn']");
    const timerOut = el.querySelector("[data-role='timer-out']");

    const mic = createMicBar(el, (info) => {
      if (hit) return;
      if (info.pitchClass === targetPc) {
        triggerHit(`麦克风识别到 ${info.label}（${info.cents >= 0 ? "+" : ""}${info.cents}c）✅`);
      }
    });

    function triggerHit(msg) {
      if (hit) return;
      hit = true;
      hitAt = performance.now();
      hits++;
      totalMs += Math.max(0, hitAt - promptStart);
      render(msg);
      if (autoAdvance) {
        clearTimeout(advTimer);
        advTimer = setTimeout(nextPrompt, 1050);
      }
    }

    function nextPrompt() {
      clearTimeout(advTimer);
      let next = Math.floor(Math.random() * 12);
      if (next === targetPc) next = (next + 5) % 12;
      targetPc = next;
      hit = false;
      promptStart = performance.now();
      mic.resetHold();
      render();
    }

    function render(customCue) {
      const z = makeZoneBounds(mode, singleStr, zoneSet, zoneStart);
      strSel && (strSel.style.display = mode === "single" ? "" : "none");
      zoneSel && (zoneSel.style.display = mode === "zone" ? "" : "none");
      fretSel && (fretSel.style.display = mode === "zone" ? "" : "none");
      scopeEl && (scopeEl.textContent = z.label);

      const targetName = NOTE_NAMES[targetPc];
      if (badge) {
        badge.innerHTML = `${targetName}<small>${hit ? "已命中" : "找此音"}</small>`;
        badge.className = "solo-badge " + (hit ? "hit" : "active");
      }

      const markers = [];
      let count = 0;
      for (let s = z.strMin; s <= z.strMax; s++) {
        for (let f = z.fretMin; f <= z.fretMax; f++) {
          if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === targetPc) {
            count++;
            if (showBoard || hit) {
              markers.push({ s, f, kind: hit ? "ok" : "root", label: targetName });
            }
          }
        }
      }

      if (cueEl) {
        cueEl.textContent = customCue || (hit
          ? `命中！当前范围内共有 ${count} 个 ${targetName} 音。`
          : `在当前范围内弹响任意一个 ${targetName} 音（共 ${count} 个位置）${autoAdvance ? "" : "，然后点下一步"}。`);
      }
      if (statsEl) {
        const avg = hits > 0 ? (totalMs / hits / 1000).toFixed(1) + "s" : "—";
        statsEl.textContent = `已命中：${hits} 题 · 平均反应：${avg} · 快捷键：空格键手动命中/下一题`;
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
      clearInterval(timerIv);
      timerIv = null;
      sessionEnd = 0;
      timerBtn && (timerBtn.textContent = "开始计时");
      updateTimerText();
    });

    modeSel && modeSel.addEventListener("change", () => { mode = modeSel.value; hit = false; render(); });
    strSel && strSel.addEventListener("change", () => { singleStr = Number(strSel.value); hit = false; render(); });
    zoneSel && zoneSel.addEventListener("change", () => { zoneSet = Number(zoneSel.value); hit = false; render(); });
    fretSel && fretSel.addEventListener("change", () => { zoneStart = Number(fretSel.value); hit = false; render(); });
    showSel && showSel.addEventListener("change", () => { showBoard = showSel.value === "always"; render(); });
    advSel && advSel.addEventListener("change", () => { autoAdvance = advSel.value === "auto"; });
    hitBtn && hitBtn.addEventListener("click", () => { if (!hit) triggerHit("已手动标记命中 ✅"); else nextPrompt(); });
    nextBtn && nextBtn.addEventListener("click", nextPrompt);
    hearBtn && hearBtn.addEventListener("click", () => PT.playMidiTone(52 + ((targetPc - 4 + 12) % 12)));

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && e.target.tagName !== "INPUT" && e.target.tagName !== "SELECT" && e.target.tagName !== "TEXTAREA") {
        // Only handle if notes trainer is visible/active on page and changes trainer didn't claim focus
        if (el.contains(document.activeElement) || document.activeElement === document.body) {
          e.preventDefault();
          if (!hit) triggerHit("已通过空格键标记命中 ✅");
          else nextPrompt();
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
    let showBoard = false;
    let hit = false;
    let rounds = 0;
    let advTimer = null;

    const stripEl = el.querySelector("[data-role='strip']");
    const chordNameEl = el.querySelector("[data-role='chord-name']");
    const badgeEl = el.querySelector("[data-role='badge']");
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
    const showSel = el.querySelector("[data-role='show-board']");
    const hitBtn = el.querySelector("[data-role='manual-hit']");
    const nextBtn = el.querySelector("[data-role='next']");
    const resetBtn = el.querySelector("[data-role='reset']");
    const hearBtn = el.querySelector("[data-role='hear']");

    function currentChord() {
      return formatChord(chords[idx] || { rootPc: 0, quality: "maj7" }, transpose);
    }

    const mic = createMicBar(el, (info) => {
      if (hit) return;
      const cur = currentChord();
      if (info.pitchClass === cur.rootPc) {
        markHit(`识别到根音 ${info.label} ✅`);
      }
    });

    function markHit(msg) {
      if (hit) return;
      hit = true;
      render(msg);
      clearTimeout(advTimer);
      advTimer = setTimeout(() => stepNext(), 850);
    }

    function stepNext() {
      clearTimeout(advTimer);
      idx++;
      if (idx >= chords.length) {
        idx = 0;
        rounds++;
      }
      hit = false;
      mic.resetHold();
      render();
    }

    function render(customCue) {
      const z = makeZoneBounds(mode, singleStr, zoneSet, zoneStart);
      strSel && (strSel.style.display = mode === "single" ? "" : "none");
      zoneSel && (zoneSel.style.display = mode === "zone" ? "" : "none");
      fretSel && (fretSel.style.display = mode === "zone" ? "" : "none");

      const cur = currentChord();
      chordNameEl && (chordNameEl.textContent = cur.label);
      if (badgeEl) {
        badgeEl.innerHTML = `${cur.rootName}<small>${hit ? "已命中" : "弹根音 R"}</small>`;
        badgeEl.className = "solo-badge " + (hit ? "hit" : "active");
      }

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
      for (let s = z.strMin; s <= z.strMax; s++) {
        for (let f = z.fretMin; f <= z.fretMax; f++) {
          if ((FB.STRING_OPEN_MIDI[s] + f) % 12 === cur.rootPc && (showBoard || hit)) {
            markers.push({ s, f, kind: hit ? "ok" : "root", label: cur.rootName });
          }
        }
      }

      cueEl && (cueEl.textContent = customCue || `第 ${idx + 1}/${chords.length} 个和弦（已完成 ${rounds} 轮）· ${z.label}`);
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
      idx = 0; hit = false; render();
    });
    applyCustom && applyCustom.addEventListener("click", () => {
      const parsed = (customInput.value || "").split(/[\s|,]+/).map(parseChordSymbol).filter(Boolean);
      if (parsed.length) { chords = parsed; idx = 0; hit = false; render(); }
    });
    keySel && keySel.addEventListener("change", () => { transpose = Number(keySel.value); hit = false; render(); });
    modeSel && modeSel.addEventListener("change", () => { mode = modeSel.value; hit = false; render(); });
    strSel && strSel.addEventListener("change", () => { singleStr = Number(strSel.value); render(); });
    zoneSel && zoneSel.addEventListener("change", () => { zoneSet = Number(zoneSel.value); render(); });
    fretSel && fretSel.addEventListener("change", () => { zoneStart = Number(fretSel.value); render(); });
    showSel && showSel.addEventListener("change", () => { showBoard = showSel.value === "always"; render(); });
    hitBtn && hitBtn.addEventListener("click", () => { if (!hit) markHit("已手动标记 ✅"); else stepNext(); });
    nextBtn && nextBtn.addEventListener("click", stepNext);
    resetBtn && resetBtn.addEventListener("click", () => { idx = 0; hit = false; rounds = 0; render(); });
    hearBtn && hearBtn.addEventListener("click", () => {
      const cur = currentChord();
      PT.playMidiTone(45 + ((cur.rootPc - 9 + 12) % 12));
    });

    render();
  }

  /* ------------------------------------------------------------------
   * 3. Web Intervals Trainer — Core Drill (Chapter 3)
   * ------------------------------------------------------------------ */
  function initWebIntervalsTrainer(el) {
    let intervalKey = "3";
    let rootPc = 9; // A
    let findRootFirst = true;
    let drillMode = "ordered"; // "ordered" (6E->1e Core Drill) | "free"
    let showBoardBefore = false; // Solo: Show Fretboard ON reveals after hit; toggleable
    let autoAdvance = false; // Solo Core Drill uses "On Tap"

    let steps = [];
    let stepIdx = 0;
    let phase = "root"; // "root" | "interval" | "done"
    let completed = 0;
    let advTimer = null;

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
    const showSel = el.querySelector("[data-role='show-board']");
    const advSel = el.querySelector("[data-role='advance']");
    const actionBtn = el.querySelector("[data-role='action']");
    const prevBtn = el.querySelector("[data-role='prev']");
    const hearBtn = el.querySelector("[data-role='hear']");
    const randRootBtn = el.querySelector("[data-role='rand-root']");

    function buildSteps() {
      const list = [];
      for (let s = 0; s <= 5; s++) {
        // Prefer root fret inside 4..10 so both ascending and descending shapes fit comfortably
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

    function targetPcOf(step) {
      return (FB.STRING_OPEN_MIDI[step.target.s] + step.target.f) % 12;
    }

    const mic = createMicBar(el, (info) => {
      const st = currentStep();
      if (!st) return;
      if (phase === "root" && info.pitchClass === rootPc) {
        phase = "interval";
        mic.resetHold();
        render(`根音 ${info.label} 识别成功！现在开口念出形状名并弹响 ${intervalKey}。`);
      } else if (phase === "interval" && info.pitchClass === targetPcOf(st)) {
        completeStep(`目标音 ${intervalKey}（${info.label}）命中 ✅！观察下方指板上的位置。`);
      }
    });

    function completeStep(msg) {
      phase = "done";
      completed++;
      render(msg);
      if (autoAdvance) {
        clearTimeout(advTimer);
        advTimer = setTimeout(goNext, 1300);
      }
    }

    function goNext() {
      clearTimeout(advTimer);
      if (drillMode === "ordered") {
        stepIdx = (stepIdx + 1) % steps.length;
      } else {
        let n = Math.floor(Math.random() * steps.length);
        if (steps.length > 1 && n === stepIdx) n = (n + 1) % steps.length;
        stepIdx = n;
      }
      phase = findRootFirst ? "root" : "interval";
      mic.resetHold();
      render();
    }

    function goPrev() {
      clearTimeout(advTimer);
      stepIdx = (stepIdx - 1 + steps.length) % steps.length;
      phase = findRootFirst ? "root" : "interval";
      mic.resetHold();
      render();
    }

    function render(customCue) {
      const st = currentStep();
      if (!st) return;
      const t = st.target;
      const rootName = NOTE_NAMES[rootPc];
      const strLabel = FB.STRING_LABELS[st.rStr];
      const targetNoteName = FB.noteNameAt(t.s, t.f);
      const compText = t.compensated
        ? ` · 补偿 (${t.comp > 0 ? "+1 品往琴桥" : "-1 品往琴头"})`
        : "";

      contextEl && (contextEl.textContent =
        `根音：${rootName}（${strLabel} 弦 ${st.rFret} 品） · 进度：第 ${stepIdx + 1} / ${steps.length} 步` +
        (drillMode === "ordered" ? "（Core Drill 六弦顺序）" : "（随机抽题）")
      );

      if (rootBadge) {
        if (!findRootFirst) {
          rootBadge.style.display = "none";
        } else {
          rootBadge.style.display = "";
          rootBadge.innerHTML = `1<small>${phase === "root" ? "先弹 " + rootName : "已找到 R"}</small>`;
          rootBadge.className = "solo-badge " + (phase === "root" ? "active" : "done");
        }
      }

      if (ivBadge) {
        ivBadge.innerHTML = `${intervalKey}<small>${phase === "done" ? targetNoteName + " 命中" : t.label.split(" ")[0]}</small>`;
        ivBadge.className = "solo-badge " + (phase === "done" ? "hit" : phase === "interval" ? "active" : "pending");
      }

      if (cueEl) {
        if (customCue) {
          cueEl.textContent = customCue;
        } else if (phase === "root") {
          cueEl.textContent = `Step 1：在 ${strLabel} 弦找到并弹响根音 ${rootName}（第 ${st.rFret} 品）`;
        } else if (phase === "interval") {
          cueEl.textContent = `Step 2：请先大声念出「${intervalKey}, ${t.label}${t.compensated ? ", 补偿" : ""}」，再弹响它${compText}`;
        } else {
          cueEl.textContent = `完成！${t.label}${compText} → ${FB.STRING_LABELS[t.s]} 弦 ${t.f} 品（${targetNoteName}）`;
        }
        cueEl.className = "solo-cue" + (t.compensated && phase !== "root" ? " comp" : "");
      }

      if (actionBtn) {
        if (phase === "root") actionBtn.textContent = "我已弹响根音 (Step 1) →";
        else if (phase === "interval") actionBtn.textContent = "我已弹响目标音并核对答案 →";
        else actionBtn.textContent = "下一个形状 (On Tap) →";
      }

      if (statsEl) {
        statsEl.textContent = `本轮已完成：${completed} 个形状 · 快捷键：空格键推进步骤`;
      }

      // Render fretboard
      const revealTarget = phase === "done" || showBoardBefore;
      const markers = [{ s: st.rStr, f: st.rFret, kind: phase === "root" ? "root" : "root", label: "R" }];
      const lines = [];
      if (revealTarget) {
        markers.push({
          s: t.s,
          f: t.f,
          kind: t.compensated ? "comp" : (phase === "done" ? "ok" : "tone"),
          label: intervalKey,
        });
        lines.push({ s1: st.rStr, f1: st.rFret, s2: t.s, f2: t.f, compensated: t.compensated });
      }

      FB.renderHorizontalFretboard(boardEl, {
        minFret: 0,
        maxFret: 15,
        showGBBand: true,
        markers,
        lines,
      });
    }

    function advanceByAction() {
      if (phase === "root") {
        phase = "interval";
        mic.resetHold();
        render();
      } else if (phase === "interval") {
        completeStep();
      } else {
        goNext();
      }
    }

    actionBtn && actionBtn.addEventListener("click", advanceByAction);
    prevBtn && prevBtn.addEventListener("click", goPrev);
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
    showSel && showSel.addEventListener("change", () => { showBoardBefore = showSel.value === "always"; render(); });
    advSel && advSel.addEventListener("change", () => { autoAdvance = advSel.value === "auto"; });
    hearBtn && hearBtn.addEventListener("click", () => {
      const st = currentStep();
      if (!st) return;
      const rMidi = FB.STRING_OPEN_MIDI[st.rStr] + st.rFret;
      const tMidi = FB.STRING_OPEN_MIDI[st.target.s] + st.target.f;
      PT.playMidiTone(rMidi, 0, 0.55);
      PT.playMidiTone(tMidi, 0.52, 0.75);
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && e.target.tagName !== "INPUT" && e.target.tagName !== "SELECT") {
        if (el.contains(document.activeElement) || document.activeElement === document.body) {
          e.preventDefault();
          advanceByAction();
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
