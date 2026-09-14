export interface ShaderCompilationStatus {
  getCompilationError():string;
  allFallbacksProcessed():boolean;
  isReady():boolean;
}

/** Babylon retains an earlier driver error while an async fallback compiles. */
export function getTerminalShaderError(effect:ShaderCompilationStatus):string|null {
  const error=effect.getCompilationError();
  if(!error||!effect.allFallbacksProcessed()||effect.isReady())return null;
  return error;
}
