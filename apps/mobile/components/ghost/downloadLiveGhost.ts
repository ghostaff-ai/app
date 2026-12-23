/** The live ghost's code and three.js, a file of its own on the web. A failed download is asked for again next time. */
export const downloadLiveGhost = async () => (await import('./LiveGhost')).LiveGhost;
