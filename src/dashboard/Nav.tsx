import { useState } from 'react';
import { L } from '../shared/i18n.ts';
import { NAV, searchSettings, type Hit } from './search.ts';

/** The panel's menu; while something is typed in the search, its results instead. */
export function Nav({ page, onFind }: { page: string; onFind(label: string): void }) {
  const [query, setQuery] = useState('');
  const hits = searchSettings(query);
  const open = (hit: Hit) => {
    setQuery('');
    location.hash = hit.page;
    if (hit.on !== undefined) onFind(hit.label);
  };
  return (
    <nav aria-label={L('Sayfalar', 'Pages')}>
      <input
        type="search"
        className="nav-search"
        aria-label={L('Ayar ara', 'Search settings')}
        placeholder={L('Ayar ara', 'Search settings')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setQuery('');
          if (e.key === 'Enter' && hits[0]) open(hits[0]);
        }}
      />
      {query.trim() === '' ? (
        NAV.map((group) => (
          <div key={group.title} className="nav-group" role="group" aria-label={group.title}>
            <span className="nav-title" aria-hidden="true">
              {group.title}
            </span>
            {group.pages.map(([id, label]) => (
              <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
                {label}
              </a>
            ))}
          </div>
        ))
      ) : (
        <div className="nav-group" role="status">
          {hits.length === 0 && <p className="note">{L('Sonuç yok', 'No results')}</p>}
          {hits.map((hit) => (
            <a
              key={`${hit.page}:${hit.label}`}
              href={`#${hit.page}`}
              onClick={(e) => {
                e.preventDefault();
                open(hit);
              }}
            >
              {hit.label}
              {hit.on !== undefined && <small>{hit.on}</small>}
            </a>
          ))}
        </div>
      )}
    </nav>
  );
}
