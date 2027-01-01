import React from 'react';
import { ArrowLeft, Search as SearchIcon, X } from 'lucide-react';
import PageHeader from './PageHeader';

interface SearchHeaderProps {
  searchQuery: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onBack: () => void;
  onQueryChange: (value: string) => void;
  onClearQuery: () => void;
}

const SearchHeader: React.FC<SearchHeaderProps> = ({
  searchQuery,
  searchInputRef,
  onBack,
  onQueryChange,
  onClearQuery,
}) => {
  return (
    <div className="flex-none z-30 bg-[#1a1c2c] shadow-lg shadow-black/40">
      <PageHeader
        title="搜尋"
        leftAction={<ArrowLeft size={26} />}
        onLeftAction={onBack}
      />
      <div className="px-4 pb-4 pt-3">
        <div className="relative">
          <input
            ref={searchInputRef}
            type="text"
            placeholder="搜尋名稱、幣別、商家、標籤..."
            value={searchQuery}
            onChange={(e) => onQueryChange(e.target.value)}
            className="w-full bg-[#252538] text-white text-sm font-bold py-3 pl-10 pr-4 rounded-2xl border border-cyan-500/20 focus:outline-none focus:border-cyan-500 transition-all placeholder-gray-600"
          />
          <SearchIcon size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          {searchQuery && <button onClick={onClearQuery} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"><X size={16} /></button>}
        </div>
      </div>
    </div>
  );
};

export default SearchHeader;
