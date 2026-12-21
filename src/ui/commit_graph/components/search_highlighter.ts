/**
 * @license
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {TOP_BAR_HEIGHT} from './constants';

/** The root element never changes. Cache it here to avoid unnecessary lookups. */
let rootElement: HTMLElement | null;

/**
 * By default, the search highlighter will use the textContent inside
 * an HTMLElement for text matching. HTMLElements can override the
 * search by implementing getMatches.
 */
export interface CustomMatcher {
  /**
   * Given a query string, return the Ranges of text that should be
   * highlighted
   */
  getMatches?(query: Lowercase<string>): Range[];
}

/**
 * Given a query string, highlight all elements in jj-app that includes
 * the query string.
 */
export function highlight(query: string): Range[] {
  if (!query) {
    CSS.highlights.clear();
    return [];
  }
  if (!rootElement) {
    rootElement = document.getElementById('jj-app');
    if (!rootElement) {
      throw new Error('could not find jj-app root element');
    }
  }

  // Find all matching elements
  const matches: Range[] = [];
  findMatchesRecursively(
    matches,
    query.toLowerCase() as Lowercase<string>,
    rootElement,
  );

  // Register the ranges to create the visual highlights
  CSS.highlights.clear();
  if (matches.length > 0) {
    CSS.highlights.set('search-matches', new Highlight(...matches));
  }
  return matches;
}

function findMatchesRecursively(
  matches: Range[],
  query: Lowercase<string>,
  element: HTMLElement & CustomMatcher,
) {
  let childNodes: NodeListOf<Node> | Node[];

  if (element.getMatches) {
    matches.push(...element.getMatches(query));
    return;
  } else if (element.shadowRoot) {
    childNodes = element.shadowRoot.childNodes;
  } else if (element.tagName === 'SLOT') {
    childNodes = (element as HTMLSlotElement).assignedNodes({flatten: true});
  } else if (element.nodeType === Node.COMMENT_NODE) {
    return;
  } else {
    childNodes = element.childNodes;
  }

  if (childNodes.length === 0) {
    matches.push(...calculateRanges([element], query));
    return;
  }

  for (const child of childNodes) {
    findMatchesRecursively(matches, query, child as HTMLElement);
  }
}

/**
 * Given a list of HTML nodes and a query, find the matches.
 * This function supports finding text that spans across multiple elements.
 */
export function calculateRanges(
  elements: Node[],
  query: Lowercase<string>,
): Range[] {
  let text = '';
  for (const element of elements) {
    text += element.textContent;
  }
  text = text.toLowerCase();

  // Create ranges for all matches
  const ranges: Range[] = [];

  let startIndex = 0;
  // Loop through the text node to catch all matches in the same node
  while (startIndex < text.length) {
    const matchIndex = text.indexOf(query, startIndex);
    if (matchIndex === -1) {
      break;
    }
    ranges.push(createRange(elements, matchIndex, matchIndex + query.length));
    // Advance past current match
    startIndex = matchIndex + query.length;
  }
  return ranges;
}

/**
 * Creates a DOM Range spanning `[startIndex, endIndex)` across `elements`.
 */
export function createRange(
  elements: Node[],
  startIndex: number,
  endIndex: number,
): Range {
  if (startIndex < 0 || endIndex < startIndex) {
    throw new Error(`Invalid range bounds [${startIndex}, ${endIndex})`);
  }
  const range = new Range();
  range.setStart(...getRangePosition(elements, startIndex));
  range.setEnd(...getRangePosition(elements, endIndex));
  return range;
}

function getRangePosition(elements: Node[], index: number): [Node, number] {
  let remaining = index;
  let totalLen = 0;
  for (const element of elements) {
    const textContent = element.textContent;
    if (!textContent) {
      continue;
    }
    totalLen += textContent.length;
    if (remaining <= textContent.length) {
      return [element, remaining];
    }
    remaining -= textContent.length;
  }
  throw new Error(
    `Invalid range position ${index} (total text length: ${totalLen})`,
  );
}

function getTopBarHeight(): number {
  const appRoot = rootElement ?? document.getElementById('jj-app');
  const topBar = appRoot?.shadowRoot
    ?.querySelector('jj-commit-graph')
    ?.shadowRoot?.querySelector('jj-top-bar');
  const height = topBar?.getBoundingClientRect().height ?? 0;
  return height > 0 ? height : TOP_BAR_HEIGHT;
}

/**
 * Scrolls the given range into view, ensuring it is not obscured by the sticky top bar
 * and avoiding unnecessary scrolling if already in view.
 */
export function scrollRangeIntoView(range: Range) {
  CSS.highlights.set('search-current-match', new Highlight(range));
  const rects = range.getClientRects();
  if (rects.length === 0) {
    return;
  }
  const rect = rects[0];
  const topPadding = getTopBarHeight() + 8;
  const bottomPadding = 16;
  const viewportHeight = window.innerHeight;
  // 1. If element is hidden behind or above the sticky header, scroll up to reveal it
  if (rect.top < topPadding) {
    window.scrollTo({
      top: window.scrollY + rect.top - topPadding,
      behavior: 'instant',
    });
  }
  // 2. If element is below the viewport, scroll down just enough to show it
  else if (rect.bottom > viewportHeight - bottomPadding) {
    window.scrollTo({
      top: window.scrollY + rect.bottom - viewportHeight + bottomPadding,
      behavior: 'instant',
    });
  }
  // 3. If already visible between topPadding and bottomPadding, do not scroll
}

export const TEST_ONLY = {
  resetRootElementForTesting,
};

/**
 * Resets the cached root element. Intended for testing only to prevent state
 * leakage across tests.
 */
function resetRootElementForTesting(): void {
  rootElement = null;
}
