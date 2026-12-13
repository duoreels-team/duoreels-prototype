/**
 * Bottom sheet + toast, like the prototype's #sheet-host and #toast-host.
 * They sit above every screen (and the tab bar).
 */
import { BlurView } from 'expo-blur';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren, type ReactNode, type RefObject } from 'react';
import { BackHandler, PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type HostInstance, type ScrollViewInstance } from 'react-native';
import { GestureDetector, ScrollView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, Keyframe, useAnimatedKeyboard, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/brand/icons';
import { Color, Font, themed } from '@/constants/brand';

const ease = Easing.bezier(0.2, 0.8, 0.2, 1);

type Toast = { id: number; text: string; undo?: () => void; icon: boolean; ms: number; label: string };

type OverlayValue = {
  openSheet: (content: ReactNode) => void;
  closeSheet: () => void;
  /** ms: how long it stays (default 2.8 s; 5 s for a delete you can undo). label: the button's word (default "Undo"). */
  toast: (text: string, undo?: () => void, icon?: boolean, ms?: number, label?: string) => void;
  /** Top banner (prototype #banner): slides down, tap it to open what it's about. */
  banner: (content: ReactNode, onTap: () => void) => void;
  /** Scroll the open sheet so this row sits near its top. */
  scrollSheetTo: (target: HostInstance | null) => void;
};

const OverlayContext = createContext<OverlayValue | null>(null);

export function useOverlay() {
  const value = useContext(OverlayContext);
  if (!value) throw new Error('useOverlay must be used inside <OverlayProvider>');
  return value;
}

export function OverlayProvider({ children }: PropsWithChildren) {
  const [sheet, setSheet] = useState<ReactNode>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toastItem, setToastItem] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [bannerItem, setBannerItem] = useState<{ id: number; content: ReactNode; onTap: () => void } | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sheetScroll = useRef<ScrollViewInstance>(null);
  const sheetOffset = useRef(0);

  const openSheet = useCallback((content: ReactNode) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setSheet(content);
    setSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setSheet(null), 450);
  }, []);

  const toast = useCallback((text: string, undo?: () => void, icon = true, ms = undo ? 2800 : 1800, label = 'Undo') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastItem({ id: Date.now(), text, undo, icon, ms, label });
    toastTimer.current = setTimeout(() => setToastItem(null), ms + 360);
  }, []);

  const banner = useCallback((content: ReactNode, onTap: () => void) => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    setBannerItem({ id: Date.now(), content, onTap });
    bannerTimer.current = setTimeout(() => setBannerItem(null), 4200);
  }, []);

  useEffect(() => {
    if (!sheetOpen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSheet();
      return true;
    });
    return () => sub.remove();
  }, [sheetOpen, closeSheet]);

  const scrollSheetTo = useCallback((target: HostInstance | null) => {
    const sv = sheetScroll.current;
    if (!target || !sv) return;
    // Both are inside the sliding panel, so the gap between them is right even mid-slide.
    target.measureInWindow((_x, y) => {
      sv.measureInWindow((_sx, sy) => {
        sv.scrollTo({ y: Math.max(0, sheetOffset.current + y - sy - 24), animated: true });
      });
    });
  }, []);

  const value = useMemo(() => ({ openSheet, closeSheet, toast, banner, scrollSheetTo }), [openSheet, closeSheet, toast, banner, scrollSheetTo]);

  return (
    <OverlayContext.Provider value={value}>
      {children}
      <SheetHost open={sheetOpen} onClose={closeSheet} scrollRef={sheetScroll} onOffset={(y) => (sheetOffset.current = y)}>
        {sheet}
      </SheetHost>
      {bannerItem && (
        <BannerView
          key={bannerItem.id}
          onTap={() => {
            setBannerItem(null);
            bannerItem.onTap();
          }}>
          {bannerItem.content}
        </BannerView>
      )}
      {toastItem && (
        <ToastView
          key={toastItem.id}
          item={toastItem}
          onUndo={() => {
            toastItem.undo?.();
            setToastItem(null);
          }}
        />
      )}
    </OverlayContext.Provider>
  );
}

/** The grab handle's height (9 + 5 + 4). */
const GRAB_H = 18;
/** Half-screen stop, as a share of the window. */
const HALF = 0.5;

/**
 * The one bottom sheet every screen uses. Its look is unchanged; it can now be dragged
 * (like a WeChat mini-program half sheet):
 *  • a sheet whose content fits in half the screen keeps its own height; drag down to close;
 *  • a taller one opens at half the screen: drag up for full screen (then its content
 *    scrolls), drag down to go back to half, and down again to close.
 */
