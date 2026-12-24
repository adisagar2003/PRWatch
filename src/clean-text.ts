/**
 * Remove the codes that control a terminal. Other people write PR titles and file names, and a PR can
 * steer the agent's text. Such a code can clear the screen or change the clipboard. The last part is
 * for codes that reverse the text. Line breaks and tabs stay.
 */
export const cleanText = (text: string): string =>
  text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '');

/** For a place that shows one line. */
export const cleanLine = (text: string): string => cleanText(text).replace(/[\n\t]+/g, ' ');
