"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const logger_1 = require("../../util/logger");
const observability_1 = require("../../util/observability");
const safeError_1 = require("../../util/safeError");
const values_1 = require("../../util/values");
const y_common_1 = __importDefault(require("../y_common"));
const officialPlaylist_1 = require("./officialPlaylist");
const publicPlaylist_1 = require("./publicPlaylist");
const upstream = '/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg';
const credentialUpstream = 'music.srfDissInfo.aiDissInfo/uniform_get_Dissinfo';
/** 匿名 CGI 对 QQ 音乐的算法歌单（百万收藏、歌手漫游……）只回这个码，带凭据才读得到。 */
const ANONYMOUS_UNREADABLE_CODE = 10;
/**
 * 中国大陆出口的旧 CGI 对部分公开歌单回 `code 0`、`subcode 4000`（`check privacy error!`），没有歌单
 * 内容；海外出口正常（2026-11 对照实测）。同一张歌单用匿名 musicu 读得到。
 */
const PRIVACY_REJECTED_SUBCODE = 4000;
/** 回应里有一张带标题的歌单，就不算被拒：判据与 Folia 读这条路由时一样，看 `cdlist[0].dissname`。 */
const hasReadablePlaylist = (response) => {
    const first = Array.isArray(response.cdlist) ? (0, values_1.dictionaryOf)(response.cdlist[0]) : {};
    return typeof first.dissname === 'string' && first.dissname.trim() !== '';
};
const isPrivacyRejected = (response) => (0, values_1.isDictionary)(response) &&
    (0, values_1.numberOf)(response.code) === 0 &&
    (0, values_1.numberOf)(response.subcode) === PRIVACY_REJECTED_SUBCODE &&
    !hasReadablePlaylist(response);
const publicUpstream = 'music.srfDissInfo.aiDissInfo/uniform_get_Dissinfo#anonymous';
/** 匿名改读：读到就返回改写后的回应，其余情况（读不到、上游拒绝、连不上）都返回 `null`，绝不抛错。 */
const readPublicPlaylist = async (disstid, read) => {
    try {
        const adapted = await read(disstid);
        if (adapted) {
            (0, observability_1.logServiceSuccess)('songListDetail', publicUpstream, adapted, {
                disstid,
                source: 'public-fallback',
            });
        }
        return adapted;
    }
    catch (error) {
        const upstreamCode = (0, values_1.numberOf)((0, values_1.dictionaryOf)(error).upstreamCode);
        logger_1.logger.warn('service.public_fallback_failed', {
            service: 'songListDetail',
            disstid,
            name: error instanceof Error ? error.name : 'Error',
            ...(upstreamCode === undefined ? {} : { upstreamCode }),
        });
        return null;
    }
};
/**
 * 重读成功就返回改写后的回应，其余任何情况（没有会话、上游拒绝、读出来是空的）都返回 `null`，
 * 让调用方保留匿名 CGI 的原始回应。这里绝不抛错，也绝不变成 401：这是一条读歌单的路由，
 * 客户端收到 401 会清掉整个登录态。
 */
/**
 * 读完整了：上游说没有更多，而且歌数正好等于总数。4000 改用凭据读时要求这样，不完整就保留原来的 4000，
 * 让调用方自己逐页读（Folia 就是）；`code 10` 的算法歌单照旧，不要求。
 */
const isCompleteRead = (adapted) => {
    const detail = adapted.cdlist[0];
    const songs = Array.isArray(detail.songlist) ? detail.songlist.length : -1;
    return detail.hasmore === 0 && (0, values_1.numberOf)(detail.total_song_num) === songs;
};
const readAlgorithmicPlaylist = async (disstid, readWithCredential, adaptOptions = {}, requireComplete = false) => {
    try {
        const adapted = (0, officialPlaylist_1.toSongListDetailResponse)(await readWithCredential(disstid), adaptOptions);
        if (adapted && requireComplete && !isCompleteRead(adapted)) {
            logger_1.logger.warn('service.credential_fallback_incomplete', { service: 'songListDetail', disstid });
            return null;
        }
        if (adapted) {
            (0, observability_1.logServiceSuccess)('songListDetail', credentialUpstream, adapted, {
                disstid,
                source: 'credential-fallback',
            });
        }
        return adapted;
    }
    catch (error) {
        const upstreamCode = (0, values_1.numberOf)((0, values_1.dictionaryOf)(error).upstreamCode);
        logger_1.logger.warn('service.credential_fallback_failed', {
            service: 'songListDetail',
            disstid,
            name: error instanceof Error ? error.name : 'Error',
            ...(upstreamCode === undefined ? {} : { upstreamCode }),
        });
        return null;
    }
};
exports.default = ({ method = 'get', params = {}, option = {}, readWithCredential, readPublicPlaylist: readPublic = publicPlaylist_1.readPublicSongListDetail, }) => {
    const data = Object.assign(params, {
        format: 'json',
        outCharset: 'utf-8',
        type: 1,
        json: 1,
        utf8: 1,
        onlysong: 0,
        new_format: 1,
    });
    const options = Object.assign(option, {
        params: data,
    });
    (0, observability_1.logServiceRequest)('songListDetail', upstream, data);
    return (0, y_common_1.default)({
        url: upstream,
        method,
        options,
    })
        .then(async (res) => {
        const response = res.data;
        (0, observability_1.logServiceSuccess)('songListDetail', upstream, response, {
            disstid: data.disstid,
        });
        const disstid = (0, values_1.identifierOf)(data.disstid);
        const unreadable = (0, values_1.isDictionary)(response) && (0, values_1.numberOf)(response.code) === ANONYMOUS_UNREADABLE_CODE;
        let fallback = null;
        if (unreadable && disstid && readWithCredential)
            fallback = await readAlgorithmicPlaylist(disstid, readWithCredential);
        else if (disstid && isPrivacyRejected(response)) {
            // 先匿名读（没登录的用户打开推荐歌单也会碰到）；读不到、请求又带着会话时再用凭据读。
            fallback = await readPublicPlaylist(disstid, readPublic);
            if (!fallback && readWithCredential)
                fallback = await readAlgorithmicPlaylist(disstid, readWithCredential, { publicPlaylist: true }, true);
        }
        return {
            status: 200,
            body: {
                response: fallback ?? response,
            },
        };
    })
        .catch((error) => {
        (0, observability_1.logServiceFailure)('songListDetail', upstream, error, data);
        return {
            status: 500,
            body: {
                error: (0, safeError_1.toLegacyErrorBody)(error),
            },
        };
    });
};
