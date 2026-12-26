// Pure helpers: turn a Drive folder listing into movie rows.
export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  videoMediaMetadata?: { durationMillis?: string };
}

const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov)$/i;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
const SUB_EXT = /\.(srt|vtt)$/i;
const NOISE = /\b(2160p|1080p|720p|480p|4k|bluray|blu-ray|web-?dl|webrip|hdrip|brrip|x26[45]|h\.?26[45]|hevc|hdr)\b.*$/i;

const base = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase();

export const isVideo = (f: DriveFile) => f.mimeType.startsWith('video/') || VIDEO_EXT.test(f.name);

export function parseTitle(name: string): { title: string; year: number | null } {
  let s = name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ');
  let year: number | null = null;
  // Use the last year-like number that has text before it ("2001 A Space Odyssey 1968").
  const years = [...s.matchAll(/[([]?\b(19\d\d|20\d\d)\b[)\]]?/g)].filter((m) => m.index > 0);
  const last = years.at(-1);
  if (last) {
    year = Number(last[1]);
    s = s.slice(0, last.index);
  }
  s = s.replace(NOISE, '').replace(/[\s\-([]+$/, '').trim();
  return { title: s || name, year };
}

// Sidecar files sit next to the movie: Movie.mp4, Movie.jpg, Movie.en.srt
export function toMovies(files: DriveFile[], folder: string) {
  return files.filter(isVideo).filter((f) => Number(f.size) > 0).map((video) => {
    const stem = base(video.name);
    const poster = files.find((f) => IMAGE_EXT.test(f.name) && base(f.name) === stem);
    const subs = files.filter(
      (f) => SUB_EXT.test(f.name) && (base(f.name) === stem || base(f.name).startsWith(stem + '.')),
    );
    const sub = subs.find((f) => /\.(en|eng)\.[^.]+$/i.test(f.name)) ?? subs[0];
    const ms = Number(video.videoMediaMetadata?.durationMillis);
    return {
      drive_file_id: video.id,
      name: video.name,
      ...parseTitle(video.name),
      folder,
      mime_type: video.mimeType.startsWith('video/') ? video.mimeType : 'video/mp4',
      size: Number(video.size),
      duration_seconds: ms ? Math.round(ms / 1000) : null,
      poster_file_id: poster?.id ?? null,
      poster_mime_type: poster ? (/\.png$/i.test(poster.name) ? 'image/png' : /\.webp$/i.test(poster.name) ? 'image/webp' : 'image/jpeg') : null,
      subtitle_file_id: sub?.id ?? null,
      modified_time: video.modifiedTime ?? null,
    };
  });
}
