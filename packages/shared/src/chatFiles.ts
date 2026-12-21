// What a chat takes as a file (chat-like-whatsapp.md, phase 3), one rule for the
// engine that stores it and the app that offers it: the clip, and what another
// app shares into Ghostaff (share-sheet.md). Pure, no I/O.

/** Photos, documents, sheets, slides, text, a zip, a short video. */
export const CHAT_FILE_TYPES = /^(image\/(jpeg|png|webp|heic|gif)|application\/(pdf|zip|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.oasis\.opendocument\.[a-z.]+)|text\/(plain|csv)|video\/(mp4|quicktime))$/;

/** Up to 25 MB a file, the bucket's own limit. */
export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024;
