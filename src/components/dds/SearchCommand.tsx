import React, { useEffect } from 'react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

export interface SearchCommandAction {
  id: string;
  label: string;
  group?: string;
  keywords?: string[];
  shortcut?: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export interface SearchCommandProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: SearchCommandAction[];
  placeholder?: string;
  emptyText?: string;
  enableGlobalShortcut?: boolean;
}

export const SearchCommand: React.FC<SearchCommandProps> = ({
  open,
  onOpenChange,
  actions,
  placeholder = 'Jump to a view, property, or action…',
  emptyText = 'No matching commands.',
  enableGlobalShortcut = true,
}) => {
  useEffect(() => {
    if (!enableGlobalShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableGlobalShortcut, open, onOpenChange]);

  const groups = new Map<string, SearchCommandAction[]>();
  for (const action of actions) {
    const key = action.group || 'Navigation';
    const list = groups.get(key) || [];
    list.push(action);
    groups.set(key, list);
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder={placeholder} />
      <CommandList>
        <CommandEmpty>{emptyText}</CommandEmpty>
        {Array.from(groups.entries()).map(([groupName, groupActions]) => (
          <CommandGroup key={groupName} heading={groupName}>
            {groupActions.map((action) => {
              const Icon = action.icon;
              return (
                <CommandItem
                  key={action.id}
                  value={[action.label, ...(action.keywords || [])].join(' ')}
                  onSelect={() => {
                    onOpenChange(false);
                    action.onSelect();
                  }}
                  className="flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {Icon && <Icon className="w-4 h-4 shrink-0 text-[var(--dds-ink-muted)]" aria-hidden="true" />}
                    <span className="truncate">{action.label}</span>
                  </span>
                  {action.shortcut && (
                    <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border dds-hairline text-[var(--dds-ink-muted)]">
                      {action.shortcut}
                    </kbd>
                  )}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
};
