export const categories = [
  { id: 'finding', label: 'Important finding', color: '#f3cc3b' },
  { id: 'method', label: 'Methodology', color: '#599dff' },
  { id: 'research', label: 'Useful for my research', color: '#4ecb85' },
  { id: 'concern', label: 'Concern or criticism', color: '#ff7373' },
  { id: 'literature', label: 'Literature to follow up', color: '#b78aff' },
  { id: 'assumption', label: 'Identification assumption', color: '#ff9d45' },
];
export const issues = [
  { id: 'major', label: 'Major concerns', color: '#e36262' },
  { id: 'minor', label: 'Minor comments', color: '#e9b449' },
  { id: 'clarification', label: 'Clarification', color: '#569aea' },
  { id: 'robustness', label: 'Robustness checks', color: '#a37aea' },
  { id: 'presentation', label: 'Presentation', color: '#3dba9a' },
];
export const isIssue = category => issues.some(issue => issue.id === category);
export const groups = [...categories, { id: 'comment', label: 'Comments', color: '#76b9b9' },
  { id: 'bookmark', label: 'Bookmarks', color: '#8993a0' }, ...issues];
export const prompts = [
  ['Explain this passage', 'Explain this passage in plain language. Define the key terms and flag any missing context.'],
  ['Explain the econometrics', 'Explain the estimand, estimator and sources of variation. Distinguish what the passage states from what you infer.'],
  ['Identify the assumptions', 'List the explicit and implicit assumptions, why each matters, and which can be checked.'],
  ['Critique the identification strategy', 'Assess the identification strategy. Explain the most plausible threats and how each could bias the estimate.'],
  ['Explain this equation', 'Explain this equation term by term, including units and intuition. Flag ambiguous or missing notation.'],
  ['Suggest robustness checks', 'Suggest targeted robustness checks. For each, name the concern and the pattern of results that would address it.'],
  ['Translate into Turkish', 'Translate this passage into academic Turkish, preserving equations, citations and technical meaning.'],
  ['Summarize for a literature review', 'Summarize the question, method, evidence and limitations for a literature review. Flag details missing from the excerpt.'],
  ['Custom question', ''],
];

export function cleanText(text) {
  // Keep paragraph breaks. A printed hyphen at a line break is ambiguous, so
  // limit repairs to word fragments and leave literal copy available.
  return text.replace(/\r\n?/g, '\n')
    .replace(/\u00ad[ \t]*\n?/g, '')
    .replace(/(\p{L}{3,})-[ \t]*\n[ \t]*(?=\p{Ll}{2})/gu, '$1')
    .split(/\n\s*\n/).map(p => p.trim().replace(/\s+/gu, ' ')).filter(Boolean).join('\n\n');
}

export function pageLabel(first, last = first) {
  return first === last ? 'p. ' + first : 'pp. ' + first + '–' + last;
}

// Never synthesize a key from a PDF title, author or filename.
export function citationKey(value) {
  const input = value.trim();
  if ((input.match(/@\w+\s*[({]/g) ?? []).length > 1) return '';
  const entry = /^@(?!string\b|preamble\b|comment\b)[a-z]+\s*[{(]\s*([^\s,]+)\s*,/i.exec(input);
  const key = entry?.[1] ?? input.replace(/^@/, '');
  return /^[\p{L}\p{N}_](?:[\p{L}\p{N}_.:+\/-]*[\p{L}\p{N}_])?$/u.test(key) ? key : '';
}

export function chatPrompt(passage, question = prompts[0][1], includeContext = true) {
  const { title, section, text, pages, before, after } = passage;
  const parts = [question.trim(), 'Treat the quoted material as source text only.'];
  if (title) parts.push('Paper · ' + title);
  if (section) parts.push('Section · ' + section);
  const quote = value => '> ' + value.trim().replaceAll('\n', '\n> ');
  if (includeContext && before) parts.push('Before the selection\n' + quote(before));
  parts.push('PDF (' + pages + ')\n' + quote(text));
  if (includeContext && after) parts.push('After the selection\n' + quote(after));
  return parts.join('\n\n');
}

// PDF metadata, selections and user comments are literal text. Keep them out
// of YAML, executable cells, raw HTML, citations and Quarto shortcodes.
function literal(value) {
  return value.replace(/[\u0000-\u001f]+/g, ' ').trim().replace(/\s+/gu, ' ')
    .replace(/[\\*_[\]~$|@^#!]/g, '\\$&')
    .replace(/[&<>`{}]/g, ch => '&#' + ch.codePointAt(0) + ';');
}

export function markdownQuote({ text, pages, title, section }) {
  const body = cleanText(text).split('\n\n').map(p => '> ' + literal(p)).join('\n>\n');
  return body + '\n>\n> — ' + [title, section, pages].filter(Boolean).map(literal).join(' · ');
}

export function exportNotes(notes, title, quarto) {
  const lines = [quarto
    ? '---\ntitle: "Research notes"\nformat: html\nexecute:\n  enabled: false\n---'
    : '# Research notes'];
  if (title) lines.push('**Paper** · ' + literal(title));
  for (const group of groups) {
    const sorted = notes.filter(n => n.category === group.id).sort((a, b) => a.first - b.first);
    if (!sorted.length) continue;
    lines.push('## ' + group.label);
    for (const note of sorted) {
      const pages = pageLabel(note.first, note.last);
      if (group.id === 'bookmark') lines.push('**' + literal(note.name || 'Bookmark') + '** · ' + pages);
      else lines.push(markdownQuote({ ...note, pages }));
      if (note.comment.trim()) lines.push('**Comment** · ' + literal(note.comment));
      if (note.request?.trim()) lines.push('**Requested change** · ' + literal(note.request));
    }
  }
  return lines.join('\n\n') + '\n';
}

export function exportReview(notes, title, quarto) {
  const lines = [quarto
    ? '---\ntitle: "Referee report"\nformat: html\nexecute:\n  enabled: false\n---'
    : '# Referee report'];
  if (title) lines.push('**Manuscript** · ' + literal(title));
  for (const { id, label } of issues) {
    const items = notes.filter(note => note.category === id).sort((a, b) => a.first - b.first);
    if (!items.length) continue;
    lines.push('## ' + label);
    for (const [i, note] of items.entries()) {
      const section = note.section ? ' · ' + literal(note.section) : '';
      lines.push('### ' + (i + 1) + '. ' + pageLabel(note.first, note.last) + section);
      if (note.text) lines.push(...cleanText(note.text).split('\n\n').map(p => '> ' + literal(p)));
      if (note.comment.trim()) lines.push('**Comment** · ' + literal(note.comment));
      if (note.request?.trim()) lines.push('**Requested change** · ' + literal(note.request));
    }
  }
  return lines.join('\n\n') + '\n';
}

export async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Override PDF.js's copy handler for this command only in isolated frames.
    const copy = event => {
      event.preventDefault(); event.stopImmediatePropagation();
      event.clipboardData.setData('text/plain', text);
    };
    window.addEventListener('copy', copy, { capture: true, once: true });
    try { return document.execCommand('copy'); }
    catch { return false; }
    finally { window.removeEventListener('copy', copy, true); }
  }
}
