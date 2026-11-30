"use client";

import { useCallback, useMemo, useState } from "react";
import { SlidersHorizontal, X, RefreshCw } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { SearchResult } from "@/lib/types";

interface FiltersProps {
  searchResult: SearchResult | null;
  selectedOperator: string | null;
  selectedType: string | null;
  onOperatorChange: (operator: string | null) => void;
  onTypeChange: (type: string | null) => void;
  /** Commit a new radius (km) — re-runs the search with an updated radius token. */
  onRadiusCommit?: (radiusKm: number) => void;
}

export default function Filters({
  searchResult,
  selectedOperator,
  selectedType,
  onOperatorChange,
  onTypeChange,
  onRadiusCommit,
}: FiltersProps) {
  const [radiusValue, setRadiusValue] = useState<string>("");

  const types = useMemo(() => {
    if (!searchResult) return [];
    return Object.entries(searchResult.stats.types).sort(([, a], [, b]) => b - a);
  }, [searchResult]);

  const operators = useMemo(() => {
    if (!searchResult) return [];
    return Object.entries(searchResult.stats.operators).sort(([, a], [, b]) => b - a);
  }, [searchResult]);

  const parsed = searchResult?.query;
  // Show the searched scope, never an individual result. `buildLocationQuery`
  // reads exactly one anchor plus an optional country, so mirror that here.
  const anchor = parsed?.near || parsed?.region;
  const nearLabel =
    [anchor, parsed?.country]
      .filter(Boolean)
      .join(", ")
      .replace(/_/g, " ") || "—";
  const radiusLabel = parsed?.radius || 0;
  // A radius only means something around a point. Region/country searches use
  // the polygon's own bounds, so editing a radius there would be a no-op and
  // misleading.
  const canEditRadius = Boolean(parsed?.near && onRadiusCommit);

  const handleClearFilters = useCallback(() => {
    onOperatorChange(null);
    onTypeChange(null);
  }, [onOperatorChange, onTypeChange]);

  // Radius commits happen on Enter or blur — clear the draft if invalid.
  const commitRadius = useCallback(() => {
    const next = Number(radiusValue);
    if (
      onRadiusCommit &&
      Number.isFinite(next) &&
      next >= 1 &&
      next <= 500 &&
      next !== radiusLabel
    ) {
      onRadiusCommit(next);
    }
    setRadiusValue("");
  }, [onRadiusCommit, radiusValue, radiusLabel]);

  const hasFilters = Boolean(selectedOperator || selectedType);

  if (!searchResult) {
    return (
      <div className="filters-panel" aria-label="Filters">
        <div className="filters-empty">
          <svg className="filters-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <SlidersHorizontal size={24} />
          </svg>
          <p>Run a search to filter results.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="filters-panel" aria-label="Filters">
      <section className="filters-section">
        <div className="filters-header">
          <span className="filters-title">Asset types</span>
          <span className="filters-count">{types.reduce((s, [, c]) => s + c, 0)}</span>
        </div>
        <div className="filters-list">
          {types.length === 0 ? (
            <div className="filter-item" role="button" aria-disabled="true">
              <span className="filter-name">No types</span>
              <span className="filter-count">0</span>
            </div>
          ) : (
            types.map(([type, count]) => (
              <button
                key={type}
                type="button"
                className={cn(
                  "filter-item",
                  selectedType === type ? "active" : "",
                )}
                aria-pressed={selectedType === type}
                onClick={() =>
                  onTypeChange(selectedType === type ? null : type)
                }
              >
                <span className="filter-name">{type.replace(/_/g, " ")}</span>
                <span className="filter-count">{count}</span>
              </button>
            ))
          )}
          {hasFilters && selectedType && (
            <button
              type="button"
              className="filter-item filter-item-remove"
              onClick={() => onTypeChange(null)}
              title="Remove type filter"
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </section>

      <section className="filters-section">
        <div className="filters-header">
          <span className="filters-title">Operators</span>
          <span className="filters-count">{operators.reduce((s, [, c]) => s + c, 0)}</span>
        </div>
        <div className="filters-list">
          {operators.length === 0 ? (
            <div className="filter-item" role="button" aria-disabled="true">
              <span className="filter-name">No operators</span>
              <span className="filter-count">0</span>
            </div>
          ) : (
            operators.map(([operator, count]) => (
              <button
                key={operator}
                type="button"
                className={cn(
                  "filter-item",
                  selectedOperator === operator ? "active" : "",
                )}
                aria-pressed={selectedOperator === operator}
                onClick={() =>
                  onOperatorChange(
                    selectedOperator === operator ? null : operator,
                  )
                }
              >
                <span className="filter-name">{operator}</span>
                <span className="filter-count">{count}</span>
              </button>
            ))
          )}
          {hasFilters && selectedOperator && (
            <button
              type="button"
              className="filter-item filter-item-remove"
              onClick={() => onOperatorChange(null)}
              title="Remove operator filter"
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </section>

      <section className="filters-section">
        <div className="filters-header">
          <span className="filters-title">
            {canEditRadius ? "Radius search" : "Scope"}
          </span>
          {canEditRadius && (
            <span className="filters-count">{radiusLabel} km</span>
          )}
        </div>
        <div className="filters-list">
          <div className="filter-item" style={{ cursor: "default" }}>
            <div className="query-debug">
              <div className="query-param">
                <span className="param-key">Place</span>
                <span className="param-value">{nearLabel}</span>
              </div>
              {canEditRadius ? (
                <div className="query-param radius-param">
                  <span className="param-key">Radius</span>
                  <div className="radius-input-wrapper">
                    <input
                      className="radius-input"
                      type="number"
                      min="1"
                      max="500"
                      step="1"
                      value={radiusValue || radiusLabel}
                      onChange={(e) => setRadiusValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          commitRadius();
                        }
                      }}
                      onBlur={commitRadius}
                      placeholder={radiusLabel.toString()}
                      aria-label="Radius in kilometres (1 to 500)"
                      title="Radius is in kilometres — Enter commits a new radius token to the query"
                    />
                    <span className="radius-unit">km</span>
                  </div>
                </div>
              ) : (
                <div className="query-param">
                  <span className="param-key">Radius</span>
                  <span className="param-value">
                    Not used — this search is bounded by the place outline.
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {hasFilters && (
        <div className="filters-section filters-section-clear">
          <button
            type="button"
            className="filter-item filter-item-clear"
            onClick={handleClearFilters}
          >
            <RefreshCw size={14} strokeWidth={2} className="mr-1" aria-hidden="true" />
            Clear filters
          </button>
        </div>
      )}

      <div className="filters-footer">
        <p className="filters-footer-note">
          {searchResult.stats.total} result{searchResult.stats.total !== 1 ? "s" : ""}
        </p>
        <div className="filters-footer-nav">
          <Link href="/docs">Docs</Link>
          <Link href="/types">Types</Link>
        </div>
      </div>
    </div>
  );
}
