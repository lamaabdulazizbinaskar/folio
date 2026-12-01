import { useEditorState } from '@tiptap/react';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl+';

export default function Toolbar({ editor, disabled }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null;
      let block = 'p';
      for (const level of [1, 2, 3]) if (e.isActive('heading', { level })) block = `h${level}`;
      return {
        block,
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        bulletList: e.isActive('bulletList'),
        orderedList: e.isActive('orderedList'),
        blockquote: e.isActive('blockquote'),
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
      };
    },
  });
  if (!editor || !s) return null;

  const chain = () => editor.chain().focus();
  const setBlock = (value) => {
    if (value === 'p') chain().setParagraph().run();
    else chain().setHeading({ level: Number(value.slice(1)) }).run();
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <Btn label={`Undo (${mod}Z)`} onClick={() => chain().undo().run()} disabled={disabled || !s.canUndo}>
        <Icon d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
      </Btn>
      <Btn label={`Redo (${mod}Shift+Z)`} onClick={() => chain().redo().run()} disabled={disabled || !s.canRedo}>
        <Icon d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
      </Btn>
      <Sep />
      <select
        className="style-select"
        aria-label="Text style"
        value={s.block}
        onChange={(e) => setBlock(e.target.value)}
        disabled={disabled}
      >
        <option value="p">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <Sep />
      <Btn label={`Bold (${mod}B)`} active={s.bold} onClick={() => chain().toggleBold().run()} disabled={disabled}>
        <b>B</b>
      </Btn>
      <Btn label={`Italic (${mod}I)`} active={s.italic} onClick={() => chain().toggleItalic().run()} disabled={disabled}>
        <i style={{ fontFamily: 'Georgia, serif' }}>I</i>
      </Btn>
      <Btn label={`Underline (${mod}U)`} active={s.underline} onClick={() => chain().toggleUnderline().run()} disabled={disabled}>
        <u>U</u>
      </Btn>
      <Btn label={`Strikethrough (${mod}Shift+S)`} active={s.strike} onClick={() => chain().toggleStrike().run()} disabled={disabled}>
        <s>S</s>
      </Btn>
      <Sep />
      <Btn label={`Bulleted list (${mod}Shift+8)`} active={s.bulletList} onClick={() => chain().toggleBulletList().run()} disabled={disabled}>
        <Icon d="M9 6h11M9 12h11M9 18h11" dots />
      </Btn>
      <Btn label={`Numbered list (${mod}Shift+7)`} active={s.orderedList} onClick={() => chain().toggleOrderedList().run()} disabled={disabled}>
        <Icon d="M10 6h10M10 12h10M10 18h10M4 4.5h1.5v4M4 8.5h3M4 14.5c0-1 2.5-1 2.5.3 0 1-2.5 1.7-2.5 3.2h2.7" />
      </Btn>
      <Btn label="Quote" active={s.blockquote} onClick={() => chain().toggleBlockquote().run()} disabled={disabled}>
        <Icon d="M6 17h3l2-4V7H5v6h3M14 17h3l2-4V7h-6v6h3" />
      </Btn>
      <Sep />
      <Btn label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()} disabled={disabled}>
        <Icon d="M4 7V4h16v3M9 20h6M12 4v16M3 3l18 18" />
      </Btn>
    </div>
  );
}

function Btn({ label, active, onClick, disabled, children }) {
  return (
    <button
      type="button"
      className={`tb-btn ${active ? 'is-active' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active ?? undefined}
      // mousedown would steal focus from the editor and lose the selection
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span className="tb-sep" aria-hidden="true" />;
}

function Icon({ d, dots }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
      {dots && (
        <>
          <circle cx="4.5" cy="6" r="1" fill="currentColor" />
          <circle cx="4.5" cy="12" r="1" fill="currentColor" />
          <circle cx="4.5" cy="18" r="1" fill="currentColor" />
        </>
      )}
    </svg>
  );
}
