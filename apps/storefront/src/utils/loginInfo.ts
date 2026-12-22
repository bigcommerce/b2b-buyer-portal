import {
  b2bAuthorization,
  endUserMasqueradingCompany,
  getAgentInfo,
  getB2BCompanyUserInfo,
  getB2BToken,
  getBCGraphqlToken,
  getCompanySubsidiaries,
  getUserCompany,
  getUserMasqueradingCompany,
} from '@/shared/service/b2b';
import { getCurrentCustomerJWT, getCustomerInfo } from '@/shared/service/bc';
import { getAppClientId } from '@/shared/service/request/base';
import {
  clearMasqueradeCompany,
  MasqueradeCompany,
  setMasqueradeCompany,
  setQuoteUserId,
  store,
} from '@/store';
import {
  clearCompanySlice,
  setB2BToken,
  setBcGraphQLToken,
  setCompanyHierarchyInfoModules,
  setCompanyInfo,
  setCompanyStatus,
  setCurrentCustomerJWT,
  setCustomerInfo,
  setLoginType,
  setPermissionModules,
} from '@/store/slices/company';
import { resetDraftQuoteInfo, resetDraftQuoteList } from '@/store/slices/quoteInfo';
import { CompanyStatus, CustomerRole, CustomerRoleName, LoginTypes, UserTypes } from '@/types';

import b2bLogger from './b3Logger';
import { B3LStorage, B3SStorage } from './b3Storage';
import { channelId, isBigCommercePlatform, storeHash } from './basicConfig';
import { getAccountHierarchyIsEnabled } from './storefrontConfig';

// Enum key: the backend maps it to the label shown in the control panel
const STOREFRONT_TOKEN_NAME = 'B2B_BUYER_PORTAL';

const getLoginTokenInfo = () => {
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const oneWeekInSeconds = 7 * 24 * 60 * 60;
  const expiresTimestamp = currentTimestamp + oneWeekInSeconds;
  const { origin } = window.location;
  const data = {
    storeHash,
    channel_id: channelId,
    expires_at: expiresTimestamp,
    allowed_cors_origins: [origin],
    name: store.getState().global.featureFlags['B2B-6357.name_storefront_api_tokens']
      ? STOREFRONT_TOKEN_NAME
      : undefined,
  };

  return data;
};

const requestStorefrontToken = async () => {
  const loginTokenInfo = getLoginTokenInfo();

  if (!loginTokenInfo.name) {
    return getBCGraphqlToken(loginTokenInfo);
  }

  try {
    // quiet first try: a backend without the name field rejects it, and the label is cosmetic
    return await getBCGraphqlToken(loginTokenInfo, true);
  } catch (error) {
    b2bLogger.error(error);

    return getBCGraphqlToken({ ...loginTokenInfo, name: undefined });
  }
};

// Logout clears bcGraphqlToken and customer state, which re-runs App init while
// useLogout also refetches the token — both can call ensureBcGraphqlToken at once.
let pendingStorefrontToken: Promise<void> | null = null;

export const ensureBcGraphqlToken = async (): Promise<void> => {
  if (store.getState().company.tokens.bcGraphqlToken) {
    return;
  }

  if (!pendingStorefrontToken) {
    pendingStorefrontToken = (async () => {
      const token = await requestStorefrontToken();
      if (token) {
        store.dispatch(setBcGraphQLToken(token));
      }
    })().finally(() => {
      pendingStorefrontToken = null;
    });
  }

  await pendingStorefrontToken;
};

const clearCurrentCustomerInfo = async () => {
  store.dispatch(setB2BToken(''));

  B3SStorage.set('isShowBlockPendingAccountOrderCreationTip', {
    cartTip: 0,
    checkoutTip: 0,
  });
  B3SStorage.set('blockPendingAccountOrderCreation', false);
  B3SStorage.set('loginCustomer', '');
  sessionStorage.removeItem('b2b-blockPendingAccountOrderCreation');
  store.dispatch(clearCompanySlice());
  store.dispatch(clearMasqueradeCompany());
};

