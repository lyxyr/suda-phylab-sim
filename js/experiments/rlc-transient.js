/* ==========================================================================
   实验 EM-04：RLC 串联电路暂态过程 (方波激励 RC 充放电 + RLC 欠/临界/过阻尼)
   严格对照苏州大学孙宝印老师课件 P1~P24
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('rlc-transient', function createRLCTransientPlugin(host) {
    const { osc, demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      power: true,
      mode: 'rc',        // 'square' | 'rc' | 'rlc'
      freqHz: 200,       // square wave frequency (Hz)
      E: 4.0,            // square wave amplitude (0 <-> +E V)
      R: 1000,           // Ohms (100 .. 50000)
      C_uF: 0.1,         // uF (0, 0.005, 0.01, 0.05, 0.1, 0.5)
      L_H: 1.0,          // Henries
      seenRC: new Set(),
      seenDamping: new Set(),
      reportPassed: false
    };

    let guideEngine = null;

    /**
     * Exact analytical step response of RC / RLC circuit driven by periodic 0 <-> E square wave.
     */
    function evalUc(tSec) {
      if (!state.power) return 0;
      const T = 1 / state.freqHz;
      const halfT = T / 2;
      const tm = ((tSec % T) + T) % T;
      const isCharge = tm < halfT;
      const t = isCharge ? tm : (tm - halfT);
      const E = state.E;

      if (state.mode === 'square') {
        return isCharge ? E : 0;
      }

      if (state.mode === 'rc') {
        if (state.C_uF <= 0) return isCharge ? E : 0;
        const tau = Math.max(1e-7, state.R * state.C_uF * 1e-6);
        const factor = Math.exp(-t / tau);
        return isCharge ? E * (1 - factor) : E * factor;
      }

      // RLC series circuit step response for Uc(t)
      const R = Math.max(10, state.R);
      const L = Math.max(0.01, state.L_H);
      const C = Math.max(1e-9, state.C_uF * 1e-6);
      const Rcrit = 2 * Math.sqrt(L / C);
      const alpha = R / (2 * L);
      const w0 = 1 / Math.sqrt(L * C);

      let normDischarge = 0; // 1 at t=0 -> 0 at t=inf
      if (Math.abs(R - Rcrit) / Rcrit < 0.015) {
        // Critical damping: (1 + αt) e^(-αt)
        normDischarge = (1 + alpha * t) * Math.exp(-alpha * t);
      } else if (R < Rcrit) {
        // Underdamped oscillation!
        const wd = Math.sqrt(Math.max(1e-6, w0 * w0 - alpha * alpha));
        const phi = Math.atan2(wd, alpha);
        normDischarge = (w0 / wd) * Math.exp(-alpha * t) * Math.sin(wd * t + phi);
      } else {
        // Overdamped bi-exponential
        const s = Math.sqrt(alpha * alpha - w0 * w0);
        const p1 = -alpha + s;
        const p2 = -alpha - s;
        normDischarge = (p2 * Math.exp(p1 * t) - p1 * Math.exp(p2 * t)) / (p2 - p1);
      }
      return isCharge ? E * (1 - normDischarge) : E * normDischarge;
    }

    function getDampingType() {
      if (state.mode !== 'rlc') return 'RC 充放电';
      const Rcrit = 2 * Math.sqrt(state.L_H / Math.max(1e-9, state.C_uF * 1e-6));
      if (Math.abs(state.R - Rcrit) / Rcrit < 0.03) return '临界阻尼 (R ≈ R临)';
      return state.R < Rcrit ? '欠阻尼振荡 (R < R临)' : '过阻尼缓慢衰减 (R > R临)';
    }

    const oscAdapter = {
      getChannelSpec(chKey) {
        if (!state.power) return { active: false, freq: 0, vpp: 0 };
        if (chKey === 'ch1') return { active: true, freq: state.freqHz, vpp: state.E, phaseLeadRad: 0 };
        if (chKey === 'ch2') return { active: true, freq: state.freqHz, vpp: state.E, phaseLeadRad: 0 };
        return { active: false, freq: 0, vpp: 0 };
      },
      sampleChannel(chKey, tSec, coupling) {
        if (!state.power) return 0;
        let v = 0;
        if (chKey === 'ch1') v = evalUc(tSec);
        else if (chKey === 'ch2') {
          const T = 1 / state.freqHz;
          const tm = ((tSec % T) + T) % T;
          v = tm < T / 2 ? state.E : 0;
        }
        // AC coupling removes DC mean (E/2) — visually shows why Slide 23 says DC must be pressed!
        if (coupling === 'AC') v -= state.E / 2;
        return v;
      }
    };

    function mount() {
      osc.state.power = true;
      osc.warmup = 1;
      osc.state.horiz.xyMode = false;
      osc.state.ch1.enabled = true;
      osc.state.ch2.enabled = false;
      osc.state.ch1.coupling = 'DC'; // Slide 23: 用方波时 DC 挡要按下
      osc.state.ch1.gnd = false;
      osc.state.trigger.source = 'CH1';
      osc.knobs.ch1Volts.setValue(4, false); // 1V/div
      osc.knobs.ch1Pos.setValue(-2, false);  // place 0V at -2 div so 0..4V sits neatly -2..+2 div!
      osc.knobs.timeDiv.setValue(8, false);  // 1ms/div
      osc.knobs.trigLevel.setValue(1.5, false);
      osc.knobs.inten.setValue(0.60, false);
      osc.knobs.focus.setValue(0.50, false);
      osc._syncUI();

      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 方波信号源 + 电路模式选择 -->
          <div class="hw-box" id="rlct-gen-box">
            <div class="hw-box-head">
              <span class="hw-box-title">方波信号发生器 &amp; 暂态回路切换</span>
              <span class="hw-box-model">CH1 测电容电压 U<sub>C</sub>(t)</span>
            </div>

            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
              <button class="btn btn-sm" id="rlct-mode-sq">1. 纯方波自检</button>
              <button class="btn btn-sm btn-primary" id="rlct-mode-rc">2. RC 串联暂态</button>
              <button class="btn btn-sm" id="rlct-mode-rlc">3. RLC 串联暂态</button>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;margin-bottom:8px;">
              <div>
                <div style="font-size:11px;font-weight:700;margin-bottom:4px;">方波频率 f：<span id="rlct-f-val" style="font-family:var(--font-mono);color:#0f5c4e;">200 Hz</span></div>
                <input type="range" class="lab-slider" id="rlct-f-slider" min="50" max="1000" step="10" value="200" />
              </div>
              <div>
                <div style="font-size:11px;font-weight:700;margin-bottom:4px;">方波幅度 E：<span id="rlct-e-val" style="font-family:var(--font-mono);color:#0f5c4e;">4.0 V</span></div>
                <input type="range" class="lab-slider" id="rlct-e-slider" min="1" max="6" step="0.5" value="4" />
              </div>
            </div>

            <div id="rlct-theory-bar" style="font-family:var(--font-mono);font-size:11px;background:#1a2430;color:#9df7df;padding:7px 10px;border-radius:6px;">
              RC 时间常数 τ = RC = 0.100 ms · 半衰期 T<sub>1/2</sub> = 0.069 ms
            </div>
          </div>

          <!-- R / L / C 十进元件箱 -->
          <div class="hw-box" id="rlct-elem-box" style="background:linear-gradient(180deg, #98b3a0, #7c9886);border-color:#3a4f42;">
            <div class="hw-box-head">
              <span class="hw-box-title">十进电阻箱 R / 电感箱 L / 电容箱 C</span>
              <span class="rc-live-val" id="rlct-damp-badge">RC 充放电</span>
            </div>

            <!-- R slider + presets -->
            <div style="margin-bottom:9px;">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:800;margin-bottom:4px;">
                <span>电阻箱 R</span>
                <span id="rlct-r-val" style="font-family:var(--font-mono);">1000 Ω</span>
              </div>
              <input type="range" class="lab-slider" id="rlct-r-slider" min="100" max="45000" step="100" value="1000" />
              <div class="rc-presets-row">
                ${[1000, 2000, 5000, 20000, 40000].map((r) => `<button class="rc-preset-btn" data-rlct-r="${r}">${r === 20000 ? '20000Ω (R临)' : r + 'Ω'}</button>`).join('')}
              </div>
            </div>

            <!-- C presets -->
            <div style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:800;margin-bottom:4px;">
                <span>电容箱 C（课件要求档位）</span>
                <span id="rlct-c-val" style="font-family:var(--font-mono);">0.100 μF</span>
              </div>
              <div class="rc-presets-row">
                ${[0, 0.005, 0.01, 0.05, 0.1, 0.5].map((c) => `<button class="rc-preset-btn" data-rlct-c="${c}">${c}μF</button>`).join('')}
              </div>
            </div>

            <!-- L preset -->
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;font-weight:800;">
              <span>电感箱 L（RLC 回路生效）：<span id="rlct-l-val" style="font-family:var(--font-mono);">1.0 H</span></span>
              <div style="display:flex;gap:4px;">
                ${[0.1, 0.5, 1.0].map((l) => `<button class="rc-preset-btn" data-rlct-l="${l}">${l}H</button>`).join('')}
              </div>
            </div>
          </div>
        </div>
      `;

      // Report Table (Slides 21-22)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>一、RC 时间常数测定（R=1000Ω, C=0.1μF）</span>
            <button class="btn btn-sm" id="rlct-calc-rc">自动验算</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>半衰期 T<sub>1/2</sub>/ms</th><th>τ<sub>实验</sub>/ms</th><th>τ<sub>理论</sub>/ms</th><th>相对误差%</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="rlct-t12" placeholder="0.069" /></td>
                  <td><input class="suda-input" id="rlct-tau-exp" placeholder="T1/2/ln2" /></td>
                  <td><input class="suda-input" id="rlct-tau-th" placeholder="0.100" /></td>
                  <td><input class="suda-input" id="rlct-tau-err" placeholder="%" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>二、RLC 阻尼与周期测定（L=1H, C=0.01μF）</span>
            <button class="btn btn-sm" id="rlct-calc-rlc">自动验算</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>R<sub>临</sub>(实测)/Ω</th><th>R<sub>临</sub>(理论)/Ω</th><th>T<sub>实</sub>/ms (R=1kΩ)</th><th>T<sub>0</sub>(理论)/ms</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="rlct-rcrit-exp" placeholder="20000" /></td>
                  <td><input class="suda-input" id="rlct-rcrit-th" placeholder="20000" /></td>
                  <td><input class="suda-input" id="rlct-t-exp" placeholder="0.629" /></td>
                  <td><input class="suda-input" id="rlct-t-th" placeholder="0.629" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="formula-note">
            <strong>τ = T<sub>1/2</sub> / ln2 = RC</strong>；<strong>R<sub>临</sub> = 2√(L/C)</strong>；<strong>T<sub>0</sub> = 2π√(LC) / √(1 - R²C/4L)</strong>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="rlct-check-btn" style="flex:1;">核对实验数据</button>
          <button class="btn" id="rlct-export-btn">导出记录</button>
        </div>
        <div class="report-feedback" id="rlct-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《RLC 串联电路暂态过程》原理与注意事项（课件 P9–P23）</h4>
        <ul>
          <li><strong>RC 串联充放电</strong>：<strong>U<sub>C</sub> = E(1 - e<sup>-t/τ</sup>)</strong>（充）、<strong>U<sub>C</sub> = E·e<sup>-t/τ</sup></strong>（放），时间常数 <strong>τ = RC</strong>，半衰期 <strong>T<sub>1/2</sub> = τ·ln2</strong>。</li>
          <li><strong>RLC 三种阻尼状态</strong>（判据 <strong>R<sub>临</sub> = 2√(L/C)</strong>）：
            ① <strong>欠阻尼</strong> (R &lt; R<sub>临</sub>)：衰减振荡，周期 <strong>T<sub>0</sub> = 2π√(LC) / √(1 - R²C/4L)</strong>；
            ② <strong>临界阻尼</strong> (R = R<sub>临</sub>)：最快无振荡回归；
            ③ <strong>过阻尼</strong> (R &gt; R<sub>临</sub>)：缓慢单调衰减。</li>
          <li><strong>关键注意（课件 P23）</strong>：使用方波观测暂态过程时，示波器 <strong>DC 直流耦合挡必须按下</strong>，并保持共地一致！</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
      bind('rlct-mode-sq', () => { state.mode = 'square'; syncUI(); notifyChange(); });
      bind('rlct-mode-rc', () => { state.mode = 'rc'; syncUI(); notifyChange(); });
      bind('rlct-mode-rlc', () => {
        state.mode = 'rlc';
        state.C_uF = 0.01;
        state.L_H = 1.0;
        syncUI(); notifyChange();
      });

      const fSl = document.getElementById('rlct-f-slider');
      if (fSl) fSl.addEventListener('input', () => { state.freqHz = parseFloat(fSl.value); syncUI(); notifyChange(); });
      const eSl = document.getElementById('rlct-e-slider');
      if (eSl) eSl.addEventListener('input', () => { state.E = parseFloat(eSl.value); syncUI(); notifyChange(); });
      const rSl = document.getElementById('rlct-r-slider');
      if (rSl) rSl.addEventListener('input', () => {
        state.R = parseFloat(rSl.value);
        if (state.mode === 'rlc') state.seenDamping.add(getDampingType());
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-rlct-r]').forEach((b) => b.addEventListener('click', () => {
        state.R = parseFloat(b.getAttribute('data-rlct-r'));
        if (state.mode === 'rlc') state.seenDamping.add(getDampingType());
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));
      document.querySelectorAll('[data-rlct-c]').forEach((b) => b.addEventListener('click', () => {
        state.C_uF = parseFloat(b.getAttribute('data-rlct-c'));
        if (state.mode === 'rc') state.seenRC.add(state.C_uF);
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));
      document.querySelectorAll('[data-rlct-l]').forEach((b) => b.addEventListener('click', () => {
        state.L_H = parseFloat(b.getAttribute('data-rlct-l'));
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      bind('rlct-calc-rc', () => {
        const t12 = parseFloat(document.getElementById('rlct-t12')?.value);
        const tauTh = 1000 * 0.1e-6 * 1000; // 0.100 ms
        document.getElementById('rlct-tau-th').value = tauTh.toFixed(3);
        if (!isNaN(t12) && t12 > 0) {
          const tauE = t12 / Math.LN2;
          document.getElementById('rlct-tau-exp').value = tauE.toFixed(3);
          document.getElementById('rlct-tau-err').value = (Math.abs(tauE - tauTh) / tauTh * 100).toFixed(2);
        }
      });

      bind('rlct-calc-rlc', () => {
        const rcrit = 2 * Math.sqrt(1.0 / 0.01e-6); // 20000
        const t0 = (2 * Math.PI * Math.sqrt(1.0 * 0.01e-6)) / Math.sqrt(1 - (1000 * 1000 * 0.01e-6) / 4) * 1000; // 0.629 ms
        document.getElementById('rlct-rcrit-th').value = rcrit.toFixed(0);
        document.getElementById('rlct-t-th').value = t0.toFixed(3);
      });

      bind('rlct-check-btn', () => {
        const mark = (id, ok) => { const el = document.getElementById(id); if (el) { el.classList.remove('valid','invalid'); el.classList.add(ok ? 'valid' : 'invalid'); } };
        const t12 = parseFloat(document.getElementById('rlct-t12')?.value);
        const te = parseFloat(document.getElementById('rlct-tau-exp')?.value);
        const tt = parseFloat(document.getElementById('rlct-tau-th')?.value);
        const rcE = parseFloat(document.getElementById('rlct-rcrit-exp')?.value);
        const rcT = parseFloat(document.getElementById('rlct-rcrit-th')?.value);
        const perE = parseFloat(document.getElementById('rlct-t-exp')?.value);
        const perT = parseFloat(document.getElementById('rlct-t-th')?.value);

        const ok1 = !isNaN(t12) && Math.abs(t12 - 0.0693) / 0.0693 < 0.08;
        const ok2 = !isNaN(te) && Math.abs(te - 0.100) / 0.100 < 0.08;
        const ok3 = !isNaN(tt) && Math.abs(tt - 0.100) < 0.005;
        const ok4 = !isNaN(rcE) && Math.abs(rcE - 20000) / 20000 < 0.1;
        const ok5 = !isNaN(rcT) && Math.abs(rcT - 20000) < 200;
        const ok6 = !isNaN(perE) && Math.abs(perE - 0.629) / 0.629 < 0.08;
        const ok7 = !isNaN(perT) && Math.abs(perT - 0.629) / 0.629 < 0.04;

        mark('rlct-t12', ok1); mark('rlct-tau-exp', ok2); mark('rlct-tau-th', ok3);
        mark('rlct-rcrit-exp', ok4); mark('rlct-rcrit-th', ok5);
        mark('rlct-t-exp', ok6); mark('rlct-t-th', ok7);

        state.reportPassed = ok1 && ok2 && ok3 && ok4 && ok5 && ok6 && ok7;
        const fb = document.getElementById('rlct-feedback');
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 RC 时间常数 τ、RLC 临界阻尼电阻 R临 及欠阻尼振荡周期全部核对通过！</div>`
            : `<div class="fb-item warn">部分项有偏差（标红处）。提示：R=1kΩ, C=0.1μF 时 T<sub>1/2</sub>≈0.069ms, τ=0.100ms；L=1H, C=0.01μF 时 R<sub>临</sub>=20000Ω, R=1kΩ 周期 T<sub>0</sub>≈0.629ms。</div>`;
        }
        notifyChange();
      });

      bind('rlct-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · RLC 串联电路的暂态过程`,
          ``,
          `## 一、RC 充放电时间常数（R = 1000 Ω, C = 0.1 μF）`,
          `- 半衰期 $T_{1/2}$ = ${g('rlct-t12')} ms`,
          `- 实验值 $\\tau_{\\text{实验}} = T_{1/2}/\\ln 2$ = ${g('rlct-tau-exp')} ms，理论值 $\\tau_{\\text{理论}} = RC$ = ${g('rlct-tau-th')} ms`,
          ``,
          `## 二、RLC 串联暂态阻尼（L = 1 H, C = 0.01 μF, f = 200 Hz）`,
          `- 临界阻尼电阻：$R_{\\text{临实测}}$ = ${g('rlct-rcrit-exp')} Ω，$R_{\\text{临理论}} = 2\\sqrt{L/C}$ = ${g('rlct-rcrit-th')} Ω`,
          `- 欠阻尼周期（R = 1000 Ω）：$T_{\\text{实}}$ = ${g('rlct-t-exp')} ms，$T_0$ = ${g('rlct-t-th')} ms`
        ].join('\n'));
      });
    }

    function syncUI() {
      ['sq', 'rc', 'rlc'].forEach((k) => {
        const map = { sq: 'square', rc: 'rc', rlc: 'rlc' };
        document.getElementById(`rlct-mode-${k}`)?.classList.toggle('btn-primary', state.mode === map[k]);
      });
      const setT = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      setT('rlct-f-val', `${state.freqHz} Hz`);
      setT('rlct-e-val', `${state.E.toFixed(1)} V`);
      setT('rlct-r-val', `${state.R} Ω`);
      setT('rlct-c-val', `${state.C_uF} μF`);
      setT('rlct-l-val', `${state.L_H.toFixed(1)} H`);
      setT('rlct-damp-badge', getDampingType());

      const rSl = document.getElementById('rlct-r-slider');
      if (rSl) rSl.value = String(state.R);

      document.querySelectorAll('[data-rlct-r]').forEach((b) => b.classList.toggle('active', parseFloat(b.getAttribute('data-rlct-r')) === state.R));
      document.querySelectorAll('[data-rlct-c]').forEach((b) => b.classList.toggle('active', parseFloat(b.getAttribute('data-rlct-c')) === state.C_uF));
      document.querySelectorAll('[data-rlct-l]').forEach((b) => b.classList.toggle('active', parseFloat(b.getAttribute('data-rlct-l')) === state.L_H));

      const bar = document.getElementById('rlct-theory-bar');
      if (bar) {
        if (state.mode === 'rc') {
          const tau = state.R * state.C_uF * 1e-3; // ms
          bar.innerHTML = `RC 回路：τ = RC = ${tau.toFixed(3)} ms · 半衰期 T<sub>1/2</sub> = ${(tau * Math.LN2).toFixed(3)} ms`;
        } else if (state.mode === 'rlc') {
          const rc = 2 * Math.sqrt(state.L_H / Math.max(1e-9, state.C_uF * 1e-6));
          const undamp = state.R < rc;
          const t0 = undamp ? (2 * Math.PI * Math.sqrt(state.L_H * state.C_uF * 1e-6) / Math.sqrt(1 - (state.R * state.R * state.C_uF * 1e-6) / (4 * state.L_H)) * 1000) : 0;
          bar.innerHTML = `RLC 回路：R<sub>临</sub> = ${rc.toFixed(0)} Ω · 当前 ${getDampingType()}${undamp ? ` · T<sub>0</sub> = ${t0.toFixed(3)} ms` : ''}`;
        } else {
          bar.innerHTML = `方波输出：f = ${state.freqHz} Hz · T = ${(1000 / state.freqHz).toFixed(2)} ms · E = ${state.E.toFixed(1)} V`;
        }
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《RLC 串联电路暂态过程》操作进度';
      const steps = [
        {
          id: 'rt-1', title: '确认示波器 DC 直流耦合并观测 RC 充放电', slideRef: 'P17, P23',
          desc: '保持 CH1 在 DC 耦合（方波必按 DC！），选「2. RC 串联暂态」，R=1000Ω，依次切换 C=0、0.005、0.05、0.5μF 观察不同时间常数下的充放电曲线。',
          targets: ['#rlct-mode-rc', '#rlct-elem-box'],
          checks: () => [
            { text: 'CH1 保持 DC 直流耦合且处于 RC 暂态模式', met: osc.state.ch1.coupling === 'DC' && state.mode === 'rc' },
            { text: '观察至少 2 个不同电容值（当前 ' + state.seenRC.size + ' 个）', met: state.seenRC.size >= 2 }
          ]
        },
        {
          id: 'rt-2', title: '用 ΔT 光标测 RC 放电半衰期 T1/2', slideRef: 'P18',
          desc: '设 R=1000Ω、C=0.1μF，把 TIME/DIV 调至 50μs/div 或 100μs/div 展开下降沿，用 ΔT 光标测电压从 E 降到 E/2 的时间 T1/2 ≈ 0.069ms！',
          targets: ['#knob-time-div', '#btn-cursor-mode'],
          checks: () => {
            const cr = osc.getCursorReadings();
            return [
              { text: '设 R=1000Ω, C=0.1μF 并开启 ΔT 光标量出 T1/2 (≈ 69μs)', met: state.mode === 'rc' && state.R === 1000 && Math.abs(state.C_uF - 0.1) < 0.005 && cr.mode === 'DT' && Math.abs(cr.dT * 1000 - 0.0693) / 0.0693 < 0.12 }
            ];
          }
        },
        {
          id: 'rt-3', title: '切换 RLC 串联电路观察三种阻尼状态', slideRef: 'P19',
          desc: '切至「3. RLC 串联暂态」(L=1H, C=0.01μF, f=200Hz)，依次调 R=2000Ω（欠阻尼振荡）、R=20000Ω（临界阻尼）、R=40000Ω（过阻尼）对比波形！',
          targets: ['#rlct-mode-rlc', '#rlct-r-slider'],
          checks: () => [
            { text: '已切至 RLC 串联模式并观察过至少 2 种阻尼状态（' + state.seenDamping.size + '/3）', met: state.seenDamping.size >= 2 }
          ]
        },
        {
          id: 'rt-4', title: '测量欠阻尼振荡周期 T实（R=1000Ω）', slideRef: 'P20',
          desc: '将电阻箱调至 R=1000Ω（L=1H, C=0.01μF），用 ΔT 光标量出相邻两个振荡波峰间距 T实 ≈ 0.629ms，与理论值 T0 比对！',
          targets: ['#knob-time-div', '#btn-cursor-mode'],
          checks: () => {
            const cr = osc.getCursorReadings();
            return [
              { text: 'R=1000Ω 时用 ΔT 光标测出欠阻尼周期 T ≈ 0.629ms', met: state.mode === 'rlc' && state.R === 1000 && cr.mode === 'DT' && Math.abs(cr.dT * 1000 - 0.629) / 0.629 < 0.1 }
            ];
          }
        },
        {
          id: 'rt-5', title: '填写并核对暂态过程实验报告', slideRef: 'P21-22',
          desc: '切至「实验报告数据表」，填入 T1/2、τ、R临 与欠阻尼周期 T实 并核对误差。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '暂态实验报告全部数据核对通过', met: state.reportPassed }]
        }
      ];

      guideEngine = new global.PluginGuideEngine(
        'RLC 串联电路暂态过程', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `RLC 暂态演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#osc-chassis', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          state.mode = 'rc'; state.R = 1000; osc.knobs.timeDiv.setValue(8, false); // 1ms
          for (const c of [0, 0.005, 0.05, 0.5]) {
            state.C_uF = c; state.seenRC.add(c);
            demo._setNarration(`RC 充放电观察：R=1000Ω，当前电容 C = ${c} μF（τ = ${(c).toFixed(3)} ms），看充电前沿逐渐变缓！`, 0.25 + [0,0.005,0.05,0.5].indexOf(c) * 0.22);
            syncUI(); notifyChange();
            await demo._sleep(1100, runId);
          }
        } else if (idx === 1) {
          state.mode = 'rc'; state.R = 1000; state.C_uF = 0.1; syncUI();
          osc.knobs.timeDiv.setValue(11, false); // 100μs/div
          osc.knobs.horizPos.setValue(-2, false);
          osc.state.cursors.mode = 'DT';
          osc.state.cursors.t1Div = -2;
          osc.state.cursors.t2Div = -2 + 0.693;
          osc._syncUI(); notifyChange();
          demo._setNarration('R=1000Ω, C=0.1μF，切 100μs/div 展开下降沿，ΔT 光标卡出半衰期 T1/2 ≈ 69.3μs → τ = T1/2 / ln2 = 0.100ms！', 0.92);
          await demo._sleep(1600, runId);
        } else if (idx === 2) {
          state.mode = 'rlc'; state.C_uF = 0.01; state.L_H = 1.0; state.freqHz = 200;
          osc.knobs.timeDiv.setValue(9, false); // 500μs/div
          osc.knobs.horizPos.setValue(-2.5, false);
          for (const [r, label] of [[2000, '欠阻尼振荡 (2000Ω < 20kΩ)'], [20000, '临界阻尼 (R临 = 20000Ω，最快无过冲！)'], [40000, '过阻尼 (40000Ω，缓慢单调变化)']]) {
            state.R = r; state.seenDamping.add(getDampingType());
            demo._setNarration(`L=1H, C=0.01μF：切换 R = ${r} Ω → 观察【${label}】`, 0.35 + (r === 20000 ? 0.3 : (r === 40000 ? 0.6 : 0)));
            syncUI(); notifyChange();
            await demo._sleep(1500, runId);
          }
        } else if (idx === 3) {
          state.mode = 'rlc'; state.R = 1000; state.C_uF = 0.01; state.L_H = 1.0; syncUI();
          osc.knobs.timeDiv.setValue(9, false); // 500μs/div
          osc.knobs.horizPos.setValue(-3, false);
          osc.state.cursors.mode = 'DT';
          osc.state.cursors.t1Div = -3 + 0.629;
          osc.state.cursors.t2Div = -3 + 1.887;
          osc._syncUI(); notifyChange();
          demo._setNarration('R=1000Ω 欠阻尼振荡：ΔT 光标对准相邻两波峰，读出周期 T实 ≈ 0.629ms（629μs）！', 0.92);
          await demo._sleep(1600, runId);
        } else if (idx === 4) {
          await demo._clickEl('#tab-btn-report', runId, null, 700);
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
        state.mode = 'rc'; state.freqHz = 200; state.E = 4.0; state.R = 1000; state.C_uF = 0.1; state.L_H = 1.0;
        state.seenRC.clear(); state.seenDamping.clear(); state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p2: { cls: 'ok', text: `回路：${state.mode.toUpperCase()} · R=${state.R}Ω C=${state.C_uF}μF` },
          p3: { cls: 'ok', text: `阻尼状态：${getDampingType()}` }
        };
      },
      getCaution() {
        if (osc.state.power && osc.state.ch1.coupling !== 'DC') {
          return { amber: true, text: '⚠ 课件注意事项：观测方波激励下的暂态充放电波形时，示波器 CH1 必须按下 DC 直流耦合！' };
        }
        return null;
      }
    };
  });
})(window);
