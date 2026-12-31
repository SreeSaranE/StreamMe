import { Ionicons } from '@expo/vector-icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PLAYBACK_SPEEDS } from '@shared/preferences';
import type { PlaybackSpeed, SubtitleTrack } from '@shared/types';
import { usePreferences } from '@/context/PreferencesContext';
import type { AudioChoice } from './types';

export type PlayerPicker = 'speed' | 'subtitles' | 'audio';

const PICKER_TITLES: Record<PlayerPicker, string> = {
  speed: 'Playback speed',
  subtitles: 'Subtitles',
  audio: 'Audio',
};

interface TracksModalProps {
  picker: PlayerPicker | null;
  audioChoices: AudioChoice[];
  selectedAudioKey: string;
  availableSubtitles: SubtitleTrack[];
  selectedSubId: string | null;
  speed: PlaybackSpeed;
  onSelectAudio: (choice: AudioChoice) => void;
  onSelectSubtitle: (id: string | null) => void;
  onSelectSpeed: (speed: PlaybackSpeed) => void;
  onClose: () => void;
}

export function TracksModal({
  picker,
  audioChoices,
  selectedAudioKey,
  availableSubtitles,
  selectedSubId,
  speed,
  onSelectAudio,
  onSelectSubtitle,
  onSelectSpeed,
  onClose,
}: TracksModalProps) {
  const { colors } = usePreferences();

  return (
    <Modal
      visible={picker !== null}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={[
            styles.sheet,
            { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.text }]}>
              {picker ? PICKER_TITLES[picker] : ''}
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

          <ScrollView contentContainerStyle={styles.body}>
            {picker === 'speed' ? (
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
            ) : picker === 'subtitles' ? (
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
                  return (
                    <Pressable
                      key={sub.id}
                      onPress={() => onSelectSubtitle(sub.id)}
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
                        {sub.label}
                      </Text>
                      {active ? (
                        <Ionicons name="checkmark" size={18} color={colors.text} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : picker === 'audio' ? (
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
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '80%',
    borderRadius: 6,
    borderWidth: 1,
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
    paddingHorizontal: 10,
    paddingBottom: 4,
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
});
