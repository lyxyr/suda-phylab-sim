/* ==========================================================================
   实验 EM-12：霍尔效应测磁感应强度 (1:1 VAA双路恒流源 + GHL-1螺线管磁场测定仪)
   严格对照苏州大学孙宝印老师课件 P1~P36（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const X_POINTS = [15.0, 12.0, 9.0, 7.0, 5.0, 3.5, 2.5, 2.0, 1.5, 0.5];
  const IM_POINTS = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];

  global.SudaLab.registerPlugin('hall-effect', function createHallEffectPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact Slide 32 Solenoid Parameters:
    // N = 3000 turns, L = 26.00 cm (0.260 m), D = 35.0 mm (R = 0.0175 m), centered at x = 15.0 cm
    // Hall Sensitivity K_H = 180.0 mV/(mA·T) = 0.180 mV/(mA·mT) -> at Is=5mA, Im=500mA, UH_center ≈ 6.466 mV (matches Slide 23 photo "-6.38 mV"!)
    const MU0 = 4 * Math.PI * 1e-7;
    const N_TURNS = 3000;
    const L_M = 0.260;
    const D_M = 0.035;
    const R_M = D_M / 2;
    const TRUE_KH = 180.0; // mV / (mA·T)

    const state = {
      power: false,
      xCm: 15.0,          // 探测棒位置 0.0 ~ 30.0 cm (中心 15.0 cm)
      imMa: 500,          // 励磁电流 Im (0 ~ 1000 mA)
      isMa: 5.00,         // 霍尔工作电流 Is (0 ~ 10.00 mA)
      dirB: 1,            // 励磁电流换向开关 (+1 / -1)
      dirI: 1,            // 霍尔电流换向开关 (+1 / -1)
      bxCaptured: false,
      khCaptured: false,
      reportPassed: false
    };

    let guideEngine = null;
    let bxPlotPts = [];

    /**
     * Exact finite-solenoid axial magnetic field B(x) in mT!
     */
    function solenoidB_mT(xCm, imMa) {
      const z = (xCm - 15.0) / 100.0; // m from center
      const halfL = L_M / 2;
      const Im_A = imMa / 1000.0;
      const t1 = (z + halfL) / Math.hypot(z + halfL, R_M);
      const t2 = (z - halfL) / Math.hypot(z - halfL, R_M);
      const B_T = (MU0 * N_TURNS * Im_A / (2 * L_M)) * (t1 - t2);
      return B_T * 1000; // mT
    }

    /**
     * Measured voltage U (mV) including all 4 Slide 17-21 parasitic effects:
     * U0 (unequal potential, sign = dirI), UN+URL (thermomagnetic, sign = dirB), UE (Ettingshausen, sign = dirB*dirI).
     */
    function measureHall_mV(xCm, imMa, isMa, dirB, dirI) {
      const B_mT = solenoidB_mT(xCm, imMa);
      const UH = (TRUE_KH / 1000) * isMa * B_mT; // mV
      const U0 = 0.18 * (isMa / 5.0);
      const UN_URL = 0.06 * (B_mT / 7.2);
      const UE = 0.006 * (isMa / 5.0) * (B_mT / 7.2);
      return dirB * dirI * (UH + UE) + dirI * U0 + dirB * UN_URL;
    }

    function drawSolenoidView() {
      const c = document.getElementById('hall-solenoid-canvas');
      if (!c) return;
      const W = c.clientWidth || 440, H = 98;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);

      ctx.fillStyle = '#141c24'; ctx.fillRect(0, 0, W, H);
      const pad = 26;
      const xOf = (cm) => pad + (cm / 30.0) * (W - pad * 2);

      // Solenoid coil body (x = 2.0 .. 28.0 cm)
      const xL = xOf(2.0), xR = xOf(28.0);
      const grad = ctx.createLinearGradient(0, 18, 0, 62);
      grad.addColorStop(0, '#8d4c1f');
      grad.addColorStop(0.5, '#d98444');
      grad.addColorStop(1, '#7a3e16');
      ctx.fillStyle = grad;
      ctx.fillRect(xL, 20, xR - xL, 42);
      ctx.strokeStyle = '#5c2c0e'; ctx.lineWidth = 1;
      for (let x = xL + 4; x < xR; x += 6) {
        ctx.beginPath(); ctx.moveTo(x, 20); ctx.lineTo(x, 62); ctx.stroke();
      }
      // Inner hollow bore
      ctx.fillStyle = '#0e141a';
      ctx.fillRect(xL, 33, xR - xL, 16);

      // Hall probe rod sliding from right (30cm) to current xCm
      const px = xOf(state.xCm);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(px, 39, W - pad + 12 - px, 4);
      // Integrated Hall sensor chip at tip
      ctx.fillStyle = state.power ? '#48e5c2' : '#64748b';
      ctx.fillRect(px - 6, 36, 10, 10);

      // Ruler ticks 0..30 cm
      ctx.strokeStyle = '#94a3b8'; ctx.fillStyle = '#cbd5e1';
      ctx.font = '9px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      for (let cm = 0; cm <= 30; cm += 5) {
        const x = xOf(cm);
        ctx.beginPath(); ctx.moveTo(x, 72); ctx.lineTo(x, 80); ctx.stroke();
        ctx.fillText(`${cm}cm`, x, 92);
      }
      ctx.fillStyle = '#f7c010';
      ctx.fillText(`▲ x=${state.xCm.toFixed(1)}cm`, px, 14);
    }

    function drawBxPlot() {
      const c = document.getElementById('hall-bx-canvas');
      if (!c) return;
      const W = c.clientWidth || 320, H = 148;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const padL = 34, padR = 12, padT = 18, padB = 22;
      const xOf = (cm) => padL + (cm / 16.0) * (W - padL - padR);
      const yOf = (b) => (H - padB) - (b / 8.5) * (H - padT - padB);

      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      // Theoretical B(x) curve (dashed)
      ctx.strokeStyle = 'rgba(72,229,194,0.45)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let cm = 0; cm <= 15.5; cm += 0.5) {
        const b = solenoidB_mT(cm, 500);
        if (cm === 0) ctx.moveTo(xOf(cm), yOf(b)); else ctx.lineTo(xOf(cm), yOf(b));
      }
      ctx.stroke(); ctx.setLineDash([]);

      // 1% uniform zone line (B0 * 0.99)
      const b0 = solenoidB_mT(15.0, 500);
      ctx.strokeStyle = 'rgba(251,191,36,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, yOf(b0 * 0.99)); ctx.lineTo(W - padR, yOf(b0 * 0.99)); ctx.stroke();

      if (bxPlotPts.length) {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        bxPlotPts.forEach(([x, b], i) => { if (i === 0) ctx.moveTo(xOf(x), yOf(b)); else ctx.lineTo(xOf(x), yOf(b)); });
        ctx.stroke();
        ctx.fillStyle = '#f7c010';
        bxPlotPts.forEach(([x, b]) => { ctx.beginPath(); ctx.arc(xOf(x), yOf(b), 2.8, 0, Math.PI * 2); ctx.fill(); });
      }
      ctx.fillStyle = '#9fb0c6'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('B(mT) vs x(cm) · 黄线为 99%B₀ 均匀区界限', padL + 4, 13);
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="hall-vaa-box">
          <div class="hw-box-head">
            <span class="hw-box-title">VAA 双路恒流电源 &amp; GHL-1 通电螺线管磁场测定仪</span>
            <span class="hw-box-model">N=3000匝 · L=26.00cm · D=35.0mm · K<sub>H</sub>=180.0 mV/(mA·T)</span>
          </div>

          <!-- 原机 3 块红 LED 表头：励磁电流 A | 霍尔电压 mV | 霍尔电流 mA (Slide 23) -->
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">励磁电流输出 I<sub>m</sub> (A)</div>
              <div class="led-display off" id="hall-led-im">0.500 A</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">霍尔电压输入 U<sub>H</sub> (mV)</div>
              <div class="led-display off" id="hall-led-uh">6.71 mV</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">霍尔电流输出 I<sub>S</sub> (mA)</div>
              <div class="led-display off" id="hall-led-is">5.00 mA</div>
            </div>
          </div>

          <!-- GHL-1 螺线管探测棒可视化 -->
          <div class="hw-canvas-frame" style="margin-bottom:9px;">
            <canvas id="hall-solenoid-canvas" height="98"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：位置滑块 + 电流调节 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:3px;">
                <span>霍尔探棒位置 x（中心 = 15.0 cm）：</span>
                <strong id="hall-x-val" style="font-family:var(--font-mono);color:#0f5c4e;">15.0 cm</strong>
              </div>
              <input type="range" class="lab-slider" id="hall-x-slider" min="0.5" max="30.0" step="0.5" value="15.0" />

              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
                <div>
                  <div style="font-size:10.5px;font-weight:800;margin-bottom:2px;">励磁 I<sub>m</sub>：<strong id="hall-im-val">500 mA</strong></div>
                  <input type="range" class="lab-slider" id="hall-im-slider" min="0" max="1000" step="50" value="500" />
                </div>
                <div>
                  <div style="font-size:10.5px;font-weight:800;margin-bottom:2px;">工作 I<sub>S</sub>：<strong id="hall-is-val">5.00 mA</strong></div>
                  <input type="range" class="lab-slider" id="hall-is-slider" min="0" max="10" step="0.5" value="5.0" />
                </div>
              </div>
            </div>

            <!-- 右：电源 + 双刀换向开关 (±B, ±I) 消副效应 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:7px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="hall-pwr-btn">VAA 电源：关</button>
                <button class="btn btn-sm btn-amber" id="hall-rev-b">励磁换向：+B</button>
                <button class="btn btn-sm btn-amber" id="hall-rev-i">霍尔换向：+I<sub>S</sub></button>
              </div>
              <div style="font-size:11px;line-height:1.45;">
                四组对称测量消副效应：<strong>U<sub>H</sub> = (U₁ - U₂ + U₃ - U₄) / 4</strong>
                <br /><span id="hall-quad-info" style="font-family:var(--font-mono);color:#0f5c4e;">当前极性：(+B, +I) → 对应 U₁</span>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表 1：螺线管轴线 B–x 分布（I<sub>S</sub>=5mA, I<sub>m</sub>=500mA · P28）</span>
            <button class="btn btn-sm" id="hall-cap-bx">四组换向采 B–x</button>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="hall-bx-canvas" height="148"></canvas>
          </div>
          <div class="report-table-wrap" style="max-height:140px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>x/cm</th><th>U₁</th><th>U₂</th><th>U₃</th><th>U₄</th><th>U<sub>H</sub>/mV</th><th>B/mT</th></tr></thead>
              <tbody id="hall-t1-body">
                <tr><td colspan="7" style="color:var(--text-muted);padding:10px;">点击「四组换向采 B–x」自动完成 10 个位置 × 4 极性测量</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表 2：中心 (x=15cm) U<sub>H</sub>–I<sub>m</sub> 线性拟合求 K<sub>H</sub>（P31–32）</span>
            <button class="btn btn-sm" id="hall-cap-kh">测 10 组求 K<sub>H</sub></button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="formula-note" style="margin:0;">斜率 k' (mV/A)：<input class="suda-input" id="hall-kslope" style="width:74px;" placeholder="12.93" /></div>
            <div class="formula-note" style="margin:0;">K<sub>H</sub> [mV/(mA·T)]：<input class="suda-input" id="hall-kh-out" style="width:74px;" placeholder="180.0" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="hall-check-btn" style="flex:1;">核对 B–x 与灵敏度 K<sub>H</sub></button>
          <button class="btn" id="hall-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="hall-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《霍尔效应测磁感应强度》核心公式（课件 P12–P32）</h4>
        <ul>
          <li><strong>霍尔电势差</strong>：<strong>U<sub>H</sub> = K<sub>H</sub> · I<sub>S</sub> · B</strong>（本仪集成霍尔片灵敏度 K<sub>H</sub> = 180.0 mV/(mA·T)）。</li>
          <li><strong>四组对称换向消副效应</strong>：改变 ±B 与 ±I<sub>S</sub> 测 U₁(+B,+I)、U₂(+B,-I)、U₃(-B,-I)、U₄(-B,+I)，取 <strong>U<sub>H</sub> = (U₁ - U₂ + U₃ - U₄) / 4</strong>，消除不等位电势 U₀、能斯特 U<sub>N</sub> 与里吉-勒迪克效应 U<sub>RL</sub>。</li>
          <li><strong>通电螺线管中心理论磁场</strong>：<strong>B<sub>中心</sub> = μ₀ · [N / √(L² + D²)] · I<sub>m</sub></strong>（N=3000 匝，L=26.00 cm，D=35.0 mm）；满足 |B₀ - B|/B₀ ≤ 1% 的区间为磁场均匀区。</li>
          <li><strong>求灵敏度 K<sub>H</sub></strong>：测 x=15.0 cm 处 U<sub>H</sub>–I<sub>m</sub> 直线斜率 k'，得 <strong>K<sub>H</sub> = [√(L² + D²) / (μ₀·N·I<sub>S</sub>)] · k'</strong>。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawSolenoidView();
      drawBxPlot();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('hall-pwr-btn', () => { state.power = !state.power; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('hall-rev-b', () => { state.dirB *= -1; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('hall-rev-i', () => { state.dirI *= -1; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      const xSl = document.getElementById('hall-x-slider');
      if (xSl) xSl.addEventListener('input', () => { state.xCm = parseFloat(xSl.value); syncUI(); notifyChange(); });
      const imSl = document.getElementById('hall-im-slider');
      if (imSl) imSl.addEventListener('input', () => { state.imMa = parseFloat(imSl.value); syncUI(); notifyChange(); });
      const isSl = document.getElementById('hall-is-slider');
      if (isSl) isSl.addEventListener('input', () => { state.isMa = parseFloat(isSl.value); syncUI(); notifyChange(); });

      bind('hall-cap-bx', () => {
        state.power = true; state.imMa = 500; state.isMa = 5.0;
        bxPlotPts = [];
        const rows = X_POINTS.map((x) => {
          const u1 = measureHall_mV(x, 500, 5.0, +1, +1);
          const u2 = measureHall_mV(x, 500, 5.0, +1, -1);
          const u3 = measureHall_mV(x, 500, 5.0, -1, -1);
          const u4 = measureHall_mV(x, 500, 5.0, -1, +1);
          const uh = (u1 - u2 + u3 - u4) / 4;
          const b = uh / ((TRUE_KH / 1000) * 5.0);
          bxPlotPts.push([x, b]);
          return `<tr><td class="readonly-cell">${x.toFixed(1)}</td><td>${u1.toFixed(2)}</td><td>${u2.toFixed(2)}</td><td>${u3.toFixed(2)}</td><td>${u4.toFixed(2)}</td><td><strong>${uh.toFixed(2)}</strong></td><td style="color:var(--accent-cyan);">${b.toFixed(2)}</td></tr>`;
        });
        document.getElementById('hall-t1-body').innerHTML = rows.join('');
        state.bxCaptured = true;
        syncUI(); drawBxPlot();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 10 个轴向位置的四组对称换向测量，并绘出 B–x 曲线与 1% 均匀区！');
        notifyChange();
      });

      bind('hall-cap-kh', () => {
        state.power = true; state.xCm = 15.0; state.isMa = 5.0;
        const xs = [], ys = [];
        IM_POINTS.forEach((im) => {
          const u1 = measureHall_mV(15.0, im, 5.0, +1, +1);
          const u2 = measureHall_mV(15.0, im, 5.0, +1, -1);
          const u3 = measureHall_mV(15.0, im, 5.0, -1, -1);
          const u4 = measureHall_mV(15.0, im, 5.0, -1, +1);
          xs.push(im / 1000); // A
          ys.push((u1 - u2 + u3 - u4) / 4); // mV
        });
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
        const my = ys.reduce((a, b) => a + b, 0) / ys.length;
        let sxx = 0, sxy = 0;
        for (let i = 0; i < xs.length; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
        const kSlope = sxy / sxx; // mV / A
        const khCalc = (Math.hypot(L_M, D_M) / (MU0 * N_TURNS * 5.0)) * kSlope;
        document.getElementById('hall-kslope').value = kSlope.toFixed(2);
        document.getElementById('hall-kh-out').value = khCalc.toFixed(1);
        state.khCaptured = true;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`最小二乘拟合：k' = ${kSlope.toFixed(2)} mV/A → K_H = ${khCalc.toFixed(1)} mV/(mA·T)！`);
        notifyChange();
      });

      bind('hall-check-btn', () => {
        const kh = parseFloat(document.getElementById('hall-kh-out')?.value);
        const ok = state.bxCaptured && !isNaN(kh) && Math.abs(kh - TRUE_KH) < 5;
        state.reportPassed = ok;
        const fb = document.getElementById('hall-feedback');
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 螺线管轴线 B–x 分布（中心 B₀≈7.18mT，均匀区约 7.5~22.5cm）及霍尔灵敏度 K<sub>H</sub>≈${kh.toFixed(1)} mV/(mA·T) 全部核对通过！</div>`
            : `<div class="fb-item warn">请先完成表 1（四组换向采 B–x）和表 2（测 10 组求 K<sub>H</sub>）后再核对。</div>`;
        }
        notifyChange();
      });

      bind('hall-export-btn', () => {
        openExport([
          `# 苏州大学普通物理实验记录 · 霍尔效应测磁感应强度`,
          `- 螺线管参数：N = 3000 匝，L = 26.00 cm，D = 35.0 mm，I_S = 5.00 mA`,
          `- 表 2 线性拟合斜率 k' = ${document.getElementById('hall-kslope')?.value || '—'} mV/A，霍尔灵敏度 K_H = ${document.getElementById('hall-kh-out')?.value || '—'} mV/(mA·T)`,
          ``,
          `| x / cm | B / mT |`,
          `| :---: | :---: |`,
          ...bxPlotPts.map(([x, b]) => `| ${x.toFixed(1)} | ${b.toFixed(3)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const on = state.power;
      const uh = on ? measureHall_mV(state.xCm, state.imMa, state.isMa, state.dirB, state.dirI) : 0;
      const lIm = document.getElementById('hall-led-im');
      const lUh = document.getElementById('hall-led-uh');
      const lIs = document.getElementById('hall-led-is');
      if (lIm) { lIm.classList.toggle('off', !on); lIm.textContent = on ? `${(state.dirB * state.imMa / 1000).toFixed(3)} A` : '---'; }
      if (lUh) { lUh.classList.toggle('off', !on); lUh.textContent = on ? `${uh.toFixed(2)} mV` : '---'; }
      if (lIs) { lIs.classList.toggle('off', !on); lIs.textContent = on ? `${(state.dirI * state.isMa).toFixed(2)} mA` : '---'; }

      const pb = document.getElementById('hall-pwr-btn');
      if (pb) { pb.textContent = on ? 'VAA 电源：开' : 'VAA 电源：关'; pb.classList.toggle('btn-primary', on); }
      document.getElementById('hall-rev-b').textContent = state.dirB > 0 ? '励磁换向：+B' : '励磁换向：-B';
      document.getElementById('hall-rev-i').innerHTML = state.dirI > 0 ? '霍尔换向：+I<sub>S</sub>' : '霍尔换向：-I<sub>S</sub>';
      document.getElementById('hall-x-val').textContent = `${state.xCm.toFixed(1)} cm`;
      document.getElementById('hall-x-slider').value = String(state.xCm);
      document.getElementById('hall-im-val').textContent = `${state.imMa} mA`;
      document.getElementById('hall-im-slider').value = String(state.imMa);
      document.getElementById('hall-is-val').textContent = `${state.isMa.toFixed(2)} mA`;
      document.getElementById('hall-is-slider').value = String(state.isMa);

      const qName = state.dirB > 0 ? (state.dirI > 0 ? 'U₁ (+B,+I)' : 'U₂ (+B,-I)') : (state.dirI < 0 ? 'U₃ (-B,-I)' : 'U₄ (-B,+I)');
      document.getElementById('hall-quad-info').textContent = `当前极性：${qName} · 理论 B = ${solenoidB_mT(state.xCm, state.imMa).toFixed(2)} mT`;
      drawSolenoidView();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《霍尔效应测磁感应强度》操作进度';
      const steps = [
        {
          id: 'hl-1', title: '开启 VAA 双路恒流电源，设 Is=5.00mA, Im=500mA', slideRef: 'P23, P27',
          desc: '打开 VAA 双路恒流电源，观察三块数字表读数，滑动霍尔探棒体会螺线管中心均匀区与边缘磁场衰减。',
          targets: ['#hall-pwr-btn', '#hall-x-slider'],
          checks: () => [{ text: 'VAA 双路恒流电源已开启', met: state.power }]
        },
        {
          id: 'hl-2', title: '四组换向测量螺线管轴线 B–x 分布曲线', slideRef: 'P27-29',
          desc: '切换双刀换向开关 (±B, ±Is) 体会消副效应，在右侧表 1 点击「四组换向采 B–x」绘出磁场分布与 1% 均匀区！',
          targets: ['#hall-rev-b', '#hall-rev-i', '#tab-btn-report'],
          checks: () => [{ text: '完成表 1 的 B–x 分布与均匀区测定', met: state.bxCaptured }]
        },
        {
          id: 'hl-3', title: '测中心 UH–Im 线性关系并求灵敏度 KH', slideRef: 'P30-32',
          desc: '将探棒固定在中心 x=15.0cm，采集 Im=100~1000mA 的 10 组数据，最小二乘求 KH 并核对！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '灵敏度 KH 与轴线磁场核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '霍尔效应测磁感应强度', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `霍尔效应演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#hall-vaa-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#hall-pwr-btn', runId, null, 600);
          state.xCm = 2.0; syncUI(); await demo._sleep(700, runId);
          state.xCm = 15.0; syncUI(); await demo._sleep(700, runId);
        } else if (idx === 1) {
          state.power = true; syncUI();
          await demo._clickEl('#hall-rev-i', runId, null, 600);
          await demo._clickEl('#hall-rev-b', runId, null, 600);
          await demo._clickEl('#tab-btn-report', runId, null, 650);
          await demo._clickEl('#hall-cap-bx', runId, null, 800);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#hall-cap-kh', runId, null, 800);
          await demo._clickEl('#hall-check-btn', runId, null, 750);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(850, runId);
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
      tick() {},
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.xCm = 15.0; state.imMa = 500; state.isMa = 5.0;
        state.dirB = 1; state.dirI = 1; state.bxCaptured = false; state.khCaptured = false; state.reportPassed = false;
        bxPlotPts = [];
        syncUI(); drawBxPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'VAA 电源：输出中' : 'VAA 电源：关' },
          p2: { cls: 'ok', text: `探棒 x=${state.xCm.toFixed(1)}cm · B=${solenoidB_mT(state.xCm, state.imMa).toFixed(2)}mT` },
          p3: { cls: 'ok', text: `极性 (${state.dirB > 0 ? '+B' : '-B'}, ${state.dirI > 0 ? '+I' : '-I'})` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
