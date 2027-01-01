export type FolderIconKey =
  | 'folder'
  | 'movies'
  | 'hollywood'
  | 'regional'
  | 'series'
  | 'anime'
  | 'animated'
  | 'cartoon'
  | 'music'
  | 'musicVideo'
  | 'documentary'
  | 'comedy'
  | 'sports'
  | 'gaming'
  | 'education'
  | 'horror'
  | 'scifi'
  | 'clips'
  | 'family';

const EXACT_FOLDER_ICONS: Record<string, FolderIconKey> = {
  // Animated
  animated: 'animated',
  animation: 'animated',
  animations: 'animated',
  'animated movies': 'animated',
  'animated films': 'animated',

  // Anime
  anime: 'anime',
  animes: 'anime',
  'anime movies': 'anime',
  'anime series': 'anime',
  donghua: 'anime',

  // Cartoon
  cartoon: 'cartoon',
  cartoons: 'cartoon',
  toon: 'cartoon',
  toons: 'cartoon',
  kids: 'cartoon',
  children: 'cartoon',

  // Hollywood
  hollywood: 'hollywood',
  english: 'hollywood',
  'english movies': 'hollywood',
  western: 'hollywood',

  // Regional cinema
  kollywood: 'regional',
  tamil: 'regional',
  'tamil movies': 'regional',
  bollywood: 'regional',
  hindi: 'regional',
  'hindi movies': 'regional',
  tollywood: 'regional',
  telugu: 'regional',
  'telugu movies': 'regional',
  mollywood: 'regional',
  malayalam: 'regional',
  'malayalam movies': 'regional',
  sandalwood: 'regional',
  kannada: 'regional',
  indian: 'regional',
  'indian movies': 'regional',

  // Series / TV
  series: 'series',
  'web series': 'series',
  tv: 'series',
  'tv shows': 'series',
  'tv series': 'series',
  shows: 'series',
  kdrama: 'series',
  'k drama': 'series',
  'k dramas': 'series',
  dramas: 'series',
  sitcoms: 'series',
  miniseries: 'series',
  serials: 'series',

  // Music video (more specific than music)
  'music video': 'musicVideo',
  'music videos': 'musicVideo',
  'music vid': 'musicVideo',
  'music vids': 'musicVideo',
  mv: 'musicVideo',
  mvs: 'musicVideo',
  'video songs': 'musicVideo',
  concerts: 'musicVideo',
  concert: 'musicVideo',
  'live music': 'musicVideo',

  // Music
  music: 'music',
  songs: 'music',
  audio: 'music',
  soundtracks: 'music',
  ost: 'music',
  albums: 'music',
  playlists: 'music',

  // Movies
  movies: 'movies',
  movie: 'movies',
  films: 'movies',
  film: 'movies',
  cinema: 'movies',
  features: 'movies',

  // Documentary
  documentary: 'documentary',
  documentaries: 'documentary',
  docu: 'documentary',
  docs: 'documentary',
  docuseries: 'documentary',
  nature: 'documentary',
  wildlife: 'documentary',
  science: 'documentary',
  history: 'documentary',

  // Comedy / podcasts
  standup: 'comedy',
  'stand up': 'comedy',
  comedy: 'comedy',
  podcast: 'comedy',
  podcasts: 'comedy',
  talks: 'comedy',
  interviews: 'comedy',

  // Sports
  sports: 'sports',
  sport: 'sports',
  cricket: 'sports',
  football: 'sports',
  soccer: 'sports',
  f1: 'sports',
  'formula 1': 'sports',
  nba: 'sports',
  ufc: 'sports',
  wrestling: 'sports',
  highlights: 'sports',

  // Gaming
  gaming: 'gaming',
  games: 'gaming',
  game: 'gaming',
  esports: 'gaming',
  gameplay: 'gaming',

  // Education
  courses: 'education',
  course: 'education',
  tutorials: 'education',
  tutorial: 'education',
  lectures: 'education',
  learning: 'education',
  education: 'education',
  study: 'education',

  // Horror
  horror: 'horror',
  thriller: 'horror',
  scary: 'horror',

  // Sci-Fi
  scifi: 'scifi',
  'sci fi': 'scifi',
  'science fiction': 'scifi',
  space: 'scifi',

  // Clips / Shorts / Misc Video
  shorts: 'clips',
  clips: 'clips',
  reels: 'clips',
  trailers: 'clips',
  extras: 'clips',
  bonus: 'clips',
  vlogs: 'clips',
  'home videos': 'clips',
  videos: 'clips',

  // Family
  family: 'family',
};

const KEYWORD_FOLDER_ICONS: ReadonlyArray<readonly [RegExp, FolderIconKey]> = [
  [/\b(music\s+videos?|music\s+vids?|video\s+songs?|concerts?|live\s+music|mvs?)\b/, 'musicVideo'],
  [/\b(music|songs?|soundtracks?|ost|albums?|playlists?|audio)\b/, 'music'],
  [/\b(animes?|donghua)\b/, 'anime'],
  [/\b(animated|animations?)\b/, 'animated'],
  [/\b(cartoons?|toons?|kids|children)\b/, 'cartoon'],
  [/\b(hollywood|english|western)\b/, 'hollywood'],
  [/\b(kollywood|tamil|bollywood|hindi|tollywood|telugu|mollywood|malayalam|sandalwood|kannada|indian)\b/, 'regional'],
  [/\b(web\s+series|tv\s+shows?|tv\s+series|series|kdramas?|k\s+dramas?|sitcoms?|miniseries|serials?|shows?|dramas?|tv)\b/, 'series'],
  [/\b(documentar(?:y|ies)|docuseries|docu|docs|nature|wildlife|science|history)\b/, 'documentary'],
  [/\b(stand\s*up|comedy|podcasts?|talks|interviews)\b/, 'comedy'],
  [/\b(sports?|cricket|football|soccer|formula\s*1|f1|nba|ufc|wrestling|highlights)\b/, 'sports'],
  [/\b(gaming|games?|esports|gameplay)\b/, 'gaming'],
  [/\b(courses?|tutorials?|lectures?|learning|education|study)\b/, 'education'],
  [/\b(horror|thriller|scary)\b/, 'horror'],
  [/\b(sci\s*fi|science\s+fiction|space)\b/, 'scifi'],
  [/\b(shorts?|clips?|reels?|trailers?|extras?|bonus|vlogs?|home\s+videos?|videos?)\b/, 'clips'],
  [/\b(family)\b/, 'family'],
  [/\b(movies?|films?|cinema|features?)\b/, 'movies'],
];

export function resolveFolderIcon(folderName: string): FolderIconKey {
  const normalized = folderName
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!normalized) return 'folder';

  const exact = EXACT_FOLDER_ICONS[normalized];
  if (exact) return exact;

  for (const [pattern, icon] of KEYWORD_FOLDER_ICONS) {
    if (pattern.test(normalized)) return icon;
  }

  return 'folder';
}
