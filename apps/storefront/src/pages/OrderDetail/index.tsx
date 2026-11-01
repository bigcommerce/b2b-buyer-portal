import { useCallback, useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowBackIosNew, InfoOutlined } from '@mui/icons-material';
import { Box, Grid, Stack, Typography } from '@mui/material';

import { b3HexToRgb, getContrastColor } from '@/components/outSideComponents/utils/b3CustomStyles';
import B3Spin from '@/components/spin/B3Spin';
import { useBackorderStorefrontMessaging } from '@/hooks/useBackorderStorefrontMessaging';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMobile } from '@/hooks/useMobile';
import { useB3Lang } from '@/lib/lang';
import { CustomStyleContext } from '@/shared/customStyleButton';
import { GlobalContext } from '@/shared/global';
import {
  getB2BAddressConfig,
  getB2BOrderDetails,
  getBCOrderDetails,
  getBcOrderStatusType,
  getOrderStatusType,
} from '@/shared/service/b2b';
import type { Order as UnifiedOrder } from '@/shared/service/bc/graphql/orders';
import { getOrderBackorderHistory, getOrderDetail } from '@/shared/service/bc/graphql/orders';
import { isB2BUserSelector, useAppSelector } from '@/store';
import { AddressConfigItem, CustomerRole, OrderProductItem, OrderStatusItem } from '@/types';
import b2bLogger from '@/utils/b3Logger';
import { snackbar } from '@/utils/b3Tip';

import OrderStatus from '../order/components/OrderStatus';
import { orderStatusTranslationVariables } from '../order/shared/getOrderStatus';
import { useOrderStatuses } from '../order/useOrderStatuses';

import { DetailPagination } from './components/DetailPagination';
import { OrderAction } from './components/OrderAction';
import { OrderBilling } from './components/OrderBilling';
import { OrderHistory } from './components/OrderHistory';
import { OrderShipping } from './components/OrderShipping';
import { OrderDetailsContext, OrderDetailsProvider } from './context/OrderDetailsContext';
import { applyOrderBackorderHistory } from './shared/applyOrderBackorderHistory';
import convertB2BOrderDetails from './shared/B2BOrderData';
import { convertOrderDetail } from './shared/convertOrderDetail';

interface LocationState {
  isCompanyOrder: boolean;
}

