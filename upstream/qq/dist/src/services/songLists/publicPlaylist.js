"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readPublicSongListDetail = exports.PUBLIC_SONG_LIST_CONCURRENCY = exports.PUBLIC_SONG_LIST_MAX_PAGES = exports.PUBLIC_SONG_LIST_PAGE_SIZE = void 0;
const clientProfiles_1 = require("../../protocol/clientProfiles");
const musicu_1 = require("../../protocol/musicu");
const fetch_1 = require("../../transport/fetch");
const logger_1 = require("../../util/logger");
const values_1 = require("../../util/values");
const officialPlaylist_1 = require("./officialPlaylist");
const songListPages_1 = require("./songListPages");
// src/services/songLists/publicPlaylist.ts
//
// 匿名读一张公开歌单（musicu 的 `uniform_get_Dissinfo`，网页身份、不带 Cookie）。旧歌单 CGI 在中国大陆
// 出口对部分公开歌单回 `code 0 / subcode 4000`（`check privacy error!`），没有歌单内容；海外出口正常
// （2026-11 对照实测）。这条匿名接口在两边都读得到同一张歌单，所以只在那时拿来补。
const DISSTID_PATTERN = /^[1-9]\d{0,15}$/;
const isZeroOrMissing = (value) => value === undefined || value === null || (0, values_1.numberOf)(value) === 0;
/** 里层码为 0（或没给）、歌单 id 对得上、`dir_show` 为 1（公开）才算读到这张公开歌单。 */
const isReadablePublicPage = (page, disstid) => (0, values_1.isDictionary)(page.dirinfo) &&
    isZeroOrMissing(page.code) &&
    isZeroOrMissing(page.subcode) &&
    String((0, values_1.dictionaryOf)(page.dirinfo).id) === disstid &&
    (0, values_1.numberOf)((0, values_1.dictionaryOf)(page.dirinfo).dir_show) === 1;
/**
 * 一页 150 首。中国大陆出口实测：150 首一页 8–13 秒；300 首 26 秒或超时；1000 首 34 秒或 40 秒超时
 * （2026-11-24，耗时大致跟回包大小成正比），而每次请求只等 25 秒。
 */
exports.PUBLIC_SONG_LIST_PAGE_SIZE = 150;
/** 最多读这么多页（1500 首）；更大的歌单不改写，保留原回应。 */
exports.PUBLIC_SONG_LIST_MAX_PAGES = 10;
/** 第一页之后最多同时读几页：607 首的歌单两轮读完，不用一页接一页等。 */
exports.PUBLIC_SONG_LIST_CONCURRENCY = 3;
const countOf = (value) => value === null || value === undefined || value === '' ? undefined : (0, values_1.numberOf)(value);
const logNotRewritten = (reason, pages, items, total) => logger_1.logger.warn('service.public_fallback_incomplete', {
    service: 'songListDetail',
    reason,
    pages,
    items,
    ...(total !== undefined && Number.isSafeInteger(total) ? { upstreamTotal: total } : {}),
});
/**
 * 每一页都核对过（里层码为 0、歌单 id 对得上、`dir_show` 为 1）、而且**整张读完、歌数正好等于总数**才返回改写成
 * 旧 CGI 形状的结果；歌单 id 不是正整数、哪一页核对不过、超过页数上限、哪一页歌数不是预期的、整页重复、
 * 总数不是非负整数，都返回 `null`，让调用方保留原回应（Folia 自己还有逐页的回退）。上游拒绝或连不上会抛错，同样交给调用方。
 */
