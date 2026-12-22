import React, { useEffect, useState } from 'react';
import { Clock, Search, X } from 'lucide-react';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  showHistory?: boolean;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  placeholder = 'Buscar en la biblioteca...',
  className = '',
  showHistory = true,
}) => {
  const [focused, setFocused] = useState(false);
  const [history, setHistory] = useState<string[]>(() => searchHistoryService.getHistory());

  useEffect(() => {
    return searchHistoryService.subscribe(() => {
      setHistory(searchHistoryService.getHistory());
    });
  }, []);

  const showChips = showHistory && focused && !value.trim() && history.length > 0;

  return (
    <div className="w-full">
      <div
        className={`glass-input mx-4 mt-3 flex items-center gap-2.5 px-4 min-h-[44px] ${className}`}
      >
        <Search className="w-[18px] h-[18px] text-white/50 flex-shrink-0" aria-hidden="true" />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            if (value.trim().length >= 2) searchHistoryService.record(value);
            window.setTimeout(() => setFocused(false), 140);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim().length >= 2) {
              searchHistoryService.record(value);
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="flex-1 bg-transparent outline-none text-[14px] text-white placeholder:text-white/40 font-medium tracking-tight"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="p-1 rounded-full text-white/40 hover:text-white hover:bg-white/10 transition-colors flex-shrink-0 cursor-pointer"
            aria-label="Limpiar búsqueda"
            title="Limpiar búsqueda"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {showChips && (
        <div className="mx-4 mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <Clock className="w-3 h-3 text-white/40 shrink-0" aria-hidden="true" />
          {history.map((term) => (
            <button
              key={term}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(term);
                searchHistoryService.record(term);
              }}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-white/75 hover:text-white whitespace-nowrap transition-colors cursor-pointer"
            >
              {term}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default SearchBar;
