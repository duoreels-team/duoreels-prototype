/**
 * Messages → Project updates (prototype V.updates): versions, deadlines, approvals from
 * the real activity list; tap one to open its project (or the +1 day question).
 * Editor view (prototype ACTS, 2edde01): the demo editor updates; "Open" goes to that
 * sample project as the editor sees it, the invite to the first pending invite.
 */
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Tag } from '@/components/brand/bits';
import { PageTop } from '@/components/brand/top-bar';
import { usePendingInvites } from '@/components/editor/editor-home';
import { AskSheet } from '@/components/review/project-sheets';
import { Color, Font, Space, themed } from '@/constants/brand';
import { edOpen, edView } from '@/lib/ed-projects';
import { useIsDemo } from '@/lib/account';
import { ED_ACTIVITY, type EdAct } from '@/lib/ed-state';
import { markProjectRead } from '@/lib/flow';
import { dotDate } from '@/lib/projects';
import type { Activity } from '@/lib/review';
import { useOverlay } from '@/providers/overlay-provider';
import { creatorName } from '@/lib/people';
import { useAuth } from '@/providers/auth-provider';
import { useProjects } from '@/providers/projects-provider';
import { useViewRole } from '@/providers/view-role';

export default function UpdatesScreen() {
  const insets = useSafeAreaInsets();
  const { activity, projects, reloadActivity } = useProjects();
  const { openSheet, toast } = useOverlay();
  const list = activity.filter((a) => a.action !== 'thread');
  const editorView = useViewRole().role === 'editor';
  const demo = useIsDemo();
  const invites = usePendingInvites();
  const { profile } = useAuth();

  useEffect(() => {
    reloadActivity();
  }, [reloadActivity]);

  function open(a: Activity) {
    const project = projects.find((p) => p.id === a.project_id);
    if (a.action === 'ask' && project?.asks_extra_day) {
      openSheet(<AskSheet projectId={project.id} />);
      return;
    }
    if (project) {
      if (a.unread) markProjectRead(project.id).then(reloadActivity);
      router.push(`/project/${project.id}`);
    }
  }

  /* prototype edOpen / edJoin from an editor update */
  function edGo(a: EdAct) {
    if (!a.open) return;
    if (a.open === 'join') {
      const inv = invites.list[0];
      if (inv) router.push(`/join/${inv.id}`);
      else {
        router.back();
        toast('No open invites right now', undefined, false);
      }
      return;
    }
    const p = projects.find((x) => x.cover_image === `sample:${a.open}`);
    if (p) edOpen(edView(p, creatorName(p, profile?.name || 'Your creator')));
    else toast('That sample project isn’t in your list', undefined, false);
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop title="Project updates" sub="Versions, deadlines, approvals" />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]}>
        {editorView ? (
          <View style={styles.list}>
            {!demo && <Text style={styles.empty}>No updates yet · uploads, notes and approvals show up here</Text>}
            {(demo ? ED_ACTIVITY : []).map((a, i) => (
              <Pressable key={i} accessibilityRole="button" onPress={() => edGo(a)} style={({ pressed }) => [styles.row, i > 0 && styles.line, pressed && { backgroundColor: '#26262A' }]}>
                <Avatar k={a.by} size={36} />
                <View style={styles.tx}>
                  <Text style={styles.title}>{a.t}</Text>
                  <Text style={styles.meta}>{a.p}</Text>
                  {a.tag && <Tag label={a.tag[0]} tone={a.tag[1]} height={24} style={{ marginTop: 6, alignSelf: 'flex-start' }} />}
                </View>
                {a.unread && <View style={styles.dot} />}
              </Pressable>
            ))}
          </View>
        ) : (
        <View style={styles.list}>
          {list.map((a, i) => (
            <Pressable key={a.id} accessibilityRole="button" onPress={() => open(a)} style={({ pressed }) => [styles.row, i > 0 && styles.line, pressed && { backgroundColor: '#26262A' }]}>
              <Avatar k={a.by_key} size={36} />
              <View style={styles.tx}>
                <Text style={styles.title}>{a.title}</Text>
                <Text style={styles.meta}>{dotDate(a.created_at)}</Text>
                {a.tag && <Tag label={a.tag} tone={a.tag_tone === 'yellow' ? 'yellow' : a.tag_tone === 'grey' ? 'grey' : 'violet'} height={24} style={{ marginTop: 6, alignSelf: 'flex-start' }} />}
              </View>
              {a.unread && <View style={styles.dot} />}
            </Pressable>
          ))}
          {!list.length && <Text style={styles.empty}>No updates yet · uploads, notes and approvals show up here</Text>}
        </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  list: { marginTop: 6, backgroundColor: Color.surface, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  line: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  tx: { flex: 1, minWidth: 0 },
  title: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, marginTop: 2 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Color.violet },
  empty: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta, textAlign: 'center', paddingVertical: 30 },
}));
