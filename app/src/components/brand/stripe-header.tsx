/**
 * The one stripe header (prototype .mk-blinds, 2c64f23) behind the masthead on Projects,
 * Marketplace, Messages and the editor home: #2B2150 stripes (#14284A in the editor view) 37 pt wide with a 40 pt gap,
 * leaning top-left to bottom-right 25° from vertical (CSS repeating-linear-gradient(65deg …)),
 * at 62% opacity, solid down to 150 pt and fading out by 240 pt.
 * It sits behind the content at the top of the ScrollView and scrolls away with it.
 *
 * Drawn as parallelograms with one vertical gradient fill (no SVG mask, which
 * Expo Go doesn't draw reliably).
 */
import { LinearGradient as Fade } from 'expo-linear-gradient';
import { useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Polygon, Stop } from 'react-native-svg';

import { Color } from '@/constants/brand';

export const STRIPE_HEIGHT = 240;
const LEAN = (25 * Math.PI) / 180; // from vertical
const WIDTH = 37 / Math.cos(LEAN); // 37 pt measured across the stripe
const PERIOD = 77 / Math.cos(LEAN); // 37 stripe + 40 gap, across

/**
 * soft (Me): on top of the stripes' own fade, a gradient into the page colour over their
 * lower part, so there's no visible line where the stripes end.
 */
export function StripeHeader({ height = STRIPE_HEIGHT, soft }: { height?: number; soft?: boolean }) {
  const { width } = useWindowDimensions();
  const INK = Color.stripe;
  const shift = height * Math.tan(LEAN); // how far a stripe moves right from top to bottom
  const stripes: string[] = [];
  for (let x = -shift - PERIOD; x < width + PERIOD; x += PERIOD) {
    stripes.push(`${x.toFixed(1)},0 ${(x + WIDTH).toFixed(1)},0 ${(x + WIDTH + shift).toFixed(1)},${height} ${(x + shift).toFixed(1)},${height}`);
  }
  const svg = (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <LinearGradient id="stripeFade" x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={INK} stopOpacity={0.62} />
          <Stop offset={150 / 240} stopColor={INK} stopOpacity={0.62} />
          <Stop offset="1" stopColor={INK} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {stripes.map((pts) => (
        <Polygon key={pts} points={pts} fill="url(#stripeFade)" />
      ))}
    </Svg>
  );
  if (!soft) return svg;
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width, height: height + 40 }} pointerEvents="none">
      {svg}
      <Fade colors={[`${Color.black}00`, Color.black]} locations={[0, 1]} style={{ position: 'absolute', left: 0, right: 0, top: height * 0.45, height: height * 0.55 + 40 }} />
    </View>
  );
}
