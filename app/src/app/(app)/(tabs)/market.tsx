/**
 * Marketplace (prototype V.market): Blinds photo that fades out, title, messages,
 * search that really filters, filter sheet with chips + badge, editor cards.
 * NEW: "Saved · N" entry and a "No editors match" empty state.
 */
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, Keyframe, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, Chip } from '@/components/brand/bits';
import { MAST, Masthead } from '@/components/brand/masthead';
import { SearchBar } from '@/components/brand/search-bar';
import { useAuth } from '@/providers/auth-provider';
import { Icon } from '@/components/brand/icons';
import { ErrorState } from '@/components/brand/error-state';
import { StripeHeader } from '@/components/brand/stripe-header';
import { PageTop } from '@/components/brand/top-bar';
import { LinkBox } from '@/components/editor/ed-bits';
import { EdMarket } from '@/components/editor/ed-market';
import { MarketFilterSheet, ReelTile } from '@/components/market/bits';
import { Color, Font, Space } from '@/constants/brand';
import { SITE } from '@/lib/share-app';
import { filterEditors, loadMarket, reviewsOf, useMarket, type Sort } from '@/lib/market';
import { usd } from '@/lib/review';
import { useOverlay } from '@/providers/overlay-provider';
import { AppOnlyPage } from '@/components/web/web-frame';
import { useViewRole } from '@/providers/view-role';

const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
const slideIn = (i: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateX: -44 }, { translateY: 20 }] },
    100: { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }], easing: ease },
  })
    .duration(550)
    .delay(i * 40);

/** Editor view: your own marketplace page (prototype edMarket); the creator tab is unchanged. */
export default function MarketTab() {
  const { role } = useViewRole();
  if (Platform.OS === 'web') return <AppOnlyPage what="Marketplace" />;
  return role === 'editor' ? <EdMarket /> : <MarketplaceScreen />;
}

/** pick: opened from New project › Find an editor. A back bar on top; tapping an editor opens
 * their page with "Choose for this project". */
