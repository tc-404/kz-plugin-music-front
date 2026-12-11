/** 网易云 provider —— 对接 NeteaseCloudMusicApiEnhanced/api-enhanced (默认 3000) */

import type { Credential, StdSong } from '../types';
import { buildUrl, credToHeaders, credToQuery, fetchJson, findPlayableUrl, firstText, isUpstreamError, pick, toSeconds, upstreamErrorMsg } from '../util';
import { qdebug } from '../log';
import type { SearchOut, UrlOut } from './qq';

/** 搜索：GET /search?keywords=&type=1&limit=&offset= → result.songs[] */
export async function search(
  base: string, keyword: string, page: number, limit: number, cred: Credential | undefined,
): Promise<SearchOut> {
  const offset = Math.max(0, (page - 1) * limit);
  const url = buildUrl(base, '/search', {
    keywords: keyword,
    type: 1,
    limit,
    offset,
    ...credToQuery('netease', cred),
  });
  const data = await fetchJson(url, { headers: credToHeaders('netease', cred), timeoutMs: 15000 });
  if (isUpstreamError(data)) throw new Error(upstreamErrorMsg(data));

  const songsRaw = pick(data, ['result.songs', 'songs', 'data.songs'], []);
  const list = Array.isArray(songsRaw) ? songsRaw : [];
  const songs: StdSong[] = list.map((it: any, idx: number) => {
    const id = String(pick(it, ['id', 'songId'], ''));
    const title = String(pick(it, ['name', 'title'], '未知歌曲'));
    const artist = firstText(pick(it, ['artists', 'artist', 'singer'], []), ['name'])
      || String(pick(it, ['artistName'], ''));
    const albumObj = pick(it, ['album', 'albumInfo'], {});
    const album = typeof albumObj === 'string' ? albumObj : String(pick(albumObj, ['name', 'title'], ''));
    const cover = String(pick(it, ['cover', 'picUrl', 'image'], pick(albumObj, ['picUrl', 'cover', 'image'], '')));
    const duration = toSeconds(pick(it, ['duration', 'dt', 'length'], 0));
    return { seq: idx + 1, id, title, artist, album, cover, duration };
  }).filter((s: StdSong) => !!s.id);

  // 搜索接口只给 album.picId（数字），没有现成封面 URL；用 /song/detail 批量补齐。
  // 该接口支持 ids=id1,id2,... 一次取回全部，失败则静默保留空封面，不影响搜索。
  if (songs.length && songs.some((s) => !s.cover)) {
    try {
      const detail = await fetchJson(buildUrl(base, '/song/detail', {
        ids: songs.map((s) => s.id).join(','),
        ...credToQuery('netease', cred),
      }), { headers: credToHeaders('netease', cred), timeoutMs: 12000 });
      if (!isUpstreamError(detail)) {
        const details = pick(detail, ['songs', 'data.songs'], []);
        const coverById = new Map<string, string>();
        if (Array.isArray(details)) {
          for (const d of details) {
            const picUrl = String(pick(d, [
              'al.picUrl', 'album.picUrl', 'picUrl', 'album.pic', 'al.pic',
            ], ''));
            if (picUrl) coverById.set(String(pick(d, ['id', 'songId'], '')), picUrl);
          }
        }
        for (const s of songs) if (!s.cover && coverById.has(s.id)) s.cover = coverById.get(s.id)!;
      }
    } catch { /* 补齐失败不影响搜索结果 */ }
  }

  const totalRaw = pick(data, ['result.songCount', 'songCount', 'total', 'result.total'], songs.length);
  return { total: Number(totalRaw) || songs.length, songs };
}

/** 取直链：GET /song/url?id= → data[0].url */
export async function getUrl(
  base: string, song: StdSong, quality: string, cred: Credential | undefined, strict = false,
): Promise<UrlOut> {
  // quality 兼容纯数字（320）与带 k 后缀（320k），两者都转成 br 参数
  const brParam = quality && /^\d+k?$/i.test(quality) ? Number(String(quality).replace(/k$/i, '')) * 1000 : undefined;
  const url = buildUrl(base, '/song/url', {
    id: song.id,
    br: brParam,
    ...credToQuery('netease', cred),
  });
  const data = await fetchJson(url, { headers: credToHeaders('netease', cred), timeoutMs: 15000 });
  if (isUpstreamError(data)) throw new Error(upstreamErrorMsg(data));

  const direct = findPlayableUrl(data, song.id);
  if (!direct) throw new Error('该歌曲暂无可用播放直链（可能需登录会员或歌曲已下架）');
  const arr = pick(data, ['data', 'songs'], data);
  const entry = Array.isArray(arr) ? arr[0] : pick(arr, [song.id], undefined);
  const br = Number(pick(entry, ['br', 'bitrate'], 0));
  const realQuality = br ? `${Math.round(br / 1000)}k` : (quality || '');
  // strict=true：上游降级（请求 320 却给 128）时判为不可达，避免音质列表误报。
  if (strict && brParam && br && br < brParam) {
    throw new Error(`该档位不可达：请求 ${brParam / 1000}k，实际 ${Math.round(br / 1000)}k`);
  }
  // strict 探测时回传请求的原始档位字符串，保证可直接作为 /pick 的 quality 参数回传；
  // 非 strict 保持原行为，回传上游实际音质给用户展示。
  return { url: direct, quality: strict && quality ? quality : realQuality };
}

