import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { requireAdmin } from "./require-admin.server";
import { squareProductUrl } from "@/lib/square-url";
import { PRODUCT_IMAGE_TYPES, MAX_PRODUCT_IMAGE_BYTES } from "@/lib/product-images";

export type AdminProduct = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  ingredients: string; // raw JSON — parse on client
  price_cents: number;
  square_url: string;
  square_variation_id: string | null;
  color: "clover" | "lavender" | "yellow-crayon" | "olive";
  image_key: string;
  image_url: string | null;
  sort_order: number;
  active: number;
  sold_out: number;
  parent_id: string | null;
};

export type ProductInput = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  ingredients: string[]; // array — server serialises to JSON
  price_cents: number;
  square_item_id: string; // server builds square_url from this + id
  square_variation_id?: string;
  color: string;
  image_key: string;
  image_url?: string;
  sort_order: number;
  active: boolean;
  sold_out: boolean;
  parent_id?: string;
  isNew: boolean; // true = INSERT, false = UPDATE
};

export const adminGetAllProducts = createServerFn().handler(async () => {
  await requireAdmin();
  const db = (env as Cloudflare.Env).DB;
  const { results } = await db
    .prepare(
      `SELECT id, name, tagline, description, ingredients, price_cents,
              square_url, square_variation_id, color, image_key, image_url,
              sort_order, active, sold_out, parent_id
       FROM products
       ORDER BY sort_order, name`
    )
    .all<AdminProduct>();
  return results;
});

