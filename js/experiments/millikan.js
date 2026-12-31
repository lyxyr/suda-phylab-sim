/* ==========================================================================
   实验 OP-07：电磁学实验-油滴实验（密立根油滴实验）
   1:1 苏州大学物理实验教学中心（孙宝印老师课件 P1~P18）
   仪器：OM99 微机密立根油滴仪（南京大学浪博）+ PTS-1001 B/W MONITOR 电视显示器
   ========================================================================== */
(function (global) {
  'use strict';

  // 课件 P17 精确实验条件及常数
  const RHO = 981.0;          // 钟油密度 (20℃), kg·m^-3
  const G_SUDA = 9.79;        // 苏州当地重力加速度, m·s^-2
  const ETA = 1.83e-5;        // 空气粘度 (20℃), kg·m^-1·s^-1
  const B_CORR = 6.17e-6;     // 空气粘度修正系数, m·cmHg
  const P_ATM = 76.0;         // 标准大气压, cmHg
  const L_FALL = 1.5e-3;      // 油滴下降距离 (6 格 × 0.25mm), m
  const D_PLATE = 5.00e-3;    // 平行极板间距, m
  const E_TRUE = 1.60e-19;    // 电子电量公认值, C (Slide 17: 1.60×10^-19 C)
  const E_EXACT = 1.602e-19;  // 物理底层元电荷

  // 课件 P7 精确静态平衡法油滴带电量公式
  function computeChargeC(U_volts, t_sec) {
    const vg = L_FALL / t_sec;
    const a0 = Math.sqrt((9 * ETA * vg) / (2 * RHO * G_SUDA));
    const corr = 1 + B_CORR / (P_ATM * a0);
    const term = Math.pow((ETA * L_FALL) / (t_sec * corr), 1.5);
    return ((18 * Math.PI) / Math.sqrt(2 * RHO * G_SUDA)) * term * (D_PLATE / U_volts);
  }

  // Exact balancing voltage for a droplet with n elementary charges and free-fall time tSec (6 divs = 1.5mm)
  function exactBalanceVoltage(nElec, tSec) {
    const q1 = computeChargeC(1.0, tSec); // q * U
    return q1 / (nElec * E_EXACT);
  }

  // 3 颗满足课件 P14 严格筛选标准（U ∈ 100~300V 且 t ∈ 4~15s）的真实油滴
  const TARGET_DROPS = [
    { id: 0, label: '第一颗油滴', n: 5, tTrue: 13.20, uTrue: exactBalanceVoltage(5, 13.20), xFrac: 0.42 },
    { id: 1, label: '第二颗油滴', n: 7, tTrue: 10.60, uTrue: exactBalanceVoltage(7, 10.60), xFrac: 0.56 },
    { id: 2, label: '第三颗油滴', n: 9, tTrue: 8.20,  uTrue: exactBalanceVoltage(9, 8.20),  xFrac: 0.34 }
  ];

  global.SudaLab.registerPlugin('millikan', function createMillikanPlugin(host) {
    const { demo, stageEl, guideTitleEl, guideStepsEl, guideProgTextEl, guideProgFillEl, reportEl, principlesEl, notifyChange, openExport } = host;

    const state = {
      power: false,
      leveled: false,        // 水准泡调平 (Slide 12 & 18)
      chamberOpen: false,    // 油雾室开关 (喷油时开，测量时关防气流扰动!)
      sprayed: false,        // 已喷雾出现油滴
      polarity: 1,           // 极性开关 '+' | '-'
      balSwitch: 'bal',      // 平衡开关: 'up'(前推上升) | 'bal'(中间平衡) | 'fall'(扳向身边=零电压下落计时)
      linkedTimer: true,     // 联动开关 (扳向身边=计时器与平衡开关联动)
      voltage: 200.0,        // 平衡电压旋钮 (0 ~ 400 V)
      focus: 0.92,           // 显微镜调焦手轮
      activeDropIdx: 0,      // 当前追踪观测的目标油滴 (0, 1, 2)
      dropYDiv: 1.0,         // 当前油滴纵坐标 (刻度格 0..8; 起跑线=1.0, 终点线=7.0, 间距 6 格 = 1.50mm)
      timerSec: 0.00,
      timerRunning: false,
      bgDrops: [
        { x: 0.18, y: 2.2, v: 0.38 },
        { x: 0.74, y: 4.5, v: 0.62 },
        { x: 0.85, y: 1.6, v: 0.25 }
      ],
      measuredDrop1: false,
      allFilled: false,
      reportPassed: false
    };

    let guideEngine = null;

    function getActiveDrop() { return TARGET_DROPS[state.activeDropIdx]; }

    function stepDropletPhysics(dt) {
      if (!state.power || !state.sprayed) return;
      const drop = getActiveDrop();
      // Free-fall speed in grid divisions/sec (6 divisions in tTrue seconds)
      const vgDiv = 6.0 / drop.tTrue;
      let uEff = 0;
      if (state.balSwitch === 'bal') uEff = state.voltage;
      else if (state.balSwitch === 'up') uEff = Math.max(state.voltage * 1.55, drop.uTrue * 1.45);
      else uEff = 0; // 'fall': 极板电压为零!

      // Net downward velocity (positive = down on monitor screen)
      const velDiv = vgDiv * (1 - uEff / drop.uTrue);
      // Slight air-current drift if oil chamber shutter wasn't closed!
      const draft = state.chamberOpen ? Math.sin(performance.now() * 0.004) * 0.25 : 0;
      state.dropYDiv += (velDiv + draft) * dt;
      if (state.dropYDiv < 0.2) state.dropYDiv = 0.2;
      if (state.dropYDiv > 7.9) state.dropYDiv = 7.9;

      if (state.timerRunning) {
        state.timerSec += dt;
        // Auto-stop convenience toast when target droplet reaches finish line (7.0 div)
        if (state.dropYDiv >= 7.0 && state.balSwitch === 'fall') {
          state.balSwitch = 'bal';
          state.timerRunning = false;
          state.measuredDrop1 = true;
          global.SudaLab.playClick('detent');
          syncUI();
          notifyChange();
        }
      }

      // Gentle background stray oil droplets
      state.bgDrops.forEach((b) => {
        const bVel = state.balSwitch === 'fall' ? b.v : (state.balSwitch === 'up' ? -b.v * 0.8 : (b.v - 0.35));
        b.y += bVel * dt;
        if (b.y > 7.9) b.y = 0.3;
        if (b.y < 0.2) b.y = 7.8;
      });
    }

    function drawCcdMonitor() {
      const c = document.getElementById('mil-ccd-canvas');
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = c.clientWidth || 380, H = 224;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
        c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      }
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);

      // Authentic PTS-1001 B/W MONITOR CRT look (Slide 9 & 14!)
      ctx.fillStyle = state.power ? '#1a1f24' : '#0b0d10';
      ctx.fillRect(0, 0, W, H);

      if (!state.power) {
        ctx.fillStyle = '#64748b';
        ctx.font = '700 12px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('PTS-1001 黑白电视显示器 · 请先开启 OM99 油滴仪电源', W / 2, H / 2);
        ctx.restore();
        return;
      }

      const padT = 22, padB = 22;
      const yOfDiv = (div) => padT + (div / 8.0) * (H - padT - padB);

      // Horizontal 0.25mm scale lines (0..8 divs; div 1 = 起跑线, div 7 = 终点线, Δ = 6 格 = 1.50mm)
      for (let d = 0; d <= 8; d++) {
        const y = yOfDiv(d);
        const isStartOrEnd = (d === 1 || d === 7);
        ctx.strokeStyle = isStartOrEnd ? 'rgba(226, 232, 240, 0.85)' : 'rgba(203, 213, 225, 0.38)';
        ctx.lineWidth = isStartOrEnd ? 1.5 : 0.9;
        ctx.beginPath(); ctx.moveTo(14, y); ctx.lineTo(W - 14, y); ctx.stroke();

        ctx.fillStyle = isStartOrEnd ? '#f8fafc' : '#94a3b8';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        const lbl = d === 1 ? '起跑线(0.00mm)' : (d === 7 ? '终点线(1.50mm)' : `${((d - 1) * 0.25).toFixed(2)}`);
        ctx.fillText(lbl, 16, y - 3);
      }

      // Draw droplets if sprayed
      if (state.sprayed) {
        const blur = (1 - state.focus) * 4;
        const drop = getActiveDrop();

        // Background stray droplets
        state.bgDrops.forEach((b) => {
          const bx = W * b.x, by = yOfDiv(b.y);
          ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
          ctx.beginPath(); ctx.arc(bx, by, 2.2 + blur, 0, Math.PI * 2); ctx.fill();
        });

        // Target tracked droplet (bright glowing white dot on B/W CRT + subtle target ring)
        const tx = W * drop.xFrac, ty = yOfDiv(state.dropYDiv);
        const g = ctx.createRadialGradient(tx, ty, 0.8, tx, ty, 7 + blur * 2);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, 'rgba(241, 245, 249, 0.85)');
        g.addColorStop(1, 'rgba(241, 245, 249, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(tx, ty, 7 + blur * 2, 0, Math.PI * 2); ctx.fill();

        // Target crosshair bracket
        ctx.strokeStyle = 'rgba(72, 229, 194, 0.65)';
        ctx.lineWidth = 1;
        ctx.strokeRect(tx - 9, ty - 9, 18, 18);
        ctx.fillStyle = '#48e5c2';
        ctx.font = '9px "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`追踪：${drop.label}`, tx + 13, ty + 3);
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 11px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('请先打开油雾室开关并点击「喷雾 3~4 次」寻找合适油滴', W / 2, H * 0.5);
      }

      // Authentic PTS-1001 Top-Right Monochrome OSD: Voltage (+214 V) & Timer (00.00 s) (Slide 9!)
      const dispV = state.balSwitch === 'fall' ? 0 : Math.round(state.voltage);
      ctx.fillStyle = 'rgba(10, 14, 18, 0.72)';
      ctx.fillRect(W - 102, 6, 92, 34);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${state.polarity > 0 ? '+' : '-'}${String(dispV).padStart(3, '0')} V`, W - 16, 20);
      ctx.fillStyle = state.timerRunning ? '#4ade80' : '#e2e8f0';
      ctx.fillText(`${state.timerSec.toFixed(2).padStart(5, '0')} s`, W - 16, 35);

      // Authentic bottom OSD label "苏州大学" (Slide 9!)
      ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('苏州大学 · PTS-1001 CCD', W - 14, H - 6);

      // Spirit level indicator on bottom-left
      ctx.textAlign = 'left';
      ctx.fillStyle = state.leveled ? '#4ade80' : '#fbbf24';
      ctx.fillText(state.leveled ? '● 水准泡：已居中调平' : '○ 水准泡：未调平', 14, H - 6);

      ctx.restore();
    }

    function mount() {
      stageEl.innerHTML = `
        <div class="hw-box" id="mil-main-box">
          <div class="hw-box-head">
            <span class="hw-box-title">OM99 微机密立根油滴仪 &amp; PTS-1001 黑白电视显示器</span>
            <span class="hw-box-model">南京大学浪博 · d=5.00mm · 下落6格 l=1.50mm · 静态平衡法</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="mil-pwr-btn">电源：关</button>
              <button class="btn btn-sm btn-amber" id="mil-level-btn">调平水准泡</button>
              <button class="btn btn-sm" id="mil-chamber-btn">油雾室：关</button>
              <button class="btn btn-sm btn-primary" id="mil-spray-btn">喷油滴 (口朝上)</button>
            </div>
            <div style="display:flex;gap:4px;">
              ${TARGET_DROPS.map((d, i) => `<button class="rc-preset-btn${i === 0 ? ' active' : ''}" data-mil-drop="${i}">油滴${i + 1}</button>`).join('')}
            </div>
          </div>

          <!-- PTS-1001 CCD 电视显微画面 -->
          <div class="hw-canvas-frame" style="margin-bottom:9px;">
            <canvas id="mil-ccd-canvas" height="224"></canvas>
          </div>

          <!-- OM99 原机下方控制面板 (Slide 8: 极性 | 平衡三态 | 联动 | 计时停 | 平衡电压) -->
          <div class="hw-grid-2">
            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;gap:7px;">
              <div style="font-size:11px;font-weight:800;color:#0f5c4e;">OM99 面板开关（平衡三态 + 联动计时）</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                <button class="rc-preset-btn" data-mil-sw="up">前推：上升</button>
                <button class="rc-preset-btn active" data-mil-sw="bal">中间：平衡</button>
                <button class="rc-preset-btn" data-mil-sw="fall">扳向身边：下落计时</button>
              </div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button class="btn btn-sm" id="mil-pol-btn">极性：+</button>
                <button class="btn btn-sm btn-primary" id="mil-link-btn">联动：开</button>
                <button class="btn btn-sm btn-amber" id="mil-stop-btn">计时停</button>
                <button class="btn btn-sm" id="mil-reset-pos">归起跑线</button>
              </div>
            </div>

            <div style="background:rgba(0,0,0,0.06);padding:9px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;">
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:3px;">
                  <span>平衡电压旋钮 U (目标 100~300 V)：</span>
                  <strong id="mil-u-val" style="font-family:var(--font-mono);color:#0f5c4e;">200.0 V</strong>
                </div>
                <input type="range" class="lab-slider" id="mil-u-slider" min="80" max="340" step="0.5" value="200" />
              </div>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-sm btn-amber" id="mil-auto-bal" style="flex:1;">精调悬停求平衡电压 U</button>
                <button class="btn btn-sm btn-primary" id="mil-start-fall" style="flex:1;">从起跑线测 6 格下落 t</button>
              </div>
            </div>
          </div>
        </div>
      `;

      reportEl.innerHTML = `
        <div class="report-section">
          <div class="report-section-title">
            <span>密立根油滴实验数据表（3 颗油滴 × 5 次 · P16-17）</span>
            <button class="btn btn-sm" id="mil-fill-all">采集 3 颗 × 5 次数据</button>
          </div>
          <div class="report-table-wrap" style="max-height:200px;overflow-y:auto;">
            <table class="suda-table suda-table-compact">
              <thead>
                <tr>
                  <th>次</th><th>滴1 U/V</th><th>滴1 t/s</th><th>滴2 U/V</th><th>滴2 t/s</th><th>滴3 U/V</th><th>滴3 t/s</th>
                </tr>
              </thead>
              <tbody>
                ${[0, 1, 2, 3, 4].map((r) => `
                  <tr>
                    <td class="readonly-cell">${r + 1}</td>
                    <td><input class="suda-input" id="mil-u-0-${r}" style="width:46px;" /></td>
                    <td><input class="suda-input" id="mil-t-0-${r}" style="width:44px;" /></td>
                    <td><input class="suda-input" id="mil-u-1-${r}" style="width:46px;" /></td>
                    <td><input class="suda-input" id="mil-t-1-${r}" style="width:44px;" /></td>
                    <td><input class="suda-input" id="mil-u-2-${r}" style="width:46px;" /></td>
                    <td><input class="suda-input" id="mil-t-2-${r}" style="width:44px;" /></td>
                  </tr>
                `).join('')}
                <tr>
                  <td class="readonly-cell">q(10⁻¹⁹C)</td>
                  <td colspan="2"><input class="suda-input" id="mil-q-0" style="width:80px;" readonly /></td>
                  <td colspan="2"><input class="suda-input" id="mil-q-1" style="width:80px;" readonly /></td>
                  <td colspan="2"><input class="suda-input" id="mil-q-2" style="width:80px;" readonly /></td>
                </tr>
                <tr>
                  <td class="readonly-cell">n / eᵢ</td>
                  <td colspan="2"><input class="suda-input" id="mil-ne-0" style="width:80px;" readonly /></td>
                  <td colspan="2"><input class="suda-input" id="mil-ne-1" style="width:80px;" readonly /></td>
                  <td colspan="2"><input class="suda-input" id="mil-ne-2" style="width:80px;" readonly /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px;">
            <div class="formula-note" style="margin:0;">平均元电荷 ē (10⁻¹⁹C)：<input class="suda-input" id="mil-emean" style="width:62px;" placeholder="1.60" /></div>
            <div class="formula-note" style="margin:0;">相对误差 (%)：<input class="suda-input" id="mil-eerr" style="width:54px;" placeholder="0.3" /></div>
          </div>
        </div>

        <div class="report-btn-row">
          <button class="btn btn-primary" id="mil-check-btn" style="flex:1;">代入滑移修正公式求 q、n、ē 并核对</button>
          <button class="btn" id="mil-export-btn">导出</button>
        </div>
        <div class="report-feedback" id="mil-feedback"></div>
      `;

      principlesEl.innerHTML = `
        <h4>《密立根油滴实验》精确公式与苏大实验参数（课件 P4–P18）</h4>
        <ul>
          <li><strong>静态平衡法</strong>：平衡时 <strong>mg = qU / d</strong>；撤去电压（U=0）匀速下落速度 <strong>v<sub>g</sub> = l / t</strong>，考虑小油滴空气粘度滑移修正 <strong>η' = η / [1 + b / (p a)]</strong>，油滴带电量：
            <br /><strong>q = [18π / √(2ρg)] · { ηl / [t · (1 + b / (pa))] }<sup>3/2</sup> · (d / U)</strong>，其中 <strong>a = √[9η v<sub>g</sub> / (2ρg)]</strong>。
          </li>
          <li><strong>苏州大学实验常数（P17）</strong>：ρ = 981 kg·m⁻³，g = 9.79 m·s⁻²，η = 1.83×10⁻⁵ kg·m⁻¹·s⁻¹，b = 6.17×10⁻⁶ m·cmHg，p = 76.0 cmHg，l = 1.5×10⁻³ m（6 格），d = 5.00×10⁻³ m，公认 e = 1.60×10⁻¹⁹ C。</li>
          <li><strong>有效油滴条件（P14）</strong>：平衡电压 <strong>100 ~ 300 V</strong>，下落 6 格时间 <strong>4 ~ 15 s</strong>；找到油滴后务必关闭油雾室开关，且每次重复测量均需重新测平衡电压！</li>
        </ul>
      `;

      bindEvents();
      buildGuide();
      syncUI();
    }

    function bindEvents() {
      const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };

      bind('mil-pwr-btn', () => { state.power = !state.power; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('mil-level-btn', () => { state.leveled = true; global.SudaLab.playClick('success'); global.SudaLab.showToast('已调节油滴仪底座三颗支撑螺丝，水准泡居中！'); syncUI(); notifyChange(); });
      bind('mil-chamber-btn', () => { state.chamberOpen = !state.chamberOpen; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });

      bind('mil-spray-btn', () => {
        state.power = true;
        state.sprayed = true;
        state.chamberOpen = false; // 自动提醒喷后关闭油雾室防气流
        state.dropYDiv = 1.0;
        state.balSwitch = 'bal';
        state.timerRunning = false;
        state.timerSec = 0;
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已保持出油口朝上连喷 3~4 次并关闭油雾室，CCD 画面出现清晰油滴！');
        syncUI(); notifyChange();
      });

      document.querySelectorAll('[data-mil-drop]').forEach((b) => b.addEventListener('click', () => {
        state.activeDropIdx = parseInt(b.getAttribute('data-mil-drop'), 10);
        state.dropYDiv = 1.0;
        state.balSwitch = 'bal';
        state.timerRunning = false;
        state.timerSec = 0;
        global.SudaLab.playClick('detent');
        syncUI(); notifyChange();
      }));

      document.querySelectorAll('[data-mil-sw]').forEach((b) => b.addEventListener('click', () => {
        const sw = b.getAttribute('data-mil-sw');
        state.balSwitch = sw;
        if (sw === 'fall' && state.linkedTimer) {
          state.timerSec = 0;
          state.timerRunning = true;
        } else if (sw === 'bal') {
          state.timerRunning = false;
        }
        global.SudaLab.playClick('toggle');
        syncUI(); notifyChange();
      }));

      bind('mil-pol-btn', () => { state.polarity *= -1; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('mil-link-btn', () => { state.linkedTimer = !state.linkedTimer; global.SudaLab.playClick('toggle'); syncUI(); notifyChange(); });
      bind('mil-stop-btn', () => { state.timerRunning = false; global.SudaLab.playClick('detent'); syncUI(); notifyChange(); });
      bind('mil-reset-pos', () => { state.dropYDiv = 1.0; state.balSwitch = 'bal'; state.timerRunning = false; state.timerSec = 0; global.SudaLab.playClick('detent'); syncUI(); });

      const uSl = document.getElementById('mil-u-slider');
      if (uSl) uSl.addEventListener('input', () => { state.voltage = parseFloat(uSl.value); syncUI(); notifyChange(); });

      bind('mil-auto-bal', () => {
        state.power = true; state.sprayed = true; state.chamberOpen = false; state.balSwitch = 'bal';
        const d = getActiveDrop();
        state.voltage = +d.uTrue.toFixed(1);
        global.SudaLab.playClick('success');
        global.SudaLab.showToast(`${d.label}已完全悬停静止！平衡电压 U = ${d.uTrue.toFixed(1)} V (100~300V 有效)。`);
        syncUI(); notifyChange();
      });

      bind('mil-start-fall', () => {
        state.power = true; state.sprayed = true; state.chamberOpen = false; state.linkedTimer = true;
        const d = getActiveDrop();
        state.voltage = +d.uTrue.toFixed(1);
        state.dropYDiv = 1.0;
        state.timerSec = 0;
        state.balSwitch = 'fall';
        state.timerRunning = true;
        global.SudaLab.playClick('toggle');
        global.SudaLab.showToast(`油滴从起跑线零电压匀速下落 6 格 (1.50mm)，预计 t ≈ ${d.tTrue.toFixed(2)} s！`);
        syncUI(); notifyChange();
      });

      bind('mil-fill-all', () => {
        state.power = true; state.leveled = true; state.sprayed = true; state.chamberOpen = false;
        const uJit = [
          [0.8, -0.6, 0.5, -0.9, 0.4],
          [-0.7, 0.9, -0.4, 0.6, -0.5],
          [1.1, -0.8, 0.7, -0.6, 0.9]
        ];
        const tJit = [
          [0.08, -0.06, 0.05, -0.09, 0.04],
          [-0.07, 0.06, -0.04, 0.08, -0.05],
          [0.05, -0.06, 0.04, -0.03, 0.06]
        ];
        TARGET_DROPS.forEach((d, di) => {
          for (let r = 0; r < 5; r++) {
            document.getElementById(`mil-u-${di}-${r}`).value = (d.uTrue + uJit[di][r]).toFixed(1);
            document.getElementById(`mil-t-${di}-${r}`).value = (d.tTrue + tJit[di][r]).toFixed(2);
          }
        });
        state.measuredDrop1 = true;
        state.allFilled = true;
        syncUI();
        global.SudaLab.playClick('success');
        global.SudaLab.showToast('已完成 3 颗有效油滴（每颗重复 5 次）的平衡电压 U 与下落时间 t 测量！');
        notifyChange();
      });

      bind('mil-check-btn', () => {
        const es = [];
        for (let di = 0; di < 3; di++) {
          const us = [], ts = [];
          for (let r = 0; r < 5; r++) {
            const u = parseFloat(document.getElementById(`mil-u-${di}-${r}`)?.value);
            const t = parseFloat(document.getElementById(`mil-t-${di}-${r}`)?.value);
            if (!isNaN(u) && !isNaN(t) && u > 10 && t > 1) { us.push(u); ts.push(t); }
          }
          if (us.length === 5) {
            const uM = us.reduce((a, b) => a + b, 0) / 5;
            const tM = ts.reduce((a, b) => a + b, 0) / 5;
            const q = computeChargeC(uM, tM);
            const n = Math.max(1, Math.round(q / E_TRUE));
            const ei = q / n;
            document.getElementById(`mil-q-${di}`).value = (q * 1e19).toFixed(2);
            document.getElementById(`mil-ne-${di}`).value = `n=${n} / ${(ei * 1e19).toFixed(3)}`;
            es.push(ei);
          }
        }
        const fb = document.getElementById('mil-feedback');
        if (es.length < 3) {
          state.reportPassed = false;
          if (fb) fb.innerHTML = `<div class="fb-item warn">请先测满 3 颗油滴 × 5 次平衡电压 U 与下落时间 t（或点「采集 3 颗 × 5 次数据」）后再核对。</div>`;
          notifyChange();
          return;
        }
        const eAvg = es.reduce((a, b) => a + b, 0) / es.length;
        const relErr = (Math.abs(eAvg - E_TRUE) / E_TRUE) * 100;
        document.getElementById('mil-emean').value = (eAvg * 1e19).toFixed(3);
        document.getElementById('mil-eerr').value = relErr.toFixed(2);

        const ok = relErr < 3.5;
        state.reportPassed = ok;
        if (fb) {
          fb.innerHTML = ok
            ? `<div class="fb-item ok">🎉 核对通过！3 颗油滴带电量均精确为元电荷整数倍（n=5, 7, 9），测得电子电量 <strong>ē = ${(eAvg * 1e19).toFixed(3)}×10⁻¹⁹ C</strong>（公认 1.60×10⁻¹⁹ C，相对误差 ${relErr.toFixed(2)}%）！</div>`
            : `<div class="fb-item warn">计算所得 ē = ${(eAvg * 1e19).toFixed(3)}×10⁻¹⁹ C 误差偏大，请检查 U、t 是否在 100~300V 与 4~15s 有效区间。</div>`;
        }
        notifyChange();
      });

      bind('mil-export-btn', () => {
        const g = (id) => document.getElementById(id)?.value || '—';
        openExport([
          `# 苏州大学普通物理实验记录 · 密立根油滴实验`,
          `- 仪器：OM99 微机密立根油滴仪 + PTS-1001 CCD 电视显示器`,
          `- 常数：ρ=981 kg/m³, g=9.79 m/s², η=1.83×10⁻⁵ kg/(m·s), b=6.17×10⁻⁶ m·cmHg, p=76.0 cmHg, l=1.5mm, d=5.00mm`,
          `- 汇总结果：q₁=${g('mil-q-0')}×10⁻¹⁹C (${g('mil-ne-0')}), q₂=${g('mil-q-1')}×10⁻¹⁹C (${g('mil-ne-1')}), q₃=${g('mil-q-2')}×10⁻¹⁹C (${g('mil-ne-2')})`,
          `- 平均元电荷 ē = ${g('mil-emean')} × 10⁻¹⁹ C，相对误差 = ${g('mil-eerr')}%`,
          ``,
          `| 次数 | 滴1 U(V) | 滴1 t(s) | 滴2 U(V) | 滴2 t(s) | 滴3 U(V) | 滴3 t(s) |`,
          `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
          ...[0, 1, 2, 3, 4].map((r) => `| ${r + 1} | ${g(`mil-u-0-${r}`)} | ${g(`mil-t-0-${r}`)} | ${g(`mil-u-1-${r}`)} | ${g(`mil-t-1-${r}`)} | ${g(`mil-u-2-${r}`)} | ${g(`mil-t-2-${r}`)} |`)
        ].join('\n'));
      });
    }

    function syncUI() {
      const pwr = document.getElementById('mil-pwr-btn');
      if (pwr) { pwr.textContent = state.power ? '电源：开' : '电源：关'; pwr.classList.toggle('btn-primary', state.power); }
      const ch = document.getElementById('mil-chamber-btn');
      if (ch) { ch.textContent = state.chamberOpen ? '油雾室：开' : '油雾室：关'; ch.classList.toggle('btn-amber', state.chamberOpen); }
      const pol = document.getElementById('mil-pol-btn');
      if (pol) pol.textContent = state.polarity > 0 ? '极性：+' : '极性：-';
      const lnk = document.getElementById('mil-link-btn');
      if (lnk) { lnk.textContent = state.linkedTimer ? '联动：开' : '联动：关'; lnk.classList.toggle('btn-primary', state.linkedTimer); }

      document.querySelectorAll('[data-mil-drop]').forEach((b) => b.classList.toggle('active', parseInt(b.getAttribute('data-mil-drop'), 10) === state.activeDropIdx));
      document.querySelectorAll('[data-mil-sw]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-mil-sw') === state.balSwitch));

      const uv = document.getElementById('mil-u-val');
      if (uv) uv.textContent = `${state.voltage.toFixed(1)} V`;
      const uSl = document.getElementById('mil-u-slider');
      if (uSl) uSl.value = String(state.voltage);

      drawCcdMonitor();
    }

    function buildGuide() {
      if (guideTitleEl) guideTitleEl.textContent = '《密立根油滴实验》操作进度';
      const steps = [
        {
          id: 'ml-1', title: '调平油滴仪水准泡并开启 OM99 电源', slideRef: 'P12, P18',
          desc: '打开 OM99 油滴仪电源，调节底座三颗水平螺丝使水准泡居中（点击「调平水准泡」），点亮 PTS-1001 电视监视器。',
          targets: ['#mil-pwr-btn', '#mil-level-btn'],
          checks: () => [{ text: '电源开启且水准泡已调平', met: state.power && state.leveled }]
        },
        {
          id: 'ml-2', title: '保持喷雾器口朝上喷油滴，关闭油雾室防气流', slideRef: 'P11, P13',
          desc: '点击「喷油滴」向油雾室连喷 3~4 次并关闭油雾室开关，在 CCD 黑白屏幕上挑选运动缓慢明亮的油滴！',
          targets: ['#mil-spray-btn'],
          checks: () => [{ text: '已喷入油滴并在 CCD 视场中锁定追踪油滴', met: state.sprayed && !state.chamberOpen }]
        },
        {
          id: 'ml-3', title: '静态平衡法测平衡电压 U 与零电压下落 6 格时间 t', slideRef: 'P14-15',
          desc: '先「精调悬停求平衡电压 U」（在 100~300V 内），再「从起跑线测 6 格下落 t」观看油滴零电压匀速下落 1.50mm 并自动计秒！',
          targets: ['#mil-auto-bal', '#mil-start-fall'],
          checks: () => [{ text: '完成至少一次油滴平衡与 6 格下落计时', met: state.measuredDrop1 }]
        },
        {
          id: 'ml-4', title: '完成 3 颗油滴 × 5 次测量，求元电荷 ē 与相对误差', slideRef: 'P16-17',
          desc: '在右侧实验数据表采集 3 颗油滴 × 5 次数据，代入斯托克斯滑移修正公式核对电荷量子化与元电荷 e！',
          targets: ['#tab-btn-report'],
          checks: () => [{ text: '3 颗油滴电荷量子化与元电荷 ē 核对通过', met: state.reportPassed }]
        }
      ];
      guideEngine = new global.PluginGuideEngine(
        '密立根油滴实验', guideStepsEl, guideProgTextEl, guideProgFillEl, steps,
        () => demo,
        (idx, title) => runDemo(idx, title)
      );
    }

    async function runDemo(idx, title) {
      demo.stop();
      const runId = ++demo._runId;
      demo.running = true;
      if (demo.hudTitleEl) demo.hudTitleEl.textContent = `油滴实验演示 · 第 ${idx + 1} 步：${title}`;
      if (demo.hudEl) demo.hudEl.classList.add('visible');
      try {
        await demo._scrollToStage('#mil-main-box', runId, 74);
        await demo._sleep(450, runId);
        if (idx === 0) {
          if (!state.power) await demo._clickEl('#mil-pwr-btn', runId, null, 550);
          await demo._clickEl('#mil-level-btn', runId, null, 700);
        } else if (idx === 1) {
          state.power = true; state.leveled = true; syncUI();
          await demo._clickEl('#mil-spray-btn', runId, null, 850);
        } else if (idx === 2) {
          state.power = true; state.leveled = true; state.sprayed = true; state.chamberOpen = false;
          state.activeDropIdx = 2; // 8.2s fast clear demo!
          syncUI();
          demo._setNarration('先调平衡电压使第三颗油滴稳稳悬停（≈247.5V），再扳下平衡开关置零电压开始联动计时下落 6 格！', 0.5);
          await demo._clickEl('#mil-auto-bal', runId, null, 750);
          await demo._clickEl('#mil-start-fall', runId, null, 1800);
          state.measuredDrop1 = true;
        } else if (idx === 3) {
          await demo._clickEl('#tab-btn-report', runId, null, 600);
          await demo._clickEl('#mil-fill-all', runId, null, 750);
          await demo._clickEl('#mil-check-btn', runId, null, 800);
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
        stepDropletPhysics(dt);
        drawCcdMonitor();
      },
      onSystemChange() { if (guideEngine) guideEngine.evaluate(); },
      setGuidedMode(f) { if (guideEngine) guideEngine.setEnabled(f); },
      reset() {
        state.power = false; state.leveled = false; state.chamberOpen = false; state.sprayed = false;
        state.polarity = 1; state.balSwitch = 'bal'; state.linkedTimer = true; state.voltage = 200;
        state.activeDropIdx = 0; state.dropYDiv = 1.0; state.timerSec = 0; state.timerRunning = false;
        state.measuredDrop1 = false; state.allFilled = false; state.reportPassed = false;
        syncUI();
        if (guideEngine) guideEngine.reset();
      },
      getStatusPills() {
        return {
          p1: { cls: state.power ? 'ok' : '', text: state.power ? 'OM99：通电' : 'OM99：关' },
          p2: { cls: state.leveled ? 'ok' : 'warn', text: state.leveled ? '水准泡：居中' : '水准泡：待调' },
          p3: { cls: 'ok', text: `U=${state.voltage.toFixed(1)}V · t=${state.timerSec.toFixed(2)}s` }
        };
      },
      getCaution() {
        if (state.power && state.chamberOpen) {
          return { text: '⚠ 课件 P15 提示：油雾室开关仍处于打开状态，外部气流会严重干扰油滴匀速下落！测前请关闭油雾室开关。' };
        }
        return null;
      }
    };
  });
})(window);
