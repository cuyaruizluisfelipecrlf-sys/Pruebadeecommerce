import 'dotenv/config';
import express from 'express';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from './src/types/shopify.ts';

function runConvertCutout(inputBuf: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('convert', [
      '-',
      '-resize',
      '700x700>',
      '-alpha',
      'set',
      '-bordercolor',
      '#FFFFFF',
      '-border',
      '1x1',
      '-fuzz',
      '4.5%',
      '-fill',
      'none',
      '-draw',
      'color 0,0 floodfill',
      '-shave',
      '1x1',
      '-trim',
      '+repage',
      'png:-',
    ]);
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(Buffer.concat(errChunks).toString('utf8') || `convert exited with ${code}`));
      }
    });
    child.stdin.end(inputBuf);
  });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SHOPIFY_API_VERSION = '2026-10';

const HOSTNAME_RE =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function getShopifyConfig():
  | { ok: true; domain: string; token: string }
  | { ok: false; status: number; code: string; error: string } {
  const rawDomain = (process.env.SHOPIFY_STORE_DOMAIN || '').trim();
  const token = (process.env.SHOPIFY_STOREFRONT_PUBLIC_TOKEN || '').trim();

  if (!rawDomain || !token) {
    return {
      ok: false,
      status: 500,
      code: 'MISSING_SHOPIFY_CONFIG',
      error:
        'Las credenciales de Shopify (SHOPIFY_STORE_DOMAIN y SHOPIFY_STOREFRONT_PUBLIC_TOKEN) no están configuradas en los Secrets del servidor.',
    };
  }

  const normalizedDomain = rawDomain
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');

  if (
    !HOSTNAME_RE.test(normalizedDomain) ||
    normalizedDomain === 'localhost' ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(
      normalizedDomain,
    )
  ) {
    return {
      ok: false,
      status: 500,
      code: 'INVALID_SHOPIFY_DOMAIN',
      error: 'El dominio configurado en SHOPIFY_STORE_DOMAIN no es un dominio público válido.',
    };
  }

  return { ok: true, domain: normalizedDomain, token };
}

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

const CART_GID_RE = /^gid:\/\/shopify\/Cart\/[A-Za-z0-9?=&_/-]+$/;
const VARIANT_GID_RE = /^gid:\/\/shopify\/ProductVariant\/\d+$/;
const CART_LINE_GID_RE = /^gid:\/\/shopify\/CartLine\/[A-Za-z0-9?=&_/-]+$/;

function createApiError(message: string, status: number, code: string) {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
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

const CATALOG_QUERY = `#graphql
  query GetStorefrontCatalog($productsFirst: Int!, $collectionsFirst: Int!) {
    shop {
      name
      description
      brand {
        slogan
        shortDescription
        logo {
          image {
            id
            url
            altText
            width
            height
          }
        }
        squareLogo {
          image {
            id
            url
            altText
            width
            height
          }
        }
        colors {
          primary {
            background
          }
          secondary {
            background
          }
        }
      }
    }
    products(first: $productsFirst) {
      nodes {
        id
        title
        handle
        description
        availableForSale
        productType
        tags
        priceRange {
          minVariantPrice {
            amount
            currencyCode
          }
          maxVariantPrice {
            amount
            currencyCode
          }
        }
        images(first: 10) {
          nodes {
            id
            url
            altText
            width
            height
          }
        }
        variants(first: 25) {
          nodes {
            id
            title
            availableForSale
            price {
              amount
              currencyCode
            }
            compareAtPrice {
              amount
              currencyCode
            }
            selectedOptions {
              name
              value
            }
            image {
              id
              url
              altText
              width
              height
            }
          }
        }
        collections(first: 10) {
          nodes {
            handle
          }
        }
      }
    }
    collections(first: $collectionsFirst) {
      nodes {
        id
        title
        handle
        description
        image {
          id
          url
          altText
          width
          height
        }
        products(first: 50) {
          nodes {
            handle
          }
        }
      }
    }
  }
`;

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
    price: {
      amount: raw.price.amount,
      currencyCode: raw.price.currencyCode,
    },
    compareAtPrice: raw.compareAtPrice
      ? {
          amount: raw.compareAtPrice.amount,
          currencyCode: raw.compareAtPrice.currencyCode,
        }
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

function mapCartLine(raw: RawGraphQLCartLine): ShopifyCartLine | null {
  const merch = raw.merchandise;
  if (!merch || !merch.id || !merch.product?.id) return null;

  const fallbackPrice: ShopifyMoney = merch.price ?? {
    amount: '0.00',
    currencyCode: 'PEN',
  };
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
    unitPrice: {
      amount: unitPrice.amount,
      currencyCode: unitPrice.currencyCode,
    },
    subtotalAmount: {
      amount: subtotalAmount.amount,
      currencyCode: subtotalAmount.currencyCode,
    },
    totalAmount: {
      amount: totalAmount.amount,
      currencyCode: totalAmount.currencyCode,
    },
  };
}