function SheetHost({
  open,
  onClose,
  scrollRef,
  onOffset,
  children,
}: PropsWithChildren<{ open: boolean; onClose: () => void; scrollRef: RefObject<ScrollViewInstance | null>; onOffset: (y: number) => void }>) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const progress = useSharedValue(0);
  const keyboard = useAnimatedKeyboard();
  const padBottom = Math.max(30, insets.bottom + 8);

  // Heights on the UI thread: what the content wants, the stop it's at, what it shows now.
  const natural = useSharedValue(0);
  const level = useSharedValue(0); // 0 = half (or its own height), 1 = full
  const h = useSharedValue(0);
  const start = useSharedValue(0);
  const anchor = useSharedValue<number | null>(null);
  const scrollY = useSharedValue(0);
  const [canScroll, setCanScroll] = useState(true);
  // iOS rubber-band at the bottom of a long list (like Mail or Notes). Off while the list is at
  // its top, so pulling down there still moves the sheet instead of stretching the list.
  const [bouncy, setBouncy] = useState(false);
  const halfH = win.height * HALF;
  const fullH = win.height - insets.top - 12;

  useEffect(() => {
    progress.set(withTiming(open ? 1 : 0, { duration: open ? 450 : 350, easing: ease }));
  }, [open, progress]);

  // New content: start at the low stop again.
  useEffect(() => {
    level.set(0);
    scrollY.set(0);
    if (!children) {
      // Closed: the next sheet measures itself from scratch.
      h.set(0);
      natural.set(0);
    }
  }, [children, level, scrollY, h, natural]);

  const stops = (n: number) => {
    'worklet';
    return { lo: Math.min(n, halfH), hi: Math.min(n, fullH) };
  };
  const syncScroll = (lv: number, n: number) => {
    'worklet';
    // At half, a drag moves the sheet; at full (or when it all fits) the content scrolls.
    scheduleOnRN(setCanScroll, lv === 1 || n <= halfH);
  };

  function onContent(contentH: number) {
    const n = Math.round(contentH + GRAB_H + padBottom);
    const first = natural.get() === 0 || h.get() === 0;
    natural.set(n);
    const { lo, hi } = stops(n);
    const target = level.get() ? hi : lo;
    h.set(first ? target : withTiming(target, { duration: 250, easing: ease }));
    setCanScroll(level.get() === 1 || n <= halfH);
  }

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-14, 14],
    onBegin: () => {
      'worklet';
      start.set(h.get());
      anchor.set(null);
    },
    onUpdate: (e) => {
      'worklet';
      const { hi } = stops(natural.get());
      // Full screen with the content scrolled: let it scroll; follow once it's back at the top.
      if (level.get() === 1 && anchor.get() === null) {
        if (scrollY.get() > 0 || e.translationY < 0) return;
        anchor.set(e.translationY);
      }
      const dy = e.translationY - (anchor.get() ?? 0);
      const next = start.get() - dy;
      // A little give past the top stop.
      h.set(next > hi ? hi + (next - hi) * 0.15 : Math.max(0, next));
    },
    onDeactivate: (e) => {
      'worklet';
      if (level.get() === 1 && anchor.get() === null) return; // it was a scroll
      const { lo, hi } = stops(natural.get());
      const v = e.velocityY;
      const cur = h.get();
      if (cur < lo * 0.6 || (v > 1100 && cur <= lo + 4)) {
        scheduleOnRN(onClose);
        return;
      }
      let lv = 0;
      if (hi > lo + 4) lv = cur - v * 0.15 > (lo + hi) / 2 ? 1 : 0;
      level.set(lv);
      h.set(withSpring(lv ? hi : lo, { damping: 26, stiffness: 260, mass: 0.9 }));
      syncScroll(lv, natural.get());
    },
  });

  const backdrop = useAnimatedStyle(() => ({ opacity: progress.get() }));
  // Slides up from the bottom, and sits on top of the keyboard when one is open (never
  // taller than the room left above it).
  const panel = useAnimatedStyle(() => {
    const room = win.height - keyboard.height.get() - insets.top - 12;
    const shown = h.get() > 0 ? Math.min(h.get(), room) : undefined;
    return {
      height: shown,
      transform: [{ translateY: (1 - progress.get()) * ((shown ?? 600) + 40) - keyboard.height.get() }],
    };
  });

  if (!children) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdrop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: padBottom },
            // Web on a big screen: a centred panel, not a strip across the whole window.
            Platform.OS === 'web' && win.width >= 720 && { left: (win.width - 600) / 2, right: (win.width - 600) / 2 },
            panel,
          ]}>
          <View style={styles.grab} />
          <ScrollView
            ref={scrollRef}
            simultaneousWith={pan}
            scrollEnabled={canScroll}
            onScroll={(e) => {
              const y = e.nativeEvent.contentOffset.y;
              scrollY.set(y);
              onOffset(y);
              if (y > 2 !== bouncy) setBouncy(y > 2);
            }}
            onContentSizeChange={(_w, ch) => onContent(ch)}
            scrollEventThrottle={16}
            style={styles.sbody}
            contentContainerStyle={styles.sbodyContent}
            bounces={bouncy}
            alwaysBounceVertical={false}
            keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

