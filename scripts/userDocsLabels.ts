/**
 * Finds the labels of the app's controls and says which ones no docs page
 * names. Ask AI answers from the docs, so it denies a control that they leave out.
 */
import ts from 'typescript';
import { UI_TAG, resolveUiLabel } from '../apps/docs/.vitepress/uiLabels';

const LABEL_ATTRS = new Set(['label', 'checkboxLabel']);
/** Only an icon button has no other name: a field shows its label beside it. */
const ARIA_ATTRS = new Set(['aria-label', 'ariaLabel']);
const BUTTON = /Button$|^button$/;
const LABELED_CHILD = /(?:Button|MenuItem|Tab|Option|FieldLabel)$|^button$|^Menu\.Item$/;
const HTML_CONTROL = /^(?:button|input|select|textarea)$/;
const NOT_A_CONTROL = /Loading|Spinner|Progress|Badge|Hint|Meter|Dialog|Modal|Preview|Icon$/;
const LABEL_HELPER = /^(?:btn|button|menuItem)/i;
const OPTION_LABEL = /^(?:label|name)$/;
const HANDLER = /^(?:onClick|onSelect|onPress|action|run|handler)$/;
/** What a button says while it works, such as `Exporting…`. */
const BUSY = /ing(?:…|\.\.\.)$/;
/** An instruction that a button sends or shows, not its name. */
const SENTENCE = /\.$/;
/** A longer text is an explanation, not the name of a control. */
const MAX_LABEL_LENGTH = 50;

function tagName(node: ts.JsxOpeningLikeElement): string {
  return node.tagName.getText();
}

function isTranslation(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't'
  );
}

/** The values of `labelKey` in a file's own tables, for a control drawn with `t(field.labelKey)`. */
function tableKeys(file: ts.SourceFile, property: string): string[] {
  const keys: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText() === property &&
      ts.isStringLiteralLike(node.initializer)
    ) {
      keys.push(node.initializer.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return keys;
}

function keysIn(node: ts.Node, out: string[] = []): string[] {
  if (isTranslation(node)) {
    // Both keys of `t(open ? 'hide' : 'show')` name the control.
    const literals = (arg: ts.Node): void => {
      if (ts.isStringLiteralLike(arg)) out.push(arg.text);
      else if (ts.isConditionalExpression(arg)) [arg.whenTrue, arg.whenFalse].forEach(literals);
      else if (ts.isPropertyAccessExpression(arg) || ts.isIdentifier(arg)) {
        const name = ts.isIdentifier(arg) ? arg.text : arg.name.text;
        if (/labelKey$/i.test(name)) out.push(...tableKeys(arg.getSourceFile(), name));
      }
    };
    const key = node.arguments.at(0);
    if (key) literals(key);
    return out;
  }
  ts.forEachChild(node, (child) => void keysIn(child, out));
  return out;
}

/** The names of the choices in `options={[{ value, label: t('…') }]}` or `const options = […]`. */
function optionKeys(node: ts.Node, out: string[] = []): string[] {
  if (ts.isPropertyAssignment(node) && OPTION_LABEL.test(node.name.getText())) {
    return keysIn(node.initializer, out);
  }
  ts.forEachChild(node, (child) => void optionKeys(child, out));
  return out;
}

function labelKeysAt(node: ts.Node): string[] {
  if (ts.isVariableDeclaration(node) && node.initializer && /options$/i.test(node.name.getText())) {
    return optionKeys(node.initializer);
  }
  if (ts.isJsxAttribute(node) && node.initializer) {
    const name = node.name.getText();
    const tag = tagName(node.parent.parent);
    if (name === 'options') return optionKeys(node.initializer);
    if (!LABEL_ATTRS.has(name) && !(ARIA_ATTRS.has(name) && BUTTON.test(tag))) return [];
    const control = HTML_CONTROL.test(tag) || (/^[A-Z]/.test(tag) && !NOT_A_CONTROL.test(tag));
    return control ? keysIn(node.initializer) : [];
  }
  if (ts.isJsxElement(node) && LABELED_CHILD.test(tagName(node.openingElement))) {
    return node.children.flatMap((child) => keysIn(child));
  }
  // A menu entry: `{ label: t('…'), onClick }`.
  if (
    ts.isPropertyAssignment(node) &&
    node.name.getText() === 'label' &&
    node.parent.properties.some((other) => other.name && HANDLER.test(other.name.getText()))
  ) {
    return keysIn(node.initializer);
  }
  // A local helper that draws a button: `btn(onClick, t('…'), icon)`.
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    LABEL_HELPER.test(node.expression.text)
  ) {
    return node.arguments.filter(isTranslation).flatMap((arg) => keysIn(arg));
  }
  return [];
}

