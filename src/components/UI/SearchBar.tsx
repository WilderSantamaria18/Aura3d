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
        className={`glass-input mx-4 mt-3 flex items-center gap-2.5 px-3.5 min-h-[42px] ${className}`}
      >
        <Search
          className={`w-[17px] h-[17px] flex-shrink-0 transition-colors duration-150 ${
            focused ? 'text-white/90' : 'text-white/50'
          }`}
          aria-hidden="true"
        />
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
            } else if (e.key === 'Escape' && value) {
              e.stopPropagation();
              onChange('');
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="flex-1 bg-transparent outline-none text-[13.5px] text-white placeholder:text-white/45 font-medium tracking-tight"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="ios-press p-1 rounded-full text-white/50 hover:text-white hover:bg-white/12 transition-[transform,color,background-color] duration-150 flex-shrink-0 cursor-pointer"
            aria-label="Limpiar búsqueda"
            title="Limpiar búsqueda (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {showChips && (
        <div className="mx-4 mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <Clock className="w-3 h-3 text-white/45 shrink-0" aria-hidden="true" />
          {history.map((term) => (
            <button
              key={term}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(term);
                searchHistoryService.record(term);
              }}
              className="ios-press px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.10] text-white/80 hover:text-white whitespace-nowrap transition-[transform,background-color,color] duration-150 cursor-pointer"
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
