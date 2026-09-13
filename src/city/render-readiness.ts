export interface RenderObservation {
  /** Actual main-pass draws in this frame; buildings are excluded from objectDraws. */
  buildingDraws: number;
  objectDraws: number;
  /** Monotonic milliseconds since this scene's rendering attempt began. */
  elapsedMs: number;
  contextLost: boolean;
  shaderErrors: string[];
}

export interface RenderReadinessState {
  ready: boolean;
  status: 'loading' | 'ready' | 'lost' | 'failed';
  message: string;
}

export function createRenderReadiness(): { observe(frame: RenderObservation): RenderReadinessState } {
  let verified = false, wasLost = false, attemptStart = 0, elapsed = 0;
  let failure: string | null = null;
  const state = (status: RenderReadinessState['status'], message: string): RenderReadinessState => ({
    ready: status === 'ready', status, message,
  });
  const drew = (count: number) => Number.isInteger(count) && count > 0;
  return { observe(frame) {
    if (Number.isFinite(frame.elapsedMs)) elapsed = Math.max(elapsed, frame.elapsedMs, 0);
    // A lost context cannot render, even when stale counters/errors were retained.
    if (frame.contextLost) {
      verified = false; wasLost = true;
      return state('lost', '图形上下文已丢失，正在等待显卡恢复。');
    }
    if (wasLost) {
      wasLost = false; verified = false; failure = null; attemptStart = elapsed;
    }
    if (frame.shaderErrors.length) {
      verified = false;
      const detail = frame.shaderErrors.map(error => error.trim()).find(Boolean);
      failure = detail ? `城市着色器编译失败：${detail}` : '城市着色器编译失败，请重新载入。';
    }
    if (failure) return state('failed', failure);
    // Both categories must draw together; separate partial frames never accumulate.
    if (drew(frame.buildingDraws) && drew(frame.objectDraws)) verified = true;
    if (verified) return state('ready', '');
    if (elapsed - attemptStart > 30000) {
      failure = '超过 30 秒仍未完成建筑与城市物体绘制，请重新载入。';
      return state('failed', failure);
    }
    return state('loading', '正在等待建筑与城市物体完成绘制…');
  } };
}
