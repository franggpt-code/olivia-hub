/**
 * =============================================================================
 * CONTROLADOR PRINCIPAL · PORTAL DE APRENDIZAJE DE OLIVIA (4.º PRIMARIA)
 * =============================================================================
 */

class HubApp {
  constructor() {
    this.storageKey = 'olivia_hub_state_v1';
    this.sound = window.soundManager || new SoundManager();
    this.state = this.loadState();
    this.sound.soundEnabled = this.state.soundEnabled;

    this.currentFilter = 'all';
    this.searchQuery = '';
    this.toastTimeout = null;
    this.announceTimeout = null;
    this.lastFocusedBeforeToast = null;

    this.quickChipSuggestions = [
      'Multiplicación',
      'Palabras llanas',
      'Cinco reinos',
      'Plantas',
      'Números romanos',
      'Pronombres'
    ];

    this.init();
  }

  init() {
    document.addEventListener('DOMContentLoaded', () => {
      this.applyGreeting();
      this.renderStats();
      this.renderProgress();
      this.renderQuickChips();
      this.renderBento();
      this.renderRecent();
      this.renderFilterBar();
      this.renderSubjects(false);
      this.updateSoundButton();
      this.setupEventListeners();
    });
  }

  loadState() {
    const fallback = {
      favorites: [],
      reviewed: [],
      recent: [],
      soundEnabled: true
    };
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
        reviewed: Array.isArray(parsed.reviewed) ? parsed.reviewed : [],
        recent: Array.isArray(parsed.recent) ? parsed.recent : [],
        soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true
      };
    } catch (e) {
      return fallback;
    }
  }

  saveState() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch (e) {}
  }

  prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  getAllTopics() {
    const list = [];
    HUB_DATA.subjects.forEach((subject) => {
      subject.topics.forEach((topic) => {
        list.push({ subject, topic });
      });
    });
    return list;
  }

  findTopicById(topicId) {
    for (const subject of HUB_DATA.subjects) {
      const topic = subject.topics.find((t) => t.id === topicId);
      if (topic) return { subject, topic };
    }
    return null;
  }

  applyGreeting() {
    const heading = document.getElementById('main-content');
    if (!heading) return;
    const hour = new Date().getHours();
    let greeting = '¡Hola, Olivia! ¿Qué entrenamos hoy?';
    if (hour >= 6 && hour < 14) {
      greeting = '¡Buenos días, Olivia! ¿Qué entrenamos hoy?';
    } else if (hour >= 14 && hour < 21) {
      greeting = '¡Buenas tardes, Olivia! ¿Qué entrenamos hoy?';
    } else {
      greeting = '¡Buenas noches, Olivia! ¿Repasamos un poco?';
    }
    heading.textContent = greeting;
  }

  setupEventListeners() {
    const searchInput = document.getElementById('search-input');
    const searchClear = document.getElementById('search-clear');

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value;
        if (searchClear) searchClear.hidden = !this.searchQuery.trim();
        this.renderBento();
        this.renderRecent();
        this.renderSubjects(false);
        this.scheduleResultAnnouncement();
      });

      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.searchQuery) {
          e.preventDefault();
          this.clearSearch();
        }
      });
    }

    if (searchClear) {
      searchClear.addEventListener('click', () => {
        this.sound.playClick();
        this.clearSearch();
        if (searchInput) searchInput.focus();
      });
    }

    // Atajo de teclado '/' para ir al buscador
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && activeTag !== 'SELECT') {
          e.preventDefault();
          if (searchInput) searchInput.focus();
        }
      }
    });

    const soundToggle = document.getElementById('sound-toggle');
    if (soundToggle) {
      soundToggle.addEventListener('click', () => {
        const enabled = this.sound.toggleSound();
        this.state.soundEnabled = enabled;
        this.saveState();
        this.updateSoundButton();
        if (enabled) {
          this.sound.initContext();
          this.sound.playClick();
        }
      });
    }

    // Pausar cierre automático del toast cuando el puntero o el foco estén dentro
    const toast = document.getElementById('toast-notification');
    if (toast) {
      toast.addEventListener('mouseenter', () => {
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
      });
      toast.addEventListener('mouseleave', () => {
        this.scheduleToastHide();
      });
      toast.addEventListener('focusin', () => {
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
      });
      toast.addEventListener('focusout', () => {
        if (!toast.contains(document.activeElement)) {
          this.scheduleToastHide();
        }
      });

      const toastClose = toast.querySelector('.toast-close');
      if (toastClose) {
        toastClose.addEventListener('click', () => {
          this.hideToast(true);
        });
      }
    }

    // Delegación global de clics basada en data-action
    document.addEventListener('click', (e) => {
      this.sound.initContext();

      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;

      const action = actionEl.getAttribute('data-action');
      if (action === 'set-filter') {
        const filterId = actionEl.getAttribute('data-filter');
        this.setFilter(filterId);
      } else if (action === 'quick-chip') {
        const query = actionEl.getAttribute('data-query') || '';
        this.applyQuickChip(query);
      } else if (action === 'open-topic') {
        const topicId = actionEl.getAttribute('data-topic-id');
        this.recordTopicVisit(topicId);
        this.sound.playSuccess();
      } else if (action === 'copy-url') {
        const url = actionEl.getAttribute('data-url');
        const title = actionEl.getAttribute('data-title');
        this.copyUrl(url, title, actionEl);
      } else if (action === 'toggle-favorite') {
        const topicId = actionEl.getAttribute('data-topic-id');
        this.toggleFavorite(topicId);
      } else if (action === 'toggle-reviewed') {
        const topicId = actionEl.getAttribute('data-topic-id');
        this.toggleReviewed(topicId);
      } else if (action === 'clear-search') {
        this.sound.playClick();
        this.clearSearch();
      } else if (action === 'clear-recent') {
        this.sound.playClick();
        this.state.recent = [];
        this.saveState();
        this.renderRecent();
      }
    });
  }

  updateSoundButton() {
    const soundToggle = document.getElementById('sound-toggle');
    const icon = document.getElementById('sound-icon');
    const label = document.getElementById('sound-text');
    if (!soundToggle || !icon || !label) return;
    const enabled = this.sound.soundEnabled;
    soundToggle.setAttribute('aria-pressed', String(enabled));
    icon.textContent = enabled ? '🔊' : '🔇';
    label.textContent = enabled ? 'Sonido ON' : 'Sonido OFF';
  }

  renderStats() {
    const totalTopics = this.getAllTopics().length;
    const totalSubjects = HUB_DATA.subjects.length;

    const elTotalTemas = document.getElementById('stat-total-temas');
    if (elTotalTemas) elTotalTemas.textContent = totalTopics;

    const elTotalAsig = document.getElementById('stat-total-asignaturas');
    if (elTotalAsig) elTotalAsig.textContent = totalSubjects;

    const elFooterUpdated = document.getElementById('footer-updated');
    if (elFooterUpdated) elFooterUpdated.textContent = HUB_DATA.lastUpdated;

    const elFooterEditorial = document.getElementById('footer-editorial');
    if (elFooterEditorial) elFooterEditorial.textContent = HUB_DATA.editorial;
  }

  renderProgress() {
    const allIds = new Set(this.getAllTopics().map((item) => item.topic.id));
    const reviewedCount = this.state.reviewed.filter((id) => allIds.has(id)).length;
    const total = allIds.size;
    const pct = total > 0 ? Math.round((reviewedCount / total) * 100) : 0;

    const summary = document.getElementById('progress-summary');
    const bar = document.getElementById('progress-bar');
    const fill = document.getElementById('progress-fill');
    const hint = document.getElementById('progress-hint');

    if (summary) summary.textContent = `${reviewedCount} / ${total} repasados`;
    if (bar) bar.setAttribute('aria-valuenow', String(pct));
    if (fill) fill.style.width = `${pct}%`;

    if (hint) {
      if (reviewedCount === 0) {
        hint.textContent = 'Marca con ⭐ tus temas favoritos o con ✓ los que ya hayas repasado.';
      } else if (reviewedCount === total) {
        hint.textContent = '¡Enhorabuena, Olivia! Has completado todos los temas del curso.';
      } else {
        hint.textContent = `¡Genial! Llevas un ${pct}% del curso repasado. ¡A por el siguiente tema!`;
      }
    }
  }

  renderQuickChips() {
    const container = document.getElementById('quick-chips');
    if (!container) return;

    const chipsHtml = this.quickChipSuggestions
      .map(
        (term) => `
          <button type="button" class="quick-chip" data-action="quick-chip" data-query="${this.escapeHtml(term)}">
            ${this.escapeHtml(term)}
          </button>
        `
      )
      .join('');

    container.innerHTML = `<span class="quick-chips-label">Búsqueda rápida:</span>${chipsHtml}`;
  }

  applyQuickChip(query) {
    this.sound.playClick();
    const searchInput = document.getElementById('search-input');
    const searchClear = document.getElementById('search-clear');
    this.searchQuery = query;
    if (searchInput) searchInput.value = query;
    if (searchClear) searchClear.hidden = false;
    this.renderBento();
    this.renderRecent();
    this.renderSubjects(true);
    this.scheduleResultAnnouncement();
  }

  renderBento() {
    const container = document.getElementById('bento-container');
    if (!container) return;

    const showBento = this.currentFilter === 'all' && !this.searchQuery.trim();
    container.hidden = !showBento;
    if (!showBento) {
      container.innerHTML = '';
      return;
    }

    const cardsHtml = HUB_DATA.subjects
      .map((subject) => {
        const sortedTopics = [...subject.topics].sort((a, b) => a.topicNumber - b.topicNumber);
        const latestTopic = sortedTopics[sortedTopics.length - 1];
        const pillsHtml = sortedTopics
          .map(
            (topic) => `
              <a
                href="${this.escapeHtml(topic.vercelUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                class="bento-pill-link"
                data-action="open-topic"
                data-topic-id="${this.escapeHtml(topic.id)}"
                aria-label="Abrir Tema ${topic.topicNumber} de ${this.escapeHtml(subject.name)}: ${this.escapeHtml(topic.shortTitle)}">
                <span>${this.escapeHtml(topic.emoji || '📘')}</span>
                <span>T${topic.topicNumber}</span>
              </a>
            `
          )
          .join('');

        return `
          <article class="bento-card" data-subject="${this.escapeHtml(subject.id)}">
            <div class="bento-top">
              <div class="bento-identity">
                <span class="bento-icon" aria-hidden="true">${subject.icon}</span>
                <div>
                  <h2 class="bento-name">${this.escapeHtml(subject.name)}</h2>
                  <p class="bento-latest">Último: ${this.escapeHtml(latestTopic ? latestTopic.shortTitle : '')}</p>
                </div>
              </div>
              <span class="bento-count">${sortedTopics.length} ${sortedTopics.length === 1 ? 'tema' : 'temas'}</span>
            </div>

            <div class="bento-pills-row">
              ${pillsHtml}
            </div>

            <button
              type="button"
              class="bento-filter-btn"
              data-action="set-filter"
              data-filter="${this.escapeHtml(subject.id)}">
              <span>Ver detalles de ${this.escapeHtml(subject.shortName)}</span>
              <span aria-hidden="true">→</span>
            </button>
          </article>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="section-kicker">
        <h2 class="section-kicker-title">Acceso rápido por asignatura</h2>
      </div>
      <div class="subjects-bento">${cardsHtml}</div>
    `;
  }

  renderRecent() {
    const container = document.getElementById('recent-container');
    if (!container) return;

    const validRecent = this.state.recent
      .map((entry) => this.findTopicById(entry.id))
      .filter(Boolean)
      .slice(0, 3);

    if (validRecent.length === 0 || this.searchQuery.trim()) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }

    container.hidden = false;
    const pillsHtml = validRecent
      .map(
        ({ subject, topic }) => `
          <a
            href="${this.escapeHtml(topic.vercelUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="recent-pill"
            data-subject="${this.escapeHtml(subject.id)}"
            data-action="open-topic"
            data-topic-id="${this.escapeHtml(topic.id)}">
            <span aria-hidden="true">${this.escapeHtml(topic.emoji || subject.icon)}</span>
            <span>${this.escapeHtml(subject.shortName)} · T${topic.topicNumber}: ${this.escapeHtml(topic.shortTitle)}</span>
          </a>
        `
      )
      .join('');

    container.innerHTML = `
      <div class="recent-left">
        <span class="recent-label">🕒 Recientes:</span>
        ${pillsHtml}
      </div>
      <button type="button" class="recent-clear-btn" data-action="clear-recent">Limpiar</button>
    `;
  }

  renderFilterBar() {
    const bar = document.getElementById('filter-bar');
    if (!bar) return;

    const totalTopics = this.getAllTopics().length;
    const favCount = this.state.favorites.filter((id) => this.findTopicById(id)).length;

    const buttons = [
      {
        id: 'all',
        icon: '🌟',
        label: 'Todas',
        count: totalTopics,
        subject: 'extras'
      },
      ...HUB_DATA.subjects.map((s) => ({
        id: s.id,
        icon: s.icon,
        label: s.name,
        count: s.topics.length,
        subject: s.id
      })),
      {
        id: 'favorites',
        icon: '⭐',
        label: 'Favoritos',
        count: favCount,
        subject: 'lengua'
      },
      {
        id: 'extras',
        icon: '🎵',
        label: 'Música & Archivo',
        count: HUB_DATA.extras.length,
        subject: 'extras'
      }
    ];

    bar.innerHTML = buttons
      .map((btn) => {
        const pressed = this.currentFilter === btn.id;
        return `
          <button
            type="button"
            class="filter-btn"
            data-action="set-filter"
            data-filter="${this.escapeHtml(btn.id)}"
            data-subject="${this.escapeHtml(btn.subject)}"
            aria-pressed="${pressed}">
            <span aria-hidden="true">${btn.icon}</span>
            <span>${this.escapeHtml(btn.label)}</span>
            <span class="filter-count">${btn.count}</span>
          </button>
        `;
      })
      .join('');
  }

  setFilter(filterId) {
    if (this.currentFilter === filterId) return;
    this.sound.playClick();
    this.currentFilter = filterId;
    this.renderFilterBar();
    this.renderBento();
    this.renderSubjects(true);
    this.scheduleResultAnnouncement();
  }

  recordTopicVisit(topicId) {
    if (!topicId) return;
    const filtered = this.state.recent.filter((entry) => entry.id !== topicId);
    this.state.recent = [{ id: topicId, visitedAt: Date.now() }, ...filtered].slice(0, 5);
    this.saveState();
    this.renderRecent();
  }

  toggleFavorite(topicId) {
    const idx = this.state.favorites.indexOf(topicId);
    const added = idx === -1;
    if (added) {
      this.state.favorites.push(topicId);
      this.sound.playCorrect();
    } else {
      this.state.favorites.splice(idx, 1);
      this.sound.playClick();
    }
    this.saveState();
    this.renderFilterBar();
    this.renderSubjects(this.currentFilter === 'favorites');
  }

  toggleReviewed(topicId) {
    const idx = this.state.reviewed.indexOf(topicId);
    const marked = idx === -1;
    if (marked) {
      this.state.reviewed.push(topicId);
      this.sound.playSuccess();
      this.celebrateConfetti();
      this.showToast('¡Tema marcado como repasado! Sigue así, Olivia.');
    } else {
      this.state.reviewed.splice(idx, 1);
      this.sound.playClick();
    }
    this.saveState();
    this.renderProgress();
    this.renderSubjects(false);
  }

  celebrateConfetti() {
    if (this.prefersReducedMotion() || typeof window.confetti !== 'function') return;
    try {
      window.confetti({
        particleCount: 55,
        spread: 65,
        origin: { y: 0.7 }
      });
    } catch (e) {}
  }

  topicMatchesQuery(subject, topic, qNorm) {
    if (!qNorm) return true;
    const haystack = this.normalizeText(
      [
        subject.name,
        subject.shortName,
        topic.title,
        topic.shortTitle,
        `tema ${topic.topicNumber}`,
        topic.summary,
        ...(topic.keyPoints || [])
      ].join(' ')
    );
    return haystack.includes(qNorm);
  }

  extraMatchesQuery(extra, qNorm) {
    if (!qNorm) return true;
    const linkNames = Array.isArray(extra.links) ? extra.links.map((l) => l.name).join(' ') : '';
    const haystack = this.normalizeText(
      [extra.name, extra.subject, extra.title, extra.summary, extra.tag, linkNames].join(' ')
    );
    return haystack.includes(qNorm);
  }

  countVisibleMatches() {
    const qNorm = this.normalizeText(this.searchQuery);
    let matches = 0;

    if (this.currentFilter !== 'extras') {
      const subjects =
        this.currentFilter === 'all' || this.currentFilter === 'favorites'
          ? HUB_DATA.subjects
          : HUB_DATA.subjects.filter((s) => s.id === this.currentFilter);

      subjects.forEach((subject) => {
        subject.topics.forEach((topic) => {
          const favOk = this.currentFilter !== 'favorites' || this.state.favorites.includes(topic.id);
          if (favOk && this.topicMatchesQuery(subject, topic, qNorm)) {
            matches += 1;
          }
        });
      });
    }

    if (this.currentFilter === 'all' || this.currentFilter === 'extras') {
      HUB_DATA.extras.forEach((extra) => {
        if (this.extraMatchesQuery(extra, qNorm)) matches += 1;
      });
    }

    return matches;
  }

  scheduleResultAnnouncement() {
    if (this.announceTimeout) clearTimeout(this.announceTimeout);
    this.announceTimeout = setTimeout(() => {
      const count = this.countVisibleMatches();
      this.announce(`${count} ${count === 1 ? 'resultado visible' : 'resultados visibles'}`);
    }, 350);
  }

  announce(message) {
    const announcer = document.getElementById('sr-announcer');
    if (announcer) {
      announcer.textContent = message;
    }
  }

  renderSubjects(useTransition) {
    const container = document.getElementById('subjects-container');
    if (!container) return;

    const updateDom = () => {
      container.innerHTML = this.buildSubjectsMarkup();
    };

    if (useTransition && document.startViewTransition && !this.prefersReducedMotion()) {
      document.startViewTransition(updateDom);
    } else {
      updateDom();
    }
  }

  buildSubjectsMarkup() {
    const qNorm = this.normalizeText(this.searchQuery);
    let html = '';
    let totalMatches = 0;

    if (this.currentFilter !== 'extras') {
      const subjectsToRender =
        this.currentFilter === 'all' || this.currentFilter === 'favorites'
          ? HUB_DATA.subjects
          : HUB_DATA.subjects.filter((s) => s.id === this.currentFilter);

      subjectsToRender.forEach((subject) => {
        const matchingTopics = subject.topics.filter((topic) => {
          const favOk = this.currentFilter !== 'favorites' || this.state.favorites.includes(topic.id);
          return favOk && this.topicMatchesQuery(subject, topic, qNorm);
        });

        if (matchingTopics.length > 0) {
          totalMatches += matchingTopics.length;
          html += this.renderSubjectSection(subject, matchingTopics);
        }
      });
    }

    if (this.currentFilter === 'all' || this.currentFilter === 'extras') {
      const matchingExtras = HUB_DATA.extras.filter((extra) => this.extraMatchesQuery(extra, qNorm));
      if (matchingExtras.length > 0) {
        totalMatches += matchingExtras.length;
        html += this.renderExtrasSection(matchingExtras);
      }
    }

    if (totalMatches === 0) {
      if (this.currentFilter === 'favorites' && !qNorm) {
        return `
          <div class="empty-state">
            <div class="empty-icon" aria-hidden="true">⭐</div>
            <h2 class="empty-title">Aún no tienes temas favoritos</h2>
            <p class="empty-desc">Pulsa la estrella ⭐ en cualquier tema para tenerlo siempre a mano aquí.</p>
            <button type="button" class="empty-reset-btn" data-action="set-filter" data-filter="all">
              Explorar todas las asignaturas
            </button>
          </div>
        `;
      }

      return `
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">🔍</div>
          <h2 class="empty-title">No encontramos temas con "${this.escapeHtml(this.searchQuery)}"</h2>
          <p class="empty-desc">Prueba con palabras como <em>multiplicación, llanas, plantas, salud, números romanos o reinos</em>.</p>
          <button type="button" class="empty-reset-btn" data-action="clear-search">
            Limpiar búsqueda y ver todo
          </button>
        </div>
      `;
    }

    return html;
  }

  renderSubjectSection(subject, topics) {
    const maxTopicNum = Math.max(...subject.topics.map((t) => t.topicNumber));
    const cardsHtml = topics.map((topic) => this.renderTopicCard(subject, topic, maxTopicNum)).join('');

    return `
      <section class="subject-section" id="section-${this.escapeHtml(subject.id)}" data-subject="${this.escapeHtml(subject.id)}">
        <div class="subject-header">
          <div class="subject-header-main">
            <span class="subject-icon-box" aria-hidden="true">${subject.icon}</span>
            <div>
              <div class="subject-title-row">
                <h2 class="subject-title">${this.escapeHtml(subject.name)}</h2>
                <span class="subject-count-badge">
                  ${topics.length} ${topics.length === 1 ? 'tema' : 'temas'}
                </span>
              </div>
              <p class="subject-desc">${this.escapeHtml(subject.description)}</p>
            </div>
          </div>
        </div>

        <div class="topics-grid">
          ${cardsHtml}
        </div>
      </section>
    `;
  }

  renderTopicCard(subject, topic, maxTopicNum) {
    const isFav = this.state.favorites.includes(topic.id);
    const isReviewed = this.state.reviewed.includes(topic.id);
    const isLatest = topic.topicNumber === maxTopicNum;

    const keyPointsHtml = (topic.keyPoints || [])
      .map(
        (point) => `
          <li class="keypoints-item">
            <span class="keypoints-check" aria-hidden="true">✓</span>
            <span>${this.escapeHtml(point)}</span>
          </li>
        `
      )
      .join('');

    return `
      <article class="topic-card" data-subject="${this.escapeHtml(subject.id)}" style="view-transition-name: card-${this.escapeHtml(topic.id)}">
        <header class="card-header">
          <div class="card-badges">
            <span class="topic-badge">Tema ${topic.topicNumber}</span>
            ${isLatest ? '<span class="new-badge">Nuevo</span>' : ''}
            <span class="live-badge">
              <span class="live-dot" aria-hidden="true"></span>
              <span>En línea</span>
            </span>
          </div>

          <div class="card-quick-toggles">
            <button
              type="button"
              class="card-icon-btn"
              data-action="toggle-favorite"
              data-toggle="favorite"
              data-topic-id="${this.escapeHtml(topic.id)}"
              aria-pressed="${isFav}"
              aria-label="${isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}: ${this.escapeHtml(topic.title)}">
              ${isFav ? '★' : '☆'}
            </button>
            <button
              type="button"
              class="card-icon-btn"
              data-action="toggle-reviewed"
              data-toggle="reviewed"
              data-topic-id="${this.escapeHtml(topic.id)}"
              aria-pressed="${isReviewed}"
              aria-label="${isReviewed ? 'Desmarcar como repasado' : 'Marcar como repasado'}: ${this.escapeHtml(topic.title)}">
              ✓
            </button>
          </div>
        </header>

        <div class="card-title-row">
          <span class="card-emoji" aria-hidden="true">${this.escapeHtml(topic.emoji || '📘')}</span>
          <h3 class="card-title">
            <a
              href="${this.escapeHtml(topic.vercelUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              class="card-link"
              data-action="open-topic"
              data-topic-id="${this.escapeHtml(topic.id)}">
              ${this.escapeHtml(topic.title)}
            </a>
          </h3>
        </div>

        <div class="card-content">
          <p class="card-summary">${this.escapeHtml(topic.summary)}</p>
          <div class="keypoints-box">
            <span class="keypoints-label">Saberes clave</span>
            <ul class="keypoints-list" role="list">
              ${keyPointsHtml}
            </ul>
          </div>
        </div>

        <footer class="card-footer">
          <span class="cta-pill" aria-hidden="true">
            <span>Entrar al Tema ${topic.topicNumber}</span>
            <span>🚀</span>
          </span>

          <div class="card-secondary-actions">
            <button
              type="button"
              class="secondary-btn secondary-btn--grow"
              data-action="copy-url"
              data-url="${this.escapeHtml(topic.vercelUrl)}"
              data-title="${this.escapeHtml(topic.title)}"
              aria-label="Copiar URL de ${this.escapeHtml(topic.title)}">
              <span aria-hidden="true">📋</span>
              <span>Copiar URL</span>
            </button>
            <a
              href="${this.escapeHtml(topic.githubUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              class="secondary-btn"
              aria-label="Ver código en GitHub de ${this.escapeHtml(topic.title)}">
              <span aria-hidden="true">🐙</span>
              <span>GitHub</span>
            </a>
          </div>
        </footer>
      </article>
    `;
  }

  renderExtrasSection(extras) {
    const cardsHtml = extras
      .map((item) => {
        let actionsHtml = '';
        if (item.vercelUrl) {
          actionsHtml = `
            <a
              href="${this.escapeHtml(item.vercelUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              class="extra-primary-link">
              <span>Abrir Aplicación</span>
              <span aria-hidden="true">🚀</span>
            </a>
          `;
        } else if (Array.isArray(item.links)) {
          actionsHtml = `
            <div class="extra-links-grid">
              ${item.links
                .map(
                  (link) => `
                    <a
                      href="${this.escapeHtml(link.url)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="extra-mini-link">
                      ${this.escapeHtml(link.name)}
                    </a>
                  `
                )
                .join('')}
            </div>
          `;
        }

        return `
          <article class="extra-card">
            <div>
              <div class="extra-top">
                <span class="extra-subject">${this.escapeHtml(item.subject)}</span>
                <span class="extra-tag">${this.escapeHtml(item.tag)}</span>
              </div>
              <div class="extra-title-row">
                <span aria-hidden="true" style="font-size: 1.5rem;">${item.icon}</span>
                <h3 class="extra-title">${this.escapeHtml(item.title)}</h3>
              </div>
              <p class="extra-summary">${this.escapeHtml(item.summary)}</p>
            </div>
            <div>${actionsHtml}</div>
          </article>
        `;
      })
      .join('');

    return `
      <section class="subject-section" id="section-extras" data-subject="extras">
        <div class="subject-header">
          <div class="subject-header-main">
            <span class="subject-icon-box" aria-hidden="true">⭐</span>
            <div>
              <div class="subject-title-row">
                <h2 class="subject-title">Música y Archivo Histórico</h2>
                <span class="subject-count-badge">${extras.length} recursos</span>
              </div>
              <p class="subject-desc">Otros proyectos educativos interactivos y repositorios complementarios de 3.º de Primaria.</p>
            </div>
          </div>
        </div>
        <div class="extras-grid">${cardsHtml}</div>
      </section>
    `;
  }

  copyUrl(url, title, triggerEl) {
    this.sound.playCorrect();
    this.lastFocusedBeforeToast = triggerEl || document.activeElement;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(url)
        .then(() => {
          this.showToast(`¡Enlace copiado! (${title})`);
        })
        .catch(() => {
          this.fallbackCopy(url, title);
        });
    } else {
      this.fallbackCopy(url, title);
    }
  }

  fallbackCopy(url, title) {
    const input = document.createElement('input');
    input.value = url;
    document.body.appendChild(input);
    input.select();
    try {
      document.execCommand('copy');
      this.showToast(`¡Enlace copiado! (${title})`);
    } catch (e) {
      window.prompt('Copia este enlace:', url);
    }
    document.body.removeChild(input);
  }

  showToast(message) {
    const toast = document.getElementById('toast-notification');
    const toastMsg = document.getElementById('toast-message');
    if (!toast || !toastMsg) return;

    toastMsg.textContent = message;

    const supportsPopover = Object.hasOwn(HTMLElement.prototype, 'popover');
    if (supportsPopover && typeof toast.showPopover === 'function') {
      try {
        if (!toast.matches(':popover-open')) {
          toast.showPopover();
        }
      } catch (e) {
        toast.classList.add('is-open');
      }
    } else {
      toast.classList.add('is-open');
    }

    if (typeof document.ariaNotify === 'function') {
      document.ariaNotify(message);
    } else {
      this.announce(message);
    }

    this.scheduleToastHide();
  }

  scheduleToastHide() {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      const toast = document.getElementById('toast-notification');
      if (toast && toast.contains(document.activeElement)) {
        return;
      }
      this.hideToast(false);
    }, 4000);
  }

  hideToast(restoreFocus) {
    const toast = document.getElementById('toast-notification');
    if (!toast) return;

    if (this.toastTimeout) clearTimeout(this.toastTimeout);

    const supportsPopover = Object.hasOwn(HTMLElement.prototype, 'popover');
    if (supportsPopover && typeof toast.hidePopover === 'function') {
      try {
        if (toast.matches(':popover-open')) {
          toast.hidePopover();
        }
      } catch (e) {}
    }
    toast.classList.remove('is-open');

    if (restoreFocus && this.lastFocusedBeforeToast && typeof this.lastFocusedBeforeToast.focus === 'function') {
      this.lastFocusedBeforeToast.focus();
      this.lastFocusedBeforeToast = null;
    }
  }

  clearSearch() {
    this.searchQuery = '';
    const searchInput = document.getElementById('search-input');
    const searchClear = document.getElementById('search-clear');
    if (searchInput) searchInput.value = '';
    if (searchClear) searchClear.hidden = true;
    this.currentFilter = 'all';
    this.renderFilterBar();
    this.renderBento();
    this.renderRecent();
    this.renderSubjects(true);
    this.scheduleResultAnnouncement();
  }
}

const app = new HubApp();
window.app = app;