function mapCart(raw?: RawGraphQLCart | null): ShopifyCart | null {
  if (!raw || typeof raw.id !== 'string' || !isValidCheckoutUrl(raw.checkoutUrl)) {
    return null;
  }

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

async function shopifyGraphQL<TData>(
  query: string,
  variables: Record<string, unknown>,
): Promise<TData> {
  const cfg = getShopifyConfig();
  if (!cfg.ok) {
    throw createApiError(cfg.error, cfg.status, cfg.code);
  }

  const endpoint = `https://${cfg.domain}/api/${SHOPIFY_API_VERSION}/graphql.json`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': cfg.token,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw createApiError(
      `Shopify Storefront API respondió con estado HTTP ${response.status}.`,
      424,
      'SHOPIFY_HTTP_ERROR',
    );
  }

  const payload = (await response.json()) as {
    data?: TData;
    errors?: { message?: string }[];
  };

  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    const firstMsg =
      payload.errors[0]?.message || 'Error en la consulta GraphQL de Shopify.';
    throw createApiError(firstMsg, 424, 'SHOPIFY_GRAPHQL_ERROR');
  }

  if (!payload.data) {
    throw createApiError(
      'Shopify Storefront API no devolvió datos.',
      424,
      'SHOPIFY_EMPTY_RESPONSE',
    );
  }

  return payload.data;
}

const CART_FIELDS_FRAGMENT = `#graphql
  fragment CartFields on Cart {
    id
    checkoutUrl
    totalQuantity
    cost {
      subtotalAmount {
        amount
        currencyCode
      }
      totalAmount {
        amount
        currencyCode
      }
      totalTaxAmount {
        amount
        currencyCode
      }
    }
    lines(first: 50) {
      nodes {
        id
        quantity
        cost {
          amountPerQuantity {
            amount
            currencyCode
          }
          subtotalAmount {
            amount
            currencyCode
          }
          totalAmount {
            amount
            currencyCode
          }
        }
        merchandise {
          ... on ProductVariant {
            id
            title
            availableForSale
            price {
              amount
              currencyCode
            }
            image {
              id
              url
              altText
              width
              height
            }
            product {
              id
              title
              handle
              images(first: 1) {
                nodes {
                  id
                  url
                  altText
                  width
                  height
                }
              }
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
    cart(id: $cartId) {
      ...CartFields
    }
  }
`;

