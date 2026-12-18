import {render} from '@testing-library/react-native';

import type * as WebColorSchemeWrapper from '@components/ColorSchemeWrapper';
import ColorSchemeWrapper from '@components/ColorSchemeWrapper';
import ThemeProvider from '@components/ThemeProvider';
import ThemeStylesProvider from '@components/ThemeStylesContextProvider';

import type * as WebDomUtils from '@libs/DomUtils';

import SignInPageLayout from '@pages/signin/SignInPageLayout';

// eslint-disable-next-line no-restricted-imports
import themes from '@styles/theme';

import CONST from '@src/CONST';

import React from 'react';
import {View} from 'react-native';

jest.mock('@libs/DomUtils', () => jest.requireActual<typeof WebDomUtils>('../../src/libs/DomUtils/index.ts'));
jest.mock('@libs/getPlatform', () => ({
    __esModule: true,
    default: () => 'web',
}));
jest.mock('@components/ColorSchemeWrapper', () => jest.requireActual<typeof WebColorSchemeWrapper>('../../src/components/ColorSchemeWrapper/index.tsx'));
jest.mock('@hooks/useThemePreference', () => ({
    __esModule: true,
    default: () => 'light',
}));
jest.mock('@hooks/useDebouncedState', () => ({
    __esModule: true,
    default: (value: string) => [value, value, jest.fn()],
}));
jest.mock('@components/ImageSVG', () => 'ImageSVG');
jest.mock('@components/ScrollView', () => 'ScrollView');
jest.mock('@pages/signin/SignInPageLayout/BackgroundImage', () => 'BackgroundImage');
jest.mock('@pages/signin/SignInPageLayout/Footer', () => 'Footer');
jest.mock('@pages/signin/SignInPageLayout/SignInPageContent', () => 'SignInPageContent');
jest.mock('@pages/signin/SignInPageLayout/SignInPageHero', () => 'SignInPageHero');
jest.mock('@assets/images/home-fade-gradient.svg', () => 'SignInGradient');

describe('Sign-in autofill color-scheme styling', () => {
    beforeEach(() => {
        document.body.className = '';
        document.getElementById('autofill-input')?.remove();
        document.getElementById('sign-in-autofill-input')?.remove();
    });

    it('uses light-dark() in the single global autofill stylesheet and ignores nested static themes', () => {
        // Given a light root ThemeProvider wrapping a dark static ThemeProvider and ColorSchemeWrapper (like SignInPage)
        const lightText = themes[CONST.THEME.LIGHT].text;
        const darkText = themes[CONST.THEME.DARK].text;

        const {toJSON} = render(
            <ThemeProvider>
                <ThemeProvider theme={CONST.THEME.DARK}>
                    <ThemeStylesProvider>
                        <ColorSchemeWrapper>
                            <View />
                        </ColorSchemeWrapper>
                    </ThemeStylesProvider>
                </ThemeProvider>
            </ThemeProvider>,
        );

        // Then a single global stylesheet drives both light and dark autofill text/caret colors via color-scheme
        const styleText = document.getElementById('autofill-input')?.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '';
        expect(styleText).toContain(`-webkit-text-fill-color: ${lightText};`);
        expect(styleText).toContain(`-webkit-text-fill-color: light-dark(${lightText}, ${darkText});`);
        expect(styleText).toContain(`caret-color: ${lightText};`);
        expect(styleText).toContain(`caret-color: light-dark(${lightText}, ${darkText});`);
        expect(document.getElementById('sign-in-autofill-input')).toBeNull();

        // And the inner ColorSchemeWrapper declares color-scheme: dark so light-dark() resolves to the dark text color
        const tree = toJSON();
        const wrapperStyle: unknown = tree && !Array.isArray(tree) ? tree.props.style : undefined;
        expect(wrapperStyle).toEqual(expect.arrayContaining([expect.objectContaining({colorScheme: CONST.COLOR_SCHEME.DARK})]));
    });

    it('does not mutate document.body or inject a duplicate autofill stylesheet across overlapping SignInPageLayout instances', () => {
        // Given two overlapping SignInPageLayout instances mounted under the dark SignInPage ColorSchemeWrapper
        const {unmount: unmountFirst} = render(
            <ThemeProvider>
                <ThemeProvider theme={CONST.THEME.DARK}>
                    <ThemeStylesProvider>
                        <ColorSchemeWrapper>
                            <SignInPageLayout welcomeHeader="Welcome" />
                        </ColorSchemeWrapper>
                    </ThemeStylesProvider>
                </ThemeProvider>
            </ThemeProvider>,
        );
        const {unmount: unmountSecond} = render(
            <ThemeProvider>
                <ThemeProvider theme={CONST.THEME.DARK}>
                    <ThemeStylesProvider>
                        <ColorSchemeWrapper>
                            <SignInPageLayout welcomeHeader="Welcome" />
                        </ColorSchemeWrapper>
                    </ThemeStylesProvider>
                </ThemeProvider>
            </ThemeProvider>,
        );

        // When the first instance unmounts while the second stays mounted
        unmountFirst();

        // Then SignInPageLayout never relies on a shared body class or separate override stylesheet
        expect(document.body.classList.contains('sign-in-page-layout')).toBe(false);
        expect(document.getElementById('sign-in-autofill-input')).toBeNull();
        expect(document.getElementById('autofill-input')?.textContent).toContain(`light-dark(${themes[CONST.THEME.LIGHT].text}, ${themes[CONST.THEME.DARK].text})`);

        unmountSecond();
        expect(document.body.classList.contains('sign-in-page-layout')).toBe(false);
    });
});
