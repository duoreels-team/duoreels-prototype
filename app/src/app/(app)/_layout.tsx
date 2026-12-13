import { Stack } from 'expo-router';

import { WebShell } from '@/components/web/web-frame';
import { PushSetup } from '@/components/push/push-setup';
import { DueReminders } from '@/components/push/due-reminders';
import { Color } from '@/constants/brand';
import { useLive } from '@/lib/live';
import { useWebOpen } from '@/lib/web-open';
import { OverlayProvider, useOverlay } from '@/providers/overlay-provider';
import { ProjectsProvider } from '@/providers/projects-provider';
import { ViewRoleProvider, useViewRole } from '@/providers/view-role';

/** Screens with a timeline, cover strip or range handles: a drag must never pop the screen. */
const NO_SWIPE_BACK = { gestureEnabled: false, fullScreenGestureEnabled: false } as const;

export default function SignedInLayout() {
  useWebOpen();
  return (
    <ProjectsProvider>
      <ViewRoleProvider>
      <OverlayProvider>
        <WebShell>
          <Screens />
        </WebShell>
        <LiveToasts />
        <PushSetup />
        <DueReminders />
      </OverlayProvider>
      </ViewRoleProvider>
    </ProjectsProvider>
  );
}

/** "Emily uploaded v2" / "Gaby sent 3 notes": a toast when the other person does something (020). */
function LiveToasts() {
  const { toast } = useOverlay();
  useLive('news', (e) => toast(e.title, undefined, true, 3600));
  return null;
}

/** Drawn again from the start when you switch Creator / Editor, so every screen takes the new colour. */
function Screens() {
  const { role } = useViewRole();
  return (
        <Stack key={role} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Color.black } }}>
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="new-project" />
          <Stack.Screen name="project/[id]/index" options={NO_SWIPE_BACK} />
          <Stack.Screen name="project/[id]/final" options={NO_SWIPE_BACK} />
          <Stack.Screen name="project/[id]/post" />
          <Stack.Screen name="project/[id]/cover" options={NO_SWIPE_BACK} />
          <Stack.Screen name="project/[id]/brief" />
          <Stack.Screen name="activity" />
          <Stack.Screen name="mkinbox" />
          <Stack.Screen name="updates" />
          <Stack.Screen name="thread/[k]" />
          <Stack.Screen name="all" />
          <Stack.Screen name="editor/[k]" />
          <Stack.Screen name="saved" />
          <Stack.Screen name="profile-edit" />
          <Stack.Screen name="payments" />
          <Stack.Screen name="payment/[id]" />
          <Stack.Screen name="pay-return" options={{ animation: 'none' }} />
          <Stack.Screen name="connect-return" options={{ animation: 'none' }} />
          <Stack.Screen name="plan" />
          <Stack.Screen name="credits" />
          <Stack.Screen name="templates" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="join/[invite]" />
          <Stack.Screen name="ed-project/[id]" options={NO_SWIPE_BACK} />
          <Stack.Screen name="ed-all" />
          <Stack.Screen name="ed-proj/[id]" />
          <Stack.Screen name="ed-brief/[id]" />
          <Stack.Screen name="ed-done/[id]" />
          <Stack.Screen name="ed-page" />
        </Stack>
  );
}
