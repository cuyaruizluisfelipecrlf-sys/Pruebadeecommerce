import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createWoofle3DEngine,
  type PackScreenState,
  type Store3DItem,
  type Woofle3DEngine,
} from './pack3d';
import type {
  ShopifyCart,
  ShopifyCartLineInput,
  ShopifyCartResponse,
  ShopifyCatalogResponse,
  ShopifyCollection,
  ShopifyProduct,
  ShopifyShopInfo,
  ShopifyVariant,
} from './types/shopify';
import {
  ARC_SLOTS,
  HERO_BITS_SPEC,
  HS,
  INSIDE_STATIC_STEPS,
  clamp,
  easeInOutQuad,
  easeInOutSine,
  entranceCurve,
  extractProductSpecs,
  formatMoney,
  getRecipeColor,
  glideCurve,
  hexWithAlpha,
  lerp,
  modN,
  mulberry32,
  shortenProductTitle,
} from './woofleData';
import { fetchShopifyCatalogDirect } from './shopifyClient';

const CART_STORAGE_KEY = 'pandapop_shopify_cart_id';

function isSafeHttpUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeHttpsUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function xhrRequest(
  url: string,
  init?: RequestInit,
): Promise<{ status: number; ok: boolean; contentType: string; responseUrl: string; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open((init?.method || 'GET').toUpperCase(), url, true);
    xhr.withCredentials = true;
    if (init?.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        xhr.setRequestHeader(k, v);
      }
    }
    xhr.timeout = 12000;
    xhr.onload = () => {
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        contentType: xhr.getResponseHeader('content-type') || '',
        responseUrl: xhr.responseURL || url,
        text: xhr.responseText || '',
      });
    };
    xhr.onerror = () => reject(new Error('Error de red al conectar con el servidor.'));
    xhr.ontimeout = () => reject(new Error('Tiempo de espera agotado al conectar con el servidor.'));
    xhr.send(typeof init?.body === 'string' ? init.body : null);
  });
}

function describeHtmlApiResponse(status: number, responseUrl: string, html: string): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const isGithubPages = host.endsWith('github.io');
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].trim() : '';

  if (
    responseUrl.includes('__cookie_check') ||
    responseUrl.includes('applet-auth-bridge') ||
    /cookie check/i.test(pageTitle)
  ) {
    return 'El navegador bloqueó las cookies de sesión en esta vista previa (frecuente en modo Incógnito). Permite las cookies del sitio o abre la URL directa de la app en una pestaña nueva.';
  }

  if (isGithubPages || status === 404) {
    return 'Esta página está servida sin backend Express activo (por ejemplo, GitHub Pages estático), por lo que no existe la ruta /api/shopify/catalog. Ábrela desde el servidor Express en Google AI Studio o Cloud Run.';
  }

  if (/warming up|warmup/i.test(html) || /warming up/i.test(pageTitle)) {
    return 'El servidor aún está iniciando. Espera unos segundos y presiona Reintentar.';
  }

  return `El servidor devolvió HTML (HTTP ${status}${pageTitle ? `: ${pageTitle}` : ''}) en lugar de JSON. Recarga la página o verifica que el backend Express esté ejecutándose.`;
}

async function apiRequestJson<T>(
  url: string,
  init?: RequestInit,
  maxAttempts = 3,
): Promise<{ status: number; ok: boolean; data: T }> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let status = 0;
    let ok = false;
    let contentType = '';
    let responseUrl = url;
    let text = '';

    try {
      const res = await fetch(url, {
        ...init,
        cache: 'no-store',
        credentials: 'include',
      });
      status = res.status;
      ok = res.ok;
      contentType = res.headers.get('content-type') || '';
      responseUrl = res.url || url;
      text = await res.text();
    } catch {
      try {
        const fallback = await xhrRequest(url, init);
        status = fallback.status;
        ok = fallback.ok;
        contentType = fallback.contentType;
        responseUrl = fallback.responseUrl;
        text = fallback.text;
      } catch (xhrErr) {
        lastError =
          xhrErr instanceof Error
            ? xhrErr
            : new Error('No se pudo conectar con el servidor.');
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => window.setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
        throw lastError;
      }
    }

    const trimmed = text.trimStart();
    const lower = trimmed.slice(0, 64).toLowerCase();
    const isHtml =
      contentType.includes('text/html') ||
      lower.startsWith('<!doctype') ||
      lower.startsWith('<html') ||
      lower.startsWith('<');

    if (isHtml) {
      const msg = describeHtmlApiResponse(status, responseUrl, text);
      const isStaticOrCookieBlock =
        status === 404 ||
        (typeof window !== 'undefined' && window.location.hostname.endsWith('github.io')) ||
        responseUrl.includes('__cookie_check') ||
        responseUrl.includes('applet-auth-bridge');
      if (!isStaticOrCookieBlock && attempt < maxAttempts - 1) {
        lastError = new Error(msg);
        await new Promise((r) => window.setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      throw new Error(msg);
    }

    try {
      const parsed = (trimmed ? JSON.parse(text) : {}) as T;
      return { status, ok, data: parsed };
    } catch {
      lastError = new Error('Respuesta inválida del servidor.');
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => window.setTimeout(r, 500));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error('No se pudo conectar con Shopify.');
}

interface StormPiece {
  angle: number;
  phase: number;
  spin: number;
  sizeFactor: number;
}

function buildStormPieces(): StormPiece[] {
  const rand = mulberry32(42197);
  const pieces: StormPiece[] = [];
  for (let i = 0; i < 20; i++) {
    const dir = rand() > 0.5 ? 1 : -1;
    pieces.push({
      angle: rand() * Math.PI * 2,
      phase: i / 20 + rand() * 0.03,
      spin: dir * (280 + rand() * 80),
      sizeFactor: 0.72 + rand() * 0.65,
    });
  }
  return pieces;
}

function computeHeroParams(vw: number, heroH: number) {
  const isPhone = vw < 820;
  const u = isPhone ? Math.min(vw / 560, heroH / 980) : Math.min(vw / 1440, heroH / 900);
  const cx = vw / 2;
  const cy = isPhone ? heroH * 0.4 : heroH / 2 - 78 * u;
  const xSpread = isPhone ? 1.02 : 1;
  return { isPhone, u, cx, cy, xSpread };
}

function evalArcSlot(
  k: number,
  cx: number,
  cy: number,
  u: number,
  xSpread: number,
  now: number,
  slotJ: number,
  reducedMotion: boolean,
): PackScreenState {
  const ak = Math.min(Math.abs(k), 4);
  const s = k < 0 ? -1 : k > 0 ? 1 : 0;
  const i0 = Math.floor(ak);
  const i1 = Math.min(4, i0 + 1);
  const f = ak - i0;

  const a = ARC_SLOTS[i0];
  const b = ARC_SLOTS[i1];

  const dx = lerp(a.dx, b.dx, f) * s * xSpread;
  const dy = lerp(a.dy, b.dy, f);
  const slotH = lerp(a.h, b.h, f);
  let rz = lerp(a.rz, b.rz, f) * s;
  const ry = lerp(a.ry, b.ry, f) * s;
  const z = -ak * 34 * u;
  const op = ak <= 3.3 ? 1 : clamp(1 - (ak - 3.3) / 0.6, 0, 1);

  let y = cy + dy * u;
  if (!reducedMotion) {
    const bob = Math.sin((now / 4600) * Math.PI * 2 + 1.37 * slotJ);
    y -= (0.5 * bob + 0.5) * 9 * u;
    rz += 0.4 * bob;
  }

  return {
    x: cx + dx * u,
    y,
    h: slotH * u * HS,
    rz,
    ry,
    rx: 0,
    z,
    op,
    sx: 1,
    sy: 1,
    shadow: 1,
  };
}

function lerpPackState(a: PackScreenState, b: PackScreenState, t: number): PackScreenState {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    h: lerp(a.h, b.h, t),
    rz: lerp(a.rz, b.rz, t),
    ry: lerp(a.ry, b.ry, t),
    rx: lerp(a.rx, b.rx, t),
    z: lerp(a.z, b.z, t),
    op: lerp(a.op, b.op, t),
    sx: lerp(a.sx, b.sx, t),
    sy: lerp(a.sy, b.sy, t),
    shadow: lerp(a.shadow, b.shadow, t),
  };
}

function measureTitleFontSize(name: string, vw: number, vh: number): number {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return 64;
  ctx.font = '400 100px "Archivo Black", sans-serif';
  const upper = name.toUpperCase();

  if (vw >= 820) {
    const u = Math.min(vw / 1440, vh / 900);
    const w = ctx.measureText(upper).width;
    return Math.min(96 * u, (760 * u * 100) / Math.max(1, w));
  }
  if (vh <= 500) {
    return 36;
  }
  const baseClamp = clamp(vw * 0.125, 36, 60);
  const words = upper.split(' ');
  const maxWordW = Math.max(...words.map((wd) => ctx.measureText(wd).width));
  return Math.min(baseClamp, ((vw - 36) * 100) / Math.max(1, maxWordW));
}

function escapeHtmlChar(ch: string): string {
  if (ch === '&') return '&amp;';
  if (ch === '<') return '&lt;';
  if (ch === '>') return '&gt;';
  return ch;
}

function renderTitleHtml(name: string): string {
  return name
    .toUpperCase()
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      const chars = Array.from(word)
        .map((ch) => `<span class="ch">${escapeHtmlChar(ch)}</span>`)
        .join('');
      return `<span class="word">${chars}</span>`;
    })
    .join(' ');
}

function escapeHtmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function PandaPopMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <circle className="brand-bg" cx="18" cy="18" r="18" />
      {/* Panda ears */}
      <circle className="brand-fg" cx="10.2" cy="10.5" r="3.4" />
      <circle className="brand-fg" cx="25.8" cy="10.5" r="3.4" />
      {/* Panda head */}
      <circle className="brand-fg" cx="18" cy="19.5" r="8.6" />
      {/* Panda eye patches */}
      <ellipse className="brand-bg" cx="14.6" cy="18.6" rx="2.1" ry="2.6" transform="rotate(-14 14.6 18.6)" />
      <ellipse className="brand-bg" cx="21.4" cy="18.6" rx="2.1" ry="2.6" transform="rotate(14 21.4 18.6)" />
      <circle className="brand-fg" cx="14.7" cy="18.3" r="0.7" />
      <circle className="brand-fg" cx="21.3" cy="18.3" r="0.7" />
      {/* Nose */}
      <ellipse className="brand-bg" cx="18" cy="22.1" rx="1.6" ry="1.1" />
    </svg>
  );
}

