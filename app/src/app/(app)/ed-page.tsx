/**
 * Editor view · Edit my page (prototype V['ed-page'], 2edde01): Open for work, photo +
 * name + headline, About (Name / Headline / Reply time), Packages (edit, add, remove with
 * Undo), My reels (first 3 show on your card; show first / remove), Preview my page.
 * Saved per person in Supabase (ed-state → editor_pages). The demo account shows the sample
 * editor (Leo); everyone else sees their own name, photo and an empty page to fill in.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, Chip, Section, Toggle } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { PageTop } from '@/components/brand/top-bar';
import { edStyles, List, Row, SecButton } from '@/components/editor/ed-bits';
import { reelSource, ReelTile } from '@/components/market/bits';
import { Color, Font, Space, themed } from '@/constants/brand';
import { useIsDemo } from '@/lib/account';
import { edSaved, getEd, setEd, useEd, type Package } from '@/lib/ed-state';
import { humanError } from '@/lib/errors';
import { loadMarket } from '@/lib/market';
import { changeMyPhoto } from '@/lib/my-photo';
import { pickReel, removeReelCover } from '@/lib/my-reels';
import { parseMoney, usd } from '@/lib/review';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';
import { useOverlay } from '@/providers/overlay-provider';

type FieldKey = 'Name' | 'Headline' | 'Reply time';

export default function EdPageScreen() {
  const insets = useSafeAreaInsets();
  const ed = useEd();
  const demo = useIsDemo();
  const { session, profile, reloadProfile } = useAuth();
  const { openSheet, toast } = useOverlay();
  const { width } = useWindowDimensions();
  const [adding, setAdding] = useState(false);
  // Three across, measured from the grid itself (so padding or a web column never makes it wrap at two).
  const [gridW, setGridW] = useState(0);
  const tileW = Math.floor(((gridW || width - 2 * Space.screenEdge) - 2 * 8) / 3);
  const P = ed.page;
  const name = demo ? 'Leo Park' : profile?.name || 'Your name';
  const failed = (msg: string) => toast(msg, undefined, false);

  // Required to be in Marketplace (what the card shows): name, headline, one package.
  // Each one is labelled REQUIRED (a green tick once it's filled). Save or Preview with one
  // missing: nothing pops up. The phone buzzes, the missing rows shake and get a red outline
  // with a line saying what to add, and the page scrolls to the first one.
  const [checked, setChecked] = useState(false);
  const [shake, setShake] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const spots = useRef<{ about: number; packages: number }>({ about: 0, packages: 0 });
  const missing = {
    Name: !demo && !profile?.name?.trim(),
    Headline: !demo && !P.Headline?.trim(),
    Packages: !demo && ed.pk.length === 0,
  };
  const err = (k: keyof typeof missing) => checked && missing[k];

  const about: [FieldKey, string][] = [
    ['Name', profile?.name?.trim() || demo ? name : 'Add your name'],
    ['Headline', P.Headline || 'Add a headline'],
    ['Reply time', P['Reply time'] || 'Add your reply time'],
  ];

  const left = (['Name', 'Headline', 'Packages'] as const).filter((k) => missing[k]);
  const ready = left.length === 0;
  /** true when everything required is there; otherwise shows where (no pop-up). */
  function check() {
    if (ready) return true;
    setChecked(true);
    setShake((n) => n + 1);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    const y = left[0] === 'Packages' ? spots.current.packages : spots.current.about;
    scroll.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    return false;
  }

  function toggleOpen(on: boolean) {
    setEd({ open: on }, failed);
  }

  async function addReel() {
    if (adding || !session) return;
    setAdding(true);
    try {
      const reel = await pickReel(session.user.id);
      if (reel) {
        setEd((s) => ({ reels: [...s.reels, reel].slice(0, 6) }), failed);
      }
    } catch (e) {
      // pickReel's own lines are already friendly; anything else gets the plain one.
      const m = e instanceof Error ? e.message : '';
      failed(/^(Couldn’t|That video)/.test(m) ? m : humanError(e));
    } finally {
      setAdding(false);
    }
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style="light" />
      <PageTop
        title="Edit my page"
        sub="What creators see"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save"
            hitSlop={8}
            onPress={async () => {
              if (!check()) return;
              router.back();
              // Wait for the last change to reach the server, then say where the page stands.
              const ok = await edSaved();
              if (!ok) return; // the failed change already said so
              if (demo) return;
              loadMarket(true);
              const s = getEd();
              toast(s.open ? 'Saved · your page is in Marketplace' : 'Saved · paused, not in Marketplace');
            }}
            style={({ pressed }) => [styles.save, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.saveText, !ready && { color: Color.meta }]}>Save</Text>
          </Pressable>
        }
      />
      <ScrollView ref={scroll} contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <List style={{ marginTop: 4 }}>
          <Row first title="Open for work" sub={ed.open ? 'Creators can find and invite you' : 'Paused · you don’t show in Marketplace'} right={<Toggle label="Open for work" on={ed.open} onChange={toggleOpen} />} />
        </List>

        <View style={styles.me}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change photo"
            onPress={() => (demo || !session ? toast('Photo updated') : changeMyPhoto(session.user.id, reloadProfile, failed, 'library', 'editor_avatar_url'))}
            hitSlop={6}
            style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
            <Avatar k={demo ? 'L' : 'M'} size={64} />
            <View style={styles.pencil}>
              <Icon name="pen" size={13} strokeWidth={1.9} />
            </View>
          </Pressable>
          <View style={styles.flex}>
            <Text style={edStyles.t17}>{name}</Text>
            <Text style={edStyles.meta}>{P.Headline || 'Add a headline · what you edit best'}</Text>
          </View>
        </View>

        {/* What Marketplace needs, at a glance: 2 of 3 ready. */}
        {!demo && (
          <View style={styles.need}>
            <Text style={styles.needTitle}>{ready ? 'Ready for Marketplace' : `To show in Marketplace · ${3 - left.length} of 3`}</Text>
            <View style={styles.needRow}>
              {(['Name', 'Headline', 'Packages'] as const).map((k) => (
                <View key={k} style={styles.needItem}>
                  <Icon name={missing[k] ? 'minus' : 'check'} size={14} strokeWidth={2.2} color={missing[k] ? Color.meta : Color.green} />
                  <Text style={[styles.needText, !missing[k] && { color: Color.white }]}>{k === 'Packages' ? 'A package' : k}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        <View onLayout={(e) => (spots.current.about = e.nativeEvent.layout.y)}>
          <Section title="About" />
        </View>
        <List>
          {about.map(([k, v], i) => (
            <Shake key={k} nonce={k !== 'Reply time' && missing[k] ? shake : 0}>
              <KvRow
                first={i === 0}
                k={k}
                req={k === 'Reply time' ? undefined : !missing[k]}
                v={v}
                error={k !== 'Reply time' && err(k) ? (k === 'Name' ? 'Add your name' : 'Add a headline · what you edit best') : undefined}
                onPress={() => openSheet(<FieldSheet k={k} value={k === 'Name' ? (demo ? name : profile?.name ?? '') : P[k]} demo={demo} />)}
              />
            </Shake>
          ))}
        </List>

        <View onLayout={(e) => (spots.current.packages = e.nativeEvent.layout.y)} style={styles.secReq}>
          <Text style={styles.secText}>PACKAGES</Text>
          {!demo && <Req done={!missing.Packages} />}
        </View>
        <List>
          {ed.pk.map(([n, d, pr], i) => (
            <KvRow key={`${n}-${i}`} first={i === 0} k={`${n} · ${d}`} v={usd(pr)} onPress={() => openSheet(<PackageSheet i={i} />)} />
          ))}
          <Shake nonce={missing.Packages ? shake : 0}>
            <Pressable accessibilityRole="button" onPress={() => openSheet(<PackageSheet i={-1} />)} style={({ pressed }) => [styles.row, ed.pk.length > 0 && styles.rowLine, pressed && styles.rowPressed, err('Packages') && styles.rowError]}>
              <Icon name="plus" size={20} color={Color.violet} />
              <View style={styles.flex}>
                <Text style={edStyles.lab}>Add a package</Text>
                {err('Packages') && <Text style={styles.errText}>Add at least one · creators pick from these</Text>}
              </View>
            </Pressable>
          </Shake>
        </List>

        <View style={styles.sec}>
          <Text style={styles.secText}>MY REELS · {ed.reels.length} OF 6</Text>
          <Text style={edStyles.meta}>First 3 show on your card</Text>
        </View>
        <View style={styles.grid} onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
          {ed.reels.map((r, i) => (
            <Pressable key={`${r.img}-${i}`} accessibilityRole="button" accessibilityLabel={`Reel ${i + 1}`} onPress={() => openSheet(<ReelSheet i={i} />)} style={({ pressed }) => [{ width: tileW }, pressed && { opacity: 0.8 }]}>
              <ReelTile img={r.img} dur={r.dur} />
            </Pressable>
          ))}
          {ed.reels.length < 6 && (
            <Pressable
              accessibilityRole="button"
              onPress={addReel}
              style={({ pressed }) => [styles.addreel, { width: tileW }, (pressed || adding) && { backgroundColor: Color.surface }]}>
              <Icon name="plus" size={22} color={Color.text2} />
              <Text style={styles.addText}>{adding ? 'Adding…' : 'Add reel'}</Text>
            </Pressable>
          )}
        </View>

        <View style={!ready && { opacity: 0.45 }}>
          <SecButton label="Preview my page" icon="user" onPress={() => check() && router.push(demo ? '/editor/L' : '/editor/me')} style={{ marginTop: 22 }} />
        </View>
        {!ready && <Text style={[edStyles.meta, { textAlign: 'center', marginTop: 8 }]}>Fill in the required parts to preview and save</Text>}
      </ScrollView>
    </View>
  );
}

/** REQUIRED in small caps; a green tick once it's filled in (like a setup checklist). */
function Req({ done }: { done: boolean }) {
  return done ? (
    <Icon name="check" size={16} strokeWidth={2.2} color={Color.green} />
  ) : (
    <Text style={styles.req}>REQUIRED</Text>
  );
}

/** Shakes its child sideways whenever `nonce` changes (a missed required field). */
function Shake({ nonce, children }: { nonce: number; children: React.ReactNode }) {
  const x = useSharedValue(0);
  useEffect(() => {
    if (!nonce) return;
    x.set(withSequence(withTiming(-8, { duration: 50 }), withTiming(8, { duration: 70 }), withTiming(-6, { duration: 60 }), withTiming(6, { duration: 60 }), withTiming(0, { duration: 50 })));
  }, [nonce, x]);
  const st = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return <Animated.View style={st}>{children}</Animated.View>;
}

/** A row with the label on top (meta) and the value under it (prototype About / Packages rows). */
function KvRow({ k, v, first, req, error, onPress }: { k: string; v: string; first?: boolean; req?: boolean; error?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={k} onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed, !!error && styles.rowError]}>
      <View style={styles.flex}>
        <View style={styles.kRow}>
          <Text style={edStyles.meta}>{k}</Text>
          {req !== undefined && <Req done={req} />}
        </View>
        <Text style={[edStyles.lab, { marginTop: 2 }]}>{v}</Text>
        {!!error && <Text style={styles.errText}>{error}</Text>}
      </View>
      <Icon name="chev" size={18} />
    </Pressable>
  );
}

/* prototype edEditField / edFieldSave */
function FieldSheet({ k, value, demo }: { k: FieldKey; value: string; demo: boolean }) {
  const { closeSheet, toast } = useOverlay();
  const { session, reloadProfile } = useAuth();
  const [v, setV] = useState(value);
  async function save() {
    const t = v.trim();
    closeSheet();
    if (k === 'Name') {
      // Your name is your profile name (the sample editor's stays Leo Park).
      if (demo || !t || !session) return;
      const { error } = await supabase.from('profiles').update({ name: t }).eq('id', session.user.id);
      if (error) return toast('Couldn’t save your name · try again', undefined, false);
      await reloadProfile();
    } else {
      setEd((s) => ({ page: { ...s.page, [k]: t } }), (m) => toast(m, undefined, false));
    }
  }
  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 12 }]}>{k}</Text>
      <TextInput value={v} onChangeText={setV} accessibilityLabel={k} selectionColor={Color.violet} keyboardAppearance="dark" returnKeyType="done" onSubmitEditing={save} style={styles.field} />
      <BigButton label="Save" onPress={save} style={{ marginTop: 14 }} />
      <View style={{ height: 12 }} />
    </View>
  );
}

