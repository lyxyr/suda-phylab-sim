/* ==========================================================================
   36 实验分类大厅 UI & 通用实验插件引导引擎 (Reusable Plugin Guide + Demo Helper)
   ========================================================================== */
(function (global) {
  'use strict';

  /**
   * Renders the interactive 36-Experiment Catalog Modal with category filter & live search.
   */
  class LabCatalogUI {
    constructor(onSelectExperiment) {
      this.onSelect = onSelectExperiment;
      this.activeCat = 'all';
      this.searchQuery = '';
      this.currentExpId = 'oscilloscope-1';

      this.modal = document.getElementById('modal-catalog');
      this.catsEl = document.getElementById('catalog-cats');
      this.gridEl = document.getElementById('catalog-grid');
      this.searchEl = document.getElementById('catalog-search');
      this.countEl = document.getElementById('catalog-ready-count');

      this._init();
    }

    setCurrentExp(id) {
      this.currentExpId = id;
      this.render();
    }

    open() {
      this.render();
      if (this.modal) this.modal.classList.add('open');
    }

    close() {
      if (this.modal) this.modal.classList.remove('open');
    }

    _init() {
      const openBtn = document.getElementById('btn-open-catalog');
      if (openBtn) openBtn.addEventListener('click', () => this.open());

      if (this.searchEl) {
        this.searchEl.addEventListener('input', () => {
          this.searchQuery = this.searchEl.value.trim().toLowerCase();
          this.renderGrid();
        });
      }

      if (this.catsEl && global.SudaLab) {
        const exps = global.SudaLab.registry.experiments;
        this.catsEl.innerHTML = global.SudaLab.registry.categories.map((c) => {
          const n = c.id === 'all' ? exps.length : exps.filter((e) => e.category === c.id).length;
          return `<button class="cat-chip ${c.id === 'all' ? 'active' : ''}" data-cat="${c.id}">${c.name} (${n})</button>`;
        }).join('');

        this.catsEl.querySelectorAll('.cat-chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.activeCat = btn.getAttribute('data-cat');
            this.catsEl.querySelectorAll('.cat-chip').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            this.renderGrid();
          });
        });
      }
      this.render();
    }

    render() {
      if (!global.SudaLab) return;
      const exps = global.SudaLab.registry.experiments;
      const readyN = exps.filter((e) => e.status === 'ready').length;
      if (this.countEl) this.countEl.textContent = `已上线 ${readyN} / ${exps.length} 个 1:1 仿真实验`;
      const topBtn = document.getElementById('btn-open-catalog');
      if (topBtn) topBtn.textContent = `📚 实验大厅 (${readyN}/${exps.length})`;
      this.renderGrid();
    }

    renderGrid() {
      if (!this.gridEl || !global.SudaLab) return;
      const exps = global.SudaLab.registry.experiments;
      const filtered = exps.filter((e) => {
        if (this.activeCat !== 'all' && e.category !== this.activeCat) return false;
        if (this.searchQuery) {
          const hay = `${e.title} ${e.code} ${e.summary} ${(e.instruments || []).join(' ')}`.toLowerCase();
          if (!hay.includes(this.searchQuery)) return false;
        }
        return true;
      });

      this.gridEl.innerHTML = filtered.map((e) => {
        const isReady = e.status === 'ready';
        const isCur = e.id === this.currentExpId;
        return `
          <div class="catalog-card ${isReady ? 'ready' : ''} ${isCur ? 'current' : ''}" data-exp-id="${e.id}">
            <div>
              <div class="catalog-card-top">
                <span class="cat-code">${e.code}</span>
                <span class="cat-status ${isReady ? 'ready' : 'planned'}">${isCur ? '当前打开' : (isReady ? '✓ 已上线 1:1' : '待分批上线')}</span>
              </div>
              <div class="catalog-card-title">${e.title}</div>
              <div class="catalog-card-desc">${e.summary}</div>
            </div>
            <div>
              <div class="catalog-card-inst">
                ${(e.instruments || []).map((t) => `<span class="inst-tag">${t}</span>`).join('')}
              </div>
              <div class="catalog-card-foot">
                <a class="catalog-source-link" href="${e.sourceUrl}" target="_blank" rel="noopener" onclick="event.stopPropagation();">查看苏大原课件 ↗</a>
                ${isReady ? '<span style="color:var(--accent-cyan);font-weight:700;">点击进入实验 →</span>' : '<span style="color:var(--text-muted);">下一批排期中</span>'}
              </div>
            </div>
          </div>
        `;
      }).join('');

      this.gridEl.querySelectorAll('.catalog-card.ready').forEach((card) => {
        card.addEventListener('click', () => {
          const id = card.getAttribute('data-exp-id');
          this.close();
          if (this.onSelect) this.onSelect(id);
        });
      });
    }
  }

  /**
   * Reusable step-by-step guide + slow-pace animated demo controller for plugin experiments.
   */
  class PluginGuideEngine {
    constructor(title, containerEl, progressTextEl, progressFillEl, steps, getAnimator, onStepDemo) {
      this.title = title;
      this.container = containerEl;
      this.progressTextEl = progressTextEl;
      this.progressFillEl = progressFillEl;
      this.steps = steps;
      this.getAnimator = getAnimator;
      this.onStepDemo = onStepDemo;
      this.activeIdx = 0;
      this.enabled = true;
      this.completedSet = new Set();
      this._lastSig = '';
      PluginGuideEngine._current = this;
      this.render(true);
    }

    reset() {
      this.activeIdx = 0;
      this.completedSet.clear();
      this._lastSig = '';
      this.render(true);
      this.applySpotlight();
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      this.applySpotlight();
    }

    evaluate() {
      const anim = this.getAnimator ? this.getAnimator() : null;
      if (anim && anim.running) {
        this.render(false);
        return;
      }
      let newlyDone = -1;
      this.steps.forEach((step, idx) => {
        const res = step.checks();
        if (res.every((r) => r.met) && !this.completedSet.has(step.id)) {
          this.completedSet.add(step.id);
          newlyDone = idx;
        }
      });
      if (newlyDone === this.activeIdx && this.activeIdx < this.steps.length - 1) {
        if (global.SudaLab) {
          global.SudaLab.playClick('success');
          global.SudaLab.showToast(`已完成第 ${this.activeIdx + 1} 步！`);
        }
        this.activeIdx++;
      }
      this.render(false);
      this.applySpotlight();
    }

    setActive(idx) {
      this.activeIdx = Math.max(0, Math.min(this.steps.length - 1, idx));
      this.render(true);
      this.applySpotlight();
    }

    applySpotlight() {
      document.querySelectorAll('.spotlight-target').forEach((el) => el.classList.remove('spotlight-target'));
      if (!this.enabled) return;
      const step = this.steps[this.activeIdx];
      if (!step || !step.targets) return;
      step.targets.forEach((sel) => {
        const el = document.querySelector(sel);
        if (el) el.classList.add('spotlight-target');
      });
    }

    render(force = true) {
      if (!this.container) return;
      const evaluated = this.steps.map((s) => s.checks());
      const sig = `${this.activeIdx}|${Array.from(this.completedSet).join(',')}|` +
        evaluated.map((rs) => rs.map((r) => (r.met ? '1' : '0')).join('')).join('|');
      if (!force && sig === this._lastSig) return;
      this._lastSig = sig;

      const done = this.completedSet.size;
      const total = this.steps.length;
      if (this.progressTextEl) this.progressTextEl.textContent = `${done} / ${total} 步已完成`;
      if (this.progressFillEl) this.progressFillEl.style.width = `${Math.round((done / total) * 100)}%`;
      const badge = document.getElementById('guide-tab-badge');
      if (badge) badge.textContent = `${done}/${total}`;

      this.container.innerHTML = this.steps.map((step, idx) => {
        const isActive = idx === this.activeIdx;
        const isDone = this.completedSet.has(step.id);
        const results = evaluated[idx];
        return `
          <div class="guide-step ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}" data-pg-idx="${idx}">
            <div class="guide-step-header">
              <div class="step-num">${isDone ? '✓' : idx + 1}</div>
              <div class="step-title">${step.title}</div>
              <span class="step-tag">${isDone ? '已完成' : (step.slideRef || `Step ${idx + 1}`)}</span>
            </div>
            <div class="guide-step-body">
              <div>${step.desc}</div>
              <ul class="guide-checklist">
                ${results.map((r) => `<li class="${r.met || isDone ? 'met' : ''}"><span class="chk">${r.met || isDone ? '✓' : ''}</span><span>${r.text}</span></li>`).join('')}
              </ul>
              <div class="guide-actions">
                <button class="btn btn-sm" data-pg-act="locate" data-idx="${idx}">定位控件</button>
                <button class="btn btn-sm btn-amber" data-pg-act="demo" data-idx="${idx}">▶ 动画示范本步</button>
                ${idx < total - 1 ? `<button class="btn btn-sm" data-pg-act="next" data-idx="${idx}">下一步 →</button>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');

      this.container.querySelectorAll('.guide-step').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          this.setActive(parseInt(card.getAttribute('data-pg-idx'), 10));
        });
      });

      this.container.querySelectorAll('button[data-pg-act]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = btn.getAttribute('data-pg-act');
          const idx = parseInt(btn.getAttribute('data-idx'), 10);
          if (act === 'locate') {
            this.setActive(idx);
            const firstSel = this.steps[idx].targets?.[0];
            const el = firstSel ? document.querySelector(firstSel) : null;
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else if (act === 'demo') {
            this.setActive(idx);
            if (this.onStepDemo) this.onStepDemo(idx, this.steps[idx].title);
          } else if (act === 'next') {
            this.setActive(idx + 1);
          }
        });
      });
    }
  }

  global.LabCatalogUI = LabCatalogUI;
  global.PluginGuideEngine = PluginGuideEngine;
})(window);
