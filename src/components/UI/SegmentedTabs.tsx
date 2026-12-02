import React from 'react';
import { motion } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

interface SegmentedTabsProps<T extends string> {
  tabs: TabItem<T>[];
  activeTab: T;
  onChange: (tabId: T) => void;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  className = '',
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label="Secciones de la biblioteca"
      className={`relative flex items-center gap-0.5 p-1 mx-4 mt-3 rounded-full bg-black/35 border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] select-none ${className}`}
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`tabpanel-${tab.id}`}
            id={`tab-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className="relative flex-1 py-2 px-1.5 rounded-full text-[12px] min-h-[36px] whitespace-nowrap font-semibold tracking-tight transition-colors duration-200 flex items-center justify-center gap-1.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            {isActive && (
              <motion.div
                layoutId="activeLibraryTab"
                className="absolute inset-0 rounded-full bg-white shadow-[0_6px_16px_-4px_rgba(0,0,0,0.45)]"
                transition={IOS_SPRING.snappy}
              />
            )}
            <span
              className={`relative z-10 flex items-center gap-1.5 transition-colors ${
                isActive ? 'text-[#05080f]' : 'text-white/65 hover:text-white'
              }`}
            >
              {tab.icon && <span className="flex-shrink-0">{tab.icon}</span>}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`text-[10px] font-mono font-semibold tabular-nums px-1.5 py-0.2 rounded-full ${
                    isActive ? 'bg-black/12 text-[#05080f]' : 'bg-white/[0.08] text-white/55'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default SegmentedTabs;
