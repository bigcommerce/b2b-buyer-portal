import { PersistPartial } from 'redux-persist/es/persistReducer';
import { builder } from 'tests/builder';

import { LangState } from '@/store/slices/lang';

export const buildLangStateWith = builder<LangState & PersistPartial>(() => ({
  translations: {},
  fetchedPages: [],
  translationVersion: 1,
  _persist: { version: 1, rehydrated: true },
}));