const CART_CREATE_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartCreate($lines: [CartLineInput!]) {
    cartCreate(input: { lines: $lines }) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const CART_LINES_ADD_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!) {
    cartLinesAdd(cartId: $cartId, lines: $lines) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const CART_LINES_UPDATE_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!) {
    cartLinesUpdate(cartId: $cartId, lines: $lines) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const CART_LINES_REMOVE_MUTATION = `#graphql
  ${CART_FIELDS_FRAGMENT}
  mutation CartLinesRemove($cartId: ID!, $lineIds: [ID!]!) {
    cartLinesRemove(cartId: $cartId, lineIds: $lineIds) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

function validateAddLinesInput(rawLines: unknown): ShopifyCartLineInput[] {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 50) {
    throw createApiError(
      'Debes enviar al menos una variante válida para agregar al carrito.',
      400,
      'INVALID_CART_LINES',
    );
  }

  return rawLines.map((item) => {
    if (!item || typeof item !== 'object') {
      throw createApiError('Formato de línea de carrito inválido.', 400, 'INVALID_CART_LINES');
    }
    const { merchandiseId, quantity } = item as {
      merchandiseId?: unknown;
      quantity?: unknown;
    };
    if (typeof merchandiseId !== 'string' || !VARIANT_GID_RE.test(merchandiseId.trim())) {
      throw createApiError(
        'El identificador de variante de Shopify no es válido.',
        400,
        'INVALID_MERCHANDISE_ID',
      );
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      throw createApiError(
        'La cantidad debe ser un número entero entre 1 y 99.',
        400,
        'INVALID_QUANTITY',
      );
    }
    return {
      merchandiseId: merchandiseId.trim(),
      quantity: qty,
    };
  });
}

function assertNoCartUserErrors(userErrors?: RawGraphQLCartUserError[] | null) {
  if (!Array.isArray(userErrors) || userErrors.length === 0) return;
  const first = userErrors[0];
  const code = first?.code || 'SHOPIFY_CART_USER_ERROR';
  const isStockError =
    code === 'INVALID_INCREMENT' ||
    code === 'INSUFFICIENT_INVENTORY' ||
    code === 'OUT_OF_STOCK' ||
    /stock|inventory|available|disponible|agotado/i.test(first?.message || '');
  throw createApiError(
    first?.message || 'Shopify rechazó la operación del carrito.',
    isStockError ? 409 : 400,
    code,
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

async function fetchShopifyCatalog(): Promise<ShopifyCatalogResponse> {
  const data = await shopifyGraphQL<{
    shop?: RawGraphQLShop | null;
    products?: { nodes?: RawGraphQLProduct[] };
    collections?: { nodes?: RawGraphQLCollection[] };
  }>(CATALOG_QUERY, {
    productsFirst: 50,
    collectionsFirst: 25,
  });

  const shop = mapShop(data.shop);
  const products = (data.products?.nodes ?? []).map(mapProduct);
  const collections = (data.collections?.nodes ?? []).map(mapCollection);

  return {
    shop,
    products,
    collections,
    fetchedAt: new Date().toISOString(),
  };
}

async function getShopifyCart(cartId: string): Promise<ShopifyCart | null> {
  if (!CART_GID_RE.test(cartId)) {
    throw createApiError('El ID del carrito no tiene un formato válido.', 400, 'INVALID_CART_ID');
  }
  const data = await shopifyGraphQL<{ cart?: RawGraphQLCart | null }>(GET_CART_QUERY, {
    cartId,
  });
  return mapCart(data.cart);
}

async function createShopifyCart(lines: ShopifyCartLineInput[] = []): Promise<ShopifyCart> {
  const data = await shopifyGraphQL<{
    cartCreate?: {
      cart?: RawGraphQLCart | null;
      userErrors?: RawGraphQLCartUserError[];
    };
  }>(CART_CREATE_MUTATION, { lines });

  assertNoCartUserErrors(data.cartCreate?.userErrors);
  const mapped = mapCart(data.cartCreate?.cart);
  if (!mapped) {
    throw createApiError('No se pudo crear el carrito en Shopify.', 424, 'CART_CREATE_FAILED');
  }
  return mapped;
}

async function addShopifyCartLines(
  cartId: string | undefined,
  lines: ShopifyCartLineInput[],
): Promise<ShopifyCart> {
  if (!cartId) {
    return createShopifyCart(lines);
  }
  if (!CART_GID_RE.test(cartId)) {
    throw createApiError('El ID del carrito no tiene un formato válido.', 400, 'INVALID_CART_ID');
  }

  const data = await shopifyGraphQL<{
    cartLinesAdd?: {
      cart?: RawGraphQLCart | null;
      userErrors?: RawGraphQLCartUserError[];
    };
  }>(CART_LINES_ADD_MUTATION, { cartId, lines });

  const userErrors = data.cartLinesAdd?.userErrors;
  if (isMissingCartUserError(userErrors) || (!userErrors?.length && !data.cartLinesAdd?.cart)) {
    return createShopifyCart(lines);
  }

  assertNoCartUserErrors(userErrors);
  const mapped = mapCart(data.cartLinesAdd?.cart);
  if (!mapped) {
    throw createApiError(
      'No se pudo actualizar el carrito en Shopify.',
      424,
      'CART_LINES_ADD_FAILED',
    );
  }
  return mapped;
}

async function updateShopifyCartLines(
  cartId: string,
  lines: { id: string; quantity: number }[],
): Promise<ShopifyCart> {
  if (!CART_GID_RE.test(cartId)) {
    throw createApiError('El ID del carrito no tiene un formato válido.', 400, 'INVALID_CART_ID');
  }

  const data = await shopifyGraphQL<{
    cartLinesUpdate?: {
      cart?: RawGraphQLCart | null;
      userErrors?: RawGraphQLCartUserError[];
    };
  }>(CART_LINES_UPDATE_MUTATION, { cartId, lines });

  assertNoCartUserErrors(data.cartLinesUpdate?.userErrors);
  const mapped = mapCart(data.cartLinesUpdate?.cart);
  if (!mapped) {
    throw createApiError(
      'El carrito ya no está disponible en Shopify.',
      404,
      'CART_NOT_FOUND',
    );
  }
  return mapped;
}

async function removeShopifyCartLines(
  cartId: string,
  lineIds: string[],
): Promise<ShopifyCart> {
  if (!CART_GID_RE.test(cartId)) {
    throw createApiError('El ID del carrito no tiene un formato válido.', 400, 'INVALID_CART_ID');
  }

  const data = await shopifyGraphQL<{
    cartLinesRemove?: {
      cart?: RawGraphQLCart | null;
      userErrors?: RawGraphQLCartUserError[];
    };
  }>(CART_LINES_REMOVE_MUTATION, { cartId, lineIds });

  assertNoCartUserErrors(data.cartLinesRemove?.userErrors);
  const mapped = mapCart(data.cartLinesRemove?.cart);
  if (!mapped) {
    throw createApiError(
      'El carrito ya no está disponible en Shopify.',
      404,
      'CART_NOT_FOUND',
    );
  }
  return mapped;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    const cfg = getShopifyConfig();
    res.json({
      ok: true,
      shopifyConfigured: cfg.ok,
      apiVersion: SHOPIFY_API_VERSION,
    });
  });

  app.get('/api/shopify/catalog', async (_req, res) => {
    try {
      const catalog = await fetchShopifyCatalog();
      res.json(catalog);
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_FETCH_FAILED';
      console.error(`[Shopify API] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudo consultar el catálogo de Shopify.',
        code,
      });
    }
  });

  app.get('/api/shopify/products', async (req, res) => {
    try {
      const catalog = await fetchShopifyCatalog();
      const collectionHandle =
        typeof req.query.collection === 'string' ? req.query.collection.trim() : '';

      const products = collectionHandle
        ? catalog.products.filter((p) => p.collectionHandles.includes(collectionHandle))
        : catalog.products;

      res.json({
        products,
        fetchedAt: catalog.fetchedAt,
      });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_FETCH_FAILED';
      console.error(`[Shopify API] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudieron consultar los productos de Shopify.',
        code,
      });
    }
  });

  app.get('/api/shopify/collections', async (_req, res) => {
    try {
      const catalog = await fetchShopifyCatalog();
      res.json({
        collections: catalog.collections,
        fetchedAt: catalog.fetchedAt,
      });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_FETCH_FAILED';
      console.error(`[Shopify API] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudieron consultar las colecciones de Shopify.',
        code,
      });
    }
  });

  app.get('/api/shopify/cart', async (req, res) => {
    try {
      const cartId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      if (!cartId) {
        res.status(400).json({
          error: 'Falta el parámetro id del carrito.',
          code: 'MISSING_CART_ID',
        });
        return;
      }
      const cart = await getShopifyCart(cartId);
      res.json({ cart });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_CART_GET_FAILED';
      console.error(`[Shopify Cart] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudo recuperar el carrito de Shopify.',
        code,
      });
    }
  });

  app.post('/api/shopify/cart', async (req, res) => {
    try {
      const rawLines = (req.body as { lines?: unknown } | undefined)?.lines;
      const lines = rawLines === undefined ? [] : validateAddLinesInput(rawLines);
      const cart = await createShopifyCart(lines);
      res.status(201).json({ cart });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_CART_CREATE_FAILED';
      console.error(`[Shopify Cart] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudo crear el carrito en Shopify.',
        code,
      });
    }
  });

  app.post('/api/shopify/cart/lines', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { cartId?: unknown; lines?: unknown };
      const cartId =
        typeof body.cartId === 'string' && body.cartId.trim()
          ? body.cartId.trim()
          : undefined;
      const lines = validateAddLinesInput(body.lines);
      const cart = await addShopifyCartLines(cartId, lines);
      res.json({ cart });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_CART_ADD_FAILED';
      console.error(`[Shopify Cart] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudieron agregar los productos al carrito.',
        code,
      });
    }
  });

  app.patch('/api/shopify/cart/lines', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { cartId?: unknown; lines?: unknown };
      const cartId = typeof body.cartId === 'string' ? body.cartId.trim() : '';
      if (!cartId) {
        throw createApiError('Falta el identificador del carrito.', 400, 'MISSING_CART_ID');
      }
      if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > 50) {
        throw createApiError(
          'Debes indicar al menos una línea válida para actualizar.',
          400,
          'INVALID_CART_LINES',
        );
      }

      const validatedLines = body.lines.map((entry) => {
        if (!entry || typeof entry !== 'object') {
          throw createApiError('Formato de línea inválido.', 400, 'INVALID_CART_LINES');
        }
        const { id, quantity } = entry as { id?: unknown; quantity?: unknown };
        if (typeof id !== 'string' || !CART_LINE_GID_RE.test(id.trim())) {
          throw createApiError('El ID de la línea del carrito no es válido.', 400, 'INVALID_LINE_ID');
        }
        const qty = Number(quantity);
        if (!Number.isInteger(qty) || qty < 0 || qty > 99) {
          throw createApiError(
            'La cantidad debe ser un número entero entre 0 y 99.',
            400,
            'INVALID_QUANTITY',
          );
        }
        return { id: id.trim(), quantity: qty };
      });

      const cart = await updateShopifyCartLines(cartId, validatedLines);
      res.json({ cart });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_CART_UPDATE_FAILED';
      console.error(`[Shopify Cart] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudo actualizar la cantidad en el carrito.',
        code,
      });
    }
  });

  app.delete('/api/shopify/cart/lines', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { cartId?: unknown; lineIds?: unknown };
      const cartId = typeof body.cartId === 'string' ? body.cartId.trim() : '';
      if (!cartId) {
        throw createApiError('Falta el identificador del carrito.', 400, 'MISSING_CART_ID');
      }
      if (!Array.isArray(body.lineIds) || body.lineIds.length === 0 || body.lineIds.length > 50) {
        throw createApiError(
          'Debes indicar al menos una línea válida para eliminar.',
          400,
          'INVALID_LINE_IDS',
        );
      }

      const lineIds = body.lineIds.map((id) => {
        if (typeof id !== 'string' || !CART_LINE_GID_RE.test(id.trim())) {
          throw createApiError('El ID de la línea del carrito no es válido.', 400, 'INVALID_LINE_ID');
        }
        return id.trim();
      });

      const cart = await removeShopifyCartLines(cartId, lineIds);
      res.json({ cart });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      const status = typeof e.status === 'number' ? e.status : 500;
      const code = e.code || 'SHOPIFY_CART_REMOVE_FAILED';
      console.error(`[Shopify Cart] ${code}`);
      res.status(status).json({
        error: e.message || 'No se pudo eliminar el producto del carrito.',
        code,
      });
    }
  });

  const cutoutCache = new Map<string, Buffer>();

  app.get('/api/shopify/cutout', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl) {
        res.status(400).json({ error: 'Falta el parámetro url.', code: 'MISSING_URL' });
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: 'URL inválida.', code: 'INVALID_URL' });
        return;
      }

      if (parsed.protocol !== 'https:' || parsed.hostname !== 'cdn.shopify.com') {
        res.status(400).json({
          error: 'Solo se permiten imágenes HTTPS de cdn.shopify.com.',
          code: 'DISALLOWED_IMAGE_HOST',
        });
        return;
      }

      const normalizedUrl = parsed.toString();
      const cached = cutoutCache.get(normalizedUrl);
      if (cached) {
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(cached);
        return;
      }

      const upstream = await fetch(normalizedUrl, {
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        res.status(424).json({
          error: 'No se pudo descargar la imagen de Shopify.',
          code: 'UPSTREAM_IMAGE_ERROR',
        });
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'Imagen demasiado grande.', code: 'IMAGE_TOO_LARGE' });
        return;
      }

      const inputBuf = Buffer.from(arrayBuf);
      const stdout = await runConvertCutout(inputBuf);

      if (cutoutCache.size >= 32) {
        const firstKey = cutoutCache.keys().next().value;
        if (firstKey) cutoutCache.delete(firstKey);
      }
      cutoutCache.set(normalizedUrl, stdout);

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(stdout);
    } catch (err) {
      console.error('[Shopify Cutout]', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({
        error: 'No se pudo procesar el recorte transparente.',
        code: 'CUTOUT_FAILED',
      });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint no encontrado.', code: 'NOT_FOUND' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Express + Vite server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