/** 扫码登录：/login/qr/key → /login/qr/create?key=&qrimg=true → /login/qr/check?key= */
export async function qrKey(base: string): Promise<string> {
  // 与上游 qrlogin.html 对齐：key 也带时间戳，避免代理/服务端缓存导致复用旧 key
  const data = await fetchJson(buildUrl(base, '/login/qr/key', { timestamp: String(Date.now()) }), { timeoutMs: 12000 });
  if (isUpstreamError(data)) throw new Error(upstreamErrorMsg(data));
  const key = String(pick(data, ['unikey', 'key', 'qrKey'], pick(data?.data, ['unikey', 'key'], '')));
  if (!key) throw new Error('获取二维码标识失败');
  return key;
}

export async function qrCreate(base: string, key: string): Promise<string> {
  // platform=web 才会让上游在二维码 URL 里追加 chainId（会话绑定标识），ua=pc 与官方示例一致
  const data = await fetchJson(buildUrl(base, '/login/qr/create', { key, platform: 'web', qrimg: 'true', timestamp: String(Date.now()), ua: 'pc' }), { timeoutMs: 12000 });
  if (isUpstreamError(data)) throw new Error(upstreamErrorMsg(data));
  return String(pick(data, ['qrimg', 'qrcode'], pick(data?.data, ['qrimg', 'qrcode'], '')));
}

export async function qrCheck(base: string, key: string): Promise<{ status: string; credential?: Credential }> {
  // 网易云官方要求轮询务必带时间戳防止缓存；否则手机确认后拿到的还是旧的 801「等待扫码」，
  // 表现为「手机上已确认登录，WebUI 仍停在二维码/等待状态」。
  const data = await fetchJson(buildUrl(base, '/login/qr/check', { key, timestamp: String(Date.now()), ua: 'pc' }), { timeoutMs: 12000 });
  qdebug('netease qr/check 原始返回', JSON.stringify({
    code: data?.code, status: data?.status, dataCode: data?.data?.code,
    message: data?.message, dataMessage: data?.data?.message,
    cookie: data?.cookie ? String(data.cookie).slice(0, 120) : '',
    dataCookie: data?.data?.cookie ? String(data.data.cookie).slice(0, 120) : '',
    setCookie: (data as any)?.__setCookie ? String((data as any).__setCookie).slice(0, 160) : '',
    bodyKeys: data && typeof data === 'object' ? Object.keys(data).join(',') : String(data),
  }));
  if (isUpstreamError(data)) throw new Error(upstreamErrorMsg(data));
  const code = Number(pick(data, ['code', 'status'], 0));
  // 部分 api-enhanced 版本把登录 cookie 放在 Set-Cookie 响应头而非 body，
  // fetchJson 已把原始头挂到 __setCookie，这里作为兜底读取。
  const cookie = String(
    pick(data, ['cookie'], pick(data?.data, ['cookie'], '')) || (data as any)?.__setCookie || '',
  );

  // 成功码 803 但没拿到任何 cookie 时，绝不能判成功：否则会写入一个
  // 没有凭证的空壳账号，表现为"登录成功"却探测不到资料、后置判定无可用音源。
  // 让其走 expired，WebUI 提示重新扫码，避免产生坏账号。
  if (code === 803 || /MUSIC_U=/.test(cookie)) {
    qdebug('netease qr/check 命中成功码', `code=${code}`, `cookie空=${!cookie}`, cookie ? `MUSIC_U=${/MUSIC_U=/.test(cookie)}` : '');
    if (!cookie) return { status: 'expired' };
    return { status: 'ok', credential: { cookie, updatedAt: Date.now() } };
  }
  if (code === 802) return { status: 'scanned' };
  if (code === 801) return { status: 'waiting' };
  qdebug('netease qr/check 落到 expired', `code=${code}`, `cookie空=${!cookie}`);
  return { status: 'expired' };
}

/** 网易云增强版无内置定时刷新；有 cookie 时尝试 /login/refresh，失败则原样返回 */
export async function refresh(base: string, cred: Credential): Promise<Credential> {
  try {
    const data = await fetchJson(buildUrl(base, '/login/refresh', { ...credToQuery('netease', cred) }), {
      method: 'GET',
      headers: credToHeaders('netease', cred),
      timeoutMs: 12000,
    });
    if (!isUpstreamError(data)) {
      const cookie = String(pick(data, ['cookie'], pick(data?.data, ['cookie'], cred.cookie ?? '')));
      return { ...cred, cookie: cookie || cred.cookie, updatedAt: Date.now() };
    }
  } catch { /* 忽略，沿用原凭证 */ }
  return { ...cred, updatedAt: Date.now() };
}
