/**
 * Builds Storefront GraphQL responses for the `CatalogInventory` and `CatalogPicklistModifiers`
 * queries (see `shared/service/bc/graphql/catalogInventory.ts`) from rows written in the legacy
 * B2B `variantSku` shape, so page tests can describe inventory the way they always have.
 *
 * `productId` and `variantId` must match the product and variant the page asks about, because
 * the lookup is by id and no longer by SKU.
 */

interface LegacyModifier {
  id: number;
  type: string;
  display_name: string;
  option_values?: { id: number; is_default?: boolean; value_data?: { product_id?: number } }[];
}

interface LegacyVariantInfoRow {
  variantSku: string;
  productId: string | number;
  variantId: string | number;
  baseSku?: string;
  inventoryTracking?: string;
  isStock?: string;
  stock?: number;
  minQuantity?: number;
  maxQuantity?: number;
  purchasingDisabled?: string;
  availableToSell?: number;
  unlimitedBackorder?: boolean;
  totalOnHand?: number | null;
  backorderMessage?: string | null;
  modifiers?: unknown[];
}

const toAggregated = (row: LegacyVariantInfoRow) => ({
  availableToSell: row.availableToSell ?? 0,
  availableOnHand: row.totalOnHand ?? row.stock ?? 0,
  unlimitedBackorder: row.unlimitedBackorder ?? false,
});

export const buildCatalogInventoryResponse = (rows: LegacyVariantInfoRow[]) => {
  const rowsByProduct = new Map<number, LegacyVariantInfoRow[]>();

  rows.forEach((row) => {
    const productId = Number(row.productId);
    rowsByProduct.set(productId, [...(rowsByProduct.get(productId) ?? []), row]);
  });

  return {
    data: {
      site: {
        products: {
          edges: [...rowsByProduct.entries()].map(([productId, productRows]) => {
            const [first] = productRows;
            const tracking =
              first.inventoryTracking ?? (first.isStock === '1' ? 'variant' : 'none');

            return {
              node: {
                entityId: productId,
                sku: first.baseSku ?? `BASE-${productId}`,
                minPurchaseQuantity: first.minQuantity ?? 0,
                maxPurchaseQuantity: first.maxQuantity ?? 0,
                inventory: {
                  isStockTracked: tracking !== 'none',
                  hasVariantInventory: tracking === 'variant',
                  aggregated: toAggregated(first),
                },
                variants: {
                  edges: productRows.map((row) => ({
                    node: {
                      entityId: Number(row.variantId),
                      sku: row.variantSku,
                      isPurchasable: row.purchasingDisabled !== '1',
                      inventory: {
                        aggregated: toAggregated(row),
                        byLocation: {
                          edges: row.backorderMessage
                            ? [{ node: { backorderMessage: row.backorderMessage } }]
                            : [],
                        },
                      },
                    },
                  })),
                },
              },
            };
          }),
        },
      },
    },
  };
};

export const buildPicklistModifiersResponse = (rows: LegacyVariantInfoRow[]) => ({
  data: {
    site: {
      products: {
        edges: rows.map((row) => ({
          node: {
            entityId: Number(row.productId),
            productOptions: {
              edges: ((row.modifiers ?? []) as LegacyModifier[])
                .filter((modifier) => modifier.type.includes('product_list'))
                .map((modifier) => ({
                  node: {
                    __typename: 'ProductPickListOption',
                    entityId: modifier.id,
                    displayName: modifier.display_name,
                    values: {
                      edges: (modifier.option_values ?? []).map((value) => ({
                        node: {
                          entityId: value.id,
                          isDefault: Boolean(value.is_default),
                          productId: value.value_data?.product_id ?? 0,
                        },
                      })),
                    },
                  },
                })),
            },
          },
        })),
      },
    },
  },
});