export function MarketplaceScreen({ pick = false }: { pick?: boolean }) {
  const insets = useSafeAreaInsets();
  const market = useMarket();
  const { profile } = useAuth();
  // Every time you open Marketplace: fetch the editors again, so a page an editor just
  // finished (Open for work + a package) shows up without restarting the app.
  // (The first open already loads them, so that one is skipped.)
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) firstFocus.current = false;
      else loadMarket(true);
    }, []),
  );
  const { openSheet, closeSheet, toast } = useOverlay();

  // Prototype mkInviteOwn: a sheet with the link, a copy button and Share link.
  function inviteOwn() {
    async function copy() {
      await Clipboard.setStringAsync(SITE);
      toast('Link copied');
    }
    openSheet(
      <View>
        <Text style={[styles.t20, { marginTop: 4, marginBottom: 4 }]}>Invite your own editor</Text>
        <Text style={[styles.meta, { fontSize: 15, lineHeight: 21, marginBottom: 14 }]}>Already work with someone? Send them a link. They join free and see only your projects.</Text>
        <LinkBox text="duoreels.app" onCopy={copy} />
        <BigButton
          label="Share link"
          onPress={() => {
            closeSheet();
            Share.share({ message: `Edit with me on Duoreels, notes land on the exact second. Join free: ${SITE}` }).catch(() => toast("Couldn't open sharing", undefined, false));
          }}
          style={{ marginTop: 14 }}
        />
      </View>,
    );
  }
  // Reel width: 3 across inside the card with the 4th peeking (card padding 12, gap 6).
  const { width: screenW } = useWindowDimensions();
  const reelW = Math.floor((screenW - 2 * Space.screenEdge - 24 - 12) / 3.25);
  const [q, setQ] = useState('');
  const [mf, setMf] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('Best match');
  const glass = useSharedValue(0);

  const list = useMemo(() => filterEditors(market.editors, q, mf, sort), [market.editors, q, mf, sort]);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + MAST, paddingBottom: 110 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(e) => {
          const on = e.nativeEvent.contentOffset.y > 6 ? 1 : 0;
          if (glass.get() !== on) glass.set(on);
        }}>
        <StripeHeader />
        <View style={styles.pad}>
          <SearchBar
            value={q}
            onChange={setQ}
            placeholder='Search a style, e.g. "cozy vlog"'
            filterCount={mf.length}
            onFilter={() =>
              openSheet(
                <MarketFilterSheet
                  editors={market.editors}
                  q={q}
                  value={mf}
                  sort={sort}
                  myTypes={profile?.my_types ?? []}
                  onShow={(chips, s2) => {
                    setMf(chips);
                    setSort(s2);
                    closeSheet();
                  }}
                />,
              )
            }
          />

          {mf.length > 0 && (
            <View style={styles.chips}>
              {mf.map((a) => (
                <Chip key={a} label={a} height={28} accessibilityLabel={`Remove ${a}`} onPress={() => setMf((m) => m.filter((x) => x !== a))}>
                  <Icon name="close" size={13} strokeWidth={2} />
                </Chip>
              ))}
            </View>
          )}

          {/* NEW · Saved editors */}
          <Pressable accessibilityRole="button" onPress={() => router.push('/saved')} style={({ pressed }) => [styles.savedRow, pressed && { backgroundColor: '#26262A' }]}>
            <Icon name={market.saved.length ? 'heart-filled' : 'heart'} size={18} color={market.saved.length ? Color.violet : Color.text2} />
            <Text style={[styles.lab, { flex: 1 }]}>Saved · {market.saved.length}</Text>
            <Icon name="chev" size={16} />
          </Pressable>

          {market.status === 'loading' ? (
            <ActivityIndicator color={Color.violet} style={{ marginTop: 40 }} />
          ) : market.status === 'error' ? (
            <ErrorState title="Couldn’t load editors" onRetry={() => loadMarket(true)} style={{ backgroundColor: 'transparent', paddingVertical: 40 }} />
          ) : market.editors.length === 0 ? (
            // Nobody has put up an editor page yet.
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{pick ? 'No editors open for work right now' : 'No editors yet'}</Text>
              <Text style={[styles.meta, { textAlign: 'center' }]}>{pick ? 'Invite your own editor by email, or decide later. You can add one any time.' : 'Editors show up here once they open their page for work. Invite yours with a link from a project.'}</Text>
              {pick && <BigButton label="Back to New project" tone="control" onPress={() => router.back()} style={{ marginTop: 14, alignSelf: 'stretch' }} />}
            </View>
          ) : list.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No editors match</Text>
              <Text style={styles.meta}>Try another style or fewer filters.</Text>
              <BigButton
                label="Clear"
                tone="control"
                onPress={() => {
                  setQ('');
                  setMf([]);
                  setSort('Best match');
                }}
                style={{ alignSelf: 'stretch', marginTop: 16 }}
              />
            </View>
          ) : (
            <View style={{ gap: 14, marginTop: 16 }}>
              {list.map((e, i) => (
                <Animated.View key={e.key} entering={slideIn(i)}>
                  <Pressable accessibilityRole="button" accessibilityLabel={e.name} onPress={() => router.push(pick ? `/editor/${e.key}?pick=1` : `/editor/${e.key}`)} style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.99 }] }]}>
                    <View style={styles.cardTop}>
                      <Avatar k={e.key} size={36} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.name}>
                          {e.name}{' '}
                          {e.real ? (
                            <Text style={styles.meta}>· New</Text>
                          ) : (
                            <>
                              <Icon name="star" size={12} color={Color.violet} />
                              <Text style={styles.meta}>
                                {' '}
                                {e.stars.toFixed(1)} ({reviewsOf(e.key).length})
                              </Text>
                            </>
                          )}
                        </Text>
                        <Text style={styles.meta} numberOfLines={1}>
                          {e.is_sample ? `SAMPLE · ${e.style}` : e.style}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.price}>{usd(e.price)}</Text>
                        <Text style={styles.meta}>{e.real ? 'from' : 'from · 2 versions'}</Text>
                      </View>
                    </View>
                    {/* Week 12: swipe through every reel; 3 visible, the 4th peeks. */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={reelW + 6} style={styles.reels} contentContainerStyle={{ gap: 6, paddingHorizontal: 12 }}>
                      {e.reels.map((r, j) => (
                        <ReelTile key={r} img={r} dur={e.durations[j]} width={reelW} />
                      ))}
                    </ScrollView>
                  </Pressable>
                </Animated.View>
              ))}
              <Pressable
                accessibilityRole="button"
                onPress={inviteOwn}
                style={({ pressed }) => [styles.savedRow, { height: 64, marginTop: 0, gap: 12 }, pressed && { opacity: 0.8 }]}>
                <Icon name="people" size={22} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.lab}>Have your own editor?</Text>
                  <Text style={styles.meta}>Invite them with a link · no fee</Text>
                </View>
                <Icon name="chev" size={18} />
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>

      {pick ? (
        <View style={[styles.pickBar, { paddingTop: insets.top }]}>
          <PageTop title="Find an editor" sub="Pick one for your new project" onBack={() => router.back()} />
        </View>
      ) : (
        <Masthead title="Marketplace" glass={glass} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pickBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: Color.black, zIndex: 10 },
  screen: { flex: 1, backgroundColor: Color.black },
  pad: { paddingHorizontal: Space.screenEdge },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 14, marginTop: 12, borderRadius: 12, backgroundColor: Color.surface },
  card: { padding: 12, borderRadius: 12, backgroundColor: Color.surface },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  price: { fontFamily: Font.display, fontSize: 26, lineHeight: 30, paddingTop: 2, color: Color.white },
  reels: { marginTop: 12, marginHorizontal: -12 },
  t20: { fontFamily: Font.bold, fontSize: 20, lineHeight: 26, color: Color.white },
  lab: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, color: Color.white },
  meta: { fontFamily: Font.regular, fontSize: 14, lineHeight: 20, color: Color.meta },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 6 },
  emptyTitle: { fontFamily: Font.bold, fontSize: 20, lineHeight: 24, color: Color.white },
});
