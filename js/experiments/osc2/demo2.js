/* ==========================================================================
   《示波器的使用（二）》慢速交互动画示范脚本 (复用 DemoAnimator 虚拟指针、暂停与滚屏引擎)
   ========================================================================== */
(function (global) {
  'use strict';

  class Osc2DemoRunner {
    constructor(animator, ctx) {
      this.anim = animator;
      this.ctx = ctx; // { osc, sig, sdg, rc, setExp2Wiring, guide2 }
    }

    async playExp2Step(idx, stepTitle) {
      const a = this.anim;
      a.stop();
      const runId = ++a._runId;
      a.running = true;

      if (a.hudTitleEl) a.hudTitleEl.textContent = `示波器（二）演示 · 第 ${idx + 1} 步：${stepTitle}`;
      if (a.hudEl) a.hudEl.classList.add('visible');
      a._setNarration('正在滚动画面聚焦至对应仪器，请稍候……', 0.03);

      try {
        const primaryTarget = (idx === 1) ? '#rc-r-box' : (idx === 2 ? '#sdg-chassis' : (idx === 7 ? '#tab-btn-report' : '#osc-chassis'));
        await a._scrollToStage(primaryTarget, runId, 74);

        const stEl = document.querySelector(primaryTarget);
        if (stEl) {
          const r = stEl.getBoundingClientRect();
          a._placeCursor(r.left + r.width * 0.5, Math.max(110, r.top + 70));
        }
        await a._sleep(650, runId);

        switch (idx) {
          case 0: await this._step1WireRC(runId); break;
          case 1: await this._step2RCBoxes(runId); break;
          case 2: await this._step3SDG(runId); break;
          case 3: await this._step4DualTrace(runId); break;
          case 4: await this._step5MeasureDt(runId); break;
          case 5: await this._step6WireLiss(runId); break;
          case 6: await this._step7LissFreqs(runId); break;
          case 7: await this._step8Report(runId); break;
        }
        a._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！你可以手动调节其他 R / f 组合继续测满整张表。`, 1);
        await a._sleep(1500, runId);
      } catch (err) {
        if (err && err.message !== 'DEMO_CANCELLED') console.error(err);
      } finally {
        if (runId === a._runId) {
          a.stop();
          if (this.ctx.onSystemUpdate) this.ctx.onSystemUpdate();
        }
      }
    }

    async _step1WireRC(runId) {
      const a = this.anim;
      a._setNarration('① 点击桌面接线条的「RC 相位差接线」，将 SDG1010、电容箱、电阻箱串联，CH1 接总电压 U，CH2 接电阻电压 U_R', 0.45);
      await a._sleep(600, runId);
      await a._clickEl('#wire2-rc', runId, null, 850);
    }

    async _step2RCBoxes(runId) {
      const a = this.anim;
      const { rc } = this.ctx;
      a._setNarration('① 先看四盘电容箱：点击「×0.1μF」旋钮（或下方 0.500μF 快捷档），将电容设为 C = 0.500 μF', 0.4);
      await a._sleep(600, runId);
      await a._scrollToStage('#rc-c-box', runId, 86);
      // Animate stepping C digit to 5!
      const cKnobSel = '#c-d1 .decade-knob';
      if (Math.abs(rc.getC_uF() - 0.5) > 0.002) {
        rc.cBox.setDigits([0, 1, 0, 0], false);
        await a._moveTo(cKnobSel, runId, 700);
        for (let d = 2; d <= 5; d++) {
          await a._clickEl(cKnobSel, runId, () => {
            rc.cBox.setDigit(1, d, false);
            if (global.SudaLab) global.SudaLab.playClick('detent');
          }, 420);
        }
      } else {
        await a._clickEl('[data-c-preset="0.5"]', runId, null, 600);
      }

      a._setNarration('② 再看 ZX21a 六盘电阻箱：将「×100Ω」旋钮旋至 2，得到第一组阻值 R = 200.0 Ω（注意不能留 0Ω）', 0.88);
      await a._sleep(620, runId);
      await a._scrollToStage('#rc-r-box', runId, 86);
      rc.rBox.setDigits([0, 0, 0, 0, 0, 0], false);
      const rKnobSel = '#r-d2 .decade-knob';
      await a._moveTo(rKnobSel, runId, 700);
      for (let d = 1; d <= 2; d++) {
        await a._clickEl(rKnobSel, runId, () => {
          rc.rBox.setDigit(2, d, false);
          if (global.SudaLab) global.SudaLab.playClick('detent');
        }, 520);
      }
    }

    async _step3SDG(runId) {
      const a = this.anim;
      const { sdg } = this.ctx;
      await a._scrollToStage('#sdg-chassis', runId, 80);

      if (!sdg.power) {
        a._setNarration('① 按下 SIGLENT SDG1010 左下角电源键开机', 0.25);
        await a._sleep(560, runId);
        await a._clickEl('#sdg-power-btn', runId, null, 650);
      }

      a._setNarration('② 设置输出波形为正弦波，点击 500 Hz 频率档（表 1 第一组频率）', 0.58);
      await a._sleep(560, runId);
      sdg.setWaveform('Sine');
      await a._clickEl('#sdg-freq-500', runId, null, 680);

      if (!sdg.outputCh1) {
        a._setNarration('③ 按下 CH1 上方 Output 键——绿灯亮起，开始向 RC 电路输出 500 Hz 正弦信号！', 0.92);
        await a._sleep(560, runId);
        await a._clickEl('#sdg-out-ch1', runId, null, 760);
      }
    }

    async _step4DualTrace(runId) {
      const a = this.anim;
      const { osc, sdg, rc, setExp2Wiring } = this.ctx;
      // Ensure prerequisites
      setExp2Wiring('rc');
      if (Math.abs(rc.getC_uF() - 0.5) > 0.002) rc.setCapacitancePreset(0.5);
      if (rc.getR() <= 0) rc.setResistancePreset(200);
      sdg.setPower(true);
      sdg.setWaveform('Sine');
      if (sdg.freqHz !== 500 && sdg.freqHz !== 1000) sdg.setFrequency(500);
      sdg.setOutput(true);

      await a._scrollToStage('#osc-chassis', runId, 74);

      if (!osc.state.power) {
        a._setNarration('① 开启 GW GOS-6031 示波器电源，并把亮度/聚焦调至清晰', 0.18);
        await a._sleep(520, runId);
        await a._clickEl('#osc-power-btn', runId, null, 720);
      }
      osc.knobs.inten.setValue(0.60, false);
      osc.knobs.focus.setValue(0.50, false);
      osc.knobs.ch1Pos.setValue(0, false);
      osc.knobs.ch2Pos.setValue(0, false);
      osc.knobs.horizPos.setValue(0, false);

      if (osc.state.horiz.xyMode) {
        a._setNarration('② 退出 X-Y 模式，恢复时间轴双踪扫描', 0.30);
        await a._clickEl('#btn-horiz-xy', runId, null, 560);
      }

      if (!osc.state.ch1.enabled) await a._clickEl('#btn-ch1-on', runId, null, 480);
      if (!osc.state.ch2.enabled) {
        a._setNarration('③ 按下 CH2 通道开关，同时显示总电压 U (CH1) 与电阻电压 U_R (CH2)！', 0.45);
        await a._sleep(540, runId);
        await a._clickEl('#btn-ch2-on', runId, null, 680);
      }

      osc.state.ch1.coupling = 'AC'; osc.state.ch1.gnd = false;
      osc.state.ch2.coupling = 'AC'; osc.state.ch2.gnd = false;
      osc.state.trigger.source = 'CH1';
      osc.knobs.trigLevel.setValue(0, false);
      osc._syncUI();

      a._setNarration('④ 将 CH1 与 CH2 灵敏度调至 1V/div（或 0.5V/div）使两路波形幅度清晰可辨', 0.68);
      await a._sleep(560, runId);
      await a._stepDiscreteKnob(osc.knobs.ch1Volts, '#knob-ch1-volts', 4, runId, 520); // 1V/div
      await a._stepDiscreteKnob(osc.knobs.ch2Volts, '#knob-ch2-volts', 5, runId, 520); // 0.5V/div

      const targetTIdx = sdg.freqHz >= 900 ? 11 : 10; // 100μs for 1kHz, 200μs (.2ms) for 500Hz (exact Slide 15!)
      a._setNarration(`⑤ 将 TIME/DIV 旋至 ${global.TIME_DIV_STEPS[targetTIdx].label}/div（同课件 P15），清晰展开两正弦波的水平相位差！`, 0.94);
      await a._sleep(580, runId);
      await a._stepDiscreteKnob(osc.knobs.timeDiv, '#knob-time-div', targetTIdx, runId, 520);
    }

    async _step5MeasureDt(runId) {
      const a = this.anim;
      const { osc, sdg, rc } = this.ctx;
      if (!osc.state.power || !osc.state.ch2.enabled || osc.state.horiz.xyMode || this.ctx.getExp2Wiring().mode !== 'rc') {
        await this._step4DualTrace(runId);
      }

      osc.state.cursors.t1Div = -2.2;
      osc.state.cursors.t2Div = 2.2;

      a._setNarration('① 按光标功能键切至 ΔT 垂直时间光标，准备测量两个同频正弦波的过零时间差 Δt', 0.22);
      await a._sleep(580, runId);
      let guard = 0;
      while (osc.state.cursors.mode !== 'DT' && guard < 5) {
        await a._clickEl('#btn-cursor-mode', runId, null, 560);
        guard++;
      }

      let g = 0;
      while (osc.state.cursors.active !== 'C1' && g < 5) {
        await a._clickEl('#btn-cursor-select', runId, null, 480);
        g++;
      }

      const phys = rc.getRCPhysics(sdg.freqHz);
      const tDiv = osc.getTimeDiv();
      const dtDiv = (phys.dtMs / 1000) / tDiv;
      // U (CH1) crosses 0 rising at xDiv = horiz.position; U_R (CH2) leads by phaseLeadRad so crosses 0 rising EARLIER at horiz.position - dtDiv!
      const c2Target = osc.state.horiz.position;
      const c1Target = c2Target - dtDiv;

      a._setNarration('② 旋转 VARIABLE 将光标 C1 对准超前波形 U_R (CH2) 的上升过零点', 0.54);
      await a._sleep(560, runId);
      await a._spinVariableCursor('t1Div', c1Target, runId, 1300);

      a._setNarration('③ 按 C1-C2 切换至光标 C2', 0.70);
      await a._sleep(460, runId);
      await a._clickEl('#btn-cursor-select', runId, null, 560);

      a._setNarration(`④ 旋转 VARIABLE 将 C2 对准总电压 U (CH1) 的对应上升过零点——左上角读出 ΔT ≈ ${phys.dtMs.toFixed(3)}ms（同课件 P15！）`, 0.96);
      await a._sleep(560, runId);
      await a._spinVariableCursor('t2Div', c2Target, runId, 1320);
    }

    async _step6WireLiss(runId) {
      const a = this.anim;
      const { osc, sig, sdg } = this.ctx;

      a._setNarration('① 点击「李萨如测频接线」：将 SDG1010 (fx) 接 CH1(X)，交直流信号源 S1 (50Hz fy) 接 CH2(Y)', 0.25);
      await a._sleep(600, runId);
      await a._clickEl('#wire2-lissajous', runId, null, 720);

      if (!sig.power) {
        a._setNarration('② 开启交直流信号源电源，提供 50 Hz 标准纵轴信号 E_y', 0.48);
        await a._sleep(540, runId);
        await a._clickEl('#sig2-power-switch', runId, null, 680);
      }

      sdg.setPower(true);
      sdg.setWaveform('Sine');
      sdg.setFrequency(25);
      sdg.setOutput(true);

      await a._scrollToStage('#osc-chassis', runId, 74);
      if (!osc.state.power) {
        await a._clickEl('#osc-power-btn', runId, null, 650);
      }
      osc.knobs.inten.setValue(0.60, false);
      osc.knobs.focus.setValue(0.50, false);
      osc.state.ch1.enabled = true;
      osc.state.ch2.enabled = true;
      osc.state.ch1.gnd = false;
      osc.state.ch2.gnd = false;
      osc.state.cursors.mode = 'OFF';
      osc.knobs.ch1Volts.setValue(4, false); // 1V/div (4Vpp -> 4 div wide)
      osc.knobs.ch2Volts.setValue(3, false); // 2V/div (7.92Vpp -> 4 div tall)
      osc.knobs.ch1Pos.setValue(0, false);
      osc.knobs.ch2Pos.setValue(0, false);
      osc.knobs.horizPos.setValue(0, false);
      osc._syncUI();

      if (!osc.state.horiz.xyMode) {
        a._setNarration('③ 按下示波器右下角 HORIZONTAL 区的「X-Y」键，荧光屏立刻呈现闭合的李萨如图形！', 0.90);
        await a._sleep(600, runId);
        await a._clickEl('#btn-horiz-xy', runId, null, 950);
      }
    }

    async _step7LissFreqs(runId) {
      const a = this.anim;
      const { osc, sdg } = this.ctx;
      if (this.ctx.getExp2Wiring().mode !== 'lissajous' || !osc.state.horiz.xyMode) {
        await this._step6WireLiss(runId);
      }

      if (!osc.showLissajousTangents) {
        a._setNarration('① 先打开「红切线计数辅助」，屏幕将画出水平与竖直切线并标出切点数 Nx、Ny', 0.16);
        await a._sleep(560, runId);
        await a._clickEl('#btn-toggle-tangents', runId, null, 720);
      }

      await a._scrollToStage('#osc-chassis', runId, 74);
      const demoSeq = [
        { f: 25,  txt: '② fx = 25 Hz (1:2)：水平切线 2 个切点 Nx=2，竖直切线 1 个切点 Ny=1 → fx = 50×(1/2) = 25 Hz！' },
        { f: 50,  txt: '③ fx = 50 Hz (1:1)：经典椭圆！Nx=1，Ny=1 → fx = 50×(1/1) = 50 Hz' },
        { f: 100, txt: '④ fx = 100 Hz (2:1)：立式 8 字形！Nx=1，Ny=2 → fx = 50×(2/1) = 100 Hz' },
        { f: 150, txt: '⑤ fx = 150 Hz (3:1)：三瓣花结！Nx=1，Ny=3 → fx = 50×(3/1) = 150 Hz' },
        { f: 200, txt: '⑥ fx = 200 Hz (4:1)：四瓣李萨如！Nx=1，Ny=4 → fx = 50×(4/1) = 200 Hz' }
      ];

      for (let i = 0; i < demoSeq.length; i++) {
        const item = demoSeq[i];
        a._setNarration(item.txt, 0.25 + (i / demoSeq.length) * 0.7);
        sdg.setFrequency(item.f);
        if (this.ctx.guide2) this.ctx.guide2.visitedLissFreqs.add(item.f);
        if (global.SudaLab) global.SudaLab.playClick('detent');
        await a._sleep(1650, runId);
      }
    }

    async _step8Report(runId) {
      const a = this.anim;
      a._setNarration('① 点击右侧「实验报告数据表」，填入表 1（RC 相位差）与表 2（李萨如 Nx/Ny 及图形采集）并核对！', 0.85);
      await a._sleep(560, runId);
      await a._clickEl('#tab-btn-report', runId, null, 720);
    }
  }

  global.Osc2DemoRunner = Osc2DemoRunner;
})(window);
