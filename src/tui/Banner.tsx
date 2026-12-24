import React from 'react';
import { Box, Text } from 'ink';
import { gradientAt } from './btop.js';

const ART_LINES = [
  '⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣀⢀⢀⢀⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠀⠀⠀⢀⠀⡴⠰⠞⠿⠛⠁⠓⠖⠲⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠀⠀⢸⠆⢁⠶⠿⠇⠹⠁⠸⠷⠏⣈⡀⢰⠀⠈⠀⠀⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠀⡁⠴⠛⢀⡀⠀⠀⢀⠀⠀⠀⠀⡀⠀⠀⠂⠄⠀⠀⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠠⠀⢠⣴⣿⠀⠄⠈⠉⠀⠀⢀⠀⢻⡗⠀⠀⠐⠡⣄⡀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⣤⠒⢺⣿⣿⣆⠙⠄⢤⠠⠔⠘⢢⣞⠋⠀⢀⣰⣧⣬⡇⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠈⠪⡅⠲⢿⢽⣿⣿⣶⣶⣦⣶⣿⠇⠴⠋⠍⢉⣹⣿⠿⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠀⠰⠆⠁⠀⢈⠉⠹⣹⠈⠁⠀⠆⢰⢆⢀⣾⣾⠉⠀⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠀⠀⠀⠃⠷⠀⠄⣤⡀⠀⣠⠠⣤⠄⠼⠟⠉⠀⠀⠀⠀⠀⠀⠀⠀',
  '⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠁⠈⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀',
];

const TITLE_LINES = [
  '@@@@@@@  @@@@@@@       @@@  @@@  @@@  @@@@@@  @@@@@@@  @@@@@@@ @@@  @@@',
  '@@@@@@@@ @@@@@@@@      @@@  @@@  @@@ @@@@@@@@ @@@@@@@ @@@@@@@@ @@@  @@@',
  '@@!  @@@ @@!  @@@      @@!  @@!  @@! @@!  @@@   @@!   !@@      @@!  @@@',
  '!@!  @!@ !@!  @!@      !@!  !@!  !@! !@!  @!@   !@!   !@!      !@!  @!@',
  '@!@@!@!  @!@!!@!       @!!  !!@  @!@ @!@!@!@!   @!!   !@!      @!@!@!@!',
  '!!@!!!   !!@!@!        !@!  !!!  !@! !!!@!!!!   !!!   !!!      !!!@!!!!',
  '!!:      !!: :!!       !!:  !!:  !!: !!:  !!!   !!:   :!!      !!:  !!!',
  ':!:      :!:  !:!      :!:  :!:  :!: :!:  !:!   :!:   :!:      :!:  !:!',
  ' ::      ::   :::       :::: :: :::  ::   :::    ::    ::: ::: ::   :::',
  ' :        :   : :        :: :  : :    :   : :    :     :: :: :  :   : :',
];

/** Eye: cyan iris fading to magenta, the PRWatch colours. */
const STOPS = ['#a5f3fc', '#22d3ee', '#3b82f6', '#a855f7', '#e879f9'];

const ABOUT = 'code review for every new pull request · with the agent you already pay for';

const Lines = ({ lines }: { lines: string[] }) => (
  <Box flexDirection="column">
    {lines.map((line, i) => (
      <Text key={i} color={gradientAt(STOPS, i / (lines.length - 1))}>{line}</Text>
    ))}
  </Box>
);

/** How many lines the text needs, or a little more, because words do not fill each line. */
export const linesOf = (text: string, width: number): number =>
  text.length <= width ? 1 : Math.ceil(text.length / width) + 1;

/** Which parts fit whole, and how many lines they use. */
export function bannerLayout(width: number, height: number) {
  const [art, title] = [ART_LINES[0].length, TITLE_LINES[0].length];
  const about = linesOf(ABOUT, width);
  const wide = width >= art + 2 + title && height >= 10 + about;
  const stacked = !wide && width >= title && height >= 21 + about;
  const showTitle = wide || stacked || (width >= title && height >= 10 + about);
  const showArt = wide || stacked || (!showTitle && height >= 12 + about);
  return { wide, showTitle, showArt, lines: (showTitle ? 10 : 1) + about + (showArt && !wide ? 11 : 0) };
}

/** Empty-state splash. Shows the eye and the wordmark only where they fit whole. */
export function Banner({ width = 100, height = Infinity }: { width?: number; height?: number }) {
  const { wide, showTitle, showArt } = bannerLayout(width, height);
  return (
    <Box flexDirection={wide ? 'row' : 'column'} alignItems="flex-start" flexShrink={0}>
      {showArt && <Lines lines={ART_LINES} />}
      <Box flexDirection="column" marginLeft={wide ? 2 : 0} marginTop={showArt && !wide ? 1 : 0}>
        {showTitle ? <Lines lines={TITLE_LINES} /> : <Text color="#22d3ee" bold>PRWATCH</Text>}
        <Text color="#9ca3af">{ABOUT}</Text>
      </Box>
    </Box>
  );
}
