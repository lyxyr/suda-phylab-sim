/* ==========================================================================
   实验 EM-13：电介质介电常数的测量 (DF2826数字电桥 + 苏大SDK介电常数测试仪 + DF3300频率计)
   严格对照苏州大学孙宝印老师课件 P1~P24（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const REG_D_MM = [1.000, 1.100, 1.200, 1.300, 1.400, 1.500, 1.600, 1.700, 1.800, 1.900];

  global.SudaLab.registerPlugin('dielectric', function createDielectricPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact Slide 15-22 physical constants:
    // Plate diameter d0 = 52.50 mm -> S0 = 2.16475e-3 m², ε0 = 8.854e-12 F/m
    // Solid sample: PTFE (聚四氟乙烯圆片) d = 50.00 mm (S = 1.9635e-3 m²), t = 2.000 mm, εr_solid = 2.10
    // Stray + edge capacitance C_stray = 14.25 pF
    // Liquid sample: Cyclohexane (环己烷), εr_liq = 2.023
    // SDK LC oscillator: L = 180 μH, C_stray_liq = 200.0 pF, C01 = 50.5 pF, C02 = 128.0 pF -> f01 ≈ 749.26 kHz (matches Slide 12 photo!)
    const EPS0 = 8.854e-12;
    const D0_PLATE_MM = 52.50;
    const S0_M2 = Math.PI * ((D0_PLATE_MM / 2000) ** 2);
    const D_SAMP_MM = 50.00;
    const S_SAMP_M2 = Math.PI * ((D_SAMP_MM / 2000) ** 2);
    const T_SAMP_MM = 2.000;
    const TRUE_ER_PTFE = 2.10;
    const C_STRAY_PF = 14.25;

    const L_SDK_H = 180e-6;
    const C_SDK_STRAY_PF = 200.0;
    const C01_PF = 50.5;
    const C02_PF = 128.0;
    const TRUE_ER_CYCLO = 2.023;

    const state = {
      lcrPower: false,
      lcrFreqKHz: 10,         // 0.1 / 1 / 10 kHz (Slide 9 requires 10 kHz!)
      gapMm: 5.000,           // 固体平板电极千分尺间距 D (1.000 ~ 6.000 mm)
      ptfeInserted: false,    // 是否放入聚四氟乙烯圆片
      sdkPower: false,
      liqImmersed: false,     // false = 空气, true = 浸入环己烷
      liqSwitch: 1,           // 液体电极切换开关 1 (C1) | 2 (C2)
      solidDone: false,
      regDone: false,
      liqDone: false,
      reportPassed: false
    };

    let guideEngine = null;

    function getLcrCap_pF() {
      if (!state.lcrPower) return 0;
      const D_m = state.gapMm / 1000;
      const C_air_full = (EPS0 * S0_M2 / D_m) * 1e12;
      if (!state.ptfeInserted) return C_air_full + C_STRAY_PF;
      const C0_samp = (EPS0 * S_SAMP_M2 / D_m) * 1e12;
      const t_m = T_SAMP_MM / 1000;
      const C_ser = (TRUE_ER_PTFE * EPS0 * S_SAMP_M2 / (t_m + TRUE_ER_PTFE * (D_m - t_m))) * 1e12;
      // Only sample footprint changes from C0_samp to C_ser
      return C_air_full - C0_samp + C_ser + C_STRAY_PF;
    }

    function getSdkFreq_kHz(immersed, sw) {
      const er = immersed ? TRUE_ER_CYCLO : 1.0;
      const cElec = sw === 1 ? C01_PF : C02_PF;
      const cTot_F = (C_SDK_STRAY_PF + er * cElec) * 1e-12;
      return (1 / (2 * Math.PI * Math.sqrt(L_SDK_H * cTot_F))) / 1000;
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-grid-2">
          <!-- 左：1:1 DF2826 LCR 数字电桥 + 固体平板测量电极 (Slide 8-9) -->
          <div class="hw-box" id="die-lcr-box">
            <div class="hw-box-head">
              <span class="hw-box-title">DF2826 LCR 数字电桥 &amp; 固体平板电极</span>
              <span class="hw-box-model">极板 d₀=52.50mm · 样品聚四氟乙烯 (PTFE)</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;">
              <div class="led-display green off" id="die-lcr-led" style="flex:1;">18.08 pF</div>
              <div style="display:flex;flex-direction:column;gap:4px;">
                <button class="btn btn-sm" id="die-lcr-pwr">电源：关</button>
                <div style="display:flex;gap:3px;">
                  <button class="rc-preset-btn" data-die-f="0.1">100Hz</button>
                  <button class="rc-preset-btn" data-die-f="1">1kHz</button>
                  <button class="rc-preset-btn active" data-die-f="10">10kHz</button>
                </div>
              </div>
            </div>

            <!-- 千分尺间距控制 D & 放入/取出 PTFE 圆片 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:800;margin-bottom:4px;">
                <span>电极千分尺间距 D（固测 5.000mm / 回归 1.0~1.9mm）：</span>
                <strong id="die-gap-val" style="font-family:var(--font-mono);color:#0f5c4e;">5.000 mm</strong>
              </div>
              <input type="range" class="lab-slider" id="die-gap-slider" min="1.0" max="6.0" step="0.1" value="5.0" />
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:7px;">
                <button class="btn btn-sm" id="die-gap-5">置 D = 5.000 mm</button>
                <button class="btn btn-sm btn-amber" id="die-ptfe-btn">放入聚四氟乙烯圆片 (t=2.000mm)</button>
              </div>
            </div>

            <div style="font-size:11px;color:#334155;">
              样品尺寸：直径 d = 50.00 mm (S = 1963.5 mm²)，厚度 t = 2.000 mm；保持电极不动避免 C<sub>分</sub> 漂移！
            </div>
          </div>

          <!-- 右：1:1 中国苏州大学 SDK 介电常数测试仪 + DF3300 十进频率计 + 液体电极 (Slide 10-12) -->
          <div class="hw-box dark" id="die-sdk-box">
            <div class="hw-box-head">
              <span class="hw-box-title">中国苏州大学 SDK 介电常数测试仪 &amp; DF3300 频率计</span>
              <span class="hw-box-model">LC 频率法测环己烷 ε<sub>r</sub></span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
              <div class="led-display green off" id="die-freq-led" style="flex:1;">749.26 kHz</div>
              <button class="btn btn-sm" id="die-sdk-pwr">SDK + 频率计：关</button>
            </div>

            <div style="background:rgba(255,255,255,0.05);padding:9px;border-radius:8px;margin-bottom:9px;">
              <div style="font-size:11px;color:#9fb0c6;margin-bottom:6px;">液体测量电极（玻璃杯内含一大一小两组极板 C₁ / C₂）：</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:7px;">
                <button class="btn btn-sm btn-primary" id="die-sw-1">切换开关：1 (小电容 C₁)</button>
                <button class="btn btn-sm" id="die-sw-2">切换开关：2 (大电容 C₂)</button>
              </div>
              <button class="btn btn-sm btn-amber" id="die-liq-btn" style="width:100%;">当前介质：空气（点击倒入环己烷浸没极板）</button>
            </div>

            <div style="font-size:11px;color:#93a7be;line-height:1.5;">
              频率法消分布电容公式：<strong>ε<sub>r</sub> = (1/f₂² - 1/f₁²) / (1/f₀₂² - 1/f₀₁²)</strong>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>一、电桥法测聚四氟乙烯 ε<sub>r</sub>（D=5.000mm · P20）</span>
            <button class="btn btn-sm" id="die-fill-solid">自动测算固体 ε<sub>r</sub></button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>C₀/pF</th><th>C₁(空气)/pF</th><th>C₂(放样)/pF</th><th>C<sub>串</sub>/pF</th><th>ε<sub>r</sub>(PTFE)</th></tr></thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="die-s-c0" placeholder="3.477" /></td>
                  <td><input class="suda-input" id="die-s-c1" placeholder="18.08" /></td>
                  <td><input class="suda-input" id="die-s-c2" placeholder="19.00" /></td>
                  <td><input class="suda-input" id="die-s-cs" placeholder="4.40" /></td>
                  <td><input class="suda-input" id="die-s-er" placeholder="2.10" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>二、线性回归测空气 ε₀ 与分布电容 C<sub>分</sub>（P21）</span>
            <button class="btn btn-sm" id="die-fill-reg">扫测 1.0~1.9mm 并回归</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
            <div class="formula-note" style="margin:0;">C<sub>分</sub>(pF)：<input class="suda-input" id="die-r-cf" style="width:62px;" /></div>
            <div class="formula-note" style="margin:0;">ε₀(10⁻¹²)：<input class="suda-input" id="die-r-e0" style="width:62px;" /></div>
            <div class="formula-note" style="margin:0;">相关 r：<input class="suda-input" id="die-r-corr" style="width:62px;" /></div>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>三、频率法测液体环己烷 ε<sub>r</sub>（P22）</span>
            <button class="btn btn-sm" id="die-fill-liq">采 f₀₁/f₀₂/f₁/f₂ 求 ε<sub>r</sub></button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>f₀₁/kHz</th><th>f₀₂/kHz</th><th>f₁/kHz</th><th>f₂/kHz</th><th>ε<sub>r</sub>(环己烷)</th></tr></thead>
              <tbody>
                <tr>
                  <td><input class="suda-input" id="die-l-f01" /></td>
                  <td><input class="suda-input" id="die-l-f02" /></td>
                  <td><input class="suda-input" id="die-l-f1" /></td>
                  <td><input class="suda-input" id="die-l-f2" /></td>
                  <td><input class="suda-input" id="die-l-er" placeholder="2.02" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="die-check-btn" style="flex:1;">核对全部 3 项结果</button>
          <button class="btn" id="die-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="die-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《电介质介电常数的测量》三大实验方法（课件 P4–P24）</h4>
        <ul>
          <li><strong>1. 电桥法测固体 PTFE</strong>：DF2826 选 <strong>10 kHz</strong>，调间距 D=5.000mm 测空气 C₁ 与放样 C₂，C<sub>串</sub> = C₂ - C₁ + C₀，<strong>ε<sub>r</sub> = C<sub>串</sub>·t / [ε₀S - C<sub>串</sub>(D - t)]</strong>。</li>
          <li><strong>2. 回归法测 ε₀ 与 C<sub>分</sub></strong>：调 D = 1.000 ~ 1.900 mm 测 C，令 x = 1/D、y = C 线性回归 y = a + bx，截距 <strong>C<sub>分</sub> = a</strong>，斜率 <strong>ε₀ = b / S₀</strong>（S₀ 由 d₀=52.50mm 求得）。</li>
          <li><strong>3. 频率法测液体环己烷</strong>：利用苏大 SDK 介电常数测试仪 + DF3300 频率计，分别在空气与环己烷中测双电容振荡频率 f₀₁/f₀₂ 与 f₁/f₂，得 <strong>ε<sub>r</sub> = (1/f₂² - 1/f₁²) / (1/f₀₂² - 1/f₀₁²)</strong>，彻底消去未知分布电容！</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('die-lcr-pwr', () => { state.lcrPower = !state.lcrPower; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      document.querySelectorAll('[data-die-f]').forEach((b) => b.addEventListener('click', () => {
        state.lcrFreqKHz = parseFloat(b.getAttribute('data-die-f'));
        global.SudaLab.playClick('detent'); syncUI(); notifyChange();
      }));

      const gSl = document.getElementById('die-gap-slider');
      if (gSl) gSl.addEventListener('input', () => {
        const v = parseFloat(gSl.value);
        if (state.ptfeInserted && v < T_SAMP_MM + 0.1) {
          global.SudaLab.showToast('⚠ 样品厚度 2.000mm，请先取出聚四氟乙烯圆片再缩小间距！');
          gSl.value = String(state.gapMm);
          return;
        }
        state.gapMm = v; syncUI(); notifyChange();
      });

      bind('die-gap-5', () => { state.gapMm = 5.0; global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });
      bind('die-ptfe-btn', () => {
        if (!state.ptfeInserted && state.gapMm < 2.2) { global.SudaLab.showToast('请先调大极板间距至 5.000mm 再放入样品'); return; }
        state.ptfeInserted = !state.ptfeInserted;
        global.SudaLab.playClick('toggle'); syncUI(); notifyChange();
      });

      bind('die-sdk-pwr', () => { state.sdkPower = !state.sdkPower; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('die-sw-1', () => { state.liqSwitch = 1; global.SudaLab.playClick('key'); syncUI(); notifyChange(); });
      bind('die-sw-2', () => { state.liqSwitch = 2; global.SudaLab.playClick('key'); syncUI(); notifyChange(); });
      bind('die-liq-btn', () => { state.liqImmersed = !state.liqImmersed; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      // Report automation helpers
      bind('die-fill-solid', () => {
        state.lcrPower = true; state.lcrFreqKHz = 10; state.gapMm = 5.0;
        state.ptfeInserted = false; const c1 = getLcrCap_pF();
        state.ptfeInserted = true;  const c2 = getLcrCap_pF();
        const c0 = (EPS0 * S_SAMP_M2 / 0.005) * 1e12;
        const cs = c2 - c1 + c0;
        const er = (cs * 1e-12 * 0.002) / (EPS0 * S_SAMP_M2 - cs * 1e-12 * 0.003);
        document.getElementById('die-s-c0').value = c0.toFixed(3);
        document.getElementById('die-s-c1').value = c1.toFixed(2);
        document.getElementById('die-s-c2').value = c2.toFixed(2);
        document.getElementById('die-s-cs').value = cs.toFixed(3);
        document.getElementById('die-s-er').value = er.toFixed(2);
        state.solidDone = true;
        syncUI(); global.SudaLab.playClick('success');
        global.SudaLab.showToast(`电桥法固体聚四氟乙烯测量完成：εr = ${er.toFixed(2)}！`);
        notifyChange();
      });

      bind('die-fill-reg', () => {
        state.lcrPower = true; state.lcrFreqKHz = 10; state.ptfeInserted = false;
        const xs = REG_D_MM.map((d) => 1 / (d / 1000)); // 1/D in m^-1
        const ys = REG_D_MM.map((d) => (EPS0 * S0_M2 / (d / 1000)) * 1e12 + C_STRAY_PF); // pF
        const n = xs.length;
        const mx = xs.reduce((a, b) => a + b, 0) / n;
        const my = ys.reduce((a, b) => a + b, 0) / n;
        let sxx = 0, syy = 0, sxy = 0;
        for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
        const b = sxy / sxx; // pF·m
        const a = my - b * mx; // pF
        const r = sxy / Math.sqrt(sxx * syy);
        const eps0Calc = (b * 1e-12) / S0_M2;
        document.getElementById('die-r-cf').value = a.toFixed(2);
        document.getElementById('die-r-e0').value = (eps0Calc * 1e12).toFixed(2);
        document.getElementById('die-r-corr').value = r.toFixed(5);
        state.regDone = true;
        syncUI(); global.SudaLab.playClick('success');
        global.SudaLab.showToast(`10 点回归完成：C分=${a.toFixed(2)} pF，ε₀=${(eps0Calc * 1e12).toFixed(2)}×10⁻¹² F/m！`);
        notifyChange();
      });

      bind('die-fill-liq', () => {
        state.sdkPower = true;
        const f01 = getSdkFreq_kHz(false, 1);
        const f02 = getSdkFreq_kHz(false, 2);
        const f1  = getSdkFreq_kHz(true, 1);
        const f2  = getSdkFreq_kHz(true, 2);
        const er = (1 / (f2 * f2) - 1 / (f1 * f1)) / (1 / (f02 * f02) - 1 / (f01 * f01));
        document.getElementById('die-l-f01').value = f01.toFixed(2);
        document.getElementById('die-l-f02').value = f02.toFixed(2);
        document.getElementById('die-l-f1').value = f1.toFixed(2);
        document.getElementById('die-l-f2').value = f2.toFixed(2);
        document.getElementById('die-l-er').value = er.toFixed(3);
        state.liqDone = true;
        syncUI(); global.SudaLab.playClick('success');
        global.SudaLab.showToast(`频率法测环己烷完成：εr = ${er.toFixed(3)}！`);
        notifyChange();
      });

      bind('die-check-btn', () => {
        const erS = parseFloat(document.getElementById('die-s-er')?.value);
        const e0  = parseFloat(document.getElementById('die-r-e0')?.value);
        const erL = parseFloat(document.getElementById('die-l-er')?.value);
        const ok = !isNaN(erS) && Math.abs(erS - TRUE_ER_PTFE) < 0.08
                && !isNaN(e0)  && Math.abs(e0 - 8.854) < 0.2
                && !isNaN(erL) && Math.abs(erL - TRUE_ER_CYCLO) < 0.08;
        state.reportPassed = ok;
        const fb = document.getElementById('die-feedback');
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 全部 3 项结果核对通过！聚四氟乙烯 ε<sub>r</sub>=${erS.toFixed(2)}，空气 ε₀=${e0.toFixed(2)}×10⁻¹² F/m，环己烷 ε<sub>r</sub>=${erL.toFixed(3)}！</div>`
            : `<div class="fb-item warn">请依次完成固体电桥法、空气回归法及液体频率法 3 项测量后再核对。</div>`;
        }
        notifyChange();
      });

      bind('die-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 电介质介电常数的测量`,
          `- 1. 电桥法测聚四氟乙烯 (PTFE)：C₀=${g('die-s-c0')}pF, C₁=${g('die-s-c1')}pF, C₂=${g('die-s-c2')}pF, C串=${g('die-s-cs')}pF → **εr = ${g('die-s-er')}**`,
          `- 2. 回归法测空气：C分=${g('die-r-cf')} pF，**ε₀ = ${g('die-r-e0')} × 10⁻¹² F/m**，相关系数 r = ${g('die-r-corr')}`,
          `- 3. 频率法测环己烷：f₀₁=${g('die-l-f01')}kHz, f₀₂=${g('die-l-f02')}kHz, f₁=${g('die-l-f1')}kHz, f₂=${g('die-l-f2')}kHz → **εr = ${g('die-l-er')}**`
        ].join('\n'));
      });
    }

    function syncUI() {
      const lcrLed = document.getElementById('die-lcr-led');
      if (lcrLed) {
        lcrLed.classList.toggle('off', !state.lcrPower);
        lcrLed.textContent = state.lcrPower ? `${getLcrCap_pF().toFixed(2)} pF` : '---';
      }
      const lp = document.getElementById('die-lcr-pwr');
      if (lp) { lp.textContent = state.lcrPower ? '电源：开' : '电源：关'; lp.classList.toggle('btn-primary', state.lcrPower); }
      document.querySelectorAll('[data-die-f]').forEach((b) => b.classList.toggle('active', parseFloat(b.getAttribute('data-die-f')) === state.lcrFreqKHz));
      document.getElementById('die-gap-val').textContent = `${state.gapMm.toFixed(3)} mm`;
      document.getElementById('die-gap-slider').value = String(state.gapMm);
      const pb = document.getElementById('die-ptfe-btn');
      if (pb) { pb.textContent = state.ptfeInserted ? '✓ 极板间已放入聚四氟乙烯圆片（点击取出）' : '放入聚四氟乙烯圆片 (t=2.000mm)'; pb.classList.toggle('btn-primary', state.ptfeInserted); }

      const fLed = document.getElementById('die-freq-led');
      if (fLed) {
        fLed.classList.toggle('off', !state.sdkPower);
        fLed.textContent = state.sdkPower ? `${getSdkFreq_kHz(state.liqImmersed, state.liqSwitch).toFixed(2)} kHz` : '---';
      }
      const sp = document.getElementById('die-sdk-pwr');
      if (sp) { sp.textContent = state.sdkPower ? 'SDK + 频率计：开' : 'SDK + 频率计：关'; sp.classList.toggle('btn-primary', state.sdkPower); }
      document.getElementById('die-sw-1')?.classList.toggle('btn-primary', state.liqSwitch === 1);
      document.getElementById('die-sw-2')?.classList.toggle('btn-primary', state.liqSwitch === 2);
      const lb = document.getElementById('die-liq-btn');
      if (lb) {
        lb.textContent = state.liqImmersed ? '当前介质：环己烷（点击倒出恢复空气）' : '当前介质：空气（点击倒入环己烷浸没极板）';
        lb.classList.toggle('btn-primary', state.liqImmersed);
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《电介质介电常数的测量》操作进度';
      const steps = [
        {
          id: 'di-1', title: 'DF2826 电桥 (10kHz) 测聚四氟乙烯固体 εr', slideRef: 'P16, P20',
          desc: '开启 DF2826 电桥并选 10kHz，将间距置 5.000mm，分别测空气 C₁ 与放入 PTFE 圆片后的 C₂，算得 εr ≈ 2.10。',
          targets: ['#die-lcr-pwr', '#die-ptfe-btn'],
          checks: () => [{ text: '固体聚四氟乙烯 εr 测量完成', met: state.solidDone }]
        },
        {
          id: 'di-2', title: '变间距线性回归测空气 ε₀ 与分布电容 C分', slideRef: 'P17, P21',
          desc: '取出样品，在 D = 1.000 ~ 1.900 mm 范围测电容并对 1/D 线性回归，求出 C分 与 ε₀。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '空气 ε₀ 与分布电容 C分 回归完成', met: state.regDone }]
        },
        {
          id: 'di-3', title: '苏大 SDK 仪 + DF3300 频率法测环己烷 εr', slideRef: 'P18-19, P22',
          desc: '开启 SDK 测试仪与 DF3300，先后测空气中 (f₀₁, f₀₂) 与环己烷中 (f₁, f₂)，计算液体 εr 并核对全部 3 项结果！',
          targets: ['#die-sdk-pwr', '#die-liq-btn', '#tab-btn-report'],
          checks: () => [{ text: '全部 3 项介电常数测量核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '电介质介电常数的测量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `介电常数演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#die-lcr-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.lcrPower) await demo._clickEl('#die-lcr-pwr', runId, null, 550);
          await demo._clickEl('#die-ptfe-btn', runId, null, 750);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#die-fill-solid', runId, null, 750);
        } else if (idx === 1) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#die-fill-reg', runId, null, 800);
        } else if (idx === 2) {
          if (!state.sdkPower) await demo._clickEl('#die-sdk-pwr', runId, null, 550);
          await demo._clickEl('#die-liq-btn', runId, null, 750);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#die-fill-liq', runId, null, 750);
          await demo._clickEl('#die-check-btn', runId, null, 750);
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
        state.lcrPower = false; state.lcrFreqKHz = 10; state.gapMm = 5.0; state.ptfeInserted = false;
        state.sdkPower = false; state.liqImmersed = false; state.liqSwitch = 1;
        state.solidDone = false; state.regDone = false; state.liqDone = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.lcrPower ? 'ok' : '', text: state.lcrPower ? `DF2826：${getLcrCap_pF().toFixed(2)}pF (${state.lcrFreqKHz}kHz)` : 'DF2826：关' },
          p2: { cls: state.sdkPower ? 'ok' : '', text: state.sdkPower ? `DF3300：${getSdkFreq_kHz(state.liqImmersed, state.liqSwitch).toFixed(2)}kHz` : 'SDK 频率计：关' },
          p3: { cls: 'ok', text: `D=${state.gapMm.toFixed(3)}mm · ${state.liqImmersed ? '环己烷' : '空气'}` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
