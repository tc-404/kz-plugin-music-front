// 登录刷新

const createOption = require('../util/option.js')
module.exports = async (query, request) => {
  // 刷新凭证接口不参与 NMTID 探测：探测分支会丢弃响应里的登录 cookie。
  const opt = createOption(query)
  opt.skipNmtidProbe = true
  let result = await request(
    `/api/login/token/refresh`,
    {},
    opt,
  )
  if (result.body.code === 200) {
    result = {
      status: 200,
      body: {
        ...result.body,
        cookie: result.cookie.join(';'),
      },
      cookie: result.cookie,
    }
  }
  return result
}
