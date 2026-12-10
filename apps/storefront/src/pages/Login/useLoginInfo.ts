import { useContext } from 'react';

import { useGetButtonText } from '@/hooks/useGetButtonText';
import { CustomStyleContext } from '@/shared/customStyleButton';
import { defaultCreateAccountPanel } from '@/shared/customStyleButton/context/config';
import { GlobalContext } from '@/shared/global';

const SIGN_IN_BUTTON_DEFAULT = 'SIGN IN';
const CREATE_ACCOUNT_BUTTON_DEFAULT = 'CREATE ACCOUNT';

export const useLoginInfo = () => {
  const {
    state: { logo },
  } = useContext(GlobalContext);
  const {
    state: { loginPageButton, loginPageDisplay, loginPageHtml },
  } = useContext(CustomStyleContext);
  const { createAccountButtonText, primaryButtonColor, signInButtonText } = loginPageButton;
  const { displayStoreLogo } = loginPageDisplay;

  // The backend returns the merchant text already translated for the request locale. A text the
  // merchant never changed gives way to the language pack of the active locale.
  const loginBtn = useGetButtonText(
    'login.button.signInUppercase',
    signInButtonText ?? '',
    SIGN_IN_BUTTON_DEFAULT,
    true,
  );
  const createAccountBtn = useGetButtonText(
    'login.button.createAccount',
    createAccountButtonText ?? '',
    CREATE_ACCOUNT_BUTTON_DEFAULT,
    true,
  );

  const {
    bottomHtmlRegionEnabled,
    bottomHtmlRegionHtml,
    createAccountPanelHtml,
    topHtmlRegionEnabled,
    topHtmlRegionHtml,
  } = loginPageHtml;

  const loginInfo = {
    loginBtn,
    createAccountButtonText: createAccountBtn,
    btnColor: primaryButtonColor || '',
    widgetHeadText: topHtmlRegionEnabled ? topHtmlRegionHtml : undefined,
    widgetBodyText: createAccountPanelHtml || defaultCreateAccountPanel,
    widgetFooterText: bottomHtmlRegionEnabled ? bottomHtmlRegionHtml : undefined,
    logo: displayStoreLogo ? logo : undefined,
  };
  return loginInfo;
};
