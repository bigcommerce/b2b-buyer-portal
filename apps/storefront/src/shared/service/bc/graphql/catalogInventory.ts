import { chunk } from 'lodash-es';

import type { CatalogQuickVariantSku } from '@/shared/service/b2b/graphql/product';

import { storefrontGQLRequest } from './client';

/**
 * ID-based replacement for the B2B `variantSku` query (spike).
 *
 * Callers already hold `productId` and `variantId`, so this looks products up with
 * `site.products(entityIds:)` and filters `variants(entityIds:)` to the exact variants
 * requested. Nothing is matched by SKU, so a variant SKU can never resolve to the wrong variant.
 *
 * The rows are shaped like the B2B `CatalogQuickVariantSku` rows so existing consumers
 * (keyed by upper-cased `variantSku`) keep working.
 */

export interface CatalogInventoryLookup {
  productId: number | string;
  variantId: number | string;
}

interface CatalogInventoryOptions {
  /**
   * Products whose pick-list modifiers should also be fetched. Only the OrderDialog picklist
   * backorder display reads them, and only for line items that carry product options.
   */
  picklistProductIds?: (number | string)[];
}

/**
 * Tunables. The Storefront API rejects a request whose complexity score exceeds 10,000 and the
 * score is driven by the `first` values, so these must be sized from the
 * `x-bc-graphql-complexity` header measured against a real store.
 */
export const PRODUCTS_PER_REQUEST = 12;
export const MAX_PARALLEL_REQUESTS = 4;
/** Location whose backorder message is shown. B2B uses a single store-level message. */
export const BACKORDER_MESSAGE_LOCATION_IDS = [1];

const aggregatedFields = `
  aggregated {
    availableToSell
    availableOnHand
    unlimitedBackorder
  }
`;

