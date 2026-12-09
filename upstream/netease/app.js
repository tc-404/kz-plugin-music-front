#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const tmpPath = require('os').tmpdir()

async function start() {
  // 检测是否存在 anonymous_token 文件,没有则生成
  if (!fs.existsSync(path.resolve(tmpPath, 'anonymous_token'))) {
    fs.writeFileSync(path.resolve(tmpPath, 'anonymous_token'), '', 'utf-8')
  }
  // 启动时更新 anonymous_token。
  // 注意：generateConfig 内部有数个发往境外网易接口的裸 axios 请求（xeapi/neapi 密钥注册），
  // 这些请求没有超时，网络抖动时会无限挂起，导致 serveNcmApi 永远不被调用、端口不监听，
  // 进而触发上游看门狗 60s 超时杀进程 → 表现为扫码时 502（upstream worker unavailable）。
  // 这里用 8s 竞速兜底：无论密钥注册是否卡住/失败，都照常启动服务。
  // 密钥缺失只影响少数加密接口，不影响扫码登录与搜索；下次启动会自动重试补齐。
  const generateConfig = require('./generateConfig')
  let configTimer = null
  await Promise.race([
    Promise.resolve()
      .then(() => generateConfig())
      .catch((e) => console.log('[启动] 密钥初始化失败，跳过：', e && e.message)),
    new Promise((resolve) => {
      configTimer = setTimeout(() => {
        console.log('[启动] 密钥初始化超过 8s，跳过以先启动服务')
        resolve()
      }, 8000)
    }),
  ])
  if (configTimer) clearTimeout(configTimer)
  require('./server').serveNcmApi({
    checkVersion: true,
  })
}
start()
