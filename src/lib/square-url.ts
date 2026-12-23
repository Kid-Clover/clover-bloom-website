// Square Online product page URLs look like
//   https://drinkkidclover.square.site/product/<slug>/<SQUARE_ITEM_ID>
// Square finds the page by the item ID; the slug is only cosmetic, so we use
// our own product ID for it.

const SQUARE_PRODUCT_BASE = "https://drinkkidclover.square.site/product";

export function squareProductUrl(productId: string, squareItemId: string): string {
  return `${SQUARE_PRODUCT_BASE}/${productId}/${squareItemId}`;
}

// Pulls the Square item ID out of a stored URL (its last path segment).
// Also accepts a bare ID, so admins can paste either.
export function squareItemIdFromInput(input: string): string {
  const trimmed = input.trim();
  const last = trimmed.replace(/\/+$/, "").split("/").pop() ?? "";
  return last.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}
