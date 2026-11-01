import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box } from '@mui/material';
import { useQuery } from '@tanstack/react-query';

import B3Filter from '@/components/filter/B3Filter';
import B3Spin from '@/components/spin/B3Spin';
import { B2BAutoCompleteCheckbox } from '@/components/ui/B2BAutoCompleteCheckbox';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMobile } from '@/hooks/useMobile';
import { useB3Lang } from '@/lib/lang';
import { PageInfo } from '@/shared/service/bc/graphql/base';
import {
  CompanyOrdersFiltersInput,
  getCompanyOrders,
  getCustomerOrders,
  OrdersFiltersInput,
  OrdersSortInput,
} from '@/shared/service/bc/graphql/orders';
import { isB2BUserSelector, useAppSelector } from '@/store';
import { CustomerRole } from '@/types';
import { currencyFormat, ordersCurrencyFormat } from '@/utils/b3CurrencyFormat';
import { displayFormat } from '@/utils/b3DateFormat';

import { type CursorLocationState } from '../OrderDetail/components/CursorDetailPagination';

import OrderStatus from './components/OrderStatus';
import { B3Table, PossibleNodeWrapper, TableColumnItem } from './table/B3Table';
import {
  adaptCompanyUnifiedToLegacyFilterParams,
  adaptUnifiedToLegacyFilterParams,
} from './adaptUnifiedToLegacyFilterParams';
import {
  type CreatedByUsersData,
  FilterSearchProps,
  getFilterMoreData,
  getOrderStatusText,
  translateFilterMoreData,
} from './config';
import { type ListItem, mapSfGqlOrderToListItem } from './mapSfGqlOrderToListItem';
import { OrderItemCard } from './OrderItemCard';
import {
  getB2BAllOrders,
  getBCAllOrders,
  getBcOrderStatusType,
  getCreatedByUserForOrders,
  getOrderStatusType,
} from './orders';
import { toISODateRangeFilters } from './unifiedApiFiltersHelper';
import { useCompanyOrdersState } from './useCompanyOrdersState';
import { useCustomerOrdersState } from './useCustomerOrdersState';
import { useLegacyOrdersFilterState } from './useLegacyOrdersFilterState';
import { useOrderStatuses } from './useOrderStatuses';

interface OrderProps {
  isCompanyOrder?: boolean;
}

function useData() {
  const isB2BUser = useAppSelector(isB2BUserSelector);
  const companyB2BId = useAppSelector(({ company }) => company.companyInfo.id);
  const role = useAppSelector(({ company }) => company.customer.role);
  const salesRepCompanyId = useAppSelector(({ b2bFeatures }) => b2bFeatures.masqueradeCompany.id);
  const isAgenting = useAppSelector(({ b2bFeatures }) => b2bFeatures.masqueradeCompany.isAgenting);

  const { order: orderSubViewPermission } = useAppSelector(
    ({ company }) => company.pagesSubsidiariesPermission,
  );

  const { selectCompanyHierarchyId, isEnabledCompanyHierarchy } = useAppSelector(
    ({ company }) => company.companyHierarchyInfo,
  );

  const currentCompanyId =
    Number(role) === CustomerRole.SUPER_ADMIN && isAgenting
      ? Number(salesRepCompanyId)
      : Number(companyB2BId);

  const companyId = companyB2BId || salesRepCompanyId;

  return {
    role,
    isAgenting,
    isB2BUser,
    isEnabledCompanyHierarchy: isEnabledCompanyHierarchy && orderSubViewPermission,
    selectedCompanyId: Number(selectCompanyHierarchyId) || currentCompanyId,
    companyId,
  };
}

const getEmail = (haystack: string = '') => {
  const getEmailReg = /\((.+)\)/g;
  const emailRegArr = getEmailReg.exec(haystack);

  return emailRegArr?.length ? emailRegArr[1] : '';
};

