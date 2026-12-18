import CONST from '@src/CONST';

import {Platform} from 'react-native';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';

import type SaveTextFile from './types';

const saveTextFile: SaveTextFile = async ({fileName, content}) => {
    const path = `${RNFS.CachesDirectoryPath}/${fileName}`;
    let shouldUnlink = true;
    try {
        await RNFS.writeFile(path, content, 'utf8');
        const result = await Share.open({
            url: `file://${path}`,
            type: CONST.SHARE_FILE_MIMETYPE.TEXT,
            failOnCancel: false,
        });
        // On Android, Share.open resolves via TargetChosenReceiver when a target app is selected, before the
        // receiving app reads the FileProvider URI. Deleting immediately causes FileNotFoundException.
        if (Platform.OS === 'android' && result.success) {
            shouldUnlink = false;
        }
    } finally {
        if (shouldUnlink) {
            await RNFS.unlink(path).catch(() => {
                // A leftover cache file is harmless because the operating system can reclaim it.
            });
        }
    }
};

export default saveTextFile;
