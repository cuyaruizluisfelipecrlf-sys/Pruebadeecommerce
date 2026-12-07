// Panda Pop (Pruebadeecommerce) — catálogo directo a Shopify desde el navegador.
// Aplicado 2026-12-07. Problema que resuelve: en GitHub Pages no existe
// /api/shopify/catalog (lo sirve server.ts con Express) y la página mostraba
// "No se recibió respuesta JSON del servidor".
// Este módulo llama directo a https://{dominio}/api/2026-10/graphql.json con el token
// público de la Storefront API, y devuelve EXACTAMENTE el mismo ShopifyCatalogResponse
// ({ shop, products, collections, fetchedAt }) que hoy devuelve el servidor, usando la
// misma CATALOG_QUERY y los mismos mapShop/mapProduct/mapCollection de server.ts.
// Por eso App.tsx solo cambia la fuente de datos, no la UI ni los tipos.
//
// Configuración: dominio y token llegan como variables de build
// VITE_SHOPIFY_STORE_DOMAIN y VITE_SHOPIFY_STOREFRONT_PUBLIC_TOKEN, inyectadas
// en .github/workflows/deploy.yml desde los Secrets del repo (creados 2026-12-07
// desde los Secrets de Google AI Studio). El token de Storefront es público por
// diseño y termina dentro del bundle; con Secrets no queda escrito en el código.
//
// ALCANCE: esto arregla que SE VEAN todos los productos (catálogo). El carrito
// (/api/shopify/cart y /api/shopify/cart/lines) también pasa por Express y seguirá
// fallando en Pages; es un segundo paso (mover las mutaciones cartCreate/cartLinesAdd
// a este mismo cliente directo) o usar checkout por variante.

import type {
  ShopifyCatalogResponse,
  ShopifyCollection,
  ShopifyImage,
  ShopifyProduct,
  ShopifyShopInfo,
  ShopifyVariant,
} from './types/shopify';

const SHOPIFY_API_VERSION = '2026-10';

