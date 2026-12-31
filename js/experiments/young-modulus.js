/* ==========================================================================
   实验 MC-08：杨氏模量的测定 (1:1 光杠杆拉伸法 + 长春第一光学仪器厂尺读望远镜)
   严格对照苏州大学杨俊义老师课件 P1~P21（独立专属器材台，自动隐藏示波器）
   ========================================================================== */
(function (global) {
  'use strict';

  // 严格对照课件 P18 表格：每次增减 0.320 kg，共 i = 0..6 (0.320 ~ 2.240 kg)
  const WEIGHTS_KG = [0.320, 0.640, 0.960, 1.280, 1.600, 1.920, 2.240];
  const D_SAMPLES_MM = [0.602, 0.598, 0.601, 0.599, 0.600]; // 5次千分尺测钢丝直径 (平均 0.600 mm)

  global.SudaLab.registerPlugin('young-modulus', function createYoungModulusPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    // 精确苏大光杠杆物理参数：
    // 钢丝杨氏模量 E = 2.02×10¹¹ Pa, g = 9.794 m/s², 钢丝原长 l = 78.50 cm, 光杠杆臂 Z = 7.20 cm, 镜尺距 D = 165.0 cm
    const TRUE_E = 2.02e11;      // Pa (N/m²)
    const G_LOCAL = 9.794;       // m/s²
    const TRUE_L_CM = 78.50;     // cm (米尺测量)
    const TRUE_Z_CM = 7.20;      // cm (50分度游标卡尺测量光杠杆前后足垂直距 Z)
    const TRUE_D_CM = 165.0;     // cm (长春一光厂尺读望远镜 2D = |x下 - x上| × 100 cm)
    const TRUE_DIAM_MM = 0.600;  // mm
    const MASS_STEP = 0.320;     // kg
    const STADIA_CONST = 100.0;  // 长春第一光学仪器厂尺读望远镜尺常数 = 100
    const HYST_CM = 0.008;       // 真实增重/减重微小机械滞后 (±0.008 cm)

    const state = {
      aligned: false,      // 是否已完成粗瞄准(望远镜-平面镜-标尺)
      focus: 0.35,         // 望远镜调焦清晰度 0..1 (1 = 清晰无视差)
      mirrorZeroCm: 2.20,  // 微调平面镜倾角使初始标尺读数位于 0 刻度附近 (2.20 cm 使 x上 > 0)
      weightIdx: 0,        // 当前砝码数 i = 0..6 (0.320 ~ 2.240 kg)
      branch: 'load',      // 'load' (增重 A') | 'unload' (减重 A'')
      // 二阶弹性阻尼动力学，模拟挂/取砝码时标尺像上下微振再平稳
      dispA: 2.20,
      velA: 0.0,
      geomMeasured: false,
      rowsDone: 0,
      reportPassed: false
    };

    let guideEngine = null;

    function getStepDeltaACm() {
      const areaM2 = Math.PI * Math.pow(TRUE_DIAM_MM * 1e-3, 2) / 4;
      const dLm = (MASS_STEP * G_LOCAL * (TRUE_L_CM * 1e-2)) / (TRUE_E * areaM2);
      return (2 * TRUE_D_CM * (dLm * 100)) / TRUE_Z_CM; // cm per 0.320 kg (~0.1974 cm)
    }

    function getTargetACm(idx = state.weightIdx, branch = state.branch) {
      const stepA = getStepDeltaACm();
      const hyst = branch === 'unload' ? HYST_CM : -HYST_CM;
      // i=0 为初始拉直负荷 0.320 kg
      return state.mirrorZeroCm + idx * stepA + (idx === 0 || idx === 6 ? 0 : hyst);
    }

    function getStadiaReadings(centerA = state.dispA) {
      // 2D = |x下 - x上| × 100 (cm) => |x下 - x上| = 2D / 100 = 3.30 cm
      const halfSpan = (2 * TRUE_D_CM / STADIA_CONST) / 2; // 1.65 cm
      return {
        xUp: centerA - halfSpan,
        xMid: centerA,
        xDown: centerA + halfSpan
      };
    }

    function stepPhysics(dt) {
      const target = getTargetACm();
      const w0 = 14.0;
      const zeta = 0.32;
      const acc = w0 * w0 * (target - state.dispA) - 2 * zeta * w0 * state.velA;
      state.velA += acc * dt;
      state.dispA += state.velA * dt;
    }

    function renderCanvas() {
      const c = document.getElementById('yng-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 460;
      const H = 210;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // 背景
      ctx.fillStyle = '#0e1720';
      ctx.fillRect(0, 0, W, H);

      const splitX = Math.round(W * 0.57);

      // ===== 左侧：杨氏模量测定仪 + 光杠杆放大光路示意图 =====
      ctx.fillStyle = '#121f2c';
      ctx.fillRect(0, 0, splitX, H);

      const wireX = 56;
      const topY = 26;
      const platY = 122;
      const stretchPx = (state.dispA - state.mirrorZeroCm) * 4.5; // 放大可视微伸长

      // 仪器立柱支架
      ctx.fillStyle = '#475569';
      ctx.fillRect(24, 18, 8, 174);
      ctx.fillRect(20, 18, 66, 8);
      ctx.fillRect(20, platY, 72, 7);
      ctx.fillRect(14, 188, 92, 9);

      // 钢丝
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(wireX, topY);
      ctx.lineTo(wireX, 148 + stretchPx * 0.5);
      ctx.stroke();

      // 夹头与砝码盘 + 叠加 0.320 kg 砝码
      const panTopY = 148 + stretchPx * 0.5;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(wireX - 16, panTopY + 26, 32, 4);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(wireX, panTopY);
      ctx.lineTo(wireX - 13, panTopY + 26);
      ctx.moveTo(wireX, panTopY);
      ctx.lineTo(wireX + 13, panTopY + 26);
      ctx.stroke();

      for (let w = 0; w <= state.weightIdx; w++) {
        const wy = panTopY + 22 - w * 3.5;
        ctx.fillStyle = w === 0 ? '#fbbf24' : (w % 2 ? '#cbd5e1' : '#94a3b8');
        ctx.fillRect(wireX - 12, wy, 24, 2.8);
      }

      // 光杠杆：后足在钢丝夹头上，前双足在平台上，镜面随伸长倾斜角度 θ
      const leverRearX = wireX;
      const leverFrontX = wireX + 26;
      const tiltRad = (state.dispA - state.mirrorZeroCm) * 0.085; // 视觉放大后的微倾角 θ
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(leverRearX, platY - 1 + stretchPx * 0.45);
      ctx.lineTo(leverFrontX, platY - 1);
      ctx.stroke();

      // 平面镜 M (绕前足转动 θ)
      const mirCx = leverFrontX;
      const mirCy = platY - 16;
      const mHalf = 14;
      const mx1 = mirCx - Math.sin(tiltRad) * mHalf;
      const my1 = mirCy - Math.cos(tiltRad) * mHalf;
      const mx2 = mirCx + Math.sin(tiltRad) * mHalf;
      const my2 = mirCy + Math.cos(tiltRad) * mHalf;
      ctx.strokeStyle = '#7efad3';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(mx1, my1);
      ctx.lineTo(mx2, my2);
      ctx.stroke();

      // 右侧竖直标尺与尺读望远镜
      const teleX = splitX - 38;
      const teleY = mirCy;
      // 标尺
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(teleX + 12, 24, 12, 152);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 0.8;
      for (let sy = 30; sy <= 170; sy += 6) {
        ctx.beginPath();
        ctx.moveTo(teleX + 12, sy);
        ctx.lineTo(teleX + 12 + (sy % 18 === 0 ? 7 : 4), sy);
        ctx.stroke();
      }
      // 望远镜筒
      ctx.fillStyle = '#334155';
      ctx.fillRect(teleX - 18, teleY - 6, 30, 12);
      ctx.strokeStyle = '#94a3b8';
      ctx.strokeRect(teleX - 18, teleY - 6, 30, 12);

      // 2θ 反射光路 (仅在已瞄准时点亮)
      if (state.aligned) {
        const hitScaleY = Math.max(28, Math.min(172, mirCy - Math.tan(2 * tiltRad) * (teleX + 12 - mirCx)));
        ctx.strokeStyle = 'rgba(255, 85, 85, 0.88)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(teleX - 18, teleY);
        ctx.lineTo(mirCx, mirCy);
        ctx.lineTo(teleX + 12, hitScaleY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ff5555';
        ctx.beginPath();
        ctx.arc(teleX + 12, hitScaleY, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // 左侧关键符号标注
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`钢丝 l=${TRUE_L_CM.toFixed(1)}cm`, 36, 42);
      ctx.fillStyle = '#7efad3';
      ctx.fillText(`光杠杆 Z=${TRUE_Z_CM.toFixed(2)}cm`, 46, 102);
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(`D = ${TRUE_D_CM.toFixed(1)} cm (2θ 放大)`, 96, 146);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`负荷 ${WEIGHTS_KG[state.weightIdx].toFixed(3)}kg`, 22, 184);

      // ===== 右侧：长春第一光学仪器厂尺读望远镜倒立标尺目镜视场 =====
      const eyeCx = splitX + (W - splitX) / 2;
      const eyeCy = H / 2 + 4;
      const eyeR = Math.min((W - splitX) / 2 - 14, 82);

      // 分隔线
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(splitX, 8);
      ctx.lineTo(splitX, H - 8);
      ctx.stroke();

      ctx.fillStyle = '#9fb0c6';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('尺读望远镜目镜视场（倒立标尺像）', eyeCx, 15);

      ctx.save();
      ctx.beginPath();
      ctx.arc(eyeCx, eyeCy, eyeR, 0, Math.PI * 2);
      ctx.clip();

      if (!state.aligned) {
        ctx.fillStyle = '#141a21';
        ctx.fillRect(eyeCx - eyeR, eyeCy - eyeR, eyeR * 2, eyeR * 2);
        ctx.fillStyle = '#64748b';
        ctx.font = '700 11px "Segoe UI", sans-serif';
        ctx.fillText('尚未对准平面镜', eyeCx, eyeCy - 4);
        ctx.font = '10px "Segoe UI", sans-serif';
        ctx.fillText('请先点「对准望远镜」', eyeCx, eyeCy + 14);
      } else {
        // 明亮米白色望远镜视场底色
        const gEye = ctx.createRadialGradient(eyeCx, eyeCy, 10, eyeCx, eyeCy, eyeR);
        gEye.addColorStop(0, '#f4f7f2');
        gEye.addColorStop(0.82, '#dde5dc');
        gEye.addColorStop(1, '#98a69a');
        ctx.fillStyle = gEye;
        ctx.fillRect(eyeCx - eyeR, eyeCy - eyeR, eyeR * 2, eyeR * 2);

        // 根据调焦清晰度施加轻度柔焦滤镜 (focus = 1 时完全锐利)
        const blurPx = (1 - state.focus) * 4.5;
        if (blurPx > 0.15) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;

        // 标尺每 1 cm 对应 26 px；刻度自上而下增大（倒立望远镜读数特征：数值大者在下或倒字）
        const pxPerCm = 26;
        const centerA = state.dispA;
        const minMm = Math.floor((centerA - 3.6) * 10);
        const maxMm = Math.ceil((centerA + 3.6) * 10);

        // 标尺带在视场中心偏左
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(eyeCx - 30, eyeCy - eyeR, 60, eyeR * 2);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.strokeRect(eyeCx - 30, eyeCy - eyeR, 60, eyeR * 2);

        ctx.strokeStyle = '#111827';
        ctx.fillStyle = '#111827';
        for (let mm = minMm; mm <= maxMm; mm++) {
          const valCm = mm / 10;
          const sy = eyeCy + (valCm - centerA) * pxPerCm;
          if (sy < eyeCy - eyeR - 5 || sy > eyeCy + eyeR + 5) continue;
          const isCm = mm % 10 === 0;
          const isHalf = mm % 5 === 0;
          const tickW = isCm ? 22 : (isHalf ? 15 : 9);
          ctx.lineWidth = isCm ? 1.5 : 0.8;
          ctx.beginPath();
          ctx.moveTo(eyeCx - 30, sy);
          ctx.lineTo(eyeCx - 30 + tickW, sy);
          ctx.stroke();

          if (isCm) {
            // 望远镜倒像数字（上下翻转渲染，极度逼真！）
            ctx.save();
            ctx.translate(eyeCx + 8, sy);
            ctx.scale(1, -1);
            ctx.font = '800 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(Math.round(valCm)), 0, 0);
            ctx.restore();
          }
        }
        ctx.filter = 'none';

        // 望远镜内置叉丝（始终锐利！）：竖丝 + 中叉丝 + 上/下视距丝 (间隔 3.30 cm = 2D/100)
        const stadiaOffsetPx = (TRUE_D_CM / STADIA_CONST) * pxPerCm; // 1.65 cm * 26 = 42.9 px
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        // 竖丝
        ctx.moveTo(eyeCx, eyeCy - eyeR);
        ctx.lineTo(eyeCx, eyeCy + eyeR);
        // 中叉丝 (读 Ai)
        ctx.moveTo(eyeCx - eyeR, eyeCy);
        ctx.lineTo(eyeCx + eyeR, eyeCy);
        ctx.stroke();

        // 上叉丝 & 下叉丝 (红色视距短丝，严格对应课件 P10 图示！)
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(eyeCx - 34, eyeCy - stadiaOffsetPx);
        ctx.lineTo(eyeCx + 34, eyeCy - stadiaOffsetPx);
        ctx.moveTo(eyeCx - 34, eyeCy + stadiaOffsetPx);
        ctx.lineTo(eyeCx + 34, eyeCy + stadiaOffsetPx);
        ctx.stroke();

        ctx.fillStyle = '#dc2626';
        ctx.font = '700 8.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('上叉丝', eyeCx + 35, eyeCy - stadiaOffsetPx + 3);
        ctx.fillText('下叉丝', eyeCx + 35, eyeCy + stadiaOffsetPx + 3);
      }
      ctx.restore();

      // 目镜外框金属圈
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(eyeCx, eyeCy, eyeR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="yng-apparatus-box">
          <div class="hw-box-head">
            <span class="hw-box-title">杨氏模量测定仪 · 光杠杆 &amp; 长春一光厂尺读望远镜</span>
            <span class="hw-box-model">单枚砝码 0.320 kg · 视距常数 100 · E = 8mglD / (πd²ΔAZ)</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:9px;">
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">当前挂重负荷 (i=<span id="yng-idx-lbl">0</span>)</div>
              <div class="led-display amber" id="yng-led-m">0.320 kg</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">中叉丝读数 A (<span id="yng-branch-lbl">增重</span>)</div>
              <div class="led-display green off" id="yng-led-a">---</div>
            </div>
            <div style="background:#1c2126;padding:7px 9px;border-radius:8px;border:1px solid #484f56;">
              <div style="font-size:10px;color:#9fb0c6;">上 / 下叉丝读数 (测 2D)</div>
              <div class="led-display off" id="yng-led-stadia" style="font-size:13.5px;padding-top:8px;">---</div>
            </div>
          </div>

          <div class="hw-canvas-frame" style="margin-bottom:10px;">
            <canvas id="yng-canvas" height="210"></canvas>
          </div>

          <div class="hw-grid-2">
            <!-- 左：望远镜瞄准、调焦与平面镜倾角 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:7px;">
                <button class="btn btn-sm" id="yng-align-btn">对准望远镜与平面镜</button>
                <button class="btn btn-sm btn-amber" id="yng-read-d-btn">读上/下叉丝求 D</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div>
                  <div style="font-size:10.5px;font-weight:800;">物镜调焦清晰度：<strong id="yng-focus-val">35%</strong></div>
                  <input type="range" class="lab-slider" id="yng-focus-slider" min="0" max="1" step="0.05" value="0.35" />
                </div>
                <div>
                  <div style="font-size:10.5px;font-weight:800;">镜面倾角初位：<strong id="yng-tilt-val">2.20 cm</strong></div>
                  <input type="range" class="lab-slider" id="yng-tilt-slider" min="1.80" max="4.00" step="0.05" value="2.20" />
                </div>
              </div>
            </div>

            <!-- 右：逐次加减 0.320 kg 砝码 -->
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:7px;">
              <div style="font-size:11px;font-weight:800;">逐个加减砝码（每枚 0.320 kg，先增重至 2.240 kg，再减重回 0.320 kg）：</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-sm btn-primary" id="yng-add-btn">＋ 加 1 枚砝码 (+0.320kg)</button>
                <button class="btn btn-sm" id="yng-rem-btn">－ 减 1 枚砝码 (-0.320kg)</button>
              </div>
              <div style="font-size:10.5px;color:#334155;" id="yng-hyst-hint">当前行程：增重读 Aᵢ' · 轻取轻放待钢丝静止后读数</div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>一、几何量与尺读望远镜测 D（课件 P17–18）</span>
            <button class="btn btn-sm" id="yng-fill-geom">测 l、Z、d 与 D</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:11px;margin-bottom:6px;">
            <div>钢丝长 l/cm：<input class="suda-input" id="yng-l-in" style="width:52px;" placeholder="78.50" /></div>
            <div>光杠杆 Z/cm：<input class="suda-input" id="yng-z-in" style="width:48px;" placeholder="7.20" /></div>
            <div>均径 d̄/mm：<input class="suda-input" id="yng-d-in" style="width:52px;" placeholder="0.600" /></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;font-size:11px;">
            <div>上叉丝 x<sub>上</sub>：<input class="suda-input" id="yng-xup-in" style="width:48px;" /></div>
            <div>下叉丝 x<sub>下</sub>：<input class="suda-input" id="yng-xdn-in" style="width:48px;" /></div>
            <div>镜尺距 D/cm：<input class="suda-input" id="yng-D-in" style="width:52px;" readonly /></div>
          </div>
        </div>

        <div class="report-section">
          <div class="report-section-title">
            <span>二、加减砝码标尺读数表（课件 P18）</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-sm" id="yng-cap-cur">记当前读数</button>
              <button class="btn btn-sm btn-primary" id="yng-cap-all">一键全测增/减重</button>
            </div>
          </div>
          <div class="report-table-wrap" style="max-height:175px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead><tr><th>i</th><th>砝码/kg</th><th>增重 Aᵢ'/cm</th><th>减重 Aᵢ''/cm</th><th>平均 Āᵢ/cm</th></tr></thead>
              <tbody>
                ${WEIGHTS_KG.map((m, i) => `
                  <tr>
                    <td class="readonly-cell">${i}</td>
                    <td class="readonly-cell">${m.toFixed(3)}</td>
                    <td><input class="suda-input" id="yng-al-${i}" style="width:58px;" /></td>
                    <td><input class="suda-input" id="yng-au-${i}" style="width:58px;" /></td>
                    <td><input class="suda-input" id="yng-am-${i}" style="width:58px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:7px;">
            <div class="formula-note" style="margin:0;">逐差 ΔA/cm：<input class="suda-input" id="yng-da-out" style="width:56px;" placeholder="0.197" /></div>
            <div class="formula-note" style="margin:0;">E (10¹¹Pa)：<input class="suda-input" id="yng-e-out" style="width:54px;" placeholder="2.02" /></div>
            <div class="formula-note" style="margin:0;">u<sub>c,E</sub> (10¹¹)：<input class="suda-input" id="yng-ue-out" style="width:50px;" placeholder="0.06" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="yng-check-btn" style="flex:1;">逐差法算 E 与不确定度并核对</button>
          <button class="btn" id="yng-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="yng-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《杨氏模量的测定》核心公式与注意事项（课件 P6–P21）</h4>
        <ul>
          <li><strong>光杠杆微小伸长放大</strong>：ΔL / Z = tan θ，ΔA / D = tan 2θ ≈ 2 tan θ ⇒ <strong>ΔL = (ΔA / 2D) · Z</strong>，代入胡克定律 E = FL/(SΔL) 得：<strong>E = 8 m g l D / (π d² ΔA Z)</strong>。</li>
          <li><strong>长春第一光学仪器厂尺读望远镜测 D（P10）</strong>：利用上下视距叉丝读数，<strong>2D = |x<sub>下</sub> - x<sub>上</sub>| × 100 (cm)</strong>，避免用米尺直接测量的大误差。</li>
          <li><strong>逐差法求 ΔA（P19）</strong>：对 i = 0..5（每步 m = 0.320 kg）取增减重平均 Āᵢ，<strong>ΔA = (1/9) [(A₃ - A₀) + (A₄ - A₁) + (A₅ - A₂)]</strong>。</li>
          <li><strong>合成不确定度</strong>：u<sub>c,E</sub> = E · √[(u<sub>c,l</sub>/l)² + (u<sub>c,D</sub>/D)² + (u<sub>c,Z</sub>/Z)² + (2 u<sub>c,d</sub>/d)² + (u<sub>c,ΔA</sub>/ΔA)²]。</li>
          <li><strong>注意事项（P21）</strong>：加负荷切勿超过弹性限度；调好光杠杆与望远镜后全程切勿碰动；加取砝码轻取轻放，待钢丝静止后读数。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
      renderCanvas();
    }

    function updateRowMean(i) {
      const v1 = parseFloat(document.getElementById(`yng-al-${i}`)?.value);
      const v2 = parseFloat(document.getElementById(`yng-au-${i}`)?.value);
      const mEl = document.getElementById(`yng-am-${i}`);
      if (mEl) {
        if (!isNaN(v1) && !isNaN(v2)) mEl.value = ((v1 + v2) / 2).toFixed(3);
        else if (!isNaN(v1)) mEl.value = v1.toFixed(3);
        else if (!isNaN(v2)) mEl.value = v2.toFixed(3);
      }
      let done = 0;
      for (let k = 0; k < WEIGHTS_KG.length; k++) {
        if (document.getElementById(`yng-al-${k}`)?.value && document.getElementById(`yng-au-${k}`)?.value) done++;
      }
      state.rowsDone = done;
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('yng-align-btn', () => {
        state.aligned = true;
        if (state.focus < 0.85) state.focus = 1.0;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成望远镜-光杠杆平面镜-标尺三者共轴对准并调焦清晰！');
        syncUI(); notifyChange();
      });

      const focSl = document.getElementById('yng-focus-slider');
      if (focSl) focSl.addEventListener('input', () => {
        state.focus = parseFloat(focSl.value);
        syncUI(); notifyChange();
      });

      const tiltSl = document.getElementById('yng-tilt-slider');
      if (tiltSl) tiltSl.addEventListener('input', () => {
        state.mirrorZeroCm = parseFloat(tiltSl.value);
        state.dispA = getTargetACm();
        syncUI(); notifyChange();
      });

      bind('yng-read-d-btn', () => {
        state.aligned = true; state.focus = 1.0;
        const st = getStadiaReadings(getTargetACm(0, 'load'));
        document.getElementById('yng-xup-in').value = st.xUp.toFixed(2);
        document.getElementById('yng-xdn-in').value = st.xDown.toFixed(2);
        const Dcm = Math.abs(st.xDown - st.xUp) * STADIA_CONST / 2;
        document.getElementById('yng-D-in').value = Dcm.toFixed(1);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`上叉丝 ${st.xUp.toFixed(2)} cm、下叉丝 ${st.xDown.toFixed(2)} cm → 2D = ${(Dcm * 2).toFixed(1)} cm → D = ${Dcm.toFixed(1)} cm！`);
        syncUI(); notifyChange();
      });

      bind('yng-add-btn', () => {
        if (state.weightIdx >= WEIGHTS_KG.length - 1) {
          global.SudaLab.showToast('已达最大额定负荷 2.240 kg，请勿超弹性限度！请开始逐个减砝码读 Aᵢ\'\'。');
          return;
        }
        state.branch = 'load';
        state.weightIdx++;
        state.velA += 1.4; // 挂砝码瞬间微冲击振动
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('yng-rem-btn', () => {
        if (state.weightIdx <= 0) {
          global.SudaLab.showToast('已减回初始拉直砝码 0.320 kg！');
          return;
        }
        state.branch = 'unload';
        state.weightIdx--;
        state.velA -= 1.4;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      });

      bind('yng-fill-geom', () => {
        state.aligned = true; state.focus = 1.0;
        const avgD = D_SAMPLES_MM.reduce((a, b) => a + b, 0) / D_SAMPLES_MM.length;
        const st = getStadiaReadings(getTargetACm(0, 'load'));
        const Dcm = Math.abs(st.xDown - st.xUp) * STADIA_CONST / 2;
        document.getElementById('yng-l-in').value = TRUE_L_CM.toFixed(2);
        document.getElementById('yng-z-in').value = TRUE_Z_CM.toFixed(2);
        document.getElementById('yng-d-in').value = avgD.toFixed(3);
        document.getElementById('yng-xup-in').value = st.xUp.toFixed(2);
        document.getElementById('yng-xdn-in').value = st.xDown.toFixed(2);
        document.getElementById('yng-D-in').value = Dcm.toFixed(1);
        state.geomMeasured = true;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`已完成几何量测量：l=${TRUE_L_CM}cm, Z=${TRUE_Z_CM}cm, d̄=${avgD.toFixed(3)}mm (5次), D=${Dcm.toFixed(1)}cm！`);
        syncUI(); notifyChange();
      });

      bind('yng-cap-cur', () => {
        if (!state.aligned) {
          global.SudaLab.showToast('请先对准尺读望远镜并调焦清晰后再读数！');
          return;
        }
        const val = getTargetACm(state.weightIdx, state.branch);
        const id = state.branch === 'load' ? `yng-al-${state.weightIdx}` : `yng-au-${state.weightIdx}`;
        const el = document.getElementById(id);
        if (el) el.value = val.toFixed(3);
        updateRowMean(state.weightIdx);
        global.SudaLab.playClick('detent');
        global.SudaLab.showToast(`已记录 i=${state.weightIdx} (${state.branch === 'load' ? "增重 A'" : "减重 A''"}) = ${val.toFixed(3)} cm`);
        notifyChange();
      });

      bind('yng-cap-all', () => {
        state.aligned = true; state.focus = 1.0;
        if (!state.geomMeasured) document.getElementById('yng-fill-geom')?.click();
        WEIGHTS_KG.forEach((m, i) => {
          const jit = ((i % 2 === 0 ? 1 : -1) * 0.002);
          const al = getTargetACm(i, 'load') + jit;
          const au = getTargetACm(i, 'unload') - jit * 0.5;
          document.getElementById(`yng-al-${i}`).value = al.toFixed(3);
          document.getElementById(`yng-au-${i}`).value = au.toFixed(3);
          updateRowMean(i);
        });
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 0.320~2.240 kg 全部 7 组增重与减重标尺读数！');
        syncUI(); notifyChange();
      });

      bind('yng-check-btn', () => {
        const lCm = parseFloat(document.getElementById('yng-l-in')?.value);
        const zCm = parseFloat(document.getElementById('yng-z-in')?.value);
        const dMm = parseFloat(document.getElementById('yng-d-in')?.value);
        const DCm = parseFloat(document.getElementById('yng-D-in')?.value);
        const A = [];
        for (let i = 0; i < 6; i++) {
          updateRowMean(i);
          A.push(parseFloat(document.getElementById(`yng-am-${i}`)?.value));
        }
        const fb = document.getElementById('yng-feedback');
        if ([lCm, zCm, dMm, DCm, ...A].some((v) => isNaN(v))) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先完整测量几何量 (l, Z, d, D) 及至少 i=0..5 的增减重标尺读数后再核对！</div>`;
          notifyChange();
          return;
        }
        // 严格按课件 P19 逐差公式: ΔA = (1/9)[(A3-A0)+(A4-A1)+(A5-A2)]
        const d1 = A[3] - A[0], d2 = A[4] - A[1], d3 = A[5] - A[2];
        const dA_cm = (d1 + d2 + d3) / 9.0;
        const E_Pa = (8 * MASS_STEP * G_LOCAL * (lCm * 1e-2) * (DCm * 1e-2)) / (Math.PI * Math.pow(dMm * 1e-3, 2) * (dA_cm * 1e-2) * (zCm * 1e-2));
        const E11 = E_Pa / 1e11;

        // 严格按课件 P19 合成不确定度公式估算 u_{c,E}
        const u_l = 0.1 / Math.sqrt(3);      // 米尺 1mm -> 0.1cm
        const u_D = 1.0 / Math.sqrt(3);      // 望远镜视距法 ~1 cm
        const u_Z = 0.002 / Math.sqrt(3);    // 游标卡尺 0.02mm -> 0.002cm
        const u_d = Math.hypot(0.001, 0.004 / Math.sqrt(3)); // 千分尺 A类+B类 (mm)
        const s_dA = Math.sqrt(((d1 / 3 - dA_cm) ** 2 + (d2 / 3 - dA_cm) ** 2 + (d3 / 3 - dA_cm) ** 2) / 6);
        const u_dA = Math.hypot(s_dA, 0.005 / Math.sqrt(3));
        const relU = Math.sqrt((u_l / lCm) ** 2 + (u_D / DCm) ** 2 + (u_Z / zCm) ** 2 + (2 * u_d / dMm) ** 2 + (u_dA / dA_cm) ** 2);
        const uE11 = E11 * relU;

        document.getElementById('yng-da-out').value = dA_cm.toFixed(4);
        document.getElementById('yng-e-out').value = E11.toFixed(2);
        document.getElementById('yng-ue-out').value = uE11.toFixed(2);

        const ok = Math.abs(E11 - 2.02) < 0.12;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 逐差法验算完全通过！ΔA = ${dA_cm.toFixed(4)} cm，钢丝杨氏模量 E = (${E11.toFixed(2)} ± ${uE11.toFixed(2)}) × 10¹¹ N/m²（相对不确定度 ${(relU * 100).toFixed(2)}%）！</div>`
            : `<div class="fb-item warn">算得 E = ${E11.toFixed(2)}×10¹¹ Pa，与碳素钢丝标准值 (≈2.02×10¹¹ Pa) 偏差偏大，请检查读数。</div>`;
        }
        notifyChange();
      });

      bind('yng-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 杨氏模量的测定 (MC-08)`,
          `- 仪器：光杠杆杨氏模量测定仪、长春第一光学仪器厂尺读望远镜 (尺常数=100)、千分尺、50分度游标卡尺`,
          `- 几何量：l = ${g('yng-l-in')} cm，Z = ${g('yng-z-in')} cm，d̄ = ${g('yng-d-in')} mm，x上 = ${g('yng-xup-in')} cm，x下 = ${g('yng-xdn-in')} cm → D = ${g('yng-D-in')} cm`,
          `- 逐差结果：ΔA = ${g('yng-da-out')} cm，杨氏模量 E = (${g('yng-e-out')} ± ${g('yng-ue-out')}) × 10¹¹ N/m²`,
          ``,
          `| i | 砝码 / kg | 增重 Aᵢ' / cm | 减重 Aᵢ'' / cm | 平均 Āᵢ / cm |`,
          `| :---: | :---: | :---: | :---: | :---: |`,
          ...WEIGHTS_KG.map((m, i) => `| ${i} | ${m.toFixed(3)} | ${g(`yng-al-${i}`)} | ${g(`yng-au-${i}`)} | ${g(`yng-am-${i}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const mLed = document.getElementById('yng-led-m');
      const aLed = document.getElementById('yng-led-a');
      const sLed = document.getElementById('yng-led-stadia');
      const st = getStadiaReadings(state.dispA);
      if (mLed) mLed.textContent = `${WEIGHTS_KG[state.weightIdx].toFixed(3)} kg`;
      if (aLed) {
        aLed.classList.toggle('off', !state.aligned);
        aLed.textContent = state.aligned ? `${state.dispA.toFixed(3)} cm` : '---';
      }
      if (sLed) {
        sLed.classList.toggle('off', !state.aligned);
        sLed.textContent = state.aligned ? `${st.xUp.toFixed(2)} / ${st.xDown.toFixed(2)}` : '---';
      }
      const idxEl = document.getElementById('yng-idx-lbl');
      if (idxEl) idxEl.textContent = String(state.weightIdx);
      const brEl = document.getElementById('yng-branch-lbl');
      if (brEl) brEl.textContent = state.branch === 'load' ? "增重 A'" : "减重 A''";
      const ab = document.getElementById('yng-align-btn');
      if (ab) {
        ab.textContent = state.aligned ? '望远镜已共轴对准 ✓' : '对准望远镜与平面镜';
        ab.classList.toggle('btn-primary', state.aligned);
      }
      const fv = document.getElementById('yng-focus-val');
      if (fv) fv.textContent = `${Math.round(state.focus * 100)}%`;
      const fsl = document.getElementById('yng-focus-slider');
      if (fsl) fsl.value = String(state.focus);
      const tv = document.getElementById('yng-tilt-val');
      if (tv) tv.textContent = `${state.mirrorZeroCm.toFixed(2)} cm`;
      const tsl = document.getElementById('yng-tilt-slider');
      if (tsl) tsl.value = String(state.mirrorZeroCm);
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《杨氏模量的测定》操作进度';
      const steps = [
        {
          id: 'yng-1', title: '对准尺读望远镜与光杠杆平面镜并调焦清晰', slideRef: 'P14',
          desc: '点击「对准望远镜与平面镜」，调节物镜焦距至 100% 消除视差，观察右侧目镜中清晰的倒立标尺像与三条叉丝。',
          targets: ['#yng-align-btn', '#yng-focus-slider'],
          checks: () => [{ text: '望远镜已共轴对准且调焦清晰 (≥90%)', met: state.aligned && state.focus >= 0.9 }]
        },
        {
          id: 'yng-2', title: '测钢丝长 l、径 d、光杠杆臂 Z，用上下叉丝测 2D', slideRef: 'P10, P17-18',
          desc: '利用长春一光厂望远镜上下视距丝 2D = |x下 - x上|×100 求镜尺距 D，并完成 l、Z、d 测量。',
          targets: ['#yng-read-d-btn', '#tab-btn-report'],
          checks: () => [{ text: '已完成几何量 l、Z、d 与镜尺距 D 测量', met: state.geomMeasured }]
        },
        {
          id: 'yng-3', title: '逐次加减 0.320 kg 砝码，记录增重 Aᵢ\' 与减重 Aᵢ\'\'', slideRef: 'P15, P18',
          desc: '体验点击加/减砝码时目镜倒立标尺的微振与滞后偏移，在右侧报告表采全 0.320~2.240 kg 增减重数据。',
          targets: ['#yng-add-btn', '#yng-rem-btn', '#tab-btn-report'],
          checks: () => [{ text: '已采全 i=0..6 的增重与减重标尺读数', met: state.rowsDone >= 6 }]
        },
        {
          id: 'yng-4', title: '逐差法计算 ΔA、杨氏模量 E 与不确定度并核对', slideRef: 'P19',
          desc: '点击「逐差法算 E 与不确定度并核对」，得出 E ± u_{c,E}。',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '杨氏模量 E 与合成不确定度核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '杨氏模量的测定', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `杨氏模量演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#yng-apparatus-box', runId, 74);
        await demo._sleep(400, runId);
        if (idx === 0) {
          await demo._clickEl('#yng-align-btn', runId, null, 700);
          demo._setNarration('右侧目镜已呈现出清晰的倒立标尺像及红线上下视距叉丝！', 0.85);
          await demo._sleep(700, runId);
        } else if (idx === 1) {
          await demo._clickEl('#yng-read-d-btn', runId, null, 750);
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          await demo._clickEl('#yng-fill-geom', runId, null, 750);
        } else if (idx === 2) {
          state.aligned = true; state.focus = 1.0; syncUI();
          await demo._clickEl('#yng-add-btn', runId, null, 650);
          await demo._clickEl('#yng-add-btn', runId, null, 650);
          await demo._clickEl('#yng-rem-btn', runId, null, 650);
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          await demo._clickEl('#yng-cap-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 550);
          if (state.rowsDone < 6) await demo._clickEl('#yng-cap-all', runId, null, 700);
          await demo._clickEl('#yng-check-btn', runId, null, 800);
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
        // 实时刷新中叉丝跳动数值
        const aLed = document.getElementById('yng-led-a');
        if (aLed && state.aligned) aLed.textContent = `${state.dispA.toFixed(3)} cm`;
        renderCanvas();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.aligned = false; state.focus = 0.35; state.mirrorZeroCm = 2.20;
        state.weightIdx = 0; state.branch = 'load'; state.dispA = 2.20; state.velA = 0;
        state.geomMeasured = false; state.rowsDone = 0; state.reportPassed = false;
        ['l-in', 'z-in', 'd-in', 'xup-in', 'xdn-in', 'D-in', 'da-out', 'e-out', 'ue-out'].forEach((id) => {
          const el = document.getElementById(`yng-${id}`); if (el) el.value = '';
        });
        for (let i = 0; i < WEIGHTS_KG.length; i++) {
          ['al', 'au', 'am'].forEach((k) => { const el = document.getElementById(`yng-${k}-${i}`); if (el) el.value = ''; });
        }
        const fb = document.getElementById('yng-feedback'); if (fb) fb.innerHTML = '';
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.aligned ? 'ok' : '', text: state.aligned ? '望远镜：已共轴' : '望远镜：未对准' },
          p2: { cls: 'ok', text: `负荷 ${WEIGHTS_KG[state.weightIdx].toFixed(3)} kg (${state.branch === 'load' ? '增重' : '减重'})` },
          p3: { cls: state.aligned ? 'ok' : 'warn', text: state.aligned ? `中叉丝 A=${state.dispA.toFixed(3)} cm` : '等待对准' }
        };
      },
      getCaution() {
        if (state.aligned && state.focus < 0.7) {
          return { text: '⚠ 课件 P14 提示：当前望远镜物镜未完全调焦，标尺像存在模糊与视差，请调至清晰后再读数！' };
        }
        return null;
      }
    };
  });
})(window);
