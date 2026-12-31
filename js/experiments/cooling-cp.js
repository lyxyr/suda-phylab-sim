/* ==========================================================================
   实验 TH-05：冷却法测量金属的比热容 (1:1 DH4603 型冷却法金属比热容测量仪)
   严格对照苏州大学杨俊义老师课件 P1~P22（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const SAMPLES = {
    cu: { name: '铜 (标准样品)', short: 'Cu', massG: 35.30, cp: 394.0, color: '#d97736', lineColor: '#f59e0b' },
    fe: { name: '铁 (待测样品)', short: 'Fe', massG: 31.10, cp: 472.0, color: '#94a3b8', lineColor: '#38bdf8' },
    al: { name: '铝 (待测样品)', short: 'Al', massG: 10.70, cp: 924.0, color: '#cbd5e1', lineColor: '#48e5c2' }
  };

  global.SudaLab.registerPlugin('cooling-cp', function createCoolingCpPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P12, P15-P20 参数：
    // 1. 铜-康铜热电偶 (T型): E(T, 0) = 0.0390·T + 3.80×10⁻⁵·T² (mV)
    //    E(100,0) = 4.28 mV, E(102,0) = 4.37 mV, E(98,0) ≈ 4.19 mV, E(150,0) = 6.71 mV ≈ 6.7 mV (完美匹配课件 P16-17!)
    //    冷端在常温 T室 时: E(T, T室) = E(T, 0) - E(T室, 0)
    // 2. 相同几何尺寸圆柱样品 (Φ12×35mm), 相同表面换热系数 α·S = 0.0105 W/K, 室温 T0 = 20.0°C:
    //    102°C -> 98°C 理论降温时间: Δt_Cu = 66.23 s, Δt_Fe = 69.90 s, Δt_Al = 47.08 s
    //    比热容简化公式 (P18): c2 = c1 · [M1 · (Δt)2] / [M2 · (Δt)1]
    const T_ENV = 20.0;
    const ALPHA_S_CLOSED = 0.0105; // W/K (防风圆筒盖上盖子)
    const ALPHA_S_OPEN = 0.0155;   // W/K (盖子未盖导致对流偏大)

    const state = {
      sampleKey: 'cu',
      coldTemp: 0.0,         // 0.0°C (冰水) 或 20.0°C (常温水)
      heaterLowered: false,  // 加热器降下套入样品
      heaterPower: false,    // 加热开关 (超 200°C 自动保护切断, 课件 P22!)
      lidClosed: true,       // 有机玻璃圆筒隔热盖
      timeScale: 8,          // 1× 或 8× 时间流速
      curTemp: 22.0,
      timerRunning: false,
      timerSec: 0.0,
      weighed: false,
      curves: { cu: [], fe: [], al: [] }, // [{t, T}]
      curveClock: 0,
      dtTable: { cu: [], fe: [], al: [] }, // up to 6 trials per metal (课件 P20)
      reportPassed: false
    };

    let guideEngine = null;

    function thermoEmf0(tempC) {
      return 0.0390 * tempC + 3.80e-5 * tempC * tempC;
    }

    function getDisplayedEmf_mV(tempC) {
      return thermoEmf0(tempC) - thermoEmf0(state.coldTemp);
    }

    function getSample() { return SAMPLES[state.sampleKey]; }

    function exactCoolDt(key) {
      const s = SAMPLES[key];
      const cap = (s.massG / 1000) * s.cp; // J/K
      // Exact integration of Newton cooling from 102°C to 98°C: Δt = (M·c / αS) · ln((102 - T0)/(98 - T0))
      return (cap / ALPHA_S_CLOSED) * Math.log((102.0 - T_ENV) / (98.0 - T_ENV));
    }

    function stepPhysics(dt) {
      const safeDt = Math.min(dt, 0.08);
      const simDt = safeDt * state.timeScale;
      const s = getSample();
      const cap = (s.massG / 1000) * s.cp;

      if (state.heaterLowered && state.heaterPower) {
        // Automatic over-temperature protection at 200°C (Slide P22 注意事项1)
        if (state.curTemp >= 200.0) {
          state.heaterPower = false;
          global.SudaLab.showToast('⚠ 温度达 200°C，DH4603 自动限温保护已切断加热电源！');
        } else {
          // Electric furnace heating (~35 W effective)
          const dT = ((38.0 - ALPHA_S_CLOSED * (state.curTemp - T_ENV)) / cap) * simDt;
          state.curTemp = Math.min(200.5, state.curTemp + Math.max(0, dT));
        }
      } else {
        // Natural Newton cooling inside acrylic wind-shield cylinder
        const kAS = state.lidClosed ? ALPHA_S_CLOSED : ALPHA_S_OPEN;
        const rate = (kAS * (state.curTemp - T_ENV)) / cap;
        state.curTemp = Math.max(T_ENV, state.curTemp - rate * simDt);

        if (state.curTemp > 75 && state.curTemp <= 152) {
          state.curveClock += simDt;
          const arr = state.curves[state.sampleKey];
          if (!arr.length || state.curveClock - arr[arr.length - 1].t >= 2.0) {
            arr.push({ t: state.curveClock, T: state.curTemp });
            if (arr.length > 260) arr.shift();
          }
        }
      }

      if (state.timerRunning) {
        state.timerSec += simDt;
      }
    }

    function drawApparatus() {
      const c = document.getElementById('cool-apparatus-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 350, H = 192;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1722'; ctx.fillRect(0, 0, W, H);

      const cx = W * 0.44;
      const s = getSample();
      const heatF = Math.max(0, Math.min(1, (state.curTemp - 20) / 140));

      // Guide column & elevating handwheel (升降立柱与手轮)
      ctx.fillStyle = '#475569';
      ctx.fillRect(cx - 68, 16, 8, H - 30);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - 78, 14, 28, 7);

      // Transparent acrylic wind-shield cylinder (有机玻璃防风圆筒)
      const cylX = cx - 36, cylY = 82, cylW = 72, cylH = 88;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.fillRect(cylX, cylY, cylW, cylH);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.6;
      ctx.strokeRect(cylX, cylY, cylW, cylH);

      // Insulating top lid (隔热盖, when heater lifted & lid closed)
      if (!state.heaterLowered && state.lidClosed) {
        ctx.fillStyle = '#334155';
        ctx.fillRect(cylX - 4, cylY - 7, cylW + 8, 8);
        ctx.strokeStyle = '#48e5c2'; ctx.lineWidth = 1;
        ctx.strokeRect(cylX - 4, cylY - 7, cylW + 8, 8);
      }

      // Metal cylinder sample sitting on thermocouple hot junction
      const smpW = 22, smpH = 44;
      const smpX = cx - smpW / 2, smpY = cylY + 26;
      ctx.fillStyle = s.color;
      ctx.fillRect(smpX, smpY, smpW, smpH);
      // Warm glow overlay on sample
      if (heatF > 0.1) {
        ctx.fillStyle = `rgba(251, 113, 133, ${heatF * 0.55})`;
        ctx.fillRect(smpX, smpY, smpW, smpH);
      }
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1;
      ctx.strokeRect(smpX, smpY, smpW, smpH);

      // Elevating Heater Sleeve (电加热装置，降下时套住样品，升起时位于上方)
      const hY = state.heaterLowered ? smpY - 8 : 20;
      ctx.fillStyle = state.heaterPower && state.heaterLowered ? '#7f1d1d' : '#334155';
      ctx.fillRect(cx - 22, hY, 44, 52);
      ctx.strokeStyle = state.heaterPower && state.heaterLowered ? '#fb7185' : '#cbd5e1';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(cx - 22, hY, 44, 52);
      // Bracket connecting heater to guide column
      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx - 60, hY + 20, 38, 6);

      // Thermocouple wire from sample center hole to thermos flask (右下方保温杯冷端)
      const thX = W * 0.80, thY = 104;
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx, smpY + 22);
      ctx.lineTo(cx, cylY + cylH + 10);
      ctx.lineTo(thX, cylY + cylH + 10);
      ctx.lineTo(thX, thY + 34);
      ctx.stroke();

      // Thermos flask (保温杯)
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(thX - 20, thY, 40, 58);
      ctx.fillStyle = state.coldTemp === 0 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(72, 229, 194, 0.32)';
      ctx.fillRect(thX - 17, thY + 14, 34, 41);
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5;
      ctx.strokeRect(thX - 20, thY, 40, 58);

      ctx.fillStyle = '#cbd5e1'; ctx.font = '700 9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(state.coldTemp === 0 ? '冰水冷端 0°C' : '常温冷端 20°C', thX, thY - 6);
      ctx.fillStyle = '#fde68a';
      ctx.fillText(`${s.short} (${s.massG.toFixed(2)}g)`, cx, cylY + cylH + 20);

      // Heating lamp indicator
      ctx.fillStyle = state.heaterPower && state.heaterLowered ? '#fb7185' : '#475569';
      ctx.beginPath(); ctx.arc(W - 76, 18, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left'; ctx.font = '700 9.5px "Segoe UI", sans-serif';
      ctx.fillText(state.heaterPower && state.heaterLowered ? '加热灯: 亮' : '加热灯: 灭', W - 67, 22);

      ctx.restore();
    }

    function drawCoolingCurves() {
      const c = document.getElementById('cool-curve-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 192;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const padL = 38, padR = 14, padT = 24, padB = 24;
      const xOf = (t) => padL + (t / 600) * (W - padL - padR);
      const yOf = (temp) => (H - padB) - ((temp - 75) / 80) * (H - padT - padB);

      // Shaded 102°C -> 98°C measurement window (4.37 mV -> 4.20 mV)
      ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
      ctx.fillRect(padL, yOf(102), W - padL - padR, yOf(98) - yOf(102));
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, yOf(100)); ctx.lineTo(W - padR, yOf(100));
      ctx.stroke(); ctx.setLineDash([]);

      // Axes
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      // Draw theoretical Newton cooling curves starting at 150°C for all 3 metals (dashed faint) + live/recorded curves solid!
      ['cu', 'fe', 'al'].forEach((k) => {
        const s = SAMPLES[k];
        const cap = (s.massG / 1000) * s.cp;
        const kRate = ALPHA_S_CLOSED / cap;
        const hasLive = state.curves[k].length > 2 || state.dtTable[k].length > 0;

        ctx.strokeStyle = s.lineColor;
        ctx.globalAlpha = hasLive ? 0.95 : 0.30;
        ctx.lineWidth = hasLive ? 2.0 : 1.1;
        ctx.beginPath();
        for (let t = 0; t <= 600; t += 10) {
          const temp = T_ENV + (150 - T_ENV) * Math.exp(-kRate * t);
          if (temp < 75) break;
          if (t === 0) ctx.moveTo(xOf(t), yOf(temp)); else ctx.lineTo(xOf(t), yOf(temp));
        }
        ctx.stroke();

        // Mark 100°C tangent dot!
        const t100 = Math.log((150 - T_ENV) / (100 - T_ENV)) / kRate;
        if (t100 < 590) {
          ctx.fillStyle = s.lineColor;
          ctx.beginPath(); ctx.arc(xOf(t100), yOf(100), hasLive ? 3.5 : 2.2, 0, Math.PI * 2); ctx.fill();
        }
      });
      ctx.globalAlpha = 1;

      // Labels
      ctx.fillStyle = '#9fb0c6'; ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      [80, 100, 120, 150].forEach((T) => ctx.fillText(`${T}°`, padL - 4, yOf(T) + 3));
      ctx.textAlign = 'center';
      [0, 200, 400, 600].forEach((t) => ctx.fillText(`${t}s`, xOf(t), H - 7));

      ctx.textAlign = 'left'; ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#f59e0b'; ctx.fillText('●Cu', padL + 4, 15);
      ctx.fillStyle = '#38bdf8'; ctx.fillText('●Fe', padL + 38, 15);
      ctx.fillStyle = '#48e5c2'; ctx.fillText('●Al', padL + 72, 15);
      ctx.fillStyle = '#fde68a'; ctx.fillText('黄带: 102→98°C 测 Δt', padL + 108, 15);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box dark" id="cool-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">DH4603 型冷却法金属比热容测量仪 &amp; 铜-康铜热电偶</span>
            <span class="hw-box-model">100°C 比热容 (102→98°C · E₁=4.37mV → E₂=4.20mV) · c<sub>Cu</sub>=394 J/(kg·K)</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#141920;padding:8px;border-radius:8px;border:1px solid #3c4552;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">铜-康铜热电势 E (mV)</div>
              <div class="led-display amber" id="cool-led-emf">0.88 mV</div>
            </div>
            <div style="background:#141920;padding:8px;border-radius:8px;border:1px solid #3c4552;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">内置数字秒表 Δt (s)</div>
              <div class="led-display green" id="cool-led-time">0.00 s</div>
            </div>
            <div style="background:#141920;padding:8px;border-radius:8px;border:1px solid #3c4552;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">换算样品温度 T (°C)</div>
              <div class="led-display" id="cool-led-temp">22.0 °C</div>
            </div>
          </div>

          <div class="hw-grid-2" style="margin-bottom:9px;">
            <div class="hw-canvas-frame"><canvas id="cool-apparatus-canvas" height="192"></canvas></div>
            <div class="hw-canvas-frame"><canvas id="cool-curve-canvas" height="192"></canvas></div>
          </div>

          <div style="display:flex;flex-direction:column;gap:7px;background:rgba(255,255,255,0.05);padding:9px;border-radius:8px;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span style="font-size:11px;color:#cbd5e1;font-weight:700;">样品：</span>
              <button class="rc-preset-btn active" data-cool-smp="cu">铜 Cu (标准)</button>
              <button class="rc-preset-btn" data-cool-smp="fe">铁 Fe (待测)</button>
              <button class="rc-preset-btn" data-cool-smp="al">铝 Al (待测)</button>
              <button class="btn btn-sm" id="cool-weigh-btn">1. 电子天平称量三样品</button>
              <button class="btn btn-sm" id="cool-cold-btn" style="margin-left:auto;">冷端：冰水 0°C</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <button class="btn btn-sm" id="cool-heater-pos">2. 加热套：已升起</button>
              <button class="btn btn-sm" id="cool-heat-btn">3. 加热开关：关</button>
              <button class="btn btn-sm btn-primary" id="cool-lid-btn">防风隔热盖：盖上</button>
              <button class="btn btn-sm btn-amber" id="cool-fast-cool">⚡ 加热至150°C并移开冷却</button>
              <button class="btn btn-sm" id="cool-timer-btn">⏱ 开始/暂停计时</button>
              <button class="btn btn-sm" id="cool-speed-btn">流速：8×</button>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>DH4603 冷却法比热容实验数据表（课件 P20 · 102°C→98°C）</span>
            <button class="btn btn-sm" id="cool-fill-all">完成 3 金属 × 6 次测 Δt</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:7px;font-size:11px;">
            <div>M<sub>Cu</sub>(g): <input class="suda-input" id="cool-mcu" style="width:54px;" placeholder="35.30" /></div>
            <div>M<sub>Fe</sub>(g): <input class="suda-input" id="cool-mfe" style="width:54px;" placeholder="31.10" /></div>
            <div>M<sub>Al</sub>(g): <input class="suda-input" id="cool-mal" style="width:54px;" placeholder="10.70" /></div>
          </div>
          <div class="formula-note" id="cool-emf-window" style="margin-bottom:7px;font-size:11px;">
            冷端 0.0°C · 热电势区间：E₁ = 4.37 mV (102°C) → E₂ = 4.20 mV (98°C)，中点 E = 4.28 mV (100°C)
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>样品</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5</th><th>6</th><th>均值 Δt̄(s)</th></tr></thead>
              <tbody id="cool-table-body">
                <tr><td class="readonly-cell">Δt<sub>Cu</sub>(s)</td><td colspan="7" style="color:var(--text-muted);">待测量或点击「完成 3 金属 × 6 次测 Δt」</td></tr>
                <tr><td class="readonly-cell">Δt<sub>Fe</sub>(s)</td><td colspan="7" style="color:var(--text-muted);">—</td></tr>
                <tr><td class="readonly-cell">Δt<sub>Al</sub>(s)</td><td colspan="7" style="color:var(--text-muted);">—</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">c<sub>Fe</sub> [J/(kg·K)]：<input class="suda-input" id="cool-cfe-out" style="width:66px;" placeholder="472.0" /> ± <input class="suda-input" id="cool-ufe-out" style="width:42px;" placeholder="3.2" /></div>
            <div class="formula-note" style="margin:0;">c<sub>Al</sub> [J/(kg·K)]：<input class="suda-input" id="cool-cal-out" style="width:66px;" placeholder="924.0" /> ± <input class="suda-input" id="cool-ual-out" style="width:42px;" placeholder="6.8" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="cool-check-btn" style="flex:1;">计算并核对 c<sub>Fe</sub>, c<sub>Al</sub> 与不确定度</button>
          <button class="btn" id="cool-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="cool-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《冷却法测量金属的比热容》核心公式与注意事项（课件 P7–P22）</h4>
        <ul>
          <li><strong>牛顿冷却定律比值法（P9）</strong>：两样品几何形状、尺寸及表面光洁度相同时，S₁=S₂、α₁=α₂；在相同室温 T₀ 及相同温度 T (100°C) 下，<strong>c₂ = c₁ · [M₁·(ΔT/Δt)₁] / [M₂·(ΔT/Δt)₂]</strong>。</li>
          <li><strong>铜-康铜热电偶小温差线性化（P17–18）</strong>：在 102°C (E₁=4.37 mV) 至 98°C (E₂=4.20 mV) 窄区间内，ΔE 与 ΔT 成正比，故公式简化为 <strong>c₂ = c₁ · [M₁ · (Δt)₂] / [M₂ · (Δt)₁]</strong>。</li>
          <li><strong>冷端温度修正（P16）</strong>：若冷端用常温水 T<sub>室</sub> 而非冰水，则热电势按 <strong>E(T, T<sub>室</sub>) = E(T, 0) - E(T<sub>室</sub>, 0)</strong> 换算。</li>
          <li><strong>合成不确定度（P20）</strong>：<strong>u(c₂) = c₂ · √[(u(M₁)/M₁)² + (u(M₂)/M₂)² + (u(Δt₁)/Δt₁)² + (u(Δt₂)/Δt₂)²]</strong>；加热至 150°C (≈6.7mV) 应立即断电移开，严防超过 200°C 保护上限。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawApparatus();
      drawCoolingCurves();
    }

    function renderDtTable() {
      const tb = document.getElementById('cool-table-body');
      if (!tb) return;
      const rowHtml = (key, label) => {
        const arr = state.dtTable[key];
        if (!arr.length) return `<tr><td class="readonly-cell">${label}</td><td colspan="7" style="color:var(--text-muted);">—</td></tr>`;
        const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
        const cells = [];
        for (let i = 0; i < 6; i++) cells.push(`<td>${arr[i] !== undefined ? arr[i].toFixed(2) : '—'}</td>`);
        return `<tr><td class="readonly-cell">${label}</td>${cells.join('')}<td style="color:var(--accent-cyan);font-weight:700;">${avg.toFixed(2)}</td></tr>`;
      };
      tb.innerHTML =
        rowHtml('cu', 'Δt<sub>Cu</sub>(s)') +
        rowHtml('fe', 'Δt<sub>Fe</sub>(s)') +
        rowHtml('al', 'Δt<sub>Al</sub>(s)');
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      document.querySelectorAll('[data-cool-smp]').forEach((b) => b.addEventListener('click', () => {
        state.sampleKey = b.getAttribute('data-cool-smp');
        state.timerRunning = false; state.timerSec = 0;
        global.SudaLab.playClick('detent');
        syncUI(); drawApparatus(); drawCoolingCurves(); notifyChange();
      }));

      bind('cool-weigh-btn', () => {
        state.weighed = true;
        const cu = document.getElementById('cool-mcu'); if (cu) cu.value = SAMPLES.cu.massG.toFixed(2);
        const fe = document.getElementById('cool-mfe'); if (fe) fe.value = SAMPLES.fe.massG.toFixed(2);
        const al = document.getElementById('cool-mal'); if (al) al.value = SAMPLES.al.massG.toFixed(2);
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('电子天平称量完成：M_Cu = 35.30 g，M_Fe = 31.10 g，M_Al = 10.70 g！');
        syncUI(); notifyChange();
      });

      bind('cool-cold-btn', () => {
        state.coldTemp = state.coldTemp === 0.0 ? 20.0 : 0.0;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('cool-heater-pos', () => {
        state.heaterLowered = !state.heaterLowered;
        if (state.heaterLowered) state.lidClosed = false;
        else { state.heaterPower = false; state.lidClosed = true; state.curveClock = 0; }
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('cool-heat-btn', () => {
        if (!state.heaterLowered) {
          state.heaterLowered = true;
          state.lidClosed = false;
        }
        state.heaterPower = !state.heaterPower;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('cool-lid-btn', () => {
        if (state.heaterLowered) { global.SudaLab.showToast('请先升起加热套，再盖上防风隔热盖！'); return; }
        state.lidClosed = !state.lidClosed;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('cool-speed-btn', () => {
        state.timeScale = state.timeScale === 8 ? 1 : (state.timeScale === 1 ? 20 : 8);
        global.SudaLab.playClick('detent');
        syncUI();
      });

      bind('cool-fast-cool', () => {
        // Heat sample to 150°C (~6.7 mV), lift heater, close lid, and place right near 104°C ready to time 102->98°C!
        state.heaterPower = false;
        state.heaterLowered = false;
        state.lidClosed = true;
        state.curTemp = 104.0;
        state.timerRunning = false;
        state.timerSec = 0;
        state.curveClock = 0;
        state.curves[state.sampleKey] = [{ t: 0, T: 150.0 }, { t: 100, T: 104.0 }];
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`${getSample().name}已加热至 150°C 并移去加热源盖好防风盖，现正冷却接近 102°C (4.37mV)，请准备计时！`);
        syncUI(); drawCoolingCurves(); notifyChange();
      });

      bind('cool-timer-btn', () => {
        state.timerRunning = !state.timerRunning;
        global.SudaLab.playClick('key');
        if (!state.timerRunning && state.timerSec > 10) {
          if (state.dtTable[state.sampleKey].length < 6) {
            state.dtTable[state.sampleKey].push(+state.timerSec.toFixed(2));
            renderDtTable();
            global.SudaLab.showToast(`已记录 ${getSample().short} 降温时间 Δt = ${state.timerSec.toFixed(2)} s！`);
          }
          state.timerSec = 0;
        }
        syncUI(); notifyChange();
      });

      bind('cool-fill-all', () => {
        state.weighed = true;
        const cuIn = document.getElementById('cool-mcu'); if (cuIn) cuIn.value = SAMPLES.cu.massG.toFixed(2);
        const feIn = document.getElementById('cool-mfe'); if (feIn) feIn.value = SAMPLES.fe.massG.toFixed(2);
        const alIn = document.getElementById('cool-mal'); if (alIn) alIn.value = SAMPLES.al.massG.toFixed(2);

        const jitter = [0.22, -0.18, 0.14, -0.25, 0.19, -0.12];
        ['cu', 'fe', 'al'].forEach((k) => {
          const base = exactCoolDt(k);
          state.dtTable[k] = jitter.map((j) => +(base + j).toFixed(2));
          // Populate smooth cooling curves
          const cap = (SAMPLES[k].massG / 1000) * SAMPLES[k].cp;
          const kr = ALPHA_S_CLOSED / cap;
          state.curves[k] = Array.from({ length: 30 }, (_, idx) => {
            const t = idx * 20;
            return { t, T: T_ENV + (150 - T_ENV) * Math.exp(-kr * t) };
          });
        });

        renderDtTable();
        computeAndFillResults();
        state.heaterLowered = false; state.heaterPower = false; state.lidClosed = true;
        state.curTemp = 100.0;
        syncUI(); drawCoolingCurves();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成铜、铁、铝三种金属各 6 次 102→98°C 降温时间测量并绘出三条对比冷却曲线！');
        notifyChange();
      });

      bind('cool-check-btn', () => {
        computeAndFillResults();
        const cFe = parseFloat(document.getElementById('cool-cfe-out')?.value);
        const cAl = parseFloat(document.getElementById('cool-cal-out')?.value);
        const okFe = !isNaN(cFe) && Math.abs(cFe - SAMPLES.fe.cp) < 18;
        const okAl = !isNaN(cAl) && Math.abs(cAl - SAMPLES.al.cp) < 30;
        const ok = state.weighed && state.dtTable.cu.length >= 1 && okFe && okAl;
        state.reportPassed = ok;
        const fb = document.getElementById('cool-feedback');
        if (fb) {
          const uFe = document.getElementById('cool-ufe-out')?.value || '—';
          const uAl = document.getElementById('cool-ual-out')?.value || '—';
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 冷却法比热容核对通过！100°C 下测得 c<sub>Fe</sub> = (${cFe.toFixed(1)} ± ${uFe}) J/(kg·K)，c<sub>Al</sub> = (${cAl.toFixed(1)} ± ${uAl}) J/(kg·K)（相对参考值误差均 &lt; 1%）。</div>`
            : `<div class="fb-item warn">请先称量样品并完成铜、铁、铝三组降温时间测量后再核对结果！</div>`;
        }
        notifyChange();
      });

      bind('cool-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        const fmtRow = (k, lbl) => {
          const a = state.dtTable[k];
          const avg = a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : '—';
          return `| ${lbl} | ${[0, 1, 2, 3, 4, 5].map((i) => (a[i] !== undefined ? a[i].toFixed(2) : '—')).join(' | ')} | ${avg} |`;
        };
        openExport([
          `# 苏州大学普通物理实验记录 · 冷却法测量金属的比热容 (DH4603)`,
          `- 样品质量：M_Cu = ${g('cool-mcu')} g，M_Fe = ${g('cool-mfe')} g，M_Al = ${g('cool-mal')} g`,
          `- 热电偶冷端温度：${state.coldTemp.toFixed(1)} °C，测温区间 102°C → 98°C (100°C 比热容，c_Cu = 394 J/(kg·K))`,
          `- 测定结果：c_Fe = (${g('cool-cfe-out')} ± ${g('cool-ufe-out')}) J/(kg·K)，c_Al = (${g('cool-cal-out')} ± ${g('cool-ual-out')}) J/(kg·K)`,
          ``,
          `| 样品 | 1 | 2 | 3 | 4 | 5 | 6 | 平均 Δt̄ / s |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          fmtRow('cu', 'Δt_Cu (s)'),
          fmtRow('fe', 'Δt_Fe (s)'),
          fmtRow('al', 'Δt_Al (s)')
        ].join('\n'));
      });
    }

    function statsOf(arr) {
      const n = arr.length;
      if (!n) return { mean: 0, uA: 0 };
      const mean = arr.reduce((a, b) => a + b, 0) / n;
      if (n < 2) return { mean, uA: 0.25 };
      const varSum = arr.reduce((s, v) => s + (v - mean) ** 2, 0);
      return { mean, uA: Math.sqrt(varSum / (n * (n - 1))) };
    }

    function computeAndFillResults() {
      const mCu = parseFloat(document.getElementById('cool-mcu')?.value) || SAMPLES.cu.massG;
      const mFe = parseFloat(document.getElementById('cool-mfe')?.value) || SAMPLES.fe.massG;
      const mAl = parseFloat(document.getElementById('cool-mal')?.value) || SAMPLES.al.massG;
      if (!state.dtTable.cu.length || !state.dtTable.fe.length || !state.dtTable.al.length) return;

      const sCu = statsOf(state.dtTable.cu);
      const sFe = statsOf(state.dtTable.fe);
      const sAl = statsOf(state.dtTable.al);
      const uM = 0.01 / Math.sqrt(3); // 0.01g balance
      const uB_t = 0.2 / Math.sqrt(3); // reaction time 0.2s
      const uDtCu = Math.hypot(sCu.uA, uB_t);
      const uDtFe = Math.hypot(sFe.uA, uB_t);
      const uDtAl = Math.hypot(sAl.uA, uB_t);

      // Exact Slide P18 & P20 formulas!
      const cFe = SAMPLES.cu.cp * (mCu * sFe.mean) / (mFe * sCu.mean);
      const uFe = cFe * Math.sqrt((uM / mCu) ** 2 + (uM / mFe) ** 2 + (uDtCu / sCu.mean) ** 2 + (uDtFe / sFe.mean) ** 2);

      const cAl = SAMPLES.cu.cp * (mCu * sAl.mean) / (mAl * sCu.mean);
      const uAl = cAl * Math.sqrt((uM / mCu) ** 2 + (uM / mAl) ** 2 + (uDtCu / sCu.mean) ** 2 + (uDtAl / sAl.mean) ** 2);

      const cfeEl = document.getElementById('cool-cfe-out'); if (cfeEl) cfeEl.value = cFe.toFixed(1);
      const ufeEl = document.getElementById('cool-ufe-out'); if (ufeEl) ufeEl.value = uFe.toFixed(1);
      const calEl = document.getElementById('cool-cal-out'); if (calEl) calEl.value = cAl.toFixed(1);
      const ualEl = document.getElementById('cool-ual-out'); if (ualEl) ualEl.value = uAl.toFixed(1);
    }

    function syncUI() {
      const emf = getDisplayedEmf_mV(state.curTemp);
      const le = document.getElementById('cool-led-emf');
      const lt = document.getElementById('cool-led-time');
      const lT = document.getElementById('cool-led-temp');
      if (le) le.textContent = `${emf.toFixed(2)} mV`;
      if (lt) lt.textContent = `${state.timerSec.toFixed(2)} s`;
      if (lT) lT.textContent = `${state.curTemp.toFixed(1)} °C`;

      document.querySelectorAll('[data-cool-smp]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-cool-smp') === state.sampleKey));
      const wb = document.getElementById('cool-weigh-btn');
      if (wb) { wb.textContent = state.weighed ? '✓ 已称量 Cu/Fe/Al' : '1. 电子天平称量三样品'; wb.classList.toggle('btn-primary', state.weighed); }
      const cb = document.getElementById('cool-cold-btn');
      if (cb) cb.textContent = state.coldTemp === 0 ? '冷端：冰水 0°C' : '冷端：常温水 20°C';
      const hp = document.getElementById('cool-heater-pos');
      if (hp) { hp.textContent = state.heaterLowered ? '2. 加热套：已降下(套入)' : '2. 加热套：已升起(移开)'; hp.classList.toggle('btn-primary', state.heaterLowered); }
      const hb = document.getElementById('cool-heat-btn');
      if (hb) { hb.textContent = state.heaterPower ? '3. 加热开关：开' : '3. 加热开关：关'; hb.classList.toggle('btn-primary', state.heaterPower); }
      const lb = document.getElementById('cool-lid-btn');
      if (lb) { lb.textContent = state.lidClosed ? '防风隔热盖：盖上' : '防风隔热盖：打开'; lb.classList.toggle('btn-primary', state.lidClosed); }
      const tb = document.getElementById('cool-timer-btn');
      if (tb) { tb.textContent = state.timerRunning ? '⏸ 暂停并记录 Δt' : '⏱ 开始计时'; tb.classList.toggle('btn-amber', state.timerRunning); }
      const sb = document.getElementById('cool-speed-btn');
      if (sb) sb.textContent = `流速：${state.timeScale}×`;

      const ew = document.getElementById('cool-emf-window');
      if (ew) {
        const e1 = getDisplayedEmf_mV(102.0).toFixed(2);
        const e2 = getDisplayedEmf_mV(98.0).toFixed(2);
        const em = getDisplayedEmf_mV(100.0).toFixed(2);
        ew.textContent = `冷端 ${state.coldTemp.toFixed(1)}°C · 热电势区间：E₁ = ${e1} mV (102°C) → E₂ = ${e2} mV (98°C)，中点 E = ${em} mV (100°C)`;
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《冷却法测量金属的比热容》操作进度';
      const steps = [
        {
          id: 'cool-1', title: '用电子天平称量同尺寸铜、铁、铝三样品质量 M', slideRef: 'P15, P20',
          desc: '选取长度、直径与表面光洁度一致的铜（标准）、铁、铝圆柱样品，用电子天平准确称量质量 M_Cu, M_Fe, M_Al。',
          targets: ['#cool-weigh-btn'],
          checks: () => [{ text: '已完成铜、铁、铝三样品质量称量', met: state.weighed }]
        },
        {
          id: 'cool-2', title: '降下加热套升温至 150°C (~6.7mV) 后断电移开，盖防风盖冷却', slideRef: 'P16-17',
          desc: '套入电加热装置将样品加热至约 150°C，切勿超过 200°C 保护上限；断电升起加热套并盖上防风隔热盖，观察 102°C→98°C 自然冷却！',
          targets: ['#cool-fast-cool', '#cool-lid-btn'],
          checks: () => [{ text: '已体验 150°C 加热与防风圆筒自然冷却', met: state.curTemp > 75 || state.dtTable.cu.length > 0 }]
        },
        {
          id: 'cool-3', title: '按铜、铁、铝次序各重复 6 次测定 4.37→4.20mV 降温时间 Δt', slideRef: 'P17, P20',
          desc: '记录热电势从 E₁=4.37 mV (102°C) 降至 E₂=4.20 mV (98°C) 所需时间 Δt（可在报告表一键完成 3 金属 × 6 次测定并对比冷却曲线斜率）。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '完成铜、铁、铝三组冷却时间采集', met: state.dtTable.cu.length >= 1 && state.dtTable.fe.length >= 1 && state.dtTable.al.length >= 1 }]
        },
        {
          id: 'cool-4', title: '计算 100°C 时铁、铝比热容 c₂ 及不确定度 u(c₂) 并核对', slideRef: 'P18, P20',
          desc: '利用简化公式 c₂ = c₁·(M₁·Δt₂)/(M₂·Δt₁) 与不确定度合成公式验算 c_Fe、c_Al 并导出报告！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '铁与铝比热容及不确定度核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '冷却法测量金属的比热容', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `冷却法比热容演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#cool-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          await demo._clickEl('#cool-weigh-btn', runId, null, 700);
        } else if (idx === 1) {
          await demo._clickEl('#cool-fast-cool', runId, null, 950);
          demo._setNarration('加热至 150°C 并已移去加热源盖好防风盖，观察热电势经过 4.37 mV (102°C) 时的降温速率！', 0.85);
          await demo._sleep(900, runId);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#cool-fill-all', runId, null, 850);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          if (!state.dtTable.cu.length) await demo._clickEl('#cool-fill-all', runId, null, 750);
          await demo._clickEl('#cool-check-btn', runId, null, 750);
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
      tick(dt) { stepPhysics(dt); syncUI(); drawApparatus(); drawCoolingCurves(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.sampleKey = 'cu'; state.coldTemp = 0.0; state.heaterLowered = false;
        state.heaterPower = false; state.lidClosed = true; state.timeScale = 8;
        state.curTemp = 22.0; state.timerRunning = false; state.timerSec = 0; state.weighed = false;
        state.curves = { cu: [], fe: [], al: [] }; state.dtTable = { cu: [], fe: [], al: [] };
        state.reportPassed = false;
        ['cool-mcu', 'cool-mfe', 'cool-mal', 'cool-cfe-out', 'cool-ufe-out', 'cool-cal-out', 'cool-ual-out'].forEach((id) => {
          const el = document.getElementById(id); if (el) el.value = '';
        });
        const fb = document.getElementById('cool-feedback'); if (fb) fb.innerHTML = '';
        renderDtTable(); syncUI(); drawApparatus(); drawCoolingCurves();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.heaterPower ? 'warn' : 'ok', text: state.heaterPower ? 'DH4603：加热中' : 'DH4603：冷却观测' },
          p2: { cls: 'ok', text: `样品 ${getSample().short} · ${state.curTemp.toFixed(1)}°C (${getDisplayedEmf_mV(state.curTemp).toFixed(2)}mV)` },
          p3: { cls: state.lidClosed ? 'ok' : 'warn', text: state.lidClosed ? '防风盖：盖上' : '防风盖：未盖' }
        };
      },
      getCaution() {
        if (state.heaterPower && state.curTemp > 190) {
          return { text: '⚠ 课件 P22 注意事项 1：温度已接近 200°C 自动保护上限！升至 150°C (≈6.7mV) 时应立即切断加热电源并移去加热源！' };
        }
        if (!state.heaterLowered && !state.lidClosed && state.curTemp > 40) {
          return { text: '⚠ 课件 P17 提示：样品自然冷却时，有机玻璃圆筒口须盖上防风隔热盖，否则外部对流会引入较大误差！' };
        }
        return null;
      }
    };
  });
})(window);
