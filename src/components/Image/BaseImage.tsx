import useCachedImageSource from '@hooks/useCachedImageSource';

import getImageRecyclingKey from '@libs/getImageRecyclingKey';

import {AttachmentStateContext} from '@pages/media/AttachmentModalScreen/AttachmentModalBaseContent/AttachmentStateContextProvider';

import type {ImageLoadEventData} from 'expo-image';

import {Image as ExpoImage} from 'expo-image';
import React, {useContext, useEffect, useState} from 'react';

import type {BaseImageProps} from './types';

function BaseImage({onLoad, onLoadStart, source, style, recyclingKey, ...props}: BaseImageProps) {
    const cachedSource = useCachedImageSource(typeof source === 'object' && !Array.isArray(source) ? source : undefined);
    const nextResolvedSource = cachedSource !== undefined ? cachedSource : source;
    const nextResolvedSourceKey =
        nextResolvedSource && typeof nextResolvedSource === 'object' && !Array.isArray(nextResolvedSource) && 'uri' in nextResolvedSource
            ? nextResolvedSource.uri
            : getImageRecyclingKey(nextResolvedSource ?? undefined);
    const [previousLoaded, setPreviousLoaded] = useState<{recyclingKey: string; sourceKey: string | undefined; source: NonNullable<BaseImageProps['source']>}>();

    if (
        recyclingKey &&
        cachedSource !== null &&
        nextResolvedSource &&
        (previousLoaded?.recyclingKey !== recyclingKey || previousLoaded.sourceKey !== nextResolvedSourceKey)
    ) {
        setPreviousLoaded({recyclingKey, sourceKey: nextResolvedSourceKey, source: nextResolvedSource});
    }

    // Keep showing the previously loaded picture for the same attachment while the auth-image cache fetches the remote URL.
    const isPendingSamePicture = cachedSource === null && !!recyclingKey && previousLoaded?.recyclingKey === recyclingKey;
    const resolvedSource = isPendingSamePicture ? previousLoaded.source : nextResolvedSource;

    const {setAttachmentLoaded, isAttachmentLoaded} = useContext(AttachmentStateContext);
    useEffect(() => {
        if (isAttachmentLoaded?.(source)) {
            return;
        }

        setAttachmentLoaded?.(source, false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!source) {
            return;
        }
        // expo-image doesn't support onLoadStart on web, so we call it manually when the source changes, matching react-native-web's Image behavior
        onLoadStart?.();
    }, [source, onLoadStart]);

    const imageLoadedSuccessfully = (event: ImageLoadEventData) => {
        setAttachmentLoaded?.(source, true);
        if (!onLoad) {
            return;
        }

        // We override `onLoad`, so both web and native have the same signature
        const {width, height} = event.source;
        onLoad({nativeEvent: {width, height}});
    };

    return (
        <ExpoImage
            // Only subscribe to onLoad when a handler is provided to avoid unnecessary event registrations, optimizing performance.
            onLoad={onLoad ? imageLoadedSuccessfully : undefined}
            source={resolvedSource}
            recyclingKey={recyclingKey ?? getImageRecyclingKey(source)}
            style={style}
            {...props}
        />
    );
}

export default BaseImage;
