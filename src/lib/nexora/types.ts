// Domain types for the NEXORA prototype. Shaped to map 1:1 onto future Supabase tables.
export type Category = "restaurant" | "hotel" | "apartment" | "beauty";
export type ApprovalStatus = "approved" | "pending" | "suspended";

export interface Business {
  id: string;
  name: string;
  category: Category;
  commune: string;
  address: string;
  phone: string;
  hours: string;
  status: ApprovalStatus;
  active: boolean;
  image: string;
  tagline: string;
}

export type FieldType = "text" | "number" | "select" | "date" | "time" | "textarea";
export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
}

export type Row = Record<string, string | number> & { id: string };

export interface ModuleDef {
  id: string;
  label: string;
  description: string;
  /** Columns shown in the table (keys of the row). */
  columns: { key: string; label: string; format?: "money" | "status" }[];
  fields: FieldDef[];
  /** Ordered list of statuses; clicking a status cycles to the next one. */
  statuses?: string[];
  statusKey?: string;
  filterKey?: string;
  /** When set, new rows are checked by the availability rules before being saved. */
  bookingRule?: "table" | "room" | "listing" | "slot";
  rows: Row[];
}
