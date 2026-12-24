import {fireEvent, render, screen} from '@testing-library/react-native';

import type * as PinnedColumnsContextModule from '@components/Search/PinnedColumnsContext';
import TransactionListItemWide from '@components/Search/SearchList/ListItem/TransactionListItem/TransactionListItemWide';
import type {TransactionListItemType} from '@components/Search/SearchList/ListItem/types';

import useExpenseTableEditMode from '@hooks/useExpenseTableEditMode';
import useSyncFocus from '@hooks/useSyncFocus';

import CONST from '@src/CONST';

import type {TextProps, ViewProps, ViewStyle} from 'react-native';

import React from 'react';

const mockTheme = {
    hoverComponentBG: '#E6E1DA',
    activeComponentBG: '#D6D1CA',
    highlightBG: '#FFFFFF',
    transparent: 'transparent',
};

let mockIsTableEditActive = false;

jest.mock('@hooks/useExpenseTableEditMode', () => ({
    __esModule: true,
    default: jest.fn(() => ({isAvailable: true, isActive: mockIsTableEditActive})),
}));
jest.mock('@hooks/useSyncFocus', () => ({
    __esModule: true,
    default: jest.fn(),
}));
jest.mock('@hooks/useTheme', () => ({
    __esModule: true,
    default: () => mockTheme,
}));
jest.mock('@hooks/useThemeStyles', () => ({
    __esModule: true,
    default: () => ({
        transactionListItemStyle: {backgroundColor: mockTheme.transparent},
        activeComponentBG: {backgroundColor: mockTheme.activeComponentBG},
        hoveredComponentBG: {backgroundColor: mockTheme.hoverComponentBG},
        flex1: {flex: 1},
        flexRow: {flexDirection: 'row'},
        justifyContentBetween: {justifyContent: 'space-between'},
        alignItemsCenter: {alignItems: 'center'},
        userSelectNone: {userSelect: 'none'},
        userSelectAuto: {userSelect: 'auto'},
        tableBottomRadius: {borderBottomLeftRadius: 12},
        overflowClip: {overflow: 'hidden'},
        cursorDefault: {cursor: 'default'},
        cursorPointer: {cursor: 'pointer'},
        cursorDisabled: {cursor: 'not-allowed'},
        noSelect: {userSelect: 'none'},
        ph3: {paddingHorizontal: 12},
        noBorderRadius: {borderRadius: 0},
    }),
}));
jest.mock('@hooks/useStyleUtils', () => ({
    __esModule: true,
    default: () => ({
        getSearchTableRowPressableStyle: () => ({minHeight: 52}),
        getItemBackgroundColorStyle: (isSelected: boolean, isActive: boolean, isDisabled: boolean, selectedBG: string, focusedBG: string) => {
            if (isSelected) {
                return {backgroundColor: selectedBG};
            }
            if (isDisabled) {
                return {backgroundColor: undefined};
            }
            if (isActive) {
                return {backgroundColor: focusedBG};
            }
            return {};
        },
        getSearchRowBackgroundStyle: (isSelected?: boolean) => ({backgroundColor: isSelected ? mockTheme.activeComponentBG : mockTheme.highlightBG}),
        parseStyleFromFunction: (style: ViewStyle | ((state: unknown) => ViewStyle), state: unknown): ViewStyle => (typeof style === 'function' ? style(state) : style),
    }),
}));
jest.mock('@hooks/useLayoutSpacing', () => ({
    __esModule: true,
    default: () => ({pageGutterMargin: {}}),
}));
jest.mock('@components/EditableCell', () => ({
    useEditingCellState: () => ({isEditingCell: false, wasRecentlyEditingCell: false}),
}));
jest.mock('@components/Search/SearchSelectionProvider', () => ({
    useRowSelection: () => ({isSelected: false}),
}));
jest.mock('@components/OfflineWithFeedback', () => ({
    __esModule: true,
    default: ({children}: {children: React.ReactNode}) => children,
}));
jest.mock('@hooks/useTransactionInlineEdit', () => ({
    __esModule: true,
    default: () => ({
        canEditDate: true,
        canEditMerchant: true,
        canEditDescription: true,
        canEditCategory: true,
        canEditAmount: true,
        canEditTag: true,
        onEditDate: jest.fn(),
        onEditMerchant: jest.fn(),
        onEditDescription: jest.fn(),
        onEditCategory: jest.fn(),
        onEditAmount: jest.fn(),
        onEditTag: jest.fn(),
        wasEditingOnMouseDownRef: {current: false},
    }),
}));
jest.mock('@components/TransactionItemRow', () => {
    const mockReact = jest.requireActual<typeof React>('react');
    const {Text: MockText, View: MockView} = jest.requireActual<{Text: React.ComponentType<TextProps>; View: React.ComponentType<ViewProps>}>('react-native');
    const {usePinnedGroupBackground: mockUsePinnedBG} = jest.requireActual<typeof PinnedColumnsContextModule>('@components/Search/PinnedColumnsContext');
    return {
        __esModule: true,
        default: (props: Record<string, unknown>) => {
            const pinnedBG = mockUsePinnedBG();
            return mockReact.createElement(
                MockView,
                {testID: 'mock-transaction-item-row'},
                mockReact.createElement(MockText, {testID: 'pinned-bg'}, String(pinnedBG ?? '')),
                mockReact.createElement(
                    MockText,
                    {testID: 'row-flags'},
                    JSON.stringify({
                        isDisabled: props.isDisabled,
                        draftTransactionID: props.draftTransactionID,
                        canEditDate: props.canEditDate,
                        canEditCategory: props.canEditCategory,
                        canEditAmount: props.canEditAmount,
                        canEditTag: props.canEditTag,
                        canEditMerchant: props.canEditMerchant,
                        canEditDescription: props.canEditDescription,
                        isHover: props.isHover,
                    }),
                ),
            );
        },
    };
});

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- partial test fixture for wide expense row
const mockItem = {
    keyForList: 'tx_1',
    text: 'Coffee Shop',
    transactionID: 'tx_1',
    reportID: 'report_1',
    amount: -500,
    currency: 'USD',
    isDisabled: false,
} as unknown as TransactionListItemType;

