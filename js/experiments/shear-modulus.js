/* ==========================================================================
   实验 MC-09：切变模量的测量 (1:1 FD-CT-II 型切变模量与转动惯量实验仪)
   严格对照苏州大学杨俊义老师课件 P1~P21（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  const R1_SAMPLES_MM = [35.02, 34.98, 35.00, 35.02, 34.98]; // 内半径 R1 (平均 35.00 mm)
  const R2_SAMPLES_MM = [50.02, 49.98, 50.00, 50.02, 49.98]; // 外半径 R2 (平均 50.00 mm)

  global.SudaLab.registerPlugin('shear-modulus', function createShearModulusPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P9, P15, P18, P19 参数：
    // 钢丝切变模量公认值 G_公认 = 7.8 × 10¹⁰ N/m²
    const ACCEPTED_G = 7.8e10;    // N/m²
    const TRUE_G = 7.82e10;       // N/m² (实测模拟钢丝真值，E0 ≈ 0.26%)
    const WIRE_L_CM = 45.00;      // 钢丝 OO' 间距 L = 45.00 cm
    const WIRE_R_MM = 0.450;      // 钢丝半径 r = 0.450 mm (直径 0.900 mm)
    const RING_M_G = 480.0;       // 金属圆环质量 m = 480.0 g
    const RING_R1_MM = 35.00;     // 内半径 R1 = 35.00 mm
    const RING_R2_MM = 50.00;     // 外半径 R2 = 50.00 mm
    const RING_H_MM = 20.00;      // 高度 d = 20.00 mm
    const CLAW_I0 = 2.60e-4;      // 爪手自身转动惯量 I0 (kg·m²)
    const PRESET_COUNTS = 20;     // 设定计次 20 次 = 10 个周期 (课件 P15, P18)

    // 计算真值转动惯量与周期
    const RING_I1 = (RING_M_G * 1e-3) * (Math.pow(RING_R1_MM * 1e-3, 2) + Math.pow(RING_R2_MM * 1e-3, 2)) / 2; // 8.940e-4 kg·m²
    const RING_I2_VERT = (RING_M_G * 1e-3) * ((Math.pow(RING_R1_MM * 1e-3, 2) + Math.pow(RING_R2_MM * 1e-3, 2)) / 4 + Math.pow(RING_H_MM * 1e-3, 2) / 12);
    const D_TORSION = (Math.PI / 2) * TRUE_G * Math.pow(WIRE_R_MM * 1e-3, 4) / (WIRE_L_CM * 1e-2);

    const state = {
      power: false,
      loadMode: 'empty',   // 'empty' (空载 T0) | 'horiz' (水平圆环 T1) | 'vert' (垂直圆环 T2)
      magnetPol: 1,        // +1 正常触发霍尔开关, -1 磁极放反 (对应课件 P21 注意事项第6条!)
      oscillating: false,
      angleRad: 0,         // 当前扭角 φ (rad)
      omegaRad: 0,         // 角速度 dφ/dt
      prevAngle: 0,
      simTime: 0,
      // 数字式计数计时仪状态 (首周期延时: 第0次过零不计时，从第1个半周期脉冲起计至20次)
      counting: false,
      delayArmed: false,
      pulseCount: 0,
      timerSec: 0,
      halfPeriods: [],
      reviewIdx: -1,
      hallFlash: 0,
      // 手动秒表状态 (与霍尔开关计时仪对比)
      swRunning: false,
      swSec: 0,
      // 进度标志
      geomDone: false,
      t0Done: false,
      t1Done: false,
      reportPassed: false
    };

    let guideEngine = null;

    function getCurrentI(mode = state.loadMode) {
      if (mode === 'horiz') return CLAW_I0 + RING_I1;
      if (mode === 'vert') return CLAW_I0 + RING_I2_VERT;
      return CLAW_I0;
    }

    function getTruePeriod(mode = state.loadMode) {
      return 2 * Math.PI * Math.sqrt(getCurrentI(mode) / D_TORSION);
    }

    function stepPhysics(dt) {
      if (state.hallFlash > 0) state.hallFlash = Math.max(0, state.hallFlash - dt * 3.2);
      if (state.swRunning) state.swSec += dt;

      if (!state.oscillating) return;

      const T = getTruePeriod();
      const w0 = (2 * Math.PI) / T;
      const damp = 0.008; // 极弱空气阻尼
      const prevA = state.angleRad;
      // 半隐式欧拉步进 (拆分为 4 子步确保零点穿越精度)
      const sub = 4;
      const h = dt / sub;
      for (let s = 0; s < sub; s++) {
        const pA = state.angleRad;
        const acc = -w0 * w0 * state.angleRad - 2 * damp * w0 * state.omegaRad;
        state.omegaRad += acc * h;
        state.angleRad += state.omegaRad * h;
        state.simTime += h;
        if (state.counting) state.timerSec += h;

        // 过平衡位置 φ = 0 时，钕铁硼小磁钢靠近霍尔开关 (~8 mm) 触发脉冲
        if ((pA < 0 && state.angleRad >= 0) || (pA > 0 && state.angleRad <= 0)) {
          if (state.power && state.magnetPol > 0) {
            state.hallFlash = 1.0;
            if (state.delayArmed) {
              // 课件 P14 第4条：首周期延时，首次过零触发开始计数(此时显示0→开始计第1个半周期)
              state.delayArmed = false;
              state.counting = true;
              state.pulseCount = 0;
              state.timerSec = 0;
              state.halfPeriods = [];
            } else if (state.counting && state.pulseCount < PRESET_COUNTS) {
              state.pulseCount++;
              const prevTot = state.halfPeriods.reduce((a, b) => a + b, 0);
              state.halfPeriods.push(state.timerSec - prevTot);
              if (state.pulseCount >= PRESET_COUNTS) {
                state.counting = false;
                if (state.loadMode === 'empty') state.t0Done = true;
                if (state.loadMode === 'horiz') state.t1Done = true;
                global.SudaLab.playClick('success');
                global.SudaLab.showToast(`计时仪完成 20 次计次（10 周期）：总耗时 ${state.timerSec.toFixed(3)} s → T = ${(state.timerSec / 10).toFixed(4)} s！`);
                notifyChange();
              }
            }
          }
        }
      }
      state.prevAngle = prevA;
      // 振幅衰减极小则自动停摆
      if (Math.hypot(state.angleRad, state.omegaRad / w0) < 0.02) {
        state.oscillating = false;
        state.angleRad = 0;
        state.omegaRad = 0;
      }
    }

    function renderCanvas() {
      const c = document.getElementById('shr-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 460;
      const H = 196;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);

      const splitX = Math.round(W * 0.56);

      // ===== 左侧：FD-CT-II 扭摆侧视图 =====
      const cx = Math.round(splitX * 0.52);
      // 底座 ⑥ 与立柱
      ctx.fillStyle = '#334155';
      ctx.fillRect(24, 174, splitX - 48, 12);
      ctx.fillStyle = '#475569';
      ctx.fillRect(34, 16, 8, 158);
      ctx.fillRect(34, 16, cx - 20, 8);

      // 顶部扭动旋钮 ⑨ 与标志旋钮 ⑧
      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx - 10, 8, 20, 12);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(cx - 4, 24, 8, 8);

      // 细钢丝 ③ (L = 45.00 cm)
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, 32);
      ctx.lineTo(cx, 124);
      ctx.stroke();

      // 扭转指示螺旋纹理（表现钢丝受切应力扭转）
      const twistVis = state.angleRad * 8;
      ctx.strokeStyle = 'rgba(72, 229, 194, 0.55)';
      ctx.lineWidth = 1;
      for (let y = 44; y <= 114; y += 14) {
        const dx = Math.sin((y - 32) / 92 * Math.PI) * Math.min(6, Math.abs(twistVis)) * Math.sign(twistVis || 1);
        ctx.beginPath();
        ctx.moveTo(cx - dx, y);
        ctx.lineTo(cx + dx, y + 6);
        ctx.stroke();
      }

      // 底部爪手 ①（透视投影随 φ 旋转）
      const clawY = 136;
      const cosA = Math.cos(state.angleRad);
      const sinA = Math.sin(state.angleRad);
      const armW = 46 * Math.abs(cosA) + 12;

      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx - 7, 120, 14, 28);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx - armW, clawY);
      ctx.lineTo(cx + armW, clawY);
      ctx.stroke();
      // 爪手两端挡耳
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - armW - 3, clawY - 8, 5, 11);
      ctx.fillRect(cx + armW - 2, clawY - 8, 5, 11);

      // 环状刚体 ② (水平 / 垂直放置)
      if (state.loadMode === 'horiz') {
        // 水平圆环俯视椭圆投影
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.ellipse(cx, clawY - 8, 44, 10, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(cx, clawY - 8, 48, 12, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (state.loadMode === 'vert') {
        // 垂直圆环随 φ 旋转投影宽度
        const rx = Math.max(5, Math.abs(cosA) * 34);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.ellipse(cx, clawY - 28, rx, 30, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 钕铁硼小磁钢 ⑤ (随爪手旋转投影)
      const magX = cx - 44 * cosA;
      ctx.fillStyle = state.magnetPol > 0 ? '#ef4444' : '#3b82f6';
      ctx.fillRect(magX - 4, clawY + 2, 8, 6);

      // 立柱上的霍尔开关 ④ (距磁钢 ~8mm)
      const hallX = 48;
      const hallY = clawY + 5;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(42, hallY - 7, 18, 14);
      ctx.strokeStyle = '#64748b';
      ctx.strokeRect(42, hallY - 7, 18, 14);
      // 触发指示灯
      const ledOn = state.power && state.hallFlash > 0.1;
      ctx.fillStyle = ledOn ? '#42f59b' : '#334155';
      ctx.beginPath();
      ctx.arc(hallX + 3, hallY, 3.8, 0, Math.PI * 2);
      ctx.fill();
      if (ledOn) {
        ctx.fillStyle = 'rgba(66, 245, 155, 0.35)';
        ctx.beginPath();
        ctx.arc(hallX + 3, hallY, 10, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#9fb0c6';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`钢丝 L=${WIRE_L_CM.toFixed(1)}cm`, cx + 10, 62);
      ctx.fillText(`r=${WIRE_R_MM.toFixed(3)}mm`, cx + 10, 76);
      ctx.fillStyle = state.magnetPol > 0 ? '#7efad3' : '#f43f5e';
      ctx.fillText(state.magnetPol > 0 ? '霍尔开关 ④ (~8mm)' : '磁极反接 (无触发!)', 48, 166);

      // ===== 右侧：俯视扭转角 φ 与霍尔磁钢过零检测盘 =====
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(splitX, 8);
      ctx.lineTo(splitX, H - 8);
      ctx.stroke();

      const topCx = splitX + (W - splitX) / 2;
      const topCy = H / 2 + 8;
      const rad = Math.min((W - splitX) / 2 - 22, 66);

      ctx.fillStyle = '#9fb0c6';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('俯视扭摆角度 φ & 霍尔过零触发', topCx, 16);

      // 角度刻度圈
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(topCx, topCy, rad, 0, Math.PI * 2);
      ctx.stroke();
      // 平衡位置零线 (指向左侧霍尔传感器)
      ctx.strokeStyle = 'rgba(72, 229, 194, 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(topCx - rad - 8, topCy);
      ctx.lineTo(topCx + rad, topCy);
      ctx.stroke();
      ctx.setLineDash([]);

      // 固定霍尔探头在左侧 180° 处
      ctx.fillStyle = ledOn ? '#42f59b' : '#475569';
      ctx.fillRect(topCx - rad - 13, topCy - 6, 10, 12);

      // 旋转的圆环 (若已加载)
      if (state.loadMode === 'horiz') {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.arc(topCx, topCy, rad * 0.68, 0, Math.PI * 2);
        ctx.stroke();
      } else if (state.loadMode === 'vert') {
        ctx.save();
        ctx.translate(topCx, topCy);
        ctx.rotate(state.angleRad);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.75)';
        ctx.fillRect(-rad * 0.65, -5, rad * 1.3, 10);
        ctx.restore();
      }

      // 旋转爪手杆 + 钕铁硼磁钢
      ctx.save();
      ctx.translate(topCx, topCy);
      ctx.rotate(state.angleRad);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-rad * 0.85, 0);
      ctx.lineTo(rad * 0.85, 0);
      ctx.stroke();
      // 磁钢在左端 (-rad*0.85)
      ctx.fillStyle = state.magnetPol > 0 ? '#ef4444' : '#3b82f6';
      ctx.fillRect(-rad * 0.94, -5, 10, 10);
      ctx.restore();

      // 中心钢丝轴
      ctx.fillStyle = '#7efad3';
      ctx.beginPath();
      ctx.arc(topCx, topCy, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText(`φ = ${(state.angleRad * 180 / Math.PI).toFixed(1)}° · T理论 = ${getTruePeriod().toFixed(3)}s`, topCx, H - 6);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="shr-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-CT-II 型切变模量与转动惯量实验仪</span>
            <span class="hw-box-model">预置计次 20 次 (10 周期) · G = 8πLI₁ / [r⁴(T₁² - T₀²)] · 公认 7.8×10¹⁰ N/m²</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">霍尔计数计时仪 · 计次</div>
              <div class="led-display amber off" id="shr-cnt-led">00 / 20</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">计时仪总时间 (10T)</div>
              <div class="led-display off" id="shr-hall-led">000.00 s</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">手动秒表对比 (s)</div>
              <div class="led-display green" id="shr-sw-led">00.00 s</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:10px;">
            <canvas id="shr-canvas" height="196"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：计时仪与载荷切换 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:7px;">
                <button class="btn btn-sm" id="shr-pwr-btn">计时仪电源：关</button>
                <button class="btn btn-sm" id="shr-pol-btn">磁钢极性：正 (触发)</button>
                <button class="btn btn-sm" id="shr-review-btn">▼ 查半周期</button>
              </div>
              <div style="font-size:10.5px;font-weight:800;margin-bottom:4px;">爪手加载状态（课件 P12, P16）：</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="rc-preset-btn active" data-shr-load="empty">空载 (仅爪手 T₀)</button>
                <button class="rc-preset-btn" data-shr-load="horiz">水平圆环 (T₁)</button>
                <button class="rc-preset-btn" data-shr-load="vert">垂直圆环 (T₂)</button>
              </div>
            </div>

            <!-- 右：扭转起摆 + 计次复位 + 秒表 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:7px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm btn-primary" id="shr-twist-btn">扭转旋钮释放起摆</button>
                <button class="btn btn-sm btn-amber" id="shr-fast-btn">快进完成 20 次计次</button>
                <button class="btn btn-sm" id="shr-reset-cnt-btn">计时仪复位</button>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <button class="btn btn-sm" id="shr-sw-btn">秒表：开始</button>
                <button class="btn btn-sm" id="shr-sw-rst">秒表清零</button>
                <span id="shr-half-info" style="font-size:10.5px;font-family:var(--font-mono);color:#0f5c4e;">首周期延时待触发</span>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一：圆环尺寸与钢丝参数（课件 P18）</span>
            <button class="btn btn-sm" id="shr-fill-geom">测 m、L、r、R₁、R₂</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:11px;margin-bottom:6px;">
            <div>环质量 m/g：<input class="suda-input" id="shr-m-in" style="width:52px;" placeholder="480.0" /></div>
            <div>钢丝长 L/cm：<input class="suda-input" id="shr-L-in" style="width:50px;" placeholder="45.00" /></div>
            <div>钢丝 r/mm：<input class="suda-input" id="shr-r-in" style="width:50px;" placeholder="0.450" /></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11px;">
            <div>圆环内半径 R₁/mm (5次均值)：<input class="suda-input" id="shr-R1-in" style="width:54px;" placeholder="35.00" /></div>
            <div>圆环外半径 R₂/mm (5次均值)：<input class="suda-input" id="shr-R2-in" style="width:54px;" placeholder="50.00" /></div>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>表二 &amp; 表三：空载 T₀ 与加载水平环 T₁（20次=10周期 · P18）</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-sm" id="shr-cap-cur">记当前 10T</button>
              <button class="btn btn-sm btn-primary" id="shr-cap-all">一键采全 5 组</button>
            </div>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>状态 (10T/s)</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5</th><th>均周期 T/s</th></tr></thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">空载·计时仪</td>
                  ${[0, 1, 2, 3, 4].map((i) => `<td><input class="suda-input" id="shr-t0h-${i}" style="width:42px;" /></td>`).join('')}
                  <td><input class="suda-input" id="shr-T0-avg" style="width:48px;" readonly /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">空载·秒表</td>
                  ${[0, 1, 2, 3, 4].map((i) => `<td><input class="suda-input" id="shr-t0s-${i}" style="width:42px;" /></td>`).join('')}
                  <td class="readonly-cell" id="shr-T0s-avg">—</td>
                </tr>
                <tr>
                  <td class="readonly-cell">水平环·计时仪</td>
                  ${[0, 1, 2, 3, 4].map((i) => `<td><input class="suda-input" id="shr-t1h-${i}" style="width:42px;" /></td>`).join('')}
                  <td><input class="suda-input" id="shr-T1-avg" style="width:48px;" readonly /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">水平环·秒表</td>
                  ${[0, 1, 2, 3, 4].map((i) => `<td><input class="suda-input" id="shr-t1s-${i}" style="width:42px;" /></td>`).join('')}
                  <td class="readonly-cell" id="shr-T1s-avg">—</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:7px;">
            <div class="formula-note" style="margin:0;">I₁ (10⁻⁴ kg·m²)：<input class="suda-input" id="shr-i1-out" style="width:52px;" placeholder="8.94" /></div>
            <div class="formula-note" style="margin:0;">G (10¹⁰ N/m²)：<input class="suda-input" id="shr-g-out" style="width:52px;" placeholder="7.82" /></div>
            <div class="formula-note" style="margin:0;">相对误差 E₀ (%)：<input class="suda-input" id="shr-err-out" style="width:48px;" placeholder="0.3" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="shr-check-btn" style="flex:1;">计算切变模量 G 并核对 E₀</button>
          <button class="btn" id="shr-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="shr-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《切变模量的测量》核心公式与注意事项（课件 P6–P21）</h4>
        <ul>
          <li><strong>扭转系数与扭摆周期</strong>：半径 r、长 L 的细钢丝扭转系数 <strong>D = (π/2) G r⁴ / L</strong>，扭摆自由振动周期 <strong>T = 2π √(I / D)</strong>。</li>
          <li><strong>消去爪手未知转动惯量 I₀</strong>：空载周期 T₀ = 2π √(I₀ / D)，平放圆环（转动惯量 <strong>I₁ = m(R₁² + R₂²) / 2</strong>）周期 T₁ = 2π √((I₀ + I₁) / D)，联立消去 I₀ 得：<strong>G = 8π L I₁ / [r⁴ (T₁² - T₀²)]</strong>。</li>
          <li><strong>相对百分误差（P19）</strong>：<strong>E₀ = |G<sub>公认</sub> - G<sub>测量</sub>| / G<sub>公认</sub> × 100%</strong>，钢丝切变模量公认值 <strong>7.8 × 10¹⁰ N/m²</strong>。</li>
          <li><strong>注意事项（P21）</strong>：磁钢与霍尔开关最佳间距约 8 mm；扭摆不可左右/前后晃动；切勿托起爪手突然放下以免拉断钢丝；若磁钢靠近霍尔开关灯不亮，说明磁极放反，取下调转方向即可。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function recalcTableAvgs() {
      const avgRow = (prefix) => {
        const vals = [];
        for (let i = 0; i < 5; i++) {
          const v = parseFloat(document.getElementById(`${prefix}-${i}`)?.value);
          if (!isNaN(v)) vals.push(v);
        }
        return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length) / 10 : NaN;
      };
      const t0h = avgRow('shr-t0h');
      const t0s = avgRow('shr-t0s');
      const t1h = avgRow('shr-t1h');
      const t1s = avgRow('shr-t1s');
      if (!isNaN(t0h)) document.getElementById('shr-T0-avg').value = t0h.toFixed(4);
      if (!isNaN(t0s)) document.getElementById('shr-T0s-avg').textContent = t0s.toFixed(3);
      if (!isNaN(t1h)) document.getElementById('shr-T1-avg').value = t1h.toFixed(4);
      if (!isNaN(t1s)) document.getElementById('shr-T1s-avg').textContent = t1s.toFixed(3);
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('shr-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      bind('shr-pol-btn', () => {
        state.magnetPol *= -1;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast(state.magnetPol > 0 ? '磁钢磁极方向正确，靠近霍尔开关可正常触发计数！' : '已模拟磁极放反：霍尔开关无触发信号！');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-shr-load]').forEach((b) => {
        b.addEventListener('click', () => {
          state.loadMode = b.getAttribute('data-shr-load');
          state.oscillating = false;
          state.angleRad = 0; state.omegaRad = 0;
          state.counting = false; state.delayArmed = false; state.pulseCount = 0; state.timerSec = 0;
          global.SudaLab.playClick('detent');
          syncUI(); notifyChange();
        });
      });

      bind('shr-twist-btn', () => {
        if (!state.power) state.power = true;
        state.angleRad = 0.85; // 轻扭约 48° 后松手起摆
        state.omegaRad = 0;
        state.oscillating = true;
        state.counting = false;
        state.delayArmed = true; // 首周期延时武装
        state.pulseCount = 0;
        state.timerSec = 0;
        state.halfPeriods = [];
        state.reviewIdx = -1;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast('已扭转释放爪手开始纯扭转自由振动，霍尔计时仪进入首周期延时待触发！');
        syncUI(); notifyChange();
      });

      bind('shr-fast-btn', () => {
        if (!state.power) state.power = true;
        if (state.magnetPol < 0) {
          global.SudaLab.showToast('磁钢极性放反导致霍尔开关无法触发！请先点击「磁钢极性」翻转。');
          return;
        }
        const T = getTruePeriod();
        state.oscillating = true;
        state.angleRad = 0.65; state.omegaRad = 0;
        state.delayArmed = false;
        state.counting = false;
        state.pulseCount = PRESET_COUNTS;
        state.halfPeriods = Array.from({ length: PRESET_COUNTS }, (_, i) => +(T / 2 + ((i % 2 === 0 ? 1 : -1) * 0.0006)).toFixed(4));
        state.timerSec = state.halfPeriods.reduce((a, b) => a + b, 0);
        if (state.loadMode === 'empty') state.t0Done = true;
        if (state.loadMode === 'horiz') state.t1Done = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`快进完成 20 次计次 (10T)：${state.timerSec.toFixed(3)} s → T = ${(state.timerSec / 10).toFixed(4)} s`);
        syncUI(); notifyChange();
      });

      bind('shr-reset-cnt-btn', () => {
        state.counting = false;
        state.delayArmed = state.oscillating;
        state.pulseCount = 0; state.timerSec = 0; state.halfPeriods = []; state.reviewIdx = -1;
        global.SudaLab.playClick('key');
        syncUI(); notifyChange();
      });

      bind('shr-review-btn', () => {
        if (!state.halfPeriods.length) {
          global.SudaLab.showToast('尚无半周期计数记录，请先起摆完成计次！');
          return;
        }
        state.reviewIdx = (state.reviewIdx + 1) % state.halfPeriods.length;
        const hp = state.halfPeriods[state.reviewIdx];
        document.getElementById('shr-half-info').textContent = `第 ${state.reviewIdx + 1} 半周期 = ${hp.toFixed(4)} s`;
        global.SudaLab.playClick('detent');
      });

      bind('shr-sw-btn', () => {
        state.swRunning = !state.swRunning;
        global.SudaLab.playClick('key');
        syncUI();
      });
      bind('shr-sw-rst', () => {
        state.swRunning = false; state.swSec = 0;
        global.SudaLab.playClick('key');
        syncUI();
      });

      bind('shr-fill-geom', () => {
        const r1 = R1_SAMPLES_MM.reduce((a, b) => a + b, 0) / R1_SAMPLES_MM.length;
        const r2 = R2_SAMPLES_MM.reduce((a, b) => a + b, 0) / R2_SAMPLES_MM.length;
        document.getElementById('shr-m-in').value = RING_M_G.toFixed(1);
        document.getElementById('shr-L-in').value = WIRE_L_CM.toFixed(2);
        document.getElementById('shr-r-in').value = WIRE_R_MM.toFixed(3);
        document.getElementById('shr-R1-in').value = r1.toFixed(2);
        document.getElementById('shr-R2-in').value = r2.toFixed(2);
        state.geomDone = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已测得 m=${RING_M_G}g, L=${WIRE_L_CM}cm, r=${WIRE_R_MM}mm, R₁=${r1.toFixed(2)}mm, R₂=${r2.toFixed(2)}mm！`);
        notifyChange();
      });

      bind('shr-cap-cur', () => {
        if (state.pulseCount < PRESET_COUNTS) {
          global.SudaLab.showToast('请先完成 20 次计次（或点「快进完成 20 次计次」）再填入表格！');
          return;
        }
        const prefix = state.loadMode === 'empty' ? 'shr-t0h' : (state.loadMode === 'horiz' ? 'shr-t1h' : null);
        if (!prefix) {
          global.SudaLab.showToast(`垂直圆环 10T₂ = ${state.timerSec.toFixed(3)} s → T₂ = ${(state.timerSec / 10).toFixed(4)} s（验证平行轴/垂直轴转动惯量变化）`);
          return;
        }
        for (let i = 0; i < 5; i++) {
          const el = document.getElementById(`${prefix}-${i}`);
          if (el && !el.value) {
            el.value = state.timerSec.toFixed(3);
            break;
          }
        }
        recalcTableAvgs();
        global.SudaLab.playClick('detent');
        notifyChange();
      });

      bind('shr-cap-all', () => {
        state.power = true;
        if (!state.geomDone) document.getElementById('shr-fill-geom')?.click();
        const T0 = getTruePeriod('empty');
        const T1 = getTruePeriod('horiz');
        const jitH = [0.004, -0.003, 0.002, -0.005, 0.002];
        const jitS = [0.14, -0.11, 0.08, -0.15, 0.09]; // 手动秒表反应时间误差略大
        for (let i = 0; i < 5; i++) {
          document.getElementById(`shr-t0h-${i}`).value = (10 * T0 + jitH[i]).toFixed(3);
          document.getElementById(`shr-t0s-${i}`).value = (10 * T0 + jitS[i]).toFixed(2);
          document.getElementById(`shr-t1h-${i}`).value = (10 * T1 + jitH[i] * 1.5).toFixed(3);
          document.getElementById(`shr-t1s-${i}`).value = (10 * T1 + jitS[i] * 1.2).toFixed(2);
        }
        recalcTableAvgs();
        state.t0Done = true; state.t1Done = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成空载 (T₀) 与加载水平圆环 (T₁) 全部 5 组霍尔计时仪 + 秒表对比数据采集！');
        syncUI(); notifyChange();
      });

      bind('shr-check-btn', () => {
        recalcTableAvgs();
        const mKg = parseFloat(document.getElementById('shr-m-in')?.value) * 1e-3;
        const Lm = parseFloat(document.getElementById('shr-L-in')?.value) * 1e-2;
        const rm = parseFloat(document.getElementById('shr-r-in')?.value) * 1e-3;
        const r1m = parseFloat(document.getElementById('shr-R1-in')?.value) * 1e-3;
        const r2m = parseFloat(document.getElementById('shr-R2-in')?.value) * 1e-3;
        const T0 = parseFloat(document.getElementById('shr-T0-avg')?.value);
        const T1 = parseFloat(document.getElementById('shr-T1-avg')?.value);
        const fb = document.getElementById('shr-feedback');
        if ([mKg, Lm, rm, r1m, r2m, T0, T1].some((v) => isNaN(v)) || T1 <= T0) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先测完圆环/钢丝参数及空载 T₀、加载水平环 T₁ 数据后再核对！</div>`;
          notifyChange();
          return;
        }
        const I1 = mKg * (r1m * r1m + r2m * r2m) / 2;
        const G_calc = (8 * Math.PI * Lm * I1) / (Math.pow(rm, 4) * (T1 * T1 - T0 * T0));
        const E0_pct = Math.abs(ACCEPTED_G - G_calc) / ACCEPTED_G * 100;

        document.getElementById('shr-i1-out').value = (I1 * 1e4).toFixed(2);
        document.getElementById('shr-g-out').value = (G_calc / 1e10).toFixed(2);
        document.getElementById('shr-err-out').value = E0_pct.toFixed(2);

        const ok = E0_pct < 5.0;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 切变模量核对通过！圆环 I₁ = ${(I1 * 1e4).toFixed(2)}×10⁻⁴ kg·m²，钢丝切变模量 G = ${(G_calc / 1e10).toFixed(2)}×10¹⁰ N/m²（公认 7.8×10¹⁰ N/m²，相对误差 E₀ = ${E0_pct.toFixed(2)}%）！</div>`
            : `<div class="fb-item warn">计算得 G = ${(G_calc / 1e10).toFixed(2)}×10¹⁰ N/m²，相对误差 E₀ = ${E0_pct.toFixed(2)}% 偏大，请检查周期数据。</div>`;
        }
        notifyChange();
      });

      bind('shr-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 切变模量的测量 (MC-09)`,
          `- 仪器：FD-CT-II 型切变模量与转动惯量实验仪（霍尔开关预置计次 20 次 = 10 周期）`,
          `- 几何与质量：m = ${g('shr-m-in')} g，L = ${g('shr-L-in')} cm，r = ${g('shr-r-in')} mm，R₁ = ${g('shr-R1-in')} mm，R₂ = ${g('shr-R2-in')} mm`,
          `- 周期均值：T₀ = ${g('shr-T0-avg')} s，T₁ = ${g('shr-T1-avg')} s`,
          `- 计算结果：I₁ = ${g('shr-i1-out')}×10⁻⁴ kg·m²，G = ${g('shr-g-out')}×10¹⁰ N/m²，相对误差 E₀ = ${g('shr-err-out')}%（公认 7.8×10¹⁰ N/m²）`
        ].join('\n'));
      });
    }

    function syncUI() {
      const pb = document.getElementById('shr-pwr-btn');
      if (pb) { pb.textContent = state.power ? '计时仪电源：开' : '计时仪电源：关'; pb.classList.toggle('btn-primary', state.power); }
      const pol = document.getElementById('shr-pol-btn');
      if (pol) { pol.textContent = state.magnetPol > 0 ? '磁钢极性：正 (触发)' : '磁钢极性：反 (不触发)'; pol.classList.toggle('btn-amber', state.magnetPol < 0); }
      document.querySelectorAll('[data-shr-load]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-shr-load') === state.loadMode);
      });
      const cLed = document.getElementById('shr-cnt-led');
      if (cLed) { cLed.classList.toggle('off', !state.power); cLed.textContent = state.power ? `${String(state.pulseCount).padStart(2, '0')} / ${PRESET_COUNTS}` : '-- / 20'; }
      const hLed = document.getElementById('shr-hall-led');
      if (hLed) { hLed.classList.toggle('off', !state.power); hLed.textContent = state.power ? `${state.timerSec.toFixed(2)} s` : '---'; }
      const sLed = document.getElementById('shr-sw-led');
      if (sLed) sLed.textContent = `${state.swSec.toFixed(2)} s`;
      const swb = document.getElementById('shr-sw-btn');
      if (swb) { swb.textContent = state.swRunning ? '秒表：停止' : '秒表：开始'; swb.classList.toggle('btn-amber', state.swRunning); }
      const hi = document.getElementById('shr-half-info');
      if (hi && state.reviewIdx < 0) {
        hi.textContent = state.counting ? '正在霍尔自动计次中...' : (state.pulseCount >= PRESET_COUNTS ? `已完成 10T = ${state.timerSec.toFixed(3)}s` : '首周期延时待触发');
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《切变模量的测量》操作进度';
      const steps = [
        {
          id: 'shr-1', title: '开启 FD-CT-II 电源，测圆环质量、内外半径与钢丝尺寸', slideRef: 'P15, P18',
          desc: '打开数字式计数计时仪电源，测量金属圆环质量 m、内外半径 R₁/R₂ 与钢丝长度 L、半径 r。',
          targets: ['#shr-pwr-btn', '#tab-btn-report'],
          checks: () => [{ text: '计时仪通电且完成表一尺寸参数测量', met: state.power && state.geomDone }]
        },
        {
          id: 'shr-2', title: '空载扭转释放爪手，用霍尔开关测 20 次计次 (10T₀)', slideRef: 'P14-15',
          desc: '保持「空载 (仅爪手)」，点击「扭转旋钮释放起摆」观察磁钢过零触发绿灯，完成 20 次计次 (可点快进)。',
          targets: ['#shr-twist-btn', '#shr-fast-btn'],
          checks: () => [{ text: '完成空载 20 次计次 (10T₀) 测量', met: state.t0Done }]
        },
        {
          id: 'shr-3', title: '将金属圆环水平放置于爪手，测加载周期 T₁', slideRef: 'P16, P18',
          desc: '切换至「水平圆环 (T₁)」释放扭摆观察周期显著变长，在报告表采集 5 组霍尔计时与秒表对比数据。',
          targets: ['[data-shr-load="horiz"]', '#tab-btn-report'],
          checks: () => [{ text: '完成加载水平圆环周期 T₁ 测量', met: state.t1Done }]
        },
        {
          id: 'shr-4', title: '计算圆环 I₁、切变模量 G 与相对误差 E₀ 并核对', slideRef: 'P19',
          desc: '在报告栏核对 G = 8πLI₁/[r⁴(T₁²-T₀²)] 与公认值 7.8×10¹⁰ N/m² 的相对误差 E₀。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '切变模量 G 与相对误差 E₀ 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '切变模量的测量', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `切变模量演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#shr-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#shr-pwr-btn', runId, null, 550);
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          await demo._clickEl('#shr-fill-geom', runId, null, 700);
        } else if (idx === 1) {
          state.power = true; state.loadMode = 'empty'; syncUI();
          await demo._clickEl('#shr-twist-btn', runId, null, 1100);
          await demo._clickEl('#shr-fast-btn', runId, null, 800);
        } else if (idx === 2) {
          state.power = true; syncUI();
          await demo._clickEl('[data-shr-load="horiz"]', runId, null, 550);
          await demo._clickEl('#shr-twist-btn', runId, null, 1000);
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          await demo._clickEl('#shr-cap-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          if (!state.t1Done) await demo._clickEl('#shr-cap-all', runId, null, 700);
          await demo._clickEl('#shr-check-btn', runId, null, 800);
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
          const cLed = document.getElementById('shr-cnt-led');
          const hLed = document.getElementById('shr-hall-led');
          if (cLed) cLed.textContent = `${String(state.pulseCount).padStart(2, '0')} / ${PRESET_COUNTS}`;
          if (hLed) hLed.textContent = `${state.timerSec.toFixed(2)} s`;
        }
        if (state.swRunning) {
          const sLed = document.getElementById('shr-sw-led');
          if (sLed) sLed.textContent = `${state.swSec.toFixed(2)} s`;
        }
        renderCanvas();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.loadMode = 'empty'; state.magnetPol = 1;
        state.oscillating = false; state.angleRad = 0; state.omegaRad = 0;
        state.counting = false; state.delayArmed = false; state.pulseCount = 0;
        state.timerSec = 0; state.halfPeriods = []; state.reviewIdx = -1;
        state.swRunning = false; state.swSec = 0;
        state.geomDone = false; state.t0Done = false; state.t1Done = false; state.reportPassed = false;
        ['m-in', 'L-in', 'r-in', 'R1-in', 'R2-in', 'T0-avg', 'T1-avg', 'i1-out', 'g-out', 'err-out'].forEach((id) => {
          const el = document.getElementById(`shr-${id}`); if (el) el.value = '';
        });
        for (let i = 0; i < 5; i++) {
          ['t0h', 't0s', 't1h', 't1s'].forEach((p) => { const el = document.getElementById(`shr-${p}-${i}`); if (el) el.value = ''; });
        }
        const fb = document.getElementById('shr-feedback'); if (fb) fb.innerHTML = '';
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'FD-CT-II：通电' : 'FD-CT-II：关' },
          p2: { cls: 'ok', text: state.loadMode === 'empty' ? '空载爪手 (T₀)' : (state.loadMode === 'horiz' ? '水平圆环 (T₁)' : '垂直圆环 (T₂)') },
          p3: { cls: state.magnetPol < 0 ? 'danger' : 'ok', text: state.magnetPol < 0 ? '磁极反接!' : `计次 ${state.pulseCount}/20 · ${state.timerSec.toFixed(2)}s` }
        };
      },
      getCaution() {
        if (state.magnetPol < 0) {
          return { text: '⚠ 课件 P21 注意事项第 6 条：磁钢靠近霍尔开关时触发指示灯无反应，说明钕铁硼磁钢磁极放反了，请点击「磁钢极性」取下换个方向！' };
        }
        return null;
      }
    };
  });
})(window);
