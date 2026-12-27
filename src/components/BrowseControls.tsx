import type { BrowseFilter, BrowseSort } from '../catalog.ts';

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
