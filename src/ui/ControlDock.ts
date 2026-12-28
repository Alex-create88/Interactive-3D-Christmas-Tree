import { resolveOpeningTitle, resolvePosterCopy } from '../config';

export type CameraPresetId = 'hero' | 'detail' | 'halo';

export interface ControlDockCallbacks {
  onSelectPreset: (preset: CameraPresetId) => void;
  onToggleMorph: () => void;
  onToggleDirectorReel: () => void;
  onHueChange: (radians: number) => void;
  onHueReset: () => void;
  onToggleHandGesture: () => void | Promise<boolean>;
  onToggleAudio: () => boolean;
}

export interface ControlDockHandle {
  setActivePreset: (preset: CameraPresetId | null) => void;
  setGalaxyMode: (isGalaxy: boolean) => void;
  setDirectorPlaying: (playing: boolean) => void;
  setPosterVisible: (visible: boolean) => void;
  setLetterboxEnabled: (enabled: boolean) => void;
  setDropVeilVisible: (visible: boolean) => void;
  setRecordingIndicator: (recording: boolean) => void;
  setHueValue: (radians: number) => void;
  setAudioEnabled: (enabled: boolean) => void;
  setHandGestureEnabled: (enabled: boolean) => void;
  setHandGestureLoading: (loading: boolean) => void;
  setHandCursor: (visible: boolean, screenX: number, screenY: number, isHighlight: boolean) => void;
  toggleHandPreviewVisible: () => void;
  getHandPreviewElements: () => { canvas: HTMLCanvasElement; label: HTMLElement };
  showToast: (message: string, durationMs?: number) => void;
  replayOpeningTitle: () => void;
  clearOpeningTitle: () => void;
  dispose: () => void;
}

const AUTO_HIDE_DELAY_MS = 4000;

const ICON_SPARKLE = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 1.5L9.45 6.55L14.5 8L9.45 9.45L8 14.5L6.55 9.45L1.5 8L6.55 6.55Z" />
  </svg>
`;

const ICON_PLAY = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M5 3.4L12.6 8L5 12.6Z" />
  </svg>
`;

const ICON_RESET = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3.2 8a4.8 4.8 0 1 0 1.4-3.4L2.8 6.4" />
    <path d="M2.8 3.2v3.2h3.2" />
  </svg>
`;

const ICON_AUDIO_OFF = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2.5 6.2h2.4l3.3-2.8v9.2L4.9 9.8H2.5z" />
    <path d="M11 6l3 4" />
    <path d="M14 6l-3 4" />
  </svg>
`;

const ICON_AUDIO_ON = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2.5 6.2h2.4l3.3-2.8v9.2L4.9 9.8H2.5z" />
    <path d="M10.7 5.7a3.2 3.2 0 0 1 0 4.6" />
    <path d="M12.6 4a5.6 5.6 0 0 1 0 8" />
  </svg>
`;

const ICON_HAND = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M5.2 8.2V4.1a.9.9 0 0 1 1.8 0v3.2" />
    <path d="M7 7.1V2.9a.9.9 0 0 1 1.8 0v4.2" />
    <path d="M8.8 7.3V3.7a.9.9 0 0 1 1.8 0v3.9" />
    <path d="M10.6 7.8V5.3a.9.9 0 0 1 1.8 0v4.1a4.2 4.2 0 0 1-4.2 4.2H7.6a3.9 3.9 0 0 1-3.4-2L2.6 8.8a.95.95 0 0 1 1.5-1.15l1.1 1.15" />
  </svg>
`;

