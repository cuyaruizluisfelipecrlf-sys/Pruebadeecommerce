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
// también se mueve aquí (segundo paso, aplicado 2026-12-07): las mutaciones
// cartCreate/cartLinesAdd/cartLinesUpdate/cartLinesRemove y la consulta del
// carrito ya no pasan por /api/shopify/cart* de Express, que no existe en
// GitHub Pages. Llaman directo a la Storefront API desde el navegador, con
// las mismas queries, el mismo fragmento CartFields y el mismo mapeo que
// server.ts, así que App.tsx devuelve el mismo ShopifyCart. El checkout
// sigue siendo el checkoutUrl de Shopify (enlace externo), sin cambios.

import type {
  ShopifyCart,
  ShopifyCartLine,
  ShopifyCartLineInput,
  ShopifyCatalogResponse,
  ShopifyCollection,
  ShopifyImage,
  ShopifyMoney,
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

// ---------------------------------------------------------------------------
// Carrito directo a Shopify (sin Express). Misma lógica que server.ts.
// ---------------------------------------------------------------------------

const HOSTNAME_RE =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const CART_GID_RE = /^gid:\/\/shopify\/Cart\/[A-Za-z0-9?=&_/-]+$/;
const VARIANT_GID_RE = /^gid:\/\/shopify\/ProductVariant\/\d+$/;
const CART_LINE_GID_RE = /^gid:\/\/shopify\/CartLine\/[A-Za-z0-9?=&_/-]+$/;

function createCartError(message: string, code: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function isValidCheckoutUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && HOSTNAME_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

interface RawGraphQLCartUserError {
  field?: string[] | null;
  message?: string;
  code?: string | null;
}

interface RawGraphQLCartLine {
  id: string;
  quantity: number;
  cost?: {
    amountPerQuantity?: ShopifyMoney | null;
    subtotalAmount?: ShopifyMoney | null;
    totalAmount?: ShopifyMoney | null;
  } | null;
  merchandise?: {
    id?: string;
    title?: string;
    availableForSale?: boolean;
    price?: ShopifyMoney;
    image?: RawGraphQLImage | null;
    product?: {
      id?: string;
      title?: string;
      handle?: string;
      images?: { nodes?: RawGraphQLImage[] };
    } | null;
  } | null;
}

interface RawGraphQLCart {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  cost?: {
    subtotalAmount?: ShopifyMoney | null;
    totalAmount?: ShopifyMoney | null;
    totalTaxAmount?: ShopifyMoney | null;
  } | null;
  lines?: { nodes?: RawGraphQLCartLine[] };
}

function mapCartLine(raw: RawGraphQLCartLine): ShopifyCartLine | null {
  const merch = raw.merchandise;
  if (!merch || !merch.id || !merch.product?.id) return null;
  const fallbackPrice: ShopifyMoney = merch.price ?? { amount: '0.00', currencyCode: 'PEN' };
  const unitPrice = raw.cost?.amountPerQuantity ?? fallbackPrice;
  const subtotalAmount = raw.cost?.subtotalAmount ?? unitPrice;
  const totalAmount = raw.cost?.totalAmount ?? subtotalAmount;
  const image = mapImage(merch.image) ?? mapImage(merch.product.images?.nodes?.[0] ?? null);
  return {
    id: raw.id,
    quantity: Number(raw.quantity) || 0,
    merchandiseId: merch.id,
    variantTitle: merch.title || 'Default Title',
    availableForSale: Boolean(merch.availableForSale),
    productId: merch.product.id,
    productTitle: merch.product.title || 'Producto',
    productHandle: merch.product.handle || '',
    image,
    unitPrice: { amount: unitPrice.amount, currencyCode: unitPrice.currencyCode },
    subtotalAmount: { amount: subtotalAmount.amount, currencyCode: subtotalAmount.currencyCode },
    totalAmount: { amount: totalAmount.amount, currencyCode: totalAmount.currencyCode },
  };
}

function mapCart(raw?: RawGraphQLCart | null): ShopifyCart | null {
  if (!raw || typeof raw.id !== 'string' || !isValidCheckoutUrl(raw.checkoutUrl)) return null;
  const lines = (raw.lines?.nodes ?? [])
    .map(mapCartLine)
    .filter((line): line is ShopifyCartLine => line !== null);
  const fallbackCurrency = lines[0]?.unitPrice.currencyCode ?? 'PEN';
  const zeroMoney: ShopifyMoney = { amount: '0.00', currencyCode: fallbackCurrency };
  return {
    id: raw.id,
    checkoutUrl: raw.checkoutUrl,
    totalQuantity: Number(raw.totalQuantity) || 0,
    lines,
    cost: {
      subtotalAmount: raw.cost?.subtotalAmount ?? zeroMoney,
      totalAmount: raw.cost?.totalAmount ?? raw.cost?.subtotalAmount ?? zeroMoney,
      totalTaxAmount: raw.cost?.totalTaxAmount ?? null,
    },
  };
}

async function shopifyGraphQLDirect<TData>(
  query: string,
  variables: Record<string, unknown>,
): Promise<TData> {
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
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let json: { data?: TData; errors?: { message?: string }[] };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw createCartError(
      `Shopify devolvió una respuesta no JSON (HTTP ${res.status}).`,
      'SHOPIFY_HTTP_ERROR',
    );
  }
  if (!res.ok) {
    throw createCartError(
      `Shopify Storefront API respondió con estado HTTP ${res.status}.`,
      'SHOPIFY_HTTP_ERROR',
    );
  }
  if (json.errors?.length) {
    throw createCartError(
      json.errors[0]?.message || 'Error en la consulta GraphQL de Shopify.',
      'SHOPIFY_GRAPHQL_ERROR',
    );
  }
  if (!json.data) {
    throw createCartError('Shopify Storefront API no devolvió datos.', 'SHOPIFY_EMPTY_RESPONSE');
  }
  return json.data;
}

const CART_FIELDS_FRAGMENT = `#graphql
  fragment CartFields on Cart {
    id
    checkoutUrl
    totalQuantity
    cost {
      subtotalAmount { amount currencyCode }
      totalAmount { amount currencyCode }
      totalTaxAmount { amount currencyCode }
    }
    lines(first: 50) {
      nodes {
        id
        quantity
        cost {
          amountPerQuantity { amount currencyCode }
          subtotalAmount { amount currencyCode }
          totalAmount { amount currencyCode }
        }
        merchandise {
          ... on ProductVariant {
            id
            title
            availableForSale
            price { amount currencyCode }
            image { id url altText width height }
            product {
              id
              title
              handle
              images(first: 1) { nodes { id url altText width height } }
            }
          }
        }
      }
    }
  }
`;

const GET_CART_QUERY = `#graphql
  ${CART_FIELDS_FRAGMENT}
  query GetCart($cartId: ID!) {
    cart(id: $cartId) { ...CartFields }
  }
`;

const CART_CREATE_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartCreate($lines: [CartLineInput!]) {
    cartCreate(input: { lines: $lines }) {
      cart { ...CartFields }
      userErrors { field message code }
    }
  }
`;

const CART_LINES_ADD_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!) {
    cartLinesAdd(cartId: $cartId, lines: $lines) {
      cart { ...CartFields }
      userErrors { field message code }
    }
  }
`;

const CART_LINES_UPDATE_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!) {
    cartLinesUpdate(cartId: $cartId, lines: $lines) {
      cart { ...CartFields }
      userErrors { field message code }
    }
  }
