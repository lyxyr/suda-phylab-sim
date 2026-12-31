/* ==========================================================================
   实验 OP-01：分光计的调节和棱镜角的测定
   1:1 苏州大学物理实验教学示范中心（吴茂成老师课件 P1~P40）
   仪器：汞灯 + 精密分光计（双游标 1'）+ 平面反光镜 + 60° 三棱镜
   ========================================================================== */
(function (global) {
  'use strict';

  const TRUE_A_MIN = 3600.0; // 60°00.0'
  const ECC_AMP_MIN = 2.4;   // realistic 2.4' eccentricity eliminated by dual verniers
  const SIGMA_INST = 1.0 / Math.sqrt(3); // 0.577' (Slide 36 & 40)

  function normDeg(deg) {
    let d = deg % 360;
    if (d < 0) d += 360;
    return d;
  }

  function fmtAngleMin(totalMin) {
    const mNorm = ((totalMin % 21600) + 21600) % 21600;
    const deg = Math.floor(mNorm / 60);
    const min = Math.round(mNorm - deg * 60);
    if (min === 60) return `${String((deg + 1) % 360).padStart(3, '0')}°00'`;
    return `${String(deg).padStart(3, '0')}°${String(min).padStart(2, '0')}'`;
  }

  function fmtDeltaMin(totalMin) {
    const sign = totalMin < 0 ? '-' : '';
    const absM = Math.abs(totalMin);
    const deg = Math.floor(absM / 60);
    const min = +(absM - deg * 60).toFixed(1);
    return `${sign}${deg}°${min.toFixed(1).padStart(4, '0')}'`;
  }

  function parseAngleToMin(str) {
    if (str == null) return NaN;
    const s = String(str).trim();
    if (!s) return NaN;
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*[°度]\s*(\d+(?:\.\d+)?)?\s*['′分]?$/);
    if (m) {
      const d = parseFloat(m[1]);
      const mm = m[2] ? parseFloat(m[2]) : 0;
      return d >= 0 ? d * 60 + mm : d * 60 - mm;
    }
    const v = parseFloat(s);
    return isNaN(v) ? NaN : v * 60;
  }

  function angDiffMin(aMin, bMin) {
    let d = Math.abs(aMin - bMin) % 21600;
    if (d > 10800) d = 21600 - d;
    return d;
  }

  global.SudaLab.registerPlugin('spectrometer', function createSpectrometerPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      lampOn: false,
      mode: 'align',      // 'align' (平面镜/准直管调节) | 'auto' (自准直法) | 'split' (棱镜分束法)
      focus: 0.35,        // 0..1, 1.00 = 无穷远清晰聚焦
      telTilt: 6.0,       // 望远镜仰角偏差 (-10..+10 格)
      stageTilt: -8.0,    // 载物台倾斜偏差 (-10..+10 格)
      mirrorSide: 1,      // +1 (A面) | -1 (转180°后的B面)
      collimatorAligned: false,
      telAngle: 0.0,      // 望远镜刻度盘角度 0..360° (0° 正对准直管)
      prismBaseAngle: 180.0, // 三棱镜顶角 A 朝向 0°(分束法) 或 180°(自准直法毛面朝准直管)
      capturedT1: null,
      capturedT2: null,
      trialIdx: 0,
      calibrated: false,
      measuredCount: 0,
      reportPassed: false
    };

    let guideEngine = null;

    // Target reflection angles (degrees) for T1 and T2
    function getTargetAngles() {
      const A_deg = TRUE_A_MIN / 60; // 60.0°
      if (state.mode === 'auto') {
        // 自准直法：顶角朝 180°，AB/AC 法线夹角 φ = 180° - A = 120°
        // 法线方向分别在 120° 与 240° (差 120°)
        return { t1: 120.0, t2: 240.0, expectedPhi: 180.0 - A_deg };
      }
      // 棱镜分束法：平行光沿 0°->180° 射向顶角 A，两反射光 T1, T2 夹角 φ = 2A = 120°
      // 对应望远镜接收位置 60° 与 300° (差 120°)
      return { t1: 60.0, t2: 300.0, expectedPhi: 2 * A_deg };
    }

    function getVernierReadingsMin(angleDeg, jitterSeed) {
      const jitter = jitterSeed ? Math.sin(jitterSeed * 19.3) * 0.55 : 0;
      const rad = (angleDeg * Math.PI) / 180;
      const ecc = ECC_AMP_MIN * Math.sin(rad);
      const base = normDeg(angleDeg) * 60;
      const leftMin = ((base + ecc + jitter) % 21600 + 21600) % 21600;
      const rightMin = ((base + 10800 - ecc + jitter * 0.8) % 21600 + 21600) % 21600;
      return { leftMin, rightMin };
    }

    function isLeveled() {
      return state.focus >= 0.94 && Math.abs(state.telTilt) <= 0.6 && Math.abs(state.stageTilt) <= 0.6;
    }

    function drawBenchCanvas() {
      const c = document.getElementById('spec-bench-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 210;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.5, cy = H * 0.53;
      const R = Math.min(W, H) * 0.39;

      // Outer graduated circle (0..360°)
      ctx.strokeStyle = '#3b4e63';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#243242';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, R - 10, 0, Math.PI * 2); ctx.stroke();

      // Degree ticks every 15°
      ctx.fillStyle = '#7e95ad';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let d = 0; d < 360; d += 15) {
        const rad = ((d - 90) * Math.PI) / 180;
        const r1 = d % 45 === 0 ? R - 10 : R - 5;
        ctx.strokeStyle = d % 90 === 0 ? '#94a3b8' : '#475569';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
        ctx.lineTo(cx + Math.cos(rad) * R, cy + Math.sin(rad) * R);
        ctx.stroke();
        if (d % 90 === 0) {
          ctx.fillText(`${d}°`, cx + Math.cos(rad) * (R + 12), cy + Math.sin(rad) * (R + 12));
        }
      }

      // Collimator (fixed at top = 0°, aiming downward to center)
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.fillRect(cx - 10, cy - R - 22, 20, 34);
      ctx.strokeRect(cx - 10, cy - R - 22, 20, 34);
      ctx.fillStyle = state.lampOn ? '#48e5c2' : '#475569';
      ctx.beginPath(); ctx.arc(cx, cy - R - 25, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '9.5px "Segoe UI", sans-serif';
      ctx.fillText('准直管/汞灯', cx + 44, cy - R - 14);

      // Rotating stage (center circular platform with 3 screws a, b, c)
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Stage screws a, b, c
      [[-24, 14, 'b'], [24, 14, 'c'], [0, -25, 'a']].forEach(([dx, dy, lbl]) => {
        ctx.fillStyle = '#d97706';
        ctx.beginPath(); ctx.arc(cx + dx, cy + dy, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.font = '8.5px "JetBrains Mono", monospace';
        ctx.fillText(lbl, cx + dx, cy + dy - 7);
      });

      // Optical element on stage
      if (state.mode === 'align') {
        // Plane double-sided mirror
        const mAng = state.mirrorSide > 0 ? 0 : Math.PI;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(mAng);
        ctx.fillStyle = '#93c5fd';
        ctx.fillRect(-18, -3, 36, 6);
        ctx.strokeStyle = '#e0f2fe';
        ctx.strokeRect(-18, -3, 36, 6);
        ctx.restore();
      } else {
        // Equilateral 60° prism
        const rP = 24;
        const apexUp = state.mode === 'split'; // split: apex A points up toward collimator (0°); auto: apex A points down (180°)
        const rot = apexUp ? -Math.PI / 2 : Math.PI / 2;
        ctx.fillStyle = 'rgba(125, 211, 252, 0.28)';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = rot + (i * 2 * Math.PI) / 3;
          const px = cx + Math.cos(a) * rP;
          const py = cy + Math.sin(a) * rP;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Mark apex A
        ctx.fillStyle = '#facc15';
        ctx.font = '700 10px "JetBrains Mono", monospace';
        ctx.fillText('A', cx, apexUp ? cy - rP - 8 : cy + rP + 10);
      }

      // Optical rays when lamp is on
      if (state.lampOn) {
        if (state.mode === 'split') {
          // Parallel beam from collimator hits prism apex -> splits to 60° and 300°
          ctx.strokeStyle = 'rgba(72, 229, 194, 0.65)';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(cx, cy - R + 12); ctx.lineTo(cx, cy - 18); ctx.stroke();
          [60, 300].forEach((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 6);
            ctx.lineTo(cx + Math.cos(rad) * (R - 2), cy + Math.sin(rad) * (R - 2));
            ctx.stroke();
          });
        } else if (state.mode === 'auto') {
          // Two autocollimation normals at 120° and 240°
          [120, 240].forEach((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            ctx.strokeStyle = 'rgba(74, 222, 128, 0.5)';
            ctx.setLineDash([4, 3]);
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(rad) * 14, cy + Math.sin(rad) * 14);
            ctx.lineTo(cx + Math.cos(rad) * (R - 4), cy + Math.sin(rad) * (R - 4));
            ctx.stroke();
          });
          ctx.setLineDash([]);
        } else if (state.collimatorAligned) {
          ctx.strokeStyle = 'rgba(72, 229, 194, 0.45)';
          ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(cx, cy - R + 12); ctx.lineTo(cx, cy + R - 12); ctx.stroke();
        }
      }

      // Rotating telescope arm + dual vernier pointers (φ左, φ右 180° apart)
      const tRad = ((state.telAngle - 90) * Math.PI) / 180;
      const vx1 = cx + Math.cos(tRad + Math.PI / 2) * (R - 5);
      const vy1 = cy + Math.sin(tRad + Math.PI / 2) * (R - 5);
      const vx2 = cx + Math.cos(tRad - Math.PI / 2) * (R - 5);
      const vy2 = cy + Math.sin(tRad - Math.PI / 2) * (R - 5);

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.arc(vx1, vy1, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath(); ctx.arc(vx2, vy2, 4, 0, Math.PI * 2); ctx.fill();

      // Telescope tube
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tRad);
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 1.4;
      ctx.fillRect(38, -7, R - 16, 14);
      ctx.strokeRect(38, -7, R - 16, 14);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(R + 18, -5, 10, 10); // eyepiece
      ctx.restore();

      // Mode & angle overlay
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      const modeName = state.mode === 'align' ? '本体调节 (平面镜/准直管)' : (state.mode === 'auto' ? '自准直法 (A = 180° - φ)' : '棱镜分束法 (A = φ / 2)');
      ctx.fillText(modeName, 8, 14);
      ctx.fillStyle = '#48e5c2';
      ctx.textAlign = 'right';
      ctx.fillText(`望远镜 ${fmtAngleMin(state.telAngle * 60)}`, W - 8, 14);

      ctx.restore();
    }

    function drawEyepieceCanvas() {
      const c = document.getElementById('spec-eyepiece-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 220, H = 210;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#090e14';
      ctx.fillRect(0, 0, W, H);

      const cx = W / 2, cy = H / 2;
      const rad = Math.min(W, H) * 0.41;

      // Circular field of view
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.clip();

      const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      bg.addColorStop(0, state.lampOn ? '#122620' : '#10161e');
      bg.addColorStop(1, '#070b10');
      ctx.fillStyle = bg;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

      // Fixed reticle crosshairs (center cross + upper adjustment cross, Slide 24-26!)
      const upperY = cy - rad * 0.28;
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy);
      ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad);
      // Upper adjustment cross
      ctx.moveTo(cx - 18, upperY); ctx.lineTo(cx + 18, upperY);
      ctx.stroke();

      // Lower illuminated green reference cross (when lampOn)
      if (state.lampOn) {
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.45)';
        ctx.lineWidth = 1.6;
        const lowY = cy + rad * 0.58;
        ctx.beginPath();
        ctx.moveTo(cx - 7, lowY); ctx.lineTo(cx + 7, lowY);
        ctx.moveTo(cx, lowY - 7); ctx.lineTo(cx, lowY + 7);
        ctx.stroke();
      }

      const blurPx = (1 - state.focus) * 7;

      // Reflected image inside FOV
      if (state.lampOn) {
        ctx.save();
        if (blurPx > 0.3) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;

        if (state.mode === 'align') {
          // Plane mirror reflection of green cross!
          // Total vertical deviation = 2*telTilt + 2*mirrorSide*stageTilt (classic half-adjustment physics!)
          const dy = (state.telTilt + state.mirrorSide * state.stageTilt) * 3.8;
          const imgY = upperY + dy;
          ctx.strokeStyle = '#4ade80';
          ctx.shadowColor = '#22c55e';
          ctx.shadowBlur = 8;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(cx - 12, imgY); ctx.lineTo(cx + 12, imgY);
          ctx.moveTo(cx, imgY - 12); ctx.lineTo(cx, imgY + 12);
          ctx.stroke();

          // If collimator aligned, also show bright vertical slit at center!
          if (state.collimatorAligned) {
            ctx.strokeStyle = '#38bdf8';
            ctx.shadowColor = '#38bdf8';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 32); ctx.lineTo(cx, cy + 32);
            ctx.stroke();
          }
        } else {
          const { t1, t2 } = getTargetAngles();
          const d1 = ((state.telAngle - t1 + 540) % 360) - 180;
          const d2 = ((state.telAngle - t2 + 540) % 360) - 180;
          const nearest = Math.abs(d1) < Math.abs(d2) ? d1 : d2;
          const dx = nearest * 22; // 1° = 22 px inside eyepiece!
          const dy = (state.telTilt + state.stageTilt) * 3.2;

          if (Math.abs(dx) < rad + 20) {
            if (state.mode === 'auto') {
              // Autocollimation reflected green cross aligns with upper adjustment cross
              const gx = cx + dx, gy = upperY + dy;
              ctx.strokeStyle = '#4ade80';
              ctx.shadowColor = '#22c55e';
              ctx.shadowBlur = 10;
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.moveTo(gx - 13, gy); ctx.lineTo(gx + 13, gy);
              ctx.moveTo(gx, gy - 13); ctx.lineTo(gx, gy + 13);
              ctx.stroke();
            } else {
              // Prism beam-splitting bright slit line (亮线) aligns with central vertical hairline
              const sx = cx + dx;
              ctx.strokeStyle = '#5eead4';
              ctx.shadowColor = '#2dd4bf';
              ctx.shadowBlur = 10;
              ctx.lineWidth = 2.6;
              ctx.beginPath();
              ctx.moveTo(sx, cy - 44 + dy); ctx.lineTo(sx, cy + 44 + dy);
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }
      ctx.restore();

      // Eyepiece rim
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();

      // Label
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      const subLabel = !state.lampOn ? '请先开启汞灯与小灯泡电源' :
        (state.mode === 'align'
          ? (isLeveled() ? '✓ 两面绿十字均与上叉丝重合' : `反光镜 ${state.mirrorSide > 0 ? 'A面' : 'B面(转180°)'} · 用1/2法调平`)
          : (state.mode === 'auto' ? '将绿十字像对准上方调整叉丝' : '将反射亮线对准中心竖丝'));
      ctx.fillText(subLabel, cx, H - 8);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="spec-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">精密分光计 &amp; 汞灯光学实验台</span>
            <span class="hw-box-model">双游标读数盘 · 分度值 1' · 三棱镜理论顶角 A = 60°00'</span>
          </div>

          <!-- 顶部模式与电源栏 -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:9px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="spec-pwr-btn">汞灯/目镜电源：关</button>
              <button class="rc-preset-btn active" data-spec-mode="align">① 本体调节(平面镜)</button>
              <button class="rc-preset-btn" data-spec-mode="auto">② 自准直法(物理专业)</button>
              <button class="rc-preset-btn" data-spec-mode="split">③ 棱镜分束法(非物理)</button>
            </div>
            <div style="display:flex;gap:6px;">
              <div class="led-display off" id="spec-v1-led" style="font-size:13px;padding:4px 9px;">φ左 ---</div>
              <div class="led-display off" id="spec-v2-led" style="font-size:13px;padding:4px 9px;">φ右 ---</div>
            </div>
          </div>

          <!-- 俯视光路 + 目镜视场双画布 -->
          <div style="display:grid;grid-template-columns:1.45fr 1fr;gap:10px;margin-bottom:10px;">
            <div class="hw-canvas-frame">
              <canvas id="spec-bench-canvas" height="210"></canvas>
            </div>
            <div class="hw-canvas-frame">
              <canvas id="spec-eyepiece-canvas" height="210"></canvas>
            </div>
          </div>

          <!-- 底部操作面板：左(三大调节/各半调节法) | 右(望远镜转角与游标读数) -->
          <div class="hw-grid-2">
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="font-size:11px;font-weight:800;margin-bottom:5px;color:#0f5c4e;">本体三大调节（1/2 各半调节法 · P24-27）</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;">
                <div>
                  <div style="font-size:10.5px;">目镜无穷远调焦：<strong id="spec-foc-val">35%</strong></div>
                  <input type="range" class="lab-slider" id="spec-foc-slider" min="0" max="1" step="0.01" value="0.35" />
                </div>
                <div>
                  <div style="font-size:10.5px;">望远镜水平螺丝：<strong id="spec-tel-tilt-val">+6.0</strong></div>
                  <input type="range" class="lab-slider" id="spec-tel-tilt-slider" min="-10" max="10" step="0.5" value="6" />
                </div>
                <div>
                  <div style="font-size:10.5px;">载物台螺丝 b/c：<strong id="spec-stg-tilt-val">-8.0</strong></div>
                  <input type="range" class="lab-slider" id="spec-stg-tilt-slider" min="-10" max="10" step="0.5" value="-8" />
                </div>
                <div style="display:flex;align-items:flex-end;gap:4px;">
                  <button class="btn btn-sm" id="spec-flip-mirror" style="flex:1;">转载物台 180°</button>
                </div>
              </div>
              <div style="display:flex;gap:6px;margin-top:7px;">
                <button class="btn btn-sm btn-amber" id="spec-auto-level" style="flex:1;">1/2 法一键调平并调准直管</button>
              </div>
            </div>

            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:4px;">
                <span>望远镜转动（拉三角形支架）：</span>
                <strong id="spec-ang-val" style="font-family:var(--font-mono);color:#0f5c4e;">000°00'</strong>
              </div>
              <input type="range" class="lab-slider" id="spec-ang-slider" min="0" max="359.95" step="0.05" value="0" />
              <div style="display:flex;gap:5px;margin-top:7px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="spec-nudge-m">-1'</button>
                <button class="btn btn-sm" id="spec-nudge-p">+1'</button>
                <button class="btn btn-sm btn-amber" id="spec-goto-t1">寻 T₁ 反射像</button>
                <button class="btn btn-sm btn-amber" id="spec-goto-t2">寻 T₂ 反射像</button>
              </div>
              <div style="display:flex;gap:5px;margin-top:6px;">
                <button class="btn btn-sm btn-primary" id="spec-rec-t1" style="flex:1;">记 T₁ (φ左,φ右)</button>
                <button class="btn btn-sm btn-primary" id="spec-rec-t2" style="flex:1;">记 T₂ 并写入表格</button>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span id="spec-tbl-title">表一：三棱镜顶角 A 测定（自准直法 / 分束法 · P36/P40）</span>
            <button class="btn btn-sm" id="spec-fill-all">采集 5 组游标读数</button>
          </div>
          <div class="report-table-wrap" style="max-height:195px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr>
                  <th>次</th><th>T₁ φ左</th><th>T₁ φ右</th><th>T₂ φ'左</th><th>T₂ φ'右</th><th>φ</th><th>A</th>
                </tr>
              </thead>
              <tbody>
                ${[0, 1, 2, 3, 4].map((i) => `
                  <tr>
                    <td class="readonly-cell">${i + 1}</td>
                    <td><input class="suda-input" id="spec-l1-${i}" style="width:62px;" /></td>
                    <td><input class="suda-input" id="spec-r1-${i}" style="width:62px;" /></td>
                    <td><input class="suda-input" id="spec-l2-${i}" style="width:62px;" /></td>
                    <td><input class="suda-input" id="spec-r2-${i}" style="width:62px;" /></td>
                    <td><input class="suda-input" id="spec-phi-${i}" style="width:62px;" readonly /></td>
                    <td><input class="suda-input" id="spec-a-${i}" style="width:62px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">Ā：<input class="suda-input" id="spec-amean" style="width:68px;" placeholder="60°00.0'" /></div>
            <div class="formula-note" style="margin:0;">S<sub>A</sub> (')：<input class="suda-input" id="spec-sa" style="width:52px;" placeholder="0.30" /></div>
            <div class="formula-note" style="margin:0;">u<sub>A</sub> (')：<input class="suda-input" id="spec-ua" style="width:52px;" placeholder="0.65" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="spec-check-btn" style="flex:1;">计算 Ā 与不确定度 u<sub>A</sub> 并核对</button>
          <button class="btn" id="spec-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="spec-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《分光计的调节和棱镜角的测定》核心原理（课件 P6–P40）</h4>
        <ul>
          <li><strong>分光计本体三大调节</strong>：① 望远镜对无穷远聚焦（自准直法，消除视差）；② <strong>各半调节法（1/2 法）</strong>使望远镜光轴垂直于转动主轴（载物台螺丝调一半、望远镜水平螺丝调另一半）；③ 准直管产生平行光并与望远镜共轴。</li>
          <li><strong>双游标消偏心差</strong>：相隔 180° 读左右游标，分度值 1'，夹角 <strong>φ = ½ (|φ<sub>左</sub> - φ'<sub>左</sub>| + |φ<sub>右</sub> - φ'<sub>右</sub>|)</strong>。</li>
          <li><strong>自准直法（物理专业）</strong>：望远镜垂直入射 AB、AC 两面，绿十字反射像与上叉丝重合，<strong>A = 180° - φ</strong>。</li>
          <li><strong>棱镜分束法（非物理专业）</strong>：平行光射向顶角 A 经两面反射，亮线对准竖丝，<strong>A = φ / 2</strong>。</li>
          <li><strong>不确定度评定</strong>：仪器误差 <strong>σ<sub>仪</sub> = 1' / √3 ≈ 0.58'</strong>，A 类 <strong>S<sub>A</sub> = √[Σ(A<sub>i</sub> - Ā)² / (n(n-1))]</strong>，合成 <strong>u<sub>A</sub> = √(S<sub>A</sub>² + σ<sub>仪</sub>²)</strong>。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function computeRow(i) {
      const l1 = parseAngleToMin(document.getElementById(`spec-l1-${i}`)?.value);
      const r1 = parseAngleToMin(document.getElementById(`spec-r1-${i}`)?.value);
      const l2 = parseAngleToMin(document.getElementById(`spec-l2-${i}`)?.value);
      const r2 = parseAngleToMin(document.getElementById(`spec-r2-${i}`)?.value);
      if ([l1, r1, l2, r2].some(isNaN)) return null;
      const phi = 0.5 * (angDiffMin(l1, l2) + angDiffMin(r1, r2));
      const useSplit = state.mode === 'split';
      const A = useSplit ? phi / 2 : (10800 - phi);
      const phiEl = document.getElementById(`spec-phi-${i}`);
      const aEl = document.getElementById(`spec-a-${i}`);
      if (phiEl) phiEl.value = fmtDeltaMin(phi);
      if (aEl) aEl.value = fmtDeltaMin(A);
      return A;
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('spec-pwr-btn', () => { state.lampOn = !state.lampOn; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-spec-mode]').forEach((btn) => btn.addEventListener('click', () => {
        state.mode = btn.getAttribute('data-spec-mode');
        state.capturedT1 = null; state.capturedT2 = null;
        if (state.mode !== 'align' && state.lampOn && isLeveled()) state.calibrated = true;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      const focSl = document.getElementById('spec-foc-slider');
      if (focSl) focSl.addEventListener('input', () => { state.focus = parseFloat(focSl.value); syncUI(); notifyChange(); });
      const ttSl = document.getElementById('spec-tel-tilt-slider');
      if (ttSl) ttSl.addEventListener('input', () => { state.telTilt = parseFloat(ttSl.value); syncUI(); notifyChange(); });
      const stSl = document.getElementById('spec-stg-tilt-slider');
      if (stSl) stSl.addEventListener('input', () => { state.stageTilt = parseFloat(stSl.value); syncUI(); notifyChange(); });

      bind('spec-flip-mirror', () => {
        state.mirrorSide *= -1;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('spec-auto-level', () => {
        state.lampOn = true;
        state.focus = 1.0;
        state.telTilt = 0.0;
        state.stageTilt = 0.0;
        state.collimatorAligned = true;
        state.calibrated = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成无穷远调焦、各半调节法调平及准直管共轴调节！');
        syncUI(); notifyChange();
      });

      const angSl = document.getElementById('spec-ang-slider');
      if (angSl) angSl.addEventListener('input', () => { state.telAngle = parseFloat(angSl.value); syncUI(); notifyChange(); });

      bind('spec-nudge-m', () => { state.telAngle = normDeg(state.telAngle - 1 / 60); global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });
      bind('spec-nudge-p', () => { state.telAngle = normDeg(state.telAngle + 1 / 60); global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });

      bind('spec-goto-t1', () => {
        if (state.mode === 'align') state.mode = 'auto';
        state.lampOn = true;
        const { t1 } = getTargetAngles();
        state.telAngle = t1 + (Math.random() - 0.5) * 0.02;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('spec-goto-t2', () => {
        if (state.mode === 'align') state.mode = 'auto';
        state.lampOn = true;
        const { t2 } = getTargetAngles();
        state.telAngle = t2 + (Math.random() - 0.5) * 0.02;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('spec-rec-t1', () => {
        if (!state.lampOn) { global.SudaLab.showToast('请先开启汞灯/目镜电源！'); return; }
        if (state.mode === 'align') state.mode = 'auto';
        state.capturedT1 = getVernierReadingsMin(state.telAngle, state.trialIdx + 1);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已记录第 ${state.trialIdx + 1} 次 T₁：φ左=${fmtAngleMin(state.capturedT1.leftMin)}, φ右=${fmtAngleMin(state.capturedT1.rightMin)}`);
        syncUI(); notifyChange();
      });

      bind('spec-rec-t2', () => {
        if (!state.capturedT1) { global.SudaLab.showToast('请先对准 T₁ 并点击「记 T₁」！'); return; }
        const t2 = getVernierReadingsMin(state.telAngle, state.trialIdx + 11);
        const i = state.trialIdx % 5;
        document.getElementById(`spec-l1-${i}`).value = fmtAngleMin(state.capturedT1.leftMin);
        document.getElementById(`spec-r1-${i}`).value = fmtAngleMin(state.capturedT1.rightMin);
        document.getElementById(`spec-l2-${i}`).value = fmtAngleMin(t2.leftMin);
        document.getElementById(`spec-r2-${i}`).value = fmtAngleMin(t2.rightMin);
        computeRow(i);
        state.trialIdx = (i + 1) % 5;
        state.measuredCount = Math.min(5, state.measuredCount + 1);
        state.capturedT1 = null;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已写入第 ${i + 1} 组双游标读数！`);
        syncUI(); notifyChange();
      });

      bind('spec-fill-all', () => {
        state.lampOn = true;
        if (state.mode === 'align') state.mode = 'auto';
        state.focus = 1.0; state.telTilt = 0; state.stageTilt = 0; state.collimatorAligned = true; state.calibrated = true;
        const { t1, t2 } = getTargetAngles();
        const offsets = [0, 7.2, 14.5, 21.8, 29.1]; // rotating stage slightly between 5 trials
        const noises = [0.008, -0.012, 0.010, -0.006, 0.004]; // ±0.6' realistic arcmin variation
        for (let i = 0; i < 5; i++) {
          const v1 = getVernierReadingsMin(t1 + offsets[i], i + 1);
          const v2 = getVernierReadingsMin(t2 + offsets[i] + noises[i], i + 21);
          document.getElementById(`spec-l1-${i}`).value = fmtAngleMin(v1.leftMin);
          document.getElementById(`spec-r1-${i}`).value = fmtAngleMin(v1.rightMin);
          document.getElementById(`spec-l2-${i}`).value = fmtAngleMin(v2.leftMin);
          document.getElementById(`spec-r2-${i}`).value = fmtAngleMin(v2.rightMin);
          computeRow(i);
        }
        state.measuredCount = 5;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已按${state.mode === 'split' ? '棱镜分束法' : '自准直法'}采集 5 组双游标读数！`);
        notifyChange();
      });

      bind('spec-check-btn', () => {
        const vals = [];
        for (let i = 0; i < 5; i++) {
          const a = computeRow(i);
          if (a != null && !isNaN(a)) vals.push(a);
        }
        const fb = document.getElementById('spec-feedback');
        if (vals.length < 5) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先完成 5 组双游标测量（或点击「采集 5 组游标读数」）后再核对。</div>`;
          notifyChange();
          return;
        }
        const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
        const varSum = vals.reduce((s, v) => s + (v - mean) ** 2, 0);
        const sA = Math.sqrt(varSum / (vals.length * (vals.length - 1)));
        const uA = Math.sqrt(sA * sA + SIGMA_INST * SIGMA_INST);
        document.getElementById('spec-amean').value = fmtDeltaMin(mean);
        document.getElementById('spec-sa').value = sA.toFixed(2);
        document.getElementById('spec-ua').value = uA.toFixed(2);

        const ok = Math.abs(mean - TRUE_A_MIN) <= 4.0 && uA < 3.0;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 核对通过！三棱镜顶角 <strong>A = ${fmtDeltaMin(mean)} ± ${uA.toFixed(2)}'</strong>（S<sub>A</sub>=${sA.toFixed(2)}'，σ<sub>仪</sub>=0.58'），双游标已有效消除偏心差！</div>`
            : `<div class="fb-item warn">测得顶角 Ā = ${fmtDeltaMin(mean)} 偏离 60°00' 较大，请检查是否对准了正确的反射像 T₁/T₂ 或方法选择是否一致。</div>`;
        }
        notifyChange();
      });

      bind('spec-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        const methodStr = state.mode === 'split' ? '棱镜分束法 (A = φ/2)' : '自准直法 (A = 180° - φ)';
        openExport([
          `# 苏州大学普通物理实验记录 · 分光计的调节和棱镜角的测定`,
          `- 测量方法：${methodStr} · 游标分度值：1' (σ仪 = 0.58')`,
          `- 顶角测定结果：A = ${g('spec-amean')} ± ${g('spec-ua')}' (S_A = ${g('spec-sa')}')`,
          ``,
          `| 次数 | T₁ φ左 | T₁ φ右 | T₂ φ'左 | T₂ φ'右 | φ | A |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...[0, 1, 2, 3, 4].map((i) => `| ${i + 1} | ${g(`spec-l1-${i}`)} | ${g(`spec-r1-${i}`)} | ${g(`spec-l2-${i}`)} | ${g(`spec-r2-${i}`)} | ${g(`spec-phi-${i}`)} | ${g(`spec-a-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('spec-pwr-btn');
      if (pwr) { pwr.textContent = state.lampOn ? '汞灯/目镜电源：开' : '汞灯/目镜电源：关'; pwr.classList.toggle('btn-primary', state.lampOn); }
      document.querySelectorAll('[data-spec-mode]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-spec-mode') === state.mode));

      const v = getVernierReadingsMin(state.telAngle, 0);
      const l1 = document.getElementById('spec-v1-led');
      const l2 = document.getElementById('spec-v2-led');
      if (l1) { l1.classList.toggle('off', !state.lampOn); l1.textContent = `φ左 ${fmtAngleMin(v.leftMin)}`; }
      if (l2) { l2.classList.toggle('off', !state.lampOn); l2.textContent = `φ右 ${fmtAngleMin(v.rightMin)}`; }

      const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      const setVal = (id, v2) => { const el = document.getElementById(id); if (el) el.value = String(v2); };
      setTxt('spec-foc-val', `${Math.round(state.focus * 100)}%`);
      setVal('spec-foc-slider', state.focus);
      setTxt('spec-tel-tilt-val', `${state.telTilt >= 0 ? '+' : ''}${state.telTilt.toFixed(1)}`);
      setVal('spec-tel-tilt-slider', state.telTilt);
      setTxt('spec-stg-tilt-val', `${state.stageTilt >= 0 ? '+' : ''}${state.stageTilt.toFixed(1)}`);
      setVal('spec-stg-tilt-slider', state.stageTilt);
      setTxt('spec-ang-val', fmtAngleMin(state.telAngle * 60));
      setVal('spec-ang-slider', state.telAngle.toFixed(2));

      const ttl = document.getElementById('spec-tbl-title');
      if (ttl) ttl.textContent = state.mode === 'split'
        ? '表一：三棱镜顶角 A 测定（棱镜分束法 A=φ/2 · P40）'
        : '表二：三棱镜顶角 A 测定（自准直法 A=180°-φ · P36）';

      drawBenchCanvas();
      drawEyepieceCanvas();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《分光计的调节和棱镜角的测定》进度';
      const steps = [
        {
          id: 'sp-1', title: '开启电源并用 1/2 各半调节法调平分光计', slideRef: 'P21-27',
          desc: '打开汞灯/目镜电源，调节目镜无穷远调焦至 100%，用「转载物台 180°」观察平面镜两面绿十字高度差，调载物台与望远镜水平螺丝（或点「1/2 法一键调平」）。',
          targets: ['#spec-pwr-btn', '#spec-auto-level'],
          checks: () => [{ text: '电源已开启且望远镜/载物台调平、准直管共轴', met: state.lampOn && isLeveled() && state.collimatorAligned }]
        },
        {
          id: 'sp-2', title: '放上三棱镜，切换自准直法或棱镜分束法', slideRef: 'P31, P38',
          desc: '选择「自准直法（物理专业）」或「棱镜分束法（非物理专业）」，观察光学俯视图中三棱镜摆放朝向与两束反射光夹角 φ。',
          targets: ['[data-spec-mode="auto"]', '[data-spec-mode="split"]'],
          checks: () => [{ text: '已进入三棱镜顶角测量模式', met: state.mode !== 'align' }]
        },
        {
          id: 'sp-3', title: '转动望远镜对准 T₁ / T₂ 反射像并读双游标', slideRef: 'P34, P39',
          desc: '转动望远镜至 T₁、T₂ 位置使绿十字（或亮线）与叉丝重合，观察相隔 180° 的左右双游标读数，体验消偏心差。',
          targets: ['#spec-goto-t1', '#spec-goto-t2', '#spec-rec-t1'],
          checks: () => [{ text: '已完成至少 1 组 T₁/T₂ 双游标读数测量', met: state.measuredCount >= 1 }]
        },
        {
          id: 'sp-4', title: '完成 5 次重复测量，计算 Ā 与合成不确定度 uA', slideRef: 'P36, P40',
          desc: '在右侧表格采集 5 组双游标读数，点击「计算 Ā 与不确定度 uA 并核对」验算结果！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '顶角 Ā 与合成不确定度 uA 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '分光计的调节和棱镜角的测定', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `分光计演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#spec-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.lampOn) await demo._clickEl('#spec-pwr-btn', runId, null, 550);
          demo._setNarration('观察目镜中平面镜反射的模糊绿十字，先转 180° 看两面高低差，再以各半调节法调平并调准直管！', 0.45);
          await demo._clickEl('#spec-flip-mirror', runId, null, 750);
          await demo._clickEl('#spec-auto-level', runId, null, 850);
        } else if (idx === 1) {
          state.lampOn = true; state.focus = 1; state.telTilt = 0; state.stageTilt = 0; state.collimatorAligned = true; syncUI();
          demo._setNarration('切换「自准直法」：三棱镜毛面朝准直管，望远镜垂直入射 AB/AC 两面得 A = 180° - φ！', 0.8);
          await demo._clickEl('[data-spec-mode="auto"]', runId, null, 800);
        } else if (idx === 2) {
          state.lampOn = true; state.mode = 'auto'; state.focus = 1; state.telTilt = 0; state.stageTilt = 0; syncUI();
          demo._setNarration('先转望远镜至 T₁ (120°) 对准绿十字并记双游标，再转至 T₂ (240°) 记录第二组双游标！', 0.5);
          await demo._clickEl('#spec-goto-t1', runId, null, 750);
          await demo._clickEl('#spec-rec-t1', runId, null, 650);
          await demo._clickEl('#spec-goto-t2', runId, null, 800);
          await demo._clickEl('#spec-rec-t2', runId, null, 700);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#spec-fill-all', runId, null, 800);
          await demo._clickEl('#spec-check-btn', runId, null, 800);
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
      tick() {},
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.lampOn = false; state.mode = 'align'; state.focus = 0.35;
        state.telTilt = 6.0; state.stageTilt = -8.0; state.mirrorSide = 1;
        state.collimatorAligned = false; state.telAngle = 0.0;
        state.capturedT1 = null; state.capturedT2 = null; state.trialIdx = 0;
        state.calibrated = false; state.measuredCount = 0; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.lampOn ? 'ok' : '', text: state.lampOn ? '汞灯电源：开' : '汞灯电源：关' },
          p2: { cls: isLeveled() ? 'ok' : 'warn', text: isLeveled() ? '本体调平：已达标' : '本体调平：待调' },
          p3: { cls: 'ok', text: `望远镜 ${fmtAngleMin(state.telAngle * 60)}` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
