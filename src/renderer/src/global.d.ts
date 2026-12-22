import type { OverlayApi } from '@shared/types';
import type { DaevanionApi } from '@shared/daevanion/api';

declare global {
  interface Window {
    overlay: OverlayApi;
    daevanion: DaevanionApi;
  }
}

export {};
