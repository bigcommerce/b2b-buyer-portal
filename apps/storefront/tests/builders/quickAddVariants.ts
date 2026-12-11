import { graphql, HttpResponse } from 'msw';

/**
 * Test helpers for the SKU-aliased Quick Add lookup (`QuickAddBySku`, see
 * `shared/service/bc/graphql/catalogVariantsBySku.ts`).
 *
 * Existing Quick Add tests describe the lookup result as legacy B2B `variantSku` rows. The helpers
 * here turn those rows into the Storefront `site.product(sku:)` response, so a test keeps writing
 * the rows it always has.
 */

interface LegacyModifier {
  id: number;
  type: string;
  required?: boolean;
  config?: { default_value?: string };
  option_values?: {
    id: number;
    is_default?: boolean;
    value_data?: { product_id?: number; checked_value?: boolean };
  }[];
}

interface LegacyQuickAddRow {
  variantSku: string;
  productId: string | number;
  variantId: string | number;
  option?: unknown[];
  purchasingDisabled?: string;
  isStock?: string;
  stock?: number;
  minQuantity?: number;
  maxQuantity?: number;
  modifiers?: unknown[];
}

const toProductOption = (modifier: LegacyModifier) => {
  const base = {
    entityId: modifier.id,
    isRequired: Boolean(modifier.required),
    isVariantOption: false,
  };
  const values = modifier.option_values ?? [];

  switch (modifier.type) {
    case 'checkbox':
      return {
        ...base,
        __typename: 'CheckboxOption',
        checkedByDefault: values.some((value) => value.is_default),
        checkedOptionValueEntityId: values[0]?.id ?? null,
      };
    case 'text':
      return {
        ...base,
        __typename: 'TextFieldOption',
        textDefault: modifier.config?.default_value ?? '',
      };
    case 'multi_line_text':
      return {
        ...base,
        __typename: 'MultiLineTextFieldOption',
        multiLineDefault: modifier.config?.default_value ?? '',
      };
    case 'numbers_only_text':
      return {
        ...base,
        __typename: 'NumberFieldOption',
        numberDefault: modifier.config?.default_value
          ? Number(modifier.config.default_value)
          : null,
      };
    case 'date':
      return {
        ...base,
        __typename: 'DateFieldOption',
        dateDefault: modifier.config?.default_value ?? null,
      };
    case 'file':
      return { ...base, __typename: 'FileUploadFieldOption' };
    default:
      return {
        ...base,
        __typename: 'MultipleChoiceOption',
        values: {
          edges: values.map((value) => ({
            node: {
              entityId: value.id,
              isDefault: Boolean(value.is_default),
              ...(value.value_data?.product_id === undefined
                ? {}
                : { productId: value.value_data.product_id }),
            },
          })),
        },
      };
  }
};

const toProductNode = (row: LegacyQuickAddRow) => {
  const isTracked = row.isStock === '1';

  return {
    entityId: Number(row.productId),
    minPurchaseQuantity: row.minQuantity ?? 0,
    maxPurchaseQuantity: row.maxQuantity ?? 0,
    inventory: {
      isStockTracked: isTracked,
      hasVariantInventory: false,
      aggregated: { availableOnHand: row.stock ?? 0 },
    },
    variants: {
      edges: [
        {
          node: {
            entityId: Number(row.variantId),
            sku: row.variantSku,
            isPurchasable: row.purchasingDisabled !== '1',
            inventory: { aggregated: { availableOnHand: row.stock ?? 0 } },
            options: {
              edges: (row.option ?? []).map((item) => {
                const option = typeof item === 'string' ? JSON.parse(item) : item;

                return {
                  node: {
                    entityId: Number(option.option_id),
                    values: { edges: [{ node: { entityId: Number(option.id) } }] },
                  },
                };
              }),
            },
          },
        },
      ],
    },
    productOptions: {
      edges: ((row.modifiers ?? []) as LegacyModifier[]).map((modifier) => ({
        node: toProductOption(modifier),
      })),
    },
  };
};

const findRow = (rows: LegacyQuickAddRow[], sku: string) =>
  rows.find((item) => item.variantSku.toUpperCase() === sku.toUpperCase());

/** `QuickAddResolve` response: alias `p<n>` holds the product and variant of the n-th SKU. */
export const buildQuickAddResolveResponse = (skus: string[], rows: LegacyQuickAddRow[]) => ({
  data: {
    site: Object.fromEntries(
      skus.map((sku, index) => {
        const row = findRow(rows, sku);

        return [
          `p${index}`,
          row
            ? {
                entityId: Number(row.productId),
                variants: {
                  edges: [{ node: { entityId: Number(row.variantId), sku: row.variantSku } }],
                },
              }
            : null,
        ];
      }),
    ),
  },
});

/** `QuickAddDetails` response for the given rows. */
export const buildQuickAddDetailsResponse = (rows: LegacyQuickAddRow[]) => ({
  data: { site: { products: { edges: rows.map((row) => ({ node: toProductNode(row) })) } } },
});

type LegacyResolver = (info: { query: string }) => unknown;

/**
 * Drop-in for `graphql.query('GetVariantInfoBySkus', resolver)`. The resolver still receives a
 * `variantSkus: ["A","B"]` string and returns the legacy response; both Quick Add requests
 * (`QuickAddResolve`, then `QuickAddDetails`) are answered from the rows it returned.
 */
export const quickAddBySkuHandler = (resolver: LegacyResolver) => {
  const rowsByVariantId = new Map<number, LegacyQuickAddRow>();

  return graphql.operation(async ({ operationName, variables }) => {
    if (operationName === 'QuickAddResolve') {
      const skus = Object.keys(variables)
        .filter((key) => key.startsWith('sku'))
        .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
        .map((key) => String(variables[key]));

      const legacy = (await resolver({
        query: `variantSkus: [${skus.map((sku) => `"${sku}"`).join(',')}],`,
      })) as Response | undefined;

      if (legacy?.type === 'error') {
        // Network failure from the legacy mock: pass it through untouched.
        return legacy as never;
      }

      const body = legacy ? await legacy.clone().json() : undefined;
      const rows: LegacyQuickAddRow[] = body?.data?.variantSku ?? [];

      rows.forEach((row) => rowsByVariantId.set(Number(row.variantId), row));

      return HttpResponse.json(buildQuickAddResolveResponse(skus, rows));
    }

    if (operationName === 'QuickAddDetails') {
      const variantIds = (variables.variantIds as number[]) ?? [];
      const rows = variantIds.flatMap((id) => rowsByVariantId.get(id) ?? []);

      return HttpResponse.json(buildQuickAddDetailsResponse(rows));
    }

    // Not a Quick Add request: let other handlers answer it.
    return undefined;
  });
};
