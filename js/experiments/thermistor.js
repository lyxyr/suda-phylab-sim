/* ==========================================================================
   实验 TH-04：热敏电阻温度计 (1:1 非平衡电桥 + 3×ZX21A电阻箱 + 替代法测 NTC 阻温特性)
   严格对照苏州大学叶超老师课件 P1~P15（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const TEMP_LIST = [70, 65, 60, 55, 50, 45, 40, 35, 30, 25]; // 课件 P13, P15：热水自然冷却每隔 5°C 测一组，共 10 组

  global.SudaLab.registerPlugin('thermistor', function createThermistorPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P6, P10, P12-P15 参数：
    // 桥压 U = 5.0 V, R1 = 1000 Ω, R2 = 1000 Ω, 数字多用电表 μA 挡等效内阻+限流 Rm = 2000 Ω
    // NTC 热敏电阻经验公式 R_T = a · exp(b / T) (T 为热力学温度 K):
    // 设定材料常数 b = 3150.0 K, 25.0°C (298.15 K) 时 R_T = 800.0 Ω => a = 0.020573 Ω
    // 室温下限校准: t1 = 25.0°C 时调 R3 = 800.0 Ω 使电桥平衡 I = 0.0 μA；70°C 时 R_T = 201.6 Ω, I = 529.5 μA
    const U_BRIDGE = 5.0;
    const R1 = 1000.0;
    const R2 = 1000.0;
    const RM_EQUIV = 2000.0;
    const TRUE_B = 3150.0;                                // K
    const R_AT_25 = 800.0;                                // Ω
    const TRUE_A = R_AT_25 / Math.exp(TRUE_B / 298.15);   // 0.020573 Ω
    const ROOM_AIR_TEMP = 25.4;                           // 课件 P14 测实验室室温
    const PALM_TEMP = 34.8;                               // 课件 P14 测手心皮肤温度

    const state = {
      power: false,
      s2Mode: 'rt',         // 'rt' (接热敏电阻 RT) | 'sub' (接替代电阻箱 R代)
      probeEnv: 'room',     // 'room' (25°C室温烧杯) | 'bath' (热水自然冷却烧杯) | 'air' (实验室空气) | 'palm' (手心皮肤)
      bathTemp: 70.0,       // 烧杯水温 (°C)
      r3: 1000.0,           // 平衡桥臂 ZX21A 电阻箱 R3 (Ω), 需在 25°C 调至 800.0 Ω
      rSub: 800.0,          // 替代法 ZX21A 电阻箱 R代 (Ω)
      plotMode: 'ln',       // 'ln' (ln RT vs 1/T 拟合) | 'cal' (t-I 定标与 RT-t 曲线)
      calibratedZero: false,
      subTested: false,
      palmMeasured: false,
      records: new Map(),   // tempC -> { I_uA, R_ohm }
      steamPhase: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function getCurrentTempC() {
      if (state.probeEnv === 'room') return 25.0;
      if (state.probeEnv === 'air') return ROOM_AIR_TEMP;
      if (state.probeEnv === 'palm') return PALM_TEMP;
      return state.bathTemp;
    }

    function calcRT(tempC) {
      return TRUE_A * Math.exp(TRUE_B / (tempC + 273.15));
    }

    function calcBridgeCurrent_uA(rx) {
      if (!state.power) return 0;
      // Thevenin equivalent of Wheatstone bridge with upper-left Rx, lower-left R2, upper-right R3, lower-right R1
      const vL = U_BRIDGE * (R2 / (rx + R2));
      const vR = U_BRIDGE * (R1 / (state.r3 + R1));
      const rTh = (rx * R2) / (rx + R2) + (state.r3 * R1) / (state.r3 + R1);
      const iA = (vL - vR) / (rTh + RM_EQUIV);
      return iA * 1e6; // μA
    }

    function getMeterCurrent_uA() {
      const rx = state.s2Mode === 'rt' ? calcRT(getCurrentTempC()) : state.rSub;
      return calcBridgeCurrent_uA(rx);
    }

    function fitLnR() {
      const pts = [];
      TEMP_LIST.forEach((t) => {
        const rec = state.records.get(t);
        if (rec && rec.R_ohm > 0) {
          pts.push([1 / (t + 273.15), Math.log(rec.R_ohm), t, rec.I_uA, rec.R_ohm]);
        }
      });
      if (pts.length < 3) return null;
      const n = pts.length;
      const mx = pts.reduce((s, p) => s + p[0], 0) / n;
      const my = pts.reduce((s, p) => s + p[1], 0) / n;
      let sxx = 0, syy = 0, sxy = 0;
      pts.forEach((p) => {
        const dx = p[0] - mx, dy = p[1] - my;
        sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
      });
      const bFit = sxy / Math.max(1e-18, sxx);
      const lnAFit = my - bFit * mx;
      const aFit = Math.exp(lnAFit);
      const corrR = sxy / Math.sqrt(Math.max(1e-18, sxx * syy));
      return { pts, aFit, bFit, lnAFit, corrR };
    }

    function drawApparatus() {
      const c = document.getElementById('thm-apparatus-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 400, H = 192;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1722'; ctx.fillRect(0, 0, W, H);

      const curT = getCurrentTempC();
      const curI = getMeterCurrent_uA();

      // 1. Left: Unbalanced Wheatstone Bridge Schematic (课件 P7 & P12)
      const bx = W * 0.30, by = H * 0.50, sz = 52;
      const top = [bx, by - sz], bot = [bx, by + sz], lft = [bx - sz, by], rgt = [bx + sz, by];

      ctx.strokeStyle = state.power ? '#64748b' : '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(...top); ctx.lineTo(...lft); ctx.lineTo(...bot); ctx.lineTo(...rgt); ctx.closePath();
      ctx.stroke();

      // Horizontal galvanometer / μA branch
      const hasI = state.power && Math.abs(curI) > 1.5;
      ctx.strokeStyle = hasI ? '#48e5c2' : '#475569';
      ctx.lineWidth = hasI ? 2.4 : 1.5;
      ctx.beginPath(); ctx.moveTo(...lft); ctx.lineTo(...rgt); ctx.stroke();

      // Center Digital Multimeter μA circle
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(bx, by, 17, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hasI ? '#48e5c2' : '#94a3b8'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.fillStyle = hasI ? '#7efad3' : '#94a3b8';
      ctx.font = '700 9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      ctx.fillText('μA', bx, by - 1);
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillText(state.power ? `${curI.toFixed(0)}` : 'OFF', bx, by + 10);

      // Arm labels
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillStyle = state.s2Mode === 'rt' ? '#fb7185' : '#fbbf24';
      ctx.textAlign = 'right';
      ctx.fillText(state.s2Mode === 'rt' ? `R_T=${calcRT(curT).toFixed(1)}Ω` : `R代=${state.rSub.toFixed(1)}Ω`, bx - sz * 0.56, by - sz * 0.56);
      ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
      ctx.fillText(`R₃=${state.r3.toFixed(1)}Ω`, bx + sz * 0.56, by - sz * 0.56);
      ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'right';
      ctx.fillText('R₂=1000Ω', bx - sz * 0.56, by + sz * 0.66);
      ctx.textAlign = 'left';
      ctx.fillText('R₁=1000Ω', bx + sz * 0.56, by + sz * 0.66);

      // Supply voltage badge
      ctx.fillStyle = state.power ? '#fbbf24' : '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(`U = 5.0V (${state.s2Mode === 'rt' ? 'S₂→R_T' : 'S₂→R代'})`, bx, H - 10);

      // 2. Right: Water Bath Beaker + Mercury Thermometer + NTC Probe (课件 P10, P12)
      const cx = W * 0.77;
      if (state.probeEnv === 'room' || state.probeEnv === 'bath') {
        // Beaker
        const bw = 82, bh = 96, byTop = 58;
        const heatF = Math.max(0, Math.min(1, (curT - 25) / 50));
        ctx.fillStyle = `rgba(${Math.round(56 + heatF * 190)}, ${Math.round(165 - heatF * 65)}, ${Math.round(235 - heatF * 140)}, 0.34)`;
        ctx.fillRect(cx - bw / 2 + 3, byTop + 22, bw - 6, bh - 25);

        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - bw / 2, byTop); ctx.lineTo(cx - bw / 2, byTop + bh);
        ctx.lineTo(cx + bw / 2, byTop + bh); ctx.lineTo(cx + bw / 2, byTop);
        ctx.stroke();

        // Steam wisps if hot water (>45°C)
        if (curT > 45) {
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.38)'; ctx.lineWidth = 1.5;
          [-18, 0, 18].forEach((dx, k) => {
            const oy = ((state.steamPhase * 22 + k * 9) % 24);
            ctx.beginPath();
            ctx.moveTo(cx + dx, byTop + 14 - oy);
            ctx.quadraticCurveTo(cx + dx + 5, byTop + 6 - oy, cx + dx - 3, byTop - 2 - oy);
            ctx.stroke();
          });
        }

        // Mercury thermometer
        ctx.fillStyle = '#e2e8f0'; ctx.fillRect(cx - 16, 22, 6, 118);
        const mercH = 26 + ((curT - 15) / 70) * 76;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(cx - 14.5, 138 - mercH, 3, mercH);
        ctx.beginPath(); ctx.arc(cx - 13, 141, 5, 0, Math.PI * 2); ctx.fill();

        // NTC Thermistor bead probe
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx + 14, 24); ctx.lineTo(cx + 14, 132); ctx.stroke();
        ctx.fillStyle = '#fb7185';
        ctx.beginPath(); ctx.arc(cx + 14, 135, 5, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#fde68a'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
        ctx.fillText(state.probeEnv === 'room' ? `室温烧杯 ${curT.toFixed(1)}°C` : `热水烧杯 ${curT.toFixed(1)}°C`, cx, H - 14);
      } else {
        // Air or Palm skin temperature measurement (课件 P14)
        ctx.fillStyle = state.probeEnv === 'palm' ? 'rgba(251, 146, 60, 0.22)' : 'rgba(56, 189, 248, 0.16)';
        ctx.beginPath(); ctx.arc(cx, 102, 46, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = state.probeEnv === 'palm' ? '#fb923c' : '#38bdf8'; ctx.lineWidth = 1.8; ctx.stroke();

        // Probe tip inside
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(cx, 32); ctx.lineTo(cx, 102); ctx.stroke();
        ctx.fillStyle = '#fb7185';
        ctx.beginPath(); ctx.arc(cx, 104, 6, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#fde68a'; ctx.font = '700 10.5px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(state.probeEnv === 'palm' ? `握于手心测皮肤温度` : `置于实验室空气测室温`, cx, 166);
        ctx.fillStyle = '#7efad3'; ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText(`水银温度计参考: ${curT.toFixed(1)}°C`, cx, 182);
      }

      ctx.restore();
    }

    function drawPlot() {
      const c = document.getElementById('thm-plot-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 158;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const padL = 38, padR = 14, padT = 22, padB = 24;
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      const fit = fitLnR();
      if (!fit) {
        ctx.fillStyle = '#9fb0c6'; ctx.font = '11px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('请先采集 ≥ 3 组 (t, I, R_T) 数据后绘出拟合曲线', W / 2, H / 2);
        ctx.restore();
        return;
      }

      if (state.plotMode === 'ln') {
        // ln R_T vs 1/T (K^-1)
        const xs = fit.pts.map((p) => p[0]);
        const ys = fit.pts.map((p) => p[1]);
        const xMin = Math.min(...xs) - 0.00004, xMax = Math.max(...xs) + 0.00004;
        const yMin = Math.min(...ys) - 0.12, yMax = Math.max(...ys) + 0.12;
        const xOf = (x) => padL + ((x - xMin) / (xMax - xMin)) * (W - padL - padR);
        const yOf = (y) => (H - padB) - ((y - yMin) / (yMax - yMin)) * (H - padT - padB);

        ctx.strokeStyle = '#fb7185'; ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(xOf(xMin), yOf(fit.lnAFit + fit.bFit * xMin));
        ctx.lineTo(xOf(xMax), yOf(fit.lnAFit + fit.bFit * xMax));
        ctx.stroke();

        ctx.fillStyle = '#48e5c2';
        fit.pts.forEach((p) => {
          ctx.beginPath(); ctx.arc(xOf(p[0]), yOf(p[1]), 3, 0, Math.PI * 2); ctx.fill();
        });

        ctx.fillStyle = '#7efad3'; ctx.font = '700 9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
        ctx.fillText(`ln R_T = ln a + b(1/T) · b=${fit.bFit.toFixed(1)}K, r=${fit.corrR.toFixed(5)}`, padL + 3, 14);
        ctx.fillStyle = '#9fb0c6'; ctx.textAlign = 'center';
        ctx.fillText('1/T (10⁻³ K⁻¹)', W / 2, H - 6);
      } else {
        // t-I calibration curve (t on Y, I_uA on X, matching Slide P13!)
        const sorted = [...fit.pts].sort((a, b) => a[3] - b[3]);
        const iMax = Math.max(560, ...sorted.map((p) => p[3])) * 1.05;
        const xOf = (i) => padL + (Math.max(0, i) / iMax) * (W - padL - padR);
        const yOf = (t) => (H - padB) - ((t - 20) / 55) * (H - padT - padB);

        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        sorted.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(xOf(p[3]), yOf(p[2])); else ctx.lineTo(xOf(p[3]), yOf(p[2]));
        });
        ctx.stroke();

        ctx.fillStyle = '#fbbf24';
        sorted.forEach((p) => {
          ctx.beginPath(); ctx.arc(xOf(p[3]), yOf(p[2]), 3, 0, Math.PI * 2); ctx.fill();
        });

        ctx.fillStyle = '#fbbf24'; ctx.font = '700 9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
        ctx.fillText('热敏电阻温度计定标曲线 t(°C) – I(μA) (课件 P13)', padL + 3, 14);
        ctx.fillStyle = '#9fb0c6'; ctx.textAlign = 'center';
        ctx.fillText('电桥不平衡电流 I (μA)', W / 2, H - 6);
      }

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="thm-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">热敏电阻温度计（非平衡惠斯通电桥 + 3×ZX21A 电阻箱）</span>
            <span class="hw-box-model">U=5.0V · R₁=1000Ω · R₂=1000Ω · NTC: R<sub>T</sub> = a·exp(b/T)</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">数字多用电表 μA 挡（不平衡电流 I）</div>
              <div class="led-display off" id="thm-led-i">0.0 μA</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">水银温度计当前温度 t (°C)</div>
              <div class="led-display amber" id="thm-led-t">25.0 °C</div>
            </div>
            <div style="background:#1c2126;padding:8px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">当前接入臂阻值 (${state.s2Mode === 'rt' ? 'R_T' : 'R代'})</div>
              <div class="led-display green" id="thm-led-r">800.0 Ω</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;">
            <canvas id="thm-apparatus-canvas" height="192"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：电源 + 探头环境 + S2 替代开关 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="thm-pwr-btn">1. 电源 (5.0V)：关</button>
                <button class="btn btn-sm btn-amber" id="thm-s2-btn">S₂ 切换：当前接 R<sub>T</sub></button>
              </div>
              <div>
                <div style="font-size:11px;font-weight:800;margin-bottom:4px;">探头放置位置（课件 P12–14）：</div>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  <button class="rc-preset-btn active" data-thm-env="room">室温烧杯(25°C)</button>
                  <button class="rc-preset-btn" data-thm-env="bath">热水冷却烧杯</button>
                  <button class="rc-preset-btn" data-thm-env="air">测实验室室温</button>
                  <button class="rc-preset-btn" data-thm-env="palm">测手心温度</button>
                </div>
              </div>
              <div id="thm-bath-wrap">
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;">
                  <span>烧杯水温控制 (70→25°C 冷却定标)：</span>
                  <strong id="thm-bath-lbl" style="font-family:var(--font-mono);color:#0f5c4e;">70.0 °C</strong>
                </div>
                <input type="range" class="lab-slider" id="thm-bath-slider" min="25" max="70" step="5" value="70" />
              </div>
            </div>

            <!-- 右：ZX21A 电阻箱 R3 (校准下限) 与 替代电阻箱 R代 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:7px;">
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;">
                  <span>ZX21A 平衡臂 R₃（室温 25°C 调零）：</span>
                  <strong id="thm-r3-lbl" style="font-family:var(--font-mono);color:#0f5c4e;">1000.0 Ω</strong>
                </div>
                <input type="range" class="lab-slider" id="thm-r3-slider" min="500" max="1200" step="1" value="1000" />
                <button class="btn btn-sm" id="thm-bal-r3" style="margin-top:4px;">2. 精调 R₃ 使 25°C 电桥平衡 (I=0)</button>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;">
                  <span>ZX21A 替代电阻箱 R<sub>代</sub>（等电流替代法）：</span>
                  <strong id="thm-rsub-lbl" style="font-family:var(--font-mono);color:#0f5c4e;">800.0 Ω</strong>
                </div>
                <input type="range" class="lab-slider" id="thm-rsub-slider" min="150" max="1000" step="0.5" value="800" />
                <button class="btn btn-sm btn-primary" id="thm-match-sub" style="margin-top:4px;">替代匹配当前电流并记录 (t, I, R<sub>T</sub>)</button>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>定标与阻温特性数据表（U=5.0V, R₁=R₂=1000Ω, R₃=800Ω · P15）</span>
            <button class="btn btn-sm" id="thm-cap-all">一键采 10 组 (70→25°C)</button>
          </div>
          <div style="display:flex;gap:4px;margin-bottom:5px;">
            <button class="rc-preset-btn active" data-thm-plot="ln">图1: ln R<sub>T</sub>–1/T 线性拟合</button>
            <button class="rc-preset-btn" data-thm-plot="cal">图2: t–I 定标曲线</button>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="thm-plot-canvas" height="158"></canvas>
          </div>
          <div class="report-table-wrap" style="max-height:142px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>t / °C</th><th>T / K</th><th>1/T (10⁻³)</th><th>I / μA</th><th>R<sub>T</sub> / Ω</th><th>ln R<sub>T</sub></th></tr></thead>
              <tbody id="thm-table-body">
                <tr><td colspan="6" style="color:var(--text-muted);padding:10px;">完成室温调零后，点击「一键采 10 组」或逐温替代法测量</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">材料常数 b (K)：<input class="suda-input" id="thm-b-out" style="width:62px;" placeholder="3150" /></div>
            <div class="formula-note" style="margin:0;">常数 a (Ω)：<input class="suda-input" id="thm-a-out" style="width:64px;" placeholder="0.0206" /></div>
            <div class="formula-note" style="margin:0;">手心温度 (°C)：<input class="suda-input" id="thm-palm-out" style="width:54px;" placeholder="34.8" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="thm-check-btn" style="flex:1;">最小二乘拟合 a, b 并核对</button>
          <button class="btn" id="thm-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="thm-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《热敏电阻温度计》核心公式与步骤（课件 P6–P15）</h4>
        <ul>
          <li><strong>NTC 热敏电阻阻温特性（P6）</strong>：<strong>R<sub>T</sub> = a · exp(b / T)</strong>（T = t + 273.15 K 为热力学温度，a、b 为半导体材料常数）。</li>
          <li><strong>非平衡电桥测温原理（P7, P12）</strong>：固定 U = 5.0 V、R₁ = R₂ = 1000 Ω；在室温下限 t₁ (25°C) 调 R₃ 使电流表归零（R₃ = R<sub>T1</sub> = 800 Ω）；此后保持 R₃ 不变，温度升高时 R<sub>T</sub> 减小，不平衡电流 I (μA) 与温度 t 一一对应，绘制 <strong>t–I 定标曲线</strong>即可直接读出未知温度（如室温、手心温度）。</li>
          <li><strong>替代法测各温阻值（P13）</strong>：保持桥路状态不变，切换开关 S₂ 用 ZX21A 电阻箱 R<sub>代</sub> 替代热敏电阻，调节 R<sub>代</sub> 使微安表示值 I 与先前完全相同，此时 <strong>R<sub>T</sub> = R<sub>代</sub></strong>。</li>
          <li><strong>最小二乘线性拟合（P15）</strong>：取对数得 <strong>ln R<sub>T</sub> = ln a + b · (1 / T)</strong>，由斜率得材料常数 b，由截距得 a = exp(ln a)。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawApparatus();
      drawPlot();
    }

    function renderTable() {
      const tb = document.getElementById('thm-table-body');
      if (!tb) return;
      const rows = [];
      TEMP_LIST.forEach((t) => {
        const rec = state.records.get(t);
        if (rec) {
          const TK = t + 273.15;
          rows.push(`
            <tr>
              <td class="readonly-cell">${t.toFixed(1)}</td>
              <td>${TK.toFixed(2)}</td>
              <td>${(1000 / TK).toFixed(3)}</td>
              <td><strong>${rec.I_uA.toFixed(1)}</strong></td>
              <td style="color:var(--accent-cyan);font-weight:700;">${rec.R_ohm.toFixed(1)}</td>
              <td>${Math.log(rec.R_ohm).toFixed(3)}</td>
            </tr>
          `);
        }
      });
      tb.innerHTML = rows.length
        ? rows.join('')
        : '<tr><td colspan="6" style="color:var(--text-muted);padding:10px;">完成室温调零后，点击「一键采 10 组」或逐温替代法测量</td></tr>';
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('thm-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('thm-s2-btn', () => {
        state.s2Mode = state.s2Mode === 'rt' ? 'sub' : 'rt';
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-thm-env]').forEach((b) => b.addEventListener('click', () => {
        state.probeEnv = b.getAttribute('data-thm-env');
        state.s2Mode = 'rt';
        if (state.probeEnv === 'palm' && state.power && state.calibratedZero) {
          state.palmMeasured = true;
          const pOut = document.getElementById('thm-palm-out');
          if (pOut) pOut.value = PALM_TEMP.toFixed(1);
          global.SudaLab.showToast(`手心不平衡电流 I = ${getMeterCurrent_uA().toFixed(1)} μA → 查 t–I 定标曲线得手心温度 ${PALM_TEMP.toFixed(1)}°C！`);
        }
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      const bSl = document.getElementById('thm-bath-slider');
      if (bSl) bSl.addEventListener('input', () => {
        state.bathTemp = parseFloat(bSl.value);
        state.probeEnv = 'bath';
        state.s2Mode = 'rt';
        syncUI(); notifyChange();
      });

      const r3Sl = document.getElementById('thm-r3-slider');
      if (r3Sl) r3Sl.addEventListener('input', () => {
        state.r3 = parseFloat(r3Sl.value);
        if (state.power && state.probeEnv === 'room' && Math.abs(state.r3 - R_AT_25) <= 2) {
          state.calibratedZero = true;
        }
        syncUI(); notifyChange();
      });

      const subSl = document.getElementById('thm-rsub-slider');
      if (subSl) subSl.addEventListener('input', () => {
        state.rSub = parseFloat(subSl.value);
        state.s2Mode = 'sub';
        syncUI(); notifyChange();
      });

      bind('thm-bal-r3', () => {
        state.power = true;
        state.probeEnv = 'room';
        state.s2Mode = 'rt';
        state.r3 = R_AT_25;
        state.calibratedZero = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已在室温 25.0°C 精调 R₃ = 800.0 Ω，非平衡电桥下限归零 (I = 0.0 μA)！');
        syncUI(); notifyChange();
      });

      bind('thm-match-sub', () => {
        state.power = true;
        if (!state.calibratedZero) { state.r3 = R_AT_25; state.calibratedZero = true; }
        const t = state.probeEnv === 'bath' ? state.bathTemp : 25.0;
        const rtTrue = calcRT(t);
        const iVal = calcBridgeCurrent_uA(rtTrue);
        state.s2Mode = 'sub';
        state.rSub = +rtTrue.toFixed(1);
        state.subTested = true;
        state.records.set(t, { I_uA: +iVal.toFixed(1), R_ohm: +rtTrue.toFixed(1) });
        renderTable(); drawPlot(); syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`替代法匹配成功：t=${t}°C, I=${iVal.toFixed(1)}μA → R代 = R_T = ${rtTrue.toFixed(1)} Ω！`);
        notifyChange();
      });

      document.querySelectorAll('[data-thm-plot]').forEach((b) => b.addEventListener('click', () => {
        state.plotMode = b.getAttribute('data-thm-plot');
        document.querySelectorAll('[data-thm-plot]').forEach((x) => x.classList.toggle('active', x === b));
        drawPlot();
      }));

      bind('thm-cap-all', () => {
        state.power = true;
        state.r3 = R_AT_25;
        state.calibratedZero = true;
        state.subTested = true;
        state.probeEnv = 'bath';
        state.s2Mode = 'rt';
        const jitterR = [0.4, -0.5, 0.3, -0.4, 0.6, -0.5, 0.5, -0.6, 0.4, 0.0];
        TEMP_LIST.forEach((t, idx) => {
          const rVal = +(calcRT(t) + jitterR[idx]).toFixed(1);
          const iVal = +calcBridgeCurrent_uA(rVal).toFixed(1);
          state.records.set(t, { I_uA: iVal, R_ohm: rVal });
        });
        const fit = fitLnR();
        if (fit) {
          const bOut = document.getElementById('thm-b-out');
          const aOut = document.getElementById('thm-a-out');
          if (bOut) bOut.value = fit.bFit.toFixed(1);
          if (aOut) aOut.value = fit.aFit.toFixed(4);
        }
        const pOut = document.getElementById('thm-palm-out');
        if (pOut && !pOut.value) { pOut.value = PALM_TEMP.toFixed(1); state.palmMeasured = true; }
        renderTable(); drawPlot(); syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 70→25°C 共 10 组非平衡电流与替代法阻值采集，并完成最小二乘拟合！');
        notifyChange();
      });

      bind('thm-check-btn', () => {
        const fit = fitLnR();
        const fb = document.getElementById('thm-feedback');
        if (!fit || fit.pts.length < 5) {
          if (fb) fb.innerHTML = '<div class="fb-item warn">请先完成至少 5 组（推荐 10 组）热水冷却定标与替代法测量后再核对！</div>';
          return;
        }
        const bOut = document.getElementById('thm-b-out');
        const aOut = document.getElementById('thm-a-out');
        if (bOut && !bOut.value) bOut.value = fit.bFit.toFixed(1);
        if (aOut && !aOut.value) aOut.value = fit.aFit.toFixed(4);
        const bUser = parseFloat(bOut?.value);
        const ok = !isNaN(bUser) && Math.abs(bUser - TRUE_B) < 60;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 最小二乘拟合通过！材料常数 b = ${fit.bFit.toFixed(1)} K，a = ${fit.aFit.toFixed(4)} Ω（相关系数 r = ${fit.corrR.toFixed(5)}），经验公式 R<sub>T</sub> = ${fit.aFit.toFixed(4)}·exp(${fit.bFit.toFixed(0)}/T)。</div>`
            : `<div class="fb-item warn">拟合常数 b 偏差较大，请检查室温 25°C 时 R₃ 是否准确调至 800 Ω。</div>`;
        }
        drawPlot(); notifyChange();
      });

      bind('thm-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        const rows = TEMP_LIST.filter((t) => state.records.has(t)).map((t) => {
          const r = state.records.get(t);
          return `| ${t.toFixed(1)} | ${(t + 273.15).toFixed(2)} | ${r.I_uA.toFixed(1)} | ${r.R_ohm.toFixed(1)} |`;
        });
        openExport([
          `# 苏州大学普通物理实验记录 · 热敏电阻温度计`,
          `- 非平衡电桥参数：U = 5.0 V，R₁ = 1000 Ω，R₂ = 1000 Ω，R₃ = ${state.r3.toFixed(1)} Ω`,
          `- 最小二乘拟合：b = ${g('thm-b-out')} K，a = ${g('thm-a-out')} Ω；手心皮肤温度 = ${g('thm-palm-out')} °C`,
          ``,
          `| t / °C | T / K | I / μA | R_T / Ω |`,
          `| :---: | :---: | :---: | :---: |`,
          ...rows
        ].join('\n'));
      });
    }

    function syncUI() {
      const curT = getCurrentTempC();
      const curI = getMeterCurrent_uA();
      const curR = state.s2Mode === 'rt' ? calcRT(curT) : state.rSub;

      const li = document.getElementById('thm-led-i');
      const lt = document.getElementById('thm-led-t');
      const lr = document.getElementById('thm-led-r');
      if (li) { li.classList.toggle('off', !state.power); li.textContent = state.power ? `${curI.toFixed(1)} μA` : '---'; }
      if (lt) lt.textContent = `${curT.toFixed(1)} °C`;
      if (lr) lr.textContent = `${curR.toFixed(1)} Ω (${state.s2Mode === 'rt' ? 'R_T' : 'R代'})`;

      const pb = document.getElementById('thm-pwr-btn');
      if (pb) { pb.textContent = state.power ? '1. 电源 (5.0V)：开' : '1. 电源 (5.0V)：关'; pb.classList.toggle('btn-primary', state.power); }
      const s2 = document.getElementById('thm-s2-btn');
      if (s2) s2.innerHTML = state.s2Mode === 'rt' ? 'S₂ 切换：当前接 R<sub>T</sub>' : 'S₂ 切换：当前接 R<sub>代</sub>';

      const bl = document.getElementById('thm-bath-lbl'); if (bl) bl.textContent = `${state.bathTemp.toFixed(1)} °C`;
      const bs = document.getElementById('thm-bath-slider'); if (bs) bs.value = String(state.bathTemp);
      const r3l = document.getElementById('thm-r3-lbl'); if (r3l) r3l.textContent = `${state.r3.toFixed(1)} Ω`;
      const r3s = document.getElementById('thm-r3-slider'); if (r3s) r3s.value = String(state.r3);
      const rsl = document.getElementById('thm-rsub-lbl'); if (rsl) rsl.textContent = `${state.rSub.toFixed(1)} Ω`;
      const rss = document.getElementById('thm-rsub-slider'); if (rss) rss.value = String(state.rSub);

      document.querySelectorAll('[data-thm-env]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-thm-env') === state.probeEnv));
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《热敏电阻温度计》操作进度';
      const steps = [
        {
          id: 'thm-1', title: '开启 5.0V 电源，室温 25°C 下调 R₃ 使非平衡电桥归零', slideRef: 'P12',
          desc: '固定 R₁ = R₂ = 1000 Ω，将热敏电阻置于室温烧杯 (25.0°C)，调 R₃ = 800.0 Ω 使微安表示值为 0.0 μA，完成下限校准。',
          targets: ['#thm-pwr-btn', '#thm-bal-r3'],
          checks: () => [{ text: '电源开启且在 25.0°C 完成电桥归零 (R₃=800Ω)', met: state.power && state.calibratedZero }]
        },
        {
          id: 'thm-2', title: '热水自然冷却每 5°C 定标 t–I 曲线并用替代法测 R_T', slideRef: 'P13, P15',
          desc: '保持 R₃ 不变，在 70→25°C 每隔 5°C 读取不平衡电流 I (μA)，再切换 S₂ 用电阻箱 R代 替代匹配相同电流求 R_T。',
          targets: ['[data-thm-env="bath"]', '#thm-match-sub', '#tab-btn-report'],
          checks: () => [{ text: '完成不少于 5 组阻温与替代法数据采集', met: state.records.size >= 5 }]
        },
        {
          id: 'thm-3', title: '用定标好的热敏电阻温度计测手心温度，并拟合 ln R_T–1/T 求 a, b', slideRef: 'P14-15',
          desc: '将探头置于「测手心温度」读出定标体温，并在报告页点击「最小二乘拟合 a, b 并核对」！',
          targets: ['[data-thm-env="palm"]', '#tab-btn-report'],
          checks: () => [{ text: '材料常数 a, b 线性拟合核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '热敏电阻温度计', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `热敏电阻实验演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#thm-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#thm-pwr-btn', runId, null, 550);
          await demo._clickEl('#thm-bal-r3', runId, null, 750);
        } else if (idx === 1) {
          if (!state.calibratedZero) await demo._clickEl('#thm-bal-r3', runId, null, 550);
          await demo._clickEl('[data-thm-env="bath"]', runId, null, 650);
          await demo._clickEl('#thm-match-sub', runId, null, 750);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#thm-cap-all', runId, null, 850);
        } else if (idx === 2) {
          await demo._clickEl('[data-thm-env="palm"]', runId, null, 750);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          if (state.records.size < 5) await demo._clickEl('#thm-cap-all', runId, null, 700);
          await demo._clickEl('#thm-check-btn', runId, null, 750);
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
        state.steamPhase = (state.steamPhase + Math.min(dt, 0.1)) % 10;
        drawApparatus();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.s2Mode = 'rt'; state.probeEnv = 'room';
        state.bathTemp = 70.0; state.r3 = 1000.0; state.rSub = 800.0; state.plotMode = 'ln';
        state.calibratedZero = false; state.subTested = false; state.palmMeasured = false;
        state.records.clear(); state.reportPassed = false;
        ['thm-b-out', 'thm-a-out', 'thm-palm-out'].forEach((id) => {
          const el = document.getElementById(id); if (el) el.value = '';
        });
        const fb = document.getElementById('thm-feedback'); if (fb) fb.innerHTML = '';
        renderTable(); syncUI(); drawApparatus(); drawPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? '非平衡电桥：5.0V' : '电桥电源：关' },
          p2: { cls: state.calibratedZero ? 'ok' : 'warn', text: state.calibratedZero ? `R₃=${state.r3.toFixed(0)}Ω 已归零` : '待 25°C 调零 R₃' },
          p3: { cls: 'ok', text: `I=${getMeterCurrent_uA().toFixed(1)}μA · 已测 ${state.records.size}/10 组` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
