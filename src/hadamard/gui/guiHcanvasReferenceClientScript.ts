export const GUI_HCANVAS_REFERENCE_CLIENT_SCRIPT = String.raw`
async function hcanvasReferenceApi(pathname, init = {}) {
  const response = await api(pathname, {
    ...init,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Hcanvas integration request failed.');
  return payload;
}
function hcanvasReferenceRequest(reference) {
  return {
    version: 1,
    kind: reference.kind,
    docId: reference.docId,
    ...(reference.pageId ? { pageId: reference.pageId } : {}),
    ...(reference.selectionId ? { selectionId: reference.selectionId } : {}),
    ...(reference.itemIds ? { itemIds: reference.itemIds } : {}),
    maxBytes: 32768,
  };
}
function hcanvasAttachmentFromReference(reference, id) {
  return {
    id: id || 'att-' + (++state.attachmentCounter),
    kind: 'context',
    contextType: 'hcanvas',
    name: reference.title,
    size: reference.snapshot.totalBytes,
    type: 'application/json',
    path: '',
    text: reference.snapshot.content,
    note: reference.snapshot.nextCursor ? 'Partial snapshot; the Agent can continue with hcanvas_read.' : '',
    reference,
  };
}
function closeHcanvasReferenceDialog() {
  el('hcanvasReferenceModal')?.classList.add('hidden');
}
function currentHcanvasSelection() {
  const selection = state.hcanvasContext?.selection;
  const docId = el('hcanvasReferenceDocument')?.value;
  if (!selection || selection.source?.docId !== docId) return null;
  return selection;
}
function syncHcanvasReferenceForm() {
  const kind = el('hcanvasReferenceKind')?.value || 'document';
  const page = el('hcanvasReferencePage');
  if (page) page.disabled = kind === 'document';
  const selection = currentHcanvasSelection();
  if (kind === 'selection' && selection?.source?.pageId && page) page.value = selection.source.pageId;
  const selectionText = el('hcanvasReferenceSelection');
  if (selectionText) {
    const count = selection?.items?.length || 0;
    selectionText.textContent = kind === 'selection'
      ? selection ? count + ' selected item(s) · revision ' + selection.revision : 'No current selection for this document. Select content in Hcanvas first.'
      : '';
  }
  const submit = el('hcanvasReferenceSubmit');
  if (submit) submit.disabled = !state.hcanvasDocument || (kind === 'selection' && !selection);
}
async function loadHcanvasReferenceOutline(docId) {
  state.hcanvasDocument = null;
  syncHcanvasReferenceForm();
  const request = ++state.hcanvasOutlineRequest;
  el('hcanvasReferenceStatus').textContent = 'Loading document outline…';
  try {
    const payload = await hcanvasReferenceApi('/api/integrations/hcanvas/document?docId=' + encodeURIComponent(docId));
    if (request !== state.hcanvasOutlineRequest) return;
    state.hcanvasDocument = payload.doc;
    const page = el('hcanvasReferencePage');
    page.textContent = '';
    for (const item of payload.doc.pages || []) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.name || item.id;
      page.appendChild(option);
    }
    const activePageId = state.hcanvasContext?.active?.pageId;
    if (activePageId && (payload.doc.pages || []).some(item => item.id === activePageId)) page.value = activePageId;
    el('hcanvasReferenceStatus').textContent = 'Revision ' + payload.doc.revision + ' · ' + (payload.doc.pages || []).length + ' page(s)';
  } catch (error) {
    el('hcanvasReferenceStatus').textContent = error.message || String(error);
  }
  syncHcanvasReferenceForm();
}
async function openHcanvasReferenceDialog() {
  closeAddContextMenu();
  state.hcanvasContext = null;
  state.hcanvasDocument = null;
  el('hcanvasReferenceModal').classList.remove('hidden');
  el('hcanvasReferenceStatus').textContent = 'Connecting to Hcanvas…';
  el('hcanvasReferenceSubmit').disabled = true;
  try {
    const payload = await hcanvasReferenceApi('/api/integrations/hcanvas/documents');
    state.hcanvasContext = payload.context || null;
    const select = el('hcanvasReferenceDocument');
    select.textContent = '';
    for (const doc of payload.docs || []) {
      const option = document.createElement('option');
      option.value = doc.id;
      option.textContent = (doc.title || doc.id) + ' · r' + doc.revision;
      select.appendChild(option);
    }
    if (!payload.docs?.length) throw new Error('No Hcanvas documents are available.');
    const activeDocId = payload.context?.active?.docId;
    select.value = activeDocId && payload.docs.some(doc => doc.id === activeDocId) ? activeDocId : payload.docs[0].id;
    await loadHcanvasReferenceOutline(select.value);
  } catch (error) {
    el('hcanvasReferenceStatus').textContent = error.message || String(error);
  }
  syncHcanvasReferenceForm();
}
async function submitHcanvasReference(event) {
  event.preventDefault();
  const kind = el('hcanvasReferenceKind').value;
  const docId = el('hcanvasReferenceDocument').value;
  const pageId = el('hcanvasReferencePage').value;
  const selection = currentHcanvasSelection();
  const body = {
    version: 1, kind, docId,
    ...(kind !== 'document' ? { pageId } : {}),
    ...(kind === 'selection' && selection ? {
      selectionId: selection.selectionId,
      itemIds: (selection.items || []).map(item => item.id).filter(Boolean),
      selection,
    } : {}),
    maxBytes: 32768,
  };
  el('hcanvasReferenceSubmit').disabled = true;
  try {
    const payload = await hcanvasReferenceApi('/api/integrations/hcanvas/reference', { method: 'POST', body: JSON.stringify(body) });
    state.attachments.push(hcanvasAttachmentFromReference(payload.reference));
    renderAttachments();
    closeHcanvasReferenceDialog();
    input.focus();
  } catch (error) {
    el('hcanvasReferenceStatus').textContent = error.message || String(error);
  } finally { syncHcanvasReferenceForm(); }
}
async function refreshHcanvasAttachment(id) {
  const attachment = state.attachments.find(item => item.id === id && item.contextType === 'hcanvas');
  if (!attachment?.reference) return;
  const previous = attachment.reference;
  flashStatus('Refreshing Hcanvas reference…');
  try {
    const payload = await hcanvasReferenceApi('/api/integrations/hcanvas/reference', {
      method: 'POST', body: JSON.stringify(hcanvasReferenceRequest(previous)),
    });
    const next = hcanvasAttachmentFromReference(payload.reference, attachment.id);
    Object.assign(attachment, next);
    renderAttachments();
    flashStatus('Hcanvas reference refreshed to revision ' + payload.reference.revision + '.');
  } catch (error) {
    attachment.reference = previous;
    flashStatus((error.message || String(error)) + ' · previous snapshot retained.');
  }
}
async function acknowledgeComposerDraft(draft) {
  const response = await api('/api/session/draft/ack', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ draftId: draft.draftId, sessionId: draft.sessionId }),
  });
  if (response.ok && state.snapshot) state.snapshot.pendingComposerDraft = null;
}
async function applyPendingComposerDraft() {
  const draft = state.snapshot?.pendingComposerDraft;
  if (!draft) return;
  if (state.activeSessionId && draft.sessionId !== state.activeSessionId) {
    if (!state.externalDraftReloading) {
      state.externalDraftReloading = true;
      window.location.reload();
    }
    return;
  }
  if (state.appliedComposerDraftId === draft.draftId) {
    await acknowledgeComposerDraft(draft);
    return;
  }
  state.appliedComposerDraftId = draft.draftId;
  input.value = draft.text || '';
  const references = (draft.references || []).map((reference, index) =>
    hcanvasAttachmentFromReference(reference, 'draft-' + draft.draftId + '-' + index));
  const existing = state.attachments.filter(attachment => attachment.contextType !== 'hcanvas');
  state.attachments = [...existing, ...references];
  renderAttachments();
  switchProjectView('conversation');
  input.focus();
  await acknowledgeComposerDraft(draft);
}
`;
