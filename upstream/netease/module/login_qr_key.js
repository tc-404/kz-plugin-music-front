const createOption = require('../util/option.js')
module.exports = async (query, request) => {
  const data = {
    type: 3,
  }
  // 扫码链路不参与 NMTID 探测：探测分支会吞掉响应里的登录 cookie。
  const opt = createOption(query)
  opt.skipNmtidProbe = true
  const result = await request(
    `/api/login/qrcode/unikey`,
    data,
    opt,
  )
  return {
    status: 200,
    body: {
      data: result.body,
      code: 200,
    },
    cookie: result.cookie,
  }
}
