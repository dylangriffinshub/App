import {fireEvent, render, screen} from '@testing-library/react-native';

import ComposeProviders from '@components/ComposeProviders';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import OnyxListItemProvider from '@components/OnyxListItemProvider';
import PressableWithoutFeedback from '@components/Pressable/PressableWithoutFeedback';
import Text from '@components/Text';
import BaseTextInputImplementation from '@components/TextInput/BaseTextInput/implementation';

import variables from '@styles/variables';

import type {StyleProp, TextInputProps, TextStyle, ViewStyle} from 'react-native';

import React from 'react';
import {StyleSheet} from 'react-native';

jest.mock('@libs/getPlatform', () => jest.fn(() => 'ios'));

jest.mock('@components/RNTextInput', () => {
    const ReactMock = jest.requireActual<typeof React>('react');
    function MockInput(props: TextInputProps) {
        return ReactMock.createElement('TextInput', props);
    }
    return {__esModule: true, default: MockInput};
});

const MAX_AUTO_GROW_HEIGHT = 305;
const DESCRIPTION_LINE = 'Uhdjdjdjdkdkdkdjdjdkdkfjdjdjdjdjdkdkfkfkfnfndnfjfjfkd';

function renderNativeAutoGrowInput(onContentSizeChange?: jest.Mock) {
    return render(
        <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
            <BaseTextInputImplementation
                testID="editor"
                autoGrowHeight
                maxAutoGrowHeight={MAX_AUTO_GROW_HEIGHT}
                value={DESCRIPTION_LINE}
                inputStyle={{paddingTop: 15, paddingBottom: 8}}
                textInputContainerStyles={{paddingTop: 12}}
                onContentSizeChange={onContentSizeChange}
            />
        </ComposeProviders>,
    );
}

function getContainerHeight(): ViewStyle['height'] {
    const props = screen.UNSAFE_getByType(PressableWithoutFeedback).props as {style?: StyleProp<ViewStyle>};
    return StyleSheet.flatten(props.style)?.height;
}

function getInputStyle(): TextStyle | null | undefined {
    const props = screen.getByTestId('editor').props as {style?: StyleProp<TextStyle>};
    return StyleSheet.flatten(props.style);
}

function emitMeasurementLayout(height: number, width = 374) {
    const hiddenTexts = screen.UNSAFE_getAllByType(Text);
    const measurementText = hiddenTexts.at(-1);
    if (!measurementText) {
        throw new Error('Expected hidden measurement Text element');
    }
    fireEvent(measurementText, 'layout', {nativeEvent: {layout: {height, width}}});
}

function emitContentSizeChange(height: number, width = 356) {
    fireEvent(screen.getByTestId('editor'), 'contentSizeChange', {nativeEvent: {contentSize: {height, width}}});
}

describe('Native autoGrowHeight content sizing', () => {
    it('stays single-line when the hidden measurement wraps early while the input reports one line', () => {
        const onContentSizeChange = jest.fn();
        renderNativeAutoGrowInput(onContentSizeChange);

        // Hidden measurement reports a premature 2-line height (20 * 2 + 15 + 8 = 63)
        emitMeasurementLayout(63);
        // Real native input reports it still fits on 1 line (20pt)
        emitContentSizeChange(20);

        expect(onContentSizeChange).toHaveBeenCalledTimes(1);
        expect(getContainerHeight()).toBe(variables.componentSizeLarge);
        expect(getInputStyle()).toEqual(
            expect.objectContaining({
                maxHeight: MAX_AUTO_GROW_HEIGHT - 18,
                alignSelf: 'flex-start',
                overflow: 'hidden',
            }),
        );
        expect(getInputStyle()?.height).toBeUndefined();
    });

    it('grows to two lines when the input content wraps, clamps at maxAutoGrowHeight, and shrinks back', () => {
        renderNativeAutoGrowInput();

        emitMeasurementLayout(63);
        emitContentSizeChange(20);
        expect(getContainerHeight()).toBe(variables.componentSizeLarge);

        // Wrapping to line 2 expands container to 40 + 15 + 8 + 8 = 71
        emitContentSizeChange(40);
        expect(getContainerHeight()).toBe(71);

        // Exceeding maxAutoGrowHeight flips to scrolling (`overflow: 'visible'` on native) while keeping maxHeight/alignSelf unpinned so shrinking still fires
        emitContentSizeChange(400);
        expect(getContainerHeight()).toBe(MAX_AUTO_GROW_HEIGHT);
        expect(getInputStyle()).toEqual(
            expect.objectContaining({
                maxHeight: MAX_AUTO_GROW_HEIGHT - 18,
                alignSelf: 'flex-start',
                overflow: 'visible',
            }),
        );
        expect(getInputStyle()?.height).toBeUndefined();

        // Shrinking back to one line collapses container back to componentSizeLarge
        emitContentSizeChange(20);
        expect(getContainerHeight()).toBe(variables.componentSizeLarge);
    });
});
