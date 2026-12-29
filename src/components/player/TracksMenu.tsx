import type { SubtitleTrack } from '../../api.ts';
import { Icon } from '../Icons.tsx';
import type { AudioChoice } from './types.ts';

interface TracksMenuProps {
  availableSubtitles: SubtitleTrack[];
  audioChoices: AudioChoice[];
  selectedSubId: string | null;
  selectedAudioKey: string;
  hasNonDefaultAudio: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onToggleCc: () => void;
  onSelectAudio: (choice: AudioChoice) => void;
  onSelectSubtitle: (id: string | null) => void;
}

export function TracksMenu({
  availableSubtitles,
  audioChoices,
  selectedSubId,
  selectedAudioKey,
  hasNonDefaultAudio,
  menuOpen,
  onToggleMenu,
  onToggleCc,
  onSelectAudio,
  onSelectSubtitle,
}: TracksMenuProps) {
  const showTracksButton = availableSubtitles.length > 0 || audioChoices.length > 1;
  if (!showTracksButton) return null;

  const singleSubtitleOnly = audioChoices.length <= 1 && availableSubtitles.length === 1;
  if (singleSubtitleOnly) {
    return (
      <button
        className={selectedSubId ? 'p-btn on' : 'p-btn'}
        type="button"
        aria-pressed={Boolean(selectedSubId)}
        aria-label="Toggle subtitles"
        onClick={onToggleCc}
      >
        <Icon name="cc" size={17} />
      </button>
    );
  }

  const tracksButtonActive = Boolean(selectedSubId) || hasNonDefaultAudio || menuOpen;

  return (
    <div className="tracks-wrap">
      <button
        className={tracksButtonActive ? 'p-btn on' : 'p-btn'}
        type="button"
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
          <div className={audioChoices.length > 1 && availableSubtitles.length > 0 ? 'tracks-grid two-col' : 'tracks-grid'}>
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
            {availableSubtitles.length > 0 && (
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
                {availableSubtitles.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    className={selectedSubId === sub.id ? 'active' : ''}
                    onClick={() => onSelectSubtitle(sub.id)}
                  >
                    <span>{sub.label}</span>
                    {selectedSubId === sub.id && <Icon name="check" size={14} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
