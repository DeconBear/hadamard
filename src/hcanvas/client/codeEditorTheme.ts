import { Compartment, type Extension } from '@codemirror/state';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { EditorView } from 'codemirror';

import { normalizeHcanvasAppearance, type HcanvasAppearance } from '../appearance.js';

interface CodeEditorPalette {
  background: string;
  text: string;
  gutterBackground: string;
  gutterText: string;
  activeLine: string;
  selection: string;
  cursor: string;
  border: string;
  panel: string;
  keyword: string;
  string: string;
  number: string;
  comment: string;
  type: string;
  operator: string;
  property: string;
  variable: string;
  regexp: string;
  link: string;
}

const PALETTES: Record<HcanvasAppearance, CodeEditorPalette> = {
  warm: {
    background: '#f7f4ec', text: '#292431', gutterBackground: '#f7f4ec', gutterText: '#827b6e',
    activeLine: 'rgba(109,91,208,.045)', selection: 'rgba(109,91,208,.14)', cursor: '#6d5bd0', border: '#e4dfd4', panel: '#fbfaf7',
    keyword: '#6d5bd0', string: '#3f7a62', number: '#9a6a32', comment: '#827b6e', type: '#4b6f9b',
    operator: '#6b5f76', property: '#537789', variable: '#292431', regexp: '#a05252', link: '#5f56b3',
  },
  porcelain: {
    background: '#f8f9fb', text: '#202838', gutterBackground: '#f8f9fb', gutterText: '#718096',
    activeLine: 'rgba(79,99,215,.045)', selection: 'rgba(79,99,215,.13)', cursor: '#4f63d7', border: '#dce1e8', panel: '#ffffff',
    keyword: '#4f63d7', string: '#3d7a63', number: '#9a6a32', comment: '#718096', type: '#4c6f9d',
    operator: '#5e687a', property: '#527a92', variable: '#202838', regexp: '#a05252', link: '#4053bb',
  },
  sage: {
    background: '#f4f7f1', text: '#24332b', gutterBackground: '#f4f7f1', gutterText: '#718074',
    activeLine: 'rgba(72,122,100,.055)', selection: 'rgba(72,122,100,.14)', cursor: '#487a64', border: '#d7dfd3', panel: '#fcfdf9',
    keyword: '#487a64', string: '#4d765b', number: '#866a35', comment: '#718074', type: '#55768c',
    operator: '#657367', property: '#567b70', variable: '#24332b', regexp: '#955b4f', link: '#487a64',
  },
  midnight: {
    background: '#181c25', text: '#e5e9f1', gutterBackground: '#181c25', gutterText: '#8e99ab',
    activeLine: 'rgba(169,154,244,.065)', selection: 'rgba(169,154,244,.18)', cursor: '#b8acf8', border: '#323b4b', panel: '#202632',
    keyword: '#b8acf8', string: '#8bc7a6', number: '#d9b878', comment: '#8e99ab', type: '#93b3df',
    operator: '#aab4c5', property: '#8fb4cc', variable: '#e5e9f1', regexp: '#d58c96', link: '#a5b4fc',
  },
};

export function codeEditorThemeForAppearance(value: unknown): Extension {
  const appearance = normalizeHcanvasAppearance(value);
  const palette = PALETTES[appearance];
  return [
    EditorView.theme({
      '&': { backgroundColor: palette.background, color: palette.text },
      '.cm-content': { caretColor: palette.cursor },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: palette.cursor },
      '.cm-gutters': { backgroundColor: palette.gutterBackground, color: palette.gutterText, borderRight: '1px solid ' + palette.border },
      '.cm-activeLine': { backgroundColor: palette.activeLine },
      '.cm-activeLineGutter': { backgroundColor: palette.activeLine },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: palette.selection },
      '.cm-matchingBracket, .cm-nonmatchingBracket': { backgroundColor: palette.selection },
      '.cm-panels': { backgroundColor: palette.panel, color: palette.text },
      '.cm-tooltip': { backgroundColor: palette.panel, border: '1px solid ' + palette.border, color: palette.text },
      '.cm-placeholder': { color: palette.comment },
    }, { dark: appearance === 'midnight' }),
    syntaxHighlighting(HighlightStyle.define([
      { tag: tags.keyword, color: palette.keyword },
      { tag: [tags.string, tags.special(tags.string)], color: palette.string },
      { tag: [tags.number, tags.bool, tags.null], color: palette.number },
      { tag: tags.comment, color: palette.comment, fontStyle: 'italic' },
      { tag: [tags.typeName, tags.className, tags.tagName], color: palette.type },
      { tag: tags.operator, color: palette.operator },
      { tag: [tags.propertyName, tags.attributeName], color: palette.property },
      { tag: tags.variableName, color: palette.variable },
      { tag: tags.regexp, color: palette.regexp },
      { tag: tags.link, color: palette.link, textDecoration: 'underline' },
    ])),
  ];
}

interface ThemeBinding {
  viewRef: WeakRef<EditorView>;
  compartment: Compartment;
}

const bindingsByDocument = new WeakMap<Document, Set<ThemeBinding>>();

function applyCurrentTheme(view: EditorView, compartment: Compartment): void {
  view.dispatch({ effects: compartment.reconfigure(codeEditorThemeForAppearance(view.dom.ownerDocument.documentElement.dataset.hcanvasTheme)) });
}

/** Registers an existing editor for live appearance updates, including editors inside same-origin iframes. */
export function registerCodeEditorTheme(view: EditorView, compartment: Compartment): void {
  const doc = view.dom.ownerDocument;
  applyCurrentTheme(view, compartment);
  let bindings = bindingsByDocument.get(doc);
  if (!bindings) {
    bindings = new Set<ThemeBinding>();
    bindingsByDocument.set(doc, bindings);
    doc.addEventListener('hcanvas:appearance-changed', () => {
      for (const binding of bindings!) {
        const current = binding.viewRef.deref();
        if (!current || !current.dom.isConnected) { bindings!.delete(binding); continue; }
        applyCurrentTheme(current, binding.compartment);
      }
    });
  }
  bindings.add({ viewRef: new WeakRef(view), compartment });
}
