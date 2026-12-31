/* ==========================================================================
   实验 MC-11：用落球法测液体的黏度 (1:1 FD-VM-II 型落球法液体黏滞系数测定仪)
   严格对照苏州大学国家级物理实验示范中心课件 P1~P19（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  // 6 颗清洗编号小钢球的真实直径 (mm) 与千分尺初始读数 d0 = +0.012 mm (课件 P13, P16)
  const MICROMETER_D0 = 0.012;
  const BALL_DIAM_MM = [2.004, 1.996, 2.002, 1.998, 2.006, 1.994]; // 平均 2.000 mm

  global.SudaLab.registerPlugin('viscosity', function createViscosityPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 严格对照课件 P16 参数：
    // 量筒直径 D = 62.00 mm, ρ_球 = 7.800 g/cm³, g = 9.794 m/s², 蓖麻油 ρ_液 = 0.960 g/cm³
    const CYL_D_MM = 62.00;       // 量筒内径 D (mm)
    const RHO_BALL = 7800.0;      // 小钢球密度 (kg/m³)
    const RHO_OIL = 960.0;        // 蓖麻油密度 (kg/m³ = 0.960 g/cm³)
    const G_SUZHOU = 9.794;       // 苏州当地重力加速度 (m/s²)
    const ETA_20C = 0.986;        // 20.0 °C 蓖麻油动力黏度 (Pa·s)

    // 仪器 B 类不确定度限值 (严格按课件 P17!)
    const DELTA_INST_D = 0.004;   // 千分尺 Δ_仪 = 0.004 mm
    const DELTA_INST_T = 0.01;    // 激光计时仪 Δ_仪 = 0.01 s
    const DELTA_INST_L = 0.5;     // 钢尺 Δ_仪 = 0.5 mm

    // 量筒几何高度坐标 (cm): 液面 y=0, N1 默认 y=8.0 cm, N2 = N1 + L (默认 28.0 cm), 筒底 y=35.0 cm
    const N1_Y_CM = 8.0;
    const BOT_Y_CM = 35.0;

    const state = {
      power: false,        // 激光光电计时仪电源
      leveled: false,      // 底座水平、量筒铅直
      cleaned: false,      // 清洗擦干 6 颗小钢球
      tempC: 20.0,         // 油温 T_液 (°C, 影响蓖麻油黏度!)
      distLCm: 20.0,       // 上下激光束间距 L = N1N2 (15.0 ~ 25.0 cm)
      ballIdx: 0,          // 当前选中钢球编号 0..5 (1~6号)
      speedMult: 4,        // 1× 真实速度 / 4× 快进观察
      // 落球实时运动状态 (单位 cm, cm/s)
      ballActive: false,
      ballYCm: -2.0,       // <0 在顶部导管中，>=0 进入蓖麻油
      ballVCmS: 0.0,
      gateState: 'idle',   // 'idle' | 'running' | 'done'
      timerSec: 0.0,
      settledBalls: [],    // 已沉到量筒底的钢球视觉保留
      capturedCount: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function getTrueEta(T = state.tempC) {
      // 蓖麻油黏度对温度高度敏感，温度升高黏度指数下降 (课件 P5)
      return ETA_20C * Math.exp(-0.068 * (T - 20.0));
    }

    function getWallFactor(dMm) {
      // 有限容器非广域管壁修正项 (课件 P11 & P16): 1 + 2.4 d / D
      return 1 + 2.4 * (dMm / CYL_D_MM);
    }

    function getTerminalVelCmS(dMm, T = state.tempC) {
      const dM = dMm * 1e-3;
      const eta = getTrueEta(T);
      const vMps = ((RHO_BALL - RHO_OIL) * G_SUZHOU * dM * dM) / (18 * eta * getWallFactor(dMm));
      return vMps * 100; // cm/s (~1.40 cm/s @ 20°C)
    }

    function stepPhysics(dt) {
      if (!state.ballActive) return;

      const effDt = dt * state.speedMult;
      const dMm = BALL_DIAM_MM[state.ballIdx];
      const vt = getTerminalVelCmS(dMm);
      const n2Y = N1_Y_CM + state.distLCm;

      const sub = 6;
      const h = effDt / sub;
      for (let s = 0; s < sub; s++) {
        const prevY = state.ballYCm;
        if (state.ballYCm < 0) {
          // 导管内自由下落
          state.ballVCmS = Math.min(24, state.ballVCmS + G_SUZHOU * 100 * h * 0.25);
          state.ballYCm += state.ballVCmS * h;
        } else {
          // 进入蓖麻油后极快弛豫至匀速终极速度 vt (真实弛豫时间 τ ≈ 2ms，视觉平滑展示减速过渡)
          const tau = 0.08;
          state.ballVCmS += ((vt - state.ballVCmS) / tau) * h;
          state.ballYCm += state.ballVCmS * h;
        }

        // 触发上方红激光束 N1 → 激光光电计时仪开始计时
        if (state.power && state.gateState === 'idle' && prevY < N1_Y_CM && state.ballYCm >= N1_Y_CM) {
          state.gateState = 'running';
          state.timerSec = 0;
          global.SudaLab.playClick('detent');
        }
        if (state.gateState === 'running') {
          state.timerSec += h;
          // 触发下方红激光束 N2 → 停止计时并锁定 t
          if (prevY < n2Y && state.ballYCm >= n2Y) {
            state.gateState = 'done';
            // 精确修正子步跨界时间
            const over = (state.ballYCm - n2Y) / Math.max(0.01, state.ballVCmS);
            state.timerSec = Math.max(0.01, state.timerSec - over);
            global.SudaLab.playClick('success');
            global.SudaLab.showToast(`#${state.ballIdx + 1} 钢球穿过 N₂ 激光束！下落时间 t = ${state.timerSec.toFixed(2)} s（匀速 v = ${vt.toFixed(2)} cm/s）`);
            notifyChange();
          }
        }

        if (state.ballYCm >= BOT_Y_CM - 0.6) {
          state.ballYCm = BOT_Y_CM - 0.6;
          state.ballActive = false;
          state.settledBalls.push({ xOff: ((state.settledBalls.length % 5) - 2) * 5.5, id: state.ballIdx + 1 });
          if (state.settledBalls.length > 10) state.settledBalls.shift();
          break;
        }
      }
    }

    function renderCanvas() {
      const c = document.getElementById('visc-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 460;
      const H = 240;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);

      const splitX = Math.round(W * 0.60);
      const cx = Math.round(splitX * 0.50);

      // ===== 左侧：FD-VM-II 落球法黏度测定仪主立架 =====
      const cylTopY = 36;
      const cylBotY = 212;
      const cylW = 54;
      const yOfCm = (cm) => cylTopY + (cm / BOT_Y_CM) * (cylBotY - cylTopY);

      // 底座与调平螺钉
      ctx.fillStyle = '#334155';
      ctx.fillRect(cx - 84, cylBotY + 2, 168, 12);
      ctx.fillStyle = state.leveled ? '#42f59b' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(cx - 64, cylBotY + 8, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // 左右两根金属导杆 (安装激光发射器与激光接收器)
      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx - 68, 22, 6, cylBotY - 20);
      ctx.fillRect(cx + 62, 22, 6, cylBotY - 20);
      ctx.fillRect(cx - 72, 18, 144, 6);

      // 顶部钢球导管
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - 5, 10, 10, 28);
      ctx.fillStyle = '#0e1720';
      ctx.fillRect(cx - 2.5, 10, 5, 28);

      // 蓖麻油玻璃量筒 (金黄色透明液体)
      const oilGrad = ctx.createLinearGradient(cx - cylW / 2, 0, cx + cylW / 2, 0);
      oilGrad.addColorStop(0, 'rgba(217, 119, 6, 0.45)');
      oilGrad.addColorStop(0.35, 'rgba(251, 191, 36, 0.68)');
      oilGrad.addColorStop(0.7, 'rgba(245, 158, 11, 0.56)');
      oilGrad.addColorStop(1, 'rgba(180, 83, 9, 0.48)');
      ctx.fillStyle = oilGrad;
      ctx.fillRect(cx - cylW / 2, cylTopY + 4, cylW, cylBotY - cylTopY - 4);

      // 玻璃筒边缘与刻度
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - cylW / 2, cylTopY - 4, cylW, cylBotY - cylTopY + 4);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 0.8;
      for (let cm = 5; cm <= 30; cm += 5) {
        const y = yOfCm(cm);
        ctx.beginPath();
        ctx.moveTo(cx + cylW / 2 - 8, y);
        ctx.lineTo(cx + cylW / 2, y);
        ctx.stroke();
      }

      // 沉底的小钢球
      state.settledBalls.forEach((b) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(cx + b.xOff, cylBotY - 4, 3.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // 上/下两组红色激光发射器 & 激光接收器 (N1 & N2)
      const n1Y = yOfCm(N1_Y_CM);
      const n2Y = yOfCm(N1_Y_CM + state.distLCm);

      const drawLaserGate = (gy, label, activeBeam) => {
        // 发射器 (右) 与接收器 (左)
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(cx + 54, gy - 7, 18, 14);
        ctx.fillRect(cx - 72, gy - 7, 18, 14);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 54, gy - 7, 18, 14);
        ctx.strokeRect(cx - 72, gy - 7, 18, 14);

        if (state.power) {
          // 红色激光束
          ctx.strokeStyle = activeBeam ? 'rgba(255, 60, 60, 0.95)' : 'rgba(255, 180, 60, 0.95)';
          ctx.lineWidth = activeBeam ? 1.8 : 2.8;
          ctx.beginPath();
          ctx.moveTo(cx + 54, gy);
          ctx.lineTo(cx - 54, gy);
          ctx.stroke();
          // 激光发光辉光
          ctx.strokeStyle = 'rgba(255, 60, 60, 0.25)';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(cx + 54, gy);
          ctx.lineTo(cx - 54, gy);
          ctx.stroke();
        }
        ctx.fillStyle = '#f87171';
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(label, cx + 75, gy + 3);
      };

      const hitN1 = state.ballActive && Math.abs(state.ballYCm - N1_Y_CM) < 0.7;
      const hitN2 = state.ballActive && Math.abs(state.ballYCm - (N1_Y_CM + state.distLCm)) < 0.7;
      drawLaserGate(n1Y, 'N₁', !hitN1);
      drawLaserGate(n2Y, 'N₂', !hitN2);

      // 间距 L = N1N2 双箭头标注
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 82, n1Y); ctx.lineTo(cx - 82, n2Y);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`L=${state.distLCm.toFixed(1)}`, cx - 85, (n1Y + n2Y) / 2 + 3);

      // 正在下落的小钢球 + 层流尾迹
      if (state.ballActive) {
        const by = yOfCm(state.ballYCm);
        // 尾迹微流线
        if (state.ballYCm > 0) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - 4, by - 2); ctx.lineTo(cx - 6, by - 14);
          ctx.moveTo(cx + 4, by - 2); ctx.lineTo(cx + 6, by - 14);
          ctx.stroke();
        }
        // 高光金属小钢球
        const bGrad = ctx.createRadialGradient(cx - 1.5, by - 1.5, 0.8, cx, by, 4.8);
        bGrad.addColorStop(0, '#ffffff');
        bGrad.addColorStop(0.5, '#cbd5e1');
        bGrad.addColorStop(1, '#334155');
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.arc(cx, by, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`D=${CYL_D_MM.toFixed(1)}mm · 蓖麻油 ${state.tempC.toFixed(1)}°C`, cx, 234);

      // ===== 右侧：斯托克斯三力平衡受力分析图 + 实时参数面板 =====
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(splitX, 8);
      ctx.lineTo(splitX, H - 8);
      ctx.stroke();

      const rx = splitX + (W - splitX) / 2;
      const ry = 104;

      ctx.fillStyle = '#9fb0c6';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('落球受力平衡（斯托克斯定律）', rx, 18);

      // 中心放大钢球
      const rBall = 16;
      const bg2 = ctx.createRadialGradient(rx - 5, ry - 5, 2, rx, ry, rBall);
      bg2.addColorStop(0, '#f8fafc');
      bg2.addColorStop(0.6, '#94a3b8');
      bg2.addColorStop(1, '#1e293b');
      ctx.fillStyle = bg2;
      ctx.beginPath();
      ctx.arc(rx, ry, rBall, 0, Math.PI * 2);
      ctx.fill();

      // 向下重力 G
      const drawArrow = (x1, y1, x2, y2, col, label, lx, ly) => {
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        const dir = Math.sign(y2 - y1);
        ctx.beginPath();
        ctx.moveTo(x2, y2); ctx.lineTo(x2 - 4, y2 - dir * 7); ctx.lineTo(x2 + 4, y2 - dir * 7);
        ctx.closePath(); ctx.fill();
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(label, lx, ly);
      };

      const dCur = BALL_DIAM_MM[state.ballIdx];
      const vtCur = getTerminalVelCmS(dCur);
      const fracDrag = state.ballActive && state.ballYCm > 0 ? Math.min(1, state.ballVCmS / Math.max(0.01, vtCur)) : 1;

      drawArrow(rx, ry + rBall, rx, ry + rBall + 46, '#f43f5e', 'G = mg', rx + 8, ry + rBall + 34);
      drawArrow(rx - 6, ry - rBall, rx - 6, ry - rBall - 18, '#38bdf8', 'F浮', rx - 38, ry - rBall - 10);
      drawArrow(rx + 6, ry - rBall, rx + 6, ry - rBall - 10 - 34 * fracDrag, '#42f59b', 'f黏 = 3π η d v', rx + 13, ry - rBall - 24);

      // 底部实时速度与雷诺数摘要
      const re = (RHO_OIL * (vtCur / 100) * (dCur * 1e-3)) / getTrueEta();
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(splitX + 10, 174, W - splitX - 20, 56);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`当前 #${state.ballIdx + 1} 球 d=${dCur.toFixed(3)} mm`, splitX + 16, 190);
      ctx.fillText(`终极速度 v=${vtCur.toFixed(2)} cm/s`, splitX + 16, 205);
      ctx.fillStyle = '#7efad3';
      ctx.fillText(`管壁修正 1+2.4d/D=${getWallFactor(dCur).toFixed(4)}`, splitX + 16, 220);
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(`Re=${re.toFixed(3)}`, W - 14, 190);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="visc-box">
          <div class="hw-box-head">
            <span class="hw-box-title">FD-VM-II 型落球法液体黏滞系数测定仪（双激光光电门）</span>
            <span class="hw-box-model">D=62.00mm · ρ球=7.800g/cm³ · ρ液=0.960g/cm³ · g=9.794m/s²</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">激光光电计时仪 t (s)</div>
              <div class="led-display off" id="visc-timer-led">00.00 s</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">光电门状态 (N₁ → N₂)</div>
              <div class="led-display amber off" id="visc-gate-led" style="font-size:14px;padding-top:8px;">待机</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">蓖麻油温 T<sub>液</sub> &amp; 千分尺 d</div>
              <div class="led-display green" id="visc-ball-led" style="font-size:14px;padding-top:8px;">20.0°C · 2.004mm</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:10px;">
            <canvas id="visc-canvas" height="240"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：准备工作 + 6 颗编号钢球选择 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:7px;">
                <button class="btn btn-sm" id="visc-clean-btn">清洗 6 颗钢球</button>
                <button class="btn btn-sm" id="visc-level-btn">调平铅直底座</button>
                <button class="btn btn-sm" id="visc-pwr-btn">激光计时仪：关</button>
              </div>
              <div style="font-size:10.5px;font-weight:800;margin-bottom:4px;">选择已编号小钢球（千分尺初读数 d₀ = +0.012 mm）：</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                ${BALL_DIAM_MM.map((d, i) => `<button class="rc-preset-btn ${i === 0 ? 'active' : ''}" data-visc-ball="${i}">#${i + 1} (${d.toFixed(3)}mm)</button>`).join('')}
              </div>
            </div>

            <!-- 右：投入钢球 + 间距 L 与油温控制 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:7px;">
                <button class="btn btn-sm btn-primary" id="visc-drop-btn">沿导管投入 #1 钢球</button>
                <button class="btn btn-sm" id="visc-reset-timer-btn">计时器复位</button>
                <button class="btn btn-sm btn-amber" id="visc-speed-btn">播速：4× 快进</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div>
                  <div style="font-size:10.5px;font-weight:800;">激光间距 L：<strong id="visc-l-val">20.0 cm</strong></div>
                  <input type="range" class="lab-slider" id="visc-l-slider" min="15.0" max="25.0" step="0.5" value="20.0" />
                </div>
                <div>
                  <div style="font-size:10.5px;font-weight:800;">油温 T<sub>液</sub>：<strong id="visc-temp-val">20.0 °C</strong></div>
                  <input type="range" class="lab-slider" id="visc-temp-slider" min="18.0" max="26.0" step="0.5" value="20.0" />
                </div>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>V. 数据记录与处理（课件 P16 · 6 颗小钢球）</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-sm" id="visc-cap-cur">记当前球</button>
              <button class="btn btn-sm btn-primary" id="visc-cap-all">采集 6 球全部数据</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:11px;margin-bottom:6px;">
            <div>ρ<sub>液</sub> (g/cm³)：<input class="suda-input" id="visc-rho-in" style="width:48px;" value="0.960" /></div>
            <div>油温 T<sub>液</sub>/°C：<input class="suda-input" id="visc-T-in" style="width:44px;" value="20.0" /></div>
            <div>千分尺初读 d₀：<input class="suda-input" id="visc-d0-in" style="width:48px;" value="0.012" /></div>
          </div>
          <div class="report-table-wrap">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>测量量</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5</th><th>6</th><th>平均值</th></tr></thead>
              <tbody>
                <tr>
                  <td class="readonly-cell">末读数/mm</td>
                  ${[0, 1, 2, 3, 4, 5].map((i) => `<td><input class="suda-input" id="visc-raw-${i}" style="width:38px;" /></td>`).join('')}
                  <td class="readonly-cell">/</td>
                </tr>
                <tr>
                  <td class="readonly-cell">直径 d/mm</td>
                  ${[0, 1, 2, 3, 4, 5].map((i) => `<td><input class="suda-input" id="visc-d-${i}" style="width:38px;" readonly /></td>`).join('')}
                  <td><input class="suda-input" id="visc-d-avg" style="width:42px;" readonly /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">距离 L/cm</td>
                  ${[0, 1, 2, 3, 4, 5].map((i) => `<td><input class="suda-input" id="visc-L-${i}" style="width:38px;" /></td>`).join('')}
                  <td><input class="suda-input" id="visc-L-avg" style="width:42px;" readonly /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">时间 t/s</td>
                  ${[0, 1, 2, 3, 4, 5].map((i) => `<td><input class="suda-input" id="visc-t-${i}" style="width:38px;" /></td>`).join('')}
                  <td><input class="suda-input" id="visc-t-avg" style="width:42px;" readonly /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:7px;">
            <div class="formula-note" style="margin:0;">黏滞系数 η̄ (Pa·s)：<input class="suda-input" id="visc-eta-out" style="width:66px;" placeholder="0.986" /></div>
            <div class="formula-note" style="margin:0;">不确定度 u<sub>c,η</sub> (Pa·s)：<input class="suda-input" id="visc-ueta-out" style="width:66px;" placeholder="0.008" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="visc-check-btn" style="flex:1;">计算动力黏度 η 与 u<sub>c,η</sub> 并核对</button>
          <button class="btn" id="visc-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="visc-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《用落球法测液体的黏度》核心公式与注意事项（课件 P8–P18）</h4>
        <ul>
          <li><strong>斯托克斯定律与平衡方程</strong>：小球在黏滞液体中匀速下落时，重力 = 浮力 + 黏滞阻力：<strong>mg = ρ<sub>液</sub>Vg + 3π η d v</strong>。</li>
          <li><strong>有限容器管壁修正公式（P11, P16）</strong>：考虑量筒内径 D = 62.00 mm 的非广域修正项 <strong>(1 + 2.4 d / D)</strong>：
            <br /><strong>η = (ρ<sub>球</sub> - ρ<sub>液</sub>) g d̄² t̄ / [18 L̄ (1 + 2.4 d̄ / D)]</strong>
          </li>
          <li><strong>合成标准不确定度（P17）</strong>：
            <br />Δ<sub>仪,d</sub> = 0.004 mm，Δ<sub>仪,t</sub> = 0.01 s，Δ<sub>仪,L</sub> = 0.5 mm；各量 u<sub>c</sub> = √(S<sub>均</sub>² + (Δ<sub>仪</sub>/√3)²)，则
            <br /><strong>u<sub>c,η</sub> = η̄ · √[ 4 (u<sub>c,d</sub>/d̄)² + (u<sub>c,t</sub>/t̄)² + (u<sub>c,L</sub>/L̄)² ]</strong>
          </li>
          <li><strong>注意事项（P18）</strong>：蓖麻油应静止无气泡；钢球放入前须用软纸/纱布擦净，沿导管轻放沿中心轴线竖直下落；N₁ 不可设在液面处以保证小球已进入匀速段。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function fillBallColumn(i, tVal) {
      const d0 = parseFloat(document.getElementById('visc-d0-in')?.value) || MICROMETER_D0;
      const dTrue = BALL_DIAM_MM[i];
      const raw = dTrue + d0;
      document.getElementById(`visc-raw-${i}`).value = raw.toFixed(3);
      document.getElementById(`visc-d-${i}`).value = dTrue.toFixed(3);
      document.getElementById(`visc-L-${i}`).value = state.distLCm.toFixed(2);
      document.getElementById(`visc-t-${i}`).value = tVal.toFixed(2);
      updateAverages();
    }

    function updateAverages() {
      const calcMean = (prefix) => {
        const arr = [];
        for (let i = 0; i < 6; i++) {
          const v = parseFloat(document.getElementById(`${prefix}-${i}`)?.value);
          if (!isNaN(v)) arr.push(v);
        }
        return arr;
      };
      const ds = calcMean('visc-d');
      const ls = calcMean('visc-L');
      const ts = calcMean('visc-t');
      if (ds.length) document.getElementById('visc-d-avg').value = (ds.reduce((a, b) => a + b, 0) / ds.length).toFixed(3);
      if (ls.length) document.getElementById('visc-L-avg').value = (ls.reduce((a, b) => a + b, 0) / ls.length).toFixed(2);
      if (ts.length) document.getElementById('visc-t-avg').value = (ts.reduce((a, b) => a + b, 0) / ts.length).toFixed(2);
      state.capturedCount = Math.min(ds.length, ls.length, ts.length);
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('visc-clean-btn', () => {
        state.cleaned = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 6 颗小钢球及镊子的清洗擦干，并用千分尺逐一编号测径！');
        syncUI(); notifyChange();
      });

      bind('visc-level-btn', () => {
        state.leveled = true;
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast('已调节 FD-VM-II 底座水平螺钉，玻璃量筒中心轴线处于铅直状态！');
        syncUI(); notifyChange();
      });

      bind('visc-pwr-btn', () => {
        state.power = !state.power;
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-visc-ball]').forEach((b) => {
        b.addEventListener('click', () => {
          state.ballIdx = parseInt(b.getAttribute('data-visc-ball'), 10);
          global.SudaLab.playClick('detent');
          syncUI(); notifyChange();
        });
      });

      bind('visc-drop-btn', () => {
        if (!state.power) state.power = true;
        state.ballActive = true;
        state.ballYCm = -2.0;
        state.ballVCmS = 0;
        state.gateState = 'idle';
        state.timerSec = 0;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast(`已沿钢球导管投入 #${state.ballIdx + 1} 小钢球（d=${BALL_DIAM_MM[state.ballIdx].toFixed(3)} mm），观察激光门 N₁→N₂ 自动计时！`);
        syncUI(); notifyChange();
      });

      bind('visc-reset-timer-btn', () => {
        state.gateState = 'idle';
        state.timerSec = 0;
        global.SudaLab.playClick('key');
        syncUI();
      });

      bind('visc-speed-btn', () => {
        state.speedMult = state.speedMult === 4 ? 1 : 4;
        global.SudaLab.playClick('detent');
        syncUI();
      });

      const lSl = document.getElementById('visc-l-slider');
      if (lSl) lSl.addEventListener('input', () => {
        state.distLCm = parseFloat(lSl.value);
        syncUI(); notifyChange();
      });

      const tSl = document.getElementById('visc-temp-slider');
      if (tSl) tSl.addEventListener('input', () => {
        state.tempC = parseFloat(tSl.value);
        const tIn = document.getElementById('visc-T-in');
        if (tIn) tIn.value = state.tempC.toFixed(1);
        syncUI(); notifyChange();
      });

      bind('visc-cap-cur', () => {
        if (state.gateState !== 'done' || state.timerSec <= 0) {
          global.SudaLab.showToast('请先投入当前编号钢球并待其通过下方 N₂ 激光束完成计时！');
          return;
        }
        fillBallColumn(state.ballIdx, state.timerSec);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已填入 #${state.ballIdx + 1} 球数据：d=${BALL_DIAM_MM[state.ballIdx].toFixed(3)} mm, t=${state.timerSec.toFixed(2)} s`);
        notifyChange();
      });

      bind('visc-cap-all', () => {
        state.power = true; state.leveled = true; state.cleaned = true;
        const tIn = document.getElementById('visc-T-in');
        if (tIn) tIn.value = state.tempC.toFixed(1);
        const jits = [0.02, -0.03, 0.01, -0.02, 0.03, -0.01];
        BALL_DIAM_MM.forEach((d, i) => {
          const vt = getTerminalVelCmS(d, state.tempC);
          const tVal = state.distLCm / vt + jits[i];
          fillBallColumn(i, tVal);
        });
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已完成 ${state.tempC.toFixed(1)} °C 下 6 颗钢球直径、间距 L 与下落时间 t 全部测量！`);
        syncUI(); notifyChange();
      });

      bind('visc-check-btn', () => {
        updateAverages();
        const ds = [], ls = [], ts = [];
        for (let i = 0; i < 6; i++) {
          const d = parseFloat(document.getElementById(`visc-d-${i}`)?.value);
          const L = parseFloat(document.getElementById(`visc-L-${i}`)?.value);
          const t = parseFloat(document.getElementById(`visc-t-${i}`)?.value);
          if (!isNaN(d) && !isNaN(L) && !isNaN(t)) { ds.push(d); ls.push(L); ts.push(t); }
        }
        const fb = document.getElementById('visc-feedback');
        if (ds.length < 6) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">当前仅记录 ${ds.length}/6 颗小钢球数据，请按课件要求测完全部 6 颗小钢球后再核对！</div>`;
          notifyChange();
          return;
        }
        const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
        const stdMean = (arr) => {
          const m = mean(arr);
          const sumSq = arr.reduce((s, v) => s + (v - m) ** 2, 0);
          return Math.sqrt(sumSq / (arr.length * (arr.length - 1)));
        };

        const dAvgMm = mean(ds);
        const lAvgCm = mean(ls);
        const tAvgS = mean(ts);
        const rhoOilKg = (parseFloat(document.getElementById('visc-rho-in')?.value) || 0.960) * 1000;
        const tOilC = parseFloat(document.getElementById('visc-T-in')?.value) || state.tempC;

        // 严格按课件 P16 管壁修正公式计算 η̄
        const wallCorr = 1 + 2.4 * (dAvgMm / CYL_D_MM);
        const etaCalc = ((RHO_BALL - rhoOilKg) * G_SUZHOU * Math.pow(dAvgMm * 1e-3, 2) * tAvgS) / (18 * (lAvgCm * 1e-2) * wallCorr);

        // 严格按课件 P17 不确定度合成公式计算 u_{c,η}
        const ucd = Math.hypot(stdMean(ds), DELTA_INST_D / Math.sqrt(3)); // mm
        const uct = Math.hypot(stdMean(ts), DELTA_INST_T / Math.sqrt(3)); // s
        const ucl = Math.hypot(stdMean(ls) * 10, DELTA_INST_L / Math.sqrt(3)); // mm (L in cm -> *10 mm)
        const relU = Math.sqrt(4 * (ucd / dAvgMm) ** 2 + (uct / tAvgS) ** 2 + (ucl / (lAvgCm * 10)) ** 2);
        const uEta = etaCalc * relU;

        document.getElementById('visc-eta-out').value = etaCalc.toFixed(3);
        document.getElementById('visc-ueta-out').value = uEta.toFixed(3);

        const etaExpected = getTrueEta(tOilC);
        const errPct = Math.abs(etaCalc - etaExpected) / etaExpected * 100;
        const ok = errPct < 4.5;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 落球法黏度与不确定度核对通过！在 T<sub>液</sub>=${tOilC.toFixed(1)} °C 下，蓖麻油动力黏度 η = (${etaCalc.toFixed(3)} ± ${uEta.toFixed(3)}) Pa·s（管壁修正 1+2.4d/D = ${wallCorr.toFixed(4)}，相对偏差 ${errPct.toFixed(2)}%）！</div>`
            : `<div class="fb-item warn">计算得 η = ${etaCalc.toFixed(3)} Pa·s，与当前油温 ${tOilC.toFixed(1)} °C 理论值 (${etaExpected.toFixed(3)} Pa·s) 偏差 ${errPct.toFixed(1)}%，请检查是否更改油温后未重新采集！</div>`;
        }
        notifyChange();
      });

      bind('visc-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 用落球法测液体的黏度 (MC-11)`,
          `- 仪器：FD-VM-II 型落球法液体黏滞系数测定仪（双激光光电计时仪）`,
          `- 已知常数：D = 62.00 mm，ρ_球 = 7.800 g/cm³，g = 9.794 m/s²，ρ_液 = ${g('visc-rho-in')} g/cm³，油温 T_液 = ${g('visc-T-in')} °C，千分尺初读数 d₀ = ${g('visc-d0-in')} mm`,
          `- 均值：d̄ = ${g('visc-d-avg')} mm，L̄ = ${g('visc-L-avg')} cm，t̄ = ${g('visc-t-avg')} s`,
          `- 最终结果：η = (${g('visc-eta-out')} ± ${g('visc-ueta-out')}) Pa·s`
        ].join('\n'));
      });
    }

    function syncUI() {
      const cb = document.getElementById('visc-clean-btn');
      if (cb) { cb.textContent = state.cleaned ? '钢球已清洗 ✓' : '清洗 6 颗钢球'; cb.classList.toggle('btn-primary', state.cleaned); }
      const lb = document.getElementById('visc-level-btn');
      if (lb) { lb.textContent = state.leveled ? '底座已铅直 ✓' : '调平铅直底座'; lb.classList.toggle('btn-primary', state.leveled); }
      const pb = document.getElementById('visc-pwr-btn');
      if (pb) { pb.textContent = state.power ? '激光计时仪：开' : '激光计时仪：关'; pb.classList.toggle('btn-primary', state.power); }
      const db = document.getElementById('visc-drop-btn');
      if (db) db.textContent = `沿导管投入 #${state.ballIdx + 1} 钢球`;
      const sb = document.getElementById('visc-speed-btn');
      if (sb) sb.textContent = state.speedMult === 4 ? '播速：4× 快进' : '播速：1× 真实';
      document.querySelectorAll('[data-visc-ball]').forEach((b) => {
        b.classList.toggle('active', parseInt(b.getAttribute('data-visc-ball'), 10) === state.ballIdx);
      });
      const lv = document.getElementById('visc-l-val'); if (lv) lv.textContent = `${state.distLCm.toFixed(1)} cm`;
      const ls = document.getElementById('visc-l-slider'); if (ls) ls.value = String(state.distLCm);
      const tv = document.getElementById('visc-temp-val'); if (tv) tv.textContent = `${state.tempC.toFixed(1)} °C`;
      const ts = document.getElementById('visc-temp-slider'); if (ts) ts.value = String(state.tempC);
      const bl = document.getElementById('visc-ball-led');
      if (bl) bl.textContent = `${state.tempC.toFixed(1)}°C · ${BALL_DIAM_MM[state.ballIdx].toFixed(3)}mm`;
      syncTimerLeds();
    }

    function syncTimerLeds() {
      const tLed = document.getElementById('visc-timer-led');
      const gLed = document.getElementById('visc-gate-led');
      if (tLed) {
        tLed.classList.toggle('off', !state.power);
        tLed.textContent = state.power ? `${state.timerSec.toFixed(2)} s` : '---';
      }
      if (gLed) {
        gLed.classList.toggle('off', !state.power);
        gLed.classList.toggle('green', state.gateState === 'done');
        gLed.classList.toggle('amber', state.gateState !== 'done');
        gLed.textContent = !state.power ? '未通电' : (state.gateState === 'running' ? 'N₁触发·计时中' : (state.gateState === 'done' ? 'N₂停止·锁定' : '激光就绪'));
      }
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《用落球法测液体的黏度》操作进度';
      const steps = [
        {
          id: 'visc-1', title: '清洗擦干 6 颗小钢球，调平底座并启动双激光计时仪', slideRef: 'P13-14',
          desc: '依次点击「清洗 6 颗钢球」、「调平铅直底座」与「激光计时仪」，使上下红色激光束 N₁、N₂ 透过量筒对准接收器。',
          targets: ['#visc-clean-btn', '#visc-level-btn', '#visc-pwr-btn'],
          checks: () => [{ text: '钢球已清洗、底座铅直且双激光门已启动', met: state.cleaned && state.leveled && state.power }]
        },
        {
          id: 'visc-2', title: '沿顶部导管投入钢球，观测激光门 N₁→N₂ 匀速计时', slideRef: 'P14',
          desc: '点击「沿导管投入 #1 钢球」，观察钢球在蓖麻油中迅速达到终极速度，阻挡 N₁ 启动计时、阻挡 N₂ 停止计时。',
          targets: ['#visc-drop-btn'],
          checks: () => [{ text: '已完成至少一次钢球穿过 N₁→N₂ 自动计时', met: state.gateState === 'done' || state.capturedCount > 0 }]
        },
        {
          id: 'visc-3', title: '测完 6 颗编号小钢球的直径 d、间距 L 与下落时间 t', slideRef: 'P15-16',
          desc: '切至右侧实验报告表，逐个记录或一键采集 6 颗小钢球的末读数、直径 d、激光间距 L 与下落时间 t。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '已采集全部 6 颗编号小钢球数据', met: state.capturedCount >= 6 }]
        },
        {
          id: 'visc-4', title: '按管壁修正公式算黏度 η 与不确定度 u_{c,η} 并核对', slideRef: 'P16-17',
          desc: '点击「计算动力黏度 η 与 u_{c,η} 并核对」，完成含 1+2.4d/D 非广域修正的最终报告。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '动力黏度 η 与合成不确定度核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '用落球法测液体的黏度', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `落球法测黏度演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#visc-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          if (!state.cleaned) await demo._clickEl('#visc-clean-btn', runId, null, 450);
          if (!state.leveled) await demo._clickEl('#visc-level-btn', runId, null, 450);
          if (!state.power) await demo._clickEl('#visc-pwr-btn', runId, null, 550);
        } else if (idx === 1) {
          state.cleaned = true; state.leveled = true; state.power = true; state.speedMult = 4; syncUI();
          demo._setNarration('投入 #1 小钢球：经过顶部导管落入蓖麻油，触及 N₁ 红激光自动计时，穿过 N₂ 锁定时间！', 0.5);
          await demo._clickEl('#visc-drop-btn', runId, null, 4400);
        } else if (idx === 2) {
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          await demo._clickEl('#visc-cap-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          if (state.capturedCount < 6) await demo._clickEl('#visc-cap-all', runId, null, 700);
          await demo._clickEl('#visc-check-btn', runId, null, 800);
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
        if (state.ballActive || state.gateState === 'running') syncTimerLeds();
        renderCanvas();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.leveled = false; state.cleaned = false;
        state.tempC = 20.0; state.distLCm = 20.0; state.ballIdx = 0; state.speedMult = 4;
        state.ballActive = false; state.ballYCm = -2.0; state.ballVCmS = 0;
        state.gateState = 'idle'; state.timerSec = 0; state.settledBalls = [];
        state.capturedCount = 0; state.reportPassed = false;
        for (let i = 0; i < 6; i++) {
          ['raw', 'd', 'L', 't'].forEach((p) => { const el = document.getElementById(`visc-${p}-${i}`); if (el) el.value = ''; });
        }
        ['d-avg', 'L-avg', 't-avg', 'eta-out', 'ueta-out'].forEach((id) => {
          const el = document.getElementById(`visc-${id}`); if (el) el.value = '';
        });
        const tIn = document.getElementById('visc-T-in'); if (tIn) tIn.value = '20.0';
        const fb = document.getElementById('visc-feedback'); if (fb) fb.innerHTML = '';
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? '双激光门：开启' : '双激光门：关' },
          p2: { cls: state.leveled && state.cleaned ? 'ok' : 'warn', text: state.leveled && state.cleaned ? `油温 ${state.tempC.toFixed(1)}°C · 铅直` : '待清洗/调平' },
          p3: { cls: 'ok', text: `L=${state.distLCm.toFixed(1)}cm · t=${state.timerSec.toFixed(2)}s` }
        };
      },
      getCaution() {
        if (state.ballActive && !state.cleaned) {
          return { text: '⚠ 课件 P18 注意事项第 2 条：投入前请先清洗擦干小钢球，避免钢球表面附着微小气泡改变浮力与阻力！' };
        }
        return null;
      }
    };
  });
})(window);
