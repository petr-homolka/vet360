import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bold,
  Calendar,
  CheckSquare,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Mic,
  MicOff,
  Minus,
  Quote,
  Slash,
  Strikethrough,
  Table,
  Underline,
} from 'lucide-react';
import { cleanDictatedCzechText } from './dictation.js';
import { formatDateCz } from './labels.js';

export interface RichTextSlashEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  disabled?: boolean;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string;
  icon: React.ReactNode;
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function sanitizeRichHtml(input: string): string {
  if (!input) return '';
  return input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(".*?"|'.*?'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function normalizeToHtml(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/<[a-z][\s\S]*>/i.test(trimmed)) {
    return sanitizeRichHtml(trimmed);
  }
  const escaped = trimmed
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n+/)
    .map((line) => `<p>${line}</p>`)
    .join('');
}

function isEditorEffectivelyEmpty(html: string): boolean {
  if (!html) return true;
  if (/<(table|hr|input|ul|ol|blockquote|h2|h3)\b/i.test(html)) return false;
  const textOnly = html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return textOnly.length === 0;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'h2',
    label: 'Nadpis sekce',
    description: 'Velký tučný nadpis (H2)',
    keywords: 'nadpis h2 heading titulek',
    icon: <Heading2 size={16} />,
  },
  {
    id: 'h3',
    label: 'Podnadpis',
    description: 'Menší nadpis bloku (H3)',
    keywords: 'podnadpis h3 subheading',
    icon: <Heading3 size={16} />,
  },
  {
    id: 'todo',
    label: 'Úkol / kontrolní bod',
    description: 'Zaškrtávací položka seznamu',
    keywords: 'ukol todo checklist checkbox check',
    icon: <CheckSquare size={16} />,
  },
  {
    id: 'bullet',
    label: 'Odrážkový seznam',
    description: 'Seznam s odrážkami',
    keywords: 'seznam odrazky bullet ul',
    icon: <List size={16} />,
  },
  {
    id: 'ordered',
    label: 'Číslovaný seznam',
    description: 'Postup 1, 2, 3…',
    keywords: 'cislovany seznam kroky ol',
    icon: <ListOrdered size={16} />,
  },
  {
    id: 'callout',
    label: 'Důležité upozornění',
    description: 'Barevně zvýrazněný rámeček',
    keywords: 'upozorneni callout pozor alert ramecek',
    icon: <AlertTriangle size={16} />,
  },
  {
    id: 'quote',
    label: 'Citace / poznámka majitele',
    description: 'Odsazený blok textu',
    keywords: 'citace quote blok',
    icon: <Quote size={16} />,
  },
  {
    id: 'table',
    label: 'Tabulka (3×2)',
    description: 'Vloží upravitelnou tabulku',
    keywords: 'tabulka table mrizka',
    icon: <Table size={16} />,
  },
  {
    id: 'hr',
    label: 'Oddělovací čára',
    description: 'Horizontální předěl',
    keywords: 'cara oddelovac divider hr',
    icon: <Minus size={16} />,
  },
  {
    id: 'date',
    label: 'Dnešní datum',
    description: `Vloží dnešní datum (${formatDateCz(new Date().toISOString())})`,
    keywords: 'datum dnes date',
    icon: <Calendar size={16} />,
  },
];

