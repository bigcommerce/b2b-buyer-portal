import { graphql, HttpResponse } from 'msw';

/**
 * Test helpers for the Storefront product lookup by id (`ProductsByIds`, see
 * `shared/service/bc/graphql/catalogProducts.ts`).
 *
 * Existing tests describe a product the way the B2B `productsSearch` operation returned it (REST
 * shaped rows). The helpers here turn those rows into the Storefront `site.products` response, so
 * a test keeps writing the rows it always has.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type LegacyRow = Record<string, any>;

const toStatus = (availability?: string) => {
  switch (availability) {
    case 'preorder':
      return 'Preorder';
    case 'disabled':
      return 'Unavailable';
    default:
      return 'Available';
  }
};

const toInventoryNode = (source: {
  availableToSell?: number;
  unlimitedBackorder?: boolean;
  totalOnHand?: number | null;
  backorderMessage?: string | null;
}) => ({
  aggregated: {
    availableOnHand: source.totalOnHand ?? 0,
    availableToSell: source.availableToSell ?? 0,
    unlimitedBackorder: source.unlimitedBackorder ?? false,
  },
  byLocation: {
    edges: source.backorderMessage ? [{ node: { backorderMessage: source.backorderMessage } }] : [],
  },
});

const toPrice = (value: unknown, currencyCode?: string) =>
  typeof value === 'number' ? { price: { value, currencyCode: currencyCode ?? 'USD' } } : null;

const toVariantNode = (variant: LegacyRow, row: LegacyRow, isPriceHidden: boolean) => {
  const calculated = variant.calculated_price ?? variant.price;
  const bc = variant.bc_calculated_price;

  return {
    entityId: variant.variant_id,
    sku: variant.sku,
    isPurchasable: !variant.purchasing_disabled,
    defaultImage: variant.image_url ? { url: variant.image_url } : null,
    inventory: toInventoryNode({
      availableToSell: variant.available_to_sell,
      unlimitedBackorder: variant.unlimited_backorder,
      totalOnHand: variant.total_on_hand ?? variant.inventory_level,
      backorderMessage: variant.backorder_message,
    }),
    prices: isPriceHidden
      ? null
      : {
          ...toPrice(calculated, row.currencyCode),
          basePrice: typeof variant.price === 'number' ? { value: variant.price } : null,
        },
    priceIncTax: isPriceHidden ? null : toPrice(bc?.tax_inclusive ?? calculated),
    priceExTax: isPriceHidden ? null : toPrice(bc?.tax_exclusive ?? calculated),
    options: {
      edges: (variant.option_values ?? []).map((value: LegacyRow) => ({
        node: {
          entityId: value.option_id,
          displayName: value.option_display_name ?? '',
          values: { edges: [{ node: { entityId: value.id, label: value.label ?? '' } }] },
        },
      })),
    },
  };
};

const toOptionNode = (option: LegacyRow, isVariantOption: boolean) => {
  const base = {
    entityId: Number(option.id),
    displayName: option.display_name ?? option.name ?? '',
    isRequired: Boolean(option.required),
    isVariantOption,
  };
  const values: LegacyRow[] = option.option_values ?? [];
  const defaultValue = option.config?.default_value;

  switch (option.type) {
    case 'checkbox':
      return {
        ...base,
        __typename: 'CheckboxOption',
        label: option.config?.checkbox_label ?? '',
        checkedByDefault: Boolean(option.config?.checked_by_default),
        checkedOptionValueEntityId: values[0]?.id ?? null,
      };
    case 'text':
      return { ...base, __typename: 'TextFieldOption', textDefault: defaultValue ?? '' };
    case 'multi_line_text':
      return {
        ...base,
        __typename: 'MultiLineTextFieldOption',
        multiLineDefault: defaultValue ?? '',
      };
    case 'numbers_only_text':
      return {
        ...base,
        __typename: 'NumberFieldOption',
        numberDefault: defaultValue ? Number(defaultValue) : null,
      };
    case 'date':
      return { ...base, __typename: 'DateFieldOption', dateDefault: defaultValue ?? null };
    case 'file':
      return { ...base, __typename: 'FileUploadFieldOption' };
    default: {
      const displayStyle =
        {
          swatch: 'Swatch',
          rectangles: 'RectangleBoxes',
          radio_buttons: 'RadioButtons',
          product_list: 'ProductPickList',
          product_list_with_images: 'ProductPickListWithImages',
        }[option.type as string] ?? 'DropdownList';

      return {
        ...base,
        __typename: 'MultipleChoiceOption',
        displayStyle,
        values: {
          edges: values.map((value) => ({
            node: {
              entityId: value.id,
              label: value.label ?? '',
              isDefault: Boolean(value.is_default),
              ...(value.value_data?.colors ? { hexColors: value.value_data.colors } : {}),
              ...(value.value_data?.image_url ? { imageUrl: value.value_data.image_url } : {}),
              ...(value.value_data?.product_id === undefined
                ? {}
                : { productId: value.value_data.product_id }),
            },
          })),
        },
      };
    }
  }
};

const toProductNode = (row: LegacyRow) => {
  const legacyVariants: LegacyRow[] = row.variants ?? [];
  // The Storefront API reports a visible price and a backorder message only through a variant.
  // A legacy row that needs either but has no variants gets a placeholder variant.
  const needsVariant = row.isPriceHidden === false || Boolean(row.backorderMessage);
  const variants: LegacyRow[] =
    legacyVariants.length === 0 && needsVariant
      ? [{ variant_id: 0, sku: '', calculated_price: 0, option_values: [] }]
      : legacyVariants;
  const tracking = row.inventoryTracking ?? 'none';

  return {
    entityId: Number(row.id),
    name: row.name,
    sku: row.sku,
    path: row.productUrl ?? '',
    defaultImage: row.imageUrl ? { url: row.imageUrl } : null,
    availabilityV2: { status: toStatus(row.availability) },
    minPurchaseQuantity: row.orderQuantityMinimum ?? 0,
    maxPurchaseQuantity: row.orderQuantityMaximum ?? 0,
    inventory: {
      isStockTracked: tracking !== 'none',
      hasVariantInventory: tracking === 'variant',
      ...toInventoryNode({
        availableToSell: row.availableToSell,
        unlimitedBackorder: row.unlimitedBackorder,
        totalOnHand: row.totalOnHand ?? row.inventoryLevel,
        backorderMessage: row.backorderMessage,
      }),
    },
    variants: {
      edges: variants.map((variant, index) => ({
        // The Storefront API has no product level message, the variants carry it.
        node: toVariantNode(
          index === 0 && !variant.backorder_message && row.backorderMessage
            ? { ...variant, backorder_message: row.backorderMessage }
            : variant,
          row,
          Boolean(row.isPriceHidden),
        ),
      })),
    },
    productOptions: {
      edges: [
        ...(row.optionsV3 ?? []).map((option: LegacyRow) => ({ node: toOptionNode(option, true) })),
        ...(row.modifiers ?? []).map((option: LegacyRow) => ({
          node: toOptionNode(option, false),
        })),
        // Entries only present in the legacy `options` list: they are reported in `options` but
        // are neither variant options nor modifiers.
        ...(row.options ?? [])
          .filter(
            (option: LegacyRow) =>
              ![...(row.optionsV3 ?? []), ...(row.modifiers ?? [])].some(
                (known: LegacyRow) => Number(known.id) === Number(option.option_id),
              ),
          )
          .map((option: LegacyRow) => ({
            node: {
              __typename: 'LegacyOnlyOption',
              entityId: Number(option.option_id),
              displayName: option.display_name ?? '',
              isRequired: Boolean(option.is_required),
              isVariantOption: false,
            },
          })),
      ],
    },
  };
};

/** `ProductsByIds` response for rows shaped like the legacy `productsSearch` result. */
export const buildProductsByIdsResponse = (rows: LegacyRow[]) => ({
  data: { site: { products: { edges: rows.map((row) => ({ node: toProductNode(row) })) } } },
});

