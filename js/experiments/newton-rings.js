/* ==========================================================================
   实验 OP-04：用牛顿环干涉测透镜的曲率半径
   1:1 苏州大学物理实验教学示范中心（吴茂成老师课件 P1~P29）
   仪器：牛顿环仪 + 读数显微镜 (0.01mm) + 20W 低压钠灯 (λ=589.3nm) + 垫台
   ========================================================================== */
(function (global) {
  'use strict';

  const LAMBDA_NM = 589.3;        // 低压钠灯平均波长 (Slide 17, 21, 29)
  const LAMBDA_MM = LAMBDA_NM * 1e-6;
  const TRUE_R_M = 2.000;         // 平凸透镜真实曲率半径 R = 2.000 m (2000 mm)
  const TRUE_R_MM = TRUE_R_M * 1000;
  const H0_LAMBDA = 0.08;         // 中心弹性接触压痕 (0.08λ)，由 dm² - dn² 逐差完全消除！
  const CENTER_X_MM = 25.00;      // 牛顿环圆心在显微镜主尺中央 25.00 mm 处
  const RING_ORDERS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]; // 课件 P27: 连续测第 3~12 级共 10 个暗环，m-n=5

  function darkRingRadiusMm(k) {
    // Air-film thickness h = r²/(2R) - h0; dark condition 2h + λ/2 = (k + 1/2)λ -> r_k² = (k + h0/λ) R λ
    // (or contact gap h0 -> r_k² = (k - H0_LAMBDA) * R * λ)
    const eff = Math.max(0.1, k - H0_LAMBDA);
    return Math.sqrt(eff * TRUE_R_MM * LAMBDA_MM);
  }

  global.SudaLab.registerPlugin('newton-rings', function createNewtonRingsPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      lampOn: false,
      focusMm: 14.0,       // 镜筒高度 mm：最佳焦面 10.0mm，< 2.0mm 压碰风险警示！
      xMm: 25.00,          // 读数显微镜水平位置 18.00 ~ 32.00 mm (分度值 0.01 mm)
      lastDir: 0,          // 移动方向追踪（单方向测量防回程差）
      backlashWarn: false,
      focused: false,
      measuredRings: false,
      reportPassed: false
    };

    let guideEngine = null;

    function isFocused() {
      return state.lampOn && Math.abs(state.focusMm - 10.0) <= 0.6;
    }

    function moveMicroscope(newX) {
      const clamped = Math.max(18.0, Math.min(32.0, +newX.toFixed(2)));
      const diff = clamped - state.xMm;
      if (Math.abs(diff) > 0.005) {
        const dir = diff > 0 ? 1 : -1;
        state.backlashWarn = (state.lastDir !== 0 && dir !== state.lastDir);
        state.lastDir = dir;
      }
      state.xMm = clamped;
    }

    function findNearestRingInfo() {
      const dx = state.xMm - CENTER_X_MM;
      const dist = Math.abs(dx);
      const side = dx < 0 ? '左侧' : '右侧';
      let bestK = null, bestErr = 999;
      for (let k = 1; k <= 15; k++) {
        const rk = darkRingRadiusMm(k);
        const err = Math.abs(dist - rk);
        if (err < bestErr) { bestErr = err; bestK = k; }
      }
      if (bestErr < 0.045) return { hit: true, k: bestK, side, err: bestErr };
      return { hit: false, k: bestK, side, err: bestErr };
    }

    function drawEyepieceCanvas() {
      const c = document.getElementById('newt-eye-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 220;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#090c12';
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.5, cy = H * 0.5;
      const fovR = Math.min(W, H) * 0.43;

      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, fovR, 0, Math.PI * 2); ctx.clip();

      if (!state.lampOn) {
        ctx.fillStyle = '#0e131b';
        ctx.fillRect(cx - fovR, cy - fovR, fovR * 2, fovR * 2);
      } else {
        // Scale: 1 mm on Newton's rings = 36 px in microscope eyepiece FOV
        const PX_PER_MM = 36;
        const ringCx = cx + (CENTER_X_MM - state.xMm) * PX_PER_MM;
        const ringCy = cy;
        const defocus = Math.abs(state.focusMm - 10.0);
        const vis = Math.max(0.08, Math.exp(-defocus * 0.55));

        // Base sodium amber backdrop
        ctx.fillStyle = '#6b5309';
        ctx.fillRect(cx - fovR, cy - fovR, fovR * 2, fovR * 2);

        // Draw authentic equal-thickness Newton's rings: I(r) = 0.5 * (1 - vis * cos(2π(r²/(2Rλ) + H0)))
        const maxDrawR = Math.hypot(fovR + Math.abs(ringCx - cx), fovR) + 6;
        const step = 1.2;
        for (let rPx = maxDrawR; rPx >= 0; rPx -= step) {
          const rMm = rPx / PX_PER_MM;
          const order = (rMm * rMm) / (TRUE_R_MM * LAMBDA_MM) + H0_LAMBDA;
          const I = 0.5 * (1 - vis * Math.cos(2 * Math.PI * order));
          const rr = Math.round(28 + 224 * I);
          const gg = Math.round(18 + 186 * I);
          const bb = Math.round(2 + 30 * I);
          ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
          ctx.beginPath();
          ctx.arc(ringCx, ringCy, rPx + step, 0, Math.PI * 2);
          ctx.fill();
        }

        // Subtle order markers on horizontal midline when well focused
        if (defocus < 1.2) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.font = '700 8.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          [3, 5, 8, 10, 12].forEach((k) => {
            const rPx = darkRingRadiusMm(k) * PX_PER_MM;
            if (Math.abs(ringCx - rPx - cx) < fovR - 8) ctx.fillText(String(k), ringCx - rPx, cy - 10);
            if (Math.abs(ringCx + rPx - cx) < fovR - 8) ctx.fillText(String(k), ringCx + rPx, cy - 10);
          });
        }

        // Microscope crosshair reticle (sharp independent of tube height once eyepiece calibrated)
        ctx.strokeStyle = 'rgba(10, 15, 25, 0.85)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(cx - fovR, cy); ctx.lineTo(cx + fovR, cy);
        ctx.moveTo(cx, cy - fovR); ctx.lineTo(cx, cy + fovR);
        ctx.stroke();
      }
      ctx.restore();

      // Eyepiece rim
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, fovR, 0, Math.PI * 2); ctx.stroke();

      // Left side: Microscope tube height / focus gauge
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(10, 26, 16, H - 52);
      const fracH = (state.focusMm - 0.5) / 19.5;
      const knobY = (H - 26) - fracH * (H - 52);
      ctx.fillStyle = state.focusMm < 2.5 ? '#ef4444' : (isFocused() ? '#4ade80' : '#fbbf24');
      ctx.fillRect(8, knobY - 4, 20, 8);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('镜筒', 8, 18);
      ctx.fillText(`${state.focusMm.toFixed(1)}mm`, 4, H - 10);

      // Bottom status badge
      const info = findNearestRingInfo();
      ctx.fillStyle = info.hit && isFocused() ? '#4ade80' : '#e2e8f0';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      const txt = !state.lampOn ? '请开启 20W 低压钠灯'
        : (!isFocused() ? '缓慢上升镜筒至 10.0mm 焦面调清晰'
          : (info.hit ? `★ 竖丝相切：${info.side}第 ${info.k} 级暗环 (x=${state.xMm.toFixed(2)}mm)` : `当前位置 x=${state.xMm.toFixed(2)}mm (圆心 25.00mm)`));
      ctx.fillText(txt, W - 10, H - 9);
      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="newt-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">牛顿环仪 · 读数显微镜 (0.01mm) · 20W 低压钠灯</span>
            <span class="hw-box-model">λ = 589.3 nm · 等厚干涉 · 逐差法 (m - n = 5)</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:9px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="newt-pwr-btn">钠灯电源：关</button>
              <button class="btn btn-sm btn-amber" id="newt-focus-btn">缓升镜筒精准调焦</button>
            </div>
            <div style="display:flex;gap:6px;">
              <div class="led-display off" id="newt-x-led" style="font-size:13.5px;padding:4px 10px;">x = 25.00 mm</div>
              <div class="led-display green off" id="newt-ring-led" style="font-size:13px;padding:4px 10px;">圆心</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:10px;">
            <canvas id="newt-eye-canvas" height="220"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：镜筒调焦 + 单向防回程差微调 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:3px;">
                <span>显微镜调焦手轮（先下近后缓升）：</span>
                <strong id="newt-foc-val" style="font-family:var(--font-mono);color:#0f5c4e;">14.0 mm</strong>
              </div>
              <input type="range" class="lab-slider" id="newt-foc-slider" min="1.0" max="20.0" step="0.2" value="14.0" />

              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-top:8px;margin-bottom:3px;">
                <span>读数手轮位置 x（单方向防回程差）：</span>
                <strong id="newt-x-val" style="font-family:var(--font-mono);color:#0f5c4e;">25.00 mm</strong>
              </div>
              <input type="range" class="lab-slider" id="newt-x-slider" min="19.50" max="30.50" step="0.01" value="25.00" />
            </div>

            <!-- 右：单方向定位第 12→3 左切 & 3→12 右切体验 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;">
              <div style="font-size:11px;font-weight:800;color:#0f5c4e;">单方向切点定位（左第12→3环，越圆心右第3→12环）</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="newt-step-m">-0.01mm</button>
                <button class="btn btn-sm" id="newt-step-p">+0.01mm</button>
                <button class="rc-preset-btn" data-newt-go="L12">左12环</button>
                <button class="rc-preset-btn" data-newt-go="L3">左3环</button>
                <button class="rc-preset-btn" data-newt-go="R3">右3环</button>
                <button class="rc-preset-btn" data-newt-go="R12">右12环</button>
              </div>
              <div style="font-size:10.5px;color:#64748b;">提示：先移至第 13 环外，再同向倒转依次扫过 12…3 左切与 3…12 右切消除空程！</div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一：牛顿环暗环直径与透镜曲率半径 R（课件 P29）</span>
            <button class="btn btn-sm" id="newt-fill-all">单向测 10 个暗环</button>
          </div>
          <div class="report-table-wrap" style="max-height:215px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>序(级)</th><th>d₁(mm)</th><th>d₂(mm)</th><th>d(mm)</th><th>d<sub>m</sub>²-d<sub>n</sub>²(mm²)</th><th>R(m)</th></tr>
              </thead>
              <tbody>
                ${RING_ORDERS.map((k, i) => `
                  <tr>
                    <td class="readonly-cell">${i + 1}(${k})</td>
                    <td><input class="suda-input" id="newt-d1-${i}" style="width:56px;" /></td>
                    <td><input class="suda-input" id="newt-d2-${i}" style="width:56px;" /></td>
                    <td><input class="suda-input" id="newt-d-${i}" style="width:54px;" readonly /></td>
                    <td>${i < 5 ? `<input class="suda-input" id="newt-dd2-${i}" style="width:62px;" readonly />` : '<span style="color:var(--text-muted);font-size:10px;">逐差对</span>'}</td>
                    <td>${i < 5 ? `<input class="suda-input" id="newt-r-${i}" style="width:56px;" readonly />` : '<span style="color:var(--text-muted);font-size:10px;">m-n=5</span>'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="formula-note" style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;">
            <span>逐差平均曲率半径 <strong>R̄ (m)</strong>（m - n = 5, λ = 589.3 nm）：</span>
            <input class="suda-input" id="newt-rmean" style="width:88px;" placeholder="2.000" />
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="newt-check-btn" style="flex:1;">逐差法验算曲率半径 R̄</button>
          <button class="btn" id="newt-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="newt-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《用牛顿环干涉测透镜的曲率半径》核心公式（课件 P15–P29）</h4>
        <ul>
          <li><strong>等厚干涉与半波损失</strong>：空气膜下表面反射产生半波损失，光程差 <strong>Δ = 2h + λ/2</strong>，几何关系 <strong>h = r<sub>m</sub>² / (2R)</strong>，故第 m 级暗环满足 <strong>r<sub>m</sub>² = m R λ</strong>。</li>
          <li><strong>消除中心接触变形误差</strong>：实际中心透镜与平玻璃存在压痕/尘埃，采用两级暗环直径平方差 <strong>d<sub>m</sub>² - d<sub>n</sub>² = 4 (m - n) R λ</strong>，得：
            <br /><strong>R = (d<sub>m</sub>² - d<sub>n</sub>²) / [4 (m - n) λ]</strong>（取 <strong>m - n = 5</strong>，<strong>λ = 589.3 nm</strong>）。
          </li>
          <li><strong>防回程差操作（P27）</strong>：调好清晰牛顿环后，先移至第 13 暗环外，再<strong>单方向</strong>转动读数手轮，依次与第 12, 11, …, 3 暗环左切记 d₁，越过圆心再与第 3, 4, …, 12 暗环右切记 d₂。</li>
          <li><strong>调焦安全（P26）</strong>：先降低镜筒接近牛顿环但严禁碰上，再<strong>缓慢上升</strong>直至看清暗环。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('newt-pwr-btn', () => { state.lampOn = !state.lampOn; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      bind('newt-focus-btn', () => {
        state.lampOn = true;
        state.focusMm = 10.0;
        state.focused = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已安全缓升镜筒至 10.0mm 焦面，牛顿环同心暗纹清晰锐利！');
        syncUI(); notifyChange();
      });

      const focSl = document.getElementById('newt-foc-slider');
      if (focSl) focSl.addEventListener('input', () => {
        state.focusMm = parseFloat(focSl.value);
        if (isFocused()) state.focused = true;
        syncUI(); notifyChange();
      });

      const xSl = document.getElementById('newt-x-slider');
      if (xSl) xSl.addEventListener('input', () => { moveMicroscope(parseFloat(xSl.value)); syncUI(); notifyChange(); });

      bind('newt-step-m', () => { moveMicroscope(state.xMm - 0.01); global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });
      bind('newt-step-p', () => { moveMicroscope(state.xMm + 0.01); global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-newt-go]').forEach((btn) => btn.addEventListener('click', () => {
        state.lampOn = true;
        const code = btn.getAttribute('data-newt-go');
        const side = code[0] === 'L' ? -1 : 1;
        const k = parseInt(code.slice(1), 10);
        moveMicroscope(CENTER_X_MM + side * darkRingRadiusMm(k));
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      bind('newt-fill-all', () => {
        state.lampOn = true; state.focusMm = 10.0; state.focused = true; state.backlashWarn = false;
        const noisesL = [0.01, -0.01, 0.02, -0.01, 0.01, -0.02, 0.01, 0.00, -0.01, 0.01];
        const noisesR = [-0.01, 0.01, 0.01, -0.02, 0.01, 0.01, -0.01, 0.01, 0.01, -0.01];
        RING_ORDERS.forEach((k, i) => {
          const rk = darkRingRadiusMm(k);
          const xL = +(CENTER_X_MM - rk + noisesL[i]).toFixed(2);
          const xR = +(CENTER_X_MM + rk + noisesR[i]).toFixed(2);
          const d = +(xR - xL).toFixed(2);
          document.getElementById(`newt-d1-${i}`).value = xL.toFixed(2);
          document.getElementById(`newt-d2-${i}`).value = xR.toFixed(2);
          document.getElementById(`newt-d-${i}`).value = d.toFixed(2);
        });
        state.xMm = +(CENTER_X_MM + darkRingRadiusMm(12)).toFixed(2);
        state.lastDir = 1;
        state.measuredRings = true;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成第 3~12 级共 10 个暗环的单方向左/右切点测量！');
        notifyChange();
      });

      bind('newt-check-btn', () => {
        const ds = [];
        for (let i = 0; i < 10; i++) {
          const x1 = parseFloat(document.getElementById(`newt-d1-${i}`)?.value);
          const x2 = parseFloat(document.getElementById(`newt-d2-${i}`)?.value);
          if (!isNaN(x1) && !isNaN(x2)) {
            const d = Math.abs(x2 - x1);
            document.getElementById(`newt-d-${i}`).value = d.toFixed(2);
            ds.push(d);
          }
        }
        const fb = document.getElementById('newt-feedback');
        if (ds.length < 10) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先测满 10 个暗环（第 3~12 级）的左右切点 d₁、d₂ 后再进行逐差法验算。</div>`;
          notifyChange();
          return;
        }
        const rs = [];
        for (let i = 0; i < 5; i++) {
          const dd2 = ds[i + 5] * ds[i + 5] - ds[i] * ds[i]; // mm²
          const R_m = (dd2 * 1e-6) / (4 * 5 * LAMBDA_NM * 1e-9);
          document.getElementById(`newt-dd2-${i}`).value = dd2.toFixed(2);
          document.getElementById(`newt-r-${i}`).value = R_m.toFixed(3);
          rs.push(R_m);
        }
        const rMean = rs.reduce((a, b) => a + b, 0) / rs.length;
        document.getElementById('newt-rmean').value = rMean.toFixed(3);

        const relErr = (Math.abs(rMean - TRUE_R_M) / TRUE_R_M) * 100;
        const ok = relErr < 3.0;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 逐差法核对通过！平凸透镜曲率半径 <strong>R̄ = ${rMean.toFixed(3)} m</strong>（理论 2.000 m，相对误差 ${relErr.toFixed(2)}%），已完美消除中心接触压痕误差！</div>`
            : `<div class="fb-item warn">逐差算得 R̄ = ${rMean.toFixed(3)} m 偏离理论 2.000 m，请核对暗环级次与左右切点读数。</div>`;
        }
        notifyChange();
      });

      bind('newt-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 用牛顿环干涉测透镜的曲率半径`,
          `- 光源：20W 低压钠灯 (λ = 589.3 nm) · 逐差法级次差 m - n = 5`,
          `- 测得透镜平均曲率半径 R̄ = ${g('newt-rmean')} m`,
          ``,
          `| 序号(级次) | d₁ (mm) | d₂ (mm) | d (mm) | d_m² - d_n² (mm²) | R (m) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...RING_ORDERS.map((k, i) => `| ${i + 1} (${k}级) | ${g(`newt-d1-${i}`)} | ${g(`newt-d2-${i}`)} | ${g(`newt-d-${i}`)} | ${i < 5 ? g(`newt-dd2-${i}`) : '—'} | ${i < 5 ? g(`newt-r-${i}`) : '—'} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('newt-pwr-btn');
      if (pwr) { pwr.textContent = state.lampOn ? '钠灯电源：开' : '钠灯电源：关'; pwr.classList.toggle('btn-primary', state.lampOn); }
      const xLed = document.getElementById('newt-x-led');
      const rLed = document.getElementById('newt-ring-led');
      if (xLed) { xLed.classList.toggle('off', !state.lampOn); xLed.textContent = `x = ${state.xMm.toFixed(2)} mm`; }
      const info = findNearestRingInfo();
      if (rLed) {
        rLed.classList.toggle('off', !state.lampOn);
        rLed.textContent = info.hit ? `${info.side}第${info.k}环` : (Math.abs(state.xMm - CENTER_X_MM) < 0.2 ? '环心' : '移动中');
      }

      const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
      setTxt('newt-foc-val', `${state.focusMm.toFixed(1)} mm`);
      setVal('newt-foc-slider', state.focusMm);
      setTxt('newt-x-val', `${state.xMm.toFixed(2)} mm`);
      setVal('newt-x-slider', state.xMm.toFixed(2));

      drawEyepieceCanvas();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《用牛顿环干涉测透镜的曲率半径》进度';
      const steps = [
        {
          id: 'nw-1', title: '打开 20W 低压钠灯，安全缓升镜筒调出清晰牛顿环', slideRef: 'P25-26',
          desc: '打开钠灯电源，将调焦手轮缓缓调至 10.0mm 焦面（或点「缓升镜筒精准调焦」），切忌降得过低碰压镜头！',
          targets: ['#newt-pwr-btn', '#newt-focus-btn'],
          checks: () => [{ text: '钠灯点亮且已安全调出清晰牛顿环', met: state.lampOn && isFocused() }]
        },
        {
          id: 'nw-2', title: '体验单方向扫过第 12→3 左切与第 3→12 右切暗环', slideRef: 'P27',
          desc: '依次点击「左12环 → 左3环 → 右3环 → 右12环」沿单一方向移动显微镜，体会十字叉丝竖丝与暗环相切及防回程差！',
          targets: ['[data-newt-go="L12"]', '[data-newt-go="R12"]'],
          checks: () => [{ text: '已操作显微镜定位暗环切点', met: state.lastDir !== 0 && isFocused() }]
        },
        {
          id: 'nw-3', title: '单方向连续测出 10 个暗环（第 3~12 级）直径', slideRef: 'P27, P29',
          desc: '切至右侧实验报告表，点击「单向测 10 个暗环」采集 d₁、d₂ 并自动计算各暗环直径 d。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '已采集 10 个暗环的左右切点与直径', met: state.measuredRings }]
        },
        {
          id: 'nw-4', title: '用逐差法 (m - n = 5) 计算曲率半径 R̄ 并核对', slideRef: 'P17, P29',
          desc: '点击「逐差法验算曲率半径 R̄」，由 d_m² - d_n² = 4(m-n)Rλ 消去中心压痕误差并核对！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '逐差法求曲率半径 R̄ 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '用牛顿环干涉测透镜的曲率半径', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `牛顿环演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#newt-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.lampOn) await demo._clickEl('#newt-pwr-btn', runId, null, 550);
          await demo._clickEl('#newt-focus-btn', runId, null, 750);
        } else if (idx === 1) {
          state.lampOn = true; state.focusMm = 10.0; state.focused = true; syncUI();
          demo._setNarration('先移至左侧第 12 暗环，再保持单方向向右依次切过左 3 环、越圆心至右 3 环与右 12 环，彻底避免回程差！', 0.45);
          await demo._clickEl('[data-newt-go="L12"]', runId, null, 700);
          await demo._clickEl('[data-newt-go="L3"]', runId, null, 650);
          await demo._clickEl('[data-newt-go="R3"]', runId, null, 650);
          await demo._clickEl('[data-newt-go="R12"]', runId, null, 700);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#newt-fill-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#newt-fill-all', runId, null, 650);
          await demo._clickEl('#newt-check-btn', runId, null, 800);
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
        state.lampOn = false; state.focusMm = 14.0; state.xMm = 25.00;
        state.lastDir = 0; state.backlashWarn = false; state.focused = false;
        state.measuredRings = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.lampOn ? 'ok' : '', text: state.lampOn ? '低压钠灯：开' : '低压钠灯：关' },
          p2: { cls: state.focusMm < 2.5 ? 'danger' : (isFocused() ? 'ok' : 'warn'), text: isFocused() ? '焦面：清晰' : `镜筒 ${state.focusMm.toFixed(1)}mm` },
          p3: { cls: state.backlashWarn ? 'warn' : 'ok', text: `主尺 x=${state.xMm.toFixed(2)}mm` }
        };
      },
      getCaution() {
        if (state.focusMm < 2.5) {
          return { text: '⚠ 课件 P26 安全警示：镜筒下降过低，即将碰碎牛顿环平凸透镜与物镜！请立即上升镜筒至 10.0 mm 焦面。' };
        }
        if (state.backlashWarn) {
          return { text: '⚠ 课件 P27 提示：检测到读数手轮反向移动，会引入螺距回程差！测 10 个暗环时请务必保持单方向移动。' };
        }
        return null;
      }
    };
  });
})(window);
