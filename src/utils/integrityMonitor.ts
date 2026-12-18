export type IntegrityEventType =
  | 'page_hidden'
  | 'page_visible'
  | 'window_blur'
  | 'window_focus'
  | 'fullscreen_entered'
  | 'fullscreen_exited'
  | 'camera_unavailable'
  | 'camera_restored'
  | 'mic_unavailable'
  | 'mic_restored'
  | 'session_interrupted'
  | 'session_paused'
  | 'session_resumed';

export interface IntegrityEventRecord {
  id: string;
  eventType: IntegrityEventType;
  severity: 'info' | 'notice';
  label: string;
  occurredAtMs: number;
  durationMs: number;
  turnId?: string | null;
  details?: Record<string, string | number | boolean>;
}

export interface IntegritySummary {
  totalEvents: number;
  pageHiddenCount: number;
  totalHiddenMs: number;
  windowBlurCount: number;
  fullscreenExitCount: number;
  cameraUnavailableCount: number;
  micUnavailableCount: number;
  sessionInterruptionsCount: number;
  events: IntegrityEventRecord[];
  reviewerNote: string;
}

const EVENT_LABELS: Record<IntegrityEventType, { label: string; severity: 'info' | 'notice' }> = {
  page_hidden: { label: 'Interview page hidden (tab/window switched or minimized)', severity: 'notice' },
  page_visible: { label: 'Interview page returned to visible foreground', severity: 'info' },
  window_blur: { label: 'Browser window focus lost', severity: 'notice' },
  window_focus: { label: 'Browser window focus restored', severity: 'info' },
  fullscreen_entered: { label: 'Fullscreen interview mode entered', severity: 'info' },
  fullscreen_exited: { label: 'Fullscreen mode exited', severity: 'notice' },
  camera_unavailable: { label: 'Camera stream unavailable or muted', severity: 'notice' },
  camera_restored: { label: 'Camera stream restored', severity: 'info' },
  mic_unavailable: { label: 'Microphone stream unavailable or muted', severity: 'notice' },
  mic_restored: { label: 'Microphone stream restored', severity: 'info' },
  session_interrupted: { label: 'Interview session interrupted', severity: 'notice' },
  session_paused: { label: 'Interview session paused by candidate', severity: 'info' },
  session_resumed: { label: 'Interview session resumed by candidate', severity: 'info' },
};

export class IntegrityTracker {
  private events: IntegrityEventRecord[] = [];
  private hiddenSinceMs: number | null = null;
  private blurSinceMs: number | null = null;
  private camDownSinceMs: number | null = null;
  private micDownSinceMs: number | null = null;
  private totalHiddenMs = 0;

  reset() {
    this.events = [];
    this.hiddenSinceMs = null;
    this.blurSinceMs = null;
    this.camDownSinceMs = null;
    this.micDownSinceMs = null;
    this.totalHiddenMs = 0;
  }

  recordEvent(
    eventType: IntegrityEventType,
    occurredAtMs: number,
    turnId?: string | null,
    details?: Record<string, string | number | boolean>
  ): IntegrityEventRecord {
    let durationMs = 0;

    if (eventType === 'page_hidden') {
      if (this.hiddenSinceMs === null) this.hiddenSinceMs = occurredAtMs;
    } else if (eventType === 'page_visible') {
      if (this.hiddenSinceMs !== null) {
        durationMs = Math.max(0, occurredAtMs - this.hiddenSinceMs);
        this.totalHiddenMs += durationMs;
        this.hiddenSinceMs = null;
      }
    } else if (eventType === 'window_blur') {
      if (this.blurSinceMs === null) this.blurSinceMs = occurredAtMs;
    } else if (eventType === 'window_focus') {
      if (this.blurSinceMs !== null) {
        durationMs = Math.max(0, occurredAtMs - this.blurSinceMs);
        this.blurSinceMs = null;
      }
    } else if (eventType === 'camera_unavailable') {
      if (this.camDownSinceMs === null) this.camDownSinceMs = occurredAtMs;
    } else if (eventType === 'camera_restored') {
      if (this.camDownSinceMs !== null) {
        durationMs = Math.max(0, occurredAtMs - this.camDownSinceMs);
        this.camDownSinceMs = null;
      }
    } else if (eventType === 'mic_unavailable') {
      if (this.micDownSinceMs === null) this.micDownSinceMs = occurredAtMs;
    } else if (eventType === 'mic_restored') {
      if (this.micDownSinceMs !== null) {
        durationMs = Math.max(0, occurredAtMs - this.micDownSinceMs);
        this.micDownSinceMs = null;
      }
    }

    const meta = EVENT_LABELS[eventType];
    const rec: IntegrityEventRecord = {
      id: `int_${occurredAtMs}_${this.events.length + 1}`,
      eventType,
      severity: meta.severity,
      label: meta.label,
      occurredAtMs,
      durationMs,
      turnId: turnId ?? null,
      details,
    };
    this.events.push(rec);
    return rec;
  }

