/* ==========================================================================
   实验 OP-02：用透射光栅测定光波波长
   1:1 苏州大学物理实验教学示范中心（吴茂成老师课件 P1~P23）
   仪器：汞灯 + 精密分光计（双游标 1'）+ 平面透射光栅 (300线/mm, d=3333.3nm)
   ========================================================================== */
(function (global) {
  'use strict';

  const TRUE_D_NM = 1e6 / 300; // 3333.333 nm (300 线/mm 标准教学平面透射光栅)
  const DELTA_LAMBDA_YELLOW = 2.11; // nm (Slide 8 & 21: Δλ = 2.11 nm)
  const HG_LINES = [
    { key: 'blue',    name: '蓝线',  lambda: 435.8,  color: '#60a5fa', glow: '#3b82f6' },
    { key: 'green',   name: '绿线',  lambda: 546.1,  color: '#4ade80', glow: '#22c55e' },
    { key: 'yellow1', name: '黄1线', lambda: 576.96, color: '#fde047', glow: '#eab308' },
    { key: 'yellow2', name: '黄2线', lambda: 579.07, color: '#fbbf24', glow: '#f59e0b' }
  ];

  function thetaDegFor(lambdaNm, k) {
    const s = (k * lambdaNm) / TRUE_D_NM;
    if (Math.abs(s) >= 1) return null;
    return (Math.asin(s) * 180) / Math.PI;
  }

  function normMin(m) { return ((m % 21600) + 21600) % 21600; }

  function fmtAngleMin(totalMin) {
    const m = normMin(totalMin);
    const d = Math.floor(m / 60);
    const mm = Math.round(m - d * 60);
    if (mm === 60) return `${String((d + 1) % 360).padStart(3, '0')}°00'`;
    return `${String(d).padStart(3, '0')}°${String(mm).padStart(2, '0')}'`;
  }

  function fmtDeltaMin(totalMin) {
    const absM = Math.abs(totalMin);
    const d = Math.floor(absM / 60);
    const mm = +(absM - d * 60).toFixed(1);
    return `${d}°${mm.toFixed(1).padStart(4, '0')}'`;
  }

  function parseAngleToMin(str) {
    if (str == null) return NaN;
    const s = String(str).trim();
    if (!s) return NaN;
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*[°度]\s*(\d+(?:\.\d+)?)?\s*['′分]?$/);
    if (m) return parseFloat(m[1]) * 60 + (m[2] ? parseFloat(m[2]) : 0);
    const v = parseFloat(s);
    return isNaN(v) ? NaN : v * 60;
  }

  function angDiffMin(a, b) {
    let d = Math.abs(a - b) % 21600;
    if (d > 10800) d = 21600 - d;
    return d;
  }

  global.SudaLab.registerPlugin('grating', function createGratingPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      lampOn: false,
      gratingAligned: false, // 入射光垂直光栅面 + 狭缝平行光栅刻痕
      grooveTilt: 4.5,       // 刻痕倾斜角（导致两侧谱线一高一低，需调螺丝 a 归零）
      telOffsetDeg: 0.0,     // 相对中央零级像(180°)的偏转角 (-24° .. +24°)
      baseZeroDeg: 180.0,    // 0 级中央极大所在刻度盘位置
      greenMeasured: false,
      allMeasured: false,
      reportPassed: false
    };

    let guideEngine = null;

    function getVerniers(telDeg, noiseSeed) {
      const n = noiseSeed ? Math.sin(noiseSeed * 13.7) * 0.45 : 0;
      const ecc = 2.1 * Math.sin((telDeg * Math.PI) / 180);
      const base = normMin(telDeg * 60);
      return {
        leftMin: normMin(base + ecc + n),
        rightMin: normMin(base + 10800 - ecc + n * 0.7)
      };
    }

    function drawBenchCanvas() {
      const c = document.getElementById('grat-bench-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 200;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#0d1520';
      ctx.fillRect(0, 0, W, H);

      const cx = W * 0.46, cy = H * 0.52;
      const R = Math.min(W, H) * 0.40;

      // Spectrometer graduated ring
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

      // Collimator on left (incident horizontal from left to right)
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#94a3b8';
      ctx.fillRect(14, cy - 9, cx - R - 8, 18);
      ctx.strokeRect(14, cy - 9, cx - R - 8, 18);
      ctx.fillStyle = state.lampOn ? '#a7f3d0' : '#475569';
      ctx.beginPath(); ctx.arc(10, cy, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '9px "Segoe UI", sans-serif';
      ctx.fillText('汞灯+准直管', 6, cy - 16);

      // Transmission grating slab at center
      ctx.save();
      ctx.translate(cx, cy);
      const misRad = state.gratingAligned ? 0 : 0.14;
      ctx.rotate(misRad);
      ctx.fillStyle = 'rgba(147, 197, 253, 0.35)';
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 2;
      ctx.fillRect(-3, -24, 6, 48);
      ctx.strokeRect(-3, -24, 6, 48);
      ctx.restore();

      // Diffracted rays when mercury lamp is ON
      if (state.lampOn) {
        // Incident white-cyan beam
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(cx - R + 6, cy); ctx.lineTo(cx, cy); ctx.stroke();

        // 0th order beam
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R + 18, cy); ctx.stroke();

        // ±1 & ±2 order spectral rays (exaggerated slightly in top-view for clarity)
        [-2, -1, 1, 2].forEach((k) => {
          HG_LINES.forEach((ln) => {
            const th = thetaDegFor(ln.lambda, k);
            if (th == null) return;
            const visualRad = ((th * 1.9) * Math.PI) / 180;
            ctx.strokeStyle = ln.color;
            ctx.globalAlpha = Math.abs(k) === 1 ? 0.72 : 0.35;
            ctx.lineWidth = Math.abs(k) === 1 ? 1.5 : 1.0;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + Math.cos(visualRad) * (R + 12), cy - Math.sin(visualRad) * (R + 12));
            ctx.stroke();
          });
        });
        ctx.globalAlpha = 1;
      }

      // Telescope arm
      const tVisRad = ((-state.telOffsetDeg * 1.9) * Math.PI) / 180;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tVisRad);
      ctx.fillStyle = '#1d4ed8';
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 1.4;
      ctx.fillRect(32, -6, R - 10, 12);
      ctx.strokeRect(32, -6, R - 10, 12);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(R + 22, -4, 9, 8);
      ctx.restore();

      // Legend & live order readout
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText(`偏角 θ = ${state.telOffsetDeg >= 0 ? '+' : ''}${state.telOffsetDeg.toFixed(3)}°`, 8, 14);
      ctx.fillStyle = state.gratingAligned ? '#4ade80' : '#fbbf24';
      ctx.fillText(state.gratingAligned ? '✓ 光栅正入射 · 刻痕与狭缝平行' : '⚠ 请先校准光栅垂直入射与刻痕平行', 8, H - 8);

      ctx.restore();
    }

    function drawEyepieceCanvas() {
      const c = document.getElementById('grat-eyepiece-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 230, H = 200;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = '#070b11';
      ctx.fillRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2;
      const rad = Math.min(W, H) * 0.41;

      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#0a0f18';
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

      // Reticle crosshairs
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy);
      ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad);
      ctx.stroke();

      // Render spectral lines inside FOV (1° = 140 px so 577.0nm & 579.1nm separated by 0.037° = 5.2 px are clearly resolved!)
      const PX_PER_DEG = 140;
      if (state.lampOn) {
        const tiltShift = state.gratingAligned ? 0 : state.grooveTilt;
        // Central k=0 bright white slit
        const x0 = cx + (0 - state.telOffsetDeg) * PX_PER_DEG;
        if (Math.abs(x0 - cx) < rad + 15) {
          ctx.save();
          ctx.strokeStyle = '#f8fafc';
          ctx.shadowColor = '#e2e8f0';
          ctx.shadowBlur = 12;
          ctx.lineWidth = 3.2;
          ctx.beginPath(); ctx.moveTo(x0, cy - 42); ctx.lineTo(x0, cy + 42); ctx.stroke();
          ctx.restore();
        }

        // k = ±1, ±2 mercury lines
        [-2, -1, 1, 2].forEach((k) => {
          HG_LINES.forEach((ln) => {
            const lineDeg = thetaDegFor(ln.lambda, k);
            if (lineDeg == null) return;
            const x = cx + (lineDeg - state.telOffsetDeg) * PX_PER_DEG;
            if (Math.abs(x - cx) < rad + 16) {
              const yOff = k * tiltShift * 3.5;
              ctx.save();
              ctx.strokeStyle = ln.color;
              ctx.shadowColor = ln.glow;
              ctx.shadowBlur = Math.abs(k) === 1 ? 10 : 5;
              ctx.lineWidth = Math.abs(k) === 1 ? 2.4 : 1.5;
              ctx.beginPath();
              ctx.moveTo(x, cy - 38 + yOff);
              ctx.lineTo(x, cy + 38 + yOff);
              ctx.stroke();
              ctx.restore();
            }
          });
        });
      }
      ctx.restore();

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();

      // Nearest spectral line detection badge
      let hitTxt = state.lampOn ? '转动望远镜寻找汞灯 ±1 级谱线' : '请先开启汞灯电源';
      if (state.lampOn) {
        if (Math.abs(state.telOffsetDeg) < 0.08) hitTxt = '对准：k=0 中央白亮像';
        else {
          for (const k of [-1, 1, -2, 2]) {
            for (const ln of HG_LINES) {
              const d = thetaDegFor(ln.lambda, k);
              if (d != null && Math.abs(state.telOffsetDeg - d) < 0.03) {
                hitTxt = `★ 竖丝对准：k=${k > 0 ? '+' : ''}${k} 级 ${ln.name} (${ln.lambda}nm)`;
              }
            }
          }
        }
      }
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 9.5px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(hitTxt, cx, H - 8);
      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="grat-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">汞灯 · 分光计 · 平面透射光栅衍射实验台</span>
            <span class="hw-box-model">标准绿线 λ = 546.1 nm · 双黄线 Δλ = 2.11 nm · 300 线/mm</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:9px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="grat-pwr-btn">汞灯电源：关</button>
              <button class="btn btn-sm btn-amber" id="grat-align-btn">校准光栅垂直入射 &amp; 刻痕平行</button>
            </div>
            <div style="display:flex;gap:6px;">
              <div class="led-display off" id="grat-v1-led" style="font-size:13px;padding:4px 9px;">φ左 ---</div>
              <div class="led-display off" id="grat-v2-led" style="font-size:13px;padding:4px 9px;">φ右 ---</div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:10px;margin-bottom:10px;">
            <div class="hw-canvas-frame">
              <canvas id="grat-bench-canvas" height="200"></canvas>
            </div>
            <div class="hw-canvas-frame">
              <canvas id="grat-eyepiece-canvas" height="200"></canvas>
            </div>
          </div>

          <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:800;margin-bottom:4px;">
              <span>望远镜偏转角 θ（相对中央 k=0 像）：</span>
              <strong id="grat-ang-val" style="font-family:var(--font-mono);color:#0f5c4e;">+0.000° (0°00.0')</strong>
            </div>
            <input type="range" class="lab-slider" id="grat-ang-slider" min="-22" max="22" step="0.005" value="0" />
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;">
              <button class="rc-preset-btn" data-grat-jump="0,0">k=0 中央</button>
              <button class="rc-preset-btn" data-grat-jump="green,1">绿 +1 级</button>
              <button class="rc-preset-btn" data-grat-jump="green,-1">绿 -1 级</button>
              <button class="rc-preset-btn" data-grat-jump="blue,1">蓝 +1 级</button>
              <button class="rc-preset-btn" data-grat-jump="blue,-1">蓝 -1 级</button>
              <button class="rc-preset-btn" data-grat-jump="yellow1,1">黄1 +1 级</button>
              <button class="rc-preset-btn" data-grat-jump="yellow1,-1">黄1 -1 级</button>
              <button class="rc-preset-btn" data-grat-jump="yellow2,1">黄2 +1 级</button>
              <button class="rc-preset-btn" data-grat-jump="yellow2,-1">黄2 -1 级</button>
            </div>
          </div>
        </div>
      `;

      const rowSpecs = [
        { id: 'g0', label: '绿 1' }, { id: 'g1', label: '绿 2' }, { id: 'g2', label: '绿 3' },
        { id: 'g3', label: '绿 4' }, { id: 'g4', label: '绿 5' },
        { id: 'blue', label: '蓝 1' }, { id: 'y1', label: '黄1' }, { id: 'y2', label: '黄2' }
      ];

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>表一：测量光栅常数 d 与汞灯谱线波长 λ（课件 P21）</span>
            <button class="btn btn-sm" id="grat-fill-all">采集全部 ±1 级读数</button>
          </div>
          <div class="report-table-wrap" style="max-height:205px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr><th>谱线</th><th>+1 φ左</th><th>+1 φ右</th><th>-1 φ'左</th><th>-1 φ'右</th><th>θ</th><th>结果</th></tr>
              </thead>
              <tbody>
                ${rowSpecs.map((r) => `
                  <tr>
                    <td class="readonly-cell">${r.label}</td>
                    <td><input class="suda-input" id="grat-l1-${r.id}" style="width:58px;" /></td>
                    <td><input class="suda-input" id="grat-r1-${r.id}" style="width:58px;" /></td>
                    <td><input class="suda-input" id="grat-l2-${r.id}" style="width:58px;" /></td>
                    <td><input class="suda-input" id="grat-r2-${r.id}" style="width:58px;" /></td>
                    <td><input class="suda-input" id="grat-th-${r.id}" style="width:56px;" readonly /></td>
                    <td><input class="suda-input" id="grat-res-${r.id}" style="width:62px;" readonly /></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">光栅常数 d (nm)：<input class="suda-input" id="grat-d-out" style="width:74px;" placeholder="3333.3" /></div>
            <div class="formula-note" style="margin:0;">双黄线角色散 D (10⁻⁴ rad/nm)：<input class="suda-input" id="grat-disp-out" style="width:62px;" placeholder="3.04" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="grat-check-btn" style="flex:1;">验算光栅常数 d、波长 λ 与角色散 D</button>
          <button class="btn" id="grat-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="grat-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《用透射光栅测定光波波长》核心公式（课件 P6–P23）</h4>
        <ul>
          <li><strong>光栅方程</strong>：<strong>d sin θ = k λ</strong>（k = 0, ±1, ±2, …），其中 d 为光栅常数，θ 为衍射角。</li>
          <li><strong>双游标测衍射角 θ</strong>：测 ±1 级左右游标得 <strong>θ = φ / 2 = ¼ (|φ<sub>左</sub> - φ'<sub>左</sub>| + |φ<sub>右</sub> - φ'<sub>右</sub>|)</strong>。</li>
          <li><strong>测光栅常数 d</strong>：由已知汞灯绿谱线 <strong>λ<sub>绿</sub> = 546.1 nm</strong> 重复测 5 次 ±1 级求 θ̄，得 <strong>d = 546.1 nm / sin θ̄</strong>。</li>
          <li><strong>测未知谱线波长</strong>：由 <strong>λ = d sin θ</strong> 分别求汞灯蓝线（435.8 nm）、黄1（577.0 nm）、黄2（579.1 nm）。</li>
          <li><strong>光栅角色散 D</strong>：理论 <strong>D = dθ/dλ = k / (d cos θ)</strong>；对汞灯双黄线（k=1, <strong>Δλ = 2.11 nm</strong>），由 <strong>D = Δθ / Δλ = (θ<sub>黄2</sub> - θ<sub>黄1</sub>) / 2.11 nm</strong>（Δθ 用弧度表示）求出。</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function computeRowThetaMin(id) {
      const l1 = parseAngleToMin(document.getElementById(`grat-l1-${id}`)?.value);
      const r1 = parseAngleToMin(document.getElementById(`grat-r1-${id}`)?.value);
      const l2 = parseAngleToMin(document.getElementById(`grat-l2-${id}`)?.value);
      const r2 = parseAngleToMin(document.getElementById(`grat-r2-${id}`)?.value);
      if ([l1, r1, l2, r2].some(isNaN)) return null;
      const thMin = 0.25 * (angDiffMin(l1, l2) + angDiffMin(r1, r2));
      const el = document.getElementById(`grat-th-${id}`);
      if (el) el.value = fmtDeltaMin(thMin);
      return thMin;
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('grat-pwr-btn', () => { state.lampOn = !state.lampOn; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      bind('grat-align-btn', () => {
        state.lampOn = true;
        state.gratingAligned = true;
        state.grooveTilt = 0;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成光栅面垂直入射及狭缝与光栅刻痕平行调节，两侧谱线已等高！');
        syncUI(); notifyChange();
      });

      const sl = document.getElementById('grat-ang-slider');
      if (sl) sl.addEventListener('input', () => { state.telOffsetDeg = parseFloat(sl.value); syncUI(); notifyChange(); });

      document.querySelectorAll('[data-grat-jump]').forEach((btn) => btn.addEventListener('click', () => {
        state.lampOn = true;
        const [key, kStr] = btn.getAttribute('data-grat-jump').split(',');
        const k = parseInt(kStr, 10);
        if (k === 0) state.telOffsetDeg = 0;
        else {
          const ln = HG_LINES.find((x) => x.key === key);
          if (ln) state.telOffsetDeg = thetaDegFor(ln.lambda, k);
        }
        if (key === 'green') state.greenMeasured = true;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      bind('grat-fill-all', () => {
        state.lampOn = true;
        state.gratingAligned = true;
        state.grooveTilt = 0;
        const fillOne = (rowId, lambdaNm, baseOffset, seed) => {
          const th = thetaDegFor(lambdaNm, 1);
          const vP = getVerniers(state.baseZeroDeg + baseOffset + th, seed);
          const vM = getVerniers(state.baseZeroDeg + baseOffset - th, seed + 7);
          document.getElementById(`grat-l1-${rowId}`).value = fmtAngleMin(vP.leftMin);
          document.getElementById(`grat-r1-${rowId}`).value = fmtAngleMin(vP.rightMin);
          document.getElementById(`grat-l2-${rowId}`).value = fmtAngleMin(vM.leftMin);
          document.getElementById(`grat-r2-${rowId}`).value = fmtAngleMin(vM.rightMin);
          computeRowThetaMin(rowId);
        };
        [0, 1, 2, 3, 4].forEach((i) => fillOne(`g${i}`, 546.1, i * 0.15, i + 1));
        fillOne('blue', 435.8, 0, 21);
        fillOne('y1', 576.96, 0, 31);
        fillOne('y2', 579.07, 0, 41);
        state.greenMeasured = true;
        state.allMeasured = true;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已采集绿线 5 组及蓝、黄1、黄2 ±1 级全部双游标衍射角数据！');
        notifyChange();
      });

      bind('grat-check-btn', () => {
        const gThs = [0, 1, 2, 3, 4].map((i) => computeRowThetaMin(`g${i}`)).filter((v) => v != null);
        const thBlue = computeRowThetaMin('blue');
        const thY1 = computeRowThetaMin('y1');
        const thY2 = computeRowThetaMin('y2');
        const fb = document.getElementById('grat-feedback');

        if (gThs.length < 5 || thBlue == null || thY1 == null || thY2 == null) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先采集 5 组绿线及蓝、黄1、黄2 的 ±1 级游标读数后再核对。</div>`;
          notifyChange();
          return;
        }

        const thGreenMeanRad = ((gThs.reduce((a, b) => a + b, 0) / 5) / 60) * (Math.PI / 180);
        const dCalc = 546.1 / Math.sin(thGreenMeanRad);
        const lamBlue = dCalc * Math.sin(((thBlue / 60) * Math.PI) / 180);
        const lamY1 = dCalc * Math.sin(((thY1 / 60) * Math.PI) / 180);
        const lamY2 = dCalc * Math.sin(((thY2 / 60) * Math.PI) / 180);
        const dThetaRad = ((thY2 - thY1) / 60) * (Math.PI / 180);
        const disp = (dThetaRad / DELTA_LAMBDA_YELLOW) * 1e4; // in 10^-4 rad/nm

        document.getElementById('grat-d-out').value = dCalc.toFixed(1);
        document.getElementById('grat-disp-out').value = disp.toFixed(2);
        [0, 1, 2, 3, 4].forEach((i) => { document.getElementById(`grat-res-g${i}`).value = `${dCalc.toFixed(1)}nm`; });
        document.getElementById('grat-res-blue').value = `${lamBlue.toFixed(1)}nm`;
        document.getElementById('grat-res-y1').value = `${lamY1.toFixed(1)}nm`;
        document.getElementById('grat-res-y2').value = `${lamY2.toFixed(1)}nm`;

        const ok = Math.abs(dCalc - TRUE_D_NM) < 35 && Math.abs(lamBlue - 435.8) < 5 && Math.abs(disp - 3.04) < 0.55;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 全部核对通过！光栅常数 <strong>d = ${dCalc.toFixed(1)} nm</strong>，测得 λ<sub>蓝</sub>=${lamBlue.toFixed(1)}nm、λ<sub>黄1</sub>=${lamY1.toFixed(1)}nm、λ<sub>黄2</sub>=${lamY2.toFixed(1)}nm，双黄线角色散 <strong>D = ${disp.toFixed(2)}×10⁻⁴ rad/nm</strong>！</div>`
            : `<div class="fb-item warn">计算值偏离理论值（d≈3333.3nm, D≈3.04×10⁻⁴ rad/nm），请核对 ±1 级游标读数。</div>`;
        }
        notifyChange();
      });

      bind('grat-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        const rows = ['g0', 'g1', 'g2', 'g3', 'g4', 'blue', 'y1', 'y2'];
        const names = ['绿 1', '绿 2', '绿 3', '绿 4', '绿 5', '蓝 1', '黄1', '黄2'];
        openExport([
          `# 苏州大学普通物理实验记录 · 用透射光栅测定光波波长`,
          `- 已知汞灯绿线 λ = 546.1 nm，双黄线 Δλ = 2.11 nm`,
          `- 测得光栅常数 d = ${g('grat-d-out')} nm，角色散 D = ${g('grat-disp-out')} × 10⁻⁴ rad/nm`,
          ``,
          `| 谱线 | +1 φ左 | +1 φ右 | -1 φ'左 | -1 φ'右 | θ | 结果 |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...rows.map((id, idx) => `| ${names[idx]} | ${g(`grat-l1-${id}`)} | ${g(`grat-r1-${id}`)} | ${g(`grat-l2-${id}`)} | ${g(`grat-r2-${id}`)} | ${g(`grat-th-${id}`)} | ${g(`grat-res-${id}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('grat-pwr-btn');
      if (pwr) { pwr.textContent = state.lampOn ? '汞灯电源：开' : '汞灯电源：关'; pwr.classList.toggle('btn-primary', state.lampOn); }
      const v = getVerniers(state.baseZeroDeg + state.telOffsetDeg, 0);
      const l1 = document.getElementById('grat-v1-led');
      const l2 = document.getElementById('grat-v2-led');
      if (l1) { l1.classList.toggle('off', !state.lampOn); l1.textContent = `φ左 ${fmtAngleMin(v.leftMin)}`; }
      if (l2) { l2.classList.toggle('off', !state.lampOn); l2.textContent = `φ右 ${fmtAngleMin(v.rightMin)}`; }
      const angEl = document.getElementById('grat-ang-val');
      if (angEl) angEl.textContent = `${state.telOffsetDeg >= 0 ? '+' : ''}${state.telOffsetDeg.toFixed(3)}° (${fmtDeltaMin(state.telOffsetDeg * 60)})`;
      const sl = document.getElementById('grat-ang-slider');
      if (sl) sl.value = String(state.telOffsetDeg.toFixed(3));

      drawBenchCanvas();
      drawEyepieceCanvas();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《用透射光栅测定光波波长》进度';
      const steps = [
        {
          id: 'gr-1', title: '开启汞灯并校准光栅垂直入射与刻痕平行', slideRef: 'P17',
          desc: '打开汞灯电源，观察目镜中倾斜的彩色谱线，点击「校准光栅垂直入射 & 刻痕平行」使入射光正入射且两侧谱线等高。',
          targets: ['#grat-pwr-btn', '#grat-align-btn'],
          checks: () => [{ text: '汞灯开启且光栅校准完毕', met: state.lampOn && state.gratingAligned }]
        },
        {
          id: 'gr-2', title: '观测汞灯 ±1 级绿谱线 (546.1 nm) 衍射角', slideRef: 'P19',
          desc: '转动望远镜至「绿 +1 级」与「绿 -1 级」（约 ±9°26\'），观察目镜中绿色亮线与竖丝重合及双游标读数。',
          targets: ['[data-grat-jump="green,1"]', '[data-grat-jump="green,-1"]'],
          checks: () => [{ text: '已观测 ±1 级绿谱线衍射位置', met: state.greenMeasured }]
        },
        {
          id: 'gr-3', title: '分辨蓝线及紧邻的汞灯双黄线 (577.0 / 579.1 nm)', slideRef: 'P8, P19',
          desc: '切换至「黄1 +1 级」与「黄2 +1 级」，在目镜视场中清晰分辨仅差 2.11 nm 的双黄谱线，再采集全部数据。',
          targets: ['[data-grat-jump="yellow1,1"]', '[data-grat-jump="yellow2,1"]', '#tab-btn-report'],
          checks: () => [{ text: '已完成绿(5次)、蓝、黄1、黄2 全部数据采集', met: state.allMeasured }]
        },
        {
          id: 'gr-4', title: '计算光栅常数 d、各谱线波长 λ 与角色散 D', slideRef: 'P21',
          desc: '在右侧实验报告点击「验算光栅常数 d、波长 λ 与角色散 D」核对全部结果！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '光栅常数 d、波长 λ 与角色散 D 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '用透射光栅测定光波波长', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `透射光栅演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#grat-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.lampOn) await demo._clickEl('#grat-pwr-btn', runId, null, 550);
          await demo._clickEl('#grat-align-btn', runId, null, 750);
        } else if (idx === 1) {
          state.lampOn = true; state.gratingAligned = true; syncUI();
          await demo._clickEl('[data-grat-jump="green,1"]', runId, null, 750);
          await demo._clickEl('[data-grat-jump="green,-1"]', runId, null, 750);
        } else if (idx === 2) {
          state.lampOn = true; state.gratingAligned = true; syncUI();
          demo._setNarration('观察目镜中紧邻的汞灯双黄线（577.0nm 与 579.1nm，相差 2.11nm），然后采集全部 ±1 级读数！', 0.5);
          await demo._clickEl('[data-grat-jump="yellow1,1"]', runId, null, 750);
          await demo._clickEl('[data-grat-jump="yellow2,1"]', runId, null, 750);
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#grat-fill-all', runId, null, 800);
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#grat-fill-all', runId, null, 700);
          await demo._clickEl('#grat-check-btn', runId, null, 800);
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
        state.lampOn = false; state.gratingAligned = false; state.grooveTilt = 4.5;
        state.telOffsetDeg = 0; state.greenMeasured = false; state.allMeasured = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.lampOn ? 'ok' : '', text: state.lampOn ? '汞灯：点亮' : '汞灯：关' },
          p2: { cls: state.gratingAligned ? 'ok' : 'warn', text: state.gratingAligned ? '光栅正入射：已调' : '光栅：待校准' },
          p3: { cls: 'ok', text: `偏转角 θ=${state.telOffsetDeg.toFixed(2)}°` }
        };
      },
      getCaution() { return null; }
    };
  });
})(window);
