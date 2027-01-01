import { useCallback, useEffect, useState } from 'react';
import type { BrowseFilter, BrowseSort } from '../catalog.ts';

const VALID_SORTS: readonly BrowseSort[] = ['title', 'recent', 'year'];
const VALID_FILTERS: readonly BrowseFilter[] = ['all', 'unwatched'];

interface BrowseState {
  sort: BrowseSort;
  filter: BrowseFilter;
}

const DEFAULT_BROWSE_STATE: BrowseState = { sort: 'title', filter: 'all' };

function readBrowseState(storageKey: string): BrowseState {
  try {
    const raw = sessionStorage.getItem(`streamme:browse:${storageKey}`);
    if (!raw) return DEFAULT_BROWSE_STATE;
    const parsed = JSON.parse(raw) as Partial<BrowseState>;
    return {
      sort: VALID_SORTS.includes(parsed.sort as BrowseSort)
        ? (parsed.sort as BrowseSort)
        : 'title',
      filter: VALID_FILTERS.includes(parsed.filter as BrowseFilter)
        ? (parsed.filter as BrowseFilter)
        : 'all',
    };
  } catch {
    return DEFAULT_BROWSE_STATE;
  }
}

function writeBrowseState(storageKey: string, state: BrowseState): void {
  try {
    sessionStorage.setItem(`streamme:browse:${storageKey}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function usePersistedBrowseState(storageKey: string) {
  const [state, setState] = useState<BrowseState>(() => readBrowseState(storageKey));

  useEffect(() => {
    setState(readBrowseState(storageKey));
  }, [storageKey]);

  const setSort = useCallback(
    (sort: BrowseSort) => {
      setState((prev) => {
        const next: BrowseState = { ...prev, sort };
        writeBrowseState(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const setFilter = useCallback(
    (filter: BrowseFilter) => {
      setState((prev) => {
        const next: BrowseState = { ...prev, filter };
        writeBrowseState(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  return { sort: state.sort, filter: state.filter, setSort, setFilter };
}

interface BrowseControlsProps {
  sort: BrowseSort;
  filter: BrowseFilter;
  onSortChange: (sort: BrowseSort) => void;
  onFilterChange: (filter: BrowseFilter) => void;
}

const SORT_OPTIONS: Array<{ value: BrowseSort; label: string }> = [
  { value: 'title', label: 'A–Z' },
  { value: 'recent', label: 'Recently Added' },
  { value: 'year', label: 'Year' },
];

export function BrowseControls({
  sort,
  filter,
  onSortChange,
  onFilterChange,
}: BrowseControlsProps) {
  const unwatchedOnly = filter === 'unwatched';

  return (
    <div className="browse-controls">
      <div className="seg-inline" role="group" aria-label="Sort items">
        {SORT_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={sort === opt.value ? 'active' : ''}
            aria-pressed={sort === opt.value}
            onClick={() => onSortChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={unwatchedOnly ? 'btn btn-pri filter-chip' : 'btn filter-chip'}
        aria-pressed={unwatchedOnly}
        onClick={() => onFilterChange(unwatchedOnly ? 'all' : 'unwatched')}
      >
        Unwatched
      </button>
    </div>
  );
}
