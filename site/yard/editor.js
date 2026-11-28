// The code editor: CodeMirror 6 from a pinned CDN, or a plain textarea when
// the CDN cannot be reached. Both expose the same small interface, so the
// rest of the page does not care which one it got.
//
// The bare specifiers below ("@codemirror/state", ...) are resolved by the
// import map in index.html, which pins every package to one exact version on
// cdn.jsdelivr.net. One copy of each package matters: CodeMirror breaks if two
// versions of @codemirror/state are loaded.

const LOAD_TIMEOUT_MS = 6000;
const INDENT = "  ";

let libraryPromise = null;

function loadLibrary() {
  if (!libraryPromise) {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), LOAD_TIMEOUT_MS));
    const modules = Promise.all([
      import("@codemirror/state"),
      import("@codemirror/view"),
      import("@codemirror/commands"),
      import("@codemirror/language"),
      import("@codemirror/lang-javascript"),
      import("@codemirror/autocomplete"),
      import("@lezer/highlight"),
    ]).then(([state, view, commands, language, javascript, autocomplete, highlight]) => ({
      state,
      view,
      commands,
      language,
      javascript,
      autocomplete,
      highlight,
    }));
    libraryPromise = Promise.race([modules, timeout]).catch(() => null);
  }
  return libraryPromise;
}

// Start fetching as soon as the page loads, before a level is opened.
export function preloadEditor() {
  loadLibrary();
}

function theme(lib) {
  const { EditorView } = lib.view;
  const { HighlightStyle, syntaxHighlighting } = lib.language;
  const { tags: t } = lib.highlight;

  const look = EditorView.theme(
    {
      "&": { color: "var(--text)", backgroundColor: "var(--bg-sunken)", height: "100%", fontSize: "var(--text-sm)" },
      "&.cm-focused": { outline: "none" },
      ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6", overflow: "auto" },
      ".cm-content": { caretColor: "var(--ember)", padding: "var(--space-3) 0" },
      ".cm-line": { padding: "0 var(--space-4) 0 var(--space-2)" },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ember)", borderLeftWidth: "2px" },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
        backgroundColor: "color-mix(in srgb, var(--state-claimed) 32%, transparent)",
      },
      ".cm-gutters": { backgroundColor: "var(--bg-sunken)", color: "var(--text-faint)", border: "none", borderRight: "1px solid var(--line-soft)" },
      ".cm-lineNumbers .cm-gutterElement": { padding: "0 var(--space-2) 0 var(--space-3)", minWidth: "2.5em" },
      ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--text) 4%, transparent)" },
      ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text-muted)" },
      "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--ember-glow)", outline: "1px solid var(--ember)" },
      ".cm-yard-error": { backgroundColor: "color-mix(in srgb, var(--bad) 16%, transparent)" },
      ".cm-yard-error-gutter": { color: "var(--bad)" },
    },
    { dark: true },
  );

  const colours = HighlightStyle.define([
    { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword], color: "var(--sub-security)" },
    { tag: [t.string, t.special(t.string)], color: "var(--sub-drivers)" },
    { tag: [t.regexp, t.escape], color: "var(--sub-hooks)" },
    { tag: [t.number, t.bool, t.null, t.atom], color: "var(--ember)" },
    { tag: [t.lineComment, t.blockComment, t.docComment], color: "var(--text-faint)", fontStyle: "italic" },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: "var(--sub-memory)" },
    { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: "var(--sub-docs)" },
    { tag: [t.propertyName], color: "var(--text)" },
    { tag: [t.typeName, t.className, t.namespace], color: "var(--sub-scheduler)" },
    { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "var(--text-muted)" },
    { tag: t.invalid, color: "var(--bad)" },
  ]);

  return [look, syntaxHighlighting(colours)];
}

