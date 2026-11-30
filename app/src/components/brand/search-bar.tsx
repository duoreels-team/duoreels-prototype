/**
 * One search bar everywhere (prototype sbar(), 2c64f23): a 48 pt Surface field with the
 * search icon, and, when the screen can filter, a 48 × 48 slanted filter chip with a
 * violet count badge.
 */
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { Chip } from '@/components/brand/bits';
import { Icon } from '@/components/brand/icons';
import { Color, Font, themed } from '@/constants/brand';

export function SearchBar({
  value,
  onChange,
  placeholder,
  onFilter,
  filterCount = 0,
  style,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  onFilter?: () => void;
  filterCount?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.row, style]}>
      <View style={styles.field}>
        <Icon name="search" size={18} color={Color.meta} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={Color.meta}
          selectionColor={Color.violet}
          keyboardAppearance="dark"
          returnKeyType="search"
          autoCorrect={false}
          style={styles.input}
        />
        {value.length > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange('')} hitSlop={10}>
            <Icon name="close" size={16} color={Color.meta} />
          </Pressable>
        )}
      </View>
      {onFilter && (
        <View>
          <Chip accessibilityLabel="Filter" icon="filter" iconSize={18} on={filterCount > 0} height={48} width={48} onPress={onFilter} />
          {filterCount > 0 && (
            <View style={styles.badge} pointerEvents="none">
              <Text style={styles.badgeText}>{filterCount}</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginTop: 16 },
  field: { flex: 1, height: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 8, backgroundColor: Color.surface },
  input: { flex: 1, minWidth: 0, fontFamily: Font.regular, fontSize: 15, color: Color.white },
  badge: { position: 'absolute', top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: Color.violet, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: Font.bold, fontSize: 14, lineHeight: 18, color: Color.black },
}));
