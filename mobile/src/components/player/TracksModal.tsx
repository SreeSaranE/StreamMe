import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SUBTITLE_SEARCH_LANGUAGES } from '@shared/api-core';
import { PLAYBACK_SPEEDS } from '@shared/preferences';
import type {
  OnlineSubtitleCandidate,
  PlaybackSpeed,
  SubtitleTrack,
} from '@shared/types';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { usePreferences } from '@/context/PreferencesContext';
import type { AudioChoice } from './types';

export type PlayerPicker = 'speed' | 'subtitles' | 'audio';

const PICKER_TITLES: Record<PlayerPicker, string> = {
  speed: 'Playback speed',
  subtitles: 'Subtitles',
  audio: 'Audio',
};

function formatProviderName(provider?: SubtitleTrack['provider']): string {
  if (provider === 'opensubtitles') return 'OpenSubtitles';
  if (provider === 'subdl') return 'SubDL';
  return 'Online';
}

interface TracksModalProps {
  movieId: string;
  picker: PlayerPicker | null;
  audioChoices: AudioChoice[];
  selectedAudioKey: string;
  availableSubtitles: SubtitleTrack[];
  selectedSubId: string | null;
  speed: PlaybackSpeed;
  isOffline?: boolean;
  searchLang?: string;
  searchingSubtitles?: boolean;
  autoFetchingSubtitles?: boolean;
  downloadingSubId?: string | null;
  onlineCandidates?: OnlineSubtitleCandidate[];
  onlineConfigured?: boolean | null;
  onlineSearched?: boolean;
  onlineError?: string;
  onSelectAudio: (choice: AudioChoice) => void;
  onSelectSubtitle: (id: string | null) => void;
  onSelectSpeed: (speed: PlaybackSpeed) => void;
  onSearchLangChange?: (lang: string) => void;
  onSearchOnline?: (lang?: string, query?: string) => void;
  onDownloadOnline?: (candidate: OnlineSubtitleCandidate) => void;
  onDeleteOnline?: (track: SubtitleTrack) => void;
  onClose: () => void;
}

