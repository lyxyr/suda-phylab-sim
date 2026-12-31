/* ==========================================================================
   交互式“动画示范本步”引擎 (DemoAnimator v2 - 教学慢速节奏 + 暂停继续 + 自动回顶聚焦)
   - 点击示范瞬间立即平滑滚屏至目标仪器顶部，等待滚屏完全到位后再开始操作
   - 先显示解说字幕让视线就位，再慢速飞行指针、平滑转动旋钮、停顿展示结果
   - 动画期间实时追踪控件屏幕坐标，手动滚动页面也不会导致指针错位
   - 支持「⏸ 暂停 / ▶ 继续」（空格键）、三档速度（教学默认 / 超慢 / 较快）与「⏹ 停止」
   ========================================================================== */
(function (global) {
  'use strict';

  const SPEED_PRESETS = [
    { label: '速度：教学(默认)', factor: 1.0 },
    { label: '速度：超慢精讲',   factor: 0.65 },
    { label: '速度：较快回顾',   factor: 1.6 }
  ];

  class DemoAnimator {
    constructor(ctx) {
      this.ctx = ctx; // { osc, sig, df, cables, report, guide }
      this.running = false;
      this.paused = false;
      this._pauseResolvers = [];
      this.speedIdx = 0;
      this.speed = SPEED_PRESETS[0].factor;
      this._runId = 0;
      this._seqId = 0;
      this._seqActive = false;

      this.cursorEl = document.getElementById('demo-cursor');
      this.cursorDirEl = document.getElementById('demo-cursor-dir');
      this.hudEl = document.getElementById('demo-hud');
      this.hudTitleEl = document.getElementById('demo-hud-title');
      this.hudTextEl = document.getElementById('demo-hud-text');
      this.hudProgEl = document.getElementById('demo-hud-progress');
      this.pauseBtn = document.getElementById('btn-demo-pause');
      this.speedBtn = document.getElementById('btn-demo-speed');
      this.stopBtn = document.getElementById('btn-demo-stop');

      this._cx = window.innerWidth * 0.42;
      this._cy = 220;
      this._lastCaption = '';

      this._bindHudControls();
    }

    _bindHudControls() {
      if (this.stopBtn) {
        this.stopBtn.addEventListener('click', () => {
          this.stop();
          if (global.SudaLab) global.SudaLab.showToast('已停止当前动画示范');
        });
      }
      if (this.pauseBtn) {
        this.pauseBtn.addEventListener('click', () => this.togglePause());
      }
      if (this.speedBtn) {
        this.speedBtn.addEventListener('click', () => {
          this.speedIdx = (this.speedIdx + 1) % SPEED_PRESETS.length;
          this.speed = SPEED_PRESETS[this.speedIdx].factor;
          this.speedBtn.textContent = SPEED_PRESETS[this.speedIdx].label;
          if (global.SudaLab) global.SudaLab.playClick('key');
        });
      }
      window.addEventListener('keydown', (e) => {
        if (!this.running) return;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
        if (e.key === 'Escape') {
          this.stop();
        } else if (e.code === 'Space') {
          e.preventDefault();
          this.togglePause();
        }
      });
    }

    togglePause() {
      if (!this.running) return;
      this.paused = !this.paused;
      if (this.pauseBtn) {
        this.pauseBtn.textContent = this.paused ? '▶ 继续' : '⏸ 暂停';
        this.pauseBtn.classList.toggle('btn-primary', this.paused);
      }
      if (this.hudEl) this.hudEl.classList.toggle('paused', this.paused);
      if (this.hudTextEl) {
        this.hudTextEl.textContent = this.paused
          ? `⏸ 已暂停（可自由滚屏观察仪器，按空格或点「继续」恢复） · ${this._lastCaption}`
          : this._lastCaption;
      }
      if (!this.paused) {
        const list = this._pauseResolvers.splice(0);
        list.forEach((fn) => fn());
      }
      if (global.SudaLab) global.SudaLab.playClick('key');
    }

    stop() {
      this._runId++;
      if (!this._inSeqTransition) {
        this._seqId++;
        this._seqActive = false;
      }
      this.running = false;
      this.paused = false;
      const list = this._pauseResolvers.splice(0);
      list.forEach((fn) => fn());

      this._clearActiveHighlight();
      if (this.cursorEl) {
        this.cursorEl.classList.remove('visible', 'pressing', 'turning');
      }
      if (this.cursorDirEl) this.cursorDirEl.textContent = '';
      if (this.hudEl) this.hudEl.classList.remove('visible', 'paused');
      if (this.pauseBtn) {
        this.pauseBtn.textContent = '⏸ 暂停';
        this.pauseBtn.classList.remove('btn-primary');
      }
    }

    /**
     * Play every step demo sequentially as a complete guided walkthrough video.
     * Pressing Stop or Escape immediately halts both the active step and the remaining sequence.
     */
    async playSequence(stepRunners, expTitle) {
      this.stop();
      const mySeq = ++this._seqId;
      this._seqActive = true;
      if (global.SudaLab) {
        global.SudaLab.showToast(`🎬 开始播放【${expTitle}】全程讲解动画（共 ${stepRunners.length} 步，空格键可随时暂停）`);
      }
      for (let i = 0; i < stepRunners.length; i++) {
        if (!this._seqActive || mySeq !== this._seqId) break;
        this._inSeqTransition = true;
        try {
          await stepRunners[i]();
        } catch (e) {
          if (e && e.message !== 'DEMO_CANCELLED') console.error(e);
        } finally {
          this._inSeqTransition = false;
        }
        if (!this._seqActive || mySeq !== this._seqId) break;
        if (i < stepRunners.length - 1) {
          await new Promise((r) => setTimeout(r, 420));
        }
      }
      if (mySeq === this._seqId && this._seqActive) {
        this._seqActive = false;
        if (global.SudaLab) {
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`✓ 【${expTitle}】全程 ${stepRunners.length} 步讲解动画演示完毕！`);
        }
      }
    }

    _checkAlive(runId) {
      if (runId !== this._runId) throw new Error('DEMO_CANCELLED');
    }

    async _waitIfPaused(runId) {
      this._checkAlive(runId);
      if (!this.paused) return;
      await new Promise((resolve) => this._pauseResolvers.push(resolve));
      this._checkAlive(runId);
    }

    async _sleep(ms, runId) {
      await this._waitIfPaused(runId);
      const scaled = Math.max(40, Math.round(ms / this.speed));
      const chunk = 60;
      let elapsed = 0;
      while (elapsed < scaled) {
        await this._waitIfPaused(runId);
        const step = Math.min(chunk, scaled - elapsed);
        await new Promise((resolve, reject) => {
          setTimeout(() => {
            if (runId !== this._runId) reject(new Error('DEMO_CANCELLED'));
            else resolve();
          }, step);
        });
        elapsed += step;
      }
    }

    _setNarration(caption, stepFrac) {
      this._lastCaption = caption;
      if (this.hudTextEl && !this.paused) this.hudTextEl.textContent = caption;
      if (this.hudProgEl && typeof stepFrac === 'number') {
        this.hudProgEl.style.width = `${Math.round(stepFrac * 100)}%`;
      }
    }

    _clearActiveHighlight() {
      document.querySelectorAll('.demo-active-el').forEach((el) => el.classList.remove('demo-active-el'));
    }

    _highlightEl(el) {
      this._clearActiveHighlight();
      if (el) el.classList.add('demo-active-el');
    }

    /**
     * Smoothly scrolls a container or element cleanly into the top viewing zone
     * below the sticky topbar, and waits until scroll actually settles!
     */
    async _scrollToStage(selector, runId, offsetTop = 74) {
      const el = typeof selector === 'string' ? document.querySelector(selector) : selector;
      if (!el) return;
      const scroller = document.scrollingElement || document.documentElement;
      const curTop = scroller.scrollTop || window.scrollY || 0;
      const rect = el.getBoundingClientRect();
      const targetY = Math.max(0, curTop + rect.top - offsetTop);
      if (Math.abs(curTop - targetY) > 12) {
        if (typeof scroller.scrollTo === 'function') {
          scroller.scrollTo({ top: targetY, behavior: 'smooth' });
        } else {
          window.scrollTo({ top: targetY, behavior: 'smooth' });
        }
        await this._waitForScrollSettle(runId, 1000);
      }
      if (this.ctx.cables) this.ctx.cables.render();
    }

    async _ensureVisible(el, runId) {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Keep generous clearance from sticky topbar (82px) and bottom narration HUD (145px)
      const inSafeBand = rect.top >= 82 && rect.bottom <= (window.innerHeight - 145);
      if (!inSafeBand) {
        const scroller = document.scrollingElement || document.documentElement;
        const curTop = scroller.scrollTop || window.scrollY || 0;
        const targetY = Math.max(0, curTop + rect.top - Math.max(96, window.innerHeight * 0.28));
        if (typeof scroller.scrollTo === 'function') {
          scroller.scrollTo({ top: targetY, behavior: 'smooth' });
        } else {
          window.scrollTo({ top: targetY, behavior: 'smooth' });
        }
        await this._waitForScrollSettle(runId, 950);
        if (this.ctx.cables) this.ctx.cables.render();
      }
    }

    async _waitForScrollSettle(runId, maxWaitMs = 950) {
      const scroller = document.scrollingElement || document.documentElement;
      let lastY = scroller.scrollTop || window.scrollY || 0;
      let stableFrames = 0;
      const t0 = performance.now();

      await new Promise((resolve, reject) => {
        const check = (now) => {
          if (runId !== this._runId) return reject(new Error('DEMO_CANCELLED'));
          const curY = scroller.scrollTop || window.scrollY || 0;
          if (Math.abs(curY - lastY) < 0.8) {
            stableFrames++;
          } else {
            stableFrames = 0;
            lastY = curY;
          }
          if (stableFrames >= 6 || (now - t0) > maxWaitMs) {
            resolve();
          } else {
            requestAnimationFrame(check);
          }
        };
        requestAnimationFrame(check);
      });
    }

    _getElCenter(el) {
      const targetEl = el.querySelector('.knob-cap') || el;
      const rect = targetEl.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      };
    }

    _placeCursor(x, y) {
      this._cx = x;
      this._cy = y;
      if (this.cursorEl) {
        this.cursorEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    }

    async _moveTo(selector, runId, durationMs = 760) {
      await this._waitIfPaused(runId);
      const el = typeof selector === 'string' ? document.querySelector(selector) : selector;
      if (!el || !this.cursorEl) return null;

      await this._ensureVisible(el, runId);
      await this._waitIfPaused(runId);

      // Highlight destination right as the pointer starts gliding so eye knows where to look!
      this._highlightEl(el);

      const startX = this._cx;
      const startY = this._cy;
      const dur = Math.max(260, durationMs / this.speed);
      let elapsed = 0;
      let prevNow = performance.now();

      this.cursorEl.classList.add('visible');
      this.cursorEl.classList.remove('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = '';

      await new Promise((resolve, reject) => {
        const step = (now) => {
          if (runId !== this._runId) return reject(new Error('DEMO_CANCELLED'));
          const dt = now - prevNow;
          prevNow = now;
          if (!this.paused) {
            elapsed += dt;
            const p = Math.min(1, elapsed / dur);
            const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
            // Re-read live destination so manual user scrolling never desyncs pointer
            const dest = this._getElCenter(el);
            this._placeCursor(
              startX + (dest.x - startX) * ease,
              startY + (dest.y - startY) * ease
            );
            if (p >= 1) return resolve();
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      // Brief calm beat on arrival before acting
      await this._sleep(260, runId);
      return el;
    }

    async _clickEl(selector, runId, customAction, postPauseMs = 640) {
      const el = await this._moveTo(selector, runId, 740);
      if (!el) return;
      await this._waitIfPaused(runId);

      const pos = this._getElCenter(el);
      this._placeCursor(pos.x, pos.y);
      if (this.cursorEl) this.cursorEl.classList.add('pressing');

      await this._sleep(220, runId);
      if (typeof customAction === 'function') customAction(el);
      else el.click();

      await this._sleep(260, runId);
      if (this.cursorEl) this.cursorEl.classList.remove('pressing');
      await this._sleep(postPauseMs, runId);
    }

    async _turnContinuousKnob(knobObj, selector, targetVal, runId, durationMs = 1180) {
      const el = await this._moveTo(selector, runId, 720);
      if (!el || !knobObj) return;
      const startVal = knobObj.getValue();
      const diff = targetVal - startVal;
      if (Math.abs(diff) < 1e-3) {
        await this._sleep(420, runId);
        return;
      }

      const dirSym = diff > 0 ? '↻ 顺时针' : '↺ 逆时针';
      if (this.cursorEl) this.cursorEl.classList.add('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = dirSym;

      const dur = Math.max(380, durationMs / this.speed);
      let elapsed = 0;
      let prevNow = performance.now();

      await new Promise((resolve, reject) => {
        const tick = (now) => {
          if (runId !== this._runId) return reject(new Error('DEMO_CANCELLED'));
          const dt = now - prevNow;
          prevNow = now;
          const pos = this._getElCenter(el);
          this._placeCursor(pos.x, pos.y);

          if (!this.paused) {
            elapsed += dt;
            const p = Math.min(1, elapsed / dur);
            const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            knobObj.setValue(startVal + diff * ease, false);
            if (p >= 1) return resolve();
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      if (this.cursorEl) this.cursorEl.classList.remove('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = '';
      await this._sleep(560, runId);
    }

    async _stepDiscreteKnob(knobObj, selector, targetIdx, runId, stepDelayMs = 680, onStepHook) {
      const el = await this._moveTo(selector, runId, 760);
      if (!el || !knobObj) return;
      let cur = knobObj.getValue();
      if (cur === targetIdx) {
        await this._sleep(450, runId);
        return;
      }

      const stepDir = targetIdx > cur ? 1 : -1;
      if (this.cursorEl) this.cursorEl.classList.add('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = stepDir > 0 ? '↻ 顺时针' : '↺ 逆时针';

      while (cur !== targetIdx) {
        await this._waitIfPaused(runId);
        const pos = this._getElCenter(el);
        this._placeCursor(pos.x, pos.y);

        cur += stepDir;
        knobObj.setValue(cur, false);
        if (global.SudaLab) global.SudaLab.playClick('detent');
        if (typeof onStepHook === 'function') {
          await onStepHook(cur);
        }
        await this._sleep(stepDelayMs, runId);
      }

      if (this.cursorEl) this.cursorEl.classList.remove('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = '';
      await this._sleep(600, runId);
    }

    async _spinVariableCursor(propName, targetDiv, runId, durationMs = 1380) {
      const osc = this.ctx.osc;
      const knob = osc.knobs.variable;
      const el = await this._moveTo('#knob-variable', runId, 720);

      const startDiv = osc.state.cursors[propName];
      const diff = targetDiv - startDiv;
      if (Math.abs(diff) < 0.01) {
        await this._sleep(450, runId);
        return;
      }

      if (this.cursorEl) this.cursorEl.classList.add('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = diff > 0 ? '↻ 旋动对准' : '↺ 旋动对准';

      const dur = Math.max(460, durationMs / this.speed);
      let elapsed = 0;
      let prevNow = performance.now();
      const startAngle = knob.angle;

      await new Promise((resolve, reject) => {
        const tick = (now) => {
          if (runId !== this._runId) return reject(new Error('DEMO_CANCELLED'));
          const dt = now - prevNow;
          prevNow = now;
          if (el) {
            const pos = this._getElCenter(el);
            this._placeCursor(pos.x, pos.y);
          }
          if (!this.paused) {
            elapsed += dt;
            const p = Math.min(1, elapsed / dur);
            const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            osc.state.cursors[propName] = startDiv + diff * ease;
            knob.angle = (startAngle + diff * 110 * ease) % 360;
            knob._applyRotation();
            if (p >= 1) return resolve();
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      if (this.cursorEl) this.cursorEl.classList.remove('turning');
      if (this.cursorDirEl) this.cursorDirEl.textContent = '';
      if (osc.onStateChange) osc.onStateChange();
      await this._sleep(780, runId);
    }

    async _animateWire(sourcePort, inputPort, runId, connectFn) {
      await this._moveTo(`[data-wire-port="${sourcePort}"]`, runId, 740);
      if (this.cursorEl) this.cursorEl.classList.add('pressing');
      await this._sleep(320, runId);
      if (this.cursorEl) this.cursorEl.classList.remove('pressing');

      await this._moveTo(`[data-wire-port="${inputPort}"]`, runId, 860);
      if (this.cursorEl) this.cursorEl.classList.add('pressing');
      connectFn();
      await this._sleep(320, runId);
      if (this.cursorEl) this.cursorEl.classList.remove('pressing');
      await this._sleep(680, runId);
    }

    /**
     * Runs the full visual animated demonstration for step index `idx` (0..8).
     */
    async playStep(idx, stepTitle) {
      this.stop();
      const runId = ++this._runId;
      this.running = true;

      if (this.hudTitleEl) this.hudTitleEl.textContent = `正在演示 第 ${idx + 1} 步：${stepTitle}`;
      if (this.hudEl) this.hudEl.classList.add('visible');
      this._setNarration('正在将画面滚动至实验仪器区，请看屏幕上方……', 0.03);

      try {
        // Immediately scroll cleanly up to the primary instrument before ANY pointer movement starts!
        const primaryTarget = idx === 7 ? '.lower-instruments' : (idx === 8 ? '#tab-btn-report' : '#osc-chassis');
        await this._scrollToStage(primaryTarget, runId, 74);

        // Anchor pointer nicely near the focused instrument so it flies cleanly from nearby
        const stageEl = document.querySelector(primaryTarget);
        if (stageEl) {
          const r = stageEl.getBoundingClientRect();
          this._placeCursor(r.left + r.width * 0.52, Math.max(110, r.top + 80));
        }

        // Calm beat so student's eyes settle on the instruments before motion begins
        await this._sleep(680, runId);

        switch (idx) {
          case 0: await this._demoStep1(runId); break;
          case 1: await this._demoStep2(runId); break;
          case 2: await this._demoStep3(runId); break;
          case 3: await this._demoStep4(runId); break;
          case 4: await this._demoStep5(runId); break;
          case 5: await this._demoStep6(runId); break;
          case 6: await this._demoStep7(runId); break;
          case 7: await this._demoStep8(runId); break;
          case 8: await this._demoStep9(runId); break;
        }
        this._setNarration(`✓ 第 ${idx + 1} 步动画示范完成！你可以亲自再操作一遍加深印象。`, 1);
        await this._sleep(1600, runId);
      } catch (err) {
        if (err && err.message !== 'DEMO_CANCELLED') {
          console.error(err);
        }
      } finally {
        if (runId === this._runId) {
          this.stop();
          if (this.ctx.osc && this.ctx.osc.onStateChange) {
            this.ctx.osc.onStateChange();
          }
          if (this.ctx.guide) {
            this.ctx.guide.evaluate();
          }
        }
      }
    }

    // ---- Step 1: 旋钮置中间位置 ----
    async _demoStep1(runId) {
      const { osc } = this.ctx;
      const s = osc.state;
      const alreadyCentered = Math.abs(s.inten - 0.56) < 0.08 && Math.abs(s.focus - 0.5) < 0.08 &&
        Math.abs(s.ch1.position) < 0.15 && Math.abs(s.horiz.position) < 0.15 && Math.abs(s.trigger.level) < 0.2;
      if (alreadyCentered) {
        osc.knobs.inten.setValue(0.22, false);
        osc.knobs.focus.setValue(0.80, false);
        osc.knobs.ch1Pos.setValue(1.35, false);
        osc.knobs.horizPos.setValue(-1.25, false);
        osc.knobs.trigLevel.setValue(2.6, false);
        await this._sleep(400, runId);
      }

      this._setNarration('① 找到最左列的 INTEN（亮度）旋钮，缓慢旋转至中间位置', 0.18);
      await this._sleep(520, runId);
      await this._turnContinuousKnob(osc.knobs.inten, '#knob-inten', 0.56, runId, 1080);

      this._setNarration('② 找到下方的 FOCUS（聚焦）旋钮，缓慢旋转至中间位置', 0.38);
      await this._sleep(480, runId);
      await this._turnContinuousKnob(osc.knobs.focus, '#knob-focus', 0.50, runId, 1080);

      this._setNarration('③ 将 CH1 的 POSITION（垂直位移）旋钮归中到 0 格', 0.58);
      await this._sleep(480, runId);
      await this._turnContinuousKnob(osc.knobs.ch1Pos, '#knob-ch1-pos', 0, runId, 1080);

      this._setNarration('④ 将 HORIZONTAL 的 POSITION（水平位移）旋钮归中', 0.78);
      await this._sleep(480, runId);
      await this._turnContinuousKnob(osc.knobs.horizPos, '#knob-horiz-pos', 0, runId, 1080);

      this._setNarration('⑤ 最后将右上角 TRIGGER 的 LEVEL（触发电平）旋钮归中', 0.96);
      await this._sleep(480, runId);
      await this._turnContinuousKnob(osc.knobs.trigLevel, '#knob-trig-level', 0, runId, 1080);
    }

    // ---- Step 2: 开启示波器电源并调清晰扫描线 ----
    async _demoStep2(runId) {
      const { osc } = this.ctx;
      if (!osc.state.power) {
        this._setNarration('① 点击面板左上方 POWER 椭圆开关，开启示波器电源并等待荧光屏亮起', 0.28);
        await this._sleep(520, runId);
        await this._clickEl('#osc-power-btn', runId, null, 950);
      } else {
        this._setNarration('① 确认示波器 POWER 电源已开启', 0.25);
        await this._moveTo('#osc-power-btn', runId, 680);
        await this._sleep(450, runId);
      }

      if (Math.abs(osc.state.focus - 0.5) < 0.08) {
        osc.knobs.focus.setValue(0.84, false);
        await this._sleep(360, runId);
      }

      this._setNarration('② 调节 INTEN（亮度）旋钮，观察荧光屏绿色扫描线亮度变得柔和适中', 0.62);
      await this._sleep(520, runId);
      await this._turnContinuousKnob(osc.knobs.inten, '#knob-inten', 0.58, runId, 1180);

      this._setNarration('③ 缓慢调节 FOCUS（聚焦），注意看模糊的扫描线和底部字符逐渐变得锐利清晰', 0.95);
      await this._sleep(520, runId);
      await this._turnContinuousKnob(osc.knobs.focus, '#knob-focus', 0.50, runId, 1380);
    }

    // ---- Step 3: 接入 S1 并调节触发同步 ----
    async _demoStep3(runId) {
      const { osc, sig, cables } = this.ctx;
      if (!osc.state.power) {
        this._setNarration('先开启示波器 POWER 电源……', 0.1);
        await this._clickEl('#osc-power-btn', runId, null, 750);
      }
      osc.knobs.inten.setValue(0.58, false);
      osc.knobs.focus.setValue(0.50, false);
      osc.state.ch1.enabled = true;
      osc.state.ch1.gnd = false;
      osc.state.ch1.coupling = 'AC';
      osc._syncUI();

      this._setNarration('① 用测试线把交直流信号源的 S1（红）与 GND（黑）接入示波器 CH1 X 口', 0.25);
      await this._sleep(520, runId);
      await this._animateWire('S1', 'ch1', runId, () => {
        cables.applyPreset('s1-ch1');
      });

      if (!sig.power) {
        this._setNarration('② 拨动信号源右侧开关至 ON，红灯亮起开始输出 S1 交流信号', 0.45);
        await this._sleep(480, runId);
        await this._clickEl('#sig-power-switch', runId, null, 680);
      }

      // Scroll back cleanly to the oscilloscope so student watches the rolling wave lock in!
      await this._scrollToStage('#osc-chassis', runId, 74);

      if (osc.state.ch1.voltsDivIdx < 2) osc.knobs.ch1Volts.setValue(3, false);
      if (osc.state.horiz.timeDivIdx > 7) osc.knobs.timeDiv.setValue(6, false);

      if (osc.state.trigger.source === 'CH1' && Math.abs(osc.state.trigger.level) < 1.5) {
        osc.knobs.trigLevel.setValue(2.9, false);
        await this._sleep(680, runId);
      }

      if (osc.state.trigger.source !== 'CH1') {
        this._setNarration('③ 注意看屏幕波形正在滚动！连按 TRIGGER 区的 SOURCE 键，把触发源切换为 CH1', 0.68);
        await this._sleep(650, runId);
        let guard = 0;
        while (osc.state.trigger.source !== 'CH1' && guard < 5) {
          await this._clickEl('#btn-trig-source', runId, null, 580);
          guard++;
        }
      }

      this._setNarration('④ 缓慢调节 LEVEL（触发电平）回到波形幅度内——看！TRIG\'D 绿灯亮起，波形瞬间锁稳！', 0.96);
      await this._sleep(600, runId);
      await this._turnContinuousKnob(osc.knobs.trigLevel, '#knob-trig-level', 0, runId, 1400);
    }

    // ---- Step 4: 调节幅度与时间刻度 ----
    async _demoStep4(runId) {
      const { osc, sig, cables } = this.ctx;
      if (!osc.state.power) { osc.state.power = true; osc.warmup = 1; }
      osc.knobs.inten.setValue(0.58, false);
      osc.knobs.focus.setValue(0.50, false);
      cables.applyPreset('s1-ch1');
      sig.setPower(true);
      osc.state.ch1.enabled = true;
      osc.state.ch1.gnd = false;
      osc.state.ch1.coupling = 'AC';
      osc.state.trigger.source = 'CH1';
      osc.knobs.trigLevel.setValue(0, false);
      osc.knobs.ch1Pos.setValue(0, false);
      osc.knobs.horizPos.setValue(0, false);
      osc._syncUI();

      if (osc.state.ch1.voltsDivIdx === 3 && osc.state.horiz.timeDivIdx === 6) {
        osc.knobs.ch1Volts.setValue(1, false); // 10V
        osc.knobs.timeDiv.setValue(9, false);  // 500μs
        await this._sleep(600, runId);
      }

      const spec = sig.getSpec('S1');
      let targetVIdx = 3; // 2V
      if (spec && spec.vpp > 10.5) targetVIdx = 2;
      else if (spec && spec.vpp < 5.5) targetVIdx = 4;

      let targetTIdx = 6; // 5ms
      if (spec && spec.freq >= 95) targetTIdx = 7;

      this._setNarration(`① 逐档旋转 CH1 的 VOLTS/DIV 至 ${global.VOLTS_DIV_STEPS[targetVIdx].label}/div，观察波形上下逐渐放大至约 4 格`, 0.45);
      await this._sleep(620, runId);
      await this._stepDiscreteKnob(osc.knobs.ch1Volts, '#knob-ch1-volts', targetVIdx, runId, 760);

      this._setNarration(`② 再逐档旋转 TIME/DIV 至 ${global.TIME_DIV_STEPS[targetTIdx].label}/div，把波形展开成 2～4 个清晰完整周期`, 0.92);
      await this._sleep(620, runId);
      await this._stepDiscreteKnob(osc.knobs.timeDiv, '#knob-time-div', targetTIdx, runId, 680);
    }

    // ---- Step 5: 光标测量 S1 峰峰值 Up-p ----
    async _demoStep5(runId) {
      const { osc, sig, cables } = this.ctx;
      if (!osc.state.power || cables.wires.ch1.target !== 'S1' || !osc.isTriggered) {
        await this._demoStep4(runId);
      }

      osc.state.cursors.v1Div = -0.6;
      osc.state.cursors.v2Div = 0.6;

      this._setNarration('① 点击 CURSORS 区的「ΔV-ΔT-1/ΔT-OFF」键，开启 ΔV 水平电压光标', 0.2);
      await this._sleep(600, runId);
      let guard = 0;
      while (osc.state.cursors.mode !== 'DV' && guard < 5) {
        await this._clickEl('#btn-cursor-mode', runId, null, 600);
        guard++;
      }

      if (osc.state.cursors.active !== 'C1') {
        this._setNarration('② 按「C1-C2」键确认当前选中光标 C1', 0.34);
        await this._sleep(480, runId);
        let g = 0;
        while (osc.state.cursors.active !== 'C1' && g < 5) {
          await this._clickEl('#btn-cursor-select', runId, null, 520);
          g++;
        }
      }

      const spec = sig.getSpec('S1');
      const vDiv = osc.getCh1VoltsDiv();
      const halfDiv = (spec.vpp / 2) / vDiv;
      const pos = osc.state.ch1.position;

      this._setNarration('③ 缓慢旋转 VARIABLE 大旋钮，把屏幕上的 C1 虚线向下对准正弦波最低点（波谷）', 0.56);
      await this._sleep(560, runId);
      await this._spinVariableCursor('v1Div', pos - halfDiv, runId, 1400);

      this._setNarration('④ 再按一次「C1-C2」键，把控制权切换到光标 C2', 0.72);
      await this._sleep(480, runId);
      await this._clickEl('#btn-cursor-select', runId, null, 600);

      this._setNarration(`⑤ 旋转 VARIABLE 把 C2 虚线向上对准最高点（波峰），看左上角读出 ΔV1 = ${spec.vpp.toFixed(2)}V！`, 0.96);
      await this._sleep(560, runId);
      await this._spinVariableCursor('v2Div', pos + halfDiv, runId, 1400);
    }

    // ---- Step 6: 光标测量 S1 周期 T 与频率 f ----
    async _demoStep6(runId) {
      const { osc, sig, cables } = this.ctx;
      if (!osc.state.power || cables.wires.ch1.target !== 'S1' || !osc.isTriggered) {
        await this._demoStep4(runId);
      }

      osc.state.cursors.t1Div = -0.8;
      osc.state.cursors.t2Div = 0.8;

      this._setNarration('① 点击「ΔV-ΔT-1/ΔT-OFF」键，切换到 ΔT 垂直时间光标（两条竖直虚线）', 0.2);
      await this._sleep(600, runId);
      let guard = 0;
      while (osc.state.cursors.mode !== 'DT' && guard < 5) {
        await this._clickEl('#btn-cursor-mode', runId, null, 600);
        guard++;
      }

      if (osc.state.cursors.active !== 'C1') {
        let g = 0;
        while (osc.state.cursors.active !== 'C1' && g < 5) {
          await this._clickEl('#btn-cursor-select', runId, null, 520);
          g++;
        }
      }

      const spec = sig.getSpec('S1');
      const tDiv = osc.getTimeDiv();
      const periodDiv = (1 / spec.freq) / tDiv;
      const leftDiv = osc.state.horiz.position;
      const rightDiv = leftDiv + periodDiv;
      const c1Target = rightDiv <= 4.6 ? leftDiv : (leftDiv - periodDiv);
      const c2Target = c1Target + periodDiv;

      this._setNarration('② 旋转 VARIABLE 旋钮，把垂直光标 C1 对准一个完整周期的左端点', 0.45);
      await this._sleep(560, runId);
      await this._spinVariableCursor('t1Div', c1Target, runId, 1320);

      this._setNarration('③ 按「C1-C2」键切换至光标 C2', 0.60);
      await this._sleep(480, runId);
      await this._clickEl('#btn-cursor-select', runId, null, 600);

      this._setNarration(`④ 旋转 VARIABLE 把 C2 对准同一完整周期的右端点，左上角读出周期 ΔT ≈ ${(1000 / spec.freq).toFixed(2)}ms`, 0.80);
      await this._sleep(560, runId);
      await this._spinVariableCursor('t2Div', c2Target, runId, 1380);
      await this._sleep(800, runId);

      this._setNarration(`⑤ 再按一次「ΔV-ΔT-1/ΔT-OFF」切至 1/ΔT，左上角直接显示频率 ≈ ${spec.freq.toFixed(2)}Hz！`, 0.96);
      await this._sleep(560, runId);
      await this._clickEl('#btn-cursor-mode', runId, null, 900);
    }

    // ---- Step 7: 测量 S4 直流电压 U (DC + GND 两步法) ----
    async _demoStep7(runId) {
      const { osc, sig, cables } = this.ctx;
      if (!osc.state.power) { osc.state.power = true; osc.warmup = 1; }
      osc.knobs.inten.setValue(0.58, false);
      osc.knobs.focus.setValue(0.50, false);
      osc.state.ch1.enabled = true;
      osc.knobs.ch1Pos.setValue(0, false);
      osc.knobs.ch1Volts.setValue(3, false); // 2V/div
      osc.state.cursors.v1Div = -1.4;
      osc.state.cursors.v2Div = 1.0;

      this._setNarration('① 将示波器 CH1 改接至信号源 S4 直流输出端（黑夹仍接 GND）', 0.14);
      await this._sleep(560, runId);
      await this._animateWire('S4', 'ch1', runId, () => {
        cables.applyPreset('s4-ch1');
      });
      if (!sig.power) {
        await this._clickEl('#sig-power-switch', runId, null, 580);
      }

      // Bring full oscilloscope back into prime top view!
      await this._scrollToStage('#osc-chassis', runId, 74);

      if (osc.state.ch1.coupling !== 'DC') {
        this._setNarration('② 按 CH1 左侧的 AC/DC 键切换为 DC 直流耦合（屏幕左下角 ~ 会变成 =）', 0.28);
        await this._sleep(600, runId);
        await this._clickEl('#btn-ch1-acdc', runId, null, 680);
      }

      if (!osc.state.ch1.gnd) {
        this._setNarration('③ 按下 CH1 的 GND 接地键，把扫描线拉回 0V 地电位基线', 0.42);
        await this._sleep(600, runId);
        await this._clickEl('#btn-ch1-gnd', runId, null, 720);
      }

      if (osc.state.cursors.mode !== 'DV') {
        this._setNarration('④ 开启 ΔV 水平光标，准备标记 0V 地电位位置', 0.54);
        await this._sleep(520, runId);
        let guard = 0;
        while (osc.state.cursors.mode !== 'DV' && guard < 5) {
          await this._clickEl('#btn-cursor-mode', runId, null, 560);
          guard++;
        }
      }
      if (osc.state.cursors.active !== 'C1') {
        let g = 0;
        while (osc.state.cursors.active !== 'C1' && g < 5) {
          await this._clickEl('#btn-cursor-select', runId, null, 500);
          g++;
        }
      }

      this._setNarration('⑤ 旋转 VARIABLE 将光标 C1 对准当前 0V 地电位基线', 0.68);
      await this._sleep(560, runId);
      await this._spinVariableCursor('v1Div', osc.state.ch1.position, runId, 1300);
      if (this.ctx.guide) this.ctx.guide.dcGndCalibrated = true;

      this._setNarration('⑥ 再按一次 GND 键关闭接地！注意看屏幕——直流扫描线瞬间向上偏转！', 0.80);
      await this._sleep(620, runId);
      await this._clickEl('#btn-ch1-gnd', runId, null, 920);

      this._setNarration('⑦ 按「C1-C2」切换至光标 C2，用 VARIABLE 对准偏转后的直流扫描线，读出 ΔV1！', 0.96);
      await this._sleep(560, runId);
      await this._clickEl('#btn-cursor-select', runId, null, 560);
      const spec = sig.getSpec('S4');
      const dcDiv = osc.state.ch1.position + spec.dcOffset / osc.getCh1VoltsDiv();
      await this._spinVariableCursor('v2Div', dcDiv, runId, 1380);
    }

    // ---- Step 8: 用 DF2175A 测量 S1 有效值 U2 ----
    async _demoStep8(runId) {
      const { sig, df, cables } = this.ctx;

      this._setNarration('① 将信号源 S1（与 GND）接入右侧 DF2175A 有效值电压表的 INPUT 口', 0.16);
      await this._sleep(580, runId);
      await this._animateWire('S1', 'df', runId, () => {
        cables.applyPreset('s1-df');
      });

      if (!sig.power) {
        this._setNarration('② 向上拨动交直流信号源开关至 ON', 0.28);
        await this._sleep(480, runId);
        await this._clickEl('#sig-power-switch', runId, null, 600);
      }

      if (df.power && df.rangeIdx < 9) {
        df.setPower(false);
        await this._sleep(400, runId);
      }
      if (!df.power) {
        this._setNarration('③ 按下 DF2175A 左下角红色 POWER 开关——开机量程自动回到最大档 300V 保护表头！', 0.44);
        await this._sleep(620, runId);
        await this._clickEl('#df-power-btn', runId, null, 820);
      }

      const vrms = sig.getAcRms('S1', cables.wires.df);
      const ranges = global.DF_RANGES;
      let bestIdx = ranges.length - 1;
      for (let i = 0; i < ranges.length; i++) {
        if (ranges[i].volts >= vrms * 1.03) {
          bestIdx = i;
          break;
        }
      }

      this._setNarration('④ 此时 300V 档指针几乎不动，向左（逆时针）逐档旋转 RANGE 减小量程……', 0.62);
      await this._sleep(680, runId);
      await this._stepDiscreteKnob(df.rangeKnob, '#knob-df-range', bestIdx, runId, 860, async (curIdx) => {
        const r = ranges[curIdx];
        const pct = Math.round((vrms / r.volts) * 100);
        if (curIdx === bestIdx + 1) {
          this._setNarration(`当前 ${r.label} 档指针仅偏转约 ${pct}%（未超过满刻度 1/2），再向左旋一档以减小相对误差！`, 0.84);
          await this._sleep(920, runId);
        } else if (curIdx === bestIdx) {
          const scaleTip = r.scaleType === 10 ? '上排 0–10 刻度' : '中排 0–3 刻度';
          this._setNarration(`⑤ 停在 ${r.label} 档！指针偏转约 ${pct}%（已超过满刻度 1/2），按${scaleTip}读数（点击表盘可放大细看）`, 0.96);
          await this._sleep(800, runId);
        } else {
          this._setNarration(`左旋至 ${r.label} 档（指针仅偏转 ${pct}% < 50%），继续向左减档……`, 0.72);
        }
      });
    }

    // ---- Step 9: 切换到报告标签页 ----
    async _demoStep9(runId) {
      this._setNarration('① 点击「实验报告数据表」标签页，填入表 1、表 2 的测量结果并点击「核对实验数据」', 0.8);
      await this._sleep(560, runId);
      await this._clickEl('#tab-btn-report', runId, null, 720);
    }
  }

  global.DemoAnimator = DemoAnimator;
})(window);
