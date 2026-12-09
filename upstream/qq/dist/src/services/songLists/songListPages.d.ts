import { type Dictionary } from '../../util/values';
/** 实测一页 1000 首可以一次读完 761 首的歌单；再多就续页。 */
export declare const SONG_LIST_PAGE_SIZE = 1000;
export declare const SONG_LIST_MAX_PAGES = 10;
export type PagingStopReason = 'limit' | 'empty-page' | 'repeated-page';
export declare const hasMoreOf: (page: Dictionary) => boolean;
export declare const songsOf: (data: Dictionary) => unknown[];
export declare const songIdOf: (value: unknown) => string;
export interface SongListPages {
    /** 第一页的原始回应，歌单资料从这里取。 */
    first: Dictionary;
    /** 各页的歌接起来（去掉整页重复的那一页）。 */
    songs: unknown[];
    pages: number;
    /** 读满总数或上游说没有更多才算读完。 */
    complete: boolean;
    /** 没读完时为什么停。 */
    stopReason?: PagingStopReason;
    upstreamTotal?: number;
}
export declare const collectSongListPages: (readPage: (songBegin: number, songNum: number) => Promise<Dictionary>, pageSize?: number, maxPages?: number) => Promise<SongListPages>;
