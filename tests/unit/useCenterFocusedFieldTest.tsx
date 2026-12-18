import {act, render, renderHook} from '@testing-library/react-native';

import useCenterFocusedField from '@components/ReportActionItem/MoneyRequestViewFields/useCenterFocusedField/index.native';
import {KeyboardShownRefContext} from '@components/withKeyboardState';

import CONST from '@src/CONST';

import type {ReactNode} from 'react';
import type {AppStateStatus} from 'react-native';
import type * as Reanimated from 'react-native-reanimated';
import type * as Worklets from 'react-native-worklets';

import React from 'react';
import {AppState, TextInput, View} from 'react-native';

type KeyboardEventPayload = {height: number; progress: number};
type KeyboardHandlerCallbacks = {
    onStart?: (event: KeyboardEventPayload) => void;
    onMove?: (event: KeyboardEventPayload) => void;
    onEnd?: (event: KeyboardEventPayload) => void;
};

const registeredKeyboardHandlers: KeyboardHandlerCallbacks[] = [];
const mockReanimatedScrollTo = jest.fn();

jest.mock('react-native-keyboard-controller', () => ({
    useKeyboardHandler: (handlers: KeyboardHandlerCallbacks) => {
        registeredKeyboardHandlers.push(handlers);
    },
}));

jest.mock('react-native-worklets', () => {
    const actual = jest.requireActual<typeof Worklets>('react-native-worklets/src/mock');
    return {
        ...actual,
        scheduleOnRN: <Args extends unknown[]>(fn: (...args: Args) => void, ...args: Args) => {
            fn(...args);
        },
    };
});

jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual<typeof Reanimated>('react-native-reanimated/mock');
    return {
        ...actual,
        scrollTo: (...args: unknown[]) => {
            mockReanimatedScrollTo(...args);
        },
        useAnimatedRef: () => Object.assign(jest.fn(), {current: null}),
    };
});

jest.mock('@hooks/useSafeAreaPaddings', () => ({
    __esModule: true,
    default: () => ({paddingBottom: 0}),
}));

const mockScrollToOffset = jest.fn();
const mockScrollOffsetRef = {current: 340};
const mockIsKeyboardShownRef = {current: false};

const mockScroller = {
    scrollTo: jest.fn(),
    measureInWindow: jest.fn((cb: (x: number, y: number, w: number, h: number) => void) => {
        cb(0, 100, 400, 340);
    }),
};

const mockList = {
    getNativeScrollRef: () => mockScroller,
    getAbsoluteLastScrollOffset: () => mockScrollOffsetRef.current,
    scrollToOffset: mockScrollToOffset,
};

jest.mock('@pages/inbox/ActionListContext', () => ({
    useActionListContext: () => ({
        scrollOffsetRef: mockScrollOffsetRef,
        getListRef: () => ({current: mockList}),
    }),
}));

function wrapper({children}: {children: ReactNode}) {
    return <KeyboardShownRefContext.Provider value={mockIsKeyboardShownRef}>{children}</KeyboardShownRefContext.Provider>;
}

function attachFieldMeasurement(fieldRef: React.RefObject<React.ComponentRef<typeof View> | null>, topY: number, height = 68) {
    render(<View ref={fieldRef} />);
    const node = fieldRef.current;
    if (!node) {
        throw new Error('Expected field ref to attach to rendered View');
    }
    jest.spyOn(node, 'measureInWindow').mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) => {
        cb(0, topY, 400, height);
    });
}

function createNativeInputRef(): NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>> {
    const inputRef = React.createRef<React.ComponentRef<typeof TextInput>>();
    render(
        <TextInput
            ref={inputRef}
            accessibilityLabel="test input"
        />,
    );
    if (!inputRef.current) {
        throw new Error('Expected TextInput ref to attach');
    }
    return inputRef.current;
}

