"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  countActiveFilters,
  defaultFilterState,
  filtersEqual,
  getToolbarFilterChips,
  isIssueFilterFieldActive,
  normalizeIssuesFilterState,
  removeFilterChip,
  toIssueQueryFilters,
  type ActiveFilterChip,
  type IssuesFilterState,
} from "@/lib/issue-filters";
import {
  ADVANCED_ISSUE_FILTER_FIELDS,
  ISSUE_FILTER_CATEGORY_LABELS,
  ISSUE_FILTER_CATEGORY_ORDER,
  PRIMARY_ISSUE_FILTER_IDS,
  type IssueFilterFieldId,
} from "@/config/issue-filter-catalog";
import { ColumnSelector, type ColumnOption } from "@/components/issues/ColumnSelector";
import { ActiveFilterChips } from "@/components/issues/filters/ActiveFilterChips";
import { FilterValueControl } from "@/components/issues/filters/FilterValueControl";
import { MultiSelectFilter } from "@/components/issues/filters/MultiSelectFilter";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { dashboardBtnSecondary, dashboardInput } from "@/components/issues/dashboard-ui";
import { issueQueryFiltersToRpcPayload } from "@/lib/issues/filter-rpc";

export type { IssuesFilterState };

type IssueFiltersProps = {
  value: IssuesFilterState;
  onChange: (next: IssuesFilterState) => void;
  /** Restored by Reset Filters (defaults to empty filter state). */
  resetState?: IssuesFilterState;
  /** When true, suggestion values come from soft-deleted issues only. */
  recycleBinOnly?: boolean;
  /** Buttons for the whole list, shown at the end of the filter row. */
  actions?: ReactNode;
  columns?: ColumnOption[];
  visibleKeys?: Set<string>;
  columnOrder?: string[];
  onToggleColumn?: (key: string) => void;
  onReorderColumns?: (fromId: string, toId: string) => void;
  onShowAllColumns?: () => void;
  onHideAllColumns?: () => void;
  onShowEssentialColumns?: () => void;
  onResetColumns?: () => void;
  onResetColumnOrder?: () => void;
  isColumnLocked?: (key: string) => boolean;
};

