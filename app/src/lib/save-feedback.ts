/**
 * One toast for every failed save to Photos, in plain words.
 * No permission → the toast has a "Settings" button (Linking.openSettings).
 */
import { useCallback } from 'react';
import { Linking } from 'react-native';

import { saveErrorCode, saveErrorText, type SaveErrorCode } from '@/lib/download';
import { useOverlay } from '@/providers/overlay-provider';

export function useSaveFailed() {
  const { toast } = useOverlay();
  return useCallback(
    (e: unknown): SaveErrorCode => {
      const code = saveErrorCode(e);
      if (code === 'permission') toast(saveErrorText(code), () => Linking.openSettings(), false, 6000, 'Settings');
      else toast(saveErrorText(code), undefined, false, 4000);
      return code;
    },
    [toast],
  );
}
