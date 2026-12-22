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
      className={`liner-segmented relative grid grid-cols-4 sm:flex items-center gap-0.5 p-1 mx-3 sm:mx-4 mt-3 rounded-[18px] sm:rounded-full liquify-segment-track select-none ${className}`}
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
            className="relative flex-1 min-w-0 py-1.5 sm:py-2 px-1 sm:px-2 rounded-[14px] sm:rounded-full text-[10.5px] sm:text-[12px] min-h-[44px] sm:min-h-[36px] font-semibold tracking-tight transition-colors duration-200 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            {isActive && (
              <motion.div
                layoutId="activeLibraryTab"
                className="absolute inset-0 rounded-[14px] sm:rounded-full ios-pill-active"
                transition={IOS_SPRING.snappy}
              />
            )}
            <span
              className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-w-0 max-w-full transition-colors ${
                isActive ? 'text-[#05080f]' : 'text-white/65 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-1">
                {tab.icon && <span className="flex-shrink-0">{tab.icon}</span>}
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`sm:hidden text-[9px] font-mono font-bold tabular-nums px-1 py-0 rounded-full leading-tight ${
                      isActive ? 'bg-black/15 text-[#05080f]' : 'bg-white/[0.12] text-white/75'
                    }`}
                  >
                    {tab.count > 99 ? '99+' : tab.count}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full leading-none">{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className={`hidden sm:inline-flex text-[10px] font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded-full leading-none ${
                    isActive ? 'bg-black/12 text-[#05080f]' : 'bg-white/[0.08] text-white/55'
                  }`}
                >
                  {tab.count > 99 ? '99+' : tab.count}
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
