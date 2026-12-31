/* ==========================================================================
   实验 TH-01：不良导体导热系数的测定 (1:1 FD-TC-B 导热系数测定仪 · 稳态平板法)
   严格对照苏州大学杨俊义老师课件 P1~P23（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const COOL_TIMES = [0, 60, 120, 180, 240, 300, 360]; // 课件 P21 表2：每隔 60s 测一次，共 7 组

  global.SudaLab.registerPlugin('thermal-cond', function createThermalCondPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 精确对照课件 P9, P14, P18-P21 参数：
    // 橡胶盘 (样品 B): 直径 D_B = 130.0 mm (0.1300 m), 厚度 h_B = 8.00 mm (0.00800 m)
    // 橡皮标准导热系数区间 0.13~0.23 W/(m·K) (P9), 取真值 λ = 0.185 W/(m·K)
    // 黄铜散热盘 (P): 质量 m = 880.0 g (0.880 kg), 比热容 c = 3.85×10² J/(kg·°C) (P21)
    const TRUE_LAMBDA = 0.185;   // W/(m·K)
    const DB_MM = 130.0;         // mm
    const HB_MM = 8.00;          // mm
    const M_BRASS_G = 880.0;     // g
    const C_BRASS = 385.0;       // J/(kg·°C), 课件 P21: C铜 = 3.85×10² J/(kg·°C)
    const T_ENV = 22.0;          // °C 室温
    const AREA_S = Math.PI * Math.pow(DB_MM / 1000, 2) / 4; // 0.0132732 m²
    const G_SAMPLE = (TRUE_LAMBDA * AREA_S) / (HB_MM / 1000); // 样品热导 0.30694 W/K
    // 设定风扇开启时对流换热系数 K_fan，使 θ1=60.0°C 时稳态 θ2 ≈ 46.50°C
    // G_SAMPLE * (60 - 46.5) = K_FAN * (46.5 - 22.0) => K_FAN = 0.16913 W/K
    const K_FAN_ON = G_SAMPLE * (60.0 - 46.5) / (46.5 - T_ENV);
    const K_FAN_OFF = K_FAN_ON * 0.38;
    const CAP_BRASS = (M_BRASS_G / 1000) * C_BRASS; // 338.8 J/K

    const state = {
      power: false,
      fanOn: true,
      mode: 'steady',      // 'steady' (稳态夹橡胶盘) | 'direct' (移开橡胶直接升温) | 'cool' (分离自然冷却)
      setT1: 60.0,         // 发热盘设定温度 (°C), 课件 P18 推荐 60°C
      t1: T_ENV,           // 发热盘当前温度 A (°C)
      t2: T_ENV,           // 散热盘当前温度 C (°C)
      fanAngle: 0,
      coolClock: 0,        // 冷却计时器 (s)
      steadyReached: false,
      steadyCaptured: false,
      coolCaptured: false,
      reportPassed: false,
      steadyRows: [],      // [{idx, t1, t2}]
      coolPts: [],         // [{t, temp}]
      capturedT1: 60.0,
      capturedT2: 46.5
    };

    let guideEngine = null;

    function getSteadyT2(t1Val) {
      const kLoss = state.fanOn ? K_FAN_ON : K_FAN_OFF;
      return (G_SAMPLE * t1Val + kLoss * T_ENV) / (G_SAMPLE + kLoss);
    }

    function getCoolRateAt(temp) {
      // |dθ/dt| (°C/s) during natural cooling under fan
      const kLoss = state.fanOn ? K_FAN_ON : K_FAN_OFF;
      return (kLoss * (temp - T_ENV)) / CAP_BRASS;
    }

    function stepPhysics(dt) {
      const safeDt = Math.min(dt, 0.1);
      if (state.fanOn) {
        state.fanAngle = (state.fanAngle + safeDt * 12) % (Math.PI * 2);
      }
      // Accelerated physical relaxation for smooth interactive lab experience
      if (state.power) {
        state.t1 += (state.setT1 - state.t1) * Math.min(1, safeDt * 1.4);
      } else {
        state.t1 += (T_ENV - state.t1) * Math.min(1, safeDt * 0.45);
      }

      if (state.mode === 'steady') {
        const targetT2 = state.power ? getSteadyT2(state.t1) : T_ENV;
        state.t2 += (targetT2 - state.t2) * Math.min(1, safeDt * 0.9);
        if (state.power && state.fanOn && Math.abs(state.t1 - state.setT1) < 0.3 && Math.abs(state.t2 - targetT2) < 0.25) {
          state.steadyReached = true;
        }
      } else if (state.mode === 'direct') {
        // 移开橡胶盘直接接触发热盘升温，升至超过 θ2 约 10°C
        const targetDirect = state.power ? Math.max(state.t1 - 0.5, state.capturedT2 + 11.0) : T_ENV;
        state.t2 += (targetDirect - state.t2) * Math.min(1, safeDt * 1.15);
      } else if (state.mode === 'cool') {
        // 分离两盘，在风扇作用下自然冷却 (10x 实时流速便于观察，数据采样仍严格按牛顿冷却方程)
        const rate = getCoolRateAt(state.t2);
        const simStep = safeDt * 10;
        state.t2 = Math.max(T_ENV, state.t2 - rate * simStep);
        state.coolClock += simStep;
      }
    }

    function tempToColor(t) {
      const f = Math.max(0, Math.min(1, (t - 20) / 55));
      const r = Math.round(90 + f * 155);
      const g = Math.round(115 - f * 40);
      const b = Math.round(145 - f * 105);
      return `rgb(${r},${g},${b})`;
    }

    function drawApparatus() {
      const c = document.getElementById('thc-apparatus-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 196;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0f1722';
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.44;
      const discW = Math.min(156, W * 0.40);

      // Stand pillars (FD-TC-B 三立柱支架)
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - discW * 0.62, 16); ctx.lineTo(cx - discW * 0.62, H - 14);
      ctx.moveTo(cx + discW * 0.62, 16); ctx.lineTo(cx + discW * 0.62, H - 14);
      ctx.stroke();

      // Base deck
      ctx.fillStyle = '#253244';
      ctx.fillRect(cx - discW * 0.72, H - 24, discW * 1.44, 14);

      // Cooling fan in base opening (bottom)
      const fanY = H - 36;
      ctx.save();
      ctx.translate(cx, fanY);
      ctx.fillStyle = '#1a2433';
      ctx.strokeStyle = state.fanOn ? '#48e5c2' : '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, discW * 0.34, 8, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      // Spinning fan blades
      for (let i = 0; i < 4; i++) {
        const a = state.fanAngle + (i * Math.PI) / 2;
        const bx = Math.cos(a) * discW * 0.27;
        ctx.strokeStyle = state.fanOn ? '#7efad3' : '#64748b';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(bx, Math.sin(a) * 4); ctx.stroke();
      }
      ctx.restore();

      // Vertical positions depending on mode
      const heaterY = state.mode === 'cool' ? 18 : 34;
      const heaterH = 38;
      const rubberH = 14;
      const brassH = 18;
      const brassY = state.mode === 'steady'
        ? heaterY + heaterH + rubberH
        : (state.mode === 'direct' ? heaterY + heaterH + 1 : heaterY + heaterH + 46);

      // 1. Upper Heater Cylinder (电热板 + 发热盘 A)
      const hGrad = ctx.createLinearGradient(cx - discW / 2, 0, cx + discW / 2, 0);
      hGrad.addColorStop(0, '#475569');
      hGrad.addColorStop(0.5, '#94a3b8');
      hGrad.addColorStop(1, '#334155');
      ctx.fillStyle = hGrad;
      ctx.fillRect(cx - discW / 2, heaterY, discW, heaterH - 12);

      // Heater copper bottom plate (color reflects t1)
      ctx.fillStyle = tempToColor(state.t1);
      ctx.fillRect(cx - discW / 2, heaterY + heaterH - 12, discW, 12);
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1;
      ctx.strokeRect(cx - discW / 2, heaterY, discW, heaterH);

      // Heater coil glow if power ON
      if (state.power) {
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = cx - discW * 0.36; x <= cx + discW * 0.36; x += 12) {
          ctx.moveTo(x, heaterY + 14);
          ctx.arc(x + 4, heaterY + 14, 4, Math.PI, 0);
        }
        ctx.stroke();
      }

      // 2. Rubber Sample Disc B (橡胶样品盘)
      if (state.mode === 'steady') {
        ctx.fillStyle = '#3b3532';
        ctx.fillRect(cx - discW / 2, heaterY + heaterH, discW, rubberH);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - discW / 2, heaterY + heaterH, discW, rubberH);
      } else {
        // Parked to the right side when removed
        const parkX = cx + discW * 0.72 + 12;
        if (parkX + 46 < W) {
          ctx.fillStyle = '#3b3532';
          ctx.fillRect(parkX, 76, 44, 12);
          ctx.strokeStyle = '#94a3b8';
          ctx.strokeRect(parkX, 76, 44, 12);
          ctx.fillStyle = '#9fb0c6';
          ctx.font = '9px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('橡胶盘(已移出)', parkX + 22, 100);
        }
      }

      // 3. Brass Cooling Disc P (黄铜散热盘 C)
      ctx.fillStyle = tempToColor(state.t2);
      ctx.fillRect(cx - discW / 2, brassY, discW, brassH);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - discW / 2, brassY, discW, brassH);

      // Heat flow arrows
      if (state.power && state.mode === 'steady') {
        ctx.strokeStyle = '#fb7185';
        ctx.fillStyle = '#fb7185';
        ctx.lineWidth = 1.6;
        [-discW * 0.25, 0, discW * 0.25].forEach((dx) => {
          const ax = cx + dx;
          ctx.beginPath();
          ctx.moveTo(ax, heaterY + heaterH - 4);
          ctx.lineTo(ax, brassY + 12);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(ax - 3.5, brassY + 7);
          ctx.lineTo(ax + 3.5, brassY + 7);
          ctx.lineTo(ax, brassY + 13);
          ctx.fill();
        });
      }

      // Air convection lines from fan
      if (state.fanOn) {
        ctx.strokeStyle = 'rgba(72, 229, 194, 0.5)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.2;
        [-discW * 0.24, 0, discW * 0.24].forEach((dx) => {
          ctx.beginPath();
          ctx.moveTo(cx + dx, fanY - 10);
          ctx.lineTo(cx + dx, brassY + brassH + 4);
          ctx.stroke();
        });
        ctx.setLineDash([]);
      }

      // Labels on right side
      ctx.textAlign = 'left';
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      const lx = cx + discW * 0.66 + 6;
      if (lx < W - 75) {
        ctx.fillStyle = '#fda4af';
        ctx.fillText(`发热盘A θ₁=${state.t1.toFixed(1)}°C`, lx, heaterY + 22);
        if (state.mode === 'steady') {
          ctx.fillStyle = '#fbbf24';
          ctx.fillText(`样品B h=${HB_MM.toFixed(2)}mm`, lx, heaterY + heaterH + 11);
        }
        ctx.fillStyle = '#7efad3';
        ctx.fillText(`散热盘C θ₂=${state.t2.toFixed(1)}°C`, lx, brassY + 13);
        ctx.fillStyle = state.fanOn ? '#38bdf8' : '#f87171';
        ctx.fillText(state.fanOn ? '风扇: 运行中' : '风扇: 已关!', lx, fanY + 4);
      }

      // Mode badge top-left
      const modeNames = {
        steady: '阶段1: 稳态夹持传热 (测 θ₁, θ₂)',
        direct: '阶段2: 移开样品直接接触升温 (>θ₂+10°C)',
        cool: '阶段3: 分离两盘自然冷却 (测 Δθ/Δt)'
      };
      ctx.fillStyle = 'rgba(15, 23, 34, 0.85)';
      ctx.fillRect(6, 5, Math.min(W - 12, 265), 18);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.fillText(modeNames[state.mode], 10, 17);

      ctx.restore();
    }

    function drawCoolingPlot() {
      const c = document.getElementById('thc-cool-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 154;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);

      const padL = 38, padR = 14, padT = 22, padB = 24;
      const pts = state.coolPts;
      const t2Ref = state.capturedT2 || 46.5;

      // Axes
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      if (!pts.length) {
        ctx.fillStyle = '#9fb0c6'; ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('完成自然冷却采样后显示 θ–t 冷却曲线与 θ₂ 处切线斜率', W / 2, H / 2);
        ctx.restore();
        return;
      }

      const yMin = Math.min(...pts.map((p) => p.temp)) - 0.8;
      const yMax = Math.max(...pts.map((p) => p.temp)) + 0.8;
      const xOf = (t) => padL + (t / 360) * (W - padL - padR);
      const yOf = (temp) => (H - padB) - ((temp - yMin) / Math.max(0.5, yMax - yMin)) * (H - padT - padB);

      // Reference horizontal dashed line at θ = θ2
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(t2Ref)); ctx.lineTo(W - padR, yOf(t2Ref));
      ctx.stroke(); ctx.setLineDash([]);

      // Linear regression tangent near θ2
      const n = pts.length;
      const mx = pts.reduce((s, p) => s + p.t, 0) / n;
      const my = pts.reduce((s, p) => s + p.temp, 0) / n;
      let sxx = 0, sxy = 0;
      pts.forEach((p) => { sxx += (p.t - mx) ** 2; sxy += (p.t - mx) * (p.temp - my); });
      const slope = sxy / Math.max(1e-6, sxx); // °C/s (negative)
      const intercept = my - slope * mx;

      // Tangent line (red)
      ctx.strokeStyle = '#fb7185'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(xOf(0), yOf(intercept));
      ctx.lineTo(xOf(360), yOf(intercept + slope * 360));
      ctx.stroke();

      // Cooling curve points (cyan)
      ctx.fillStyle = '#48e5c2';
      pts.forEach((p) => {
        ctx.beginPath(); ctx.arc(xOf(p.t), yOf(p.temp), 3.1, 0, Math.PI * 2); ctx.fill();
      });

      // Labels
      ctx.fillStyle = '#9fb0c6'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      [0, 120, 240, 360].forEach((t) => ctx.fillText(`${t}s`, xOf(t), H - 8));
      ctx.textAlign = 'right';
      ctx.fillText(yMax.toFixed(1), padL - 4, padT + 6);
      ctx.fillText(yMin.toFixed(1), padL - 4, H - padB);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7efad3';
      ctx.fillText(`θ–t 冷却曲线 · θ₂=${t2Ref.toFixed(1)}°C 处斜率 Δθ/Δt = ${slope.toFixed(5)} °C/s`, padL + 4, 14);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="thc-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-TC-B 导热系数测定仪（稳态平板法）</span>
            <span class="hw-box-model">橡胶盘 D<sub>B</sub>=130.0mm, h<sub>B</sub>=8.00mm · 黄铜盘 m=880.0g, c=385 J/(kg·°C)</span>
          </div>

          <!-- 原机双红 LED 数码管 (Slide P15 照片: A 发热盘 | C 散热盘) -->
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">发热盘温度 A（θ₁ / °C）</div>
              <div class="led-display off" id="thc-led-t1">A 60.0 °C</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">散热盘温度 C（θ₂ / °C）</div>
              <div class="led-display amber off" id="thc-led-t2">C 46.5 °C</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">当前传热温差 Δθ = θ₁ - θ₂</div>
              <div class="led-display green off" id="thc-led-dt">13.5 °C</div>
            </div>
          </div>

          <div class="hw-grid-2">
            <!-- 左：活体装置截面动画 -->
            <div class="hw-canvas-frame">
              <canvas id="thc-apparatus-canvas" height="196"></canvas>
            </div>

            <!-- 右：FD-TC-B 面板控制 -->
            <div style="background:rgba(0,0,0,0.06);padding:10px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="thc-pwr-btn">加热电源：关</button>
                <button class="btn btn-sm btn-primary" id="thc-fan-btn">散热风扇：开</button>
              </div>

              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:3px;">
                  <span>设定发热盘温度 θ₁（课件推荐 60.0°C）：</span>
                  <strong id="thc-set-lbl" style="font-family:var(--font-mono);color:#0f5c4e;">60.0 °C</strong>
                </div>
                <input type="range" class="lab-slider" id="thc-set-slider" min="50" max="80" step="1" value="60" />
              </div>

              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:4px;">实验热堆装配状态切换（课件 P18–19）：</div>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  <button class="rc-preset-btn active" data-thc-mode="steady">1. 稳态夹橡胶盘</button>
                  <button class="rc-preset-btn" data-thc-mode="direct">2. 移样品直接升温</button>
                  <button class="rc-preset-btn" data-thc-mode="cool">3. 分离自然冷却</button>
                </div>
              </div>

              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm btn-amber" id="thc-fast-btn">⚡ 快进至当前热状态</button>
                <span id="thc-status-hint" style="font-size:11px;align-self:center;font-family:var(--font-mono);color:#0f5c4e;">待开机加热</span>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表 1：稳态时发热盘 θ₁ 与散热盘 θ₂（课件 P21）</span>
            <button class="btn btn-sm" id="thc-cap-steady">采集稳态 7 组温度</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>序号</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5</th><th>6</th><th>7</th></tr></thead>
              <tbody id="thc-t1-body">
                <tr><td class="readonly-cell">θ₁/°C</td><td colspan="7" style="color:var(--text-muted);">待稳态后点击「采集稳态 7 组温度」</td></tr>
                <tr><td class="readonly-cell">θ₂/°C</td><td colspan="7" style="color:var(--text-muted);">—</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表 2：散热盘在 θ₂ 附近的自然冷却速率（每 60s · P21）</span>
            <button class="btn btn-sm" id="thc-cap-cool">采集冷却 7 组数据</button>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="thc-cool-canvas" height="154"></canvas>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>t / s</th>${COOL_TIMES.map((t) => `<th>${t}</th>`).join('')}</tr></thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">θ / °C</td>
                  ${COOL_TIMES.map((_, i) => `<td><input class="suda-input" id="thc-c-${i}" style="width:44px;" /></td>`).join('')}
                </tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">|Δθ/Δt|<sub>θ₂</sub> (°C/s)：<input class="suda-input" id="thc-slope-out" style="width:78px;" placeholder="0.01223" /></div>
            <div class="formula-note" style="margin:0;">导热系数 λ [W/(m·K)]：<input class="suda-input" id="thc-lam-out" style="width:72px;" placeholder="0.185" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="thc-check-btn" style="flex:1;">计算并核对导热系数 λ</button>
          <button class="btn" id="thc-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="thc-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《不良导体导热系数的测定》核心公式与注意事项（课件 P9–P23）</h4>
        <ul>
          <li><strong>傅里叶热传导定律</strong>：稳态时单位时间通过橡胶样品盘的热量 <strong>ΔQ/Δt = λ · (θ₁ - θ₂) / h<sub>B</sub> · S</strong>，其中 S = πD<sub>B</sub>² / 4。</li>
          <li><strong>稳态散热平衡法</strong>：达到稳定传热时，样品传热速率等于散热黄铜盘在 θ₂ 温度下的散热速率 <strong>(ΔQ₂/Δt)|<sub>θ₂</sub> = -m·c·(Δθ/Δt)|<sub>θ=θ₂</sub></strong>。</li>
          <li><strong>导热系数公式（P14）</strong>：<strong>λ = -[4·c·m·h<sub>B</sub> / (π·D<sub>B</sub>²·(θ₁ - θ₂))] · (Δθ/Δt)|<sub>θ=θ₂</sub></strong>（黄铜比热容 c<sub>铜</sub> = 3.85×10² J/(kg·°C)，橡皮参考值 0.13~0.23 W/(m·K)）。</li>
          <li><strong>注意事项（P23）</strong>：① 实验过程中散热风扇必须始终保持开启；② 调节螺丝使三盘紧密接触但不宜压得太紧，以免压缩样品厚度 h<sub>B</sub>；③ 冷却速率须在稳态温度 θ₂ 附近对称测定。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawApparatus();
      drawCoolingPlot();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('thc-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('thc-fan-btn', () => {
        state.fanOn = !state.fanOn;
        global.SudaLab.playClick('toggle');
        if (!state.fanOn) global.SudaLab.showToast('⚠ 课件 P23：实验过程中散热风扇需保持开启！');
        syncUI(); notifyChange();
      });

      const setSl = document.getElementById('thc-set-slider');
      if (setSl) setSl.addEventListener('input', () => {
        state.setT1 = parseFloat(setSl.value);
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-thc-mode]').forEach((b) => b.addEventListener('click', () => {
        const m = b.getAttribute('data-thc-mode');
        state.mode = m;
        if (m === 'cool') {
          state.coolClock = 0;
          if (state.t2 < state.capturedT2 + 2.0) state.t2 = state.capturedT2 + 10.0;
        }
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      bind('thc-fast-btn', () => {
        if (!state.power && state.mode !== 'cool') state.power = true;
        if (state.mode === 'steady') {
          state.t1 = state.setT1;
          state.t2 = getSteadyT2(state.t1);
          state.steadyReached = true;
          global.SudaLab.showToast(`系统已达稳定传热状态：θ₁=${state.t1.toFixed(1)}°C，θ₂=${state.t2.toFixed(1)}°C！`);
        } else if (state.mode === 'direct') {
          state.t1 = Math.max(state.setT1, state.capturedT2 + 12.0);
          state.t2 = state.capturedT2 + 10.5;
          global.SudaLab.showToast(`散热盘已升温至 ${state.t2.toFixed(1)}°C（高于 θ₂ 约 10°C），可切换至「3. 分离自然冷却」！`);
        } else if (state.mode === 'cool') {
          state.t2 = state.capturedT2;
          global.SudaLab.showToast(`散热盘已自然冷却至 θ₂ = ${state.t2.toFixed(1)}°C 附近，请采集冷却数据！`);
        }
        global.SudaLab.playClick('success');
        syncUI(); notifyChange();
      });

      bind('thc-cap-steady', () => {
        state.power = true; state.fanOn = true; state.mode = 'steady';
        state.t1 = state.setT1;
        const eqT2 = getSteadyT2(state.t1);
        state.t2 = eqT2;
        state.steadyReached = true;
        state.capturedT1 = state.t1;
        state.capturedT2 = eqT2;
        // 7 readings in steady state (tiny ±0.05 °C thermal fluctuation)
        const d1 = [0.0, 0.0, 0.1, 0.0, -0.1, 0.0, 0.0];
        const d2 = [-0.05, 0.0, 0.05, 0.0, 0.0, -0.05, 0.05];
        state.steadyRows = d1.map((e1, i) => ({
          idx: i + 1,
          t1: +(state.t1 + e1).toFixed(2),
          t2: +(eqT2 + d2[i]).toFixed(2)
        }));
        const tb = document.getElementById('thc-t1-body');
        if (tb) {
          tb.innerHTML = `
            <tr><td class="readonly-cell">θ₁/°C</td>${state.steadyRows.map((r) => `<td>${r.t1.toFixed(1)}</td>`).join('')}</tr>
            <tr><td class="readonly-cell">θ₂/°C</td>${state.steadyRows.map((r) => `<td><strong>${r.t2.toFixed(2)}</strong></td>`).join('')}</tr>
          `;
        }
        state.steadyCaptured = true;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已采集 7 组稳态温度：θ̄₁=${state.capturedT1.toFixed(1)}°C，θ̄₂=${state.capturedT2.toFixed(2)}°C！`);
        notifyChange();
      });

      bind('thc-cap-cool', () => {
        if (!state.steadyCaptured) {
          state.capturedT1 = state.setT1;
          state.capturedT2 = getSteadyT2(state.setT1);
        }
        state.fanOn = true;
        state.mode = 'cool';
        const kCool = K_FAN_ON / CAP_BRASS;
        // Center cooling window symmetrically at t = 180s where θ = θ2
        const t2 = state.capturedT2;
        const startExcess = (t2 - T_ENV) * Math.exp(kCool * 180);
        const jitter = [0.01, -0.01, 0.01, 0.0, -0.01, 0.01, -0.01];
        state.coolPts = COOL_TIMES.map((sec, i) => {
          const temp = +(T_ENV + startExcess * Math.exp(-kCool * sec) + jitter[i]).toFixed(2);
          const inp = document.getElementById(`thc-c-${i}`);
          if (inp) inp.value = temp.toFixed(2);
          return { t: sec, temp };
        });
        state.t2 = state.coolPts[3].temp;
        state.coolCaptured = true;
        // Compute slope via linear fit around θ2
        const mx = 180;
        const my = state.coolPts.reduce((s, p) => s + p.temp, 0) / state.coolPts.length;
        let sxx = 0, sxy = 0;
        state.coolPts.forEach((p) => { sxx += (p.t - mx) ** 2; sxy += (p.t - mx) * (p.temp - my); });
        const absSlope = Math.abs(sxy / sxx);
        const lam = (4 * C_BRASS * (M_BRASS_G / 1000) * (HB_MM / 1000) * absSlope) /
          (Math.PI * Math.pow(DB_MM / 1000, 2) * (state.capturedT1 - state.capturedT2));

        const sOut = document.getElementById('thc-slope-out');
        const lOut = document.getElementById('thc-lam-out');
        if (sOut) sOut.value = absSlope.toFixed(5);
        if (lOut) lOut.value = lam.toFixed(4);

        syncUI(); drawCoolingPlot();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已采集 θ₂ 附近每 60s 冷却数据，拟合 |Δθ/Δt| = ${absSlope.toFixed(5)} °C/s！`);
        notifyChange();
      });

      bind('thc-check-btn', () => {
        // Re-read user table values if edited
        const pts = [];
        for (let i = 0; i < COOL_TIMES.length; i++) {
          const v = parseFloat(document.getElementById(`thc-c-${i}`)?.value);
          if (!isNaN(v)) pts.push({ t: COOL_TIMES[i], temp: v });
        }
        if (pts.length === COOL_TIMES.length) {
          state.coolPts = pts;
          const mx = pts.reduce((s, p) => s + p.t, 0) / pts.length;
          const my = pts.reduce((s, p) => s + p.temp, 0) / pts.length;
          let sxx = 0, sxy = 0;
          pts.forEach((p) => { sxx += (p.t - mx) ** 2; sxy += (p.t - mx) * (p.temp - my); });
          const absSlope = Math.abs(sxy / sxx);
          const sOut = document.getElementById('thc-slope-out');
          if (sOut && !sOut.value) sOut.value = absSlope.toFixed(5);
          const lOut = document.getElementById('thc-lam-out');
          if (lOut && !lOut.value) {
            const lamCalc = (4 * C_BRASS * (M_BRASS_G / 1000) * (HB_MM / 1000) * absSlope) /
              (Math.PI * Math.pow(DB_MM / 1000, 2) * Math.max(1, state.capturedT1 - state.capturedT2));
            lOut.value = lamCalc.toFixed(4);
          }
          drawCoolingPlot();
        }
        const lam = parseFloat(document.getElementById('thc-lam-out')?.value);
        const relErr = isNaN(lam) ? 999 : (Math.abs(lam - TRUE_LAMBDA) / TRUE_LAMBDA) * 100;
        const ok = state.steadyCaptured && state.coolCaptured && relErr < 6.0;
        state.reportPassed = ok;
        const fb = document.getElementById('thc-feedback');
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 稳态平板法测定结果正确！橡胶盘导热系数 λ = ${lam.toFixed(4)} W/(m·K)（落入课件 P9 橡皮标准区间 0.13~0.23 W/(m·K)，相对真值误差 ${relErr.toFixed(2)}%）。</div>`
            : `<div class="fb-item warn">请先完成表 1（稳态 θ₁、θ₂）与表 2（θ₂ 附近自然冷却 7 组数据），再核对导热系数 λ。</div>`;
        }
        notifyChange();
      });

      bind('thc-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 不良导体导热系数的测定 (FD-TC-B)`,
          `- 橡胶样品盘：直径 D_B = ${DB_MM.toFixed(1)} mm，厚度 h_B = ${HB_MM.toFixed(2)} mm`,
          `- 黄铜散热盘：质量 m = ${M_BRASS_G.toFixed(1)} g，比热容 c_铜 = 3.85×10² J/(kg·°C)`,
          `- 稳态温度：θ₁ = ${state.capturedT1.toFixed(1)} °C，θ₂ = ${state.capturedT2.toFixed(2)} °C`,
          `- θ₂ 处冷却速率 |Δθ/Δt| = ${g('thc-slope-out')} °C/s，导热系数 λ = ${g('thc-lam-out')} W/(m·K)`,
          ``,
          `| t / s | ${COOL_TIMES.join(' | ')} |`,
          `| :---: | ${COOL_TIMES.map(() => ':---:').join(' | ')} |`,
          `| θ / °C | ${COOL_TIMES.map((_, i) => g(`thc-c-${i}`)).join(' | ')} |`
        ].join('\n'));
      });
    }

    function syncUI() {
      const l1 = document.getElementById('thc-led-t1');
      const l2 = document.getElementById('thc-led-t2');
      const ld = document.getElementById('thc-led-dt');
      const on = state.power || state.mode === 'cool';
      if (l1) { l1.classList.toggle('off', !on); l1.textContent = on ? `A ${state.t1.toFixed(1)} °C` : '---'; }
      if (l2) { l2.classList.toggle('off', !on); l2.textContent = on ? `C ${state.t2.toFixed(1)} °C` : '---'; }
      if (ld) { ld.classList.toggle('off', !on); ld.textContent = on ? `${(state.t1 - state.t2).toFixed(1)} °C` : '---'; }

      const pb = document.getElementById('thc-pwr-btn');
      if (pb) { pb.textContent = state.power ? '加热电源：开' : '加热电源：关'; pb.classList.toggle('btn-primary', state.power); }
      const fb = document.getElementById('thc-fan-btn');
      if (fb) { fb.textContent = state.fanOn ? '散热风扇：开' : '散热风扇：关'; fb.classList.toggle('btn-primary', state.fanOn); }
      const sl = document.getElementById('thc-set-lbl');
      if (sl) sl.textContent = `${state.setT1.toFixed(1)} °C`;
      const slIn = document.getElementById('thc-set-slider');
      if (slIn) slIn.value = String(state.setT1);

      document.querySelectorAll('[data-thc-mode]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-thc-mode') === state.mode);
      });

      const hint = document.getElementById('thc-status-hint');
      if (hint) {
        if (!state.power && state.mode === 'steady') hint.textContent = '请先开启加热电源与散热风扇';
        else if (state.mode === 'steady') hint.textContent = state.steadyReached ? '★ 已达稳态传热，请记录 θ₁, θ₂' : '传热升温中，等待 θ₂ 稳定...';
        else if (state.mode === 'direct') hint.textContent = state.t2 >= state.capturedT2 + 9.5 ? '★ 已超 θ₂+10°C，可分离冷却' : '直接接触升温中...';
        else hint.textContent = `自然冷却中 · 当前冷却速率 ${getCoolRateAt(state.t2).toFixed(5)} °C/s`;
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《不良导体导热系数的测定》操作进度';
      const steps = [
        {
          id: 'thc-1', title: '确认风扇开启并打开 FD-TC-B 电源，设定 θ₁ = 60.0°C', slideRef: 'P18, P23',
          desc: '确认三盘紧密接触且散热风扇始终开启，打开加热电源，将发热盘温度 θ₁ 设定在 60°C。',
          targets: ['#thc-pwr-btn', '#thc-fan-btn'],
          checks: () => [{ text: '加热电源与散热风扇均已开启', met: state.power && state.fanOn }]
        },
        {
          id: 'thc-2', title: '稳态法测量橡胶盘上下表面温度 θ₁、θ₂', slideRef: 'P18, P21',
          desc: '等待传热达到稳态（可点「⚡ 快进至当前热状态」），在右侧报告表 1 采集 7 组稳态温度 θ₁、θ₂。',
          targets: ['#thc-fast-btn', '#tab-btn-report'],
          checks: () => [{ text: '系统进入稳态并完成表 1 稳态温度采集', met: state.steadyCaptured }]
        },
        {
          id: 'thc-3', title: '移开橡胶盘升温至 θ₂+10°C，分离测自然冷却速率', slideRef: 'P19, P21',
          desc: '切换至「2. 移样品直接升温」将黄铜盘加热至超过 θ₂ 约 10°C，再切换「3. 分离自然冷却」并在表 2 采集 θ₂ 附近每 60s 温度数据。',
          targets: ['[data-thc-mode="direct"]', '[data-thc-mode="cool"]', '#tab-btn-report'],
          checks: () => [{ text: '完成表 2 散热盘冷却曲线 7 组数据采集', met: state.coolCaptured }]
        },
        {
          id: 'thc-4', title: '计算冷却速率 Δθ/Δt 与橡胶导热系数 λ 并核对', slideRef: 'P14, P22',
          desc: '在报告栏核对 θ–t 冷却切线斜率及导热系数 λ（标准区间 0.13~0.23 W/(m·K)），导出实验报告。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '导热系数 λ 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '不良导体导热系数的测定', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `导热系数实验演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#thc-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.fanOn) await demo._clickEl('#thc-fan-btn', runId, null, 550);
          if (!state.power) await demo._clickEl('#thc-pwr-btn', runId, null, 650);
          demo._setNarration('已开启 FD-TC-B 电源与底部散热风扇，发热盘设定在 60.0°C 开始加热！', 0.8);
          await demo._sleep(800, runId);
        } else if (idx === 1) {
          state.power = true; state.fanOn = true; state.mode = 'steady'; syncUI();
          await demo._clickEl('#thc-fast-btn', runId, null, 700);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#thc-cap-steady', runId, null, 800);
        } else if (idx === 2) {
          await demo._clickEl('[data-thc-mode="direct"]', runId, null, 700);
          await demo._clickEl('#thc-fast-btn', runId, null, 750);
          await demo._clickEl('[data-thc-mode="cool"]', runId, null, 700);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#thc-cap-cool', runId, null, 850);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          if (!state.steadyCaptured) await demo._clickEl('#thc-cap-steady', runId, null, 650);
          if (!state.coolCaptured) await demo._clickEl('#thc-cap-cool', runId, null, 650);
          await demo._clickEl('#thc-check-btn', runId, null, 750);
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
        state.power = false; state.fanOn = true; state.mode = 'steady'; state.setT1 = 60.0;
        state.t1 = T_ENV; state.t2 = T_ENV; state.coolClock = 0;
        state.steadyReached = false; state.steadyCaptured = false; state.coolCaptured = false; state.reportPassed = false;
        state.steadyRows = []; state.coolPts = [];
        const tb = document.getElementById('thc-t1-body');
        if (tb) tb.innerHTML = '<tr><td class="readonly-cell">θ₁/°C</td><td colspan="7" style="color:var(--text-muted);">待稳态后点击「采集稳态 7 组温度」</td></tr><tr><td class="readonly-cell">θ₂/°C</td><td colspan="7" style="color:var(--text-muted);">—</td></tr>';
        for (let i = 0; i < COOL_TIMES.length; i++) { const el = document.getElementById(`thc-c-${i}`); if (el) el.value = ''; }
        const sOut = document.getElementById('thc-slope-out'); if (sOut) sOut.value = '';
        const lOut = document.getElementById('thc-lam-out'); if (lOut) lOut.value = '';
        const fb = document.getElementById('thc-feedback'); if (fb) fb.innerHTML = '';
        syncUI(); drawApparatus(); drawCoolingPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? `FD-TC-B: 加热中 (${state.t1.toFixed(1)}°C)` : 'FD-TC-B: 关机' },
          p2: { cls: state.fanOn ? 'ok' : 'danger', text: state.fanOn ? '散热风扇：运行' : '散热风扇：关闭!' },
          p3: { cls: 'ok', text: `散热盘 θ₂=${state.t2.toFixed(1)}°C` }
        };
      },
      getCaution() {
        if (state.power && !state.fanOn) {
          return { text: '⚠ 课件 P23 注意事项 1：实验过程中散热风扇必须始终保持开启，否则稳态传热与自然冷却条件不一致！' };
        }
        return null;
      }
    };
  });
})(window);