function OrderDetail() {
  const isB2BUser = useAppSelector(isB2BUserSelector);
  const role = useAppSelector(({ company }) => company.customer.role);
  const isAgenting = useAppSelector(({ b2bFeatures }) => b2bFeatures.masqueradeCompany.isAgenting);

  const companyInfoId = useAppSelector(({ company }) => company.companyInfo.id);
  const { selectCompanyHierarchyId } = useAppSelector(
    ({ company }) => company.companyHierarchyInfo,
  );
  const salesRepCompanyId = useAppSelector(({ b2bFeatures }) => b2bFeatures.masqueradeCompany.id);
  const companyId =
    role === CustomerRole.SUPER_ADMIN && isAgenting
      ? Number(salesRepCompanyId)
      : Number(companyInfoId);
  const currentCompanyId = Number(selectCompanyHierarchyId) || companyId;

  const params = useParams();

  const navigate = useNavigate();

  const b3Lang = useB3Lang();

  const isUnifiedOrders = useFeatureFlag('B2B-4613.buyer_portal_unified_sf_gql_orders');
  const isTranslatedOrderStatuses = useFeatureFlag(
    'LOCAL-3680.B2B_display_translated_order_statuses',
  );
  const { orderStatuses: translatedOrderStatuses } = useOrderStatuses(isTranslatedOrderStatuses);
  const { isBackorderEnabled } = useBackorderStorefrontMessaging();

  const {
    state: { addressConfig },
    dispatch: globalDispatch,
  } = useContext(GlobalContext);

  const {
    state: { poNumber, status = '', customStatus, orderSummary, orderStatus = [], digitalProducts },
    state: detailsData,
    dispatch,
  } = useContext(OrderDetailsContext);

  const {
    state: {
      portalStyle: { backgroundColor = '#FEF9F5' },
    },
  } = useContext(CustomStyleContext);

  const customColor = getContrastColor(backgroundColor);

  const location = useLocation();

  const [isMobile] = useMobile();
  const [preOrderId, setPreOrderId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [isRequestLoading, setIsRequestLoading] = useState(false);
  const [isCurrentCompany, setIsCurrentCompany] = useState(true);
  const [unifiedOrder, setUnifiedOrder] = useState<UnifiedOrder | null>(null);

  useEffect(() => {
    setOrderId(params.id || '');
  }, [params]);

  const goToOrders = () => {
    navigate((location.state as LocationState).isCompanyOrder ? '/company-orders' : '/orders');
  };

  useEffect(() => {
    if (isUnifiedOrders || !orderId) {
      return undefined;
    }

    let isCurrentRequest = true;

    const fetchLegacyOrderDetails = async () => {
      const id = parseInt(orderId, 10);
      if (!id) {
        return;
      }

      setIsRequestLoading(true);

      try {
        const order = isB2BUser ? await getB2BOrderDetails(id) : await getBCOrderDetails(id);

        if (order && isCurrentRequest) {
          const { products, companyInfo } = order;

          const newOrder = {
            ...order,
            products: products.map((item: OrderProductItem) => {
              return {
                ...item,
                imageUrl: item?.variantImageUrl || item.imageUrl,
              };
            }),
          };

          setIsCurrentCompany(Number(companyInfo.companyId) === Number(currentCompanyId));

          const data = convertB2BOrderDetails(newOrder, b3Lang);

          let payload: ReturnType<typeof applyOrderBackorderHistory> = {
            ...data,
            shippingExpectationMessage: undefined,
          };
          if (isBackorderEnabled) {
            try {
              const backorderHistory = await getOrderBackorderHistory({ entityId: id });
              payload = applyOrderBackorderHistory(data, backorderHistory);
            } catch (err) {
              b2bLogger.error(err);
            }
          }

          if (isCurrentRequest) {
            dispatch({
              type: 'all',
              payload,
            });
            setPreOrderId(orderId);
          }
        }
      } catch (err) {
        if (err === 'order does not exist' && isCurrentRequest) {
          setTimeout(() => {
            window.location.hash = `/orderDetail/${preOrderId}`;
          }, 1000);
        }
      } finally {
        if (isCurrentRequest) {
          setIsRequestLoading(false);
        }
      }
    };

    fetchLegacyOrderDetails();

    return () => {
      isCurrentRequest = false;
    };
    // dispatch is stable and b3Lang has rendering errors, so both are omitted.
    // preOrderId is only read in the failed-navigation fallback; including it would
    // re-run this effect after setPreOrderId on a successful load, refetching the order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isB2BUser,
    isUnifiedOrders,
    orderId,
    selectCompanyHierarchyId,
    currentCompanyId,
    isBackorderEnabled,
  ]);

  useEffect(() => {
    if (!isUnifiedOrders || !orderId) {
      setUnifiedOrder(null);
      return undefined;
    }

    let isCurrentRequest = true;
    let redirectTimer: ReturnType<typeof setTimeout> | undefined;

    const fetchUnifiedOrderDetails = async () => {
      const id = parseInt(orderId, 10);
      setUnifiedOrder(null);

      if (!id) {
        return;
      }

      setIsRequestLoading(true);

      try {
        const response = await getOrderDetail({ entityId: id });
        const order = response.data?.site?.order;

        if (order && isCurrentRequest) {
          setUnifiedOrder(order);
          setPreOrderId(orderId);
        } else if (!order && isCurrentRequest) {
          snackbar.error('order does not exist');
          if (preOrderId) {
            redirectTimer = setTimeout(() => {
              window.location.hash = `/orderDetail/${preOrderId}`;
            }, 1000);
          }
        }
      } catch (err) {
        if (err === 'order does not exist' && isCurrentRequest) {
          redirectTimer = setTimeout(() => {
            window.location.hash = `/orderDetail/${preOrderId}`;
          }, 1000);
        }
      } finally {
        if (isCurrentRequest) {
          setIsRequestLoading(false);
        }
      }
    };

    fetchUnifiedOrderDetails();

    return () => {
      isCurrentRequest = false;
      clearTimeout(redirectTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- preOrderId is only used for failed navigation fallback
  }, [isUnifiedOrders, orderId]);

  useEffect(() => {
    if (!isUnifiedOrders || !unifiedOrder) {
      return;
    }

    dispatch({
      type: 'all',
      payload: convertOrderDetail(unifiedOrder, b3Lang),
    });

    // BC omits `company` on Order — no cross-company check. B2B: compare order company to viewer context.
    setIsCurrentCompany(
      unifiedOrder.company
        ? Number(unifiedOrder.company.entityId) === Number(currentCompanyId)
        : true,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dispatch stable and b3Lang has rendering errors
  }, [isUnifiedOrders, unifiedOrder, currentCompanyId]);

  useEffect(() => {
    if (!isTranslatedOrderStatuses) {
      return;
    }

    dispatch({
      type: 'statusType',
      payload: {
        orderStatus: translatedOrderStatuses,
      },
    });
  }, [dispatch, isTranslatedOrderStatuses, translatedOrderStatuses]);

  useEffect(() => {
    if (!orderId || isTranslatedOrderStatuses) {
      return;
    }

    const fetchOrderStatusTypes = async () => {
      const orderStatus = isB2BUser ? await getOrderStatusType() : await getBcOrderStatusType();

      dispatch({
        type: 'statusType',
        payload: {
          orderStatus,
        },
      });
    };

    fetchOrderStatusTypes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isB2BUser, isTranslatedOrderStatuses, orderId]);

  const handlePageChange = useCallback((nextOrderId: string | number) => {
    setOrderId(nextOrderId.toString());
  }, []);

  useEffect(() => {
    const getAddressLabelPermission = async () => {
      try {
        let configList = addressConfig;
        if (!configList) {
          const { addressConfig: newConfig } = await getB2BAddressConfig();
          configList = newConfig;

          globalDispatch({
            type: 'common',
            payload: {
              addressConfig: configList,
            },
          });
        }

        const permission =
          (configList || []).find((config: AddressConfigItem) => config.key === 'address_label')
            ?.isEnabled === '1';
        dispatch({
          type: 'addressLabel',
          payload: {
            addressLabelPermission: permission,
          },
        });
      } catch (error) {
        b2bLogger.error(error);
      }
    };
    getAddressLabelPermission();
    // disabling as we only need to run this once and values at starting render are good enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getOrderStatusLabel = (status: string) => {
    const currentOrderStatus = orderStatus.find(
      (item: OrderStatusItem) => item.systemLabel === status,
    );
    let activeStatusLabel = currentOrderStatus?.customLabel || customStatus;
    if (currentOrderStatus && !isTranslatedOrderStatuses) {
      const optionLabel = orderStatusTranslationVariables[currentOrderStatus.systemLabel];
      activeStatusLabel =
        optionLabel && b3Lang(optionLabel) !== currentOrderStatus.systemLabel
          ? b3Lang(optionLabel)
          : activeStatusLabel;
    }
    return activeStatusLabel;
  };

  return (
    <B3Spin isSpinning={isRequestLoading} background="rgba(255,255,255,0.2)">
      <Box
        sx={{
          overflow: 'auto',
          flex: 1,
        }}
      >
        <Box
          sx={{
            marginBottom: '10px',
            width: 'fit-content',
          }}
        >
          <Box
            sx={{
              color: 'primary.main',
              cursor: 'pointer',
              fontSize: '14px',
              display: 'flex',
              alignItems: 'center',
            }}
            onClick={goToOrders}
          >
            {location.state !== null ? (
              <>
                <ArrowBackIosNew
                  sx={{
                    fontSize: '13px',
                    margin: '0 8px',
                  }}
                />
                <span>{b3Lang('orderDetail.backToOrders')}</span>
              </>
            ) : (
              ''
            )}
          </Box>
        </Box>

        <Grid container spacing={2}>
          <Grid
            item
            xs={isMobile ? 12 : 8}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: '15px',
              order: isMobile ? 1 : 0,
            }}
          >
            <Typography
              variant="h4"
              sx={{
                color: b3HexToRgb(customColor, 0.87) || '#263238',
              }}
            >
              {b3Lang('orderDetail.orderId', { orderId })}
              {b3Lang('orderDetail.purchaseOrderNumber', {
                purchaseOrderNumber: poNumber ?? '',
              })}
            </Typography>
            <OrderStatus code={status} text={getOrderStatusLabel(status)} />
          </Grid>
          <Grid
            container
            item
            xs={isMobile ? 12 : 4}
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
            }}
          >
            {location?.state && !isUnifiedOrders && (
              <DetailPagination onChange={handlePageChange} color={customColor} />
            )}
          </Grid>
        </Grid>
        {orderId && !isCurrentCompany ? (
          <Box
            sx={{
              marginTop: '24px',
              height: '48px',
              padding: '6px 16px',
              borderRadius: '4px',
              backgroundColor: '#0288D1',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <InfoOutlined
              color="primary"
              sx={{
                color: '#FFFFFF',
              }}
            />
            <Typography
              sx={{
                color: '#FFFFFF',
                marginLeft: '8px',
                fontSize: '14px',
              }}
            >
              {b3Lang('orderDetail.anotherCompany.tips')}
            </Typography>
          </Box>
        ) : null}

        <Grid
          container
          spacing={2}
          sx={{
            marginTop: '0',
            overflow: 'auto',
            flexWrap: isMobile ? 'wrap' : 'nowrap',
            paddingBottom: '20px',
          }}
        >
          <Grid
            item
            sx={
              isMobile
                ? {
                    flexBasis: '100%',
                  }
                : {
                    flexBasis: '690px',
                    flexGrow: 1,
                  }
            }
          >
            <Stack spacing={3}>
              <OrderShipping isCurrentCompany={isCurrentCompany} />
              {/* Digital Order Display */}
              {!!digitalProducts?.length && <OrderBilling isCurrentCompany={isCurrentCompany} />}
              <OrderHistory />
            </Stack>
          </Grid>
          <Grid
            item
            sx={
              isMobile
                ? {
                    flexBasis: '100%',
                  }
                : {
                    flexBasis: '340px',
                  }
            }
          >
            {JSON.stringify(orderSummary) === '{}' ? null : (
              <OrderAction detailsData={detailsData} isCurrentCompany={isCurrentCompany} />
            )}
          </Grid>
        </Grid>
      </Box>
    </B3Spin>
  );
}

function OrderDetailsContent() {
  return (
    <OrderDetailsProvider>
      <OrderDetail />
    </OrderDetailsProvider>
  );
}

export default OrderDetailsContent;
