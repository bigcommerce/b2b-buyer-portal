export const featureFlags = [
  {
    key: 'B2B-3817.disable_masquerading_cleanup_on_login',
    name: 'disableMasqueradingCleanupOnLogin',
  },
  {
    key: 'B2B-3474.get_sku_from_pdp_with_text_content',
    name: 'getSkuFromPdpWithTextContent',
  },
  {
    key: 'B2B-3978.pass_with_modifiers_to_product_upload',
    name: 'passWithModifiersToProductUpload',
  },
  {
    key: 'B2B-3705.increase_graphql_limits_inline_with_platform_api',
    name: 'increaseGraphQLLimitsInlineWithPlatformApi',
  },
  {
    key: 'B2B-4466.use_register_company_flow',
    name: 'useRegisterCompanyFlow',
  },
  {
    key: 'B2B-4613.buyer_portal_unified_sf_gql_orders',
    name: 'unifiedStorefrontGraphqlOrders',
  },
  {
    key: 'LOCAL-3191.B2B_multi_language',
    name: 'b2bMultiLanguage',
  },
  {
    key: 'LOCAL-3280.B2B_email_multi_language',
    name: 'b2bEmailMultiLanguage',
  },
  {
    key: 'LOCAL-3509.Translate_b2b_dates',
    name: 'translateB2bDates',
  },
  {
    key: 'LOCAL-3626.B2B_product_translation',
    name: 'b2bProductTranslation',
  },
  {
    key: 'LOCAL-3680.B2B_display_translated_order_statuses',
    name: 'displayTranslatedOrderStatuses',
  },
  {
    key: 'PROJECT-7920.use_bc_account_settings',
    name: 'useBcAccountSettings',
  },
  {
    key: 'PROJECT-7920.use_bc_login_and_authorisation',
    name: 'useBcLoginAndAuthorisation',
  },
  {
    key: 'B2B-4089.use_tbd_price_on_quotes_list',
    name: 'useTbdPriceOnQuotesList',
  },
  {
    key: 'B2B-5309.dedupe_storefront_config_fetch_calls',
    name: 'dedupeStorefrontConfigFetchCalls',
  },
  {
    key: 'B2B-2219.fix_buyer_portal_quote_message_sender_name',
    name: 'fixBuyerPortalQuoteMessageSenderName',
  },
  {
    key: 'B2B-5619.use_offered_price_for_quoted_subtotal',
    name: 'useOfferedPriceForQuotedSubtotal',
  },
  {
    key: 'B2B-5408.catalyst_login_wait_for_session',
    name: 'catalystLoginWaitForSession',
  },
  {
    key: 'B2B-5408.optimise_bc_login_fetches',
    name: 'optimiseBcLoginFetches',
  },
  {
    key: 'B2B-5863.defer_non_critical_login_fetches',
    name: 'deferNonCriticalLoginFetches',
  },
  {
    key: 'B2B-6357.name_storefront_api_tokens',
    name: 'nameStorefrontApiTokens',
  },
] as const;

export type FeatureFlagKey = (typeof featureFlags)[number]['key'];
export type FeatureFlags = Partial<{ [key in FeatureFlagKey]: boolean }>;