export function controlLabelKeys(file: string, source: string): string[] {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const keys = new Set<string>();
  const visit = (node: ts.Node): void => {
    for (const key of labelKeysAt(node)) keys.add(key);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return [...keys];
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The control labels that no page names, neither with a `<Ui>` tag nor in its text. */
export function undocumentedLabels(keys: Iterable<string>, bodies: readonly string[]): string[] {
  // A screenshot's `spec` tells how to take it, and no reader sees it.
  const seen = bodies.map((body) => body.replace(/\sspec="[^"]*"/g, ''));
  const tagged = new Set(seen.flatMap((body) => [...body.matchAll(UI_TAG)].map(([, k]) => k)));
  const text = seen
    .join('\n')
    .replace(UI_TAG, (_tag, key: string) => {
      const label = resolveUiLabel(key);
      return label.ok ? label.text : '';
    })
    .toLowerCase();
  return [...new Set(keys)]
    .filter((key) => {
      const label = resolveUiLabel(key);
      if (!label.ok || tagged.has(key)) return false;
      if (label.text.length > MAX_LABEL_LENGTH || BUSY.test(label.text)) return false;
      if (SENTENCE.test(label.text)) return false;
      const name = escapeRegExp(label.text.toLowerCase());
      return !new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, 'u').test(text);
    })
    .sort();
}

export interface LabelAllowlist {
  /** Controls from before this check that no page names yet. This list only gets shorter. */
  readonly backlog: readonly string[];
  /** Controls that need no page, each with the reason. */
  readonly exempt: Readonly<Record<string, string>>;
}

const LABEL_ALLOWLIST = 'scripts/user-docs-label-allowlist.json';

export function checkControlLabels(
  undocumented: readonly string[],
  allowlist: LabelAllowlist
): string[] {
  const missing = new Set(undocumented);
  const listed = new Set([...allowlist.backlog, ...Object.keys(allowlist.exempt)]);
  const problems = undocumented
    .filter((key) => !listed.has(key))
    .map((key) => {
      const label = resolveUiLabel(key);
      return `"${label.ok ? label.text : key}" (${key}): no docs page names this control. Name it on the page that describes it with <Ui k="${key}" />, or add it to "exempt" in ${LABEL_ALLOWLIST} with a one-line reason`;
    });
  for (const key of listed) {
    if (!missing.has(key))
      problems.push(
        `${LABEL_ALLOWLIST}: "${key}" is on a docs page now, or names no control, so remove it`
      );
  }
  for (const [key, reason] of Object.entries(allowlist.exempt)) {
    if (reason.trim() === '') problems.push(`${LABEL_ALLOWLIST}: "${key}" needs a one-line reason`);
    if (allowlist.backlog.includes(key))
      problems.push(`${LABEL_ALLOWLIST}: "${key}" is in both lists, so remove it from the backlog`);
  }
  return problems;
}

export function addedToBacklog(before: LabelAllowlist, now: LabelAllowlist): string[] {
  const known = new Set(before.backlog);
  return now.backlog.filter((key) => !known.has(key));
}
