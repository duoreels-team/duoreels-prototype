/**
 * Draws a legal document (src/legal/content.ts, built from legal/*.md by `npm run build:legal`):
 * title Geist Bold 28, headings Bold 20 / 16, body 16 on 24, bullet and numbered lists, bold,
 * violet links (open in the browser; "privacy" / "terms" open the other in-app page),
 * tables that scroll sideways when wide, and thin rules.
 */
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Fragment } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Color, Font, themed } from '@/constants/brand';
import type { LegalBlock, LegalSpan } from '@/legal/types';

export function openLegalLink(href: string) {
  if (href.startsWith('mailto:')) {
    Linking.openURL(href).catch(() => {});
    return;
  }
  if (/^https?:/.test(href)) {
    WebBrowser.openBrowserAsync(href).catch(() => {});
    return;
  }
  const key = href.replace(/^\/?(legal\/)?/, '').replace(/\/$/, '');
  if (key === 'privacy') router.push('/legal/privacy');
  else if (key === 'terms') router.push('/legal/terms');
}

function Spans({ spans }: { spans: LegalSpan[] }) {
  return (
    <>
      {spans.map((sp, i) => (
        <Text
          key={i}
          style={[sp.b && styles.bold, sp.href && styles.link]}
          onPress={sp.href ? () => openLegalLink(sp.href!) : undefined}
          accessibilityRole={sp.href ? 'link' : undefined}>
          {sp.s}
        </Text>
      ))}
    </>
  );
}

const plain = (spans: LegalSpan[]) => spans.map((s) => s.s).join('');

/** Column widths for a table: by the longest cell, between 120 and 280. */
function columnWidths(head: LegalSpan[][], rows: LegalSpan[][][]) {
  return head.map((h, c) => {
    const longest = Math.max(plain(h).length, ...rows.map((r) => plain(r[c] ?? []).length));
    return Math.round(Math.min(280, Math.max(120, longest * 7.5 + 28)));
  });
}

function Table({ head, rows }: { head: LegalSpan[][]; rows: LegalSpan[][][] }) {
  const widths = columnWidths(head, rows);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tableWrap} contentContainerStyle={styles.tableContent}>
      <View>
        <View style={styles.tr}>
          {head.map((cell, c) => (
            <Text key={c} style={[styles.cell, styles.th, { width: widths[c] }]}>
              <Spans spans={cell} />
            </Text>
          ))}
        </View>
        {rows.map((row, r) => (
          <View key={r} style={[styles.tr, styles.trLine]}>
            {head.map((_, c) => (
              <Text key={c} style={[styles.cell, c === 0 && styles.firstCol, { width: widths[c] }]}>
                <Spans spans={row[c] ?? []} />
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export function LegalDoc({ blocks }: { blocks: LegalBlock[] }) {
  return (
    <View>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h1':
            return (
              <Text key={i} style={styles.h1} accessibilityRole="header">
                <Spans spans={b.text} />
              </Text>
            );
          case 'h2':
          case 'h3':
            return (
              <Text key={i} style={b.t === 'h2' ? styles.h2 : styles.h3} accessibilityRole="header">
                <Spans spans={b.text} />
              </Text>
            );
          case 'p':
            return (
              <Text key={i} style={styles.p}>
                <Spans spans={b.text} />
              </Text>
            );
          case 'ul':
          case 'ol':
            return (
              <View key={i} style={styles.list}>
                {b.items.map((item, n) => (
                  <View key={n} style={styles.li}>
                    <Text style={[styles.body, styles.marker]}>{b.t === 'ol' ? `${(b.start ?? 1) + n}.` : '•'}</Text>
                    <Text style={[styles.body, styles.liText]}>
                      <Spans spans={item} />
                    </Text>
                  </View>
                ))}
              </View>
            );
          case 'table':
            return <Table key={i} head={b.head} rows={b.rows} />;
          case 'hr':
            return <View key={i} style={styles.hr} />;
          default:
            return <Fragment key={i} />;
        }
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  h1: { fontFamily: Font.bold, fontSize: 28, lineHeight: 34, color: Color.white, marginBottom: 16 },
  h2: { fontFamily: Font.bold, fontSize: 20, lineHeight: 26, color: Color.white, marginTop: 24, marginBottom: 10 },
  h3: { fontFamily: Font.bold, fontSize: 16, lineHeight: 22, color: Color.white, marginTop: 16, marginBottom: 8 },
  body: { fontFamily: Font.regular, fontSize: 16, lineHeight: 24, color: Color.text2 },
  p: { fontFamily: Font.regular, fontSize: 16, lineHeight: 24, color: Color.text2, marginBottom: 14 },
  bold: { fontFamily: Font.semibold, color: Color.white },
  link: { color: Color.violet },
  list: { marginBottom: 14, gap: 6 },
  li: { flexDirection: 'row' },
  marker: { width: 24, color: Color.meta },
  liText: { flex: 1 },
  tableWrap: { marginTop: 2, marginBottom: 18, borderRadius: 12, backgroundColor: Color.surface },
  tableContent: { flexGrow: 1 },
  tr: { flexDirection: 'row' },
  trLine: { borderTopWidth: 1, borderTopColor: '#2A2A2E' },
  cell: { fontFamily: Font.regular, fontSize: 15, lineHeight: 21, color: Color.text2, paddingVertical: 10, paddingHorizontal: 14 },
  th: { fontFamily: Font.semibold, color: Color.white },
  firstCol: { color: Color.white },
  hr: { height: 1, backgroundColor: '#2A2A2E', marginVertical: 24 },
}));