const catalogInventoryQuery = `
query CatalogInventory(
  $productIds: [Int!]!
  $variantIds: [Int!]!
  $productFirst: Int!
  $variantFirst: Int!
  $locationIds: [Int!]!
) {
  site {
    products(entityIds: $productIds, first: $productFirst) {
      edges {
        node {
          entityId
          sku
          minPurchaseQuantity
          maxPurchaseQuantity
          inventory {
            isStockTracked
            hasVariantInventory
            ${aggregatedFields}
          }
          variants(entityIds: $variantIds, first: $variantFirst) {
            edges {
              node {
                entityId
                sku
                isPurchasable
                inventory {
                  ${aggregatedFields}
                  byLocation(locationEntityIds: $locationIds) {
                    edges {
                      node {
                        backorderMessage
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

const picklistModifiersQuery = `
query CatalogPicklistModifiers($productIds: [Int!]!, $productFirst: Int!) {
  site {
    products(entityIds: $productIds, first: $productFirst) {
      edges {
        node {
          entityId
          productOptions(first: 10) {
            edges {
              node {
                __typename
                entityId
                displayName
                ... on MultipleChoiceOption {
                  values(first: 10) {
                    edges {
                      node {
                        entityId
                        isDefault
                        ... on ProductPickListOptionValue {
                          productId
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

interface Aggregated {
  availableToSell?: number | null;
  availableOnHand?: number | null;
  unlimitedBackorder?: boolean | null;
}

interface Edges<T> {
  edges?: { node: T }[] | null;
}

interface InventoryProductNode {
  entityId: number;
  sku: string;
  minPurchaseQuantity?: number | null;
  maxPurchaseQuantity?: number | null;
  inventory?: {
    isStockTracked?: boolean | null;
    hasVariantInventory?: boolean | null;
    aggregated?: Aggregated | null;
  } | null;
  variants?: Edges<{
    entityId: number;
    sku: string;
    isPurchasable?: boolean | null;
    inventory?: {
      aggregated?: Aggregated | null;
      byLocation?: Edges<{ backorderMessage?: string | null }> | null;
    } | null;
  }> | null;
}

interface InventoryResponse {
  data?: { site?: { products?: Edges<InventoryProductNode> | null } | null } | null;
}

interface PicklistProductNode {
  entityId: number;
  productOptions?: Edges<{
    __typename: string;
    entityId: number;
    displayName: string;
    values?: Edges<{ entityId: number; isDefault?: boolean | null; productId: number }> | null;
  }> | null;
}

interface PicklistResponse {
  data?: { site?: { products?: Edges<PicklistProductNode> | null } | null } | null;
}

export interface PicklistModifier {
  id: number;
  type: string;
  display_name: string;
  option_values: { id: number; is_default: boolean; value_data: { product_id: number } }[];
}

type InventoryRow = CatalogQuickVariantSku;

// Same defaults B2B returns for items without inventory tracking.
const UNTRACKED_DEFAULTS = {
  availableToSell: 0,
  unlimitedBackorder: false,
  totalOnHand: 0,
  backorderMessage: null,
};

const nodesOf = <T>(connection?: Edges<T> | null): T[] =>
  (connection?.edges ?? []).map((edge) => edge.node);

const toNumber = (value: number | string): number => Number(value);

const getInventoryTracking = (product: InventoryProductNode): 'none' | 'product' | 'variant' => {
  if (!product.inventory?.isStockTracked) return 'none';

  return product.inventory.hasVariantInventory ? 'variant' : 'product';
};

export const normalizeCatalogInventory = (
  response: InventoryResponse,
  requestedVariantIds: ReadonlySet<number>,
): InventoryRow[] => {
  const rows: InventoryRow[] = [];

  nodesOf(response.data?.site?.products).forEach((product) => {
    const inventoryTracking = getInventoryTracking(product);

    nodesOf(product.variants).forEach((variant) => {
      if (!requestedVariantIds.has(variant.entityId)) return;

      const aggregated =
        inventoryTracking === 'product'
          ? product.inventory?.aggregated
          : variant.inventory?.aggregated;
      const isTracked = inventoryTracking !== 'none';
      const onHand = aggregated?.availableOnHand ?? 0;

      rows.push({
        variantSku: variant.sku,
        variantId: String(variant.entityId),
        productId: String(product.entityId),
        baseSku: product.sku,
        inventoryTracking,
        isStock: isTracked ? '1' : '0',
        stock: isTracked ? onHand : 0,
        minQuantity: product.minPurchaseQuantity ?? 0,
        maxQuantity: product.maxPurchaseQuantity ?? 0,
        purchasingDisabled: variant.isPurchasable ? '0' : '1',
        ...(isTracked
          ? {
              availableToSell: aggregated?.availableToSell ?? 0,
              unlimitedBackorder: aggregated?.unlimitedBackorder ?? false,
              totalOnHand: onHand,
              backorderMessage: nodesOf(variant.inventory?.byLocation)[0]?.backorderMessage ?? null,
            }
          : UNTRACKED_DEFAULTS),
      });
    });
  });

  return rows;
};

export const normalizePicklistModifiers = (
  response: PicklistResponse,
): Map<number, PicklistModifier[]> => {
  const byProductId = new Map<number, PicklistModifier[]>();

  nodesOf(response.data?.site?.products).forEach((product) => {
    const modifiers = nodesOf(product.productOptions)
      .filter((option) => option.values)
      .map((option) => ({
        id: option.entityId,
        type: 'product_list',
        display_name: option.displayName,
        option_values: nodesOf(option.values).map((value) => ({
          id: value.entityId,
          is_default: Boolean(value.isDefault),
          value_data: { product_id: value.productId },
        })),
      }));

    byProductId.set(product.entityId, modifiers);
  });

  return byProductId;
};

const runWithLimit = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];

  for (let index = 0; index < items.length; index += limit) {
    // eslint-disable-next-line no-await-in-loop
    results.push(...(await Promise.all(items.slice(index, index + limit).map(worker))));
  }

  return results;
};

const getPicklistModifiers = async (
  productIds: number[],
): Promise<Map<number, PicklistModifier[]>> => {
  const responses = await runWithLimit(
    chunk(productIds, PRODUCTS_PER_REQUEST),
    MAX_PARALLEL_REQUESTS,
    (ids) =>
      storefrontGQLRequest<PicklistResponse>({
        query: picklistModifiersQuery,
        variables: { productIds: ids, productFirst: ids.length },
      }),
  );

  const merged = new Map<number, PicklistModifier[]>();
  responses.forEach((response) =>
    normalizePicklistModifiers(response).forEach((modifiers, id) => merged.set(id, modifiers)),
  );

  return merged;
};

/**
 * Returns inventory rows for the given product/variant pairs. Duplicates are removed and the
 * request is split into batches that stay under the Storefront complexity limit.
 */
export const getCatalogInventoryByVariants = async (
  lookups: CatalogInventoryLookup[],
  { picklistProductIds = [] }: CatalogInventoryOptions = {},
): Promise<InventoryRow[]> => {
  const variantsByProduct = new Map<number, Set<number>>();

  lookups.forEach(({ productId, variantId }) => {
    const product = toNumber(productId);
    const variant = toNumber(variantId);

    if (!Number.isInteger(product) || !Number.isInteger(variant) || product <= 0 || variant <= 0) {
      return;
    }

    variantsByProduct.set(product, (variantsByProduct.get(product) ?? new Set()).add(variant));
  });

  if (variantsByProduct.size === 0) return [];

  const batches = chunk([...variantsByProduct.entries()], PRODUCTS_PER_REQUEST);

  const rowsPerBatch = await runWithLimit(batches, MAX_PARALLEL_REQUESTS, async (batch) => {
    const productIds = batch.map(([productId]) => productId);
    const variantIds = [...new Set(batch.flatMap(([, variants]) => [...variants]))];

    const response = await storefrontGQLRequest<InventoryResponse>({
      query: catalogInventoryQuery,
      variables: {
        productIds,
        variantIds,
        productFirst: productIds.length,
        // A product can be requested with several variants, so size to the largest group.
        variantFirst: Math.max(...batch.map(([, variants]) => variants.size)),
        locationIds: BACKORDER_MESSAGE_LOCATION_IDS,
      },
    });

    return normalizeCatalogInventory(response, new Set(variantIds));
  });

  const rows = rowsPerBatch.flat();

  const picklistCandidates = [...new Set(picklistProductIds.map(Number))].filter((productId) =>
    variantsByProduct.has(productId),
  );

  if (picklistCandidates.length === 0 || rows.length === 0) return rows;

  let modifiersByProductId: Map<number, PicklistModifier[]>;

  try {
    modifiersByProductId = await getPicklistModifiers(picklistCandidates);
  } catch {
    // Inventory is still useful without the pick-list details.
    return rows;
  }

  return rows.map((row) =>
    modifiersByProductId.has(Number(row.productId))
      ? { ...row, modifiers: modifiersByProductId.get(Number(row.productId)) }
      : row,
  );
};