type ResolverInfo = Parameters<Parameters<typeof graphql.query>[1]>[0];

const legacyVariables = (overrides: Record<string, unknown>) => ({
  search: '',
  productIds: [],
  currencyCode: '',
  companyId: '',
  storeHash: '',
  channelId: 1,
  customerGroupId: 0,
  ...overrides,
});

const legacyQuery = ({
  search = '',
  productIds = [],
  currencyCode = '',
}: {
  search?: string;
  productIds?: number[];
  currencyCode?: string;
}) => `
  query SearchProducts {
    productsSearch (
      search: "${search}"
      productIds: [${productIds}]
      currencyCode: "${currencyCode}"
      companyId: ""
      customerGroupId: 0
    ){ id }
  }`;

/**
 * Drop-in for `graphql.query('SearchProducts', resolver)`. The portal now reaches the Storefront
 * API, so this answers its operations with the legacy resolver of the test:
 * - `ProductsByIds` calls the resolver with the legacy query text for those ids and converts the
 *   rows it returns to the Storefront response.
 * - `SearchProductIds` (keyword search) calls the resolver with the legacy keyword query and
 *   answers with the ids of the rows. The rows are remembered, so the `ProductsByIds` request that
 *   follows for those ids is answered with them, as the keyword query would have.
 */