/* A package = what a creator buys: how long the finished video can be, how many versions
   (rounds of changes) are included, and the price. Saved as one line, e.g. "Up to 30 s · 2 versions". */
const LENGTHS = ['15 s', '30 s', '60 s', '90 s', '3 min'];
function readDetail(d: string) {
  const len = LENGTHS.find((l) => d.replace(/\s/g, '').includes(l.replace(/\s/g, ''))) ?? '30 s';
  const m = /(\d+)\s*(version|round)/i.exec(d);
  return { len, versions: m ? Math.min(5, Math.max(1, +m[1])) : 2 };
}
const detailLine = (len: string, versions: number) => `Up to ${len} · ${versions} version${versions === 1 ? '' : 's'}`;

/* prototype edPkg / edPkgSave / edPkgDel */
function PackageSheet({ i }: { i: number }) {
  const { closeSheet, toast } = useOverlay();
  const x: Package = i >= 0 ? getEd().pk[i] : ['Custom', 'Up to 30 s · 2 versions', 40];
  const [name, setName] = useState(x[0]);
  const first = readDetail(x[1]);
  const [len, setLen] = useState(first.len);
  const [versions, setVersions] = useState(first.versions);
  const detail = detailLine(len, versions);
  const [price, setPrice] = useState(String(x[2]));

  function save() {
    const next: Package = [name.trim() || 'Custom', detail.trim(), parseMoney(price, x[2])];
    setEd((s) => ({ pk: i >= 0 ? s.pk.map((p, j) => (j === i ? next : p)) : [...s.pk, next] }), (m) => toast(m, undefined, false));
    closeSheet();
  }

  function remove() {
    const gone = getEd().pk[i];
    setEd((s) => ({ pk: s.pk.filter((_, j) => j !== i) }));
    closeSheet();
    toast(`${gone[0]} removed`, () =>
      setEd((s) => {
        const pk = [...s.pk];
        pk.splice(i, 0, gone);
        return { pk };
      }),
    );
  }

  return (
    <View>
      <Text style={[edStyles.t20, { marginTop: 4, marginBottom: 12 }]}>{i >= 0 ? 'Edit package' : 'Add a package'}</Text>
      <Text style={[styles.lbl, { marginTop: 0 }]}>NAME</Text>
      <TextInput value={name} onChangeText={setName} accessibilityLabel="Name" selectionColor={Color.violet} keyboardAppearance="dark" style={styles.field} />
      <Text style={styles.lbl}>FINISHED VIDEO UP TO</Text>
      <Text style={[edStyles.meta, { marginBottom: 8 }]}>How long the edited video can be. Longer videos usually cost more.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {LENGTHS.map((l) => (
          <Chip key={l} label={l} on={len === l} onPress={() => setLen(l)} height={36} />
        ))}
      </View>
      <Text style={styles.lbl}>VERSIONS INCLUDED</Text>
      <Text style={[edStyles.meta, { marginBottom: 8 }]}>How many times you send a cut for notes. The last one is the final.</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Chip key={n} label={String(n)} on={versions === n} onPress={() => setVersions(n)} height={36} width={48} />
        ))}
      </View>
      <Text style={[edStyles.meta, { marginTop: 10 }]}>Creators see: {detail}</Text>
      <Text style={styles.lbl}>PRICE</Text>
      <View style={[styles.field, styles.priceField]}>
        <Text style={edStyles.meta}>$</Text>
        <TextInput value={price} onChangeText={(t) => setPrice(t.replace(/[^0-9.,]/g, ''))} onBlur={() => setPrice(String(parseMoney(price, x[2])))} accessibilityLabel="Price" inputMode="decimal" keyboardType="decimal-pad" selectionColor={Color.violet} keyboardAppearance="dark" style={styles.priceInput} />
      </View>
      <BigButton label="Save package" onPress={save} style={{ marginTop: 16 }} />
      {i >= 0 && (
        <Pressable accessibilityRole="button" onPress={remove} hitSlop={8} style={styles.remove}>
          <Text style={edStyles.meta}>Remove package</Text>
        </Pressable>
      )}
      <View style={{ height: 12 }} />
    </View>
  );
}

