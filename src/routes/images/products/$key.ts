import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

// Serves admin-uploaded product images from R2 at /images/products/<key>.
// Keys are unique per upload, so responses can be cached forever.
export const Route = createFileRoute("/images/products/$key")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const key = params.key;
        if (!/^[a-z0-9-]+\.(png|jpg|webp|gif)$/.test(key)) {
          return new Response("Not found", { status: 404 });
        }

        const object = await (env as Cloudflare.Env).PRODUCT_IMAGES.get(key, {
          onlyIf: request.headers,
        });
        if (!object) return new Response("Not found", { status: 404 });

        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set("etag", object.httpEtag);
        headers.set("cache-control", "public, max-age=31536000, immutable");

        // onlyIf matched an If-None-Match / If-Modified-Since: no body returned.
        if (!("body" in object)) {
          return new Response(null, { status: 304, headers });
        }
        return new Response(object.body, { headers });
      },
    },
  },
});
