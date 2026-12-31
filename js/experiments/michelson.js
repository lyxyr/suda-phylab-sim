/* ==========================================================================
   实验 OP-03：迈克尔逊干涉仪的调节和使用
   1:1 苏州大学物理实验教学示范中心（吴茂成老师课件 P1~P29）
   仪器：迈克尔逊干涉仪（导轨+粗/微动手轮 0.0001mm）+ 20W 低压钠灯 (λ=589.3nm)
   ========================================================================== */
(function (global) {
  'use strict';

  const TRUE_LAMBDA_NM = 589.3;        // 低压钠灯平均波长 (589.0 & 589.6 nm)
  const LAMBDA_MM = TRUE_LAMBDA_NM * 1e-6; // 0.0005893 mm
  const DELTA_K = 50;                  // 课件 P29: 每次计数吞吐 Δk = 50 环
  const B_INST_MM = 0.0001 / Math.sqrt(3); // 0.0000577 mm

  global.SudaLab.registerPlugin('michelson', function createMichelsonPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      lampOn: false,
      mirrorPosMm: 52.10000, // 动镜 M1 读数位置 (导轨 52mm 附近, 5 位小数 mm)
      zeroOptPosMm: 52.00000, // 等光程位置 (d = mirrorPosMm - zeroOptPosMm)
      m2TiltX: 5.5,          // 定镜 M2 粗/微调倾斜 X (0 = 严格平行)
      m2TiltY: -4.2,         // 定镜 M2 粗/微调倾斜 Y (0 = 严格平行)
      lastDir: 1,            // 上一次微动方向 (+1 增 / -1 减) 用于检测回程空程误差
      backlashAlert: false,
      fringeCount: 0,        // 当前累计吞吐环数 Δk
      dStartMm: null,        // 起点读数 d1
      aligned: false,
      counted50: false,
      autoStepping: false,   // 动画连续转进 50 环
      autoStepRem: 0,
      trialIdx: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function isParallel() {
      return Math.hypot(state.m2TiltX, state.m2TiltY) < 0.35;
    }

    function getAirGapMm() {
      return state.mirrorPosMm - state.zeroOptPosMm;
    }

    function getCenterDarkPhase() {
      // δ = 2d; dark center when 2d = (k + 0.5)*λ (with half-wave loss or phase offset)
      return (2 * getAirGapMm()) / LAMBDA_MM;
    }

    function moveFineMm(deltaMm) {
      const dir = deltaMm >= 0 ? 1 : -1;
      let effDelta = deltaMm;
      if (state.lastDir !== 0 && dir !== state.lastDir) {
        state.backlashAlert = true;
        // Simulate 0.0004mm deadzone / backlash on direction reversal
        effDelta = deltaMm * 0.55;
      } else {
        state.backlashAlert = false;
      }
      state.lastDir = dir;
      const oldPhase = getCenterDarkPhase();
      state.mirrorPosMm = Math.max(48.0, Math.min(56.0, state.mirrorPosMm + effDelta));
      const newPhase = getCenterDarkPhase();
      if (isParallel()) {
        state.fringeCount += Math.abs(newPhase - oldPhase);
      }
    }

    function drawFringeCanvas() {
      const c = document.getElementById('mich-fringe-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 260, H = 220;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#080b10';
      ctx.fillRect(0, 0, W, H);

      const cx = W / 2, cy = H / 2;
      const rad = Math.min(W, H) * 0.42;

      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.clip();

      if (!state.lampOn) {
        ctx.fillStyle = '#0c1118';
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      } else {
        const tilt = Math.hypot(state.m2TiltX, state.m2TiltY);
        const dMm = getAirGapMm();
        const absD = Math.max(0.015, Math.abs(dMm));

        if (tilt > 2.2) {
          // Stage 1: Observe 3 crosshair images (Slide 24 & 25!)
          // Two fixed crosshairs (left dim, right bright) + one movable crosshair via M2 screws
          ctx.fillStyle = '#3a2b06';
          ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

          const drawCross = (x, y, alpha, col, lbl) => {
            ctx.strokeStyle = col;
            ctx.globalAlpha = alpha;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y);
            ctx.moveTo(x, y - 14); ctx.lineTo(x, y + 14);
            ctx.stroke();
            ctx.fillStyle = col;
            ctx.font = '9px "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(lbl, x, y + 23);
            ctx.globalAlpha = 1;
          };
          drawCross(cx - 26, cy, 0.45, '#fde047', '暗像(不动)');
          drawCross(cx + 12, cy, 0.92, '#fef08a', '亮像(目标)');
          drawCross(cx + 12 + state.m2TiltX * 8, cy + state.m2TiltY * 8, 0.95, '#38bdf8', 'M₂动像');
        } else {
          // Stage 2: Curved arcs -> Concentric Haidinger equal-inclination sodium rings!
          // Sodium doublet beat visibility V(d) = |cos(π d Δλ / λ²)| with gentle floor so fringes stay observable
          const beat = Math.abs(Math.cos((Math.PI * absD * 0.6e-6) / (LAMBDA_MM * LAMBDA_MM)));
          const vis = 0.42 + 0.58 * beat;

          const offX = state.m2TiltX * 36;
          const offY = state.m2TiltY * 36;
          const rcx = cx + offX, rcy = cy + offY;

          // Draw high-resolution radial intensity rings
          const maxR = Math.hypot(rad + Math.abs(offX), rad + Math.abs(offY)) + 6;
          // Angular scale θ_max ≈ 0.048 rad across radius
          const thetaMax = 0.048;
          const stepPx = 1.2;
          for (let r = maxR; r >= 0; r -= stepPx) {
            const th = (r / rad) * thetaMax;
            // Optical path difference δ = 2 d cos(θ) ≈ 2 d (1 - θ²/2)
            // When d increases, 2d/λ increases -> constant phase moves to larger θ -> rings EMERGE OUTWARD (涌出)!
            const phase = (4 * Math.PI * dMm * Math.cos(th)) / LAMBDA_MM;
            const I = 0.5 * (1 + vis * Math.cos(phase));
            const rr = Math.round(35 + 220 * I);
            const gg = Math.round(22 + 178 * I);
            const bb = Math.round(4 + 32 * I);
            ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
            ctx.beginPath();
            ctx.arc(rcx, rcy, r + stepPx, 0, Math.PI * 2);
            ctx.fill();
          }

          // Center aiming crosshair
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy);
          ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad);
          ctx.stroke();
        }
      }
      ctx.restore();

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      const cap = !state.lampOn ? '请先开启低压钠灯电源'
        : (Math.hypot(state.m2TiltX, state.m2TiltY) > 2.2
          ? '调定镜 M₂ 螺丝使蓝十字与右侧亮像重合'
          : (isParallel() ? '★ 等倾同心圆环（d 增涌出 · d 减陷入）' : '已见弧状条纹，微调 M₂ 使圆心居中'));
      ctx.fillText(cap, cx, H - 7);
      ctx.restore();
    }

    function drawOpticsDiagram() {
      const c = document.getElementById('mich-bench-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 320, H = 220;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1621';
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.50, cy = H * 0.52;
      // Moving mirror M1 (top arm, moves up/down with mirrorPosMm)
      const shiftPx = (state.mirrorPosMm - 52.0) * 6;
      const m1y = Math.max(24, Math.min(cy - 34, 44 - shiftPx));
      // Fixed mirror M2 (right arm)
      const m2x = W - 44;

      // Sodium lamp S (left)
      ctx.fillStyle = state.lampOn ? '#facc15' : '#475569';
      ctx.beginPath(); ctx.arc(28, cy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cbd5e1'; ctx.font = '9.5px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('20W钠灯 S', 32, cy + 24);

      // 45° Beam splitter P and Compensator plate P'
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - 22, cy - 22); ctx.lineTo(cx + 22, cy + 22); ctx.stroke();
      ctx.strokeStyle = 'rgba(125,211,252,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx + 12, cy - 18); ctx.lineTo(cx + 42, cy + 12); ctx.stroke();
      ctx.fillStyle = '#7dd3fc'; ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText('分光板P', cx - 28, cy - 18);
      ctx.fillText("补偿板P'", cx + 44, cy - 16);

      // Mirror M1 (top)
      ctx.fillStyle = '#cbd5e1'; ctx.fillRect(cx - 26, m1y - 4, 52, 6);
      ctx.fillStyle = '#38bdf8'; ctx.fillText('动镜 M₁ (严禁调倾斜)', cx, m1y - 10);

      // Mirror M2 (right)
      ctx.save();
      ctx.translate(m2x, cy);
      ctx.rotate(state.m2TiltX * 0.015);
      ctx.fillStyle = '#cbd5e1'; ctx.fillRect(-3, -26, 6, 52);
      ctx.restore();
      ctx.fillStyle = '#fbbf24'; ctx.fillText('定镜 M₂', m2x, cy - 34);

      // Eye E (bottom)
      ctx.fillStyle = '#94a3b8'; ctx.fillText('观察屏 E', cx, H - 10);

      // Light paths when ON
      if (state.lampOn) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(38, cy); ctx.lineTo(cx, cy);
        ctx.moveTo(cx, cy); ctx.lineTo(cx, m1y + 2);
        ctx.moveTo(cx, cy); ctx.lineTo(m2x - 3, cy);
        ctx.moveTo(cx, cy); ctx.lineTo(cx, H - 22);
        ctx.stroke();
      }

      // 3-part scale breakdown box (Slide 21: 导轨 + 粗动 + 微动!)
      const mmInt = Math.floor(state.mirrorPosMm);
      const frac = state.mirrorPosMm - mmInt;
      const coarse = Math.floor(frac * 100) / 100;
      const fine = frac - coarse;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(8, 6, W - 16, 22);
      ctx.fillStyle = '#48e5c2';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`导轨:${mmInt}mm + 粗动:${coarse.toFixed(2)} + 微动:${fine.toFixed(5)} = ${state.mirrorPosMm.toFixed(5)} mm`, 12, 20);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="mich-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">迈克尔逊干涉仪 &amp; 20W 低压钠灯实验台</span>
            <span class="hw-box-model">分度值 0.0001 mm · 等倾干涉 δ = 2d · 每次计数 Δk = 50 环</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:9px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="mich-pwr-btn">钠灯电源：关</button>
              <button class="btn btn-sm btn-amber" id="mich-align-btn">调节定镜 M₂ → 同心圆环</button>
            </div>
            <div style="display:flex;gap:6px;">
              <div class="led-display off" id="mich-pos-led" style="font-size:13px;padding:4px 9px;">52.10000 mm</div>
              <div class="led-display green off" id="mich-k-led" style="font-size:13px;padding:4px 9px;">Δk = 0.0 环</div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:10px;margin-bottom:10px;">
            <div class="hw-canvas-frame">
              <canvas id="mich-bench-canvas" height="220"></canvas>
            </div>
            <div class="hw-canvas-frame">
              <canvas id="mich-fringe-canvas" height="220"></canvas>
            </div>
          </div>

          <div class="hw-grid-2">
            <!-- 左：定镜 M2 倾斜调节 + 动镜粗动手轮 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="font-size:11px;font-weight:800;margin-bottom:5px;color:#0f5c4e;">定镜 M₂ 调节螺丝 &amp; 粗动手轮 (52mm 附近)</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;">
                <div>
                  <div style="font-size:10.5px;">M₂ 水平螺丝 X：<strong id="mich-tx-val">+5.5</strong></div>
                  <input type="range" class="lab-slider" id="mich-tx-slider" min="-8" max="8" step="0.1" value="5.5" />
                </div>
                <div>
                  <div style="font-size:10.5px;">M₂ 垂直螺丝 Y：<strong id="mich-ty-val">-4.2</strong></div>
                  <input type="range" class="lab-slider" id="mich-ty-slider" min="-8" max="8" step="0.1" value="-4.2" />
                </div>
              </div>
              <div style="margin-top:6px;">
                <div style="font-size:10.5px;">动镜粗动手轮（约 52mm 等光程）：<strong id="mich-coarse-val">52.10 mm</strong></div>
                <input type="range" class="lab-slider" id="mich-coarse-slider" min="50.0" max="54.0" step="0.05" value="52.1" />
              </div>
            </div>

            <!-- 右：微动手轮单向吞吐计数 (Δk=50) -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;">
              <div style="font-size:11px;font-weight:800;color:#0f5c4e;">微动手轮单方向转动（消回程差 · Δk=50 环）</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="mich-rev-1">← 反向 -1 环(空程演示)</button>
                <button class="btn btn-sm" id="mich-fwd-1">同向 +1 环 →</button>
                <button class="btn btn-sm btn-amber" id="mich-fwd-50">同向连转 +50 环 ▶</button>
              </div>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-sm btn-primary" id="mich-mark-d1" style="flex:1;">① 记起点 d₁ (归零计数)</button>
                <button class="btn btn-sm btn-primary" id="mich-mark-d2" style="flex:1;">② 记终点 d₂ 并入表</button>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一：迈克尔逊干涉仪测钠光波长（Δk = 50 环 · P29）</span>
            <button class="btn btn-sm" id="mich-fill-all">采集 7 组 50 环数据</button>
          </div>
          <div class="report-table-wrap" style="max-height:190px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>次</th><th>d₁ (mm)</th><th>d₂ (mm)</th><th>Δd (mm)</th></tr></thead>
              <tbody>
                ${[0, 1, 2, 3, 4, 5, 6].map((i) => `
                  <tr>
                    <td class="readonly-cell">${i + 1}</td>
                    <td><input class="suda-input" id="mich-d1-${i}" style="width:82px;" /></td>
                    <td><input class="suda-input" id="mich-d2-${i}" style="width:82px;" /></td>
                    <td><input class="suda-input" id="mich-dd-${i}" style="width:78px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:7px;">
            <div class="formula-note" style="margin:0;">Δd̄ (mm)：<input class="suda-input" id="mich-ddmean" style="width:72px;" placeholder="0.01473" /></div>
            <div class="formula-note" style="margin:0;">U<sub>Δd</sub> (mm)：<input class="suda-input" id="mich-udd" style="width:72px;" placeholder="0.00007" /></div>
            <div class="formula-note" style="margin:0;">λ̄ (nm)：<input class="suda-input" id="mich-lmean" style="width:72px;" placeholder="589.3" /></div>
            <div class="formula-note" style="margin:0;">Δλ (nm)：<input class="suda-input" id="mich-dl" style="width:72px;" placeholder="2.8" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="mich-check-btn" style="flex:1;">计算 λ̄ ± Δλ 并核对</button>
          <button class="btn" id="mich-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="mich-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《迈克尔逊干涉仪的调节和使用》核心公式（课件 P14–P29）</h4>
        <ul>
          <li><strong>等倾干涉与吞吐规律</strong>：M₁ 与 M₂' 平行时中心光程差 <strong>δ = 2d</strong>。空气膜厚 d 增大时圆条纹向外<strong>涌出</strong>，d 减小时向中心<strong>陷入</strong>。</li>
          <li><strong>波长测定公式</strong>：动镜移动 Δd 对应中心吞吐 Δk 个环（<strong>Δk = 50</strong>），则 <strong>Δd = (Δk / 2) λ</strong> → <strong>λ = 2 Δd / Δk</strong>。</li>
          <li><strong>消除回程差</strong>：测量时微动手轮必须<strong>始终沿同一方向</strong>转动，不可反转，直至圆心连续稳定吞吐后再起测！</li>
          <li><strong>不确定度（N=7 次测量 · P29）</strong>：
            <br /><strong>A<sub>Δd</sub> = √[Σ(Δd<sub>i</sub> - Δd̄)² / (N(N-1))]</strong>，<strong>B<sub>Δd</sub> = 0.0001 / √3 mm</strong>
            <br /><strong>U<sub>Δd</sub> = √(A<sub>Δd</sub>² + B<sub>Δd</sub>²)</strong>，<strong>Δλ = (2 / Δk) · U<sub>Δd</sub></strong>，最终结果 <strong>λ = λ̄ ± Δλ</strong>。
          </li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('mich-pwr-btn', () => { state.lampOn = !state.lampOn; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      bind('mich-align-btn', () => {
        state.lampOn = true;
        state.m2TiltX = 0;
        state.m2TiltY = 0;
        state.aligned = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已调定镜 M₂ 螺丝使三十字像重合，清晰同心等倾干涉圆环居中！');
        syncUI(); notifyChange();
      });

      const txSl = document.getElementById('mich-tx-slider');
      if (txSl) txSl.addEventListener('input', () => { state.m2TiltX = parseFloat(txSl.value); if (isParallel()) state.aligned = true; syncUI(); notifyChange(); });
      const tySl = document.getElementById('mich-ty-slider');
      if (tySl) tySl.addEventListener('input', () => { state.m2TiltY = parseFloat(tySl.value); if (isParallel()) state.aligned = true; syncUI(); notifyChange(); });
      const cSl = document.getElementById('mich-coarse-slider');
      if (cSl) cSl.addEventListener('input', () => { state.mirrorPosMm = parseFloat(cSl.value); state.fringeCount = 0; syncUI(); notifyChange(); });

      bind('mich-fwd-1', () => {
        if (!state.lampOn) state.lampOn = true;
        moveFineMm(LAMBDA_MM / 2);
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('mich-rev-1', () => {
        if (!state.lampOn) state.lampOn = true;
        moveFineMm(-LAMBDA_MM / 2);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast('⚠ 注意：微动手轮反向会产生螺距空程（回程差），正式计数须始终同向旋转！');
        syncUI(); notifyChange();
      });

      bind('mich-fwd-50', () => {
        state.lampOn = true;
        if (!isParallel()) { state.m2TiltX = 0; state.m2TiltY = 0; state.aligned = true; }
        state.lastDir = 1; state.backlashAlert = false;
        if (state.dStartMm == null) {
          state.dStartMm = state.mirrorPosMm;
          state.fringeCount = 0;
        }
        state.autoStepping = true;
        state.autoStepRem = DELTA_K;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('mich-mark-d1', () => {
        state.lampOn = true;
        state.dStartMm = state.mirrorPosMm;
        state.fringeCount = 0;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已记起点 d₁ = ${state.dStartMm.toFixed(5)} mm，圆环计数归零！`);
        syncUI(); notifyChange();
      });

      bind('mich-mark-d2', () => {
        if (state.dStartMm == null) { global.SudaLab.showToast('请先点击「① 记起点 d₁」！'); return; }
        const i = state.trialIdx % 7;
        const d1 = state.dStartMm;
        const d2 = state.mirrorPosMm;
        const dd = Math.abs(d2 - d1);
        document.getElementById(`mich-d1-${i}`).value = d1.toFixed(5);
        document.getElementById(`mich-d2-${i}`).value = d2.toFixed(5);
        document.getElementById(`mich-dd-${i}`).value = dd.toFixed(5);
        state.trialIdx = (i + 1) % 7;
        state.dStartMm = d2;
        state.fringeCount = 0;
        if (dd > 0.012 && dd < 0.018) state.counted50 = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已记第 ${i + 1} 组：Δd = ${dd.toFixed(5)} mm！`);
        syncUI(); notifyChange();
      });

      bind('mich-fill-all', () => {
        state.lampOn = true; state.m2TiltX = 0; state.m2TiltY = 0; state.aligned = true; state.counted50 = true;
        const exact50 = (DELTA_K * LAMBDA_MM) / 2; // 0.0147325 mm
        const errs = [0.00004, -0.00006, 0.00005, -0.00003, 0.00007, -0.00005, 0.00002];
        let cur = 52.10000;
        for (let i = 0; i < 7; i++) {
          const d1 = cur;
          const dd = exact50 + errs[i];
          const d2 = d1 + dd;
          document.getElementById(`mich-d1-${i}`).value = d1.toFixed(5);
          document.getElementById(`mich-d2-${i}`).value = d2.toFixed(5);
          document.getElementById(`mich-dd-${i}`).value = dd.toFixed(5);
          cur = d2;
        }
        state.mirrorPosMm = cur;
        state.fringeCount = 50;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已按同方向无回程差采集 7 组 Δk = 50 环的动镜读数！');
        notifyChange();
      });

      bind('mich-check-btn', () => {
        const dds = [];
        for (let i = 0; i < 7; i++) {
          const d1 = parseFloat(document.getElementById(`mich-d1-${i}`)?.value);
          const d2 = parseFloat(document.getElementById(`mich-d2-${i}`)?.value);
          if (!isNaN(d1) && !isNaN(d2)) {
            const dd = Math.abs(d2 - d1);
            document.getElementById(`mich-dd-${i}`).value = dd.toFixed(5);
            dds.push(dd);
          }
        }
        const fb = document.getElementById('mich-feedback');
        if (dds.length < 5) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">课件 P27 要求至少 5 组（标准 7 组）有效 Δk=50 环数据，请先完成测量或点击「采集 7 组 50 环数据」。</div>`;
          notifyChange();
          return;
        }
        const N = dds.length;
        const ddMean = dds.reduce((a, b) => a + b, 0) / N;
        const varSum = dds.reduce((s, v) => s + (v - ddMean) ** 2, 0);
        const aDd = Math.sqrt(varSum / (N * (N - 1)));
        const uDd = Math.sqrt(aDd * aDd + B_INST_MM * B_INST_MM);
        const lamMeanNm = ((2 * ddMean) / DELTA_K) * 1e6;
        const dLamNm = ((2 * uDd) / DELTA_K) * 1e6;

        document.getElementById('mich-ddmean').value = ddMean.toFixed(5);
        document.getElementById('mich-udd').value = uDd.toFixed(5);
        document.getElementById('mich-lmean').value = lamMeanNm.toFixed(1);
        document.getElementById('mich-dl').value = dLamNm.toFixed(1);

        const ok = Math.abs(lamMeanNm - TRUE_LAMBDA_NM) <= 12.0 && dLamNm < 15.0;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 核对通过！钠光平均波长 <strong>λ = (${lamMeanNm.toFixed(1)} ± ${dLamNm.toFixed(1)}) nm</strong>（公认 589.3 nm），A<sub>Δd</sub>=${aDd.toFixed(5)}mm，B<sub>Δd</sub>=0.00006mm！</div>`
            : `<div class="fb-item warn">测得波长 λ̄ = ${lamMeanNm.toFixed(1)} nm 偏离钠灯 589.3 nm 较大，请检查是否严格计数 Δk = 50 环并避免反向空程！</div>`;
        }
        notifyChange();
      });

      bind('mich-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 迈克尔逊干涉仪的调节和使用`,
          `- 光源：20W 低压钠灯 (公认 λ = 589.3 nm) · 每次计数 Δk = 50 环`,
          `- Δd̄ = ${g('mich-ddmean')} mm，U_Δd = ${g('mich-udd')} mm`,
          `- 最终结果：λ = (${g('mich-lmean')} ± ${g('mich-dl')}) nm`,
          ``,
          `| 次数 | d₁ (mm) | d₂ (mm) | Δd (mm) |`,
          `| :---: | :---: | :---: | :---: |`,
          ...[0, 1, 2, 3, 4, 5, 6].map((i) => `| ${i + 1} | ${g(`mich-d1-${i}`)} | ${g(`mich-d2-${i}`)} | ${g(`mich-dd-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('mich-pwr-btn');
      if (pwr) { pwr.textContent = state.lampOn ? '钠灯电源：开' : '钠灯电源：关'; pwr.classList.toggle('btn-primary', state.lampOn); }
      const pLed = document.getElementById('mich-pos-led');
      const kLed = document.getElementById('mich-k-led');
      if (pLed) { pLed.classList.toggle('off', !state.lampOn); pLed.textContent = `${state.mirrorPosMm.toFixed(5)} mm`; }
      if (kLed) { kLed.classList.toggle('off', !state.lampOn); kLed.textContent = `Δk = ${state.fringeCount.toFixed(1)} 环`; }

      const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
      setTxt('mich-tx-val', `${state.m2TiltX >= 0 ? '+' : ''}${state.m2TiltX.toFixed(1)}`);
      setVal('mich-tx-slider', state.m2TiltX);
      setTxt('mich-ty-val', `${state.m2TiltY >= 0 ? '+' : ''}${state.m2TiltY.toFixed(1)}`);
      setVal('mich-ty-slider', state.m2TiltY);
      setTxt('mich-coarse-val', `${state.mirrorPosMm.toFixed(2)} mm`);
      setVal('mich-coarse-slider', state.mirrorPosMm.toFixed(2));

      drawOpticsDiagram();
      drawFringeCanvas();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《迈克尔逊干涉仪的调节和使用》进度';
      const steps = [
        {
          id: 'mi-1', title: '打开低压钠灯电源，观察小孔屏中的三个十字叉丝像', slideRef: 'P24',
          desc: '打开 20W 低压钠灯，动镜导轨置于 52mm 附近使两臂光程大致相等，观察左暗右亮两个不动像与 M₂ 动像。',
          targets: ['#mich-pwr-btn', '#mich-coarse-slider'],
          checks: () => [{ text: '钠灯电源已开启', met: state.lampOn }]
        },
        {
          id: 'mi-2', title: '只调定镜 M₂ 螺丝（禁动 M₁），调出等倾同心圆环', slideRef: 'P25',
          desc: '调节定镜 M₂ 倾斜螺丝（或点「调节定镜 M₂ → 同心圆环」），先让动像与右侧亮像重合，再微调使同心圆环居中！',
          targets: ['#mich-align-btn', '#mich-tx-slider'],
          checks: () => [{ text: '已调出清晰居中的等倾干涉同心圆环', met: state.lampOn && isParallel() }]
        },
        {
          id: 'mi-3', title: '单方向转微动手轮观察吞吐，完成 Δk=50 环测量', slideRef: 'P26-27',
          desc: '点击「记起点 d₁」，再点「同向连转 +50 环」观看圆环从圆心逐个涌出并计数 50 环，再「记终点 d₂ 并入表」！',
          targets: ['#mich-mark-d1', '#mich-fwd-50', '#mich-mark-d2'],
          checks: () => [{ text: '完成至少一组 Δk = 50 环单向吞吐测量', met: state.counted50 }]
        },
        {
          id: 'mi-4', title: '完成 7 组测量，计算钠光波长 λ̄ ± Δλ 并核对', slideRef: 'P29',
          desc: '在右侧实验报告表采集 7 组数据，点击「计算 λ̄ ± Δλ 并核对」验证 A 类、B 类不确定度！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '钠光波长 λ̄ ± Δλ 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '迈克尔逊干涉仪的调节和使用', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `迈克尔逊演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#mich-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.lampOn) await demo._clickEl('#mich-pwr-btn', runId, null, 650);
        } else if (idx === 1) {
          state.lampOn = true; syncUI();
          demo._setNarration('保持动镜 M₁ 倾斜不动，只调定镜 M₂ 螺丝让蓝色动像重合右侧亮像，调出清晰钠黄同心圆环！', 0.6);
          await demo._clickEl('#mich-align-btn', runId, null, 850);
        } else if (idx === 2) {
          state.lampOn = true; state.m2TiltX = 0; state.m2TiltY = 0; state.aligned = true; syncUI();
          demo._setNarration('先记起点 d₁，再单方向连续转动微动手轮观察 50 个圆环从圆心涌出，最后记终点 d₂！', 0.5);
          await demo._clickEl('#mich-mark-d1', runId, null, 600);
          await demo._clickEl('#mich-fwd-50', runId, null, 2000);
          await demo._clickEl('#mich-mark-d2', runId, null, 700);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#mich-fill-all', runId, null, 750);
          await demo._clickEl('#mich-check-btn', runId, null, 800);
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
        if (state.autoStepping && state.autoStepRem > 0) {
          const stepFringes = Math.min(state.autoStepRem, dt * 32); // smooth 50 rings in ~1.6s!
          moveFineMm((stepFringes * LAMBDA_MM) / 2);
          state.autoStepRem -= stepFringes;
          if (state.autoStepRem <= 0.001) {
            state.autoStepping = false;
            state.autoStepRem = 0;
            state.counted50 = true;
            global.SudaLab.playClick('success');
            global.SudaLab.showToast('已完成同向 50 环吞吐！可点击「② 记终点 d₂ 并入表」。');
            notifyChange();
          }
          syncUI();
        }
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.lampOn = false; state.mirrorPosMm = 52.10000; state.m2TiltX = 5.5; state.m2TiltY = -4.2;
        state.lastDir = 1; state.backlashAlert = false; state.fringeCount = 0; state.dStartMm = null;
        state.aligned = false; state.counted50 = false; state.autoStepping = false; state.autoStepRem = 0;
        state.trialIdx = 0; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.lampOn ? 'ok' : '', text: state.lampOn ? '低压钠灯：开' : '低压钠灯：关' },
          p2: { cls: isParallel() ? 'ok' : 'warn', text: isParallel() ? '等倾同心环：就绪' : 'M₂ 倾斜：待调' },
          p3: { cls: state.backlashAlert ? 'warn' : 'ok', text: `d=${state.mirrorPosMm.toFixed(4)}mm · Δk=${state.fringeCount.toFixed(1)}` }
        };
      },
      getCaution() {
        if (state.backlashAlert) {
          return { text: '⚠ 课件 P26 提示：刚刚反向转动了微动手轮，会引入螺距空程（回程差）！测量时请保持单一方向旋转。' };
        }
        return null;
      }
    };
  });
})(window);