export const adminSaveProduct = createServerFn().handler(
  async ({ data }: { data: ProductInput }) => {
    await requireAdmin();
    const db = (env as Cloudflare.Env).DB;
    const ingredients = JSON.stringify(data.ingredients);
    if (!/^[A-Z0-9]+$/.test(data.square_item_id)) {
      throw new Error("Square item ID should be letters and numbers only");
    }
    const squareUrl = squareProductUrl(data.id, data.square_item_id);

    if (data.isNew) {
      await db
        .prepare(
          `INSERT INTO products
            (id, name, tagline, description, ingredients, price_cents,
             square_url, square_variation_id, color, image_key, image_url,
             sort_order, active, sold_out, parent_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          data.id, data.name, data.tagline, data.description, ingredients,
          data.price_cents, squareUrl, data.square_variation_id ?? null,
          data.color, data.image_key, data.image_url ?? null,
          data.sort_order, data.active ? 1 : 0, data.sold_out ? 1 : 0,
          data.parent_id ?? null
        )
        .run();
    } else {
      await db
        .prepare(
          `UPDATE products SET
            name = ?, tagline = ?, description = ?, ingredients = ?,
            price_cents = ?, square_url = ?, square_variation_id = ?,
            color = ?, image_key = ?, image_url = ?, sort_order = ?, active = ?, sold_out = ?,
            parent_id = ?
           WHERE id = ?`
        )
        .bind(
          data.name, data.tagline, data.description, ingredients,
          data.price_cents, squareUrl, data.square_variation_id ?? null,
          data.color, data.image_key, data.image_url ?? null,
          data.sort_order, data.active ? 1 : 0, data.sold_out ? 1 : 0,
          data.parent_id ?? null,
          data.id
        )
        .run();
    }
  }
);

export type SquareCatalogVariation = {
  variationId: string;
  itemName: string;
  variationName: string;
};

type SquareCatalogObject = {
  id: string;
  type: string;
  item_data?: {
    name?: string;
    variations?: Array<{
      id: string;
      item_variation_data?: { name?: string };
    }>;
  };
};

export const adminGetSquareCatalogVariations = createServerFn().handler(async (): Promise<SquareCatalogVariation[]> => {
  await requireAdmin();
  const token = (env as Cloudflare.Env).SQUARE_ACCESS_TOKEN;
  const variations: SquareCatalogVariation[] = [];
  let cursor: string | undefined;

  do {
    const url = new URL("https://connect.squareup.com/v2/catalog/list");
    url.searchParams.set("types", "ITEM");
    if (cursor) url.searchParams.set("cursor", cursor);

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        "Square-Version": "2025-01-23",
      },
    });

    if (!res.ok) throw new Error(`Square API error: ${res.status}`);

    const body = await res.json() as { objects?: SquareCatalogObject[]; cursor?: string };
    cursor = body.cursor;

    for (const item of body.objects ?? []) {
      const itemName = item.item_data?.name ?? "Unknown";
      for (const v of item.item_data?.variations ?? []) {
        variations.push({
          variationId: v.id,
          itemName,
          variationName: v.item_variation_data?.name ?? "Regular",
        });
      }
    }
  } while (cursor);

  return variations.sort((a, b) => a.itemName.localeCompare(b.itemName));
});

export const adminDeleteProduct = createServerFn({ method: "POST" }).handler(
  async ({ data }: { data: { id: string } }) => {
    await requireAdmin();
    const db = (env as Cloudflare.Env).DB;

    // D1 enforces foreign keys, so rows that point at this product have to be
    // removed with it. Bundles (3/6 Simples) let shoppers pick the same tea
    // more than once, so dropping one tea from a bundle is safe, unless it
    // is the bundle's last remaining choice.
    const { results: emptiedBundles } = await db
      .prepare(
        `SELECT p.name FROM product_modifier_options o
         JOIN products p ON p.id = o.product_id
         WHERE o.option_product_id = ?
           AND (SELECT COUNT(*) FROM product_modifier_options o2
                WHERE o2.product_id = o.product_id) = 1`
      )
      .bind(data.id)
      .all<{ name: string }>();
    if (emptiedBundles.length > 0) {
      throw new Error(
        `This is the only tea left in ${emptiedBundles.map((b) => b.name).join(" and ")}. ` +
          `Delete that bundle first, or uncheck "Active" to hide this tea instead.`
      );
    }

    const { results: children } = await db
      .prepare("SELECT name FROM products WHERE parent_id = ? ORDER BY sort_order")
      .bind(data.id)
      .all<{ name: string }>();
    if (children.length > 0) {
      throw new Error(
        `This product has sizes (${children.map((c) => c.name).join(", ")}). ` +
          `Delete those first, or uncheck "Active" to hide it instead.`
      );
    }

    // Remove it from any bundles it's a choice in, remove its own bundle
    // setup if it is a bundle, then the product itself. One transaction.
    await db.batch([
      db.prepare("DELETE FROM product_modifier_options WHERE option_product_id = ?").bind(data.id),
      db.prepare("DELETE FROM product_modifier_options WHERE product_id = ?").bind(data.id),
      db.prepare("DELETE FROM product_modifier_groups WHERE product_id = ?").bind(data.id),
      db.prepare("DELETE FROM products WHERE id = ?").bind(data.id),
    ]);
  }
);

// Uploads a product image to R2 and returns the URL it is served at.
// The URL is saved on the product when the admin form is saved.
export const adminUploadProductImage = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Expected form data");
    return data;
  })
  .handler(async ({ data }): Promise<{ url: string }> => {
    await requireAdmin();

    const file = data.get("file");
    if (!(file instanceof File)) throw new Error("No image file was sent");

    const ext = PRODUCT_IMAGE_TYPES[file.type];
    if (!ext) throw new Error("Image must be a PNG, JPEG, WebP or GIF");
    if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
      throw new Error("Image must be 10 MB or smaller");
    }

    const productId = String(data.get("productId") ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 60);
    // Unique key per upload so browsers/CDN can cache each image forever.
    const key = `${productId || "product"}-${Date.now().toString(36)}-${crypto
      .randomUUID()
      .slice(0, 8)}.${ext}`;

    await (env as Cloudflare.Env).PRODUCT_IMAGES.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type },
    });

    return { url: `/images/products/${key}` };
  });
