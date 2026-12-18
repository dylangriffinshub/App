import type PressableProps from '@components/Pressable/GenericPressable/types';

import React from 'react';

import GenericPressable from './BaseGenericPressable';

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- shouldRenderAsNonNativeButton is used on web only
function NativeGenericPressable({ref, shouldRenderAsNonNativeButton, ...props}: PressableProps) {
    return (
        <GenericPressable
            focusable
            accessible
            {...props}
            ref={ref}
            accessibilityHint={props.accessibilityHint ?? props.accessibilityLabel}
        />
    );
}

export default NativeGenericPressable;
