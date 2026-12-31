/* ==========================================================================
   实验 TH-03：空气比热容比的测量 (1:1 FD-NCD-II 空气比热容比测定仪 · 绝热膨胀法)
   严格对照苏州大学叶超老师课件 P1~P18（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  global.SudaLab.registerPlugin('gamma-air', function createGammaAirPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P10, P12-P18 参数：
    // 1. PT14 扩散硅气体压力传感器：灵敏度 20 mV/kPa (0 mV = p0, 200 mV = p0 + 10 kPa -> 50 Pa/mV)
    // 2. AD590 电流型集成温度传感器：5 mV/K (课件 P12 照片示值 1470.7 mV => 294.14 K ≈ 21.0°C)
    // 3. 水银气压计读环境大气压 p0 = 101325 Pa, 课件 P18 理论值 γ_理论 = 1.4016
    const P0_PA = 101325.0;
    const GAMMA_TRUE = 1.4016;
    const T0_K = 294.14;         // 1470.7 mV / 5 mV/K (exact Slide P12!)
    const T0_MV = T0_K * 5.0;    // 1470.7 mV
    const PA_PER_MV = 50.0;      // 1000 Pa / 20 mV

    // Deterministic gas particles inside bottle for live animation
    const PARTICLES = Array.from({ length: 34 }, (_, i) => ({
      x: 0.16 + ((i * 37) % 68) / 100,
      y: 0.25 + ((i * 53) % 66) / 100,
      vx: (((i * 29) % 100) / 50 - 1) * 0.35,
      vy: (((i * 43) % 100) / 50 - 1) * 0.35
    }));

    const state = {
      power: false,
      zeroed: false,
      zeroDriftMv: 2.4,   // 未调零时的零点漂移 (mV)
      mainValveOpen: true, // 主阀 (通大气)
      inletOpen: false,    // 充气小阀
      phase: 'A',          // 'A' (初始) | 'B' (刚充气) | 'I' (等容放热稳态 p1) | 'II' (刚绝热放气 p0) | 'III' (等容吸热稳态 p2)
      dpPa: 0,             // 当前瓶内表压 p' = p - p0 (Pa)
      targetDpPa: 0,
      tempK: T0_K,         // 瓶内气体温度 (K)
      targetTempK: T0_K,
      p1PeakPa: 0,         // B点刚充气压强
      p1EqPa: 0,           // I点等容放热后稳定表压 p1'
      p2EqPa: 0,           // III点等容吸热后稳定表压 p2'
      pumpPulse: 0,
      pvTrace: [],         // [{vNorm, pNorm, label}]
      trials: [],          // max 4 trials matching Slide P18!
      reportPassed: false
    };

    let guideEngine = null;

    function getDisplayedPressureMv() {
      const base = state.dpPa / PA_PER_MV;
      return state.zeroed ? base : base + state.zeroDriftMv;
    }

    function getDisplayedTempMv() {
      return state.tempK * 5.0;
    }

    function stepPhysics(dt) {
      const safeDt = Math.min(dt, 0.08);
      if (state.pumpPulse > 0) state.pumpPulse = Math.max(0, state.pumpPulse - safeDt * 3.5);

      // Smooth pressure & thermal relaxation
      const pRate = state.phase === 'II' ? 5.5 : 1.1;
      const tRate = state.phase === 'II' ? 4.5 : 0.85;
      state.dpPa += (state.targetDpPa - state.dpPa) * Math.min(1, safeDt * pRate);
      state.tempK += (state.targetTempK - state.tempK) * Math.min(1, safeDt * tRate);

      // Auto-advance B -> I when temperature settles near T0
      if (state.phase === 'B' && Math.abs(state.tempK - T0_K) < 0.08 && Math.abs(state.dpPa - state.p1EqPa) < 25) {
        state.phase = 'I';
        state.dpPa = state.p1EqPa;
        state.tempK = T0_K;
        notifyChange();
      }
      // Auto-advance II -> III as gas warms back up to T0 at constant volume
      if (state.phase === 'II' && Math.abs(state.dpPa) < 20) {
        // After adiabatic drop reaches p0, switch immediately to isochoric warming (II -> III)
        state.mainValveOpen = false;
        state.phase = 'III_WARM';
        state.targetDpPa = state.p2EqPa;
        state.targetTempK = T0_K;
      }
      if (state.phase === 'III_WARM' && Math.abs(state.dpPa - state.p2EqPa) < 18 && Math.abs(state.tempK - T0_K) < 0.08) {
        state.phase = 'III';
        state.dpPa = state.p2EqPa;
        state.tempK = T0_K;
        notifyChange();
      }

      // Move gas particles faster when hotter
      const speedScale = 0.7 + Math.max(0, (state.tempK - 285) / 14) * 0.9;
      PARTICLES.forEach((p) => {
        p.x += p.vx * safeDt * speedScale;
        p.y += p.vy * safeDt * speedScale;
        if (p.x < 0.14 || p.x > 0.86) { p.vx *= -1; p.x = Math.max(0.14, Math.min(0.86, p.x)); }
        if (p.y < 0.24 || p.y > 0.92) { p.vy *= -1; p.y = Math.max(0.24, Math.min(0.92, p.y)); }
      });
    }

    function drawBottle() {
      const c = document.getElementById('gam-bottle-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 340, H = 186;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1722'; ctx.fillRect(0, 0, W, H);

      const bx = W * 0.44, by = 48, bw = 104, bh = 122;

      // Glass bottle silhouette (贮气瓶)
      ctx.beginPath();
      ctx.moveTo(bx - 18, by - 22);
      ctx.lineTo(bx - 18, by);
      ctx.quadraticCurveTo(bx - bw / 2, by + 6, bx - bw / 2, by + 26);
      ctx.lineTo(bx - bw / 2, by + bh - 12);
      ctx.quadraticCurveTo(bx - bw / 2, by + bh, bx - bw / 2 + 12, by + bh);
      ctx.lineTo(bx + bw / 2 - 12, by + bh);
      ctx.quadraticCurveTo(bx + bw / 2, by + bh, bx + bw / 2, by + bh - 12);
      ctx.lineTo(bx + bw / 2, by + 26);
      ctx.quadraticCurveTo(bx + bw / 2, by + 6, bx + 18, by);
      ctx.lineTo(bx + 18, by - 22);
      ctx.closePath();

      // Tint bottle gas based on temperature (reddish when compressed hot, cyan when adiabatically cooled!)
      const dT = state.tempK - T0_K;
      const fillTint = dT > 0.35
        ? `rgba(251, 113, 133, ${Math.min(0.32, dT * 0.09)})`
        : (dT < -0.35 ? `rgba(56, 189, 248, ${Math.min(0.36, -dT * 0.08)})` : 'rgba(72, 229, 194, 0.11)');
      ctx.fillStyle = fillTint;
      ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2;
      ctx.stroke();

      // Rubber stopper
      ctx.fillStyle = '#475569';
      ctx.fillRect(bx - 19, by - 24, 38, 12);

      // AD590 temperature probe descending inside bottle
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(bx, by - 24); ctx.lineTo(bx, by + 62); ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(bx, by + 65, 4, 0, Math.PI * 2); ctx.fill();

      // Moving air molecules inside bottle
      const molColor = dT > 0.35 ? '#fda4af' : (dT < -0.35 ? '#7dd3fc' : '#7efad3');
      ctx.fillStyle = molColor;
      const visibleCount = Math.min(PARTICLES.length, Math.round(20 + (state.dpPa / 7500) * 14));
      for (let i = 0; i < visibleCount; i++) {
        const p = PARTICLES[i];
        const px = bx - bw / 2 + 8 + p.x * (bw - 16);
        const py = by + 16 + p.y * (bh - 28);
        ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
      }

      // Main exhaust valve (主阀, top left)
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(bx - 10, by - 24); ctx.lineTo(bx - 10, 14); ctx.lineTo(bx - 48, 14); ctx.stroke();
      ctx.fillStyle = state.mainValveOpen ? '#48e5c2' : '#fb7185';
      ctx.fillRect(bx - 40, 8, 16, 12);
      ctx.fillStyle = '#e2e8f0'; ctx.font = '700 9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(state.mainValveOpen ? '主阀: 开(通大气)' : '主阀: 关', bx - 44, 18);

      // Inlet valve & rubber squeeze pump bulb (打气囊, right side)
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(bx + 10, by - 24); ctx.lineTo(bx + 10, 14); ctx.lineTo(bx + 76, 14); ctx.lineTo(bx + 76, 48); ctx.stroke();
      ctx.fillStyle = state.inletOpen ? '#48e5c2' : '#fb7185';
      ctx.fillRect(bx + 32, 8, 14, 12);
      ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left';
      ctx.fillText(state.inletOpen ? '小阀:开' : '小阀:关', bx + 49, 17);

      // Squeeze bulb (animates compression!)
      const sq = 1 - state.pumpPulse * 0.32;
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.ellipse(bx + 76, 66, 16 * sq, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#fde68a'; ctx.textAlign = 'center'; ctx.font = '700 9.5px "Segoe UI", sans-serif';
      ctx.fillText('打气囊', bx + 76, 102);

      // Left Barometer indicator (水银气压计)
      ctx.fillStyle = '#1e293b'; ctx.fillRect(12, 34, 24, 134);
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1; ctx.strokeRect(12, 34, 24, 134);
      ctx.fillStyle = '#cbd5e1'; ctx.fillRect(21, 56, 6, 108);
      ctx.fillStyle = '#9fb0c6'; ctx.font = '9px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText('p₀', 18, 48);
      ctx.fillText('101.3', 8, 178);

      ctx.restore();
    }

    function drawPVDiagram() {
      const c = document.getElementById('gam-pv-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 186;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#0e1720'; ctx.fillRect(0, 0, W, H);

      const padL = 36, padR = 16, padT = 22, padB = 24;
      const xOf = (v) => padL + v * (W - padL - padR);
      const yOf = (p) => (H - padB) - p * (H - padT - padB);

      // Axes
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
      ctx.stroke();
      ctx.fillStyle = '#9fb0c6'; ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText('P', padL - 14, padT + 6);
      ctx.fillText('V', W - padR - 4, H - padB + 14);

      // Key normalized P-V coordinates matching Slides P7, P12-16:
      // A (p0, V_A=0.82), B (p_B=0.92, V_1=0.28), I (p1=0.78, V_1=0.28), II (p0=0.18, V_2=0.66), III (p2=0.38, V_2=0.66)
      const ptA = [0.84, 0.18];
      const ptB = [0.28, 0.92];
      const ptI = [0.28, 0.78];
      const ptII = [0.66, 0.18];
      const ptIII = [0.66, 0.38];

      // Reference curves (isotherm I->III->A in cyan dashed, adiabat I->II in amber dashed)
      ctx.strokeStyle = 'rgba(72, 229, 194, 0.38)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(xOf(ptI[0]), yOf(ptI[1]));
      ctx.quadraticCurveTo(xOf(0.48), yOf(0.46), xOf(ptA[0]), yOf(ptA[1]));
      ctx.stroke();

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.beginPath();
      ctx.moveTo(xOf(ptI[0]), yOf(ptI[1]));
      ctx.quadraticCurveTo(xOf(0.42), yOf(0.36), xOf(ptII[0]), yOf(ptII[1]));
      ctx.stroke();
      ctx.setLineDash([]);

      // Isochoric vertical lines B->I and II->III
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xOf(ptB[0]), yOf(ptB[1])); ctx.lineTo(xOf(ptI[0]), yOf(ptI[1]));
      ctx.moveTo(xOf(ptII[0]), yOf(ptII[1])); ctx.lineTo(xOf(ptIII[0]), yOf(ptIII[1]));
      ctx.stroke();

      // Horizontal p1, p2, p0 tick labels
      ctx.fillStyle = '#94a3b8'; ctx.font = '9.5px "JetBrains Mono", monospace'; ctx.textAlign = 'right';
      ctx.fillText('p₁', padL - 4, yOf(ptI[1]) + 3);
      ctx.fillText('p₂', padL - 4, yOf(ptIII[1]) + 3);
      ctx.fillText('p₀', padL - 4, yOf(ptII[1]) + 3);

      // Draw state nodes
      const nodes = [
        { k: 'A', p: ptA, lbl: 'A(初态)' },
        { k: 'B', p: ptB, lbl: 'B(充气)' },
        { k: 'I', p: ptI, lbl: 'I(p₁,T₀)' },
        { k: 'II', p: ptII, lbl: 'II(绝热p₀)' },
        { k: 'III', p: ptIII, lbl: 'III(p₂,T₀)' }
      ];
      const activeKey = state.phase === 'III_WARM' ? 'III' : state.phase;
      nodes.forEach((nd) => {
        const isCur = nd.k === activeKey;
        ctx.fillStyle = isCur ? '#fb7185' : '#475569';
        ctx.beginPath(); ctx.arc(xOf(nd.p[0]), yOf(nd.p[1]), isCur ? 5.2 : 3.2, 0, Math.PI * 2); ctx.fill();
        if (isCur) {
          ctx.strokeStyle = 'rgba(251, 113, 133, 0.5)'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(xOf(nd.p[0]), yOf(nd.p[1]), 8.5, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = isCur ? '#fde68a' : '#cbd5e1';
        ctx.font = isCur ? '700 10px "Segoe UI", sans-serif' : '9px "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(nd.lbl, xOf(nd.p[0]) + 7, yOf(nd.p[1]) + 3);
      });

      ctx.fillStyle = '#7efad3'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText('P–V 状态过程图：A→B→I(放热)→II(绝热)→III(吸热)', padL + 2, 14);
      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box dark" id="gam-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-NCD-II 空气比热容比测定仪 &amp; 绝热膨胀贮气瓶</span>
            <span class="hw-box-model">PT14 (20 mV/kPa) · AD590 (5 mV/K) · 水银气压计 p₀=101325 Pa</span>
          </div>

          <!-- 原机双红色数码管 (Slide P10 照片: 压强 mV | 温度 mV) -->
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <div style="background:#141920;padding:8px;border-radius:8px;border:1px solid #3c4552;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">压强测量 p' (mV · 20mV/kPa)</div>
              <div class="led-display off" id="gam-led-p">0.0 mV</div>
            </div>
            <div style="background:#141920;padding:8px;border-radius:8px;border:1px solid #3c4552;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">温度测量 T (mV · AD590 5mV/K)</div>
              <div class="led-display amber off" id="gam-led-t">1470.7 mV</div>
            </div>
            <div style="background:#141920;padding:8px;border-radius:8px;border:1px solid #3c4552;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:4px;">当前热力学状态点</div>
              <div class="led-display green" id="gam-led-phase">A · 初态</div>
            </div>
          </div>

          <div class="hw-grid-2" style="margin-bottom:9px;">
            <div class="hw-canvas-frame"><canvas id="gam-bottle-canvas" height="186"></canvas></div>
            <div class="hw-canvas-frame"><canvas id="gam-pv-canvas" height="186"></canvas></div>
          </div>

          <!-- 操作按钮排（严格对应课件 P12~P16 五步操作） -->
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;background:rgba(255,255,255,0.05);padding:9px;border-radius:8px;">
            <button class="btn btn-sm" id="gam-pwr-btn">1. 电源：关</button>
            <button class="btn btn-sm" id="gam-zero-btn">2. 开主阀调零 (A点)</button>
            <button class="btn btn-sm btn-amber" id="gam-pump-btn">3. 关主阀充气至 135~145mV (A→B)</button>
            <button class="btn btn-sm" id="gam-equil-btn">⚡ 快进热平衡 (B→I / II→III)</button>
            <button class="btn btn-sm btn-primary" id="gam-release-btn">4. 瞬开主阀绝热放气 (I→II→III)</button>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>空气比热容比实验记录表（课件 P18 · p₀=101325 Pa, γ<sub>理论</sub>=1.4016）</span>
            <div style="display:flex;gap:4px;">
              <button class="btn btn-sm" id="gam-rec-trial">记入本轮</button>
              <button class="btn btn-sm" id="gam-fill-4">完成 4 次重复实验</button>
            </div>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>次</th><th>T₀/mV</th><th>p₁'/mV</th><th>T₁/mV</th><th>p₂'/mV</th><th>T₂/mV</th><th>γ</th></tr>
              </thead>
              <tbody id="gam-table-body">
                <tr><td colspan="7" style="color:var(--text-muted);padding:10px;">完成 A→B→I→II→III 循环后点「记入本轮」，或点「完成 4 次重复实验」</td></tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">平均比热容比 γ̄：<input class="suda-input" id="gam-avg-out" style="width:74px;" placeholder="1.402" /></div>
            <div class="formula-note" style="margin:0;">相对误差 δ (%)：<input class="suda-input" id="gam-err-out" style="width:74px;" placeholder="0.25" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="gam-check-btn" style="flex:1;">核对比热容比 γ 与相对误差</button>
          <button class="btn" id="gam-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="gam-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《空气比热容比的测定》绝热膨胀法原理（课件 P6–P18）</h4>
        <ul>
          <li><strong>热力学过程</strong>：I→II 快速开主阀放气至 p₀ 立即关闭（近似<strong>绝热膨胀</strong>：p₁V₁<sup>γ</sup> = p₀V₂<sup>γ</sup>）；II→III 等容吸热恢复至室温 T₀，与 I 态构成<strong>等温过程</strong>（p₁V₁ = p₂V₂）。</li>
          <li><strong>比热容比计算公式（P7, P18）</strong>：<strong>γ = ln(p₁ / p₀) / ln(p₁ / p₂)</strong>，其中 <strong>p₁ = p₀ + p₁'</strong>，<strong>p₂ = p₀ + p₂'</strong>（PT14 压力传感器 20 mV/kPa，即 1 mV = 50 Pa）。</li>
          <li><strong>双传感器特性（P10）</strong>：压强由 PT14 扩散硅压力传感器测定，温度由 AD590 电流型集成温度传感器（5 mV/K）监测瓶内气体是否完全回到环境室温 T₀。</li>
          <li><strong>理论参考值（P18）</strong>：空气理论比热容比 <strong>γ<sub>理论</sub> = 1.4016</strong>，相对误差 δ = (|γ - γ<sub>理论</sub>| / γ<sub>理论</sub>) × 100%。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawBottle();
      drawPVDiagram();
    }

    function renderTrialTable() {
      const tb = document.getElementById('gam-table-body');
      if (!tb) return;
      if (!state.trials.length) {
        tb.innerHTML = '<tr><td colspan="7" style="color:var(--text-muted);padding:10px;">完成 A→B→I→II→III 循环后点「记入本轮」，或点「完成 4 次重复实验」</td></tr>';
        return;
      }
      tb.innerHTML = state.trials.map((tr, idx) => `
        <tr>
          <td class="readonly-cell">${idx + 1}</td>
          <td>${tr.t0.toFixed(1)}</td>
          <td><strong>${tr.p1mV.toFixed(1)}</strong></td>
          <td>${tr.t1.toFixed(1)}</td>
          <td><strong>${tr.p2mV.toFixed(1)}</strong></td>
          <td>${tr.t2.toFixed(1)}</td>
          <td style="color:var(--accent-cyan);font-weight:700;">${tr.gamma.toFixed(4)}</td>
        </tr>
      `).join('');
    }

    function computeGammaFromMv(p1mV, p2mV) {
      const p1 = P0_PA + p1mV * PA_PER_MV;
      const p2 = P0_PA + p2mV * PA_PER_MV;
      return Math.log(p1 / P0_PA) / Math.log(p1 / p2);
    }

    function startPumpCycle(targetPeakMv) {
      state.power = true;
      state.zeroed = true;
      state.mainValveOpen = false;
      state.inletOpen = false;
      state.pumpPulse = 1.0;
      const peakPa = targetPeakMv * PA_PER_MV;
      // Adiabatic compression warms gas by ~2.5 K; cooling back to T0 lowers pressure ~7% (matches Slide P13 136.9 -> P14 128.2 mV!)
      const p1Eq = peakPa * 0.935;
      const p1Abs = P0_PA + p1Eq;
      // Exact thermodynamic p2 from γ = ln(p1/p0)/ln(p1/p2) => p2 = p1 * (p0/p1)^(1/γ)
      const p2Abs = p1Abs * Math.pow(P0_PA / p1Abs, 1 / GAMMA_TRUE);
      const p2Eq = p2Abs - P0_PA;

      state.p1PeakPa = peakPa;
      state.p1EqPa = p1Eq;
      state.p2EqPa = p2Eq;
      state.dpPa = peakPa;
      state.targetDpPa = p1Eq;
      state.tempK = T0_K + 2.4;
      state.targetTempK = T0_K;
      state.phase = 'B';
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('gam-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('gam-zero-btn', () => {
        if (!state.power) state.power = true;
        state.mainValveOpen = true;
        state.zeroed = true;
        state.phase = 'A';
        state.dpPa = 0; state.targetDpPa = 0;
        state.tempK = T0_K; state.targetTempK = T0_K;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已打开主阀连通大气并完成压强调零 (0.0 mV)，室温示值 T₀ = ${T0_MV.toFixed(1)} mV！`);
        syncUI(); notifyChange();
      });

      bind('gam-pump-btn', () => {
        if (!state.power) state.power = true;
        if (!state.zeroed) state.zeroed = true;
        const peakMv = 136.0 + Math.random() * 10.0; // 136 ~ 146 mV (Slide P13: 130~150 mV!)
        startPumpCycle(peakMv);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已关主阀打气至 ${peakMv.toFixed(1)} mV (B点，气体被压缩升温)，正等容放热回室温至 I 点...`);
        syncUI(); notifyChange();
      });

      bind('gam-equil-btn', () => {
        if (state.phase === 'B') {
          state.phase = 'I';
          state.dpPa = state.p1EqPa;
          state.targetDpPa = state.p1EqPa;
          state.tempK = T0_K;
          state.targetTempK = T0_K;
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`已达 I 点热平衡：p₁' = ${(state.p1EqPa / PA_PER_MV).toFixed(1)} mV，T₁ = ${T0_MV.toFixed(1)} mV！`);
        } else if (state.phase === 'II' || state.phase === 'III_WARM') {
          state.mainValveOpen = false;
          state.phase = 'III';
          state.dpPa = state.p2EqPa;
          state.targetDpPa = state.p2EqPa;
          state.tempK = T0_K;
          state.targetTempK = T0_K;
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`已达 III 点等容吸热平衡：p₂' = ${(state.p2EqPa / PA_PER_MV).toFixed(1)} mV，T₂ = ${T0_MV.toFixed(1)} mV！`);
        } else {
          global.SudaLab.showToast('当前已处于热平衡状态。');
        }
        syncUI(); notifyChange();
      });

      bind('gam-release-btn', () => {
        if (state.phase === 'B') {
          state.phase = 'I'; state.dpPa = state.p1EqPa; state.tempK = T0_K;
        }
        if (state.phase !== 'I') {
          global.SudaLab.showToast('请先完成充气并等容放热至 I 点，再进行绝热放气！');
          return;
        }
        state.mainValveOpen = true;
        state.phase = 'II';
        state.targetDpPa = 0;
        // Adiabatic cooling drop at II: ΔT ≈ -4.5 K
        state.targetTempK = T0_K - 4.5;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast('瞬开主阀绝热膨胀至 0.0 mV (II点，气体骤冷) 并立即关阀，开始等容吸热升至 III 点！');
        syncUI(); notifyChange();
      });

      bind('gam-rec-trial', () => {
        if (state.phase !== 'III') {
          global.SudaLab.showToast('请先完成完整循环 A→B→I→II→III 后再记入本轮数据！');
          return;
        }
        const p1mV = +(state.p1EqPa / PA_PER_MV).toFixed(1);
        const p2mV = +(state.p2EqPa / PA_PER_MV).toFixed(1);
        const gamma = computeGammaFromMv(p1mV, p2mV);
        if (state.trials.length >= 4) state.trials.shift();
        state.trials.push({ t0: T0_MV, p1mV, t1: +(T0_MV + 0.1).toFixed(1), p2mV, t2: +(T0_MV + 0.1).toFixed(1), gamma });
        renderTrialTable();
        updateSummaryInputs();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已记入第 ${state.trials.length} 组：p₁'=${p1mV}mV, p₂'=${p2mV}mV → γ=${gamma.toFixed(4)}`);
        notifyChange();
      });

      bind('gam-fill-4', () => {
        state.power = true; state.zeroed = true; state.mainValveOpen = false;
        const p1List = [131.4, 136.8, 141.2, 134.6];
        const epsList = [0.0025, -0.0030, 0.0018, -0.0015];
        state.trials = p1List.map((p1mV, i) => {
          const p1Abs = P0_PA + p1mV * PA_PER_MV;
          const gSim = GAMMA_TRUE + epsList[i];
          const p2Abs = p1Abs * Math.pow(P0_PA / p1Abs, 1 / gSim);
          const p2mV = +((p2Abs - P0_PA) / PA_PER_MV).toFixed(1);
          const gamma = computeGammaFromMv(p1mV, p2mV);
          return { t0: T0_MV, p1mV, t1: +(T0_MV + 0.1).toFixed(1), p2mV, t2: +(T0_MV + 0.1).toFixed(1), gamma };
        });
        const last = state.trials[state.trials.length - 1];
        state.p1EqPa = last.p1mV * PA_PER_MV;
        state.p2EqPa = last.p2mV * PA_PER_MV;
        state.dpPa = state.p2EqPa; state.targetDpPa = state.p2EqPa;
        state.tempK = T0_K; state.targetTempK = T0_K;
        state.phase = 'III';
        renderTrialTable();
        updateSummaryInputs();
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 4 次绝热膨胀法重复实验并计算每次 γ 值！');
        notifyChange();
      });

      bind('gam-check-btn', () => {
        updateSummaryInputs();
        const avg = parseFloat(document.getElementById('gam-avg-out')?.value);
        const err = parseFloat(document.getElementById('gam-err-out')?.value);
        const ok = state.trials.length >= 1 && !isNaN(avg) && Math.abs(avg - GAMMA_TRUE) < 0.035;
        state.reportPassed = ok;
        const fb = document.getElementById('gam-feedback');
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 绝热膨胀法核对通过！测得空气比热容比 γ̄ = ${avg.toFixed(4)}（课件 P18 理论值 γ<sub>理论</sub> = 1.4016，相对误差 δ = ${err.toFixed(2)}%）。</div>`
            : `<div class="fb-item warn">请先完成至少 1 轮（推荐 4 轮）A→B→I→II→III 循环数据采集后再核对！</div>`;
        }
        notifyChange();
      });

      bind('gam-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 空气比热容比的测量 (FD-NCD-II)`,
          `- 大气压 p₀ = ${P0_PA.toFixed(0)} Pa，理论值 γ_理论 = ${GAMMA_TRUE}`,
          `- 平均比热容比 γ̄ = ${g('gam-avg-out')}，相对误差 δ = ${g('gam-err-out')}%`,
          ``,
          `| 序号 | T₀ / mV | p₁' / mV | T₁ / mV | p₂' / mV | T₂ / mV | γ |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...state.trials.map((tr, i) => `| ${i + 1} | ${tr.t0.toFixed(1)} | ${tr.p1mV.toFixed(1)} | ${tr.t1.toFixed(1)} | ${tr.p2mV.toFixed(1)} | ${tr.t2.toFixed(1)} | ${tr.gamma.toFixed(4)} |`)
        ].join('\n'));
      });
    }

    function updateSummaryInputs() {
      if (!state.trials.length) return;
      const avg = state.trials.reduce((s, t) => s + t.gamma, 0) / state.trials.length;
      const err = (Math.abs(avg - GAMMA_TRUE) / GAMMA_TRUE) * 100;
      const ao = document.getElementById('gam-avg-out');
      const eo = document.getElementById('gam-err-out');
      if (ao) ao.value = avg.toFixed(4);
      if (eo) eo.value = err.toFixed(2);
    }

    function syncUI() {
      const lp = document.getElementById('gam-led-p');
      const lt = document.getElementById('gam-led-t');
      const lph = document.getElementById('gam-led-phase');
      if (lp) { lp.classList.toggle('off', !state.power); lp.textContent = state.power ? `${getDisplayedPressureMv().toFixed(1)} mV` : '---'; }
      if (lt) { lt.classList.toggle('off', !state.power); lt.textContent = state.power ? `${getDisplayedTempMv().toFixed(1)} mV` : '---'; }
      const phaseNames = {
        A: 'A · 初始态 (p₀, T₀)',
        B: 'B→I · 等容放热中',
        I: 'I · 稳态 (p₁, T₀)',
        II: 'II · 绝热放气骤冷',
        III_WARM: 'II→III · 等容吸热中',
        III: 'III · 稳态 (p₂, T₀)'
      };
      if (lph) lph.textContent = phaseNames[state.phase] || state.phase;

      const pb = document.getElementById('gam-pwr-btn');
      if (pb) { pb.textContent = state.power ? '1. 电源：开' : '1. 电源：关'; pb.classList.toggle('btn-primary', state.power); }
      const zb = document.getElementById('gam-zero-btn');
      if (zb) zb.classList.toggle('btn-primary', state.zeroed);
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《空气比热容比的测量》操作进度';
      const steps = [
        {
          id: 'gam-1', title: '开启 FD-NCD-II 电源，开主阀调零 (A点) 并读 T₀', slideRef: 'P12',
          desc: '打开仪器电源，打开贮气瓶主阀使瓶内与大气连通，调节调零旋钮使压强示值为 0.0 mV，记录室温 T₀ (1470.7 mV)。',
          targets: ['#gam-pwr-btn', '#gam-zero-btn'],
          checks: () => [{ text: '电源开启且在 A 点完成压强调零', met: state.power && state.zeroed }]
        },
        {
          id: 'gam-2', title: '关主阀充气至 130~150mV (A→B)，等容放热至 I 点测 p₁\'', slideRef: 'P13-14',
          desc: '关闭主阀并挤压打气囊充气至 135~145 mV，静置等待瓶内气体等容放热回室温 T₀（可点「⚡ 快进热平衡」），测得 p₁\'。',
          targets: ['#gam-pump-btn', '#gam-equil-btn'],
          checks: () => [{ text: '完成充气并达到 I 点或后续状态', met: ['I', 'II', 'III_WARM', 'III'].includes(state.phase) }]
        },
        {
          id: 'gam-3', title: '瞬开主阀绝热膨胀至 0mV 立即关阀 (I→II)，等容吸热至 III 点测 p₂\'', slideRef: 'P15-16',
          desc: '快速打开主阀使压强降为 0.0 mV 瞬间关闭，观察气体绝热骤冷后等容吸热回升至室温 T₀，读出稳定表压 p₂\'。',
          targets: ['#gam-release-btn', '#gam-equil-btn'],
          checks: () => [{ text: '完成绝热放气并达到 III 点测得 p₂\'', met: state.phase === 'III' }]
        },
        {
          id: 'gam-4', title: '重复 4 次实验计算 γ = ln(p₁/p₀)/ln(p₁/p₂) 并核对误差', slideRef: 'P17-18',
          desc: '结合水银气压计 p₀ = 101325 Pa 完成 4 次重复测量，核对 γ̄ 与理论值 1.4016 的相对误差 δ！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '空气比热容比 γ 与误差核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '空气比热容比的测量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `空气比热容比演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#gam-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#gam-pwr-btn', runId, null, 550);
          await demo._clickEl('#gam-zero-btn', runId, null, 700);
        } else if (idx === 1) {
          await demo._clickEl('#gam-pump-btn', runId, null, 900);
          await demo._clickEl('#gam-equil-btn', runId, null, 800);
        } else if (idx === 2) {
          if (!['I', 'B'].includes(state.phase)) { startPumpCycle(139.0); state.phase = 'I'; state.dpPa = state.p1EqPa; state.tempK = T0_K; syncUI(); }
          await demo._clickEl('#gam-release-btn', runId, null, 1100);
          await demo._clickEl('#gam-equil-btn', runId, null, 850);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#gam-fill-4', runId, null, 800);
          await demo._clickEl('#gam-check-btn', runId, null, 750);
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
      tick(dt) { stepPhysics(dt); syncUI(); drawBottle(); drawPVDiagram(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.zeroed = false; state.mainValveOpen = true; state.inletOpen = false;
        state.phase = 'A'; state.dpPa = 0; state.targetDpPa = 0; state.tempK = T0_K; state.targetTempK = T0_K;
        state.p1PeakPa = 0; state.p1EqPa = 0; state.p2EqPa = 0; state.trials = []; state.reportPassed = false;
        renderTrialTable();
        const ao = document.getElementById('gam-avg-out'); if (ao) ao.value = '';
        const eo = document.getElementById('gam-err-out'); if (eo) eo.value = '';
        const fb = document.getElementById('gam-feedback'); if (fb) fb.innerHTML = '';
        syncUI(); drawBottle(); drawPVDiagram();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'FD-NCD-II：开机' : 'FD-NCD-II：关机' },
          p2: { cls: state.zeroed ? 'ok' : 'warn', text: state.zeroed ? `表压 p'=${getDisplayedPressureMv().toFixed(1)}mV` : '压强待调零' },
          p3: { cls: 'ok', text: `状态 ${state.phase === 'III_WARM' ? 'II→III' : state.phase} · 已录 ${state.trials.length}/4 组` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
