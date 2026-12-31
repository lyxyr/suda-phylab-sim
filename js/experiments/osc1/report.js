/* ==========================================================================
   实验报告数据记录、智能判错诊断与 Markdown 导出模块 (对照课件 P26 & P31)
   ========================================================================== */
(function (global) {
  'use strict';

  class Osc1Report {
    constructor(ctx) {
      this.ctx = ctx; // { osc, sig, df, onChange }
      this.table1Passed = false;
      this.table2Passed = false;

      this.fields = {
        vDiv: document.getElementById('rep-vdiv'),
        tDiv: document.getElementById('rep-tdiv'),
        s1Vpp: document.getElementById('rep-s1-vpp'),
        s1T: document.getElementById('rep-s1-t'),
        s1F: document.getElementById('rep-s1-f'),
        s1U1: document.getElementById('rep-s1-u1'),
        s1U2: document.getElementById('rep-s1-u2'),
        s4U1: document.getElementById('rep-s4-u1')
      };

      this.feedbackEl = document.getElementById('report-feedback');
      this._bindButtons();
    }

    _bindButtons() {
      const btnFillScale = document.getElementById('btn-fill-scales');
      if (btnFillScale) {
        btnFillScale.addEventListener('click', () => {
          const vStep = global.VOLTS_DIV_STEPS[this.ctx.osc.state.ch1.voltsDivIdx];
          const tStep = global.TIME_DIV_STEPS[this.ctx.osc.state.horiz.timeDivIdx];
          const vVal = this.ctx.osc.state.ch1.px10 ? `${vStep.volts * 10}V/div` : `${vStep.label}/div`;
          this.fields.vDiv.value = vVal;
          this.fields.tDiv.value = `${tStep.label}/div`;
          if (global.SudaLab) global.SudaLab.showToast('已抄录当前示波器 CH1 灵敏度与扫描时间档位');
        });
      }

      const btnCalcU1 = document.getElementById('btn-calc-u1');
      if (btnCalcU1) {
        btnCalcU1.addEventListener('click', () => {
          const vpp = parseFloat(this.fields.s1Vpp.value);
          if (isNaN(vpp) || vpp <= 0) {
            if (global.SudaLab) global.SudaLab.showToast('请先填写 S1 的峰峰值 Up-p（单位 V）');
            return;
          }
          const u1 = vpp / (2 * Math.SQRT2);
          this.fields.s1U1.value = u1.toFixed(2);
          if (global.SudaLab) global.SudaLab.showToast(`已按 U₁ = Up-p / (2√2) 算得 U₁ = ${u1.toFixed(2)} V`);
        });
      }

      const btnCheck = document.getElementById('btn-check-report');
      if (btnCheck) {
        btnCheck.addEventListener('click', () => this.validate());
      }

      const btnClear = document.getElementById('btn-clear-report');
      if (btnClear) {
        btnClear.addEventListener('click', () => this.clear());
      }

      const btnExport = document.getElementById('btn-export-report');
      if (btnExport) {
        btnExport.addEventListener('click', () => this.openExportModal());
      }
    }

    clear() {
      Object.values(this.fields).forEach((el) => {
        if (!el) return;
        el.value = '';
        el.classList.remove('valid', 'invalid');
      });
      this.table1Passed = false;
      this.table2Passed = false;
      if (this.feedbackEl) this.feedbackEl.innerHTML = '';
      if (this.ctx.onChange) this.ctx.onChange();
    }

    _parseVoltDiv(str) {
      if (!str) return NaN;
      const s = str.trim().toLowerCase().replace(/\/div|\/格|\s+/g, '');
      const m = s.match(/^([0-9.]+)(mv|v)?$/);
      if (!m) return NaN;
      const num = parseFloat(m[1]);
      return m[2] === 'mv' ? num / 1000 : num;
    }

    _parseTimeDiv(str) {
      if (!str) return NaN;
      const s = str.trim().toLowerCase().replace(/\/div|\/格|\s+/g, '').replace('μ', 'u');
      const m = s.match(/^([0-9.]+)(us|ms|s)?$/);
      if (!m) return NaN;
      const num = parseFloat(m[1]);
      if (m[2] === 'us') return num * 1e-6;
      if (m[2] === 'ms') return num * 1e-3;
      return num;
    }

    validate() {
      const s1 = this.ctx.sig.signals.S1;
      const s4 = this.ctx.sig.signals.S4;
      const trueVpp = s1.vpp;
      const trueTms = 1000 / s1.freq;
      const trueF = s1.freq;
      const trueUrms = trueVpp / (2 * Math.SQRT2);
      const trueDc = s4.dcOffset;

      const msgs = [];
      const mark = (el, ok) => {
        if (!el) return;
        el.classList.remove('valid', 'invalid');
        el.classList.add(ok ? 'valid' : 'invalid');
      };

      // ---- Table 1 validation ----
      const vDivParsed = this._parseVoltDiv(this.fields.vDiv.value);
      const tDivParsed = this._parseTimeDiv(this.fields.tDiv.value);

      const vSpan = !isNaN(vDivParsed) && vDivParsed > 0 ? (trueVpp / vDivParsed) : 0;
      const vDivOk = vSpan >= 2.0 && vSpan <= 7.8;
      mark(this.fields.vDiv, vDivOk);
      if (!vDivOk) {
        msgs.push({
          type: 'warn',
          text: `【表 1 · 电压灵敏度】请填带单位的合理档位（如 "2V/div" 或 "2V"），使 S₁ 波形幅度占 3~6 格。`
        });
      }

      const cycles = !isNaN(tDivParsed) && tDivParsed > 0 ? (10 * tDivParsed * trueF) : 0;
      const tDivOk = cycles >= 1.0 && cycles <= 8.0;
      mark(this.fields.tDiv, tDivOk);
      if (!tDivOk) {
        msgs.push({
          type: 'warn',
          text: `【表 1 · 扫描时间】请填带单位的合理档位（如 "5ms/div" 或 "5ms"），使屏内呈现 2~4 个完整周期。`
        });
      }
      this.table1Passed = vDivOk && tDivOk;

      // ---- Table 2 validation ----
      const uVpp = parseFloat(this.fields.s1Vpp.value);
      const uT = parseFloat(this.fields.s1T.value);
      const uF = parseFloat(this.fields.s1F.value);
      const uU1 = parseFloat(this.fields.s1U1.value);
      const uU2 = parseFloat(this.fields.s1U2.value);
      const uDc = parseFloat(this.fields.s4U1.value);

      // 1. S1 Up-p
      const vppOk = !isNaN(uVpp) && Math.abs(uVpp - trueVpp) / trueVpp <= 0.035;
      mark(this.fields.s1Vpp, vppOk);
      if (!vppOk) {
        if (!isNaN(uVpp) && Math.abs(uVpp - trueVpp / 2) / (trueVpp / 2) < 0.08) {
          msgs.push({ type: 'err', text: `【S₁ 峰峰值 Up-p】你填的是幅值 Um（约峰峰值的一半），请注意光标 1 对波谷、光标 2 对波峰！` });
        } else {
          msgs.push({ type: 'err', text: `【S₁ 峰峰值 Up-p】未填写或偏差较大，请切至 ΔV 光标并把 C1/C2 分别对准波谷与波峰。` });
        }
      }

      // 2. S1 T (ms)
      const tOk = !isNaN(uT) && Math.abs(uT - trueTms) / trueTms <= 0.035;
      mark(this.fields.s1T, tOk);
      if (!tOk) {
        if (!isNaN(uT) && Math.abs(uT * 1000 - trueTms) / trueTms < 0.08) {
          msgs.push({ type: 'err', text: `【S₁ 周期 T】注意表头单位是 ms（毫秒），请把秒换算成毫秒填写！` });
        } else {
          msgs.push({ type: 'err', text: `【S₁ 周期 T】未填写或偏差较大，请切至 ΔT 光标卡准一个完整周期（单位 ms）。` });
        }
      }

      // 3. S1 f (Hz)
      const fOk = !isNaN(uF) && Math.abs(uF - trueF) / trueF <= 0.035;
      mark(this.fields.s1F, fOk);
      if (!fOk) {
        msgs.push({ type: 'err', text: `【S₁ 频率 f】未填写或偏差较大，请切至 1/ΔT 光标或参考屏幕右下角频率读数（单位 Hz）。` });
      }

      // 4. S1 U1 = Up-p / (2*sqrt(2))
      const expectedU1 = !isNaN(uVpp) ? uVpp / (2 * Math.SQRT2) : trueUrms;
      const u1Ok = !isNaN(uU1) && Math.abs(uU1 - expectedU1) / expectedU1 <= 0.02 && Math.abs(uU1 - trueUrms) / trueUrms <= 0.04;
      mark(this.fields.s1U1, u1Ok);
      if (!u1Ok) {
        if (!isNaN(uU1) && !isNaN(uVpp) && Math.abs(uU1 - uVpp / Math.SQRT2) < 0.15) {
          msgs.push({ type: 'err', text: `【S₁ 有效值 U₁】注意公式分母是 2√2（因为 Up-p 是峰峰值 = 2Um），不是 √2！` });
        } else {
          msgs.push({ type: 'err', text: `【S₁ 有效值 U₁】请按公式 U₁ = Up-p / (2√2) 计算并保留两位小数。` });
        }
      }

      // 5. S1 U2 (DF2175A analog meter reading)
      const u2Ok = !isNaN(uU2) && Math.abs(uU2 - trueUrms) / trueUrms <= 0.045;
      mark(this.fields.s1U2, u2Ok);
      if (!u2Ok) {
        // Classic lab mistake: reading the 0-10 scale when on the 3V range!
        const wrongTenScale = (trueUrms / 3) * 10;
        if (!isNaN(uU2) && trueUrms <= 3 && Math.abs(uU2 - wrongTenScale) < 0.5) {
          msgs.push({
            type: 'err',
            text: `【S₁ 有效值 U₂ 经典易错点！】你填的 ${uU2} 接近上排 0–10 刻度线读数，但 3V 档应读取中排 0–3 刻度线！`
          });
        } else {
          msgs.push({ type: 'err', text: `【S₁ 有效值 U₂】请用 DF2175A 毫伏表测 S₁，使指针超过满刻度 1/2 后按对应刻度线读数（可点击表盘放大看）。` });
        }
      }

      // 6. S4 DC voltage U1
      const dcOk = !isNaN(uDc) && Math.abs(uDc - trueDc) / trueDc <= 0.035;
      mark(this.fields.s4U1, dcOk);
      if (!dcOk) {
        if (!isNaN(uDc) && Math.abs(uDc + trueDc) < 0.25) {
          msgs.push({ type: 'err', text: `【S₄ 直流电压】读到了负值，请检查测试线极性是否反接（红探头接 S₄，黑夹接 GND）。` });
        } else {
          msgs.push({ type: 'err', text: `【S₄ 直流电压】请将 CH1 接 S₄、切 DC 耦合，先按 GND 对准 C1，再关 GND 用 C2 测偏移量。` });
        }
      }

      this.table2Passed = vppOk && tOk && fOk && u1Ok && u2Ok && dcOk;

      if (this.table1Passed && this.table2Passed) {
        const relDiff = Math.abs(uU1 - uU2) / uU2 * 100;
        msgs.unshift({
          type: 'ok',
          text: `全部数据核对通过！示波器算得有效值 U₁ = ${uU1.toFixed(2)} V，DF2175A 实测有效值 U₂ = ${uU2.toFixed(2)} V，两者相对偏差仅 ${relDiff.toFixed(2)}%，实验非常规范！`
        });
        if (global.SudaLab) global.SudaLab.playClick('success');
      } else if (msgs.length === 0) {
        msgs.push({ type: 'ok', text: '当前已填项目均正确！' });
      }

      if (this.feedbackEl) {
        this.feedbackEl.innerHTML = msgs.map((m) => `<div class="fb-item ${m.type}">${m.text}</div>`).join('');
      }
      if (this.ctx.onChange) this.ctx.onChange();
    }

    openExportModal() {
      const f = this.fields;
      const u1 = parseFloat(f.s1U1.value);
      const u2 = parseFloat(f.s1U2.value);
      const diffStr = (!isNaN(u1) && !isNaN(u2) && u2 > 0)
        ? `${(Math.abs(u1 - u2) / u2 * 100).toFixed(2)}%`
        : '—';

      const md = [
        `# 苏州大学普通物理实验记录 · 示波器的使用（一）`,
        ``,
        `- **实验仪器**：GW INSTEK GOS-6031 读出型示波器、交直流信号源、DF2175A 交流毫伏表`,
        `- **实验台模式**：${this.ctx.sig.benchMode === 'standard' ? '课件标准参数台' : '随机自测参数台'}`,
        `- **记录时间**：${new Date().toLocaleString('zh-CN')}`,
        ``,
        `## 表 1：信号波形调节参数记录`,
        `| 电压灵敏度 | 扫描时间 | 触发源 | 显示模式 | 扫描模式 |`,
        `| :---: | :---: | :---: | :---: | :---: |`,
        `| ${f.vDiv.value || '—'} | ${f.tDiv.value || '—'} | CH1 | A | A |`,
        ``,
        `## 表 2：信号参数测量结果`,
        `| 信号端 | 类型 | Up-p / V | T / ms | f / Hz | U₁ / V | U₂ / V |`,
        `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
        `| S₁ | AC | ${f.s1Vpp.value || '—'} | ${f.s1T.value || '—'} | ${f.s1F.value || '—'} | ${f.s1U1.value || '—'} | ${f.s1U2.value || '—'} |`,
        `| S₄ | DC | / | / | / | ${f.s4U1.value || '—'} | / |`,
        ``,
        `> **数据处理与对比**：`,
        `> - 有效值计算公式：$U_1 = \\frac{1}{2\\sqrt{2}} U_{p-p}$`,
        `> - 示波器算得 $U_1$ 与毫伏表实测 $U_2$ 相对偏差：${diffStr}`
      ].join('\n');

      const ta = document.getElementById('export-md-text');
      const modal = document.getElementById('modal-export');
      if (ta) ta.value = md;
      if (modal) modal.classList.add('open');
    }
  }

  global.Osc1Report = Osc1Report;
})(window);
