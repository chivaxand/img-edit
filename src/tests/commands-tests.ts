import { normalizeCombo, parseKeys, eventCombos, formatKeys, formatEach, comboFromEvent, reservedReason, addCombo, removeCombo, sameKeys, sanitizeOverrides } from '../core/keys';
import { matchScore } from '../ui/command-search';
import { type TestRunner, expectEqual } from './test-helpers';

export function runCommandsTests(runner: TestRunner) {
    const t = (name: string, actual: any, expected: any) => runner.test('commands: ' + name, () => expectEqual(actual, expected));

    t('normalize: modifier order and cmd = ctrl', normalizeCombo('Shift+Cmd+Z'), 'ctrl+shift+z');
    t('normalize: plus key alone and with ctrl', [normalizeCombo('+'), normalizeCombo('ctrl++')], ['+', 'ctrl++']);
    t('parse: alternatives', parseKeys('ctrl+shift+z, Ctrl+Y'), ['ctrl+shift+z', 'ctrl+y']);
    t('event: plain letter with ctrl', eventCombos({ key: 'z', code: 'KeyZ', ctrlKey: true }), ['ctrl+z']);
    t('event: meta counts as ctrl', eventCombos({ key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true }), ['ctrl+shift+z']);
    t('event: cyrillic layout falls back to the physical key', eventCombos({ key: 'я', code: 'KeyZ', ctrlKey: true }), ['ctrl+я', 'ctrl+z']);
    t('event: shift dropped for typed symbols', eventCombos({ key: '+', code: 'Equal', shiftKey: true }), ['+']);
    t('event: shift kept for letters', eventCombos({ key: 'A', code: 'KeyA', shiftKey: true }), ['shift+a']);
    t('event: modifier key alone matches nothing', eventCombos({ key: 'Control', ctrlKey: true }), []);
    t('event: named keys', [eventCombos({ key: 'Delete' })[0], eventCombos({ key: 'Escape' })[0]], ['delete', 'escape']);
    t('format: windows / linux', formatKeys('ctrl+shift+z, ctrl+y', false), 'Ctrl+Shift+Z');
    t('format: mac symbols', formatKeys('ctrl+shift+z', true), '⇧⌘Z');
    t('format: names and plus', [formatKeys('delete', false), formatKeys('escape', false), formatKeys('+, =', false), formatKeys('ctrl++', false)], ['Del', 'Esc', '+', 'Ctrl++']);
    t('format: none', formatKeys(undefined, false), '');

    t('search: empty query matches all', matchScore('', 'Undo', 'Edit'), 0);
    t('search: title prefix best', matchScore('gaus', 'Gaussian Blur...', 'Filter › Blur'), 0);
    t('search: inside title', matchScore('blur', 'Gaussian Blur...', 'Filter › Blur'), 1);
    t('search: word starts', matchScore('gau bl', 'Gaussian Blur...', 'Filter › Blur'), 2);
    t('search: words may come from the path', matchScore('filter median', 'Median...', 'Filter › Denoise'), 3);
    t('search: missing word = no match', matchScore('blur xyz', 'Gaussian Blur...', 'Filter › Blur'), null);

    // Shortcut editor
    t('capture: letter on English layout', comboFromEvent({ key: 'b', code: 'KeyB' }), 'b');
    t('capture: letter on Cyrillic layout = physical key', comboFromEvent({ key: 'и', code: 'KeyB' }), 'b');
    t('capture: shift + Cyrillic letter = shift + physical', comboFromEvent({ key: 'И', code: 'KeyB', shiftKey: true }), 'shift+b');
    t('capture: Mac Alt+letter types a symbol → physical', comboFromEvent({ key: '∫', code: 'KeyB', altKey: true }), 'alt+b');
    t('capture: ctrl+shift+letter', comboFromEvent({ key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true }), 'ctrl+shift+n');
    t('capture: typed symbol keeps the character', comboFromEvent({ key: '+', code: 'Equal', shiftKey: true }), '+');
    t('capture: comma key', comboFromEvent({ key: ',', code: 'Comma', ctrlKey: true }), 'ctrl+comma');
    t('capture: F-key and arrows', [comboFromEvent({ key: 'F2', code: 'F2' }), comboFromEvent({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: true })], ['f2', 'shift+arrowup']);
    t('capture: lone modifier and dead key = null', [comboFromEvent({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), comboFromEvent({ key: 'Dead', code: 'Quote' })], [null, null]);
    t('match: comma binding', eventCombos({ key: ',', code: 'Comma', ctrlKey: true }), ['ctrl+comma']);
    t('format: comma and every combo', [formatKeys('ctrl+comma', false), formatEach('ctrl+shift+z, ctrl+y', false), formatEach('', true)], ['Ctrl+,', ['Ctrl+Shift+Z', 'Ctrl+Y'], []]);
    t('reserved: editor and browser keys', ['space', 'Escape', 'ctrl+w', 'Cmd+T', 'ctrl+c', 'ctrl+b', 'b'].map(c => reservedReason(c) !== null), [true, true, true, true, true, false, false]);
    t('add / remove combo', [addCombo('ctrl+z', 'Ctrl+Y'), addCombo('ctrl+z', 'ctrl+z'), addCombo('', 'b'), removeCombo('ctrl+shift+z, ctrl+y', 'ctrl+y'), removeCombo('b', 'b')],
        ['ctrl+z, ctrl+y', 'ctrl+z', 'b', 'ctrl+shift+z', '']);
    t('same keys: normalized, order matters', [sameKeys('Ctrl+Z', 'ctrl+z'), sameKeys('', undefined), sameKeys('a, b', 'b, a')], [true, true, false]);
    t('sanitize stored overrides', [sanitizeOverrides({ 'tool.pen': 'B', 'edit.undo': '', bad: 5 }), sanitizeOverrides('x'), sanitizeOverrides(null), sanitizeOverrides([1])],
        [{ 'tool.pen': 'b', 'edit.undo': '' }, {}, {}, {}]);
}
