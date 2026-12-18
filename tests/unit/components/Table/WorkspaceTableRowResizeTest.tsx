/* eslint-disable @typescript-eslint/naming-convention -- ARIA attributes are kebab-case by spec. */
import {fireEvent, render, screen} from '@testing-library/react-native';

import {assignCellColumnIndexes} from '@components/Table/tableAccessibility';
import type {WorkspaceRowData} from '@components/Tables/WorkspaceListTable';
import WorkspaceRow from '@components/Tables/WorkspaceListTable/WorkspaceTableRow';
import type {ThreeDotsMenuHandle} from '@components/ThreeDotsMenu/types';

import CONST from '@src/CONST';

import type ReactNative from 'react-native';

import React from 'react';

// Use real platform-web semantics and exercise WebGenericPressable's DOM tag selection directly.
jest.mock('@libs/getPlatform', () => ({
    __esModule: true,
    default: () => 'web',
}));

const mockMenuStats = {
    mounts: 0,
    unmounts: 0,
    updateMenuPositionCalls: 0,
};

let mockLastCapturedOnWrapperLayout: (() => void) | undefined;
let mockLastRowHostTag: string | undefined;
let mockLastRowElement: HTMLElement | undefined;
let mockLastRowDataSet: Record<string, unknown> | undefined;
let mockLastRowOnKeyDown: ((event: Record<string, unknown>) => void) | undefined;
let mockLastRowOnPress: (() => void) | undefined;
let mockUseNarrowTableLayout = false;

jest.mock('@hooks/useLocalize', () =>
    jest.fn(() => ({
        translate: (key: string) => key,
    })),
);

jest.mock('@hooks/useThemeStyles', () =>
    jest.fn(
        () =>
            new Proxy(
                {},
                {
                    get: () => ({}),
                },
            ),
    ),
);

jest.mock('@hooks/useTheme', () =>
    jest.fn(() => ({
        icon: '#000',
        messageHighlightBG: '#eee',
        transparent: 'transparent',
        borderSelected: '#0f0',
    })),
);

jest.mock('@hooks/useStyleUtils', () =>
    jest.fn(() => ({
        getWidthStyle: () => ({}),
        parseStyleFromFunction: (style: unknown) => style,
    })),
);

jest.mock('@hooks/useLayoutSpacing', () =>
    jest.fn(() => ({
        pageGutterMargin: {},
    })),
);

jest.mock('@hooks/useResponsiveLayout', () =>
    jest.fn(() => ({
        isSmallScreenWidth: false,
        shouldUseNarrowLayout: false,
        isInNarrowPaneModal: false,
    })),
);

jest.mock('@hooks/useAnimatedHighlightStyle', () => jest.fn(() => ({})));
jest.mock('@hooks/useLazyAsset', () => ({
    useMemoizedLazyExpensifyIcons: jest.fn(() => ({ArrowRight: 1, Building: 1, Hourglass: 1})),
}));

jest.mock('@components/EditableCell', () => ({
    useEditingCellState: () => ({
        isEditingCell: false,
        wasRecentlyEditingCell: false,
    }),
}));

jest.mock('@hooks/useCopyableTextRowPress', () => ({
    __esModule: true,
    default: () => ({
        handleCopyableTextRowPress: (callback: () => void) => callback(),
        markMouseDownOnCopyableText: () => false,
        markTouchStartOnCopyableText: () => {},
        shouldSuppressCopyableTextRowLongPress: () => false,
    }),
    isPressStartOnCopyableText: () => false,
}));

jest.mock('@libs/PolicyUtils', () => ({
    getUserFriendlyWorkspaceType: () => 'Control',
}));

