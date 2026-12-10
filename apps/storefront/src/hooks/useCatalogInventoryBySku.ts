import { useEffect, useMemo, useState } from 'react';

import type { CatalogQuickVariantSku } from '@/shared/service/b2b/graphql/product';
import {
  type CatalogInventoryLookup,
  getCatalogInventoryByVariants,
} from '@/shared/service/bc/graphql/catalogInventory';

function buildInventoryBySkuMap(
  variantInfoList: CatalogQuickVariantSku[],
): Record<string, CatalogQuickVariantSku> {
  const map: Record<string, CatalogQuickVariantSku> = {};

  variantInfoList.forEach((row) => {
    if (row.variantSku) {
      map[row.variantSku.toUpperCase()] = row;
    }

    // Product-level tracked items are looked up by the base SKU (see getCatalogInventorySku).
    if (row.inventoryTracking === 'product' && row.baseSku) {
      map[String(row.baseSku).toUpperCase()] = row;
    }
  });

  return map;
}

function buildCatalogInventoryKey(items: readonly CatalogInventoryLookup[]): string {
  return [
    ...new Set(
      items
        .filter(({ productId, variantId }) => Number(productId) > 0 && Number(variantId) > 0)
        .map(({ productId, variantId }) => `${Number(productId)}:${Number(variantId)}`),
    ),
  ]
    .sort()
    .join('|');
}

interface UseCatalogInventoryBySkuOptions {
  isActive: boolean;
  enabled: boolean;
  items: CatalogInventoryLookup[];
}

export function useCatalogInventoryBySku({
  isActive,
  enabled,
  items,
}: UseCatalogInventoryBySkuOptions): Record<string, CatalogQuickVariantSku> {
  const [variantInfoList, setVariantInfoList] = useState<CatalogQuickVariantSku[]>([]);
  const inventoryKey = buildCatalogInventoryKey(items);

  useEffect(() => {
    setVariantInfoList([]);

    if (!isActive || !enabled || !inventoryKey) {
      return () => {};
    }

    let cancelled = false;
    const lookups = inventoryKey.split('|').map((pair) => {
      const [productId, variantId] = pair.split(':');

      return { productId, variantId };
    });

    const fetchVariantInfo = async () => {
      try {
        const nextVariantInfoList = await getCatalogInventoryByVariants(lookups);

        if (!cancelled) {
          setVariantInfoList(nextVariantInfoList);
        }
      } catch {
        if (!cancelled) {
          setVariantInfoList([]);
        }
      }
    };

    fetchVariantInfo();

    return () => {
      cancelled = true;
    };
  }, [isActive, enabled, inventoryKey]);

  return useMemo(() => buildInventoryBySkuMap(variantInfoList), [variantInfoList]);
}
