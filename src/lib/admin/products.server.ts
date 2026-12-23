import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { requireAdmin } from "./require-admin.server";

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
  square_url: string;
  square_variation_id?: string;
  color: string;
  image_key: string;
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
              square_url, square_variation_id, color, image_key,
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

    if (data.isNew) {
      await db
        .prepare(
          `INSERT INTO products
            (id, name, tagline, description, ingredients, price_cents,
             square_url, square_variation_id, color, image_key,
             sort_order, active, sold_out, parent_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          data.id, data.name, data.tagline, data.description, ingredients,
          data.price_cents, data.square_url, data.square_variation_id ?? null,
          data.color, data.image_key,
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
            color = ?, image_key = ?, sort_order = ?, active = ?, sold_out = ?,
            parent_id = ?
           WHERE id = ?`
        )
        .bind(
          data.name, data.tagline, data.description, ingredients,
          data.price_cents, data.square_url, data.square_variation_id ?? null,
          data.color, data.image_key,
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
