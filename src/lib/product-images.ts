// Resolves the image to show for a product.
//
// New products: the admin uploads an image, it is stored in R2 and the
// product row's `image_url` points at it (e.g. /images/products/<key>).
// Legacy products: `image_key` maps to an image bundled in src/assets.
// `image_url` wins when both are set.

import pinkPopPotion from "@/assets/product-pink-pop-potion.png";
import pixieDust from "@/assets/product-pixie-dust.png";
import threeSimples from "@/assets/product-3-simples.png";
import sixSimples from "@/assets/product-6-simples.png";
import dayDreamers from "@/assets/product-day-dreamers.png";
import tinyRecess from "@/assets/product-tiny-recess.png";
import tigersEye from "@/assets/product-tigers-eye.png";
import crystalCauldron from "@/assets/product-crystal-cauldron.png";
import dragonflies from "@/assets/product-dragonflies.png";
import griffinsGold from "@/assets/product-griffins-gold.png";
import ogressLantern from "@/assets/product-ogress-lantern.png";
import prismatic from "@/assets/product-prismatic.png";
import earlyGirl from "@/assets/product-early-girl.png";
import napOnTap from "@/assets/product-nap-on-tap.png";
import southside from "@/assets/product-southside.png";
import saturdayMorning from "@/assets/product-saturday-morning.png";
import alphabetAuras from "@/assets/product-alphabet-auras.png";

const bundledImages: Record<string, string> = {
  "pink-pop-potion": pinkPopPotion,
  "day-dreamer": dayDreamers,
  "tiny-recess": tinyRecess,
  "tigers-eye-ginger": tigersEye,
  "crystal-cauldron-chamomile": crystalCauldron,
  "dragonflies-society-rose-hips": dragonflies,
  "griffins-gold-lemon-verbena": griffinsGold,
  "ogress-lantern-lemon-balm": ogressLantern,
  "pixie-dust-peppermint": pixieDust,
  "3-simples": threeSimples,
  "6-simples": sixSimples,
  "prismatic": prismatic,
  "early-girl": earlyGirl,
  "nap-on-tap": napOnTap,
  "southside": southside,
  "saturday-morning": saturdayMorning,
  "alphabet-auras": alphabetAuras,
};

export function productImageSrc(p: {
  imageUrl?: string | null;
  imageKey?: string | null;
}): string | undefined {
  if (p.imageUrl) return p.imageUrl;
  if (p.imageKey) return bundledImages[p.imageKey];
  return undefined;
}

export const PRODUCT_IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
