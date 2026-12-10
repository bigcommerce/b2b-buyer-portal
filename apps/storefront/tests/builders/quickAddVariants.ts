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

/** Builds the `QuickAddBySku` response: alias `p<n>` holds the row for the n-th requested SKU. */
export const buildQuickAddResponse = (skus: string[], rows: LegacyQuickAddRow[]) => ({
  data: {
    site: Object.fromEntries(
      skus.map((sku, index) => {
        const row = rows.find((item) => item.variantSku.toUpperCase() === sku.toUpperCase());

        return [`p${index}`, row ? toProductNode(row) : null];
      }),
    ),
  },
});

type LegacyResolver = (info: { query: string }) => unknown;

/**
 * Drop-in for `graphql.query('GetVariantInfoBySkus', resolver)`: the resolver still receives a
 * `variantSkus: ["A","B"]` string and returns the legacy response, which is converted.
 */
export const quickAddBySkuHandler = (resolver: LegacyResolver) =>
  graphql.query('QuickAddBySku', async ({ variables }) => {
    const skus = Object.keys(variables)
      .filter((key) => key.startsWith('sku'))
      .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
      .map((key) => String(variables[key]));

    const legacy = (await resolver({
      query: `variantSkus: [${skus.map((sku) => `"${sku}"`).join(',')}],`,
    })) as Response | undefined;

    if (!legacy) {
      return HttpResponse.json({ data: { site: {} } });
    }

    if (legacy.type === 'error') {
      // Network failure from the legacy mock: pass it through untouched.
      return legacy as never;
    }

    const body = await legacy.clone().json();

    return HttpResponse.json(buildQuickAddResponse(skus, body?.data?.variantSku ?? []));
  });
