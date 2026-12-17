import { layoutLines } from '../libs/text-layout';
import { type TestRunner, expectEqual } from './test-helpers';

// Fake monospace measure: 1 unit per char
const mono = (s: string) => Array.from(s).length;
const texts = (text: string, maxW: number | null) => layoutLines(text, maxW, mono).map(l => l.text);

export function runTextLayoutTests(runner: TestRunner) {
    const t = (name: string, actual: any, expected: any) => runner.test('textLayout: ' + name, () => expectEqual(actual, expected));

    t('no wrap: single line', texts('Hello world', null), ['Hello world']);
    t('no wrap: split by \\n, \\r\\n, empty lines kept', texts('a\r\nb\n\nc', null), ['a', 'b', '', 'c']);
    t('no wrap: trailing spaces trimmed, indent kept', texts('  ab  ', null), ['  ab']);
    t('wrap: greedy by words', texts('aa bb cc dd', 5), ['aa bb', 'cc dd']);
    t('wrap: exact fit stays on line', texts('abc de', 6), ['abc de']);
    t('wrap: spaces at break dropped', texts('aaa    bbb', 5), ['aaa', 'bbb']);
    t('wrap: indent kept on first line', texts('  aa bb', 5), ['  aa', 'bb']);
    t('wrap: long word broken by chars', texts('abcdefg hi', 3), ['abc', 'def', 'g', 'hi']);
    t('wrap: long word after short word', texts('a bcdef', 3), ['a', 'bcd', 'ef']);
    t('wrap: surrogate pairs not split', texts('😀😀😀', 2), ['😀😀', '😀']);
    t('wrap: paragraphs wrapped separately', texts('aa bb\ncc', 2), ['aa', 'bb', 'cc']);
    t('wrap: empty text → one empty line', texts('', 10), ['']);
    t('widths measured without trailing spaces', layoutLines('ab  \ncde', 10, mono).map(l => l.width), [2, 3]);
}
