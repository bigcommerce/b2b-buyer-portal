import type { SiteOrderStatus } from '@/shared/service/bc/graphql/orders';

import { toOrderStatusItems } from './toOrderStatusItems';

const pending: SiteOrderStatus = { origin: 'Pending', translation: null, entityId: 1 };
const custom: SiteOrderStatus = { origin: 'On hold', translation: null, entityId: 99 };

type Context = Parameters<typeof toOrderStatusItems>[1];

const resolveLabel = (status: SiteOrderStatus, context: Context) =>
  toOrderStatusItems([status], context)[0].customLabel;

type LabelRule = Context & { rule: string; status: SiteOrderStatus; label: string };

describe('order status label', () => {
  it.each<LabelRule>([
    {
      rule: 'returns the csv translation for a default status',
      status: pending,
      translations: { 'orders.status.pending': 'Waiting' },
      isDefaultLanguage: true,
      label: 'Waiting',
    },
    {
      rule: 'returns the csv translation keyed by the original for a custom status',
      status: custom,
      translations: { 'On hold': 'Paused' },
      isDefaultLanguage: true,
      label: 'Paused',
    },
    {
      rule: 'returns the translation over the original',
      status: { ...pending, translation: 'Ausstehend' },
      translations: {},
      isDefaultLanguage: true,
      label: 'Ausstehend',
    },
    {
      rule: 'prefers the csv translation over the translation',
      status: { ...pending, translation: 'Ausstehend' },
      translations: { 'orders.status.pending': 'Waiting' },
      isDefaultLanguage: true,
      label: 'Waiting',
    },
    {
      rule: 'returns the original when there is no translation',
      status: { ...pending, origin: 'Queued' },
      translations: {},
      isDefaultLanguage: true,
      label: 'Queued',
    },
    {
      rule: 'returns the translation over the original in an additional language',
      status: { ...pending, translation: 'Wartet' },
      translations: {},
      isDefaultLanguage: false,
      label: 'Wartet',
    },
    {
      rule: 'ignores csv translations in an additional language',
      status: pending,
      translations: { 'orders.status.pending': 'Waiting' },
      isDefaultLanguage: false,
      label: 'Pending',
    },
    {
      rule: 'returns the original for a custom status in an additional language',
      status: custom,
      translations: { 'On hold': 'Paused' },
      isDefaultLanguage: false,
      label: 'On hold',
    },
  ])('$rule', ({ status, translations, isDefaultLanguage, label }) => {
    expect(resolveLabel(status, { translations, isDefaultLanguage })).toBe(label);
  });

  it.each(['constructor', 'toString', '__proto__'])(
    'returns the original for a status named %s without a csv translation',
    (origin) => {
      expect(
        resolveLabel(
          { origin, translation: null, entityId: 99 },
          { translations: {}, isDefaultLanguage: true },
        ),
      ).toBe(origin);
    },
  );
});

describe('toOrderStatusItems', () => {
  it('builds legacy filter items with the resolved label', () => {
    expect(toOrderStatusItems([pending], { translations: {}, isDefaultLanguage: true })).toEqual([
      { systemLabel: 'Pending', customLabel: 'Pending', statusCode: '1' },
    ]);
  });
});