jest.mock('@components/Avatar/UserAvatar', () => () => null);
jest.mock('@components/Avatar/WorkspaceAvatar', () => () => null);
jest.mock('@components/Badge', () => () => null);
jest.mock('@components/Icon', () => () => null);
jest.mock(
    '@components/Tooltip',
    () =>
        ({children}: {children: React.ReactNode}) =>
            children,
);
jest.mock('@components/Text', () => {
    const {Text} = jest.requireActual<typeof ReactNative>('react-native');
    return Text;
});
jest.mock('@components/TextWithTooltip', () => {
    const {Text} = jest.requireActual<typeof ReactNative>('react-native');
    return ({text}: {text: string}) => <Text>{text}</Text>;
});
jest.mock('@components/WorkspacesListRowDisplayName', () => {
    const {Text} = jest.requireActual<typeof ReactNative>('react-native');
    return ({ownerName}: {ownerName: string}) => <Text>{ownerName}</Text>;
});
jest.mock('@components/Tables/WorkspaceListTable/WorkspaceRowBrickRoadIndicator', () => () => null);

// eslint-disable-next-line @typescript-eslint/no-unsafe-return -- react-native-reanimated mock is untyped
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));

jest.mock('@components/OfflineWithFeedback', () => {
    function MockOfflineWithFeedback({children}: {children: React.ReactNode}) {
        return children;
    }
    return MockOfflineWithFeedback;
});

jest.mock('@components/Table/TableContext', () => {
    const ReactLocal = jest.requireActual<typeof React>('react');
    return {
        TableActionsContext: ReactLocal.createContext({showSelectionMenu: jest.fn()}),
        useTableContext: () => ({
            processedData: [{keyForList: 'policy-1'}],
            columns: [{key: 'workspaces'}, {key: 'owner'}, {key: 'type'}, {key: 'actions'}],
            shouldUseNarrowTableLayout: mockUseNarrowTableLayout,
            tableMethods: {
                handleSingleRowSelection: jest.fn(),
                handleMultipleRowSelection: jest.fn(),
            },
            selectionEnabled: false,
            isMobileSelectionEnabled: false,
            shouldEnableSelectionInNarrowPaneModal: false,
            tableListMetadata: {
                hasPageHeader: true,
                columnHeaderPlacement: 'listHeader',
            },
            dynamicGridTemplateColumns: undefined,
            listProps: {},
            shouldFooterRenderAsLastRow: false,
            rowWidth: undefined,
        }),
        useTableRowSemanticID: () => undefined,
    };
});

// Expose the real TableRow via Table.Row so WorkspaceRow exercises real role and assignCellColumnIndexes behavior.
jest.mock('@components/Table', () => {
    const ReactLocal = jest.requireActual<typeof React>('react');
    const RealTableRow = jest.requireActual<{default: React.ComponentType<Record<string, unknown>>}>('@components/Table/TableRow').default;
    return {
        __esModule: true,
        default: {
            Row: (props: Record<string, unknown> & {onWrapperLayout?: () => void}) => {
                mockLastCapturedOnWrapperLayout = props.onWrapperLayout;
                return ReactLocal.createElement(RealTableRow, props);
            },
        },
    };
});

// Keep WebGenericPressable real; map BaseGenericPressable to the exact host tag react-native-web chooses
// (`button` vs `div`) so toggling the host tag unmounts and remounts the entire child tree just like the browser.
jest.mock('@components/Pressable/GenericPressable', () => {
    const WebGenericPressable = jest.requireActual<{default: React.ComponentType<Record<string, unknown>>}>('@components/Pressable/GenericPressable/implementation/index.tsx').default;
    return {
        __esModule: true,
        default: WebGenericPressable,
    };
});

