import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import type { Movie } from '@shared/types';
import { useDownloads } from '@/context/DownloadsContext';
import { useLibrary } from '@/context/LibraryContext';
import { usePreferences } from '@/context/PreferencesContext';
import { buildDriveImageSource } from '@/lib/api';

interface PosterImageProps {
  movie: Movie;
  fallbackTitle?: string;
  style?: StyleProp<ViewStyle>;
}

export function PosterImage({ movie, fallbackTitle, style }: PosterImageProps) {
  const { driveToken, refreshDriveToken } = useLibrary();
  const { getCompletedDownload } = useDownloads();
  const { colors } = usePreferences();
  const [failed, setFailed] = useState(false);
  const retriedFileRef = useRef<string | null>(null);

  const localPosterUri = getCompletedDownload(movie.drive_file_id)?.posterUri ?? null;
  const isDriveSidecar = !localPosterUri && Boolean(movie.poster_file_id && movie.poster_mime_type);
  const source = useMemo(
    () => (localPosterUri ? { uri: localPosterUri } : buildDriveImageSource(movie, driveToken)),
    [localPosterUri, movie, driveToken],
  );
  const uri = source && typeof source === 'object' && 'uri' in source ? source.uri : '';

  useEffect(() => {
    setFailed(false);
  }, [uri, driveToken?.value]);

  const handleError = () => {
    if (
      !localPosterUri &&
      isDriveSidecar &&
      movie.poster_file_id &&
      driveToken?.value &&
      retriedFileRef.current !== movie.poster_file_id
    ) {
      retriedFileRef.current = movie.poster_file_id;
      refreshDriveToken(true, driveToken.value).catch(() => {
        setFailed(true);
      });
      return;
    }
    setFailed(true);
  };

  if (source && !failed) {
    return (
      <View
        style={[
          styles.box,
          { backgroundColor: colors.surface, borderColor: colors.border },
          style,
        ]}
      >
        <Image
          source={source}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy={localPosterUri || isDriveSidecar ? 'memory' : 'memory-disk'}
          transition={150}
          onLoad={() => {
            retriedFileRef.current = null;
          }}
          onError={handleError}
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.box,
        styles.placeholder,
        { backgroundColor: colors.surface, borderColor: colors.border },
        style,
      ]}
    >
      <Text style={[styles.placeholderText, { color: colors.muted }]} numberOfLines={3}>
        {fallbackTitle ?? movie.title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    aspectRatio: 2 / 3,
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
  },
  placeholderText: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
});