describe('useCenterFocusedField (native)', () => {
    let appStateListeners: Array<(state: AppStateStatus) => void>;
    let removeSpies: jest.Mock[];
    let addEventListenerSpy: jest.SpyInstance;
    let currentlyFocusedInputSpy: jest.SpyInstance;
    let currentNativeInput: ReturnType<typeof TextInput.State.currentlyFocusedInput>;
    let descriptionInput: NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>>;
    let merchantInput: NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>>;
    let composerInput: NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>>;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        registeredKeyboardHandlers.length = 0;
        appStateListeners = [];
        removeSpies = [];
        descriptionInput = createNativeInputRef();
        merchantInput = createNativeInputRef();
        composerInput = createNativeInputRef();
        currentNativeInput = descriptionInput;
        mockScrollOffsetRef.current = 340;
        mockIsKeyboardShownRef.current = false;
        mockScroller.measureInWindow.mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) => {
            cb(0, 100, 400, 340);
        });
        Object.defineProperty(AppState, 'currentState', {configurable: true, value: 'active'});
        addEventListenerSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
            appStateListeners.push(listener);
            const remove = jest.fn();
            removeSpies.push(remove);
            return {remove};
        });
        currentlyFocusedInputSpy = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockImplementation(() => currentNativeInput);
    });

    afterEach(() => {
        currentlyFocusedInputSpy.mockRestore();
        addEventListenerSpy.mockRestore();
        jest.useRealTimers();
    });

    const emitAppState = (nextState: AppStateStatus) => {
        for (const listener of appStateListeners) {
            listener(nextState);
        }
    };

    const getLatestKeyboardHandler = () => {
        const handler = registeredKeyboardHandlers.at(-1);
        if (!handler) {
            throw new Error('Expected keyboard handler to be registered');
        }
        return handler;
    };

    it('re-centers the focused field after background/resume when the keyboard remains open', () => {
        const {result} = renderHook(() => useCenterFocusedField(), {wrapper});
        attachFieldMeasurement(result.current.fieldRef, 420);

        act(() => {
            result.current.centerField();
        });
        act(() => {
            const handler = getLatestKeyboardHandler();
            handler.onStart?.({height: 320, progress: 0});
            handler.onEnd?.({height: 320, progress: 1});
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });
        mockScrollToOffset.mockClear();

        // Simulate list displaced to visual top during background/resume while focus is preserved and keyboard stays open.
        mockScrollOffsetRef.current = 660;
        mockIsKeyboardShownRef.current = true;
        attachFieldMeasurement(result.current.fieldRef, 488);

        act(() => {
            emitAppState('background');
            emitAppState('active');
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });

        // List center is 100 + 340 / 2 = 270; field center is 488 + 34 = 522 -> distanceBelowTarget = 252 -> offset = 660 - 252 = 408.
        expect(mockScrollToOffset).toHaveBeenCalledWith({offset: 408, animated: true});
    });

    it('re-arms keyboard following after background/resume when the keyboard hid while backgrounded', () => {
        const {result} = renderHook(() => useCenterFocusedField(), {wrapper});
        attachFieldMeasurement(result.current.fieldRef, 420);

        act(() => {
            result.current.centerField();
        });
        act(() => {
            const handler = getLatestKeyboardHandler();
            handler.onStart?.({height: 320, progress: 0});
            handler.onEnd?.({height: 320, progress: 1});
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });
        mockReanimatedScrollTo.mockClear();
        mockScrollToOffset.mockClear();

        // Keyboard hid while backgrounded so list grew back to 660px and offset clamped to 340.
        mockIsKeyboardShownRef.current = false;
        mockScrollOffsetRef.current = 340;
        mockScroller.measureInWindow.mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) => {
            cb(0, 100, 400, 660);
        });
        attachFieldMeasurement(result.current.fieldRef, 488);

        act(() => {
            emitAppState('background');
            const handler = getLatestKeyboardHandler();
            handler.onEnd?.({height: 0, progress: 0});
            emitAppState('active');
        });

        // Keyboard reopens on resume without firing onFocus again.
        act(() => {
            const handler = getLatestKeyboardHandler();
            handler.onStart?.({height: 320, progress: 0});
            handler.onMove?.({height: 160, progress: 0.5});
            handler.onEnd?.({height: 320, progress: 1});
        });

        expect(mockReanimatedScrollTo).toHaveBeenCalledWith(expect.anything(), 0, 374, false);
        expect(mockReanimatedScrollTo).toHaveBeenCalledWith(expect.anything(), 0, 408, false);
    });

    it('does not re-center after background/resume once the field blurred or another input took focus', () => {
        const {result} = renderHook(() => useCenterFocusedField(), {wrapper});
        attachFieldMeasurement(result.current.fieldRef, 488);

        act(() => {
            currentNativeInput = descriptionInput;
            result.current.centerField();
        });
        mockIsKeyboardShownRef.current = true;
        mockScrollOffsetRef.current = 660;

        // First case: focus cleared (blur) before backgrounding.
        currentNativeInput = undefined;
        act(() => {
            emitAppState('background');
            emitAppState('active');
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });

        // Second case: focus moved to an unrelated input (e.g. composer) after refocusing description.
        act(() => {
            currentNativeInput = descriptionInput;
            result.current.centerField();
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });
        mockScrollToOffset.mockClear();
        currentNativeInput = composerInput;
        act(() => {
            emitAppState('background');
            emitAppState('active');
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });

        expect(mockScrollToOffset).not.toHaveBeenCalled();
        expect(mockReanimatedScrollTo).not.toHaveBeenCalled();
    });

    it('re-centers only the most recently focused sibling field after background/resume', () => {
        const descriptionHook = renderHook(() => useCenterFocusedField(), {wrapper});
        const merchantHook = renderHook(() => useCenterFocusedField(), {wrapper});
        attachFieldMeasurement(descriptionHook.result.current.fieldRef, 488);
        attachFieldMeasurement(merchantHook.result.current.fieldRef, 388);

        act(() => {
            currentNativeInput = descriptionInput;
            descriptionHook.result.current.centerField();
            currentNativeInput = merchantInput;
            merchantHook.result.current.centerField();
        });
        mockIsKeyboardShownRef.current = true;
        mockScrollOffsetRef.current = 660;
        mockScrollToOffset.mockClear();

        act(() => {
            emitAppState('background');
            emitAppState('active');
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });

        // Merchant center is 388 + 34 = 422, list center is 270 -> distanceBelowTarget = 152 -> offset = 660 - 152 = 508.
        expect(mockScrollToOffset).toHaveBeenCalledTimes(1);
        expect(mockScrollToOffset).toHaveBeenCalledWith({offset: 508, animated: true});
    });

    it('preserves focus across rerenders and removes the AppState listener on unmount', () => {
        const {result, rerender, unmount} = renderHook(() => useCenterFocusedField(), {wrapper});
        attachFieldMeasurement(result.current.fieldRef, 488);

        act(() => {
            result.current.centerField();
        });
        rerender({});
        mockIsKeyboardShownRef.current = true;
        mockScrollOffsetRef.current = 660;
        mockScrollToOffset.mockClear();

        act(() => {
            emitAppState('background');
            emitAppState('active');
            jest.advanceTimersByTime(CONST.ANIMATION_IN_TIMING);
        });

        expect(mockScrollToOffset).toHaveBeenCalledTimes(1);

        unmount();
        expect(removeSpies[0]).toHaveBeenCalledTimes(1);
    });
});