`;

const CART_LINES_REMOVE_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartLinesRemove($cartId: ID!, $lineIds: [ID!]!) {
    cartLinesRemove(cartId: $cartId, lineIds: $lineIds) {
      cart { ...CartFields }
      userErrors { field message code }
    }
  }
`;

function validateAddLinesInput(rawLines: unknown): ShopifyCartLineInput[] {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 50) {
    throw createCartError(
      'Debes enviar al menos una variante válida para agregar al carrito.',
      'INVALID_CART_LINES',
    );
  }
  return rawLines.map((item) => {
    if (!item || typeof item !== 'object') {
      throw createCartError('Formato de línea de carrito inválido.', 'INVALID_CART_LINES');
    }
    const { merchandiseId, quantity } = item as { merchandiseId?: unknown; quantity?: unknown };
    if (typeof merchandiseId !== 'string' || !VARIANT_GID_RE.test(merchandiseId.trim())) {
      throw createCartError(
        'El identificador de variante de Shopify no es válido.',
        'INVALID_MERCHANDISE_ID',
      );
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      throw createCartError(
        'La cantidad debe ser un número entero entre 1 y 99.',
        'INVALID_QUANTITY',
      );
    }
    return { merchandiseId: merchandiseId.trim(), quantity: qty };
  });
}