// Vite inyecta estas variables en build. Sin el paso 3 del encabezado quedan vacías.
// El dominio puede venir guardado con esquema (https://tienda.myshopify.com) o
// con barra final; se normaliza a solo el hostname, porque fetch construye
// `https://${STORE_DOMAIN}/api/...` y un esquema duplicado (`https://https://...`)
// es una URL inválida que falla en el navegador con "Failed to fetch" sin
// código HTTP. Eso fue exactamente lo que pasó en el primer despliegue.
const STORE_DOMAIN = ((import.meta.env.VITE_SHOPIFY_STORE_DOMAIN as string | undefined) ?? '')
  .trim()
  .replace(/^https?:\/\//i, '')
  .replace(/\/.*$/, '')
  .trim();
const STOREFRONT_TOKEN = (import.meta.env.VITE_SHOPIFY_STOREFRONT_PUBLIC_TOKEN as string | undefined)?.trim() ?? '';

const CATALOG_QUERY = `#graphql
  query GetStorefrontCatalog($productsFirst: Int!, $collectionsFirst: Int!) {
    shop {
      name
      description
      brand {
        slogan
        shortDescription
        logo { image { id url altText width height } }
        squareLogo { image { id url altText width height } }
        colors { primary { background } secondary { background } }
      }
    }
    products(first: $productsFirst) {
      nodes {
        id title handle description availableForSale productType tags
        priceRange {
          minVariantPrice { amount currencyCode }
          maxVariantPrice { amount currencyCode }
        }
        images(first: 10) { nodes { id url altText width height } }
        variants(first: 25) {
          nodes {
            id title availableForSale
            price { amount currencyCode }
            compareAtPrice { amount currencyCode }
            selectedOptions { name value }
            image { id url altText width height }
          }
        }
        collections(first: 10) { nodes { handle } }
      }
    }
    collections(first: $collectionsFirst) {
      nodes {
        id title handle description
        image { id url altText width height }
        products(first: 50) { nodes { handle } }
      }
    }
  }
`;

interface RawGraphQLImage {
  id?: string | null;
  url?: string;
  altText?: string | null;
  width?: number | null;
  height?: number | null;
}

interface RawGraphQLVariant {
  id: string;
  title: string;
  availableForSale: boolean;
  price: { amount: string; currencyCode: string };
  compareAtPrice?: { amount: string; currencyCode: string } | null;
  selectedOptions?: { name: string; value: string }[];
  image?: RawGraphQLImage | null;
}

interface RawGraphQLProduct {
  id: string;
  title: string;
  handle: string;
  description: string;
  availableForSale: boolean;
  productType: string;
  tags: string[];
  priceRange: {
    minVariantPrice: { amount: string; currencyCode: string };
    maxVariantPrice: { amount: string; currencyCode: string };
  };
  images?: { nodes?: RawGraphQLImage[] };
  variants?: { nodes?: RawGraphQLVariant[] };
  collections?: { nodes?: { handle: string }[] };
}

interface RawGraphQLCollection {
  id: string;
  title: string;
  handle: string;
  description: string;
  image?: RawGraphQLImage | null;
  products?: { nodes?: { handle: string }[] };
}

interface RawGraphQLShop {
  name?: string;
  description?: string | null;
  brand?: {
    slogan?: string | null;
    shortDescription?: string | null;
    logo?: { image?: RawGraphQLImage | null } | null;
    squareLogo?: { image?: RawGraphQLImage | null } | null;
    colors?: {
      primary?: { background?: string | null }[] | null;
      secondary?: { background?: string | null }[] | null;
    } | null;
  } | null;
}

function mapImage(raw?: RawGraphQLImage | null): ShopifyImage | null {
  if (!raw || typeof raw.url !== 'string' || !raw.url) return null;
  return {
    id: raw.id ?? null,
    url: raw.url,
    altText: raw.altText ?? null,
    width: typeof raw.width === 'number' ? raw.width : null,
    height: typeof raw.height === 'number' ? raw.height : null,
  };
}

function mapVariant(raw: RawGraphQLVariant): ShopifyVariant {
  return {
    id: raw.id,
    title: raw.title,
    availableForSale: Boolean(raw.availableForSale),
    price: { amount: raw.price.amount, currencyCode: raw.price.currencyCode },
    compareAtPrice: raw.compareAtPrice
      ? { amount: raw.compareAtPrice.amount, currencyCode: raw.compareAtPrice.currencyCode }
      : null,
    selectedOptions: Array.isArray(raw.selectedOptions)
      ? raw.selectedOptions.map((o) => ({ name: o.name, value: o.value }))
      : [],
    image: mapImage(raw.image),
  };
}

function mapProduct(raw: RawGraphQLProduct): ShopifyProduct {
  const images = (raw.images?.nodes ?? [])
    .map((img) => mapImage(img))
    .filter((img): img is ShopifyImage => img !== null);
  const variants = (raw.variants?.nodes ?? []).map(mapVariant);
  return {
    id: raw.id,
    title: raw.title,
    handle: raw.handle,
    description: raw.description || '',
    availableForSale: Boolean(raw.availableForSale),
    productType: raw.productType || '',
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    priceRange: {
      minVariantPrice: raw.priceRange.minVariantPrice,
      maxVariantPrice: raw.priceRange.maxVariantPrice,
    },
    images,
    variants,
    collectionHandles: (raw.collections?.nodes ?? []).map((c) => c.handle),
  };
}

function mapCollection(raw: RawGraphQLCollection): ShopifyCollection {
  return {
    id: raw.id,
    title: raw.title,
    handle: raw.handle,
    description: raw.description || '',
    image: mapImage(raw.image),
    productHandles: (raw.products?.nodes ?? []).map((p) => p.handle),
  };
}

function mapShop(raw?: RawGraphQLShop | null): ShopifyShopInfo | null {
  if (!raw || typeof raw.name !== 'string') return null;
  return {
    name: raw.name,
    description: raw.description || '',
    slogan: raw.brand?.slogan ?? null,
    shortDescription: raw.brand?.shortDescription ?? null,
    logo: mapImage(raw.brand?.logo?.image),
    squareLogo: mapImage(raw.brand?.squareLogo?.image),
    primaryColor: raw.brand?.colors?.primary?.[0]?.background ?? null,
    secondaryColor: raw.brand?.colors?.secondary?.[0]?.background ?? null,
  };
}

/** Catálogo directo a Shopify, sin servidor. Devuelve lo mismo que /api/shopify/catalog. */
export async function fetchShopifyCatalogDirect(): Promise<ShopifyCatalogResponse> {
  if (!STORE_DOMAIN || !STOREFRONT_TOKEN) {
    throw new Error(
      'Faltan VITE_SHOPIFY_STORE_DOMAIN o VITE_SHOPIFY_STOREFRONT_PUBLIC_TOKEN en el build.',
    );
  }
  const res = await fetch(`https://${STORE_DOMAIN}/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': STOREFRONT_TOKEN,
    },
    body: JSON.stringify({
      query: CATALOG_QUERY,
      variables: { productsFirst: 50, collectionsFirst: 25 },
    }),
  });
  const text = await res.text();
  let json: { data?: {
    shop?: RawGraphQLShop | null;
    products?: { nodes?: RawGraphQLProduct[] };
    collections?: { nodes?: RawGraphQLCollection[] };
  }; errors?: { message: string }[] };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new Error(`Shopify devolvió una respuesta no JSON (HTTP ${res.status}).`);
  }
  if (!res.ok || json.errors?.length || !json.data) {
    throw new Error(json.errors?.[0]?.message || `Shopify devolvió HTTP ${res.status}.`);
  }
  return {
    shop: mapShop(json.data.shop),
    products: (json.data.products?.nodes ?? []).map(mapProduct),
    collections: (json.data.collections?.nodes ?? []).map(mapCollection),
    fetchedAt: new Date().toISOString(),
  };
}