// companyStatus
// 99: default, Distinguish between bc and b2b
// 0: pending
// 1: approved
// 2: rejected
// 3: inactive
// 4: deleted

const VALID_ROLES = [
  CustomerRole.ADMIN,
  CustomerRole.SENIOR_BUYER,
  CustomerRole.JUNIOR_BUYER,
  CustomerRole.CUSTOM_ROLE,
];

export const getCompanyInfo = async (
  role: number | string,
  id?: number,
  userType = UserTypes.MULTIPLE_B2C,
) => {
  let companyInfo = {
    id: '',
    companyName: '',
    companyStatus: CompanyStatus.DEFAULT,
  };

  const { B2BToken } = store.getState().company.tokens;
  if (!B2BToken || !VALID_ROLES.includes(Number(role))) return companyInfo;

  if (id && userType === UserTypes.MULTIPLE_B2C && Number(role) !== CustomerRole.SUPER_ADMIN) {
    const { userCompany } = await getUserCompany(id);

    if (userCompany) {
      companyInfo = {
        ...userCompany,
      };
    }
  }

  store.dispatch(setCompanyStatus(companyInfo.companyStatus));

  if (companyInfo.companyStatus === CompanyStatus.REJECTED) {
    sessionStorage.setItem('b2b-blockRejectedAccountOrderCreation', JSON.stringify(true));
  } else {
    sessionStorage.removeItem('b2b-blockRejectedAccountOrderCreation');
  }

  const blockPendingAccountOrderCreation = B3SStorage.get('blockPendingAccountOrderCreation');
  const noNewSFPlaceOrders =
    blockPendingAccountOrderCreation && companyInfo.companyStatus === CompanyStatus.PENDING;
  if (noNewSFPlaceOrders) {
    sessionStorage.setItem(
      'b2b-blockPendingAccountOrderCreation',
      JSON.stringify(noNewSFPlaceOrders),
    );
  } else {
    sessionStorage.removeItem('b2b-blockPendingAccountOrderCreation');
  }

  return companyInfo;
};

const agentInfo = async (customerId: number | string, role: number) => {
  if (Number(role) === CustomerRole.SUPER_ADMIN) {
    try {
      const data: any = await getAgentInfo(customerId);
      if (data?.superAdminMasquerading) {
        const { id, companyName, customerGroupId = 0 } = data.superAdminMasquerading;

        const masqueradeCompany: MasqueradeCompany = {
          masqueradeCompany: {
            id: Number(id),
            isAgenting: true,
            companyName,
            customerGroupId,
          },
        };

        store.dispatch(setMasqueradeCompany(masqueradeCompany));
      }
    } catch (error) {
      b2bLogger.error(error);
    }
  }
};

const getCompanyUserInfo = async (useBcLoginAndAuthorisation = false) => {
  try {
    const {
      customerInfo: {
        userType,
        userInfo: { role = '', id, companyRoleName = '' },
        permissions,
      },
    } = await getB2BCompanyUserInfo(useBcLoginAndAuthorisation);

    return {
      userType,
      role,
      id,
      companyRoleName,
      permissions,
    };
  } catch (error) {
    b2bLogger.error(error);
  }
  return undefined;
};

