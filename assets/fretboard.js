/**
 * Standard-tuning (E2-A2-D3-G3-B3-E4) fretboard math & SVG renderer.
 * Pure music-theory computation — zero external assets or dependencies.
 */
(function (global) {
  const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  // Index 0 = Low E (6th string), Index 5 = High e (1st string)
  const STRING_OPEN_MIDI = [40, 45, 50, 55, 59, 64];
  const STRING_LABELS = ["6E", "5A", "4D", "3G", "2B", "1e"];
  const INLAY_FRETS = [3, 5, 7, 9, 12, 15];

  /**
   * Canonical two-point intervallic function shapes in pure-4ths model.
   * ds: string delta toward thinner strings (+1 = one string higher in pitch)
   * df: fret delta toward bridge before G-B compensation
   * Compensated automatically when crossing between strings 0..3 and 4..5.
   */
  const SHAPES = {
    "3": {
      name: "大三度 (3)",
      semitones: 4,
      desc: "大调/属和弦色彩音。上行 +4 半音，下行 -8 半音，共 4 个形状。",
      shapes: [
        { id: "asc1", label: "上行 1 (Asc 1)", dir: "asc", ds: 0, df: 4 },
        { id: "asc2", label: "上行 2 (Asc 2)", dir: "asc", ds: 1, df: -1 },
        { id: "desc1", label: "下行 1 (Desc 1)", dir: "desc", ds: -1, df: -3 },
        { id: "desc2", label: "下行 2 (Desc 2)", dir: "desc", ds: -2, df: 2 },
      ],
    },
    "5": {
      name: "纯五度 (5)",
      semitones: 7,
      desc: "稳固骨架音。上行 +7 半音，下行 -5 半音，共 3 个核心形状。",
      shapes: [
        { id: "asc1", label: "上行 1 (Asc 1)", dir: "asc", ds: 1, df: 2 },
        { id: "asc2", label: "上行 2 (Asc 2)", dir: "asc", ds: 2, df: -3 },
        { id: "desc1", label: "下行 1 (Desc 1)", dir: "desc", ds: -1, df: 0 },
      ],
    },
    "7": {
      name: "大七度 (7)",
      semitones: 11,
      desc: "Maj7 色彩音。上行 +11 半音，下行 -1 半音（紧贴根音左侧），共 3 个形状。",
      shapes: [
        { id: "asc1", label: "上行 1 (Asc 1)", dir: "asc", ds: 2, df: 1 },
        { id: "desc1", label: "下行 1 (Desc 1)", dir: "desc", ds: 0, df: -1 },
        { id: "desc2", label: "下行 2 (Desc 2)", dir: "desc", ds: -1, df: 4 },
      ],
    },
    "b3": {
      name: "小三度 (b3)",
      semitones: 3,
      desc: "小调/半减和弦色彩音。上行 +3 半音，下行 -9 半音，共 4 个形状。",
      shapes: [
        { id: "asc1", label: "上行 1 (Asc 1)", dir: "asc", ds: 0, df: 3 },
        { id: "asc2", label: "上行 2 (Asc 2)", dir: "asc", ds: 1, df: -2 },
        { id: "desc1", label: "下行 1 (Desc 1)", dir: "desc", ds: -1, df: -4 },
        { id: "desc2", label: "下行 2 (Desc 2)", dir: "desc", ds: -2, df: 1 },
      ],
    },
    "b5": {
      name: "减五度 (b5)",
      semitones: 6,
      desc: "m7b5 特征音（三全音对称）。上行 +6 半音，下行 -6 半音，共 2 个核心形状。",
      shapes: [
        { id: "asc1", label: "上行 1 (Asc 1)", dir: "asc", ds: 1, df: 1 },
        { id: "desc1", label: "下行 1 (Desc 1)", dir: "desc", ds: -1, df: -1 },
      ],
    },
    "b7": {
      name: "小七度 (b7)",
      semitones: 10,
      desc: "Min7 / Dom7 / m7b5 通用七音。上行 +10 半音，下行 -2 半音，共 3 个形状。",
      shapes: [
        { id: "asc1", label: "上行 1 (Asc 1)", dir: "asc", ds: 2, df: 0 },
        { id: "desc1", label: "下行 1 (Desc 1)", dir: "desc", ds: 0, df: -2 },
        { id: "desc2", label: "下行 2 (Desc 2)", dir: "desc", ds: -1, df: 3 },
      ],
    },
  };

  const CHORD_PRESETS = {
    maj7: { label: "Maj7 (3, 5, 7)", intervals: ["3", "5", "7"] },
    min7: { label: "Min7 (b3, 5, b7)", intervals: ["b3", "5", "b7"] },
    dom7: { label: "Dom7 (3, 5, b7)", intervals: ["3", "5", "b7"] },
    m7b5: { label: "m7b5 (b3, b5, b7)", intervals: ["b3", "b5", "b7"] },
  };

  function getCompOffset(rStr, tStr) {
    if (rStr <= 3 && tStr >= 4) return 1; // ascending across G->B
    if (rStr >= 4 && tStr <= 3) return -1; // descending across B->G
    return 0;
  }

  function noteNameAt(s, f) {
    return NOTE_NAMES[(STRING_OPEN_MIDI[s] + f) % 12];
  }

  function computeShapeTargets(rStr, rFret, intervalKey, filterId, minFret, maxFret) {
    const def = SHAPES[intervalKey];
    if (!def) return [];
    const results = [];
    for (const sh of def.shapes) {
      if (filterId && filterId !== "all" && sh.id !== filterId) continue;
      const tStr = rStr + sh.ds;
      if (tStr < 0 || tStr > 5) continue;
      const comp = getCompOffset(rStr, tStr);
      const tFret = rFret + sh.df + comp;
      if (tFret < minFret || tFret > maxFret) continue;
      results.push({
        interval: intervalKey,
        shapeId: sh.id,
        label: sh.label,
        dir: sh.dir,
        s: tStr,
        f: tFret,
        comp,
        compensated: comp !== 0,
      });
    }
    return results;
  }

  function el(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /**
   * Horizontal fretboard SVG (string 1e on top, string 6E on bottom)
   */
  function renderHorizontalFretboard(container, opts) {
    const minFret = opts.minFret ?? 0;
    const maxFret = opts.maxFret ?? 15;
    const numCols = maxFret - minFret + 1;
    const padL = 48;
    const padR = 20;
    const padT = 26;
    const padB = 34;
    const fretW = opts.fretW ?? 52;
    const strH = opts.strH ?? 30;
    const w = padL + numCols * fretW + padR;
    const h = padT + 5 * strH + padB;

    const svg = el("svg", {
      viewBox: `0 0 ${w} ${h}`,
      class: "fretboard-svg" + (opts.compact ? " compact" : ""),
      role: "img",
      "aria-label": opts.ariaLabel || "吉他指板图",
    });

    const fretX = (f) => padL + (f - minFret + 0.5) * fretW;
    const fretLineX = (idx) => padL + idx * fretW;
    const strY = (s) => padT + (5 - s) * strH; // s=5 (1e) top, s=0 (6E) bottom

    // Wood background
    svg.appendChild(el("rect", {
      x: padL,
      y: padT - 10,
      width: numCols * fretW,
      height: 5 * strH + 20,
      rx: 6,
      fill: "var(--fret-wood)",
      stroke: "var(--border)",
    }));

    // Highlight zone if provided
    if (opts.zone) {
      const z = opts.zone;
      const x1 = padL + (Math.max(minFret, z.fretMin) - minFret) * fretW;
      const x2 = padL + (Math.min(maxFret, z.fretMax) - minFret + 1) * fretW;
      const y1 = strY(z.strMax) - strH * 0.45;
      const y2 = strY(z.strMin) + strH * 0.45;
      svg.appendChild(el("rect", {
        x: x1 + 2,
        y: y1,
        width: x2 - x1 - 4,
        height: y2 - y1,
        rx: 8,
        fill: "var(--accent-soft)",
        stroke: "var(--accent)",
        "stroke-dasharray": "5 4",
        "stroke-width": 1.6,
      }));
    }

    // G-B boundary highlight band
    if (opts.showGBBand) {
      const yMid = (strY(3) + strY(4)) / 2;
      svg.appendChild(el("line", {
        x1: padL,
        x2: padL + numCols * fretW,
        y1: yMid,
        y2: yMid,
        stroke: "var(--comp)",
        "stroke-width": 1.5,
        "stroke-dasharray": "6 5",
        opacity: 0.7,
      }));
    }

    // Fret wires & numbers
    for (let i = 0; i <= numCols; i++) {
      const fNum = minFret + i;
      const isNut = fNum === 1 && minFret === 0;
      svg.appendChild(el("line", {
        x1: fretLineX(i),
        x2: fretLineX(i),
        y1: padT - 10,
        y2: padT + 5 * strH + 10,
        stroke: isNut ? "var(--fret-nut)" : "var(--fret-wire)",
        "stroke-width": isNut ? 4.2 : 1.4,
      }));
    }

    for (let f = minFret; f <= maxFret; f++) {
      svg.appendChild(el("text", {
        x: fretX(f),
        y: h - 10,
        "text-anchor": "middle",
        "font-size": 11.5,
        fill: "var(--text-muted)",
        "font-weight": INLAY_FRETS.includes(f) ? 700 : 400,
      }, f === 0 ? "0" : String(f)));

      if (INLAY_FRETS.includes(f)) {
        if (f === 12) {
          svg.appendChild(el("circle", { cx: fretX(f), cy: (strY(3) + strY(4)) / 2, r: 4.5, fill: "var(--inlay)" }));
          svg.appendChild(el("circle", { cx: fretX(f), cy: (strY(1) + strY(2)) / 2, r: 4.5, fill: "var(--inlay)" }));
        } else {
          svg.appendChild(el("circle", { cx: fretX(f), cy: (strY(2) + strY(3)) / 2, r: 4.5, fill: "var(--inlay)" }));
        }
      }
    }

    // Strings & string labels
    for (let s = 0; s <= 5; s++) {
      const thick = 0.9 + (5 - s) * 0.36;
      svg.appendChild(el("line", {
        x1: padL,
        x2: padL + numCols * fretW,
        y1: strY(s),
        y2: strY(s),
        stroke: "var(--string-color)",
        "stroke-width": thick,
      }));
      svg.appendChild(el("text", {
        x: 24,
        y: strY(s) + 4,
        "text-anchor": "middle",
        "font-size": 11.5,
        fill: "var(--text-muted)",
        "font-weight": 600,
      }, STRING_LABELS[s]));
    }

    // Optional connecting lines (sight-lines from root to targets)
    if (opts.lines) {
      for (const ln of opts.lines) {
        svg.appendChild(el("line", {
          x1: fretX(ln.f1),
          y1: strY(ln.s1),
          x2: fretX(ln.f2),
          y2: strY(ln.s2),
          stroke: ln.compensated ? "var(--comp)" : "var(--accent)",
          "stroke-width": 1.8,
          "stroke-dasharray": ln.compensated ? "4 3" : "none",
          opacity: 0.45,
        }));
      }
    }

    // Interactive click targets
    if (opts.onClickFret) {
      for (let s = 0; s <= 5; s++) {
        for (let f = minFret; f <= maxFret; f++) {
          const rect = el("rect", {
            x: fretLineX(f - minFret),
            y: strY(s) - strH / 2,
            width: fretW,
            height: strH,
            class: "fret-click-target",
          });
          rect.addEventListener("click", () => opts.onClickFret(s, f));
          svg.appendChild(rect);
        }
      }
    }

    // Markers
    for (const m of opts.markers || []) {
      const cx = fretX(m.f);
      const cy = strY(m.s);
      const fill = m.kind === "root" ? "var(--accent)" : m.kind === "comp" ? "var(--comp)" : m.kind === "ok" ? "var(--ok)" : "var(--tone)";
      const textFill = m.kind === "tone" ? "var(--tone-text)" : "#fff";
      const r = m.r || 11.5;

      if (m.kind === "comp") {
        svg.appendChild(el("circle", {
          cx, cy, r: r + 3,
          fill: "none",
          stroke: "var(--comp)",
          "stroke-width": 1.6,
          "stroke-dasharray": "3 2",
        }));
      }
      svg.appendChild(el("circle", { cx, cy, r, fill }));
      const txt = el("text", {
        x: cx,
        y: cy + 4,
        "text-anchor": "middle",
        "font-size": (m.label || "").length > 2 ? 9.5 : 11,
        "font-weight": 700,
        fill: textFill,
        "pointer-events": "none",
      }, m.label || "");
      svg.appendChild(txt);
    }

    container.innerHTML = "";
    container.appendChild(svg);
  }

  function shortShapeCode(shapeId) {
    if (shapeId === "asc1") return "A1";
    if (shapeId === "asc2") return "A2";
    if (shapeId === "desc1") return "D1";
    if (shapeId === "desc2") return "D2";
    return shapeId || "";
  }

  /**
   * Compact vertical diagram matching guitar chord-box orientation (6E left .. 1e right)
   * Labels each dot with A1/A2 (ascending, green) or D1/D2 (descending, contrast) so learners
   * can match diagrams 1-to-1 with Core Drill prompts!
   */
  function renderVerticalDiagram(container, rStr, rFret, minFret, maxFret, targets) {
    const padL = 28;
    const padR = 14;
    const padT = 18;
    const padB = 18;
    const strW = 24;
    const fretH = 26;
    const numFrets = maxFret - minFret + 1;
    const w = padL + 5 * strW + padR;
    const h = padT + numFrets * fretH + padB;

    const svg = el("svg", { viewBox: `0 0 ${w} ${h}`, class: "fretboard-svg compact" });
    const sx = (s) => padL + s * strW;
    const fy = (f) => padT + (f - minFret + 0.5) * fretH;

    // Fret lines + numbers
    for (let i = 0; i <= numFrets; i++) {
      const y = padT + i * fretH;
      svg.appendChild(el("line", {
        x1: sx(0), x2: sx(5), y1: y, y2: y,
        stroke: "var(--fret-wire)", "stroke-width": i === 0 || i === numFrets ? 2 : 1.2,
      }));
    }
    for (let f = minFret; f <= maxFret; f++) {
      if (INLAY_FRETS.includes(f)) {
        svg.appendChild(el("text", {
          x: 11, y: fy(f) + 4, "text-anchor": "middle", "font-size": 10.5, fill: "var(--text-muted)",
        }, String(f)));
        svg.appendChild(el("circle", {
          cx: sx(2.5), cy: fy(f), r: 3.2, fill: "var(--inlay)",
        }));
      }
    }

    // String lines
    for (let s = 0; s <= 5; s++) {
      svg.appendChild(el("line", {
        x1: sx(s), x2: sx(s), y1: padT, y2: padT + numFrets * fretH,
        stroke: "var(--string-color)", "stroke-width": 1.1 + (5 - s) * 0.16,
      }));
    }

    // Sight lines
    for (const t of targets) {
      svg.appendChild(el("line", {
        x1: sx(rStr), y1: fy(rFret), x2: sx(t.s), y2: fy(t.f),
        stroke: t.dir === "asc" ? "var(--ok)" : "var(--accent)", "stroke-width": 1.4, opacity: 0.48,
      }));
    }

    // Target dots with explicit A1 / A2 / D1 / D2 labels
    for (const t of targets) {
      const isAsc = t.dir === "asc";
      svg.appendChild(el("circle", {
        cx: sx(t.s),
        cy: fy(t.f),
        r: 9.8,
        fill: isAsc ? "var(--ok)" : "var(--tone)",
      }));
      svg.appendChild(el("text", {
        x: sx(t.s),
        y: fy(t.f) + 3.4,
        "text-anchor": "middle",
        "font-size": 8.8,
        "font-weight": 800,
        fill: isAsc ? "#fff" : "var(--tone-text)",
      }, shortShapeCode(t.shapeId)));
    }

    // Root dot
    svg.appendChild(el("circle", { cx: sx(rStr), cy: fy(rFret), r: 9.8, fill: "var(--accent)" }));
    svg.appendChild(el("text", {
      x: sx(rStr), y: fy(rFret) + 3.5, "text-anchor": "middle",
      "font-size": 10, "font-weight": 700, fill: "#fff",
    }, "R"));

    container.innerHTML = "";
    container.appendChild(svg);
  }

  /**
   * Interactive Lab (Chapter 3): pick root anywhere, choose interval/chord, toggle G-B compensation band
   */
  function initShapeLab(rootEl) {
    let rStr = 2; // D string
    let rFret = 7; // A3
    let mode = "3"; // interval key or chord preset key
    let shapeFilter = "all";
    let showLines = true;

    const fbBox = rootEl.querySelector("[data-role='board']");
    const infoBox = rootEl.querySelector("[data-role='info']");
    const shapeBtnsBox = rootEl.querySelector("[data-role='shape-btns']");
    const rootReadout = rootEl.querySelector("[data-role='root-readout']");

    function activeIntervals() {
      if (CHORD_PRESETS[mode]) return CHORD_PRESETS[mode].intervals;
      return [mode];
    }

    function renderShapeButtons() {
      if (!shapeBtnsBox) return;
      shapeBtnsBox.innerHTML = "";
      if (CHORD_PRESETS[mode]) {
        const span = document.createElement("span");
        span.className = "ctrl-label";
        span.textContent = "组合模式默认显示全部单八度环绕形状";
        shapeBtnsBox.appendChild(span);
        return;
      }
      const def = SHAPES[mode];
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = "chip-btn" + (shapeFilter === "all" ? " active" : "");
      allBtn.textContent = "环绕全部形状";
      allBtn.addEventListener("click", () => { shapeFilter = "all"; render(); });
      shapeBtnsBox.appendChild(allBtn);
      def.shapes.forEach((sh) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn" + (shapeFilter === sh.id ? " active" : "");
        b.textContent = sh.label;
        b.addEventListener("click", () => { shapeFilter = sh.id; render(); });
        shapeBtnsBox.appendChild(b);
      });
    }

    function render() {
      renderShapeButtons();
      const ivs = activeIntervals();
      const targets = [];
      ivs.forEach((iv) => {
        const f = CHORD_PRESETS[mode] ? "all" : shapeFilter;
        targets.push(...computeShapeTargets(rStr, rFret, iv, f, 0, 15));
      });

      const markers = [{ s: rStr, f: rFret, kind: "root", label: "R" }];
      const lines = [];
      targets.forEach((t) => {
        markers.push({
          s: t.s,
          f: t.f,
          kind: t.compensated ? "comp" : "tone",
          label: CHORD_PRESETS[mode] ? t.interval : shortShapeCode(t.shapeId),
        });
        if (showLines) {
          lines.push({ s1: rStr, f1: rFret, s2: t.s, f2: t.f, compensated: t.compensated });
        }
      });

      if (rootReadout) {
        rootReadout.textContent = `${STRING_LABELS[rStr]} 弦 第 ${rFret} 品（${noteNameAt(rStr, rFret)}）`;
      }

      renderHorizontalFretboard(fbBox, {
        minFret: 0,
        maxFret: 15,
        markers,
        lines,
        showGBBand: true,
        onClickFret: (s, f) => {
          rStr = s;
          rFret = f;
          render();
        },
      });

      const compCount = targets.filter((t) => t.compensated).length;
      if (infoBox) {
        const label = CHORD_PRESETS[mode] ? CHORD_PRESETS[mode].label : SHAPES[mode].name;
        const desc = CHORD_PRESETS[mode]
          ? "已叠加显示该七和弦在单八度内的所有基础和弦音两点关系。"
          : SHAPES[mode].desc;
        infoBox.innerHTML =
          `<strong>${label}</strong> · ${desc}<br>` +
          `当前位置共命中 <strong>${targets.length}</strong> 个目标音，其中 ` +
          `<strong>${compCount}</strong> 个跨越了 G–B 弦边界` +
          (compCount > 0 ? "（已按标准调弦自动补偿，并以琥珀色虚线环标出）" : "（未跨 G–B 弦，保持标准纯四度形状）") +
          "。";
      }
    }

    rootEl.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        rootEl.querySelectorAll("[data-mode]").forEach((x) => x.classList.remove("active"));
        btn.classList.add("active");
        mode = btn.getAttribute("data-mode");
        shapeFilter = "all";
        render();
      });
    });

    const lineToggle = rootEl.querySelector("[data-role='toggle-lines']");
    if (lineToggle) {
      lineToggle.addEventListener("click", () => {
        showLines = !showLines;
        lineToggle.classList.toggle("active", showLines);
        render();
      });
    }

    const strSel = rootEl.querySelector("[data-role='root-str']");
    const fretSel = rootEl.querySelector("[data-role='root-fret']");
    if (strSel && fretSel) {
      strSel.addEventListener("change", () => { rStr = Number(strSel.value); render(); });
      fretSel.addEventListener("change", () => { rFret = Number(fretSel.value); render(); });
    }

    render();
  }

  /**
   * Static clean reference cards for the 6 basic chord tones (Chapter 3)
   */
  function initBasicShapeCards(gridEl) {
    const configs = [
      { key: "3", rStr: 2, rFret: 7, minF: 3, maxF: 12, sub: "示例根音：4D 弦 7 品 (A)" },
      { key: "5", rStr: 1, rFret: 7, minF: 3, maxF: 11, sub: "示例根音：5A 弦 7 品 (E)" },
      { key: "7", rStr: 1, rFret: 7, minF: 5, maxF: 12, sub: "示例根音：5A 弦 7 品 (E)" },
      { key: "b3", rStr: 2, rFret: 7, minF: 3, maxF: 11, sub: "示例根音：4D 弦 7 品 (A)" },
      { key: "b5", rStr: 2, rFret: 7, minF: 4, maxF: 10, sub: "示例根音：4D 弦 7 品 (A)" },
      { key: "b7", rStr: 1, rFret: 7, minF: 4, maxF: 11, sub: "示例根音：5A 弦 7 品 (E)" },
    ];
    gridEl.innerHTML = "";
    configs.forEach((cfg) => {
      const def = SHAPES[cfg.key];
      const targets = computeShapeTargets(cfg.rStr, cfg.rFret, cfg.key, "all", 0, 15);
      const card = document.createElement("div");
      card.className = "shape-mini-card";
      card.innerHTML = `<h4>${def.name}</h4><p>${cfg.sub} · ${def.shapes.length} 个形状</p><div data-svg></div>`;
      gridEl.appendChild(card);
      renderVerticalDiagram(card.querySelector("[data-svg]"), cfg.rStr, cfg.rFret, cfg.minF, cfg.maxF, targets);
    });
  }

  /**
   * Chapter 2 Interactive Root-Note Finder Quiz
   */
  function initRootTrainer(rootEl) {
    let targetNote = "G";
    let mode = "zone"; // "single" | "zone" | "all"
    let singleStr = 0; // 6E
    let zoneSet = 0; // 0: EAD, 1: ADG, 2: DGB, 3: GBe
    let zoneStart = 1; // 1..5
    let revealed = false;

    const fbBox = rootEl.querySelector("[data-role='board']");
    const promptNoteEl = rootEl.querySelector("[data-role='target-note']");
    const promptScopeEl = rootEl.querySelector("[data-role='target-scope']");
    const statusEl = rootEl.querySelector("[data-role='status']");
    const revealBtn = rootEl.querySelector("[data-role='reveal']");
    const nextBtn = rootEl.querySelector("[data-role='next']");
    const modeSel = rootEl.querySelector("[data-role='mode']");
    const strSel = rootEl.querySelector("[data-role='single-str']");
    const zoneSel = rootEl.querySelector("[data-role='zone-set']");
    const fretSel = rootEl.querySelector("[data-role='zone-fret']");

    function getZoneBounds() {
      if (mode === "single") {
        return { strMin: singleStr, strMax: singleStr, fretMin: 1, fretMax: 12, label: `单弦：${STRING_LABELS[singleStr]} 弦（1–12 品）` };
      }
      if (mode === "zone") {
        const names = ["6E-5A-4D", "5A-4D-3G", "4D-3G-2B", "3G-2B-1e"];
        return { strMin: zoneSet, strMax: zoneSet + 2, fretMin: zoneStart, fretMax: zoneStart + 4, label: `限制区：${names[zoneSet]} 弦（${zoneStart}–${zoneStart + 4} 品）` };
      }
      return { strMin: 0, strMax: 5, fretMin: 0, fretMax: 15, label: "全指板（0–15 品）" };
    }

    function render() {
      const z = getZoneBounds();
      if (strSel) strSel.style.display = mode === "single" ? "" : "none";
      if (zoneSel) zoneSel.style.display = mode === "zone" ? "" : "none";
      if (fretSel) fretSel.style.display = mode === "zone" ? "" : "none";

      if (promptNoteEl) promptNoteEl.textContent = targetNote;
      if (promptScopeEl) promptScopeEl.textContent = z.label;
      if (revealBtn) revealBtn.textContent = revealed ? "隐藏答案" : "显示答案";

      const markers = [];
      let count = 0;
      for (let s = z.strMin; s <= z.strMax; s++) {
        for (let f = z.fretMin; f <= z.fretMax; f++) {
          if (noteNameAt(s, f) === targetNote) {
            count++;
            if (revealed) {
              markers.push({ s, f, kind: "root", label: targetNote });
            }
          }
        }
      }

      if (statusEl) {
        statusEl.textContent = revealed
          ? `已揭晓：当前范围内共有 ${count} 个 ${targetNote} 音。弹完每个音并念出声！`
          : `先在吉他上找到当前范围内所有的 ${targetNote} 音（共 ${count} 个），再点「显示答案」核对。`;
      }

      renderHorizontalFretboard(fbBox, {
        minFret: 0,
        maxFret: 15,
        zone: mode === "all" ? null : z,
        markers,
      });
    }

    function nextNote() {
      let next = NOTE_NAMES[Math.floor(Math.random() * NOTE_NAMES.length)];
      if (next === targetNote) next = NOTE_NAMES[(NOTE_NAMES.indexOf(next) + 3) % 12];
      targetNote = next;
      revealed = false;
      render();
    }

    revealBtn && revealBtn.addEventListener("click", () => { revealed = !revealed; render(); });
    nextBtn && nextBtn.addEventListener("click", nextNote);
    modeSel && modeSel.addEventListener("change", () => { mode = modeSel.value; revealed = false; render(); });
    strSel && strSel.addEventListener("change", () => { singleStr = Number(strSel.value); revealed = false; render(); });
    zoneSel && zoneSel.addEventListener("change", () => { zoneSet = Number(zoneSel.value); revealed = false; render(); });
    fretSel && fretSel.addEventListener("change", () => { zoneStart = Number(fretSel.value); revealed = false; render(); });

    render();
  }

  /**
   * Chapter 1 Mini Demo: Show how the same ascending b3 shape lives in many harmonic devices
   */
  function initReuseDemo(rootEl) {
    const devices = [
      { id: "mPent", label: "小调五声", extras: [["b3", "asc2"], ["5", "asc1"], ["b7", "asc1"]] },
      { id: "dorian", label: "Dorian", extras: [["b3", "asc2"], ["5", "asc1"], ["b7", "asc1"]] },
      { id: "aeolian", label: "自然小调 (Aeolian)", extras: [["b3", "asc2"], ["5", "asc1"], ["b7", "asc1"]] },
      { id: "m7b5", label: "半减七 (m7b5)", extras: [["b3", "asc2"], ["b5", "asc1"], ["b7", "asc1"]] },
      { id: "min7", label: "小七琶音 (Min7)", extras: [["b3", "asc2"], ["5", "asc1"], ["b7", "asc1"]] },
    ];
    const rStr = 1; // A string
    const rFret = 5; // D3
    const fbBox = rootEl.querySelector("[data-role='board']");
    const noteBox = rootEl.querySelector("[data-role='note']");

    function render(devId) {
      const dev = devices.find((d) => d.id === devId) || devices[0];
      const markers = [{ s: rStr, f: rFret, kind: "root", label: "R" }];
      const lines = [];
      // Always highlight ascending b3 shape 2 (the shared shape!)
      const b3 = computeShapeTargets(rStr, rFret, "b3", "asc2", 0, 12);
      b3.forEach((t) => {
        markers.push({ s: t.s, f: t.f, kind: "ok", label: "b3" });
        lines.push({ s1: rStr, f1: rFret, s2: t.s, f2: t.f, compensated: false });
      });
      dev.extras.forEach(([iv, sh]) => {
        if (iv === "b3") return;
        computeShapeTargets(rStr, rFret, iv, sh, 0, 12).forEach((t) => {
          markers.push({ s: t.s, f: t.f, kind: "tone", label: iv });
        });
      });
      renderHorizontalFretboard(fbBox, { minFret: 0, maxFret: 10, markers, lines, fretW: 56 });
      if (noteBox) {
        noteBox.innerHTML = `在 <strong>${dev.label}</strong> 中，绿色的 <code>R → b3（上行 2）</code> 几何关系完全不变——学会一个两点形状，就能横跨多个音阶、和弦与琶音复用。`;
      }
    }

    rootEl.querySelectorAll("[data-device]").forEach((btn) => {
      btn.addEventListener("click", () => {
        rootEl.querySelectorAll("[data-device]").forEach((x) => x.classList.remove("active"));
        btn.classList.add("active");
        render(btn.getAttribute("data-device"));
      });
    });

    render("mPent");
  }

  /**
   * Chapter 2 Interactive 12-Fret Note Reference Map (helps beginners learn BEFORE blind drills)
   */
  function initNoteReferenceMap(rootEl) {
    if (!rootEl) return;
    const NATURALS = new Set(["C", "D", "E", "F", "G", "A", "B"]);
    const HALF_PAIRS = new Set(["E", "F", "B", "C"]);
    const LANDMARKS = new Set([0, 3, 5, 7, 9, 12]);
    let filter = "naturals"; // naturals | half | landmarks | C | A
    let picked = null;

    const fbBox = rootEl.querySelector("[data-role='board']");
    const readout = rootEl.querySelector("[data-role='readout']");

    function render() {
      const markers = [];
      for (let s = 0; s <= 5; s++) {
        for (let f = 0; f <= 12; f++) {
          const nm = noteNameAt(s, f);
          let show = false;
          let kind = "tone";
          if (filter === "naturals" && NATURALS.has(nm)) {
            show = true;
            kind = nm === "C" ? "root" : (nm === "E" || nm === "F" || nm === "B") ? "ok" : "tone";
          } else if (filter === "half" && HALF_PAIRS.has(nm)) {
            show = true;
            kind = (nm === "E" || nm === "F") ? "comp" : "root";
          } else if (filter === "landmarks" && LANDMARKS.has(f)) {
            show = true;
            kind = f === 0 || f === 12 ? "root" : "ok";
          } else if ((filter === "C" || filter === "A") && nm === filter) {
            show = true;
            kind = "root";
          }
          if (show) markers.push({ s, f, kind, label: nm });
        }
      }

      if (picked) {
        markers.push({ s: picked.s, f: picked.f, kind: "comp", label: noteNameAt(picked.s, picked.f), r: 12.5 });
      }

      renderHorizontalFretboard(fbBox, {
        minFret: 0,
        maxFret: 12,
        markers,
        onClickFret: (s, f) => {
          picked = { s, f };
          const nm = noteNameAt(s, f);
          if (readout) {
            readout.innerHTML = `点击查询：<strong>${STRING_LABELS[s]} 弦 第 ${f} 品 = ${nm}</strong>（高八度同音在同弦第 ${f <= 3 ? f + 12 : f} 品${f === 0 ? " / 12 品" : ""}）`;
          }
          render();
        },
      });
    }

    rootEl.querySelectorAll("[data-ref-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        rootEl.querySelectorAll("[data-ref-filter]").forEach((x) => x.classList.remove("active"));
        btn.classList.add("active");
        filter = btn.getAttribute("data-ref-filter");
        picked = null;
        render();
      });
    });

    render();
  }

  global.FretboardApp = {
    NOTE_NAMES,
    STRING_OPEN_MIDI,
    STRING_LABELS,
    SHAPES,
    CHORD_PRESETS,
    shortShapeCode,
    getCompOffset,
    noteNameAt,
    computeShapeTargets,
    renderHorizontalFretboard,
    initShapeLab,
    initBasicShapeCards,
    initNoteReferenceMap,
    initRootTrainer,
    initReuseDemo,
  };
})(window);
