import type { ParsedLetter } from '../types';

const SECTION_REGEX =
  /^\s*(?:\*{1,2})?(المختصر|النص|التعديلات|تنبيهات|التنبيهات)(?:\*{1,2})?\s*:\s*(?:\*{1,2})?\s*(.*)$/;

export function parseLetterOutput(raw: string): ParsedLetter {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let current: 'summary' | 'body' | 'changes' | 'alerts' | null = null;
  const buckets = {
    summary: [] as string[],
    body: [] as string[],
    changes: [] as string[],
    alerts: [] as string[],
  };
  let foundAny = false;

  for (const line of lines) {
    const match = line.match(SECTION_REGEX);
    if (match) {
      foundAny = true;
      const label = match[1];
      const rest = match[2] ?? '';
      if (label === 'المختصر') current = 'summary';
      else if (label === 'النص') current = 'body';
      else if (label === 'التعديلات') current = 'changes';
      else current = 'alerts';

      if (rest.trim()) {
        buckets[current].push(rest.trim());
      }
      continue;
    }

    if (current) {
      buckets[current].push(line);
    }
  }

  const summary = buckets.summary.join('\n').trim();
  const body = buckets.body.join('\n').trim();
  const changes = buckets.changes.join('\n').trim();
  const alerts = buckets.alerts.join('\n').trim();

  if (!foundAny) {
    return {
      summary: '',
      body: raw.trim(),
      changes: '',
      alerts: '',
      isStructured: false,
    };
  }

  return {
    summary,
    body,
    changes,
    alerts,
    isStructured: true,
  };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea method
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
