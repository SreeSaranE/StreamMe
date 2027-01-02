import { useEffect, useState } from 'react';
import {
  SUBTITLE_SEARCH_LANGUAGES,
  type OnlineSubtitleCandidate,
  type SubtitleTrack,
} from '../../api.ts';
import type { SubtitleSize } from '../../preferences.ts';
import { Icon } from '../Icons.tsx';
import type { AudioChoice } from './types.ts';

const SUB_SIZES: Array<{ value: SubtitleSize; label: string }> = [
  { value: 'small', label: 'S' },
  { value: 'medium', label: 'M' },
  { value: 'large', label: 'L' },
];

function formatProviderName(provider?: SubtitleTrack['provider']): string {
  if (provider === 'opensubtitles') return 'OpenSubtitles';
  if (provider === 'subdl') return 'SubDL';
  return 'Online';
}

interface TracksMenuProps {
  movieId: string;
  availableSubtitles: SubtitleTrack[];
  audioChoices: AudioChoice[];
  selectedSubId: string | null;
  selectedAudioKey: string;
  hasNonDefaultAudio: boolean;
  subtitleSize: SubtitleSize;
  menuOpen: boolean;
  searchLang: string;
  searchingSubtitles: boolean;
  autoFetchingSubtitles: boolean;
  downloadingSubId: string | null;
  onlineCandidates: OnlineSubtitleCandidate[];
  onlineConfigured: boolean | null;
  onlineSearched: boolean;
  onlineError: string;
  onToggleMenu: () => void;
  onSelectAudio: (choice: AudioChoice) => void;
  onSelectSubtitle: (id: string | null) => void;
  onSubtitleSizeChange: (size: SubtitleSize) => void;
  onSearchLangChange: (lang: string) => void;
  onSearchOnline: (lang?: string, query?: string) => void;
  onDownloadOnline: (candidate: OnlineSubtitleCandidate) => void;
  onSaveOnlineLocal: (track: SubtitleTrack) => void;
  onDeleteOnline: (track: SubtitleTrack) => void;
}

