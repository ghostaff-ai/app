// Choosing a chat's export on a computer (docs/plans/ongoing/chat-import.md): its folder, or a .zip of it. Web
// only: expo-document-picker opens no folders. Nothing is read until it is asked for.

/** The files chosen, or null when the window was closed. */
export function pickExport(kind: 'folder' | 'zip'): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (kind === 'folder') input.webkitdirectory = true;
    else input.accept = '.zip,application/zip';
    input.onchange = () => resolve(input.files?.length ? [...input.files] : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