export const searchProductsHandler = (resolver: (info: ResolverInfo) => unknown) => {
  const searchedRows = new Map<number, LegacyRow>();

  return graphql.operation(async (info) => {
    if (info.operationName === 'SearchProducts') {
      return resolver(info as ResolverInfo) as never;
    }

    if (info.operationName === 'SearchProductIds') {
      const search = String(info.variables.searchTerm ?? '');
      const legacy = (await resolver({
        ...info,
        operationName: 'SearchProducts',
        query: legacyQuery({ search, currencyCode: 'USD' }),
        variables: legacyVariables({ search, currencyCode: 'USD' }),
      } as ResolverInfo)) as Response | undefined;
      const body = legacy && legacy.type !== 'error' ? await legacy.clone().json() : undefined;
      const rows: LegacyRow[] = body?.data?.productsSearch;

      if (!Array.isArray(rows)) {
        return (legacy ??
          HttpResponse.json({
            data: { site: { search: { searchProducts: { products: { edges: [] } } } } },
          })) as never;
      }

      rows.forEach((row) => searchedRows.set(Number(row.id), row));

      return HttpResponse.json({
        data: {
          site: {
            search: {
              searchProducts: {
                products: { edges: rows.map((row) => ({ node: { entityId: Number(row.id) } })) },
              },
            },
          },
        },
      }) as never;
    }

    if (info.operationName !== 'ProductsByIds') {
      // Not a product search request: let other handlers answer it.
      return undefined;
    }

    const productIds = (info.variables.productIds as number[]) ?? [];
    const currencyCode = String(info.variables.currencyCode ?? '');

    if (productIds.length > 0 && productIds.every((id) => searchedRows.has(Number(id)))) {
      return HttpResponse.json(
        buildProductsByIdsResponse(productIds.map((id) => searchedRows.get(Number(id))!)),
      ) as never;
    }

    const legacy = (await resolver({
      ...info,
      operationName: 'SearchProducts',
      query: legacyQuery({ productIds, currencyCode }),
      variables: legacyVariables({ productIds, currencyCode }),
    } as ResolverInfo)) as Response | undefined;

    if (!legacy || legacy.type === 'error') {
      return (legacy ??
        HttpResponse.json({ data: { site: { products: { edges: [] } } } })) as never;
    }

    const body = await legacy.clone().json();
    const rows: LegacyRow[] = body?.data?.productsSearch;

    // Not a productsSearch payload (for example an errors response): pass it through untouched.
    return Array.isArray(rows) ? HttpResponse.json(buildProductsByIdsResponse(rows)) : legacy;
  });
};
