/**
 * Pull down to read everything again (020). Give it to a ScrollView's refreshControl.
 */
import { useState } from 'react';
import { RefreshControl } from 'react-native';

import { Color } from '@/constants/brand';
import { emitLive } from '@/lib/live';

export function usePullRefresh(load: () => Promise<unknown>, offset = 0) {
  const [busy, setBusy] = useState(false);
  return (
    <RefreshControl
      refreshing={busy}
      progressViewOffset={offset}
      tintColor={Color.text2}
      colors={[Color.violet]}
      progressBackgroundColor={Color.surface}
      onRefresh={async () => {
        setBusy(true);
        emitLive({ kind: 'refresh' });
        try {
          await load();
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