const loginWithCurrentCustomerJWT = async () => {
  const prevCurrentCustomerJWT = store.getState().company.tokens.currentCustomerJWT;
  const currentCustomerJWT = await getCurrentCustomerJWT(getAppClientId()).catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    return undefined;
  });

  if (!currentCustomerJWT || prevCurrentCustomerJWT === currentCustomerJWT) return undefined;

  /*
   * loginType is a legacy-flow concept, so we only request/dispatch it when the
   * BC-first flag is off. The legacy flow has always sourced permissions from this
   * mutation; under optimise_bc_login_fetches we extend that to the BC-first flow so
   * getCurrentCustomerInfo can reuse them instead of making a second b2bAuthorization
   * call on the login path.
   */
  const { featureFlags } = store.getState().global;
  const useBcLoginAndAuthorisation =
    featureFlags['PROJECT-7920.use_bc_login_and_authorisation'] ?? false;
  const optimiseLoginFetches = featureFlags['B2B-5408.optimise_bc_login_fetches'] ?? false;

  const includePermissions = !useBcLoginAndAuthorisation || optimiseLoginFetches;

  const data = await getB2BToken(
    currentCustomerJWT,
    channelId,
    !useBcLoginAndAuthorisation,
    includePermissions,
  ).catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Failed to get B2B token:', error);
    throw error;
  });

  const B2BToken = data.authorization.result.token as string;

  let newLoginType: LoginTypes | undefined;

  if (!useBcLoginAndAuthorisation) {
    newLoginType = data.authorization.result.loginType as LoginTypes;
    store.dispatch(setLoginType(newLoginType));
  }

  const { permissions } = data.authorization.result;
  // A missing permissions field isn't a real result: don't dispatch it and don't
  // mark permissions as loaded, so the b2bAuthorization follow-up still runs. An
  // empty array is a real result and counts as loaded.
  const permissionsLoaded = optimiseLoginFetches && Array.isArray(permissions);

  if (includePermissions && Array.isArray(permissions)) {
    store.dispatch(setPermissionModules(permissions));
  }

  store.dispatch(setCurrentCustomerJWT(currentCustomerJWT));
  store.dispatch(setB2BToken(B2BToken));

  store.dispatch(clearMasqueradeCompany());

  return { B2BToken, newLoginType, permissionsLoaded };
};

export interface CustomerInfo {
  role: number;
  userType: number;
  companyRoleName: string;
}

