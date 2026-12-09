import type { HttpRequestConfig } from '../../transport/httpClientTypes';
import { type SongListDetailResponse } from './officialPlaylist';
export interface SongListDetailParams {
    method?: string;
    params?: Record<string, unknown>;
    option?: HttpRequestConfig;
    /**
     * 匿名 CGI 读不到时（`code: 10`）用登录凭据重读同一张歌单。由各入口在请求带着会话时注入，
     * 解析结果交给 `toSongListDetailResponse`；没有会话就不传，行为与原来完全相同。
     */
    readWithCredential?: (disstid: string) => Promise<unknown>;
    /**
     * 旧 CGI 回 `subcode 4000` 时匿名改读公开歌单。默认用匿名 musicu（`publicPlaylist.ts`），测试可以注入。
     */
    readPublicPlaylist?: (disstid: string) => Promise<SongListDetailResponse | null>;
}
declare const _default: ({ method, params, option, readWithCredential, readPublicPlaylist: readPublic, }: SongListDetailParams) => Promise<{
    status: number;
    body: {
        response: any;
    };
} | {
    status: number;
    body: {
        error: import("../../util/safeError").LegacyErrorBody;
    };
}>;
export default _default;
