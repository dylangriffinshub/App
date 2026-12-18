/**
 * Delay before revoking a Blob URL after triggering a download click.
 * Mobile Safari shows a confirmation sheet before reading the Blob URL, so a 0 ms timer revokes it before the user taps Download.
 */
const OBJECT_URL_REVOKE_DELAY_MS = 60_000;

const createDownloadLink = (href: string, fileName: string) => {
    const link = document.createElement('a');
    link.href = href;
    link.style.display = 'none';
    link.download = fileName;
    document.body.appendChild(link);

    try {
        link.click();
    } finally {
        // Browsers read Blob URLs asynchronously after click() (and iOS Safari waits for confirmation), so defer revocation.
        setTimeout(() => URL.revokeObjectURL(href), OBJECT_URL_REVOKE_DELAY_MS);
        link.remove();
    }
};

export default createDownloadLink;
