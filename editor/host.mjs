// Orca 1.4.248 / 1.4.302 document boundary. No paths or write APIs are used.
// Validation pattern adapted from Presentation Viewer; see THIRD_PARTY_NOTICES.md.
export const MAX_DOCUMENT_BYTES = 64 * 1024 * 1024;

export function validateDocument(doc) {
  if (!doc || !Number.isSafeInteger(doc.version) || doc.version < 0) {
    throw new Error('Orca delivered an invalid document version.');
  }
  if (doc.content?.kind !== 'bytes' || !(doc.content.bytes instanceof ArrayBuffer)) {
    throw new Error('Orca did not deliver binary PDF content.');
  }
  if (!doc.content.bytes.byteLength) throw new Error('This PDF is empty.');
  if (doc.content.bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error('This PDF exceeds the 64 MiB preview limit.');
  return doc;
}

export function subscribeToDocument(api, onDocument) {
  if (typeof api?.onDidChange !== 'function') throw new Error('Open this editor inside Orca desktop.');
  // The SDK replays the current document. A second get() introduces a startup race.
  return api.onDidChange(onDocument);
}