const getName = (haystack: string = '') => {
  const getCreatedByReg = /^[^(]+/;
  const createdByUserRegArr = getCreatedByReg.exec(haystack);
  return createdByUserRegArr?.length ? createdByUserRegArr[0].trim() : '';
};

function Order({ isCompanyOrder = false }: OrderProps) {
  const b3Lang = useB3Lang();
  const [isMobile] = useMobile();
  const isUnifiedOrders = useFeatureFlag('B2B-4613.buyer_portal_unified_sf_gql_orders');
  const { role, isAgenting, companyId, isB2BUser, isEnabledCompanyHierarchy, selectedCompanyId } =
    useData();

  const [legacyPagination, setLegacyPagination] = useState({ offset: 0, first: 10 });

  const [allTotal, setAllTotal] = useState(0);
  const [filterMoreInfo, setFilterMoreInfo] = useState<Array<any>>([]);
  const [getOrderStatuses, setOrderStatuses] = useState<Array<any>>([]);
  const [legacyPlacedByUsers, setLegacyPlacedByUsers] = useState<
    Array<{ firstName: string; lastName: string; email: string; entityId?: number }>
  >([]);
  const storeOffsetSeconds = useAppSelector(({ storeInfo }) => storeInfo.timeFormat.offset);
  const isTranslatedOrderStatuses = useFeatureFlag(
    'LOCAL-3680.B2B_display_translated_order_statuses',
  );
  const {
    orderStatuses: translatedOrderStatuses,
    isError: isTranslatedOrderStatusesError,
    isLoading: isTranslatedOrderStatusesLoading,
  } = useOrderStatuses(isTranslatedOrderStatuses && role !== CustomerRole.GUEST);
  const orderStatuses = isTranslatedOrderStatuses ? translatedOrderStatuses : getOrderStatuses;
  const isUnifiedCustomerPath = isUnifiedOrders && !isCompanyOrder;
  const isUnifiedCompanyPath = isUnifiedOrders && isCompanyOrder;

  const legacyFilterState = useLegacyOrdersFilterState({
    isB2BUser,
    isCompanyOrder,
    selectedCompanyId,
    orderStatuses,
  });
  const customerFilterState = useCustomerOrdersState({
    orderStatuses,
    selectedCompanyId,
  });
  const companyFilterState = useCompanyOrdersState({
    selectedCompanyId,
    orderStatuses,
    isEnabled: isUnifiedCompanyPath && role !== CustomerRole.GUEST,
    externalPlacedByUsers: legacyPlacedByUsers,
  });

  const getActiveFilterState = () => {
    if (isUnifiedCompanyPath) return companyFilterState;
    if (isUnifiedCustomerPath) return customerFilterState;
    return legacyFilterState;
  };

  const activeFilterState = getActiveFilterState();
  const { activeSort, handleSetOrderBy } = activeFilterState;

  const { handleFilterChange } = activeFilterState;

  const getSearchAndCompanyFilterState = () => {
    if (isUnifiedCompanyPath) return companyFilterState;
    if (isUnifiedCustomerPath) return customerFilterState;
    return legacyFilterState;
  };

  const { handleSearchChange, handleCompanyIdsChange } = getSearchAndCompanyFilterState();

  const { filterData, orderBy } = useMemo(() => {
    if (isUnifiedCompanyPath) {
      return adaptCompanyUnifiedToLegacyFilterParams({
        filters: companyFilterState.filters,
        activeSort: companyFilterState.activeSort,
      });
    }
    if (isUnifiedCustomerPath) {
      return adaptUnifiedToLegacyFilterParams({
        filters: customerFilterState.filters,
        activeSort: customerFilterState.activeSort,
        isB2BUser,
        selectedCompanyIds: customerFilterState.selectedCompanyIds,
        selectedCompanyId,
      });
    }
    return { filterData: legacyFilterState.filterData, orderBy: legacyFilterState.orderBy };
  }, [
    isUnifiedCompanyPath,
    isUnifiedCustomerPath,
    companyFilterState.filters,
    companyFilterState.activeSort,
    customerFilterState.filters,
    customerFilterState.activeSort,
    customerFilterState.selectedCompanyIds,
    isB2BUser,
    selectedCompanyId,
    legacyFilterState.filterData,
    legacyFilterState.orderBy,
  ]);

  const orderStatusesRef = useRef<Array<any>>([]);

  useEffect(() => {
    // TODO: Guest customer should not be able to see the order list
    if (
      role === CustomerRole.GUEST ||
      (isTranslatedOrderStatuses && isTranslatedOrderStatusesLoading)
    ) {
      return undefined;
    }

    let isCancelled = false;

    const initFilter = async () => {
      if (isTranslatedOrderStatuses && isTranslatedOrderStatusesError) {
        setFilterMoreInfo([]);
        return;
      }

      let createdByUsers: CreatedByUsersData = {};
      if (isB2BUser && isCompanyOrder) {
        createdByUsers = await getCreatedByUserForOrders(Number(companyId));
        if (isCancelled) return;
        setLegacyPlacedByUsers(createdByUsers?.createdByUser?.results ?? []);
      }

      if (!isTranslatedOrderStatuses && !orderStatusesRef.current.length) {
        const statuses = isB2BUser ? await getOrderStatusType() : await getBcOrderStatusType();
        if (isCancelled) return;
        orderStatusesRef.current = statuses;
        setOrderStatuses(statuses);
      }

      setFilterMoreInfo(
        translateFilterMoreData(
          getFilterMoreData(
            isB2BUser,
            role,
            isCompanyOrder,
            isAgenting,
            createdByUsers,
            isTranslatedOrderStatuses ? translatedOrderStatuses : orderStatusesRef.current,
          ),
          b3Lang,
          { translateOrderStatuses: !isTranslatedOrderStatuses },
        ),
      );
    };

    initFilter();

    return () => {
      isCancelled = true;
    };
  }, [
    b3Lang,
    companyId,
    isAgenting,
    isB2BUser,
    isCompanyOrder,
    isTranslatedOrderStatuses,
    isTranslatedOrderStatusesError,
    isTranslatedOrderStatusesLoading,
    role,
    translatedOrderStatuses,
  ]);

  const fetchUnifiedOrders = async (args: {
    first?: number;
    after?: string;
    last?: number;
    before?: string;
    filters: OrdersFiltersInput;
    sortBy?: string;
  }): Promise<{
    edges: ListItem[];
    totalCount: number;
    pageInfo: PageInfo | null;
  }> => {
    const result = await getCustomerOrders(args);
    const orders = result.data?.customer?.orders;
    const edges = (orders?.edges || []).map((edge) =>
      mapSfGqlOrderToListItem(edge.node, edge.cursor),
    );
    const pageInfo = orders?.pageInfo ?? null;

    return { edges, totalCount: -1, pageInfo };
  };

  const fetchUnifiedCompanyOrders = async (args: {
    first?: number;
    after?: string;
    last?: number;
    before?: string;
    filters: CompanyOrdersFiltersInput;
    sortBy: OrdersSortInput;
  }): Promise<{
    edges: ListItem[];
    totalCount: number;
    pageInfo: PageInfo | null;
  }> => {
    const result = await getCompanyOrders(args);
    const orders = result.data?.customer?.activeCompany?.orders;
    const edges = (orders?.edges || []).map((edge) =>
      mapSfGqlOrderToListItem(edge.node, edge.cursor),
    );
    const pageInfo = orders?.pageInfo ?? null;
    const totalCount = orders?.collectionInfo?.totalItems ?? -1;

    return { edges, totalCount, pageInfo };
  };

  const fetchLegacyOrders = async ({
    createdBy,
    ...params
  }: Partial<FilterSearchProps>): Promise<{ edges: ListItem[]; totalCount: number }> => {
    const { edges = [], totalCount } = isB2BUser
      ? await getB2BAllOrders({
          ...params,
          email: getEmail(createdBy),
          createdBy: getName(createdBy),
        })
      : await getBCAllOrders(params);

    setAllTotal(totalCount);

    return {
      edges: edges.map((row: PossibleNodeWrapper<object>) => ('node' in row ? row.node : row)),
      totalCount,
    };
  };

  const navigate = useNavigate();

  const legacyGoToDetail = (item: ListItem, index: number) => {
    navigate(`/orderDetail/${item.orderId}`, {
      state: {
        currentIndex: index,
        searchParams: {
          ...filterData,
          orderBy,
        },
        totalCount: allTotal,
        isCompanyOrder,
        beginDateAt: filterData?.beginDateAt,
        endDateAt: filterData?.endDateAt,
      },
    });
  };

  const goToDetail = (item: ListItem, items: ListItem[]) => {
    const activeFilterState = isUnifiedCompanyPath ? companyFilterState : customerFilterState;
    const orders = items.map(({ orderId, cursor }) => ({ orderId, cursor: cursor || '' }));
    const currentIndex = orders.findIndex((o) => o.orderId === item.orderId);

    navigate(`/orderDetail/${item.orderId}`, {
      state: {
        isCompanyOrder,
        currentIndex: currentIndex >= 0 ? currentIndex : 0,
        orders: currentIndex >= 0 ? orders : [],
        pageInfo: {
          hasNextPage: activeFilterState.pageInfo?.hasNextPage ?? false,
          hasPreviousPage: activeFilterState.pageInfo?.hasPreviousPage ?? false,
        },
        filters: activeFilterState.filters,
        sortBy: activeFilterState.sortBy,
        pageSize: activeFilterState.pageSize,
      } satisfies CursorLocationState,
    });
  };

  const isSuperAdminNotAgenting = Number(role) === CustomerRole.SUPER_ADMIN && !isAgenting;

  const columnItems: TableColumnItem<ListItem>[] = useMemo(
    () => [
      {
        key: 'orderId',
        title: b3Lang('orders.order'),
        width: '10%',
        isSortable: true,
        render: ({ orderId }) => orderId,
      },
      {
        key: 'companyName',
        title: b3Lang('orders.company'),
        width: '10%',
        isSortable: false,
        render: ({ companyInfo }) => {
          return <Box>{companyInfo?.companyName || '–'}</Box>;
        },
        hidden: !isB2BUser,
      },
      {
        key: 'poNumber',
        title: b3Lang('orders.poReference'),
        render: ({ poNumber }) => <Box>{poNumber || '–'}</Box>,
        width: '10%',
        isSortable: true,
      },
      {
        key: 'totalIncTax',
        title: b3Lang('orders.grandTotal'),
        render: ({ money, totalIncTax, formattedTotalIncTax }) => {
          if (formattedTotalIncTax) return formattedTotalIncTax;
          return money
            ? ordersCurrencyFormat(JSON.parse(JSON.parse(money)), totalIncTax)
            : currencyFormat(totalIncTax);
        },
        align: 'right',
        width: '8%',
        isSortable: true,
      },
      {
        key: 'status',
        title: b3Lang('orders.orderStatus'),
        render: ({ status, statusText }) => <OrderStatus text={statusText} code={status} />,
        width: '10%',
        isSortable: true,
      },
      {
        key: 'placedBy',
        title: b3Lang('orders.placedBy'),
        render: ({ firstName, lastName }) => `${firstName} ${lastName}`,
        width: '10%',
        isSortable: true,
        hidden: !isB2BUser || isSuperAdminNotAgenting || !isCompanyOrder,
      },
      {
        key: 'createdAt',
        title: b3Lang('orders.createdOn'),
        render: ({ createdAt }) => `${displayFormat(Number(createdAt))}`,
        width: '10%',
        isSortable: true,
      },
    ],
    [b3Lang, isB2BUser, isSuperAdminNotAgenting, isCompanyOrder],
  );

  const unifiedState = isUnifiedCompanyPath ? companyFilterState : customerFilterState;

  // Fall back to legacy GetAllOrders when SF GQL doesn't support the requested operation.
  const sfGqlCompanySortKeys = new Set(['orderId', 'createdAt']);
  const companyNeedsSearch = isUnifiedCompanyPath && !!companyFilterState.filters.search;
  const companyNeedsSort = isUnifiedCompanyPath && !sfGqlCompanySortKeys.has(activeSort.key);
  const companyNeedsPlacedBy = isUnifiedCompanyPath && !!companyFilterState.filters.placedByLabel;
  const companyNeedsAllHierarchy =
    isUnifiedCompanyPath && isEnabledCompanyHierarchy && !companyFilterState.filters.companyIds;
  // B2B My Orders always uses legacy — SF GQL customer.orders has no companyIds
  // filter, so it returns orders without company association. Only B2C stays on SF GQL.
  const customerNeedsCompanyScope = isUnifiedCustomerPath && isB2BUser;
  const customerNeedsSearch = isUnifiedCustomerPath && !!customerFilterState.filters.search;
  const customerNeedsSort =
    isUnifiedCustomerPath && (activeSort.key !== 'orderId' || activeSort.dir !== 'desc');
  const needsLegacyFallback =
    isUnifiedOrders &&
    (companyNeedsSearch ||
      companyNeedsSort ||
      companyNeedsPlacedBy ||
      companyNeedsAllHierarchy ||
      customerNeedsCompanyScope ||
      customerNeedsSearch ||
      customerNeedsSort);

  useEffect(() => {
    if (needsLegacyFallback) {
      setLegacyPagination((prev) => {
        const first = unifiedState.pageSize;
        if (prev.offset === 0 && prev.first === first) return prev;
        return { offset: 0, first };
      });
    }
  }, [needsLegacyFallback, filterData, orderBy, unifiedState.pageSize]);

  const getQueryKey = () => {
    if (needsLegacyFallback) {
      return ['orderList:legacyFallback', filterData, legacyPagination, orderBy];
    }
    if (isUnifiedCompanyPath) {
      return [
        'orderList:unifiedCompany',
        companyFilterState.filters,
        companyFilterState.sortBy,
        companyFilterState.paginationVariables,
        storeOffsetSeconds,
      ];
    }
    if (isUnifiedCustomerPath) {
      return [
        'orderList:unified',
        customerFilterState.filters,
        customerFilterState.sortBy,
        customerFilterState.paginationVariables,
        storeOffsetSeconds,
      ];
    }
    return ['orderList:legacy', filterData, legacyPagination, orderBy];
  };

  const getQueryFn = () => {
    if (needsLegacyFallback) {
      return fetchLegacyOrders({ ...filterData, ...legacyPagination, orderBy });
    }
    if (isUnifiedCompanyPath) {
      return fetchUnifiedCompanyOrders({
        ...companyFilterState.paginationVariables,
        filters: toISODateRangeFilters(companyFilterState.filters, storeOffsetSeconds),
        sortBy: companyFilterState.sortBy,
      });
    }
    if (isUnifiedCustomerPath) {
      return fetchUnifiedOrders({
        ...customerFilterState.paginationVariables,
        filters: toISODateRangeFilters(customerFilterState.filters, storeOffsetSeconds),
      });
    }
    return fetchLegacyOrders({ ...filterData, ...legacyPagination, orderBy });
  };

  const { data, isFetching, dataUpdatedAt } = useQuery({
    queryKey: getQueryKey(),
    enabled: isUnifiedOrders || Boolean(filterData),
    queryFn: getQueryFn,
  });

  useEffect(() => {
    if (!data || !isUnifiedOrders) return;
    const pageInfo = 'pageInfo' in data ? (data as { pageInfo: PageInfo | null }).pageInfo : null;
    if (pageInfo) unifiedState.updatePageInfo(pageInfo);
    if (isUnifiedCompanyPath && 'totalCount' in data && typeof data.totalCount === 'number') {
      unifiedState.updateTotalCount(data.totalCount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataUpdatedAt, isUnifiedOrders]);

  const listItems = useMemo(
    () =>
      (data?.edges ?? []).map((edge) => ({
        ...edge,
        statusText: getOrderStatusText(edge.status, orderStatuses),
      })),
    [data?.edges, orderStatuses],
  );

  const navigateToOrderDetail =
    isUnifiedOrders && !needsLegacyFallback
      ? (item: ListItem) => goToDetail(item, listItems)
      : legacyGoToDetail;

  const filterMoreInfoWithoutInertCompanyControl = filterMoreInfo.filter(
    (item) => item.name !== 'company',
  );

  return (
    <B3Spin isSpinning={isFetching}>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          width: '100%',
        }}
      >
        <Box
          sx={{
            width: isMobile ? '100%' : 'auto',
            display: 'flex',
            justifyContent: 'flex-start',
            alignItems: isMobile ? 'flex-start' : 'center',
            flexDirection: isMobile ? 'column' : 'row',

            '& > div': {
              width: isMobile ? '100%' : 'auto',
            },
          }}
        >
          {isEnabledCompanyHierarchy && (
            <Box sx={{ mr: isMobile ? 0 : '10px', mb: '30px' }}>
              <B2BAutoCompleteCheckbox handleChangeCompanyIds={handleCompanyIdsChange} />
            </Box>
          )}
          <B3Filter
            filterMoreInfo={
              isUnifiedCustomerPath ? filterMoreInfoWithoutInertCompanyControl : filterMoreInfo
            }
            startPicker={{
              isEnabled: true,
              label: b3Lang('orders.from'),
              defaultValue: filterData?.beginDateAt || null,
              pickerKey: 'start',
            }}
            endPicker={{
              isEnabled: true,
              label: b3Lang('orders.to'),
              defaultValue: filterData?.endDateAt || null,
              pickerKey: 'end',
            }}
            handleChange={handleSearchChange}
            handleFilterChange={handleFilterChange}
            pcTotalWidth="100%"
            pcContainerWidth="100%"
            pcSearchContainerWidth="100%"
          />
        </Box>

        <B3Table
          columnItems={columnItems}
          listItems={listItems}
          pagination={
            isUnifiedOrders && !needsLegacyFallback
              ? unifiedState.b3TablePaginationProps.pagination
              : { ...legacyPagination, count: data?.totalCount || 0 }
          }
          cursorPageInfo={
            isUnifiedOrders && !needsLegacyFallback
              ? unifiedState.b3TablePaginationProps.cursorPageInfo
              : undefined
          }
          onPaginationChange={
            isUnifiedOrders && !needsLegacyFallback
              ? unifiedState.b3TablePaginationProps.onPaginationChange
              : setLegacyPagination
          }
          isInfiniteScroll={isMobile}
          renderItem={(row, index) => (
            <OrderItemCard
              key={row.orderId}
              goToDetail={() => navigateToOrderDetail(row, index)}
              item={row}
            />
          )}
          onClickRow={navigateToOrderDetail}
          sortDirection={activeSort.dir}
          sortByFn={handleSetOrderBy}
          orderBy={activeSort.key}
        />
      </Box>
    </B3Spin>
  );
}

export default Order;