export default function App() {
  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const stormPieces = useMemo(() => buildStormPieces(), []);

  const [heroEntered, setHeroEntered] = useState(reducedMotion);
  const [introState, setIntroState] = useState<'cream' | 'out' | 'hidden'>(
    reducedMotion ? 'hidden' : 'cream',
  );
  const [activeRecipe, setActiveRecipe] = useState(0);
  const [autoplay, setAutoplay] = useState(!reducedMotion);
  const [activeNav, setActiveNav] = useState<'flavors' | 'inside' | 'shop' | 'range'>('flavors');
  const [navTheme, setNavTheme] = useState<'default' | 'light' | 'dark'>('default');
  const [insideStep, setInsideStep] = useState(0);
  const [shopRevealed, setShopRevealed] = useState(reducedMotion);
  const [rangeRevealed, setRangeRevealed] = useState(reducedMotion);
  const [slots, setSlots] = useState<(number | null)[]>([null, null, null]);
  const [glowColor, setGlowColor] = useState('rgba(238, 158, 92, 0.72)');
  const [buyAdded, setBuyAdded] = useState(false);

  // Real Shopify Storefront Cart state
  const [cart, setCart] = useState<ShopifyCart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartMutating, setCartMutating] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const cartCount = cart?.totalQuantity ?? 0;
  const cartOpenRef = useRef(false);

  // Real Shopify Storefront data
  const [shopifyLoading, setShopifyLoading] = useState(true);
  const [shopifyError, setShopifyError] = useState<string | null>(null);
  const [shopifyShop, setShopifyShop] = useState<ShopifyShopInfo | null>(null);
  const [shopifyProducts, setShopifyProducts] = useState<ShopifyProduct[]>([]);
  const [shopifyCollections, setShopifyCollections] = useState<ShopifyCollection[]>([]);
  const [selectedCollection, setSelectedCollection] = useState<string>('all');
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const storeName = shopifyShop?.name?.trim() || 'Panda Pop';

  const storeItems: Store3DItem[] = useMemo(() => {
    return shopifyProducts.map((product, idx) => {
      const price = product.variants[0]?.price ?? product.priceRange.minVariantPrice;
      const firstImg = product.images[0]?.url;
      return {
        id: product.id,
        index: idx,
        storeName,
        shortTitle: shortenProductTitle(product.title, 4),
        fullTitle: product.title,
        priceLabel: formatMoney(price.amount, price.currencyCode),
        availableForSale: product.availableForSale,
        variantsCount: product.variants.length,
        imageUrl: isSafeHttpUrl(firstImg) ? firstImg : null,
        color: getRecipeColor(idx),
        description: product.description,
        specs: extractProductSpecs(product),
        barcode: `7 750918 ${String(240010 + idx * 7).padStart(6, '0')}`,
      };
    });
  }, [shopifyProducts, storeName]);

  const galleryPools: string[][] = useMemo(() => {
    const allSafe = shopifyProducts
      .flatMap((p) => p.images.map((im) => im.url))
      .filter(isSafeHttpUrl);

    return shopifyProducts.map((p) => {
      const own = p.images.map((im) => im.url).filter(isSafeHttpUrl);
      if (own.length > 0) return own;
      return allSafe;
    });
  }, [shopifyProducts]);

  const activeNavRef = useRef<'flavors' | 'inside' | 'shop' | 'range'>('flavors');
  const glowRef = useRef<HTMLDivElement | null>(null);

  // DOM refs
  const navPillRef = useRef<HTMLDivElement | null>(null);
  const navHlRef = useRef<HTMLDivElement | null>(null);
  const navLinkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const bagChipRef = useRef<HTMLButtonElement | null>(null);
  const badgeRef = useRef<HTMLSpanElement | null>(null);

  const flavorsRef = useRef<HTMLElement | null>(null);
  const revealRef = useRef<HTMLDivElement | null>(null);
  const arcRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const countRef = useRef<HTMLDivElement | null>(null);
  const bitRefs = useRef<(HTMLDivElement | null)[]>([]);

  const insideRef = useRef<HTMLElement | null>(null);
  const insideDarkRef = useRef<HTMLDivElement | null>(null);
  const insideBackStageRef = useRef<HTMLDivElement | null>(null);
  const insideFrontRef = useRef<HTMLDivElement | null>(null);
  const insideFrontStageRef = useRef<HTMLDivElement | null>(null);
  const insideNumRef = useRef<HTMLDivElement | null>(null);
  const insideHeadRef = useRef<HTMLHeadingElement | null>(null);
  const insideCapRef = useRef<HTMLParagraphElement | null>(null);
  const inBarRef = useRef<HTMLDivElement | null>(null);
  const stormBitRefs = useRef<(HTMLDivElement | null)[]>([]);

  const shopRef = useRef<HTMLElement | null>(null);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cardPkRefs = useRef<(HTMLDivElement | null)[]>([]);

  const rangeRef = useRef<HTMLElement | null>(null);
  const slotPkRefs = useRef<(HTMLImageElement | null)[]>([]);

  // Mutable animation & 3D state refs
  const engineRef = useRef<Woofle3DEngine | null>(null);
  const creatingEngineRef = useRef(false);
  const storeItemsRef = useRef<Store3DItem[]>([]);
  const galleryPoolsRef = useRef<string[][]>([]);
  const storeNameRef = useRef(storeName);

  const enteredRef = useRef(reducedMotion);
  const autoplayRef = useRef(!reducedMotion);
  const activeRecipeRef = useRef(0);
  const targetRef = useRef(0);
  const posRef = useRef(reducedMotion ? 0 : -2.6);
  const lastInteractionRef = useRef(performance.now());
  const draggingRef = useRef(false);

  const slideTweenRef = useRef({
    active: false,
    from: 0,
    to: 0,
    start: 0,
    dur: 0,
    dir: 1,
    swapped: true,
    isEntrance: false,
  });

  const revealAnimRef = useRef({
    active: false,
    start: 0,
    dur: 420,
    color: getRecipeColor(0),
    cx: 0,
    cy: 0,
    R: 1000,
  });

  const flipStateRef = useRef({
    currentAngle: 0,
    fromAngle: 0,
    toAngle: 0,
    start: 0,
    dur: 0,
    active: false,
    step: 0,
    textSwapped: true,
    stormQ: 0,
  });

  const cardTiltRef = useRef<{ x: number; y: number }[]>([]);
  const phoneCenteredShopRef = useRef(false);
  const touchedPackRef = useRef(false);
  const autoFillTimersRef = useRef<number[]>([]);
  const lastDisplayStepRef = useRef(0);

  useEffect(() => {
    autoplayRef.current = autoplay;
  }, [autoplay]);

  useEffect(() => {
    storeItemsRef.current = storeItems;
    galleryPoolsRef.current = galleryPools;
    storeNameRef.current = storeName;
  }, [galleryPools, storeItems, storeName]);

  const syncTitleSize = useCallback((name: string) => {
    const el = titleRef.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const size = measureTitleFontSize(name, vw, vh);
    el.style.fontSize = `${size}px`;
    if (flavorsRef.current) {
      flavorsRef.current.style.setProperty('--title-h', `${el.offsetHeight}px`);
    }
  }, []);

  const swapCounter = useCallback(
    (numStr: string) => {
      const el = countRef.current;
      if (!el) return;
      if (reducedMotion) {
        el.textContent = numStr;
        return;
      }
      el.getAnimations().forEach((a) => a.cancel());
      el.animate(
        [
          { translate: '0 0', opacity: 1 },
          { translate: '0 -10px', opacity: 0 },
        ],
        { duration: 220, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' },
      );
      window.setTimeout(() => {
        if (!countRef.current) return;
        countRef.current.textContent = numStr;
        countRef.current.getAnimations().forEach((a) => a.cancel());
        countRef.current.animate(
          [
            { translate: '0 14px', opacity: 0 },
            { translate: '0 0', opacity: 1 },
          ],
          { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' },
        );
      }, 60);
    },
    [reducedMotion],
  );

  const swapTitle = useCallback(
    (name: string, dir: number) => {
      const el = titleRef.current;
      if (!el) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const size = measureTitleFontSize(name, vw, vh);
      el.style.fontSize = `${size}px`;

      if (reducedMotion) {
        el.innerHTML = `<span class="title-live">${renderTitleHtml(name)}</span>`;
        if (flavorsRef.current) {
          flavorsRef.current.style.setProperty('--title-h', `${el.offsetHeight}px`);
        }
        return;
      }

      const existingLive = el.querySelector('.title-live') as HTMLElement | null;
      if (existingLive) {
        const clone = existingLive.cloneNode(true) as HTMLElement;
        clone.className = 'title-out';
        clone.style.position = 'absolute';
        clone.style.left = '0';
        clone.style.right = '0';
        clone.style.top = '0';
        clone.style.pointerEvents = 'none';
        el.appendChild(clone);

        const outChars = Array.from(clone.querySelectorAll('.ch')) as HTMLElement[];
        const outY = dir >= 0 ? '-110%' : '110%';
        outChars.forEach((ch, idx) => {
          ch.animate(
            [
              { transform: 'translateY(0)', opacity: 1 },
              { transform: `translateY(${outY})`, opacity: 0 },
            ],
            {
              duration: 300,
              delay: idx * 11,
              easing: 'cubic-bezier(.45,0,.75,.3)',
              fill: 'forwards',
            },
          );
        });
        window.setTimeout(() => {
          clone.remove();
        }, 340 + outChars.length * 11);
        existingLive.remove();
      } else {
        el.innerHTML = '';
      }

      const live = document.createElement('span');
      live.className = 'title-live';
      live.style.display = 'block';
      live.innerHTML = renderTitleHtml(name);
      el.appendChild(live);

      if (flavorsRef.current) {
        flavorsRef.current.style.setProperty('--title-h', `${el.offsetHeight}px`);
      }

      const inChars = Array.from(live.querySelectorAll('.ch')) as HTMLElement[];
      const inY = dir >= 0 ? '110%' : '-110%';
      inChars.forEach((ch, idx) => {
        ch.animate(
          [
            { transform: `translateY(${inY})`, opacity: 0 },
            { transform: 'translateY(0)', opacity: 1 },
          ],
          {
            duration: 620,
            delay: 120 + idx * 22,
            easing: 'cubic-bezier(.22,1,.36,1)',
            fill: 'forwards',
          },
        );
      });
    },
    [reducedMotion],
  );

  const startColorReveal = useCallback(
    (newColor: string) => {
      const revealEl = revealRef.current;
      const flavorsEl = flavorsRef.current;
      if (!revealEl || !flavorsEl) return;

      if (reducedMotion) {
        document.documentElement.style.setProperty('--flav', newColor);
        revealEl.style.setProperty('--rv', 'transparent');
        revealEl.style.maskImage = '';
        revealEl.style.webkitMaskImage = '';
        revealAnimRef.current.active = false;
        return;
      }

      if (revealAnimRef.current.active) {
        document.documentElement.style.setProperty('--flav', revealAnimRef.current.color);
        revealEl.style.setProperty('--rv', 'transparent');
        revealEl.style.maskImage = '';
        revealEl.style.webkitMaskImage = '';
      }

      const rect = flavorsEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const heroH = rect.height || window.innerHeight;
      const { cx, cy } = computeHeroParams(vw, heroH);
      const R =
        1.45 *
        Math.max(
          Math.hypot(cx, cy),
          Math.hypot(vw - cx, cy),
          Math.hypot(cx, heroH - cy),
          Math.hypot(vw - cx, heroH - cy),
        );

      revealEl.style.setProperty('--rv', newColor);
      revealAnimRef.current = {
        active: true,
        start: performance.now(),
        dur: 420,
        color: newColor,
        cx,
        cy,
        R,
      };
    },
    [reducedMotion],
  );

  const softCrossfadeInsideText = useCallback(
    (stepIdx: number, itemIdx: number) => {
      const numEl = insideNumRef.current;
      const headEl = insideHeadRef.current;
      const capEl = insideCapRef.current;
      if (!numEl || !headEl || !capEl) return;

      const stepData = INSIDE_STATIC_STEPS[stepIdx];
      const item = storeItemsRef.current[itemIdx];

      const applyText = () => {
        numEl.textContent = stepData.num;
        if (stepIdx === 3 && item) {
          const words = item.shortTitle.toUpperCase().split(' ').filter(Boolean);
          headEl.innerHTML = words
            .map((wd) =>
              wd.length > 8
                ? `<span class="ln" style="font-size:0.7em">${escapeHtmlText(wd)}</span>`
                : `<span class="ln">${escapeHtmlText(wd)}</span>`,
            )
            .join('');
          capEl.innerHTML = [
            escapeHtmlText(item.priceLabel),
            item.availableForSale ? 'Disponible ahora en Shopify.' : 'Agotado temporalmente.',
          ].join('<br />');
        } else if (stepIdx === 2 && item) {
          headEl.innerHTML = stepData.lines
            .map((ln) => `<span class="ln">${escapeHtmlText(ln)}</span>`)
            .join('');
          const vLabel =
            item.variantsCount > 1
              ? `${item.variantsCount} variantes reales.`
              : 'Edición única en catálogo.';
          capEl.innerHTML = [
            escapeHtmlText(vLabel),
            escapeHtmlText(`Precio: ${item.priceLabel}`),
          ].join('<br />');
        } else if (stepIdx === 0) {
          headEl.innerHTML = stepData.lines
            .map((ln) => `<span class="ln">${escapeHtmlText(ln)}</span>`)
            .join('');
          capEl.innerHTML = [
            escapeHtmlText(`Catálogo oficial ${storeNameRef.current}.`),
            'Explora cada detalle en 3D.',
          ].join('<br />');
        } else {
          headEl.innerHTML = stepData.lines
            .map((ln) => `<span class="ln">${escapeHtmlText(ln)}</span>`)
            .join('');
          capEl.innerHTML = stepData.caption.map(escapeHtmlText).join('<br />');
        }
      };

      if (reducedMotion) {
        applyText();
        return;
      }

      const targets = [numEl, headEl, capEl];
      targets.forEach((el) => {
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            { translate: '0 0', opacity: 1 },
            { translate: '0 -10px', opacity: 0 },
          ],
          { duration: 240, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' },
        );
      });

      window.setTimeout(() => {
        applyText();
        targets.forEach((el) => {
          el.getAnimations().forEach((a) => a.cancel());
          el.animate(
            [
              { translate: '0 14px', opacity: 0 },
              { translate: '0 0', opacity: 1 },
            ],
            { duration: 460, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' },
          );
        });
      }, 40);
    },
    [reducedMotion],
  );

  const commitRecipeChange = useCallback(
    (newIdx: number, dir: number) => {
      const items = storeItemsRef.current;
      if (items.length === 0) return;
      const safeIdx = modN(newIdx, items.length);
      if (safeIdx === activeRecipeRef.current) return;

      activeRecipeRef.current = safeIdx;
      setActiveRecipe(safeIdx);

      const item = items[safeIdx];
      startColorReveal(item.color);
      swapTitle(item.shortTitle, dir);
      swapCounter(String(safeIdx + 1).padStart(2, '0'));

      if (flipStateRef.current.step === 3 || flipStateRef.current.step === 2) {
        softCrossfadeInsideText(flipStateRef.current.step, safeIdx);
      }
    },
    [softCrossfadeInsideText, startColorReveal, swapCounter, swapTitle],
  );

  const goTo = useCallback(
    (newTarget: number, customDur?: number) => {
      const len = storeItemsRef.current.length;
      if (len === 0) return;
      const prevTarget = targetRef.current;
      const dir = newTarget >= prevTarget ? 1 : -1;
      targetRef.current = newTarget;
      lastInteractionRef.current = performance.now();

      const newIdx = modN(newTarget, len);
      if (reducedMotion) {
        posRef.current = newTarget;
        slideTweenRef.current.active = false;
        commitRecipeChange(newIdx, dir);
        return;
      }

      const dist = Math.abs(newTarget - posRef.current);
      const dur =
        customDur ?? 650 + Math.max(0, Math.abs(newTarget - prevTarget) - 1) * 160;

      if (dist < 0.001) {
        posRef.current = newTarget;
        slideTweenRef.current.active = false;
        commitRecipeChange(newIdx, dir);
        return;
      }

      slideTweenRef.current = {
        active: true,
        from: posRef.current,
        to: newTarget,
        start: performance.now(),
        dur,
        dir,
        swapped: false,
        isEntrance: false,
      };
    },
    [commitRecipeChange, reducedMotion],
  );

  useEffect(() => {
    cartOpenRef.current = cartOpen;
    if (!cartOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCartOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [cartOpen]);

  const persistCart = useCallback((nextCart: ShopifyCart | null) => {
    setCart(nextCart);
    try {
      if (nextCart?.id) {
        window.localStorage.setItem(CART_STORAGE_KEY, nextCart.id);
      } else {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const triggerBagBump = useCallback(() => {
    if (reducedMotion) return;
    if (bagChipRef.current) {
      bagChipRef.current.classList.remove('bump');
      void bagChipRef.current.offsetWidth;
      bagChipRef.current.classList.add('bump');
    }
    if (badgeRef.current) {
      badgeRef.current.classList.remove('pop');
      void badgeRef.current.offsetWidth;
      badgeRef.current.classList.add('pop');
    }
  }, [reducedMotion]);

  const addLinesToCart = useCallback(
    async (lines: ShopifyCartLineInput[], key: string): Promise<boolean> => {
      if (lines.length === 0) return false;
      setCartMutating(true);
      setAddingKey(key);
      setCartError(null);
      try {
        const { ok, data } = await apiRequestJson<Partial<ShopifyCartResponse> & { error?: string }>(
          '/api/shopify/cart/lines',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              cartId: cart?.id,
              lines,
            }),
          },
          1,
        );
        if (!ok || !data.cart) {
          throw new Error(data?.error || 'No se pudo agregar el producto al carrito.');
        }
        persistCart(data.cart);
        triggerBagBump();
        return true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'No se pudo agregar el producto al carrito.';
        setCartError(msg);
        setCartOpen(true);
        return false;
      } finally {
        setCartMutating(false);
        setAddingKey(null);
      }
    },
    [cart?.id, persistCart, triggerBagBump],
  );

  const removeCartLine = useCallback(
    async (lineId: string) => {
      if (!cart?.id) return;
      setCartMutating(true);
      setCartError(null);
      try {
        const { status, ok, data } = await apiRequestJson<
          Partial<ShopifyCartResponse> & { error?: string }
        >(
          '/api/shopify/cart/lines',
          {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              cartId: cart.id,
              lineIds: [lineId],
            }),
          },
          1,
        );
        if (!ok || !data.cart) {
          if (status === 404) {
            persistCart(null);
          }
          throw new Error(data?.error || 'No se pudo eliminar el producto del carrito.');
        }
        persistCart(data.cart);
      } catch (err) {
        setCartError(
          err instanceof Error ? err.message : 'Error al eliminar el producto del carrito.',
        );
      } finally {
        setCartMutating(false);
      }
    },
    [cart?.id, persistCart],
  );

  const updateCartLineQuantity = useCallback(
    async (lineId: string, nextQuantity: number) => {
      if (!cart?.id) return;
      const clamped = Math.max(0, Math.min(99, Math.trunc(nextQuantity)));
      if (clamped === 0) {
        await removeCartLine(lineId);
        return;
      }
      setCartMutating(true);
      setCartError(null);
      try {
        const { status, ok, data } = await apiRequestJson<
          Partial<ShopifyCartResponse> & { error?: string }
        >(
          '/api/shopify/cart/lines',
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              cartId: cart.id,
              lines: [{ id: lineId, quantity: clamped }],
            }),
          },
          1,
        );
        if (!ok || !data.cart) {
          if (status === 404) {
            persistCart(null);
          }
          throw new Error(data?.error || 'No se pudo actualizar la cantidad.');
        }
        persistCart(data.cart);
      } catch (err) {
        setCartError(
          err instanceof Error ? err.message : 'Error al actualizar la cantidad.',
        );
      } finally {
        setCartMutating(false);
      }
    },
    [cart?.id, persistCart, removeCartLine],
  );

  const flyToCart = useCallback(
    (sourceEls: (HTMLImageElement | null)[], onAllLanded: () => void) => {
      const valid = sourceEls.filter((el): el is HTMLImageElement => el !== null);
      if (reducedMotion || !bagChipRef.current || valid.length === 0) {
        onAllLanded();
        return;
      }

      const bagRect = bagChipRef.current.getBoundingClientRect();
      const bagCx = bagRect.left + bagRect.width / 2;
      const bagCy = bagRect.top + bagRect.height / 2;
      let landed = 0;

      valid.forEach((srcEl, idx) => {
        const rect = srcEl.getBoundingClientRect();
        const clone = document.createElement('img');
        clone.className = 'fly-pack';
        clone.src = srcEl.currentSrc || srcEl.src;
        clone.alt = '';
        clone.referrerPolicy = 'no-referrer';
        clone.style.left = `${rect.left}px`;
        clone.style.top = `${rect.top}px`;
        clone.style.width = `${rect.width}px`;
        clone.style.height = `${rect.height}px`;
        clone.style.objectFit = 'contain';
        clone.style.borderRadius = '12px';
        clone.style.background = 'rgba(248, 242, 234, 0.96)';
        clone.style.transformOrigin = 'center';
        document.body.appendChild(clone);

        const srcCx = rect.left + rect.width / 2;
        const srcCy = rect.top + rect.height / 2;
        const dx = bagCx - srcCx;
        const dy = bagCy - srcCy;
        const lift = Math.min(160, 0.35 * Math.abs(dy) + 60);
        const k = Math.min(0.25, 30 / Math.max(1, rect.height));

        const anim = clone.animate(
          [
            { transform: 'translate3d(0, 0, 0) scale(1) rotate(0deg)', opacity: 1 },
            {
              transform: `translate3d(${0.4 * dx}px, ${0.4 * dy - lift}px, 0) scale(${0.45 + k}) rotate(-10deg)`,
              opacity: 1,
              offset: 0.45,
            },
            {
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(${k}) rotate(-18deg)`,
              opacity: 0.15,
            },
          ],
          {
            duration: 900,
            delay: idx * 120,
            easing: 'cubic-bezier(.5,0,.2,1)',
            fill: 'forwards',
          },
        );

        anim.onfinish = () => {
          clone.remove();
          if (bagChipRef.current) {
            bagChipRef.current.classList.remove('bump');
            void bagChipRef.current.offsetWidth;
            bagChipRef.current.classList.add('bump');
          }
          landed += 1;
          if (landed === valid.length) {
            onAllLanded();
          }
        };
      });
    },
    [reducedMotion],
  );

  const updateNavHighlight = useCallback((sectionKey: 'flavors' | 'inside' | 'shop' | 'range') => {
    const link = navLinkRefs.current[sectionKey];
    const hl = navHlRef.current;
    if (!link || !hl) return;
    hl.style.left = `${link.offsetLeft}px`;
    hl.style.width = `${link.offsetWidth}px`;
  }, []);

  const pulseGlow = useCallback(() => {
    const el = glowRef.current;
    if (!el || reducedMotion) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
  }, [reducedMotion]);

  useEffect(() => {
    activeNavRef.current = activeNav;
    updateNavHighlight(activeNav);
  }, [activeNav, heroEntered, storeName, updateNavHighlight]);

  // Fetch real catalog + store metadata direct from Shopify Storefront API.
  // On GitHub Pages there is no Express backend, so /api/shopify/catalog
  // does not exist; fetchShopifyCatalogDirect() calls Shopify from the
  // browser instead and returns the same ShopifyCatalogResponse shape.
  const fetchShopifyCatalog = useCallback(async () => {
    setShopifyLoading(true);
    setShopifyError(null);
    try {
      const data = await fetchShopifyCatalogDirect();
      const shop = data.shop ?? null;
      const products = Array.isArray(data.products) ? data.products : [];
      const collections = Array.isArray(data.collections) ? data.collections : [];

      setShopifyShop(shop);
      setShopifyProducts(products);
      setShopifyCollections(collections);
      setSelectedVariants((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const p of products) {
          if (!next[p.id] && p.variants.length > 0) {
            const firstAvailable = p.variants.find((v) => v.availableForSale);
            next[p.id] = (firstAvailable ?? p.variants[0]).id;
          }
        }
        return next;
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con Shopify Storefront API.';
      setShopifyError(msg);
      setShopifyProducts([]);
      setShopifyCollections([]);
    } finally {
      setShopifyLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchShopifyCatalog();
  }, [fetchShopifyCatalog]);

  // Restore persisted Shopify cart by cartId on mount
  useEffect(() => {
    let savedId = '';
    try {
      savedId = window.localStorage.getItem(CART_STORAGE_KEY) || '';
    } catch {
      savedId = '';
    }
    if (!savedId) return;

    let cancelled = false;
    setCartLoading(true);
    apiRequestJson<Partial<ShopifyCartResponse> & { error?: string }>(
      `/api/shopify/cart?id=${encodeURIComponent(savedId)}`,
      undefined,
      3,
    )
      .then(({ status, ok, data }) => {
        if (!ok) {
          throw new Error(data?.error || `Error ${status} al recuperar el carrito.`);
        }
        if (!cancelled) {
          persistCart(data.cart ?? null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof Error && /formato válido/i.test(err.message)) {
            persistCart(null);
          }
          setCartError(
            err instanceof Error ? err.message : 'No se pudo recuperar el carrito guardado.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCartLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [persistCart]);

  // Sync page title & hero display when storeItems or active item updates
  useEffect(() => {
    if (shopifyShop?.name) {
      document.title = `${shopifyShop.name} — Tienda Oficial`;
    }
    if (storeItems.length === 0) {
      document.documentElement.style.setProperty('--flav', getRecipeColor(0));
      if (titleRef.current) {
        const heading = shopifyError ? 'ERROR DE CONEXIÓN' : storeName.toUpperCase();
        titleRef.current.innerHTML = `<span class="title-live">${renderTitleHtml(heading)}</span>`;
        syncTitleSize(heading);
      }
      return;
    }

    const safeIdx = modN(activeRecipeRef.current, storeItems.length);
    activeRecipeRef.current = safeIdx;
    setActiveRecipe(safeIdx);
    const currentItem = storeItems[safeIdx];

    document.documentElement.style.setProperty('--flav', currentItem.color);
    if (titleRef.current) {
      titleRef.current.innerHTML = `<span class="title-live">${renderTitleHtml(currentItem.shortTitle)}</span>`;
      syncTitleSize(currentItem.shortTitle);
    }
    if (countRef.current) {
      countRef.current.textContent = String(safeIdx + 1).padStart(2, '0');
    }

    // Create or update WebGL 3D engine with real Shopify items
    const canvas = document.getElementById('gl') as HTMLCanvasElement | null;
    if (!canvas) return;

    if (engineRef.current) {
      void engineRef.current.updateItems(storeItems);
    } else if (!creatingEngineRef.current) {
      creatingEngineRef.current = true;
      createWoofle3DEngine(canvas, storeItems)
        .then((engine) => {
          creatingEngineRef.current = false;
          engineRef.current = engine;
        })
        .catch(() => {
          creatingEngineRef.current = false;
        });
    }
  }, [shopifyError, shopifyShop, storeItems, storeName, syncTitleSize]);

  // Hero entrance choreography
  const enterHero = useCallback(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;

    document.body.classList.remove('locked');
    setHeroEntered(true);
    setIntroState('out');
    window.setTimeout(() => setIntroState('hidden'), 360);

    lastInteractionRef.current = performance.now();

    if (reducedMotion) {
      posRef.current = 0;
      targetRef.current = 0;
      return;
    }

    posRef.current = -2.6;
    targetRef.current = 0;
    slideTweenRef.current = {
      active: true,
      from: -2.6,
      to: 0,
      start: performance.now(),
      dur: 1700,
      dir: 1,
      swapped: true,
      isEntrance: true,
    };

    bitRefs.current.forEach((el, i) => {
      if (!el) return;
      el.animate([{ opacity: 0 }, { opacity: 0.6 }], {
        duration: 900,
        delay: 300 + 90 * i,
        easing: 'ease-out',
        fill: 'forwards',
      });
      const dx = (i % 2 === 0 ? 1 : -1) * (12 + (i % 3));
      const dy = -(22 + 3 * i);
      const drot = (i % 2 === 0 ? 1 : -1) * (10 + (i % 3));
      el.animate(
        [
          { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
          { transform: `translate3d(${dx}px, ${dy}px, 0) rotate(${drot}deg)` },
          { transform: 'translate3d(0, 0, 0) rotate(0deg)' },
        ],
        {
          duration: 7000 + 900 * i,
          delay: 300 + 90 * i,
          easing: 'ease-in-out',
          iterations: Infinity,
          composite: 'add',
        },
      );
    });
  }, [reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      document.body.classList.remove('locked');
      bitRefs.current.forEach((el) => {
        if (el) el.style.opacity = '0.55';
      });
      return;
    }

    document.body.classList.add('locked');
    const enterTimer = window.setTimeout(enterHero, 880);
    return () => {
      window.clearTimeout(enterTimer);
    };
  }, [enterHero, reducedMotion]);

  // Shop & Range IntersectionObservers + Auto-fill 3-pack with real Shopify products
  useEffect(() => {
    if (reducedMotion) return;
    const observers: IntersectionObserver[] = [];

    if (shopRef.current) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setShopRevealed(true);
            obs.disconnect();
          }
        },
        { threshold: 0.14 },
      );
      obs.observe(shopRef.current);
      observers.push(obs);
    }

    if (rangeRef.current && storeItems.length > 0) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setRangeRevealed(true);
            if (!touchedPackRef.current) {
              const base = activeRecipeRef.current;
              const len = storeItems.length;
              [0, 1, 2].forEach((slotIdx, step) => {
                const t = window.setTimeout(() => {
                  if (touchedPackRef.current) return;
                  const idx = (base + slotIdx) % len;
                  setSlots((prev) => {
                    const next = [...prev];
                    next[slotIdx] = idx;
                    return next;
                  });
                  setGlowColor(hexWithAlpha(getRecipeColor(idx), 0.72));
                  pulseGlow();
                }, 250 + step * 160);
                autoFillTimersRef.current.push(t);
              });
            }
            obs.disconnect();
          }
        },
        { threshold: 0.25 },
      );
      obs.observe(rangeRef.current);
      observers.push(obs);
    }

    return () => {
      observers.forEach((o) => o.disconnect());
      autoFillTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, [pulseGlow, reducedMotion, storeItems.length]);

  // Main 3D / Smooth Scroll / Scroll-choreography rAF loop
  useEffect(() => {
    const canvas = document.getElementById('gl') as HTMLCanvasElement | null;
    if (!canvas) return;

    let rafId = 0;
    let smoothActive = false;
    let scrollCurrent = window.scrollY;
    let scrollTarget = window.scrollY;
    const isCoarsePointer = () => window.matchMedia('(pointer: coarse)').matches;

    const onWheel = (e: WheelEvent) => {
      if (reducedMotion || document.body.classList.contains('locked') || cartOpenRef.current) return;
      if (isCoarsePointer() || e.ctrlKey) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 33;
      else if (e.deltaMode === 2) dy *= window.innerHeight;

      if (!smoothActive) {
        scrollCurrent = window.scrollY;
        scrollTarget = window.scrollY;
        smoothActive = true;
      }
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      scrollTarget = clamp(scrollTarget + dy, 0, maxScroll);
    };

    const stopSmoothScroll = () => {
      smoothActive = false;
      scrollCurrent = window.scrollY;
      scrollTarget = window.scrollY;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      stopSmoothScroll();
      if (document.body.classList.contains('locked')) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const flavors = flavorsRef.current;
      if (!flavors) return;
      const rect = flavors.getBoundingClientRect();
      const visibleRatio =
        clamp(
          Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0),
          0,
          rect.height,
        ) / Math.max(1, rect.height);
      if (visibleRatio < 0.5) return;
      e.preventDefault();
      goTo(targetRef.current + (e.key === 'ArrowRight' ? 1 : -1));
    };

    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (engineRef.current) {
        engineRef.current.resize(vw, vh);
      } else {
        canvas.style.height = `${vh}px`;
      }
      const items = storeItemsRef.current;
      const active = items[activeRecipeRef.current];
      syncTitleSize(active ? active.shortTitle : storeNameRef.current);
      updateNavHighlight(activeNavRef.current);
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', stopSmoothScroll, { passive: true });
    window.addEventListener('resize', onResize);

    document.fonts?.ready.then(() => {
      const active = storeItemsRef.current[activeRecipeRef.current];
      syncTitleSize(active ? active.shortTitle : storeNameRef.current);
      updateNavHighlight(activeNavRef.current);
    });

    let prevTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(64, Math.max(1, now - prevTime));
      prevTime = now;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const items = storeItemsRef.current;

      // 1. Smooth scroll step
      if (smoothActive) {
        scrollCurrent += (scrollTarget - scrollCurrent) * (1 - Math.exp(-dt / 120));
        window.scrollTo(0, scrollCurrent);
        if (Math.abs(scrollTarget - scrollCurrent) < 0.5) {
          window.scrollTo(0, scrollTarget);
          smoothActive = false;
        }
      }

      // 2. Slide tween step
      const st = slideTweenRef.current;
      if (st.active && items.length > 0) {
        const rawT = clamp((now - st.start) / Math.max(1, st.dur), 0, 1);
        const eased = st.isEntrance ? entranceCurve(rawT) : glideCurve(rawT);
        posRef.current = lerp(st.from, st.to, eased);

        if (!st.swapped && rawT >= 0.12) {
          st.swapped = true;
          commitRecipeChange(modN(st.to, items.length), st.dir);
        }

        if (rawT >= 1) {
          posRef.current = st.to;
          st.active = false;
          if (!st.swapped) {
            st.swapped = true;
            commitRecipeChange(modN(st.to, items.length), st.dir);
          }
        }
      }

      // 3. Color circle reveal
      const rev = revealAnimRef.current;
      if (rev.active && revealRef.current) {
        const t = clamp((now - rev.start) / rev.dur, 0, 1);
        const r = rev.R * glideCurve(t);
        const f = Math.max(60, 0.35 * r);
        const mask = `radial-gradient(circle at ${rev.cx}px ${rev.cy}px, #000 ${Math.max(0, r - f)}px, transparent ${r}px)`;
        revealRef.current.style.maskImage = mask;
        revealRef.current.style.webkitMaskImage = mask;

        if (t >= 1) {
          rev.active = false;
          document.documentElement.style.setProperty('--flav', rev.color);
          revealRef.current.style.setProperty('--rv', 'transparent');
          revealRef.current.style.maskImage = '';
          revealRef.current.style.webkitMaskImage = '';
        }
      }

      // 4. Autoplay check
      if (
        autoplayRef.current &&
        enteredRef.current &&
        !draggingRef.current &&
        !st.active &&
        !document.hidden &&
        flavorsRef.current &&
        items.length > 1
      ) {
        const fRect = flavorsRef.current.getBoundingClientRect();
        const visH = clamp(
          Math.min(fRect.bottom, vh) - Math.max(fRect.top, 0),
          0,
          fRect.height,
        );
        if (visH / Math.max(1, fRect.height) >= 0.6) {
          if (now - lastInteractionRef.current >= 3200) {
            goTo(targetRef.current + 1);
          }
        }
      }

      // 5. Measure section rects & update nav state
      const flavorsEl = flavorsRef.current;
      const insideEl = insideRef.current;
      const shopEl = shopRef.current;
      const rangeEl = rangeRef.current;

      const flavorsRect = flavorsEl?.getBoundingClientRect();
      const insideRect = insideEl?.getBoundingClientRect();
      const shopRect = shopEl?.getBoundingClientRect();
      const rangeRect = rangeEl?.getBoundingClientRect();

      let currentSec: 'flavors' | 'inside' | 'shop' | 'range' = 'flavors';
      if (insideRect && insideRect.top <= vh * 0.35) currentSec = 'inside';
      if (shopRect && shopRect.top <= vh * 0.35) currentSec = 'shop';
      if (rangeRect && rangeRect.top <= vh * 0.35) currentSec = 'range';
      setActiveNav((prev) => (prev === currentSec ? prev : currentSec));

      let nextTheme: 'default' | 'light' | 'dark' = 'default';
      if (rangeRect && rangeRect.top <= 47) nextTheme = 'dark';
      else if (shopRect && shopRect.top <= 47 && shopRect.bottom > 47) nextTheme = 'light';
      setNavTheme((prev) => (prev === nextTheme ? prev : nextTheme));

      // 6. Section 2 pinned scaling, flips & storm
      let p1 = 0;
      let p3 = 0;
      let stormQ = 0;

      if (insideRect && insideEl) {
        const kScale =
          vw < 820 ? Math.min(vw / 390, vh / 780) : Math.min(vw / 1440, vh / 900);
        if (insideBackStageRef.current) {
          insideBackStageRef.current.style.setProperty('--k', `${kScale}`);
        }
        if (insideFrontStageRef.current) {
          insideFrontStageRef.current.style.setProperty('--k', `${kScale}`);
        }

        const pinY =
          insideRect.top > 0
            ? insideRect.top
            : insideRect.bottom < vh
              ? insideRect.bottom - vh
              : 0;
        const intersects = insideRect.bottom > 0 && insideRect.top < vh;

        if (insideFrontRef.current) {
          insideFrontRef.current.style.transform = `translateY(${pinY}px)`;
          insideFrontRef.current.style.visibility = intersects ? 'visible' : 'hidden';
        }

        const totalPin = Math.max(1, insideEl.offsetHeight - vh);
        const p = clamp(-insideRect.top / totalPin, 0, 1);
        const step = Math.floor(Math.min(p, 0.759) / 0.19);
        stormQ = clamp((p - 0.76) / 0.24, 0, 1);

        const fs = flipStateRef.current;
        fs.stormQ = stormQ;

        if (step !== fs.step) {
          const targetAngle = INSIDE_STATIC_STEPS[step].angle;
          fs.step = step;
          setInsideStep(step);

          if (reducedMotion) {
            fs.currentAngle = targetAngle;
            fs.active = false;
            softCrossfadeInsideText(step, activeRecipeRef.current);
            lastDisplayStepRef.current = step;
          } else {
            const halfTurns = clamp(Math.abs(targetAngle - fs.currentAngle) / 180, 0.4, 2);
            const dur = 720 * halfTurns;
            fs.fromAngle = fs.currentAngle;
            fs.toAngle = targetAngle;
            fs.start = now;
            fs.dur = dur;
            fs.active = true;
            fs.textSwapped = false;
          }
        }

        if (fs.active) {
          const t = clamp((now - fs.start) / Math.max(1, fs.dur), 0, 1);
          fs.currentAngle = lerp(fs.fromAngle, fs.toAngle, easeInOutSine(t));

          const triggerMs = 0.38 * Math.min(fs.dur, 720);
          if (!fs.textSwapped && now - fs.start >= triggerMs) {
            fs.textSwapped = true;
            if (lastDisplayStepRef.current !== fs.step) {
              lastDisplayStepRef.current = fs.step;
              softCrossfadeInsideText(fs.step, activeRecipeRef.current);
            }
          }

          if (t >= 1) {
            fs.currentAngle = fs.toAngle;
            fs.active = false;
            if (!fs.textSwapped) {
              fs.textSwapped = true;
              lastDisplayStepRef.current = fs.step;
              softCrossfadeInsideText(fs.step, activeRecipeRef.current);
            }
          }
        }

        const frontFade = 1 - clamp(4 * stormQ, 0, 1);
        if (insideFrontStageRef.current) {
          insideFrontStageRef.current.style.opacity = `${frontFade}`;
        }
        if (insideNumRef.current) {
          insideNumRef.current.style.opacity = `${frontFade}`;
        }
        if (insideDarkRef.current) {
          insideDarkRef.current.style.opacity = `${clamp(3.5 * stormQ, 0, 1) * 0.42}`;
        }

        // Storm 20 real Shopify product gallery pieces
        const baseSize = 0.088 * Math.min(vw, vh);
        const R = 0.55 * Math.hypot(vw, vh);
        const activePool =
          galleryPoolsRef.current[activeRecipeRef.current] ?? [];

        for (let i = 0; i < stormPieces.length; i++) {
          const el = stormBitRefs.current[i];
          if (!el) continue;
          if (stormQ <= 0 || stormQ >= 1 || reducedMotion || activePool.length === 0) {
            el.style.opacity = '0';
            continue;
          }
          const piece = stormPieces[i];
          const s = clamp((stormQ - 0.45 * piece.phase) / 0.55, 0, 1);
          if (s <= 0 || s >= 1) {
            el.style.opacity = '0';
            continue;
          }

          const imgUrl = activePool[i % activePool.length];
          if (el.dataset.imgUrl !== imgUrl) {
            el.dataset.imgUrl = imgUrl;
            el.style.backgroundImage = `url("${imgUrl}")`;
          }

          const w = baseSize;
          const h = baseSize;
          const radius = (0.06 + Math.pow(s, 1.5) * 0.95) * R;
          const px = vw / 2 + Math.cos(piece.angle) * radius;
          const py = vh / 2 + Math.sin(piece.angle) * radius * 0.8;
          const sc = (0.2 + 1.55 * s) * piece.sizeFactor;
          const rot = piece.spin * s;
          const op =
            Math.sin(Math.PI * s) *
            clamp(5 * stormQ, 0, 1) *
            clamp(6 * (1 - stormQ), 0, 1);

          el.style.width = `${w}px`;
          el.style.height = `${h}px`;
          el.style.transform = `translate3d(${px - w / 2}px, ${py - h / 2}px, 0) rotate(${rot}deg) scale(${sc})`;
          el.style.opacity = `${op}`;
        }

        p1 = clamp(1 - insideRect.top / vh, 0, 1);
      }

      if (shopRect) {
        p3 = clamp((vh - shopRect.top) / (0.7 * vh), 0, 1);
      }

      if (vw < 820 && p3 > 0 && !phoneCenteredShopRef.current && cardsRef.current) {
        phoneCenteredShopRef.current = true;
        const liveCard = cardRefs.current[activeRecipeRef.current];
        if (liveCard) {
          const strip = cardsRef.current;
          const targetLeft =
            liveCard.offsetLeft - (strip.clientWidth - liveCard.clientWidth) / 2;
          strip.scrollTo({
            left: Math.max(0, targetLeft),
            behavior: reducedMotion ? 'auto' : 'smooth',
          });
        }
      }

      // 7. Render 3D scene (Hero Pool + Traveller)
      const engine = engineRef.current;
      if (engine && items.length > 0) {
        const heroH = flavorsRect ? flavorsRect.height : vh;
        const { u, cx, cy, xSpread } = computeHeroParams(vw, heroH);
        const heroCenterY = flavorsRect ? flavorsRect.top + cy : cy;
        const pos = posRef.current;
        const jT = Math.round(targetRef.current);
        const startJ = Math.floor(pos) - 5;
        const otherHeroFade = 1 - clamp(1.6 * p1, 0, 1);

        for (let idx = 0; idx < 11; idx++) {
          const j = startJ + idx;
          const unit = engine.pool[idx];
          if (j === jT || otherHeroFade <= 0.01) {
            unit.group.visible = false;
            unit.shadowMesh.visible = false;
            continue;
          }
          const slotState = evalArcSlot(
            j - pos,
            cx,
            heroCenterY,
            u,
            xSpread,
            now,
            j,
            reducedMotion,
          );
          slotState.op *= otherHeroFade;
          engine.placePack(unit, slotState, modN(j, items.length), j, vw, vh);
        }

        const stateA = evalArcSlot(
          jT - pos,
          cx,
          heroCenterY,
          u,
          xSpread,
          now,
          jT,
          reducedMotion,
        );

        let travellerState = stateA;

        if (p1 > 0 && inBarRef.current) {
          const barRect = inBarRef.current.getBoundingClientRect();
          const bobY = reducedMotion ? 0 : Math.sin((now / 2600) * Math.PI * 2) * 6;
          const stateB: PackScreenState = {
            x: barRect.left + barRect.width / 2,
            y: barRect.top + barRect.height / 2 + bobY,
            h: barRect.height,
            rz: 14,
            ry:
              flipStateRef.current.currentAngle +
              (reducedMotion ? 0 : 720 * stormQ),
            rx: 0,
            z: 0,
            op: 1,
            sx: 1,
            sy: 1,
            shadow: 1,
          };

          travellerState = lerpPackState(travellerState, stateB, easeInOutQuad(p1));

          if (p3 > 0) {
            travellerState = {
              ...travellerState,
              op: 1 - easeInOutQuad(p3),
            };
          }
        }

        engine.placePack(
          engine.traveller,
          travellerState,
          activeRecipeRef.current,
          jT,
          vw,
          vh,
        );
        engine.render();
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', stopSmoothScroll);
      window.removeEventListener('resize', onResize);
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, [
    commitRecipeChange,
    goTo,
    reducedMotion,
    softCrossfadeInsideText,
    stormPieces,
    syncTitleSize,
    updateNavHighlight,
  ]);

  // Pointer drag & click raycast on hero .arc
  const dragMetaRef = useRef({
    down: false,
    pointerId: -1,
    downX: 0,
    pos0: 0,
    lastX: 0,
    lastT: 0,
    vel: 0,
  });

  const handleArcPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (document.body.classList.contains('locked')) return;
    if (storeItemsRef.current.length === 0) return;
    lastInteractionRef.current = performance.now();
    dragMetaRef.current = {
      down: true,
      pointerId: e.pointerId,
      downX: e.clientX,
      pos0: posRef.current,
      lastX: e.clientX,
      lastT: performance.now(),
      vel: 0,
    };
    draggingRef.current = false;
  };

  const handleArcPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const dm = dragMetaRef.current;
    const vw = window.innerWidth;
    const heroH = flavorsRef.current?.offsetHeight || window.innerHeight;
    const { u, xSpread } = computeHeroParams(vw, heroH);

    if (!dm.down) {
      if (e.pointerType === 'mouse' && engineRef.current && arcRef.current) {
        const hitJ = engineRef.current.raycastHero(
          e.clientX,
          e.clientY,
          vw,
          window.innerHeight,
        );
        arcRef.current.style.cursor = hitJ !== null ? 'pointer' : 'grab';
      }
      return;
    }

    lastInteractionRef.current = performance.now();
    const dx = e.clientX - dm.downX;

    if (!draggingRef.current && Math.abs(dx) > 6) {
      draggingRef.current = true;
      slideTweenRef.current.active = false;
      document.body.classList.add('dragging');
      try {
        e.currentTarget.setPointerCapture(dm.pointerId);
      } catch {
        // ignore
      }
    }

    if (draggingRef.current) {
      const slotPx = Math.max(1, 245 * u * xSpread);
      const newPos = dm.pos0 - dx / slotPx;
      const now = performance.now();
      const dt = Math.max(1, now - dm.lastT);
      const sampleV = (newPos - posRef.current) / dt;
      dm.vel = dm.vel * 0.6 + sampleV * 0.4;
      posRef.current = newPos;
      dm.lastX = e.clientX;
      dm.lastT = now;
    }
  };

  const finishArcPointer = (e: React.PointerEvent<HTMLDivElement>, isCancel: boolean) => {
    const dm = dragMetaRef.current;
    if (!dm.down) return;
    dm.down = false;
    lastInteractionRef.current = performance.now();

    const len = storeItemsRef.current.length;
    if (len === 0) {
      draggingRef.current = false;
      document.body.classList.remove('dragging');
      return;
    }

    if (draggingRef.current) {
      draggingRef.current = false;
      document.body.classList.remove('dragging');
      try {
        if (e.currentTarget.hasPointerCapture(dm.pointerId)) {
          e.currentTarget.releasePointerCapture(dm.pointerId);
        }
      } catch {
        // ignore
      }

      if (isCancel && Math.abs(posRef.current - Math.round(posRef.current)) <= 0.02) {
        const snapped = Math.round(posRef.current);
        posRef.current = snapped;
        targetRef.current = snapped;
        commitRecipeChange(modN(snapped, len), snapped >= targetRef.current ? 1 : -1);
        return;
      }

      const to = Math.round(posRef.current + clamp(dm.vel * 220, -2, 2));
      const dur = Math.max(380, 650 * Math.min(1, Math.abs(to - posRef.current) + 0.35));
      goTo(to, dur);
      return;
    }

    if (!isCancel && engineRef.current) {
      const hitJ = engineRef.current.raycastHero(
        e.clientX,
        e.clientY,
        window.innerWidth,
        window.innerHeight,
      );
      if (hitJ !== null) {
        const k = hitJ - targetRef.current;
        if (k !== 0) {
          goTo(targetRef.current + k);
        }
      }
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const scrollToInsideStep = (stepIdx: number) => {
    const el = insideRef.current;
    if (!el) return;
    const total = Math.max(1, el.offsetHeight - window.innerHeight);
    const pTarget = (stepIdx + 0.5) * 0.19;
    const top = el.getBoundingClientRect().top + window.scrollY + pTarget * total;
    window.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const focusProductInHero = (productId: string) => {
    const idx = storeItems.findIndex((it) => it.id === productId);
    if (idx !== -1 && storeItems.length > 0) {
      const currentMod = modN(targetRef.current, storeItems.length);
      let delta = idx - currentMod;
      if (delta > storeItems.length / 2) delta -= storeItems.length;
      if (delta < -storeItems.length / 2) delta += storeItems.length;
      goTo(targetRef.current + delta);
    }
    scrollToSection('flavors');
  };

  // Card hover tilt & click poke
  const handleCardMove = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const card = cardRefs.current[idx];
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const y = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    cardTiltRef.current[idx] = { x, y };
    card.style.transform = `translateY(-8px) rotateX(${(-y * 12).toFixed(2)}deg) rotateY(${(x * 12).toFixed(2)}deg)`;
    card.style.boxShadow = '0 24px 40px -18px rgba(40,30,20,.35)';
  };

  const handleCardLeave = (idx: number) => {
    cardTiltRef.current[idx] = { x: 0, y: 0 };
    const card = cardRefs.current[idx];
    if (!card) return;
    card.style.transform = '';
    card.style.boxShadow = '';
  };

  const handleCardPoke = (idx: number) => {
    const pkEl = cardPkRefs.current[idx];
    if (!pkEl || reducedMotion) return;
    pkEl.animate(
      [
        { transform: 'translateZ(30px) scale(1, 1)' },
        { transform: 'translateZ(30px) scale(1.06, 0.93)', offset: 0.3 },
        { transform: 'translateZ(30px) scale(0.97, 1.04)', offset: 0.6 },
        { transform: 'translateZ(30px) scale(1, 1)' },
      ],
      { duration: 500, easing: 'ease-out' },
    );
  };

  // Range 3-pack builder actions
  const builderProducts = useMemo(() => shopifyProducts.slice(0, 6), [shopifyProducts]);

  const handlePickThumb = (prodIdx: number) => {
    touchedPackRef.current = true;
    const emptyIdx = slots.findIndex((s) => s === null);
    if (emptyIdx === -1) return;
    const next = [...slots];
    next[emptyIdx] = prodIdx;
    setSlots(next);
    setGlowColor(hexWithAlpha(getRecipeColor(prodIdx), 0.72));
    pulseGlow();
  };

  const handleRemoveSlot = (slotIdx: number) => {
    touchedPackRef.current = true;
    const next = [...slots];
    next[slotIdx] = null;
    setSlots(next);
    pulseGlow();
  };

  const filledCount = slots.filter((s) => s !== null).length;

  const comboTotal = useMemo(() => {
    let sum = 0;
    let currency = 'PEN';
    for (const slotIdx of slots) {
      if (slotIdx === null) continue;
      const p = builderProducts[slotIdx];
      if (!p) continue;
      const price = p.variants[0]?.price ?? p.priceRange.minVariantPrice;
      currency = price.currencyCode || currency;
      const val = Number(price.amount);
      if (!Number.isNaN(val)) sum += val;
    }
    return { sum, currency };
  }, [builderProducts, slots]);

  const handleAddCardProduct = async (
    product: ShopifyProduct,
    variant: ShopifyVariant | null,
    cardIdx: number,
  ) => {
    if (cartMutating) return;
    if (!variant || !variant.availableForSale) {
      setCartError(`"${product.title}" no tiene stock disponible en esta variante.`);
      setCartOpen(true);
      return;
    }

    const cardImg = cardPkRefs.current[cardIdx]?.querySelector('img') as HTMLImageElement | null;
    const ok = await addLinesToCart([{ merchandiseId: variant.id, quantity: 1 }], product.id);
    if (ok) {
      if (cardImg) {
        flyToCart([cardImg], () => setCartOpen(true));
      } else {
        setCartOpen(true);
      }
    }
  };

  const handleBuy3Pack = async () => {
    if (filledCount < 3 || buyAdded || cartMutating) return;
    touchedPackRef.current = true;

    const aggregated = new Map<string, number>();
    for (const slotProdIdx of slots) {
      if (slotProdIdx === null) continue;
      const product = builderProducts[slotProdIdx];
      if (!product) continue;
      const preferred =
        product.variants.find((v) => v.id === selectedVariants[product.id]) ??
        product.variants.find((v) => v.availableForSale) ??
        product.variants[0] ??
        null;
      if (!preferred || !preferred.availableForSale) {
        setCartError(
          `El producto "${product.title}" está agotado y no puede agregarse al combo.`,
        );
        setCartOpen(true);
        return;
      }
      aggregated.set(preferred.id, (aggregated.get(preferred.id) ?? 0) + 1);
    }

    const lines: ShopifyCartLineInput[] = Array.from(aggregated.entries()).map(
      ([merchandiseId, quantity]) => ({ merchandiseId, quantity }),
    );
    if (lines.length === 0) return;

    const sourceEls = [0, 1, 2].map((i) => slotPkRefs.current[i]);
    const ok = await addLinesToCart(lines, 'combo-3pack');
    if (ok) {
      flyToCart(sourceEls, () => setCartOpen(true));
      setSlots([null, null, null]);
      setBuyAdded(true);
      window.setTimeout(() => setBuyAdded(false), 1600);
    }
  };

  const activeGallery = galleryPools[activeRecipe] ?? [];

  return (
    <>
      {/* INTRO */}
      {introState !== 'hidden' && (
        <div
          id="intro"
          className={introState === 'cream' ? 'cream' : 'out'}
          aria-hidden={introState === 'out'}
        >
          <div id="stamp">
            <PandaPopMark className="mark" />
            <span className="word">{storeName.toUpperCase()}</span>
          </div>
          <button id="skip" type="button" onClick={enterHero}>
            Saltar intro
          </button>
        </div>
      )}

      {/* NAV */}
      <header
        id="nav"
        className={[
          heroEntered ? 'in' : '',
          navTheme === 'light' ? 'light' : navTheme === 'dark' ? 'dark' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <a
          href="#flavors"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('flavors');
          }}
        >
          <PandaPopMark />
          <span className="brand-word">{storeName.toUpperCase()}</span>
        </a>

        <nav className="nav-pill" ref={navPillRef} aria-label="Navegación principal">
          <div className="nav-hl" ref={navHlRef} />
          {(
            [
              ['flavors', 'Productos'],
              ['inside', 'Detalles'],
              ['shop', 'Catálogo'],
              ['range', 'Combo x3'],
            ] as const
          ).map(([id, label]) => (
            <a
              key={id}
              ref={(el) => {
                navLinkRefs.current[id] = el;
              }}
              href={`#${id}`}
              className={`nav-link${activeNav === id ? ' active' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                scrollToSection(id);
              }}
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="nav-right">
          <button
            type="button"
            className="chip chip-off"
            onClick={() => scrollToSection('range')}
          >
            PACK X3
          </button>
          <button
            ref={bagChipRef}
            type="button"
            className="chip chip-bag"
            aria-label={`Abrir carrito, ${cartCount} ${cartCount === 1 ? 'producto' : 'productos'}`}
            aria-expanded={cartOpen}
            aria-controls="cart-drawer"
            onClick={() => setCartOpen(true)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            {cartCount > 0 && (
              <span ref={badgeRef} className="bag-badge">
                {cartCount}
              </span>
            )}
          </button>
          <a
            href="#shop"
            className="chip-dibs"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('shop');
            }}
          >
            Explorar
          </a>
        </div>
      </header>

      {/* SECTION 1: HERO 3D SHOPIFY CAROUSEL */}
      <section id="flavors" ref={flavorsRef}>
        <div className="reveal" ref={revealRef} />
        <div className={`rings${heroEntered ? ' in' : ''}`} />

        {shopifyLoading && (
          <div className="hero-loading" role="status">
            Cargando {storeName} desde Shopify...
          </div>
        )}

        {!shopifyLoading && shopifyError && storeItems.length === 0 && (
          <div className="hero-error" role="alert">
            <span>{shopifyError}</span>
            <button
              type="button"
              className="shop-retry"
              onClick={() => void fetchShopifyCatalog()}
            >
              Reintentar
            </button>
          </div>
        )}

        <div className="bits" aria-hidden="true">
          {HERO_BITS_SPEC.map((b, i) => {
            const imgUrl =
              activeGallery.length > 0
                ? activeGallery[b.offset % activeGallery.length]
                : undefined;
            const hideOnPhone = !b.mobileKeep;
            return (
              <div
                key={i}
                ref={(el) => {
                  bitRefs.current[i] = el;
                }}
                className={`bit${hideOnPhone ? ' max-[819px]:hidden' : ''}`}
                style={{
                  left: `${b.xFrac * 100}%`,
                  top: `${b.yFrac * 100}%`,
                  width: `calc(${b.size} * var(--bit-mul, 1) * var(--u))`,
                  height: `calc(${b.size} * var(--bit-mul, 1) * var(--u))`,
                  marginLeft: `calc(${-b.size * 0.5} * var(--bit-mul, 1) * var(--u))`,
                  marginTop: `calc(${-b.size * 0.5} * var(--bit-mul, 1) * var(--u))`,
                  transform: `rotate(${b.rot}deg)`,
                  backgroundImage: imgUrl ? `url("${imgUrl}")` : undefined,
                  visibility: imgUrl ? 'visible' : 'hidden',
                }}
              />
            );
          })}
        </div>

        <div
          className="arc"
          ref={arcRef}
          onPointerDown={handleArcPointerDown}
          onPointerMove={handleArcPointerMove}
          onPointerUp={(e) => finishArcPointer(e, false)}
          onPointerCancel={(e) => finishArcPointer(e, true)}
        />

        <button
          id="play"
          type="button"
          className={heroEntered && storeItems.length > 1 ? 'in' : undefined}
          aria-label="Siguiente producto"
          onClick={() => goTo(targetRef.current + 1)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="13 6 19 12 13 18" />
          </svg>
        </button>

        <h1
          id="title"
          ref={titleRef}
          className="disp"
          aria-live="polite"
        />

        <div id="count" ref={countRef} className={heroEntered ? 'in' : undefined}>
          01
        </div>

        <button
          id="auto"
          type="button"
          className={heroEntered && storeItems.length > 1 ? 'in' : undefined}
          aria-pressed={autoplay}
          onClick={() => {
            lastInteractionRef.current = performance.now();
            setAutoplay((a) => !a);
          }}
        >
          <span className="ring" aria-hidden="true">
            {autoplay ? (
              <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
                <rect x="2" y="1.5" width="2.8" height="9" rx="1.2" />
                <rect x="7.2" y="1.5" width="2.8" height="9" rx="1.2" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor">
                <path d="M3 1.8l7.2 4.2L3 10.2z" />
              </svg>
            )}
          </span>
          <span className="lbl">AUTOPLAY</span>
        </button>
      </section>

      {/* SECTION 2: PINNED SHOWCASE & 180° SPEC FLIP */}
      <section id="inside" ref={insideRef}>
        <div className="pin">
          <div className="in-dark" ref={insideDarkRef} />
          <div className="in-stage" ref={insideBackStageRef}>
            <div className="in-num" ref={insideNumRef}>
              01
            </div>
            <div id="inBar" ref={inBarRef} />
          </div>
        </div>
      </section>

      {/* SECTION 2 FRONT LAYER */}
      <div id="inFront" ref={insideFrontRef}>
        <div className="in-stage" ref={insideFrontStageRef}>
          <h2 className="disp in-head" ref={insideHeadRef}>
            <span className="ln">DISEÑO</span>
            <span className="ln">EN VIVO</span>
          </h2>

          <div className="in-icons">
            <button
              type="button"
              className={`in-ico${insideStep === 0 ? ' active' : ''}`}
              aria-label="Paso 1: Diseño en vivo"
              onClick={() => scrollToInsideStep(0)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
              </svg>
            </button>
            <button
              type="button"
              className={`in-ico${insideStep === 1 ? ' active' : ''}`}
              aria-label="Paso 2: Datos reales"
              onClick={() => scrollToInsideStep(1)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <line x1="7" y1="9" x2="17" y2="9" />
                <line x1="7" y1="13" x2="14" y2="13" />
              </svg>
            </button>
            <button
              type="button"
              className={`in-ico${insideStep === 2 ? ' active' : ''}`}
              aria-label="Paso 3: Variantes"
              onClick={() => scrollToInsideStep(2)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="8" cy="8" r="3" />
                <circle cx="16" cy="16" r="3" />
                <line x1="16" y1="5" x2="16" y2="10" />
                <line x1="8" y1="14" x2="8" y2="19" />
              </svg>
            </button>
            <button
              type="button"
              className={`in-ico${insideStep === 3 ? ' active' : ''}`}
              aria-label="Paso 4: Disponibilidad"
              onClick={() => scrollToInsideStep(3)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
              </svg>
            </button>
          </div>

          <p className="in-cap" ref={insideCapRef}>
            Catálogo oficial {storeName}.
            <br />
            Explora cada detalle en 3D.
          </p>
        </div>

        <div className="storm-layer" aria-hidden="true">
          {stormPieces.map((_, i) => (
            <div
              key={i}
              ref={(el) => {
                stormBitRefs.current[i] = el;
              }}
              className="storm-bit"
            />
          ))}
        </div>
      </div>

      {/* SECTION 3: SHOPIFY CATALOG (#shop) */}
      <section
        id="shop"
        ref={shopRef}
        className={shopRevealed ? 'revealed' : undefined}
      >
        <h2 className="disp shop-head">
          <span className="reveal-line">
            <span>EXPLORA</span>
          </span>
          <span className="reveal-line d2">
            <span>{storeName.toUpperCase()}</span>
          </span>
        </h2>

        <p className="shop-cap">
          {`Productos reales de ${storeName}.\nStock, variantes y precios\nactualizados desde Shopify.`}
        </p>

        {!shopifyLoading && !shopifyError && shopifyCollections.length > 0 && (
          <div className="shop-collections" role="tablist" aria-label="Colecciones de Shopify">
            <button
              type="button"
              role="tab"
              aria-selected={selectedCollection === 'all'}
              className={`shop-col-btn${selectedCollection === 'all' ? ' active' : ''}`}
              onClick={() => setSelectedCollection('all')}
            >
              Todas ({shopifyProducts.length})
            </button>
            {shopifyCollections.map((col) => (
              <button
                key={col.id}
                type="button"
                role="tab"
                aria-selected={selectedCollection === col.handle}
                className={`shop-col-btn${selectedCollection === col.handle ? ' active' : ''}`}
                onClick={() => setSelectedCollection(col.handle)}
              >
                {col.title}
              </button>
            ))}
          </div>
        )}

        {shopifyLoading ? (
          <div className="shop-status" role="status">
            <span>Cargando productos y colecciones reales desde Shopify...</span>
          </div>
        ) : shopifyError ? (
          <div className="shop-status" role="alert">
            <span>No se pudieron cargar los productos de Shopify: {shopifyError}</span>
            <button
              type="button"
              className="shop-retry"
              onClick={() => void fetchShopifyCatalog()}
            >
              Reintentar
            </button>
          </div>
        ) : (() => {
          const visibleProducts =
            selectedCollection === 'all'
              ? shopifyProducts
              : shopifyProducts.filter((p) =>
                  p.collectionHandles.includes(selectedCollection),
                );

          if (visibleProducts.length === 0) {
            return (
              <div className="shop-status">
                <span>
                  No se encontraron productos publicados en Shopify para esta selección.
                </span>
              </div>
            );
          }

          return (
            <div className="cards" ref={cardsRef}>
              {visibleProducts.map((product, idx) => {
                const paletteColor = getRecipeColor(idx);
                const activeVariant =
                  product.variants.find((v) => v.id === selectedVariants[product.id]) ??
                  product.variants[0] ??
                  null;
                const displayImage =
                  activeVariant?.image ?? product.images[0] ?? null;
                const safeImgUrl =
                  displayImage && isSafeHttpUrl(displayImage.url)
                    ? displayImage.url
                    : null;
                const imgBroken = Boolean(failedImages[product.id]);
                const price =
                  activeVariant?.price ?? product.priceRange.minVariantPrice;
                const isAvailable =
                  activeVariant?.availableForSale ?? product.availableForSale;
                const showVariants =
                  product.variants.length > 1 ||
                  (product.variants.length === 1 &&
                    product.variants[0].title !== 'Default Title');

                return (
                  <div
                    key={product.id}
                    ref={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                    className="card"
                    style={{
                      backgroundColor: paletteColor,
                      transitionDelay: shopRevealed ? `${idx * 80}ms` : '0ms',
                    }}
                    onPointerMove={(e) => handleCardMove(idx, e)}
                    onPointerLeave={() => handleCardLeave(idx)}
                    onClick={() => handleCardPoke(idx)}
                  >
                    <h3 className="disp card-name" title={product.title}>
                      {product.title}
                    </h3>

                    <div
                      ref={(el) => {
                        cardPkRefs.current[idx] = el;
                      }}
                      className="pk"
                    >
                      {safeImgUrl && !imgBroken ? (
                        <img
                          src={safeImgUrl}
                          alt={displayImage?.altText || product.title}
                          className="card-img"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({
                              ...prev,
                              [product.id]: true,
                            }))
                          }
                        />
                      ) : (
                        <div className="card-img-fallback">{product.title}</div>
                      )}
                    </div>

                    <div className="card-meta">
                      {product.description && (
                        <p className="card-desc">{product.description}</p>
                      )}

                      {showVariants && (
                        <div
                          className="card-variants"
                          role="group"
                          aria-label={`Variantes de ${product.title}`}
                        >
                          {product.variants.map((variant) => {
                            const selected = activeVariant?.id === variant.id;
                            return (
                              <button
                                key={variant.id}
                                type="button"
                                className={`card-var-btn${selected ? ' active' : ''}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedVariants((prev) => ({
                                    ...prev,
                                    [product.id]: variant.id,
                                  }));
                                  setFailedImages((prev) => ({
                                    ...prev,
                                    [product.id]: false,
                                  }));
                                }}
                              >
                                {variant.title}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="card-price-row">
                        <span>{formatMoney(price.amount, price.currencyCode)}</span>
                        <div className="card-actions">
                          <span className={`card-stock${isAvailable ? '' : ' out'}`}>
                            {isAvailable ? 'Disponible' : 'Agotado'}
                          </span>
                          <button
                            type="button"
                            className="card-focus-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              focusProductInHero(product.id);
                            }}
                          >
                            Ver 3D ↑
                          </button>
                          <button
                            type="button"
                            className="card-add-btn"
                            disabled={!isAvailable || !activeVariant || cartMutating}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleAddCardProduct(product, activeVariant, idx);
                            }}
                          >
                            {addingKey === product.id
                              ? 'Agregando...'
                              : isAvailable
                                ? 'Agregar'
                                : 'Agotado'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

      {/* SECTION 4: DYNAMIC 3-PRODUCT COMBO BUILDER FROM SHOPIFY */}
      <section
        id="range"
        ref={rangeRef}
        className={rangeRevealed ? 'revealed' : undefined}
      >
        <div className="range-left">
          <h2 className="disp range-head">
            <span className="reveal-line">
              <span>ARMA TU</span>
            </span>
            <span className="reveal-line d2">
              <span>
                <span className="badge-3">3</span> PACK &amp;
              </span>
            </span>
            <span className="reveal-line d2">
              <span>COMBINA</span>
            </span>
          </h2>

          {builderProducts.length > 0 ? (
            <div className="thumbs">
              {builderProducts.map((product, idx) => {
                const imgUrl = product.images[0]?.url;
                const safeImgUrl = isSafeHttpUrl(imgUrl) ? imgUrl : null;
                const countInPack = slots.filter((s) => s === idx).length;
                const shortName = shortenProductTitle(product.title, 2);
                return (
                  <button
                    key={product.id}
                    type="button"
                    className="thumb"
                    title={product.title}
                    onClick={() => handlePickThumb(idx)}
                  >
                    <span
                      className="thumb-box"
                      style={{ backgroundColor: getRecipeColor(idx) }}
                    >
                      {safeImgUrl ? (
                        <img
                          src={safeImgUrl}
                          alt={shortName}
                          className="thumb-pk"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="thumb-pk">{String(idx + 1).padStart(2, '0')}</span>
                      )}
                    </span>
                    <span className="thumb-name">{shortName}</span>
                    <span className={`thumb-mark${countInPack > 0 ? ' on' : ''}`}>
                      {countInPack === 1 ? '✓' : countInPack > 1 ? countInPack : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="in-cap static text-left mt-6">
              {shopifyError
                ? 'Conecta Shopify para armar tu combo.'
                : 'Cargando productos reales de Shopify...'}
            </p>
          )}

          <button
            id="buy"
            type="button"
            disabled={(filledCount < 3 && !buyAdded) || cartMutating}
            className={buyAdded ? 'added' : undefined}
            onClick={() => void handleBuy3Pack()}
          >
            {addingKey === 'combo-3pack' ? (
              <span>Agregando combo...</span>
            ) : buyAdded ? (
              <span>Agregado al carrito</span>
            ) : filledCount < 3 ? (
              <>
                <span>Elige {3 - filledCount} más</span>
                {comboTotal.sum > 0 && (
                  <span className="price">
                    {formatMoney(String(comboTotal.sum), comboTotal.currency)}
                  </span>
                )}
              </>
            ) : (
              <>
                <span>Agregar combo x3</span>
                <span className="price">
                  {formatMoney(String(comboTotal.sum), comboTotal.currency)}
                </span>
              </>
            )}
          </button>
        </div>

        <div
          ref={glowRef}
          className="glow"
          style={{ '--g': glowColor } as React.CSSProperties}
        >
          {slots.map((prodIdx, slotIdx) => {
            const product = prodIdx !== null ? builderProducts[prodIdx] : null;
            const imgUrl = product?.images[0]?.url;
            const safeImgUrl = isSafeHttpUrl(imgUrl) ? imgUrl : null;
            const isFilled = Boolean(product);
            return (
              <div
                key={slotIdx}
                className={`slot slot-${slotIdx}${isFilled ? ' filled' : ''}`}
              >
                {product && safeImgUrl && (
                  <img
                    key={`${slotIdx}-${product.id}`}
                    ref={(el) => {
                      slotPkRefs.current[slotIdx] = el;
                    }}
                    src={safeImgUrl}
                    alt={product.title}
                    className="slot-pk"
                    referrerPolicy="no-referrer"
                  />
                )}
                <button
                  type="button"
                  className="slot-x"
                  aria-label={
                    product
                      ? `Quitar ${product.title} del espacio ${slotIdx + 1}`
                      : `Espacio vacío ${slotIdx + 1}`
                  }
                  onClick={() => isFilled && handleRemoveSlot(slotIdx)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* SHOPIFY CART DRAWER */}
      <div
        className={`cart-backdrop${cartOpen ? ' open' : ''}`}
        aria-hidden={!cartOpen}
        onClick={() => setCartOpen(false)}
      />
      <aside
        id="cart-drawer"
        className={`cart-drawer${cartOpen ? ' open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Carrito de compras"
        aria-hidden={!cartOpen}
      >
        <div className="cart-head">
          <div className="cart-title-wrap">
            <h2 className="disp cart-title">CARRITO</h2>
            <span className="cart-count-pill">
              {cartCount} {cartCount === 1 ? 'ítem' : 'ítems'}
            </span>
          </div>
          <button
            type="button"
            className="cart-close"
            aria-label="Cerrar carrito"
            onClick={() => setCartOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {cartError && (
          <div className="cart-error" role="alert">
            <span>{cartError}</span>
            <button
              type="button"
              className="cart-error-dismiss"
              aria-label="Cerrar mensaje de error"
              onClick={() => setCartError(null)}
            >
              ✕
            </button>
          </div>
        )}

        <div className="cart-body">
          {cartLoading ? (
            <div className="cart-empty" role="status">
              <p className="cart-empty-title">Recuperando tu carrito...</p>
              <p className="cart-empty-sub">Conectando con Shopify Storefront.</p>
            </div>
          ) : !cart || cart.lines.length === 0 ? (
            <div className="cart-empty">
              <p className="cart-empty-title">Tu carrito está vacío</p>
              <p className="cart-empty-sub">
                Agrega productos reales del catálogo de {storeName} o arma tu Pack x3.
              </p>
              <button
                type="button"
                className="cart-empty-cta"
                onClick={() => {
                  setCartOpen(false);
                  scrollToSection('shop');
                }}
              >
                Explorar catálogo
              </button>
            </div>
          ) : (
            <ul className="cart-lines">
              {cart.lines.map((line) => {
                const lineImg =
                  line.image && isSafeHttpUrl(line.image.url) ? line.image.url : null;
                const showVariant =
                  line.variantTitle && line.variantTitle !== 'Default Title';
                return (
                  <li key={line.id} className="cart-line">
                    <div className="cart-line-thumb">
                      {lineImg ? (
                        <img
                          src={lineImg}
                          alt={line.image?.altText || line.productTitle}
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="cart-line-thumb-fb">
                          {shortenProductTitle(line.productTitle, 1)}
                        </span>
                      )}
                    </div>

                    <div className="cart-line-info">
                      <div className="cart-line-top">
                        <div>
                          <h3 className="cart-line-title">{line.productTitle}</h3>
                          {showVariant && (
                            <p className="cart-line-variant">{line.variantTitle}</p>
                          )}
                          <p className="cart-line-unit">
                            {formatMoney(
                              line.unitPrice.amount,
                              line.unitPrice.currencyCode,
                            )}{' '}
                            c/u
                          </p>
                        </div>
                        <button
                          type="button"
                          className="cart-line-remove"
                          disabled={cartMutating}
                          aria-label={`Eliminar ${line.productTitle}`}
                          onClick={() => void removeCartLine(line.id)}
                        >
                          Eliminar
                        </button>
                      </div>

                      <div className="cart-line-bottom">
                        <div className="cart-qty">
                          <button
                            type="button"
                            className="cart-qty-btn"
                            disabled={cartMutating}
                            aria-label={`Disminuir cantidad de ${line.productTitle}`}
                            onClick={() =>
                              void updateCartLineQuantity(line.id, line.quantity - 1)
                            }
                          >
                            −
                          </button>
                          <span className="cart-qty-val">{line.quantity}</span>
                          <button
                            type="button"
                            className="cart-qty-btn"
                            disabled={cartMutating || line.quantity >= 99}
                            aria-label={`Aumentar cantidad de ${line.productTitle}`}
                            onClick={() =>
                              void updateCartLineQuantity(line.id, line.quantity + 1)
                            }
                          >
                            +
                          </button>
                        </div>

                        <span className="cart-line-sub">
                          {formatMoney(
                            line.subtotalAmount.amount,
                            line.subtotalAmount.currencyCode,
                          )}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {cart && cart.lines.length > 0 && (
          <div className="cart-foot">
            <div className="cart-summary-row">
              <span>Subtotal</span>
              <span>
                {formatMoney(
                  cart.cost.subtotalAmount.amount,
                  cart.cost.subtotalAmount.currencyCode,
                )}
              </span>
            </div>
            {cart.cost.totalTaxAmount &&
              Number(cart.cost.totalTaxAmount.amount) > 0 && (
                <div className="cart-summary-row">
                  <span>Impuestos</span>
                  <span>
                    {formatMoney(
                      cart.cost.totalTaxAmount.amount,
                      cart.cost.totalTaxAmount.currencyCode,
                    )}
                  </span>
                </div>
              )}
            <div className="cart-summary-total">
              <span>Total estimado</span>
              <span>
                {formatMoney(
                  cart.cost.totalAmount.amount,
                  cart.cost.totalAmount.currencyCode,
                )}
              </span>
            </div>

            {isSafeHttpsUrl(cart.checkoutUrl) ? (
              <a
                href={cart.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`cart-checkout-btn${cartMutating ? ' busy' : ''}`}
                aria-disabled={cartMutating}
                onClick={(e) => {
                  if (cartMutating) e.preventDefault();
                }}
              >
                {cartMutating ? 'Actualizando...' : 'Finalizar compra en Shopify →'}
              </a>
            ) : (
              <button type="button" className="cart-checkout-btn" disabled>
                Checkout no disponible
              </button>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
