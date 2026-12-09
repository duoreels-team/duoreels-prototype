/**
 * The fill behind media shown whole (VideoFill in brand.ts): the same picture, enlarged to
 * cover the box and blurred, under a black dim. Put it first in the box, then the media on
 * top with contentFit="contain".
 */
import { Image, type ImageSource } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { VideoFill } from '@/constants/brand';

export function FitBackdrop({ source }: { source: ImageSource | string | number | null | undefined }) {
  if (!source) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={source} style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.15 }] }]} contentFit="cover" blurRadius={VideoFill.blur} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${VideoFill.dim})` }]} />
    </View>
  );
}
