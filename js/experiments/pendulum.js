/* ==========================================================================
   实验 MC-03：单摆法测量重力加速度 (单摆测量仪 + FB213A 数量计时计数毫秒仪)
   严格对照苏州大学课件 P1~P42（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('pendulum', function createPendulumPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact Suzhou local gravity & Slide 23/33 FB213A parameters:
    // L1 = 61.30 cm (X1 = 2.00 cm, X2 = 63.30 cm), ball diameter d = 2.000 cm -> L = 60.30 cm = 0.6030 m
    // Suzhou g = 9.7945 m/s² -> T0 = 2π√(0.6030 / 9.7945) = 1.5590 s; with θ=5° correction: 10T ≈ 15.593 s (matches Slide 23 photo!)
    const TRUE_G = 9.7945;     // m/s² (苏州北纬 31.3°)
    const TRUE_D_CM = 2.000;   // 小钢球直径 2.000 cm (20.00 mm)
    const X1_BASE_CM = 2.00;   // 卷尺上端悬点 O 读数

    const state = {
      leveled: false,          // 底座三螺钉调铅垂 & 光电门对准球心
      l1Cm: 61.30,             // 悬点 O 到小球最低点距离 L1 = X2 - X1 (cm)
      angleDeg: 5.0,           // 水平限位控制初始摆角 θ (°), 课件要求 5°
      presetN: 10,             // FB213A 预置周期数 n (默认 10 次, Slide 33)
      speedMult: 1,            // 计时倍率: 1× 实速 | 5× 教学快进
      queryMode: false,        // FB213A 查询模式 (false: 显示总时间 t; true: 显示单周期 T=t/n)
      // Real-time pendulum physics
      swinging: false,
      theta: 0,                // rad
      omega: 0,                // rad/s
      counting: false,         // FB213A 执行计时中
      cyclesDone: 0,
      elapsedS: 0,
      lastTotalS: 0,
      lastSingleS: 0,
      gateFlash: 0,
      prevThetaSign: 0,
      lengthMeasured: false,
      periodMeasured: false,
      reportPassed: false
    };

    let guideEngine = null;

    function getEffectiveLengthM() {
      return (state.l1Cm - TRUE_D_CM / 2) / 100.0;
    }

    function getTheoreticalPeriodS(angleDeg) {
      const L = getEffectiveLengthM();
      const rad = (angleDeg * Math.PI) / 180;
      const corr = 1 + (rad * rad) / 16 + (11 * (rad ** 4)) / 3072;
      return 2 * Math.PI * Math.sqrt(L / TRUE_G) * corr;
    }

    function getStopperMCm() {
      return state.l1Cm * Math.tan((state.angleDeg * Math.PI) / 180);
    }

    function stepPhysics(dt) {
      if (state.gateFlash > 0) state.gateFlash = Math.max(0, state.gateFlash - dt * 3.5);
      if (!state.swinging) return;

      const L = getEffectiveLengthM();
      const effDt = Math.min(0.05, dt) * state.speedMult;
      const subSteps = Math.max(2, Math.ceil(effDt / 0.004));
      const h = effDt / subSteps;

      for (let i = 0; i < subSteps; i++) {
        const prevTh = state.theta;
        // True nonlinear pendulum ODE with tiny air damping
        const alpha = -(TRUE_G / L) * Math.sin(state.theta) - 0.0025 * state.omega;
        state.omega += alpha * h;
        state.theta += state.omega * h;

        // Detect crossing equilibrium θ = 0
        if ((prevTh <= 0 && state.theta > 0) || (prevTh >= 0 && state.theta < 0)) {
          state.gateFlash = 1.0;
          // Full period counted on positive-going zero crossings!
          if (prevTh <= 0 && state.theta > 0 && state.counting) {
            if (state.cyclesDone === 0 && state.elapsedS === 0) {
              // Start timer exactly on first positive crossing
              state.elapsedS = 0.0001;
            } else {
              state.cyclesDone++;
              if (state.cyclesDone >= state.presetN) {
                // Lock accurate FB213A reading with ±0.002 s jitter
                const exactT = getTheoreticalPeriodS(state.angleDeg) * state.presetN + (Math.random() - 0.5) * 0.004;
                state.elapsedS = exactT;
                state.lastTotalS = exactT;
                state.lastSingleS = exactT / state.presetN;
                state.counting = false;
                state.periodMeasured = true;
                global.SudaLab.playClick('success');
                global.SudaLab.showToast(`FB213A 计时完成！${state.presetN} 个周期总耗时 ${exactT.toFixed(3)} s（T = ${state.lastSingleS.toFixed(4)} s）`);
                syncUI();
                notifyChange();
                break;
              }
            }
          }
        }
        if (state.counting && state.elapsedS > 0) {
          state.elapsedS += h;
        }
      }
      if (state.counting) updateLedDisplay();
    }

    function renderCanvas() {
      const c = document.getElementById('pend-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 440, H = 236;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // Lab bench dark slate background
      ctx.fillStyle = '#121b24';
      ctx.fillRect(0, 0, W, H);

      const pivotX = W * 0.48;
      const pivotY = 26;
      const baseY = H - 20;

      // Vertical support pillar (left of pendulum)
      const pillarX = pivotX - 96;
      const pilGrad = ctx.createLinearGradient(pillarX - 5, 0, pillarX + 5, 0);
      pilGrad.addColorStop(0, '#64748b'); pilGrad.addColorStop(0.5, '#e2e8f0'); pilGrad.addColorStop(1, '#475569');
      ctx.fillStyle = pilGrad;
      ctx.fillRect(pillarX - 4, 14, 8, baseY - 14);

      // Top cross-arm + suspension clamp O (摆线固定装置)
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(pillarX - 6, pivotY - 8, 108, 10);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(pivotX - 8, pivotY - 10, 16, 14);

      // Base plate + 3 leveling screws (底座)
      ctx.fillStyle = '#475569';
      ctx.fillRect(pillarX - 36, baseY, 196, 10);
      ctx.fillStyle = state.leveled ? '#48e5c2' : '#f59e0b';
      ctx.fillRect(pillarX - 28, baseY + 10, 10, 6);
      ctx.fillRect(pillarX + 136, baseY + 10, 10, 6);

      // Tape measure alongside (卷尺读数 X1, X2)
      const scaleLenPx = Math.min(165, 95 + (state.l1Cm - 45) * 1.35);
      const bobR = 11;
      const stringPx = scaleLenPx - bobR;

      const rulerX = pivotX + 86;
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(rulerX, pivotY - 4, 18, scaleLenPx + 12);
      ctx.strokeStyle = '#854d0e'; ctx.lineWidth = 0.8;
      ctx.strokeRect(rulerX, pivotY - 4, 18, scaleLenPx + 12);
      for (let t = 0; t <= scaleLenPx + 4; t += 8) {
        ctx.beginPath(); ctx.moveTo(rulerX, pivotY + t); ctx.lineTo(rulerX + (t % 24 === 0 ? 10 : 5), pivotY + t); ctx.stroke();
      }
      ctx.fillStyle = '#fde68a'; ctx.font = '700 9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText(`X₁=${X1_BASE_CM.toFixed(2)}cm`, rulerX + 23, pivotY + 6);
      ctx.fillText(`X₂=${(X1_BASE_CM + state.l1Cm).toFixed(2)}cm`, rulerX + 23, pivotY + scaleLenPx + 4);
      ctx.fillStyle = '#7efad3';
      ctx.fillText(`L=L₁-d/2=${(state.l1Cm - TRUE_D_CM / 2).toFixed(2)}cm`, rulerX + 23, pivotY + scaleLenPx * 0.55);

      // Plumb reference dashed line
      ctx.strokeStyle = state.leveled ? 'rgba(72,229,194,0.35)' : 'rgba(251,191,36,0.35)';
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pivotX, pivotY); ctx.lineTo(pivotX, baseY); ctx.stroke();
      ctx.setLineDash([]);

      // Horizontal angle limiter ruler bar (水平限位装置 M = L1 tan θ)
      const limY = pivotY + stringPx;
      const stopOffsetPx = Math.min(72, stringPx * Math.sin((state.angleDeg * Math.PI) / 180) * 2.1);
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pivotX - 75, limY + 18); ctx.lineTo(pivotX + 75, limY + 18); ctx.stroke();
      // Stopper block on right
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(pivotX + stopOffsetPx + bobR - 2, limY - 6, 7, 26);

      // U-shaped Photogate sensor at lowest point (光电门)
      const gateY = pivotY + stringPx;
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(pivotX - 24, gateY - 6, 10, 14);
      ctx.fillRect(pivotX + 14, gateY - 6, 10, 14);
      // Infrared/red photogate beam
      ctx.strokeStyle = state.gateFlash > 0.2 ? '#48e5c2' : 'rgba(248, 113, 113, 0.75)';
      ctx.lineWidth = state.gateFlash > 0.2 ? 2.5 : 1.2;
      ctx.beginPath(); ctx.moveTo(pivotX - 14, gateY); ctx.lineTo(pivotX + 14, gateY); ctx.stroke();

      // Pendulum string & swinging steel bob (exaggerate small angle visually ×1.8 for crisp teaching clarity)
      const visualTheta = state.swinging
        ? state.theta * 1.9
        : (state.leveled ? 0 : 0.045);
      const bobX = pivotX + stringPx * Math.sin(visualTheta);
      const bobY = pivotY + stringPx * Math.cos(visualTheta);

      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(pivotX, pivotY); ctx.lineTo(bobX, bobY); ctx.stroke();

      // Shiny steel ball
      const bGrad = ctx.createRadialGradient(bobX - 3, bobY - 3, 2, bobX, bobY, bobR);
      bGrad.addColorStop(0, '#f8fafc');
      bGrad.addColorStop(0.5, '#94a3b8');
      bGrad.addColorStop(1, '#1e293b');
      ctx.fillStyle = bGrad;
      ctx.beginPath(); ctx.arc(bobX, bobY, bobR, 0, Math.PI * 2); ctx.fill();

      // Top-left live status overlay
      ctx.fillStyle = 'rgba(15,23,32,0.82)';
      ctx.fillRect(8, 8, 178, 52);
      ctx.fillStyle = '#e2e8f0'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText(`摆角 θ=${state.angleDeg.toFixed(1)}° | 限位 M=${getStopperMCm().toFixed(2)}cm`, 14, 24);
      ctx.fillStyle = state.leveled ? '#48e5c2' : '#fbbf24';
      ctx.fillText(state.leveled ? '✓ 摆线铅垂 · 光电门已对心' : '⚠ 待调底座铅垂与光电门', 14, 40);
      ctx.fillStyle = '#93c5fd';
      ctx.fillText(`光电门计次：${state.cyclesDone} / ${state.presetN} 周期`, 14, 54);

      ctx.restore();
    }

    function updateLedDisplay() {
      const nLed = document.getElementById('pend-led-n');
      const tLed = document.getElementById('pend-led-t');
      if (nLed) {
        if (state.queryMode && state.lastSingleS > 0) {
          nLed.textContent = '01';
        } else {
          nLed.textContent = String(state.counting ? state.cyclesDone : state.presetN).padStart(2, '0');
        }
      }
      if (tLed) {
        if (state.queryMode && state.lastSingleS > 0) {
          tLed.textContent = `${state.lastSingleS.toFixed(3)} s`;
        } else if (state.counting) {
          tLed.textContent = `${state.elapsedS.toFixed(3)} s`;
        } else if (state.lastTotalS > 0) {
          tLed.textContent = `${state.lastTotalS.toFixed(3)} s`;
        } else {
          tLed.textContent = '00.000 s';
        }
      }
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 左：单摆测量仪可视化 -->
          <div class="hw-box" id="pend-rig-box">
            <div class="hw-box-head">
              <span class="hw-box-title">单摆测量仪（铅垂限位 + 光电门）</span>
              <span class="hw-box-model">球径 d=2.000cm · tan θ = M/L₁</span>
            </div>

            <div class="hw-canvas-frame" style="margin-bottom:8px;background:#121b24;">
              <canvas id="pend-canvas" height="236"></canvas>
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="pend-level-btn">① 调平底座铅垂 &amp; 对准光电门</button>
              <button class="btn btn-sm btn-amber" id="pend-meas-len">② 读卷尺 X₁/X₂ &amp; 卡尺 d</button>
            </div>
          </div>

          <!-- 右：FB213A 数量计时计数毫秒仪 + 摆长/摆角控制 (Slide 23) -->
          <div class="hw-box dark" id="pend-fb213a-box">
            <div class="hw-box-head">
              <span class="hw-box-title">FB213A 型数量计时计数毫秒仪</span>
              <span class="hw-box-model">杭州精科仪器 · 分辨率 0.001 s</span>
            </div>

            <div style="display:grid;grid-template-columns:86px 1fr;gap:8px;margin-bottom:10px;">
              <div>
                <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">周期预置 n</div>
                <div class="led-display" id="pend-led-n">10</div>
              </div>
              <div>
                <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">计时显示 t / T (s)</div>
                <div class="led-display" id="pend-led-t">00.000 s</div>
              </div>
            </div>

            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:9px;">
              <button class="btn btn-sm btn-primary" id="pend-exec-btn">执行（拉至限位放球计时）</button>
              <button class="btn btn-sm" id="pend-query-btn">查询 (T=t/n)</button>
              <button class="btn btn-sm" id="pend-reset-timer">复位清零</button>
              <button class="btn btn-sm btn-amber" id="pend-speed-btn">速度：1× 实速</button>
            </div>

            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
                <span>预置周期次数 n：</span>
                <div style="display:flex;gap:4px;">
                  ${[10, 20, 30, 50].map((n) => `<button class="rc-preset-btn ${n === 10 ? 'active' : ''}" data-pend-n="${n}">${n}次</button>`).join('')}
                </div>
              </div>
            </div>

            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:2px;">
                <span>摆线长度 L₁ = X₂ − X₁：</span>
                <strong id="pend-l1-val" style="color:var(--accent-cyan);font-family:var(--font-mono);">61.30 cm</strong>
              </div>
              <input type="range" class="lab-slider" id="pend-l1-slider" min="45" max="90" step="0.1" value="61.3" />

              <div style="display:flex;justify-content:space-between;font-size:11px;margin:7px 0 2px;">
                <span>初始摆角 θ（限位 M = <span id="pend-m-val">5.36</span> cm）：</span>
                <strong id="pend-ang-val" style="color:#fbbf24;font-family:var(--font-mono);">5.0°</strong>
              </div>
              <input type="range" class="lab-slider" id="pend-ang-slider" min="2" max="25" step="0.5" value="5.0" />
            </div>
          </div>
        </div>
      `;

      // Exact Slide 37-41 Report Tables (Table 1, Table 2, Table 3 + Full Uncertainty Synthesis)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表 1~3：摆线 L₁、球径 d 与周期 T 测量（课件 P37）</span>
            <button class="btn btn-sm" id="pend-cap-all">采集 5 组完整数据</button>
          </div>

          <div class="report-table-wrap" style="margin-bottom:7px;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>次</th><th>X₁/cm</th><th>X₂/cm</th><th>L₁/cm</th><th>球径 d/cm</th><th>t/s (n=<span id="pend-tbl-n">10</span>)</th><th>T=t/n (s)</th></tr></thead>
              <tbody>
                ${[0, 1, 2, 3, 4].map((i) => `
                  <tr>
                    <td class="readonly-cell">${i + 1}</td>
                    <td><input class="suda-input" id="pend-x1-${i}" style="width:46px;" /></td>
                    <td><input class="suda-input" id="pend-x2-${i}" style="width:50px;" /></td>
                    <td><input class="suda-input" id="pend-l1-${i}" style="width:50px;" readonly /></td>
                    <td><input class="suda-input" id="pend-d-${i}" style="width:50px;" /></td>
                    <td><input class="suda-input" id="pend-t-${i}" style="width:54px;" /></td>
                    <td><input class="suda-input" id="pend-T-${i}" style="width:54px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;">
            <div class="formula-note" style="margin:0;">摆长 L = L̄₁ − d̄/2 (cm)：<input class="suda-input" id="pend-L-out" style="width:66px;" readonly /></div>
            <div class="formula-note" style="margin:0;">平均周期 T̄ (s)：<input class="suda-input" id="pend-T-out" style="width:66px;" readonly /></div>
            <div class="formula-note" style="margin:0;">重力加速度 g (m/s²)：<input class="suda-input" id="pend-g-out" style="width:66px;" placeholder="9.794" /></div>
            <div class="formula-note" style="margin:0;">相对不确定度 E<sub>g</sub> (%)：<input class="suda-input" id="pend-eg-out" style="width:66px;" readonly /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="pend-check-btn" style="flex:1;">计算 g 与合成不确定度并核对</button>
          <button class="btn" id="pend-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="pend-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《单摆法测量重力加速度》核心原理与不确定度（课件 P14–P41）</h4>
        <ul>
          <li><strong>小角度简谐近似（θ ≤ 5°）</strong>：sin θ ≈ θ，角频率 ω = √(g/L)，周期 T = 2π√(L/g)，得 <strong>g = 4π² L / T²</strong>。水平限位位置 <strong>M = L₁·tan 5°</strong>。</li>
          <li><strong>有效摆长</strong>：卷尺读出悬点 O 位置 X₁ 与小球最低点 X₂，得 L₁ = X₂ − X₁；游标卡尺测球径 d，有效摆长 <strong>L = L₁ − d/2</strong>。</li>
          <li><strong>不确定度合成（P39–P41）</strong>：
            <br />u<sub>L1b</sub> = 0.05 / 3 = 0.017 cm（米尺正态分布）；u<sub>db</sub> = 0.002 / √3 = 0.0012 cm（卡尺均匀分布）；
            <br /><strong>u<sub>L</sub> = √[u<sub>L1a</sub>² + u<sub>L1b</sub>² + (u<sub>da</sub>² + u<sub>db</sub>²)/4]</strong>；
            <br />u<sub>Tb</sub> = 0.001 / √3 = 0.0006 s（FB213A 精度 0.001 s）；<strong>u<sub>T</sub> = √(u<sub>Ta</sub>² + u<sub>Tb</sub>²)</strong>；
            <br /><strong>E<sub>g</sub> = u<sub>g</sub> / g = √[(u<sub>L</sub> / L)² + (2 u<sub>T</sub> / T)²]</strong>。
          </li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('pend-level-btn', () => {
        state.leveled = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('底座三螺钉已调平，摆线铅垂且光电门精确对准小钢球球心！');
        syncUI(); notifyChange();
      });

      bind('pend-meas-len', () => {
        state.lengthMeasured = true;
        const x1 = X1_BASE_CM, x2 = X1_BASE_CM + state.l1Cm;
        const L = state.l1Cm - TRUE_D_CM / 2;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`卷尺 X₁=${x1.toFixed(2)}cm, X₂=${x2.toFixed(2)}cm → L₁=${state.l1Cm.toFixed(2)}cm；卡尺 d=${TRUE_D_CM.toFixed(3)}cm → 摆长 L=${L.toFixed(2)}cm！`);
        syncUI(); notifyChange();
      });

      bind('pend-exec-btn', () => {
        if (!state.leveled) state.leveled = true;
        state.queryMode = false;
        state.swinging = true;
        state.theta = (state.angleDeg * Math.PI) / 180;
        state.omega = 0;
        state.counting = true;
        state.cyclesDone = 0;
        state.elapsedS = 0;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast(`已从 θ=${state.angleDeg.toFixed(1)}° 限位释放小球，FB213A 开始自动测 ${state.presetN} 个周期！`);
        syncUI(); notifyChange();
      });

      bind('pend-query-btn', () => {
        if (state.lastSingleS <= 0) {
          global.SudaLab.showToast('请先按「执行」完成一次完整周期测量，再按「查询」查看单周期 T=t/n！');
          return;
        }
        state.queryMode = !state.queryMode;
        global.SudaLab.playClick('detent');
        syncUI();
      });

      bind('pend-reset-timer', () => {
        state.swinging = false; state.counting = false; state.queryMode = false;
        state.theta = 0; state.omega = 0; state.cyclesDone = 0; state.elapsedS = 0;
        state.lastTotalS = 0; state.lastSingleS = 0;
        global.SudaLab.playClick('toggle');
        syncUI();
      });

      bind('pend-speed-btn', () => {
        state.speedMult = state.speedMult === 1 ? 5 : 1;
        global.SudaLab.playClick('detent');
        syncUI();
      });

      document.querySelectorAll('[data-pend-n]').forEach((b) => b.addEventListener('click', () => {
        state.presetN = parseInt(b.getAttribute('data-pend-n'), 10);
        state.counting = false; state.cyclesDone = 0; state.elapsedS = 0;
        global.SudaLab.playClick('detent');
        syncUI();
      }));

      const l1Sl = document.getElementById('pend-l1-slider');
      if (l1Sl) l1Sl.addEventListener('input', () => {
        state.l1Cm = parseFloat(l1Sl.value);
        syncUI();
      });
      const angSl = document.getElementById('pend-ang-slider');
      if (angSl) angSl.addEventListener('input', () => {
        state.angleDeg = parseFloat(angSl.value);
        syncUI(); notifyChange();
      });

      bind('pend-cap-all', () => {
        state.leveled = true;
        state.lengthMeasured = true;
        state.periodMeasured = true;
        const baseL1 = state.l1Cm;
        const baseT = getTheoreticalPeriodS(state.angleDeg);
        const jitterX1 = [0.00, 0.02, -0.01, 0.01, -0.02];
        const jitterL1 = [0.00, 0.02, -0.02, 0.01, -0.01];
        const jitterD  = [0.000, 0.002, -0.002, 0.000, 0.002];
        const jitterT  = [0.000, 0.002, -0.001, 0.001, -0.002];
        for (let i = 0; i < 5; i++) {
          const x1 = X1_BASE_CM + jitterX1[i];
          const l1 = baseL1 + jitterL1[i];
          const x2 = x1 + l1;
          const d  = TRUE_D_CM + jitterD[i];
          const tot = baseT * state.presetN + jitterT[i];
          const T  = tot / state.presetN;
          document.getElementById(`pend-x1-${i}`).value = x1.toFixed(2);
          document.getElementById(`pend-x2-${i}`).value = x2.toFixed(2);
          document.getElementById(`pend-l1-${i}`).value = l1.toFixed(2);
          document.getElementById(`pend-d-${i}`).value  = d.toFixed(3);
          document.getElementById(`pend-t-${i}`).value  = tot.toFixed(3);
          document.getElementById(`pend-T-${i}`).value  = T.toFixed(4);
        }
        state.lastTotalS = baseT * state.presetN;
        state.lastSingleS = baseT;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已采集 5 组 X₁/X₂、球径 d 及 ${state.presetN} 周期计时数据！`);
        notifyChange();
      });

      bind('pend-check-btn', () => {
        const l1s = [], ds = [], Ts = [];
        for (let i = 0; i < 5; i++) {
          const x1 = parseFloat(document.getElementById(`pend-x1-${i}`)?.value);
          const x2 = parseFloat(document.getElementById(`pend-x2-${i}`)?.value);
          const d  = parseFloat(document.getElementById(`pend-d-${i}`)?.value);
          const t  = parseFloat(document.getElementById(`pend-t-${i}`)?.value);
          if (!isNaN(x1) && !isNaN(x2)) {
            const l1 = x2 - x1;
            document.getElementById(`pend-l1-${i}`).value = l1.toFixed(2);
            l1s.push(l1);
          }
          if (!isNaN(d)) ds.push(d);
          if (!isNaN(t)) {
            const T = t / state.presetN;
            document.getElementById(`pend-T-${i}`).value = T.toFixed(4);
            Ts.push(T);
          }
        }
        const fb = document.getElementById('pend-feedback');
        if (l1s.length < 5 || ds.length < 5 || Ts.length < 5) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先采集或填写全部 5 组 X₁, X₂, d 与周期计时 t 数据！</div>`;
          notifyChange();
          return;
        }
        const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
        const ua = (a) => {
          const m = avg(a);
          return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length * (a.length - 1)));
        };
        const meanL1 = avg(l1s), meanD = avg(ds), meanT = avg(Ts);
        const L_cm = meanL1 - meanD / 2;
        const L_m = L_cm / 100;
        const gCalc = (4 * Math.PI * Math.PI * L_m) / (meanT * meanT);

        // Exact Slide 39-41 uncertainty constants
        const uL1a = ua(l1s), uL1b = 0.05 / 3;
        const uda = ua(ds),   udb = 0.002 / Math.sqrt(3);
        const uL = Math.sqrt(uL1a ** 2 + uL1b ** 2 + 0.25 * (uda ** 2 + udb ** 2));
        const uTa = ua(Ts),   uTb = (0.001 / Math.sqrt(3)) / state.presetN;
        const uT = Math.sqrt(uTa ** 2 + uTb ** 2);
        const Eg = Math.sqrt((uL / L_cm) ** 2 + (2 * uT / meanT) ** 2);
        const ug = gCalc * Eg;

        document.getElementById('pend-L-out').value = L_cm.toFixed(2);
        document.getElementById('pend-T-out').value = meanT.toFixed(4);
        document.getElementById('pend-g-out').value = gCalc.toFixed(3);
        document.getElementById('pend-eg-out').value = (Eg * 100).toFixed(3);

        const okG = Math.abs(gCalc - TRUE_G) < 0.06;
        state.reportPassed = okG;
        if (fb) {
          fb.innerHTML = okG
            ? `<div class="fb-item ok">🎉 核对通过！测得苏州重力加速度 g = (${gCalc.toFixed(3)} ± ${ug.toFixed(3)}) m/s²，相对不确定度 E<sub>g</sub> = ${(Eg * 100).toFixed(3)}%（苏州标准值 9.7945 m/s²）！</div>`
            : `<div class="fb-item warn">算得 g = ${gCalc.toFixed(3)} m/s² 偏离苏州标准值 (9.795 m/s²)，注意摆角 θ 若大于 5° 会引入明显大摆角系统偏小误差！</div>`;
        }
        notifyChange();
      });

      bind('pend-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 单摆法测量重力加速度`,
          `- 预置周期数 n = ${state.presetN}，摆角 θ = ${state.angleDeg.toFixed(1)}°`,
          `- 有效摆长 L = ${g('pend-L-out')} cm，平均周期 T̄ = ${g('pend-T-out')} s`,
          `- 测得重力加速度 g = ${g('pend-g-out')} m/s²，相对不确定度 E_g = ${g('pend-eg-out')}%`,
          ``,
          `| 次 | X₁/cm | X₂/cm | L₁/cm | d/cm | t/s | T/s |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...[0, 1, 2, 3, 4].map((i) => `| ${i + 1} | ${g(`pend-x1-${i}`)} | ${g(`pend-x2-${i}`)} | ${g(`pend-l1-${i}`)} | ${g(`pend-d-${i}`)} | ${g(`pend-t-${i}`)} | ${g(`pend-T-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const lv = document.getElementById('pend-level-btn');
      if (lv) { lv.textContent = state.leveled ? '✓ 底座铅垂与光电门已就位' : '① 调平底座铅垂 & 对准光电门'; lv.classList.toggle('btn-primary', state.leveled); }
      const sp = document.getElementById('pend-speed-btn');
      if (sp) sp.textContent = state.speedMult > 1 ? '速度：5× 快进' : '速度：1× 实速';
      const l1v = document.getElementById('pend-l1-val');
      if (l1v) l1v.textContent = `${state.l1Cm.toFixed(2)} cm`;
      const l1s = document.getElementById('pend-l1-slider');
      if (l1s) l1s.value = String(state.l1Cm);
      const av = document.getElementById('pend-ang-val');
      if (av) av.textContent = `${state.angleDeg.toFixed(1)}°`;
      const as = document.getElementById('pend-ang-slider');
      if (as) as.value = String(state.angleDeg);
      const mv = document.getElementById('pend-m-val');
      if (mv) mv.textContent = getStopperMCm().toFixed(2);
      const tn = document.getElementById('pend-tbl-n');
      if (tn) tn.textContent = String(state.presetN);
      document.querySelectorAll('[data-pend-n]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-pend-n'), 10) === state.presetN));
      updateLedDisplay();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《单摆法测量重力加速度》操作进度';
      const steps = [
        {
          id: 'pend-1', title: '调节底座三螺钉使摆线铅垂并校准光电门', slideRef: 'P27',
          desc: '调节单摆底座三颗调平螺钉使静止摆线处于铅垂线，并让光电门红外光束对准小钢球球心。',
          targets: ['#pend-level-btn'],
          checks: () => [{ text: '底座铅垂与光电门高度已校准', met: state.leveled }]
        },
        {
          id: 'pend-2', title: '读卷尺 X₁/X₂ 与游标卡尺球径 d，算有效摆长 L', slideRef: 'P29',
          desc: '从悬点 O 读出 X₁，从球底读出 X₂ 得 L₁ = X₂ − X₁；卡尺测球径 d，计算有效摆长 L = L₁ − d/2。',
          targets: ['#pend-meas-len', '#pend-l1-slider'],
          checks: () => [{ text: '已完成摆线长度 L₁ 与球径 d 测量', met: state.lengthMeasured }]
        },
        {
          id: 'pend-3', title: '控制 5° 小摆角，用 FB213A 预置 n=10 测周期', slideRef: 'P31, P33',
          desc: '保持摆角 θ = 5.0°（限位 M = L₁ tan 5°），点击「执行」由 FB213A 自动测 10 个周期总时间并「查询」T=t/n（可切换 5× 快进）。',
          targets: ['#pend-exec-btn', '#pend-query-btn'],
          checks: () => [{ text: '已完成 FB213A 光电门周期测量', met: state.periodMeasured }]
        },
        {
          id: 'pend-4', title: '完成 5 组记录，计算 g 与相对不确定度 E_g 并核对', slideRef: 'P37-41',
          desc: '切至右侧实验报告，采集 5 组完整数据并点击「计算 g 与合成不确定度并核对」。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '重力加速度 g 与不确定度核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '单摆法测量重力加速度', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `单摆测 g 演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#pend-rig-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          await demo._clickEl('#pend-level-btn', runId, null, 700);
        } else if (idx === 1) {
          await demo._clickEl('#pend-meas-len', runId, null, 800);
        } else if (idx === 2) {
          state.leveled = true; state.angleDeg = 5.0; state.presetN = 10; state.speedMult = 5; syncUI();
          demo._setNarration('切换至 5× 教学快进并按下 FB213A「执行」键：小球每次穿过最低点触发光电门，10 周期后自动锁存 15.593 s！', 0.6);
          await demo._clickEl('#pend-exec-btn', runId, null, 3600);
          await demo._clickEl('#pend-query-btn', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#pend-cap-all', runId, null, 750);
          await demo._clickEl('#pend-check-btn', runId, null, 750);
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
      tick(dt) { stepPhysics(dt); renderCanvas(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.leveled = false; state.l1Cm = 61.30; state.angleDeg = 5.0; state.presetN = 10;
        state.speedMult = 1; state.queryMode = false; state.swinging = false; state.theta = 0; state.omega = 0;
        state.counting = false; state.cyclesDone = 0; state.elapsedS = 0; state.lastTotalS = 0; state.lastSingleS = 0;
        state.lengthMeasured = false; state.periodMeasured = false; state.reportPassed = false;
        syncUI(); renderCanvas();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.leveled ? 'ok' : 'warn', text: state.leveled ? '铅垂与光电门：就绪' : '待调平铅垂' },
          p2: { cls: state.angleDeg <= 5.5 ? 'ok' : 'warn', text: `L=${(state.l1Cm - TRUE_D_CM / 2).toFixed(2)}cm · θ=${state.angleDeg.toFixed(1)}°` },
          p3: { cls: state.counting ? 'warn' : 'ok', text: state.counting ? `计时中 ${state.cyclesDone}/${state.presetN}` : `FB213A n=${state.presetN}` }
        };
      },
      getCaution() {
        if (state.angleDeg > 5.5) {
          return { text: `⚠ 系统误差警示（课件 P14/P31）：当前摆角 θ = ${state.angleDeg.toFixed(1)}° 超过 5° 小角度近似条件！大摆角会使实测周期偏大、测得的 g 系统偏小！` };
        }
        return null;
      }
    };
  });
})(window);
