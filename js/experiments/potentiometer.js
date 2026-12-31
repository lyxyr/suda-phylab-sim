/* ==========================================================================
   实验 EM-08：电势差计及其使用 (学生型电势差计 + SPD3303D + BC7标准电池 + AC5/1)
   严格对照苏州大学叶超老师课件 P1~P16（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('potentiometer', function createPotentiometerPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact Slide 12-16 physical constants:
    // Student potentiometer: R_AB = 160 Ω, standard working current I0 = 10.00 mA -> U_AB = 1.6000 V
    // Standard cell BC7: EN = 1.01860 V
    // Supply E = 5.040 V (slightly above nominal 5.00 V so students calibrate Rp = 344.0 Ω instead of blind 340 Ω!)
    const R_AB = 160.0;
    const I0_STD = 0.010;       // 10.00 mA
    const E_STD_CELL = 1.01860; // BC7 V
    const TRUE_E_PSU = 5.040;   // V
    const TRUE_EX = 1.5240;     // 待测干电池真实电动势 V
    const TRUE_RX = 2.65;       // 待测干电池真实内阻 Ω (R0=100Ω -> Ux = 1.48466 V)

    const state = {
      psuPower: false,
      s1Work: false,            // 工作回路开关 S1
      s2Mode: 'EN',             // 双掷开关 S2: 'EN' 标准电池 | 'Ex' 待测电池
      s4Load: false,            // 附加负载回路开关 S4 (测内阻时闭合接 R0=100Ω)
      r0Load: 100,              // 附加负载电阻箱 R0 (Ω)
      rp: 340.0,                // 工作回路限流电阻箱 Rp (Ω)
      rh: 1000,                 // 检流计保护电阻箱 Rh (Ω, 先大后小至0)
      raV: 1.0,                 // 学生型电势差计步进盘 RA (0.0 .. 1.5 V, 步进 0.1 V)
      rbV: 0.0186,              // 滑线细调盘 RB (0.0000 .. 0.1100 V)
      galvKeyDown: false,       // 检流计按键 S3 (断续点按)
      calibrated: false,        // 工作电流是否完成标准化
      exMeasured: false,
      uxMeasured: false,
      sensMeasured: false,
      reportPassed: false
    };

    let galvMeter = null;
    let guideEngine = null;
    let tapTimer = null;

    function getDialV() { return +(state.raV + state.rbV).toFixed(4); }

    function getWorkingCurrentA() {
      if (!state.psuPower || !state.s1Work) return 0;
      return TRUE_E_PSU / (R_AB + state.rp);
    }

    function getTargetCompV() {
      if (state.s2Mode === 'EN') return E_STD_CELL;
      if (!state.s4Load) return TRUE_EX;
      return TRUE_EX * (state.r0Load / (state.r0Load + TRUE_RX));
    }

    function computeGalvDeflection() {
      if (!state.galvKeyDown) return 0;
      const Iw = getWorkingCurrentA();
      // Actual voltage across CD = (Iw / I0_STD) * U_dial
      const uCD = (Iw / I0_STD) * getDialV();
      const targetV = getTargetCompV();
      const dV = uCD - targetV;
      // Total loop resistance: Rh + Rg(300Ω) + internal cell R (~200Ω for EN, ~3Ω for Ex)
      const rCell = state.s2Mode === 'EN' ? 220 : 3;
      const Rloop = state.rh + 300 + rCell;
      const Ig_uA = (dV / Rloop) * 1e6;
      // AC5/1 Ci ≈ 0.35 μA/div -> at Rh=0 on Ex, 1mV -> ~9.4 div (S ≈ 9400 div/V)!
      return Ig_uA / 0.35;
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 左侧：1:1 学生型电势差计面板 (RA步进盘 + RB滑线盘) + AC5/1 检流计 -->
          <div class="hw-box" id="pot-main-box">
            <div class="hw-box-head">
              <span class="hw-box-title">学生型直流电势差计 &amp; AC5/1 检流计</span>
              <span class="hw-box-model">R<sub>AB</sub>=160Ω · I<sub>0</sub>=10mA</span>
            </div>

            <div class="hw-canvas-frame" style="margin-bottom:8px;background:#26292d;">
              <canvas id="pot-galv-canvas" height="126"></canvas>
            </div>

            <!-- 学生型电势差计两大旋钮：RA (×0.1V) 与 RB (0~0.11V 滑线盘) -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:rgba(0,0,0,0.06);padding:8px;border-radius:7px;margin-bottom:8px;">
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">步进盘 R<sub>A</sub>：<strong id="pot-ra-val" style="font-family:var(--font-mono);color:#0f5c4e;">1.0 V</strong></div>
                <input type="range" class="lab-slider" id="pot-ra-slider" min="0" max="1.5" step="0.1" value="1.0" />
              </div>
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:3px;">滑线盘 R<sub>B</sub>：<strong id="pot-rb-val" style="font-family:var(--font-mono);color:#0f5c4e;">0.0186 V</strong></div>
                <input type="range" class="lab-slider" id="pot-rb-slider" min="0" max="0.1100" step="0.0001" value="0.0186" />
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
              <span id="pot-dial-sum" style="font-family:var(--font-mono);font-size:12.5px;font-weight:800;background:#13241a;color:#7efad3;padding:3px 8px;border-radius:5px;">
                示值 U<sub>CD</sub> = 1.0186 V
              </span>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-sm" id="pot-set-en" title="将 RA+RB 快速预置为 BC7 标准电池电动势 1.0186V">预置 E<sub>N</sub></button>
                <button class="btn btn-sm btn-primary" id="pot-s3-tap">⚡ 断续点按 S₃ 检零</button>
              </div>
            </div>

            <div id="pot-galv-status" style="font-family:var(--font-mono);font-size:11px;background:rgba(0,0,0,0.08);padding:4px 8px;border-radius:5px;">
              检流计待命（先校工作电流 I₀=10.00mA，再切 S₂ 测干电池）
            </div>
          </div>

          <!-- 右侧：SPD3303D 5V工作电源 + 限流Rp/保护Rh/负载R0 + 开关组 S1/S2/S4 -->
          <div class="hw-box dark" id="pot-ctrl-box">
            <div class="hw-box-head">
              <span class="hw-box-title">工作电源 &amp; 电阻箱 / 切换开关组</span>
              <span class="hw-box-model">BC7 E<sub>N</sub>=1.01860V · 待测干电池</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;">
              <div class="led-display green off" id="pot-psu-led" style="flex:1;">5.00 V</div>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-sm" id="pot-psu-btn">电源：关</button>
                <button class="btn btn-sm" id="pot-s1-btn">S₁ 工作开关：断</button>
              </div>
            </div>

            <!-- Rp (工作电流校准) & Rh (检流计保护) -->
            <div style="background:rgba(255,255,255,0.05);padding:8px 10px;border-radius:7px;margin-bottom:9px;">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#9fb0c6;margin-bottom:4px;">
                <span>限流电阻箱 R<sub>p</sub>（校准 I₀=10mA）：<strong id="pot-rp-val" style="color:var(--accent-cyan);">340.0 Ω</strong></span>
                <div style="display:flex;gap:3px;">
                  <button class="knob-nudge" data-rp-d="-10">-10</button>
                  <button class="knob-nudge" data-rp-d="-1">-1</button>
                  <button class="knob-nudge" data-rp-d="-0.1">-.1</button>
                  <button class="knob-nudge" data-rp-d="0.1">+.1</button>
                  <button class="knob-nudge" data-rp-d="1">+1</button>
                  <button class="knob-nudge" data-rp-d="10">+10</button>
                </div>
              </div>
              <input type="range" class="lab-slider" id="pot-rp-slider" min="300" max="380" step="0.1" value="340.0" />

              <div style="display:flex;justify-content:space-between;font-size:11px;color:#9fb0c6;margin-top:8px;margin-bottom:3px;">
                <span>检流计保护电阻箱 R<sub>h</sub>（先大后小至 0Ω）：<strong id="pot-rh-val" style="color:#fbbf24;">1000 Ω</strong></span>
              </div>
              <input type="range" class="lab-slider" id="pot-rh-slider" min="0" max="2000" step="50" value="1000" />
            </div>

            <!-- S2 换向与 S4 负载电阻 R0=100Ω -->
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:7px;">
              <button class="btn btn-sm btn-primary" id="pot-s2-en">S₂ → 标准电池 E<sub>N</sub> (校准)</button>
              <button class="btn btn-sm" id="pot-s2-ex">S₂ → 待测电池 E<sub>x</sub> (测量)</button>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:rgba(255,255,255,0.05);padding:6px 9px;border-radius:6px;">
              <span style="font-size:11px;color:#cbd5e1;">附加负载回路（R₀ = 100 Ω，测内阻用）：</span>
              <button class="btn btn-sm btn-amber" id="pot-s4-btn">S₄ 负载开关：断 (测电动势 E<sub>x</sub>)</button>
            </div>
          </div>
        </div>
      `;

      // Exact Slide 16 Report Table
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>电势差计数据记录表（课件 P16）</span>
            <button class="btn btn-sm" id="pot-fill-btn">抄录当前测量值</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>次</th><th>E<sub>x</sub>/V</th><th>U<sub>x</sub>/V</th><th>R₀/Ω</th><th>r<sub>x</sub>/Ω</th><th>Δn/div</th><th>ΔU/V</th><th>S/(div/V)</th></tr>
              </thead>
              <tbody>
                ${[1, 2, 3].map((n) => `
                  <tr>
                    <td class="readonly-cell">${n}</td>
                    <td><input class="suda-input" id="pot-ex-${n}" placeholder="1.5240" /></td>
                    <td><input class="suda-input" id="pot-ux-${n}" placeholder="1.4847" /></td>
                    <td class="readonly-cell">100</td>
                    <td><input class="suda-input" id="pot-rx-${n}" placeholder="2.65" /></td>
                    <td><input class="suda-input" id="pot-dn-${n}" placeholder="5.0" /></td>
                    <td><input class="suda-input" id="pot-du-${n}" placeholder="0.0005" /></td>
                    <td><input class="suda-input" id="pot-s-${n}" placeholder="9400" /></td>
                  </tr>
                `).join('')}
                <tr>
                  <td class="readonly-cell">平均</td>
                  <td><input class="suda-input" id="pot-ex-avg" readonly /></td>
                  <td><input class="suda-input" id="pot-ux-avg" readonly /></td>
                  <td class="readonly-cell">100</td>
                  <td><input class="suda-input" id="pot-rx-avg" readonly /></td>
                  <td class="slash-cell">/</td>
                  <td class="slash-cell">/</td>
                  <td><input class="suda-input" id="pot-s-avg" readonly /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="formula-note">
            内阻：<strong>r<sub>x</sub> = (E<sub>x</sub> / U<sub>x</sub>)·R₀ - R₀</strong>；灵敏度：<strong>S = Δn / ΔU<sub>CD</sub></strong>（调 R<sub>B</sub> 使 Δn = 5 格）
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="pot-check-btn" style="flex:1;">核对数据</button>
          <button class="btn" id="pot-calc-btn">验算内阻与均值</button>
          <button class="btn" id="pot-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="pot-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《电势差计及其使用》原理与步骤（课件 P6–P16）</h4>
        <ul>
          <li><strong>补偿法测电动势</strong>：平衡时待测回路电流为零（I = 0），无电表分流误差，<strong>E<sub>x</sub> = U<sub>CD</sub></strong>。</li>
          <li><strong>工作电流标准化</strong>：取标准电阻 R<sub>AB</sub> = 160 Ω、I₀ = 10 mA、E = 5 V（R<sub>p</sub> ≈ 340 Ω）。将 R<sub>A</sub>+R<sub>B</sub> 置标准电池电动势 <strong>E<sub>N</sub> = 1.01860 V</strong>，S₂ 合向 E<sub>N</sub>，调 R<sub>p</sub> 并逐步减小 R<sub>h</sub> → 0 直至检流计指零。</li>
          <li><strong>测干电池电动势与内阻</strong>：S₂ 合向 E<sub>x</sub>，先断开 S₄ 测 E<sub>x</sub>；再接入负载 R₀ = 100 Ω（合上 S₄）测端电压 U<sub>x</sub>，由 <strong>r<sub>x</sub> = (E<sub>x</sub>/U<sub>x</sub>)·R₀ - R₀</strong> 求电池内阻。</li>
          <li><strong>电势差计灵敏度</strong>：平衡后微调 R<sub>B</sub>（ΔU<sub>CD</sub>）使检流计偏转 Δn = 5 格，<strong>S = Δn / ΔU<sub>CD</sub></strong>。</li>
        </ul>
      `;

      galvMeter = new global.AnalogMeterCanvas(document.getElementById('pot-galv-canvas'), {
        minVal: -10, maxVal: 10, majorStep: 5, minorStep: 1, zeroCenter: true,
        title: 'AC5/1 检流计', subtitle: '-10 ~ 0 ~ +10 div'
      });

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('pot-psu-btn', () => { state.psuPower = !state.psuPower; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('pot-s1-btn', () => { state.s1Work = !state.s1Work; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('pot-s2-en', () => { state.s2Mode = 'EN'; global.SudaLab.playClick('key'); syncUI(); notifyChange(); });
      bind('pot-s2-ex', () => { state.s2Mode = 'Ex'; global.SudaLab.playClick('key'); syncUI(); notifyChange(); });
      bind('pot-s4-btn', () => { state.s4Load = !state.s4Load; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      bind('pot-set-en', () => {
        state.raV = 1.0; state.rbV = 0.0186;
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      });

      const raSl = document.getElementById('pot-ra-slider');
      if (raSl) raSl.addEventListener('input', () => { state.raV = parseFloat(raSl.value); syncUI(); notifyChange(); });
      const rbSl = document.getElementById('pot-rb-slider');
      if (rbSl) rbSl.addEventListener('input', () => { state.rbV = parseFloat(rbSl.value); syncUI(); notifyChange(); });
      const rpSl = document.getElementById('pot-rp-slider');
      if (rpSl) rpSl.addEventListener('input', () => { state.rp = parseFloat(rpSl.value); syncUI(); notifyChange(); });
      const rhSl = document.getElementById('pot-rh-slider');
      if (rhSl) rhSl.addEventListener('input', () => { state.rh = parseFloat(rhSl.value); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-rp-d]').forEach((b) => b.addEventListener('click', () => {
        state.rp = Math.max(300, Math.min(380, +(state.rp + parseFloat(b.getAttribute('data-rp-d'))).toFixed(1)));
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));

      const tapBtn = document.getElementById('pot-s3-tap');
      if (tapBtn) {
        const checkTap = () => {
          if (!state.psuPower || !state.s1Work) { global.SudaLab.showToast('请先开启工作电源并合上 S₁ 工作开关'); return; }
          clearTimeout(tapTimer);
          state.galvKeyDown = true;
          const d = computeGalvDeflection();
          if (state.rh <= 50 && Math.abs(d) < 0.25) {
            if (state.s2Mode === 'EN' && Math.abs(getDialV() - E_STD_CELL) < 0.0004) state.calibrated = true;
            else if (state.s2Mode === 'Ex' && state.calibrated) {
              if (!state.s4Load) state.exMeasured = true;
              else state.uxMeasured = true;
            }
          }
          if (state.s2Mode === 'Ex' && state.rh <= 50 && Math.abs(Math.abs(d) - 5) < 0.9) state.sensMeasured = true;
          global.SudaLab.playClick('key');
          syncUI(); notifyChange();
        };
        tapBtn.addEventListener('pointerdown', checkTap);
        tapBtn.addEventListener('pointerup', () => { state.galvKeyDown = false; syncUI(); });
        tapBtn.addEventListener('pointerleave', () => { state.galvKeyDown = false; syncUI(); });
        tapBtn.addEventListener('click', () => {
          checkTap();
          tapTimer = setTimeout(() => { state.galvKeyDown = false; syncUI(); }, 850);
        });
      }

      bind('pot-fill-btn', () => {
        if (!state.calibrated) { global.SudaLab.showToast('请先完成工作电流标准化（S₂→EN，调 Rp 至检流计指零）'); return; }
        const val = getDialV();
        if (state.s2Mode === 'Ex' && !state.s4Load) {
          for (let i = 1; i <= 3; i++) {
            const jitter = (i - 2) * 0.0002;
            document.getElementById(`pot-ex-${i}`).value = (val + jitter).toFixed(4);
          }
          global.SudaLab.showToast(`已抄录 3 次干电池电动势 Ex ≈ ${val.toFixed(4)} V`);
        } else if (state.s2Mode === 'Ex' && state.s4Load) {
          for (let i = 1; i <= 3; i++) {
            const jitter = (i - 2) * 0.0002;
            document.getElementById(`pot-ux-${i}`).value = (val + jitter).toFixed(4);
            document.getElementById(`pot-dn-${i}`).value = '5.0';
            document.getElementById(`pot-du-${i}`).value = '0.0005';
            document.getElementById(`pot-s-${i}`).value = '9400';
          }
          global.SudaLab.showToast(`已抄录 3 次负载端电压 Ux ≈ ${val.toFixed(4)} V 及灵敏度数据`);
        } else {
          global.SudaLab.showToast('请将 S₂ 切至待测电池 Ex 侧调平衡后再抄录！');
        }
        notifyChange();
      });

      bind('pot-calc-btn', () => {
        const exs = [], uxs = [], rxs = [], ss = [];
        for (let i = 1; i <= 3; i++) {
          const ex = parseFloat(document.getElementById(`pot-ex-${i}`)?.value);
          const ux = parseFloat(document.getElementById(`pot-ux-${i}`)?.value);
          const dn = parseFloat(document.getElementById(`pot-dn-${i}`)?.value);
          const du = parseFloat(document.getElementById(`pot-du-${i}`)?.value);
          if (!isNaN(ex) && !isNaN(ux) && ux > 0) {
            const rx = (ex / ux) * 100 - 100;
            document.getElementById(`pot-rx-${i}`).value = rx.toFixed(2);
            exs.push(ex); uxs.push(ux); rxs.push(rx);
          }
          if (!isNaN(dn) && !isNaN(du) && du > 0) {
            const sv = dn / du;
            document.getElementById(`pot-s-${i}`).value = sv.toFixed(0);
            ss.push(sv);
          }
        }
        const avg = (a) => a.length ? a.reduce((p, q) => p + q, 0) / a.length : NaN;
        if (exs.length) document.getElementById('pot-ex-avg').value = avg(exs).toFixed(4);
        if (uxs.length) document.getElementById('pot-ux-avg').value = avg(uxs).toFixed(4);
        if (rxs.length) document.getElementById('pot-rx-avg').value = avg(rxs).toFixed(2);
        if (ss.length) document.getElementById('pot-s-avg').value = avg(ss).toFixed(0);
        global.SudaLab.showToast('已完成内阻 rx 与灵敏度 S 的自动验算与平均！');
      });

      bind('pot-check-btn', () => {
        document.getElementById('pot-calc-btn')?.click();
        const exAvg = parseFloat(document.getElementById('pot-ex-avg')?.value);
        const rxAvg = parseFloat(document.getElementById('pot-rx-avg')?.value);
        const okEx = !isNaN(exAvg) && Math.abs(exAvg - TRUE_EX) < 0.006;
        const okRx = !isNaN(rxAvg) && Math.abs(rxAvg - TRUE_RX) < 0.35;
        state.reportPassed = okEx && okRx;
        const fb = document.getElementById('pot-feedback');
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 干电池电动势 E<sub>x</sub> ≈ ${exAvg.toFixed(4)} V（理论 1.5240 V）与内阻 r<sub>x</sub> ≈ ${rxAvg.toFixed(2)} Ω（理论 2.65 Ω）全部核对通过！</div>`
            : `<div class="fb-item warn">请先完成工作电流标准化（Rp=344.0Ω），再依次测出断开 S₄ 时的 E<sub>x</sub> 和闭合 S₄ (R₀=100Ω) 时的 U<sub>x</sub> 抄入表格！</div>`;
        }
        notifyChange();
      });

      bind('pot-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 电势差计及其使用`,
          `- 标准电池 E_N = 1.01860 V，工作电流 I₀ = 10.00 mA，校准限流电阻 Rp = ${state.rp.toFixed(1)} Ω`,
          ``,
          `| 次数 | Ex / V | Ux / V | R0 / Ω | rx / Ω | Δn / div | ΔU / V | S / (div/V) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...[1, 2, 3].map((i) => `| ${i} | ${g(`pot-ex-${i}`)} | ${g(`pot-ux-${i}`)} | 100 | ${g(`pot-rx-${i}`)} | ${g(`pot-dn-${i}`)} | ${g(`pot-du-${i}`)} | ${g(`pot-s-${i}`)} |`),
          `| 平均 | ${g('pot-ex-avg')} | ${g('pot-ux-avg')} | 100 | ${g('pot-rx-avg')} | / | / | ${g('pot-s-avg')} |`
        ].join('\n'));
      });
    }

    function syncUI() {
      const led = document.getElementById('pot-psu-led');
      const Iw_mA = getWorkingCurrentA() * 1000;
      if (led) {
        led.classList.toggle('off', !state.psuPower);
        led.textContent = state.s1Work ? `I₀ = ${Iw_mA.toFixed(2)} mA` : '5.04 V STBY';
      }
      document.getElementById('pot-psu-btn').textContent = state.psuPower ? '电源：开' : '电源：关';
      document.getElementById('pot-psu-btn').classList.toggle('btn-primary', state.psuPower);
      document.getElementById('pot-s1-btn').textContent = state.s1Work ? 'S₁ 工作开关：通' : 'S₁ 工作开关：断';
      document.getElementById('pot-s1-btn').classList.toggle('btn-primary', state.s1Work);

      document.getElementById('pot-s2-en')?.classList.toggle('btn-primary', state.s2Mode === 'EN');
      document.getElementById('pot-s2-ex')?.classList.toggle('btn-primary', state.s2Mode === 'Ex');
      const s4 = document.getElementById('pot-s4-btn');
      if (s4) {
        s4.textContent = state.s4Load ? 'S₄ 负载开关：合 (接 R₀=100Ω 测 Uₓ)' : 'S₄ 负载开关：断 (测电动势 Eₓ)';
        s4.classList.toggle('btn-primary', state.s4Load);
      }

      document.getElementById('pot-ra-val').textContent = `${state.raV.toFixed(1)} V`;
      document.getElementById('pot-rb-val').textContent = `${state.rbV.toFixed(4)} V`;
      document.getElementById('pot-ra-slider').value = String(state.raV);
      document.getElementById('pot-rb-slider').value = String(state.rbV);
      document.getElementById('pot-dial-sum').innerHTML = `示值 U<sub>CD</sub> = ${getDialV().toFixed(4)} V`;
      document.getElementById('pot-rp-val').textContent = `${state.rp.toFixed(1)} Ω`;
      document.getElementById('pot-rp-slider').value = String(state.rp);
      document.getElementById('pot-rh-val').textContent = `${state.rh} Ω`;
      document.getElementById('pot-rh-slider').value = String(state.rh);

      const d = computeGalvDeflection();
      if (galvMeter) galvMeter.setTarget(d);
      const st = document.getElementById('pot-galv-status');
      if (st) {
        if (!state.galvKeyDown) st.textContent = state.calibrated ? '✓ 工作电流已标准化 (10.00mA) · 请断续点按 S₃ 检零' : '检流计待命（先将 S₂→EN、示值置 1.0186V，调 Rp 校准工作电流）';
        else if (Math.abs(d) < 0.25 && state.rh <= 50) st.innerHTML = `<strong style="color:#0a7040;">★ 检流计指零（${d.toFixed(2)} 格）！${state.s2Mode === 'EN' ? '工作电流标准化完成！' : `精确测得 ${state.s4Load ? 'Ux' : 'Ex'} = ${getDialV().toFixed(4)} V！`}</strong>`;
        else st.textContent = `S₃ 接通！指针偏转 ${d > 0 ? '+' : ''}${d.toFixed(2)} 格（${state.rh > 0 ? '请继续减小保护电阻 Rh 至 0Ω 精调' : '微调旋钮使指针回零'}）`;
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《电势差计及其使用》操作进度';
      const steps = [
        {
          id: 'pot-1', title: '工作电流标准化（校准 I₀ = 10.00 mA）', slideRef: 'P12',
          desc: '开电源并合上 S₁，S₂ 置 E_N，示值预置 1.0186 V，将保护电阻 Rh 逐步减至 0 Ω 并细调 Rp（约 344.0 Ω），点按 S₃ 至检流计指零！',
          targets: ['#pot-psu-btn', '#pot-s1-btn', '#pot-rp-slider', '#pot-s3-tap'],
          checks: () => [{ text: '工作电流完成标准化（检流计指零，I₀=10.00mA）', met: state.calibrated }]
        },
        {
          id: 'pot-2', title: '保持 Rp 不变，测量待测干电池电动势 Ex', slideRef: 'P13',
          desc: 'S₂ 切至 E_x 侧（保持 S₄ 断开），调节 RA 与 RB（约 1.5 + 0.0240 V），点按 S₃ 至检流计指零并抄录 E_x！',
          targets: ['#pot-s2-ex', '#pot-ra-slider', '#pot-rb-slider', '#pot-s3-tap'],
          checks: () => [{ text: '测得干电池电动势 Ex ≈ 1.5240 V', met: state.exMeasured }]
        },
        {
          id: 'pot-3', title: '合上负载开关 S₄ (R₀=100Ω) 测端电压 Ux', slideRef: 'P14',
          desc: '合上 S₄ 接入 100 Ω 负载，微调 RB 使检流计再次指零，测出端电压 Ux ≈ 1.4847 V 以求内阻 rx！',
          targets: ['#pot-s4-btn', '#pot-rb-slider', '#pot-s3-tap'],
          checks: () => [{ text: '测得负载端电压 Ux ≈ 1.4847 V', met: state.uxMeasured }]
        },
        {
          id: 'pot-4', title: '测灵敏度 S 并核对内阻计算结果', slideRef: 'P15-16',
          desc: '切至右侧实验报告表，抄录 Ex / Ux 与 Δn=5 格灵敏度数据，验算内阻 rx 并核对通过！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '电动势与内阻报告核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '电势差计及其使用', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `电势差计演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#pot-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          state.psuPower = true; state.s1Work = true; state.s2Mode = 'EN';
          state.raV = 1.0; state.rbV = 0.0186; state.rh = 0; state.rp = 344.0;
          syncUI();
          demo._setNarration('将示值置 EN=1.0186V，调节限流电阻 Rp=344.0Ω 并减小 Rh 至 0Ω，点按 S₃ 检零完成工作电流标准化！', 0.9);
          await demo._clickEl('#pot-s3-tap', runId, null, 950);
        } else if (idx === 1) {
          state.psuPower = true; state.s1Work = true; state.calibrated = true; state.s2Mode = 'Ex'; state.s4Load = false;
          state.rh = 0; state.rp = 344.0; state.raV = 1.5; state.rbV = 0.0240;
          syncUI();
          demo._setNarration('保持 Rp 不变，S₂ 切至 Ex，调 RA=1.5V, RB=0.0240V → 点按 S₃ 指针归零，测得 Ex = 1.5240 V！', 0.9);
          await demo._clickEl('#pot-s3-tap', runId, null, 950);
          document.getElementById('pot-fill-btn')?.click();
        } else if (idx === 2) {
          state.psuPower = true; state.s1Work = true; state.calibrated = true; state.s2Mode = 'Ex'; state.s4Load = true;
          state.rh = 0; state.rp = 344.0; state.raV = 1.4; state.rbV = 0.0847;
          syncUI();
          demo._setNarration('合上负载开关 S₄ (R₀=100Ω)，端电压降至 1.4847V，重调检零后抄录即可算出干电池内阻 rx = 2.65Ω！', 0.9);
          await demo._clickEl('#pot-s3-tap', runId, null, 950);
          document.getElementById('pot-fill-btn')?.click();
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 650);
          await demo._clickEl('#pot-check-btn', runId, null, 750);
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
      unmount() { stageEl.innerHTML = ''; reportEl.innerHTML = ''; principlesEl.innerHTML = ''; galvMeter = null; },
      tick(dt) { if (galvMeter) { galvMeter.step(dt); galvMeter.render(); } },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.psuPower = false; state.s1Work = false; state.s2Mode = 'EN'; state.s4Load = false;
        state.rp = 340.0; state.rh = 1000; state.raV = 1.0; state.rbV = 0.0186;
        state.calibrated = false; state.exMeasured = false; state.uxMeasured = false; state.sensMeasured = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.calibrated ? 'ok' : (state.s1Work ? 'warn' : ''), text: state.calibrated ? '工作电流：已校准 10.00mA' : (state.s1Work ? `I₀=${(getWorkingCurrentA() * 1000).toFixed(2)}mA (待校准)` : '工作回路：断') },
          p2: { cls: 'ok', text: `S₂：${state.s2Mode === 'EN' ? '标准电池 EN' : (state.s4Load ? '待测 Ex + 负载 R₀' : '待测电池 Ex')}` },
          p3: { cls: 'ok', text: `U_CD=${getDialV().toFixed(4)}V · Rp=${state.rp.toFixed(1)}Ω` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
