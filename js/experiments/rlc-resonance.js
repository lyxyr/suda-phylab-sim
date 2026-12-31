/* ==========================================================================
   实验 EM-05：RLC 串联电路谐振特性研究 (X-Y 椭圆缩直线判谐振 + 扫频测 Q 值与带宽)
   严格对照苏州大学孙宝印老师课件 P1~P26
   ========================================================================== */
(function (global) {
  'use strict';

  const SWEEP_FREQS = [300, 400, 500, 600, 650, 680, 700, 712, 720, 740, 800, 900, 1000, 1200, 1500];

  global.SudaLab.registerPlugin('rlc-resonance', function createRLCResonancePlugin(host) {
    const { osc, demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      freqHz: 500.0,
      Uin: 1.00,       // Held constant at 1.00 Vrms (Slide 21)
      L_H: 0.1,
      r_ohm: 25.0,     // Inductor internal resistance r
      C_uF: 0.5,
      R1_ohm: 198.6,   // External resistance R1 = R0 - r (R0 = 223.6 Ω for Q = 2)
      probeTarget: 'UR', // 'U' | 'UL' | 'UC' | 'UR'
      foundResonance: false,
      sweptCount: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function solveCircuit(f = state.freqHz) {
      const w = 2 * Math.PI * f;
      const XL = w * state.L_H;
      const XC = 1 / (w * state.C_uF * 1e-6);
      const Rtot = state.R1_ohm + state.r_ohm;
      const Z = Math.sqrt(Rtot * Rtot + (XL - XC) * (XL - XC));
      const I = state.Uin / Z; // Amps (RMS)
      const phiRad = Math.atan2(XL - XC, Rtot); // U leads I by phiRad
      const f0 = 1 / (2 * Math.PI * Math.sqrt(state.L_H * state.C_uF * 1e-6));
      const Q = (1 / Rtot) * Math.sqrt(state.L_H / (state.C_uF * 1e-6));
      const UL = I * Math.sqrt(state.r_ohm * state.r_ohm + XL * XL);
      const UC = I * XC;
      const UR = I * state.R1_ohm;
      return { f0, Q, Z, I, ImA: I * 1000, phiRad, phiDeg: phiRad * 180 / Math.PI, U: state.Uin, UL, UC, UR, Rtot };
    }

    // X-Y Lissajous phase ellipse: X(CH1) = U_R (in phase with I), Y(CH2) = U (leads by phiRad)!
    // At exact resonance phi = 0 -> ellipse collapses into a crisp straight diagonal line!
    const oscAdapter = {
      getChannelSpec(chKey) {
        const sol = solveCircuit();
        if (chKey === 'ch1') return { active: true, freq: state.freqHz, vpp: sol.UR * 2 * Math.SQRT2, phaseLeadRad: 0 };
        if (chKey === 'ch2') return { active: true, freq: state.freqHz, vpp: sol.U * 2 * Math.SQRT2, phaseLeadRad: sol.phiRad };
        return { active: false, freq: 0, vpp: 0 };
      },
      sampleChannel(chKey, tSec) {
        const sol = solveCircuit();
        if (chKey === 'ch1') return sol.UR * Math.SQRT2 * Math.sin(2 * Math.PI * state.freqHz * tSec);
        if (chKey === 'ch2') return sol.U * Math.SQRT2 * Math.sin(2 * Math.PI * state.freqHz * tSec + sol.phiRad);
        return 0;
      },
      getCustomXYPoints(s, vDivX, vDivY) {
        if (!s.ch1.enabled || !s.ch2.enabled || s.ch1.gnd || s.ch2.gnd) return null;
        const sol = solveCircuit();
        const ax = (sol.UR * Math.SQRT2) / vDivX;
        const ay = (sol.U * Math.SQRT2) / vDivY;
        const pts = [];
        const N = 240;
        for (let i = 0; i <= N; i++) {
          const th = (i / N) * 2 * Math.PI;
          pts.push([ax * Math.sin(th), ay * Math.sin(th + sol.phiRad)]);
        }
        return pts;
      }
    };

    function mount() {
      osc.state.power = true; osc.warmup = 1;
      osc.state.ch1.enabled = true; osc.state.ch2.enabled = true;
      osc.state.horiz.xyMode = true; // Slide 19: X-Y mode ellipse -> line!
      osc.knobs.ch1Volts.setValue(5, false); // 0.5V/div
      osc.knobs.ch2Volts.setValue(5, false); // 0.5V/div
      osc.knobs.ch1Pos.setValue(0, false);
      osc.knobs.ch2Pos.setValue(0, false);
      osc.knobs.horizPos.setValue(0, false);
      osc.knobs.inten.setValue(0.60, false);
      osc.knobs.focus.setValue(0.50, false);
      osc._syncUI();

      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 低频信号发生器 + 串联 RLC 元件箱 -->
          <div class="hw-box" id="rlcr-gen-box">
            <div class="hw-box-head">
              <span class="hw-box-title">RLC 串联谐振激励源 &amp; 元件箱</span>
              <span class="hw-box-model">L=0.1H (r=25Ω) · C=0.5μF</span>
            </div>

            <div style="margin-bottom:9px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <span style="font-size:12px;font-weight:800;">扫频频率 f（寻找 X-Y 椭圆缩成斜直线的谐振点 f<sub>0</sub>）</span>
                <strong id="rlcr-f-val" style="font-family:var(--font-mono);font-size:14px;color:#0e5c4c;">500.0 Hz</strong>
              </div>
              <input type="range" class="lab-slider" id="rlcr-f-slider" min="300" max="1500" step="1" value="500" />
              <div class="rc-presets-row" style="margin-top:6px;">
                ${[300, 500, 650, 700, 712, 740, 900, 1200, 1500].map((f) => `<button class="rc-preset-btn" data-rlcr-f="${f}">${f}Hz</button>`).join('')}
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:rgba(0,0,0,0.06);padding:8px;border-radius:7px;">
              <div>
                <div style="font-size:11px;font-weight:700;margin-bottom:3px;">外接电阻 R<sub>1</sub> = R<sub>0</sub> - r：<strong id="rlcr-r1-val">198.6 Ω</strong></div>
                <input type="range" class="lab-slider" id="rlcr-r1-slider" min="40" max="500" step="0.2" value="198.6" />
                <div style="font-size:9.5px;color:#4a5054;margin-top:2px;">Q=2 时 R<sub>0</sub>=223.6Ω → R<sub>1</sub>=198.6Ω</div>
              </div>
              <div>
                <div style="font-size:11px;font-weight:700;margin-bottom:3px;">电源有效值 U（需保持 1.00V）</div>
                <input type="range" class="lab-slider" id="rlcr-u-slider" min="0.5" max="2.0" step="0.05" value="1.0" />
                <div style="font-size:10px;font-family:var(--font-mono);color:#0f5c4e;margin-top:2px;" id="rlcr-u-val">U = 1.00 V</div>
              </div>
            </div>
          </div>

          <!-- 交流毫伏表（可切测 U / UL / UC / UR） -->
          <div class="hw-box dark" id="rlcr-meter-box">
            <div class="hw-box-head">
              <span class="hw-box-title">交流毫伏表（切换测量节点）</span>
              <span class="hw-box-model">保留 3 位有效数字</span>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
              <div>
                <div style="font-size:10.5px;color:#9fb0c6;margin-bottom:3px;" id="rlcr-probe-lbl">当前测：电阻电压 U_R (V)</div>
                <div class="led-display amber" id="rlcr-led-v">0.542</div>
              </div>
              <div>
                <div style="font-size:10.5px;color:#9fb0c6;margin-bottom:3px;">回路电流 I = U_R/R₁ (mA)</div>
                <div class="led-display green" id="rlcr-led-i">2.73</div>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:9px;">
              <button class="btn btn-sm" data-rlcr-probe="U">测总压 U</button>
              <button class="btn btn-sm" data-rlcr-probe="UL">测电感 U<sub>L</sub></button>
              <button class="btn btn-sm" data-rlcr-probe="UC">测电容 U<sub>C</sub></button>
              <button class="btn btn-sm btn-primary" data-rlcr-probe="UR">测电阻 U<sub>R</sub></button>
            </div>

            <div id="rlcr-phase-info" style="font-family:var(--font-mono);font-size:11px;color:#9df7df;background:rgba(0,0,0,0.3);padding:6px 9px;border-radius:6px;">
              当前相位差 φ = -55.4°（X-Y 屏呈椭圆，继续扫频寻找 φ = 0° 直线）
            </div>
          </div>
        </div>
      `;

      // Report Panel (Slide 22 Table + Live I-f Resonance Curve!)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>RLC 串联谐振扫频表（课件 P22）</span>
            <button class="btn btn-sm" id="rlcr-capture-pt">采集当前 f 点</button>
          </div>
          <div class="report-table-wrap" style="max-height:195px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>f/Hz</th><th>U<sub>L</sub>/V</th><th>U<sub>C</sub>/V</th><th>U<sub>R</sub>/V</th><th>I/mA</th></tr>
              </thead>
              <tbody>
                ${SWEEP_FREQS.map((f, i) => `
                  <tr>
                    <td class="readonly-cell">${f}</td>
                    <td><input class="suda-input" id="rlcr-ul-${i}" /></td>
                    <td><input class="suda-input" id="rlcr-uc-${i}" /></td>
                    <td><input class="suda-input" id="rlcr-ur-${i}" /></td>
                    <td><input class="suda-input" id="rlcr-i-${i}" /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>I - f 串联谐振曲线 &amp; 品质因数 Q 验证</span>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:8px;">
            <canvas id="rlcr-plot-canvas" height="150"></canvas>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>f<sub>0实验</sub>/Hz</th><th>Q<sub>电压</sub>=U<sub>C</sub>/U</th><th>Δf/Hz</th><th>Q<sub>带宽</sub>=f<sub>0</sub>/Δf</th></tr></thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="rlcr-f0-in" placeholder="712" /></td>
                  <td><input class="suda-input" id="rlcr-qv-in" placeholder="2.00" /></td>
                  <td><input class="suda-input" id="rlcr-df-in" placeholder="356" /></td>
                  <td><input class="suda-input" id="rlcr-qb-in" placeholder="2.00" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="rlcr-check-btn" style="flex:1;">核对谐振数据</button>
          <button class="btn" id="rlcr-export-btn">导出记录</button>
        </div>
        <div class="report-feedback" id="rlcr-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《RLC 串联电路谐振特性研究》原理与注意（课件 P9–P24）</h4>
        <ul>
          <li><strong>谐振条件</strong>：ω<sub>0</sub>L = 1/(ω<sub>0</sub>C)，谐振频率 <strong>f<sub>0</sub> = 1 / (2π√LC)</strong>；此时阻抗最小 Z = R，总电压 U 与电流 I 同相（φ = 0），示波器 <strong>X-Y 椭圆缩为斜直线</strong>！</li>
          <li><strong>电压谐振测 Q</strong>：谐振时 U<sub>C</sub> = Q·U、U<sub>L</sub> ≈ Q·U，故 <strong>Q = U<sub>C</sub> / U</strong>。</li>
          <li><strong>频率带宽测 Q</strong>：电流降为 I<sub>max</sub>/√2 对应的两频点之差 Δf = f<sub>H</sub> - f<sub>L</sub>，则 <strong>Q = f<sub>0</sub> / Δf</strong>。</li>
          <li><strong>注意</strong>：改变频率时须保持输入电压 <strong>U = 1.00 V</strong> 不变，且 U 不可过大以防谐振高电压击穿电容。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawResonancePlot();
    }

    function bindEvents() {
      const fSl = document.getElementById('rlcr-f-slider');
      if (fSl) fSl.addEventListener('input', () => {
        state.freqHz = parseFloat(fSl.value);
        if (Math.abs(state.freqHz - 711.76) <= 6) state.foundResonance = true;
        syncUI(); notifyChange();
      });

      const rSl = document.getElementById('rlcr-r1-slider');
      if (rSl) rSl.addEventListener('input', () => { state.R1_ohm = parseFloat(rSl.value); syncUI(); notifyChange(); });

      const uSl = document.getElementById('rlcr-u-slider');
      if (uSl) uSl.addEventListener('input', () => { state.Uin = parseFloat(uSl.value); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-rlcr-f]').forEach((b) => b.addEventListener('click', () => {
        state.freqHz = parseFloat(b.getAttribute('data-rlcr-f'));
        if (Math.abs(state.freqHz - 711.76) <= 6) state.foundResonance = true;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      document.querySelectorAll('[data-rlcr-probe]').forEach((b) => b.addEventListener('click', () => {
        state.probeTarget = b.getAttribute('data-rlcr-probe');
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      }));

      const capBtn = document.getElementById('rlcr-capture-pt');
      if (capBtn) capBtn.addEventListener('click', () => {
        // Find nearest frequency row within 8 Hz
        let bestI = -1, bestD = 999;
        SWEEP_FREQS.forEach((f, i) => {
          const d = Math.abs(f - state.freqHz);
          if (d < bestD) { bestD = d; bestI = i; }
        });
        if (bestD > 8) {
          global.SudaLab.showToast('请先把频率调至表内频点附近（如 300, 500, 712, 900 Hz 等）再采集');
          return;
        }
        const sol = solveCircuit(SWEEP_FREQS[bestI]);
        document.getElementById(`rlcr-ul-${bestI}`).value = sol.UL.toFixed(3);
        document.getElementById(`rlcr-uc-${bestI}`).value = sol.UC.toFixed(3);
        document.getElementById(`rlcr-ur-${bestI}`).value = sol.UR.toFixed(3);
        document.getElementById(`rlcr-i-${bestI}`).value = sol.ImA.toFixed(2);
        state.sweptCount = SWEEP_FREQS.filter((_, i) => document.getElementById(`rlcr-i-${i}`)?.value).length;
        drawResonancePlot();
        global.SudaLab.showToast(`已采集 f = ${SWEEP_FREQS[bestI]} Hz 处 UL / UC / UR / I 数据！`);
        notifyChange();
      });

      const chkBtn = document.getElementById('rlcr-check-btn');
      if (chkBtn) chkBtn.addEventListener('click', () => {
        const mark = (id, ok) => { const el = document.getElementById(id); if (el) { el.classList.remove('valid','invalid'); el.classList.add(ok ? 'valid' : 'invalid'); } };
        const f0 = parseFloat(document.getElementById('rlcr-f0-in')?.value);
        const qv = parseFloat(document.getElementById('rlcr-qv-in')?.value);
        const df = parseFloat(document.getElementById('rlcr-df-in')?.value);
        const qb = parseFloat(document.getElementById('rlcr-qb-in')?.value);
        const o1 = !isNaN(f0) && Math.abs(f0 - 711.8) <= 12;
        const o2 = !isNaN(qv) && Math.abs(qv - 2.0) <= 0.15;
        const o3 = !isNaN(df) && Math.abs(df - 356) <= 28;
        const o4 = !isNaN(qb) && Math.abs(qb - 2.0) <= 0.2;
        mark('rlcr-f0-in', o1); mark('rlcr-qv-in', o2); mark('rlcr-df-in', o3); mark('rlcr-qb-in', o4);
        drawResonancePlot();
        state.reportPassed = o1 && o2 && o3 && o4;
        const fb = document.getElementById('rlcr-feedback');
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 串联谐振频率 f<sub>0</sub> ≈ 711.8 Hz、电压法 Q 与带宽法 Q 均核对通过！</div>`
            : `<div class="fb-item warn">请核对标红项：L=0.1H, C=0.5μF 时 f<sub>0</sub>≈711.8Hz，Q≈2.00，半功率带宽 Δf≈356Hz。</div>`;
        }
        notifyChange();
      });

      const expBtn = document.getElementById('rlcr-export-btn');
      if (expBtn) expBtn.addEventListener('click', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · RLC 串联电路谐振特性`,
          ``,
          `- 参数：$L=0.1\\text{ H},\\ C=0.5\\,\\mu\\text{F},\\ r=25\\,\\Omega,\\ R_1=${state.R1_ohm.toFixed(1)}\\,\\Omega,\\ U=1.00\\text{ V}$`,
          `- 谐振频率 $f_0$ = ${g('rlcr-f0-in')} Hz，电压法 $Q$ = ${g('rlcr-qv-in')}，带宽 $\\Delta f$ = ${g('rlcr-df-in')} Hz，带宽法 $Q$ = ${g('rlcr-qb-in')}`,
          ``,
          `| f/Hz | UL/V | UC/V | UR/V | I/mA |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...SWEEP_FREQS.map((f, i) => `| ${f} | ${g(`rlcr-ul-${i}`)} | ${g(`rlcr-uc-${i}`)} | ${g(`rlcr-ur-${i}`)} | ${g(`rlcr-i-${i}`)} |`)
        ].join('\n'));
      });
    }

    function drawResonancePlot() {
      const c = document.getElementById('rlcr-plot-canvas');
      if (!c) return;
      const W = c.clientWidth || 320, H = 150;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0f1922'; ctx.fillRect(0, 0, W, H);
      const pad = { l: 34, r: 12, t: 12, b: 24 };
      const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;

      // Theoretical faint guide curve + Imax/sqrt(2) line
      const iMax = solveCircuit(711.76).ImA;
      const yMax = Math.max(5.5, iMax * 1.15);
      const xOf = (f) => pad.l + ((f - 250) / 1300) * pw;
      const yOf = (im) => pad.t + ph - (im / yMax) * ph;

      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.setLineDash([4, 4]);
      const yHalf = yOf(iMax / Math.SQRT2);
      ctx.beginPath(); ctx.moveTo(pad.l, yHalf); ctx.lineTo(pad.l + pw, yHalf); ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#9fb0c6'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + ph); ctx.lineTo(pad.l + pw, pad.t + ph); ctx.stroke();
      ctx.fillStyle = '#9fb0c6'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('I(mA)', 3, 12);
      ctx.fillText('f(Hz)', W - 36, H - 5);
      ctx.fillText('0.707Im', pad.l + 4, yHalf - 3);

      // Recorded sweep points
      const pts = [];
      SWEEP_FREQS.forEach((f, i) => {
        const iv = parseFloat(document.getElementById(`rlcr-i-${i}`)?.value);
        if (!isNaN(iv)) pts.push([f, iv]);
      });
      if (pts.length) {
        ctx.strokeStyle = '#48e5c2'; ctx.lineWidth = 2;
        ctx.beginPath();
        pts.forEach(([f, iv], k) => k === 0 ? ctx.moveTo(xOf(f), yOf(iv)) : ctx.lineTo(xOf(f), yOf(iv)));
        ctx.stroke();
        ctx.fillStyle = '#f7c010';
        pts.forEach(([f, iv]) => { ctx.beginPath(); ctx.arc(xOf(f), yOf(iv), 3, 0, Math.PI * 2); ctx.fill(); });
      }
    }

    function syncUI() {
      const sol = solveCircuit();
      const setT = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      setT('rlcr-f-val', `${state.freqHz.toFixed(1)} Hz`);
      setT('rlcr-r1-val', `${state.R1_ohm.toFixed(1)} Ω`);
      setT('rlcr-u-val', `U = ${state.Uin.toFixed(2)} V`);
      const fSl = document.getElementById('rlcr-f-slider');
      if (fSl) fSl.value = String(state.freqHz);

      const valMap = { U: sol.U, UL: sol.UL, UC: sol.UC, UR: sol.UR };
      const lblMap = { U: '当前测：总输入电压 U (V)', UL: '当前测：电感电压 U_L (V)', UC: '当前测：电容电压 U_C (V)', UR: '当前测：电阻电压 U_R (V)' };
      setT('rlcr-probe-lbl', lblMap[state.probeTarget]);
      setT('rlcr-led-v', valMap[state.probeTarget].toFixed(3));
      setT('rlcr-led-i', sol.ImA.toFixed(2));

      document.querySelectorAll('[data-rlcr-probe]').forEach((b) => {
        b.classList.toggle('btn-primary', b.getAttribute('data-rlcr-probe') === state.probeTarget);
      });
      document.querySelectorAll('[data-rlcr-f]').forEach((b) => {
        b.classList.toggle('active', Math.abs(parseFloat(b.getAttribute('data-rlcr-f')) - state.freqHz) < 1.5);
      });

      const phEl = document.getElementById('rlcr-phase-info');
      if (phEl) {
        const isRes = Math.abs(sol.phiDeg) < 2.2;
        phEl.textContent = isRes
          ? `★ 已达串联谐振！φ = ${sol.phiDeg.toFixed(1)}°（X-Y 椭圆缩成斜直线），UC = ${sol.UC.toFixed(2)}V ≈ ${sol.Q.toFixed(2)}·U`
          : `当前相位差 φ = ${sol.phiDeg.toFixed(1)}°（X-Y 屏呈椭圆，继续扫频使椭圆缩成斜直线）`;
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《RLC 串联谐振》操作进度';
      const steps = [
        {
          id: 'rr-1', title: '确认电路参数与 X-Y 椭圆显示', slideRef: 'P16-19',
          desc: '设 L=0.1H, C=0.5μF, R1=198.6Ω (Q=2)，保持输入电压 U=1.00V，示波器置于 X-Y 模式观察电压 U 与电流 I 的相位椭圆。',
          targets: ['#rlcr-gen-box', '#btn-horiz-xy'],
          checks: () => [
            { text: '示波器开机且处于 X-Y 模式，输入电压 U = 1.00 V', met: osc.state.power && osc.state.horiz.xyMode && Math.abs(state.Uin - 1.0) < 0.03 }
          ]
        },
        {
          id: 'rr-2', title: '扫频使 X-Y 椭圆缩为斜直线，找出 f0', slideRef: 'P20',
          desc: '缓慢拖动频率滑块（或在 680~740Hz 附近精调），当示波器上的李萨如椭圆完全缩成一条斜直线时，读出谐振频率 f0 ≈ 712 Hz！',
          targets: ['#rlcr-f-slider'],
          checks: () => [{ text: '找到 X-Y 椭圆缩成斜直线的谐振频率 f0 (≈712 Hz)', met: state.foundResonance }]
        },
        {
          id: 'rr-3', title: '测谐振点 UL、UC 验证电压谐振 Q = UC/U', slideRef: 'P20, P23',
          desc: '在谐振频率 f0 处分别点击毫伏表「测电感 UL」和「测电容 UC」，验证谐振时 UL ≈ UC ≈ 2.00V = Q·U（高于总压 U！）。',
          targets: ['#rlcr-meter-box'],
          checks: () => [
            { text: '在谐振点附近切测 UC 或 UL 观察到电压放大 (> 1.8V)', met: Math.abs(state.freqHz - 711.8) < 12 && (state.probeTarget === 'UC' || state.probeTarget === 'UL') }
          ]
        },
        {
          id: 'rr-4', title: '扫频采集 I-f 谐振曲线并核对 Q 值', slideRef: 'P21-23',
          desc: '切至「实验报告数据表」，在谐振峰两侧多采几个频点绘制 I-f 曲线，并用电压法与带宽法 (Q=f0/Δf) 核对 Q 值！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '谐振频率 f0 与两种 Q 值计算核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        'RLC 串联谐振', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `RLC 谐振演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#osc-chassis', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          osc.state.horiz.xyMode = true; osc._syncUI();
          state.Uin = 1.00; state.freqHz = 500; syncUI(); notifyChange();
          demo._setNarration('观察荧光屏：f = 500 Hz 偏离谐振点，U 与 I 存在相位差，X-Y 屏呈现张开的斜椭圆！', 0.9);
          await demo._sleep(1400, runId);
        } else if (idx === 1) {
          demo._setNarration('逐步扫频升高频率：注意看示波器上的椭圆随着接近 712 Hz 逐渐变窄并缩成一条斜直线！', 0.55);
          for (const f of [450, 550, 630, 675, 698, 712]) {
            state.freqHz = f; if (f === 712) state.foundResonance = true;
            syncUI(); notifyChange();
            await demo._sleep(560, runId);
          }
          demo._setNarration('★ f0 ≈ 712 Hz！椭圆完全缩成斜直线（φ ≈ 0°），这就是串联谐振点！', 0.95);
          await demo._sleep(1200, runId);
        } else if (idx === 2) {
          state.freqHz = 712; state.foundResonance = true;
          demo._setNarration('在 f0=712Hz 处切测电容电压 UC——看！UC ≈ 2.00V，竟然是输入总压 1.00V 的 2 倍（Q = UC/U = 2）！', 0.88);
          state.probeTarget = 'UC'; syncUI(); notifyChange();
          await demo._sleep(1500, runId);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 700);
          demo._setNarration('自动示范采集几个典型扫频点绘出尖峰状 I-f 谐振曲线……', 0.75);
          for (const f of [300, 500, 650, 712, 800, 1000, 1500]) {
            state.freqHz = f; syncUI();
            document.getElementById('rlcr-capture-pt')?.click();
            await demo._sleep(420, runId);
          }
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
      usesOscilloscope: true,
      oscAdapter,
      mount,
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.freqHz = 500; state.Uin = 1.0; state.R1_ohm = 198.6; state.probeTarget = 'UR';
        state.foundResonance = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        const sol = solveCircuit();
        return {
          p2: { cls: Math.abs(sol.phiDeg) < 2.2 ? 'ok' : 'warn', text: `f=${state.freqHz.toFixed(0)}Hz · φ=${sol.phiDeg.toFixed(1)}°` },
          p3: { cls: 'ok', text: `I=${sol.ImA.toFixed(2)}mA · UC=${sol.UC.toFixed(2)}V` }
        };
      },
      getCaution() {
        if (state.Uin > 1.6 && Math.abs(state.freqHz - 711.8) < 25) {
          return { amber: true, text: '⚠ 课件注意事项 1：输入电压过高导致谐振电容电压过高，实验要求保持 U = 1.00 V！' };
        }
        return null;
      }
    };
  });
})(window);