  getSummary(currentNowMs?: number): IntegritySummary {
    let activeHidden = 0;
    if (this.hiddenSinceMs !== null && typeof currentNowMs === 'number') {
      activeHidden = Math.max(0, currentNowMs - this.hiddenSinceMs);
    }

    const pageHiddenCount = this.events.filter((e) => e.eventType === 'page_hidden').length;
    const windowBlurCount = this.events.filter((e) => e.eventType === 'window_blur').length;
    const fullscreenExitCount = this.events.filter((e) => e.eventType === 'fullscreen_exited').length;
    const cameraUnavailableCount = this.events.filter((e) => e.eventType === 'camera_unavailable').length;
    const micUnavailableCount = this.events.filter((e) => e.eventType === 'mic_unavailable').length;
    const sessionInterruptionsCount = this.events.filter((e) => e.eventType === 'session_interrupted').length;

    const totalHiddenMs = this.totalHiddenMs + activeHidden;
    const noticeCount = pageHiddenCount + windowBlurCount + fullscreenExitCount + cameraUnavailableCount + micUnavailableCount;

    return {
      totalEvents: this.events.length,
      pageHiddenCount,
      totalHiddenMs,
      windowBlurCount,
      fullscreenExitCount,
      cameraUnavailableCount,
      micUnavailableCount,
      sessionInterruptionsCount,
      events: [...this.events],
      reviewerNote:
        noticeCount === 0
          ? 'No visibility shifts, focus losses, or hardware interruptions recorded during active rounds.'
          : 'Timestamped environment & visibility events are logged for evaluator context only and never trigger automatic rejection.',
    };
  }
}

export function attachBrowserIntegrityListeners(params: {
  tracker: IntegrityTracker;
  getElapsedMs: () => number;
  getTurnId: () => string | null;
  getStream: () => MediaStream | null;
  onEvent?: (event: IntegrityEventRecord) => void;
}): () => void {
  const { tracker, getElapsedMs, getTurnId, getStream, onEvent } = params;

  const emit = (type: IntegrityEventType, details?: Record<string, string | number | boolean>) => {
    const rec = tracker.recordEvent(type, getElapsedMs(), getTurnId(), details);
    onEvent?.(rec);
  };

  let hadFullscreen = Boolean(document.fullscreenElement);

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      emit('page_hidden', { visibilityState: document.visibilityState });
    } else if (document.visibilityState === 'visible') {
      emit('page_visible', { visibilityState: document.visibilityState });
    }
  };

  const onBlur = () => emit('window_blur');
  const onFocus = () => emit('window_focus');

  const onFullscreenChange = () => {
    const isFs = Boolean(document.fullscreenElement);
    if (isFs && !hadFullscreen) {
      hadFullscreen = true;
      emit('fullscreen_entered');
    } else if (!isFs && hadFullscreen) {
      hadFullscreen = false;
      emit('fullscreen_exited');
    }
  };

  const trackedListeners: Array<() => void> = [];
  const bindStreamTracks = () => {
    while (trackedListeners.length > 0) {
      trackedListeners.pop()?.();
    }
    const stream = getStream();
    if (!stream) return;

    for (const track of stream.getVideoTracks()) {
      const onMute = () => emit('camera_unavailable', { reason: 'track_muted' });
      const onUnmute = () => emit('camera_restored');
      const onEnded = () => emit('camera_unavailable', { reason: 'track_ended' });
      track.addEventListener('mute', onMute);
      track.addEventListener('unmute', onUnmute);
      track.addEventListener('ended', onEnded);
      trackedListeners.push(() => {
        track.removeEventListener('mute', onMute);
        track.removeEventListener('unmute', onUnmute);
        track.removeEventListener('ended', onEnded);
      });
    }

    for (const track of stream.getAudioTracks()) {
      const onMute = () => emit('mic_unavailable', { reason: 'track_muted' });
      const onUnmute = () => emit('mic_restored');
      const onEnded = () => emit('mic_unavailable', { reason: 'track_ended' });
      track.addEventListener('mute', onMute);
      track.addEventListener('unmute', onUnmute);
      track.addEventListener('ended', onEnded);
      trackedListeners.push(() => {
        track.removeEventListener('mute', onMute);
        track.removeEventListener('unmute', onUnmute);
        track.removeEventListener('ended', onEnded);
      });
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  bindStreamTracks();

  const deviceChangeHandler = () => bindStreamTracks();
  navigator.mediaDevices?.addEventListener?.('devicechange', deviceChangeHandler);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    navigator.mediaDevices?.removeEventListener?.('devicechange', deviceChangeHandler);
    while (trackedListeners.length > 0) {
      trackedListeners.pop()?.();
    }
  };
}
