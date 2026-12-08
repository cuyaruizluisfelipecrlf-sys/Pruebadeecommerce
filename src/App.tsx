import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import {
  ArrowUpRight,
  Mail,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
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

// Cliente directo a Shopify: en GitHub Pages no existe el backend Express
// (server.ts), así que el catálogo y el carrito se consultan desde el
// navegador con la Storefront API, usando el mismo shopifyClient.ts que ya
// estaba en el repo.
import {
  addShopifyCartLinesDirect,
  fetchShopifyCartDirect,
  fetchShopifyCatalogDirect,
  removeShopifyCartLinesDirect,
  updateShopifyCartLinesDirect,
} from './shopifyClient';

const CART_STORAGE_KEY = 'pandapop_shopify_cart_id';

// En GitHub Pages el sitio vive bajo /Pruebadeecommerce/, así que las rutas
// de imágenes deben llevar el base del build (import.meta.env.BASE_URL),
// que es /Pruebadeecommerce/ en Pages y / en dev/AI Studio. Con rutas
// absolutas como /src/assets/... el navegador las buscaba en la raíz del
// dominio y daban 404: por eso no se veían el perro ni los iconos de About.
const ASSET_BASE = import.meta.env.BASE_URL;

const HERO_PORTRAIT_URL =
  `${ASSET_BASE}src/assets/images/schnauzer_puppy_eyebase_1796695212181.png`;

const ABOUT_CORNER_PROPS = {
  bone: `${ASSET_BASE}src/assets/images/about_prop_bone.png`,
  paw: `${ASSET_BASE}src/assets/images/about_prop_paw.png`,
  collar: `${ASSET_BASE}src/assets/images/about_prop_collar.png`,
  doghouse: `${ASSET_BASE}src/assets/images/about_prop_doghouse.png`,
} as const;

const MARQUEE_GIFS = [
  'https://motionsites.ai/assets/hero-space-voyage-preview-eECLH3Yc.gif',
  'https://motionsites.ai/assets/hero-codenest-preview-Cgppc2qV.gif',
  'https://motionsites.ai/assets/hero-vex-ventures-preview-BczMFIiw.gif',
  'https://motionsites.ai/assets/hero-stellar-ai-v2-preview-DjvxjG3C.gif',
  'https://motionsites.ai/assets/hero-asme-preview-B_nGDnTP.gif',
  'https://motionsites.ai/assets/hero-transform-data-preview-Cx5OU29N.gif',
  'https://motionsites.ai/assets/hero-vitara-preview-Cjz2QYyU.gif',
  'https://motionsites.ai/assets/hero-terra-preview-BFjrCr7T.gif',
  'https://motionsites.ai/assets/hero-skyelite-preview-DHaZIgUv.gif',
  'https://motionsites.ai/assets/hero-aethera-preview-DknSlcTa.gif',
  'https://motionsites.ai/assets/hero-designpro-preview-D8c5_een.gif',
  'https://motionsites.ai/assets/hero-stellar-ai-preview-D3HL6bw1.gif',
  'https://motionsites.ai/assets/hero-xportfolio-preview-D4A8maiC.gif',
  'https://motionsites.ai/assets/hero-orbit-web3-preview-BXt4OttD.gif',
  'https://motionsites.ai/assets/hero-nexora-preview-cx5HmUgo.gif',
  'https://motionsites.ai/assets/hero-evr-ventures-preview-DZxeVFEX.gif',
  'https://motionsites.ai/assets/hero-planet-orbit-preview-DWAP8Z1P.gif',
  'https://motionsites.ai/assets/hero-new-era-preview-CocuDUm9.gif',
  'https://motionsites.ai/assets/hero-wealth-preview-B70idl_u.gif',
  'https://motionsites.ai/assets/hero-luminex-preview-CxOP7ce6.gif',
  'https://motionsites.ai/assets/hero-celestia-preview-0yO3jXO8.gif',
];

const CLIENT_REVIEWS = [
  {
    num: '01',
    product: 'Nylon LED Dog Leash',
    client: 'Sofía Mendoza',
    role: 'Dueña de Schnauzer · Cliente verificada',
    rating: '5.0 / 5',
    image:
      'https://cdn.shopify.com/s/files/1/0888/7314/0592/files/S4f5b620ca85347838a2b71daabf907d1H.webp?v=1796264852',
    quote:
      'Los paseos nocturnos con mi Schnauzer ahora son mucho más seguros: la correa LED se ve desde lejos y caminamos tranquilos.',
  },
  {
    num: '02',
    product: 'Led night light',
    client: 'Mateo Paredes',
    role: 'Arquitecto · Cliente verificado',
    rating: '5.0 / 5',
    image:
      'https://cdn.shopify.com/s/files/1/0888/7314/0592/files/S4221662b27a94c22aebd3458b0ac9e85v.webp?v=1796076819',
    quote:
      'La luz cálida es perfecta para la noche: ilumina lo justo sin encandilar y queda muy bien en el escritorio.',
  },
  {
    num: '03',
    product: 'ATTACK SHARK R5',
    client: 'Camila Rojas',
    role: 'Jugadora competitiva · Cliente verificada',
    rating: '5.0 / 5',
    image:
      'https://cdn.shopify.com/s/files/1/0888/7314/0592/files/S5c37ed9444a74a7aab1905e6140f2f8ab.webp?v=1796140001',
    quote:
      'La respuesta del mouse es instantánea, se nota en cada partida. Ligero, preciso y sin retraso.',
  },
  {
    num: '04',
    product: 'CHUWI Laptop',
    client: 'Diego Navarro',
    role: 'Diseñador freelance · Cliente verificado',
    rating: '5.0 / 5',
    image:
      'https://cdn.shopify.com/s/files/1/0888/7314/0592/files/Sdb676405709948d289d100876cc224d0r.webp?v=1796140002',
    quote:
      'Trabajo entre cafés y necesito un equipo liviano que rinda: esta laptop me acompaña a todos lados sin pesar.',
  },
  {
    num: '05',
    product: 'RGB Backlit Mouse',
    client: 'Valentina Cruz',
    role: 'Creadora de contenido · Cliente verificada',
    rating: '5.0 / 5',
    image:
      'https://cdn.shopify.com/s/files/1/0888/7314/0592/files/Sbb8eb7596d334daba01ca848e136e20fM.webp?v=1796140001',
    quote:
      'La iluminación RGB le dio vida a mi escritorio: se ve increíble en mis videos y es muy cómoda para trabajar.',
  },
] as const;

interface VesperProject {
  num: string;
  title: string;
  category: string;
  images: [string, string, string];
}

const VESPER_PROJECTS: VesperProject[] = [
  {
    num: '01',
    title: 'Nextlevel Studio',
    category: 'Client',
    images: [
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055344_5eff02e0-87a5-41ce-b64f-eb08da8f33db.png&w=1280&q=85',
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055431_11d841fd-8b41-46a5-82e4-b04f2407a7d8.png&w=1280&q=85',
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055451_e317bf2d-28d4-48cc-86b0-6f72f25b6327.png&w=1280&q=85',
    ],
  },
  {
    num: '02',
    title: 'Aura Brand Identity',
    category: 'Personal',
    images: [
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055654_911201c5-36d9-4bc6-bac7-331adfce159f.png&w=1280&q=85',
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055723_5ceda0b8-d9c2-4665-b2e3-83ba19ba76d1.png&w=1280&q=85',
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055753_adc5dcbd-a8e6-49c0-b43a-9b030d835cea.png&w=1280&q=85',
    ],
  },
  {
    num: '03',
    title: 'Solaris Digital',
    category: 'Client',
    images: [
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055759_963cfb0b-4bd1-4b0f-9d0a-09bd6cf95b2f.png&w=1280&q=85',
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_060108_438f781a-9846-4dcc-89ab-c4e6cb830f5b.png&w=1280&q=85',
      'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260412_055818_9d062121-ad7e-46b9-999a-1a6a692ef1ee.png&w=1280&q=85',
    ],
  },
];

const ABOUT_PARAGRAPHS = [
  'At Gidy Store, we believe pets deserve the very best. Our mission is to make everyday life better for pets and their owners by offering carefully selected products that combine quality, functionality, and comfort.',
  'We are committed to providing a reliable shopping experience, exceptional customer care, and products that make a meaningful difference in the lives of the pets we love.',
  'Because your pet deserves more than just products — they deserve the best care, every day.',
] as const;

function formatMoney(amount: string, currencyCode: string): string {
  const num = Number(amount);
  if (Number.isNaN(num)) return `${currencyCode} ${amount}`;
  try {
    return new Intl.NumberFormat('es-PE', {
      style: 'currency',
      currency: currencyCode || 'PEN',
      minimumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currencyCode} ${num.toFixed(2)}`;
  }
}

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

// Stock: un producto solo se muestra si tiene al menos una variante
// disponible para la venta en Shopify (availableForSale). Si un producto
// queda sin stock en todas sus variantes, no aparece en la tienda y su
// botón Add to Cart nunca se puede pulsar.
function isProductInStock(product: ShopifyProduct): boolean {
  if (!product.availableForSale) return false;
  if (product.variants.length === 0) return false;
  return product.variants.some((v) => v.availableForSale);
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

/* ================= REUSABLE COMPONENTS ================= */

function FadeIn({
  children,
  delay = 0,
  duration = 0.7,
  x = 0,
  y = 30,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  duration?: number;
  x?: number;
  y?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, x, y }}
      whileInView={{ opacity: 1, x: 0, y: 0 }}
      viewport={{ once: true, margin: '50px', amount: 0 }}
      transition={{ duration, delay, ease: [0.25, 0.1, 0.25, 1] }}
    >
      {children}
    </motion.div>
  );
}

function Magnet({
  children,
  padding = 150,
  strength = 3,
  activeTransition = 'transform 0.3s ease-out',
  inactiveTransition = 'transform 0.6s ease-in-out',
  className = '',
}: {
  children: React.ReactNode;
  padding?: number;
  strength?: number;
  activeTransition?: string;
  inactiveTransition?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const distX = Math.abs(e.clientX - centerX);
      const distY = Math.abs(e.clientY - centerY);

      if (distX < rect.width / 2 + padding && distY < rect.height / 2 + padding) {
        setIsActive(true);
        setPos({
          x: (e.clientX - centerX) / strength,
          y: (e.clientY - centerY) / strength,
        });
      } else {
        setIsActive(false);
        setPos({ x: 0, y: 0 });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [padding, strength]);

  return (
    <div ref={ref} className={className}>
      <div
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          transition: isActive ? activeTransition : inactiveTransition,
          willChange: 'transform',
        }}
      >
        {children}
      </div>
    </div>
  );
}

function InteractivePuppyHero({ src }: { src: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const rawEyeX = useMotionValue(0);
  const rawEyeY = useMotionValue(0);
  const rawHeadX = useMotionValue(0);
  const rawHeadY = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rawRotateX = useMotionValue(0);
  const rawTiltZ = useMotionValue(0);

  const eyeX = useSpring(rawEyeX, { stiffness: 190, damping: 22, mass: 0.4 });
  const eyeY = useSpring(rawEyeY, { stiffness: 190, damping: 22, mass: 0.4 });
  const corneaX = useTransform(eyeX, (v) => v * 0.28);
  const corneaY = useTransform(eyeY, (v) => v * 0.28);

  const headX = useSpring(rawHeadX, { stiffness: 65, damping: 18, mass: 0.9 });
  const headY = useSpring(rawHeadY, { stiffness: 65, damping: 18, mass: 0.9 });
  const rotateY = useSpring(rawRotateY, { stiffness: 70, damping: 20, mass: 0.9 });
  const rotateX = useSpring(rawRotateX, { stiffness: 70, damping: 20, mass: 0.9 });
  const tiltZ = useSpring(rawTiltZ, { stiffness: 65, damping: 18, mass: 0.9 });

  useEffect(() => {
    const updateFromPoint = (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Approximate center between the puppy's eyes inside the 779x975 portrait
      const eyesCenterX = rect.left + rect.width * 0.5;
      const eyesCenterY = rect.top + rect.height * 0.28;

      const scaleX = Math.max(window.innerWidth * 0.42, 260);
      const scaleY = Math.max(window.innerHeight * 0.42, 240);

      let nx = Math.max(-1, Math.min(1, (clientX - eyesCenterX) / scaleX));
      let ny = Math.max(-1, Math.min(1, (clientY - eyesCenterY) / scaleY));
      const mag = Math.hypot(nx, ny);
      if (mag > 1) {
        nx /= mag;
        ny /= mag;
      }

      rawEyeX.set(nx * 9.5);
      rawEyeY.set(ny * 7.5);
      rawHeadX.set(nx * 13);
      rawHeadY.set(ny * 5);
      rawRotateY.set(nx * 6);
      rawRotateX.set(-ny * 4.2);
      rawTiltZ.set(nx * 1.8);
    };

    const onPointerMove = (e: PointerEvent) => {
      updateFromPoint(e.clientX, e.clientY);
    };

    const resetGaze = () => {
      rawEyeX.set(0);
      rawEyeY.set(0);
      rawHeadX.set(0);
      rawHeadY.set(0);
      rawRotateY.set(0);
      rawRotateX.set(0);
      rawTiltZ.set(0);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', resetGaze);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', resetGaze);
    };
  }, [rawEyeX, rawEyeY, rawHeadX, rawHeadY, rawRotateX, rawRotateY, rawTiltZ]);

  return (
    <div
      ref={containerRef}
      className="pointer-events-none relative mx-auto aspect-[779/975] w-[min(100%,calc(75vh*779/975))] sm:w-[min(100%,calc(78vh*779/975))]"
      style={{ perspective: 1000 }}
    >
      {/* Continuous gentle idle breathing & subtle float */}
      <motion.div
        className="w-full h-full"
        animate={{
          y: [0, -8, 0],
          rotate: [-0.85, 0.85, -0.85],
          scale: [1, 1.012, 1],
        }}
        transition={{
          y: { duration: 4.8, repeat: Infinity, ease: 'easeInOut' },
          rotate: { duration: 6.4, repeat: Infinity, ease: 'easeInOut' },
          scale: { duration: 4.8, repeat: Infinity, ease: 'easeInOut' },
        }}
        style={{ transformOrigin: '50% 85%' }}
      >
        {/* Smooth pointer-following 3D lean */}
        <motion.div
          className="relative w-full h-full"
          style={{
            x: headX,
            y: headY,
            rotateX,
            rotateY,
            rotateZ: tiltZ,
            transformStyle: 'preserve-3d',
            willChange: 'transform',
          }}
        >
          <img
            src={src}
            alt="Black Schnauzer puppy 3D portrait"
            referrerPolicy="no-referrer"
            className="w-full h-full block select-none"
            draggable={false}
          />

          {/* Interactive SVG Eyes synced 1:1 with the 779x975 portrait */}
          <svg
            viewBox="0 0 779 975"
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
            aria-hidden="true"
          >
            <defs>
              <clipPath id="puppy-left-eye-clip">
                <ellipse cx="275" cy="272.5" rx="38.5" ry="34" />
              </clipPath>
              <clipPath id="puppy-right-eye-clip">
                <ellipse cx="505.5" cy="272.5" rx="39.5" ry="34" />
              </clipPath>

              <radialGradient id="puppy-sclera-grad" cx="50%" cy="46%" r="58%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="68%" stopColor="#DCE5F0" />
                <stop offset="100%" stopColor="#7A8AA3" />
              </radialGradient>

              <radialGradient id="puppy-iris-grad" cx="50%" cy="54%" r="52%">
                <stop offset="0%" stopColor="#120905" />
                <stop offset="52%" stopColor="#3B1E0C" />
                <stop offset="82%" stopColor="#7C4B24" />
                <stop offset="96%" stopColor="#432410" />
                <stop offset="100%" stopColor="#140B06" />
              </radialGradient>

              <linearGradient id="puppy-upper-lid-shadow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#08050C" stopOpacity="0.72" />
                <stop offset="45%" stopColor="#08050C" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#08050C" stopOpacity="0" />
              </linearGradient>

              <linearGradient id="puppy-blink-lid" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#26202E" />
                <stop offset="75%" stopColor="#17131D" />
                <stop offset="100%" stopColor="#09070D" />
              </linearGradient>
            </defs>

            {/* LEFT EYE */}
            <g clipPath="url(#puppy-left-eye-clip)">
              <ellipse cx="275" cy="272.5" rx="40" ry="35" fill="url(#puppy-sclera-grad)" />
              <motion.g style={{ x: eyeX, y: eyeY }}>
                <circle cx="277.5" cy="272.5" r="32.5" fill="url(#puppy-iris-grad)" />
                <ellipse cx="277.5" cy="291" rx="18" ry="6.5" fill="#9A5F30" opacity="0.32" />
                <circle cx="277.5" cy="272.5" r="20.5" fill="#050408" />
                <motion.g style={{ x: corneaX, y: corneaY }}>
                  <ellipse
                    cx="289"
                    cy="259"
                    rx="9.5"
                    ry="7.5"
                    transform="rotate(-22 289 259)"
                    fill="#FFFFFF"
                    opacity="0.94"
                  />
                  <circle cx="264" cy="285" r="3.4" fill="#DCE5F0" opacity="0.65" />
                </motion.g>
              </motion.g>
              <rect x="234" y="236" width="84" height="40" fill="url(#puppy-upper-lid-shadow)" />
              <motion.rect
                x="234"
                y="236"
                width="84"
                fill="url(#puppy-blink-lid)"
                initial={{ height: 0 }}
                animate={{ height: [0, 0, 76, 0] }}
                transition={{
                  duration: 4.8,
                  times: [0, 0.945, 0.972, 1],
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
              />
            </g>

            {/* RIGHT EYE */}
            <g clipPath="url(#puppy-right-eye-clip)">
              <ellipse cx="505.5" cy="272.5" rx="41" ry="35" fill="url(#puppy-sclera-grad)" />
              <motion.g style={{ x: eyeX, y: eyeY }}>
                <circle cx="503" cy="272.5" r="32.5" fill="url(#puppy-iris-grad)" />
                <ellipse cx="503" cy="291" rx="18" ry="6.5" fill="#9A5F30" opacity="0.32" />
                <circle cx="503" cy="272.5" r="20.5" fill="#050408" />
                <motion.g style={{ x: corneaX, y: corneaY }}>
                  <ellipse
                    cx="514.5"
                    cy="259"
                    rx="9.5"
                    ry="7.5"
                    transform="rotate(-22 514.5 259)"
                    fill="#FFFFFF"
                    opacity="0.94"
                  />
                  <circle cx="489.5" cy="285" r="3.4" fill="#DCE5F0" opacity="0.65" />
                </motion.g>
              </motion.g>
              <rect x="464" y="236" width="86" height="40" fill="url(#puppy-upper-lid-shadow)" />
              <motion.rect
                x="464"
                y="236"
                width="86"
                fill="url(#puppy-blink-lid)"
                initial={{ height: 0 }}
                animate={{ height: [0, 0, 76, 0] }}
                transition={{
                  duration: 4.8,
                  times: [0, 0.945, 0.972, 1],
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
              />
            </g>

            {/* ENGRAVED "COCO" METAL BONE COLLAR TAG */}
            <g aria-hidden="true">
              <text
                x="390"
                y="657.8"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#FFFFFF"
                opacity="0.72"
                style={{
                  fontFamily: "'Kanit', sans-serif",
                  fontSize: '15.5px',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                }}
              >
                COCO
              </text>
              <text
                x="390"
                y="655.9"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#0D1420"
                opacity="0.84"
                style={{
                  fontFamily: "'Kanit', sans-serif",
                  fontSize: '15.5px',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                }}
              >
                COCO
              </text>
              <text
                x="390"
                y="656.7"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#202B3C"
                opacity="0.92"
                stroke="#0F172A"
                strokeWidth="0.35"
                style={{
                  fontFamily: "'Kanit', sans-serif",
                  fontSize: '15.5px',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                }}
              >
                COCO
              </text>
            </g>
          </svg>
        </motion.div>
      </motion.div>
    </div>
  );
}

const HERO_PRODUCT_SLOTS = [
  {
    posClass: 'left-[3%] sm:left-[7%] md:left-[10%] lg:left-[14%] top-[23%] sm:top-[22%]',
    dx: 18,
    dy: -16,
    rot: -6,
    baseRot: -5,
    duration: 6.4,
    delay: 0.15,
    parallax: -16,
  },
  {
    posClass: 'left-[2%] sm:left-[4%] md:left-[6%] lg:left-[8%] top-[43%] sm:top-[42%]',
    dx: 22,
    dy: 14,
    rot: 5,
    baseRot: 4,
    duration: 7.2,
    delay: 0.3,
    parallax: -22,
  },
  {
    posClass: 'left-[5%] sm:left-[10%] md:left-[14%] lg:left-[18%] top-[61%] sm:top-[61%]',
    dx: 16,
    dy: -14,
    rot: -4,
    baseRot: -3,
    duration: 5.9,
    delay: 0.45,
    parallax: -14,
  },
  {
    posClass: 'right-[3%] sm:right-[7%] md:right-[10%] lg:right-[14%] top-[24%] sm:top-[23%]',
    dx: -18,
    dy: -15,
    rot: 6,
    baseRot: 5,
    duration: 6.8,
    delay: 0.2,
    parallax: 16,
  },
  {
    posClass: 'right-[2%] sm:right-[4%] md:right-[6%] lg:right-[8%] top-[44%] sm:top-[43%]',
    dx: -22,
    dy: 15,
    rot: -5,
    baseRot: -4,
    duration: 7.5,
    delay: 0.35,
    parallax: 22,
  },
  {
    posClass: 'right-[5%] sm:right-[10%] md:right-[14%] lg:right-[18%] top-[61%] sm:top-[60%]',
    dx: -16,
    dy: -14,
    rot: 4,
    baseRot: 3,
    duration: 6.1,
    delay: 0.5,
    parallax: 14,
  },
] as const;

function FloatingLiquidGlassProducts({
  products,
  onSelectProduct,
}: {
  products: ShopifyProduct[];
  onSelectProduct: (product: ShopifyProduct) => void;
}) {
  const rawMouseX = useMotionValue(0);
  const rawMouseY = useMotionValue(0);
  const smoothX = useSpring(rawMouseX, { stiffness: 55, damping: 18, mass: 0.9 });
  const smoothY = useSpring(rawMouseY, { stiffness: 55, damping: 18, mass: 0.9 });

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      const ny = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
      rawMouseX.set(nx);
      rawMouseY.set(ny);
    };
    const onMouseLeave = () => {
      rawMouseX.set(0);
      rawMouseY.set(0);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [rawMouseX, rawMouseY]);

  const floatingItems = useMemo(
    () =>
      products
        .filter((p) => isProductInStock(p))
        .filter((p) => {
          const url = p.images[0]?.url ?? p.variants[0]?.image?.url;
          return isSafeHttpUrl(url);
        })
        .slice(0, HERO_PRODUCT_SLOTS.length),
    [products],
  );

  if (floatingItems.length === 0) return null;

  return (
    <div
      aria-label="Productos destacados flotando"
      className="absolute inset-0 z-[6] pointer-events-none overflow-hidden"
    >
      {floatingItems.map((product, idx) => {
        const slot = HERO_PRODUCT_SLOTS[idx];
        const imgObj = product.images[0] ?? product.variants[0]?.image;
        const imgUrl = imgObj?.url ?? '';
        const price = product.priceRange.minVariantPrice;

        return (
          <FloatingGlassProductTile
            key={product.id}
            product={product}
            imgUrl={imgUrl}
            imgAlt={imgObj?.altText || product.title}
            priceLabel={formatMoney(price.amount, price.currencyCode)}
            slot={slot}
            smoothX={smoothX}
            smoothY={smoothY}
            onClick={() => onSelectProduct(product)}
          />
        );
      })}
    </div>
  );
}

function FloatingGlassProductTile({
  product,
  imgUrl,
  imgAlt,
  priceLabel,
  slot,
  smoothX,
  smoothY,
  onClick,
}: {
  product: ShopifyProduct;
  imgUrl: string;
  imgAlt: string;
  priceLabel: string;
  slot: (typeof HERO_PRODUCT_SLOTS)[number];
  smoothX: MotionValue<number>;
  smoothY: MotionValue<number>;
  onClick: () => void;
}) {
  const parallaxX = useTransform(smoothX, (v) => v * slot.parallax);
  const parallaxY = useTransform(smoothY, (v) => v * (Math.abs(slot.parallax) * 0.65));
  const useTransparentCutout = /mouse/i.test(product.title);
  const cutoutSrc = useTransparentCutout
    ? `/api/shopify/cutout?url=${encodeURIComponent(imgUrl)}`
    : imgUrl;
  const [resolvedSrc, setResolvedSrc] = useState(cutoutSrc);

  useEffect(() => {
    setResolvedSrc(cutoutSrc);
  }, [cutoutSrc]);

  return (
    <motion.div
      className={`absolute ${slot.posClass} pointer-events-auto`}
      initial={{ opacity: 0, scale: 0.75 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.7, delay: slot.delay, ease: [0.22, 1, 0.36, 1] }}
      style={{ x: parallaxX, y: parallaxY }}
    >
      <motion.button
        type="button"
        onClick={onClick}
        aria-label={`Ver ${product.title} (${priceLabel})`}
        whileHover={{ scale: 1.09, y: -6 }}
        whileTap={{ scale: 0.96 }}
        animate={{
          x: [0, slot.dx, -slot.dx * 0.35, 0],
          y: [0, slot.dy, -slot.dy * 0.55, 0],
          rotate: [slot.baseRot, slot.baseRot + slot.rot, slot.baseRot - slot.rot * 0.5, slot.baseRot],
        }}
        transition={{
          x: { duration: slot.duration, repeat: Infinity, ease: 'easeInOut' },
          y: { duration: slot.duration * 0.88, repeat: Infinity, ease: 'easeInOut' },
          rotate: { duration: slot.duration * 1.1, repeat: Infinity, ease: 'easeInOut' },
        }}
        className="group relative aspect-square w-[68px] sm:w-[96px] md:w-[116px] lg:w-[134px] rounded-[20px] sm:rounded-[26px] p-2 sm:p-2.5 bg-white/40 backdrop-blur-2xl backdrop-saturate-150 border border-white/90 ring-1 ring-inset ring-white/55 shadow-[0_18px_40px_-10px_rgba(32,43,60,0.18),0_4px_12px_rgba(37,99,235,0.12),inset_0_1px_1px_rgba(255,255,255,0.95)] cursor-pointer transition-shadow duration-300 hover:shadow-[0_24px_48px_-10px_rgba(37,99,235,0.28),inset_0_2px_3px_rgba(255,255,255,0.98)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
      >
        {/* Liquid Glass diagonal sheen & specular rim */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-br from-white/85 via-white/15 to-[#2563EB]/15"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 top-1 h-[2px] rounded-full bg-white/95 blur-[0.4px]"
        />

        {/* Inner square product showcase without white box */}
        <div
          className={`relative z-10 w-full h-full rounded-[14px] sm:rounded-[18px] overflow-hidden flex items-center justify-center ${
            useTransparentCutout ? 'p-1.5 sm:p-2' : ''
          }`}
        >
          <img
            src={resolvedSrc}
            alt={imgAlt}
            loading="eager"
            referrerPolicy="no-referrer"
            onError={() => {
              if (resolvedSrc !== imgUrl) {
                setResolvedSrc(imgUrl);
              }
            }}
            className={`w-full h-full select-none transition-transform duration-300 group-hover:scale-105 ${
              useTransparentCutout
                ? 'object-contain drop-shadow-[0_8px_16px_rgba(32,43,60,0.22)]'
                : 'object-cover'
            }`}
            draggable={false}
          />
        </div>

        {/* Floating glass price pill on hover */}
        <span className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-full bg-[#202B3C]/95 backdrop-blur-md px-2.5 py-0.5 text-[10px] sm:text-[11px] font-medium tracking-wide text-[#FFFFFF] opacity-0 translate-y-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-y-0 shadow-lg">
          {priceLabel}
        </span>
      </motion.button>
    </motion.div>
  );
}

function ContactButton({
  label = 'Contact Me',
  onClick,
  className = '',
  disabled = false,
}: {
  label?: string;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`contact-pill-btn rounded-full px-8 py-3 sm:px-10 sm:py-3.5 md:px-12 md:py-4 text-xs sm:text-sm md:text-base font-medium uppercase tracking-widest text-white cursor-pointer transition-transform duration-200 active:scale-95 ${className}`}
    >
      {label}
    </button>
  );
}

function LiveProjectButton({
  label = 'Live Project',
  onClick,
  className = '',
}: {
  label?: string;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border-2 border-[#2563EB] text-[#2563EB] font-medium uppercase tracking-widest px-8 py-3 sm:px-10 sm:py-3.5 text-sm sm:text-base hover:bg-[#2563EB] hover:text-[#FFFFFF] transition-colors duration-200 cursor-pointer inline-flex items-center gap-2 ${className}`}
    >
      <span>{label}</span>
    </button>
  );
}

function AnimatedChar({
  char,
  progress,
  start,
  end,
}: {
  char: string;
  progress: MotionValue<number>;
  start: number;
  end: number;
}) {
  const opacity = useTransform(progress, [start, end], [0.2, 1]);
  return (
    <span className="relative inline-block">
      <span className="opacity-0 pointer-events-none select-none" aria-hidden="true">
        {char === ' ' ? '\u00A0' : char}
      </span>
      <motion.span className="absolute inset-0" style={{ opacity }}>
        {char === ' ' ? '\u00A0' : char}
      </motion.span>
    </span>
  );
}

function AnimatedText({ paragraphs }: { paragraphs: readonly string[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 0.82', 'end 0.28'],
  });

  const tokens = useMemo(() => {
    let running = 0;
    const parsedParagraphs = paragraphs.map((paragraph) => {
      const words = paragraph.split(' ');
      const grouped: { word: string; items: { char: string; idx: number }[] }[] = [];

      for (let wIdx = 0; wIdx < words.length; wIdx++) {
        const w = words[wIdx];
        const items: { char: string; idx: number }[] = [];
        for (const ch of Array.from(w)) {
          items.push({ char: ch, idx: running++ });
        }
        grouped.push({ word: w, items });
        if (wIdx < words.length - 1) {
          running++;
        }
      }
      running++;
      return grouped;
    });

    return { parsedParagraphs, total: Math.max(1, running) };
  }, [paragraphs]);

  return (
    <div
      ref={containerRef}
      className="flex flex-col items-center gap-5 max-w-[640px]"
    >
      {tokens.parsedParagraphs.map((grouped, pIdx) => (
        <p
          key={pIdx}
          className="text-[#202B3C] font-medium text-center leading-relaxed"
          style={{ fontSize: 'clamp(0.98rem, 1.75vw, 1.25rem)' }}
        >
          {grouped.map((group, gIdx) => (
            <React.Fragment key={gIdx}>
              <span className="inline-block whitespace-nowrap">
                {group.items.map(({ char, idx }) => {
                  const start = Math.max(0, Math.min(0.95, idx / tokens.total - 0.1));
                  const end = Math.max(start + 0.02, Math.min(1, idx / tokens.total + 0.05));
                  return (
                    <AnimatedChar
                      key={idx}
                      char={char}
                      progress={scrollYProgress}
                      start={start}
                      end={end}
                    />
                  );
                })}
              </span>
              {gIdx < grouped.length - 1 && ' '}
            </React.Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}

function AboutCornerProp({
  src,
  alt,
  floatDuration = 5.4,
  floatDelay = 0,
  rotateRange = [-2, 2],
}: {
  src: string;
  alt: string;
  floatDuration?: number;
  floatDelay?: number;
  rotateRange?: [number, number];
}) {
  const [failed, setFailed] = useState(false);

  return (
    <motion.div
      animate={{
        y: [0, -10, 0],
        rotate: [rotateRange[0], rotateRange[1], rotateRange[0]],
      }}
      transition={{
        duration: floatDuration,
        delay: floatDelay,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
      className="relative w-full pointer-events-none select-none"
    >
      {failed ? (
        <div className="aspect-square w-full rounded-3xl bg-[#2563EB]/10 border border-[#2563EB]/25 flex items-center justify-center text-[#2563EB]">
          <Sparkles className="w-8 h-8" />
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-auto block object-contain"
          style={{
            filter:
              'drop-shadow(0 22px 24px rgba(37, 99, 235, 0.38)) drop-shadow(0 6px 12px rgba(37, 99, 235, 0.24))',
          }}
        />
      )}
    </motion.div>
  );
}

function StickyProjectCard({
  project,
  index,
  totalCards,
  onOpenProject,
}: {
  project: VesperProject;
  index: number;
  totalCards: number;
  onOpenProject: (project: VesperProject) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end start'],
  });

  const targetScale = 1 - (totalCards - 1 - index) * 0.03;
  const scale = useTransform(scrollYProgress, [0, 1], [1, targetScale]);

  return (
    <div ref={containerRef} className="h-[85vh] flex items-start justify-center">
      <motion.article
        style={{
          scale,
          top: `calc(6rem + ${index * 28}px)`,
        }}
        className="sticky top-24 md:top-32 w-full max-w-6xl rounded-[36px] sm:rounded-[44px] md:rounded-[52px] border border-[#202B3C]/15 bg-[#FFFFFF] p-4 sm:p-6 md:p-8 shadow-[0_24px_60px_-24px_rgba(32,43,60,0.16)]"
      >
        {/* Top Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 sm:pb-6">
          <div className="flex items-center gap-4 sm:gap-6">
            <span
              className="font-black text-[#2563EB] leading-none"
              style={{ fontSize: 'clamp(2.5rem, 6vw, 4.75rem)' }}
            >
              {project.num}
            </span>
            <div>
              <span className="block text-xs sm:text-sm uppercase tracking-widest text-[#202B3C]/70 font-medium">
                {project.category}
              </span>
              <h3
                className="font-bold uppercase tracking-tight text-[#202B3C] leading-none mt-1"
                style={{ fontSize: 'clamp(1.25rem, 2.8vw, 2.25rem)' }}
              >
                {project.title}
              </h3>
            </div>
          </div>

          <LiveProjectButton onClick={() => onOpenProject(project)} />
        </div>

        {/* Bottom Row: 40% left (2 stacked) + 60% right (1 tall) */}
        <div className="grid grid-cols-1 md:grid-cols-10 gap-4">
          <div className="md:col-span-4 flex flex-col gap-4">
            <div
              className="w-full overflow-hidden rounded-[40px] sm:rounded-[50px] md:rounded-[60px] bg-[#DCE5F0]/50"
              style={{ height: 'clamp(130px, 16vw, 230px)' }}
            >
              <img
                src={project.images[0]}
                alt={`${project.title} preview 1`}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div
              className="w-full overflow-hidden rounded-[40px] sm:rounded-[50px] md:rounded-[60px] bg-[#DCE5F0]/50"
              style={{ height: 'clamp(160px, 22vw, 340px)' }}
            >
              <img
                src={project.images[1]}
                alt={`${project.title} preview 2`}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="md:col-span-6">
            <div
              className="w-full overflow-hidden rounded-[40px] sm:rounded-[50px] md:rounded-[60px] bg-[#DCE5F0]/50 h-[220px] md:h-full"
              style={{ minHeight: 'clamp(220px, 38vw, 586px)' }}
            >
              <img
                src={project.images[2]}
                alt={`${project.title} showcase`}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </motion.article>
    </div>
  );
}

/* ================= MAIN APP ================= */

export default function App() {
  // Marquee scroll offset
  const marqueeRef = useRef<HTMLElement | null>(null);
  const [marqueeOffset, setMarqueeOffset] = useState(0);

  // Modals & Drawers
  const [contactOpen, setContactOpen] = useState(false);
  const [activeProject, setActiveProject] = useState<VesperProject | null>(null);
  const [contactSent, setContactSent] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', email: '', message: '' });

  // Real Shopify Storefront data
  const [shopifyLoading, setShopifyLoading] = useState(true);
  const [shopifyError, setShopifyError] = useState<string | null>(null);
  const [shopifyShop, setShopifyShop] = useState<ShopifyShopInfo | null>(null);
  const [shopifyProducts, setShopifyProducts] = useState<ShopifyProduct[]>([]);
  const [shopifyCollections, setShopifyCollections] = useState<ShopifyCollection[]>([]);
  const [selectedCollection, setSelectedCollection] = useState<string>('all');
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Real Shopify Storefront Cart state
  const [cart, setCart] = useState<ShopifyCart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartMutating, setCartMutating] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const cartCount = cart?.totalQuantity ?? 0;

  const storeName = shopifyShop?.name?.trim() || 'Panda Pop';

  const row1Gifs = useMemo(() => {
    const first11 = MARQUEE_GIFS.slice(0, 11);
    return [...first11, ...first11, ...first11];
  }, []);

  const row2Gifs = useMemo(() => {
    const last10 = MARQUEE_GIFS.slice(11);
    return [...last10, ...last10, ...last10];
  }, []);

  // Scroll-driven Marquee offset with passive listener
  useEffect(() => {
    let rafId = 0;
    const updateMarquee = () => {
      rafId = 0;
      const el = marqueeRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const sectionTop = rect.top + window.scrollY;
      const offset = (window.scrollY - sectionTop + window.innerHeight) * 0.3;
      setMarqueeOffset(offset);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateMarquee);
      }
    };

    updateMarquee();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Escape closes modals/drawers
  useEffect(() => {
    if (!cartOpen && !contactOpen && !activeProject) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCartOpen(false);
        setContactOpen(false);
        setActiveProject(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [activeProject, cartOpen, contactOpen]);

  const scrollToId = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /* ================= SHOPIFY CART & CATALOG LOGIC ================= */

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

  const fetchShopifyCatalog = useCallback(async () => {
    setShopifyLoading(true);
    setShopifyError(null);
    try {
      // Directo a Shopify desde el navegador: en GitHub Pages no existe
      // /api/shopify/catalog (lo sirve server.ts con Express).
      const data = await fetchShopifyCatalogDirect();
      const shop = data.shop ?? null;
      const products = Array.isArray(data.products) ? data.products : [];
      const collections = Array.isArray(data.collections) ? data.collections : [];

      // Solo quedan los productos con stock: los sin stock no se
      // muestran en la tienda (ni en el hero ni en Shop Collection).
      const inStockProducts = products.filter(isProductInStock);
      setShopifyShop(shop);
      setShopifyProducts(inStockProducts);
      setShopifyCollections(collections);
      setSelectedVariants((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const p of inStockProducts) {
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
    fetchShopifyCartDirect(savedId)
      .then((restoredCart) => {
        if (!cancelled) {
          persistCart(restoredCart);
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

  const addLinesToCart = useCallback(
    async (lines: ShopifyCartLineInput[], key: string): Promise<boolean> => {
      if (lines.length === 0) return false;
      setCartMutating(true);
      setAddingKey(key);
      setCartError(null);
      try {
        // Directo a Shopify: si no hay carrito, addShopifyCartLinesDirect crea uno.
        const updatedCart = await addShopifyCartLinesDirect(cart?.id, lines);
        persistCart(updatedCart);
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
    [cart?.id, persistCart],
  );

  const removeCartLine = useCallback(
    async (lineId: string) => {
      if (!cart?.id) return;
      setCartMutating(true);
      setCartError(null);
      try {
        const updatedCart = await removeShopifyCartLinesDirect(cart.id, [lineId]);
        persistCart(updatedCart);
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
        const updatedCart = await updateShopifyCartLinesDirect(cart.id, [
          { id: lineId, quantity: clamped },
        ]);
        persistCart(updatedCart);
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

  const handleAddProductToCart = async (
    product: ShopifyProduct,
    variant: ShopifyVariant | null,
  ) => {
    if (cartMutating) return;
    if (!variant || !variant.availableForSale) {
      setCartError(`"${product.title}" no tiene stock disponible en esta variante.`);
      setCartOpen(true);
      return;
    }
    const ok = await addLinesToCart([{ merchandiseId: variant.id, quantity: 1 }], product.id);
    if (ok) {
      setCartOpen(true);
    }
  };

  const visibleProducts = useMemo(() => {
    // Defensa extra: aunque el stock cambie después de cargar, un
    // producto sin stock nunca se muestra en la lista.
    const inStock = shopifyProducts.filter(isProductInStock);
    if (selectedCollection === 'all') return inStock;
    return inStock.filter((p) => p.collectionHandles.includes(selectedCollection));
  }, [selectedCollection, shopifyProducts]);

  return (
    <div className="vesper-main">
      {/* 1. HERO SECTION */}
      <section className="h-screen flex flex-col justify-between relative overflow-hidden">
        {/* Navbar */}
        <FadeIn delay={0} y={-20} className="relative z-20">
          <nav
            aria-label="Primary navigation"
            className="px-6 md:px-10 pt-6 md:pt-8 pb-3 flex justify-between items-center text-[#202B3C] font-medium uppercase tracking-[0.14em] text-xs sm:text-sm md:text-base lg:text-lg border-b border-[#202B3C]/8"
          >
            <a
              href="#about"
              onClick={(e) => {
                e.preventDefault();
                scrollToId('about');
              }}
              className="hover:text-[#2563EB] transition-colors duration-200"
            >
              About
            </a>
            <a
              href="#reviews"
              onClick={(e) => {
                e.preventDefault();
                scrollToId('reviews');
              }}
              className="hover:text-[#2563EB] transition-colors duration-200"
            >
              Reviews
            </a>
            <a
              href="#projects"
              onClick={(e) => {
                e.preventDefault();
                scrollToId('projects');
              }}
              className="hover:text-[#2563EB] transition-colors duration-200"
            >
              Projects
            </a>
            <a
              href="#contact"
              onClick={(e) => {
                e.preventDefault();
                setContactOpen(true);
              }}
              className="hover:text-[#2563EB] transition-colors duration-200"
            >
              Contact
            </a>
          </nav>
        </FadeIn>

        {/* Massive Hero Heading */}
        <div className="overflow-hidden px-4 sm:px-6 md:px-10 mt-6 sm:mt-4 md:-mt-2 relative z-0">
          <FadeIn delay={0.15} y={40}>
            <h1 className="font-black uppercase tracking-[-0.03em] leading-[0.86] whitespace-nowrap w-full text-center text-[13.5vw] sm:text-[14vw] md:text-[14.5vw] lg:text-[15.2vw] text-[#2563EB] select-none">
              Gidy Store
            </h1>
          </FadeIn>
        </div>

        {/* Floating Shopify Products in Square Liquid Glass Cards (behind puppy) */}
        <FloatingLiquidGlassProducts
          products={shopifyProducts}
          onSelectProduct={(product) => {
            setSelectedCollection('all');
            window.setTimeout(() => {
              const safeDomId = `shop-product-${product.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
              const target =
                document.getElementById(safeDomId) ?? document.getElementById('shop');
              target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 60);
          }}
        />

        {/* Hero Portrait */}
        <div className="absolute left-1/2 -translate-x-1/2 z-10 w-[325px] max-w-[92vw] sm:w-[420px] md:w-[500px] lg:w-[600px] top-1/2 -translate-y-1/2 sm:top-auto sm:translate-y-0 sm:-bottom-3 pointer-events-none">
          <FadeIn delay={0.6} y={30}>
            <InteractivePuppyHero src={HERO_PORTRAIT_URL} />
          </FadeIn>
        </div>

        {/* Bottom bar */}
        <div className="px-6 md:px-10 pb-7 sm:pb-8 md:pb-10 flex justify-between items-end relative z-20 mt-auto">
          <FadeIn delay={0.35} y={20}>
            <p
              className="text-[#202B3C] font-light uppercase tracking-[0.08em] leading-snug max-w-[175px] sm:max-w-[240px] md:max-w-[280px]"
              style={{ fontSize: 'clamp(0.75rem, 1.3vw, 1.25rem)' }}
            >
              curated tech, gaming &amp; lifestyle essentials
            </p>
          </FadeIn>

          <FadeIn delay={0.5} y={20}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={`Abrir carrito, ${cartCount} artículos`}
                className="relative inline-flex items-center justify-center rounded-full border-2 border-[#2563EB] bg-[#FFFFFF]/85 backdrop-blur-sm text-[#2563EB] h-10 w-10 sm:h-11 sm:w-11 hover:bg-[#2563EB] hover:text-[#FFFFFF] transition-colors duration-200 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5" />
                {cartCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-[#2563EB] text-[#FFFFFF] text-[10px] font-bold flex items-center justify-center ring-2 ring-[#FFFFFF]">
                    {cartCount}
                  </span>
                )}
              </button>
              <ContactButton onClick={() => setContactOpen(true)} />
            </div>
          </FadeIn>
        </div>
      </section>

      {/* 2. MARQUEE SECTION */}
      <section
        ref={marqueeRef}
        aria-label="Motion showcase marquee"
        className="bg-[#DCE5F0] pt-24 sm:pt-32 md:pt-40 pb-10 overflow-hidden"
      >
        <div className="flex flex-col gap-3">
          {/* Row 1: moves RIGHT */}
          <div
            className="flex gap-3 w-max"
            style={{
              transform: `translateX(${marqueeOffset - 200}px)`,
              willChange: 'transform',
            }}
          >
            {row1Gifs.map((src, idx) => (
              <div
                key={`r1-${idx}`}
                className="w-[420px] h-[270px] shrink-0 rounded-2xl overflow-hidden bg-[#202B3C]/10"
              >
                <img
                  src={src}
                  alt={`3D motion preview ${idx + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>

          {/* Row 2: moves LEFT */}
          <div
            className="flex gap-3 w-max"
            style={{
              transform: `translateX(${-(marqueeOffset - 200)}px)`,
              willChange: 'transform',
            }}
          >
            {row2Gifs.map((src, idx) => (
              <div
                key={`r2-${idx}`}
                className="w-[420px] h-[270px] shrink-0 rounded-2xl overflow-hidden bg-[#202B3C]/10"
              >
                <img
                  src={src}
                  alt={`3D studio preview ${idx + 12}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. ABOUT SECTION */}
      <section
        id="about"
        className="min-h-screen px-5 sm:px-8 md:px-10 py-20 relative flex flex-col items-center justify-center overflow-hidden"
      >
        {/* Top-left: Blue 3D Dog Bone */}
        <FadeIn
          delay={0.1}
          x={-80}
          y={0}
          duration={0.9}
          className="absolute top-[4%] left-[2%] sm:left-[3%] md:left-[5%] w-[108px] sm:w-[146px] md:w-[190px] pointer-events-none"
        >
          <AboutCornerProp
            src={ABOUT_CORNER_PROPS.bone}
            alt="Blue 3D dog bone"
            floatDuration={5.2}
            floatDelay={0.1}
            rotateRange={[-3, 2]}
          />
        </FadeIn>

        {/* Bottom-left: Blue 3D Paw Print */}
        <FadeIn
          delay={0.25}
          x={-80}
          y={0}
          duration={0.9}
          className="absolute bottom-[7%] left-[3%] sm:left-[6%] md:left-[9%] w-[104px] sm:w-[140px] md:w-[178px] pointer-events-none"
        >
          <AboutCornerProp
            src={ABOUT_CORNER_PROPS.paw}
            alt="Blue 3D paw print"
            floatDuration={5.8}
            floatDelay={0.5}
            rotateRange={[-2.5, 2.5]}
          />
        </FadeIn>

        {/* Top-right: Blue 3D Dog Collar */}
        <FadeIn
          delay={0.15}
          x={80}
          y={0}
          duration={0.9}
          className="absolute top-[4%] right-[2%] sm:right-[3%] md:right-[5%] w-[118px] sm:w-[158px] md:w-[205px] pointer-events-none"
        >
          <AboutCornerProp
            src={ABOUT_CORNER_PROPS.collar}
            alt="Blue 3D dog collar"
            floatDuration={5.5}
            floatDelay={0.3}
            rotateRange={[2, -2.5]}
          />
        </FadeIn>

        {/* Bottom-right: Blue 3D Doghouse */}
        <FadeIn
          delay={0.3}
          x={80}
          y={0}
          duration={0.9}
          className="absolute bottom-[7%] right-[3%] sm:right-[6%] md:right-[9%] w-[124px] sm:w-[164px] md:w-[210px] pointer-events-none"
        >
          <AboutCornerProp
            src={ABOUT_CORNER_PROPS.doghouse}
            alt="Blue 3D doghouse"
            floatDuration={6.1}
            floatDelay={0.7}
            rotateRange={[1.5, -2]}
          />
        </FadeIn>

        {/* Centered content */}
        <div className="relative z-10 flex flex-col items-center">
          <div className="flex flex-col items-center gap-10 sm:gap-14 md:gap-16">
            <FadeIn delay={0} y={40}>
              <h2
                className="hero-heading font-black uppercase leading-none tracking-tight text-center"
                style={{ fontSize: 'clamp(3rem, 12vw, 160px)' }}
              >
                About Us
              </h2>
            </FadeIn>

            <AnimatedText paragraphs={ABOUT_PARAGRAPHS} />
          </div>
        </div>
      </section>

      {/* 5. PROJECTS SECTION (+ SHOPIFY LIVE STORE) */}
      <section
        id="projects"
        className="bg-[#DCE5F0] rounded-t-[40px] sm:rounded-t-[50px] md:rounded-t-[60px] -mt-10 sm:-mt-12 md:-mt-14 relative z-10 px-5 sm:px-8 md:px-10 pt-20 sm:pt-24 md:pt-32 pb-24"
      >
        <FadeIn delay={0} y={40}>
          <h2
            className="hero-heading font-black uppercase text-center leading-none tracking-tight mb-12 sm:mb-16 md:mb-20"
            style={{ fontSize: 'clamp(3rem, 12vw, 160px)' }}
          >
            Project
          </h2>
        </FadeIn>

        <div className="flex flex-col gap-6 sm:gap-10">
          {VESPER_PROJECTS.map((proj, idx) => (
            <StickyProjectCard
              key={proj.num}
              project={proj}
              index={idx}
              totalCards={VESPER_PROJECTS.length}
              onOpenProject={setActiveProject}
            />
          ))}
        </div>

        {/* LIVE SHOPIFY CATALOG RESTYLED IN BLUE PALETTE */}
        <div id="shop" className="max-w-6xl mx-auto pt-20 sm:pt-28">
          <FadeIn delay={0} y={30}>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b-2 border-[#202B3C]/15 pb-8">
              <div>
                <span className="text-xs sm:text-sm font-medium uppercase tracking-widest text-[#2563EB]">
                  {storeName} — Shopify Storefront
                </span>
                <h2
                  className="hero-heading font-black uppercase leading-[0.9] tracking-tight mt-2"
                  style={{ fontSize: 'clamp(2.4rem, 7vw, 6rem)' }}
                >
                  Shop Collection
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="rounded-full border-2 border-[#2563EB] bg-[#FFFFFF]/80 text-[#2563EB] font-medium uppercase tracking-widest px-6 py-3 text-xs sm:text-sm hover:bg-[#2563EB] hover:text-[#FFFFFF] transition-colors duration-200 cursor-pointer inline-flex items-center gap-2"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>Cart ({cartCount})</span>
                </button>
              </div>
            </div>
          </FadeIn>

          {!shopifyLoading && !shopifyError && shopifyCollections.length > 0 && (
            <div
              className="flex flex-wrap gap-2 mt-8"
              role="tablist"
              aria-label="Colecciones de Shopify"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCollection === 'all'}
                onClick={() => setSelectedCollection('all')}
                className={`rounded-full px-5 py-2 text-xs sm:text-sm font-medium uppercase tracking-wider border-2 transition-colors cursor-pointer ${
                  selectedCollection === 'all'
                    ? 'bg-[#2563EB] border-[#2563EB] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF]/70 border-[#202B3C]/30 text-[#202B3C] hover:border-[#2563EB] hover:text-[#2563EB]'
                }`}
              >
                All ({shopifyProducts.filter(isProductInStock).length})
              </button>
              {shopifyCollections.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedCollection === col.handle}
                  onClick={() => setSelectedCollection(col.handle)}
                  className={`rounded-full px-5 py-2 text-xs sm:text-sm font-medium uppercase tracking-wider border-2 transition-colors cursor-pointer ${
                    selectedCollection === col.handle
                      ? 'bg-[#2563EB] border-[#2563EB] text-[#FFFFFF]'
                      : 'bg-[#FFFFFF]/70 border-[#202B3C]/30 text-[#202B3C] hover:border-[#2563EB] hover:text-[#2563EB]'
                  }`}
                >
                  {col.title}
                </button>
              ))}
            </div>
          )}

          {shopifyLoading ? (
            <div
              role="status"
              className="mt-10 rounded-[32px] border-2 border-[#202B3C]/20 bg-[#FFFFFF]/60 p-8 text-center text-[#202B3C] font-medium uppercase tracking-wider text-sm"
            >
              Loading real Shopify catalog...
            </div>
          ) : shopifyError ? (
            <div
              role="alert"
              className="mt-10 rounded-[32px] border-2 border-[#2563EB] bg-[#FFFFFF] p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-4"
            >
              <p className="text-sm sm:text-base text-[#202B3C] font-medium">
                {shopifyError}
              </p>
              <LiveProjectButton
                label="Retry"
                onClick={() => void fetchShopifyCatalog()}
              />
            </div>
          ) : visibleProducts.length === 0 ? (
            <div className="mt-10 rounded-[32px] border-2 border-[#202B3C]/20 bg-[#FFFFFF]/60 p-8 text-center text-[#202B3C] font-medium">
              No published Shopify products found for this collection.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-10">
              {visibleProducts.map((product, idx) => {
                const activeVariant =
                  product.variants.find(
                    (v) => v.id === selectedVariants[product.id] && v.availableForSale,
                  ) ??
                  product.variants.find((v) => v.availableForSale) ??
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
                  <FadeIn key={product.id} delay={(idx % 3) * 0.08} y={24}>
                    <article
                      id={`shop-product-${product.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                      className="h-full rounded-[32px] border border-[#202B3C]/15 bg-[#FFFFFF] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_16px_40px_-20px_rgba(32,43,60,0.16)] hover:border-[#2563EB]/45 hover:shadow-[0_22px_48px_-18px_rgba(37,99,235,0.2)] transition-all duration-300"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className="font-black text-2xl text-[#2563EB] leading-none">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span
                            className={`text-xs uppercase tracking-widest font-medium px-3 py-1 rounded-full border ${
                              isAvailable
                                ? 'border-[#2563EB]/30 text-[#2563EB] bg-[#2563EB]/5'
                                : 'border-[#202B3C]/20 text-[#202B3C]/50 line-through'
                            }`}
                          >
                            {isAvailable ? 'Available' : 'Sold out'}
                          </span>
                        </div>

                        <div className="w-full aspect-[4/3] rounded-[24px] overflow-hidden bg-[#DCE5F0]/35 border border-[#202B3C]/10 flex items-center justify-center p-4">
                          {safeImgUrl && !imgBroken ? (
                            <img
                              src={safeImgUrl}
                              alt={displayImage?.altText || product.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({
                                  ...prev,
                                  [product.id]: true,
                                }))
                              }
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <span className="text-xs uppercase tracking-wider text-[#202B3C]/60 text-center">
                              {product.title}
                            </span>
                          )}
                        </div>

                        <h3 className="mt-4 text-lg sm:text-xl font-bold uppercase tracking-tight text-[#202B3C] line-clamp-2">
                          {product.title}
                        </h3>

                        {product.description && (
                          <p className="mt-1.5 text-sm font-light text-[#202B3C]/75 line-clamp-2 leading-relaxed">
                            {product.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-4">
                        {showVariants && (
                          <div
                            className="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label={`Variants of ${product.title}`}
                          >
                            {product.variants.slice(0, 8).map((variant) => {
                              const selected = activeVariant?.id === variant.id;
                              const variantAvailable = variant.availableForSale;
                              return (
                                <button
                                  key={variant.id}
                                  type="button"
                                  disabled={!variantAvailable}
                                  aria-disabled={!variantAvailable}
                                  title={
                                    variantAvailable
                                      ? variant.title
                                      : `${variant.title} — Out of stock`
                                  }
                                  onClick={() => {
                                    if (!variantAvailable) return;
                                    setSelectedVariants((prev) => ({
                                      ...prev,
                                      [product.id]: variant.id,
                                    }));
                                    setFailedImages((prev) => ({
                                      ...prev,
                                      [product.id]: false,
                                    }));
                                  }}
                                  className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                                    !variantAvailable
                                      ? 'bg-[#DCE5F0]/40 border-[#202B3C]/20 text-[#202B3C]/40 line-through cursor-not-allowed'
                                      : selected
                                        ? 'bg-[#2563EB] border-[#2563EB] text-[#FFFFFF] cursor-pointer'
                                        : 'bg-[#DCE5F0]/40 border-[#202B3C]/30 text-[#202B3C] hover:border-[#2563EB] hover:text-[#2563EB] cursor-pointer'
                                  }`}
                                >
                                  {variant.title}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#202B3C]/15">
                          <span className="text-lg sm:text-xl font-black text-[#2563EB]">
                            {formatMoney(price.amount, price.currencyCode)}
                          </span>

                          <ContactButton
                            label={
                              addingKey === product.id
                                ? 'Adding...'
                                : isAvailable
                                  ? 'Add to Cart'
                                  : 'Sold Out'
                            }
                            disabled={!isAvailable || !activeVariant || cartMutating}
                            onClick={() => void handleAddProductToCart(product, activeVariant)}
                            className="!px-6 !py-2.5 !text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </div>
                      </div>
                    </article>
                  </FadeIn>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 6. REVIEWS SECTION */}
      <section
        id="reviews"
        className="bg-[#202B3C] rounded-t-[40px] sm:rounded-t-[50px] md:rounded-t-[60px] px-5 sm:px-8 md:px-10 py-20 sm:py-24 md:py-32"
      >
        <FadeIn delay={0} y={40}>
          <h2
            className="text-[#FFFFFF] font-black uppercase text-center leading-none tracking-tight mb-16 sm:mb-20 md:mb-28"
            style={{ fontSize: 'clamp(3rem, 12vw, 160px)' }}
          >
            Reviews
          </h2>
        </FadeIn>

        <div className="max-w-5xl mx-auto">
          {CLIENT_REVIEWS.map((rev, idx) => (
            <FadeIn key={rev.num} delay={idx * 0.1} y={30}>
              <div className="py-8 sm:py-10 md:py-12 border-t border-[#DCE5F0]/20 last:border-b flex flex-col md:flex-row md:items-center gap-6 md:gap-12">
                <span
                  className="font-black text-[#FFFFFF] leading-none shrink-0"
                  style={{ fontSize: 'clamp(3rem, 10vw, 140px)' }}
                >
                  {rev.num}
                </span>

                <div className="flex flex-col gap-2 flex-1">
                  <span className="text-[#7FB3FF] text-xs sm:text-sm font-medium uppercase tracking-widest">
                    {rev.product} · ★★★★★ {rev.rating}
                  </span>
                  <p
                    className="text-[#FFFFFF] font-light leading-relaxed"
                    style={{ fontSize: 'clamp(1rem, 2vw, 1.5rem)' }}
                  >
                    &ldquo;{rev.quote}&rdquo;
                  </p>
                  <span className="text-[#DCE5F0]/75 font-medium uppercase tracking-wide text-xs sm:text-sm">
                    {rev.client} — {rev.role}
                  </span>
                </div>

                <div className="w-full md:w-48 lg:w-56 shrink-0 aspect-[4/3] rounded-[24px] overflow-hidden bg-[#FFFFFF] border border-[#DCE5F0]/20 flex items-center justify-center p-3">
                  <img
                    src={rev.image}
                    alt={rev.product}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            </FadeIn>
          ))}
        </div>
      </section>

      {/* FLOATING CART TRIGGER */}
      <button
        type="button"
        onClick={() => setCartOpen(true)}
        aria-label={`Open shopping cart, ${cartCount} items`}
        className="fixed bottom-5 right-5 z-40 rounded-full border-2 border-[#FFFFFF] bg-[#2563EB] text-[#FFFFFF] px-4 py-2.5 shadow-[0_10px_28px_rgba(37,99,235,0.35)] hover:bg-[#202B3C] transition-colors duration-200 cursor-pointer inline-flex items-center gap-2 font-medium uppercase tracking-wider text-xs"
      >
        <ShoppingBag className="w-4 h-4" />
        <span>Cart ({cartCount})</span>
      </button>

      {/* PROJECT LIGHTBOX MODAL */}
      <AnimatePresence>
        {activeProject && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#202B3C]/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
            onClick={() => setActiveProject(null)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.96, y: 12, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-[40px] border-2 border-[#202B3C] bg-[#DCE5F0] p-6 sm:p-8 text-[#202B3C]"
            >
              <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#202B3C]/15">
                <div>
                  <span className="text-xs uppercase tracking-widest text-[#2563EB] font-medium">
                    {activeProject.num} / {activeProject.category}
                  </span>
                  <h3 className="hero-heading text-3xl sm:text-4xl font-black uppercase mt-1">
                    {activeProject.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveProject(null)}
                  aria-label="Close project preview"
                  className="rounded-full border-2 border-[#202B3C] bg-[#FFFFFF] p-2 hover:bg-[#2563EB] hover:border-[#2563EB] hover:text-[#FFFFFF] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
                {activeProject.images.map((img, i) => (
                  <div
                    key={i}
                    className={`rounded-[28px] overflow-hidden bg-[#FFFFFF] ${
                      i === 2 ? 'sm:col-span-2 aspect-[16/9]' : 'aspect-[4/3]'
                    }`}
                  >
                    <img
                      src={img}
                      alt={`${activeProject.title} detail ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CONTACT MODAL (LIQUID GLASS) */}
      <AnimatePresence>
        {contactOpen && (
          <motion.div
            id="contact"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#202B3C]/45 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setContactOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.96, y: 12, opacity: 0 }}
              transition={{ type: 'spring', damping: 26, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="relative overflow-hidden w-full max-w-lg rounded-[36px] p-6 sm:p-8 text-[#202B3C] bg-white/60 backdrop-blur-2xl backdrop-saturate-150 border border-white/85 ring-1 ring-inset ring-white/60 shadow-[0_32px_80px_-16px_rgba(32,43,60,0.32),0_10px_28px_rgba(37,99,235,0.18),inset_0_1.5px_1px_rgba(255,255,255,0.95)]"
            >
              {/* Liquid Glass specular highlight & diagonal sheen */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-br from-white/75 via-white/15 to-[#2563EB]/12"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-[2px] rounded-full bg-gradient-to-r from-transparent via-white to-transparent"
              />

              <div className="relative z-10">
                <div className="flex items-start justify-between gap-4 mb-5">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-[#2563EB] font-semibold">
                      <Sparkles className="w-3.5 h-3.5" />
                      Gidy Store
                    </span>
                    <h3 className="text-3xl sm:text-4xl font-black uppercase tracking-tight text-[#2563EB] mt-1 leading-none">
                      Contact Me
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setContactOpen(false)}
                    aria-label="Close contact dialog"
                    className="rounded-full border border-white/85 bg-white/65 backdrop-blur-md p-2 text-[#202B3C] shadow-sm hover:bg-[#2563EB] hover:border-[#2563EB] hover:text-[#FFFFFF] transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Direct Social & Messaging Channels */}
                <div className="mb-6">
                  <span className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#202B3C]/65 mb-2.5">
                    Canales directos
                  </span>
                  <div className="grid grid-cols-3 gap-2.5">
                    <a
                      href="https://api.whatsapp.com/send?text=Hola%20Gidy%20Store%2C%20quisiera%20hacer%20una%20consulta."
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Contactar por WhatsApp"
                      className="group rounded-2xl bg-[#2563EB] text-[#FFFFFF] px-3 py-2.5 shadow-[0_10px_22px_-6px_rgba(37,99,235,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] border border-white/25 hover:bg-[#202B3C] hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-center gap-2 text-xs font-medium tracking-wide"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 shrink-0 fill-current"
                        aria-hidden="true"
                      >
                        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.77 14.07c-.24.68-1.41 1.3-1.95 1.38-.51.08-1.15.11-1.86-.11-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.29-5.06-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.38.79-.38.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.45.51-.15.15-.3.31-.13.61.17.3.77 1.27 1.65 2.06 1.14 1.01 2.09 1.33 2.39 1.48.3.15.48.13.66-.08.18-.2.75-.88.95-1.18.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.96.3.15.5.22.57.34.08.12.08.7-.16 1.38z" />
                      </svg>
                      <span>WhatsApp</span>
                    </a>

                    <a
                      href="https://www.instagram.com/gidystore/"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Seguir en Instagram"
                      className="group rounded-2xl bg-[#2563EB] text-[#FFFFFF] px-3 py-2.5 shadow-[0_10px_22px_-6px_rgba(37,99,235,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] border border-white/25 hover:bg-[#202B3C] hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-center gap-2 text-xs font-medium tracking-wide"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 shrink-0 fill-none stroke-current"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                      </svg>
                      <span>Instagram</span>
                    </a>

                    <a
                      href="https://www.tiktok.com/@gidystore"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Seguir en TikTok"
                      className="group rounded-2xl bg-[#2563EB] text-[#FFFFFF] px-3 py-2.5 shadow-[0_10px_22px_-6px_rgba(37,99,235,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] border border-white/25 hover:bg-[#202B3C] hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-center gap-2 text-xs font-medium tracking-wide"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 shrink-0 fill-current"
                        aria-hidden="true"
                      >
                        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.81a8.26 8.26 0 0 0 4.76 1.5V6.86c-.34 0-.67-.06-1-.17z" />
                      </svg>
                      <span>TikTok</span>
                    </a>
                  </div>
                </div>

                {contactSent ? (
                  <div className="py-8 text-center space-y-4 rounded-3xl bg-white/50 border border-white/80 p-6">
                    <Mail className="w-10 h-10 mx-auto text-[#2563EB]" />
                    <p className="text-lg font-bold uppercase">Message received</p>
                    <p className="text-sm font-light text-[#202B3C]/75">
                      Thanks for reaching out to Gidy Store. We&apos;ll reply shortly.
                    </p>
                    <LiveProjectButton
                      label="Close"
                      onClick={() => {
                        setContactSent(false);
                        setContactOpen(false);
                      }}
                    />
                  </div>
                ) : (
                  <form
                    className="space-y-4 pt-4 border-t border-[#202B3C]/10"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setContactSent(true);
                      setContactForm({ name: '', email: '', message: '' });
                    }}
                  >
                    <div>
                      <label className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#202B3C]/75 mb-1.5">
                        Name
                      </label>
                      <input
                        type="text"
                        required
                        value={contactForm.name}
                        onChange={(e) =>
                          setContactForm((f) => ({ ...f, name: e.target.value }))
                        }
                        placeholder="Your name"
                        className="w-full rounded-2xl border border-white/85 bg-white/70 backdrop-blur-md px-4 py-3 text-sm text-[#202B3C] placeholder:text-[#202B3C]/45 shadow-[inset_0_1px_2px_rgba(32,43,60,0.06)] focus:border-[#2563EB] focus:bg-white/90 focus:ring-4 focus:ring-[#2563EB]/15 focus:outline-none transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#202B3C]/75 mb-1.5">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        value={contactForm.email}
                        onChange={(e) =>
                          setContactForm((f) => ({ ...f, email: e.target.value }))
                        }
                        placeholder="you@email.com"
                        className="w-full rounded-2xl border border-white/85 bg-white/70 backdrop-blur-md px-4 py-3 text-sm text-[#202B3C] placeholder:text-[#202B3C]/45 shadow-[inset_0_1px_2px_rgba(32,43,60,0.06)] focus:border-[#2563EB] focus:bg-white/90 focus:ring-4 focus:ring-[#2563EB]/15 focus:outline-none transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#202B3C]/75 mb-1.5">
                        Message
                      </label>
                      <textarea
                        required
                        rows={3}
                        value={contactForm.message}
                        onChange={(e) =>
                          setContactForm((f) => ({ ...f, message: e.target.value }))
                        }
                        placeholder="Questions about a product, order, or custom request..."
                        className="w-full rounded-2xl border border-white/85 bg-white/70 backdrop-blur-md px-4 py-3 text-sm text-[#202B3C] placeholder:text-[#202B3C]/45 shadow-[inset_0_1px_2px_rgba(32,43,60,0.06)] focus:border-[#2563EB] focus:bg-white/90 focus:ring-4 focus:ring-[#2563EB]/15 focus:outline-none transition-all"
                      />
                    </div>
                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        className="contact-pill-btn rounded-full px-10 py-3.5 text-xs sm:text-sm font-medium uppercase tracking-widest text-[#FFFFFF] cursor-pointer"
                      >
                        Send Inquiry
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SHOPIFY CART DRAWER */}
      <AnimatePresence>
        {cartOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCartOpen(false)}
              className="fixed inset-0 z-50 bg-[#202B3C]/55 backdrop-blur-sm"
            />
            <motion.aside
              id="cart-drawer"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              role="dialog"
              aria-modal="true"
              aria-label="Shopping Cart"
              className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-[440px] bg-[#DCE5F0] text-[#202B3C] border-l-2 border-[#202B3C] flex flex-col shadow-2xl"
            >
              <div className="p-6 border-b border-[#202B3C]/15 bg-[#FFFFFF] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <h2 className="hero-heading text-2xl font-black uppercase leading-none">
                    Cart
                  </h2>
                  <span className="rounded-full bg-[#2563EB] text-[#FFFFFF] px-3 py-1 text-xs font-medium uppercase tracking-wider">
                    {cartCount} {cartCount === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  aria-label="Close cart"
                  className="rounded-full border-2 border-[#202B3C] p-2 hover:bg-[#2563EB] hover:border-[#2563EB] hover:text-[#FFFFFF] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {cartError && (
                <div
                  role="alert"
                  className="mx-6 mt-4 rounded-2xl border border-[#2563EB] bg-[#2563EB]/10 px-4 py-3 text-xs sm:text-sm text-[#202B3C] flex items-start justify-between gap-2"
                >
                  <span>{cartError}</span>
                  <button
                    type="button"
                    onClick={() => setCartError(null)}
                    aria-label="Dismiss error"
                    className="cursor-pointer font-bold text-[#2563EB]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-6">
                {cartLoading ? (
                  <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-2">
                    <p className="font-bold uppercase text-lg">Loading cart...</p>
                    <p className="text-sm font-light text-[#202B3C]/70">
                      Syncing with Shopify Storefront.
                    </p>
                  </div>
                ) : !cart || cart.lines.length === 0 ? (
                  <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-4">
                    <p className="font-black uppercase text-xl">Your cart is empty</p>
                    <p className="text-sm font-light text-[#202B3C]/75 max-w-[260px]">
                      Add any product from the live Shopify collection below.
                    </p>
                    <LiveProjectButton
                      label="Browse Shop"
                      onClick={() => {
                        setCartOpen(false);
                        scrollToId('shop');
                      }}
                    />
                  </div>
                ) : (
                  <ul className="space-y-4">
                    {cart.lines.map((line) => {
                      const lineImg =
                        line.image && isSafeHttpUrl(line.image.url)
                          ? line.image.url
                          : null;
                      const showVariant =
                        line.variantTitle && line.variantTitle !== 'Default Title';
                      return (
                        <li
                          key={line.id}
                          className="grid grid-cols-[76px_1fr] gap-4 pb-4 border-b border-[#202B3C]/15 last:border-b-0"
                        >
                          <div className="w-[76px] h-[76px] rounded-2xl bg-[#FFFFFF] border border-[#202B3C]/15 p-1.5 flex items-center justify-center overflow-hidden">
                            {lineImg ? (
                              <img
                                src={lineImg}
                                alt={line.image?.altText || line.productTitle}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <span className="text-[10px] uppercase text-center text-[#202B3C]/60">
                                {line.productTitle}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col justify-between gap-2 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold uppercase leading-snug text-[#202B3C] truncate">
                                  {line.productTitle}
                                </h3>
                                {showVariant && (
                                  <p className="text-xs text-[#202B3C]/65 mt-0.5">
                                    {line.variantTitle}
                                  </p>
                                )}
                                <p className="text-xs font-medium text-[#202B3C]/75 mt-0.5">
                                  {formatMoney(
                                    line.unitPrice.amount,
                                    line.unitPrice.currencyCode,
                                  )}{' '}
                                  ea
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={cartMutating}
                                onClick={() => void removeCartLine(line.id)}
                                aria-label={`Remove ${line.productTitle}`}
                                className="text-[#202B3C]/60 hover:text-[#2563EB] transition-colors cursor-pointer disabled:opacity-40"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <div className="inline-flex items-center rounded-full border border-[#202B3C]/40 bg-[#FFFFFF] h-8">
                                <button
                                  type="button"
                                  disabled={cartMutating}
                                  onClick={() =>
                                    void updateCartLineQuantity(line.id, line.quantity - 1)
                                  }
                                  aria-label={`Decrease quantity of ${line.productTitle}`}
                                  className="w-8 h-full inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="min-w-6 text-center text-xs font-bold">
                                  {line.quantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={cartMutating || line.quantity >= 99}
                                  onClick={() =>
                                    void updateCartLineQuantity(line.id, line.quantity + 1)
                                  }
                                  aria-label={`Increase quantity of ${line.productTitle}`}
                                  className="w-8 h-full inline-flex items-center justify-center cursor-pointer disabled:opacity-35"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <span className="text-sm font-black text-[#2563EB]">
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
                <div className="p-6 border-t border-[#202B3C]/15 bg-[#FFFFFF] space-y-2.5">
                  <div className="flex items-center justify-between text-xs uppercase tracking-wider text-[#202B3C]/75">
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
                      <div className="flex items-center justify-between text-xs uppercase tracking-wider text-[#202B3C]/75">
                        <span>Taxes</span>
                        <span>
                          {formatMoney(
                            cart.cost.totalTaxAmount.amount,
                            cart.cost.totalTaxAmount.currencyCode,
                          )}
                        </span>
                      </div>
                    )}
                  <div className="flex items-center justify-between pt-2 border-t border-[#202B3C]/15 text-base font-black uppercase">
                    <span>Estimated Total</span>
                    <span className="text-[#2563EB]">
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
                      aria-disabled={cartMutating}
                      onClick={(e) => {
                        if (cartMutating) e.preventDefault();
                      }}
                      className={`contact-pill-btn mt-2 w-full rounded-full py-3.5 text-center text-xs sm:text-sm font-medium uppercase tracking-widest text-[#FFFFFF] inline-flex items-center justify-center gap-2 ${
                        cartMutating ? 'opacity-55 pointer-events-none' : ''
                      }`}
                    >
                      <span>{cartMutating ? 'Updating...' : 'Checkout on Shopify'}</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="contact-pill-btn mt-2 w-full rounded-full py-3.5 text-xs uppercase tracking-widest text-white opacity-50"
                    >
                      Checkout Unavailable
                    </button>
                  )}
                </div>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
