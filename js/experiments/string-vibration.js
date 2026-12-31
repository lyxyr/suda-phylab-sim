/* ==========================================================================
   实验 MC-07：弦振动的研究 (1:1 FD-SWE-II 弦线上驻波实验仪)
   严格对照苏州大学物理实验教学示范中心课件 P1~P44（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const MASS_LIST = [25.0, 50.0, 75.0, 100.0, 125.0, 150.0]; // g (课件 P37: 25.0+, 50.0+, ..., 150.0+)

  global.SudaLab.registerPlugin('string-vibration', function createStringVibrationPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P37 参数：g = 9.74 m/s², 线密度 ρ = 2.75 × 10⁻⁴ kg/m, 砝码盘 m0 = 10.0 g
    const G_SLIDE = 9.74;
    const TRUE_RHO = 2.75e-4; // kg/m
    const M0_G = 10.0;        // 砝码盘质量 g
    const RAIL_MAX_CM = 120.0;

    const state = {
      power: false,
      freqHz: 80.00,      // 推荐工作区 50~90 Hz (面板 0~200 Hz)
      ampPct: 75,         // 机械振动源幅度调节 (%)
      massIdx: 0,         // 当前选中的砝码档位 0..5 -> 25..150 g
      x1Cm: 12.0,         // 靠近振动源的可动刀口支架 ④ (第一波节)
      x2Cm: 78.0,         // 可动刀口 D ⑤
      phase: 0,           // 动画相位
      resonanceFound: false,
      rowsCaptured: 0,
      reportPassed: false
    };

    let guideEngine = null;
    let logPlotPts = []; // [{ lgT, lgLam }]

    function getTotalMassG(idx = state.massIdx) {
      return MASS_LIST[idx] + M0_G;
    }

    function getTensionN(idx = state.massIdx) {
      return getTotalMassG(idx) * 1e-3 * G_SLIDE;
    }

    function getWavePhysics(idx = state.massIdx, freq = state.freqHz) {
      const T = getTensionN(idx);
      const v = Math.sqrt(T / TRUE_RHO);
      const lamM = v / Math.max(10, freq);
      const halfLamCm = (lamM / 2) * 100;
      const Lcm = Math.abs(state.x2Cm - state.x1Cm);
      const ratio = Lcm / halfLamCm;
      const nNearest = Math.max(1, Math.round(ratio));
      const detune = ratio - nNearest;
      // 品质因数 Q = 20 的驻波共振包络
      const Q = 20;
      const resGain = 1 / Math.sqrt(1 + Math.pow(2 * Q * detune, 2));
      const isClearNode = state.power && state.ampPct >= 20 && Math.abs(detune) < 0.035;
      return { T, v, lamM, halfLamCm, Lcm, ratio, nNearest, detune, resGain, isClearNode };
    }

    function computeOptimalX2(idx = state.massIdx, freq = state.freqHz) {
      const T = getTensionN(idx);
      const halfLamCm = (Math.sqrt(T / TRUE_RHO) / Math.max(10, freq)) * 50;
      // 优先在轨道内取 n=2~4 个半波，使 45cm <= L <= 98cm
      let bestN = 2;
      for (let n = 4; n >= 1; n--) {
        const L = n * halfLamCm;
        if (state.x1Cm + L <= 112.0 && L >= 35.0) {
          bestN = n;
          break;
        }
      }
      const x2 = Math.min(115.0, Math.max(state.x1Cm + 15, state.x1Cm + bestN * halfLamCm));
      return { x2: +x2.toFixed(2), n: bestN, halfLamCm };
    }

    function renderBenchCanvas() {
      const c = document.getElementById('str-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 460;
      const H = 178;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // 深色实验室背景
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0e1720');
      bg.addColorStop(1, '#14222f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const phys = getWavePhysics();
      const railL = 56;
      const railR = W - 64;
      const railW = railR - railL;
      const strY = 74;
      const xOf = (cm) => railL + (cm / RAIL_MAX_CM) * railW;

      // 导轨主体与标尺 (0 ~ 120 cm)
      ctx.fillStyle = '#25313e';
      ctx.fillRect(railL - 8, 122, railW + 18, 22);
      ctx.strokeStyle = '#5c7085';
      ctx.lineWidth = 1;
      ctx.strokeRect(railL - 8, 122, railW + 18, 22);

      ctx.fillStyle = '#9fb0c6';
      ctx.strokeStyle = '#7a8ea3';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      for (let cm = 0; cm <= 120; cm += 5) {
        const px = xOf(cm);
        const major = cm % 20 === 0;
        ctx.beginPath();
        ctx.moveTo(px, 122);
        ctx.lineTo(px, 122 + (major ? 10 : 5));
        ctx.stroke();
        if (major) ctx.fillText(`${cm}`, px, 141);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#7e93ab';
      ctx.fillText('标尺 (cm)', railL - 4, 158);

      // 左侧机械振动源机壳 + 振簧片 ②
      ctx.fillStyle = '#394654';
      ctx.fillRect(10, 52, 42, 72);
      ctx.strokeStyle = '#708499';
      ctx.strokeRect(10, 52, 42, 72);
      ctx.fillStyle = state.power ? '#42f59b' : '#475569';
      ctx.beginPath();
      ctx.arc(22, 65, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('振动源', 31, 90);
      ctx.fillText('①②', 31, 103);

      // 振簧片动态微振
      const reedDy = state.power ? Math.sin(state.phase) * 3.5 * (state.ampPct / 100) : 0;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(46, strY);
      ctx.lineTo(railL, strY + reedDy);
      ctx.stroke();

      // 固定滑轮 ⑦ (右侧)
      const pulleyX = railR + 14;
      const pulleyY = strY + 10;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pulleyX, pulleyY, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(pulleyX, pulleyY, 3, 0, Math.PI * 2);
      ctx.fill();
      // 滑轮支架
      ctx.strokeStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(pulleyX, pulleyY + 3);
      ctx.lineTo(pulleyX - 8, 122);
      ctx.stroke();

      // 砝码盘与叠加砝码 ⑧
      const hangX = pulleyX + 10;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(hangX, pulleyY);
      ctx.lineTo(hangX, 134);
      ctx.stroke();
      // 砝码盘
      ctx.fillStyle = '#b45309';
      ctx.fillRect(hangX - 14, 152, 28, 4);
      // 根据质量绘制叠加砝码块 (每 25g 一片)
      const nWeights = state.massIdx + 1;
      for (let w = 0; w < nWeights; w++) {
        const wy = 148 - w * 4.2;
        ctx.fillStyle = w % 2 === 0 ? '#cbd5e1' : '#94a3b8';
        ctx.fillRect(hangX - 11, wy, 22, 3.4);
      }
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${getTotalMassG().toFixed(0)}g`, hangX, 169);

      // 弦线分段绘制：左段 (振动源->x1), 中间主测段 (x1->x2), 右段 (x2->滑轮)
      const px1 = xOf(state.x1Cm);
      const px2 = xOf(state.x2Cm);

      // 左段 & 右段拉紧弦线
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(railL, strY + reedDy);
      ctx.lineTo(px1, strY);
      ctx.moveTo(px2, strY);
      ctx.lineTo(pulleyX, strY);
      ctx.stroke();

      // 主测段驻波渲染 (x1 ~ x2)
      const baseAmp = state.power ? (3.5 + 24.0 * (state.ampPct / 100) * phys.resGain) : 0;
      const kWave = Math.PI / (phys.halfLamCm / RAIL_MAX_CM * railW);
      const spanPx = Math.max(4, px2 - px1);

      if (state.power && baseAmp > 0.5) {
        // 驻波视觉暂留包络阴影
        ctx.fillStyle = phys.isClearNode ? 'rgba(72, 229, 194, 0.16)' : 'rgba(251, 191, 36, 0.10)';
        ctx.beginPath();
        for (let i = 0; i <= 140; i++) {
          const u = i / 140;
          const x = px1 + u * spanPx;
          const env = phys.isClearNode
            ? Math.abs(Math.sin(phys.nNearest * Math.PI * u))
            : Math.abs(Math.sin(kWave * (x - px1))) * 0.65 + 0.25 * (1 - phys.resGain);
          const y = strY - baseAmp * env;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        for (let i = 140; i >= 0; i--) {
          const u = i / 140;
          const x = px1 + u * spanPx;
          const env = phys.isClearNode
            ? Math.abs(Math.sin(phys.nNearest * Math.PI * u))
            : Math.abs(Math.sin(kWave * (x - px1))) * 0.65 + 0.25 * (1 - phys.resGain);
          ctx.lineTo(x, strY + baseAmp * env);
        }
        ctx.closePath();
        ctx.fill();

        // 绘制 3 条不同瞬间相位的弦线轨迹（模拟肉眼残影）
        const phaseOffsets = [0, 1.05, 2.1];
        phaseOffsets.forEach((po, idxP) => {
          ctx.strokeStyle = idxP === 0
            ? (phys.isClearNode ? '#48e5c2' : '#fbbf24')
            : (phys.isClearNode ? 'rgba(72,229,194,0.38)' : 'rgba(251,191,36,0.28)');
          ctx.lineWidth = idxP === 0 ? 2.1 : 1.1;
          ctx.beginPath();
          const ph = state.phase + po;
          for (let i = 0; i <= 140; i++) {
            const u = i / 140;
            const x = px1 + u * spanPx;
            let dy;
            if (phys.isClearNode) {
              dy = baseAmp * Math.sin(phys.nNearest * Math.PI * u) * Math.cos(ph);
            } else {
              // 失谐时入射波+反射波叠加不完全抵消，波节晃动模糊
              const fwd = Math.sin(kWave * (x - px1) - ph);
              const ref = -0.82 * Math.sin(kWave * (2 * spanPx - (x - px1)) - ph);
              dy = baseAmp * 0.55 * (fwd + ref) * Math.sin(Math.PI * Math.min(1, u * 18)) * Math.sin(Math.PI * Math.min(1, (1 - u) * 18));
            }
            if (i === 0) ctx.moveTo(x, strY + dy); else ctx.lineTo(x, strY + dy);
          }
          ctx.stroke();
        });

        // 当驻波清晰时标注每个波节与波腹
        if (phys.isClearNode) {
          for (let k = 0; k <= phys.nNearest; k++) {
            const nx = px1 + (k / phys.nNearest) * spanPx;
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.arc(nx, strY, 3.2, 0, Math.PI * 2);
            ctx.fill();
            if (k < phys.nNearest) {
              const ax = px1 + ((k + 0.5) / phys.nNearest) * spanPx;
              ctx.fillStyle = '#7efad3';
              ctx.font = '700 9px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillText(`腹${k + 1}`, ax, strY - baseAmp - 5);
            }
          }
        }
      } else {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px1, strY);
        ctx.lineTo(px2, strY);
        ctx.stroke();
      }

      // 可动刀口支架 ④ (x1) 与可动刀口 D ⑤ (x2)
      const drawBridge = (px, label, color) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(px, strY + 1);
        ctx.lineTo(px - 6, 122);
        ctx.lineTo(px + 6, 122);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, px, 118);
      };
      drawBridge(px1, `④ x₁=${state.x1Cm.toFixed(1)}`, '#38bdf8');
      drawBridge(px2, `⑤ D x₂=${state.x2Cm.toFixed(1)}`, '#f7c010');

      // 顶部状态 HUD
      ctx.fillStyle = 'rgba(15, 23, 32, 0.82)';
      ctx.fillRect(8, 6, W - 16, 21);
      ctx.fillStyle = phys.isClearNode ? '#42f59b' : '#cbd5e1';
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      const statusText = !state.power
        ? '数显机械振动源未通电 · 请先点击「电源开关」'
        : (phys.isClearNode
          ? `★ 驻波共振锁定！半波数 n=${phys.nNearest} · L=${phys.Lcm.toFixed(2)} cm · 实测 λ=${(2 * phys.Lcm / phys.nNearest).toFixed(2)} cm`
          : `失谐状态 (L/(λ/2)=${phys.ratio.toFixed(2)}) · 请微调可动刀口 D (x₂) 使波节清晰、振幅最大`);
      ctx.fillText(statusText, 14, 20);

      ctx.restore();
    }

    function drawLogPlot() {
      const c = document.getElementById('str-log-canvas');
      if (!c) return;
      const W = c.clientWidth || 320;
      const H = 140;
      c.width = W * 2;
      c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);

      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);
      const padL = 38, padR = 14, padT = 18, padB = 22;

      // 坐标范围 lgT ∈ [-0.60, +0.30], lgλ ∈ [-0.45, +0.10]
      const xOf = (lgT) => padL + ((lgT - (-0.60)) / 0.90) * (W - padL - padR);
      const yOf = (lgL) => (H - padB) - ((lgL - (-0.45)) / 0.55) * (H - padT - padB);

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL, H - padB);
      ctx.lineTo(W - padR, H - padB);
      ctx.stroke();

      // 理论参考线 (斜率 0.500)
      const bTheory = -0.5 * Math.log10(TRUE_RHO) - Math.log10(state.freqHz);
      ctx.strokeStyle = 'rgba(72, 229, 194, 0.42)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xOf(-0.55), yOf(0.5 * (-0.55) + bTheory));
      ctx.lineTo(xOf(0.25), yOf(0.5 * 0.25 + bTheory));
      ctx.stroke();
      ctx.setLineDash([]);

      if (logPlotPts.length >= 2) {
        const sorted = [...logPlotPts].sort((a, b) => a.lgT - b.lgT);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        sorted.forEach((p, i) => {
          if (i === 0) ctx.moveTo(xOf(p.lgT), yOf(p.lgLam));
          else ctx.lineTo(xOf(p.lgT), yOf(p.lgLam));
        });
        ctx.stroke();
      }
      ctx.fillStyle = '#f7c010';
      logPlotPts.forEach((p) => {
        ctx.beginPath();
        ctx.arc(xOf(p.lgT), yOf(p.lgLam), 3.0, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.fillStyle = '#9fb0c6';
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('lg λ vs lg T（虚线为理论斜率 k = 1/2 = 0.500）', padL + 4, 13);
      ctx.fillText('lg T', W - 30, H - 6);
      ctx.fillText('lg λ', 4, padT + 8);
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="str-bench-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-SWE-II 弦线上驻波实验仪 &amp; 数显机械振动源</span>
            <span class="hw-box-model">f=0~200Hz (推荐 50~90Hz) · g=9.74m/s² · ρ=2.75×10⁻⁴ kg/m</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:7px 10px;border-radius:8px;border:1px solid #484f56;display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div>
                <div style="font-size:10px;color:#9fb0c6;">振动频率指示 f (Hz)</div>
                <div style="font-size:10px;color:#64748b;">砝码盘 m₀ = 10.0 g</div>
              </div>
              <div class="led-display off" id="str-freq-led">80.00 Hz</div>
            </div>
            <div style="background:#1c2126;padding:7px 10px;border-radius:8px;border:1px solid #484f56;display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div>
                <div style="font-size:10px;color:#9fb0c6;">张力 T &amp; 驻波共振度</div>
                <div style="font-size:10px;color:#64748b;" id="str-tension-sub">T = 0.341 N</div>
              </div>
              <div class="led-display amber off" id="str-res-led">失谐</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:10px;">
            <canvas id="str-canvas" height="178"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：数显振动源控制面板 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
                <button class="btn btn-sm" id="str-pwr-btn">电源开关：关</button>
                <button class="btn btn-sm" id="str-freq-down">▼ 减小频率</button>
                <button class="btn btn-sm" id="str-freq-up">▲ 增加频率</button>
                <button class="btn btn-sm btn-amber" id="str-reset-btn">复位清零</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div>
                  <div style="font-size:10.5px;font-weight:800;margin-bottom:2px;">频率 f (50~90Hz)：<strong id="str-f-val">80.00</strong></div>
                  <input type="range" class="lab-slider" id="str-freq-slider" min="50" max="90" step="0.5" value="80" />
                </div>
                <div>
                  <div style="font-size:10.5px;font-weight:800;margin-bottom:2px;">幅度调节：<strong id="str-amp-val">75%</strong></div>
                  <input type="range" class="lab-slider" id="str-amp-slider" min="10" max="100" step="5" value="75" />
                </div>
              </div>
            </div>

            <!-- 右：砝码张力切换 + 可动刀口支架 ④/⑤ 调节 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="font-size:10.5px;font-weight:800;margin-bottom:4px;">砝码质量 m（加砝码盘 m₀ = 10.0 g）：</div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:7px;">
                ${MASS_LIST.map((m, i) => `<button class="rc-preset-btn ${i === 0 ? 'active' : ''}" data-str-mass="${i}">${m.toFixed(0)}g</button>`).join('')}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div>
                  <div style="font-size:10.5px;font-weight:800;">刀口④ x₁：<strong id="str-x1-val">12.0 cm</strong></div>
                  <input type="range" class="lab-slider" id="str-x1-slider" min="6" max="24" step="0.2" value="12.0" />
                </div>
                <div>
                  <div style="font-size:10.5px;font-weight:800;">刀口D x₂：<strong id="str-x2-val">78.0 cm</strong></div>
                  <input type="range" class="lab-slider" id="str-x2-slider" min="32" max="115" step="0.1" value="78.0" />
                </div>
              </div>
              <div style="margin-top:6px;display:flex;justify-content:flex-end;">
                <button class="btn btn-sm btn-primary" id="str-snap-btn">精调刀口至清晰驻波</button>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>数据记录表（课件 P37 · g=9.74 m/s², ρ=2.75×10⁻⁴ kg/m）</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-sm" id="str-cap-cur">记录本组</button>
              <button class="btn btn-sm btn-primary" id="str-cap-all">采集 6 组驻波</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:7px;font-size:11px;">
            <div>砝码盘 m₀ (g)：<input class="suda-input" id="str-m0-in" style="width:62px;" value="10.0" /></div>
            <div>频率 f (Hz)：<input class="suda-input" id="str-f-in" style="width:68px;" value="80.00" /></div>
          </div>
          <div class="report-table-wrap" style="max-height:178px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>m+m₀/g</th><th>x₁/cm</th><th>x₂/cm</th><th>L/cm</th><th>n</th><th>λ/m</th><th>T/N</th><th>lg λ</th><th>lg T</th></tr>
              </thead>
              <tbody>
                ${MASS_LIST.map((m, i) => `
                  <tr>
                    <td class="readonly-cell">${m.toFixed(1)}+${M0_G.toFixed(0)}</td>
                    <td><input class="suda-input" id="str-x1-${i}" style="width:42px;" /></td>
                    <td><input class="suda-input" id="str-x2-${i}" style="width:46px;" /></td>
                    <td><input class="suda-input" id="str-L-${i}" style="width:44px;" readonly /></td>
                    <td><input class="suda-input" id="str-n-${i}" style="width:28px;" /></td>
                    <td><input class="suda-input" id="str-lam-${i}" style="width:48px;" readonly /></td>
                    <td><input class="suda-input" id="str-T-${i}" style="width:46px;" readonly /></td>
                    <td><input class="suda-input" id="str-lglam-${i}" style="width:50px;" readonly /></td>
                    <td><input class="suda-input" id="str-lgT-${i}" style="width:50px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>lg λ – lg T 线性验证（课件 P18, P37）</span>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="str-log-canvas" height="140"></canvas>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="formula-note" style="margin:0;">拟合斜率 k：<input class="suda-input" id="str-slope-out" style="width:68px;" placeholder="0.500" /></div>
            <div class="formula-note" style="margin:0;">反推 ρ (10⁻⁴ kg/m)：<input class="suda-input" id="str-rho-out" style="width:68px;" placeholder="2.75" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="str-check-btn" style="flex:1;">拟合斜率并核对结果</button>
          <button class="btn" id="str-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="str-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《弦振动的研究》核心公式与注意事项（课件 P10–P41）</h4>
        <ul>
          <li><strong>横波波速与波长关系</strong>：拉紧弦线张力 <strong>T = (m + m₀) g</strong>，线密度为 ρ，波速 <strong>v = √(T / ρ)</strong>，则波长 <strong>λ = (1 / f) · √(T / ρ)</strong>。</li>
          <li><strong>驻波测量波长</strong>：两端固定形成驻波时 <strong>L = |x₁ - x₂| = n · (λ / 2)</strong>（n 为两波节间半波数），故 <strong>λ = 2L / n</strong>。</li>
          <li><strong>对数直线验证（P18）</strong>：两边取常用对数得 <strong>lg λ = (1/2) lg T - (1/2) lg ρ - lg f</strong>。以 lg λ 对 lg T 作图应为直线，理论斜率 <strong>k = 1/2 = 0.500</strong>，截距可校验弦线线密度 ρ = 2.75 × 10⁻⁴ kg/m。</li>
          <li><strong>注意事项（P41）</strong>：测量时应保持砝码静止不晃动；若发生机械共振应减小振幅或改变频率；实验完毕立即取下所有砝码放好。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderBenchCanvas();
      drawLogPlot();
    }

    function fillRow(idx, x1, x2, n, fHz) {
      const Lcm = Math.abs(x2 - x1);
      const lamM = (2 * Lcm / 100) / n;
      const T = getTensionN(idx);
      const lgLam = Math.log10(lamM);
      const lgT = Math.log10(T);
      const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setV(`str-x1-${idx}`, x1.toFixed(2));
      setV(`str-x2-${idx}`, x2.toFixed(2));
      setV(`str-L-${idx}`, Lcm.toFixed(2));
      setV(`str-n-${idx}`, String(n));
      setV(`str-lam-${idx}`, lamM.toFixed(4));
      setV(`str-T-${idx}`, T.toFixed(4));
      setV(`str-lglam-${idx}`, lgLam.toFixed(4));
      setV(`str-lgT-${idx}`, lgT.toFixed(4));
      const fIn = document.getElementById('str-f-in');
      if (fIn) fIn.value = fHz.toFixed(2);
      rebuildLogPlotFromTable();
    }

    function rebuildLogPlotFromTable() {
      logPlotPts = [];
      let count = 0;
      for (let i = 0; i < MASS_LIST.length; i++) {
        const lgL = parseFloat(document.getElementById(`str-lglam-${i}`)?.value);
        const lgT = parseFloat(document.getElementById(`str-lgT-${i}`)?.value);
        if (!isNaN(lgL) && !isNaN(lgT)) {
          logPlotPts.push({ lgT, lgLam: lgL });
          count++;
        }
      }
      state.rowsCaptured = count;
      drawLogPlot();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('str-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('str-reset-btn', () => {
        state.power = false;
        global.SudaLab.playClick('key');
        global.SudaLab.showToast('已按复位键，数显管清零停止振动');
        syncUI(); notifyChange();
      });

      bind('str-freq-down', () => {
        state.freqHz = Math.max(50, +(state.freqHz - 1.0).toFixed(2));
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('str-freq-up', () => {
        state.freqHz = Math.min(90, +(state.freqHz + 1.0).toFixed(2));
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      const fSl = document.getElementById('str-freq-slider');
      if (fSl) fSl.addEventListener('input', () => {
        state.freqHz = parseFloat(fSl.value);
        syncUI(); notifyChange();
      });

      const aSl = document.getElementById('str-amp-slider');
      if (aSl) aSl.addEventListener('input', () => {
        state.ampPct = parseFloat(aSl.value);
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-str-mass]').forEach((b) => {
        b.addEventListener('click', () => {
          state.massIdx = parseInt(b.getAttribute('data-str-mass'), 10);
          global.SudaLab.playClick('detent');
          syncUI(); notifyChange();
        });
      });

      const x1Sl = document.getElementById('str-x1-slider');
      if (x1Sl) x1Sl.addEventListener('input', () => {
        state.x1Cm = parseFloat(x1Sl.value);
        if (state.x2Cm < state.x1Cm + 15) state.x2Cm = state.x1Cm + 15;
        if (getWavePhysics().isClearNode) state.resonanceFound = true;
        syncUI(); notifyChange();
      });

      const x2Sl = document.getElementById('str-x2-slider');
      if (x2Sl) x2Sl.addEventListener('input', () => {
        state.x2Cm = Math.max(state.x1Cm + 15, parseFloat(x2Sl.value));
        if (getWavePhysics().isClearNode) state.resonanceFound = true;
        syncUI(); notifyChange();
      });

      bind('str-snap-btn', () => {
        state.power = true;
        const opt = computeOptimalX2(state.massIdx, state.freqHz);
        state.x2Cm = opt.x2;
        state.resonanceFound = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已精调刀口 D 至 x₂ = ${opt.x2.toFixed(2)} cm，呈现清晰 ${opt.n} 个半波驻波！`);
        syncUI(); notifyChange();
      });

      bind('str-cap-cur', () => {
        if (!state.power) state.power = true;
        let phys = getWavePhysics();
        if (!phys.isClearNode) {
          const opt = computeOptimalX2(state.massIdx, state.freqHz);
          state.x2Cm = opt.x2;
          phys = getWavePhysics();
        }
        state.resonanceFound = true;
        fillRow(state.massIdx, state.x1Cm, state.x2Cm, phys.nNearest, state.freqHz);
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已记录 m=${MASS_LIST[state.massIdx]}g 驻波数据：n=${phys.nNearest}, λ=${(2 * phys.Lcm / 100 / phys.nNearest).toFixed(4)} m`);
        syncUI(); notifyChange();
      });

      bind('str-cap-all', () => {
        state.power = true;
        state.resonanceFound = true;
        MASS_LIST.forEach((m, i) => {
          const opt = computeOptimalX2(i, state.freqHz);
          // 加入极微小实验读数抖动 (±0.08 cm) 保持真实感
          const jitter = ((i % 2 === 0 ? 1 : -1) * 0.06);
          fillRow(i, state.x1Cm, opt.x2 + jitter, opt.n, state.freqHz);
          if (i === state.massIdx) state.x2Cm = opt.x2;
        });
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 25~150 g 全部 6 组驻波波长采集，并绘出 lg λ – lg T 关系图！');
        syncUI(); notifyChange();
      });

      bind('str-check-btn', () => {
        rebuildLogPlotFromTable();
        const fb = document.getElementById('str-feedback');
        if (logPlotPts.length < 4) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">当前仅记录 ${logPlotPts.length} 组数据，请至少采集 4~6 组不同砝码张力的驻波后再拟合核对！</div>`;
          notifyChange();
          return;
        }
        const n = logPlotPts.length;
        const mx = logPlotPts.reduce((s, p) => s + p.lgT, 0) / n;
        const my = logPlotPts.reduce((s, p) => s + p.lgLam, 0) / n;
        let sxx = 0, sxy = 0;
        logPlotPts.forEach((p) => { sxx += (p.lgT - mx) ** 2; sxy += (p.lgT - mx) * (p.lgLam - my); });
        const slope = sxy / sxx;
        const intercept = my - slope * mx;
        const fVal = parseFloat(document.getElementById('str-f-in')?.value) || state.freqHz;
        // intercept = -0.5 lg(rho) - lg(f) => lg(rho) = -2*(intercept + lg(f))
        const rhoEst = Math.pow(10, -2 * (intercept + Math.log10(fVal))) * 1e4; // in 10^-4 kg/m

        document.getElementById('str-slope-out').value = slope.toFixed(3);
        document.getElementById('str-rho-out').value = rhoEst.toFixed(2);

        const okSlope = Math.abs(slope - 0.5) < 0.03;
        const okRho = Math.abs(rhoEst - 2.75) < 0.20;
        state.reportPassed = okSlope && okRho;
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 验证通过！最小二乘斜率 k = ${slope.toFixed(3)}（理论 0.500，相对偏差 ${(Math.abs(slope - 0.5) / 0.5 * 100).toFixed(2)}%），由截距反推弦线线密度 ρ = ${rhoEst.toFixed(2)}×10⁻⁴ kg/m（标称 2.75×10⁻⁴ kg/m）！</div>`
            : `<div class="fb-item warn">拟合斜率 k = ${slope.toFixed(3)}，ρ = ${rhoEst.toFixed(2)}×10⁻⁴ kg/m，误差偏大，请检查是否均处于清晰驻波状态。</div>`;
        }
        notifyChange();
      });

      bind('str-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 弦振动的研究 (MC-07)`,
          `- 仪器：FD-SWE-II 弦线上驻波实验仪 · g = 9.74 m/s² · 标称 ρ = 2.75×10⁻⁴ kg/m`,
          `- 砝码盘 m₀ = ${g('str-m0-in')} g，振动频率 f = ${g('str-f-in')} Hz`,
          `- 拟合斜率 k = ${g('str-slope-out')}（理论 0.500），实测线密度 ρ = ${g('str-rho-out')}×10⁻⁴ kg/m`,
          ``,
          `| m+m₀ / g | x₁ / cm | x₂ / cm | L / cm | n | λ / m | T / N | lg λ | lg T |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...MASS_LIST.map((m, i) => `| ${m.toFixed(1)}+${M0_G.toFixed(0)} | ${g(`str-x1-${i}`)} | ${g(`str-x2-${i}`)} | ${g(`str-L-${i}`)} | ${g(`str-n-${i}`)} | ${g(`str-lam-${i}`)} | ${g(`str-T-${i}`)} | ${g(`str-lglam-${i}`)} | ${g(`str-lgT-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const phys = getWavePhysics();
      const fLed = document.getElementById('str-freq-led');
      const rLed = document.getElementById('str-res-led');
      if (fLed) {
        fLed.classList.toggle('off', !state.power);
        fLed.textContent = state.power ? `${state.freqHz.toFixed(2)} Hz` : '00.00 Hz';
      }
      if (rLed) {
        rLed.classList.toggle('off', !state.power);
        rLed.classList.toggle('green', phys.isClearNode);
        rLed.classList.toggle('amber', !phys.isClearNode);
        rLed.textContent = !state.power ? '待机' : (phys.isClearNode ? `n=${phys.nNearest} 清晰` : '调刀口中');
      }
      const pb = document.getElementById('str-pwr-btn');
      if (pb) {
        pb.textContent = state.power ? '电源开关：开' : '电源开关：关';
        pb.classList.toggle('btn-primary', state.power);
      }
      const tSub = document.getElementById('str-tension-sub');
      if (tSub) tSub.textContent = `T = ${phys.T.toFixed(3)} N · 波速 v = ${phys.v.toFixed(1)} m/s`;
      const fVal = document.getElementById('str-f-val');
      if (fVal) fVal.textContent = state.freqHz.toFixed(2);
      const fSl = document.getElementById('str-freq-slider');
      if (fSl) fSl.value = String(state.freqHz);
      const aVal = document.getElementById('str-amp-val');
      if (aVal) aVal.textContent = `${state.ampPct}%`;
      const aSl = document.getElementById('str-amp-slider');
      if (aSl) aSl.value = String(state.ampPct);
      const x1v = document.getElementById('str-x1-val');
      if (x1v) x1v.textContent = `${state.x1Cm.toFixed(1)} cm`;
      const x1s = document.getElementById('str-x1-slider');
      if (x1s) x1s.value = String(state.x1Cm);
      const x2v = document.getElementById('str-x2-val');
      if (x2v) x2v.textContent = `${state.x2Cm.toFixed(1)} cm`;
      const x2s = document.getElementById('str-x2-slider');
      if (x2s) x2s.value = String(state.x2Cm);
      document.querySelectorAll('[data-str-mass]').forEach((b) => {
        b.classList.toggle('active', parseInt(b.getAttribute('data-str-mass'), 10) === state.massIdx);
      });
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《弦振动的研究》操作进度';
      const steps = [
        {
          id: 'str-1', title: '开启 FD-SWE-II 数显振动源电源并设频率 (50~90 Hz)', slideRef: 'P30',
          desc: '打开数显振动源电源开关，用 ▲/▼ 键或滑块确定波源频率（默认 80.00 Hz），适当调节振幅旋钮。',
          targets: ['#str-pwr-btn', '#str-freq-slider'],
          checks: () => [{ text: '数显机械振动源已通电且频率位于 50~90 Hz', met: state.power && state.freqHz >= 50 && state.freqHz <= 90 }]
        },
        {
          id: 'str-2', title: '调节可动刀口支架 ④ 与 D ⑤，获得清晰稳定驻波', slideRef: 'P27, P30',
          desc: '保持刀口 ④ 在第一波节，滑动刀口 D (x₂) 或点击「精调刀口至清晰驻波」，观察波腹振幅骤增与静止波节。',
          targets: ['#str-x2-slider', '#str-snap-btn'],
          checks: () => [{ text: '在弦线上调出清晰稳定的驻波波节与波腹', met: state.resonanceFound }]
        },
        {
          id: 'str-3', title: '改变砝码质量 (25~150 g) 采集 6 组驻波波长', slideRef: 'P37',
          desc: '依次更换 25~150 g 砝码改变张力 T = (m+m₀)g，在右侧实验报告表记录 6 组 x₁、x₂、L、n、λ 与 T。',
          targets: ['[data-str-mass="2"]', '#tab-btn-report'],
          checks: () => [{ text: '已完成全部 6 组张力下的驻波数据记录', met: state.rowsCaptured >= 6 }]
        },
        {
          id: 'str-4', title: '绘制 lg λ – lg T 直线并核对斜率 (1/2) 与线密度 ρ', slideRef: 'P18, P37',
          desc: '在报告栏点击「拟合斜率并核对结果」，验证 lg λ 与 lg T 的线性关系（理论斜率 0.500）及线密度 ρ。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: 'lg λ – lg T 线性斜率与 ρ 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '弦振动的研究', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `弦振动演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#str-bench-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#str-pwr-btn', runId, null, 600);
          demo._setNarration('已开启 FD-SWE-II 数显机械振动源，设定工作频率 80.00 Hz！', 0.8);
          await demo._sleep(600, runId);
        } else if (idx === 1) {
          state.power = true; syncUI();
          demo._setNarration('移动可动刀口 D (x₂)，当 L 等于半波长的整数倍时弦线骤然形成清晰驻波！', 0.6);
          await demo._clickEl('#str-snap-btn', runId, null, 950);
        } else if (idx === 2) {
          state.power = true; syncUI();
          await demo._clickEl('[data-str-mass="3"]', runId, null, 550);
          await demo._clickEl('#str-snap-btn', runId, null, 700);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#str-cap-all', runId, null, 850);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          if (state.rowsCaptured < 6) await demo._clickEl('#str-cap-all', runId, null, 700);
          await demo._clickEl('#str-check-btn', runId, null, 800);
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
        if (state.power) {
          // 慢放视觉频闪角速度，便于直观观察波腹上下振动
          state.phase += dt * (14 + (state.freqHz - 50) * 0.25);
        }
        renderBenchCanvas();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.freqHz = 80.00; state.ampPct = 75;
        state.massIdx = 0; state.x1Cm = 12.0; state.x2Cm = 78.0;
        state.resonanceFound = false; state.rowsCaptured = 0; state.reportPassed = false;
        logPlotPts = [];
        for (let i = 0; i < MASS_LIST.length; i++) {
          ['x1', 'x2', 'L', 'n', 'lam', 'T', 'lglam', 'lgT'].forEach((k) => {
            const el = document.getElementById(`str-${k}-${i}`);
            if (el) el.value = '';
          });
        }
        const so = document.getElementById('str-slope-out'); if (so) so.value = '';
        const ro = document.getElementById('str-rho-out'); if (ro) ro.value = '';
        const fb = document.getElementById('str-feedback'); if (fb) fb.innerHTML = '';
        syncUI(); drawLogPlot();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        const phys = getWavePhysics();
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? `振动源：${state.freqHz.toFixed(1)} Hz` : '振动源：关' },
          p2: { cls: phys.isClearNode ? 'ok' : 'warn', text: phys.isClearNode ? `驻波清晰 n=${phys.nNearest}` : `失谐 L=${phys.Lcm.toFixed(1)}cm` },
          p3: { cls: 'ok', text: `负荷 ${getTotalMassG().toFixed(0)}g · T=${phys.T.toFixed(3)}N` }
        };
      },
      getCaution() {
        if (state.power && state.ampPct >= 95 && !getWavePhysics().isClearNode) {
          return { text: '⚠ 课件 P41 提示：振幅过大易引起波源机械共振，建议适当减小幅度旋钮以获得稳定清晰的波节！' };
        }
        return null;
      }
    };
  });
})(window);
