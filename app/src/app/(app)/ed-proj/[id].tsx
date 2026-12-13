/**
 * Editor view · Project before the first cut (prototype V['ed-proj'], 2edde01): the cover in
 * a 9:16 box, where it stands (footage in · waiting on the creator), Brief and terms ·
 * Footage · Versions · Message · Open on a computer, and "Upload v1" when it's your turn.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { creatorKey } from '@/lib/people';
import { StatusBar } from 'expo-status-bar';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/brand/bits';
import { PageTop } from '@/components/brand/top-bar';
import { CrownCircle, edStyles, List, Row } from '@/components/editor/ed-bits';
import { EdMoreSheet, EdVideo, UploadFirstSheet, useCreatorName, useEdP, useFootage } from '@/components/editor/ed-sheets';
import { PhoneSheet, WebSheet } from '@/components/editor/web-sheet';
import { FootageSheet } from '@/components/project/files';
import { DButton, DecisionBar } from '@/components/review/bars';
import { VersionsSheet } from '@/components/review/project-sheets';
import { ProjectMissing } from '@/components/brand/project-missing';
import { Color, Space } from '@/constants/brand';
import { shortLink, webLink } from '@/lib/links';
import { usd } from '@/lib/review';
import { useOverlay } from '@/providers/overlay-provider';

export default function EdProj() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const p = useEdP(id);
  const me = useCreatorName(id);
  const foot = useFootage(id);
  const { openSheet, closeSheet } = useOverlay();

  if (!p) return <ProjectMissing />;

  // Sample projects come without real clips: treat their footage as in, like the prototype.
  const footIn = foot.in || p.project.is_sample;
  const st: [icon: 'clock' | 'footage', title: string, meta: string] =
    p.st === 'wait'
      ? p.v
        ? ['clock', `v${p.v} sent · ${me} is reviewing`, 'You get a notice when her notes come in.']
        : ['clock', `Asked ${me} for 1 more day`, 'You get a notice when she says yes or no.']
      : !footIn
        ? ['footage', 'Footage not in yet', `${me} is uploading it. First cut due ${p.due}.`]
        : ['footage', `Footage is in${foot.label ? ` · ${foot.label}` : ''}`, `First cut due ${p.due} · round 1 of ${p.rounds}`];
  const bar = p.st === 'turn' && footIn;

  const upload = () =>
    openSheet(
      <UploadFirstSheet
        id={id}
        onPhone={() => {
          // The real upload (picker, progress, send) lives on the review screen.
          closeSheet();
          router.push(`/ed-project/${id}`);
        }}
      />,
    );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop
        title={p.t}
        sub={`with ${me} · version ${p.round} of ${p.rounds}`}
        right={
          <>
            {Platform.OS === 'web' ? (
          <IconButton name="phone" size={22} label="Open on your iPhone" onPress={() => openSheet(<PhoneSheet />)} />
        ) : (
          <IconButton name="laptop" size={22} label="Open on a computer" onPress={() => openSheet(<WebSheet project={p.project} />)} />
        )}
            <IconButton name="more" label="More" onPress={() => openSheet(<EdMoreSheet id={id} />)} />
          </>
        }
      />
      <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: bar ? 130 + insets.bottom : 40 + insets.bottom }]}>
        <EdVideo project={p.project} tag={p.v ? `v${p.v}` : footIn ? 'Footage' : 'Cover'} play={p.v > 0} />
        <View style={styles.status}>
          <CrownCircle icon={st[0]} />
          <View style={styles.flex}>
            <Text style={edStyles.lab}>{st[1]}</Text>
            <Text style={[edStyles.meta, { marginTop: 2 }]}>{st[2]}</Text>
          </View>
        </View>
        <List style={{ marginTop: 12 }}>
          <Row first icon="doc" title="Brief and terms" sub={`${usd(p.price)} · ${p.rounds} versions`} onPress={() => router.push(`/ed-brief/${id}`)} />
          <Row icon="footage" title="Footage" sub={foot.label || (footIn ? 'See the clips' : 'Not in yet')} onPress={() => openSheet(<FootageSheet projectId={id} />)} />
          <Row icon="compare" title="Versions" sub={p.v ? `v${p.v} latest` : 'None yet'} onPress={() => openSheet(<VersionsSheet projectId={id} />)} />
          <Row icon="chat" title={`Message ${me}`} onPress={() => router.push(`/thread/${creatorKey(p.project)}`)} />
          <Row icon="laptop" title="Open on a computer" sub={shortLink(webLink(p.project))} onPress={() => openSheet(<WebSheet project={p.project} />)} />
        </List>
      </ScrollView>
      {bar && (
        <View style={[styles.edbar, { paddingBottom: Math.max(22, insets.bottom) }]}>
          <DecisionBar who={creatorKey(p.project)} title="Footage is in · first cut" sub={`v1 due ${p.due} · ${me} gets it right away`}>
            <DButton label="Upload v1" onPress={upload} />
          </DecisionBar>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  flex: { flex: 1, minWidth: 0 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 16, borderRadius: 12, backgroundColor: Color.surface },
  edbar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#141414' },
});
