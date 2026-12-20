import {
  type DeckRequest,
  FONT,
  type ReplaceAllText,
  type Run,
  type TextTarget,
  type ThemeColor,
  type ThemeTextStyle,
} from './review_schema.ts';

function color(themeColor: string): ThemeColor {
  return { opaqueColor: { themeColor } };
}

function styleReq({
  target,
  start,
  end,
  span,
}: {
  target: TextTarget;
  start: number;
  end: number;
  span: Run;
}): DeckRequest {
  const style: ThemeTextStyle = {
    fontFamily: FONT,
    bold: span.bold,
    italic: false,
    foregroundColor: color(span.color),
    fontSize: { magnitude: span.size, unit: 'PT' },
  };
  let fields = 'fontFamily,bold,italic,foregroundColor,fontSize';
  if (span.link) {
    style.link = { url: span.link };
    fields += ',link';
  }
  return {
    updateTextStyle: {
      ...target,
      textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
      style,
      fields,
    },
  };
}

export function writeRuns({
  target,
  runs,
  clear,
}: {
  target: TextTarget;
  runs: readonly Run[];
  clear: boolean;
}): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  if (clear) reqs.push({ deleteText: { ...target, textRange: { type: 'ALL' } } });
  const full = runs.map((r) => r.text).join('');
  if (full === '') return reqs;
  reqs.push({ insertText: { ...target, insertionIndex: 0, text: full } });
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (j > i) reqs.push(styleReq({ target, start: i, end: j, span }));
    i = j;
  }
  return reqs;
}

// Re-sets only the link on each linked run. The deck read carries text, not links, so a cell whose
// text is unchanged cannot show that its cone link moved; writing the same link again is harmless.
export function relinkRequests(target: TextTarget, runs: readonly Run[]): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (span.link && j > i) {
      reqs.push({
        updateTextStyle: {
          ...target,
          textRange: { type: 'FIXED_RANGE', startIndex: i, endIndex: j },
          style: { link: { url: span.link } },
          fields: 'link',
        },
      });
    }
    i = j;
  }
  return reqs;
}

export function replace({
  token,
  value,
  pageObjectIds,
}: {
  token: string;
  value: string;
  pageObjectIds?: string[];
}): DeckRequest {
  const replaceAllText: ReplaceAllText = {
    containsText: { text: `{{${token}}}`, matchCase: true },
    replaceText: value,
  };
  if (pageObjectIds) replaceAllText.pageObjectIds = pageObjectIds;
  return { replaceAllText };
}

export function run({
  text,
  colorName,
  bold,
  size,
  link,
}: {
  text: string;
  colorName: string;
  bold: boolean;
  size: number;
  link?: string;
}): Run {
  return link
    ? { text, color: colorName, bold, size, link }
    : { text, color: colorName, bold, size };
}
