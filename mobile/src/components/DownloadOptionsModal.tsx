import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatEpisodeCode, isEpisode } from '@shared/catalog';
import { resolveSubtitles } from '@shared/playback';
import type { Movie, SubtitleTrack } from '@shared/types';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { usePreferences } from '@/context/PreferencesContext';
import { fetchCachedSubtitles } from '@/lib/api';
import {
  estimateDownloadSize,
  formatBytes,
  getFreeDiskStorageBytes,
  STORAGE_SAFETY_BUFFER_BYTES,
  type DownloadSelection,
} from '@/lib/downloads';

interface DownloadOptionsModalProps {
  movie: Movie | null;
  initialSelection?: DownloadSelection;
  onConfirm: (movie: Movie, selection: DownloadSelection) => void;
  onClose: () => void;
}

export function DownloadOptionsModal({
  movie,
  initialSelection,
  onConfirm,
  onClose,
}: DownloadOptionsModalProps) {
  const { colors } = usePreferences();
  const [selectedAudioIds, setSelectedAudioIds] = useState<string[]>([]);
  const [selectedSubtitleIds, setSelectedSubtitleIds] = useState<string[]>([]);
  const [cachedOnlineSubs, setCachedOnlineSubs] = useState<SubtitleTrack[]>([]);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [renderedMovie, setRenderedMovie] = useState<Movie | null>(movie);

  useEffect(() => {
    if (movie !== null) {
      setRenderedMovie(movie);
    }
  }, [movie]);

  const activeMovie = movie ?? renderedMovie;

  const audioTracks = useMemo(() => activeMovie?.audio_tracks ?? [], [activeMovie]);
  const subtitles = useMemo(() => {
    const driveSubs = activeMovie ? resolveSubtitles(activeMovie) : [];
    const seen = new Set(driveSubs.map((s) => s.id));
    return [...driveSubs, ...cachedOnlineSubs.filter((s) => !seen.has(s.id))];
  }, [activeMovie, cachedOnlineSubs]);
  const initialSelectionRef = useRef(initialSelection);
  initialSelectionRef.current = initialSelection;
  const movieRef = useRef(movie);
  movieRef.current = movie;
  const movieId = movie?.drive_file_id ?? null;

  useEffect(() => {
    const currentMovie = movieRef.current;
    if (!movieId || !currentMovie) return;
    const init = initialSelectionRef.current;
    setSelectedAudioIds(init?.audioTrackIds ?? []);
    setCachedOnlineSubs([]);
    setSelectedSubtitleIds(
      init?.subtitleTrackIds ?? resolveSubtitles(currentMovie).map((s) => s.id),
    );
    let active = true;
    fetchCachedSubtitles(movieId)
      .then((online) => {
        if (!active || !online.length) return;
        setCachedOnlineSubs(online);
        if (!init) {
          setSelectedSubtitleIds((prev) => {
            const set = new Set(prev);
            for (const sub of online) set.add(sub.id);
            return [...set];
          });
        }
      })
      .catch(() => {});
    getFreeDiskStorageBytes()
      .then((bytes) => {
        if (active) setFreeBytes(bytes);
      })
      .catch(() => {
        if (active) setFreeBytes(null);
      });
    return () => {
      active = false;
    };
  }, [movieId]);

  const selection = useMemo<DownloadSelection>(
    () => ({ audioTrackIds: selectedAudioIds, subtitleTrackIds: selectedSubtitleIds }),
    [selectedAudioIds, selectedSubtitleIds],
  );

  const estimatedBytes = useMemo(
    () => (activeMovie ? estimateDownloadSize(activeMovie, selection) : 0),
    [activeMovie, selection],
  );

  const insufficientSpace =
    freeBytes !== null && estimatedBytes + STORAGE_SAFETY_BUFFER_BYTES > freeBytes;

  const toggleAudio = (id: string) => {
    setSelectedAudioIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSubtitle = (id: string) => {
    setSelectedSubtitleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const allSubsSelected =
    subtitles.length > 0 && subtitles.every((s) => selectedSubtitleIds.includes(s.id));

  const toggleAllSubtitles = () => {
    setSelectedSubtitleIds(allSubsSelected ? [] : subtitles.map((s) => s.id));
  };

  const itemTitle = activeMovie
    ? isEpisode(activeMovie) && activeMovie.series_name
      ? [
          activeMovie.series_name,
          formatEpisodeCode(activeMovie.season, activeMovie.episode),
          activeMovie.episode_title,
        ]
          .filter(Boolean)
          .join(' · ')
      : activeMovie.title
    : '';

  return (
    <BottomSheetModal
      visible={movie !== null}
      onClose={onClose}
      onDismissed={() => setRenderedMovie(null)}
      backdropAccessibilityLabel="Close download options"
      sheetStyle={[
        styles.sheet,
        { backgroundColor: colors.surface, borderColor: colors.borderStrong },
      ]}
    >
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>Download options</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close download options"
          hitSlop={8}
          onPress={onClose}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={20} color={colors.text} />
        </Pressable>
      </View>

      {activeMovie ? (
        <>
          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.itemMeta}>
              <Text style={[styles.itemTitle, { color: colors.text }]} numberOfLines={2}>
                {itemTitle}
              </Text>
              <Text style={[styles.muted, { color: colors.muted }]}>
                Video · {formatBytes(activeMovie.size || 0)}
              </Text>
            </View>

                <View style={styles.section}>
                  <Text style={[styles.sectionLabel, { color: colors.muted }]}>Audio tracks</Text>

                  <View
                    style={[
                      styles.optionRow,
                      styles.lockedRow,
                      { borderColor: colors.border, backgroundColor: colors.bg },
                    ]}
                  >
                    <Ionicons name="checkbox" size={18} color={colors.muted} />
                    <Text style={[styles.optionLabel, { color: colors.muted }]} numberOfLines={1}>
                      Default audio (included with video)
                    </Text>
                  </View>

                  {audioTracks.length > 0 ? (
                    audioTracks.map((track) => {
                      const checked = selectedAudioIds.includes(track.id);
                      return (
                        <Pressable
                          key={track.id}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked }}
                          onPress={() => toggleAudio(track.id)}
                          style={[
                            styles.optionRow,
                            {
                              borderColor: checked ? colors.borderStrong : colors.border,
                              backgroundColor: checked ? colors.active : 'transparent',
                            },
                          ]}
                        >
                          <Ionicons
                            name={checked ? 'checkbox' : 'square-outline'}
                            size={18}
                            color={checked ? colors.text : colors.muted}
                          />
                          <Text
                            style={[
                              styles.optionLabel,
                              { color: colors.text, fontWeight: checked ? '600' : '400' },
                            ]}
                            numberOfLines={1}
                          >
                            {track.label}
                          </Text>
                          <Text style={[styles.optionSize, { color: colors.muted }]}>
                            {formatBytes(track.size || 0)}
                          </Text>
                        </Pressable>
                      );
                    })
                  ) : (
                    <Text style={[styles.hint, { color: colors.muted }]}>
                      No additional audio tracks
                    </Text>
                  )}
                </View>

                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionLabel, { color: colors.muted }]}>Subtitles</Text>
                    {subtitles.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={toggleAllSubtitles}
                      >
                        <Text style={[styles.toggleAllText, { color: colors.text }]}>
                          {allSubsSelected ? 'None' : 'Select all'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {subtitles.length > 0 ? (
                    subtitles.map((sub) => {
                      const checked = selectedSubtitleIds.includes(sub.id);
                      return (
                        <Pressable
                          key={sub.id}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked }}
                          onPress={() => toggleSubtitle(sub.id)}
                          style={[
                            styles.optionRow,
                            {
                              borderColor: checked ? colors.borderStrong : colors.border,
                              backgroundColor: checked ? colors.active : 'transparent',
                            },
                          ]}
                        >
                          <Ionicons
                            name={checked ? 'checkbox' : 'square-outline'}
                            size={18}
                            color={checked ? colors.text : colors.muted}
                          />
                          <Text
                            style={[
                              styles.optionLabel,
                              { color: colors.text, fontWeight: checked ? '600' : '400' },
                            ]}
                            numberOfLines={1}
                          >
                            {sub.source === 'online' ? `${sub.label} (Online)` : sub.label}
                          </Text>
                        </Pressable>
                      );
                    })
                  ) : (
                    <Text style={[styles.hint, { color: colors.muted }]}>
                      No subtitles available
                    </Text>
                  )}
                </View>

                <View
                  style={[
                    styles.summaryBox,
                    { backgroundColor: colors.bg, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryLabel, { color: colors.muted }]}>
                      Estimated size
                    </Text>
                    <Text style={[styles.summaryValue, { color: colors.text }]}>
                      {formatBytes(estimatedBytes)}
                    </Text>
                  </View>
                  {freeBytes !== null ? (
                    <View style={styles.summaryRow}>
                      <Text style={[styles.summaryLabel, { color: colors.muted }]}>
                        Available space
                      </Text>
                      <Text
                        style={[
                          styles.summaryValue,
                          { color: insufficientSpace ? colors.danger : colors.text },
                        ]}
                      >
                        {formatBytes(freeBytes)}
                      </Text>
                    </View>
                  ) : null}
                  {insufficientSpace ? (
                    <Text style={[styles.warningText, { color: colors.danger }]}>
                      Not enough storage space. Free up space or deselect extra audio tracks.
                    </Text>
                  ) : null}
                </View>
              </ScrollView>

              <View style={[styles.footer, { borderTopColor: colors.border }]}>
                <Pressable
                  onPress={onClose}
                  style={[styles.footerBtn, { borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.footerBtnText, { color: colors.text }]}>Cancel</Text>
                </Pressable>
                <Pressable
                  disabled={insufficientSpace || !movie}
                  onPress={() => {
                    if (movie) onConfirm(movie, selection);
                  }}
                  style={[
                    styles.footerBtn,
                    {
                      backgroundColor: colors.invBg,
                      borderColor: colors.invBg,
                      opacity: insufficientSpace ? 0.5 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.footerBtnText, { color: colors.invFg, fontWeight: '600' }]}>
                    Download
                  </Text>
                </Pressable>
              </View>
            </>
          ) : null}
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
    padding: 16,
    gap: 16,
  },
  itemMeta: {
    gap: 2,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  muted: {
    fontSize: 12,
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  toggleAllText: {
    fontSize: 12,
    fontWeight: '500',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
  },
  lockedRow: {
    opacity: 0.85,
  },
  optionLabel: {
    flex: 1,
    fontSize: 13,
  },
  optionSize: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  hint: {
    fontSize: 12,
    paddingVertical: 2,
  },
  summaryBox: {
    borderRadius: 6,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    fontSize: 12,
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  warningText: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
  },
  footerBtn: {
    flex: 1,
    height: 38,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtnText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