function focusFilterControl(fieldId: IssueFilterFieldId) {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-filter-field="${fieldId}"]`)?.focus();
  });
}

export function IssueFilters({
  value,
  onChange,
  resetState,
  recycleBinOnly = false,
  actions,
  columns,
  visibleKeys,
  columnOrder,
  onToggleColumn,
  onReorderColumns,
  onShowAllColumns,
  onHideAllColumns,
  onShowEssentialColumns,
  onResetColumns,
  onResetColumnOrder,
  isColumnLocked,
}: IssueFiltersProps) {
  const applyChange = (patch: Partial<IssuesFilterState>) => {
    onChange(normalizeIssuesFilterState({ ...value, ...patch }));
  };

  const toolbarChips = useMemo(() => getToolbarFilterChips(value), [value]);
  const activeCount = useMemo(() => countActiveFilters(value), [value]);
  const suggestionFilters = useMemo(
    () =>
      issueQueryFiltersToRpcPayload(toIssueQueryFilters(value), {
        recycleBinOnly: recycleBinOnly || undefined,
      }),
    [value, recycleBinOnly],
  );

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(ISSUE_FILTER_CATEGORY_ORDER.map((c) => [c, true])),
  );

  const activeAdvancedCount = useMemo(
    () => ADVANCED_ISSUE_FILTER_FIELDS.filter((f) => isIssueFilterFieldActive(value, f.id)).length,
    [value],
  );

  const groupedAdvanced = useMemo(
    () =>
      ISSUE_FILTER_CATEGORY_ORDER.map((category) => ({
        category,
        label: ISSUE_FILTER_CATEGORY_LABELS[category],
        fields: ADVANCED_ISSUE_FILTER_FIELDS.filter((f) => f.category === category),
      })).filter((g) => g.fields.length > 0),
    [],
  );

  // Only worth offering when the page was opened from a link that carried filters, and they have changed since.
  const canReset =
    !!resetState && !filtersEqual(resetState, defaultFilterState()) && !filtersEqual(resetState, value);
  const clearAll = () => onChange(defaultFilterState());
  const resetFilters = () => {
    onChange(normalizeIssuesFilterState(resetState ?? defaultFilterState()));
    setAdvancedOpen(false);
    setMobileOpen(false);
  };

  const handleRemoveChip = (chip: ActiveFilterChip) => {
    onChange(normalizeIssuesFilterState(removeFilterChip(value, chip)));
  };

  const handleEditField = (fieldId: IssueFilterFieldId) => {
    if (!PRIMARY_ISSUE_FILTER_IDS.includes(fieldId)) {
      setAdvancedOpen(true);
      const field = ADVANCED_ISSUE_FILTER_FIELDS.find((f) => f.id === fieldId);
      if (field) setOpenSections((prev) => ({ ...prev, [field.category]: true }));
    }
    focusFilterControl(fieldId);
  };

  const searchBox = (
    <div className="relative min-w-0 flex-1 basis-56">
      <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
      <input
        type="search"
        value={value.globalSearch}
        onChange={(e) => applyChange({ globalSearch: e.target.value })}
        placeholder="Search vehicle, IMEI, ticket or issue"
        className={`${dashboardInput} pl-9`}
        aria-label="Search"
        data-filter-field="globalSearch"
      />
    </div>
  );

  const primaryBar = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <FilterValueControl fieldId="date" state={value} onChange={(next) => onChange(normalizeIssuesFilterState(next))} />

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-soft">Vehicle</span>
        <MultiSelectFilter
          values={value.vehicleNumber}
          onChange={(next) => applyChange({ vehicleNumber: next })}
          placeholder="Any vehicle"
          suggestionField="vehicle_number"
          suggestionFilters={suggestionFilters}
          aria-label="Vehicle Number"
          data-filter-field="vehicleNumber"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-soft">IMEI</span>
        <MultiSelectFilter
          values={value.deviceImei}
          onChange={(next) => applyChange({ deviceImei: next })}
          placeholder="Any IMEI"
          suggestionField="imei"
          suggestionFilters={suggestionFilters}
          aria-label="IMEI"
          data-filter-field="deviceImei"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-soft">Issue type</span>
        <MultiSelectFilter
          values={value.issueType}
          onChange={(next) => applyChange({ issueType: next })}
          placeholder="Any type"
          suggestionField="issue_type"
          suggestionFilters={suggestionFilters}
          aria-label="Issue Type"
          data-filter-field="issueType"
        />
      </label>
    </div>
  );

  const advancedPanel = (
    <div className="space-y-2">
      {groupedAdvanced.map((group) => {
        const open = openSections[group.category] !== false;
        return (
          <section
            key={group.category}
            className="overflow-hidden rounded-lg border border-line"
          >
            <button
              type="button"
              className="flex w-full items-center justify-between bg-subtle px-3 py-2 text-left text-sm font-medium text-ink"
              aria-expanded={open}
              onClick={() =>
                setOpenSections((prev) => ({ ...prev, [group.category]: !open }))
              }
            >
              <span>{group.label}</span>
              <Icon name="down" className={`h-4 w-4 text-ink-muted ${open ? "rotate-180" : ""}`} />
            </button>
            {open ? (
              <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
                {group.fields.map((field) => (
                  <FilterValueControl
                    key={field.id}
                    fieldId={field.id}
                    state={value}
                    suggestionFilters={suggestionFilters}
                    onChange={(next) => onChange(normalizeIssuesFilterState(next))}
                  />
                ))}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        {searchBox}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${dashboardBtnSecondary} lg:hidden`}
            onClick={() => setMobileOpen(true)}
          >
            Filters{activeCount > 0 ? ` (${activeCount})` : ""}
          </button>
          <button
            type="button"
            className={`${dashboardBtnSecondary} max-lg:hidden`}
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
          >
            {advancedOpen ? "Hide advanced filters" : "Advanced Filters"}
            {activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ""}
          </button>
          {columns ? (
            <ColumnSelector
              columns={columns}
              visibleKeys={visibleKeys ?? new Set()}
              columnOrder={columnOrder ?? columns.map((c) => c.key)}
              onToggleColumn={onToggleColumn ?? (() => {})}
              onReorderColumns={onReorderColumns ?? (() => {})}
              onShowAll={onShowAllColumns ?? (() => {})}
              onHideAll={onHideAllColumns ?? (() => {})}
              onShowEssential={onShowEssentialColumns}
              onResetVisibility={onResetColumns ?? (() => {})}
              onResetColumnOrder={onResetColumnOrder ?? (() => {})}
              isColumnLocked={isColumnLocked}
            />
          ) : null}
          {actions}
        </div>
      </div>

      <div className="hidden space-y-3 lg:block">
        {primaryBar}
        {advancedOpen ? advancedPanel : null}
      </div>

      {activeCount > 0 || canReset ? (
        <div className="flex flex-wrap items-center gap-2">
          <ActiveFilterChips
            chips={toolbarChips}
            onRemoveChip={handleRemoveChip}
            onEditField={(id) => (window.matchMedia("(min-width: 1024px)").matches ? handleEditField(id) : setMobileOpen(true))}
          />
          {activeCount > 0 ? (
            <Button variant="ghost" size="xs" onClick={clearAll}>
              Clear all
            </Button>
          ) : null}
          {canReset ? (
            <Button variant="ghost" size="xs" onClick={resetFilters}>
              Reset filters
            </Button>
          ) : null}
        </div>
      ) : null}

      <Sheet
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title="Filters"
        description="Results update as you choose."
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {activeCount > 0 ? (
              <Button variant="secondary" onClick={clearAll}>
                Clear all
              </Button>
            ) : null}
            {canReset ? (
              <Button variant="secondary" onClick={resetFilters}>
                Reset filters
              </Button>
            ) : null}
            <Button onClick={() => setMobileOpen(false)}>Show results</Button>
          </div>
        }
      >
        <div className="space-y-6">
          {primaryBar}
          <div>
            <h3 className="mb-3 text-sm font-medium text-ink">Advanced filters</h3>
            {advancedPanel}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