function createCodeMirror(lib, parent, { doc, label, onChange, onRun }) {
  const { EditorState, StateField, StateEffect, Prec } = lib.state;
  const { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, Decoration } = lib.view;
  const { defaultKeymap, history, historyKeymap, indentMore, indentLess } = lib.commands;
  const { indentUnit, indentOnInput, bracketMatching, syntaxTree } = lib.language;
  const { javascript } = lib.javascript;
  const { closeBrackets, closeBracketsKeymap } = lib.autocomplete;

  // One highlighted line for the last runtime error. Cleared by any edit.
  const setErrorLine = StateEffect.define();
  const errorLine = StateField.define({
    create: () => Decoration.none,
    update(value, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setErrorLine)) {
          if (effect.value === null) return Decoration.none;
          const line = tr.state.doc.line(effect.value);
          return Decoration.set([Decoration.line({ class: "cm-yard-error" }).range(line.from)]);
        }
      }
      return tr.docChanged ? Decoration.none : value;
    },
    provide: (field) => EditorView.decorations.from(field),
  });

  const insertSpaces = (view) => {
    if (view.state.selection.ranges.some((r) => !r.empty)) return indentMore(view);
    view.dispatch(view.state.replaceSelection(INDENT), { scrollIntoView: true, userEvent: "input" });
    return true;
  };

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        Prec.highest(
          keymap.of([
            { key: "Mod-Enter", run: () => (onRun(), true), preventDefault: true },
            { key: "Tab", run: insertSpaces, shift: indentLess },
          ]),
        ),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        EditorState.tabSize.of(INDENT.length),
        indentUnit.of(INDENT),
        javascript(),
        theme(lib),
        errorLine,
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
        EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChange(update.state.doc.toString());
        }),
      ],
    }),
  });

  return {
    kind: "codemirror",
    getValue: () => view.state.doc.toString(),
    setValue(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } });
    },
    focus: () => view.focus(),
    markError(line) {
      const ok = Number.isInteger(line) && line >= 1 && line <= view.state.doc.lines;
      view.dispatch({ effects: setErrorLine.of(ok ? line : null) });
    },
    goToLine(line) {
      if (!Number.isInteger(line) || line < 1 || line > view.state.doc.lines) return;
      const at = view.state.doc.line(line);
      view.dispatch({ selection: { anchor: at.from }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) });
      view.focus();
    },
    // The first place the parser gave up, for engines that report syntax
    // errors without a line number.
    syntaxErrorLine() {
      let at = null;
      syntaxTree(view.state).iterate({
        enter(node) {
          if (at === null && node.type.isError) at = node.from;
          return at === null;
        },
      });
      return at === null ? null : view.state.doc.lineAt(at).number;
    },
    destroy: () => view.destroy(),
  };
}

function createTextarea(parent, { doc, label, onChange, onRun }) {
  const area = document.createElement("textarea");
  area.className = "editor-fallback";
  area.value = doc;
  area.spellcheck = false;
  area.setAttribute("aria-label", label);
  area.setAttribute("autocapitalize", "off");
  area.setAttribute("autocomplete", "off");
  area.setAttribute("autocorrect", "off");
  area.wrap = "off";

  let escaped = false; // Esc, then Tab, moves focus out instead of indenting
  area.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onRun();
      return;
    }
    if (event.key === "Escape") {
      escaped = true;
      return;
    }
    if (event.key === "Tab" && !escaped && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const { selectionStart: start, selectionEnd: end, value } = area;
      if (event.shiftKey) {
        const lineStart = value.lastIndexOf("\n", start - 1) + 1;
        if (value.startsWith(INDENT, lineStart)) {
          area.setRangeText("", lineStart, lineStart + INDENT.length, "preserve");
        }
      } else {
        area.setRangeText(INDENT, start, end, "end");
      }
      onChange(area.value);
    }
    escaped = false;
  });
  area.addEventListener("input", () => onChange(area.value));
  parent.append(area);

  const lineRange = (line) => {
    const lines = area.value.split("\n");
    if (!Number.isInteger(line) || line < 1 || line > lines.length) return null;
    const from = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    return [from, from + lines[line - 1].length];
  };

  return {
    kind: "textarea",
    getValue: () => area.value,
    setValue(text) {
      area.value = text;
      area.setSelectionRange(0, 0);
      area.scrollTop = 0;
    },
    focus: () => area.focus(),
    markError() {},
    goToLine(line) {
      const range = lineRange(line);
      if (!range) return;
      area.focus();
      area.setSelectionRange(range[0], range[1]);
      const lineHeight = parseFloat(getComputedStyle(area).lineHeight) || 20;
      area.scrollTop = Math.max(0, (line - 4) * lineHeight);
    },
    syntaxErrorLine: () => null,
    destroy: () => area.remove(),
  };
}

// Mounts an editor in `parent`. Resolves once one of the two kinds is ready.
export async function createEditor(parent, options) {
  const lib = await loadLibrary();
  if (lib) {
    try {
      return createCodeMirror(lib, parent, options);
    } catch {
      parent.textContent = "";
    }
  }
  return createTextarea(parent, options);
}
