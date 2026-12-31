/* ==========================================================================
   实验 EM-10：电子元件伏安特性的测量和修正 (1:1 SPD3303D + C31-A/V 0.5级表 + 稳压管)
   严格对照苏州大学孙宝印老师课件 P1~P29（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  // Exact Slide 20-21 meter internal resistances!
  const AMMETER_RANGES = [
    { mA: 7.5,  ri: 5.14 },
    { mA: 15,   ri: 2.60 },
    { mA: 30,   ri: 1.32 },
    { mA: 75,   ri: 0.574 }
  ];
  const VOLTMETER_RANGES = [1.5, 3.0, 7.5]; // Rv = Um * 200 Ω/V (Slide 21)

  const ZENER_FWD_MA = [0.5, 1.0, 2.0, 5.0, 10.0, 15.0, 20.0, 30.0];
  const ZENER_REV_MA = [0.5, 1.0, 2.0, 4.0, 6.0, 8.0, 10.0, 15.0];

  global.SudaLab.registerPlugin('iv-curve', function createIVCurvePlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // True physical components matching Slide 25-27!
    const TRUE_RX1 = 20.40;   // nominal 20 Ω
    const TRUE_RX2 = 1012.0;  // nominal 1 kΩ

    const state = {
      psuPower: false,
      psuOut: false,
      psuFine: true,
      psuV: 6.00,
      rheostatFrac: 0.0,      // 0 = Point A (safe 0V start per Slide 29!) .. 1.0 = Point B
      connMode: 'internal',   // 'internal' (K2=1 内接法) | 'external' (K2=2 外接法)
      component: 'rx1',       // 'rx1' (20Ω) | 'rx2' (1kΩ) | 'zener-fwd' | 'zener-rev'
      vRangeIdx: 0,           // 0=1.5V, 1=3V, 2=7.5V
      iRangeIdx: 3,           // 0=7.5mA, 1=15mA, 2=30mA, 3=75mA
      reportPassed: false
    };

    let vMeter = null;
    let iMeter = null;
    let guideEngine = null;

    function getVRange() { return VOLTMETER_RANGES[state.vRangeIdx]; }
    function getIRange() { return AMMETER_RANGES[state.iRangeIdx]; }
    function getRv() { return getVRange() * 200; } // exact Slide 21 formula: Rv = Um * 200 Ω/V
    function getRi() { return getIRange().ri; }

    /**
     * Exact nonlinear/linear circuit solver with real C31-A Ri & C31-V Rv!
     */
    function solveCircuit() {
      if (!state.psuPower || !state.psuOut) {
        return { U_V: 0, I_mA: 0, vDiv: 0, iDiv: 0, vOver: false, iOver: false };
      }
      const Vsrc = state.psuV * state.rheostatFrac;
      const Ri = getRi();
      const Rv = getRv();
      let U_V = 0, I_A = 0;

      if (state.component === 'rx1' || state.component === 'rx2') {
        const Rx = state.component === 'rx1' ? TRUE_RX1 : TRUE_RX2;
        if (state.connMode === 'internal') {
          // Voltmeter across (Rx + Ri) -> U = Vsrc, I = Vsrc / (Rx + Ri)
          U_V = Vsrc;
          I_A = Vsrc / (Rx + Ri);
        } else {
          // Voltmeter across Rx -> U = Vsrc, I_ammeter = U/Rx + U/Rv
          U_V = Vsrc;
          I_A = U_V / Rx + U_V / Rv;
        }
      } else if (state.component === 'zener-fwd') {
        // Forward silicon diode / Zener: U_d(I) = 0.56 + 0.052 * ln(I_mA + 0.02) + 0.004 * I_mA
        // Solve Vsrc = U_d(I) + I * (Ri + 60Ω series ballast) by binary search
        let lo = 0, hi = 0.045;
        for (let k = 0; k < 28; k++) {
          const mid = (lo + hi) / 2;
          const mA = mid * 1000;
          const Ud = mid < 1e-6 ? 0 : (0.52 + 0.055 * Math.log(mA + 0.05) + 0.005 * mA);
          const vNeeded = Ud + mid * (Ri + 120);
          if (vNeeded < Vsrc) lo = mid; else hi = mid;
        }
        I_A = (lo + hi) / 2;
        const mA = I_A * 1000;
        const Ud = I_A < 1e-6 ? 0 : Math.max(0, 0.52 + 0.055 * Math.log(mA + 0.05) + 0.005 * mA);
        U_V = state.connMode === 'internal' ? (Ud + I_A * Ri) : Ud;
        if (state.connMode === 'external') I_A += U_V / Rv;
      } else {
        // Reverse Zener breakdown around Uz ≈ 2.25 V! Steep curve nearly parallel to I axis!
        let lo = 0, hi = 0.025;
        for (let k = 0; k < 28; k++) {
          const mid = (lo + hi) / 2;
          const mA = mid * 1000;
          const Uz = mid < 1e-6 ? 0 : (2.10 + 0.052 * Math.log(mA + 0.08) + 0.008 * mA);
          const vNeeded = Uz + mid * (Ri + 180);
          if (vNeeded < Vsrc) lo = mid; else hi = mid;
        }
        I_A = (lo + hi) / 2;
        const mA = I_A * 1000;
        const Uz = I_A < 1e-6 ? 0 : Math.max(0, 2.10 + 0.052 * Math.log(mA + 0.08) + 0.008 * mA);
        U_V = state.connMode === 'internal' ? (Uz + I_A * Ri) : Uz;
        if (state.connMode === 'external') I_A += U_V / Rv;
      }

      const I_mA = I_A * 1000;
      const vDiv = (U_V / getVRange()) * 150;
      const iDiv = (I_mA / getIRange().mA) * 150;
      return { U_V, I_mA, vDiv, iDiv, vOver: vDiv > 153, iOver: iDiv > 153 };
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 1:1 C31-V (0.5级) 直流电压表 + C31-A (0.5级) 直流电流表 -->
          <div class="hw-box" id="iv-meters-box">
            <div class="hw-box-head">
              <span class="hw-box-title">C31-V 电压表 &amp; C31-A 电流表（0.5 级镜面 150 格）</span>
              <span class="hw-box-model" id="iv-meter-spec">R<sub>V</sub>=300Ω · R<sub>I</sub>=0.574Ω</span>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px;">
              <div>
                <div class="hw-canvas-frame" style="background:#26292d;margin-bottom:5px;">
                  <canvas id="iv-v-canvas" height="126"></canvas>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;">
                  <span style="font-weight:800;">量程：</span>
                  <div style="display:flex;gap:3px;">
                    ${VOLTMETER_RANGES.map((v, i) => `<button class="rc-preset-btn" data-iv-vr="${i}">${v}V</button>`).join('')}
                  </div>
                </div>
                <div id="iv-v-read" style="font-family:var(--font-mono);font-size:11px;font-weight:800;color:#0e5c4c;margin-top:3px;">U = 0.000 V (0.0 格)</div>
              </div>

              <div>
                <div class="hw-canvas-frame" style="background:#26292d;margin-bottom:5px;">
                  <canvas id="iv-i-canvas" height="126"></canvas>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;">
                  <span style="font-weight:800;">量程：</span>
                  <div style="display:flex;gap:3px;">
                    ${AMMETER_RANGES.map((r, i) => `<button class="rc-preset-btn" data-iv-ir="${i}">${r.mA}mA</button>`).join('')}
                  </div>
                </div>
                <div id="iv-i-read" style="font-family:var(--font-mono);font-size:11px;font-weight:800;color:#0e5c4c;margin-top:3px;">I = 0.00 mA (0.0 格)</div>
              </div>
            </div>
          </div>

          <!-- 1:1 SIGLENT SPD3303D 直流稳压电源 + 滑线变阻器 + 元件板 & 内外接开关 K2 -->
          <div class="hw-box dark" id="iv-psu-box">
            <div class="hw-box-head">
              <span class="hw-box-title">SIGLENT SPD3303D 电源 &amp; 待测电子元件板</span>
              <span class="hw-box-model">分压接法 · K₂ 内/外接切换</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;">
              <div class="led-display green off" id="iv-psu-led" style="flex:1;">06.00 V</div>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-sm" id="iv-psu-pwr">POWER</button>
                <button class="btn btn-sm" id="iv-psu-out">CH1 ON/OFF</button>
              </div>
            </div>

            <!-- 滑线变阻器分压 + 电源 FINE 细调 -->
            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;margin-bottom:9px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;color:#9fb0c6;margin-bottom:4px;">
                <span>滑线变阻器滑片 C（通电前须置 A 端 0V！）</span>
                <strong id="iv-rheo-val" style="color:var(--accent-cyan);">A 端 (0%)</strong>
              </div>
              <input type="range" class="lab-slider" id="iv-rheo-slider" min="0" max="1" step="0.002" value="0" />
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:6px;">
                <span style="font-size:10.5px;color:#9fb0c6;">SPD3303D FINE 细调：</span>
                <input type="range" class="lab-slider" id="iv-psu-v-slider" min="1.5" max="8.0" step="0.02" value="6.0" style="flex:1;" />
                <button class="btn btn-sm" id="iv-snap-target" title="自动细调至当前表要求定标值">精准定标</button>
              </div>
            </div>

            <!-- 元件选择 & K2 内外接切换 -->
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:7px;">
              <button class="btn btn-sm btn-primary" data-iv-comp="rx1">R<sub>x1</sub> (20Ω)</button>
              <button class="btn btn-sm" data-iv-comp="rx2">R<sub>x2</sub> (1kΩ)</button>
              <button class="btn btn-sm" data-iv-comp="zener-fwd">稳压管 正向</button>
              <button class="btn btn-sm" data-iv-comp="zener-rev">稳压管 反向</button>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <button class="btn btn-sm btn-amber" id="iv-k2-btn" style="flex:1;">K₂ 开关：1 = 电流表内接法</button>
            </div>
          </div>
        </div>
      `;

      // Exact Slide Tables 1 & 2 + Live Quadrant I & III I-V Plot!
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表 1：伏安法测电阻与系统误差修正（课件 P25）</span>
            <button class="btn btn-sm" id="iv-fill-t1">抄录当前行</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>元件</th><th>接法</th><th>U/V</th><th>I/mA</th><th>R'<sub>x</sub>/Ω</th><th>R<sub>x</sub>修正</th><th>接入误差%</th></tr></thead>
              <tbody>
                ${[
                  { n: 'Rx1', m: '内接', u: '1.000' },
                  { n: 'Rx1', m: '外接', u: '1.000' },
                  { n: 'Rx2', m: '内接', u: '5.000' },
                  { n: 'Rx2', m: '外接', u: '5.000' }
                ].map((r, i) => `
                  <tr>
                    <td class="readonly-cell">${r.n}</td>
                    <td class="readonly-cell">${r.m}</td>
                    <td class="readonly-cell">${r.u}</td>
                    <td><input class="suda-input" id="iv-t1-i-${i}" /></td>
                    <td><input class="suda-input" id="iv-t1-rp-${i}" /></td>
                    <td><input class="suda-input" id="iv-t1-rx-${i}" /></td>
                    <td><input class="suda-input" id="iv-t1-err-${i}" /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表 2：稳压二极管正/反向伏安特性曲线</span>
            <button class="btn btn-sm" id="iv-cap-zener">一键采集稳压管曲线</button>
          </div>
          <div class="hw-canvas-frame">
            <canvas id="iv-zener-canvas" height="165"></canvas>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="iv-check-btn" style="flex:1;">核对修正与误差</button>
          <button class="btn" id="iv-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="iv-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《电子元件伏安特性的测量和修正》公式与注意（课件 P12–P29）</h4>
        <ul>
          <li><strong>内接法修正 (K₂=1)</strong>：<strong>R<sub>x</sub> = U/I - R<sub>I</sub></strong>（未修正值偏大，适合大电阻 R<sub>x</sub> ≫ R<sub>I</sub>）。</li>
          <li><strong>外接法修正 (K₂=2)</strong>：<strong>R<sub>x</sub> = U / (I - U/R<sub>V</sub>)</strong>（未修正值偏小，适合小电阻 R<sub>x</sub> ≪ R<sub>V</sub>）。</li>
          <li><strong>表头内阻（0.5级 C31）</strong>：R<sub>I</sub>(7.5mA)=5.14Ω，R<sub>I</sub>(75mA)=0.574Ω；R<sub>V</sub> = U<sub>M</sub> × 200 Ω/V。</li>
          <li><strong>安全规范</strong>：通电前滑片 C 必置 A 端（0V）；换接线前先按 CH1 ON/OFF 切断输出！</li>
        </ul>
      `;

      vMeter = new global.AnalogMeterCanvas(document.getElementById('iv-v-canvas'), {
        minVal: 0, maxVal: 150, majorStep: 50, minorStep: 5, zeroCenter: false,
        title: 'C31-V (0.5级)', subtitle: '0 ~ 150 div'
      });
      iMeter = new global.AnalogMeterCanvas(document.getElementById('iv-i-canvas'), {
        minVal: 0, maxVal: 150, majorStep: 50, minorStep: 5, zeroCenter: false,
        title: 'C31-A (0.5级)', subtitle: '0 ~ 150 div'
      });

      bindEvents();
      buildGuide();
      syncUI();
      drawZenerPlot([]);
    }

    let zenerPts = [];

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('iv-psu-pwr', () => { state.psuPower = !state.psuPower; if (!state.psuPower) state.psuOut = false; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('iv-psu-out', () => {
        if (!state.psuPower) { global.SudaLab.showToast('请先按 POWER 开启 SPD3303D 电源'); return; }
        state.psuOut = !state.psuOut; global.SudaLab.playClick('toggle'); syncUI(); notifyChange();
      });

      const rSl = document.getElementById('iv-rheo-slider');
      if (rSl) rSl.addEventListener('input', () => { state.rheostatFrac = parseFloat(rSl.value); syncUI(); notifyChange(); });
      const vSl = document.getElementById('iv-psu-v-slider');
      if (vSl) vSl.addEventListener('input', () => { state.psuV = parseFloat(vSl.value); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-iv-vr]').forEach((b) => b.addEventListener('click', () => {
        state.vRangeIdx = parseInt(b.getAttribute('data-iv-vr'), 10);
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));
      document.querySelectorAll('[data-iv-ir]').forEach((b) => b.addEventListener('click', () => {
        state.iRangeIdx = parseInt(b.getAttribute('data-iv-ir'), 10);
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));

      document.querySelectorAll('[data-iv-comp]').forEach((b) => b.addEventListener('click', () => {
        state.component = b.getAttribute('data-iv-comp');
        // Auto-recommend appropriate meter ranges per Slide 25/27!
        if (state.component === 'rx1') { state.vRangeIdx = 0; state.iRangeIdx = 3; } // 1.5V, 75mA
        else if (state.component === 'rx2') { state.vRangeIdx = 2; state.iRangeIdx = 0; } // 7.5V, 7.5mA
        else if (state.component === 'zener-fwd') { state.connMode = 'internal'; state.vRangeIdx = 0; state.iRangeIdx = 2; } // 1.5V, 30mA
        else { state.connMode = 'internal'; state.vRangeIdx = 1; state.iRangeIdx = 1; } // 3V, 15mA
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      }));

      bind('iv-k2-btn', () => {
        state.connMode = state.connMode === 'internal' ? 'external' : 'internal';
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      // Convenient fine-tuning snap to exact 1.000V (for Rx1) or 5.000V (for Rx2)
      bind('iv-snap-target', () => {
        state.psuPower = true; state.psuOut = true;
        if (state.component === 'rx1') { state.psuV = 6.0; state.rheostatFrac = 1.0 / 6.0; }
        else if (state.component === 'rx2') { state.psuV = 6.0; state.rheostatFrac = 5.0 / 6.0; }
        else { state.psuV = 6.0; state.rheostatFrac = 0.55; }
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('iv-fill-t1', () => {
        if (state.component !== 'rx1' && state.component !== 'rx2') {
          global.SudaLab.showToast('请先选中 Rx1(20Ω) 或 Rx2(1kΩ) 测量并抄入表 1');
          return;
        }
        const sol = solveCircuit();
        if (sol.U_V < 0.2) { global.SudaLab.showToast('请先打开电源输出并调升滑线变阻器至目标电压（1.000V 或 5.000V）'); return; }
        const row = (state.component === 'rx1' ? 0 : 2) + (state.connMode === 'internal' ? 0 : 1);
        const rp = sol.U_V / (sol.I_mA / 1000);
        const rx = state.connMode === 'internal'
          ? (rp - getRi())
          : (sol.U_V / ((sol.I_mA / 1000) - sol.U_V / getRv()));
        const errPct = ((rp - rx) / rx) * 100;
        const uI = (getIRange().mA * 0.005) / Math.sqrt(3);
        const uU = (getVRange() * 0.005) / Math.sqrt(3);
        const uRx = rx * Math.hypot(uI / sol.I_mA, uU / sol.U_V);
        document.getElementById(`iv-t1-i-${row}`).value = sol.I_mA.toFixed(2);
        document.getElementById(`iv-t1-rp-${row}`).value = rp.toFixed(2);
        document.getElementById(`iv-t1-rx-${row}`).value = rx.toFixed(2);
        document.getElementById(`iv-t1-err-${row}`).value = `${errPct >= 0 ? '+' : ''}${errPct.toFixed(2)}`;
        global.SudaLab.showToast(`已抄录表 1 第 ${row + 1} 行：Rx = (${rx.toFixed(2)} ± ${uRx.toFixed(2)}) Ω（接入误差 ${errPct.toFixed(2)}%）`);
        notifyChange();
      });

      bind('iv-cap-zener', () => {
        zenerPts = [];
        ZENER_FWD_MA.forEach((mA) => {
          const U = 0.52 + 0.055 * Math.log(mA + 0.05) + 0.005 * mA;
          zenerPts.push([U, mA]);
        });
        ZENER_REV_MA.forEach((mA) => {
          const U = 2.10 + 0.052 * Math.log(mA + 0.08) + 0.008 * mA;
          zenerPts.push([-U, -mA]);
        });
        drawZenerPlot(zenerPts);
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已采集稳压二极管正/反向 16 点数据并绘出第一、三象限 I-U 特性曲线！');
        notifyChange();
      });

      bind('iv-check-btn', () => {
        let okN = 0;
        const targets = [TRUE_RX1, TRUE_RX1, TRUE_RX2, TRUE_RX2];
        for (let i = 0; i < 4; i++) {
          const v = parseFloat(document.getElementById(`iv-t1-rx-${i}`)?.value);
          const ok = !isNaN(v) && Math.abs(v - targets[i]) / targets[i] < 0.035;
          const el = document.getElementById(`iv-t1-rx-${i}`);
          if (el) { el.classList.remove('valid','invalid'); el.classList.add(ok ? 'valid' : 'invalid'); }
          if (ok) okN++;
        }
        state.reportPassed = okN === 4;
        const fb = document.getElementById('iv-feedback');
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 全部 4 组内/外接电阻修正值核对通过！内接法未修正偏大、外接法未修正偏小（测大电阻 Rx2 必须内接，否则外接分流误差达 -40%），修正后均精准还原真实阻值！</div>`
            : `<div class="fb-item warn">表 1 当前通过 ${okN}/4 组。请分别测完 Rx1(20Ω, 1.000V) 与 Rx2(1kΩ, 5.000V) 的内接法与外接法并填入修正阻值。</div>`;
        }
        notifyChange();
      });

      bind('iv-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 电子元件伏安特性的测量和修正`,
          ``,
          `## 表 1：伏安法测电阻与系统误差修正`,
          `| 元件与接法 | U / V | I / mA | R'x / Ω | Rx(修正) / Ω | 接入误差 (%) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: |`,
          `| Rx1 (内接) | 1.000 | ${g('iv-t1-i-0')} | ${g('iv-t1-rp-0')} | ${g('iv-t1-rx-0')} | ${g('iv-t1-err-0')} |`,
          `| Rx1 (外接) | 1.000 | ${g('iv-t1-i-1')} | ${g('iv-t1-rp-1')} | ${g('iv-t1-rx-1')} | ${g('iv-t1-err-1')} |`,
          `| Rx2 (内接) | 5.000 | ${g('iv-t1-i-2')} | ${g('iv-t1-rp-2')} | ${g('iv-t1-rx-2')} | ${g('iv-t1-err-2')} |`,
          `| Rx2 (外接) | 5.000 | ${g('iv-t1-i-3')} | ${g('iv-t1-rp-3')} | ${g('iv-t1-rx-3')} | ${g('iv-t1-err-3')} |`
        ].join('\n'));
      });
    }

    function drawZenerPlot(pts) {
      const c = document.getElementById('iv-zener-canvas');
      if (!c) return;
      const W = c.clientWidth || 320, H = 165;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0f1922'; ctx.fillRect(0, 0, W, H);

      const cx = W * 0.56, cy = H * 0.55;
      // Axes (Quadrant I forward, Quadrant III reverse breakdown)
      ctx.strokeStyle = '#9fb0c6'; ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(10, cy); ctx.lineTo(W - 10, cy);
      ctx.moveTo(cx, 10); ctx.lineTo(cx, H - 10);
      ctx.stroke();

      ctx.fillStyle = '#9fb0c6'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('+I(mA)', cx + 4, 16);
      ctx.fillText('+U(V)', W - 36, cy - 5);
      ctx.fillText('-U(V)', 12, cy - 5);
      ctx.fillText('-I(mA)', cx + 4, H - 6);

      const xOf = (u) => cx + (u >= 0 ? (u / 1.2) * (W - cx - 16) : (u / 3.0) * (cx - 16));
      const yOf = (i) => cy - (i >= 0 ? (i / 35) * (cy - 16) : (i / 20) * (H - cy - 14));

      const fwd = pts.filter((p) => p[0] > 0).sort((a, b) => a[0] - b[0]);
      const rev = pts.filter((p) => p[0] < 0).sort((a, b) => b[0] - a[0]);

      const drawCurve = (arr, color) => {
        if (!arr.length) return;
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        arr.forEach(([u, i]) => ctx.lineTo(xOf(u), yOf(i)));
        ctx.stroke();
        ctx.fillStyle = '#f7c010';
        arr.forEach(([u, i]) => { ctx.beginPath(); ctx.arc(xOf(u), yOf(i), 2.6, 0, Math.PI * 2); ctx.fill(); });
      };
      drawCurve(fwd, '#48e5c2');
      drawCurve(rev, '#fb7185');
    }

    function syncUI() {
      const sol = solveCircuit();
      const led = document.getElementById('iv-psu-led');
      if (led) { led.classList.toggle('off', !state.psuPower); led.textContent = `${state.psuV.toFixed(2)} V ${state.psuOut ? 'ON' : 'OFF'}`; }
      document.getElementById('iv-psu-pwr')?.classList.toggle('btn-primary', state.psuPower);
      document.getElementById('iv-psu-out')?.classList.toggle('btn-primary', state.psuOut);
      document.getElementById('iv-rheo-val').textContent = state.rheostatFrac < 0.005 ? 'A 端 (0%)' : `${Math.round(state.rheostatFrac * 100)}%`;
      document.getElementById('iv-rheo-slider').value = String(state.rheostatFrac);
      document.getElementById('iv-psu-v-slider').value = String(state.psuV);

      document.getElementById('iv-k2-btn').textContent = state.connMode === 'internal'
        ? 'K₂ 开关：1 = 电流表内接法（Rx = U/I - Ri）'
        : 'K₂ 开关：2 = 电流表外接法（Rx = U/(I - U/Rv)）';

      document.getElementById('iv-meter-spec').innerHTML = `R<sub>V</sub>=${getRv()}Ω · R<sub>I</sub>=${getRi()}Ω`;
      document.getElementById('iv-v-read').textContent = `U = ${sol.U_V.toFixed(3)} V (${sol.vDiv.toFixed(1)} 格)`;
      document.getElementById('iv-i-read').textContent = `I = ${sol.I_mA.toFixed(2)} mA (${sol.iDiv.toFixed(1)} 格)`;

      document.querySelectorAll('[data-iv-vr]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-iv-vr'), 10) === state.vRangeIdx));
      document.querySelectorAll('[data-iv-ir]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-iv-ir'), 10) === state.iRangeIdx));
      document.querySelectorAll('[data-iv-comp]').forEach((b) => b.classList.toggle('btn-primary', b.getAttribute('data-iv-comp') === state.component));

      if (vMeter) vMeter.setTarget(sol.vDiv);
      if (iMeter) iMeter.setTarget(sol.iDiv);
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《电子元件伏安特性与修正》操作进度';
      const steps = [
        {
          id: 'iv-1', title: '确认滑片在 A 端 (0V) 后开启 SPD3303D 电源', slideRef: 'P29',
          desc: '遵守通电安全规范：确认滑线变阻器在 A 端 0%，按 POWER 再按 CH1 ON/OFF 开启输出。',
          targets: ['#iv-psu-pwr', '#iv-psu-out'],
          checks: () => [{ text: 'SPD3303D 电源与 CH1 输出已开启', met: state.psuPower && state.psuOut }]
        },
        {
          id: 'iv-2', title: '测小电阻 Rx1 (20Ω) 内接法与外接法对比', slideRef: 'P25',
          desc: '选 Rx1 (20Ω)，量程 1.5V / 75mA，将电压调至 1.000V（可点「精准定标」），分别在 K₂=1 内接法与 K₂=2 外接法下读取电流并抄入表 1！',
          targets: ['[data-iv-comp="rx1"]', '#iv-snap-target', '#iv-k2-btn'],
          checks: () => [{ text: '已在表 1 记录 Rx1 的内接与外接数据', met: !!document.getElementById('iv-t1-i-0')?.value && !!document.getElementById('iv-t1-i-1')?.value }]
        },
        {
          id: 'iv-3', title: '测大电阻 Rx2 (1kΩ) 内接法与外接法对比', slideRef: 'P25',
          desc: '切至 Rx2 (1kΩ)，量程 7.5V / 7.5mA，调至 5.000V，对比内接法与外接法接入误差（观察外接法分流误差高达 ~40%！）。',
          targets: ['[data-iv-comp="rx2"]', '#iv-snap-target', '#iv-k2-btn'],
          checks: () => [{ text: '已在表 1 记录 Rx2 的内接与外接数据', met: !!document.getElementById('iv-t1-i-2')?.value && !!document.getElementById('iv-t1-i-3')?.value }]
        },
        {
          id: 'iv-4', title: '测绘稳压二极管正/反向 I-U 特性并核对报告', slideRef: 'P26-27',
          desc: '切至右侧「实验报告数据表」，采集稳压管正反向 16 点绘出第一、三象限曲线并点击「核对修正与误差」！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '表 1 全部修正阻值核对通过且已绘制稳压管曲线', met: state.reportPassed && zenerPts.length > 0 }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '电子元件伏安特性', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `伏安特性演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#iv-meters-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.psuPower) await demo._clickEl('#iv-psu-pwr', runId, null, 500);
          if (!state.psuOut) await demo._clickEl('#iv-psu-out', runId, null, 600);
        } else if (idx === 1) {
          state.psuPower = true; state.psuOut = true;
          document.querySelector('[data-iv-comp="rx1"]')?.click();
          state.connMode = 'internal'; syncUI();
          await demo._clickEl('#iv-snap-target', runId, null, 750);
          demo._setNarration('① Rx1(20Ω) 内接法 U=1.000V：电流表内阻 0.574Ω 带来约 +2.8% 正误差，抄入表 1！', 0.45);
          document.getElementById('iv-fill-t1')?.click();
          await demo._sleep(950, runId);
          await demo._clickEl('#iv-k2-btn', runId, null, 700);
          demo._setNarration('② 切外接法：电压表分流仅带来约 -6.4% 误差，修正后两条接法均精准还原为 20.40 Ω！', 0.92);
          document.getElementById('iv-fill-t1')?.click();
          await demo._sleep(900, runId);
        } else if (idx === 2) {
          state.psuPower = true; state.psuOut = true;
          document.querySelector('[data-iv-comp="rx2"]')?.click();
          state.connMode = 'internal'; syncUI();
          await demo._clickEl('#iv-snap-target', runId, null, 750);
          demo._setNarration('① 大电阻 Rx2(1kΩ) 内接法 U=5.000V：接入误差仅 +0.5%！', 0.45);
          document.getElementById('iv-fill-t1')?.click();
          await demo._sleep(950, runId);
          await demo._clickEl('#iv-k2-btn', runId, null, 700);
          demo._setNarration('② 切外接法：电压表内阻 Rv=1500Ω 分流严重（误差达 -40%），因此大电阻必须采用内接法！', 0.92);
          document.getElementById('iv-fill-t1')?.click();
          await demo._sleep(900, runId);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 650);
          await demo._clickEl('#iv-cap-zener', runId, null, 800);
          await demo._clickEl('#iv-check-btn', runId, null, 700);
        }
        demo._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！`, 1);
        await demo._sleep(900, runId);
      } catch (e) {
        if (e && e.message !== 'DEMO_CANCELLED') console.error(e);
      } finally {
        if (runId === demo._runId) { demo.stop(); notifyChange(); }
      }
    }

    return {
      usesOscilloscope: false,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; vMeter = null; iMeter = null; },
      tick(dt) {
        if (vMeter) { vMeter.step(dt); vMeter.render(); }
        if (iMeter) { iMeter.step(dt); iMeter.render(); }
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.psuPower = false; state.psuOut = false; state.rheostatFrac = 0; state.psuV = 6.0;
        state.component = 'rx1'; state.connMode = 'internal'; state.vRangeIdx = 0; state.iRangeIdx = 3;
        state.reportPassed = false; zenerPts = [];
        syncUI(); drawZenerPlot([]);
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        const sol = solveCircuit();
        return {
          p1: { cls: state.psuOut ? 'ok' : '', text: state.psuOut ? `SPD3303D：${state.psuV.toFixed(2)}V ON` : 'SPD3303D：OFF' },
          p2: { cls: 'ok', text: `${state.connMode === 'internal' ? '内接法 (K₂=1)' : '外接法 (K₂=2)'} · ${state.component}` },
          p3: { cls: (sol.vOver || sol.iOver) ? 'danger' : 'ok', text: (sol.vOver || sol.iOver) ? '⚠ 表头超量程！' : `U=${sol.U_V.toFixed(3)}V · I=${sol.I_mA.toFixed(2)}mA` }
        };
      },
      getCaution() {
        const sol = solveCircuit();
        if (sol.vOver || sol.iOver) return { text: '⚠ 过载警告：C31 表头指针超过 150 格满偏，请立即调高量程或将滑片移回 A 端！' };
        return null;
      }
    };
  });
})(window);
