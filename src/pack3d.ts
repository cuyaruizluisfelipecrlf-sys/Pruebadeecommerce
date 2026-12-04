import type * as THREEType from 'three';
import { BH, clamp, mixHex } from './woofleData';

export interface PackScreenState {
  x: number;
  y: number;
  h: number;
  rz: number;
  ry: number;
  rx: number;
  z: number;
  op: number;
  sx: number;
  sy: number;
  shadow: number;
}

export interface Store3DItem {
  id: string;
  index: number;
  storeName: string;
  shortTitle: string;
  fullTitle: string;
  priceLabel: string;
  availableForSale: boolean;
  variantsCount: number;
  imageUrl: string | null;
  color: string;
  description: string;
  specs: [string, string][];
  barcode: string;
}

export interface PackUnit {
  group: THREEType.Group;
  frontMesh: THREEType.Mesh;
  backMesh: THREEType.Mesh;
  frontMat: THREEType.MeshPhysicalMaterial;
  backMat: THREEType.MeshPhysicalMaterial;
  shadowMesh: THREEType.Mesh;
  shadowMat: THREEType.MeshBasicMaterial;
  recipeIdx: number;
  slotJ: number;
}

export interface Woofle3DEngine {
  ready: boolean;
  pool: PackUnit[];
  traveller: PackUnit;
  resize: (vw: number, vh: number) => void;
  placePack: (
    unit: PackUnit,
    state: PackScreenState,
    itemIdx: number,
    slotJ: number,
    vw: number,
    vh: number,
  ) => void;
  updateItems: (items: Store3DItem[]) => Promise<void>;
  render: () => void;
  raycastHero: (clientX: number, clientY: number, vw: number, vh: number) => number | null;
  dispose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function buildProductFrontCanvas(
  item: Store3DItem,
  productImg: HTMLImageElement | null,
  W: number,
  H: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const pad = Math.round(W * 0.015);
  const cardW = W - pad * 2;
  const cardH = H - pad * 2;
  const radius = W * 0.075;

  // Clip entire pack silhouette so alphaTest gives a crisp 3D rounded pouch
  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, radius);
  ctx.clip();

  // Base recipe/product tint
  ctx.fillStyle = item.color;
  ctx.fillRect(0, 0, W, H);

  // Subtle top crimp seal & soft matte vertical gradient
  const bodyGrad = ctx.createLinearGradient(0, 0, W, H);
  bodyGrad.addColorStop(0, 'rgba(255,255,255,0.22)');
  bodyGrad.addColorStop(0.45, 'rgba(255,255,255,0.03)');
  bodyGrad.addColorStop(1, 'rgba(29,26,34,0.14)');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle top pouch zip line
  ctx.fillStyle = 'rgba(29, 26, 34, 0.12)';
  ctx.fillRect(pad, H * 0.068, cardW, Math.max(2, H * 0.0025));

  const ink = mixHex(item.color, '#1d1a22', 0.85);

  // Store badge top-left & Price pill top-right
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `400 ${0.056 * W}px "Archivo Black", sans-serif`;
  ctx.fillText(item.storeName.toUpperCase(), W * 0.09, H * 0.115);

  const priceText = item.priceLabel;
  ctx.font = `500 ${0.038 * W}px "DM Mono", monospace`;
  const priceMetrics = ctx.measureText(priceText);
  const pillW = priceMetrics.width + W * 0.07;
  const pillH = H * 0.044;
  const pillX = W * 0.91 - pillW;
  const pillY = H * 0.115 - pillH * 0.5;
  ctx.fillStyle = '#1d1a22';
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
  ctx.fill();
  ctx.fillStyle = '#f8f2ea';
  ctx.textAlign = 'center';
  ctx.fillText(priceText, pillX + pillW * 0.5, H * 0.116);

  // Center product photo showcase frame
  const frameX = W * 0.085;
  const frameY = H * 0.165;
  const frameW = W * 0.83;
  const frameH = H * 0.525;
  const frameR = W * 0.05;

