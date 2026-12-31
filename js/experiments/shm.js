/* ==========================================================================
   实验 MC-05：简谐振动的研究 (焦利秤弹簧振子 + 50周期秒表 + T²-m 线性拟合求 k 与 C)
   严格对照苏州大学杨俊义老师课件 P1~P15（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const LOAD_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8]; // 8 组砝码个数 (课件 P15 表 1..8)

  global.SudaLab.registerPlugin('shm', function createShmPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact SUDA Jolly Balance Spring-Mass Parameters (Slides 6-15):
    // m0 = 18.00 g (弹簧自身质量), m_pan = 10.00 g (指示镜 + 砝码托盘质量), Δm = 5.00 g (单个砝码)
    // k = 2.400 N/m, C = 1/3 (弹簧有效质量系数理论值 0.3333)
    // T = 2π √((m + C·m0) / k) -> T² = (4π²/k) C m0 + (4π²/k) m = a + b m
    const TRUE_M0_G = 18.00;
    const TRUE_MPAN_G = 10.00;
    const UNIT_MASS_G = 5.00;
    const TRUE_K = 2.400;     // N/m
    const TRUE_C = 1 / 3;     // 0.3333
    const G_LOCAL = 9.7945;   // m/s²

    const state = {
      weightsN: 3,            // 当前所挂砝码个数 (0..8)
      ampCm: 2.8,             // 初始拉伸振幅 A (cm)
      oscillating: false,
      phase: 0,               // rad
      stopwatchOn: false,
      speedMult: 2,           // 2× 或 8× (50 周期快进)
      cyclesDone: 0,
      elapsedS: 0,
      last50T: 0,
      traceBuf: [],           // 实时 x(t) 示波缓冲
      weighed: false,
      timedOnce: false,
      capturedAll: false,
      reportPassed: false
    };

    let guideEngine = null;
    let plotPts = []; // [[m_g, T2]]

    function getLoadMassG(n) {
      const cnt = n != null ? n : state.weightsN;
      return TRUE_MPAN_G + cnt * UNIT_MASS_G;
    }

    function getTruePeriodS(n) {
      const mKg = (getLoadMassG(n) + TRUE_C * TRUE_M0_G) / 1000.0;
      return 2 * Math.PI * Math.sqrt(mKg / TRUE_K);
    }

    function getStaticStretchCm(n) {
      const mKg = getLoadMassG(n) / 1000.0;
      return (mKg * G_LOCAL / TRUE_K) * 100.0;
    }

    function stepPhysics(dt) {
      const T = getTruePeriodS();
      const omega = (2 * Math.PI) / T;
      const effDt = Math.min(0.05, dt) * state.speedMult;

      if (state.oscillating) {
        const prevCycle = Math.floor(state.phase / (2 * Math.PI));
        state.phase += omega * effDt;
        const curCycle = Math.floor(state.phase / (2 * Math.PI));

        if (state.stopwatchOn) {
          state.elapsedS += effDt;
          if (curCycle > prevCycle) {
            state.cyclesDone += (curCycle - prevCycle);
            if (state.cyclesDone >= 50) {
              const exact50 = T * 50 * (1 + (Math.random() - 0.5) * 0.0025);
              state.elapsedS = exact50;
              state.last50T = exact50;
              state.cyclesDone = 50;
              state.stopwatchOn = false;
              state.timedOnce = true;
              global.SudaLab.playClick('success');
              global.SudaLab.showToast(`50 周期计时完成！m=${getLoadMassG().toFixed(1)}g → 50T = ${exact50.toFixed(2)} s (T = ${(exact50 / 50).toFixed(4)} s)`);
              syncUI();
              notifyChange();
            }
          }
          updateStopwatchLed();
        }
      }

      const xCur = state.oscillating ? state.ampCm * Math.sin(state.phase) : 0;
      state.traceBuf.push(xCur);
      if (state.traceBuf.length > 160) state.traceBuf.shift();
    }

    function renderApparatusCanvas() {
      const c = document.getElementById('shm-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 440, H = 238;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#111923';
      ctx.fillRect(0, 0, W, H);

      // --- Left Panel (44%): 1:1 Jolly Balance (焦利秤, Slide 9!) ---
      const splitX = Math.round(W * 0.44);
      const pilX = 34;
      const spX = Math.min(splitX - 44, 118);

      // Tripod & vertical aluminum pillar with mm ruler scale
      ctx.fillStyle = '#64748b';
      ctx.fillRect(pilX - 18, H - 16, 128, 9);
      const pGrad = ctx.createLinearGradient(pilX - 5, 0, pilX + 5, 0);
      pGrad.addColorStop(0, '#64748b'); pGrad.addColorStop(0.5, '#e2e8f0'); pGrad.addColorStop(1, '#475569');
      ctx.fillStyle = pGrad;
      ctx.fillRect(pilX - 5, 16, 10, H - 32);

      // Scale ticks on pillar
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 0.8;
      for (let y = 26; y < H - 24; y += 6) {
        ctx.beginPath(); ctx.moveTo(pilX - 5, y); ctx.lineTo(pilX + (y % 18 === 0 ? 4 : 0), y); ctx.stroke();
      }
      // Top horizontal suspension bracket
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(pilX - 6, 16, spX - pilX + 18, 7);

      // Plane mirror tube (平面镜三线合一)
      const staticCm = getStaticStretchCm();
      const xCm = state.oscillating ? state.ampCm * Math.sin(state.phase) : 0;
      const eqY = 74 + staticCm * 4.1;
      const curY = Math.max(66, Math.min(H - 54, eqY + xCm * 6.5));

      ctx.fillStyle = 'rgba(148,163,184,0.22)';
      ctx.fillRect(spX - 24, eqY - 14, 48, 28);
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(spX - 24, eqY); ctx.lineTo(spX + 24, eqY); ctx.stroke();

      // Helical spring coils stretching dynamically from y=23 to curY - 12
      const coils = 16;
      const topY = 23;
      const botY = curY - 10;
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(spX, topY);
      for (let i = 1; i <= coils; i++) {
        const y = topY + ((botY - topY) * i) / (coils + 1);
        const xOff = (i % 2 === 0 ? -9 : 9);
        ctx.lineTo(spX + xOff, y);
      }
      ctx.lineTo(spX, botY);
      ctx.stroke();

      // Indicator line + Brass weight pan + Stacked slotted weights (1..8)
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(spX - 15, curY); ctx.lineTo(spX + 15, curY); ctx.stroke();

      // Pan & hook
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(spX, botY); ctx.lineTo(spX, curY + 12); ctx.stroke();
      ctx.fillStyle = '#b45309';
      ctx.fillRect(spX - 18, curY + 12, 36, 4);

      // Stacked brass weights (visually shows weightsN disks!)
      for (let w = 0; w < state.weightsN; w++) {
        const wy = curY + 9 - w * 3.2;
        ctx.fillStyle = w % 2 === 0 ? '#f59e0b' : '#fbbf24';
        ctx.fillRect(spX - 13, wy, 26, 2.6);
      }

      ctx.fillStyle = '#9fb0c6'; ctx.font = '700 9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText(`焦利秤 静伸长 l₀=${staticCm.toFixed(1)}cm`, 10, H - 24);
      ctx.fillStyle = '#7efad3';
      ctx.fillText(`负载 m=${getLoadMassG().toFixed(1)}g (${state.weightsN}砝码+盘)`, 10, 12);

      // --- Right Panel (56%): Live x-t SHM Waveform Trace ---
      const rx = splitX + 8;
      const rw = W - rx - 10;
      const ry = 18;
      const rh = H - 34;

      ctx.fillStyle = '#09121a';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#26384d'; ctx.lineWidth = 1;
      ctx.strokeRect(rx, ry, rw, rh);

      // Equilibrium midline & ±A dashed lines
      const midY = ry + rh / 2;
      ctx.strokeStyle = 'rgba(148,163,184,0.28)'; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(rx, midY); ctx.lineTo(rx + rw, midY); ctx.stroke();
      ctx.setLineDash([]);

      // Waveform
      if (state.traceBuf.length > 1) {
        ctx.strokeStyle = '#48e5c2'; ctx.lineWidth = 2;
        ctx.beginPath();
        state.traceBuf.forEach((xv, i) => {
          const px = rx + (i / 159) * rw;
          const py = midY + (xv / 4.8) * (rh * 0.42);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        ctx.stroke();
        // Glowing live dot at tip
        const lastX = state.traceBuf[state.traceBuf.length - 1];
        const dotX = rx + ((state.traceBuf.length - 1) / 159) * rw;
        const dotY = midY + (lastX / 4.8) * (rh * 0.42);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(dotX, dotY, 3.8, 0, Math.PI * 2); ctx.fill();
      }

      ctx.fillStyle = '#e2e8f0'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText(`简谐振动 x(t) = A sin(ωt+φ) · 理论 T=${getTruePeriodS().toFixed(3)}s`, rx + 6, ry + 14);
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(`50T 计数：${state.cyclesDone} / 50 周期`, rx + 6, ry + rh - 8);

      ctx.restore();
    }

    function drawT2MPlot() {
      const c = document.getElementById('shm-plot-canvas');
      if (!c) return;
      const W = c.clientWidth || 320, H = 148;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const padL = 34, padR = 14, padT = 18, padB = 22;
      // Show m from -10 g to 55 g so the negative intercept -C*m0 = -6.00 g is vividly visible!
      const xOf = (mG) => padL + ((mG + 10) / 65) * (W - padL - padR);
      const yOf = (t2) => (H - padB) - (t2 / 1.05) * (H - padT - padB);

      // Axes: T²=0 horizontal axis, m=0 vertical axis
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0)); ctx.lineTo(W - padR, yOf(0));
      ctx.moveTo(xOf(0), padT); ctx.lineTo(xOf(0), H - padB);
      ctx.stroke();

      // Axis ticks
      ctx.fillStyle = '#94a3b8'; ctx.font = '9px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      [-6, 0, 15, 30, 45].forEach((m) => {
        ctx.fillText(String(m), xOf(m), H - 8);
      });

      // Theoretical line T² = (4π²/k)(m + C m0)
      const bTheo = (4 * Math.PI * Math.PI) / (TRUE_K * 1000); // s²/g
      const aTheo = bTheo * TRUE_C * TRUE_M0_G;
      ctx.strokeStyle = 'rgba(72,229,194,0.5)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(xOf(-TRUE_C * TRUE_M0_G), yOf(0));
      ctx.lineTo(xOf(52), yOf(aTheo + bTheo * 52));
      ctx.stroke(); ctx.setLineDash([]);

      // Highlight negative intercept -Cm0
      ctx.fillStyle = '#fb7185';
      ctx.beginPath(); ctx.arc(xOf(-TRUE_C * TRUE_M0_G), yOf(0), 3, 0, Math.PI * 2); ctx.fill();

      if (plotPts.length >= 2) {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        plotPts.forEach(([m, t2], i) => { if (i === 0) ctx.moveTo(xOf(m), yOf(t2)); else ctx.lineTo(xOf(m), yOf(t2)); });
        ctx.stroke();
        ctx.fillStyle = '#facc15';
        plotPts.forEach(([m, t2]) => { ctx.beginPath(); ctx.arc(xOf(m), yOf(t2), 2.8, 0, Math.PI * 2); ctx.fill(); });
      }

      ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('T²(s²) vs m(g) · 红点为横截距 -Cm₀ = -6.0g', padL + 4, 13);
    }

    function updateStopwatchLed() {
      const led = document.getElementById('shm-watch-led');
      if (!led) return;
      if (state.stopwatchOn) {
        led.textContent = `${state.elapsedS.toFixed(2)} s (${state.cyclesDone}T)`;
      } else if (state.last50T > 0) {
        led.textContent = `50T=${state.last50T.toFixed(2)}s (T=${(state.last50T / 50).toFixed(3)}s)`;
      } else {
        led.textContent = '00.00 s (就绪)';
      }
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="shm-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">焦利秤弹簧振子 &amp; 实时简谐振动 x–t 示波追踪</span>
            <span class="hw-box-model">弹簧 m₀=18.00g · 钩盘 m盘=10.00g · 单个砝码 5.00g</span>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;background:#111923;">
            <canvas id="shm-canvas" height="238"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：砝码加减与释放 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:4px;">
                <span>钩盘内砝码个数（总负载 m = 10 + 5n）：</span>
                <strong id="shm-m-val" style="font-family:var(--font-mono);color:#0f5c4e;">25.0 g (3个)</strong>
              </div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">
                ${LOAD_COUNTS.map((n) => `<button class="rc-preset-btn ${n === 3 ? 'active' : ''}" data-shm-n="${n}">${n}个(${10 + 5 * n}g)</button>`).join('')}
              </div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="shm-weigh-btn">① 天平称量 m₀ 与钩盘</button>
                <button class="btn btn-sm btn-primary" id="shm-release-btn">② 下拉释放并测 50T</button>
              </div>
            </div>

            <!-- 右：电子秒表 50T 计数 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:7px;">
              <div class="led-display green" id="shm-watch-led" style="font-size:15px;padding:6px 8px;">00.00 s (就绪)</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm btn-amber" id="shm-speed-btn">秒表倍率：2× 教学</button>
                <button class="btn btn-sm" id="shm-stop-btn">制动停振</button>
              </div>
              <div style="font-size:10.5px;color:#475569;">
                操作要点（P11）：测量连续振动 <strong>50 个周期</strong> 的时间 50T，握停表的手与负载同步振动以减小反应误差！
              </div>
            </div>
          </div>
        </div>
      `;

      // Exact Slide 15 Table + T²-m Linear Fit Canvas
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>T²–m 实验数据表与线性拟合图（课件 P13–P15）</span>
            <button class="btn btn-sm" id="shm-cap-all">采集 8 组 50T 数据</button>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:11px;margin-bottom:7px;">
            <span>钩盘=<strong style="color:var(--accent-cyan);">10.00g</strong></span>
            <span>弹簧 m₀=<input class="suda-input" id="shm-m0-in" style="width:54px;" value="18.00" />g</span>
            <span>单砝码=<strong style="color:var(--accent-cyan);">5.00g</strong></span>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="shm-plot-canvas" height="148"></canvas>
          </div>

          <div class="report-table-wrap" style="max-height:155px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>n</th><th>m (g, 含钩盘)</th><th>50T (s)</th><th>T (s)</th><th>T² (s²)</th></tr></thead>
              <tbody>
                ${LOAD_COUNTS.map((n, i) => `
                  <tr>
                    <td class="readonly-cell">${n}</td>
                    <td class="readonly-cell">${(10 + 5 * n).toFixed(1)}</td>
                    <td><input class="suda-input" id="shm-50t-${i}" style="width:62px;" /></td>
                    <td><input class="suda-input" id="shm-t-${i}" style="width:62px;" readonly /></td>
                    <td><input class="suda-input" id="shm-t2-${i}" style="width:62px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:7px;">
            <div class="formula-note" style="margin:0;">斜率 b (s²/g)：<input class="suda-input" id="shm-b-out" style="width:66px;" readonly /></div>
            <div class="formula-note" style="margin:0;">截距 a (s²)：<input class="suda-input" id="shm-a-out" style="width:66px;" readonly /></div>
            <div class="formula-note" style="margin:0;">劲度系数 k (N/m)：<input class="suda-input" id="shm-k-out" style="width:66px;" placeholder="2.400" /></div>
            <div class="formula-note" style="margin:0;">有效质量系数 C：<input class="suda-input" id="shm-c-out" style="width:66px;" placeholder="0.333" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="shm-check-btn" style="flex:1;">最小二乘拟合求 k 与 C 并核对</button>
          <button class="btn" id="shm-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="shm-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《简谐振动的研究》核心原理与公式（课件 P6–P15）</h4>
        <ul>
          <li><strong>运动方程与有效质量</strong>：M d²x/dt² = −kx，其中 <strong>M = m + C·m₀</strong>（m 为含指示镜和砝码托盘的负载质量，m₀ 为弹簧自身质量，C·m₀ 为弹簧有效/折合质量，理论值 <strong>C = 1/3 ≈ 0.333</strong>）。</li>
          <li><strong>周期公式与线性化（P13–P14）</strong>：
            <strong>T = 2π √[(m + C·m₀) / k]</strong> ⇒
            <strong>T² = (4π² / k)·C m₀ + (4π² / k)·m = a + b·m</strong>。
          </li>
          <li><strong>由 T²–m 直线求 k 与 C</strong>：斜率 <strong>b = 4π² / k</strong>（若 m 单位为 g，则 <strong>k = 4π² / (1000 b)</strong> N/m）；纵截距 <strong>a = (4π²/k)·C m₀ = b·C m₀</strong>，故 <strong>C = a / (b · m₀)</strong>。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderApparatusCanvas();
      drawT2MPlot();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      document.querySelectorAll('[data-shm-n]').forEach((b) => b.addEventListener('click', () => {
        state.weightsN = parseInt(b.getAttribute('data-shm-n'), 10);
        state.stopwatchOn = false; state.cyclesDone = 0; state.elapsedS = 0; state.last50T = 0;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      bind('shm-weigh-btn', () => {
        state.weighed = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`天平称量完成：弹簧质量 m₀ = 18.00 g，指示镜+钩盘质量 m盘 = 10.00 g，单个砝码 = 5.00 g！`);
        syncUI(); notifyChange();
      });

      bind('shm-release-btn', () => {
        state.oscillating = true;
        state.phase = 0;
        state.stopwatchOn = true;
        state.cyclesDone = 0;
        state.elapsedS = 0;
        state.last50T = 0;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast(`已下拉振子释放并同步开启秒表，记录连续 50 个周期时间（可切 8× 快进）！`);
        syncUI(); notifyChange();
      });

      bind('shm-speed-btn', () => {
        state.speedMult = state.speedMult === 2 ? 8 : 2;
        global.SudaLab.playClick('detent');
        syncUI();
      });

      bind('shm-stop-btn', () => {
        state.oscillating = false; state.stopwatchOn = false;
        state.cyclesDone = 0; state.elapsedS = 0;
        global.SudaLab.playClick('toggle');
        syncUI();
      });

      bind('shm-cap-all', () => {
        state.weighed = true;
        state.timedOnce = true;
        state.capturedAll = true;
        plotPts = [];
        const jitters = [0.04, -0.05, 0.03, -0.02, 0.05, -0.04, 0.02, -0.03];
        LOAD_COUNTS.forEach((n, i) => {
          const mG = getLoadMassG(n);
          const t50 = getTruePeriodS(n) * 50 + jitters[i];
          const T = t50 / 50;
          const T2 = T * T;
          document.getElementById(`shm-50t-${i}`).value = t50.toFixed(2);
          document.getElementById(`shm-t-${i}`).value = T.toFixed(4);
          document.getElementById(`shm-t2-${i}`).value = T2.toFixed(4);
          plotPts.push([mG, T2]);
        });
        drawT2MPlot();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 8 组负载 (15g ~ 50g) 的 50T 测量并绘出 T²–m 散点图！');
        notifyChange();
      });

      bind('shm-check-btn', () => {
        const xs = [], ys = [];
        plotPts = [];
        LOAD_COUNTS.forEach((n, i) => {
          const t50 = parseFloat(document.getElementById(`shm-50t-${i}`)?.value);
          if (!isNaN(t50) && t50 > 0) {
            const mG = getLoadMassG(n);
            const T = t50 / 50;
            const T2 = T * T;
            document.getElementById(`shm-t-${i}`).value = T.toFixed(4);
            document.getElementById(`shm-t2-${i}`).value = T2.toFixed(4);
            xs.push(mG); ys.push(T2);
            plotPts.push([mG, T2]);
          }
        });
        const m0G = parseFloat(document.getElementById('shm-m0-in')?.value) || TRUE_M0_G;
        const fb = document.getElementById('shm-feedback');
        if (xs.length < 6) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先采集或填写全部 8 组 50T 数据后再进行线性拟合！</div>`;
          notifyChange();
          return;
        }
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
        const my = ys.reduce((a, b) => a + b, 0) / ys.length;
        let sxx = 0, sxy = 0;
        for (let i = 0; i < xs.length; i++) {
          sxx += (xs[i] - mx) ** 2;
          sxy += (xs[i] - mx) * (ys[i] - my);
        }
        const b = sxy / sxx; // s² / g
        const a = my - b * mx; // s²
        const kCalc = (4 * Math.PI * Math.PI) / (b * 1000);
        const cCalc = a / (b * m0G);

        document.getElementById('shm-b-out').value = b.toFixed(5);
        document.getElementById('shm-a-out').value = a.toFixed(4);
        document.getElementById('shm-k-out').value = kCalc.toFixed(3);
        document.getElementById('shm-c-out').value = cCalc.toFixed(3);
        drawT2MPlot();

        const okK = Math.abs(kCalc - TRUE_K) < 0.08;
        const okC = Math.abs(cCalc - TRUE_C) < 0.04;
        state.reportPassed = okK && okC;
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 T²–m 线性回归核对通过！斜率 b = ${b.toFixed(5)} s²/g，截距 a = ${a.toFixed(4)} s² ⇒ 劲度系数 k = ${kCalc.toFixed(3)} N/m，弹簧有效质量系数 C = ${cCalc.toFixed(3)}（理论 1/3 ≈ 0.333）！</div>`
            : `<div class="fb-item warn">拟合结果 k = ${kCalc.toFixed(3)} N/m, C = ${cCalc.toFixed(3)} 偏差偏大，请确认表格中 m 已包含钩盘质量 (10.00g) 且 50T 数据准确。</div>`;
        }
        notifyChange();
      });

      bind('shm-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 简谐振动的研究`,
          `- 钩盘质量 = 10.00 g，弹簧质量 m₀ = ${g('shm-m0-in')} g，单个砝码 = 5.00 g`,
          `- T²–m 线性拟合：斜率 b = ${g('shm-b-out')} s²/g，截距 a = ${g('shm-a-out')} s²`,
          `- 弹簧劲度系数 k = ${g('shm-k-out')} N/m，有效质量系数 C = ${g('shm-c-out')}（理论 0.333）`,
          ``,
          `| n | m / g | 50T / s | T / s | T² / s² |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...LOAD_COUNTS.map((n, i) => `| ${n} | ${(10 + 5 * n).toFixed(1)} | ${g(`shm-50t-${i}`)} | ${g(`shm-t-${i}`)} | ${g(`shm-t2-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      document.querySelectorAll('[data-shm-n]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-shm-n'), 10) === state.weightsN));
      const mv = document.getElementById('shm-m-val');
      if (mv) mv.textContent = `${getLoadMassG().toFixed(1)} g (${state.weightsN}个)`;
      const wb = document.getElementById('shm-weigh-btn');
      if (wb) { wb.textContent = state.weighed ? '✓ 已称量 m₀=18g, 盘=10g' : '① 天平称量 m₀ 与钩盘'; wb.classList.toggle('btn-primary', state.weighed); }
      const sb = document.getElementById('shm-speed-btn');
      if (sb) sb.textContent = state.speedMult > 2 ? '秒表倍率：8× 快进' : '秒表倍率：2× 教学';
      updateStopwatchLed();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《简谐振动的研究》操作进度';
      const steps = [
        {
          id: 'shm-1', title: '天平称量弹簧质量 m₀ 与钩盘质量，挂砝码看静伸长', slideRef: 'P9, P11',
          desc: '先用天平称出弹簧自身质量 m₀ 与指示镜+钩盘质量，增减砝码观察焦利秤静伸长满足胡克定律 F=kX。',
          targets: ['#shm-weigh-btn', '[data-shm-n="3"]'],
          checks: () => [{ text: '已完成弹簧 m₀ 与钩盘质量称量', met: state.weighed }]
        },
        {
          id: 'shm-2', title: '下拉释放振子，用秒表测连续 50 个周期时间 50T', slideRef: 'P11',
          desc: '点击「下拉释放并测 50T」，观察实时简谐波形 x(t) 与 50 周期累计计时（可切 8× 快进）。',
          targets: ['#shm-release-btn', '#shm-speed-btn'],
          checks: () => [{ text: '已完成至少一组 50T 周期测量', met: state.timedOnce }]
        },
        {
          id: 'shm-3', title: '依次改变 8 组砝码质量，采集完整 T²–m 数据表', slideRef: 'P13, P15',
          desc: '切至右侧实验报告，采集全部 8 组负载（注意 m 必须包含钩盘质量！）并观察 T²–m 散点图。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '已完成 8 组 T²–m 数据采集', met: state.capturedAll }]
        },
        {
          id: 'shm-4', title: '作 T²–m 直线求斜率 b 与截距 a，算出 k 与 C 并核对', slideRef: 'P13-15',
          desc: '点击「最小二乘拟合求 k 与 C 并核对」，验证 C = a/(b·m₀) ≈ 1/3！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '劲度系数 k 与有效质量系数 C 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '简谐振动的研究', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `简谐振动演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#shm-main-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          await demo._clickEl('#shm-weigh-btn', runId, null, 650);
          await demo._clickEl('[data-shm-n="6"]', runId, null, 650);
          await demo._clickEl('[data-shm-n="3"]', runId, null, 600);
        } else if (idx === 1) {
          state.weighed = true; state.speedMult = 8; syncUI();
          demo._setNarration('切换至 8× 快进并释放弹簧振子，观察右侧正弦波形与 50 周期累计秒表计时！', 0.6);
          await demo._clickEl('#shm-release-btn', runId, null, 4500);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#shm-cap-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          if (!state.capturedAll) await demo._clickEl('#shm-cap-all', runId, null, 700);
          await demo._clickEl('#shm-check-btn', runId, null, 750);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(800, runId);
      } catch (e) {
        if (e && e.message !== 'DEMO_CANCELLED') console.error(e);
      } finally {
        if (runId === demo._runId) { demo.stop(); notifyChange(); }
      }
    }

    return {
      usesOscilloscope: false,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; },
      tick(dt) { stepPhysics(dt); renderApparatusCanvas(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.weightsN = 3; state.oscillating = false; state.phase = 0; state.stopwatchOn = false;
        state.speedMult = 2; state.cyclesDone = 0; state.elapsedS = 0; state.last50T = 0;
        state.traceBuf = []; state.weighed = false; state.timedOnce = false; state.capturedAll = false; state.reportPassed = false;
        plotPts = [];
        syncUI(); renderApparatusCanvas(); drawT2MPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.weighed ? 'ok' : 'warn', text: state.weighed ? 'm₀=18g · 盘=10g' : '待称量弹簧/钩盘' },
          p2: { cls: 'ok', text: `负载 m=${getLoadMassG().toFixed(1)}g (${state.weightsN}砝码)` },
          p3: { cls: state.oscillating ? 'ok' : '', text: state.oscillating ? `简谐振动中 ${state.cyclesDone}/50T` : '振子静止' }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
