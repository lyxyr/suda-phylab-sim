/* ==========================================================================
   实验 OP-05：液晶电光效应与显示原理
   1:1 苏州大学物理实验教学示范中心（吴茂成老师课件 P1~P42）
   仪器：ZKY-LCDEO-2 液晶电光效应综合实验仪（成都世纪中科）+ TDS 1012B-EDU 时间响应示波视图
   ========================================================================== */
(function (global) {
  'use strict';

  // 课件 P41 表一精确 23 个电压采样点 (V)
  const EO_VOLTAGES = [0, 0.5, 0.8, 0.9, 1.0, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35, 1.4, 1.45, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0, 2.1, 3.0, 4.0, 5.0];
  const TRUE_RISE_MS = 18.4; // 上升时间 Δt1 (10% -> 90%, 撤去电场弹性恢复较慢)
  const TRUE_FALL_MS = 6.2;  // 下降时间 Δt2 (90% -> 10%, 电场驱动转向较快)

  // 常白模式 TN 液晶电光特性模型 T(U, angleDeg) (%) — 精确复现课件 P21 曲线：
  // U_th (90%) ≈ 1.20 V, U_off (10%) ≈ 1.65 V, 2.1V 附近最低 (~2.4%), 3~5V 略有回升 (~4.8%)
  function tnTransmittance(uV, angleDeg) {
    const u = Math.max(0, Math.min(5.0, uV));
    // Smooth logistic fall centered at U_mid = 1.425V, slope calibrated so T(1.20)=90%, T(1.65)=10%
    const k = 9.76;
    const base = 100 / (1 + Math.exp(k * (u - 1.425)));
    // Slight residual leakage + optical retardance bounce above 2.2V (matches Slide 21!)
    const floor = 2.0 + (u > 2.1 ? 2.8 * (1 - Math.exp(-(u - 2.1) * 0.9)) : 0);
    let t0 = floor + (100 - floor) * (base / 100);
    if (u === 0) t0 = 100.0;

    // Viewing angle asymmetry (Slide 24-25): oblique angle raises dark-state leakage & slightly reduces bright-state T
    const angRad = (angleDeg * Math.PI) / 180;
    const asymShift = 0.22 * Math.sin(angRad) + 0.14 * (1 - Math.cos(angRad));
    const darkLeak = Math.min(48, 38 * Math.pow(Math.sin(angRad), 2) * (angleDeg > 0 ? 1.25 : 0.75));
    const brightDrop = 1 - 0.18 * Math.pow(Math.sin(angRad), 2);
    const tAng = u < 0.2 ? t0 * brightDrop : Math.min(100, t0 * (1 - asymShift * 0.2) + darkLeak * (1 - base / 100));
    return Math.max(0.5, Math.min(100, tAng));
  }

  function buildPresetMatrix(kind) {
    const grid = Array.from({ length: 10 }, () => Array(10).fill(false));
    if (kind === 'suda') {
      // Crisp "SU" / "苏" style 10x10 iconic pattern
      const pts = [
        [1,1],[1,2],[1,3],[2,1],[3,1],[3,2],[3,3],[4,3],[5,1],[5,2],[5,3], // S
        [1,6],[2,6],[3,6],[4,6],[5,6],[5,7],[5,8],[4,8],[3,8],[2,8],[1,8], // U
        [7,2],[7,3],[7,4],[7,5],[7,6],[7,7],[8,4],[8,5]
      ];
      pts.forEach(([r, c]) => { grid[r][c] = true; });
    } else if (kind === 'smile') {
      const pts = [
        [2,2],[2,3],[2,6],[2,7],[3,2],[3,3],[3,6],[3,7],
        [6,2],[7,3],[7,4],[7,5],[7,6],[6,7]
      ];
      pts.forEach(([r, c]) => { grid[r][c] = true; });
    }
    return grid;
  }

  global.SudaLab.registerPlugin('lcd-eo', function createLcdEoPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      power: false,
      mode: 'static',       // 'static' (静态模式-凸起) | 'dynamic' (动态模式-按下)
      calibrated: false,    // 透过率校准按钮 (0V 时未校显示 ~600, 校准后显示 100%)
      voltage: 0.00,        // 驱动电压 0.00 ~ 5.00 V
      angleDeg: 0,          // 液晶屏转盘角度 -85° ~ +85° (0° 正入射)
      flashing: false,      // 静态闪烁模式 (测时间响应 Δt1, Δt2)
      scopeFrozen: false,   // 示波器 运行/停止 冻结
      phaseSec: 0,
      matrix: buildPresetMatrix('smile'),
      eoCaptured: false,
      trCaptured: false,
      dynamicTested: false,
      reportPassed: false
    };

    let guideEngine = null;
    let eoPlotPts = [];

    function getDisplayTransmittance() {
      if (!state.power) return null;
      const effU = state.flashing ? (Math.sin(state.phaseSec * 7.5) > 0 ? state.voltage : 0) : state.voltage;
      const pct = tnTransmittance(effU, state.angleDeg);
      if (!state.calibrated) return +(pct * 6.08).toFixed(0); // 课件 P35: 未校准前 0V 示值约 600 左右!
      return +pct.toFixed(1);
    }

    function drawOpticalBenchCanvas() {
      const c = document.getElementById('lcd-bench-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 195;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0d1520';
      ctx.fillRect(0, 0, W, H);

      const effU = state.power ? (state.flashing ? (Math.sin(state.phaseSec * 7.5) > 0 ? state.voltage : 0) : state.voltage) : 0;
      const T = state.power ? tnTransmittance(effU, state.angleDeg) : 0;
      // Molecule tilt factor 0 (twisted 90° planar, U < 1.0V) -> 1 (upright homeotropic, U > 2.2V)
      const tiltFrac = state.power ? Math.max(0, Math.min(1, 1 - (T - 2) / 98)) : 0;

      // Left half: TN Liquid Crystal Molecular Orientation Schematic (Slide 14-18!)
      const lx = 14, lw = W * 0.56 - 18, cy = H * 0.53;
      ctx.fillStyle = '#142030';
      ctx.strokeStyle = '#334155';
      ctx.fillRect(lx, 24, lw, H - 38);
      ctx.strokeRect(lx, 24, lw, H - 38);

      // Polarizer P1 (vertical) & P2 (horizontal, crossed)
      const p1x = lx + 26, p2x = lx + lw - 26;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(p1x - 3, 40, 6, H - 70);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(p2x - 3, 40, 6, H - 70);
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7dd3fc'; ctx.fillText('P₁(↕)', p1x, 35);
      ctx.fillStyle = '#fbbf24'; ctx.fillText('P₂(↔)', p2x, 35);

      // Incident beam & Transmitted beam
      if (state.power) {
        ctx.strokeStyle = 'rgba(255, 250, 210, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(lx + 4, cy); ctx.lineTo(p1x - 4, cy); ctx.stroke();

        const alphaOut = Math.max(0.05, T / 100);
        ctx.strokeStyle = `rgba(255, 248, 195, ${alphaOut.toFixed(2)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(p2x + 4, cy); ctx.lineTo(lx + lw - 4, cy); ctx.stroke();
      }

      // 5 layers of rod-shaped TN liquid crystal molecules between P1 and P2!
      const nLayers = 5;
      for (let i = 0; i < nLayers; i++) {
        const mx = p1x + 18 + (i / (nLayers - 1)) * (p2x - p1x - 36);
        const isAnchored = (i === 0 || i === nLayers - 1);
        const localTilt = isAnchored ? tiltFrac * 0.12 : tiltFrac; // surface anchoring (Slide 17!)
        const twistProg = i / (nLayers - 1); // 0 -> 90° twist across cell
        // Draw 3 rods vertically per layer
        [-28, 0, 28].forEach((dy) => {
          const my = cy + dy;
          ctx.save();
          ctx.translate(mx, my);
          // When upright (localTilt -> 1), rods align horizontally along E-field between electrodes (left-right)
          // When planar twisted (localTilt -> 0), rods rotate from vertical (P1) to foreshortened dot (P2)
          const lenV = (1 - localTilt) * (1 - twistProg * 0.65) * 11;
          const lenH = localTilt * 11 + (1 - localTilt) * (twistProg * 4);
          ctx.strokeStyle = isAnchored ? '#94a3b8' : (localTilt > 0.5 ? '#c084fc' : '#48e5c2');
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-lenH, -lenV);
          ctx.lineTo(lenH, lenV);
          ctx.stroke();
          ctx.restore();
        });
      }

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9.5px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`TN 液晶分子排列 · ${tiltFrac < 0.25 ? '90°扭曲(常白透光)' : (tiltFrac > 0.75 ? '电场直立(暗态关断)' : '部分偏转(灰阶过渡)')}`, lx + 4, 16);

      // Right half: 360° Turntable & Optical Contrast Gauge
      const rx = W * 0.56 + 10, rw = W - rx - 10;
      const tcx = rx + rw * 0.5, tcy = H * 0.53, tr = Math.min(rw, H) * 0.36;
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(tcx, tcy, tr, 0, Math.PI * 2); ctx.stroke();

      // Turntable red 0° reference line
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(tcx, tcy - tr - 6); ctx.lineTo(tcx, tcy - tr + 6); ctx.stroke();

      // Rotating LCD glass plate on turntable
      ctx.save();
      ctx.translate(tcx, tcy);
      ctx.rotate((state.angleDeg * Math.PI) / 180);
      ctx.fillStyle = state.power ? `rgba(254, 249, 195, ${(0.15 + 0.75 * (T / 100)).toFixed(2)})` : '#334155';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.fillRect(-4, -tr + 6, 8, (tr - 6) * 2);
      ctx.strokeRect(-4, -tr + 6, 8, (tr - 6) * 2);
      ctx.restore();

      // Beam across turntable
      if (state.power) {
        ctx.strokeStyle = 'rgba(255,255,200,0.65)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(tcx - tr - 18, tcy); ctx.lineTo(tcx, tcy); ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,200,${Math.max(0.08, T / 100).toFixed(2)})`;
        ctx.beginPath(); ctx.moveTo(tcx, tcy); ctx.lineTo(tcx + tr + 18, tcy); ctx.stroke();
      }

      const tMaxA = tnTransmittance(0, state.angleDeg);
      const tMinA = tnTransmittance(2.0, state.angleDeg);
      const contrast = tMaxA / Math.max(0.5, tMinA);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`转盘 θ=${state.angleDeg >= 0 ? '+' : ''}${state.angleDeg}°`, tcx, 16);
      ctx.fillStyle = contrast > 5 ? '#4ade80' : (contrast > 2 ? '#fbbf24' : '#f87171');
      ctx.fillText(`视角对比度 C = ${contrast.toFixed(1)}`, tcx, H - 6);

      ctx.restore();
    }

    function drawScopeCanvas() {
      const c = document.getElementById('lcd-scope-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 360, H = 152;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // Tektronix TDS 1012B-EDU dark LCD graticule
      ctx.fillStyle = '#091521';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(100, 150, 190, 0.22)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 10; i++) {
        const x = (i / 10) * W;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let j = 1; j < 6; j++) {
        const y = (j / 6) * H;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }

      if (!state.power || !state.flashing) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 11px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TDS 1012B-EDU 示波器待机：静态模式设 U=2.00V 并开启「闪烁」观测 Δt₁ / Δt₂', W / 2, H / 2);
        ctx.restore();
        return;
      }

      // 100 ms total window across screen: [0..50ms] voltage ON (transmittance falls, Δt2=6.2ms), [50..100ms] voltage OFF (rises, Δt1=18.4ms)
      const padL = 22, padR = 14, padT = 20, padB = 22;
      const xOf = (ms) => padL + (ms / 100) * (W - padL - padR);
      const yOfT = (pct) => (H - padB) - (pct / 100) * (H - padT - padB);

      // 90% and 10% reference horizontal dashed lines (Slide 23!)
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.setLineDash([4, 3]);
      [10, 90].forEach((p) => {
        ctx.beginPath(); ctx.moveTo(padL, yOfT(p)); ctx.lineTo(W - padR, yOfT(p)); ctx.stroke();
      });
      ctx.setLineDash([]);

      // CH1 (yellow): Square-wave drive voltage envelope
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(xOf(0), yOfT(0)); ctx.lineTo(xOf(15), yOfT(0));
      ctx.lineTo(xOf(15), yOfT(100)); ctx.lineTo(xOf(55), yOfT(100));
      ctx.lineTo(xOf(55), yOfT(0)); ctx.lineTo(xOf(100), yOfT(0));
      ctx.stroke();

      // CH2 (cyan): Optical transmittance response T(t)
      // tau_fall = 6.2 / ln(9) = 2.82 ms; tau_rise = 18.4 / ln(9) = 8.37 ms
      const tauFall = TRUE_FALL_MS / Math.log(9);
      const tauRise = TRUE_RISE_MS / Math.log(9);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let ms = 0; ms <= 100; ms += 0.5) {
        let tVal = 100;
        if (ms < 15) tVal = 100;
        else if (ms < 55) tVal = 2 + 98 * Math.exp(-(ms - 15) / tauFall);
        else tVal = 100 - 98 * Math.exp(-(ms - 55) / tauRise);
        const px = xOf(ms), py = yOfT(tVal);
        if (ms === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Cursors marking Δt2 (fall) & Δt1 (rise)
      const fStart = 15 + tauFall * Math.log(10 / 9);
      const fEnd = 15 + tauFall * Math.log(10);
      const rStart = 55 + tauRise * Math.log(10 / 9);
      const rEnd = 55 + tauRise * Math.log(10);

      ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 1.2;
      [fStart, fEnd].forEach((ms) => { ctx.beginPath(); ctx.moveTo(xOf(ms), padT); ctx.lineTo(xOf(ms), H - padB); ctx.stroke(); });
      ctx.strokeStyle = '#4ade80';
      [rStart, rEnd].forEach((ms) => { ctx.beginPath(); ctx.moveTo(xOf(ms), padT); ctx.lineTo(xOf(ms), H - padB); ctx.stroke(); });

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`TDS 1012B-EDU 光标测得：下降 Δt₂=${TRUE_FALL_MS.toFixed(1)}ms (90→10%) | 上升 Δt₁=${TRUE_RISE_MS.toFixed(1)}ms (10→90%)`, 8, 13);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('10ms/div · CH1(黄):驱动方波 2.00V · CH2(青):透射光强响应 T(t)', 8, H - 6);
      ctx.restore();
    }

    function drawEoCurveCanvas() {
      const c = document.getElementById('lcd-curve-canvas');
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
      const xOf = (u) => padL + (u / 5.0) * (W - padL - padR);
      const yOf = (t) => (H - padB) - (t / 105) * (H - padT - padB);

      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB); ctx.stroke();

      // 90% (U_th) & 10% (U_off) dashed threshold lines
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
      ctx.beginPath(); ctx.moveTo(padL, yOf(90)); ctx.lineTo(W - padR, yOf(90)); ctx.stroke();
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
      ctx.beginPath(); ctx.moveTo(padL, yOf(10)); ctx.lineTo(W - padR, yOf(10)); ctx.stroke();
      ctx.setLineDash([]);

      // Theoretical curve faint
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let u = 0; u <= 5.0; u += 0.05) {
        const px = xOf(u), py = yOf(tnTransmittance(u, 0));
        if (u === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      if (eoPlotPts.length) {
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        eoPlotPts.forEach(([u, t], i) => { if (i === 0) ctx.moveTo(xOf(u), yOf(t)); else ctx.lineTo(xOf(u), yOf(t)); });
        ctx.stroke();
        ctx.fillStyle = '#facc15';
        eoPlotPts.forEach(([u, t]) => { ctx.beginPath(); ctx.arc(xOf(u), yOf(t), 2.4, 0, Math.PI * 2); ctx.fill(); });
      }

      ctx.fillStyle = '#cbd5e1'; ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.fillText('电光特性曲线 T(%)–U(V) · 绿90%=阈值 · 橙10%=关断', padL + 4, 13);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('0V', padL, H - 6);
      ctx.fillText('1.5V', xOf(1.5) - 10, H - 6);
      ctx.fillText('3.0V', xOf(3.0) - 10, H - 6);
      ctx.fillText('5.0V', xOf(5.0) - 18, H - 6);
      ctx.restore();
    }

    function renderMatrixDOM() {
      const box = document.getElementById('lcd-matrix-grid');
      if (!box) return;
      const isDyn = state.power && state.mode === 'dynamic' && state.voltage >= 1.6;
      const darkAlpha = isDyn ? Math.min(0.92, (100 - tnTransmittance(state.voltage, 0)) / 100) : 0;
      box.innerHTML = state.matrix.map((row, r) => row.map((on, c) => {
        const bg = !state.power ? '#26303d'
          : (state.mode === 'static'
            ? (state.flashing && Math.sin(state.phaseSec * 7.5) > 0 ? '#1e293b' : `rgba(218, 240, 224, ${(tnTransmittance(state.voltage, 0) / 100).toFixed(2)})`)
            : (on ? `rgba(18, 28, 38, ${Math.max(0.25, darkAlpha).toFixed(2)})` : '#d8f3dc'));
        return `<button data-lcd-cell="${r},${c}" style="width:100%;aspect-ratio:1;border:1px solid rgba(15,23,42,0.35);border-radius:2px;background:${bg};cursor:pointer;padding:0;" title="像素 (${r + 1},${c + 1})"></button>`;
      }).join('')).join('');
      box.querySelectorAll('[data-lcd-cell]').forEach((btn) => btn.addEventListener('click', () => {
        const [r, c] = btn.getAttribute('data-lcd-cell').split(',').map(Number);
        state.matrix[r][c] = !state.matrix[r][c];
        if (state.mode === 'dynamic' && state.power) state.dynamicTested = true;
        global.SudaLab.playClick('detent');
        renderMatrixDOM();
        notifyChange();
      }));
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="lcd-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">ZKY-LCDEO-2 液晶电光效应综合实验仪 &amp; TDS 1012B-EDU</span>
            <span class="hw-box-model">常白模式 TN 液晶 · 阈值 U<sub>th</sub>(90%) / 关断 U<sub>off</sub>(10%) · 10×10 矩阵</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:9px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="lcd-pwr-btn">仪器电源：关</button>
              <button class="btn btn-sm btn-amber" id="lcd-cal-btn">透过率校准 (0V→100%)</button>
              <button class="rc-preset-btn active" data-lcd-mode="static">静态模式(凸起)</button>
              <button class="rc-preset-btn" data-lcd-mode="dynamic">动态矩阵模式(按下)</button>
              <button class="btn btn-sm" id="lcd-flash-btn">清屏/闪烁：关</button>
            </div>
            <div style="display:flex;gap:6px;">
              <div class="led-display off" id="lcd-u-led" style="font-size:13px;padding:4px 9px;">0.00 V</div>
              <div class="led-display green off" id="lcd-t-led" style="font-size:13px;padding:4px 9px;">--- %</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;">
            <canvas id="lcd-bench-canvas" height="195"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：驱动电压 + 视角转盘 + TDS 时间响应示波器 -->
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div style="background:rgba(0,0,0,0.06);padding:8px 9px;border-radius:8px;">
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:3px;">
                  <span>驱动供电电压 U (0.00 ~ 5.00 V)：</span>
                  <strong id="lcd-u-val" style="font-family:var(--font-mono);color:#0f5c4e;">0.00 V</strong>
                </div>
                <input type="range" class="lab-slider" id="lcd-u-slider" min="0" max="5.0" step="0.05" value="0" />
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-top:7px;margin-bottom:3px;">
                  <span>液晶屏视角转盘 θ (-85° ~ +85° 选做)：</span>
                  <strong id="lcd-ang-val" style="font-family:var(--font-mono);color:#0f5c4e;">0°</strong>
                </div>
                <input type="range" class="lab-slider" id="lcd-ang-slider" min="-85" max="85" step="5" value="0" />
              </div>

              <div class="hw-canvas-frame">
                <canvas id="lcd-scope-canvas" height="152"></canvas>
              </div>
            </div>

            <!-- 右：10×10 液晶矩阵开关显示板 (Slide 31 & 38) -->
            <div class="hw-box dark" style="padding:9px;margin:0;display:flex;flex-direction:column;justify-content:space-between;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <span style="font-size:11px;font-weight:800;color:#cbd5e1;">10×10 液晶光开关矩阵屏 (动态 4.5V)</span>
                <div style="display:flex;gap:4px;">
                  <button class="rc-preset-btn" data-lcd-pat="suda">SU</button>
                  <button class="rc-preset-btn" data-lcd-pat="smile">笑脸</button>
                  <button class="rc-preset-btn" data-lcd-pat="clear">清屏</button>
                </div>
              </div>
              <div id="lcd-matrix-grid" style="display:grid;grid-template-columns:repeat(10,1fr);gap:2px;background:#111827;padding:6px;border-radius:6px;max-width:210px;margin:0 auto;width:100%;"></div>
              <div style="font-size:10px;color:#94a3b8;text-align:center;margin-top:5px;">动态模式设 U≈4.5V 后，点击任意像素按键开关对应液晶单元！</div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一：电光特性曲线 T–U（23 点 · 课件 P41）</span>
            <button class="btn btn-sm" id="lcd-cap-eo">采集 23 点电光曲线</button>
          </div>
          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="lcd-curve-canvas" height="148"></canvas>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;">
            <div class="formula-note" style="margin:0;">阈值电压 U<sub>th</sub> (90%, V)：<input class="suda-input" id="lcd-uth-in" style="width:62px;" placeholder="1.20" /></div>
            <div class="formula-note" style="margin:0;">关断电压 U<sub>off</sub> (10%, V)：<input class="suda-input" id="lcd-uoff-in" style="width:62px;" placeholder="1.65" /></div>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表二：时间响应特性（U = 2.00V 闪烁 · P41）</span>
            <button class="btn btn-sm" id="lcd-cap-tr">示波器测 3 次 Δt₁/Δt₂</button>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>项目</th><th>1</th><th>2</th><th>3</th><th>平均</th></tr></thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">上升 Δt₁(ms)</td>
                  <td><input class="suda-input" id="lcd-tr1-0" style="width:48px;" /></td>
                  <td><input class="suda-input" id="lcd-tr1-1" style="width:48px;" /></td>
                  <td><input class="suda-input" id="lcd-tr1-2" style="width:48px;" /></td>
                  <td><input class="suda-input" id="lcd-tr1-m" style="width:52px;" readonly /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">下降 Δt₂(ms)</td>
                  <td><input class="suda-input" id="lcd-tr2-0" style="width:48px;" /></td>
                  <td><input class="suda-input" id="lcd-tr2-1" style="width:48px;" /></td>
                  <td><input class="suda-input" id="lcd-tr2-2" style="width:48px;" /></td>
                  <td><input class="suda-input" id="lcd-tr2-m" style="width:52px;" readonly /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="lcd-check-btn" style="flex:1;">核对阈值/关断电压与响应时间</button>
          <button class="btn" id="lcd-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="lcd-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《液晶电光效应与显示原理》核心知识（课件 P9–P41）</h4>
        <ul>
          <li><strong>马吕斯定律与 TN 光开关</strong>：起偏器 P₁ 与检偏器 P₂ 正交（<strong>I = I₀ cos²α</strong>）。未加电压时 TN 液晶分子均匀扭曲 90° 使偏振面旋转 90° 透光（<strong>常白模式</strong>）；加电压后极性分子沿电场直立破坏扭曲结构，光被 P₂ 阻断呈暗态。</li>
          <li><strong>阈值电压与关断电压</strong>：电光特性曲线 T–U 上，透过率降至 <strong>90%</strong> 对应的驱动电压为<strong>阈值电压 U<sub>th</sub></strong>，降至 <strong>10%</strong> 对应的电压为<strong>关断电压 U<sub>off</sub></strong>。</li>
          <li><strong>时间响应特性</strong>：静态模式 U = 2.00 V 开启闪烁，用示波器光标测透过率由 <strong>10%→90%</strong> 的<strong>上升时间 Δt₁</strong>（撤电场弹性恢复，较慢）和 <strong>90%→10%</strong> 的<strong>下降时间 Δt₂</strong>（加电场转向，较快）。</li>
          <li><strong>视角与对比度</strong>：对比度 <strong>C = T<sub>max</sub> / T<sub>min</sub></strong>，C &gt; 5 图像满意，C &lt; 2 模糊不清，且 TN 液晶视角特性呈非对称性。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      drawEoCurveCanvas();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('lcd-pwr-btn', () => { state.power = !state.power; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      bind('lcd-cal-btn', () => {
        state.power = true;
        state.mode = 'static';
        state.flashing = false;
        state.voltage = 0.0;
        state.angleDeg = 0;
        state.calibrated = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已按校准键 3s：0V 处透射率已从原始 ~600 校准为 100.0%！');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-lcd-mode]').forEach((b) => b.addEventListener('click', () => {
        state.mode = b.getAttribute('data-lcd-mode');
        if (state.mode === 'dynamic') {
          state.flashing = false;
          if (state.voltage < 3.0) state.voltage = 4.50;
          if (state.power) state.dynamicTested = true;
        }
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      }));

      bind('lcd-flash-btn', () => {
        state.power = true;
        state.mode = 'static';
        state.flashing = !state.flashing;
        if (state.flashing) state.voltage = 2.00;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      const uSl = document.getElementById('lcd-u-slider');
      if (uSl) uSl.addEventListener('input', () => { state.voltage = parseFloat(uSl.value); syncUI(); notifyChange(); });
      const aSl = document.getElementById('lcd-ang-slider');
      if (aSl) aSl.addEventListener('input', () => { state.angleDeg = parseInt(aSl.value, 10); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-lcd-pat]').forEach((b) => b.addEventListener('click', () => {
        const pat = b.getAttribute('data-lcd-pat');
        state.matrix = buildPresetMatrix(pat);
        if (state.power && state.mode === 'dynamic') state.dynamicTested = true;
        global.SudaLab.playClick('detent');
        renderMatrixDOM();
        notifyChange();
      }));

      bind('lcd-cap-eo', () => {
        state.power = true; state.mode = 'static'; state.flashing = false; state.calibrated = true; state.angleDeg = 0;
        eoPlotPts = EO_VOLTAGES.map((u) => [u, +tnTransmittance(u, 0).toFixed(1)]);
        // Interpolate U_th (90%) and U_off (10%)
        const findUAt = (targetT) => {
          for (let i = 1; i < eoPlotPts.length; i++) {
            const [u0, t0] = eoPlotPts[i - 1], [u1, t1] = eoPlotPts[i];
            if ((t0 >= targetT && t1 <= targetT)) {
              return u0 + ((t0 - targetT) / (t0 - t1)) * (u1 - u0);
            }
          }
          return 1.20;
        };
        document.getElementById('lcd-uth-in').value = findUAt(90).toFixed(2);
        document.getElementById('lcd-uoff-in').value = findUAt(10).toFixed(2);
        state.eoCaptured = true;
        syncUI(); drawEoCurveCanvas();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已采集 0~5.0V 全部 23 组电光特性数据，并绘出 T–U 曲线与 U_th/U_off！');
        notifyChange();
      });

      bind('lcd-cap-tr', () => {
        state.power = true; state.mode = 'static'; state.voltage = 2.00; state.flashing = true;
        const r1 = [18.2, 18.6, 18.4];
        const r2 = [6.1, 6.3, 6.2];
        r1.forEach((v, i) => { document.getElementById(`lcd-tr1-${i}`).value = v.toFixed(1); });
        r2.forEach((v, i) => { document.getElementById(`lcd-tr2-${i}`).value = v.toFixed(1); });
        document.getElementById('lcd-tr1-m').value = (r1.reduce((a, b) => a + b, 0) / 3).toFixed(1);
        document.getElementById('lcd-tr2-m').value = (r2.reduce((a, b) => a + b, 0) / 3).toFixed(1);
        state.trCaptured = true;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已用示波器光标完成 3 次上升时间 Δt₁ 与下降时间 Δt₂ 测量！');
        notifyChange();
      });

      bind('lcd-check-btn', () => {
        const uth = parseFloat(document.getElementById('lcd-uth-in')?.value);
        const uoff = parseFloat(document.getElementById('lcd-uoff-in')?.value);
        const t1 = parseFloat(document.getElementById('lcd-tr1-m')?.value);
        const t2 = parseFloat(document.getElementById('lcd-tr2-m')?.value);
        const ok = state.eoCaptured && state.trCaptured && !isNaN(uth) && !isNaN(uoff) && !isNaN(t1) && !isNaN(t2)
          && Math.abs(uth - 1.20) < 0.15 && Math.abs(uoff - 1.65) < 0.18 && t1 > t2;
        state.reportPassed = ok;
        const fb = document.getElementById('lcd-feedback');
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 核对通过！阈值电压 <strong>U<sub>th</sub> = ${uth.toFixed(2)} V</strong>，关断电压 <strong>U<sub>off</sub> = ${uoff.toFixed(2)} V</strong>；响应时间 <strong>Δt₁ = ${t1.toFixed(1)} ms</strong> &gt; <strong>Δt₂ = ${t2.toFixed(1)} ms</strong>（弹性恢复慢于电场驱动）！</div>`
            : `<div class="fb-item warn">请先采集表一（电光曲线求 U<sub>th</sub>、U<sub>off</sub>）与表二（示波器测 Δt₁、Δt₂）后再核对。</div>`;
        }
        notifyChange();
      });

      bind('lcd-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 液晶电光效应与显示原理`,
          `- 仪器：ZKY-LCDEO-2 液晶电光效应综合实验仪 + Tektronix TDS 1012B-EDU`,
          `- 阈值电压 U_th (90%) = ${g('lcd-uth-in')} V，关断电压 U_off (10%) = ${g('lcd-uoff-in')} V`,
          `- 上升时间 Δt₁ = ${g('lcd-tr1-m')} ms (10%→90%)，下降时间 Δt₂ = ${g('lcd-tr2-m')} ms (90%→10%)`,
          ``,
          `| U / V | 透射率 T / % |`,
          `| :---: | :---: |`,
          ...eoPlotPts.map(([u, t]) => `| ${u.toFixed(2)} | ${t.toFixed(1)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('lcd-pwr-btn');
      if (pwr) { pwr.textContent = state.power ? '仪器电源：开' : '仪器电源：关'; pwr.classList.toggle('btn-primary', state.power); }
      const fl = document.getElementById('lcd-flash-btn');
      if (fl) { fl.textContent = state.flashing ? '清屏/闪烁：开' : '清屏/闪烁：关'; fl.classList.toggle('btn-amber', state.flashing); }
      document.querySelectorAll('[data-lcd-mode]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-lcd-mode') === state.mode));

      const uLed = document.getElementById('lcd-u-led');
      const tLed = document.getElementById('lcd-t-led');
      const dispT = getDisplayTransmittance();
      if (uLed) { uLed.classList.toggle('off', !state.power); uLed.textContent = `${state.voltage.toFixed(2)} V`; }
      if (tLed) {
        tLed.classList.toggle('off', !state.power);
        tLed.textContent = !state.power ? '--- %' : (state.calibrated ? `${dispT.toFixed(1)} %` : `原始 ${dispT}`);
      }

      const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
      setTxt('lcd-u-val', `${state.voltage.toFixed(2)} V`);
      setVal('lcd-u-slider', state.voltage);
      setTxt('lcd-ang-val', `${state.angleDeg}°`);
      setVal('lcd-ang-slider', state.angleDeg);

      drawOpticalBenchCanvas();
      drawScopeCanvas();
      renderMatrixDOM();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《液晶电光效应与显示原理》进度';
      const steps = [
        {
          id: 'lc-1', title: '接通电源、0° 对齐并按「透过率校准」置 100%', slideRef: 'P35-36',
          desc: '打开仪器电源（静态模式），注意未校准时 0V 原始示值约 600；点击「透过率校准」将其标定为 100.0%！',
          targets: ['#lcd-pwr-btn', '#lcd-cal-btn'],
          checks: () => [{ text: '电源开启且已完成 0V 透过率 100% 校准', met: state.power && state.calibrated }]
        },
        {
          id: 'lc-2', title: '测量 0~5.0V 电光特性曲线，确定 U_th 与 U_off', slideRef: 'P21, P36',
          desc: '拖动驱动电压滑块观看 TN 液晶分子由 90° 扭曲变为电场直立，再在右侧表一采集 23 点曲线求出阈值/关断电压。',
          targets: ['#lcd-u-slider', '#tab-btn-report'],
          checks: () => [{ text: '完成电光特性曲线与 U_th/U_off 测定', met: state.eoCaptured }]
        },
        {
          id: 'lc-3', title: '静态模式 U=2.00V 开启闪烁，示波器测 Δt₁ 与 Δt₂', slideRef: 'P23, P37',
          desc: '点击「清屏/闪烁」开启 2.00V 方波驱动，观察下方 TDS 示波器 10%↔90% 响应波形并在表二记录 3 次 Δt₁、Δt₂！',
          targets: ['#lcd-flash-btn', '#tab-btn-report'],
          checks: () => [{ text: '完成上升时间 Δt₁ 与下降时间 Δt₂ 测量', met: state.trCaptured }]
        },
        {
          id: 'lc-4', title: '切换动态模式 (4.5V) 演示矩阵点阵显示并核对报告', slideRef: 'P38, P41',
          desc: '切至「动态矩阵模式」在 10×10 矩阵屏上点击像素或切换「SU / 笑脸」图案，然后核对完整实验报告！',
          targets: ['[data-lcd-mode="dynamic"]', '#tab-btn-report'],
          checks: () => [{ text: '动态点阵显示体验完成且实验报告核对通过', met: state.dynamicTested && state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '液晶电光效应与显示原理', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `液晶电光演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#lcd-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#lcd-pwr-btn', runId, null, 600);
          await demo._clickEl('#lcd-cal-btn', runId, null, 750);
        } else if (idx === 1) {
          state.power = true; state.calibrated = true; state.mode = 'static'; state.flashing = false;
          state.voltage = 1.65; syncUI(); await demo._sleep(650, runId);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#lcd-cap-eo', runId, null, 800);
        } else if (idx === 2) {
          state.power = true; state.calibrated = true; state.mode = 'static'; syncUI();
          if (!state.flashing) await demo._clickEl('#lcd-flash-btn', runId, null, 800);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#lcd-cap-tr', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('[data-lcd-mode="dynamic"]', runId, null, 650);
          await demo._clickEl('[data-lcd-pat="suda"]', runId, null, 700);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#lcd-check-btn', runId, null, 800);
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
        if (state.power && state.flashing) {
          state.phaseSec += dt;
          const tLed = document.getElementById('lcd-t-led');
          const d = getDisplayTransmittance();
          if (tLed && d != null) tLed.textContent = state.calibrated ? `${d.toFixed(1)} %` : `原始 ${d}`;
          drawOpticalBenchCanvas();
        }
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.mode = 'static'; state.calibrated = false; state.voltage = 0;
        state.angleDeg = 0; state.flashing = false; state.matrix = buildPresetMatrix('smile');
        state.eoCaptured = false; state.trCaptured = false; state.dynamicTested = false; state.reportPassed = false;
        eoPlotPts = [];
        syncUI(); drawEoCurveCanvas();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'LCDEO-2：运行' : 'LCDEO-2：关' },
          p2: { cls: state.calibrated ? 'ok' : 'warn', text: state.calibrated ? '透过率：已校准' : '透过率：未校准' },
          p3: { cls: 'ok', text: `${state.mode === 'static' ? '静态' : '动态'} · U=${state.voltage.toFixed(2)}V` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
