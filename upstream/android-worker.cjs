/* Android 兼容层：在插件进程内以 Worker Thread 运行统一上游服务。
 *
 * 背景：Android 版咔咔珂把 Node 运行时嵌在 App 进程里，process.execPath
 * 是 /system/bin/app_process64（Zygote 启动器），不是可执行的 node。
 * 因此无法用 spawn(process.execPath, [server.cjs]) 启动独立进程——
 * 那会触发 Zygote 的 dalvik-cache 权限错误并 SIGABRT。
 *
 * 本文件作为 Worker 入口，在进程内加载 server.cjs。server.cjs 检测
 * !isMainThread 后自动走 Worker 模式：用 parentPort 收发日志/关闭指令，
 * 不调用 process.exit，不注册信号/IPC/心跳。
 * server.cjs 内部再起的三个平台 Worker 属于嵌套 Worker，Node 原生支持。
 */
'use strict';

const path = require('node:path');

// server.cjs 从 workerData 读取 port/dataPath/debugLog
require(path.join(__dirname, 'server.cjs'));
