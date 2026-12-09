const createOption = require('../util/option.js')

// 把上游返回的 Set-Cookie 数组清洗成干净的 "key=value; key=value"：
// 每个 Set-Cookie 头只取第一段 cookie 名=值，丢弃 Path/Expires/Max-Age/HttpOnly 等属性。
// 同名 cookie（不同 Path）只保留第一个非空值：网易把有效登录凭证排在最前，
// 后面的同名项常是 Max-Age=0 的过期清除值，取最后一个会覆盖成旧值/空值。
// 与登录成功后验证可用的存储格式完全一致。
const EXPIRED_COOKIE = /^(?:$|0$|Thu, 01 Jan 1970)/i
const normalizeCookies = (cookies) => {
  if (!Array.isArray(cookies)) return ''
  const map = new Map()
  for (const line of cookies) {
    const first = String(line).split(';')[0].trim()
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const k = first.slice(0, eq).trim()
    const v = first.slice(eq + 1).trim()
    // 第一个有效值胜出；跳过显式的过期清除值（Max-Age=0 场景）
    if (!k || EXPIRED_COOKIE.test(v) || map.has(k)) continue
    map.set(k, v)
  }
  return Array.from(map, ([k, v]) => `${k}=${v}`).join('; ')
}

module.exports = async (query, request) => {
  // 实测结论（2026-12-09）：网易二维码登录只有 type=3 + weapi 的组合，
  // 才会在 803「授权登陆成功」时通过 Set-Cookie 下发 MUSIC_U 等登录凭证。
  // - type=1：无论 weapi/eapi，803 都只有 {code,message}，无 cookie（误判"二维码已过期"的根因）
  // - type=3 + eapi：直接 800「二维码不存在或已过期」
  // - type=3 + weapi：803 + 27 个 Set-Cookie，含 MUSIC_U ✅
  const data = {
    key: query.key,
    type: 3,
  }
  try {
    const opt = createOption(query)
    // 必须显式 weapi：crypto 留空会被 request.js 兜底成 eapi（app 端会话），
    // 与 platform=web 生成的二维码不匹配，导致 803 无凭证。
    opt.crypto = 'weapi'
    // 扫码链路不参与 NMTID 探测：探测分支会把响应的 Set-Cookie 只挑 NMTID、
    // 丢弃 MUSIC_U 等登录凭证，导致 803 成功却拿到空 cookie。
    opt.skipNmtidProbe = true
    const result = await request(
      `/api/login/qrcode/client/login`,
      data,
      opt,
    )
    // 清洗成与验证成功一致的干净格式（去掉 Path/Expires/Max-Age 等属性、同名去重）
    const cookie = normalizeCookies(result.cookie)
    // 硬校验：扫码登录的有效凭证以 MUSIC_U 为准。没有它一律返回空 cookie，
    // 让插件 qrCheck 的 803+空cookie 防御判为 expired，绝不写入空壳账号
    // （风控账号扫码时网易可能返回 803 但不下发 MUSIC_U，这里一并挡住）。
    const valid = /MUSIC_U=/.test(cookie)
    return {
      status: 200,
      body: {
        ...result.body,
        cookie: valid ? cookie : '',
      },
      cookie: valid ? [cookie] : [],
    }
  } catch (error) {
    return {
      status: 200,
      body: {},
      cookie: [],
    }
  }
}
