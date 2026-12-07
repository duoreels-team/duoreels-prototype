/**
 * The editor view's real Marketplace numbers (019): creators who saw your page this week
 * (and per day), how many saved you, invites waiting, and who viewed you.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { rememberPerson } from '@/lib/people';
import { supabase } from '@/lib/supabase';

export type Viewer = { id: string; name: string | null; avatar_url: string | null; at: string; saved: boolean };
export type EditorStats = { week: number; bars: number[]; saved: number; invites: number; viewers: Viewer[] };

const EMPTY: EditorStats = { week: 0, bars: [0, 0, 0, 0, 0, 0, 0], saved: 0, invites: 0, viewers: [] };

/** Reloads whenever the screen comes into view. Off (zeros, no request) for the demo account. */
export function useEditorStats(on: boolean) {
  const [stats, setStats] = useState<EditorStats>(EMPTY);
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      let live = true;
      supabase.rpc('my_editor_stats').then(({ data }) => {
        if (!live || !data) return;
        const s = data as EditorStats;
        for (const v of s.viewers) rememberPerson(v.id, v.name || 'Creator', v.avatar_url);
        setStats({ ...EMPTY, ...s });
      });
      return () => {
        live = false;
      };
    }, [on]),
  );
  return stats;
}

/** A creator opened a real editor's page: one visit a day (019). */
export function logEditorVisit(editorId: string) {
  supabase.rpc('log_editor_visit', { p_editor: editorId }).then(() => {});
}

/** "Today", "Mon", or "Dec 2". */
export function seenWhen(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (d.toDateString() === new Date().toDateString()) return 'Today';
  if (days < 6) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
