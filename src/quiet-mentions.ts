// Agent text can hold "@name", and a PR can make the agent write one. On GitHub, that notifies a
// person or a whole team from the user's account. An invisible character after the @ stops it.
//
// Code must not change, because people copy it. GitHub ignores mentions in code, so real code is
// left alone. When it is not certain that something is code, the mention is stopped.

const BREAK = '\u200b';
const SPAN = /(`[^`|\n]+`)/;
const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})/;
/** These HTML blocks do not end at an empty line, and Markdown is off inside them. */
const LONG_HTML = /<(?:pre|script|style|textarea|!|\?)/i;
const OWN_LINE_COMMENT = /^<!--(?:(?!-->)[^`])*-->[ \t]*$/;

/** Also finds "@" and the letter after it written as an HTML entity. */
const AT = /https?:\/\/[^\s<>`]+|@(?=[a-z\d&])|&#0*64(?!\d);?|&#x0*40(?![\da-f]);?|&commat;/gi;

function stop(text: string): string {
  return text.replace(AT, (found, at: number) => {
    // A link must still work, and %40 is the same address.
    if (found.length > 1 && !found.startsWith('&')) return found.replace(/(?<![a-z\d])@|&(?:#0*64|#x0*40|commat);/gi, '%40');
    const before = text.slice(Math.max(0, at - 12), at);
    // me@example.com and react@18 are not mentions. "&#32@name" is one, because &#32 is a space.
    if (found === '@' && /[a-z\d]$/i.test(before) && !/&#?\w+$/.test(before)) return found;
    return found + BREAK;
  });
}

/** True if each `code` part of this paragraph is certain. Other rules of Markdown can win over backticks. */
function isClear(paragraph: string[]): boolean {
  return paragraph.every((line) => {
    if (OWN_LINE_COMMENT.test(line)) return true;
    const rest = line.split(SPAN).map((part, i) => (i % 2 ? '\0' : part)).join('');
    // A bare link takes every character up to the next space, also a backtick.
    return !/[`$]|<[a-z/!?]/i.test(rest) && !line.includes('\\`') && !/(?:www\.|:)\S*\0/i.test(rest);
  });
}

export function quietMentions(text: string): string {
  const out: string[] = [];
  let paragraph: string[] = [];
  let fence: { indent: number; mark: string } | undefined;
  let unsure = false; // From here to the end, nothing counts as code.

  const flush = () => {
    if (paragraph.length === 0) return;
    const joined = paragraph.join('\n');
    out.push(!unsure && isClear(paragraph)
      ? joined.split(SPAN).map((part, i) => (i % 2 ? part : stop(part))).join('')
      : stop(joined));
    paragraph = [];
  };

  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (unsure) {
      paragraph.push(line);
    } else if (fence) {
      const indent = /^ */.exec(line)![0].length;
      const mark = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      const ends = mark !== undefined && mark[0] === fence.mark[0] && mark.length >= fence.mark.length;
      // An indented fence can be in a list. It then also ends where the list ends.
      const lost = fence.indent > 0 && line.trim() !== '' && (indent < fence.indent || (ends && indent !== fence.indent));
      if (lost) {
        unsure = true;
        paragraph.push(line);
      } else {
        out.push(line);
        if (ends && indent <= 3 && !/^ *\t/.test(line)) fence = undefined;
      }
    } else {
      const opens = FENCE.exec(line);
      if (opens && isClear(paragraph)) {
        flush();
        fence = { indent: opens[1].length, mark: opens[2] };
        out.push(line);
        continue;
      }
      paragraph.push(line);
      const rest = line.split(SPAN).filter((_, i) => i % 2 === 0).join('');
      if (/```|~~~/.test(line) || (LONG_HTML.test(rest) && !OWN_LINE_COMMENT.test(line))) unsure = true;
      else if (/^[ \t]*$/.test(line)) flush();
    }
  }
  flush();
  const result = out.join('\n');
  // A one-click suggestion would now write the invisible character into the code.
  return unsure && result !== text ? result.replace(/^(`{3,})suggestion[ \t]*$/gm, '$1') : result;
}
