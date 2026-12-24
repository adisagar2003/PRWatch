import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';

export function Menu({
  items,
  rows = Infinity,
  onSelect,
}: {
  items: string[];
  /** How many items fit. A longer list scrolls. */
  rows?: number;
  onSelect: (item: string, index: number) => void;
}) {
  const [cursor, setCursor] = useState(0);
  useInput((_input, key) => {
    if (key.upArrow) setCursor((c) => Math.max(0, c - 1));
    if (key.downArrow) setCursor((c) => Math.min(items.length - 1, c + 1));
    if (key.return) onSelect(items[cursor], cursor);
  });
  const start = Math.max(0, cursor - rows + 1);
  return (
    <Box flexDirection="column">
      {items.slice(start, start + rows).map((item, i) => {
        const selected = start + i === cursor;
        return (
          <Text key={item} color={selected ? 'cyan' : undefined} bold={selected} dimColor={!selected}>
            {selected ? '❯ ' : '  '}
            {item}
          </Text>
        );
      })}
    </Box>
  );
}