// 2c64f23: the notice drops from the top (under the status bar) and goes back up.
const toastIn = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: -90 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: ease },
}).duration(450);

const toastOut = new Keyframe({
  0: { opacity: 1, transform: [{ translateY: 0 }] },
  100: { opacity: 0, transform: [{ translateY: -90 }] },
}).duration(300);

function ToastView({ item, onUndo }: { item: Toast; onUndo: () => void }) {
  const insets = useSafeAreaInsets();
  const [out, setOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOut(true), item.ms);
    return () => clearTimeout(t);
  }, [item.ms]);
  // Swipe it up to get rid of it right away (it follows your finger; a short flick is enough).
  const dy = useSharedValue(0);
  const drag = useAnimatedStyle(() => ({ transform: [{ translateY: dy.get() }] }));
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderMove: (_, g) => dy.set(Math.min(8, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy < -12 || g.vy < -0.4) setOut(true);
        else dy.set(withSpring(0));
      },
      onPanResponderTerminate: () => dy.set(withSpring(0)),
    }),
  );
  if (out) return null;
  return (
    // Only the notice itself catches touches (tap or swipe up to close it); around it, taps
    // go straight through to the screen.
    <View style={[styles.toastHost, { top: insets.top + BAR_CLEAR }]} pointerEvents="box-none">
      <Animated.View entering={toastIn} exiting={toastOut} style={[styles.toastShadow, drag]} accessibilityLiveRegion="polite" {...pan.panHandlers}>
        {/* Tap the notice to dismiss it. */}
        <View style={styles.toast}>
          <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(44,44,50,0.55)' }]} />
          <Pressable accessibilityRole="button" accessibilityLabel={item.text} onPress={() => setOut(true)} style={StyleSheet.absoluteFill} />
          {item.icon && (
            <View style={[styles.check, { backgroundColor: Color.violet + '38' }]}>
              <Icon name="check" size={16} strokeWidth={2.6} color={Color.violet} />
            </View>
          )}
          <Text style={styles.toastText} pointerEvents="none">
            {item.text}
          </Text>
          {item.undo && (
            <Pressable accessibilityRole="button" onPress={onUndo} hitSlop={8} style={styles.undoBtn}>
              <Text style={styles.undo}>{item.label}</Text>
            </Pressable>
          )}
        </View>
      </Animated.View>
    </View>
  );
}

const bannerIn = new Keyframe({
  0: { transform: [{ translateY: -220 }] },
  100: { transform: [{ translateY: 0 }], easing: ease },
}).duration(500);
const bannerOut = new Keyframe({
  0: { transform: [{ translateY: 0 }] },
  100: { transform: [{ translateY: -220 }], easing: ease },
}).duration(500);

function BannerView({ children, onTap }: PropsWithChildren<{ onTap: () => void }>) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View entering={bannerIn} exiting={bannerOut} style={[styles.bannerHost, { top: insets.top + BAR_CLEAR }]}>
      <Pressable accessibilityRole="button" onPress={onTap} style={styles.banner}>
        <BlurView intensity={50} tint="dark" style={StyleSheet.absoluteFill} />
        {children}
      </Pressable>
    </Animated.View>
  );
}

/** A plain fade for content that appears inside a sheet. */
export const sheetFade = FadeIn.duration(200);

// Notices sit just below the screen's top bar (back, title, actions), like Uber's, so they
// never cover the buttons you're about to tap. Still near the top, where the eye looks.
const BAR_CLEAR = 62;

const styles = themed(() => StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Color.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  grab: {
    width: 38,
    height: 5,
    borderRadius: 5,
    backgroundColor: '#48484F',
    marginTop: 9,
    marginBottom: 4,
    alignSelf: 'center',
  },
  sbody: {
    flex: 1,
  },
  sbodyContent: {
    paddingTop: 6,
    paddingHorizontal: 16,
  },
  bannerHost: {
    position: 'absolute',
    left: 10,
    right: 10,
    zIndex: 85,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: 'rgba(36,36,40,0.78)',
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 12 },
  },
  // 2c6a4bd .toast: frosted glass (blur 30 + rgba(44,44,50,.55)), 22 radius, hairline border, 56+ high.
  toastHost: { position: 'absolute', left: 12, right: 12, zIndex: 90 },
  toastShadow: { borderRadius: 22, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 15, shadowOffset: { width: 0, height: 10 } },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  // A round icon in the accent colour (violet, or blue in the editor view) on a 22% tint.
  check: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  toastText: { flex: 1, minWidth: 0, paddingVertical: 6, fontFamily: Font.semibold, fontSize: 15, lineHeight: 20, color: Color.white },
  // Undo: plain text in the accent colour.
  undoBtn: { height: 32, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  undo: { fontFamily: Font.semibold, fontSize: 14, lineHeight: 18, color: Color.violet },
}));