export function TracksMenu({
  movieId,
  availableSubtitles,
  audioChoices,
  selectedSubId,
  selectedAudioKey,
  hasNonDefaultAudio,
  subtitleSize,
  menuOpen,
  searchLang,
  searchingSubtitles,
  autoFetchingSubtitles,
  downloadingSubId,
  onlineCandidates,
  onlineConfigured,
  onlineSearched,
  onlineError,
  onToggleMenu,
  onSelectAudio,
  onSelectSubtitle,
  onSubtitleSizeChange,
  onSearchLangChange,
  onSearchOnline,
  onDownloadOnline,
  onSaveOnlineLocal,
  onDeleteOnline,
}: TracksMenuProps) {
  const [customQuery, setCustomQuery] = useState('');
  const [onlineOpen, setOnlineOpen] = useState(false);
  const hasSubtitles = availableSubtitles.length > 0;
  const showOnlineBody = !hasSubtitles || onlineOpen;
  const tracksButtonActive = Boolean(selectedSubId) || hasNonDefaultAudio || menuOpen;

  useEffect(() => {
    setCustomQuery('');
    setOnlineOpen(false);
  }, [movieId]);

  return (
    <div className="tracks-wrap">
      <button
        className={tracksButtonActive ? 'p-btn on' : 'p-btn'}
        type="button"
        title="Audio & subtitles (C)"
        aria-label="Audio and subtitles"
        aria-expanded={menuOpen}
        onClick={(e) => {
          e.stopPropagation();
          onToggleMenu();
        }}
      >
        <Icon name="cc" size={17} />
      </button>
      {menuOpen && (
        <div className="tracks-menu" onClick={(e) => e.stopPropagation()}>
          <div className={audioChoices.length > 1 ? 'tracks-grid two-col' : 'tracks-grid'}>
            {audioChoices.length > 1 && (
              <div className="tracks-col">
                <div className="tracks-head">Audio</div>
                {audioChoices.map((choice) => (
                  <button
                    key={choice.key}
                    type="button"
                    className={selectedAudioKey === choice.key ? 'active' : ''}
                    onClick={() => onSelectAudio(choice)}
                  >
                    <span>{choice.label}</span>
                    {selectedAudioKey === choice.key && <Icon name="check" size={14} />}
                  </button>
                ))}
              </div>
            )}
            <div className="tracks-col">
              <div className="tracks-head">Subtitles</div>
              <button
                type="button"
                className={selectedSubId === null ? 'active' : ''}
                onClick={() => onSelectSubtitle(null)}
              >
                <span>Off</span>
                {selectedSubId === null && <Icon name="check" size={14} />}
              </button>
              {availableSubtitles.map((sub) => {
                const isOnline = sub.source === 'online';
                const subMeta = isOnline
                  ? [formatProviderName(sub.provider), sub.releaseName].filter(Boolean).join(' · ')
                  : '';
                return (
                  <div key={sub.id} className="sub-row">
                    <button
                      type="button"
                      className={selectedSubId === sub.id ? 'active sub-main-btn' : 'sub-main-btn'}
                      onClick={() => onSelectSubtitle(sub.id)}
                    >
                      <span className="sub-text-wrap">
                        <span>{sub.label}</span>
                        {subMeta && <small className="sub-meta">{subMeta}</small>}
                      </span>
                      {selectedSubId === sub.id && <Icon name="check" size={14} />}
                    </button>
                    {isOnline && (
                      <>
                        <button
                          type="button"
                          className="sub-dl"
                          aria-label={`Download ${sub.label} subtitle`}
                          title="Download subtitle to device"
                          onClick={() => onSaveOnlineLocal(sub)}
                        >
                          <Icon name="download" size={13} />
                        </button>
                        <button
                          type="button"
                          className="sub-del"
                          aria-label={`Remove ${sub.label} subtitle`}
                          title="Remove cached subtitle"
                          onClick={() => onDeleteOnline(sub)}
                        >
                          <Icon name="x" size={13} />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}

              {autoFetchingSubtitles && (
                <div className="sub-hint">Checking online subtitles…</div>
              )}

              <div className="sub-size-row">
                <span className="tracks-head">Size</span>
                <div className="sub-size-btns" role="group" aria-label="Subtitle size">
                  {SUB_SIZES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={subtitleSize === item.value ? 'sub-lang-btn active' : 'sub-lang-btn'}
                      aria-pressed={subtitleSize === item.value}
                      onClick={() => onSubtitleSizeChange(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sub-online">
                {hasSubtitles ? (
                  <button
                    type="button"
                    className="sub-online-toggle"
                    aria-expanded={onlineOpen}
                    onClick={() => setOnlineOpen((open) => !open)}
                  >
                    <span className="tracks-head">Online subtitles</span>
                    <Icon
                      name="chevronRight"
                      size={14}
                      className={onlineOpen ? 'sub-online-chev open' : 'sub-online-chev'}
                    />
                  </button>
                ) : (
                  <div className="tracks-head">Online subtitles</div>
                )}

                {showOnlineBody && (
                  <>
                    <div className="sub-langs">
                      {SUBTITLE_SEARCH_LANGUAGES.map((item) => (
                        <button
                          key={item.code}
                          type="button"
                          className={searchLang === item.code ? 'sub-lang-btn active' : 'sub-lang-btn'}
                          onClick={() => onSearchLangChange(item.code)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    <form
                      className="sub-search-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        onSearchOnline(searchLang, customQuery);
                      }}
                    >
                      <input
                        className="sub-search-input"
                        type="text"
                        value={customQuery}
                        onChange={(e) => setCustomQuery(e.target.value)}
                        placeholder="Custom title (optional)"
                      />
                      <button
                        className="sub-search-btn"
                        type="submit"
                        disabled={searchingSubtitles}
                      >
                        {searchingSubtitles ? '…' : 'Search'}
                      </button>
                    </form>

                    {onlineError && <div className="sub-err">{onlineError}</div>}

                    {onlineConfigured === false && (
                      <div className="sub-hint">
                        Add SUBDL_API_KEY in Supabase Edge Function secrets to enable online subtitles.
                      </div>
                    )}

                    {onlineSearched &&
                      onlineConfigured !== false &&
                      onlineCandidates.length === 0 &&
                      !searchingSubtitles &&
                      !onlineError && (
                        <div className="sub-hint">
                          No matching subtitles found. Try another language or custom title.
                        </div>
                      )}

                    {onlineCandidates.length > 0 && (
                      <div className="sub-candidates">
                        {onlineCandidates.map((cand) => {
                          const key = `${cand.provider}:${cand.providerSubId}`;
                          const isDownloading = downloadingSubId === key;
                          const meta = [cand.label, formatProviderName(cand.provider), cand.format.toUpperCase()]
                            .filter(Boolean)
                            .join(' · ');
                          return (
                            <button
                              key={key}
                              type="button"
                              className="sub-cand"
                              disabled={Boolean(downloadingSubId)}
                              onClick={() => onDownloadOnline(cand)}
                            >
                              <span className="sub-cand-body">
                                <span className="sub-cand-title">{cand.releaseName}</span>
                                <small className="sub-meta">{meta}</small>
                              </span>
                              <span className="sub-cand-act">
                                {isDownloading ? '…' : 'Get'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