export const RichTextSlashEditor: React.FC<RichTextSlashEditorProps> = ({
  value,
  onChange,
  placeholder = 'Napište text nebo stiskněte „/“ pro vložení nadpisu, úkolu, tabulky…',
  minHeight = 148,
  disabled,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const slashMenuRef = useRef<HTMLDivElement | null>(null);
  const lastHtmlRef = useRef<string>('');
  const savedRangeRef = useRef<Range | null>(null);
  const slashTokenRef = useRef<{
    node: Text;
    startOffset: number;
    endOffset: number;
  } | null>(null);

  const [empty, setEmpty] = useState<boolean>(() => isEditorEffectivelyEmpty(normalizeToHtml(value)));
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashCoords, setSlashCoords] = useState({ top: 0, left: 0 });

  const [isRecording, setIsRecording] = useState(false);
  const [dictNotice, setDictNotice] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const normalizedIncoming = useMemo(() => normalizeToHtml(value), [value]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (normalizedIncoming !== lastHtmlRef.current) {
      el.innerHTML = normalizedIncoming;
      lastHtmlRef.current = normalizedIncoming;
      setEmpty(isEditorEffectivelyEmpty(normalizedIncoming));
    }
  }, [normalizedIncoming]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup
      }
    };
  }, []);

  const filteredCommands = useMemo(() => {
    const q = normalizeSearch(slashQuery.trim());
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter((c) =>
      normalizeSearch(`${c.label} ${c.description} ${c.keywords}`).includes(q)
    );
  }, [slashQuery]);

  useEffect(() => {
    if (slashIdx >= filteredCommands.length) {
      setSlashIdx(0);
    }
  }, [filteredCommands.length, slashIdx]);

  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    // Sync checked attribute on checkboxes so state survives HTML serialization
    const boxes = el.querySelectorAll('input[type="checkbox"]');
    boxes.forEach((box) => {
      if ((box as HTMLInputElement).checked) {
        box.setAttribute('checked', 'checked');
      } else {
        box.removeAttribute('checked');
      }
    });
    const clean = sanitizeRichHtml(el.innerHTML);
    const isNowEmpty = isEditorEffectivelyEmpty(clean);
    lastHtmlRef.current = isNowEmpty ? '' : clean;
    setEmpty(isNowEmpty);
    onChange(isNowEmpty ? '' : clean);
  }, [onChange]);

  const captureSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    if (savedRangeRef.current) {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }
    }
  }, []);

  const insertHtmlAtCursor = useCallback(
    (html: string) => {
      restoreSelection();
      try {
        document.execCommand('insertHTML', false, html);
      } catch {
        if (editorRef.current) {
          editorRef.current.innerHTML += html;
        }
      }
      captureSelection();
      emitChange();
    },
    [captureSelection, emitChange, restoreSelection]
  );

  const runFormatCommand = useCallback(
    (cmd: string, arg?: string) => {
      if (disabled) return;
      restoreSelection();
      try {
        document.execCommand(cmd, false, arg);
      } catch {
        // ignore unsupported command
      }
      captureSelection();
      emitChange();
    },
    [captureSelection, disabled, emitChange, restoreSelection]
  );

  const applyBlockById = useCallback(
    (id: string) => {
      switch (id) {
        case 'h2':
          runFormatCommand('formatBlock', '<h2>');
          break;
        case 'h3':
          runFormatCommand('formatBlock', '<h3>');
          break;
        case 'quote':
          runFormatCommand('formatBlock', '<blockquote>');
          break;
        case 'bullet':
          runFormatCommand('insertUnorderedList');
          break;
        case 'ordered':
          runFormatCommand('insertOrderedList');
          break;
        case 'todo':
          insertHtmlAtCursor(
            `<div class="vet-rt-todo"><input type="checkbox" /> <span>Úkol ke splnění</span></div><p><br/></p>`
          );
          break;
        case 'callout':
          insertHtmlAtCursor(
            `<div class="vet-rt-callout"><strong>Upozornění:</strong> Důležitá klinická poznámka</div><p><br/></p>`
          );
          break;
        case 'table':
          insertHtmlAtCursor(
            `<table class="vet-rt-table"><thead><tr><th>Parametr</th><th>Hodnota</th><th>Poznámka</th></tr></thead><tbody><tr><td><br/></td><td><br/></td><td><br/></td></tr></tbody></table><p><br/></p>`
          );
          break;
        case 'hr':
          insertHtmlAtCursor(`<hr/><p><br/></p>`);
          break;
        case 'date':
          insertHtmlAtCursor(`${formatDateCz(new Date().toISOString())} `);
          break;
      }
    },
    [insertHtmlAtCursor, runFormatCommand]
  );

  const executeSlashCommand = useCallback(
    (cmd: SlashCommandItem) => {
      if (disabled) return;
      const tok = slashTokenRef.current;
      if (tok && tok.node.isConnected) {
        const range = document.createRange();
        const maxLen = tok.node.textContent?.length ?? 0;
        range.setStart(tok.node, Math.min(tok.startOffset, maxLen));
        range.setEnd(tok.node, Math.min(tok.endOffset, maxLen));
        range.deleteContents();
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        savedRangeRef.current = range.cloneRange();
      }
      slashTokenRef.current = null;
      setSlashOpen(false);
      setSlashQuery('');
      applyBlockById(cmd.id);
    },
    [applyBlockById, disabled]
  );

  const openSlashMenuAtCaret = useCallback((manualTrigger = false) => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    let left = 24;
    let top = 120;
    const edRect = el.getBoundingClientRect();

    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (r && (r.height > 0 || r.top > 0)) {
        left = r.left;
        top = r.bottom + 6;
      } else {
        left = edRect.left + 14;
        top = edRect.top + 38;
      }
    } else {
      left = edRect.left + 14;
      top = edRect.top + 38;
    }

    const menuWidth = 286;
    const menuHeight = 290;
    const maxLeft = Math.max(8, window.innerWidth - menuWidth - 12);
    const clampedLeft = Math.min(Math.max(8, left), maxLeft);
    const spaceBelow = window.innerHeight - top;
    const finalTop =
      spaceBelow >= menuHeight ? top : Math.max(8, top - menuHeight - 28);

    setSlashCoords({ top: finalTop, left: clampedLeft });
    setSlashIdx(0);
    if (manualTrigger) {
      slashTokenRef.current = null;
      setSlashQuery('');
    }
    setSlashOpen(true);
  }, []);

  const detectSlashTrigger = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
      setSlashOpen(false);
      return;
    }
    const anchor = sel.anchorNode;
    if (!anchor || anchor.nodeType !== Node.TEXT_NODE || !el.contains(anchor)) {
      setSlashOpen(false);
      return;
    }
    const textNode = anchor as Text;
    const offset = sel.anchorOffset;
    const textBefore = (textNode.textContent ?? '').slice(0, offset);
    const match = textBefore.match(/(?:^|[\s\u00A0])(\/[^\s/]*)$/);
    if (match) {
      const token = match[1];
      slashTokenRef.current = {
        node: textNode,
        startOffset: offset - token.length,
        endOffset: offset,
      };
      setSlashQuery(token.slice(1));
      openSlashMenuAtCaret(false);
    } else {
      slashTokenRef.current = null;
      setSlashOpen(false);
      setSlashQuery('');
    }
  }, [openSlashMenuAtCaret]);

  useEffect(() => {
    if (!slashOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        slashMenuRef.current?.contains(target) ||
        editorRef.current?.contains(target)
      ) {
        return;
      }
      setSlashOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [slashOpen]);

  const handleToggleDictation = () => {
    if (disabled) return;
    setDictNotice(null);
    if (isRecording) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsRecording(false);
      return;
    }
    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (!SpeechRec) {
      setDictNotice(
        'Vestavěný prohlížeč nepodporuje hlasový přepis – použijte Win + H nebo Chrome / Edge.'
      );
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'cs-CZ';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onstart = () => setIsRecording(true);
      rec.onresult = (event: any) => {
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalChunk += event.results[i][0]?.transcript ?? '';
          }
        }
        if (finalChunk.trim()) {
          const cleaned = cleanDictatedCzechText(finalChunk.trim());
          insertHtmlAtCursor(`${cleaned} `);
        }
      };
      rec.onerror = (ev: any) => {
        setIsRecording(false);
        const code = ev?.error;
        if (code === 'not-allowed') {
          setDictNotice('Mikrofon není povolen – zkontrolujte oprávnění prohlížeče.');
        } else {
          setDictNotice(
            'Hlasové diktování není v tomto prohlížeči dostupné (použijte Chrome, Edge nebo Win + H).'
          );
        }
      };
      rec.onend = () => setIsRecording(false);
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsRecording(false);
      setDictNotice('Hlasové diktování se nepodařilo spustit.');
    }
  };

  return (
    <div className="vet-rt-box">
      <div className="vet-rt-toolbar" role="toolbar" aria-label="Formátování textu">
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Nadpis sekce (/nadpis)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('h2')}
          disabled={disabled}
        >
          <Heading2 size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Podnadpis (/podnadpis)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('h3')}
          disabled={disabled}
        >
          <Heading3 size={15} />
        </button>
        <span className="vet-rt-sep" />
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Tučně (Ctrl+B)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormatCommand('bold')}
          disabled={disabled}
        >
          <Bold size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Kurzíva (Ctrl+I)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormatCommand('italic')}
          disabled={disabled}
        >
          <Italic size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Podtrženo (Ctrl+U)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormatCommand('underline')}
          disabled={disabled}
        >
          <Underline size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Přeškrtnuto"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runFormatCommand('strikeThrough')}
          disabled={disabled}
        >
          <Strikethrough size={15} />
        </button>
        <span className="vet-rt-sep" />
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Odrážkový seznam (/seznam)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('bullet')}
          disabled={disabled}
        >
          <List size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Číslovaný seznam (/cislovani)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('ordered')}
          disabled={disabled}
        >
          <ListOrdered size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Úkol / checklist (/ukol)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('todo')}
          disabled={disabled}
        >
          <CheckSquare size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Důležité upozornění (/upozorneni)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('callout')}
          disabled={disabled}
        >
          <AlertTriangle size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Citace (/citace)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('quote')}
          disabled={disabled}
        >
          <Quote size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Tabulka 3×2 (/tabulka)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('table')}
          disabled={disabled}
        >
          <Table size={15} />
        </button>
        <button
          type="button"
          className="vet-rt-tool-btn"
          title="Oddělovač (/cara)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockById('hr')}
          disabled={disabled}
        >
          <Minus size={15} />
        </button>
        <span className="vet-rt-sep" />
        <button
          type="button"
          className="vet-rt-slash-btn"
          title="Otevřít nabídku slash příkazů (/)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            restoreSelection();
            openSlashMenuAtCaret(true);
          }}
          disabled={disabled}
        >
          <Slash size={13} />
          <span>příkazy</span>
        </button>

        <button
          type="button"
          className={`vet-rt-tool-btn vet-rt-mic ${isRecording ? 'vet-rt-mic-active' : ''}`}
          title={isRecording ? 'Zastavit diktování' : 'Diktovat hlasem (cs-CZ)'}
          aria-label="Diktovat hlasem"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggleDictation}
          disabled={disabled}
        >
          {isRecording ? <MicOff size={15} /> : <Mic size={15} />}
        </button>
      </div>

      <div className="vet-rt-surface" style={{ minHeight }}>
        {empty && <div className="vet-rt-placeholder">{placeholder}</div>}
        <div
          ref={editorRef}
          className="vet-rt-editor"
          style={{ minHeight }}
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          onInput={() => {
            captureSelection();
            emitChange();
            detectSlashTrigger();
          }}
          onChange={(e) => {
            const target = e.target as HTMLElement;
            if (target?.tagName === 'INPUT') {
              emitChange();
            }
          }}
          onClick={() => captureSelection()}
          onKeyUp={(e) => {
            captureSelection();
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              detectSlashTrigger();
            }
          }}
          onKeyDown={(e) => {
            if (!slashOpen) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSlashIdx((prev) =>
                filteredCommands.length > 0 ? (prev + 1) % filteredCommands.length : 0
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSlashIdx((prev) =>
                filteredCommands.length > 0
                  ? (prev - 1 + filteredCommands.length) % filteredCommands.length
                  : 0
              );
            } else if (e.key === 'Enter' && filteredCommands.length > 0) {
              e.preventDefault();
              e.stopPropagation();
              executeSlashCommand(filteredCommands[slashIdx] ?? filteredCommands[0]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setSlashOpen(false);
            }
          }}
        />
      </div>

      {dictNotice && (
        <div className="vet-textarea-feedback" style={{ margin: '6px 10px 8px' }}>
          <span>{dictNotice}</span>
          <button
            type="button"
            onClick={() => setDictNotice(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--vet-iris)',
              fontWeight: 600,
              fontSize: 12,
            }}
          >
            OK
          </button>
        </div>
      )}

      {slashOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={slashMenuRef}
            className="vet-slash-menu"
            role="listbox"
            aria-label="Slash příkazy editoru"
            style={{
              position: 'fixed',
              top: slashCoords.top,
              left: slashCoords.left,
              zIndex: 4200,
            }}
          >
            <div className="vet-slash-menu-header">
              <span>Vložit blok</span>
              {slashQuery && <code>/{slashQuery}</code>}
            </div>
            <div className="vet-slash-list">
              {filteredCommands.length === 0 ? (
                <div className="vet-slash-empty">Žádný příkaz pro „/{slashQuery}“</div>
              ) : (
                filteredCommands.map((cmd, idx) => (
                  <button
                    key={cmd.id}
                    type="button"
                    role="option"
                    aria-selected={idx === slashIdx}
                    className={`vet-slash-item ${
                      idx === slashIdx ? 'vet-slash-item-active' : ''
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      executeSlashCommand(cmd);
                    }}
                    onMouseEnter={() => setSlashIdx(idx)}
                  >
                    <span className="vet-slash-item-icon">{cmd.icon}</span>
                    <span className="vet-slash-item-text">
                      <strong>{cmd.label}</strong>
                      <span>{cmd.description}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
