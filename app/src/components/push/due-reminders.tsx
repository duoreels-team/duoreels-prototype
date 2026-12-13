/**
 * "Due tomorrow" reminders, on this phone (no server): for every project where it's the
 * editor's turn and a due date is set, a system notification at 9:00 the day before
 * ("Morning routine · v2 due tomorrow"). Rescheduled whenever projects change; cleared when
 * a version is sent, the project is done, or the date passes. Only when notifications are
 * already allowed (the push set-up asks); never asks by itself.
 */
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useSideProjects } from '@/providers/projects-provider';

const PREFIX = 'due-';

function dayBefore9(due: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(due);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3] - 1, 9, 0, 0);
}

export function DueReminders() {
  const mine = useSideProjects('editor');
  const key = mine.map((p) => `${p.id}:${p.status}:${p.turn}:${p.asks_extra_day}:${p.due_date}:${p.current_version}`).join('|');

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let live = true;
    (async () => {
      try {
        const perm = await Notifications.getPermissionsAsync();
        if (!live || !perm.granted) return;
        const want = new Map<string, { title: string; body: string; date: Date }>();
        for (const p of mine) {
          if (p.is_sample || p.status !== 'in_progress' || p.turn !== 'them' || p.asks_extra_day || !p.due_date) continue;
          const at = dayBefore9(p.due_date);
          if (!at || at.getTime() <= Date.now() + 60_000) continue;
          want.set(PREFIX + p.id, { title: `${p.name} · v${(p.current_version || 0) + 1} due tomorrow`, body: 'Open the notes and send the next version when it’s ready.', date: at });
        }
        const have = await Notifications.getAllScheduledNotificationsAsync();
        for (const n of have) if (n.identifier.startsWith(PREFIX) && !want.has(n.identifier)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
        for (const [identifier, w] of want) {
          await Notifications.scheduleNotificationAsync({
            identifier,
            content: { title: w.title, body: w.body, data: { url: `/ed-project/${identifier.slice(PREFIX.length)}` } },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: w.date },
          });
        }
      } catch {}
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