function assertNoCartUserErrors(userErrors?: RawGraphQLCartUserError[] | null): void {
  if (!Array.isArray(userErrors) || userErrors.length === 0) return;
  const first = userErrors[0];
  const code = first?.code || 'SHOPIFY_CART_USER_ERROR';
  const isStockError =
    code === 'INVALID_INCREMENT' ||
    code === 'INSUFFICIENT_INVENTORY' ||
    code === 'OUT_OF_STOCK' ||
    /stock|inventory|available|disponible|agotado/i.test(first?.message || '');
  throw createCartError(
    first?.message || 'Shopify rechazó la operación del carrito.',
    isStockError ? 'CART_STOCK_ERROR' : code,
  );
}

function isMissingCartUserError(userErrors?: RawGraphQLCartUserError[] | null): boolean {
  if (!Array.isArray(userErrors) || userErrors.length === 0) return false;
  return userErrors.some((e) => {
    const fieldStr = (e.field || []).join('.');
    const msg = e.message || '';
    return (
      fieldStr === 'cartId' ||
      /specified cart does not exist|cart.*not found|carrito.*existe/i.test(msg)
    );
  });
}

/** Recupera el carrito guardado por su ID, directo a Shopify. Devuelve null si ya no existe. */
export async function fetchShopifyCartDirect(cartId: string): Promise<ShopifyCart | null> {
  if (!CART_GID_RE.test(cartId.trim())) {
    throw createCartError('El ID del carrito no tiene un formato válido.', 'INVALID_CART_ID');
  }
  const data = await shopifyGraphQLDirect<{ cart?: RawGraphQLCart | null }>(GET_CART_QUERY, {
    cartId: cartId.trim(),
  });
  return mapCart(data.cart);
}

export async function createShopifyCartDirect(
  lines: ShopifyCartLineInput[] = [],
): Promise<ShopifyCart> {
  const validated = lines.length === 0 ? [] : validateAddLinesInput(lines);
  const data = await shopifyGraphQLDirect<{
    cartCreate?: { cart?: RawGraphQLCart | null; userErrors?: RawGraphQLCartUserError[] };
  }>(CART_CREATE_MUTATION, { lines: validated });
  assertNoCartUserErrors(data.cartCreate?.userErrors);
  const mapped = mapCart(data.cartCreate?.cart);
  if (!mapped) {
    throw createCartError('No se pudo crear el carrito en Shopify.', 'CART_CREATE_FAILED');
  }
  return mapped;
}

