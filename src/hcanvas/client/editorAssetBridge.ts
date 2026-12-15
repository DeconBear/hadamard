export interface EditorAsset {
  id: string;
  name: string;
  mime: string;
  size: number;
  url: string;
}

let sequence = 0;

/** Upload through the top-level Hcanvas window, which owns the API token. */
export function uploadEditorAsset(doc: Document, file: File): Promise<EditorAsset> {
  if (file.size > 32 * 1024 * 1024) return Promise.reject(new Error('File exceeds the 32 MB asset limit'));
  const view = doc.defaultView;
  if (!view) return Promise.reject(new Error('The editor window is not available'));
  const requestId = 'asset_upload_' + Date.now().toString(36) + '_' + (++sequence).toString(36);
  return new Promise<EditorAsset>((resolve, reject) => {
    const timeout = setTimeout(() => {
      view.removeEventListener('message', onMessage);
      reject(new Error('Asset upload timed out'));
    }, 45_000);
    const onMessage = (event: MessageEvent): void => {
      const data = event.data as { type?: string; requestId?: string; asset?: EditorAsset; error?: string } | null;
      if (data?.type !== 'hcanvas:editor-asset-upload-result' || data.requestId !== requestId) return;
      clearTimeout(timeout);
      view.removeEventListener('message', onMessage);
      if (data.asset?.url) resolve(data.asset);
      else reject(new Error(data.error || 'Asset upload failed'));
    };
    view.addEventListener('message', onMessage);
    const reader = new FileReader();
    reader.onerror = () => {
      clearTimeout(timeout);
      view.removeEventListener('message', onMessage);
      reject(reader.error || new Error('Could not read the selected file'));
    };
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const data = dataUrl.replace(/^data:[^;]+;base64,/, '');
      view.parent.postMessage({
        type: 'hcanvas:editor-asset-upload',
        requestId,
        name: file.name || 'asset',
        mime: file.type || 'application/octet-stream',
        data,
      }, '*');
    };
    reader.readAsDataURL(file);
  });
}