/* prototype edReelOpt / edReelFirst / edReelDel */
function ReelSheet({ i }: { i: number }) {
  const { closeSheet, toast } = useOverlay();
  const reel = getEd().reels[i];
  if (!reel) return null;
  const src = reelSource(reel.img);
  return (
    <View>
      <View style={styles.reelHead}>
        <View style={styles.thumb}>{src && <Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" />}</View>
        <Text style={edStyles.t17}>Reel {i + 1}</Text>
      </View>
      <List inSheet>
        <Row
          first
          icon="up"
          title="Show first"
          chevron={false}
          onPress={() => {
            setEd((s) => ({ reels: [s.reels[i], ...s.reels.filter((_, j) => j !== i)] }), (m) => toast(m, undefined, false));
            closeSheet();
          }}
        />
        <Row
          icon="trash"
          title="Remove from my page"
          dim
          chevron={false}
          onPress={() => {
            let undone = false;
            setEd((s) => ({ reels: s.reels.filter((_, j) => j !== i) }), (m) => toast(m, undefined, false));
            closeSheet();
            toast('Reel removed', () => {
              undone = true;
              setEd((s) => {
                const reels = [...s.reels];
                reels.splice(i, 0, reel);
                return { reels };
              });
            });
            // The cover file goes once Undo has passed.
            setTimeout(() => {
              if (!undone) removeReelCover(reel).catch(() => {});
            }, 8000);
          }}
        />
      </List>
      <View style={{ height: 12 }} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: Color.black },
    pad: { paddingHorizontal: Space.screenEdge },
    flex: { flex: 1, minWidth: 0 },
    // .btn-card, 32 high: white outline, Big Shoulders 16 caps.
    save: { height: 36, paddingHorizontal: 10, marginRight: 4, alignItems: 'center', justifyContent: 'center' },
    saveText: { fontFamily: Font.semibold, fontSize: 16, lineHeight: 20, color: Color.violet },
    me: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18 },
    pencil: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: Color.control, borderWidth: 3, borderColor: Color.black, alignItems: 'center', justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 52 },
    rowLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
    rowPressed: { backgroundColor: '#26262A' },
    // A required field left empty after tapping Save (Color.danger, form errors only).
    rowError: { borderWidth: 1.5, borderTopWidth: 1.5, borderColor: Color.danger, borderTopColor: Color.danger, borderRadius: 12 },
    secReq: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
    kRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    req: { fontFamily: Font.mono, fontSize: 11, lineHeight: 14, letterSpacing: 1.2, color: Color.text2, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: '#2C2C30', overflow: 'hidden' },
    errText: { fontFamily: Font.regular, fontSize: 13, lineHeight: 18, color: Color.danger, marginTop: 4 },
    need: { marginTop: 18, padding: 14, borderRadius: 12, backgroundColor: Color.surface },
    needTitle: { fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
    needRow: { flexDirection: 'row', gap: 16, marginTop: 8 },
    needItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    needText: { fontFamily: Font.regular, fontSize: 14, lineHeight: 18, color: Color.meta },
    sec: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
    secText: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    addreel: { aspectRatio: 9 / 13, borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#3A3A42', alignItems: 'center', justifyContent: 'center', gap: 4 },
    addText: { fontFamily: Font.semibold, fontSize: 13, lineHeight: 16, color: Color.text2 },
    lbl: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 1.4, color: Color.meta, marginTop: 20, marginBottom: 8 },
    field: { height: 48, borderRadius: 8, paddingHorizontal: 14, backgroundColor: Color.surface, borderWidth: 1.5, borderColor: Color.control, fontFamily: Font.regular, fontSize: 15, color: Color.white },
    priceField: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    priceInput: { flex: 1, height: 44, fontFamily: Font.semibold, fontSize: 17, color: Color.white },
    remove: { alignSelf: 'center', marginTop: 12, padding: 6 },
    reelHead: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 4, marginBottom: 14 },
    thumb: { width: 42, height: 60, borderRadius: 6, overflow: 'hidden', backgroundColor: Color.control },
  }),
);