/** Agrega líneas; si no hay carrito (o el guardado ya no existe en Shopify), crea uno nuevo. */
export async function addShopifyCartLinesDirect(
  cartId: string | undefined,
  lines: ShopifyCartLineInput[],
): Promise<ShopifyCart> {
  const validated = validateAddLinesInput(lines);
  if (!cartId) return createShopifyCartDirect(validated);
  if (!CART_GID_RE.test(cartId)) {
    throw createCartError('El ID del carrito no tiene un formato válido.', 'INVALID_CART_ID');
  }
  const data = await shopifyGraphQLDirect<{
    cartLinesAdd?: { cart?: RawGraphQLCart | null; userErrors?: RawGraphQLCartUserError[] };
  }>(CART_LINES_ADD_MUTATION, { cartId, lines: validated });
  const userErrors = data.cartLinesAdd?.userErrors;
  if (isMissingCartUserError(userErrors) || (!userErrors?.length && !data.cartLinesAdd?.cart)) {
    return createShopifyCartDirect(validated);
  }
  assertNoCartUserErrors(userErrors);
  const mapped = mapCart(data.cartLinesAdd?.cart);
  if (!mapped) {
    throw createCartError('No se pudo actualizar el carrito en Shopify.', 'CART_LINES_ADD_FAILED');
  }
  return mapped;
}

export async function updateShopifyCartLinesDirect(
  cartId: string,
  lines: { id: string; quantity: number }[],
): Promise<ShopifyCart> {
  if (!CART_GID_RE.test(cartId)) {
    throw createCartError('El ID del carrito no tiene un formato válido.', 'INVALID_CART_ID');
  }
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 50) {
    throw createCartError(
      'Debes indicar al menos una línea válida para actualizar.',
      'INVALID_CART_LINES',
    );
  }
  const validated = lines.map((entry) => {
    if (!entry || typeof entry !== 'object') {
      throw createCartError('Formato de línea inválido.', 'INVALID_CART_LINES');
    }
    if (typeof entry.id !== 'string' || !CART_LINE_GID_RE.test(entry.id.trim())) {
      throw createCartError('El ID de la línea del carrito no es válido.', 'INVALID_LINE_ID');
    }
    const qty = Number(entry.quantity);
    if (!Number.isInteger(qty) || qty < 0 || qty > 99) {
      throw createCartError(
        'La cantidad debe ser un número entero entre 0 y 99.',
        'INVALID_QUANTITY',
      );
    }
    return { id: entry.id.trim(), quantity: qty };
  });
  const data = await shopifyGraphQLDirect<{
    cartLinesUpdate?: { cart?: RawGraphQLCart | null; userErrors?: RawGraphQLCartUserError[] };
  }>(CART_LINES_UPDATE_MUTATION, { cartId, lines: validated });
  assertNoCartUserErrors(data.cartLinesUpdate?.userErrors);
  const mapped = mapCart(data.cartLinesUpdate?.cart);
  if (!mapped) {
    throw createCartError('El carrito ya no está disponible en Shopify.', 'CART_NOT_FOUND');
  }
  return mapped;
}

export async function removeShopifyCartLinesDirect(
  cartId: string,
  lineIds: string[],
): Promise<ShopifyCart> {
  if (!CART_GID_RE.test(cartId)) {
    throw createCartError('El ID del carrito no tiene un formato válido.', 'INVALID_CART_ID');
  }
  if (!Array.isArray(lineIds) || lineIds.length === 0 || lineIds.length > 50) {
    throw createCartError(
      'Debes indicar al menos una línea válida para eliminar.',
      'INVALID_LINE_IDS',
    );
  }
  const validated = lineIds.map((id) => {
    if (typeof id !== 'string' || !CART_LINE_GID_RE.test(id.trim())) {
      throw createCartError('El ID de la línea del carrito no es válido.', 'INVALID_LINE_ID');
    }
    return id.trim();
  });
  const data = await shopifyGraphQLDirect<{
    cartLinesRemove?: { cart?: RawGraphQLCart | null; userErrors?: RawGraphQLCartUserError[] };
  }>(CART_LINES_REMOVE_MUTATION, { cartId, lineIds: validated });
  assertNoCartUserErrors(data.cartLinesRemove?.userErrors);
  const mapped = mapCart(data.cartLinesRemove?.cart);
  if (!mapped) {
    throw createCartError('El carrito ya no está disponible en Shopify.', 'CART_NOT_FOUND');
  }
  return mapped;
}