const readPublicSongListDetail = async (disstid, options = {}) => {
    if (!DISSTID_PATTERN.test(disstid))
        return null;
    const id = Number(disstid);
    if (!Number.isSafeInteger(id))
        return null;
    const client = (0, musicu_1.createMusicuClient)({
        http: options.http ?? (0, fetch_1.createFetchTransport)(),
        comm: clientProfiles_1.WEB_ANONYMOUS_COMM,
        maxRetries: 0,
    });
    const size = exports.PUBLIC_SONG_LIST_PAGE_SIZE;
    const readPage = async (songBegin) => (0, values_1.dictionaryOf)(await client.execute({
        module: 'music.srfDissInfo.aiDissInfo',
        method: 'uniform_get_Dissinfo',
        param: {
            disstid: id,
            userinfo: 1,
            tag: 1,
            orderlist: 1,
            song_begin: songBegin,
            song_num: size,
            onlysonglist: 0,
            enc_host_uin: '',
        },
        readOnly: true,
        operation: 'playlist.public-detail',
    }));
    const first = await readPage(0);
    if (!isReadablePublicPage(first, disstid))
        return null;
    const songs = [...(0, songListPages_1.songsOf)(first)];
    const total = countOf(first.total_song_num) ?? countOf((0, values_1.dictionaryOf)(first.dirinfo).songnum);
    const finish = () => (0, officialPlaylist_1.toSongListDetailResponse)({ ...first, songlist: songs, hasmore: 0 }, { publicPlaylist: true });
    if (total === undefined) {
        // 不知道总数就没法按偏移量分页：上游也说没有更多才算读完。
        if ((0, songListPages_1.hasMoreOf)(first)) {
            logNotRewritten('unknown-total', 1, songs.length);
            return null;
        }
        return finish();
    }
    if (!Number.isSafeInteger(total) || total < 0) {
        logNotRewritten('invalid-total', 1, songs.length);
        return null;
    }
    // 每一页的歌数都要正好是预期的：中间的页满 150 首，最后一页是剩下的；多了少了都不改写。
    const expectedAt = (offset) => Math.min(size, total - offset);
    if (songs.length !== expectedAt(0)) {
        logNotRewritten('count-mismatch', 1, songs.length, total);
        return null;
    }
    if (songs.length === total)
        return finish();
    const pagesNeeded = Math.ceil(total / size);
    if (pagesNeeded > exports.PUBLIC_SONG_LIST_MAX_PAGES) {
        logNotRewritten('limit', 1, songs.length, total);
        return null;
    }
    const offsets = [];
    for (let page = 1; page < pagesNeeded; page += 1)
        offsets.push(page * size);
    const pages = [];
    for (let start = 0; start < offsets.length; start += exports.PUBLIC_SONG_LIST_CONCURRENCY) {
        const batch = offsets.slice(start, start + exports.PUBLIC_SONG_LIST_CONCURRENCY);
        pages.push(...(await Promise.all(batch.map(readPage))));
    }
    const seen = new Set(songs.map(songListPages_1.songIdOf).filter(Boolean));
    for (const [index, page] of pages.entries()) {
        // 后面的页同样要是这张公开歌单、里层码为 0。
        if (!isReadablePublicPage(page, disstid)) {
            logNotRewritten('unreadable-page', index + 2, songs.length, total);
            return null;
        }
        const pageSongs = (0, songListPages_1.songsOf)(page);
        // 认不出身份的歌一律当成新的，不拿来判断重复。
        const repeated = pageSongs.length > 0 &&
            pageSongs.every((song) => {
                const songId = (0, songListPages_1.songIdOf)(song);
                return songId !== '' && seen.has(songId);
            });
        if (repeated || pageSongs.length !== expectedAt(offsets[index])) {
            logNotRewritten(repeated ? 'repeated-page' : 'count-mismatch', index + 2, songs.length, total);
            return null;
        }
        for (const song of pageSongs) {
            const songId = (0, songListPages_1.songIdOf)(song);
            if (songId)
                seen.add(songId);
        }
        songs.push(...pageSongs);
    }
    if (songs.length !== total) {
        logNotRewritten('count-mismatch', pages.length + 1, songs.length, total);
        return null;
    }
    return finish();
};
exports.readPublicSongListDetail = readPublicSongListDetail;