jest.mock('@components/Pressable/GenericPressable/implementation/BaseGenericPressable', () => {
    const ReactLocal = jest.requireActual<typeof React>('react');
    const propsToAccessibilityComponent = jest.requireActual<{default: (props: Record<string, unknown>) => string | undefined}>(
        'react-native-web/dist/modules/AccessibilityUtil/propsToAccessibilityComponent',
    ).default;

    return ReactLocal.forwardRef(
        (
            {
                children,
                onPress,
                onKeyDown,
                role,
                accessibilityRole,
                dataSet,
                accessibilityLabel,
                testID,
            }: {
                children?: React.ReactNode | ((state: {hovered: boolean; pressed: boolean; focused: boolean; isScreenReaderActive: boolean; isDisabled: boolean}) => React.ReactNode);
                onPress?: () => void;
                onKeyDown?: (event: Record<string, unknown>) => void;
                role?: string;
                accessibilityRole?: string;
                dataSet?: Record<string, unknown>;
                accessibilityLabel?: string;
                testID?: string;
            },
            ref: React.ForwardedRef<HTMLElement>,
        ) => {
            const hostTag = propsToAccessibilityComponent({role, accessibilityRole}) ?? 'div';
            const domNodeRef = ReactLocal.useRef<HTMLElement | null>(null);
            if (!domNodeRef.current || domNodeRef.current.tagName.toLowerCase() !== hostTag) {
                domNodeRef.current = globalThis.document.createElement(hostTag);
            }
            if (role) {
                domNodeRef.current.setAttribute('role', role);
            } else {
                domNodeRef.current.removeAttribute('role');
            }
            const domNode = domNodeRef.current;
            ReactLocal.useImperativeHandle(ref, () => domNode);
            mockLastRowHostTag = hostTag;
            mockLastRowElement = domNodeRef.current;
            mockLastRowDataSet = dataSet;
            mockLastRowOnKeyDown = onKeyDown;
            mockLastRowOnPress = onPress;

            const content = typeof children === 'function' ? children({hovered: false, pressed: false, focused: false, isScreenReaderActive: false, isDisabled: false}) : children;
            return ReactLocal.createElement(
                hostTag,
                {
                    role,
                    'aria-label': accessibilityLabel,
                    onPress,
                    testID: testID ?? 'table-row-host',
                },
                content,
            );
        },
    );
});

// Stateful stand-in for WorkspaceRowThreeDotsMenu (ThreeDotsMenu owns isPopupMenuVisible inside its mounted instance).
jest.mock('@components/Tables/WorkspaceListTable/WorkspaceRowThreeDotsMenu', () => {
    const ReactLocal = jest.requireActual<typeof React>('react');
    const {Pressable, Text} = jest.requireActual<typeof ReactNative>('react-native');

    function MockWorkspaceRowThreeDotsMenu({threeDotsMenuRef}: {threeDotsMenuRef: React.RefObject<ThreeDotsMenuHandle | null>}) {
        const [isOpen, setIsOpen] = ReactLocal.useState(false);

        ReactLocal.useEffect(() => {
            mockMenuStats.mounts += 1;
            return () => {
                mockMenuStats.unmounts += 1;
            };
        }, []);

        ReactLocal.useImperativeHandle(threeDotsMenuRef, () => ({
            isPopupMenuVisible: isOpen,
            hidePopoverMenu: () => setIsOpen(false),
            updateMenuPosition: () => {
                mockMenuStats.updateMenuPositionCalls += 1;
            },
        }));

        return (
            <Pressable
                role="button"
                accessibilityLabel="Row menu"
                testID="workspace-row-menu-trigger"
                onPress={() => setIsOpen((prev) => !prev)}
            >
                <Text testID="workspace-row-menu-state">{isOpen ? 'open' : 'closed'}</Text>
            </Pressable>
        );
    }
    return MockWorkspaceRowThreeDotsMenu;
});

function buildItem(overrides: Partial<WorkspaceRowData> = {}): WorkspaceRowData {
    return {
        keyForList: 'policy-1',
        policyID: 'policy-1',
        title: 'Acme Corp',
        isDefault: false,
        isDeleted: false,
        isArchived: false,
        isJoinRequestPending: false,
        shouldAnimateInHighlight: false,
        ownerAccountID: 1,
        ownerName: 'Jane Doe',
        type: CONST.POLICY.TYPE.CORPORATE,
        role: CONST.POLICY.ROLE.ADMIN,
        isEligibleToCopy: false,
        iconType: CONST.ICON_TYPE_AVATAR,
        action: jest.fn(),
        dismissError: jest.fn(),
        ...overrides,
    };
}