// Exact Rodrigues hue rotation matching GLSL applyHueShift for theme-reactive glass accent
export function computeAccentRgb(radians: number): string {
  const baseR = 0.66;
  const baseG = 0.86;
  const baseB = 1.0;

  if (Math.abs(radians) < 0.001) {
    return '168, 218, 255';
  }

  const k = 0.57735027;
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  const dot = k * (baseR + baseG + baseB);
  const crossR = k * (baseB - baseG);
  const crossG = k * (baseR - baseB);
  const crossB = k * (baseG - baseR);

  const r = Math.round(Math.max(0.28, Math.min(1, baseR * c + crossR * s + k * dot * (1 - c))) * 255);
  const g = Math.round(Math.max(0.28, Math.min(1, baseG * c + crossG * s + k * dot * (1 - c))) * 255);
  const b = Math.round(Math.max(0.28, Math.min(1, baseB * c + crossB * s + k * dot * (1 - c))) * 255);

  return `${r}, ${g}, ${b}`;
}

/**
 * Ultra-minimal theme-reactive frosted-glass capsule bar + ephemeral opening editorial
 * title and velvet first-frame curtain. Auto-hides smoothly after 4s of mouse inactivity.
 */
export function createControlDock(
  mount: HTMLElement,
  callbacks: ControlDockCallbacks,
): ControlDockHandle {
  const timers: number[] = [];

  // 1. Velvet first-frame premiere curtain
  const curtain = document.createElement('div');
  curtain.className = 'premiere-curtain';
  curtain.setAttribute('aria-hidden', 'true');
  mount.appendChild(curtain);

  requestAnimationFrame(() => {
    curtain.classList.add('is-revealed');
  });
  timers.push(
    window.setTimeout(() => {
      curtain.remove();
    }, 850),
  );

  // 2. Ephemeral Opening Editorial Film Title (0.55s -> 3.65s fade, zero permanent overlay)
  let titleEl: HTMLDivElement | null = null;
  let titleTimers: number[] = [];

  const clearOpeningTitle = (): void => {
    for (const id of titleTimers) {
      window.clearTimeout(id);
    }
    titleTimers = [];
    if (titleEl) {
      titleEl.remove();
      titleEl = null;
    }
  };

  const playOpeningTitle = (): void => {
    clearOpeningTitle();
    const { main: titleMainText, sub: titleSubText } = resolveOpeningTitle();
    const el = document.createElement('div');
    el.className = 'opening-title';
    el.setAttribute('aria-hidden', 'true');

    const mainDiv = document.createElement('div');
    mainDiv.className = 'opening-title__main';
    mainDiv.textContent = titleMainText;
    el.appendChild(mainDiv);

    if (titleSubText.length > 0) {
      const subDiv = document.createElement('div');
      subDiv.className = 'opening-title__sub';
      subDiv.textContent = titleSubText;
      el.appendChild(subDiv);
    }
    mount.appendChild(el);
    titleEl = el;

    titleTimers.push(
      window.setTimeout(() => {
        el.classList.add('is-visible');
      }, 480),
    );
    titleTimers.push(
      window.setTimeout(() => {
        el.classList.remove('is-visible');
        el.classList.add('is-exiting');
      }, 2650),
    );
    titleTimers.push(
      window.setTimeout(() => {
        if (titleEl === el) {
          el.remove();
          titleEl = null;
        }
      }, 3900),
    );
  };

  playOpeningTitle();

  // 2B. Editorial Gilt-Serif Poster Copy (16:9 left negative space / 9:16 upper sky)
  const posterCopy = resolvePosterCopy();
  const posterOverlay = document.createElement('aside');
  posterOverlay.className = 'poster-overlay';
  posterOverlay.setAttribute('aria-hidden', 'true');

  const ornamentRow = document.createElement('div');
  ornamentRow.className = 'poster-overlay__ornament';
  ornamentRow.innerHTML = '<span class="poster-line"></span><span class="poster-star">✦</span><span class="poster-line"></span>';
  posterOverlay.appendChild(ornamentRow);

  const headlineEl = document.createElement('div');
  headlineEl.className = 'poster-overlay__headline';
  headlineEl.textContent = posterCopy.headline;
  posterOverlay.appendChild(headlineEl);

  if (posterCopy.dedication.length > 0) {
    const dedicationEl = document.createElement('div');
    dedicationEl.className = 'poster-overlay__dedication';
    dedicationEl.textContent = posterCopy.dedication;
    posterOverlay.appendChild(dedicationEl);
  }

  const blessingEl = document.createElement('div');
  blessingEl.className = 'poster-overlay__blessing';
  blessingEl.textContent = posterCopy.blessing;
  posterOverlay.appendChild(blessingEl);

  mount.appendChild(posterOverlay);

  // 2C. 2.35:1 Theatrical Cinema Letterbox Bars (toggled via L)
  const letterboxTop = document.createElement('div');
  letterboxTop.className = 'cinema-letterbox cinema-letterbox--top';
  letterboxTop.setAttribute('aria-hidden', 'true');
  const letterboxBottom = document.createElement('div');
  letterboxBottom.className = 'cinema-letterbox cinema-letterbox--bottom';
  letterboxBottom.setAttribute('aria-hidden', 'true');
  mount.appendChild(letterboxTop);
  mount.appendChild(letterboxBottom);

  // 2D. Ephemeral Local BGM Drag-Over Veil (visible ONLY while dragging audio file over window)
  const dropVeil = document.createElement('div');
  dropVeil.className = 'bgm-drop-veil';
  dropVeil.setAttribute('aria-hidden', 'true');
  dropVeil.innerHTML = '<div class="bgm-drop-veil__card">释放音频 · 开启 BGM 毫秒级踩点律动</div>';
  mount.appendChild(dropVeil);

  // 2E. Whisper-Subtle DOM-Only REC Pill (NEVER drawn into exported video canvas)
  const recBadge = document.createElement('div');
  recBadge.className = 'rec-status-dot';
  recBadge.setAttribute('aria-hidden', 'true');
  recBadge.innerHTML = '<span class="rec-pulse"></span><span>REC 60FPS</span>';
  mount.appendChild(recBadge);

  // 2F. Ephemeral Frosted Toast (camera status / gesture notifications)
  const toastEl = document.createElement('div');
  toastEl.className = 'scene-toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  mount.appendChild(toastEl);

  let toastTimer: number | null = null;
  const showToast = (message: string, durationMs = 3600): void => {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimer = null;
    }, durationMs);
  };

  // 2G. Air-Gesture Fingertip Stardust Halo (GPU transform-only, hidden unless hand detected)
  const handCursorEl = document.createElement('div');
  handCursorEl.className = 'hand-air-cursor';
  handCursorEl.setAttribute('aria-hidden', 'true');
  handCursorEl.innerHTML = '<span class="hand-air-cursor__ring"></span><span class="hand-air-cursor__core"></span>';
  mount.appendChild(handCursorEl);

  // 2H. Sleek Bottom-Right Glass PIP Hand Skeleton Preview (hidden unless hand mode ON)
  let handEnabled = false;
  let handPreviewHiddenByUser = false;

  const handPip = document.createElement('aside');
  handPip.className = 'hand-pip';
  handPip.setAttribute('aria-label', '隔空手势骨架预览');

  const handPipCanvas = document.createElement('canvas');
  handPipCanvas.className = 'hand-pip__canvas';
  handPipCanvas.width = 172;
  handPipCanvas.height = 128;
  handPip.appendChild(handPipCanvas);

  const handPipBar = document.createElement('div');
  handPipBar.className = 'hand-pip__bar';

  const handPipDot = document.createElement('span');
  handPipDot.className = 'hand-pip__dot';
  handPipBar.appendChild(handPipDot);

  const handPipStatus = document.createElement('span');
  handPipStatus.className = 'hand-pip__status';
  handPipStatus.textContent = '等待手势...';
  handPipBar.appendChild(handPipStatus);

  const handPipClose = document.createElement('button');
  handPipClose.type = 'button';
  handPipClose.className = 'hand-pip__close';
  handPipClose.textContent = '×';
  handPipClose.title = '隐藏骨架小窗 (Shift+H 切换)';
  handPipClose.setAttribute('aria-label', '隐藏骨架小窗');
  handPipClose.addEventListener('click', (e) => {
    e.stopPropagation();
    handPipClose.blur();
    handPreviewHiddenByUser = true;
    handPip.classList.remove('is-visible');
    showToast('骨架小窗已隐藏 · 按 Shift+H 可随时重新显示', 2800);
  });
  handPipBar.appendChild(handPipClose);
  handPip.appendChild(handPipBar);

  const handPipLegend = document.createElement('div');
  handPipLegend.className = 'hand-pip__legend';
  handPipLegend.textContent = '🖐️星河 · ✊聚树 · ✌️爱心 · 👌烟花';
  handPip.appendChild(handPipLegend);

  handPip.addEventListener('pointerdown', (e) => e.stopPropagation());
  mount.appendChild(handPip);

  // 3. Minimalist Floating Frosted-Glass Capsule Dock
  const dock = document.createElement('nav');
  dock.className = 'control-dock';
  dock.setAttribute('aria-label', '场景导演控制栏');

  const presetGroup = document.createElement('div');
  presetGroup.className = 'dock-group';

  const presetDefs: Array<{ id: CameraPresetId; label: string }> = [
    { id: 'hero', label: '全景' },
    { id: 'detail', label: '特写' },
    { id: 'halo', label: '俯视' },
  ];

  const presetButtons = new Map<CameraPresetId, HTMLButtonElement>();
  for (const def of presetDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dock-btn';
    btn.textContent = def.label;
    btn.dataset.preset = def.id;
    btn.addEventListener('click', () => {
      btn.blur();
      callbacks.onSelectPreset(def.id);
    });
    presetButtons.set(def.id, btn);
    presetGroup.appendChild(btn);
  }
  dock.appendChild(presetGroup);

  const addDivider = (): void => {
    const div = document.createElement('span');
    div.className = 'dock-divider';
    div.setAttribute('aria-hidden', 'true');
    dock.appendChild(div);
  };

  addDivider();

  const morphBtn = document.createElement('button');
  morphBtn.type = 'button';
  morphBtn.className = 'dock-btn dock-btn--morph';
  morphBtn.innerHTML = `${ICON_SPARKLE}<span class="dock-morph-label">星河</span>`;
  const morphLabel = morphBtn.querySelector('.dock-morph-label') as HTMLSpanElement;
  morphBtn.addEventListener('click', () => {
    morphBtn.blur();
    callbacks.onToggleMorph();
  });
  dock.appendChild(morphBtn);

  const reelBtn = document.createElement('button');
  reelBtn.type = 'button';
  reelBtn.className = 'dock-btn dock-btn--reel';
  reelBtn.innerHTML = `${ICON_PLAY}<span class="dock-reel-label">大片</span>`;
  reelBtn.title = '一键 26 秒星河拼字大片 (P 播放 / V 直出录制)';
  reelBtn.setAttribute('aria-label', '一键 26 秒星河拼字大片');
  reelBtn.addEventListener('click', () => {
    reelBtn.blur();
    callbacks.onToggleDirectorReel();
  });
  dock.appendChild(reelBtn);

  addDivider();

  const hueWrap = document.createElement('div');
  hueWrap.className = 'dock-hue';

  const hueSlider = document.createElement('input');
  hueSlider.type = 'range';
  hueSlider.className = 'dock-hue-slider';
  hueSlider.min = '-3.14';
  hueSlider.max = '3.14';
  hueSlider.step = '0.01';
  hueSlider.value = '0';
  hueSlider.setAttribute('aria-label', '主题色调调节');

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'dock-btn dock-btn--reset';
  resetBtn.innerHTML = ICON_RESET;
  resetBtn.title = '恢复默认色调';
  resetBtn.setAttribute('aria-label', '恢复默认色调');

  let isDraggingSlider = false;

  const syncHueAccent = (rad: number): void => {
    resetBtn.classList.toggle('is-modified', Math.abs(rad) > 0.02);
    dock.style.setProperty('--accent-rgb', computeAccentRgb(rad));
  };

  hueSlider.addEventListener('pointerdown', () => {
    isDraggingSlider = true;
    showAndScheduleHide();
  });

  const handleSliderRelease = (): void => {
    if (isDraggingSlider) {
      isDraggingSlider = false;
      scheduleAutoHide();
    }
  };
  window.addEventListener('pointerup', handleSliderRelease);

  hueSlider.addEventListener('input', () => {
    const val = parseFloat(hueSlider.value);
    syncHueAccent(val);
    callbacks.onHueChange(val);
    showAndScheduleHide();
  });

  hueSlider.addEventListener('dblclick', () => {
    hueSlider.value = '0';
    syncHueAccent(0);
    callbacks.onHueReset();
  });

  resetBtn.addEventListener('click', () => {
    resetBtn.blur();
    hueSlider.value = '0';
    syncHueAccent(0);
    callbacks.onHueReset();
  });

  hueWrap.appendChild(hueSlider);
  hueWrap.appendChild(resetBtn);
  dock.appendChild(hueWrap);

  addDivider();

  const handBtn = document.createElement('button');
  handBtn.type = 'button';
  handBtn.className = 'dock-btn dock-btn--hand';
  handBtn.innerHTML = `${ICON_HAND}<span class="dock-hand-label">手势</span>`;
  handBtn.title = '开启隔空手势交互 (快捷键 H / Shift+H 隐去预览)';
  handBtn.setAttribute('aria-label', '开启隔空手势交互');
  handBtn.setAttribute('aria-pressed', 'false');
  handBtn.addEventListener('click', () => {
    handBtn.blur();
    void callbacks.onToggleHandGesture();
  });
  dock.appendChild(handBtn);

  const audioBtn = document.createElement('button');
  audioBtn.type = 'button';
  audioBtn.className = 'dock-btn dock-btn--icon';
  audioBtn.innerHTML = ICON_AUDIO_OFF;
  audioBtn.title = '开启氛围音效';
  audioBtn.setAttribute('aria-label', '氛围音效开关');
  audioBtn.setAttribute('aria-pressed', 'false');

  const syncAudioVisual = (enabled: boolean): void => {
    audioBtn.innerHTML = enabled ? ICON_AUDIO_ON : ICON_AUDIO_OFF;
    audioBtn.classList.toggle('is-active', enabled);
    audioBtn.title = enabled ? '关闭氛围音效' : '开启氛围音效';
    audioBtn.setAttribute('aria-pressed', String(enabled));
  };

  audioBtn.addEventListener('click', () => {
    audioBtn.blur();
    const nextEnabled = callbacks.onToggleAudio();
    syncAudioVisual(nextEnabled);
  });
  dock.appendChild(audioBtn);

  dock.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  mount.appendChild(dock);

  // Auto-hide after 4s of mouse inactivity; stays hidden throughout director reel playback
  let hideTimer: number | null = null;
  let isDirectorPlaying = false;

  const clearHideTimer = (): void => {
    if (hideTimer !== null) {
      window.clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const scheduleAutoHide = (): void => {
    clearHideTimer();
    if (isDraggingSlider || isDirectorPlaying) return;
    hideTimer = window.setTimeout(() => {
      if (!isDraggingSlider && !isDirectorPlaying) {
        dock.classList.add('is-hidden');
      }
    }, AUTO_HIDE_DELAY_MS);
  };

  const showAndScheduleHide = (): void => {
    if (isDirectorPlaying) return;
    dock.classList.remove('is-hidden');
    scheduleAutoHide();
  };

  const onUserActivity = (): void => {
    if (isDirectorPlaying) return;
    showAndScheduleHide();
  };

  window.addEventListener('pointermove', onUserActivity, { passive: true });
  window.addEventListener('pointerdown', onUserActivity, { passive: true });
  window.addEventListener('touchstart', onUserActivity, { passive: true });
  window.addEventListener('keydown', onUserActivity, { passive: true });

  presetButtons.get('hero')?.classList.add('is-active');
  scheduleAutoHide();

  return {
    setActivePreset(preset: CameraPresetId | null) {
      presetButtons.forEach((btn, id) => {
        btn.classList.toggle('is-active', id === preset);
      });
    },
    setGalaxyMode(isGalaxy: boolean) {
      morphBtn.classList.toggle('is-active', isGalaxy);
      morphLabel.textContent = isGalaxy ? '聚树' : '星河';
    },
    setDirectorPlaying(playing: boolean) {
      isDirectorPlaying = playing;
      reelBtn.classList.toggle('is-active', playing);
      document.body.classList.toggle('is-director-reel', playing);
      if (playing) {
        clearHideTimer();
        dock.classList.add('is-hidden');
      } else {
        scheduleAutoHide();
      }
    },
    setPosterVisible(visible: boolean) {
      posterOverlay.classList.toggle('is-visible', visible);
    },
    setLetterboxEnabled(enabled: boolean) {
      letterboxTop.classList.toggle('is-active', enabled);
      letterboxBottom.classList.toggle('is-active', enabled);
    },
    setDropVeilVisible(visible: boolean) {
      dropVeil.classList.toggle('is-visible', visible);
    },
    setRecordingIndicator(recording: boolean) {
      recBadge.classList.toggle('is-visible', recording);
    },
    setHueValue(radians: number) {
      hueSlider.value = radians.toFixed(2);
      syncHueAccent(radians);
    },
    setAudioEnabled(enabled: boolean) {
      syncAudioVisual(enabled);
    },
    setHandGestureEnabled(enabled: boolean) {
      handEnabled = enabled;
      if (enabled) {
        handPreviewHiddenByUser = false;
      }
      handBtn.classList.toggle('is-active', enabled);
      handBtn.classList.remove('is-loading');
      handBtn.setAttribute('aria-pressed', String(enabled));
      handBtn.title = enabled
        ? '关闭隔空手势交互 (H 关闭 / Shift+H 隐藏骨架小窗)'
        : '开启隔空手势交互 (快捷键 H / Shift+H 隐去预览)';
      handPip.classList.toggle('is-visible', enabled && !handPreviewHiddenByUser);
      if (!enabled) {
        handCursorEl.classList.remove('is-visible', 'is-highlight');
      }
    },
    setHandGestureLoading(loading: boolean) {
      handBtn.classList.toggle('is-loading', loading);
    },
    setHandCursor(visible: boolean, screenX: number, screenY: number, isHighlight: boolean) {
      if (!visible) {
        handCursorEl.classList.remove('is-visible', 'is-highlight');
        return;
      }
      handCursorEl.style.setProperty('--hx', screenX.toFixed(4));
      handCursorEl.style.setProperty('--hy', screenY.toFixed(4));
      handCursorEl.classList.add('is-visible');
      handCursorEl.classList.toggle('is-highlight', isHighlight);
    },
    toggleHandPreviewVisible() {
      if (!handEnabled) return;
      handPreviewHiddenByUser = !handPreviewHiddenByUser;
      handPip.classList.toggle('is-visible', !handPreviewHiddenByUser);
    },
    getHandPreviewElements() {
      return { canvas: handPipCanvas, label: handPipStatus };
    },
    showToast(message: string, durationMs?: number) {
      showToast(message, durationMs);
    },
    replayOpeningTitle() {
      playOpeningTitle();
    },
    clearOpeningTitle() {
      clearOpeningTitle();
    },
    dispose() {
      clearHideTimer();
      clearOpeningTitle();
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      for (const id of timers) {
        window.clearTimeout(id);
      }
      window.removeEventListener('pointerup', handleSliderRelease);
      window.removeEventListener('pointermove', onUserActivity);
      window.removeEventListener('pointerdown', onUserActivity);
      window.removeEventListener('touchstart', onUserActivity);
      window.removeEventListener('keydown', onUserActivity);
      document.body.classList.remove('is-director-reel');
      letterboxTop.remove();
      letterboxBottom.remove();
      dropVeil.remove();
      recBadge.remove();
      toastEl.remove();
      handCursorEl.remove();
      handPip.remove();
      posterOverlay.remove();
      curtain.remove();
      dock.remove();
    },
  };
}
