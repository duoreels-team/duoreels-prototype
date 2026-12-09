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
import { useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, BigButton, Section, Toggle } from '@/components/brand/bits';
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
  const tileW = (width - 2 * Space.screenEdge - 2 * 8) / 3;
  const P = ed.page;
  const name = demo ? 'Leo Park' : profile?.name || 'Your name';
  const failed = (msg: string) => toast(msg, undefined, false);

  // Required to be in Marketplace (what the card shows): name, headline, one package.
  // Tapping Save with one missing: no save, a toast says what's left, the page scrolls to it
  // and it gets a red outline until it's filled in.
  const [checked, setChecked] = useState(false);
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

  function toggleOpen(on: boolean) {
    setEd({ open: on }, failed);
    toast(on ? 'Open for work · creators can invite you' : 'Paused · you won’t show in search', undefined, false);
  }

  async function addReel() {
    if (adding || !session) return;
    setAdding(true);
    try {
      const reel = await pickReel(session.user.id);
      if (reel) {
        setEd((s) => ({ reels: [...s.reels, reel].slice(0, 6) }), failed);
        toast('Reel added from Photos');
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
              const left = (['Name', 'Headline', 'Packages'] as const).filter((k) => missing[k]);
              if (left.length) {
                setChecked(true);
                const words = left.map((k) => (k === 'Packages' ? 'a package' : k.toLowerCase()));
                toast(`Still needed · ${words.join(', ')}`, undefined, false, 3500);
                const y = left[0] === 'Packages' ? spots.current.packages : spots.current.about;
                scroll.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
                return;
              }
              router.back();
              // Wait for the last change to reach the server, then say where the page stands.
              const ok = await edSaved();
              if (!ok) return; // the failed change already said so
              if (demo) return toast('Page updated');
              loadMarket(true);
              const s = getEd();
              if (!s.open) toast('Saved · turn on Open for work to show in Marketplace', undefined, false, 4000);
              else if (s.pk.length === 0) toast('Saved · add a package to show in Marketplace', undefined, false, 4000);
              else toast('Saved · your page is in Marketplace');
            }}
            style={({ pressed }) => [styles.save, pressed && { opacity: 0.6 }]}>
            <Text style={styles.saveText}>Save</Text>
          </Pressable>
        }
      />
      <ScrollView ref={scroll} contentContainerStyle={[styles.pad, { paddingBottom: 40 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <List style={{ marginTop: 4 }}>
          <Row first title="Open for work" sub="Creators can find and invite you" right={<Toggle label="Open for work" on={ed.open} onChange={toggleOpen} />} />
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

        <View onLayout={(e) => (spots.current.about = e.nativeEvent.layout.y)}>
          <Section title="About" />
        </View>
        <List>
          {about.map(([k, v], i) => (
            <KvRow key={k} first={i === 0} k={k === 'Reply time' ? k : `${k} *`} v={v} error={k !== 'Reply time' && err(k)} onPress={() => openSheet(<FieldSheet k={k} value={k === 'Name' ? (demo ? name : profile?.name ?? '') : P[k]} demo={demo} />)} />
          ))}
        </List>

        <View onLayout={(e) => (spots.current.packages = e.nativeEvent.layout.y)}>
          <Section title="Packages *" />
        </View>
        <List>
          {ed.pk.map(([n, d, pr], i) => (
            <KvRow key={`${n}-${i}`} first={i === 0} k={`${n} · ${d}`} v={usd(pr)} onPress={() => openSheet(<PackageSheet i={i} />)} />
          ))}
          <Pressable accessibilityRole="button" onPress={() => openSheet(<PackageSheet i={-1} />)} style={({ pressed }) => [styles.row, ed.pk.length > 0 && styles.rowLine, pressed && styles.rowPressed, err('Packages') && styles.rowError]}>
            <Icon name="plus" size={20} color={Color.violet} />
            <Text style={[edStyles.lab, styles.flex]}>Add a package</Text>
          </Pressable>
        </List>

        <View style={styles.sec}>
          <Text style={styles.secText}>MY REELS · {ed.reels.length} OF 6</Text>
          <Text style={edStyles.meta}>First 3 show on your card</Text>
        </View>
        <View style={styles.grid}>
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

        <SecButton label="Preview my page" icon="user" onPress={() => router.push(demo ? '/editor/L' : '/editor/me')} style={{ marginTop: 22 }} />
      </ScrollView>
    </View>
  );
}

/** A row with the label on top (meta) and the value under it (prototype About / Packages rows). */
function KvRow({ k, v, first, error, onPress }: { k: string; v: string; first?: boolean; error?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={k} onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.rowPressed, error && styles.rowError]}>
      <View style={styles.flex}>
        <Text style={edStyles.meta}>{k}</Text>
        <Text style={[edStyles.lab, { marginTop: 2 }]}>{v}</Text>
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
      if (demo || !t || !session) return toast(`${k} updated`);
      const { error } = await supabase.from('profiles').update({ name: t }).eq('id', session.user.id);
      if (error) return toast('Couldn’t save your name · try again', undefined, false);
      await reloadProfile();
    } else {
      setEd((s) => ({ page: { ...s.page, [k]: t } }), (m) => toast(m, undefined, false));
    }
    toast(`${k} updated`);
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

/* prototype edPkg / edPkgSave / edPkgDel */
function PackageSheet({ i }: { i: number }) {
  const { closeSheet, toast } = useOverlay();
  const x: Package = i >= 0 ? getEd().pk[i] : ['Custom', '≤ 30 s · 1 round', 40];
  const [name, setName] = useState(x[0]);
  const [detail, setDetail] = useState(x[1]);
  const [price, setPrice] = useState(String(x[2]));

  function save() {
    const next: Package = [name.trim() || 'Custom', detail.trim(), parseMoney(price, x[2])];
    setEd((s) => ({ pk: i >= 0 ? s.pk.map((p, j) => (j === i ? next : p)) : [...s.pk, next] }), (m) => toast(m, undefined, false));
    closeSheet();
    toast(i >= 0 ? 'Package updated' : 'Package added');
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
      <Text style={styles.lbl}>LENGTH AND ROUNDS</Text>
      <TextInput value={detail} onChangeText={setDetail} accessibilityLabel="Length and rounds" selectionColor={Color.violet} keyboardAppearance="dark" style={styles.field} />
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
            toast('Moved to first');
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
