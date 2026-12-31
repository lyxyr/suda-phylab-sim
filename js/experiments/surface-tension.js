/* ==========================================================================
   实验 MC-10：液体表面张力系数的测定 (1:1 FD-NST-I 型硅压阻力敏传感器拉脱法)
   严格对照苏州大学杨俊义老师课件 P1~P19（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  // 严格对照课件 P17 表二：砝码 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0 g
  const CAL_WEIGHTS_G = [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0];
  const D1_SAMPLES_CM = [3.322, 3.318, 3.320, 3.322, 3.318]; // 铝环内径 d1 (平均 3.320 cm)
  const D2_SAMPLES_CM = [3.482, 3.478, 3.480, 3.482, 3.478]; // 铝环外径 d2 (平均 3.480 cm)

  global.SudaLab.registerPlugin('surface-tension', function createSurfaceTensionPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 精确苏大 FD-NST-I 物理参数：
    // 硅压阻力敏传感器灵敏度 k = 3.000 V/N = 3000 mV/N
    // 20.0 °C 纯净蒸馏水表面张力系数 α = 0.0728 N/m = 7.28 × 10⁻⁴ N/cm
    const G_LOCAL = 9.794;        // m/s²
    const TRUE_K_MV_N = 3000.0;   // mV/N (= 3.000 V/N)
    const TRUE_ALPHA_NM = 0.0728; // N/m (20.0 °C 纯水)
    const D1_CM = 3.320;
    const D2_CM = 3.480;
    const RING_MASS_G = 1.500;    // 铝质吊环质量 1.500 g -> 脱离后读数 U2 ≈ 44.07 mV
    const FILM_CRIT_MM = 3.20;    // 环形液膜拉断临界高度 ~3.20 mm

    const state = {
      power: false,
      cleaned: false,      // 酒精浸泡 20-30s + 蒸馏水清洗铝环 (P14)
      zeroed: false,       // 挂空砝码盘调零
      mode: 'calib',       // 'calib' (传感器定标) | 'pull' (拉脱法测液面张力)
      // 定标模式状态
      calIdx: 0,           // 0..6 (0.0 ~ 3.0 g)
      calBranch: 'load',   // 'load' | 'unload'
      // 拉脱模式状态
      stageMm: 10.0,       // 升降台高度 0..14 mm (10 mm 时铝环浸没液面下; 减小即向下旋降升降台)
      filmIntact: false,   // 环形液膜是否相连
      justSnapped: false,
      snapBurst: 0,        // 水滴飞溅动画计时
      lastU1: 0,           // 最近一次拉断前峰值电压 U1 (mV)
      lastU2: 0,           // 最近一次拉断后电压 U2 (mV)
      autoPulling: false,
      // 平滑显示电压与实时 U(t) 示波小曲线
      dispMv: 0,
      uTrace: [],
      calibDone: false,
      pullCount: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function getRingWeightMv() {
      return TRUE_K_MV_N * (RING_MASS_G * 1e-3 * G_LOCAL); // ≈ 44.073 mV
    }

    function getMaxSurfaceForceN() {
      // 未清洗沾油污时表面张力明显偏低 (对应课件 P14 & P19!)
      const alpha = state.cleaned ? TRUE_ALPHA_NM : TRUE_ALPHA_NM * 0.78;
      return alpha * Math.PI * ((D1_CM + D2_CM) * 1e-2); // ≈ 0.015552 N
    }

    function getMaxSurfaceMv() {
      return TRUE_K_MV_N * getMaxSurfaceForceN(); // ≈ 46.656 mV
    }

    function getTargetVoltageMv() {
      if (!state.power) return 0;
      const zeroDrift = state.zeroed ? 0 : 12.40;
      if (state.mode === 'calib') {
        const mKg = CAL_WEIGHTS_G[state.calIdx] * 1e-3;
        const hyst = (state.calIdx === 0 || state.calIdx === 6) ? 0 : (state.calBranch === 'unload' ? 0.08 : -0.08);
        return zeroDrift + TRUE_K_MV_N * (mKg * G_LOCAL) + hyst;
      }
      // 拉脱法物理过程：液面基准位置在 stageMm = 8.0 mm (高于 8.0 铝环浸没; 8.0 → 4.8 拉出环形液膜; < 4.8 液膜拉断!)
      const U2 = zeroDrift + getRingWeightMv();
      const surfRef = 8.0;
      const dh = surfRef - state.stageMm; // 液膜被拉起高度 mm
      if (dh <= 0) {
        // 浸没水中，受浮力略减轻
        const subDepth = Math.min(4.0, -dh);
        return U2 - subDepth * 1.35;
      }
      if (state.filmIntact && dh <= FILM_CRIT_MM) {
        // 接触角 θ → 0°，液膜表面张力平滑上升至峰值 U1 = U2 + k·f
        const u = dh / FILM_CRIT_MM;
        const factor = Math.sin(u * Math.PI / 2);
        return U2 + getMaxSurfaceMv() * factor;
      }
      return U2;
    }

    function updateStageHeight(newMm) {
      const prevMm = state.stageMm;
      state.stageMm = Math.max(0.5, Math.min(13.0, newMm));
      const surfRef = 8.0;
      const dh = surfRef - state.stageMm;

      if (dh <= 0) {
        // 铝环下沿浸没入液面，重新润湿建立液膜
        state.filmIntact = true;
        state.justSnapped = false;
      } else if (state.filmIntact) {
        if (dh >= FILM_CRIT_MM) {
          // 液膜在临界高度拉断！锁存脱离前峰值 U1 与脱离后 U2
          const zeroDrift = state.zeroed ? 0 : 12.40;
          const jitter = (Math.sin(Date.now() * 0.017) * 0.14);
          state.lastU2 = +(zeroDrift + getRingWeightMv()).toFixed(2);
          state.lastU1 = +(state.lastU2 + getMaxSurfaceMv() + jitter).toFixed(2);
          state.filmIntact = false;
          state.justSnapped = true;
          state.snapBurst = 1.0;
          state.autoPulling = false;
          global.SudaLab.playClick('toggle');
          global.SudaLab.showToast(`环形液膜拉断！脱离前峰值 U₁ = ${state.lastU1.toFixed(2)} mV → 脱离后 U₂ = ${state.lastU2.toFixed(2)} mV`);
          notifyChange();
        } else if (prevMm - state.stageMm > 1.2) {
          // 下降过快导致提前晃断预警
          global.SudaLab.showToast('⚠ 下降螺旋动作过快！请缓慢旋降以免液面晃动提前拉断！');
        }
      }
    }

    function stepPhysics(dt) {
      if (state.autoPulling && state.mode === 'pull') {
        if (!state.power) state.power = true;
        updateStageHeight(state.stageMm - dt * 1.45);
      }
      if (state.snapBurst > 0) state.snapBurst = Math.max(0, state.snapBurst - dt * 1.8);

      const target = getTargetVoltageMv();
      state.dispMv += (target - state.dispMv) * Math.min(1, dt * 16);

      // 记录近 140 帧 U(t) 实时曲线
      state.uTrace.push(state.power ? state.dispMv : 0);
      if (state.uTrace.length > 140) state.uTrace.shift();
    }

    function renderCanvas() {
      const c = document.getElementById('surf-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 460;
      const H = 205;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);

      const splitX = Math.round(W * 0.62);

      // ===== 左侧：FD-NST-I 力敏传感器 + 吊环/砝码盘 + 升降台液皿 =====
      const cx = Math.round(splitX * 0.56);
      // 左侧立柱与水平悬臂梁（硅压阻力敏传感器）
      ctx.fillStyle = '#475569';
      ctx.fillRect(22, 16, 10, 174);
      ctx.fillRect(14, 184, splitX - 30, 10);

      // 硅压阻力敏传感器悬臂（随受力向下微弯！）
      const bendPx = state.power ? Math.min(9, Math.max(0, state.dispMv / 14)) : 0;
      ctx.fillStyle = '#334155';
      ctx.fillRect(32, 22, 54, 18);
      ctx.strokeStyle = '#94a3b8';
      ctx.strokeRect(32, 22, 54, 18);
      // 弹性悬臂梁
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(86, 31);
      ctx.quadraticCurveTo(cx - 12, 31, cx, 31 + bendPx);
      ctx.stroke();
      // 硅压阻应变片贴片
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(92, 26, 16, 4);

      // 吊钩
      const hookY = 31 + bendPx;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, hookY);
      ctx.lineTo(cx, hookY + 26);
      ctx.stroke();

      if (state.mode === 'calib') {
        // 定标模式：轻质砝码盘 + 0.5g 砝码组
        const panY = hookY + 72;
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, hookY + 26); ctx.lineTo(cx - 24, panY);
        ctx.moveTo(cx, hookY + 26); ctx.lineTo(cx + 24, panY);
        ctx.stroke();
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(cx - 28, panY, 56, 5);

        // 绘制已放上的 0.5g 砝码片
        for (let w = 0; w < state.calIdx; w++) {
          ctx.fillStyle = w % 2 === 0 ? '#f59e0b' : '#fbbf24';
          ctx.fillRect(cx - 18 + (w % 3) * 13, panY - 8 - Math.floor(w / 3) * 9, 10, 7);
        }
        ctx.fillStyle = '#7efad3';
        ctx.font = '700 10.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`力敏传感器定标 · 当前砝码 m = ${CAL_WEIGHTS_G[state.calIdx].toFixed(1)} g`, cx, 166);
      } else {
        // 拉脱模式：洁净铝质金属吊环 + 玻璃皿蒸馏水 + 升降台
        const ringY = hookY + 58; // 铝环下沿固定于此 (略随传感器微弯)
        const ringR = 32;
        // 升降台与液面位置：stageMm 越大液面越高
        // stageMm = 8.0 mm 时液面恰好与铝环下沿齐平 (ringY)
        const surfY = ringY + (8.0 - state.stageMm) * 5.2;
        const dishBotY = surfY + 34;

        // 剪叉式升降台底座
        ctx.fillStyle = '#64748b';
        ctx.fillRect(cx - 48, dishBotY + 4, 96, 6);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx - 32, dishBotY + 10); ctx.lineTo(cx + 32, 184);
        ctx.moveTo(cx + 32, dishBotY + 10); ctx.lineTo(cx - 32, 184);
        ctx.stroke();

        // 玻璃皿内蒸馏水
        const waterGrad = ctx.createLinearGradient(0, surfY, 0, dishBotY);
        waterGrad.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
        waterGrad.addColorStop(1, 'rgba(14, 116, 144, 0.72)');
        ctx.fillStyle = waterGrad;
        ctx.fillRect(cx - 52, surfY, 104, dishBotY - surfY);

        // 环形液膜（弯月面拉伸物理可视化!!）
        const dh = 8.0 - state.stageMm;
        if (state.filmIntact && dh > 0 && dh <= FILM_CRIT_MM) {
          const u = dh / FILM_CRIT_MM;
          const neckIn = 4 + u * 9; // 液膜越拉越细形成内凹弯月面
          ctx.fillStyle = 'rgba(125, 211, 252, 0.48)';
          ctx.beginPath();
          ctx.moveTo(cx - ringR, ringY);
          ctx.quadraticCurveTo(cx - ringR + neckIn, (ringY + surfY) / 2, cx - ringR - 12, surfY);
          ctx.lineTo(cx + ringR + 12, surfY);
          ctx.quadraticCurveTo(cx + ringR - neckIn, (ringY + surfY) / 2, cx + ringR, ringY);
          ctx.closePath();
          ctx.fill();

          // 液膜高光边界
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx - ringR, ringY);
          ctx.quadraticCurveTo(cx - ringR + neckIn, (ringY + surfY) / 2, cx - ringR - 12, surfY);
          ctx.moveTo(cx + ringR, ringY);
          ctx.quadraticCurveTo(cx + ringR - neckIn, (ringY + surfY) / 2, cx + ringR + 12, surfY);
          ctx.stroke();

          // 标注拉起高度与接触角 θ→0°
          ctx.fillStyle = '#fbbf24';
          ctx.font = '700 9.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`环形液膜拉长 ${dh.toFixed(2)}mm (θ→0°)`, cx + ringR + 6, (ringY + surfY) / 2 + 3);
        }

        // 液膜拉断瞬间飞溅水滴动画
        if (state.snapBurst > 0) {
          const prog = 1 - state.snapBurst;
          ctx.fillStyle = `rgba(125, 211, 252, ${state.snapBurst.toFixed(2)})`;
          [-26, -12, 0, 14, 27].forEach((dx, k) => {
            const dy = prog * (surfY - ringY) + Math.sin(k * 1.9) * 3;
            ctx.beginPath();
            ctx.arc(cx + dx, ringY + dy, 2.2, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // 玻璃皿壁
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 52, surfY - 12);
        ctx.lineTo(cx - 52, dishBotY);
        ctx.lineTo(cx + 52, dishBotY);
        ctx.lineTo(cx + 52, surfY - 12);
        ctx.stroke();

        // 铝质金属吊环（三脚吊丝 + 环圈）
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, hookY + 26); ctx.lineTo(cx - ringR, ringY - 8);
        ctx.moveTo(cx, hookY + 26); ctx.lineTo(cx + ringR, ringY - 8);
        ctx.moveTo(cx, hookY + 26); ctx.lineTo(cx, ringY - 6);
        ctx.stroke();
        ctx.fillStyle = state.cleaned ? '#e2e8f0' : '#a1a1aa';
        ctx.fillRect(cx - ringR, ringY - 9, ringR * 2, 9);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - ringR, ringY - 9, ringR * 2, 9);
      }

      // ===== 右侧：实时电压变化曲线 U(t) (先升高至 U1 再骤降至 U2 · 课件 P19) =====
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(splitX, 8);
      ctx.lineTo(splitX, H - 8);
      ctx.stroke();

      const pL = splitX + 26, pR = W - 10, pT = 26, pB = H - 24;
      ctx.fillStyle = '#9fb0c6';
      ctx.font = '700 9.5px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('实时传感器电压 U(t) 走势', (pL + pR) / 2, 16);

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pL, pT); ctx.lineTo(pL, pB); ctx.lineTo(pR, pB);
      ctx.stroke();

      // 绘制 U(t) 波形 (0 ~ 110 mV)
      if (state.uTrace.length > 1) {
        ctx.strokeStyle = '#48e5c2';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        state.uTrace.forEach((v, i) => {
          const x = pL + (i / 139) * (pR - pL);
          const y = pB - (Math.max(0, Math.min(110, v)) / 110) * (pB - pT);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
      ctx.fillStyle = '#7e93ab';
      ctx.font = '8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('110', pL - 3, pT + 6);
      ctx.fillText('55', pL - 3, (pT + pB) / 2 + 3);
      ctx.fillText('0mV', pL - 3, pB + 3);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(state.lastU1 > 0 ? `峰值 U₁=${state.lastU1.toFixed(1)} · 断后 U₂=${state.lastU2.toFixed(1)}` : '慢降台观测先升后骤降', pL, H - 7);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="surf-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-NST-I 型液体表面张力系数测定仪（硅压阻力敏传感器）</span>
            <span class="hw-box-model">U = kF · α = ΔU / [kπ(d₁ + d₂)] · 纯水 20.0 °C</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">FD-NST-I 数字电压表 U (mV)</div>
              <div class="led-display off" id="surf-volt-led">0.00 mV</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">拉断前瞬间峰值 U₁ (mV)</div>
              <div class="led-display amber off" id="surf-peak-led">---</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">拉断后读数 U₂ (mV)</div>
              <div class="led-display green off" id="surf-after-led">---</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:10px;">
            <canvas id="surf-canvas" height="205"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：电源、清洗、调零与工作模式切换 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:7px;">
                <button class="btn btn-sm" id="surf-pwr-btn">开机预热：关</button>
                <button class="btn btn-sm" id="surf-zero-btn">调零旋钮</button>
                <button class="btn btn-sm" id="surf-clean-btn">酒精清洗铝环</button>
              </div>
              <div style="font-size:10.5px;font-weight:800;margin-bottom:4px;">实验阶段切换：</div>
              <div style="display:flex;gap:6px;">
                <button class="rc-preset-btn active" data-surf-mode="calib">① 力敏传感器定标 (砝码)</button>
                <button class="rc-preset-btn" data-surf-mode="pull">② 拉脱法测水表面张力 (铝环)</button>
              </div>
            </div>

            <!-- 右：对应当前模式的操作区 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div id="surf-calib-ctrl">
                <div style="font-size:10.5px;font-weight:800;margin-bottom:6px;">定标砝码 (0.0 ~ 3.0 g，每枚 0.5 g)：<strong id="surf-calw-val" style="color:#0f5c4e;">0.0 g</strong></div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-sm btn-primary" id="surf-add-w">＋ 加 0.5 g 砝码</button>
                  <button class="btn btn-sm" id="surf-rem-w">－ 减 0.5 g 砝码</button>
                </div>
              </div>
              <div id="surf-pull-ctrl" style="display:none;">
                <div style="display:flex;justify-content:space-between;font-size:10.5px;font-weight:800;margin-bottom:2px;">
                  <span>升降台旋钮（向左旋降拉出液膜）：</span>
                  <strong id="surf-stage-val" style="font-family:var(--font-mono);color:#0f5c4e;">10.0 mm</strong>
                </div>
                <input type="range" class="lab-slider" id="surf-stage-slider" min="1.0" max="12.0" step="0.1" value="10.0" />
                <div style="display:flex;gap:6px;margin-top:6px;">
                  <button class="btn btn-sm" id="surf-dip-btn">升台浸没铝环</button>
                  <button class="btn btn-sm btn-primary" id="surf-slow-pull-btn">缓慢旋降自动拉脱</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一 &amp; 表二：铝环尺寸与力敏传感器定标（课件 P17）</span>
            <button class="btn btn-sm" id="surf-fill-calib">完成定标 (逐差求 k)</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:11px;margin-bottom:6px;">
            <div>内径 d₁/cm：<input class="suda-input" id="surf-d1-in" style="width:52px;" placeholder="3.320" /></div>
            <div>外径 d₂/cm：<input class="suda-input" id="surf-d2-in" style="width:52px;" placeholder="3.480" /></div>
            <div>灵敏度 k (V/N)：<input class="suda-input" id="surf-k-out" style="width:52px;" placeholder="3.000" /></div>
          </div>
          <div class="report-table-wrap" style="max-height:142px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>i</th><th>砝码/g</th><th>增重 Uᵢ'/mV</th><th>减重 Uᵢ''/mV</th><th>平均 Ūᵢ/mV</th></tr></thead>
              <tbody>
                ${CAL_WEIGHTS_G.map((m, i) => `
                  <tr>
                    <td class="readonly-cell">${i}</td>
                    <td class="readonly-cell">${m.toFixed(1)}</td>
                    <td><input class="suda-input" id="surf-cl-${i}" style="width:54px;" /></td>
                    <td><input class="suda-input" id="surf-cu-${i}" style="width:54px;" /></td>
                    <td><input class="suda-input" id="surf-cm-${i}" style="width:54px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表三：测量水的表面张力系数（5次拉脱 · 课件 P17）</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-sm" id="surf-cap-pull">记本次拉脱</button>
              <button class="btn btn-sm btn-primary" id="surf-fill-pull">采集 5 次拉脱</button>
            </div>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>i</th><th>Uᵢ(断前)/mV</th><th>Uᵢ'(断后)/mV</th><th>ΔU/mV</th><th>f/N</th><th>α/(10⁻⁴N/cm)</th></tr></thead>
              <tbody>
                ${[0, 1, 2, 3, 4].map((i) => `
                  <tr>
                    <td class="readonly-cell">${i + 1}</td>
                    <td><input class="suda-input" id="surf-p1-${i}" style="width:48px;" /></td>
                    <td><input class="suda-input" id="surf-p2-${i}" style="width:48px;" /></td>
                    <td><input class="suda-input" id="surf-du-${i}" style="width:46px;" readonly /></td>
                    <td><input class="suda-input" id="surf-f-${i}" style="width:48px;" readonly /></td>
                    <td><input class="suda-input" id="surf-a-${i}" style="width:46px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="formula-note" style="margin-top:6px;">
            纯水表面张力系数均值 α (N/m)：<input class="suda-input" id="surf-alpha-out" style="width:74px;" placeholder="0.0728" />
            <span style="font-size:10.5px;color:var(--text-muted);margin-left:6px;">(10⁻⁴ N/cm = 0.01 N/m)</span>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="surf-check-btn" style="flex:1;">验算灵敏度 k 与表面张力 α</button>
          <button class="btn" id="surf-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="surf-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《液体表面张力系数的测定》核心公式与注意事项（课件 P7–P19）</h4>
        <ul>
          <li><strong>拉脱法受力平衡</strong>：金属圆环（内径 d₁、外径 d₂）缓慢拉离液面时，环形液膜内外两面总周长 L = π(d₁ + d₂)。脱离前瞬间接触角 θ → 0°，拉力 <strong>F = mg + f = mg + α · π(d₁ + d₂)</strong>。</li>
          <li><strong>硅压阻力敏传感器定标（P12, P14）</strong>：输出电压 U = k F，逐差法对 0.0~3.0 g 砝码（m = 0.5 g）求 <strong>ΔU = (1/9)[(U₃-U₀)+(U₄-U₁)+(U₅-U₂)]</strong>，灵敏度 <strong>k = ΔU / (mg)</strong> (V/N)。</li>
          <li><strong>表面张力系数计算</strong>：记脱离前瞬间峰值 U₁ = k(mg+f) 与脱离后 U₂ = kmg，得 ΔU = U₁ - U₂ = k f，从而 <strong>α = f / [π(d₁ + d₂)] = ΔU / [k π(d₁ + d₂)]</strong>（20 °C 蒸馏水约 0.0728 N/m = 7.28×10⁻⁴ N/cm）。</li>
          <li><strong>注意事项（P19）</strong>：须开机预热 15 min；酒精浸泡并蒸馏水清洗铝环，严防油污与弯折；电压表读数先升高再降低，接近最大值时务必极缓慢旋降。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function fillPullRow(idx, u1, u2) {
      const kV = parseFloat(document.getElementById('surf-k-out')?.value) || (TRUE_K_MV_N / 1000);
      const d1 = parseFloat(document.getElementById('surf-d1-in')?.value) || D1_CM;
      const d2 = parseFloat(document.getElementById('surf-d2-in')?.value) || D2_CM;
      const du = u1 - u2;
      const fN = (du / 1000) / kV;
      const alphaNcm = fN / (Math.PI * (d1 + d2)); // N/cm
      document.getElementById(`surf-p1-${idx}`).value = u1.toFixed(2);
      document.getElementById(`surf-p2-${idx}`).value = u2.toFixed(2);
      document.getElementById(`surf-du-${idx}`).value = du.toFixed(2);
      document.getElementById(`surf-f-${idx}`).value = fN.toFixed(5);
      document.getElementById(`surf-a-${idx}`).value = (alphaNcm * 1e4).toFixed(2);
      let cnt = 0;
      for (let i = 0; i < 5; i++) {
        if (document.getElementById(`surf-p1-${i}`)?.value && document.getElementById(`surf-p2-${i}`)?.value) cnt++;
      }
      state.pullCount = cnt;
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('surf-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        if (state.power) global.SudaLab.showToast('FD-NST-I 已通电预热完成，请挂砝码盘调零并清洗铝环！');
        syncUI(); notifyChange();
      });

      bind('surf-zero-btn', () => {
        if (!state.power) state.power = true;
        state.zeroed = true;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast('数字电压表已精确调零至 0.00 mV！');
        syncUI(); notifyChange();
      });

      bind('surf-clean-btn', () => {
        state.cleaned = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('铝质吊环已用酒精浸泡 25 s 并用蒸馏水冲洗洁净！');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-surf-mode]').forEach((b) => {
        b.addEventListener('click', () => {
          state.mode = b.getAttribute('data-surf-mode');
          state.autoPulling = false;
          if (state.mode === 'pull') updateStageHeight(10.0);
          global.SudaLab.playClick('toggle');
          syncUI(); notifyChange();
        });
      });

      bind('surf-add-w', () => {
        if (!state.power) state.power = true;
        if (state.calIdx >= CAL_WEIGHTS_G.length - 1) return;
        state.calBranch = 'load';
        state.calIdx++;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('surf-rem-w', () => {
        if (!state.power) state.power = true;
        if (state.calIdx <= 0) return;
        state.calBranch = 'unload';
        state.calIdx--;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      const stSl = document.getElementById('surf-stage-slider');
      if (stSl) stSl.addEventListener('input', () => {
        state.autoPulling = false;
        updateStageHeight(parseFloat(stSl.value));
        syncUI();
      });

      bind('surf-dip-btn', () => {
        state.mode = 'pull';
        state.autoPulling = false;
        updateStageHeight(10.0);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast('已升起升降台使铝环下沿完全浸没于蒸馏水中，准备缓慢下降拉膜！');
        syncUI(); notifyChange();
      });

      bind('surf-slow-pull-btn', () => {
        if (!state.power) state.power = true;
        if (!state.cleaned) state.cleaned = true;
        if (!state.zeroed) state.zeroed = true;
        state.mode = 'pull';
        updateStageHeight(9.2);
        state.autoPulling = true;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast('开始缓慢下降升降台：请观察环形液膜拉长及右侧电压曲线先升高至 U₁ 再骤降至 U₂！');
        syncUI(); notifyChange();
      });

      bind('surf-fill-calib', () => {
        state.power = true; state.zeroed = true; state.cleaned = true;
        const d1Avg = D1_SAMPLES_CM.reduce((a, b) => a + b, 0) / D1_SAMPLES_CM.length;
        const d2Avg = D2_SAMPLES_CM.reduce((a, b) => a + b, 0) / D2_SAMPLES_CM.length;
        document.getElementById('surf-d1-in').value = d1Avg.toFixed(3);
        document.getElementById('surf-d2-in').value = d2Avg.toFixed(3);

        const Umean = [];
        CAL_WEIGHTS_G.forEach((m, i) => {
          const base = TRUE_K_MV_N * (m * 1e-3 * G_LOCAL);
          const ul = base + (i === 0 ? 0 : -0.07 + ((i % 2) ? 0.03 : -0.02));
          const uu = base + (i === 0 ? 0 : 0.08 - ((i % 2) ? 0.02 : -0.03));
          const um = (ul + uu) / 2;
          document.getElementById(`surf-cl-${i}`).value = ul.toFixed(2);
          document.getElementById(`surf-cu-${i}`).value = uu.toFixed(2);
          document.getElementById(`surf-cm-${i}`).value = um.toFixed(2);
          Umean.push(um);
        });
        // 课件 P14 逐差法: ΔU = (1/9)[(U3-U0)+(U4-U1)+(U5-U2)] -> 对应 m = 0.5 g
        const dU_mV = ((Umean[3] - Umean[0]) + (Umean[4] - Umean[1]) + (Umean[5] - Umean[2])) / 9.0;
        const k_VN = (dU_mV / 1000) / (0.5e-3 * G_LOCAL);
        document.getElementById('surf-k-out').value = k_VN.toFixed(3);
        state.calibDone = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`定标完成！逐差 ΔU = ${dU_mV.toFixed(2)} mV / 0.5g → 灵敏度 k = ${k_VN.toFixed(3)} V/N！`);
        syncUI(); notifyChange();
      });

      bind('surf-cap-pull', () => {
        if (state.lastU1 <= 0) {
          global.SudaLab.showToast('请先在拉脱模式下完成一次液膜拉断后再记录！');
          return;
        }
        for (let i = 0; i < 5; i++) {
          if (!document.getElementById(`surf-p1-${i}`)?.value) {
            fillPullRow(i, state.lastU1, state.lastU2);
            global.SudaLab.playClick('detent');
            global.SudaLab.showToast(`已填入第 ${i + 1} 次拉脱数据！`);
            notifyChange();
            return;
          }
        }
        global.SudaLab.showToast('表三 5 次拉脱数据已填满！');
      });

      bind('surf-fill-pull', () => {
        state.power = true; state.zeroed = true; state.cleaned = true;
        if (!state.calibDone) document.getElementById('surf-fill-calib')?.click();
        const u2Base = getRingWeightMv();
        const dUBase = getMaxSurfaceMv();
        const jits = [0.18, -0.14, 0.09, -0.21, 0.12];
        jits.forEach((j, i) => {
          const u2 = u2Base + j * 0.2;
          const u1 = u2 + dUBase + j;
          fillPullRow(i, u1, u2);
          if (i === 4) { state.lastU1 = +u1.toFixed(2); state.lastU2 = +u2.toFixed(2); }
        });
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 5 次洁净铝环拉脱法测量，点击下方按钮验算表面张力系数 α！');
        syncUI(); notifyChange();
      });

      bind('surf-check-btn', () => {
        const kV = parseFloat(document.getElementById('surf-k-out')?.value);
        const d1 = parseFloat(document.getElementById('surf-d1-in')?.value);
        const d2 = parseFloat(document.getElementById('surf-d2-in')?.value);
        const alphas = [];
        for (let i = 0; i < 5; i++) {
          const u1 = parseFloat(document.getElementById(`surf-p1-${i}`)?.value);
          const u2 = parseFloat(document.getElementById(`surf-p2-${i}`)?.value);
          if (!isNaN(u1) && !isNaN(u2) && !isNaN(kV) && !isNaN(d1) && !isNaN(d2)) {
            fillPullRow(i, u1, u2);
            const fN = ((u1 - u2) / 1000) / kV;
            alphas.push(fN / (Math.PI * (d1 + d2) * 1e-2)); // N/m
          }
        }
        const fb = document.getElementById('surf-feedback');
        if (isNaN(kV) || alphas.length < 3) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先完成表二传感器定标求 k，并完成至少 3~5 次表三拉脱测量！</div>`;
          notifyChange();
          return;
        }
        const aAvg = alphas.reduce((a, b) => a + b, 0) / alphas.length;
        document.getElementById('surf-alpha-out').value = aAvg.toFixed(4);
        const okK = Math.abs(kV - 3.0) < 0.15;
        const okA = Math.abs(aAvg - TRUE_ALPHA_NM) < 0.004;
        state.reportPassed = okK && okA;
        if (fb) {
          fb.innerHTML = state.reportPassed
            ? `<div class="fb-item ok">🎉 全部验算通过！传感器灵敏度 k = ${kV.toFixed(3)} V/N，20.0 °C 纯水表面张力系数 α = ${aAvg.toFixed(4)} N/m = ${(aAvg * 100).toFixed(2)}×10⁻⁴ N/cm（理论 0.0728 N/m，偏差 ${(Math.abs(aAvg - TRUE_ALPHA_NM) / TRUE_ALPHA_NM * 100).toFixed(2)}%）！</div>`
            : `<div class="fb-item warn">测得 α = ${aAvg.toFixed(4)} N/m 偏离纯水标准值 (0.0728 N/m)，请确认铝环是否已酒精清洗洁净并已正确定标调零！</div>`;
        }
        notifyChange();
      });

      bind('surf-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 液体表面张力系数的测定 (MC-10)`,
          `- 仪器：FD-NST-I 型液体表面张力系数测定仪（硅压阻力敏传感器、铝环）`,
          `- 铝环直径：d₁ = ${g('surf-d1-in')} cm，d₂ = ${g('surf-d2-in')} cm`,
          `- 传感器逐差定标灵敏度：k = ${g('surf-k-out')} V/N`,
          `- 蒸馏水表面张力系数均值：α = ${g('surf-alpha-out')} N/m`,
          ``,
          `| 次数 | Uᵢ(断前)/mV | Uᵢ'(断后)/mV | ΔU/mV | f/N | α/(10⁻⁴ N/cm) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...[0, 1, 2, 3, 4].map((i) => `| ${i + 1} | ${g(`surf-p1-${i}`)} | ${g(`surf-p2-${i}`)} | ${g(`surf-du-${i}`)} | ${g(`surf-f-${i}`)} | ${g(`surf-a-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pb = document.getElementById('surf-pwr-btn');
      if (pb) { pb.textContent = state.power ? '开机预热：已就绪' : '开机预热：关'; pb.classList.toggle('btn-primary', state.power); }
      const zb = document.getElementById('surf-zero-btn');
      if (zb) { zb.textContent = state.zeroed ? '已调零 ✓' : '调零旋钮'; zb.classList.toggle('btn-primary', state.zeroed); }
      const cb = document.getElementById('surf-clean-btn');
      if (cb) { cb.textContent = state.cleaned ? '铝环洁净 ✓' : '酒精清洗铝环'; cb.classList.toggle('btn-primary', state.cleaned); }
      document.querySelectorAll('[data-surf-mode]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-surf-mode') === state.mode);
      });
      const calBox = document.getElementById('surf-calib-ctrl');
      const pulBox = document.getElementById('surf-pull-ctrl');
      if (calBox) calBox.style.display = state.mode === 'calib' ? 'block' : 'none';
      if (pulBox) pulBox.style.display = state.mode === 'pull' ? 'block' : 'none';
      const cw = document.getElementById('surf-calw-val');
      if (cw) cw.textContent = `${CAL_WEIGHTS_G[state.calIdx].toFixed(1)} g (${state.calBranch === 'load' ? '增重' : '减重'})`;
      const sv = document.getElementById('surf-stage-val');
      if (sv) sv.textContent = `${state.stageMm.toFixed(1)} mm`;
      const ss = document.getElementById('surf-stage-slider');
      if (ss) ss.value = String(state.stageMm);

      const vLed = document.getElementById('surf-volt-led');
      const pLed = document.getElementById('surf-peak-led');
      const aLed = document.getElementById('surf-after-led');
      if (vLed) { vLed.classList.toggle('off', !state.power); vLed.textContent = state.power ? `${state.dispMv.toFixed(2)} mV` : '---'; }
      if (pLed) { pLed.classList.toggle('off', state.lastU1 <= 0); pLed.textContent = state.lastU1 > 0 ? `${state.lastU1.toFixed(2)} mV` : '---'; }
      if (aLed) { aLed.classList.toggle('off', state.lastU2 <= 0); aLed.textContent = state.lastU2 > 0 ? `${state.lastU2.toFixed(2)} mV` : '---'; }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《液体表面张力系数的测定》操作进度';
      const steps = [
        {
          id: 'surf-1', title: '开机预热 FD-NST-I，调零并酒精清洗铝环', slideRef: 'P14, P19',
          desc: '打开仪器电源预热，点击「调零旋钮」将电压表归零，并用酒精浸泡+蒸馏水冲洗金属铝环消除油污。',
          targets: ['#surf-pwr-btn', '#surf-zero-btn', '#surf-clean-btn'],
          checks: () => [{ text: '已完成开机预热、电表调零与铝环清洁', met: state.power && state.zeroed && state.cleaned }]
        },
        {
          id: 'surf-2', title: '定标模式下逐次增减 0.5 g 砝码 (0~3.0 g)，逐差求 k', slideRef: 'P14, P17',
          desc: '体验加减 0.5 g 砝码观察悬臂弯曲与电压线性升高，在报告表一/表二完成传感器灵敏度 k 定标。',
          targets: ['#surf-add-w', '#tab-btn-report'],
          checks: () => [{ text: '完成硅压阻力敏传感器定标灵敏度 k', met: state.calibDone }]
        },
        {
          id: 'surf-3', title: '切换拉脱模式，缓慢旋降升降台观测液膜拉断', slideRef: 'P15, P19',
          desc: '切至「拉脱法测水表面张力」，点「缓慢旋降自动拉脱」观察环形液膜拉长及右侧电压曲线先升至 U₁ 再骤降至 U₂！',
          targets: ['[data-surf-mode="pull"]', '#surf-slow-pull-btn'],
          checks: () => [{ text: '已观测到完整的液膜拉长与拉断压降 (U₁ → U₂)', met: state.lastU1 > 0 }]
        },
        {
          id: 'surf-4', title: '完成 5 次拉脱数据采集并核对表面张力系数 α', slideRef: 'P12, P17',
          desc: '在报告表三填齐 5 次拉脱数据并点击「验算灵敏度 k 与表面张力 α」，与 20 °C 纯水理论值 0.0728 N/m 核对。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '传感器灵敏度 k 与纯水 α 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '液体表面张力系数的测定', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `表面张力演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#surf-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#surf-pwr-btn', runId, null, 500);
          if (!state.zeroed) await demo._clickEl('#surf-zero-btn', runId, null, 500);
          if (!state.cleaned) await demo._clickEl('#surf-clean-btn', runId, null, 550);
        } else if (idx === 1) {
          state.power = true; state.zeroed = true; state.mode = 'calib'; syncUI();
          await demo._clickEl('#surf-add-w', runId, null, 450);
          await demo._clickEl('#surf-add-w', runId, null, 450);
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          await demo._clickEl('#surf-fill-calib', runId, null, 750);
        } else if (idx === 2) {
          state.power = true; state.zeroed = true; state.cleaned = true; syncUI();
          await demo._clickEl('[data-surf-mode="pull"]', runId, null, 500);
          await demo._clickEl('#surf-slow-pull-btn', runId, null, 3400);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          if (state.pullCount < 5) await demo._clickEl('#surf-fill-pull', runId, null, 750);
          await demo._clickEl('#surf-check-btn', runId, null, 800);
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
        stepPhysics(dt);
        if (state.power) {
          const vLed = document.getElementById('surf-volt-led');
          if (vLed) vLed.textContent = `${state.dispMv.toFixed(2)} mV`;
          if (state.autoPulling) {
            const sv = document.getElementById('surf-stage-val');
            const ss = document.getElementById('surf-stage-slider');
            if (sv) sv.textContent = `${state.stageMm.toFixed(1)} mm`;
            if (ss) ss.value = String(state.stageMm);
          }
        }
        renderCanvas();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.cleaned = false; state.zeroed = false;
        state.mode = 'calib'; state.calIdx = 0; state.calBranch = 'load';
        state.stageMm = 10.0; state.filmIntact = false; state.justSnapped = false;
        state.snapBurst = 0; state.lastU1 = 0; state.lastU2 = 0; state.autoPulling = false;
        state.dispMv = 0; state.uTrace = [];
        state.calibDone = false; state.pullCount = 0; state.reportPassed = false;
        ['d1-in', 'd2-in', 'k-out', 'alpha-out'].forEach((id) => { const el = document.getElementById(`surf-${id}`); if (el) el.value = ''; });
        for (let i = 0; i < CAL_WEIGHTS_G.length; i++) {
          ['cl', 'cu', 'cm'].forEach((p) => { const el = document.getElementById(`surf-${p}-${i}`); if (el) el.value = ''; });
        }
        for (let i = 0; i < 5; i++) {
          ['p1', 'p2', 'du', 'f', 'a'].forEach((p) => { const el = document.getElementById(`surf-${p}-${i}`); if (el) el.value = ''; });
        }
        const fb = document.getElementById('surf-feedback'); if (fb) fb.innerHTML = '';
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'FD-NST-I：已预热' : 'FD-NST-I：关' },
          p2: { cls: state.cleaned ? 'ok' : 'warn', text: state.cleaned ? '铝环：已酒精洗净' : '铝环：未清洗' },
          p3: { cls: 'ok', text: state.mode === 'calib' ? `定标 ${CAL_WEIGHTS_G[state.calIdx].toFixed(1)}g` : `U=${state.dispMv.toFixed(1)}mV` }
        };
      },
      getCaution() {
        if (state.mode === 'pull' && !state.cleaned) {
          return { text: '⚠ 课件 P19 注意事项第 2 条：铝环尚未用酒精浸泡并蒸馏水洗净，表面油污会导致测得的表面张力系数显著偏低！' };
        }
        return null;
      }
    };
  });
})(window);
