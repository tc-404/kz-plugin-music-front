/** provider 统一注册与调度 */

import type { Credential, Platform, StdSong } from '../types';
import * as qq from './qq';
import * as netease from './netease';
import * as kugou from './kugou';

export interface Provider {
  search(base: string, keyword: string, page: number, limit: number, cred: Credential | undefined): Promise<{ total: number; songs: StdSong[] }>;
  getUrl(base: string, song: StdSong, quality: string, cred: Credential | undefined, strict?: boolean): Promise<{ url: string; quality: string }>;
  /** 参与音质探测的候选档位（quality 值与显示名） */
  qualities: Array<{ quality: string; label: string }>;
  qrKey(base: string, channel?: string): Promise<string>;
  qrCreate(base: string, key: string): Promise<string>;
  qrCheck(base: string, key: string, channel?: string): Promise<{ status: string; credential?: Credential }>;
  refresh(base: string, cred: Credential): Promise<Credential>;
}

/** 各平台候选音质档位。顺序即展示顺序（高到低）。 */
export const QUALITY_OPTIONS: Record<Platform, Array<{ quality: string; label: string }>> = {
  qq: [
    { quality: 'flac', label: 'FLAC 无损' },
    { quality: 'ape', label: 'APE 无损' },
    { quality: '320', label: '320K' },
    { quality: 'm4a', label: 'M4A' },
    { quality: '128', label: '128K' },
  ],
  netease: [
    { quality: '999', label: 'Hi-Res 无损' },
    { quality: '320', label: '320K' },
    { quality: '192', label: '192K' },
    { quality: '128', label: '128K' },
  ],
  kugou: [
    { quality: 'flac', label: 'FLAC 无损' },
    { quality: 'high', label: '超高音质' },
    { quality: '320', label: '320K' },
    { quality: '128', label: '128K' },
  ],
};

export const PROVIDERS: Record<Platform, Provider> = {
  qq: { ...qq, qualities: QUALITY_OPTIONS.qq } as unknown as Provider,
  netease: { ...netease, qualities: QUALITY_OPTIONS.netease } as unknown as Provider,
  kugou: { ...kugou, qualities: QUALITY_OPTIONS.kugou } as unknown as Provider,
};
