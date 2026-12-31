/* ==========================================================================
   实验 MC-06：受迫振动的研究-波尔共振仪 (BG-2 型波尔共振仪 + 电磁阻尼 + 频闪相位法)
   严格对照苏州大学杨俊义老师课件 P1~P17（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  // Frequency ratio sweep points ω/ω0 = T0/T (7 points matching Slide 17 Table 1!)
  const SWEEP_RATIOS = [0.75, 0.88, 0.96, 1.00, 1.04, 1.12, 1.25];

  global.SudaLab.registerPlugin('pohl-resonance', function createPohlResonancePlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // Exact BG-2 Pohl Resonance Apparatus physics (Slides 7-17):
    // Natural period T0 = 1.600 s -> ω0 = 2π / T0 = 3.9270 rad/s
    // Electromagnetic eddy-current damping gears 0, 1, 2, 3: β = [0.004, 0.080, 0.160, 0.300] s⁻¹ (β1 < β2 < β3!)
    // Driving torque parameter m = 96.0 deg/s² -> steady peak amplitudes: β1≈152.8°, β2≈76.4°, β3≈40.9°
    const TRUE_T0 = 1.600;
    const W0 = (2 * Math.PI) / TRUE_T0;
    const BETAS = [0.004, 0.080, 0.160, 0.300]; // 档位 0, 1, 2, 3
    const M_DRIVE = 96.0; // deg/s²

    const state = {
      power: false,
      motorOn: false,         // 强迫力电机开关 (关=测固有周期T0/阻尼衰减β; 开=测受迫振动)
      strobeOn: false,        // 频闪灯开关 (测相位差 φ)
      dampGear: 1,            // 阻尼档位: 0 | 1 | 2 | 3 (Slide 14, 17)
      driveRatio: 1.00,       // ω / ω0 = T0 / T (0.65 ~ 1.35)
      // Real-time 2nd-order ODE state (degrees!)
      thetaDeg: 0,
      velDeg: 0,
      drivePhase: 0,          // ω t (rad)
      strobeFlash: 0,         // flash glow intensity 0..1
      strobeHoldDeg: 0,       // wheel angle frozen at instant of stroboscopic flash
      // Progress flags & captured data for curve canvas
      t0Done: false,
      betaDone: false,
      forcedDone: false,
      activeTableGear: 1,     // 报告表当前展示阻尼档位 (1 | 2 | 3)
      capturedForced: { 1: [], 2: [], 3: [] }, // [{ ratio, T, A, phi }]
      capturedBeta: { 1: 0, 2: 0, 3: 0 },
      reportPassed: false
    };

    let guideEngine = null;

    function getBeta(gear) {
      return BETAS[gear != null ? gear : state.dampGear];
    }

    function getDriveW() {
      return W0 * state.driveRatio;
    }

    function getDriveT() {
      return TRUE_T0 / state.driveRatio;
    }

    function steadyAmplitudeDeg(ratio, gear) {
      const w = W0 * ratio;
      const b = getBeta(gear);
      return M_DRIVE / Math.hypot(W0 * W0 - w * w, 2 * b * w);
    }

    function steadyPhaseDeg(ratio, gear) {
      const w = W0 * ratio;
      const b = getBeta(gear);
      // Matches Slide 10 curve: 0° at low freq -> -90° at ω=ω0 -> -180° at high freq
      return (Math.atan2(-2 * b * w, W0 * W0 - w * w) * 180) / Math.PI;
    }

    function stepPhysics(dt) {
      if (state.strobeFlash > 0) state.strobeFlash = Math.max(0, state.strobeFlash - dt * 5.0);
      if (!state.power) return;

      const b = getBeta();
      const w = getDriveW();
      const effDt = Math.min(0.04, dt);
      const sub = 6;
      const h = effDt / sub;

      for (let i = 0; i < sub; i++) {
        const prevPsi = state.drivePhase;
        const driveTerm = state.motorOn ? M_DRIVE * Math.cos(state.drivePhase) : 0;
        const acc = driveTerm - 2 * b * state.velDeg - (W0 * W0) * state.thetaDeg;
        state.velDeg += acc * h;
        state.thetaDeg += state.velDeg * h;
        // Clamp mechanical stops ±175°
        if (state.thetaDeg > 175) { state.thetaDeg = 175; state.velDeg *= -0.3; }
        if (state.thetaDeg < -175) { state.thetaDeg = -175; state.velDeg *= -0.3; }

        if (state.motorOn) {
          state.drivePhase += w * h;
          // Stroboscopic flash fires each time driving crank passes top-dead-center (ωt = 2kπ)!
          if (Math.floor(state.drivePhase / (2 * Math.PI)) > Math.floor(prevPsi / (2 * Math.PI))) {
            if (state.strobeOn) {
              state.strobeFlash = 1.0;
              state.strobeHoldDeg = state.thetaDeg;
            }
          }
        }
      }
      updatePohlLeds();
    }

    function renderApparatusCanvas() {
      const c = document.getElementById('pohl-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 440, H = 236;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#111923';
      ctx.fillRect(0, 0, W, H);

      // --- Left: BG-2 Copper Balance Wheel + Translucent Protractor Ring + Eddy Magnet (raw_11.jpg!) ---
      const wx = W * 0.36;
      const wy = H * 0.52;
      const wheelR = 66;
      const ringR = 84;

      // Translucent acrylic degree scale ring (-180°..0°..+180°, 0° at top!)
      ctx.strokeStyle = 'rgba(148,163,184,0.45)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(wx, wy, ringR, 0, Math.PI * 2); ctx.stroke();

      for (let deg = -180; deg < 180; deg += 15) {
        const rad = ((deg - 90) * Math.PI) / 180;
        const isMajor = deg % 45 === 0;
        const r1 = ringR - (isMajor ? 9 : 4);
        ctx.strokeStyle = deg === 0 ? '#48e5c2' : (isMajor ? '#cbd5e1' : '#64748b');
        ctx.lineWidth = isMajor ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(wx + Math.cos(rad) * r1, wy + Math.sin(rad) * r1);
        ctx.lineTo(wx + Math.cos(rad) * ringR, wy + Math.sin(rad) * ringR);
        ctx.stroke();
      }
      ctx.fillStyle = '#9fb0c6'; ctx.font = '700 9px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
      ctx.fillText('0°', wx, wy - ringR - 5);
      ctx.fillText('+90°', wx + ringR + 14, wy + 3);
      ctx.fillText('-90°', wx - ringR - 14, wy + 3);

      // Electromagnetic Eddy-Current Damper Coil at bottom of wheel (glows amber with gear 1/2/3!)
      const dampAlpha = state.power ? (state.dampGear / 3) * 0.85 : 0;
      ctx.fillStyle = state.dampGear > 0 && state.power
        ? `rgba(245, 158, 11, ${0.25 + dampAlpha * 0.6})`
        : '#334155';
      ctx.fillRect(wx - 22, wy + wheelR - 10, 44, 22);
      ctx.strokeStyle = state.dampGear > 0 && state.power ? '#fbbf24' : '#64748b'; ctx.lineWidth = 1.4;
      ctx.strokeRect(wx - 22, wy + wheelR - 10, 44, 22);
      ctx.fillStyle = '#fef3c7'; ctx.font = '700 8.5px "Segoe UI", sans-serif';
      ctx.fillText(`电磁阻尼 ${state.dampGear} 档`, wx, wy + wheelR + 5);

      // Rotating spoked copper balance wheel (6 circular cutouts like Slide 11!)
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate((state.thetaDeg * Math.PI) / 180);

      const cGrad = ctx.createRadialGradient(-14, -14, 6, 0, 0, wheelR);
      cGrad.addColorStop(0, '#e5a95c');
      cGrad.addColorStop(0.65, '#b86f28');
      cGrad.addColorStop(1, '#784010');
      ctx.fillStyle = cGrad;
      ctx.beginPath(); ctx.arc(0, 0, wheelR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.8; ctx.stroke();

      // 6 circular cutouts
      ctx.fillStyle = '#111923';
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 38, Math.sin(a) * 38, 13.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Coiled hairspring center
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let t = 0; t < Math.PI * 5; t += 0.25) {
        const r = 3 + (t / (Math.PI * 5)) * 16;
        const sx = Math.cos(t) * r, sy = Math.sin(t) * r;
        if (t === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Crisp radial reading pointer (pointing straight up at θ = 0°)
      ctx.strokeStyle = '#48e5c2'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(0, -ringR + 2); ctx.stroke();
      ctx.fillStyle = '#48e5c2';
      ctx.beginPath(); ctx.arc(0, -ringR + 2, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Stroboscopic flash ghost marker (频闪法冻住相位角!)
      if (state.strobeOn && state.motorOn && state.power) {
        const sRad = ((state.strobeHoldDeg - 90) * Math.PI) / 180;
        const sx = wx + Math.cos(sRad) * (ringR - 4);
        const sy = wy + Math.sin(sRad) * (ringR - 4);
        ctx.strokeStyle = `rgba(251, 113, 133, ${0.55 + state.strobeFlash * 0.45})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.fillStyle = '#fb7185';
        ctx.beginPath(); ctx.arc(sx, sy, 4.5 + state.strobeFlash * 3, 0, Math.PI * 2); ctx.fill();
      }

      // --- Right: Eccentric Motor Flywheel + Connecting Rod (强迫力电机与连杆) ---
      const mx = W * 0.79;
      const my = H * 0.58;
      const mR = 34;

      // Motor base & disc
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(mx, my, mR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = state.motorOn && state.power ? '#38bdf8' : '#475569'; ctx.lineWidth = 2; ctx.stroke();

      const crankX = mx + Math.cos(state.drivePhase - Math.PI / 2) * 20;
      const crankY = my + Math.sin(state.drivePhase - Math.PI / 2) * 20;

      // Rocker arm pivot below wheel
      const rockX = wx + 8 + Math.sin(state.drivePhase) * 14;
      const rockY = wy + 24;

      // Connecting rod from eccentric crank pin to rocker arm
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(rockX, rockY); ctx.lineTo(crankX, crankY); ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(crankX, crankY, 4.5, 0, Math.PI * 2); ctx.fill();

      // Flash lamp icon (频闪灯)
      ctx.fillStyle = state.strobeFlash > 0.25 ? '#fef08a' : (state.strobeOn ? '#92400e' : '#334155');
      ctx.fillRect(mx - 22, my + mR + 12, 44, 16);
      ctx.strokeStyle = '#64748b'; ctx.strokeRect(mx - 22, my + mR + 12, 44, 16);
      ctx.fillStyle = state.strobeFlash > 0.25 ? '#0f172a' : '#e2e8f0';
      ctx.font = '700 9px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(state.strobeOn ? '⚡ 频闪灯开' : '频闪灯关', mx, my + mR + 23);

      // Top-right telemetry overlay
      ctx.fillStyle = 'rgba(15,23,32,0.84)';
      ctx.fillRect(W * 0.56, 8, W * 0.42, 66);
      ctx.fillStyle = '#7efad3'; ctx.font = '700 10px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      const xTxt = W * 0.56 + 7;
      ctx.fillText(`ω/ω₀ = ${state.driveRatio.toFixed(2)} | T = ${getDriveT().toFixed(3)}s`, xTxt, 24);
      ctx.fillStyle = '#fde68a';
      ctx.fillText(`瞬时摆角 θ = ${state.thetaDeg.toFixed(1)}°`, xTxt, 40);
      ctx.fillStyle = '#fb7185';
      const phiNow = steadyPhaseDeg(state.driveRatio, state.dampGear);
      ctx.fillText(state.motorOn ? `稳态幅 ${steadyAmplitudeDeg(state.driveRatio, state.dampGear).toFixed(1)}° · φ=${phiNow.toFixed(1)}°` : `自由衰减 β=${getBeta().toFixed(3)} s⁻¹`, xTxt, 56);

      ctx.restore();
    }

    function drawResonanceCurves() {
      const c = document.getElementById('pohl-curve-canvas');
      if (!c) return;
      const W = c.clientWidth || 340, H = 160;
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0d1620'; ctx.fillRect(0, 0, W, H);

      const midX = W / 2;
      const colors = { 1: '#48e5c2', 2: '#38bdf8', 3: '#fbbf24' };

      // --- Left subplot: Amplitude-Frequency A(ω/ω0) (Slide 10 left!) ---
      const pL = 28, pR = midX - 10, pT = 20, pB = H - 22;
      const xA = (r) => pL + ((r - 0.6) / 0.8) * (pR - pL);
      const yA = (deg) => pB - (Math.min(165, deg) / 165) * (pB - pT);

      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pL, pT); ctx.lineTo(pL, pB); ctx.lineTo(pR, pB); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(xA(1.0), pT); ctx.lineTo(xA(1.0), pB); ctx.stroke();
      ctx.setLineDash([]);

      [1, 2, 3].forEach((g) => {
        ctx.strokeStyle = colors[g]; ctx.lineWidth = g === state.activeTableGear ? 2 : 1.1;
        ctx.beginPath();
        for (let r = 0.62; r <= 1.38; r += 0.015) {
          const a = steadyAmplitudeDeg(r, g);
          if (r === 0.62) ctx.moveTo(xA(r), yA(a)); else ctx.lineTo(xA(r), yA(a));
        }
        ctx.stroke();
        // Measured scatter dots
        ctx.fillStyle = colors[g];
        (state.capturedForced[g] || []).forEach((pt) => {
          ctx.beginPath(); ctx.arc(xA(pt.ratio), yA(pt.A), 2.5, 0, Math.PI * 2); ctx.fill();
        });
      });

      ctx.fillStyle = '#e2e8f0'; ctx.font = '700 9px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
      ctx.fillText('幅频 A(°) vs ω/ω₀', pL + 2, 13);
      ctx.textAlign = 'center';
      ctx.fillText('1.0', xA(1.0), H - 8);

      // --- Right subplot: Phase-Frequency φ(ω/ω0) (Slide 10 right!) ---
      const qL = midX + 26, qR = W - 10;
      const xP = (r) => qL + ((r - 0.6) / 0.8) * (qR - qL);
      const yP = (deg) => pT + ((-deg) / 180) * (pB - pT); // 0° at top, -90° middle, -180° bottom

      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(qL, pT); ctx.lineTo(qL, pB); ctx.lineTo(qR, pB); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xP(1.0), pT); ctx.lineTo(xP(1.0), pB);
      ctx.moveTo(qL, yP(-90)); ctx.lineTo(qR, yP(-90));
      ctx.stroke(); ctx.setLineDash([]);

      [1, 2, 3].forEach((g) => {
        ctx.strokeStyle = colors[g]; ctx.lineWidth = g === state.activeTableGear ? 2 : 1.1;
        ctx.beginPath();
        for (let r = 0.62; r <= 1.38; r += 0.015) {
          const ph = steadyPhaseDeg(r, g);
          if (r === 0.62) ctx.moveTo(xP(r), yP(ph)); else ctx.lineTo(xP(r), yP(ph));
        }
        ctx.stroke();
        ctx.fillStyle = colors[g];
        (state.capturedForced[g] || []).forEach((pt) => {
          ctx.beginPath(); ctx.arc(xP(pt.ratio), yP(pt.phi), 2.5, 0, Math.PI * 2); ctx.fill();
        });
      });

      ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left';
      ctx.fillText('相频 φ(°) vs ω/ω₀', qL + 2, 13);
      ctx.textAlign = 'right';
      ctx.fillText('-90°', qL - 2, yP(-90) + 3);
      ctx.textAlign = 'center';
      ctx.fillText('1.0', xP(1.0), H - 8);
    }

    function updatePohlLeds() {
      const tLed = document.getElementById('pohl-led-t');
      const aLed = document.getElementById('pohl-led-a');
      const pLed = document.getElementById('pohl-led-phi');
      const on = state.power;
      if (tLed) {
        tLed.classList.toggle('off', !on);
        const b = getBeta();
        const freeT = (2 * Math.PI) / Math.sqrt(Math.max(0.1, W0 * W0 - b * b));
        tLed.textContent = on ? `${(state.motorOn ? getDriveT() : freeT).toFixed(3)} s` : '---';
      }
      if (aLed) {
        aLed.classList.toggle('off', !on);
        const val = state.motorOn ? steadyAmplitudeDeg(state.driveRatio, state.dampGear) : Math.abs(state.thetaDeg);
        aLed.textContent = on ? `${val.toFixed(1)}°` : '---';
      }
      if (pLed) {
        pLed.classList.toggle('off', !on || !state.motorOn);
        pLed.textContent = (on && state.motorOn)
          ? (state.strobeOn ? `${steadyPhaseDeg(state.driveRatio, state.dampGear).toFixed(1)}°` : '开频闪测φ')
          : '---';
      }
    }

    function renderForcedTable() {
      const tbody = document.getElementById('pohl-t1-body');
      if (!tbody) return;
      const pts = state.capturedForced[state.activeTableGear] || [];
      if (!pts.length) {
        tbody.innerHTML = `<tr><td colspan="5" style="color:var(--text-muted);padding:8px;">点击「扫频采 3 档幅频/相频」采集阻尼档 1/2/3 共振曲线</td></tr>`;
        return;
      }
      tbody.innerHTML = pts.map((p, idx) => `
        <tr>
          <td class="readonly-cell">${idx + 1}</td>
          <td><strong>${p.A.toFixed(1)}</strong></td>
          <td style="color:#fb7185;">${p.phi.toFixed(1)}°</td>
          <td>${p.T.toFixed(3)}</td>
          <td style="color:var(--accent-cyan);">${p.ratio.toFixed(2)}</td>
        </tr>
      `).join('');
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="pohl-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">BG-2 型波尔共振仪（铜质摆轮 · 电磁阻尼 · 频闪测相）</span>
            <span class="hw-box-model">固有周期 T₀=1.600s · 阻尼档位 0 / 1 / 2 / 3 · 课件 P7–P17</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:7px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">周期显示 T (s)</div>
              <div class="led-display off" id="pohl-led-t">---</div>
            </div>
            <div style="background:#1c2126;padding:7px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">摆轮振幅 A (°)</div>
              <div class="led-display green off" id="pohl-led-a">---</div>
            </div>
            <div style="background:#1c2126;padding:7px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;margin-bottom:3px;">频闪相位差 φ (°)</div>
              <div class="led-display off" id="pohl-led-phi">---</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:9px;background:#111923;">
            <canvas id="pohl-canvas" height="236"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：电源 / 电机 / 频闪 / 拨动摆轮 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:7px;">
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="pohl-pwr-btn">电源：关</button>
                <button class="btn btn-sm" id="pohl-motor-btn">强迫力电机：关</button>
                <button class="btn btn-sm btn-amber" id="pohl-strobe-btn">频闪灯：关</button>
              </div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="pohl-kick-btn">拨动摆轮 120° (自由/阻尼振)</button>
                <button class="btn btn-sm" id="pohl-settle-btn">快进至受迫稳态</button>
              </div>
            </div>

            <!-- 右：阻尼档位 0/1/2/3 与强迫力频率 ω/ω0 调速 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span style="font-size:11px;font-weight:800;">电磁阻尼档位：</span>
                <div style="display:flex;gap:4px;">
                  <button class="rc-preset-btn" data-pohl-g="0">0 (测T₀)</button>
                  <button class="rc-preset-btn active" data-pohl-g="1">1 档(β₁)</button>
                  <button class="rc-preset-btn" data-pohl-g="2">2 档(β₂)</button>
                  <button class="rc-preset-btn" data-pohl-g="3">3 档(β₃)</button>
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:2px;">
                <span>电机调速 ω/ω₀ = T₀/T：</span>
                <strong id="pohl-ratio-val" style="font-family:var(--font-mono);color:#0f5c4e;">1.00 (T=1.600s)</strong>
              </div>
              <input type="range" class="lab-slider" id="pohl-ratio-slider" min="0.65" max="1.35" step="0.01" value="1.00" />
            </div>
          </div>
        </div>
      `;

      // Exact Slide 17 Report Tables (Table 3: T0, Table 2: β via 4-period log decrement, Table 1: A & φ vs T0/T)
      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表三固有周期 T₀ &amp; 表二阻尼系数 β（课件 P17）</span>
            <button class="btn btn-sm" id="pohl-cap-free">测 T₀ 与 β₁/β₂/β₃</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
            <div class="formula-note" style="margin:0;">固有周期 T̄₀ (s)：<input class="suda-input" id="pohl-t0-out" style="width:66px;" placeholder="1.600" /></div>
            <div class="formula-note" style="margin:0;">固有角频 ω₀ (rad/s)：<input class="suda-input" id="pohl-w0-out" style="width:66px;" readonly /></div>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>阻尼档</th><th>A₁ (°)</th><th>A₅ (°)</th><th>ln(A₁/A₅)</th><th>T (s)</th><th>β=(1/4T)ln(A₁/A₅)</th></tr></thead>
              <tbody id="pohl-t2-body">
                <tr><td colspan="6" style="color:var(--text-muted);padding:7px;">点击「测 T₀ 与 β₁/β₂/β₃」按对数减缩法 (n=4) 测定三档阻尼系数</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表一：幅频与相频特性曲线（阻尼档 1/2/3 · P10, P17）</span>
            <button class="btn btn-sm" id="pohl-cap-forced">扫频采 3 档幅频/相频</button>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:7px;">
            <canvas id="pohl-curve-canvas" height="160"></canvas>
          </div>

          <div style="display:flex;gap:4px;margin-bottom:5px;align-items:center;">
            <span style="font-size:10.5px;color:var(--text-muted);">查看数据表：</span>
            <button class="rc-preset-btn active" data-pohl-tbl="1">阻尼 1 档 (β₁)</button>
            <button class="rc-preset-btn" data-pohl-tbl="2">阻尼 2 档 (β₂)</button>
            <button class="rc-preset-btn" data-pohl-tbl="3">阻尼 3 档 (β₃)</button>
          </div>

          <div class="report-table-wrap" style="max-height:132px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>n</th><th>振幅 A (°)</th><th>相位差 φ (°)</th><th>周期 T (s)</th><th>T₀/T (ω/ω₀)</th></tr></thead>
              <tbody id="pohl-t1-body">
                <tr><td colspan="5" style="color:var(--text-muted);padding:8px;">点击「扫频采 3 档幅频/相频」采集阻尼档 1/2/3 共振曲线</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="pohl-check-btn" style="flex:1;">核对 T₀、β 与共振特性</button>
          <button class="btn" id="pohl-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="pohl-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《受迫振动的研究—波尔共振仪》核心公式（课件 P7–P17）</h4>
        <ul>
          <li><strong>受迫振动微分方程</strong>：<strong>d²θ/dt² + 2β dθ/dt + ω₀² θ = m cos(ωt)</strong>，稳态特解为 <strong>θ = θ₂ cos(ωt + φ)</strong>。</li>
          <li><strong>幅频与相频特性（P8）</strong>：
            <br />振幅 <strong>θ₂ = m / √[(ω₀² − ω²)² + 4β²ω²]</strong>；
            <br />相位差 <strong>φ = arctan[−2βω / (ω₀² − ω²)] = arctan[−β T₀² T / (π(T² − T₀²))]</strong>。
          </li>
          <li><strong>共振规律（P9–P10）</strong>：位移共振角频率 <strong>ω<sub>r</sub> = √(ω₀² − 2β²)</strong>，共振振幅 <strong>θ<sub>r</sub> = m / [2β√(ω₀² − β²)]</strong>。阻尼 β 越小，共振峰越高越尖锐、ω<sub>r</sub> 越接近 ω₀；在 <strong>ω = ω₀ (T = T₀)</strong> 处，任意阻尼的相位差恒为 <strong>φ = −90°</strong>！</li>
          <li><strong>阻尼系数测定（P13, P17）</strong>：撤去强迫力测自由阻尼振动振幅衰减，间隔 4 周期求 <strong>β = (1 / (4T)) ln(A<sub>i</sub> / A<sub>i+4</sub>)</strong>。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderApparatusCanvas();
      drawResonanceCurves();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('pohl-pwr-btn', () => {
        state.power = !state.power;
        if (!state.power) { state.motorOn = false; state.strobeOn = false; }
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('pohl-motor-btn', () => {
        if (!state.power) state.power = true;
        state.motorOn = !state.motorOn;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('pohl-strobe-btn', () => {
        if (!state.power) state.power = true;
        state.strobeOn = !state.strobeOn;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('pohl-kick-btn', () => {
        state.power = true;
        state.motorOn = false;
        state.thetaDeg = 120;
        state.velDeg = 0;
        if (state.dampGear === 0) state.t0Done = true;
        else state.betaDone = true;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(state.dampGear === 0
          ? `0 档自由振动：测固有周期 T₀ = ${TRUE_T0.toFixed(3)} s！`
          : `${state.dampGear} 档自由阻尼衰减（β = ${getBeta().toFixed(3)} s⁻¹），观察振幅按 e^(-βt) 衰减！`);
        syncUI(); notifyChange();
      });

      bind('pohl-settle-btn', () => {
        state.power = true;
        state.motorOn = true;
        const A = steadyAmplitudeDeg(state.driveRatio, state.dampGear);
        const phiRad = (steadyPhaseDeg(state.driveRatio, state.dampGear) * Math.PI) / 180;
        state.thetaDeg = A * Math.cos(state.drivePhase + phiRad);
        state.velDeg = -A * getDriveW() * Math.sin(state.drivePhase + phiRad);
        state.strobeHoldDeg = A * Math.cos(phiRad);
        state.forcedDone = true;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已直达受迫稳态：A = ${A.toFixed(1)}°，相位差 φ = ${(phiRad * 180 / Math.PI).toFixed(1)}°！`);
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-pohl-g]').forEach((b) => b.addEventListener('click', () => {
        state.dampGear = parseInt(b.getAttribute('data-pohl-g'), 10);
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      document.querySelectorAll('[data-pohl-tbl]').forEach((b) => b.addEventListener('click', () => {
        state.activeTableGear = parseInt(b.getAttribute('data-pohl-tbl'), 10);
        document.querySelectorAll('[data-pohl-tbl]').forEach((x) => x.classList.toggle('active', parseInt(x.getAttribute('data-pohl-tbl'), 10) === state.activeTableGear));
        renderForcedTable();
        drawResonanceCurves();
      }));

      const rSl = document.getElementById('pohl-ratio-slider');
      if (rSl) rSl.addEventListener('input', () => {
        state.driveRatio = parseFloat(rSl.value);
        syncUI();
      });

      bind('pohl-cap-free', () => {
        state.power = true;
        state.t0Done = true;
        state.betaDone = true;
        document.getElementById('pohl-t0-out').value = TRUE_T0.toFixed(3);
        document.getElementById('pohl-w0-out').value = W0.toFixed(4);
        const rows = [1, 2, 3].map((g) => {
          const b = BETAS[g];
          const Td = (2 * Math.PI) / Math.sqrt(W0 * W0 - b * b);
          const A1 = 120.0;
          const A5 = A1 * Math.exp(-b * 4 * Td);
          const lnR = Math.log(A1 / A5);
          const bCalc = lnR / (4 * Td);
          state.capturedBeta[g] = bCalc;
          return `<tr><td class="readonly-cell">${g} 档</td><td>${A1.toFixed(1)}</td><td>${A5.toFixed(1)}</td><td>${lnR.toFixed(3)}</td><td>${Td.toFixed(3)}</td><td><strong style="color:var(--accent-cyan);">${bCalc.toFixed(3)}</strong></td></tr>`;
        });
        document.getElementById('pohl-t2-body').innerHTML = rows.join('');
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 0 档固有周期 T₀ 及 1/2/3 档对数减缩法 β 测量！');
        notifyChange();
      });

      bind('pohl-cap-forced', () => {
        state.power = true; state.motorOn = true; state.strobeOn = true;
        state.forcedDone = true;
        [1, 2, 3].forEach((g) => {
          state.capturedForced[g] = SWEEP_RATIOS.map((r) => ({
            ratio: r,
            T: TRUE_T0 / r,
            A: steadyAmplitudeDeg(r, g),
            phi: steadyPhaseDeg(r, g)
          }));
        });
        renderForcedTable();
        drawResonanceCurves();
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已扫频采集阻尼 1/2/3 档全部幅频与相频数据，并绘出共振特性曲线！');
        notifyChange();
      });

      bind('pohl-check-btn', () => {
        const t0In = parseFloat(document.getElementById('pohl-t0-out')?.value);
        const hasBeta = state.capturedBeta[1] > 0 && state.capturedBeta[3] > state.capturedBeta[2];
        const hasForced = (state.capturedForced[1] || []).length >= 7 && (state.capturedForced[3] || []).length >= 7;
        const ok = !isNaN(t0In) && Math.abs(t0In - TRUE_T0) < 0.05 && hasBeta && hasForced;
        state.reportPassed = ok;
        const fb = document.getElementById('pohl-feedback');
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 波尔共振实验全部核对通过！T₀ = ${t0In.toFixed(3)} s (ω₀ = ${W0.toFixed(3)} rad/s)，β₁ = ${state.capturedBeta[1].toFixed(3)} &lt; β₂ = ${state.capturedBeta[2].toFixed(3)} &lt; β₃ = ${state.capturedBeta[3].toFixed(3)} s⁻¹；ω/ω₀ = 1.00 时三档相频曲线精准交于 φ = −90.0°！</div>`
            : `<div class="fb-item warn">请先完成「测 T₀ 与 β₁/β₂/β₃」及「扫频采 3 档幅频/相频」后再核对！</div>`;
        }
        notifyChange();
      });

      bind('pohl-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        const pts = state.capturedForced[state.activeTableGear] || [];
        openExport([
          `# 苏州大学普通物理实验记录 · 受迫振动的研究（BG-2 波尔共振仪）`,
          `- 固有周期 T₀ = ${g('pohl-t0-out')} s，固有角频率 ω₀ = ${g('pohl-w0-out')} rad/s`,
          `- 三档阻尼系数：β₁ = ${state.capturedBeta[1].toFixed(3)} s⁻¹，β₂ = ${state.capturedBeta[2].toFixed(3)} s⁻¹，β₃ = ${state.capturedBeta[3].toFixed(3)} s⁻¹`,
          ``,
          `## 阻尼 ${state.activeTableGear} 档幅频与相频特性`,
          `| n | A / ° | φ / ° | T / s | ω/ω₀ = T₀/T |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...pts.map((p, i) => `| ${i + 1} | ${p.A.toFixed(1)} | ${p.phi.toFixed(1)} | ${p.T.toFixed(3)} | ${p.ratio.toFixed(2)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pb = document.getElementById('pohl-pwr-btn');
      if (pb) { pb.textContent = state.power ? '电源：开' : '电源：关'; pb.classList.toggle('btn-primary', state.power); }
      const mb = document.getElementById('pohl-motor-btn');
      if (mb) { mb.textContent = state.motorOn ? '强迫力电机：运行' : '强迫力电机：关'; mb.classList.toggle('btn-primary', state.motorOn); }
      const sb = document.getElementById('pohl-strobe-btn');
      if (sb) { sb.textContent = state.strobeOn ? '频闪灯：开' : '频闪灯：关'; sb.classList.toggle('btn-primary', state.strobeOn); }
      document.querySelectorAll('[data-pohl-g]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-pohl-g'), 10) === state.dampGear));
      const rv = document.getElementById('pohl-ratio-val');
      if (rv) rv.textContent = `${state.driveRatio.toFixed(2)} (T=${getDriveT().toFixed(3)}s)`;
      const rs = document.getElementById('pohl-ratio-slider');
      if (rs) rs.value = String(state.driveRatio);
      updatePohlLeds();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《受迫振动的研究—波尔共振仪》操作进度';
      const steps = [
        {
          id: 'pohl-1', title: '关闭电机、置阻尼「0」档，测摆轮固有周期 T₀', slideRef: 'P14, P17',
          desc: '打开 BG-2 电源，确认电机关闭、阻尼旋至「0」档，拨动摆轮观察等幅自由振动并读出固有周期 T₀ = 1.600 s。',
          targets: ['#pohl-pwr-btn', '[data-pohl-g="0"]', '#pohl-kick-btn'],
          checks: () => [{ text: '已完成 0 档固有周期 T₀ 测量', met: state.t0Done }]
        },
        {
          id: 'pohl-2', title: '切换阻尼 1/2/3 档，撤去强迫力测阻尼系数 β', slideRef: 'P13, P17',
          desc: '选定阻尼 1/2/3 档并拨动摆轮，观察铜轮在电磁涡流阻尼下的指数衰减，按 β = (1/4T) ln(A_i/A_{i+4}) 计算阻尼系数。',
          targets: ['[data-pohl-g="2"]', '#pohl-kick-btn'],
          checks: () => [{ text: '已观测阻尼衰减并测得 β', met: state.betaDone }]
        },
        {
          id: 'pohl-3', title: '启动强迫力电机与频闪灯，扫频观测共振与 −90° 相位差', slideRef: 'P13, P16',
          desc: '开启电机和频闪灯，调节 ω/ω₀ 滑块靠近 1.00（点「快进至受迫稳态」），观察共振峰极大值与红线频闪相位角 φ = −90°！',
          targets: ['#pohl-motor-btn', '#pohl-strobe-btn', '#pohl-ratio-slider'],
          checks: () => [{ text: '已开启强迫力电机与频闪测相并观测共振', met: state.forcedDone }]
        },
        {
          id: 'pohl-4', title: '采集 3 档阻尼幅频/相频曲线并核对结果', slideRef: 'P10, P17',
          desc: '切至右侧实验报告，依次采集 T₀/β 及 3 档共振曲线，对比 β₁<β₂<β₃ 峰值与相位拐点并点击核对！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: 'T₀、β 及共振曲线核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '受迫振动的研究-波尔共振仪', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `波尔共振仪演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#pohl-main-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#pohl-pwr-btn', runId, null, 500);
          await demo._clickEl('[data-pohl-g="0"]', runId, null, 500);
          await demo._clickEl('#pohl-kick-btn', runId, null, 1200);
        } else if (idx === 1) {
          state.power = true; state.motorOn = false; syncUI();
          demo._setNarration('切换至电磁阻尼 2 档并拨动铜轮，底部电磁铁涡流制动力矩使摆幅迅速指数衰减！', 0.65);
          await demo._clickEl('[data-pohl-g="2"]', runId, null, 500);
          await demo._clickEl('#pohl-kick-btn', runId, null, 1500);
        } else if (idx === 2) {
          state.power = true; state.dampGear = 1; state.driveRatio = 1.00; syncUI();
          demo._setNarration('开启强迫力电机与频闪灯，当 ω/ω₀ = 1.00 时铜轮剧烈共振（振幅 152.8°），红色频闪相位严格滞后 −90.0°！', 0.7);
          if (!state.motorOn) await demo._clickEl('#pohl-motor-btn', runId, null, 500);
          if (!state.strobeOn) await demo._clickEl('#pohl-strobe-btn', runId, null, 500);
          await demo._clickEl('#pohl-settle-btn', runId, null, 1500);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#pohl-cap-free', runId, null, 700);
          await demo._clickEl('#pohl-cap-forced', runId, null, 750);
          await demo._clickEl('#pohl-check-btn', runId, null, 750);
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
      tick(dt) { stepPhysics(dt); renderApparatusCanvas(); },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.motorOn = false; state.strobeOn = false;
        state.dampGear = 1; state.driveRatio = 1.00; state.thetaDeg = 0; state.velDeg = 0;
        state.drivePhase = 0; state.strobeFlash = 0; state.strobeHoldDeg = 0;
        state.t0Done = false; state.betaDone = false; state.forcedDone = false;
        state.activeTableGear = 1; state.capturedForced = { 1: [], 2: [], 3: [] };
        state.capturedBeta = { 1: 0, 2: 0, 3: 0 }; state.reportPassed = false;
        syncUI(); renderApparatusCanvas(); renderForcedTable(); drawResonanceCurves();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'BG-2 电源：开' : 'BG-2 电源：关' },
          p2: { cls: state.motorOn ? 'ok' : 'warn', text: state.motorOn ? `强迫力 ω/ω₀=${state.driveRatio.toFixed(2)}` : '强迫力电机：关' },
          p3: { cls: 'ok', text: `电磁阻尼：${state.dampGear} 档 (β=${getBeta().toFixed(3)})` }
        };
      },
      getCaution() {
        if (state.power && state.motorOn && state.dampGear === 0 && Math.abs(state.driveRatio - 1.0) < 0.08) {
          return { text: '⚠ 共振保护警示：0 档无阻尼状态下强迫频率接近固有频率 ω₀，摆幅将持续剧增撞击限位！受迫共振测量请切至阻尼 1/2/3 档！' };
        }
        return null;
      }
    };
  });
})(window);
