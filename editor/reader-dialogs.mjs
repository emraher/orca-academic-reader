import { cropBounds } from './previews.mjs';
import { prompts, chatPrompt, citationKey, exportNotes, exportReview, writeClipboard } from './reading-tools.mjs';

const $ = id => document.getElementById(id);
const message = (dialog, text) => { dialog.querySelector('.dialogMessage').textContent = text; };
const canSave = () => typeof window.orca?.files?.saveAs === 'function';

export function createReaderDialogs({ feedback, signal }) {
  const prompt = $('promptDialog'), capture = $('captureDialog'), output = $('exportDialog');
  const canvas = $('captureImage');
  const citation = $('citationDialog'), dialogs = [prompt, capture, output, citation];
  let confirmedKey = '';
  let renderTask, revision = 0;

  function clear() {
    ++revision;
    renderTask?.cancel(); renderTask = null;
    canvas.width = canvas.height = 0;
    $('exportPreview').value = $('promptPreview').textContent = $('promptQuestion').value = '';
    $('citationInput').value = $('citationPreview').textContent = '';
    $('citationInput').oninput = $('copyCitation').onclick = null;
    for (const id of ['promptTask', 'promptContext', 'promptQuestion', 'exportFormat', 'copyPrompt', 'saveImage', 'copyImage', 'saveExport', 'copyExport']) {
      $(id).onclick = $(id).onchange = $(id).oninput = null;
    }
  }
  function reset() {
    for (const dialog of dialogs) if (dialog.open) dialog.close();
    clear();
  }
  for (const dialog of dialogs) {
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => {
      if (!dialogs.some(d => d.open)) clear();
    }, { signal });
  }
  signal.addEventListener('abort', reset, { once: true });
  async function save(dialog, suggestedName, data, mimeType) {
    const token = revision;
    try {
      const result = await window.orca.files.saveAs({ suggestedName, mimeType, data });
      if (token === revision && result.status === 'saved') { dialog.close(); feedback('Saved ' + suggestedName); }
    } catch {
      if (token === revision) message(dialog, 'Save failed. Try copying instead.');
    }
  }
  async function copy(dialog, text, success) {
    const token = revision, ok = await writeClipboard(text);
    if (token !== revision) return;
    if (ok) { dialog.close(); feedback(success); }
    else message(dialog, 'Copy failed. Select the preview text and press Cmd/Ctrl+C.');
  }

  function prepareCitation({ title, pages }) {
    reset();
    const input = $('citationInput'), preview = $('citationPreview'), button = $('copyCitation');
    input.value = confirmedKey;
    function update() {
      const key = citationKey(input.value);
      preview.textContent = key ? '[@' + key + ', ' + pages + ']' : '';
      button.disabled = !key;
      message(citation, input.value && !key ? 'Enter one citekey or a single BibTeX entry.' :
        'Check the key for ' + (title || 'this paper') + ' and confirm the PDF page number.');
    }
    input.oninput = update;
    button.onclick = () => {
      confirmedKey = citationKey(input.value);
      void copy(citation, preview.textContent, 'Citation copied');
    };
    update(); citation.showModal(); input.select();
  }

  for (const [label] of prompts) $('promptTask').add(new Option(label));
  function preparePrompt(passage) {
    reset();
    const task = $('promptTask'), question = $('promptQuestion'), context = $('promptContext');
    const preview = $('promptPreview');
    const update = () => {
      preview.textContent = chatPrompt(passage, question.value, context.checked);
      $('copyPrompt').disabled = !question.value.trim();
    };
    context.disabled = !(passage.before || passage.after);
    context.checked = !context.disabled;
    task.selectedIndex = 0; question.value = prompts[0][1];
    task.onchange = () => {
      question.value = prompts[task.selectedIndex][1];
      if (!question.value) question.focus();
      update();
    };
    question.oninput = context.onchange = update;
    $('copyPrompt').onclick = () => copy(prompt, preview.textContent, 'Prompt copied. Paste it into chat.');
    message(prompt, 'Copy, review and paste into your chat. Nothing is sent.');
    update(); prompt.showModal();
  }

  function exportNotebook(notes, title, review = false) {
    reset();
    const format = $('exportFormat'), preview = $('exportPreview');
    const file = review ? 'referee-report.' : 'research-notes.';
    $('exportTitle').textContent = review ? 'Export referee report' : 'Export all notes';
    const update = () => { preview.value = (review ? exportReview : exportNotes)(notes, title, format.value === 'qmd'); };
    format.onchange = update;
    message(output, review ? 'Only referee comments, requested changes and their passages are included.' :
      canSave() ? 'Includes all categories and bookmarks.' : 'Copy the text into a Markdown or Quarto file.');
    $('saveExport').hidden = !canSave();
    $('saveExport').onclick = () => save(output, file + format.value, preview.value, 'text/plain');
    $('copyExport').onclick = () => copy(output, preview.value, review ? 'Report copied' : 'Notes copied');
    update(); output.showModal();
  }

  async function screenshot(page, { pageNumber, rotation, rect }) {
    reset();
    const token = revision;
    const live = () => revision === token && capture.open;
    const saveButton = $('saveImage'), copyButton = $('copyImage');
    saveButton.hidden = !canSave();
    copyButton.disabled = saveButton.disabled = true;
    canvas.hidden = true; message(capture, 'Rendering region…'); capture.showModal();
    try {
      // Re-render just the crop at up to 216 dpi, independently of screen zoom.
      const unit = page.getViewport({ scale: 1, rotation });
      const { x, y, width: w, height: h } = cropBounds(unit, rect);
      const scale = Math.min(3, 8192 / w, 8192 / h, Math.sqrt(8_000_000 / (w * h)));
      const viewport = page.getViewport({ scale, rotation });
      canvas.width = Math.max(1, Math.floor(w * scale)); canvas.height = Math.max(1, Math.floor(h * scale));
      renderTask = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport,
        transform: [1, 0, 0, 1, -x * scale, -y * scale] });
      await renderTask.promise;
      if (!live()) return;
      renderTask = null;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!live()) return;
      if (!blob) throw Error('PNG unavailable');
      const bytes = await blob.arrayBuffer();
      if (!live()) return;
      canvas.hidden = false;
      message(capture, 'Page ' + pageNumber + ' · ' + canvas.width + ' × ' + canvas.height + ' px');
      saveButton.disabled = copyButton.disabled = false;
      saveButton.onclick = () => save(capture, 'page-' + pageNumber + '-region.png', bytes, 'image/png');
      copyButton.onclick = async () => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          if (live()) { capture.close(); feedback('Image copied'); }
        } catch {
          if (live()) message(capture, canSave() ? 'Image copy unavailable. Choose Save PNG instead.' : 'This host cannot copy or save images.');
        }
      };
    } catch {
      if (live()) message(capture, 'Could not render this region. Try a smaller area.');
    }
  }
  return { preparePrompt, prepareCitation, exportNotebook, screenshot, reset() { confirmedKey = ''; reset(); } };
}