function renderWideRow({isFocused = false, onFocus = jest.fn(), onSelectRow = jest.fn()} = {}) {
    return render(
        <TransactionListItemWide
            item={mockItem}
            isDeletedTransaction={false}
            isFocused={isFocused}
            showTooltip={false}
            onSelectRow={onSelectRow}
            onFocus={onFocus}
            handleActionButtonPress={jest.fn()}
            reportActions={[]}
            transactionViolations={[]}
            columns={[CONST.SEARCH.TABLE_COLUMNS.MERCHANT]}
        />,
    );
}

describe('TransactionListItemWide in table edit mode', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockIsTableEditActive = false;
        jest.mocked(useExpenseTableEditMode).mockImplementation(() => ({isAvailable: true, isActive: mockIsTableEditActive}));
    });

    it('renders as a non-interactive, non-highlighted row container during table edit mode', () => {
        // Given table edit mode is active and even if a row still receives isFocused=true
        mockIsTableEditActive = true;
        const onFocus = jest.fn();
        const onSelectRow = jest.fn();

        // When the wide expense row renders
        const {toJSON} = renderWideRow({isFocused: true, onFocus, onSelectRow});

        // Then the row is no longer a button and does not sync focus onto its wrapper
        expect(screen.queryByRole('button')).toBeNull();
        expect(useSyncFocus).toHaveBeenLastCalledWith(expect.anything(), false, undefined);

        // And neither the row nor its pinned group gets the hover/focus highlight background
        const serialized = JSON.stringify(toJSON());
        expect(serialized).not.toContain(mockTheme.hoverComponentBG);
        expect(screen.getByTestId('pinned-bg').props.children).toBe(mockTheme.highlightBG);

        // And clicking/focusing the row container cannot trigger row focus or navigation
        fireEvent(screen.getByTestId('mock-transaction-item-row'), 'focus');
        expect(onFocus).not.toHaveBeenCalled();
        expect(onSelectRow).not.toHaveBeenCalled();

        // And row edit-mode flags keep Merchant/Description drafts active while disabling other edits and hover
        expect(JSON.parse(String(screen.getByTestId('row-flags').props.children))).toEqual({
            isDisabled: true,
            draftTransactionID: 'tx_1',
            canEditDate: false,
            canEditCategory: false,
            canEditAmount: false,
            canEditTag: false,
            canEditMerchant: true,
            canEditDescription: true,
            isHover: false,
        });
    });

    it('keeps button role, focus highlight, pinned background, and selection behavior outside edit mode', () => {
        // Given normal navigation mode with a focused row
        const onFocus = jest.fn();
        const onSelectRow = jest.fn();
        renderWideRow({isFocused: true, onFocus, onSelectRow});

        // Then the row remains an interactive button with focus highlight synced to both the row and pinned group
        const button = screen.getByRole('button');
        expect(JSON.stringify(button.props.style)).toContain(mockTheme.hoverComponentBG);
        expect(screen.getByTestId('pinned-bg').props.children).toBe(mockTheme.hoverComponentBG);
        expect(useSyncFocus).toHaveBeenLastCalledWith(expect.anything(), true, undefined);

        fireEvent(button, 'focus');
        expect(onFocus).toHaveBeenCalledTimes(1);

        fireEvent.press(button);
        expect(onSelectRow).toHaveBeenCalledWith(mockItem, true, undefined);
    });

    it('keeps inner text selectable when switching to a plain row container in edit mode', () => {
        // Given table edit mode is active
        mockIsTableEditActive = true;

        // When the row renders
        const {toJSON} = renderWideRow();

        // Then the inner row container still enables text selection to override the wrapper userSelectNone
        expect(JSON.stringify(toJSON())).toContain('"userSelect":"auto"');
    });
});
