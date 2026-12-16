type DbError = { code?: string; message: string } | null;
/** Maps database errors to safe, human messages. Messages raised deliberately by our SQL functions (codes 22023, P0001, P0002) are user-safe. */
export function friendlyDbError(error: NonNullable<DbError>, fallback: string): string {
  switch (error.code) {
    case "23505": return /barcode/i.test(error.message) ? "That barcode is already used by another item."
      : /sku/i.test(error.message) ? "That SKU is already used by another item." : "That name or code is already in use.";
    case "23503": return "This record is linked to other data and cannot be changed this way.";
    case "42501": return "You do not have permission to do this.";
    case "22023": case "P0001": case "P0002": return error.message;
    default: return fallback;
  }
}
