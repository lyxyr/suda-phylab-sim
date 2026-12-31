/* ==========================================================================
   实验 OP-06：普朗克常量的测定
   1:1 苏州大学物理实验教学示范中心（吴茂成老师课件 P1~P23）
   仪器：ZKY-GD-4 光电效应（普朗克常数）实验仪（成都世纪中科）+ 高压汞灯 + 5色滤光片
   ========================================================================== */
(function (global) {
  'use strict';

  const E_CHARGE = 1.602e-19;   // C (Slide 20 & 23)
  const H_TRUE = 6.626e-34;     // J·s (Slide 20 & 23)
  const WORK_FN_EV = 1.620;     // 光电管阴极逸出功 W (eV) -> 所有 5 条谱线 U0 ∈ [0.53, 1.78]V (< 1.998V!)

  // 课件 P23 表一精确 5 种滤光片波长与频率
  const FILTERS = [
    { wl: 365.0, nu: 8.214, label: '365.0 nm (紫外)', color: '#a855f7', relInt: 0.72 },
    { wl: 404.7, nu: 7.408, label: '404.7 nm (紫)',   color: '#818cf8', relInt: 0.85 },
    { wl: 435.8, nu: 6.879, label: '435.8 nm (蓝)',   color: '#38bdf8', relInt: 1.00 },
    { wl: 546.1, nu: 5.490, label: '546.1 nm (绿)',   color: '#4ade80', relInt: 1.05 },
    { wl: 577.0, nu: 5.196, label: '577.0 nm (黄)',   color: '#facc15', relInt: 0.88 }
  ];

  function trueStoppingVoltage(filterIdx) {
    const nuHz = FILTERS[filterIdx].nu * 1e14;
    return (H_TRUE * nuHz) / E_CHARGE - WORK_FN_EV; // V (positive magnitude U0)
  }

  global.SudaLab.registerPlugin('planck', function createPlanckPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      power: false,
      lampCoverClosed: true,   // 汞灯遮光盖 (更换滤色镜前必须盖上! Slide 19 注2)
      tubeCoverClosed: true,   // 光电管暗盒遮光盖 (调零前必须盖上!)
      zeroTrim: 18.4,          // 调零旋钮漂移 (-40..+40, 0 = 000.0)
      zeroConfirmed: false,    // 按「调零确认/系统清零」后电压跳至 -1.998V 进入测试态
      filterIdx: 0,            // 0..4 (365.0 .. 577.0 nm)
      uAK: -1.998,             // 光电管阳极-阴极电压 U_AK (-1.998 ~ +2.000 V)
      digitPos: 1,             // 方向键选中调节位: 0=1V, 1=0.1V, 2=0.01V, 3=0.001V
      swapCaution: false,
      animPhase: 0,
      trialIdx: 0,
      measuredAny: false,
      allFilled: false,
      reportPassed: false
    };

    let guideEngine = null;
    let linearPts = []; // [[nu, U0], ...]

    // Realistic microammeter current in units of 10^-13 A (matching Slide 18: 电流电流量程 10^-13 A档)
    function computePhotocurrent_1e13A() {
      if (!state.power) return 0;
      const zeroOff = state.zeroConfirmed ? 0 : state.zeroTrim;
      if (state.lampCoverClosed || state.tubeCoverClosed) {
        return zeroOff;
      }
      const f = FILTERS[state.filterIdx];
      const u0 = trueStoppingVoltage(state.filterIdx);
      const uEff = state.uAK + u0; // > 0 means above stopping voltage -> forward photocurrent!
      // Small reverse anode-photoelectric leakage when U_AK < -U0 (-0.8 ~ 0), smooth knee crossing 000.0 right at U_AK = -U0!
      let iVal;
      if (uEff <= 0) {
        iVal = -1.6 * (1 - Math.exp(uEff * 2.5)); // negative tail up to -1.6 ×10^-13 A
      } else {
        iVal = f.relInt * 145 * Math.pow(uEff / (uEff + 0.55), 1.35);
      }
      return iVal + zeroOff;
    }

    function drawOpticalBenchCanvas() {
      const c = document.getElementById('plk-bench-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 165;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0d1520';
      ctx.fillRect(0, 0, W, H);

      const railY = H - 24;
      // Optical rail (33 cm distance between mercury lamp and phototube)
      ctx.fillStyle = '#334155';
      ctx.fillRect(16, railY, W - 32, 8);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('光具座间距 ≈ 33 cm · 4 mm 光阑', W * 0.5, H - 5);

      const lampX = 52, filterX = W * 0.56, tubeX = W * 0.78, cy = 76;
      const f = FILTERS[state.filterIdx];

      // High-pressure Mercury Lamp housing
      ctx.fillStyle = '#1e293b'; ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.4;
      ctx.fillRect(lampX - 24, 34, 48, railY - 34);
      ctx.strokeRect(lampX - 24, 34, 48, railY - 34);
      ctx.fillStyle = state.power ? '#e0f2fe' : '#475569';
      ctx.beginPath(); ctx.arc(lampX + 24, cy, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cbd5e1'; ctx.fillText('高压汞灯', lampX, 26);

      // Lamp shutter cover
      if (state.lampCoverClosed) {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(lampX + 26, cy - 16, 6, 32);
        ctx.fillStyle = '#fca5a5'; ctx.fillText('盖上', lampX + 29, cy - 21);
      }

      // Filter holder + selected colored filter
      ctx.fillStyle = f.color;
      ctx.fillRect(filterX - 4, cy - 22, 8, 44);
      ctx.strokeStyle = '#e2e8f0'; ctx.strokeRect(filterX - 4, cy - 22, 8, 44);
      ctx.fillStyle = f.color; ctx.fillText(`${f.wl}nm`, filterX, 26);

      // Phototube dark box & vacuum glass bulb (Cathode K & Anode A)
      ctx.fillStyle = '#182230'; ctx.strokeStyle = '#64748b';
      ctx.fillRect(tubeX - 38, 30, 76, railY - 30);
      ctx.strokeRect(tubeX - 38, 30, 76, railY - 30);
      ctx.fillStyle = '#cbd5e1'; ctx.fillText('光电管暗盒 (GD)', tubeX, 22);

      // Tube shutter cover
      if (state.tubeCoverClosed) {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(tubeX - 42, cy - 16, 6, 32);
      }

      // Inside phototube: curved cathode K (right) & wire anode A (left)
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(tubeX + 4, cy, 24, -0.75, 0.75); ctx.stroke(); // Cathode K
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(tubeX - 16, cy, 4, 0, Math.PI * 2); ctx.fill(); // Anode A
      ctx.fillStyle = '#94a3b8'; ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText('A', tubeX - 16, cy + 16);
      ctx.fillText('K', tubeX + 24, cy + 16);

      // Light beams & animated photoelectrons!
      if (state.power && !state.lampCoverClosed) {
        // White-cyan mercury light before filter
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)'; ctx.lineWidth = 9;
        ctx.beginPath(); ctx.moveTo(lampX + 28, cy); ctx.lineTo(filterX - 4, cy); ctx.stroke();

        // Monochromatic filtered light after filter
        const endX = state.tubeCoverClosed ? tubeX - 42 : tubeX + 26;
        ctx.strokeStyle = f.color; ctx.globalAlpha = 0.7; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(filterX + 4, cy); ctx.lineTo(endX, cy); ctx.stroke();
        ctx.globalAlpha = 1;

        // Animated photoelectrons inside GD when tube cover is open!
        if (!state.tubeCoverClosed) {
          const u0 = trueStoppingVoltage(state.filterIdx);
          const canReach = state.uAK > -u0;
          const reachFrac = canReach ? 1.0 : Math.max(0.18, 0.85 * Math.exp((state.uAK + u0) * 1.4));
          for (let i = 0; i < 6; i++) {
            const prog = (state.animPhase * 0.9 + i / 6) % 1;
            const dFrac = canReach ? prog : Math.sin(prog * Math.PI) * reachFrac;
            const ex = (tubeX + 24) - dFrac * 38;
            const ey = cy + Math.sin(i * 2.1) * 13 * (1 - dFrac * 0.7);
            ctx.fillStyle = canReach ? '#38bdf8' : '#fb7185';
            ctx.beginPath(); ctx.arc(ex, ey, 2.3, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    function drawPlotCanvas() {
      const c = document.getElementById('plk-plot-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 148;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);
      const padL = 34, padR = 12, padT = 18, padB = 22;
      const xOf = (nu) => padL + ((nu - 4.5) / 4.2) * (W - padL - padR); // 4.5..8.7 ×10^14 Hz
      const yOf = (u) => (H - padB) - (u / 2.2) * (H - padT - padB);      // 0..2.2 V

      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB); ctx.stroke();

      // Theoretical Einstein line U0 = (h/e)ν - W/e (dashed)
      ctx.strokeStyle = 'rgba(72, 229, 194, 0.45)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.3;
      ctx.beginPath();
      const uA = (H_TRUE * 4.8e14) / E_CHARGE - WORK_FN_EV;
      const uB = (H_TRUE * 8.5e14) / E_CHARGE - WORK_FN_EV;
      ctx.moveTo(xOf(4.8), yOf(uA)); ctx.lineTo(xOf(8.5), yOf(uB));
      ctx.stroke(); ctx.setLineDash([]);

      if (linearPts.length >= 2) {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        const sorted = [...linearPts].sort((a, b) => a[0] - b[0]);
        sorted.forEach(([nu, u], i) => { if (i === 0) ctx.moveTo(xOf(nu), yOf(u)); else ctx.lineTo(xOf(nu), yOf(u)); });
        ctx.stroke();
      }
      linearPts.forEach(([nu, u]) => {
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(xOf(nu), yOf(u), 3.2, 0, Math.PI * 2); ctx.fill();
      });

      ctx.fillStyle = '#cbd5e1'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('爱因斯坦直线 U₀(V) vs ν(10¹⁴Hz) · 斜率 K = h/e', padL + 4, 13);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('5.0', xOf(5.0) - 8, H - 6);
      ctx.fillText('6.5', xOf(6.5) - 8, H - 6);
      ctx.fillText('8.2×10¹⁴Hz', xOf(8.2) - 24, H - 6);
      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="plk-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">ZKY-GD-4 光电效应（普朗克常数）实验仪 &amp; 高压汞灯</span>
            <span class="hw-box-model">电流电流量程 10⁻¹³ A 档 · 4mm 光阑 · 间距 33cm</span>
          </div>

          <!-- 原机双 LED 表头：微电流表 (10^-13 A) | 电压表 U_AK (V) (Slide 15) -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">微电流表 I (×10⁻¹³ A) · 目标 000.0</div>
              <div class="led-display off" id="plk-i-led">---</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">遏止电压表 U<sub>AK</sub> (V) · 调零后初值 -1.998 V</div>
              <div class="led-display green off" id="plk-u-led">---</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;">
            <canvas id="plk-bench-canvas" height="165"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：电源、双遮光盖、调零旋钮 + 调零确认键 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="plk-pwr-btn">实验仪/汞灯：关</button>
                <button class="btn btn-sm btn-amber" id="plk-lamp-cov">汞灯盖：已盖</button>
                <button class="btn btn-sm btn-amber" id="plk-tube-cov">光电管盖：已盖</button>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:10.5px;font-weight:800;">
                  <span>微电流调零旋钮（双盖合上调至 000.0）：</span>
                  <strong id="plk-zero-val">+18.4</strong>
                </div>
                <input type="range" class="lab-slider" id="plk-zero-slider" min="-30" max="30" step="0.2" value="18.4" />
              </div>
              <button class="btn btn-sm btn-primary" id="plk-zero-ok">调零确认 / 系统清零 (-1.998V)</button>
            </div>

            <!-- 右：5 色滤光片 + ZKY-GD-4 方向键 ← → ↑ ↓ 调 U_AK -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:6px;">
              <div style="font-size:10.5px;font-weight:800;">选择滤光片（更换前先盖汞灯盖！）：</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                ${FILTERS.map((f, i) => `<button class="rc-preset-btn${i === 0 ? ' active' : ''}" data-plk-flt="${i}">${f.wl}nm</button>`).join('')}
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;margin-top:2px;">
                <span style="font-size:10.5px;font-weight:800;">电压调节 U<sub>AK</sub>：</span>
                <div style="display:flex;gap:3px;">
                  <button class="btn btn-sm" id="plk-step-dn">-0.01V</button>
                  <button class="btn btn-sm" id="plk-step-up">+0.01V</button>
                  <button class="btn btn-sm btn-amber" id="plk-snap-u0">精调找 I=000.0 (U₀)</button>
                </div>
              </div>
              <input type="range" class="lab-slider" id="plk-u-slider" min="-1.998" max="0.500" step="0.002" value="-1.998" />
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一：不同光频率 ν 对应的截止电压 U₀（课件 P23）</span>
            <button class="btn btn-sm" id="plk-fill-all">测 5 波长 × 3 次</button>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="plk-plot-canvas" height="148"></canvas>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>λ(nm)</th><th>ν(10¹⁴Hz)</th><th>U₀①</th><th>U₀②</th><th>U₀③</th><th>平均(V)</th></tr>
              </thead>
              <tbody>
                ${FILTERS.map((f, i) => `
                  <tr>
                    <td class="readonly-cell">${f.wl.toFixed(1)}</td>
                    <td class="readonly-cell">${f.nu.toFixed(3)}</td>
                    <td><input class="suda-input" id="plk-u-${i}-0" style="width:52px;" /></td>
                    <td><input class="suda-input" id="plk-u-${i}-1" style="width:52px;" /></td>
                    <td><input class="suda-input" id="plk-u-${i}-2" style="width:52px;" /></td>
                    <td><input class="suda-input" id="plk-um-${i}" style="width:54px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">斜率 K (10⁻¹⁵V·s)：<input class="suda-input" id="plk-k-out" style="width:54px;" placeholder="4.136" /></div>
            <div class="formula-note" style="margin:0;">h (10⁻³⁴J·s)：<input class="suda-input" id="plk-h-out" style="width:56px;" placeholder="6.626" /></div>
            <div class="formula-note" style="margin:0;">误差 E (%)：<input class="suda-input" id="plk-e-out" style="width:48px;" placeholder="0.2" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="plk-check-btn" style="flex:1;">拟合 U₀–ν 求普朗克常量 h 并核对</button>
          <button class="btn" id="plk-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="plk-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《普朗克常量的测定》核心公式（课件 P10–P23）</h4>
        <ul>
          <li><strong>爱因斯坦光电效应方程</strong>：<strong>hν = ½ m v₀² + W</strong>，其中 W 为阴极金属逸出功。</li>
          <li><strong>遏止电压（截止电压）线性关系</strong>：反向电压 U<sub>AK</sub> = -U₀ 使光电流恰好降为 000.0 时，<strong>e U₀ = hν - W</strong> → <strong>U₀ = (h / e) ν - W / e</strong>。</li>
          <li><strong>求普朗克常量 h</strong>：作 U₀–ν 直线得斜率 <strong>K = (U₂ - U₁) / (ν₂ - ν₁) = h / e</strong>，则 <strong>h = e K</strong>；取 <strong>e = 1.602×10⁻¹⁹ C</strong>、<strong>h₀ = 6.626×10⁻³⁴ J·s</strong>，相对误差 <strong>E = (h - h₀) / h₀ × 100%</strong>。</li>
          <li><strong>安全与规范（P19）</strong>：调零前务必盖上汞灯与光电管双遮光盖；每次更换滤色镜前务必先盖上汞灯出光口遮光盖！</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawPlotCanvas();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('plk-pwr-btn', () => { state.power = !state.power; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('plk-lamp-cov', () => { state.lampCoverClosed = !state.lampCoverClosed; state.swapCaution = false; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('plk-tube-cov', () => { state.tubeCoverClosed = !state.tubeCoverClosed; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      const zSl = document.getElementById('plk-zero-slider');
      if (zSl) zSl.addEventListener('input', () => { state.zeroTrim = parseFloat(zSl.value); syncUI(); notifyChange(); });

      bind('plk-zero-ok', () => {
        state.power = true;
        if (!state.lampCoverClosed || !state.tubeCoverClosed) {
          state.lampCoverClosed = true;
          state.tubeCoverClosed = true;
        }
        state.zeroTrim = 0;
        state.zeroConfirmed = true;
        state.uAK = -1.998;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('微电流已调至 000.0 并确认清零！电压表示值 -1.998 V，可打开遮光盖测 U₀。');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-plk-flt]').forEach((b) => b.addEventListener('click', () => {
        const next = parseInt(b.getAttribute('data-plk-flt'), 10);
        if (next !== state.filterIdx && state.power && !state.lampCoverClosed) {
          state.swapCaution = true;
          global.SudaLab.showToast('⚠ 课件 P19 提示：更换滤色镜前，请先盖上汞灯遮光盖！');
        } else {
          state.swapCaution = false;
        }
        state.filterIdx = next;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      const uSl = document.getElementById('plk-u-slider');
      if (uSl) uSl.addEventListener('input', () => { state.uAK = parseFloat(uSl.value); syncUI(); notifyChange(); });

      bind('plk-step-dn', () => { state.uAK = Math.max(-1.998, +(state.uAK - 0.01).toFixed(3)); global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });
      bind('plk-step-up', () => { state.uAK = Math.min(0.500, +(state.uAK + 0.01).toFixed(3)); global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });

      bind('plk-snap-u0', () => {
        state.power = true; state.zeroTrim = 0; state.zeroConfirmed = true;
        state.lampCoverClosed = false; state.tubeCoverClosed = false; state.swapCaution = false;
        const u0 = trueStoppingVoltage(state.filterIdx);
        state.uAK = +(-u0).toFixed(3);
        state.measuredAny = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`${FILTERS[state.filterIdx].wl}nm 滤光片下微电流恰好为 000.0：截止电压 U₀ = ${u0.toFixed(3)} V！`);
        syncUI(); notifyChange();
      });

      bind('plk-fill-all', () => {
        state.power = true; state.zeroTrim = 0; state.zeroConfirmed = true;
        state.lampCoverClosed = false; state.tubeCoverClosed = false; state.swapCaution = false;
        const noises = [
          [0.004, -0.003, 0.002],
          [-0.005, 0.003, 0.001],
          [0.003, -0.004, 0.002],
          [-0.002, 0.005, -0.001],
          [0.004, -0.002, -0.003]
        ];
        linearPts = [];
        FILTERS.forEach((f, i) => {
          const u0 = trueStoppingVoltage(i);
          let sum = 0;
          for (let j = 0; j < 3; j++) {
            const v = +(u0 + noises[i][j]).toFixed(3);
            document.getElementById(`plk-u-${i}-${j}`).value = v.toFixed(3);
            sum += v;
          }
          const avg = sum / 3;
          document.getElementById(`plk-um-${i}`).value = avg.toFixed(3);
          linearPts.push([f.nu, avg]);
        });
        state.measuredAny = true;
        state.allFilled = true;
        syncUI(); drawPlotCanvas();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 5 种波长 × 3 次重复遏止电压 U₀ 测量并绘出 U₀–ν 直线！');
        notifyChange();
      });

      bind('plk-check-btn', () => {
        linearPts = [];
        for (let i = 0; i < FILTERS.length; i++) {
          const vs = [0, 1, 2].map((j) => parseFloat(document.getElementById(`plk-u-${i}-${j}`)?.value)).filter((x) => !isNaN(x));
          if (vs.length > 0) {
            const avg = vs.reduce((a, b) => a + b, 0) / vs.length;
            document.getElementById(`plk-um-${i}`).value = avg.toFixed(3);
            linearPts.push([FILTERS[i].nu, avg]);
          }
        }
        drawPlotCanvas();
        const fb = document.getElementById('plk-feedback');
        if (linearPts.length < 5) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先测全 5 种波长（365.0 ~ 577.0 nm）的截止电压 U₀ 后再进行线性拟合核对。</div>`;
          notifyChange();
          return;
        }
        // Least-squares fit U0 = K * (nu * 1e14) + b
        const mx = linearPts.reduce((s, p) => s + p[0], 0) / 5;
        const my = linearPts.reduce((s, p) => s + p[1], 0) / 5;
        let sxx = 0, sxy = 0;
        linearPts.forEach(([x, y]) => { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); });
        const K_1e14 = sxy / sxx; // V / (10^14 Hz) = 10^-14 V·s
        const K_SI = K_1e14 * 1e-14; // V·s
        const hCalc = E_CHARGE * K_SI; // J·s
        const relErr = ((hCalc - H_TRUE) / H_TRUE) * 100;

        document.getElementById('plk-k-out').value = (K_SI * 1e15).toFixed(3);
        document.getElementById('plk-h-out').value = (hCalc * 1e34).toFixed(3);
        document.getElementById('plk-e-out').value = relErr.toFixed(2);

        const ok = Math.abs(relErr) < 3.5;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 核对通过！拟合斜率 <strong>K = ${(K_SI * 1e15).toFixed(3)}×10⁻¹⁵ V·s</strong>，普朗克常量 <strong>h = ${(hCalc * 1e34).toFixed(3)}×10⁻³⁴ J·s</strong>（公认 6.626×10⁻³⁴，相对误差 ${relErr >= 0 ? '+' : ''}${relErr.toFixed(2)}%）！</div>`
            : `<div class="fb-item warn">拟合所得 h = ${(hCalc * 1e34).toFixed(3)}×10⁻³⁴ J·s 相对误差较大（${relErr.toFixed(1)}%），请复查各波长截止电压 U₀ 读数！</div>`;
        }
        notifyChange();
      });

      bind('plk-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 普朗克常量的测定`,
          `- 仪器：ZKY-GD-4 光电效应实验仪（量程 10⁻¹³ A，4mm 光阑，间距 33cm）`,
          `- 斜率 K = ${g('plk-k-out')} × 10⁻¹⁵ V·s，h = eK = ${g('plk-h-out')} × 10⁻³⁴ J·s，相对误差 E = ${g('plk-e-out')}%`,
          ``,
          `| 波长 λ(nm) | 频率 ν(10¹⁴Hz) | U₀① (V) | U₀② (V) | U₀③ (V) | U₀平均 (V) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...FILTERS.map((f, i) => `| ${f.wl.toFixed(1)} | ${f.nu.toFixed(3)} | ${g(`plk-u-${i}-0`)} | ${g(`plk-u-${i}-1`)} | ${g(`plk-u-${i}-2`)} | ${g(`plk-um-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('plk-pwr-btn');
      if (pwr) { pwr.textContent = state.power ? '实验仪/汞灯：开' : '实验仪/汞灯：关'; pwr.classList.toggle('btn-primary', state.power); }
      const lc = document.getElementById('plk-lamp-cov');
      if (lc) { lc.textContent = state.lampCoverClosed ? '汞灯盖：已盖' : '汞灯盖：打开'; lc.classList.toggle('btn-amber', state.lampCoverClosed); }
      const tc = document.getElementById('plk-tube-cov');
      if (tc) { tc.textContent = state.tubeCoverClosed ? '光电管盖：已盖' : '光电管盖：打开'; tc.classList.toggle('btn-amber', state.tubeCoverClosed); }
      document.querySelectorAll('[data-plk-flt]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-plk-flt'), 10) === state.filterIdx));

      const iVal = computePhotocurrent_1e13A();
      const iLed = document.getElementById('plk-i-led');
      const uLed = document.getElementById('plk-u-led');
      if (iLed) {
        iLed.classList.toggle('off', !state.power);
        iLed.textContent = state.power ? `${iVal >= 0 ? '' : '-'}${Math.abs(iVal).toFixed(1).padStart(5, '0')}` : '---';
      }
      if (uLed) {
        uLed.classList.toggle('off', !state.power);
        uLed.textContent = !state.power ? '---' : (state.zeroConfirmed ? `${state.uAK.toFixed(3)} V` : '---- (待调零确认)');
      }

      const zv = document.getElementById('plk-zero-val');
      if (zv) zv.textContent = `${state.zeroTrim >= 0 ? '+' : ''}${state.zeroTrim.toFixed(1)}`;
      const zSl = document.getElementById('plk-zero-slider');
      if (zSl) zSl.value = String(state.zeroTrim);
      const uSl = document.getElementById('plk-u-slider');
      if (uSl) uSl.value = String(state.uAK);

      drawOpticalBenchCanvas();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《普朗克常量的测定》进度';
      const steps = [
        {
          id: 'pk-1', title: '盖双遮光盖开电源，完成微电流调零并确认清零', slideRef: 'P18-19',
          desc: '保持汞灯盖与光电管盖盖上，开启电源，调零旋钮使微电流表显示 000.0 后按「调零确认/系统清零」（电压示值跳至 -1.998V）！',
          targets: ['#plk-pwr-btn', '#plk-zero-ok'],
          checks: () => [{ text: '电源已开且微电流调零确认完毕 (-1.998V)', met: state.power && state.zeroConfirmed }]
        },
        {
          id: 'pk-2', title: '装 365.0 nm 滤光片，打开遮光盖调 U_AK 找截止电压 U₀', slideRef: 'P19',
          desc: '打开光电管盖与汞灯盖，从 -1.998V 向 0V 调节 U_AK（或点「精调找 I=000.0」），观察光电子刚好无法到达阳极 A 时的 U₀！',
          targets: ['#plk-snap-u0', '#plk-u-slider'],
          checks: () => [{ text: '完成单波长微电流过零点 U₀ 查找', met: state.measuredAny }]
        },
        {
          id: 'pk-3', title: '依次更换 5 色滤光片完成 3 轮重复测量', slideRef: 'P19, P23',
          desc: '记住更换滤色镜前先盖汞灯盖！在右侧表一点击「测 5 波长 × 3 次」采集 365.0~577.0nm 全部遏止电压。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '已采集 5 种波长 × 3 次截止电压 U₀', met: state.allFilled }]
        },
        {
          id: 'pk-4', title: '作 U₀–ν 爱因斯坦直线求斜率 K 与普朗克常量 h', slideRef: 'P20, P23',
          desc: '点击「拟合 U₀–ν 求普朗克常量 h 并核对」验证 h = eK 及与公认值 6.626×10⁻³⁴ J·s 的相对误差！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '普朗克常量 h 与相对误差核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '普朗克常量的测定', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `普朗克常量演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#plk-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#plk-pwr-btn', runId, null, 550);
          await demo._clickEl('#plk-zero-ok', runId, null, 750);
        } else if (idx === 1) {
          state.power = true; state.zeroTrim = 0; state.zeroConfirmed = true; state.filterIdx = 0; syncUI();
          demo._setNarration('在 365.0nm 紫外滤光片下打开双遮光盖，将 U_AK 从 -1.998V 向正方向细调至微电流恰好为 000.0，得 U₀ ≈ 1.777V！', 0.6);
          await demo._clickEl('#plk-snap-u0', runId, null, 900);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#plk-fill-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#plk-fill-all', runId, null, 650);
          await demo._clickEl('#plk-check-btn', runId, null, 800);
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
      tick(dt) {
        if (state.power && !state.lampCoverClosed && !state.tubeCoverClosed) {
          state.animPhase += dt;
          drawOpticalBenchCanvas();
        }
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.lampCoverClosed = true; state.tubeCoverClosed = true;
        state.zeroTrim = 18.4; state.zeroConfirmed = false; state.filterIdx = 0;
        state.uAK = -1.998; state.swapCaution = false; state.measuredAny = false;
        state.allFilled = false; state.reportPassed = false;
        linearPts = [];
        syncUI(); drawPlotCanvas();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'ZKY-GD-4：开机' : 'ZKY-GD-4：关' },
          p2: { cls: state.zeroConfirmed ? 'ok' : 'warn', text: state.zeroConfirmed ? '微电流调零：完成' : '微电流：待调零' },
          p3: { cls: 'ok', text: `滤光片 ${FILTERS[state.filterIdx].wl}nm · U=${state.uAK.toFixed(3)}V` }
        };
      },
      getCaution() {
        if (state.swapCaution) {
          return { text: '⚠ 课件 P19 规范警示：更换滤色镜前，务必先用遮光盖将高压汞灯出光口盖上，避免强紫外光直射光电管阴极！' };
        }
        return null;
      }
    };
  });
})(window);