export function TracksModal({
  movieId,
  picker,
  audioChoices,
  selectedAudioKey,
  availableSubtitles,
  selectedSubId,
  speed,
  isOffline = false,
  searchLang = 'en',
  searchingSubtitles = false,
  autoFetchingSubtitles = false,
  downloadingSubId = null,
  onlineCandidates = [],
  onlineConfigured = null,
  onlineSearched = false,
  onlineError = '',
  onSelectAudio,
  onSelectSubtitle,
  onSelectSpeed,
  onSearchLangChange,
  onSearchOnline,
  onDownloadOnline,
  onDeleteOnline,
  onClose,
}: TracksModalProps) {
  const { colors } = usePreferences();
  const [customQuery, setCustomQuery] = useState('');
  const [renderedPicker, setRenderedPicker] = useState<PlayerPicker | null>(picker);

  useEffect(() => {
    setCustomQuery('');
  }, [movieId]);

  useEffect(() => {
    if (picker !== null) {
      setRenderedPicker(picker);
    }
  }, [picker]);

  const activePicker = picker ?? renderedPicker;

  return (
    <BottomSheetModal
      visible={picker !== null}
      onClose={onClose}
      onDismissed={() => setRenderedPicker(null)}
      backdropAccessibilityLabel="Close menu"
      sheetStyle={[
        styles.sheet,
        { backgroundColor: colors.surface, borderColor: colors.borderStrong },
      ]}
    >
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>
          {activePicker ? PICKER_TITLES[activePicker] : ''}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          hitSlop={8}
          onPress={onClose}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={20} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {activePicker === 'speed' ? (
              <View style={styles.speedRow}>
                {PLAYBACK_SPEEDS.map((spd) => {
                  const active = spd === speed;
                  return (
                    <Pressable
                      key={spd}
                      onPress={() => onSelectSpeed(spd)}
                      style={[
                        styles.speedPill,
                        active
                          ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
                          : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
                      ]}
                    >
                      <Text
                        style={[
                          styles.speedText,
                          { color: active ? colors.invFg : colors.text, fontWeight: active ? '600' : '400' },
                        ]}
                      >
                        {spd}x
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : activePicker === 'subtitles' ? (
              <View style={styles.section}>
                <Pressable
                  onPress={() => onSelectSubtitle(null)}
                  style={[
                    styles.option,
                    selectedSubId === null ? { backgroundColor: colors.active } : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: colors.text, fontWeight: selectedSubId === null ? '600' : '400' },
                    ]}
                  >
                    Off
                  </Text>
                  {selectedSubId === null ? (
                    <Ionicons name="checkmark" size={18} color={colors.text} />
                  ) : null}
                </Pressable>

                {availableSubtitles.map((sub) => {
                  const active = selectedSubId === sub.id;
                  const isOnline = sub.source === 'online';
                  const subMeta = isOnline
                    ? [formatProviderName(sub.provider), sub.releaseName].filter(Boolean).join(' · ')
                    : '';
                  return (
                    <View
                      key={sub.id}
                      style={[
                        styles.subRow,
                        active ? { backgroundColor: colors.active } : null,
                      ]}
                    >
                      <Pressable
                        onPress={() => onSelectSubtitle(sub.id)}
                        style={styles.subMain}
                      >
                        <View style={styles.subBody}>
                          <Text
                            style={[
                              styles.optionText,
                              { color: colors.text, fontWeight: active ? '600' : '400' },
                            ]}
                            numberOfLines={1}
                          >
                            {sub.label}
                          </Text>
                          {subMeta ? (
                            <Text
                              style={[styles.subMeta, { color: colors.muted }]}
                              numberOfLines={1}
                            >
                              {subMeta}
                            </Text>
                          ) : null}
                        </View>
                        {active ? (
                          <Ionicons name="checkmark" size={18} color={colors.text} />
                        ) : null}
                      </Pressable>
                      {isOnline && onDeleteOnline ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${sub.label} subtitle`}
                          hitSlop={6}
                          onPress={() => onDeleteOnline(sub)}
                          style={styles.deleteBtn}
                        >
                          <Ionicons name="trash-outline" size={16} color={colors.muted} />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}

                {autoFetchingSubtitles ? (
                  <View style={styles.statusRow}>
                    <ActivityIndicator size="small" color={colors.muted} />
                    <Text style={[styles.statusText, { color: colors.muted }]}>
                      Checking online subtitles…
                    </Text>
                  </View>
                ) : null}

                {!isOffline && onSearchOnline ? (
                  <View style={[styles.onlineSection, { borderTopColor: colors.border }]}>
                    <Text style={[styles.sectionLabel, { color: colors.muted }]}>
                      Online subtitles
                    </Text>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.langRow}
                    >
                      {SUBTITLE_SEARCH_LANGUAGES.map((item) => {
                        const active = searchLang === item.code;
                        return (
                          <Pressable
                            key={item.code}
                            onPress={() => onSearchLangChange?.(item.code)}
                            style={[
                              styles.langChip,
                              active
                                ? { backgroundColor: colors.invBg, borderColor: colors.invBg }
                                : { backgroundColor: 'transparent', borderColor: colors.borderStrong },
                            ]}
                          >
                            <Text
                              style={[
                                styles.langChipText,
                                {
                                  color: active ? colors.invFg : colors.text,
                                  fontWeight: active ? '600' : '500',
                                },
                              ]}
                            >
                              {item.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <View style={styles.searchRow}>
                      <TextInput
                        value={customQuery}
                        onChangeText={setCustomQuery}
                        placeholder="Custom title (optional)"
                        placeholderTextColor={colors.muted}
                        returnKeyType="search"
                        onSubmitEditing={() => onSearchOnline(searchLang, customQuery)}
                        style={[
                          styles.queryInput,
                          {
                            color: colors.text,
                            borderColor: colors.borderStrong,
                            backgroundColor: colors.bg,
                          },
                        ]}
                      />
                      <Pressable
                        disabled={searchingSubtitles}
                        onPress={() => onSearchOnline(searchLang, customQuery)}
                        style={[
                          styles.searchBtn,
                          {
                            backgroundColor: colors.invBg,
                            borderColor: colors.invBg,
                            opacity: searchingSubtitles ? 0.65 : 1,
                          },
                        ]}
                      >
                        {searchingSubtitles ? (
                          <ActivityIndicator size="small" color={colors.invFg} />
                        ) : (
                          <Text style={[styles.searchBtnText, { color: colors.invFg }]}>
                            Search
                          </Text>
                        )}
                      </Pressable>
                    </View>

                    {onlineError ? (
                      <Text style={[styles.errorText, { color: colors.danger }]}>
                        {onlineError}
                      </Text>
                    ) : null}

                    {onlineConfigured === false ? (
                      <Text style={[styles.hintText, { color: colors.muted }]}>
                        Online subtitle provider is not configured. Add SUBDL_API_KEY in Supabase Edge Function secrets.
                      </Text>
                    ) : null}

                    {onlineSearched &&
                    onlineConfigured !== false &&
                    onlineCandidates.length === 0 &&
                    !searchingSubtitles &&
                    !onlineError ? (
                      <Text style={[styles.hintText, { color: colors.muted }]}>
                        No matching subtitles found. Try another language or custom title.
                      </Text>
                    ) : null}

                    {onlineCandidates.length > 0 ? (
                      <View style={styles.candidateList}>
                        {onlineCandidates.map((cand) => {
                          const key = `${cand.provider}:${cand.providerSubId}`;
                          const isDownloading = downloadingSubId === key;
                          const meta = [
                            cand.label,
                            formatProviderName(cand.provider),
                            cand.format.toUpperCase(),
                          ]
                            .filter(Boolean)
                            .join(' · ');
                          return (
                            <Pressable
                              key={key}
                              disabled={Boolean(downloadingSubId)}
                              onPress={() => onDownloadOnline?.(cand)}
                              style={[
                                styles.candidateRow,
                                {
                                  borderColor: colors.border,
                                  opacity: downloadingSubId && !isDownloading ? 0.55 : 1,
                                },
                              ]}
                            >
                              <View style={styles.candidateBody}>
                                <Text
                                  style={[styles.candidateTitle, { color: colors.text }]}
                                  numberOfLines={2}
                                >
                                  {cand.releaseName}
                                </Text>
                                <Text
                                  style={[styles.candidateMeta, { color: colors.muted }]}
                                  numberOfLines={1}
                                >
                                  {meta}
                                </Text>
                              </View>
                              {isDownloading ? (
                                <ActivityIndicator size="small" color={colors.text} />
                              ) : (
                                <Ionicons
                                  name="cloud-download-outline"
                                  size={18}
                                  color={colors.text}
                                />
                              )}
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : activePicker === 'audio' ? (
              <View style={styles.section}>
                {audioChoices.map((choice) => {
                  const active = choice.key === selectedAudioKey;
                  return (
                    <Pressable
                      key={choice.key}
                      onPress={() => onSelectAudio(choice)}
                      style={[
                        styles.option,
                        active ? { backgroundColor: colors.active } : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          { color: colors.text, fontWeight: active ? '600' : '400' },
                        ]}
                      >
                        {choice.label}
                      </Text>
                      {active ? (
                        <Ionicons name="checkmark" size={18} color={colors.text} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </ScrollView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 12,
    gap: 12,
  },
  section: {
    gap: 4,
  },
  speedRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 4,
  },
  speedPill: {
    flex: 1,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedText: {
    fontSize: 13,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 6,
  },
  optionText: {
    fontSize: 14,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 6,
    paddingRight: 4,
  },
  subMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 0,
  },
  subBody: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  subMeta: {
    fontSize: 11,
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  statusText: {
    fontSize: 12,
  },
  onlineSection: {
    marginTop: 8,
    paddingTop: 12,
    paddingHorizontal: 4,
    borderTopWidth: 1,
    gap: 10,
  },
  langRow: {
    gap: 6,
  },
  langChip: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langChipText: {
    fontSize: 11,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  queryInput: {
    flex: 1,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    fontSize: 13,
  },
  searchBtn: {
    minWidth: 74,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12,
    lineHeight: 16,
  },
  hintText: {
    fontSize: 12,
    lineHeight: 17,
  },
  candidateList: {
    gap: 6,
  },
  candidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 6,
    borderWidth: 1,
  },
  candidateBody: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  candidateTitle: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
  },
  candidateMeta: {
    fontSize: 11,
  },
});
