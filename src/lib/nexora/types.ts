// Shared domain types. Booking rows in the database use the SQL functions as the source of truth.
export type Category = "restaurant" | "hotel" | "apartment" | "beauty";

export type Row = Record<string, string | number> & { id: string };
