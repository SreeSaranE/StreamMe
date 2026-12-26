import { useEffect, useRef, useState } from 'react';
import { driveUrl, supabase, type Movie, type Progress } from '../api.ts';
import { isFinished, resumeAt, srtToVtt } from '../playback.ts';

interface Props {
  movie: Movie;
  saved?: Progress;
  onProgress: (p: Progress) => void;
  onClose: () => void;
}

export default function Player({ movie, saved, onProgress, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  // Stays false until the resume seek is done, so 0:00 never overwrites a saved position.
  const ready = useRef(false);
  const lastSave = useRef(0);
  const [subtitles, setSubtitles] = useState('');
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState(false);

  function save() {
    const v = video.current;
    if (!v || !ready.current || !Number.isFinite(v.duration) || v.currentTime < 1) return;
    lastSave.current = Date.now();
    const row: Progress = {
      drive_file_id: movie.drive_file_id,
      position_seconds: v.currentTime,
      duration_seconds: v.duration,
      completed: isFinished(v.currentTime, v.duration),
      updated_at: new Date().toISOString(),
    };
    onProgress(row);
    supabase.from('watch_progress').upsert(row, { onConflict: 'user_id,drive_file_id' })
      .then(({ error }) => setSaveError(!!error));
  }

  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const element = video.current;
    const flush = () => saveRef.current();
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
      // Stop the download when the player closes.
      element?.pause();
    };
  }, []);

  useEffect(() => {
    if (!movie.subtitle_file_id) return;
    let url = '';
    let cancelled = false;
    fetch(driveUrl(movie.subtitle_file_id, 'text/plain'))
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((text) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' }));
        setSubtitles(url);
      })
      .catch(() => {}); // the movie still plays without subtitles
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [movie]);

  return (
    <main className="player">
      <div className="bar">
        <button onClick={() => { save(); onClose(); }}>← Back</button>
        <span>{movie.title}</span>
      </div>
      {saveError && <p className="error" role="alert">Could not save your position.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <video
        ref={video}
        src={driveUrl(movie.drive_file_id, movie.mime_type, movie.size)}
        controls
        autoPlay
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          const at = resumeAt(saved?.position_seconds, v.duration);
          if (at) v.currentTime = at;
          ready.current = true;
        }}
        onTimeUpdate={() => { if (Date.now() - lastSave.current > 10_000) save(); }}
        onPause={save}
        onSeeked={save}
        onEnded={save}
        onError={() => setError(
          'Cannot play this file. Either the codec is unsupported here (use MP4 with H.264 and AAC), ' +
          'or Drive refused the download (quota or permissions).',
        )}
      >
        {subtitles && <track kind="subtitles" label="Subtitles" srcLang="en" src={subtitles} default />}
      </video>
    </main>
  );
}
