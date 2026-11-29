import { Combobox } from '@base-ui/react/combobox';
import { CheckIcon, ChevronsUpDownIcon, SearchIcon } from 'lucide-react';
import { cn } from '../lib/cn';

export type ModelOption = { id: string; name: string; price: string; provider: string };
export type ModelGroup = { label: string; items: ModelOption[] };

export const matchesModel = (m: ModelOption, q: string) => {
  const s = q.trim().toLowerCase();
  return !s || s.split(/\s+/).every((t) => `${m.name} ${m.id}`.toLowerCase().includes(t));
};

// Searchable OpenRouter model selector (Settings → AI features).
export function ModelPicker({ groups, value, onChange, label, disabled }: {
  groups: ModelGroup[]; value: string; onChange: (id: string) => void; label: string; disabled?: boolean;
}) {
  const all = groups.flatMap((g) => g.items);
  const selected = all.find((m) => m.id === value) || (value ? { id: value, name: value, price: '', provider: '' } : null);
  return (
    <Combobox.Root
      items={groups}
      value={selected}
      onValueChange={(m: ModelOption | null) => m && onChange(m.id)}
      itemToStringLabel={(m: ModelOption) => m.name}
      itemToStringValue={(m: ModelOption) => m.id}
      isItemEqualToValue={(a: ModelOption, b: ModelOption) => a?.id === b?.id}
      filter={(m: ModelOption, q: string) => matchesModel(m, q)}
      disabled={disabled}
    >
      <Combobox.Trigger aria-label={label}
        className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm shadow-xs/5 outline-none transition-shadow focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 disabled:opacity-60 data-popup-open:border-ring">
        <span className="min-w-0 truncate">
          {selected ? <>{selected.name} <span className="font-mono text-muted-foreground text-xs">{selected.id}</span></> : <span className="text-muted-foreground">Choose a model…</span>}
        </span>
        <ChevronsUpDownIcon className="size-4 shrink-0 opacity-70" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50">
          <Combobox.Popup aria-label={`${label} options`}
            className="w-(--anchor-width) min-w-80 origin-(--transform-origin) overflow-hidden rounded-lg border bg-popover text-foreground shadow-lg/5 outline-none">
            <div className="flex items-center gap-2 border-b px-3">
              <SearchIcon className="size-4 opacity-60" />
              <Combobox.Input placeholder="Search models…" aria-label={`Search ${label.toLowerCase()}`} className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            </div>
            <Combobox.Empty className="px-3 py-6 text-center text-muted-foreground text-sm empty:hidden">No models match.</Combobox.Empty>
            <Combobox.List className="max-h-80 overflow-y-auto p-1 data-empty:p-0">
              {(g: ModelGroup) => (
                <Combobox.Group key={g.label} items={g.items}>
                  <Combobox.GroupLabel className="px-2 pt-2 pb-1 font-medium text-muted-foreground text-xs">{g.label}</Combobox.GroupLabel>
                  <Combobox.Collection>
                    {(m: ModelOption) => (
                      <Combobox.Item key={m.id} value={m}
                        className={cn('grid cursor-default grid-cols-[1rem_1fr_auto] items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground')}>
                        <Combobox.ItemIndicator><CheckIcon className="size-4" /></Combobox.ItemIndicator>
                        <span className="col-start-2 min-w-0">
                          <span className="block truncate">{m.name}</span>
                          <span className="block truncate font-mono text-muted-foreground text-xs">{m.id}</span>
                        </span>
                        {m.price && <span className="whitespace-nowrap text-muted-foreground text-xs">{m.price}</span>}
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
