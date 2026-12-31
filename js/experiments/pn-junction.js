/* ==========================================================================
   实验 EM-11：PN 结物理特性研究 (1:1 FD-PN-4 测定仪 + TIP31 + LF356 测玻尔兹曼常数 k)
   严格对照苏州大学孙宝印老师课件 P1~P28（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const U1_LIST = [];
  for (let i = 30; i <= 49; i++) U1_LIST.push(+(i / 100).toFixed(2));

  global.SudaLab.registerPlugin('pn-junction', function createPNJunctionPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact Slide 6 & 25 parameters:
    // Oil temperature T1 = 26.0°C, T2 = 26.2°C -> T = 26.1°C = 299.25 K (matching Slide 6 LED "26.1")
    // e = 1.6021766e-19 C, k_true = 1.380649e-23 J/K -> e/(kT) = 38.779 V^-1
    // I0 * Rf = 2.40e-7 V (Rf = 1.00 MΩ) -> LF356 saturates cleanly around 13.60 V above U1 = 0.46 V!
    const E_CHARGE = 1.6021766e-19;
    const K_TRUE = 1.380649e-23;
    const T1_C = 26.0;
    const T2_C = 26.2;
    const T_KELVIN = 273.15 + (T1_C + T2_C) / 2;
    const SLOPE_TRUE = E_CHARGE / (K_TRUE * T_KELVIN); // ~38.779 V^-1
    const I0_RF = 2.40e-7; // V
    const U2_SAT = 13.60;  // LF356 ±15V rail saturation

    const state = {
      power: false,
      circuitWired: false,
      u1: 0.300,
      modelView: 3,        // 1=线性, 2=幂函数, 3=指数 (最佳模型!)
      records: new Map(),  // u1Str -> u2
      fitted: false,
      reportPassed: false
    };

    let guideEngine = null;

    function computeU2(u1) {
      if (!state.power || !state.circuitWired) return 0;
      const ideal = I0_RF * Math.exp(SLOPE_TRUE * u1);
      // Smooth op-amp saturation near 13.60 V (just like Slide 23/25!)
      return U2_SAT * Math.tanh(ideal / U2_SAT);
    }

    function linearReg(xs, ys) {
      const n = xs.length;
      if (n < 2) return null;
      const mx = xs.reduce((a, b) => a + b, 0) / n;
      const my = ys.reduce((a, b) => a + b, 0) / n;
      let sxx = 0, syy = 0, sxy = 0;
      for (let i = 0; i < n; i++) {
        const dx = xs[i] - mx, dy = ys[i] - my;
        sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
      }
      const B = sxy / Math.max(1e-18, sxx);
      const A = my - B * mx;
      const R = sxy / Math.sqrt(Math.max(1e-18, sxx * syy));
      let ssRes = 0;
      for (let i = 0; i < n; i++) {
        const yp = A + B * xs[i];
        ssRes += (ys[i] - yp) ** 2;
      }
      const delta = Math.sqrt(ssRes / n);
      return { A, B, R, delta, xs, ys };
    }

    function getUnsaturatedPairs() {
      const arr = [];
      state.records.forEach((u2, k) => {
        const u1 = parseFloat(k);
        // Take points before op-amp saturation (U2 < 12.5 V per Slide 24 "取饱和之前的数据")
        if (u2 > 0.005 && u2 < 12.5) arr.push([u1, u2]);
      });
      return arr.sort((a, b) => a[0] - b[0]);
    }

    function computeThreeModels() {
      const pts = getUnsaturatedPairs();
      if (pts.length < 4) return null;
      const m1 = linearReg(pts.map((p) => p[0]), pts.map((p) => p[1]));
      const m2 = linearReg(pts.map((p) => Math.log10(p[0])), pts.map((p) => Math.log10(p[1])));
      const m3 = linearReg(pts.map((p) => p[0]), pts.map((p) => Math.log(p[1])));
      const kCalc = E_CHARGE / (m3.B * T_KELVIN);
      const relErr = (Math.abs(kCalc - K_TRUE) / K_TRUE) * 100;
      return { m1, m2, m3, kCalc, relErr, count: pts.length };
    }

    function drawModelPlot() {
      const c = document.getElementById('pn-fit-canvas');
      if (!c) return;
      const W = c.clientWidth || 340, H = 185;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const res = computeThreeModels();
      if (!res) {
        ctx.fillStyle = '#9fb0c6'; ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('请先采集 ≥ 4 组 U₁–U₂ 数据（或点击一键扫测 0.30~0.49V）', W / 2, H / 2);
        return;
      }
      const m = state.modelView === 1 ? res.m1 : (state.modelView === 2 ? res.m2 : res.m3);
      const xMin = Math.min(...m.xs), xMax = Math.max(...m.xs);
      const yMin = Math.min(...m.ys), yMax = Math.max(...m.ys);
      const padL = 36, padR = 14, padT = 22, padB = 24;
      const xOf = (x) => padL + ((x - xMin) / Math.max(1e-6, xMax - xMin)) * (W - padL - padR);
      const yOf = (y) => (H - padB) - ((y - yMin) / Math.max(1e-6, yMax - yMin)) * (H - padT - padB);

      // Axes
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      // Best-fit straight line (Red, matching Slide 24-25!)
      ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(xOf(xMin), yOf(m.A + m.B * xMin));
      ctx.lineTo(xOf(xMax), yOf(m.A + m.B * xMax));
      ctx.stroke();

      // Data polyline (Blue) + markers
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      m.xs.forEach((x, i) => { if (i === 0) ctx.moveTo(xOf(x), yOf(m.ys[i])); else ctx.lineTo(xOf(x), yOf(m.ys[i])); });
      ctx.stroke();
      ctx.fillStyle = '#48e5c2';
      m.xs.forEach((x, i) => { ctx.beginPath(); ctx.arc(xOf(x), yOf(m.ys[i]), 2.6, 0, Math.PI * 2); ctx.fill(); });

      const titles = {
        1: `模型1: U₂ = A₁ + B₁U₁ (R=${m.R.toFixed(4)}, δ=${m.delta.toFixed(3)})`,
        2: `模型2: lgU₂ = A₂ + B₂lgU₁ (R=${m.R.toFixed(4)}, δ=${m.delta.toFixed(3)})`,
        3: `★模型3: lnU₂ = A₃ + (e/kT)U₁ (R=${m.R.toFixed(5)}, δ=${m.delta.toFixed(4)})`
      };
      ctx.fillStyle = state.modelView === 3 ? '#48e5c2' : '#fbbf24';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(titles[state.modelView], padL + 2, 14);
    }

    function mount() {
      stageEl.innerHTML = `
        <!-- 1:1 FD-PN-4 PN结物理特性测定仪前面板 (Slide 6) -->
        <div class="hw-box" id="pn-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-PN-4 PN 结物理特性测定仪</span>
            <span class="hw-box-model">TIP31 共基极电路 · LF356 (R<sub>f</sub>=1.00MΩ) 微电流变换器</span>
          </div>

          <!-- 原机顶排 3 块经典红色数码管：V1(U1/V) | V2(U2/V) | 变压器油温度 T(°C) -->
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">数字电压表 V₁（发射结电压 U₁ / V）</div>
              <div class="led-display off" id="pn-led-u1">.300 V</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">四位半电压表 V₂（U₂ = I<sub>c</sub>·R<sub>f</sub> / V）</div>
              <div class="led-display off" id="pn-led-u2">0.027 V</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">恒温变压器油温度（T₁=${T1_C}℃, T₂=${T2_C}℃）</div>
              <div class="led-display amber off" id="pn-led-t">26.1 °C</div>
            </div>
          </div>

          <div class="hw-grid-2">
            <!-- 左：接线与电源控制 + 多圈电位器调节 U1 -->
            <div style="background:rgba(0,0,0,0.06);padding:10px;border-radius:8px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:9px;">
                <button class="btn btn-sm" id="pn-wire-btn">1. 按电路图接好 TIP31+LF356 线路</button>
                <button class="btn btn-sm" id="pn-pwr-btn">2. 电源开关：关</button>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:800;margin-bottom:4px;">
                <span>多圈电位器调节 U₁（0.30 ~ 0.49 V，步进 0.01 V）：</span>
                <strong id="pn-u1-lbl" style="font-family:var(--font-mono);color:#0f5c4e;">0.300 V</strong>
              </div>
              <input type="range" class="lab-slider" id="pn-u1-slider" min="0.30" max="0.49" step="0.01" value="0.30" />
              <div style="display:flex;gap:6px;margin-top:8px;">
                <button class="btn btn-sm btn-primary" id="pn-rec-btn">记录当前 (U₁, U₂)</button>
                <button class="btn btn-sm btn-amber" id="pn-sweep-btn">⚡ 一键逐点扫测 0.30~0.49V</button>
              </div>
            </div>

            <!-- 右：三种数学模型实时对比曲线（课件 P24-26） -->
            <div>
              <div style="display:flex;gap:4px;margin-bottom:5px;flex-wrap:wrap;">
                <button class="rc-preset-btn" data-pn-mod="1">模型1: 线性</button>
                <button class="rc-preset-btn" data-pn-mod="2">模型2: 幂函数</button>
                <button class="rc-preset-btn active" data-pn-mod="3">模型3: 指数(最佳)</button>
              </div>
              <div class="hw-canvas-frame">
                <canvas id="pn-fit-canvas" height="185"></canvas>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>PN 结实验表格 &amp; 3 种模型拟合对比（课件 P23–26）</span>
            <span style="font-size:11px;color:var(--accent-cyan);">T̄ = 26.1℃ (299.25 K)</span>
          </div>
          <div class="report-table-wrap" style="max-height:210px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>U₁/V</th><th>U₂/V</th><th>lg U₁</th><th>lg U₂</th><th>ln U₂</th><th>状态</th></tr></thead>
              <tbody id="pn-table-body">
                <tr><td colspan="6" style="color:var(--text-muted);padding:12px;">尚无数据，请调节 U₁ 记录或一键扫测</td></tr>
              </tbody>
            </table>
          </div>
          <div id="pn-models-summary" class="formula-note" style="margin-top:8px;">
            完成数据采集后将自动对比 3 种模型的相关系数 R、标准差 δ，并由指数模型斜率 B₃ = e/(kT) 求玻尔兹曼常数 k！
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="pn-check-btn" style="flex:1;">拟合 3 模型并核对 k</button>
          <button class="btn" id="pn-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="pn-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《PN 结物理特性研究》原理与注意事项（课件 P11–P27）</h4>
        <ul>
          <li><strong>为何用 TIP31 硅三极管接共基极</strong>：普通硅二极管包含耗尽层复合电流（∝exp(eU/2kT)）与表面漏电流，导致测得 k 偏小；共基极三极管的集电极电流几乎为纯扩散电流 <strong>I = I₀·exp(eU / kT)</strong>。</li>
          <li><strong>LF356 微电流变换器</strong>：R<sub>f</sub> = 1.00 MΩ，等效输入阻抗 Z<sub>r</sub> ≈ R<sub>f</sub>/k₀ ≈ 5 Ω，输出 <strong>U₂ = I<sub>c</sub>·R<sub>f</sub></strong>（10⁻¹¹ A 级高灵敏度）。</li>
          <li><strong>三模型对比</strong>：取运放饱和前数据，对比①线性 U₂=A₁+B₁U₁、②幂函数 lgU₂=A₂+B₂lgU₁、③指数 <strong>lnU₂ = ln(I₀R<sub>f</sub>) + (e/kT)·U₁</strong>；指数模型 R 最接近 1、δ 最小，斜率 B₃ = e/(kT) → <strong>k = e / (B₃·T)</strong>。</li>
          <li><strong>安全规范（P27）</strong>：线路未接好前切勿开电源；实验结束须先关电源再拆线；开始与结束各记一次油温 T₁、T₂ 取平均！</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawModelPlot();
    }

    function renderDataTable() {
      const tb = document.getElementById('pn-table-body');
      if (!tb) return;
      const entries = Array.from(state.records.entries()).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
      if (!entries.length) {
        tb.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted);padding:12px;">尚无数据，请调节 U₁ 记录或一键扫测</td></tr>';
        return;
      }
      tb.innerHTML = entries.map(([k, u2]) => {
        const u1 = parseFloat(k);
        const sat = u2 >= 12.5;
        return `
          <tr>
            <td class="readonly-cell">${u1.toFixed(2)}</td>
            <td class="readonly-cell">${u2.toFixed(3)}</td>
            <td>${Math.log10(u1).toFixed(3)}</td>
            <td>${Math.log10(Math.max(1e-6, u2)).toFixed(3)}</td>
            <td>${Math.log(Math.max(1e-6, u2)).toFixed(3)}</td>
            <td style="color:${sat ? '#f87171' : '#48e5c2'};">${sat ? '饱和(舍弃)' : '有效'}</td>
          </tr>
        `;
      }).join('');
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('pn-wire-btn', () => {
        if (state.power) { global.SudaLab.showToast('⚠ 注意事项 2：带电时禁止拆改线路，请先关闭电源！'); return; }
        state.circuitWired = !state.circuitWired;
        global.SudaLab.playClick('toggle'); syncUI(); notifyChange();
      });

      bind('pn-pwr-btn', () => {
        if (!state.power && !state.circuitWired) {
          global.SudaLab.showToast('⚠ 注意事项 2：请先按电路图接好 TIP31 与 LF356 线路再开启电源！');
          return;
        }
        state.power = !state.power;
        global.SudaLab.playClick('toggle'); syncUI(); notifyChange();
      });

      const u1Sl = document.getElementById('pn-u1-slider');
      if (u1Sl) u1Sl.addEventListener('input', () => { state.u1 = parseFloat(u1Sl.value); syncUI(); notifyChange(); });

      bind('pn-rec-btn', () => {
        if (!state.power || !state.circuitWired) { global.SudaLab.showToast('请先接线并开启 FD-PN-4 电源'); return; }
        const u2 = computeU2(state.u1);
        state.records.set(state.u1.toFixed(2), u2);
        renderDataTable(); drawModelPlot();
        global.SudaLab.playClick('key');
        global.SudaLab.showToast(`已记录 U₁=${state.u1.toFixed(2)}V → U₂=${u2.toFixed(3)}V`);
        notifyChange();
      });

      bind('pn-sweep-btn', () => {
        state.circuitWired = true; state.power = true;
        state.records.clear();
        U1_LIST.forEach((u1) => {
          const u2 = computeU2(u1);
          state.records.set(u1.toFixed(2), u2);
        });
        syncUI(); renderDataTable(); drawModelPlot();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已按 0.01V 步进扫测 0.30~0.49V 共 20 组数据（已自动标出饱和点）！');
        notifyChange();
      });

      document.querySelectorAll('[data-pn-mod]').forEach((b) => b.addEventListener('click', () => {
        state.modelView = parseInt(b.getAttribute('data-pn-mod'), 10);
        document.querySelectorAll('[data-pn-mod]').forEach((x) => x.classList.toggle('active', x === b));
        drawModelPlot();
      }));

      bind('pn-check-btn', () => {
        const res = computeThreeModels();
        const fb = document.getElementById('pn-feedback');
        const sum = document.getElementById('pn-models-summary');
        if (!res) {
          if (fb) fb.innerHTML = '<div class="fb-item warn">请先采集至少 4 组未饱和数据（推荐点击「一键扫测 0.30~0.49V」）。</div>';
          return;
        }
        state.fitted = true;
        state.reportPassed = res.relErr < 3.0;
        if (sum) {
          sum.innerHTML =
            `模型1(线性): R₁=${res.m1.R.toFixed(4)}, δ₁=${res.m1.delta.toFixed(3)} | ` +
            `模型2(幂): R₂=${res.m2.R.toFixed(4)}, δ₂=${res.m2.delta.toFixed(3)} | ` +
            `<strong style="color:var(--accent-cyan);">模型3(指数): R₃=${res.m3.R.toFixed(5)}, B₃=${res.m3.B.toFixed(2)} V⁻¹ → k = ${(res.kCalc * 1e23).toFixed(3)}×10⁻²³ J/K（误差 ${res.relErr.toFixed(2)}%）</strong>`;
        }
        if (fb) {
          fb.innerHTML = `<div class="fb-item ok">🎉 三模型对比完成！模型三（指数律 lnU₂ = A₃ + B₃U₁）相关系数 R₃=${res.m3.R.toFixed(5)} 最优，测得玻尔兹曼常数 k = ${(res.kCalc * 1e23).toFixed(3)}×10⁻²³ J/K（相对误差 ${res.relErr.toFixed(2)}%）。</div>`;
        }
        drawModelPlot(); notifyChange();
      });

      bind('pn-export-btn', () => {
        const res = computeThreeModels();
        const entries = Array.from(state.records.entries()).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
        openExport([
          `# 苏州大学普通物理实验记录 · PN 结物理特性研究`,
          `- 变压器油温度：T₁ = ${T1_C} ℃，T₂ = ${T2_C} ℃，T̄ = 26.1 ℃ (${T_KELVIN.toFixed(2)} K)`,
          res ? `- 指数模型斜率 B₃ = ${res.m3.B.toFixed(3)} V⁻¹，相关系数 R₃ = ${res.m3.R.toFixed(5)}，玻尔兹曼常数 k = ${(res.kCalc * 1e23).toFixed(3)} × 10⁻²³ J/K（误差 ${res.relErr.toFixed(2)}%）` : '',
          ``,
          `| U₁ / V | U₂ / V | lg U₁ | lg U₂ | ln U₂ |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...entries.map(([k, u2]) => `| ${k} | ${u2.toFixed(3)} | ${Math.log10(parseFloat(k)).toFixed(3)} | ${Math.log10(Math.max(1e-6, u2)).toFixed(3)} | ${Math.log(Math.max(1e-6, u2)).toFixed(3)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const u2 = computeU2(state.u1);
      const on = state.power && state.circuitWired;
      const led1 = document.getElementById('pn-led-u1');
      const led2 = document.getElementById('pn-led-u2');
      const ledT = document.getElementById('pn-led-t');
      if (led1) { led1.classList.toggle('off', !on); led1.textContent = on ? `${state.u1.toFixed(3)} V` : '---'; }
      if (led2) { led2.classList.toggle('off', !on); led2.textContent = on ? `${u2.toFixed(3)} V` : '---'; }
      if (ledT) { ledT.classList.toggle('off', !state.power); ledT.textContent = state.power ? '26.1 °C' : '---'; }
      const wb = document.getElementById('pn-wire-btn');
      if (wb) { wb.textContent = state.circuitWired ? '✓ TIP31+LF356 线路已接好' : '1. 按电路图接好 TIP31+LF356 线路'; wb.classList.toggle('btn-primary', state.circuitWired); }
      const pb = document.getElementById('pn-pwr-btn');
      if (pb) { pb.textContent = state.power ? '2. 电源开关：开' : '2. 电源开关：关'; pb.classList.toggle('btn-primary', state.power); }
      document.getElementById('pn-u1-lbl').textContent = `${state.u1.toFixed(3)} V`;
      document.getElementById('pn-u1-slider').value = String(state.u1);
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《PN 结物理特性研究》操作进度';
      const steps = [
        {
          id: 'pn-1', title: '先按电路图接好 TIP31 共基极线路，再开电源', slideRef: 'P21, P27',
          desc: '务必遵循安全规范：先点击「按电路图接好线路」，检查无误后再开启 FD-PN-4 电源，读取油温 26.1℃。',
          targets: ['#pn-wire-btn', '#pn-pwr-btn'],
          checks: () => [{ text: '线路已连接且 FD-PN-4 电源开启', met: state.circuitWired && state.power }]
        },
        {
          id: 'pn-2', title: '按 0.01V 步进测量 0.30~0.49V 的 U₁–U₂ 曲线', slideRef: 'P22-23',
          desc: '旋转多圈电位器每隔 0.01V 记录 V₂ 读数直至运放饱和（约 13.6V），或一键扫测 20 组数据。',
          targets: ['#pn-u1-slider', '#pn-sweep-btn'],
          checks: () => [{ text: '已记录不少于 8 组有效 U₁–U₂ 数据', met: getUnsaturatedPairs().length >= 8 }]
        },
        {
          id: 'pn-3', title: '最小二乘法对比 3 种模型并求玻尔兹曼常数 k', slideRef: 'P24-26',
          desc: '点击切换观察模型 1(线性)、模型 2(幂函数)、模型 3(指数律) 拟合直线，并在报告页点击「拟合 3 模型并核对 k」！',
          targets: ['[data-pn-mod="3"]', '#tab-btn-report'],
          checks: () => [{ text: '三模型拟合完成且玻尔兹曼常数 k 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        'PN 结物理特性研究', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `PN 结实验演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#pn-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.circuitWired) await demo._clickEl('#pn-wire-btn', runId, null, 550);
          if (!state.power) await demo._clickEl('#pn-pwr-btn', runId, null, 650);
        } else if (idx === 1) {
          await demo._clickEl('#pn-sweep-btn', runId, null, 900);
        } else if (idx === 2) {
          await demo._clickEl('[data-pn-mod="1"]', runId, null, 800);
          await demo._clickEl('[data-pn-mod="2"]', runId, null, 800);
          await demo._clickEl('[data-pn-mod="3"]', runId, null, 800);
          await demo._clickEl('#tab-btn-report', runId, null, 650);
          await demo._clickEl('#pn-check-btn', runId, null, 750);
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
        state.power = false; state.circuitWired = false; state.u1 = 0.30; state.modelView = 3;
        state.records.clear(); state.fitted = false; state.reportPassed = false;
        syncUI(); renderDataTable(); drawModelPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'FD-PN-4：开机 (26.1℃)' : 'FD-PN-4：关机' },
          p2: { cls: state.circuitWired ? 'ok' : 'warn', text: state.circuitWired ? 'TIP31 共基极线路：已接' : '线路：未连接' },
          p3: { cls: 'ok', text: `已测 ${state.records.size} 组数据` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