export const getCurrentCustomerInfo = async (
  b2bToken?: string,
): Promise<CustomerInfo | undefined> => {
  const { B2BToken } = store.getState().company.tokens;

  let loginType = LoginTypes.GENERAL_LOGIN;

  let loginPermissionsLoaded = false;

  if (!b2bToken && !B2BToken) {
    const data = await loginWithCurrentCustomerJWT().catch((error) => {
      // eslint-disable-next-line no-console
      console.error('Failed to login with current customer JWT:', error);
      throw error;
    });
    if (!data) return undefined;
    /*
     * newLoginType is only populated in the legacy flow; under the BC-first flag
     * it's undefined, so we keep the GENERAL_LOGIN default.
     */
    loginType = data.newLoginType ?? loginType;
    loginPermissionsLoaded = data.permissionsLoaded ?? false;
  }

  try {
    const { featureFlags } = store.getState().global;
    const useBcLoginAndAuthorisation =
      featureFlags['PROJECT-7920.use_bc_login_and_authorisation'] ?? false;

    const data = await getCustomerInfo();

    if (data?.detail) return undefined;

    const loginCustomer = data.data.customer;

    // A guest / not-yet-authenticated BC session returns a null customer; treat
    // that as "not logged in" and let init retry rather than dereferencing null.
    // Reached only after a token check/exchange, so clear any stale/invalid token.
    if (!loginCustomer) {
      await clearCurrentCustomerInfo();
      return undefined;
    }

    const {
      entityId: customerId = '',
      phone: phoneNumber,
      firstName,
      lastName,
      email: emailAddress = '',
      customerGroupId,
    } = loginCustomer;

    const companyUserInfo = await getCompanyUserInfo(useBcLoginAndAuthorisation);

    if (companyUserInfo && customerId) {
      const { userType, id, companyRoleName, permissions } = companyUserInfo;

      let { role } = companyUserInfo;

      role =
        role === CustomerRole.JUNIOR_BUYER && companyRoleName !== CustomerRoleName.JUNIOR_BUYER_NAME
          ? CustomerRole.CUSTOM_ROLE
          : role;

      const [companyInfo] = await Promise.all([
        getCompanyInfo(role, id, userType),
        agentInfo(customerId, role),
      ]);

      const isB2BUser =
        (userType === UserTypes.MULTIPLE_B2C &&
          companyInfo?.companyStatus === CompanyStatus.APPROVED) ||
        Number(role) === CustomerRole.SUPER_ADMIN;

      const customerInfo = {
        id: customerId,
        userType,
        phoneNumber,
        firstName,
        lastName,
        emailAddress,
        customerGroupId,
        role: isB2BUser ? role : CustomerRole.B2C,
        b2bId: id,
        loginType,
        companyRoleName,
      };
      const quoteUserId = id || customerId || 0;
      const companyPayload = {
        id: companyInfo.id,
        status: companyInfo.companyStatus,
        companyName: companyInfo.companyName,
      };

      const useCombinedQuery =
        featureFlags['B2B-3817.disable_masquerading_cleanup_on_login'] ?? false;

      if (!useCombinedQuery) {
        if (
          role === CustomerRole.ADMIN ||
          role === CustomerRole.SENIOR_BUYER ||
          role === CustomerRole.JUNIOR_BUYER ||
          role === CustomerRole.CUSTOM_ROLE
        ) {
          const isEnabledAccountHierarchy = await getAccountHierarchyIsEnabled();

          if (isEnabledAccountHierarchy) {
            const [{ companySubsidiaries }, { userMasqueradingCompany }] = await Promise.all([
              getCompanySubsidiaries(),
              getUserMasqueradingCompany(),
            ]);

            if (userMasqueradingCompany?.companyId) {
              await endUserMasqueradingCompany();
            }

            store.dispatch(
              setCompanyHierarchyInfoModules({
                companyHierarchyAllList: companySubsidiaries,
                isEnabledCompanyHierarchy: isEnabledAccountHierarchy,
              }),
            );
          } else {
            store.dispatch(
              setCompanyHierarchyInfoModules({
                isEnabledCompanyHierarchy: false,
                companyHierarchyAllList: [],
              }),
            );
          }
        }
      }

      store.dispatch(resetDraftQuoteList());
      store.dispatch(resetDraftQuoteInfo());

      const useBcAuthorizationForPermissions =
        useBcLoginAndAuthorisation && isBigCommercePlatform();

      if (useBcAuthorizationForPermissions) {
        // On a fresh login the permissions already came back with the token
        // exchange (same authorization mutation), so only fetch them separately
        // when login was skipped — e.g. an explicit Login submit or Headless
        // re-entry that passes an existing token.
        if (!loginPermissionsLoaded) {
          let { currentCustomerJWT } = store.getState().company.tokens;
          if (!currentCustomerJWT) {
            currentCustomerJWT =
              (await getCurrentCustomerJWT(getAppClientId()).catch(() => '')) ?? '';
          }
          if (currentCustomerJWT) {
            const authorizationData = await b2bAuthorization({
              bcToken: currentCustomerJWT,
              channelId,
            }).catch((error) => {
              b2bLogger.error(error);
              return undefined;
            });
            const b2bPermissions = authorizationData?.authorization?.result?.permissions ?? [];
            store.dispatch(setPermissionModules(b2bPermissions));
          }
        }
      } else {
        store.dispatch(setPermissionModules(permissions));
      }
      store.dispatch(setCompanyInfo(companyPayload));
      store.dispatch(setCustomerInfo(customerInfo));
      store.dispatch(setQuoteUserId(quoteUserId));
      B3SStorage.set('isB2BUser', isB2BUser);
      B3LStorage.set('cartToQuoteId', '');

      return {
        role,
        userType,
        companyRoleName,
      };
    }
  } catch (error) {
    b2bLogger.error(error);
    clearCurrentCustomerInfo();
  }
  return undefined;
};

export const refreshCurrentCustomerJWT = async () => {
  const currentCustomerJWT = await getCurrentCustomerJWT(getAppClientId()).catch((error) => {
    b2bLogger.error(error);
    return undefined;
  });

  if (currentCustomerJWT) {
    store.dispatch(setCurrentCustomerJWT(currentCustomerJWT));
  }

  return currentCustomerJWT;
};

export const refreshB2BToken = async (currentCustomerJWT: string) => {
  const data = await getB2BToken(currentCustomerJWT, channelId);
  const B2BToken = data.authorization.result.token as string;
  store.dispatch(setB2BToken(B2BToken));

  return B2BToken;
};

export const getSearchVal = (search: string, key: string) => {
  if (!search) {
    return '';
  }
  const searchParams = new URLSearchParams(search);

  return searchParams.get(key);
};
