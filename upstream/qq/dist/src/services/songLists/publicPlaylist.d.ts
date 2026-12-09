import type { HttpTransport } from '../../protocol/http';
import { type SongListDetailResponse } from './officialPlaylist';
export interface PublicSongListReadOptions {
    /** 测试注入；默认用全局 fetch，与其他匿名 musicu 读取同一种出站方式。 */
    http?: HttpTransport;
}
/**
 * 一页 150 首。中国大陆出口实测：150 首一页 8–13 秒；300 首 26 秒或超时；1000 首 34 秒或 40 秒超时
 * （2026-11-24，耗时大致跟回包大小成正比），而每次请求只等 25 秒。
 */
export declare const PUBLIC_SONG_LIST_PAGE_SIZE = 150;
/** 最多读这么多页（1500 首）；更大的歌单不改写，保留原回应。 */
export declare const PUBLIC_SONG_LIST_MAX_PAGES = 10;
/** 第一页之后最多同时读几页：607 首的歌单两轮读完，不用一页接一页等。 */
export declare const PUBLIC_SONG_LIST_CONCURRENCY = 3;
/**
 * 每一页都核对过（里层码为 0、歌单 id 对得上、`dir_show` 为 1）、而且**整张读完、歌数正好等于总数**才返回改写成
 * 旧 CGI 形状的结果；歌单 id 不是正整数、哪一页核对不过、超过页数上限、哪一页歌数不是预期的、整页重复、
 * 总数不是非负整数，都返回 `null`，让调用方保留原回应（Folia 自己还有逐页的回退）。上游拒绝或连不上会抛错，同样交给调用方。
 */
export declare const readPublicSongListDetail: (disstid: string, options?: PublicSongListReadOptions) => Promise<SongListDetailResponse | null>;
