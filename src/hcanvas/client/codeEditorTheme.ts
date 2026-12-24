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
    background: '#f8f7fb', text: '#2d3442', gutterBackground: '#f1edf6', gutterText: '#8a8276',
    activeLine: '#f0ebf8', selection: '#e3daf7', cursor: '#6d5bd0', border: '#ded5eb', panel: '#fffdf9',
    keyword: '#7c3aed', string: '#16805f', number: '#b45309', comment: '#8a8276', type: '#1d4ed8',
    operator: '#9b2c6c', property: '#0e7490', variable: '#2d3442', regexp: '#b42318', link: '#4f46b8',
  },
  porcelain: {
    background: '#f5f7fb', text: '#202838', gutterBackground: '#edf1f7', gutterText: '#718096',
    activeLine: '#eaf0fb', selection: '#dce6fa', cursor: '#4f63d7', border: '#dce1e8', panel: '#ffffff',
    keyword: '#4338ca', string: '#047857', number: '#b45309', comment: '#718096', type: '#0369a1',
    operator: '#a21caf', property: '#0e7490', variable: '#202838', regexp: '#b42318', link: '#4053bb',
  },
  sage: {
    background: '#f2f6f0', text: '#24332b', gutterBackground: '#e8efe5', gutterText: '#748379',
    activeLine: '#e5eee2', selection: '#d8e7d5', cursor: '#487a64', border: '#d7dfd3', panel: '#fcfdf9',
    keyword: '#386550', string: '#2f6d50', number: '#8a5a16', comment: '#748379', type: '#2f5f88',
    operator: '#8a4a68', property: '#356b62', variable: '#24332b', regexp: '#a0443c', link: '#386550',
  },
  midnight: {
    background: '#10141c', text: '#e5e9f1', gutterBackground: '#151922', gutterText: '#8e99ab',
    activeLine: '#1b2230', selection: '#30374a', cursor: '#b8acf8', border: '#323b4b', panel: '#202632',
    keyword: '#c4b5fd', string: '#7dd3a8', number: '#f6c76c', comment: '#8e99ab', type: '#8ab4ff',
    operator: '#f0a6c0', property: '#7dd3fc', variable: '#e5e9f1', regexp: '#fb7185', link: '#a5b4fc',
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
