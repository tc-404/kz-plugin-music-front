/** 日志分级：构建期由 package.json 的 debugLog 键决定（Vite define 注入 __DEBUG_LOG__）。
 *  非空 = 调试模式（输出全部日志）；空 = 精简模式（仅启动/关闭与 warn/error）。 */
import type { Ctx } from './types';

declare const __DEBUG_LOG__: string | undefined;

let debug = false;
try {
  debug = typeof __DEBUG_LOG__ === 'string' && __DEBUG_LOG__.trim().length > 0;
} catch { /* 构建未注入时按精简处理 */ }

/** 当前是否调试模式（供内置服务开关透传） */
export function isDebugLog(): boolean {
  return debug;
}

/** 常规日志：仅调试模式输出 */
export function dlog(ctx: Ctx, ...a: unknown[]): void {
  if (debug) ctx.logger.info(...a);
}

/** 关键日志：启动/关闭，任何模式都输出 */
export function klog(ctx: Ctx, ...a: unknown[]): void {
  ctx.logger.info(...a);
}

// --- 无 ctx 场景的调试通道（扫码 Handler / provider 都是 (req,res) 或纯函数，拿不到 ctx）---
let gLogger: Ctx['logger'] | null = null;

/** 在 plugin_init 里登记全局 logger，供无 ctx 的链路输出调试日志 */
export function setGlobalLogger(logger: Ctx['logger']): void {
  gLogger = logger;
}

/** 无 ctx 场景的调试输出：仅调试模式且已登记 logger 时输出到宿主日志 */
export function qdebug(tag: string, ...a: unknown[]): void {
  if (debug && gLogger) gLogger.info(`[扫码调试] ${tag}`, ...a);
}
