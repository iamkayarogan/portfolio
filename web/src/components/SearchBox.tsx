import { useEffect, useRef } from 'react';
import { SearchIcon } from './Icons';

/** Filters holdings and deposits. "/" anywhere on the page jumps to it, as the keycap promises. */
export function SearchBox({ query, onQuery }: { query: string; onQuery: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <label className="search">
      <SearchIcon size={16} />
      <input
        ref={input}
        type="search"
        value={query}
        placeholder="Search eg: index fund"
        onChange={(e) => onQuery(e.target.value)}
        aria-label="Search holdings and deposits"
      />
      {query === '' ? (
        <kbd aria-hidden="true">/</kbd>
      ) : (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search field"
          onClick={() => {
            onQuery('');
            input.current?.focus();
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      )}
    </label>
  );
}
