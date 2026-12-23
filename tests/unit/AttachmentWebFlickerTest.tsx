import {render} from '@testing-library/react-native';

import type BaseImageNative from '@components/Image/BaseImage.native';

import useCachedImageSource from '@hooks/useCachedImageSource';

import type * as AttachmentActionsType from '@libs/actions/Attachment';
import CacheAPI from '@libs/CacheAPI';
import {validateImageForCorruption} from '@libs/fileDownload/FileUtils';

import type {ImageProps as ExpoImageProps} from 'expo-image';

import React from 'react';
import ImageSize from 'react-native-image-size';
import Onyx from 'react-native-onyx';

import createMock from '../utils/createMock';

// Jest resolves platform-split modules to .native files, so load the web BaseImage and Attachment actions explicitly.
const BaseImageWeb = jest.requireActual<{default: typeof BaseImageNative}>('@components/Image/BaseImage.tsx').default;
const AttachmentActionsWeb = jest.requireActual<typeof AttachmentActionsType>('@libs/actions/Attachment/index.ts');

const mockExpoImage = jest.fn<null, [props: ExpoImageProps]>(() => null);
jest.mock('expo-image', () => ({
    get Image() {
        return mockExpoImage;
    },
}));

jest.mock('@hooks/useCachedImageSource', () => ({
    __esModule: true,
    default: jest.fn(),
}));

jest.mock('react-native-image-size', () => ({
    getSize: jest.fn(),
}));

jest.mock('@libs/CacheAPI', () => ({
    __esModule: true,
    default: {
        put: jest.fn(() => Promise.resolve()),
        get: jest.fn(),
        remove: jest.fn(() => Promise.resolve()),
        clear: jest.fn(() => Promise.resolve()),
    },
}));

const mockUseCachedImageSource = jest.mocked(useCachedImageSource);
const mockGetSize = jest.mocked(ImageSize.getSize);
const mockCacheGet = jest.mocked(CacheAPI.get);

function lastExpoImageProps(): ExpoImageProps {
    const props = mockExpoImage.mock.calls.at(-1)?.[0];
    if (!props) {
        throw new Error('expo-image was not rendered');
    }
    return props;
}

describe('Web attachment send flicker prevention', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Onyx, 'set').mockResolvedValue(undefined);
        jest.spyOn(Onyx, 'setCollection').mockResolvedValue(undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('validateImageForCorruption', () => {
        it('resolves with decoded image width and height', async () => {
            mockGetSize.mockResolvedValueOnce({width: 1084, height: 180});

            const size = await validateImageForCorruption({name: 'filmstrip.png', uri: 'blob:http://localhost/filmstrip'});

            expect(size).toEqual({width: 1084, height: 180});
        });
    });

    describe('Attachment web cache', () => {
        const attachmentID = '987654321';
        const liveBlobUri = 'blob:https://staging.new.expensify.com/live-upload';
        const mintedBlobUri = 'blob:https://staging.new.expensify.com/minted-copy';

        beforeEach(() => {
            jest.spyOn(global, 'fetch').mockResolvedValue(
                createMock<Response>({
                    ok: true,
                    // eslint-disable-next-line @typescript-eslint/naming-convention
                    headers: new Headers({'content-type': 'image/png'}),
                }),
            );
            mockCacheGet.mockResolvedValue(
                createMock<Response>({
                    blob: jest.fn().mockResolvedValue(new Blob(['img'], {type: 'image/png'})),
                }),
            );
            jest.spyOn(global.URL, 'createObjectURL').mockReturnValue(mintedBlobUri);
        });

        it('keeps the live blob URI within the same session and falls back to CacheAPI after remove or clear', async () => {
            const createObjectURLSpy = jest.spyOn(global.URL, 'createObjectURL');
            await AttachmentActionsWeb.cacheAttachment({attachmentID, uri: liveBlobUri});

            const sameSessionUri = await AttachmentActionsWeb.getCachedAttachment({attachmentID, attachment: undefined, currentSource: liveBlobUri});
            expect(sameSessionUri).toBe(liveBlobUri);
            expect(mockCacheGet).not.toHaveBeenCalled();
            expect(createObjectURLSpy).not.toHaveBeenCalled();

            await AttachmentActionsWeb.removeCachedAttachment({attachmentID});
            const afterRemoveUri = await AttachmentActionsWeb.getCachedAttachment({attachmentID, attachment: undefined, currentSource: liveBlobUri});
            expect(afterRemoveUri).toBe(mintedBlobUri);
            expect(mockCacheGet).toHaveBeenCalledTimes(1);

            await AttachmentActionsWeb.cacheAttachment({attachmentID, uri: liveBlobUri});
            await AttachmentActionsWeb.clearCachedAttachments();
            const afterClearUri = await AttachmentActionsWeb.getCachedAttachment({attachmentID, attachment: undefined, currentSource: liveBlobUri});
            expect(afterClearUri).toBe(mintedBlobUri);
            expect(mockCacheGet).toHaveBeenCalledTimes(2);
        });
    });

    describe('BaseImage on web during remote auth-cache fetch', () => {
        const localSource = {uri: 'blob:https://staging.new.expensify.com/optimistic'};
        const remoteSource = {
            uri: 'https://staging.new.expensify.com/staging/chat-attachments/1/shot.jpg',
            headers: {
                // eslint-disable-next-line @typescript-eslint/naming-convention
                'X-Auth-Token': 'token',
            },
        };
        const resolvedRemoteSource = {uri: 'blob:https://staging.new.expensify.com/cached-remote'};

        it('keeps showing the previously loaded source while useCachedImageSource returns null for the same recyclingKey', () => {
            mockUseCachedImageSource.mockReturnValue(localSource);
            const {rerender} = render(
                <BaseImageWeb
                    source={localSource}
                    recyclingKey="att-1"
                />,
            );
            expect(lastExpoImageProps().source).toEqual(localSource);
            expect(lastExpoImageProps().recyclingKey).toBe('att-1');

            // Remote URL arrives and auth-image cache fetch is in flight (returns null)
            mockUseCachedImageSource.mockReturnValue(null);
            rerender(
                <BaseImageWeb
                    source={remoteSource}
                    recyclingKey="att-1"
                />,
            );
            expect(lastExpoImageProps().source).toEqual(localSource);
            expect(lastExpoImageProps().recyclingKey).toBe('att-1');

            // Auth-image cache fetch finishes and resolves to a cached blob URL
            mockUseCachedImageSource.mockReturnValue(resolvedRemoteSource);
            rerender(
                <BaseImageWeb
                    source={remoteSource}
                    recyclingKey="att-1"
                />,
            );
            expect(lastExpoImageProps().source).toEqual(resolvedRemoteSource);
            expect(lastExpoImageProps().recyclingKey).toBe('att-1');
        });

        it('does not retain the previous source when recyclingKey changes or is omitted', () => {
            mockUseCachedImageSource.mockReturnValue(localSource);
            const {rerender} = render(
                <BaseImageWeb
                    source={localSource}
                    recyclingKey="att-1"
                />,
            );
            expect(lastExpoImageProps().source).toEqual(localSource);

            mockUseCachedImageSource.mockReturnValue(null);
            rerender(
                <BaseImageWeb
                    source={remoteSource}
                    recyclingKey="att-2"
                />,
            );
            expect(lastExpoImageProps().source).toBeNull();
            expect(lastExpoImageProps().recyclingKey).toBe('att-2');

            rerender(<BaseImageWeb source={remoteSource} />);
            expect(lastExpoImageProps().source).toBeNull();
            expect(lastExpoImageProps().recyclingKey).toBe(remoteSource.uri);
        });
    });
});
