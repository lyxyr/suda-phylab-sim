/* ==========================================================================
   实验 TH-02：金属线胀系数的测量 (1:1 控温式固体线胀系数测定仪 + 光杠杆与尺读望远镜)
   严格对照苏州大学杨俊义老师课件 P1~P22（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const TEMP_POINTS = [24.0, 80.0, 90.0, 100.0, 110.0, 120.0]; // 课件 P19：初温 + 80~120°C (间隔10°C)
  const MATERIALS = {
    cu: { name: '待测铜管（苏大默认）', alpha: 1.70e-5, color: '#d97736', refRange: '1.65~1.75×10⁻⁵ °C⁻¹' },
    fe: { name: '待测铁管',            alpha: 1.18e-5, color: '#94a3b8', refRange: '1.15~1.22×10⁻⁵ °C⁻¹' },
    al: { name: '待测铝管',            alpha: 2.32e-5, color: '#cbd5e1', refRange: '2.28~2.38×10⁻⁵ °C⁻¹' }
  };

  global.SudaLab.registerPlugin('linear-expansion', function createLinearExpansionPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P9, P17, P19-20 几何参数：
    // 原长 L = 50.00 cm (500.0 mm), 光杠杆后足到前足连线 Z = 50.00 mm,
    // 镜尺距 D = 150.0 cm (1500.0 mm) => 光杠杆放大倍数 2D/Z = 60 (精确匹配课件 P9 示例！)
    // 望远镜上下叉丝读数法 (P17): 2D = |x下 - x上| × 100 cm => |x下 - x上| = 3.00 cm
    const TRUE_L_CM = 50.00;
    const TRUE_Z_MM = 50.00;
    const TRUE_D_CM = 150.0;
    const MAG = (2 * (TRUE_D_CM * 10)) / TRUE_Z_MM; // 60.0
    const T0_INIT = 24.0;
    const B0_MM = 10.00; // 初温时望远镜中横丝读数 10.00 mm (1.00 cm)

    const state = {
      matKey: 'cu',
      power: false,
      aligned: false,      // 望远镜与光杠杆已调平并测得 2D, Z, L
      targetTemp: 24.0,
      curTemp: 24.0,
      records: new Map(),  // tempStr -> b_mm
      reportPassed: false
    };

    let guideEngine = null;

    function getMat() { return MATERIALS[state.matKey] || MATERIALS.cu; }

    function calcDeltaL_mm(temp) {
      return (TRUE_L_CM * 10) * getMat().alpha * (temp - T0_INIT);
    }

    function calcScaleB_mm(temp) {
      return B0_MM + MAG * calcDeltaL_mm(temp);
    }

    function stepPhysics(dt) {
      const safeDt = Math.min(dt, 0.1);
      const goal = state.power ? state.targetTemp : T0_INIT;
      state.curTemp += (goal - state.curTemp) * Math.min(1, safeDt * 2.2);
    }

    function drawApparatus() {
      const c = document.getElementById('lin-apparatus-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 420, H = 204;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1722';
      ctx.fillRect(0, 0, W, H);

      const dL = calcDeltaL_mm(state.curTemp);
      const bMm = calcScaleB_mm(state.curTemp);
      const heatFrac = Math.max(0, Math.min(1, (state.curTemp - 24) / 100));
      const tiltRad = dL * 0.14; // visually amplified optical lever mirror tilt

      // 1. Left side: Vertical heated cylinder + copper rod + optical lever (课件 P10, P14)
      const cylX = 52;
      const baseY = H - 22;
      // Base & support
      ctx.fillStyle = '#334155';
      ctx.fillRect(cylX - 28, baseY, 56, 12);

      // Heating jacket cylinder
      const glowR = Math.round(52 + heatFrac * 180);
      const glowG = Math.round(68 + heatFrac * 25);
      const glowB = Math.round(88 - heatFrac * 45);
      ctx.fillStyle = `rgb(${glowR},${glowG},${glowB})`;
      ctx.fillRect(cylX - 18, 62, 36, baseY - 62);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2;
      ctx.strokeRect(cylX - 18, 62, 36, baseY - 62);

      // Inner expanding metal rod (protrudes higher with dL!)
      const liftPx = dL * 14;
      ctx.fillStyle = getMat().color;
      ctx.fillRect(cylX - 6, 56 - liftPx, 12, baseY - 56 + liftPx);

      // Top platform (fixed front-feet groove)
      ctx.fillStyle = '#475569';
      ctx.fillRect(cylX - 26, 58, 52, 6);

      // Optical lever beam & tilting plane mirror M
      const frontX = cylX + 18;
      const frontY = 58;
      const rearX = cylX;
      const rearY = 56 - liftPx;
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(rearX, rearY); ctx.lineTo(frontX, frontY); ctx.stroke();

      // Plane mirror at front foot tilted by Δθ
      ctx.save();
      ctx.translate(frontX, frontY - 12);
      ctx.rotate(tiltRad);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-2, -16, 4, 32);
      ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1;
      ctx.strokeRect(-2, -16, 4, 32);
      ctx.restore();

      // 2. Center: Scale M-N + Reading Telescope (标尺与望远镜)
      const scopeX = Math.min(W * 0.56, 235);
      const mirX = frontX + 2;
      const mirY = frontY - 12;

      // Vertical millimeter scale M-N
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(scopeX, 18, 10, H - 46);
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 0.8;
      for (let y = 22; y < H - 30; y += 5) {
        ctx.beginPath(); ctx.moveTo(scopeX, y); ctx.lineTo(scopeX + (y % 10 === 0 ? 7 : 4), y); ctx.stroke();
      }
      // Telescope tube
      ctx.fillStyle = '#64748b';
      ctx.fillRect(scopeX - 18, mirY - 5, 34, 10);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(scopeX + 16, mirY - 3, 7, 6);

      // Optical ray (horizontal from telescope to mirror, reflected at 2Δθ to scale!)
      const scaleHitY = Math.min(H - 32, mirY + Math.tan(2 * tiltRad) * (scopeX - mirX));
      ctx.strokeStyle = state.aligned ? '#fbbf24' : 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(scopeX - 18, mirY);
      ctx.lineTo(mirX, mirY);
      ctx.lineTo(scopeX, scaleHitY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Distance labels Z and D
      ctx.fillStyle = '#9fb0c6'; ctx.font = '9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      ctx.fillText(`Z=${TRUE_Z_MM}mm`, cylX + 6, 18);
      ctx.fillText(`D=${TRUE_D_CM}cm (2D/Z=60×)`, (mirX + scopeX) / 2, 18);
      ctx.fillStyle = '#fb7185';
      ctx.fillText(`${state.curTemp.toFixed(1)}°C`, cylX, H - 32);

      // 3. Right side: Live Telescope Reticle Eyepiece (尺读望远镜十字叉丝视野 · 课件 P16-17!)
      const eyeR = 54;
      const eyeX = W - eyeR - 14;
      const eyeY = H / 2 + 4;

      ctx.save();
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
      ctx.clip();

      // Warm vintage microscope/telescope field
      const rad = ctx.createRadialGradient(eyeX, eyeY, 6, eyeX, eyeY, eyeR);
      rad.addColorStop(0, state.aligned ? '#e7d7b1' : '#3a424d');
      rad.addColorStop(1, state.aligned ? '#b59f6b' : '#1b222c');
      ctx.fillStyle = rad;
      ctx.fillRect(eyeX - eyeR, eyeY - eyeR, eyeR * 2, eyeR * 2);

      if (state.aligned) {
        // Draw scrolling mm scale ticks centered on bMm (2.5 px per mm)
        const pxPerMm = 2.6;
        const bStart = Math.floor(bMm - 24);
        const bEnd = Math.ceil(bMm + 24);
        ctx.strokeStyle = '#1e1b14';
        ctx.fillStyle = '#1e1b14';
        ctx.textAlign = 'left';
        for (let mm = bStart; mm <= bEnd; mm++) {
          const y = eyeY + (mm - bMm) * pxPerMm;
          const isCm = mm % 10 === 0;
          const isFive = mm % 5 === 0;
          const len = isCm ? 18 : (isFive ? 12 : 7);
          ctx.lineWidth = isCm ? 1.4 : 0.7;
          ctx.beginPath(); ctx.moveTo(eyeX - 6, y); ctx.lineTo(eyeX - 6 + len, y); ctx.stroke();
          if (isCm) {
            ctx.font = '700 10px "JetBrains Mono", monospace';
            ctx.fillText(`${(mm / 10).toFixed(0)}`, eyeX + 15, y + 3.5);
          }
        }
        // Crosshairs: vertical + center horizontal + upper & lower stadia hairs (±15mm = 3.00 cm => 2D=300cm!)
        ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(eyeX, eyeY - eyeR); ctx.lineTo(eyeX, eyeY + eyeR);
        ctx.moveTo(eyeX - eyeR, eyeY); ctx.lineTo(eyeX + eyeR, eyeY);
        ctx.stroke();
        // Stadia ticks (上叉丝 / 下叉丝, 距离 ±1.50 cm -> |x下-x上|=3.00 cm)
        ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 1.0;
        const stOff = 15 * pxPerMm;
        ctx.beginPath();
        ctx.moveTo(eyeX - 18, eyeY - stOff); ctx.lineTo(eyeX + 18, eyeY - stOff);
        ctx.moveTo(eyeX - 18, eyeY + stOff); ctx.lineTo(eyeX + 18, eyeY + stOff);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#cbd5e1'; ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('请先调平望远镜', eyeX, eyeY - 4);
        ctx.fillText('对准平面镜标尺像', eyeX, eyeY + 12);
      }
      ctx.restore();

      // Eyepiece bezel
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#7efad3'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      ctx.fillText(state.aligned ? `望远镜视场 b=${bMm.toFixed(2)}mm` : '望远镜视场 (未调焦)', eyeX, 16);

      ctx.restore();
    }

    function drawPlot() {
      const c = document.getElementById('lin-plot-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 148;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const padL = 38, padR = 14, padT = 20, padB = 22;
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      const pts = [];
      TEMP_POINTS.forEach((t, i) => {
        const v = parseFloat(document.getElementById(`lin-b-${i}`)?.value);
        if (!isNaN(v)) pts.push([t, v]);
      });

      if (pts.length < 2) {
        ctx.fillStyle = '#9fb0c6'; ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('记录 2 组以上 (t, b) 数据后实时绘出伸长线性图', W / 2, H / 2);
        ctx.restore();
        return;
      }

      const xMin = 20, xMax = 125;
      const yMin = Math.min(...pts.map((p) => p[1])) - 4;
      const yMax = Math.max(...pts.map((p) => p[1])) + 4;
      const xOf = (t) => padL + ((t - xMin) / (xMax - xMin)) * (W - padL - padR);
      const yOf = (b) => (H - padB) - ((b - yMin) / Math.max(1, yMax - yMin)) * (H - padT - padB);

      // Fit line
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      let sxx = 0, sxy = 0;
      pts.forEach(([t, b]) => { sxx += (t - mx) ** 2; sxy += (t - mx) * (b - my); });
      const k = sxy / Math.max(1e-6, sxx);
      const a0 = my - k * mx;

      ctx.strokeStyle = '#fb7185'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(xOf(24), yOf(a0 + k * 24));
      ctx.lineTo(xOf(120), yOf(a0 + k * 120));
      ctx.stroke();

      ctx.fillStyle = '#48e5c2';
      pts.forEach(([t, b]) => {
        ctx.beginPath(); ctx.arc(xOf(t), yOf(b), 3, 0, Math.PI * 2); ctx.fill();
      });

      ctx.fillStyle = '#9fb0c6'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      [24, 80, 100, 120].forEach((t) => ctx.fillText(`${t}°C`, xOf(t), H - 7));
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(`b(mm)–t(°C) 线性拟合 · 斜率 db/dt = ${k.toFixed(3)} mm/°C`, padL + 4, 13);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="lin-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">控温式固体线胀系数测定仪 &amp; 光杠杆尺读望远镜</span>
            <span class="hw-box-model">放大倍数 2D/Z = 60× · 2D = |x<sub>下</sub>-x<sub>上</sub>|×100 cm</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">加热圆筒实时温度 t (°C)</div>
              <div class="led-display" id="lin-led-temp">24.0 °C</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">望远镜中横丝读数 b (mm)</div>
              <div class="led-display amber off" id="lin-led-b">---</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">换算伸长量 ΔL (0.001 mm)</div>
              <div class="led-display green off" id="lin-led-dl">0.000 mm</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;">
            <canvas id="lin-apparatus-canvas" height="204"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：样品选择与光杠杆校准 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
                <span style="font-size:11px;font-weight:800;">样品：</span>
                <button class="rc-preset-btn active" data-lin-mat="cu">铜管(默认)</button>
                <button class="rc-preset-btn" data-lin-mat="fe">铁管</button>
                <button class="rc-preset-btn" data-lin-mat="al">铝管</button>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="lin-align-btn">1. 调平望远镜并测 L, Z, 2D</button>
                <button class="btn btn-sm" id="lin-pwr-btn">2. 加热电源：关</button>
              </div>
              <div id="lin-stadia-info" style="font-size:11px;font-family:var(--font-mono);color:#0f5c4e;">
                待调平望远镜：2D = |x<sub>下</sub>-x<sub>上</sub>| × 100 cm
              </div>
            </div>

            <!-- 右：温控设定 (初温 + 80~120°C 每 10°C) -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:3px;">
                <span>温控设定温度（调压旋钮顺时针增大）：</span>
                <strong id="lin-tset-lbl" style="font-family:var(--font-mono);color:#0f5c4e;">24.0 °C</strong>
              </div>
              <input type="range" class="lab-slider" id="lin-temp-slider" min="24" max="120" step="1" value="24" />
              <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">
                ${TEMP_POINTS.map((t, i) => `<button class="rc-preset-btn" data-lin-t="${t}">${i === 0 ? '初温' : `${t}°C`}</button>`).join('')}
                <button class="btn btn-sm btn-primary" id="lin-rec-btn" style="margin-left:auto;">记录当前读数</button>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>1. 基础几何参数测量（课件 P19）</span>
            <button class="btn btn-sm" id="lin-cap-all">采集全部 6 组温度读数</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px;font-size:11px;">
            <div>镜尺距 D (cm)：<input class="suda-input" id="lin-d-in" style="width:62px;" placeholder="150.0" /></div>
            <div>光杠杆 Z (mm)：<input class="suda-input" id="lin-z-in" style="width:58px;" placeholder="50.00" /></div>
            <div>杆原长 L (cm)：<input class="suda-input" id="lin-l-in" style="width:58px;" placeholder="50.00" /></div>
          </div>

          <div class="report-section-title" style="margin-top:4px;">
            <span>2. 金属杆伸长记录（从 80°C 开始每 10°C · P19）</span>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="lin-plot-canvas" height="148"></canvas>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>温度 t<sub>i</sub>/°C</th><th>初温(24)</th><th>80</th><th>90</th><th>100</th><th>110</th><th>120</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">标尺 b<sub>i</sub>/mm</td>
                  ${TEMP_POINTS.map((_, i) => `<td><input class="suda-input" id="lin-b-${i}" style="width:46px;" /></td>`).join('')}
                </tr>
                <tr>
                  <td class="readonly-cell">ΔL<sub>i</sub>/mm</td>
                  ${TEMP_POINTS.map((_, i) => `<td id="lin-dl-${i}" style="font-family:var(--font-mono);color:var(--accent-cyan);">—</td>`).join('')}
                </tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">线胀系数 α<sub>l</sub> (10⁻⁵ °C⁻¹)：<input class="suda-input" id="lin-alpha-out" style="width:66px;" placeholder="1.70" /></div>
            <div class="formula-note" style="margin:0;">不确定度 U<sub>α</sub> (10⁻⁵ °C⁻¹)：<input class="suda-input" id="lin-u-out" style="width:66px;" placeholder="0.06" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="lin-check-btn" style="flex:1;">逐差法验算 α<sub>l</sub> 与 U<sub>α</sub></button>
          <button class="btn" id="lin-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="lin-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《金属线胀系数的测量》核心公式与不确定度（课件 P9, P17, P20）</h4>
        <ul>
          <li><strong>光杠杆微小伸长放大原理</strong>：金属棒伸长 ΔL 使光杠杆镜面偏转 Δθ = ΔL/Z，反射光线偏转 2Δθ = (b₂ - b₁)/D，故 <strong>ΔL = Z·(b₂ - b₁) / (2D)</strong>，放大倍数 2D/Z = 60。</li>
          <li><strong>线胀系数公式</strong>：<strong>α<sub>l</sub> = Z·(b₂ - b₁) / [2·D·L·(t₂ - t₁)]</strong>；采用逐差法 Δb<sub>i</sub> = b<sub>i+2</sub> - b<sub>i</sub>（对 80, 90, 100, 110, 120°C 间隔 Δt = 20°C）或相对初温求平均。</li>
          <li><strong>望远镜视距法测 2D（P17）</strong>：读取望远镜上叉丝 x<sub>上</sub> 与下叉丝 x<sub>下</sub>，<strong>2D = |x<sub>下</sub> - x<sub>上</sub>| × 100 (cm)</strong>。</li>
          <li><strong>不确定度合成（P20）</strong>：u<sub>D</sub> = 50√2·Δ<sub>尺</sub>/√3，u<sub>Z</sub> = 0.02/√3 mm，u<sub>L</sub> = 0.5/√3 mm，相对不确定度 <strong>E<sub>r</sub> = √[(u<sub>Δb</sub>/Δb)² + (u<sub>L</sub>/L)² + (u<sub>D</sub>/D)² + (u<sub>Z</sub>/Z)²]</strong>，U<sub>α</sub> = α<sub>l</sub>·E<sub>r</sub>。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawApparatus();
      drawPlot();
    }

    function updateTableDeltaL() {
      const b0 = parseFloat(document.getElementById('lin-b-0')?.value);
      const Dmm = (parseFloat(document.getElementById('lin-d-in')?.value) || TRUE_D_CM) * 10;
      const Zmm = parseFloat(document.getElementById('lin-z-in')?.value) || TRUE_Z_MM;
      TEMP_POINTS.forEach((_, i) => {
        const bi = parseFloat(document.getElementById(`lin-b-${i}`)?.value);
        const cell = document.getElementById(`lin-dl-${i}`);
        if (cell) {
          cell.textContent = (!isNaN(bi) && !isNaN(b0)) ? ((Zmm * (bi - b0)) / (2 * Dmm)).toFixed(3) : '—';
        }
      });
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      document.querySelectorAll('[data-lin-mat]').forEach((b) => b.addEventListener('click', () => {
        state.matKey = b.getAttribute('data-lin-mat');
        state.records.clear();
        TEMP_POINTS.forEach((_, i) => {
          const inp = document.getElementById(`lin-b-${i}`); if (inp) inp.value = '';
          const dl = document.getElementById(`lin-dl-${i}`); if (dl) dl.textContent = '—';
        });
        const ao = document.getElementById('lin-alpha-out'); if (ao) ao.value = '';
        const uo = document.getElementById('lin-u-out'); if (uo) uo.value = '';
        global.SudaLab.playClick('detent');
        syncUI(); drawPlot(); notifyChange();
      }));

      bind('lin-align-btn', () => {
        state.aligned = true;
        const dIn = document.getElementById('lin-d-in'); if (dIn) dIn.value = TRUE_D_CM.toFixed(1);
        const zIn = document.getElementById('lin-z-in'); if (zIn) zIn.value = TRUE_Z_MM.toFixed(2);
        const lIn = document.getElementById('lin-l-in'); if (lIn) lIn.value = TRUE_L_CM.toFixed(2);
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('望远镜已调焦消除视差！测得 |x下-x上|=3.00cm → 2D=300.0cm (D=150.0cm), Z=50.00mm, L=50.00cm');
        syncUI(); notifyChange();
      });

      bind('lin-pwr-btn', () => {
        state.power = !state.power;
        if (state.power && state.targetTemp < 80) state.targetTemp = 80.0;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      const tSl = document.getElementById('lin-temp-slider');
      if (tSl) tSl.addEventListener('input', () => {
        state.targetTemp = parseFloat(tSl.value);
        if (state.targetTemp > 24 && !state.power) state.power = true;
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-lin-t]').forEach((b) => b.addEventListener('click', () => {
        state.targetTemp = parseFloat(b.getAttribute('data-lin-t'));
        if (state.targetTemp > 24) state.power = true;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      bind('lin-rec-btn', () => {
        if (!state.aligned) { global.SudaLab.showToast('请先点击「1. 调平望远镜并测 L, Z, 2D」！'); return; }
        // Find closest preset index
        let bestIdx = 0, bestDiff = 999;
        TEMP_POINTS.forEach((tp, i) => {
          const d = Math.abs(state.curTemp - tp);
          if (d < bestDiff) { bestDiff = d; bestIdx = i; }
        });
        const bVal = calcScaleB_mm(TEMP_POINTS[bestIdx]);
        const inp = document.getElementById(`lin-b-${bestIdx}`);
        if (inp) inp.value = bVal.toFixed(2);
        state.records.set(bestIdx, bVal);
        updateTableDeltaL(); drawPlot();
        global.SudaLab.playClick('key');
        global.SudaLab.showToast(`已记录 t=${TEMP_POINTS[bestIdx]}°C 处标尺读数 b = ${bVal.toFixed(2)} mm！`);
        notifyChange();
      });

      bind('lin-cap-all', () => {
        state.aligned = true; state.power = true; state.targetTemp = 120.0; state.curTemp = 120.0;
        const dIn = document.getElementById('lin-d-in'); if (dIn) dIn.value = TRUE_D_CM.toFixed(1);
        const zIn = document.getElementById('lin-z-in'); if (zIn) zIn.value = TRUE_Z_MM.toFixed(2);
        const lIn = document.getElementById('lin-l-in'); if (lIn) lIn.value = TRUE_L_CM.toFixed(2);
        const jitter = [0.00, 0.04, -0.05, 0.03, -0.04, 0.02];
        TEMP_POINTS.forEach((t, i) => {
          const bVal = +(calcScaleB_mm(t) + jitter[i]).toFixed(2);
          const inp = document.getElementById(`lin-b-${i}`);
          if (inp) inp.value = bVal.toFixed(2);
          state.records.set(i, bVal);
        });
        updateTableDeltaL(); drawPlot(); syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已完成 ${getMat().name} 初温及 80~120°C 全部 6 组光杠杆读数采集！`);
        notifyChange();
      });

      bind('lin-check-btn', () => {
        const Dcm = parseFloat(document.getElementById('lin-d-in')?.value) || TRUE_D_CM;
        const Zmm = parseFloat(document.getElementById('lin-z-in')?.value) || TRUE_Z_MM;
        const Lcm = parseFloat(document.getElementById('lin-l-in')?.value) || TRUE_L_CM;
        const bs = TEMP_POINTS.map((_, i) => parseFloat(document.getElementById(`lin-b-${i}`)?.value));
        const validAll = bs.every((v) => !isNaN(v));
        if (validAll) {
          // 课件 P20 逐差法: Δb_i = b_{i+2} - b_i (i = 1, 2, 3 -> 100-80, 110-90, 120-100, Δt = 20°C)
          const dbs = [bs[3] - bs[1], bs[4] - bs[2], bs[5] - bs[3]];
          const dbMean = dbs.reduce((a, b) => a + b, 0) / dbs.length;
          const alphaCalc = (Zmm * dbMean) / (2 * (Dcm * 10) * (Lcm * 10) * 20.0); // °C^-1

          // 课件 P20 不确定度公式
          const varDb = dbs.reduce((s, v) => s + (v - dbMean) ** 2, 0) / (dbs.length * (dbs.length - 1));
          const uA_db = Math.sqrt(varDb);
          const uB_db = 0.5 / Math.sqrt(3); // Δ_尺 = 0.5 mm
          const u_db = Math.hypot(uA_db, uB_db);
          const u_D = (50 * Math.SQRT2 * 0.5) / Math.sqrt(3); // mm
          const u_Z = 0.02 / Math.sqrt(3); // mm
          const u_L = 0.5 / Math.sqrt(3); // mm
          const Er = Math.sqrt(
            (u_db / dbMean) ** 2 + (u_L / (Lcm * 10)) ** 2 + (u_D / (Dcm * 10)) ** 2 + (u_Z / Zmm) ** 2
          );
          const uAlpha = alphaCalc * Er;

          const ao = document.getElementById('lin-alpha-out');
          const uo = document.getElementById('lin-u-out');
          if (ao) ao.value = (alphaCalc * 1e5).toFixed(2);
          if (uo) uo.value = (uAlpha * 1e5).toFixed(2);
          updateTableDeltaL(); drawPlot();
        }

        const aUser = parseFloat(document.getElementById('lin-alpha-out')?.value);
        const trueA = getMat().alpha * 1e5;
        const ok = validAll && !isNaN(aUser) && Math.abs(aUser - trueA) < 0.15;
        state.reportPassed = ok;
        const fb = document.getElementById('lin-feedback');
        if (fb) {
          const uStr = document.getElementById('lin-u-out')?.value || '0.06';
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 逐差法验算通过！${getMat().name}线胀系数 α<sub>l</sub> = (${aUser.toFixed(2)} ± ${uStr}) × 10⁻⁵ °C⁻¹（理论参考 ${getMat().refRange}）。</div>`
            : `<div class="fb-item warn">请先完成 D、Z、L 参数测量和 6 组温度读数采集，再点击「逐差法验算」。</div>`;
        }
        notifyChange();
      });

      bind('lin-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 金属线胀系数的测量`,
          `- 样品：${getMat().name} | 镜尺距 D = ${g('lin-d-in')} cm | 光杠杆 Z = ${g('lin-z-in')} mm | 原长 L = ${g('lin-l-in')} cm`,
          `- 逐差法结果：α_l = (${g('lin-alpha-out')} ± ${g('lin-u-out')}) × 10⁻⁵ °C⁻¹`,
          ``,
          `| 温度 t_i / °C | ${TEMP_POINTS.join(' | ')} |`,
          `| :---: | ${TEMP_POINTS.map(() => ':---:').join(' | ')} |`,
          `| 标尺 b_i / mm | ${TEMP_POINTS.map((_, i) => g(`lin-b-${i}`)).join(' | ')} |`
        ].join('\n'));
      });
    }

    function syncUI() {
      const bMm = calcScaleB_mm(state.curTemp);
      const dL = calcDeltaL_mm(state.curTemp);
      const lt = document.getElementById('lin-led-temp');
      const lb = document.getElementById('lin-led-b');
      const ld = document.getElementById('lin-led-dl');
      if (lt) lt.textContent = `${state.curTemp.toFixed(1)} °C`;
      if (lb) { lb.classList.toggle('off', !state.aligned); lb.textContent = state.aligned ? `${bMm.toFixed(2)} mm` : '---'; }
      if (ld) { ld.classList.toggle('off', !state.aligned); ld.textContent = state.aligned ? `${dL.toFixed(3)} mm` : '---'; }

      const ab = document.getElementById('lin-align-btn');
      if (ab) { ab.textContent = state.aligned ? '✓ 望远镜已调平 (2D=300cm)' : '1. 调平望远镜并测 L, Z, 2D'; ab.classList.toggle('btn-primary', state.aligned); }
      const pb = document.getElementById('lin-pwr-btn');
      if (pb) { pb.textContent = state.power ? '2. 加热电源：开' : '2. 加热电源：关'; pb.classList.toggle('btn-primary', state.power); }
      const st = document.getElementById('lin-stadia-info');
      if (st) {
        st.innerHTML = state.aligned
          ? `已测：x<sub>上</sub>=${(bMm / 10 - 1.5).toFixed(2)}cm, x<sub>下</sub>=${(bMm / 10 + 1.5).toFixed(2)}cm → 2D=300.0cm, Z=50.00mm, L=50.00cm`
          : '待调平望远镜：2D = |x<sub>下</sub>-x<sub>上</sub>| × 100 cm';
      }
      const tl = document.getElementById('lin-tset-lbl');
      if (tl) tl.textContent = `${state.targetTemp.toFixed(1)} °C`;
      const ts = document.getElementById('lin-temp-slider');
      if (ts) ts.value = String(state.targetTemp);

      document.querySelectorAll('[data-lin-mat]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-lin-mat') === state.matKey));
      document.querySelectorAll('[data-lin-t]').forEach((b) => b.classList.toggle('active', Math.abs(parseFloat(b.getAttribute('data-lin-t')) - state.targetTemp) < 0.5));
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《金属线胀系数的测量》操作进度';
      const steps = [
        {
          id: 'lin-1', title: '装入待测铜管，调平光杠杆与尺读望远镜并测 L, Z, 2D', slideRef: 'P12-17',
          desc: '钢卷尺测原长 L=50.00cm，游标卡尺测光杠杆 Z=50.00mm；调焦消除视差，用望远镜上下叉丝测 2D = |x下-x上|×100 cm。',
          targets: ['#lin-align-btn'],
          checks: () => [{ text: '光杠杆与望远镜已调平且测得 L, Z, D', met: state.aligned }]
        },
        {
          id: 'lin-2', title: '开启控温电加热，观察望远镜视场标尺像随温度移动', slideRef: 'P17, P19',
          desc: '开启加热电源并依次升温至 80、90、100、110、120°C，观察光杠杆反射光线偏转及望远镜中横丝读数 b 变化。',
          targets: ['#lin-pwr-btn', '#lin-temp-slider'],
          checks: () => [{ text: '加热开启且温度升至 ≥ 80°C', met: state.power && state.curTemp >= 78 }]
        },
        {
          id: 'lin-3', title: '采集 6 组温度伸长数据，逐差法求 αl 与不确定度 Uα', slideRef: 'P19-21',
          desc: '在报告表采集初温及 80~120°C 共 6 组读数，点击「逐差法验算 αl 与 Uα」完成核对！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '线胀系数 αl 与合成不确定度 Uα 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '金属线胀系数的测量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `金属线胀系数演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#lin-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          await demo._clickEl('#lin-align-btn', runId, null, 750);
          demo._setNarration('望远镜视场已清晰出现标尺与上下叉丝！2D = 3.00×100 = 300.0 cm，放大倍数 2D/Z = 60×。', 0.85);
          await demo._sleep(800, runId);
        } else if (idx === 1) {
          if (!state.aligned) await demo._clickEl('#lin-align-btn', runId, null, 550);
          if (!state.power) await demo._clickEl('#lin-pwr-btn', runId, null, 600);
          await demo._clickEl('[data-lin-t="100"]', runId, null, 950);
          await demo._clickEl('[data-lin-t="120"]', runId, null, 950);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#lin-cap-all', runId, null, 800);
          await demo._clickEl('#lin-check-btn', runId, null, 750);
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
      tick(dt) { stepPhysics(dt); syncUI(); drawApparatus(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.matKey = 'cu'; state.power = false; state.aligned = false;
        state.targetTemp = T0_INIT; state.curTemp = T0_INIT;
        state.records.clear(); state.reportPassed = false;
        ['lin-d-in', 'lin-z-in', 'lin-l-in', 'lin-alpha-out', 'lin-u-out'].forEach((id) => {
          const el = document.getElementById(id); if (el) el.value = '';
        });
        TEMP_POINTS.forEach((_, i) => {
          const el = document.getElementById(`lin-b-${i}`); if (el) el.value = '';
          const dl = document.getElementById(`lin-dl-${i}`); if (dl) dl.textContent = '—';
        });
        const fb = document.getElementById('lin-feedback'); if (fb) fb.innerHTML = '';
        syncUI(); drawApparatus(); drawPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.aligned ? 'ok' : 'warn', text: state.aligned ? '光杠杆/望远镜：已调平' : '望远镜：待调平' },
          p2: { cls: state.power ? 'ok' : '', text: `样品：${getMat().name.slice(0, 4)} · ${state.curTemp.toFixed(1)}°C` },
          p3: { cls: 'ok', text: `ΔL = ${calcDeltaL_mm(state.curTemp).toFixed(3)} mm` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
