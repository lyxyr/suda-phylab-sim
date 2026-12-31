/* ==========================================================================
   实验 MC-02：长度测量 (游标卡尺 0.02mm + 螺旋测微计 0.01mm + 铜管/钢珠不确定度评定)
   严格对照苏州大学叶超老师课件 P1~P15（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  // Exact SUDA Slide 13-15 specimen true dimensions (mm) with realistic 6-position machining variations
  const SPECIMENS = {
    h:  { name: '铜管高度 h',  tool: 'vernier',    jaw: 'outer', unit: 'mm', delta: 0.02,  vals: [30.24, 30.26, 30.22, 30.24, 30.26, 30.22] },
    d1: { name: '铜管外径 d₁', tool: 'vernier',    jaw: 'outer', unit: 'mm', delta: 0.02,  vals: [24.62, 24.64, 24.60, 24.62, 24.64, 24.60] },
    d2: { name: '铜管内径 d₂', tool: 'vernier',    jaw: 'inner', unit: 'mm', delta: 0.02,  vals: [18.46, 18.44, 18.48, 18.46, 18.44, 18.46] },
    d:  { name: '钢珠直径 d',  tool: 'micrometer', jaw: 'micro', unit: 'mm', delta: 0.004, vals: [8.042, 8.045, 8.040, 8.044, 8.041, 8.043] }
  };

  const ROW_KEYS = ['h', 'd1', 'd2', 'd'];

  global.SudaLab.registerPlugin('length-measure', function createLengthMeasurePlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      mode: 'h',          // 'h' | 'd1' | 'd2' | 'zero' | 'd'
      posIdx: 0,          // 0..5 (第 1~6 次测量位置)
      zeroErr: 0.015,     // 螺旋测微计零点误差 e0 (mm): +0.015 或 -0.026 (课件 P9 原例!)
      jawPos: 35.00,      // 当前卡尺/千分尺张开示数 (mm)
      targetPos: 35.00,   // 平滑动画目标位置 (mm)
      clamped: false,     // 是否已夹紧工件/接触砧台
      vernierDone: false,
      zeroChecked: false,
      microDone: false,
      reportPassed: false
    };

    let guideEngine = null;

    function isMicrometerMode() {
      return state.mode === 'zero' || state.mode === 'd';
    }

    function getTargetContactReading() {
      if (state.mode === 'zero') return state.zeroErr;
      const spec = SPECIMENS[state.mode];
      const trueVal = spec.vals[state.posIdx];
      return spec.tool === 'micrometer' ? (trueVal + state.zeroErr) : trueVal;
    }

    function getDisplayReading() {
      if (isMicrometerMode()) {
        return state.jawPos;
      }
      // Quantize vernier scale display to 0.02 mm resolution
      return Math.round(state.jawPos * 50) / 50;
    }

    function drawVernierApparatus(ctx, W, H) {
      const val = Math.max(0, Math.min(50, state.jawPos));
      const spec = SPECIMENS[state.mode] || SPECIMENS.h;

      // Top half: Mechanical Vernier Caliper clamping copper tube
      const barY = 44;
      const pxPerMm = Math.min(4.2, (W - 140) / 58);
      const x0 = 78;
      const jawX = x0 + val * pxPerMm;

      // Main beam (steel gradient)
      const beamGrad = ctx.createLinearGradient(0, barY, 0, barY + 22);
      beamGrad.addColorStop(0, '#cbd5e1');
      beamGrad.addColorStop(0.5, '#f1f5f9');
      beamGrad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(x0 - 16, barY, W - x0 - 10, 22);
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1;
      ctx.strokeRect(x0 - 16, barY, W - x0 - 10, 22);

      // Fixed outer jaw (down) & fixed inner jaw (up)
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(x0 - 16, barY + 22); ctx.lineTo(x0, barY + 22);
      ctx.lineTo(x0, barY + 76); ctx.lineTo(x0 - 10, barY + 62);
      ctx.lineTo(x0 - 16, barY + 46); ctx.closePath(); ctx.fill(); ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x0 - 12, barY); ctx.lineTo(x0, barY);
      ctx.lineTo(x0, barY - 28); ctx.lineTo(x0 - 9, barY - 14);
      ctx.closePath(); ctx.fill(); ctx.stroke();

      // Sliding vernier carriage + jaws
      const carW = 49 * pxPerMm * 0.55 + 26;
      const carGrad = ctx.createLinearGradient(0, barY - 2, 0, barY + 26);
      carGrad.addColorStop(0, '#94a3b8'); carGrad.addColorStop(0.5, '#e2e8f0'); carGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = carGrad;
      ctx.fillRect(jawX, barY - 2, carW, 26);
      ctx.strokeRect(jawX, barY - 2, carW, 26);

      // Sliding outer jaw (down)
      ctx.beginPath();
      ctx.moveTo(jawX, barY + 24); ctx.lineTo(jawX + 16, barY + 24);
      ctx.lineTo(jawX + 16, barY + 46); ctx.lineTo(jawX + 10, barY + 62);
      ctx.lineTo(jawX, barY + 76); ctx.closePath(); ctx.fill(); ctx.stroke();

      // Sliding inner jaw (up)
      ctx.beginPath();
      ctx.moveTo(jawX, barY - 2); ctx.lineTo(jawX + 12, barY - 2);
      ctx.lineTo(jawX + 9, barY - 14); ctx.lineTo(jawX, barY - 28);
      ctx.closePath(); ctx.fill(); ctx.stroke();

      // Depth rod protruding on right
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(W - 26, barY + 9, Math.min(22, val * 0.45), 4);

      // Draw copper tube specimen in authentic orientation (Slide 13)
      const trueVal = spec.vals[state.posIdx];
      const tubeGrad = ctx.createLinearGradient(0, 0, 0, 90);
      tubeGrad.addColorStop(0, '#9a6715');
      tubeGrad.addColorStop(0.4, '#e5b84b');
      tubeGrad.addColorStop(0.75, '#b88322');
      tubeGrad.addColorStop(1, '#6e470c');

      if (state.mode === 'h') {
        // Clamped lengthwise between outer jaws
        const tW = trueVal * pxPerMm;
        ctx.fillStyle = tubeGrad;
        ctx.fillRect(x0 + 0.5, barY + 34, tW - 1, 30);
        ctx.strokeStyle = '#78350f';
        ctx.strokeRect(x0 + 0.5, barY + 34, tW - 1, 30);
        ctx.fillStyle = '#fef3c7'; ctx.font = '700 9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('铜管高 h', x0 + tW / 2, barY + 52);
      } else if (state.mode === 'd1') {
        // Clamped cross-section circular outer diameter between outer jaws
        const R = (trueVal * pxPerMm) / 2;
        const cx = x0 + R, cy = barY + 52;
        ctx.fillStyle = '#d4a133';
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = '#18222e';
        ctx.beginPath(); ctx.arc(cx, cy, R * (18.46 / 24.62), 0, Math.PI * 2); ctx.fill();
      } else if (state.mode === 'd2') {
        // Inner jaws placed inside copper tube bore (top of caliper, Slide 13 photo 3!)
        const innerW = trueVal * pxPerMm;
        const outerW = 24.62 * pxPerMm;
        const wall = (outerW - innerW) / 2;
        ctx.fillStyle = tubeGrad;
        ctx.fillRect(x0 - wall, barY - 34, wall, 24);
        ctx.fillRect(x0 + innerW, barY - 34, wall, 24);
        ctx.strokeStyle = '#78350f';
        ctx.strokeRect(x0 - wall, barY - 34, wall, 24);
        ctx.strokeRect(x0 + innerW, barY - 34, wall, 24);
        ctx.fillStyle = '#fcd34d'; ctx.font = '700 9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('内量爪测内径 d₂', x0 + innerW + wall + 8, barY - 18);
      }

      // Main scale coarse ticks on beam
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 0.8;
      for (let mm = 0; mm <= 50; mm++) {
        const tx = x0 + mm * pxPerMm;
        if (tx > W - 28) break;
        const len = mm % 10 === 0 ? 9 : (mm % 5 === 0 ? 6 : 3.5);
        ctx.beginPath(); ctx.moveTo(tx, barY + 22); ctx.lineTo(tx, barY + 22 - len); ctx.stroke();
      }

      // --- Bottom half: Magnified 50-division Vernier Reading Loupe ---
      const zpY = 132;
      const zpH = H - zpY - 10;
      ctx.fillStyle = '#0d151f';
      ctx.fillRect(10, zpY, W - 20, zpH);
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.2;
      ctx.strokeRect(10, zpY, W - 20, zpH);

      const qVal = Math.round(val * 50) / 50;
      const K = Math.floor(qVal + 1e-6);
      const frac = +(qVal - K).toFixed(2);
      const Q = Math.round(frac / 0.02); // 0..49

      // Center zoom around aligned tick so student sees both K and aligned Q clearly
      const zoomPxPerMm = Math.max(9.5, (W - 60) / 36);
      const viewStartMm = Math.max(-2, K - 4);
      const mapX = (mm) => 24 + (mm - viewStartMm) * zoomPxPerMm;
      const splitY = zpY + zpH * 0.48;

      ctx.save();
      ctx.beginPath(); ctx.rect(12, zpY + 2, W - 24, zpH - 4); ctx.clip();

      // Main scale strip (top of loupe)
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(12, zpY + 2, W - 24, splitY - zpY - 2);
      ctx.strokeStyle = '#0f172a'; ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center';
      for (let mm = Math.floor(viewStartMm); mm <= viewStartMm + 42; mm++) {
        if (mm < 0) continue;
        const x = mapX(mm);
        const len = mm % 10 === 0 ? 18 : (mm % 5 === 0 ? 13 : 8);
        ctx.lineWidth = mm === K ? 1.8 : 1;
        ctx.strokeStyle = mm === K ? '#0284c7' : '#0f172a';
        ctx.beginPath(); ctx.moveTo(x, splitY); ctx.lineTo(x, splitY - len); ctx.stroke();
        if (mm % 5 === 0) {
          ctx.font = '700 9.5px "JetBrains Mono", monospace';
          ctx.fillText(String(mm), x, splitY - 21);
        }
      }

      // Vernier scale strip (bottom of loupe, 50 divisions = 49 mm -> 0.98 mm/div)
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(12, splitY, W - 24, zpY + zpH - splitY - 2);
      for (let i = 0; i <= 50; i++) {
        const vx = mapX(qVal + i * 0.98);
        if (vx < 10 || vx > W - 10) continue;
        const isCoincide = (i === Q);
        const len = i % 5 === 0 ? 16 : 9;
        ctx.strokeStyle = isCoincide ? '#e11d48' : '#1e293b';
        ctx.lineWidth = isCoincide ? 2.2 : 0.9;
        ctx.beginPath(); ctx.moveTo(vx, splitY); ctx.lineTo(vx, splitY + len); ctx.stroke();
        if (i % 5 === 0) {
          ctx.fillStyle = isCoincide ? '#e11d48' : '#1e293b';
          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.fillText(String(i / 5), vx, splitY + 28);
        }
      }
      ctx.restore();

      // Reading Formula Banner
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fillRect(12, zpY + zpH - 18, W - 24, 16);
      ctx.fillStyle = '#7efad3';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`放大读数：主尺 K=${K}mm + 游标第 ${Q} 格重合 × 0.02mm = ${qVal.toFixed(2)} mm`, 18, zpY + zpH - 6);
    }

    function drawMicrometerApparatus(ctx, W, H) {
      const reading = state.jawPos; // raw reading in mm (may be slightly negative near 0)
      const gapMm = Math.max(0, reading - state.zeroErr);

      // Top half: C-frame micrometer holding steel ball (or anvil closed for zero check)
      const cy = 62;
      const anvilX = 76;
      const pxPerMm = 3.2;
      const spindleX = anvilX + gapMm * pxPerMm;

      // Cast-iron C-frame (dark blue-black enamel like Slide 14!)
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 14; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(anvilX + 34, cy + 28, 42, Math.PI * 0.12, Math.PI * 0.96);
      ctx.stroke();
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(anvilX + 34, cy + 28, 42, Math.PI * 0.12, Math.PI * 0.96);
      ctx.stroke();

      // Fixed anvil
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(anvilX - 14, cy - 5, 14, 10);

      // Steel ball specimen when in 'd' mode
      if (state.mode === 'd') {
        const dBall = SPECIMENS.d.vals[state.posIdx];
        const rPx = (dBall * pxPerMm) / 2;
        const bx = anvilX + rPx;
        const ballGrad = ctx.createRadialGradient(bx - 4, cy - 4, 2, bx, cy, rPx);
        ballGrad.addColorStop(0, '#f8fafc');
        ballGrad.addColorStop(0.45, '#94a3b8');
        ballGrad.addColorStop(1, '#334155');
        ctx.fillStyle = ballGrad;
        ctx.beginPath(); ctx.arc(bx, cy, rPx, 0, Math.PI * 2); ctx.fill();
      }

      // Movable spindle rod
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(spindleX, cy - 4.5, 92, 9);
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 1;
      ctx.strokeRect(spindleX, cy - 4.5, 92, 9);

      // Fixed sleeve + Rotating thimble + Ratchet knob
      const slvX = anvilX + 74;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(slvX, cy - 11, 74, 22);
      ctx.strokeRect(slvX, cy - 11, 74, 22);

      const thimX = slvX + 26 + Math.max(0, reading) * 1.4;
      const thGrad = ctx.createLinearGradient(0, cy - 16, 0, cy + 16);
      thGrad.addColorStop(0, '#94a3b8'); thGrad.addColorStop(0.45, '#f1f5f9'); thGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = thGrad;
      ctx.fillRect(thimX, cy - 15, 68, 30);
      ctx.strokeRect(thimX, cy - 15, 68, 30);

      // Ratchet end cap (棘轮)
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(thimX + 68, cy - 8, 22, 16);
      ctx.strokeRect(thimX + 68, cy - 8, 22, 16);
      ctx.fillStyle = '#fbbf24'; ctx.font = '700 9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('棘轮', thimX + 79, cy - 12);
      ctx.fillText(state.mode === 'zero' ? '零点核零 (接触砧台)' : `钢珠 (第 ${state.posIdx + 1} 处)`, anvilX + 18, cy - 22);

      // --- Bottom half: Magnified Micrometer Sleeve + Thimble Drum ---
      const zpY = 128;
      const zpH = H - zpY - 10;
      ctx.fillStyle = '#0d151f';
      ctx.fillRect(10, zpY, W - 20, zpH);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.2;
      ctx.strokeRect(10, zpY, W - 20, zpH);

      const midY = zpY + zpH * 0.44;
      const edgeX = W * 0.56;
      const mmScale = 14;

      // Sleeve panel (left of edgeX)
      ctx.save();
      ctx.beginPath(); ctx.rect(12, zpY + 2, edgeX - 12, zpH - 20); ctx.clip();
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(12, zpY + 6, edgeX - 12, zpH - 26);

      // Datum horizontal line
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(14, midY); ctx.lineTo(edgeX, midY); ctx.stroke();

      // Sleeve 1mm (upper) & 0.5mm (lower) ticks relative to reading
      const zeroX = edgeX - reading * mmScale;
      for (let m = -2; m <= 18; m++) {
        const x1 = zeroX + m * mmScale;
        if (x1 >= 14 && x1 <= edgeX + 2 && m >= 0) {
          ctx.lineWidth = m % 5 === 0 ? 1.6 : 1;
          ctx.beginPath(); ctx.moveTo(x1, midY); ctx.lineTo(x1, midY - (m % 5 === 0 ? 18 : 11)); ctx.stroke();
          if (m % 5 === 0) {
            ctx.fillStyle = '#0f172a'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
            ctx.fillText(String(m), x1, midY - 21);
          }
        }
        const xHalf = zeroX + (m + 0.5) * mmScale;
        if (xHalf >= 14 && xHalf <= edgeX + 2 && m >= 0) {
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(xHalf, midY); ctx.lineTo(xHalf, midY + 12); ctx.stroke();
        }
      }
      ctx.restore();

      // Rotating Thimble Drum (right of edgeX)
      const drumW = Math.min(130, W - edgeX - 20);
      const drumGrad = ctx.createLinearGradient(0, zpY + 4, 0, zpY + zpH - 20);
      drumGrad.addColorStop(0, '#94a3b8'); drumGrad.addColorStop(0.5, '#f8fafc'); drumGrad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = drumGrad;
      ctx.fillRect(edgeX, zpY + 4, drumW, zpH - 24);
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.2;
      ctx.strokeRect(edgeX, zpY + 4, drumW, zpH - 24);

      // 50-division thimble vertical scale scrolling with (reading mod 0.5)
      const rawDiv = ((reading / 0.5) % 1 + 1) % 1 * 50; // 0 .. 50
      const pxPerDiv = 4.6;
      ctx.save();
      ctx.beginPath(); ctx.rect(edgeX, zpY + 4, drumW, zpH - 24); ctx.clip();
      for (let d = -12; d <= 12; d++) {
        const tickNum = ((Math.round(rawDiv) + d) % 50 + 50) % 50;
        const dy = (rawDiv - (Math.round(rawDiv) + d)) * pxPerDiv;
        const ty = midY + dy;
        const isFive = tickNum % 5 === 0;
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = isFive ? 1.5 : 0.9;
        ctx.beginPath(); ctx.moveTo(edgeX, ty); ctx.lineTo(edgeX + (isFive ? 22 : 12), ty); ctx.stroke();
        if (isFive) {
          ctx.fillStyle = '#0f172a'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
          ctx.fillText(String(tickNum), edgeX + 26, ty + 3.5);
        }
      }
      ctx.restore();

      // Red alignment indicator at datum line
      ctx.strokeStyle = '#e11d48'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(edgeX - 8, midY); ctx.lineTo(edgeX + 10, midY); ctx.stroke();

      // Formula Banner
      const corrVal = reading - state.zeroErr;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(12, zpY + zpH - 18, W - 24, 16);
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      if (state.mode === 'zero') {
        ctx.fillText(`零点初读数 e₀ = ${reading >= 0 ? '+' : ''}${reading.toFixed(3)} mm（套筒 ${rawDiv.toFixed(1)} 格）`, 18, zpY + zpH - 6);
      } else {
        ctx.fillText(`读数 ${reading.toFixed(3)} mm − 零点误差 (${state.zeroErr >= 0 ? '+' : ''}${state.zeroErr.toFixed(3)}) = ${corrVal.toFixed(3)} mm`, 18, zpY + zpH - 6);
      }
    }

    function renderCanvas() {
      const c = document.getElementById('len-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 440, H = 236;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#141d26';
      ctx.fillRect(0, 0, W, H);

      if (isMicrometerMode()) {
        drawMicrometerApparatus(ctx, W, H);
      } else {
        drawVernierApparatus(ctx, W, H);
      }
      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="len-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">游标卡尺 (50分度 0.02mm) &amp; 螺旋测微计 (0.01mm)</span>
            <span class="hw-box-model">待测样品：铜管 (h, d₁, d₂) · 小钢珠 (d) · 课件 P6–P15</span>
          </div>

          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:9px;">
            <button class="rc-preset-btn active" data-len-mode="h">游标卡尺 · 铜管高 h</button>
            <button class="rc-preset-btn" data-len-mode="d1">游标卡尺 · 铜管外径 d₁</button>
            <button class="rc-preset-btn" data-len-mode="d2">游标卡尺 · 铜管内径 d₂</button>
            <button class="rc-preset-btn" data-len-mode="zero">千分尺 · 核零点误差 e₀</button>
            <button class="rc-preset-btn" data-len-mode="d">千分尺 · 钢珠直径 d</button>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;background:#141d26;">
            <canvas id="len-canvas" height="236"></canvas>
          </div>

          <div class="hw-grid-2">
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:4px;">
                <span id="len-slider-lbl">游标卡尺量爪张度：</span>
                <strong id="len-jaw-val" style="font-family:var(--font-mono);color:#0f5c4e;">35.00 mm</strong>
              </div>
              <input type="range" class="lab-slider" id="len-jaw-slider" min="0" max="50" step="0.02" value="35.00" />
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                <button class="btn btn-sm btn-primary" id="len-clamp-btn">夹紧测量 / 旋转棘轮</button>
                <button class="btn btn-sm btn-amber" id="len-record-btn">记录当前读数</button>
              </div>
            </div>

            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <span style="font-size:11px;font-weight:800;">测量位置 (6次)：</span>
                <div style="display:flex;gap:3px;">
                  ${[0, 1, 2, 3, 4, 5].map((i) => `<button class="rc-preset-btn ${i === 0 ? 'active' : ''}" data-len-pos="${i}">#${i + 1}</button>`).join('')}
                </div>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <span style="font-size:11px;font-weight:800;">千分尺零点 e₀ (P9)：</span>
                <div style="display:flex;gap:4px;">
                  <button class="rc-preset-btn active" data-len-z="0.015">+0.015mm</button>
                  <button class="rc-preset-btn" data-len-z="-0.026">-0.026mm</button>
                </div>
              </div>
              <div class="led-display green" id="len-readout-led" style="font-size:16px;padding:4px 8px;">35.00 mm</div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>长度测量记录与不确定度评定表（课件 P15）</span>
            <button class="btn btn-sm" id="len-cap-all">采集全部 4×6 组数据</button>
          </div>

          <div style="display:flex;gap:8px;align-items:center;margin-bottom:7px;font-size:11.5px;">
            <span>千分尺零点误差 e₀ (mm)：</span>
            <input class="suda-input" id="len-zerr-in" style="width:84px;" placeholder="+0.015" />
            <span style="color:var(--text-muted);font-size:10.5px;">（测量值 = 示数 − e₀）</span>
          </div>

          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>待测量</th><th>x₁</th><th>x₂</th><th>x₃</th><th>x₄</th><th>x₅</th><th>x₆</th><th>x̄</th><th>S<sub>x̄</sub></th><th>Δ</th><th>u<sub>x</sub></th></tr>
              </thead>
              <tbody>
                ${ROW_KEYS.map((k) => {
                  const sp = SPECIMENS[k];
                  return `
                    <tr>
                      <td class="readonly-cell">${sp.name}</td>
                      ${[0, 1, 2, 3, 4, 5].map((i) => `<td><input class="suda-input" id="len-${k}-${i}" style="width:48px;" /></td>`).join('')}
                      <td><input class="suda-input" id="len-${k}-mean" style="width:52px;" readonly /></td>
                      <td><input class="suda-input" id="len-${k}-sx" style="width:46px;" readonly /></td>
                      <td class="readonly-cell">${sp.delta}</td>
                      <td><input class="suda-input" id="len-${k}-ux" style="width:48px;" readonly /></td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">铜管体积 V<sub>管</sub> (cm³)：<strong id="len-vtube-out" style="color:var(--accent-cyan);">—</strong></div>
            <div class="formula-note" style="margin:0;">钢珠体积 V<sub>球</sub> (mm³)：<strong id="len-vball-out" style="color:var(--accent-cyan);">—</strong></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="len-check-btn" style="flex:1;">计算不确定度并核对</button>
          <button class="btn" id="len-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="len-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《长度测量》核心原理与不确定度公式（课件 P6–P15）</h4>
        <ul>
          <li><strong>游标卡尺原理</strong>：主尺最小分度 y = 1 mm，游标 m = 50 格等于主尺 49 mm，最小读数 <strong>Δx = y / m = 0.02 mm</strong>。读数 <strong>L = K·y + Q·Δx</strong>（不估读）。</li>
          <li><strong>螺旋测微计原理</strong>：螺距 y = 0.5 mm，套筒 50 等分，每格 <strong>Δx = 0.5 / 50 = 0.01 mm</strong>，可估读到 0.005 mm（仪器允许误差 Δ = 0.004 mm）。测杆进退必须使用<strong>棘轮</strong>，听到「咯、咯、咯」三声即停。</li>
          <li><strong>零点误差修正</strong>：使用前旋转棘轮闭合测杆读出初读数 e₀（注意正负），最终值 <strong>d = d<sub>读</sub> − e₀</strong>。</li>
          <li><strong>不确定度评定（P15）</strong>：
            平均值 <strong>x̄ = (1/n) Σ x<sub>i</sub></strong>；
            A 类标准差 <strong>S<sub>x̄</sub> = √[Σ(x<sub>i</sub> − x̄)² / (n(n − 1))]</strong>；
            B 类仪器标准差 <strong>σ = Δ / √3</strong>；
            合成不确定度 <strong>u<sub>x</sub> = √(S<sub>x̄</sub>² + σ²)</strong>，结果写作 <strong>x = x̄ ± u<sub>x</sub></strong>。
          </li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      document.querySelectorAll('[data-len-mode]').forEach((b) => b.addEventListener('click', () => {
        state.mode = b.getAttribute('data-len-mode');
        state.clamped = false;
        if (state.mode === 'zero') {
          state.jawPos = 2.000; state.targetPos = 2.000;
        } else if (state.mode === 'd') {
          state.jawPos = 12.000; state.targetPos = 12.000;
        } else {
          state.jawPos = 35.00; state.targetPos = 35.00;
        }
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      document.querySelectorAll('[data-len-pos]').forEach((b) => b.addEventListener('click', () => {
        state.posIdx = parseInt(b.getAttribute('data-len-pos'), 10);
        if (state.clamped) {
          state.targetPos = getTargetContactReading();
        }
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      document.querySelectorAll('[data-len-z]').forEach((b) => b.addEventListener('click', () => {
        state.zeroErr = parseFloat(b.getAttribute('data-len-z'));
        if (state.clamped && isMicrometerMode()) {
          state.targetPos = getTargetContactReading();
        }
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      }));

      const jawSl = document.getElementById('len-jaw-slider');
      if (jawSl) jawSl.addEventListener('input', () => {
        const raw = parseFloat(jawSl.value);
        const minLimit = getTargetContactReading();
        state.jawPos = Math.max(minLimit, raw);
        state.targetPos = state.jawPos;
        state.clamped = Math.abs(state.jawPos - minLimit) < (isMicrometerMode() ? 0.006 : 0.025);
        syncUI();
      });

      bind('len-clamp-btn', () => {
        state.targetPos = getTargetContactReading();
        state.clamped = true;
        global.SudaLab.playClick('detent');
        setTimeout(() => global.SudaLab.playClick('detent'), 110);
        setTimeout(() => global.SudaLab.playClick('detent'), 220);
        if (state.mode === 'zero') {
          state.zeroChecked = true;
          const zin = document.getElementById('len-zerr-in');
          if (zin) zin.value = (state.zeroErr >= 0 ? '+' : '') + state.zeroErr.toFixed(3);
          global.SudaLab.showToast(`棘轮「咯咯咯」三声停！读出零点误差 e₀ = ${state.zeroErr >= 0 ? '+' : ''}${state.zeroErr.toFixed(3)} mm`);
        } else if (state.mode === 'd') {
          state.microDone = true;
          global.SudaLab.showToast(`棘轮微调接触钢珠（第 ${state.posIdx + 1} 处），修正后直径 ${(state.targetPos - state.zeroErr).toFixed(3)} mm！`);
        } else {
          state.vernierDone = true;
          global.SudaLab.showToast(`量爪轻贴${SPECIMENS[state.mode].name}（第 ${state.posIdx + 1} 处）：${state.targetPos.toFixed(2)} mm！`);
        }
        syncUI(); notifyChange();
      });

      bind('len-record-btn', () => {
        if (!state.clamped) {
          global.SudaLab.showToast('请先点击「夹紧测量 / 旋转棘轮」使量爪轻贴待测部位！');
          return;
        }
        if (state.mode === 'zero') {
          const zin = document.getElementById('len-zerr-in');
          if (zin) zin.value = (state.zeroErr >= 0 ? '+' : '') + state.zeroErr.toFixed(3);
          state.zeroChecked = true;
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`已记录零点误差 e₀ = ${state.zeroErr >= 0 ? '+' : ''}${state.zeroErr.toFixed(3)} mm！`);
        } else {
          const val = state.mode === 'd' ? (state.targetPos - state.zeroErr) : state.targetPos;
          const inp = document.getElementById(`len-${state.mode}-${state.posIdx}`);
          if (inp) inp.value = val.toFixed(state.mode === 'd' ? 3 : 2);
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`已记录 ${SPECIMENS[state.mode].name} 第 ${state.posIdx + 1} 次 = ${val.toFixed(state.mode === 'd' ? 3 : 2)} mm！`);
          state.posIdx = (state.posIdx + 1) % 6;
          state.clamped = false;
        }
        syncUI(); notifyChange();
      });

      bind('len-cap-all', () => {
        const zin = document.getElementById('len-zerr-in');
        if (zin) zin.value = (state.zeroErr >= 0 ? '+' : '') + state.zeroErr.toFixed(3);
        ROW_KEYS.forEach((k) => {
          const sp = SPECIMENS[k];
          const dec = k === 'd' ? 3 : 2;
          sp.vals.forEach((v, i) => {
            const inp = document.getElementById(`len-${k}-${i}`);
            if (inp) inp.value = v.toFixed(dec);
          });
        });
        state.vernierDone = true;
        state.zeroChecked = true;
        state.microDone = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成铜管 (h, d₁, d₂) 与扣除零点误差后的钢珠直径 d 全部 24 组数据采集！');
        notifyChange();
      });

      bind('len-check-btn', () => {
        const results = {};
        let allValid = true;
        ROW_KEYS.forEach((k) => {
          const sp = SPECIMENS[k];
          const dec = k === 'd' ? 3 : 2;
          const arr = [];
          for (let i = 0; i < 6; i++) {
            const v = parseFloat(document.getElementById(`len-${k}-${i}`)?.value);
            if (!isNaN(v)) arr.push(v);
          }
          if (arr.length < 6) { allValid = false; return; }
          const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
          const varSum = arr.reduce((s, x) => s + (x - mean) ** 2, 0);
          const sx = Math.sqrt(varSum / (arr.length * (arr.length - 1)));
          const sigma = sp.delta / Math.sqrt(3);
          const ux = Math.sqrt(sx * sx + sigma * sigma);
          const mEl = document.getElementById(`len-${k}-mean`);
          const sEl = document.getElementById(`len-${k}-sx`);
          const uEl = document.getElementById(`len-${k}-ux`);
          if (mEl) mEl.value = mean.toFixed(dec);
          if (sEl) sEl.value = sx.toFixed(4);
          if (uEl) uEl.value = ux.toFixed(dec + 1);
          results[k] = { mean, sx, ux };
        });

        const zIn = parseFloat(document.getElementById('len-zerr-in')?.value);
        const fb = document.getElementById('len-feedback');
        if (allValid && !isNaN(zIn)) {
          const vTubeCm3 = (Math.PI / 4) * (results.d1.mean ** 2 - results.d2.mean ** 2) * results.h.mean / 1000;
          const vBallMm3 = (Math.PI / 6) * (results.d.mean ** 3);
          const vtEl = document.getElementById('len-vtube-out');
          const vbEl = document.getElementById('len-vball-out');
          if (vtEl) vtEl.textContent = `${vTubeCm3.toFixed(3)} cm³`;
          if (vbEl) vbEl.textContent = `${vBallMm3.toFixed(2)} mm³`;

          const okH = Math.abs(results.h.mean - 30.24) < 0.15;
          const okD1 = Math.abs(results.d1.mean - 24.62) < 0.15;
          const okD2 = Math.abs(results.d2.mean - 18.46) < 0.15;
          const okD = Math.abs(results.d.mean - 8.0425) < 0.05;
          state.reportPassed = okH && okD1 && okD2 && okD;
          if (fb) {
            fb.innerHTML = state.reportPassed
              ? `<div class="fb-item ok">🎉 全部 4 组长度测量与合成不确定度评定通过！<br />h = ${results.h.mean.toFixed(2)} ± ${results.h.ux.toFixed(3)} mm，d₁ = ${results.d1.mean.toFixed(2)} ± ${results.d1.ux.toFixed(3)} mm，d₂ = ${results.d2.mean.toFixed(2)} ± ${results.d2.ux.toFixed(3)} mm，钢珠 d = ${results.d.mean.toFixed(3)} ± ${results.d.ux.toFixed(4)} mm！</div>`
              : `<div class="fb-item warn">部分数据偏离铜管或钢珠真实尺寸，请确认千分尺读数已扣除零点误差 e₀ 并重新核对。</div>`;
          }
        } else {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先核对零点误差 e₀ 并填满铜管 h, d₁, d₂ 及钢珠直径 d 的全部 6 次测量数据后再验算。</div>`;
        }
        notifyChange();
      });

      bind('len-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 长度测量`,
          `- 螺旋测微计零点误差 e₀ = ${g('len-zerr-in')} mm`,
          `- 铜管体积 V_管 = ${document.getElementById('len-vtube-out')?.textContent || '—'}，钢珠体积 V_球 = ${document.getElementById('len-vball-out')?.textContent || '—'}`,
          ``,
          `| 待测量 | x₁ | x₂ | x₃ | x₄ | x₅ | x₆ | x̄ | S_x̄ | Δ | u_x |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...ROW_KEYS.map((k) => {
            const sp = SPECIMENS[k];
            const vals = [0, 1, 2, 3, 4, 5].map((i) => g(`len-${k}-${i}`)).join(' | ');
            return `| ${sp.name} | ${vals} | ${g(`len-${k}-mean`)} | ${g(`len-${k}-sx`)} | ${sp.delta} | ${g(`len-${k}-ux`)} |`;
          })
        ].join('\n'));
      });
    }

    function syncUI() {
      document.querySelectorAll('[data-len-mode]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-len-mode') === state.mode));
      document.querySelectorAll('[data-len-pos]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-len-pos'), 10) === state.posIdx));
      document.querySelectorAll('[data-len-z]').forEach((b) => b.classList.toggle('active', Math.abs(parseFloat(b.getAttribute('data-len-z')) - state.zeroErr) < 1e-4));

      const sl = document.getElementById('len-jaw-slider');
      const lbl = document.getElementById('len-slider-lbl');
      const valEl = document.getElementById('len-jaw-val');
      const led = document.getElementById('len-readout-led');
      const isMicro = isMicrometerMode();
      if (sl) {
        sl.min = isMicro ? '-0.05' : '0';
        sl.max = isMicro ? '15.00' : '50.00';
        sl.step = isMicro ? '0.005' : '0.02';
        sl.value = String(state.jawPos);
      }
      if (lbl) lbl.textContent = isMicro ? '千分尺微分筒行程：' : '游标卡尺量爪张度：';
      const disp = getDisplayReading();
      const txt = isMicro ? `${disp.toFixed(3)} mm` : `${disp.toFixed(2)} mm`;
      if (valEl) valEl.textContent = txt;
      if (led) {
        if (state.mode === 'zero') {
          led.textContent = `e₀ = ${disp >= 0 ? '+' : ''}${disp.toFixed(3)} mm`;
        } else if (state.mode === 'd') {
          led.textContent = `${disp.toFixed(3)} mm (净 ${(disp - state.zeroErr).toFixed(3)})`;
        } else {
          led.textContent = `${SPECIMENS[state.mode].name}: ${disp.toFixed(2)} mm`;
        }
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《长度测量》操作进度';
      const steps = [
        {
          id: 'len-1', title: '游标卡尺测铜管高度 h、外径 d₁ 与内径 d₂', slideRef: 'P6-7, P13',
          desc: '分别切换外量爪（测 h, d₁）与内量爪（测 d₂），点击「夹紧测量」观察 50 分度游标放大重合刻线并读数。',
          targets: ['[data-len-mode="h"]', '#len-clamp-btn'],
          checks: () => [{ text: '已完成游标卡尺夹紧与放大读数', met: state.vernierDone }]
        },
        {
          id: 'len-2', title: '螺旋测微计旋转棘轮核查零点误差 e₀', slideRef: 'P8-9',
          desc: '切至「千分尺 · 核零点误差 e₀」，旋转棘轮使测杆接触砧台，听三声「咯咯咯」后读出初读数 e₀（注意正负号）。',
          targets: ['[data-len-mode="zero"]', '#len-clamp-btn'],
          checks: () => [{ text: '已完成千分尺零点误差 e₀ 核查', met: state.zeroChecked }]
        },
        {
          id: 'len-3', title: '螺旋测微计测钢珠直径 d 并扣除零点误差', slideRef: 'P14',
          desc: '切至「千分尺 · 钢珠直径 d」，用棘轮夹持小钢珠，从主尺半毫米刻线与微分筒估读至 0.005 mm，再减去 e₀。',
          targets: ['[data-len-mode="d"]', '#len-clamp-btn'],
          checks: () => [{ text: '已完成钢珠直径测量与零点修正', met: state.microDone }]
        },
        {
          id: 'len-4', title: '整理 6 次测量数据，评定 A/B 类与合成不确定度', slideRef: 'P15',
          desc: '切至右侧实验报告，采集全部 4×6 组数据并点击「计算不确定度并核对」，自动计算 x̄、S_x̄、σ=Δ/√3 与 u_x！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '全部长度与合成不确定度核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '长度测量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `长度测量演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#len-main-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          demo._setNarration('① 先用游标卡尺外量爪夹持铜管测高度 h，注意下方放大窗中红线标出的重合格 Q！', 0.35);
          await demo._clickEl('[data-len-mode="h"]', runId, null, 550);
          await demo._clickEl('#len-clamp-btn', runId, null, 900);
          demo._setNarration('② 再切至内量爪测铜管内径 d₂，量爪撑住铜管内壁读数！', 0.85);
          await demo._clickEl('[data-len-mode="d2"]', runId, null, 550);
          await demo._clickEl('#len-clamp-btn', runId, null, 900);
        } else if (idx === 1) {
          demo._setNarration('切至螺旋测微计核零模式，旋转棘轮闭合测杆与砧台，读出正零点误差 e₀ = +0.015 mm！', 0.7);
          await demo._clickEl('[data-len-mode="zero"]', runId, null, 550);
          await demo._clickEl('#len-clamp-btn', runId, null, 950);
        } else if (idx === 2) {
          demo._setNarration('夹持小钢珠并观察微分筒滚动读数，系统自动扣除零点误差 e₀ 得到真实直径 d！', 0.75);
          await demo._clickEl('[data-len-mode="d"]', runId, null, 550);
          await demo._clickEl('#len-clamp-btn', runId, null, 950);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#len-cap-all', runId, null, 750);
          await demo._clickEl('#len-check-btn', runId, null, 750);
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
        const diff = state.targetPos - state.jawPos;
        if (Math.abs(diff) > 0.0005) {
          state.jawPos += diff * Math.min(1, dt * 8.5);
          if (Math.abs(state.targetPos - state.jawPos) <= 0.001) state.jawPos = state.targetPos;
          syncUI();
        }
        renderCanvas();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.mode = 'h'; state.posIdx = 0; state.zeroErr = 0.015;
        state.jawPos = 35.00; state.targetPos = 35.00; state.clamped = false;
        state.vernierDone = false; state.zeroChecked = false; state.microDone = false; state.reportPassed = false;
        syncUI(); renderCanvas();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        const isMicro = isMicrometerMode();
        return {
          p1: { cls: 'ok', text: isMicro ? '螺旋测微计 (0.01mm)' : '游标卡尺 (0.02mm)' },
          p2: { cls: state.clamped ? 'ok' : 'warn', text: state.clamped ? '量爪已轻贴待测位' : '调节量爪中' },
          p3: { cls: 'ok', text: `零点误差 e₀=${state.zeroErr >= 0 ? '+' : ''}${state.zeroErr.toFixed(3)}mm` }
        };
      },
      getCaution() {
        if (isMicrometerMode() && !state.zeroChecked && state.mode === 'd') {
          return { text: '提示（课件 P9）：使用螺旋测微计测量钢珠前，建议先切至「核零点误差 e₀」读出初读数，避免忘记修正零点误差！' };
        }
        return null;
      }
    };
  });
})(window);
