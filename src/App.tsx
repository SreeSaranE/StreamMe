import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ApiError, getDriveToken, signOut, startStreaming, supabase, syncLibrary, type Movie, type Progress } from './api.ts';
import Browse from './components/Browse.tsx';
import Player from './components/Player.tsx';

let streaming: Promise<void> | null = null;

export default function App() {
  const [session, setSession] = useState<Session | null>();
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <p className="center">Loading…</p>;
  if (!session) {
    return (
      <main className="center">
        <h1>My Media</h1>
        <button
          className="primary"
          onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } })}
        >
          Sign in with Google
        </button>
      </main>
    );
  }
  return <Library key={session.user.id} />;
}

function Library() {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [playing, setPlaying] = useState<Movie | null>(null);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);

  const load = useCallback(async () => {
    const [m, p, f] = await Promise.all([
      supabase.from('movies').select('*').eq('available', true).order('title'),
      supabase.from('watch_progress').select('*'),
      supabase.from('favorites').select('drive_file_id'),
    ]);
    const failed = m.error ?? p.error ?? f.error;
    if (failed) throw failed;
    setMovies(m.data as Movie[]);
    setProgress(Object.fromEntries((p.data as Progress[]).map((r) => [r.drive_file_id, r])));
    setFavorites(new Set(f.data!.map((r) => r.drive_file_id as string)));
    return m.data as Movie[];
  }, []);

  const sync = useCallback(async () => {
    setSyncing(true);
    setError('');
    try {
      await syncLibrary();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        await getDriveToken(); // also checks authorization
        await (streaming ??= startStreaming());
        const current = await load();
        setReady(true);
        const newest = Math.max(0, ...current.map((m) => Date.parse(m.synced_at)));
        if (Date.now() - newest > 10 * 60_000) await sync();
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setDenied(true);
        else setError((e as Error).message);
      }
    })();
  }, [load, sync]);

  async function toggleFavorite(movie: Movie) {
    const id = movie.drive_file_id;
    const next = new Set(favorites);
    const had = next.delete(id);
    if (!had) next.add(id);
    setFavorites(next);
    const { error } = had
      ? await supabase.from('favorites').delete().eq('drive_file_id', id)
      : await supabase.from('favorites').insert({ drive_file_id: id });
    if (error) {
      setFavorites(favorites);
      setError(error.message);
    }
  }

  if (denied) {
    return (
      <main className="center">
        <p>This Google account is not authorized.</p>
        <button onClick={signOut}>Use another account</button>
      </main>
    );
  }
  if (!ready) {
    return (
      <main className="center">
        <p>{error || 'Loading…'}</p>
        {error && <button onClick={() => location.reload()}>Retry</button>}
        {error && <button onClick={signOut}>Sign out</button>}
      </main>
    );
  }
  if (playing) {
    return (
      <Player
        movie={playing}
        saved={progress[playing.drive_file_id]}
        onProgress={(p) => setProgress((all) => ({ ...all, [p.drive_file_id]: p }))}
        onClose={() => setPlaying(null)}
      />
    );
  }
  return (
    <Browse
      movies={movies}
      progress={progress}
      favorites={favorites}
      syncing={syncing}
      error={error}
      onPlay={setPlaying}
      onFavorite={toggleFavorite}
      onSync={sync}
      onSignOut={signOut}
    />
  );
}
