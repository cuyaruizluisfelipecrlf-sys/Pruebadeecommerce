export interface ShopifyMoney {
  amount: string;
  currencyCode: string;
}

export interface ShopifyImage {
  id: string | null;
  url: string;
  altText: string | null;
  width: number | null;
  height: number | null;
}

export interface ShopifySelectedOption {
  name: string;
  value: string;
}

export interface ShopifyVariant {
  id: string;
  title: string;
  availableForSale: boolean;
  price: ShopifyMoney;
  compareAtPrice: ShopifyMoney | null;
  selectedOptions: ShopifySelectedOption[];
  image: ShopifyImage | null;
}

export interface ShopifyProduct {
  id: string;
  title: string;
  handle: string;
  description: string;
  availableForSale: boolean;
  productType: string;
  tags: string[];
  priceRange: {
    minVariantPrice: ShopifyMoney;
    maxVariantPrice: ShopifyMoney;
  };
  images: ShopifyImage[];
  variants: ShopifyVariant[];
  collectionHandles: string[];
}

export interface ShopifyCollection {
  id: string;
  title: string;
  handle: string;
  description: string;
  image: ShopifyImage | null;
  productHandles: string[];
}

export interface ShopifyShopInfo {
  name: string;
  description: string;
  slogan: string | null;
  shortDescription: string | null;
  logo: ShopifyImage | null;
  squareLogo: ShopifyImage | null;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface ShopifyCatalogResponse {
  shop: ShopifyShopInfo | null;
  products: ShopifyProduct[];
  collections: ShopifyCollection[];
  fetchedAt: string;
}

export interface ShopifyCartLine {
  id: string;
  quantity: number;
  merchandiseId: string;
  variantTitle: string;
  availableForSale: boolean;
  productId: string;
  productTitle: string;
  productHandle: string;
  image: ShopifyImage | null;
  unitPrice: ShopifyMoney;
  subtotalAmount: ShopifyMoney;
  totalAmount: ShopifyMoney;
}

export interface ShopifyCartCost {
  subtotalAmount: ShopifyMoney;
  totalAmount: ShopifyMoney;
  totalTaxAmount: ShopifyMoney | null;
}

export interface ShopifyCart {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  lines: ShopifyCartLine[];
  cost: ShopifyCartCost;
}

export interface ShopifyCartLineInput {
  merchandiseId: string;
  quantity: number;
}

export interface ShopifyCartResponse {
  cart: ShopifyCart | null;
}

export interface ShopifyApiError {
  error: string;
  code: string;
}