function collectCellColumnIndexes(node: React.ReactNode): Array<number | undefined> {
    const result: Array<number | undefined> = [];
    React.Children.forEach(node, (child) => {
        if (!React.isValidElement<{role?: string; 'aria-colindex'?: number; children?: React.ReactNode}>(child)) {
            return;
        }
        if (child.props.role === CONST.ROLE.CELL) {
            result.push(child.props['aria-colindex']);
            return;
        }
        if (child.props.children != null) {
            result.push(...collectCellColumnIndexes(child.props.children));
        }
    });
    return result;
}

describe('WorkspaceTableRow resize across 1024px', () => {
    beforeEach(() => {
        mockMenuStats.mounts = 0;
        mockMenuStats.unmounts = 0;
        mockMenuStats.updateMenuPositionCalls = 0;
        mockLastCapturedOnWrapperLayout = undefined;
        mockLastRowHostTag = undefined;
        mockLastRowElement = undefined;
        mockLastRowDataSet = undefined;
        mockLastRowOnKeyDown = undefined;
        mockLastRowOnPress = undefined;
        mockUseNarrowTableLayout = false;
    });

    it('keeps the row menu mounted and open when resizing across 1024px in both directions', () => {
        const item = buildItem();
        const {rerender} = render(
            <WorkspaceRow
                item={item}
                rowIndex={0}
                shouldUseNarrowTableLayout={false}
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );

        expect(mockLastRowHostTag).toBe('div');
        expect(mockLastRowElement?.getAttribute('role')).toBe(CONST.ROLE.ROW);
        const wideRowElement = mockLastRowElement;

        fireEvent.press(screen.getByTestId('workspace-row-menu-trigger'));
        expect(screen.getByTestId('workspace-row-menu-state').props.children).toBe('open');
        expect(mockMenuStats.mounts).toBe(1);
        expect(mockMenuStats.unmounts).toBe(0);

        // Resize wide -> narrow (1400px -> 1000px)
        mockUseNarrowTableLayout = true;
        rerender(
            <WorkspaceRow
                item={item}
                rowIndex={0}
                shouldUseNarrowTableLayout
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );

        expect(mockLastRowHostTag).toBe('div');
        expect(mockLastRowElement).toBe(wideRowElement);
        expect(mockLastRowElement?.getAttribute('role')).toBe(CONST.ROLE.BUTTON);
        expect(mockLastRowDataSet?.[CONST.SELECTION_SCRAPER_HIDDEN_ELEMENT]).toBe(true);
        expect(mockMenuStats.mounts).toBe(1);
        expect(mockMenuStats.unmounts).toBe(0);
        expect(screen.getByTestId('workspace-row-menu-state').props.children).toBe('open');

        // Resize narrow -> wide (1000px -> 1400px)
        mockUseNarrowTableLayout = false;
        rerender(
            <WorkspaceRow
                item={item}
                rowIndex={0}
                shouldUseNarrowTableLayout={false}
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );

        expect(mockLastRowHostTag).toBe('div');
        expect(mockLastRowElement).toBe(wideRowElement);
        expect(mockLastRowElement?.getAttribute('role')).toBe(CONST.ROLE.ROW);
        expect(mockMenuStats.mounts).toBe(1);
        expect(mockMenuStats.unmounts).toBe(0);
        expect(screen.getByTestId('workspace-row-menu-state').props.children).toBe('open');
    });

    it('preserves pending join request visibility, wrapper layout repositioning, and row press action', () => {
        const action = jest.fn();
        const item = buildItem({action});
        const {rerender} = render(
            <WorkspaceRow
                item={item}
                rowIndex={0}
                shouldUseNarrowTableLayout={false}
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );

        mockLastCapturedOnWrapperLayout?.();
        expect(mockMenuStats.updateMenuPositionCalls).toBe(1);

        fireEvent.press(screen.getByTestId('table-row-host'));
        expect(action).toHaveBeenCalledTimes(1);

        const pendingItem = buildItem({isJoinRequestPending: true});
        rerender(
            <WorkspaceRow
                item={pendingItem}
                rowIndex={0}
                shouldUseNarrowTableLayout={false}
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );
        expect(screen.queryByTestId('workspace-row-menu-trigger')).toBeNull();

        mockUseNarrowTableLayout = true;
        rerender(
            <WorkspaceRow
                item={pendingItem}
                rowIndex={0}
                shouldUseNarrowTableLayout
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );
        expect(screen.queryByTestId('workspace-row-menu-trigger')).toBeNull();
    });

    it('activates narrow non-native rows once on Enter and Space via PressResponder without duplicate onKeyDown', () => {
        const PressResponder = jest.requireActual<{
            default: new (config: {onPress?: () => void; disabled?: boolean}) => {
                getEventHandlers: () => {onKeyDown: (event: Record<string, unknown>) => void};
                reset: () => void;
            };
        }>('react-native-web/dist/modules/usePressEvents/PressResponder').default;

        const action = jest.fn();
        const item = buildItem({action});
        mockUseNarrowTableLayout = true;
        render(
            <WorkspaceRow
                item={item}
                rowIndex={0}
                shouldUseNarrowTableLayout
                onDeleteWorkspace={jest.fn()}
                onArchiveWorkspace={jest.fn()}
            />,
        );

        const rowTarget = mockLastRowElement;
        expect(rowTarget?.tagName.toLowerCase()).toBe('div');
        expect(rowTarget?.getAttribute('role')).toBe(CONST.ROLE.BUTTON);
        // Avoid double-firing alongside react-native-web's PressResponder on <div role="button">.
        expect(mockLastRowOnKeyDown).toBeUndefined();
        if (!rowTarget) {
            throw new Error('Expected rowTarget DOM node');
        }

        const buttonTag = CONST.ROLE.BUTTON;
        const childTarget = globalThis.document.createElement(buttonTag);
        childTarget.type = 'button';
        rowTarget.appendChild(childTarget);
        globalThis.document.body.appendChild(rowTarget);

        const responder = new PressResponder({onPress: mockLastRowOnPress, disabled: false});
        const handlers = responder.getEventHandlers();

        try {
            const dispatchKey = (target: HTMLElement, key: string) => {
                const preventDefault = jest.fn();
                const stopPropagation = jest.fn();
                handlers.onKeyDown({key, target, preventDefault, stopPropagation, persist: jest.fn(), nativeEvent: {type: 'keydown'}});
                const keyup = new KeyboardEvent('keyup', {key, bubbles: true});
                target.dispatchEvent(keyup);
                return {preventDefault, stopPropagation};
            };

            dispatchKey(rowTarget, CONST.KEYBOARD_SHORTCUTS.ENTER.shortcutKey);
            expect(action).toHaveBeenCalledTimes(1);

            const spaceEvent = dispatchKey(rowTarget, CONST.KEYBOARD_SHORTCUTS.SPACE.trigger.DEFAULT.input);
            expect(spaceEvent.preventDefault).toHaveBeenCalledTimes(1);
            expect(action).toHaveBeenCalledTimes(2);

            dispatchKey(childTarget, CONST.KEYBOARD_SHORTCUTS.ENTER.shortcutKey);
            expect(action).toHaveBeenCalledTimes(2);
        } finally {
            responder.reset();
            rowTarget.remove();
        }
    });

    it('keeps Fragment tree shape and null keys when assignCellColumnIndexes numbers wide-layout cells', () => {
        const cell = () => React.createElement('div', {role: CONST.ROLE.CELL});
        const rowCells = React.createElement(React.Fragment, null, false, React.createElement(React.Fragment, null, cell(), cell(), cell(), cell()));
        const tagged = assignCellColumnIndexes(rowCells);

        expect(Array.isArray(tagged)).toBe(false);
        expect(React.isValidElement(tagged) && tagged.type === React.Fragment).toBe(true);
        expect(React.isValidElement(tagged) ? tagged.key : 'missing').toBeNull();
        expect(collectCellColumnIndexes(tagged)).toEqual([1, 2, 3, 4]);
    });
});
