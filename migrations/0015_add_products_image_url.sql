-- Uploaded product images live in R2 and are served at /images/products/<key>.
-- When image_url is set it takes precedence over the legacy bundled image_key.
ALTER TABLE products ADD COLUMN image_url TEXT;
