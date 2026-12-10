import {
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  tableFeatures,
  type CellContext,
  type ColumnDef,
  type Row,
  type RowData,
} from '@tanstack/react-table'

/**
 * The table features every entity list uses. TanStack Table 9 bundles only the features a table
 * registers, and its types follow the same list, so one shared object keeps the column builders
 * and `DataTable` in agreement.
 *
 * Sorting, filtering and pagination happen on the node. The table never sorts or filters rows, so
 * those features are left out. Pagination is in only for `rowCount` and the "all rows on this page"
 * selection calls.
 */
export const entityTableFeatures = tableFeatures({
  rowSelectionFeature,
  columnVisibilityFeature,
  columnSizingFeature,
  columnResizingFeature,
  rowPaginationFeature,
})

export type EntityTableFeatures = typeof entityTableFeatures

export type EntityColumnDef<
  TData extends RowData,
  TValue = unknown,
> = ColumnDef<EntityTableFeatures, TData, TValue>

export type EntityRow<TData extends RowData> = Row<EntityTableFeatures, TData>

export type EntityCellContext<
  TData extends RowData,
  TValue = unknown,
> = CellContext<EntityTableFeatures, TData, TValue>
