const MAX_CACHED_IMAGES = 128;
const images = new Map<string, HTMLImageElement>();

/**
 * Keep the actual <img> element for a block across page renders. Re-creating an
 * <img> makes Chromium re-decode (and sometimes refetch) the bitmap even when
 * the HTTP response is cacheable, which produces the visible reload on every
 * page switch. The element is detached when a page is cleared and reattached
 * here; it keeps its decoded bitmap and in-flight request.
 */
export function cachedImageElement(key: string, src: string, alt: string): HTMLImageElement {
  let image = images.get(key);
  if (!image || image.dataset.cacheSource !== src) {
    image = new Image();
    image.decoding = 'async';
    image.dataset.cacheSource = src;
    image.addEventListener('error', () => {
      if (images.get(key) === image) images.delete(key);
    }, { once: true });
    image.src = src;
    images.set(key, image);
  }
  image.alt = alt;
  images.delete(key);
  images.set(key, image);
  if (images.size > MAX_CACHED_IMAGES) {
    for (const [candidateKey, candidate] of images) {
      if (!candidate.isConnected) { images.delete(candidateKey); break; }
    }
  }
  return image;
}
