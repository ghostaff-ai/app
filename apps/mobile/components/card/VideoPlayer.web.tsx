// A video on the web: the browser's own player. Not expo-video's: on the web it passes the sound through Web
// Audio, which is silent for a file on another host that doesn't send CORS headers, as a customer's bucket.

export function VideoPlayer({ link, height, onError }: { link: string; height: number; onError: () => void }) {
  return (
    <video
      data-testid="video"
      src={link}
      controls
      playsInline
      preload="metadata"
      aria-label="Vídeo"
      onError={onError}
      style={{ display: 'block', margin: '0 auto', maxWidth: '100%', maxHeight: height, borderRadius: 18, background: '#000' }}
    />
  );
}
