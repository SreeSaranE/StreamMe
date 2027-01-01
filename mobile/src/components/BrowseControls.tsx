import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BrowseFilter, BrowseSort } from '@shared/catalog';
import { usePreferences } from '@/context/PreferencesContext';

interface BrowseControlsProps {
  sort: BrowseSort;
  filter: BrowseFilter;
  onSortChange: (sort: BrowseSort) => void;
  onFilterChange: (filter: BrowseFilter) => void;
}

const SORT_OPTIONS: Array<{ value: BrowseSort; label: string }> = [
  { value: 'title', label: 'A–Z' },
  { value: 'recent', label: 'Recently Added' },
  { value: 'year', label: 'Year' },
];

export function BrowseControls({
  sort,
  filter,
  onSortChange,
  onFilterChange,
}: BrowseControlsProps) {
  const { colors } = usePreferences();
  const unwatchedOnly = filter === 'unwatched';

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.segmented,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        {SORT_OPTIONS.map((opt) => {
          const active = sort === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSortChange(opt.value)}
              style={[
                styles.segBtn,
                active ? { backgroundColor: colors.invBg } : null,
              ]}
            >
              <Text
                style={[styles.segText, { color: active ? colors.invFg : colors.text }]}
                numberOfLines={1}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: unwatchedOnly }}
        onPress={() => onFilterChange(unwatchedOnly ? 'all' : 'unwatched')}
        style={[
          styles.chip,
          unwatchedOnly
            ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
            : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
        ]}
      >
        <Text style={[styles.chipText, { color: unwatchedOnly ? colors.invFg : colors.text }]}>
          Unwatched
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
  },
  segBtn: {
    height: 32,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 12,
    fontWeight: '500',
  },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