  ctx.save();
  ctx.fillStyle = '#fbf7f2';
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, frameR);
  ctx.fill();

  ctx.strokeStyle = 'rgba(29, 26, 34, 0.1)';
  ctx.lineWidth = Math.max(2, W * 0.004);
  ctx.stroke();

  if (productImg && productImg.naturalWidth > 0 && productImg.naturalHeight > 0) {
    drawRoundedRect(ctx, frameX, frameY, frameW, frameH, frameR);
    ctx.clip();

    const innerPad = W * 0.04;
    const availW = frameW - innerPad * 2;
    const availH = frameH - innerPad * 2;
    const scale = Math.min(availW / productImg.naturalWidth, availH / productImg.naturalHeight);
    const dw = productImg.naturalWidth * scale;
    const dh = productImg.naturalHeight * scale;
    const dx = frameX + (frameW - dw) * 0.5;
    const dy = frameY + (frameH - dh) * 0.5;
    ctx.drawImage(productImg, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = 'rgba(29, 26, 34, 0.2)';
    ctx.font = `400 ${0.12 * W}px "Archivo Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`0${item.index + 1}`, W * 0.5, frameY + frameH * 0.5);
  }
  ctx.restore();

  // Bottom title & Shopify badge
  ctx.fillStyle = '#1d1a22';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleFontSize = 0.072 * W;
  ctx.font = `400 ${titleFontSize}px "Archivo Black", sans-serif`;
  const titleLines = wrapTextLines(ctx, item.shortTitle.toUpperCase(), W * 0.82).slice(0, 2);
  const titleStartY = titleLines.length === 1 ? H * 0.775 : H * 0.755;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, W * 0.5, titleStartY + idx * (titleFontSize * 1.05));
  });

  // Meta footer
  const stockTag = item.availableForSale ? 'DISPONIBLE' : 'AGOTADO';
  const varTag =
    item.variantsCount > 1
      ? `${item.variantsCount} VARIANTES`
      : 'EDICIÓN OFICIAL';
  ctx.font = `500 ${0.032 * W}px "DM Mono", monospace`;
  ctx.fillStyle = ink;
  ctx.fillText(`${varTag} · ${stockTag}`, W * 0.5, H * 0.885);

  // Subtle horizontal specular sheen
  const sheen = ctx.createLinearGradient(0, 0, W, 0);
  sheen.addColorStop(0, 'rgba(0,0,0,0.08)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.55, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();
  return canvas;
}

function buildProductBackCanvas(
  item: Store3DItem,
  W: number,
  H: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const pad = Math.round(W * 0.015);
  const cardW = W - pad * 2;
  const cardH = H - pad * 2;
  const radius = W * 0.075;

  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, radius);
  ctx.clip();

  // Base fill
  ctx.fillStyle = item.color;
  ctx.fillRect(0, 0, W, H);

  // Horizontal sheen gradient
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.10)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.14)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(0.8, 'rgba(0,0,0,0.04)');
  grad.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const ink = mixHex(item.color, '#1d1a22', 0.8);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = `400 ${0.076 * W}px "Archivo Black", sans-serif`;
  ctx.fillText(item.storeName.toUpperCase(), W * 0.5, H * 0.13);

  ctx.font = `500 ${0.036 * W}px "DM Mono", monospace`;
  ctx.fillText(
    `${item.shortTitle.toUpperCase()} · ${item.priceLabel}`,
    W * 0.5,
    H * 0.175,
  );

  // White info panel (specs)
  const px = W * 0.13;
  const py = H * 0.21;
  const pw = W * 0.74;
  const ph = H * 0.39;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  drawRoundedRect(ctx, px, py, pw, ph, 0.03 * W);
  ctx.fill();

  const innerL = W * 0.175;
  const innerR = W * 0.825;
  ctx.fillStyle = '#1d1a22';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `400 ${0.052 * W}px "Archivo Black", sans-serif`;
  ctx.fillText('FICHA TÉCNICA', innerL, H * 0.26);

  ctx.font = `400 ${0.03 * W}px "DM Mono", monospace`;
  ctx.fillStyle = 'rgba(29, 26, 34, 0.7)';
  ctx.fillText('Catálogo oficial · Shopify', innerL, H * 0.288);

  ctx.fillStyle = '#1d1a22';
  ctx.fillRect(innerL, H * 0.303, innerR - innerL, Math.max(1.5, H * 0.002));

  const baseRows: [string, string, number][] = [
    ['Precio', item.priceLabel, 500],
    ['Estado', item.availableForSale ? 'Disponible' : 'Agotado', 500],
    ['Variantes', `${item.variantsCount}`, 400],
  ];
  const extraRows: [string, string, number][] = item.specs.map(([k, v]) => [k, v, 400]);
  const rows: [string, string, number][] = [...baseRows, ...extraRows].slice(0, 7);

  const rowStart = H * 0.338;
  const rowStep = H * 0.036;
  rows.forEach(([label, val, weight], idx) => {
    const ry = rowStart + idx * rowStep;
    ctx.fillStyle = '#1d1a22';
    ctx.font = `${weight} ${0.03 * W}px "DM Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText(label, innerL, ry);
    ctx.textAlign = 'right';
    ctx.fillText(val, innerR, ry);

    ctx.fillStyle = 'rgba(29, 26, 34, 0.14)';
    ctx.fillRect(innerL, ry + H * 0.01, innerR - innerL, Math.max(1, H * 0.0014));
  });
  ctx.restore();

  // Short summary
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${0.034 * W}px "DM Mono", monospace`;
  ctx.fillText('DESCRIPCIÓN', W * 0.5, H * 0.635);

  ctx.font = `400 ${0.03 * W}px "DM Mono", monospace`;
  const summarySource = (item.description || item.fullTitle).slice(0, 110);
  const descLines = wrapTextLines(ctx, summarySource, W * 0.72).slice(0, 3);
  const descStart = H * 0.668;
  const descStep = H * 0.024;
  descLines.forEach((line, idx) => {
    ctx.fillText(line, W * 0.5, descStart + idx * descStep);
  });

  // Barcode white rounded card
  const bcW = W * 0.46;
  const bcH = H * 0.105;
  const bcX = (W - bcW) * 0.5;
  const bcY = H * 0.755;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  drawRoundedRect(ctx, bcX, bcY, bcW, bcH, 0.02 * W);
  ctx.fill();

  let seed = (item.index + 1) * 9301 + 49297;
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  ctx.fillStyle = '#1d1a22';
  let curX = bcX + bcW * 0.08;
  const endX = bcX + bcW * 0.92;
  const barY = bcY + bcH * 0.16;
  const barH = bcH * 0.52;
  while (curX < endX) {
    const bwBar = Math.max(1.5, (1.2 + rand() * 3.8) * (W / 556));
    const gap = (1.5 + rand() * 3.2) * (W / 556);
    if (curX + bwBar > endX) break;
    ctx.fillRect(curX, barY, bwBar, barH);
    curX += bwBar + gap;
  }

  ctx.font = `400 ${0.025 * W}px "DM Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(item.barcode, W * 0.5, bcY + bcH * 0.82);
  ctx.restore();

  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${0.034 * W}px "DM Mono", monospace`;
  ctx.fillText(`${item.storeName.toUpperCase()} · SHOPIFY`, W * 0.5, H * 0.895);

  ctx.restore();
  return canvas;
}

function buildShadowTexture(THREE: typeof THREEType): THREEType.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 2, 0, 0);
  const grad = ctx.createRadialGradient(64, 88, 4, 64, 88, 40);
  grad.addColorStop(0, 'rgba(30, 18, 40, 0.55)');
  grad.addColorStop(1, 'rgba(30, 18, 40, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPouchGeometries(THREE: typeof THREEType): {
  geoFront: THREEType.PlaneGeometry;
  geoBack: THREEType.PlaneGeometry;
} {
  const crTop = 0.06;
  const crBot = 0;
  const puff = 0.095;

  const evalZ = (u: number, v: number) => {
    const ex = Math.abs(2 * u - 1);
    const top = 1 - v;
    const bottom = v;
    if (top < crTop || bottom < crBot) {
      return 0.006 + 0.004 * Math.abs(Math.sin(u * Math.PI * 30));
    }
    const ev = Math.min(top - crTop, bottom - crBot);
    const across = Math.pow(Math.max(0, 1 - Math.pow(ex, 2.6)), 0.62);
    const along = Math.pow(clamp(ev / 0.11, 0, 1), 0.7);
    return 0.012 + puff * across * along + 0.003 * Math.sin(23 * u + 31 * v) * across;
  };

  const geoFront = new THREE.PlaneGeometry(1, BH, 30, 64);
  const fPos = geoFront.attributes.position;
  const fUv = geoFront.attributes.uv;
  for (let i = 0; i < fPos.count; i++) {
    const u = fUv.getX(i);
    const v = fUv.getY(i);
    fPos.setZ(i, evalZ(u, v));
  }
  fPos.needsUpdate = true;
  geoFront.computeVertexNormals();

  const geoBack = new THREE.PlaneGeometry(1, BH, 30, 64);
  const bPos = geoBack.attributes.position;
  const bUv = geoBack.attributes.uv;
  for (let i = 0; i < bPos.count; i++) {
    const u = bUv.getX(i);
    const v = bUv.getY(i);
    bPos.setZ(i, -evalZ(u, v));
    bUv.setX(i, 1 - u);
  }
  bPos.needsUpdate = true;
  bUv.needsUpdate = true;

  const index = geoBack.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      index.setX(i + 1, c);
      index.setX(i + 2, b);
    }
    index.needsUpdate = true;
  }
  geoBack.computeVertexNormals();

  return { geoFront, geoBack };
}

function loadCorsImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function createWoofle3DEngine(
  canvas: HTMLCanvasElement,
  initialItems: Store3DItem[],
): Promise<Woofle3DEngine> {
  const [THREE, { RoomEnvironment }] = await Promise.all([
    import(
      /* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js'
    ) as Promise<typeof THREEType>,
    import(
      /* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/environments/RoomEnvironment.js'
    ),
  ]);

  await Promise.all([
    document.fonts.load('400 40px "Archivo Black"'),
    document.fonts.load('400 20px "DM Mono"'),
    document.fonts.load('500 20px "DM Mono"'),
    document.fonts.load('700 20px "Inter"'),
  ]).catch(() => {
    // Font fallback safety
  });

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 10, 8000);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const ambient = new THREE.AmbientLight(0xffffff, 0.58);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
  keyLight.position.set(-0.6, 0.9, 1.4);
  scene.add(keyLight);

  const { geoFront, geoBack } = buildPouchGeometries(THREE);
  const shadowGeo = new THREE.PlaneGeometry(1.25, 1.04 * BH);
  const shadowTex = buildShadowTexture(THREE);

  const W = 720;
  const H = Math.round(W * BH);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  let frontTextures: THREEType.CanvasTexture[] = [];
  let backTextures: THREEType.CanvasTexture[] = [];
  let disposed = false;

  const buildTexturesForItems = async (items: Store3DItem[]) => {
    const imgs = await Promise.all(items.map((it) => loadCorsImage(it.imageUrl)));
    if (disposed) return;

    const oldFront = frontTextures;
    const oldBack = backTextures;

    frontTextures = items.map((item, idx) => {
      const tex = new THREE.CanvasTexture(
        buildProductFrontCanvas(item, imgs[idx], W, H),
      );
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      return tex;
    });

    backTextures = items.map((item) => {
      const tex = new THREE.CanvasTexture(buildProductBackCanvas(item, W, H));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      return tex;
    });

    // Rebind active units immediately
    const count = frontTextures.length;
    if (count > 0) {
      [...pool, traveller].forEach((u) => {
        const mappedIdx = ((u.recipeIdx % count) + count) % count;
        u.recipeIdx = mappedIdx;
        u.frontMat.map = frontTextures[mappedIdx];
        u.frontMat.needsUpdate = true;
        u.backMat.map = backTextures[mappedIdx];
        u.backMat.needsUpdate = true;
      });
    }

    oldFront.forEach((t) => t.dispose());
    oldBack.forEach((t) => t.dispose());
  };

  const createUnit = (): PackUnit => {
    const frontMat = new THREE.MeshPhysicalMaterial({
      map: frontTextures[0] ?? null,
      transparent: true,
      alphaTest: 0.5,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.42,
    });
    const backMat = new THREE.MeshPhysicalMaterial({
      map: backTextures[0] ?? null,
      transparent: true,
      alphaTest: 0.5,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.42,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    });

    const group = new THREE.Group();
    group.rotation.order = 'ZYX';

    const frontMesh = new THREE.Mesh(geoFront, frontMat);
    const backMesh = new THREE.Mesh(geoBack, backMat);
    group.add(frontMesh);
    group.add(backMesh);

    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.renderOrder = -1;

    scene.add(shadowMesh);
    scene.add(group);

    return {
      group,
      frontMesh,
      backMesh,
      frontMat,
      backMat,
      shadowMesh,
      shadowMat,
      recipeIdx: 0,
      slotJ: 0,
    };
  };

  const pool: PackUnit[] = [];
  for (let i = 0; i < 11; i++) {
    pool.push(createUnit());
  }
  const traveller = createUnit();

  await buildTexturesForItems(initialItems);

  const DEG2RAD = Math.PI / 180;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const resize = (vw: number, vh: number) => {
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(vw < 820 ? Math.min(dpr, 1.75) : Math.min(dpr, 2));
    renderer.setSize(vw, vh, false);
    canvas.style.height = `${vh}px`;

    const D = clamp(1500 * Math.min(vw / 1440, vh / 900), 1000, 2200);
    camera.position.set(0, 0, D);
    camera.aspect = vw / Math.max(1, vh);
    camera.fov = (2 * Math.atan(vh / 2 / D) * 180) / Math.PI;
    camera.near = 10;
    camera.far = 4 * D;
    camera.updateProjectionMatrix();
  };

  const placePack = (
    unit: PackUnit,
    state: PackScreenState,
    itemIdx: number,
    slotJ: number,
    vw: number,
    vh: number,
  ) => {
    const count = frontTextures.length;
    const visible = count > 0 && state.op > 0.01;
    unit.group.visible = visible;
    unit.shadowMesh.visible = visible && state.shadow > 0.01;
    unit.slotJ = slotJ;

    if (!visible) return;

    const safeIdx = ((itemIdx % count) + count) % count;
    if (unit.recipeIdx !== safeIdx || unit.frontMat.map !== frontTextures[safeIdx]) {
      unit.recipeIdx = safeIdx;
      unit.frontMat.map = frontTextures[safeIdx];
      unit.frontMat.needsUpdate = true;
      unit.backMat.map = backTextures[safeIdx];
      unit.backMat.needsUpdate = true;
    }

    unit.frontMat.opacity = state.op;
    unit.backMat.opacity = state.op;

    const unitScale = state.h / BH;
    unit.group.position.set(state.x - vw / 2, vh / 2 - state.y, state.z);
    unit.group.scale.set(unitScale * state.sx, unitScale * state.sy, unitScale);
    unit.group.rotation.set(
      state.rx * DEG2RAD,
      state.ry * DEG2RAD,
      -state.rz * DEG2RAD,
    );

    unit.frontMesh.userData.slotJ = slotJ;
    unit.backMesh.userData.slotJ = slotJ;

    if (unit.shadowMesh.visible) {
      unit.shadowMesh.position.set(
        state.x - vw / 2,
        vh / 2 - (state.y + 0.32 * state.h),
        state.z - 0.32 * state.h,
      );
      unit.shadowMesh.rotation.set(0, 0, -state.rz * DEG2RAD);
      const widthScale = Math.max(0.3, Math.abs(Math.cos(state.ry * DEG2RAD)));
      unit.shadowMesh.scale.set(
        unitScale * state.sx * widthScale,
        unitScale * state.sy,
        1,
      );
      unit.shadowMat.opacity = 0.5 * state.op * state.shadow;
    }
  };

  const raycastHero = (
    clientX: number,
    clientY: number,
    vw: number,
    vh: number,
  ): number | null => {
    pointerNdc.x = (clientX / Math.max(1, vw)) * 2 - 1;
    pointerNdc.y = -(clientY / Math.max(1, vh)) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    const targets: THREEType.Object3D[] = [];
    for (const u of pool) {
      if (u.group.visible) {
        targets.push(u.frontMesh, u.backMesh);
      }
    }
    if (traveller.group.visible) {
      targets.push(traveller.frontMesh, traveller.backMesh);
    }

    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length > 0 && typeof hits[0].object.userData.slotJ === 'number') {
      return hits[0].object.userData.slotJ as number;
    }
    return null;
  };

  const render = () => {
    renderer.render(scene, camera);
  };

  const handleContextLost = (e: Event) => {
    e.preventDefault();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost);

  resize(window.innerWidth, window.innerHeight);
  document.documentElement.classList.add('gl');

  const dispose = () => {
    disposed = true;
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    geoFront.dispose();
    geoBack.dispose();
    shadowGeo.dispose();
    shadowTex.dispose();
    envTex.dispose();
    frontTextures.forEach((t) => t.dispose());
    backTextures.forEach((t) => t.dispose());
    [...pool, traveller].forEach((u) => {
      u.frontMat.dispose();
      u.backMat.dispose();
      u.shadowMat.dispose();
    });
    renderer.dispose();
  };

  return {
    ready: true,
    pool,
    traveller,
    resize,
    placePack,
    updateItems: buildTexturesForItems,
    render,
    raycastHero,
    dispose,
  };
}
